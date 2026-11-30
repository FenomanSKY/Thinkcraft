// [Diubah oleh Gemini - 2026-11-29] Implementasi part sensor & aktuator Fase 2a (Hx711LoadCell, Tcs3200, Fsr, HcSr04, SolenoidMosfet)

import type { PartInstance, PartKind, PinId } from "@rakit/shared";
import { getPinInfo, isPinId } from "./pins.js";
import type { SimPart, SimPartHost } from "./parts.js";

type PinBinding = PinId | "5V" | "3V3" | "GND";

function findNamedPin(
  pins: Record<string, PinBinding>,
  keys: readonly string[],
): PinId | null {
  for (const key of keys) {
    const val = pins[key];
    if (isPinId(val)) {
      return val;
    }
  }
  return null;
}

function findNamedBinding(
  pins: Record<string, PinBinding>,
  keys: readonly string[],
): PinBinding | null {
  for (const key of keys) {
    const val = pins[key];
    if (val === "5V" || val === "3V3" || val === "GND" || isPinId(val)) {
      return val;
    }
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * Deterministic PRNG (Mulberry32) with Box-Muller standard normal sampler
 * so optional sensor noise is 100% reproducible across test runs.
 */
class SeededNoise {
  private state: number;
  private spare: number | null = null;

  constructor(seed: number) {
    this.state = seed >>> 0 || 0x12345678;
  }

  reset(seed: number): void {
    this.state = seed >>> 0 || 0x12345678;
    this.spare = null;
  }

  nextUniform(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  nextGaussian(): number {
    if (this.spare !== null) {
      const val = this.spare;
      this.spare = null;
      return val;
    }
    let u = 0;
    let v = 0;
    while (u <= 1e-12) u = this.nextUniform();
    while (v <= 1e-12) v = this.nextUniform();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    const z0 = mag * Math.cos(2.0 * Math.PI * v);
    const z1 = mag * Math.sin(2.0 * Math.PI * v);
    this.spare = z1;
    return z0;
  }
}

// ---------- Hx711LoadCell ----------

export type Hx711Gain = 128 | 64 | 32;
export type Hx711SampleRateHz = 10 | 80;

export interface Hx711LoadCellOptions {
  id: string;
  doutPin: PinId;
  sckPin: PinId;
  /** Optional RATE pin: LOW = 10 Hz, HIGH = 80 Hz. */
  ratePin?: PinId;
  /** Initial load mass in grams (default 0). */
  initialMassGrams?: number;
  /** Counts per gram at channel A gain 128 (default 420). */
  scaleCountsPerGram?: number;
  /** Raw 24-bit ADC count offset at 0 g (default 0). */
  offsetCounts?: number;
  /** Output data rate: 10 Hz or 80 Hz (default 10). */
  sampleRateHz?: Hx711SampleRateHz;
  /** Optional Gaussian noise standard deviation in grams (default 0 = noise-free). */
  noiseGrams?: number;
  /** Optional Gaussian noise standard deviation in raw counts (added if noiseGrams omitted). */
  noiseCounts?: number;
  /** Deterministic PRNG seed for optional noise (default 42). */
  seed?: number;
}

const HX711_MIN_SIGNED_24 = -8_388_608;
const HX711_MAX_SIGNED_24 = 8_388_607;
const HX711_POWER_DOWN_US = 60;
const HX711_EXTRA_PULSE_WINDOW_US = 50;

type Hx711Phase = "converting" | "ready" | "shifting" | "power_down";

export class Hx711LoadCell implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "hx711-load-cell";
  readonly doutPin: PinId;
  readonly sckPin: PinId;
  readonly ratePin?: PinId;
  readonly scaleCountsPerGram: number;
  readonly offsetCounts: number;
  readonly noiseGrams: number;
  readonly noiseCounts: number;
  readonly seed: number;

  private host: SimPartHost | null = null;
  private readonly initialMassGrams: number;
  private readonly initialSampleRateHz: Hx711SampleRateHz;

  private massGrams: number;
  private sampleRateHz: Hx711SampleRateHz;
  private gain: Hx711Gain = 128;
  private pendingGain: Hx711Gain = 128;
  private phase: Hx711Phase = "converting";
  private pulseCount = 0;
  private latchedCounts = 0;
  private sckHigh = false;
  private readonly prng: SeededNoise;

  private cancelConversionTimer: (() => void) | null = null;
  private cancelPowerDownTimer: (() => void) | null = null;
  private cancelFinishReadTimer: (() => void) | null = null;

  constructor(options: Hx711LoadCellOptions) {
    this.id = options.id;
    this.doutPin = options.doutPin;
    this.sckPin = options.sckPin;
    this.ratePin = options.ratePin;
    this.initialMassGrams = finiteNumber(options.initialMassGrams, 0);
    this.massGrams = this.initialMassGrams;
    this.scaleCountsPerGram = finiteNumber(options.scaleCountsPerGram, 420);
    this.offsetCounts = Math.round(finiteNumber(options.offsetCounts, 0));
    this.initialSampleRateHz = options.sampleRateHz === 80 ? 80 : 10;
    this.sampleRateHz = this.initialSampleRateHz;
    this.noiseGrams = Math.max(0, finiteNumber(options.noiseGrams, 0));
    this.noiseCounts = Math.max(0, finiteNumber(options.noiseCounts, 0));
    this.seed = Math.round(finiteNumber(options.seed, 42));
    this.prng = new SeededNoise(this.seed);
  }

  static fromInstance(instance: PartInstance): Hx711LoadCell {
    const doutPin = findNamedPin(instance.pins, ["dout", "dt", "data"]);
    const sckPin = findNamedPin(instance.pins, ["sck", "clk", "pd_sck", "clock"]);
    const ratePin = findNamedPin(instance.pins, ["rate"]) ?? undefined;
    if (!doutPin || !sckPin) {
      throw new Error(
        `Hx711LoadCell part "${instance.id}" requires pins.dout (or dt) and pins.sck (or clk)`,
      );
    }

    const rateRaw = instance.props.sampleRateHz ?? instance.props.rateHz;
    const sampleRateHz: Hx711SampleRateHz = rateRaw === 80 ? 80 : 10;

    return new Hx711LoadCell({
      id: instance.id,
      doutPin,
      sckPin,
      ratePin,
      initialMassGrams: finiteNumber(instance.props.massGrams ?? instance.props.initialMassGrams, 0),
      scaleCountsPerGram: finiteNumber(instance.props.scaleCountsPerGram, 420),
      offsetCounts: finiteNumber(instance.props.offsetCounts, 0),
      sampleRateHz,
      noiseGrams: finiteNumber(instance.props.noiseGrams, 0),
      noiseCounts: finiteNumber(instance.props.noiseCounts, 0),
      seed: finiteNumber(instance.props.seed, 42),
    });
  }

  getMassGrams(): number {
    return this.massGrams;
  }

  getLatchedCounts(): number {
    return this.latchedCounts;
  }

  getGain(): Hx711Gain {
    return this.gain;
  }

  getSampleRateHz(): Hx711SampleRateHz {
    return this.sampleRateHz;
  }

  isReady(): boolean {
    return this.phase === "ready";
  }

  isPoweredDown(): boolean {
    return this.phase === "power_down";
  }

  setMassGrams(grams: number): void {
    const next = finiteNumber(grams, this.massGrams);
    if (Math.abs(next - this.massGrams) < 1e-6) return;
    this.massGrams = next;
    this.emitState();
  }

  setSampleRateHz(rate: Hx711SampleRateHz): void {
    this.sampleRateHz = rate === 80 ? 80 : 10;
    this.emitState();
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.clearTimers();
    this.host?.setPinInput(this.doutPin, this.id, null);
    this.host = null;
  }

  reset(): void {
    this.clearTimers();
    this.massGrams = this.initialMassGrams;
    this.sampleRateHz = this.initialSampleRateHz;
    this.gain = 128;
    this.pendingGain = 128;
    this.pulseCount = 0;
    this.prng.reset(this.seed);
    this.latchedCounts = this.computeRawCounts(false);
    this.sckHigh = this.host ? this.host.getPinLevel(this.sckPin) === 1 : false;

    if (this.ratePin && this.host) {
      this.sampleRateHz = this.host.getPinLevel(this.ratePin) === 1 ? 80 : 10;
    }

    if (this.sckHigh) {
      this.enterPowerDown();
    } else {
      this.startConversion();
    }
  }

  onInput(key: string, value: number | boolean | string): void {
    if (typeof value !== "number") return;
    if (key === "massGrams" || key === "mass" || key === "weight") {
      this.setMassGrams(value);
    } else if (key === "sampleRateHz" || key === "rateHz") {
      this.setSampleRateHz(value >= 45 ? 80 : 10);
    }
  }

  onPinChange(pin: PinId, level: 0 | 1): void {
    if (!this.host) return;

    if (this.ratePin && pin === this.ratePin) {
      const nextRate: Hx711SampleRateHz = level === 1 ? 80 : 10;
      if (nextRate !== this.sampleRateHz) {
        this.sampleRateHz = nextRate;
        this.emitState();
      }
      return;
    }

    if (pin !== this.sckPin) return;

    if (level === 1) {
      this.sckHigh = true;
      this.armPowerDownTimer();

      if (this.phase === "ready" || this.phase === "shifting") {
        // Cancel pending end-of-read window if MCU is clocking extra gain pulses (26/27)
        if (this.cancelFinishReadTimer) {
          this.cancelFinishReadTimer();
          this.cancelFinishReadTimer = null;
        }
        // Stop background refresh timer while actively shifting
        if (this.cancelConversionTimer) {
          this.cancelConversionTimer();
          this.cancelConversionTimer = null;
        }

        this.phase = "shifting";
        this.pulseCount++;

        if (this.pulseCount <= 24) {
          const bitIndex = 24 - this.pulseCount; // 23 (MSB) down to 0 (LSB)
          const bitHigh = ((this.latchedCounts >>> bitIndex) & 1) === 1;
          this.host.setPinInput(this.doutPin, this.id, bitHigh);
        } else {
          // Pulse 25..27: DOUT goes HIGH and selects next conversion channel/gain
          this.host.setPinInput(this.doutPin, this.id, true);
          if (this.pulseCount === 25) {
            this.pendingGain = 128;
          } else if (this.pulseCount === 26) {
            this.pendingGain = 32;
          } else {
            this.pendingGain = 64;
          }
        }
      }
      return;
    }

    // Falling edge of SCK (level === 0)
    this.sckHigh = false;
    if (this.cancelPowerDownTimer) {
      this.cancelPowerDownTimer();
      this.cancelPowerDownTimer = null;
    }

    if (this.phase === "power_down") {
      // Wake up from power-down: reset to Ch A gain 128 and begin fresh conversion
      this.gain = 128;
      this.pendingGain = 128;
      this.pulseCount = 0;
      this.startConversion();
      return;
    }

    if (this.phase === "shifting" && this.pulseCount >= 25) {
      if (this.pulseCount >= 27) {
        this.finishRead();
      } else {
        // Allow up to 50 us for MCU to emit optional pulse 26 or 27
        const windowCycles = Math.round((HX711_EXTRA_PULSE_WINDOW_US / 1_000_000) * this.host.clockFreqHz);
        this.cancelFinishReadTimer = this.host.scheduleCycles(windowCycles, () => {
          this.cancelFinishReadTimer = null;
          this.finishRead();
        });
      }
    }
  }

  private conversionPeriodCycles(): number {
    const hz = this.host?.clockFreqHz ?? 16_000_000;
    return Math.max(1, Math.round(hz / this.sampleRateHz));
  }

  private computeRawCounts(includeNoise: boolean): number {
    const gainRatio = this.gain === 128 ? 1.0 : this.gain === 64 ? 0.5 : 0.25;
    let noise = 0;
    if (includeNoise) {
      const stdCounts =
        this.noiseGrams > 0
          ? this.noiseGrams * Math.abs(this.scaleCountsPerGram) * gainRatio
          : this.noiseCounts;
      if (stdCounts > 0) {
        noise = this.prng.nextGaussian() * stdCounts;
      }
    }
    const raw = Math.round(this.offsetCounts + this.massGrams * this.scaleCountsPerGram * gainRatio + noise);
    return clamp(raw, HX711_MIN_SIGNED_24, HX711_MAX_SIGNED_24);
  }

  private armPowerDownTimer(): void {
    if (!this.host) return;
    if (this.cancelPowerDownTimer) {
      this.cancelPowerDownTimer();
    }
    const pdCycles = Math.round((HX711_POWER_DOWN_US / 1_000_000) * this.host.clockFreqHz);
    this.cancelPowerDownTimer = this.host.scheduleCycles(pdCycles, () => {
      this.cancelPowerDownTimer = null;
      if (this.sckHigh) {
        this.enterPowerDown();
      }
    });
  }

  private enterPowerDown(): void {
    this.clearTimers();
    this.phase = "power_down";
    this.pulseCount = 0;
    this.host?.setPinInput(this.doutPin, this.id, true);
    this.emitState();
  }

  private finishRead(): void {
    if (this.phase !== "shifting") return;
    this.gain = this.pendingGain;
    this.pulseCount = 0;
    this.startConversion();
  }

  private startConversion(): void {
    if (!this.host) return;
    if (this.cancelConversionTimer) {
      this.cancelConversionTimer();
      this.cancelConversionTimer = null;
    }
    if (this.cancelFinishReadTimer) {
      this.cancelFinishReadTimer();
      this.cancelFinishReadTimer = null;
    }

    this.phase = "converting";
    this.pulseCount = 0;
    this.host.setPinInput(this.doutPin, this.id, true); // DOUT HIGH while converting
    this.emitState();

    this.scheduleNextSample();
  }

  private scheduleNextSample(): void {
    if (!this.host) return;
    if (this.cancelConversionTimer) {
      this.cancelConversionTimer();
    }
    this.cancelConversionTimer = this.host.scheduleCycles(this.conversionPeriodCycles(), () => {
      this.cancelConversionTimer = null;
      if (!this.host || this.phase === "power_down" || this.phase === "shifting") {
        return;
      }
      this.latchedCounts = this.computeRawCounts(true);
      this.phase = "ready";
      this.pulseCount = 0;
      this.host.setPinInput(this.doutPin, this.id, false); // DOUT LOW = data ready
      this.emitState();

      // Keep refreshing output register at 10/80 Hz if MCU has not read yet
      this.scheduleNextSample();
    });
  }

  private clearTimers(): void {
    this.cancelConversionTimer?.();
    this.cancelConversionTimer = null;
    this.cancelPowerDownTimer?.();
    this.cancelPowerDownTimer = null;
    this.cancelFinishReadTimer?.();
    this.cancelFinishReadTimer = null;
  }

  private emitState(): void {
    this.host?.emitPartState(this.id, {
      massGrams: Math.round(this.massGrams * 1000) / 1000,
      rawCounts: this.latchedCounts,
      gain: this.gain,
      sampleRateHz: this.sampleRateHz,
      ready: this.phase === "ready",
      poweredDown: this.phase === "power_down",
    });
  }
}

// ---------- Tcs3200 ----------

export type Tcs3200Filter = "red" | "green" | "blue" | "clear";

export interface Tcs3200Options {
  id: string;
  outPin: PinId;
  s0Pin?: PinBinding;
  s1Pin?: PinBinding;
  s2Pin?: PinBinding;
  s3Pin?: PinBinding;
  /** Initial RGB components (0..255). */
  r?: number;
  g?: number;
  b?: number;
  /** Optional initial hex color string (overrides r/g/b if provided). */
  color?: string;
  /** Target distance in mm (default 16 mm = reference calibration distance). */
  distanceMm?: number;
  /** Calibration reference distance in mm (default 16 mm). */
  referenceDistanceMm?: number;
  /** Illumination/reflectance brightness multiplier (default 1.0). */
  brightness?: number;
  /** Output frequency at 100% scaling for white (255) at reference distance (default 50_000 Hz). */
  fullScaleFreqHz?: number;
  /** Dark-current + stray-light floor ratio of full scale (default 0.015). */
  darkFloor?: number;
}

function parseHexColor(value: string | number): { r: number; g: number; b: number } | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const n = Math.max(0, Math.min(0xffffff, Math.round(value)));
    return {
      r: (n >> 16) & 0xff,
      g: (n >> 8) & 0xff,
      b: n & 0xff,
    };
  }
  if (typeof value !== "string") return null;
  const cleaned = value.trim().replace(/^#|^0x/i, "");
  if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    const c0 = cleaned.charAt(0);
    const c1 = cleaned.charAt(1);
    const c2 = cleaned.charAt(2);
    const r = parseInt(c0 + c0, 16);
    const g = parseInt(c1 + c1, 16);
    const b = parseInt(c2 + c2, 16);
    return { r, g, b };
  }
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export class Tcs3200 implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "tcs3200";
  readonly outPin: PinId;
  readonly s0Pin: PinBinding;
  readonly s1Pin: PinBinding;
  readonly s2Pin: PinBinding;
  readonly s3Pin: PinBinding;
  readonly referenceDistanceMm: number;
  readonly fullScaleFreqHz: number;
  readonly darkFloor: number;

  private host: SimPartHost | null = null;
  private readonly initialR: number;
  private readonly initialG: number;
  private readonly initialB: number;
  private readonly initialDistanceMm: number;
  private readonly initialBrightness: number;

  private r: number;
  private g: number;
  private b: number;
  private distanceMm: number;
  private brightness: number;

  private outLevel = false;
  private currentFreqHz = 0;
  private currentScalePercent = 0;
  private currentFilter: Tcs3200Filter = "red";
  private cancelOscTimer: (() => void) | null = null;

  constructor(options: Tcs3200Options) {
    this.id = options.id;
    this.outPin = options.outPin;
    this.s0Pin = options.s0Pin ?? "5V";
    this.s1Pin = options.s1Pin ?? "GND";
    this.s2Pin = options.s2Pin ?? "GND";
    this.s3Pin = options.s3Pin ?? "GND";
    this.referenceDistanceMm = Math.max(1, finiteNumber(options.referenceDistanceMm, 16));
    this.fullScaleFreqHz = Math.max(1000, finiteNumber(options.fullScaleFreqHz, 50_000));
    this.darkFloor = clamp(finiteNumber(options.darkFloor, 0.015), 0.001, 0.25);

    const parsed = options.color !== undefined ? parseHexColor(options.color) : null;
    this.initialR = clamp(parsed ? parsed.r : finiteNumber(options.r, 128), 0, 255);
    this.initialG = clamp(parsed ? parsed.g : finiteNumber(options.g, 128), 0, 255);
    this.initialB = clamp(parsed ? parsed.b : finiteNumber(options.b, 128), 0, 255);
    this.initialDistanceMm = Math.max(1, finiteNumber(options.distanceMm, this.referenceDistanceMm));
    this.initialBrightness = clamp(finiteNumber(options.brightness, 1.0), 0, 3.0);

    this.r = this.initialR;
    this.g = this.initialG;
    this.b = this.initialB;
    this.distanceMm = this.initialDistanceMm;
    this.brightness = this.initialBrightness;
  }

  static fromInstance(instance: PartInstance): Tcs3200 {
    const outPin = findNamedPin(instance.pins, ["out", "signal", "pin"]);
    if (!outPin) {
      throw new Error(`Tcs3200 part "${instance.id}" requires pins.out (MCU PinId)`);
    }

    return new Tcs3200({
      id: instance.id,
      outPin,
      s0Pin: findNamedBinding(instance.pins, ["s0", "S0"]) ?? "5V",
      s1Pin: findNamedBinding(instance.pins, ["s1", "S1"]) ?? "GND",
      s2Pin: findNamedBinding(instance.pins, ["s2", "S2"]) ?? "GND",
      s3Pin: findNamedBinding(instance.pins, ["s3", "S3"]) ?? "GND",
      r: typeof instance.props.r === "number" ? instance.props.r : undefined,
      g: typeof instance.props.g === "number" ? instance.props.g : undefined,
      b: typeof instance.props.b === "number" ? instance.props.b : undefined,
      color: typeof instance.props.color === "string" ? instance.props.color : undefined,
      distanceMm: typeof instance.props.distanceMm === "number" ? instance.props.distanceMm : undefined,
      referenceDistanceMm:
        typeof instance.props.referenceDistanceMm === "number"
          ? instance.props.referenceDistanceMm
          : undefined,
      brightness: typeof instance.props.brightness === "number" ? instance.props.brightness : undefined,
      fullScaleFreqHz:
        typeof instance.props.fullScaleFreqHz === "number" ? instance.props.fullScaleFreqHz : undefined,
      darkFloor: typeof instance.props.darkFloor === "number" ? instance.props.darkFloor : undefined,
    });
  }

  getColor(): { r: number; g: number; b: number; hex: string } {
    return { r: this.r, g: this.g, b: this.b, hex: rgbToHex(this.r, this.g, this.b) };
  }

  getFilter(): Tcs3200Filter {
    return this.currentFilter;
  }

  getScalePercent(): number {
    return this.currentScalePercent;
  }

  getFrequencyHz(): number {
    return this.currentFreqHz;
  }

  setRgb(r: number, g: number, b: number): void {
    this.r = clamp(finiteNumber(r, this.r), 0, 255);
    this.g = clamp(finiteNumber(g, this.g), 0, 255);
    this.b = clamp(finiteNumber(b, this.b), 0, 255);
    this.reconfigureOscillator(true);
  }

  setColor(color: string | number): void {
    const parsed = parseHexColor(color);
    if (!parsed) return;
    this.setRgb(parsed.r, parsed.g, parsed.b);
  }

  setDistanceMm(distanceMm: number): void {
    this.distanceMm = Math.max(1, finiteNumber(distanceMm, this.distanceMm));
    this.reconfigureOscillator(true);
  }

  setBrightness(brightness: number): void {
    this.brightness = clamp(finiteNumber(brightness, this.brightness), 0, 3.0);
    this.reconfigureOscillator(true);
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.stopOscillator();
    this.host?.setPinInput(this.outPin, this.id, null);
    this.host = null;
  }

  reset(): void {
    this.stopOscillator();
    this.r = this.initialR;
    this.g = this.initialG;
    this.b = this.initialB;
    this.distanceMm = this.initialDistanceMm;
    this.brightness = this.initialBrightness;
    this.outLevel = false;
    this.reconfigureOscillator(true);
  }

  onInput(key: string, value: number | boolean | string): void {
    if (key === "r" && typeof value === "number") {
      this.r = clamp(value, 0, 255);
      this.reconfigureOscillator(true);
    } else if (key === "g" && typeof value === "number") {
      this.g = clamp(value, 0, 255);
      this.reconfigureOscillator(true);
    } else if (key === "b" && typeof value === "number") {
      this.b = clamp(value, 0, 255);
      this.reconfigureOscillator(true);
    } else if ((key === "color" || key === "hex" || key === "rgb") && (typeof value === "string" || typeof value === "number")) {
      this.setColor(value);
    } else if ((key === "distanceMm" || key === "distance") && typeof value === "number") {
      this.setDistanceMm(value);
    } else if (key === "brightness" && typeof value === "number") {
      this.setBrightness(value);
    }
  }

  onPinChange(pin: PinId): void {
    if (pin === this.s0Pin || pin === this.s1Pin || pin === this.s2Pin || pin === this.s3Pin) {
      this.reconfigureOscillator(false);
    }
  }

  private readBindingLevel(binding: PinBinding): 0 | 1 {
    if (binding === "5V" || binding === "3V3") return 1;
    if (binding === "GND") return 0;
    return this.host ? this.host.getPinLevel(binding) : 0;
  }

  private computeConfig(): { scalePercent: number; filter: Tcs3200Filter; freqHz: number } {
    const s0 = this.readBindingLevel(this.s0Pin);
    const s1 = this.readBindingLevel(this.s1Pin);
    const s2 = this.readBindingLevel(this.s2Pin);
    const s3 = this.readBindingLevel(this.s3Pin);

    // Datasheet Table 1: Output Frequency Scaling (S0, S1)
    let scalePercent = 0;
    if (s0 === 0 && s1 === 1) scalePercent = 2;
    else if (s0 === 1 && s1 === 0) scalePercent = 20;
    else if (s0 === 1 && s1 === 1) scalePercent = 100;

    // Datasheet Table 1: Photodiode Filter Type (S2, S3)
    // LL = Red, LH = Blue, HL = Clear, HH = Green
    let filter: Tcs3200Filter;
    if (s2 === 0 && s3 === 0) filter = "red";
    else if (s2 === 0 && s3 === 1) filter = "blue";
    else if (s2 === 1 && s3 === 0) filter = "clear";
    else filter = "green";

    if (scalePercent === 0) {
      return { scalePercent: 0, filter, freqHz: 0 };
    }

    let channelNorm: number;
    switch (filter) {
      case "red":
        channelNorm = this.r / 255;
        break;
      case "green":
        channelNorm = this.g / 255;
        break;
      case "blue":
        channelNorm = this.b / 255;
        break;
      case "clear":
        // Unfiltered photodiode has slightly higher broadband response than single RGB channel
        channelNorm = ((this.r + this.g + this.b) / (3 * 255)) * 1.25;
        break;
    }

    // Inverse-square distance model aligned with reference sensor geometry (referenceDistanceMm + 8 mm)^2
    const distGain = Math.pow((this.referenceDistanceMm + 8) / (this.distanceMm + 8), 2);
    const effectiveIntensity = Math.min(3.0, this.darkFloor + channelNorm * this.brightness * distGain);
    const rawFreq = this.fullScaleFreqHz * (scalePercent / 100) * effectiveIntensity;
    const maxFreq = this.fullScaleFreqHz * 1.5;
    const freqHz = Math.round(clamp(rawFreq, 1, maxFreq) * 10) / 10;

    return { scalePercent, filter, freqHz };
  }

  private reconfigureOscillator(forceEmit: boolean): void {
    const prevFreq = this.currentFreqHz;
    const prevScale = this.currentScalePercent;
    const prevFilter = this.currentFilter;

    const cfg = this.computeConfig();
    this.currentScalePercent = cfg.scalePercent;
    this.currentFilter = cfg.filter;
    this.currentFreqHz = cfg.freqHz;

    const changed =
      forceEmit ||
      cfg.scalePercent !== prevScale ||
      cfg.filter !== prevFilter ||
      Math.abs(cfg.freqHz - prevFreq) >= 0.5;

    if (!this.host) return;

    if (cfg.freqHz <= 0) {
      this.stopOscillator();
      this.outLevel = false;
      this.host.setPinInput(this.outPin, this.id, false);
    } else if (changed || !this.cancelOscTimer) {
      // Restart oscillator period immediately so pulseIn() after S2/S3 switch measures the new filter
      this.stopOscillator();
      const halfPeriodCycles = this.halfPeriodCycles(cfg.freqHz);
      this.host.setPinInput(this.outPin, this.id, this.outLevel);
      this.scheduleOscToggle(halfPeriodCycles);
    }

    if (changed) {
      this.emitState();
    }
  }

  private halfPeriodCycles(freqHz: number): number {
    const hz = this.host?.clockFreqHz ?? 16_000_000;
    // Clamp minimum half-period to 80 cycles (~5 us) so AVR pulseIn() can reliably measure it
    return Math.max(80, Math.round(hz / (2 * freqHz)));
  }

  private scheduleOscToggle(halfPeriodCycles: number): void {
    if (!this.host) return;
    this.cancelOscTimer = this.host.scheduleCycles(halfPeriodCycles, () => {
      this.cancelOscTimer = null;
      if (!this.host || this.currentFreqHz <= 0) return;
      this.outLevel = !this.outLevel;
      this.host.setPinInput(this.outPin, this.id, this.outLevel);
      this.scheduleOscToggle(this.halfPeriodCycles(this.currentFreqHz));
    });
  }

  private stopOscillator(): void {
    this.cancelOscTimer?.();
    this.cancelOscTimer = null;
  }

  private emitState(): void {
    this.host?.emitPartState(this.id, {
      r: Math.round(this.r),
      g: Math.round(this.g),
      b: Math.round(this.b),
      hex: rgbToHex(this.r, this.g, this.b),
      filter: this.currentFilter,
      scalePercent: this.currentScalePercent,
      frequencyHz: this.currentFreqHz,
      distanceMm: Math.round(this.distanceMm * 100) / 100,
      brightness: Math.round(this.brightness * 1000) / 1000,
    });
  }
}

