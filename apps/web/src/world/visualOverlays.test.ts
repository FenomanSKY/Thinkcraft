// [Diubah oleh Gemini - 2026-12-06] Unit tests untuk builder overlay visual sensor, connector, konveyor, dan relasi di apps/web.
import { describe, expect, it } from "vitest";
import type { PartInstance } from "@rakit/shared";
import { createDefaultShapeObject, type SceneDoc, type SensorEvent } from "@rakit/world3d";
import type { Binding } from "./bindings";
import { buildWorldOverlays } from "./visualOverlays";

describe("buildWorldOverlays", () => {
  const parts: PartInstance[] = [
    { id: "servo1", kind: "servo", pins: { signal: "D9", vcc: "5V", gnd: "GND" }, props: {} },
    { id: "stopper1", kind: "solenoid-mosfet", pins: { gate: "D10", vcc: "5V", gnd: "GND" }, props: {} },
    { id: "scale1", kind: "hx711-load-cell", pins: { dout: "D2", sck: "D3" }, props: {} },
    { id: "color1", kind: "tcs3200", pins: { s0: "D4", out: "D8" }, props: {} },
    { id: "sonar1", kind: "hc-sr04", pins: { trig: "D11", echo: "D12" }, props: {} },
  ];

  const scene: SceneDoc = {
    version: 1,
    units: "mm",
    objects: [
      createDefaultShapeObject("conveyor", { id: "conveyor_belt", params: { speedMmS: 30, direction: 1 } }),
      createDefaultShapeObject("box", {
        id: "diverter_arm",
        transform: { position: [250, 0, 0], rotationDeg: [0, 0, 0] },
        joint: { type: "revolute", axis: "z", limits: [-90, 90], pivot: [-45, 0, 0] },
      }),
      createDefaultShapeObject("box", {
        id: "servo_housing",
        transform: { position: [205, 0, 48], rotationDeg: [0, 0, 0] },
      }),
      createDefaultShapeObject("box", { id: "stopper_gate" }),
      createDefaultShapeObject("sphere", { id: "led_status" }),
      createDefaultShapeObject("box", { id: "weigh_plate" }),
      createDefaultShapeObject("box", { id: "color_zone" }),
      createDefaultShapeObject("box", { id: "laser_box" }),
      createDefaultShapeObject("box", {
        id: "free_hinge",
        joint: { type: "revolute", axis: "y", limits: [-30, 60], pivot: [0, 0, 0] },
      }),
    ],
  };

  const bindings: Binding[] = [
    { partId: "servo1", objectId: "diverter_arm", mapping: "angle:rotateZ", params: { scale: 0.5, offset: -45 } },
    { partId: "stopper1", objectId: "stopper_gate", mapping: "energized:offsetZ", params: { scale: -26 } },
    { partId: "stopper1", objectId: "led_status", mapping: "energized:glow", params: { on: 1.6 } },
    { partId: "scale1", objectId: "weigh_plate", mapping: "sensor:massGrams" },
    { partId: "color1", objectId: "color_zone", mapping: "sensor:rgb" },
    { partId: "sonar1", objectId: "laser_box", mapping: "sensor:distanceCm", params: { axis: 0, rangeMm: 300 } },
  ];

  it("maps every sensor, connector, unbound joint, conveyor, and relationship link", () => {
    const { items, links } = buildWorldOverlays({
      scene,
      parts,
      bindings,
      partStates: {},
      readings: new Map(),
      simRunning: false,
    });

    const byObj = (id: string) => items.find((i) => i.objectId === id);
    expect(byObj("diverter_arm")).toMatchObject({
      kind: "connector-axle",
      axis: 2,
      angleStartDeg: -45,
      angleEndDeg: 45,
      angleRestDeg: 0,
      pivot: [-45, 0, 0],
      pin: "D9",
    });
    expect(byObj("stopper_gate")).toMatchObject({
      kind: "connector-slider",
      axis: 2,
      strokeMm: -26,
      pin: "D10",
    });
    expect(byObj("weigh_plate")).toMatchObject({ kind: "sensor-contact", sensorKind: "mass" });
    expect(byObj("color_zone")).toMatchObject({ kind: "sensor-color", sensorKind: "color", rangeMm: 140 });
    expect(byObj("laser_box")).toMatchObject({ kind: "sensor-ray", sensorKind: "distance", axis: 0, rangeMm: 300 });
    expect(byObj("conveyor_belt")).toMatchObject({ kind: "connector-belt", speedMmS: 30, source: "conveyor" });
    expect(byObj("free_hinge")).toMatchObject({
      kind: "connector-axle",
      axis: 1,
      angleStartDeg: -30,
      angleEndDeg: 60,
      source: "joint",
    });

    // Shared-part link between stopper_gate and led_status via stopper1
    expect(links.some((l) => l.kind === "shared-part" && l.fromObjectId === "stopper_gate" && l.toObjectId === "led_status")).toBe(true);
    // Shaft mount link between servo_housing and diverter_arm
    expect(links.some((l) => l.kind === "mount" && l.fromObjectId === "servo_housing" && l.toObjectId === "diverter_arm")).toBe(true);
    // Signal flow link from sensors to actuators
    expect(links.some((l) => l.kind === "signal-flow" && l.fromObjectId === "color_zone" && l.toObjectId === "diverter_arm")).toBe(true);
  });

  it("reflects live simulation angles and sensor readings during Sim Lab / Run", () => {
    const readings = new Map<string, SensorEvent>([
      ["3:scale1", { sensorId: "3:scale1", objectId: "weigh_plate", kind: "mass", value: 120.3 }],
      ["4:color1", { sensorId: "4:color1", objectId: "color_zone", kind: "color", value: "#d63a2f" }],
      ["5:sonar1", { sensorId: "5:sonar1", objectId: "laser_box", kind: "distance", value: 142 }],
    ]);
    const { items } = buildWorldOverlays({
      scene,
      parts,
      bindings,
      partStates: { servo1: { angle: 150 }, stopper1: { energized: true } },
      readings,
      simRunning: true,
    });

    const arm = items.find((i) => i.objectId === "diverter_arm");
    expect(arm?.angleCurrentDeg).toBe(30); // 150 * 0.5 - 45
    expect(arm?.liveText).toBe("+30°");

    const scale = items.find((i) => i.objectId === "weigh_plate");
    expect(scale?.liveText).toBe("120.3 g");
    expect(scale?.active).toBe(true);

    const color = items.find((i) => i.objectId === "color_zone");
    expect(color?.liveColor).toBe("#d63a2f");
    expect(color?.active).toBe(true);

    const sonar = items.find((i) => i.objectId === "laser_box");
    expect(sonar?.liveText).toBe("14.2 cm");
    expect(sonar?.active).toBe(true);
  });

  it("maps MQ-2 gas sensor bindings to sensor-zone overlays with live ppm threshold activity", () => {
    const gasParts: PartInstance[] = [
      { id: "gas1", kind: "mq-2", pins: { analog: "A2", vcc: "5V", gnd: "GND" }, props: { threshold: 1500 } },
    ];
    const gasScene: SceneDoc = {
      version: 1,
      units: "mm",
      objects: [createDefaultShapeObject("cylinder", { id: "gas_hood" })],
    };
    const gasBindings: Binding[] = [
      { partId: "gas1", objectId: "gas_hood", mapping: "sensor:gasPpm", params: { rangeMm: 80, ambientPpm: 250 } },
    ];
    const readings = new Map<string, SensorEvent>([
      ["0:gas1", { sensorId: "0:gas1", objectId: "gas_hood", kind: "gas", value: 4100 }],
    ]);
    const { items } = buildWorldOverlays({
      scene: gasScene,
      parts: gasParts,
      bindings: gasBindings,
      partStates: { gas1: { gasPpm: 4100 } },
      readings,
      simRunning: true,
    });
    expect(items[0]).toMatchObject({
      kind: "sensor-zone",
      sensorKind: "gas",
      rangeMm: 80,
      liveText: "4100 ppm",
      active: true,
    });
  });
});
