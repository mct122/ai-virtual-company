"""Interactive CLI flows: staff meetings (`new`, `meeting`) and the escalation ladder (`escalate`)."""
import re
from datetime import date, datetime

import config
from llm import call_agent
from storage import StateManager

# Default meeting attendees, in speaking order.
CORE_PARTICIPANTS = ["Alex", "Sam", "Riley", "Casey", "Finley"]
# Topics that also bring in Legal (Logan) / Finance (Parker). Japanese entries stay
# because CEO instructions may be written in Japanese.
LEGAL_KEYWORDS = ["契約", "法務", "規約", "著作権", "NDA", "外注", "利用規約",
                  "contract", "legal", "terms", "copyright", "outsourc"]
BUDGET_KEYWORDS = ["予算", "コスト", "費用", "経費", "収益", "売上",
                   "budget", "cost", "expense", "revenue", "sales"]

# Task lines in the PM's closing summary: "- [Owner: Alex] Build the API | Priority: high".
# The Japanese form ("[担当: Alex] ... | 優先度: 高") is still accepted for Japanese replies.
TASK_RE = re.compile(
    r'\[(?:Owner|担当)[:：]\s*(.+?)\]\s*(.+?)\s*[|｜]\s*(?:Priority|優先度)[:：]\s*(high|medium|low|高|中|低)',
    re.MULTILINE | re.IGNORECASE
)
PRIORITY_MAP = {"高": "high", "中": "medium", "低": "low", "high": "high", "medium": "medium", "low": "low"}

# The escalation ladder: an agent that cannot solve the problem says this phrase.
ESCALATION_NEEDED = "ESCALATION NEEDED"
ESCALATION_NEEDED_MARKERS = (ESCALATION_NEEDED, "エスカレーション必要")  # Japanese: COMPANY_LANG=ja replies


def select_participants(topic: str) -> list:
    participants = list(CORE_PARTICIPANTS)
    topic_lower = topic.lower()
    # Lower-case the keywords too ("NDA" would never match topic.lower() otherwise).
    if any(k.lower() in topic_lower for k in LEGAL_KEYWORDS):
        participants.append("Logan")
    if any(k.lower() in topic_lower for k in BUDGET_KEYWORDS):
        participants.append("Parker")
    return participants


def extract_tasks(text: str, project_id: str, sm: StateManager) -> list:
    tasks = []
    for i, m in enumerate(TASK_RE.finditer(text)):
        tasks.append({
            "id": sm.generate_task_id(project_id, i),
            "description": m.group(2).strip(),
            "owner": m.group(1).strip(),
            "status": "pending",
            "priority": PRIORITY_MAP.get(m.group(3).strip().lower(), "medium"),
        })
    return tasks


def run_meeting(client, sm: StateManager, topic: str,
                brief: str = "", project_id: str = "TEMP") -> dict:
    """PM opens, each participant speaks once, PM closes with task assignments."""
    participants = select_participants(topic + " " + brief)
    context_base = f"[Topic] {topic}\n[Summary] {brief}" if brief else f"[Topic] {topic}"

    print("\n" + "="*60)
    print("  📢 AI Virtual Company — staff meeting")
    print(f"  {datetime.now().strftime('%Y-%m-%d %H:%M')}")
    print("="*60)
    print(f"\n{context_base}\n")
    print("─"*60)

    transcript = ""

    # 1) The PM opens the meeting.
    pm_open_prompt = (
        f"{context_base}\n\n"
        "Open the meeting. Briefly lay out the overall direction and the questions for each team "
        "(max 120 words)."
    )
    pm_open = call_agent(client, "Morgan", pm_open_prompt, max_tokens=400)
    transcript += f"Morgan (opening): {pm_open}\n\n"

    # 2) Each team speaks.
    for agent_key in participants:
        agent_prompt = (
            f"{context_base}\n\n"
            f"[PM's opening]\n{pm_open}\n\n"
            f"[Discussion so far]\n{transcript}\n\n"
            "From your team's point of view, give your opinion, concerns and the work you can take on "
            "(max 90 words)."
        )
        response = call_agent(client, agent_key, agent_prompt, max_tokens=300)
        transcript += f"{agent_key}: {response}\n\n"

    # 3) The PM closes with task assignments.
    closing_instruction = (
        f"{context_base}\n\n"
        f"[Full discussion]\n{transcript}\n\n"
        "Summarise and close the meeting.\n"
        "You must list the tasks in exactly this format (staff names from: "
        + ", ".join(participants + ["Riley", "Casey"])
        + "):\n\n"
        "[Task assignments]\n"
        "- [Owner: name] task description | Priority: high\n"
        "- [Owner: name] task description | Priority: medium\n"
        "- [Owner: name] task description | Priority: low\n"
    )
    pm_close = call_agent(client, "Morgan", closing_instruction, max_tokens=600)
    transcript += f"Morgan (closing): {pm_close}\n\n"

    tasks = extract_tasks(pm_close, project_id, sm)
    if not tasks:
        print("\n[Could not extract tasks automatically. Add them to the project's tasks.md and run: company.py scan]")

    print("\n" + "="*60)
    print("  Meeting closed")
    print("="*60)

    return {"transcript": transcript, "tasks": tasks, "closing": pm_close}


