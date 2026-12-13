"""
AI Virtual Company — マルチエージェント組織システム（Agent SDK版）

CEOが指示 → COOが取締役会を招集 → 各役員が議論 → 方針決定
→ PMがWBS作成 → 各担当（エンジニア・QA・リサーチャー・秘書）が実行
"""

import anyio
import datetime
import os
from claude_agent_sdk import query, ClaudeAgentOptions, ResultMessage
from agents.personas import AGENTS


async def call_agent(agent_key: str, prompt: str) -> str:
    """指定エージェントを呼び出して返答を得る"""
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


async def board_meeting(ceo_instruction: str) -> dict:
    """取締役会議を実行する"""

    print("\n" + "=" * 60)
    print("📋 取締役会議 開催中...")
    print("=" * 60)

    log = {}

    # ── Step 1: COOが議題を設定 ──
    print(f"\n🎯 [{AGENTS['coo']['name']}] 議題設定中...")
    log["coo_opening"] = await call_agent(
        "coo",
        f"CEOから以下の指示が来ました。取締役会の議題を設定し、各役員（CTO・CMO・CFO）に何を議論してほしいか伝えてください。\n\n【CEO指示】\n{ceo_instruction}",
    )
    print(f"\n{AGENTS['coo']['name']}：\n{log['coo_opening']}")

    # ── Step 2: CTO・CMO・CFOが並列で意見を述べる ──
    context = f"取締役会の議題：\n{log['coo_opening']}\n\n元のCEO指示：{ceo_instruction}"
    print("\n💬 役員3名が意見を検討中（並列実行）...")

    opinions: dict[str, str] = {}

    async def collect_opinion(role: str):
        opinions[role] = await call_agent(
            role,
            f"取締役会で以下が議題になっています。あなたの専門的な立場から具体的な意見を述べてください。\n\n{context}",
        )

    async with anyio.create_task_group() as tg:
        for role in ["cto", "cmo", "cfo"]:
            tg.start_soon(collect_opinion, role)

    for role in ["cto", "cmo", "cfo"]:
        log[f"{role}_opinion"] = opinions[role]
        print(f"\n{AGENTS[role]['name']}：\n{opinions[role]}")

    # ── Step 3: COOが全意見をまとめて方針決定 ──
    print(f"\n✅ [{AGENTS['coo']['name']}] 方針をまとめています...")
    log["final_plan"] = await call_agent(
        "coo",
        f"""以下の取締役会議の内容を踏まえて、最終的な実行方針をまとめてください。

【元のCEO指示】
{ceo_instruction}

【CTOの意見（技術視点）】
{log['cto_opinion']}

【CMOの意見（マーケ視点）】
{log['cmo_opinion']}

【CFOの意見（財務視点）】
{log['cfo_opinion']}

各部署（開発・マーケティング・リサーチ・経理・QA・秘書）への具体的な指示を含めた実行プランをまとめてください。""",
    )
    print(f"\n{AGENTS['coo']['name']}（最終方針）：\n{log['final_plan']}")

    # ── Step 4: PMがWBSに落とす ──
    print(f"\n📋 [{AGENTS['pm']['name']}] WBSに落とし込み中...")
    log["wbs"] = await call_agent(
        "pm",
        f"""取締役会議の最終方針をもとに、実行タスクをWBS形式で整理してください。

【最終実行方針】
{log['final_plan']}

【元のCEO指示】
{ceo_instruction}

以下の形式でWBSを作成してください：
- 大タスク（フェーズ）
  - 中タスク（担当部署・担当者）
    - 小タスク（具体的な作業）
- 各タスクに想定期限・優先度（高/中/低）を付ける
- 担当者は以下から選定する：
  - 実装・開発 → けんたくん（エンジニア）
  - テスト・品質保証 → じゅんさん（QA）
  - 市場調査・競合分析 → ななさん（リサーチャー）
  - スケジュール調整・メール・事務 → りょうこさん（秘書）
  - 技術判断・設計・レビュー → たくさん（CTO）
  - マーケ戦略・提案資料 → みさっちゃん（CMO）
  - 収支・予算管理 → けんさん（CFO）
  - 進捗管理・報告 → だいさん（PM）
- 依存関係があるタスクは明記する
- 完了したらナレッジとして記録すべき点も末尾に記載する""",
    )
    print(f"\n{AGENTS['pm']['name']}（WBS）：\n{log['wbs']}")

    return log


