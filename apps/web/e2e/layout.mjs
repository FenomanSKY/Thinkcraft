// Layout check at the sizes the design targets (1366×768 … 1920×1080) plus a 150 %-scaled 1080p laptop
// (≈1230×600 CSS px): the 3D view, circuit and editor must all stay usable and nothing may overflow.
// Opens the saved "sortir-tomat" project (or the template), runs it, and writes one PNG per size.
// Usage: node apps/web/e2e/layout.mjs [outDir]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const URL = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";
const fail = (m) => { console.error("FAIL:", m); process.exitCode = 1; };
const SIZES = [[1230, 600], [1366, 768], [1440, 900], [1920, 1080]];

const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
for (const [w, h] of SIZES) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(URL);
  await page.waitForFunction(() => document.querySelector(".statusbar")?.textContent?.includes("arduino-cli"), null, { timeout: 15000 });
  const recent = page.locator(".row", { hasText: "sortir-tomat" }).first();
  if (await recent.count()) await recent.click();
  else await page.getByRole("button", { name: /Sortir Tomat/ }).first().click();
  await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
  await page.waitForTimeout(1200);

  const m = await page.evaluate(() => {
    const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; };
    const overflow = [...document.querySelectorAll(".topbar, .workspace-head, .world-bar, .tabs, .code-bar, .statusbar, .strip-head, .pane-head")]
      .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className);
    return {
      world: r(".world-canvas"), circuit: r(".circuit-scroll"), dock: r(".dock-body"), strip: r(".bindings-strip"),
      lib: r(".library"), insp: r(".inspector"), pageScroll: document.documentElement.scrollWidth > innerWidth, overflow,
    };
  });
  results.push({ size: `${w}x${h}`, ...m });
  if (!m.world || m.world.h < 150) fail(`${w}x${h}: 3D view only ${m.world?.h}px tall`);
  if (!m.circuit || m.circuit.h < 150) fail(`${w}x${h}: circuit view only ${m.circuit?.h}px tall`);
  if (!m.dock || m.dock.h < 110) fail(`${w}x${h}: editor only ${m.dock?.h}px tall`);
  if (m.pageScroll) fail(`${w}x${h}: page scrolls horizontally`);
  if (m.overflow.length) fail(`${w}x${h}: overflowing bars: ${m.overflow.join(", ")}`);
  await page.screenshot({ path: join(out, `layout-${w}x${h}.png`) });
  const real = errors.filter((e) => !/favicon/.test(e));
  if (real.length) fail(`${w}x${h}: console errors: ${real.join(" | ")}`);
  await page.close();
}
console.table(results.map((r) => ({ size: r.size, world: r.world && `${r.world.w}×${r.world.h}`, circuit: r.circuit && `${r.circuit.w}×${r.circuit.h}`, dock: r.dock?.h, strip: r.strip?.h, overflow: r.overflow.length })));
console.log(process.exitCode ? "LAYOUT FAILED" : "LAYOUT PASSED");
await browser.close();
