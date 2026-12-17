"""Unit tests: company/agents/agent_runner.py with claude_agent_sdk.query mocked.

The fake query yields real SDK message dataclasses (AssistantMessage/TextBlock/
ToolUseBlock/ResultMessage) and fires the PostToolUse hook, so no CLI or network is used.
"""
import json
import os

import pytest
from claude_agent_sdk import AssistantMessage, ResultMessage
from claude_agent_sdk.types import TextBlock, ToolUseBlock

import agent_runner as ar
import task_log


def result_msg(is_error=False, cost=0.0123, result="done"):
    return ResultMessage(subtype="success", duration_ms=10, duration_api_ms=8, is_error=is_error,
                         num_turns=1, session_id="sess-1", total_cost_usd=cost, result=result)


@pytest.fixture
def sdk(monkeypatch, tmp_path):
    """Replace agent_runner.query; record options; redirect log folders into tmp_path."""
    monkeypatch.setattr(task_log, "LOG_BASE", tmp_path / "logs" / "tasks")
    monkeypatch.setattr(task_log, "PROJECTS_DIR", tmp_path / "projects")
    state = {"options": [], "prompts": [], "script": None, "raise": None}

    async def fake_query(prompt, options):
        state["options"].append(options)
        state["prompts"].append(prompt)
        state["claudecode_during"] = os.environ.get("CLAUDECODE")
        if state["raise"]:
            raise state["raise"]
        hook = options.hooks["PostToolUse"][0].hooks[0]
        for msg in state["script"] or [
            AssistantMessage(content=[TextBlock("調査しました。"),
                                      ToolUseBlock(id="t1", name="Write", input={"file_path": "out.md"})],
                             model="claude-sonnet-4-6"),
            result_msg(),
        ]:
            if isinstance(msg, AssistantMessage):
                for b in msg.content:
                    if isinstance(b, ToolUseBlock):
                        await hook({"tool_input": b.input}, b.id, None)
                        await hook({"tool_input": b.input}, b.id, None)  # duplicate ignored
            yield msg
    monkeypatch.setattr(ar, "query", fake_query)
    return state


def test_resolve_agent(monkeypatch):
    """UT-PY-061: exact name, unique partial match, ambiguous/unknown → None."""
    assert ar._resolve_agent("Riley") == "Riley"
    assert ar._resolve_agent("Kai") == "Kai"
    assert ar._resolve_agent("Rile") == "Riley"
    assert ar._resolve_agent("R") is None        # Riley/Reese/Robin/Rowan…
    assert ar._resolve_agent("Nobody") is None


def test_run_agent_task_collects_text_tools_cost_and_files(sdk, tmp_path):
    """UT-PY-062: text, tool calls, cost, session id and Write/Edit file changes are collected and logged."""
    r = ar.run_agent_task("Riley", "競合を調べて", cwd=str(tmp_path), max_turns=5, task_id="P001-T01")
    assert r.full_text == "調査しました。" and not r.is_error
    assert r.tool_calls == [{"name": "Write", "input": {"file_path": "out.md"}}]
    assert r.changed_files == ["out.md"] and r.total_cost_usd == 0.0123 and r.session_id == "sess-1"
    opts = sdk["options"][0]
    assert opts.cwd == str(tmp_path) and opts.max_turns == 5 and opts.model == "claude-sonnet-4-6"
    assert opts.tools == ar.DEPT_TOOLS["リサーチ"] and opts.max_budget_usd == 1.00
    assert opts.thinking is None and opts.permission_mode == "bypassPermissions"
    log = r.log_path.read_text(encoding="utf-8")
    assert "| Task ID | P001-T01 |" in log and "$0.0123" in log and "- `out.md`" in log and "`Write`" in log


def test_pm_gets_opus_and_adaptive_thinking_and_github_mcp(sdk, monkeypatch):
    """UT-PY-063: PM dept → Opus + adaptive thinking; GitHub MCP only for listed depts when a token is set."""
    monkeypatch.setenv("GITHUB_TOKEN", "fake-token-for-test")
    ar.run_agent_task("Morgan", "計画して")
    ar.run_agent_task("Sam", "LP文案")      # マーケ: not a GitHub dept
    pm, mk = sdk["options"]
    assert pm.model == "claude-opus-4-6" and pm.thinking == {"type": "adaptive"}
    assert pm.mcp_servers["github"]["env"]["GITHUB_PERSONAL_ACCESS_TOKEN"] == "fake-token-for-test"
    assert mk.mcp_servers is None and mk.thinking is None and mk.model == "claude-sonnet-4-6"


