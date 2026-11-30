// [Diubah oleh Codex - 2026-11-29] Model input analog/digital dan output GPIO Fase 2.
import type { PartInstance, PartKind, PinId } from "@rakit/shared";
import { getPinInfo, isPinId } from "./pins.js";
import type { SimPart, SimPartHost } from "./parts.js";

type Scalar = number | boolean;
type State = Record<string, Scalar | string>;
export type PartInputControl =
  | { key: string; label: string; initial: boolean }
  | { key: string; label: string; unit: string; initial: number; min: number; max: number; step: number };

interface InputSpec {
  label: string;
  prefix: string;
  controls: PartInputControl[];
  analog: { name: string; key: string; voltage: (value: number) => number }[];
  digital?: { name: string; key: string; activeLow: boolean; threshold: number };
}

function logic(label: string, prefix: string, key: string, title: string, activeLow: boolean): InputSpec {
  return { label, prefix, controls: [{ key, label: title, initial: false }], analog: [],
    digital: { name: "out", key, activeLow, threshold: 0.5 } };
}

function analog(label: string, prefix: string, key: string, title: string, unit: string,
  initial: number, min: number, max: number, step: number, signal: number | ((value: number) => number)): InputSpec {
  return {
    label, prefix, controls: [{ key, label: title, unit, initial, min, max, step }],
    analog: [{ name: "analog", key, voltage: typeof signal === "number" ? (value) => 5 * value / max : signal }],
    digital: typeof signal === "number" ? { name: "out", key, activeLow: true, threshold: signal } : undefined,
  };
}

function ldrVoltage(lux: number): number {
  const ratio = (lux / 100) ** 0.7;
  return 5 * ratio / (1 + ratio);
}

export const BASIC_INPUTS: Partial<Record<PartKind, InputSpec>> = {
  "slide-switch": logic("Slide switch", "slide", "closed", "Closed", true),
  "tilt-switch": logic("Tilt switch", "tilt", "tilted", "Tilted", true),
  "ldr": analog("Photoresistor (LDR)", "ldr", "lux", "Illuminance", "lx", 100, 0, 2000, 1, ldrVoltage),
  "tmp36": analog("TMP36", "tmp", "temperatureC", "Temperature", "°C", 25, -40, 125, 0.5, (c) => 0.5 + c * 0.01),
  "lm35": analog("LM35", "lm", "temperatureC", "Temperature", "°C", 25, 0, 150, 0.5, (c) => c * 0.01),
  "pir": logic("PIR motion (HC-SR501)", "pir", "motion", "Motion", false),
  "ir-obstacle": logic("IR obstacle", "obstacle", "detected", "Obstacle detected", true),
  "ir-line": logic("IR line tracker", "line", "detected", "Dark line detected", true),
  "sound-sensor": analog("Sound sensor", "sound", "level", "Relative sound level", "%", 0, 0, 100, 1, 50),
  "mq-2": analog("MQ-2 gas sensor", "gas", "gasPpm", "Simulated gas level", "ppm", 300, 0, 10000, 10, 1500),
  "soil-moisture": analog("Soil moisture", "soil", "moisture", "Moisture", "%", 30, 0, 100, 1, 50),
  "rain-sensor": analog("Rain / water sensor", "rain", "wetness", "Wetness", "%", 0, 0, 100, 1, 50),
  "flame-sensor": analog("Flame sensor", "flame", "intensity", "Relative IR intensity", "%", 0, 0, 100, 1, 50),
  "hall-switch": logic("Hall switch", "hall", "magnet", "Magnet present", true),
  "reed-switch": logic("Reed switch", "reed", "magnet", "Magnet present", true),
  joystick: {
    label: "Joystick", prefix: "joy",
    controls: [
      { key: "x", label: "X axis", unit: "%", initial: 0, min: -100, max: 100, step: 1 },
      { key: "y", label: "Y axis", unit: "%", initial: 0, min: -100, max: 100, step: 1 },
      { key: "pressed", label: "Button pressed", initial: false },
    ],
    analog: ["x", "y"].map((key) => ({ name: key, key, voltage: (value) => (value + 100) * 0.025 })),
    digital: { name: "sw", key: "pressed", activeLow: true, threshold: 0.5 },
  },
};

function controlValue(control: PartInputControl, raw: unknown): Scalar {
  if (!("min" in control)) return typeof raw === "boolean" ? raw : typeof raw === "number" ? raw > 0 : control.initial;
  const value = typeof raw === "number" && Number.isFinite(raw) ? raw : control.initial;
  return Math.min(control.max, Math.max(control.min, value));
}

function getSignal(instance: PartInstance, name: string): PinId | undefined {
  const pin = instance.pins[name];
  return isPinId(pin) ? pin : undefined;
}

class BasicInput implements SimPart {
  readonly id: string;
  readonly kind: PartKind;
  private host: SimPartHost | null = null;
  private readonly initial: Record<string, Scalar>;
  private values: Record<string, Scalar> = {};
  private readonly channels: (InputSpec["analog"][number] & { pin: PinId })[];
  private readonly digitalPin: PinId | undefined;
  private readonly activeLow: boolean;
  private readonly threshold: number;

