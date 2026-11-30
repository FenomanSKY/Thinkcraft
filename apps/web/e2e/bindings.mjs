// [Diubah oleh Codex - 2026-11-30] E2E binding MPU6050, RGB, sonar dan LCD memakai firmware AVR fixture.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "apps/web/e2e/out";
const url = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";
const hex = readFileSync(new URL("../../../packages/sim-core/test/fixtures/parts-lcd-motor/parts-lcd-motor.hex", import.meta.url), "utf8");
const i2c = { sda: "A4", scl: "A5", vcc: "5V", gnd: "GND" };
const parts = [
  { id: "imu", kind: "mpu6050", pins: i2c, props: { address: "0x68" } },
  { id: "rgb", kind: "rgb-led", pins: { r: "D9", g: "D5", b: "D6", common: "GND" }, props: {} },
  { id: "sonar", kind: "hc-sr04", pins: { trig: "D2", echo: "D4", vcc: "5V", gnd: "GND" }, props: {} },
  { id: "lcd", kind: "lcd-i2c", pins: i2c, props: { address: "0x3F", cols: 16, rows: 2 } },
];
const object = (id, name, shape, position, dimensions, color) => ({
  id, name, kind: "shape", shape, color, dimensions, role: "solid",
  transform: { position, rotationDeg: [0, 0, 0] },
  physics: { body: "static", massKg: 0.15, friction: 0.45 },
});
const bundle = {
  id: "bindings-fixture",
  project: {
    format: "rakit-project", version: 1, name: "3D binding demo", board: "arduino:avr:uno",
    sketch: "sketch.ino", scene: "scene.json", parts, wires: [], bindings: [],
  },
  // Outputs are driven by the prebuilt AVR fixture. It has no MPU6050 or HC-SR04 read code.
  sketch: "// Prebuilt AVR test firmware",
  scene: { version: 1, units: "mm", upAxis: "Z", objects: [
    object("base", "Base", "box", [0, -11, 0], [224, 157, 4], "#536268"),
    object("imu-box", "MPU6050 mount", "box", [-67, -48, 13], [42, 39, 22], "#6fafaa"),
    object("rgb-sphere", "RGB indicator", "sphere", [-13, -16, 4], [37, 37, 37], "#adb8bd"),
    object("sonar-box", "Ultrasonic transmitter", "box", [-65, 35, 4], [20, 32, 20], "#6095b0"),
    object("target", "Range target", "box", [65, 35, 4], [30, 44, 42], "#bc8e68"),
    object("lcd-panel", "LCD panel", "box", [54, -49, 4], [98, 46, 12], "#2a3339"),
  ] },
};

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));

try {
  await page.goto(url);
  await page.waitForFunction(() => Boolean(window.__rakit));
  await page.evaluate(({ bundle, hex }) => {
    const store = window.__rakit;
    store.getState().openBundle(bundle);
    store.getState().setUi({ view: "world", libraryOpen: false, dockOpen: false, inspectorOpen: true });
    store.setState({ build: {
      status: "ok", builtSketch: bundle.sketch, result: { ok: true, hex, diagnostics: [], log: "", durationMs: 0 },
    } });
  }, { bundle, hex });

  const world = page.getByRole("region", { name: "3D world" });
  await world.locator("canvas").first().waitFor({ timeout: 30000 });
  const inspector = page.locator(".inspector");
  const select = (id) => page.evaluate((id) => window.__rakit.getState().setWorldSelection(id ? [id] : []), id);
  const bindings = () => page.evaluate(() => window.__rakit.getState().doc.file.bindings);
  async function bind(id, part, mapping) {
    await select(id);
    await inspector.getByLabel("Binding part").selectOption(part);
    await inspector.getByLabel("Binding effect").selectOption(mapping);
    await inspector.getByRole("button", { name: "+ Bind", exact: true }).click();
    await inspector.getByRole("button", { name: ["Remove binding", part, mapping].join(" ") }).waitFor();
  }

  await bind("imu-box", "imu", "sensor:motionAxes");
  await inspector.getByRole("button", { name: "Remove binding imu sensor:motionAxes" }).click();
  assert.equal((await bindings()).length, 0);
  await page.locator('button[aria-label="Undo"]').click();
  assert.equal((await bindings()).length, 1, "One undo restores the removed binding");
  await page.locator('button[aria-label="Undo"]').click();
  assert.equal((await bindings()).length, 0, "One undo removes the added binding");
  await page.locator('button[aria-label="Redo"]').click();

  await bind("rgb-sphere", "rgb", "hex:colorGlow");
  await bind("sonar-box", "sonar", "sensor:distanceCm");
  await bind("lcd-panel", "lcd", "text:screen");

  const run = () => page.getByRole("button", { name: "Run", exact: true }).click();
  const stop = () => page.getByRole("button", { name: "Stop", exact: true }).click();
  const near = (actual, expected) => Math.abs(actual - expected) < 0.015;
  await run();
  await page.waitForFunction(() => {
    const { sim, partStates } = window.__rakit.getState();
    return sim.state === "running" && sim.timeMs >= 100 && partStates.imu?.accelY === 0 && partStates.imu?.accelZ === 1;
  }, null, { timeout: 30000 });
  await stop();
  await page.waitForFunction(() => window.__rakit.getState().sim.state === "stopped");

  await select("imu-box");
  const rotation = inspector.getByLabel("Rotation X", { exact: true });
  await rotation.fill("30");
  await rotation.press("Enter");
  assert.equal(await page.evaluate(() =>
    window.__rakit.getState().doc.scene.objects.find(({ id }) => id === "imu-box").transform.rotationDeg[0]), 30);
  await select(null);
  await world.getByRole("button", { name: "Iso", exact: true }).click();
  await world.getByRole("button", { name: "Fit", exact: true }).click();
  await run();
  await page.waitForFunction(() => {
    const { imu, rgb, sonar, lcd } = window.__rakit.getState().partStates;
    return Math.abs(imu?.accelY - 0.5) < 0.015 && Math.abs(imu?.accelZ - 0.866) < 0.015
      && Math.abs(sonar?.distanceCm - 11.5) < 0.015
      && rgb?.r === 128 && rgb?.g === 64 && rgb?.b === 0
      && lcd?.displayOn === true && lcd?.text?.startsWith("Second LCD");
  }, null, { timeout: 30000 });

  const live = await page.evaluate(() => window.__rakit.getState().partStates);
  assert.ok(near(live.imu.accelX, 0) && near(live.imu.accelY, 0.5) && near(live.imu.accelZ, 0.866));
  assert.deepEqual([live.imu.gyroX, live.imu.gyroY, live.imu.gyroZ], [0, 0, 0]);
  assert.equal((await bindings()).length, 4);
  await page.evaluate(() => window.__rakit.getState().setUi({ selection: "imu", inspect: "part" }));
  await inspector.getByText("Live state", { exact: true }).waitFor();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({ path: join(out, "bindings.png") });
  assert.deepEqual(errors, []);
  await stop();
  console.log("BINDINGS PASSED", { imu: live.imu, distanceCm: live.sonar.distanceCm, rgb: live.rgb.hex, lcd: live.lcd.text.trim() });
} finally {
  await browser.close();
}
