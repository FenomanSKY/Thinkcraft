// [Diubah oleh Gemini - 2026-11-28] Pemetaan pin Arduino Uno (ATmega328P) ke port GPIO, ADC, dan PWM

import type { PinId } from "@rakit/shared";

export type PortName = "B" | "C" | "D";

export interface UnoPinInfo {
  readonly pin: PinId;
  readonly port: PortName;
  readonly bit: number;
  readonly adcChannel?: number;
  readonly pwmCapable: boolean;
  readonly timer?: 0 | 1 | 2;
  readonly timerChannel?: "A" | "B";
}

export const UNO_PIN_MAP: Readonly<Record<PinId, UnoPinInfo>> = {
  D0: { pin: "D0", port: "D", bit: 0, pwmCapable: false },
  D1: { pin: "D1", port: "D", bit: 1, pwmCapable: false },
  D2: { pin: "D2", port: "D", bit: 2, pwmCapable: false },
  D3: { pin: "D3", port: "D", bit: 3, pwmCapable: true, timer: 2, timerChannel: "B" },
  D4: { pin: "D4", port: "D", bit: 4, pwmCapable: false },
  D5: { pin: "D5", port: "D", bit: 5, pwmCapable: true, timer: 0, timerChannel: "B" },
  D6: { pin: "D6", port: "D", bit: 6, pwmCapable: true, timer: 0, timerChannel: "A" },
  D7: { pin: "D7", port: "D", bit: 7, pwmCapable: false },
  D8: { pin: "D8", port: "B", bit: 0, pwmCapable: false },
  D9: { pin: "D9", port: "B", bit: 1, pwmCapable: true, timer: 1, timerChannel: "A" },
  D10: { pin: "D10", port: "B", bit: 2, pwmCapable: true, timer: 1, timerChannel: "B" },
  D11: { pin: "D11", port: "B", bit: 3, pwmCapable: true, timer: 2, timerChannel: "A" },
  D12: { pin: "D12", port: "B", bit: 4, pwmCapable: false },
  D13: { pin: "D13", port: "B", bit: 5, pwmCapable: false },
  A0: { pin: "A0", port: "C", bit: 0, adcChannel: 0, pwmCapable: false },
  A1: { pin: "A1", port: "C", bit: 1, adcChannel: 1, pwmCapable: false },
  A2: { pin: "A2", port: "C", bit: 2, adcChannel: 2, pwmCapable: false },
  A3: { pin: "A3", port: "C", bit: 3, adcChannel: 3, pwmCapable: false },
  A4: { pin: "A4", port: "C", bit: 4, adcChannel: 4, pwmCapable: false },
  A5: { pin: "A5", port: "C", bit: 5, adcChannel: 5, pwmCapable: false },
};

export const ALL_UNO_PINS: readonly PinId[] = Object.keys(UNO_PIN_MAP) as PinId[];

export const PWM_PINS: readonly PinId[] = ["D3", "D5", "D6", "D9", "D10", "D11"];

export const PORT_BIT_TO_PIN: Readonly<Record<PortName, readonly (PinId | null)[]>> = {
  D: ["D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7"],
  B: ["D8", "D9", "D10", "D11", "D12", "D13", null, null],
  C: ["A0", "A1", "A2", "A3", "A4", "A5", null, null],
};

export function isPinId(value: string | undefined | null): value is PinId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(UNO_PIN_MAP, value);
}

export function getPinInfo(pin: PinId): UnoPinInfo {
  return UNO_PIN_MAP[pin];
}
