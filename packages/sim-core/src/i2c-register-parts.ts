// [Diubah oleh Codex - 2026-11-29] Periferal register I2C DS3231, BMP280, dan MPU6050.
import type { PartInstance, PartKind } from "@rakit/shared";
import { formatI2CAddress, parseI2CAddress, type I2CDevice } from "./i2c-bus.js";
import type { SimPart, SimPartHost } from "./parts.js";

const limit = (raw: unknown, min: number, max: number, fallback: number) =>
  typeof raw === "number" && Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : fallback;

abstract class RegisterDevice implements SimPart, I2CDevice {
  abstract readonly kind: PartKind;
  readonly id: string;
  readonly i2cAddress: number;
  private readonly connected: boolean;
  private expectingPointer = true;
  private pointer = 0;
  protected readonly registers = new Uint8Array(256);
  protected host: SimPartHost | null = null;

  constructor(instance: PartInstance, address: number) {
    this.id = instance.id;
    this.i2cAddress = address;
    this.connected = instance.pins.sda === "A4" && instance.pins.scl === "A5";
  }

  attach(host: SimPartHost): void {
    this.host = host;
    host.registerI2CDevice(this);
    this.reset();
  }

  detach(): void {
    this.host?.unregisterI2CDevice(this);
    this.host = null;
  }

  reset(): void {
    this.registers.fill(0);
    this.pointer = 0;
    this.expectingPointer = true;
  }

  isI2CEnabled(): boolean {
    return this.connected;
  }

  i2cConnect(_address: number, write: boolean): boolean {
    this.expectingPointer = write;
    if (write) this.beforeWrite();
    else this.beforeRead();
    return true;
  }

  i2cWriteByte(value: number): boolean {
    if (this.expectingPointer) {
      this.expectingPointer = false;
      this.pointer = this.normalizeRegister(value);
    } else {
      this.writeRegister(this.pointer, value);
      this.increment();
    }
    return true;
  }

  i2cReadByte(): number {
    const value = this.registers[this.pointer]!;
    this.increment();
    return value;
  }

  protected normalizeRegister(address: number): number { return address & 0xff; }
  protected beforeRead(): void {}
  protected beforeWrite(): void {}
  protected writeRegister(register: number, value: number): void { this.registers[register] = value; }

  protected emit(state: Record<string, number | boolean | string>): void {
    this.host?.emitPartState(this.id, { address: formatI2CAddress(this.i2cAddress), ...state });
  }

  private increment(): void {
    this.pointer = this.normalizeRegister(this.pointer + 1);
  }
}

const bcd = (value: number) => (Math.floor(value / 10) << 4) | (value % 10);
const fromBcd = (value: number) => (value >> 4) * 10 + (value & 15);
export const RTC_DEFAULT_EPOCH = Date.UTC(2026, 0, 1) / 1000;
const RTC_MIN = Date.UTC(2000, 0, 1) / 1000;
const RTC_MAX = Date.UTC(2199, 11, 31, 23, 59, 59) / 1000;

export class Ds3231 extends RegisterDevice {
  readonly kind = "ds3231";
  private readonly initialEpoch: number;
  private readonly initialTemperature: number;
  private epoch = RTC_DEFAULT_EPOCH;
  private cycleOrigin = 0;
  private lastSecond = -1;
  private temperatureC = 25;
  private writtenTime = false;
  private in12HourMode = false;
  private weekdayOffset = 0;

  constructor(instance: PartInstance) {
    super(instance, 0x68);
    this.initialEpoch = limit(instance.props.epochSeconds, RTC_MIN, RTC_MAX, RTC_DEFAULT_EPOCH);
    this.initialTemperature = limit(instance.props.temperatureC, -40, 85, 25);
  }

  override reset(): void {
    super.reset();
    this.epoch = Math.floor(this.initialEpoch);
    this.cycleOrigin = this.host?.getCycles() ?? 0;
    this.lastSecond = -1;
    this.temperatureC = this.initialTemperature;
    this.writtenTime = false;
    this.in12HourMode = false;
    this.weekdayOffset = 0;
    this.registers[0x0e] = 0x04;
    this.registers[0x0f] = 0x80;
    this.publish();
  }

  onInput(key: string, value: number | boolean | string): void {
    if (key === "temperatureC") this.temperatureC = limit(value, -40, 85, this.temperatureC);
    else if (key === "epochSeconds") {
      this.epoch = Math.floor(limit(value, RTC_MIN, RTC_MAX, this.epoch));
      this.cycleOrigin = this.host?.getCycles() ?? 0;
      this.weekdayOffset = 0;
    } else return;
    this.publish();
  }

  i2cStart(): void { this.commitTime(); }
  i2cStop(): void { this.commitTime(); }
  onTick(): void {
    if (this.currentSecond() !== this.lastSecond) this.publish();
  }

  protected override normalizeRegister(address: number): number { return address % 0x13; }
  protected override beforeRead(): void { this.latch(); }
  protected override beforeWrite(): void { this.latch(); }

