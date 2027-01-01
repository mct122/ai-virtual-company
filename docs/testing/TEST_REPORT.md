# Test report — AI Virtual Company

[日本語](TEST_REPORT.ja.md) · Plan: [TEST_PLAN.md](TEST_PLAN.md)

| | |
|---|---|
| Date | 2026-12-15 |
| Build | branch `quality-testing` (Next.js 16.5.1, `DEMO_MODE=true` production build for browser tests) |
| Environment | Windows 11, Python 3.12, Node 24.12, Google Chrome (headless) · also GitHub Actions `ubuntu-latest` |
| Verdict | **All exit criteria met.** 1095 automated tests, 0 failures (Windows run of 2026-12-15, plus the 8 start-page tests added on 2026-12-19, the 28 3D-office tests the 4 3D-office review-fix tests, the 3 3D-office camera tests the 3 speaker-strip and status tests the 1 team-tag test and the 6 meeting-room tests and the 1 language-pill test added on 2026-12-20, and the 3 board-meeting live-state tests added on 2026-12-21, the 2 CLI live-state tests added on 2026-12-28, the 3 replay status-chip tests added on 2027-01-01, with the suites they touch re-run on Linux). CI (Ubuntu) runs 1085 of them; the 10 visual-regression tests are skipped there (Windows baselines). |

## 1. Summary of executed tests

| Level | Suite | Cases (IDs) | Executed | Pass | Fail |
|---|---|---|---|---|---|
| Unit | Python `UT-PY` | 157 | 224 | 224 | 0 |
| Integration | Python `IT-PY` (fake model) | 71 | 79 | 79 | 0 |
| Unit + integration | Python, earlier suites | — | 211 | 211 | 0 |
| Unit | UI `UT-UI` (Vitest + Testing Library) | 241 | 291 | 291 | 0 |
| Integration | API routes `IT-API` (demo + local mode) | 73 | 135 | 135 | 0 |
| Unit | i18n AST scan (`test:i18n`) | — | 6 | 6 | 0 |
| Integration | demo API smoke (`test:demo`) | — | 9 | 9 | 0 |
| System / E2E | `ST` incl. language switch, responsive, start page, replay, motion, 3D office | 83 | 86 | 86 | 0 |
| Visual regression | `VR` (win32 baselines; skipped on Linux CI) | 10 | 10 | 10 | 0 |
| Non-functional | `NF` accessibility (incl. start page, replay mid-play, recorded meetings, route suggestion, staff run) | 34 | 36 | 36 | 0 |
| Non-functional | `NF` security | 8 | 8 | 8 | 0 |
| **Total** | | | **1095** | **1095** | **0** |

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

JavaScript (gzip, measured in Chrome): /start unchanged (150.3 KB first load); /board-meeting 154.4 → 170.8 KB first load (+16.4 KB, the `m` components) plus a 21 KB animation-features chunk requested once the page is idle; channel pages +16.1 KB likewise. CLS on load stays under 0.01 on /start and /board-meeting (ST-083). Channel / DM pages already had a sidebar layout shift on load before this change (about 0.01–0.05, same before and after); fixed in round 7, below.

**Layout shift on channel and DM pages (round 7).** Measured with a `PerformanceObserver` on `layout-shift` entries (sources listed per entry) in Chrome against the local `DEMO_MODE` production build, 2.5 s after load; before: one run per page, after: two runs (range). Causes: (1) the sidebar's channel and project lists arrive after hydration, so the Projects / Workspace / Team sections below them jumped down by 84 px (2 system channels + 1 project × 28 px); this shift was on every page (0.0054 on /start), and on top of the page's own content it went over 0.01; (2) the DM header grew from 32 to 56.5 px when the roster arrived and added the department line, pushing the message area down; (3) the channel header's description line appeared late (title moved 10 px on phones). Fix: fixed-height (28 px, `h-7`) placeholder rows in the sidebar until the channel list arrives (`SidebarSkeletonRow`, 2 under Channels, 1 under Projects, the default workspace), and the DM department line and channel description line are always rendered (a blank line until loaded).

