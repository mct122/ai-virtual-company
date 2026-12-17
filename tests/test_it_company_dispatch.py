"""Integration tests: company/agents command flows (company.py CLI) end-to-end on a tmp workspace.

Message in (inbox .txt) → routing decision (PM / direct / @all / kickoff) → agent reply
or Agent-SDK task → output written (channel / DM / project chat / processed/ / stack /
HEARTBEAT / escalations). The LLM is a scripted FakeAnthropic and the Agent SDK runner
is replaced by a fake, so nothing leaves the machine.
"""
import json
import sys
from types import SimpleNamespace

import pytest

from fakes import FakeAnthropic, prompt_of

import agent_runner
from roster import AGENTS
import autonomy
import dispatch
import meetings
import projects
import routing
import storage
from datetime import UTC


def agent_of(kw):
    """Which roster agent a stream/create call is speaking as (by system prompt prefix)."""
    system = kw.get("system") or ""
    if isinstance(system, list):
        system = system[0]["text"]
    for k, a in AGENTS.items():
        if system.startswith(a["system_prompt"]):
            return k
    return None


class Router:
    """Scripted LLM: routes on prompt text. Override attributes per test."""

    def __init__(self, pm_pick='{"agent": "Alex", "reason": "実装"}', mode="chat", reply=None,
                 kickoff=None, detector="なし"):
        self.pm_pick, self.mode, self.kickoff, self.detector = pm_pick, mode, kickoff, detector
        self.reply = reply or (lambda agent, prompt: f"{agent}です。対応します。")

    def __call__(self, kind, kw):
        p = prompt_of(kw)
        if routing.PM_ASSIGN_INSTRUCTION in p:
            return self.pm_pick
        if projects.KICKOFF_INSTRUCTION in p:
            return self.kickoff
        if routing.CLASSIFY_INSTRUCTION in p:
            return self.mode
        if kind == "create":
            return self.detector
        return self.reply(agent_of(kw), p)


@pytest.fixture
def runner(monkeypatch):
    calls = []
    result = SimpleNamespace(full_text="作業完了: LPのたたき台を作成しました。" * 5,
                             changed_files=["lp/index.html"], is_error=False)

    def fake_run_agent_task(agent_key, task, **kw):
        calls.append({"agent": agent_key, "task": task, **kw})
        if isinstance(result.full_text, BaseException):
            raise result.full_text
        return result
    monkeypatch.setattr(agent_runner, "run_agent_task", fake_run_agent_task)
    return SimpleNamespace(calls=calls, result=result)


def setup_project(ws, cid="p", members=("Morgan", "Alex", "Riley"), brief=True):
    ws.write_channels([{"id": "general", "type": "general", "members": ["all"]},
                       {"id": "escalations", "type": "escalation", "members": ["all"]},
                       {"id": cid, "type": "project", "members": list(members)}])
    if brief:
        d = ws.projects_dir / cid
        d.mkdir(parents=True, exist_ok=True)
        (d / "brief.md").write_text("# p\nパン屋の予約サイト", encoding="utf-8")


def processed(ws):
    return sorted(f.name for f in ws.processed_dir.glob("*.txt")) if ws.processed_dir.exists() else []


def run_dispatch(ws, router):
    client = ws.use_client(FakeAnthropic(router))
    ws.company.cmd_dispatch(None)
    return client


# ── dispatch ──────────────────────────────────────────────────────────────────

def test_dispatch_empty_inbox(ws, capsys):
    """IT-PY-001: empty inbox → friendly message, no client created, no heartbeat written."""
    ws.company.cmd_dispatch(None)
    assert "The inbox is empty" in capsys.readouterr().out
    assert not (ws.board_dir / "HEARTBEAT.md").exists()


