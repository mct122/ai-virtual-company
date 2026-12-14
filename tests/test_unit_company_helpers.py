"""Unit tests: pure / near-pure helpers in company/agents/company.py.

All file I/O goes to tmp_path through the `ws` fixture (tests/conftest.py).
The LLM is tests/fakes.FakeAnthropic: no API key, no network.
"""
import json
import os
from datetime import datetime, timedelta, timezone

import pytest

from fakes import FakeAnthropic


# ── state / ids ───────────────────────────────────────────────────────────────

def test_state_manager_init_load_and_corrupt(ws):
    """UT-PY-001: StateManager creates an empty state file and survives a corrupt one."""
    sm = ws.company.StateManager()
    assert ws.state_file.exists()
    assert sm.load() == {"projects": [], "escalations": []}
    ws.state_file.write_text("{not json", encoding="utf-8")
    assert sm.load() == {"projects": [], "escalations": []}


def test_generate_project_id_uses_max_not_len(ws):
    """UT-PY-002: project ids continue from the highest existing id (no reuse after deletion)."""
    sm = ws.company.StateManager()
    assert sm.generate_project_id() == "P001"
    sm.save({"projects": [{"id": "P001"}, {"id": "P007"}, {"id": "X9"}, {"id": "Pabc"}], "escalations": []})
    assert sm.generate_project_id() == "P008"


def test_task_id_add_project_and_escalation(ws):
    """UT-PY-003: task id format, add_project and add_escalation persist to disk."""
    sm = ws.company.StateManager()
    assert sm.generate_task_id("P002", 0) == "P002-T01"
    assert sm.generate_task_id("P002", 10) == "P002-T11"
    sm.add_project({"id": "P001", "name": "a"})
    sm.save({"projects": sm.load()["projects"]})  # no escalations key
    sm.add_escalation({"problem": "x"})
    s = json.loads(ws.state_file.read_text(encoding="utf-8"))
    assert s["projects"][0]["name"] == "a" and s["escalations"] == [{"problem": "x"}]


def test_atomic_write_creates_and_cleans_up_on_error(ws, monkeypatch):
    """UT-PY-004: _atomic_write writes via temp file and removes the temp file when the write fails."""
    target = ws.root / "deep" / "f.json"
    ws.company._atomic_write(target, "hello")
    assert target.read_text(encoding="utf-8") == "hello"

    class Boom(Exception):
        pass

    def bad_replace(self, other):
        raise Boom()
    monkeypatch.setattr(ws.company.Path, "replace", bad_replace)
    with pytest.raises(Boom):
        ws.company._atomic_write(target, "new")
    assert target.read_text(encoding="utf-8") == "hello"
    assert not list(target.parent.glob("*.tmp"))


def test_load_api_key_env_and_file(company_mod, tmp_path, monkeypatch):
    """UT-PY-005: load_api_key prefers the env var, then API-Key.txt, else exits (fake values only)."""
    fake_mod_file = tmp_path / "company" / "agents" / "company.py"
    monkeypatch.setattr(company_mod, "__file__", str(fake_mod_file))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "env-fake")
    assert company_mod.load_api_key() == "env-fake"
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    with pytest.raises(SystemExit):
        company_mod.load_api_key()
    (tmp_path / "API-Key.txt").write_text("file-fake\n", encoding="utf-8")
    assert company_mod.load_api_key() == "file-fake"


# ── routing / parsing ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("topic,extra", [
    ("新しいLP制作", set()),
    ("外注の契約を確認", {"Logan"}),
    ("広告予算の見直し", {"Parker"}),
    ("NDAとコストの件", {"Logan", "Parker"}),
])
def test_select_participants(company_mod, topic, extra):
    """UT-PY-006: meeting participants = core five + Logan for legal + Parker for budget keywords."""
    got = company_mod.select_participants(topic)
    assert got[:5] == company_mod.CORE_PARTICIPANTS
    assert set(got[5:]) == extra


def test_extract_tasks_parses_owner_desc_priority(ws):
    """UT-PY-007: TASK_RE extracts [担当:X] desc | 優先度:高/中/低 lines (full-width separators too)."""
    sm = ws.company.StateManager()
    text = ("【タスク割り当て】\n- [担当:Alex] API実装 | 優先度:高\n"
            "- [担当： Riley ] 競合調査 ｜ 優先度：低\n- 雑談行\n")
    tasks = ws.company.extract_tasks(text, "P001", sm)
    assert [(t["id"], t["owner"], t["description"], t["priority"]) for t in tasks] == [
        ("P001-T01", "Alex", "API実装", "high"), ("P001-T02", "Riley", "競合調査", "low")]
    assert all(t["status"] == "pending" for t in tasks)
    assert ws.company.extract_tasks("no tasks here", "P001", sm) == []


