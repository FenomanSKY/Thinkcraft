// [Diubah oleh Gemini - 2026-12-12] Dukung slow-motion hingga 0.05x dan perintah single-step deterministik ("step") untuk inspeksi frame-by-frame.
// [Diubah oleh Codex - 2026-11-29] Integrasi AVR TWI dan pembacaan duty PWM saat timer melepas pin.
// [Diubah oleh Codex - 2026-11-29] Instalasi AVR TWI dan registrasi slave I2C saat MCU dibangun ulang.

import {
  AVRADC,
  AVREEPROM,
  AVRIOPort,
  AVRTimer,
  AVRTWI,
  AVRUSART,
  CPU,
  EEPROMMemoryBackend,
  PinState,
  adcConfig,
  avrInstruction,
  eepromConfig,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
  twiConfig,
} from "avr8js";
import type { PartInstance, PinId, SimCommand, SimEvent, SimState } from "@rakit/shared";
import { ATMEGA328P_FLASH_BYTES, parseIntelHex } from "./intel-hex.js";
import { ALL_UNO_PINS, PORT_BIT_TO_PIN, getPinInfo, type PortName } from "./pins.js";
import { createPartFromInstance, type SimPart, type SimPartHost } from "./parts.js";
import { I2CBus } from "./i2c-bus.js";
import { PwmTracker } from "./pwm-tracker.js";

export const ARDUINO_UNO_CLOCK_HZ = 16_000_000;
export const ARDUINO_UNO_SRAM_BYTES = 2048;
export const DEFAULT_BATCH_INTERVAL_MS = 16; // ~60 Hz UI update cap
export const MIN_SPEED_MULTIPLIER = 0.05;
export const MAX_SPEED_MULTIPLIER = 4;

export interface ArduinoUnoSimOptions {
  /** CPU clock frequency in Hz. Default: 16_000_000 (16 MHz). */
  clockFreqHz?: number;
  /** Event batch flush interval in ms (~16 ms = max ~60 batches/sec). */
  batchIntervalMs?: number;
  /** Initial parts attached to the board. */
  parts?: (SimPart | PartInstance)[];
}

export type SimEventListener = (event: SimEvent) => void;
export type SimBatchListener = (events: SimEvent[]) => void;

const HIGH_FREQ_PIN_THRESHOLD_PER_BATCH = 6;
const MAX_WALL_SLICE_MS = 12; // Keep worker responsive during real-time loop
const MAX_WALL_ELAPSED_MS = 100; // Clamp after tab suspension

// [Diubah oleh Claude - 2026-11-29] Zero-delay continuation that is not clamped like nested setTimeout(0) (>= 4 ms):
// setImmediate in Node, a MessageChannel in browsers and workers.
const yieldNow: (fn: () => void) => void = (() => {
  const g = globalThis as { setImmediate?: (fn: () => void) => unknown };
  if (typeof g.setImmediate === "function") return (fn) => { g.setImmediate!(fn); };
  if (typeof MessageChannel === "function") {
    const queue: Array<() => void> = [];
    const channel = new MessageChannel();
    channel.port1.onmessage = () => queue.shift()?.();
    return (fn) => { queue.push(fn); channel.port2.postMessage(0); };
  }
  return (fn) => { setTimeout(fn, 0); };
})();

interface ScheduledCycleEvent {
  fireAt: number;
  callback: () => void;
  cancelled: boolean;
}

export class ArduinoUnoSim {
  readonly clockFreqHz: number;
  readonly batchIntervalMs: number;

  private cpu!: CPU;
  private portB!: AVRIOPort;
  private portC!: AVRIOPort;
  private portD!: AVRIOPort;
  private timer0!: AVRTimer;
  private timer1!: AVRTimer;
  private timer2!: AVRTimer;
  private usart0!: AVRUSART;
  private adc!: AVRADC;
  private eeprom!: AVREEPROM;

  private loadedProgram: Uint8Array | null = null;
  private state: SimState = "idle";
  private speedMultiplier = 1;
  private realTimeFactor = 0;

