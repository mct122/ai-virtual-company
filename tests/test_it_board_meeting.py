"""Integration tests: board-meeting orchestration in agents/board_meeting.py with the LLM mocked.

Covers real concurrency of the CTO/CMO/CFO step (recorded overlap, not just wall time),
the error path (one exec raises), the per-agent time limit, empty/malformed model output,
the SDK adapter call_agent, the execution phase and the interactive CLI loop.
"""
import sys
import time
from pathlib import Path

import anyio
import pytest
from claude_agent_sdk import AssistantMessage, ResultMessage
from claude_agent_sdk.types import TextBlock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import agents.board_meeting as board  # noqa: E402


class Recorder:
    """Fake call_agent that records start/end times per call so overlap can be asserted."""

    def __init__(self, delay=0.15, fail=None, reply=None):
        self.delay, self.fail, self.reply = delay, fail or {}, reply
        self.spans, self.calls, self.active, self.max_active = [], [], 0, 0

    async def __call__(self, agent_key, prompt):
        self.calls.append((agent_key, prompt))
        start = time.perf_counter()
        self.active += 1
        self.max_active = max(self.max_active, self.active)
        try:
            await anyio.sleep(self.delay if agent_key in ("cto", "cmo", "cfo", "secretary", "engineer",
                                                          "researcher", "qa") else 0)
            if agent_key in self.fail:
                raise self.fail[agent_key]
            return self.reply(agent_key) if self.reply else f"<{agent_key}>"
        finally:
            self.active -= 1
            self.spans.append((agent_key, start, time.perf_counter()))


def overlap(spans, keys):
    s = [(a, b) for k, a, b in spans if k in keys]
    return max(a for a, _ in s) < min(b for _, b in s)  # every call started before any finished


def test_exec_opinions_overlap_in_time(monkeypatch):
    """IT-PY-036: CTO/CMO/CFO calls overlap (all start before any ends; 3 active at once); COO/PM steps stay sequential."""
    rec = Recorder()
    monkeypatch.setattr(board, "call_agent", rec)
    start = time.perf_counter()
    anyio.run(board.board_meeting, "Q1の方針")
    elapsed = time.perf_counter() - start
    assert overlap(rec.spans, {"cto", "cmo", "cfo"}) and rec.max_active == 3
    assert elapsed < 3 * rec.delay  # sum of the three sleeps would be 0.45s
    order = [k for k, _ in rec.calls]
    assert order[0] == "coo" and order[-2:] == ["coo", "pm"]
    coo_end = next(b for k, a, b in rec.spans if k == "coo")
    assert all(a >= coo_end for k, a, b in rec.spans if k in ("cto", "cmo", "cfo"))


def test_one_exec_failure_aborts_meeting_and_cancels_siblings(monkeypatch):
    """IT-PY-037: if one exec raises, the task group cancels the others and the meeting raises (no partial plan, no PM step)."""
    rec = Recorder(fail={"cmo": RuntimeError("CMO model overloaded")})
    rec.delay = 0.05

    async def slow_fail(agent_key, prompt):
        if agent_key == "cmo":
            rec.calls.append((agent_key, prompt))
            raise RuntimeError("CMO model overloaded")
        return await rec(agent_key, prompt)
    monkeypatch.setattr(board, "call_agent", slow_fail)
    with pytest.raises(BaseException) as ei:
        anyio.run(board.board_meeting, "x")
    excs = getattr(ei.value, "exceptions", [ei.value])
    assert any("CMO model overloaded" in str(e) for e in excs)
    assert "pm" not in [k for k, _ in rec.calls]


def test_slow_executive_times_out_and_meeting_goes_on(monkeypatch):
    """IT-PY-038: a per-agent time limit replaces a hanging executive's answer with a note; the others, the plan and the WBS still run."""
    async def hang(agent_key, prompt):
        await anyio.sleep(10 if agent_key == "cfo" else 0)
        return f"<{agent_key}>"
    calls = []

    async def spy(agent_key, prompt):
        calls.append((agent_key, prompt))
        return await hang(agent_key, prompt)
    monkeypatch.setattr(board, "call_agent", spy)
    monkeypatch.setenv(board.AGENT_TIMEOUT_ENV, "0.2")
    start = time.perf_counter()
    log = anyio.run(board.board_meeting, "x")
    assert time.perf_counter() - start < 2
    assert log["timed_out"] == ["cfo"]
    assert log["cto_opinion"] == "<cto>" and log["cmo_opinion"] == "<cmo>"
    assert log["cfo_opinion"].startswith("[No answer:") and "0.2 s" in log["cfo_opinion"]
    assert log["final_plan"] == "<coo>" and log["wbs"] == "<pm>"
    merge_prompt = [p for k, p in calls if k == "coo"][-1]
    assert "[No answer:" in merge_prompt