// ---------- Fsr (Force Sensitive Resistor + 10 kOhm voltage divider) ----------

export type FsrDividerMode = "pulldown" | "pullup";

export interface FsrOptions {
  id: string;
  pin: PinId;
  /** Initial applied force in Newtons (default 0). */
  initialForceN?: number;
  /** Fixed divider resistor in Ohms (default 10_000 = 10 kOhm). */
  dividerResistorOhms?: number;
  /** Reference voltage in Volts (default 5.0). */
  vref?: number;
  /** "pulldown": 5V -- FSR -- pin -- R_fixed -- GND (default, matches reference circuit). */
  dividerMode?: FsrDividerMode;
  /** Minimum FSR saturation resistance at high force (default 250 Ohm). */
  minResistanceOhms?: number;
}

/**
 * Calibration curve derived directly from the measured FSR + 10 kOhm divider table
 * (force N -> R_fsr = 10_000 * (1023 / ADC - 1)):
 *   0.10 N -> ADC 138 (64,130 Ohm)
 *   0.12 N -> ADC 166 (51,627 Ohm)
 *   0.18 N -> ADC 237 (33,165 Ohm)
 *   0.29 N -> ADC 360 (18,417 Ohm)
 *   0.42 N -> ADC 465 (12,000 Ohm)
 *   0.62 N -> ADC 558 ( 8,333 Ohm)
 *   1.05 N -> ADC 648 ( 5,787 Ohm)
 */
