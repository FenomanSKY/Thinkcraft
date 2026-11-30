// [Diubah oleh Codex - 2026-11-30] Gunakan tipe event sensor yang juga mendukung keluaran IMU terstruktur.
// [Diubah oleh Codex - 2026-11-29] Regresi massa, pantulan, traksi dan putaran conveyor
import { beforeAll, describe, expect, it } from "vitest";
import { initPhysics, PhysicsEngine, type SensorEvent } from "../src/physics/physics";
import { SCENE_DOC_VERSION, type SceneDoc, type ShapeObject } from "../src/scene-types";
import { conveyorLayout, buildConveyorMesh } from "../src/geometry/conveyor";
import { createTomatoSorterScene } from "../demo/tomato-scene";

function shape(spec: Partial<ShapeObject> & Pick<ShapeObject, "id" | "shape">): ShapeObject {
  return {
    kind: "shape",
    name: spec.id,
    parentId: null,
    transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] },
    dimensions: [20, 20, 20],
    color: "#999999",
    role: "solid",
    physics: { body: "static", massKg: 1, friction: 0.6 },
    ...spec,
  };
}
const scene = (objects: ShapeObject[]): SceneDoc => ({ version: SCENE_DOC_VERSION, units: "mm", objects });
const tomato = (x: number, z = 40, id = "tomato") =>
  shape({ id, shape: "sphere", transform: { position: [x, 0, z], rotationDeg: [0, 0, 0] }, dimensions: [30, 30, 30], color: "#d95344",
    physics: { body: "dynamic", massKg: 0.12, friction: 0.5 } });
const plate = (extra: Partial<ShapeObject> = {}) =>
  shape({ id: "plate", shape: "box", transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] }, dimensions: [80, 80, 5], meta: { sensor: "mass" }, ...extra });

function run(engine: PhysicsEngine, seconds: number) {
  const events: SensorEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    engine.step(1 / 60);
    events.push(...engine.drainSensorEvents());
  }
  return events;
}
const lastValue = (events: SensorEvent[], id: string) => events.filter((e) => e.objectId === id).at(-1)?.value;

beforeAll(async () => {
  await initPhysics();
});

