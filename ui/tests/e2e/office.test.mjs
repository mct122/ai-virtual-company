// System tests (ST-090 – ST-099) for the 3D office (/board-meeting/office): the scene draws on desktop
// and on a 390 px phone, the speaker strip and the status dots follow the replay, the Motion switch and
// prefers-reduced-motion show the finished meeting still, and the page links both ways with the card
// replay. A browser without WebGL gets the fallback notice instead (also accepted here, since CI
// machines may lack a GPU). All content is fictional demo data; no AI is called.
//
//   Local (after `DEMO_MODE=true npm run build`):  node --test tests/e2e/office.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { VIEWPORTS, closeAll, launchBrowser, newPage, open, startServer, stopServer } from "./helpers.mjs";

let browser;
before(async () => { await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await stopServer(); });

/** Wait until either the WebGL canvas or the no-WebGL fallback is on the page; returns which. */
async function sceneOrFallback(page) {
  await page.waitForFunction(() => document.querySelector('[data-testid="office-canvas"], [data-testid="office-fallback"]'), null, { timeout: 20000 });
  return (await page.locator('[data-testid="office-canvas"]').count()) ? "scene" : "fallback";
}

for (const [name, viewport] of [["desktop", VIEWPORTS.desktop], ["mobile", VIEWPORTS.mobile]]) {
  test(`ST-094 3D office (${name}): the scene fills the stage without widening the page`, { timeout: 60000 }, async () => {
    const page = await newPage(browser, { viewport });
    await open(page, "/board-meeting/office");
    const kind = await sceneOrFallback(page);
    const box = await page.locator('[data-testid="office-stage"]').boundingBox();
    assert.ok(box && box.width > 300 && box.height >= 380, JSON.stringify(box));
    if (kind === "scene") {
      const c = await page.locator('[data-testid="office-canvas"]').boundingBox();
      assert.ok(Math.abs(c.width - box.width) < 4, `canvas ${c.width} vs stage ${box.width}`);
      // Phones draw at most at 1.5x.
      const ratio = await page.$eval('[data-testid="office-canvas"]', el => el.width / el.getBoundingClientRect().width);
      assert.ok(ratio <= (name === "mobile" ? 1.51 : 2.01), `pixel ratio ${ratio}`);
    }
    if (kind === "scene" && name === "mobile") {
      // Phones: the speaker strip is under the scene, not over it.
      await page.click('[data-testid="office-end"]');
      await page.waitForSelector('[data-testid="office-speaker"][data-role="COO"][data-status="talking"]');
      assert.equal(await page.locator('[data-testid="office-stage"] [data-testid="office-strip"]').count(), 0);
      // The camera buttons are under the stage, not over the desks.
      const cam = await page.locator('[data-testid="office-camera"]').boundingBox();
      assert.ok(cam.y >= box.y + box.height, `camera buttons at ${cam.y}, stage ends at ${box.y + box.height}`);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `page is ${overflow}px wider than the screen`);
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });
}