  protected override writeRegister(register: number, value: number): void {
    if (register >= 0x11) return;
    super.writeRegister(register, value);
    if (register < 7) this.writtenTime = true;
  }

  private currentSecond(): number {
    const host = this.host;
    return this.epoch + (host ? Math.floor((host.getCycles() - this.cycleOrigin) / host.clockFreqHz) : 0);
  }

  private latch(): void {
    const d = new Date(this.currentSecond() * 1000);
    const hours = d.getUTCHours();
    const hourRegister = this.in12HourMode ? 0x40 | (hours >= 12 ? 0x20 : 0) | bcd(hours % 12 || 12) : bcd(hours);
    this.registers.set([
      bcd(d.getUTCSeconds()), bcd(d.getUTCMinutes()), hourRegister,
      (d.getUTCDay() + this.weekdayOffset + 7) % 7 + 1, bcd(d.getUTCDate()),
      bcd(d.getUTCMonth() + 1) | (d.getUTCFullYear() >= 2100 ? 0x80 : 0), bcd(d.getUTCFullYear() % 100),
    ], 0);
    const temp = Math.round(this.temperatureC * 4) << 6;
    this.registers[0x11] = (temp >> 8) & 255;
    this.registers[0x12] = temp & 255;
  }

  private commitTime(): void {
    if (!this.writtenTime) return;
    this.writtenTime = false;
    const r = this.registers;
    const hours = r[2]!;
    this.in12HourMode = Boolean(hours & 0x40);
    const hour = this.in12HourMode ? (fromBcd(hours & 0x1f) % 12) + (hours & 0x20 ? 12 : 0) : fromBcd(hours & 0x3f);
    const year = 2000 + (r[5]! & 0x80 ? 100 : 0) + fromBcd(r[6]!);
    const date = new Date(Date.UTC(year, fromBcd(r[5]! & 0x1f) - 1, fromBcd(r[4]! & 0x3f), hour,
      fromBcd(r[1]! & 0x7f), fromBcd(r[0]! & 0x7f)));
    this.epoch = date.getTime() / 1000;
    this.cycleOrigin = this.host?.getCycles() ?? 0;
    this.weekdayOffset = ((r[3]! & 7) + 6 - date.getUTCDay()) % 7;
    this.publish();
  }

  private publish(): void {
    this.lastSecond = this.currentSecond();
    this.emit({ dateTime: new Date(this.lastSecond * 1000).toISOString(), temperatureC: this.temperatureC });
  }
}

const CALIBRATION = [27504, 26435, -1000, 36477, -10685, 3024, 2855, 140, -7, 15500, -14600, 6000] as const;
const [t1, t2, t3, p1, p2, p3, p4, p5, p6, p7, p8, p9] = CALIBRATION;

function fineTemperature(raw: number): number {
  const delta = raw / 131072 - t1 / 8192;
  return 8 * delta * t2 + delta ** 2 * t3;
}

function compensatedPressure(raw: number, fine: number): number {
  const delta = fine / 2 - 64000;
  const offset = ((delta * delta * p6 / 32768 + 2 * delta * p5) / 4) + p4 * 65536;
  const gain = (1 + (p3 * delta * delta / 524288 + p2 * delta) / 32768 / 32768) * p1;
  const pressure = ((1048576 - raw - offset / 4096) * 6250) / gain;
  return pressure + (p9 * pressure * pressure / 2147483648 + pressure * p8 / 32768 + p7) / 16;
}

function rawFor(value: number, measure: (raw: number) => number, ascending: boolean): number {
  let low = 0;
  let high = 0xfffff;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((measure(mid) < value) === ascending) low = mid + 1;
    else high = mid;
  }
  return low;
}

export class Bmp280 extends RegisterDevice {
  readonly kind = "bmp280";
  private readonly initialTemperature: number;
  private readonly initialPressure: number;
  private temperatureC = 22;
  private pressureHpa = 1013.25;
  private cancelSample: (() => void) | null = null;

  constructor(instance: PartInstance) {
    super(instance, parseI2CAddress(instance.props.address, 0x76) === 0x77 ? 0x77 : 0x76);
    this.initialTemperature = limit(instance.props.temperatureC, -40, 85, 22);
    this.initialPressure = limit(instance.props.pressureHpa, 300, 1100, 1013.25);
  }

  override detach(): void {
    this.cancelSample?.();
    this.cancelSample = null;
    super.detach();
  }

  override reset(): void {
    this.temperatureC = this.initialTemperature;
    this.pressureHpa = this.initialPressure;
    this.resetRegisters();
    this.publish();
  }

  onInput(key: string, value: number | boolean | string): void {
    if (key === "temperatureC") this.temperatureC = limit(value, -40, 85, this.temperatureC);
    else if (key === "pressureHpa") this.pressureHpa = limit(value, 300, 1100, this.pressureHpa);
    else return;
    if ((this.registers[0xf4]! & 3) === 3) this.sample();
    this.publish();
  }

