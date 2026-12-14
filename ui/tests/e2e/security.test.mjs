// Non-functional: security (NF-1xx) — response headers, CSP actually enforced without breaking
// the app, clickjacking protection, no secrets in the client bundle, no stack traces in API
// errors, and the production dependency audit.
//
//   Local (after `DEMO_MODE=true npm run build`):  npm run test:security
//   Against a deployment:  E2E_BASE_URL=https://<host> [VERCEL_BYPASS_TOKEN=...] npm run test:security
//   SKIP_AUDIT=1        skip NF-108 (`npm audit --omit=dev`, needs network).
//   AUDIT_LEVEL=high    lowest advisory severity that fails NF-108 (default: high).
//   AUDIT_ALLOW=a,b     packages whose advisories are accepted for now (default: next,postcss,sharp —
//                       they are fixed only by upgrading Next 16.1.6 → ≥16.5.1, tracked as a separate task;
//                       set AUDIT_ALLOW= (empty) to see them fail).
// Other env vars (E2E_PORT, E2E_BROWSER_CHANNEL, E2E_BROWSER_PATH, E2E_HEADED): see tests/e2e/helpers.mjs.
// NF-104 scans the local build output (.next/static), so run `npm run build` first; it is skipped
// when there is no local build.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { BASE, PAGES, appFetch, closeAll, launchBrowser, newPage, open, startServer, stopServer } from "./helpers.mjs";

let browser;
before(async () => { await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await stopServer(); });

const EXPECTED = {
  "x-content-type-options": /^nosniff$/,
  "x-frame-options": /^DENY$/,
  "referrer-policy": /^strict-origin-when-cross-origin$/,
  "permissions-policy": /camera=\(\).*microphone=\(\).*geolocation=\(\)/,
  "content-security-policy": /frame-ancestors 'none'/,
  "cross-origin-opener-policy": /^same-origin$/,
};