def test_dispatch_pm_routes_channel_message_and_chains_mention(ws, runner):
    """IT-PY-002: PM picks a channel member → chat reply posted → @mention queued and processed in the same run (depth-limited)."""
    setup_project(ws)
    ws.write_inbox("task_1.txt", "【チャンネル: p】\nトップページの構成どうする？")
    router = Router(reply=lambda a, p: "Riley調べて @Riley" if a == "Alex" else f"{a}: 調査します @Alex")
    client = run_dispatch(ws, router)
    msgs = ws.messages("p")
    assert [m["author"] for m in msgs] == ["Alex", "Riley"]
    # Riley's reply mentions Alex again but depth=1 → no further chain
    assert len(processed(ws)) == 2 and not list(ws.root_inbox.glob("*.txt"))
    stack = storage.load_task_stack()["tasks"]
    assert stack["task_1.txt"]["status"] == "done" and stack["task_1.txt"]["agent"] == "Alex"
    assert "| dispatch | 2 |" in (ws.board_dir / "HEARTBEAT.md").read_text(encoding="utf-8")
    pm_prompt = next(p for p in client.prompts("stream") if routing.PM_ASSIGN_INSTRUCTION in p)
    assert "- Riley (Research)" in pm_prompt and "- Sam (" not in pm_prompt  # only channel members offered
    rel = json.loads(ws.context.RELATIONSHIPS_FILE.read_text(encoding="utf-8"))
    assert rel["Alex"]["Morgan"] >= 1


def test_dispatch_pm_pick_outside_channel_falls_back_to_member(ws, runner):
    """IT-PY-003: PM picks a non-member (or garbage) → falls back to the first channel member."""
    setup_project(ws, members=("Morgan", "Alex"))
    ws.write_inbox("t.txt", "【チャンネル: p】\n相談です")
    run_dispatch(ws, Router(pm_pick="私はSamが良いと思います（JSONなし）"))
    assert ws.messages("p")[0]["author"] == "Morgan"


def test_dispatch_pm_partial_name_normalised(ws, runner):
    """IT-PY-004: PM answer with a partial name ('Rile') is normalised to the roster key."""
    setup_project(ws)
    ws.write_inbox("t.txt", "【チャンネル: p】\n調べて")
    run_dispatch(ws, Router(pm_pick='{"agent": "Rile", "reason": "x"}'))
    assert ws.messages("p")[0]["author"] == "Riley"


def test_dispatch_no_channel_pure_task_mode(ws, runner):
    """IT-PY-005: CLI task (no channel/DM) → PM route over all staff → Agent SDK run → lesson extraction."""
    ws.write_inbox("cli.txt", "競合3社を調べてまとめて", where="INBOX_DIR")
    router = Router(pm_pick='{"agent": "Riley", "reason": "調査"}',
                    detector='{"has_lesson": true, "lesson": "出典を必ず書く"}')
    run_dispatch(ws, router)
    assert runner.calls == [{"agent": "Riley", "task": "競合3社を調べてまとめて"}]
    assert "出典を必ず書く" in ws.context.load_agent_feedback("Riley")
    assert processed(ws)[0].endswith("_cli.txt")


def test_dispatch_no_channel_unparseable_pm_marks_failed_routing(ws, runner, capsys):
    """IT-PY-006: no channel + malformed PM output → routing fails, file moved to processed/, nothing run."""
    ws.write_inbox("cli.txt", "何か", where="PROJECTS_INBOX")
    run_dispatch(ws, Router(pm_pick="{bad json"))
    assert runner.calls == [] and len(processed(ws)) == 1
    assert "Assignment failed" in capsys.readouterr().out


def test_dispatch_pm_stream_error_leaves_file(ws, runner):
    """IT-PY-007: PM routing call raises → task skipped and left in the inbox for the next run."""
    ws.write_inbox("cli.txt", "何か")

    def router(kind, kw):
        if routing.PM_ASSIGN_INSTRUCTION in prompt_of(kw):
            return RuntimeError("API down")
        return "なし"
    run_dispatch(ws, router)
    assert (ws.root_inbox / "cli.txt").exists() and processed(ws) == []


def test_dispatch_task_mode_runs_agent_sdk_in_project_dir(ws, runner):
    """IT-PY-008: classifier says 'task' → ack posted, Agent SDK runs with project cwd and context, result + files posted."""
    setup_project(ws)
    ws.write_inbox("t.txt", "【チャンネル: p】\nLPのHTMLを作って保存して")
    run_dispatch(ws, Router(mode="task", detector='{"has_lesson": false}'))
    call = runner.calls[0]
    assert call["agent"] == "Alex" and call["cwd"] == str(ws.projects_dir / "p")
    assert "[CEO instruction]\nLPのHTMLを作って保存して" in call["task"] and "[Project info]" in call["task"]
    contents = [m["content"] for m in ws.messages("p")]
    assert contents[0] == dispatch.TASK_ACCEPTED_MSG and "- `lp/index.html`" in contents[1]