  private readonly pwmTracker: PwmTracker;
  private readonly pinLevels = new Map<PinId, 0 | 1>();
  private readonly externalPinDrives = new Map<PinId, Map<string, boolean>>();
  private readonly adcVoltages = new Float64Array(6);

  private readonly parts = new Map<string, SimPart>();
  private readonly partHost: SimPartHost;
  private readonly i2cBus = new I2CBus();

  private readonly eventListeners = new Set<SimEventListener>();
  private readonly batchListeners = new Set<SimBatchListener>();

  // Serial RX queue (Host -> Arduino) & TX byte buffer (Arduino -> Host)
  private readonly serialRxQueue: number[] = [];
  private serialRxHead = 0;
  private serialTxBytes: number[] = [];
  private readonly textEncoder = new TextEncoder();
  private textDecoder = new TextDecoder("utf-8", { fatal: false });

  // Pending event batch accumulators
  private pendingStates: Extract<SimEvent, { type: "state" }>[] = [];
  private pendingPinEvents = new Map<PinId, Extract<SimEvent, { type: "pin" }>[]>();
  private pendingPinOrder: PinId[] = [];
  private pendingPartStates = new Map<string, Record<string, number | boolean | string>>();
  private pendingTimeDirty = false;

  // Real-time scheduler state
  private loopTimer: ReturnType<typeof setTimeout> | null = null;
  private loopYieldPending = false;
  private loopGeneration = 0;
  private lastWallTimeMs = 0;
  private cycleDebt = 0;

  // Temporary collector during synchronous runFor()
  private runCollector: SimEvent[] | null = null;

  // Cycle-accurate event scheduler for parts (HX711, TCS3200, HC-SR04, Solenoid)
  private scheduledEvents: ScheduledCycleEvent[] = [];
  private nextScheduledCycle = Number.POSITIVE_INFINITY;

  constructor(options: ArduinoUnoSimOptions = {}) {
    this.clockFreqHz = options.clockFreqHz ?? ARDUINO_UNO_CLOCK_HZ;
    this.batchIntervalMs = Math.max(4, options.batchIntervalMs ?? DEFAULT_BATCH_INTERVAL_MS);
    this.pwmTracker = new PwmTracker(this.clockFreqHz);

    for (const pin of ALL_UNO_PINS) {
      this.pinLevels.set(pin, 0);
      this.externalPinDrives.set(pin, new Map());
    }

    this.partHost = {
      clockFreqHz: this.clockFreqHz,
      getCycles: () => this.cpu.cycles,
      getSimTimeMs: () => this.getSimTimeMs(),
      getPinLevel: (pin) => this.getPinLevel(pin),
      getPinPwmDuty: (pin) => this.getPartOutputDuty(pin),
      setPinInput: (pin, sourceId, level) => this.setPinInput(pin, level, sourceId),
      setAdcVoltage: (pin, voltage) => this.setAdcVoltage(pin, voltage),
      emitPartState: (partId, partState) => this.queuePartState(partId, partState),
      scheduleCycles: (delayCycles, callback) => this.scheduleCycles(delayCycles, callback),
      registerI2CDevice: (device) => this.i2cBus.register(device),
      unregisterI2CDevice: (device) => this.i2cBus.unregister(device),
    };

    this.rebuildMcu();

    if (options.parts) {
      this.setParts(options.parts);
    }
  }

  // ---------- Public API (SimCommand / SimEvent contract) ----------

