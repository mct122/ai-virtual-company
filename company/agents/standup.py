"""
AI Virtual Company — 朝の定例会議
単体実行: python -X utf8 standup.py
"""
import sys, os, io, json, random, time
from datetime import datetime, date
from pathlib import Path

if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
if sys.stdin.encoding != "utf-8":
    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")

import anthropic
from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
from anthropic.types.messages.batch_create_params import Request

sys.path.insert(0, os.path.dirname(__file__))
from roster import AGENTS

MODEL     = "claude-haiku-4-5"
STATE_FILE = Path(__file__).parent / "state" / "company_state.json"
LOG_DIR    = Path(__file__).parent / "logs"

DEPT_EMOJI = {
    "マーケ": "📣", "リサーチ": "🔍", "PM": "📋",
    "データ分析": "📊", "開発": "💻", "秘書": "📅",
    "経理": "💰", "法務": "⚖️", "個人サポート": "🤝", "QA": "🔎",
}

# 雑談に参加するエージェント候補
CHAT_AGENTS = ["Sam", "Morgan", "Alex", "Riley", "Casey", "Sky", "Robin", "Jamie", "Drew"]

CHAT_TOPICS = [
    "最近ハマってること",
    "今日の気分",
    "社内で気になってること",
    "最近見た映画やドラマ",
    "仕事で困ってること・愚痴",
    "これからの会社の方向性",
    "今週末の予定",
    "最近食べたうまいもの",
]

# ────────────────────────────
def load_api_key() -> str:
    if os.environ.get("ANTHROPIC_API_KEY"):
        return os.environ["ANTHROPIC_API_KEY"]
    key_file = (Path(__file__).parent / "../../API-Key.txt").resolve()
    if key_file.exists():
        key = key_file.read_text(encoding="utf-8").strip()
        if key:
            return key
    print("エラー: APIキーが見つかりません")
    sys.exit(1)

def load_state() -> dict:
    if STATE_FILE.exists():
        try:
            return json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"projects": [], "escalations": []}

def play_alert():
    """アラート音を鳴らす（Windows限定）"""
    try:
        import winsound
        for freq, dur in [(1200, 200), (800, 200), (1200, 400)]:
            winsound.Beep(freq, dur)
    except Exception:
        # フォールバック: ターミナルベル
        print("\a\a\a", end="", flush=True)

def call_agent(client, agent_key: str, user_prompt: str,
               max_tokens: int = 300, show_label: bool = True) -> str:
    agent = AGENTS[agent_key]
    dept  = agent["department"]
    emoji = DEPT_EMOJI.get(dept, "🏢")
    if show_label:
        print(f"\n{emoji} {agent_key}: ", end="", flush=True)
    text = ""
    try:
        # Prompt Caching: system prompt をコンテンツブロック形式で渡してキャッシュ対象にする
        # キャラクター設定は毎会議で変わらないため ephemeral キャッシュが有効
        system_blocks = [
            {
                "type": "text",
                "text": agent["system_prompt"],
                "cache_control": {"type": "ephemeral"}
            }
        ]
        with client.messages.stream(
            model=MODEL, max_tokens=max_tokens,
            system=system_blocks,
            messages=[{"role": "user", "content": user_prompt}]
        ) as stream:
            for chunk in stream.text_stream:
                print(chunk, end="", flush=True)
                text += chunk
        print()
    except Exception as e:
        print(f"[エラー: {e}]")
    return text

# ────────────────────────────
def run_standup_batch(client: anthropic.Anthropic, participants: list[dict]) -> list[str]:
    """
    Batch API を使って複数エージェントの発言を並列取得する。

    participants: [
        {"key": "Sam", "system": "...", "message": "朝の発言をください"},
        ...
    ]

    Returns: 各参加者の発言テキストリスト（元の順序を保持）
    """
    # バッチリクエストを組み立てる
    requests = [
        Request(
            custom_id=p["key"],
            params=MessageCreateParamsNonStreaming(
                model=MODEL,
                max_tokens=300,
                system=[
                    {
                        "type": "text",
                        "text": p["system"],
                        "cache_control": {"type": "ephemeral"}  # キャラ設定をキャッシュ
                    }
                ],
                messages=[{"role": "user", "content": p["message"]}]
            )
        )
        for p in participants
    ]

    # バッチを送信する
    batch = client.messages.batches.create(requests=requests)
    print(f"  📦 バッチ送信完了 (ID: {batch.id}), {len(requests)}件")

    # 完了するまでポーリングで待機する
    while True:
        batch = client.messages.batches.retrieve(batch.id)
        if batch.processing_status == "ended":
            break
        print(f"  ⏳ バッチ処理中... ({batch.request_counts.processing}件残り)")
        time.sleep(5)

    # 結果を custom_id をキーにして収集する
    results: dict[str, str] = {}
    for result in client.messages.batches.results(batch.id):
        if result.result.type == "succeeded":
            msg = result.result.message
            text = next((b.text for b in msg.content if b.type == "text"), "")
            results[result.custom_id] = text
        else:
            # エラーが発生したリクエストはプレースホルダーで埋める
            results[result.custom_id] = "（発言なし）"

    # 元の参加者リストの順序を維持して返す
    return [results.get(p["key"], "（発言なし）") for p in participants]


