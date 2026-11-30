// [Diubah oleh Codex - 2026-11-29] Uji ROM Search, CRC, konversi nyata, dan suhu negatif DS18B20.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ArduinoUnoSim } from "../src/index.js";

const libraryHex = process.env.RAKIT_DALLAS_TEST_HEX;
const hex = readFileSync(libraryHex ?? new URL("./fixtures/ds18b20/ds18b20.hex", import.meta.url), "utf8");

it("returns scratchpad temperature after the OneWire conversion completes", () => {
  const sim = new ArduinoUnoSim({ parts: [
    { id: "probe", kind: "ds18b20", pins: { data: "D4" }, props: { temperatureC: -17.125 } },
  ] });
  const serial = (ms: number) => sim.runFor(ms).filter((e) => e.type === "serial").map((e) => e.text).join("");
  try {
    sim.send({ type: "load", hex });
    const before = serial(900);
    if (!libraryHex) expect(before).toContain("ROM OK");
    expect(before).toContain("-17.1250");
    expect(before).not.toMatch(/missing|CRC|early ready/);
    sim.send({ type: "partInput", partId: "probe", key: "temperatureC", value: 34.25 });
    const after = serial(1550);
    expect(after).toContain("34.2500");
    expect(after).not.toMatch(/missing|CRC|early ready/);
  } finally {
    sim.dispose();
  }
}, 25000);