  send(cmd: SimCommand): void {
    switch (cmd.type) {
      case "load": {
        this.stopRealTimeLoop();
        try {
          const parsed = parseIntelHex(cmd.hex, ATMEGA328P_FLASH_BYTES);
          this.loadedProgram = new Uint8Array(parsed.bytes);
          this.rebuildMcu();
          this.setState("idle");
          this.pendingTimeDirty = true;
          this.flushEvents();
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.setState("error", message);
          this.flushEvents();
        }
        break;
      }

      case "start": {
        if (!this.loadedProgram) {
          this.setState("error", "No HEX program loaded");
          this.flushEvents();
          return;
        }
        if (this.state === "running") {
          return;
        }
        if (this.state === "stopped" || this.state === "error") {
          this.rebuildMcu();
        }
        this.setState("running");
        this.flushEvents();
        this.startRealTimeLoop();
        break;
      }

      case "pause": {
        if (this.state !== "running") {
          return;
        }
        this.stopRealTimeLoop();
        this.realTimeFactor = 0;
        this.setState("paused");
        this.pendingTimeDirty = true;
        this.flushEvents();
        break;
      }

      case "step": {
        if (!this.loadedProgram) {
          this.setState("error", "No HEX program loaded");
          this.flushEvents();
          return;
        }
        this.stopRealTimeLoop();
        if (this.state === "stopped" || this.state === "error") {
          this.rebuildMcu();
        }
        if (this.state !== "paused") {
          this.setState("paused");
        }
        const rawMs = typeof cmd.ms === "number" && Number.isFinite(cmd.ms) ? cmd.ms : 20;
        const stepMs = Math.max(1, Math.min(500, rawMs));
        const stepCycles = Math.max(1, Math.round((stepMs / 1000) * this.clockFreqHz));
        this.stepUntilCycle(this.cpu.cycles + stepCycles);
        this.realTimeFactor = 0;
        this.pendingTimeDirty = true;
        this.flushEvents();
        break;
      }

      case "reset": {
        const wasRunning = this.state === "running";
        this.stopRealTimeLoop();
        this.rebuildMcu();
        this.realTimeFactor = 0;
        this.pendingTimeDirty = true;
        if (wasRunning && this.loadedProgram) {
          this.setState("running");
          this.flushEvents();
          this.startRealTimeLoop();
        } else {
          this.setState("idle");
          this.flushEvents();
        }
        break;
      }

      case "stop": {
        this.stopRealTimeLoop();
        this.rebuildMcu();
        this.realTimeFactor = 0;
        this.setState("stopped");
        this.pendingTimeDirty = true;
        this.flushEvents();
        break;
      }

      case "setSpeed": {
        const mult = Number.isFinite(cmd.multiplier) ? cmd.multiplier : 1;
        this.speedMultiplier = Math.max(MIN_SPEED_MULTIPLIER, Math.min(MAX_SPEED_MULTIPLIER, mult));
        break;
      }

      case "serialWrite": {
        if (cmd.text.length === 0) return;
        const encoded = this.textEncoder.encode(cmd.text);
        for (const byte of encoded) {
          this.serialRxQueue.push(byte);
        }
        this.pumpSerialRx();
        break;
      }

      case "partInput": {
        const part = this.parts.get(cmd.partId);
        if (part?.onInput) {
          part.onInput(cmd.key, cmd.value);
          // Flush immediately if not in real-time loop so UI/tests see state promptly
          if (this.state !== "running") {
            this.flushEvents();
          }
        }
        break;
      }
    }
  }

