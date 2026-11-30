// [Diubah oleh Codex - 2026-11-29] Decoder GPIO TM1637 dan WS2812B berbasis siklus CPU.
import type { PartInstance, PinId } from "@rakit/shared";
import { isPinId } from "./pins.js";
import type { SimPart, SimPartHost } from "./parts.js";

const hex = (value: number) => value.toString(16).padStart(2, "0");

export class Tm1637 implements SimPart {
  readonly id: string;
  readonly kind = "tm1637";
  private readonly clk: PinId;
  private readonly dio: PinId;
  private host: SimPartHost | null = null;
  private active = false;
  private dataByte = 0;
  private bit = 0;
  private ack: "idle" | "pending" | "held" | "clocked" = "idle";
  private writing = false;
  private address = 0;
  private autoIncrement = true;
  private displayOn = false;
  private brightness = 0;
  private dirty = true;
  private readonly digits = new Uint8Array(4);

  constructor(instance: PartInstance) {
    this.id = instance.id;
    if (!isPinId(instance.pins.clk) || !isPinId(instance.pins.dio)) throw new Error(`${instance.id} requires CLK and DIO`);
    this.clk = instance.pins.clk;
    this.dio = instance.pins.dio;
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    const host = this.host;
    this.host = null;
    host?.setPinInput(this.clk, this.id, null);
    host?.setPinInput(this.dio, this.id, null);
  }

  reset(): void {
    this.active = this.writing = false;
    this.dataByte = this.bit = this.address = this.brightness = 0;
    this.ack = "idle";
    this.autoIncrement = true;
    this.displayOn = false;
    this.digits.fill(0);
    this.host?.setPinInput(this.clk, this.id, true);
    this.host?.setPinInput(this.dio, this.id, true);
    this.dirty = true;
  }

  onPinChange(pin: PinId, level: 0 | 1): void {
    const host = this.host;
    if (!host) return;
    if (pin === this.dio) {
      if (this.ack === "idle" && host.getPinLevel(this.clk)) {
        this.active = level === 0;
        this.dataByte = this.bit = 0;
        this.writing = false;
      }
      return;
    }
    if (pin !== this.clk || !this.active) return;

    if (level) {
      if (this.ack === "held") this.ack = "clocked";
      else if (this.ack === "idle") {
        this.dataByte |= host.getPinLevel(this.dio) << this.bit++;
        if (this.bit === 8) {
          this.receive(this.dataByte);
          this.ack = "pending";
        }
      }
    } else if (this.ack === "pending") {
      this.ack = "held";
      host.setPinInput(this.dio, this.id, false);
    } else if (this.ack === "clocked") {
      this.ack = "idle";
      this.dataByte = this.bit = 0;
      host.setPinInput(this.dio, this.id, true);
    }
  }

  onTick(): void {
    if (!this.dirty || !this.host) return;
    this.dirty = false;
    this.host.emitPartState(this.id, {
      displayOn: this.displayOn, brightness: this.brightness,
      digits: Array.from(this.digits, hex).join(""),
    });
  }

  private receive(byte: number): void {
    if (this.writing) {
      if (this.address < 4 && this.digits[this.address] !== byte) {
        this.digits[this.address] = byte;
        this.dirty = true;
      }
      if (this.autoIncrement) this.address = (this.address + 1) % 6;
    } else if ((byte & 0xf0) === 0x40) {
      this.autoIncrement = !(byte & 4);
    } else if ((byte & 0xf8) === 0xc0) {
      this.address = byte & 7;
      this.writing = true;
    } else if ((byte & 0xf0) === 0x80) {
      this.displayOn = Boolean(byte & 8);
      this.brightness = byte & 7;
      this.dirty = true;
    }
  }
}

export const WS2812_MAX_PIXELS = 64;
const RESET_US = 50;

export class Ws2812Strip implements SimPart {
  readonly id: string;
  readonly kind = "ws2812";
  private readonly pin: PinId;
  private readonly pixelCount: number;
  private host: SimPartHost | null = null;
  private readonly buffer: Uint8Array;
  private readonly pixels: Uint8Array;
  private rise: number | null = null;
  private fall: number | null = null;
  private bits = 0;
  private invalid = false;

  constructor(instance: PartInstance) {
    this.id = instance.id;
    if (!isPinId(instance.pins.data)) throw new Error(`${instance.id}.data requires an Uno pin`);
    this.pin = instance.pins.data;
    const count = instance.props.pixels;
    this.pixelCount = typeof count === "number" && Number.isFinite(count)
      ? Math.max(1, Math.min(WS2812_MAX_PIXELS, Math.round(count))) : 8;
    this.buffer = new Uint8Array(3 * this.pixelCount);
    this.pixels = new Uint8Array(this.buffer.length);
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.host = null;
  }

  reset(): void {
    this.rise = this.fall = null;
    this.bits = 0;
    this.invalid = false;
    this.buffer.fill(0);
    this.pixels.fill(0);
    this.emit();
  }

  onPinChange(pin: PinId, level: 0 | 1, cycles: number): void {
    const host = this.host;
    if (pin !== this.pin || !host) return;
    const cyclesPerUs = host.clockFreqHz / 1_000_000;
    if (level) {
      if (this.fall !== null && cycles - this.fall >= RESET_US * cyclesPerUs) this.latch();
      else if (this.rise !== null) {
        const period = (cycles - this.rise) / cyclesPerUs;
        if (period < 0.85 || period > 1.8) this.invalid = true;
      }
      this.rise = cycles;
      this.fall = null;
      return;
    }
    if (this.rise === null) return;
    this.fall = cycles;
    const high = (cycles - this.rise) / cyclesPerUs;
    if (high < 0.15 || high > 1.1 || (high > 0.52 && high < 0.57)) this.invalid = true;
    const index = this.bits >> 3;
    if (index < this.buffer.length) this.buffer[index] = (this.buffer[index]! << 1) | Number(high >= 0.57);
    this.bits += 1;
  }

  onTick(cycles: number): void {
    if (this.fall !== null && this.host && cycles - this.fall >= RESET_US * this.host.clockFreqHz / 1_000_000) this.latch();
  }

  private latch(): void {
    if (!this.invalid && this.bits > 0 && this.bits % 24 === 0) {
      const size = Math.min(this.bits >> 3, this.pixels.length);
      const fresh = this.buffer.subarray(0, size);
      if (fresh.some((byte, i) => byte !== this.pixels[i])) {
        this.pixels.set(fresh);
        this.emit();
      }
    }
    this.rise = this.fall = null;
    this.buffer.fill(0);
    this.bits = 0;
    this.invalid = false;
  }

  private emit(): void {
    const colors = Array.from({ length: this.pixelCount }, (_, i) => {
      const start = 3 * i;
      return hex(this.pixels[start + 1]!) + hex(this.pixels[start]!) + hex(this.pixels[start + 2]!);
    }).join("");
    this.host?.emitPartState(this.id, { colors, pixels: this.pixelCount });
  }
}
