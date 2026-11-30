// [Diubah oleh Codex - 2026-11-29] Kuadratur encoder, keypad matriks, dan fasa stepper ULN2003.
import type { PartInstance, PinId } from "@rakit/shared";
import { isPinId } from "./pins.js";
import type { SimPart, SimPartHost } from "./parts.js";

function requiredPin(instance: PartInstance, name: string): PinId {
  const pin = instance.pins[name];
  if (!isPinId(pin)) throw new Error(`${instance.id}.${name} requires an Uno pin`);
  return pin;
}

function integer(value: unknown, min: number, max: number, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export const KEYPAD_KEYS = ["1", "2", "3", "A", "4", "5", "6", "B", "7", "8", "9", "C", "*", "0", "#", "D"] as const;
export const KEYPAD_ROWS = ["r1", "r2", "r3", "r4"] as const;
export const KEYPAD_COLS = ["c1", "c2", "c3", "c4"] as const;
export const STEPPER_COILS = ["in1", "in2", "in3", "in4"] as const;
export const ENCODER_RANGE = 24;

const QUADRATURE = [3, 1, 0, 2];

export class RotaryEncoder implements SimPart {
  readonly id: string;
  readonly kind = "rotary-encoder";
  private readonly a: PinId;
  private readonly b: PinId;
  private readonly sw: PinId | undefined;
  private readonly initial: number;
  private readonly initiallyPressed: boolean;
  private host: SimPartHost | null = null;
  private cancelEdge: (() => void) | null = null;
  private edges = 0;
  private target = 0;
  private pressed = false;

  constructor(instance: PartInstance) {
    this.id = instance.id;
    this.a = requiredPin(instance, "a");
    this.b = requiredPin(instance, "b");
    this.sw = isPinId(instance.pins.sw) ? instance.pins.sw : undefined;
    this.initial = integer(instance.props.position, -ENCODER_RANGE, ENCODER_RANGE);
    this.initiallyPressed = instance.props.pressed === true;
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.cancelEdge?.();
    this.cancelEdge = null;
    this.host?.setPinInput(this.a, this.id, null);
    this.host?.setPinInput(this.b, this.id, null);
    if (this.sw) this.host?.setPinInput(this.sw, this.id, null);
    this.host = null;
  }

  reset(): void {
    this.cancelEdge?.();
    this.cancelEdge = null;
    this.target = this.initial;
    this.edges = this.initial * 4;
    this.pressed = this.initiallyPressed;
    this.drive(QUADRATURE[0]!);
    this.applyButton();
    this.emit();
  }

  onInput(key: string, value: number | boolean | string): void {
    if (key === "position" && typeof value === "number") {
      this.target = integer(value, -ENCODER_RANGE, ENCODER_RANGE, this.target);
      this.scheduleEdge();
      this.emit();
    } else if (key === "pressed" && typeof value !== "string") {
      this.pressed = Boolean(value);
      this.applyButton();
      this.emit();
    }
  }

  private drive(bits: number): void {
    this.host?.setPinInput(this.a, this.id, Boolean(bits & 2));
    this.host?.setPinInput(this.b, this.id, Boolean(bits & 1));
  }

  private applyButton(): void {
    if (this.sw) this.host?.setPinInput(this.sw, this.id, !this.pressed);
  }

  private emit(): void {
    this.host?.emitPartState(this.id, { position: this.target, detents: Math.trunc(this.edges / 4), pressed: this.pressed });
  }

  private scheduleEdge(): void {
    const host = this.host;
    if (!host || this.cancelEdge || this.edges === this.target * 4) return;
    this.cancelEdge = host.scheduleCycles(Math.round(host.clockFreqHz * 0.002), () => {
      this.cancelEdge = null;
      const direction = Math.sign(this.target * 4 - this.edges);
      if (!direction) return;
      this.edges += direction;
      this.drive(QUADRATURE[(this.edges % 4 + 4) % 4]!);
      if (this.edges % 4 === 0) this.emit();
      this.scheduleEdge();
    });
  }
}

export class KeypadMatrix implements SimPart {
  readonly id: string;
  readonly kind = "keypad-4x4";
  private readonly rows: PinId[];
  private readonly cols: PinId[];
  private readonly initial: number;
  private key = 0;
  private host: SimPartHost | null = null;
  private drivenRow: PinId | null = null;

  constructor(instance: PartInstance) {
    this.id = instance.id;
    this.rows = KEYPAD_ROWS.map((name) => requiredPin(instance, name));
    this.cols = KEYPAD_COLS.map((name) => requiredPin(instance, name));
    this.initial = integer(instance.props.key, 0, KEYPAD_KEYS.length);
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    const host = this.host;
    this.host = null;
    for (const pin of [...this.rows, ...this.cols]) host?.setPinInput(pin, this.id, null);
    this.drivenRow = null;
  }

  reset(): void {
    this.key = this.initial;
    for (const pin of [...this.rows, ...this.cols]) this.host?.setPinInput(pin, this.id, true);
    this.drivenRow = null;
    this.applyKey();
  }

  onPinChange(pin: PinId): void {
    if (this.key && pin === this.cols[(this.key - 1) % 4]) this.refreshRow();
  }

  onInput(key: string, value: number | boolean | string): void {
    if (key !== "key" || typeof value !== "number") return;
    const next = integer(value, 0, KEYPAD_KEYS.length, this.key);
    if (this.key === next) return;
    this.key = next;
    this.applyKey();
  }

  private applyKey(): void {
    this.refreshRow();
    this.host?.emitPartState(this.id, { key: this.key, symbol: KEYPAD_KEYS[this.key - 1] ?? "" });
  }

  private refreshRow(): void {
    const host = this.host;
    if (!host) return;
    const index = this.key - 1;
    const next = index >= 0 && host.getPinLevel(this.cols[index % 4]!) === 0 ? this.rows[index >> 2]! : null;
    if (next === this.drivenRow) return;
    const previous = this.drivenRow;
    this.drivenRow = next;
    if (previous) host.setPinInput(previous, this.id, true);
    if (next) host.setPinInput(next, this.id, false);
  }
}

const COIL_SEQUENCE = [1, 3, 2, 6, 4, 12, 8, 9];

export class Stepper28Byj48 implements SimPart {
  readonly id: string;
  readonly kind = "stepper-28byj48";
  private readonly coils: PinId[];
  private readonly stepsPerRevolution: number;
  private host: SimPartHost | null = null;
  private cancelSettle: (() => void) | null = null;
  private phase = -1;
  private position = 0;

  constructor(instance: PartInstance) {
    this.id = instance.id;
    this.coils = STEPPER_COILS.map((name) => requiredPin(instance, name));
    this.stepsPerRevolution = integer(instance.props.stepsPerRevolution, 8, 32768, 4096);
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.cancelSettle?.();
    this.cancelSettle = null;
    this.host = null;
  }

  reset(): void {
    this.cancelSettle?.();
    this.cancelSettle = null;
    this.phase = -1;
    this.position = 0;
    this.sample();
  }

  onPinChange(pin: PinId): void {
    const host = this.host;
    if (!host || !this.coils.includes(pin)) return;
    this.cancelSettle?.();
    this.cancelSettle = host.scheduleCycles(Math.round(host.clockFreqHz * 0.00004), () => {
      this.cancelSettle = null;
      this.sample();
    });
  }

  private sample(): void {
    const host = this.host;
    if (!host) return;
    const mask = this.coils.reduce((value, pin, i) => value | (host.getPinLevel(pin) << i), 0);
    const phase = COIL_SEQUENCE.indexOf(mask);
    if (this.phase !== -1 && phase !== -1) {
      const delta = (phase - this.phase + 8) % 8;
      if (delta <= 2) this.position += delta;
      if (delta >= 6) this.position += delta - 8;
    }
    this.phase = phase;
    host.emitPartState(this.id, {
      position: this.position,
      angle: this.position * 360 / this.stepsPerRevolution,
      energized: mask !== 0,
      coils: mask,
    });
  }
}
