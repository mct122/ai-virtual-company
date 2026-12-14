"""Unit tests: CLI commands of company/agents/company.py that need no LLM
(status, scan, run, assign, chat, main/argparse dispatch). Agent SDK runner is faked."""
import sys
from types import SimpleNamespace

import pytest

import agent_runner
import storage


def test_cmd_status_empty_and_populated(ws, capsys):
    """UT-PY-049: status shows an empty dashboard, then active/done projects, tasks and open escalations."""
    ws.company.cmd_status(None)
    assert "No projects yet" in capsys.readouterr().out
    sm = storage.StateManager()
    sm.save({"projects": [
        {"id": "P001", "name": "予約サイト", "description": "d" * 70, "created_at": "2026-12-01",
         "status": "active", "tasks": [{"description": "API", "owner": "Alex", "priority": "high", "status": "done"},
                                       {"description": "謎", "owner": "Ghost"}]},
        {"id": "P002", "name": "空", "status": "active"},
        {"id": "P003", "name": "完了", "status": "done"}],
        "escalations": [{"problem": "納期", "status": "open", "from": "Alex"}, {"problem": "x", "status": "resolved"}]})
    ws.company.cmd_status(None)
    out = capsys.readouterr().out
    assert "Active projects: 2" in out and "Finished projects: 1" in out and "..." in out
    assert "✅ 🔴 high  [💻Alex]  API" in out and "Tasks: none" in out and "Open escalations: 1" in out


def _tasks_md(ws, name, body):
    d = ws.projects_dir / name
    d.mkdir(parents=True, exist_ok=True)
    (d / "tasks.md").write_text(body, encoding="utf-8")


def test_cmd_scan_imports_pending_tasks(ws, capsys):
    """UT-PY-050: scan imports '- [ ]' lines as tasks with owner/priority and sequential ids (bug fix: ids skipped numbers), skips '_' folders and done lines."""
    _tasks_md(ws, "bakery", "- [ ] API実装 @Alex #high\n- [ ] 調査 @Ghost #低\n- [x] 済み @Sam\n* [ ] 見積\n")
    _tasks_md(ws, "_template", "- [ ] テンプレ @Alex\n")
    ws.company.cmd_scan(None)
    proj = storage.StateManager().load()["projects"]
    assert [p["name"] for p in proj] == ["bakery"]
    tasks = proj[0]["tasks"]
    assert [(t["id"], t["description"], t["owner"], t["priority"]) for t in tasks] == [
        ("P001-T01", "API実装", "Alex", "high"),
        ("P001-T02", "調査", "Morgan", "low"),
        ("P001-T03", "見積", "Morgan", "medium")]


def test_cmd_scan_is_idempotent_for_tagged_tasks(ws):
    """UT-PY-051: running scan twice must not duplicate tasks that carry @owner/#priority tags (bug fix)."""
    _tasks_md(ws, "bakery", "- [ ] API実装 @Alex #high\n- [ ] 見積\n")
    ws.company.cmd_scan(None)
    ws.company.cmd_scan(None)
    tasks = storage.StateManager().load()["projects"][0]["tasks"]
    assert [t["description"] for t in tasks] == ["API実装", "見積"]


def test_cmd_scan_new_project_id_does_not_collide(ws):
    """UT-PY-052: a project imported by scan gets max(id)+1, not len()+1, so it never reuses an existing id (bug fix)."""
    storage.StateManager().save({"projects": [{"id": "P003", "name": "old", "tasks": []}], "escalations": []})
    _tasks_md(ws, "new", "- [ ] a\n")
    _tasks_md(ws, "newer", "- [ ] b\n")
    ws.company.cmd_scan(None)
    ids = [p["id"] for p in storage.StateManager().load()["projects"]]
    assert ids == ["P003", "P004", "P005"]


def test_cmd_scan_without_projects_dir(ws, capsys):
    """UT-PY-053: scan with no projects/ folder reports it and returns."""
    ws.company.cmd_scan(None)
    assert "Projects folder not found" in capsys.readouterr().out


@pytest.fixture
def fake_runner(monkeypatch):
    calls = []
    box = SimpleNamespace(calls=calls, outcome=SimpleNamespace(is_error=False))

    def run(agent_key, task, **kw):
        calls.append((agent_key, task, kw))
        if isinstance(box.outcome, BaseException):
            raise box.outcome
        return box.outcome
    monkeypatch.setattr(agent_runner, "run_agent_task", run)
    return box


