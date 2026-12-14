"""`dispatch`: read every inbox, decide who handles each message, and run it.

Flow per inbox file:
  metadata (channel / DM / project / direct assignee) -> dependency check ->
  learn from the CEO's message -> project kickoff, @all broadcast, or one assignee
  (direct, or chosen by the PM) -> chat reply or real work through the Agent SDK ->
  escalation / delegation checks -> processed/.
Mentions in replies queue new inbox files, which are picked up in the same run.
"""
import json
import re
import time
from dataclasses import dataclass

import config
from config import (MARK_ATTACHMENTS, MARK_CHANNEL, MARK_DEPTH, MARK_DIRECT, MARK_DM_TARGET,
                    MARK_PROJECT)
from context import REFLECTION_TASK_THRESHOLD, get_reflection_task_count, record_collaboration
from escalation import (auto_delegate_if_out_of_scope, detect_escalation_in_reply, detect_info_shortage,
                        process_escalations)
from learning import auto_learn_from_task, detect_ceo_memory, detect_feedback, save_project_notes, \
    trigger_reflection
from llm import call_agent, extract_json, stream_text
from messaging import (handle_agent_mentions, load_attachments, project_context, recent_messages,
                       write_channel_reply, write_chat_reply, write_dm_reply)
from projects import run_project_kickoff
from roster import AGENTS, DEPT_EMOJI, dept_label
from routing import (CANDIDATES_ALL, CANDIDATES_CHANNEL, build_pm_assign_prompt, channel_members,
                     classify_message, is_project_channel, resolve_agent, staff_list)
from storage import (check_deps, cross_channel_context, log_agent_exchange, mark_processed, stack_complete,
                     stack_register, update_heartbeat, workspace_path)

METADATA_RE = re.compile(r'【[^】]+】\n?')   # any inbox metadata line (see config.MARK_*)
TASK_ACCEPTED_MSG = "On it! I'm starting the work and will report back when it's done."


def _meta(content: str, marker: str) -> str | None:
    m = re.search(rf'【{marker}: (.+?)】', content)
    return m.group(1).strip() if m else None


@dataclass
class TaskMeta:
    channel_id: str | None
    project_name: str | None
    dm_target: str | None
    direct_target: str | None
    attachments_json: str | None
    depth: int
    raw_msg: str                      # the message without metadata lines


def parse_task_metadata(content: str) -> TaskMeta:
    depth = re.search(rf'【{MARK_DEPTH}: (\d+)】', content)
    att = re.search(rf'【{MARK_ATTACHMENTS}: (.+?)】', content)
    return TaskMeta(
        channel_id=_meta(content, MARK_CHANNEL),
        project_name=_meta(content, MARK_PROJECT),
        dm_target=_meta(content, MARK_DM_TARGET),
        direct_target=_meta(content, MARK_DIRECT),
        attachments_json=att.group(1) if att else None,
        depth=int(depth.group(1)) if depth else 0,
        raw_msg=METADATA_RE.sub('', content).strip(),
    )


def _load_task_attachments(meta: TaskMeta) -> tuple[str, list]:
    if not meta.attachments_json:
        return "", []
    try:
        attachment_list = json.loads(meta.attachments_json)
        text_ctx, images = load_attachments(attachment_list)
        if text_ctx:
            print(f"  📎 Read {len(attachment_list)} attachment(s)")
        return text_ctx, images
    except Exception as e:
        print(f"  [Attachment error: {e}]")
        return "", []


# ── who answers ───────────────────────────────────────────────────────────────

def _reply_to_all(client, task_file, channel_id: str, raw_msg: str):
    """@all: every channel member replies (channels.json is the source of truth)."""
    all_members = channel_members(channel_id)
    if not all_members:
        print(f"  ⚠️ #{channel_id} has no members yet; cannot answer @all (waiting for kickoff)")
        mark_processed(task_file)
        return

    print(f"  → @all: sending to all {len(all_members)} members: {', '.join(all_members)}")
    history = recent_messages(channel_id, "channel")
    proj_ctx = project_context(channel_id)

    # Several members answering in the same channel strengthens their relationships.
    for i, a in enumerate(all_members):
        for b in all_members[i+1:]:
            record_collaboration(a, b)

    for member_key in all_members:
        time.sleep(0.3)  # space out the posts
        m_dept = AGENTS[member_key]["department"]
        m_emoji = DEPT_EMOJI.get(m_dept, "🤖")
        prompt_parts = []
        if proj_ctx:
            prompt_parts.append(f"[Project info]\n{proj_ctx}")
        if history:
            prompt_parts.append(f"[Recent conversation]\n{history}")
        prompt_parts.append(
            f"The CEO sent a message to @all:\n\n"
            f"\"{raw_msg}\"\n\n"
            f"Reply from the point of view of your team ({dept_label(m_dept)}).\n"
            f"Keep it short, about 60-120 words. Mention @CEO if you have a question."
        )
        reply = call_agent(client, member_key, "\n\n".join(prompt_parts), max_tokens=400)
        if reply:
            write_channel_reply(channel_id, member_key, m_dept, m_emoji, reply)
            print(f"    ✅ {member_key} → replied in #{channel_id}")

    save_project_notes(client, channel_id, raw_msg, "all")
    mark_processed(task_file)


