"""Expense check for the Finance staff on the local model: the model judges, code calculates.

The model is asked for one thing only: a category for each expense id, as JSON. Everything with
a number in it is done here in Python: totals per category, the comparison with each budget,
the overruns and the report text. Nothing the model leaves out can disappear:

- an expense the model omits, labels twice, or labels with a category that is not in the budget
  list goes to "uncategorized", with the reason;
- the category totals plus the uncategorized total always equal the input total (checked);
- if the model never returns valid JSON, every expense is uncategorized and the failure is recorded.

Amounts are whole yen (no rounding). A refund or credit is a negative amount and reduces the total
of the category it is labelled with; budgets are never negative.

Budget status, per category:
- "over"  : spent > budget (strictly greater; the overrun is spent - budget)
- "at"    : spent == budget (exactly at the budget is not an overrun)
- "under" : spent < budget

"Needs review" flags (review_flags), computed here, never by the model:
- (a) near budget: a category with budget > 0 whose spending is within +/-NEAR_BUDGET_PCT percent of
  the budget, i.e. abs(spent - budget) * 100 <= NEAR_BUDGET_PCT * budget, in whole yen. Exactly 5%
  is flagged; exactly at the budget is flagged; a budget of 0 is never flagged (any spending there is
  already "over"). Its over / not-over call could flip with one small mislabelled expense.
- (b) uncategorized: every expense in "uncategorized" (omitted, labelled twice, unknown category).
- (c) low confidence: an accepted label whose entry has "confidence": "low". "confidence" is
  optional; an entry without it (or with "high") is not flagged.

Retry rule: a reply that is not JSON, or JSON that does not match REPLY_SCHEMA (shape and types),
is sent back to the model once with the error message. Content problems inside a well-formed
reply (unknown category, missing, duplicate or unknown id) are not retried: they go to
"uncategorized" so a person sees them.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from collections.abc import Callable

MAX_ATTEMPTS = 2          # the first call plus one retry
NOTE_MAX_CHARS = 300
NEAR_BUDGET_PCT = 5       # "needs review" when spending is within +/-5% of the budget (inclusive)
CONFIDENCE_VALUES = ("high", "low")

# JSON Schema of the reply (draft 2020-12 vocabulary). schema_errors() checks exactly these rules;
# the allowed categories and ids are listed in the prompt and checked by compute(), not here.
REPLY_SCHEMA: dict = {
    "type": "object",
    "required": ["assignments"],
    "properties": {
        "assignments": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["id", "category"],
                "properties": {"id": {"type": "integer"}, "category": {"type": "string"},
                               "confidence": {"type": "string", "enum": list(CONFIDENCE_VALUES)}},
            },
        },
        "note": {"type": "string"},
    },
}


@dataclass
class Attempt:
    """One model call: the raw reply as received, and why it was rejected (None = accepted)."""
    reply: str
    error: str | None
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    duration_s: float | None = None


@dataclass
class Classification:
    """Outcome of classify(): the accepted reply (or None after MAX_ATTEMPTS failures) and every attempt."""
    assignments: list[dict] | None
    note: str | None
    attempts: list[Attempt] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return self.assignments is not None

    @property
    def failure(self) -> str | None:
        if self.ok:
            return None
        return f"No valid reply after {len(self.attempts)} attempt(s): {self.attempts[-1].error}"


# ── prompt ────────────────────────────────────────────────────────────────────

def _expense_line(e: dict) -> str:
    """'id. description', or 'id. vendor: description' when the expense names a vendor. Never the amount or date."""
    vendor = (e.get("vendor") or "").strip()
    return f'{e["id"]}. {vendor}: {e["description"]}' if vendor else f'{e["id"]}. {e["description"]}'


def classification_prompt(expenses: list[dict], categories: list[str], rules: str | None = None) -> str:
    """User message: the allowed categories, the schema and the expenses (id, vendor if any, description; no amounts).

    `rules`, if given, is a block of category rules placed before the expense list (used by the
    finance evaluation to measure the effect of stating the rules; off by default).
    """
    cats = ", ".join(f'"{c}"' for c in categories)
    items = "\n".join(_expense_line(e) for e in expenses)
    example = json.dumps({"assignments": [{"id": expenses[0]["id"] if expenses else 1, "category": categories[0],
                                           "confidence": "high"}],
                          "note": "optional short remark without any numbers"}, ensure_ascii=False)
    return (
        "Routine monthly expense check (fictional data). Your only job is to choose a budget category "
        "for each expense. Do not add up amounts or compare with budgets: the system does that.\n\n"
        f"Allowed categories (use the exact spelling): {cats}\n\n"
        "Reply with only one JSON object, no Markdown and no other text, matching this JSON Schema:\n"
        f"{json.dumps(REPLY_SCHEMA)}\n"
        f"Give exactly one entry per expense id. Example of the format: {example}\n"
        '"confidence" is optional: set it to "low" for an expense whose category you are unsure of, '
        '"high" otherwise.\n'
        f'"note" is optional: at most {NOTE_MAX_CHARS} characters and no numbers.\n\n'
        + (f"Category rules (follow them):\n{rules.strip()}\n\n" if rules else "")
        + f"Expenses:\n{items}"
    )


def retry_prompt(error: str) -> str:
    return (f"Your reply could not be used: {error}\n"
            "Reply again with only the JSON object described above, nothing else.")


# ── parsing and schema check ──────────────────────────────────────────────────

_FENCE = re.compile(r"^```[a-zA-Z]*\s*\n(.*)\n```$", re.S)


def schema_errors(obj) -> list[str]:
    """Every way `obj` breaks REPLY_SCHEMA (empty list = valid). bool is not accepted as an integer."""
    if not isinstance(obj, dict):
        return [f"top level must be an object, got {type(obj).__name__}"]
    errors = []
    if "assignments" not in obj:
        errors.append('missing required key "assignments"')
    elif not isinstance(obj["assignments"], list):
        errors.append('"assignments" must be an array')
    else:
        for i, item in enumerate(obj["assignments"]):
            if not isinstance(item, dict):
                errors.append(f"assignments[{i}] must be an object")
                continue
            for key in ("id", "category"):
                if key not in item:
                    errors.append(f'assignments[{i}] is missing "{key}"')
            if "id" in item and (not isinstance(item["id"], int) or isinstance(item["id"], bool)):
                errors.append(f'assignments[{i}].id must be an integer')
            if "category" in item and not isinstance(item["category"], str):
                errors.append(f'assignments[{i}].category must be a string')
            if "confidence" in item and item["confidence"] not in CONFIDENCE_VALUES:
                errors.append(f'assignments[{i}].confidence must be "high" or "low"')
    if "note" in obj and not isinstance(obj["note"], str):
        errors.append('"note" must be a string')
    return errors


def parse_reply(text: str) -> tuple[dict | None, str | None]:
    """(parsed object, None) for a valid reply, or (None, error message). One ``` fence around the JSON is tolerated."""
    raw = (text or "").strip()
    m = _FENCE.match(raw)
    if m:
        raw = m.group(1).strip()
    try:
        obj = json.loads(raw)
    except ValueError as e:
        return None, f"invalid JSON ({e})"
    errors = schema_errors(obj)
    if errors:
        return None, "does not match the schema: " + "; ".join(errors)
    return obj, None


ChatFn = Callable[..., object]  # (system, user, history=None) -> object with .text and token fields


def classify(chat: ChatFn, system: str, user: str, max_attempts: int = MAX_ATTEMPTS) -> Classification:
    """Ask the model; on invalid JSON or a schema error send the error back and ask again (once by default).

    `chat(system, user, history=...)` returns an object with text, prompt_tokens, completion_tokens and
    duration_s (agents.llm_provider.ChatResult). Server errors are not caught here.
    """
    attempts: list[Attempt] = []
    history: list[dict] = []
    prompt = user
    for _ in range(max_attempts):
        res = chat(system, prompt, history=history or None)
        obj, error = parse_reply(res.text)
        attempts.append(Attempt(reply=res.text, error=error, prompt_tokens=res.prompt_tokens,
                                completion_tokens=res.completion_tokens,
                                duration_s=round(res.duration_s, 1) if res.duration_s is not None else None))
        if obj is not None:
            return Classification(assignments=obj["assignments"], note=obj.get("note"), attempts=attempts)
        history += [{"role": "user", "content": prompt}, {"role": "assistant", "content": res.text}]
        prompt = retry_prompt(error)
    return Classification(assignments=None, note=None, attempts=attempts)


# ── calculation (no model involved) ───────────────────────────────────────────

def _check_input(expenses: list[dict], budgets: dict[str, int]) -> None:
    ids = [e["id"] for e in expenses]
    if len(set(ids)) != len(ids):
        raise ValueError("expense ids must be unique")
    for e in expenses:
        if not isinstance(e["amount"], int) or isinstance(e["amount"], bool):
            raise ValueError(f"expense {e['id']}: amount must be a whole number of yen (negative for a refund)")
    for cat, amount in budgets.items():
        if not isinstance(amount, int) or isinstance(amount, bool) or amount < 0:
            raise ValueError(f"budget {cat!r}: must be a non-negative whole number of yen")


def budget_status(spent: int, budget: int) -> str:
    """'over' only when spent is strictly greater than the budget; equal is 'at'."""
    if spent > budget:
        return "over"
    return "at" if spent == budget else "under"


def compute(expenses: list[dict], budgets: dict[str, int], assignments: list[dict] | None) -> dict:
    """Totals, budget status, overruns and uncategorized items from the model's labels.

    expenses: [{"id": int, "description": str, "amount": int}]; budgets: {category: yen};
    assignments: [{"id": int, "category": str}] as returned by the model, or None when there was
    no valid reply (then every expense is uncategorized).
    """
    _check_input(expenses, budgets)
    known_ids = {e["id"] for e in expenses}
    labels: dict[int, list[str]] = {e["id"]: [] for e in expenses}
    low: set[int] = set()
    ignored = []
    for a in assignments or []:
        if a["id"] in known_ids:
            labels[a["id"]].append(a["category"])
            if a.get("confidence") == "low":
                low.add(a["id"])
        else:
            ignored.append({"id": a["id"], "category": a["category"], "reason": "no expense with this id"})

    assigned: dict[int, str] = {}
    uncategorized = []
    for e in expenses:
        got = labels[e["id"]]
        if assignments is None:
            reason = "no valid model reply"
        elif not got:
            reason = "omitted by the model"
        elif len(got) > 1:
            reason = "labelled more than once: " + ", ".join(got)
        elif got[0] not in budgets:
            reason = f"unknown category {got[0]!r}"
        else:
            assigned[e["id"]] = got[0]
            continue
        uncategorized.append({"id": e["id"], "description": e["description"], "amount": e["amount"],
                              "reason": reason})

    amount_of = {e["id"]: e["amount"] for e in expenses}
    categories = {}
    for cat, budget in budgets.items():
        ids = [i for i, c in assigned.items() if c == cat]
        spent = sum(amount_of[i] for i in ids)
        categories[cat] = {"budget": budget, "spent": spent, "status": budget_status(spent, budget),
                           "difference": spent - budget, "expense_ids": ids}
    overruns = [{"category": c, "over_by": v["difference"]} for c, v in categories.items() if v["status"] == "over"]
    input_total = sum(amount_of.values())
    categorized_total = sum(v["spent"] for v in categories.values())
    uncategorized_total = sum(u["amount"] for u in uncategorized)
    reconciles = categorized_total + uncategorized_total == input_total
    if not reconciles:  # pragma: no cover - guards the invariant; every path above keeps it
        raise AssertionError("totals do not reconcile to the input total")
    result = {"categories": categories, "overruns": overruns, "uncategorized": uncategorized,
              "uncategorized_total": uncategorized_total, "ignored_assignments": ignored,
              "assigned": {str(i): c for i, c in assigned.items()}, "input_total": input_total,
              "categorized_total": categorized_total, "reconciles": reconciles,
              "low_confidence_ids": sorted(i for i in low if i in assigned)}
    result["review"] = review_flags(result, expenses)
    return result


def near_budget(spent: int, budget: int, pct: int = NEAR_BUDGET_PCT) -> bool:
    """True when budget > 0 and spent is within +/-pct percent of it, inclusive (whole-number arithmetic)."""
    return budget > 0 and abs(spent - budget) * 100 <= pct * budget


def review_flags(result: dict, expenses: list[dict]) -> dict:
    """The "needs review" list from a compute() result: (a) near budget, (b) uncategorized, (c) low confidence.

    Works on older results too: a result without "low_confidence_ids" (recorded before the field
    existed) has no low-confidence flags.
    """
    by_id = {e["id"]: e for e in expenses}
    near = [{"category": c, "budget": v["budget"], "spent": v["spent"], "difference": v["difference"]}
            for c, v in result["categories"].items() if near_budget(v["spent"], v["budget"])]
    unc = [{"id": u["id"], "description": u["description"], "amount": u["amount"], "reason": u["reason"]}
           for u in result["uncategorized"]]
    low = [{"id": i, "description": by_id[i]["description"], "amount": by_id[i]["amount"],
            "category": result["assigned"][str(i)]} for i in result.get("low_confidence_ids", [])]
    return {"near_budget_pct": NEAR_BUDGET_PCT, "near_budget": near, "uncategorized": unc, "low_confidence": low,
            "needs_review": bool(near or unc or low)}


def clean_note(note: str | None) -> tuple[str | None, str | None]:
    """(note to show, reason it was dropped). Notes with digits are dropped: every number comes from code."""
    if not note or not note.strip():
        return None, None
    if re.search(r"\d", note):
        return None, "note dropped: it contains digits (numbers come only from code)"
    note = note.strip()
    return (note[:NOTE_MAX_CHARS] + "…" if len(note) > NOTE_MAX_CHARS else note), None


def yen(n: int) -> str:
    return f"-¥{-n:,}" if n < 0 else f"¥{n:,}"


def render_report(result: dict, note: str | None = None, failure: str | None = None) -> str:
    """Markdown report built only from compute() output. The model's note, if any, is set apart at the end."""
    lines = ["## Monthly expense check (figures computed by code)", ""]
    if failure:
        lines += [f"**Model classification failed:** {failure}. Every expense is listed as uncategorized.", ""]
    lines += ["| Category | Budget | Spent | Status | Over (+) / under (-) budget |", "|---|---:|---:|---|---:|"]
    label = {"over": "OVER budget", "at": "exactly at budget", "under": "within budget"}
    for cat, v in result["categories"].items():
        lines.append(f"| {cat} | {yen(v['budget'])} | {yen(v['spent'])} | {label[v['status']]} | {yen(v['difference'])} |")
    lines += ["", "**Over budget** (spent strictly greater than budget):"]
    lines += [f"- {o['category']}: over by {yen(o['over_by'])}" for o in result["overruns"]] or ["- none"]
    lines += ["", f"**Uncategorized** ({len(result['uncategorized'])} items, {yen(result['uncategorized_total'])}):"]
    lines += [f"- #{u['id']} {u['description']}: {yen(u['amount'])} ({u['reason']})" for u in result["uncategorized"]] or ["- none"]
    if result["uncategorized"]:
        lines.append("- Budget status above leaves these out; assign them by hand before relying on it.")
    review = result.get("review")
    if review is not None:
        lines += ["", f"**Needs review** (flagged by code: spending within ±{review['near_budget_pct']}% of the budget, "
                      "uncategorized, or marked low confidence by the model):"]
        flagged = [f"- {n['category']}: spent {yen(n['spent'])} is within ±{review['near_budget_pct']}% of the "
                   f"{yen(n['budget'])} budget ({yen(n['difference'])})" for n in review["near_budget"]]
        flagged += [f"- #{u['id']} {u['description']}: uncategorized" for u in review["uncategorized"]]
        flagged += [f"- #{x['id']} {x['description']}: labelled {x['category']}, marked low confidence"
                    for x in review["low_confidence"]]
        lines += flagged or ["- nothing flagged"]
    if result["ignored_assignments"]:
        lines += ["", "**Ignored model labels** (ids not in the input): "
                  + ", ".join(f"#{a['id']} -> {a['category']}" for a in result["ignored_assignments"])]
    lines += ["", f"Check: categorized {yen(result['categorized_total'])} + uncategorized "
                  f"{yen(result['uncategorized_total'])} = input total {yen(result['input_total'])}."]
    if note:
        lines += ["", "---", "", "_Model note (not checked; contains no figures):_ " + note]
    return "\n".join(lines)