const FSR_CALIBRATION_TABLE: ReadonlyArray<{ forceN: number; resistanceOhms: number }> = [
  { forceN: 0.1, resistanceOhms: 64_130 },
  { forceN: 0.12, resistanceOhms: 51_627 },
  { forceN: 0.18, resistanceOhms: 33_165 },
  { forceN: 0.29, resistanceOhms: 18_417 },
  { forceN: 0.42, resistanceOhms: 12_000 },
  { forceN: 0.62, resistanceOhms: 8_333 },
  { forceN: 1.05, resistanceOhms: 5_787 },
];

const FSR_OPEN_RESISTANCE_OHMS = 10_000_000; // 10 MOhm when no force is applied
const FSR_HIGH_FORCE_EXPONENT = -0.692; // power-law continuation matching 0.62 N -> 1.05 N slope

export function computeFsrResistanceOhms(forceN: number, minResistanceOhms: number = 250): number {
  if (!Number.isFinite(forceN) || forceN <= 0) {
    return FSR_OPEN_RESISTANCE_OHMS;
  }

  const first = FSR_CALIBRATION_TABLE[0]!;
  if (forceN < first.forceN) {
    // Smooth conductance ramp from 0 S at 0 N to 1/R_first at 0.10 N
    const conductance = (forceN / first.forceN) * (1 / first.resistanceOhms);
    return Math.min(FSR_OPEN_RESISTANCE_OHMS, 1 / Math.max(conductance, 1e-12));
  }

  const last = FSR_CALIBRATION_TABLE[FSR_CALIBRATION_TABLE.length - 1]!;
  if (forceN >= last.forceN) {
    const r = last.resistanceOhms * Math.pow(forceN / last.forceN, FSR_HIGH_FORCE_EXPONENT);
    return Math.max(minResistanceOhms, r);
  }

  // Log-log interpolation between measured table points (exact at every calibration knot)
  for (let i = 1; i < FSR_CALIBRATION_TABLE.length; i++) {
    const p0 = FSR_CALIBRATION_TABLE[i - 1]!;
    const p1 = FSR_CALIBRATION_TABLE[i]!;
    if (forceN <= p1.forceN) {
      const t = (Math.log(forceN) - Math.log(p0.forceN)) / (Math.log(p1.forceN) - Math.log(p0.forceN));
      const logR = Math.log(p0.resistanceOhms) + t * (Math.log(p1.resistanceOhms) - Math.log(p0.resistanceOhms));
      return Math.max(minResistanceOhms, Math.exp(logR));
    }
  }

  return last.resistanceOhms;
}

