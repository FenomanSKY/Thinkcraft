// Browser smoke test: open the app, compile + run the starter sketch, turn the pot,
// press the button, check serial output, servo angle and undo. Needs both dev servers running:
//   npm run dev -w @rakit/server   and   npm run dev -w @rakit/web
// Usage: node apps/web/e2e/smoke.mjs [outDir]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const URL = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";
const fail = (m) => { console.error("FAIL:", m); process.exitCode = 1; };

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

await page.goto(URL);
await page.waitForFunction(() => document.querySelector(".statusbar")?.textContent?.includes("arduino-cli"), null, { timeout: 15000 });
await page.screenshot({ path: join(out, "home.png") });
await page.getByRole("button", { name: /Starter sandbox/ }).click();

await page.waitForSelector(".monaco-editor", { timeout: 30000 });
// Run (compiles first)
await page.getByRole("button", { name: "Run", exact: true }).click();
await page.waitForFunction(() => document.querySelector(".status")?.textContent?.includes("Running"), null, { timeout: 90000 });
await page.waitForTimeout(2500);

// Turn the pot to ~80 %
await page.locator(".part-tile", { hasText: "pot1" }).click();
await page.getByLabel("Potentiometer position").fill("0.8");
await page.waitForTimeout(1500);

// Hold the button
await page.locator(".part-tile", { hasText: "btn1" }).click();
const press = page.getByRole("button", { name: "Hold to press" });
await press.hover();
await page.mouse.down();
await page.waitForTimeout(600);
const ledOn = await page.locator(".part-tile", { hasText: "led1" }).textContent();
await page.mouse.up();

await page.getByRole("tab", { name: "Serial Monitor" }).click();
await page.waitForTimeout(400);
const serial = await page.locator(".serial-out").textContent();
await page.screenshot({ path: join(out, "workbench-running.png") });

// Only complete lines: the last one may still be arriving.
const lines = (serial ?? "").split("\n").slice(0, -1).filter((l) => l.startsWith("pot:"));
const last = lines.at(-1) ?? "";
const pot = Number(/pot:(\d+)/.exec(last)?.[1]);
const servoText = await page.locator(".part-tile", { hasText: "servo1" }).locator(".value").textContent();
const angle = Number(/(\d+)°/.exec(servoText ?? "")?.[1]);

if (!(serial ?? "").includes("Rakit starter ready")) fail("starter banner missing in Serial");
if (!(pot > 780 && pot < 860)) fail(`pot reading ${pot} not ~818`);
if (!(angle > 135 && angle < 155)) fail(`servo angle ${angle} not ~144`);
if (!ledOn?.includes("ON")) fail(`LED not ON while button held: ${ledOn}`);

// Undo the pot change via toolbar
await page.getByRole("button", { name: "Undo" }).first().click();
const potAfterUndo = await page.locator(".part-tile", { hasText: "pot1" }).textContent();
if (!potAfterUndo?.includes("50%")) fail(`undo did not restore pot: ${potAfterUndo}`);

// Plotter + light theme screenshot
await page.getByRole("tab", { name: "Plotter" }).click();
await page.getByRole("button", { name: "Toggle theme" }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: join(out, "workbench-plotter-light.png") });

// Compile error marker
await page.getByRole("button", { name: "Toggle theme" }).click();
await page.getByRole("button", { name: /Pause/ }).click();
await page.getByRole("tab", { name: "Code" }).click();
await page.locator(".monaco-editor .view-lines").click();
await page.keyboard.press("Control+End");
await page.keyboard.press("Enter");
await page.keyboard.type("int broken = ", { delay: 20 });
await page.waitForTimeout(300);
await page.getByRole("button", { name: "Compile" }).click();
try {
  await page.waitForSelector(".errorbar", { timeout: 90000 });
} catch (e) {
  await page.screenshot({ path: join(out, "debug-no-errorbar.png") });
  throw e;
}
const errText = await page.locator(".errorbar").textContent();
await page.screenshot({ path: join(out, "workbench-compile-error.png") });

// ---- Sortir Tomat template: create, run; the 3D physics rolls the ripe red 120 g tomato onto the plate, save ----
await page.getByRole("button", { name: "Projects" }).first().click();
await page.locator(".cards .card", { hasText: "Sortir Tomat" }).click();
await page.waitForSelector(".monaco-editor", { timeout: 30000 });
await page.getByRole("button", { name: "Run", exact: true }).click();
await page.waitForFunction(() => document.querySelector(".status")?.textContent?.includes("Running"), null, { timeout: 120000 });
// Wait until setup() (incl. scale.tare) has finished, like putting the tomato on after power-up.
await page.getByRole("tab", { name: "Serial Monitor" }).click();
await page.waitForFunction(() => /READY/.test(document.querySelector(".serial-out")?.textContent ?? ""), null, { timeout: 30000 });
// The load cell and colour sensor are bound to the 3D weigh plate (sensor:massGrams / sensor:rgb).
// Wait for the whole line (incl. its newline): a partially received line would fail the check.
await page.waitForFunction(() => /MATANG BESAR -> jalur \d+\r?\n/.test(document.querySelector(".serial-out")?.textContent ?? ""), null, { timeout: 60000 }).catch(() => {});
const tomatoSerial = (await page.locator(".serial-out").textContent()) ?? "";
const tomatoLine = tomatoSerial.split(/\r?\n/).filter((l) => l.includes("->")).at(-1) ?? "";
await page.screenshot({ path: join(out, "tomato-running.png") });
if (!/MATANG BESAR -> jalur 1/.test(tomatoSerial)) fail(`tomato not sorted as MATANG BESAR jalur 1: ${tomatoLine}`);
await page.keyboard.press("Control+s");
await page.waitForFunction(() => document.querySelector(".statusbar")?.textContent?.includes("Saved locally"), null, { timeout: 10000 }).catch(() => fail("save state not 'Saved'"));
await page.getByRole("button", { name: /Pause/ }).click();
await page.getByRole("button", { name: "Projects" }).first().click();
await page.waitForTimeout(800);
const recent = await page.locator(".recent").textContent().catch(() => "");
if (!recent?.includes("Sortir Tomat")) fail("saved project not listed in Recent projects");
console.log("tomato:", tomatoLine.trim());

const realErrors = errors.filter((e) => !/favicon|DevTools/i.test(e));
console.log(JSON.stringify({ pot, angle, ledOn: ledOn?.trim(), potAfterUndo: potAfterUndo?.trim(), errText, serialLines: lines.length, consoleErrors: realErrors }, null, 1));
if (realErrors.length) fail(`console errors: ${realErrors.join(" | ")}`);
await browser.close();
console.log(process.exitCode ? "SMOKE FAILED" : "SMOKE PASSED");
