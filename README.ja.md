# AI Virtual Company

**Claude で動く「AI仮想会社」。CEO の一言を AI 役員が議論して1つの方針にまとめ、11部署・21名の AI 社員に振り分けて実行するマルチエージェントシステムです。**

[English README](README.md)

**ライブデモ：** https://ai-virtual-company-kappa.vercel.app（デモモード：架空データ・読み取り専用・AI 呼び出しなし）

![プロジェクトチャンネル：CEOの質問をPMエージェントが整理して担当に振る](docs/images/channel.png)

[![CI](https://github.com/mct122/ai-virtual-company/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/ai-virtual-company/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-896%20passing-brightgreen)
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
5. **部署ルールをコード化**：`company/` 以下の各部署に `CLAUDE.md`（ルール）と `SKILL.md`（手順書）があり、エージェントでもターミナルの Claude Code でも同じルールが適用されます。
6. **Human in the loop**：本番操作・クライアントへの送信・支出は CEO 承認が必須。エスカレーションは PM → チーフ・オブ・スタッフ → CEO の順。

```mermaid
flowchart TD
    CEO([CEO - 人間]) -->|指示| UI[Next.js チャットUI<br/>チャンネル / DM / プロジェクト]
    CEO -->|python main.py| BOARD

    subgraph BOARD[取締役会議 - agents/]
        COO1[COO: 議題設定] --> CTO[CTO]
        COO1 --> CMO[CMO]
        COO1 --> CFO[CFO]
        CTO --> COO2[COO: 方針を1つに]
        CMO --> COO2
        CFO --> COO2
    end

    BOARD -.->|LLM_PROVIDER=claude 既定| SDK[Claude Agent SDK]
    BOARD -.->|LLM_PROVIDER=ollama| OLL[手元の Ollama<br/>無料のローカルモデル・OpenAI 互換 API]

    UI -->|メッセージ + @メンション| INBOX[(inbox/ タスクファイル)]
    INBOX --> PM[PMエージェント: 振り分け・分解<br/>company/agents/dispatch.py]
    PM --> RUN[agent_runner.py<br/>Claude Agent SDK]

    subgraph DEPTS[各部署 - company/*/CLAUDE.md + SKILL.md]
        DEV[開発]
        RES[リサーチ]
        QA[QA]
        FIN[経理]
        LEG[法務]
        MORE[ほか6部署]
    end

    RUN --> DEPTS
    DEPTS -->|返信| CH[(channels/ JSON)]
    CH -->|SSE| UI
    DEPTS -->|承認が必要| ESC[escalations/] --> CEO
```

## スクリーンショット

| ここから始める（Start here） | 取締役会議の再生（CTO・CMO・CFO が同時に書いている） |
|---|---|
| ![Start here](docs/images/start.png) | ![取締役会議の再生](docs/images/board-replay.png) |

| プロジェクトチャンネル | 取締役会議（サンプル） | 社員名簿 |
|---|---|---|
| ![Channel](docs/images/channel.png) | ![Board meeting](docs/images/board-meeting.png) | ![Roster](docs/images/roster.png) |

**デモモード**（架空データ、API キーなし、Python なし）で撮影しています。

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

`DEMO_MODE=true` にすると UI だけで動きます。API は `ui/demo-data/` の読み取り専用の架空データを返し、`/board-meeting` にあらかじめ書いたサンプルの取締役会議を表示します。書き込みやエージェント実行は「デモモード」の案内つきで `403` を返します。Python・API キー・外部通信はいっさい不要です。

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

サーバーが起動していない・モデルがない場合は、その旨と `ollama pull` のコマンドをエラーで示します。評価は書面の採点基準（[docs/eval-rubric.md](docs/eval-rubric.md)：具体的な行動・担当・数字・リスク・指示との整合、各 0〜2 点）で、決まったルールによる判定と同じモデルによる採点の両方を行い、待ち時間とトークン数も記録します。この切り替えが効くのは役員会議（`python main.py`）だけで、各社員は引き続き Claude Agent SDK で動きます。

**実際に1回動かした結果**（2026-12-14。`qwen2.5:7b-instruct` の 4bit 版をノート PC の CPU で実行：Intel i7-1280P・メモリ 32 GB・GPU なし・Ollama 0.40.22。架空の指示 3 つを各 1 回、n = 3）。レポート全文：[eval/LOCAL_REPORT.md](eval/LOCAL_REPORT.md)、全エージェントの生の出力：[eval/local/2026-12-14T104955Z/](eval/local/2026-12-14T104955Z/)。

| 方式 | ルール採点（平均 /10） | モデル採点（平均 /10） | 1案あたりの時間（平均） | 呼び出し回数 | トークン（平均） |
|---|---:|---:|---:|---:|---:|
| 単発の回答 | 6.67 | 2.00 | 150 秒 | 1 | 778 |
| 役員会議 | 8.00 | 1.33 | 1,146 秒 | 6 | 10,773 |

この結果から言えること・言えないこと：
- ルール採点では、3 題すべてで役員会議の方が高くなりました（+1〜+2 点）。主な差は、対策付きのリスクと数字が入っていることです。ルール採点は構成を見るもので、中身の良し悪しは測りません。
- 同じ小さなモデルに採点させると、どちらも低く（10 点中 1〜3 点）、単発の方がわずかに高くなりました。7B モデルの採点はぶれが大きいので、どちらの案が良いかの結論にはなりません。
- 役員会議は時間が約 7.6 倍、トークンが約 14 倍かかりました。
- 単発の回答はすべて出力上限の 700 トークン（`OLLAMA_MAX_TOKENS`）で止まっており、途中で切れている可能性があります。
- Claude ではなく小さなローカルモデルでの結果です。n = 3 なので参考値です。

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
- 自動テスト 896 件（単体・結合・総合／E2E・見た目・アクセシビリティ・セキュリティ。[テスト報告書](docs/testing/TEST_REPORT.ja.md)）。CI（Ubuntu）は push のたびにこのうち 886 件を実行します。見た目の回帰テスト 10 件は Windows の画面を基準にしているため、Windows の手元でだけ実行し、CI ではスキップします。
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

**リリース前のテストで 43 件の不具合を見つけて直しました。** API ルートのパストラバーサル、ディスパッチのクラッシュと委任ループ、スマホで使えなかったレイアウトなどです（[テスト報告書](docs/testing/TEST_REPORT.ja.md)、[テスト計画書](docs/testing/TEST_PLAN.ja.md)）。モデルは常に偽物に置き換えるので、**テストが有料 API を呼ぶことはありません。**

自動テスト 896 件、失敗 0 件。各テストは、実行するツールごとに1回だけ数えています。

| スイート | 対象 | ツール | 件数 |
|---|---|---|---|
| Python バックエンド | 単体：ルーティング、プロンプト、状態、スケジューラ、メモリ、RTM。結合：偽モデルでの役員会議（並列・エラー・タイムアウト・不正出力）、ディスパッチ全体、受信箱の形式、評価指標 | pytest | 438 |
| UI 単体＋結合 | コンポーネント、フック、i18n、再生の状態遷移。デモ／ローカル両モードの全 API ルート（入力チェック・パストラバーサル） | Vitest + Testing Library | 331 |
| ブラウザでの総合テスト | Chrome での全ページ、画面遷移、日英切り替え、デモでの書き込み拒否、キーボード、スマホ／タブレット／PC（64）。見た目の回帰（10）。axe でのアクセシビリティ、日英（31）。セキュリティヘッダー・CSP・バンドルに秘密情報がないこと（8） | Playwright | 113 |
| 静的チェック | 翻訳漏れの UI 文言がない（6）。デモデータが架空で欠けがない（8） | node:test | 14 |

- **カバレッジ：** Python **98.9%**（CI の基準 95%）、UI は行 98.9%。
- **Lighthouse：** パフォーマンス 93〜100、アクセシビリティ／ベストプラクティス／SEO 100。`npm audit` と `pip-audit` は問題なし。
- GitHub Actions（`.github/workflows/ci.yml`、Ubuntu）が push と PR のたびに 896 件のうち 886 件を実行します。見た目の回帰テスト 10 件は基準画像が Windows の画面なので、Windows の手元でだけ実行し、CI ではスキップします。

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
company/<部署>/    各部署の CLAUDE.md（ルール）と SKILL.md（手順書）。英語
ja/                日本語の原文のルールとドキュメント（COMPANY_LANG=ja でエージェントも日本語に）
ui/                Next.js チャットUI（チャンネル・DM・プロジェクト・名簿・エスカレーション）
projects/          案件テンプレートと架空のサンプル案件
sample_data/       scripts/seed_demo.py がコピーする架空のデモデータ
ui/demo-data/      デモモードで返す読み取り専用データ（scripts/build_demo_data.py で生成）
scripts/           シード・デモデータ生成・取締役会議の評価（eval_board_meeting.py：Claude API、eval_local.py：ローカルモデル）
tests/             pytest（API はモック）
```

このリポジトリに出てくる社員・クライアントはすべて架空です。

## ライセンス

MIT — [LICENSE](LICENSE) を参照。
