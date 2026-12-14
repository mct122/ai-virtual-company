"""
AI Virtual Company — morning stand-up meeting.
Run on its own: python -X utf8 standup.py
"""
import sys, os, io, json, random, time
from datetime import datetime, date
from pathlib import Path

if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
if sys.stdin.encoding != "utf-8":
    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")

import anthropic
from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
from anthropic.types.messages.batch_create_params import Request

sys.path.insert(0, os.path.dirname(__file__))
from roster import AGENTS

MODEL     = "claude-haiku-4-5"
STATE_FILE = Path(__file__).parent / "state" / "company_state.json"
LOG_DIR    = Path(__file__).parent / "logs"

# Placeholder for an agent whose batch request failed
NO_REMARK = "(no remark)"

# Department key (roster data identifier) -> emoji
DEPT_EMOJI = {
    "マーケ": "📣", "リサーチ": "🔍", "PM": "📋",
    "データ分析": "📊", "開発": "💻", "秘書": "📅",
    "経理": "💰", "法務": "⚖️", "個人サポート": "🤝", "QA": "🔎",
}

# Agents who may join the casual chat
CHAT_AGENTS = ["Sam", "Morgan", "Alex", "Riley", "Casey", "Sky", "Robin", "Jamie", "Drew"]

CHAT_TOPICS = [
    "something you're into lately",
    "how you're feeling today",
    "something on your mind at work",
    "a film or series you watched recently",
    "a work problem or gripe",
    "where the company should head next",
    "plans for this weekend",
    "something tasty you ate recently",
]

# ────────────────────────────
def load_api_key() -> str:
    if os.environ.get("ANTHROPIC_API_KEY"):
        return os.environ["ANTHROPIC_API_KEY"]
    key_file = (Path(__file__).parent / "../../API-Key.txt").resolve()
    if key_file.exists():
        key = key_file.read_text(encoding="utf-8").strip()
        if key:
            return key
    print("Error: no API key found")
    sys.exit(1)

def load_state() -> dict:
    if STATE_FILE.exists():
        try:
            return json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"projects": [], "escalations": []}

def play_alert():
    """Play an alert sound (Windows only)."""
    try:
        import winsound
        for freq, dur in [(1200, 200), (800, 200), (1200, 400)]:
            winsound.Beep(freq, dur)
    except Exception:
        # Fallback: terminal bell
        print("\a\a\a", end="", flush=True)

def call_agent(client, agent_key: str, user_prompt: str,
               max_tokens: int = 300, show_label: bool = True) -> str:
    agent = AGENTS[agent_key]
    dept  = agent["department"]
    emoji = DEPT_EMOJI.get(dept, "🏢")
    if show_label:
        print(f"\n{emoji} {agent_key}: ", end="", flush=True)
    text = ""
    try:
        # Prompt caching: pass the system prompt as a content block so it can be cached.
        # The character does not change between meetings, so an ephemeral cache pays off.
        system_blocks = [
            {
                "type": "text",
                "text": agent["system_prompt"],
                "cache_control": {"type": "ephemeral"}
            }
        ]
        with client.messages.stream(
            model=MODEL, max_tokens=max_tokens,
            system=system_blocks,
            messages=[{"role": "user", "content": user_prompt}]
        ) as stream:
            for chunk in stream.text_stream:
                print(chunk, end="", flush=True)
                text += chunk
        print()
    except Exception as e:
        print(f"[Error: {e}]")
    return text

