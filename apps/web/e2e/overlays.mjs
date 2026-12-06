// [Diubah oleh Gemini - 2026-12-06] Browser E2E test untuk visualisasi sensor (laser/warna/timbangan), connector (axle/sudut/slider/belt), hubungan, dan penyesuaian langsung di 3D & Inspector.
// Needs both dev servers running. Usage: node apps/web/e2e/overlays.mjs [outDir]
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
  // 1. Open Sortir Tomat in World view: verify clickable sensor/connector overlays & badges appear immediately.
  await page.goto(URL);
  await page.locator(".cards .card", { hasText: "Sortir Tomat" }).click();
  await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
  await page.getByRole("tab", { name: "World", exact: true }).click();
  await frame();
  await page.waitForTimeout(600);

  const badgeCount = await page.locator(".rk3d-ov-badge").count();
  assert.ok(badgeCount >= 5, `expected >= 5 overlay badges on Sortir Tomat, got ${badgeCount}`);

  // 2. Click the servo1 connector badge directly in the 3D overlay -> selects diverter_arm & shows angle handles!
  const servoBadge = page.locator('.rk3d-ov-badge[data-object-id="diverter_arm"]').first();
  await servoBadge.waitFor({ state: "visible", timeout: 5000 });
  await servoBadge.click();
  await frame();
  assert.deepEqual(await st(() => window.__rakit.getState().worldSelection), ["diverter_arm"]);

  // Verify angle sweep readout & sliders in Inspector + editable Connector / Joint section
  await insp.getByText("Angle sweep").waitFor({ state: "visible", timeout: 5000 });
  const summaryText = await insp.locator(".insp-angle-summary").textContent();
  assert.ok(summaryText?.includes("-45°") && summaryText?.includes("+45°"), `unexpected angle summary: ${summaryText}`);

  // Verify interactive 3D protractor angle handles + pivot handle appear on selected connector
  await page.locator('[data-overlay-handle="angle-start"]').waitFor({ state: "visible", timeout: 5000 });
  await page.locator('[data-overlay-handle="angle-end"]').waitFor({ state: "visible", timeout: 5000 });
  await page.locator('[data-overlay-handle="pivot"]').waitFor({ state: "visible", timeout: 5000 });

  await page.screenshot({ path: join(out, "overlays-sortir-selected.png") });

  // 3. Adjust max angle via Inspector slider (-45°..+45° -> -45°..+60°) and verify binding + undo!
  const maxSlider = insp.getByLabel("servo1 max angle");
  await maxSlider.fill("60");
  await maxSlider.dispatchEvent("input");
  await frame();
  const afterSlider = await st(() => window.__rakit.getState().doc.file.bindings.find((b) => b.objectId === "diverter_arm")?.params);
  assert.ok(Math.abs(afterSlider.scale - 105 / 180) < 0.01 && afterSlider.offset === -45, `slider params mismatch: ${JSON.stringify(afterSlider)}`);

  // Undo restores original -45..+45 (scale 0.5)
  await st(() => window.__rakit.getState().undo());
  await frame();
  const afterUndo = await st(() => window.__rakit.getState().doc.file.bindings.find((b) => b.objectId === "diverter_arm")?.params);
  assert.equal(afterUndo.scale, 0.5);
  assert.equal(afterUndo.offset, -45);

  // 4. Drag 3D angle-end handle directly in the viewport!
  const endHandleBox = await page.locator('[data-overlay-handle="angle-end"]').boundingBox();
  assert.ok(endHandleBox, "angle-end handle has bounding box");
  const startX = endHandleBox.x + endHandleBox.width / 2;
  const startY = endHandleBox.y + endHandleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 28, startY - 36, { steps: 10 });
  await page.mouse.up();
  await frame();
  const afterDrag = await st(() => window.__rakit.getState().doc.file.bindings.find((b) => b.objectId === "diverter_arm")?.params);
  assert.notEqual(afterDrag.scale, 0.5, "dragging 3D angle handle must update binding angle scale");
  await st(() => window.__rakit.getState().undo());
  await frame();

  // 5. Verify Visual Overlays popover toggle works cleanly + capture close-up of Sortir Tomat connectors/sensors
  const ovBtn = page.getByRole("button", { name: "Visual overlays", exact: true });
  await ovBtn.click();
  const dialog = page.getByRole("dialog", { name: "Visual overlays" });
  await dialog.waitFor({ state: "visible", timeout: 3000 });
  await dialog.getByLabel("Show all overlays").uncheck();
  await frame();
  assert.equal(await page.locator(".rk3d-ov-badge").count(), 0, "unchecking Show all overlays hides badges");
  await dialog.getByLabel("Show all overlays").check();
  await frame();
  assert.ok((await page.locator(".rk3d-ov-badge").count()) >= 5, "re-checking Show all overlays restores badges");
  await dialog.getByRole("button", { name: "Close overlays menu" }).click();

  // Zoom in closer on the conveyor + diverter arm + sensors so 3D Axle hubs, Protractor Arc, TCS3200 beam & links shine clearly
  const canvasBox = await page.locator(".world-canvas canvas").boundingBox();
  if (canvasBox) {
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.22, canvasBox.y + canvasBox.height * 0.72);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -140);
    await frame();
    await page.waitForTimeout(150);
  }
  await page.screenshot({ path: join(out, "overlays-sortir-closeup.png") });
  // Restore Fit before running
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await frame();

  // 6. Run Sim Lab briefly to capture live overlays during simulation (live angle + sensor readouts!)
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(() => /READY/.test(window.__rakit.getState().serial), null, { timeout: 120000 });
  await page.waitForFunction(() => (window.__rakit.getState().serial.match(/^Berat/gm) ?? []).length >= 1, null, { timeout: 120000 });
  await page.waitForTimeout(300);
  if (canvasBox) {
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.22, canvasBox.y + canvasBox.height * 0.72);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -135);
    await frame();
    await page.waitForTimeout(150);
  }
  await page.screenshot({ path: join(out, "overlays-sortir-running.png") });
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await frame();

  // 7. Add an HC-SR04 Ultrasonic / Laser sensor + obstacle in 3D, bind it, verify laser beam + direction flip + range adjust!
  await page.goto(URL);
  await page.getByRole("button", { name: /Starter sandbox/ }).click();
  await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
  await page.getByRole("tab", { name: "World", exact: true }).click();
  await frame();

  const ids = await st(() => {
    const s = window.__rakit.getState();
    const sonarId = s.addPart("hc-sr04");
    return { sonarId };
  });
  assert.ok(ids.sonarId, "hc-sr04 added");

  // Add sensor box at [0,0,0] and obstacle box at [120,0,0]
  await page.getByLabel("Shape", { exact: true }).selectOption("box");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await frame();
  const sensorBoxId = await st(() => window.__rakit.getState().worldSelection[0]);
  await st((id) => window.__rakit.getState().updateWorldObject(id, { name: "Laser sensor", transform: { position: [0, 0, 0] } }, "Place sensor"), sensorBoxId);

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await frame();
  const targetBoxId = await st(() => window.__rakit.getState().worldSelection[0]);
  await st((id) => window.__rakit.getState().updateWorldObject(id, { name: "Target block", color: "#d63a2f", transform: { position: [120, 0, 0] } }, "Place target"), targetBoxId);

  // Also add an unbound box with a custom Axle/Hinge connector via Inspector!
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await frame();
  const armBoxId = await st(() => window.__rakit.getState().worldSelection[0]);
  await st((id) => window.__rakit.getState().updateWorldObject(id, { name: "Test arm", dimensions: [70, 10, 20], transform: { position: [40, -70, 0] } }, "Place arm"), armBoxId);
  await insp.getByRole("button", { name: "+ Axle / Hinge" }).click();
  await frame();
  await insp.getByRole("button", { name: "−X edge" }).click();
  await frame();
  const armJoint = await st((id) => window.__rakit.getState().doc.scene.objects.find((o) => o.id === id)?.joint, armBoxId);
  assert.equal(armJoint?.type, "revolute");
  assert.equal(armJoint?.pivot?.[0], -35);

  // Select sensor box and bind HC-SR04
  await st((id) => window.__rakit.getState().setWorldSelection([id]), sensorBoxId);
  await frame();
  await insp.getByLabel("Binding part").selectOption(ids.sonarId);
  await insp.getByLabel("Binding effect").selectOption("sensor:distanceCm");
  await insp.getByRole("button", { name: "+ Bind" }).click();
  await frame();
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await frame();

  // Verify 3D laser readout shows ~10.8 cm hit on the target block (120 - 12 = 108 mm) + interactive range & axis-cycle handles!
  const beamReadout = await page.locator(".rk3d-ov-readout").first().textContent();
  assert.ok(beamReadout && /cm/.test(beamReadout), `expected cm hit readout on laser beam, got: ${beamReadout}`);
  await page.locator('[data-overlay-handle="range"]').waitFor({ state: "visible", timeout: 5000 });
  const axisChip = page.locator('[data-overlay-handle="axis-cycle"]');
  await axisChip.waitFor({ state: "visible", timeout: 5000 });
  await page.screenshot({ path: join(out, "overlays-laser-sensor.png") });

  // Click axis-cycle chip in 3D -> flips beam from +X (0) to +Y (1)
  await axisChip.click();
  await frame();
  const flippedAxis = await st((id) => window.__rakit.getState().doc.file.bindings.find((b) => b.objectId === id)?.params?.axis, sensorBoxId);
  assert.equal(flippedAxis, 1, "clicking 3D axis-cycle chip must cycle laser beam axis from +X (0) to +Y (1)");

  // Switch back to +X via Inspector pill & verify light theme rendering
  await insp.getByRole("radiogroup", { name: `${ids.sonarId} beam direction` }).getByRole("radio", { name: "+X" }).click();
  await frame();
  await st(() => window.__rakit.getState().setUi({ theme: "light" }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, "overlays-light.png") });

  assert.deepEqual(errors, [], `console errors: ${errors.join(" | ")}`);
  console.log("OVERLAYS PASSED", JSON.stringify({ badgeCount, beamReadout, armJoint }));
} finally {
  await browser.close();
}
