// [Diubah oleh Gemini - 2026-12-07] Tambah grup komponen pasif (resistor, capacitor, diode) beserta tipe pin "passive".
// [Diubah oleh Codex - 2026-11-29] Mengaktifkan motor dan LCD serta menetapkan pin TWI Arduino Uno.
import { BASIC_INPUTS, DHT_LIMITS, DS18B20_TEMPERATURE, ENCODER_RANGE, KEYPAD_COLS, KEYPAD_ROWS, MPU_INPUTS, RGB_CHANNELS, RTC_DEFAULT_EPOCH, SEGMENTS, STEPPER_COILS, type PartInputControl } from "@rakit/sim-core";
import type { PartInstance, PartKind, PinId } from "@rakit/shared";

/** What a part pin may be wired to on the Uno. */
export type PinType = "digital" | "analog" | "pwm" | "sda" | "scl" | "power" | "ground" | "common" | "passive";
export type BoardPin = PinId | "5V" | "3V3" | "GND";

export interface PinDef {
  name: string;
  type: PinType;
  /** The simulator refuses the part unless this pin is wired. */
  required?: boolean;
}

export interface PartDef {
  kind: PartKind;
  label: string;
  group: "Passive" | "Actuators" | "Sensors & input" | "Displays";
  /** id prefix: servo → servo1, servo2… */
  prefix: string;
  pins: PinDef[];
  props: Record<string, number | string | boolean>;
  controls?: PartInputControl[];
  /** false = shown in the library but not simulated yet. */
  supported: boolean;
}

const vcc: PinDef = { name: "vcc", type: "power" };
const gnd: PinDef = { name: "gnd", type: "ground" };
const i2cPins: PinDef[] = [{ name: "sda", type: "sda", required: true }, { name: "scl", type: "scl", required: true }, vcc, gnd];

const basicInputs: PartDef[] = Object.entries(BASIC_INPUTS).flatMap(([kind, spec]) => {
  if (!spec) return [];
  const { analog, digital } = spec;
  const alternativeOutputs = analog.length === 1 && digital !== undefined;
  const pins: PinDef[] = analog.map(({ name }) => ({ name, type: "analog", required: !alternativeOutputs }));
  if (digital) pins.push({ name: digital.name, type: "digital", required: !alternativeOutputs });
  const switchOnly = kind === "slide-switch" || kind === "tilt-switch" || kind === "reed-switch";
  const props = Object.fromEntries(spec.controls.map(({ key, initial }) => [key, initial]));
  return [{
    kind: kind as PartKind, label: spec.label, prefix: spec.prefix, group: "Sensors & input",
    supported: true, pins: [...pins, ...(switchOnly ? [gnd] : [vcc, gnd])], props, controls: spec.controls,
  }];
});
const common: PinDef = { name: "common", type: "common" };

