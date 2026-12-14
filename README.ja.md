# AI Virtual Company

**Claude で動く「AI仮想会社」。CEO の一言を AI 役員が議論して1つの方針にまとめ、11部署・21名の AI 社員に振り分けて実行するマルチエージェントシステムです。**

[English README](README.md)

**ライブデモ：** https://ai-virtual-company-kappa.vercel.app（デモモード：架空データ・読み取り専用・AI 呼び出しなし）

![プロジェクトチャンネル：CEOの質問をPMエージェントが整理して担当に振る](docs/images/channel.png)

[![CI](https://github.com/mct122/ai-virtual-company/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/ai-virtual-company/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-988%20passing-brightgreen)
![Coverage](https://img.shields.io/badge/coverage-98.9%25%20(Python)-brightgreen)
![Python](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

---

## 解決したい課題

一人でクライアントワークをするには、計画・調査・実装・テスト・お金・契約まで、本来はチームが必要です。人を雇うのは現実的ではなく、1つのチャットAIでは文脈を忘れ、すぐ同意してしまい、反対意見も出ません。

このプロジェクトは、**行動する前に AI 同士で議論し**、部署ごとのルールに従い、リスクのある作業の前には必ず人間に確認する「小さな AI の会社」を一人の人間に提供します。

## しくみ

1. **CEO（人間）が指示を1つ出す** — CLI（`python main.py`）または Slack 風の Web UI から。
2. **取締役会議**：COO エージェントが議題を設定し、**CTO・CMO・CFO が並列で意見を出し**（`anyio` タスクグループ）、COO が1つの方針にまとめます。既定は Claude で、Ollama 経由の無料ローカルモデル（`LLM_PROVIDER=ollama`）でも動きます。
3. **ディスパッチ**：チャットのメッセージや `@メンション` はインボックスのタスクファイルになり、**PM エージェント**がチャンネルのメンバーの中から適任者に振り分けます。
4. **実行**：各社員は **Claude Agent SDK** で動き、部署ごとにツール・モデル・コスト上限が決まっています（例：リサーチは Web 検索可、経理は編集不可）。
5. **部署ルールはファイル**：`company/` 以下の各部署に `CLAUDE.md`（ルール）と `SKILL.md`（手順書）があり、全社ルールは `company/CLAUDE.md` にあります。Claude Code はそのフォルダで作業するときにこれを読み、社員エージェントには `company/agents/context.py` が組み立てるプロンプトで主要なルールを渡します（[アーキテクチャ](#アーキテクチャハーネス設計)）。
6. **Human in the loop**：本番操作・クライアントへの送信・支出は CEO 承認が必須。エスカレーションは PM → チーフ・オブ・スタッフ → CEO の順。

## アーキテクチャ：ハーネス設計

エージェント同士のつなぎ方、それぞれに渡す情報、作業の検証、記録されるログ、人間の承認が必要なものをまとめます。各項目に実装しているファイルを書いています。

```mermaid
flowchart TD
    CEO([CEO - 人間])

    subgraph PLAN[プランナー - agents/board_meeting.py]
        COO1[COO: 議題設定] --> EXE[CTO・CMO・CFO が並列で意見]
        EXE --> COO2[COO: 方針を1つに]
        COO2 --> WBS[PM: 担当者つき WBS]
    end

    CEO -->|python main.py| COO1
    CEO -->|メッセージ・@メンション・DM| UI[Next.js UI - ui/]
    PLAN -.->|LLM_PROVIDER| LLM[Claude Agent SDK または手元の Ollama]
    WBS --> MEET[(memory/meetings/)]

    UI -->|メタデータ行つきタスクファイル| INBOX[(inbox/ タスクファイル)]
    INBOX --> ROUTE[PM の振り分け - dispatch.py・routing.py<br/>チャンネルのメンバーのみ]
    ROUTE --> EXEC[実行者: 社員エージェント - agent_runner.py<br/>部署ごとのツール・モデル・予算]
    CTX[コンテキスト - context.py・messaging.py・storage.py] --> EXEC
    EXEC -->|返信| CH[(channels/ JSON)]
    CH -->|SSE| UI
    EXEC --> LOG[(タスクログ・agent_log・task_stack)]
    EXEC --> CHECK{返信チェック - escalation.py}
    CHECK -->|担当外・@メンション| INBOX
    CHECK -->|承認が必要・情報不足| ESC[(escalations/)]
    ESC -->|通知・board/status.md・/escalations 画面| CEO
    EXEC --> LEARN[learning.py: 教訓・振り返り] --> CTX
```

### 役割

| 役割 | 担当 | コード | 内容 |
|---|---|---|---|
| プランナー | COO | `agents/board_meeting.py` | CEO の指示を議題にし、3人の意見を1つの実行計画にまとめる |
| 助言役 | CTO・CMO・CFO | `agents/board_meeting.py` | 同じ議題に同時に回答（`anyio` タスクグループ）。ツールなし、最大3ターン |
| タスク計画・振り分け | PM（Morgan） | `board_meeting.py`（WBS）、`company/agents/dispatch.py`、`routing.py` | WBS（担当・期限・優先度・依存関係）を作り、インボックスの各タスクをチャンネルのメンバーから1人に割り当てる |
| 実行者 | 11部署・21名の社員 | `company/agents/roster.py`、`agent_runner.py` | Claude Agent SDK で作業。部署ごとのツール（`DEPT_TOOLS`）・モデル（`DEPT_MODEL`）・コスト上限（`DEPT_MAX_BUDGET`）・30ターン |
| 評価者 | Checker としての QA エージェント | `agent_runner.run_checker_task` | 成果物を仕様と突き合わせ、決まった形式（一致・不一致・仕様外の追加・未実装・判定）で報告する。PM の流れから呼ぶための関数で、`dispatch.py` からはまだ自動では呼ばれない |

取締役会議の実行フェーズ（任意、`execute_tasks`）では、秘書・エンジニア・リサーチャー・QA が自分の担当の進め方を書き、QA がテスト仕様書の骨子を作ります。

### コンテキストの組み立てと受け渡し

- **取締役会議:** 各役員のシステムプロンプトはペルソナ（`agents/personas.py`、`COMPANY_LANG=ja` なら `personas_ja.py`）。ステップ間で渡すのはテキストだけです（議題と CEO 指示 → 助言役、3つの意見 → COO、計画 → PM）。
- **ファイルによるメッセージバス:** UI は各メッセージを `.txt` のタスクファイルとして `inbox/` に書きます。先頭は `【チャンネル: general】` のようなメタデータ行です（書式は `company/agents/config.py` の `MARK_*`）。`dispatch.py` が `inbox/`・`company/agents/inbox/`・`projects/_inbox/` を読み、処理済みファイルを `company/agents/processed/` に移します。返信は `channels/<id>/messages.json`・`company/agents/dm/<名前>.json`・`projects/<名前>/chat.json` に追記され、UI が SSE で表示します。返信中の `@メンション` は新しいインボックスファイルになり（1段まで、チャンネルのメンバーのみ）、`依存タスク` 行があるタスクは依存先が終わるまで待ちます。
- **社員のシステムプロンプト**（`context.build_agent_system`）: ペルソナ（`roster.py`、`COMPANY_LANG=ja` なら `roster_ja.py`）＋全社の行動規範（`CORE_VALUES`：推測禁止、Checker のルール、エスカレーションの書式）＋社員名簿＋信頼する同僚（`company/agents/state/relationships.json`）＋スコア上位8件のフィードバック＋最新の振り返り＋CEO の好み。PM にはプロジェクトの RTM の未完了数（`rtm.py`）も入ります。
- **タスクのプロンプト:** 会話の直近10件、ほかのチャンネルでのやり取り（`company/agents/state/agent_log/`）、プロジェクトの `brief.md`・`tasks.md`・`scope.md`・`wbs.md`・`notes.md`（長さを制限）、連携したワークスペースのファイル、添付ファイル（`messaging.py`、`storage.py`）。
- **ルールファイル:** `company/CLAUDE.md`（全社ルール）と `company/<部署>/CLAUDE.md`・`SKILL.md` は、そのフォルダで作業する Claude Code 向けのルールと手順書です。`agent_runner.py` は `setting_sources` を設定していないので、SDK での実行はこれらのファイルを読み込みません。社員エージェントのルールは上のプロンプトで渡します。
- **記憶と学習**（`learning.py`）: CEO の指摘は社員ごとのフィードバック（`company/agents/feedback/`）に、CEO の好みは `company/agents/memory/ceo_preferences.md` に、案件の事実はプロジェクトの `notes.md` に保存されます。SDK のタスクが終わるたびに1行の教訓を追加でき、5件終わるごとに振り返り（`company/agents/reflection/`）を書きます。

### 検証

| チェック | 確認できること | 場所 |
|---|---|---|
| 偽モデルを使う pytest | 振り分け、プロンプト、ディスパッチ、エスカレーション、学習、取締役会議（並列・エラー・タイムアウト・不正な出力）。`tests/fakes.py` が Anthropic クライアントを置き換え、`tests/conftest.py` が実行時フォルダをすべて一時フォルダに向けるので、有料 API を呼ぶテストはありません | `tests/`、CI でカバレッジ 95% 未満は失敗 |
| UI テスト | Vitest の単体＋API 結合（カバレッジ閾値つき）、`test:i18n`（UI の文字列すべてに日英がある）、`test:demo`、Chrome での `test:e2e`、`test:a11y`（axe）、`test:security`、`test:visual`（Windows の基準画像） | `ui/tests/`、`.github/workflows/ci.yml` |
| 取締役会議の評価（Claude） | 架空の固定指示3件×3回で、成功率・所要時間・トークン・コスト・計画の一貫性を測る。予算上限あり（既定 $3）。`--dry-run` は費用ゼロ | `scripts/eval_board_meeting.py` → `eval/REPORT.md` |
| ローカルモデルの評価（Ollama） | 同じローカルモデルで「1回で直接答える」と「取締役会議」を比べ、[docs/eval-rubric.md](docs/eval-rubric.md) で採点 | `scripts/eval_local.py` → `eval/LOCAL_REPORT.md` |
| 製品内のチェック | Checker モード（上記）、RTM の抜け漏れチェック（`rtm.py`：設計・実装・テストの抜け、`is_ready_for_release`）、デッドロック検知（`escalation.check_deadlock`：差し戻し3回で緊急エスカレーション）。いずれも関数として用意しており、現在つながっているのは RTM の未完了数（PM のプロンプト）だけです | `company/agents/` |

マージ前のチェックリストは [DEFINITION_OF_DONE.md](DEFINITION_OF_DONE.md) にあります。

### ログとトレーサビリティ

| 内容 | 保存先 | 書き込み元 |
|---|---|---|
| 取締役会議：指示・議題・3人の意見・計画・WBS・実行フェーズ | `memory/meetings/<日時>.md` | `board_meeting.save_meeting_log` |
| SDK のタスクごと：タスク・結果・使ったツール・変更ファイル・コスト・状態 | `company/agents/logs/tasks/`（プロジェクト名を渡したときは `projects/<案件>/deliverables/` にも） | `agent_runner._save_log` |
| 社員ごとの全やり取り（チャンネル・DM をまたぐ） | `company/agents/state/agent_log/<社員>.jsonl` | `storage.log_agent_exchange` |
| タスクの状態（実行中・完了・失敗、担当、チャンネル、時刻） | `company/agents/state/task_stack.json` | `storage.stack_register`、`stack_complete` |
| 処理済みのインボックスファイル | `company/agents/processed/` | `storage.mark_processed` |
| エスカレーションと質問リスト | `escalations/urgent/`・`escalations/normal/`、まとめは `board/status.md` | `escalation.py` |
| ディスパッチ・自発投稿の実行記録 | `board/HEARTBEAT.md`（直近30回）、`company/agents/state/proactive_log.json`・`pdca_log.json` | `storage.update_heartbeat`、`autonomy.py` |
| 要件のトレーサビリティ（REQ-ID → 設計 → コード → テスト） | `projects/<案件>/rtm.json` | `rtm.py` |
| 評価の実行結果 | `eval/results/`、`eval/local/<run-id>/` | `scripts/eval_*.py` |

これらは実行時のデータで、`.gitignore` で除外しています（実際に実行した評価のレポートと生データは除く。ドライランの出力は除外）。

### 承認ルール

**コードで強制している制限**
- 部署ごとのツール（`DEPT_TOOLS`）：例えば `Edit` を使えるのは開発とインフラだけ、Web 検索はマーケ・リサーチ・法務・個人サポートだけ。GitHub（MCP）は5部署のみで、`GITHUB_TOKEN` があるときだけ。
- タスクごとのコスト上限（`DEPT_MAX_BUDGET`、$0.20〜$2.00）と30ターン。上限に達すると SDK が実行を止めます。
- 割り当てやメンションへの返信はチャンネルのメンバーだけ。メンションの連鎖は1段まで。自分自身への再委任はできません。
- デモモード（`DEMO_MODE=true`）では書き込みとエージェント操作をすべて `403` で拒否します。
- 社員エージェントは `permission_mode="bypassPermissions"` で動きます。許可リスト内のツール呼び出しは1回ずつ確認されず、作業フォルダはサンドボックスではありません。

**コードが CEO に上げるもの**
- 緊急・承認のキーワード（例：「障害」「承認が必要」「スコープ外」、英語の "outage" "needs approval" など）を含む返信は `escalations/urgent/` か `escalations/normal/` にファイルを書きます（`detect_escalation_in_reply`）。
- 情報不足を示す返信は、選択肢 A / B / C つきの質問リストを書きます。CEO は `inbox/` にファイルを置いて答えます（`detect_info_shortage`）。
- `python company/agents/company.py escalate` は PM → チーフ・オブ・スタッフ → CEO の順に上げ、会社の状態ファイルに記録します。
- 新しいエスカレーションは Windows の通知を出し、`board/status.md` を更新します。UI では `/escalations` に一覧が出ます。

**文書のルール**（`company/CLAUDE.md` の「CEO escalation criteria」と「Decision authority」）：本番操作（Railway・DB・デプロイ）は設計書と CEO 承認が必要。クライアントへのメッセージはエージェントが下書きし CEO が送る。スコープ外の作業、5万円以上の支出、法的リスク、新しい社員の追加は CEO が判断。それ以外は確認なしで進めます。これはエージェントへの指示であり、コードがこうした操作を止めるわけではありません。上のように返信の中から検知します。

## スクリーンショット

| ここから始める（Start here） | 取締役会議の再生（CTO・CMO・CFO の回答を、考え中の COO に引き継いだところ） |
|---|---|
| ![Start here](docs/images/start.png) | ![取締役会議の再生](docs/images/board-replay.png) |

| プロジェクトチャンネル | 取締役会議（サンプル） | 社員名簿 |
|---|---|---|
| ![Channel](docs/images/channel.png) | ![Board meeting](docs/images/board-meeting.png) | ![Roster](docs/images/roster.png) |

**デモモード**（架空データ、API キーなし、Python なし）で撮影しています。

再生には控えめな動きがあります。各役員は回答の前に「考え中」（点滅するドットと光る行）を表示し、回答はフェードインします。3人の回答が COO に引き継がれてから、まとめた方針が現れます。チャットの新着メッセージはスライドインします。どの遷移も 300 ms 以内に終わり、OS で「視差効果を減らす」を有効にすると最終状態をすぐに表示します。

## クイックスタート

必要なもの：Python 3.11 以上、Node.js 20 以上。

```bash
git clone https://github.com/mct122/ai-virtual-company.git
cd ai-virtual-company

# Python
pip install -r requirements.txt
cp .env.example .env            # 実際にエージェントを動かすなら ANTHROPIC_API_KEY を設定

# デモデータ（架空のクライアント「Maple Bakery」）
python scripts/seed_demo.py

# Web UI
cd ui
npm ci
npm run dev                     # http://localhost:3000
```

ターミナルで取締役会議を開く：

```bash
python main.py
# CEO > 今月は中小企業のクライアントを5社獲得したい。計画を出して。
```

その他のコマンド（`company/agents/company.py`。CLI の入口）：`status`, `dispatch`, `meeting`, `escalate`, `run <社員> "<タスク>"`, `pdca`。

UI・社員名簿・サンプルデータは API キーなしで動きます。キーが必要なのはエージェントの返信だけです。

### 日本語 / 英語の切り替え

サイドバーの上に **EN / 日本語** の切り替えがあります。初期表示は英語で、選んだ言語は `localStorage` に保存され、`<html lang>` も切り替わります。エージェントは日本語で動くので、デモデータには英語版（`*_en` の項目と `*.en.md` ファイル）を用意し、英語表示のときはそちらを出します。

| English | 日本語 |
|---|---|
| ![英語のプロジェクトチャンネル](docs/images/lang-en-channels-maple-bakery.png) | ![日本語のプロジェクトチャンネル](docs/images/lang-ja-channels-maple-bakery.png) |

テスト：`npm run test:i18n` は UI のファイルをすべて解析し、英語版のない日本語の表示があれば失敗します。`npm run test:e2e` は Google Chrome でデモの全ページを開き、英語表示に日本語が残っていないこと、日本語に切り替えて再読み込みしても選択が保たれることを確認します。どちらも CI で実行します。

### デモモード（Vercel）

`DEMO_MODE=true` にすると UI だけで動きます。API は `ui/demo-data/` の読み取り専用の架空データを返し、`/board-meeting` にあらかじめ書いたサンプルの取締役会議（と、実際にローカルモデルで動かした会議の記録 2 件。下記参照）を表示します。書き込みやエージェント実行は「デモモード」の案内つきで `403` を返します。Python・API キー・外部通信はいっさい不要です。

```bash
cd ui
DEMO_MODE=true npm run build && DEMO_MODE=true npm start
```

Vercel では、リポジトリを取り込み、**Root Directory を `ui`** にして、環境変数 `DEMO_MODE=true` を設定してデプロイします。サンプルデータや名簿を変えたら `python scripts/build_demo_data.py` でデモデータを作り直してください（古いままだとテストが落ちます）。

## 無料のローカルモデルで動かす

役員会議は [Ollama](https://ollama.com) 経由で、手元のオープンウェイトモデルでも動きます。API キーも費用も不要です。`agents/llm_provider.py` が各役員の呼び出しを Ollama の OpenAI 互換エンドポイント（`POST /v1/chat/completions`、人物設定を system メッセージに）へ Python 標準ライブラリだけで送ります。並列で進む会議のしくみはそのままです。既定は今まで通り Claude です。

```bash
# 1. Ollama をインストール（https://ollama.com/download）し、モデルを取得（約 4.7 GB）
ollama pull qwen2.5:7b-instruct

# 2. ローカルモデルで役員会議を実行
LLM_PROVIDER=ollama python main.py           # PowerShell: $env:LLM_PROVIDER="ollama"; python main.py

# 3. 同じモデルで「1回で直接答える」と「役員会議」を比べる
python scripts/eval_local.py --dry-run       # 決まった返答で流れだけ確認（サーバー不要）
python scripts/eval_local.py                 # 本番 -> eval/LOCAL_REPORT.md と eval/local/ の生データ JSON
```

| 環境変数 | 既定値 | 意味 |
|---|---|---|
| `LLM_PROVIDER` | `claude` | `ollama` にすると役員会議の呼び出しをローカルモデルへ送る |
| `OLLAMA_BASE_URL` | `http://localhost:11434/v1` | OpenAI 互換のサーバーなら何でも可 |
| `OLLAMA_MODEL` | `qwen2.5:7b-instruct` | モデル名（先に pull が必要） |
| `OLLAMA_TIMEOUT` | `600` | 1回あたりの秒数。CPU で 7B モデルは遅い |
| `OLLAMA_MAX_TOKENS` | `700` | 1回あたりの出力トークン上限 |

サーバーが起動していない・モデルがない場合は、その旨と `ollama pull` のコマンドをエラーで示します。評価は書面の採点基準（[docs/eval-rubric.md](docs/eval-rubric.md)：具体的な行動・担当・数字・リスク・指示との整合、各 0〜2 点）で、決まったルールによる判定と同じモデルによる採点の両方を行い、待ち時間とトークン数も記録します。この切り替えが効くのは役員会議（`python main.py`）だけです。各社員は Claude Agent SDK で動きますが、1 つの部門だけはテキストのみの仕事でローカルモデルに切り替えられます（下記）。

**無料のローカルモデルでの結果**（2026-12-14。`qwen2.5:7b-instruct` の 4bit 版をノート PC の CPU で実行：Intel i7-1280P・メモリ 32 GB・GPU なし・Ollama 0.40.22。同じ架空の指示 3 つを各 1 回、n = 3）。レポート全文：[eval/LOCAL_REPORT.md](eval/LOCAL_REPORT.md)、全エージェントの生の出力：[eval/local/2026-12-14T131922Z/](eval/local/2026-12-14T131922Z/)。

本番の実行（1 回あたりの出力上限 1,500 トークン）：

| 方式 | ルール採点（平均 /10） | モデル採点（平均 /10） | 1案あたりの時間（平均） | 呼び出し回数 | トークン（平均） |
|---|---:|---:|---:|---:|---:|
| 単発の回答 | 6.33 | 1.67 | 127 秒 | 1 | 861 |
| 役員会議 | 8.33 | 2.00 | 1,301 秒 | 6 | 13,071 |

この結果から言えること・言えないこと：
- ルール採点では、3 題中 2 題で役員会議が上（どちらも 9 対 6）、1 題は同点（7 対 7）でした。差は主に、対策付きのリスクと指示との整合から来ています。ルール採点は構成を見るもので、中身の良し悪しは測りません。
- 同じ小さなモデルに採点させると、どれも低く（10 点中 1〜2 点）、役員会議の方がわずかに高くなりました。自分のモデルを採点する 7B の判定はぶれが大きいので、どちらが良いかの結論にはなりません。人が目隠しで採点するためのセットを [eval/blind/plans.md](eval/blind/plans.md) に置きました（採点後に結果を追記します）。
- 役員会議は時間が約 10 倍、トークンが約 15 倍かかりました。
- 単発の回答は 1,500 トークンの上限に届いていません。役員会議の最終案は 3 つ中 1 つ（製品販売の題）が上限に届き、途中で切れています。
- Claude ではなく小さなローカルモデルでの結果です。n = 3 なので参考値です。

2 回実行している理由：最初の実行は 1 回あたりの上限が既定の 700 トークンで、単発の回答も COO の最終案もすべて上限で止まり、両方とも途中で切れていました。上の結果は、同じ指示・モデル・採点基準のまま上限を 1,500 にしてやり直したものです。採点基準は変えていません。最初の実行の結果（[レポート](eval/LOCAL_REPORT-cap700.md)、[生の出力](eval/local/2026-12-14T104955Z/)）：

| 方式（上限 700 トークン） | ルール /10 | モデル /10 | 1案あたりの時間 | トークン |
|---|---:|---:|---:|---:|
| 単発の回答 | 6.67 | 2.00 | 150 秒 | 778 |
| 役員会議 | 8.00 | 1.33 | 1,146 秒 | 10,773 |

**会議そのものを見る：** 本番の実行（上限 1,500 トークン）の SaaS の費用の指示を、デモの取締役会議リプレイに無編集の記録として入れました。[/board-meeting](https://ai-virtual-company-kappa.vercel.app/board-meeting) の **実録 · SaaS の費用を 20% 削る** のボタンです。COO の最終方針は最後まで書き終わっています（ルール採点 7/10。この指示では単発の回答と同点）。各エージェントの発言はモデルが書いたまま（英語の原文、Markdown の記号も含めて）表示します。実際の会議は 21 分 32 秒（モデル呼び出し 6 回、13,094 トークン）かかり、リプレイは 1 分に早送りしています。同じ指示の初回の記録も 2 つめのボタンとして残し、「初回・上限 700 トークン。途中で切れている回答があります」と書いています（17 分 18 秒、10,355 トークン）。どちらも `scripts/build_demo_data.py` が生の JSON（[本番](eval/local/2026-12-14T131922Z/p1-r0-board.json)、[初回](eval/local/2026-12-14T104955Z/p1-r0-board.json)）からデモデータに組み込みます。

### 社員の 1 部門をローカルモデルで動かす

社員エージェントはふだん Claude Agent SDK でツールを使って動きます。定型のテキストだけの仕事なら、1 つの部門を無料のローカルモデルに切り替えられます。`STAFF_LOCAL_DEPTS=finance`（または `経理`）を設定すると、経理のタスク（`cd company/agents && python -X utf8 company.py run Reese "..."` と、`dispatch` が拾うタスク）が役員会議と同じ OpenAI 互換アダプターに送られます。経理を選んだのは、定型の仕事（経費チェック、費用のまとめ）にファイルの書き込みもコマンドも要らないからです。この経路ではエージェントに**ツールを渡しません**。チャットの呼び出し 1 回で、いつもの社員用プロンプトに経理のルール（`company/finance/CLAUDE.md`）と「ファイルは読み書きできない」という注記を足します。使えるのは `agent_runner.py` の `LOCAL_TEXT_DEPTS` に載っている部門だけで、それ以外の値は拒否します。未設定ならこれまでどおり全員が Claude で動きます。

```bash
python scripts/run_local_staff.py --dry-run   # 決まった返答、サーバー不要
python scripts/run_local_staff.py             # 本番 1 回 -> eval/local-staff/<run-id>/run.json
```

いまのスクリプトは、下の「モデルは判断、計算はコード」で説明する経費チェックを実行します。1 回目の記録は、同じタスクを以前の文章で答える方式で実行したものです。

**変更前の本番 1 回目の結果**（2026-12-14、n = 1。**qwen2.5:7b-instruct、ローカル、Claude ではない**。Intel i7-1280P、RAM 32 GB、GPU なし、Ollama 0.40.22。出力の上限 1,500 トークン）。無編集の記録：[eval/local-staff/2026-12-14T140911Z/run.json](eval/local-staff/2026-12-14T140911Z/run.json)（タスク、送ったシステムプロンプトそのもの、出力、所要時間、トークン数、スクリプトが計算した正解）。

- **タスク**（架空）：経理アシスタントの Reese に、仮想会社の経費 12 件（1 件 ¥2,400〜¥22,000、合計 ¥129,300）と月の予算 4 つ（Software ¥30,000、Travel ¥40,000、Office supplies ¥15,000、Marketing ¥50,000）を渡し、分類して区分ごとに合計し、予算を超えた区分をすべて示すよう頼みました。
- **時間とトークン：** 呼び出し 1 回で 135.2 秒。入力 2,762 トークン（ほとんどが社員用プロンプトと経理のルール）、出力 340 トークン。費用はかかりません（ローカル）。
- **品質：肝心なところで間違えています。** 書き出した 10 件はすべて正しい区分に入り、Marketing の合計と超過（¥53,000、¥3,000 超過）も正しい値です。しかし 12 件のうち 2 件（HostBay のサーバー ¥9,500、タクシー ¥3,800）が抜けていて、Software の合計が ¥33,300 ではなく ¥23,800 になっています。予算を超えている 3 区分（正解：Software +¥3,300、Office supplies +¥1,100、Marketing +¥3,000）のうち、示したのは Marketing だけです。"Software: ¥23,800 (within budget)"、"Office Supplies: ¥16,100 (within budget)"（¥16,100 は予算 ¥15,000 を超えています）と書き、超えていない区分を "Travel: ¥23,100 (over budget by ¥1,100)"（予算は ¥40,000）として挙げました。返答全体が Markdown のコードブロックで囲まれてもいます。
- **ここから言えること：** しくみ（オプトインの切り替え、ツールなし、プロンプト、記録）は動きます。ただ、この 1 回では 7B モデルの計算と漏れのなさが、人か決まった計算での合計の確認なしに経費チェックを任せられる水準ではありませんでした。n = 1 なので 1 つの例であり、測った誤り率ではありません。

#### モデルは判断、計算はコード（ラウンド 10）

**設計の変更。** 経費チェックでは、モデルには判断だけをさせます。返すのは経費の id ごとに区分を 1 つ書いた JSON だけで（`agent_runner.run_expense_check`）、金額も予算もモデルには見せません。返答はスキーマで確かめ、JSON として読めないかスキーマに合わないときは、エラー文を添えて 1 回だけ出し直させます。2 回目も駄目なら失敗として記録し、経費はすべて「未分類」に入れます。計算と報告文は Python（`company/agents/finance_calc.py`）が作ります。区分ごとの合計、**予算超過＝使った額が予算より厳密に大きいとき**（ちょうど予算と同じは「予算どおり」で、超過ではありません）、超過額、そしてモデルが抜かした・2 回付けた・知らない区分を付けた経費の「未分類」一覧です。区分の合計と未分類の合計は、必ず入力の合計と一致します。モデルは短いコメントを足してもよく、罫線の下に分けて表示し、数字を含むときは捨てます。経理のそれ以外の文章のタスクは、これまでどおりの経路です。

**同じ架空の経費 12 件での変更前と変更後**（それぞれ n = 1。**qwen2.5:7b-instruct、ローカル、Claude ではない**。同じマシン、出力の上限 1,500 トークン。正解は `scripts/run_local_staff.py` の隠しラベル）。変更後の記録：[eval/local-staff/2026-12-14T144313Z/run.json](eval/local-staff/2026-12-14T144313Z/run.json)（無編集。モデルの返答そのもの、読み取った区分、コードが計算した報告、所要時間、トークン数、正解との比較）。変更前の数は、上の 1 回目の記録を人が読んで数えました。

| | 変更前：モデルが報告を全部書く | 変更後：モデルは分類、計算はコード |
|---|---:|---:|
| 結果から抜けた経費 | 12 件中 2 件 | 12 件中 0 件 |
| 予算超過の区分を「予算内」とした数 | 2（Software、Office supplies） | 0 |
| 超過していない区分を超過とした数 | 1（Travel） | 0 |
| 正解と比べた区分の正しさ | 10/12（抜けた 2 件は誤りとして数える） | 12/12 |
| モデルの時間 | 135.2 秒（呼び出し 1 回） | 98.8 秒（1 回、出し直しなし） |
| トークン（入力＋出力） | 2,762 + 340 | 2,791 + 155 |

変更後の報告には予算超過の 3 区分（Software +¥3,300、Office supplies +¥1,100、Marketing +¥3,000）がすべて出ます。合計がモデルの仕事ではなくなったためです。それぞれ 1 回なので、言えるのは「このタスクでは、この設計で計算の誤りと抜けがなくなった」ことまでです。モデルが区分を間違える頻度は測っていません。間違えた場合も、合計の違いか未分類の行として表に出て、経費が黙って消えることはありません。

この実行はデモには入れていません。デモの DM 一覧はすべてのページのサイドバーに使われているので、会話を足すと全画面の基準画像が変わるためです。記録は上の JSON にあります。

### 役員会議と単発の回答の使い分け

上の数字だけからの判断で、測って確かめた決まりではありません（3 題 × 1 回、小さなローカルモデル 1 つ、ルール採点とぶれの大きい 7B の採点）。[eval/blind/plans.md](eval/blind/plans.md) の案を人が目隠しで採点するまでは暫定です。

- **役員会議：** 複数の部門にまたがる判断（例：開発＋営業＋予算）で、リスクやトレードオフを出すことが大事で、すぐに答えが要らないとき。ルール採点は 8.33 対 6.33（モデル採点 2.00 対 1.67）で、差は主に対策付きのリスクと指示との整合から来ています。時間は約 10 倍、トークンは約 15 倍です。
- **単発の回答：** 1 つの部門で答えられる質問や、早く欲しいとき。SaaS の費用の指示では両者は同点（7 対 7）で、単発の回答の時間は約 10 分の 1 でした。

**進め方の提案（ルールベース）。** `agents/meeting_router.py` がこれを明示的なルールにして `{route, reasons}` を返します。指示が 2 つ以上の部門（英語と日本語のキーワード一覧：開発、マーケ・営業、経理・予算、法務、採用・人事、リサーチ）に触れていれば、または 1 つの部門に加えて 2 つ以上のシグナル（お金、リスク、顧客、ローンチ、200 文字以上の長い指示）があれば **役員会議**、それ以外は **単発の回答** です。モデルは呼びません。`python main.py` は会議の前に提案を表示し、デモの取締役会議ページはリプレイの上に表示します（例：サンプルの指示なら「おすすめ: 取締役会議 — 関わる部門: 開発、マーケ・営業。顧客（店）。」）。提案だけで、頼んだ会議はどちらでも実行されます。キーワード一覧としきい値は `ui/lib/route-rules.json` にあり、Python と UI の両方が使い、同じ例（`tests/fixtures/routing_cases.json`）で確かめています。評価の 3 題では、予約サイトのパッケージ → 役員会議、SaaS の費用 → 単発（経理だけが出てくる）、既存の 3 社への AI チャットボット → 役員会議 になりました。ルールはこの結果に合わせて調整していません。SaaS の題は役員会議と単発が同点だった題でもありますが、n = 3 ではルールが正しいことの裏付けにはなりません。

#### ルーターが間違えるところ

キーワードのルールは単語を見ているだけで、意味は見ていません。[`tests/fixtures/routing_cases.json`](tests/fixtures/routing_cases.json) の `limit-*` のケースは、人なら別の判断をする指示に対してルールが実際に返す結果を記録したものです。このファイルの他のケースと同じく期待値はルーターが実際に返す値で、正しく見えるようにルールを変えてはいません。

| 指示 | ルーターの結果 | 示される理由 | 何が間違いか |
|---|---|---|---|
| "Sign the new supplier contract today, it has an unlimited liability clause."（新しい仕入先との契約に今日署名して。無制限の賠償責任条項がある） | 単発 | mentions 1 function(s): legal | 無制限の賠償責任は法務とお金の大きなリスクですが、"liability"、"unlimited"、"today" はどのキーワード一覧にもないので、シグナルが 1 つも立ちません。部門 1 つでシグナルなしは単発のままです。 |
| "Thank the engineering and marketing teams for the party yesterday."（昨日のパーティーについて開発チームとマーケチームにお礼を伝えて） | 役員会議 | mentions 2 function(s): engineering, marketing | 2 つの部門は話のついでに出てくるだけで、お礼の連絡に会議は要りません。ルールは部門名を数えるだけで、判断を求められているかどうかは見ません。 |
| 「お客様の住所が外に漏れちゃったかもしれない。どうしよう」 | 単発 | no department or function named; client: お客 | 個人情報の漏えいの可能性です。一覧には「個人情報」はあっても「住所」「漏れ」はなく、くだけた言い方で部門名も出てこないので、顧客のシグナルしか立ちません。 |

これは単語が足りないのではなく、キーワードのルールそのものの限界です。同義語や言い換え（liability と "legal"、漏れ と「個人情報」）を扱えず、単語が依頼の中心なのか、ついでに出てきただけなのかも区別できません。日本語のキーワードは部分一致なので、別の語の中でも反応します（4 つ目のケース「システム手帳と営業カレンダーを買っておいて」は文房具の買い物ですが、「システム」が開発、「営業」がマーケ・営業と数えられて役員会議になります）。単語を足せばこれらは直っても、別のケースが壊れます。意味を読むには指示ごとにモデルを呼ぶ必要があり、それを避けるのがこのルールの目的です。だから結果は提案にとどめ、頼んだ会議はどちらでも実行されます。

## コスト

取締役会議1回あたり **約 $0.05〜0.20**（API トークン代）。社員のタスクには部署ごとの **サーキットブレーカー**（`agent_runner.py` の `DEPT_MAX_BUDGET`）があり、定型業務は $0.20、実装タスクは最大 $2.00 で自動停止します。

## ケーススタディ

**課題.** 一人でクライアントワークをすると、計画・調査・実装・QA・経理・法務まで必要になります。しかし1つのチャットAIでは文脈を忘れ、すぐ同意してしまい、書いたルールも守らせにくい。

**アプローチ.** 仕事を「小さな会社」としてモデル化しました。CEO の指示はまず取締役会議にかけて役員エージェント同士で議論させ、そのあと PM エージェントが 11部署・21名の社員エージェントに振り分けます。各部署は Markdown（`CLAUDE.md` のルール、`SKILL.md` の手順書）で定義し、部署ごとにツール・モデル・コスト上限を持たせています。

**主な判断とその理由.**
- **役員は並列、まとめ役は1人.** CTO・CMO・CFO が同じ議題に同時に答えるので、最初の意見に引っ張られません。COO は本当の意見の違いをまとめることになります。3つの呼び出しが実際に並列で動くことはテストで確認しています。
- **部署ルールはコードではなくファイル.** 同じ `CLAUDE.md` / `SKILL.md` をエージェントとターミナルの Claude Code の両方が使い、エンジニア以外でもルールを変えられます。
- **テストではモデルをモック.** Claude の呼び出しを差し替えるので、CI は数秒で終わり、お金もかかりません。テストするのはモデルの周りのロジック（振り分け、メンバー制御、品質ゲート、トレーサビリティ）です。
- **ホストするバックエンドの代わりにデモモード.** 公開デモは本物の UI を固定の架空データで動かすだけなので、安全に共有でき、運用コストもかかりません。
- **最初から Human in the loop.** 本番操作・クライアントへの送信・支出は止めて CEO にエスカレーションします。

**結果（このリポジトリで確認できる数字）.**
- 11部署・21名のエージェントに加え、役員4名と PM。
- 自動テスト 988 件（単体・結合・総合／E2E・見た目・アクセシビリティ・セキュリティ。[テスト報告書](docs/testing/TEST_REPORT.ja.md)）。CI（Ubuntu）は push のたびにこのうち 978 件を実行します。見た目の回帰テスト 10 件は Windows の画面を基準にしているため、Windows の手元でだけ実行し、CI ではスキップします。
- Python の行カバレッジ 98.9%（もとは 21%）、UI 98.9%。アクセシビリティの重大な指摘 0 件。Lighthouse 93〜100。
- 役員を並列にしたことで、取締役会議のクリティカルパスは逐次6回のモデル呼び出しから4回（議題 → 3人の意見を同時に → 方針 → WBS）に減りました。各呼び出しを 0.2秒のモックにすると、3人の意見は 0.6秒ではなく約 0.2秒で終わります（テストで確認）。
- 取締役会議のコストは1回あたり約 $0.05〜0.20（API トークン代）。元のプロジェクトのメモにある見積もりで、このリポジトリで測った値ではありません。
- CI は API キーなしで動きます。
- 実際のモデルでの品質（成功率・待ち時間・1回あたりのコスト・方針のぶれ）はまだ測っていません。測るための評価は用意してあります（[評価](#評価次のステップ)）。

## 設計判断とトレードオフ

| 判断 | 理由 | トレードオフ |
|---|---|---|
| 役員は**並列で**意見を出し、最後に1人がまとめる | 最初の意見に引っ張られず独立した意見が出る。速い | 1回の呼び出しよりトークンが多い |
| **ファイルをメッセージバスにする**（inbox の `.txt`、チャンネル JSON） | 中身を見て・再実行して・デバッグしやすい。追加サービス不要 | アトミック書き込み以上のロックはない。1台のみ |
| **部署ごとにツール・モデル・予算を分ける** | 最小権限。高いモデルは判断が重要な部署だけ | 設定の同期が必要 |
| **チャンネルのメンバーだけが返信できる** | エージェント同士の @メンションの無限ループを防ぐ | 自由な連携は減る |
| **Maker / Checker 分離**（QA が仕様と照合） | 確認せずに「推測」で進めるのを止める | タスクごとに1往復増える |
| 部署ごとの `CLAUDE.md` / `SKILL.md` | エージェントと Claude Code で同じルール。非エンジニアでも編集できる | ルールが増えるとプロンプトが長くなる |

## 品質：テストと CI

変更をマージする前に [Definition of Done（完了の定義）](DEFINITION_OF_DONE.md) をすべて満たす必要があります。

**リリース前のテストで 43 件の不具合を見つけて直しました。** API ルートのパストラバーサル、ディスパッチのクラッシュと委任ループ、スマホで使えなかったレイアウトなどです（[テスト報告書](docs/testing/TEST_REPORT.ja.md)、[テスト計画書](docs/testing/TEST_PLAN.ja.md)）。モデルは常に偽物に置き換えるので、**テストが有料 API を呼ぶことはありません。**

自動テスト 988 件、失敗 0 件。各テストは、実行するツールごとに1回だけ数えています。

| スイート | 対象 | ツール | 件数 |
|---|---|---|---|
| Python バックエンド | 単体：ルーティング、プロンプト、状態、スケジューラ、メモリ、RTM。結合：偽モデルでの役員会議（並列・エラー・タイムアウト・不正出力）、ディスパッチ全体、受信箱の形式、評価指標、役員会議か単発かの提案、偽のローカルモデルサーバーでの社員 1 部門、経費の計算（抜け・重複・知らない区分・予算ちょうど・出し直し） | pytest | 488 |
| UI 単体＋結合 | コンポーネント、フック、i18n、再生の状態遷移。デモ／ローカル両モードの全 API ルート（入力チェック・パストラバーサル） | Vitest + Testing Library | 362 |
| ブラウザでの総合テスト | Chrome での全ページ、画面遷移、日英切り替え、デモでの書き込み拒否、キーボード、スマホ／タブレット／PC、動きと動きを減らす設定（73）。見た目の回帰（10）。axe でのアクセシビリティ、日英（33）。セキュリティヘッダー・CSP・バンドルに秘密情報がないこと（8） | Playwright | 124 |
| 静的チェック | 翻訳漏れの UI 文言がない（6）。デモデータが架空で欠けがない（8） | node:test | 14 |

- **カバレッジ：** Python **98.9%**（CI の基準 95%）、UI は行 98.9%。
- **Lighthouse：** パフォーマンス 93〜100、アクセシビリティ／ベストプラクティス／SEO 100。`npm audit` と `pip-audit` は問題なし。
- GitHub Actions（`.github/workflows/ci.yml`、Ubuntu）が push と PR のたびに 988 件のうち 978 件を実行します。見た目の回帰テスト 10 件は基準画像が Windows の画面なので、Windows の手元でだけ実行し、CI ではスキップします。

```bash
python -X utf8 -m pytest -q --cov=agents --cov=company/agents --cov=scripts --cov-fail-under=95
cd ui && npm run lint && npm run test:coverage && npm run test:i18n
DEMO_MODE=true npm run build && npm run test:demo && npm run test:e2e && npm run test:a11y && npm run test:security
```

### 評価（次のステップ）

実際のモデルでの評価は、内容は決めてありますが、API キーに課金されるためまだ実行していません。`scripts/eval_board_meeting.py` は、決まった架空の指示 3 つを 3 回ずつ本物の役員会議で実行し、成功率・待ち時間・トークン・コスト（SDK から取得）・繰り返したときの方針のぶれを比べます。予算の上限付きで、結果は `eval/REPORT.md` に出ます。実行するまで、この README には実際のモデルでの品質の数値は載せません。費用なしの試行：`python scripts/eval_board_meeting.py --dry-run`。無料のローカルモデルで比べる `scripts/eval_local.py` は「[無料のローカルモデルで動かす](#無料のローカルモデルで動かす)」を参照。

## 今後やりたいこと

- **方針の一貫性の採点を良くする**：今の評価は単純な文字列の類似度。次は LLM か人が実際の決定（範囲・価格・担当）を比べる方式にし、プロンプトのバージョンごとに記録する。
- 取締役会議に社員ごとのタイムアウトを入れ、1人の遅れで止まらないようにする。
- ファイルバスを小さなキュー（SQLite など）に置き換え、複数ワーカーで安全に動かす。
- 残っている React Compiler の `set-state-in-effect` 警告 8 件（保存データの読み込みや、定期取得の初回）を解消する。少し動きを変える必要がある。
- 英語の部署ルールを追加する（UI はすでに日英対応）。
- エージェント呼び出しごとのトークン・コスト・レイテンシを記録してダッシュボード化する。

## ディレクトリ構成

```
agents/            取締役会議（COO / CTO / CMO / CFO のペルソナと並列議論）とモデルの切り替え（llm_provider.py：Claude かローカルの Ollama）
company/agents/    社員名簿・PM振り分け（routing.py・dispatch.py）・Agent SDK ランナー・朝会・スケジューラー。company.py は CLI
company/CLAUDE.md  エージェント向けの全社ルール（日本語の原文は ja/company/CLAUDE.md）
company/<部署>/    各部署の CLAUDE.md（ルール）と SKILL.md（手順書）。英語
ja/                日本語の原文のルールとドキュメント（COMPANY_LANG=ja でエージェントも日本語に）
ui/                Next.js チャットUI（チャンネル・DM・プロジェクト・名簿・エスカレーション）
projects/          案件テンプレートと架空のサンプル案件
sample_data/       scripts/seed_demo.py がコピーする架空のデモデータ
ui/demo-data/      デモモードで返す読み取り専用データ（scripts/build_demo_data.py で生成）
scripts/           シード・デモデータ生成・取締役会議の評価（eval_board_meeting.py：Claude API、eval_local.py：ローカルモデル）と run_local_staff.py（経理のタスク 1 件をローカルモデルで）
tests/             pytest（API はモック）
CLAUDE.md          このリポジトリのコードを扱うエージェント向けの指示
DEFINITION_OF_DONE.md  マージ前に満たすべき条件
```

このリポジトリに出てくる社員・クライアントはすべて架空です。

## ライセンス

MIT — [LICENSE](LICENSE) を参照。
