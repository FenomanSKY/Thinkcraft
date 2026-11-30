// Browser test for the Assistant panel with the mock agent (server started with RAKIT_ASSISTANT_MOCK=1):
// ask → agent reads the project over MCP → three proposal cards → Apply / Reject → undo.
// Usage: node apps/web/e2e/assistant.mjs [outDir]
// [Diubah oleh Codex - 2026-11-29] Verifikasi picker, persistensi, Markdown, dan Stop.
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

await page.goto(URL);
await page.locator(".cards .card", { hasText: "Sortir Tomat" }).click();
await page.waitForSelector(".monaco-editor", { timeout: 30000 });
await page.getByRole("button", { name: "Assistant" }).click();
const panel = page.locator(".assistant");
await panel.waitFor({ timeout: 5000 });
await page.waitForFunction(() => window.__rakit.getState().assistant.providers.length > 0, null, { timeout: 45000 });
const providerPicker = panel.getByLabel("Assistant provider");
const modelPicker = panel.getByLabel("Assistant model");
await providerPicker.selectOption("mock");
await modelPicker.selectOption("mock-brief");
await page.reload();
await page.locator(".cards .card", { hasText: "Sortir Tomat" }).click();
await page.waitForSelector(".monaco-editor", { timeout: 30000 });
await page.getByRole("button", { name: "Assistant" }).click();
await modelPicker.locator('option[value="mock-brief"]').waitFor({ state: "attached", timeout: 45000 });
if (await providerPicker.inputValue() !== "mock" || await modelPicker.inputValue() !== "mock-brief") fail("picker did not persist after reload");

await page.setViewportSize({ width: 1280, height: 640 });
await panel.getByLabel("Ask the assistant").fill("Summarize the project");
const posted = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/assistant/sessions"));
await panel.getByRole("button", { name: "Send" }).click();
const askResponse = await posted;
if (askResponse.request().postDataJSON().model !== "mock-brief") fail("request did not send selected model");
if (!askResponse.ok()) throw new Error(`Markdown request failed: ${await askResponse.text()}`);
const markdownReply = panel.locator(".reply ol li").last();
await markdownReply.or(panel.getByRole("alert")).first().waitFor({ timeout: 60000 });
if (!(await markdownReply.isVisible())) throw new Error(`Markdown reply failed: ${await panel.getByRole("alert").textContent()}`);
if (await panel.locator(".reply strong").textContent() !== "Project context") fail("bold text not rendered");
if (await panel.locator(".reply code").textContent() !== "sketch.ino") fail("inline code not rendered");
if (await providerPicker.locator('option[value="antigravity"]:enabled').count()) {
  await providerPicker.selectOption("antigravity");
  if ((await modelPicker.inputValue()).endsWith("-low")) fail("Antigravity exposed a low-effort default");
}
await page.screenshot({ path: join(out, "assistant-models.png") });
await providerPicker.selectOption("mock");
if (await modelPicker.inputValue() !== "mock-brief") fail("switching providers lost the Mock Brief selection");
await page.setViewportSize({ width: 1440, height: 900 });

await panel.getByLabel("Ask the assistant").fill("Wait for stop");
await panel.getByRole("button", { name: "Send" }).click();
await page.waitForFunction(() => Boolean(window.__rakit.getState().assistant.sessionId));
const stopRequest = page.waitForResponse((response) => response.url().endsWith("/cancel"));
await panel.getByRole("button", { name: "Stop" }).click();
if ((await (await stopRequest).json()).status !== "cancelled") fail("server session was not cancelled");
await panel.getByRole("alert").filter({ hasText: "Stopped." }).waitFor();

// Context chips toggle.
await panel.getByRole("button", { name: "+ Serial log" }).click();
if (!(await st(() => window.__rakit.getState().assistant.include.serial))) fail("serial chip did not toggle");