  constructor(instance: PartInstance, private readonly spec: InputSpec) {
    this.id = instance.id;
    this.kind = instance.kind;
    this.initial = Object.fromEntries(spec.controls.map((control) => [control.key, controlValue(control, instance.props[control.key])]));
    this.channels = spec.analog.flatMap((channel) => {
      const pin = getSignal(instance, channel.name);
      if (!pin) return [];
      if (getPinInfo(pin).adcChannel === undefined) throw new Error(`${instance.id}.${channel.name} requires an ADC pin`);
      return [{ ...channel, pin }];
    });
    this.digitalPin = spec.digital && getSignal(instance, spec.digital.name);
    if (!this.digitalPin && !this.channels.length) throw new Error(`${instance.id} requires a signal pin`);
    this.activeLow = typeof instance.props.activeLow === "boolean" ? instance.props.activeLow : Boolean(spec.digital?.activeLow);
    const threshold = instance.props.threshold;
    this.threshold = typeof threshold === "number" && Number.isFinite(threshold) ? threshold : spec.digital?.threshold ?? 0.5;
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    for (const { pin } of this.channels) this.host?.setAdcVoltage(pin, 0);
    if (this.digitalPin) this.host?.setPinInput(this.digitalPin, this.id, null);
    this.host = null;
  }

  reset(): void {
    this.values = { ...this.initial };
    this.apply();
  }

  onInput(key: string, raw: Scalar | string): void {
    const control = this.spec.controls.find((item) => item.key === key);
    if (!control || typeof raw === "string") return;
    const next = controlValue(control, raw);
    if (next === this.values[key]) return;
    this.values[key] = next;
    this.apply();
  }

  private apply(): void {
    const host = this.host;
    if (!host) return;
    const state: State = { ...this.values };
    for (const channel of this.channels) {
      const voltage = channel.voltage(Number(this.values[channel.key]));
      host.setAdcVoltage(channel.pin, voltage);
      state[this.spec.analog.length === 1 ? "voltage" : `${channel.name}Voltage`] = voltage;
    }
    if (this.digitalPin && this.spec.digital) {
      const active = Number(this.values[this.spec.digital.key]) >= this.threshold;
      const high = active !== this.activeLow;
      host.setPinInput(this.digitalPin, this.id, high);
      state.digital = high;
      state.active = active;
    }
    host.emitPartState(this.id, state);
  }
}

export const RGB_CHANNELS = ["r", "g", "b"] as const;
export const SEGMENTS = ["a", "b", "c", "d", "e", "f", "g", "dp"] as const;
const OUTPUT_PINS = {
  buzzer: ["signal"],
  "rgb-led": RGB_CHANNELS,
  relay: ["in"],
  "seven-segment": SEGMENTS,
} as const;
type OutputKind = keyof typeof OUTPUT_PINS;

class BasicOutput implements SimPart {
  readonly id: string;
  private host: SimPartHost | null = null;
  private readonly pins = new Map<string, PinId>();
  private readonly activeLow: boolean;
  private lastRise: number | null = null;
  private lastEdge = 0;
  private period = 0;
  private lastState: State = {};

  constructor(instance: PartInstance, readonly kind: OutputKind) {
    this.id = instance.id;
    for (const name of OUTPUT_PINS[kind]) {
      const pin = getSignal(instance, name);
      if (pin) this.pins.set(name, pin);
    }
    if (!this.pins.size) throw new Error(`${instance.id} requires a signal pin`);
    const common = instance.pins.common;
    this.activeLow = kind === "relay"
      ? instance.props.activeLow !== false
      : common ? common === "5V" || common === "3V3" : instance.props.commonAnode === true;
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.host = null;
  }

  reset(): void {
    this.lastRise = null;
    this.lastEdge = 0;
    this.period = 0;
    this.lastState = {};
    this.onTick(this.host?.getCycles() ?? 0);
  }

  onPinChange(pin: PinId, level: 0 | 1, cycles: number): void {
    if (this.kind !== "buzzer" || pin !== this.pins.get("signal")) return;
    this.lastEdge = cycles;
    if (level === 1) {
      if (this.lastRise !== null) this.period = cycles - this.lastRise;
      this.lastRise = cycles;
    }
  }

  onTick(cycles: number): void {
    const host = this.host;
    if (!host) return;
    const duty = (name: string, pwm = false) => {
      const pin = this.pins.get(name);
      if (!pin) return 0;
      const value = pwm ? host.getPinPwmDuty(pin) : host.getPinLevel(pin);
      return this.activeLow ? 1 - value : value;
    };
    let state: State;
    switch (this.kind) {
      case "buzzer": {
        if (this.period > 0 && cycles - this.lastEdge > 2 * this.period) {
          this.lastRise = null;
          this.period = 0;
        }
        const frequencyHz = this.period > 0 ? Math.round(host.clockFreqHz / this.period) : 0;
        state = { frequencyHz, on: frequencyHz > 0 };
        break;
      }
      case "rgb-led": {
        const r = Math.round(255 * duty("r", true));
        const g = Math.round(255 * duty("g", true));
        const b = Math.round(255 * duty("b", true));
        state = { r, g, b, brightness: Math.max(r, g, b) / 255,
          hex: "#" + [r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("") };
        break;
      }
      case "relay":
        state = { energized: duty("in") === 1 };
        break;
      case "seven-segment":
        state = { segments: SEGMENTS.reduce((mask, name, index) => mask | (duty(name) << index), 0) };
        break;
    }
    if (Object.keys(state).some((key) => state[key] !== this.lastState[key])) {
      this.lastState = state;
      host.emitPartState(this.id, state);
    }
  }
}

export function createBasicPart(instance: PartInstance): SimPart | null {
  const input = BASIC_INPUTS[instance.kind];
  if (input) return new BasicInput(instance, input);
  switch (instance.kind) {
    case "buzzer":
    case "rgb-led":
    case "relay":
    case "seven-segment":
      return new BasicOutput(instance, instance.kind);
    default:
      return null;
  }
}
