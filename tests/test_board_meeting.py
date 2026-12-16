"""Board meeting flow (agents/board_meeting.py) with the Claude call mocked: no API key, no cost."""
import asyncio
import sys
from pathlib import Path

import anyio
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import agents.board_meeting as board  # noqa: E402


@pytest.fixture
def fake_agents(monkeypatch):
    calls = []

    async def fake_call_agent(agent_key, prompt):
        calls.append((agent_key, prompt))
        if agent_key in ("cto", "cmo", "cfo"):
            await anyio.sleep(0.2)  # each exec "thinks" for 0.2s
        return f"<{agent_key} reply>"

    monkeypatch.setattr(board, "call_agent", fake_call_agent)
    return calls


def test_board_meeting_order_and_outputs(fake_agents):
    log = anyio.run(board.board_meeting, "Launch a booking-site package for local shops")
    order = [k for k, _ in fake_agents]
    assert order[0] == "coo"                        # COO sets the agenda first
    assert set(order[1:4]) == {"cto", "cmo", "cfo"}  # then the three execs
    assert order[4] == "coo"                        # COO merges into one plan
    assert order[5] == "pm"                         # PM turns it into a WBS
    for key in ("coo_opening", "cto_opinion", "cmo_opinion", "cfo_opinion", "final_plan", "wbs"):
        assert log[key], key


def test_final_plan_prompt_contains_every_opinion(fake_agents):
    anyio.run(board.board_meeting, "Cut monthly tool costs by 20%")
    merge_prompt = fake_agents[4][1]
    for role in ("cto", "cmo", "cfo"):
        assert f"<{role} reply>" in merge_prompt
    assert "Cut monthly tool costs by 20%" in merge_prompt


def test_exec_opinions_run_in_parallel(fake_agents):
    import time
    start = time.perf_counter()
    anyio.run(board.board_meeting, "Plan Q1")
    elapsed = time.perf_counter() - start
    # Three 0.2s opinions in sequence would take >= 0.6s; in parallel about 0.2s.
    assert elapsed < 0.5, f"execs did not run in parallel ({elapsed:.2f}s)"


def test_save_meeting_log_writes_markdown(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    log = {k: f"text-{k}" for k in ("coo_opening", "cto_opinion", "cmo_opinion", "cfo_opinion", "final_plan", "wbs")}
    board.save_meeting_log("instruction", log)
    files = list((tmp_path / "memory" / "meetings").glob("*.md"))
    assert len(files) == 1
    body = files[0].read_text(encoding="utf-8")
    assert "text-final_plan" in body and "instruction" in body
    assert "Timed out" not in body


def test_save_meeting_log_names_timed_out_executives(tmp_path, monkeypatch):
    """The saved Markdown says which executive hit the per-agent time limit."""
    monkeypatch.chdir(tmp_path)
    log = {k: "x" for k in ("coo_opening", "cto_opinion", "cmo_opinion", "cfo_opinion", "final_plan", "wbs")}
    log["timed_out"] = ["cfo"]
    board.save_meeting_log("instruction", log)
    body = next((tmp_path / "memory" / "meetings").glob("*.md")).read_text(encoding="utf-8")
    assert f"**Timed out (no answer used):** {board.AGENTS['cfo']['name']}" in body
