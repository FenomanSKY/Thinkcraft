// [Diubah oleh Codex - 2026-11-29] Mendaftarkan DC motor dan LCD I2C serta menyediakan host I2C untuk part.

import type { PartInstance, PartKind, PinId } from "@rakit/shared";
// [Diubah oleh Codex - 2026-11-29] Hubungkan model GPIO Fase 2 ke factory part.
import { createBasicPart } from "./basic-parts.js";
import { KeypadMatrix, RotaryEncoder, Stepper28Byj48 } from "./gpio-protocols.js";
import { Ds18b20 } from "./ds18b20.js";
import { DhtSensor } from "./dht.js";
import { Bmp280, Ds3231, Mpu6050 } from "./i2c-register-parts.js";
import { Tm1637, Ws2812Strip } from "./serial-displays.js";
import { Ssd1306 } from "./ssd1306.js";
import { DcMotor } from "./dc-motor.js";
import { LcdI2c } from "./lcd-i2c.js";
import type { I2CDevice } from "./i2c-bus.js";
import { getPinInfo, isPinId } from "./pins.js";
import { Fsr, HcSr04, Hx711LoadCell, SolenoidMosfet, Tcs3200 } from "./sensors-actuators.js";

/**
 * Host services exposed by ArduinoUnoSim to attached SimPart instances.
 */
export interface SimPartHost {
  readonly clockFreqHz: number;
  getCycles(): number;
  getSimTimeMs(): number;
  getPinLevel(pin: PinId): 0 | 1;
  getPinPwmDuty(pin: PinId): number;
  /**
   * Drive an external logic level on a digital/analog pin.
   * Pass `null` to release (high-Z / floating).
   */
  setPinInput(pin: PinId, sourceId: string, level: boolean | null): void;
  /** Set analog voltage (0..5 V) on an analog pin (A0..A5). */
  setAdcVoltage(pin: PinId, voltage: number): void;
  /** Emit a `partState` SimEvent for this part. */
  emitPartState(partId: string, state: Record<string, number | boolean | string>): void;
  /**
   * Schedule a cycle-accurate callback to fire after `delayCycles` CPU cycles (>= 1).
   * Returns an idempotent cancel function. All pending timers are cleared on MCU reset.
   */
  scheduleCycles(delayCycles: number, callback: () => void): () => void;
  registerI2CDevice(device: I2CDevice): void;
  unregisterI2CDevice(device: I2CDevice): void;
}

/**
 * Simulation part interface implemented by all virtual electronic components.
 */
export interface SimPart {
  readonly id: string;
  readonly kind: PartKind;
  attach(host: SimPartHost): void;
  detach(): void;
  reset(): void;
  onPinChange?(pin: PinId, level: 0 | 1, cycles: number): void;
  onPwmChange?(pin: PinId, duty: number, cycles: number): void;
  onInput?(key: string, value: number | boolean | string): void;
  onTick?(cycles: number, simTimeMs: number): void;
}

function firstPin(
  pins: Record<string, PinId | "5V" | "3V3" | "GND">,
  keys: readonly string[],
): PinId | null {
  for (const key of keys) {
    const val = pins[key];
    if (isPinId(val)) {
      return val;
    }
  }
  for (const val of Object.values(pins)) {
    if (isPinId(val)) {
      return val;
    }
  }
  return null;
}

// ---------- LED ----------

export interface LedOptions {
  id: string;
  pin: PinId;
  /** True if anode is wired to 5V and cathode to the MCU pin (LOW turns LED on). */
  activeLow?: boolean;
  color?: string;
}

