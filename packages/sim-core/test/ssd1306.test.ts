// [Diubah oleh Codex - 2026-11-29] Uji sketch Wire untuk pengalamatan framebuffer dan gambar di dua alamat.
import { readFileSync } from "node:fs";
import type { SimEvent } from "@rakit/shared";
import { expect, it } from "vitest";
import { ArduinoUnoSim } from "../src/index.js";

const driverHex = process.env.RAKIT_OLED_TEST_HEX;
const hex = readFileSync(driverHex ?? new URL("./fixtures/ssd1306/ssd1306.hex", import.meta.url), "utf8");

it("renders horizontal, vertical, and page writes from Wire and preserves pixels when off", () => {
  const sim = new ArduinoUnoSim({ parts: [
    { id: "main", kind: "ssd1306", pins: { sda: "A4", scl: "A5" }, props: {} },
    { id: "alt", kind: "ssd1306", pins: { sda: "A4", scl: "A5" }, props: { address: "0x3D" } },
    { id: "unwired", kind: "ssd1306", pins: { sda: "A4", scl: "A3" }, props: {} },
  ] });
  const states: Record<string, Extract<SimEvent, { type: "partState" }>["state"]> = {};
  sim.onBatch((events) => {
    for (const event of events) if (event.type === "partState") states[event.partId] = event.state;
  });
  const byte = (id: string, col: number, page: number) => {
    const index = (page * 128 + col) * 2;
    return parseInt(String(states[id]?.framebuffer).slice(index, index + 2), 16);
  };
  try {
    sim.send({ type: "load", hex });
    sim.runFor(driverHex ? 250 : 30);
    expect(states.main).toMatchObject({ address: "0x3C", displayOn: true, flipX: false, flipY: false });
    expect([byte("main", 17, 2), byte("main", 18, 2), byte("main", 17, 3), byte("main", 18, 3)]).toEqual([1, 2, 4, 8]);
    if (!driverHex) expect(byte("main", 50, 4)).toBe(128);
    expect(states.alt).toMatchObject({ address: "0x3D", displayOn: true });
    expect([byte("alt", 85, 5), byte("alt", 85, 6), byte("alt", 86, 5), byte("alt", 86, 6)]).toEqual([17, 34, 51, 68]);
    expect(states.unwired?.displayOn).toBe(false);
    sim.setAdcVoltage("A0", 1.9);
    sim.runFor(25);
    expect(states.main).toMatchObject({ displayOn: true, inverse: true });
    sim.setAdcVoltage("A0", 4.1);
    sim.runFor(25);
    expect(states.main).toMatchObject({ displayOn: false, inverse: true });
    expect(byte("main", 17, 2)).toBe(1);
  } finally {
    sim.dispose();
  }
});
