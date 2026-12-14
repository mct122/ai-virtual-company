# AI Virtual Company — エスカレーション & タスク経路

## タスクの流れ

```
CEO が指示 or inbox に .txt を投下
    ↓
PM（Morgan）がタスク内容を読んで適切な社員に振り分け
    ↓
各部署の担当者が Agent SDK を使ってリアルに実行
    ↓
完了 → logs/tasks/ と projects/{project}/knowledge/ に記録
    ↓
翌朝の定例会議（standup.py）でCEOへ報告
```

## 部署とタスク種別

| 種別 | 担当部署 | 担当者 |
|------|----------|--------|
| 営業・マーケ・提案資料 | マーケ | Sam、Jordan |
| 競合調査・情報収集 | リサーチ | Riley、Quinn |
| プロジェクト管理・タスク振り分け | PM | Morgan、Taylor |
| データ分析・KPI・レポート | データ分析 | Casey、Avery |
| 実装・開発・技術対応 | 開発 | Alex、Drew |
| スケジュール管理・CEO補佐 | 秘書 | Robin、Jamie |
| 収支・経費・コスト管理 | 経理 | Parker、Reese |
| 契約・法務・リーガルリスク | 法務 | Logan、Emery |
| CEO個人タスク・手続き・日常雑務 | 個人サポート | Sky、Rowan |
| テスト・品質管理・バグ | QA | Blake、Finley |

## エスカレーション経路

```
問題発生
    ↓
担当者が自己解決を試みる（1次対応）
    ↓ 解決できない場合
PM（Morgan）に報告 → PM が判断・調整（2次対応）
    ↓ PMでも解決不可の場合
秘書（Robin）に引き継ぎ → CEO判断を仰ぐ（3次対応）
    ↓
CEO が最終意思決定
```

## インボックスのルール

- `company/agents/inbox/` または `projects/_inbox/` に `.txt` を置く
- PM（Morgan）がLLMで読んで最適な担当者を選ぶ
- Agent SDK で実際のツールを使って実行
- 処理済みは `processed/` フォルダに移動
- 結果は `logs/tasks/` + `projects/{project}/knowledge/` に保存

## 新部署・新社員の生成基準

- 既存部署でカバーできないタスクが3件以上続く場合
- 専門性が高すぎて既存社員のスキルセットと合わない場合
- CEOから明示的に「新部署を作れ」と指示があった場合

→ `roster.py` に追加後、`DEPT_TOOLS` の権限も設定

## 自律稼働スケジュール

| タイミング | 処理内容 |
|------------|----------|
| 起動時即時 | インボックスチェック & dispatch |
| 15分ごと | インボックスチェック & dispatch |
| 毎日 09:00 | 定例会議（standup.py）+ CEOへ日報 |
| ファイル検出時 | watchdog → 即座に dispatch |
