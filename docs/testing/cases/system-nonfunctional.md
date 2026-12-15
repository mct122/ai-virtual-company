# System / E2E / non-functional test cases — AI Virtual Company UI

Run: Windows 11, Node 24, Google Chrome (playwright-core 1.66 `channel: chrome`, headless), `DEMO_MODE=true` production build served by `next start`.
Command: `node --test --test-concurrency=1 tests/e2e/system.test.mjs tests/e2e/language.test.mjs tests/e2e/a11y.test.mjs tests/e2e/security.test.mjs tests/e2e/visual.test.mjs tests/e2e/start.test.mjs tests/e2e/replay.test.mjs tests/e2e/motion.test.mjs` (= `npm run test:system-all`).
Result: **128 cases, 128 pass, 0 fail** (each per-page / per-viewport sub-case counted).

| Category | Cases | npm script |
|---|---|---|
| System (ST-0xx) | 41 | `npm run test:e2e` |
| System, language switch (ST-05x) | 5 | `npm run test:e2e` |
| System + accessibility, start page (ST-06x, NF-010/011) | 10 | `npm run test:e2e` |
| System + accessibility, board meeting replay and staff run (ST-07x, ST-085 – ST-091, NF-020 – NF-024) | 19 | `npm run test:e2e` |
| System, motion and reduced motion (ST-080 – ST-084) | 5 | `npm run test:e2e` |
| Non-functional: accessibility (NF-00x, axe-core) | 26 | `npm run test:a11y` |
| Non-functional: security (NF-1xx) | 8 | `npm run test:security` |
| Visual regression (VR-0xx) | 10 | `npm run test:visual` |

Lighthouse (not an automated case; recorded in lighthouse.md): desktop 99–100 / 100 / 100 / 100, mobile 93–99 / 100 / 100 / 100 (perf / a11y / best practices / SEO).

Notes
- VR baselines are per platform (`ui/tests/e2e/__screenshots__/<platform>/`); only `win32` baselines exist, so on the Linux CI runner the 10 VR cases are reported as *skipped* until Linux baselines are generated there with `UPDATE_SNAPSHOTS=1`.
- NF-104 (bundle scan) needs a local build; it is skipped when only `E2E_BASE_URL` is given without `.next/`.
- NF-108 needs network (`npm audit`); `SKIP_AUDIT=1` skips it.

