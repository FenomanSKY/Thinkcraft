// [Diubah oleh Codex - 2026-11-29] SSD1306 128×64 dengan GDDRAM dan pengalamatan melalui AVR TWI.
import type { PartInstance } from "@rakit/shared";
import { formatI2CAddress, parseI2CAddress, type I2CDevice } from "./i2c-bus.js";
import type { SimPart, SimPartHost } from "./parts.js";

const WIDTH = 128;
const PAGES = 8;
const BYTE_HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));
const PARAMETER_COUNT: Readonly<Record<number, number>> = {
  0x20: 1, 0x21: 2, 0x22: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2a: 5,
  0x81: 1, 0x8d: 1, 0xa3: 2, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1,
};

export class Ssd1306 implements SimPart, I2CDevice {
  readonly id: string;
  readonly kind = "ssd1306";
  readonly i2cAddress: number;
  private readonly connected: boolean;
  private readonly ram = new Uint8Array(WIDTH * PAGES);
  private host: SimPartHost | null = null;
  private command: { code: number; count: number; params: number[] } | null = null;
  private controlByte = true;
  private singleByte = false;
  private dataMode = false;
  private addressingMode = 2;
  private column = 0;
  private columnStart = 0;
  private columnEnd = WIDTH - 1;
  private page = 0;
  private pageStart = 0;
  private pageEnd = PAGES - 1;
  private flipX = true;
  private flipY = true;
  private line = 0;
  private offset = 0;
  private displayOn = false;
  private inverse = false;
  private allOn = false;
  private dirty = true;

  constructor(instance: PartInstance) {
    this.id = instance.id;
    this.i2cAddress = parseI2CAddress(instance.props.address, 0x3c) === 0x3d ? 0x3d : 0x3c;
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
    this.ram.fill(0);
    this.command = null;
    this.controlByte = true;
    this.singleByte = this.dataMode = false;
    this.addressingMode = 2;
    this.column = this.columnStart = this.page = this.pageStart = 0;
    this.columnEnd = WIDTH - 1;
    this.pageEnd = PAGES - 1;
    this.flipX = this.flipY = true;
    this.offset = this.line = 0;
    this.displayOn = this.inverse = this.allOn = false;
    this.dirty = true;
  }

  isI2CEnabled(): boolean {
    return this.connected;
  }

  i2cConnect(_address: number, write: boolean): boolean {
    this.controlByte = true;
    return write;
  }

  i2cReadByte(): number {
    return 0xff;
  }

  i2cWriteByte(byte: number): boolean {
    if (this.controlByte) {
      this.singleByte = Boolean(byte & 0x80);
      this.dataMode = Boolean(byte & 0x40);
      this.controlByte = false;
      return true;
    }
    if (this.dataMode) this.writeRam(byte);
    else this.writeCommand(byte);
    this.controlByte = this.singleByte;
    return true;
  }

  onTick(): void {
    if (!this.dirty || !this.host) return;
    this.dirty = false;
    const framebuffer = Array.from(this.ram, (byte) => BYTE_HEX[byte]!).join("");
    this.host.emitPartState(this.id, {
      address: formatI2CAddress(this.i2cAddress), framebuffer, displayOn: this.displayOn,
      inverse: this.inverse, allOn: this.allOn, flipX: this.flipX, flipY: this.flipY,
      startLine: (this.line - this.offset + 64) % 64,
    });
  }

  private writeRam(byte: number): void {
    const index = this.page * WIDTH + this.column;
    if (this.ram[index] !== byte) {
      this.ram[index] = byte;
      this.dirty = true;
    }
    switch (this.addressingMode) {
      case 0:
        if (++this.column > this.columnEnd) {
          this.column = this.columnStart;
          if (++this.page > this.pageEnd) this.page = this.pageStart;
        }
        break;
      case 1:
        if (++this.page > this.pageEnd) {
          this.page = this.pageStart;
          if (++this.column > this.columnEnd) this.column = this.columnStart;
        }
        break;
      default:
        this.column = (this.column + 1) % WIDTH;
    }
  }

  private writeCommand(byte: number): void {
    if (this.command) {
      const command = this.command;
      command.params.push(byte);
      if (command.params.length === command.count) {
        this.applyCommand(command.code, command.params);
        this.command = null;
      }
      return;
    }
    const count = PARAMETER_COUNT[byte] ?? 0;
    if (count) this.command = { code: byte, count, params: [] };
    else this.applyCommand(byte, []);
  }

  private applyCommand(code: number, [first = 0, second = 0]: number[]): void {
    switch (code) {
      case 0x20:
        if ((first & 3) < 3) this.addressingMode = first & 3;
        break;
      case 0x21:
        this.column = this.columnStart = first & 127;
        this.columnEnd = Math.max(this.columnStart, second & 127);
        break;
      case 0x22:
        this.page = this.pageStart = first & 7;
        this.pageEnd = Math.max(this.pageStart, second & 7);
        break;
      case 0x8d:
      case 0x81:
      case 0xa8:
      case 0xd5:
      case 0xd9:
      case 0xda:
      case 0xdb:
      case 0xa3:
        break;
      case 0xd3:
        this.offset = first & 63;
        this.dirty = true;
        break;
      case 0xa0:
      case 0xa1:
        this.flipX = code === 0xa0;
        this.dirty = true;
        break;
      case 0xc0:
      case 0xc8:
        this.flipY = code === 0xc0;
        this.dirty = true;
        break;
      case 0xae:
      case 0xaf:
        this.displayOn = code === 0xaf;
        this.dirty = true;
        break;
      case 0xa4:
      case 0xa5:
        this.allOn = code === 0xa5;
        this.dirty = true;
        break;
      case 0xa6:
      case 0xa7:
        this.inverse = code === 0xa7;
        this.dirty = true;
        break;
      default:
        if (code <= 0x0f) this.column = (this.column & 0x70) | code;
        else if (code >= 0x10 && code <= 0x1f) this.column = (this.column & 0x0f) | ((code & 7) << 4);
        else if (code >= 0xb0 && code <= 0xb7) this.page = code & 7;
        else if (code >= 0x40 && code <= 0x7f) {
          this.line = code & 63;
          this.dirty = true;
        }
    }
  }
}
