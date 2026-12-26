// Shared setup for the browser suites in tests/e2e (node:test + playwright-core).
//
// Environment variables (all optional):
//   E2E_BASE_URL          Test an already running app (local or deployed) instead of starting one.
//   E2E_PORT              Port for the self-started `next start` (default 3198). Needs a prior
//                         `DEMO_MODE=true npm run build`; the server always runs with DEMO_MODE=true.
//   E2E_BROWSER_CHANNEL   playwright-core channel: chrome (default), msedge, chromium, ...
//   E2E_BROWSER_PATH      Explicit browser executable (overrides the channel), e.g. /usr/bin/chromium.
//   E2E_HEADED=1          Show the browser window.
//   VERCEL_BYPASS_TOKEN   Sent as `x-vercel-protection-bypass` (+ set-bypass-cookie) for previews behind
//                         Vercel Deployment Protection. The suites never try to obtain one.
//
// No suite ever calls an AI API: the self-started server runs with DEMO_MODE=true and an empty
// ANTHROPIC_API_KEY, so every write / agent route answers 403 with a demo notice.
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

export const PORT = process.env.E2E_PORT || "3198";
export const BASE = (process.env.E2E_BASE_URL || `http://127.0.0.1:${PORT}`).replace(/\/$/, "");
export const BYPASS = process.env.VERCEL_BYPASS_TOKEN || "";
export const EXTRA_HEADERS = BYPASS
  ? { "x-vercel-protection-bypass": BYPASS, "x-vercel-set-bypass-cookie": "true" }
  : {};

/** Every page a visitor can reach in the demo. */
export const PAGES = [
  "/channels/general", "/channels/maple-bakery", "/channels/escalations", "/board-meeting", "/board-meeting/office",
  "/roster", "/escalations", "/projects", "/dm/Morgan", "/inbox", "/chat",
];

export const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1440, height: 900 },
};

let server = null;

/** True when the suite runs against the self-started local build (vs. E2E_BASE_URL). */
export const LOCAL = !process.env.E2E_BASE_URL;

/** Start `next start` (DEMO_MODE) unless E2E_BASE_URL points at a running app. */
export async function startServer() {
  if (process.env.E2E_BASE_URL) return;
  // Re-use a server that is already listening on the port (e.g. started by hand).
  if (await isUp()) return;
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT], {
    env: { ...process.env, DEMO_MODE: "true", ANTHROPIC_API_KEY: "" }, stdio: "ignore",
  });
  for (let i = 0; i < 120; i++) {
    if (await isUp()) return;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`next start did not come up on ${BASE} (did you run "DEMO_MODE=true npm run build"?)`);
}

async function isUp() {
  try { return (await fetch(`${BASE}/api/roster`, { headers: EXTRA_HEADERS })).ok; } catch { return false; }
}

export async function stopServer() {
  if (!server) return;
  const s = server; server = null;
  const exited = new Promise(r => s.once("exit", r));
  s.kill();
  await Promise.race([exited, new Promise(r => setTimeout(r, 5000))]);
}

export async function launchBrowser() {
  const opts = { headless: !process.env.E2E_HEADED };
  if (process.env.E2E_BROWSER_PATH) opts.executablePath = process.env.E2E_BROWSER_PATH;
  else opts.channel = process.env.E2E_BROWSER_CHANNEL || "chrome";
  return chromium.launch(opts);
}

/** Fetch from the app with the bypass header (if any). */
export function appFetch(path, init = {}) {
  return fetch(BASE + path, { ...init, headers: { ...EXTRA_HEADERS, ...(init.headers || {}) } });
}

/**
 * New page with problem tracking: console errors, uncaught exceptions, failed requests and
 * HTTP >= 400 responses. Expected noise (SSE 204 in demo, 403 demo answers we trigger on
 * purpose) is filtered out by `problems()`.
 */
export async function newPage(browser, { viewport = VIEWPORTS.desktop, lang, reducedMotion = "no-preference", deviceScaleFactor = 1, touch = false } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor, extraHTTPHeaders: EXTRA_HEADERS, reducedMotion, ...(touch ? { isMobile: true, hasTouch: true } : {}) });
  if (lang) await ctx.addInitScript(l => { try { localStorage.setItem("vc_lang", l); } catch { /* ignore */ } }, lang);
  const page = await ctx.newPage();
  const log = [];
  page.on("console", m => { if (m.type() === "error") log.push(`console: ${m.text()}`); });
  page.on("pageerror", e => log.push(`pageerror: ${e.message}`));
  page.on("requestfailed", r => {
    const err = r.failure()?.errorText || "";
    // Aborted requests happen when we navigate away mid-poll / close an EventSource: not a defect.
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(err)) return;
    log.push(`requestfailed: ${r.method()} ${r.url()} ${err}`);
  });
  page.on("response", r => {
    const s = r.status();
    if (s >= 400) log.push(`http ${s}: ${r.request().method()} ${r.url()}`);
  });
  page.problems = (allow = []) => log.filter(l =>
    !allow.some(a => (a instanceof RegExp ? a.test(l) : l.includes(a))) &&
    // The 403 a demo write returns (on purpose, in the blocked-write tests) is logged by Chrome
    // as a failed resource load; it is checked separately via the visible demo notice.
    !/status of 403|^http 403: (POST|PUT|PATCH|DELETE) /.test(l));
  page.clearProblems = () => { log.length = 0; };
  return page;
}

/** Navigate and wait until the client has hydrated and fetched its data. */
export async function open(page, path, { settle = 300 } = {}) {
  const res = await page.goto(BASE + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(settle); // let the stored language apply after hydration
  return res;
}

export const htmlLang = page => page.evaluate(() => document.documentElement.lang);

export async function closeAll(...pages) {
  for (const p of pages) await p?.context().close().catch(() => {});
}