  /**
   * Subscribe to individual SimEvents (delivered in batches up to ~60 Hz).
   * Returns an unsubscribe function.
   */
  on(listener: SimEventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  /**
   * Subscribe to batched SimEvent arrays (ideal for Web Worker postMessage).
   * Returns an unsubscribe function.
   */
  onBatch(listener: SimBatchListener): () => void {
    this.batchListeners.add(listener);
    return () => {
      this.batchListeners.delete(listener);
    };
  }

  /**
   * Synchronously advance the AVR CPU by `ms` milliseconds of simulated time.
   * Ideal for deterministic headless testing in Node without wall-clock delays.
   * Emits batched events at `batchIntervalMs` simulated intervals and returns all emitted events.
   */
  runFor(ms: number): SimEvent[] {
    if (!Number.isFinite(ms) || ms <= 0) {
      return [];
    }

    const totalCycles = Math.round((ms / 1000) * this.clockFreqHz);
    const targetCycles = this.cpu.cycles + totalCycles;
    const batchCycles = Math.max(1, Math.round((this.batchIntervalMs / 1000) * this.clockFreqHz));

    const collected: SimEvent[] = [];
    const prevCollector = this.runCollector;
    this.runCollector = collected;

    try {
      while (this.cpu.cycles < targetCycles) {
        const sliceTarget = Math.min(targetCycles, this.cpu.cycles + batchCycles);
        this.stepUntilCycle(sliceTarget);
        this.realTimeFactor = this.speedMultiplier;
        this.pendingTimeDirty = true;
        this.flushEvents();
      }
    } finally {
      this.runCollector = prevCollector;
    }

    return collected;
  }

  // ---------- Parts Management ----------

  addPart(partOrInstance: SimPart | PartInstance): SimPart | null {
    const part = isSimPart(partOrInstance)
      ? partOrInstance
      : createPartFromInstance(partOrInstance);
    if (!part) {
      return null;
    }
    const existing = this.parts.get(part.id);
    if (existing) {
      existing.detach();
    }
    this.parts.set(part.id, part);
    part.attach(this.partHost);
    if (this.state !== "running") {
      this.flushEvents();
    }
    return part;
  }

  removePart(partId: string): boolean {
    const existing = this.parts.get(partId);
    if (!existing) return false;
    existing.detach();
    this.parts.delete(partId);
    return true;
  }

  setParts(partsList: (SimPart | PartInstance)[]): void {
    for (const existing of this.parts.values()) {
      existing.detach();
    }
    this.parts.clear();
    for (const item of partsList) {
      this.addPart(item);
    }
    if (this.state !== "running") {
      this.flushEvents();
    }
  }

  getPart(partId: string): SimPart | undefined {
    return this.parts.get(partId);
  }

  getParts(): SimPart[] {
    return Array.from(this.parts.values());
  }

  // ---------- Direct Pin & Telemetry Helpers ----------

  getState(): SimState {
    return this.state;
  }

  getCycles(): number {
    return this.cpu.cycles;
  }

  getSimTimeMs(): number {
    return (this.cpu.cycles / this.clockFreqHz) * 1000;
  }

  getSpeedMultiplier(): number {
    return this.speedMultiplier;
  }

  getPinLevel(pin: PinId): 0 | 1 {
    return this.pinLevels.get(pin) ?? 0;
  }

  getPinPwmDuty(pin: PinId): number {
    const info = getPinInfo(pin);
    if (info.pwmCapable) {
      return this.pwmTracker.getDuty(pin);
    }
    return this.getPinLevel(pin);
  }

  /**
   * Set analog voltage (0..5 V) on an analog pin (`A0`..`A5`).
   */
  setAdcVoltage(pin: PinId, voltage: number): void {
    const info = getPinInfo(pin);
    if (info.adcChannel === undefined) {
      throw new Error(`Pin ${pin} is not an ADC channel (expected A0..A5)`);
    }
    const clamped = Math.max(0, Math.min(5, Number.isFinite(voltage) ? voltage : 0));
    this.adcVoltages[info.adcChannel] = clamped;
    this.adc.channelValues[info.adcChannel] = clamped;
  }

  /**
   * Drive an external digital input level on a pin (`true` = HIGH, `false` = LOW, `null` = floating/release).
   */
  setPinInput(pin: PinId, level: boolean | null, sourceId: string = "__external__"): void {
    const drivers = this.externalPinDrives.get(pin);
    if (!drivers) return;
    if (level === null) {
      drivers.delete(sourceId);
    } else {
      drivers.set(sourceId, level);
    }
    this.syncPinInputToPort(pin);
  }

  /**
   * Stop background timers and detach all parts.
   */
  dispose(): void {
    this.stopRealTimeLoop();
    for (const part of this.parts.values()) {
      part.detach();
    }
    this.parts.clear();
    this.eventListeners.clear();
    this.batchListeners.clear();
  }

  // ---------- Internal MCU Setup & Execution ----------

  private rebuildMcu(): void {
    const progBytes = new Uint8Array(ATMEGA328P_FLASH_BYTES);
    if (this.loadedProgram) {
      progBytes.set(this.loadedProgram);
    }
    const progMem = new Uint16Array(progBytes.buffer, progBytes.byteOffset, progBytes.byteLength / 2);

    this.cpu = new CPU(progMem, ARDUINO_UNO_SRAM_BYTES);
    this.portB = new AVRIOPort(this.cpu, portBConfig);
    this.portC = new AVRIOPort(this.cpu, portCConfig);
    this.portD = new AVRIOPort(this.cpu, portDConfig);
    this.timer0 = new AVRTimer(this.cpu, timer0Config);
    this.timer1 = new AVRTimer(this.cpu, timer1Config);
    this.timer2 = new AVRTimer(this.cpu, timer2Config);
    this.usart0 = new AVRUSART(this.cpu, usart0Config, this.clockFreqHz);
    this.adc = new AVRADC(this.cpu, adcConfig);
    this.eeprom = new AVREEPROM(this.cpu, new EEPROMMemoryBackend(1024), eepromConfig);

    this.i2cBus.attachTwi(new AVRTWI(this.cpu, twiConfig, this.clockFreqHz));

    // Reset runtime trackers and queues
    this.pwmTracker.reset();
    this.serialRxQueue.length = 0;
    this.serialRxHead = 0;
    this.serialTxBytes.length = 0;
    this.textDecoder = new TextDecoder("utf-8", { fatal: false });
    this.pendingPinEvents.clear();
    this.pendingPinOrder.length = 0;
    this.pendingPartStates.clear();
    this.scheduledEvents.length = 0;
    this.nextScheduledCycle = Number.POSITIVE_INFINITY;
    this.cycleDebt = 0;

    for (const pin of ALL_UNO_PINS) {
      this.pinLevels.set(pin, 0);
    }

    // Re-apply ADC channel voltages
    for (let ch = 0; ch < 6; ch++) {
      this.adc.channelValues[ch] = this.adcVoltages[ch];
    }

    // Hook GPIO ports
    this.attachPortListener("B", this.portB);
    this.attachPortListener("C", this.portC);
    this.attachPortListener("D", this.portD);

    // Hook USART0 (TX & RX)
    this.usart0.onByteTransmit = (value: number) => {
      this.serialTxBytes.push(value & 0xff);
    };
    this.usart0.onRxComplete = () => {
      this.pumpSerialRx();
    };
    this.usart0.onConfigurationChange = () => {
      this.pumpSerialRx();
    };

    // Reset attached parts so they re-apply initial pin drives & ADC voltages
    for (const part of this.parts.values()) {
      part.reset();
    }

    // Sync any existing external pin drives to fresh ports
    for (const pin of ALL_UNO_PINS) {
      this.syncPinInputToPort(pin);
    }
  }

  private getPartOutputDuty(pin: PinId): number {
    const { timer, timerChannel } = getPinInfo(pin);
    if (timer === undefined) return this.getPinLevel(pin);
    const channelMask = timerChannel === "A" ? 0xc0 : 0x30;
    const control = timer === 0 ? this.timer0 : timer === 1 ? this.timer1 : this.timer2;
    // analogWrite(0/255) and digitalWrite disconnect the compare output.
    return control.TCCRA & channelMask ? this.pwmTracker.getDuty(pin) : this.getPinLevel(pin);
  }

  private getPort(name: PortName): AVRIOPort {
    if (name === "B") return this.portB;
    if (name === "C") return this.portC;
    return this.portD;
  }

  private attachPortListener(portName: PortName, port: AVRIOPort): void {
    const bitMap = PORT_BIT_TO_PIN[portName];
    port.addListener((portValue) => {
      const ddr = this.cpu.data[port.portConfig.DDR] ?? 0;
      const cycles = this.cpu.cycles;

      for (let bit = 0; bit < 8; bit++) {
        const pin = bitMap[bit];
        if (!pin) continue;

        const bitMask = 1 << bit;
        let newLevel: 0 | 1;

        if (ddr & bitMask) {
          // Output mode: level comes from PORT / Timer override (reflected in portValue)
          newLevel = portValue & bitMask ? 1 : 0;
        } else {
          // Input mode: resolve external drivers or internal pull-up
          const resolved = this.resolveInputBool(pin, port, bit);
          port.setPin(bit, resolved);
          newLevel = resolved ? 1 : 0;
        }

        this.handlePinLevelUpdate(pin, newLevel, cycles);
      }
    });
  }

  private resolveInputBool(pin: PinId, port: AVRIOPort, bit: number): boolean {
    const drivers = this.externalPinDrives.get(pin);
    if (drivers && drivers.size > 0) {
      // Pull-to-GND (false) takes precedence over weak pull-up (true)
      let anyHigh = false;
      for (const val of drivers.values()) {
        if (!val) return false;
        anyHigh = true;
      }
      if (anyHigh) return true;
    }
    return port.pinState(bit) === PinState.InputPullUp;
  }

  private syncPinInputToPort(pin: PinId): void {
    const info = getPinInfo(pin);
    const port = this.getPort(info.port);
    const resolved = this.resolveInputBool(pin, port, info.bit);
    port.setPin(info.bit, resolved);

    const ddr = this.cpu.data[port.portConfig.DDR] ?? 0;
    if ((ddr & (1 << info.bit)) === 0) {
      this.handlePinLevelUpdate(pin, resolved ? 1 : 0, this.cpu.cycles);
    }
  }

  private handlePinLevelUpdate(pin: PinId, newLevel: 0 | 1, cycles: number): void {
    const prevLevel = this.pinLevels.get(pin) ?? 0;
    if (newLevel === prevLevel) {
      return;
    }

    this.pinLevels.set(pin, newLevel);

    const info = getPinInfo(pin);
    if (info.pwmCapable) {
      this.pwmTracker.recordTransition(pin, newLevel, cycles);
    }

    // Notify parts synchronously with cycle precision (essential for Servo pulse measurement)
    for (const part of this.parts.values()) {
      part.onPinChange?.(pin, newLevel, cycles);
    }

    // Queue SimEvent for batched emission
    let list = this.pendingPinEvents.get(pin);
    if (!list) {
      list = [];
      this.pendingPinEvents.set(pin, list);
      this.pendingPinOrder.push(pin);
    }
    list.push({
      type: "pin",
      pin,
      level: newLevel,
      simTimeMs: (cycles / this.clockFreqHz) * 1000,
    });
  }

  private pumpSerialRx(): void {
    while (this.serialRxHead < this.serialRxQueue.length) {
      if (!this.usart0.rxEnable || this.usart0.rxBusy) {
        return;
      }
      const nextByte = this.serialRxQueue[this.serialRxHead];
      if (nextByte === undefined) {
        break;
      }
      const accepted = this.usart0.writeByte(nextByte);
      if (accepted) {
        this.serialRxHead++;
        if (this.serialRxHead > 256 && this.serialRxHead * 2 >= this.serialRxQueue.length) {
          this.serialRxQueue.splice(0, this.serialRxHead);
          this.serialRxHead = 0;
        }
        // Only one byte can be in flight in the USART shift register at a time
        return;
      }
      return;
    }
    if (this.serialRxHead > 0 && this.serialRxHead >= this.serialRxQueue.length) {
      this.serialRxQueue.length = 0;
      this.serialRxHead = 0;
    }
  }

  private scheduleCycles(delayCycles: number, callback: () => void): () => void {
    const safeDelay = Math.max(1, Math.round(Number.isFinite(delayCycles) ? delayCycles : 1));
    const fireAt = this.cpu.cycles + safeDelay;
    const entry: ScheduledCycleEvent = { fireAt, callback, cancelled: false };
    this.scheduledEvents.push(entry);
    if (fireAt < this.nextScheduledCycle) {
      this.nextScheduledCycle = fireAt;
    }

    return () => {
      if (entry.cancelled) return;
      entry.cancelled = true;
      const idx = this.scheduledEvents.indexOf(entry);
      if (idx >= 0) {
        this.scheduledEvents.splice(idx, 1);
      }
      if (fireAt === this.nextScheduledCycle) {
        this.recomputeNextScheduledCycle();
      }
    };
  }

  private recomputeNextScheduledCycle(): void {
    let min = Number.POSITIVE_INFINITY;
    for (const ev of this.scheduledEvents) {
      if (!ev.cancelled && ev.fireAt < min) {
        min = ev.fireAt;
      }
    }
    this.nextScheduledCycle = min;
  }

  private runScheduledEvents(nowCycles: number): void {
    // Drain all due events (including any re-scheduled with fireAt <= nowCycles)
    while (this.nextScheduledCycle <= nowCycles) {
      let bestIdx = -1;
      let bestCycle = Number.POSITIVE_INFINITY;
      const list = this.scheduledEvents;

      for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        if (!ev || ev.cancelled) continue;
        if (ev.fireAt <= nowCycles && ev.fireAt < bestCycle) {
          bestCycle = ev.fireAt;
          bestIdx = i;
        }
      }

      if (bestIdx < 0) {
        this.recomputeNextScheduledCycle();
        return;
      }

      const [ev] = list.splice(bestIdx, 1);
      this.recomputeNextScheduledCycle();
      if (ev && !ev.cancelled) {
        ev.callback();
      }
    }
  }

