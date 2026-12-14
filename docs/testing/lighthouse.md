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

- **/board-meeting mobile LCP ≈ 3 s**: the page is a client component that renders its content only after hydration + fetch.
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

Outfit (Latin) + Noto Sans JP (Japanese, `preload: false`, unicode-range slices), rounded cards / pill buttons, sentence-case labels, a single "Demo" badge instead of the full-width banner.
Lighthouse 13.8.0, headless Chrome, local `DEMO_MODE=true` production builds of `main` (before) and `round15/friendly-design` (after) served side by side; 3 runs per page and preset, alternating before / after. CPU load at the start: about 5 % average on 20 logical processors (other local dev servers idle in the background).

| Preset | Page | Perf runs before | Perf runs after | Perf median | A11y | BP | SEO | LCP median (ms) | TBT median (ms) | CLS median | Transfer median (KiB) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| desktop | /start | 100, 100, 100 | 100, 100, 100 | 100 → 100 | 100 → 100 | 100 → 100 | 100 → 100 | 209 → 251 | 0 → 0 | 0.000 → 0.000 | 356 → 376 |
| desktop | /board-meeting | 99, 100, 100 | 99, 99, 99 | 100 → 99 | 100 → 100 | 100 → 100 | 100 → 100 | 784 → 899 | 0 → 0 | 0.000 → 0.000 | 389 → 409 |
| desktop | /channels/maple-bakery | 99, 99, 99 | 99, 99, 99 | 99 → 99 | 100 → 100 | 100 → 100 | 100 → 100 | 867 → 968 | 0 → 3 | 0.001 → 0.001 | 409 → 428 |
| desktop | /dm/Morgan | 100, 100, 100 | 100, 100, 100 | 100 → 100 | 100 → 100 | 100 → 100 | 100 → 100 | 209 → 250 | 0 → 0 | 0.000 → 0.000 | 397 → 418 |
| mobile | /start | 100, 100, 93 | 99, 99, 99 | 100 → 99 | 100 → 100 | 100 → 100 | 100 → 100 | 758 → 1058 | 84 → 94 | 0.000 → 0.000 | 349 → 366 |
| mobile | /board-meeting | 89, 84, 91 | 79, 78, 80 | 89 → 79 | 100 → 100 | 100 → 100 | 100 → 100 | 3656 → 3970 | 128 → 347 | 0.000 → 0.000 | 381 → 401 |
| mobile | /channels/maple-bakery | 94, 100, 99 | 99, 100, 99 | 99 → 99 | 100 → 100 | 100 → 100 | 100 → 100 | 758 → 1058 | 100 → 105 | 0.001 → 0.001 | 402 → 421 |
| mobile | /dm/Morgan | 100, 100, 100 | 100, 100, 100 | 100 → 100 | 100 → 100 | 100 → 100 | 100 → 100 | 757 → 1057 | 70 → 64 | 0.000 → 0.000 | 392 → 413 |

- Accessibility, best practices and SEO stay at 100 on every page. axe (`npm run test:a11y`): 26 / 26 pass before and after, 0 violations.
- Fonts on English pages: one Outfit file (31 KiB) instead of Space Grotesk + Space Mono (about 42 KiB). The "日本語" toggle label and the replay check marks use the system font / an SVG icon so English pages never pull a Noto Sans JP slice.
- Fonts on Japanese pages: Noto Sans JP is downloaded per unicode-range slice, 17 to 31 files (about 390 to 670 KiB) depending on the page. Before, Japanese used the system font, so this is a new cost that only Japanese readers pay; slices are cached after the first page.
- The DM header (agent name) is now rendered on the server, so the DM LCP stays the header instead of a client-rendered empty state.
- **Known regression: /board-meeting on the mobile preset, 89 → 79.** The page is still client-rendered after hydration + fetch (see "Remaining" above); the main-thread work grew (style/layout about +400 ms, script evaluation about +400 ms per run), which shows up as TBT 128 → 347 ms. Mobile LCP on the other pages also moves by about 300 ms (still 99-100). Server-rendering the board-meeting transcript remains the recommended fix.
