// [Diubah oleh Claude - 2026-11-29] Regression test: dropdown options must stay readable. The native option list
// takes its colours from the option's computed style; a transparent select background used to leave light text on
// the OS-default white list (speed menu 0.25x..4x). Checks every <select> in the workbench, dark and light theme.
// Needs both dev servers running. Usage: node apps/web/e2e/select-contrast.mjs
import { chromium } from "playwright-core";

const URL = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = 0;
try {
  await page.goto(URL);
  await page.locator(".cards .card", { hasText: "Starter" }).click();
  await page.waitForSelector("select", { timeout: 30000 });
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.waitForTimeout(600); // controls animate their background on theme change
    const rows = await page.evaluate(() => {
      const rgb = (s) => (s.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]) => {
        const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      // The Windows popup paints an option on its own background, else the select's; when both are transparent it
      // paints white even in a dark color-scheme (seen in the packaged app), so that is the fallback here.
      const solid = (c) => { const p = rgb(c); return p.length === 4 && p[3] === 0 ? null : p.slice(0, 3); };
      return [...document.querySelectorAll("select")].flatMap((sel) => [...sel.options].map((o) => {
        const cs = getComputedStyle(o);
        const bg = solid(cs.backgroundColor) ?? solid(getComputedStyle(sel).backgroundColor) ?? [255, 255, 255];
        const fg = rgb(cs.color).slice(0, 3);
        const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
        return { select: sel.getAttribute("aria-label") ?? sel.className, option: o.textContent, ratio: (a + 0.05) / (b + 0.05) };
      }));
    });
    const bad = rows.filter((r) => r.ratio < 4.5);
    console.log(`${theme}: ${rows.length} options checked, ${bad.length} unreadable`);
    for (const r of bad.slice(0, 8)) console.log(`  ${r.select} / ${r.option}: contrast ${r.ratio.toFixed(2)}`);
    failed += bad.length;
    // [Diubah oleh Claude - 2026-11-30] A hovered primary button (Run / Pause) must keep readable text: the generic
    // .btn:hover background used to turn it dark-on-dark while the pointer stayed where Run had been clicked.
    const run = page.locator(".runbox .btn.primary").first();
    await run.hover();
    await page.waitForTimeout(400);
    const hover = await run.evaluate((el) => {
      const rgb = (s) => (s.match(/[\d.]+/g) ?? []).map(Number).slice(0, 3);
      const lum = ([r, g, b]) => {
        const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const cs = getComputedStyle(el);
      const [a, b] = [lum(rgb(cs.color)), lum(rgb(cs.backgroundColor))].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
    console.log(`${theme}: hovered primary button contrast ${hover.toFixed(2)}`);
    if (hover < 4.5) failed += 1;
    await page.mouse.move(0, 0);
  }
} finally {
  await browser.close();
}
console.log(failed ? `SELECT-CONTRAST FAILED (${failed})` : "SELECT-CONTRAST PASSED");
process.exitCode = failed ? 1 : 0;
