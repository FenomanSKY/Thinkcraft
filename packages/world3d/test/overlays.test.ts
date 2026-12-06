// [Diubah oleh Gemini - 2026-12-06] Unit tests untuk matematika overlay visual 3D (sudut protractor, arah sinar laser, mount links, dan rangeMm opsional).
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  angleDegFromPointerRay,
  angleParamsFromLimits,
  computeAngleSweep,
  computeProtractorBasis,
  createDefaultShapeObject,
  distanceAlongAxisFromRay,
  inferMountLinks,
  nextRayAxis,
  PhysicsEngine,
  PHYSICS_STEP,
  rayAxisLabel,
  rayAxisToLocalVec,
  type SceneDoc,
  type SceneObject,
} from "../src/index.js";

describe("3D overlay angle & ray math", () => {
  it("computes Sortir Tomat servo angle sweep (-45° to +45°) and round-trips scale/offset", () => {
    const sweep = computeAngleSweep(0.5, -45, 180);
    expect(sweep).toEqual({ startDeg: -45, endDeg: 45, restDeg: 0, spanDeg: 90 });

    const back = angleParamsFromLimits(-45, 45, 180);
    expect(back).toEqual({ scale: 0.5, offset: -45 });

    const widened = angleParamsFromLimits(-60, 60, 180);
    expect(widened.offset).toBe(-60);
    expect(widened.scale).toBeCloseTo(120 / 180, 3);

    const reversed = angleParamsFromLimits(45, -45, 180);
    expect(reversed).toEqual({ scale: -0.5, offset: 45 });
  });

  it("decodes and cycles all 6 local laser/ray directions matching physics.ts", () => {
    expect(rayAxisToLocalVec(0)).toEqual([1, 0, 0]);
    expect(rayAxisToLocalVec(1)).toEqual([0, 1, 0]);
    expect(rayAxisToLocalVec(2)).toEqual([0, 0, 1]);
    expect(rayAxisToLocalVec(-3)).toEqual([-1, 0, 0]);
    expect(rayAxisToLocalVec(-1)).toEqual([0, -1, 0]);
    expect(rayAxisToLocalVec(-2)).toEqual([0, 0, -1]);

    let axis = 0;
    const visited: string[] = [];
    for (let i = 0; i < 6; i++) {
      visited.push(rayAxisLabel(axis));
      axis = nextRayAxis(axis);
    }
    expect(visited).toEqual(["+X", "+Y", "+Z", "−X", "−Y", "−Z"]);
    expect(axis).toBe(0);
  });

  it("aligns protractor zero direction along an offset arm and projects pointer ray angles", () => {
    const axis = new THREE.Vector3(0, 0, 1);
    const pivot = new THREE.Vector3(205, 0, 20);
    const center = new THREE.Vector3(250, 0, 20);
    const { refDir } = computeProtractorBasis(axis, pivot, center, new THREE.Quaternion());
    expect(refDir.x).toBeCloseTo(1, 5);
    expect(refDir.y).toBeCloseTo(0, 5);

    const rayAt45 = new THREE.Ray(new THREE.Vector3(205 + 40, 40, 200), new THREE.Vector3(0, 0, -1));
    expect(angleDegFromPointerRay(rayAt45, pivot, axis, refDir)).toBeCloseTo(45, 3);

    const rayAtNeg30 = new THREE.Ray(
      new THREE.Vector3(205 + 50 * Math.cos(-Math.PI / 6), 50 * Math.sin(-Math.PI / 6), 200),
      new THREE.Vector3(0, 0, -1),
    );
    expect(angleDegFromPointerRay(rayAtNeg30, pivot, axis, refDir)).toBeCloseTo(-30, 3);
  });

  it("projects signed distances along an axis ray for stroke and range handles", () => {
    const origin = new THREE.Vector3(10, 0, 40);
    const dir = new THREE.Vector3(1, 0, 0);
    const ray = new THREE.Ray(new THREE.Vector3(130, 0, 200), new THREE.Vector3(0, 0, -1));
    expect(distanceAlongAxisFromRay(ray, origin, dir)).toBeCloseTo(120, 3);
  });

  it("infers shaft mount links between a pivoted arm and its overhead housing", () => {
    const arm = createDefaultShapeObject("box", {
      id: "diverter_arm",
      transform: { position: [250, 0, 0], rotationDeg: [0, 0, 0] },
      joint: { type: "revolute", axis: "z", limits: [-90, 90], pivot: [-45, 0, 0] },
    });
    const housing = createDefaultShapeObject("box", {
      id: "servo_housing",
      transform: { position: [205, 0, 48], rotationDeg: [0, 0, 0] },
    });
    const doc: SceneDoc = { version: 1, units: "mm", objects: [arm, housing] };
    const links = inferMountLinks(doc);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ fromObjectId: "servo_housing", toObjectId: "diverter_arm", kind: "mount" });
  });
});

describe("optional rangeMm override for distance and color sensors", () => {
  const readSensor = async (objects: SceneObject[], kind: "distance" | "color", params?: Record<string, number>) => {
    const engine = await PhysicsEngine.create({ version: 1, units: "mm", objects });
    try {
      engine.setSensors([{ id: "s1", objectId: "sensor", kind, params }]);
      engine.step(PHYSICS_STEP);
      return engine.drainSensorEvents().at(-1)?.value;
    } finally {
      engine.dispose();
    }
  };

  it("respects custom rangeMm on HC-SR04 distance sensor while defaulting to 4000 mm", async () => {
    const sensor = createDefaultShapeObject("box", { id: "sensor" });
    const target = createDefaultShapeObject("box", { id: "target", transform: { position: [212, 0, 0], rotationDeg: [0, 0, 0] } });
    expect(await readSensor([sensor, target], "distance")).toBeCloseTo(200, 1);
    expect(await readSensor([sensor, target], "distance", { axis: 0, rangeMm: 150 })).toBe(150);
    expect(await readSensor([sensor, target], "distance", { axis: 0, rangeMm: 250 })).toBeCloseTo(200, 1);
  });

  it("respects custom rangeMm on TCS3200 color sensor while defaulting to 140 mm", async () => {
    const sensor = createDefaultShapeObject("box", {
      id: "sensor",
      transform: { position: [0, 0, 110], rotationDeg: [0, 0, 0] },
      dimensions: [40, 40, 8],
    });
    const tomato = createDefaultShapeObject("sphere", {
      id: "tomato",
      color: "#d63a2f",
      transform: { position: [0, 0, 20], rotationDeg: [0, 0, 0] },
      dimensions: [30, 30, 30],
      physics: { body: "dynamic", massKg: 0.12, friction: 0.5 },
    });
    // Tomato center is at Z=35, sensor base at Z=110 -> distance 75 mm
    expect(await readSensor([sensor, tomato], "color")).toBe("#d63a2f");
    expect(await readSensor([sensor, tomato], "color", { rangeMm: 50 })).toBe("#000000");
    expect(await readSensor([sensor, tomato], "color", { rangeMm: 100 })).toBe("#d63a2f");
  });
});
