"""Learning loops: CEO feedback, CEO preferences, project notes, task lessons, reflection.

Each helper asks the model a small JSON question and stores the answer through
context.py (feedback/, memory/, reflection/) or the project's notes.md.
"""
import json
from datetime import datetime

import config
from context import load_agent_feedback, load_reflection, save_agent_feedback, save_ceo_memory_entry, save_reflection
from llm import ask_json, response_text
from roster import AGENTS
from storage import atomic_write

# The model answers this when there is nothing to record. The Japanese form is still
# accepted because the agents may answer in Japanese (COMPANY_LANG=ja).
NOTHING_MARKERS = ("NONE", "なし")


def detect_feedback(client, ceo_message: str, channel_id: str | None):
    """If the CEO's message corrects the last agent reply in the channel, save it as feedback."""
    if not channel_id or not ceo_message.strip():
        return
    try:
        msg_file = config.CHANNELS_DIR / channel_id / "messages.json"
        if not msg_file.exists():
            return
        msgs = json.loads(msg_file.read_text(encoding="utf-8"))
    except Exception:
        return

    # Only when the previous message came from an agent.
    last_agent_msg = next((m for m in reversed(msgs) if m.get("role") == "agent"), None)
    if not last_agent_msg:
        return
    last_agent = last_agent_msg.get("author", "") or last_agent_msg.get("agent", "")
    last_content = last_agent_msg.get("content", "")
    if not last_agent or last_agent not in AGENTS:
        return

    detect_prompt = (
        f"Decide whether the CEO's message is a correction of, or feedback on, the agent's previous reply.\n\n"
        f"[{last_agent}'s previous reply]\n\"{last_content[:300]}\"\n\n"
        f"[The CEO's new message]\n\"{ceo_message[:300]}\"\n\n"
        f"If it is feedback, extract the lesson {last_agent} should apply from now on, in 1-2 sentences.\n"
        f"If it is not feedback (an ordinary new instruction, small talk, ...), set is_feedback to false.\n"
        f"Reply with JSON only:\n"
        f'{{"is_feedback": true|false, "lesson": "the lesson (only when is_feedback is true)"}}'
    )
    try:
        result = ask_json(client, detect_prompt, max_tokens=200)
        if result is None:
            return
        if result.get("is_feedback") and result.get("lesson"):
            save_agent_feedback(last_agent, result["lesson"], ceo_message[:80])
            print(f"  💡 [{last_agent}] Feedback saved: {result['lesson'][:60]}")
    except Exception as e:
        print(f"  [Feedback detection error: {e}]")


def detect_ceo_memory(client, ceo_message: str):
    """Save CEO principles and preferences that every staff member should remember."""
    if not ceo_message.strip():
        return
    detect_prompt = (
        f"From the CEO's message, extract any lasting principle, preference or policy that all staff "
        f"should remember from now on.\n"
        f"Examples: reusable rules like \"keep replies short\", \"always watch costs\", \"reply in Japanese\".\n"
        f"Do not include one-off instructions (\"just this once, do X\").\n"
        f"If there is nothing to learn, set has_lesson to false.\n\n"
        f"CEO message: \"{ceo_message[:300]}\"\n\n"
        f"Reply with JSON only:\n"
        f'{{"has_lesson": true|false, "lesson": "what to remember (only when has_lesson is true)"}}'
    )
    try:
        result = ask_json(client, detect_prompt, max_tokens=150)
        if result is None:
            return
        if result.get("has_lesson") and result.get("lesson"):
            save_ceo_memory_entry(result["lesson"])
            print(f"  🧠 [CEO memory] Saved: {result['lesson'][:60]}")
    except Exception as e:
        print(f"  [CEO memory detection error: {e}]")