def cmd_new(_args):
    print("\n📋 New project")
    print("─"*40)
    name = input("Project name: ").strip()
    if not name:
        print("Cancelled.")
        return
    brief = input("Summary / requirements (one line): ").strip()

    client = config.make_client()
    sm = StateManager()
    pid = sm.generate_project_id()

    result = run_meeting(client, sm, topic=f"New project: {name}", brief=brief, project_id=pid)

    project = {
        "id": pid,
        "name": name,
        "description": brief,
        "status": "active",
        "created_at": date.today().isoformat(),
        "tasks": result["tasks"],
    }
    sm.add_project(project)

    print(f"\n✅ Registered project [{pid}] '{name}'.")
    print(f"   {len(result['tasks'])} task(s) assigned automatically.")
    print("   Check them with 'company.py status'.\n")


def cmd_meeting(args):
    topic = getattr(args, "topic", None) or input("Meeting topic: ").strip()
    if not topic:
        return
    client = config.make_client()
    run_meeting(client, StateManager(), topic=topic)


def _needs_escalation(reply: str) -> bool:
    return any(m in reply for m in ESCALATION_NEEDED_MARKERS)


def cmd_escalate(args):
    """Escalation ladder: PM (Morgan) -> Chief of Staff (Robin) -> CEO."""
    problem = getattr(args, "problem", None) or input("Problem: ").strip()
    from_agent = getattr(args, "from_agent", None) or input("Reported by (name or team): ").strip() or "unknown"
    if not problem:
        return

    client = config.make_client()
    sm = StateManager()

    print("\n" + "="*60)
    print("  ⚠️  Escalation started")
    print("="*60)
    print(f"\nProblem: {problem}")
    print(f"Reported by: {from_agent}")
    print("─"*60)

    extra = (
        "[Escalation mode]\n"
        "If you can solve this problem yourself, give concrete steps.\n"
        f"If you cannot, or it needs a CEO decision, you must include the exact phrase \"{ESCALATION_NEEDED}\"."
    )

    prev = f"Problem: {problem}\nReported by: {from_agent}"
    resolved = False

    # Step 1: PM (Morgan)
    r1 = call_agent(client, "Morgan", f"{prev}\n\nPlease handle this problem.",
                    extra_system=extra, max_tokens=500)
    prev += f"\n\nMorgan's response: {r1}"

    if not _needs_escalation(r1):
        resolved = True
        print("\n✅ Morgan (PM) solved it. No report to the CEO needed.")
    else:
        # Step 2: Chief of Staff (Robin)
        r2 = call_agent(client, "Robin", f"{prev}\n\nHanded over from the PM. Please handle this problem.",
                        extra_system=extra, max_tokens=500)
        prev += f"\n\nRobin's response: {r2}"

        if not _needs_escalation(r2):
            resolved = True
            print("\n✅ Robin (Chief of Staff) solved it. No report to the CEO needed.")
        else:
            # Step 3: report to the CEO
            print("\n" + "="*60)
            print("  📢 Report to the CEO")
            print("="*60)
            print("\nThis problem is unresolved and needs the CEO's decision.\n")
            print(f"[Problem] {problem}")
            print(f"[Reported by] {from_agent}")
            print(f"\n[PM's response]\n{r1}")
            print(f"\n[Chief of Staff's response]\n{r2}")
            print()

    sm.add_escalation({
        "problem": problem,
        "from": from_agent,
        "status": "resolved" if resolved else "open",
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
    })
