// Visual regression (VR-0xx): screenshots of the key screens in English, desktop and mobile,
// compared pixel-by-pixel (pixelmatch) with committed baselines.
//
//   Local (after `DEMO_MODE=true npm run build`):  npm run test:visual
//   Regenerate baselines:   UPDATE_SNAPSHOTS=1 npm run test:visual
//
// Baselines live per platform in tests/e2e/__screenshots__/<platform>/ (win32, linux, darwin),
// because font rasterisation differs between operating systems. A case whose baseline is
// missing for the current platform is SKIPPED (not failed) — e.g. on the Linux CI runner until
// someone commits Linux baselines generated there with UPDATE_SNAPSHOTS=1.
//
//   VR_MAX_DIFF_RATIO   share of pixels allowed to differ (default 0.005 = 0.5 %).
//   VR_THRESHOLD        pixelmatch per-pixel colour threshold 0..1 (default 0.1).
//   VR_DIFF_DIR         where diff images of failures are written (default: OS temp dir).
// Determinism: fixed viewport, deviceScaleFactor 1, UTC time zone, en-US locale, animations and
// caret disabled, web fonts awaited; elements marked data-vr-mask are masked.
// Other env vars (E2E_BASE_URL, E2E_PORT, E2E_BROWSER_CHANNEL, ...): see tests/e2e/helpers.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { BASE, EXTRA_HEADERS, VIEWPORTS, launchBrowser, startServer, stopServer } from "./helpers.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(HERE, "__screenshots__", process.platform);
const UPDATE = process.env.UPDATE_SNAPSHOTS === "1";
const MAX_RATIO = Number(process.env.VR_MAX_DIFF_RATIO || 0.005);
const THRESHOLD = Number(process.env.VR_THRESHOLD || 0.1);
const DIFF_DIR = process.env.VR_DIFF_DIR || path.join(os.tmpdir(), "vc-visual-diff");

const SCREENS = [
  { id: "channel", path: "/channels/maple-bakery" },
  { id: "board-meeting", path: "/board-meeting" },
  { id: "roster", path: "/roster" },
  { id: "projects", path: "/projects", click: "main button.card-glow" },
  { id: "dm", path: "/dm/Morgan" },
];

let browser;
before(async () => { await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await stopServer(); });

const FREEZE_CSS = `
  *, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
  ::-webkit-scrollbar { display: none !important; }
  * { scrollbar-width: none !important; }
`;

async function capture(screen, viewport) {
  const ctx = await browser.newContext({
    viewport, deviceScaleFactor: 1, extraHTTPHeaders: EXTRA_HEADERS,
    timezoneId: "UTC", locale: "en-US", reducedMotion: "reduce", colorScheme: "dark",
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("vc_lang", "en"); } catch { /* ignore */ } });
  const page = await ctx.newPage();
  await page.goto(BASE + screen.path, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: FREEZE_CSS });
  if (screen.click) {
    await page.locator(screen.click).first().click();
    await page.waitForLoadState("networkidle");
  }
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600); // smooth scroll-to-bottom in chats, hydration of the language
  const shot = await page.screenshot({
    animations: "disabled", caret: "hide",
    // Time stamps come from fixed demo data and are rendered with the fixed UTC time zone / en-US
    // locale above, so they are stable. Anything genuinely dynamic can opt out with data-vr-mask.
    mask: [page.locator("[data-vr-mask]")],
    maskColor: "#ff00ff",
  });
  await ctx.close();
  return shot;
}

for (const screen of SCREENS) {
  for (const vp of ["desktop", "mobile"]) {
    const name = `${screen.id}-${vp}-en`;
    const file = path.join(DIR, `${name}.png`);
    const id = `VR-${String(SCREENS.indexOf(screen) * 2 + (vp === "desktop" ? 1 : 2)).padStart(3, "0")}`;
    const skip = !UPDATE && !fs.existsSync(file) && `no ${process.platform} baseline (run UPDATE_SNAPSHOTS=1 npm run test:visual)`;
    test(`${id} ${screen.path} ${vp} ${VIEWPORTS[vp].width}x${VIEWPORTS[vp].height} matches ${process.platform}/${name}.png`, { skip }, async t => {
      const actual = await capture(screen, VIEWPORTS[vp]);
      if (UPDATE) {
        fs.mkdirSync(DIR, { recursive: true });
        fs.writeFileSync(file, actual);
        t.diagnostic(`baseline written: ${file}`);
        return;
      }
      const a = PNG.sync.read(fs.readFileSync(file));
      const b = PNG.sync.read(actual);
      assert.deepEqual([b.width, b.height], [a.width, a.height], "screenshot size changed");
      const diff = new PNG({ width: a.width, height: a.height });
      const changed = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: THRESHOLD });
      const ratio = changed / (a.width * a.height);
      t.diagnostic(`${changed} px differ (${(ratio * 100).toFixed(3)} %)`);
      if (ratio > MAX_RATIO) {
        fs.mkdirSync(DIFF_DIR, { recursive: true });
        fs.writeFileSync(path.join(DIFF_DIR, `${name}.actual.png`), actual);
        fs.writeFileSync(path.join(DIFF_DIR, `${name}.diff.png`), PNG.sync.write(diff));
      }
      assert.ok(ratio <= MAX_RATIO, `${(ratio * 100).toFixed(3)} % of pixels differ (max ${MAX_RATIO * 100} %); see ${DIFF_DIR}`);
    });
  }
}