def save_project_notes(client, channel_id: str, ceo_message: str, agent_key: str):
    """Append project-specific facts from the CEO's message to the project's notes.md."""
    proj_dir = config.PROJECTS_DIR / channel_id
    if not proj_dir.exists():
        return

    notes_file = proj_dir / "notes.md"
    existing = notes_file.read_text(encoding="utf-8").strip() if notes_file.exists() else ""

    extract_prompt = (
        f"From the CEO's message below, extract anything worth recording for the project: "
        f"upcoming tasks, policies, constraints or other important points.\n"
        f"If there is nothing new worth recording, reply with just \"{NOTHING_MARKERS[0]}\".\n"
        f"Otherwise reply with a bullet list (- ...).\n\n"
        f"CEO message: {ceo_message[:500]}"
    )
    try:
        resp = client.messages.create(
            model=config.MODEL, max_tokens=200,
            messages=[{"role": "user", "content": extract_prompt}]
        )
        extracted = response_text(resp)
        if extracted and extracted not in NOTHING_MARKERS and len(extracted) > 5:
            ts = datetime.now().strftime("%Y-%m-%d %H:%M")
            new_entry = f"\n## {ts} (CEO instruction)\n{extracted}\n"
            atomic_write(notes_file, (existing + new_entry) if existing else new_entry.strip())
            print(f"  📝 Saved notes to #{channel_id}/notes.md")
    except Exception as e:
        print(f"  [notes save error: {e}]")


def auto_learn_from_task(client, agent_key: str, task_desc: str, full_text: str,
                         changed_files: list[str]):
    """
    After a task, extract a lesson the agent can reuse and save it as feedback.
    Trivial tasks (short output) are skipped to keep the cost down.
    """
    if not full_text or len(full_text) < 100:
        return
    files_str = ", ".join(changed_files[:5]) if changed_files else "none"
    prompt = (
        f"Agent \"{agent_key}\" finished the task below.\n\n"
        f"[Task] {task_desc[:200]}\n"
        f"[Changed files] {files_str}\n"
        f"[Result (excerpt)] {full_text[:500]}\n\n"
        f"Extract, in one sentence, a lesson {agent_key} can apply to future tasks.\n"
        f"If there is no reusable lesson, set has_lesson to false.\n"
        f"Reply with JSON only:\n"
        f'{{"has_lesson": true|false, "lesson": "the lesson (only when has_lesson is true)"}}'
    )
    try:
        result = ask_json(client, prompt, max_tokens=150)
        if result is None:
            return
        if result.get("has_lesson") and result.get("lesson"):
            save_agent_feedback(agent_key, result["lesson"], task_desc[:80])
            print(f"  🧠 [{agent_key}] Learned: {result['lesson'][:60]}")
    except Exception as e:
        print(f"  [Auto-learning error: {e}]")


def trigger_reflection(client, agent_key: str):
    """
    Called every REFLECTION_TASK_THRESHOLD finished tasks (context.py). Looks back at
    recent feedback and tasks, generates higher-level insights and saves them to
    reflection/{agent_key}.md. Modelled on the reflection loop of Stanford's
    "Generative Agents".
    """
    existing_feedback = load_agent_feedback(agent_key)
    existing_reflect = load_reflection(agent_key)

    # The agent's last 10 finished tasks from the task stack.
    recent_tasks = ""
    try:
        stack = json.loads(config.TASK_STACK_FILE.read_text(encoding="utf-8"))
        done = [
            t for t in stack.get("tasks", {}).values()
            if t.get("agent") == agent_key and t.get("status") == "done"
        ]
        done.sort(key=lambda t: t.get("completed_at", ""), reverse=True)
        recent_tasks = "\n".join(
            f"- {t.get('channel','')} / {(t.get('completed_at') or '')[:10]}"
            for t in done[:10]
        )
    except Exception:
        pass

    prompt = (
        f"You are {agent_key}.\n\n"
        f"[Your last 10 finished tasks]\n{recent_tasks or '(none recorded)'}\n\n"
        f"[Feedback from the CEO (excerpt)]\n{existing_feedback[:600] or '(none)'}\n\n"
        f"[Your previous insights]\n{existing_reflect[-400:] if existing_reflect else '(none)'}\n\n"
        f"Based on this, generate 3-5 higher-level insights you can apply to future work.\n"
        f"Not a repeat of the feedback: patterns and principles.\n"
        f"Reply with JSON only:\n"
        f'{{"insights": ["insight 1", "insight 2", "insight 3"]}}'
    )
    try:
        result = ask_json(client, prompt, max_tokens=400)
        if result is None:
            return
        insights = result.get("insights", [])
        if insights:
            save_reflection(agent_key, insights)
            print(f"  🔮 [{agent_key}] Reflection done: saved {len(insights)} insight(s)")
            for ins in insights:
                print(f"     → {ins[:60]}")
    except Exception as e:
        print(f"  [Reflection error: {e}]")
