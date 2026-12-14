# Test plan — AI Virtual Company

[日本語](TEST_PLAN.ja.md) · Results: [TEST_REPORT.md](TEST_REPORT.md)

| | |
|---|---|
| Version | 1.0 (2026-12-14) |
| System under test | Python multi-agent backend (`agents/`, `company/agents/`, `scripts/`) and the Next.js 16 UI (`ui/`) incl. its API routes and the public demo (`DEMO_MODE=true`) |
| Out of scope | The quality of the language model's answers (covered separately by the opt-in evaluation `scripts/eval_board_meeting.py`, which bills an API key and is **not** part of this plan); Anthropic / Claude Agent SDK internals; Vercel platform |

## 1. Objectives

1. Show that every user-facing function works and keeps working (regression safety in CI).
2. Find and fix defects in logic, API, screens, accessibility and security before the demo is shared.
3. Never call the paid model: every test replaces the model with a fake, and CI has no API key.

## 2. Test levels and what each layer gets

| Level | Python backend | Next.js API routes | Frontend components | Screens / whole system |
|---|---|---|---|---|
| **Unit** (UT) | pytest: parsing, routing decisions, prompt building, state files, scheduler time logic, watchdog, stand-up, chat history, roster, context/memory, RTM | — | Vitest + Testing Library: i18n core and `useLang` hook, language switch, demo banner, avatar, message renderer (incl. XSS), notification manager, sidebar, helpers | — |
| **Integration** (IT) | pytest with a fake model: board meeting orchestration (parallel executives, error, timeout, malformed output), dispatch end-to-end on a temporary workspace (routing, DM, projects, @mentions, delegation, escalation) | Vitest calling the real route handlers: demo mode (reads, every write → 403, SSE → 204) and local mode on a temporary data tree (reads, writes, validation, path traversal, malformed JSON); `child_process` mocked | — | — |
| **System / E2E** (ST) | — | (through the UI) | — | Playwright (Chrome) on a production `DEMO_MODE` build: every page, navigation, deep links, 404s, language switch EN/JA and persistence, refused writes in the demo, keyboard use, responsive (390 × 844, 768 × 1024, 1440 × 900) |
| **Visual regression** (VR) | — | — | — | Pixel comparison of key screens (EN, desktop + mobile) against per-platform baselines, 0.5 % tolerance |
| **Non-functional** (NF) | coverage gate | — | — | Accessibility (axe-core, EN + JA, 0 serious/critical), security (headers, CSP, framing, no secrets in the client bundle, `npm audit`), Lighthouse (performance, accessibility, best practices, SEO) |
| **Existing suites** | 209 earlier pytest tests | 8 demo smoke tests (`test:demo`) | 6 i18n tests (`test:i18n`, AST scan for untranslated Japanese) | — |

Case ID prefixes: `UT-PY`, `IT-PY`, `UT-UI`, `IT-API`, `ST`, `VR`, `NF`. Full case lists:
[Python](cases/python.md) · [UI unit + API integration](cases/ui-unit-integration.md) · [system, visual, non-functional](cases/system-nonfunctional.md).

## 3. Requirements and traceability

| Req | Requirement | Main cases |
|---|---|---|
| R1 | A CEO instruction runs a board meeting: agenda → CTO/CMO/CFO in parallel → plan → WBS | IT-PY (board meeting), test_board_meeting.py |
| R2 | Messages are routed to the right agent, limited to channel members; @mentions and DMs work | IT-PY (dispatch), UT-PY (routing) |
| R3 | Projects: kickoff, tasks, members, workspace; requirement traceability (RTM) | IT-PY (kickoff), test_rtm_and_context.py, IT-API (projects) |
| R4 | Escalations and the inbox reach the CEO; out-of-scope tasks are delegated, not looped | IT-PY (escalation, delegation), IT-API (inbox, escalations) |
| R5 | Agent memory: reflections and context are built from history | UT-PY (context) |
| R6 | UI shows channels, DMs, chat, board meeting, roster, escalations, projects, inbox | ST-001…ST-006, VR-001…VR-010 |
| R7 | The UI works in English (default) and Japanese, and remembers the choice | UT-UI (i18n), ST-050…ST-054, test:i18n |
| R8 | The public demo is read-only, fictional, and says so when a write is refused | IT-API (demo), ST-010…ST-016, test:demo |
| R9 | Usable on phone, tablet and desktop, with keyboard and screen reader | ST-020…ST-034, NF-001…NF-008 |
| R10 | Safe to publish: no secrets, security headers, no known vulnerable dependencies, no path traversal | NF-101…NF-108, IT-API (traversal) |

The project's own runtime RTM (`company/agents/rtm.py`, `projects/<name>/rtm.json`) traces client requirements inside the simulated company; it is itself under test (100 % coverage) but is not used to trace this repository's requirements.

## 4. Environments

| Where | What runs |
|---|---|
| Developer PC (Windows 11, Python 3.12, Node 24, Google Chrome) | All suites, Lighthouse, visual baselines for `win32` |
| GitHub Actions (`ubuntu-latest`) | pytest + coverage gate, lint, type check, Vitest + coverage thresholds, i18n, builds, demo smoke, system/E2E, accessibility, security (Chrome stable). Visual cases are skipped until Linux baselines are committed. |
| Vercel preview / production | Build check by Vercel. The browser suites accept `E2E_BASE_URL` and an optional `VERCEL_BYPASS_TOKEN` for protected previews. |

Test data: the fictional demo data in `ui/demo-data` and `sample_data/`, plus temporary folders created per test. Tests never write into the real runtime folders.

## 5. Entry and exit criteria

**Entry:** the branch builds; the demo data is regenerated; no API key is present.

**Exit (all must hold):**
- 100 % of executed cases pass; no skipped case except visual cases without a baseline on that platform.
- Python line coverage ≥ 95 % (CI gate) — raised from 21 %.
- UI Vitest coverage: total lines ≥ 85 %, `lib/` ≥ 96 %, `app/api/` ≥ 94 %, `components/` ≥ 67 % (CI thresholds).
- axe-core: 0 serious and 0 critical violations on every page, EN and JA.
- Lighthouse: accessibility, best practices and SEO = 100 and performance ≥ 90 on the measured pages (desktop and mobile).
- `npm audit --omit=dev`: no high or critical advisories.
- Every defect found is fixed or recorded as a known limitation in the report.

## 6. Risks and how the plan handles them

| Risk | Mitigation |
|---|---|
| Accidentally calling the paid model | A guard replaces `anthropic.Anthropic` and fails the test if it is ever built; UI tests mock `child_process`; CI has no key |
| Tests writing into real data folders | Every path is redirected to `tmp_path` / temporary trees; demo data is checked to be unchanged |
| Flaky browser tests (timing, animations) | Wait for content instead of network idle, freeze animations and time zone, run serially |
| Font rendering differs between Windows and Linux | Visual baselines are stored per platform; missing baselines skip instead of failing |
| Real model behaviour differs from the fake | Out of scope here; covered by the opt-in evaluation script with a budget cap |

## 7. How to run

```bash
# Python (unit + integration, coverage gate)
python -X utf8 -m pytest -q --cov=agents --cov=company/agents --cov=scripts --cov-fail-under=95

cd ui
npm run lint && npx tsc --noEmit -p .
npm run test:coverage            # Vitest unit + API integration with thresholds
npm run test:i18n
DEMO_MODE=true npm run build
npm run test:demo                # demo API smoke tests
npm run test:e2e                 # system + language (starts the server itself)
npm run test:a11y
npm run test:security
npm run test:visual              # UPDATE_SNAPSHOTS=1 to (re)create baselines
```
