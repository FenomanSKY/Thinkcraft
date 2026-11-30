// [Diubah oleh Codex - 2026-11-29] Firmware Uno menguji tiga protokol GPIO secara end-to-end.
import { readFileSync } from "node:fs";
import type { SimEvent } from "@rakit/shared";
import { expect, it } from "vitest";
import { ArduinoUnoSim } from "../src/index.js";

const hex = readFileSync(new URL("./fixtures/gpio-protocols/gpio-protocols.hex", import.meta.url), "utf8");

it("reads encoder quadrature in both directions, scans keypad rows, and follows stepper coils", () => {
  const sim = new ArduinoUnoSim({ parts: [
    { id: "enc", kind: "rotary-encoder", pins: { a: "D2", b: "D3", sw: "D8" }, props: {} },
    { id: "keypad", kind: "keypad-4x4", pins: { r1: "A0", r2: "A1", r3: "A2", r4: "A3", c1: "D4", c2: "D5", c3: "D6", c4: "D7" }, props: {} },
    { id: "stepper", kind: "stepper-28byj48", pins: { in1: "D9", in2: "D10", in3: "D11", in4: "D12" }, props: {} },
  ] });
  let stepper: Extract<SimEvent, { type: "partState" }>["state"] = {};
  sim.onBatch((events) => {
    for (const event of events) if (event.type === "partState" && event.partId === "stepper") stepper = event.state;
  });
  const serial = (ms: number) => sim.runFor(ms).filter((event) => event.type === "serial").map((event) => event.text).join("");
  try {
    sim.send({ type: "load", hex });
    expect(serial(25)).toMatch(/0,-/);
    expect(Number(stepper.position)).toBeGreaterThan(0);
    sim.send({ type: "partInput", partId: "enc", key: "position", value: 3 });
    sim.send({ type: "partInput", partId: "keypad", key: "key", value: 1 });
    expect(serial(55)).toContain("12,1");
    const forward = Number(stepper.position);
    expect(stepper.angle).toBeCloseTo(forward * 360 / 4096);
    sim.send({ type: "partInput", partId: "enc", key: "position", value: -2 });
    sim.send({ type: "partInput", partId: "enc", key: "pressed", value: true });
    sim.send({ type: "partInput", partId: "keypad", key: "key", value: 16 });
    expect(serial(65)).toContain("-8,D");
    expect(Number(stepper.position)).toBeLessThan(forward - 20);
    expect(stepper.energized).toBe(true);
    sim.send({ type: "partInput", partId: "keypad", key: "key", value: 0 });
    expect(serial(15)).toContain("-8,-");
  } finally {
    sim.dispose();
  }
});
