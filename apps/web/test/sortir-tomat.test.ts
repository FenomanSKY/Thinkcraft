// [Diubah oleh Codex - 2026-11-30] Putar ulang event MCU yang sama pada batch 16 ms, 500 ms, dan jeda render 3 detik.
// [Diubah oleh Codex - 2026-11-30] Uji penimbangan satu per satu dengan berbagai pembagian waktu fisika.
// [Diubah oleh Codex - 2026-11-30] Jalankan regresi Sortir Tomat lewat langganan sensor yang dipakai WorldView.
// [Diubah oleh Codex - 2026-11-30] Regresi Sortir Tomat dengan sketch AVR asli dan batch seperti browser.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ProjectFile } from "@rakit/shared";
import { PhysicsEngine, type SceneDoc } from "@rakit/world3d";
import { PhysicsClock } from "../../../packages/world3d/src/physics/clock";
import { expect, it } from "vitest";
import { bindingForSensor, bindingStates, sensorInputs, sensorSubscriptions } from "../src/world/bindings";
import { createTimedSimulation, type SimTimelineBatch } from "../src/sim/timedSimulation";
import { PhysicsTimeline, simOwnsWorld, type PartStates } from "../src/world/physicsTimeline";
import projectJson from "../../../examples/projects/sortir-tomat/project.json";
import sceneJson from "../../../examples/projects/sortir-tomat/scene.json";
import { hex, sketchSha256 } from "./fixtures/sortir-tomat-firmware";

const project = projectJson as ProjectFile;
const scene = sceneJson as SceneDoc;
const expected = [{ grams: 120.3, lane: 1 }, { grams: 70.2, lane: 3 }, { grams: 130.3, lane: 4 }];

it("classifies each tomato once and preserves the same gate pulse across render batches", async () => {
  const sketch = readFileSync(new URL("../../../examples/projects/sortir-tomat/sketch.ino", import.meta.url), "utf8");
  expect(createHash("sha256").update(sketch.replace(/\r\n/g, "\n").trimEnd()).digest("hex"),
    "Sortir Tomat sketch changed: rebuild the firmware fixture for Arduino Uno").toBe(sketchSha256);

  const trace: SimTimelineBatch[] = [];
  const pinEdges: number[] = [];
  const masses: number[] = [];
  const physics = await PhysicsEngine.create(scene);
  let serial = "";
  const worker = createTimedSimulation(({ events, ...batch }) => {
    trace.push(batch);
    for (const event of events) {
      if (event.type === "serial") serial += event.text;
      if (event.type === "pin" && event.pin === "D10") pinEdges.push(event.simTimeMs);
    }
    trial.timeline.ingest(batch);
  });
  const trial = createTrial(physics, () => {
    for (const reading of physics.drainSensorEvents()) {
      if (reading.objectId === "weigh_plate" && typeof reading.value === "number") masses.push(reading.value);
      const binding = bindingForSensor(project.bindings, reading);
      if (!binding) continue;
      const part = project.parts.find(({ id }) => id === binding.partId);
      for (const [key, value] of sensorInputs(binding, reading, part?.kind)) {
        worker.send({ type: "partInput", partId: binding.partId, key, value });
      }
    }
  });
  worker.send({ type: "setParts", parts: project.parts });
  worker.send({ type: "load", hex });
  expect(worker.sim.getState()).toBe("idle");
  worker.send({ type: "start" });
  const chunksMs = [8, 11, 12, 13, 16];
  let bodies: ReturnType<PhysicsEngine["bodySnapshots"]>;
  try {
    for (let i = 0; worker.sim.getSimTimeMs() < 13_500; i++) {
      worker.sim.runFor(chunksMs[i % chunksMs.length]!);
      let drained = false;
      trial.clock.advance(0, () => { drained = true; });
      while (!drained) trial.clock.flush();
    }
    bodies = physics.bodySnapshots().filter(({ id }) => id.startsWith("tomato_"));
  } finally {
    worker.sim.dispose();
    physics.dispose();
  }

  const lines = serial.split(/\r?\n/).filter((line) => line.startsWith("Berat"));
  expect(lines.map((line) => Number(/-> jalur (\d+)$/.exec(line)?.[1])), serial).toEqual(expected.map(({ lane }) => lane));
  for (const [index, { grams }] of expected.entries()) {
    const line = lines[index]!;
    expect(Math.abs(Number(/Berat ([\d.]+)/.exec(line)?.[1]) - grams), serial).toBeLessThanOrEqual(3);
  }

  const gate = trace.flatMap((batch) => batch.changes).filter(({ partId, state }) =>
    partId === "stopper1" && typeof state.energized === "boolean");
  const firstOn = gate.findIndex(({ state }) => state.energized);
  const firstOff = gate.findIndex(({ state }, i) => i > firstOn && !state.energized);
  const gateEdges = [gate[firstOn]!.timeMs, gate[firstOff]!.timeMs];
  expect(gateEdges[1]! - gateEdges[0]!).toBeCloseTo(500, 0);
  for (const edge of gateEdges) expect(pinEdges.some((time) => Math.abs(time - edge) < 0.001)).toBe(true);

  const stallAfterMs = 3504;
  expect(gateEdges[0]).toBeGreaterThan(stallAfterMs);
  expect(gateEdges[1]).toBeLessThan(stallAfterMs + 3000);
  const reference = await replayBatches(trace, 16);
  expect(reference).toEqual({ bodies, masses });
  const coarse = await replayBatches(trace, 500);
  const minimized = await replayBatches(trace, 16, stallAfterMs);
  expect(coarse).toEqual(reference);
  expect(minimized).toEqual(reference);
  for (const { id, position } of reference.bodies) expect(position[0], id + " did not leave the plate").toBeGreaterThan(138);
}, 120_000);

