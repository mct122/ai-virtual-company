"""Metrics used by scripts/eval_board_meeting.py (no API calls)."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import eval_board_meeting as ev  # noqa: E402


def test_jaccard_bounds():
    assert ev.jaccard("予約サイトを作る", "予約サイトを作る") == 1.0
    assert ev.jaccard("予約サイト", "経費削減") == 0.0
    assert 0 < ev.jaccard("予約サイトを作る", "予約サイトを売る") < 1


def test_action_items_and_overlap():
    a = "方針\n1. 予約パッケージを来月販売する\n2. 事例ページを作る\n・価格は35万円"
    b = "1. 来月から予約パッケージを販売する\n2. 商店街に提案する"
    assert len(ev.action_items(a)) == 3
    assert 0 < ev.item_overlap(a, b) < 1
    assert ev.item_overlap(a, a) == 1.0
    assert ev.item_overlap("no items", b) == 0.0


def test_consistency_and_validity():
    c = ev.consistency(["1. AをするXX", "1. AをするXX", "1. BをするYY"])
    assert c["pairs"] == 3
    assert ev.consistency(["only one"])["pairs"] == 0
    log = {k: "x" for k in ev.EXEC_KEYS + (ev.PLAN_KEY,)}
    assert ev.is_valid(log)
    log["cfo_opinion"] = " "
    assert not ev.is_valid(log)


def test_timed_out_run_is_not_valid():
    """A run where an executive hit the per-agent time limit does not count as a success."""
    log = {k: "x" for k in ev.EXEC_KEYS + (ev.PLAN_KEY,)}
    log["timed_out"] = []
    assert ev.is_valid(log)
    log["timed_out"] = ["cfo"]
    assert not ev.is_valid(log)


def test_dry_run_end_to_end(tmp_path):
    result = ev.run(repeats=2, budget=3.0, dry_run=True)
    s = result["summary"]
    assert s["runs"] == 6 and s["valid_runs"] == 6 and s["total_cost_usd"] == 0
    ev.write_report(result, tmp_path / "r.md")
    assert "Success rate" in (tmp_path / "r.md").read_text(encoding="utf-8")


def test_budget_cap_stops_new_runs():
    result = ev.run(repeats=3, budget=0.0, dry_run=True)
    assert result["summary"]["runs"] == 0
    assert "budget cap" in result["summary"]["stopped_early"]
