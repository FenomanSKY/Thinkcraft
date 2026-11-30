// Block editor e2e: switch the starter sandbox to blocks (confirm bar), check the generated Blink
// sketch, edit a number field, run it (LED on D13 blinks), then undo back to text.
// Needs both dev servers running. Usage: node apps/web/e2e/blocks.mjs [outDir]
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
await page.getByRole("button", { name: /Starter sandbox/ }).click();
await page.waitForSelector(".monaco-editor", { timeout: 30000 });
const textBefore = await page.evaluate(() => document.querySelector(".monaco-editor")?.textContent ?? "");

// Switch to blocks: a confirm bar appears first, nothing changes until "Use blocks".
const mode = page.getByRole("group", { name: "Code editor mode" });
await mode.getByRole("button", { name: "Blocks" }).click();
const bar = page.getByRole("alertdialog", { name: "Switch to blocks" });
await bar.waitFor();
if (!(await page.locator(".monaco-editor").count())) fail("editor changed before confirming");
await bar.getByRole("button", { name: "Use blocks" }).click();
await page.waitForSelector(".blocks-ws .blocklySvg", { timeout: 15000 });
await page.waitForTimeout(500);
const code = page.getByLabel("Generated code");
let gen = (await code.textContent()) ?? "";
if (!gen.includes("pinMode(13, OUTPUT);")) fail("generated code has no pinMode(13, OUTPUT)");
if (!gen.includes("delay(500);")) fail("generated code has no delay(500)");
const blockCount = await page.locator(".blocks-ws .blocklyDraggable").count();
if (blockCount < 6) fail(`only ${blockCount} blocks rendered`);
await page.screenshot({ path: join(out, "blocks-starter.png") });

// Edit the first delay number field: 500 → 200.
const fields = page.locator(".blocks-ws .blocklyEditableText, .blocks-ws .blocklyEditableField").filter({ hasText: /^500$/ });
await fields.first().click();
const input = page.locator(".blocklyHtmlInput");
await input.waitFor({ timeout: 5000 });
await input.fill("200");
await input.press("Enter");
await page.waitForTimeout(800);
gen = (await code.textContent()) ?? "";
if (!gen.includes("delay(200);")) fail("edited field did not reach the generated code");

// Run: blocks code compiles and drives the LED on D13.
await page.getByRole("button", { name: "Run", exact: true }).click();
await page.waitForFunction(() => document.querySelector(".status")?.textContent?.includes("Running"), null, { timeout: 120000 });
const seen = new Set();
for (let i = 0; i < 20; i++) {
  const t = (await page.locator(".part-tile", { hasText: "led1" }).textContent()) ?? "";
  seen.add(t.includes("ON") ? "on" : "off");
  await page.waitForTimeout(150);
}
if (seen.size < 2) fail(`LED did not blink (states seen: ${[...seen]})`);
await page.screenshot({ path: join(out, "blocks-running.png") });
await page.getByRole("button", { name: "Stop", exact: true }).click().catch(() => {});

// Undo the field edit (workspace reloads), then undo the switch (back to the text editor).
await page.getByRole("button", { name: "Undo" }).click();
await page.waitForTimeout(500);
gen = (await code.textContent()) ?? "";
if (!gen.includes("delay(500);") || gen.includes("delay(200);")) fail("undo did not restore delay(500)");
const fieldText = await page.locator(".blocks-ws .blocklyEditableText, .blocks-ws .blocklyEditableField").filter({ hasText: /^500$/ }).count();
if (fieldText < 2) fail(`workspace not reloaded after undo (${fieldText} fields show 500)`);
await page.getByRole("button", { name: "Undo" }).click();
await page.waitForSelector(".monaco-editor", { timeout: 15000 });
await page.waitForTimeout(500);
const textAfter = await page.evaluate(() => document.querySelector(".monaco-editor")?.textContent ?? "");
if (textAfter.slice(0, 200) !== textBefore.slice(0, 200)) fail("undo did not restore the original text sketch");

const real = errors.filter((e) => !/favicon|ResizeObserver/.test(e));
if (real.length) fail("console errors: " + real.join(" | "));
console.log(process.exitCode ? "blocks e2e FAILED" : "blocks e2e PASSED", { blockCount, states: [...seen] });
await browser.close();