// [Diubah oleh Codex - 2026-11-29] Pin, grup, dan konfigurasi part analog/digital.
export const PART_DEFS: PartDef[] = [
  { kind: "resistor", label: "Resistor", group: "Passive", prefix: "res", supported: true,
    pins: [{ name: "t1", type: "passive" }, { name: "t2", type: "passive" }],
    props: { resistanceOhms: 220 } },
  { kind: "capacitor", label: "Capacitor", group: "Passive", prefix: "cap", supported: true,
    pins: [{ name: "pos", type: "passive" }, { name: "neg", type: "passive" }],
    props: { capacitanceUf: 100, polarized: true } },
  { kind: "diode", label: "Diode (1N4007)", group: "Passive", prefix: "diode", supported: true,
    pins: [{ name: "anode", type: "passive" }, { name: "cathode", type: "passive" }],
    props: { forwardV: 0.7 } },
  { kind: "servo", label: "Micro servo", group: "Actuators", prefix: "servo", supported: true,
    pins: [{ name: "signal", type: "pwm", required: true }, vcc, gnd], props: { initialAngle: 90 } },
  { kind: "solenoid-mosfet", label: "Solenoid + MOSFET", group: "Actuators", prefix: "solenoid", supported: true,
    pins: [{ name: "gate", type: "digital", required: true }, vcc, gnd], props: {} },
  { kind: "led", label: "LED", group: "Actuators", prefix: "led", supported: true,
    pins: [{ name: "anode", type: "digital", required: true }, { name: "cathode", type: "ground" }], props: { color: "red" } },
  { kind: "dc-motor", label: "DC motor", group: "Actuators", prefix: "motor", supported: true,
    pins: [{ name: "en", type: "pwm" }, { name: "in1", type: "digital" }, { name: "in2", type: "digital" }, vcc, gnd],
    props: { maxRpm: 300, inertiaMs: 25 } },
  { kind: "buzzer", label: "Piezo buzzer", group: "Actuators", prefix: "buzzer", supported: true,
    pins: [{ name: "signal", type: "digital", required: true }, gnd], props: {} },
  { kind: "rgb-led", label: "RGB LED", group: "Actuators", prefix: "rgb", supported: true,
    pins: [...RGB_CHANNELS.map((name): PinDef => ({ name, type: "pwm", required: true })), common],
    props: { commonAnode: false } },
  { kind: "relay", label: "Relay module", group: "Actuators", prefix: "relay", supported: true,
    pins: [{ name: "in", type: "digital", required: true }, vcc, gnd], props: { activeLow: true } },
  { kind: "stepper-28byj48", label: "28BYJ-48 + ULN2003", group: "Actuators", prefix: "stepper", supported: true,
    pins: [...STEPPER_COILS.map((name): PinDef => ({ name, type: "digital", required: true })), vcc, gnd],
    props: { stepsPerRevolution: 4096 } },
  { kind: "tcs3200", label: "TCS3200 colour sensor", group: "Sensors & input", prefix: "color", supported: true,
    pins: [
      { name: "s0", type: "digital" }, { name: "s1", type: "digital" }, { name: "s2", type: "digital" }, { name: "s3", type: "digital" },
      { name: "out", type: "digital", required: true }, vcc, gnd,
    ],
    props: { r: 0, g: 0, b: 0 } },
  { kind: "hx711-load-cell", label: "Load cell + HX711", group: "Sensors & input", prefix: "scale", supported: true,
    pins: [{ name: "dout", type: "digital", required: true }, { name: "sck", type: "digital", required: true }, vcc, gnd],
    props: { massGrams: 0, scaleCountsPerGram: 420 } },
  { kind: "fsr", label: "FSR (force)", group: "Sensors & input", prefix: "fsr", supported: true,
    pins: [{ name: "signal", type: "analog", required: true }, vcc, gnd], props: { forceN: 0 } },
  { kind: "hc-sr04", label: "HC-SR04 ultrasonic", group: "Sensors & input", prefix: "sonar", supported: true,
    pins: [{ name: "trig", type: "digital", required: true }, { name: "echo", type: "digital", required: true }, vcc, gnd],
    props: { distanceCm: 20 } },
  { kind: "potentiometer", label: "Potentiometer", group: "Sensors & input", prefix: "pot", supported: true,
    pins: [{ name: "wiper", type: "analog", required: true }, vcc, gnd], props: { position: 0.5 } },
  { kind: "push-button", label: "Push button", group: "Sensors & input", prefix: "btn", supported: true,
    pins: [{ name: "pin", type: "digital", required: true }, gnd], props: { pull: "pullup" } },
  ...basicInputs,
  { kind: "rotary-encoder", label: "Rotary encoder", group: "Sensors & input", prefix: "encoder", supported: true,
    pins: [{ name: "a", type: "digital", required: true }, { name: "b", type: "digital", required: true },
      { name: "sw", type: "digital" }, vcc, gnd],
    props: { position: 0, pressed: false },
    controls: [
      { key: "position", label: "Position", unit: "detents", initial: 0, min: -ENCODER_RANGE, max: ENCODER_RANGE, step: 1 },
      { key: "pressed", label: "Button pressed", initial: false },
    ] },
  { kind: "keypad-4x4", label: "4×4 matrix keypad", group: "Sensors & input", prefix: "keypad", supported: true,
    pins: [...KEYPAD_ROWS, ...KEYPAD_COLS].map((name) => ({ name, type: "digital", required: true })),
    props: { key: 0 } },
  { kind: "ds3231", label: "DS3231 real-time clock", group: "Sensors & input", prefix: "rtc", supported: true,
    pins: i2cPins, props: { epochSeconds: RTC_DEFAULT_EPOCH, temperatureC: 25 },
    controls: [{ key: "temperatureC", label: "Temperature", unit: "°C", min: -40, max: 85, step: 0.25, initial: 25 }] },
  { kind: "bmp280", label: "BMP280 barometer", group: "Sensors & input", prefix: "bmp", supported: true,
    pins: i2cPins, props: { address: "0x76", temperatureC: 22, pressureHpa: 1013.25 },
    controls: [
      { key: "temperatureC", label: "Temperature", unit: "°C", min: -40, max: 85, step: 0.1, initial: 22 },
      { key: "pressureHpa", label: "Pressure", unit: "hPa", min: 300, max: 1100, step: 0.25, initial: 1013.25 },
    ] },
  { kind: "mpu6050", label: "MPU6050 accel / gyro", group: "Sensors & input", prefix: "imu", supported: true,
    pins: i2cPins, props: { address: "0x68", ...Object.fromEntries(MPU_INPUTS.map(({ key, initial }) => [key, initial])) },
    controls: [...MPU_INPUTS] },
  { kind: "ds18b20", label: "DS18B20 thermometer", group: "Sensors & input", prefix: "ds18b20", supported: true,
    pins: [{ name: "data", type: "digital", required: true }, vcc, gnd],
    props: { temperatureC: DS18B20_TEMPERATURE.initial },
    controls: [{ key: "temperatureC", label: "Temperature", unit: "°C", ...DS18B20_TEMPERATURE }] },
  ...(["dht11", "dht22"] as const).map((kind): PartDef => {
    const { temperature, humidity, precision } = DHT_LIMITS[kind];
    return {
      kind, label: kind.toUpperCase(), prefix: kind, group: "Sensors & input", supported: true,
      pins: [{ name: "data", type: "digital", required: true }, vcc, gnd],
      props: { temperatureC: 25, humidity: 50 },
      controls: [
        { key: "temperatureC", label: "Temperature", unit: "°C", initial: 25, min: temperature[0], max: temperature[1], step: precision },
        { key: "humidity", label: "Relative humidity", unit: "% RH", initial: 50, min: humidity[0], max: humidity[1], step: precision },
      ],
    };
  }),
  { kind: "seven-segment", label: "7-segment digit", group: "Displays", prefix: "digit", supported: true,
    pins: [...SEGMENTS.map((name): PinDef => ({ name, type: "digital", required: name !== "dp" })), common],
    props: { commonAnode: false } },
  { kind: "tm1637", label: "TM1637 4-digit display", group: "Displays", prefix: "tm", supported: true,
    pins: [{ name: "clk", type: "digital", required: true }, { name: "dio", type: "digital", required: true }, vcc, gnd], props: {} },
  { kind: "ws2812", label: "WS2812B NeoPixel strip", group: "Displays", prefix: "pixel", supported: true,
    pins: [{ name: "data", type: "digital", required: true }, vcc, gnd], props: { pixels: 8 } },
  { kind: "ssd1306", label: "SSD1306 OLED 128×64", group: "Displays", prefix: "oled", supported: true,
    pins: [{ name: "sda", type: "sda", required: true }, { name: "scl", type: "scl", required: true }, vcc, gnd],
    props: { address: "0x3C" } },
  { kind: "lcd-i2c", label: "LCD I2C", group: "Displays", prefix: "lcd", supported: true,
    pins: [{ name: "sda", type: "sda", required: true }, { name: "scl", type: "scl", required: true }, vcc, gnd],
    props: { address: "0x27", cols: 16, rows: 2 } },
];

