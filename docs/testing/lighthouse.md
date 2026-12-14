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
