// [Diubah oleh Codex - 2026-11-29] Verifikasi ACK, digit, warna GRB dan penolakan pulsa rusak.
import { readFileSync } from "node:fs";
import type { SimEvent } from "@rakit/shared";
import { expect, it } from "vitest";
import { ArduinoUnoSim } from "../src/index.js";

const driverHex = process.env.RAKIT_DISPLAYS_TEST_HEX;
const hex = readFileSync(driverHex ?? new URL("./fixtures/serial-displays/serial-displays.hex", import.meta.url), "utf8");

it("receives TM1637 acknowledgements and two precise 800 kHz WS2812B frames", () => {
  const sim = new ArduinoUnoSim({ parts: [
    { id: "tm", kind: "tm1637", pins: { clk: "D4", dio: "D5" }, props: {} },
    { id: "pixels", kind: "ws2812", pins: { data: "D6" }, props: { pixels: 3 } },
  ] });
  const states: Record<string, Extract<SimEvent, { type: "partState" }>["state"]> = {};
  sim.onBatch((events) => {
    for (const event of events) if (event.type === "partState") states[event.partId] = event.state;
  });
  try {
    sim.send({ type: "load", hex });
    sim.runFor(20);
    expect(sim.getPinLevel("D13")).toBe(1);
    expect(states.tm).toMatchObject({ digits: "065b4f66", displayOn: true, brightness: 5 });
    expect(states.pixels?.colors).toBe("402010020104000000");
    sim.setAdcVoltage("A0", 1.9);
    sim.runFor(20);
    expect(sim.getPinLevel("D13")).toBe(1);
    expect(states.tm).toMatchObject({ digits: "7f3f7780", displayOn: true, brightness: 2 });
    expect(states.pixels?.colors).toBe("ff007f10aa58000000");
    sim.setAdcVoltage("A0", 3.1);
    sim.runFor(20);
    expect(states.tm).toMatchObject({ digits: "7f3f7780", displayOn: false });
    expect(states.pixels?.colors).toBe("ff007f10aa58000000");
  } finally {
    sim.dispose();
  }
});