# ────────────────────────────
def check_alerts(state: dict) -> list:
    """問題を検出してアラートリストを返す"""
    alerts = []
    open_esc = [e for e in state.get("escalations", []) if e.get("status") == "open"]
    if open_esc:
        alerts.append(f"未解決エスカレーション {len(open_esc)}件")

    high_pending = []
    for proj in state.get("projects", []):
        if proj.get("status") != "active":
            continue
        for task in proj.get("tasks", []):
            if task.get("priority") == "high" and task.get("status") == "pending":
                high_pending.append(f"{task['description'][:30]}…（担当: {task.get('owner','?')}）")

    if high_pending:
        alerts.append(f"高優先度タスクが未着手: {len(high_pending)}件")
        for t in high_pending[:3]:
            alerts.append(f"  └ {t}")

    return alerts

# ────────────────────────────
def run_task_review(client, active_tasks: list, alerts: list):
    """タスクレビュー会議"""
    # 担当者ごとにまとめる
    by_owner: dict = {}
    for item in active_tasks:
        owner = item["task"].get("owner", "未割当")
        by_owner.setdefault(owner, []).append(item)

    # PM開会
    task_summary = "\n".join(
        f"- [{t['task'].get('priority','medium')}] {t['task']['description']} "
        f"（{t['project']}）"
        for t in active_tasks
    )
    pm_prompt = (
        f"今日の定例会議を開会してください。\n"
        f"現在のアクティブタスク一覧:\n{task_summary}\n\n"
        f"{'⚠️ アラート: ' + ' / '.join(alerts) if alerts else ''}\n"
        "簡潔に開会して、各担当者への確認ポイントを伝えてください（150字以内）。"
    )
    call_agent(client, "Morgan", pm_prompt, max_tokens=300)

    # 各担当者が報告（Batch API で並列送信）
    valid_owners = [(owner, items) for owner, items in by_owner.items() if owner in AGENTS]

    participants = []
    for owner, items in valid_owners:
        tasks_text = "\n".join(f"- {i['task']['description']}（{i['project']}）" for i in items)
        participants.append({
            "key": owner,
            "system": AGENTS[owner]["system_prompt"],
            "message": (
                f"今日の定例会議。あなたの担当タスク:\n{tasks_text}\n\n"
                "今日の作業予定と現状を、キャラクターらしく簡潔に報告してください（120字以内）。"
            ),
        })

    # バッチで全員の発言を一括取得する
    print("\n  📦 担当者報告をバッチ送信します...")
    responses = run_standup_batch(client, participants)

    # 結果を表示してトランスクリプトに蓄積する
    transcript = ""
    for (owner, _items), resp in zip(valid_owners, responses):
        dept  = AGENTS[owner]["department"]
        emoji = DEPT_EMOJI.get(dept, "🏢")
        print(f"\n{emoji} {owner}: {resp}")
        transcript += f"{owner}: {resp}\n"

    # PM閉会
    close_prompt = (
        f"全員の報告を受けました。\n{transcript}\n"
        + (f"⚠️ アラート: {' / '.join(alerts)}\n" if alerts else "")
        + "会議をまとめて、今日の優先事項を一言で締めてください（100字以内）。"
    )
    call_agent(client, "Morgan", close_prompt, max_tokens=250)