describe("physics", () => {
  it("weighs a 120 g tomato resting on a mass-sensor plate", () => {
    const engine = new PhysicsEngine(scene([plate(), tomato(0)]));
    const events = run(engine, 2);
    expect(lastValue(events, "plate")).toBeGreaterThan(118);
    expect(lastValue(events, "plate")).toBeLessThan(122);
    engine.dispose();
  });

  it("a conveyor moves a ball along +X at about its belt speed", () => {
    const bed = shape({ id: "bed", shape: "box", dimensions: [600, 80, 10], transform: { position: [200, 0, 0], rotationDeg: [0, 0, 0] },
      meta: { conveyor: { speedMmS: 60, axis: "x" } } });
    const engine = new PhysicsEngine(scene([bed, tomato(0, 12)]));
    run(engine, 0.6); // settle + reach belt speed
    const x0 = engine.poses().get("tomato")!.position[0];
    run(engine, 2);
    const moved = engine.poses().get("tomato")!.position[0] - x0;
    expect(moved).toBeGreaterThan(120 * 0.8);
    expect(moved).toBeLessThan(120 * 1.2);
    engine.dispose();
  });

  it("a kinematic arm rotating about its pivot sweeps the tomato off the plate", () => {
    // Arm lies along +X behind the tomato (y = +30), hinged at its +X end; rotating +Z (counter-clockwise from above) swings it across the plate toward −Y.
    const arm = shape({ id: "arm", shape: "box", dimensions: [70, 6, 20], transform: { position: [5, 30, 5], rotationDeg: [0, 0, 0] },
      physics: { body: "kinematic", massKg: 0.1, friction: 0.3 }, joint: { type: "revolute", axis: "z", pivot: [35, 0, 0] } });
    const engine = new PhysicsEngine(scene([plate(), tomato(0), arm]));
    let events = run(engine, 1);
    expect(lastValue(events, "plate")).toBeGreaterThan(100);
    for (let a = 0; a <= 120; a += 2) {
      engine.setKinematic("arm", [5, 30, 5], [0, 0, a]);
      events = events.concat(run(engine, 1 / 30));
    }
    events = events.concat(run(engine, 1.5));
    expect(Number(lastValue(events, "plate"))).toBeLessThan(5);
    engine.dispose();
  });

  it("a colour sensor reports the colour of the object below it", () => {
    const sensor = shape({ id: "eye", shape: "box", dimensions: [40, 40, 4], transform: { position: [0, 0, 80], rotationDeg: [0, 0, 0] },
      meta: { sensor: "color" } });
    const engine = new PhysicsEngine(scene([plate({ meta: {} }), sensor, tomato(0)]));
    expect(lastValue(run(engine, 0.5), "eye")).toBe("#d95344");
    const far = new PhysicsEngine(scene([plate({ meta: {} }), sensor, tomato(150)]));
    expect(lastValue(run(far, 0.5), "eye")).toBe("#000000");
    engine.dispose();
    far.dispose();
  });

  it("a new engine from the same scene starts from the SceneDoc pose (reset)", () => {
    const doc = scene([plate(), tomato(0, 60)]);
    const a = new PhysicsEngine(doc);
    const start = a.poses().get("tomato")!.position;
    run(a, 1);
    expect(a.poses().get("tomato")!.position[2]).toBeLessThan(start[2] - 10);
    a.dispose();
    const b = new PhysicsEngine(doc);
    expect(b.poses().get("tomato")!.position).toEqual(expect.arrayContaining([expect.closeTo(0, 3), expect.closeTo(0, 3), expect.closeTo(60, 3)]));
    expect(doc.objects[1]!.transform.position).toEqual([0, 0, 60]); // SceneDoc untouched
    b.dispose();
  });

  it("Sortir Tomat: weighs each tomato accurately and the paddle steers them into different lanes", () => {
    // Emulates the template sketch: tomato detected → re-weigh every 0.25 s until two readings agree within
    // 1.5 g → read colour → aim servo → gate 0.5 s.
    const doc = createTomatoSorterScene();
    const engine = new PhysicsEngine(doc);
    const pos = (id: string) => doc.objects.find((o) => o.id === id)!.transform.position;
    const gate = pos("stopper_gate"), arm = pos("diverter_arm");
    const lane: Record<string, number> = { "#d63a2f": 45, "#e0883c": 130, "#6fae4f": 165 };
    let mass = 0, color = "#000000", phase = "check", t0 = 0, angle = 90, prev = 0, tries = 0;
    const weighed: { grams: number; color: string }[] = [];
    for (let i = 0; i < 60 * 18; i++) {
      const t = i / 60;
      if (phase === "check") { if (mass >= 5) { phase = "settle"; t0 = t; prev = mass; tries = 0; } }
      else if (phase === "settle" && t - t0 >= 0.25) {
        t0 = t;
        const stable = Math.abs(mass - prev) < 1.5 || ++tries >= 12;
        prev = mass;
        if (stable && mass >= 5) { weighed.push({ grams: mass, color }); angle = lane[color] ?? 15; phase = "aim"; }
        else if (stable) phase = "check";
      } else if (phase === "aim" && t - t0 >= 0.12) { phase = "open"; t0 = t; }
      else if (phase === "open" && t - t0 >= 0.5) { phase = "close"; t0 = t; }
      else if (phase === "close" && t - t0 >= 0.08) phase = "check";
      engine.setKinematic("stopper_gate", [gate[0], gate[1], phase === "open" ? gate[2] - 26 : gate[2]], [0, 0, 0]);
      engine.setKinematic("diverter_arm", arm, [0, 0, angle * 0.5 - 45]);
      engine.step(1 / 60);
      for (const ev of engine.drainSensorEvents()) {
        if (ev.objectId === "weigh_plate") mass = Number(ev.value);
        if (ev.objectId === "color_zone") color = String(ev.value);
      }
    }
    expect(weighed.map((w) => w.color)).toEqual(["#d63a2f", "#e0883c", "#6fae4f"]);
    weighed.forEach((w, k) => expect(Math.abs(w.grams - [120, 70, 130][k]!)).toBeLessThan(3));
    const p = engine.poses();
    const [r, o, g] = ["tomato_1", "tomato_2", "tomato_3"].map((id) => p.get(id)!.position);
    for (const q of [r, o, g]) expect(q![0]).toBeGreaterThan(220); // all past the paddle hinge, on the floor
    expect(r![1]).toBeGreaterThan(60); // ripe → +Y lane
    expect(o![1]).toBeLessThan(-132); // lane 3 is the outer bay on −Y
    expect(g![1]).toBeGreaterThan(-132); // lane 4 is the adjacent bay
    expect(g![1]).toBeLessThan(-60);
    engine.dispose();
  });
});

function conveyor(friction: number): ShapeObject {
  return shape({
    id: "belt", shape: "conveyor", dimensions: [2000, 120, 44], material: "rubber",
    params: { rollerDiameterMm: 40, idlers: 4, thicknessMm: 2, tensionN: 80, speedMmS: 1000 },
    physics: { body: "static", massKg: 1, friction: 0.5, massLocked: false, staticFriction: friction, dynamicFriction: friction },
  });
}

function beltBox(): ShapeObject {
  return shape({ id: "box", shape: "box", material: "steel",
    transform: { position: [-650, 0, 44], rotationDeg: [0, 0, 0] },
    dimensions: [80, 60, 12],
    physics: { body: "dynamic", massKg: 1, friction: 0.6, massLocked: true, staticFriction: 1, dynamicFriction: 1 },
  });
}

