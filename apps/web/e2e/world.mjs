// [Diubah oleh Codex - 2026-11-30] Rekam posisi dan kecepatan tomat tiap 2 detik waktu simulasi untuk diagnosis E2E.
// [Diubah oleh Codex - 2026-11-29] Validasi conveyor parametrik dan jalur Sortir Tomat 1, 3, dan 4
// [Diubah oleh Codex - 2026-11-29] Pastikan model kembali bisa diedit sesudah simulasi berhenti.
// Browser test for the 3D world: Sortir Tomat scene loads, Run starts Rapier physics (tomatoes roll onto
// the weigh plate, the load cell + colour sensor feed the sketch, the servo arm and stopper gate move),
// Design view adds a shape that undo/redo track, and switching back restores the scene.
// Needs both dev servers running. Usage: node apps/web/e2e/world.mjs [outDir]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const URL = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";
const fail = (m) => { console.error("FAIL:", m); process.exitCode = 1; };

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
const st = (fn) => page.evaluate(fn);

const tomatoTrace = [];
try {
  await page.goto(URL);
  await page.locator(".cards .card", { hasText: "Sortir Tomat" }).click();
  await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
  const objects = await st(() => window.__rakit.getState().doc.scene.objects.length);
  const bindings = await st(() => window.__rakit.getState().doc.file?.bindings?.length ?? 0);
  if (objects < 20) fail(`scene has ${objects} objects, expected the Sortir Tomat conveyor`);
  const shapes = await st(() => window.__rakit.getState().doc.scene.objects);
  const belt = shapes.find((object) => object.id === "conveyor_belt");
  if (belt?.shape !== "conveyor" || belt.material !== "rubber" || shapes.some((object) => /^roller_/.test(object.id))) {
    fail("template must use one closed-loop rubber conveyor");
  }
  if (bindings !== 5) fail(`expected 5 bindings, got ${bindings}`);
  await page.getByRole("tab", { name: "World" }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, "world-idle.png") });

  // Run: physics rolls the three tomatoes onto the plate one by one; the sketch weighs, reads the colour,
  // aims the servo and fires the stopper. Expect three classifications in Serial, fed only by physics.
  await page.exposeFunction("recordThinkcraftTomatoes", (sample) => tomatoTrace.push(sample));
  await st(() => {
    let nextSampleMs = 2000;
    window.__rakit.subscribe(({ sim }) => {
      if (sim.state !== "running" || sim.timeMs < nextSampleMs) return;
      nextSampleMs = (Math.floor(sim.timeMs / 2000) + 1) * 2000;
      const bodies = window.__thinkcraftWorld?.bodies().filter(({ id }) => /^tomato_/.test(id)) ?? [];
      void window.recordThinkcraftTomatoes({ timeMs: Math.round(sim.timeMs), bodies });
    });
  });
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(() => window.__rakit.getState().sim.state === "running", null, { timeout: 120000 });
  await page.waitForFunction(() => /READY/.test(window.__rakit.getState().serial), null, { timeout: 30000 });
  const chip = await page.getByLabel("Physics status").textContent();
  if (!/running/.test(chip ?? "")) fail(`physics chip says "${chip}"`);
  if (!(await page.getByRole("status").filter({ hasText: "Stop the simulation to edit" }).isVisible())) fail("missing edit hint");
  if (!(await page.getByRole("button", { name: "Add", exact: true }).isDisabled())) fail("shape editing enabled during physics");
  await page.waitForFunction(() => (window.__rakit.getState().serial.match(/^Berat/gm) ?? []).length >= 1, null, { timeout: 60000 })
    .catch(() => fail("no tomato weighed by physics"));
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, "world-running.png") });
  // Complete lines only (with their newline): a line still arriving reads e.g. "Berat 13" for 130 g.
  await page.waitForFunction(() => (window.__rakit.getState().serial.match(/^Berat[^\n]*\n/gm) ?? []).length >= 3, null, { timeout: 90000 })
    .catch(() => fail("fewer than 3 tomatoes classified"));
  const lines = await st(() => window.__rakit.getState().serial.split(/\r?\n/).slice(0, -1).filter((l) => l.startsWith("Berat")));
  console.log(lines.join("\n"));
  // Locked fruit masses are unchanged. The new belt changes transfer contact impulses and the load-cell EMA.
  const expected = [{ g: 120.3, lane: 1 }, { g: 70.2, lane: 3 }, { g: 130.3, lane: 4 }];
  if (lines.length !== expected.length) fail(`expected 3 completed classifications, got ${lines.length}`);
  for (const [i, want] of expected.entries()) {
    const line = lines[i] ?? "";
    const grams = Number(/Berat ([\d.]+)/.exec(line)?.[1]);
    const lane = Number(/-> jalur (\d+)$/.exec(line)?.[1]);
    if (!(Math.abs(grams - want.g) <= 3)) fail(`weight ${grams} g, expected ${want.g} ±3 g`);
    if (lane !== want.lane) fail(`lane ${lane} for tomato ${i + 1}, expected ${want.lane}`);
  }
  const angle = await st(() => window.__rakit.getState().partStates.servo1?.angle);
  if (typeof angle !== "number") fail(`servo angle missing: ${angle}`);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: join(out, "world-sorted.png") });
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  // Design view: add a shape, check undo/redo.
  await page.getByRole("tab", { name: "Design" }).click();
  await page.waitForSelector(".world-design .world-canvas canvas", { timeout: 15000 });
  const before = await st(() => window.__rakit.getState().doc.scene.objects.length);
  await page.getByLabel("Shape", { exact: true }).selectOption("cylinder");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForTimeout(400);
  const afterAdd = await st(() => window.__rakit.getState().doc.scene.objects.length);
  await page.getByRole("button", { name: "Hole" }).click();
  await page.waitForTimeout(400);
  const role = await st(() => { const s = window.__rakit.getState(); const id = s.worldSelection[0]; return s.doc.scene.objects.find((o) => o.id === id)?.role; });
  await page.screenshot({ path: join(out, "design-added.png") });
  await page.keyboard.press("Escape");
  await page.locator(".workspace-head").click();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(400);
  const afterUndo = await st(() => window.__rakit.getState().doc.scene.objects.length);
  await page.keyboard.press("Control+y");
  await page.waitForTimeout(400);
  const afterRedo = await st(() => window.__rakit.getState().doc.scene.objects.length);
  if (afterAdd !== before + 1) fail(`add shape: ${before} -> ${afterAdd}`);
  if (role !== "hole") fail(`Hole button did not set role: ${role}`);
  if (afterUndo !== before) fail(`undo did not remove the shape: ${afterUndo}`);
  if (afterRedo !== before + 1) fail(`redo did not restore the shape: ${afterRedo}`);
  await page.screenshot({ path: join(out, "design-redo.png") });

  const realErrors = errors.filter((e) => !/favicon|DevTools|GPU stall|WebGL/i.test(e));
  console.log(JSON.stringify({ objects, bindings, angle, before, afterAdd, role, afterUndo, afterRedo, consoleErrors: realErrors }, null, 1));
  if (realErrors.length) fail(`console errors: ${realErrors.join(" | ")}`);
} catch (error) {
  fail(error);
} finally {
  if (process.exitCode) {
    console.error("Tomato trace (sim time, position mm, velocity mm/s):");
    for (const sample of tomatoTrace) console.error(JSON.stringify(sample));
    if (!tomatoTrace.length) console.error("No 2 s sample was reached.");
  }
  await browser.close();
}
console.log(process.exitCode ? "WORLD FAILED" : "WORLD PASSED");
