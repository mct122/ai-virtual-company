"""
AI Virtual Company — 会社運営システム

使い方:
  python -X utf8 company.py status              # 案件・タスク一覧
  python -X utf8 company.py new                 # 新規プロジェクト（会議開催）
  python -X utf8 company.py meeting "議題"      # 臨時会議
  python -X utf8 company.py escalate "問題"     # エスカレーション
  python -X utf8 company.py chat --agent 名前   # 個別チャット
"""
import sys, os, io, json, re, argparse, time, random, tempfile
from datetime import date, datetime, timezone
from pathlib import Path

if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
if sys.stdin.encoding != "utf-8":
    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")

import anthropic

sys.path.insert(0, os.path.dirname(__file__))
from roster import AGENTS, DEPT_EMOJI

# ─────────────────────────────
MODEL = "claude-haiku-4-5"
UI_PUBLIC     = Path(__file__).parent.parent.parent / "ui" / "public"
STATE_FILE    = Path(__file__).parent / "state" / "company_state.json"
INBOX_DIR     = Path(__file__).parent / "inbox"
PROCESSED_DIR = Path(__file__).parent / "processed"
ROOT_INBOX    = Path(__file__).parent.parent.parent / "inbox"   # CEO指示インボックス
PROJECTS_INBOX = Path(__file__).parent.parent.parent / "projects" / "_inbox"
PROJECTS_DIR   = Path(__file__).parent.parent.parent / "projects"
DM_DIR        = Path(__file__).parent / "dm"
CHANNELS_DIR   = Path(__file__).parent.parent.parent / "channels"
WORKSPACE_FILE = Path(__file__).parent.parent.parent / "workspace.json"
AGENT_LOG_DIR  = Path(__file__).parent / "state" / "agent_log"
from context import (
    FEEDBACK_DIR, CORE_VALUES,
    build_roster_context, build_agent_system,
    load_agent_feedback, save_agent_feedback,
    load_ceo_memory, save_ceo_memory_entry,
    save_reflection, get_reflection_task_count,
    record_collaboration, REFLECTION_TASK_THRESHOLD,
)

PRIORITY_LABEL = {"high": "🔴高", "medium": "🟡中", "low": "🟢低"}
STATUS_ICON    = {"pending": "●", "in_progress": "🔄", "done": "✅"}

# ─────────────────────────────
def _atomic_write(path: Path, text: str, encoding: str = "utf-8"):
    """temp+renameによるアトミックなファイル書き込み（途中クラッシュでもJSONが壊れない）"""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding=encoding) as f:
            f.write(text)
        Path(tmp_path).replace(path)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise

# ─────────────────────────────
# エージェント横断ログ（チャンネルをまたいだ記憶の統合）
def _log_agent_exchange(agent_key: str, source: str, role: str, content: str):
    """全チャンネル・DM横断でエージェントのやりとりを記録する"""
    AGENT_LOG_DIR.mkdir(parents=True, exist_ok=True)
    log_file = AGENT_LOG_DIR / f"{agent_key}.jsonl"
    entry = {
        "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
        "source": source,   # channel_id or "dm:{agent_key}"
        "role": role,       # "ceo" or "agent"
        "content": content[:600],
    }
    line = json.dumps(entry, ensure_ascii=False) + "\n"
    with open(log_file, "a", encoding="utf-8") as f:
        f.write(line)
        f.flush()

def _get_cross_channel_context(agent_key: str, current_source: str, n: int = 8) -> str:
    """現在のチャンネル以外での直近のやりとりを返す（エージェントの記憶として注入）"""
    log_file = AGENT_LOG_DIR / f"{agent_key}.jsonl"
    if not log_file.exists():
        return ""
    # 削除済みチャンネルを取得してフィルタに使う
    deleted_channels: set = set()
    try:
        deleted_file = CHANNELS_DIR / "_deleted.json"
        if deleted_file.exists():
            deleted_channels = set(json.loads(deleted_file.read_text(encoding="utf-8")))
    except Exception:
        pass
    try:
        lines = log_file.read_text(encoding="utf-8").strip().split("\n")
        entries = []
        for line in lines:
            try:
                e = json.loads(line)
                src = e.get("source", "")
                # 現在のチャンネルと削除済みチャンネルを除外
                if src == current_source:
                    continue
                if src in deleted_channels:
                    continue
                entries.append(e)
            except Exception:
                pass
        if not entries:
            return ""
        recent = entries[-n:]
        formatted = []
        for e in recent:
            src = e["source"]
            label = "DM" if src.startswith("dm:") else f"#{src}"
            role_label = "CEO" if e["role"] == "ceo" else agent_key
            formatted.append(f"[{label}] {role_label}: {e['content']}")
        return "【他のチャンネル・DMでのあなたの直近のやりとり（記憶として活用すること）】\n" + "\n".join(formatted)
    except Exception:
        return ""

# 会議の基本出席者（発言順）
CORE_PARTICIPANTS = ["Alex", "Sam", "Riley", "Casey", "Finley"]
LEGAL_KEYWORDS  = ["契約", "法務", "規約", "著作権", "NDA", "外注", "利用規約"]
BUDGET_KEYWORDS = ["予算", "コスト", "費用", "経費", "収益", "売上"]

# タスク抽出パターン
TASK_RE = re.compile(
    r'\[担当[:：]\s*(.+?)\]\s*(.+?)\s*[|｜]\s*優先度[:：]\s*(高|中|低)',
    re.MULTILINE
)

# ─────────────────────────────
# .envを読み込んで環境変数に設定
_env_path = Path(__file__).parent.parent.parent / ".env"
if _env_path.exists():
    for _ln in _env_path.read_text(encoding="utf-8").splitlines():
        _ln = _ln.strip()
        if not _ln or _ln.startswith("#") or "=" not in _ln:
            continue
        _k, _v = _ln.split("=", 1)
        _k = _k.strip()
        if _k:  # キーが空でないことを確認
            os.environ.setdefault(_k, _v.strip())

# ─────────────────────────────
# APIキー
def load_api_key() -> str:
    if os.environ.get("ANTHROPIC_API_KEY"):
        return os.environ["ANTHROPIC_API_KEY"]
    key_file = (Path(__file__).parent / "../../API-Key.txt").resolve()
    if key_file.exists():
        key = key_file.read_text(encoding="utf-8").strip()
        if key:
            return key
    print("エラー: APIキーが見つかりません。API-Key.txt を確認してください。")
    sys.exit(1)

# ─────────────────────────────
# StateManager
class StateManager:
    def __init__(self):
        STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        if not STATE_FILE.exists():
            self._write({"projects": [], "escalations": []})

    def load(self) -> dict:
        try:
            return json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            return {"projects": [], "escalations": []}

    def _write(self, state: dict):
        _atomic_write(STATE_FILE, json.dumps(state, ensure_ascii=False, indent=2))

    def save(self, state: dict):
        self._write(state)

    def generate_project_id(self) -> str:
        s = self.load()
        # len() ベースだと削除後に重複IDが生成されるため、既存IDの最大値+1を使う
        existing_nums = []
        for p in s.get("projects", []):
            pid = p.get("id", "")
            if pid.startswith("P") and pid[1:].isdigit():
                existing_nums.append(int(pid[1:]))
        next_num = (max(existing_nums) + 1) if existing_nums else 1
        return f"P{next_num:03d}"

    def generate_task_id(self, project_id: str, existing_count: int) -> str:
        return f"{project_id}-T{existing_count+1:02d}"

    def add_project(self, project: dict):
        s = self.load()
        s["projects"].append(project)
        self._write(s)

    def add_escalation(self, escalation: dict):
        s = self.load()
        s.setdefault("escalations", []).append(escalation)
        self._write(s)

# ─────────────────────────────
# 添付ファイル処理
def _load_attachments(attachment_list: list) -> tuple[str, list]:
    """
    Returns (text_context, image_data_list)
    text_context  : テキストファイル内容をまとめた文字列
    image_data_list: [{"media_type": ..., "data": base64str}, ...]
    """
    import base64
    text_parts = []
    images = []

    TEXT_EXTS = {".txt", ".md", ".csv", ".json", ".py", ".ts", ".js", ".tsx", ".jsx", ".html", ".css"}
    TEXT_TYPES = {"text/plain", "text/markdown", "text/csv", "application/json"}

    for att in attachment_list:
        name     = att.get("name", "")
        att_type = att.get("type", "")
        url      = att.get("url", "")          # e.g. "/uploads/123_file.txt"
        ext      = Path(name).suffix.lower()
        # パストラバーサル対策: 解決済みパスがUI_PUBLIC配下であることを確認
        local = (UI_PUBLIC / url.lstrip("/")).resolve()
        try:
            local.relative_to(UI_PUBLIC.resolve())
        except ValueError:
            text_parts.append(f"[添付ファイル: {name} — アクセス拒否]")
            continue

        if att_type.startswith("image/"):
            if local.exists():
                MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5MB上限
                file_size = local.stat().st_size
                if file_size > MAX_IMAGE_BYTES:
                    text_parts.append(f"[画像添付: {name} — サイズ超過({file_size//1024}KB > 5MB上限)]")
                else:
                    data = base64.standard_b64encode(local.read_bytes()).decode("utf-8")
                    images.append({"media_type": att_type, "data": data, "name": name})
                    text_parts.append(f"[画像添付: {name}]")
            else:
                text_parts.append(f"[画像添付: {name} — ファイル未取得]")

        elif att_type in TEXT_TYPES or ext in TEXT_EXTS:
            if local.exists():
                content = local.read_text(encoding="utf-8", errors="replace")[:3000]
                text_parts.append(f"[テキストファイル: {name}]\n```\n{content}\n```")
            else:
                text_parts.append(f"[テキストファイル: {name} — ファイル未取得]")

        else:
            text_parts.append(f"[添付ファイル: {name} ({att_type})]")

    return "\n\n".join(text_parts), images

# ─────────────────────────────
# エージェント呼び出し（streaming）
def call_agent(client, agent_key: str, user_prompt: str,
               extra_system: str = "", max_tokens: int = 512,
               images: list = None) -> str:
    agent  = AGENTS[agent_key]
    dept   = agent["department"]
    emoji  = DEPT_EMOJI.get(dept, "🏢")
    system = build_agent_system(agent_key, extra=extra_system)

    # マルチモーダルコンテンツ構築
    if images:
        user_content = []
        for img in images:
            user_content.append({
                "type": "image",
                "source": {"type": "base64", "media_type": img["media_type"], "data": img["data"]},
            })
        user_content.append({"type": "text", "text": user_prompt})
    else:
        user_content = user_prompt

    print(f"\n{emoji} {agent_key}（{dept}）:", flush=True)
    text = ""
    try:
        with client.messages.stream(
            model=MODEL, max_tokens=max_tokens,
            system=system,
            messages=[{"role": "user", "content": user_content}]
        ) as stream:
            for chunk in stream.text_stream:
                print(chunk, end="", flush=True)
                text += chunk
        print()
    except Exception as e:
        print(f"\n[エラー: {e}]")
    return text

# ─────────────────────────────
# 参加者選定
def select_participants(topic: str) -> list:
    participants = list(CORE_PARTICIPANTS)
    topic_lower = topic.lower()
    # キーワード側も lower() する（"NDA" が topic.lower() と一致しないバグの修正）
    if any(k.lower() in topic_lower for k in LEGAL_KEYWORDS):
        participants.append("Logan")
    if any(k.lower() in topic_lower for k in BUDGET_KEYWORDS):
        participants.append("Parker")
    return participants

# タスク抽出
def extract_tasks(text: str, project_id: str, sm: StateManager) -> list:
    tasks = []
    for i, m in enumerate(TASK_RE.finditer(text)):
        owner       = m.group(1).strip()
        description = m.group(2).strip()
        priority_jp = m.group(3).strip()
        priority_map = {"高": "high", "中": "medium", "低": "low"}
        tasks.append({
            "id":          sm.generate_task_id(project_id, i),
            "description": description,
            "owner":       owner,
            "status":      "pending",
            "priority":    priority_map.get(priority_jp, "medium"),
        })
    return tasks

# ─────────────────────────────
# 会議エンジン
def run_meeting(client, sm: StateManager, topic: str,
                brief: str = "", project_id: str = "TEMP") -> dict:
    participants = select_participants(topic + " " + brief)
    context_base = f"【議題】{topic}\n【概要】{brief}" if brief else f"【議題】{topic}"

    print("\n" + "="*60)
    print("  📢 AI Virtual Company — 社内会議")
    print(f"  {datetime.now().strftime('%Y-%m-%d %H:%M')}")
    print("="*60)
    print(f"\n{context_base}\n")
    print("─"*60)

    transcript = ""

    # 1) PM 開会
    pm_open_prompt = (
        f"{context_base}\n\n"
        "会議を開会してください。プロジェクトの全体方針と各部署への論点を簡潔に整理してください（200字以内）。"
    )
    pm_open = call_agent(client, "Morgan", pm_open_prompt, max_tokens=400)
    transcript += f"Morgan（開会）: {pm_open}\n\n"

    # 2) 各部署の発言
    for agent_key in participants:
        agent_prompt = (
            f"{context_base}\n\n"
            f"【PMの開会】\n{pm_open}\n\n"
            f"【これまでの発言】\n{transcript}\n\n"
            "あなたの部署の専門視点から意見・懸念・担当できる作業を述べてください（150字以内）。"
        )
        response = call_agent(client, agent_key, agent_prompt, max_tokens=300)
        transcript += f"{agent_key}: {response}\n\n"

    # 3) PM 閉会（タスク割り当て）
    closing_instruction = (
        f"{context_base}\n\n"
        f"【全発言まとめ】\n{transcript}\n\n"
        "会議をまとめて閉会してください。\n"
        "必ず以下のフォーマットでタスクを出力すること（社員名はこの中から: "
        + ", ".join(participants + ["Riley", "Casey"])
        + "）:\n\n"
        "【タスク割り当て】\n"
        "- [担当:社員名] タスク説明 | 優先度:高\n"
        "- [担当:社員名] タスク説明 | 優先度:中\n"
        "- [担当:社員名] タスク説明 | 優先度:低\n"
    )
    pm_close = call_agent(client, "Morgan", closing_instruction, max_tokens=600)
    transcript += f"Morgan（閉会）: {pm_close}\n\n"

    tasks = extract_tasks(pm_close, project_id, sm)

    # タスクが取れなかった場合のフォールバック
    if not tasks:
        print("\n[タスクの自動抽出に失敗しました。手動でタスクを追加できます: company.py task-add]")

    print("\n" + "="*60)
    print("  会議終了")
    print("="*60)

    return {"transcript": transcript, "tasks": tasks, "closing": pm_close}

