// [Diubah oleh Codex - 2026-11-29] Uji pulsa DHT dengan sketch Uno dan opsi fixture DHT.h.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ArduinoUnoSim } from "../src/index.js";

const hex = readFileSync(process.env.RAKIT_DHT_TEST_HEX ?? new URL("./fixtures/dht-parts/dht-parts.hex", import.meta.url), "utf8");

it("reads DHT11 and signed DHT22 frames over GPIO, including a live value change", () => {
  const sim = new ArduinoUnoSim({ parts: [
    { id: "dht11", kind: "dht11", pins: { data: "D4" }, props: { temperatureC: 23, humidity: 53 } },
    { id: "dht22", kind: "dht22", pins: { data: "D7" }, props: { temperatureC: -12.3, humidity: 67.5 } },
  ] });
  const serial = (ms: number) => sim.runFor(ms).filter((e) => e.type === "serial").map((e) => e.text).join("");
  try {
    sim.send({ type: "load", hex });
    const before = serial(90);
    expect(before).toContain("53.0,23.0");
    expect(before).toContain("67.5,-12.3");
    expect(before).not.toMatch(/timeout|checksum/);

    sim.send({ type: "partInput", partId: "dht11", key: "humidity", value: 72 });
    sim.send({ type: "partInput", partId: "dht22", key: "temperatureC", value: 36.1 });
    const after = serial(100);
    expect(after).toContain("72.0,23.0");
    expect(after).toContain("67.5,36.1");
    expect(after).not.toMatch(/timeout|checksum/);
  } finally {
    sim.dispose();
  }
});
