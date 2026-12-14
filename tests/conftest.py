"""Shared fixtures for the Python backend tests.

`ws` gives every test its own throw-away workspace: every runtime path constant in
company/agents/config.py and context.py is pointed into tmp_path, so tests never
touch the real board/, channels/, inbox/, memory/, escalations/ or state/ folders.
The real Anthropic client is replaced by a guard that fails the test if used.
"""
import json
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parent.parent
AGENTS_DIR = ROOT / "company" / "agents"
TESTS_DIR = Path(__file__).resolve().parent
for p in (str(AGENTS_DIR), str(TESTS_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from fakes import FakeAnthropic  # noqa: E402


def _company():
    import importlib
    mod = sys.modules.get("company")
    if mod is None or not hasattr(mod, "cmd_dispatch"):
        mod = importlib.import_module("company")
    return mod


@pytest.fixture
def company_mod():
    return _company()


@pytest.fixture
def ws(tmp_path, monkeypatch):
    import config
    import context
    import escalation
    company = _company()

    agents_dir = tmp_path / "company" / "agents"
    state = agents_dir / "state"
    paths = {
        "UI_PUBLIC": tmp_path / "ui" / "public",
        "STATE_FILE": state / "company_state.json",
        "INBOX_DIR": agents_dir / "inbox",
        "PROCESSED_DIR": agents_dir / "processed",
        "ROOT_INBOX": tmp_path / "inbox",
        "PROJECTS_INBOX": tmp_path / "projects" / "_inbox",
        "PROJECTS_DIR": tmp_path / "projects",
        "DM_DIR": agents_dir / "dm",
        "CHANNELS_DIR": tmp_path / "channels",
        "WORKSPACE_FILE": tmp_path / "workspace.json",
        "AGENT_LOG_DIR": state / "agent_log",
        "BOARD_DIR": tmp_path / "board",
        "TASK_STACK_FILE": state / "task_stack.json",
        "ESCALATION_DIR": tmp_path / "escalations",
        "ESC_URGENT_DIR": tmp_path / "escalations" / "urgent",
        "ESC_NORMAL_DIR": tmp_path / "escalations" / "normal",
        "ESC_NOTIFIED_FILE": state / "escalations_notified.json",
        "STATUS_BOARD_FILE": tmp_path / "board" / "status.md",
        "PROACTIVE_LOG": state / "proactive_log.json",
        "PDCA_LOG": state / "pdca_log.json",
    }
    for name, value in paths.items():
        monkeypatch.setattr(config, name, value)
    monkeypatch.setattr(config, "API_KEY_FILE", tmp_path / "API-Key.txt")
    # Path(__file__) is evaluated at call time in context.get_reflection_task_count,
    # so redirect __file__ too.
    monkeypatch.setattr(context, "__file__", str(agents_dir / "context.py"))
    for name, value in {
        "FEEDBACK_DIR": agents_dir / "feedback",
        "MEMORY_DIR": agents_dir / "memory",
        "REFLECTION_DIR": agents_dir / "reflection",
        "RELATIONSHIPS_FILE": state / "relationships.json",
        "CEO_PREF_FILE": agents_dir / "memory" / "ceo_preferences.md",
    }.items():
        monkeypatch.setattr(context, name, value)
    agents_dir.mkdir(parents=True)

    notifications = []
    monkeypatch.setattr(escalation, "send_windows_notification",
                        lambda title, message, urgent=False: notifications.append((title, message, urgent)))
    monkeypatch.setattr(time, "sleep", lambda s: None)
    monkeypatch.setattr(config, "load_api_key", lambda: "test-key-not-real")

    def _no_real_client(*a, **k):
        raise AssertionError("real anthropic.Anthropic must not be constructed in tests")
    monkeypatch.setattr(config.anthropic, "Anthropic", _no_real_client)

    def write_channels(channels):
        paths["CHANNELS_DIR"].mkdir(parents=True, exist_ok=True)
        (paths["CHANNELS_DIR"] / "channels.json").write_text(
            json.dumps(channels, ensure_ascii=False), encoding="utf-8")

    def write_inbox(name, content, where="ROOT_INBOX"):
        d = paths[where]
        d.mkdir(parents=True, exist_ok=True)
        f = d / name
        f.write_text(content, encoding="utf-8")
        return f

    def messages(channel_id):
        f = paths["CHANNELS_DIR"] / channel_id / "messages.json"
        return json.loads(f.read_text(encoding="utf-8")) if f.exists() else []

    def use_client(client):
        monkeypatch.setattr(config.anthropic, "Anthropic", lambda *a, **k: client)
        return client

    return SimpleNamespace(root=tmp_path, company=company, context=context,
                           notifications=notifications, write_channels=write_channels,
                           write_inbox=write_inbox, messages=messages, use_client=use_client,
                           FakeAnthropic=FakeAnthropic, **{k.lower(): v for k, v in paths.items()})
