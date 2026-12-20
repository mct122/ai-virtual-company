// System tests for the "Start here" page (ST-06x) and its accessibility (NF-010/011), plus the
// sidebar's agent status lights, in a real browser against the DEMO_MODE production build.
//
//   Local (after `DEMO_MODE=true npm run build`):  node --test tests/e2e/start.test.mjs   (part of npm run test:e2e)
//   Against a deployment:  E2E_BASE_URL=https://<host> [VERCEL_BYPASS_TOKEN=...] node --test tests/e2e/start.test.mjs
// Other env vars (E2E_PORT, E2E_BROWSER_CHANNEL, E2E_BROWSER_PATH, E2E_HEADED): see tests/e2e/helpers.mjs.
// Read-only: nothing is written and no AI API is called.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { VIEWPORTS, appFetch, closeAll, htmlLang, launchBrowser, newPage, open, startServer, stopServer } from "./helpers.mjs";

const JA = /[぀-ヿ㐀-鿿！-｠]/;
const BLOCKING = new Set(["serious", "critical"]);

let browser;
let roster = [];
before(async () => {
  await startServer();
  browser = await launchBrowser();
  roster = await (await appFetch("/api/roster")).json();
});
after(async () => { await browser?.close(); await stopServer(); });

const h1 = page => page.locator("h1").first().innerText();
const mainLines = page => page.evaluate(() => document.querySelector("main").innerText.split("\n").map(s => s.trim()).filter(Boolean));

async function blockingViolations(page) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  return r.violations.filter(v => BLOCKING.has(v.impact))
    .map(v => `${v.impact} ${v.id}: ${v.help} → ${v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")}`);
}