const partsBefore = await st(() => window.__rakit.getState().doc.parts.length);
const bindingsBefore = await st(() => window.__rakit.getState().doc.file.bindings.length);
await panel.getByLabel("Ask the assistant").fill("Add a status LED and recolour the arm");
await panel.getByRole("button", { name: "Send" }).click();
await panel.getByText("Working…").waitFor({ timeout: 5000 }).catch(() => fail("no working state"));
await page.locator(".proposal").first().waitFor({ timeout: 180000 });
const cards = await page.locator(".proposal .proposal-head b").allTextContents();
if (cards.join(",") !== "Sketch,Circuit,World") fail(`cards ${cards}`);
const reply = await page.locator(".msg.assistant .reply").last().textContent();
if (!/I read \d+ parts/.test(reply ?? "")) fail(`reply "${reply}"`);
const diff = await page.locator(".proposal", { hasText: "Sketch" }).locator(".proposal-diff .add").allTextContents();
if (!diff.some((l) => l.includes("pinMode(PIN_LED_AI, OUTPUT)"))) fail("sketch diff does not show the added line");
await page.screenshot({ path: join(out, "assistant-cards.png") });

// Nothing changed yet.
if ((await st(() => window.__rakit.getState().doc.parts.length)) !== partsBefore) fail("proposal applied without Apply");

// Apply circuit: LED added + wired; one undoable step in the assistant domain.
await page.locator(".proposal", { hasText: "Circuit" }).getByRole("button", { name: "✓ Apply" }).click();
const led = await st(() => window.__rakit.getState().doc.parts.find((p) => p.id === "led_ai"));
if (!led || led.pins.anode !== "D13" || led.pins.cathode !== "GND") fail(`LED not wired: ${JSON.stringify(led)}`);
const last = await st(() => window.__rakit.getState().history.past.at(-1).command);
if (last.domain !== "assistant" || !/^AI: /.test(last.label)) fail(`history entry ${JSON.stringify(last)}`);

// Apply sketch, reject world.
await page.locator(".proposal", { hasText: "Sketch" }).getByRole("button", { name: "✓ Apply" }).click();
if (!(await st(() => window.__rakit.getState().doc.sketch.includes("PIN_LED_AI")))) fail("sketch not applied");
await page.locator(".proposal", { hasText: "World" }).getByRole("button", { name: "Reject" }).click();
if ((await st(() => window.__rakit.getState().doc.file.bindings.length)) !== bindingsBefore) fail("rejected world proposal changed bindings");
if ((await st(() => window.__rakit.getState().doc.scene.objects.find((o) => o.id === "diverter_arm").color)) === "#4a7bd0") fail("rejected colour applied");

// Undo (card button) reverts the sketch, then global undo reverts the circuit.
await page.locator(".proposal", { hasText: "Sketch" }).getByRole("button", { name: "Undo" }).click();
if (await st(() => window.__rakit.getState().doc.sketch.includes("PIN_LED_AI"))) fail("undo sketch");
await st(() => window.__rakit.getState().undo());
if (await st(() => window.__rakit.getState().doc.parts.some((p) => p.id === "led_ai"))) fail("undo circuit");
const undoneLabel = await page.locator(".proposal", { hasText: "Sketch" }).locator(".proposal-status").textContent();
if (undoneLabel !== "Undone") fail(`undone card says ${undoneLabel}`);
await page.locator(".proposal", { hasText: "Sketch" }).getByRole("button", { name: "↻ Apply again" }).click();
if (!(await st(() => window.__rakit.getState().doc.sketch.includes("PIN_LED_AI")))) fail("apply again");
await st(() => window.__rakit.getState().undo());
await page.screenshot({ path: join(out, "assistant-applied.png") });

// Second request: apply the world card (colour + binding).
await panel.getByLabel("Ask the assistant").fill("recolour the arm");
await panel.getByLabel("Ask the assistant").press("Control+Enter");
await page.locator(".proposal", { hasText: "World" }).nth(1).waitFor({ timeout: 180000 });
await page.locator(".proposal.pending", { hasText: "World" }).getByRole("button", { name: "✓ Apply" }).click();
const arm = await st(() => window.__rakit.getState().doc.scene.objects.find((o) => o.id === "diverter_arm"));
if (arm.color !== "#4a7bd0" || arm.physics.friction !== 0.1) fail(`world patch ${arm.color} ${arm.physics.friction}`);
if ((await st(() => window.__rakit.getState().doc.file.bindings.length)) !== bindingsBefore + 1) fail("binding not added");

console.log(JSON.stringify({ cards, reply, consoleErrors: errors }, null, 1));
if (errors.length) fail("console errors");
await browser.close();
console.log(process.exitCode ? "ASSISTANT FAILED" : "ASSISTANT PASSED");
