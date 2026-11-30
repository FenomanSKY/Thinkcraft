// [Diubah oleh Codex - 2026-11-29] Verifikasi seluruh part GPIO dengan firmware Uno terkompilasi.
import { readFileSync } from "node:fs";
import type { PartInstance, PartKind, SimEvent } from "@rakit/shared";
import { describe, expect, it } from "vitest";
import { ArduinoUnoSim } from "../src/index.js";

const hex = readFileSync(new URL("./fixtures/basic-parts/basic-parts.hex", import.meta.url), "utf8");

function withSketch(parts: PartInstance[], check: (sim: ArduinoUnoSim, states: Record<string, Live>) => void) {
  const sim = new ArduinoUnoSim({ parts });
  const states: Record<string, Live> = {};
  sim.onBatch((events) => {
    for (const event of events) if (event.type === "partState") states[event.partId] = event.state;
  });
  try {
    sim.send({ type: "load", hex });
    check(sim, states);
  } finally {
    sim.dispose();
  }
}

type Live = Extract<SimEvent, { type: "partState" }>["state"];
const sensor = (kind: PartKind, pins: PartInstance["pins"], props: PartInstance["props"] = {}): PartInstance =>
  ({ id: "sensor", kind, pins, props });

function input(sim: ArduinoUnoSim, key: string, value: number | boolean, partId = "sensor") {
  sim.send({ type: "partInput", partId, key, value });
}

function sample(sim: ArduinoUnoSim): number[] {
  const events = sim.runFor(26);
  const serial = events.filter((event) => event.type === "serial").map((event) => event.text).join("");
  const line = serial.match(/(?:^|\n)(\d+,\d+,[01],[01])\r?\n/g)?.at(-1);
  if (!line) throw new Error(`No ADC sample in serial output: ${JSON.stringify(serial)}`);
  return line.trim().split(",").map(Number);
}

