"""Finance evaluation sets and runner (scripts/eval_finance_sets.py), plus refunds and vendors in finance_calc.

The data checks guard the evaluation design: the sets file carries no categories, the labels cover
every expense, and the prompt never shows a label, amount or date. The runner is tested with canned
replies and the fake OpenAI-compatible server from test_local_model.py. No Ollama, no paid API.
"""
import json
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "company" / "agents"))
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import finance_calc as fc  # noqa: E402
import eval_finance_sets as efs  # noqa: E402
from test_local_model import FakeOllama, MODEL, no_sdk  # noqa: E402,F401

SETS = efs.load_sets()
LABELS = efs.load_labels()
CATS = ["Software", "Travel", "Office supplies", "Marketing"]


@pytest.fixture
def fake_server(monkeypatch):
    srv = FakeOllama()
    monkeypatch.setenv("OLLAMA_BASE_URL", srv.url)
    monkeypatch.setenv("OLLAMA_MODEL", MODEL)
    monkeypatch.setenv("OLLAMA_TIMEOUT", "5")
    yield srv
    srv.close()


def test_sets_and_labels_are_consistent():
    """UT-PY-146: 8 fictional sets of 8-20 expenses with only id/date/vendor/description/amount; labels cover every id with a known category; refunds, duplicates and an 'at budget' category are present."""
    assert SETS["categories"] == CATS and len(SETS["sets"]) == 8
    sizes = [len(s["expenses"]) for s in SETS["sets"]]
    assert min(sizes) == 8 and max(sizes) == 20 and len(set(s["month"] for s in SETS["sets"])) == 8
    for s in SETS["sets"]:
        assert list(s["budgets"]) == CATS
        for e in s["expenses"]:
            assert set(e) == {"id", "date", "vendor", "description", "amount"}
            assert e["date"].startswith(s["month"])
        assert [e["id"] for e in s["expenses"]] == list(range(1, len(s["expenses"]) + 1))
        assert set(LABELS[s["id"]]) == {str(e["id"]) for e in s["expenses"]}
        assert set(LABELS[s["id"]].values()) <= set(CATS)
    amounts = [e["amount"] for s in SETS["sets"] for e in s["expenses"]]
    assert any(a < 0 for a in amounts)
    statuses = []
    for s in SETS["sets"]:
        ref = fc.compute(s["expenses"], s["budgets"],
                         [{"id": int(i), "category": c} for i, c in LABELS[s["id"]].items()])
        statuses += [v["status"] for v in ref["categories"].values()]
    assert {"over", "at", "under"} <= set(statuses)
    raw = json.loads((efs.SETS_DIR / "labels.json").read_text(encoding="utf-8"))
    assert all(v.get("rule") in (None, 1, 2, 3, 4, 5, 6, 7, 8) for items in raw["labels"].values() for v in items.values())


def test_prompt_shows_vendor_and_description_only():
    """UT-PY-147: the classification prompt for a set shows id, vendor and description, never the amount, date, budget or a label; --rules-in-prompt adds the rules block."""
    s = SETS["sets"][0]
    p = fc.classification_prompt(s["expenses"], CATS)
    assert "\n1. CloudNote: CloudNote team plan, January\n" in p and "Category rules" not in p
    for e in s["expenses"]:
        assert e["date"] not in p and f"{abs(e['amount'])}" not in p
    assert "Expenses:\n1." in p and "labels" not in p
    with_rules = fc.classification_prompt(s["expenses"], CATS, rules=efs.RULES_PROMPT)
    assert "Category rules (follow them):\n- Software:" in with_rules
    assert with_rules.index("Category rules") < with_rules.index("Expenses:")
    assert fc.classification_prompt([{"id": 3, "vendor": " ", "description": "Paper", "amount": 1}], CATS).endswith("3. Paper")


