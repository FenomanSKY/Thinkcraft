// [Diubah oleh Codex - 2026-11-29] Menyiapkan LiquidCrystal I2C 1.1.2 untuk LCD PCF8574.

import { ensureArduinoEnvironment, findArduinoCli } from "./arduino-env.js";
import { runProcess } from "./compiler.js";

async function runCliStep(cliPath: string, args: string[], env: NodeJS.ProcessEnv, label: string): Promise<void> {
  console.log(`[setup:arduino] ${label}...`);
  const res = await runProcess(cliPath, args, { env, timeoutMs: 300_000 });
  if (res.stdout.trim()) {
    console.log(res.stdout.trim());
  }
  if (res.stderr.trim()) {
    console.error(res.stderr.trim());
  }
  if (res.spawnError) {
    throw res.spawnError;
  }
  if (res.timedOut) {
    throw new Error(`${label} timed out`);
  }
  if (res.exitCode !== 0) {
    throw new Error(`${label} failed with exit code ${res.exitCode}`);
  }
}

async function main(): Promise<void> {
  const cliPath = findArduinoCli();
  if (!cliPath) {
    console.error(
      "[setup:arduino] ERROR: arduino-cli not found in RAKIT_ARDUINO_CLI, PATH, or WinGet locations.",
    );
    console.error("Please install arduino-cli first, then re-run `npm run setup:arduino`.");
    process.exit(1);
  }

  const arduinoEnv = ensureArduinoEnvironment();
  console.log(`[setup:arduino] Using arduino-cli: ${cliPath}`);
  console.log(`[setup:arduino] Isolated config: ${arduinoEnv.configFile}`);

  const base = ["--config-file", arduinoEnv.configFile];

  await runCliStep(cliPath, [...base, "core", "update-index"], arduinoEnv.env, "Updating core index");
  await runCliStep(
    cliPath,
    [...base, "core", "install", "arduino:avr"],
    arduinoEnv.env,
    "Installing core arduino:avr",
  );
  await runCliStep(cliPath, [...base, "lib", "update-index"], arduinoEnv.env, "Updating library index");
  await runCliStep(
    cliPath,
    [...base, "lib", "install", "Servo"],
    arduinoEnv.env,
    "Installing Servo library",
  );
  await runCliStep(
    cliPath,
    [...base, "lib", "install", "HX711"],
    arduinoEnv.env,
    "Installing HX711 library (Rob Tillaart, MIT)",
  );

  await runCliStep(
    cliPath,
    // [Diubah oleh Claude - 2026-11-30] LiquidCrystal_PCF8574 (BSD-3-Clause) replaces LiquidCrystal I2C, which has no licence.
    [...base, "lib", "install", "LiquidCrystal_PCF8574@2.2.0"],
    arduinoEnv.env,
    "Installing LiquidCrystal_PCF8574 (Matthias Hertel, BSD-3-Clause)",
  );

  // [Diubah oleh Codex - 2026-11-29] Pustaka DHT (MIT) dan dependensi Adafruit Unified Sensor (Apache-2.0).
  await runCliStep(
    cliPath,
    [...base, "lib", "install", "DHT sensor library@1.4.7"],
    arduinoEnv.env,
    "Installing DHT sensor library and Adafruit Unified Sensor",
  );

  // [Diubah oleh Codex - 2026-11-29] OneWire dan DallasTemperature 4.x (MIT) untuk DS18B20.
  await runCliStep(
    cliPath,
    [...base, "lib", "install", "OneWire@2.3.8", "DallasTemperature@4.0.6"],
    arduinoEnv.env,
    "Installing OneWire and DallasTemperature",
  );

  // [Diubah oleh Codex - 2026-11-29] Driver OLED Adafruit (BSD) dan dependensinya.
  await runCliStep(
    cliPath,
    [...base, "lib", "install", "Adafruit SSD1306"],
    arduinoEnv.env,
    "Installing Adafruit SSD1306, GFX, and BusIO",
  );

  // [Diubah oleh Codex - 2026-11-29] RTClib dan BMP280 (MIT), MPU6050 (BSD), TM1637 dan NeoPixel (LGPL-3.0).
  await runCliStep(
    cliPath,
    [...base, "lib", "install", "RTClib", "Adafruit BMP280 Library", "Adafruit MPU6050", "TM1637", "Adafruit NeoPixel"],
    arduinoEnv.env,
    "Installing RTC, pressure, IMU, TM1637, and NeoPixel libraries",
  );

  console.log("[setup:arduino] Done! Arduino AVR core and supported Arduino libraries are ready.");
}

main().catch((err) => {
  console.error("[setup:arduino] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
