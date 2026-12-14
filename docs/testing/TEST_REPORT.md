# Test report — AI Virtual Company

[日本語](TEST_REPORT.ja.md) · Plan: [TEST_PLAN.md](TEST_PLAN.md)

| | |
|---|---|
| Date | 2026-12-14 |
| Build | branch `quality-testing` (Next.js 16.5.1, `DEMO_MODE=true` production build for browser tests) |
| Environment | Windows 11, Python 3.12, Node 24.12, Google Chrome (headless) · also GitHub Actions `ubuntu-latest` |
| Verdict | **All exit criteria met.** 913 automated tests, 0 failures, on Windows. CI (Ubuntu) runs 903 of them; the 10 visual-regression tests are skipped there (Windows baselines). |

## 1. Summary of executed tests

| Level | Suite | Cases (IDs) | Executed | Pass | Fail |
|---|---|---|---|---|---|
| Unit | Python `UT-PY` | 125 | 165 | 165 | 0 |
| Integration | Python `IT-PY` (fake model) | 56 | 64 | 64 | 0 |
| Unit + integration | Python, earlier suites | — | 209 | 209 | 0 |
| Unit | UI `UT-UI` (Vitest + Testing Library) | 174 | 214 | 214 | 0 |
| Integration | API routes `IT-API` (demo + local mode) | 67 | 129 | 129 | 0 |
| Unit | i18n AST scan (`test:i18n`) | — | 6 | 6 | 0 |
| Integration | demo API smoke (`test:demo`) | — | 8 | 8 | 0 |
| System / E2E | `ST` incl. language switch, responsive, start page, replay, motion | 68 | 69 | 69 | 0 |
| Visual regression | `VR` (win32 baselines; skipped on Linux CI) | 10 | 10 | 10 | 0 |
| Non-functional | `NF` accessibility (incl. start page, replay mid-play) | 31 | 31 | 31 | 0 |
| Non-functional | `NF` security | 8 | 8 | 8 | 0 |
| **Total** | | | **913** | **913** | **0** |

Plus Lighthouse (4 runs), `npm audit` and `pip-audit`, recorded below. The browser suites passed on two consecutive full runs after the last change.

## 2. Coverage

| Area | Before | After | CI gate |
|---|---|---|---|
| Python, total lines | 21 % | **98.9 %** | ≥ 95 % |
| `company/agents/` dispatch modules (split from `company.py` in round 1) | 10 % | 97–100 % | |
| `agents/board_meeting.py` (board meeting) | 50 % | 100 % | |
| `agents/llm_provider.py`, `scripts/eval_local.py` (local model, round 4; fake server only) | new | 100 % | |
| `agent_runner.py`, `chat.py`, `scheduler.py`, `standup.py`, `watchdog.py` | 0 % | 92–99 % | |
| UI (Vitest), lines | — (no unit tests) | **98.9 %** | ≥ 85 % |
| `ui/lib/` | — | 100 % lines | ≥ 96 % |
| `ui/app/api/` | — | 98 % lines | ≥ 94 % |
| `ui/components/` | — | 98 %+ lines (split into parts with unit tests in round 1) | ≥ 67 % |

Lines still missed in Python depend on the environment only (non-UTF-8 console re-wrap, `.env` loading at import, the Windows-only `Popen` patch). `.coveragerc` excludes nothing but `if __name__ == "__main__":` blocks.

## 3. Non-functional results

**Accessibility (axe-core 4, WCAG 2.x A/AA rules).** Before: 2 serious violations (`label-content-name-mismatch` on the members button, `scrollable-region-focusable` on the board meeting). After: **0 serious, 0 critical** on all 10 pages in English and Japanese, the 404 page, the mobile menu, dialogs and panels.

**Lighthouse 13.8** (local production build):

| Page | Preset | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|---|
| /channels/maple-bakery | desktop | 99 | 100 | 100 | 100 |
| /channels/maple-bakery | mobile | 99 | 100 | 100 | 100 |
| /board-meeting | desktop | 100 | 100 | 100 | 100 |
| /board-meeting | mobile | 93–94 | 100 | 100 | 100 |

