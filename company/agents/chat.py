"""
AI Virtual Company — chat with one agent.
Usage:
  python chat.py              # show the staff list, then pick someone
  python chat.py --agent Sam  # talk to an agent directly
  python chat.py --list       # only show the staff list
"""
import sys
import os
import argparse

# Read the API key from a file (the environment variable wins)
def load_api_key():
    if os.environ.get("ANTHROPIC_API_KEY"):
        return os.environ["ANTHROPIC_API_KEY"]
    key_file = os.path.join(os.path.dirname(__file__), "../../API-Key.txt")
    key_file = os.path.normpath(key_file)
    if os.path.exists(key_file):
        with open(key_file) as f:
            key = f.read().strip()
            if key:
                return key
    print("Error: no API key found. Check API-Key.txt or set ANTHROPIC_API_KEY.")
    sys.exit(1)

import io
# Force UTF-8 on the Windows console
if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
if sys.stdin.encoding != "utf-8":
    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")

import anthropic
from roster import AGENTS, dept_label

MODEL = "claude-haiku-4-5"  # cost-efficient (switch to claude-opus-4-6 for more depth)

# Department key (roster data identifier) -> emoji
DEPT_EMOJI = {
    "マーケ": "📣",
    "リサーチ": "🔍",
    "PM": "📋",
    "データ分析": "📊",
    "開発": "💻",
    "秘書": "📅",
    "経理": "💰",
    "法務": "⚖️",
    "個人サポート": "🤝",
    "QA": "🔎",
}

# Words that end the chat. "終了" (Japanese for "quit") is kept so Japanese users can still exit.
EXIT_WORDS = ("q", "quit", "exit", "終了")


def print_roster():
    from collections import defaultdict
    by_dept = defaultdict(list)
    for nick, info in AGENTS.items():
        by_dept[info["department"]].append((nick, info["full_name"]))

    print("\n" + "="*50)
    print("  AI Virtual Company — staff roster")
    print("="*50)
    for dept, members in sorted(by_dept.items()):
        emoji = DEPT_EMOJI.get(dept, "🏢")
        print(f"\n{emoji} {dept_label(dept)}")
        for nick, full in members:
            if nick == full:
                print(f"   - {nick}")
            else:
                print(f"   - {nick} ({full})")
    print()

def chat_with_agent(agent_key: str, api_key: str):
    if agent_key not in AGENTS:
        # Fall back to a partial match
        matches = [k for k in AGENTS if agent_key in k or agent_key in AGENTS[k]["full_name"]]
        if len(matches) == 1:
            agent_key = matches[0]
        elif len(matches) > 1:
            print(f"Several matches: {', '.join(matches)}")
            return
        else:
            print(f"'{agent_key}' not found. Use --list to see the staff.")
            return

    agent = AGENTS[agent_key]
    client = anthropic.Anthropic(api_key=api_key)
    messages = []

    dept = agent["department"]
    emoji = DEPT_EMOJI.get(dept, "🏢")
    full_name = agent["full_name"]
    display = agent_key if agent_key == full_name else f"{agent_key} ({full_name})"

    print("\n" + "="*50)
    print(f"  {emoji} Chatting with {display}  [{dept_label(dept)}]")
    print("="*50)
    print("Type 'q', 'quit' or press Ctrl+C to leave\n")

    while True:
        try:
            user_input = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\n\nEnding the chat.")
            break

        if not user_input:
            continue
        if user_input.lower() in EXIT_WORDS:
            print("Ending the chat.")
            break

        messages.append({"role": "user", "content": user_input})

        print(f"\n{agent_key}: ", end="", flush=True)
        try:
            with client.messages.stream(
                model=MODEL,
                max_tokens=1024,
                system=agent["system_prompt"],
                messages=messages,
            ) as stream:
                response_text = ""
                for text in stream.text_stream:
                    print(text, end="", flush=True)
                    response_text += text
                print("\n")

            messages.append({"role": "assistant", "content": response_text})

        except anthropic.AuthenticationError:
            print("\nThe API key is invalid. Check API-Key.txt.")
            break
        except anthropic.RateLimitError:
            print("\nRate limit reached. Wait a moment and try again.")
        except anthropic.APIConnectionError:
            print("\nNetwork error. Check your connection.")
            break
        except anthropic.APIStatusError as e:
            print(f"\nAPI error ({e.status_code}): {e.message}")
            break

def main():
    parser = argparse.ArgumentParser(description="AI Virtual Company — chat with one agent")
    parser.add_argument("--agent", "-a", help="employee to talk to (e.g. Sam, Morgan, Sky)")
    parser.add_argument("--list", "-l", action="store_true", help="show the staff list")
    args = parser.parse_args()

    if args.list:
        print_roster()
        return

    if args.agent:
        api_key = load_api_key()
        chat_with_agent(args.agent, api_key)
        return

    # No agent given: show the list and ask
    print_roster()
    try:
        agent_key = input("Who do you want to talk to? (enter a name): ").strip()
    except (EOFError, KeyboardInterrupt):
        return
    if agent_key:
        api_key = load_api_key()
        chat_with_agent(agent_key, api_key)

if __name__ == "__main__":
    main()
