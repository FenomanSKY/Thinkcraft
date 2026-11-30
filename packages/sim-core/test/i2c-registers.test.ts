// [Diubah oleh Codex - 2026-11-29] Uji Wire: RTC, kompensasi BMP280, dan skala MPU6050.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ArduinoUnoSim } from "../src/index.js";

const hex = readFileSync(new URL("./fixtures/i2c-registers/i2c-registers.hex", import.meta.url), "utf8");

it("reads and configures three I2C sensors sharing the Uno bus", () => {
  const pins = { sda: "A4", scl: "A5" } as const;
  const sim = new ArduinoUnoSim({ parts: [
    { id: "rtc", kind: "ds3231", pins, props: { temperatureC: -3.25 } },
    { id: "bmp", kind: "bmp280", pins, props: { pressureHpa: 993.25, temperatureC: 25.1 } },
    { id: "mpu", kind: "mpu6050", pins, props: { address: "0x69", accelX: -0.25, accelZ: 1.35, gyroY: 35 } },
  ] });
  const serial = (ms: number) => sim.runFor(ms).filter((event) => event.type === "serial").map((event) => event.text).join("");
  function sample(output: string): number[] {
    const line = output.trim().split(/\r?\n/).filter((l) => l.split(",").length === 10 && l.split(",").every((v) => /^-?\d+(\.\d+)?$/.test(v))).at(-1);
    if (!line) throw new Error(`No I2C sample in ${JSON.stringify(output)}`);
    return line.split(",").map(Number);
  }
  try {
    sim.send({ type: "load", hex });
    const before = serial(160);
    expect(before).not.toMatch(/error|timeout|did not|No forced/i);
    const first = sample(before);
    expect(first.slice(0, 5)).toEqual([26, 12, 31, 59, -3.25]);
    expect(first[5]).toBeCloseTo(25.1, 1);
    expect(first[6]).toBeCloseTo(993.25, 1);
    expect(first[7]).toBeCloseTo(-0.25, 3);
    expect(first[8]).toBeCloseTo(1.35, 3);
    expect(first[9]).toBeCloseTo(35, 1);

    sim.send({ type: "partInput", partId: "bmp", key: "temperatureC", value: -10 });
    sim.send({ type: "partInput", partId: "bmp", key: "pressureHpa", value: 724.5 });
    sim.send({ type: "partInput", partId: "mpu", key: "accelX", value: 2.25 });
    const second = sample(serial(1060));
    expect(second.slice(0, 5)).toEqual([27, 1, 1, 0, -3.25]);
    expect(second[5]).toBeCloseTo(-10, 1);
    expect(second[6]).toBeCloseTo(724.5, 1);
    expect(second[7]).toBeCloseTo(2.25, 3);
  } finally {
    sim.dispose();
  }
}, 20000);
