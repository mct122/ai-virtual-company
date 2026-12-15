"""Expense check on the local model: the model judges (categories as JSON), code calculates.

Unit tests for company/agents/finance_calc.py, and integration tests of the retry path and of
agent_runner.run_expense_check against the fake OpenAI-compatible server from test_local_model.py.
No Ollama, no paid API.
"""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "company" / "agents"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import finance_calc as fc  # noqa: E402
from test_local_model import FakeOllama, MODEL, free_port_url, no_sdk  # noqa: E402,F401
from agents import llm_provider as lp  # noqa: E402
import agent_runner as ar  # noqa: E402

BUDGETS = {"Software": 30000, "Travel": 40000, "Office supplies": 15000}
EXPENSES = [
    {"id": 1, "description": "Editor licence", "amount": 20000},
    {"id": 2, "description": "Train ticket", "amount": 8000},
    {"id": 3, "description": "Paper", "amount": 15000},
    {"id": 4, "description": "Cloud server", "amount": 12000},
]
ALL_RIGHT = [{"id": 1, "category": "Software"}, {"id": 2, "category": "Travel"},
             {"id": 3, "category": "Office supplies"}, {"id": 4, "category": "Software"}]


@pytest.fixture
def fake_server(monkeypatch):
    srv = FakeOllama()
    monkeypatch.setenv("OLLAMA_BASE_URL", srv.url)
    monkeypatch.setenv("OLLAMA_MODEL", MODEL)
    monkeypatch.setenv("OLLAMA_TIMEOUT", "5")
    yield srv
    srv.close()


def reply(assignments, **extra) -> str:
    return json.dumps({"assignments": assignments, **extra})


# ── unit: calculator ──────────────────────────────────────────────────────────

def test_compute_totals_status_and_exact_budget_edge():
    """UT-PY-138: totals per category from the labels; over = strictly greater (32,000 > 30,000), exactly at the budget is 'at', not an overrun; totals reconcile."""
    r = fc.compute(EXPENSES, BUDGETS, ALL_RIGHT)
    assert r["categories"]["Software"] == {"budget": 30000, "spent": 32000, "status": "over",
                                           "difference": 2000, "expense_ids": [1, 4]}
    assert r["categories"]["Office supplies"]["status"] == "at" and r["categories"]["Office supplies"]["difference"] == 0
    assert r["categories"]["Travel"]["status"] == "under" and r["categories"]["Travel"]["difference"] == -32000
    assert r["overruns"] == [{"category": "Software", "over_by": 2000}]
    assert r["uncategorized"] == [] and r["input_total"] == r["categorized_total"] == 55000 and r["reconciles"]
    assert (fc.budget_status(1, 0), fc.budget_status(0, 0), fc.budget_status(0, 1)) == ("over", "at", "under")
    one_more = fc.compute(EXPENSES + [{"id": 5, "description": "Pen", "amount": 1}], BUDGETS,
                          ALL_RIGHT + [{"id": 5, "category": "Office supplies"}])
    assert one_more["overruns"][-1] == {"category": "Office supplies", "over_by": 1}


def test_compute_omitted_expense_goes_to_uncategorized():
    """UT-PY-139: an expense the model leaves out is listed as uncategorized with its amount; category + uncategorized totals equal the input total."""
    r = fc.compute(EXPENSES, BUDGETS, ALL_RIGHT[:3])
    assert r["uncategorized"] == [{"id": 4, "description": "Cloud server", "amount": 12000,
                                   "reason": "omitted by the model"}]
    assert r["categories"]["Software"]["status"] == "under"  # the overrun hides until #4 is assigned
    assert r["categorized_total"] + r["uncategorized_total"] == r["input_total"] == 55000
    assert r["assigned"] == {"1": "Software", "2": "Travel", "3": "Office supplies"}


def test_compute_duplicates_and_unknown_ids():
    """UT-PY-140: an expense labelled twice (same or different category) is uncategorized, never counted twice; labels for ids not in the input are ignored and listed."""
    labels = ALL_RIGHT + [{"id": 2, "category": "Software"}, {"id": 3, "category": "Office supplies"},
                          {"id": 99, "category": "Travel"}]
    r = fc.compute(EXPENSES, BUDGETS, labels)
    reasons = {u["id"]: u["reason"] for u in r["uncategorized"]}
    assert reasons == {2: "labelled more than once: Travel, Software",
                       3: "labelled more than once: Office supplies, Office supplies"}
    assert r["ignored_assignments"] == [{"id": 99, "category": "Travel", "reason": "no expense with this id"}]
    assert r["categorized_total"] == 32000 and r["uncategorized_total"] == 23000 and r["reconciles"]


