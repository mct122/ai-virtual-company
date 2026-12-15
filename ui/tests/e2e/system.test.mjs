// System tests (ST-0xx): the whole demo app in a real browser — page loads, navigation,
// blocked writes, 404s, deep links, keyboard use and responsive layout.
//
//   Local (after `DEMO_MODE=true npm run build`):  npm run test:e2e
//   Against a deployment:  E2E_BASE_URL=https://<host> [VERCEL_BYPASS_TOKEN=...] npm run test:e2e
//
// Environment: E2E_BASE_URL, E2E_PORT, E2E_BROWSER_CHANNEL, E2E_BROWSER_PATH, E2E_HEADED,
// VERCEL_BYPASS_TOKEN — see tests/e2e/helpers.mjs. Writes are only *attempted*: the demo answers
// 403 and nothing is stored; no AI API is ever called.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import {
  PAGES, VIEWPORTS, appFetch, closeAll, htmlLang, launchBrowser, newPage, open, startServer, stopServer,
} from "./helpers.mjs";

let browser;
before(async () => { await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await stopServer(); });

const h1 = page => page.locator("h1").first().innerText();
const activeNav = page => page.locator('#app-sidebar a[aria-current="page"]').getAttribute("href");

describe("ST-001 every page loads cleanly", () => {
  for (const p of PAGES) {
    test(`ST-001 ${p}: HTTP 200, an <h1>, a page <title>, no console errors or failed requests`, async () => {
      const page = await newPage(browser);
      const res = await open(page, p);
      assert.equal(res.status(), 200);
      assert.ok((await h1(page)).trim().length > 0, "page has a visible h1");
      assert.match(await page.title(), /· AI Virtual Company$/, "page-specific <title>");
      // Let one polling round (3–5 s) happen so periodic fetches are covered too.
      await page.waitForTimeout(5500);
      assert.deepEqual(page.problems(), []);
      await closeAll(page);
    });
  }
});

test("ST-002 / opens the 'Start here' page in the demo (a local workspace still opens #general)", async () => {
  const page = await newPage(browser);
  await open(page, "/");
  assert.match(page.url(), /\/start$/);
  assert.equal(await activeNav(page), "/start");
  await closeAll(page);
});

test("ST-003 the sidebar links every page and marks the current one", async () => {
  const page = await newPage(browser);
  await open(page, "/channels/general");
  await page.locator("#app-sidebar button", { hasText: /Team · \d+ agents/ }).click(); // the team list starts folded
  const targets = [
    "/channels/maple-bakery", "/channels/escalations", "/board-meeting", "/roster", "/projects",
    "/escalations", "/inbox", "/chat", "/dm/Morgan", "/channels/general",
  ];
  for (const href of targets) {
    await page.click(`#app-sidebar a[href="${href}"]`);
    await page.waitForURL(u => new URL(u).pathname === href);
    await page.waitForLoadState("networkidle");
    assert.equal(await activeNav(page), href, `aria-current on ${href}`);
    assert.ok((await h1(page)).length > 0, `h1 on ${href}`);
  }
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-004 switching channels swaps header, messages and keeps no stale content", async () => {
  const page = await newPage(browser);
  await open(page, "/channels/general");
  assert.equal(await h1(page), "general");
  const generalText = await page.locator("main").innerText();
  await page.click('#app-sidebar a[href="/channels/maple-bakery"]');
  await page.waitForFunction(() => document.querySelector("h1")?.textContent === "maple-bakery");
  await page.locator("main").getByText(/Maple Bakery/i).first().waitFor({ timeout: 10000 });
  const bakeryText = await page.locator("main").innerText();
  assert.notEqual(bakeryText, generalText);
  assert.match(bakeryText, /Maple Bakery/i);
  // Project channels show the members button, #general does not.
  assert.equal(await page.locator('button[aria-label^="Manage members"]').count(), 1);
  await page.click('#app-sidebar a[href="/channels/general"]');
  await page.waitForFunction(() => document.querySelector("h1")?.textContent === "general");
  assert.equal(await page.locator('button[aria-label^="Manage members"]').count(), 0);
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-005 opening a DM from the sidebar shows that employee and the conversation", async () => {
  const page = await newPage(browser);
  await open(page, "/channels/general");
  await page.locator("#app-sidebar button", { hasText: /Team · \d+ agents/ }).click(); // the team list starts folded
  const link = page.locator('#app-sidebar a[href="/dm/Morgan"]');
  const name = (await link.locator("span.truncate").innerText()).trim();
  await link.click();
  await page.waitForURL(/\/dm\/Morgan$/);
  await page.waitForFunction(n => document.querySelector("h1")?.textContent === n, name);
  assert.ok(await page.locator('[data-testid="message-input"]').isVisible());
  assert.deepEqual(page.problems(), []);
  await closeAll(page);
});