test("ST-095 3D office: the speaker strip follows the replay (COO agenda, three in parallel, plan to the PM)", { timeout: 60000 }, async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await open(page, "/board-meeting/office");
  if (await sceneOrFallback(page) === "fallback") { await closeAll(page); return; }
  const shown = () => page.$$eval('[data-testid="office-speaker"]', els => els.filter(e => e.dataset.status === "talking" || e.dataset.status === "thinking").map(e => e.dataset.role));
  const stage = page.locator('[data-testid="office-stage"]');
  // Skip to the agenda with the replay paused, so it cannot move past step 1 on its own while a slow
  // runner is still catching up. Waits poll on a timer: a busy WebGL page can starve
  // requestAnimationFrame, Playwright's default polling.
  const until = (fn, arg, timeout) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);
  const status = () => stage.getAttribute("data-status");
  await until(() => document.querySelector('[data-testid="office-stage"]')?.dataset.status === "playing", null, 4000);
  for (let tries = 0; (await status()) === "playing" && tries < 4; tries++) {
    await page.click('[data-testid="office-toggle"]');
    await until(() => document.querySelector('[data-testid="office-stage"]')?.dataset.status !== "playing", null, 4000);
  }
  assert.notEqual(await status(), "playing");
  // A click that lands while the page is still busy can be lost: press again only while the step is still 0.
  for (let tries = 0; tries < 4; tries++) {
    if (await stage.getAttribute("data-stage") === "0") await page.click('[data-testid="office-skip"]');
    if (await until((v) => document.querySelector('[data-testid="office-stage"]')?.dataset.stage === v, "1", 6000)) break;
  }
  assert.equal(await stage.getAttribute("data-stage"), "1");
  // Play again, pressing until React reports "playing".
  for (let tries = 0; (await status()) !== "playing" && tries < 4; tries++) {
    await page.click('[data-testid="office-toggle"]');
    await until(() => document.querySelector('[data-testid="office-stage"]')?.dataset.status === "playing", null, 4000);
  }
  assert.equal(await stage.getAttribute("data-status"), "playing");
  await page.waitForFunction(() => document.querySelector('[data-testid="office-speaker"][data-role="COO"][data-status="talking"]'), null, { timeout: 15000, polling: 100 });
  await page.click('[data-testid="office-skip"]'); // parallel
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="office-speaker"]')].filter(e => /talking|thinking/.test(e.dataset.status)).length === 3, null, { timeout: 12000, polling: 100 });
  assert.deepEqual((await shown()).sort(), ["CFO", "CMO", "CTO"]);
  await page.click('[data-testid="office-end"]');
  await page.waitForTimeout(200);
  assert.deepEqual(await shown(), ["COO"]);
  // The 3D name tags carry the same status.
  assert.equal(await page.getAttribute('[data-testid="office-name"][data-role="COO"]', "data-status"), "talking");
  assert.equal(await page.getAttribute('[data-testid="office-name"][data-role="CFO"]', "data-status"), "listening");
  assert.equal(await stage.getAttribute("data-status"), "done");
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-096 3D office: Motion off and prefers-reduced-motion show the finished meeting still", { timeout: 60000 }, async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await open(page, "/board-meeting/office");
  await sceneOrFallback(page);
  await page.click('[data-testid="office-motion"]');
  const stage = page.locator('[data-testid="office-stage"]');
  assert.equal(await stage.getAttribute("data-still"), "true");
  assert.equal(await stage.getAttribute("data-status"), "done");
  assert.equal(await page.locator('[data-testid="office-toggle"]').isDisabled(), true);
  // Remembered on the next visit.
  await page.reload();
  await sceneOrFallback(page);
  assert.equal(await page.locator('[data-testid="office-motion"]').getAttribute("aria-checked"), "false");
  await page.click('[data-testid="office-motion"]'); // back on for the other tests
  await closeAll(page);

  const reduced = await newPage(browser, { viewport: VIEWPORTS.mobile, reducedMotion: "reduce" });
  await open(reduced, "/board-meeting/office");
  await sceneOrFallback(reduced);
  assert.equal(await reduced.locator('[data-testid="office-stage"]').getAttribute("data-still"), "true");
  assert.equal(await reduced.locator('[data-testid="office-motion"]').isDisabled(), true);
  assert.deepEqual(reduced.problems(), []);
  await closeAll(reduced);
});

test("ST-098 3D office: drag turns the camera, zoom and reset buttons, wheel without page scroll", { timeout: 60000 }, async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await open(page, "/board-meeting/office");
  if (await sceneOrFallback(page) === "fallback") {
    assert.equal(await page.locator('[data-testid="office-camera"]').count(), 0);
    await closeAll(page); return;
  }
  const host = page.locator('[data-testid="office-stage"] > div').first();
  const canvas = page.locator('[data-testid="office-canvas"]');
  for (const [id, name] of [["office-zoom-in", "Zoom in"], ["office-zoom-out", "Zoom out"], ["office-reset-view", "Reset the view"]]) {
    assert.equal(await page.locator(`[data-testid="${id}"]`).getAttribute("aria-label"), name);
  }
  assert.equal(await host.getAttribute("data-camera"), "auto");
  // One finger up and down still scrolls the page on a phone.
  assert.equal(await canvas.evaluate(el => el.style.touchAction), "pan-y");
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + 80, box.y + box.height - 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + box.height - 110, { steps: 8 });
  await page.mouse.up();
  assert.equal(await host.getAttribute("data-camera"), "moved");
  await page.click('[data-testid="office-reset-view"]');
  assert.equal(await host.getAttribute("data-camera"), "auto");
  await page.click('[data-testid="office-zoom-in"]');
  assert.equal(await host.getAttribute("data-camera"), "moved");
  await canvas.dblclick({ position: { x: 40, y: box.height - 40 } });
  assert.equal(await host.getAttribute("data-camera"), "auto");
  const scroll = await page.evaluate(() => window.scrollY);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);
  assert.equal(await host.getAttribute("data-camera"), "moved");
  assert.equal(await page.evaluate(() => window.scrollY), scroll);
  // The hint names the gestures of the device: the wheel with a mouse, a pinch on a touch phone (shown beside the buttons there).
  assert.equal(await page.locator('[data-testid="office-camera-hint"]').innerText(), "Drag to turn · scroll to zoom");
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
  const phone = await newPage(browser, { viewport: { width: 390, height: 844 }, touch: true });
  await open(phone, "/board-meeting/office");
  if (await sceneOrFallback(phone) === "scene") assert.equal(await phone.locator('[data-testid="office-camera-hint"]').innerText(), "Drag to turn · pinch to zoom");
  assert.deepEqual(phone.problems(), []);
  await closeAll(phone);
});