def test_compute_unknown_category():
    """UT-PY-141: a category that is not in the budget list (wrong spelling or invented) sends the expense to uncategorized; nothing is guessed."""
    labels = [dict(a) for a in ALL_RIGHT]
    labels[1]["category"], labels[2]["category"] = "Transport", "office supplies"
    r = fc.compute(EXPENSES, BUDGETS, labels)
    assert [(u["id"], u["reason"]) for u in r["uncategorized"]] == [
        (2, "unknown category 'Transport'"), (3, "unknown category 'office supplies'")]
    assert r["categories"]["Travel"]["spent"] == 0 and r["uncategorized_total"] == 23000


def test_compute_empty_input_no_reply_and_bad_input():
    """UT-PY-142: no expenses -> every category 0 and under; no valid reply (None) -> every expense uncategorized; duplicate input ids or non-integer amounts are refused (a negative amount is a refund and is allowed)."""
    r = fc.compute([], BUDGETS, [])
    assert r["input_total"] == 0 and r["overruns"] == [] and r["uncategorized"] == []
    assert {v["status"] for v in r["categories"].values()} == {"under"}
    assert fc.compute([], {}, None)["categories"] == {}
    failed = fc.compute(EXPENSES, BUDGETS, None)
    assert [u["reason"] for u in failed["uncategorized"]] == ["no valid model reply"] * 4
    assert failed["uncategorized_total"] == 55000 and failed["categorized_total"] == 0
    with pytest.raises(ValueError, match="unique"):
        fc.compute(EXPENSES + [EXPENSES[0]], BUDGETS, [])
    for bad in (12.5, "100", True):
        with pytest.raises(ValueError, match="amount"):
            fc.compute([{"id": 1, "description": "x", "amount": bad}], BUDGETS, [])
    with pytest.raises(ValueError, match="budget"):
        fc.compute([], {"Software": 1.5}, [])


def test_parse_reply_and_schema():
    """UT-PY-143: a valid reply (optionally in one ``` fence) parses; non-JSON, wrong shape or types (incl. true as an id) are rejected with the reason."""
    obj, err = fc.parse_reply("```json\n" + reply(ALL_RIGHT, note="ok") + "\n```")
    assert err is None and obj["assignments"] == ALL_RIGHT and obj["note"] == "ok"
    assert fc.parse_reply("Sure! " + reply(ALL_RIGHT))[1].startswith("invalid JSON")
    assert fc.parse_reply("")[1].startswith("invalid JSON")
    assert fc.parse_reply("[1]")[1] == "does not match the schema: top level must be an object, got list"
    assert fc.schema_errors({}) == ['missing required key "assignments"']
    assert fc.schema_errors({"assignments": {}}) == ['"assignments" must be an array']
    assert fc.schema_errors({"assignments": [1, {"id": True, "category": 3}, {}], "note": 5}) == [
        "assignments[0] must be an object", "assignments[1].id must be an integer",
        "assignments[1].category must be a string", 'assignments[2] is missing "id"',
        'assignments[2] is missing "category"', '"note" must be a string']
    assert fc.schema_errors({"assignments": [{"id": 1, "category": "Nope", "extra": "ignored"}]}) == []


def test_report_is_built_from_code_results_and_note_is_separate():
    """UT-PY-144: the report shows code totals, status, overruns, uncategorized and the reconciliation line; a model note goes below a rule, and a note with digits is dropped."""
    r = fc.compute(EXPENSES, BUDGETS, ALL_RIGHT[:3] + [{"id": 4, "category": "Hardware"}])
    text = fc.render_report(r, note="Check the cloud server label.")
    assert "| Software | ¥30,000 | ¥20,000 | within budget | -¥10,000 |" in text
    assert "| Office supplies | ¥15,000 | ¥15,000 | exactly at budget | ¥0 |" in text
    assert "- none" in text and "#4 Cloud server: ¥12,000 (unknown category 'Hardware')" in text
    assert "Check: categorized ¥43,000 + uncategorized ¥12,000 = input total ¥55,000." in text
    assert text.endswith("---\n\n_Model note (not checked; contains no figures):_ Check the cloud server label.")
    over = fc.render_report(fc.compute(EXPENSES, BUDGETS, ALL_RIGHT + [{"id": 7, "category": "Travel"}]),
                            failure=None)
    assert "- Software: over by ¥2,000" in over and "Ignored model labels** (ids not in the input): #7 -> Travel" in over
    assert "Model note" not in over
    failed = fc.render_report(fc.compute(EXPENSES, BUDGETS, None), failure="No valid reply after 2 attempt(s): x")
    assert "**Model classification failed:** No valid reply after 2 attempt(s): x." in failed
    assert fc.clean_note("Software is over by 2000 yen") == (None, "note dropped: it contains digits (numbers come only from code)")
    assert fc.clean_note("  ") == (None, None) and fc.clean_note(None) == (None, None)
    assert fc.clean_note("a" * 400)[0] == "a" * fc.NOTE_MAX_CHARS + "…"


