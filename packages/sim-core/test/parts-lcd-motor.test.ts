// [Diubah oleh Codex - 2026-11-29] Menjalankan firmware Uno terkompilasi dengan Wire, LCD, PWM, dan pembalikan motor.

import { readFileSync } from "node:fs";
import type { SimEvent } from "@rakit/shared";
import { describe, expect, it } from "vitest";
import { ArduinoUnoSim, DcMotor, LcdI2c } from "../src/index.js";

const libraryHex = process.env.RAKIT_LCD_TEST_HEX;
const hex = readFileSync(libraryHex ?? new URL("./fixtures/parts-lcd-motor/parts-lcd-motor.hex", import.meta.url), "utf8");
type Live = Extract<SimEvent, { type: "partState" }>;
const live = (events: SimEvent[], id: string) =>
  events.filter((event): event is Live => event.type === "partState" && event.partId === id).at(-1)?.state;

describe("Arduino Uno LCD and DC motor firmware", () => {
  it("drives both addresses through hardware TWI and reports signed PWM speed", () => {
    const sim = new ArduinoUnoSim({ parts: [
      { id: "lcd", kind: "lcd-i2c", pins: { sda: "A4", scl: "A5" }, props: {} },
      { id: "alt", kind: "lcd-i2c", pins: { sda: "A4", scl: "A5" }, props: { address: "0x3F" } },
      { id: "unwired", kind: "lcd-i2c", pins: { sda: "A3", scl: "A5" }, props: {} },
      { id: "motor", kind: "dc-motor", pins: { en: "D9", in1: "D7", in2: "D8" }, props: { maxRpm: 600, inertiaMs: 10 } },
      { id: "mosfet", kind: "dc-motor", pins: { in: "D5" }, props: { inertiaMs: 0 } },
    ] });
    const [lcd, alt, unwired, motor, mosfet] = sim.getParts() as [LcdI2c, LcdI2c, LcdI2c, DcMotor, DcMotor];
    try {
      sim.send({ type: "load", hex });
      const start = sim.runFor(libraryHex ? 2250 : 160);
      expect(lcd.getLines()).toEqual(["Rakit Studio    ", "Motor ready     "]);
      expect(live(start, "lcd")).toMatchObject({ address: "0x27", displayOn: true, backlight: true });
      expect(alt.getLines()).toEqual(["Second LCD      ", "                "]);
      expect(unwired.isDisplayOn()).toBe(false);
      expect(sim.getPinLevel("D13")).toBe(1);
      expect(motor.getDirection()).toBe("forward");
      expect(motor.getRpm()).toBeCloseTo(300, -1);
      expect(mosfet.getRpm()).toBeCloseTo(75, -1);
      const angle = motor.getAngleDeg();

      sim.setAdcVoltage("A0", 1.8);
      sim.runFor(120);
      expect(motor.getDirection()).toBe("reverse");
      expect(motor.getRpm()).toBeCloseTo(-300, -1);
      expect(motor.getAngleDeg()).toBeLessThan(angle);

      sim.setAdcVoltage("A0", 3.1);
      sim.runFor(60);
      expect(motor.getDirection()).toBe("brake");
      expect(motor.getRpm()).toBeCloseTo(0, 0);

      sim.setAdcVoltage("A0", 4.9);
      sim.runFor(70);
      expect(motor.getDirection()).toBe("stopped");
      expect(motor.getRpm()).toBeCloseTo(0, 0);

      sim.send({ type: "reset" });
      expect(lcd.getText().trim()).toBe("");
      expect(motor.getAngleDeg()).toBe(0);
      sim.runFor(libraryHex ? 1170 : 110);
      expect(lcd.getLines()[0]?.trim()).toBe("Rakit Studio");
    } finally {
      sim.dispose();
    }
  }, 25000);
});
