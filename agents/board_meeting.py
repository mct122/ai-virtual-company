"""
AI Virtual Company — board meeting of AI executives (Claude Agent SDK, or a local model via Ollama).

The CEO gives an instruction -> the COO sets the agenda -> the CTO, CMO and CFO give
their opinions in parallel -> the COO merges them into one plan -> the PM turns it
into a WBS -> optionally, the execution team (secretary, engineer, researcher, QA)
states how they will carry it out.
"""

import datetime
import os
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal

import anyio
import anyio.to_thread
from claude_agent_sdk import ClaudeAgentOptions, ResultMessage, query

from agents import llm_provider
from agents.meeting_router import describe as describe_route, suggest_route
from agents.personas import AGENTS, is_ja

EXECUTIVES = ("cto", "cmo", "cfo")
EXECUTION_ROLES = ("secretary", "engineer", "researcher", "qa")
EXIT_WORDS = ("exit", "quit", "終了")  # "終了" = "quit" for Japanese-speaking users

# Per-agent time limit for the parallel steps (executives and execution team), in seconds.
# One slow agent no longer stalls the meeting: its answer is replaced by a note and the
# others go on. 0 or a negative value turns the limit off. With LLM_PROVIDER=ollama there is
# no default limit: on a CPU-only machine one local call can take several minutes (the
# recorded local meetings took about 17-22 minutes for 6 calls), so set the variable yourself.
AGENT_TIMEOUT_ENV = "BOARD_AGENT_TIMEOUT_S"
DEFAULT_AGENT_TIMEOUT_S = 180.0


# Live state of each agent in a parallel step (issue #35, part of #34). A listener gets
# (agent_key, state) when the agent's call starts ("working") and when it ends:
# "done", "no_answer" (the time limit ran out) or "error" (the call raised; the error
# still propagates as before). With no listener nothing changes.
AgentState = Literal["working", "done", "no_answer", "error"]
StateListener = Callable[[str, AgentState], None]
FINAL_STATES: tuple[AgentState, ...] = ("done", "no_answer", "error")


@dataclass
class StateLog:
    """A listener that keeps every state change with the seconds since it was created.

    Pass it as ``on_state`` and read ``events`` or ``current()`` from the CLI or the UI.
    """
    events: list[tuple[str, AgentState, float]] = field(default_factory=list)
    started: float = field(default_factory=time.monotonic)

    def __call__(self, agent_key: str, state: AgentState) -> None:
        self.events.append((agent_key, state, round(time.monotonic() - self.started, 3)))

    def current(self) -> dict[str, AgentState]:
        """The latest state of each agent seen so far."""
        return {key: state for key, state, _ in self.events}

    def stalled(self) -> list[str]:
        """Agents still working: the ones to look at while a step runs."""
        return [key for key, state in self.current().items() if state == "working"]


# One line per state change for the CLI (issue #36, part of #34). The seconds are counted
# from that agent's own "working", so "no answer after 180 s" matches the time limit.
STATE_TEXT: dict[str, dict[AgentState, str]] = {
    "en": {"working": "working...", "done": "answered after {s:g} s",
           "no_answer": "no answer after {s:g} s", "error": "error after {s:g} s"},
    "ja": {"working": "回答を作成中…", "done": "{s:g} 秒で回答",
           "no_answer": "{s:g} 秒たっても回答なし", "error": "{s:g} 秒でエラー"},
}


def state_line(agent_key: str, state: AgentState, seconds: float) -> str:
    """The CLI line for one state change, in COMPANY_LANG (read at call time)."""
    text = STATE_TEXT["ja" if is_ja() else "en"][state].format(s=round(seconds, 1))
    return f"   ⏱ {AGENTS[agent_key]['name']}: {text}"


@dataclass
class StatePrinter(StateLog):
    """A StateLog that also prints each change as it happens (used by ``python main.py``)."""
    printed: list[str] = field(default_factory=list)

    def __call__(self, agent_key: str, state: AgentState) -> None:
        super().__call__(agent_key, state)
        started = next((t for k, s, t in reversed(self.events) if k == agent_key and s == "working"), 0.0)
        line = state_line(agent_key, state, self.events[-1][2] - started)
        self.printed.append(line)
        print(line, flush=True)


