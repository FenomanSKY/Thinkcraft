// [Diubah oleh Gemini - 2026-12-07] Browser E2E lengkap untuk Circuit Editor bergaya Tinkercad: pan/zoom bebas, breadboard 400-lubang fungsional + sorotan strip hijau, resistor 4-gelang + arus LED + warning over-current, Bebas Kabel, Rapikan Kabel, dan rotasi komponen.
// Usage: node apps/web/e2e/circuit-tinkercad.mjs [outDir]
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

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(URL);
  await page.waitForFunction(() => !!window.__rakit);
  await page.evaluate(() => window.__rakit.getState().createProject("blank", "Tinkercad Circuit QA"));
  await page.getByRole("tab", { name: "Circuit" }).click();
  await page.waitForSelector(".circuit-canvas2");
  await page.waitForTimeout(200);

  // 1. Free canvas pan & wheel zoom (must NOT lock or snap back to Fit!)
  const getTransform = () =>
    page.evaluate(() => {
      const el = document.querySelector(".circuit-canvas2");
      const m = el?.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/);
      return m ? { panX: Number(m[1]), panY: Number(m[2]), zoom: Number(m[3]) } : null;
    });

  const beforePan = await getTransform();
  assert.ok(beforePan, "circuit canvas transform readable");

  const vpBox = await page.locator(".circuit-scroll").boundingBox();
  const panStartX = vpBox.x + vpBox.width - 80;
  const panStartY = vpBox.y + vpBox.height - 80;
  await page.mouse.move(panStartX, panStartY);
  await page.mouse.down();
  await page.mouse.move(panStartX + 140, panStartY + 75, { steps: 6 });
  await page.mouse.up();

  const afterPan = await getTransform();
  assert.ok(Math.abs(afterPan.panX - (beforePan.panX + 140)) < 5, `panX shifted freely: ${beforePan.panX} -> ${afterPan.panX}`);
  assert.ok(Math.abs(afterPan.panY - (beforePan.panY + 75)) < 5, `panY shifted freely: ${beforePan.panY} -> ${afterPan.panY}`);

  // Mouse wheel zoom centered at cursor
  await page.mouse.move(vpBox.x + 300, vpBox.y + 300);
  await page.mouse.wheel(0, -180);
  await page.waitForTimeout(100);
  const afterZoom = await getTransform();
  assert.ok(afterZoom.zoom > afterPan.zoom + 0.05, `wheel zoomed in: ${afterPan.zoom} -> ${afterZoom.zoom}`);

  // Adding a part must NOT reset/lock camera back to Fit!
  await page.getByTitle("Add Resistor to the circuit", { exact: true }).click();
  await page.waitForTimeout(150);
  const afterAddCam = await getTransform();
  assert.equal(afterAddCam.zoom, afterZoom.zoom, "adding part must NOT reset user zoom");
  assert.equal(afterAddCam.panX, afterZoom.panX, "adding part must NOT reset user panX");

  // Reset framing cleanly for the interactive circuit build.
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await page.waitForTimeout(150);

  // 2. Breadboard functional green strip highlight check (a10..e10 connected, f10 isolated across DIP trench!)
  await page.locator('[data-bb-hole="bb.c10"]').hover();
  await page.waitForTimeout(80);
  const stripCheck = await page.evaluate(() => {
    const q = (id) => document.querySelector(`[data-bb-hole="${id}"]`)?.getAttribute("data-bb-connected") === "true";
    return {
      a10: q("bb.a10"), b10: q("bb.b10"), c10: q("bb.c10"), d10: q("bb.d10"), e10: q("bb.e10"),
      f10: q("bb.f10"), c11: q("bb.c11"),
    };
  });
  assert.deepEqual(stripCheck, { a10: true, b10: true, c10: true, d10: true, e10: true, f10: false, c11: false });

  // Power rail hover lights up all 25 holes on top+ rail
  await page.locator('[data-bb-hole="bb.tp_5"]').hover();
  await page.waitForTimeout(80);
  const railCount = await page.locator('[data-bb-group="bb.rail:top+"][data-bb-connected="true"]').count();
  assert.equal(railCount, 25, "hovering top+ rail highlights all 25 connected holes");

  // 3. Build real Tinkercad breadboard + Resistor 220Ω + LED circuit AND simulate!
  await page.getByTitle("Add LED to the circuit", { exact: true }).click();
  await page.getByTitle("Add LED to the circuit", { exact: true }).click(); // led2 directly wired without resistor (overcurrent test)
  await page.evaluate(() => {
    const s = window.__rakit.getState();
    // Place resistor1 & led1 neatly beside/above breadboard and wire through breadboard strips!
    s.movePart("res1", 430, 120);
    s.movePart("led1", 560, 100);
    s.movePart("led2", 560, 260);
    // Safe circuit via breadboard + 220Ω resistor:
    // UNO D13 -> bb.e10 -> (col 10) -> bb.a10 -> res1.t1 -> [220Ω] -> res1.t2 -> bb.a15 -> (col 15) -> bb.e15 -> led1.anode -> led1.cathode -> bb.e18 -> bb.tn_18 -> bb.tn_2 -> UNO GND
    s.addWire("uno.D13", "bb.e10", { color: "#e6be4c" });
    s.addWire("bb.a10", "res1.t1", { color: "#4caf6a" });
    s.addWire("res1.t2", "bb.a15", { color: "#4f9cf9" });
    s.addWire("bb.e15", "led1.anode", { color: "#ee8844" });
    s.addWire("led1.cathode", "bb.e18", { color: "#525b63" });
    s.addWire("bb.a18", "bb.tn_18", { color: "#525b63" });
    s.addWire("bb.tn_2", "uno.GND", { color: "#525b63" });
    // Unsafe direct LED without resistor on D12 (should trigger Tinkercad overcurrent burst badge!)
    s.addWire("led2.anode", "uno.D12", { color: "#e5534b" });
    s.addWire("led2.cathode", "uno.GND", { color: "#525b63" });
    s.setSelectedWire(null);
    s.setSketch(`void setup() {
  pinMode(13, OUTPUT);
  pinMode(12, OUTPUT);
  digitalWrite(13, HIGH);
  digitalWrite(12, HIGH);
}
void loop() { delay(50); }
`);
  });

  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(() => {
    const s = window.__rakit.getState();
    return s.sim.state === "running" && s.partStates.led1?.on === true && s.partStates.led2?.on === true;
  }, null, { timeout: 120000 });
  await page.waitForTimeout(300);

  // Verify led1 (via breadboard + 220Ω resistor) is SAFE OK with NO overcurrent badge, while led2 (no resistor) shows Tinkercad overcurrent burst badge!
  const led1Status = await page.locator('[data-part-id="led1"] [data-led-status]').getAttribute("data-led-status");
  const led2Status = await page.locator('[data-part-id="led2"] [data-led-status]').getAttribute("data-led-status");
  const led1Burst = await page.locator('[data-part-id="led1"] [data-overcurrent="true"]').count();
  const led2Burst = await page.locator('[data-part-id="led2"] [data-overcurrent="true"]').count();
  assert.equal(led1Status, "ok", `led1 with 220Ω resistor via breadboard should be ok, got ${led1Status}`);
  assert.equal(led1Burst, 0, "led1 with 220Ω resistor must have no overcurrent badge");
  assert.equal(led2Status, "overcurrent", `led2 without resistor must report overcurrent, got ${led2Status}`);
  assert.equal(led2Burst, 1, "led2 without resistor must display Tinkercad overcurrent warning badge");

  await page.screenshot({ path: join(out, "circuit-tinkercad-resistor-led.png") });

  // 4. Live resistor color-band & brightness effect check (change res1 from 220Ω to 10kΩ in Inspector!)
  await page.locator('[data-part-id="res1"] .part-tile').click();
  const band3Before = await page.locator('[data-part-id="res1"] [data-band="3"]').getAttribute("fill");
  await page.getByRole("button", { name: "10 kΩ", exact: true }).click();
  await page.waitForTimeout(150);
  const band3After = await page.locator('[data-part-id="res1"] [data-band="3"]').getAttribute("fill");
  assert.notEqual(band3Before, band3After, "resistor multiplier color band updates live (brown -> orange)");
  const led1DimStatus = await page.locator('[data-part-id="led1"] [data-led-status]').getAttribute("data-led-status");
  assert.equal(led1DimStatus, "dim", `led1 through 10kΩ resistor must dim realistically, got ${led1DimStatus}`);
  // Restore 220 Ω
  await page.getByRole("button", { name: "220 Ω", exact: true }).click();
  await page.getByRole("button", { name: /Stop/ }).click();

  // 5. Mode 1: Bebas Kabel (click-to-bend while drawing, drag bend handle, key 1-9 color, curved toggle)
  await page.getByRole("button", { name: "Board pin D7" }).click();
  const d7Box = await page.getByRole("button", { name: "Board pin D7" }).boundingBox();
  const bb22Box = await page.locator('[data-bb-hole="bb.e22"]').boundingBox();
  // Click 2 empty canvas points to place 2 custom bends!
  await page.mouse.click(d7Box.x + 120, d7Box.y - 35);
  await page.waitForTimeout(80);
  await page.mouse.click(bb22Box.x + 150, bb22Box.y - 40);
  await page.waitForTimeout(80);
  await page.locator('[data-bb-hole="bb.e22"]').click();
  await page.waitForTimeout(150);

  const customWireCount = await page.locator('.wire[data-wire-custom="true"]').count();
  assert.equal(customWireCount, 1, "Bebas Kabel created 1 custom-bent wire");
  const bendHandles = await page.locator(".wire-bend-handle").count();
  assert.equal(bendHandles, 2, "selected custom wire shows 2 draggable bend handles");

  // Drag first bend handle freely
  const h0 = await page.locator('[data-wire-bend="0"]').boundingBox();
  const wpBefore = await page.evaluate(() => {
    const s = window.__rakit.getState();
    const w = s.doc.file?.wires.find((x) => x.id === s.selectedWireId);
    return w?.waypoints?.[0] ?? null;
  });
  await page.mouse.move(h0.x + h0.width / 2, h0.y + h0.height / 2);
  await page.mouse.down();
  await page.mouse.move(h0.x + h0.width / 2 + 45, h0.y + h0.height / 2 - 25, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  const wpAfter = await page.evaluate(() => {
    const s = window.__rakit.getState();
    const w = s.doc.file?.wires.find((x) => x.id === s.selectedWireId);
    return w?.waypoints?.[0] ?? null;
  });
  assert.ok(wpAfter && Math.hypot(wpAfter.x - wpBefore.x, wpAfter.y - wpBefore.y) > 20, "bend handle dragged wire waypoint freely");

  // Press '3' shortcut for green wire color + toggle Curved (Lengkung)
  await page.keyboard.press("3");
  await page.locator(".wire-floatbar").getByRole("button", { name: /Siku halus|Lengkung/ }).click();
  await page.waitForTimeout(120);
  const styledWire = await page.evaluate(() => {
    const s = window.__rakit.getState();
    return s.doc.file?.wires.find((x) => x.id === s.selectedWireId) ?? null;
  });
  assert.equal(styledWire?.color, "#4caf6a", "key '3' set wire color to green");
  assert.equal(styledWire?.curved, true, "toggled wire to smooth curved mode");

  await page.screenshot({ path: join(out, "circuit-tinkercad-freewire.png") });

  // 6. Mode 2: Rapikan Kabel (auto-tidy clears messy bends and uses non-stacking router; Ctrl+Z undoes cleanly!)
  await page.locator(".circuit-tools").getByRole("button", { name: /Rapikan kabel/ }).click();
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.wire[data-wire-custom="true"]').count(), 0, "Rapikan kabel tidied all custom wires");

  await page.locator(".workspace-head").click();
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(120);
  assert.equal(await page.locator('.wire[data-wire-custom="true"]').count(), 1, "Ctrl+Z restored custom bends after Rapikan kabel");

  // 7. Rotate component with R key
  await page.locator('[data-part-id="res1"] .part-tile').click();
  await page.keyboard.press("r");
  await page.waitForTimeout(100);
  assert.equal(await page.locator('[data-part-id="res1"]').getAttribute("data-part-rot"), "90", "R key rotated resistor 90°");

  // Light theme capture of the breadboard + resistor + LED demo
  await page.evaluate(() => window.__rakit.getState().setUi({ theme: "light" }));
  await page.waitForTimeout(120);
  await page.screenshot({ path: join(out, "circuit-tinkercad-light.png") });
  await page.evaluate(() => window.__rakit.getState().setUi({ theme: "dark" }));

  // 8. Capture complex Sortir Tomat v5.0 circuit with non-stacking tidy wires!
  const openedV5 = await page.evaluate(async () => {
    try {
      await window.__rakit.getState().openProject("sortir-tomat-v5-industrial");
      return true;
    } catch {
      return false;
    }
  });
  if (openedV5) {
    await page.getByRole("tab", { name: "Circuit" }).click();
    await page.waitForSelector(".circuit-canvas2");
    await page.getByRole("button", { name: "Fit", exact: true }).click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(out, "circuit-sortir-v5-tidy.png") });
  }

  const realErrors = errors.filter((e) => !/favicon|DevTools|GPU stall|WebGL/i.test(e));
  assert.deepEqual(realErrors, [], `console errors: ${realErrors.join(" | ")}`);
  console.log("CIRCUIT TINKERCAD PASSED");
} finally {
  await browser.close();
}
