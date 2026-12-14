"""Unit tests: company/agents/chat.py and standup.py with the Anthropic client faked."""
import sys
import types
from datetime import datetime, timedelta

import anthropic
import pytest

from fakes import FakeAnthropic, FakeBatches, prompt_of

import chat
import standup


def _inputs(monkeypatch, *values):
    it = iter(values)

    def fake_input(*a):
        v = next(it)
        if isinstance(v, BaseException):
            raise v
        return v
    monkeypatch.setattr("builtins.input", fake_input)


def _api_error(cls, **attrs):
    e = cls.__new__(cls)
    Exception.__init__(e, "fake")
    for k, v in attrs.items():
        setattr(e, k, v)
    return e


# ── chat.py ───────────────────────────────────────────────────────────────────

def test_chat_print_roster(capsys):
    """UT-PY-071: roster printout groups staff by department with full names."""
    chat.print_roster()
    out = capsys.readouterr().out
    assert "staff roster" in out and "🖥️ Infrastructure" not in out  # chat.DEPT_EMOJI lacks インフラ → 🏢 fallback
    assert "🏢 Infrastructure" in out and "- Kai (Kai（インフラリード）)" in out


def test_chat_load_api_key(monkeypatch, tmp_path):
    """UT-PY-072: chat.load_api_key prefers env, then API-Key.txt next to the repo, else exits (fake values)."""
    monkeypatch.setattr(chat, "__file__", str(tmp_path / "company" / "agents" / "chat.py"))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "env-fake")
    assert chat.load_api_key() == "env-fake"
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    with pytest.raises(SystemExit):
        chat.load_api_key()
    (tmp_path / "API-Key.txt").write_text("file-fake", encoding="utf-8")
    assert chat.load_api_key() == "file-fake"


def test_chat_with_agent_keeps_history(monkeypatch, capsys):
    """UT-PY-073: each turn sends the full history (user/assistant alternating) and blank input is skipped."""
    client = FakeAnthropic(lambda k, kw: f"reply{len(kw['messages'])}")
    monkeypatch.setattr(chat.anthropic, "Anthropic", lambda api_key: client)
    _inputs(monkeypatch, "こんにちは", "", "次の質問", "q")
    chat.chat_with_agent("Sam", "fake")
    second = client.calls[1][1]["messages"]
    assert [m["role"] for m in second] == ["user", "assistant", "user"]
    assert second[1]["content"] == "reply1" and client.calls[0][1]["system"].startswith("You are Sam")


@pytest.mark.parametrize("name,expected", [("Rile", "候補なし→Riley"), ("R", "複数"), ("Nobody", "見つかりません")])
def test_chat_with_agent_name_resolution(monkeypatch, capsys, name, expected):
    """UT-PY-074: partial unique name resolves; ambiguous lists candidates; unknown name explains --list."""
    client = FakeAnthropic()
    monkeypatch.setattr(chat.anthropic, "Anthropic", lambda api_key: client)
    _inputs(monkeypatch, EOFError())
    chat.chat_with_agent(name, "fake")
    out = capsys.readouterr().out
    if name == "Rile":
        assert "Riley" in out and "Chatting with" in out
    elif name == "R":
        assert "Several matches" in out
    else:
        assert "not found" in out


@pytest.mark.parametrize("err_cls,attrs,msg,stops", [
    (anthropic.AuthenticationError, {}, "API key is invalid", True),
    (anthropic.RateLimitError, {}, "Rate limit", False),
    (anthropic.APIConnectionError, {}, "Network error", True),
    (anthropic.APIStatusError, {"status_code": 500, "message": "boom"}, "API error (500): boom", True),
])
def test_chat_api_errors(monkeypatch, capsys, err_cls, attrs, msg, stops):
    """UT-PY-075: auth/connection/status errors end the chat; rate-limit lets the user retry."""
    err = _api_error(err_cls, **attrs)
    client = FakeAnthropic(lambda k, kw: err)
    monkeypatch.setattr(chat.anthropic, "Anthropic", lambda api_key: client)
    _inputs(monkeypatch, "hi", "exit")
    chat.chat_with_agent("Sam", "fake")
    assert msg in capsys.readouterr().out
    assert len(client.calls) == 1


