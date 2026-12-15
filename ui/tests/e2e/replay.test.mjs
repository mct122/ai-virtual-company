// System tests (ST-07x, ST-085 – ST-090) + accessibility (NF-02x) for the board meeting replay (/board-meeting):
// autoplay, pause, skip, restart, "Ask the board" chips, EN + JA, mobile 390 px, reduced motion,
// axe-core while the replay is running, the two meetings recorded from real local-model runs, the
// rule-based route suggestion, and the Finance staff task recorded from a real local-model run.
// Everything else is fictional demo data; no AI is called.
//
//   Local (after `DEMO_MODE=true npm run build`):  node --test tests/e2e/replay.test.mjs
//   (also part of `npm run test:e2e` and `npm run test:system-all`)
// Environment: E2E_BASE_URL, E2E_PORT, E2E_BROWSER_CHANNEL, ... — see tests/e2e/helpers.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { VIEWPORTS, closeAll, launchBrowser, newPage, open, startServer, stopServer } from "./helpers.mjs";

let browser;
before(async () => { await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await stopServer(); });

const R = '[data-testid="board-replay"]';
const status = page => page.getAttribute(R, "data-status");
const stage = async page => Number(await page.getAttribute(R, "data-stage"));
const phases = page => page.$$eval('[data-testid="agent-card"]', els => els.map(e => e.dataset.phase));
const clock = page => page.innerText('[data-testid="replay-clock"]');
const live = page => page.textContent('[data-testid="replay-live"]');
const waitStage = (page, n, timeout = 30000) =>
  page.waitForFunction(n => Number(document.querySelector('[data-testid="board-replay"]')?.dataset.stage) >= n, n, { timeout });
const waitPhases = (page, fn, timeout = 30000) =>
  page.waitForFunction(fn, null, { timeout });

async function openReplay(page, query = "") {
  await open(page, `/board-meeting${query}`);
  await page.waitForSelector(R);
}

