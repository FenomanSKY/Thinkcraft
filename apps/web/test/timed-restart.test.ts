// [Diubah oleh Claude - 2026-11-30] Regression: Run after Pause loads a new program; the MCU clock restarts at 0 and
// every batch whose time goes backwards must be marked as a reset, or PhysicsTimeline sees a negative interval
// ("Invalid elapsed MCU time", seen in the browser smoke test when opening another project and pressing Run).
import type { ProjectFile } from "@rakit/shared";
import { expect, it } from "vitest";
import { createTimedSimulation, type SimTimelineBatch } from "../src/sim/timedSimulation";
import { PhysicsTimeline } from "../src/world/physicsTimeline";
import projectJson from "../../../examples/projects/sortir-tomat/project.json";
import { hex } from "./fixtures/sortir-tomat-firmware";

const project = projectJson as ProjectFile;

function runAfterPause(): SimTimelineBatch[] {
  const batches: SimTimelineBatch[] = [];
  const sim = createTimedSimulation(({ events: _events, ...batch }) => batches.push(batch));
  const run = () => {
    // Same command order as the store's start(): setParts, load, inputs, speed, start.
    sim.send({ type: "setParts", parts: project.parts });
    sim.send({ type: "load", hex });
    sim.send({ type: "setSpeed", multiplier: 1 });
    sim.send({ type: "start" });
  };
  run();
  sim.sim.runFor(300);
  sim.send({ type: "pause" });
  run();
  sim.sim.runFor(50);
  sim.send({ type: "stop" });
  return batches;
}

it("marks every batch whose MCU time goes backwards as a reset", () => {
  const batches = runAfterPause();
  let previous = -Infinity;
  const unmarked: Array<[number, number]> = [];
  for (const batch of batches) {
    if (batch.timeMs < previous && !batch.reset) unmarked.push([previous, batch.timeMs]);
    previous = batch.timeMs;
  }
  expect(unmarked).toEqual([]);
});

it("feeds a pause-then-run restart into the physics timeline without a negative interval", () => {
  const world = {
    resetPhysics: () => undefined,
    setPhysicsRunning: () => undefined,
    advancePhysics: (seconds: number | null, apply?: () => void) => {
      if (seconds !== null && (!Number.isFinite(seconds) || seconds < 0)) throw new RangeError("Invalid elapsed MCU time");
      apply?.();
    },
  };
  const timeline = new PhysicsTimeline(world, { timeMs: 0, state: "idle", partStates: {} }, () => undefined, () => undefined);
  expect(() => { for (const batch of runAfterPause()) timeline.ingest(batch); }).not.toThrow();
});