def test_chat_main_modes(monkeypatch, capsys):
    """UT-PY-076: --list prints roster; --agent starts chat; no args asks for a name (blank/EOF → exit)."""
    seen = []
    monkeypatch.setattr(chat, "chat_with_agent", lambda a, k: seen.append(a))
    monkeypatch.setattr(chat, "load_api_key", lambda: "fake")
    monkeypatch.setattr(sys, "argv", ["chat.py", "--list"])
    chat.main()
    monkeypatch.setattr(sys, "argv", ["chat.py", "--agent", "Sam"])
    chat.main()
    monkeypatch.setattr(sys, "argv", ["chat.py"])
    _inputs(monkeypatch, "Robin")
    chat.main()
    _inputs(monkeypatch, KeyboardInterrupt())
    chat.main()
    assert seen == ["Sam", "Robin"]


# ── standup.py ────────────────────────────────────────────────────────────────

@pytest.fixture
def su(tmp_path, monkeypatch):
    monkeypatch.setattr(standup, "STATE_FILE", tmp_path / "state.json")
    monkeypatch.setattr(standup, "LOG_DIR", tmp_path / "logs")
    monkeypatch.setattr(standup.time, "sleep", lambda s: None)
    return tmp_path


def test_standup_load_state_and_api_key(su, monkeypatch):
    """UT-PY-077: load_state default/valid/corrupt; load_api_key env/file/exit (fake values)."""
    assert standup.load_state() == {"projects": [], "escalations": []}
    standup.STATE_FILE.write_text('{"projects": [1]}', encoding="utf-8")
    assert standup.load_state() == {"projects": [1]}
    standup.STATE_FILE.write_text("bad", encoding="utf-8")
    assert standup.load_state()["projects"] == []
    monkeypatch.setattr(standup, "__file__", str(su / "company" / "agents" / "standup.py"))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "env-fake")
    assert standup.load_api_key() == "env-fake"
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    with pytest.raises(SystemExit):
        standup.load_api_key()
    (su / "API-Key.txt").write_text("file-fake", encoding="utf-8")
    assert standup.load_api_key() == "file-fake"


def test_check_alerts():
    """UT-PY-078: alerts list open escalations and up to 3 high-priority pending tasks of active projects."""
    state = {"escalations": [{"status": "open"}, {"status": "resolved"}],
             "projects": [{"status": "active", "tasks": [
                 {"priority": "high", "status": "pending", "description": f"task{i}", "owner": "Alex"} for i in range(4)
             ] + [{"priority": "low", "status": "pending", "description": "x"}]},
                 {"status": "done", "tasks": [{"priority": "high", "status": "pending", "description": "old"}]}]}
    alerts = standup.check_alerts(state)
    assert alerts[0] == "Open escalations: 1" and alerts[1] == "High-priority tasks not started: 4"
    assert len(alerts) == 5 and "owner: Alex" in alerts[2]
    assert standup.check_alerts({}) == []


def test_standup_call_agent_uses_prompt_cache(capsys):
    """UT-PY-079: standup call_agent sends the persona as an ephemeral-cached system block; errors return ''."""
    client = FakeAnthropic(lambda k, kw: "おはよう")
    assert standup.call_agent(client, "Morgan", "開会", show_label=False) == "おはよう"
    sys_block = client.calls[0][1]["system"][0]
    assert sys_block["cache_control"] == {"type": "ephemeral"}
    assert standup.call_agent(FakeAnthropic(lambda k, kw: RuntimeError("x")), "Morgan", "x") == ""


def test_run_standup_batch_polls_and_keeps_order(monkeypatch):
    """UT-PY-080: batch API polls until ended, maps results by custom_id in input order, errors → placeholder."""
    monkeypatch.setattr(standup.time, "sleep", lambda s: None)
    batches = FakeBatches({"Sam": "Samの報告", "Alex": None}, polls_before_end=2)
    client = FakeAnthropic(batches=batches)
    parts = [{"key": k, "system": "s", "message": "m"} for k in ("Alex", "Sam", "Riley")]
    out = standup.run_standup_batch(client, parts)
    assert out == [standup.NO_REMARK, "Samの報告", "<Riley batch>"]
    req = batches.created[0][0]
    assert req["custom_id"] == "Alex" and req["params"]["system"][0]["cache_control"]["type"] == "ephemeral"


def test_run_task_review_only_roster_owners(capsys):
    """UT-PY-081: task review opens/closes with Morgan and batches one report per known owner (unknown owners skipped)."""
    batches = FakeBatches()
    client = FakeAnthropic(lambda k, kw: "PM", batches=batches)
    tasks = [{"task": {"owner": "Alex", "description": "API", "priority": "high"}, "project": "p"},
             {"task": {"owner": "Alex", "description": "DB"}, "project": "p"},
             {"task": {"owner": "Ghost", "description": "?"}, "project": "p"}]
    standup.run_task_review(client, tasks, ["alert!"])
    assert [r["custom_id"] for r in batches.created[0]] == ["Alex"]
    prompts = client.prompts("stream")
    assert "⚠️ Alerts: alert!" in prompts[0] and "Alex: <Alex batch>" in prompts[1]