def test_time_limit_can_be_turned_off(monkeypatch):
    """IT-PY-065: BOARD_AGENT_TIMEOUT_S=0 turns the limit off; then only an outer guard stops a hanging executive."""
    async def hang(agent_key, prompt):
        await anyio.sleep(10 if agent_key == "cfo" else 0)
        return "ok"
    monkeypatch.setattr(board, "call_agent", hang)
    monkeypatch.setenv(board.AGENT_TIMEOUT_ENV, "0")

    async def guarded():
        with anyio.fail_after(0.3):
            await board.board_meeting("x")
    with pytest.raises(TimeoutError):
        anyio.run(guarded)


@pytest.mark.parametrize("raw, expected", [
    ("", board.DEFAULT_AGENT_TIMEOUT_S), ("abc", board.DEFAULT_AGENT_TIMEOUT_S),
    ("45", 45.0), ("0", None), ("-3", None),
])
def test_agent_timeout_reads_env(monkeypatch, raw, expected):
    """UT-PY-157: the limit is read at call time; empty or invalid -> default, 0 or negative -> off; no default on a local model."""
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    monkeypatch.setenv(board.AGENT_TIMEOUT_ENV, raw)
    assert board.agent_timeout() == expected
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    local = None if expected == board.DEFAULT_AGENT_TIMEOUT_S else expected
    assert board.agent_timeout() == local


def test_execution_phase_role_times_out(monkeypatch):
    """IT-PY-066: in the execution phase a hanging role gets the note; the others and the QA test spec still run."""
    async def hang(agent_key, prompt):
        await anyio.sleep(10 if agent_key == "researcher" and "test specification" not in prompt else 0)
        return f"<{agent_key}>"
    monkeypatch.setattr(board, "call_agent", hang)
    monkeypatch.setenv(board.AGENT_TIMEOUT_ENV, "0.2")
    out = anyio.run(board.execute_tasks, "wbs", "plan")
    assert out["researcher"].startswith("[No answer:")
    assert out["engineer"] == "<engineer>" and out["test_spec"] == "<qa>"


def test_executive_states_working_then_done_or_no_answer(monkeypatch):
    """IT-PY-067: each executive reports "working" when its call starts, then "done"; a slow one goes to "no_answer"."""
    async def hang(agent_key, prompt):
        await anyio.sleep(10 if agent_key == "cfo" else 0.05)
        return f"<{agent_key}>"
    monkeypatch.setattr(board, "call_agent", hang)
    monkeypatch.setenv(board.AGENT_TIMEOUT_ENV, "0.3")
    states = board.StateLog()
    seen_during = []

    async def run():
        async with anyio.create_task_group() as tg:
            tg.start_soon(board.board_meeting, "x", states)
            await anyio.sleep(0.15)  # cto/cmo done, cfo still working
            seen_during.append(states.stalled())
    anyio.run(run)
    assert seen_during == [["cfo"]]
    for role in ("cto", "cmo"):
        assert [s for k, s, _ in states.events if k == role] == ["working", "done"]
    assert [s for k, s, _ in states.events if k == "cfo"] == ["working", "no_answer"]
    assert states.current() == {"cto": "done", "cmo": "done", "cfo": "no_answer"}
    assert states.stalled() == []
    t = {(k, s): sec for k, s, sec in states.events}
    assert t[("cfo", "no_answer")] >= 0.3 > t[("cto", "done")]