| Page (viewport) | CLS before | CLS after |
|---|---:|---:|
| /start (1280) | 0.0054 | 0 |
| /board-meeting (1280) | 0.0054 | 0 |
| /channels/general (1280) | 0.0064 | 0.0002 |
| /channels/maple-bakery (1280) | 0.0108 | 0.0012 |
| /dm/Morgan (1280) | 0.0484 | 0 – 0.0003 |
| /channels/general (390) | 0.0016 | 0.0005 – 0.0011 |
| /channels/maple-bakery (390) | 0.0015 | 0.0006 |
| /dm/Morgan (390) | 0.0088 | 0.0017 |

What is left (all under 0.002) is the header's right-hand group moving sideways when the member count, project avatars and settings button arrive. ST-083 now also checks /channels/maple-bakery and /dm/Morgan at 1280 px and /channels/general and /dm/Morgan at 390 px (CLS < 0.01).

**A recorded real meeting in the replay (round 7).** Next to the pre-written, fictional scenarios, the board-meeting replay offers one meeting recorded from the real local-model run in `eval/local/2026-12-14T104955Z/` (prompt p1, SaaS costs; `qwen2.5:7b-instruct` via Ollama; 1,037.9 s, 6 calls, 10,355 tokens). `scripts/build_demo_data.py` copies the six outputs verbatim into `ui/demo-data/board/recorded.json`; the UI labels it "Recorded from a real run on qwen2.5:7b-instruct (local, 2026-12-14) — unedited", shows the real duration and that the replay is sped up. Tested by UT-PY-126, UT-UI-219…223, IT-API-115/116, ST-085/086 and NF-022 (axe, EN + JA).

**Replay on the complete recording, and a board-or-single route suggestion (round 8).** The replay's main REAL RUN meeting is now the SaaS-cost prompt from the 1,500-token run in `eval/local/2026-12-14T131922Z/` (1,291.8 s, 6 calls, 13,094 tokens; the COO's final plan is complete). The 700-token recording stays as a second chip with the note "First run, 700-token cap — some answers cut off." A rule-based router (`agents/meeting_router.py`, UI copy `ui/lib/route-suggest.ts`, shared rules `ui/lib/route-rules.json`) classifies an instruction as board meeting or single answer with its reasons; `python main.py` prints it and the board-meeting page shows it above the replay, without blocking anything. On the three eval prompts it returns board / single / board (the SaaS-cost prompt is single: only finance is named). Tested by UT-PY-127…134, IT-PY-057, UT-UI-220 (2 variants), UT-UI-224…230, IT-API-115/117, ST-085…088, NF-022/023. Board-meeting visual baselines updated for the route suggestion box.

**Where the router gets it wrong, and one staff department on a local model (round 9).** Four `limit-*` cases were added to `tests/fixtures/routing_cases.json` (one department with a high legal exposure → single; two departments mentioned in passing → board; a casual Japanese data-leak message → single; Japanese substrings inside other words → board). Their expected values are what the rules return; the rules were not changed. They run in UT-PY-127 (now 24 variants) and UT-UI-224. `STAFF_LOCAL_DEPTS=finance` sends Finance staff tasks to the OpenAI-compatible adapter, text only and without tools (`agent_runner.py`, `LOCAL_TEXT_DEPTS`); `scripts/run_local_staff.py` records one run. Tested by UT-PY-135…137 and IT-PY-058…060 against the fake server only. One real run on `qwen2.5:7b-instruct` (n = 1, 135.2 s, 2,762 + 340 tokens) is in `eval/local-staff/2026-12-14T140911Z/run.json`; its output left out 2 of 12 expenses and flagged 1 of the 3 over-budget categories (plus one that was not over). That is a model result, not a test result.

**The model judges, code calculates, for the Finance expense check (round 10).** `agent_runner.run_expense_check` asks the local model only for a category per expense id as JSON (schema-checked; invalid JSON or a schema error is sent back once with the error, a second failure is recorded); `company/agents/finance_calc.py` computes the totals, the budget status (over = strictly greater than the budget; equal is "at") and the overruns, lists every omitted, duplicated or unknown-category expense as uncategorized so the totals reconcile to the input total, and writes the report. Tested by UT-PY-138…145 (calculator, schema, report, prompt) and IT-PY-061…063 (retry with the error message, invalid JSON twice, end to end incl. a down server) against the fake server only; UT-PY-137 and IT-PY-060 were updated for the new prompt and recording. A second real run on the same 12 fictional expenses (`qwen2.5:7b-instruct`, n = 1, 98.8 s, 2,791 + 155 tokens, one call) is in `eval/local-staff/2026-12-14T144313Z/run.json`: 12/12 categories right, no missing expense, all 3 overruns reported. That is a model result, not a test result.