const BY_KIND = new Map(PART_DEFS.map((d) => [d.kind, d]));

export function partDef(kind: PartKind): PartDef | undefined {
  return BY_KIND.get(kind);
}

/** Pins of a placed part: the catalog pins plus any extra pins already present in the project file. */
export function partPins(part: PartInstance): PinDef[] {
  const def = partDef(part.kind);
  const pins = def ? [...def.pins] : [];
  for (const name of Object.keys(part.pins)) {
    if (!pins.some((p) => p.name === name)) pins.push({ name, type: "digital" });
  }
  return pins;
}

export const DIGITAL_PINS: PinId[] = Array.from({ length: 14 }, (_, i) => `D${i}` as PinId);
export const ANALOG_PINS: PinId[] = Array.from({ length: 6 }, (_, i) => `A${i}` as PinId);
export const PWM_PINS = new Set<string>(["D3", "D5", "D6", "D9", "D10", "D11"]);

/** Board pins a part pin may connect to (best first). */
export function compatibleBoardPins(type: PinType): BoardPin[] {
  switch (type) {
    case "power":
      return ["5V", "3V3"];
    case "ground":
      return ["GND"];
    case "common":
      return ["GND", "5V", "3V3"];
    case "passive":
      return [...DIGITAL_PINS, ...ANALOG_PINS, "5V", "3V3", "GND"];
    case "sda":
      return ["A4"];
    case "scl":
      return ["A5"];
    case "analog":
      return [...ANALOG_PINS];
    case "pwm":
      // Servo.h works on any digital pin; hardware-PWM pins are listed first.
      return [...DIGITAL_PINS.filter((p) => PWM_PINS.has(p)), ...DIGITAL_PINS.filter((p) => !PWM_PINS.has(p)), ...ANALOG_PINS];
    default:
      return [...DIGITAL_PINS, ...ANALOG_PINS];
  }
}