def test_build_pm_assign_prompt_contains_task_candidates_and_json_contract(company_mod):
    """UT-PY-008: PM routing prompt includes the task, the candidate list and the JSON reply format."""
    p = company_mod._build_pm_assign_prompt("LPを作って", "- Alex（開発）", "候補")
    assert "LPを作って" in p and "【候補】\n- Alex（開発）" in p
    assert '"agent"' in p and "Kai（インフラ）" in p


def test_check_deps(ws):
    """UT-PY-009: _check_deps passes with no deps, blocks until every dependency is done."""
    c = ws.company
    assert c._check_deps("t.txt", "no deps")
    body = "【依存タスク: a.txt】\n【依存タスク: b.txt】\nwork"
    assert not c._check_deps("t.txt", body)
    c._stack_register("a.txt", "Alex", None)
    c._stack_complete("a.txt", success=True)
    assert not c._check_deps("t.txt", body)       # b still missing
    c._stack_register("b.txt", "Alex", "ch", status="done")
    assert c._check_deps("t.txt", body)


def test_task_stack_register_complete_and_corrupt(ws):
    """UT-PY-010: task stack records running/done/failed with timestamps; corrupt file → empty stack."""
    c = ws.company
    assert c._load_task_stack() == {"tasks": {}}
    c._stack_register("x.txt", "Sam", "general")
    e = c._load_task_stack()["tasks"]["x.txt"]
    assert e["status"] == "running" and "started_at" in e and e["channel"] == "general"
    c._stack_complete("x.txt", success=False)
    assert c._load_task_stack()["tasks"]["x.txt"]["status"] == "failed"
    c._stack_complete("missing.txt")  # no-op
    ws.task_stack_file.write_text("garbage", encoding="utf-8")
    assert c._load_task_stack() == {"tasks": {}}


def test_mark_processed_moves_with_timestamp(ws):
    """UT-PY-011: _mark_processed moves the file into processed/ with a timestamp prefix."""
    f = ws.write_inbox("task_a.txt", "hi")
    dst = ws.company._mark_processed(f)
    assert not f.exists() and dst.exists() and dst.parent == ws.processed_dir
    assert dst.name.endswith("_task_a.txt")


# ── channels / members ────────────────────────────────────────────────────────

def test_is_project_channel(ws):
    """UT-PY-012: _is_project_channel is True only for type=project; missing file → False."""
    assert ws.company._is_project_channel("p") is False
    ws.write_channels([{"id": "p", "type": "project"}, {"id": "g", "type": "general"}])
    assert ws.company._is_project_channel("p") is True
    assert ws.company._is_project_channel("g") is False
    assert ws.company._is_project_channel("zzz") is False


def test_agent_workload_counts_members(ws):
    """UT-PY-013: _get_agent_workload counts project memberships per agent, ignoring unknown names."""
    for name, members in {"a": ["Alex", "Sam"], "b": ["Alex", "Ghost"]}.items():
        d = ws.projects_dir / name
        d.mkdir(parents=True)
        (d / "members.json").write_text(json.dumps(members), encoding="utf-8")
    load = ws.company._get_agent_workload()
    assert load["Alex"] == 2 and load["Sam"] == 1 and "Ghost" not in load
    (ws.projects_dir / "c").mkdir()
    (ws.projects_dir / "c" / "members.json").write_text("bad", encoding="utf-8")
    assert isinstance(ws.company._get_agent_workload(), dict)


# ── chat / channel / dm writers ───────────────────────────────────────────────

def test_write_channel_reply_appends_and_updates_last_message(ws):
    """UT-PY-014: channel reply appends a message, truncates to 3000 chars, syncs lastMessageAt, logs exchange."""
    ws.write_channels([{"id": "general", "members": ["all"]}])
    ws.company._write_channel_reply("general", "Sam", "マーケ", "📣", "x" * 4000)
    ws.company._write_channel_reply("general", "Alex", "開発", "💻", "second")
    msgs = ws.messages("general")
    assert [m["author"] for m in msgs] == ["Sam", "Alex"]
    assert len(msgs[0]["content"]) == 3000 and msgs[1]["createdAt"].endswith("Z")
    chs = json.loads((ws.channels_dir / "channels.json").read_text(encoding="utf-8"))
    assert chs[0]["lastMessageAt"] == msgs[1]["createdAt"]
    log = (ws.agent_log_dir / "Sam.jsonl").read_text(encoding="utf-8").strip().splitlines()
    assert json.loads(log[0])["source"] == "general"


