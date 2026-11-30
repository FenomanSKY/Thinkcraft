// [Diubah oleh Codex - 2026-11-29] Bus slave AVR TWI dengan validasi alamat I2C 7-bit.

import type { AVRTWI, TWIEventHandler } from "avr8js";

/**
 * Contract for any simulated I2C slave device attached to ArduinoUnoSim's hardware TWI bus (A4=SDA, A5=SCL).
 */
export interface I2CDevice {
  readonly id: string;
  /** 7-bit I2C slave address (0x08..0x77). */
  readonly i2cAddress: number;
  /** Return false if the part's SDA/SCL pins are not wired to the hardware I2C pins. */
  isI2CEnabled?(): boolean;
  /** Optional notification on START or REPEATED START. */
  i2cStart?(repeated: boolean): void;
  /** Called when the master addresses this slave. Return true to ACK, false to NACK. */
  i2cConnect(addr: number, write: boolean): boolean;
  /** Called when the master sends a data byte. Return true to ACK. */
  i2cWriteByte(value: number): boolean;
  /** Called when the master requests a data byte (`ack` = master sends ACK to read more bytes). */
  i2cReadByte(ack: boolean): number;
  /** Optional notification on STOP (or bus reset). */
  i2cStop?(): void;
}

/**
 * Reusable I2C bus adapter bridging avr8js `AVRTWI` events to registered `I2CDevice` slaves.
 */
export class I2CBus implements TWIEventHandler {
  private twi: AVRTWI | null = null;
  private readonly devices = new Set<I2CDevice>();
  private activeDevice: I2CDevice | null = null;

  attachTwi(twi: AVRTWI): void {
    this.twi = twi;
    this.activeDevice = null;
    twi.eventHandler = this;
  }

  register(device: I2CDevice): void {
    this.devices.add(device);
  }

  unregister(device: I2CDevice): void {
    this.devices.delete(device);
    if (this.activeDevice === device) {
      this.activeDevice = null;
    }
  }

  reset(): void {
    this.activeDevice = null;
  }

  getDevices(): I2CDevice[] {
    return Array.from(this.devices);
  }

  start(repeated: boolean): void {
    if (repeated && this.activeDevice) {
      this.activeDevice.i2cStart?.(true);
      this.activeDevice = null;
    }
    this.twi?.completeStart();
  }

  stop(): void {
    if (this.activeDevice) {
      this.activeDevice.i2cStop?.();
      this.activeDevice = null;
    }
    this.twi?.completeStop();
  }

  connectToSlave(addr: number, write: boolean): void {
    const targetAddr = addr & 0x7f;
    this.activeDevice = null;

    for (const dev of this.devices) {
      if ((dev.i2cAddress & 0x7f) !== targetAddr) continue;
      if (dev.isI2CEnabled && !dev.isI2CEnabled()) continue;
      const ack = dev.i2cConnect(targetAddr, write);
      if (ack) {
        this.activeDevice = dev;
        this.twi?.completeConnect(true);
        return;
      }
    }

    this.twi?.completeConnect(false);
  }

  writeByte(value: number): void {
    if (!this.activeDevice) {
      this.twi?.completeWrite(false);
      return;
    }
    const ack = this.activeDevice.i2cWriteByte(value & 0xff);
    this.twi?.completeWrite(ack);
  }

  readByte(ack: boolean): void {
    if (!this.activeDevice) {
      this.twi?.completeRead(0xff);
      return;
    }
    const val = this.activeDevice.i2cReadByte(ack) & 0xff;
    this.twi?.completeRead(val);
  }
}

/** Parse a numeric or hex string I2C address (e.g. 0x27, "0x3F", "39") with fallback. */
export function parseI2CAddress(raw: unknown, fallback: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Number.isInteger(raw) && raw >= 0x08 && raw <= 0x77 ? raw : fallback;
  }
  if (typeof raw === "string") {
    const s = raw.trim();
    const parsed = /^0x[0-9a-f]+$/i.test(s) ? parseInt(s, 16) : parseInt(s, 10);
    if (/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(s) && parsed >= 0x08 && parsed <= 0x77) {
      return parsed;
    }
  }
  return fallback;
}

/** Format a 7-bit I2C address as uppercase hex string (e.g. "0x27"). */
export function formatI2CAddress(addr: number): string {
  return `0x${(addr & 0x7f).toString(16).toUpperCase().padStart(2, "0")}`;
}
