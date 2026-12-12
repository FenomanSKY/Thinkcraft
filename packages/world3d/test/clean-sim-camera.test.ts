// [Diubah oleh Gemini - 2026-12-12] Pengujian TDD untuk PhysicsClock (slow-motion interpolationAlpha & single-step saat jeda).
import { describe, expect, it } from "vitest";
import { PhysicsClock } from "../src/physics/clock";
import { PHYSICS_STEP } from "../src/physics/physics";

describe("PhysicsClock — slow-motion interpolation & paused single-step", () => {
  it("reports smooth fractional interpolationAlpha between fixed 120 Hz steps during 0.05x slow-mo", async () => {
    const steps: number[] = [];
    const clock = new PhysicsClock(() => true, (dt) => steps.push(dt));
    clock.advance(0);

    // At 0.05x slow-mo, each 16 ms wall frame advances ~0.8 ms MCU time (about 1/10 of PHYSICS_STEP=8.333ms)
    const alphas: number[] = [];
    for (let i = 0; i < 10; i++) {
      clock.advance(0.0008);
      await new Promise<void>((r) => clock.advance(0, r));
      alphas.push(clock.interpolationAlpha());
    }

    // Alphas should smoothly ramp up across fractional frames before wrapping after crossing 8.333 ms
    expect(alphas[0]!).toBeGreaterThan(0.05);
    expect(alphas[0]!).toBeLessThan(0.15);
    expect(alphas[4]!).toBeGreaterThan(0.4);
    expect(alphas[4]!).toBeLessThan(0.55);
    expect(alphas[8]!).toBeGreaterThan(0.8);
    expect(alphas[8]!).toBeLessThan(0.95);
    // After 10 * 0.8 ms = 8.0 ms, still 0 full steps; 1 more 0.8 ms -> 8.8 ms -> 1 step and alpha wraps!
    clock.advance(0.0008);
    await new Promise<void>((r) => clock.advance(0, r));
    expect(steps).toEqual([PHYSICS_STEP]);
    expect(clock.interpolationAlpha()).toBeLessThan(0.15);
  });

  it("allows forced deterministic single-step while physicsRunning is false (paused)", async () => {
    let running = false;
    const steps: number[] = [];
    const clock = new PhysicsClock(
      (force) => running || Boolean(force),
      (dt) => steps.push(dt),
    );
    clock.advance(0);

    // Normal advance while paused does not step yet
    clock.advance(0.02);
    clock.flush();
    expect(steps).toHaveLength(0);

    // Reset and try forced single-step while paused (20 ms -> 2 fixed 8.333ms steps)
    clock.reset();
    let applied = false;
    clock.advance(0.02, () => { applied = true; }, { force: true });
    await new Promise<void>((r) => setTimeout(r, 10));
    expect(steps).toHaveLength(2);
    expect(applied).toBe(true);
    expect(running).toBe(false);
  });
});
