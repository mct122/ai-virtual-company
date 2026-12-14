"""Escalation and delegation: spot replies that need the CEO or another team, and notify.

Escalation files live in escalations/urgent/ and escalations/normal/. Their field
labels (ESC_FIELD_*) are a stored file format, documented for humans and parsed by
parse_escalation_file(), so they keep their original Japanese form.
"""
import re
import subprocess
from datetime import datetime

import config
from config import MARK_CHANNEL, MARK_DIRECT, MARK_DM, MARK_FORWARDED_FROM, meta_line
from llm import ask_json
from roster import AGENTS
from routing import CANDIDATES_ALL, build_pm_assign_prompt, staff_list
from storage import atomic_write, read_json, write_json

# ── escalation file format (Japanese field labels: stored data, see module docstring) ──
ESC_FIELD_LEVEL = "緊急度"     # level icon 🔴 / 🟡
ESC_FIELD_DATE = "発生日時"    # when it was raised
ESC_FIELD_FROM = "From"
ESC_FIELD_TITLE = "件名"       # subject
ESC_FIELD_BODY = "内容"        # body (following lines)


def _field(name: str, value: str = "") -> str:
    return f"【{name}】{value}\n"


# ── Maker/Checker deadlock guard ──────────────────────────────────────────────
_retry_counter: dict[str, int] = {}
MAX_RETRY = 3  # max Maker/Checker send-backs before escalating


def check_deadlock(task_id: str, agent_key: str, project_name: str | None) -> bool:
    """
    Count send-backs for a task. On the MAX_RETRY-th one, write an urgent escalation
    to the CEO and return True (a Maker/Checker loop that will not converge).
    """
    _retry_counter[task_id] = _retry_counter.get(task_id, 0) + 1
    count = _retry_counter[task_id]
    if count >= MAX_RETRY:
        config.ESC_URGENT_DIR.mkdir(parents=True, exist_ok=True)
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        fname = f"urgent_{ts}_{agent_key}_deadlock.txt"
        body = (
            _field(ESC_FIELD_LEVEL, "🔴")
            + _field(ESC_FIELD_DATE, datetime.now().strftime('%Y-%m-%d %H:%M'))
            + _field(ESC_FIELD_FROM, agent_key)
            + _field(ESC_FIELD_TITLE, f"Deadlock detected: task {task_id} of {agent_key}")
            + _field(ESC_FIELD_BODY)
            + f"Maker/Checker sent the work back {count} times in a row.\n"
            f"Likely causes: a basic contradiction in the architecture, or ambiguous requirements.\n"
            f"Project: {project_name or 'N/A'}\n"
            f"Agent: {agent_key}\n"
            f"Task ID: {task_id}\n\n"
            "A CEO decision is needed.\n"
        )
        (config.ESC_URGENT_DIR / fname).write_text(body, encoding="utf-8")
        print(f"  🔴 Deadlock: {agent_key} reached {count} retries. Escalation written: {fname}")
        del _retry_counter[task_id]  # reset the counter
        return True
    return False


# ── missing information -> question list for the CEO ─────────────────────────
# Phrases that mean "I cannot continue without more information". Japanese entries
# stay so replies from Japanese personas (COMPANY_LANG=ja) are still recognised.
INFO_SHORTAGE_SIGNALS = [
    "情報不足", "確認が必要", "仕様が不明", "どちらか確認",
    "物理削除か論理削除", "specifications unclear", "clarification needed",
    "要確認", "不明です", "教えていただけますか",
    "missing information", "need to confirm", "spec is unclear", "please clarify",
]