test("ST-006 deep links render the right screen directly (no redirect, sidebar in sync)", async () => {
  const page = await newPage(browser);
  for (const [p, title] of [
    ["/channels/maple-bakery", "maple-bakery"], ["/board-meeting", "Board meeting"], ["/roster", "Roster"],
    ["/projects", "Projects"], ["/escalations", "Escalations"], ["/inbox", "Inbox"], ["/chat", "Chat"],
  ]) {
    await open(page, p);
    assert.equal(new URL(page.url()).pathname, p);
    assert.equal((await h1(page)).trim(), title, p);
    assert.equal(await activeNav(page), p, `sidebar marks ${p}`);
  }
  // Encoded / trailing-slash variants still resolve.
  await open(page, "/channels/maple-bakery/");
  assert.equal((await h1(page)).trim(), "maple-bakery");
  await closeAll(page);
});

describe("ST-007 unknown routes", () => {
  test("ST-007a an unknown URL answers 404 with the themed, bilingual not-found page", async () => {
    const res = await appFetch("/no-such-page");
    assert.equal(res.status, 404);
    const page = await newPage(browser);
    const r = await open(page, "/no-such-page");
    assert.equal(r.status(), 404);
    assert.equal(await page.locator('[data-testid="not-found"]').count(), 1);
    assert.equal((await h1(page)).trim(), "Page not found");
    assert.match(await page.title(), /Page not found/);
    // The sidebar stays available, so the visitor is not stranded.
    assert.ok(await page.locator('#app-sidebar a[href="/channels/general"]').count());
    await page.click('[data-testid="language-toggle"] [data-lang="ja"]');
    await page.waitForFunction(() => document.querySelector("h1")?.textContent === "ページが見つかりません");
    await page.click('[data-testid="not-found"] a[href="/channels/general"]');
    await page.waitForURL(/\/channels\/general$/);
    await closeAll(page);
  });

  test("ST-007b an unknown channel shows 'Channel not found' instead of an empty channel", async () => {
    const page = await newPage(browser);
    await open(page, "/channels/does-not-exist");
    await page.waitForSelector('[data-testid="channel-not-found"]');
    assert.equal((await h1(page)).trim(), "Channel not found");
    assert.equal(await page.locator('[data-testid="message-input"]').count(), 0, "no composer for a missing channel");
    // The only expected error is the 404 of the channel lookup itself.
    assert.deepEqual(page.problems([/\/api\/channels\/does-not-exist$/, /status of 404/]), []);
    await closeAll(page);
  });

  test("ST-007c an unknown employee DM shows 'Employee not found'", async () => {
    const page = await newPage(browser);
    await open(page, "/dm/NoSuchPerson");
    await page.waitForSelector('[data-testid="dm-not-found"]');
    assert.equal((await h1(page)).trim(), "Employee not found");
    await closeAll(page);
  });
});