export function isCompatible(type: PinType, target: BoardPin): boolean {
  return compatibleBoardPins(type).includes(target);
}

/** Required pins that are not wired yet. */
export function missingPins(part: PartInstance): string[] {
  if (part.kind === "resistor" || part.kind === "capacitor" || part.kind === "diode") return [];
  if (part.kind === "dc-motor") {
    const { en, in: legacyEnable, in1, in2 } = part.pins;
    if (in1 || in2) return in1 && in2 ? [] : [in1 ? "in2" : "in1"];
    return en || legacyEnable ? [] : ["en"];
  }
  const input = BASIC_INPUTS[part.kind];
  if (input?.digital && input.analog.length === 1 && !part.pins.analog && !part.pins.out) return ["analog or out"];
  const def = partDef(part.kind);
  if (!def) return [];
  return def.pins.filter((p) => p.required && !part.pins[p.name]).map((p) => p.name);
}

/** Digital/analog pins used by more than one part signal (power and ground may be shared). */
export function pinConflicts(parts: PartInstance[]): Map<string, string[]> {
  const users = new Map<string, string[]>();
  const dedicatedBusPins = new Set<string>();
  for (const p of parts) {
    for (const [name, target] of Object.entries(p.pins)) {
      if (!target || target === "5V" || target === "3V3" || target === "GND") continue;
      const type = partDef(p.kind)?.pins.find((pin) => pin.name === name)?.type;
      if ((type === "sda" && target === "A4") || (type === "scl" && target === "A5")) {
        dedicatedBusPins.add(`${p.id}.${name}`);
      }
      users.set(target, [...(users.get(target) ?? []), `${p.id}.${name}`]);
    }
  }
  return new Map([...users].filter(([, u]) => u.length > 1 && !u.every((pin) => dedicatedBusPins.has(pin))));
}

export function nextPartId(parts: PartInstance[], prefix: string): string {
  let n = 1;
  while (parts.some((p) => p.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

const SIGNAL_COLORS = ["#e3b341", "#5fb3b3", "#c792ea", "#82aaff", "#f78c6c", "#9ccc65"];
export function defaultWireColor(type: PinType, index: number): string {
  if (type === "power") return "#e5534b";
  if (type === "ground" || type === "common") return "#7d8590";
  return SIGNAL_COLORS[index % SIGNAL_COLORS.length]!;
}