describe("ST-06x Start here page", () => {
  test("ST-060 in the demo / lands on /start: one h1 with the roster's agent count, its own <title>, sidebar link current, no errors", async () => {
    const page = await newPage(browser);
    const res = await open(page, "/");
    assert.equal(res.status(), 200);
    assert.equal(new URL(page.url()).pathname, "/start");
    assert.equal(await page.locator("h1").count(), 1);
    assert.equal(await h1(page), `A company run by ${roster.length} AI agents. You are the CEO.`);
    assert.equal(await page.title(), "Start here · AI Virtual Company");
    assert.equal(await page.locator('#app-sidebar a[aria-current="page"]').getAttribute("href"), "/start");
    // "Start here" is the first link of the sidebar navigation.
    assert.equal(await page.locator("#app-sidebar nav a").first().getAttribute("href"), "/start");
    assert.equal(await page.getByTestId("start-demo-note").innerText(), "Fictional data · read-only · no API key needed");
    await page.waitForTimeout(5500); // one sidebar polling round
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });

  test("ST-061 English by default with no Japanese; Japanese when chosen, with <html lang=ja>", async () => {
    const en = await newPage(browser);
    await open(en, "/start");
    assert.equal(await htmlLang(en), "en");
    assert.deepEqual((await mainLines(en)).filter(l => JA.test(l)), []);
    await closeAll(en);

    const ja = await newPage(browser, { lang: "ja" });
    await open(ja, "/start");
    assert.equal(await htmlLang(ja), "ja");
    assert.equal(await h1(ja), `${roster.length}人のAIエージェントが動かす会社。あなたがCEOです。`);
    assert.ok(await ja.getByRole("link", { name: /役員会議を見る/ }).isVisible());
    assert.equal(await ja.getByText("You are the CEO", { exact: false }).count(), 0);
    await closeAll(ja);
  });

  test("ST-062 the buttons go to the board meeting replay, the roster and the How it works section", async () => {
    const page = await newPage(browser);
    await open(page, "/start");
    await page.getByTestId("cta-board").click();
    await page.waitForURL(u => new URL(u).pathname === "/board-meeting");
    assert.equal(new URL(page.url()).searchParams.get("autoplay"), "1");

    await open(page, "/start");
    await page.getByRole("link", { name: "Meet the team" }).click();
    await page.waitForURL(u => new URL(u).pathname === "/roster");
    assert.ok((await h1(page)).length > 0);

    await open(page, "/start");
    await page.getByRole("link", { name: "How it works" }).click();
    await page.waitForFunction(() => location.hash === "#how-it-works");
    await page.waitForTimeout(300);
    const box = await page.locator("#how-it-works").boundingBox();
    const vh = page.viewportSize().height;
    assert.ok(box.y >= 0 && box.y < vh, `How it works scrolled into view (y=${box.y})`);
    assert.equal(await page.locator("#how-it-works ol > li").count(), 4);
    await closeAll(page);
  });

  test("ST-063 the three 'Try one of these' cards open the board replay, the Maple Bakery channel and the escalation", async () => {
    const page = await newPage(browser);
    const cases = [
      ["try-board", "/board-meeting", u => u.searchParams.get("autoplay") === "1"],
      ["try-delegation", "/channels/maple-bakery", () => true],
      ["try-escalation", "/escalations", () => true],
    ];
    for (const [id, pathname, extra] of cases) {
      await open(page, "/start");
      await page.getByTestId(id).click();
      await page.waitForURL(u => new URL(u).pathname === pathname);
      assert.ok(extra(new URL(page.url())), `${id} query`);
      await page.waitForLoadState("networkidle");
      assert.ok((await h1(page)).length > 0, `${id} h1`);
    }
    // The escalation page shows the demo escalation raised by the PM (pickup slot size).
    await page.locator("main").getByText(/pickup slots/).first().waitFor();
    await closeAll(page);
  });

  test("ST-064 the stats row shows the roster counts and the test numbers", async () => {
    const page = await newPage(browser);
    await open(page, "/start");
    const depts = new Set(roster.map(a => a.department)).size;
    const stat = id => page.getByTestId(id).locator("dd").innerText();
    assert.equal(await stat("stat-agents"), String(roster.length));
    assert.equal(await stat("stat-departments"), String(depts));
    assert.equal(await stat("stat-tests"), "1084");
    assert.equal(await stat("stat-coverage"), "98.9%");
    await closeAll(page);
  });

  test("ST-065 mobile 390 px: no horizontal overflow, the page scrolls inside <main>, cards stack", async () => {
    for (const lang of ["en", "ja"]) {
      const page = await newPage(browser, { viewport: VIEWPORTS.mobile, lang });
      await open(page, "/start");
      const m = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="start-page"]');
        const widest = Math.max(...[...root.querySelectorAll("*")].map(el => el.getBoundingClientRect().right));
        const main = document.querySelector("main");
        return {
          scrollWidth: document.scrollingElement.scrollWidth, innerWidth, widest,
          rootScrollWidth: root.scrollWidth, rootClientWidth: root.clientWidth,
          mainOverflowY: main.scrollHeight - main.clientHeight,
        };
      });
      assert.ok(m.scrollWidth <= m.innerWidth, `${lang} page overflow ${JSON.stringify(m)}`);
      assert.ok(m.widest <= m.innerWidth + 1, `${lang} element overflow ${JSON.stringify(m)}`);
      assert.ok(m.rootScrollWidth <= m.rootClientWidth, `${lang} start page overflow ${JSON.stringify(m)}`);
      assert.ok(m.mainOverflowY <= 1, `${lang} main does not scroll itself`);
      const [a, b] = await Promise.all(["try-board", "try-delegation"].map(id => page.getByTestId(id).boundingBox()));
      assert.ok(b.y > a.y + a.height - 1, "cards are stacked");
      await closeAll(page);
    }
  });

  test("ST-066 the sidebar team list counts the agents and shows a labelled status light for each", async () => {
    const page = await newPage(browser);
    await open(page, "/start");
    const statuses = await (await appFetch("/api/agent-status")).json();
    assert.equal(Object.keys(statuses).length, roster.length);
    const heading = page.locator("#app-sidebar button", { hasText: /Team · \d+ agents/ });
    assert.match(await heading.innerText(), new RegExp(`Team · ${roster.length} agents$`));
    // Folded by default: the heading row says how many agents are waiting for the CEO.
    assert.equal(await heading.getAttribute("aria-expanded"), "false");
    assert.equal(await page.getByTestId("team-needs-you").innerText(), "1 needs you");
    await heading.click();
    assert.deepEqual(await page.getByTestId("status-legend").locator("li").allInnerTexts(), ["Working", "Needs you", "Idle"]);
    const label = { working: "Working", needs_you: "Needs you", idle: "Idle" };
    for (const a of roster) {
      const dot = page.locator(`#app-sidebar a[href="/dm/${a.key}"] [role="img"]`);
      assert.equal(await dot.getAttribute("aria-label"), label[statuses[a.key]], a.key);
    }
    assert.equal(statuses.Alex, "working");
    assert.equal(statuses.Morgan, "needs_you");
    await closeAll(page);
  });
});