test("NF-101 security headers are sent on pages, API routes and static assets", async () => {
  const html = await (await appFetch("/channels/general")).text();
  const asset = html.match(/\/_next\/static\/[^"']+\.js/)?.[0];
  for (const p of [...PAGES, "/api/roster", "/api/channels", "/no-such-page", ...(asset ? [asset] : [])]) {
    const res = await appFetch(p, { redirect: "manual" });
    for (const [h, re] of Object.entries(EXPECTED)) {
      assert.match(res.headers.get(h) || "", re, `${p}: ${h}`);
    }
  }
});

test("NF-102 the framework is not advertised (no X-Powered-By)", async () => {
  for (const p of ["/channels/general", "/api/roster", "/no-such-page"]) {
    assert.equal((await appFetch(p)).headers.get("x-powered-by"), null, p);
  }
});

test("NF-103 the CSP is strict where it matters and does not break any page", async () => {
  const csp = (await appFetch("/roster")).headers.get("content-security-policy");
  const dir = Object.fromEntries(csp.split(";").map(s => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(dir["default-src"], ["'self'"]);
  assert.deepEqual(dir["object-src"], ["'none'"]);
  assert.deepEqual(dir["frame-ancestors"], ["'none'"]);
  assert.deepEqual(dir["base-uri"], ["'self'"]);
  assert.ok(!dir["script-src"].includes("'unsafe-eval'"), "no unsafe-eval in production");
  assert.ok(!dir["connect-src"].some(s => s.includes("*")), "connect-src is not a wildcard");

  const page = await newPage(browser);
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", e => window.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  for (const p of PAGES) {
    await open(page, p);
    assert.deepEqual(await page.evaluate(() => window.__cspViolations), [], p);
    assert.ok(await page.locator("h1").count(), `${p} rendered`);
  }
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("NF-105 the app refuses to be framed (clickjacking)", async () => {
  const page = await newPage(browser);
  await page.setContent(`<iframe id="f" src="${BASE}/channels/general" width="800" height="600"></iframe>`);
  await page.waitForTimeout(2000);
  const framed = page.frames().find(f => f !== page.mainFrame());
  const rendered = framed ? await framed.evaluate(() => !!document.querySelector("#app-sidebar")).catch(() => false) : false;
  assert.equal(rendered, false, "the app must not render inside a cross-origin frame");
  await closeAll(page);
});

test("NF-104 no secrets or private data in the client bundle (.next/static)", { skip: !fs.existsSync(".next/static") && "no local build" }, () => {
  const PATTERNS = [
    [/sk-ant-[A-Za-z0-9_-]{10,}/, "Anthropic API key"],
    [/ANTHROPIC_API_KEY/, "API key env name"],
    [/sk-[A-Za-z0-9]{32,}/, "OpenAI-style key"],
    [/api[_-]?key\s*[=:]\s*["'][A-Za-z0-9_-]{12,}/i, "inline api_key"],
    [/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, "private key"],
    [/AKIA[0-9A-Z]{16}/, "AWS access key"],
    [/gh[pousr]_[A-Za-z0-9]{30,}/, "GitHub token"],
    [/xox[baprs]-[A-Za-z0-9-]{10,}/, "Slack token"],
    [/VERCEL_BYPASS|x-vercel-protection-bypass/i, "Vercel bypass secret"],
    [/[A-Za-z]:\\\\Users\\\\|\/home\/runner\/|\/Users\/[a-z]+\//, "absolute local path"],
  ];
  // Real-looking e-mail addresses (examples / placeholders are fine).
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(com|net|org|io|jp|co|dev|app)\b/g;
  const EMAIL_OK = /@(example\.(com|org|net)|sentry\.io|anthropic\.com|vercel\.com|test\.com|types\.|react\.dev)/i;
  const hits = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { walk(f); continue; }
      if (!/\.(js|css|html|json|txt|map)$/.test(e.name)) continue;
      const text = fs.readFileSync(f, "utf8");
      for (const [re, what] of PATTERNS) if (re.test(text)) hits.push(`${what}: ${f}`);
      for (const m of text.match(EMAIL) || []) if (!EMAIL_OK.test(m)) hits.push(`e-mail ${m}: ${f}`);
    }
  };
  walk(".next/static");
  assert.deepEqual(hits, []);
});

test("NF-106 API errors do not leak stack traces or file system paths", async () => {
  for (const [method, p] of [
    ["GET", "/api/channels/..%2F..%2Fetc"], ["GET", "/api/channels/does-not-exist"], ["GET", "/api/dm/..%2F..%2Fx"],
    ["POST", "/api/channels"], ["GET", "/api/projects/%00/chat"],
  ]) {
    const res = await appFetch(p, { method, headers: { "Content-Type": "application/json" }, body: method === "POST" ? "{not json" : undefined });
    const body = await res.text();
    assert.ok(res.status < 500, `${method} ${p} → ${res.status}`);
    assert.doesNotMatch(body, /at .+\.(js|ts):\d+|[A-Za-z]:\\|\/home\/|node_modules|ENOENT/, `${method} ${p} leaks internals: ${body.slice(0, 200)}`);
  }
});

test("NF-107 the demo never exposes an AI key or calls a model (write/agent routes are 403)", async () => {
  for (const p of ["/api/dispatch", "/api/proactive", "/api/pdca", "/api/board-meeting"]) {
    const res = await appFetch(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.ok([403, 405].includes(res.status), `${p} → ${res.status}`);
  }
  const state = await (await appFetch("/api/state")).text();
  assert.doesNotMatch(state, /sk-ant-|ANTHROPIC_API_KEY/);
});

test("NF-108 `npm audit --omit=dev` reports no high/critical advisories in production dependencies",
  { skip: process.env.SKIP_AUDIT === "1" && "SKIP_AUDIT=1" }, t => {
    let out;
    try {
      out = execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["audit", "--omit=dev", "--json"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], shell: process.platform === "win32", timeout: 120_000 });
    } catch (e) {
      out = e.stdout; // npm audit exits non-zero when it finds anything
    }
    let report;
    try { report = JSON.parse(out); } catch { t.skip("npm audit unavailable (offline?)"); return; }
    if (report.error) { t.skip(`npm audit error: ${report.error.summary || report.error.code}`); return; }
    const v = report.metadata?.vulnerabilities || {};
    t.diagnostic(`prod deps: ${JSON.stringify(v)}`);
    const order = ["info", "low", "moderate", "high", "critical"];
    const min = order.indexOf(process.env.AUDIT_LEVEL || "high");
    const allow = new Set((process.env.AUDIT_ALLOW ?? "next,postcss,sharp").split(",").map(s => s.trim()).filter(Boolean));
    const severe = Object.values(report.vulnerabilities || {}).filter(x => order.indexOf(x.severity) >= min);
    const accepted = severe.filter(x => allow.has(x.name));
    if (accepted.length) t.diagnostic(`accepted (AUDIT_ALLOW): ${accepted.map(x => `${x.name} (${x.severity})`).join(", ")}`);
    const names = severe.filter(x => !allow.has(x.name)).map(x => `${x.name} (${x.severity})`);
    assert.deepEqual(names, [], `fix with \`npm audit fix\` or an upgrade: ${names.join(", ")}`);
  });
