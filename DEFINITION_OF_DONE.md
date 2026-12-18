# Definition of Done

A change is merged into `main` only when everything below is true. The automated items are the jobs in [`.github/workflows/ci.yml`](.github/workflows/ci.yml); the rest are checked by hand in the pull request.

## 1. CI is green (`.github/workflows/ci.yml`, Ubuntu, on every push and pull request)

**Python job**
- [ ] `pytest` passes with line coverage of at least **95%** over `agents`, `company/agents` and `scripts` (`--cov-fail-under=95`).
- [ ] `ruff check .` is clean (pyflakes and pyupgrade rules, `pyproject.toml`).
- [ ] `pip-audit -r requirements.txt` reports no known vulnerabilities.

**UI job** (`ui/`)
- [ ] `npm run lint` (ESLint) passes.
- [ ] `npx tsc --noEmit -p .` passes (no type errors).
- [ ] `npm run test:coverage` (Vitest unit + API integration) passes and meets the coverage thresholds in `ui/vitest.config.mts`.
- [ ] `npm run test:i18n` passes: every Japanese UI string is wrapped in `tr("日本語", "English")` with a non-empty English text.
- [ ] `npm run build` passes, and so does the demo build (`DEMO_MODE=true npm run build`).
- [ ] `npm run test:demo` passes (demo API smoke tests, writes refused with `403`).
- [ ] `npm run test:e2e` passes (system tests in Google Chrome, incl. EN/JA switch and phone/tablet/desktop).
- [ ] `npm run test:a11y` passes (axe-core, EN + JA, 0 serious or critical issues).
- [ ] `npm run test:security` passes (security headers, CSP, no secrets or private data in the bundle, `npm audit`).

## 2. Checked locally

- [ ] **Visual regression** (`npm run test:visual`) passes on Windows. The baselines in `ui/tests/e2e/__screenshots__/` are Windows renders, so CI skips these tests. If a screen changed on purpose, update the baselines with `UPDATE_SNAPSHOTS=1 npm run test:visual` and review the new images.
- [ ] **Demo data** is rebuilt with `python scripts/build_demo_data.py` after any change to `sample_data/`, `projects/maple-bakery/` or the roster (`tests/test_demo_data.py` fails if it is stale).
- [ ] **New UI text** has both languages; **new backend persona text** has a Japanese version in `roster_ja.py` / `personas_ja.py` where the English one changed.
- [ ] **No paid API calls in tests.** New tests use the fakes in `tests/fakes.py` and the `ws` fixture in `tests/conftest.py`; UI tests run against demo or local data.

## 3. Documentation

- [ ] If the number of tests changed, the counts are updated in `docs/testing/TEST_REPORT.md` and `docs/testing/TEST_REPORT.ja.md`, and in the test numbers in `README.md` and `README.ja.md` (badge and tables).
- [ ] New or changed test cases are listed in `docs/testing/cases/`.
- [ ] Behaviour changes are reflected in both `README.md` and `README.ja.md`, and in the rule files (`company/CLAUDE.md`, `company/<dept>/CLAUDE.md`, with the Japanese originals under `ja/`) when a rule changed.
- [ ] Every number in the docs comes from a run in this repository. Nothing that has not been measured is reported as a result.

## 4. Privacy and secrets

- [ ] **No personal information:** no real names, e-mail addresses, phone numbers, financial data or client data in code, docs, demo data, screenshots or commit messages. All staff, clients and sample data are fictional (e.g. the sample client "Maple Bakery").
- [ ] **No keys committed:** no API keys, tokens or `.env` / `API-Key.txt` files. Keys are read from the environment or `.env` (git-ignored); `.env.example` holds placeholders only. `tests/test_demo_data.py` and `npm run test:security` check the demo data and the client bundle for keys.
- [ ] No runtime data is committed (`channels/`, `inbox/`, `escalations/`, `board/`, `memory/`, `company/agents/state/` and the other paths in `.gitignore`).

## 5. After merge

- [ ] CI is green on `main`.
- [ ] **Production check:** the live demo (https://ai-virtual-company-kappa.vercel.app, demo mode) shows the new version after the deploy and loads without errors; the start page, a project channel, the board-meeting replay and the EN / 日本語 switch work.
