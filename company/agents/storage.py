"""File-backed state: atomic writes, company state, task stack, agent logs, heartbeat.

Everything here is plain JSON/Markdown on disk; folders come from config.py.
"""
import json
import os
import re
import tempfile
from datetime import datetime
from pathlib import Path

import config
from config import MARK_DEPENDS_ON


def atomic_write(path: Path, text: str, encoding: str = "utf-8"):
    """Write via temp file + rename, so a crash never leaves a half-written JSON file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding=encoding) as f:
            f.write(text)
        Path(tmp_path).replace(path)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def write_json(path: Path, data) -> None:
    atomic_write(path, json.dumps(data, ensure_ascii=False, indent=2))


def read_json(path: Path, default):
    """Parsed JSON from `path`, or `default` when the file is missing or corrupt."""
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


# ── company state (projects, tasks, escalations) ──────────────────────────────

class StateManager:
    def __init__(self):
        config.STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        if not config.STATE_FILE.exists():
            self._write({"projects": [], "escalations": []})

    def load(self) -> dict:
        return read_json(config.STATE_FILE, {"projects": [], "escalations": []})

    def _write(self, state: dict):
        write_json(config.STATE_FILE, state)

    def save(self, state: dict):
        self._write(state)

    def generate_project_id(self) -> str:
        s = self.load()
        # Use max(existing id) + 1: len()-based ids would collide after a project is deleted.
        existing_nums = []
        for p in s.get("projects", []):
            pid = p.get("id", "")
            if pid.startswith("P") and pid[1:].isdigit():
                existing_nums.append(int(pid[1:]))
        next_num = (max(existing_nums) + 1) if existing_nums else 1
        return f"P{next_num:03d}"

    def generate_task_id(self, project_id: str, existing_count: int) -> str:
        return f"{project_id}-T{existing_count+1:02d}"

    def add_project(self, project: dict):
        s = self.load()
        s["projects"].append(project)
        self._write(s)

    def add_escalation(self, escalation: dict):
        s = self.load()
        s.setdefault("escalations", []).append(escalation)
        self._write(s)


# ── per-agent log across channels (shared memory between conversations) ──────

def log_agent_exchange(agent_key: str, source: str, role: str, content: str):
    """Append one exchange to the agent's log, across all channels and DMs."""
    config.AGENT_LOG_DIR.mkdir(parents=True, exist_ok=True)
    log_file = config.AGENT_LOG_DIR / f"{agent_key}.jsonl"
    entry = {
        "ts": config.utc_now_iso(),
        "source": source,   # channel_id or "dm:{agent_key}"
        "role": role,       # "ceo" or "agent"
        "content": content[:600],
    }
    line = json.dumps(entry, ensure_ascii=False) + "\n"
    with open(log_file, "a", encoding="utf-8") as f:
        f.write(line)
        f.flush()


def cross_channel_context(agent_key: str, current_source: str, n: int = 8) -> str:
    """The agent's recent exchanges outside the current channel, injected as memory."""
    log_file = config.AGENT_LOG_DIR / f"{agent_key}.jsonl"
    if not log_file.exists():
        return ""
    # Deleted channels are filtered out.
    deleted_channels: set = set()
    try:
        deleted_file = config.CHANNELS_DIR / "_deleted.json"
        if deleted_file.exists():
            deleted_channels = set(json.loads(deleted_file.read_text(encoding="utf-8")))
    except Exception:
        pass
    try:
        lines = log_file.read_text(encoding="utf-8").strip().split("\n")
        entries = []
        for line in lines:
            try:
                e = json.loads(line)
                src = e.get("source", "")
                # Skip the current channel and deleted channels.
                if src == current_source:
                    continue
                if src in deleted_channels:
                    continue
                entries.append(e)
            except Exception:
                pass
        if not entries:
            return ""
        recent = entries[-n:]
        formatted = []
        for e in recent:
            src = e["source"]
            label = "DM" if src.startswith("dm:") else f"#{src}"
            role_label = "CEO" if e["role"] == "ceo" else agent_key
            formatted.append(f"[{label}] {role_label}: {e['content']}")
        return ("[Your recent exchanges in other channels and DMs (use them as memory)]\n"
                + "\n".join(formatted))
    except Exception:
        return ""