async def execute_tasks(wbs: str, final_plan: str) -> dict:
    """WBSを受けて各担当エージェントが実行コメントを出す"""

    print("\n" + "=" * 60)
    print("🚀 タスク実行フェーズ開始...")
    print("=" * 60)

    execution_log = {}

    # 各担当が並列で自分のタスクを確認・実行方針を述べる
    async def execute_role(role: str, role_label: str):
        execution_log[role] = await call_agent(
            role,
            f"""WBSが確定しました。あなたが担当するタスクを確認し、具体的な実行方針・手順・注意点を述べてください。

【最終実行方針】
{final_plan}

【WBS全体】
{wbs}

あなたの担当範囲に絞って、具体的にどう動くかを述べてください。
担当がない場合は「今回の案件では担当タスクなし」と答えてください。""",
        )
        print(f"\n{AGENTS[role]['name']}（実行方針）：\n{execution_log[role]}")

    execution_roles = [
        ("secretary", "事務・スケジュール"),
        ("engineer", "実装"),
        ("researcher", "リサーチ"),
        ("qa", "テスト"),
    ]

    print("\n⚙️  各担当が実行方針を検討中（並列実行）...")
    async with anyio.create_task_group() as tg:
        for role, label in execution_roles:
            tg.start_soon(execute_role, role, label)

    # QAがテスト仕様書の骨子を作成
    print(f"\n📝 [{AGENTS['qa']['name']}] テスト仕様書の骨子を作成中...")
    execution_log["test_spec"] = await call_agent(
        "qa",
        f"""実装フェーズに入る前に、テスト仕様書の骨子を作成してください。

【最終実行方針】
{final_plan}

【WBS全体】
{wbs}

以下の形式でテスト仕様書の骨子を作成してください：

# テスト仕様書

## テスト対象
## テスト環境
## テストケース一覧
| No. | テスト観点 | テスト内容 | 入力値 | 期待値 | テスト種別（単体/結合/外部） | 優先度 |
|-----|-----------|-----------|--------|--------|---------------------------|-------|

## カバレッジ目標
## 合否基準
## リスク・除外事項""",
    )
    print(f"\n{AGENTS['qa']['name']}（テスト仕様書骨子）：\n{execution_log['test_spec']}")

    return execution_log


def save_meeting_log(instruction: str, log: dict, execution_log: dict = None):
    """会議ログをファイルに保存する"""
    os.makedirs("memory/meetings", exist_ok=True)
    timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    filepath = f"memory/meetings/{timestamp}.md"

    with open(filepath, "w", encoding="utf-8") as f:
        f.write("# 取締役会議ログ\n\n")
        f.write(f"**日時:** {datetime.datetime.now().strftime('%Y-%m-%d %H:%M')}\n\n")
        f.write(f"## CEO指示\n{instruction}\n\n")
        f.write(f"## {AGENTS['coo']['name']} — 議題設定\n{log.get('coo_opening','')}\n\n")
        f.write(f"## {AGENTS['cto']['name']} — 技術視点\n{log.get('cto_opinion','')}\n\n")
        f.write(f"## {AGENTS['cmo']['name']} — マーケ視点\n{log.get('cmo_opinion','')}\n\n")
        f.write(f"## {AGENTS['cfo']['name']} — 財務視点\n{log.get('cfo_opinion','')}\n\n")
        f.write(f"## 最終実行方針\n{log.get('final_plan','')}\n\n")
        f.write(f"## {AGENTS['pm']['name']} — WBS\n{log.get('wbs','')}\n\n")

        if execution_log:
            f.write("---\n\n# 実行フェーズ\n\n")
            f.write(f"## {AGENTS['secretary']['name']} — 実行方針\n{execution_log.get('secretary','')}\n\n")
            f.write(f"## {AGENTS['engineer']['name']} — 実行方針\n{execution_log.get('engineer','')}\n\n")
            f.write(f"## {AGENTS['researcher']['name']} — 実行方針\n{execution_log.get('researcher','')}\n\n")
            f.write(f"## {AGENTS['qa']['name']} — 実行方針\n{execution_log.get('qa','')}\n\n")
            f.write(f"## {AGENTS['qa']['name']} — テスト仕様書骨子\n{execution_log.get('test_spec','')}\n\n")

    print(f"\n📝 会議ログを保存しました: {filepath}")


async def run_company_async():
    print("\n" + "=" * 60)
    print("🏢  AI Virtual Company — AI仮想組織システム")
    print("=" * 60)
    print("CEOとして指示を入力してください。（終了: exit）\n")

    while True:
        ceo_input = input("CEO > ").strip()
        if not ceo_input:
            continue
        if ceo_input.lower() in ["exit", "quit", "終了"]:
            print("\nシャットダウンします。お疲れ様でした。")
            break

        # 取締役会議
        log = await board_meeting(ceo_input)

        # 実行フェーズ（タスク振り分け + テスト仕様書）
        print("\n取締役会議が完了しました。実行フェーズに移りますか？ (y/n): ", end="")
        proceed = input().strip().lower()
        execution_log = None
        if proceed == "y":
            execution_log = await execute_tasks(log["wbs"], log["final_plan"])

        save_meeting_log(ceo_input, log, execution_log)

        print("\n" + "=" * 60)
        print("✅ 完了しました。")
        print("=" * 60 + "\n")


def run_company():
    anyio.run(run_company_async)
