"""Who handles a message: channel membership, PM assignment prompt, chat-vs-task triage.

channels.json is the single source of truth for membership, like a group chat:
someone who is not in the channel cannot reply in it.
"""
import json

import config
from llm import response_text
from roster import AGENTS, dept_label


def resolve_agent(name: str) -> str | None:
    """Roster key for an exact or partial name ("Rile" -> "Riley"), or None."""
    if name in AGENTS:
        return name
    return next((k for k in AGENTS if name in k), None)


def agent_line(key: str) -> str:
    """'- Alex (Engineering)' — one line of a staff list in a prompt."""
    return f"- {key} ({dept_label(AGENTS[key]['department'])})"


def staff_list(keys=None) -> str:
    return "\n".join(agent_line(k) for k in (AGENTS if keys is None else keys) if k in AGENTS)


def agent_workload() -> dict:
    """Agent key -> number of projects the agent is a member of."""
    load = {k: 0 for k in AGENTS}
    try:
        for mf in config.PROJECTS_DIR.glob("*/members.json"):
            for m in json.loads(mf.read_text(encoding="utf-8")):
                if m in load:
                    load[m] += 1
    except Exception:
        pass
    return load


def _find_channel(channel_id: str):
    chs = json.loads((config.CHANNELS_DIR / "channels.json").read_text(encoding="utf-8"))
    return next((c for c in chs if c["id"] == channel_id), None)


def is_project_channel(channel_id: str) -> bool:
    try:
        ch = _find_channel(channel_id)
        return ch is not None and ch.get("type") == "project"
    except Exception:
        return False


def channel_members(channel_id: str) -> list:
    """
    The agents allowed to reply in a channel, from channels.json "members":
    - ["all"], or an unknown channel -> every agent (general / escalations)
    - a list of names -> only those agents (project / custom channels)
    - [] -> nobody (a project before its kickoff has no members yet)
    """
    try:
        ch = _find_channel(channel_id)
        if ch is None:
            return list(AGENTS.keys())
        members = ch.get("members", ["all"])
        if members == ["all"]:
            return list(AGENTS.keys())
        if not members:
            return []  # before kickoff: no members, nobody replies
        return [m for m in members if m in AGENTS]
    except Exception:
        return list(AGENTS.keys())


# ── PM assignment prompt (shared by dispatch and auto-delegation) ─────────────

PM_EXPERTISE_HINT = (
    "- Shell scripts, Bash, file operations, servers, deployment, Docker -> Kai (Infrastructure)\n"
    "- Code, APIs, bug fixes -> Alex, Drew (Engineering)\n"
    "- Research, investigation, information gathering -> Riley, Quinn (Research)\n"
    "- Personal paperwork, everyday errands, arrangements -> Sky, Rowan (Personal Support)\n"
    "- Number crunching, data cleanup -> Casey, Avery (Data Analytics)\n"
    "- Contracts, legal risk -> Logan, Emery (Legal)\n"
    "- Costs, expenses -> Parker, Reese (Finance)\n"
    "- Sales, proposals -> Sam, Jordan (Marketing)\n"
    "- Schedules, progress tracking -> Morgan, Taylor (PM)\n"
)
PM_ASSIGN_INSTRUCTION = "Read the task request below and pick the single best person to handle it."
CANDIDATES_ALL = "Staff"
CANDIDATES_CHANNEL = "Members of this channel (you must pick one of them)"


def build_pm_assign_prompt(task_content: str, member_list_str: str, candidate_label: str) -> str:
    return (
        f"{PM_ASSIGN_INSTRUCTION}\n\n"
        f"[Task]\n{task_content}\n\n"
        f"[{candidate_label}]\n{member_list_str}\n\n"
        f"[Areas of expertise (guide)]\n{PM_EXPERTISE_HINT}\n"
        f"Reply with this JSON only:\n"
        f'{{"agent": "staff name", "reason": "why (max 15 words)"}}'
    )


# ── chat vs. real work ────────────────────────────────────────────────────────

CLASSIFY_INSTRUCTION = "Classify the CEO's message."


def classify_message(client, raw_msg: str, proj_ctx: str = "") -> str:
    """
    "task" = needs real tool use (create/update files, write code, research and save results).
    "chat" = can be answered in conversation (questions, opinions, confirmations, status).
    Falls back to "chat" (the safe side) when classification fails.
    """
    ctx_hint = f"\n\nContext: {proj_ctx[:200]}" if proj_ctx else ""
    prompt = (
        f"{CLASSIFY_INSTRUCTION}{ctx_hint}\n\n"
        f"Message: \"{raw_msg[:300]}\"\n\n"
        f"- task: work that really needs file operations or web search plus saving, such as creating "
        f"or updating files, writing code, researching and saving the results, or writing an analysis report\n"
        f"- chat: anything finished in conversation: answers, opinions, confirmations, small talk, status checks\n\n"
        f"Reply with one word only, \"task\" or \"chat\":"
    )
    try:
        resp = client.messages.create(
            model=config.MODEL, max_tokens=10,
            messages=[{"role": "user", "content": prompt}]
        )
        text = response_text(resp).lower() or "chat"
        mode = "task" if "task" in text else "chat"
        print(f"  🔍 Classified as {mode} (\"{raw_msg[:50]}\")")
        return mode
    except Exception:
        return "chat"