def detect_info_shortage(agent_key: str, reply_text: str, task_id: str,
                         project_name: str | None) -> bool:
    """
    If the reply says information is missing, write a question list for the CEO to
    escalations/normal/ and return True. Called right after detect_escalation_in_reply.
    """
    if not reply_text:
        return False
    signals_found = [s for s in INFO_SHORTAGE_SIGNALS if s in reply_text or s.lower() in reply_text.lower()]
    if not signals_found:
        return False

    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    fname = f"question_list_{ts}_{agent_key}.md"
    shortage_summary = reply_text[:500].replace("\n", " ").strip()

    lines = [
        "# [CEO decision needed] @CEO",
        "",
        f"**Created:** {datetime.now().strftime('%Y-%m-%d %H:%M')}",
        f"**Raised by:** {agent_key} (collected by PM Morgan)",
        f"**Project:** {project_name or 'N/A'}",
        f"**Task ID:** {task_id}",
        "",
        "---",
        "",
        "## 1. Missing information",
        "",
        f"> {shortage_summary}",
        "",
        "## 2. Blocked task",
        "",
        f"- Task ID: `{task_id}`",
        f"- Owner: {agent_key}",
        "- State: **Waiting (stopped)**",
        "",
        "## 3. Options for the CEO (pick one)",
        "",
        "**A:** Take the most reasonable reading of the current information and continue with a provisional implementation (fix later)",
        "   Risk: may cause rework later",
        "",
        "**B:** Park this task and move on to another independent task",
        "   -> write the next task instruction in the inbox",
        "",
        "**C:** Hold this task until the client confirms",
        "   Impact: this phase stops until then",
        "",
        "---",
        "",
        "**Reply with just \"A\", \"B\" or \"C\" and work resumes.**",
        f"Write the answer in inbox/task_clarification_{ts}.txt.",
        "",
        "## Full agent report",
        "",
        "```",
        reply_text[:2000],
        "```",
    ]

    config.ESC_NORMAL_DIR.mkdir(parents=True, exist_ok=True)
    (config.ESC_NORMAL_DIR / fname).write_text("\n".join(lines), encoding="utf-8")
    print(f"  📋 Missing information detected. Question list written: escalations/normal/{fname}")
    return True


# ── out-of-scope replies -> delegate to the right person ─────────────────────
# "That's not my area" phrases (Japanese kept for COMPANY_LANG=ja replies).
OUT_OF_SCOPE_SIGNALS = [
    "専門外", "担当外", "別の部署", "に任せた方", "に振るべき", "に頼んだ方",
    "outside my expertise", "not my area", "another department", "better handled by",
]


def auto_delegate_if_out_of_scope(client, from_agent: str, reply_text: str,
                                  original_task: str, channel_id: str | None,
                                  dm_target: str | None) -> bool:
    """
    When an agent says a request is outside its area, hand it to the right person
    without asking the CEO. Returns True when the task was forwarded.
    """
    if not reply_text:
        return False
    if not any(sig in reply_text for sig in OUT_OF_SCOPE_SIGNALS):
        return False

    # The PM picks the new owner from all staff (not limited to channel members).
    delegate_prompt = build_pm_assign_prompt(original_task, staff_list(), CANDIDATES_ALL)
    try:
        decision = ask_json(client, delegate_prompt, max_tokens=150)
        if decision is None:
            return False
        new_agent = decision.get("agent", "").strip()
        if not new_agent or new_agent not in AGENTS:
            return False
        if new_agent == from_agent:
            # Delegating to oneself would loop forever through chained tasks.
            return False
    except Exception:
        return False

    ts = datetime.now().strftime("%Y%m%dT%H%M%S")
    content = (
        (meta_line(MARK_CHANNEL, channel_id) if channel_id else "")
        + (meta_line(MARK_DM, dm_target) if dm_target else "")
        + meta_line(MARK_DIRECT, new_agent)
        + meta_line(MARK_FORWARDED_FROM, from_agent)
        + f"\n{original_task}"
    )
    fname = f"task_delegate_{ts}_{new_agent}.txt"
    config.ROOT_INBOX.mkdir(parents=True, exist_ok=True)
    (config.ROOT_INBOX / fname).write_text(content, encoding="utf-8")
    print(f"  🔀 {from_agent} → {new_agent}: delegated {fname[:50]}")
    return True