def _emit(on_state: StateListener | None, agent_key: str, state: AgentState) -> None:
    if on_state is not None:
        on_state(agent_key, state)


def agent_timeout() -> float | None:
    """Seconds one parallel agent may take (read at call time), or None for no limit."""
    raw = os.environ.get(AGENT_TIMEOUT_ENV, "").strip()
    default = None if llm_provider.provider() == "ollama" else DEFAULT_AGENT_TIMEOUT_S
    try:
        value = float(raw) if raw else default
    except ValueError:
        value = default
    return value if value is not None and value > 0 else None


def no_answer_note(agent_key: str, seconds: float) -> str:
    """The text recorded for an agent that did not answer in time."""
    return (f"[No answer: {AGENTS[agent_key]['name']} did not reply within {seconds:g} s. "
            "Treat this view as missing and say so in the plan.]")


async def call_agent(agent_key: str, prompt: str) -> str:
    """Ask one agent and return its final answer.

    LLM_PROVIDER=ollama sends the call to a free local model (agents/llm_provider.py);
    otherwise the Claude Agent SDK is used. Both return plain text, so the meeting logic is shared.
    """
    if llm_provider.provider() == "ollama":
        # abandon_on_cancel: a timed-out local call stops blocking the meeting.
        result = await anyio.to_thread.run_sync(
            lambda: llm_provider.ollama_chat(AGENTS[agent_key]["personality"], prompt),
            abandon_on_cancel=True)
        return result.text

    result_text = ""
    async for message in query(
        prompt=prompt,
        options=ClaudeAgentOptions(
            system_prompt=AGENTS[agent_key]["personality"],
            allowed_tools=[],
            max_turns=3,
        ),
    ):
        if isinstance(message, ResultMessage):
            result_text = message.result
            break
    return result_text


async def call_agent_limited(agent_key: str, prompt: str,
                             on_state: StateListener | None = None) -> tuple[str, bool]:
    """call_agent with the per-agent time limit. Returns (text, timed_out).

    ``on_state`` hears "working" at the start, then "done", "no_answer" or "error".
    """
    limit = agent_timeout()
    _emit(on_state, agent_key, "working")
    try:
        if limit is None:
            text = await call_agent(agent_key, prompt)
            _emit(on_state, agent_key, "done")
            return text, False
        with anyio.move_on_after(limit):
            text = await call_agent(agent_key, prompt)
            _emit(on_state, agent_key, "done")
            return text, False
    except Exception:
        _emit(on_state, agent_key, "error")
        raise
    _emit(on_state, agent_key, "no_answer")
    return no_answer_note(agent_key, limit), True


def _staff_guide() -> str:
    """Who to assign which kind of work to, for the PM's WBS prompt."""
    a = AGENTS
    return "\n".join([
        f"  - Implementation and development -> {a['engineer']['nickname']} (engineer)",
        f"  - Testing and quality assurance -> {a['qa']['nickname']} (QA)",
        f"  - Market research and competitor analysis -> {a['researcher']['nickname']} (researcher)",
        f"  - Scheduling, email and admin -> {a['secretary']['nickname']} (secretary)",
        f"  - Technical decisions, design and reviews -> {a['cto']['nickname']} (CTO)",
        f"  - Marketing strategy and proposals -> {a['cmo']['nickname']} (CMO)",
        f"  - Income and budget -> {a['cfo']['nickname']} (CFO)",
        f"  - Progress tracking and reporting -> {a['pm']['nickname']} (PM)",
    ])


