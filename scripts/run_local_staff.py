"""Run one routine Finance task on a free local model (Ollama) through the staff agent runner, and record it.

The task is fixed and fictional: 12 expenses of the virtual company and 4 monthly budgets. Since
round 10 the model only judges and code calculates: agent_runner.run_expense_check() asks the
model for a category per expense id as JSON (schema-checked, one retry with the error message),
and company/agents/finance_calc.py does every total, budget comparison and the report text. The
run uses STAFF_LOCAL_DEPTS=経理, the usual staff prompt plus the Finance rules
(company/finance/CLAUDE.md) and a classifier note; the local model gets no tools.

Usage:
    python scripts/run_local_staff.py --dry-run     # canned reply: no server, no network
    python scripts/run_local_staff.py               # real run against Ollama (free, local)

Writes eval/local-staff/<run-id>/run.json (run-dry.json for a dry run): the prompts sent, every raw
model reply with its error (if rejected), the parsed categories, the code-computed calculation and
report, latency, token counts, the model tag and server URL, a reference answer computed by this
script from the hidden category labels (not shown to the model), and a comparison with it. No
local file paths or user names are written.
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
import finance_calc  # noqa: E402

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


def expenses() -> list[dict]:
    """The input for the check: id, description and amount (no category)."""
    return [{"id": i, "description": desc, "amount": amount} for i, (desc, amount, _) in enumerate(EXPENSES, 1)]


def task_text() -> str:
    """The classification prompt the model gets (descriptions only; amounts and budgets stay in code)."""
    return finance_calc.classification_prompt(expenses(), list(BUDGETS))


def reference() -> dict:
    """Totals per category from the hidden labels, and which categories are over budget (computed, not by a model)."""
    totals = {cat: 0 for cat in BUDGETS}
    for _, amount, cat in EXPENSES:
        totals[cat] += amount
    over = {cat: totals[cat] - BUDGETS[cat] for cat in BUDGETS if totals[cat] > BUDGETS[cat]}
    return {"categories": {desc: cat for desc, _, cat in EXPENSES}, "totals": totals,
            "over_budget": over, "grand_total": sum(totals.values())}


def compare(calculation: dict) -> dict:
    """How the run's result differs from the reference: the numbers in the README table come from here."""
    ref = reference()
    ref_cat = {i: cat for i, (_, _, cat) in enumerate(EXPENSES, 1)}
    assigned = {int(k): v for k, v in calculation["assigned"].items()}
    correct = sum(1 for i, cat in assigned.items() if ref_cat[i] == cat)
    status = {c: v["status"] for c, v in calculation["categories"].items()}
    return {
        "category_accuracy": f"{correct}/{len(EXPENSES)}",
        "uncategorized_items": len(calculation["uncategorized"]),
        "wrong_within_budget_calls": sorted(c for c in ref["over_budget"] if status[c] != "over"),
        "false_overruns": sorted(c for c, s in status.items() if s == "over" and c not in ref["over_budget"]),
        "totals_match_reference": {c: v["spent"] for c, v in calculation["categories"].items()} == ref["totals"],
    }


def _canned_reply() -> str:
    return json.dumps({"assignments": [{"id": i, "category": cat} for i, (_, _, cat) in enumerate(EXPENSES, 1)],
                       "note": "Dry run: canned reply, no model was called."})


CANNED_REPLY = _canned_reply()


def _canned_chat(system: str, user: str, **_) -> ChatResult:
    return ChatResult(text=CANNED_REPLY, model="dry-run", prompt_tokens=0, completion_tokens=0, duration_s=0.0)


def main(argv: list[str] | None = None) -> Path:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true", help="canned reply, no server")
    ap.add_argument("--out-dir", default=str(ROOT / "eval" / "local-staff"))
    args = ap.parse_args(argv)

    import agent_runner as ar
    import local_runner
    if not args.dry_run:
        llm_provider.check_server()

    started = datetime.now(timezone.utc)
    run_id = started.strftime("%Y-%m-%dT%H%M%SZ")
    saved_env, saved_provider = os.environ.get("STAFF_LOCAL_DEPTS"), local_runner._llm_provider
    os.environ["STAFF_LOCAL_DEPTS"] = DEPARTMENT
    if args.dry_run:
        local_runner._llm_provider = lambda: _DryProvider
    try:
        result = ar.run_expense_check(AGENT, expenses(), BUDGETS)
    finally:
        local_runner._llm_provider = saved_provider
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
        "path": "agent_runner.run_expense_check: model returns categories as JSON, code calculates (finance_calc)",
        "model": result.model,
        "base_url": base_url,
        "max_tokens": llm_provider.max_tokens(),
        "timeout_s": timeout,
        "is_error": result.is_error,
        "latency_s": result.usage.get("duration_s"),
        "calls": result.usage.get("calls"),
        "prompt_tokens": result.usage.get("prompt_tokens"),
        "completion_tokens": result.usage.get("completion_tokens"),
        "system_prompt": result.system_prompt,
        "task": result.user_prompt,
        "input": {"expenses": expenses(), "budgets": BUDGETS},
        "attempts": [vars(a) for a in result.attempts],
        "classification_ok": result.classification_ok,
        "failure": result.failure,
        "parsed_categories": result.calculation["assigned"],
        "model_note": result.note,
        "model_note_dropped": result.note_dropped,
        "calculation": result.calculation,
        "report": result.report,
        "reference": reference(),
        "comparison_to_reference": compare(result.calculation),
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