# ────────────────────────────
def run_standup_batch(client: anthropic.Anthropic, participants: list[dict]) -> list[str]:
    """
    Get several agents' remarks in parallel with the Batch API.

    participants: [
        {"key": "Sam", "system": "...", "message": "Your morning update, please"},
        ...
    ]

    Returns: one remark per participant, in the original order
    """
    # Build the batch requests
    requests = [
        Request(
            custom_id=p["key"],
            params=MessageCreateParamsNonStreaming(
                model=MODEL,
                max_tokens=300,
                system=[
                    {
                        "type": "text",
                        "text": p["system"],
                        "cache_control": {"type": "ephemeral"}  # cache the character
                    }
                ],
                messages=[{"role": "user", "content": p["message"]}]
            )
        )
        for p in participants
    ]

    # Send the batch
    batch = client.messages.batches.create(requests=requests)
    print(f"  📦 Batch sent (ID: {batch.id}), {len(requests)} request(s)")

    # Poll until it is done
    while True:
        batch = client.messages.batches.retrieve(batch.id)
        if batch.processing_status == "ended":
            break
        print(f"  ⏳ Batch processing... ({batch.request_counts.processing} left)")
        time.sleep(5)

    # Collect results keyed by custom_id
    results: dict[str, str] = {}
    for result in client.messages.batches.results(batch.id):
        if result.result.type == "succeeded":
            msg = result.result.message
            text = next((b.text for b in msg.content if b.type == "text"), "")
            results[result.custom_id] = text
        else:
            # Failed requests get a placeholder
            results[result.custom_id] = NO_REMARK

    # Return in the original participant order
    return [results.get(p["key"], NO_REMARK) for p in participants]


# ────────────────────────────
def check_alerts(state: dict) -> list:
    """Detect problems and return a list of alerts."""
    alerts = []
    open_esc = [e for e in state.get("escalations", []) if e.get("status") == "open"]
    if open_esc:
        alerts.append(f"Open escalations: {len(open_esc)}")

    high_pending = []
    for proj in state.get("projects", []):
        if proj.get("status") != "active":
            continue
        for task in proj.get("tasks", []):
            if task.get("priority") == "high" and task.get("status") == "pending":
                high_pending.append(f"{task['description'][:30]}… (owner: {task.get('owner','?')})")

    if high_pending:
        alerts.append(f"High-priority tasks not started: {len(high_pending)}")
        for t in high_pending[:3]:
            alerts.append(f"  └ {t}")

    return alerts

# ────────────────────────────
def run_task_review(client, active_tasks: list, alerts: list):
    """Task review meeting."""
    # Group by owner
    by_owner: dict = {}
    for item in active_tasks:
        owner = item["task"].get("owner", "unassigned")
        by_owner.setdefault(owner, []).append(item)

    # PM opens
    task_summary = "\n".join(
        f"- [{t['task'].get('priority','medium')}] {t['task']['description']} "
        f"({t['project']})"
        for t in active_tasks
    )
    pm_prompt = (
        f"Please open today's stand-up.\n"
        f"Current active tasks:\n{task_summary}\n\n"
        f"{'⚠️ Alerts: ' + ' / '.join(alerts) if alerts else ''}\n"
        "Open briefly and tell each owner what you want them to cover (under 60 words)."
    )
    call_agent(client, "Morgan", pm_prompt, max_tokens=300)

    # Each owner reports (sent in parallel through the Batch API)
    valid_owners = [(owner, items) for owner, items in by_owner.items() if owner in AGENTS]

    participants = []
    for owner, items in valid_owners:
        tasks_text = "\n".join(f"- {i['task']['description']} ({i['project']})" for i in items)
        participants.append({
            "key": owner,
            "system": AGENTS[owner]["system_prompt"],
            "message": (
                f"Today's stand-up. Your tasks:\n{tasks_text}\n\n"
                "In character, briefly report your plan for today and where things stand (under 50 words)."
            ),
        })

    # Get everyone's report in one batch
    print("\n  📦 Sending the owners' reports as a batch...")
    responses = run_standup_batch(client, participants)

    # Print the results and build the transcript
    transcript = ""
    for (owner, _items), resp in zip(valid_owners, responses):
        dept  = AGENTS[owner]["department"]
        emoji = DEPT_EMOJI.get(dept, "🏢")
        print(f"\n{emoji} {owner}: {resp}")
        transcript += f"{owner}: {resp}\n"

    # PM closes
    close_prompt = (
        f"Everyone has reported.\n{transcript}\n"
        + (f"⚠️ Alerts: {' / '.join(alerts)}\n" if alerts else "")
        + "Wrap up the meeting and close with today's priority in one line (under 40 words)."
    )
    call_agent(client, "Morgan", close_prompt, max_tokens=250)