  private stepUntilCycle(targetCycle: number): void {
    const cpu = this.cpu;
    while (cpu.cycles < targetCycle) {
      avrInstruction(cpu);
      cpu.tick();
      if (cpu.cycles >= this.nextScheduledCycle) {
        this.runScheduledEvents(cpu.cycles);
      }
    }
  }

  // ---------- Real-Time Scheduler ----------

  private startRealTimeLoop(): void {
    if (this.loopTimer !== null || this.loopYieldPending) return;
    this.lastWallTimeMs = performance.now();
    this.cycleDebt = 0;
    this.scheduleNextTick(this.batchIntervalMs);
  }

  private stopRealTimeLoop(): void {
    if (this.loopTimer !== null) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
    // A queued zero-delay continuation sees the new generation and does nothing.
    this.loopGeneration++;
    this.loopYieldPending = false;
  }

  // [Diubah oleh Claude - 2026-11-29] Sleep only for what is left of the batch interval, and not at all when the
  // last slice fell behind: the simulation runs in its own worker, so it may use the whole host. The old loop slept a
  // full 16 ms after every 12 ms slice and capped the simulation at ~43% of the host's speed.
  private scheduleNextTick(delayMs: number): void {
    const generation = this.loopGeneration;
    const run = () => {
      this.loopTimer = null;
      this.loopYieldPending = false;
      if (generation !== this.loopGeneration || this.state !== "running") return;
      const started = performance.now();
      const behind = this.realTimeTick();
      if (this.state === "running") {
        this.scheduleNextTick(behind ? 0 : Math.max(0, this.batchIntervalMs - (performance.now() - started)));
      }
    };
    if (delayMs > 0) {
      this.loopTimer = setTimeout(run, delayMs);
    } else {
      this.loopYieldPending = true;
      yieldNow(run);
    }
  }

