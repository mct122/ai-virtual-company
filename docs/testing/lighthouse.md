# Lighthouse — AI Virtual Company UI (DEMO_MODE production build)

Tool: `npx lighthouse@latest` (Lighthouse 13.8.0), `--chrome-flags="--headless=new"`, Google Chrome on Windows 11.
Server: `next start -p 3202` on a `DEMO_MODE=true npm run build` (local, http://127.0.0.1:3202).
"mobile" = Lighthouse default (Moto G-class emulation, simulated slow 4G, 4x CPU throttle); "desktop" = `--preset=desktop`.
Raw JSON reports were kept locally (not committed).

## Final scores (after fixes)

| Page | Preset | Performance | Accessibility | Best practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|---|
| /channels/maple-bakery | desktop | 99 | 100 | 100 | 100 | 0.2 s | 0.9 s | 0 ms | 0.011 |
| /channels/maple-bakery | mobile | 99 | 100 | 100 | 100 | 0.8 s | 0.8 s | 110 ms | 0.002 |
| /board-meeting | desktop | 100 | 100 | 100 | 100 | 0.2 s | 0.8 s | 0 ms | 0.004 |
| /board-meeting | mobile | 93–94 | 100 | 100 | 100 | 0.8 s | 3.0–3.2 s | 90 ms | 0 |

## First measured run (same build line, before the Lighthouse-driven fixes)

The first Lighthouse run happened after the per-page `<title>`/description and the axe fixes were already in
(so SEO/A11y were already 100 there); the original app had a single "Company Chat" title on every page.

| Page | Preset | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|---|
| /channels/maple-bakery | desktop | 100 | 100 | 96 | 100 |
| /channels/maple-bakery | mobile | 91 | 100 | 96 | 100 |
| /board-meeting | desktop | 100 | 100 | 96 | 100 |
| /board-meeting | mobile | 93 | 100 | 96 | 100 |

## Fixes applied (cheap wins)

| Finding | Fix | File |
|---|---|---|
| Best practices 96: `notification-on-start` — the app asked for Notification permission on every page load | `NotificationManager` (and the 8-min `ProactiveTrigger`, which only gets 403s) are not mounted in the read-only demo; the bell button still lets a user opt in outside the demo | `ui/app/layout.tsx` |
| SEO / a11y: every page had the same `<title>Company Chat</title>` | Root `title.template` + per-route `metadata` (Board meeting, Roster, Projects, Escalations, Inbox, Chat, `#<channel>`, `DM · <name>`, "Page not found") and longer meta descriptions | `ui/app/layout.tsx`, `ui/app/*/layout.tsx`, `ui/app/not-found.tsx` |
| Theme colour / colour scheme not declared | `viewport.themeColor = #000`, `colorScheme = dark` | `ui/app/layout.tsx` |
| Fonts | explicit `display: "swap"` for Space Grotesk / Space Mono (next/font self-hosts and preloads them) | `ui/app/layout.tsx` |
| Board meeting LCP waits for hydration before fetching its transcript | `preload("/api/board-meeting", { as: "fetch" })` so the fetch starts with the HTML (verified: one request, preload consumed, no warning) | `ui/app/board-meeting/page.tsx` |

## Remaining (not cheap, left as recommendations)

- **/board-meeting mobile LCP ≈ 3 s** (done in Round 15, below): the page is a client component that renders its content only after hydration + fetch.
  Rendering the transcript on the server (server component reading `demo-data/board`) would bring LCP to ~FCP.
- **Unused / legacy JavaScript (~24 KiB / ~14 KiB)** in the shared chunk: comes from the framework + lucide/shadcn bundle;
  would need bundle analysis, not a quick fix.
- **bf-cache**: pages are `Cache-Control: no-store` (dynamic routes + `no-store` API fetches); "not actionable" per Lighthouse.
- Lighthouse was run against `http://127.0.0.1`; on Vercel (HTTPS + HTTP/2 + CDN) numbers are expected to be equal or better. HSTS is only honoured there.

## Round 6: motion (before vs after)

`motion` 15.0.2 added to /board-meeting, channels and DMs (not to /start). Desktop preset, performance only, local `DEMO_MODE=true` production builds of `main` (before) and the motion branch (after) served side by side; 5 runs per page, alternating before / after.

| Page | Before (runs) | After (runs) | Median before → after | LCP median | TBT median |
|---|---|---|---|---|---|
| /start | 100, 100, 100, 100, 100 | 100, 100, 100, 100, 100 | 100 → 100 | 210 → 208 ms | 0 → 0 ms |
| /board-meeting | 100, 100, 100, 100, 100 | 99, 100, 99, 100, 99 | 100 → 99 | 757 → 837 ms | 0 → 0 ms |


## Round 15: friendlier redesign (before vs after)

Outfit for Latin text (one self-hosted 31 KiB file), the system's Japanese font for Japanese, rounded cards / pill buttons, sentence-case labels, a single "Demo" badge instead of the full-width banner. In the same round /board-meeting moved from "client fetch after hydration" to server rendering.

**Method.** `ui/scripts/lighthouse-mobile.mjs` (Lighthouse 13.8.0, headless Chrome, fresh profile per run, simulated throttling): the `main` build (before) and this branch (after) are both `DEMO_MODE=true` production builds served side by side, measured round-robin with a static calibration page, 5 rounds, medians. The whole run was pinned to the six performance cores of the i7-1280P (`start /affinity FFF`) because runs scheduled on efficiency cores score lower. Other local dev servers were running, so CPU load before each round was 14–28 % (recorded below); both builds are hit by it equally.

### Mobile (`node scripts/lighthouse-mobile.mjs final - 5 <main checkout>`)

| Page | Perf before (min–max) | Perf after (min–max) | TBT median before → after (ms) | LCP median before → after (ms) | CLS after | Transfer before → after (KiB) | A11y / BP / SEO after |
|---|---|---|---|---|---|---|---|
| /start | 99 (99–100) | 100 (89–100) | 105 → 86 | 765 → 794 | 0 | 347 → 300 | 100 / 100 / 100 |
| /board-meeting | 87 (85–89) | 99 (97–100) | 192 → 109 | 3698 → 789 | 0 | 381 → 370 | 100 / 100 / 100 |
| /channels/maple-bakery | 95 (81–96) | 96 (88–99) | 249 → 225 | 762 → 762 | 0.001 | 402 → 364 | 100 / 100 / 100 |
| /dm/Morgan | 98 (92–99) | 99 (84–99) | 153 → 125 | 764 → 764 | 0 | 392 → 354 | 100 / 100 / 100 |

Calibration page (static HTML, no script): perf 100, LCP 686 ms. CPU load before each round: 27.6 %, 26.8 %, 23.5 %, 21.4 %, 24.7 %; Lighthouse benchmark index median 2404 (range 809–3555.5 on the calibration page).

### Desktop (`LH_PRESET=desktop`, same loop)

| Page | Perf before (min–max) | Perf after (min–max) | TBT median before → after (ms) | LCP median before → after (ms) | CLS after | Transfer before → after (KiB) | A11y / BP / SEO after |
|---|---|---|---|---|---|---|---|
| /start | 100 (100–100) | 100 (100–100) | 0 → 0 | 215 → 222 | 0 | 353 → 307 | 100 / 100 / 100 |
| /board-meeting | 100 (99–100) | 100 (100–100) | 0 → 0 | 807 → 231 | 0 | 389 → 377 | 100 / 100 / 100 |
| /channels/maple-bakery | 99 (99–100) | 99 (99–99) | 0 → 0 | 846 → 846 | 0.001 | 409 → 371 | 100 / 100 / 100 |
| /dm/Morgan | 100 (100–100) | 100 (100–100) | 0 → 0 | 213 → 222 | 0 | 397 → 360 | 100 / 100 / 100 |

Calibration page (static HTML, no script): perf 100, LCP 184 ms. CPU load before each round: 20.1 %, 20.2 %, 16.1 %, 13.9 %, 20.5 %; Lighthouse benchmark index median 2167 (range 807–3419 on the calibration page).

- **/board-meeting mobile 87 → 99**, TBT 192 → 109 ms, LCP 3.7 s → 0.8 s. The page is now a server component that reads the demo data (`ui/lib/board-data.ts`, shared with `/api/board-meeting`) and renders the transcript, the Ask-the-board chips, the route suggestion and the idle replay into the HTML; there is no client fetch before first paint. The staff-run panel below the fold is a lazily loaded client chunk. The motion features still load on idle after the first paint, as before.
- **Fonts.** A first version used Noto Sans JP via `next/font` (not preloaded, unicode-range slices): Japanese pages then downloaded 17–31 font files, **388–666 KiB** per page (/dm 388, /channel 560, /start 567, /board-meeting 666), and its 128 `@font-face` rules added about 96 KB of render-blocking CSS, which moved mobile LCP on every page by about 300 ms. Requesting only weights 400 and 700 changed nothing (Google serves the same variable-font slices). Japanese now uses the system font stack (Hiragino, Yu Gothic, Meiryo, Noto Sans CJK): **0 KiB** of Japanese fonts, and every page in either language loads exactly one font file (Outfit, 31 KiB; before: Space Grotesk + Space Mono, about 42 KiB). Tradeoff: Japanese glyphs look slightly different per OS.
- Accessibility, best practices and SEO are 100 on every page before and after. axe (`npm run test:a11y`): 26 / 26, 0 violations.

## Round 16: light theme with one indigo accent (before vs after)

Light grey page, white panels, one indigo accent (after Microsoft Teams), Noto Sans (self-hosted by `next/font`, Latin subset preloaded) instead of Outfit for Latin text, Japanese still on the system font. Fine print folded behind small "i" notes, the sidebar team list folded by default, roster cards without the duplicate name line.

**Method.** Same as round 15: `ui/scripts/lighthouse-mobile.mjs` (Lighthouse 13.8.0), the `main` build (before) and this branch (after), both `DEMO_MODE=true` production builds served side by side and measured round-robin with the calibration page, pinned to the six performance cores (`start /affinity FFF`). Other local processes were running; CPU load before each round is listed.

### Mobile (`node scripts/lighthouse-mobile.mjs teams-mobile2 - 7 <main checkout>`, 7 rounds)

| Page | Perf before (min–max) | Perf after (min–max) | TBT median before → after (ms) | LCP median before → after (ms) | CLS after | Transfer before → after (KiB) | A11y / BP / SEO after |
|---|---|---|---|---|---|---|---|
| /start | 100 (93–100) | 100 (91–100) | 55 → 56 | 787 → 787 | 0 | 300 → 293 | 100 / 100 / 100 |
| /board-meeting | 99 (88–100) | 99 (93–100) | 110 → 136 | 815 → 808 | 0 | 370 → 360 | 100 / 100 / 100 |
| /channels/maple-bakery | 95 (85–99) | 98 (90–99) | 259 → 173 | 762 → 761 | 0.001 | 364 → 354 | 100 / 100 / 100 |
| /dm/Morgan | 99 (90–100) | 99 (92–100) | 133 → 112 | 772 → 769 | 0 | 354 → 349 | 100 / 100 / 100 |

Calibration page: perf 100, LCP 680 ms. CPU load before each round: 26.1 %, 24.9 %, 26.4 %, 19.7 %, 8.3 %, 19.2 %, 26.8 %; benchmark index median 2947.5 (range 705–3357 on the calibration page).

A first 5-round run (`teams-mobile`, CPU load 20.3–27.4 %) had /board-meeting at 97 → 94 and /dm/Morgan at 98 → 97, with the after runs of /board-meeting landing on lower benchmark-index rounds (median 2288 vs 2438.5). A layout-cost probe (CDP `Performance.getMetrics`, 4x CPU throttle, 6 alternating loads, with and without the web font) showed no consistent layout or style difference between the builds, so the run was repeated with 7 rounds (above); there every median is equal or higher than `main`. In the first run /start (98 → 99) and /channels/maple-bakery (91 → 94) were higher.

### Desktop (`LH_PRESET=desktop`, 5 rounds)

| Page | Perf before (min–max) | Perf after (min–max) | TBT median before → after (ms) | LCP median before → after (ms) | CLS after | Transfer before → after (KiB) | A11y / BP / SEO after |
|---|---|---|---|---|---|---|---|
| /start | 100 (100–100) | 100 (100–100) | 0 → 0 | 212 → 219 | 0 | 307 → 293 | 100 / 100 / 100 |
| /board-meeting | 100 (100–100) | 100 (100–100) | 0 → 0 | 215 → 214 | 0 | 377 → 360 | 100 / 100 / 100 |
| /channels/maple-bakery | 99 (99–99) | 99 (99–100) | 0 → 0 | 893 → 870 | 0.001 | 371 → 354 | 100 / 100 / 100 |
| /dm/Morgan | 100 (100–100) | 100 (100–100) | 0 → 0 | 218 → 227 | 0 | 360 → 349 | 100 / 100 / 100 |

Calibration page: perf 100, LCP 184 ms. CPU load before each round: 25.6 %, 19.1 %, 23.7 %, 18.9 %, 22.6 %; benchmark index median 2390 (range 2027.5–2592.5).

- **Font.** Every page loads one font file: Noto Sans Latin, 36.8 KB transferred (Outfit before: 33.1 KB). Japanese still uses the system font, 0 KiB. The page transfer is 5–17 KiB smaller (less text and markup: folded notes and team list, no duplicate name line on roster cards).
- **Contrast.** Accent-coloured text uses `#4f52b2` (one step darker than the `#5b5fc7` fill) so it stays at least 4.5:1 on the 10 % accent tint of the active sidebar item and pills; axe (`npm run test:a11y`): 26 / 26, 0 serious or critical violations in EN and JA.

## Round 16b: polish — expense table, collapsed reply JSON, escalation colour (before vs after)

The Finance staff run gets a per-expense table and its verbatim reply JSON moves behind a button; the sidebar fetches `/api/escalations` (one more small GET) to colour the escalation links only while items are open.

**Method.** Same as above: `main` at `e5347d5` (before) and this branch (after), both `DEMO_MODE=true` production builds, side by side, round-robin with the calibration page, pinned to the six performance cores (`cmd /c "start /b /wait /affinity FFF node scripts/lighthouse-mobile.mjs r16-polish - 5 <main checkout>/ui"`), 5 rounds, medians. Other local processes were running: CPU load before each round 21.7 %, 24.1 %, 10.7 %, 24.6 %, 26.0 %; benchmark index on the calibration page median 1378.5 (range 991.5–2596.5).

### Mobile

| Page | Perf before (min–max) | Perf after (min–max) | TBT median before → after (ms) | LCP median before → after (ms) | CLS after | Transfer before → after (KiB) | A11y / BP / SEO after |
|---|---|---|---|---|---|---|---|
| /start | 96 (86–100) | 98 (86–99) | 211 → 175 | 822 → 892 | 0 | 293 → 294 | 100 / 100 / 100 |
| /board-meeting | 99 (96–100) | 99 (98–100) | 121 → 123 | 836 → 814 | 0 | 360 → 363 | 100 / 100 / 100 |
| /channels/maple-bakery | 95 (93–97) | 96 (94–97) | 251 → 227 | 765 → 782 | 0.001 | 354 → 356 | 100 / 100 / 100 |
| /dm/Morgan | 98 (93–99) | 99 (97–99) | 156 → 149 | 763 → 762 | 0 | 349 → 351 | 100 / 100 / 100 |

Every performance median is equal to or higher than `main`; the differences are within run-to-run noise on this machine (the /start runs of this branch landed on lower benchmark-index rounds, median 1585.5 vs 1901.5, which explains its higher LCP). Transfer is 1–3 KiB larger (the expense rows in the demo data and the sidebar's escalation request). axe (`npm run test:a11y`): 26 / 26, 0 serious or critical violations in EN and JA.
