// [Diubah oleh Gemini - 2026-12-07] Tambah uji sensor gas MQ-2 (gasPpm).
// [Diubah oleh Codex - 2026-11-30] Uji reset MCU pada timeline yang sudah memiliki antrean dan state part.
// [Diubah oleh Codex - 2026-11-30] Uji warna RGB, input sensor dengan unit berbeda, dan layar.
// [Diubah oleh Codex - 2026-11-29] Regresi penggerak sabuk via motor dan relay
import { describe, expect, it } from "vitest";
import { createDefaultShapeObject, type SceneDoc } from "@rakit/world3d";
import { bindingState, bindingStates, sensorInputs, sensorSubscriptions } from "./bindings";
import { PhysicsTimeline } from "./physicsTimeline";

const belt = createDefaultShapeObject("conveyor", { id: "belt", params: { speedMmS: 120, direction: -1 } });
const scene: SceneDoc = { version: 1, units: "mm", objects: [belt] };

describe("belt drive binding", () => {
  it("scales commanded belt speed by signed motor output", () => {
    const binding = { partId: "motor", objectId: "belt", mapping: "speed:conveyorSpeed" };
    expect(bindingState(binding, { speed: -0.5 }, scene)).toEqual({ conveyorSpeedMmS: 60 });
  });

  it("stops the belt until the relay has been energized", () => {
    const binding = { partId: "relay", objectId: "belt", mapping: "energized:conveyorSpeed" };
    expect(bindingState(binding, undefined, scene)).toEqual({ conveyorSpeedMmS: 0 });
    expect(bindingState(binding, { energized: false }, scene)).toEqual({ conveyorSpeedMmS: 0 });
    expect(bindingState(binding, { energized: true }, scene)).toEqual({ conveyorSpeedMmS: -120 });
  });
});

describe("additional binding effects", () => {
  it("uses PWM RGB channels for both colour and glow", () => {
    const binding = { partId: "rgb", objectId: "belt", mapping: "hex:colorGlow" };
    expect(bindingState(binding, { r: 32, g: 128, b: 255 }, scene)).toEqual({ color: "#2080ff", glow: 1.5 });
    expect(bindingState(binding, { r: 0, g: 0, b: 0 }, scene)).toEqual({ color: "#000000", glow: 0 });
  });

  it("converts ultrasonic millimetres to the simulator's centimetres", () => {
    const binding = { partId: "sonar", objectId: "belt", mapping: "sensor:distanceCm" };
    expect(sensorInputs(binding, { objectId: "belt", kind: "distance", value: 125 })).toEqual([["distanceCm", 12.5]]);
    expect(sensorInputs(binding, { objectId: "belt", kind: "force", value: 125 })).toEqual([]);
  });

  it("passes only the six MPU6050 inputs", () => {
    const binding = { partId: "imu", objectId: "belt", mapping: "sensor:motionAxes" };
    const value = { accelX: 0, accelY: 0.5, accelZ: 0.866, gyroX: 0, gyroY: 0, gyroZ: 0, temperatureC: 28 };
    expect(sensorInputs(binding, { objectId: "belt", kind: "imu", value })).toEqual(Object.entries(value).slice(0, 6));
  });

  it("produces a screen from the LCD's live text and backlight", () => {
    const binding = { partId: "lcd", objectId: "belt", mapping: "text:screen" };
    expect(bindingState(binding, { text: "Thinkcraft", displayOn: true, backlight: true }, scene)?.screen)
      .toMatchObject({ kind: "lcd", text: "Thinkcraft", displayOn: true, backlight: true });
  });
});

it("assigns WS2812 colours to direct children in saved scene order and falls back to the target", () => {
  const child = (id: string) => createDefaultShapeObject("sphere", { id, parentId: belt.id });
  const binding = { partId: "strip", objectId: belt.id, mapping: "colors:pixels" };
  const state = { strip: { colors: "ff000000ff00" } };
  expect([...bindingStates([binding], state, { ...scene, objects: [child("b"), belt, child("a")] })]).toEqual([
    ["b", { color: "#ff0000" }], ["a", { color: "#00ff00" }],
  ]);
  expect(bindingStates([binding], state, scene).get(belt.id)).toEqual({ color: "#ff0000" });
});