def _pick_direct(task_file, meta: TaskMeta):
    """Direct assignment or DM: no PM. Returns (agent, reason) or None when the file was handled."""
    raw_target = meta.direct_target or meta.dm_target
    assigned_agent = resolve_agent(raw_target)
    if assigned_agent is None:
        print(f"  [Direct assignment error: {raw_target} not found]")
        mark_processed(task_file)
        return None
    if meta.channel_id:
        eligible = channel_members(meta.channel_id)
        if not eligible:
            print(f"  ⚠️ #{meta.channel_id} has no members; cannot reply (waiting for kickoff)")
            mark_processed(task_file)
            return None
        if assigned_agent not in eligible:
            print(f"  ⚠️ {assigned_agent} is not a member of #{meta.channel_id}; cannot reply")
            mark_processed(task_file)
            return None
    return assigned_agent, "direct assignment (PM skipped)"


def _pick_by_pm(client, task_file, task_content: str, meta: TaskMeta):
    """The PM (Morgan) picks the assignee, from the channel members only when there is a channel.

    Returns (agent, reason), or None when the file was handled or must stay in the inbox.
    """
    channel_id = meta.channel_id
    if channel_id:
        eligible = channel_members(channel_id)
        if not eligible:
            print(f"  ⚠️ #{channel_id} has no members; cannot reply (waiting for kickoff)")
            mark_processed(task_file)
            return None
        pm_prompt = build_pm_assign_prompt(task_content, staff_list(eligible), CANDIDATES_CHANNEL)
    else:
        pm_prompt = build_pm_assign_prompt(task_content, staff_list(), CANDIDATES_ALL)
    print("\n📋 Morgan (PM) is choosing an assignee...", flush=True)
    try:
        pm_response = stream_text(client, AGENTS["Morgan"]["system_prompt"], pm_prompt, max_tokens=150)
    except Exception as e:
        print(f"[PM error: {e}]")
        return None  # left in the inbox for the next run

    try:
        decision = extract_json(pm_response)
        if decision is None:
            raise ValueError("no JSON found")
        assigned_agent = decision.get("agent", "").strip()
        reason = decision.get("reason", "")
    except Exception as e:
        print(f"  [Could not parse the assignment: {e}]")
        assigned_agent, reason = None, "parse failed"

    # Normalise partial names.
    if assigned_agent and assigned_agent not in AGENTS:
        assigned_agent = resolve_agent(assigned_agent)

    # Someone outside the channel: fall back to the first channel member.
    if channel_id:
        eligible = channel_members(channel_id)
        if assigned_agent not in eligible:
            assigned_agent = eligible[0] if eligible else None
            reason += " (fell back to a channel member)"

    if not assigned_agent:
        print("  [Assignment failed: no assignee could be chosen]")
        mark_processed(task_file)
        return None
    return assigned_agent, reason


# ── doing the work ────────────────────────────────────────────────────────────