test("ST-070 ?autoplay=1 plays in English: steps advance, CTO/CMO/CFO overlap, every card reaches Done", { timeout: 90000 }, async () => {
  const page = await newPage(browser);
  await openReplay(page, "?autoplay=1");
  assert.equal(await status(page), "playing");
  assert.ok(await page.getByRole("button", { name: "Pause replay" }).isVisible());
  assert.ok(await page.getByText("Final plan appears here").isVisible());

  await waitStage(page, 1);
  assert.match(await live(page), /^Step 2 of 4: The COO sets the agenda/);
  assert.equal(await page.getAttribute('[data-testid="replay-step"][aria-current="step"]', "data-state"), "active");

  await waitStage(page, 2);
  assert.match(await live(page), /^Step 3 of 4: CTO, CMO and CFO answer in parallel/);
  // Staggered overlap: at some moment two cards are writing while another is still busy.
  await waitPhases(page, () => {
    const p = [...document.querySelectorAll('[data-testid="agent-card"]')].map(e => e.dataset.phase);
    return p.filter(x => x === "writing").length >= 2;
  });
  assert.ok((await page.getByText("Writing…").count()) >= 2);

  await waitPhases(page, () => [...document.querySelectorAll('[data-testid="agent-card"]')].every(e => e.dataset.phase === "done"), 40000);
  assert.deepEqual(await phases(page), ["done", "done", "done"]);
  // Skip the final typing to keep the suite short; the plan box is filled at the end.
  await page.getByRole("button", { name: "Skip to the end" }).click();
  assert.equal(await status(page), "done");
  assert.equal(await page.getAttribute('[data-testid="final-plan"]', "data-phase"), "done");
  assert.match(await page.innerText('[data-testid="final-plan"]'), /\[Decision\]/);
  assert.match(await live(page), /Replay finished/);
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-071 Pause stops progress, Play resumes, Skip jumps a step, Restart starts over", async () => {
  const page = await newPage(browser);
  await openReplay(page);
  assert.equal(await status(page), "idle");
  assert.equal(await clock(page), "0:00 / 1:00");
  await page.getByRole("button", { name: "Play replay" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Pause replay" }).click();
  assert.equal(await status(page), "paused");
  const t = await clock(page);
  await page.waitForTimeout(2000);
  assert.equal(await clock(page), t, "time does not move while paused");

  await page.getByRole("button", { name: "Skip to the next step" }).click();
  assert.equal(await stage(page), 1);
  await page.getByRole("button", { name: "Skip to the next step" }).click();
  assert.equal(await stage(page), 2);
  assert.equal(await status(page), "paused", "skip keeps the replay paused");
  assert.deepEqual(await phases(page), ["thinking", "thinking", "thinking"]);
  await page.getByRole("button", { name: "Play replay" }).click();
  assert.equal(await status(page), "playing");

  await page.getByRole("button", { name: "Restart replay" }).click();
  assert.equal(await stage(page), 0);
  assert.equal(await status(page), "playing");
  assert.ok(await page.getByText("Final plan appears here").isVisible());
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-072 an Ask-the-board chip plays its pre-written answer through the replay (no free-text box)", async () => {
  const page = await newPage(browser);
  await openReplay(page);
  assert.equal(await page.locator('[data-testid="ask-the-board"] textarea, [data-testid="ask-the-board"] input').count(), 0);
  assert.equal(await page.locator("main textarea").count(), 0, "no free-text send in the demo board view");
  assert.match(await page.textContent('[data-testid="ask-hint"]'), /takes any question/);

  const chip = page.getByRole("button", { name: "Hire a part-time designer?" });
  await chip.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="ceo-card"]')?.textContent?.includes("part-time designer"));
  assert.equal(await chip.getAttribute("aria-pressed"), "true");
  assert.equal(await status(page), "playing");
  assert.equal(await stage(page), 0);
  await page.getByRole("button", { name: "Skip to the end" }).click();
  const plan = await page.innerText('[data-testid="final-plan"]');
  assert.match(plan, /part-time designer on a fixed-term contract/);
  // The (closed) full transcript follows the chosen question too.
  assert.match(await page.textContent('[data-testid="full-transcript"]'), /Should we hire one part-time designer/);

  await page.getByRole("button", { name: "Cut costs by 10%" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="ceo-card"]')?.textContent?.includes("10%"));
  await page.getByRole("button", { name: "Reservation-site package (sample)" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="ceo-card"]')?.textContent?.includes("Maple Bakery"));
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-073 Japanese: replay labels, announcements, chips and the answer are in Japanese", async () => {
  const page = await newPage(browser, { lang: "ja" });
  await openReplay(page, "?autoplay=1");
  assert.ok(await page.getByRole("button", { name: "リプレイを一時停止" }).isVisible());
  assert.ok(await page.getByText("最終方針はここに表示されます").isVisible());
  assert.match(await live(page), /^ステップ 1\/4/);
  await page.getByRole("button", { name: "次へ進む" }).click();
  await page.getByRole("button", { name: "次へ進む" }).click();
  assert.equal(await stage(page), 2);
  assert.ok((await page.getByText("考え中").count()) >= 1);
  await page.getByRole("button", { name: "バンクーバー市場に進出" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="ceo-card"]')?.textContent?.includes("バンクーバー"));
  await page.getByRole("button", { name: "最後へ飛ばす" }).click();
  assert.match(await page.innerText('[data-testid="final-plan"]'), /【方針】バンクーバー/);
  assert.match(await live(page), /リプレイ終了/);
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-074 mobile 390 px: cards stack in one column and nothing overflows horizontally, during and after play", async () => {
  const page = await newPage(browser, { viewport: VIEWPORTS.mobile });
  await openReplay(page, "?autoplay=1");
  const overflow = () => page.evaluate(() => {
    const els = [document.documentElement, ...document.querySelectorAll('main [role="region"]:not([data-testid="staff-run-expenses-scroll"])')];
    return els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => `${e.tagName} ${e.scrollWidth}>${e.clientWidth}`);
  });
  await page.getByRole("button", { name: "Skip to the next step" }).click();
  await page.getByRole("button", { name: "Skip to the next step" }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="agent-card"]')].some(e => e.dataset.phase === "writing"), null, { timeout: 15000 });
  assert.deepEqual(await overflow(), [], "no horizontal overflow mid-play");
  await page.getByRole("button", { name: "Skip to the end" }).click();
  assert.deepEqual(await overflow(), [], "no horizontal overflow at the end");
  const boxes = await page.$$eval('[data-testid="agent-card"]', els => els.map(e => e.getBoundingClientRect()).map(r => ({ x: Math.round(r.x), y: r.y, w: r.width })));
  assert.equal(new Set(boxes.map(b => b.x)).size, 1, "cards share one column");
  assert.ok(boxes[0].y < boxes[1].y && boxes[1].y < boxes[2].y, "cards are stacked");
  for (const b of boxes) assert.ok(b.w <= 390, `card width ${b.w}`);
  for (const sel of ['[data-testid="replay-toggle"]', '[data-testid="replay-restart"]']) {
    const r = await page.locator(sel).boundingBox();
    assert.ok(r.x >= 0 && r.x + r.width <= 390, `${sel} fits the screen`);
  }
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-075 prefers-reduced-motion: the finished meeting is shown at once, without typing; controls stay", async () => {
  const page = await newPage(browser, { reducedMotion: "reduce" });
  await openReplay(page, "?autoplay=1");
  assert.equal(await status(page), "done");
  assert.deepEqual(await phases(page), ["done", "done", "done"]);
  assert.equal(await page.locator('[data-testid="thinking-skeleton"]').count(), 0);
  assert.match(await page.innerText('[data-testid="final-plan"]'), /\[Decision\]/);
  await page.getByRole("button", { name: "Restart replay" }).click();
  await page.waitForTimeout(500);
  assert.equal(await status(page), "done", "Restart shows the finished meeting again");
  await page.getByRole("button", { name: "Hire a part-time designer?" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="ceo-card"]')?.textContent?.includes("part-time designer"));
  assert.equal(await status(page), "done");
  assert.match(await page.innerText('[data-testid="final-plan"]'), /fixed-term contract/);
  await closeAll(page);
});

test("ST-076 keyboard: the replay controls and chips are reachable with Tab and work with Enter / Space", async () => {
  const page = await newPage(browser);
  await openReplay(page);
  const toggle = page.locator('[data-testid="replay-toggle"]');
  await toggle.focus();
  await page.keyboard.press("Space");
  assert.equal(await status(page), "playing");
  assert.equal(await toggle.getAttribute("aria-label"), "Pause replay");
  await page.keyboard.press("Enter");
  assert.equal(await status(page), "paused");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), "replay-skip");
  await page.keyboard.press("Enter");
  assert.equal(await stage(page), 1);
  // The full transcript stays readable without watching the replay.
  await page.locator('[data-testid="full-transcript"] summary').focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.getAttribute('[data-testid="full-transcript"]', "open"), "");
  assert.match(await page.innerText('[data-testid="full-transcript"]'), /Final decision/i);
  await closeAll(page);
});

async function axe(page) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  return r.violations.filter(v => ["serious", "critical"].includes(v.impact))
    .map(v => `${v.impact} ${v.id}: ${v.help} → ${v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")}`);
}