Details: [lighthouse.md](lighthouse.md).

**Motion (round 6).** Thinking dots / shimmer, typed answers fading in, the CTO / CMO / CFO → COO hand-off and chat messages sliding in, with `motion` 15.0.2 (MIT, `LazyMotion` + `m`, animation features loaded after first paint). Every transition ends within 300 ms; with prefers-reduced-motion the final state is shown at once (UT-UI-204…215, ST-080…084). Lighthouse 13.8, desktop preset, local `DEMO_MODE` build, 5 alternating runs each (median):

| Page | Performance before → after (runs) | LCP before → after | TBT | CLS |
|---|---|---|---|---|
| /start | 100 → **100** (100 ×5 both) | 210 → 208 ms | 0 → 0 ms | 0.0045 → 0.0045 |
| /board-meeting | 100 → **99** (after: 99, 100, 99, 100, 99) | 757 → 837 ms | 0 → 0 ms | 0.0045 → 0.0045 |

JavaScript (gzip, measured in Chrome): /start unchanged (150.3 KB first load); /board-meeting 154.4 → 170.8 KB first load (+16.4 KB, the `m` components) plus a 21 KB animation-features chunk requested once the page is idle; channel pages +16.1 KB likewise. CLS on load stays under 0.01 on /start and /board-meeting (ST-083). Channel / DM pages already had a sidebar layout shift on load before this change (about 0.01–0.05, same before and after); it is listed as an open item.

