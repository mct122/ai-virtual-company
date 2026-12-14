"""Compare "one model answers directly" with "board meeting" on a free local model (Ollama).

For each of the 3 fixed fictional CEO instructions (the same ones as eval_board_meeting.py):
  * single — one call: a neutral planner prompt asked for the same execution plan the COO writes;
  * board  — the real board meeting in agents/board_meeting.py (COO agenda -> CTO/CMO/CFO in
             parallel -> COO merged plan -> PM WBS), every call going to the same local model.
Each final plan is scored with the rubric in docs/eval-rubric.md, by deterministic rules and
(optionally) by the same local model acting as judge. Latency and token counts are recorded.

Usage:
    python scripts/eval_local.py --dry-run                 # canned replies: no server, no network
    python scripts/eval_local.py                           # real run against Ollama (free, local)
    python scripts/eval_local.py --model llama3.1:8b --repeats 2 --no-judge

Writes eval/LOCAL_REPORT.md (LOCAL_REPORT-dry.md for a dry run) and the raw outputs of every run
(every agent's text, latency, tokens, scores) as JSON under eval/local/<run-id>/. The JSON holds no
local file paths or user names: only the prompts, the outputs, the model tag and the server URL.
"""
from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

import anyio
import anyio.to_thread

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from agents import llm_provider  # noqa: E402
from agents.llm_provider import ChatResult, LocalModelError  # noqa: E402
from eval_board_meeting import INSTRUCTIONS, action_items  # noqa: E402

ChatFn = Callable[[str, str], ChatResult]

CRITERIA = ("actions", "owners", "numbers", "risks", "fit")
VARIANTS = ("single", "board")

SINGLE_SYSTEM = "You are an experienced operations lead at a small web agency. Answer in plain text."
PLAN_REQUEST = ("Write an execution plan with concrete instructions for each department "
                "(engineering, marketing, research, finance, QA, secretary).")
JUDGE_SYSTEM = ("You are a strict reviewer of business execution plans. Score the plan with the rubric. "
                "Reply with one JSON object only, no other text.")
JUDGE_RUBRIC = """Rubric (each criterion 0, 1 or 2):
- actions: 0 = fewer than 2 concrete steps; 1 = 2-4 steps; 2 = 5+ concrete steps someone can start on.
- owners: 0 = no role/team named; 1 = 1-2 roles; 2 = 3+ roles/teams, each step has someone responsible.
- numbers: 0 = no figures; 1 = only money/percent or only dates/durations, or implausible figures; 2 = both, and plausible.
- risks: 0 = no risks; 1 = risks named without mitigation; 2 = risks named with mitigation or fallback.
- fit: 0 = does not answer the instruction; 1 = partly, or changes its numbers; 2 = answers it and keeps its numbers."""

OWNER_WORDS = ("engineering", "engineer", "developer", "marketing", "research", "researcher", "finance",
               "qa", "quality assurance", "secretary", "sales", "legal", "cto", "cmo", "cfo", "coo", "pm",
               "project manager", "owner", "designer", "support")
STOP_WORDS = {"please", "decide", "want", "next", "month", "with", "from", "that", "this", "where",
              "start", "plan", "proceed", "should", "would", "about", "into", "have", "will", "your"}
MONEY_RE = re.compile(r"(\$\s?\d|\d[\d,.]*\s?(%|percent|usd|dollars?|yen|円|万円))", re.I)
TIME_RE = re.compile(r"(\d+\s?(-\s?\d+\s?)?(hours?|days?|weeks?|months?|日|週間?|か月|ヶ月)\b|\bweek\s?\d|\bday\s?\d|\bQ[1-4]\b)", re.I)
PERCENT_RE = re.compile(r"(\d+(?:\.\d+)?)\s?%")
RISK_RE = re.compile(r"\b(risks?|assumptions?|threats?|downside|if [^.\n]{0,60}fails?)\b|リスク", re.I)
MITIGATION_RE = re.compile(r"\b(mitigat\w*|fallback|contingency|plan b|backup plan|rollback)\b|対策", re.I)


# ── rule-based scoring (pure functions) ───────────────────────────────────────

def _owner_words() -> tuple[str, ...]:
    from agents.personas import AGENTS
    nick = tuple(str(a.get("nickname", "")).lower() for a in AGENTS.values() if a.get("nickname"))
    return OWNER_WORDS + nick