def test_dispatch_task_mode_error_and_workspace_cwd(ws, runner):
    """IT-PY-009: Agent SDK error result is flagged in the channel; registered workspace is used as cwd."""
    setup_project(ws)
    ext = ws.root / "client-repo"
    ext.mkdir()
    ws.workspace_file.write_text(json.dumps({"p": str(ext)}), encoding="utf-8")
    runner.result.is_error = True
    ws.write_inbox("t.txt", "【チャンネル: p】\n直して")
    run_dispatch(ws, Router(mode="task"))
    assert runner.calls[0]["cwd"] == str(ext)
    assert ws.messages("p")[-1]["content"].startswith("⚠️ An error occurred during the work")


def test_dispatch_task_mode_cwd_fallback_to_projects_root(ws, runner):
    """IT-PY-010: task-mode channel without a project folder runs in projects/ root."""
    ws.write_channels([{"id": "ops", "type": "custom", "members": ["Kai"]}])
    ws.write_inbox("t.txt", "【チャンネル: ops】\nサーバー設定を保存して")
    run_dispatch(ws, Router(pm_pick='{"agent": "Kai", "reason": "x"}', mode="task"))
    assert runner.calls[0]["cwd"] == str(ws.projects_dir)


def test_dispatch_runner_exception_marks_failed_and_keeps_file(ws, runner):
    """IT-PY-011: exception during execution → stack 'failed', file stays in the inbox."""
    setup_project(ws)
    runner.result.full_text = RuntimeError("sdk crashed")
    ws.write_inbox("t.txt", "【チャンネル: p】\n作って")
    run_dispatch(ws, Router(mode="task"))
    assert storage.load_task_stack()["tasks"]["t.txt"]["status"] == "failed"
    assert (ws.root_inbox / "t.txt").exists()


def test_dispatch_dm_direct_reply(ws, runner):
    """IT-PY-012: 【DM宛先】 skips the PM and writes the reply to the agent's DM history."""
    ws.write_inbox("dm.txt", "【DM宛先: Robin】\n明日の予定は？")
    client = run_dispatch(ws, Router())
    dm = json.loads((ws.dm_dir / "Robin.json").read_text(encoding="utf-8"))
    assert dm[-1]["agent"] == "Robin"
    assert not any(routing.PM_ASSIGN_INSTRUCTION in p for p in client.prompts())


def test_dispatch_project_chat_reply(ws, runner):
    """IT-PY-013: 【プロジェクト】+【直接担当】 → reply appended to projects/<name>/chat.json."""
    ws.write_inbox("pc.txt", "【プロジェクト: alpha】\n【直接担当: Sam】\n提案書の構成は？")
    run_dispatch(ws, Router())
    chat = json.loads((ws.projects_dir / "alpha" / "chat.json").read_text(encoding="utf-8"))
    assert chat[0]["agent"] == "Sam"


@pytest.mark.parametrize("header,members", [
    ("【直接担当: Nobody】", ("Morgan", "Alex")),       # unknown agent
    ("【直接担当: Sam】", ("Morgan", "Alex")),          # not a channel member
    ("【直接担当: Alex】", ()),                          # channel has no members
    ("", ()),                                           # PM path, channel has no members
])
def test_dispatch_direct_target_rejections(ws, runner, header, members):
    """IT-PY-014: unknown / non-member direct targets and member-less channels → processed without a reply."""
    ws.write_channels([{"id": "c", "type": "custom", "members": list(members)}])
    ws.write_inbox("x.txt", f"【チャンネル: c】\n{header}\nお願い")
    run_dispatch(ws, Router())
    assert ws.messages("c") == [] and len(processed(ws)) == 1


def test_dispatch_all_mention_every_member_replies(ws, runner):
    """IT-PY-015: @all → every channel member replies once, collaboration recorded, notes extracted."""
    setup_project(ws, members=("Morgan", "Alex", "Riley"))
    ws.write_inbox("all.txt", "【チャンネル: p】\n@all 今週の進捗を教えて")
    router = Router(detector="- 金曜に進捗共有")
    run_dispatch(ws, router)
    assert [m["author"] for m in ws.messages("p")] == ["Morgan", "Alex", "Riley"]
    assert "金曜に進捗共有" in (ws.projects_dir / "p" / "notes.md").read_text(encoding="utf-8")
    rel = json.loads(ws.context.RELATIONSHIPS_FILE.read_text(encoding="utf-8"))
    assert rel["Alex"]["Riley"] == 1