def test_write_channel_reply_recovers_from_corrupt_files(ws):
    """UT-PY-015: corrupt messages.json is replaced; missing channels.json is tolerated."""
    d = ws.channels_dir / "c1"
    d.mkdir(parents=True)
    (d / "messages.json").write_text("{bad", encoding="utf-8")
    ws.company._write_channel_reply("c1", "Sam", "マーケ", "📣", "hi")
    assert [m["content"] for m in ws.messages("c1")] == ["hi"]


def test_write_chat_and_dm_reply(ws):
    """UT-PY-016: project chat and DM writers append agent messages (corrupt history is reset)."""
    c = ws.company
    c._write_chat_reply("proj", "Alex", "開発", "done")
    chat = ws.projects_dir / "proj" / "chat.json"
    chat.write_text("bad", encoding="utf-8")
    c._write_chat_reply("proj", "Alex", "開発", "again")
    assert [m["content"] for m in json.loads(chat.read_text(encoding="utf-8"))] == ["again"]
    c._write_dm_reply("Robin", "秘書", "hello")
    c._write_dm_reply("Robin", "謎部署", "again")
    dm = json.loads((ws.dm_dir / "Robin.json").read_text(encoding="utf-8"))
    assert [m["emoji"] for m in dm] == ["📅", "🤖"]
    (ws.dm_dir / "Robin.json").write_text("bad", encoding="utf-8")
    c._write_dm_reply("Robin", "秘書", "reset")
    assert len(json.loads((ws.dm_dir / "Robin.json").read_text(encoding="utf-8"))) == 1


def test_get_recent_messages_channel_and_dm(ws):
    """UT-PY-017: history formatter labels CEO/author/agent, keeps last n, tolerates missing/corrupt files."""
    c = ws.company
    assert c._get_recent_messages("none", "channel") == ""
    d = ws.channels_dir / "g"
    d.mkdir(parents=True)
    msgs = [{"role": "ceo", "content": "q"}, {"role": "agent", "author": "Sam", "content": "a"},
            {"role": "agent", "content": "anon"}]
    (d / "messages.json").write_text(json.dumps(msgs), encoding="utf-8")
    assert c._get_recent_messages("g", "channel") == "CEO: q\nSam: a\nエージェント: anon"
    assert c._get_recent_messages("g", "channel", n=1) == "エージェント: anon"
    ws.dm_dir.mkdir(parents=True)
    (ws.dm_dir / "Robin.json").write_text(json.dumps([{"role": "agent", "agent": "Robin", "content": "x"}]),
                                          encoding="utf-8")
    assert c._get_recent_messages("Robin", "dm") == "Robin: x"
    (d / "messages.json").write_text("bad", encoding="utf-8")
    assert c._get_recent_messages("g", "channel") == ""


def test_cross_channel_context_filters_current_and_deleted(ws):
    """UT-PY-018: cross-channel memory excludes the current source and deleted channels, labels DMs."""
    c = ws.company
    assert c._get_cross_channel_context("Sam", "g") == ""
    c._log_agent_exchange("Sam", "g", "ceo", "current")
    c._log_agent_exchange("Sam", "old", "ceo", "deleted ch")
    c._log_agent_exchange("Sam", "dm:Sam", "ceo", "dm text")
    c._log_agent_exchange("Sam", "proj", "agent", "proj text")
    with open(ws.agent_log_dir / "Sam.jsonl", "a", encoding="utf-8") as f:
        f.write("not json\n")
    ws.channels_dir.mkdir(parents=True)
    (ws.channels_dir / "_deleted.json").write_text('["old"]', encoding="utf-8")
    out = c._get_cross_channel_context("Sam", "g")
    assert "[DM] CEO: dm text" in out and "[#proj] Sam: proj text" in out
    assert "current" not in out and "deleted ch" not in out
    assert c._get_cross_channel_context("Sam", "g", n=1).count("\n") == 1
    (ws.channels_dir / "_deleted.json").write_text("bad", encoding="utf-8")
    assert "deleted ch" in c._get_cross_channel_context("Sam", "g")
    # only-current entries → empty
    c._log_agent_exchange("Kai", "g", "ceo", "x")
    assert c._get_cross_channel_context("Kai", "g") == ""


def test_log_agent_exchange_truncates(ws):
    """UT-PY-019: the cross-channel log keeps at most 600 chars of content."""
    ws.company._log_agent_exchange("Alex", "dm:Alex", "agent", "y" * 1000)
    e = json.loads((ws.agent_log_dir / "Alex.jsonl").read_text(encoding="utf-8"))
    assert len(e["content"]) == 600 and e["role"] == "agent"


# ── mentions ──────────────────────────────────────────────────────────────────

