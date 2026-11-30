// [Diubah oleh Codex - 2026-11-29] Uji katalog, LCD/motor hidup, dan input analog dari Inspector.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.RAKIT_URL ?? "http://127.0.0.1:5173/");
  await page.waitForFunction(() => !!window.__rakit);
  await page.evaluate(() => window.__rakit.getState().createProject("lcd-motor", "LCD and motor QA"));
  await page.getByRole("tab", { name: "Circuit" }).click();
  await page.waitForSelector(".circuit-canvas2");

  const library = page.locator("button.lib-item");
  assert.ok(await library.count() >= 43, "catalog contains the parts from all three phases");
  assert.equal(await library.filter({ hasText: /\bsoon\b/i }).count(), 0);
  for (const label of ["DC motor", "LCD I2C", "Sound sensor", "TMP36", "RGB LED", "7-segment digit", "DS18B20 thermometer", "SSD1306 OLED 128×64", "WS2812B NeoPixel strip"]) {
    assert.equal(await page.getByTitle(`Add ${label} to the circuit`, { exact: true }).isEnabled(), true);
  }
  await page.screenshot({ path: join(out, "parts-library.png") });

  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(() => {
    const state = window.__rakit.getState();
    return state.sim.state === "running" && state.partStates.lcd1?.line1?.includes("Motor running")
      && state.partStates.motor1?.rpm > 130;
  }, null, { timeout: 120000 });
  const motor = page.locator("[data-motor-rotor]");
  const firstAngle = await motor.getAttribute("transform");
  await page.waitForFunction((angle) =>
    document.querySelector("[data-motor-rotor]")?.getAttribute("transform") !== angle, firstAngle);
  assert.equal((await page.locator('[data-lcd-row="0"]').textContent()).trim(), "Thinkcraft");
  assert.equal((await page.locator('[data-lcd-row="1"]').textContent()).trim(), "Motor running");
  await page.screenshot({ path: join(out, "parts-lcd-motor.png") });

  await page.evaluate(() => window.__rakit.getState().createProject("blank", "Sound sensor QA"));
  await page.getByRole("tab", { name: "Circuit" }).click();
  await page.getByTitle("Add Sound sensor to the circuit", { exact: true }).click();
  await page.locator(".part-tile", { hasText: "sound1" }).click();
  await page.getByLabel("sound1 analog pin").selectOption("A0");
  await page.getByLabel("sound1 out pin").selectOption("D2");
  const slider = page.getByRole("slider", { name: "Relative sound level" });
  await slider.fill("20");
  assert.equal(await page.evaluate(() => window.__rakit.getState().doc.parts.find((part) => part.id === "sound1")?.props.level), 20);
  await page.evaluate(() => window.__rakit.getState().setSketch(
    "void setup() { pinMode(2, INPUT); Serial.begin(9600); }\n" +
    'void loop() { Serial.println(analogRead(A0)); delay(20); }\n',
  ));
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(() => window.__rakit.getState().partStates.sound1?.voltage === 1, null, { timeout: 120000 });
  const override = page.getByRole("checkbox", { name: "Manual override" });
  await override.uncheck();
  assert.equal(await slider.isDisabled(), true);
  await override.check();
  await slider.fill("80");
  await page.waitForFunction(() => {
    const sound = window.__rakit.getState().partStates.sound1;
    return sound?.voltage === 4 && sound.active && !sound.digital;
  });
  await page.evaluate(() => window.__rakit.getState().createProject("blank", "OLED QA"));
  await page.getByRole("tab", { name: "Circuit" }).click();
  await page.getByTitle("Add SSD1306 OLED 128×64 to the circuit", { exact: true }).click();
  await page.locator(".part-tile", { hasText: "oled1" }).click();
  await page.getByLabel("oled1 sda pin").selectOption("A4");
  await page.getByLabel("oled1 scl pin").selectOption("A5");
  await page.evaluate(() => window.__rakit.getState().setSketch(`
#include <Wire.h>
void setup() {
  Wire.begin();
  Wire.beginTransmission(0x3C);
  Wire.write((uint8_t)0);
  Wire.write((uint8_t)0xAF);
  Wire.write((uint8_t)0xA1);
  Wire.write((uint8_t)0xC8);
  Wire.endTransmission();
  Wire.beginTransmission(0x3C);
  Wire.write((uint8_t)0x40);
  Wire.write((uint8_t)0xFF);
  Wire.endTransmission();
}
void loop() {}
`));
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector(".circuit-canvas2 [data-oled-pixels]")?.getAttribute("d")?.startsWith("M0 0h1"),
  null, { timeout: 120000 });
  assert.deepEqual(errors, []);
  console.log("PARTS PASSED");
} finally {
  await browser.close();
}
