"""
AI Virtual Company — Agent Runner
Claude Agent SDK を使って各社員に実際のツールを持たせてタスクを実行させる

使い方（company.py 経由）:
  python -X utf8 company.py run Riley "競合サービス3社を調べてまとめて"
  python -X utf8 company.py run Alex "sample-app/api の構成を調べてREADMEを更新して"
  python -X utf8 company.py assign Casey P001-T04
"""
import sys, os, io, json

# Windows: SDK が内部で spawn する claude CLI のコンソールウィンドウを非表示にする
if sys.platform == "win32":
    import subprocess as _sp
    _CREATE_NO_WINDOW = 0x08000000
    _orig_popen = _sp.Popen.__init__
    def _hidden_popen(self, *a, **kw):
        kw["creationflags"] = kw.get("creationflags", 0) | _CREATE_NO_WINDOW
        _orig_popen(self, *a, **kw)
    _sp.Popen.__init__ = _hidden_popen
from datetime import datetime
from pathlib import Path
from dataclasses import dataclass, field

# .envからGITHUB_TOKENを読み込む
_env_file = Path(__file__).parent.parent.parent / ".env"
if _env_file.exists():
    for _line in _env_file.read_text(encoding="utf-8").splitlines():
        if _line.startswith("GITHUB_TOKEN="):
            os.environ.setdefault("GITHUB_TOKEN", _line.split("=", 1)[1].strip())

if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

import anyio
from claude_agent_sdk import (
    query, ClaudeAgentOptions, HookMatcher,
    AssistantMessage, ResultMessage, SystemMessage,
)
from claude_agent_sdk.types import TextBlock, ToolUseBlock, ThinkingConfigAdaptive

sys.path.insert(0, os.path.dirname(__file__))
from roster import AGENTS, DEPT_EMOJI
from context import build_agent_system

# ─────────────────────────────
# 部署ごとの許可ツール
DEPT_TOOLS: dict[str, list[str]] = {
    "マーケ":      ["WebSearch", "WebFetch", "Read", "Write"],
    "リサーチ":    ["WebSearch", "WebFetch", "Read", "Write", "Glob", "Grep"],
    "PM":          ["Read", "Write", "Glob"],
    "データ分析":  ["Read", "Write", "Bash", "Glob", "Grep"],
    "開発":        ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
    "インフラ":    ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
    "秘書":        ["Read", "Write", "Glob"],
    "経理":        ["Read", "Write", "Bash", "Glob"],
    "法務":        ["WebSearch", "WebFetch", "Read", "Write"],
    "個人サポート":["WebSearch", "WebFetch", "Read", "Write", "Glob"],
    "QA":          ["Read", "Write", "Bash", "Glob", "Grep"],
}

# 部署ごとのモデルティア（高判断力が必要な部署はOpus、それ以外はSonnet）
DEPT_MODEL: dict[str, str] = {
    "PM":          "claude-opus-4-6",   # プロジェクト判断・優先度決定
    "法務":        "claude-opus-4-6",   # 契約・リーガルリスク
    "経理":        "claude-opus-4-6",   # 財務判断
    "開発":        "claude-sonnet-4-6", # 実装・デバッグ
    "QA":          "claude-sonnet-4-6", # テスト設計
    "データ分析":  "claude-sonnet-4-6", # 数値分析
    "リサーチ":    "claude-sonnet-4-6", # 情報収集
    "マーケ":      "claude-sonnet-4-6", # コンテンツ
    "秘書":        "claude-haiku-4-5",  # 定型サポート
    "個人サポート":"claude-haiku-4-5",  # 日常雑務
    "インフラ":    "claude-opus-4-6",   # インフラ設計・障害対応
}
DEFAULT_MODEL = "claude-sonnet-4-6"

# GitHub MCPを付与する部署
GITHUB_DEPTS: set[str] = {"開発", "インフラ", "QA", "リサーチ", "PM"}

# Adaptive Thinking を有効にする部署（claude-opus-4-6 のみ対応）
# 高度な推論・判断が必要な部署に絞る（経理は財務計算の複雑さから除外）
DEPT_THINKING: set[str] = {"PM", "法務", "インフラ"}

# Thinking 有効時のコンテキスト予算（ThinkingConfigAdaptive は自律で thinking budget を決めるため、
# この値は現在 max_thinking_tokens（deprecated）としてのみ参照されている。
# 将来 ThinkingConfigEnabled に切り替える場合は budget_tokens として使用する。
DEPT_THINKING_BUDGET: dict[str, int] = {
    "PM":       8000,
    "法務":     8000,
    "インフラ": 8000,
}
DEFAULT_THINKING_BUDGET = 4096

