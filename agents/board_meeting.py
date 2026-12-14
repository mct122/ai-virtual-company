"""
AI Virtual Company — board meeting of AI executives (Claude Agent SDK, or a local model via Ollama).

The CEO gives an instruction -> the COO sets the agenda -> the CTO, CMO and CFO give
their opinions in parallel -> the COO merges them into one plan -> the PM turns it
into a WBS -> optionally, the execution team (secretary, engineer, researcher, QA)
states how they will carry it out.
"""

import datetime
import os

import anyio
import anyio.to_thread
from claude_agent_sdk import ClaudeAgentOptions, ResultMessage, query

from agents import llm_provider
from agents.meeting_router import describe as describe_route, suggest_route
from agents.personas import AGENTS

EXECUTIVES = ("cto", "cmo", "cfo")
EXECUTION_ROLES = ("secretary", "engineer", "researcher", "qa")
EXIT_WORDS = ("exit", "quit", "終了")  # "終了" = "quit" for Japanese-speaking users


async def call_agent(agent_key: str, prompt: str) -> str:
    """Ask one agent and return its final answer.

    LLM_PROVIDER=ollama sends the call to a free local model (agents/llm_provider.py);
    otherwise the Claude Agent SDK is used. Both return plain text, so the meeting logic is shared.
    """
    if llm_provider.provider() == "ollama":
        result = await anyio.to_thread.run_sync(
            lambda: llm_provider.ollama_chat(AGENTS[agent_key]["personality"], prompt))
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


async def board_meeting(ceo_instruction: str) -> dict:
    """Run the board meeting and return every contribution."""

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

    async def collect_opinion(role: str):
        opinions[role] = await call_agent(
            role,
            "The following is on the board meeting agenda. Give a concrete opinion from your area of "
            f"expertise.\n\n{context}",
        )

    async with anyio.create_task_group() as tg:
        for role in EXECUTIVES:
            tg.start_soon(collect_opinion, role)

    for role in EXECUTIVES:
        log[f"{role}_opinion"] = opinions[role]
        print(f"\n{AGENTS[role]['name']}:\n{opinions[role]}")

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


async def execute_tasks(wbs: str, final_plan: str) -> dict:
    """Each member of the execution team states how they will carry out their part of the WBS."""

    print("\n" + "=" * 60)
    print("🚀 Execution phase...")
    print("=" * 60)

    execution_log = {}

    async def execute_role(role: str):
        execution_log[role] = await call_agent(
            role,
            f"""The WBS is final. Check the tasks you own and describe your concrete approach, steps and points to watch.

[Final execution plan]
{final_plan}

[Full WBS]
{wbs}

Stick to your own scope and describe concretely how you will proceed.
If you own nothing in this project, answer "No tasks for me in this project".""",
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
        log = await board_meeting(ceo_input)

        # Execution phase (task split + test specification)
        print("\nThe board meeting is over. Move on to the execution phase? (y/n): ", end="")
        proceed = input().strip().lower()
        execution_log = None
        if proceed == "y":
            execution_log = await execute_tasks(log["wbs"], log["final_plan"])

        save_meeting_log(ceo_input, log, execution_log)

        print("\n" + "=" * 60)
        print("✅ Done.")
        print("=" * 60 + "\n")


def run_company():
    anyio.run(run_company_async)
