"""Self-driven work: `proactive` (agents post and work on their tasks) and `pdca` (PM reviews).

Both are meant to run on a schedule (scheduler.py) and only touch project channels.
"""
import json
import random
import re
import time
from datetime import datetime

import config
from llm import call_agent
from messaging import channel_last_message_age_minutes, handle_agent_mentions, project_context, recent_messages, \
    write_channel_reply
from roster import AGENTS, DEPT_EMOJI, dept_label
from routing import channel_members
from storage import read_json, update_heartbeat, write_json

PROACTIVE_INTERVAL_HOURS = 6   # the same agent posts in the same channel at most every 6 hours
PROACTIVE_QUIET_MINUTES = 30   # stay quiet when the channel had a message in the last 30 minutes
PDCA_INTERVAL_HOURS = 24       # one PDCA review per project per 24 hours

# Words in a PDCA review that mean "something is stuck"; the review's mentions are then
# chained to the people named. Japanese entries kept for COMPANY_LANG=ja replies.
BLOCKER_KEYWORDS = ["ブロッカー", "問題", "詰まっ", "課題", "リスク",
                    "blocker", "problem", "stuck", "issue", "risk"]


def _hours_since(iso: str | None) -> float | None:
    if not iso:
        return None
    try:
        return (datetime.now() - datetime.fromisoformat(iso)).total_seconds() / 3600
    except Exception:
        return None


def _project_channels() -> list | None:
    ch_file = config.CHANNELS_DIR / "channels.json"
    if not ch_file.exists():
        return None
    channels = json.loads(ch_file.read_text(encoding="utf-8"))
    return [c for c in channels if c.get("type") == "project"]


# ── proactive ─────────────────────────────────────────────────────────────────

def load_proactive_log() -> dict:
    return read_json(config.PROACTIVE_LOG, {})


def save_proactive_log(log: dict):
    config.PROACTIVE_LOG.parent.mkdir(parents=True, exist_ok=True)
    write_json(config.PROACTIVE_LOG, log)


def can_post_proactive(log: dict, agent_key: str, channel_id: str) -> bool:
    """Whether this agent may post in this channel again."""
    elapsed = _hours_since(log.get(f"{agent_key}::{channel_id}"))
    return elapsed is None or elapsed >= PROACTIVE_INTERVAL_HOURS


def pending_tasks_for_agent(agent_key: str) -> list:
    """Open tasks ("- [ ] ... @agent") of an agent across all projects' tasks.md."""
    results = []
    try:
        for tasks_md in config.PROJECTS_DIR.glob("*/tasks.md"):
            content = tasks_md.read_text(encoding="utf-8")
            for line in re.findall(rf'- \[ \] (.+?) @{re.escape(agent_key)}', content):
                results.append({"channel": tasks_md.parent.name, "task": line.strip()})
    except Exception:
        pass
    return results


def mark_task_done(channel_id: str, task_desc: str, agent_key: str):
    """Tick a task in tasks.md: `- [ ] {task} @{agent}` -> `- [x] {task} @{agent}`."""
    tasks_file = config.PROJECTS_DIR / channel_id / "tasks.md"
    if not tasks_file.exists():
        return
    content = tasks_file.read_text(encoding="utf-8")
    pattern = rf'(- \[ \] {re.escape(task_desc)} @{re.escape(agent_key)})'
    new_content = re.sub(pattern, lambda m: m.group().replace("- [ ]", "- [x]"), content)
    tasks_file.write_text(new_content, encoding="utf-8")


def _context_block(proj_ctx: str, history: str) -> str:
    return ((f"[Project info]\n{proj_ctx}\n\n" if proj_ctx else "")
            + (f"[Recent conversation]\n{history}\n\n" if history else ""))


def _task_prompt(agent_key, dept, task, proj_ctx, history) -> str:
    return (
        f"You are {agent_key} ({dept_label(dept)}).\n"
        f"Work on the task below and report the result or your progress in the channel.\n\n"
        f"[Task] {task}\n\n"
        + _context_block(proj_ctx, history)
        + "Rules:\n"
        "- Really think, analyse and design, and present a concrete deliverable (a draft, a design, findings, ...)\n"
        "- Ask @CEO about anything unclear or anything that needs approval\n"
        "- Mention colleagues with @name when you need their help\n"
        "- If you lack a capability, suggest it: \"we could solve this with library/tool X\"\n"
        "- Be concrete, 120-250 words\n\n"
        "Report message (body only):"
    )