def test_dispatch_all_mention_without_members(ws, runner):
    """IT-PY-016: @all in a channel with no members → nobody replies, file processed."""
    ws.write_channels([{"id": "c", "type": "custom", "members": []}])
    ws.write_inbox("all.txt", "【チャンネル: c】\n@all 集合")
    run_dispatch(ws, Router())
    assert ws.messages("c") == [] and len(processed(ws)) == 1


def test_dispatch_skips_comments_and_unmet_dependencies(ws, runner):
    """IT-PY-017: '#'-files and empty files are ignored; unmet 【依存タスク】 leaves the file in the inbox."""
    ws.write_inbox("a_comment.txt", "# メモ")
    ws.write_inbox("b_empty.txt", "   ")
    ws.write_inbox("c_dep.txt", "【依存タスク: z.txt】\n後続作業")
    run_dispatch(ws, Router())
    assert processed(ws) == [] and runner.calls == []
    assert sorted(f.name for f in ws.root_inbox.glob("*.txt")) == ["a_comment.txt", "b_empty.txt", "c_dep.txt"]


def test_dispatch_attachments_passed_to_agent(ws, runner):
    """IT-PY-018: 【添付JSON】 text files are inlined in the prompt and images sent as image blocks; bad JSON tolerated."""
    setup_project(ws)
    up = ws.ui_public / "uploads"
    up.mkdir(parents=True)
    (up / "req.txt").write_text("要件: 予約は30分単位", encoding="utf-8")
    (up / "logo.png").write_bytes(b"PNG")
    atts = json.dumps([{"name": "req.txt", "type": "text/plain", "url": "/uploads/req.txt"},
                       {"name": "logo.png", "type": "image/png", "url": "/uploads/logo.png"}])
    ws.write_inbox("a.txt", f"【チャンネル: p】\n【直接担当: Alex】\n【添付JSON: {atts}】\n見て")
    ws.write_inbox("b.txt", "【チャンネル: p】\n【直接担当: Alex】\n【添付JSON: [not json]】\n見て")
    client = run_dispatch(ws, Router())
    reply_calls = [kw for k, kw in client.calls if k == "stream" and agent_of(kw) == "Alex"]
    first = reply_calls[0]["messages"][0]["content"]
    assert first[0]["type"] == "image" and "予約は30分単位" in first[-1]["text"]
    assert len(ws.messages("p")) == 2


def test_dispatch_out_of_scope_reply_is_delegated_and_chained(ws, runner):
    """IT-PY-019: '専門外' reply → PM re-routes to the right agent → delegated task processed in the same run."""
    setup_project(ws, members=("Morgan", "Alex", "Kai"))
    ws.write_inbox("t.txt", "【チャンネル: p】\n【直接担当: Alex】\nDNS設定して")

    def reply(agent, prompt):
        return "それは私の専門外です。" if agent == "Alex" else "Kaiが対応します。"
    router = Router(reply=reply, pm_pick='{"agent": "Kai", "reason": "インフラ"}')
    run_dispatch(ws, router)
    assert [m["author"] for m in ws.messages("p")] == ["Alex", "Kai"]
    assert any("task_delegate_" in n for n in processed(ws))


def test_dispatch_self_delegation_is_refused(ws, runner):
    """IT-PY-035: PM re-routing an out-of-scope task back to the same agent must not create a delegate task (loop guard, bug fix)."""
    setup_project(ws, members=("Morgan", "Alex"))
    ws.write_inbox("t.txt", "【チャンネル: p】\n【直接担当: Alex】\nDNS設定して")
    run_dispatch(ws, Router(reply=lambda a, p: "それは私の専門外です。", pm_pick='{"agent": "Alex"}'))
    assert [m["author"] for m in ws.messages("p")] == ["Alex"]
    assert not any("task_delegate_" in n for n in processed(ws))


