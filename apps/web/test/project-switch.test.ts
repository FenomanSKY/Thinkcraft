// [Diubah oleh Claude - 2026-11-30] Regression: opening another project replaces the simulator worker (MCU time back
// to 0). The physics timeline must be told, or the new worker's first batch is a negative interval
// ("Invalid elapsed MCU time" in the browser smoke test: pause a sketch at ~9 s, open Sortir Tomat, press Run).
import type { ProjectFile } from "@rakit/shared";
import { expect, it } from "vitest";
import type { SimTimelineBatch } from "../src/sim/timedSimulation";
import { getSimTimelineSnapshot, subscribeSimTimeline, useStudio } from "../src/store/store";
import projectJson from "../../../examples/projects/sortir-tomat/project.json";
import sceneJson from "../../../examples/projects/sortir-tomat/scene.json";

it("resets the simulation timeline when a project is opened", () => {
  const batches: SimTimelineBatch[] = [];
  const off = subscribeSimTimeline((batch) => batches.push(batch));
  try {
    useStudio.getState().openBundle({
      id: "sortir-tomat-test",
      project: projectJson as ProjectFile,
      sketch: "void setup() {}\nvoid loop() {}\n",
      scene: sceneJson,
    });
  } finally {
    off();
  }
  expect(batches.some((batch) => batch.reset && batch.timeMs === 0 && batch.state === "idle")).toBe(true);
  expect(getSimTimelineSnapshot()).toEqual({ state: "idle", timeMs: 0, partStates: {} });
});