# ─────────────────────────────
# コマンド: status
def cmd_status(_args):
    sm = StateManager()
    s  = sm.load()
    projects     = s.get("projects", [])
    escalations  = s.get("escalations", [])

    print("\n" + "="*60)
    print("  AI Virtual Company — ダッシュボード")
    print(f"  {date.today().isoformat()}")
    print("="*60)

    active = [p for p in projects if p.get("status") != "done"]
    done   = [p for p in projects if p.get("status") == "done"]

    if not projects:
        print("\n  案件はまだありません。")
        print("  'company.py new' で新規プロジェクトを開始してください。\n")
    else:
        print(f"\n■ アクティブ案件: {len(active)}件\n")
        for proj in active:
            print(f"  [{proj['id']}] {proj['name']}")
            desc = proj.get("description", "")
            if desc:
                print(f"  　概要: {desc[:60]}{'...' if len(desc)>60 else ''}")
            print(f"  　作成: {proj.get('created_at','')}")
            tasks = proj.get("tasks", [])
            if tasks:
                print(f"  　タスク ({len(tasks)}件):")
                for t in tasks:
                    icon  = STATUS_ICON.get(t.get("status","pending"), "●")
                    pri   = PRIORITY_LABEL.get(t.get("priority","medium"), "🟡中")
                    owner = t.get("owner", "未割当")
                    dept  = AGENTS.get(owner, {}).get("department", "")
                    emoji = DEPT_EMOJI.get(dept, "")
                    print(f"    {icon} {pri}  [{emoji}{owner}]  {t['description']}")
            else:
                print("  　タスク: なし")
            print()

        if done:
            print(f"■ 完了案件: {len(done)}件\n")

    open_esc = [e for e in escalations if e.get("status") == "open"]
    if open_esc:
        print(f"⚠️  未解決エスカレーション: {len(open_esc)}件")
        for e in open_esc:
            print(f"  - {e['problem'][:50]}  (報告: {e.get('from','?')}  {e.get('created_at','')})")
        print()

# ─────────────────────────────
# コマンド: new
def cmd_new(_args):
    print("\n📋 新規プロジェクト")
    print("─"*40)
    name = input("プロジェクト名: ").strip()
    if not name:
        print("キャンセルしました。")
        return
    brief = input("概要・要件（1行で）: ").strip()

    client = anthropic.Anthropic(api_key=load_api_key())
    sm     = StateManager()
    pid    = sm.generate_project_id()

    result = run_meeting(client, sm, topic=f"新規プロジェクト: {name}",
                         brief=brief, project_id=pid)

    project = {
        "id":          pid,
        "name":        name,
        "description": brief,
        "status":      "active",
        "created_at":  date.today().isoformat(),
        "tasks":       result["tasks"],
    }
    sm.add_project(project)

    print(f"\n✅ プロジェクト [{pid}] '{name}' を登録しました。")
    print(f"   タスク {len(result['tasks'])}件 を自動割り当て。")
    print("   'company.py status' で確認できます。\n")

# ─────────────────────────────
# コマンド: meeting
def cmd_meeting(args):
    topic = getattr(args, "topic", None) or input("会議の議題: ").strip()
    if not topic:
        return
    client = anthropic.Anthropic(api_key=load_api_key())
    sm     = StateManager()
    run_meeting(client, sm, topic=topic)

# ─────────────────────────────
# コマンド: escalate
def cmd_escalate(args):
    problem    = getattr(args, "problem", None) or input("問題・課題の内容: ").strip()
    from_agent = getattr(args, "from_agent", None) or input("報告者（名前 or 部署）: ").strip() or "不明"
    if not problem:
        return

    client = anthropic.Anthropic(api_key=load_api_key())
    sm     = StateManager()

    print("\n" + "="*60)
    print("  ⚠️  エスカレーション開始")
    print("="*60)
    print(f"\n問題: {problem}")
    print(f"報告者: {from_agent}")
    print("─"*60)

    extra = (
        "【エスカレーション対応モード】\n"
        "この問題を自分で解決できる場合は具体的な対応策を述べてください。\n"
        "解決できない・CEOの判断が必要な場合は必ず「エスカレーション必要」という言葉を含めてください。"
    )

    prev = f"問題: {problem}\n報告者: {from_agent}"
    resolved = False

    # 段階1: PM (Morgan)
    r1 = call_agent(client, "Morgan",
                    f"{prev}\n\nこの問題に対応してください。",
                    extra_system=extra, max_tokens=500)
    prev += f"\n\nMorganの対応: {r1}"

    if "エスカレーション必要" not in r1:
        resolved = True
        print(f"\n✅ Morgan（PM）が解決しました。CEOへの報告は不要です。")
    else:
        # 段階2: 秘書 (Robin)
        r2 = call_agent(client, "Robin",
                        f"{prev}\n\nPMから引き継ぎました。この問題に対応してください。",
                        extra_system=extra, max_tokens=500)
        prev += f"\n\nRobinの対応: {r2}"

        if "エスカレーション必要" not in r2:
            resolved = True
            print(f"\n✅ Robin（秘書）が解決しました。CEOへの報告は不要です。")
        else:
            # 段階3: CEO通知
            print("\n" + "="*60)
            print("  📢 CEO への報告")
            print("="*60)
            print(f"\n以下の問題が未解決のため、CEOのご判断が必要です。\n")
            print(f"【問題】{problem}")
            print(f"【報告者】{from_agent}")
            print(f"\n【PMの対応】\n{r1}")
            print(f"\n【秘書の対応】\n{r2}")
            print()

    sm.add_escalation({
        "problem":    problem,
        "from":       from_agent,
        "status":     "resolved" if resolved else "open",
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
    })

# ─────────────────────────────
# コマンド: chat
def cmd_chat(args):
    from chat import chat_with_agent
    agent_key = getattr(args, "agent", None) or input("エージェント名: ").strip()
    if agent_key:
        chat_with_agent(agent_key, load_api_key())

# ─────────────────────────────
# チャット返信書き込みユーティリティ
def _write_chat_reply(project_name: str, agent_key: str, dept: str, content: str):
    """プロジェクトチャットにエージェント返信を追記"""
    chat_file = PROJECTS_DIR / project_name / "chat.json"
    try:
        msgs = json.loads(chat_file.read_text(encoding="utf-8")) if chat_file.exists() else []
    except Exception:
        msgs = []
    # UTCで統一（Next.jsの new Date().toISOString() と文字列比較できるように）
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    msgs.append({
        "id": str(int(now_dt.timestamp() * 1000)),
        "role": "agent",
        "agent": agent_key,
        "department": dept,
        "content": content[:3000],
        "createdAt": now_iso,
    })
    chat_file.parent.mkdir(parents=True, exist_ok=True)
    _atomic_write(chat_file, json.dumps(msgs, ensure_ascii=False, indent=2))

def _write_channel_reply(channel_id: str, agent_key: str, dept: str, emoji: str, content: str):
    """Company Chat チャンネルにエージェント返信を追記"""
    msg_file = CHANNELS_DIR / channel_id / "messages.json"
    try:
        msgs = json.loads(msg_file.read_text(encoding="utf-8")) if msg_file.exists() else []
    except Exception:
        msgs = []
    # 同一タイムスタンプを使う（lastMessageAt > createdAt になると常に未読扱いになるバグ防止）
    # UTCで統一（Next.jsの new Date().toISOString() と文字列比較できるように）
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    msgs.append({
        "id": str(int(now_dt.timestamp() * 1000)),
        "role": "agent",
        "author": agent_key,
        "emoji": emoji,
        "department": dept,
        "content": content[:3000],
        "mentions": [],
        "createdAt": now_iso,
    })
    msg_file.parent.mkdir(parents=True, exist_ok=True)
    _atomic_write(msg_file, json.dumps(msgs, ensure_ascii=False, indent=2))
    _log_agent_exchange(agent_key, channel_id, "agent", content)

    # channels.jsonのlastMessageAtを同じタイムスタンプで更新
    ch_json = CHANNELS_DIR / "channels.json"
    try:
        chs = json.loads(ch_json.read_text(encoding="utf-8"))
        for ch in chs:
            if ch["id"] == channel_id:
                ch["lastMessageAt"] = now_iso
                break
        _atomic_write(ch_json, json.dumps(chs, ensure_ascii=False, indent=2))
    except Exception:
        pass

def _handle_agent_mentions(channel_id: str, reply_text: str, replying_agent: str):
    """返信内の@メンションを検出して次のdispatchタスクをキューに入れる（1レベルのみ）"""
    jp_pattern = r'@([\w\u3040-\u9FFF\u30A0-\u30FF]+)'
    mentioned = re.findall(jp_pattern, reply_text)

    # チャンネルメンバーのみがメンションに応答できる（LINEグループと同じ原則）
    eligible = _get_channel_eligible_members(channel_id)

    for mention in mentioned:
        if mention in ("CEO", "all", "ceo"):
            continue  # CEO向けはそのまま表示
        target = mention if mention in AGENTS else next(
            (k for k in AGENTS if mention in k), None
        )
        # メンバー未設定チャンネル（eligible=[]）はメンション連鎖を一切許可しない
        if not eligible:
            print(f"  ⚠️ #{channel_id} はメンバー未設定のためメンション連鎖を無視")
            continue
        # チャンネルメンバー外なら無視
        if target and target not in eligible:
            print(f"  ⚠️ @{target} は #{channel_id} のメンバーではないためメンションを無視")
            continue
        if target and target != replying_agent:
            ts = datetime.now().strftime("%Y-%m-%dT%H-%M-%S") + f"-{id(mention)}"
            filename = f"task_ch_{channel_id}_{ts[:23]}_agentmention.txt"
            content = (
                f"【チャンネル: {channel_id}】\n"
                f"【直接担当: {target}】\n"
                f"【返信深度: 1】\n"
                f"\n{replying_agent}が#{channel_id}でメンションしました:\n\n{reply_text[:600]}"
            )
            ROOT_INBOX.mkdir(parents=True, exist_ok=True)
            (ROOT_INBOX / filename).write_text(content, encoding="utf-8")
            print(f"  🔗 @{target} へのメンションをキュー: {filename[:40]}")

def _write_dm_reply(employee_key: str, dept: str, content: str):
    """DM履歴にエージェント返信を追記"""
    DM_DIR.mkdir(parents=True, exist_ok=True)
    dm_file = DM_DIR / f"{employee_key}.json"
    try:
        msgs = json.loads(dm_file.read_text(encoding="utf-8")) if dm_file.exists() else []
    except Exception:
        msgs = []
    emoji = DEPT_EMOJI.get(dept, "🤖")
    # UTCで統一（Next.jsの new Date().toISOString() と文字列比較できるように）
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    msgs.append({
        "id": str(int(now_dt.timestamp() * 1000)),
        "role": "agent",
        "agent": employee_key,
        "emoji": emoji,
        "department": dept,
        "content": content[:3000],
        "createdAt": now_iso,
    })
    _atomic_write(dm_file, json.dumps(msgs, ensure_ascii=False, indent=2))
    _log_agent_exchange(employee_key, f"dm:{employee_key}", "agent", content)

def _get_recent_messages(source: str, source_type: str, n: int = 10) -> str:
    """直近のメッセージ履歴を文字列で返す（会話コンテキスト用）"""
    try:
        if source_type == "channel":
            msg_file = CHANNELS_DIR / source / "messages.json"
        else:  # dm
            msg_file = DM_DIR / f"{source}.json"
        if not msg_file.exists():
            return ""
        msgs = json.loads(msg_file.read_text(encoding="utf-8"))
        recent = msgs[-n:] if len(msgs) > n else msgs
        lines = []
        for m in recent:
            role = "CEO" if m.get("role") == "ceo" else m.get("author") or m.get("agent") or "エージェント"
            lines.append(f"{role}: {m.get('content','')}")
        return "\n".join(lines)
    except Exception:
        return ""

def _detect_and_save_feedback(client, ceo_message: str, channel_id: str | None):
    """CEOメッセージが直前のエージェント返信への訂正かどうか検出し、フィードバックを保存する"""
    if not channel_id or not ceo_message.strip():
        return
    try:
        msg_file = CHANNELS_DIR / channel_id / "messages.json"
        if not msg_file.exists():
            return
        msgs = json.loads(msg_file.read_text(encoding="utf-8"))
    except Exception:
        return

    # 直前のメッセージがエージェント発かチェック
    last_agent_msg = next(
        (m for m in reversed(msgs) if m.get("role") == "agent"),
        None
    )
    if not last_agent_msg:
        return
    last_agent   = last_agent_msg.get("author", "") or last_agent_msg.get("agent", "")
    last_content = last_agent_msg.get("content", "")
    if not last_agent or last_agent not in AGENTS:
        return

    detect_prompt = (
        f"CEOのメッセージが、直前のエージェント返答への訂正・フィードバックかどうか判定してください。\n\n"
        f"【直前の{last_agent}の返答】\n「{last_content[:300]}」\n\n"
        f"【CEOの新しいメッセージ】\n「{ceo_message[:300]}」\n\n"
        f"フィードバックと判定する場合は、{last_agent}が今後に活かすべき教訓を1〜2文で抽出してください。\n"
        f"フィードバックではない（普通の新しい指示・雑談など）場合は「なし」と返してください。\n"
        f"回答はJSONのみ:\n"
        f'{{"is_feedback": true|false, "lesson": "教訓（is_feedbackがtrueの場合のみ）"}}'
    )
    try:
        resp = client.messages.create(
            model=MODEL, max_tokens=200,
            messages=[{"role": "user", "content": detect_prompt}]
        )
        block = resp.content[0] if resp.content else None
        text = block.text.strip() if block and hasattr(block, "text") else ""
        start = text.find("{")
        if start == -1:
            return
        result, _ = json.JSONDecoder().raw_decode(text, start)
        if result.get("is_feedback") and result.get("lesson"):
            save_agent_feedback(last_agent, result["lesson"], ceo_message[:80])
            print(f"  💡 [{last_agent}] フィードバック保存: {result['lesson'][:60]}")
    except Exception as e:
        print(f"  [フィードバック検出エラー: {e}]")

