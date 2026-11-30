// [Diubah oleh Codex - 2026-11-29] DS18B20 dengan pulsa 1-Wire, ROM Search, CRC, dan konversi temperatur.
import type { PartInstance, PinId } from "@rakit/shared";
import { isPinId } from "./pins.js";
import type { SimPart, SimPartHost } from "./parts.js";

export const DS18B20_TEMPERATURE = { min: -55, max: 125, step: 0.0625, initial: 25 };

function temperature(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(DS18B20_TEMPERATURE.max, Math.max(DS18B20_TEMPERATURE.min, value));
}

function crc8(bytes: number[]): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >> 1) ^ (crc & 1 ? 0x8c : 0);
  }
  return crc;
}

type Mode = "rom" | "function" | "match" | "search" | "scratchpad" | "convert" | "idle";

export class Ds18b20 implements SimPart {
  readonly id: string;
  readonly kind = "ds18b20";
  readonly pin: PinId;
  private readonly rom: number[];
  private readonly initialTemperature: number;
  private host: SimPartHost | null = null;
  private mode: Mode = "idle";
  private pulling = false;
  private cancelPulse: (() => void) | null = null;
  private lowAt: number | null = null;
  private readBits: number[] = [];
  private inputByte = 0;
  private inputBits = 0;
  private payload: number[] = [];
  private searchSlot = 0;
  private temperatureC = 25;
  private raw = 85 * 16;
  private conversion: { end: number; raw: number } | null = null;
  private highAlarm = 75;
  private lowAlarm = 70;
  private config = 0x7f;

  constructor(instance: PartInstance) {
    this.id = instance.id;
    if (!isPinId(instance.pins.data)) throw new Error(`${instance.id}.data requires an Uno pin`);
    this.pin = instance.pins.data;
    this.initialTemperature = temperature(instance.props.temperatureC, DS18B20_TEMPERATURE.initial);
    let serial = 2166136261;
    for (const letter of this.id) serial = Math.imul(serial ^ letter.charCodeAt(0), 16777619);
    this.rom = [0x28, serial & 0xff, (serial >>> 8) & 0xff, (serial >>> 16) & 0xff, serial >>> 24, 0, 0];
    this.rom.push(crc8(this.rom));
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.cancelPulse?.();
    this.cancelPulse = null;
    this.pulling = true;
    this.host?.setPinInput(this.pin, this.id, null);
    this.host = null;
  }

  reset(): void {
    this.cancelPulse?.();
    this.cancelPulse = null;
    this.clearTransaction("idle");
    this.lowAt = null;
    this.conversion = null;
    this.raw = 85 * 16;
    this.highAlarm = 75;
    this.lowAlarm = 70;
    this.config = 0x7f;
    this.temperatureC = this.initialTemperature;
    this.pulling = true;
    this.host?.setPinInput(this.pin, this.id, true);
    this.pulling = false;
    this.emit();
  }

  onInput(key: string, value: number | boolean | string): void {
    if (key !== "temperatureC") return;
    this.temperatureC = temperature(value, this.temperatureC);
    this.emit();
  }

  onPinChange(pin: PinId, level: 0 | 1, cycles: number): void {
    const host = this.host;
    if (pin !== this.pin || !host || this.pulling) return;
    if (!level) {
      this.lowAt = cycles;
      return;
    }
    if (this.lowAt === null) return;
    const durationUs = (cycles - this.lowAt) * 1_000_000 / host.clockFreqHz;
    this.lowAt = null;
    if (durationUs >= 440) {
      this.clearTransaction("rom");
      this.pulse(28, 120);
      return;
    }
    if (durationUs > 125) return;
    const bit = durationUs < 40 ? 1 : 0;
    if (this.readBits.length > 0) {
      this.sendBit(this.readBits.shift()!);
      return;
    }
    switch (this.mode) {
      case "convert":
        this.onTick(cycles);
        this.sendBit(this.conversion ? 0 : 1);
        return;
      case "search":
        this.search(bit);
        return;
      case "idle":
        return;
      default:
        this.inputByte |= bit << this.inputBits++;
        if (this.inputBits === 8) {
          const byte = this.inputByte;
          this.inputByte = 0;
          this.inputBits = 0;
          this.receive(byte, cycles);
        }
    }
  }

