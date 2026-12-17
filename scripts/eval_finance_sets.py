"""Evaluate the Finance expense check on the local model over the fictional expense sets.

Each set in eval/finance-sets/sets.json (id, date, vendor, description, amount per expense, plus the
month's budgets) goes through agent_runner.run_expense_check, one set at a time: the model only
labels each expense with a category (JSON, schema-checked, one retry), and
company/agents/finance_calc.py does every total and budget comparison. Only after the runs are the
reference labels (eval/finance-sets/labels.json, written from docs/finance-eval-rules.md) loaded,
to score the run. The labels are never sent to the model.

Usage:
    python scripts/eval_finance_sets.py --dry-run          # canned replies, no server, no network
    python scripts/eval_finance_sets.py                    # real run against Ollama (free, local)
    python scripts/eval_finance_sets.py --rules-in-prompt  # also state the category rules in the prompt
    python scripts/eval_finance_sets.py --rescore eval/finance-sets/runs/<run-id> [--sets-file ... --labels-file ...]
        # no model call: score a recorded run again, with the "needs review" flags, into rescore.json / rescore.md

Writes eval/finance-sets/runs/<run-id>/ (<run-id>-dry for a dry run): one <set-id>.json per set
(prompts, raw replies, parsed categories, the code-computed report, time and tokens) and
summary.json + summary.md with the scores. No local file paths or user names are written.
"""
from __future__ import annotations

import argparse
import json
import os
import re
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
SETS_DIR = ROOT / "eval" / "finance-sets"

# The rules of docs/finance-eval-rules.md in prompt form, used only with --rules-in-prompt.
# Written from the rules document, not from the labels.
RULES_PROMPT = """\
- Software: software licences, SaaS and app subscriptions (travel apps too), hosting, cloud storage add-ons, domains, SSL certificates.
- Travel: trains, flights, taxis, rail-pass top-ups, parking, hotels and lodging, and the employee's own meals on a business trip.
- Office supplies: stationery, paper, toner, furniture, computer hardware including laptops, monitors, accessories, staff business cards, postage and courier.
- Marketing: ads, printed promotional material, event and booth fees, sponsorships, giveaways, things made for a promotional event, and client entertainment (meals, drinks or gifts for clients or prospective clients).
1. What was bought decides, not how it was paid: ignore which card paid (a "travel card" or "marketing card").
2. A refund or credit ("Refund: ...") takes the category of the purchase it reverses.
3. A meal, coffee or gift with or for a client or prospective client is Marketing, also on a business trip.
4. A meal on a business trip with no client present is Travel.
5. Laptops and other hardware are Office supplies, even with software preinstalled; software bought separately for them is Software.
6. Things bought only for a promotional event or campaign are Marketing; staff business cards are Office supplies.
7. Postage and courier are Office supplies, whatever is sent.
8. Label each line on its own; a repeated (duplicate) charge gets the same category as the original."""


def load_sets(path: Path | None = None) -> dict:
    return json.loads((path or SETS_DIR / "sets.json").read_text(encoding="utf-8"))


def load_labels(path: Path | None = None) -> dict[str, dict[str, str]]:
    """{set id: {expense id (str): reference category}}. Read only for scoring, after the model runs."""
    data = json.loads((path or SETS_DIR / "labels.json").read_text(encoding="utf-8"))
    return {sid: {i: v["category"] for i, v in items.items()} for sid, items in data["labels"].items()}