export class Led implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "led";
  readonly pin: PinId;
  readonly activeLow: boolean;
  readonly color: string;

  private host: SimPartHost | null = null;
  private brightness = 0;
  private lastEmittedBrightness = -1;
  private pwmActive = false;

  constructor(options: LedOptions) {
    this.id = options.id;
    this.pin = options.pin;
    this.activeLow = options.activeLow ?? false;
    this.color = options.color ?? "red";
  }

  static fromInstance(instance: PartInstance): Led {
    const anode = instance.pins.anode;
    const cathode = instance.pins.cathode;
    let pin: PinId | null = null;
    let activeLow = Boolean(instance.props.activeLow ?? false);

    if (isPinId(anode)) {
      pin = anode;
    } else if (isPinId(cathode)) {
      pin = cathode;
      if (anode === "5V" || anode === "3V3") {
        activeLow = true;
      }
    } else {
      pin = firstPin(instance.pins, ["pin", "signal", "in"]);
    }

    if (!pin) {
      throw new Error(`Led part "${instance.id}" requires a valid MCU pin (e.g. pins.anode)`);
    }

    return new Led({
      id: instance.id,
      pin,
      activeLow,
      color: typeof instance.props.color === "string" ? instance.props.color : "red",
    });
  }

  getBrightness(): number {
    return this.brightness;
  }

  isOn(): boolean {
    return this.brightness > 0.01;
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.pwmActive = false;
    this.syncFromLevel(host.getPinLevel(this.pin), true);
  }

  detach(): void {
    this.host = null;
  }

  reset(): void {
    this.pwmActive = false;
    this.lastEmittedBrightness = -1;
    const level = this.host ? this.host.getPinLevel(this.pin) : 0;
    this.syncFromLevel(level, true);
  }

  onPinChange(pin: PinId, level: 0 | 1): void {
    if (pin !== this.pin) return;
    if (this.pwmActive && getPinInfo(this.pin).pwmCapable) {
      // Brightness is driven smoothly by PWM duty updates when PWM is oscillating.
      return;
    }
    this.syncFromLevel(level, false);
  }

  onPwmChange(pin: PinId, duty: number): void {
    if (pin !== this.pin) return;
    this.pwmActive = duty > 0 && duty < 1;
    const raw = this.activeLow ? 1 - duty : duty;
    this.setBrightness(raw, false);
  }

  private syncFromLevel(level: 0 | 1, forceEmit: boolean): void {
    const raw = this.activeLow ? 1 - level : level;
    this.setBrightness(raw, forceEmit);
  }

  private setBrightness(value: number, forceEmit: boolean): void {
    const clamped = Math.round(Math.max(0, Math.min(1, value)) * 1000) / 1000;
    this.brightness = clamped;
    if (!this.host) return;

    const changed =
      forceEmit ||
      this.lastEmittedBrightness < 0 ||
      Math.abs(clamped - this.lastEmittedBrightness) >= 0.005 ||
      (clamped > 0.01) !== (this.lastEmittedBrightness > 0.01);

    if (changed) {
      this.lastEmittedBrightness = clamped;
      this.host.emitPartState(this.id, {
        on: clamped > 0.01,
        brightness: clamped,
      });
    }
  }
}

// ---------- PushButton ----------

export type ButtonPullMode = "pullup" | "pulldown";

export interface PushButtonOptions {
  id: string;
  pin: PinId;
  /** "pullup" (pressed -> LOW, released -> HIGH) or "pulldown" (pressed -> HIGH, released -> LOW). */
  pull?: ButtonPullMode;
  initialPressed?: boolean;
}

export class PushButton implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "push-button";
  readonly pin: PinId;
  readonly pull: ButtonPullMode;

  private host: SimPartHost | null = null;
  private pressed: boolean;
  private readonly initialPressed: boolean;

  constructor(options: PushButtonOptions) {
    this.id = options.id;
    this.pin = options.pin;
    this.pull = options.pull ?? "pullup";
    this.initialPressed = options.initialPressed ?? false;
    this.pressed = this.initialPressed;
  }

  static fromInstance(instance: PartInstance): PushButton {
    const pin = firstPin(instance.pins, ["pin", "signal", "out", "a", "pin1", "pin2"]);
    if (!pin) {
      throw new Error(`PushButton part "${instance.id}" requires a valid MCU pin`);
    }

    let pull: ButtonPullMode = "pullup";
    if (instance.props.pull === "pulldown" || instance.props.pullDown === true || instance.props.pullUp === false) {
      pull = "pulldown";
    } else if (
      Object.values(instance.pins).includes("5V") &&
      !Object.values(instance.pins).includes("GND")
    ) {
      pull = "pulldown";
    }

    return new PushButton({
      id: instance.id,
      pin,
      pull,
      initialPressed: Boolean(instance.props.pressed ?? false),
    });
  }

  isPressed(): boolean {
    return this.pressed;
  }

  setPressed(pressed: boolean): void {
    const next = Boolean(pressed);
    if (this.pressed === next) return;
    this.pressed = next;
    this.applyPinDrive();
    this.host?.emitPartState(this.id, { pressed: this.pressed });
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.applyPinDrive();
    this.host.emitPartState(this.id, { pressed: this.pressed });
  }

  detach(): void {
    this.host?.setPinInput(this.pin, this.id, null);
    this.host = null;
  }

  reset(): void {
    this.pressed = this.initialPressed;
    this.applyPinDrive();
    this.host?.emitPartState(this.id, { pressed: this.pressed });
  }

  onInput(key: string, value: number | boolean): void {
    if (key === "pressed" || key === "state" || key === "down" || key === "value") {
      this.setPressed(typeof value === "boolean" ? value : value > 0);
    }
  }

  private applyPinDrive(): void {
    if (!this.host) return;
    if (this.pull === "pullup") {
      // Active-low: pressed pulls to GND (false), released rests HIGH (true via pull-up)
      this.host.setPinInput(this.pin, this.id, !this.pressed);
    } else {
      // Active-high: pressed pulls to 5V (true), released rests LOW (false via pull-down)
      this.host.setPinInput(this.pin, this.id, this.pressed);
    }
  }
}

