// Non-functional: accessibility (NF-00x) with axe-core on every page, in English and Japanese,
// plus overlays (mobile drawer, dialogs) and the 404 page. Fails on any serious/critical violation.
//
//   Local (after `DEMO_MODE=true npm run build`):  npm run test:a11y
//   Against a deployment:  E2E_BASE_URL=https://<host> [VERCEL_BYPASS_TOKEN=...] npm run test:a11y
//   A11Y_REPORT=path.json   also write every violation (all impacts) to a JSON file.
// Other env vars (E2E_PORT, E2E_BROWSER_CHANNEL, E2E_BROWSER_PATH, E2E_HEADED): see tests/e2e/helpers.mjs.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { PAGES, VIEWPORTS, closeAll, launchBrowser, newPage, open, startServer, stopServer } from "./helpers.mjs";

const BLOCKING = new Set(["serious", "critical"]);
const report = [];

let browser;
before(async () => { await startServer(); browser = await launchBrowser(); });
after(async () => {
  await browser?.close(); await stopServer();
  if (process.env.A11Y_REPORT) fs.writeFileSync(process.env.A11Y_REPORT, JSON.stringify(report, null, 2));
});

/** Run axe (WCAG 2.x A/AA + best practices) and return the blocking violations, readable. */
async function audit(page, label) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  for (const v of r.violations) report.push({ label, id: v.id, impact: v.impact, nodes: v.nodes.map(n => n.target.join(" ")) });
  return r.violations
    .filter(v => BLOCKING.has(v.impact))
    .map(v => `${v.impact} ${v.id}: ${v.help} → ${v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")}`);
}

const NUM = { en: "001", ja: "002" };
for (const lang of ["en", "ja"]) {
  describe(`NF-${NUM[lang]} axe: every page in ${lang.toUpperCase()} has no serious/critical violations`, () => {
    for (const p of PAGES) {
      test(`NF-${NUM[lang]} ${lang} ${p}`, async () => {
        const page = await newPage(browser, { lang });
        await open(page, p);
        assert.deepEqual(await audit(page, `${lang} ${p}`), []);
        await closeAll(page);
      });
    }
  });
}

test("NF-003 axe: the 404 page (EN + JA)", async () => {
  for (const lang of ["en", "ja"]) {
    const page = await newPage(browser, { lang });
    await open(page, "/no-such-page");
    assert.deepEqual(await audit(page, `${lang} 404`), [], lang);
    await closeAll(page);
  }
});

test("NF-004 axe: mobile layout with the navigation drawer open", async () => {
  const page = await newPage(browser, { viewport: VIEWPORTS.mobile });
  await open(page, "/channels/maple-bakery");
  assert.deepEqual(await audit(page, "mobile closed"), [], "drawer closed");
  await page.click('[data-testid="nav-toggle"]');
  await page.waitForFunction(() => document.getElementById("app-sidebar")?.getBoundingClientRect().left === 0);
  assert.deepEqual(await audit(page, "mobile drawer"), [], "drawer open");
  await closeAll(page);
});

test("NF-005 axe: dialogs and panels (create channel, create project, pins, members, search)", async () => {
  const page = await newPage(browser);
  await open(page, "/channels/maple-bakery");
  await page.click('button[aria-label="Create channel"]');
  assert.deepEqual(await audit(page, "create channel"), [], "create channel dialog");
  await page.keyboard.press("Escape");
  await page.click('button[aria-label="Create project"]');
  assert.deepEqual(await audit(page, "create project"), [], "create project dialog");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.click('button[aria-label^="Pinned messages"]');
  assert.deepEqual(await audit(page, "pins"), [], "pins panel");
  await page.click('button[aria-label^="Manage members"]');
  assert.deepEqual(await audit(page, "members"), [], "members panel");
  await page.click('button[aria-label="Search messages"]');
  assert.deepEqual(await audit(page, "search"), [], "search bar");
  await closeAll(page);
});

test("NF-006 axe: list/detail pages with an item opened (escalations, projects, chat)", async () => {
  const page = await newPage(browser);
  for (const p of ["/escalations", "/projects", "/chat"]) { // the demo inbox is empty
    await open(page, p);
    await page.locator("main button.card-glow").first().click();
    await page.waitForTimeout(300);
    assert.deepEqual(await audit(page, `${p} detail`), [], p);
  }
  await closeAll(page);
});

test("NF-007 structure: one <h1> per page, a unique <title>, a <main> landmark and a labelled <nav>", async () => {
  const page = await newPage(browser);
  const titles = new Map();
  for (const p of PAGES) {
    await open(page, p, { settle: 100 });
    const s = await page.evaluate(() => ({
      h1: document.querySelectorAll("h1").length,
      main: document.querySelectorAll("main").length,
      nav: [...document.querySelectorAll("nav")].every(n => n.getAttribute("aria-label")),
      title: document.title,
    }));
    assert.equal(s.h1, 1, `${p}: exactly one h1`);
    assert.equal(s.main, 1, `${p}: one main`);
    assert.ok(s.nav, `${p}: nav is labelled`);
    assert.ok(!titles.has(s.title), `${p}: title "${s.title}" also used by ${titles.get(s.title)}`);
    titles.set(s.title, p);
  }
  await closeAll(page);
});

test("NF-008 text contrast of the theme tokens is at least 4.5:1 on the page, panel and rail backgrounds", () => {
  // Light indigo theme tokens (app/globals.css).
  const lum = hex => {
    const c = hex.match(/\w\w/g).map(x => parseInt(x, 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const fg of ["#242424", "#424242", "#616161", "#5b5fc7", "#8a5a00"]) {
    for (const bg of ["#ffffff", "#f5f5f5", "#ebebeb"]) {
      assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg}: ${ratio(fg, bg).toFixed(2)}`);
    }
  }
  assert.ok(ratio("#ffffff", "#5b5fc7") >= 4.5, "ink (white) on the accent");
});