for (const [id, lang] of [["NF-020", "en"], ["NF-021", "ja"]]) {
  test(`${id} axe mid-play in ${lang.toUpperCase()} (parallel stage, cards thinking / writing): no serious/critical violations`, async () => {
    const page = await newPage(browser, { lang });
    await openReplay(page, "?autoplay=1");
    await page.locator('[data-testid="replay-skip"]').click();
    await page.locator('[data-testid="replay-skip"]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="agent-card"]')].some(e => e.dataset.phase === "writing"), null, { timeout: 15000 });
    await page.locator('[data-testid="replay-toggle"]').click(); // pause so the DOM is stable for axe
    assert.deepEqual(await axe(page), []);
    await page.locator('[data-testid="replay-end"]').click();
    assert.deepEqual(await axe(page), [], "finished state");
    await closeAll(page);
  });
}

// Auto-scroll (owner request): at 1280 × 800 the executive cards and then the final plan come into
// view without the user scrolling; manual scrolling wins; reduced motion never scrolls.
const topOf = (page, sel) => page.$eval(sel, el => Math.round(el.getBoundingClientRect().top));
const inView = async (page, sel) => { const t = await topOf(page, sel); return t >= 0 && t < 800; };

for (const lang of ["en", "ja"]) {
  test(`ST-077 auto-scroll at 1280×800 (${lang.toUpperCase()}): executive cards, then the final plan, come into view by themselves; focus stays put`, { timeout: 90000 }, async () => {
    const page = await newPage(browser, { viewport: { width: 1280, height: 800 }, lang });
    await openReplay(page, "?autoplay=1");
    assert.equal(await inView(page, '[data-testid="parallel-cards"]'), false, "cards start below the fold");
    const focusBefore = await page.evaluate(() => document.activeElement?.tagName);
    await waitStage(page, 2);
    await page.waitForFunction(() => { const t = document.querySelector('[data-testid="parallel-cards"]').getBoundingClientRect().top; return t >= 0 && t < 800; }, null, { timeout: 5000 });
    await waitStage(page, 3, 40000);
    await page.waitForFunction(() => { const t = document.querySelector('[data-testid="final-plan"]').getBoundingClientRect().top; return t >= 0 && t < 800; }, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), focusBefore);
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });
}