describe("physical materials and belt", () => {
  it("weighs a plastic box from its scaled volume and density", () => {
    const box = beltBox();
    box.material = "plastic";
    box.dimensions = [20, 20, 20];
    box.transform = { position: [0, 0, 8], rotationDeg: [0, 0, 0], scale: [2, 1, 1] };
    box.physics = { ...box.physics, massLocked: false, densityKgM3: 1250 };
    const engine = new PhysicsEngine(scene([plate(), box]));
    expect(Number(lastValue(run(engine, 2), "plate"))).toBeCloseTo(20, 0);
    engine.dispose();
  });

  it("converts a restitution of 0.8 to a rebound near 64% of drop height", () => {
    const floor = plate({ dimensions: [300, 300, 5] });
    const ball = tomato(0, 105);
    ball.physics = { ...ball.physics, massLocked: true, restitution: 0.8 };
    const engine = new PhysicsEngine(scene([floor, ball]));
    let rebound = 0;
    for (let i = 0; i < 60; i++) {
      engine.step(1 / 120);
      if (i > 20) rebound = Math.max(rebound, engine.poses().get("tomato")!.position[2] - 5);
    }
    expect(rebound).toBeGreaterThan(48);
    expect(rebound).toBeLessThan(75);
    engine.dispose();
  });

  it("limits belt acceleration by μg even when the speed target is far away", () => {
    const engine = new PhysicsEngine(scene([conveyor(0.05), beltBox()]));
    run(engine, 0.10);
    const x = engine.poses().get("box")!.position[0];
    run(engine, 0.10);
    const speed = (engine.poses().get("box")!.position[0] - x) / 0.1;
    expect(speed).toBeGreaterThan(10);
    expect(speed).toBeLessThan(105);
    engine.dispose();
  });

  it.each([[1, 930, 1020], [0.015, 15, 175]])("drives a box with μ=%s at the expected speed after half a second", (mu, min, max) => {
    const engine = new PhysicsEngine(scene([conveyor(mu), beltBox()]));
    run(engine, 0.5);
    const x = engine.poses().get("box")!.position[0];
    for (let i = 0; i < 12; i++) engine.step(1 / 120);
    const speed = (engine.poses().get("box")!.position[0] - x) / 0.1;
    expect(speed).toBeGreaterThan(min);
    expect(speed).toBeLessThan(max);
    engine.dispose();
  });

  it("lets an unsupported box fall after leaving the carrying run", () => {
    const belt = conveyor(1);
    belt.dimensions = [400, 120, 44];
    const load = beltBox();
    load.transform.position = [0, 0, 44];
    const engine = new PhysicsEngine(scene([belt, load]));
    run(engine, 1.2);
    const [x, , z] = engine.poses().get("box")!.position;
    expect(x).toBeGreaterThan(200);
    expect(z).toBeLessThan(0);
    engine.dispose();
  });

  it("slows the belt and increases sag under a heavy load", () => {
    const load = beltBox();
    load.physics.massKg = 20;
    const engine = new PhysicsEngine(scene([conveyor(1), load]));
    const empty = new PhysicsEngine(scene([conveyor(1)]));
    run(engine, 0.5);
    run(empty, 0.5);
    expect(engine.conveyorMotion("belt")!.speedMmS).toBeCloseTo(880, 0);
    expect(engine.conveyorMotion("belt")!.sagMm).toBeGreaterThan(empty.conveyorMotion("belt")!.sagMm);
    engine.dispose();
    empty.dispose();
  });

  it("keeps the belt mesh closed with the return run at the base", () => {
    const obj = conveyor(1);
    const mesh = buildConveyorMesh(conveyorLayout(obj.dimensions, obj.params));
    const edges = new Map<string, number>();
    for (let i = 0; i < mesh.indices.length; i += 3) {
      for (let side = 0; side < 3; side++) {
        const a = mesh.indices[i + side]!, b = mesh.indices[i + (side + 1) % 3]!;
        const edge = Math.min(a, b) + ":" + Math.max(a, b);
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      }
    }
    expect([...edges.values()].every((uses) => uses === 2)).toBe(true);
    const z = mesh.positions.filter((_, i) => i % 3 === 2);
    expect(Math.min(...z)).toBeCloseTo(0, 5);
    expect(Math.max(...z)).toBeCloseTo(1, 5);
  });

  it("advances roller angle at v/r, including signed speed overrides", () => {
    const engine = new PhysicsEngine(scene([conveyor(1)]));
    for (let i = 0; i < 12; i++) engine.step(1 / 120);
    expect(engine.conveyorMotion("belt")?.rollerAngleRad).toBeCloseTo(5, 5);
    engine.setConveyorSpeed("belt", -200);
    for (let i = 0; i < 12; i++) engine.step(1 / 120);
    expect(engine.conveyorMotion("belt")?.rollerAngleRad).toBeCloseTo(4, 5);
    engine.setConveyorRunning("belt", false);
    run(engine, 0.1);
    expect(engine.conveyorMotion("belt")?.rollerAngleRad).toBeCloseTo(4, 5);
    engine.dispose();
  });
});