# ── external workspaces (workspace.json: project id -> folder) ────────────────

def load_workspace() -> dict:
    """workspace.json: project id -> external folder path."""
    return read_json(config.WORKSPACE_FILE, {})


def workspace_path(channel_id: str) -> Path | None:
    """The external workspace folder linked to a project, or None (unset or missing)."""
    raw = load_workspace().get(channel_id)
    if not raw:
        return None
    p = Path(raw)
    return p if p.exists() else None


# ── task stack: dependencies and run history ──────────────────────────────────

def load_task_stack() -> dict:
    return read_json(config.TASK_STACK_FILE, {"tasks": {}})


def save_task_stack(stack: dict):
    config.TASK_STACK_FILE.parent.mkdir(parents=True, exist_ok=True)
    write_json(config.TASK_STACK_FILE, stack)


def stack_register(filename: str, agent: str, channel: str | None, status: str = "running"):
    """Record a task in the stack (running / done / failed)."""
    stack = load_task_stack()
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    entry = stack["tasks"].setdefault(filename, {})
    entry.update({"agent": agent, "channel": channel or "", "status": status})
    if status == "running":
        entry["started_at"] = now
    else:
        entry["completed_at"] = now
    save_task_stack(stack)


def stack_complete(filename: str, success: bool = True):
    """Mark a task in the stack as done / failed."""
    stack = load_task_stack()
    entry = stack["tasks"].get(filename)
    if entry:
        entry["status"] = "done" if success else "failed"
        entry["completed_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        save_task_stack(stack)


def check_deps(filename: str, task_content: str) -> bool:
    """
    True when every task this one depends on is done.
    Without a dependency header (config.MARK_DEPENDS_ON) there is nothing to wait for.
    When a dependency is not done yet, the task is skipped in this dispatch run.
    """
    deps = re.findall(rf'【{MARK_DEPENDS_ON}: (.+?)】', task_content)
    if not deps:
        return True
    stack = load_task_stack()
    for dep in deps:
        dep = dep.strip()
        entry = stack["tasks"].get(dep)
        if not entry or entry.get("status") != "done":
            print(f"  ⏳ Dependency '{dep}' is not done yet; skipping (retried on the next dispatch)")
            return False
    return True


def mark_processed(f: Path) -> Path:
    """Move a handled inbox file to processed/, with a timestamp prefix to avoid name clashes."""
    config.PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime('%Y%m%d_%H%M%S')
    dst = config.PROCESSED_DIR / f"{ts}_{f.name}"
    f.rename(dst)
    print(f"  📦 Processed: processed/{dst.name}")
    return dst


# ── heartbeat (is the system still running?) ──────────────────────────────────

HEARTBEAT_HISTORY = 30


def update_heartbeat(tasks_processed: int, source: str = "dispatch"):
    """Record a dispatch/proactive run in board/HEARTBEAT.md (for self-monitoring)."""
    config.BOARD_DIR.mkdir(parents=True, exist_ok=True)
    hb_file = config.BOARD_DIR / "HEARTBEAT.md"

    # Keep the last data rows only (rows look like "| 2026-...").
    history_lines: list[str] = []
    if hb_file.exists():
        try:
            existing = hb_file.read_text(encoding="utf-8").splitlines()
            history_lines = [l for l in existing if l.startswith("| 20")][-HEARTBEAT_HISTORY:]
        except Exception:
            pass

    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    history_lines.append(f"| {now} | {source} | {tasks_processed} |")

    content = (
        "# AI Virtual Company — system heartbeat\n\n"
        "This file is updated automatically on every dispatch/proactive run.\n"
        "If the last run is more than 30 minutes old, the system may have stopped.\n\n"
        f"**Last run**: {now} ({source})  \n"
        f"**Items processed (this run)**: {tasks_processed}\n\n"
        f"## Run history (last {HEARTBEAT_HISTORY})\n\n"
        "| Time | Command | Items |\n"
        "|------|---------|-------|\n"
    )
    content += "\n".join(history_lines) + "\n"
    atomic_write(hb_file, content)
    print(f"  💓 Updated HEARTBEAT.md ({source})")
