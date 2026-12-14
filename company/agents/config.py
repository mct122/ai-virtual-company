"""Runtime configuration for the company backend: model, folders, API key, file formats.

Every module reads the folder constants as `config.NAME` at call time, so tests can
point them at a temporary workspace by patching this one module (tests/conftest.py).
"""
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import anthropic

MODEL = "claude-haiku-4-5"

AGENTS_DIR = Path(__file__).resolve().parent   # company/agents
REPO_ROOT = AGENTS_DIR.parent.parent

# ── folders and files ─────────────────────────────────────────────────────────
UI_PUBLIC = REPO_ROOT / "ui" / "public"                 # uploaded attachments live here
STATE_FILE = AGENTS_DIR / "state" / "company_state.json"
INBOX_DIR = AGENTS_DIR / "inbox"
PROCESSED_DIR = AGENTS_DIR / "processed"
ROOT_INBOX = REPO_ROOT / "inbox"                        # CEO instructions (written by the UI)
PROJECTS_INBOX = REPO_ROOT / "projects" / "_inbox"
PROJECTS_DIR = REPO_ROOT / "projects"
DM_DIR = AGENTS_DIR / "dm"
CHANNELS_DIR = REPO_ROOT / "channels"
WORKSPACE_FILE = REPO_ROOT / "workspace.json"           # project id -> external workspace path
AGENT_LOG_DIR = AGENTS_DIR / "state" / "agent_log"      # per-agent log across channels and DMs
BOARD_DIR = REPO_ROOT / "board"
TASK_STACK_FILE = AGENTS_DIR / "state" / "task_stack.json"
ESCALATION_DIR = REPO_ROOT / "escalations"
ESC_URGENT_DIR = ESCALATION_DIR / "urgent"
ESC_NORMAL_DIR = ESCALATION_DIR / "normal"
ESC_NOTIFIED_FILE = AGENTS_DIR / "state" / "escalations_notified.json"
STATUS_BOARD_FILE = BOARD_DIR / "status.md"
PROACTIVE_LOG = AGENTS_DIR / "state" / "proactive_log.json"
PDCA_LOG = AGENTS_DIR / "state" / "pdca_log.json"
API_KEY_FILE = REPO_ROOT / "API-Key.txt"
ENV_FILE = REPO_ROOT / ".env"

# ── inbox file format ─────────────────────────────────────────────────────────
# Task files in the inbox start with metadata lines such as "【チャンネル: general】".
# These Japanese markers are a file format shared with the UI API routes that write
# them (ui/app/api/channels/[id]/messages, dm/[employee], projects/[name]/chat), so
# they must not be translated.
MARK_CHANNEL = "チャンネル"        # channel id
MARK_PROJECT = "プロジェクト"      # project chat name
MARK_DM_TARGET = "DM宛先"          # DM recipient
MARK_DIRECT = "直接担当"           # assignee chosen by the sender (skips the PM)
MARK_ATTACHMENTS = "添付JSON"      # JSON list of uploaded attachments
MARK_DEPTH = "返信深度"            # mention-chain depth (written and read by dispatch)
MARK_DEPENDS_ON = "依存タスク"     # task file that must be done first
MARK_FORWARDED_FROM = "転送元"     # agent that delegated the task
MARK_DM = "DM"                     # DM marker written by auto-delegation


def meta_line(marker: str, value) -> str:
    """One inbox metadata line, e.g. meta_line(MARK_CHANNEL, "general") -> "【チャンネル: general】\\n"."""
    return f"【{marker}: {value}】\n"


def utc_now_iso() -> str:
    """UTC timestamp in the same format as JavaScript's Date.toISOString() (the UI compares them as strings)."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def load_env_file(path: Path = ENV_FILE) -> None:
    """Load KEY=VALUE lines from .env into os.environ (existing variables win)."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key:  # skip lines with an empty key
            os.environ.setdefault(key, value.strip())


def load_api_key() -> str:
    """ANTHROPIC_API_KEY from the environment, else from API-Key.txt; exits when neither is set."""
    if os.environ.get("ANTHROPIC_API_KEY"):
        return os.environ["ANTHROPIC_API_KEY"]
    if API_KEY_FILE.exists():
        key = API_KEY_FILE.read_text(encoding="utf-8").strip()
        if key:
            return key
    print("Error: no API key found. Set ANTHROPIC_API_KEY or check API-Key.txt.")
    sys.exit(1)


def make_client():
    """A real Anthropic client (tests replace anthropic.Anthropic with a fake)."""
    return anthropic.Anthropic(api_key=load_api_key())


load_env_file()