describe("Uno GPIO modules", () => {
  it.each([
    ["ldr", "lux", 0, 100, 0, 512],
    ["tmp36", "temperatureC", 0, 50, 102, 205],
    ["lm35", "temperatureC", 0, 50, 0, 102],
  ] as const)("samples %s as an ADC voltage", (kind, key, before, after, adc0, adc1) => {
    withSketch([sensor(kind, { analog: "A0" }, { [key]: before })], (sim, states) => {
      expect(Math.abs(sample(sim)[0]! - adc0)).toBeLessThanOrEqual(1);
      input(sim, key, after);
      expect(Math.abs(sample(sim)[0]! - adc1)).toBeLessThanOrEqual(1);
      expect(states.sensor?.[key]).toBe(after);
    });
  });

  it.each([
    ["sound-sensor", "level", 100],
    ["mq-2", "gasPpm", 10000],
    ["soil-moisture", "moisture", 100],
    ["rain-sensor", "wetness", 100],
    ["flame-sensor", "intensity", 100],
  ] as const)("samples %s analog level and active-low comparator", (kind, key, scale) => {
    withSketch([sensor(kind, { analog: "A0", out: "D2" }, { [key]: 0, threshold: scale * 0.5 })], (sim, states) => {
      const off = sample(sim);
      expect(off[0]).toBe(0);
      expect(off[2]).toBe(1);
      input(sim, key, scale * 0.75);
      const on = sample(sim);
      expect(on[0]).toBeGreaterThanOrEqual(767);
      expect(on[0]).toBeLessThanOrEqual(769);
      expect(on[2]).toBe(0);
      expect(states.sensor).toMatchObject({ active: true, digital: false });
    });
  });

  it.each([
    ["slide-switch", "closed", 0],
    ["tilt-switch", "tilted", 0],
    ["pir", "motion", 1],
    ["ir-obstacle", "detected", 0],
    ["ir-line", "detected", 0],
    ["hall-switch", "magnet", 0],
    ["reed-switch", "magnet", 0],
  ] as const)("reads the asserted and released levels for %s", (kind, key, on) => {
    withSketch([sensor(kind, { out: "D2" })], (sim, states) => {
      expect(sample(sim)[2]).toBe(1 - on);
      input(sim, key, true);
      expect(sample(sim)[2]).toBe(on);
      expect(states.sensor).toMatchObject({ [key]: true, active: true });
      input(sim, key, false);
      expect(sample(sim)[2]).toBe(1 - on);
    });
  });

  it("reads both joystick axes and the active-low button", () => {
    withSketch([sensor("joystick", { x: "A0", y: "A1", sw: "D2" })], (sim, states) => {
      expect(sample(sim).slice(0, 3)).toEqual([512, 512, 1]);
      input(sim, "x", -100);
      input(sim, "y", 100);
      input(sim, "pressed", true);
      expect(sample(sim).slice(0, 3)).toEqual([0, 1023, 0]);
      expect(states.sensor).toMatchObject({ xVoltage: 0, yVoltage: 5, pressed: true });
    });
  });

  it("decodes RGB PWM polarity, a 440 Hz tone/noTone, and relay polarity", () => {
    withSketch([
      { id: "sensor", kind: "slide-switch", pins: { out: "D4" }, props: {} },
      { id: "rgb", kind: "rgb-led", pins: { r: "D5", g: "D6", b: "D9", common: "GND" }, props: {} },
      { id: "inverted", kind: "rgb-led", pins: { r: "D5", g: "D6", b: "D9", common: "5V" }, props: {} },
      { id: "buzzer", kind: "buzzer", pins: { signal: "D7" }, props: {} },
      { id: "relay", kind: "relay", pins: { in: "D10" }, props: {} },
      { id: "highRelay", kind: "relay", pins: { in: "D10" }, props: { activeLow: false } },
    ], (sim, states) => {
      sim.runFor(45);
      expect(Math.abs(Number(states.rgb?.r) - 64)).toBeLessThanOrEqual(2);
      expect(Math.abs(Number(states.rgb?.g) - 128)).toBeLessThanOrEqual(2);
      expect(states.rgb?.b).toBe(255);
      expect(states.inverted?.r).toBe(255 - Number(states.rgb?.r));
      expect(states.inverted?.b).toBe(0);
      expect(states.relay?.energized).toBe(false);
      expect(states.highRelay?.energized).toBe(true);
      expect(states.buzzer?.frequencyHz).toBe(0);
      input(sim, "closed", true);
      sim.runFor(40);
      expect(states.relay?.energized).toBe(true);
      expect(states.highRelay?.energized).toBe(false);
      expect(Math.abs(Number(states.buzzer?.frequencyHz) - 440)).toBeLessThanOrEqual(3);
      input(sim, "closed", false);
      sim.runFor(25);
      expect(states.buzzer).toMatchObject({ on: false, frequencyHz: 0 });
    });
  });

  it("decodes all seven segment lines and the decimal point at either polarity", () => {
    const pins = { a: "D3", b: "D4", c: "D5", d: "D6", e: "D7", f: "D8", g: "D9", dp: "D10" } as const;
    withSketch([
      sensor("slide-switch", { out: "D12" }, { closed: true }),
      { id: "change", kind: "slide-switch", pins: { out: "D2" }, props: {} },
      { id: "digit", kind: "seven-segment", pins: { ...pins, common: "GND" }, props: {} },
      { id: "anode", kind: "seven-segment", pins: { ...pins, common: "5V" }, props: {} },
    ], (sim, states) => {
      sim.runFor(20);
      expect(states.digit?.segments).toBe(0x3f);
      expect(states.anode?.segments).toBe(0xc0);
      input(sim, "closed", true, "change");
      sim.runFor(15);
      expect(states.digit?.segments).toBe(0xdb);
      expect(states.anode?.segments).toBe(0x24);
    });
  });
});
