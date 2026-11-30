// [Diubah oleh Gemini - 2026-11-28] Pelacak duty cycle PWM berbasis siklus CPU untuk pin 3, 5, 6, 9, 10, 11

import type { PinId } from "@rakit/shared";
import { PWM_PINS } from "./pins.js";

interface PwmChannelState {
  level: 0 | 1;
  lastEdgeCycle: number;
  lastRiseCycle: number | null;
  lastHighCycles: number | null;
  lastPeriodCycles: number | null;
  lastPeriodCycleStamp: number;
  windowStartCycle: number;
  windowHighCycles: number;
  windowTransitions: number;
  duty: number;
  lastEmittedDuty: number;
}

export interface PwmUpdate {
  pin: PinId;
  duty: number;
}

/**
 * Cycle-accurate PWM duty cycle tracker for ATmega328P PWM pins (D3, D5, D6, D9, D10, D11).
 *
 * Uses exact full-period measurement (rising -> falling -> next rising) when periodic
 * pulses are observed (typical 490 Hz / 976 Hz Arduino PWM or 50 Hz servo pulses),
 * falling back to static pin level (0 or 1) when no edge occurs for > 30 ms.
 */
export class PwmTracker {
  private readonly clockFreqHz: number;
  private readonly staticTimeoutCycles: number;
  private readonly channels = new Map<PinId, PwmChannelState>();

  constructor(clockFreqHz: number) {
    this.clockFreqHz = clockFreqHz;
    // 30 ms timeout (> 20 ms servo period, >> 2 ms 490 Hz PWM period)
    this.staticTimeoutCycles = Math.round(clockFreqHz * 0.03);
    this.reset();
  }

  reset(): void {
    this.channels.clear();
    for (const pin of PWM_PINS) {
      this.channels.set(pin, {
        level: 0,
        lastEdgeCycle: 0,
        lastRiseCycle: null,
        lastHighCycles: null,
        lastPeriodCycles: null,
        lastPeriodCycleStamp: 0,
        windowStartCycle: 0,
        windowHighCycles: 0,
        windowTransitions: 0,
        duty: 0,
        lastEmittedDuty: 0,
      });
    }
  }

  /** Record a level transition on a PWM-capable pin at the exact CPU cycle. */
  recordTransition(pin: PinId, newLevel: 0 | 1, cycles: number): void {
    const ch = this.channels.get(pin);
    if (!ch || ch.level === newLevel) {
      return;
    }

    const elapsed = Math.max(0, cycles - ch.lastEdgeCycle);
    if (ch.level === 1) {
      ch.windowHighCycles += elapsed;
    }

    if (newLevel === 1) {
      // Rising edge
      if (ch.lastRiseCycle !== null && ch.lastHighCycles !== null) {
        const period = cycles - ch.lastRiseCycle;
        if (period > 0 && ch.lastHighCycles <= period) {
          ch.lastPeriodCycles = period;
          ch.lastPeriodCycleStamp = cycles;
        }
      }
      ch.lastRiseCycle = cycles;
    } else {
      // Falling edge
      if (ch.lastRiseCycle !== null) {
        ch.lastHighCycles = Math.max(0, cycles - ch.lastRiseCycle);
      }
    }

    ch.level = newLevel;
    ch.lastEdgeCycle = cycles;
    ch.windowTransitions++;
  }

  /** Whether this pin had high-frequency transitions in the current window (e.g. hardware PWM). */
  getWindowTransitions(pin: PinId): number {
    return this.channels.get(pin)?.windowTransitions ?? 0;
  }

  /** Latest computed duty cycle (0..1) for a pin. */
  getDuty(pin: PinId): number {
    return this.channels.get(pin)?.duty ?? 0;
  }

  /**
   * Evaluate all PWM channels up to `nowCycles`, returning pins whose duty changed meaningfully.
   */
  evaluate(nowCycles: number): PwmUpdate[] {
    const updates: PwmUpdate[] = [];

    for (const [pin, ch] of this.channels) {
      const tail = Math.max(0, nowCycles - ch.lastEdgeCycle);
      if (ch.level === 1) {
        ch.windowHighCycles += tail;
      }

      const windowTotal = Math.max(0, nowCycles - ch.windowStartCycle);
      let computedDuty = ch.duty;

      const timeSinceLastEdge = Math.max(0, nowCycles - ch.lastEdgeCycle);
      const timeSinceLastPeriod = Math.max(0, nowCycles - ch.lastPeriodCycleStamp);

      if (
        ch.lastPeriodCycles !== null &&
        ch.lastHighCycles !== null &&
        ch.lastPeriodCycles > 0 &&
        timeSinceLastPeriod <= this.staticTimeoutCycles &&
        timeSinceLastEdge <= this.staticTimeoutCycles
      ) {
        // Exact period measurement from the most recent complete cycle
        computedDuty = clamp01(ch.lastHighCycles / ch.lastPeriodCycles);
      } else if (timeSinceLastEdge > this.staticTimeoutCycles) {
        // Pin has been static for > 30 ms (analogWrite(0)/(255) or digitalWrite)
        computedDuty = ch.level;
        ch.lastPeriodCycles = null;
        ch.lastHighCycles = null;
        ch.lastRiseCycle = ch.level === 1 ? nowCycles : null;
      } else if (windowTotal > 0 && ch.windowTransitions > 0) {
        // Transitional window before a full period completes
        computedDuty = clamp01(ch.windowHighCycles / windowTotal);
      } else if (windowTotal > 0) {
        computedDuty = ch.level;
      }

      const rounded = Math.round(computedDuty * 1000) / 1000;
      ch.duty = rounded;

      // Reset integration window
      ch.windowStartCycle = nowCycles;
      ch.windowHighCycles = 0;
      ch.windowTransitions = 0;
      ch.lastEdgeCycle = nowCycles;

      const delta = Math.abs(rounded - ch.lastEmittedDuty);
      const boundaryChange =
        (rounded === 0 && ch.lastEmittedDuty !== 0) ||
        (rounded === 1 && ch.lastEmittedDuty !== 1);

      if (delta >= 0.005 || boundaryChange) {
        ch.lastEmittedDuty = rounded;
        updates.push({ pin, duty: rounded });
      }
    }

    return updates;
  }

  get clockHz(): number {
    return this.clockFreqHz;
  }
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}
