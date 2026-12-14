"""Unit tests for agents/meeting_router.py: the rule-based board-or-single suggestion (no model call)."""
import json
from pathlib import Path

import pytest

from agents import meeting_router as mr

CASES = json.loads((Path(__file__).parent / "fixtures" / "routing_cases.json").read_text(encoding="utf-8"))["cases"]
EVAL_PROMPTS = json.loads(
    (Path(__file__).parent.parent / "eval" / "local" / "2026-12-14T131922Z" / "summary.json").read_text(encoding="utf-8"))["instructions"]


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_shared_cases(case):
    """UT-PY-127: every example in tests/fixtures/routing_cases.json (EN, JA, edge cases) gets its recorded route, functions and signals."""
    r = mr.suggest_route(case["instruction"])
    assert (r["route"], r["functions"], r["signals"]) == (case["route"], case["functions"], case["signals"])
    assert r["reasons"]


def test_eval_prompts_route_as_recorded():
    """UT-PY-128: the three eval prompts are the fixture's eval-p0..p2 and route board / single / board (reported as is, not tuned)."""
    by_id = {c["id"]: c for c in CASES}
    assert [by_id[f"eval-p{i}"]["instruction"] for i in range(3)] == EVAL_PROMPTS
    assert [mr.suggest_route(p)["route"] for p in EVAL_PROMPTS] == ["board", "single", "board"]


def test_reasons_name_what_was_found():
    """UT-PY-129: reasons name the functions and the keywords behind each signal; a long instruction is a signal."""
    r = mr.suggest_route("Engineering and marketing should agree on the launch budget for the new app.")
    assert r["route"] == "board"
    assert r["reasons"][0] == "mentions 3 function(s): engineering, marketing, finance"
    assert "launch: launch" in r["reasons"] and "money: budget" in r["reasons"]
    long_text = "Please summarise the notes. " * 10
    assert mr.suggest_route(long_text)["reasons"][-1] == f"long instruction ({len(long_text.strip())} characters)"
    assert mr.suggest_route(None)["reasons"] == ["empty instruction"]


def test_word_boundaries_case_and_amounts():
    """UT-PY-130: English matches whole words in any case ('app' not in 'approach'); amounts like 15%, $500 and 5万円 count as money."""
    assert mr.suggest_route("Please approach the situation calmly.")["functions"] == []
    assert mr.suggest_route("NEW APP")["functions"] == ["engineering"]
    assert mr.suggest_route("Cut 15% from the hosting bill.")["reasons"][-1] == "money: 15%"
    assert "money" in mr.suggest_route("A $500 demo")["signals"]
    assert mr.suggest_route("広告費を月5万円にしたい。")["reasons"] == ["mentions 1 function(s): marketing", "money: 5万"]


def test_thresholds():
    """UT-PY-131: one function + one signal stays single; one function + two signals is board; signals alone never make it board."""
    assert mr.suggest_route("Should we hire a designer for the client?")["route"] == "single"
    assert mr.suggest_route("Set the price.")["route"] == "single"  # finance + money (one signal)
    assert mr.suggest_route("Set the price for our biggest client.")["route"] == "board"  # + client
    assert mr.suggest_route("A client launch with a big risk.")["route"] == "single"


def test_describe_line():
    """UT-PY-132: the CLI line names the route and joins the reasons."""
    assert mr.describe({"route": "board", "reasons": ["a", "b"]}) == "Suggested: board meeting — a; b"
    assert mr.describe({"route": "single", "reasons": ["x"]}) == "Suggested: single answer — x"


def test_rules_file_is_shared_with_ui():
    """UT-PY-133: the rules are read from ui/lib/route-rules.json (the file the UI imports), with EN and JA lists for every group."""
    assert mr.RULES_FILE == Path(__file__).parent.parent / "ui" / "lib" / "route-rules.json"
    for group in ("functions", "signals"):
        for name, kw in mr.RULES[group].items():
            assert kw["en"] and kw["ja"], name
    assert mr.RULES["board_functions"] == 2 and mr.RULES["board_signals"] == 2
