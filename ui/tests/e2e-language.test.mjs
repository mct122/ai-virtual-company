// End-to-end check of the JA/EN switch in a real browser (Google Chrome via playwright-core).
//
//   Local (after `DEMO_MODE=true npm run build`):  npm run test:e2e
//   Against a deployment:  E2E_BASE_URL=https://<preview>.vercel.app npm run test:e2e
//   Screenshots:           E2E_SCREENSHOTS=../docs/images npm run test:e2e
//   Other browser:         E2E_BROWSER_CHANNEL=msedge npm run test:e2e
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { chromium } from "playwright-core";

const PORT = process.env.E2E_PORT || "3198";
const BASE = (process.env.E2E_BASE_URL || `http://127.0.0.1:${PORT}`).replace(/\/$/, "");
const SHOTS = process.env.E2E_SCREENSHOTS;
const JA = /[぀-ヿ㐀-鿿]/;

// Every page a visitor can reach in the demo.
const PAGES = [
  "/channels/general", "/channels/maple-bakery", "/channels/escalations", "/board-meeting",
  "/roster", "/escalations", "/projects", "/dm/Morgan", "/inbox", "/chat",
];

let server, browser;

before(async () => {
  if (!process.env.E2E_BASE_URL) {
    server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT], {
      env: { ...process.env, DEMO_MODE: "true", ANTHROPIC_API_KEY: "" }, stdio: "ignore",
    });
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      try { up = (await fetch(`${BASE}/api/roster`)).ok; } catch { /* not up yet */ }
      if (!up) await new Promise(r => setTimeout(r, 500));
    }
    if (!up) throw new Error("next start did not come up");
  }
  browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || "chrome", headless: true });
});

after(async () => { await browser?.close(); server?.kill(); });

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  return ctx.newPage();
}

async function open(page, p) {
  await page.goto(BASE + p, { waitUntil: "networkidle" });
  await page.waitForTimeout(300); // let the stored language apply after hydration
}

/** Visible text with Japanese characters, ignoring the "日本語" label of the switch itself. */
async function japaneseLines(page) {
  const text = await page.evaluate(() => {
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('[data-testid="language-toggle"]').forEach(n => n.remove());
    clone.querySelectorAll("script,style,noscript").forEach(n => n.remove());
    const attrs = [...document.querySelectorAll("[placeholder],[title],[aria-label]")]
      .filter(el => !el.closest('[data-testid="language-toggle"]'))
      .flatMap(el => ["placeholder", "title", "aria-label"].map(a => el.getAttribute(a) || ""));
    return [clone.innerText, ...attrs].join("\n");
  });
  return text.split("\n").map(s => s.trim()).filter(s => JA.test(s));
}

const htmlLang = page => page.evaluate(() => document.documentElement.lang);
const checked = (page, lang) => page.getAttribute(`[data-testid="language-toggle"] [data-lang="${lang}"]`, "aria-checked");

test("a first visit is in English: switch shows EN, <html lang=en>, no Japanese on any page", async () => {
  const page = await newPage();
  await open(page, "/");
  assert.match(page.url(), /\/channels\/general$/);
  assert.equal(await checked(page, "en"), "true");
  assert.equal(await checked(page, "ja"), "false");
  assert.equal(await htmlLang(page), "en");
  const problems = {};
  for (const p of PAGES) {
    await open(page, p);
    const lines = await japaneseLines(page);
    if (lines.length) problems[p] = lines.slice(0, 5);
    if (SHOTS && ["/channels/maple-bakery", "/board-meeting"].includes(p)) {
      await page.screenshot({ path: path.join(SHOTS, `lang-en${p.replaceAll("/", "-")}.png`) });
    }
  }
  assert.deepEqual(problems, {}, `Japanese text in English mode:\n${JSON.stringify(problems, null, 2)}`);
  await page.context().close();
});

test("switching to 日本語 shows Japanese and is remembered after a reload", async () => {
  const page = await newPage();
  await open(page, "/channels/maple-bakery");
  await page.click('[data-testid="language-toggle"] [data-lang="ja"]');
  await page.waitForFunction(() => document.documentElement.lang === "ja");
  assert.equal(await checked(page, "ja"), "true");
  assert.equal(await page.evaluate(() => localStorage.getItem("vc_lang")), "ja");
  assert.ok((await japaneseLines(page)).length > 3, "expected Japanese UI text after switching");

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => document.documentElement.lang === "ja");
  assert.equal(await checked(page, "ja"), "true");
  assert.ok((await japaneseLines(page)).length > 3, "Japanese should persist after reload");

  // The choice carries over to other pages.
  for (const p of ["/board-meeting", "/roster"]) {
    await open(page, p);
    assert.equal(await htmlLang(page), "ja", p);
    assert.ok((await japaneseLines(page)).length > 0, `no Japanese on ${p}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `lang-ja${p.replaceAll("/", "-")}.png`) });
  }
  if (SHOTS) {
    await open(page, "/channels/maple-bakery");
    await page.screenshot({ path: path.join(SHOTS, "lang-ja-channels-maple-bakery.png") });
  }

  // And back to English.
  await page.click('[data-testid="language-toggle"] [data-lang="en"]');
  await page.waitForFunction(() => document.documentElement.lang === "en");
  assert.deepEqual(await japaneseLines(page), []);
  assert.equal(await page.evaluate(() => localStorage.getItem("vc_lang")), "en");
  await page.context().close();
});

test("the switch is keyboard and screen-reader friendly", async () => {
  const page = await newPage();
  await open(page, "/roster");
  assert.equal(await page.getAttribute('[data-testid="language-toggle"]', "role"), "radiogroup");
  await page.focus('[data-testid="language-toggle"] [data-lang="ja"]');
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.documentElement.lang === "ja");
  await page.context().close();
});