def test_classification_prompt_has_no_amounts():
    """UT-PY-145: the prompt lists ids, descriptions, the allowed categories and the schema, and no amounts or budgets."""
    p = fc.classification_prompt(EXPENSES, list(BUDGETS))
    assert "1. Editor licence\n2. Train ticket" in p and '"Software", "Travel", "Office supplies"' in p
    assert json.dumps(fc.REPLY_SCHEMA) in p and "20000" not in p and "¥" not in p
    assert '"id": 1' in fc.classification_prompt([], ["Software"])  # example still well-formed


# ── integration: retry path against the fake server ───────────────────────────

def chat(system, user, history=None):
    return lp.ollama_chat(system, user, history=history)


def test_retry_once_with_the_error_message(fake_server):
    """IT-PY-061: invalid JSON first -> the model is asked again with its reply and the error in the history; the second, valid reply is used; both attempts are recorded."""
    fake_server.replies = ["Software: 1, 4", reply(ALL_RIGHT)]
    cls = fc.classify(chat, "sys", "classify these")
    assert cls.ok and cls.assignments == ALL_RIGHT and cls.failure is None
    assert [a.error is None for a in cls.attempts] == [False, True] and cls.attempts[0].reply == "Software: 1, 4"
    assert cls.attempts[1].prompt_tokens == 11 and cls.attempts[1].duration_s is not None
    first, second = (r["body"]["messages"] for r in fake_server.requests)
    assert first == [{"role": "system", "content": "sys"}, {"role": "user", "content": "classify these"}]
    assert second[:3] == first + [{"role": "assistant", "content": "Software: 1, 4"}]
    assert second[3]["role"] == "user" and second[3]["content"].startswith("Your reply could not be used: invalid JSON")


def test_invalid_json_twice_is_recorded_as_a_failure(fake_server):
    """IT-PY-062: invalid twice -> exactly 2 calls, no assignments, the failure names the last error; the calculation still lists every expense (uncategorized) and reconciles."""
    fake_server.replies = ["not json", reply([{"id": "1", "category": "Software"}])]
    cls = fc.classify(chat, "sys", "classify these")
    assert not cls.ok and len(fake_server.requests) == 2 and len(cls.attempts) == 2
    assert cls.failure == ("No valid reply after 2 attempt(s): does not match the schema: "
                           "assignments[0].id must be an integer")
    r = fc.compute(EXPENSES, BUDGETS, cls.assignments)
    assert len(r["uncategorized"]) == 4 and r["uncategorized_total"] == r["input_total"]