def test_dispatch_escalation_and_info_shortage_detected(ws, runner):
    """IT-PY-020: urgent keyword → escalation file + toast; info-shortage → CEO question list."""
    setup_project(ws)
    ws.write_inbox("t.txt", "【チャンネル: p】\n【直接担当: Alex】\n状況は？")
    run_dispatch(ws, Router(reply=lambda a, p: "本番停止です。仕様が不明です。"))
    assert list(ws.esc_urgent_dir.glob("urgent_*_Alex.txt"))
    assert list(ws.esc_normal_dir.glob("question_list_*_Alex.md"))
    assert ws.notifications and ws.notifications[0][2] is True


def test_dispatch_triggers_reflection_at_threshold(ws, runner, monkeypatch):
    """IT-PY-021: once an agent hits REFLECTION_TASK_THRESHOLD, a reflection is generated and saved."""
    setup_project(ws)
    monkeypatch.setattr(dispatch, "get_reflection_task_count", lambda a: 99)
    ws.write_inbox("t.txt", "【チャンネル: p】\n【直接担当: Alex】\n相談")
    run_dispatch(ws, Router(detector='{"insights": ["まず聞く"]}'))
    assert "まず聞く" in ws.context.load_reflection("Alex")


def test_dispatch_import_error_of_runner(ws, monkeypatch, capsys):
    """IT-PY-022: if agent_runner cannot be imported, dispatch reports it and returns."""
    monkeypatch.setitem(sys.modules, "agent_runner", None)
    ws.company.cmd_dispatch(None)
    assert "could not import agent_runner" in capsys.readouterr().out


# ── kickoff ───────────────────────────────────────────────────────────────────

KICKOFF_PLAN = json.dumps({
    "brief": "パン屋の予約サイト", "milestones": ["要件", "実装"], "project_pm": "Tay",
    "members": [{"agent": "Alex", "role": "実装", "first_task": "画面設計"},
                {"agent": "Rile", "role": "調査", "first_task": "競合調査"},
                {"agent": "Ghost", "role": "?", "first_task": "?"}]}, ensure_ascii=False)


def test_kickoff_builds_team_files_and_posts(ws, runner):
    """IT-PY-023: first CEO post in a member-less project → PM plan → brief/tasks/members files, intros, channel members set; unknown names in the plan are dropped (bug fix: KeyError)."""
    setup_project(ws, cid="bakery", members=(), brief=False)
    ws.write_inbox("k.txt", "【チャンネル: bakery】\nパン屋の予約サイトを作りたい")
    run_dispatch(ws, Router(kickoff=f"計画です: {KICKOFF_PLAN}"))
    d = ws.projects_dir / "bakery"
    assert json.loads((d / "members.json").read_text(encoding="utf-8")) == ["Taylor", "Alex", "Riley"]
    assert "- [ ] 画面設計 @Alex #medium" in (d / "tasks.md").read_text(encoding="utf-8")
    assert "要件" in (d / "brief.md").read_text(encoding="utf-8")
    assert "Ghost" not in (d / "brief.md").read_text(encoding="utf-8")
    authors = [m["author"] for m in ws.messages("bakery")]
    assert authors == ["Taylor", "Alex", "Riley"]
    chs = json.loads((ws.channels_dir / "channels.json").read_text(encoding="utf-8"))
    assert next(c for c in chs if c["id"] == "bakery")["members"] == ["Taylor", "Alex", "Riley"]
    assert len(processed(ws)) == 1


def test_kickoff_understaffed_alerts_escalations(ws):
    """IT-PY-024: plan with no resolvable members → understaffing alert posted to #escalations."""
    setup_project(ws, cid="solo", members=(), brief=False)
    plan = json.dumps({"brief": "x", "milestones": [], "project_pm": "Ghost", "members": []})
    client = FakeAnthropic(Router(kickoff=plan))
    projects.run_project_kickoff(client, "solo", "概要")
    assert "Understaffing alert" in ws.messages("escalations")[0]["content"]
    assert json.loads((ws.projects_dir / "solo" / "members.json").read_text(encoding="utf-8")) == ["Morgan"]


@pytest.mark.parametrize("kickoff", ["JSONなしの返答", RuntimeError("API down")])
def test_kickoff_malformed_or_failed_plan_writes_nothing(ws, kickoff):
    """IT-PY-025: malformed plan output or a failing PM call aborts kickoff without writing team files."""
    setup_project(ws, cid="k", members=(), brief=False)
    projects.run_project_kickoff(FakeAnthropic(Router(kickoff=kickoff)), "k", "概要")
    assert not (ws.projects_dir / "k" / "brief.md").exists() and ws.messages("k") == []