| ID | Level | What it checks | File | Result |
|---|---|---|---|---|
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /channels/general in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /channels/maple-bakery in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /channels/escalations in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /board-meeting in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /roster in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /escalations in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /projects in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /dm/Morgan in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /inbox in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-001 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /chat in EN: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /channels/general in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /channels/maple-bakery in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /channels/escalations in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /board-meeting in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /roster in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /escalations in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /projects in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /dm/Morgan in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /inbox in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-002 | Non-functional: accessibility | axe-core (WCAG 2.x A/AA + best-practice) on /chat in JA: 0 serious/critical violations | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-003 | Non-functional: accessibility | axe: the 404 page (EN + JA) | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-004 | Non-functional: accessibility | axe: mobile layout with the navigation drawer open | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-005 | Non-functional: accessibility | axe: dialogs and panels (create channel, create project, pins, members, search) | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-006 | Non-functional: accessibility | axe: list/detail pages with an item opened (escalations, projects, chat) | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-007 | Non-functional: accessibility | structure: one <h1> per page, a unique <title>, a <main> landmark and a labelled <nav> | ui/tests/e2e/a11y.test.mjs | PASS |
| NF-008 | Non-functional: accessibility | text contrast of the theme tokens is at least 4.5:1 on the page, panel and rail backgrounds | ui/tests/e2e/a11y.test.mjs | PASS |
| ST-050 | System (i18n) | a first visit is in English: switch shows EN, <html lang=en>, no Japanese on any page | ui/tests/e2e/language.test.mjs | PASS |
| ST-051 | System (i18n) | switching to 日本語 shows Japanese and is remembered after a reload and across pages | ui/tests/e2e/language.test.mjs | PASS |
| ST-052 | System (i18n) | the switch is keyboard and screen-reader friendly (radiogroup, aria-checked, Enter) | ui/tests/e2e/language.test.mjs | PASS |
| ST-053 | System (i18n) | a language chosen in one tab applies to another open tab (storage event) | ui/tests/e2e/language.test.mjs | PASS |
| ST-054 | System (i18n) | the demo refusal notice is shown in the active language | ui/tests/e2e/language.test.mjs | PASS |
| NF-101 | Non-functional: security | security headers are sent on pages, API routes and static assets | ui/tests/e2e/security.test.mjs | PASS |
| NF-102 | Non-functional: security | the framework is not advertised (no X-Powered-By) | ui/tests/e2e/security.test.mjs | PASS |
| NF-103 | Non-functional: security | the CSP is strict where it matters and does not break any page | ui/tests/e2e/security.test.mjs | PASS |
| NF-105 | Non-functional: security | the app refuses to be framed (clickjacking) | ui/tests/e2e/security.test.mjs | PASS |
| NF-104 | Non-functional: security | no secrets or private data in the client bundle (.next/static) | ui/tests/e2e/security.test.mjs | PASS |
| NF-106 | Non-functional: security | API errors do not leak stack traces or file system paths | ui/tests/e2e/security.test.mjs | PASS |
| NF-107 | Non-functional: security | the demo never exposes an AI key or calls a model (write/agent routes are 403) | ui/tests/e2e/security.test.mjs | PASS |
| NF-108 | Non-functional: security | `npm audit --omit=dev` reports no high/critical advisories in production dependencies | ui/tests/e2e/security.test.mjs | PASS (0 advisories after upgrading Next to 16.5.1; no allow-list) |
| ST-001 | System | /channels/general: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /channels/maple-bakery: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /channels/escalations: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /board-meeting: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /roster: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /escalations: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /projects: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /dm/Morgan: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /inbox: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-001 | System | /chat: HTTP 200, an <h1>, a page <title>, no console errors or failed requests | ui/tests/e2e/system.test.mjs | PASS |
| ST-002 | System | / opens the 'Start here' page in the demo (a local workspace still opens #general) | ui/tests/e2e/system.test.mjs | PASS |
| ST-003 | System | the sidebar links every page and marks the current one | ui/tests/e2e/system.test.mjs | PASS |
| ST-004 | System | switching channels swaps header, messages and keeps no stale content | ui/tests/e2e/system.test.mjs | PASS |
| ST-005 | System | opening a DM from the sidebar shows that employee and the conversation | ui/tests/e2e/system.test.mjs | PASS |
| ST-006 | System | deep links render the right screen directly (no redirect, sidebar in sync) | ui/tests/e2e/system.test.mjs | PASS |
| ST-007a | System | an unknown URL answers 404 with the themed, bilingual not-found page | ui/tests/e2e/system.test.mjs | PASS |
| ST-007b | System | an unknown channel shows 'Channel not found' instead of an empty channel | ui/tests/e2e/system.test.mjs | PASS |
| ST-007c | System | an unknown employee DM shows 'Employee not found' | ui/tests/e2e/system.test.mjs | PASS |
| ST-010 | System | sending a channel message shows the demo notice, keeps the draft, adds nothing | ui/tests/e2e/system.test.mjs | PASS |
| ST-011 | System | sending a DM shows the demo notice and a localized inline error | ui/tests/e2e/system.test.mjs | PASS |
| ST-012 | System | creating an inbox item shows the demo notice and keeps the form | ui/tests/e2e/system.test.mjs | PASS |
| ST-013 | System | creating a channel from the sidebar is refused inside the dialog | ui/tests/e2e/system.test.mjs | PASS |
| ST-014 | System | creating a project from the sidebar is refused inside the dialog | ui/tests/e2e/system.test.mjs | PASS |
| ST-015 | System | the inbox 'Run' (agent dispatch) is refused without calling any agent | ui/tests/e2e/system.test.mjs | PASS |
| ST-016 | System | every write / agent API answers 403 { demo: true } | ui/tests/e2e/system.test.mjs | PASS |
| ST-020 | System | the first Tab stop is 'Skip to content', which moves focus into <main> | ui/tests/e2e/system.test.mjs | PASS |
| ST-021 | System | Tab reaches the language switch and the sidebar links; Enter follows a link | ui/tests/e2e/system.test.mjs | PASS |
| ST-022 | System | the language switch works with Enter and Space and keeps focus | ui/tests/e2e/system.test.mjs | PASS |
| ST-023 | System | sidebar focus survives the background refresh (links are not re-mounted) | ui/tests/e2e/system.test.mjs | PASS |
| ST-024 | System | dialogs and side panels close with Escape; panels never cover the header buttons | ui/tests/e2e/system.test.mjs | PASS |
| ST-025 | System | refused member changes are rolled back (no fake success) | ui/tests/e2e/system.test.mjs | PASS |
| ST-030 | System | mobile 390x844: no horizontal overflow and nothing clipped on any page | ui/tests/e2e/system.test.mjs | PASS |
| ST-030 | System | tablet 768x1024: no horizontal overflow and nothing clipped on any page | ui/tests/e2e/system.test.mjs | PASS |
| ST-030 | System | desktop 1440x900: no horizontal overflow and nothing clipped on any page | ui/tests/e2e/system.test.mjs | PASS |
| ST-031 | System | mobile: the sidebar is a drawer behind a menu button | ui/tests/e2e/system.test.mjs | PASS |
| ST-032 | System | tablet: the sidebar is always visible and there is no menu button | ui/tests/e2e/system.test.mjs | PASS |
| ST-032 | System | desktop: the sidebar is always visible and there is no menu button | ui/tests/e2e/system.test.mjs | PASS |
| ST-033 | System | mobile: list/detail pages show one pane at a time with a Back button | ui/tests/e2e/system.test.mjs | PASS |
| ST-034 | System | the composer stays fully on screen on mobile (#general) | ui/tests/e2e/system.test.mjs | PASS |
| ST-040 | System | <html lang> follows the stored language on first paint after hydration | ui/tests/e2e/system.test.mjs | PASS |
| ST-041 | System | the "Demo" badge is on screen on every page, desktop (sidebar) and mobile (top bar) | ui/tests/e2e/system.test.mjs | PASS |
| ST-060 | System (start page) | in the demo / lands on /start: one h1 with the roster's agent count, its own <title>, sidebar link current, no errors | ui/tests/e2e/start.test.mjs | PASS |
| ST-061 | System (start page) | English by default with no Japanese; Japanese when chosen, with <html lang=ja> | ui/tests/e2e/start.test.mjs | PASS |
| ST-062 | System (start page) | the buttons go to the board meeting replay (?autoplay=1), the roster and the How it works section | ui/tests/e2e/start.test.mjs | PASS |
| ST-063 | System (start page) | the three 'Try one of these' cards open the board replay, #maple-bakery and the escalation | ui/tests/e2e/start.test.mjs | PASS |
| ST-064 | System (start page) | the stats row shows the roster counts (21 agents, 11 departments) and the test numbers (896, 98.9%) | ui/tests/e2e/start.test.mjs | PASS |
| ST-065 | System (start page) | mobile 390 px (EN + JA): no horizontal overflow, the page scrolls inside <main>, cards stack | ui/tests/e2e/start.test.mjs | PASS |
| ST-066 | System (sidebar) | the team list heading counts the agents; every agent has a labelled status light matching /api/agent-status | ui/tests/e2e/start.test.mjs | PASS |
| NF-010 | Non-functional: accessibility | axe: /start in EN and JA (desktop): 0 serious/critical violations [2 variants] | ui/tests/e2e/start.test.mjs | PASS |
| NF-011 | Non-functional: accessibility | axe: /start on a 390 px phone, drawer closed and open | ui/tests/e2e/start.test.mjs | PASS |
| ST-070 | System (board replay) | /board-meeting?autoplay=1 plays in English: steps advance (aria-live announces each step), CTO/CMO/CFO overlap (≥ 2 writing at once), every card reaches DONE, Skip to end fills the final plan | ui/tests/e2e/replay.test.mjs | PASS |
| ST-071 | System (board replay) | Pause stops the clock, Play resumes, Skip jumps a step (and keeps a paused replay paused), Restart starts over | ui/tests/e2e/replay.test.mjs | PASS |
| ST-072 | System (board replay) | an Ask-the-board chip plays its pre-written answer through the replay; no free-text box; the full transcript follows the chosen question; back to the sample | ui/tests/e2e/replay.test.mjs | PASS |
| ST-073 | System (board replay) | Japanese: control labels, announcements, phase chips, chips and the answer are in Japanese | ui/tests/e2e/replay.test.mjs | PASS |
| ST-074 | System (board replay) | mobile 390 px: no horizontal overflow mid-play and at the end; agent cards stack in one column; controls fit the screen | ui/tests/e2e/replay.test.mjs | PASS |
| ST-075 | System (board replay) | prefers-reduced-motion: the finished meeting is shown at once without typing; Restart and chips show the finished answer | ui/tests/e2e/replay.test.mjs | PASS |
| ST-076 | System (board replay) | keyboard: Space / Enter on Play-Pause, Tab to Skip, Enter on the Full transcript disclosure | ui/tests/e2e/replay.test.mjs | PASS |
| ST-077 | System (replay) | auto-scroll at 1280×800, EN and JA: the CTO/CMO/CFO cards and then the final plan come into view without manual scrolling; focus does not move | ui/tests/e2e/replay.test.mjs | PASS |
| ST-078 | System (replay) | once the user scrolls during playback, the replay no longer scrolls the page | ui/tests/e2e/replay.test.mjs | PASS |
| ST-079 | System (replay) | prefers-reduced-motion: no auto-scroll, page stays at the top | ui/tests/e2e/replay.test.mjs | PASS |
| NF-020 | Non-functional: accessibility | axe mid-play in EN (parallel stage, cards thinking / writing) and at the end: 0 serious/critical violations | ui/tests/e2e/replay.test.mjs | PASS |
| NF-021 | Non-functional: accessibility | axe mid-play in JA (parallel stage, cards thinking / writing) and at the end: 0 serious/critical violations | ui/tests/e2e/replay.test.mjs | PASS |
| ST-085 | System (replay) | the recorded meeting (qwen2.5:7b-instruct, 2026-12-14): "Real run" chip and hint, "Recorded from a real run … — unedited" note, real timing of the main run (21 min 32 s, 6 calls, 13,094 tokens; 1,500-token cap, final plan complete), agenda / CTO / CMO / CFO / plan cards equal the API's text exactly, PM WBS in the full transcript | ui/tests/e2e/replay.test.mjs | PASS |
| ST-086 | System (replay) | the recorded meeting in Japanese on a 390 px phone: Japanese labels and note, the original English text, no horizontal overflow | ui/tests/e2e/replay.test.mjs | PASS |
| ST-087 | System (replay) | the first recording (700-token cap) is a second "Real run" chip after the main one, with its own timing (17 min 18 s, 10,355 tokens), the note "First run, 700-token cap — some answers cut off." and its own final plan | ui/tests/e2e/replay.test.mjs | PASS |
| ST-088 | System (replay) | the rule-based route suggestion: board for the sample instruction, single answer ("mentions finance; money (costs)") for the SaaS recording, in EN and JA; the picked meeting plays anyway | ui/tests/e2e/replay.test.mjs | PASS |
| NF-022 | Non-functional: accessibility | axe on the finished recorded meeting in EN and JA: 0 serious/critical violations | ui/tests/e2e/replay.test.mjs | PASS |
| NF-023 | Non-functional: accessibility | axe on the finished 700-token recording with its note and the route suggestion, EN and JA: 0 serious/critical violations | ui/tests/e2e/replay.test.mjs | PASS |
| ST-089 | System (replay) | the Finance staff run under the replay (eval/local-staff/2026-12-14T144313Z): "Real run" + "Staff task · finance expense check", "qwen2.5:7b-instruct (Ollama, local, not Claude)", real timing (98.8 s, 1 call, 2,946 tokens), the per-expense table (item, amount, the model's category, the category's verdict, review flag) matching the recording, the reply JSON collapsed behind a button (aria-expanded) and equal to the recording once opened, the code's table and reconciliation line, the Markdown report and the raw-JSON link | ui/tests/e2e/replay.test.mjs | PASS |
| ST-090 | System (replay) | the Finance staff run in Japanese on a 375 px phone: Japanese labels, the reply unchanged once opened, no horizontal overflow (page, section, pre blocks, table) except the expense table, which scrolls inside its own box | ui/tests/e2e/replay.test.mjs | PASS |
| ST-091 | System (replay) | the Finance staff run's "Needs review" box, EN and JA: the code's ±5% / uncategorized / low-confidence rule is stated, "Nothing flagged." for this recording (matches the API's review lists), the no-confidence note | ui/tests/e2e/replay.test.mjs | PASS |
| NF-024 | Non-functional: accessibility | axe on the board page with the Finance staff run (both details and the reply disclosure opened, the "Needs review" box shown), EN and JA: 0 serious/critical violations | ui/tests/e2e/replay.test.mjs | PASS |
| ST-080 | System (motion) | replay: thinking shows pulsing dots and a shimmer (running), every finite transition ≤ 300 ms, the answer fades in to opacity 1 | ui/tests/e2e/motion.test.mjs | PASS |
| ST-081 | System (motion) | replay: CTO / CMO / CFO hand-off chips go pending → sent, connector light runs, merged-from chips on the plan; the plan card settles within 300 ms (+100 ms frame slack) | ui/tests/e2e/motion.test.mjs | PASS |
| ST-082 | System (motion) | prefers-reduced-motion (`reducedMotion: 'reduce'`): finished meeting and hand-off at once, no running animation in the replay, nothing translucent, also after Restart | ui/tests/e2e/motion.test.mjs | PASS |
| ST-083 | System (motion) | layout shift: /start, /board-meeting, the first 5.5 s of /board-meeting?autoplay=1, /channels/maple-bakery and /dm/Morgan at 1280 px, /channels/general and /dm/Morgan at 390 px stay under CLS 0.01 | ui/tests/e2e/motion.test.mjs | PASS |
| ST-084 | System (motion) | channels (/channels/maple-bakery, /channels/general): the opening history is not animated and stays put across a poll | ui/tests/e2e/motion.test.mjs | PASS |
| VR-001 | Visual regression | /channels/maple-bakery desktop 1440x900 matches win32/channel-desktop-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-002 | Visual regression | /channels/maple-bakery mobile 390x844 matches win32/channel-mobile-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-003 | Visual regression | /board-meeting desktop 1440x900 matches win32/board-meeting-desktop-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-004 | Visual regression | /board-meeting mobile 390x844 matches win32/board-meeting-mobile-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-005 | Visual regression | /roster desktop 1440x900 matches win32/roster-desktop-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-006 | Visual regression | /roster mobile 390x844 matches win32/roster-mobile-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-007 | Visual regression | /projects desktop 1440x900 matches win32/projects-desktop-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-008 | Visual regression | /projects mobile 390x844 matches win32/projects-mobile-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-009 | Visual regression | /dm/Morgan desktop 1440x900 matches win32/dm-desktop-en.png | ui/tests/e2e/visual.test.mjs | PASS |
| VR-010 | Visual regression | /dm/Morgan mobile 390x844 matches win32/dm-mobile-en.png | ui/tests/e2e/visual.test.mjs | PASS |
