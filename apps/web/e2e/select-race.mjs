// [Diubah oleh Claude - 2026-11-29] Regression test: a Library row click selects through a deferred (rAF) world
// select. An action in the same frame (Ctrl+D duplicate) must not be overwritten by that stale select.
// Needs both dev servers running. Usage: node apps/web/e2e/select-race.mjs
import { chromium } from "playwright-core";

const URL = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let failed = 0;
try {
  await page.goto(URL);
  await page.locator(".cards .card", { hasText: "Starter" }).click();
  await page.getByRole("tab", { name: "World" }).click();
  await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
  await page.getByRole("tab", { name: "Objects" }).click();
  await page.getByRole("region", { name: "Shapes" }).getByRole("button", { name: "Box", exact: true }).click();
  await page.waitForFunction(() => window.__rakit.getState().doc.scene.objects.length === 1);
  const boxId = await page.evaluate(() => window.__rakit.getState().doc.scene.objects[0].id);
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => window.__rakit.getState().setWorldSelection([]));
    await page.waitForTimeout(100);
    // Row click and Ctrl+D in the same task: the deferred world select has not run yet.
    await page.evaluate(() => {
      const row = [...document.querySelectorAll(".library li button")].find((b) => b.textContent?.trim() === "Box");
      row.click();
      row.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true }));
    });
    await page.waitForTimeout(300);
    const s = await page.evaluate(() => { const st = window.__rakit.getState(); return { n: st.doc.scene.objects.length, sel: st.worldSelection }; });
    const ok = s.n === 2 + i && s.sel.length === 1 && s.sel[0] !== boxId;
    console.log(`round ${i + 1}: objects=${s.n} selection=${JSON.stringify(s.sel)} ${ok ? "ok" : "STALE SELECTION"}`);
    if (!ok) failed++;
  }
} finally {
  await browser.close();
}
console.log(failed ? `SELECT-RACE FAILED (${failed}/5)` : "SELECT-RACE PASSED");
process.exitCode = failed ? 1 : 0;