def test_mentions_partial_name_and_unknown(ws):
    """UT-PY-020: @mentions resolve by partial name; unknown names create no task."""
    ws.write_channels([{"id": "p", "members": ["Morgan", "Alex", "Riley"]}])
    ws.company._handle_agent_mentions("p", "@Rile 調べて @Nobody", "Morgan")
    files = list(ws.root_inbox.glob("*.txt"))
    assert len(files) == 1
    body = files[0].read_text(encoding="utf-8")
    assert "【直接担当: Riley】" in body and "【返信深度: 1】" in body and files[0].name.startswith("task_ch_p_")


# ── project context / workspace ──────────────────────────────────────────────

def test_project_context_reads_docs_with_limits(ws):
    """UT-PY-021: project context concatenates known docs, truncated per file, skipping empty ones."""
    d = ws.projects_dir / "p"
    d.mkdir(parents=True)
    (d / "brief.md").write_text("B" * 2000, encoding="utf-8")
    (d / "tasks.md").write_text("   ", encoding="utf-8")
    (d / "notes.md").write_text("note", encoding="utf-8")
    ctx = ws.company._get_project_context("p")
    assert ctx.startswith("--- brief.md ---\n" + "B" * 1500 + "\n\n--- notes.md ---")
    assert "tasks.md" not in ctx
    assert ws.company._get_project_context("missing") == ""


def test_workspace_path_and_file_listing(ws):
    """UT-PY-022: a registered external workspace lists text files only (no hidden/binary), max 50."""
    ext = ws.root / "ext"
    (ext / "src").mkdir(parents=True)
    (ext / "src" / "app.py").write_text("x", encoding="utf-8")
    (ext / "img.png").write_bytes(b"\x89")
    (ext / ".git").mkdir()
    (ext / ".git" / "config.txt").write_text("x", encoding="utf-8")
    ws.workspace_file.write_text(json.dumps({"p": str(ext), "gone": str(ws.root / "nope")}), encoding="utf-8")
    assert ws.company._get_workspace_path("gone") is None
    assert ws.company._get_workspace_path("unset") is None
    ctx = ws.company._get_project_context("p")
    assert "外部ワークスペース" in ctx and os.path.join("src", "app.py") in ctx
    assert "img.png" not in ctx and "config.txt" not in ctx
    ws.workspace_file.write_text("bad", encoding="utf-8")
    assert ws.company._load_workspace() == {}


def test_workspace_listing_failure_is_reported(ws, monkeypatch):
    """UT-PY-023: errors while listing the external workspace are reported, not raised."""
    ext = ws.root / "ext"
    ext.mkdir()
    ws.workspace_file.write_text(json.dumps({"p": str(ext)}), encoding="utf-8")

    def boom(self, pattern):
        raise OSError("denied")
    monkeypatch.setattr(ws.company.Path, "rglob", boom)
    assert "ファイル一覧取得失敗" in ws.company._get_project_context("p")


# ── attachments ───────────────────────────────────────────────────────────────

def test_load_attachments_kinds_and_traversal(ws):
    """UT-PY-024: attachments → text inlined, images base64'd, oversized/missing noted, traversal denied."""
    up = ws.ui_public / "uploads"
    up.mkdir(parents=True)
    (up / "a.txt").write_text("hello text", encoding="utf-8")
    (up / "p.png").write_bytes(b"PNGDATA")
    (up / "big.png").write_bytes(b"0" * (5 * 1024 * 1024 + 1))
    atts = [
        {"name": "a.txt", "type": "text/plain", "url": "/uploads/a.txt"},
        {"name": "missing.md", "type": "", "url": "/uploads/missing.md"},
        {"name": "p.png", "type": "image/png", "url": "/uploads/p.png"},
        {"name": "big.png", "type": "image/png", "url": "/uploads/big.png"},
        {"name": "gone.png", "type": "image/png", "url": "/uploads/gone.png"},
        {"name": "doc.pdf", "type": "application/pdf", "url": "/uploads/doc.pdf"},
        {"name": "evil.txt", "type": "text/plain", "url": "/../../secret.txt"},
    ]
    text, images = ws.company._load_attachments(atts)
    assert "[テキストファイル: a.txt]\n```\nhello text\n```" in text
    assert "missing.md — ファイル未取得" in text
    assert "サイズ超過" in text and "gone.png — ファイル未取得" in text
    assert "[添付ファイル: doc.pdf (application/pdf)]" in text
    assert "evil.txt — アクセス拒否" in text
    assert len(images) == 1 and images[0]["name"] == "p.png" and images[0]["media_type"] == "image/png"


# ── call_agent ────────────────────────────────────────────────────────────────