def rule_score(plan: str, instruction: str) -> dict:
    text = plan or ""
    low = text.lower()
    n_items = len(action_items(text))
    owners = {w for w in _owner_words() if re.search(rf"(?<![a-z]){re.escape(w)}(?![a-z])", low)}
    has_money, has_time = bool(MONEY_RE.search(text)), bool(TIME_RE.search(text))
    absurd = any(float(p) > 100 for p in PERCENT_RE.findall(text))
    numbers = 2 if has_money and has_time else 1 if has_money or has_time else 0
    if absurd:
        numbers = min(numbers, 1)
    risk, mitigation = bool(RISK_RE.search(text)), bool(MITIGATION_RE.search(text))

    keywords = {w for w in re.findall(r"[a-z]{4,}", instruction.lower()) if w not in STOP_WORDS}
    ratio = sum(1 for w in keywords if w in low) / len(keywords) if keywords else 1.0
    fit = 2 if ratio >= 0.6 else 1 if ratio >= 0.3 else 0
    prompt_numbers = re.findall(r"\d+", instruction)
    if any(n not in text for n in prompt_numbers):
        fit = min(fit, 1)

    scores = {
        "actions": 2 if n_items >= 5 else 1 if n_items >= 2 else 0,
        "owners": 2 if len(owners) >= 3 else 1 if owners else 0,
        "numbers": numbers,
        "risks": 2 if risk and mitigation else 1 if risk or mitigation else 0,
        "fit": fit,
    }
    scores["total"] = sum(scores[c] for c in CRITERIA)
    return scores


# ── LLM-as-judge ──────────────────────────────────────────────────────────────

def judge_prompt(plan: str, instruction: str) -> str:
    keys = ", ".join(f'"{c}": 0' for c in CRITERIA)
    return (f"{JUDGE_RUBRIC}\n\n[CEO instruction]\n{instruction}\n\n[Plan to score]\n{plan}\n\n"
            f'Reply with JSON only, exactly these keys: {{{keys}, "comment": "one sentence"}}')


def parse_judge(reply: str) -> dict | None:
    """Pull the first JSON object out of the judge's reply; clamp scores to 0-2. None if unusable."""
    m = re.search(r"\{.*\}", reply or "", re.S)
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
    except ValueError:
        return None
    if not isinstance(data, dict) or not all(c in data for c in CRITERIA):
        return None
    try:
        scores = {c: max(0, min(2, int(round(float(data[c]))))) for c in CRITERIA}
    except (TypeError, ValueError):
        return None
    scores["total"] = sum(scores[c] for c in CRITERIA)
    scores["comment"] = str(data.get("comment", ""))[:200]
    return scores


def judge_score(chat: ChatFn, plan: str, instruction: str) -> tuple[dict | None, str | None]:
    try:
        reply = chat(JUDGE_SYSTEM, judge_prompt(plan, instruction)).text
    except LocalModelError as e:
        return None, str(e)[:200]
    scores = parse_judge(reply)
    return (scores, None) if scores else (None, f"unparseable judge reply: {reply[:80]!r}")


# ── the two variants ──────────────────────────────────────────────────────────

def _tokens(results: list[ChatResult]) -> tuple[int | None, int | None]:
    if not results or any(r.prompt_tokens is None or r.completion_tokens is None for r in results):
        return None, None
    return sum(r.prompt_tokens for r in results), sum(r.completion_tokens for r in results)


def run_single(chat: ChatFn, instruction: str) -> tuple[str, list[ChatResult], dict]:
    r = chat(SINGLE_SYSTEM, f"[CEO instruction]\n{instruction}\n\n{PLAN_REQUEST}")
    return r.text, [r], {"final_plan": r.text}


def run_board(chat: ChatFn, instruction: str) -> tuple[str, list[ChatResult], dict]:
    import agents.board_meeting as board
    from agents.personas import AGENTS

    calls: list[ChatResult] = []

    async def call_agent(agent_key: str, prompt: str) -> str:
        r = await anyio.to_thread.run_sync(lambda: chat(AGENTS[agent_key]["personality"], prompt))
        calls.append(r)
        return r.text

    original = board.call_agent
    board.call_agent = call_agent
    try:
        log = anyio.run(board.board_meeting, instruction)
    finally:
        board.call_agent = original
    return log.get("final_plan", ""), calls, dict(log)


def error_text(e: BaseException) -> str:
    """Readable message; unwraps the ExceptionGroup that anyio raises when a parallel executive fails."""
    if isinstance(e, BaseExceptionGroup):
        return "; ".join(error_text(x) for x in e.exceptions)[:300]
    return f"{type(e).__name__}: {e}"[:300]