export class Fsr implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "fsr";
  readonly pin: PinId;
  readonly dividerResistorOhms: number;
  readonly vref: number;
  readonly dividerMode: FsrDividerMode;
  readonly minResistanceOhms: number;

  private host: SimPartHost | null = null;
  private readonly initialForceN: number;
  private forceN: number;

  constructor(options: FsrOptions) {
    const info = getPinInfo(options.pin);
    if (info.adcChannel === undefined) {
      throw new Error(`Fsr part "${options.id}" must be wired to an analog pin (A0..A5), got "${options.pin}"`);
    }
    this.id = options.id;
    this.pin = options.pin;
    this.dividerResistorOhms = Math.max(100, finiteNumber(options.dividerResistorOhms, 10_000));
    this.vref = Math.max(0.1, finiteNumber(options.vref, 5.0));
    this.dividerMode = options.dividerMode === "pullup" ? "pullup" : "pulldown";
    this.minResistanceOhms = Math.max(10, finiteNumber(options.minResistanceOhms, 250));
    this.initialForceN = Math.max(0, finiteNumber(options.initialForceN, 0));
    this.forceN = this.initialForceN;
  }

  static fromInstance(instance: PartInstance): Fsr {
    const pin = findNamedPin(instance.pins, ["signal", "out", "pin", "adc", "wiper"]);
    if (!pin) {
      throw new Error(`Fsr part "${instance.id}" requires an analog MCU pin (e.g. pins.signal = "A3")`);
    }
    return new Fsr({
      id: instance.id,
      pin,
      initialForceN: finiteNumber(instance.props.forceN ?? instance.props.initialForceN, 0),
      dividerResistorOhms: finiteNumber(instance.props.dividerResistorOhms ?? instance.props.resistorOhms, 10_000),
      vref: finiteNumber(instance.props.vref, 5.0),
      dividerMode: instance.props.dividerMode === "pullup" ? "pullup" : "pulldown",
      minResistanceOhms: finiteNumber(instance.props.minResistanceOhms, 250),
    });
  }

  getForceN(): number {
    return this.forceN;
  }

  getResistanceOhms(): number {
    return computeFsrResistanceOhms(this.forceN, this.minResistanceOhms);
  }

  getVoltage(): number {
    if (this.forceN <= 0) {
      return this.dividerMode === "pulldown" ? 0 : this.vref;
    }
    const rFsr = this.getResistanceOhms();
    const rFixed = this.dividerResistorOhms;
    const ratio =
      this.dividerMode === "pulldown" ? rFixed / (rFsr + rFixed) : rFsr / (rFsr + rFixed);
    return clamp(this.vref * ratio, 0, this.vref);
  }

  setForceN(forceN: number): void {
    const next = Math.max(0, finiteNumber(forceN, 0));
    if (Math.abs(next - this.forceN) < 1e-6) return;
    this.forceN = next;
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
    this.forceN = this.initialForceN;
    this.applyVoltage();
    this.emitState();
  }

  onInput(key: string, value: number | boolean | string): void {
    if (typeof value !== "number") return;
    if (key === "forceN" || key === "force" || key === "newtons") {
      this.setForceN(value);
    } else if (key === "massGrams" || key === "mass") {
      this.setForceN((Math.max(0, value) / 1000) * 9.81);
    }
  }

  private applyVoltage(): void {
    this.host?.setAdcVoltage(this.pin, this.getVoltage());
  }

  private emitState(): void {
    this.host?.emitPartState(this.id, {
      forceN: Math.round(this.forceN * 10000) / 10000,
      resistanceOhms: Math.round(this.getResistanceOhms()),
      voltage: Math.round(this.getVoltage() * 1000) / 1000,
    });
  }
}

