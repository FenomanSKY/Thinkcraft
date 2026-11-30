// [Diubah oleh Claude - 2026-11-29] Regression test: when the host cannot keep up with the requested speed, the
// real-time loop must keep the CPU busy instead of sleeping a full batch interval after every slice. It used to run
// 12 ms then sleep 16 ms (~43% busy), which ran Sortir Tomat at 0.1x real time. Measured as the share of wall time
// spent inside loop slices, so the result does not depend on how fast (or how loaded) the host is.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ArduinoUnoSim } from "../src/index.js";

const hex = readFileSync(new URL("./fixtures/basic-parts/basic-parts.hex", import.meta.url), "utf8");

describe("real-time loop", () => {
  it("stays busy while it is behind the requested speed", async () => {
    const sim = new ArduinoUnoSim();
    const internals = sim as unknown as { realTimeTick: () => boolean };
    const tick = internals.realTimeTick.bind(sim);
    let busyMs = 0;
    let measuring = false;
    internals.realTimeTick = () => {
      const t = performance.now();
      const behind = tick();
      if (measuring) busyMs += performance.now() - t;
      return behind;
    };
    sim.send({ type: "load", hex });
    sim.send({ type: "setSpeed", multiplier: 4 }); // 64 MHz: far more than an AVR emulator manages
    sim.send({ type: "start" });
    await new Promise((r) => setTimeout(r, 200));
    measuring = true;
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, 1200));
    const busy = busyMs / (performance.now() - t0);
    sim.dispose();
    console.log(`busy ${(busy * 100).toFixed(0)}% of wall time`);
    expect(busy).toBeGreaterThan(0.8);
  }, 20_000);

  it("stops cleanly while a zero-delay continuation is queued", async () => {
    const sim = new ArduinoUnoSim();
    sim.send({ type: "load", hex });
    sim.send({ type: "setSpeed", multiplier: 4 });
    sim.send({ type: "start" });
    await new Promise((r) => setTimeout(r, 100));
    sim.send({ type: "pause" });
    const internals = sim as unknown as { cpu: { cycles: number } };
    const cycles = internals.cpu.cycles;
    await new Promise((r) => setTimeout(r, 100));
    expect(internals.cpu.cycles).toBe(cycles);
    sim.dispose();
  });
});