def score_set(s: dict, labels: dict[str, str], calculation: dict) -> dict:
    """Compare one run's code-computed result with the reference computed by the same code from the labels."""
    ref_assign = [{"id": int(i), "category": c} for i, c in labels.items()]
    ref = finance_calc.compute(s["expenses"], s["budgets"], ref_assign)
    got = calculation["assigned"]
    by_id = {str(e["id"]): e for e in s["expenses"]}
    wrong = []
    for i, cat in labels.items():
        if got.get(i) != cat:
            e = by_id[i]
            wrong.append({"id": int(i), "vendor": e.get("vendor"), "description": e["description"],
                          "amount": e["amount"], "reference": cat, "model": got.get(i)})
    # "Needs review" flags as the code computes them for this run (older recordings: recomputed, no confidence).
    review = calculation.get("review") or finance_calc.review_flags(calculation, s["expenses"])
    unc_ids = {u["id"] for u in review["uncategorized"]}
    low_ids = {x["id"] for x in review["low_confidence"]}
    near_cats = {n["category"] for n in review["near_budget"]}
    for w in wrong:
        w["flagged"] = (["uncategorized"] if w["id"] in unc_ids else []) + (["low_confidence"] if w["id"] in low_ids else [])
    calls = {}
    for c in s["budgets"]:
        ref_over = ref["categories"][c]["status"] == "over"
        run_over = calculation["categories"][c]["status"] == "over"
        calls[c] = {"reference": ref["categories"][c]["status"], "run": calculation["categories"][c]["status"],
                    "reference_spent": ref["categories"][c]["spent"], "run_spent": calculation["categories"][c]["spent"],
                    "budget": s["budgets"][c], "correct": ref_over == run_over, "near_budget_flag": c in near_cats}
        if not calls[c]["correct"]:
            # the wrong or missing labels that moved money into or out of this category
            causes = [w for w in wrong if c in (w["reference"], w["model"])]
            calls[c]["causes"] = [w["id"] for w in causes]
            calls[c]["caught"] = c in near_cats or any(w["flagged"] for w in causes)
    n = len(s["expenses"])
    wrong_calls = [v for v in calls.values() if not v["correct"]]
    return {"items": n, "correct": n - len(wrong), "uncategorized": len(calculation["uncategorized"]),
            "overrun_calls_correct": sum(v["correct"] for v in calls.values()), "overrun_calls": len(calls),
            "overrun_detail": calls, "wrong": wrong,
            "wrong_flagged": sum(1 for w in wrong if w["flagged"]),
            "wrong_low_confidence": sum(1 for w in wrong if "low_confidence" in w["flagged"]),
            "low_confidence": len(low_ids), "low_confidence_on_correct": len(low_ids - {w["id"] for w in wrong}),
            "near_budget_flags": len(near_cats), "wrong_calls_caught": sum(1 for v in wrong_calls if v["caught"])}


def _pct(a: int, b: int) -> str:
    return f"{100 * a / b:.1f}%" if b else "n/a"


def summarize(rows: list[dict]) -> dict:
    """Overall numbers from the per-set rows (each row: score_set() output plus retries, time and tokens)."""
    tot = lambda k: sum(r[k] for r in rows)  # noqa: E731
    return {"sets": len(rows), "items": tot("items"), "correct": tot("correct"),
            "category_accuracy": _pct(tot("correct"), tot("items")),
            "uncategorized": tot("uncategorized"), "uncategorized_rate": _pct(tot("uncategorized"), tot("items")),
            "overrun_calls_correct": tot("overrun_calls_correct"), "overrun_calls": tot("overrun_calls"),
            "retries": tot("retries"), "failed_sets": sum(1 for r in rows if not r["classification_ok"]),
            "wrong": tot("items") - tot("correct"), "wrong_flagged": tot("wrong_flagged"),
            "wrong_low_confidence": tot("wrong_low_confidence"), "low_confidence": tot("low_confidence"),
            "low_confidence_on_correct": tot("low_confidence_on_correct"), "near_budget_flags": tot("near_budget_flags"),
            "wrong_calls": tot("overrun_calls") - tot("overrun_calls_correct"), "wrong_calls_caught": tot("wrong_calls_caught"),
            "model_time_s": round(sum(r["model_time_s"] or 0 for r in rows), 1),
            "prompt_tokens": tot("prompt_tokens"), "completion_tokens": tot("completion_tokens")}