// ---------- HcSr04 (Ultrasonic Distance Sensor) ----------

export interface HcSr04Options {
  id: string;
  trigPin: PinId;
  echoPin: PinId;
  /** Target distance in centimeters (default 50 cm). */
  initialDistanceCm?: number;
  /** Speed of sound in m/s (default 343 m/s). */
  speedOfSoundMps?: number;
  /** Minimum valid TRIG HIGH pulse width in microseconds (default 10 us, accepts >= 9.5 us). */
  minTriggerUs?: number;
  /** Delay between TRIG falling edge and ECHO rising edge (8x 40 kHz burst, default 200 us). */
  burstDelayUs?: number;
  /** Maximum measurable distance in cm (default 400 cm). */
  maxRangeCm?: number;
}

export class HcSr04 implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "hc-sr04";
  readonly trigPin: PinId;
  readonly echoPin: PinId;
  readonly speedOfSoundMps: number;
  readonly minTriggerUs: number;
  readonly burstDelayUs: number;
  readonly maxRangeCm: number;

  private host: SimPartHost | null = null;
  private readonly initialDistanceCm: number;
  private distanceCm: number;
  private trigRisingCycle: number | null = null;
  private lastEchoUs = 0;
  private measuring = false;
  private cancelBurstTimer: (() => void) | null = null;
  private cancelEchoEndTimer: (() => void) | null = null;

  constructor(options: HcSr04Options) {
    this.id = options.id;
    this.trigPin = options.trigPin;
    this.echoPin = options.echoPin;
    this.speedOfSoundMps = Math.max(100, finiteNumber(options.speedOfSoundMps, 343));
    this.minTriggerUs = Math.max(1, finiteNumber(options.minTriggerUs, 10));
    this.burstDelayUs = Math.max(10, finiteNumber(options.burstDelayUs, 200));
    this.maxRangeCm = Math.max(10, finiteNumber(options.maxRangeCm, 400));
    this.initialDistanceCm = clamp(finiteNumber(options.initialDistanceCm, 50), 0.5, this.maxRangeCm);
    this.distanceCm = this.initialDistanceCm;
  }

  static fromInstance(instance: PartInstance): HcSr04 {
    const trigPin = findNamedPin(instance.pins, ["trig", "trigger"]);
    const echoPin = findNamedPin(instance.pins, ["echo"]);
    if (!trigPin || !echoPin) {
      throw new Error(`HcSr04 part "${instance.id}" requires pins.trig and pins.echo`);
    }
    return new HcSr04({
      id: instance.id,
      trigPin,
      echoPin,
      initialDistanceCm: finiteNumber(instance.props.distanceCm ?? instance.props.initialDistanceCm, 50),
      speedOfSoundMps: finiteNumber(instance.props.speedOfSoundMps, 343),
      minTriggerUs: finiteNumber(instance.props.minTriggerUs, 10),
      burstDelayUs: finiteNumber(instance.props.burstDelayUs, 200),
      maxRangeCm: finiteNumber(instance.props.maxRangeCm, 400),
    });
  }

  getDistanceCm(): number {
    return this.distanceCm;
  }

  getLastEchoUs(): number {
    return this.lastEchoUs;
  }

  setDistanceCm(distanceCm: number): void {
    const next = clamp(finiteNumber(distanceCm, this.distanceCm), 0.5, this.maxRangeCm);
    if (Math.abs(next - this.distanceCm) < 1e-6) return;
    this.distanceCm = next;
    this.emitState();
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.clearTimers();
    this.host?.setPinInput(this.echoPin, this.id, null);
    this.host = null;
  }

  reset(): void {
    this.clearTimers();
    this.distanceCm = this.initialDistanceCm;
    this.trigRisingCycle = null;
    this.lastEchoUs = 0;
    this.measuring = false;
    this.host?.setPinInput(this.echoPin, this.id, false);
    this.emitState();
  }

  onInput(key: string, value: number | boolean | string): void {
    if (typeof value !== "number") return;
    if (key === "distanceCm" || key === "distance" || key === "cm") {
      this.setDistanceCm(value);
    }
  }

  onPinChange(pin: PinId, level: 0 | 1, cycles: number): void {
    if (pin !== this.trigPin || !this.host) return;

    if (level === 1) {
      this.trigRisingCycle = cycles;
      return;
    }

    if (this.trigRisingCycle === null) return;
    const pulseCycles = cycles - this.trigRisingCycle;
    this.trigRisingCycle = null;

    const pulseUs = (pulseCycles / this.host.clockFreqHz) * 1_000_000;
    // Accept >= minTriggerUs - 0.5 us to tolerate AVR delayMicroseconds(10) loop quantization
    if (pulseUs < this.minTriggerUs - 0.5) {
      return;
    }

    // Echo HIGH duration = 2 * distance(m) / speedOfSound(m/s)
    const distanceMeters = this.distanceCm / 100;
    const echoUs = ((2 * distanceMeters) / this.speedOfSoundMps) * 1_000_000;
    const burstCycles = Math.round((this.burstDelayUs / 1_000_000) * this.host.clockFreqHz);
    const echoCycles = Math.max(1, Math.round((echoUs / 1_000_000) * this.host.clockFreqHz));

    this.clearTimers();
    this.lastEchoUs = Math.round(echoUs * 10) / 10;
    this.measuring = true;
    this.host.setPinInput(this.echoPin, this.id, false);

    this.cancelBurstTimer = this.host.scheduleCycles(burstCycles, () => {
      this.cancelBurstTimer = null;
      if (!this.host) return;
      this.host.setPinInput(this.echoPin, this.id, true);
      this.emitState();

      this.cancelEchoEndTimer = this.host.scheduleCycles(echoCycles, () => {
        this.cancelEchoEndTimer = null;
        this.measuring = false;
        this.host?.setPinInput(this.echoPin, this.id, false);
        this.emitState();
      });
    });
  }

  private clearTimers(): void {
    this.cancelBurstTimer?.();
    this.cancelBurstTimer = null;
    this.cancelEchoEndTimer?.();
    this.cancelEchoEndTimer = null;
  }

  private emitState(): void {
    this.host?.emitPartState(this.id, {
      distanceCm: Math.round(this.distanceCm * 100) / 100,
      lastEchoUs: this.lastEchoUs,
      measuring: this.measuring,
    });
  }
}