async def board_meeting(ceo_instruction: str, on_state: StateListener | None = None) -> dict:
    """Run the board meeting and return every contribution.

    ``on_state`` hears each executive's state as it changes (see StateLog).
    """

    print("\n" + "=" * 60)
    print("📋 Board meeting in session...")
    print("=" * 60)

    log = {}

    # ── Step 1: the COO sets the agenda ──
    print(f"\n🎯 [{AGENTS['coo']['name']}] setting the agenda...")
    log["coo_opening"] = await call_agent(
        "coo",
        "The CEO sent the instruction below. Set the agenda for the board meeting and tell each "
        "executive (CTO, CMO, CFO) what you want them to discuss.\n\n"
        f"[CEO instruction]\n{ceo_instruction}",
    )
    print(f"\n{AGENTS['coo']['name']}:\n{log['coo_opening']}")

    # ── Step 2: CTO, CMO and CFO give their opinions in parallel ──
    context = f"Board meeting agenda:\n{log['coo_opening']}\n\nOriginal CEO instruction: {ceo_instruction}"
    print("\n💬 Three executives are preparing their opinions (in parallel)...")

    opinions: dict[str, str] = {}
    timed_out: list[str] = []

    async def collect_opinion(role: str):
        opinions[role], late = await call_agent_limited(
            role,
            "The following is on the board meeting agenda. Give a concrete opinion from your area of "
            f"expertise.\n\n{context}",
            on_state,
        )
        if late:
            timed_out.append(role)

    async with anyio.create_task_group() as tg:
        for role in EXECUTIVES:
            tg.start_soon(collect_opinion, role)

    for role in EXECUTIVES:
        log[f"{role}_opinion"] = opinions[role]
        print(f"\n{AGENTS[role]['name']}:\n{opinions[role]}")
    log["timed_out"] = [role for role in EXECUTIVES if role in timed_out]

    # ── Step 3: the COO merges every opinion into one plan ──
    print(f"\n✅ [{AGENTS['coo']['name']}] merging into a plan...")
    log["final_plan"] = await call_agent(
        "coo",
        f"""Based on this board meeting, write the final execution plan.

[Original CEO instruction]
{ceo_instruction}

[CTO's opinion (technology)]
{log['cto_opinion']}

[CMO's opinion (marketing)]
{log['cmo_opinion']}

[CFO's opinion (finance)]
{log['cfo_opinion']}

Write an execution plan with concrete instructions for each department (engineering, marketing, research, finance, QA, secretary).""",
    )
    print(f"\n{AGENTS['coo']['name']} (final plan):\n{log['final_plan']}")

    # ── Step 4: the PM turns the plan into a WBS ──
    print(f"\n📋 [{AGENTS['pm']['name']}] building the WBS...")
    log["wbs"] = await call_agent(
        "pm",
        f"""Turn the board's final plan into a WBS of tasks.

[Final execution plan]
{log['final_plan']}

[Original CEO instruction]
{ceo_instruction}

Write the WBS like this:
- Large tasks (phases)
  - Medium tasks (department and owner)
    - Small tasks (concrete work)
- Give every task an expected deadline and a priority (high/medium/low)
- Pick owners from:
{_staff_guide()}
- State dependencies between tasks
- At the end, list what should be recorded as knowledge once it is done""",
    )
    print(f"\n{AGENTS['pm']['name']} (WBS):\n{log['wbs']}")

    return log


