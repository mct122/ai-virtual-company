"""Evaluate the board meeting: success rate, latency, tokens, cost and plan consistency.

Runs the real board meeting (agents/board_meeting.py) on fixed fictional CEO instructions,
several times each, and writes eval/results/<date>.json and eval/REPORT.md.

Usage:
    python scripts/eval_board_meeting.py --dry-run              # fake agents, no API, no cost
    python scripts/eval_board_meeting.py --env-file PATH/.env   # real run (bills the API key)

Safety:
    * The API key is read from the environment or --env-file and is never printed or saved.
    * Hard budget cap (--budget-usd, default 3.0): no new run starts once spend reaches it.

Cost per call comes from the Claude Agent SDK's ResultMessage (total_cost_usd and usage),
which is computed by the SDK from the model actually used.
"""
from __future__ import annotations

import argparse
import itertools
import json
import os
import re
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import anyio

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

INSTRUCTIONS_EN = [
    "Next month we want to start selling a reservation-site package for small local shops. Please decide on a plan.",
    "We want to cut our monthly SaaS tool costs by 20%. Please decide where to start.",
    "We want to propose adding an AI chatbot to three existing clients. Please decide how to proceed.",
]
# The same instructions in Japanese, used with COMPANY_LANG=ja (Japanese personas).
INSTRUCTIONS_JA = [
    "来月、地元の小規模店舗向けに予約サイト制作のパッケージを売り出したい。方針を決めてほしい。",
    "毎月のSaaSツール費を20%削減したい。どこから手をつけるか決めてほしい。",
    "既存クライアント3社に、AIチャットボット導入の追加提案をしたい。進め方を決めてほしい。",
]
INSTRUCTIONS = INSTRUCTIONS_JA if os.environ.get("COMPANY_LANG", "en").strip().lower() == "ja" else INSTRUCTIONS_EN
EXEC_KEYS = ("coo_opening", "cto_opinion", "cmo_opinion", "cfo_opinion")
PLAN_KEY = "final_plan"


# ── metrics (pure functions, unit-tested) ─────────────────────────────────────

def char_bigrams(text: str) -> set[str]:
    """Character bigrams after removing whitespace and punctuation (works for English and Japanese)."""
    t = re.sub(r"[\s\W_]+", "", text.lower())
    return {t[i:i + 2] for i in range(len(t) - 1)}


def jaccard(a: str, b: str) -> float:
    x, y = char_bigrams(a), char_bigrams(b)
    return len(x & y) / len(x | y) if x | y else 1.0


def action_items(plan: str) -> list[str]:
    """Lines that look like action items: numbered or bulleted lines (Japanese '・' bullets too)."""
    items = []
    for line in plan.splitlines():
        m = re.match(r"\s*(?:\d+[.)．、]|[-*・•]|【)\s*(.+)", line)
        if m and len(m.group(1).strip()) >= 4:
            items.append(m.group(1).strip())
    return items


def item_overlap(plan_a: str, plan_b: str, threshold: float = 0.35) -> float:
    """Share of action items in A that have a similar item (bigram Jaccard >= threshold) in B, symmetrised."""
    a, b = action_items(plan_a), action_items(plan_b)
    if not a or not b:
        return 0.0

    def covered(src, dst):
        return sum(1 for s in src if max(jaccard(s, d) for d in dst) >= threshold) / len(src)

    return (covered(a, b) + covered(b, a)) / 2


def consistency(plans: list[str]) -> dict:
    pairs = list(itertools.combinations([p for p in plans if p], 2))
    if not pairs:
        return {"pairs": 0, "text_jaccard": None, "action_item_overlap": None}
    return {
        "pairs": len(pairs),
        "text_jaccard": round(statistics.mean(jaccard(a, b) for a, b in pairs), 3),
        "action_item_overlap": round(statistics.mean(item_overlap(a, b) for a, b in pairs), 3),
    }


def is_valid(log: dict) -> bool:
    """Every step answered, and no executive was replaced by a time-out note."""
    return not log.get("timed_out") and all((log.get(k) or "").strip() for k in EXEC_KEYS + (PLAN_KEY,))


# ── instrumented agent call ───────────────────────────────────────────────────

class Meter:
    def __init__(self):
        self.calls: list[dict] = []

    def reset(self):
        self.calls = []

    @property
    def cost(self) -> float:
        return sum(c["cost_usd"] or 0 for c in self.calls)