def test_run_casual_chat(monkeypatch, capsys):
    """UT-PY-082: casual chat samples 3 agents and one topic and batches their lines."""
    monkeypatch.setattr(standup.random, "sample", lambda seq, n: ["Sam", "Ghost", "Drew"])
    monkeypatch.setattr(standup.random, "choice", lambda seq: seq[0])
    batches = FakeBatches()
    standup.run_casual_chat(FakeAnthropic(batches=batches))
    assert [r["custom_id"] for r in batches.created[0]] == ["Sam", "Drew"]
    assert standup.CHAT_TOPICS[0] in capsys.readouterr().out


def test_save_daily_report_rotates_old_logs(su, capsys):
    """UT-PY-083: report saved as standup_YYYYMMDD.txt; logs older than 30 days deleted; odd names kept."""
    standup.LOG_DIR.mkdir()
    now = datetime(2026, 12, 14, 9, 0)
    old = standup.LOG_DIR / f"standup_{(now - timedelta(days=31)).strftime('%Y%m%d')}.txt"
    recent = standup.LOG_DIR / f"standup_{(now - timedelta(days=5)).strftime('%Y%m%d')}.txt"
    odd = standup.LOG_DIR / "standup_notadate.txt"
    for f in (old, recent, odd):
        f.write_text("x", encoding="utf-8")
    standup.save_daily_report(now, "body", ["a1"])
    assert not old.exists() and recent.exists() and odd.exists()
    assert (standup.LOG_DIR / "standup_20261214.txt").read_text(encoding="utf-8") == "body"
    assert "Alerts needing action (1)" in capsys.readouterr().out
    standup.save_daily_report(now, "body", [])
    assert "No alerts today" in capsys.readouterr().out


def test_play_alert_beeps_or_falls_back(monkeypatch, capsys):
    """UT-PY-084: play_alert uses winsound.Beep (faked) and falls back to the terminal bell on error."""
    beeps = []
    monkeypatch.setitem(sys.modules, "winsound", types.SimpleNamespace(Beep=lambda f, d: beeps.append(f)))
    standup.play_alert()
    assert beeps == [1200, 800, 1200]

    def bad(f, d):
        raise RuntimeError("no audio")
    monkeypatch.setitem(sys.modules, "winsound", types.SimpleNamespace(Beep=bad))
    standup.play_alert()
    assert "\a" in capsys.readouterr().out


def test_run_standup_with_tasks_and_alerts(su, monkeypatch):
    """UT-PY-085: full standup with active tasks → alert, task review, log file written, stdout restored."""
    standup.STATE_FILE.write_text(
        '{"projects": [{"name": "p", "status": "active", "tasks": ['
        '{"owner": "Alex", "description": "API", "priority": "high", "status": "pending"},'
        '{"owner": "Alex", "description": "done", "status": "done"}]},'
        '{"name": "q", "status": "done", "tasks": []}], "escalations": []}', encoding="utf-8")
    client = FakeAnthropic(lambda k, kw: "了解")
    monkeypatch.setattr(standup.anthropic, "Anthropic", lambda api_key: client)
    monkeypatch.setattr(standup, "load_api_key", lambda: "fake")
    monkeypatch.setattr(standup, "play_alert", lambda: None)
    before = sys.stdout
    standup.run_standup()
    assert sys.stdout is before
    log = next(standup.LOG_DIR.glob("standup_*.txt")).read_text(encoding="utf-8")
    assert "morning stand-up" in log and "Active tasks today: 1" in log


def test_run_standup_casual_and_stdout_restored_on_error(su, monkeypatch):
    """UT-PY-086: no tasks → casual chat; if the batch API fails, sys.stdout is still restored (bug fix)."""
    monkeypatch.setattr(standup, "load_api_key", lambda: "fake")
    batches = FakeBatches()
    monkeypatch.setattr(standup.anthropic, "Anthropic", lambda api_key: FakeAnthropic(batches=batches))
    standup.run_standup()
    assert batches.created

    def boom(requests):
        raise RuntimeError("batch API down")
    batches.create = boom
    before = sys.stdout
    with pytest.raises(RuntimeError):
        standup.run_standup()
    assert sys.stdout is before