describe("ST-010 writes in the read-only demo are refused visibly and safely", () => {
  async function expectNotice(page) {
    const notice = page.locator('[data-testid="demo-notice"]');
    await notice.waitFor({ state: "visible", timeout: 5000 });
    assert.match(await notice.innerText(), /read-only demo/i);
  }

  test("ST-010 sending a channel message shows the demo notice, keeps the draft, adds nothing", async () => {
    const page = await newPage(browser);
    await open(page, "/channels/general");
    const before = await page.locator("main").innerText();
    const input = page.locator('[data-testid="message-input"]');
    await input.fill("Hello from the system test");
    await page.click('[data-testid="send-button"]');
    await expectNotice(page);
    assert.equal(await input.inputValue(), "Hello from the system test", "draft kept");
    await page.waitForTimeout(500);
    const after = await page.locator("main").innerText();
    assert.ok(!after.includes("Hello from the system test\n"), "message was not added to the list");
    assert.equal(after.split("Hello from the system test").length, before.split("Hello from the system test").length);
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });

  test("ST-011 sending a DM shows the demo notice and a localized inline error", async () => {
    const page = await newPage(browser);
    await open(page, "/dm/Morgan");
    await page.fill('[data-testid="message-input"]', "Quick question");
    await page.click('[data-testid="send-button"]');
    await expectNotice(page);
    await page.getByText("Read-only demo: this change was not saved.").waitFor();
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });

  test("ST-012 creating an inbox item shows the demo notice and keeps the form", async () => {
    const page = await newPage(browser);
    await open(page, "/inbox");
    const count = await page.locator("main button.card-glow").count();
    await page.getByRole("button", { name: "+ New" }).click();
    await page.fill('[data-testid="inbox-content"]', "Please prepare the Q3 report");
    await page.click('[data-testid="inbox-submit"]');
    await expectNotice(page);
    assert.equal(await page.inputValue('[data-testid="inbox-content"]'), "Please prepare the Q3 report");
    assert.equal(await page.locator("main button.card-glow").count(), count, "no new item");
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });

  test("ST-013 creating a channel from the sidebar is refused inside the dialog", async () => {
    const page = await newPage(browser);
    await open(page, "/channels/general");
    await page.click('button[aria-label="Create channel"]');
    await page.getByPlaceholder("e.g. marketing-2026").fill("e2e-test-channel");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expectNotice(page);
    await page.getByText("Read-only demo: this change was not saved.").waitFor();
    assert.equal(await page.locator('#app-sidebar a[href="/channels/e2e-test-channel"]').count(), 0);
    await page.getByRole("button", { name: "Cancel" }).click();
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });

  test("ST-014 creating a project from the sidebar is refused inside the dialog", async () => {
    const page = await newPage(browser);
    await open(page, "/roster");
    await page.click('button[aria-label="Create project"]');
    await page.getByPlaceholder("e.g. E-commerce site redesign").fill("E2E project");
    await page.getByRole("button", { name: "Create project", exact: true }).last().click();
    await expectNotice(page);
    assert.equal(new URL(page.url()).pathname, "/roster", "no navigation to a phantom project");
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });

  test("ST-015 the inbox 'Run' (agent dispatch) is refused without calling any agent", async () => {
    const page = await newPage(browser);
    await open(page, "/inbox");
    await page.getByRole("button", { name: "▶ Run" }).click();
    await expectNotice(page);
    await page.getByText("Read-only demo: this change was not saved.").waitFor();
    await closeAll(page);
  });

  test("ST-016 every write / agent API answers 403 { demo: true }", async () => {
    const json = { "Content-Type": "application/json" };
    const calls = [
      ["POST", "/api/channels", { name: "x" }], ["POST", "/api/channels/general/messages", { content: "x" }],
      ["DELETE", "/api/channels/maple-bakery"], ["POST", "/api/inbox", { content: "x" }],
      ["POST", "/api/dispatch"], ["POST", "/api/proactive"], ["POST", "/api/pdca"],
      ["POST", "/api/dm/Morgan", { content: "x" }], ["POST", "/api/projects", { name: "x" }],
      ["POST", "/api/projects/maple-bakery/chat", { content: "x" }], ["POST", "/api/workspace", { projectId: "x", externalPath: "/tmp" }],
    ];
    for (const [method, path, body] of calls) {
      const res = await appFetch(path, { method, headers: json, body: body ? JSON.stringify(body) : undefined });
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.equal((await res.json()).demo, true, `${method} ${path}`);
    }
    // Nothing was written: #general still has the same messages.
    const msgs = await (await appFetch("/api/channels/general/messages")).json();
    assert.ok(Array.isArray(msgs) && !msgs.some(m => m.content === "x"));
  });
});