def make_real_call_agent(meter: Meter):
    from claude_agent_sdk import AssistantMessage, ClaudeAgentOptions, ResultMessage, query
    from agents.personas import AGENTS

    async def call_agent(agent_key: str, prompt: str) -> str:
        text, model = "", None
        async for msg in query(
            prompt=prompt,
            options=ClaudeAgentOptions(system_prompt=AGENTS[agent_key]["personality"], allowed_tools=[], max_turns=3),
        ):
            if isinstance(msg, AssistantMessage):
                model = msg.model
            if isinstance(msg, ResultMessage):
                usage = msg.usage or {}
                meter.calls.append({
                    "agent": agent_key, "model": model, "is_error": msg.is_error,
                    "duration_ms": msg.duration_ms, "cost_usd": msg.total_cost_usd,
                    "input_tokens": usage.get("input_tokens", 0)
                    + usage.get("cache_creation_input_tokens", 0) + usage.get("cache_read_input_tokens", 0),
                    "output_tokens": usage.get("output_tokens", 0),
                })
                text = msg.result or ""
                break
        return text

    return call_agent


def make_fake_call_agent(meter: Meter):
    async def call_agent(agent_key: str, prompt: str) -> str:
        await anyio.sleep(0.01)
        meter.calls.append({"agent": agent_key, "model": "fake", "is_error": False, "duration_ms": 10,
                            "cost_usd": 0.0, "input_tokens": len(prompt), "output_tokens": 20})
        return f"1. {agent_key}: decide the plan\n2. assign owners\n3. review by next week"

    return call_agent


# ── runner ────────────────────────────────────────────────────────────────────

def load_env_file(path: Path) -> None:
    for line in path.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            if k.strip() == "ANTHROPIC_API_KEY" and v.strip():
                os.environ["ANTHROPIC_API_KEY"] = v.strip().strip('"').strip("'")


def run(repeats: int, budget: float, dry_run: bool) -> dict:
    import agents.board_meeting as board

    meter = Meter()
    original_call_agent = board.call_agent
    board.call_agent = make_fake_call_agent(meter) if dry_run else make_real_call_agent(meter)
    try:
        return _run(board, meter, repeats, budget, dry_run)
    finally:
        board.call_agent = original_call_agent


def _run(board, meter: Meter, repeats: int, budget: float, dry_run: bool) -> dict:
    runs, spent, stopped = [], 0.0, None

    for idx, instruction in enumerate(INSTRUCTIONS):
        for rep in range(repeats):
            if spent >= budget:
                stopped = f"budget cap ${budget:.2f} reached after {len(runs)} runs"
                break
            meter.reset()
            t0 = time.perf_counter()
            error = None
            try:
                log = anyio.run(board.board_meeting, instruction)
            except Exception as e:  # record failures instead of hiding them
                log, error = {}, f"{type(e).__name__}: {e}"[:300]
            latency = time.perf_counter() - t0
            spent += meter.cost
            runs.append({
                "instruction_id": idx, "repeat": rep, "latency_s": round(latency, 2),
                "calls": len(meter.calls),
                "input_tokens": sum(c["input_tokens"] for c in meter.calls),
                "output_tokens": sum(c["output_tokens"] for c in meter.calls),
                "cost_usd": round(meter.cost, 4),
                "models": sorted({c["model"] for c in meter.calls if c["model"]}),
                "valid": error is None and is_valid(log) and not any(c["is_error"] for c in meter.calls),
                "error": error,
                "final_plan": log.get(PLAN_KEY, ""),
            })
            print(f"  run {len(runs)}: instr {idx} rep {rep} valid={runs[-1]['valid']} "
                  f"{latency:.1f}s ${meter.cost:.4f} (total ${spent:.4f})", flush=True)
        if stopped:
            break

    by_instr = {}
    for idx in range(len(INSTRUCTIONS)):
        plans = [r["final_plan"] for r in runs if r["instruction_id"] == idx and r["valid"]]
        by_instr[idx] = consistency(plans)

    ok = [r for r in runs if r["valid"]]
    summary = {
        "runs": len(runs), "valid_runs": len(ok),
        "success_rate": round(len(ok) / len(runs), 3) if runs else None,
        "latency_s_median": round(statistics.median(r["latency_s"] for r in ok), 1) if ok else None,
        "latency_s_max": round(max(r["latency_s"] for r in ok), 1) if ok else None,
        "cost_usd_per_meeting_mean": round(statistics.mean(r["cost_usd"] for r in ok), 4) if ok else None,
        "cost_usd_per_meeting_max": round(max(r["cost_usd"] for r in ok), 4) if ok else None,
        "tokens_per_meeting_mean": round(statistics.mean(r["input_tokens"] + r["output_tokens"] for r in ok)) if ok else None,
        "total_cost_usd": round(spent, 4),
        "models": sorted({m for r in runs for m in r["models"]}),
        "stopped_early": stopped,
    }
    return {
        "date": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dry_run": dry_run, "repeats": repeats, "budget_usd": budget,
        "instructions": INSTRUCTIONS, "summary": summary, "consistency": by_instr, "runs": runs,
    }


