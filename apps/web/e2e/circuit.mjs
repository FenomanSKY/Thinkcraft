// [Diubah oleh Codex - 2026-11-29] Gunakan judul part agar LED dan RGB LED dapat dipilih secara unik.
// Browser test for the circuit editor: add parts from the library, wire pins by clicking,
// drag a part, undo/redo, delete a wire, run with an unwired part (skipped with a notice) and
// check the wired servo actually moves. Needs both dev servers running.
// Usage: node apps/web/e2e/circuit.mjs [outDir]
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
const st = (fn, arg) => page.evaluate(fn, arg);
const part = (id) => st((id) => window.__rakit.getState().doc.parts.find((p) => p.id === id) ?? null, id);

await page.goto(URL);
await page.waitForFunction(() => !!window.__rakit);
// Fresh blank project, circuit view only.
await st(() => window.__rakit.getState().createProject("blank", "Circuit test"));
await page.getByRole("tab", { name: "Circuit" }).click();
await page.waitForSelector(".circuit-canvas2");

// Add a servo and a potentiometer from the library.
await page.locator(".lib-item", { hasText: "Micro servo" }).click();
await page.locator(".lib-item", { hasText: "Potentiometer" }).click();
const s0 = await part("servo1");
if (!s0) fail("servo1 not added from library");
if (!(await part("pot1"))) fail("pot1 not added from library");

// Wire servo1.signal -> D9 (part pin first), pot1.wiper -> A0 (board pin first).
const servoNode = page.locator(".part-node", { hasText: "servo1" });
await servoNode.getByRole("button", { name: /^signal pin/ }).click();
const d9 = page.getByRole("button", { name: "Board pin D9" });
await d9.click();
await page.getByRole("button", { name: "Board pin A0" }).click();
await page.locator(".part-node", { hasText: "pot1" }).getByRole("button", { name: /^wiper pin/ }).click();
// Incompatible: servo vcc (power) -> D3 must be refused.
await servoNode.getByRole("button", { name: /^vcc pin/ }).click();
await page.getByRole("button", { name: "Board pin D3" }).click();
await page.keyboard.press("Escape");
const s1 = await part("servo1");
const p1 = await part("pot1");
if (s1?.pins.signal !== "D9") fail(`servo1.signal not wired to D9: ${JSON.stringify(s1?.pins)}`);
if (p1?.pins.wiper !== "A0") fail(`pot1.wiper not wired to A0: ${JSON.stringify(p1?.pins)}`);
if (s1?.pins.vcc) fail(`power pin accepted a signal pin: ${s1.pins.vcc}`);
const wires = await page.locator(".wire-line").count();
if (wires !== 2) fail(`expected 2 drawn wires, got ${wires}`);

// Drag the servo card 120 px right / 60 px down.
const head = servoNode.locator(".part-tile");
const box = await head.boundingBox();
const cx = box.x + box.width / 2;
const cy = box.y + box.height / 2;
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx + 60, cy + 30, { steps: 5 });
await page.mouse.move(cx + 120, cy + 60, { steps: 5 });
await page.mouse.up();
const layout = await st(() => window.__rakit.getState().doc.file?.layout?.servo1);
// The servo was auto-placed at (380, 40); the drag moves it by (+120, +60) screen px = that / zoom in canvas px.
const zoom = parseFloat((await page.locator(".circuit .zoom .mono").textContent()) ?? "100") / 100;
const ex = 380 + 120 / zoom;
const ey = 40 + 60 / zoom;
if (!(layout && Math.abs(layout.x - ex) < 12 && Math.abs(layout.y - ey) < 12)) fail(`drag did not move servo1 to ~(${ex}, ${ey}) at zoom ${zoom}: ${JSON.stringify(layout)}`);
await page.screenshot({ path: join(out, "circuit-wired.png") });

// Undo the move, then the pot wire, then redo.
const before = await st(() => window.__rakit.getState().history.past.map((e) => e.command.label));
await page.locator(".workspace-head").click();
await page.keyboard.press("Control+z"); // move
await page.keyboard.press("Control+z"); // pot wire
const afterUndo = await part("pot1");
if (afterUndo?.pins.wiper) fail(`undo did not remove pot wire: ${JSON.stringify(afterUndo.pins)}`);
await page.keyboard.press("Control+y");
if ((await part("pot1"))?.pins.wiper !== "A0") fail("redo did not restore pot wire");

// Select the servo signal wire and delete it, then rewire with the inspector dropdown.
const hit = page.locator(".wire-hit").first();
await hit.dispatchEvent("pointerdown");
await page.keyboard.press("Delete");
const afterDelete = (await page.locator(".wire-line").count());
await page.locator(".part-tile", { hasText: "servo1" }).click();
await page.getByLabel("servo1 signal pin").selectOption("D9");
if ((await part("servo1"))?.pins.signal !== "D9") fail("inspector dropdown did not wire servo1.signal");

// An unwired LED: Run should skip it with a notice, and the servo should follow the pot.
await page.getByTitle("Add LED to the circuit", { exact: true }).click();
await st(() => window.__rakit.getState().setSketch(`#include <Servo.h>
Servo s;
void setup() { s.attach(9); Serial.begin(9600); Serial.println("ready"); }
void loop() { int v = analogRead(A0); s.write(map(v, 0, 1023, 0, 180)); delay(20); }
`));
await st(() => window.__rakit.getState().updatePartProps("pot1", { position: 0.25 }));
await page.getByRole("button", { name: "Run", exact: true }).click();
await page.waitForFunction(() => window.__rakit.getState().sim.state === "running", null, { timeout: 120000 });
await page.waitForTimeout(2500);
const notice = await page.locator(".toast").textContent().catch(() => "");
const angle = await st(() => window.__rakit.getState().partStates.servo1?.angle);
await page.screenshot({ path: join(out, "circuit-running.png") });
await page.getByRole("button", { name: /Pause/ }).click();
if (!/led1/.test(notice ?? "")) fail(`no unwired notice for led1: ${notice}`);
if (!(typeof angle === "number" && angle > 35 && angle < 55)) fail(`servo angle ${angle} not ~45 (pot 25%)`);

// Remove the LED via the inspector button.
await page.locator(".part-tile", { hasText: "led1" }).click();
await page.getByRole("button", { name: "Remove led1" }).click();
if (await part("led1")) fail("led1 not removed");

const realErrors = errors.filter((e) => !/favicon|DevTools|GPU stall|WebGL/i.test(e));
console.log(JSON.stringify({ servoPins: s1?.pins, potPins: p1?.pins, wires, layout, afterDelete, angle, notice, history: before.slice(-4), consoleErrors: realErrors }, null, 1));
if (realErrors.length) fail(`console errors: ${realErrors.join(" | ")}`);
await browser.close();
console.log(process.exitCode ? "CIRCUIT FAILED" : "CIRCUIT PASSED");