function createTrial(physics: PhysicsEngine, readSensors: () => void) {
  physics.setSensors(sensorSubscriptions(project.bindings, project.parts));
  let parts: PartStates = {};
  let running = false;
  const clock = new PhysicsClock(() => running, (dt) => {
    for (const [id, state] of bindingStates(project.bindings, parts, scene)) {
      if (!state.position && !state.rotationDeg) continue;
      const obj = scene.objects.find((o) => o.id === id)!;
      physics.setKinematic(id, state.position ?? obj.transform.position, state.rotationDeg ?? obj.transform.rotationDeg);
    }
    physics.step(dt);
    readSensors();
  });
  const timeline = new PhysicsTimeline({
    advancePhysics: (seconds, apply) => clock.advance(seconds, apply),
    setPhysicsRunning: (enabled) => { running = enabled; },
    resetPhysics: () => clock.reset(),
  }, { timeMs: 0, state: "idle", partStates: {} }, (states, state) => { parts = simOwnsWorld(state) ? states : {}; }, () => {});
  return { clock, timeline };
}

async function replayBatches(trace: SimTimelineBatch[], frameMs: number, stallAfterMs?: number) {
  const physics = await PhysicsEngine.create(scene);
  const masses: number[] = [];
  const { clock, timeline } = createTrial(physics, () => {
    for (const reading of physics.drainSensorEvents()) {
      if (reading.objectId === "weigh_plate" && typeof reading.value === "number") masses.push(reading.value);
    }
  });
  try {
    let index = 0;
    for (let frameEndMs = frameMs; index < trace.length;) {
      while (index < trace.length && trace[index]!.timeMs <= frameEndMs) timeline.ingest(trace[index++]!);
      await new Promise<void>((resolve) => clock.advance(0, resolve));
      frameEndMs += frameEndMs === stallAfterMs ? 3000 : frameMs;
    }
    return { bodies: physics.bodySnapshots().filter(({ id }) => id.startsWith("tomato_")), masses };
  } finally {
    physics.dispose();
  }
}

const fixedChunks = [8, 16, 33, 50, 67, 100, 250];
const chunkings = [
  ...fixedChunks.map((ms) => ({ name: ms + " ms", fixedMs: ms })),
  { name: "irregular", fixedMs: undefined },
];

it.each(chunkings)("weighs three separate tomatoes with $name physics batches", async ({ fixedMs }) => {
  const physics = await PhysicsEngine.create(scene);
  let latestMass = 0;
  const clock = new PhysicsClock(() => true, (dt) => {
    const time = physics.time;
    // The first discharge is late enough to exercise the second tomato's handoff.
    const open = (time >= 5.108332 && time < 5.333332) || (time >= 7.1 && time < 7.6) || (time >= 9.9 && time < 10.4);
    const angle = time >= 9.75 ? 37.5 : time >= 6.95 ? 20 : time > 4.933333 ? -22.5 : 0;
    physics.setKinematic("stopper_gate", [118, 0, open ? 16 : 42], [0, 0, 0]);
    physics.setKinematic("diverter_arm", [250, 0, 0], [0, 0, angle]);
    physics.step(dt);
    for (const event of physics.drainSensorEvents()) {
      if (event.objectId === "weigh_plate" && typeof event.value === "number") latestMass = event.value;
    }
  });

  const checkpoints = [4.9, 6.5, 9.45];
  const masses: number[] = [];
  let seed = 2597;
  try {
    clock.advance(0);
    for (let ms = 0; ms < 11_500;) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const chunkMs = fixedMs ?? 8 + (seed % 243);
      clock.advance(chunkMs / 1000);
      await new Promise<void>((resolve) => clock.advance(0, resolve));
      ms += chunkMs;
      if (ms / 1000 >= checkpoints[masses.length]!) masses.push(latestMass);
    }
    expect(masses).toHaveLength(expected.length);
    for (const [index, { grams }] of expected.entries()) {
      expect(Math.abs(masses[index]! - grams), "plate readings: " + masses.join(", ")).toBeLessThanOrEqual(3);
    }
    for (const body of physics.bodySnapshots().filter(({ id }) => id.startsWith("tomato_"))) {
      expect(body.position[0], body.id + " did not leave the plate").toBeGreaterThan(138);
    }
  } finally {
    physics.dispose();
  }
});