def test_executive_error_state_and_the_error_still_raises(monkeypatch):
    """IT-PY-068: an executive whose call raises reports "error", and the meeting still raises as before."""
    async def fail(agent_key, prompt):
        if agent_key == "cmo":
            raise RuntimeError("CMO model overloaded")
        await anyio.sleep(0.05 if agent_key in ("cto", "cfo") else 0)
        return f"<{agent_key}>"
    monkeypatch.setattr(board, "call_agent", fail)
    states = board.StateLog()
    with pytest.raises(BaseException) as ei:
        anyio.run(board.board_meeting, "x", states)
    assert any("CMO model overloaded" in str(e) for e in getattr(ei.value, "exceptions", [ei.value]))
    assert [s for k, s, _ in states.events if k == "cmo"] == ["working", "error"]


def test_states_without_time_limit_and_in_execution_phase(monkeypatch):
    """IT-PY-069: with the limit off the states are still reported; the execution team reports its own states; no listener changes nothing."""
    async def quick(agent_key, prompt):
        return f"<{agent_key}>"
    monkeypatch.setattr(board, "call_agent", quick)
    monkeypatch.setenv(board.AGENT_TIMEOUT_ENV, "0")
    states = board.StateLog()
    anyio.run(board.board_meeting, "x", states)
    assert states.current() == {"cto": "done", "cmo": "done", "cfo": "done"}
    team = board.StateLog()
    out = anyio.run(board.execute_tasks, "wbs", "plan", team)
    assert team.current() == {role: "done" for role in board.EXECUTION_ROLES}
    assert out == anyio.run(board.execute_tasks, "wbs", "plan")
    assert set(board.FINAL_STATES) == {"done", "no_answer", "error"}


def test_cli_prints_one_line_per_state_in_order(monkeypatch, capsys):
    """IT-PY-070: the CLI printer shows each state change as it happens, in order; a timed-out executive reads "no answer after N s"."""
    async def hang(agent_key, prompt):
        await anyio.sleep(10 if agent_key == "cfo" else {"cto": 0.05, "cmo": 0.1}.get(agent_key, 0))
        return f"<{agent_key}>"
    monkeypatch.setattr(board, "call_agent", hang)
    monkeypatch.setenv(board.AGENT_TIMEOUT_ENV, "0.3")
    monkeypatch.delenv("COMPANY_LANG", raising=False)
    printer = board.StatePrinter()
    anyio.run(board.board_meeting, "x", printer)
    lines = [ln for ln in capsys.readouterr().out.splitlines() if "⏱" in ln]
    assert lines == printer.printed
    name = {k: board.AGENTS[k]["name"] for k in board.EXECUTIVES}
    assert [ln.split(": ")[0].strip(" ⏱") for ln in lines[3:]] == [name["cto"], name["cmo"], name["cfo"]]
    assert all(ln.endswith("working...") for ln in lines[:3])
    assert lines[3].startswith(f"   ⏱ {name['cto']}: answered after ")
    assert lines[5] == f"   ⏱ {name['cfo']}: no answer after 0.3 s"
    assert printer.current() == {"cto": "done", "cmo": "done", "cfo": "no_answer"}


def test_state_lines_in_japanese(monkeypatch):
    """IT-PY-071: with COMPANY_LANG=ja the CLI state lines are Japanese; every state has a line in both languages."""
    monkeypatch.setenv("COMPANY_LANG", "ja")
    assert board.state_line("cfo", "no_answer", 180) == f"   ⏱ {board.AGENTS['cfo']['name']}: 180 秒たっても回答なし"
    assert board.state_line("cto", "done", 12.34).endswith("12.3 秒で回答")
    for lang in ("en", "ja"):
        assert set(board.STATE_TEXT[lang]) == {"working", *board.FINAL_STATES}
    monkeypatch.setenv("COMPANY_LANG", "en")
    assert board.state_line("qa", "error", 2).endswith(": error after 2 s")


@pytest.mark.parametrize("reply", ["", "   ", "}{ not json ]["])
def test_empty_or_malformed_output_is_passed_through(monkeypatch, reply):
    """IT-PY-039: empty/garbage model text does not crash the flow; every log key exists and later prompts still include the instruction."""
    rec = Recorder(delay=0, reply=lambda k: reply)
    monkeypatch.setattr(board, "call_agent", rec)
    log = anyio.run(board.board_meeting, "経費を削減")
    assert set(log) == {"coo_opening", "cto_opinion", "cmo_opinion", "cfo_opinion", "final_plan", "wbs", "timed_out"}
    assert log.pop("timed_out") == []
    assert all(v == reply for v in log.values())
    assert "経費を削減" in rec.calls[-1][1]