test("ST-097 3D office: linked from the board meeting page and back", { timeout: 60000 }, async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await open(page, "/board-meeting");
  await page.click('[data-testid="open-office"]');
  await page.waitForURL(/\/board-meeting\/office$/);
  await sceneOrFallback(page);
  await page.click('[data-testid="office-to-cards"]');
  await page.waitForURL(/\/board-meeting$/);
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-099 3D office: side meetings run in the glass rooms, read at a glance, are in the phone view, and a room can be shown in 3D", { timeout: 60000 }, async () => {
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await open(page, "/board-meeting/office");
  const kind = await sceneOrFallback(page);
  const rooms = page.locator('[data-testid="office-room"]');
  assert.deepEqual(await rooms.evaluateAll(els => els.map(e => e.getAttribute("data-room"))), ["board", "sprint", "campaign", "contract"]);
  assert.match(await page.textContent("#office-rooms-title"), /Meeting rooms · 4/);
  const line = page.locator('[data-room="sprint"] [data-testid="office-room-line"]');
  const first = await line.textContent();
  assert.match(first, /^(Alex|Drew|Blake): /);
  // The meeting moves on to its next line by itself while Motion is on.
  await page.waitForFunction((t) => document.querySelector('[data-room="sprint"] [data-testid="office-room-line"]')?.textContent !== t, first, { timeout: 8000 });
  if (kind === "scene") {
    // Eight people sit in the three rooms, each with a name tag; their desks keep an empty seat.
    assert.equal(await page.locator('[data-testid="office-room-person"]').count(), 8);
    // On a wide stage every room shows who is speaking and the start of the line under its name.
    const says = await page.locator('.office-tag--room [data-testid="office-room-say"]').evaluateAll(els => els.map(e => e.textContent));
    assert.equal(says.length, 3);
    for (const t of says) assert.match(t, /^\w+: \S/);
    const host = page.locator('[data-testid="office-stage"] > div').first();
    const show = page.locator('[data-room="campaign"] [data-testid="office-room-show"]');
    await show.click();
    assert.equal(await show.getAttribute("aria-pressed"), "true");
    assert.equal(await host.getAttribute("data-focus"), "campaign");
    assert.equal(await host.getAttribute("data-camera"), "moved");
    assert.equal(await page.locator('.office-room-line.on[data-room="campaign"]').count(), 1);
    // A focused room shows its full line, so the short one under its name is hidden.
    assert.equal(await page.locator('.office-tag--room[data-room="campaign"] [data-testid="office-room-say"]').isVisible(), false);
    await page.click('[data-testid="office-reset-view"]');
    assert.equal(await host.getAttribute("data-focus"), "");
    assert.equal(await show.getAttribute("aria-pressed"), "false");
  }
  if (kind === "scene") {
    // At a medium width each room name sits clear of the name tags in its room; the short line is left out for lack of room.
    const mid = await newPage(browser, { viewport: { width: 960, height: 700 } });
    await open(mid, "/board-meeting/office");
    await sceneOrFallback(mid);
    // Labels are laid out every few frames and settle over a few checks, so poll (a slow CI runner needs longer than a fixed wait).
    const roomClash = () => mid.evaluate(() => {
      const box = (e) => e.getBoundingClientRect();
      const hits = [];
      for (const t of document.querySelectorAll(".office-tag--room")) {
        const a = box(t);
        for (const n of document.querySelectorAll('[data-testid="office-room-person"]')) {
          if (n.offsetParent === null) continue;
          const b = box(n);
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) hits.push(`${t.textContent} / ${n.textContent}`);
        }
      }
      return hits;
    });
    const settle = async (check) => {
      let hits = await check();
      for (let i = 0; i < 25 && hits.length; i++) {
        await mid.waitForTimeout(200);
        hits = await check();
      }
      return hits;
    };
    const clash = await settle(roomClash);
    assert.deepEqual(clash, [], "room names clear of the room's name tags at 960 px");
    // The status key stays on one line (it would cover the bottom of the office on two).
    const keyH = await mid.locator('[data-testid="office-legend"]').evaluate(e => e.getBoundingClientRect().height);
    assert.ok(keyH < 40, `status key on one line at 960 px (${keyH}px)`);
    const tagClash = await settle(() => mid.evaluate(() => {
      const tags = [...document.querySelectorAll('[data-testid="office-room-person"]')].filter(n => n.offsetParent !== null);
      const hits = [];
      tags.forEach((n, i) => tags.slice(i + 1).forEach(m => {
        const a = n.getBoundingClientRect(), b = m.getBoundingClientRect();
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) hits.push(`${n.textContent} / ${m.textContent}`);
      }));
      return hits;
    }));
    assert.deepEqual(tagClash, [], "name tags in the rooms clear of each other at 960 px");
    // The board room's name, when shown, covers no desk name or executive name tag.
    const boardHits = await settle(() => mid.evaluate(() => {
      const t = document.querySelector('[data-testid="office-board-tag"]');
      if (!t || getComputedStyle(t).visibility === "hidden") return [];
      const a = t.getBoundingClientRect();
      return [...document.querySelectorAll(".office-tag:not(.office-tag--room), .office-name:not(.office-name--room)")].filter(n => n !== t && n.offsetParent !== null).filter(n => {
        const b = n.getBoundingClientRect();
        return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      }).map(n => n.textContent);
    }));
    assert.deepEqual(boardHits, [], "board room name clear of desk names and executive tags at 960 px");
    // Desk names step clear of the executives' name tags and of each other, and stay above the status key.
    const deskHits = await settle(() => mid.evaluate(() => {
      const shown = (sel) => [...document.querySelectorAll(sel)].filter(n => n.offsetParent !== null && getComputedStyle(n).visibility !== "hidden");
      const desks = shown('.office-tag:not(.office-tag--room):not([data-testid="office-board-tag"])');
      const others = [...desks, ...shown('.office-name:not(.office-name--room)')];
      const hits = [];
      for (const d of desks) {
        const a = d.getBoundingClientRect();
        for (const n of others) {
          if (n === d) continue;
          const b = n.getBoundingClientRect();
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) hits.push(`${d.textContent} / ${n.textContent}`);
        }
      }
      return hits;
    }));
    assert.deepEqual(deskHits, [], "desk names clear of executive tags and each other at 960 px");
    // Too tight to name everyone there: only who is talking in each room keeps a tag, as on phones.
    await mid.waitForFunction(() => document.querySelector('[data-roomtags]')?.dataset.roomtags === "talking", null, { polling: 100, timeout: 5000 });
    const midShown = await mid.locator('[data-testid="office-room-person"]').evaluateAll(els => els.filter(e => e.offsetParent !== null).map(e => e.dataset.status));
    assert.ok(midShown.length >= 1 && midShown.every(s => s === "talking"), `only speakers named at 960 px: ${midShown}`);
    assert.equal(await mid.locator('[data-testid="office-room-say"]').first().isVisible(), false);
    assert.deepEqual(mid.problems(), []);
    await closeAll(mid);
    // On a phone the three rooms are in the default view: their names sit inside the stage, with only the speaker's tag shown.
    const phone = await newPage(browser, { viewport: { width: 390, height: 844 } });
    await open(phone, "/board-meeting/office");
    await sceneOrFallback(phone);
    await phone.waitForTimeout(800);
    const stage = await phone.locator('[data-testid="office-stage"]').boundingBox();
    const titles = await phone.locator(".office-tag--room").evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()));
    assert.equal(titles.length, 3);
    for (const t of titles) assert.ok(t.left >= stage.x && t.right <= stage.x + stage.width && t.top >= stage.y && t.bottom <= stage.y + stage.height, "room name inside the phone stage");
    const shown = await phone.locator('[data-testid="office-room-person"]').evaluateAll(els => els.filter(e => getComputedStyle(e).display !== "none").map(e => e.dataset.status));
    assert.deepEqual(shown, ["talking", "talking", "talking"]);
    assert.deepEqual(phone.problems(), []);
    await closeAll(phone);
  }
  await page.locator('[data-lang="ja"]').first().click();
  await page.waitForFunction(() => document.querySelector("#office-rooms-title")?.textContent?.includes("会議室 · 4"));
  assert.match(await page.textContent('[data-room="sprint"]'), /スプリント計画/);
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});
