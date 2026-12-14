// System tests (ST-080 – ST-084) for the motion on the demo pages: the replay's thinking state and the
// CTO / CMO / CFO → COO hand-off, transitions within 300 ms, prefers-reduced-motion (final state at
// once, nothing animating), no layout shift on load, and chat history that does not animate on open.
// All content is fictional demo data; no AI is called.
//
//   Local (after `DEMO_MODE=true npm run build`):  node --test tests/e2e/motion.test.mjs
//   (also part of `npm run test:e2e` and `npm run test:system-all`)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { closeAll, launchBrowser, newPage, open, startServer, stopServer } from "./helpers.mjs";

let browser;
before(async () => { await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await stopServer(); });

const R = '[data-testid="board-replay"]';
const MAX_TRANSITION_MS = 300;

async function openReplay(page, query = "") {
  await open(page, `/board-meeting${query}`);
  await page.waitForSelector(R);
  // The animation features load lazily once the page is idle (MotionProvider).
  await page.waitForTimeout(1800);
}

/** Running animations inside the replay: [name, duration ms, iterations]. */
const replayAnimations = page => page.evaluate(sel => {
  const root = document.querySelector(sel);
  return document.getAnimations()
    .filter(a => a.playState === "running" && root.contains(a.effect?.target))
    .map(a => { const t = a.effect.getComputedTiming(); return [a.animationName || a.transitionProperty || "waapi", t.duration, t.iterations]; });
}, R);

test("ST-080 replay: thinking shows pulsing dots and a shimmer, then the answer fades in", { timeout: 60000 }, async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await openReplay(page);
  await page.click('[data-testid="replay-skip"]');
  await page.click('[data-testid="replay-skip"]'); // the three executives start thinking
  await page.click('[data-testid="replay-toggle"]'); // pause: they stay thinking
  assert.equal(await page.locator('[data-testid="thinking-dots"]').count(), 3);
  const names = (await replayAnimations(page)).map(a => a[0]);
  assert.ok(names.includes("vc-dot") && names.includes("vc-shimmer"), `ambient animations: ${names}`);
  // Every finite transition (not the ambient loops) ends within 300 ms.
  const finite = (await replayAnimations(page)).filter(a => Number.isFinite(a[2]));
  assert.ok(finite.every(a => a[1] <= MAX_TRANSITION_MS), JSON.stringify(finite));

  await page.click('[data-testid="replay-toggle"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="agent-card"] [data-testid="card-text"]'), null, { timeout: 8000 });
  await page.waitForTimeout(MAX_TRANSITION_MS + 50);
  assert.equal(await page.$eval('[data-testid="agent-card"] [data-testid="card-text"]', el => getComputedStyle(el).opacity), "1");
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-081 replay: the CTO / CMO / CFO answers visibly hand off to the COO, and the merged plan arrives within 300 ms", { timeout: 60000 }, async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await openReplay(page);
  const chips = () => page.$$eval('[data-testid="handoff-chip"]', els => els.map(e => e.dataset.state));
  assert.deepEqual(await chips(), ["pending", "pending", "pending"]);
  for (let i = 0; i < 3; i++) await page.click('[data-testid="replay-skip"]'); // to the COO's final stage
  // Sample the arriving plan card every frame from the moment it exists until it is fully in.
  const ms = await page.evaluate(() => new Promise(resolve => {
    const t0 = performance.now();
    const step = () => {
      const card = document.querySelector('[data-testid="final-plan"]')?.parentElement;
      const cs = card && getComputedStyle(card);
      if (cs && cs.opacity === "1" && (cs.transform === "none" || cs.transform === "matrix(1, 0, 0, 1, 0, 0)")) resolve(performance.now() - t0);
      else if (performance.now() - t0 > 2000) resolve(-1);
      else requestAnimationFrame(step);
    };
    step();
  }));
  assert.ok(ms >= 0 && ms <= MAX_TRANSITION_MS + 100, `plan card settled after ${Math.round(ms)} ms`);
  assert.deepEqual(await chips(), ["sent", "sent", "sent"]);
  assert.equal(await page.getAttribute('[data-testid="handoff"]', "data-flowing"), "true");
  assert.equal(await page.locator('[data-testid="agent-card"][data-handoff="sent"]').count(), 3);
  assert.deepEqual(await page.$$eval('[data-testid="merged-chip"]', els => els.map(e => e.textContent)), ["CTO", "CMO", "CFO"]);
  await page.click('[data-testid="replay-end"]');
  assert.equal(await page.getAttribute('[data-testid="handoff"]', "data-flowing"), null);
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-082 reduced motion: the finished meeting and hand-off at once, nothing animating, nothing translucent", async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  await openReplay(page, "?autoplay=1");
  assert.equal(await page.getAttribute(R, "data-status"), "done");
  assert.deepEqual(await page.$$eval('[data-testid="handoff-chip"]', els => els.map(e => e.dataset.state)), ["sent", "sent", "sent"]);
  assert.equal(await page.locator('[data-testid="thinking-dots"]').count(), 0);
  assert.deepEqual(await replayAnimations(page), []);
  const translucent = await page.$$eval(`${R} *`, els => els.filter(e => {
    const cs = getComputedStyle(e);
    // Disabled controls (Skip / End once finished) are dimmed on purpose; that is not motion.
    return Number(cs.opacity) > 0 && Number(cs.opacity) < 1 && e.getAttribute("aria-hidden") !== "true" && !e.closest(":disabled");
  }).map(e => e.dataset.testid || e.tagName));
  assert.deepEqual(translucent, []);
  // Restart in reduced motion shows the end again, still without motion.
  await page.click('[data-testid="replay-restart"]');
  assert.deepEqual(await replayAnimations(page), []);
  await closeAll(page);
});