def test_run_expense_check_end_to_end(ws, fake_server, no_sdk, monkeypatch):  # noqa: F811
    """IT-PY-063: run_expense_check sends the classifier prompt (no tools, no SDK), computes the report in code, sums tokens over attempts and logs; unknown labels and omissions become uncategorized; a down server is an error result with everything uncategorized; a department not switched to the local model is refused."""
    monkeypatch.setenv("STAFF_LOCAL_DEPTS", "finance")
    fake_server.replies = [reply([{"id": 1, "category": "Software"}, {"id": 2, "category": "Hotel"}],
                                 note="Label two looks like travel.")]
    r = ar.run_expense_check("Reese", EXPENSES, BUDGETS, task_id="T7")
    assert no_sdk == [] and len(fake_server.requests) == 1 and "tools" not in fake_server.requests[0]["body"]
    assert r.system_prompt.endswith(ar.EXPENSE_SYSTEM_EXTRA) and r.user_prompt == fc.classification_prompt(EXPENSES, list(BUDGETS))
    assert r.classification_ok and not r.is_error and r.model == MODEL
    assert [u["id"] for u in r.calculation["uncategorized"]] == [2, 3, 4]
    assert r.usage == {"calls": 1, "prompt_tokens": 11, "completion_tokens": 7, "duration_s": r.usage["duration_s"]}
    assert r.note == "Label two looks like travel." and r.note_dropped is None and r.report.endswith(r.note)
    log = r.log_path.read_text(encoding="utf-8")
    assert "classification only; figures by code" in log and "| Task ID | T7 |" in log and "uncategorized ¥35,000" in log

    monkeypatch.setenv("OLLAMA_BASE_URL", free_port_url())
    down = ar.run_expense_check("Reese", EXPENSES, BUDGETS)
    assert down.is_error and not down.classification_ok and down.usage["calls"] == 0
    assert "Local model error: Cannot reach" in down.failure and len(down.calculation["uncategorized"]) == 4
    assert "❌ Error" in down.log_path.read_text(encoding="utf-8")

    monkeypatch.delenv("STAFF_LOCAL_DEPTS")
    with pytest.raises(ValueError, match="not on the local model"):
        ar.run_expense_check("Reese", EXPENSES, BUDGETS)
    with pytest.raises(ValueError, match="not found"):
        ar.run_expense_check("Nobody", EXPENSES, BUDGETS)


# ── unit: "needs review" flags ────────────────────────────────────────────────

def test_near_budget_flag_edges_at_exactly_five_percent():
    """UT-PY-150: (a) a category is flagged when abs(spent - budget) * 100 <= 5 * budget: exactly 5% over or under is flagged, 1 yen beyond is not, exactly at the budget is flagged, a ¥0 budget never is."""
    assert fc.NEAR_BUDGET_PCT == 5
    assert [fc.near_budget(s, 20000) for s in (21000, 19000, 20000, 21001, 18999)] == [True, True, True, False, False]
    assert [fc.near_budget(s, 0) for s in (0, 1, -1)] == [False, False, False]
    assert fc.near_budget(105, 100) and not fc.near_budget(106, 100) and fc.near_budget(95, 100) and not fc.near_budget(94, 100)
    exps = [{"id": 1, "description": "A", "amount": 21000}, {"id": 2, "description": "B", "amount": 18999},
            {"id": 3, "description": "C", "amount": 0}]
    r = fc.compute(exps, {"Software": 20000, "Travel": 20000, "Office supplies": 0},
                   [{"id": 1, "category": "Software"}, {"id": 2, "category": "Travel"}, {"id": 3, "category": "Office supplies"}])
    assert r["review"]["near_budget"] == [{"category": "Software", "budget": 20000, "spent": 21000, "difference": 1000}]
    assert r["review"]["near_budget_pct"] == 5 and r["review"]["needs_review"]
    assert not fc.compute([], {"Software": 100}, [])["review"]["needs_review"]  # spent 0 of 100: 100% away


def test_uncategorized_items_are_flagged():
    """UT-PY-151: (b) every uncategorized expense (omitted, labelled twice, unknown category) is in the review list with its amount and reason."""
    r = fc.compute(EXPENSES, BUDGETS, [{"id": 1, "category": "Software"}, {"id": 1, "category": "Travel"},
                                       {"id": 2, "category": "Hotel"}, {"id": 3, "category": "Office supplies"}])
    assert [(u["id"], u["reason"]) for u in r["review"]["uncategorized"]] == [
        (1, "labelled more than once: Software, Travel"), (2, "unknown category 'Hotel'"), (4, "omitted by the model")]
    assert r["review"]["uncategorized"][2]["amount"] == 12000 and r["review"]["low_confidence"] == []