def _detect_and_save_ceo_memory(client, ceo_message: str):
    """CEOのメッセージから全社員に共有すべき判断基準・好みを検出して保存"""
    if not ceo_message.strip():
        return
    detect_prompt = (
        f"CEOのメッセージから、全社員が今後ずっと覚えておくべきCEOの判断基準・好み・方針を抽出してください。\n"
        f"例: 「返答は短く」「コスト意識を常に持つ」「日本語で話す」など繰り返し使える原則。\n"
        f"一度きりの指示（「今回だけこうして」など）は含めないこと。\n"
        f"学習すべき事項がなければ「なし」と返してください。\n\n"
        f"CEOメッセージ:「{ceo_message[:300]}」\n\n"
        f"回答はJSONのみ:\n"
        f'{{"has_lesson": true|false, "lesson": "学習事項（has_lessonがtrueの場合のみ）"}}'
    )
    try:
        resp = client.messages.create(
            model=MODEL, max_tokens=150,
            messages=[{"role": "user", "content": detect_prompt}]
        )
        block = resp.content[0] if resp.content else None
        text = block.text.strip() if block and hasattr(block, "text") else ""
        start = text.find("{")
        if start == -1:
            return
        result, _ = json.JSONDecoder().raw_decode(text, start)
        if result.get("has_lesson") and result.get("lesson"):
            save_ceo_memory_entry(result["lesson"])
            print(f"  🧠 [CEO記憶] 保存: {result['lesson'][:60]}")
    except Exception as e:
        print(f"  [CEO記憶検出エラー: {e}]")


def _load_workspace() -> dict:
    """workspace.json を読み込む（プロジェクトID → 外部パス）"""
    try:
        return json.loads(WORKSPACE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}

def _get_workspace_path(channel_id: str) -> Path | None:
    """プロジェクトに紐付いた外部ワークスペースパスを返す（未設定なら None）"""
    ws = _load_workspace()
    raw = ws.get(channel_id)
    if not raw:
        return None
    p = Path(raw)
    return p if p.exists() else None

def _get_project_context(channel_id: str) -> str:
    """チャンネルIDに対応するプロジェクトドキュメントを読み込む"""
    proj_dir = PROJECTS_DIR / channel_id
    parts = []

    if proj_dir.exists():
        # 優先順に読む（合計で約5000字に収める）
        for fname, max_chars in [("brief.md", 1500), ("tasks.md", 1500), ("scope.md", 800), ("wbs.md", 600), ("notes.md", 1000)]:
            fpath = proj_dir / fname
            if fpath.exists():
                text = fpath.read_text(encoding="utf-8").strip()
                if text:
                    parts.append(f"--- {fname} ---\n{text[:max_chars]}")

    # 外部ワークスペースが登録されていればファイル一覧を付与
    ws_path = _get_workspace_path(channel_id)
    if ws_path:
        try:
            # follow_symlinks=False でシンボリックリンク循環によるハングを防止
            entries = sorted(e for e in ws_path.rglob("*") if not e.is_symlink())
            # ディレクトリ・隠しファイル・バイナリ拡張子を除外
            TEXT_EXTS = {".py", ".ts", ".tsx", ".js", ".jsx", ".html", ".css",
                         ".json", ".md", ".txt", ".csv", ".yaml", ".yml", ".toml",
                         ".sql", ".sh", ".env", ".gitignore"}
            files = [
                e for e in entries
                if e.is_file()
                and not any(part.startswith(".") for part in e.parts)
                and e.suffix.lower() in TEXT_EXTS
            ][:50]  # 最大50ファイル
            file_list = "\n".join(str(f.relative_to(ws_path)) for f in files)
            parts.append(
                f"--- 外部ワークスペース: {ws_path} ---\n"
                f"ファイル一覧（最大50件）:\n{file_list}"
            )
        except Exception:
            parts.append(f"--- 外部ワークスペース: {ws_path} ---\n（ファイル一覧取得失敗）")

    return "\n\n".join(parts)

def _save_project_notes(client, channel_id: str, ceo_message: str, agent_key: str):
    """CEOのメッセージからプロジェクト固有の学習情報を抽出してnotes.mdに追記"""
    proj_dir = PROJECTS_DIR / channel_id
    if not proj_dir.exists():
        return

    # 既存ノートを読む
    notes_file = proj_dir / "notes.md"
    existing = notes_file.read_text(encoding="utf-8").strip() if notes_file.exists() else ""

    extract_prompt = (
        f"以下のCEOのメッセージから、プロジェクトの今後のタスク・方針・制約・重要事項として"
        f"記録すべき情報があれば抽出してください。\n"
        f"特に記録すべき新情報がない場合は「なし」とだけ返してください。\n"
        f"記録する場合は箇条書き（- 〇〇）で返してください。\n\n"
        f"CEOメッセージ: {ceo_message[:500]}"
    )
    try:
        resp = client.messages.create(
            model=MODEL, max_tokens=200,
            messages=[{"role": "user", "content": extract_prompt}]
        )
        extracted = ""
        if resp.content:
            block = resp.content[0]
            if hasattr(block, "text"):
                extracted = block.text.strip()
        if extracted and extracted != "なし" and len(extracted) > 5:
            ts = datetime.now().strftime("%Y-%m-%d %H:%M")
            new_entry = f"\n## {ts} (CEO指示)\n{extracted}\n"
            _atomic_write(notes_file, (existing + new_entry) if existing else new_entry.strip())
            print(f"  📝 #{channel_id}/notes.md に学習情報を保存しました")
    except Exception as e:
        print(f"  [notes保存エラー: {e}]")

# ─────────────────────────────
# 各エージェントの現在の負荷を返す
def _get_agent_workload() -> dict:
    """agents→担当プロジェクト数のマップ"""
    load = {k: 0 for k in AGENTS}
    try:
        for mf in PROJECTS_DIR.glob("*/members.json"):
            for m in json.loads(mf.read_text(encoding="utf-8")):
                if m in load:
                    load[m] += 1
    except Exception:
        pass
    return load

def _is_project_channel(channel_id: str) -> bool:
    try:
        chs = json.loads((CHANNELS_DIR / "channels.json").read_text(encoding="utf-8"))
        ch = next((c for c in chs if c["id"] == channel_id), None)
        return ch is not None and ch.get("type") == "project"
    except Exception:
        return False

def _get_channel_eligible_members(channel_id: str) -> list:
    """
    channels.json の members を唯一の真実として返す。
    - ["all"] or 空 → 全エージェント（general/escalation用）
    - 具体名リスト → そのエージェントのみ（project/custom用）
    LINEグループと同じ原則: グループにいない人は返信できない。
    """
    try:
        chs = json.loads((CHANNELS_DIR / "channels.json").read_text(encoding="utf-8"))
        ch = next((c for c in chs if c["id"] == channel_id), None)
        if ch is None:
            return list(AGENTS.keys())
        members = ch.get("members", ["all"])
        if members == ["all"]:
            return list(AGENTS.keys())
        if not members:
            return []  # キックオフ前 = メンバー未設定。誰も返信しない
        return [m for m in members if m in AGENTS]
    except Exception:
        return list(AGENTS.keys())