def _run_channel_task(client, run_agent_task, agent, dept, emoji, meta, raw_msg, cross_ctx, proj_ctx,
                      history, att_text_ctx):
    """Real work through the Agent SDK (file edits, code, research), then report in the channel."""
    channel_id = meta.channel_id
    write_channel_reply(channel_id, agent, dept, emoji, TASK_ACCEPTED_MSG)

    sdk_parts = [p for p in (
        cross_ctx,
        f"[Project info]\n{proj_ctx}" if proj_ctx else "",
        f"[Recent conversation]\n{history}" if history else "",
        f"[Attachments]\n{att_text_ctx}" if att_text_ctx else "",
    ) if p]
    sdk_parts.append(f"[CEO instruction]\n{raw_msg}")

    # cwd: the linked workspace if any, else the project folder, else projects/.
    ws_path = workspace_path(channel_id)
    if ws_path:
        cwd = str(ws_path)
    elif (config.PROJECTS_DIR / channel_id).exists():
        cwd = str(config.PROJECTS_DIR / channel_id)
    else:
        cwd = str(config.PROJECTS_DIR)

    result = run_agent_task(agent, "\n\n".join(sdk_parts), cwd=cwd)

    if result.full_text:
        summary = result.full_text[:2500]
        if result.changed_files:
            files_str = "\n".join(f"- `{f}`" for f in result.changed_files[:10])
            summary += f"\n\n**Files changed or created:**\n{files_str}"
        if result.is_error:
            summary = f"⚠️ An error occurred during the work.\n\n{summary}"
        write_channel_reply(channel_id, agent, dept, emoji, summary)
        print(f"  ✅ Agent SDK task done → posted the result in #{channel_id}")

    if not result.is_error:
        auto_learn_from_task(client, agent, raw_msg, result.full_text, result.changed_files)
        save_project_notes(client, channel_id, raw_msg, agent)


def _run_chat_reply(client, task_file, agent, dept, emoji, meta, raw_msg, cross_ctx, proj_ctx, history,
                    att_text_ctx, att_images):
    """Conversation mode: an immediate reply without tools."""
    channel_id, dm_target, project_name = meta.channel_id, meta.dm_target, meta.project_name
    prompt_parts = [p for p in (
        cross_ctx,
        f"[Project info for this channel]\n{proj_ctx}" if proj_ctx else "",
        f"[Recent conversation]\n{history}" if history else "",
        f"[Attachments]\n{att_text_ctx}" if att_text_ctx else "",
    ) if p]
    prompt_parts.append(
        f"The CEO sent you a message:\n\n"
        f"\"{raw_msg}\"\n\n"
        f"Reply naturally, in character and from your expertise, taking the project's situation into account.\n"
        f"Mention team members with @name when you need their help.\n"
        f"Write @CEO when you need the CEO's confirmation or approval."
    )
    reply_text = call_agent(client, agent, "\n\n".join(prompt_parts), max_tokens=600,
                            images=att_images if att_images else None)

    if channel_id and raw_msg:
        save_project_notes(client, channel_id, raw_msg, agent)

    if reply_text:
        delegated = auto_delegate_if_out_of_scope(client, agent, reply_text, raw_msg, channel_id, dm_target)
        if not delegated:
            detect_escalation_in_reply(agent, reply_text)
        # Missing information -> question list for the CEO.
        detect_info_shortage(agent, reply_text, task_file.name, project_name)
        if channel_id:
            write_channel_reply(channel_id, agent, dept, emoji, reply_text)
            print(f"  💬 Replied in #{channel_id}")
        elif dm_target:
            write_dm_reply(agent, dept, reply_text)
            print(f"  💬 Replied in the DM with {agent}")
        elif project_name:
            write_chat_reply(project_name, agent, dept, reply_text)
            print(f"  💬 Replied in the {project_name} chat")

    if channel_id and reply_text and meta.depth == 0:
        handle_agent_mentions(channel_id, reply_text, agent)


def _execute(client, run_agent_task, task_file, task_content, meta, agent, att_text_ctx, att_images):
    dept = AGENTS[agent]["department"]
    emoji = DEPT_EMOJI.get(dept, "🤖")
    channel_id, dm_target = meta.channel_id, meta.dm_target

    if channel_id or dm_target or meta.project_name:   # a message from the UI
        raw_msg = meta.raw_msg
        history = recent_messages(channel_id, "channel") if channel_id \
            else recent_messages(agent, "dm") if dm_target else ""
        proj_ctx = project_context(channel_id) if channel_id else ""
        # Shared memory: log the CEO's message and fetch what the agent said elsewhere.
        cur_src = channel_id if channel_id else f"dm:{agent}"
        log_agent_exchange(agent, cur_src, "ceo", raw_msg)
        cross_ctx = cross_channel_context(agent, cur_src)

        if classify_message(client, raw_msg, proj_ctx) == "task" and channel_id:
            _run_channel_task(client, run_agent_task, agent, dept, emoji, meta, raw_msg, cross_ctx,
                              proj_ctx, history, att_text_ctx)
        else:
            _run_chat_reply(client, task_file, agent, dept, emoji, meta, raw_msg, cross_ctx, proj_ctx,
                            history, att_text_ctx, att_images)
    else:
        # Pure task mode (CLI, no channel).
        result = run_agent_task(agent, task_content)
        if result.full_text and not result.is_error:
            print("  ✅ Task done")
            auto_learn_from_task(client, agent, task_content, result.full_text, result.changed_files)


