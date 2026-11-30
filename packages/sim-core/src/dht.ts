// [Diubah oleh Codex - 2026-11-29] Sensor DHT11/DHT22 dengan frame single-wire pada siklus AVR.
import type { PartInstance, PinId } from "@rakit/shared";
import { isPinId } from "./pins.js";
import type { SimPart, SimPartHost } from "./parts.js";

type DhtKind = "dht11" | "dht22";
export const DHT_LIMITS = {
  dht11: { temperature: [0, 50], humidity: [20, 90], startUs: 18_000, precision: 1 },
  dht22: { temperature: [-40, 80], humidity: [0, 100], startUs: 1_000, precision: 0.1 },
} as const;

function clamp(raw: unknown, [min, max]: readonly [number, number], fallback: number): number {
  const value = typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
  return Math.min(max, Math.max(min, value));
}

export class DhtSensor implements SimPart {
  readonly id: string;
  readonly pin: PinId;
  private host: SimPartHost | null = null;
  private readonly initialTemp: number;
  private readonly initialHum: number;
  private temperatureC: number;
  private humidity: number;
  private startCycle: number | null = null;
  private transmitting = false;
  private cancelPulse: (() => void) | null = null;

  constructor(instance: PartInstance, readonly kind: DhtKind) {
    this.id = instance.id;
    if (!isPinId(instance.pins.data)) throw new Error(`${instance.id}.data requires a digital pin`);
    this.pin = instance.pins.data;
    const limits = DHT_LIMITS[kind];
    this.initialTemp = this.temperatureC = clamp(instance.props.temperatureC, limits.temperature, 25);
    this.initialHum = this.humidity = clamp(instance.props.humidity, limits.humidity, 50);
  }

  attach(host: SimPartHost): void {
    this.host = host;
    this.reset();
  }

  detach(): void {
    this.cancelPulse?.();
    this.transmitting = true;
    this.host?.setPinInput(this.pin, this.id, null);
    this.host = null;
  }

  reset(): void {
    this.cancelPulse?.();
    this.cancelPulse = null;
    this.startCycle = null;
    this.transmitting = true;
    this.temperatureC = this.initialTemp;
    this.humidity = this.initialHum;
    this.host?.setPinInput(this.pin, this.id, true);
    this.transmitting = false;
    this.emit();
  }

  onInput(key: string, value: number | boolean | string): void {
    if (typeof value !== "number") return;
    const limits = DHT_LIMITS[this.kind];
    if (key === "temperatureC") this.temperatureC = clamp(value, limits.temperature, this.temperatureC);
    else if (key === "humidity") this.humidity = clamp(value, limits.humidity, this.humidity);
    else return;
    this.emit();
  }

  onPinChange(pin: PinId, level: 0 | 1, cycles: number): void {
    const host = this.host;
    if (pin !== this.pin || !host || this.transmitting) return;
    if (level === 0) {
      this.startCycle = cycles;
      return;
    }
    if (this.startCycle === null) return;
    const durationUs = (cycles - this.startCycle) * 1_000_000 / host.clockFreqHz;
    this.startCycle = null;
    if (durationUs >= DHT_LIMITS[this.kind].startUs) this.reply(host);
  }

  private reply(host: SimPartHost): void {
    const humidity = Math.round(this.humidity * 10);
    const temperature = Math.round(Math.abs(this.temperatureC) * 10);
    const bytes = this.kind === "dht11"
      ? [Math.floor(humidity / 10), humidity % 10, Math.floor(temperature / 10), temperature % 10]
      : [humidity >> 8, humidity & 0xff, (temperature >> 8) | (this.temperatureC < 0 ? 0x80 : 0), temperature & 0xff];
    bytes.push(bytes.reduce((sum, byte) => sum + byte, 0) & 0xff);

    // Alternating HIGH/LOW intervals, starting from the released bus.
    const durations = [24, 80, 80];
    for (const byte of bytes) {
      for (let bit = 7; bit >= 0; bit--) durations.push(50, byte & (1 << bit) ? 70 : 26);
    }
    durations.push(50);

    this.transmitting = true;
    let edge = 0;
    const scheduleEdge = () => {
      const cycles = Math.round(durations[edge]! * host.clockFreqHz / 1_000_000);
      this.cancelPulse = host.scheduleCycles(cycles, () => {
        host.setPinInput(this.pin, this.id, edge % 2 === 1);
        edge += 1;
        if (edge < durations.length) scheduleEdge();
        else {
          this.cancelPulse = null;
          this.transmitting = false;
        }
      });
    };
    scheduleEdge();
  }

  private emit(): void {
    this.host?.emitPartState(this.id, { temperatureC: this.temperatureC, humidity: this.humidity });
  }
}
