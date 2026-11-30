// Browser test for the 3D object Inspector + binding editor (Sortir Tomat template).
// Needs both dev servers running. Usage: node apps/web/e2e/inspector.mjs [outDir]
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
const obj = (id) => st((id) => window.__rakit.getState().doc.scene.objects.find((o) => o.id === id), id);
const bindings = () => st(() => window.__rakit.getState().doc.file.bindings);
const insp = page.locator(".inspector");

await page.goto(URL);
await page.locator(".cards .card", { hasText: "Sortir Tomat" }).click();
await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
await page.getByRole("tab", { name: "World" }).click();
await page.waitForTimeout(800);

// 1. Select the exit ramp: the Inspector shows its name and transform.
await st(() => window.__rakit.getState().setWorldSelection(["exit_ramp"]));
await insp.getByLabel("Name").waitFor({ timeout: 5000 });
if ((await insp.getByLabel("Name").inputValue()) !== "Exit ramp") fail("name field");
if ((await insp.getByLabel("Position X").inputValue()) !== "154") fail("position X field");

// 2. Edit position X (Enter commits), undo / redo.
await insp.getByLabel("Position X").fill("160");
await insp.getByLabel("Position X").press("Enter");
if ((await obj("exit_ramp")).transform.position[0] !== 160) fail("position X not applied");
await st(() => window.__rakit.getState().undo());
if ((await obj("exit_ramp")).transform.position[0] !== 154) fail("undo position");
if ((await insp.getByLabel("Position X").inputValue()) !== "154") fail("field did not follow undo");
await st(() => window.__rakit.getState().redo());
if ((await obj("exit_ramp")).transform.position[0] !== 160) fail("redo position");

// 3. Size, rename, physics body, mass.
await insp.getByLabel("Size H").fill("6");
await insp.getByLabel("Size H").press("Tab");
if ((await obj("exit_ramp")).dimensions[2] !== 6) fail("size H");
await insp.getByLabel("Name").fill("Chute");
await insp.getByLabel("Name").press("Enter");
if ((await obj("exit_ramp")).name !== "Chute") fail("rename");
await insp.getByLabel("Physics body").selectOption("dynamic");
if ((await obj("exit_ramp")).physics.body !== "dynamic") fail("physics body");
await insp.getByLabel("Mass").fill("250");
await insp.getByLabel("Mass").press("Enter");
if (Math.abs((await obj("exit_ramp")).physics.massKg - 0.25) > 1e-9) fail("mass");
// A bad entry is ignored and the field restores the value.
await insp.getByLabel("Position Y").fill("");
await insp.getByLabel("Position Y").press("Enter");
if ((await insp.getByLabel("Position Y").inputValue()) !== "0") fail("empty field not restored");
if ((await obj("exit_ramp")).transform.position[1] !== 0) fail("invalid input applied");

// 4. Existing bindings: the diverter arm is driven by servo1; edit its offset.
await st(() => window.__rakit.getState().setWorldSelection(["diverter_arm"]));
await insp.locator(".binding-row", { hasText: "Angle turns it about Z" }).waitFor({ timeout: 5000 });
await insp.getByLabel("servo1 angle:rotateZ offset").fill("-40");
await insp.getByLabel("servo1 angle:rotateZ offset").press("Enter");
const arm = (await bindings()).find((b) => b.objectId === "diverter_arm");
if (arm?.params?.offset !== -40 || arm?.params?.scale !== 0.5) fail(`binding params ${JSON.stringify(arm?.params)}`);
await page.screenshot({ path: join(out, "inspector-object.png") });

// 5. Add a read binding: the end plate becomes a mass sensor for scale1; undo removes both.
await st(() => window.__rakit.getState().setWorldSelection(["end_plate"]));
await insp.getByLabel("Binding part").selectOption("scale1");
await insp.getByLabel("Binding effect").selectOption("sensor:massGrams");
const before = (await bindings()).length;
await insp.getByRole("button", { name: "+ Bind" }).click();
if ((await bindings()).length !== before + 1) fail("binding not added");
if ((await obj("end_plate")).meta?.sensor !== "mass") fail("sensor meta not set");
await insp.locator(".binding-row", { hasText: "Weigh what rests on it" }).waitFor({ timeout: 3000 }).catch(() => fail("new binding not listed"));
await page.screenshot({ path: join(out, "inspector-binding.png") });
await st(() => window.__rakit.getState().undo());
if ((await bindings()).length !== before) fail("undo add binding");
if ((await obj("end_plate")).meta?.sensor) fail("undo did not clear sensor meta");

// 6. Add + remove a write binding.
await insp.getByLabel("Binding part").selectOption("stopper1");
await insp.getByLabel("Binding effect").selectOption("energized:glow");
await insp.getByRole("button", { name: "+ Bind" }).click();
await insp.getByRole("button", { name: "Remove binding stopper1 energized:glow" }).click();
if ((await bindings()).length !== before) fail("remove binding");

// 7. Multi-select summary, then a circuit part takes the Inspector back.
await st(() => window.__rakit.getState().setWorldSelection(["tomato_1", "tomato_2"]));
await insp.getByText("2 objects").waitFor({ timeout: 3000 }).catch(() => fail("multi-select summary"));
await st(() => window.__rakit.getState().setUi({ selection: "servo1" }));
await insp.getByText("Pins").waitFor({ timeout: 3000 }).catch(() => fail("part inspector did not return"));

console.log(JSON.stringify({ bindings: (await bindings()).length, consoleErrors: errors }, null, 1));
if (errors.length) fail("console errors");
await browser.close();
console.log(process.exitCode ? "INSPECTOR FAILED" : "INSPECTOR PASSED");