def test_kickoff_channels_json_update_failure_is_reported(ws, capsys):
    """IT-PY-026: missing channels.json during kickoff is reported, team files are still written."""
    plan = json.dumps({"project_pm": "Morgan", "members": [{"agent": "Alex", "role": "dev"}]})
    projects.run_project_kickoff(FakeAnthropic(Router(kickoff=plan)), "nochan", "概要")
    assert "Could not update channels.json" in capsys.readouterr().out
    assert (ws.projects_dir / "nochan" / "members.json").exists()


# ── meeting / new / escalate ─────────────────────────────────────────────────

def test_cmd_new_runs_meeting_and_registers_project(ws, monkeypatch):
    """IT-PY-027: `new` → meeting (PM open, participants, PM close) → tasks extracted → project saved."""
    answers = iter(["予約サイト", "NDAを結んだ上で外注"])
    monkeypatch.setattr("builtins.input", lambda *a: next(answers))

    def reply(agent, prompt):
        if agent == "Morgan" and "close the meeting" in prompt:
            return "[Task assignments]\n- [Owner: Alex] Build it | Priority: high\n- [Owner:Logan] Check the contract | Priority:medium"
        return f"{agent}の意見"
    client = ws.use_client(FakeAnthropic(Router(reply=reply)))
    ws.company.cmd_new(None)
    speakers = [agent_of(kw) for k, kw in client.calls]
    assert speakers[0] == "Morgan" and speakers[-1] == "Morgan" and "Logan" in speakers
    proj = storage.StateManager().load()["projects"][0]
    assert proj["id"] == "P001" and [t["owner"] for t in proj["tasks"]] == ["Alex", "Logan"]


def test_cmd_new_cancel_and_meeting_without_tasks(ws, monkeypatch, capsys):
    """IT-PY-028: empty project name cancels; a meeting whose close has no tasks warns and returns []."""
    monkeypatch.setattr("builtins.input", lambda *a: "")
    ws.company.cmd_new(None)
    assert "Cancelled" in capsys.readouterr().out
    ws.company.cmd_meeting(SimpleNamespace(topic=None))  # empty topic → return
    ws.use_client(FakeAnthropic(Router()))
    ws.company.cmd_meeting(SimpleNamespace(topic="週次"))
    assert "Could not extract tasks" in capsys.readouterr().out


@pytest.mark.parametrize("needs,expected_status,expected_speakers", [
    (set(), "resolved", ["Morgan"]),
    ({"Morgan"}, "resolved", ["Morgan", "Robin"]),
    ({"Morgan", "Robin"}, "open", ["Morgan", "Robin"]),
])
def test_cmd_escalate_ladder(ws, needs, expected_status, expected_speakers):
    """IT-PY-029: escalation ladder PM → secretary → CEO; status 'open' only if both need escalation."""
    def reply(agent, prompt):
        return meetings.ESCALATION_NEEDED if agent in needs else "Handled it."
    client = ws.use_client(FakeAnthropic(Router(reply=reply)))
    ws.company.cmd_escalate(SimpleNamespace(problem="納期遅延", from_agent="Alex"))
    assert [agent_of(kw) for k, kw in client.calls] == expected_speakers
    esc = storage.StateManager().load()["escalations"][0]
    assert esc["status"] == expected_status and esc["from"] == "Alex"


def test_cmd_escalate_empty_problem(ws, monkeypatch):
    """IT-PY-030: escalate with no problem text does nothing."""
    monkeypatch.setattr("builtins.input", lambda *a: "")
    ws.company.cmd_escalate(SimpleNamespace(problem=None, from_agent=None))
    assert not ws.state_file.exists()


# ── proactive / pdca ─────────────────────────────────────────────────────────

def _proactive_setup(ws):
    from datetime import datetime
    ws.write_channels([
        {"id": "general", "type": "general", "members": ["all"]},
        {"id": "busy", "type": "project", "members": ["Alex"]},
        {"id": "allp", "type": "project", "members": ["all"]},
        {"id": "empty", "type": "project", "members": []},
        {"id": "ghosts", "type": "project", "members": ["Ghost"]},
        {"id": "work", "type": "project", "members": ["Alex"]},
        {"id": "idle", "type": "project", "members": ["Sam"]},
    ])
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    (ws.channels_dir / "busy").mkdir()
    (ws.channels_dir / "busy" / "messages.json").write_text(json.dumps([{"createdAt": now}]), encoding="utf-8")
    d = ws.projects_dir / "work"
    d.mkdir(parents=True)
    (d / "tasks.md").write_text("- [ ] 画面設計 @Alex\n", encoding="utf-8")