**Finance evaluation on 8 expense sets, and the staff run in the demo (round 11).** `docs/finance-eval-rules.md` (+ `ja/`) defines the category rules; `eval/finance-sets/sets.json` holds 8 fictional sets (113 expenses) and `labels.json` the reference labels, committed before any run. `scripts/eval_finance_sets.py` runs `run_expense_check` per set, then scores category accuracy, uncategorized items and over/not-over calls. `finance_calc` now accepts refunds (negative amounts) and shows the vendor in the prompt. Tested by UT-PY-146…149 and IT-PY-064 (fake server; the labels are read only after the model calls). The board-meeting page shows the round-10 Finance run under the replay ("Staff task · Finance expense check · REAL RUN", qwen2.5:7b-instruct, local, not Claude, 98.8 s), built by `scripts/build_demo_data.py` into `board/staff-runs.json` and served by `GET /api/board-meeting?staff=finance-expense-check`. Tested by UT-UI-231…233, IT-API-118/119, the demo smoke test, ST-089/090 and NF-024 (axe, EN + JA). It sits below the replay, so the visual baselines are unchanged. Real runs on `qwen2.5:7b-instruct` (n = 1 per set): 89/113 categories, 19/32 calls right before; 103/113, 27/32 after adding the rules to the prompt (tuned on the same sets). Those are model results, not test results.

**Holdout sets and "needs review" flags for the Finance expense check (round 12).** `eval/finance-sets/holdout-sets.json` / `holdout-labels.json` add 4 new fictional sets (H1–H4, 56 expenses, new vendors and items), committed before any run. `finance_calc.review_flags` flags categories within ±5% of the budget (`abs(spent - budget) * 100 <= 5 * budget`; exactly 5% and exactly at budget included, a ¥0 budget never), every uncategorized expense, and labels the model marks `"confidence": "low"` (a new optional schema field; missing = not flagged; other values are schema errors). The report lists them under "Needs review"; the scoring script counts which wrong labels and wrong over/not-over calls the flags point at, and `--rescore` re-scores an older recording without a model call. The demo staff run shows the flags recomputed from its recording ("Needs review (flagged by code)", EN/JA). Tested by UT-PY-150…156 (incl. the exact 5% edge, schema with and without confidence, demo build), UT-UI-234/235, IT-API-120, ST-091 and NF-024 (axe now waits for the box). Real runs on `qwen2.5:7b-instruct` (n = 1 per set): holdout with the round-11 configuration, untuned, 45/56 labels and 12/16 calls right; again with the confidence prompt, 50/56 and 14/16; the model marked 2 labels low, both right, none of the 6 wrong ones. Those are model results, not test results.