def _spontaneous_prompt(agent_key, dept, ch_id, proj_ctx, history) -> str:
    return (
        f"You are {agent_key} ({dept_label(dept)}).\n"
        f"You are posting in #{ch_id} on your own initiative.\n\n"
        + _context_block(proj_ctx, history)
        + "Rules for the post:\n"
        "- Include a progress update, a question, an improvement idea or a request to a member\n"
        "- Offer a concrete opinion or observation from your expertise\n"
        "- No pure small talk or greetings\n"
        "- Mention @CEO / @member when needed\n"
        "- 60-120 words\n\n"
        "Post (body only):"
    )


def cmd_proactive(_args):
    """Agents work on their open tasks and post progress in their project channels."""
    client = config.make_client()
    log = load_proactive_log()
    posted = 0

    project_channels = _project_channels()
    if project_channels is None:
        return

    print(f"\n{'='*60}")
    print(f"  🤖 Proactive — checking {len(project_channels)} channel(s)")
    print(f"{'='*60}")

    for ch in project_channels:
        ch_id = ch["id"]

        # Somebody talked in the last 30 minutes: stay out of it.
        if channel_last_message_age_minutes(ch_id) < PROACTIVE_QUIET_MINUTES:
            continue

        members = channel_members(ch_id)
        # No proactive posts in general/"all" channels (projects only).
        raw_members = ch.get("members", [])
        if not raw_members or raw_members == ["all"]:
            continue
        if not members:
            continue

        eligible = [m for m in members if m in AGENTS and can_post_proactive(log, m, ch_id)]
        if not eligible:
            continue

        agent_key = random.choice(eligible)
        dept = AGENTS[agent_key]["department"]
        emoji = DEPT_EMOJI.get(dept, "🤖")

        pending = [t for t in pending_tasks_for_agent(agent_key) if t["channel"] == ch_id]
        proj_ctx = project_context(ch_id)
        history = recent_messages(ch_id, "channel", n=8)

        if pending:
            # ── work on the first open task ──
            task = pending[0]
            print(f"\n  {emoji} {agent_key} → #{ch_id} working on: {task['task'][:50]}", flush=True)
            reply = call_agent(client, agent_key, _task_prompt(agent_key, dept, task["task"], proj_ctx, history),
                               max_tokens=500)
            if reply and len(reply.strip()) > 20:
                write_channel_reply(ch_id, agent_key, dept, emoji, reply.strip())
                mark_task_done(ch_id, task["task"], agent_key)
                log[f"{agent_key}::{ch_id}"] = datetime.now().isoformat()
                print(f"  ✅ Task report → #{ch_id}")
                posted += 1
                handle_agent_mentions(ch_id, reply, agent_key)
        else:
            # ── spontaneous status update, opinion or question ──
            print(f"\n  {emoji} {agent_key} → #{ch_id} posting...", flush=True)
            reply = call_agent(client, agent_key, _spontaneous_prompt(agent_key, dept, ch_id, proj_ctx, history),
                               max_tokens=300)
            if reply and len(reply.strip()) > 10:
                write_channel_reply(ch_id, agent_key, dept, emoji, reply.strip())
                log[f"{agent_key}::{ch_id}"] = datetime.now().isoformat()
                print(f"  ✅ Posted in #{ch_id}")
                posted += 1
                handle_agent_mentions(ch_id, reply, agent_key)

    save_proactive_log(log)
    print(f"\n  📤 {posted} post(s)\n{'='*60}\n")
    update_heartbeat(posted, source="proactive")


# ── PDCA ──────────────────────────────────────────────────────────────────────

def load_pdca_log() -> dict:
    return read_json(config.PDCA_LOG, {})


def save_pdca_log(log: dict):
    config.PDCA_LOG.parent.mkdir(parents=True, exist_ok=True)
    write_json(config.PDCA_LOG, log)


def can_run_pdca(log: dict, channel_id: str) -> bool:
    elapsed = _hours_since(log.get(channel_id))
    return elapsed is None or elapsed >= PDCA_INTERVAL_HOURS