  protected override writeRegister(register: number, value: number): void {
    if (register === 0xe0 && value === 0xb6) {
      this.resetRegisters();
      return;
    }
    if (register !== 0xf4 && register !== 0xf5) return;
    super.writeRegister(register, value);
    if (register !== 0xf4) return;
    const mode = value & 3;
    this.cancelSample?.();
    this.cancelSample = null;
    this.registers[0xf3] = 0;
    if (mode === 3) this.sample();
    else if (mode && this.host) {
      this.registers[0xf3] = 8;
      this.cancelSample = this.host.scheduleCycles(Math.round(this.host.clockFreqHz * 0.008), () => {
        this.cancelSample = null;
        this.sample();
        this.registers[0xf3] = 0;
        this.registers[0xf4] = value & 0xfc;
      });
    }
  }

  private resetRegisters(): void {
    super.reset();
    this.cancelSample?.();
    this.cancelSample = null;
    this.registers[0xd0] = 0x58;
    CALIBRATION.forEach((value, i) => this.registers.set([value & 255, (value >> 8) & 255], 0x88 + 2 * i));
    this.registers[0xf7] = this.registers[0xfa] = 0x80;
  }

  private sample(): void {
    const control = this.registers[0xf4]!;
    const temp = rawFor(this.temperatureC, (raw) => fineTemperature(raw) / 5120, true);
    const pressure = rawFor(this.pressureHpa * 100, (raw) => compensatedPressure(raw, fineTemperature(temp)), false);
    const bytes = (raw: number) => [raw >> 12, (raw >> 4) & 255, (raw & 15) << 4];
    this.registers.set(bytes(control >> 5 ? temp : 0x80000), 0xfa);
    this.registers.set(bytes(control & 0x1c ? pressure : 0x80000), 0xf7);
  }

  private publish(): void {
    this.emit({ temperatureC: this.temperatureC, pressureHpa: this.pressureHpa });
  }
}

export const MPU_INPUTS = [
  { key: "accelX", label: "Acceleration X", unit: "g", min: -16, max: 16, initial: 0, step: 0.01 },
  { key: "accelY", label: "Acceleration Y", unit: "g", min: -16, max: 16, initial: 0, step: 0.01 },
  { key: "accelZ", label: "Acceleration Z", unit: "g", min: -16, max: 16, initial: 1, step: 0.01 },
  { key: "gyroX", label: "Angular rate X", unit: "°/s", min: -2000, max: 2000, initial: 0, step: 1 },
  { key: "gyroY", label: "Angular rate Y", unit: "°/s", min: -2000, max: 2000, initial: 0, step: 1 },
  { key: "gyroZ", label: "Angular rate Z", unit: "°/s", min: -2000, max: 2000, initial: 0, step: 1 },
] as const;

export class Mpu6050 extends RegisterDevice {
  readonly kind = "mpu6050";
  private readonly initial: number[];
  private values: number[] = [];

  constructor(instance: PartInstance) {
    super(instance, parseI2CAddress(instance.props.address, 0x68) === 0x69 ? 0x69 : 0x68);
    this.initial = MPU_INPUTS.map((axis) => limit(instance.props[axis.key], axis.min, axis.max, axis.initial));
  }

  override reset(): void {
    this.values = [...this.initial];
    this.resetRegisters();
    this.publish();
  }

  onInput(key: string, value: number | boolean | string): void {
    const index = MPU_INPUTS.findIndex((axis) => axis.key === key);
    const axis = MPU_INPUTS[index];
    if (!axis) return;
    this.values[index] = limit(value, axis.min, axis.max, this.values[index]!);
    this.publish();
  }

  protected override beforeRead(): void {
    const awake = !(this.registers[0x6b]! & 0x40);
    const accelScale = 16384 >> ((this.registers[0x1c]! >> 3) & 3);
    const gyroScale = [131, 65.5, 32.8, 16.4][(this.registers[0x1b]! >> 3) & 3]!;
    const store = (register: number, sample: number) => {
      const raw = awake ? Math.round(limit(sample, -32768, 32767, 0)) : 0;
      this.registers.set([(raw >> 8) & 255, raw & 255], register);
    };
    for (let axis = 0; axis < 3; axis++) {
      store(0x3b + 2 * axis, this.values[axis]! * accelScale);
      store(0x43 + 2 * axis, this.values[axis + 3]! * gyroScale);
    }
    store(0x41, (25 - 36.53) * 340);
    this.registers[0x3a] = awake ? 1 : 0;
  }

  protected override writeRegister(register: number, value: number): void {
    if (register === 0x6b && value & 0x80) this.resetRegisters();
    else if (register < 0x3a || (register >= 0x6a && register < 0x72)) {
      super.writeRegister(register, value);
    }
  }

  private resetRegisters(): void {
    super.reset();
    this.registers[0x6b] = 0x40;
    this.registers[0x75] = 0x68;
  }

  private publish(): void {
    this.emit(Object.fromEntries(MPU_INPUTS.map((axis, i) => [axis.key, this.values[i]!])));
  }
}
