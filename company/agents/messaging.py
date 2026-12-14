"""Reading and writing conversations: channels, DMs, project chats, attachments, context.

Message files are JSON lists shared with the UI (channels/<id>/messages.json,
company/agents/dm/<agent>.json, projects/<name>/chat.json).
"""
import base64
import json
import re
from datetime import datetime, timezone
from pathlib import Path

import config
from config import MARK_CHANNEL, MARK_DEPTH, MARK_DIRECT, meta_line
from roster import AGENTS, DEPT_EMOJI
from routing import channel_members
from storage import log_agent_exchange, read_json, workspace_path, write_json


# ── attachments ───────────────────────────────────────────────────────────────

ATTACHMENT_TEXT_EXTS = {".txt", ".md", ".csv", ".json", ".py", ".ts", ".js", ".tsx", ".jsx", ".html", ".css"}
ATTACHMENT_TEXT_TYPES = {"text/plain", "text/markdown", "text/csv", "application/json"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB


def load_attachments(attachment_list: list) -> tuple[str, list]:
    """
    Returns (text_context, image_data_list)
    text_context   : the text attachments, joined into one string
    image_data_list: [{"media_type": ..., "data": base64str, "name": ...}, ...]
    """
    text_parts = []
    images = []

    for att in attachment_list:
        name = att.get("name", "")
        att_type = att.get("type", "")
        url = att.get("url", "")          # e.g. "/uploads/123_file.txt"
        ext = Path(name).suffix.lower()
        # Path traversal guard: the resolved path must stay inside UI_PUBLIC.
        local = (config.UI_PUBLIC / url.lstrip("/")).resolve()
        try:
            local.relative_to(config.UI_PUBLIC.resolve())
        except ValueError:
            text_parts.append(f"[Attachment: {name} — access denied]")
            continue

        if att_type.startswith("image/"):
            if local.exists():
                file_size = local.stat().st_size
                if file_size > MAX_IMAGE_BYTES:
                    text_parts.append(f"[Image: {name} — too large ({file_size//1024}KB > 5MB limit)]")
                else:
                    data = base64.standard_b64encode(local.read_bytes()).decode("utf-8")
                    images.append({"media_type": att_type, "data": data, "name": name})
                    text_parts.append(f"[Image: {name}]")
            else:
                text_parts.append(f"[Image: {name} — file not found]")

        elif att_type in ATTACHMENT_TEXT_TYPES or ext in ATTACHMENT_TEXT_EXTS:
            if local.exists():
                content = local.read_text(encoding="utf-8", errors="replace")[:3000]
                text_parts.append(f"[Text file: {name}]\n```\n{content}\n```")
            else:
                text_parts.append(f"[Text file: {name} — file not found]")

        else:
            text_parts.append(f"[Attachment: {name} ({att_type})]")

    return "\n\n".join(text_parts), images


# ── writing replies ───────────────────────────────────────────────────────────

def _new_message(now_dt: datetime, **fields) -> dict:
    # UTC everywhere, so the UI can compare timestamps with new Date().toISOString() as strings.
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    return {"id": str(int(now_dt.timestamp() * 1000)), "role": "agent", **fields, "createdAt": now_iso}


def write_chat_reply(project_name: str, agent_key: str, dept: str, content: str):
    """Append an agent reply to a project chat."""
    chat_file = config.PROJECTS_DIR / project_name / "chat.json"
    msgs = read_json(chat_file, []) if chat_file.exists() else []
    msgs.append(_new_message(datetime.now(timezone.utc), agent=agent_key, department=dept,
                             content=content[:3000]))
    chat_file.parent.mkdir(parents=True, exist_ok=True)
    write_json(chat_file, msgs)


def write_channel_reply(channel_id: str, agent_key: str, dept: str, emoji: str, content: str):
    """Append an agent reply to a Company Chat channel."""
    msg_file = config.CHANNELS_DIR / channel_id / "messages.json"
    msgs = read_json(msg_file, []) if msg_file.exists() else []
    # One timestamp for both files: if lastMessageAt > createdAt the channel would stay "unread" forever.
    msg = _new_message(datetime.now(timezone.utc), author=agent_key, emoji=emoji, department=dept,
                       content=content[:3000], mentions=[])
    msgs.append(msg)
    msg_file.parent.mkdir(parents=True, exist_ok=True)
    write_json(msg_file, msgs)
    log_agent_exchange(agent_key, channel_id, "agent", content)

    # Update lastMessageAt in channels.json with the same timestamp.
    ch_json = config.CHANNELS_DIR / "channels.json"
    try:
        chs = json.loads(ch_json.read_text(encoding="utf-8"))
        for ch in chs:
            if ch["id"] == channel_id:
                ch["lastMessageAt"] = msg["createdAt"]
                break
        write_json(ch_json, chs)
    except Exception:
        pass


def write_dm_reply(employee_key: str, dept: str, content: str):
    """Append an agent reply to the DM history."""
    config.DM_DIR.mkdir(parents=True, exist_ok=True)
    dm_file = config.DM_DIR / f"{employee_key}.json"
    msgs = read_json(dm_file, []) if dm_file.exists() else []
    msgs.append(_new_message(datetime.now(timezone.utc), agent=employee_key,
                             emoji=DEPT_EMOJI.get(dept, "🤖"), department=dept, content=content[:3000]))
    write_json(dm_file, msgs)
    log_agent_exchange(employee_key, f"dm:{employee_key}", "agent", content)


MENTION_RE = r'@([\w\u3040-\u9FFF\u30A0-\u30FF]+)'   # also matches Japanese names


def handle_agent_mentions(channel_id: str, reply_text: str, replying_agent: str):
    """Queue a dispatch task for each @mention in a reply (one level deep only)."""
    mentioned = re.findall(MENTION_RE, reply_text)

    # Only channel members can answer a mention (same rule as a group chat).
    eligible = channel_members(channel_id)

    for mention in mentioned:
        if mention in ("CEO", "all", "ceo"):
            continue  # addressed to the CEO: just shown
        target = mention if mention in AGENTS else next(
            (k for k in AGENTS if mention in k), None
        )
        # A channel without members never chains mentions.
        if not eligible:
            print(f"  ⚠️ #{channel_id} has no members; ignoring the mention chain")
            continue
        # Ignore people outside the channel.
        if target and target not in eligible:
            print(f"  ⚠️ @{target} is not a member of #{channel_id}; ignoring the mention")
            continue
        if target and target != replying_agent:
            ts = datetime.now().strftime("%Y-%m-%dT%H-%M-%S") + f"-{id(mention)}"
            filename = f"task_ch_{channel_id}_{ts[:23]}_agentmention.txt"
            content = (
                meta_line(MARK_CHANNEL, channel_id)
                + meta_line(MARK_DIRECT, target)
                + meta_line(MARK_DEPTH, 1)
                + f"\n{replying_agent} mentioned you in #{channel_id}:\n\n{reply_text[:600]}"
            )
            config.ROOT_INBOX.mkdir(parents=True, exist_ok=True)
            (config.ROOT_INBOX / filename).write_text(content, encoding="utf-8")
            print(f"  🔗 Queued mention of @{target}: {filename[:40]}")


# ── reading context ───────────────────────────────────────────────────────────

def recent_messages(source: str, source_type: str, n: int = 10) -> str:
    """The last n messages as text (conversation context for a prompt)."""
    try:
        if source_type == "channel":
            msg_file = config.CHANNELS_DIR / source / "messages.json"
        else:  # dm
            msg_file = config.DM_DIR / f"{source}.json"
        if not msg_file.exists():
            return ""
        msgs = json.loads(msg_file.read_text(encoding="utf-8"))
        recent = msgs[-n:] if len(msgs) > n else msgs
        lines = []
        for m in recent:
            role = "CEO" if m.get("role") == "ceo" else m.get("author") or m.get("agent") or "agent"
            lines.append(f"{role}: {m.get('content','')}")
        return "\n".join(lines)
    except Exception:
        return ""


def channel_last_message_age_minutes(channel_id: str) -> float:
    """Minutes since the last message in a channel (9999 when unknown)."""
    msg_file = config.CHANNELS_DIR / channel_id / "messages.json"
    try:
        msgs = json.loads(msg_file.read_text(encoding="utf-8"))
        if not msgs:
            return 9999
        last_ts = msgs[-1].get("createdAt", "")
        # "Z" -> "+00:00" gives an aware UTC datetime to compare with the current UTC time.
        last_dt = datetime.fromisoformat(last_ts.replace("Z", "+00:00"))
        return (datetime.now(timezone.utc) - last_dt).total_seconds() / 60
    except Exception:
        return 9999


# Project documents read into prompts, in priority order, with a character budget each (~5000 total).
PROJECT_DOCS = [("brief.md", 1500), ("tasks.md", 1500), ("scope.md", 800), ("wbs.md", 600), ("notes.md", 1000)]
WORKSPACE_TEXT_EXTS = {".py", ".ts", ".tsx", ".js", ".jsx", ".html", ".css",
                       ".json", ".md", ".txt", ".csv", ".yaml", ".yml", ".toml",
                       ".sql", ".sh", ".env", ".gitignore"}
WORKSPACE_MAX_FILES = 50


def project_context(channel_id: str) -> str:
    """The project documents for a channel, plus the file list of its external workspace."""
    proj_dir = config.PROJECTS_DIR / channel_id
    parts = []

    if proj_dir.exists():
        for fname, max_chars in PROJECT_DOCS:
            fpath = proj_dir / fname
            if fpath.exists():
                text = fpath.read_text(encoding="utf-8").strip()
                if text:
                    parts.append(f"--- {fname} ---\n{text[:max_chars]}")

    ws_path = workspace_path(channel_id)
    if ws_path:
        try:
            # Skip symlinks so a symlink loop cannot hang the scan.
            entries = sorted(e for e in ws_path.rglob("*") if not e.is_symlink())
            # Text files only; no directories, hidden files or binaries.
            files = [
                e for e in entries
                if e.is_file()
                and not any(part.startswith(".") for part in e.parts)
                and e.suffix.lower() in WORKSPACE_TEXT_EXTS
            ][:WORKSPACE_MAX_FILES]
            file_list = "\n".join(str(f.relative_to(ws_path)) for f in files)
            parts.append(
                f"--- External workspace: {ws_path} ---\n"
                f"Files (max {WORKSPACE_MAX_FILES}):\n{file_list}"
            )
        except Exception:
            parts.append(f"--- External workspace: {ws_path} ---\n(could not list files)")

    return "\n\n".join(parts)