def test_refunds_reduce_the_category_total():
    """UT-PY-148: a negative amount (refund) reduces its category total and can turn 'over' into 'at'; the report shows it as -¥; totals still reconcile."""
    exp = [{"id": 1, "description": "Flight", "amount": 30000},
           {"id": 2, "description": "Refund: flight", "amount": -5000}]
    r = fc.compute(exp, {"Travel": 25000}, [{"id": 1, "category": "Travel"}, {"id": 2, "category": "Travel"}])
    assert r["categories"]["Travel"]["spent"] == 25000 and r["categories"]["Travel"]["status"] == "at"
    assert r["input_total"] == 25000 and r["reconciles"]
    missing = fc.compute(exp, {"Travel": 25000}, [{"id": 1, "category": "Travel"}])
    assert missing["categories"]["Travel"]["status"] == "over" and missing["uncategorized_total"] == -5000
    assert "#2 Refund: flight: -¥5,000 (omitted by the model)" in fc.render_report(missing)


def test_score_set_and_summary():
    """UT-PY-149: scoring compares the run with the reference computed by the same code: wrong and missing labels are listed, 'at' counts as not over, and the summary adds up every set."""
    s = SETS["sets"][0]  # S1: Travel and Marketing exactly at budget, Office supplies over
    labels = LABELS["S1"]
    right = fc.compute(s["expenses"], s["budgets"], [{"id": int(i), "category": c} for i, c in labels.items()])
    perfect = efs.score_set(s, labels, right)
    assert perfect["correct"] == 8 and perfect["wrong"] == [] and perfect["overrun_calls_correct"] == 4
    assert perfect["overrun_detail"]["Travel"] == {"reference": "at", "run": "at", "reference_spent": 9800,
                                                    "run_spent": 9800, "budget": 9800, "correct": True,
                                                    "near_budget_flag": True}
    # the model calls the software bought with the travel card Travel, and leaves the laptop out
    got = [{"id": int(i), "category": c} for i, c in labels.items() if i != "5"]
    got[5]["category"] = "Travel"
    worse = efs.score_set(s, labels, fc.compute(s["expenses"], s["budgets"], got))
    assert worse["correct"] == 6 and worse["uncategorized"] == 1
    assert [(w["id"], w["model"]) for w in worse["wrong"]] == [(5, None), (7, "Travel")]
    assert worse["overrun_detail"]["Travel"]["run"] == "over" and not worse["overrun_detail"]["Travel"]["correct"]
    assert not worse["overrun_detail"]["Office supplies"]["correct"] and worse["overrun_calls_correct"] == 2
    rows = [{**perfect, "set": "S1", "month": "2026-01", "classification_ok": True, "retries": 0,
             "model_time_s": 10.0, "prompt_tokens": 100, "completion_tokens": 10},
            {**worse, "set": "S1b", "month": "2026-01", "classification_ok": True, "retries": 1,
             "model_time_s": None, "prompt_tokens": 50, "completion_tokens": 5}]
    o = efs.summarize(rows)
    assert (o["correct"], o["items"], o["category_accuracy"], o["uncategorized_rate"]) == (14, 16, "87.5%", "6.2%")
    assert (o["overrun_calls_correct"], o["retries"], o["model_time_s"], o["prompt_tokens"]) == (6, 1, 10.0, 150)
    md = efs.render_summary({"run_id": "r", "model": "m", "rules_in_prompt": False, "dry_run": False}, rows, o)
    assert "| S1b | 7 | PixelForge: PixelForge licence, paid with the travel card | ¥9,800 | Software | Travel | no |" in md
    assert "(uncategorized)" in md and "- S1b Travel: reference at (¥9,800), run over (¥19,600), budget ¥9,800" in md
    assert efs._pct(1, 0) == "n/a"
    assert "- none" in efs.render_summary({"run_id": "r", "model": "m", "rules_in_prompt": True, "dry_run": True},
                                          [rows[0]], efs.summarize([rows[0]]))


