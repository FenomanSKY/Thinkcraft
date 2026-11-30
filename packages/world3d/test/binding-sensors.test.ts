// [Diubah oleh Codex - 2026-11-30] Uji sensor binding pada langkah fisika Rapier.

import { describe, expect, it } from "vitest";
import { createDefaultShapeObject, migrateSceneDoc, PhysicsEngine, PHYSICS_STEP, type SceneObject, type SensorSpec } from "../src/index.js";

const box = (id: string, overrides: Partial<SceneObject> = {}) => createDefaultShapeObject("box", { id, ...overrides });
const pose = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => ({
  position: [x, y, z], rotationDeg: [rx, ry, rz],
} satisfies SceneObject["transform"]);
const dynamic = { body: "dynamic", massKg: 1, friction: 0.45 } as const;
const reading = async (objects: SceneObject[], sensor: Omit<SensorSpec, "objectId" | "id">, steps = 1) => {
  const engine = await PhysicsEngine.create({ version: 1, units: "mm", objects });
  try {
    engine.setSensors([{ id: "test", objectId: "sensor", ...sensor }]);
    for (let i = 0; i < steps; i++) engine.step(PHYSICS_STEP);
    return engine.drainSensorEvents().at(-1)?.value;
  } finally {
    engine.dispose();
  }
};

describe("3D binding sensors", () => {
  it("projects a stationary 30-degree roll onto the MPU6050's local axes", async () => {
    expect(await reading([box("sensor", { transform: pose(0, 0, 0, 30) })], { kind: "imu" })).toEqual({
      accelX: 0, accelY: 0.5, accelZ: 0.866, gyroX: 0, gyroY: 0, gyroZ: 0,
    });
  });

  it("reports approximately zero specific force in free fall", async () => {
    const value = await reading([box("sensor", { transform: pose(0, 0, 2000), physics: dynamic })], { kind: "imu" }, 4);
    expect(value).toMatchObject({ accelX: 0, accelY: 0 });
    // Rapier applies a small linear damping force even in free fall.
    expect(typeof value === "object" && value.accelZ).toBeCloseTo(0, 2);
  });

  it("reads local angular velocity from a kinematic rotation", async () => {
    const sensor = box("sensor", { physics: { ...dynamic, body: "kinematic" } });
    const engine = await PhysicsEngine.create({ version: 1, units: "mm", objects: [sensor] });
    try {
      engine.setSensors([{ id: "test", objectId: "sensor", kind: "imu" }]);
      engine.setKinematic(sensor.id, [0, 0, 0], [30, 0, 0]);
      engine.step(PHYSICS_STEP);
      expect(engine.drainSensorEvents().at(-1)?.value).toMatchObject({ gyroX: 600, gyroY: 0, gyroZ: 0 });
    } finally {
      engine.dispose();
    }
  });

  it("converts millimetres above sea level into barometric pressure", async () => {
    const p = await reading([box("sensor", { transform: pose(0, 0, 1e6) })], { kind: "barometer" });
    expect(Number(p)).toBeCloseTo(898.75, 1);
  });

  it("compares the local up axis to the editable tilt threshold", async () => {
    const scene = [box("sensor", { transform: pose(0, 0, 0, 30) })];
    expect(await reading(scene, { kind: "tilt", params: { thresholdDeg: 25 } })).toBe(1);
    expect(await reading(scene, { kind: "tilt", params: { thresholdDeg: 35 } })).toBe(0);
  });

  it("raycasts to the nearest collider in the object's local +X and caps at 4000 mm", async () => {
    const source = box("sensor", { transform: pose(0, 0, 0, 0, 0, 90) });
    const target = box("target", { transform: pose(0, 112) });
    const far = box("far", { transform: pose(0, 5000) });
    expect(await reading([source, target, far], { kind: "distance" })).toBeCloseTo(100, 2);
    expect(await reading([source, far], { kind: "distance" })).toBe(4000);
  });

  it("detects an IR obstacle only within the selected ray range", async () => {
    const scene = [box("sensor"), box("target", { transform: pose(112) })];
    expect(await reading(scene, { kind: "obstacle", params: { rangeMm: 125 } })).toBe(1);
    expect(await reading(scene, { kind: "obstacle", params: { rangeMm: 75 } })).toBe(0);
  });

  it("reads dark and light static surfaces below the line tracker", async () => {
    const source = box("sensor", { transform: pose(0, 0, 50) });
    const track = (color: string) => box("track", { color });
    expect(await reading([source, track("#000000")], { kind: "line" })).toBe(1);
    expect(await reading([source, track("#eeeeee")], { kind: "line" })).toBe(0);
  });

  it("detects dynamic motion overlapping the PIR volume and rejects slow or distant bodies", async () => {
    const scene = [box("sensor", { transform: pose(0, 0, 100) }), box("target", {
      transform: pose(65, 0, 110), physics: dynamic,
    })];
    expect(await reading(scene, { kind: "motion" })).toBe(1);
    expect(await reading(scene, { kind: "motion", params: { speedMmS: 200 } })).toBe(0);
    expect(await reading(scene, { kind: "motion", params: { rangeMm: 10 } })).toBe(0);
  });

  it("detects only a nearby marked magnet for reed and Hall switches", async () => {
    const source = box("sensor");
    const target = box("m", { transform: pose(30), physics: { ...dynamic, body: "static", magnet: true } });
    const scene = migrateSceneDoc({ version: 1, units: "mm", objects: [source, target] });
    expect(await reading(scene.objects, { kind: "magnet" })).toBe(1);
    expect(await reading(scene.objects, { kind: "magnet", params: { rangeMm: 20 } })).toBe(0);
    expect(await reading([source, box("unmarked", { transform: pose(30) })], { kind: "magnet" })).toBe(0);
    expect(await reading([source, box("named", { name: "Ring magnet", transform: pose(30) })], { kind: "magnet" })).toBe(1);
  });

  it("converts the resting body's contact impulse to force in newtons", async () => {
    const load = box("load", { transform: pose(0, 0, 24), physics: dynamic });
    expect(Number(await reading([box("sensor"), load], { kind: "force" }, 120))).toBeCloseTo(9.81, 1);
  });

  it("quantizes rotation about the configured axis into encoder detents", async () => {
    const scene = [box("sensor", { transform: pose(0, 0, 0, 0, 45) })];
    expect(await reading(scene, { kind: "encoder", params: { axis: 1, degreesPerDetent: 15 } })).toBe(3);
    expect(await reading(scene, { kind: "encoder", params: { axis: 2, degreesPerDetent: 15 } })).toBe(0);
  });

  it("routes separate channels on a single object and applies subscription edits", async () => {
    const engine = await PhysicsEngine.create({ version: 1, units: "mm", objects: [box("sensor")] });
    try {
      const tilt = { id: "tilt", objectId: "sensor", kind: "tilt" } as const;
      engine.setSensors([tilt, { id: "pressure", objectId: "sensor", kind: "barometer" }]);
      engine.step(PHYSICS_STEP);
      expect(engine.drainSensorEvents().map((event) => event.sensorId)).toEqual(["tilt", "pressure"]);
      engine.setSensors([{ ...tilt, params: { thresholdDeg: 10 } }]);
      engine.step(PHYSICS_STEP);
      expect(engine.drainSensorEvents().map((event) => event.sensorId)).toEqual(["tilt"]);
    } finally {
      engine.dispose();
    }
  });
});