  onTick(cycles: number): void {
    if (!this.conversion || cycles < this.conversion.end) return;
    this.raw = this.conversion.raw;
    this.conversion = null;
    this.emit();
  }

  private clearTransaction(mode: Mode): void {
    this.mode = mode;
    this.inputBits = this.inputByte = this.searchSlot = 0;
    this.readBits = [];
    this.payload = [];
  }

  private search(selection: number): void {
    const index = Math.floor(this.searchSlot / 3);
    const bit = (this.rom[index >> 3]! >> (index % 8)) & 1;
    const slot = this.searchSlot++ % 3;
    if (slot === 0) this.sendBit(bit);
    else if (slot === 1) this.sendBit(bit ^ 1);
    else if (selection !== bit) this.clearTransaction("idle");
    else if (index === 63) this.clearTransaction("function");
  }

  private receive(byte: number, cycles: number): void {
    if (this.mode === "rom") {
      if (byte === 0xcc) this.clearTransaction("function");
      else if (byte === 0x55) this.clearTransaction("match");
      else if (byte === 0xf0) this.clearTransaction("search");
      else if (byte === 0x33) this.queue(this.rom);
      else this.clearTransaction("idle");
      return;
    }
    if (this.mode === "match") {
      if (byte !== this.rom[this.payload.length]) this.clearTransaction("idle");
      else if (this.payload.push(byte) === 8) this.clearTransaction("function");
      return;
    }
    if (this.mode === "scratchpad") {
      if (this.payload.push(byte) === 3) {
        this.highAlarm = this.payload[0]!;
        this.lowAlarm = this.payload[1]!;
        this.config = 0x1f | (byte & 0x60);
        this.clearTransaction("idle");
      }
      return;
    }
    this.onTick(cycles);
    switch (byte) {
      case 0x44: {
        const resolution = (this.config >> 5) & 3;
        const clock = this.host!.clockFreqHz;
        const raw = Math.round(this.temperatureC * 16) & ~((1 << (3 - resolution)) - 1);
        this.conversion = { end: cycles + Math.round(clock * 0.75 / (1 << (3 - resolution))), raw };
        this.clearTransaction("convert");
        this.emit();
        break;
      }
      case 0xbe: {
        const scratch = [this.raw & 0xff, (this.raw >> 8) & 0xff, this.highAlarm, this.lowAlarm, this.config, 0xff, 0x0c, 0x10];
        this.queue([...scratch, crc8(scratch)]);
        break;
      }
      case 0x4e:
        this.clearTransaction("scratchpad");
        break;
      case 0xb4:
        this.queue([0xff]);
        break;
      default:
        this.clearTransaction("idle");
    }
  }

  private queue(bytes: number[]): void {
    this.clearTransaction("idle");
    this.readBits = bytes.flatMap((byte) => Array.from({ length: 8 }, (_, bit) => (byte >> bit) & 1));
  }

  private sendBit(bit: number): void {
    if (!bit) this.pulse(1, 42);
  }

  private pulse(delayUs: number, lowUs: number): void {
    const host = this.host;
    if (!host) return;
    const schedule = (us: number, fn: () => void) => host.scheduleCycles(Math.round(us * host.clockFreqHz / 1_000_000), fn);
    this.pulling = true;
    this.cancelPulse = schedule(delayUs, () => {
      host.setPinInput(this.pin, this.id, false);
      this.cancelPulse = schedule(lowUs, () => {
        host.setPinInput(this.pin, this.id, true);
        this.cancelPulse = null;
        this.pulling = false;
      });
    });
  }

  private emit(): void {
    this.host?.emitPartState(this.id, { temperatureC: this.temperatureC, lastReadingC: this.raw / 16, converting: this.conversion !== null });
  }
}