**Polish: expense table, collapsed reply JSON, escalation colour (round 16).** The demo staff run now lists the 12 expenses in a table (item, amount, the model's category as the code read it from the reply, that category's budget verdict, the code's review flag); `scripts/build_demo_data.py` adds the recorded `calculation.assigned` map to `board/staff-runs.json` (no new numbers). The model's verbatim JSON moved behind a button (`aria-expanded` / `aria-controls`, collapsed at first); on a 375 px phone the table scrolls inside its own focusable box. The sidebar's two escalation links are red with a count badge only while `/api/escalations` lists open items, neutral otherwise. Tested by UT-UI-240…243 (new), UT-PY-156, UT-UI-231/232, ST-089/090 and NF-024 (updated); ST-074 and ST-086 skip the table's own scroll box in their overflow check. The five desktop visual baselines with the sidebar were regenerated (the demo has one open escalation, so the badge shows).

**Start page: a live board-meeting preview (design refresh).** Next to the headline of `/start`, a card shows the CEO's instruction and the first line of each step of the sample meeting (`lib/board-data.ts` `readBoardPreview`, from `demo-data/board/sample_board_meeting.json`), arriving one by one (`components/start-board-preview.tsx`; every row is rendered from the start and hidden until its turn, so nothing shifts; each row fades in with the existing 200 ms `Arrival`; reduced motion shows all rows at once). Two columns from `lg`, stacked on phones. Tested by UT-UI-244…249 and ST-067/068 (new); ST-083 (no layout shift on `/start`) and NF-010/011 (axe on `/start`) pass unchanged. Run on Linux: Vitest 384/384, `start` + `motion` browser suites 17/17.

**3D office: the board meeting in a 3D board room.** `/board-meeting/office` plays the sample meeting in a WebGL board room (Three.js 0.187, orthographic camera): the staff sit at department desks, the four executives walk in, and speech bubbles follow the same replay timeline as the cards (`lib/replay.ts`); the COO's plan flies to the PM's desk at the end. The rules (seats, walk, bubble text and timing, hand-off) are pure functions in `lib/office-3d.ts`; the scene itself (`components/office-3d/office-scene.ts`, excluded from unit coverage because jsdom has no WebGL) is checked in Chrome. Phones (≤ 640 px) get a lower pixel ratio, no shadows and the bubbles as captions under the scene. A Motion switch (remembered) and prefers-reduced-motion show the finished meeting as a still picture; without WebGL a fallback links to the cards. Tested by UT-UI-250…269 (new), ST-094…097 (new, ST-094 desktop + phone), ST-001 and NF-001/002 (axe, EN + JA) now include the page, and the security header checks cover it. Run on Linux: Vitest 404/404, `test:e2e` 92/92, `test:a11y` 28/28, `test:security` 8/8.

**3D office: review fixes (epic #48).** A review of the live page found overlapping speech bubbles with desk tags drawn on top, raw list markers in bubble text, a phone layout that put the scene below the first screen with labels cut at the edges, no visible ending, and a sparse room. Now bubbles stack above every tag and are nudged apart on screen (`separateBoxes`), seated name tags are nudged apart the same way, list lines read as one line (`flattenLines`), parallel bubbles are shorter, phones get icon buttons, a one-line step and a wider camera frame, the plan fans out from the PM to the teams it names (`teamsInPlan`) with an outcome card, and the board room has a light table, chairs, a wall screen and plants. Tested by UT-UI-270…273 (new) and ST-094…097 (re-run). Run on Linux: Vitest 408/408, `office.test.mjs` 5/5.

**3D office: camera controls (epic #55).** Visitors can move the camera: drag to turn (the mouse also tilts; on touch only a sideways drag, so an up-down swipe still scrolls the page), wheel / pinch / + − buttons to zoom, and the reset button or a double-click to go back. Moving the camera stops the slow drift until reset. Without WebGL the buttons are not shown. Tested by UT-UI-274 (buttons and names), UT-UI-275 (none without WebGL) and ST-098 (drag, reset, zoom, double-click, wheel without page scroll, touch-action).

**3D office: MetaLife-style speaker strip and status (epic #58).** The in-scene speech bubbles are replaced by a speaker strip: on desktop it sits over the top of the stage (the camera frames the office below it), on phones under the scene with the lines in full. Each executive is an avatar with a role tag at their feet and a status dot (walking in, talking, thinking, listening); desks that got work from the plan show a working dot, and a legend explains the dots. The floor, rugs per team and a walled board room make the areas easy to tell apart. Tested by UT-UI-268 (phones: strip under the scene), UT-UI-276 (desktop: strip over the stage, statuses, legend), UT-UI-277 and UT-UI-278 (status rules), and ST-094 / ST-095 (the strip and the 3D tags follow the replay in Chrome).

**3D office: round 4 (epic #74).** Team tags were fixed to the front edge of each desk (towards the board room); on the near side of the office that edge faces away from the camera, so the tag landed on the people. Each tag is now placed on the camera side of its desk every frame (`tagSpot`), so on screen it is always below the team. On wide screens the status key moved into the stage (bottom left, above the camera hint), so it is never below the fold at 1280x860; phones keep it under the scene. Tested by UT-UI-279 (new), UT-UI-268 and ST-094…097 (re-run).

**3D office: meeting rooms (epic #78).** The office now looks like a company floor: three glass meeting rooms stand along the right-hand wall (`MEETING_ROOMS`, fictional data in `ui/lib/office-rooms.json`, Japanese with English), and while the board meets, staff hold their own meetings there (sprint planning, a campaign review, a contract check). Each side meeting moves to its next line every 4.5 s (`roomLineAt`); with Motion off or reduced motion it stays on its first line. The eight people in them come from the roster and leave an empty seat at their desk (`inSideMeeting`); the PM stays at the desk, so the plan still lands there. A room list under the stage shows every meeting, who is in it and what is being said, and "Show this room in 3D" turns the camera to that room (`focusRoom`; reset goes back to the whole floor). The floor framing changed to fit the wider office, and avatars are drawn about 15 % larger. Tested by UT-UI-280…284 (new) and ST-099 (new), with ST-094…098 and UT-UI-261…279 re-run.

**3D office: rooms on phones and at a glance (epic #88).** On phones the default view now looks along the floor with the glass rooms along the bottom (look point `PHONE_X`, `PHONE_VIEW` units across, a taller phone stage), each room showing its name over the glass and only the speaker's tag. On wide stages each room name carries who is speaking and the start of the line (`office-room-say`, cut with an ellipsis; hidden for a focused room, which shows the full line). ST-099 now also checks the three short lines on desktop, that a focused room hides its short line, and that on a 390 px phone the three room names are inside the stage with only the speakers' tags shown. No new test was added, so the counts are unchanged.

**3D office: room names at medium widths (epic #93).** At about 960 px the short line under each room name ran over the people's name tags. Each room name is now moved up past the visible name tags in its room and kept inside the stage (`roomLabelShift` in `lib/office-3d.ts`, re-checked every sixth frame), and stages narrower than 760 px leave the short line out (the speaker's tag still shows who talks). Tested by UT-UI-286 (new) and ST-099, which now also checks at 960 px that no room name overlaps a name tag in its room. ST-095 was made reliable on slow runners: it presses Skip again only while the replay is still at step 0 and its waits poll on a timer. Counts: 1088 tests (Vitest 421).

**3D office: name tags in the meeting rooms (epic #98).** At about 960 px two name tags in a room could overlap (Parker over Logan), and a room name could sit on the next room's tags. Overlapping name tags in the rooms are now nudged apart like the executives' tags (`separateBoxes`), and each room name goes above its own tags, clear of other rooms' tags, the desk names and the room names placed before it, sliding sideways by at most its own width (`roomLabelShift`). When no clear spot is left (three checks in a row), only the person talking in each room keeps a name tag, as on phones (`data-roomtags="talking"`), until the stage grows or the camera comes closer. Tested by UT-UI-287 (new) and ST-099, which now also checks at 960 px that no two room name tags overlap and that only speakers are named. Counts: 1089 tests (Vitest 422).

**3D office: the board room's name (epic #102).** At about 960 px the "Board room" name in the middle covered desk names round it (Data Analytics, Marketing). It now gets the same placement as the room names (`roomLabelShift`, which for a label with no tags of its own also tries just above or below what it sits on): clear of the desk names and the executives' tags, slid sideways at most its own width; when no clear spot is left near the table it is left out (the ring still marks the board room) and comes back once there is room. Tested by UT-UI-288 (new) and ST-099, which now also checks at 960 px that the board room's name, when shown, covers no desk name or executive tag. Counts: 1090 tests (Vitest 423).

**3D office: desk names in the middle (epic #107).** At about 960 px the desk names round the board table (Research, Personal Support, Marketing) sat under the executives' name tags. Each desk name now steps clear of the executives' tags and of the desk names placed before it, the same way as the room names (`roomLabelShift`), and stays between the speaker strip and the status key. ST-099 now also checks at 960 px that no desk name overlaps an executive tag or another desk name. Counts unchanged: 1090 tests.

**3D office: camera hint (epic #111).** The camera hint said "scroll or pinch to zoom" on every device, and phones showed none. It now names the wheel with a mouse and a pinch on a touch screen (CSS `pointer: coarse`), and on phones it sits beside the camera buttons under the stage. ST-098 checks the hint on desktop and on a touch phone (`newPage` takes a `touch` option). Counts unchanged: 1090 tests.

**Board meeting: live states in the CLI (epic #34, task #36).** `python main.py` now prints one line per executive state change while a parallel step runs, for example "Martin Leclerc (CFO): no answer after 180 s", in English or, with `COMPANY_LANG=ja`, in Japanese. The seconds count from that executive's own start, so a timed-out line shows the limit. `StatePrinter` (a `StateLog` that also prints) is passed to the board meeting and to the execution phase. Tested by IT-PY-070 (lines in order for a meeting with one timed-out executive) and IT-PY-071 (Japanese lines; every state has a line in both languages). Counts: 1092 tests (pytest 514).

**Board meeting replay: "No answer" chip (epic #34, task #37).** An executive card in the replay showed "Done" even when that executive ran out of time. The board meeting already records such roles in the transcript's `timed_out` list; the replay now reads it (`timedOutRoles`, `chipState` in `lib/replay.ts`) and ends that card on a dashed "No answer (time limit)" / 「回答なし（時間切れ）」 chip instead of "Done". The chip carries `data-state`. Tested by UT-UI-289 and UT-UI-290 (the mapping) and UT-UI-291 (the rendered chips). Counts: 1095 tests (Vitest 426).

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
- The board meeting now has a per-agent time limit (`BOARD_AGENT_TIMEOUT_S`, default 180 s on Claude; no default on a local model, where one call can take minutes): a slow executive or execution-team member is replaced by a "No answer" note and the meeting goes on (IT-PY-038, IT-PY-065/066). One executive that **raises an error** still cancels the meeting (IT-PY-037).
- Log file names use second/minute precision, so two runs at the same moment overwrite each other's log.
- In `POST /api/channels/[id]/messages` the condition that decides whether to dispatch is always true, so posts to #general also start agents (current behaviour, recorded by IT-API-055).
- Visual baselines exist for Windows only; on Linux CI the 10 visual cases are skipped until Linux baselines are committed.
- The Vercel preview is behind Vercel authentication, so the browser suites ran against a local production build. They can run against the preview with `E2E_BASE_URL` and a `VERCEL_BYPASS_TOKEN`.
- `/board-meeting` on mobile: LCP about 3 s because the transcript renders on the client; server rendering would fix it.
- CSP keeps `'unsafe-inline'` for scripts and styles (Next.js without nonces).
- Outside the demo, the notification manager asks for permission on page load; asking from the bell button would be better.

### Review round 1 (English-first code, large files split)
`company/agents/company.py` (2,649 lines) became 13 modules, and four UI files (up to 1,099 lines) were split into components and hooks. New tests: UT-PY-114…119, UT-UI-170…203. Found and fixed during the split:

| ID | Severity | Defect | Fix |
|---|---|---|---|
| D-R1-1 | Low | The meeting fallback message pointed to a `task-add` command that does not exist | It now points to `scan` |
| D-R1-2 | Low | A backslash in a title broke the status.md board replacement | The replacement uses a function, so the title is not read as a regex template |

### Flaky motion test fixed (Vitest)
UT-UI-215 (the merged plan card fades in within 300 ms) waited about 500 ms of real time for motion's animation frames. In the full parallel run on a busy CPU the frames came late and the test sometimes saw the card part-way in (opacity 0.001 instead of 1); alone it passed. UT-UI-209 (a message that arrives later fades in) used the same real-time wait, and UT-UI-211 (DM page) waited for one real 3 s poll. All three now run on fake timers, and the two tween tests drive motion's frame loop on a virtual clock (`MotionGlobalConfig.useManualTiming` + `processFrame`, one 60 fps frame at a time). The checks are unchanged or stricter: UT-UI-215 also checks that the card is part-way in at 150 ms, and both tween tests check the final state (opacity 1, no transform) at exactly 300 ms; with the card tween set to 450 ms the test fails. `ui/tests/unit` has no other real-time waits. Same test count; the full Vitest suite passed 5 runs in a row and once more with every CPU core busy (`--pool threads --maxWorkers 16`), 0 failures.
