// [Diubah oleh Gemini - 2026-12-07] Tambah binding sensor:gasPpm untuk sensor gas MQ-2 di dunia 3D.
// [Diubah oleh Codex - 2026-11-30] Katalog binding bersama untuk Inspector, simulator, dan asisten.
import type { PartKind } from "./index.js";
import { SENSOR_DEFAULTS, type SensorKind } from "../../world3d/src/physics/sensor-types.js";

/**
 * The bindings the Inspector offers per part kind.
 * Write ("<state>:<effect>"): the simulated part moves / lights / colours a 3D object.
 * Read ("sensor:<input>"): a physics sensor on the 3D object feeds the simulated part.
 */
export interface BindingOption {
  mapping: string;
  label: string;
  direction: "write" | "read";
  /** Default params for linear effects: value · scale + offset (then clamped to min/max). */
  params?: Record<string, number>;
  /** Read bindings: the physics sensor the object becomes. */
  sensor?: SensorKind;
  hint?: string;
}

function read(mapping: string, label: string, sensor: SensorKind, hint: string): BindingOption {
  const params = SENSOR_DEFAULTS[sensor];
  return { mapping, label, sensor, direction: "read", hint, ...(Object.keys(params).length ? { params } : {}) };
}

function write(mapping: string, label: string, params?: Record<string, number>, hint?: string): BindingOption {
  return { mapping, label, direction: "write", params, hint };
}

const OPTIONS: Partial<Record<PartKind, BindingOption[]>> = {
  servo: [
    { mapping: "angle:rotateZ", label: "Angle turns it about Z", direction: "write", params: { scale: 1, offset: -90 } },
    { mapping: "angle:rotateX", label: "Angle turns it about X", direction: "write", params: { scale: 1, offset: -90 } },
    { mapping: "angle:rotateY", label: "Angle turns it about Y", direction: "write", params: { scale: 1, offset: -90 } },
  ],
  "solenoid-mosfet": [
    { mapping: "energized:offsetZ", label: "Energised moves it along Z", direction: "write", params: { scale: -20 } },
    { mapping: "energized:offsetX", label: "Energised moves it along X", direction: "write", params: { scale: 20 } },
    { mapping: "energized:offsetY", label: "Energised moves it along Y", direction: "write", params: { scale: 20 } },
    { mapping: "energized:glow", label: "Energised makes it glow", direction: "write", params: { on: 1.5 } },
  ],
  "dc-motor": [
    write("angle:rotate", "Spin from motor angle", { axis: 2, scale: 1, offset: 0 }, "Choose a kinematic body to spin its collider as well."),
    { mapping: "speed:conveyorSpeed", label: "Belt speed from motor", direction: "write", params: { scale: 1, offset: 0 } },
  ],
  relay: [
    write("energized:glow", "Glow while relay is on", { on: 1.5 }),
    write("energized:offsetX", "Move along X while relay is on", { scale: 5, offset: 0 }),
    write("energized:offsetY", "Move along Y while relay is on", { scale: 5, offset: 0 }),
    write("energized:offsetZ", "Move along Z while relay is on", { scale: 5, offset: 0 }),
    { mapping: "energized:conveyorSpeed", label: "Run belt while relay is on", direction: "write", params: { scale: 1, offset: 0 } },
  ],
  led: [
    { mapping: "brightness:glow", label: "Brightness makes it glow", direction: "write", params: { on: 1.6 } },
  ],
  potentiometer: [
    { mapping: "position:rotateZ", label: "Knob position turns it about Z", direction: "write", params: { scale: 270, offset: -135 } },
  ],
  "push-button": [
    { mapping: "pressed:offsetZ", label: "Pressed pushes it down", direction: "write", params: { scale: -2 } },
  ],
  "hx711-load-cell": [
    read("sensor:massGrams", "Weigh what rests on it", "mass", "Use a solid platform. Dynamic loads report their weight in grams."),
  ],
  tcs3200: [
    read("sensor:rgb", "Read the colour below it", "color", "Detects a dynamic object passing below the sensor footprint."),
    { mapping: "hex:color", label: "Show the sensed colour", direction: "write" },
  ],
  mpu6050: [read("sensor:motionAxes", "Read acceleration and rotation", "imu", "Uses the object's local axes for acceleration in g and angular rate in °/s. Upright and still reads +1 g on Z.")],
  bmp280: [read("sensor:pressureHpa", "Read pressure from altitude", "barometer", "World Z = sea level at 0 mm. Set an altitude offset in metres for larger elevation changes.")],
  "tilt-switch": [read("sensor:tilted", "Close when tilted", "tilt", "Closes when local +Z tilts past the angle from world up.")],
  "hc-sr04": [read("sensor:distanceCm", "Read ultrasonic distance", "distance", "Casts from the object's centre along a local axis. No hit reads 400 cm.")],
  "ir-obstacle": [read("sensor:detected", "Detect an obstacle ahead", "obstacle", "Casts from the object's centre along a local axis up to the selected range.")],
  "ir-line": [read("sensor:detected", "Detect a dark surface below", "line", "Samples the first surface below. Black is 0 and white is 255.")],
  pir: [read("sensor:motion", "Detect motion in its zone", "motion", "Moving dynamic colliders trigger it inside the object's bounds plus the zone padding.")],
  "reed-switch": [read("sensor:magnet", "Close near a magnet", "magnet", "Measures centre distance to objects marked Magnet in Material or named with the word magnet.")],
  "hall-switch": [read("sensor:magnet", "Detect a nearby magnet", "magnet", "Measures centre distance to objects marked Magnet in Material or named with the word magnet.")],
  "mq-2": [read("sensor:gasPpm", "Read nearby gas level", "gas", "Measures gas emission (ppm) of objects within sensing range, such as ripe or rotten produce.")],
  fsr: [read("sensor:forceN", "Read contact force", "force", "Measures normal contact force in newtons. Put a dynamic load against the object.")],
  "rotary-encoder": [read("sensor:position", "Read rotation in detents", "encoder", "Counts turns about a local axis from the zero pose, within the simulator's ±24 detents.")],
  "rgb-led": [write("hex:colorGlow", "Show RGB colour and glow", { on: 1.5 })],
  ws2812: [write("colors:pixels", "Show pixel colours", undefined, "Uses the first pixel on this object or colours its direct children in scene order.")],
  "stepper-28byj48": [write("angle:rotate", "Turn from step position", { axis: 2, scale: 1, offset: 0 }, "Choose a kinematic body to turn its collider as well.")],
  buzzer: [write("on:glow", "Glow while sounding", { on: 1.5 })],
  "lcd-i2c": [write("text:screen", "Show LCD text on top")],
  ssd1306: [write("framebuffer:screen", "Show OLED pixels on top")],
  "seven-segment": [write("segments:screen", "Show the digit on top")],
  tm1637: [write("digits:screen", "Show four digits on top")],
};