async def execute_tasks(wbs: str, final_plan: str, on_state: StateListener | None = None) -> dict:
    """Each member of the execution team states how they will carry out their part of the WBS.

    ``on_state`` hears each member's state as it changes (see StateLog).
    """

    print("\n" + "=" * 60)
    print("🚀 Execution phase...")
    print("=" * 60)

    execution_log = {}

    async def execute_role(role: str):
        execution_log[role], _ = await call_agent_limited(
            role,
            f"""The WBS is final. Check the tasks you own and describe your concrete approach, steps and points to watch.

[Final execution plan]
{final_plan}

[Full WBS]
{wbs}

Stick to your own scope and describe concretely how you will proceed.
If you own nothing in this project, answer "No tasks for me in this project".""",
            on_state,
        )
        print(f"\n{AGENTS[role]['name']} (approach):\n{execution_log[role]}")

    print("\n⚙️  The team is planning its work (in parallel)...")
    async with anyio.create_task_group() as tg:
        for role in EXECUTION_ROLES:
            tg.start_soon(execute_role, role)

    # QA drafts the outline of the test specification.
    print(f"\n📝 [{AGENTS['qa']['name']}] drafting the test specification outline...")
    execution_log["test_spec"] = await call_agent(
        "qa",
        f"""Before implementation starts, draft the outline of the test specification.

[Final execution plan]
{final_plan}

[Full WBS]
{wbs}

Use this format:

# Test specification

## Scope
## Test environment
## Test cases
| No. | Viewpoint | What is tested | Input | Expected result | Type (unit/integration/external) | Priority |
|-----|-----------|----------------|-------|-----------------|----------------------------------|----------|

## Coverage goal
## Pass criteria
## Risks and exclusions""",
    )
    print(f"\n{AGENTS['qa']['name']} (test specification outline):\n{execution_log['test_spec']}")

    return execution_log


def save_meeting_log(instruction: str, log: dict, execution_log: dict = None):
    """Save the meeting as Markdown in memory/meetings/."""
    os.makedirs("memory/meetings", exist_ok=True)
    timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    filepath = f"memory/meetings/{timestamp}.md"

    with open(filepath, "w", encoding="utf-8") as f:
        f.write("# Board meeting log\n\n")
        f.write(f"**Date:** {datetime.datetime.now().strftime('%Y-%m-%d %H:%M')}\n\n")
        f.write(f"## CEO instruction\n{instruction}\n\n")
        if log.get("timed_out"):
            names = ", ".join(AGENTS[role]["name"] for role in log["timed_out"])
            f.write(f"**Timed out (no answer used):** {names}\n\n")
        f.write(f"## {AGENTS['coo']['name']} — agenda\n{log.get('coo_opening','')}\n\n")
        f.write(f"## {AGENTS['cto']['name']} — technology\n{log.get('cto_opinion','')}\n\n")
        f.write(f"## {AGENTS['cmo']['name']} — marketing\n{log.get('cmo_opinion','')}\n\n")
        f.write(f"## {AGENTS['cfo']['name']} — finance\n{log.get('cfo_opinion','')}\n\n")
        f.write(f"## Final execution plan\n{log.get('final_plan','')}\n\n")
        f.write(f"## {AGENTS['pm']['name']} — WBS\n{log.get('wbs','')}\n\n")

        if execution_log:
            f.write("---\n\n# Execution phase\n\n")
            for role in EXECUTION_ROLES:
                f.write(f"## {AGENTS[role]['name']} — approach\n{execution_log.get(role,'')}\n\n")
            f.write(f"## {AGENTS['qa']['name']} — test specification outline\n{execution_log.get('test_spec','')}\n\n")

    print(f"\n📝 Meeting log saved: {filepath}")


async def run_company_async():
    print("\n" + "=" * 60)
    print("🏢  AI Virtual Company — board of AI executives")
    print("=" * 60)
    print("Enter your instruction as the CEO. (quit: exit)\n")

    while True:
        ceo_input = input("CEO > ").strip()
        if not ceo_input:
            continue
        if ceo_input.lower() in EXIT_WORDS:
            print("\nShutting down. Thanks for your work today.")
            break

        # Rule-based hint only (agents/meeting_router.py): the meeting runs as asked either way.
        print(describe_route(suggest_route(ceo_input)) + " (suggestion only; the board meeting runs as asked)")
        log = await board_meeting(ceo_input, StatePrinter())

        # Execution phase (task split + test specification)
        print("\nThe board meeting is over. Move on to the execution phase? (y/n): ", end="")
        proceed = input().strip().lower()
        execution_log = None
        if proceed == "y":
            execution_log = await execute_tasks(log["wbs"], log["final_plan"], StatePrinter())

        save_meeting_log(ceo_input, log, execution_log)

        print("\n" + "=" * 60)
        print("✅ Done.")
        print("=" * 60 + "\n")


def run_company():
    anyio.run(run_company_async)