def test_execute_tasks_parallel_roles_then_test_spec(monkeypatch):
    """IT-PY-040: execution phase runs secretary/engineer/researcher/qa concurrently, then QA writes the test spec."""
    rec = Recorder(delay=0.1)
    monkeypatch.setattr(board, "call_agent", rec)
    out = anyio.run(board.execute_tasks, "WBS本文", "方針本文")
    assert overlap(rec.spans[:4], {"secretary", "engineer", "researcher", "qa"})
    assert rec.calls[-1][0] == "qa" and "test specification" in rec.calls[-1][1]
    assert set(out) == {"secretary", "engineer", "researcher", "qa", "test_spec"}


async def _gen(*msgs):
    for m in msgs:
        yield m


def test_call_agent_returns_result_message_text(monkeypatch):
    """IT-PY-041: call_agent returns ResultMessage.result, ignores other messages, passes persona + no tools."""
    seen = {}

    def fake_query(prompt, options):
        seen["options"] = options
        return _gen(AssistantMessage(content=[TextBlock("draft")], model="m"),
                    ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False,
                                  num_turns=1, session_id="s", result="final answer"),
                    ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False,
                                  num_turns=1, session_id="s", result="never read"))
    monkeypatch.setattr(board, "query", fake_query)
    assert anyio.run(board.call_agent, "cto", "q") == "final answer"
    assert seen["options"].allowed_tools == [] and seen["options"].max_turns == 3
    assert seen["options"].system_prompt == board.AGENTS["cto"]["personality"]


def test_call_agent_without_result_message_returns_empty(monkeypatch):
    """IT-PY-042: a stream with no ResultMessage (e.g. aborted) yields '' rather than raising."""
    monkeypatch.setattr(board, "query", lambda prompt, options: _gen(AssistantMessage(content=[], model="m")))
    assert anyio.run(board.call_agent, "coo", "q") == ""


def test_save_meeting_log_with_execution_phase(tmp_path, monkeypatch):
    """IT-PY-043: meeting log includes the execution section and test spec when an execution log is given."""
    monkeypatch.chdir(tmp_path)
    board.save_meeting_log("指示", {"wbs": "W"}, {"engineer": "E", "test_spec": "T"})
    body = next((tmp_path / "memory" / "meetings").glob("*.md")).read_text(encoding="utf-8")
    assert "# Execution phase" in body and "test specification outline\nT" in body and "## Final execution plan\n\n" in body


def test_cli_loop_meeting_execution_and_exit(tmp_path, monkeypatch):
    """IT-PY-044: CLI loop skips blank input, runs meeting → (y) execution → saves log, (n) skips execution, exits on 'exit'."""
    monkeypatch.chdir(tmp_path)
    rec = Recorder(delay=0)
    monkeypatch.setattr(board, "call_agent", rec)
    saved = []
    monkeypatch.setattr(board, "save_meeting_log", lambda ins, log, ex=None: saved.append((ins, ex is not None)))
    answers = iter(["", "新サービスを始めたい", "y", "コスト削減", "n", "exit"])
    monkeypatch.setattr("builtins.input", lambda *a: next(answers))
    board.run_company()
    assert saved == [("新サービスを始めたい", True), ("コスト削減", False)]
    keys = [k for k, _ in rec.calls]
    assert keys.count("coo") == 4 and keys.count("secretary") == 1


def test_cli_prints_route_suggestion_and_still_runs(tmp_path, monkeypatch, capsys):
    """IT-PY-057: the CLI prints the rule-based route suggestion for each instruction, then runs the board meeting anyway."""
    monkeypatch.chdir(tmp_path)
    rec = Recorder(delay=0)
    monkeypatch.setattr(board, "call_agent", rec)
    monkeypatch.setattr(board, "save_meeting_log", lambda *a, **k: None)
    answers = iter(["What is our refund policy?", "n", "exit"])
    monkeypatch.setattr("builtins.input", lambda *a: next(answers))
    board.run_company()
    out = capsys.readouterr().out
    assert "Suggested: single answer — no department or function named (suggestion only; the board meeting runs as asked)" in out
    assert [k for k, _ in rec.calls].count("coo") == 2