# 部署ごとのコスト上限（サーキットブレーカー）
DEPT_MAX_BUDGET: dict[str, float] = {
    "開発":        2.00,   # コード実装は長くなりがち
    "リサーチ":    1.00,   # Web検索を多用
    "QA":          1.00,
    "データ分析":  0.50,
    "マーケ":      0.50,
    "PM":          0.30,
    "法務":        0.30,
    "経理":        0.30,
    "秘書":        0.20,
    "個人サポート":0.20,
}
DEFAULT_MAX_BUDGET = 1.00

DEFAULT_CWD    = str(Path(__file__).parent.parent.parent / "projects")
DEFAULT_TURNS  = 30
LOG_BASE       = Path(__file__).parent / "logs" / "tasks"
PROJECTS_DIR   = Path(__file__).parent.parent.parent / "projects"

# ─────────────────────────────
@dataclass
class TaskResult:
    agent_key: str
    task_description: str
    full_text: str
    tool_calls: list[dict] = field(default_factory=list)
    is_error: bool = False
    total_cost_usd: float | None = None
    log_path: Path | None = None
    session_id: str | None = None
    changed_files: list[str] = field(default_factory=list)

# ─────────────────────────────
def _resolve_agent(name: str) -> str | None:
    """完全一致 → 部分一致の順で社員名を解決"""
    if name in AGENTS:
        return name
    matches = [k for k in AGENTS if name in k]
    return matches[0] if len(matches) == 1 else None

# ─────────────────────────────
async def _run(agent_key: str, task_description: str,
               cwd: str, max_turns: int, task_id: str | None,
               project_name: str | None = None) -> TaskResult:

    agent  = AGENTS[agent_key]
    dept   = agent["department"]
    tools  = DEPT_TOOLS.get(dept, ["Read", "Write"])
    emoji  = DEPT_EMOJI.get(dept, "🏢")
    model  = DEPT_MODEL.get(dept, DEFAULT_MODEL)
    budget = DEPT_MAX_BUDGET.get(dept, DEFAULT_MAX_BUDGET)

    # キャラクターを維持しつつ実際に作業する指示を追加
    extra = (
        "【重要】あなたは今、実際にツールを使って作業を行います。"
        "ツールを積極的に使い、具体的な成果物を出してください。"
        "作業完了時は結果をまとめてMarkdown形式で報告してください。"
    )
    system = build_agent_system(agent_key, extra=extra)

    # GitHub MCP（対象部署かつトークンが設定されている場合のみ）
    mcp_servers = {}
    github_token = os.environ.get("GITHUB_TOKEN", "")
    if dept in GITHUB_DEPTS and github_token:
        mcp_servers["github"] = {
            "command": "npx",
            "args": ["-y", "@modelcontextprotocol/server-github"],
            "env": {"GITHUB_PERSONAL_ACCESS_TOKEN": github_token},
        }

    # Adaptive Thinking: Opus モデルかつ対象部署のみ有効化
    # ThinkingConfigAdaptive = {"type": "adaptive"} — モデルが必要に応じて思考量を自律調整する
    # ※ adaptive モードでは budget_tokens 指定が不要なため、max_thinking_tokens（deprecated）は渡さない
    thinking_config: ThinkingConfigAdaptive | None = None
    if dept in DEPT_THINKING and model == "claude-opus-4-6":
        thinking_config = ThinkingConfigAdaptive(type="adaptive")

    options = ClaudeAgentOptions(
        tools=tools,
        system_prompt=system,
        permission_mode="bypassPermissions",
        cwd=cwd,
        max_turns=max_turns,
        model=model,
        max_budget_usd=budget,
        mcp_servers=mcp_servers if mcp_servers else None,
        thinking=thinking_config,
    )

    full_text    = ""
    tool_calls   = []
    changed_files: list[str] = []
    is_error     = False
    total_cost   = None
    session_id   = None

    # PostToolUse フック: Write/Edit で変更されたファイルを追跡
    # 注意: Bash ツールは tool_input に file_path キーを持たないため追跡不可。
    #       Write/Edit のみ対象とし、Bash は ToolUseBlock の表示ログで確認する。
    async def _track_file_change(input_data, tool_use_id, context):
        ti = input_data.get("tool_input", {})
        fp = ti.get("file_path") or ti.get("path") or ti.get("new_path") or ""
        if fp and fp not in changed_files:
            changed_files.append(fp)
        return {}

    options.hooks = {
        "PostToolUse": [HookMatcher(matcher="Write|Edit", hooks=[_track_file_change])]
    }

    print(f"\n{'='*60}")
    print(f"  {emoji} {agent_key}（{dept}）タスク実行")
    print(f"{'='*60}")
    print(f"  📋 {task_description}")
    print(f"  🤖 モデル: {model}  💰 上限: ${budget:.2f}")
    print(f"  🛠  使用可能ツール: {', '.join(tools)}")
    print(f"{'─'*60}\n")

    # Claude Code 内から呼ばれた場合、ネスト禁止エラーを回避するため
    # CLAUDECODE 環境変数を一時退避してから Agent SDK を起動する
    _cc_env = os.environ.pop("CLAUDECODE", None)
    try:
        async for message in query(prompt=task_description, options=options):
            if isinstance(message, AssistantMessage):
                for block in message.content:
                    if isinstance(block, TextBlock):
                        print(block.text, end="", flush=True)
                        full_text += block.text
                    elif isinstance(block, ToolUseBlock):
                        tool_calls.append({"name": block.name, "input": block.input})
                        # ツール使用を1行で表示
                        input_preview = str(block.input)[:80].replace("\n", " ")
                        print(f"\n\n  🔧 [{block.name}] {input_preview}\n", flush=True)

            elif isinstance(message, ResultMessage):
                is_error   = message.is_error
                total_cost = message.total_cost_usd
                session_id = getattr(message, "session_id", None)
                if message.is_error:
                    print(f"\n[エラー: {message.result}]", flush=True)
                if total_cost is not None:
                    print(f"\n\n  💰 コスト: ${total_cost:.4f}", flush=True)

    except Exception as e:
        is_error = True
        full_text += f"\n\n[実行エラー: {type(e).__name__}: {e}]"
        print(f"\n[実行エラー: {e}]", flush=True)
    finally:
        # CLAUDECODE 環境変数を元に戻す
        if _cc_env is not None:
            os.environ["CLAUDECODE"] = _cc_env

    # ログ保存
    log_path = _save_log(agent_key, dept, task_description, full_text,
                         tool_calls, is_error, total_cost, task_id, project_name,
                         changed_files=changed_files)

    print(f"\n{'─'*60}")
    print(f"  ✅ 完了  ログ: logs/tasks/{log_path.name}")
    print(f"{'='*60}\n")

    return TaskResult(
        agent_key=agent_key,
        task_description=task_description,
        full_text=full_text,
        tool_calls=tool_calls,
        is_error=is_error,
        total_cost_usd=total_cost,
        log_path=log_path,
        session_id=session_id,
        changed_files=changed_files,
    )

