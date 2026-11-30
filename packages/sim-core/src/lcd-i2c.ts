// [Diubah oleh Codex - 2026-11-29] Memperbaiki pemetaan DDRAM HD44780, scroll, dan perpindahan baris.

import type { PartInstance, PartKind, PinId } from "@rakit/shared";
import { formatI2CAddress, parseI2CAddress, type I2CDevice } from "./i2c-bus.js";
import { isPinId } from "./pins.js";
import type { SimPart, SimPartHost } from "./parts.js";

export interface LcdI2cOptions {
  id: string;
  sdaPin?: PinId;
  sclPin?: PinId;
  /** 7-bit I2C address of PCF8574 backpack (default 0x27; common alt 0x3F). */
  address?: number;
  /** Columns per row (default 16). */
  cols?: number;
  /** Number of rows (default 2). */
  rows?: number;
}

const PCF_RS = 0x01;
const PCF_RW = 0x02;
const PCF_EN = 0x04;
const PCF_BL = 0x08;

const ROW_OFFSETS_2 = [0x00, 0x40];
const ROW_OFFSETS_4 = [0x00, 0x40, 0x14, 0x54];

/** Map an HD44780 DDRAM character byte to a readable Unicode character. */
function decodeHd44780Char(code: number): string {
  const b = code & 0xff;
  if (b < 0x08) {
    // Custom CGRAM character slot 0..7: show subtle block glyph fallback when rendered as text
    return "█";
  }
  if (b === 0xdf) return "°";
  if (b === 0x7e) return "→";
  if (b === 0x7f) return "←";
  if (b === 0xe4) return "µ";
  if (b === 0xf4) return "Ω";
  if (b === 0xf7) return "π";
  if (b >= 0x20 && b <= 0x7d) {
    return String.fromCharCode(b);
  }
  return " ";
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

export class LcdI2c implements SimPart, I2CDevice {
  readonly id: string;
  readonly kind: PartKind = "lcd-i2c";
  readonly sdaPin: PinId;
  readonly sclPin: PinId;
  readonly i2cAddress: number;
  readonly cols: number;
  readonly rows: number;

  private host: SimPartHost | null = null;

  // PCF8574 latch state
  private portValue = 0;
  private prevEn = false;
  private enHighValue = 0;
  private backlight = false;

  // HD44780 controller state
  private fourBitMode = false;
  private expectLowNibble = false;
  private highNibble = 0;
  private displayOn = false;
  private cursorOn = false;
  private blinkOn = false;
  private increment = true;
  private shiftOnWrite = false;
  private scrollOffset = 0;
  private addrTarget: "ddram" | "cgram" = "ddram";
  private ddramAddr = 0;
  private cgramAddr = 0;
  private readonly ddram = new Uint8Array(128);
  private readonly cgram = new Uint8Array(64);

  private lastEmitSignature = "";

  constructor(options: LcdI2cOptions) {
    this.id = options.id;
    this.sdaPin = options.sdaPin ?? "A4";
    this.sclPin = options.sclPin ?? "A5";
    this.i2cAddress = parseI2CAddress(options.address, 0x27);
    this.cols = options.cols === 20 ? 20 : 16;
    this.rows = options.rows === 4 ? 4 : 2;
    this.ddram.fill(0x20);
  }

  static fromInstance(instance: PartInstance): LcdI2c {
    const sdaPin = findPin(instance.pins, ["sda", "SDA"]);
    const sclPin = findPin(instance.pins, ["scl", "SCL"]);
    if (!sdaPin || !sclPin) {
      throw new Error(`LcdI2c part "${instance.id}" requires pins.sda and pins.scl (typically A4 & A5)`);
    }
    return new LcdI2c({
      id: instance.id,
      sdaPin,
      sclPin,
      address: parseI2CAddress(instance.props.address ?? instance.props.i2cAddress, 0x27),
      cols: typeof instance.props.cols === "number" ? instance.props.cols : 16,
      rows: typeof instance.props.rows === "number" ? instance.props.rows : 2,
    });
  }

  isI2CEnabled(): boolean {
    return this.sdaPin === "A4" && this.sclPin === "A5";
  }

  isBacklightOn(): boolean {
    return this.backlight;
  }

  isDisplayOn(): boolean {
    return this.displayOn;
  }

  getLines(): string[] {
    const offsets = this.rows === 4 ? ROW_OFFSETS_4 : ROW_OFFSETS_2;
    const lines: string[] = [];
    for (let r = 0; r < this.rows; r++) {
      if (!this.displayOn) {
        lines.push(" ".repeat(this.cols));
        continue;
      }
      const base = offsets[r] ?? 0;
      let line = "";
      for (let c = 0; c < this.cols; c++) {
        const bank = base & 0x40;
        const addr = bank + ((base - bank + c + this.scrollOffset) % 40);
        const byte = this.ddram[addr] ?? 0x20;
        line += decodeHd44780Char(byte);
      }
      lines.push(line);
    }
    return lines;
  }

  getText(): string {
    return this.getLines().join("\n");
  }

  getCustomChar(slot: number): Uint8Array {
    const base = (slot & 0x07) * 8;
    return this.cgram.slice(base, base + 8);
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
    this.portValue = 0;
    this.prevEn = false;
    this.enHighValue = 0;
    this.backlight = false;

    this.fourBitMode = false;
    this.expectLowNibble = false;
    this.highNibble = 0;
    this.displayOn = false;
    this.cursorOn = false;
    this.blinkOn = false;
    this.increment = true;
    this.shiftOnWrite = false;
    this.scrollOffset = 0;
    this.addrTarget = "ddram";
    this.ddramAddr = 0;
    this.cgramAddr = 0;
    this.ddram.fill(0x20);
    this.cgram.fill(0);
    this.lastEmitSignature = "";
    this.emitState(true);
  }

  // ---------- I2CDevice ----------

  i2cConnect(addr: number, _write: boolean): boolean {
    return (addr & 0x7f) === (this.i2cAddress & 0x7f);
  }

  i2cWriteByte(value: number): boolean {
    const byte = value & 0xff;
    this.portValue = byte;

    const nextBl = (byte & PCF_BL) !== 0;
    const blChanged = nextBl !== this.backlight;
    this.backlight = nextBl;

    const en = (byte & PCF_EN) !== 0;
    if (en) {
      this.enHighValue = byte;
    }

    let stateMutated = blChanged;
    if (this.prevEn && !en) {
      // HD44780 latches control & data lines on EN falling edge
      const latched = this.enHighValue;
      const rw = (latched & PCF_RW) !== 0;
      if (!rw) {
        const rs = (latched & PCF_RS) !== 0;
        const nibble = latched & 0xf0;
        this.latchNibble(rs, nibble);
        stateMutated = true;
      }
    }
    this.prevEn = en;

    if (stateMutated) {
      this.emitState(false);
    }
    return true;
  }

  i2cReadByte(_ack: boolean): number {
    return this.portValue;
  }

  // ---------- HD44780 state machine ----------

  private latchNibble(rs: boolean, highBits: number): void {
    if (!this.fourBitMode) {
      if (!rs) {
        // Function set in 8-bit mode: 0x20 switches to 4-bit mode, 0x30 stays 8-bit
        if ((highBits & 0xe0) === 0x20) {
          if ((highBits & 0x10) === 0) {
            this.fourBitMode = true;
            this.expectLowNibble = false;
          }
          return;
        }
        this.executeCommand(highBits);
      } else {
        this.writeDataByte(highBits);
      }
      return;
    }

    if (!this.expectLowNibble) {
      this.highNibble = highBits & 0xf0;
      this.expectLowNibble = true;
    } else {
      const fullByte = this.highNibble | ((highBits >>> 4) & 0x0f);
      this.expectLowNibble = false;
      if (rs) {
        this.writeDataByte(fullByte);
      } else {
        this.executeCommand(fullByte);
      }
    }
  }

  private executeCommand(cmd: number): void {
    if (cmd === 0x01) {
      // Clear display
      this.ddram.fill(0x20);
      this.addrTarget = "ddram";
      this.ddramAddr = 0;
      this.scrollOffset = 0;
      this.increment = true;
      return;
    }

    if ((cmd & 0xfe) === 0x02) {
      // Return home
      this.addrTarget = "ddram";
      this.ddramAddr = 0;
      this.scrollOffset = 0;
      return;
    }

    if ((cmd & 0xfc) === 0x04) {
      // Entry mode set
      this.increment = (cmd & 0x02) !== 0;
      this.shiftOnWrite = (cmd & 0x01) !== 0;
      return;
    }

    if ((cmd & 0xf8) === 0x08) {
      // Display on/off control
      this.displayOn = (cmd & 0x04) !== 0;
      this.cursorOn = (cmd & 0x02) !== 0;
      this.blinkOn = (cmd & 0x01) !== 0;
      return;
    }

    if ((cmd & 0xf0) === 0x10) {
      // Cursor or display shift
      const shiftDisplay = (cmd & 0x08) !== 0;
      const shiftRight = (cmd & 0x04) !== 0;
      if (shiftDisplay) {
        this.scrollOffset = (this.scrollOffset + (shiftRight ? -1 : 1) + 40) % 40;
      } else {
        this.advanceDdram(shiftRight ? 1 : -1);
      }
      return;
    }

    if ((cmd & 0xe0) === 0x20) {
      // Function set: DL=1 (bit 4) returns to 8-bit mode (clean resync on re-init)
      if ((cmd & 0x10) !== 0) {
        this.fourBitMode = false;
        this.expectLowNibble = false;
      } else {
        this.fourBitMode = true;
      }
      return;
    }

    if ((cmd & 0xc0) === 0x40) {
      // Set CGRAM address
      this.addrTarget = "cgram";
      this.cgramAddr = cmd & 0x3f;
      return;
    }

    if ((cmd & 0x80) === 0x80) {
      // Set DDRAM address
      this.addrTarget = "ddram";
      this.ddramAddr = cmd & 0x7f;
    }
  }

  private writeDataByte(byte: number): void {
    if (this.addrTarget === "cgram") {
      this.cgram[this.cgramAddr & 0x3f] = byte & 0xff;
      this.cgramAddr = (this.cgramAddr + 1) & 0x3f;
      return;
    }

    this.ddram[this.ddramAddr & 0x7f] = byte & 0xff;
    this.advanceDdram(this.increment ? 1 : -1);
    if (this.shiftOnWrite) {
      this.scrollOffset = (this.scrollOffset + (this.increment ? 1 : -1) + 40) % 40;
    }
  }

  private advanceDdram(delta: 1 | -1): void {
    // DDRAM contains two consecutive 40-character banks separated by an address gap.
    const index = this.ddramAddr >= 0x40 ? this.ddramAddr - 0x40 + 40 : this.ddramAddr;
    const next = (index + delta + 80) % 80;
    this.ddramAddr = next < 40 ? next : next - 40 + 0x40;
  }

  private getCursorRowCol(): { row: number; col: number } {
    if (this.rows === 4) {
      if (this.ddramAddr >= 0x54) return { row: 3, col: Math.min(this.cols - 1, this.ddramAddr - 0x54) };
      if (this.ddramAddr >= 0x40) return { row: 1, col: Math.min(this.cols - 1, this.ddramAddr - 0x40) };
      if (this.ddramAddr >= 0x14) return { row: 2, col: Math.min(this.cols - 1, this.ddramAddr - 0x14) };
      return { row: 0, col: Math.min(this.cols - 1, this.ddramAddr) };
    }
    if (this.ddramAddr >= 0x40) {
      return { row: 1, col: ((this.ddramAddr - 0x40 - this.scrollOffset) % 40 + 40) % 40 };
    }
    return { row: 0, col: ((this.ddramAddr - this.scrollOffset) % 40 + 40) % 40 };
  }

  private emitState(force: boolean): void {
    if (!this.host) return;
    const lines = this.getLines();
    const { row, col } = this.getCursorRowCol();
    const text = lines.join("\n");
    const sig = `${text}|${this.backlight ? 1 : 0}|${this.displayOn ? 1 : 0}|${this.cursorOn ? 1 : 0}|${this.blinkOn ? 1 : 0}|${row},${col}`;
    if (!force && sig === this.lastEmitSignature) return;
    this.lastEmitSignature = sig;

    const payload: Record<string, number | boolean | string> = {
      line0: lines[0] ?? "",
      line1: lines[1] ?? "",
      text,
      backlight: this.backlight,
      displayOn: this.displayOn,
      cursorOn: this.cursorOn,
      blinkOn: this.blinkOn,
      cursorRow: row,
      cursorCol: col,
      address: formatI2CAddress(this.i2cAddress),
    };
    if (this.rows === 4) {
      payload.line2 = lines[2] ?? "";
      payload.line3 = lines[3] ?? "";
    }
    this.host.emitPartState(this.id, payload);
  }
}