def test_call_agent_streams_and_builds_multimodal(ws):
    """UT-PY-025: call_agent concatenates the stream, adds image blocks first, and swallows API errors."""
    client = FakeAnthropic(lambda k, kw: "streamed reply")
    out = ws.company.call_agent(client, "Sam", "hi", images=[{"media_type": "image/png", "data": "AAA"}])
    assert out == "streamed reply"
    kw = client.calls[0][1]
    content = kw["messages"][0]["content"]
    assert content[0]["type"] == "image" and content[-1] == {"type": "text", "text": "hi"}
    assert "Sam" in kw["system"] and kw["model"] == ws.company.MODEL
    err = FakeAnthropic(lambda k, kw: RuntimeError("overloaded"))
    assert ws.company.call_agent(err, "Sam", "hi") == ""


# ── LLM-assisted detectors (mocked JSON replies) ─────────────────────────────

def _channel_with_last_agent(ws, author="Sam"):
    d = ws.channels_dir / "g"
    d.mkdir(parents=True, exist_ok=True)
    msgs = [{"role": "agent", "author": author, "content": "前の返答"}, {"role": "ceo", "content": "q"}]
    (d / "messages.json").write_text(json.dumps(msgs, ensure_ascii=False), encoding="utf-8")


def test_detect_feedback_saves_lesson(ws):
    """UT-PY-026: CEO correction detected by the model → lesson saved to the last agent's feedback file."""
    _channel_with_last_agent(ws)
    client = FakeAnthropic(lambda k, kw: 'はい {"is_feedback": true, "lesson": "結論から話す"} 以上')
    ws.company._detect_and_save_feedback(client, "もっと短く", "g")
    assert "結論から話す" in (ws.context.FEEDBACK_DIR / "Sam.md").read_text(encoding="utf-8")


@pytest.mark.parametrize("reply", ["なし", '{"is_feedback": false}', "{broken json", RuntimeError("x"), None])
def test_detect_feedback_ignores_non_feedback_and_bad_output(ws, reply):
    """UT-PY-027: non-feedback, malformed JSON, empty content or API errors save nothing and don't raise."""
    _channel_with_last_agent(ws)
    ws.company._detect_and_save_feedback(FakeAnthropic(lambda k, kw: reply), "msg", "g")
    assert not (ws.context.FEEDBACK_DIR / "Sam.md").exists()


def test_detect_feedback_guard_clauses(ws):
    """UT-PY-028: no channel / blank msg / no messages / no agent msg / unknown agent → no model call."""
    client = FakeAnthropic()
    c = ws.company
    c._detect_and_save_feedback(client, "x", None)
    c._detect_and_save_feedback(client, "  ", "g")
    c._detect_and_save_feedback(client, "x", "g")          # no messages.json
    d = ws.channels_dir / "g"
    d.mkdir(parents=True)
    (d / "messages.json").write_text("bad", encoding="utf-8")
    c._detect_and_save_feedback(client, "x", "g")
    (d / "messages.json").write_text(json.dumps([{"role": "ceo", "content": "q"}]), encoding="utf-8")
    c._detect_and_save_feedback(client, "x", "g")
    _channel_with_last_agent(ws, author="Ghost")
    c._detect_and_save_feedback(client, "x", "g")
    assert client.calls == []


def test_detect_ceo_memory(ws):
    """UT-PY-029: CEO-wide preference detected → appended to ceo_preferences.md; 'なし'/blank/errors ignored."""
    c = ws.company
    c._detect_and_save_ceo_memory(FakeAnthropic(lambda k, kw: '{"has_lesson": true, "lesson": "返答は短く"}'), "短く")
    assert "返答は短く" in ws.context.load_ceo_memory()
    client = FakeAnthropic(lambda k, kw: "なし")
    c._detect_and_save_ceo_memory(client, "   ")
    assert client.calls == []
    c._detect_and_save_ceo_memory(client, "今回だけ")
    c._detect_and_save_ceo_memory(FakeAnthropic(lambda k, kw: ValueError("x")), "a")
    assert ws.context.load_ceo_memory().count("##") == 1


def test_save_project_notes(ws):
    """UT-PY-030: extracted project notes are appended to notes.md; 'なし'/short/errors/missing project skipped."""
    c = ws.company
    c._save_project_notes(FakeAnthropic(), "missing", "msg", "Sam")  # no project dir → no-op
    d = ws.projects_dir / "p"
    d.mkdir(parents=True)
    c._save_project_notes(FakeAnthropic(lambda k, kw: "- 締切は金曜"), "p", "金曜まで", "Sam")
    c._save_project_notes(FakeAnthropic(lambda k, kw: "- 予算は50万円"), "p", "予算", "Sam")
    c._save_project_notes(FakeAnthropic(lambda k, kw: "なし"), "p", "x", "Sam")
    c._save_project_notes(FakeAnthropic(lambda k, kw: "abc"), "p", "x", "Sam")
    c._save_project_notes(FakeAnthropic(lambda k, kw: None), "p", "x", "Sam")
    c._save_project_notes(FakeAnthropic(lambda k, kw: RuntimeError("x")), "p", "x", "Sam")
    notes = (d / "notes.md").read_text(encoding="utf-8")
    assert notes.startswith("## ") and "締切は金曜" in notes and "予算は50万円" in notes
    assert notes.count("(CEO指示)") == 2