describe("ST-020 keyboard-only use", () => {
  test("ST-020 the first Tab stop is 'Skip to content', which moves focus into <main>", async () => {
    const page = await newPage(browser);
    await open(page, "/roster");
    await page.keyboard.press("Tab");
    const first = await page.evaluate(() => [document.activeElement?.tagName, document.activeElement?.textContent]);
    assert.deepEqual(first, ["A", "Skip to content"]);
    assert.ok(await page.evaluate(() => document.activeElement.getBoundingClientRect().width > 1), "skip link visible on focus");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "main");
    await closeAll(page);
  });

  test("ST-021 Tab reaches the language switch and the sidebar links; Enter follows a link", async () => {
    const page = await newPage(browser);
    await open(page, "/channels/general");
    const seen = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        return { lang: el?.getAttribute("data-lang"), href: el?.getAttribute("href"), visible: !!el && el.getBoundingClientRect().width > 0 };
      });
      assert.ok(info.visible, "focused element is visible");
      seen.push(info.lang || info.href);
      if (info.href === "/roster") break;
    }
    assert.ok(seen.includes("en") && seen.includes("ja"), "language switch is in the tab order");
    assert.ok(seen.includes("/channels/maple-bakery"), "channel links are in the tab order");
    assert.equal(seen.at(-1), "/roster", "reached the Workspace links");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/roster$/);
    await closeAll(page);
  });

  test("ST-022 the language switch works with Enter and Space and keeps focus", async () => {
    const page = await newPage(browser);
    await open(page, "/roster");
    await page.focus('[data-testid="language-toggle"] [data-lang="ja"]');
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.documentElement.lang === "ja");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-lang")), "ja");
    await page.focus('[data-testid="language-toggle"] [data-lang="en"]');
    await page.keyboard.press("Space");
    await page.waitForFunction(() => document.documentElement.lang === "en");
    await closeAll(page);
  });

  test("ST-023 sidebar focus survives the background refresh (links are not re-mounted)", async () => {
    const page = await newPage(browser);
    await open(page, "/channels/general");
    await page.focus('#app-sidebar a[href="/channels/maple-bakery"]');
    await page.waitForTimeout(6000); // > one sidebar poll (5 s)
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("href")), "/channels/maple-bakery");
    await closeAll(page);
  });
});