def test_confidence_is_optional_in_the_schema_and_low_is_flagged():
    """UT-PY-152: (c) the schema accepts entries with or without "confidence" ("high" | "low"); any other value is a schema error (retried); only an accepted label marked "low" is flagged; an older result without the field has no low-confidence flags."""
    with_conf = [{"id": 1, "category": "Software", "confidence": "high"}, {"id": 2, "category": "Travel", "confidence": "low"},
                 {"id": 3, "category": "Office supplies"}, {"id": 4, "category": "Software", "confidence": "low"}]
    obj, err = fc.parse_reply(reply(with_conf))
    assert err is None and obj["assignments"] == with_conf
    assert fc.parse_reply(reply(ALL_RIGHT))[1] is None  # no confidence anywhere: valid
    assert fc.REPLY_SCHEMA["properties"]["assignments"]["items"]["properties"]["confidence"] == {"type": "string", "enum": ["high", "low"]}
    assert "confidence" not in fc.REPLY_SCHEMA["properties"]["assignments"]["items"]["required"]
    for bad in ("medium", None, 1, "LOW"):
        assert fc.schema_errors({"assignments": [{"id": 1, "category": "Software", "confidence": bad}]}) == [
            'assignments[0].confidence must be "high" or "low"']
    r = fc.compute(EXPENSES, BUDGETS, with_conf)
    assert r["low_confidence_ids"] == [2, 4]
    assert r["review"]["low_confidence"] == [{"id": 2, "description": "Train ticket", "amount": 8000, "category": "Travel"},
                                             {"id": 4, "description": "Cloud server", "amount": 12000, "category": "Software"}]
    # a low mark on an expense that ends up uncategorized is listed once, as uncategorized
    dup = fc.compute(EXPENSES, BUDGETS, ALL_RIGHT + [{"id": 2, "category": "Software", "confidence": "low"}])
    assert dup["review"]["low_confidence"] == [] and [u["id"] for u in dup["review"]["uncategorized"]] == [2]
    old = {k: v for k, v in r.items() if k not in ("review", "low_confidence_ids")}
    assert fc.review_flags(old, EXPENSES)["low_confidence"] == []


def test_report_and_prompt_show_the_review_flags():
    """UT-PY-153: the code-built report lists every flag under "Needs review" (or "nothing flagged"); the prompt asks the model to mark "low" when unsure and shows the schema with the optional confidence field."""
    r = fc.compute(EXPENSES, BUDGETS, [{"id": 1, "category": "Software"}, {"id": 2, "category": "Travel", "confidence": "low"},
                                       {"id": 3, "category": "Office supplies"}])
    text = fc.render_report(r)
    assert "**Needs review** (flagged by code: spending within ±5% of the budget" in text
    assert "- Office supplies: spent ¥15,000 is within ±5% of the ¥15,000 budget (¥0)" in text
    assert "- #4 Cloud server: uncategorized" in text and "- #2 Train ticket: labelled Travel, marked low confidence" in text
    calm = fc.compute(EXPENSES[:2], {"Software": 100000, "Travel": 100000}, ALL_RIGHT[:2])
    assert "**Needs review**" in fc.render_report(calm) and "- nothing flagged" in fc.render_report(calm)
    no_review = {k: v for k, v in calm.items() if k != "review"}
    assert "Needs review" not in fc.render_report(no_review)
    p = fc.classification_prompt(EXPENSES, list(BUDGETS))
    assert '"confidence" is optional: set it to "low" for an expense whose category you are unsure of' in p
    assert '"confidence": "high"' in p and json.dumps(fc.REPLY_SCHEMA) in p


def test_demo_staff_run_review_is_computed_from_the_recording():
    """UT-PY-156: the demo staff run shows the recorded per-expense categories; its "needs review" flags are recomputed by finance_calc from the recorded reply (categories must match the recording); the round-10 recording asked for no confidence, so nothing is low confidence; a recording that disagrees with the code is refused."""
    sys.path.insert(0, str(ROOT / "scripts"))
    import build_demo_data as bdd
    run = json.loads((ROOT / "eval" / "local-staff" / "2026-12-14T144313Z" / "run.json").read_text(encoding="utf-8"))
    rv = bdd.staff_review(run)
    shown = bdd.staff_run("finance-expense-check", ROOT / "eval" / "local-staff" / "2026-12-14T144313Z" / "run.json")
    assert shown["assigned"] == run["calculation"]["assigned"] and len(shown["assigned"]) == len(shown["expenses"]) == 12
    assert rv == {"near_budget_pct": 5, "near_budget": [], "uncategorized": [], "low_confidence": [],
                  "confidence_requested": False}
    conf = {**run, "task": run["task"] + ' "confidence"',
            "attempts": [{"reply": reply([{"id": 1, "category": "Software", "confidence": "low"}]), "error": None}],
            "calculation": fc.compute(run["input"]["expenses"], run["input"]["budgets"],
                                      [{"id": 1, "category": "Software"}])}
    rv2 = bdd.staff_review(conf)
    assert rv2["confidence_requested"] and [x["id"] for x in rv2["low_confidence"]] == [1] and len(rv2["uncategorized"]) == 11
    failed = {**run, "attempts": [{"reply": "x", "error": "invalid JSON"}]}
    with pytest.raises(ValueError, match="differ from the recording"):
        bdd.staff_review(failed)
