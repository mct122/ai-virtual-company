# 開発フロー — AI Virtual Company

**作成日**: 2026-03-15
**対象者**: 全AI社員・CEO

---

## ブランチ戦略

```
main      ← 本番（デプロイ済み・安定版）
  ↑ merge（STG確認後）
develop   ← 開発統合ブランチ
  ↑ merge（レビュー承認後）
feature/issue-XX-short-description  ← 各Issue実装ブランチ
```

---

## 開発フロー（14ステップ）

### 実装前
1. **IssueをIn Progressに移動**（GitHub Projects）
2. **featureブランチを切る**
   ```bash
   git checkout develop
   git pull origin develop
   git checkout -b feature/issue-XX-short-description
   ```

### 実装中
3. **design.md + todos.md を作成**（`docs/issues/issue-XX/`）
4. **CEOにdesign.mdを提出・承認取得**（本番操作がある場合は必須）
5. **実装**（todos.mdのチェックリストに従って1タスクずつ）
6. **適切な粒度でコミット**（Conventional Commits形式）
   ```bash
   git commit -m "feat: XXXを実装"
   git commit -m "fix: YYYのバグ修正"
   ```
7. **ブランチをpush**
   ```bash
   git push origin feature/issue-XX-short-description
   ```

### レビュー
8. **PRを作成**（base: develop）
   - タイトル: Issue番号とタイトル
   - 本文: 変更内容 + `fixes #XX`
   - design.md / todos.mdへのリンクを貼る
9. **レビュー依頼**（CEO or Morgan経由）
10. **レビュー対応**（指摘があれば同ブランチにコミット追加）
11. **承認を得る**

### 動作確認・マージ
12. **ローカルで動作確認**
13. **PRをdevelopにマージ**（Squash and merge 推奨）
14. **featureブランチを削除**

---

## コミットメッセージ規則（Conventional Commits）

| プレフィックス | 用途 |
|---|---|
| `feat:` | 新機能・新実装 |
| `fix:` | バグ修正 |
| `docs:` | ドキュメント変更 |
| `refactor:` | リファクタリング（機能変更なし） |
| `test:` | テスト追加・修正 |
| `chore:` | ビルド・設定変更 |
| `style:` | コードスタイル（空白・整形等） |

**例:**
```bash
git commit -m "feat: SSE対応でサイドバーをリアルタイム更新"
git commit -m "fix: DM一覧のソート順を最新順に修正"
git commit -m "docs: CLAUDE.mdにGitワークフロー追記"
git commit -m "chore: .gitignoreにnode_modules追加"
```

---

## PRテンプレート

```markdown
## 概要
Issue #XX の実装です。

## 設計ドキュメント
- [design.md](../docs/issues/issue-XX/design.md)
- [todos.md](../docs/issues/issue-XX/todos.md)
- [AI-Human議論ログ](../docs/issues/issue-XX/conversations/ai-human.md)

## 変更内容
- ✅ XXXを実装
- ✅ YYYを追加

## 動作確認
- [ ] ローカルで動作確認済み
- [ ] Lintエラーなし

---
fixes #XX
```

---

## 禁止事項

| 禁止 | 理由 |
|------|------|
| developに直接push | レビューなしの変更は品質担保不可 |
| `fixes #XX` 記載なし | IssueとPRのトレーサビリティが失われる |
| 承認なしでmerge | レビューの意味がなくなる |
| design.md なしで実装 | 手戻りが増える・AIが誤実装する |
| AIの回答を鵜呑みにする | AIは間違える。あえて疑う姿勢を持つ |

---

## 関連ドキュメント

- `docs/templates/design.md` — 設計書テンプレート
- `docs/templates/todos.md` — TODOリストテンプレート
- `docs/templates/conversations/ai-human.md` — AI-Human議論ログテンプレート
- `company/CLAUDE.md` — 会社全体ルール
- `CLAUDE.md` — このリポジトリのコードを扱うときの指示
