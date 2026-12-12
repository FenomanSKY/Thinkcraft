// [Diubah oleh Gemini - 2026-12-12] Pengujian TDD untuk slow-motion 0.05x dan perintah single-step deterministik di @rakit/sim-core.
import { describe, expect, it } from "vitest";
import type { SimEvent } from "@rakit/shared";
import { ArduinoUnoSim, MIN_SPEED_MULTIPLIER } from "../src/index.js";
import { buildBlinkHex } from "./fixtures/avr-assembler.js";

describe("ArduinoUnoSim — slow-motion & deterministic step", () => {
  it("supports ultra slow-motion down to 0.05x real time", async () => {
    expect(MIN_SPEED_MULTIPLIER).toBeLessThanOrEqual(0.05);
    const sim = new ArduinoUnoSim();
    sim.send({ type: "load", hex: buildBlinkHex(50) });
    sim.send({ type: "setSpeed", multiplier: 0.05 });
    expect(sim.getSpeedMultiplier()).toBe(0.05);

    const batches: SimEvent[][] = [];
    sim.onBatch((b) => batches.push(b));
    sim.send({ type: "start" });
    await new Promise((r) => setTimeout(r, 260));
    sim.send({ type: "pause" });

    const elapsedMs = sim.getSimTimeMs();
    sim.dispose();

    // ~260 ms wall clock at 0.05x should advance roughly 8..35 ms MCU time (definitely well below 1x 260 ms!)
    expect(elapsedMs).toBeGreaterThan(2);
    expect(elapsedMs).toBeLessThan(60);
    // Should still emit multiple smooth batches while running in slow-mo
    expect(batches.length).toBeGreaterThanOrEqual(4);
  });

  it("advances MCU deterministically by requested ms via step command while paused or idle", () => {
    const sim = new ArduinoUnoSim();
    const events: SimEvent[] = [];
    sim.on((e) => events.push(e));
    sim.send({ type: "load", hex: buildBlinkHex(25) });

    // Step from idle: transitions to paused and advances by 20 ms
    sim.send({ type: "step", ms: 20 });
    expect(sim.getState()).toBe("paused");
    expect(sim.getSimTimeMs()).toBeGreaterThanOrEqual(19.9);
    expect(sim.getSimTimeMs()).toBeLessThanOrEqual(20.1);

    // Step again by default (20 ms) -> ~40 ms total, crossing the 25 ms blink toggle
    sim.send({ type: "step" });
    expect(sim.getState()).toBe("paused");
    expect(sim.getSimTimeMs()).toBeGreaterThanOrEqual(39.9);
    expect(sim.getSimTimeMs()).toBeLessThanOrEqual(40.1);

    const pinEvents = events.filter((e) => e.type === "pin" && e.pin === "D13");
    expect(pinEvents.length).toBeGreaterThanOrEqual(2);
    sim.dispose();
  });

  it("pauses and steps cleanly when called while running", async () => {
    const sim = new ArduinoUnoSim();
    sim.send({ type: "load", hex: buildBlinkHex(50) });
    sim.send({ type: "start" });
    await new Promise((r) => setTimeout(r, 60));
    const before = sim.getSimTimeMs();
    sim.send({ type: "step", ms: 15 });
    const after = sim.getSimTimeMs();
    expect(sim.getState()).toBe("paused");
    expect(after - before).toBeGreaterThanOrEqual(14.8);
    expect(after - before).toBeLessThanOrEqual(15.5);

    // Must remain paused after stepping (no runaway loop)
    await new Promise((r) => setTimeout(r, 80));
    expect(sim.getSimTimeMs()).toBe(after);
    sim.dispose();
  });
});