# ────────────────────────────
def run_casual_chat(client):
    """タスクなし → 雑談タイム（Batch API で並列送信）"""
    agents = random.sample(CHAT_AGENTS, min(3, len(CHAT_AGENTS)))
    topic  = random.choice(CHAT_TOPICS)
    print(f"\n💬 今日は特にタスクがありません。テーマ:「{topic}」")

    # 雑談は全員同時に発言させる（バッチ並列）
    # 注: 逐次実装では前の発言を history として渡していたが、
    #     バッチ API は並列処理のため、全員が最初の状態で発言を生成する
    participants = []
    for agent_key in agents:
        if agent_key not in AGENTS:
            continue
        participants.append({
            "key": agent_key,
            "system": AGENTS[agent_key]["system_prompt"],
            "message": (
                f"社内の自由時間。みんなで「{topic}」について雑談しています。\n"
                "（まだ誰も話していない）\n\n"
                "キャラクターらしく、自然に一言（100字以内）。"
            ),
        })

    # バッチで全員の発言を一括取得する
    print("  📦 雑談をバッチ送信します...")
    responses = run_standup_batch(client, participants)

    # 結果を順番に表示する
    for p, resp in zip(participants, responses):
        agent_key = p["key"]
        dept  = AGENTS[agent_key]["department"]
        emoji = DEPT_EMOJI.get(dept, "🏢")
        print(f"\n{emoji} {agent_key}: {resp}")

# ────────────────────────────
# ────────────────────────────
def save_daily_report(now: datetime, content: str, alerts: list):
    """本日のサマリーをログファイルに保存してCEOにエスカレーション"""
    LOG_DIR.mkdir(exist_ok=True)

    # 古いログを削除（30日以上前）
    for f in LOG_DIR.glob("standup_*.txt"):
        try:
            file_date_str = f.stem.replace("standup_", "")
            file_date = datetime.strptime(file_date_str, "%Y%m%d")
            if (now - file_date).days > 30:
                f.unlink()
        except Exception:
            pass

    log_file = LOG_DIR / f"standup_{now.strftime('%Y%m%d')}.txt"
    log_file.write_text(content, encoding="utf-8")

    # CEOエスカレーション表示
    print("\n" + "─"*60)
    print("  📬 CEO日報")
    print("─"*60)
    print(f"  📅 {now.strftime('%Y-%m-%d')} の定例会議サマリー")
    print(f"  ログ保存先: {log_file.name}")
    if alerts:
        print(f"\n  🚨 要対応アラート ({len(alerts)}件):")
        for a in alerts:
            print(f"     {a}")
    else:
        print("  ✅ 本日のアラートなし")
    print("─"*60)


def run_standup():
    """定例会議メイン"""
    client = anthropic.Anthropic(api_key=load_api_key())
    state  = load_state()
    now    = datetime.now()

    # アクティブタスクを収集
    active_tasks = []
    for proj in state.get("projects", []):
        if proj.get("status") != "active":
            continue
        for task in proj.get("tasks", []):
            if task.get("status") != "done":
                active_tasks.append({"task": task, "project": proj["name"]})

    alerts = check_alerts(state)

    # 出力をターミナルとバッファに同時に流す
    import io as _io
    log_buf = _io.StringIO()
    _orig_stdout = sys.stdout

    class Tee:
        def write(self, s):
            _orig_stdout.write(s)
            log_buf.write(s)
        def flush(self):
            _orig_stdout.flush()
    sys.stdout = Tee()
    # 例外時も stdout を必ず戻す（戻さないと以降の出力が Tee に乗っ取られたままになる）
    try:
        # ヘッダー
        print("\n" + "="*60)
        print("  🌅 AI Virtual Company — 朝の定例会議")
        print(f"  {now.strftime('%Y-%m-%d %H:%M')} ({['月','火','水','木','金','土','日'][now.weekday()]}曜日)")
        print("="*60)

        # アラートがあれば先に鳴らす
        if alerts:
            play_alert()
            print("\n" + "🚨"*20)
            print("  ⚠️  アラートがあります")
            print("🚨"*20)
            for a in alerts:
                print(f"  {a}")
            print()

        if active_tasks:
            print(f"\n📋 本日のアクティブタスク: {len(active_tasks)}件")
            print("─"*60)
            run_task_review(client, active_tasks, alerts)
        else:
            print("\n✅ 本日のタスクはありません。")
            print("─"*60)
            run_casual_chat(client)

        print("\n" + "="*60)
        print("  定例会議終了")
        print("="*60 + "\n")
    finally:
        # stdout を戻してログ保存
        sys.stdout = _orig_stdout
    save_daily_report(now, log_buf.getvalue(), alerts)

# ────────────────────────────
if __name__ == "__main__":
    run_standup()