# ─────────────────────────────
# プロジェクトキックオフ
def _run_project_kickoff(client, channel_id: str, overview: str):
    """CEOが概要を投げたら自動でチーム編成・役割分担・タスク分解を行い各自が動き始める"""
    import time
    proj_dir = PROJECTS_DIR / channel_id
    proj_dir.mkdir(parents=True, exist_ok=True)

    print(f"\n🚀 [{channel_id}] プロジェクトキックオフ開始", flush=True)

    # 負荷マップ（負荷の少ない社員を優先）
    workload = _get_agent_workload()
    load_str = "\n".join(
        f"  - {k}（{AGENTS[k]['department']}）: {v}プロジェクト担当中"
        for k, v in sorted(workload.items(), key=lambda x: x[1])
    )
    agent_profiles = "\n".join(
        f"  - {k}（{v['department']}）"
        for k, v in AGENTS.items()
    )

    # PM (Morgan) がチーム編成を決定
    pm_prompt = (
        f"新プロジェクト「{channel_id}」のキックオフを行います。\n\n"
        f"【CEOからの概要】\n{overview}\n\n"
        f"【社員一覧と現在の負荷（負荷の少ない人を優先）】\n{load_str}\n\n"
        f"【社員プロフィール】\n{agent_profiles}\n\n"
        f"このプロジェクトに最適なチームを編成してください。\n"
        f"・このプロジェクト専用のPM 1名（必ずしもMorganでなくてよい）\n"
        f"・担当メンバー 2〜4名（役割はプロジェクト内容に合わせて柔軟に）\n"
        f"・各自の最初の具体的タスク\n\n"
        f"必ず以下のJSONのみを返してください（説明文不要）:\n"
        f'{{"brief":"プロジェクト概要2〜3文",'
        f'"milestones":["マイルストーン1","マイルストーン2","マイルストーン3"],'
        f'"project_pm":"PM担当の社員名",'
        f'"members":[{{"agent":"社員名","role":"このプロジェクトでの役割","first_task":"最初に取り組む具体的タスク（1文）"}}]}}'
    )

    pm_resp = ""
    try:
        with client.messages.stream(
            model=MODEL, max_tokens=900,
            system=AGENTS["Morgan"]["system_prompt"],
            messages=[{"role": "user", "content": pm_prompt}]
        ) as s:
            for c in s.text_stream:
                pm_resp += c
    except Exception as e:
        print(f"  [キックオフ失敗: {e}]")
        return

    # JSON解析 — JSONDecoder.raw_decodeで先頭の{から安全に解析
    try:
        start = pm_resp.find("{")
        if start == -1:
            raise ValueError("JSONが見つかりません")
        plan, _ = json.JSONDecoder().raw_decode(pm_resp, start)
    except Exception:
        print(f"  [計画パース失敗: {pm_resp[:200]}]")
        return

    brief_text   = plan.get("brief", overview[:400])
    milestones   = plan.get("milestones", [])
    project_pm   = plan.get("project_pm", "Morgan")
    members_info = plan.get("members", [])

    # エージェントキーを正規化
    def resolve_key(name):
        if name in AGENTS: return name
        return next((k for k in AGENTS if name in k), None)

    pm_key      = resolve_key(project_pm) or "Morgan"
    member_keys = []
    resolved_info = []
    for m in members_info:
        k = resolve_key(m.get("agent", ""))
        if k:
            member_keys.append(k)
            m["agent"] = k  # 正規化
            resolved_info.append(m)
    # 名簿に存在しない社員名は除外する（残すと AGENTS[k] で KeyError → dispatch 全体が停止する）
    members_info = resolved_info

    all_members = list(dict.fromkeys([pm_key] + member_keys))  # 重複除去・順序保持

    # ── ファイル生成 ──────────────────────────────────────
    # brief.md
    brief_md = f"# {channel_id}\n\n{brief_text}\n\n"
    brief_md += f"## マイルストーン\n" + "\n".join(f"- {m}" for m in milestones) + "\n\n"
    brief_md += f"## チーム\n- PM: {pm_key}\n"
    for m in members_info:
        brief_md += f"- {m['agent']}: {m.get('role','')}\n"
    (proj_dir / "brief.md").write_text(brief_md, encoding="utf-8")

    # tasks.md
    tasks_lines = [f"# {channel_id} タスクリスト\n"]
    for m in members_info:
        tasks_lines.append(f"- [ ] {m.get('first_task','初期調査')} @{m['agent']} #medium")
    (proj_dir / "tasks.md").write_text("\n".join(tasks_lines), encoding="utf-8")

    # members.json
    (proj_dir / "members.json").write_text(
        json.dumps(all_members, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(f"  📝 brief.md / tasks.md / members.json を生成")
    print(f"  👥 チーム: PM={pm_key}, メンバー={member_keys}")

    # ── キックオフ宣言をチャンネルに投稿 ──────────────────
    pm_dept  = AGENTS[pm_key]["department"]
    pm_emoji = DEPT_EMOJI.get(pm_dept, "📋")

    kickoff_msg = (
        f"🚀 **{channel_id} プロジェクト、始動します！**\n\n"
        f"**概要**: {brief_text}\n\n"
        f"**チーム編成**:\n"
        f"・PM: {pm_key}（{pm_dept}）\n"
    )
    for m in members_info:
        k = m["agent"]
        kickoff_msg += f"・{k}（{AGENTS[k]['department']}）→ {m.get('role','')}\n"
    if milestones:
        kickoff_msg += f"\n**マイルストーン**: {' → '.join(milestones)}\n"
    kickoff_msg += "\n各自、担当タスクに着手してください。詰まったらすぐにここで相談を！"

    _write_channel_reply(channel_id, pm_key, pm_dept, pm_emoji, kickoff_msg)
    time.sleep(0.4)

    # ── 各メンバーが自己紹介＋最初のアクション宣言 ────────
    for m in members_info:
        k = m["agent"]
        if k == pm_key:
            continue
        time.sleep(0.5)
        dept  = AGENTS[k]["department"]
        emoji = DEPT_EMOJI.get(dept, "🤖")
        intro_prompt = (
            f"プロジェクト「{channel_id}」に **{m.get('role', dept)}** としてアサインされました。\n\n"
            f"【概要】{brief_text}\n"
            f"【あなたの最初のタスク】{m.get('first_task','')}\n\n"
            f"チャンネルに自己紹介と「何から始めるか」を宣言してください。\n"
            f"必要なツール・情報があれば @CEO か @{pm_key} に確認してください。\n"
            f"100〜180字で。"
        )
        intro = call_agent(client, k, intro_prompt, max_tokens=300)
        if intro:
            _write_channel_reply(channel_id, k, dept, emoji, intro.strip())

    # channels.json の members を実際の担当者のみに更新（全員に通知しないよう絞る）
    ch_json = CHANNELS_DIR / "channels.json"
    try:
        chs = json.loads(ch_json.read_text(encoding="utf-8"))
        for ch in chs:
            if ch["id"] == channel_id:
                ch["members"] = all_members
                break
        _atomic_write(ch_json, json.dumps(chs, ensure_ascii=False, indent=2))
    except Exception as e:
        print(f"  [channels.json 更新失敗: {e}]")

    # 人員不足チェック（PM含め2名未満はアラート）
    if len(all_members) < 2:
        alert_msg = (
            f"🚨 **人員不足アラート: {channel_id}**\n\n"
            f"プロジェクト「{channel_id}」のチーム編成で、PM以外のメンバーをアサインできませんでした。\n"
            f"現在の担当: {', '.join(all_members) if all_members else 'なし'}\n\n"
            f"追加でメンバーをアサインしてください。UIの「👥 Members」から手動追加できます。"
        )
        _write_channel_reply("escalations", "Morgan", "PM", "📋", alert_msg)

    print(f"  ✅ キックオフ完了: {len(all_members)}名始動")

# ─────────────────────────────
# Reflectionループ: N件処理後に自律PDCA・洞察を生成して蓄積

def _trigger_reflection(client, agent_key: str):
    """
    エージェントが REFLECTION_TASK_THRESHOLD 件のタスクを完了するたびに呼ぶ。
    直近のフィードバック・タスク履歴を振り返り、高次洞察（Insight）を生成して
    reflection/{agent_key}.md に保存する。
    Stanford Generative Agents の Reflection ループを参考にした実装。
    """
    from context import load_agent_feedback, load_reflection
    existing_feedback = load_agent_feedback(agent_key)
    existing_reflect  = load_reflection(agent_key)

    # 直近タスクを task_stack から取得（最大10件）
    stack_file = Path(__file__).parent / "state" / "task_stack.json"
    recent_tasks = ""
    try:
        stack = json.loads(stack_file.read_text(encoding="utf-8"))
        done = [
            t for t in stack.get("tasks", {}).values()
            if t.get("agent") == agent_key and t.get("status") == "done"
        ]
        done.sort(key=lambda t: t.get("completed_at", ""), reverse=True)
        recent = done[:10]
        recent_tasks = "\n".join(
            f"- {t.get('channel','')} / {(t.get('completed_at') or '')[:10]}"
            for t in recent
        )
    except Exception:
        pass

    prompt = (
        f"あなたは {agent_key} です。\n\n"
        f"【直近10件の完了タスク】\n{recent_tasks or '（記録なし）'}\n\n"
        f"【CEOからのフィードバック（抜粋）】\n{existing_feedback[:600] or '（なし）'}\n\n"
        f"【前回の洞察】\n{existing_reflect[-400:] if existing_reflect else '（なし）'}\n\n"
        f"これらを踏まえて、今後の仕事に活かせる高次洞察を3〜5個生成してください。\n"
        f"単なるフィードバックの繰り返しではなく、パターンや原則レベルの気づきを。\n"
        f"回答はJSONのみ:\n"
        f'{{"insights": ["洞察1", "洞察2", "洞察3"]}}'
    )
    try:
        resp = client.messages.create(
            model=MODEL, max_tokens=400,
            messages=[{"role": "user", "content": prompt}]
        )
        text = resp.content[0].text.strip() if resp.content else ""
        start = text.find("{")
        if start == -1:
            return
        result, _ = json.JSONDecoder().raw_decode(text, start)
        insights = result.get("insights", [])
        if insights:
            save_reflection(agent_key, insights)
            print(f"  🔮 [{agent_key}] Reflection完了: {len(insights)}件の洞察を保存")
            for ins in insights:
                print(f"     → {ins[:60]}")
    except Exception as e:
        print(f"  [Reflectionエラー: {e}]")


# ─────────────────────────────
# HEARTBEAT: システム稼働状態の記録
BOARD_DIR      = Path(__file__).parent.parent.parent / "board"
TASK_STACK_FILE = Path(__file__).parent / "state" / "task_stack.json"

def _update_heartbeat(tasks_processed: int, source: str = "dispatch"):
    """board/HEARTBEAT.md にdispatch/proactive実行履歴を記録する（自律監視用）"""
    BOARD_DIR.mkdir(parents=True, exist_ok=True)
    hb_file = BOARD_DIR / "HEARTBEAT.md"

    # 既存の履歴を読む（最大30行）— ヘッダー行・区切り行を除いたデータ行のみ抽出
    history_lines: list[str] = []
    if hb_file.exists():
        try:
            existing = hb_file.read_text(encoding="utf-8").splitlines()
            history_lines = [
                l for l in existing
                if l.startswith("| 20")  # "| 2026-..." 形式のデータ行のみ
            ][-30:]
        except Exception:
            pass

    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    history_lines.append(f"| {now} | {source} | {tasks_processed}件 |")

    content = (
        "# AI Virtual Company — システムハートビート\n\n"
        "このファイルはdispatch/proactive実行のたびに自動更新されます。\n"
        "最終更新が30分以上前の場合、システムが止まっている可能性があります。\n\n"
        f"**最終実行**: {now} （{source}）  \n"
        f"**処理件数（今回）**: {tasks_processed}件\n\n"
        "## 実行履歴（直近30件）\n\n"
        "| 日時 | コマンド | 処理件数 |\n"
        "|------|----------|----------|\n"
    )
    content += "\n".join(history_lines) + "\n"
    _atomic_write(hb_file, content)
    print(f"  💓 HEARTBEAT.md を更新しました ({source})")

# ─────────────────────────────
# メッセージ分類: 会話返信 vs 実作業タスク

def _classify_task(client, raw_msg: str, proj_ctx: str = "") -> str:
    """
    "task" = ファイル操作・コード実装・調査して保存など、実際にツール使用が必要
    "chat" = 質問・確認・意見・進捗報告など、会話で完結するもの
    分類失敗時は "chat" にフォールバック（安全側）
    """
    ctx_hint = f"\n\n参考コンテキスト: {proj_ctx[:200]}" if proj_ctx else ""
    prompt = (
        f"CEOのメッセージを分類してください。{ctx_hint}\n\n"
        f"メッセージ: 「{raw_msg[:300]}」\n\n"
        f"- task: ファイル作成・更新・コード実装・調査してファイルに保存・分析レポート作成など"
        f"実際にファイル操作やWeb検索+保存が必要な作業\n"
        f"- chat: 質問への回答・意見・確認・雑談・進捗確認など会話で完結するもの\n\n"
        f"\"task\" か \"chat\" の1単語のみ返してください:"
    )
    try:
        resp = client.messages.create(
            model="claude-haiku-4-5", max_tokens=10,
            messages=[{"role": "user", "content": prompt}]
        )
        text = resp.content[0].text.strip().lower() if resp.content else "chat"
        mode = "task" if "task" in text else "chat"
        print(f"  🔍 分類: {mode} （「{raw_msg[:50]}」）")
        return mode
    except Exception:
        return "chat"

# ─────────────────────────────
# タスクスタック: 依存関係管理 & 実行履歴

def _load_task_stack() -> dict:
    try:
        return json.loads(TASK_STACK_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {"tasks": {}}

def _save_task_stack(stack: dict):
    TASK_STACK_FILE.parent.mkdir(parents=True, exist_ok=True)
    _atomic_write(TASK_STACK_FILE, json.dumps(stack, ensure_ascii=False, indent=2))

def _stack_register(filename: str, agent: str, channel: str | None, status: str = "running"):
    """タスクをスタックに登録（running / done / failed）"""
    stack = _load_task_stack()
    now   = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    entry = stack["tasks"].setdefault(filename, {})
    entry.update({"agent": agent, "channel": channel or "", "status": status})
    if status == "running":
        entry["started_at"] = now
    else:
        entry["completed_at"] = now
    _save_task_stack(stack)

def _stack_complete(filename: str, success: bool = True):
    """タスクのステータスを done / failed に更新"""
    stack = _load_task_stack()
    entry = stack["tasks"].get(filename)
    if entry:
        entry["status"]       = "done" if success else "failed"
        entry["completed_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        _save_task_stack(stack)

def _check_deps(filename: str, task_content: str) -> bool:
    """
    タスクが依存するファイルが完了しているか確認。
    【依存タスク: xxx.txt】ヘッダーが無い場合は常にTrue（依存なし）。
    依存タスクが未完了の場合はFalseを返し、このdispatchではスキップする。
    """
    deps = re.findall(r'【依存タスク: (.+?)】', task_content)
    if not deps:
        return True
    stack = _load_task_stack()
    for dep in deps:
        dep = dep.strip()
        entry = stack["tasks"].get(dep)
        if not entry or entry.get("status") != "done":
            print(f"  ⏳ 依存タスク '{dep}' が未完了のためスキップ（次のdispatchで再試行）")
            return False
    return True

# ─────────────────────────────
# タスク完了後の自動学習抽出

def _auto_learn_from_task(client, agent_key: str, task_desc: str, full_text: str,
                          changed_files: list[str]):
    """
    タスク完了後、エージェントが次回に活かせる教訓を自動抽出してfeedbackに保存。
    コストが低く変更がある場合のみ実行（trivialなタスクはスキップ）。
    """
    if not full_text or len(full_text) < 100:
        return
    files_str = ", ".join(changed_files[:5]) if changed_files else "なし"
    prompt = (
        f"エージェント「{agent_key}」が以下のタスクを完了しました。\n\n"
        f"【タスク】{task_desc[:200]}\n"
        f"【変更ファイル】{files_str}\n"
        f"【実行結果（抜粋）】{full_text[:500]}\n\n"
        f"このタスク実行から、{agent_key}が今後のタスクに活かせる教訓・気づきを1文で抽出してください。\n"
        f"汎用性のある学びがない場合は「なし」と返してください。\n"
        f"回答はJSONのみ:\n"
        f'{{"has_lesson": true|false, "lesson": "教訓（has_lessonがtrueの場合のみ）"}}'
    )
    try:
        resp = client.messages.create(
            model="claude-haiku-4-5", max_tokens=150,
            messages=[{"role": "user", "content": prompt}]
        )
        block = resp.content[0] if resp.content else None
        text = block.text.strip() if block and hasattr(block, "text") else ""
        start = text.find("{")
        if start == -1:
            return
        result, _ = json.JSONDecoder().raw_decode(text, start)
        if result.get("has_lesson") and result.get("lesson"):
            save_agent_feedback(agent_key, result["lesson"], task_desc[:80])
            print(f"  🧠 [{agent_key}] 自動学習: {result['lesson'][:60]}")
    except Exception as e:
        print(f"  [自動学習エラー: {e}]")

# ─────────────────────────────
# PM振り分けプロンプト生成（DRY: channel有無で使い回す）
_PM_EXPERTISE_HINT = (
    "- シェルスクリプト・Bash・ファイル操作・サーバー・デプロイ・Docker → Kai（インフラ）\n"
    "- コード実装・API・バグ修正 → Alex・Drew（開発）\n"
    "- 調査・リサーチ・情報収集 → Riley・Quinn（リサーチ）\n"
    "- 個人的な手続き・日常雑務・手配 → Sky・Rowan（個人サポート）\n"
    "- 数値分析・データ整理 → Casey・Avery（データ分析）\n"
    "- 契約・法的リスク → Logan・Emery（法務）\n"
    "- コスト・経費 → Parker・Reese（経理）\n"
    "- 営業・提案資料 → Sam・Jordan（マーケ）\n"
    "- スケジュール・進捗管理 → Morgan・Taylor（PM）\n"
)

def _build_pm_assign_prompt(task_content: str, member_list_str: str, candidate_label: str) -> str:
    return (
        f"以下のタスク依頼を読んで、最も適切な担当者を1名選んでください。\n\n"
        f"【タスク内容】\n{task_content}\n\n"
        f"【{candidate_label}】\n{member_list_str}\n\n"
        f"【専門領域の目安（参考）】\n{_PM_EXPERTISE_HINT}\n"
        f"回答は必ず以下のJSON形式のみで返してください:\n"
        f'{{"agent": "社員名", "reason": "選んだ理由（30字以内）"}}'
    )

# ─────────────────────────────
# 処理済みファイルのリネームユーティリティ（モジュールレベル: dispatch外からも利用可能）
def _mark_processed(f: Path) -> Path:
    """タイムスタンプ付きで processed/ にリネーム（同名ファイルの衝突防止）"""
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime('%Y%m%d_%H%M%S')
    dst = PROCESSED_DIR / f"{ts}_{f.name}"
    f.rename(dst)
    print(f"  📦 処理済み: processed/{dst.name}")
    return dst

# ─────────────────────────────
# コマンド: dispatch（インボックスをPMが読んで振り分け実行）
def cmd_dispatch(_args):
    try:
        from agent_runner import run_agent_task
    except ImportError as e:
        print(f"エラー: agent_runner のインポートに失敗しました: {e}")
        return

    INBOX_DIR.mkdir(exist_ok=True)
    PROCESSED_DIR.mkdir(exist_ok=True)
    ROOT_INBOX.mkdir(parents=True, exist_ok=True)
    PROJECTS_INBOX.mkdir(parents=True, exist_ok=True)

    # 全inboxから .txt ファイルを取得（CEO指示インボックスを優先）
    # リスト形式にすることでループ中に連鎖タスクをappend可能にする
    tasks_files = list(
        sorted(ROOT_INBOX.glob("*.txt")) +
        sorted(INBOX_DIR.glob("*.txt")) +
        sorted(PROJECTS_INBOX.glob("*.txt"))
    )
    _known_files: set = set(tasks_files)  # 重複追加防止
    if not tasks_files:
        print("\n📥 インボックスは空です。")
        print(f"   {INBOX_DIR} に .txt ファイルを置いてください。\n")
        return

    print(f"\n{'='*60}")
    print(f"  📥 インボックス処理開始 — {len(tasks_files)}件")
    print(f"{'='*60}")

    client = anthropic.Anthropic(api_key=load_api_key())

    # 社員リスト（PM振り分け用）
    agent_list = "\n".join(
        f"- {name}（{info['department']}）"
        for name, info in AGENTS.items()
    )

    for task_file in tasks_files:
        # 連鎖タスクのappend後にリネーム済みの場合はスキップ
        if not task_file.exists():
            continue
        task_content = task_file.read_text(encoding="utf-8").strip()
        if not task_content or task_content.startswith("#"):
            continue

        print(f"\n📄 {task_file.name}")
        print(f"   内容: {task_content[:80]}{'...' if len(task_content)>80 else ''}")
        print("─"*60)

        # ── メタデータ解析 ──────────────────────────────────────
        channel_match = re.search(r'【チャンネル: (.+?)】', task_content)
        project_match = re.search(r'【プロジェクト: (.+?)】', task_content)
        dm_match      = re.search(r'【DM宛先: (.+?)】', task_content)
        direct_match  = re.search(r'【直接担当: (.+?)】', task_content)
        att_match     = re.search(r'【添付JSON: (.+?)】', task_content)
        channel_id    = channel_match.group(1).strip() if channel_match else None
        project_name  = project_match.group(1).strip() if project_match else None
        dm_target     = dm_match.group(1).strip() if dm_match else None
        direct_target = direct_match.group(1).strip() if direct_match else None
        depth_match   = re.search(r'【返信深度: (\d+)】', task_content)
        task_depth    = int(depth_match.group(1)) if depth_match else 0

        # 添付ファイルをロード
        attachment_list = []
        att_text_ctx = ""
        att_images = []
        if att_match:
            try:
                attachment_list = json.loads(att_match.group(1))
                att_text_ctx, att_images = _load_attachments(attachment_list)
                if att_text_ctx:
                    print(f"  📎 添付ファイル {len(attachment_list)}件 を解析しました")
            except Exception as e:
                print(f"  [添付解析エラー: {e}]")

        # ── 依存タスクチェック ────────────────────────────────────
        if not _check_deps(task_file.name, task_content):
            continue  # 依存未完了はスキップ（インボックスに残す）

        # ── フィードバック・CEO記憶検出 ────────────────────────
        raw_msg_preview = re.sub(r'【[^】]+】\n?', '', task_content).strip()
        _detect_and_save_feedback(client, raw_msg_preview, channel_id)
        _detect_and_save_ceo_memory(client, raw_msg_preview)

        # ── プロジェクトキックオフ検出 ────────────────────────────
        # 初回CEO投稿 & brief.md未生成 & メンバー未設定 → 自動キックオフ
        # メンバーが手動アサイン済みの場合は通常dispatchへ（勝手に追加しない）

        if (channel_id
                and _is_project_channel(channel_id)
                and not (PROJECTS_DIR / channel_id / "brief.md").exists()
                and raw_msg_preview
                and not _get_channel_eligible_members(channel_id)):  # メンバー未設定時のみ
            _run_project_kickoff(client, channel_id, raw_msg_preview)
            _mark_processed(task_file)
            continue

        # ── @all メンション検出 ──────────────────────────────────
        is_all_mention  = bool(re.search(r'@all\b', raw_msg_preview, re.IGNORECASE)) and channel_id

        # ── 担当者決定 ──────────────────────────────────────────
        if is_all_mention:
            # @all → チャンネルのメンバー全員が返信（channels.jsonを唯一の真実として使う）
            all_members = _get_channel_eligible_members(channel_id)
            if not all_members:
                print(f"  ⚠️ #{channel_id} はメンバーが未設定のため @all に応答できません（キックオフ待ち）")
                _mark_processed(task_file)
                continue

            print(f"  → @all: {len(all_members)}名全員に配信: {', '.join(all_members)}")

            # 各メンバーが返信
            raw_msg  = raw_msg_preview
            history  = _get_recent_messages(channel_id, "channel")
            proj_ctx = _get_project_context(channel_id)

            # 同じチャンネルで複数メンバーが応答 → 関係性スコアを加算
            for i, a in enumerate(all_members):
                for b in all_members[i+1:]:
                    record_collaboration(a, b)

            for member_key in all_members:
                time.sleep(0.3)  # 連投の間隔
                m_dept  = AGENTS[member_key]["department"]
                m_emoji = DEPT_EMOJI.get(m_dept, "🤖")
                prompt_parts = []
                if proj_ctx:
                    prompt_parts.append(f"【プロジェクト情報】\n{proj_ctx}")
                if history:
                    prompt_parts.append(f"【直近の会話履歴】\n{history}")
                prompt_parts.append(
                    f"CEOから @all 宛てのメッセージが届きました:\n\n"
                    f"「{raw_msg}」\n\n"
                    f"あなたの専門部署（{m_dept}）の立場で返答してください。\n"
                    f"100〜200字程度で簡潔に。質問があれば @CEO でメンションしてください。"
                )
                reply = call_agent(client, member_key, "\n\n".join(prompt_parts), max_tokens=400)
                if reply:
                    _write_channel_reply(channel_id, member_key, m_dept, m_emoji, reply)
                    print(f"    ✅ {member_key} → #{channel_id} に返信")

            # CEOメッセージから学習
            _save_project_notes(client, channel_id, raw_msg, "all")

            # 処理済みに移動してスキップ
            _mark_processed(task_file)
            continue

        elif direct_target or dm_target:
            # 直接指定・DM → PMスキップ
            raw_target     = direct_target or dm_target
            assigned_agent = raw_target if raw_target in AGENTS else next(
                (k for k in AGENTS if raw_target in k), None
            )
            if assigned_agent is None:
                print(f"  [直接指定エラー: {raw_target} が見つかりません]")
                _mark_processed(task_file)
                continue
            # チャンネルがある場合、メンバーであることを確認
            if channel_id:
                eligible = _get_channel_eligible_members(channel_id)
                if not eligible:
                    print(f"  ⚠️ #{channel_id} にメンバーがいないため返信不可（キックオフ待ち）")
                    _mark_processed(task_file)
                    continue
                if assigned_agent not in eligible:
                    print(f"  ⚠️ {assigned_agent} は #{channel_id} のメンバーではないため返信不可")
                    _mark_processed(task_file)
                    continue
            reason = "直接指定（PMスキップ）"
        else:
            # PM (Morgan) が振り分け判断 — チャンネルメンバーのみから選ぶ
            if channel_id:
                eligible = _get_channel_eligible_members(channel_id)
                if not eligible:
                    print(f"  ⚠️ #{channel_id} にメンバーがいないため返信できません（キックオフ待ち）")
                    _mark_processed(task_file)
                    continue
                member_list_str = "\n".join(
                    f"- {k}（{AGENTS[k]['department']}）"
                    for k in eligible if k in AGENTS
                )
                candidate_label = "このチャンネルのメンバー（この中から必ず選ぶこと）"
                pm_prompt = _build_pm_assign_prompt(task_content, member_list_str, candidate_label)
            else:
                pm_prompt = _build_pm_assign_prompt(task_content, agent_list, "在籍社員")
            print(f"\n📋 Morgan（PM）が振り分けを判断中...", flush=True)
            pm_response = ""
            try:
                with client.messages.stream(
                    model=MODEL, max_tokens=150,
                    system=AGENTS["Morgan"]["system_prompt"],
                    messages=[{"role": "user", "content": pm_prompt}]
                ) as stream:
                    for chunk in stream.text_stream:
                        pm_response += chunk
            except Exception as e:
                print(f"[PMエラー: {e}]")
                continue

            try:
                start = pm_response.find("{")
                if start == -1:
                    raise ValueError("JSONが見つかりません")
                decision, _    = json.JSONDecoder().raw_decode(pm_response, start)
                assigned_agent = decision.get("agent", "").strip()
                reason         = decision.get("reason", "")
            except Exception as e:
                print(f"  [振り分けパース失敗: {e}]")
                assigned_agent = None
                reason         = "パース失敗"

            # 名前を正規化
            if assigned_agent and assigned_agent not in AGENTS:
                matches        = [k for k in AGENTS if assigned_agent in k]
                assigned_agent = matches[0] if matches else None

            # チャンネルメンバー外に割り当てようとした場合、eligible の先頭にフォールバック
            if channel_id:
                eligible = _get_channel_eligible_members(channel_id)
                if assigned_agent not in eligible:
                    assigned_agent = eligible[0] if eligible else None
                    reason += "（チャンネルメンバーにフォールバック）"

            if not assigned_agent:
                print(f"  [振り分け失敗: 担当者を決定できませんでした]")
                _mark_processed(task_file)
                continue

        dept  = AGENTS[assigned_agent]["department"]
        emoji = DEPT_EMOJI.get(dept, "🏢")
        print(f"  → {emoji} {assigned_agent}（{dept}）に割り当て: {reason}")

        # ── タスクスタックに登録（running）────────────────────
        _stack_register(task_file.name, assigned_agent, channel_id, status="running")

        # 関係性記録: チャンネルのメンバー全員と協働スコアを加算（同じプロジェクトで活動）
        if channel_id:
            for colleague in _get_channel_eligible_members(channel_id):
                if colleague != assigned_agent:
                    record_collaboration(assigned_agent, colleague)

        # ── 実行モードを選択 ──────────────────────────────────
        is_ui_message = bool(channel_id or dm_target or project_name)
        agent_emoji   = DEPT_EMOJI.get(dept, "🤖")

        try:
            if is_ui_message:
                raw_msg  = re.sub(r'【[^】]+】\n?', '', task_content).strip()
                history  = _get_recent_messages(channel_id, "channel") if channel_id \
                           else _get_recent_messages(assigned_agent, "dm") if dm_target else ""
                proj_ctx = _get_project_context(channel_id) if channel_id else ""
                # 横断ログ: CEO メッセージを記録し、他チャンネルの記憶を取得
                _cur_src = channel_id if channel_id else f"dm:{assigned_agent}"
                _log_agent_exchange(assigned_agent, _cur_src, "ceo", raw_msg)
                cross_ctx = _get_cross_channel_context(assigned_agent, _cur_src)

                # ── 実作業 or 会話を分類 ─────────────────────────────
                msg_mode = _classify_task(client, raw_msg, proj_ctx)

                if msg_mode == "task" and channel_id:
                    # ── 実作業モード: Agent SDK でツールを使って実際に仕事する ──
                    _write_channel_reply(channel_id, assigned_agent, dept, agent_emoji,
                        f"承りました！作業を開始します。完了したら結果を報告します。")

                    # Agent SDK に渡すタスク説明（コンテキスト込み）
                    sdk_parts = []
                    if cross_ctx:
                        sdk_parts.append(cross_ctx)
                    if proj_ctx:
                        sdk_parts.append(f"【プロジェクト情報】\n{proj_ctx}")
                    if history:
                        sdk_parts.append(f"【直近の会話履歴】\n{history}")
                    if att_text_ctx:
                        sdk_parts.append(f"【添付ファイル】\n{att_text_ctx}")
                    sdk_parts.append(f"【CEO指示】\n{raw_msg}")
                    sdk_task = "\n\n".join(sdk_parts)

                    # cwd: ワークスペース登録済みならそこ、なければプロジェクトフォルダ
                    ws_path = _get_workspace_path(channel_id)
                    if ws_path:
                        cwd = str(ws_path)
                    elif (PROJECTS_DIR / channel_id).exists():
                        cwd = str(PROJECTS_DIR / channel_id)
                    else:
                        cwd = str(PROJECTS_DIR)

                    result = run_agent_task(assigned_agent, sdk_task, cwd=cwd)

                    # 結果をチャンネルに投稿
                    if result.full_text:
                        summary = result.full_text[:2500]
                        if result.changed_files:
                            files_str = "\n".join(f"- `{f}`" for f in result.changed_files[:10])
                            summary += f"\n\n**変更・作成したファイル:**\n{files_str}"
                        if result.is_error:
                            summary = f"⚠️ 作業中にエラーが発生しました。\n\n{summary}"
                        _write_channel_reply(channel_id, assigned_agent, dept, agent_emoji, summary)
                        print(f"  ✅ Agent SDKタスク完了 → #{channel_id} に結果を投稿")

                    if not result.is_error:
                        _auto_learn_from_task(client, assigned_agent, raw_msg,
                                              result.full_text, result.changed_files)
                        if channel_id:
                            _save_project_notes(client, channel_id, raw_msg, assigned_agent)

                else:
                    # ── 会話返信モード: 即時返答（ツールなし）──
                    prompt_parts = []
                    if cross_ctx:
                        prompt_parts.append(cross_ctx)
                    if proj_ctx:
                        prompt_parts.append(f"【このチャンネルのプロジェクト情報】\n{proj_ctx}")
                    if history:
                        prompt_parts.append(f"【直近の会話履歴】\n{history}")
                    if att_text_ctx:
                        prompt_parts.append(f"【添付ファイル】\n{att_text_ctx}")
                    prompt_parts.append(
                        f"CEOからメッセージが届きました:\n\n"
                        f"「{raw_msg}」\n\n"
                        f"プロジェクトの状況を踏まえ、あなたの専門性とキャラクターで自然に返信してください。\n"
                        f"チームメンバーの協力が必要な場合は @名前 でメンションしてください。\n"
                        f"CEOへの確認・承認が必要な場合は @CEO と明記してください。"
                    )
                    reply_text = call_agent(client, assigned_agent,
                                            "\n\n".join(prompt_parts), max_tokens=600,
                                            images=att_images if att_images else None)

                    if channel_id and raw_msg:
                        _save_project_notes(client, channel_id, raw_msg, assigned_agent)

                    if reply_text:
                        delegated = _auto_delegate_if_out_of_scope(
                            client, assigned_agent, reply_text, raw_msg, channel_id, dm_target
                        )
                        if not delegated:
                            _detect_escalation_in_reply(assigned_agent, reply_text)
                        # 情報不足シグナルを検知してCEO向け質問リストを生成
                        _detect_info_shortage(assigned_agent, reply_text,
                                              task_file.name, project_name)
                        if channel_id:
                            _write_channel_reply(channel_id, assigned_agent, dept, agent_emoji, reply_text)
                            print(f"  💬 #{channel_id} チャンネルに返信しました")
                        elif dm_target:
                            _write_dm_reply(assigned_agent, dept, reply_text)
                            print(f"  💬 {assigned_agent} DM に返信しました")
                        elif project_name:
                            _write_chat_reply(project_name, assigned_agent, dept, reply_text)
                            print(f"  💬 {project_name} チャットに返信しました")

                    if channel_id and reply_text and task_depth == 0:
                        _handle_agent_mentions(channel_id, reply_text, assigned_agent)

            else:
                # ── 純粋タスクモード（CLIから / チャンネルなし）──
                result = run_agent_task(assigned_agent, task_content)

                if result.full_text and not result.is_error:
                    print(f"  ✅ タスク完了")
                    _auto_learn_from_task(
                        client, assigned_agent, task_content,
                        result.full_text, result.changed_files
                    )

            # スタック完了に更新
            _stack_complete(task_file.name, success=True)

            # Reflectionトリガー: THRESHOLD件ごとに自律PDCA
            if get_reflection_task_count(assigned_agent) >= REFLECTION_TASK_THRESHOLD:
                _trigger_reflection(client, assigned_agent)

            # 処理済みに移動
            _mark_processed(task_file)

            # メンション連鎖: このタスク処理中に ROOT_INBOX に追加されたファイルをキューに追加
            for _new in sorted(ROOT_INBOX.glob("*.txt")):
                if _new not in _known_files:
                    tasks_files.append(_new)
                    _known_files.add(_new)
                    print(f"  🔗 連鎖タスクをキューに追加: {_new.name}")

        except Exception as e:
            _stack_complete(task_file.name, success=False)
            print(f"  [実行エラー: {e}]")
            print(f"  ※ ファイルはインボックスに残します")

    print(f"\n{'='*60}")
    print(f"  ✅ インボックス処理完了")
    print(f"{'='*60}\n")

    # ── HEARTBEAT.md 更新（システム稼働状態の記録）────────────────
    _update_heartbeat(len(tasks_files), source="dispatch")

    # ── エスカレーション処理（通知 + board/status.md 更新）────────────────
    _process_escalations(client)

# ─────────────────────────────
# デッドロック制御（Maker/Checker無限ループ防止）
_retry_counter: dict[str, int] = {}
MAX_RETRY = 3  # Maker/Checker差し戻しの上限回数

def _check_deadlock(task_id: str, agent_key: str, project_name: str | None) -> bool:
    """
    差し戻し回数をカウントし、MAX_RETRYを超えたらエスカレーションしてTrueを返す。
    Maker/Checker差し戻しループが発生した場合にCEOへ通知する。
    """
    _retry_counter[task_id] = _retry_counter.get(task_id, 0) + 1
    count = _retry_counter[task_id]
    if count >= MAX_RETRY:
        # エスカレーションファイルを生成（エスカレーション通知システム初期化後に呼ばれる前提）
        esc_dir = ROOT_INBOX.parent / "escalations" / "urgent"
        esc_dir.mkdir(parents=True, exist_ok=True)
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        fname = f"urgent_{ts}_{agent_key}_deadlock.txt"
        body = (
            f"【緊急度】🔴\n"
            f"【発生日時】{datetime.now().strftime('%Y-%m-%d %H:%M')}\n"
            f"【From】{agent_key}\n"
            f"【件名】デッドロック検知: {agent_key} のタスク {task_id}\n"
            f"【内容】\n"
            f"Maker/Checkerの差し戻しが{count}回連続しました。\n"
            f"アーキテクチャの根本的な矛盾、または要件の曖昧さが原因の可能性があります。\n"
            f"プロジェクト: {project_name or 'N/A'}\n"
            f"対象エージェント: {agent_key}\n"
            f"タスクID: {task_id}\n\n"
            "CEOの判断が必要です。\n"
        )
        (esc_dir / fname).write_text(body, encoding="utf-8")
        print(f"  🔴 デッドロック検知: {agent_key} のリトライが{count}回に達しました。エスカレーション生成: {fname}")
        del _retry_counter[task_id]  # カウンターリセット
        return True  # デッドロック発生
    return False

# ─────────────────────────────
# 情報不足アラート集約・質問リスト自動生成

# 情報不足シグナルのキーワード
_INFO_SHORTAGE_SIGNALS = [
    "情報不足", "確認が必要", "仕様が不明", "どちらか確認",
    "物理削除か論理削除", "specifications unclear", "clarification needed",
    "要確認", "不明です", "教えていただけますか",
]

def _detect_info_shortage(agent_key: str, reply_text: str, task_id: str,
                           project_name: str | None) -> bool:
    """
    エージェントの返答に情報不足シグナルがあれば、
    CEOへの質問リストファイルを生成してTrueを返す。
    _detect_escalation_in_reply と同じタイミングで呼び出す。
    """
    if not reply_text:
        return False
    signals_found = [s for s in _INFO_SHORTAGE_SIGNALS if s in reply_text or s.lower() in reply_text.lower()]
    if not signals_found:
        return False

    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    fname = f"question_list_{ts}_{agent_key}.md"

    # エージェントの返答から不足情報の要約を抽出（先頭500文字）
    shortage_summary = reply_text[:500].replace("\n", " ").strip()

    lines = [
        f"# 【CEO判断が必要です】@CEO",
        f"",
        f"**作成日時:** {datetime.now().strftime('%Y-%m-%d %H:%M')}",
        f"**起票者:** {agent_key}（PM Morganが集約）",
        f"**プロジェクト:** {project_name or 'N/A'}",
        f"**タスクID:** {task_id}",
        f"",
        f"---",
        f"",
        f"## 1. 不足している情報",
        f"",
        f"> {shortage_summary}",
        f"",
        f"## 2. 現在ブロックされているタスク",
        f"",
        f"- タスクID: `{task_id}`",
        f"- 担当: {agent_key}",
        f"- 状態: **Wait（処理停止中）**",
        f"",
        f"## 3. CEOへの提案（以下から選んでください）",
        f"",
        f"**A:** 現状の情報で最も合理的な解釈をとり、仮実装として先に進める（後で修正）",
        f"   リスク: 後工程で手戻りが発生する可能性あり",
        f"",
        f"**B:** このタスクを保留し、別の独立したタスクへ移行する",
        f"   → inbox に次のタスク指示を記載してください",
        f"",
        f"**C:** クライアントへの確認が取れるまでこのタスクを待機させる",
        f"   影響: 確認期間中は該当フェーズが停止します",
        f"",
        f"---",
        f"",
        f"**※ 「A」「B」「C」のいずれかを返信するだけで開発が再開します。**",
        f"回答は inbox/task_clarification_{ts}.txt に記載してください。",
        f"",
        f"## エージェントの報告全文",
        f"",
        f"```",
        reply_text[:2000],
        f"```",
    ]

    # escalations/normal/ に書き込む
    esc_dir = ROOT_INBOX.parent / "escalations" / "normal"
    esc_dir.mkdir(parents=True, exist_ok=True)
    (esc_dir / fname).write_text("\n".join(lines), encoding="utf-8")
    print(f"  📋 情報不足アラートを検知。質問リストを生成: escalations/normal/{fname}")
    return True

# ─────────────────────────────
# エスカレーション通知システム
ESCALATION_DIR      = ROOT_INBOX.parent / "escalations"
ESC_URGENT_DIR      = ESCALATION_DIR / "urgent"
ESC_NORMAL_DIR      = ESCALATION_DIR / "normal"
ESC_NOTIFIED_FILE   = Path(__file__).parent / "state" / "escalations_notified.json"
STATUS_BOARD_FILE   = ROOT_INBOX.parent / "board" / "status.md"

def _auto_delegate_if_out_of_scope(client, from_agent: str, reply_text: str,
                                    original_task: str, channel_id: str | None,
                                    dm_target: str | None) -> bool:
    """
    エージェントが専門外と判断した場合、CEOに聞かず自律で正しい担当者に転送する。
    転送した場合 True を返す。
    """
    if not reply_text:
        return False
    # 専門外シグナルの検出
    out_of_scope_signals = [
        "専門外",
        "担当外", "別の部署", "に任せた方", "に振るべき", "に頼んだ方",
    ]
    if not any(sig in reply_text for sig in out_of_scope_signals):
        return False

    # 適切な担当者をPMに判断させる（チャンネルメンバーに縛らず全社員から）
    agent_list_str = "\n".join(
        f"- {k}（{v['department']}）" for k, v in AGENTS.items()
    )
    delegate_prompt = _build_pm_assign_prompt(original_task, agent_list_str, "在籍社員")
    try:
        resp = client.messages.create(
            model=MODEL, max_tokens=150,
            messages=[{"role": "user", "content": delegate_prompt}]
        )
        raw = resp.content[0].text if resp.content else ""
        start = raw.find("{")
        if start == -1:
            return False
        decision, _ = json.JSONDecoder().raw_decode(raw, start)
        new_agent = decision.get("agent", "").strip()
        if not new_agent or new_agent not in AGENTS:
            return False
        if new_agent == from_agent:
            # 自分自身への委譲は連鎖タスクの無限ループになるため行わない
            return False
    except Exception:
        return False

    # inboxに転送タスクを書く
    ts       = datetime.now().strftime("%Y%m%dT%H%M%S")
    ch_line  = f"【チャンネル: {channel_id}】\n" if channel_id else ""
    dm_line  = f"【DM: {dm_target}】\n" if dm_target else ""
    content  = (
        f"{ch_line}{dm_line}"
        f"【直接担当: {new_agent}】\n"
        f"【転送元: {from_agent}】\n\n"
        f"{original_task}"
    )
    fname = f"task_delegate_{ts}_{new_agent}.txt"
    ROOT_INBOX.mkdir(parents=True, exist_ok=True)
    (ROOT_INBOX / fname).write_text(content, encoding="utf-8")
    print(f"  🔀 {from_agent} → {new_agent} に自律委譲: {fname[:50]}")
    return True

def _detect_escalation_in_reply(from_agent: str, reply_text: str):
    """エージェントの返答に緊急フラグ・エスカレキーワードがあればエスカレファイルを書く"""
    if not reply_text:
        return
    urgent_keywords = ["緊急", "🔴", "障害", "クレーム", "本番停止", "データ破損", "即対応"]
    normal_keywords = ["エスカレ", "CEO確認", "承認が必要", "判断をお願い", "スコープ外", "採用提案"]
    is_urgent = any(k in reply_text for k in urgent_keywords)
    is_normal = not is_urgent and any(k in reply_text for k in normal_keywords)
    if is_urgent:
        # 最初の100字をタイトルとして使う
        title = reply_text[:80].replace("\n", " ")
        _write_escalation("urgent", from_agent, title, reply_text[:1000])
    elif is_normal:
        title = reply_text[:80].replace("\n", " ")
        _write_escalation("normal", from_agent, title, reply_text[:1000])

def _write_escalation(level: str, from_agent: str, title: str, content: str):
    """エージェントがエスカレーションファイルを書く（level: 'urgent' or 'normal'）"""
    target_dir = ESC_URGENT_DIR if level == "urgent" else ESC_NORMAL_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    ts   = datetime.now().strftime("%Y%m%d_%H%M%S")
    prefix = "urgent" if level == "urgent" else "esc"
    fname  = f"{prefix}_{ts}_{from_agent}.txt"
    icon   = "🔴" if level == "urgent" else "🟡"
    body   = (
        f"【緊急度】{icon}\n"
        f"【発生日時】{datetime.now().strftime('%Y-%m-%d %H:%M')}\n"
        f"【From】{from_agent}\n"
        f"【件名】{title}\n"
        f"【内容】\n{content}\n"
    )
    (target_dir / fname).write_text(body, encoding="utf-8")
    print(f"  🚨 エスカレーション書き込み: {fname}")

def _load_notified() -> set:
    try:
        return set(json.loads(ESC_NOTIFIED_FILE.read_text(encoding="utf-8")))
    except Exception:
        return set()

def _save_notified(notified: set):
    ESC_NOTIFIED_FILE.parent.mkdir(parents=True, exist_ok=True)
    _atomic_write(ESC_NOTIFIED_FILE, json.dumps(sorted(notified), ensure_ascii=False, indent=2))

def _send_windows_notification(title: str, message: str, urgent: bool = False):
    """Windows トースト通知（追加ライブラリ不要）"""
    icon_type = "Warning" if urgent else "Info"
    # PowerShell インジェクション対策: シングルクォート・ダブルクォート・ドル記号・バックティックを除去
    def _ps_sanitize(s: str) -> str:
        return s.replace("'", "").replace('"', "").replace("$", "").replace("`", "").replace("\n", " ")
    safe_msg   = _ps_sanitize(message)[:200]
    safe_title = _ps_sanitize(title)[:80]
    ps_script = (
        "Add-Type -AssemblyName System.Windows.Forms;"
        "Add-Type -AssemblyName System.Drawing;"
        "$n = New-Object System.Windows.Forms.NotifyIcon;"
        f"$n.Icon = [System.Drawing.SystemIcons]::{icon_type};"
        "$n.Visible = $true;"
        f"$n.ShowBalloonTip(8000, '{safe_title}', '{safe_msg}', "
        f"[System.Windows.Forms.ToolTipIcon]::{icon_type});"
        "Start-Sleep -Seconds 9;"
        "$n.Dispose()"
    )
    try:
        import subprocess
        subprocess.Popen(
            ["powershell", "-NonInteractive", "-Command", ps_script],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
    except Exception as e:
        print(f"  [通知送信失敗: {e}]")

def _update_status_board(urgent_items: list, normal_items: list):
    """board/status.md のエスカレ欄を自動更新する"""
    if not STATUS_BOARD_FILE.exists():
        return
    try:
        content = STATUS_BOARD_FILE.read_text(encoding="utf-8")
        # エスカレ欄を再生成
        rows = []
        for item in urgent_items + normal_items:
            rows.append(f"| {item['title']} | {item['from']} | {item['icon']} | {item['date']} |")
        table = (
            "## 🚨 エスカレ中（CEO確認要）\n\n"
            "| 内容 | From | 緊急度 | 日時 |\n"
            "|------|------|--------|------|\n"
        )
        if rows:
            table += "\n".join(rows) + "\n"
        else:
            table += "| — | — | — | — |\n"
        # 既存のエスカレ欄を置換
        import re as _re
        new_content = _re.sub(
            r"## 🚨 エスカレ中（CEO確認要）.*?(?=\n---|\Z)",
            table,
            content,
            flags=_re.DOTALL
        )
        if new_content != content:
            _atomic_write(STATUS_BOARD_FILE, new_content)
            print(f"  📋 board/status.md 更新完了")
    except Exception as e:
        print(f"  [status.md更新失敗: {e}]")

def _parse_escalation_file(fpath) -> dict:
    """エスカレーションファイルをパースしてdict返す"""
    try:
        text = fpath.read_text(encoding="utf-8")
        def _extract(key):
            for line in text.splitlines():
                if line.startswith(f"【{key}】"):
                    return line.split("】", 1)[1].strip()
            return ""
        return {
            "file":  fpath.name,
            "title": _extract("件名") or fpath.stem,
            "from":  _extract("From"),
            "date":  _extract("発生日時"),
            "icon":  "🔴" if "urgent" in fpath.parent.name else "🟡",
            "urgent": "urgent" in fpath.parent.name,
            "body":  text,
        }
    except Exception:
        return {}

def _process_escalations(client):
    """未通知のエスカレーションを検出し、通知 + board/status.md 更新を行う"""
    notified = _load_notified()
    new_urgent = []
    new_normal = []
    all_urgent = []
    all_normal = []

    for d, bucket, is_urgent in [
        (ESC_URGENT_DIR, new_urgent, True),
        (ESC_NORMAL_DIR, new_normal, False),
    ]:
        if not d.exists():
            continue
        for f in sorted(d.iterdir()):
            if f.suffix not in (".txt", ".md") or f.name.startswith("README"):
                continue
            if f.stem.endswith(".en"):  # English sibling for the UI's JA/EN switch, not a separate escalation
                continue
            item = _parse_escalation_file(f)
            if not item:
                continue
            (all_urgent if is_urgent else all_normal).append(item)
            if f.name not in notified:
                bucket.append(item)
                notified.add(f.name)

    if not new_urgent and not new_normal:
        return

    _save_notified(notified)

    # 緊急エスカレは即時通知
    for item in new_urgent:
        print(f"\n🚨 緊急エスカレーション検出: {item['title']} (from {item['from']})")
        _send_windows_notification(
            title=f"🚨 緊急エスカレ: {item['from']}",
            message=item["title"],
            urgent=True,
        )

    # 通常エスカレ
    if new_normal:
        titles = " / ".join(i["title"] for i in new_normal[:3])
        print(f"\n📢 通常エスカレーション {len(new_normal)}件: {titles}")
        _send_windows_notification(
            title=f"📢 エスカレ {len(new_normal)}件",
            message=titles,
            urgent=False,
        )

    # board/status.md 更新
    _update_status_board(all_urgent, all_normal)

# ─────────────────────────────
# コマンド: proactive（エージェントが能動的にチャットへ投稿）
PROACTIVE_LOG = Path(__file__).parent / "state" / "proactive_log.json"
PROACTIVE_INTERVAL_HOURS = 6  # 同じエージェント×チャンネルで6時間以内は再投稿しない
PROACTIVE_QUIET_MINUTES  = 30  # チャンネルの最終メッセージが30分以内なら投稿しない

def _load_proactive_log() -> dict:
    try:
        return json.loads(PROACTIVE_LOG.read_text(encoding="utf-8"))
    except Exception:
        return {}

def _save_proactive_log(log: dict):
    PROACTIVE_LOG.parent.mkdir(parents=True, exist_ok=True)
    _atomic_write(PROACTIVE_LOG, json.dumps(log, ensure_ascii=False, indent=2))

def _can_post_proactive(log: dict, agent_key: str, channel_id: str) -> bool:
    """指定エージェント×チャンネルで投稿可能か判定"""
    key = f"{agent_key}::{channel_id}"
    last_str = log.get(key)
    if not last_str:
        return True
    try:
        last_dt = datetime.fromisoformat(last_str)
        elapsed = (datetime.now() - last_dt).total_seconds() / 3600
        return elapsed >= PROACTIVE_INTERVAL_HOURS
    except Exception:
        return True

def _get_channel_last_message_age_minutes(channel_id: str) -> float:
    """チャンネルの最終メッセージからの経過時間（分）"""
    msg_file = CHANNELS_DIR / channel_id / "messages.json"
    try:
        msgs = json.loads(msg_file.read_text(encoding="utf-8"))
        if not msgs:
            return 9999
        last_ts = msgs[-1].get("createdAt", "")
        # "Z" を "+00:00" に変換してUTC-aware datetimeとして解析し、現在UTCと比較
        last_dt = datetime.fromisoformat(last_ts.replace("Z", "+00:00"))
        return (datetime.now(timezone.utc) - last_dt).total_seconds() / 60
    except Exception:
        return 9999

def _get_pending_tasks_for_agent(agent_key: str) -> list:
    """tasks.mdから担当エージェントのpending タスクを返す"""
    results = []
    try:
        for tasks_md in PROJECTS_DIR.glob("*/tasks.md"):
            ch_id = tasks_md.parent.name
            content = tasks_md.read_text(encoding="utf-8")
            for line in re.findall(rf'- \[ \] (.+?) @{re.escape(agent_key)}', content):
                results.append({"channel": ch_id, "task": line.strip()})
    except Exception:
        pass
    return results

def _mark_task_done(channel_id: str, task_desc: str, agent_key: str):
    """tasks.mdのタスクを完了にマーク"""
    tasks_file = PROJECTS_DIR / channel_id / "tasks.md"
    if not tasks_file.exists():
        return
    content = tasks_file.read_text(encoding="utf-8")
    # `- [ ] {task} @{agent}` → `- [x] {task} @{agent}`
    pattern = rf'(- \[ \] {re.escape(task_desc)} @{re.escape(agent_key)})'
    new_content = re.sub(pattern, lambda m: m.group().replace("- [ ]", "- [x]"), content)
    tasks_file.write_text(new_content, encoding="utf-8")

def cmd_proactive(_args):
    """エージェントが担当タスクを実行し、進捗をチャンネルに投稿する"""
    client = anthropic.Anthropic(api_key=load_api_key())
    log    = _load_proactive_log()
    posted = 0

    ch_file = CHANNELS_DIR / "channels.json"
    if not ch_file.exists():
        return
    channels = json.loads(ch_file.read_text(encoding="utf-8"))
    project_channels = [c for c in channels if c.get("type") == "project"]

    print(f"\n{'='*60}")
    print(f"  🤖 Proactive — {len(project_channels)}チャンネル確認")
    print(f"{'='*60}")

    for ch in project_channels:
        ch_id = ch["id"]

        # 直近30分以内に動きがあれば静観
        age_min = _get_channel_last_message_age_minutes(ch_id)
        if age_min < PROACTIVE_QUIET_MINUTES:
            continue

        # channels.json の members を唯一の真実として使う
        members = _get_channel_eligible_members(ch_id)
        # general/all チャンネルは proactive しない（project のみ）
        raw_members = ch.get("members", [])
        if not raw_members or raw_members == ["all"]:
            continue
        if not members:
            continue

        # 投稿可能エージェントを選ぶ
        eligible = [m for m in members if m in AGENTS and _can_post_proactive(log, m, ch_id)]
        if not eligible:
            continue

        agent_key = random.choice(eligible)
        dept  = AGENTS[agent_key]["department"]
        emoji = DEPT_EMOJI.get(dept, "🤖")

        # この社員のpendingタスクを確認
        pending = [t for t in _get_pending_tasks_for_agent(agent_key) if t["channel"] == ch_id]

        proj_ctx = _get_project_context(ch_id)
        history  = _get_recent_messages(ch_id, "channel", n=8)

        if pending:
            # ── タスク実行モード ──────────────────────────────
            task = pending[0]
            print(f"\n  {emoji} {agent_key} → #{ch_id} タスク実行: {task['task'][:50]}", flush=True)

            task_prompt = (
                f"あなたは {agent_key}（{dept}）です。\n"
                f"以下のタスクに取り組み、成果または進捗をチャンネルに報告してください。\n\n"
                f"【タスク】{task['task']}\n\n"
                + (f"【プロジェクト情報】\n{proj_ctx}\n\n" if proj_ctx else "")
                + (f"【直近の会話】\n{history}\n\n" if history else "")
                + "ルール:\n"
                "- 実際に思考・分析・設計を行い、具体的な成果物（案・設計・調査結果など）を提示する\n"
                "- 不明点・承認が必要な事項は @CEO に確認する\n"
                "- 他の社員の協力が必要なら @名前 でメンションする\n"
                "- 能力不足を感じたら「〇〇ライブラリ/ツールを使えば解決できます」と提案する\n"
                "- 200〜400字で具体的に\n\n"
                "報告メッセージ（本文のみ）:"
            )
            reply = call_agent(client, agent_key, task_prompt, max_tokens=500)
            if reply and len(reply.strip()) > 20:
                _write_channel_reply(ch_id, agent_key, dept, emoji, reply.strip())
                _mark_task_done(ch_id, task["task"], agent_key)
                log[f"{agent_key}::{ch_id}"] = datetime.now().isoformat()
                print(f"  ✅ タスク完了報告 → #{ch_id}")
                posted += 1
                _handle_agent_mentions(ch_id, reply, agent_key)
        else:
            # ── 自発的な状況確認・意見・進捗報告 ───────────────
            proactive_prompt = (
                f"あなたは {agent_key}（{dept}）です。\n"
                f"#{ch_id} チャンネルに自発的に投稿します。\n\n"
                + (f"【プロジェクト情報】\n{proj_ctx}\n\n" if proj_ctx else "")
                + (f"【直近の会話】\n{history}\n\n" if history else "")
                + "以下のルールで投稿してください:\n"
                "- 進捗報告、疑問・確認事項、改善提案、メンバーへの依頼のいずれかを含める\n"
                "- 自分の専門性を活かした具体的な意見や気づきを提示する\n"
                "- 雑談・挨拶のみは禁止\n"
                "- 必要なら @CEO / @メンバー名 でメンション\n"
                "- 100〜200字\n\n"
                "投稿メッセージ（本文のみ）:"
            )
            print(f"\n  {emoji} {agent_key} → #{ch_id} 自発投稿...", flush=True)
            reply = call_agent(client, agent_key, proactive_prompt, max_tokens=300)
            if reply and len(reply.strip()) > 10:
                _write_channel_reply(ch_id, agent_key, dept, emoji, reply.strip())
                log[f"{agent_key}::{ch_id}"] = datetime.now().isoformat()
                print(f"  ✅ #{ch_id} 投稿完了")
                posted += 1
                _handle_agent_mentions(ch_id, reply, agent_key)

    _save_proactive_log(log)
    print(f"\n  📤 計{posted}件完了\n{'='*60}\n")
    _update_heartbeat(posted, source="proactive")

# ─────────────────────────────
# コマンド: scan（projects/*/tasks.md を読んで pending タスクを表示・state に取り込む）
def cmd_scan(_args):
    sm    = StateManager()
    state = sm.load()

    if not PROJECTS_DIR.exists():
        print(f"\nプロジェクトフォルダが見つかりません: {PROJECTS_DIR}")
        return

    print("\n" + "="*60)
    print("  🔍 プロジェクトスキャン — tasks.md を読み込み中...")
    print("="*60)

    # tasks.md 行パターン: "- [ ] タスク説明 @担当者 #優先度"
    # 柔軟に対応: "- [ ]" or "- [x]" or "- pending:" などを検出
    PENDING_RE = re.compile(r'[-*]\s*\[\s*\]\s+(.+)', re.MULTILINE)
    DONE_RE    = re.compile(r'[-*]\s*\[x\]\s+(.+)', re.MULTILINE | re.IGNORECASE)
    OWNER_RE   = re.compile(r'@(\S+)')
    PRI_RE     = re.compile(r'#(high|medium|low|高|中|低)', re.IGNORECASE)

    pri_map = {"高": "high", "中": "medium", "低": "low"}

    added_total = 0
    for tasks_md in sorted(PROJECTS_DIR.glob("*/tasks.md")):
        proj_name = tasks_md.parent.name
        if proj_name.startswith("_"):
            continue

        content = tasks_md.read_text(encoding="utf-8")

        # 対応するプロジェクトが state にあるか確認、なければ追加
        existing_proj = next(
            (p for p in state["projects"] if p.get("folder") == proj_name or p["name"] == proj_name),
            None
        )
        if existing_proj is None:
            # len() ベースだと削除後に既存IDと重複するため、既存IDの最大値+1を使う
            nums = [int(p["id"][1:]) for p in state["projects"]
                    if str(p.get("id", "")).startswith("P") and str(p.get("id", ""))[1:].isdigit()]
            pid = f"P{(max(nums) + 1) if nums else 1:03d}"
            existing_proj = {
                "id":          pid,
                "name":        proj_name,
                "folder":      proj_name,
                "description": f"{proj_name} プロジェクト（tasks.md から取り込み）",
                "status":      "active",
                "created_at":  date.today().isoformat(),
                "tasks":       [],
            }
            state["projects"].append(existing_proj)
            print(f"\n  ➕ 新規プロジェクト登録: {proj_name}")

        # pending タスクを抽出
        existing_descs = {t["description"] for t in existing_proj.get("tasks", [])}
        pending_lines  = PENDING_RE.findall(content)

        added = 0
        for line in pending_lines:
            line = line.strip()
            if not line or line in existing_descs:
                continue

            owner_m = OWNER_RE.search(line)
            pri_m   = PRI_RE.search(line)
            owner   = owner_m.group(1) if owner_m else "Morgan"
            pri_raw = pri_m.group(1).lower() if pri_m else "medium"
            priority = pri_map.get(pri_raw, pri_raw) if pri_raw in pri_map else pri_raw

            # @タグ と #タグ を本文から除去
            desc = OWNER_RE.sub("", PRI_RE.sub("", line)).strip(" -")
            # 保存済み description はタグ除去後なので desc でも重複判定する（再scanでの重複取り込み防止）
            if desc in existing_descs:
                continue

            # tasks には今回追加分も append 済みなので len() だけで次の番号になる（+added は二重加算）
            task_count = len(existing_proj.get("tasks", []))
            tid = sm.generate_task_id(existing_proj["id"], task_count)

            existing_proj.setdefault("tasks", []).append({
                "id":          tid,
                "description": desc,
                "owner":       owner if owner in AGENTS else "Morgan",
                "status":      "pending",
                "priority":    priority,
            })
            existing_descs.add(line)
            existing_descs.add(desc)
            added += 1

        if added:
            print(f"  📋 {proj_name}: {added}件の新規タスクを取り込みました")
            added_total += added
        else:
            done_count = len(DONE_RE.findall(content))
            pend_count = len(pending_lines)
            print(f"  ✅ {proj_name}: pending={pend_count}件, done={done_count}件 （新規なし）")

    sm.save(state)

    print(f"\n{'─'*60}")
    print(f"  合計 {added_total}件のタスクを取り込みました。")
    print(f"  'company.py status' で確認できます。")
    print(f"{'='*60}\n")

# ─────────────────────────────
# コマンド: run（Agent SDK でリアルタスク実行）
def cmd_run(args):
    try:
        from agent_runner import run_agent_task
    except ImportError as e:
        print(f"エラー: agent_runner のインポートに失敗しました: {e}")
        return

    agent_key = args.agent
    task      = args.task
    cwd       = getattr(args, "cwd", None) or None
    max_turns = getattr(args, "max_turns", 30)

    kwargs = {"max_turns": max_turns}
    if cwd:
        kwargs["cwd"] = cwd

    try:
        run_agent_task(agent_key, task, **kwargs)
    except ValueError as e:
        print(f"\n{e}")
    except Exception as e:
        print(f"\n実行エラー: {e}")

# ─────────────────────────────
# コマンド: assign（state のタスクを社員に実行させる）
def cmd_assign(args):
    try:
        from agent_runner import run_agent_task
    except ImportError as e:
        print(f"エラー: agent_runner のインポートに失敗しました: {e}")
        return

    agent_key = args.agent
    task_id   = args.task_id
    sm        = StateManager()
    state     = sm.load()

    # タスクIDで検索
    found_task = None
    for proj in state.get("projects", []):
        for task in proj.get("tasks", []):
            if task["id"] == task_id:
                found_task = task
                break

    if not found_task:
        print(f"タスク '{task_id}' が見つかりません。")
        print("  python -X utf8 company.py status で確認してください。")
        return

    # in_progress に更新
    found_task["status"] = "in_progress"
    sm.save(state)

    try:
        result = run_agent_task(agent_key, found_task["description"], task_id=task_id)
        found_task["status"] = "done" if not result.is_error else "in_progress"
        sm.save(state)
    except ValueError as e:
        print(f"\n{e}")
        found_task["status"] = "pending"
        sm.save(state)
    except Exception as e:
        print(f"\n実行エラー: {e}")
        found_task["status"] = "pending"
        sm.save(state)

# ─────────────────────────────
# コマンド: pdca（全プロジェクトのPDCA自走サイクル）
PDCA_LOG = Path(__file__).parent / "state" / "pdca_log.json"
PDCA_INTERVAL_HOURS = 24  # 24時間以内に実行済みなら再実行しない

def _load_pdca_log() -> dict:
    try:
        return json.loads(PDCA_LOG.read_text(encoding="utf-8"))
    except Exception:
        return {}

def _save_pdca_log(log: dict):
    PDCA_LOG.parent.mkdir(parents=True, exist_ok=True)
    PDCA_LOG.write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf-8")

def _can_run_pdca(log: dict, channel_id: str) -> bool:
    last_str = log.get(channel_id)
    if not last_str:
        return True
    try:
        last_dt = datetime.fromisoformat(last_str)
        elapsed = (datetime.now() - last_dt).total_seconds() / 3600
        return elapsed >= PDCA_INTERVAL_HOURS
    except Exception:
        return True

def cmd_pdca(_args):
    """全プロジェクトのPDCA自走サイクル: PM が各プロジェクトを Check→Act し、general に週次レポートを投稿"""
    import time
    client = anthropic.Anthropic(api_key=load_api_key())
    log    = _load_pdca_log()

    ch_file = CHANNELS_DIR / "channels.json"
    if not ch_file.exists():
        print("channels.json が見つかりません")
        return
    channels = json.loads(ch_file.read_text(encoding="utf-8"))
    project_channels = [c for c in channels if c.get("type") == "project"]

    print(f"\n{'='*60}")
    print(f"  🔄 PDCA自走サイクル — {len(project_channels)}プロジェクト確認")
    print(f"{'='*60}")

    pdca_summaries = []

    for ch in project_channels:
        ch_id = ch["id"]

        if not _can_run_pdca(log, ch_id):
            print(f"\n  ⏭ #{ch_id} — 24時間以内に実行済み、スキップ")
            continue

        members = _get_channel_eligible_members(ch_id)
        if not members:
            print(f"\n  ⚠️ #{ch_id} — メンバー未設定（キックオフ待ち）、スキップ")
            continue

        proj_dir = PROJECTS_DIR / ch_id
        if not proj_dir.exists():
            continue

        print(f"\n  📊 #{ch_id} PDCA実行中...", flush=True)

        # コンテキスト収集
        brief = ""
        if (proj_dir / "brief.md").exists():
            brief = (proj_dir / "brief.md").read_text(encoding="utf-8")[:600]

        tasks_content = ""
        if (proj_dir / "tasks.md").exists():
            tasks_content = (proj_dir / "tasks.md").read_text(encoding="utf-8")

        history = _get_recent_messages(ch_id, "channel", n=10)

        # プロジェクトPMを特定（members の先頭 = PM）
        pm_key = members[0]

        pdca_prompt = (
            f"あなたはプロジェクト「{ch_id}」のPMです。\n"
            f"以下の情報をもとに、PDCAサイクルを自律的に回し、チャンネルに進捗レビューを投稿してください。\n\n"
            + (f"【プロジェクト概要】\n{brief}\n\n" if brief else "")
            + (f"【現在のタスク状況】\n{tasks_content}\n\n" if tasks_content else "")
            + (f"【直近のチャンネル会話】\n{history}\n\n" if history else "")
            + "【全社の売上目標との整合性を常に意識すること】\n\n"
            + "以下の形式でPDCAレビューを行ってください:\n\n"
            + "**📊 PDCA自走レビュー**\n"
            + "**Plan**: 当初の計画・目標との比較\n"
            + "**Do**: 実施済みの内容・進捗（具体的に）\n"
            + "**Check**: 達成度・問題点・ブロッカー（数値があれば明記）\n"
            + "**Act**: 次のアクション2〜3件（誰が何をするか具体的に）\n\n"
            + "ルール:\n"
            + "- ブロッカーがあれば解決策も自分で提示する\n"
            + "- 他メンバーへの依頼は @名前 でメンション\n"
            + "- @CEO への確認が必要な場合のみ明記\n"
            + "- 300〜500字で\n\n"
            + "メッセージ本文のみ返してください:"
        )

        pdca_review = call_agent(client, pm_key, pdca_prompt, max_tokens=700)
        if pdca_review and len(pdca_review.strip()) > 50:
            dept  = AGENTS[pm_key]["department"]
            emoji = DEPT_EMOJI.get(dept, "📋")
            _write_channel_reply(ch_id, pm_key, dept, emoji, pdca_review.strip())
            print(f"  ✅ #{ch_id} PDCA投稿完了")

            # ブロッカー検出 → 他メンバーを連鎖的に巻き込む
            if any(kw in pdca_review for kw in ["ブロッカー", "問題", "詰まっ", "課題", "リスク"]):
                _handle_agent_mentions(ch_id, pdca_review, pm_key)

            pdca_summaries.append({
                "id": ch_id,
                "summary": pdca_review[:120].replace("\n", " ")
            })
            log[ch_id] = datetime.now().isoformat()

        time.sleep(0.5)

    # 全プロジェクトのサマリーを general チャンネルに週次レポートとして投稿
    if pdca_summaries:
        summary_lines = "\n".join(
            f"・**#{s['id']}**: {s['summary']}..."
            for s in pdca_summaries
        )
        weekly_report = (
            f"## 📈 PDCA週次レポート — {datetime.now().strftime('%Y/%m/%d %H:%M')}\n\n"
            f"各プロジェクトの自走PDCAレビュー結果です。\n\n"
            f"{summary_lines}\n\n"
            f"**全社ゴール**: 全社の売上目標に向けて各チームが自律的にPDCAを回しています。\n"
            f"詳細は各プロジェクトチャンネルを確認してください。"
        )
        _write_channel_reply("general", "Morgan", "PM", "📋", weekly_report)
        print(f"\n  📣 general チャンネルに週次PDCAサマリーを投稿しました")

    _save_pdca_log(log)
    print(f"\n{'='*60}")
    print(f"  ✅ PDCA完了 — {len(pdca_summaries)}プロジェクト処理")
    print(f"{'='*60}\n")

# ─────────────────────────────
# メイン
def main():
    parser = argparse.ArgumentParser(
        description="AI Virtual Company — 会社運営システム",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "コマンド一覧:\n"
            "  status                  案件・タスク一覧\n"
            "  new                     新規プロジェクト（会議開催）\n"
            "  meeting '議題'          臨時会議\n"
            "  escalate '問題'         エスカレーション\n"
            "  chat --agent 名前       個別チャット\n"
        )
    )
    sub = parser.add_subparsers(dest="command")

    sub.add_parser("status",    help="案件・タスク一覧を表示")
    sub.add_parser("dispatch",  help="inbox/ のタスクをPMが読んで社員に振り分け実行")
    sub.add_parser("scan",      help="projects/*/tasks.md を読んで pending タスクを取り込む")
    sub.add_parser("new",       help="新規プロジェクトを開始（会議を開催）")
    sub.add_parser("proactive", help="エージェントが担当チャンネルに能動的に投稿")
    sub.add_parser("pdca",      help="全プロジェクトのPDCA自走サイクルを実行し general に週次レポートを投稿")

    p_m = sub.add_parser("meeting",   help="臨時会議を開催")
    p_m.add_argument("topic", nargs="?", help="議題")

    p_e = sub.add_parser("escalate",  help="問題をエスカレーション")
    p_e.add_argument("problem",    nargs="?", help="問題内容")
    p_e.add_argument("--from",     dest="from_agent", help="報告者")

    p_c = sub.add_parser("chat",      help="個別エージェントとチャット")
    p_c.add_argument("--agent", "-a", help="社員名")

    p_r = sub.add_parser("run",    help="社員にリアルタスクを実行させる（Agent SDK）")
    p_r.add_argument("agent",      help="社員名（例: Riley、Alex、Casey）")
    p_r.add_argument("task",       help="タスク内容（クォートで囲む）")
    p_r.add_argument("--cwd",      default=None, help="作業ディレクトリ")
    p_r.add_argument("--max-turns", type=int, default=30, dest="max_turns")

    p_a = sub.add_parser("assign", help="stateのタスクを社員に実行させる")
    p_a.add_argument("agent",      help="社員名")
    p_a.add_argument("task_id",    help="タスクID（例: P001-T01）")

    args = parser.parse_args()

    dispatch = {
        "status":    cmd_status,
        "new":       cmd_new,
        "meeting":   cmd_meeting,
        "escalate":  cmd_escalate,
        "chat":      cmd_chat,
        "run":       cmd_run,
        "assign":    cmd_assign,
        "dispatch":  cmd_dispatch,
        "scan":      cmd_scan,
        "proactive": cmd_proactive,
        "pdca":      cmd_pdca,
    }

    if args.command in dispatch:
        dispatch[args.command](args)
    else:
        cmd_status(args)
        print("\n使い方:")
        print("  python -X utf8 company.py status")
        print("  python -X utf8 company.py new")
        print("  python -X utf8 company.py meeting '議題'")
        print("  python -X utf8 company.py escalate '問題'")
        print("  python -X utf8 company.py chat --agent Sam\n")

if __name__ == "__main__":
    main()