test("ST-083 no layout shift: /start, /board-meeting, the replay's first seconds, a channel and a DM stay under CLS 0.01", { timeout: 120000 }, async () => {
  // The replay's thinking dots appear at 4 s (?autoplay=1): measured up to just before the agenda starts typing.
  // Channel / DM pages: the sidebar lists and the page header load after hydration; placeholder rows and
  // reserved header lines keep everything in place (desktop, where the sidebar is visible, and phone).
  const cases = [
    ...["/start", "/board-meeting", "/board-meeting?autoplay=1", "/channels/maple-bakery", "/dm/Morgan"].map(path => [path, { width: 1280, height: 900 }]),
    ["/channels/general", { width: 390, height: 844 }],
    ["/dm/Morgan", { width: 390, height: 844 }],
  ];
  for (const [path, viewport] of cases) {
    const page = await newPage(browser, { viewport });
    await page.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await open(page, path);
    await page.waitForTimeout(path.includes("autoplay") ? 5500 : 2500); // past the lazy motion chunk
    const cls = await page.evaluate(() => window.__cls);
    assert.ok(cls < 0.01, `${path} (${viewport.width} px): CLS ${cls}`);
    await closeAll(page);
  }
});

// The demo's DMs are empty and its channels get no new messages, so arrivals themselves are covered by
// the unit tests (UT-UI-209 – UT-UI-211); here: what a visitor opens must not move.
test("ST-084 channels: the history a channel opens with does not animate, and stays put across polls", { timeout: 60000 }, async () => {
  for (const path of ["/channels/maple-bakery", "/channels/general"]) {
    const page = await newPage(browser);
    await open(page, path);
    await page.waitForSelector('[data-testid="message-arrival"]');
    await page.waitForTimeout(3600); // one poll (3 s) after the features loaded
    const rows = await page.$$eval('[data-testid="message-arrival"]', els => els.map(e => [e.dataset.fresh ?? "", getComputedStyle(e).opacity, getComputedStyle(e).transform]));
    assert.ok(rows.length > 0, path);
    assert.ok(rows.every(([fresh, op, tf]) => fresh === "" && op === "1" && tf === "none"), `${path}: ${JSON.stringify(rows.slice(0, 3))}`);
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  }
});
