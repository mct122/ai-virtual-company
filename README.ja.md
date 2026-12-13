# AI Virtual Company

**Claude で動く「AI仮想会社」。CEO の一言を AI 役員が議論して1つの方針にまとめ、11部署・21名の AI 社員に振り分けて実行するマルチエージェントシステムです。**

[English README](README.md)

![プロジェクトチャンネル：CEOの質問をPMエージェントが整理して担当に振る](docs/images/channel.png)

---

## 解決したい課題

一人でクライアントワークをするには、計画・調査・実装・テスト・お金・契約まで、本来はチームが必要です。人を雇うのは現実的ではなく、1つのチャットAIでは文脈を忘れ、すぐ同意してしまい、反対意見も出ません。

このプロジェクトは、**行動する前に AI 同士で議論し**、部署ごとのルールに従い、リスクのある作業の前には必ず人間に確認する「小さな AI の会社」を一人の人間に提供します。

## しくみ

1. **CEO（人間）が指示を1つ出す** — CLI（`python main.py`）または Slack 風の Web UI から。
2. **取締役会議**：COO エージェントが議題を設定し、**CTO・CMO・CFO が並列で意見を出し**（`anyio` タスクグループ）、COO が1つの方針にまとめます。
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

    UI -->|メッセージ + @メンション| INBOX[(inbox/ タスクファイル)]
    INBOX --> PM[PMエージェント: 振り分け・分解<br/>company/agents/company.py]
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

| プロジェクトチャンネル | 社員名簿 |
|---|---|
| ![Channel](docs/images/channel.png) | ![Roster](docs/images/roster.png) |

`sample_data/` の架空のクライアントを使い、API キーなしで撮影しています。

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

その他のコマンド（`company/agents/company.py`）：`status`, `dispatch`, `meeting`, `escalate`, `run <社員> "<タスク>"`, `pdca`。

UI・社員名簿・サンプルデータは API キーなしで動きます。キーが必要なのはエージェントの返信だけです。

## コスト

取締役会議1回あたり **約 $0.05〜0.20**（API トークン代）。社員のタスクには部署ごとの **サーキットブレーカー**（`agent_runner.py` の `DEPT_MAX_BUDGET`）があり、定型業務は $0.20、実装タスクは最大 $2.00 で自動停止します。

## 設計判断とトレードオフ

| 判断 | 理由 | トレードオフ |
|---|---|---|
| 役員は**並列で**意見を出し、最後に1人がまとめる | 最初の意見に引っ張られず独立した意見が出る。速い | 1回の呼び出しよりトークンが多い |
| **ファイルをメッセージバスにする**（inbox の `.txt`、チャンネル JSON） | 中身を見て・再実行して・デバッグしやすい。追加サービス不要 | アトミック書き込み以上のロックはない。1台のみ |
| **部署ごとにツール・モデル・予算を分ける** | 最小権限。高いモデルは判断が重要な部署だけ | 設定の同期が必要 |
| **チャンネルのメンバーだけが返信できる** | エージェント同士の @メンションの無限ループを防ぐ | 自由な連携は減る |
| **Maker / Checker 分離**（QA が仕様と照合） | 確認せずに「推測」で進めるのを止める | タスクごとに1往復増える |
| 部署ごとの `CLAUDE.md` / `SKILL.md` | エージェントと Claude Code で同じルール。非エンジニアでも編集できる | ルールが増えるとプロンプトが長くなる |

## テストと CI

- **Python テスト 191 件**（`pytest`）：振り分け、@メンション処理、チャンネルメンバー制御、ディスパッチ、インボックスのファイル形式、UI の API ロジックを検証。Anthropic クライアントはモックしており、**テストで有料 API は呼びません**。
- GitHub Actions（`.github/workflows/ci.yml`）で push / PR ごとに Python テストと UI の lint・build を実行。

```bash
python -X utf8 -m pytest -q
cd ui && npm run lint && npm run build
```

## 今後やりたいこと

- **方針の一貫性を評価する**：同じ CEO 指示を N 回実行し、最終方針（主な決定・予算・担当）の近さをスコア化して、プロンプトのバージョンごとに記録。プロンプト変更を目視ではなく数値で比較できるようにする。
- ファイルバスを小さなキュー（SQLite など）に置き換え、複数ワーカーで安全に動かす。
- サイドバーをリファクタリングして、残っている React Compiler の lint 警告（現在は warn 設定）を解消する。
- 英語 UI と英語の部署ルールを追加する。
- エージェント呼び出しごとのトークン・コスト・レイテンシを記録してダッシュボード化する。

## ディレクトリ構成

```
agents/            取締役会議（COO / CTO / CMO / CFO のペルソナと並列議論）
company/agents/    社員名簿・PM振り分け・Agent SDK ランナー・朝会・スケジューラー
company/<部署>/    各部署の CLAUDE.md（ルール）と SKILL.md（手順書）
ui/                Next.js チャットUI（チャンネル・DM・プロジェクト・名簿・エスカレーション）
projects/          案件テンプレートと架空のサンプル案件
sample_data/       scripts/seed_demo.py がコピーする架空のデモデータ
tests/             pytest（API はモック）
```

このリポジトリに出てくる社員・クライアントはすべて架空です。

## ライセンス

MIT — [LICENSE](LICENSE) を参照。