export function bindingOptions(kind: PartKind): BindingOption[] {
  return OPTIONS[kind] ?? [];
}

export function bindingOption(kind: PartKind, mapping: string): BindingOption | undefined {
  return bindingOptions(kind).find((o) => o.mapping === mapping);
}


export const BINDABLE_PART_KINDS = Object.keys(OPTIONS) as PartKind[];
export const BINDING_MAPPINGS = [...new Set(Object.values(OPTIONS).flatMap((options) => options.map(({ mapping }) => mapping)))];


const READ_SENSORS = new Map<string, Set<SensorKind>>();
for (const option of Object.values(OPTIONS).flat()) {
  if (!option.sensor) continue;
  const kinds = READ_SENSORS.get(option.mapping) ?? new Set<SensorKind>();
  kinds.add(option.sensor);
  READ_SENSORS.set(option.mapping, kinds);
}

export function bindingFitsObject(mapping: string, obj: { role: string; kind: string; shape?: string; parentId?: string | null }): boolean {
  if (obj.role !== "solid") return false;
  if (mapping.startsWith("sensor:") && obj.parentId) return false;
  return !mapping.endsWith(":conveyorSpeed") || (obj.kind === "shape" && obj.shape === "conveyor");
}

export function bindingSensorMatches(mapping: string, kind: SensorKind): boolean {
  return READ_SENSORS.get(mapping)?.has(kind) ?? false;
}