it("resolves distinct IR models sharing the same simulator input key", () => {
  const parts = [
    { id: "obstacle", kind: "ir-obstacle", pins: {}, props: {} },
    { id: "line", kind: "ir-line", pins: {}, props: {} },
  ] as const;
  const bindings = parts.map(({ id }) => ({ partId: id, objectId: belt.id, mapping: "sensor:detected" }));
  expect(sensorSubscriptions(bindings, parts).map(({ kind }) => kind)).toEqual(["obstacle", "line"]);
  for (const kind of ["line", "obstacle"] as const) {
    expect(sensorInputs(bindings[0]!, { objectId: belt.id, kind, value: 1 })).toEqual([["detected", 1]]);
  }
});

it("uses the simulator's unwrapped DC and stepper angles on the chosen axis", () => {
  const binding = { partId: "motor", objectId: belt.id, mapping: "angle:rotate", params: { axis: 0, scale: -0.5, offset: 10 } };
  expect(bindingState(binding, { angle: 720 }, scene)?.rotationDeg).toEqual([-350, 0, 0]);
  expect(bindingState({ ...binding, partId: "stepper", params: { axis: 1 } }, { position: 1024, angle: 90 }, scene)?.rotationDeg)
    .toEqual([0, 90, 0]);
});

it("routes only BMP280 pressure so its configured temperature remains manual", () => {
  const binding = { partId: "bmp", objectId: belt.id, mapping: "sensor:pressureHpa" };
  expect(sensorInputs(binding, { objectId: belt.id, kind: "barometer", value: 898.75 }, "bmp280"))
    .toEqual([["pressureHpa", 898.75]]);
});

it("routes MQ-2 3D gas sensor readings to gasPpm input", () => {
  const binding = { partId: "gas1", objectId: belt.id, mapping: "sensor:gasPpm" };
  expect(sensorInputs(binding, { objectId: belt.id, kind: "gas", value: 4200 }, "mq-2"))
    .toEqual([["gasPpm", 4200]]);
});

it("resets the physics and sensor state when a running AVR resets at time zero", () => {
  const operations: string[] = [];
  const world = {
    resetPhysics: () => { operations.push("reset"); },
    setPhysicsRunning: (running: boolean) => { operations.push(running ? "running" : "hold"); },
    advancePhysics: (_seconds: number | null, apply?: () => void) => apply?.(),
  };
  const timeline = new PhysicsTimeline(world, { timeMs: 0, state: "running", partStates: { gate: { energized: true } } },
    (parts) => operations.push(parts.gate?.energized ? "open" : "closed"),
    () => operations.push("forget sensors"));
  timeline.ingest({ timeMs: 0, state: "running", reset: true, changes: [
    { type: "partState", partId: "gate", timeMs: 0, state: { energized: false } },
  ] });
  expect(operations).toEqual(["running", "open", "hold", "reset", "forget sensors", "closed", "running", "closed"]);
});

// [Diubah oleh Gemini - 2026-12-12] Uji PhysicsTimeline meneruskan opsi force saat single-step dijalankan dalam kondisi paused.
it("forces physics substeps when stepping deterministically while paused", () => {
  const calls: { seconds: number | null; force?: boolean }[] = [];
  const world = {
    resetPhysics: () => undefined,
    setPhysicsRunning: () => undefined,
    advancePhysics: (seconds: number | null, apply?: () => void, options?: { force?: boolean }) => {
      calls.push({ seconds, force: options?.force });
      apply?.();
    },
  };
  const timeline = new PhysicsTimeline(
    world,
    { timeMs: 100, state: "paused", partStates: {} },
    () => undefined,
    () => undefined,
  );
  calls.length = 0;
  timeline.ingest({ timeMs: 120, state: "paused", reset: false, changes: [] });
  expect(calls).toEqual([{ seconds: 0.02, force: true }]);
});