def evaluate(chat: ChatFn, *, repeats: int = 1, judge: bool = True, instructions=None) -> list[dict]:
    rows = []
    for idx, instruction in enumerate(instructions or INSTRUCTIONS):
        for rep in range(repeats):
            for variant in VARIANTS:
                t0 = time.perf_counter()
                error, plan, calls, outputs = None, "", [], {}
                try:
                    plan, calls, outputs = (run_single if variant == "single" else run_board)(chat, instruction)
                except Exception as e:  # record failures (incl. errors raised inside the task group)
                    error = error_text(e)
                latency = time.perf_counter() - t0
                tin, tout = _tokens(calls)
                row = {"instruction_id": idx, "repeat": rep, "variant": variant,
                       "latency_s": round(latency, 2), "calls": len(calls),
                       "prompt_tokens": tin, "completion_tokens": tout,
                       "models": sorted({c.model for c in calls}), "error": error, "plan": plan, "outputs": outputs,
                       "rule": rule_score(plan, instruction) if plan else None,
                       "judge": None, "judge_error": None}
                if judge and plan:
                    row["judge"], row["judge_error"] = judge_score(chat, plan, instruction)
                rows.append(row)
                print(f"  prompt {idx} rep {rep} {variant:6s} {latency:6.1f}s "
                      f"rule={row['rule']['total'] if row['rule'] else '-'} "
                      f"judge={row['judge']['total'] if row['judge'] else '-'}"
                      f"{' ERROR' if error else ''}", flush=True)
    return rows


def summarise(rows: list[dict]) -> dict:
    out = {}
    for v in VARIANTS:
        ok = [r for r in rows if r["variant"] == v and not r["error"]]
        judged = [r["judge"]["total"] for r in ok if r["judge"]]
        toks = [r["prompt_tokens"] + r["completion_tokens"] for r in ok if r["prompt_tokens"] is not None]
        out[v] = {
            "runs": len([r for r in rows if r["variant"] == v]), "ok": len(ok),
            "rule_mean": round(statistics.mean(r["rule"]["total"] for r in ok), 2) if ok else None,
            "judge_mean": round(statistics.mean(judged), 2) if judged else None,
            "latency_s_mean": round(statistics.mean(r["latency_s"] for r in ok), 1) if ok else None,
            "tokens_mean": round(statistics.mean(toks)) if toks else None,
            "criteria_rule_mean": {c: round(statistics.mean(r["rule"][c] for r in ok), 2) for c in CRITERIA} if ok else None,
        }
    return out


# ── fake model for --dry-run ──────────────────────────────────────────────────

