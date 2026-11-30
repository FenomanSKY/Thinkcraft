// [Diubah oleh Codex - 2026-11-29] Menjalankan dua mode driver, memperbarui duty aktual, dan menghitung RPM serta sudut poros.
// [Diubah oleh Codex - 2026-11-29] Menghubungkan model PWM motor H-bridge dan MOSFET serta menerbitkan sudut dan RPM.

import type { PartInstance, PartKind, PinId } from "@rakit/shared";
import { isPinId } from "./pins.js";
import type { SimPart, SimPartHost } from "./parts.js";

export type DcMotorDirection = "forward" | "reverse" | "brake" | "stopped";

export interface DcMotorOptions {
  id: string;
  /** PWM / enable pin (single-pin MOSFET mode OR H-bridge EN pin). */
  enPin?: PinId;
  /** Optional H-bridge direction pin 1 (L293D/L298N IN1). */
  in1Pin?: PinId;
  /** Optional H-bridge direction pin 2 (L293D/L298N IN2). */
  in2Pin?: PinId;
  /** No-load speed at 100% duty in RPM (default 300). */
  maxRpm?: number;
  /** First-order mechanical time constant in ms (default 25; 0 = instant). */
  inertiaMs?: number;
}

function findPin(
  pins: Record<string, PinId | "5V" | "3V3" | "GND">,
  keys: readonly string[],
): PinId | undefined {
  for (const key of keys) {
    const v = pins[key];
    if (isPinId(v)) return v;
  }
  return undefined;
}