test("ST-024 dialogs and side panels close with Escape; panels never cover the header buttons", async () => {
  const page = await newPage(browser);
  await open(page, "/channels/maple-bakery");
  for (const opener of ['button[aria-label="Create channel"]', 'button[aria-label="Create project"]', 'button[aria-label="Channel settings"]']) {
    await page.click(opener);
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.ok(await dialog.getAttribute("aria-modal"), `${opener}: aria-modal`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  }
  // Pins panel open → the Members button in the header is still clickable, and Escape closes it.
  await page.click('button[aria-label^="Pinned messages"]');
  await page.getByRole("complementary", { name: "Pinned messages" }).waitFor();
  await page.click('button[aria-label^="Manage members"]', { timeout: 3000 });
  await page.getByRole("complementary", { name: "Project members" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("complementary", { name: "Project members" }).waitFor({ state: "detached" });
  await closeAll(page);
});

test("ST-025 refused member changes are rolled back (no fake success)", async () => {
  const page = await newPage(browser);
  await open(page, "/channels/maple-bakery");
  const btn = page.locator('button[aria-label^="Manage members"]');
  const before = await btn.getAttribute("aria-label");
  await btn.click();
  const panel = page.getByRole("complementary", { name: "Project members" });
  await panel.getByRole("button", { name: "Remove" }).first().click({ force: true });
  await page.locator('[data-testid="demo-notice"]').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await btn.getAttribute("aria-label"), before, "member count unchanged");
  assert.ok(await panel.getByRole("button", { name: "Remove" }).count() >= 1);
  await closeAll(page);
});

describe("ST-030 responsive layout", () => {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    test(`ST-030 ${name} ${viewport.width}x${viewport.height}: no horizontal overflow and nothing clipped on any page`, async () => {
      const page = await newPage(browser, { viewport });
      const bad = {};
      for (const p of PAGES) {
        await open(page, p, { settle: 200 });
        const m = await page.evaluate(() => {
          const main = document.querySelector("main");
          return {
            scrollWidth: document.scrollingElement.scrollWidth, innerWidth,
            mainOverflowY: main.scrollHeight - main.clientHeight,
            h1Right: document.querySelector("h1")?.getBoundingClientRect().right ?? 0,
          };
        });
        if (m.scrollWidth > m.innerWidth || m.mainOverflowY > 1 || m.h1Right > m.innerWidth + 1) bad[p] = m;
      }
      assert.deepEqual(bad, {});
      await closeAll(page);
    });
  }

  test("ST-031 mobile: the sidebar is a drawer behind a menu button", async () => {
    const page = await newPage(browser, { viewport: VIEWPORTS.mobile });
    await open(page, "/channels/general");
    const sidebar = page.locator("#app-sidebar");
    const toggle = page.locator('[data-testid="nav-toggle"]');
    assert.ok(await toggle.isVisible());
    assert.equal(await sidebar.isVisible(), false, "drawer starts closed");
    assert.ok((await page.locator("main").boundingBox()).width >= 389, "content uses the full width");

    await toggle.click();
    await page.waitForFunction(() => document.getElementById("app-sidebar")?.getBoundingClientRect().left === 0);
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "nav-close", "focus moves into the drawer");

    // Escape closes and returns focus to the menu button.
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("app-sidebar")?.dataset.open === "false");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "nav-toggle");

    // Following a link navigates and closes the drawer.
    await toggle.click();
    await page.locator('#app-sidebar a[href="/board-meeting"]').click();
    await page.waitForURL(/\/board-meeting$/);
    await page.waitForFunction(() => document.getElementById("app-sidebar")?.dataset.open === "false");
    await page.waitForTimeout(300);
    assert.equal(await sidebar.isVisible(), false);

    // The language switch is reachable on mobile too.
    await toggle.click();
    await page.click('[data-testid="language-toggle"] [data-lang="ja"]');
    await page.waitForFunction(() => document.documentElement.lang === "ja");
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });

  for (const name of ["tablet", "desktop"]) {
    test(`ST-032 ${name}: the sidebar is always visible and there is no menu button`, async () => {
      const page = await newPage(browser, { viewport: VIEWPORTS[name] });
      await open(page, "/channels/general");
      assert.ok(await page.locator("#app-sidebar").isVisible());
      assert.equal(await page.locator('[data-testid="nav-toggle"]').isVisible(), false);
      await closeAll(page);
    });
  }

  test("ST-033 mobile: list/detail pages show one pane at a time with a Back button", async () => {
    const page = await newPage(browser, { viewport: VIEWPORTS.mobile });
    for (const p of ["/escalations", "/projects", "/chat"]) { // the demo inbox is empty
      await open(page, p);
      const item = page.locator("main button.card-glow").first();
      await item.click();
      const back = page.locator('[data-testid="mobile-back"]');
      await back.waitFor({ state: "visible" });
      assert.equal(await item.isVisible(), false, `${p}: list hidden while the detail is open`);
      await back.click();
      await item.waitFor({ state: "visible" });
    }
    assert.deepEqual(page.problems(), []);
    await closeAll(page);
  });

  test("ST-034 the composer stays fully on screen on mobile (#general)", async () => {
    const page = await newPage(browser, { viewport: VIEWPORTS.mobile });
    await open(page, "/channels/general");
    const box = await page.locator('[data-testid="send-button"]').boundingBox();
    assert.ok(box && box.y + box.height <= VIEWPORTS.mobile.height, `send button bottom ${box?.y + box?.height}`);
    assert.ok(await page.locator('[data-testid="demo-badge"]:visible').first().isVisible(), "demo badge not scrolled away");
    await closeAll(page);
  });
});

test("ST-040 <html lang> follows the stored language on first paint after hydration", async () => {
  const page = await newPage(browser, { lang: "ja" });
  await open(page, "/projects");
  assert.equal(await htmlLang(page), "ja");
  assert.equal((await h1(page)).trim(), "プロジェクト");
  await closeAll(page);
  const en = await newPage(browser);
  await open(en, "/projects");
  assert.equal(await htmlLang(en), "en");
  await closeAll(en);
});

test("ST-041 the Demo badge is on screen on every page (desktop sidebar, mobile top bar)", async () => {
  for (const viewport of [VIEWPORTS.desktop, VIEWPORTS.mobile]) {
    const page = await newPage(browser, { viewport });
    for (const p of PAGES) {
      await open(page, p, { settle: 50 });
      assert.equal(await page.locator('[data-testid="demo-badge"]:visible').count(), 1, `${viewport.width}px ${p}`);
    }
    await closeAll(page);
  }
});