// ---------- Potentiometer ----------

export interface PotentiometerOptions {
  id: string;
  pin: PinId;
  /** Normalized wiper position in [0, 1]. */
  initialPosition?: number;
  /** Reference supply voltage in volts (default 5.0). */
  vref?: number;
}

export class Potentiometer implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "potentiometer";
  readonly pin: PinId;
  readonly vref: number;

  private host: SimPartHost | null = null;
  private position: number;
  private readonly initialPosition: number;

  constructor(options: PotentiometerOptions) {
    const info = getPinInfo(options.pin);
    if (info.adcChannel === undefined) {
      throw new Error(`Potentiometer part "${options.id}" must be wired to an analog pin (A0..A5), got "${options.pin}"`);
    }
    this.id = options.id;
    this.pin = options.pin;
    this.vref = options.vref ?? 5.0;
    this.initialPosition = clamp(options.initialPosition ?? 0.5, 0, 1);
    this.position = this.initialPosition;
  }

  static fromInstance(instance: PartInstance): Potentiometer {
    const pin = firstPin(instance.pins, ["wiper", "signal", "out", "pin"]);
    if (!pin) {
      throw new Error(`Potentiometer part "${instance.id}" requires an analog MCU pin (e.g. pins.wiper = "A0")`);
    }
    const rawPos =
      typeof instance.props.position === "number"
        ? instance.props.position
        : typeof instance.props.value === "number"
          ? instance.props.value
          : 0.5;
    const vref = typeof instance.props.vref === "number" ? instance.props.vref : 5.0;

    return new Potentiometer({
      id: instance.id,
      pin,
      initialPosition: rawPos,
      vref,
    });
  }

  getPosition(): number {
    return this.position;
  }

  getVoltage(): number {
    return Math.round(this.position * this.vref * 1000) / 1000;
  }

  setPosition(position: number): void {
    const next = clamp(position, 0, 1);
    if (Math.abs(next - this.position) < 1e-6) return;
    this.position = next;
    this.applyVoltage();
    this.emitState();
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.applyVoltage();
    this.emitState();
  }

  detach(): void {
    this.host?.setAdcVoltage(this.pin, 0);
    this.host = null;
  }

  reset(): void {
    this.position = this.initialPosition;
    this.applyVoltage();
    this.emitState();
  }

  onInput(key: string, value: number | boolean): void {
    if (typeof value !== "number") return;
    if (key === "position" || key === "value") {
      this.setPosition(value);
    } else if (key === "voltage") {
      this.setPosition(this.vref > 0 ? value / this.vref : 0);
    }
  }

  private applyVoltage(): void {
    this.host?.setAdcVoltage(this.pin, this.position * this.vref);
  }

  private emitState(): void {
    this.host?.emitPartState(this.id, {
      position: Math.round(this.position * 10000) / 10000,
      voltage: this.getVoltage(),
    });
  }
}

// ---------- Servo ----------

export interface ServoOptions {
  id: string;
  pin: PinId;
  /** Pulse width (microseconds) corresponding to 0 degrees. Arduino Servo.h default: 544. */
  minPulseUs?: number;
  /** Pulse width (microseconds) corresponding to 180 degrees. Arduino Servo.h default: 2400. */
  maxPulseUs?: number;
  initialAngle?: number;
}