def write_report(result: dict, path: Path) -> None:
    s = result["summary"]
    lines = [
        "# Board meeting evaluation",
        "",
        f"Date (UTC): {result['date']}  ",
        f"Mode: {'DRY RUN (fake agents, numbers are not real)' if result['dry_run'] else 'real API'}  ",
        f"Model(s) reported by the SDK: {', '.join(s['models']) or 'n/a'}  ",
        "Cost source: `total_cost_usd` reported by the Claude Agent SDK for each call.",
        "",
        "## Method",
        f"- {len(result['instructions'])} fixed fictional CEO instructions x {result['repeats']} repeats, run one after another.",
        "- One run = the full board meeting in `agents/board_meeting.py`: COO agenda -> CTO/CMO/CFO in parallel -> COO final plan -> PM WBS (6 model calls).",
        "- **Valid** = no error, and the COO agenda, all three executive opinions and the final plan are non-empty.",
        "- **Latency** = wall-clock time for the whole meeting.",
        "- **Consistency** (same instruction, all pairs of valid repeats):",
        "  - *text Jaccard*: character-bigram Jaccard similarity of the final plans (0-1).",
        "  - *action-item overlap*: share of numbered/bulleted items in one plan that have a similar item (bigram Jaccard >= 0.35) in the other, averaged both ways (0-1).",
        f"- Hard budget cap: ${result['budget_usd']:.2f}.",
        "",
        "## Results",
        "",
        "| Metric | Value |",
        "|---|---|",
        f"| Runs (valid / total) | {s['valid_runs']} / {s['runs']} |",
        f"| Success rate | {s['success_rate']} |",
        f"| Latency per meeting (median / max) | {s['latency_s_median']} s / {s['latency_s_max']} s |",
        f"| Cost per meeting (mean / max) | ${s['cost_usd_per_meeting_mean']} / ${s['cost_usd_per_meeting_max']} |",
        f"| Tokens per meeting (mean, in + out) | {s['tokens_per_meeting_mean']} |",
        f"| Total spend | ${s['total_cost_usd']} |",
        "",
        "| Instruction | Text Jaccard | Action-item overlap |",
        "|---|---|---|",
    ]
    for idx, c in result["consistency"].items():
        lines.append(f"| {result['instructions'][int(idx)][:40]}... | {c['text_jaccard']} | {c['action_item_overlap']} |")
    failures = [r for r in result["runs"] if not r["valid"]]
    lines += ["", "## Failures", ""]
    lines += [f"- instruction {r['instruction_id']} repeat {r['repeat']}: {r['error'] or 'empty agent output'}" for r in failures] or ["- none"]
    if s["stopped_early"]:
        lines.append(f"- stopped early: {s['stopped_early']}")
    lines += [
        "",
        "## Limitations",
        "- Small sample (a few runs per instruction); treat numbers as indicative, not statistically strong.",
        "- Bigram similarity measures wording overlap, not whether two plans make the same decisions. A human or LLM judge would be more accurate.",
        "- Latency depends on network and API load at the time of the run.",
        "- The instructions are fictional. They are in English (Japanese with COMPANY_LANG=ja), like the agent prompts.",
        "",
        f"Raw data: `{Path('eval/results') / (result['date'][:10] + ('-dry' if result['dry_run'] else '') + '.json')}`",
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repeats", type=int, default=3)
    ap.add_argument("--budget-usd", type=float, default=3.0)
    ap.add_argument("--env-file", type=Path, help="read ANTHROPIC_API_KEY from this .env (never printed)")
    ap.add_argument("--dry-run", action="store_true", help="fake agents: no API calls, no cost")
    args = ap.parse_args()

    if not args.dry_run:
        if args.env_file:
            load_env_file(args.env_file)
        if not os.environ.get("ANTHROPIC_API_KEY"):
            sys.exit("ANTHROPIC_API_KEY is not set (use --env-file or the environment).")

    result = run(args.repeats, args.budget_usd, args.dry_run)
    out_dir = ROOT / "eval" / "results"
    out_dir.mkdir(parents=True, exist_ok=True)
    name = result["date"][:10] + ("-dry" if args.dry_run else "")
    (out_dir / f"{name}.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    write_report(result, ROOT / "eval" / ("REPORT-dry.md" if args.dry_run else "REPORT.md"))
    print(json.dumps(result["summary"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