  /** Runs one slice of the real-time loop; true when it could not reach the wall-clock target. */
  private realTimeTick(): boolean {
    const tickStart = performance.now();
    const rawElapsedMs = tickStart - this.lastWallTimeMs;
    this.lastWallTimeMs = tickStart;

    const elapsedWallMs = Math.max(0.1, Math.min(rawElapsedMs, MAX_WALL_ELAPSED_MS));
    const desiredCycles = (elapsedWallMs / 1000) * this.clockFreqHz * this.speedMultiplier + this.cycleDebt;
    const wholeCycles = Math.floor(desiredCycles);
    this.cycleDebt = desiredCycles - wholeCycles;

    const startCycles = this.cpu.cycles;
    const targetCycles = startCycles + wholeCycles;
    const wallDeadline = tickStart + MAX_WALL_SLICE_MS;

    // Step in chunks so we can respect wall-clock budget and stay responsive
    const chunkSize = 16_384;
    while (this.cpu.cycles < targetCycles) {
      const nextChunk = Math.min(targetCycles, this.cpu.cycles + chunkSize);
      this.stepUntilCycle(nextChunk);
      if (performance.now() >= wallDeadline) {
        // Drop excess debt if host cannot keep up so we don't spiral
        this.cycleDebt = 0;
        break;
      }
    }

    const executedCycles = this.cpu.cycles - startCycles;
    const actualSimMs = (executedCycles / this.clockFreqHz) * 1000;
    const instantRtf = actualSimMs / elapsedWallMs;
    this.realTimeFactor =
      this.realTimeFactor === 0
        ? Math.round(instantRtf * 100) / 100
        : Math.round((this.realTimeFactor * 0.7 + instantRtf * 0.3) * 100) / 100;

    this.pendingTimeDirty = true;
    this.flushEvents();
    return this.cpu.cycles < targetCycles;
  }