@pytest.mark.parametrize("reply,expected", [("task", "task"), ("TASK.", "task"), ("chat", "chat"),
                                            ("unsure", "chat"), (None, "chat"), (RuntimeError("x"), "chat")])
def test_classify_task(company_mod, reply, expected):
    """UT-PY-031: message classifier maps model output to task/chat and falls back to chat on anything odd."""
    assert company_mod._classify_task(FakeAnthropic(lambda k, kw: reply), "LP作って", "ctx") == expected


def test_auto_learn_from_task(ws):
    """UT-PY-032: post-task lesson extraction saves feedback; skips trivial output and bad replies."""
    c = ws.company
    client = FakeAnthropic(lambda k, kw: '{"has_lesson": true, "lesson": "先にテストを書く"}')
    c._auto_learn_from_task(client, "Alex", "API", "short", [])
    assert client.calls == []
    c._auto_learn_from_task(client, "Alex", "API", "z" * 200, ["a.py"])
    assert "先にテストを書く" in ws.context.load_agent_feedback("Alex")
    for reply in ("no json", '{"has_lesson": false}', RuntimeError("x")):
        c._auto_learn_from_task(FakeAnthropic(lambda k, kw, r=reply: r), "Drew", "t", "z" * 200, [])
    assert ws.context.load_agent_feedback("Drew") == ""


def test_trigger_reflection(ws):
    """UT-PY-033: reflection reads recent done tasks, saves model insights; bad/empty output ignored."""
    c = ws.company
    c._save_task_stack({"tasks": {
        "a": {"agent": "Alex", "status": "done", "channel": "p", "completed_at": "2026-12-01 10:00:00"},
        "b": {"agent": "Sam", "status": "done"}}})
    client = FakeAnthropic(lambda k, kw: '{"insights": ["小さく出す", "早めに相談"]}')
    c._trigger_reflection(client, "Alex")
    assert "p / 2026-12-01" in client.prompts()[0]
    assert "1. 小さく出す" in ws.context.load_reflection("Alex")
    c._trigger_reflection(FakeAnthropic(lambda k, kw: '{"insights": []}'), "Sam")
    c._trigger_reflection(FakeAnthropic(lambda k, kw: "none"), "Sam")
    c._trigger_reflection(FakeAnthropic(lambda k, kw: RuntimeError("x")), "Sam")
    assert ws.context.load_reflection("Sam") == ""
    ws.task_stack_file.write_text("bad", encoding="utf-8")
    c._trigger_reflection(FakeAnthropic(lambda k, kw: "none"), "Alex")  # corrupt stack tolerated


# ── heartbeat ─────────────────────────────────────────────────────────────────

def test_update_heartbeat_keeps_last_30_rows(ws):
    """UT-PY-034: HEARTBEAT.md is rewritten with the latest run and at most 30+1 history rows."""
    c = ws.company
    for i in range(35):
        c._update_heartbeat(i, source="dispatch")
    body = (ws.board_dir / "HEARTBEAT.md").read_text(encoding="utf-8")
    rows = [l for l in body.splitlines() if l.startswith("| 20")]
    assert len(rows) == 31 and rows[-1].endswith("| dispatch | 34件 |")
    assert "**処理件数（今回）**: 34件" in body


# ── deadlock / info shortage / escalation ────────────────────────────────────

def test_check_deadlock_escalates_on_third_retry(ws):
    """UT-PY-035: the 3rd Maker/Checker retry writes an urgent escalation and resets the counter."""
    c = ws.company
    c._retry_counter.clear()
    assert c._check_deadlock("T1", "Alex", None) is False
    assert c._check_deadlock("T1", "Alex", None) is False
    assert c._check_deadlock("T1", "Alex", "proj") is True
    files = list((ws.root / "escalations" / "urgent").glob("urgent_*_Alex_deadlock.txt"))
    assert len(files) == 1 and "プロジェクト: proj" in files[0].read_text(encoding="utf-8")
    assert "T1" not in c._retry_counter


def test_detect_info_shortage(ws):
    """UT-PY-036: info-shortage phrases (JA or EN, any case) create a CEO question list; others don't."""
    c = ws.company
    assert c._detect_info_shortage("Alex", "", "t", None) is False
    assert c._detect_info_shortage("Alex", "順調です", "t", None) is False
    assert c._detect_info_shortage("Alex", "Clarification Needed on auth", "t1", "proj") is True
    files = list((ws.root / "escalations" / "normal").glob("question_list_*_Alex.md"))
    body = files[0].read_text(encoding="utf-8")
    assert "**プロジェクト:** proj" in body and "`t1`" in body