def _process_file(client, run_agent_task, task_file, task_content, tasks_files, known_files):
    meta = parse_task_metadata(task_content)
    att_text_ctx, att_images = _load_task_attachments(meta)

    if not check_deps(task_file.name, task_content):
        return  # dependency not done: leave it in the inbox

    raw_msg = meta.raw_msg
    detect_feedback(client, raw_msg, meta.channel_id)
    detect_ceo_memory(client, raw_msg)

    # Project kickoff: first CEO post in a project channel without brief.md and without members.
    # A channel whose members were assigned by hand goes through the normal flow instead.
    channel_id = meta.channel_id
    if (channel_id
            and is_project_channel(channel_id)
            and not (config.PROJECTS_DIR / channel_id / "brief.md").exists()
            and raw_msg
            and not channel_members(channel_id)):
        run_project_kickoff(client, channel_id, raw_msg)
        mark_processed(task_file)
        return

    if channel_id and re.search(r'@all\b', raw_msg, re.IGNORECASE):
        _reply_to_all(client, task_file, channel_id, raw_msg)
        return

    picked = (_pick_direct(task_file, meta) if (meta.direct_target or meta.dm_target)
              else _pick_by_pm(client, task_file, task_content, meta))
    if picked is None:
        return
    agent, reason = picked

    dept = AGENTS[agent]["department"]
    print(f"  → {DEPT_EMOJI.get(dept, '🏢')} assigned to {agent} ({dept_label(dept)}): {reason}")

    stack_register(task_file.name, agent, channel_id, status="running")

    # Working in the same channel strengthens the relationship with every member.
    if channel_id:
        for colleague in channel_members(channel_id):
            if colleague != agent:
                record_collaboration(agent, colleague)

    try:
        _execute(client, run_agent_task, task_file, task_content, meta, agent, att_text_ctx, att_images)
        stack_complete(task_file.name, success=True)

        # Reflection every REFLECTION_TASK_THRESHOLD finished tasks.
        if get_reflection_task_count(agent) >= REFLECTION_TASK_THRESHOLD:
            trigger_reflection(client, agent)

        mark_processed(task_file)

        # Mention chains: queue the files added to ROOT_INBOX while this task ran.
        for new in sorted(config.ROOT_INBOX.glob("*.txt")):
            if new not in known_files:
                tasks_files.append(new)
                known_files.add(new)
                print(f"  🔗 Queued chained task: {new.name}")

    except Exception as e:
        stack_complete(task_file.name, success=False)
        print(f"  [Run error: {e}]")
        print("  (the file stays in the inbox)")


def cmd_dispatch(_args):
    try:
        from agent_runner import run_agent_task
    except ImportError as e:
        print(f"Error: could not import agent_runner: {e}")
        return

    config.INBOX_DIR.mkdir(exist_ok=True)
    config.PROCESSED_DIR.mkdir(exist_ok=True)
    config.ROOT_INBOX.mkdir(parents=True, exist_ok=True)
    config.PROJECTS_INBOX.mkdir(parents=True, exist_ok=True)

    # .txt files from every inbox, CEO instructions first. A list, so chained tasks can be appended.
    tasks_files = list(
        sorted(config.ROOT_INBOX.glob("*.txt")) +
        sorted(config.INBOX_DIR.glob("*.txt")) +
        sorted(config.PROJECTS_INBOX.glob("*.txt"))
    )
    known_files: set = set(tasks_files)  # no duplicates when appending
    if not tasks_files:
        print("\n📥 The inbox is empty.")
        print(f"   Put .txt files in {config.INBOX_DIR}.\n")
        return

    print(f"\n{'='*60}")
    print(f"  📥 Processing the inbox — {len(tasks_files)} file(s)")
    print(f"{'='*60}")

    client = config.make_client()

    for task_file in tasks_files:
        # A chained task may already have been moved to processed/.
        if not task_file.exists():
            continue
        task_content = task_file.read_text(encoding="utf-8").strip()
        if not task_content or task_content.startswith("#"):
            continue

        print(f"\n📄 {task_file.name}")
        print(f"   Content: {task_content[:80]}{'...' if len(task_content)>80 else ''}")
        print("─"*60)
        _process_file(client, run_agent_task, task_file, task_content, tasks_files, known_files)

    print(f"\n{'='*60}")
    print("  ✅ Inbox processed")
    print(f"{'='*60}\n")

    update_heartbeat(len(tasks_files), source="dispatch")
    process_escalations(client)
