"""
AI Virtual Company — command-line entry point for the company backend.

Usage:
  python -X utf8 company.py status              # projects and tasks
  python -X utf8 company.py new                 # new project (holds a staff meeting)
  python -X utf8 company.py meeting "topic"     # ad-hoc meeting
  python -X utf8 company.py escalate "problem"  # escalation ladder
  python -X utf8 company.py chat --agent NAME   # one-on-one chat
  python -X utf8 company.py dispatch            # process the inboxes (spawned by the UI)

The commands live in their own modules; this file only wires up the CLI:
  config.py     model, folders, API key, inbox file format
  storage.py    atomic writes, company state, task stack, agent logs, heartbeat
  routing.py    channel membership, PM assignment prompt, chat-vs-task triage
  messaging.py  channel / DM / project chat files, attachments, prompt context
  llm.py        Anthropic API helpers (call_agent, JSON replies)
  learning.py   CEO feedback, CEO memory, project notes, reflection
  escalation.py escalations, auto-delegation, notifications, status board
  meetings.py   `new`, `meeting`, `escalate`
  projects.py   project kickoff, `status`, `scan`, `run`, `assign`
  autonomy.py   `proactive`, `pdca`
  dispatch.py   `dispatch`
"""
import argparse
import io
import os
import sys

if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
if sys.stdin.encoding != "utf-8":
    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import config  # noqa: E402
from autonomy import cmd_pdca, cmd_proactive  # noqa: E402
from dispatch import cmd_dispatch  # noqa: E402
from meetings import cmd_escalate, cmd_meeting, cmd_new  # noqa: E402
from projects import cmd_assign, cmd_run, cmd_scan, cmd_status  # noqa: E402

__all__ = ["cmd_status", "cmd_new", "cmd_meeting", "cmd_escalate", "cmd_chat", "cmd_run", "cmd_assign",
           "cmd_dispatch", "cmd_scan", "cmd_proactive", "cmd_pdca", "main"]


def cmd_chat(args):
    from chat import chat_with_agent
    agent_key = getattr(args, "agent", None) or input("Agent name: ").strip()
    if agent_key:
        chat_with_agent(agent_key, config.load_api_key())


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="AI Virtual Company — company operations",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Commands:\n"
            "  status                  projects and tasks\n"
            "  new                     new project (holds a staff meeting)\n"
            "  meeting 'topic'         ad-hoc meeting\n"
            "  escalate 'problem'      escalation ladder\n"
            "  chat --agent NAME       one-on-one chat\n"
        )
    )
    sub = parser.add_subparsers(dest="command")

    sub.add_parser("status", help="show projects and tasks")
    sub.add_parser("dispatch", help="the PM reads inbox/ and assigns each task to a staff member")
    sub.add_parser("scan", help="import pending tasks from projects/*/tasks.md")
    sub.add_parser("new", help="start a new project (holds a staff meeting)")
    sub.add_parser("proactive", help="agents post in their project channels on their own")
    sub.add_parser("pdca", help="run the PDCA cycle for every project and post a weekly report in #general")

    p_m = sub.add_parser("meeting", help="hold an ad-hoc meeting")
    p_m.add_argument("topic", nargs="?", help="meeting topic")

    p_e = sub.add_parser("escalate", help="escalate a problem")
    p_e.add_argument("problem", nargs="?", help="the problem")
    p_e.add_argument("--from", dest="from_agent", help="who reports it")

    p_c = sub.add_parser("chat", help="chat with one agent")
    p_c.add_argument("--agent", "-a", help="staff name")

    p_r = sub.add_parser("run", help="have a staff member do real work (Agent SDK)")
    p_r.add_argument("agent", help="staff name (e.g. Riley, Alex, Casey)")
    p_r.add_argument("task", help="the task (quoted)")
    p_r.add_argument("--cwd", default=None, help="working directory")
    p_r.add_argument("--max-turns", type=int, default=30, dest="max_turns")

    p_a = sub.add_parser("assign", help="have a staff member work on a task from the state")
    p_a.add_argument("agent", help="staff name")
    p_a.add_argument("task_id", help="task id (e.g. P001-T01)")
    return parser


def main():
    args = build_parser().parse_args()

    commands = {
        "status": cmd_status,
        "new": cmd_new,
        "meeting": cmd_meeting,
        "escalate": cmd_escalate,
        "chat": cmd_chat,
        "run": cmd_run,
        "assign": cmd_assign,
        "dispatch": cmd_dispatch,
        "scan": cmd_scan,
        "proactive": cmd_proactive,
        "pdca": cmd_pdca,
    }

    if args.command in commands:
        commands[args.command](args)
    else:
        cmd_status(args)
        print("\nUsage:")
        print("  python -X utf8 company.py status")
        print("  python -X utf8 company.py new")
        print("  python -X utf8 company.py meeting 'topic'")
        print("  python -X utf8 company.py escalate 'problem'")
        print("  python -X utf8 company.py chat --agent Sam\n")


if __name__ == "__main__":
    main()