def test_eval_dry_run_and_fake_server(ws, fake_server, no_sdk, tmp_path, monkeypatch):
    """IT-PY-064: --dry-run scores canned replies with no HTTP; a run against the fake server goes set by set, records raw replies, retries, tokens and the scores, reads the labels only after the model calls, passes the rules with --rules-in-prompt, and restores the environment."""
    monkeypatch.delenv("STAFF_LOCAL_DEPTS", raising=False)
    dry = efs.main(["--dry-run", "--out-dir", str(tmp_path / "runs")])
    summary = json.loads((dry / "summary.json").read_text(encoding="utf-8"))
    assert dry.name.endswith("-dry") and summary["dry_run"] and fake_server.requests == []
    assert summary["overall"]["items"] == 113 and summary["overall"]["uncategorized"] == 0
    assert sorted(p.name for p in dry.iterdir()) == [f"S{i}.json" for i in range(1, 9)] + ["summary.json", "summary.md"]
    assert "DRY RUN" in (dry / "summary.md").read_text(encoding="utf-8")

    order = []
    real_load = efs.load_labels
    monkeypatch.setattr(efs, "load_labels", lambda p=None: order.append("labels") or real_load(p))
    right2 = [{"id": int(i), "category": c} for i, c in LABELS["S2"].items()]
    right1 = [{"id": int(i), "category": c} for i, c in LABELS["S1"].items()]
    fake_server.replies = ["not json", json.dumps({"assignments": right1[:-1]}), json.dumps({"assignments": right2})]
    out = efs.main(["--sets", "S1,S2", "--out-dir", str(tmp_path / "runs")])
    assert len(fake_server.requests) == 3 and order == ["labels"]
    s1 = json.loads((out / "S1.json").read_text(encoding="utf-8"))
    assert s1["attempts"][0]["reply"] == "not json" and s1["calls"] == 2 and s1["model"] == MODEL
    assert "Category rules" not in s1["task"] and "1. CloudNote: CloudNote team plan, January" in s1["task"]
    summ = json.loads((out / "summary.json").read_text(encoding="utf-8"))
    assert [r["set"] for r in summ["per_set"]] == ["S1", "S2"] and not summ["rules_in_prompt"]
    assert summ["per_set"][0]["retries"] == 1 and summ["per_set"][0]["uncategorized"] == 1
    assert summ["per_set"][1]["correct"] == 10 and summ["per_set"][1]["overrun_calls_correct"] == 4
    assert summ["overall"]["prompt_tokens"] == 33 and str(tmp_path) not in json.dumps(summ)
    assert os.environ.get("STAFF_LOCAL_DEPTS") is None

    monkeypatch.setenv("STAFF_LOCAL_DEPTS", "経理")
    fake_server.replies = [json.dumps({"assignments": right2})]
    ruled = efs.main(["--sets", "S2", "--rules-in-prompt", "--out-dir", str(tmp_path / "runs2")])
    assert efs.RULES_PROMPT in fake_server.requests[-1]["body"]["messages"][1]["content"]
    assert json.loads((ruled / "summary.json").read_text(encoding="utf-8"))["rules_in_prompt"] is True
    assert os.environ["STAFF_LOCAL_DEPTS"] == "経理"


def test_holdout_sets_are_new_and_consistent():
    """UT-PY-154: the 4 holdout sets (8-20 expenses each) use the same categories and shape, share no vendor or description with the 8 tuning sets, include refunds and ambiguous items (rule-decided labels), and their labels cover every id."""
    hold = efs.load_sets(efs.SETS_DIR / "holdout-sets.json")
    hlab = efs.load_labels(efs.SETS_DIR / "holdout-labels.json")
    assert hold["categories"] == CATS and [s["id"] for s in hold["sets"]] == ["H1", "H2", "H3", "H4"]
    old_vendors = {e["vendor"] for s in SETS["sets"] for e in s["expenses"]}
    old_desc = {e["description"] for s in SETS["sets"] for e in s["expenses"]}
    for s in hold["sets"]:
        assert 8 <= len(s["expenses"]) <= 20 and list(s["budgets"]) == CATS
        assert any(e["amount"] < 0 for e in s["expenses"])
        for e in s["expenses"]:
            assert set(e) == {"id", "date", "vendor", "description", "amount"} and e["date"].startswith(s["month"])
            assert e["vendor"] not in old_vendors and e["description"] not in old_desc
        assert set(hlab[s["id"]]) == {str(e["id"]) for e in s["expenses"]} and set(hlab[s["id"]].values()) <= set(CATS)
    raw = json.loads((efs.SETS_DIR / "holdout-labels.json").read_text(encoding="utf-8"))
    assert sum(1 for items in raw["labels"].values() for v in items.values() if v.get("rule")) >= 20