function finiteNum(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export class DcMotor implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "dc-motor";
  readonly enPin?: PinId;
  readonly in1Pin?: PinId;
  readonly in2Pin?: PinId;
  readonly maxRpm: number;
  readonly inertiaMs: number;

  private host: SimPartHost | null = null;

  private targetRpm = 0;
  private currentRpm = 0;
  private currentDuty = 0;
  private direction: DcMotorDirection = "stopped";
  private angleDeg = 0;
  private lastTickMs = 0;

  private lastEmitRpm = Number.NaN;
  private lastEmitAngle = Number.NaN;
  private lastEmitDir: DcMotorDirection | null = null;

  constructor(options: DcMotorOptions) {
    if (!options.enPin && !(options.in1Pin && options.in2Pin)) {
      throw new Error(
        `DcMotor part "${options.id}" requires either enPin/in (PWM/MOSFET mode) or both in1Pin & in2Pin (H-bridge mode)`,
      );
    }
    this.id = options.id;
    this.enPin = options.enPin;
    this.in1Pin = options.in1Pin;
    this.in2Pin = options.in2Pin;
    this.maxRpm = Math.max(10, Math.min(20_000, finiteNum(options.maxRpm, 300)));
    this.inertiaMs = Math.max(0, Math.min(2000, finiteNum(options.inertiaMs, 25)));
  }

  static fromInstance(instance: PartInstance): DcMotor {
    const enPin = findPin(instance.pins, ["en", "in", "ena", "enb", "pwm", "signal"]);
    const in1Pin = findPin(instance.pins, ["in1", "dir1", "a", "plus"]);
    const in2Pin = findPin(instance.pins, ["in2", "dir2", "b", "minus"]);
    if (!enPin && !(in1Pin && in2Pin)) {
      throw new Error(
        `DcMotor part "${instance.id}" requires pins.in (or en) or pins.in1 + pins.in2`,
      );
    }
    return new DcMotor({
      id: instance.id,
      enPin,
      in1Pin,
      in2Pin,
      maxRpm: finiteNum(instance.props.maxRpm, 300),
      inertiaMs: finiteNum(instance.props.inertiaMs, 25),
    });
  }

  getRpm(): number {
    return this.currentRpm;
  }

  getSpeed(): number {
    return this.maxRpm > 0 ? this.currentRpm / this.maxRpm : 0;
  }

  getDirection(): DcMotorDirection {
    return this.direction;
  }

  getAngleDeg(): number {
    return this.angleDeg;
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.host = null;
  }

  reset(): void {
    this.targetRpm = 0;
    this.currentRpm = 0;
    this.currentDuty = 0;
    this.direction = "stopped";
    this.angleDeg = 0;
    this.lastTickMs = this.host ? this.host.getSimTimeMs() : 0;
    this.lastEmitRpm = Number.NaN;
    this.lastEmitAngle = Number.NaN;
    this.lastEmitDir = null;
    this.recomputeTarget();
    this.emitState(true);
  }

  onTick(_cycles: number, simTimeMs: number): void {
    const dtMs = Math.max(0, simTimeMs - this.lastTickMs);
    this.lastTickMs = simTimeMs;

    this.recomputeTarget();
    if (dtMs > 0) {
      let revolutionsPerMinuteMs = this.targetRpm * dtMs;
      if (this.inertiaMs <= 0) {
        this.currentRpm = this.targetRpm;
      } else {
        // Active braking slows down ~2x faster than coasting
        const tau = this.direction === "brake" ? this.inertiaMs * 0.5 : this.inertiaMs;
        const alpha = 1 - Math.exp(-dtMs / tau);
        const difference = this.currentRpm - this.targetRpm;
        this.currentRpm -= difference * alpha;
        revolutionsPerMinuteMs += difference * tau * alpha;
        if (Math.abs(this.currentRpm - this.targetRpm) < 0.05) {
          this.currentRpm = this.targetRpm;
        }
      }

      // 1 RPM = 360 deg / 60 s = 6 deg/s
      this.angleDeg += revolutionsPerMinuteMs * 0.006;
    }

    this.emitState(false);
  }

  private readPinEffectiveDuty(pin: PinId): number {
    return this.host?.getPinPwmDuty(pin) ?? 0;
  }

  private readPinHigh(pin: PinId): boolean {
    return this.readPinEffectiveDuty(pin) > 0.5;
  }

  private recomputeTarget(): void {
    const hasHBridge = Boolean(this.in1Pin && this.in2Pin);

    if (hasHBridge && this.in1Pin && this.in2Pin) {
      if (this.enPin) {
        // L293D / L298N 3-pin mode: IN1 + IN2 set direction, EN sets PWM speed
        const enDuty = clamp01(this.readPinEffectiveDuty(this.enPin));
        const h1 = this.readPinHigh(this.in1Pin);
        const h2 = this.readPinHigh(this.in2Pin);
        this.currentDuty = enDuty;

        if (enDuty <= 0.005) {
          this.direction = "stopped";
          this.targetRpm = 0;
        } else if (h1 && !h2) {
          this.direction = "forward";
          this.targetRpm = enDuty * this.maxRpm;
        } else if (!h1 && h2) {
          this.direction = "reverse";
          this.targetRpm = -enDuty * this.maxRpm;
        } else {
          this.direction = "brake";
          this.targetRpm = 0;
        }
      } else {
        // 2-pin H-bridge PWM mode (no EN pin): difference of IN1 and IN2 PWM duties
        const d1 = clamp01(this.readPinEffectiveDuty(this.in1Pin));
        const d2 = clamp01(this.readPinEffectiveDuty(this.in2Pin));
        const net = d1 - d2;
        this.currentDuty = Math.abs(net);
        if (d1 > 0.95 && d2 > 0.95) {
          this.direction = "brake";
          this.targetRpm = 0;
        } else if (net > 0.01) {
          this.direction = "forward";
          this.targetRpm = net * this.maxRpm;
        } else if (net < -0.01) {
          this.direction = "reverse";
          this.targetRpm = net * this.maxRpm;
        } else {
          this.direction = "stopped";
          this.targetRpm = 0;
        }
      }
    } else if (this.enPin) {
      // Simple single-pin transistor / MOSFET PWM mode
      const duty = clamp01(this.readPinEffectiveDuty(this.enPin));
      this.currentDuty = duty;
      if (duty > 0.005) {
        this.direction = "forward";
        this.targetRpm = duty * this.maxRpm;
      } else {
        this.direction = "stopped";
        this.targetRpm = 0;
      }
    }
  }

  private emitState(force: boolean): void {
    if (!this.host) return;
    const rpm = Math.round(this.currentRpm * 10) / 10;
    const speed = Math.round((this.currentRpm / this.maxRpm) * 1000) / 1000;
    const duty = Math.round(this.currentDuty * 1000) / 1000;
    const angle = Math.round(this.angleDeg * 10) / 10;

    const changed =
      force ||
      this.lastEmitDir !== this.direction ||
      !Number.isFinite(this.lastEmitRpm) ||
      Math.abs(rpm - this.lastEmitRpm) >= 0.5 ||
      !Number.isFinite(this.lastEmitAngle) ||
      Math.abs(angle - this.lastEmitAngle) >= 2.0;

    if (!changed) return;

    this.lastEmitRpm = rpm;
    this.lastEmitAngle = angle;
    this.lastEmitDir = this.direction;

    this.host.emitPartState(this.id, {
      rpm,
      speed,
      duty,
      direction: this.direction,
      angle,
      running: Math.abs(rpm) >= 0.5,
      maxRpm: this.maxRpm,
    });
  }
}

function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}