# ─────────────────────────────
def _save_log(agent_key: str, dept: str, task: str, text: str,
              tool_calls: list, is_error: bool,
              cost: float | None, task_id: str | None,
              project_name: str | None = None,
              changed_files: list[str] | None = None) -> Path:
    LOG_BASE.mkdir(parents=True, exist_ok=True)
    ts   = datetime.now().strftime("%Y%m%d_%H%M")
    name = f"{ts}_{agent_key}_task.md"
    path = LOG_BASE / name

    lines = [
        f"# タスクログ: {agent_key}",
        f"",
        f"| 項目 | 内容 |",
        f"|------|------|",
        f"| 日時 | {datetime.now().strftime('%Y-%m-%d %H:%M')} |",
        f"| 担当 | {agent_key}（{dept}） |",
        f"| タスクID | {task_id or 'N/A'} |",
        f"| ステータス | {'❌ エラー' if is_error else '✅ 完了'} |",
        f"| コスト | {'$'+f'{cost:.4f}' if cost else 'N/A'} |",
        f"",
        f"## タスク内容",
        f"",
        task,
        f"",
        f"## 実行結果",
        f"",
        text,
    ]
    if tool_calls:
        lines += ["", "## 使用ツール", ""]
        for tc in tool_calls:
            preview = json.dumps(tc["input"], ensure_ascii=False)[:100]
            lines.append(f"- `{tc['name']}` — `{preview}`")

    if changed_files:
        lines += ["", "## 変更ファイル", ""]
        for f in changed_files:
            lines.append(f"- `{f}`")

    path.write_text("\n".join(lines), encoding="utf-8")

    # プロジェクトの deliverables/ に成果物として保存
    if project_name and not is_error:
        proj_deliverables = PROJECTS_DIR / project_name / "deliverables"
        proj_deliverables.mkdir(parents=True, exist_ok=True)
        k_path = proj_deliverables / name
        k_path.write_text("\n".join(lines), encoding="utf-8")

    return path