test("ST-078 auto-scroll stops once the user scrolls during playback", { timeout: 60000 }, async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 800 } });
  await openReplay(page, "?autoplay=1");
  // The page's own scroll container (the typed agenda grows, so compare scroll offsets, not element tops).
  const scrollTop = () => page.evaluate(() => { const el = document.querySelector('[data-testid="board-replay"]').closest('[role="region"]'); return Math.round(el.scrollTop); });
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 120); // the user takes over
  await page.waitForTimeout(1200); // let the wheel scroll settle
  const before = await scrollTop();
  assert.ok(before > 0, "the wheel scrolled the page");
  await waitStage(page, 2);
  await page.waitForTimeout(1500);
  const after = await scrollTop();
  assert.equal(after, before, `page did not move by itself (before ${before}, after ${after})`);
  await closeAll(page);
});

test("ST-079 reduced motion: no auto-scroll, the page stays at the top", async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  await openReplay(page, "?autoplay=1");
  await page.waitForTimeout(1500);
  const y = await page.evaluate(() => [window.scrollY, ...[...document.querySelectorAll("main *")].filter(e => e.scrollTop > 0).map(e => e.scrollTop)]);
  assert.ok(y.every(v => v === 0), `scroll positions ${JSON.stringify(y)}`);
  await closeAll(page);
});

// Two real, unedited meetings (qwen2.5:7b-instruct via Ollama, 2026-12-14; built into the demo data from
// eval/local/ by scripts/build_demo_data.py) are offered next to the pre-written ones: the main run
// (1,500-token cap) first, then the first run (700-token cap), whose answers are partly cut off.
const REC = '[data-scenario="recorded-saas-costs"]';
const REC700 = '[data-scenario="recorded-saas-costs-cap700"]';
const recordedSteps = (page, id = "recorded-saas-costs") => page.evaluate(id =>
  fetch(`/api/board-meeting?scenario=${id}`).then(r => r.json()).then(m => m.steps.map(s => s.content_en)), id);