def test_cmd_run_passes_options_and_handles_errors(ws, fake_runner, capsys):
    """UT-PY-054: `run` forwards agent/task/cwd/max_turns; ValueError and other errors are printed, not raised."""
    ws.company.cmd_run(SimpleNamespace(agent="Riley", task="調査", cwd="C:/x", max_turns=5))
    ws.company.cmd_run(SimpleNamespace(agent="Riley", task="調査", cwd=None, max_turns=30))
    assert fake_runner.calls == [("Riley", "調査", {"max_turns": 5, "cwd": "C:/x"}),
                                 ("Riley", "調査", {"max_turns": 30})]
    fake_runner.outcome = ValueError("Unknown staff member 'X'")
    ws.company.cmd_run(SimpleNamespace(agent="X", task="t"))
    fake_runner.outcome = RuntimeError("boom")
    ws.company.cmd_run(SimpleNamespace(agent="X", task="t"))
    out = capsys.readouterr().out
    assert "Unknown staff member" in out and "Run error: boom" in out


@pytest.mark.parametrize("outcome,status", [
    (SimpleNamespace(is_error=False), "done"),
    (SimpleNamespace(is_error=True), "in_progress"),
    (ValueError("bad agent"), "pending"),
    (RuntimeError("crash"), "pending"),
])
def test_cmd_assign_updates_task_status(ws, fake_runner, outcome, status):
    """UT-PY-055: `assign` marks the task in_progress, then done / stays in_progress on error / back to pending on exceptions."""
    sm = storage.StateManager()
    sm.save({"projects": [{"id": "P001", "tasks": [{"id": "P001-T01", "description": "API", "status": "pending"}]}]})
    fake_runner.outcome = outcome
    ws.company.cmd_assign(SimpleNamespace(agent="Alex", task_id="P001-T01"))
    assert sm.load()["projects"][0]["tasks"][0]["status"] == status
    assert fake_runner.calls[0] == ("Alex", "API", {"task_id": "P001-T01"})


def test_cmd_assign_unknown_task(ws, fake_runner, capsys):
    """UT-PY-056: `assign` with an unknown task id prints a hint and runs nothing."""
    ws.company.cmd_assign(SimpleNamespace(agent="Alex", task_id="P9-T9"))
    assert "not found" in capsys.readouterr().out and fake_runner.calls == []


def test_cmd_run_and_assign_import_error(ws, monkeypatch, capsys):
    """UT-PY-057: run/assign report a missing agent_runner instead of crashing."""
    monkeypatch.setitem(sys.modules, "agent_runner", None)
    ws.company.cmd_run(SimpleNamespace(agent="A", task="t"))
    ws.company.cmd_assign(SimpleNamespace(agent="A", task_id="t"))
    assert capsys.readouterr().out.count("could not import agent_runner") == 2


def test_cmd_chat_delegates_to_chat_module(ws, monkeypatch):
    """UT-PY-058: `chat --agent X` calls chat.chat_with_agent with the loaded key; no agent → nothing."""
    import chat
    seen = []
    monkeypatch.setattr(chat, "chat_with_agent", lambda a, k: seen.append((a, k)))
    ws.company.cmd_chat(SimpleNamespace(agent="Sam"))
    monkeypatch.setattr("builtins.input", lambda *a: "")
    ws.company.cmd_chat(SimpleNamespace(agent=None))
    assert seen == [("Sam", "test-key-not-real")]


@pytest.mark.parametrize("argv,expected", [
    (["status"], "cmd_status"), (["dispatch"], "cmd_dispatch"), (["scan"], "cmd_scan"),
    (["new"], "cmd_new"), (["proactive"], "cmd_proactive"), (["pdca"], "cmd_pdca"),
    (["meeting", "議題"], "cmd_meeting"), (["escalate", "問題", "--from", "Alex"], "cmd_escalate"),
    (["chat", "-a", "Sam"], "cmd_chat"), (["run", "Riley", "調べて", "--max-turns", "3"], "cmd_run"),
    (["assign", "Alex", "P001-T01"], "cmd_assign"),
])
def test_main_routes_subcommands(ws, monkeypatch, argv, expected):
    """UT-PY-059: argparse subcommands route to the matching cmd_* handler with parsed args."""
    seen = []
    for name in ("cmd_status", "cmd_dispatch", "cmd_scan", "cmd_new", "cmd_proactive", "cmd_pdca",
                 "cmd_meeting", "cmd_escalate", "cmd_chat", "cmd_run", "cmd_assign"):
        monkeypatch.setattr(ws.company, name, lambda args, n=name: seen.append((n, args)))
    monkeypatch.setattr(sys, "argv", ["company.py"] + argv)
    ws.company.main()
    assert seen[0][0] == expected
    if expected == "cmd_run":
        assert seen[0][1].max_turns == 3 and seen[0][1].cwd is None
    if expected == "cmd_escalate":
        assert seen[0][1].from_agent == "Alex"


def test_main_without_command_shows_status_and_usage(ws, monkeypatch, capsys):
    """UT-PY-060: no subcommand → status dashboard + usage text."""
    monkeypatch.setattr(sys, "argv", ["company.py"])
    ws.company.main()
    out = capsys.readouterr().out
    assert "dashboard" in out and "Usage" in out
