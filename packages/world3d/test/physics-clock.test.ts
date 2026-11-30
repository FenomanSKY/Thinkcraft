// [Diubah oleh Codex - 2026-11-30] Uji antrean terbatas per giliran dan simpan burst sampai mesin fisika siap.
// [Diubah oleh Codex - 2026-11-30] Verifikasi substep MCU konsisten untuk pembagian waktu berbeda.
import { expect, it } from "vitest";
import { PhysicsClock } from "../src/physics/clock";
import { PHYSICS_STEP } from "../src/physics/physics";

it("runs the same fixed steps and retains fractional time across MCU batches", async () => {
  async function stepsFor(chunksMs: number[]) {
    const steps: number[] = [];
    const clock = new PhysicsClock(() => true, (dt) => steps.push(dt));
    clock.advance(0);
    for (const ms of chunksMs) clock.advance(ms / 1000);
    await new Promise<void>((resolve) => clock.advance(0, resolve));
    return steps;
  }

  const expected = Array<number>(40).fill(PHYSICS_STEP);
  expect(await stepsFor([67, 1, 100, 16, 150])).toEqual(expected);
  expect(await stepsFor([8, 76, 250])).toEqual(expected);
});

it("retains a three-second burst if the physics engine is still initializing", async () => {
  let ready = false;
  const steps: number[] = [];
  const clock = new PhysicsClock(() => ready, (dt) => steps.push(dt));
  clock.advance(3);
  const finished = new Promise<void>((resolve) => clock.advance(0, resolve));
  clock.flush();
  expect(steps).toHaveLength(0);
  ready = true;
  clock.flush();
  expect(steps.length).toBeLessThan(360);
  await finished;
  expect(steps).toHaveLength(360);
});
