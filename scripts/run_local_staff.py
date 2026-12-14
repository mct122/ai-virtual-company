"""Run one routine Finance task on a free local model (Ollama) through the staff agent runner, and record it.

The task is fixed and fictional: categorise 12 expenses of the virtual company and flag every
category over its monthly budget. The run goes through company/agents/agent_runner.py with
STAFF_LOCAL_DEPTS=経理, so it uses the same staff prompt as a Claude run plus the Finance rules
(company/finance/CLAUDE.md) and the text-only note; the local model gets no tools.

Usage:
    python scripts/run_local_staff.py --dry-run     # canned reply: no server, no network
    python scripts/run_local_staff.py               # real run against Ollama (free, local)

Writes eval/local-staff/<run-id>/run.json (run-dry.json for a dry run): the task text, the exact
system prompt sent, the unedited output, latency, token counts, the model tag and server URL, and
a reference answer computed by this script from the hidden category labels (not shown to the
model) so the output can be checked by hand. No local file paths or user names are written.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
for p in (str(ROOT), str(ROOT / "company" / "agents")):
    if p not in sys.path:
        sys.path.insert(0, p)

from agents import llm_provider  # noqa: E402
from agents.llm_provider import ChatResult  # noqa: E402

AGENT = "Reese"  # Finance Assistant (経理)
DEPARTMENT = "経理"

BUDGETS = {"Software": 30000, "Travel": 40000, "Office supplies": 15000, "Marketing": 50000}
# (description, amount in yen, reference category). The reference category is NOT sent to the model.
EXPENSES = [
    ("CloudNote team plan, monthly", 4800, "Software"),
    ("Train tickets, client visit to Maple Bakery", 8600, "Travel"),
    ("Printer paper and toner", 6200, "Office supplies"),
    ("Social ad boost for the spring campaign", 22000, "Marketing"),
    ("Hotel, 1 night, design workshop", 14500, "Travel"),
    ("PixelForge licence, 2 seats", 19000, "Software"),
    ("Whiteboard markers and sticky notes", 2400, "Office supplies"),
    ("Flyers printed for the local shop fair", 13000, "Marketing"),
    ("Taxi from the station to a client office", 3800, "Travel"),
    ("HostBay server, monthly", 9500, "Software"),
    ("Desk lamp for a new hire", 7500, "Office supplies"),
    ("Booth fee, small-business fair", 18000, "Marketing"),
]


def task_text() -> str:
    lines = [f"{i}. {desc} — ¥{amount:,}" for i, (desc, amount, _) in enumerate(EXPENSES, 1)]
    budgets = "\n".join(f"- {cat}: ¥{amt:,}" for cat, amt in BUDGETS.items())
    return ("Routine monthly expense check (fictional data). Categorise these 12 expenses into the "
            "four budget categories below, total each category, and flag every category that is over "
            "its monthly budget, with the amount it is over by.\n\n"
            f"Expenses this month:\n" + "\n".join(lines) + f"\n\nMonthly budgets:\n{budgets}")


def reference() -> dict:
    """Totals per category from the hidden labels, and which categories are over budget (computed, not by a model)."""
    totals = {cat: 0 for cat in BUDGETS}
    for _, amount, cat in EXPENSES:
        totals[cat] += amount
    over = {cat: totals[cat] - BUDGETS[cat] for cat in BUDGETS if totals[cat] > BUDGETS[cat]}
    return {"categories": {desc: cat for desc, _, cat in EXPENSES}, "totals": totals,
            "over_budget": over, "grand_total": sum(totals.values())}


CANNED_REPLY = "Dry run: canned reply, no model was called."


def _canned_chat(system: str, user: str, **_) -> ChatResult:
    return ChatResult(text=CANNED_REPLY, model="dry-run", prompt_tokens=0, completion_tokens=0, duration_s=0.0)


def main(argv: list[str] | None = None) -> Path:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true", help="canned reply, no server")
    ap.add_argument("--out-dir", default=str(ROOT / "eval" / "local-staff"))
    args = ap.parse_args(argv)

    import agent_runner as ar
    if not args.dry_run:
        llm_provider.check_server()

    started = datetime.now(timezone.utc)
    run_id = started.strftime("%Y-%m-%dT%H%M%SZ")
    task = task_text()
    saved_env, saved_provider = os.environ.get("STAFF_LOCAL_DEPTS"), ar._llm_provider
    os.environ["STAFF_LOCAL_DEPTS"] = DEPARTMENT
    if args.dry_run:
        ar._llm_provider = lambda: _DryProvider
    try:
        result = ar.run_agent_task(AGENT, task)
    finally:
        ar._llm_provider = saved_provider
        if saved_env is None:
            os.environ.pop("STAFF_LOCAL_DEPTS", None)
        else:
            os.environ["STAFF_LOCAL_DEPTS"] = saved_env
    base_url, model, timeout = llm_provider.ollama_settings()
    record = {
        "date": started.isoformat(timespec="seconds"),
        "run_id": run_id,
        "dry_run": args.dry_run,
        "agent": AGENT,
        "department": DEPARTMENT,
        "path": "agent_runner local text-only (STAFF_LOCAL_DEPTS), no tools",
        "model": result.model,
        "base_url": base_url,
        "max_tokens": llm_provider.max_tokens(),
        "timeout_s": timeout,
        "is_error": result.is_error,
        "latency_s": result.usage.get("duration_s"),
        "prompt_tokens": result.usage.get("prompt_tokens"),
        "completion_tokens": result.usage.get("completion_tokens"),
        "system_prompt": result.system_prompt,
        "task": task,
        "output": result.full_text,
        "reference": reference(),
    }
    out = Path(args.out_dir) / run_id
    out.mkdir(parents=True, exist_ok=True)
    path = out / ("run-dry.json" if args.dry_run else "run.json")
    path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"Saved {path.relative_to(ROOT) if path.is_relative_to(ROOT) else path.name}")
    return path


class _DryProvider:
    """Stands in for agents.llm_provider in a dry run (same names the runner uses)."""
    LocalModelError = llm_provider.LocalModelError
    ollama_settings = staticmethod(llm_provider.ollama_settings)
    ollama_chat = staticmethod(_canned_chat)


if __name__ == "__main__":  # pragma: no cover
    main()