export class Servo implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "servo";
  readonly pin: PinId;
  readonly minPulseUs: number;
  readonly maxPulseUs: number;

  private host: SimPartHost | null = null;
  private angle: number;
  private readonly initialAngle: number;
  private risingCycle: number | null = null;
  private lastPulseUs = 0;
  private lastEmittedAngle = -1;

  constructor(options: ServoOptions) {
    this.id = options.id;
    this.pin = options.pin;
    this.minPulseUs = options.minPulseUs ?? 544;
    this.maxPulseUs = options.maxPulseUs ?? 2400;
    this.initialAngle = clamp(options.initialAngle ?? 90, 0, 180);
    this.angle = this.initialAngle;
  }

  static fromInstance(instance: PartInstance): Servo {
    const pin = firstPin(instance.pins, ["signal", "pwm", "pin", "in"]);
    if (!pin) {
      throw new Error(`Servo part "${instance.id}" requires a signal MCU pin (e.g. pins.signal = "D9")`);
    }
    return new Servo({
      id: instance.id,
      pin,
      minPulseUs: typeof instance.props.minPulseUs === "number" ? instance.props.minPulseUs : 544,
      maxPulseUs: typeof instance.props.maxPulseUs === "number" ? instance.props.maxPulseUs : 2400,
      initialAngle: typeof instance.props.initialAngle === "number" ? instance.props.initialAngle : 90,
    });
  }

  getAngle(): number {
    return this.angle;
  }

  getLastPulseUs(): number {
    return this.lastPulseUs;
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.risingCycle = null;
    this.lastEmittedAngle = -1;
  }

  detach(): void {
    this.host = null;
    this.risingCycle = null;
  }

  reset(): void {
    this.angle = this.initialAngle;
    this.risingCycle = null;
    this.lastPulseUs = 0;
    this.lastEmittedAngle = -1;
  }

  onPinChange(pin: PinId, level: 0 | 1, cycles: number): void {
    if (pin !== this.pin || !this.host) return;

    if (level === 1) {
      this.risingCycle = cycles;
      return;
    }

    // Falling edge: measure HIGH pulse width in microseconds
    if (this.risingCycle === null) {
      return;
    }

    const pulseCycles = cycles - this.risingCycle;
    this.risingCycle = null;
    if (pulseCycles <= 0) {
      return;
    }

    const pulseUs = (pulseCycles / this.host.clockFreqHz) * 1_000_000;
    // Accept pulses within plausible servo pulse range (300..3000 us) to reject glitches/static signals
    if (pulseUs < 300 || pulseUs > 3000) {
      return;
    }

    const clampedUs = clamp(pulseUs, this.minPulseUs, this.maxPulseUs);
    const span = this.maxPulseUs - this.minPulseUs;
    const rawAngle = span > 0 ? ((clampedUs - this.minPulseUs) / span) * 180 : 0;
    const roundedAngle = Math.round(rawAngle * 10) / 10;

    this.lastPulseUs = Math.round(pulseUs);
    this.angle = roundedAngle;

    if (this.lastEmittedAngle < 0 || Math.abs(roundedAngle - this.lastEmittedAngle) >= 0.1) {
      this.lastEmittedAngle = roundedAngle;
      this.host.emitPartState(this.id, {
        angle: roundedAngle,
        pulseUs: this.lastPulseUs,
      });
    }
  }
}

/**
 * Create a SimPart from a serialized PartInstance from `@rakit/shared`.
 * Returns `null` for non-part board entries (e.g. "arduino-uno") or unsupported kinds.
 */
export function createPartFromInstance(instance: PartInstance): SimPart | null {
  switch (instance.kind) {
    case "led":
      return Led.fromInstance(instance);
    case "push-button":
      return PushButton.fromInstance(instance);
    case "potentiometer":
      return Potentiometer.fromInstance(instance);
    case "servo":
      return Servo.fromInstance(instance);
    case "hx711-load-cell":
      return Hx711LoadCell.fromInstance(instance);
    case "tcs3200":
      return Tcs3200.fromInstance(instance);
    case "fsr":
      return Fsr.fromInstance(instance);
    case "hc-sr04":
      return HcSr04.fromInstance(instance);
    case "solenoid-mosfet":
      return SolenoidMosfet.fromInstance(instance);
    case "dc-motor":
      return DcMotor.fromInstance(instance);
    case "lcd-i2c":
      return LcdI2c.fromInstance(instance);
    case "dht11":
    case "dht22":
      return new DhtSensor(instance, instance.kind);
    case "rotary-encoder":
      return new RotaryEncoder(instance);
    case "keypad-4x4":
      return new KeypadMatrix(instance);
    case "stepper-28byj48":
      return new Stepper28Byj48(instance);
    case "ds18b20":
      return new Ds18b20(instance);
    case "ssd1306":
      return new Ssd1306(instance);
    case "ds3231":
      return new Ds3231(instance);
    case "bmp280":
      return new Bmp280(instance);
    case "mpu6050":
      return new Mpu6050(instance);
    case "tm1637":
      return new Tm1637(instance);
    case "ws2812":
      return new Ws2812Strip(instance);
    case "arduino-uno":
      return null;
    default:
      return createBasicPart(instance);
  }
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