def test_error_result_and_project_deliverables(sdk, tmp_path):
    """UT-PY-064: an is_error ResultMessage marks the task failed; deliverables copied only on success."""
    sdk["script"] = [result_msg(is_error=True, cost=None, result="limit")]
    r = ar.run_agent_task("Alex", "実装", project_name="bakery")
    assert r.is_error and r.full_text == "" and r.total_cost_usd is None
    assert "❌ Error" in r.log_path.read_text(encoding="utf-8")
    assert not (tmp_path / "projects" / "bakery").exists()
    sdk["script"] = None
    ok = ar.run_agent_task("Alex", "実装", project_name="bakery")
    assert (tmp_path / "projects" / "bakery" / "deliverables" / ok.log_path.name).exists()


def test_sdk_exception_is_captured_and_claudecode_env_restored(sdk, monkeypatch):
    """UT-PY-065: an exception from the SDK becomes is_error + message; CLAUDECODE is hidden during the run and restored."""
    monkeypatch.setenv("CLAUDECODE", "1")
    sdk["raise"] = ConnectionError("cli not found")
    r = ar.run_agent_task("Blake", "テスト")
    assert r.is_error and "[Run error: ConnectionError: cli not found]" in r.full_text
    assert sdk["claudecode_during"] is None and os.environ["CLAUDECODE"] == "1"


def test_run_agent_task_rejects_unknown_and_ambiguous():
    """UT-PY-066: unknown names and ambiguous partial names raise ValueError with a helpful message."""
    with pytest.raises(ValueError, match="not found"):
        ar.run_agent_task("Nobody", "x")
    with pytest.raises(ValueError, match="matches several employees"):
        ar.run_agent_task("R", "x")


def test_run_checker_task_uses_qa_and_checker_prompt(sdk):
    """UT-PY-067: checker mode runs the first QA agent with the [CHECKER] prompt and 10 turns."""
    r = ar.run_checker_task("Alex", "spec.md", "src/app.py", task_id="T1")
    assert r.agent_key == "Blake"
    assert sdk["prompts"][0].strip().startswith(ar.CHECKER_PREFIX) and "The Maker is Alex" in sdk["prompts"][0]
    assert sdk["options"][0].max_turns == 10


def test_checker_falls_back_to_maker_without_qa(sdk, monkeypatch):
    """UT-PY-068: with no QA agent on the roster the maker itself is used as checker."""
    no_qa = {k: v for k, v in ar.AGENTS.items() if v["department"] != "QA"}
    monkeypatch.setattr(ar, "AGENTS", no_qa)
    assert ar.run_checker_task("Alex", "s", "a").agent_key == "Alex"


def test_save_log_without_tools_or_cost(tmp_path, monkeypatch):
    """UT-PY-069: _save_log omits tool/file sections when empty and shows N/A for unknown cost/task id."""
    monkeypatch.setattr(task_log, "LOG_BASE", tmp_path)
    p = ar._save_log("Sam", "マーケ", "task", "text", [], False, None, None)
    body = p.read_text(encoding="utf-8")
    assert "| Cost | N/A |" in body and "| Task ID | N/A |" in body
    assert "## Tools used" not in body and "## Changed files" not in body


def test_dept_tables_cover_every_roster_department():
    """UT-PY-070: every department on the roster has tools, a model and a budget (no silent defaults)."""
    depts = {a["department"] for a in ar.AGENTS.values()}
    assert depts <= set(ar.DEPT_TOOLS) and depts <= set(ar.DEPT_MODEL)
    missing_budget = depts - set(ar.DEPT_MAX_BUDGET)
    assert missing_budget == {"インフラ"}, missing_budget  # documented gap: インフラ uses DEFAULT_MAX_BUDGET
