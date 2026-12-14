# ja/ — 日本語版の社内ルール（オリジナル）

このフォルダには、英語化する前の **日本語のオリジナル文書** をそのまま保存しています。
リポジトリ本体（`CLAUDE.md`、`company/**`、`docs/`、`projects/_template/` など）は英語がデフォルトになりました。
日本語で運用したい場合は、ここにあるファイルを使ってください。

## 構成

ファイルはリポジトリ本体と同じパスに置いています（例: `company/qa/CLAUDE.md` → `ja/company/qa/CLAUDE.md`）。

| 日本語版 | 英語版（本体） |
|---|---|
| `ja/CLAUDE.md` | `CLAUDE.md`（会社全体ルール） |
| `ja/company/ESCALATION_FLOW.md` | `company/ESCALATION_FLOW.md` |
| `ja/company/<部署>/CLAUDE.md` / `SKILL.md` / `README.md` | `company/<部署>/...`（各部署のルール・スキル） |
| `ja/docs/development_workflow.md` | `docs/development_workflow.md` |
| `ja/docs/templates/**` | `docs/templates/**`（設計書・TODO・会話ログのテンプレート） |
| `ja/projects/README.md`, `ja/projects/_template/**` | `projects/README.md`, `projects/_template/**` |

部署フォルダ（`company/<部署>/`）の中にはコピーを置いていません。
エージェントはそのフォルダを作業ディレクトリにして動き、Claude Code は作業ツリー上の `CLAUDE.md` を読み込むため、
同じフォルダに日英2つのルールがあると両方が読み込まれてしまうからです。

## 使い方

### 1. エージェントの口調・ペルソナを日本語にする

環境変数 `COMPANY_LANG=ja` を設定すると、Python 側のペルソナ（システムプロンプト）が日本語に切り替わります。

```bash
# macOS / Linux
export COMPANY_LANG=ja
# Windows PowerShell
$env:COMPANY_LANG = "ja"
```

### 2. ルール文書も日本語にする

`COMPANY_LANG` はペルソナだけを切り替えます。`CLAUDE.md` などのルール文書は自動では切り替わりません。
日本語のルールで動かしたい場合は、`ja/` の中身を本体に上書きコピーしてください。

```bash
# リポジトリのルートで実行（英語版は上書きされます。git で戻せます）
cp ja/CLAUDE.md CLAUDE.md
cp -r ja/company/. company/
cp -r ja/docs/. docs/
cp -r ja/projects/. projects/
```

PowerShell の場合:

```powershell
Copy-Item ja\CLAUDE.md . -Force
Copy-Item ja\company\* company\ -Recurse -Force
Copy-Item ja\docs\* docs\ -Recurse -Force
Copy-Item ja\projects\* projects\ -Recurse -Force
```

（`ja/README.md` はこの説明書なので、コピーしないでください。）

英語版に戻すときは `git checkout -- CLAUDE.md company docs projects` を実行します。

## 注意

- 部署キー（`開発`、`インフラ`、`PM`、`QA`、`経理`、`法務`、`秘書`、`マーケ`、`リサーチ`、`データ分析`、`個人サポート`）は
  コードが識別子として使っているため、英語版の文書でも日本語のまま残しています。
- エスカレーションファイルの `起票:`、`【件名】`、`【From】`、`【発生日時】` や、タスク行の
  `[担当:X] 内容 | 優先度:高/中/低` などの書式も、コードが読み取るため英語版でも変えていません。
- ルールを変更するときは、英語版と日本語版の両方を更新してください。