# ────────────────────────────
def run_casual_chat(client):
    """No tasks: casual chat time (sent in parallel through the Batch API)."""
    agents = random.sample(CHAT_AGENTS, min(3, len(CHAT_AGENTS)))
    topic  = random.choice(CHAT_TOPICS)
    print(f"\n💬 No tasks today. Topic: \"{topic}\"")

    # Everyone speaks at once (parallel batch).
    # Note: the old sequential version passed earlier remarks as history; with the
    #       Batch API every agent answers from the same starting point.
    participants = []
    for agent_key in agents:
        if agent_key not in AGENTS:
            continue
        participants.append({
            "key": agent_key,
            "system": AGENTS[agent_key]["system_prompt"],
            "message": (
                f"Free time at the office. Everyone is chatting about \"{topic}\".\n"
                "(Nobody has spoken yet.)\n\n"
                "Say one natural line, in character (under 40 words)."
            ),
        })

    # Get everyone's line in one batch
    print("  📦 Sending the casual chat as a batch...")
    responses = run_standup_batch(client, participants)

    # Print the results in order
    for p, resp in zip(participants, responses):
        agent_key = p["key"]
        dept  = AGENTS[agent_key]["department"]
        emoji = DEPT_EMOJI.get(dept, "🏢")
        print(f"\n{emoji} {agent_key}: {resp}")

# ────────────────────────────
# ────────────────────────────
def save_daily_report(now: datetime, content: str, alerts: list):
    """Save today's summary to a log file and show the CEO report."""
    LOG_DIR.mkdir(exist_ok=True)

    # Delete logs older than 30 days
    for f in LOG_DIR.glob("standup_*.txt"):
        try:
            file_date_str = f.stem.replace("standup_", "")
            file_date = datetime.strptime(file_date_str, "%Y%m%d")
            if (now - file_date).days > 30:
                f.unlink()
        except Exception:
            pass

    log_file = LOG_DIR / f"standup_{now.strftime('%Y%m%d')}.txt"
    log_file.write_text(content, encoding="utf-8")

    # CEO report
    print("\n" + "─"*60)
    print("  📬 Daily report for the CEO")
    print("─"*60)
    print(f"  📅 Stand-up summary for {now.strftime('%Y-%m-%d')}")
    print(f"  Log saved to: {log_file.name}")
    if alerts:
        print(f"\n  🚨 Alerts needing action ({len(alerts)}):")
        for a in alerts:
            print(f"     {a}")
    else:
        print("  ✅ No alerts today")
    print("─"*60)


def run_standup():
    """Run the stand-up."""
    client = anthropic.Anthropic(api_key=load_api_key())
    state  = load_state()
    now    = datetime.now()

    # Collect active tasks
    active_tasks = []
    for proj in state.get("projects", []):
        if proj.get("status") != "active":
            continue
        for task in proj.get("tasks", []):
            if task.get("status") != "done":
                active_tasks.append({"task": task, "project": proj["name"]})

    alerts = check_alerts(state)

    # Send output to the terminal and a buffer at the same time
    import io as _io
    log_buf = _io.StringIO()
    _orig_stdout = sys.stdout

    class Tee:
        def write(self, s):
            _orig_stdout.write(s)
            log_buf.write(s)
        def flush(self):
            _orig_stdout.flush()
    sys.stdout = Tee()
    # Always restore stdout, even on errors (otherwise all later output stays captured by Tee)
    try:
        # Header
        print("\n" + "="*60)
        print("  🌅 AI Virtual Company — morning stand-up")
        print(f"  {now.strftime('%Y-%m-%d %H:%M')} ({now.strftime('%A')})")
        print("="*60)

        # Sound the alert first if there is one
        if alerts:
            play_alert()
            print("\n" + "🚨"*20)
            print("  ⚠️  There are alerts")
            print("🚨"*20)
            for a in alerts:
                print(f"  {a}")
            print()

        if active_tasks:
            print(f"\n📋 Active tasks today: {len(active_tasks)}")
            print("─"*60)
            run_task_review(client, active_tasks, alerts)
        else:
            print("\n✅ No tasks today.")
            print("─"*60)
            run_casual_chat(client)

        print("\n" + "="*60)
        print("  Stand-up finished")
        print("="*60 + "\n")
    finally:
        # Restore stdout and save the log
        sys.stdout = _orig_stdout
    save_daily_report(now, log_buf.getvalue(), alerts)

# ────────────────────────────
if __name__ == "__main__":
    run_standup()
