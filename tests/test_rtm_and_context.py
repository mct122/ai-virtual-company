"""Requirement traceability (rtm.py) and agent memory/context helpers (context.py)."""
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "company" / "agents"))
import rtm  # noqa: E402
import context  # noqa: E402
from roster import AGENTS  # noqa: E402


@pytest.fixture
def projects(tmp_path, monkeypatch):
    monkeypatch.setattr(rtm, "PROJECTS_DIR", tmp_path)
    return tmp_path


REQS = [{"id": "REQ-001", "title": "Booking form"}, {"id": "REQ-002", "title": "Staff list", "priority": "Should"}]


def test_rtm_lifecycle_gates_release(projects):
    rtm.init_rtm("p", REQS)
    assert rtm.check_design_gaps("p") == ["REQ-001", "REQ-002"]
    assert rtm.update_design("p", "REQ-001", "BD-1", "DD-1")
    assert rtm.update_implementation("p", "REQ-001", ["api/booking.py", "api/booking.py"])
    assert rtm.update_test("p", "REQ-001", ["TC-1"])
    ok, gaps = rtm.is_ready_for_release("p")
    assert not ok and gaps == ["REQ-002"]          # REQ-002 has no tests yet
    rtm.update_test("p", "REQ-002", ["TC-2"])
    assert rtm.is_ready_for_release("p") == (True, [])
    entry = rtm.load_rtm("p")[0]
    assert entry["traceability"]["implementation_refs"] == ["api/booking.py"]  # no duplicates
    assert rtm.accept("p", "REQ-001")
    assert rtm.load_rtm("p")[0]["status"] == "ACCEPTED"


def test_rtm_unknown_requirement_and_report(projects):
    rtm.init_rtm("p", REQS)
    assert not rtm.update_design("p", "REQ-999", "x")
    assert not rtm.update_implementation("p", "REQ-999", ["x"])
    assert not rtm.update_test("p", "REQ-999", ["x"])
    assert not rtm.accept("p", "REQ-999")
    assert rtm.check_implementation_gaps("p") == ["REQ-001", "REQ-002"]
    report = rtm.generate_rtm_report("p")
    assert "| REQ-002 | Staff list | Should | NG | NG | NG | PENDING |" in report
    assert rtm.load_rtm("missing") == []


@pytest.fixture
def agent_dirs(tmp_path, monkeypatch):
    monkeypatch.setattr(context, "FEEDBACK_DIR", tmp_path / "feedback")
    monkeypatch.setattr(context, "REFLECTION_DIR", tmp_path / "reflection")
    monkeypatch.setattr(context, "RELATIONSHIPS_FILE", tmp_path / "state" / "relationships.json")
    monkeypatch.setattr(context, "MEMORY_DIR", tmp_path / "memory")
    return tmp_path


def test_feedback_scoring_prefers_recent_detailed_entries(agent_dirs):
    old = (date.today() - timedelta(days=400)).isoformat()
    new = date.today().isoformat()
    (agent_dirs / "feedback").mkdir()
    (agent_dirs / "feedback" / "Alex.md").write_text(
        f"## {old}\n- short old note\n\n## {new}\n- " + "detailed recent lesson " * 10 + "\n", encoding="utf-8")
    top = context.load_agent_feedback("Alex", top_n=1)
    assert new in top and old not in top


def test_feedback_save_and_reflection_roundtrip(agent_dirs):
    (agent_dirs / "feedback").mkdir()
    context.save_agent_feedback("Kai", "Write the design doc before touching prod", "db migration")
    assert "Write the design doc" in context.load_agent_feedback("Kai")
    context.save_reflection("Kai", ["Check capacity first", "Ask before deleting"])
    assert "Check capacity first" in context.load_reflection("Kai")
    assert context.load_reflection("Nobody") == ""


def test_relationships_rank_trusted_colleagues(agent_dirs):
    for _ in range(3):
        context.record_collaboration("Alex", "Blake")
    context.record_collaboration("Alex", "Kai")
    context.record_collaboration("Alex", "Alex")  # self is ignored
    assert context.get_trusted_colleagues("Alex") == [("Blake", 3), ("Kai", 1)]
    assert "Blake" in context.build_relationship_context("Alex")
    assert context.build_relationship_context("Sky") == ""


def test_system_prompt_includes_persona_roster_and_feedback(agent_dirs):
    (agent_dirs / "feedback").mkdir()
    context.save_agent_feedback("Sam", "Lead with the customer benefit")
    prompt = context.build_agent_system("Sam", extra="EXTRA-RULE")
    assert AGENTS["Sam"]["system_prompt"] in prompt
    assert "Staff roster" in prompt
    assert "Lead with the customer benefit" in prompt
    assert prompt.endswith("EXTRA-RULE")


def test_roster_context_lists_every_agent():
    text = context.build_roster_context()
    for key in AGENTS:
        assert key in text