@pytest.mark.parametrize("text,level", [("本番停止しています", "urgent"), ("CEO確認お願いします", "normal"),
                                        ("緊急でエスカレ", "urgent"), ("問題ありません", None), ("", None)])
def test_detect_escalation_in_reply(ws, text, level):
    """UT-PY-037: urgent keywords win over normal ones; plain replies create no escalation file."""
    ws.company._detect_escalation_in_reply("Kai", text)
    urgent = list(ws.esc_urgent_dir.glob("*.txt")) if ws.esc_urgent_dir.exists() else []
    normal = list(ws.esc_normal_dir.glob("*.txt")) if ws.esc_normal_dir.exists() else []
    assert (len(urgent), len(normal)) == {"urgent": (1, 0), "normal": (0, 1), None: (0, 0)}[level]


def test_parse_escalation_file(ws):
    """UT-PY-038: escalation files parse into title/from/date/urgency; unreadable → {}."""
    ws.company._write_escalation("urgent", "Kai", "DB down", "details")
    f = next(ws.esc_urgent_dir.glob("*.txt"))
    item = ws.company._parse_escalation_file(f)
    assert item["title"] == "DB down" and item["from"] == "Kai" and item["urgent"] and item["icon"] == "🔴"
    plain = ws.esc_urgent_dir / "plain.txt"
    plain.write_text("no headers", encoding="utf-8")
    assert ws.company._parse_escalation_file(plain)["title"] == "plain"
    assert ws.company._parse_escalation_file(ws.root / "missing.txt") == {}


def test_auto_delegate_if_out_of_scope(ws):
    """UT-PY-048: '専門外' replies are re-routed via a PM decision; bad decisions don't delegate."""
    c = ws.company
    assert c._auto_delegate_if_out_of_scope(FakeAnthropic(), "Sam", "", "t", None, None) is False
    assert c._auto_delegate_if_out_of_scope(FakeAnthropic(), "Sam", "対応します", "t", None, None) is False
    client = FakeAnthropic(lambda k, kw: '{"agent": "Kai", "reason": "インフラ"}')
    assert c._auto_delegate_if_out_of_scope(client, "Sam", "それは専門外です", "サーバー移行", "g", "Sam") is True
    f = next(ws.root_inbox.glob("task_delegate_*_Kai.txt"))
    body = f.read_text(encoding="utf-8")
    assert "【チャンネル: g】" in body and "【DM: Sam】" in body and "【転送元: Sam】" in body
    for reply in ("no json", '{"agent": "Ghost"}', RuntimeError("x"), None):
        assert c._auto_delegate_if_out_of_scope(FakeAnthropic(lambda k, kw, r=reply: r),
                                                "Sam", "担当外です", "t", None, None) is False


def test_notified_roundtrip(ws):
    """UT-PY-039: notified-escalation set persists sorted; corrupt file → empty set."""
    c = ws.company
    assert c._load_notified() == set()
    c._save_notified({"b", "a"})
    assert c._load_notified() == {"a", "b"}
    ws.esc_notified_file.write_text("bad", encoding="utf-8")
    assert c._load_notified() == set()


def test_send_windows_notification_sanitises_powershell(company_mod, monkeypatch):
    """UT-PY-040: toast notification strips quotes/$/backticks (PowerShell injection) and survives Popen errors."""
    import subprocess
    seen = []
    monkeypatch.setattr(subprocess, "Popen", lambda args, **kw: seen.append(args))
    company_mod._send_windows_notification("t'i\"t$le", "m`s$g'\nx", urgent=True)
    script = seen[0][-1]
    assert "ShowBalloonTip(8000, 'title', 'msg x'" in script and "::Warning" in script

    def boom(*a, **k):
        raise OSError("no powershell")
    monkeypatch.setattr(subprocess, "Popen", boom)
    company_mod._send_windows_notification("t", "m")  # must not raise


def test_update_status_board(ws):
    """UT-PY-041: status.md escalation section is regenerated (rows or placeholder); missing file → no-op."""
    c = ws.company
    c._update_status_board([], [])  # no file: nothing happens
    ws.board_dir.mkdir(parents=True)
    ws.status_board_file.write_text(
        "# Board\n\n## 🚨 エスカレ中（CEO確認要）\n\nold\n\n---\n## Next\n", encoding="utf-8")
    item = {"title": "DB", "from": "Kai", "icon": "🔴", "date": "2026-12-01"}
    c._update_status_board([item], [])
    body = ws.status_board_file.read_text(encoding="utf-8")
    assert "| DB | Kai | 🔴 | 2026-12-01 |" in body and "old" not in body and "## Next" in body
    c._update_status_board([], [])
    assert "| — | — | — | — |" in ws.status_board_file.read_text(encoding="utf-8")