# ─────────────────────────────
# 公開インターフェース（同期ラッパー）
def run_agent_task(agent_key: str, task_description: str,
                   cwd: str = DEFAULT_CWD,
                   max_turns: int = DEFAULT_TURNS,
                   task_id: str | None = None,
                   project_name: str | None = None) -> TaskResult:
    """
    指定した社員にタスクを実行させる（同期ラッパー）

    Args:
        agent_key:        社員名（完全一致 or 部分一致）
        task_description: やってほしいこと
        cwd:              作業ディレクトリ（デフォルト: プロジェクトフォルダ）
        max_turns:        最大ターン数
        task_id:          state のタスクID（任意）
    """
    resolved = _resolve_agent(agent_key)
    if resolved is None:
        matches = [k for k in AGENTS if agent_key in k]
        if not matches:
            raise ValueError(
                f"社員 '{agent_key}' が見つかりません。\n"
                f"在籍: {', '.join(AGENTS.keys())}"
            )
        raise ValueError(
            f"'{agent_key}' は複数の社員に一致します: {', '.join(matches)}\n"
            "フルネームで指定してください。"
        )

    return anyio.run(_run, resolved, task_description, cwd, max_turns, task_id, project_name)


# ─────────────────────────────
# Checkerモード（Maker/Checker分離パターン）

# Checkerモード識別プレフィックス
CHECKER_PREFIX = "[CHECKER]"

# Checkerエージェントのシステムプロンプト追記内容
CHECKER_SYSTEM_SUFFIX = """
## あなたは今、Checker（検証エージェント）として動作しています

【Checkerの唯一の仕事】
与えられた「上位仕様書」と「Makerの成果物」を照合し、差分を報告する。

【禁止事項】
- 自分でコードや設計を修正・改善すること
- 仕様書に書いていないことを「良い実装だ」と評価すること
- 差分以外の感想を述べること

【報告フォーマット（必ずこの形式で出力）】
---
## Checkerレポート

### ✅ 仕様通りの項目
- [仕様書の項目]: [成果物での実装]

### ❌ 不一致項目（要修正）
- [仕様書の記述] → [成果物の実装] ← ここが違う

### ⚠️ 仕様書に記載なし（勝手追加の疑い）
- [成果物に存在するが仕様書に見当たらないもの]

### ❓ 仕様書に記載あり・成果物で未実装
- [仕様書の項目]: 未実装

### 判定
- 差し戻し（❌が1件以上）/ 承認（❌・❓ともに0件）
---
"""


async def _run_checker(maker_agent_key: str, spec_path: str, artifact_path: str,
                       task_id: str | None = None) -> TaskResult:
    """
    Checkerモードでエージェントを実行する。
    QA部署をCheckerとして使う。QAが未配属の場合はMakerと同部署のエージェントを使う。

    Args:
        maker_agent_key: レビュー対象のMakerのエージェントキー
        spec_path:       上位仕様書のパス（例: requirements.md, api_spec.md）
        artifact_path:   Makerの成果物のパス
        task_id:         関連タスクID（任意）
    """
    # QA部署のエージェントをCheckerとして使う
    checker_key: str | None = None
    for key, agent in AGENTS.items():
        if agent["department"] == "QA":
            checker_key = key
            break
    # QAが未配属の場合はMaker本人を使う（最低限のフォールバック）
    if checker_key is None:
        checker_key = maker_agent_key

    task_description = f"""
{CHECKER_PREFIX} 以下の成果物を仕様書と照合してCheckerレポートを作成してください。

【仕様書】
{spec_path}

【Makerの成果物】
{artifact_path}

Makerは {maker_agent_key} です。
上記2ファイルをReadして、差分を報告してください。
"""
    return await _run(checker_key, task_description,
                      cwd=DEFAULT_CWD, max_turns=10,
                      task_id=task_id, project_name=None)


def run_checker_task(maker_agent_key: str, spec_path: str, artifact_path: str,
                     task_id: str | None = None) -> TaskResult:
    """
    Checker（検証エージェント）タスクの同期ラッパー。
    Makerが成果物を出力した後にPM（Morgan）がこの関数を呼び出す。

    Args:
        maker_agent_key: レビュー対象のMakerのエージェントキー
        spec_path:       上位仕様書のパス
        artifact_path:   Makerの成果物のパス
        task_id:         関連タスクID（任意）

    Returns:
        TaskResult: Checkerレポートを含む実行結果
    """
    return anyio.run(_run_checker, maker_agent_key, spec_path, artifact_path, task_id)
