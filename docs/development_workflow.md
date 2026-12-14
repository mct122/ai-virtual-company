# Development Workflow — AI Virtual Company

**Created**: 2026-03-15
**Audience**: all AI staff and the CEO

---

## Branch strategy

```
main      ← production (deployed, stable)
  ↑ merge (after staging check)
develop   ← development integration branch
  ↑ merge (after review approval)
feature/issue-XX-short-description  ← one branch per issue
```

---

## Workflow (14 steps)

### Before implementation
1. **Move the issue to In Progress** (GitHub Projects)
2. **Create a feature branch**
   ```bash
   git checkout develop
   git pull origin develop
   git checkout -b feature/issue-XX-short-description
   ```

### During implementation
3. **Create design.md + todos.md** (`docs/issues/issue-XX/`)
4. **Submit design.md to the CEO and get approval** (required if production operations are involved)
5. **Implement** (one task at a time, following the todos.md checklist)
6. **Commit at a sensible granularity** (Conventional Commits)
   ```bash
   git commit -m "feat: implement XXX"
   git commit -m "fix: fix YYY bug"
   ```
7. **Push the branch**
   ```bash
   git push origin feature/issue-XX-short-description
   ```

### Review
8. **Open a PR** (base: develop)
   - Title: issue number and title
   - Body: changes + `fixes #XX`
   - Link design.md / todos.md
9. **Request review** (CEO, or via Morgan)
10. **Address review comments** (add commits to the same branch)
11. **Get approval**

### Verify and merge
12. **Verify locally**
13. **Merge the PR into develop** (Squash and merge recommended)
14. **Delete the feature branch**

---

## Commit message rules (Conventional Commits)

| Prefix | Use |
|---|---|
| `feat:` | New feature / implementation |
| `fix:` | Bug fix |
| `docs:` | Documentation change |
| `refactor:` | Refactoring (no behavior change) |
| `test:` | Add / fix tests |
| `chore:` | Build / config change |
| `style:` | Code style (whitespace, formatting, etc.) |

**Examples:**
```bash
git commit -m "feat: update the sidebar in real time via SSE"
git commit -m "fix: sort the DM list newest first"
git commit -m "docs: add the Git workflow to CLAUDE.md"
git commit -m "chore: add node_modules to .gitignore"
```

---

## PR template

```markdown
## Summary
Implements issue #XX.

## Design documents
- [design.md](../docs/issues/issue-XX/design.md)
- [todos.md](../docs/issues/issue-XX/todos.md)
- [AI-human discussion log](../docs/issues/issue-XX/conversations/ai-human.md)

## Changes
- ✅ Implemented XXX
- ✅ Added YYY

## Verification
- [ ] Verified locally
- [ ] No lint errors

---
fixes #XX
```

---

## Don'ts

| Don't | Why |
|------|------|
| Push directly to develop | Unreviewed changes cannot be quality-assured |
| Omit `fixes #XX` | Loses traceability between issue and PR |
| Merge without approval | Defeats the purpose of review |
| Implement without design.md | More rework; the AI implements the wrong thing |
| Take AI answers at face value | AI makes mistakes. Stay deliberately skeptical |

---

## Related documents

- `docs/templates/design.md` — design document template
- `docs/templates/todos.md` — TODO list template
- `docs/templates/conversations/ai-human.md` — AI-human discussion log template
- `company/CLAUDE.md` — company-wide rules
- `CLAUDE.md` — instructions for working on this repository's code