describe("ST-067 board-meeting preview on the start page", () => {
  test("ST-067 the preview card shows the CEO's instruction, then each step of the sample meeting arrives in order; the link opens the replay", { timeout: 30000 }, async () => {
    const meeting = await (await appFetch("/api/board-meeting")).json();
    const roles = meeting.steps.map(s => s.role);
    const page = await newPage(browser);
    await open(page, "/start");
    const card = page.getByTestId("start-board-preview");
    assert.match(await page.getByTestId("preview-instruction").innerText(), /^CEO: /);
    // Rows are in the page from the start (no layout shift) and become visible one by one.
    assert.equal(await card.getByTestId("preview-line").count(), roles.length);
    await page.waitForFunction(n => document.querySelector('[data-testid="start-board-preview"]').dataset.shown === String(n), roles.length, { timeout: 15000 });
    const texts = await card.getByTestId("preview-line").allInnerTexts();
    texts.forEach((t, i) => assert.match(t, new RegExp(`^${roles[i]}\\b`, "m"), `row ${i}`));
    assert.match(texts.at(-1), /\[Decision\]/);
    assert.match(await card.innerText(), /Decided/);
    const box = await card.boundingBox();
    const hero = await page.locator("h1").boundingBox();
    assert.ok(box.x > hero.x + hero.width - 1, "desktop: the card sits to the right of the headline");
    await card.getByTestId("preview-link").click();
    await page.waitForURL(/\/board-meeting\?autoplay=1$/);
    await closeAll(page);
  });

  test("ST-068 reduced motion: every preview row is visible at once; on a phone the card stacks under the headline", async () => {
    const page = await newPage(browser, { viewport: VIEWPORTS.mobile, reducedMotion: "reduce" });
    await open(page, "/start");
    const card = page.getByTestId("start-board-preview");
    const n = await card.getByTestId("preview-line").count();
    assert.equal(await card.locator('[data-testid="preview-line"][data-visible="true"]').count(), n);
    const box = await card.boundingBox();
    const cta = await page.getByTestId("cta-board").boundingBox();
    assert.ok(box.y > cta.y, "phone: the card is below the buttons");
    await closeAll(page);
  });
});

describe("NF-010/011 accessibility of the start page (axe, serious/critical)", () => {
  for (const lang of ["en", "ja"]) {
    test(`NF-010 axe: /start in ${lang.toUpperCase()} (desktop)`, async () => {
      const page = await newPage(browser, { lang });
      await open(page, "/start");
      assert.deepEqual(await blockingViolations(page), []);
      await closeAll(page);
    });
  }

  test("NF-011 axe: /start on a 390 px phone, drawer closed and open", async () => {
    const page = await newPage(browser, { viewport: VIEWPORTS.mobile });
    await open(page, "/start");
    assert.deepEqual(await blockingViolations(page), [], "drawer closed");
    await page.click('[data-testid="nav-toggle"]');
    await page.waitForFunction(() => document.getElementById("app-sidebar")?.getBoundingClientRect().left === 0);
    assert.deepEqual(await blockingViolations(page), [], "drawer open");
    await closeAll(page);
  });
});