// ---------- SolenoidMosfet ----------

export interface SolenoidMosfetOptions {
  id: string;
  pin: PinId;
  /** Time (ms) gate must stay energized before plunger fully extends (default 20 ms). */
  pullInMs?: number;
  /** Time (ms) after gate turns off before plunger retracts (default 20 ms). */
  releaseMs?: number;
  /** True if LOW on gate energizes the solenoid (default false). */
  activeLow?: boolean;
}

export class SolenoidMosfet implements SimPart {
  readonly id: string;
  readonly kind: PartKind = "solenoid-mosfet";
  readonly pin: PinId;
  readonly pullInMs: number;
  readonly releaseMs: number;
  readonly activeLow: boolean;

  private host: SimPartHost | null = null;
  private energized = false;
  private extended = false;
  private cancelTransitionTimer: (() => void) | null = null;

  constructor(options: SolenoidMosfetOptions) {
    this.id = options.id;
    this.pin = options.pin;
    this.pullInMs = Math.max(0, finiteNumber(options.pullInMs, 20));
    this.releaseMs = Math.max(0, finiteNumber(options.releaseMs, 20));
    this.activeLow = options.activeLow ?? false;
  }

  static fromInstance(instance: PartInstance): SolenoidMosfet {
    const pin = findNamedPin(instance.pins, ["gate", "signal", "in", "pin", "control"]);
    if (!pin) {
      throw new Error(`SolenoidMosfet part "${instance.id}" requires pins.gate (or signal)`);
    }
    return new SolenoidMosfet({
      id: instance.id,
      pin,
      pullInMs: finiteNumber(instance.props.pullInMs, 20),
      releaseMs: finiteNumber(instance.props.releaseMs, 20),
      activeLow: Boolean(instance.props.activeLow ?? false),
    });
  }

