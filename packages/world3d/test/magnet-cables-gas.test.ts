// [Diubah oleh Gemini - 2026-12-07] Unit tests for Magnet smart snap/align, Editable 3D Cables (patch/undo/routing), and 3D MQ-2 Gas Sensor physics.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  applyCommand,
  autoRouteCableWaypoints,
  buildCableCurve,
  computeDropToSurfaceDeltaZ,
  computeMagneticDragSnap,
  computeMagnetSnapToTarget,
  createDefaultShapeObject,
  createEmptySceneDoc,
  createWorldCommand,
  migrateSceneDoc,
  PhysicsEngine,
  removeObjectsInDoc,
  revertCommand,
  type BoundingBox3,
  type MagnetTarget,
  type SceneCable,
  type SceneDoc,
} from "../src/index.js";

function makeBoxBounds(cx: number, cy: number, zMin: number, w: number, d: number, h: number): BoundingBox3 {
  return {
    min: [cx - w / 2, cy - d / 2, zMin],
    max: [cx + w / 2, cy + d / 2, zMin + h],
    size: [w, d, h],
    center: [cx, cy, zMin + h / 2],
  };
}

describe("Magnet snap & align (Tinkercad-style)", () => {
  const baseTarget: MagnetTarget = {
    id: "tunnel",
    name: "Sensor tunnel",
    bounds: makeBoxBounds(100, 20, 0, 80, 60, 50),
  };

  it("pulls moving object to target center X/Y and sits flush on top surface Z", () => {
    // Object slightly off-center (104, 17) and slightly hovering above tunnel top (55 vs 50)
    const moving = makeBoxBounds(104, 17, 55, 20, 20, 12);
    const res = computeMagneticDragSnap(moving, [baseTarget], {
      axes: ["x", "y"],
      autoSurfaceZ: true,
    });
    expect(res.correction[0]).toBeCloseTo(-4, 3);
    expect(res.correction[1]).toBeCloseTo(3, 3);
    expect(res.correction[2]).toBeCloseTo(-5, 3);
    expect(res.snapped.x).toContain("Center");
    expect(res.snapped.y).toContain("Center");
    expect(res.guides.length).toBeGreaterThanOrEqual(3);
    expect(res.summary).toContain("Magnet:");
  });

  it("does not yank intentional +6 mm Z lift back to floor Z = 0", () => {
    const moving = makeBoxBounds(0, 0, 6, 24, 24, 24);
    const res = computeMagneticDragSnap(moving, [], { axes: ["z"] });
    expect(res.correction[2]).toBe(0);
    expect(res.snapped.z).toBeUndefined();
  });

  it("drops an object neatly onto the highest supporting surface beneath it", () => {
    const floating = makeBoxBounds(100, 20, 95, 20, 20, 12);
    const dz = computeDropToSurfaceDeltaZ(floating, [baseTarget]);
    expect(dz).toBeCloseTo(-45, 3); // 95 -> 50 (top of tunnel)

    const overVoid = makeBoxBounds(-200, 0, 30, 20, 20, 12);
    expect(computeDropToSurfaceDeltaZ(overVoid, [baseTarget])).toBeCloseTo(-30, 3); // 30 -> 0 floor
  });

  it("computes 1-click center-top, center-xy, stack-top, and match-z deltas", () => {
    const moving = makeBoxBounds(10, -30, 12, 20, 20, 10);
    expect(computeMagnetSnapToTarget(moving, baseTarget.bounds, "center-top")).toEqual([90, 50, 38]);
    expect(computeMagnetSnapToTarget(moving, baseTarget.bounds, "center-xy")).toEqual([90, 50, 0]);
    expect(computeMagnetSnapToTarget(moving, baseTarget.bounds, "stack-top")).toEqual([0, 0, 38]);
    expect(computeMagnetSnapToTarget(moving, baseTarget.bounds, "match-z")).toEqual([0, 0, -12]);
  });
});