  // ---------- Event Batching & Emission ----------

  private setState(state: SimState, message?: string): void {
    this.state = state;
    const ev: Extract<SimEvent, { type: "state" }> =
      message !== undefined ? { type: "state", state, message } : { type: "state", state };
    this.pendingStates.push(ev);
  }

  private queuePartState(partId: string, partState: Record<string, number | boolean | string>): void {
    const existing = this.pendingPartStates.get(partId);
    if (existing) {
      Object.assign(existing, partState);
    } else {
      this.pendingPartStates.set(partId, { ...partState });
    }
  }

  private flushEvents(): void {
    const nowCycles = this.cpu.cycles;
    const nowSimTimeMs = this.getSimTimeMs();

    // Evaluate PWM channels and notify parts before assembling final batch
    const pwmUpdates = this.pwmTracker.evaluate(nowCycles);
    for (const upd of pwmUpdates) {
      for (const part of this.parts.values()) {
        part.onPwmChange?.(upd.pin, upd.duty, nowCycles);
      }
    }

    for (const part of this.parts.values()) {
      part.onTick?.(nowCycles, nowSimTimeMs);
    }

    const batch: SimEvent[] = [];

    // 1. State transitions
    if (this.pendingStates.length > 0) {
      batch.push(...this.pendingStates);
      this.pendingStates.length = 0;
    }

    // 2. Pin transitions (coalesce high-frequency PWM/bit-bang/sensor-frequency chatter while keeping normal transitions intact)
    if (this.pendingPinOrder.length > 0) {
      for (const pin of this.pendingPinOrder) {
        const list = this.pendingPinEvents.get(pin);
        if (!list || list.length === 0) continue;
        if (list.length > HIGH_FREQ_PIN_THRESHOLD_PER_BATCH) {
          // High-frequency oscillation (PWM, TCS3200 OUT, or fast bit-bang):
          // emit only the latest level in this batch; PWM duty & sensor state are delivered separately.
          const latest = list[list.length - 1];
          if (latest) {
            batch.push(latest);
          }
        } else {
          batch.push(...list);
        }
      }
      this.pendingPinEvents.clear();
      this.pendingPinOrder.length = 0;
    }

    // 3. PWM updates
    for (const upd of pwmUpdates) {
      batch.push({ type: "pwm", pin: upd.pin, duty: upd.duty });
    }

    // 4. Serial TX text
    if (this.serialTxBytes.length > 0) {
      const chunk = Uint8Array.from(this.serialTxBytes);
      this.serialTxBytes.length = 0;
      const text = this.textDecoder.decode(chunk, { stream: true });
      if (text.length > 0) {
        batch.push({ type: "serial", text });
      }
    }

    // 5. Part states
    if (this.pendingPartStates.size > 0) {
      for (const [partId, state] of this.pendingPartStates) {
        batch.push({ type: "partState", partId, state });
      }
      this.pendingPartStates.clear();
    }

    // 6. Time telemetry
    if (this.pendingTimeDirty) {
      this.pendingTimeDirty = false;
      batch.push({
        type: "time",
        simTimeMs: Math.round(nowSimTimeMs * 1000) / 1000,
        realTimeFactor: this.realTimeFactor,
      });
    }

    if (batch.length === 0) {
      return;
    }

    if (this.runCollector) {
      this.runCollector.push(...batch);
    }

    for (const listener of this.batchListeners) {
      listener(batch);
    }

    if (this.eventListeners.size > 0) {
      for (const ev of batch) {
        for (const listener of this.eventListeners) {
          listener(ev);
        }
      }
    }
  }
}

function isSimPart(value: SimPart | PartInstance): value is SimPart {
  return typeof (value as SimPart).attach === "function" && typeof (value as SimPart).detach === "function";
}