def test_scoring_counts_what_the_review_flags_would_have_caught(tmp_path):
    """UT-PY-155: per wrong label, whether it was flagged (uncategorized / low confidence); per wrong over/not-over call, the labels that caused it and whether a reviewer was pointed at it (near budget, or a cause flagged); low-confidence marks on right labels are counted; --rescore re-scores a recording without a model call."""
    s = SETS["sets"][1]  # S2: Travel budget 40,000, reference spent 41,800 (over)
    labels = LABELS["S2"]
    got = [{"id": int(i), "category": c} for i, c in labels.items()]
    got[5] = {"id": 6, "category": "Office supplies", "confidence": "low"}   # staff lunch: wrong, marked low
    got[0] = {"id": 1, "category": "Software", "confidence": "low"}          # right, but marked low
    del got[9]                                                                # refund omitted
    calc = fc.compute(s["expenses"], s["budgets"], got)
    r = efs.score_set(s, labels, calc)
    assert [(w["id"], w["flagged"]) for w in r["wrong"]] == [(6, ["low_confidence"]), (10, ["uncategorized"])]
    assert (r["wrong_flagged"], r["wrong_low_confidence"], r["low_confidence"], r["low_confidence_on_correct"]) == (2, 1, 2, 1)
    travel = r["overrun_detail"]["Travel"]
    assert travel["correct"]  # 40,000 + 4,000 back from the missing refund: still over
    # without the refund line missing, the lunch alone turns over into "at": a wrong call, near budget, cause flagged
    got2 = [{"id": int(i), "category": c} for i, c in labels.items()]
    got2[5] = {"id": 6, "category": "Office supplies"}
    r2 = efs.score_set(s, labels, fc.compute(s["expenses"], s["budgets"], got2))
    t2 = r2["overrun_detail"]["Travel"]
    assert (t2["correct"], t2["causes"], t2["near_budget_flag"], t2["caught"]) == (False, [6], True, True)
    assert r2["wrong_calls_caught"] == 1 and r2["near_budget_flags"] >= 1
    # an old recording (no "review" in its calculation) is scored with flags recomputed by code
    old_calc = {k: v for k, v in calc.items() if k not in ("review", "low_confidence_ids")}
    assert efs.score_set(s, labels, old_calc)["wrong_flagged"] == 1
    # --rescore: writes rescore.json / rescore.md next to an existing recording, touches nothing else
    run = tmp_path / "run"
    run.mkdir()
    rec = {"calculation": calc, "classification_ok": True, "calls": 1, "model_time_s": 1.0,
           "prompt_tokens": 10, "completion_tokens": 2}
    (run / "S2.json").write_text(json.dumps(rec), encoding="utf-8")
    (run / "summary.json").write_text(json.dumps({"run_id": "r", "model": "m", "rules_in_prompt": True, "dry_run": False,
                                                   "per_set": [{"set": "S2"}], "overall": {}}), encoding="utf-8")
    before = (run / "summary.json").read_text(encoding="utf-8")
    assert efs.main(["--rescore", str(run)]) == run
    out = json.loads((run / "rescore.json").read_text(encoding="utf-8"))
    assert out["overall"]["wrong_flagged"] == 2 and out["overall"]["wrong"] == 2 and "rescored_with" in out
    md = (run / "rescore.md").read_text(encoding="utf-8")
    assert md.startswith("# Finance eval run (rescored, no model call) r")
    assert "| S2 | 6 | Noodle Stand Kaze: Lunch on the trade-show day (staff only) | ¥1,800 | Travel | Office supplies | low confidence |" in md
    assert "- Wrong or missing labels flagged (uncategorized or low confidence): 2/2 (low confidence: 1)" in md
    assert "- Low-confidence marks: 2 (1 on labels that were right)" in md
    assert (run / "summary.json").read_text(encoding="utf-8") == before