describe("Editable 3D Cables (schema, undo/redo, routing)", () => {
  it("persists cables through migrateSceneDoc, undo/redo patches, and cleans up on object removal", () => {
    const boxA = createDefaultShapeObject("box", { id: "ctrl", name: "Control Box", transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] } });
    const boxB = createDefaultShapeObject("box", { id: "servo", name: "Servo 1", transform: { position: [120, 0, 0], rotationDeg: [0, 0, 0] } });
    const base: SceneDoc = { ...createEmptySceneDoc(), objects: [boxA, boxB] };

    const cable: SceneCable = {
      id: "cbl_1",
      label: "Servo 1 signal",
      fromObjectId: "ctrl",
      toObjectId: "servo",
      waypoints: [[0, 40, 25], [120, 40, 25]],
      color: "#f59e0b",
      radiusMm: 2,
      routing: "orthogonal",
      partId: "servo1",
      signalKind: "actuator",
    };

    const withCable = migrateSceneDoc({ ...base, cables: [cable] });
    expect(withCable.cables).toHaveLength(1);
    expect(withCable.cables![0]!.waypoints).toEqual([[0, 40, 25], [120, 40, 25]]);

    // Undo / Redo round-trip via createWorldCommand
    const cmd = createWorldCommand("Add cable", "world", base, withCable);
    expect(cmd).not.toBeNull();
    const applied = applyCommand(base, cmd!);
    expect(applied.cables).toHaveLength(1);
    const reverted = revertCommand(applied, cmd!);
    expect(reverted.cables).toBeUndefined();

    // Removing connected object cleans up dangling cables
    const { nextDoc } = removeObjectsInDoc(applied, ["servo"]);
    expect(nextDoc.cables).toBeUndefined();
  });

  it("auto-routes via cable tray and builds valid 3D curves for orthogonal, smooth, and direct modes", () => {
    const wps = autoRouteCableWaypoints([0, 0, 20], [180, 0, 20], { trayY: 60, trayZ: 55 });
    expect(wps.length).toBeGreaterThanOrEqual(2);
    expect(wps[0]![1]).toBe(60);

    const start = new THREE.Vector3(0, 0, 20);
    const end = new THREE.Vector3(180, 0, 20);
    for (const mode of ["orthogonal", "smooth", "direct"] as const) {
      const curve = buildCableCurve(start, wps, end, mode);
      expect(curve.getLength()).toBeGreaterThan(150);
      const p0 = curve.getPoint(0);
      const p1 = curve.getPoint(1);
      expect(p0.distanceTo(start)).toBeLessThan(0.5);
      expect(p1.distanceTo(end)).toBeLessThan(0.5);
    }
  });
});

describe("3D Gas Sensor (MQ-2) physics sampling", () => {
  it("reads high gasPpm when a rotten tomato enters sensor range and returns to ambientPpm when absent", async () => {
    const sensor = createDefaultShapeObject("cylinder", {
      id: "gas_hood",
      name: "MQ-2 Gas Sensor",
      dimensions: [24, 24, 18],
      transform: { position: [0, 0, 90], rotationDeg: [0, 0, 0] },
      physics: { body: "static", massKg: 0.1, friction: 0.3 },
    });
    const rottenTomato = createDefaultShapeObject("sphere", {
      id: "tom_rotten",
      name: "Rotten Tomato",
      dimensions: [42, 42, 42],
      transform: { position: [0, 0, 40], rotationDeg: [0, 0, 0] },
      physics: { body: "static", massKg: 0.11, friction: 0.5, gasPpm: 4000 },
    });

    const engine = await PhysicsEngine.create({ ...createEmptySceneDoc(), objects: [sensor, rottenTomato] });
    try {
      engine.setSensors([{ id: "0:gas1", objectId: "gas_hood", kind: "gas", params: { rangeMm: 80, ambientPpm: 250 } }]);
      engine.step(0.02);
      const events = engine.drainSensorEvents();
      const reading = events.find((e) => e.kind === "gas");
      expect(reading).toBeDefined();
      expect(typeof reading!.value).toBe("number");
      // Distance is ~38 mm <= 80 * 0.55 = 44 mm -> full emission 4000 + ambient 250 = 4250 ppm
      expect(reading!.value as number).toBeGreaterThanOrEqual(3800);
    } finally {
      engine.dispose();
    }

    // Far away -> ambient 250 ppm
    const farTomato = { ...rottenTomato, transform: { position: [250, 0, 40] as [number, number, number], rotationDeg: [0, 0, 0] as [number, number, number] } };
    const engineFar = await PhysicsEngine.create({ ...createEmptySceneDoc(), objects: [sensor, farTomato] });
    try {
      engineFar.setSensors([{ id: "0:gas1", objectId: "gas_hood", kind: "gas", params: { rangeMm: 80, ambientPpm: 250 } }]);
      engineFar.step(0.02);
      const reading = engineFar.drainSensorEvents().find((e) => e.kind === "gas");
      expect(reading?.value).toBe(250);
    } finally {
      engineFar.dispose();
    }
  });
});