def test_process_escalations_notifies_once(ws):
    """UT-PY-042: new urgent/normal escalations notify once, skip README/.en siblings, update the board."""
    c = ws.company
    c._process_escalations(None)  # no dirs → nothing
    c._write_escalation("urgent", "Kai", "DB down", "x")
    c._write_escalation("normal", "Sam", "承認が必要", "y")
    (ws.esc_normal_dir / "README.md").write_text("doc", encoding="utf-8")
    (ws.esc_normal_dir / "esc_1.en.md").write_text("【件名】EN copy", encoding="utf-8")
    (ws.esc_normal_dir / "image.png").write_bytes(b"x")
    ws.board_dir.mkdir(parents=True)
    ws.status_board_file.write_text("## 🚨 エスカレ中（CEO確認要）\nold\n", encoding="utf-8")
    c._process_escalations(None)
    assert [n[2] for n in ws.notifications] == [True, False]
    assert "EN copy" not in ws.notifications[1][1]
    assert "| DB down | Kai |" in ws.status_board_file.read_text(encoding="utf-8")
    c._process_escalations(None)
    assert len(ws.notifications) == 2   # already notified


# ── proactive helpers ─────────────────────────────────────────────────────────

def test_can_post_proactive(company_mod):
    """UT-PY-043: proactive posting is rate-limited per agent×channel (6h); bad timestamps allow posting."""
    c = company_mod
    now = datetime.now()
    assert c._can_post_proactive({}, "Sam", "p")
    assert not c._can_post_proactive({"Sam::p": (now - timedelta(hours=1)).isoformat()}, "Sam", "p")
    assert c._can_post_proactive({"Sam::p": (now - timedelta(hours=7)).isoformat()}, "Sam", "p")
    assert c._can_post_proactive({"Sam::p": "garbage"}, "Sam", "p")


def test_can_run_pdca(company_mod):
    """UT-PY-044: PDCA runs at most once per 24h per channel; bad timestamps allow running."""
    c = company_mod
    now = datetime.now()
    assert c._can_run_pdca({}, "p")
    assert not c._can_run_pdca({"p": (now - timedelta(hours=2)).isoformat()}, "p")
    assert c._can_run_pdca({"p": (now - timedelta(hours=25)).isoformat()}, "p")
    assert c._can_run_pdca({"p": "nope"}, "p")


def test_channel_last_message_age(ws):
    """UT-PY-045: last-message age in minutes from UTC 'Z' timestamps; missing/empty/bad → 9999."""
    c = ws.company
    assert c._get_channel_last_message_age_minutes("x") == 9999
    d = ws.channels_dir / "x"
    d.mkdir(parents=True)
    (d / "messages.json").write_text("[]", encoding="utf-8")
    assert c._get_channel_last_message_age_minutes("x") == 9999
    ts = (datetime.now(timezone.utc) - timedelta(minutes=45)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    (d / "messages.json").write_text(json.dumps([{"createdAt": ts}]), encoding="utf-8")
    assert 44 < c._get_channel_last_message_age_minutes("x") < 46


def test_pending_tasks_and_mark_done(ws):
    """UT-PY-046: pending tasks.md lines are found per agent and can be checked off."""
    c = ws.company
    d = ws.projects_dir / "p"
    d.mkdir(parents=True)
    (d / "tasks.md").write_text("- [ ] LP設計 (v2) @Alex #high\n- [x] 済 @Alex\n- [ ] 調査 @Riley\n",
                                encoding="utf-8")
    assert c._get_pending_tasks_for_agent("Alex") == [{"channel": "p", "task": "LP設計 (v2)"}]
    c._mark_task_done("p", "LP設計 (v2)", "Alex")
    assert "- [x] LP設計 (v2) @Alex" in (d / "tasks.md").read_text(encoding="utf-8")
    assert c._get_pending_tasks_for_agent("Alex") == []
    c._mark_task_done("missing", "x", "Alex")  # no-op


def test_proactive_and_pdca_logs_roundtrip(ws):
    """UT-PY-047: proactive/PDCA logs round-trip through disk; corrupt → {}."""
    c = ws.company
    assert c._load_proactive_log() == {} and c._load_pdca_log() == {}
    c._save_proactive_log({"a": 1})
    c._save_pdca_log({"b": 2})
    assert c._load_proactive_log() == {"a": 1} and c._load_pdca_log() == {"b": 2}
    ws.proactive_log.write_text("bad", encoding="utf-8")
    assert c._load_proactive_log() == {}