# ── escalation keywords in replies ────────────────────────────────────────────
# Japanese entries kept for replies from Japanese personas (COMPANY_LANG=ja).
URGENT_KEYWORDS = ["緊急", "🔴", "障害", "クレーム", "本番停止", "データ破損", "即対応",
                   "urgent", "outage", "production down", "data corruption"]
NORMAL_KEYWORDS = ["エスカレ", "CEO確認", "承認が必要", "判断をお願い", "スコープ外", "採用提案",
                   "escalat", "needs approval", "CEO decision", "out of scope"]


def detect_escalation_in_reply(from_agent: str, reply_text: str):
    """Write an escalation file when a reply contains urgent or escalation keywords."""
    if not reply_text:
        return
    is_urgent = any(k in reply_text for k in URGENT_KEYWORDS)
    is_normal = not is_urgent and any(k in reply_text for k in NORMAL_KEYWORDS)
    if is_urgent or is_normal:
        title = reply_text[:80].replace("\n", " ")
        write_escalation("urgent" if is_urgent else "normal", from_agent, title, reply_text[:1000])


def write_escalation(level: str, from_agent: str, title: str, content: str):
    """Write an escalation file (level: 'urgent' or 'normal')."""
    target_dir = config.ESC_URGENT_DIR if level == "urgent" else config.ESC_NORMAL_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    prefix = "urgent" if level == "urgent" else "esc"
    fname = f"{prefix}_{ts}_{from_agent}.txt"
    icon = "🔴" if level == "urgent" else "🟡"
    body = (
        _field(ESC_FIELD_LEVEL, icon)
        + _field(ESC_FIELD_DATE, datetime.now().strftime('%Y-%m-%d %H:%M'))
        + _field(ESC_FIELD_FROM, from_agent)
        + _field(ESC_FIELD_TITLE, title)
        + _field(ESC_FIELD_BODY) + f"{content}\n"
    )
    (target_dir / fname).write_text(body, encoding="utf-8")
    print(f"  🚨 Escalation written: {fname}")


def parse_escalation_file(fpath) -> dict:
    """An escalation file as a dict (title, from, date, icon, urgent, body)."""
    try:
        text = fpath.read_text(encoding="utf-8")

        def _extract(key):
            for line in text.splitlines():
                if line.startswith(f"【{key}】"):
                    return line.split("】", 1)[1].strip()
            return ""
        return {
            "file": fpath.name,
            "title": _extract(ESC_FIELD_TITLE) or fpath.stem,
            "from": _extract(ESC_FIELD_FROM),
            "date": _extract(ESC_FIELD_DATE),
            "icon": "🔴" if "urgent" in fpath.parent.name else "🟡",
            "urgent": "urgent" in fpath.parent.name,
            "body": text,
        }
    except Exception:
        return {}


# ── notifications and the status board ────────────────────────────────────────

def load_notified() -> set:
    return set(read_json(config.ESC_NOTIFIED_FILE, []))


def save_notified(notified: set):
    config.ESC_NOTIFIED_FILE.parent.mkdir(parents=True, exist_ok=True)
    write_json(config.ESC_NOTIFIED_FILE, sorted(notified))


