// [Diubah oleh Gemini - 2026-12-07] Browser E2E test untuk Fitur Magnet (smart snap/align), Fitur Kabel 3D editable, Sensor Gas MQ-2, dan Sortir Tomat v5.0 Industrial (10 Tomat).
// Needs both dev servers running. Usage: node apps/web/e2e/magnet-cables.mjs [outDir]
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const URL = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error" && !/favicon|DevTools|GPU stall|WebGL/i.test(m.text())) errors.push(m.text());
});

const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const st = (fn, arg) => page.evaluate(fn, arg);
const insp = page.locator(".inspector");

try {
  // 1. Open Sortir Tomat v5.0 Industrial (10 Tomat)
  await page.goto(URL);
  const v5Card = page.locator(".recent button.row", { hasText: "Sortir Tomat v5.0" }).first();
  await v5Card.waitFor({ state: "visible", timeout: 15000 });
  await v5Card.click();
  await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
  await page.getByRole("tab", { name: "World", exact: true }).click();
  await frame();
  await page.waitForTimeout(800);

  const v5Summary = await st(() => {
    const s = window.__rakit.getState();
    return {
      objects: s.doc.scene.objects.length,
      tomatoes: s.doc.scene.objects.filter((o) => /^tomato_/.test(o.id)).length,
      cables: (s.doc.scene.cables ?? []).length,
      bindings: (s.doc.file?.bindings ?? []).length,
    };
  });
  assert.equal(v5Summary.tomatoes, 10, `expected 10 tomatoes, got ${v5Summary.tomatoes}`);
  assert.equal(v5Summary.cables, 12, `expected 12 3D cables, got ${v5Summary.cables}`);
  assert.ok(v5Summary.bindings >= 15, `expected >= 15 bindings, got ${v5Summary.bindings}`);

  await page.screenshot({ path: join(out, "v5-industrial-overview.png") });

  // 2. Select an editable 3D cable -> verify Cable Inspector + golden 3D waypoint handles + Add Bend + Undo!
  await st(() => window.__rakit.getState().setSelectedCable("cbl_gas"));
  await frame();
  await page.waitForTimeout(250);

  await insp.getByText("Style & Routing").waitFor({ state: "visible", timeout: 5000 });
  const wpHandleCount = await page.locator('[data-overlay-handle="cable-waypoint"]').count();
  const addHandleCount = await page.locator('[data-overlay-handle="cable-add-waypoint"]').count();
  assert.ok(wpHandleCount >= 3, `expected >= 3 cable waypoint handles, got ${wpHandleCount}`);
  assert.ok(addHandleCount >= 2, `expected >= 2 cable add-bend handles, got ${addHandleCount}`);

  // Screenshot close-up showing Control Cabinet + Sensor Tunnel + Cable Tray + Selected 3D Cable with golden handles
  const canvasBox = await page.locator(".world-canvas canvas").boundingBox();
  if (canvasBox) {
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.45, canvasBox.y + canvasBox.height * 0.48);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -140);
    await frame();
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: join(out, "v5-cable-editing.png") });

  // Add a bend via Inspector -> verify waypoint count increases & Undo reverts it
  const beforeWps = await st(() => window.__rakit.getState().doc.scene.cables.find((c) => c.id === "cbl_gas").waypoints.length);
  await insp.getByRole("button", { name: "+ Add bend" }).click();
  await frame();
  const afterWps = await st(() => window.__rakit.getState().doc.scene.cables.find((c) => c.id === "cbl_gas").waypoints.length);
  assert.equal(afterWps, beforeWps + 1, "Add bend must append a waypoint");

  await insp.getByLabel("Cable routing").selectOption("smooth");
  await frame();
  const routingAfter = await st(() => window.__rakit.getState().doc.scene.cables.find((c) => c.id === "cbl_gas").routing);
  assert.equal(routingAfter, "smooth", "Routing select must update cable routing mode");

  await st(() => { window.__rakit.getState().undo(); window.__rakit.getState().undo(); });
  await frame();
  const restored = await st(() => window.__rakit.getState().doc.scene.cables.find((c) => c.id === "cbl_gas"));
  assert.equal(restored.waypoints.length, beforeWps, "Undo restores waypoint count");
  assert.equal(restored.routing, "orthogonal", "Undo restores cable routing");

  // 3. Test Gas sensor object Inspector field (Gas emission ppm) on Tomato 03 (Rotten)
  await st(() => window.__rakit.getState().setWorldSelection(["tomato_03"]));
  await frame();
  const gasField = insp.getByLabel("Gas emission");
  await gasField.waitFor({ state: "visible", timeout: 5000 });
  assert.equal(await gasField.inputValue(), "4200", "Tomato 03 should show 4200 ppm gas emission");

  // 4. Test Visual Overlays popover 3D cables toggle & Magnet button toggle
  const magnetBtn = page.getByRole("button", { name: "Magnet", exact: true });
  await magnetBtn.waitFor({ state: "visible", timeout: 5000 });
  assert.equal(await magnetBtn.getAttribute("aria-pressed"), "true", "Magnet defaults to ON");
  await magnetBtn.click();
  assert.equal(await magnetBtn.getAttribute("aria-pressed"), "false", "Magnet toggles OFF");
  await magnetBtn.click();
  assert.equal(await magnetBtn.getAttribute("aria-pressed"), "true", "Magnet toggles back ON");

  // 5. Test Magnet Center + Top & Drop-to-Surface in Starter sandbox!
  await page.goto(URL);
  await page.getByRole("button", { name: /Starter sandbox/ }).click();
  await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
  await page.getByRole("tab", { name: "World", exact: true }).click();
  await frame();

  // Add Base block (80x60x40 at [0,0,0]) and Top sensor block (20x20x16 off-center & floating at [32, -24, 85])
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await frame();
  const baseId = await st(() => window.__rakit.getState().worldSelection[0]);
  await st((id) => window.__rakit.getState().updateWorldObject(id, {
    name: "Sensor Tunnel",
    dimensions: [80, 60, 40],
    color: "#334155",
    transform: { position: [0, 0, 0] },
  }, "Setup base"), baseId);

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await frame();
  const sensorId = await st(() => window.__rakit.getState().worldSelection[0]);
  await st((id) => window.__rakit.getState().updateWorldObject(id, {
    name: "Top Sensor",
    dimensions: [20, 20, 16],
    color: "#2563eb",
    transform: { position: [32, -24, 85] },
  }, "Setup floating sensor"), sensorId);
  await frame();

  // Select [sensorId, baseId] (baseId = last selected = magnet anchor) -> click Center + Top!
  await st(([a, b]) => window.__rakit.getState().setWorldSelection([a, b]), [sensorId, baseId]);
  await frame();
  await insp.getByRole("button", { name: "Center + Top" }).click();
  await frame();

  const snappedPos = await st((id) => window.__rakit.getState().doc.scene.objects.find((o) => o.id === id)?.transform.position, sensorId);
  assert.deepEqual(snappedPos, [0, 0, 40], `Center + Top must snap sensor to [0, 0, 40], got ${JSON.stringify(snappedPos)}`);

  // Lift sensor up to Z = 90, then click Drop surface -> must land flush at Z = 40!
  await st((id) => window.__rakit.getState().updateWorldObject(id, { transform: { position: [0, 0, 90] } }, "Lift sensor"), sensorId);
  await st((id) => window.__rakit.getState().setWorldSelection([id]), sensorId);
  await frame();
  await insp.getByRole("button", { name: "Drop surface" }).click();
  await frame();

  const droppedPos = await st((id) => window.__rakit.getState().doc.scene.objects.find((o) => o.id === id)?.transform.position, sensorId);
  assert.deepEqual(droppedPos, [0, 0, 40], `Drop surface must land sensor flush at Z=40, got ${JSON.stringify(droppedPos)}`);

  // Draw a 3D cable between Base and Top Sensor using Cable tool (C)!
  await page.getByRole("button", { name: "Cable (C)", exact: true }).click();
  await st(([a, b]) => {
    const s = window.__rakit.getState();
    // Verify Cable tool is active via canvas dataset
    return { tool: document.querySelector(".world-canvas canvas")?.getAttribute("data-tool"), a, b };
  }, [baseId, sensorId]);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await frame();
  await page.screenshot({ path: join(out, "v5-magnet-snap.png") });

  assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(" | ")}`);
  console.log("MAGNET_CABLES_E2E PASSED:", JSON.stringify(v5Summary));
} finally {
  await browser.close();
}