  isEnergized(): boolean {
    return this.energized;
  }

  isExtended(): boolean {
    return this.extended;
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.clearTimer();
    this.host = null;
  }

  reset(): void {
    this.clearTimer();
    const level = this.host ? this.host.getPinLevel(this.pin) : 0;
    this.energized = this.activeLow ? level === 0 : level === 1;
    this.extended = false;
    this.emitState();
    if (this.energized) {
      this.scheduleExtend();
    }
  }

  onPinChange(pin: PinId, level: 0 | 1): void {
    if (pin !== this.pin || !this.host) return;
    const nextEnergized = this.activeLow ? level === 0 : level === 1;
    if (nextEnergized === this.energized) return;

    this.energized = nextEnergized;
    this.clearTimer();

    if (this.energized) {
      if (this.extended) {
        this.emitState();
      } else if (this.pullInMs <= 0) {
        this.extended = true;
        this.emitState();
      } else {
        this.emitState();
        this.scheduleExtend();
      }
    } else {
      if (!this.extended) {
        this.emitState();
      } else if (this.releaseMs <= 0) {
        this.extended = false;
        this.emitState();
      } else {
        this.emitState();
        this.scheduleRetract();
      }
    }
  }

  private scheduleExtend(): void {
    if (!this.host) return;
    const delayCycles = Math.round((this.pullInMs / 1000) * this.host.clockFreqHz);
    if (delayCycles <= 0) {
      this.extended = true;
      this.emitState();
      return;
    }
    this.cancelTransitionTimer = this.host.scheduleCycles(delayCycles, () => {
      this.cancelTransitionTimer = null;
      if (this.energized && !this.extended) {
        this.extended = true;
        this.emitState();
      }
    });
  }

  private scheduleRetract(): void {
    if (!this.host) return;
    const delayCycles = Math.round((this.releaseMs / 1000) * this.host.clockFreqHz);
    if (delayCycles <= 0) {
      this.extended = false;
      this.emitState();
      return;
    }
    this.cancelTransitionTimer = this.host.scheduleCycles(delayCycles, () => {
      this.cancelTransitionTimer = null;
      if (!this.energized && this.extended) {
        this.extended = false;
        this.emitState();
      }
    });
  }

  private clearTimer(): void {
    this.cancelTransitionTimer?.();
    this.cancelTransitionTimer = null;
  }

  private emitState(): void {
    this.host?.emitPartState(this.id, {
      energized: this.energized,
      extended: this.extended,
      position: this.extended ? 1 : 0,
    });
  }
}