def send_windows_notification(title: str, message: str, urgent: bool = False):
    """Windows balloon notification through PowerShell (no extra library needed)."""
    icon_type = "Warning" if urgent else "Info"

    # PowerShell injection guard: drop quotes, dollar signs, backticks and newlines.
    def _ps_sanitize(s: str) -> str:
        return s.replace("'", "").replace('"', "").replace("$", "").replace("`", "").replace("\n", " ")
    safe_msg = _ps_sanitize(message)[:200]
    safe_title = _ps_sanitize(title)[:80]
    ps_script = (
        "Add-Type -AssemblyName System.Windows.Forms;"
        "Add-Type -AssemblyName System.Drawing;"
        "$n = New-Object System.Windows.Forms.NotifyIcon;"
        f"$n.Icon = [System.Drawing.SystemIcons]::{icon_type};"
        "$n.Visible = $true;"
        f"$n.ShowBalloonTip(8000, '{safe_title}', '{safe_msg}', "
        f"[System.Windows.Forms.ToolTipIcon]::{icon_type});"
        "Start-Sleep -Seconds 9;"
        "$n.Dispose()"
    )
    try:
        subprocess.Popen(
            ["powershell", "-NonInteractive", "-Command", ps_script],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
    except Exception as e:
        print(f"  [Notification failed: {e}]")


# Heading of the escalation section in board/status.md. The older Japanese heading
# is still recognised so existing status boards keep updating.
STATUS_BOARD_HEADING = "## 🚨 Escalations (CEO review needed)"
LEGACY_STATUS_BOARD_HEADING = "## 🚨 エスカレ中（CEO確認要）"


def update_status_board(urgent_items: list, normal_items: list):
    """Regenerate the escalation section of board/status.md."""
    if not config.STATUS_BOARD_FILE.exists():
        return
    try:
        content = config.STATUS_BOARD_FILE.read_text(encoding="utf-8")
        rows = [f"| {i['title']} | {i['from']} | {i['icon']} | {i['date']} |" for i in urgent_items + normal_items]
        table = (
            f"{STATUS_BOARD_HEADING}\n\n"
            "| Subject | From | Level | Time |\n"
            "|---------|------|-------|------|\n"
        )
        table += ("\n".join(rows) + "\n") if rows else "| — | — | — | — |\n"
        headings = "|".join(re.escape(h) for h in (STATUS_BOARD_HEADING, LEGACY_STATUS_BOARD_HEADING))
        new_content = re.sub(rf"(?:{headings}).*?(?=\n---|\Z)", lambda _m: table, content, flags=re.DOTALL)
        if new_content != content:
            atomic_write(config.STATUS_BOARD_FILE, new_content)
            print("  📋 Updated board/status.md")
    except Exception as e:
        print(f"  [status.md update failed: {e}]")


def process_escalations(client):
    """Find escalations not notified yet, notify, and refresh board/status.md."""
    notified = load_notified()
    new_urgent, new_normal = [], []
    all_urgent, all_normal = [], []

    for d, bucket, is_urgent in [
        (config.ESC_URGENT_DIR, new_urgent, True),
        (config.ESC_NORMAL_DIR, new_normal, False),
    ]:
        if not d.exists():
            continue
        for f in sorted(d.iterdir()):
            if f.suffix not in (".txt", ".md") or f.name.startswith("README"):
                continue
            if f.stem.endswith(".en"):  # English sibling for the UI's JA/EN switch, not a separate escalation
                continue
            item = parse_escalation_file(f)
            if not item:
                continue
            (all_urgent if is_urgent else all_normal).append(item)
            if f.name not in notified:
                bucket.append(item)
                notified.add(f.name)

    if not new_urgent and not new_normal:
        return

    save_notified(notified)

    # Urgent escalations: notify each one right away.
    for item in new_urgent:
        print(f"\n🚨 Urgent escalation: {item['title']} (from {item['from']})")
        send_windows_notification(
            title=f"🚨 Urgent escalation: {item['from']}",
            message=item["title"],
            urgent=True,
        )

    # Normal escalations: one summary notification.
    if new_normal:
        titles = " / ".join(i["title"] for i in new_normal[:3])
        print(f"\n📢 {len(new_normal)} escalation(s): {titles}")
        send_windows_notification(
            title=f"📢 {len(new_normal)} escalation(s)",
            message=titles,
            urgent=False,
        )

    update_status_board(all_urgent, all_normal)