def test_cmd_proactive_task_and_spontaneous_posts(ws, monkeypatch):
    """IT-PY-031: proactive skips busy/all/empty channels, executes a pending task (checked off) and posts a spontaneous update."""
    _proactive_setup(ws)
    monkeypatch.setattr(autonomy.random, "choice", lambda seq: seq[0])
    ws.use_client(FakeAnthropic(Router(reply=lambda a, p: f"{a}の進捗報告です。画面設計の案を3つ用意しました。@CEO 確認ください")))
    ws.company.cmd_proactive(None)
    assert len(ws.messages("busy")) == 1  # only the seeded CEO message: channel was active < 30 min ago
    assert ws.messages("allp") == [] and ws.messages("empty") == [] and ws.messages("ghosts") == []
    assert ws.messages("work")[0]["author"] == "Alex" and ws.messages("idle")[0]["author"] == "Sam"
    assert "- [x] 画面設計 @Alex" in (ws.projects_dir / "work" / "tasks.md").read_text(encoding="utf-8")
    log = autonomy.load_proactive_log()
    assert set(log) == {"Alex::work", "Sam::idle"}
    assert "| proactive | 2 |" in (ws.board_dir / "HEARTBEAT.md").read_text(encoding="utf-8")
    # second run inside the 6h window posts nothing new
    ws.company.cmd_proactive(None)
    assert len(ws.messages("work")) == 1


def test_cmd_proactive_short_replies_and_no_channels(ws, monkeypatch):
    """IT-PY-032: too-short model replies are not posted; missing channels.json returns immediately."""
    ws.use_client(FakeAnthropic(Router(reply=lambda a, p: "短い")))
    ws.company.cmd_proactive(None)  # no channels.json
    _proactive_setup(ws)
    monkeypatch.setattr(autonomy.random, "choice", lambda seq: seq[0])
    ws.company.cmd_proactive(None)
    assert ws.messages("work") == [] and ws.messages("idle") == []


def test_cmd_pdca_reviews_and_weekly_report(ws):
    """IT-PY-033: PDCA posts a PM review per eligible project, chains blockers via @mention, posts a weekly summary to #general."""
    from datetime import datetime
    ws.write_channels([
        {"id": "general", "type": "general", "members": ["all"]},
        {"id": "a", "type": "project", "members": ["Morgan", "Alex"]},
        {"id": "recent", "type": "project", "members": ["Morgan"]},
        {"id": "nomem", "type": "project", "members": []},
        {"id": "nodir", "type": "project", "members": ["Morgan"]},
        {"id": "short", "type": "project", "members": ["Taylor"]},
    ])
    for cid in ("a", "recent", "short"):
        (ws.projects_dir / cid).mkdir(parents=True)
    (ws.projects_dir / "a" / "brief.md").write_text("brief", encoding="utf-8")
    (ws.projects_dir / "a" / "tasks.md").write_text("- [ ] x @Alex", encoding="utf-8")
    autonomy.save_pdca_log({"recent": datetime.now().isoformat()})

    def reply(agent, prompt):
        if "short" in prompt:
            return "短い"
        return "**📊 PDCA自走レビュー**\nCheck: ブロッカーあり。@Alex API仕様を確認してください。" + "詳細" * 20
    ws.use_client(FakeAnthropic(Router(reply=reply)))
    ws.company.cmd_pdca(None)
    assert ws.messages("a")[0]["author"] == "Morgan"
    assert ws.messages("short") == [] and ws.messages("recent") == []
    assert "#a" in ws.messages("general")[0]["content"]
    assert any("【直接担当: Alex】" in f.read_text(encoding="utf-8") for f in ws.root_inbox.glob("*.txt"))
    assert "a" in autonomy.load_pdca_log()


def test_cmd_pdca_without_channels(ws, capsys):
    """IT-PY-034: PDCA without channels.json prints a message and returns."""
    ws.use_client(FakeAnthropic())
    ws.company.cmd_pdca(None)
    assert "channels.json not found" in capsys.readouterr().out
