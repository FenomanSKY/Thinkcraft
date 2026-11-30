// [Diubah oleh Codex - 2026-11-30] Buka kartu template yang terpisah dari proyek tersimpan.
// [Diubah oleh Codex - 2026-11-29] E2E rakitan sabuk, material, undo, dan tiga tangkapan layar

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const url = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("console", (msg) => {
  if (msg.type() === "error" && !/favicon|DevTools|GPU stall|WebGL/i.test(msg.text())) errors.push(msg.text());
});

const material = page.getByRole("region", { name: "Material", exact: true });
const conveyor = page.getByRole("region", { name: "Conveyor", exact: true });
const canvas = page.locator(".world-canvas canvas").first();
const selected = () => page.evaluate(() => {
  const state = window.__rakit.getState();
  return state.doc.scene.objects.find((obj) => obj.id === state.worldSelection[0]);
});
const select = (ids) => page.evaluate((ids) => window.__rakit.getState().setWorldSelection(ids), ids);
const frame = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function openTemplate(name) {
  await page.goto(url);
  await page.locator(".cards .card", { hasText: name }).click();
  await page.getByRole("tab", { name: "World", exact: true }).click();
  await canvas.waitFor({ timeout: 30000 });
  const dock = page.getByRole("button", { name: "Code and output panel" });
  if (await dock.getAttribute("aria-pressed") === "true") await dock.click();
}

async function fit() {
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await frame();
}

try {
  await openTemplate(/Starter sandbox/);
  const library = page.getByRole("button", { name: "Library panel" });
  if (await library.getAttribute("aria-pressed") === "false") await library.click();
  await page.getByRole("tab", { name: "Objects", exact: true }).click();
  await page.getByRole("button", { name: "Belt conveyor", exact: true }).click();
  const belt = await selected();
  assert.equal(belt?.shape, "conveyor");
  assert.equal(belt.material, "rubber");

  const diameter = conveyor.getByRole("spinbutton", { name: "Roller diameter", exact: true });
  await diameter.fill("44");
  await diameter.press("Enter");
  assert.equal((await selected()).dimensions[2], 50);
  await page.evaluate(() => window.__rakit.getState().undo());
  assert.deepEqual(await selected(), belt, "One undo restores pulley diameter and overall height");

  const presets = material.getByRole("combobox", { name: "Material", exact: true });
  await presets.selectOption("glass");
  assert.equal((await selected()).material, "glass");
  assert.equal(await material.getByRole("spinbutton", { name: "Density" }).inputValue(), "2500");
  await page.evaluate(() => window.__rakit.getState().undo());
  assert.deepEqual(await selected(), belt, "One undo restores the physical material");
  await page.getByRole("button", { name: "Iso", exact: true }).click();
  await fit();
  await select([]);
  await frame();
  await canvas.screenshot({ path: join(out, "conveyor-loop.png") });

  await openTemplate(/Sortir Tomat/);
  await select(["tomato_1"]);
  await material.waitFor();
  assert.equal(await presets.inputValue(), "tomato");
  assert.equal(await material.getByRole("checkbox", { name: "Lock mass" }).isChecked(), true);
  assert.equal(await material.getByRole("spinbutton", { name: "Mass", exact: true }).inputValue(), "120");
  await material.screenshot({ path: join(out, "inspector-material.png") });

  await select(["conveyor_belt"]);
  await page.getByRole("button", { name: "Iso", exact: true }).click();
  await fit();
  await select([]);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const waitTime = (ms) => page.waitForFunction((time) => {
    const { sim } = window.__rakit.getState();
    return sim.state === "running" && sim.timeMs >= time;
  }, ms, { timeout: 120000 });
  await waitTime(250);
  const before = await canvas.screenshot();
  const t0 = await page.evaluate(() => window.__rakit.getState().sim.timeMs);
  await waitTime(t0 + 1000);
  const after = await canvas.screenshot();
  assert.ok(!before.equals(after), "The viewport changes as the sabuk and tomatoes advance");

  // [Diubah oleh Claude - 2026-11-30] browser.newPage() contexts cannot open a second page; use a new one.
  const montage = await browser.newPage();
  await montage.setContent(`<!doctype html><html lang="id"><meta charset="utf-8">
    <style>
      body { margin: 0; background: #101916; color: #e7f0eb; font: 16px system-ui; }
      main { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 18px; }
      figure { margin: 0; }
      img { display: block; width: 100%; height: auto; border-radius: 6px; }
      figcaption { padding-top: 10px; font-variant-numeric: tabular-nums; }
    </style><main>
      <figure><img alt="Sabuk dan tomat pada frame awal" src="data:image/png;base64,${before.toString("base64")}"><figcaption>Awal</figcaption></figure>
      <figure><img alt="Sabuk dan tomat satu detik kemudian" src="data:image/png;base64,${after.toString("base64")}"><figcaption>+1 detik simulasi</figcaption></figure>
    </main></html>`, { waitUntil: "load" });
  await montage.locator("main").screenshot({ path: join(out, "conveyor-running.png") });
  await montage.close();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  assert.deepEqual(errors, []);
  console.log("CONVEYOR PASSED");
} finally {
  await browser.close();
}