def fake_chat(system: str, user: str) -> ChatResult:
    """Canned replies so the whole pipeline can be checked without a server. Not a quality signal."""
    if system == JUDGE_SYSTEM:
        text = '{"actions": 1, "owners": 1, "numbers": 1, "risks": 1, "fit": 1, "comment": "dry run"}'
    else:
        text = ("1. Engineering builds the package in 2 weeks\n2. Marketing prepares a $500 campaign\n"
                "3. Finance tracks costs\n- Risk: slow sign-ups; fallback: discount for the first 3 shops")
    return ChatResult(text=text, model="dry-run", prompt_tokens=len(system + user) // 4,
                      completion_tokens=len(text) // 4, duration_s=0.0)


# ── report ────────────────────────────────────────────────────────────────────

def _fmt(v, suffix=""):
    return "n/a" if v is None else f"{v}{suffix}"


def write_report(result: dict, path: Path) -> None:
    s, rows = result["summary"], result["rows"]
    mode = "DRY RUN (canned replies, numbers are not real)" if result["dry_run"] else "real run, local model"
    lines = [
        "# Local model evaluation — single answer vs board meeting",
        "",
        f"Date (UTC): {result['date']}  ",
        f"Mode: {mode}  ",
        f"Model: `{result['model']}` via `{result['base_url']}`  ",
        f"Rubric: [docs/eval-rubric.md](../docs/eval-rubric.md) (5 criteria x 0-2, max 10)  ",
        f"Judge: {'same local model' if result['judge'] else 'off'}",
        "",
        "## Summary",
        "",
        "| Variant | OK / runs | Rule score (mean /10) | Judge score (mean /10) | Latency (mean) | Tokens (mean, in + out) |",
        "|---|---|---|---|---|---|",
    ]
    for v in VARIANTS:
        x = s[v]
        lines.append(f"| {v} | {x['ok']} / {x['runs']} | {_fmt(x['rule_mean'])} | {_fmt(x['judge_mean'])} | "
                     f"{_fmt(x['latency_s_mean'], ' s')} | {_fmt(x['tokens_mean'])} |")
    lines += ["", "Rule score per criterion (mean, 0-2):", "",
              "| Variant | " + " | ".join(CRITERIA) + " |", "|---|" + "---|" * len(CRITERIA)]
    for v in VARIANTS:
        crit = s[v]["criteria_rule_mean"] or {}
        lines.append(f"| {v} | " + " | ".join(_fmt(crit.get(c)) for c in CRITERIA) + " |")
    lines += ["", "## Per prompt", "",
              "| Prompt | Rep | Variant | Rule /10 | Judge /10 | Latency | Calls | Tokens in / out | Note |",
              "|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        note = r["error"] or r["judge_error"] or (r["judge"] or {}).get("comment", "")
        note = (note or "").replace("|", "/").replace("\n", " ")[:120]
        lines.append(
            f"| {r['instruction_id']}: {result['instructions'][r['instruction_id']][:40]}... | {r['repeat']} | {r['variant']} | "
            f"{_fmt((r['rule'] or {}).get('total'))} | {_fmt((r['judge'] or {}).get('total'))} | {r['latency_s']} s | "
            f"{r['calls']} | {_fmt(r['prompt_tokens'])} / {_fmt(r['completion_tokens'])} | {note} |")
    lines += [
        "",
        "## Method",
        "- **single**: one call with a neutral planner system prompt, asked for the same plan the COO writes at the end of the board meeting.",
        "- **board**: the real `agents/board_meeting.py` flow; the COO's merged `final_plan` is scored. The run includes the PM's WBS call, so latency and tokens cover 6 calls.",
        "- Both use the same local model, so the difference comes from the structure, not the model.",
        "- Rule and judge scores follow [docs/eval-rubric.md](../docs/eval-rubric.md). Judge calls are not counted in latency or tokens.",
        "",
        "## Limitations",
        "- Small sample (3 fictional prompts). Indicative only.",
        "- Rule checks measure structure, not judgement; a small local judge scoring its own model's output is biased and noisy.",
        "- Tokens are those reported by the server (`usage`); n/a if it did not report them.",
        "- Latency depends on the machine (CPU vs GPU) and whether Ollama runs requests in parallel (`OLLAMA_NUM_PARALLEL`).",
        "",
        f"Raw outputs (one JSON per run, plus summary.json): `eval/local/{result['run_id']}/`",
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def save_raw(result: dict, folder: Path) -> None:
    """One JSON per run (prompt, repeat, variant) with every agent output, plus summary.json."""
    folder.mkdir(parents=True, exist_ok=True)
    meta = {k: v for k, v in result.items() if k != "rows"}
    for r in result["rows"]:
        name = f"p{r['instruction_id']}-r{r['repeat']}-{r['variant']}.json"
        record = {**r, "instruction": result["instructions"][r["instruction_id"]], "model": result["model"],
                  "date": result["date"]}
        (folder / name).write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
    (folder / "summary.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


# ── CLI ───────────────────────────────────────────────────────────────────────

def main(argv: list[str] | None = None) -> dict:
    base_env, model_env, timeout_env = llm_provider.ollama_settings()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="canned replies: no server, no network")
    ap.add_argument("--base-url", default=base_env, help=f"OpenAI-compatible endpoint (default {base_env})")
    ap.add_argument("--model", default=model_env, help=f"model tag (default {model_env})")
    ap.add_argument("--timeout", type=float, default=timeout_env, help=f"seconds per request (default {timeout_env:g})")
    ap.add_argument("--max-tokens", type=int, default=llm_provider.max_tokens(),
                    help=f"cap on output tokens per call (default {llm_provider.max_tokens()})")
    ap.add_argument("--repeats", type=int, default=1)
    ap.add_argument("--no-judge", action="store_true", help="rule scores only")
    ap.add_argument("--out-dir", type=Path, default=ROOT / "eval")
    args = ap.parse_args(argv)

    if args.dry_run:
        chat, model = fake_chat, "dry-run"
    else:
        try:
            llm_provider.check_server(args.base_url, args.model)
        except LocalModelError as e:
            sys.exit(f"Local model not ready: {e}")
        model = args.model

        def chat(system: str, user: str) -> ChatResult:
            return llm_provider.ollama_chat(system, user, base_url=args.base_url, model=args.model,
                                            timeout=args.timeout, max_tokens_out=args.max_tokens)

    rows = evaluate(chat, repeats=args.repeats, judge=not args.no_judge)
    date = datetime.now(timezone.utc).isoformat(timespec="seconds")
    run_id = date.replace(":", "").replace("+0000", "Z") + ("-dry" if args.dry_run else "")
    result = {"date": date, "run_id": run_id, "dry_run": args.dry_run, "model": model, "base_url": args.base_url,
              "max_tokens": None if args.dry_run else args.max_tokens, "timeout_s": args.timeout,
              "judge": not args.no_judge, "repeats": args.repeats, "instructions": list(INSTRUCTIONS),
              "summary": summarise(rows), "rows": rows}
    save_raw(result, args.out_dir / "local" / run_id)
    write_report(result, args.out_dir / ("LOCAL_REPORT-dry.md" if args.dry_run else "LOCAL_REPORT.md"))
    print(json.dumps(result["summary"], ensure_ascii=False, indent=2))
    return result


if __name__ == "__main__":
    main()