def render_summary(meta: dict, rows: list[dict], overall: dict) -> str:
    lines = [f"# Finance eval run {meta['run_id']}", "",
             f"Model: {meta['model']} (local, Ollama) · rules in prompt: {'yes' if meta['rules_in_prompt'] else 'no'}"
             f"{' · sets: ' + meta['sets_file'] if meta.get('sets_file') else ''}"
             f"{' · DRY RUN (canned replies, no model)' if meta['dry_run'] else ''}", "",
             "| Set | Month | Items | Category accuracy | Uncategorized | Overrun calls correct | Retries | Model time | Tokens (prompt / completion) |",
             "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
    for r in rows:
        lines.append(f"| {r['set']} | {r['month']} | {r['items']} | {r['correct']}/{r['items']} | {r['uncategorized']} "
                     f"| {r['overrun_calls_correct']}/{r['overrun_calls']} | {r['retries']} | {r['model_time_s']} s "
                     f"| {r['prompt_tokens']:,} / {r['completion_tokens']:,} |")
    o = overall
    lines.append(f"| **All** | | **{o['items']}** | **{o['correct']}/{o['items']} ({o['category_accuracy']})** "
                 f"| **{o['uncategorized']} ({o['uncategorized_rate']})** | **{o['overrun_calls_correct']}/{o['overrun_calls']}** "
                 f"| **{o['retries']}** | **{o['model_time_s']} s** | **{o['prompt_tokens']:,} / {o['completion_tokens']:,}** |")
    lines += ["", "## Wrong or missing labels", "",
              "| Set | # | Vendor: description | Amount | Reference | Model | Flagged for review |",
              "|---|---:|---|---:|---|---|---|"]
    for r in rows:
        for w in r["wrong"]:
            flag = ", ".join(f.replace("_", " ") for f in w.get("flagged", [])) or "no"
            lines.append(f"| {r['set']} | {w['id']} | {w['vendor']}: {w['description']} | {finance_calc.yen(w['amount'])} "
                         f"| {w['reference']} | {w['model'] or '(uncategorized)'} | {flag} |")
    lines += ["", "## Wrong over / not-over calls", ""]
    bad = [(r["set"], c, d) for r in rows for c, d in r["overrun_detail"].items() if not d["correct"]]
    lines += [f"- {sid} {c}: reference {d['reference']} ({finance_calc.yen(d['reference_spent'])}), "
              f"run {d['run']} ({finance_calc.yen(d['run_spent'])}), budget {finance_calc.yen(d['budget'])}; "
              f"caused by #{', #'.join(str(i) for i in d['causes']) or '-'}; "
              f"{'flagged for review' if d['caught'] else 'not flagged'}"
              f"{' (near budget)' if d['near_budget_flag'] else ''}" for sid, c, d in bad] or ["- none"]
    lines += ["", "## Needs-review flags (computed by code)", "",
              f"- Wrong or missing labels flagged (uncategorized or low confidence): {o['wrong_flagged']}/{o['wrong']} "
              f"(low confidence: {o['wrong_low_confidence']})",
              f"- Low-confidence marks: {o['low_confidence']} ({o['low_confidence_on_correct']} on labels that were right)",
              f"- Categories flagged near budget (±{finance_calc.NEAR_BUDGET_PCT}%): {o['near_budget_flags']} of {o['overrun_calls']}",
              f"- Wrong over / not-over calls flagged (near budget, or a cause flagged): {o['wrong_calls_caught']}/{o['wrong_calls']}"]
    return "\n".join(lines) + "\n"


_ID_LINE = re.compile(r"^(\d+)\. ", re.M)


def _canned_chat(system: str, user: str, **_) -> ChatResult:
    """Dry run: label every expense in the prompt with the first allowed category (no model, no labels)."""
    first = re.search(r'Allowed categories \(use the exact spelling\): "([^"]+)"', user).group(1)
    expenses_part = user.split("Expenses:\n", 1)[1]
    ids = [int(i) for i in _ID_LINE.findall(expenses_part)]
    text = json.dumps({"assignments": [{"id": i, "category": first} for i in ids]})
    return ChatResult(text=text, model="dry-run", prompt_tokens=0, completion_tokens=0, duration_s=0.0)


class _DryProvider:
    """Stands in for agents.llm_provider in a dry run (same names the runner uses)."""
    LocalModelError = llm_provider.LocalModelError
    ollama_settings = staticmethod(llm_provider.ollama_settings)
    ollama_chat = staticmethod(_canned_chat)


def score_records(records: list[tuple[dict, dict]], labels: dict[str, dict[str, str]]) -> list[dict]:
    """One row per (set, recording): score_set() plus retries, time and tokens from the recording."""
    rows = []
    for s, rec in records:
        rows.append({"set": s["id"], "month": s["month"], **score_set(s, labels[s["id"]], rec["calculation"]),
                     "classification_ok": rec["classification_ok"], "retries": max((rec["calls"] or 1) - 1, 0),
                     "model_time_s": rec["model_time_s"], "prompt_tokens": rec["prompt_tokens"] or 0,
                     "completion_tokens": rec["completion_tokens"] or 0})
    return rows


def rescore(run_dir: Path, sets_file: Path, labels_file: Path) -> Path:
    """Score a recorded run again with the current scoring (needs-review flags included). No model call.

    Reads <run_dir>/summary.json and the per-set recordings, leaves them unchanged, and writes
    rescore.json and rescore.md next to them.
    """
    old = json.loads((run_dir / "summary.json").read_text(encoding="utf-8"))
    by_id = {s["id"]: s for s in load_sets(sets_file)["sets"]}
    records = [(by_id[r["set"]], json.loads((run_dir / f"{r['set']}.json").read_text(encoding="utf-8")))
               for r in old["per_set"]]
    rows = score_records(records, load_labels(labels_file))
    meta = {k: v for k, v in old.items() if k not in ("overall", "per_set")}
    meta["rescored_with"] = "scripts/eval_finance_sets.py --rescore (current scoring incl. needs-review flags; no model call)"
    overall = summarize(rows)
    (run_dir / "rescore.json").write_text(json.dumps({**meta, "overall": overall, "per_set": rows}, ensure_ascii=False,
                                                     indent=2) + "\n", encoding="utf-8", newline="\n")
    md = render_summary(meta, rows, overall).replace("# Finance eval run", "# Finance eval run (rescored, no model call)", 1)
    (run_dir / "rescore.md").write_text(md, encoding="utf-8", newline="\n")
    print(f"Rescored {run_dir.name}: wrong labels flagged {overall['wrong_flagged']}/{overall['wrong']}, "
          f"wrong calls flagged {overall['wrong_calls_caught']}/{overall['wrong_calls']}")
    return run_dir


def main(argv: list[str] | None = None) -> Path:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true", help="canned replies, no server")
    ap.add_argument("--rules-in-prompt", action="store_true", help="state the category rules in the prompt")
    ap.add_argument("--sets", help="comma-separated set ids (default: all)")
    ap.add_argument("--sets-file", default=str(SETS_DIR / "sets.json"))
    ap.add_argument("--labels-file", default=str(SETS_DIR / "labels.json"))
    ap.add_argument("--out-dir", default=str(SETS_DIR / "runs"))
    ap.add_argument("--rescore", metavar="RUN_DIR", help="score a recorded run again (no model call)")
    args = ap.parse_args(argv)
    if args.rescore:
        return rescore(Path(args.rescore), Path(args.sets_file), Path(args.labels_file))

    import agent_runner as ar
    import local_runner
    if not args.dry_run:
        llm_provider.check_server()
    data = load_sets(Path(args.sets_file))
    chosen = set(args.sets.split(",")) if args.sets else None
    sets = [s for s in data["sets"] if chosen is None or s["id"] in chosen]
    rules = RULES_PROMPT if args.rules_in_prompt else None

    started = datetime.now(timezone.utc)
    run_id = started.strftime("%Y-%m-%dT%H%M%SZ") + ("-dry" if args.dry_run else "")
    out = Path(args.out_dir) / run_id
    out.mkdir(parents=True, exist_ok=True)
    saved_env, saved_provider = os.environ.get("STAFF_LOCAL_DEPTS"), local_runner._llm_provider
    os.environ["STAFF_LOCAL_DEPTS"] = DEPARTMENT
    if args.dry_run:
        local_runner._llm_provider = lambda: _DryProvider
    records = []
    try:
        for s in sets:  # one set at a time: the model runs on this machine's CPU
            print(f"\n=== {s['id']} ({s['month']}, {len(s['expenses'])} expenses) ===", flush=True)
            res = ar.run_expense_check(AGENT, s["expenses"], s["budgets"], rules=rules)
            rec = {"set": s["id"], "month": s["month"], "model": res.model, "is_error": res.is_error,
                   "calls": res.usage.get("calls"), "model_time_s": res.usage.get("duration_s"),
                   "prompt_tokens": res.usage.get("prompt_tokens"),
                   "completion_tokens": res.usage.get("completion_tokens"),
                   "system_prompt": res.system_prompt, "task": res.user_prompt,
                   "input": {"expenses": s["expenses"], "budgets": s["budgets"]},
                   "attempts": [vars(a) for a in res.attempts], "classification_ok": res.classification_ok,
                   "failure": res.failure, "parsed_categories": res.calculation["assigned"],
                   "model_note": res.note, "model_note_dropped": res.note_dropped,
                   "calculation": res.calculation, "report": res.report}
            (out / f"{s['id']}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=2) + "\n",
                                                 encoding="utf-8", newline="\n")
            records.append((s, rec))
    finally:
        local_runner._llm_provider = saved_provider
        if saved_env is None:
            os.environ.pop("STAFF_LOCAL_DEPTS", None)
        else:
            os.environ["STAFF_LOCAL_DEPTS"] = saved_env

    # Scoring: the reference labels are read only now, after every model call.
    rows = score_records(records, load_labels(Path(args.labels_file)))
    base_url, model, timeout = llm_provider.ollama_settings()
    meta = {"run_id": run_id, "date": started.isoformat(timespec="seconds"), "dry_run": args.dry_run,
            "model": records[0][1]["model"] if records else model, "base_url": base_url,
            "max_tokens": llm_provider.max_tokens(), "timeout_s": timeout, "agent": AGENT,
            "department": DEPARTMENT, "rules_in_prompt": bool(rules), "sets_file": Path(args.sets_file).name,
            "path": "agent_runner.run_expense_check: model returns categories as JSON, code calculates (finance_calc)",
            "prompt_shows": "expense id, vendor and description (no date, amount, budget or label)"}
    overall = summarize(rows)
    (out / "summary.json").write_text(json.dumps({**meta, "overall": overall, "per_set": rows}, ensure_ascii=False,
                                                 indent=2) + "\n", encoding="utf-8", newline="\n")
    (out / "summary.md").write_text(render_summary(meta, rows, overall), encoding="utf-8", newline="\n")
    print(f"\nSaved {out.relative_to(ROOT).as_posix() if out.is_relative_to(ROOT) else out.name}")
    print(f"Category accuracy {overall['correct']}/{overall['items']} ({overall['category_accuracy']}), "
          f"uncategorized {overall['uncategorized']}, overrun calls {overall['overrun_calls_correct']}/"
          f"{overall['overrun_calls']}, retries {overall['retries']}, model time {overall['model_time_s']} s")
    return out


if __name__ == "__main__":  # pragma: no cover
    main()