test("ST-085 the recorded meeting: labelled as a real run, real timing shown, every answer verbatim, WBS in the transcript", async () => {
  const page = await newPage(browser);
  await openReplay(page);
  assert.match(await page.innerText(REC), /Real run\s*Cut SaaS costs by 20% \(recorded · qwen2\.5 7B\)/);
  assert.match(await page.textContent('[data-testid="ask-hint"]'), /Real run chips replay recorded model runs, unedited/);
  assert.equal(await page.locator('[data-testid="recorded-note"]').count(), 0, "no note on the scripted sample");
  await page.click(REC);
  await page.waitForSelector('[data-testid="recorded-note"]');
  assert.equal(await page.getAttribute(REC, "aria-pressed"), "true");
  await page.getByText("About this data").click(); // the data note is folded behind an "i" line
  assert.ok(await page.getByText("Recorded from a real run on qwen2.5:7b-instruct (local, 2026-12-14) — unedited.").isVisible());
  assert.equal(await page.innerText('[data-testid="recorded-timing"]'),
    "The meeting took 21 min 32 s on a laptop CPU (Intel i7-1280P, no GPU): 6 model calls, 13,094 tokens. The replay is sped up to 1 minute.");
  assert.match(await page.innerText('[data-testid="recorded-note"]'), /capped at 1,500 tokens; the COO's final plan finished within it/);
  assert.match(await page.textContent('[data-testid="ceo-card"]'), /We want to cut our monthly SaaS tool costs by 20%/);
  await page.getByRole("button", { name: "Skip to the end" }).click();
  const steps = await recordedSteps(page);
  const text = sel => page.$$eval(`${sel} [data-testid="card-text"]`, els => els.map(e => e.textContent));
  assert.deepEqual(await text('[data-testid="agenda-card"]'), [steps[0]]);
  assert.deepEqual(await text('[data-testid="agent-card"]'), steps.slice(1, 4));
  assert.deepEqual(await text('[data-testid="final-plan"]'), [steps[4]]);
  assert.match(steps[4], /^### Final Execution Plan for Cost Reduction of SaaS Tools/);
  const transcript = await page.textContent('[data-testid="full-transcript"]');
  for (const s of steps) assert.ok(transcript.includes(s), "every step, the PM's WBS included, is in the full transcript");
  assert.match(transcript, /Daisuke Takahashi \(PM\)/);
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-086 the recorded meeting in Japanese on a 390 px phone: Japanese labels, original English text, no overflow", async () => {
  const page = await newPage(browser, { lang: "ja", viewport: VIEWPORTS.mobile });
  await openReplay(page);
  assert.match(await page.innerText(REC), /実録\s*SaaS の費用を 20% 削る/);
  await page.click(REC);
  await page.waitForSelector('[data-testid="recorded-note"]');
  await page.getByText("このデータについて").click();
  assert.ok(await page.getByText("qwen2.5:7b-instruct（ローカル、2026-12-14）による実際の実行の記録です。無編集。").isVisible());
  assert.match(await page.innerText('[data-testid="recorded-note"]'), /21 分 32 秒.*1 分に早送り[\s\S]*英語の原文[\s\S]*1,500 トークン/);
  await page.getByRole("button", { name: "最後へ飛ばす" }).click();
  const steps = await recordedSteps(page);
  assert.equal(await page.textContent('[data-testid="final-plan"] [data-testid="card-text"]'), steps[4]);
  const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main [role="region"]:not([data-testid="staff-run-expenses-scroll"])')]
    .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => `${e.tagName} ${e.scrollWidth}>${e.clientWidth}`));
  assert.deepEqual(overflow, []);
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-087 the first recording (700-token cap) is kept as a second, labelled option with its own timing and cut-off note", async () => {
  const page = await newPage(browser);
  await openReplay(page);
  const recorded = await page.$$eval('[data-recorded="true"]', els => els.map(e => e.dataset.scenario));
  assert.deepEqual(recorded, ["recorded-saas-costs", "recorded-saas-costs-cap700"], "the complete run comes first");
  assert.match(await page.innerText(REC700), /Real run\s*Cut SaaS costs by 20% \(first run · 700-token cap\)/);
  await page.click(REC700);
  await page.waitForSelector('[data-testid="recorded-note"]');
  assert.equal(await page.getAttribute(REC700, "aria-pressed"), "true");
  assert.equal(await page.innerText('[data-testid="recorded-timing"]'),
    "The meeting took 17 min 18 s on a laptop CPU (Intel i7-1280P, no GPU): 6 model calls, 10,355 tokens. The replay is sped up to 1 minute.");
  assert.match(await page.innerText('[data-testid="recorded-note"]'), /First run, 700-token cap — some answers cut off\./);
  await page.getByRole("button", { name: "Skip to the end" }).click();
  const steps = await recordedSteps(page, "recorded-saas-costs-cap700");
  assert.equal(await page.textContent('[data-testid="final-plan"] [data-testid="card-text"]'), steps[4]);
  assert.notEqual(steps[4], (await recordedSteps(page))[4], "a different recording from the main one");
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-088 route suggestion: shown for each instruction with its reasons (EN + JA), and the picked meeting plays anyway", async () => {
  const page = await newPage(browser);
  await openReplay(page);
  const hint = '[data-testid="route-hint"]';
  assert.equal(await page.getAttribute(hint, "data-route"), "board");
  assert.match(await page.innerText(hint), /Suggested route[\s\S]*Suggested: board meeting — mentions engineering and marketing \/ sales/);
  await page.click(REC);
  await page.waitForSelector('[data-testid="recorded-note"]');
  assert.equal(await page.getAttribute(hint, "data-route"), "single");
  assert.equal(await page.innerText('[data-testid="route-hint-text"]'), "Suggested: single answer — mentions finance; money (costs).");
  assert.match(await page.textContent(hint), /Your pick plays either way/); // folded "How this is chosen" note
  await page.waitForFunction(() => ["playing", "done"].includes(document.querySelector('[data-testid="board-replay"]')?.dataset.status));
  await page.click('[data-testid="language-toggle"] [data-lang="ja"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="route-hint-text"]')?.textContent?.startsWith("おすすめ: 1 回の回答"));
  assert.equal(await page.innerText('[data-testid="route-hint-text"]'), "おすすめ: 1 回の回答 — 関わる部門: 経理・予算。お金（costs）。");
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("NF-022 axe: the recorded meeting, finished, in EN and JA: no serious/critical violations", async () => {
  for (const lang of ["en", "ja"]) {
    const page = await newPage(browser, { lang });
    await openReplay(page);
    await page.click(REC);
    await page.waitForSelector('[data-testid="recorded-note"]');
    await page.locator('[data-testid="replay-end"]').click();
    assert.deepEqual(await axe(page), [], lang);
    await closeAll(page);
  }
});

test("NF-023 axe: the 700-token recording with its note and the route suggestion, finished, in EN and JA: no serious/critical violations", async () => {
  for (const lang of ["en", "ja"]) {
    const page = await newPage(browser, { lang });
    await openReplay(page);
    await page.click(REC700);
    await page.waitForSelector('[data-testid="recorded-note"]');
    await page.waitForSelector('[data-testid="route-hint"]');
    await page.locator('[data-testid="replay-end"]').click();
    assert.deepEqual(await axe(page), [], lang);
    await closeAll(page);
  }
});

// A routine staff task recorded from a real local-model run (eval/local-staff/2026-12-14T144313Z, built into
// board/staff-runs.json): shown under the replay, below the full transcript, so the screen above it is unchanged.
const STAFF = '[data-testid="staff-run"]';
const staffRun = page => page.evaluate(() => fetch("/api/board-meeting?staff=finance-expense-check").then(r => r.json()));

test("ST-089 the Finance staff run under the replay: labelled real run on the local model (not Claude), timing, verbatim reply, the code's figures", async () => {
  const page = await newPage(browser);
  await openReplay(page);
  await page.waitForSelector(STAFF);
  const run = await staffRun(page);
  const section = page.getByRole("region", { name: "Finance expense check (staff task)" });
  await section.scrollIntoViewIfNeeded();
  assert.ok(await section.isVisible());
  const text = await section.innerText();
  assert.match(text, /Real run\s*Staff task · finance expense check/);
  assert.equal(await page.innerText('[data-testid="staff-run-model"]'),
    "qwen2.5:7b-instruct (Ollama, local, not Claude) · Reese, Finance");
  assert.equal(await page.innerText('[data-testid="staff-run-timing"]'),
    "Run on 2026-12-14 on a laptop CPU (Intel i7-1280P, no GPU): 1 model call, 98.8 s of model time, 2,946 tokens. Shown as recorded.");
  // One row per expense: item, amount, the model's category, that category's verdict, the review flag.
  const items = await page.$$eval('[data-testid="staff-run-expenses"] tbody tr', trs => trs.map(t => [...t.children].map(c => c.textContent)));
  assert.equal(items.length, run.expenses.length);
  assert.deepEqual(items[0], ["1", "CloudNote team plan, monthly", "¥4,800", "Software", "Over budget", "No"]);
  assert.deepEqual(items[1], ["2", "Train tickets, client visit to Maple Bakery", "¥8,600", "Travel", "Within budget", "No"]);
  assert.deepEqual(items.map(r => r[3]), run.expenses.map(e => run.assigned[String(e.id)]));
  // The verbatim reply JSON is collapsed until its button is pressed.
  const toggle = page.getByRole("button", { name: "Model reply (verbatim JSON)" });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator('[data-testid="staff-run-reply"]').first().isVisible(), false);
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.ok(await page.locator('[data-testid="staff-run-reply"]').first().isVisible());
  assert.deepEqual(await page.$$eval('[data-testid="staff-run-reply"]', els => els.map(e => e.textContent)), run.replies);
  const rows = await page.$$eval('[data-testid="staff-run-table"] tbody tr', trs => trs.map(t => [...t.children].map(c => c.textContent)));
  assert.deepEqual(rows[0], ["Software", "¥30,000", "¥33,300", "Over budget", "¥3,300"]);
  assert.deepEqual(rows.map(r => r[3]), ["Over budget", "within budget", "Over budget", "Over budget"]);
  assert.equal(await page.innerText('[data-testid="staff-run-check"]'), "Uncategorized: 0. Input total ¥129,300 (reconciled by code).");
  // The Markdown report as the code wrote it is one click away.
  await page.getByText("Report text as produced (Markdown, by code)").click();
  assert.ok((await section.textContent()).includes(run.report));
  assert.equal(await page.getAttribute(`${STAFF} a`, "href"),
    "https://github.com/mct122/ai-virtual-company/blob/main/eval/local-staff/2026-12-14T144313Z/run.json");
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-090 the Finance staff run in Japanese on a 375 px phone: Japanese labels, the reply unchanged, only the expense table scrolls", async () => {
  const page = await newPage(browser, { lang: "ja", viewport: { width: 375, height: 812 } });
  await openReplay(page);
  await page.waitForSelector(STAFF);
  const run = await staffRun(page);
  await page.locator(STAFF).scrollIntoViewIfNeeded();
  assert.match(await page.innerText(STAFF), /実録\s*スタッフの作業 · 経費チェック[\s\S]*Claude ではありません[\s\S]*経費とモデルの分類[\s\S]*モデルの返答（JSON、原文のまま）[\s\S]*コードが計算した報告/);
  assert.match(await page.innerText('[data-testid="staff-run-timing"]'), /^2026-12-14 に ノート PC の CPU.* で実行: モデル呼び出し 1 回、モデルの時間 98.8 秒、2,946 トークン/);
  await page.getByRole("button", { name: "モデルの返答（JSON、原文のまま）" }).click();
  assert.equal(await page.textContent('[data-testid="staff-run-reply"]'), run.replies[0]);
  // The wide expense table scrolls inside its own focusable box; nothing else overflows.
  const scroller = '[data-testid="staff-run-expenses-scroll"]';
  const overflow = await page.evaluate(s => [document.documentElement, ...document.querySelectorAll('main [role="region"]:not([data-testid="staff-run-expenses-scroll"])'),
    ...document.querySelectorAll('[data-testid="staff-run"], [data-testid="staff-run"] pre, [data-testid="staff-run-table"]')]
    .filter(e => !e.matches(s) && e.scrollWidth > e.clientWidth + 1).map(e => `${e.tagName} ${e.scrollWidth}>${e.clientWidth}`), scroller);
  assert.deepEqual(overflow, []);
  const box = await page.$eval(scroller, e => ({ x: e.getBoundingClientRect().right, scrolls: e.scrollWidth > e.clientWidth, overflowX: getComputedStyle(e).overflowX }));
  assert.ok(box.x <= 375 && box.overflowX === "auto", JSON.stringify(box));
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-091 the Finance staff run's 'Needs review' box: the code's ±5% / uncategorized / low-confidence rule, nothing flagged for this recording, EN and JA", async () => {
  for (const lang of ["en", "ja"]) {
    const page = await newPage(browser, { lang });
    await openReplay(page);
    await page.waitForSelector(STAFF);
    const run = await staffRun(page);
    const box = page.locator('[data-testid="staff-run-review"]');
    await box.scrollIntoViewIfNeeded();
    assert.ok(await box.isVisible());
    const text = await box.innerText();
    if (lang === "en") {
      assert.match(text, /Needs review \(flagged by code\)[\s\S]*within ±5% of budget \(not ¥0 budgets\)/);
      assert.equal(await page.innerText('[data-testid="staff-run-review-none"]'), "Nothing flagged.");
      assert.match(await page.innerText('[data-testid="staff-run-review-noconf"]'), /Recorded before the prompt asked for a confidence mark/);
    } else {
      assert.match(text, /要確認（コードが判定）[\s\S]*±5% 以内/);
      assert.equal(await page.innerText('[data-testid="staff-run-review-none"]'), "印の付いたものはありません。");
    }
    assert.deepEqual([run.review.near_budget, run.review.uncategorized, run.review.low_confidence], [[], [], []]);
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  }
});

test("NF-024 axe: the board page with the Finance staff run (details opened), in EN and JA: no serious/critical violations", async () => {
  for (const lang of ["en", "ja"]) {
    const page = await newPage(browser, { lang });
    await openReplay(page);
    await page.waitForSelector(STAFF);
    for (const s of await page.locator(`${STAFF} summary`).all()) await s.click();
    await page.click('[data-testid="staff-run-reply-toggle"]');
    await page.waitForSelector('[data-testid="staff-run-review"]');
    assert.deepEqual(await axe(page), [], lang);
    await closeAll(page);
  }
});