**Security.**
- Response headers added: Content-Security-Policy (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy, Permissions-Policy, Cross-Origin-Opener-Policy, HSTS; `X-Powered-By` removed. Tested: no CSP violations on any page; the app refuses to load in a frame.
- No secrets in the client bundle (scan for API key patterns, private keys, e-mail addresses).
- `npm audit --omit=dev`: **26 advisories (3 critical, 14 high) → 0**, by moving the `shadcn` CLI to dev dependencies and upgrading Next.js 16.1.6 → 16.5.1.
- `pip-audit -r requirements.txt`: no known vulnerabilities.
- Path traversal in API routes found and fixed (see D-API-1, D-API-2).

## 4. Defects found and fixed (43)

### Backend (Python)
| ID | Severity | Defect | Fix |
|---|---|---|---|
| D-PY-1 | Medium | NDA topics never brought Legal into the meeting (lower-cased topic compared to `"NDA"`) | Compare lower-case keywords |
| D-PY-2 | High | A refused task could be delegated back to the same agent, looping within one dispatch run | No delegation to the original agent |
| D-PY-3 | High | A name in the PM's kickoff plan that is not on the roster raised `KeyError` and aborted the whole dispatch run | Drop unknown members |
| D-PY-4 | Medium | Re-scanning a project duplicated tagged tasks; task ids skipped numbers; project ids collided after a deletion | Dedupe on description; sequential ids; highest id + 1 |
| D-PY-5 | Medium | Agent memory injected the oldest reflection instead of the newest | Use the last one |
| D-PY-6 | Medium | On Windows one task with a missing date made the reflection counter 0, so reflections never triggered | Compare datetimes, not timestamps |
| D-PY-7 | Low | Stand-up left `stdout` redirected after an error | `try/finally` |

### API routes
| ID | Severity | Defect | Fix |
|---|---|---|---|
| D-API-1 | High (security) | Path traversal: ids like `../secret` in channel, DM and project routes could read/write files outside the data folders | Reject unsafe segments with 400 |
| D-API-2 | High (security) | Path traversal through the inbox title | Sanitize to one safe file name |
| D-API-3 | Medium | Malformed or non-object JSON gave 500 on every write route | 400 |
| D-API-4 | Medium | Missing / wrong-type fields gave 500 or saved bad data (DM edit, channel create/edit, inbox, members, reactions, messages) | Validate, 400 |
| D-API-5 | Low | Reacting in a channel without messages gave 500 | 404 |
| D-API-6 | Low | `/api/activity?limit=abc` returned nothing | Fall back to 20 |
| D-API-7 | Low | Upload with a non-multipart body gave 500 | 400 |
| D-API-8 | Low | `/api/dispatch` ignored the configured `PYTHON_PATH` | Use the shared resolver |
| D-CI-1 | Medium | `schedule`, needed by the daily scheduler, was missing from `requirements.txt` (found when CI ran the new scheduler tests on a clean machine); pytest failures were also hidden by `\| tee` in CI | Added to requirements; `set -o pipefail` |

### Screens, accessibility, security headers
22 defects, DEF-001…DEF-022, listed with page, fix and test in [defects-ui.md](defects-ui.md). Highlights:
- **High:** on phones the sidebar left 150 px for content, so every page was unusable → off-canvas menu; list/detail pages show one pane at a time.
- Refused writes in the demo failed silently and wiped the draft → bilingual notice, draft kept, optimistic changes rolled back.
- Unknown channel / employee / URL showed empty or default pages → themed, bilingual "not found" pages with 404.
- Keyboard focus in the sidebar was lost every 5 s; missing skip link, labels, dialog roles, Escape handling.
- Five pages had no link anywhere in the UI → new "Workspace" sidebar section.
- Fetch failures showed "Loading…" forever → error and empty states.
- Same title on every page → per-page titles and descriptions (SEO 100).
- Missing security headers, vulnerable production dependencies (see section 3).

### UX update (start page, board meeting replay, "Ask the board", status lights)
New features tested by UT-UI-120…169, IT-API-100…114, ST-060…079, NF-010…021 (78 tests). Found and fixed while building them:

| ID | Severity | Defect | Fix |
|---|---|---|---|
| D-UX-1 | Medium (a11y) | axe: the Japanese Skip / End button labels did not contain their visible text (`label-content-name-mismatch`) | Labels match the visible text |
| D-UX-3 | Low (UX) | At 1280 × 800 the executive cards and the final plan were below the fold during the replay, so the user had to scroll to watch them | Auto-scroll to them as each stage starts (smooth; stops once the user scrolls; never with reduced motion; focus not moved) |
| D-UX-2 | Low | In Japanese, the board meeting's note under the title stayed in English (the sample transcript had no Japanese note) | Japanese `_note` + `_note_en` in the demo data |

## 5. Known limitations and open items

- **Real model behaviour is not tested here.** All tests use a fake model; the paid evaluation script was not run (owner's decision).
- **Board meeting has no per-agent timeout**, and one failing executive cancels the meeting (documented by IT-PY-037/038).
- Log file names use second/minute precision, so two runs at the same moment overwrite each other's log.
- In `POST /api/channels/[id]/messages` the condition that decides whether to dispatch is always true, so posts to #general also start agents (current behaviour, recorded by IT-API-055).
- Visual baselines exist for Windows only; on Linux CI the 10 visual cases are skipped until Linux baselines are committed.
- The Vercel preview is behind Vercel authentication, so the browser suites ran against a local production build. They can run against the preview with `E2E_BASE_URL` and a `VERCEL_BYPASS_TOKEN`.
- `/board-meeting` on mobile: LCP about 3 s because the transcript renders on the client; server rendering would fix it.
- Channel and DM pages shift by about 0.01–0.05 (CLS) on load while the sidebar lists load (already so before the motion change); reserving the sidebar sections' height would fix it.
- CSP keeps `'unsafe-inline'` for scripts and styles (Next.js without nonces).
- Outside the demo, the notification manager asks for permission on page load; asking from the bell button would be better.

### Review round 1 (English-first code, large files split)
`company/agents/company.py` (2,649 lines) became 13 modules, and four UI files (up to 1,099 lines) were split into components and hooks. New tests: UT-PY-114…119, UT-UI-170…203. Found and fixed during the split:

| ID | Severity | Defect | Fix |
|---|---|---|---|
| D-R1-1 | Low | The meeting fallback message pointed to a `task-add` command that does not exist | It now points to `scan` |
| D-R1-2 | Low | A backslash in a title broke the status.md board replacement | The replacement uses a function, so the title is not read as a regex template |