def _pdca_prompt(ch_id, brief, tasks_content, history) -> str:
    return (
        f"You are the PM of project \"{ch_id}\".\n"
        f"Using the information below, run a PDCA cycle on your own and post a progress review in the channel.\n\n"
        + (f"[Project overview]\n{brief}\n\n" if brief else "")
        + (f"[Current tasks]\n{tasks_content}\n\n" if tasks_content else "")
        + (f"[Recent channel conversation]\n{history}\n\n" if history else "")
        + "[Always keep the company-wide revenue goal in mind]\n\n"
        + "Write the PDCA review in this format:\n\n"
        + "**📊 PDCA review**\n"
        + "**Plan**: compared with the original plan and goals\n"
        + "**Do**: what has been done and the progress (be specific)\n"
        + "**Check**: achievement, problems, blockers (with numbers where possible)\n"
        + "**Act**: 2-3 next actions (who does what, specifically)\n\n"
        + "Rules:\n"
        + "- When there is a blocker, propose a solution yourself\n"
        + "- Mention other members with @name for requests\n"
        + "- Mention @CEO only when you need a confirmation\n"
        + "- 180-300 words\n\n"
        + "Return the message body only:"
    )


def cmd_pdca(_args):
    """PDCA cycle for every project: the PM checks and acts, then a weekly summary goes to #general."""
    client = config.make_client()
    log = load_pdca_log()

    project_channels = _project_channels()
    if project_channels is None:
        print("channels.json not found")
        return

    print(f"\n{'='*60}")
    print(f"  🔄 PDCA cycle — checking {len(project_channels)} project(s)")
    print(f"{'='*60}")

    pdca_summaries = []

    for ch in project_channels:
        ch_id = ch["id"]

        if not can_run_pdca(log, ch_id):
            print(f"\n  ⏭ #{ch_id} — already ran in the last 24 hours, skipping")
            continue

        members = channel_members(ch_id)
        if not members:
            print(f"\n  ⚠️ #{ch_id} — no members yet (waiting for kickoff), skipping")
            continue

        proj_dir = config.PROJECTS_DIR / ch_id
        if not proj_dir.exists():
            continue

        print(f"\n  📊 #{ch_id} running PDCA...", flush=True)

        brief = ""
        if (proj_dir / "brief.md").exists():
            brief = (proj_dir / "brief.md").read_text(encoding="utf-8")[:600]
        tasks_content = ""
        if (proj_dir / "tasks.md").exists():
            tasks_content = (proj_dir / "tasks.md").read_text(encoding="utf-8")
        history = recent_messages(ch_id, "channel", n=10)

        pm_key = members[0]  # the first member is the project PM

        pdca_review = call_agent(client, pm_key, _pdca_prompt(ch_id, brief, tasks_content, history), max_tokens=700)
        if pdca_review and len(pdca_review.strip()) > 50:
            dept = AGENTS[pm_key]["department"]
            emoji = DEPT_EMOJI.get(dept, "📋")
            write_channel_reply(ch_id, pm_key, dept, emoji, pdca_review.strip())
            print(f"  ✅ #{ch_id} PDCA review posted")

            # Blockers: pull in the members the review mentions.
            if any(kw in pdca_review for kw in BLOCKER_KEYWORDS):
                handle_agent_mentions(ch_id, pdca_review, pm_key)

            pdca_summaries.append({"id": ch_id, "summary": pdca_review[:120].replace("\n", " ")})
            log[ch_id] = datetime.now().isoformat()

        time.sleep(0.5)

    # Post a summary of every project to #general as the weekly report.
    if pdca_summaries:
        summary_lines = "\n".join(f"- **#{s['id']}**: {s['summary']}..." for s in pdca_summaries)
        weekly_report = (
            f"## 📈 Weekly PDCA report — {datetime.now().strftime('%Y/%m/%d %H:%M')}\n\n"
            f"Results of each project's PDCA review.\n\n"
            f"{summary_lines}\n\n"
            f"**Company goal**: every team runs its own PDCA cycle toward the company-wide revenue goal.\n"
            f"See each project channel for details."
        )
        write_channel_reply("general", "Morgan", "PM", "📋", weekly_report)
        print("\n  📣 Posted the weekly PDCA summary in #general")

    save_pdca_log(log)
    print(f"\n{'='*60}")
    print(f"  ✅ PDCA done — {len(pdca_summaries)} project(s)")
    print(f"{'='*60}\n")
