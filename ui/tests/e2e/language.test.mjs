// System tests for the JA/EN switch (ST-05x) in a real browser (Google Chrome via playwright-core).
// (Moved here from tests/e2e-language.test.mjs; runs as part of `npm run test:e2e`.)
//
//   Local (after `DEMO_MODE=true npm run build`):  npm run test:e2e
//   Against a deployment:  E2E_BASE_URL=https://<preview>.vercel.app [VERCEL_BYPASS_TOKEN=...] npm run test:e2e
//   Screenshots:           E2E_SCREENSHOTS=../docs/images npm run test:e2e
//   Other browser:         E2E_BROWSER_CHANNEL=msedge npm run test:e2e
// Other env vars (E2E_PORT, E2E_BROWSER_PATH, E2E_HEADED): see tests/e2e/helpers.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { PAGES, closeAll, htmlLang, launchBrowser, newPage, open, startServer, stopServer } from "./helpers.mjs";

const SHOTS = process.env.E2E_SCREENSHOTS;
const JA = /[぀-ヿ㐀-鿿]/;

let browser;
before(async () => { await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await stopServer(); });

const page1280 = () => newPage(browser, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: SHOTS ? 2 : 1 });

/** Visible text with Japanese characters, ignoring the "日本語" label of the switch itself. */
async function japaneseLines(page) {
  const text = await page.evaluate(() => {
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('[data-testid="language-toggle"]').forEach(n => n.remove());
    clone.querySelectorAll("script,style,noscript").forEach(n => n.remove());
    const attrs = [...document.querySelectorAll("[placeholder],[title],[aria-label]")]
      .filter(el => !el.closest('[data-testid="language-toggle"]'))
      .flatMap(el => ["placeholder", "title", "aria-label"].map(a => el.getAttribute(a) || ""));
    return [clone.innerText, ...attrs, document.title].join("\n");
  });
  return text.split("\n").map(s => s.trim()).filter(s => JA.test(s));
}

const checked = (page, lang) => page.getAttribute(`[data-testid="language-toggle"] [data-lang="${lang}"]`, "aria-checked");

test("ST-050 a first visit is in English: switch shows EN, <html lang=en>, no Japanese on any page", async () => {
  const page = await page1280();
  await open(page, "/");
  assert.match(page.url(), /\/channels\/general$/);
  assert.equal(await checked(page, "en"), "true");
  assert.equal(await checked(page, "ja"), "false");
  assert.equal(await htmlLang(page), "en");
  const problems = {};
  for (const p of [...PAGES, "/no-such-page", "/channels/does-not-exist"]) {
    await open(page, p);
    const lines = await japaneseLines(page);
    if (lines.length) problems[p] = lines.slice(0, 5);
    if (SHOTS && ["/channels/maple-bakery", "/board-meeting"].includes(p)) {
      await page.screenshot({ path: path.join(SHOTS, `lang-en${p.replaceAll("/", "-")}.png`) });
    }
  }
  assert.deepEqual(problems, {}, `Japanese text in English mode:\n${JSON.stringify(problems, null, 2)}`);
  await closeAll(page);
});

test("ST-051 switching to 日本語 shows Japanese and is remembered after a reload and across pages", async () => {
  const page = await page1280();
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
  for (const p of PAGES) {
    await open(page, p);
    assert.equal(await htmlLang(page), "ja", p);
    assert.ok((await japaneseLines(page)).length > 0, `no Japanese on ${p}`);
    if (SHOTS && ["/board-meeting", "/roster"].includes(p)) {
      await page.screenshot({ path: path.join(SHOTS, `lang-ja${p.replaceAll("/", "-")}.png`) });
    }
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
  await closeAll(page);
});

test("ST-052 the switch is keyboard and screen-reader friendly (radiogroup, aria-checked, Enter)", async () => {
  const page = await page1280();
  await open(page, "/roster");
  assert.equal(await page.getAttribute('[data-testid="language-toggle"]', "role"), "radiogroup");
  assert.equal(await page.getAttribute('[data-testid="language-toggle"]', "aria-label"), "Language");
  await page.focus('[data-testid="language-toggle"] [data-lang="ja"]');
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.documentElement.lang === "ja");
  await closeAll(page);
});

test("ST-053 a language chosen in one tab applies to another open tab (storage event)", async () => {
  const page = await page1280();
  await open(page, "/roster");
  const other = await page.context().newPage();
  await other.goto(page.url(), { waitUntil: "networkidle" });
  await page.click('[data-testid="language-toggle"] [data-lang="ja"]');
  await other.waitForFunction(() => document.documentElement.lang === "ja", null, { timeout: 5000 });
  await closeAll(page);
});

test("ST-054 the demo refusal notice is shown in the active language", async () => {
  const page = await newPage(browser, { lang: "ja" });
  await open(page, "/channels/general");
  await page.fill('[data-testid="message-input"]', "テスト");
  await page.click('[data-testid="send-button"]');
  const notice = page.locator('[data-testid="demo-notice"]');
  await notice.waitFor({ state: "visible" });
  assert.match(await notice.innerText(), /デモモード/);
  assert.doesNotMatch(await notice.innerText(), /read-only demo/i);
  await closeAll(page);
});
