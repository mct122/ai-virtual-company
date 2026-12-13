"""
AI Virtual Company — エージェントチャット
使い方:
  python chat.py              # 社員一覧を表示してから選択
  python chat.py --agent Sam  # 直接エージェントを指定
  python chat.py --list       # 社員一覧だけ表示
"""
import sys
import os
import argparse

# APIキーをファイルから読み込む（環境変数が優先）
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
    print("エラー: APIキーが見つかりません。API-Key.txt を確認するか ANTHROPIC_API_KEY を設定してください。")
    sys.exit(1)

import io
# Windows コンソールのエンコーディングを UTF-8 に統一
if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
if sys.stdin.encoding != "utf-8":
    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")

import anthropic
from roster import AGENTS

MODEL = "claude-haiku-4-5"  # コスト効率重視（変更する場合は claude-opus-4-6）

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

def print_roster():
    from collections import defaultdict
    by_dept = defaultdict(list)
    for nick, info in AGENTS.items():
        by_dept[info["department"]].append((nick, info["full_name"]))

    print("\n" + "="*50)
    print("  AI Virtual Company — 社員名簿")
    print("="*50)
    for dept, members in sorted(by_dept.items()):
        emoji = DEPT_EMOJI.get(dept, "🏢")
        print(f"\n{emoji} {dept}部署")
        for nick, full in members:
            if nick == full:
                print(f"   ・{nick}")
            else:
                print(f"   ・{nick}（{full}）")
    print()

def chat_with_agent(agent_key: str, api_key: str):
    if agent_key not in AGENTS:
        # 部分一致で検索
        matches = [k for k in AGENTS if agent_key in k or agent_key in AGENTS[k]["full_name"]]
        if len(matches) == 1:
            agent_key = matches[0]
        elif len(matches) > 1:
            print(f"候補が複数あります: {', '.join(matches)}")
            return
        else:
            print(f"「{agent_key}」は見つかりません。--list で社員一覧を確認してください。")
            return

    agent = AGENTS[agent_key]
    client = anthropic.Anthropic(api_key=api_key)
    messages = []

    dept = agent["department"]
    emoji = DEPT_EMOJI.get(dept, "🏢")
    full_name = agent["full_name"]
    display = agent_key if agent_key == full_name else f"{agent_key}（{full_name}）"

    print("\n" + "="*50)
    print(f"  {emoji} {display} と会話中  [{dept}部署]")
    print("="*50)
    print("終了するには 'q' または 'quit' または Ctrl+C を入力\n")

    while True:
        try:
            user_input = input("あなた: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\n\n会話を終了します。")
            break

        if not user_input:
            continue
        if user_input.lower() in ("q", "quit", "exit", "終了"):
            print("会話を終了します。")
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
            print("\nAPIキーが無効です。API-Key.txt を確認してください。")
            break
        except anthropic.RateLimitError:
            print("\nレート制限に達しました。少し待ってから再試行してください。")
        except anthropic.APIConnectionError:
            print("\nネットワークエラーが発生しました。接続を確認してください。")
            break
        except anthropic.APIStatusError as e:
            print(f"\nAPIエラー ({e.status_code}): {e.message}")
            break

def main():
    parser = argparse.ArgumentParser(description="AI Virtual Company エージェントチャット")
    parser.add_argument("--agent", "-a", help="話しかける社員名（例: Sam、Morgan、Sky）")
    parser.add_argument("--list", "-l", action="store_true", help="社員一覧を表示")
    args = parser.parse_args()

    if args.list:
        print_roster()
        return

    if args.agent:
        api_key = load_api_key()
        chat_with_agent(args.agent, api_key)
        return

    # エージェント未指定 → 一覧表示して入力を促す
    print_roster()
    try:
        agent_key = input("誰に話しかけますか？（名前を入力）: ").strip()
    except (EOFError, KeyboardInterrupt):
        return
    if agent_key:
        api_key = load_api_key()
        chat_with_agent(agent_key, api_key)

if __name__ == "__main__":
    main()
