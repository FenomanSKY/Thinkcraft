// [Diubah oleh Gemini - 2026-12-07] Tambah artwork komponen pasif (resistor 4-gelang dinamis, kapasitor, dioda), rotasi komponen 0/90/180/270, dan badge peringatan over-current LED ala Tinkercad.
// [Diubah oleh Codex - 2026-11-29] Ilustrasi motor dengan rotor bergerak dan LCD dengan karakter dari sketch.
// [Diubah oleh Gemini - 2026-11-29] Dedicated breadboard-view SVG artwork & pin specs for all 43 catalog parts (no generic boxes, connected pin leads, crisp contrast).
import { KEYPAD_KEYS, SEGMENTS, WS2812_MAX_PIXELS } from "@rakit/sim-core";
import type { PartInstance, PartKind } from "@rakit/shared";
import { partDef, partPins } from "./catalog";
import { formatCapacitance, formatResistance, resistorColorBands, type PartElectricalDiag } from "./netlist";
import { OledFrame } from "./OledFrame";

export type PinSide = "left" | "bottom" | "right" | "top";
export type LiveState = Record<string, number | boolean | string> | undefined;

export interface PartPinSlot {
  name: string;
  /** Offset relative to the part-node top-left (pos.x, pos.y). */
  x: number;
  y: number;
  side: PinSide;
  shortLabel: string;
}

export interface PartLayout {
  w: number;
  h: number;
  captionH: number;
  /** Physical body bounds relative to (pos.x, pos.y) used for wire obstacle avoidance & selection frame. */
  body: { x: number; y: number; w: number; h: number };
  pins: PartPinSlot[];
}

const SHORT_LABELS: Record<string, string> = {
  signal: "SIG",
  vcc: "5V",
  gnd: "GND",
  gate: "GATE",
  anode: "+",
  cathode: "−",
  in: "IN",
  en: "EN",
  in1: "IN1",
  in2: "IN2",
  in3: "IN3",
  in4: "IN4",
  s0: "S0",
  s1: "S1",
  s2: "S2",
  s3: "S3",
  out: "OUT",
  dout: "DT",
  sck: "SCK",
  trig: "TRG",
  echo: "ECH",
  wiper: "SIG",
  pin: "PIN",
  sda: "SDA",
  scl: "SCL",
  analog: "AO",
  common: "COM",
  dp: "DP",
  clk: "CLK",
  dio: "DIO",
  data: "DAT",
  sw: "SW",
  t1: "T1",
  t2: "T2",
  pos: "+",
  neg: "−",
};

interface BaseSpec {
  w: number;
  h: number;
  body: { x: number; y: number; w: number; h: number };
  pins: Record<string, { x: number; y: number; side: PinSide }>;
}

const CAP = 22;

const SPECS: Partial<Record<PartKind, BaseSpec>> = {
  resistor: {
    w: 84,
    h: CAP + 66,
    body: { x: 8, y: CAP + 4, w: 68, h: 54 },
    pins: {
      // 39.2 px spacing = exactly 4 breadboard columns (4 × 9.8 px)
      t1: { x: 22.4, y: CAP + 60, side: "bottom" },
      t2: { x: 61.6, y: CAP + 60, side: "bottom" },
    },
  },
  capacitor: {
    w: 76,
    h: CAP + 68,
    body: { x: 10, y: CAP + 4, w: 56, h: 56 },
    pins: {
      // 19.6 px spacing = exactly 2 breadboard columns (2 × 9.8 px)
      pos: { x: 28.2, y: CAP + 63, side: "bottom" },
      neg: { x: 47.8, y: CAP + 63, side: "bottom" },
    },
  },
  diode: {
    w: 84,
    h: CAP + 66,
    body: { x: 8, y: CAP + 4, w: 68, h: 54 },
    pins: {
      // 39.2 px spacing = exactly 4 breadboard columns (4 × 9.8 px)
      anode: { x: 22.4, y: CAP + 60, side: "bottom" },
      cathode: { x: 61.6, y: CAP + 60, side: "bottom" },
    },
  },
  ssd1306: {
    w: 166,
    h: CAP + 94,
    body: { x: 9, y: CAP + 5, w: 148, h: 80 },
    pins: {
      sda: { x: 44, y: CAP + 90, side: "bottom" },
      scl: { x: 70, y: CAP + 90, side: "bottom" },
      vcc: { x: 96, y: CAP + 90, side: "bottom" },
      gnd: { x: 122, y: CAP + 90, side: "bottom" },
    },
  },
  servo: {
    w: 138,
    h: 94,
    body: { x: 10, y: CAP, w: 124, h: 68 },
    pins: {
      signal: { x: 6, y: CAP + 20, side: "left" },
      vcc: { x: 6, y: CAP + 36, side: "left" },
      gnd: { x: 6, y: CAP + 52, side: "left" },
    },
  },
  tcs3200: {
    w: 146,
    h: 128,
    body: { x: 12, y: CAP, w: 128, h: 98 },
    pins: {
      s0: { x: 6, y: CAP + 14, side: "left" },
      s1: { x: 6, y: CAP + 32, side: "left" },
      s2: { x: 6, y: CAP + 50, side: "left" },
      s3: { x: 6, y: CAP + 68, side: "left" },
      out: { x: 6, y: CAP + 86, side: "left" },
      vcc: { x: 56, y: 124, side: "bottom" },
      gnd: { x: 96, y: 124, side: "bottom" },
    },
  },
  "hx711-load-cell": {
    w: 144,
    h: 108,
    body: { x: 8, y: CAP, w: 130, h: 78 },
    pins: {
      dout: { x: 26, y: 104, side: "bottom" },
      sck: { x: 56, y: 104, side: "bottom" },
      vcc: { x: 86, y: 104, side: "bottom" },
      gnd: { x: 116, y: 104, side: "bottom" },
    },
  },
  "solenoid-mosfet": {
    w: 156,
    h: 96,
    body: { x: 10, y: CAP, w: 140, h: 70 },
    pins: {
      gate: { x: 6, y: CAP + 18, side: "left" },
      vcc: { x: 6, y: CAP + 36, side: "left" },
      gnd: { x: 6, y: CAP + 54, side: "left" },
    },
  },
  led: {
    w: 106,
    h: 106,
    body: { x: 10, y: CAP, w: 86, h: 76 },
    pins: {
      // 29.4 px spacing = exactly 3 breadboard columns (3 × 9.8 px)
      anode: { x: 38.3, y: 102, side: "bottom" },
      cathode: { x: 67.7, y: 102, side: "bottom" },
    },
  },
  potentiometer: {
    w: 122,
    h: 112,
    body: { x: 10, y: CAP, w: 102, h: 82 },
    pins: {
      vcc: { x: 32, y: 108, side: "bottom" },
      wiper: { x: 61, y: 108, side: "bottom" },
      gnd: { x: 90, y: 108, side: "bottom" },
    },
  },
  "push-button": {
    w: 110,
    h: 102,
    body: { x: 10, y: CAP, w: 90, h: 72 },
    pins: {
      pin: { x: 36, y: 98, side: "bottom" },
      gnd: { x: 74, y: 98, side: "bottom" },
    },
  },
  fsr: {
    w: 124,
    h: 112,
    body: { x: 10, y: CAP, w: 104, h: 82 },
    pins: {
      signal: { x: 34, y: 108, side: "bottom" },
      vcc: { x: 62, y: 108, side: "bottom" },
      gnd: { x: 90, y: 108, side: "bottom" },
    },
  },
  "hc-sr04": {
    w: 146,
    h: 104,
    body: { x: 8, y: CAP, w: 130, h: 74 },
    pins: {
      vcc: { x: 28, y: 100, side: "bottom" },
      trig: { x: 58, y: 100, side: "bottom" },
      echo: { x: 88, y: 100, side: "bottom" },
      gnd: { x: 118, y: 100, side: "bottom" },
    },
  },
  "dc-motor": {
    w: 138,
    h: 104,
    body: { x: 10, y: CAP, w: 124, h: 70 },
    pins: {
      en: { x: 6, y: CAP + 14, side: "left" },
      in1: { x: 6, y: CAP + 33, side: "left" },
      in2: { x: 6, y: CAP + 52, side: "left" },
      vcc: { x: 52, y: 100, side: "bottom" },
      gnd: { x: 80, y: 100, side: "bottom" },
    },
  },
  "lcd-i2c": {
    w: 158,
    h: 108,
    body: { x: 12, y: CAP, w: 142, h: 80 },
    pins: {
      vcc: { x: 6, y: CAP + 14, side: "left" },
      gnd: { x: 6, y: CAP + 32, side: "left" },
      sda: { x: 6, y: CAP + 50, side: "left" },
      scl: { x: 6, y: CAP + 68, side: "left" },
    },
  },
  // ---- Dedicated specs for Phase 2/3 actuators, sensors, inputs & displays ----
  buzzer: {
    w: 112,
    h: CAP + 82,
    body: { x: 16, y: CAP + 4, w: 80, h: 64 },
    pins: {
      signal: { x: 38, y: CAP + 78, side: "bottom" },
      gnd: { x: 74, y: CAP + 78, side: "bottom" },
    },
  },
  "rgb-led": {
    w: 124,
    h: CAP + 86,
    body: { x: 18, y: CAP + 4, w: 88, h: 64 },
    pins: {
      r: { x: 24, y: CAP + 82, side: "bottom" },
      g: { x: 49, y: CAP + 82, side: "bottom" },
      b: { x: 74, y: CAP + 82, side: "bottom" },
      common: { x: 99, y: CAP + 82, side: "bottom" },
    },
  },
  relay: {
    w: 156,
    h: CAP + 82,
    body: { x: 16, y: CAP + 6, w: 132, h: 68 },
    pins: {
      in: { x: 6, y: CAP + 18, side: "left" },
      vcc: { x: 6, y: CAP + 38, side: "left" },
      gnd: { x: 6, y: CAP + 58, side: "left" },
    },
  },
  "stepper-28byj48": {
    w: 176,
    h: CAP + 90,
    body: { x: 8, y: CAP + 4, w: 160, h: 72 },
    pins: {
      in1: { x: 22, y: CAP + 86, side: "bottom" },
      in2: { x: 48, y: CAP + 86, side: "bottom" },
      in3: { x: 74, y: CAP + 86, side: "bottom" },
      in4: { x: 100, y: CAP + 86, side: "bottom" },
      vcc: { x: 126, y: CAP + 86, side: "bottom" },
      gnd: { x: 152, y: CAP + 86, side: "bottom" },
    },
  },
  "slide-switch": {
    w: 118,
    h: CAP + 74,
    body: { x: 14, y: CAP + 6, w: 90, h: 52 },
    pins: {
      out: { x: 40, y: CAP + 70, side: "bottom" },
      gnd: { x: 78, y: CAP + 70, side: "bottom" },
    },
  },
  "tilt-switch": {
    w: 118,
    h: CAP + 78,
    body: { x: 16, y: CAP + 4, w: 86, h: 58 },
    pins: {
      out: { x: 40, y: CAP + 74, side: "bottom" },
      gnd: { x: 78, y: CAP + 74, side: "bottom" },
    },
  },
  ldr: {
    w: 120,
    h: CAP + 86,
    body: { x: 18, y: CAP + 4, w: 84, h: 66 },
    pins: {
      analog: { x: 30, y: CAP + 82, side: "bottom" },
      vcc: { x: 60, y: CAP + 82, side: "bottom" },
      gnd: { x: 90, y: CAP + 82, side: "bottom" },
    },
  },
  tmp36: {
    w: 118,
    h: CAP + 84,
    body: { x: 24, y: CAP + 6, w: 70, h: 58 },
    pins: {
      vcc: { x: 30, y: CAP + 80, side: "bottom" },
      analog: { x: 59, y: CAP + 80, side: "bottom" },
      gnd: { x: 88, y: CAP + 80, side: "bottom" },
    },
  },
  lm35: {
    w: 118,
    h: CAP + 84,
    body: { x: 24, y: CAP + 6, w: 70, h: 58 },
    pins: {
      vcc: { x: 30, y: CAP + 80, side: "bottom" },
      analog: { x: 59, y: CAP + 80, side: "bottom" },
      gnd: { x: 88, y: CAP + 80, side: "bottom" },
    },
  },
  pir: {
    w: 134,
    h: CAP + 90,
    body: { x: 12, y: CAP + 4, w: 110, h: 72 },
    pins: {
      vcc: { x: 36, y: CAP + 86, side: "bottom" },
      out: { x: 67, y: CAP + 86, side: "bottom" },
      gnd: { x: 98, y: CAP + 86, side: "bottom" },
    },
  },
  "ir-obstacle": {
    w: 146,
    h: CAP + 84,
    body: { x: 12, y: CAP + 4, w: 122, h: 66 },
    pins: {
      out: { x: 38, y: CAP + 80, side: "bottom" },
      vcc: { x: 73, y: CAP + 80, side: "bottom" },
      gnd: { x: 108, y: CAP + 80, side: "bottom" },
    },
  },
  "ir-line": {
    w: 142,
    h: CAP + 86,
    body: { x: 12, y: CAP + 4, w: 118, h: 68 },
    pins: {
      out: { x: 36, y: CAP + 82, side: "bottom" },
      vcc: { x: 71, y: CAP + 82, side: "bottom" },
      gnd: { x: 106, y: CAP + 82, side: "bottom" },
    },
  },
  "sound-sensor": {
    w: 152,
    h: CAP + 84,
    body: { x: 10, y: CAP + 6, w: 132, h: 64 },
    pins: {
      analog: { x: 31, y: CAP + 80, side: "bottom" },
      out: { x: 61, y: CAP + 80, side: "bottom" },
      vcc: { x: 91, y: CAP + 80, side: "bottom" },
      gnd: { x: 121, y: CAP + 80, side: "bottom" },
    },
  },
  "mq-2": {
    w: 148,
    h: CAP + 86,
    body: { x: 12, y: CAP + 6, w: 124, h: 66 },
    pins: {
      analog: { x: 30, y: CAP + 82, side: "bottom" },
      out: { x: 59, y: CAP + 82, side: "bottom" },
      vcc: { x: 89, y: CAP + 82, side: "bottom" },
      gnd: { x: 118, y: CAP + 82, side: "bottom" },
    },
  },
  "soil-moisture": {
    w: 164,
    h: CAP + 90,
    body: { x: 10, y: CAP + 4, w: 144, h: 72 },
    pins: {
      analog: { x: 80, y: CAP + 86, side: "bottom" },
      out: { x: 102, y: CAP + 86, side: "bottom" },
      vcc: { x: 124, y: CAP + 86, side: "bottom" },
      gnd: { x: 146, y: CAP + 86, side: "bottom" },
    },
  },
  "rain-sensor": {
    w: 148,
    h: CAP + 88,
    body: { x: 12, y: CAP + 4, w: 124, h: 70 },
    pins: {
      analog: { x: 30, y: CAP + 84, side: "bottom" },
      out: { x: 59, y: CAP + 84, side: "bottom" },
      vcc: { x: 89, y: CAP + 84, side: "bottom" },
      gnd: { x: 118, y: CAP + 84, side: "bottom" },
    },
  },
  "flame-sensor": {
    w: 148,
    h: CAP + 84,
    body: { x: 12, y: CAP + 4, w: 124, h: 66 },
    pins: {
      analog: { x: 30, y: CAP + 80, side: "bottom" },
      out: { x: 59, y: CAP + 80, side: "bottom" },
      vcc: { x: 89, y: CAP + 80, side: "bottom" },
      gnd: { x: 118, y: CAP + 80, side: "bottom" },
    },
  },
  "hall-switch": {
    w: 132,
    h: CAP + 82,
    body: { x: 14, y: CAP + 4, w: 104, h: 64 },
    pins: {
      out: { x: 35, y: CAP + 78, side: "bottom" },
      vcc: { x: 66, y: CAP + 78, side: "bottom" },
      gnd: { x: 97, y: CAP + 78, side: "bottom" },
    },
  },
  "reed-switch": {
    w: 132,
    h: CAP + 74,
    body: { x: 12, y: CAP + 6, w: 108, h: 52 },
    pins: {
      out: { x: 38, y: CAP + 70, side: "bottom" },
      gnd: { x: 94, y: CAP + 70, side: "bottom" },
    },
  },
  joystick: {
    w: 148,
    h: CAP + 94,
    body: { x: 16, y: CAP + 4, w: 116, h: 76 },
    pins: {
      vcc: { x: 24, y: CAP + 90, side: "bottom" },
      gnd: { x: 49, y: CAP + 90, side: "bottom" },
      x: { x: 74, y: CAP + 90, side: "bottom" },
      y: { x: 99, y: CAP + 90, side: "bottom" },
      sw: { x: 124, y: CAP + 90, side: "bottom" },
    },
  },
  "rotary-encoder": {
    w: 148,
    h: CAP + 90,
    body: { x: 16, y: CAP + 4, w: 116, h: 72 },
    pins: {
      a: { x: 24, y: CAP + 86, side: "bottom" },
      b: { x: 49, y: CAP + 86, side: "bottom" },
      sw: { x: 74, y: CAP + 86, side: "bottom" },
      vcc: { x: 99, y: CAP + 86, side: "bottom" },
      gnd: { x: 124, y: CAP + 86, side: "bottom" },
    },
  },
  "keypad-4x4": {
    w: 190,
    h: CAP + 106,
    body: { x: 34, y: CAP + 4, w: 122, h: 82 },
    pins: {
      r1: { x: 18, y: CAP + 102, side: "bottom" },
      r2: { x: 40, y: CAP + 102, side: "bottom" },
      r3: { x: 62, y: CAP + 102, side: "bottom" },
      r4: { x: 84, y: CAP + 102, side: "bottom" },
      c1: { x: 106, y: CAP + 102, side: "bottom" },
      c2: { x: 128, y: CAP + 102, side: "bottom" },
      c3: { x: 150, y: CAP + 102, side: "bottom" },
      c4: { x: 172, y: CAP + 102, side: "bottom" },
    },
  },
  ds3231: {
    w: 148,
    h: CAP + 86,
    body: { x: 12, y: CAP + 6, w: 124, h: 66 },
    pins: {
      sda: { x: 30, y: CAP + 82, side: "bottom" },
      scl: { x: 59, y: CAP + 82, side: "bottom" },
      vcc: { x: 89, y: CAP + 82, side: "bottom" },
      gnd: { x: 118, y: CAP + 82, side: "bottom" },
    },
  },
  bmp280: {
    w: 138,
    h: CAP + 84,
    body: { x: 18, y: CAP + 6, w: 102, h: 64 },
    pins: {
      sda: { x: 28, y: CAP + 80, side: "bottom" },
      scl: { x: 55, y: CAP + 80, side: "bottom" },
      vcc: { x: 83, y: CAP + 80, side: "bottom" },
      gnd: { x: 110, y: CAP + 80, side: "bottom" },
    },
  },
  mpu6050: {
    w: 144,
    h: CAP + 86,
    body: { x: 14, y: CAP + 6, w: 116, h: 66 },
    pins: {
      sda: { x: 30, y: CAP + 82, side: "bottom" },
      scl: { x: 58, y: CAP + 82, side: "bottom" },
      vcc: { x: 86, y: CAP + 82, side: "bottom" },
      gnd: { x: 114, y: CAP + 82, side: "bottom" },
    },
  },
  ds18b20: {
    w: 148,
    h: CAP + 78,
    body: { x: 10, y: CAP + 6, w: 128, h: 56 },
    pins: {
      data: { x: 38, y: CAP + 74, side: "bottom" },
      vcc: { x: 74, y: CAP + 74, side: "bottom" },
      gnd: { x: 110, y: CAP + 74, side: "bottom" },
    },
  },
  dht11: {
    w: 120,
    h: CAP + 90,
    body: { x: 24, y: CAP + 4, w: 72, h: 70 },
    pins: {
      vcc: { x: 32, y: CAP + 86, side: "bottom" },
      data: { x: 60, y: CAP + 86, side: "bottom" },
      gnd: { x: 88, y: CAP + 86, side: "bottom" },
    },
  },
  dht22: {
    w: 120,
    h: CAP + 94,
    body: { x: 24, y: CAP + 4, w: 72, h: 74 },
    pins: {
      vcc: { x: 32, y: CAP + 90, side: "bottom" },
      data: { x: 60, y: CAP + 90, side: "bottom" },
      gnd: { x: 88, y: CAP + 90, side: "bottom" },
    },
  },
  "seven-segment": {
    w: 192,
    h: CAP + 96,
    body: { x: 54, y: CAP + 4, w: 84, h: 74 },
    pins: {
      a: { x: 14, y: CAP + 92, side: "bottom" },
      b: { x: 34, y: CAP + 92, side: "bottom" },
      c: { x: 54, y: CAP + 92, side: "bottom" },
      d: { x: 74, y: CAP + 92, side: "bottom" },
      e: { x: 94, y: CAP + 92, side: "bottom" },
      f: { x: 114, y: CAP + 92, side: "bottom" },
      g: { x: 134, y: CAP + 92, side: "bottom" },
      dp: { x: 155, y: CAP + 92, side: "bottom" },
      common: { x: 178, y: CAP + 92, side: "bottom" },
    },
  },
  tm1637: {
    w: 162,
    h: CAP + 84,
    body: { x: 10, y: CAP + 6, w: 142, h: 64 },
    pins: {
      clk: { x: 35, y: CAP + 80, side: "bottom" },
      dio: { x: 65, y: CAP + 80, side: "bottom" },
      vcc: { x: 95, y: CAP + 80, side: "bottom" },
      gnd: { x: 125, y: CAP + 80, side: "bottom" },
    },
  },
  ws2812: {
    w: 176,
    h: CAP + 72,
    body: { x: 10, y: CAP + 10, w: 156, h: 46 },
    pins: {
      data: { x: 48, y: CAP + 68, side: "bottom" },
      vcc: { x: 88, y: CAP + 68, side: "bottom" },
      gnd: { x: 128, y: CAP + 68, side: "bottom" },
    },
  },
};

const FALLBACK_SPEC: BaseSpec = {
  w: 136,
  h: 98,
  body: { x: 10, y: CAP, w: 118, h: 68 },
  pins: {},
};

/** True when a catalog part has bespoke breadboard-view artwork & layout (never generic box fallback). */
export function hasDedicatedPartArt(kind: PartKind): boolean {
  return Boolean(SPECS[kind]);
}

/** Compute full layout and pin coordinates for any placed part (including extra custom pins). */
export function partLayout(part: PartInstance): PartLayout {
  const base = SPECS[part.kind] ?? FALLBACK_SPEC;
  const defs = partPins(part);
  const slots: PartPinSlot[] = [];
  const extras: string[] = [];

  for (const p of defs) {
    const known = base.pins[p.name];
    if (known) {
      slots.push({
        name: p.name,
        x: known.x,
        y: known.y,
        side: known.side,
        shortLabel: SHORT_LABELS[p.name] ?? p.name.slice(0, 4).toUpperCase(),
      });
    } else {
      extras.push(p.name);
    }
  }

  // Place any unknown/custom pins neatly along the bottom edge.
  if (extras.length > 0) {
    const startX = 24;
    const step = Math.max(22, Math.floor((base.w - 48) / Math.max(1, extras.length - 1)));
    extras.forEach((name, idx) => {
      slots.push({
        name,
        x: extras.length === 1 ? base.w / 2 : startX + idx * step,
        y: base.h - 4,
        side: "bottom",
        shortLabel: SHORT_LABELS[name] ?? name.slice(0, 4).toUpperCase(),
      });
    });
  }

  return {
    w: base.w,
    h: base.h,
    captionH: CAP,
    body: base.body,
    pins: slots,
  };
}

const SIDE_ORDER: PinSide[] = ["top", "right", "bottom", "left"];

export function normalizeRot(rot?: number): 0 | 90 | 180 | 270 {
  if (!rot || !Number.isFinite(rot)) return 0;
  const r = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
  return (r === 90 || r === 180 || r === 270 ? r : 0);
}

/** Rotate a part's body, bounding dimensions, and pin coordinates clockwise around the illustration area (keeping caption upright). */
export function rotatedPartLayout(part: PartInstance, rot?: number): PartLayout {
  const r = normalizeRot(rot);
  const base = partLayout(part);
  if (r === 0) return base;

  const bw = base.w;
  const bh = base.h - base.captionH;
  const steps = r / 90;

  const mapPt = (x: number, y: number): { x: number; y: number } => {
    const lx = x;
    const ly = y - base.captionH;
    if (r === 90) return { x: bh - ly, y: base.captionH + lx };
    if (r === 180) return { x: bw - lx, y: base.captionH + (bh - ly) };
    return { x: ly, y: base.captionH + (bw - lx) }; // 270
  };

  const mapSide = (side: PinSide): PinSide => SIDE_ORDER[(SIDE_ORDER.indexOf(side) + steps) % 4]!;

  const outW = r === 90 || r === 270 ? bh : bw;
  const outBH = r === 90 || r === 270 ? bw : bh;

  const c1 = mapPt(base.body.x, base.body.y);
  const c2 = mapPt(base.body.x + base.body.w, base.body.y + base.body.h);
  const bx = Math.min(c1.x, c2.x);
  const by = Math.min(c1.y, c2.y);

  return {
    w: outW,
    h: base.captionH + outBH,
    captionH: base.captionH,
    body: { x: bx, y: by, w: Math.abs(c2.x - c1.x), h: Math.abs(c2.y - c1.y) },
    pins: base.pins.map((p) => {
      const m = mapPt(p.x, p.y);
      return { ...p, x: Math.round(m.x * 10) / 10, y: Math.round(m.y * 10) / 10, side: mapSide(p.side) };
    }),
  };
}

/** Primary signal pin connected on the board (prefers the required signal pin, e.g. TCS3200 OUT → D8). */
export function primaryBoardPin(part: PartInstance): string | undefined {
  const defs = partPins(part);
  for (const p of defs) {
    if (p.required && part.pins[p.name]) return part.pins[p.name];
  }
  for (const [k, v] of Object.entries(part.pins)) {
    if (!v || k === "vcc" || k === "gnd" || k === "cathode") continue;
    return v;
  }
  return undefined;
}

const LED_FILLS: Record<string, { body: string; hi: string; glow: string }> = {
  red: { body: "#db856c", hi: "#f8c4a6", glow: "#eb7d65" },
  green: { body: "#7ec495", hi: "#c3f0d2", glow: "#74d69c" },
  yellow: { body: "#e6be6b", hi: "#fae6b1", glow: "#f2c77e" },
  blue: { body: "#78b5cf", hi: "#bfe4f5", glow: "#7cc8e8" },
  white: { body: "#dfe3d8", hi: "#ffffff", glow: "#f0f2e9" },
};

const SEG_PATHS = [
  "M 10 8 H 36",
  "M 39 11 V 28",
  "M 39 34 V 51",
  "M 10 54 H 36",
  "M 7 34 V 51",
  "M 7 11 V 28",
  "M 10 31 H 36",
  "M 45 54 h 0.5",
];

function numProp(part: PartInstance, st: LiveState, key: string, fallback: number): number {
  const raw = st?.[key] ?? part.props[key];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
}

function boolProp(part: PartInstance, st: LiveState, key: string): boolean {
  if (st?.active !== undefined) return Boolean(st.active);
  return Boolean(st?.[key] ?? part.props[key]);
}

/** Original physical SVG illustration of each component, styled after design/prototype/art.js. */
export function PartIllustration({
  part,
  st,
  rot = 0,
  diag,
}: {
  part: PartInstance;
  st: LiveState;
  rot?: number;
  diag?: PartElectricalDiag;
}) {
  const r = normalizeRot(rot);
  const base = partLayout(part);
  const bw = base.w;
  const bh = base.h - base.captionH;
  const outW = r === 90 || r === 270 ? bh : bw;
  const outH = r === 90 || r === 270 ? bw : bh;
  const xf =
    r === 90
      ? `translate(${bh} 0) rotate(90)`
      : r === 180
        ? `translate(${bw} ${bh}) rotate(180)`
        : r === 270
          ? `translate(0 ${bw}) rotate(270)`
          : undefined;

  return (
    <svg
      className="part-art-svg"
      width={outW}
      height={outH}
      viewBox={`0 0 ${outW} ${outH}`}
      aria-hidden="true"
    >
      <g transform={xf}>{renderKind(part, st, bw, bh, diag)}</g>
    </svg>
  );
}

function renderKind(part: PartInstance, st: LiveState, w: number, h: number, diag?: PartElectricalDiag) {
  switch (part.kind) {
    case "resistor": {
      const ohms = typeof part.props.resistanceOhms === "number" ? part.props.resistanceOhms : 220;
      const [b1, b2, b3, b4] = resistorColorBands(ohms);
      const overload = diag?.status === "overload";
      return (
        <g data-resistor-ohms={ohms}>
          {/* Axial metal leads bending cleanly down into breadboard columns (4-column span) */}
          <path
            d="M 22.4 60 V 28 Q 22.4 22 27 22 H 57 Q 61.6 22 61.6 28 V 60"
            fill="none"
            stroke="#c2ccc0"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Classic peanut-shaped carbon-film resistor body */}
          <path
            d="M 24 15 C 27 15 29 16.4 33 16.4 H 51 C 55 16.4 57 15 60 15 C 63.2 15 64.5 18 64.5 22 C 64.5 26 63.2 29 60 29 C 57 29 55 27.6 51 27.6 H 33 C 29 27.6 27 29 24 29 C 20.8 29 19.5 26 19.5 22 C 19.5 18 20.8 15 24 15 Z"
            fill="#e4c794"
            stroke={overload ? "#e5534b" : "#876d44"}
            strokeWidth={overload ? 1.8 : 1.3}
          />
          {/* Subtle top specular highlight */}
          <line x1={25} y1={18.4} x2={59} y2={18.4} stroke="#f6e6c6" strokeWidth={1.6} strokeLinecap="round" opacity={0.65} />
          {/* Dynamic IEC 60062 4-band color code */}
          <rect x={26.5} y={15.8} width={4.2} height={12.4} rx={0.7} fill={b1} data-band="1" />
          <rect x={34.2} y={16.5} width={4.2} height={11} rx={0.7} fill={b2} data-band="2" />
          <rect x={41.9} y={16.5} width={4.2} height={11} rx={0.7} fill={b3} data-band="3" />
          <rect x={53.2} y={15.8} width={3.8} height={12.4} rx={0.7} fill={b4} data-band="4" />
          {/* Crisp micro resistance readout */}
          <text x={42} y={45} textAnchor="middle" className="part-silk-muted" style={{ fontSize: 8.2 }}>
            {formatResistance(ohms)}
          </text>
          {overload && (
            <g transform="translate(65 10)" data-overload="true">
              <polygon points="0,-6 6,5 -6,5" fill="#e5534b" stroke="#fff3d1" strokeWidth={0.9} />
              <text x={0} y={3.4} textAnchor="middle" fill="#ffffff" style={{ font: "800 7px var(--font-ui)" }}>!</text>
            </g>
          )}
        </g>
      );
    }

    case "capacitor": {
      const uf = typeof part.props.capacitanceUf === "number" ? part.props.capacitanceUf : 100;
      const charged = diag?.status === "charged";
      return (
        <g data-cap-uf={uf}>
          {/* Polarized radial leads: anode (+) slightly longer visual cue */}
          <path d="M 28.2 44 V 63" stroke="#c8d1c5" strokeWidth={2.5} strokeLinecap="round" />
          <path d="M 47.8 44 V 63" stroke="#b0bab0" strokeWidth={2.3} strokeLinecap="round" />
          {/* Electrolytic blue aluminum can */}
          <rect x={18} y={12} width={40} height={34} rx={6} fill="#2b5582" stroke={charged ? "#6ac5e0" : "#1a3654"} strokeWidth={1.5} />
          {/* Brushed aluminum scored safety vent top */}
          <ellipse cx={38} cy={12.5} rx={19.4} ry={5} fill="#cdd5cb" stroke="#5c6e64" strokeWidth={1.2} />
          <path d="M 28 12.5 H 48 M 38 9.2 V 15.8" stroke="#85958a" strokeWidth={1} />
          {/* Cathode negative polarity stripe */}
          <rect x={45} y={16.5} width={9.5} height={28.5} rx={1.5} fill="#c6d9ea" opacity={0.92} />
          <path d="M 47.5 23 H 52 M 47.5 31 H 52 M 47.5 39 H 52" stroke="#244a70" strokeWidth={1.7} strokeLinecap="round" />
          {/* Positive sign & capacitance silkscreen */}
          <path d="M 23.5 28 H 28.5 M 26 25.5 V 30.5" stroke="#e8f2fa" strokeWidth={1.5} strokeLinecap="round" />
          <text x={32} y={40} textAnchor="middle" className="part-silk-sm" style={{ fontSize: 6.8 }}>
            {formatCapacitance(uf)}
          </text>
        </g>
      );
    }

    case "diode": {
      const forward = diag?.status === "forward";
      const blocked = diag?.status === "reverse-blocked";
      return (
        <g>
          <path
            d="M 22.4 60 V 28 Q 22.4 22 27 22 H 57 Q 61.6 22 61.6 28 V 60"
            fill="none"
            stroke="#c2ccc0"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Black axial 1N4007 epoxy package */}
          <rect
            x={21}
            y={15}
            width={42}
            height={14}
            rx={3.5}
            fill="#27302e"
            stroke={forward ? "#7ec495" : blocked ? "#e5534b" : "#5a6b63"}
            strokeWidth={1.4}
          />
          {/* Iconic silver cathode band on right (cathode) side */}
          <rect x={51.5} y={15.5} width={5.5} height={13} rx={0.6} fill="#d6dcd4" />
          {/* Subtle anode->cathode schematic arrow */}
          <path d="M 33 18.5 L 41 22 L 33 25.5 Z M 42.5 18.5 V 25.5" fill="#7c9186" stroke="#7c9186" strokeWidth={1.1} />
          <text x={42} y={45} textAnchor="middle" className="part-silk-muted" style={{ fontSize: 8 }}>
            {blocked ? "BLOCKED" : "1N4007"}
          </text>
        </g>
      );
    }

    case "servo": {
      const angle = typeof st?.angle === "number"
        ? st.angle
        : typeof part.props.initialAngle === "number"
          ? part.props.initialAngle
          : 90;
      const rot = -angle + 90;
      return (
        <g>
          <path d="M 6 20 H 24 M 6 36 H 24 M 6 52 H 24" stroke="#6c7567" strokeWidth={2.2} strokeLinecap="round" />
          <rect x={16} y={24} width={12} height={22} rx={2.5} fill="#a88650" stroke="#70583d" strokeWidth={1.1} />
          <rect x={118} y={24} width={12} height={22} rx={2.5} fill="#a88650" stroke="#70583d" strokeWidth={1.1} />
          <circle cx={21} cy={35} r={2.3} fill="#463826" />
          <circle cx={125} cy={35} r={2.3} fill="#463826" />
          <rect x={25} y={10} width={96} height={52} rx={5} fill="#c79d59" stroke="#8c6d39" strokeWidth={1.3} />
          <rect x={23} y={10} width={100} height={12} rx={3} fill="#70583d" stroke="#53412c" strokeWidth={1} />
          <line x1={30} y1={25} x2={116} y2={25} stroke="#ecd299" strokeWidth={1.2} opacity={0.65} />
          <circle cx={72} cy={37} r={17} fill="#e3d9ae" stroke="#857c5e" strokeWidth={1.1} />
          <g transform={`rotate(${rot} 72 37)`}>
            <path
              d="M 41 42 L 101 29 A 4 4 0 0 1 104 37 L 44 50 A 4 4 0 0 1 41 42 Z"
              fill="#e9e6cc"
              stroke="#6c735f"
              strokeWidth={1.2}
            />
            <circle cx={51} cy={43.5} r={1.6} fill="#7f8772" />
            <circle cx={93} cy={34.5} r={1.6} fill="#7f8772" />
          </g>
          <circle cx={72} cy={37} r={4} fill="#657163" stroke="#3c473e" strokeWidth={0.9} />
          <line x1={69.5} y1={37} x2={74.5} y2={37} stroke="#d4d7c5" strokeWidth={0.9} />
        </g>
      );
    }

    case "tcs3200": {
      const r = typeof part.props.r === "number" ? part.props.r : 0;
      const g = typeof part.props.g === "number" ? part.props.g : 0;
      const b = typeof part.props.b === "number" ? part.props.b : 0;
      const hasColor = r + g + b > 0;
      const rgb = hasColor ? `rgb(${r},${g},${b})` : "#2e4641";
      return (
        <g>
          {[14, 32, 50, 68, 86].map((py) => (
            <line key={py} x1={6} y1={py} x2={22} y2={py} stroke="#b6bfa9" strokeWidth={2.2} />
          ))}
          <line x1={56} y1={94} x2={56} y2={102} stroke="#b6bfa9" strokeWidth={2.2} />
          <line x1={96} y1={94} x2={96} y2={102} stroke="#b6bfa9" strokeWidth={2.2} />
          <rect x={16} y={4} width={120} height={92} rx={5} fill="#78989c" stroke="#4f6c70" strokeWidth={1.4} />
          <rect x={19} y={7} width={114} height={86} rx={3} fill="none" stroke="#aec3b8" strokeWidth={0.9} opacity={0.55} />
          <rect x={18} y={8} width={8} height={84} rx={1.5} fill="#344a4d" />
          {(
            [
              [42, 22],
              [116, 22],
              [42, 78],
              [116, 78],
            ] as const
          ).map(([lx, ly], idx) => (
            <g key={idx}>
              <rect x={lx - 6} y={ly - 6} width={12} height={12} rx={2.5} fill="#cdd2bc" stroke="#536866" strokeWidth={0.9} />
              <circle cx={lx} cy={ly} r={3.8} fill="#efe7b7" />
              <circle cx={lx} cy={ly} r={1.8} fill="#fffbe0" />
            </g>
          ))}
          <rect x={58} y={28} width={42} height={42} rx={3.5} fill="#293a37" stroke="#1b2926" strokeWidth={1.2} />
          <rect x={67} y={37} width={24} height={24} rx={2} fill={rgb} stroke="#9fb5ad" strokeWidth={1} />
          <path d="M 70 40 L 78 40 L 70 48 Z" fill="#ffffff" opacity={0.22} />
          <text x={79} y={86} textAnchor="middle" className="part-silk">TCS3200</text>
        </g>
      );
    }

    case "hx711-load-cell": {
      const grams = typeof part.props.massGrams === "number" ? part.props.massGrams : 0;
      const loadRatio = Math.min(1, Math.max(0, grams / 500));
      return (
        <g>
          {[26, 56, 86, 116].map((px) => (
            <line key={px} x1={px} y1={72} x2={px} y2={82} stroke="#b6bfa9" strokeWidth={2.2} />
          ))}
          <rect x={10} y={8} width={76} height={66} rx={4} fill="#7d9474" stroke="#52664b" strokeWidth={1.4} />
          <rect x={13} y={11} width={70} height={60} rx={2.5} fill="none" stroke="#bfcdb1" strokeWidth={0.9} opacity={0.55} />
          <g>
            {[0, 1, 2, 3, 4].map((i) => (
              <g key={i}>
                <rect x={31 + i * 6.5} y={24} width={2.4} height={3.5} fill="#c8ceb8" />
                <rect x={31 + i * 6.5} y={45.5} width={2.4} height={3.5} fill="#c8ceb8" />
              </g>
            ))}
            <rect x={28} y={27} width={36} height={19} rx={2} fill="#313d32" stroke="#1e271f" strokeWidth={1} />
            <text x={46} y={39.5} textAnchor="middle" className="part-silk-sm">HX711</text>
          </g>
          <path d="M 86 24 H 95 M 86 33 H 95 M 86 42 H 95 M 86 51 H 95" stroke="#c79d59" strokeWidth={1.5} />
          <rect x={95} y={14} width={40} height={54} rx={3} fill="#bcc5b7" stroke="#647367" strokeWidth={1.3} />
          <circle cx={115} cy={31} r={5} fill="#4c5c53" />
          <circle cx={115} cy={51} r={5} fill="#4c5c53" />
          <rect x={112.5} y={31} width={5} height={20} fill="#4c5c53" />
          <rect x={100} y={61} width={30} height={3.5} rx={1.5} fill="#627367" />
          {loadRatio > 0.01 && (
            <rect x={100} y={61} width={Math.max(3, 30 * loadRatio)} height={3.5} rx={1.5} fill="#e6be6b" />
          )}
          <text x={48} y={64} textAnchor="middle" className="part-silk">LOAD AMP</text>
        </g>
      );
    }

    case "solenoid-mosfet": {
      const extended = Boolean(st?.extended);
      const shift = extended ? 12 : 0;
      return (
        <g>
          {[18, 36, 54].map((py) => (
            <line key={py} x1={6} y1={py} x2={18} y2={py} stroke="#b6bfa9" strokeWidth={2.2} />
          ))}
          <rect x={16} y={10} width={32} height={52} rx={3} fill="#4b6b5e" stroke="#2f493f" strokeWidth={1.3} />
          <rect x={23} y={17} width={16} height={15} rx={1.5} fill="#26332e" />
          <rect x={25} y={14} width={12} height={4} rx={1} fill="#b8c0b4" />
          <circle cx={31} cy={46} r={3.2} fill={extended ? "#99d9b1" : "#5e756a"} />
          {extended && <circle cx={31} cy={46} r={7} fill="#99d9b1" opacity={0.3} />}
          <path d="M 48 25 H 58 M 48 47 H 58" stroke="#c79d59" strokeWidth={2} />
          <rect x={57} y={12} width={58} height={48} rx={4} fill="#96a395" stroke="#536257" strokeWidth={1.3} />
          <rect x={63} y={16} width={46} height={40} rx={2} fill="#c19470" stroke="#875a3b" strokeWidth={1.1} />
          {[71, 79, 87, 95, 103].map((wx) => (
            <line key={wx} x1={wx} y1={17} x2={wx} y2={55} stroke="#8f5c3a" strokeWidth={1.6} />
          ))}
          <rect
            x={114}
            y={30}
            width={14 + shift}
            height={12}
            rx={2.5}
            fill={extended ? "#efc376" : "#bec4ac"}
            stroke="#5d695e"
            strokeWidth={1.2}
          />
          <circle cx={124 + shift} cy={36} r={2} fill="#4b574d" />
        </g>
      );
    }

    case "led": {
      const on = Boolean(st?.on);
      const rawB = typeof st?.brightness === "number" ? st.brightness : on ? 1 : 0;
      const scale = diag?.brightnessScale !== undefined ? diag.brightnessScale : 1;
      const b = diag?.status === "reverse-blocked" ? 0 : rawB * scale;
      const overcurrent = diag?.status === "overcurrent";
      const colorName = typeof part.props.color === "string" ? part.props.color.toLowerCase() : "red";
      const pal = LED_FILLS[colorName] ?? LED_FILLS.red!;
      return (
        <g data-led-status={diag?.status ?? "idle"}>
          {b > 0.04 && (
            <circle cx={53} cy={32} r={24 + b * 11} fill={pal.glow} opacity={0.14 + 0.34 * b} />
          )}
          {/* Authentic LED metal legs: bent anode (+) on left, straight cathode (−) on right */}
          <path d="M 43 56 V 64 L 38.3 69 V 80" fill="none" stroke="#b7c3b5" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 63 56 V 64 L 67.7 69 V 80" fill="none" stroke="#a3b0a2" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          {/* LED translucent dome */}
          <path
            d="M 27 54 H 79 V 47 H 73 V 29 C 73 10 33 10 33 29 V 47 H 27 Z"
            fill={pal.body}
            fillOpacity={0.42 + 0.58 * b}
            stroke={overcurrent ? "#f59e0b" : "#6a4b41"}
            strokeWidth={overcurrent ? 1.9 : 1.4}
          />
          <path d="M 44 47 V 34 L 50 38 V 47 M 60 47 V 31 L 54 34" fill="none" stroke="#4f433d" strokeWidth={1.6} opacity={0.55} />
          <path d="M 41 22 Q 44 17 50 17" fill="none" stroke={pal.hi} strokeWidth={2.4} strokeLinecap="round" opacity={0.7 + 0.3 * b} />
          {/* Tinkercad-style over-current burst warning badge when LED lacks a current-limiting resistor */}
          {overcurrent && (
            <g transform="translate(80 18)" data-overcurrent="true">
              <path
                d="M 0 -13 L 3 -5 L 11 -8 L 6 -1 L 13 4 L 4 5 L 6 13 L 0 7 L -6 13 L -4 5 L -13 4 L -6 -1 L -11 -8 L -3 -5 Z"
                fill="#f59e0b"
                stroke="#b91c1c"
                strokeWidth={1.2}
                strokeLinejoin="round"
              />
              <circle cx={0} cy={0} r={5.5} fill="#dc2626" />
              <text x={0} y={3.1} textAnchor="middle" fill="#fffbeb" style={{ font: "800 9px var(--font-ui)" }}>!</text>
            </g>
          )}
        </g>
      );
    }

    case "potentiometer": {
      const pos = typeof part.props.position === "number" ? part.props.position : 0.5;
      const deg = -135 + pos * 270;
      return (
        <g>
          <path d="M 32 66 V 86 M 61 68 V 86 M 90 66 V 86" stroke="#c7a870" strokeWidth={2.8} strokeLinecap="round" />
          <rect x={24} y={56} width={74} height={14} rx={3} fill="#6b7b6f" stroke="#47554b" strokeWidth={1.2} />
          <circle cx={61} cy={38} r={28} fill="#9cad99" stroke="#55665a" strokeWidth={1.5} />
          <circle cx={61} cy={38} r={21} fill="#7e8f7f" stroke="#5b6d5f" strokeWidth={1} />
          {[-135, -90, -45, 0, 45, 90, 135].map((a) => {
            const rad = ((a - 90) * Math.PI) / 180;
            return (
              <line
                key={a}
                x1={61 + Math.cos(rad) * 23}
                y1={38 + Math.sin(rad) * 23}
                x2={61 + Math.cos(rad) * 26.5}
                y2={38 + Math.sin(rad) * 26.5}
                stroke="#e8ecd9"
                strokeWidth={1.2}
              />
            );
          })}
          <g transform={`rotate(${deg} 61 38)`}>
            <circle cx={61} cy={38} r={14.5} fill="#d0c9ac" stroke="#646958" strokeWidth={1.3} />
            <rect x={59} y={24.5} width={4} height={13} rx={1.5} fill="#36423b" />
          </g>
        </g>
      );
    }

    case "push-button": {
      const pressed = Boolean(st?.pressed);
      return (
        <g>
          <path d="M 36 58 V 76 M 74 58 V 76" stroke="#d4cfaf" strokeWidth={2.6} strokeLinecap="round" />
          <rect x={23} y={10} width={64} height={52} rx={5} fill="#909d90" stroke="#526156" strokeWidth={1.4} />
          {(
            [
              [31, 18],
              [79, 18],
              [31, 54],
              [79, 54],
            ] as const
          ).map(([rx, ry], i) => (
            <circle key={i} cx={rx} cy={ry} r={2.8} fill="#505e54" />
          ))}
          <circle
            cx={55}
            cy={pressed ? 37.5 : 36}
            r={pressed ? 15.5 : 17}
            fill={pressed ? "#efc376" : "#46574e"}
            stroke={pressed ? "#8a6d33" : "#2b3831"}
            strokeWidth={1.6}
          />
          <circle cx={55} cy={pressed ? 37.5 : 36} r={10} fill="none" stroke={pressed ? "#fff2cf" : "#6b7e73"} strokeWidth={1} opacity={0.6} />
        </g>
      );
    }

    case "fsr": {
      const force = typeof part.props.forceN === "number" ? part.props.forceN : 0;
      const ratio = Math.min(1, Math.max(0, force / 10));
      return (
        <g>
          <path d="M 48 54 L 34 86 M 62 56 L 62 86 M 76 54 L 90 86" stroke="#cbbe8d" strokeWidth={3.5} strokeLinecap="round" />
          <rect x={26} y={70} width={72} height={14} rx={2.5} fill="#b8aa7c" stroke="#6f6548" strokeWidth={1.1} />
          <circle cx={62} cy={35} r={27} fill="#6c7c72" stroke="#bdc3a5" strokeWidth={2.2} />
          {[-14, -7, 0, 7, 14].map((dy, i) => (
            <line
              key={dy}
              x1={44 + (i % 2) * 5}
              y1={35 + dy}
              x2={75 + (i % 2) * 5}
              y2={35 + dy}
              stroke={ratio > 0.05 ? "#efc376" : "#bdc3a5"}
              strokeWidth={1.8}
              strokeLinecap="round"
              opacity={0.6 + ratio * 0.4}
            />
          ))}
        </g>
      );
    }

    case "hc-sr04": {
      return (
        <g>
          {[28, 58, 88, 118].map((px) => (
            <line key={px} x1={px} y1={66} x2={px} y2={78} stroke="#b6bfa9" strokeWidth={2.2} />
          ))}
          <rect x={10} y={10} width={126} height={58} rx={4} fill="#789e9d" stroke="#4a6c6b" strokeWidth={1.4} />
          {[38, 108].map((cx, i) => (
            <g key={cx}>
              <circle cx={cx} cy={39} r={20} fill="#adb9af" stroke="#556960" strokeWidth={1.8} />
              <circle cx={cx} cy={39} r={14} fill="#5e7068" />
              <circle cx={cx} cy={39} r={7} fill="#3d4d46" />
              <text x={cx} y={64} textAnchor="middle" className="part-silk-sm">{i === 0 ? "T" : "R"}</text>
            </g>
          ))}
          <rect x={67} y={16} width={12} height={20} rx={4} fill="#d0d6c8" stroke="#5a6b63" strokeWidth={1} />
          <text x={73} y={56} textAnchor="middle" className="part-silk-sm">SR04</text>
        </g>
      );
    }

    case "dc-motor": {
      const angle = typeof st?.angle === "number" ? st.angle % 360 : 0;
      return (
        <g>
          <path d="M 6 14 H 20 M 6 33 H 20 M 6 52 H 20 M 52 58 V 78 M 80 58 V 78" stroke="#c7a870" strokeWidth={2.4} strokeLinecap="round" />
          <rect x={104} y={29} width={28} height={10} rx={2} fill="#d3b878" stroke="#7d6a3e" strokeWidth={1.2} />
          <rect x={95} y={21} width={12} height={26} rx={2} fill="#7f8f82" stroke="#4e5d52" strokeWidth={1.1} />
          <rect x={18} y={10} width={80} height={48} rx={7} fill="#a1ad9c" stroke="#5c6c61" strokeWidth={1.4} />
          <rect x={18} y={13} width={13} height={42} rx={3} fill="#66766b" />
          <line x1={38} y1={22} x2={88} y2={22} stroke="#c8d2c2" strokeWidth={1.6} opacity={0.7} />
          <text x={58} y={42} textAnchor="middle" className="part-silk">DC MOTOR</text>
          <g data-motor-rotor transform={`rotate(${angle} 116 34)`}>
            <circle cx={116} cy={34} r={14} fill="#4c6254" stroke="#273d32" />
            <path d="M 116 23 V 45 M 105 34 H 127" stroke="#e5d498" strokeWidth={2.6} />
            <circle cx={116} cy={34} r={3} fill="#f4e7b6" />
          </g>
        </g>
      );
    }

    case "ssd1306":
      return (
        <g>
          {[44, 70, 96, 122].map((px) => (
            <line key={px} x1={px} y1={82} x2={px} y2={90} stroke="#c8b98c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={9} y={5} width={148} height={80} rx={5} fill="#4a7092" stroke="#2d4963" strokeWidth={1.4} />
          {([
            [14, 10],
            [152, 10],
            [14, 80],
            [152, 80],
          ] as const).map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r={2.2} fill="#d8dcc8" stroke="#314b63" strokeWidth={0.8} />
          ))}
          <rect x={15} y={9} width={136} height={72} rx={3.5} fill="#1f2d32" stroke="#374f5c" strokeWidth={1} />
          <OledFrame state={st} x={19} y={13} width={128} height={64} />
        </g>
      );

    case "lcd-i2c": {
      const rows = part.props.rows === 4 ? 4 : 2;
      const cols = part.props.cols === 20 ? 20 : 16;
      return (
        <g>
          {[14, 32, 50, 68].map((py) => (
            <line key={py} x1={6} y1={py} x2={18} y2={py} stroke="#b6bfa9" strokeWidth={2.2} />
          ))}
          <rect x={14} y={6} width={138} height={70} rx={4} fill="#6c8c71" stroke="#455f4a" strokeWidth={1.4} />
          {(
            [
              [21, 13],
              [145, 13],
              [21, 69],
              [145, 69],
            ] as const
          ).map(([hx, hy], i) => (
            <circle key={i} cx={hx} cy={hy} r={2.5} fill="#d8dcc8" stroke="#475c4a" strokeWidth={0.8} />
          ))}
          <rect x={24} y={15} width={118} height={52} rx={3} fill="#2c3a30" />
          <rect x={30} y={21} width={106} height={40} rx={2} fill={st?.backlight ? "#c6e8a0" : "#829975"} stroke="#4d644e" strokeWidth={1} />
          {Array.from({ length: rows }, (_, row) => {
            const line = st?.[`line${row}`];
            return typeof line === "string" && (
              <text key={row} data-lcd-row={row} x={34} y={rows === 2 ? 37 + row * 13 : 30 + row * 9}
                className="part-lcd-text" style={{ fontSize: rows === 4 || cols === 20 ? 8 : 10 }}>
                {line}
              </text>
            );
          })}
        </g>
      );
    }

    // ---- Phase 2/3 Actuators ----
    case "buzzer": {
      const on = Boolean(st?.on);
      return (
        <g>
          <path d="M 38 56 V 78 M 74 56 V 78" stroke="#b6bfa9" strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={56} cy={35} r={28} fill="#2d3833" stroke="#53655b" strokeWidth={1.6} />
          <circle cx={56} cy={35} r={21} fill="none" stroke="#46574f" strokeWidth={1.2} />
          <circle cx={56} cy={35} r={8.5} fill="#141b18" stroke="#64756c" strokeWidth={1} />
          <circle cx={56} cy={35} r={3.2} fill={on ? "#f2cc74" : "#8f927a"} />
          <path d="M 70 19 H 77 M 73.5 15.5 V 22.5" stroke="#ded7b4" strokeWidth={1.4} strokeLinecap="round" />
          {on && (
            <g fill="none" stroke="#efc376" strokeWidth={1.8} strokeLinecap="round">
              <path d="M 88 22 Q 98 35 88 48" />
              <path d="M 94 17 Q 107 35 94 53" opacity={0.65} />
            </g>
          )}
        </g>
      );
    }

    case "rgb-led": {
      const hex = typeof st?.hex === "string" ? st.hex : "#000000";
      const br = typeof st?.brightness === "number" ? st.brightness : 0;
      const lit = br > 0.04 && hex !== "#000000";
      return (
        <g>
          {lit && <circle cx={62} cy={30} r={24 + br * 8} fill={hex} opacity={0.22 + br * 0.25} />}
          <path d="M 24 82 V 66 L 48 54 M 49 82 V 54 M 74 82 V 54 M 99 82 V 66 L 76 54" fill="none" stroke="#b5bfb0" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={38} cy={59} r={2.3} fill="#e26b5b" />
          <circle cx={49} cy={61} r={2.3} fill="#6ac48b" />
          <circle cx={74} cy={61} r={2.3} fill="#63a8dd" />
          <path
            d="M 34 55 H 90 V 48 H 84 V 29 C 84 10 40 10 40 29 V 48 H 34 Z"
            fill={lit ? hex : "#dce5de"}
            fillOpacity={lit ? 0.65 + br * 0.35 : 0.78}
            stroke="#596d62"
            strokeWidth={1.4}
          />
          {!lit && (
            <g>
              <circle cx={53} cy={35} r={5} fill="#e26b5b" opacity={0.85} />
              <circle cx={62} cy={26} r={5} fill="#6ac48b" opacity={0.85} />
              <circle cx={71} cy={35} r={5} fill="#63a8dd" opacity={0.85} />
            </g>
          )}
          <path d="M 48 22 Q 52 16 59 16" fill="none" stroke="#ffffff" strokeWidth={2.2} strokeLinecap="round" opacity={0.8} />
        </g>
      );
    }

    case "relay": {
      const on = Boolean(st?.energized);
      return (
        <g>
          {[18, 38, 58].map((py) => (
            <line key={py} x1={6} y1={py} x2={18} y2={py} stroke="#c8ba8c" strokeWidth={2.2} />
          ))}
          <rect x={16} y={6} width={132} height={68} rx={4} fill="#4d7363" stroke="#2f4a3f" strokeWidth={1.4} />
          {/* Blue Songle relay cube */}
          <rect x={30} y={13} width={78} height={54} rx={3} fill="#4d80a6" stroke="#2c4e69" strokeWidth={1.3} />
          <text x={69} y={24} textAnchor="middle" className="part-silk-sm">SRD-05VDC</text>
          {/* Animated SPDT contact diagram */}
          <path
            d={on ? "M 44 48 H 92" : "M 44 48 H 58 L 86 35 M 88 48 H 92"}
            fill="none"
            stroke="#eef6fa"
            strokeWidth={2.1}
            strokeLinecap="round"
          />
          <circle cx={44} cy={48} r={2.3} fill="#eef6fa" />
          <circle cx={92} cy={48} r={2.3} fill={on ? "#efc376" : "#b9d7e8"} />
          <circle cx={88} cy={35} r={2.3} fill="#b9d7e8" />
          {/* 3-way screw terminal block */}
          <rect x={115} y={12} width={27} height={56} rx={2.5} fill="#5c8e66" stroke="#35573c" strokeWidth={1.2} />
          {[24, 40, 56].map((ty, idx) => (
            <g key={ty}>
              <circle cx={128.5} cy={ty} r={6} fill="#c8cfbe" stroke="#4d5c50" strokeWidth={1} />
              <line x1={124.5} y1={ty - 2} x2={132.5} y2={ty + 2} stroke="#4b5a4e" strokeWidth={1.3} />
              <text x={112} y={ty + 2.5} textAnchor="end" className="part-silk-sm" style={{ fontSize: 5.5 }}>
                {idx === 0 ? "NO" : idx === 1 ? "C" : "NC"}
              </text>
            </g>
          ))}
          <circle cx={23} cy={28} r={2.6} fill="#7ec495" />
          <circle cx={23} cy={48} r={2.6} fill={on ? "#ef8363" : "#3a544a"} />
          {on && <circle cx={23} cy={48} r={6} fill="#ef8363" opacity={0.28} />}
        </g>
      );
    }

    case "stepper-28byj48": {
      const angle = Number(st?.angle ?? 0);
      const coils = Number(st?.coils ?? 0);
      return (
        <g>
          {[22, 48, 74, 100, 126, 152].map((px) => (
            <line key={px} x1={px} y1={72} x2={px} y2={86} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          {/* 28BYJ-48 silver metal motor can on left */}
          <rect x={8} y={29} width={78} height={18} rx={7} fill="#96a396" stroke="#4f5f54" strokeWidth={1.2} />
          <circle cx={15} cy={38} r={3} fill="#3c4a41" />
          <circle cx={79} cy={38} r={3} fill="#3c4a41" />
          <rect x={34} y={56} width={26} height={14} rx={2.5} fill="#4b7aa0" stroke="#2c4e69" strokeWidth={1.1} />
          <circle cx={47} cy={38} r={27} fill="#bcc5b7" stroke="#536459" strokeWidth={1.5} />
          <circle cx={47} cy={38} r={22} fill="none" stroke="#d5ddd0" strokeWidth={1} opacity={0.7} />
          <g transform={`rotate(${angle} 47 30)`}>
            <circle cx={47} cy={30} r={10} fill="#d6b974" stroke="#756132" strokeWidth={1.2} />
            <path d="M 47 21 V 30 H 55" fill="none" stroke="#3c341f" strokeWidth={2.2} strokeLinecap="round" />
            <circle cx={47} cy={30} r={2.2} fill="#3c341f" />
          </g>
          {/* 5-wire harness */}
          {[59, 62, 65, 68].map((wy, i) => (
            <path
              key={wy}
              d={`M 60 ${wy} H 98`}
              stroke={["#e08368", "#e8c468", "#7db8c9", "#9b8bc2"][i]}
              strokeWidth={1.6}
            />
          ))}
          {/* Blue ULN2003 driver board on right */}
          <rect x={96} y={8} width={70} height={66} rx={4} fill="#4b7599" stroke="#2b4a66" strokeWidth={1.4} />
          <rect x={110} y={18} width={26} height={36} rx={2} fill="#253038" stroke="#182026" strokeWidth={1} />
          <text x={123} y={39} textAnchor="middle" className="part-silk-sm" style={{ fontSize: 6 }}>2003</text>
          {[0, 1, 2, 3].map((i) => {
            const lit = Boolean(coils & (1 << i));
            return (
              <g key={i}>
                <circle cx={151} cy={19 + i * 12} r={3.2} fill={lit ? "#f0cf73" : "#2f4e66"} stroke="#9bbcd4" strokeWidth={0.7} />
                {lit && <circle cx={151} cy={19 + i * 12} r={6} fill="#f0cf73" opacity={0.28} />}
              </g>
            );
          })}
          <text x={131} y={66} textAnchor="middle" className="part-silk-sm">ULN2003</text>
          {/* Slim driver-header carrier strip linking ULN2003 outputs to the 6 pins */}
          <rect x={14} y={71} width={146} height={8} rx={2.5} fill="#3a6080" stroke="#254259" strokeWidth={1} />
        </g>
      );
    }

    // ---- Phase 2/3 Sensors & Inputs ----
    case "slide-switch": {
      const closed = boolProp(part, st, "closed");
      const knobX = closed ? 64 : 36;
      return (
        <g>
          <path d="M 40 50 V 70 M 59 50 V 64 M 78 50 V 70" stroke="#c8ab70" strokeWidth={2.6} strokeLinecap="round" />
          {/* Raised ribbed toggle */}
          <rect x={knobX} y={6} width={18} height={19} rx={2.5} fill="#2e3b35" stroke="#5b6f64" strokeWidth={1.2} />
          {[4, 9, 14].map((dx) => (
            <line key={dx} x1={knobX + dx} y1={9} x2={knobX + dx} y2={22} stroke="#74887c" strokeWidth={1.1} />
          ))}
          {/* Brushed metal body + mounting tabs */}
          <rect x={14} y={22} width={90} height={28} rx={4} fill="#9dae9e" stroke="#4f6055" strokeWidth={1.4} />
          <circle cx={23} cy={36} r={3} fill="#3d4c43" />
          <circle cx={95} cy={36} r={3} fill="#3d4c43" />
          <rect x={32} y={29} width={54} height={14} rx={3} fill="#28342e" />
          <rect x={knobX + 2} y={31} width={14} height={10} rx={2} fill={closed ? "#efc376" : "#6c7f74"} />
        </g>
      );
    }

    case "tilt-switch": {
      const tilted = boolProp(part, st, "tilted");
      return (
        <g>
          <path d="M 40 48 V 74 M 78 48 V 74" stroke="#c8b278" strokeWidth={2.6} strokeLinecap="round" />
          <g transform={`rotate(${tilted ? -34 : -10} 59 34)`}>
            <rect x={24} y={18} width={70} height={32} rx={9} fill="#aeb9ac" stroke="#4d5e54" strokeWidth={1.4} />
            <rect x={24} y={18} width={18} height={32} rx={6} fill="#c8a258" stroke="#6f5a2d" strokeWidth={1.1} />
            <line x1={46} y1={24} x2={84} y2={24} stroke="#dfe6da" strokeWidth={2} strokeLinecap="round" opacity={0.7} />
            <rect x={46} y={28} width={40} height={14} rx={7} fill="#2e3b35" />
            <circle cx={tilted ? 54 : 78} cy={35} r={5.5} fill={tilted ? "#efc376" : "#d0d8cc"} stroke="#5c6b61" strokeWidth={1} />
          </g>
          <text x={59} y={66} textAnchor="middle" className="part-silk-muted">
            {tilted ? "TILTED" : "LEVEL"}
          </text>
        </g>
      );
    }

    case "ldr": {
      const lux = numProp(part, st, "lux", 100);
      const ratio = Math.min(1, Math.max(0, lux / 2000));
      return (
        <g>
          {[30, 60, 90].map((px) => (
            <line key={px} x1={px} y1={62} x2={px} y2={82} stroke="#b5bfb0" strokeWidth={2.4} strokeLinecap="round" />
          ))}
          {/* Compact divider carrier bar */}
          <rect x={20} y={56} width={80} height={14} rx={3} fill="#4d7363" stroke="#304c41" strokeWidth={1.2} />
          {/* Warm ochre ceramic CdS cell disc */}
          {ratio > 0.15 && <circle cx={60} cy={31} r={27} fill="#f4d88c" opacity={0.14 + ratio * 0.22} />}
          <circle cx={60} cy={31} r={24} fill="#dbc28b" stroke="#856a41" strokeWidth={1.6} />
          <circle cx={60} cy={31} r={19} fill="#e8d6a7" stroke="#b09261" strokeWidth={0.9} />
          <path
            d="M 45 41 V 22 h 7 v 16 h 7 V 22 h 7 v 16 h 7 V 22 h 2"
            fill="none"
            stroke="#9e493c"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text x={60} y={66} textAnchor="middle" className="part-silk-sm">LDR</text>
        </g>
      );
    }

    case "tmp36": {
      const tempC = numProp(part, st, "temperatureC", 25);
      const fillRatio = Math.min(1, Math.max(0, (tempC + 40) / 165));
      return (
        <g>
          {[30, 59, 88].map((px) => (
            <line key={px} x1={px} y1={56} x2={px} y2={80} stroke="#b6c0b4" strokeWidth={2.5} strokeLinecap="round" />
          ))}
          {/* Dark charcoal TO-92 flat-front body */}
          <path d="M 27 22 A 32 14 0 0 1 91 22 V 58 H 27 Z" fill="#2d3833" stroke="#5b6d63" strokeWidth={1.5} />
          <rect x={31} y={19} width={56} height={5} rx={2} fill="#e59a5c" />
          {/* Mini live thermometer bar */}
          <rect x={36} y={30} width={8} height={20} rx={4} fill="#1d2622" stroke="#6f8277" strokeWidth={0.9} />
          <rect x={38} y={31 + (1 - fillRatio) * 14} width={4} height={4 + fillRatio * 14} rx={2} fill="#e57a5b" />
          <text x={68} y={40} textAnchor="middle" className="part-silk">TMP36</text>
          <text x={68} y={51} textAnchor="middle" className="part-silk-sm">{`${tempC.toFixed(0)}°C`}</text>
        </g>
      );
    }

    case "lm35": {
      const tempC = numProp(part, st, "temperatureC", 25);
      const fillRatio = Math.min(1, Math.max(0, tempC / 150));
      return (
        <g>
          <path d="M 41 56 L 30 80 M 59 56 V 80 M 77 56 L 88 80" stroke="#c8b47c" strokeWidth={2.5} strokeLinecap="round" />
          {/* Precision beveled silver-slate TO-92 body */}
          <rect x={26} y={10} width={66} height={48} rx={6} fill="#59706f" stroke="#354645" strokeWidth={1.5} />
          <rect x={30} y={13} width={58} height={9} rx={2.5} fill="#b5c5bf" />
          {/* Live cyan Celsius gauge */}
          <rect x={34} y={47} width={50} height={5} rx={2.5} fill="#2e3f3e" />
          <rect x={34} y={47} width={Math.max(4, 50 * fillRatio)} height={5} rx={2.5} fill="#7fd6ce" />
          <text x={59} y={35} textAnchor="middle" className="part-silk">LM35</text>
          <text x={59} y={44} textAnchor="middle" className="part-silk-sm">{`${tempC.toFixed(0)}°C`}</text>
        </g>
      );
    }

    case "pir": {
      const active = boolProp(part, st, "motion");
      return (
        <g>
          {[36, 67, 98].map((px) => (
            <line key={px} x1={px} y1={72} x2={px} y2={86} stroke="#c8b47c" strokeWidth={2.3} strokeLinecap="round" />
          ))}
          <rect x={14} y={12} width={106} height={62} rx={4} fill="#5b876b" stroke="#375743" strokeWidth={1.4} />
          {/* Dual orange HC-SR501 sensitivity/delay trimpots */}
          <rect x={18} y={54} width={11} height={11} rx={2} fill="#d99352" stroke="#7d4f25" strokeWidth={0.9} />
          <path d="M 21 59.5 H 26 M 23.5 57 V 62" stroke="#f7e3c8" strokeWidth={1} />
          <rect x={105} y={54} width={11} height={11} rx={2} fill="#d99352" stroke="#7d4f25" strokeWidth={0.9} />
          <path d="M 108 59.5 H 113 M 110.5 57 V 62" stroke="#f7e3c8" strokeWidth={1} />
          {/* Faceted white hemispherical Fresnel lens dome */}
          {active && <circle cx={67} cy={41} r={32} fill="#f2d484" opacity={0.28} />}
          <circle cx={67} cy={41} r={28} fill={active ? "#f6f2d8" : "#edf0e6"} stroke="#5e7266" strokeWidth={1.5} />
          <circle cx={67} cy={41} r={18} fill="none" stroke="#b3beb1" strokeWidth={1} />
          <circle cx={67} cy={41} r={9} fill="none" stroke="#b3beb1" strokeWidth={0.9} />
          <path d="M 41 41 H 93 M 67 15 V 67 M 48 22 L 86 60 M 86 22 L 48 60" stroke="#b3beb1" strokeWidth={0.9} />
          <circle cx={23} cy={22} r={3} fill={active ? "#ef8363" : "#3a5a47"} />
        </g>
      );
    }

    case "ir-obstacle": {
      const active = boolProp(part, st, "detected");
      return (
        <g>
          {[38, 73, 108].map((px) => (
            <line key={px} x1={px} y1={66} x2={px} y2={80} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          {/* Forward-pointing IR emitter & receiver LEDs */}
          <rect x={36} y={4} width={18} height={22} rx={9} fill="#e0eae4" stroke="#5b6f64" strokeWidth={1.3} />
          <rect x={92} y={4} width={18} height={22} rx={9} fill="#2b3742" stroke="#667b8e" strokeWidth={1.3} />
          {active && <path d="M 59 11 Q 73 4 87 11" fill="none" stroke="#efc376" strokeWidth={1.6} strokeDasharray="3 2" />}
          {/* Blue FC-51 PCB */}
          <rect x={14} y={20} width={118} height={48} rx={4} fill="#4c7a99" stroke="#2c4d64" strokeWidth={1.4} />
          {/* Blue crosshead trimpot */}
          <rect x={28} y={30} width={22} height={22} rx={2.5} fill="#355f80" stroke="#9ec4dc" strokeWidth={1} />
          <circle cx={39} cy={41} r={7} fill="#dce6eb" />
          <path d="M 35 41 H 43 M 39 37 V 45" stroke="#48687d" strokeWidth={1.5} />
          {/* LM393 comparator IC */}
          <rect x={64} y={32} width={28} height={18} rx={2} fill="#242f36" stroke="#161e24" strokeWidth={1} />
          <text x={78} y={43.5} textAnchor="middle" className="part-silk-sm" style={{ fontSize: 6 }}>LM393</text>
          <circle cx={112} cy={35} r={3.2} fill="#7ec495" />
          <circle cx={112} cy={49} r={3.2} fill={active ? "#ef8363" : "#2f5066"} />
          {active && <circle cx={112} cy={49} r={6.5} fill="#ef8363" opacity={0.3} />}
          <text x={73} y={62} textAnchor="middle" className="part-silk-sm">IR OBSTACLE</text>
        </g>
      );
    }

    case "ir-line": {
      const active = boolProp(part, st, "detected");
      return (
        <g>
          {[36, 71, 106].map((px) => (
            <line key={px} x1={px} y1={68} x2={px} y2={82} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={14} y={6} width={114} height={46} rx={4} fill="#4a7062" stroke="#2d483e" strokeWidth={1.4} />
          {/* TCRT5000 dual-eye black optical hood */}
          <rect x={26} y={14} width={48} height={28} rx={4} fill="#232e2a" stroke="#5f736a" strokeWidth={1.2} />
          <circle cx={40} cy={28} r={7.5} fill="#95c4d8" stroke="#4a6c7a" strokeWidth={1} />
          <circle cx={60} cy={28} r={7.5} fill="#364652" stroke="#758a99" strokeWidth={1} />
          {/* Trimpot & status LED */}
          <rect x={86} y={18} width={18} height={18} rx={2} fill="#3d6884" stroke="#9ec4dc" strokeWidth={0.9} />
          <path d="M 91 27 H 99 M 95 23 V 31" stroke="#eef4f7" strokeWidth={1.3} />
          <circle cx={114} cy={27} r={3.5} fill={active ? "#ef8363" : "#345046"} />
          {active && <circle cx={114} cy={27} r={7} fill="#ef8363" opacity={0.3} />}
          {/* High-contrast floor track bar underneath */}
          <rect x={18} y={56} width={106} height={14} rx={3} fill="#e6eae0" stroke="#627368" strokeWidth={1.1} />
          <rect x={54} y={56} width={34} height={14} fill={active ? "#1f2925" : "#4f5f58"} />
          <text x={71} y={66} textAnchor="middle" className="part-silk-sm">{active ? "LINE" : "TRACK"}</text>
        </g>
      );
    }

    case "sound-sensor": {
      const level = numProp(part, st, "level", 0);
      const active = boolProp(part, st, "active");
      const bars = Math.round((level / 100) * 4);
      return (
        <g>
          {[31, 61, 91, 121].map((px) => (
            <line key={px} x1={px} y1={66} x2={px} y2={80} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={28} y={10} width={112} height={58} rx={4} fill="#53818e" stroke="#325560" strokeWidth={1.4} />
          {/* Prominent round silver electret microphone capsule on left */}
          <circle cx={34} cy={39} r={22} fill="#bcc5b8" stroke="#4d5e54" strokeWidth={1.6} />
          <circle cx={34} cy={39} r={15} fill="#27322d" />
          {([
            [29, 34],
            [39, 34],
            [34, 39],
            [29, 44],
            [39, 44],
          ] as const).map(([mx, my], i) => (
            <circle key={i} cx={mx} cy={my} r={1.6} fill="#7e9186" />
          ))}
          {/* Trimpot + acoustic level meter */}
          <rect x={68} y={18} width={22} height={22} rx={2.5} fill="#396482" stroke="#9ec5dc" strokeWidth={1} />
          <path d="M 74 29 H 84 M 79 24 V 34" stroke="#eef5f7" strokeWidth={1.4} />
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={i}
              x={101 + i * 7}
              y={35 - i * 4}
              width={4.5}
              height={8 + i * 4}
              rx={1.5}
              fill={i < bars ? "#efc376" : "#355560"}
            />
          ))}
          <circle cx={130} cy={52} r={3.2} fill={active ? "#ef8363" : "#32535e"} />
          <text x={92} y={60} textAnchor="middle" className="part-silk-sm">SOUND MIC</text>
        </g>
      );
    }

    case "mq-2": {
      const ppm = numProp(part, st, "gasPpm", 300);
      const active = boolProp(part, st, "active");
      const heat = Math.min(1, Math.max(0.15, ppm / 3000));
      return (
        <g>
          {[30, 59, 89, 118].map((px) => (
            <line key={px} x1={px} y1={68} x2={px} y2={82} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          {/* Terracotta/red MQ-2 breakout PCB */}
          <rect x={14} y={10} width={120} height={60} rx={4} fill="#965146" stroke="#5e3028" strokeWidth={1.4} />
          {/* Stainless-steel wire-mesh gas sensor cylinder */}
          <circle cx={52} cy={40} r={24} fill="#b8c1b5" stroke="#4c5c52" strokeWidth={1.6} />
          <circle cx={52} cy={40} r={18} fill="#8f9c90" stroke="#5c6c62" strokeWidth={1} />
          <circle cx={52} cy={40} r={10} fill="#e89458" opacity={0.25 + heat * 0.5} />
          {[-10, -3, 4, 11].map((d) => (
            <g key={d}>
              <line x1={35} y1={40 + d} x2={69} y2={40 + d} stroke="#4e5e54" strokeWidth={0.95} />
              <line x1={52 + d} y1={23} x2={52 + d} y2={57} stroke="#4e5e54" strokeWidth={0.95} />
            </g>
          ))}
          <rect x={90} y={18} width={22} height={22} rx={2.5} fill="#3d6785" stroke="#a6cadf" strokeWidth={1} />
          <path d="M 96 29 H 106 M 101 24 V 34" stroke="#eef5f7" strokeWidth={1.4} />
          <circle cx={122} cy={28} r={3.3} fill={active ? "#f2cc74" : "#5e332c"} />
          <text x={105} y={58} textAnchor="middle" className="part-silk">MQ-2</text>
        </g>
      );
    }

    case "soil-moisture": {
      const moisture = numProp(part, st, "moisture", 30);
      const active = boolProp(part, st, "active");
      const wetH = Math.round((moisture / 100) * 34);
      return (
        <g>
          {[80, 102, 124, 146].map((px) => (
            <line key={px} x1={px} y1={70} x2={px} y2={86} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          {/* Iconic Y-shaped two-pronged gold soil fork on left */}
          <rect x={12} y={8} width={48} height={17} rx={3} fill="#4d7363" stroke="#2f4a3f" strokeWidth={1.3} />
          <path d="M 16 25 H 32 V 62 L 24 72 L 16 62 Z" fill="#d9b96f" stroke="#856b32" strokeWidth={1.3} />
          <path d="M 40 25 H 56 V 62 L 48 72 L 40 62 Z" fill="#d9b96f" stroke="#856b32" strokeWidth={1.3} />
          {wetH > 2 && (
            <g opacity={0.55}>
              <rect x={18.5} y={62 - wetH} width={11} height={wetH} rx={2} fill="#6ac5e0" />
              <rect x={42.5} y={62 - wetH} width={11} height={wetH} rx={2} fill="#6ac5e0" />
            </g>
          )}
          {/* Jumper pair connecting fork to LM393 comparator board */}
          <path d="M 60 14 H 73 M 60 20 H 73" stroke="#e2a66d" strokeWidth={1.8} />
          <rect x={71} y={8} width={83} height={64} rx={4} fill="#4d7999" stroke="#2c4c63" strokeWidth={1.4} />
          <rect x={82} y={18} width={22} height={22} rx={2.5} fill="#365e7d" stroke="#9ec4dc" strokeWidth={1} />
          <path d="M 88 29 H 98 M 93 24 V 34" stroke="#eef5f7" strokeWidth={1.4} />
          <rect x={112} y={20} width={20} height={18} rx={2} fill="#25313a" />
          <circle cx={142} cy={28} r={3.2} fill={active ? "#75d4ef" : "#31536b"} />
          <text x={112} y={59} textAnchor="middle" className="part-silk-sm">SOIL AMP</text>
        </g>
      );
    }

    case "rain-sensor": {
      const wetness = numProp(part, st, "wetness", 0);
      const active = boolProp(part, st, "active");
      const dropScale = 0.8 + (wetness / 100) * 0.4;
      return (
        <g>
          {[30, 59, 89, 118].map((px) => (
            <line key={px} x1={px} y1={70} x2={px} y2={84} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={14} y={6} width={120} height={66} rx={4} fill="#354b44" stroke="#5b756c" strokeWidth={1.4} />
          {/* Dense interwoven gold PCB trace combs */}
          {[24, 34, 44, 54, 64, 74, 84, 94, 104].map((tx, i) => (
            <line
              key={tx}
              x1={tx}
              y1={i % 2 === 0 ? 14 : 20}
              x2={tx}
              y2={i % 2 === 0 ? 58 : 64}
              stroke="#cab372"
              strokeWidth={3}
              strokeLinecap="round"
            />
          ))}
          {/* Water droplets brightening with wetness */}
          <g transform={`translate(48 34) scale(${dropScale})`} opacity={wetness > 5 ? 0.96 : 0.45}>
            <path d="M 0 -13 C 0 -13 -10 0 -10 6 A 10 10 0 0 0 10 6 C 10 0 0 -13 0 -13 Z" fill="#6ac5e0" stroke="#255d70" strokeWidth={1.2} />
            <circle cx={-3} cy={4} r={2} fill="#d8f5ff" opacity={0.75} />
          </g>
          <g transform={`translate(82 44) scale(${dropScale * 0.78})`} opacity={wetness > 5 ? 0.96 : 0.45}>
            <path d="M 0 -11 C 0 -11 -8 0 -8 5 A 8 8 0 0 0 8 5 C 8 0 0 -11 0 -11 Z" fill="#82d4eb" stroke="#255d70" strokeWidth={1.2} />
          </g>
          <circle cx={121} cy={22} r={3.5} fill={active ? "#75d4ef" : "#283934"} />
          <text x={119} y={58} textAnchor="middle" className="part-silk-sm">RAIN</text>
        </g>
      );
    }

    case "flame-sensor": {
      const intensity = numProp(part, st, "intensity", 0);
      const active = boolProp(part, st, "active");
      const glow = Math.min(1, intensity / 100);
      return (
        <g>
          {[30, 59, 89, 118].map((px) => (
            <line key={px} x1={px} y1={66} x2={px} y2={80} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={24} y={10} width={110} height={58} rx={4} fill="#7d4b4b" stroke="#4d2c2c" strokeWidth={1.4} />
          {/* Black domed IR flame photodiode protruding on left */}
          <path d="M 10 39 C 10 27 28 27 28 39 C 28 51 10 51 10 39 Z" fill="#232c2f" stroke="#64757a" strokeWidth={1.4} />
          <circle cx={17} cy={35} r={2.4} fill="#8ba0a6" opacity={0.8} />
          {/* Stylized flame icon */}
          {glow > 0.05 && <circle cx={58} cy={36} r={19} fill="#f09250" opacity={0.18 + glow * 0.25} />}
          <path
            d="M 59 17 C 66 26 70 32 70 39 A 11.5 11.5 0 0 1 47 39 C 47 33 51 28 54 24 C 55 27 57 29 58 27 C 59 24 59 20 59 17 Z"
            fill={glow > 0.05 ? "#ef8348" : "#c76c44"}
            stroke="#59281a"
            strokeWidth={1.1}
          />
          <path d="M 59 30 C 62 34 64 37 64 40 A 5.2 5.2 0 0 1 53.6 40 C 53.6 37 56 34 59 30 Z" fill="#f6d27a" />
          {/* Trimpot & DO LED */}
          <rect x={86} y={18} width={22} height={22} rx={2.5} fill="#3b6582" stroke="#9ec5dc" strokeWidth={1} />
          <path d="M 92 29 H 102 M 97 24 V 34" stroke="#eef5f7" strokeWidth={1.4} />
          <circle cx={121} cy={29} r={3.3} fill={active ? "#f2cc74" : "#4d2c2c"} />
          <text x={98} y={57} textAnchor="middle" className="part-silk-sm">FLAME</text>
        </g>
      );
    }

    case "hall-switch": {
      const active = boolProp(part, st, "magnet");
      return (
        <g>
          {[35, 66, 97].map((px) => (
            <line key={px} x1={px} y1={64} x2={px} y2={78} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={16} y={14} width={100} height={52} rx={4} fill="#4b7285" stroke="#2d4957" strokeWidth={1.4} />
          {/* Tiny 3-pin A3144 Hall IC chip */}
          <rect x={28} y={24} width={24} height={22} rx={2.5} fill="#242e33" stroke="#5b6e78" strokeWidth={1.1} />
          <text x={40} y={38} textAnchor="middle" className="part-silk-sm" style={{ fontSize: 6 }}>3144</text>
          {/* Miniature horseshoe magnet icon */}
          <path d="M 74 48 V 30 A 13 13 0 0 1 100 30 V 48 H 92 V 30 A 5 5 0 0 0 82 30 V 48 Z" fill="#d96958" stroke="#783228" strokeWidth={1.2} />
          <rect x={74} y={40} width={8} height={8} fill="#d2d9cf" stroke="#556459" strokeWidth={0.9} />
          <rect x={92} y={40} width={8} height={8} fill="#d2d9cf" stroke="#556459" strokeWidth={0.9} />
          {active && (
            <path d="M 55 30 Q 65 25 71 30 M 55 39 Q 65 44 71 39" fill="none" stroke="#f2d079" strokeWidth={1.6} strokeLinecap="round" />
          )}
          <circle cx={106} cy={22} r={3.2} fill={active ? "#99d9b1" : "#2f4d5c"} />
          <text x={46} y={59} textAnchor="middle" className="part-silk-sm">HALL</text>
        </g>
      );
    }

    case "reed-switch": {
      const closed = boolProp(part, st, "magnet");
      return (
        <g>
          {/* Bent copper/gold axial leads going down to pins */}
          <path d="M 38 70 V 48 L 22 34 H 32 M 94 70 V 48 L 110 34 H 100" fill="none" stroke="#cdb678" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
          {/* Clear pale-mint glass capsule */}
          <rect x={28} y={16} width={76} height={36} rx={18} fill="#d6ebe4" fillOpacity={0.85} stroke="#59756c" strokeWidth={1.6} />
          <path d="M 42 23 H 90" stroke="#ffffff" strokeWidth={2.2} strokeLinecap="round" opacity={0.8} />
          {/* Overlapping gold ferromagnetic reed blades */}
          <path
            d={closed ? "M 30 34 H 75 M 57 34 H 102" : "M 30 30 H 73 M 59 38 H 102"}
            stroke={closed ? "#e5a644" : "#b8883b"}
            strokeWidth={3.2}
            strokeLinecap="round"
          />
          {closed && <circle cx={66} cy={34} r={5} fill="#efc376" opacity={0.45} />}
          <text x={66} y={65} textAnchor="middle" className="part-silk-muted">
            {closed ? "CLOSED" : "REED"}
          </text>
        </g>
      );
    }

    case "joystick": {
      const x = numProp(part, st, "x", 0);
      const y = numProp(part, st, "y", 0);
      const pressed = Boolean(st?.pressed ?? part.props.pressed);
      const dx = (x / 100) * 12;
      const dy = -(y / 100) * 12;
      return (
        <g>
          {[24, 49, 74, 99, 124].map((px) => (
            <line key={px} x1={px} y1={74} x2={px} y2={90} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={18} y={6} width={112} height={70} rx={5} fill="#3d524c" stroke="#627a72" strokeWidth={1.4} />
          {([
            [26, 14],
            [122, 14],
            [26, 68],
            [122, 68],
          ] as const).map(([hx, hy], i) => (
            <circle key={i} cx={hx} cy={hy} r={2.6} fill="#d6c286" stroke="#2c3a35" strokeWidth={0.8} />
          ))}
          {/* Side X & Y miniature potentiometers */}
          <rect x={30} y={24} width={9} height={34} rx={2} fill="#6b8075" stroke="#2c3a35" strokeWidth={0.9} />
          <rect x={57} y={10} width={34} height={8} rx={2} fill="#6b8075" stroke="#2c3a35" strokeWidth={0.9} />
          {/* Gimbal well + live domed thumbstick cap */}
          <circle cx={74} cy={43} r={25} fill="#25302c" stroke="#5a6e64" strokeWidth={1.2} />
          <g transform={`translate(${dx} ${dy})`}>
            <circle
              cx={74}
              cy={43}
              r={pressed ? 16.5 : 18.5}
              fill={pressed ? "#4e6257" : "#35443d"}
              stroke={pressed ? "#efc376" : "#8d9e94"}
              strokeWidth={1.5}
            />
            <circle cx={74} cy={43} r={11} fill="#46584f" stroke="#6e8076" strokeWidth={1} />
            <circle cx={74} cy={43} r={4} fill="#2c3832" />
          </g>
        </g>
      );
    }

    case "rotary-encoder": {
      const detents = Number(st?.detents ?? part.props.position ?? 0);
      const pressed = Boolean(st?.pressed ?? part.props.pressed);
      const deg = detents * 15;
      return (
        <g>
          {[24, 49, 74, 99, 124].map((px) => (
            <line key={px} x1={px} y1={70} x2={px} y2={86} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={18} y={8} width={112} height={64} rx={5} fill="#48697a" stroke="#2c4654" strokeWidth={1.4} />
          <circle cx={27} cy={17} r={2.6} fill="#d6c286" />
          <circle cx={121} cy={17} r={2.6} fill="#d6c286" />
          {/* EC11 brushed metal bracket */}
          <rect x={42} y={12} width={64} height={56} rx={5} fill="#9aa89b" stroke="#4f5f54" strokeWidth={1.3} />
          {/* Rotating knurled cylindrical knob */}
          <g transform={`rotate(${deg} 74 40)`}>
            <circle cx={74} cy={40} r={22} fill="#5e7065" stroke="#2f3e36" strokeWidth={1.5} />
            <circle cx={74} cy={40} r={22} fill="none" stroke="#d5ddd2" strokeWidth={2.2} strokeDasharray="2.5 4.4" />
            <circle cx={74} cy={40} r={13} fill={pressed ? "#778a7c" : "#44544b"} stroke={pressed ? "#efc376" : "#2f3d36"} strokeWidth={1.2} />
            <line x1={74} y1={21} x2={74} y2={35} stroke="#efc376" strokeWidth={2.8} strokeLinecap="round" />
          </g>
        </g>
      );
    }

    case "keypad-4x4": {
      const activeKey = Number(st?.key ?? part.props.key ?? 0);
      const pinXs = [18, 40, 62, 84, 106, 128, 150, 172];
      return (
        <g>
          {/* 8-conductor flat flex ribbon cable fanning out cleanly to every pin socket */}
          {pinXs.map((px, i) => {
            const topX = 70 + i * 7;
            return (
              <path
                key={px}
                d={`M ${topX} 80 V 87 L ${px} 96 V 102`}
                fill="none"
                stroke="#b0bab0"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}
          <rect x={64} y={76} width={62} height={9} rx={1.5} fill="#8a968b" stroke="#536358" strokeWidth={1} />
          {/* 4x4 dark membrane keypad housing */}
          <rect x={37} y={4} width={116} height={74} rx={5} fill="#2b3732" stroke="#5b6e64" strokeWidth={1.4} />
          {KEYPAD_KEYS.map((symbol, i) => {
            const col = i % 4;
            const row = Math.floor(i / 4);
            const kx = 44 + col * 26;
            const ky = 9 + row * 16.2;
            const down = activeKey === i + 1;
            const fill = down ? "#efc376" : col === 3 ? "#bd6858" : "#64898d";
            return (
              <g key={symbol}>
                <rect x={kx} y={ky} width={23} height={13.8} rx={2.5} fill={fill} stroke="#1d2622" strokeWidth={0.9} />
                <text
                  x={kx + 11.5}
                  y={ky + 9.8}
                  textAnchor="middle"
                  className={down ? "part-silk-dark" : "part-silk"}
                  style={{ fontSize: 8.5 }}
                >
                  {symbol}
                </text>
              </g>
            );
          })}
        </g>
      );
    }

    case "ds3231": {
      const detail = typeof st?.dateTime === "string" ? st.dateTime.slice(11, 19) : "";
      return (
        <g>
          {[30, 59, 89, 118].map((px) => (
            <line key={px} x1={px} y1={68} x2={px} y2={82} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={14} y={8} width={120} height={62} rx={4} fill="#497b8c" stroke="#2c515e" strokeWidth={1.4} />
          {/* Large shiny silver CR2032 coin-cell battery holder */}
          <circle cx={49} cy={38} r={21} fill="#cfd6cb" stroke="#54655b" strokeWidth={1.6} />
          <circle cx={49} cy={38} r={16.5} fill="none" stroke="#8e9c92" strokeWidth={0.9} />
          <text x={49} y={35} textAnchor="middle" className="part-silk-dark" style={{ fontSize: 6.8 }}>CR2032</text>
          <text x={49} y={46} textAnchor="middle" className="part-silk-dark" style={{ fontSize: 8 }}>+3V</text>
          {/* DS3231 SOIC-16 chip */}
          {[0, 1, 2, 3].map((i) => (
            <g key={i}>
              <rect x={85} y={19 + i * 7} width={4} height={2.5} fill="#cbd2c2" />
              <rect x={115} y={19 + i * 7} width={4} height={2.5} fill="#cbd2c2" />
            </g>
          ))}
          <rect x={89} y={16} width={26} height={31} rx={2} fill="#25302c" stroke="#18201d" strokeWidth={1} />
          <text x={102} y={34} textAnchor="middle" className="part-silk-sm" style={{ fontSize: 6.2 }}>3231</text>
          <text x={102} y={60} textAnchor="middle" className="part-silk-sm">{detail || "DS3231"}</text>
        </g>
      );
    }

    case "bmp280": {
      return (
        <g>
          {[28, 55, 83, 110].map((px) => (
            <line key={px} x1={px} y1={66} x2={px} y2={80} stroke="#d0be82" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          {/* Iconic purple GY-BMP280 breakout PCB */}
          <rect x={20} y={8} width={98} height={60} rx={5} fill="#786196" stroke="#4a3863" strokeWidth={1.4} />
          <circle cx={29} cy={17} r={3} fill="#dfcc8c" stroke="#4a3863" strokeWidth={0.9} />
          <circle cx={109} cy={17} r={3} fill="#dfcc8c" stroke="#4a3863" strokeWidth={0.9} />
          {/* Tiny metallic barometer MEMS package with pressure port hole */}
          <rect x={54} y={20} width={30} height={26} rx={3} fill="#d4dbd1" stroke="#4d5c53" strokeWidth={1.4} />
          <circle cx={69} cy={33} r={4.2} fill="#26312d" stroke="#7d8d83" strokeWidth={1} />
          {/* SMD passives */}
          <rect x={34} y={30} width={10} height={5} rx={1} fill="#342a44" />
          <rect x={94} y={30} width={10} height={5} rx={1} fill="#342a44" />
          <text x={69} y={59} textAnchor="middle" className="part-silk">BMP280</text>
        </g>
      );
    }

    case "mpu6050": {
      return (
        <g>
          {[30, 58, 86, 114].map((px) => (
            <line key={px} x1={px} y1={68} x2={px} y2={82} stroke="#d0be82" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          {/* Royal/slate-blue GY-521 breakout PCB */}
          <rect x={16} y={8} width={112} height={62} rx={4} fill="#4a72a1" stroke="#2c496b" strokeWidth={1.4} />
          <circle cx={25} cy={17} r={2.8} fill="#d9c686" stroke="#2c496b" strokeWidth={0.8} />
          <circle cx={119} cy={17} r={2.8} fill="#d9c686" stroke="#2c496b" strokeWidth={0.8} />
          {/* Central QFN-24 MPU6050 chip */}
          <rect x={60} y={20} width={28} height={28} rx={2.5} fill="#232e38" stroke="#9eb2c4" strokeWidth={1} />
          <circle cx={65} cy={25} r={1.6} fill="#9eb2c4" />
          {/* Crisp gold X/Y axis arrows */}
          <path d="M 35 54 V 24 M 31 29 L 35 23 L 39 29 M 35 54 H 66 M 61 50 L 67 54 L 61 58" fill="none" stroke="#f0d27f" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
          <text x={43} y={28} className="part-silk-sm" fill="#f0d27f">Y</text>
          <text x={71} y={57} className="part-silk-sm" fill="#f0d27f">X</text>
          <circle cx={113} cy={35} r={3} fill="#7ec495" />
          <text x={101} y={58} textAnchor="middle" className="part-silk-sm">MPU6050</text>
        </g>
      );
    }

    case "ds18b20": {
      const tempC = numProp(part, st, "temperatureC", 25);
      return (
        <g>
          {/* Waterproof black cable splitting cleanly into 3 colored wires down to the 3 pins */}
          <path d="M 22 31 H 60" stroke="#26332d" strokeWidth={8} strokeLinecap="round" />
          <path d="M 26 35 Q 24 58 38 74" fill="none" stroke="#e6be6b" strokeWidth={2.5} strokeLinecap="round" />
          <path d="M 30 35 Q 48 56 74 74" fill="none" stroke="#e07460" strokeWidth={2.5} strokeLinecap="round" />
          <path d="M 34 35 Q 68 54 110 74" fill="none" stroke="#6f7e77" strokeWidth={2.5} strokeLinecap="round" />
          {/* Heat-shrink sleeve + stainless-steel tubular waterproof probe */}
          <rect x={44} y={20} width={22} height={22} rx={3} fill="#2b3732" stroke="#4f6157" strokeWidth={1.2} />
          <rect x={62} y={18} width={76} height={26} rx={13} fill="#bcc6ba" stroke="#516357" strokeWidth={1.5} />
          <path d="M 72 24 H 124" stroke="#eef3ec" strokeWidth={2.6} strokeLinecap="round" opacity={0.85} />
          <text x={100} y={36} textAnchor="middle" className="part-silk-dark" style={{ fontSize: 7.5 }}>
            {`DS18B20 ${tempC.toFixed(0)}°`}
          </text>
        </g>
      );
    }

    case "dht11": {
      return (
        <g>
          {[32, 60, 88].map((px) => (
            <line key={px} x1={px} y1={68} x2={px} y2={86} stroke="#b6c0b4" strokeWidth={2.5} strokeLinecap="round" />
          ))}
          <rect x={26} y={6} width={68} height={64} rx={5} fill="#5ca0bd" stroke="#34657a" strokeWidth={1.5} />
          <rect x={36} y={14} width={48} height={36} rx={2.5} fill="#315d70" />
          {[23, 32, 41].map((gy) => (
            <line key={gy} x1={36} y1={gy} x2={84} y2={gy} stroke="#5ca0bd" strokeWidth={2.2} />
          ))}
          {[48, 60, 72].map((gx) => (
            <line key={gx} x1={gx} y1={14} x2={gx} y2={50} stroke="#5ca0bd" strokeWidth={2.2} />
          ))}
          <text x={60} y={63} textAnchor="middle" className="part-silk">DHT11</text>
        </g>
      );
    }

    case "dht22": {
      return (
        <g>
          {[32, 60, 88].map((px) => (
            <line key={px} x1={px} y1={72} x2={px} y2={90} stroke="#b6c0b4" strokeWidth={2.5} strokeLinecap="round" />
          ))}
          {/* Signature top mounting ear */}
          <rect x={48} y={3} width={24} height={10} rx={3} fill="#dce0d5" stroke="#5d6e64" strokeWidth={1.2} />
          <circle cx={60} cy={8} r={2.3} fill="#4c5c52" />
          {/* Ivory-white DHT22 housing with high-contrast dark silkscreen */}
          <rect x={26} y={10} width={68} height={64} rx={5} fill="#e8ece2" stroke="#5a6c61" strokeWidth={1.5} />
          <rect x={36} y={18} width={48} height={36} rx={2.5} fill="#5b6c62" />
          {[27, 36, 45].map((gy) => (
            <line key={gy} x1={36} y1={gy} x2={84} y2={gy} stroke="#e8ece2" strokeWidth={2.2} />
          ))}
          {[48, 60, 72].map((gx) => (
            <line key={gx} x1={gx} y1={18} x2={gx} y2={54} stroke="#e8ece2" strokeWidth={2.2} />
          ))}
          <text x={60} y={67} textAnchor="middle" className="part-silk-dark">DHT22</text>
        </g>
      );
    }

    // ---- Phase 2/3 Displays ----
    case "seven-segment": {
      const bits = Number(st?.segments ?? 0);
      const pinXs = [14, 34, 54, 74, 94, 114, 134, 155, 178];
      return (
        <g>
          {/* Slim carrier PCB rail connecting all 9 pin leads cleanly into the central digit package */}
          <rect x={8} y={70} width={176} height={14} rx={3} fill="#46695b" stroke="#2d473d" strokeWidth={1.2} />
          {pinXs.map((px) => (
            <g key={px}>
              <line x1={px} y1={82} x2={px} y2={92} stroke="#c8ba8c" strokeWidth={2.1} strokeLinecap="round" />
              <path d={`M ${px} 76 L ${Math.min(126, Math.max(66, px))} 68`} stroke="#7ea694" strokeWidth={1.2} opacity={0.7} />
            </g>
          ))}
          <rect x={61} y={4} width={70} height={68} rx={5} fill="#242e29" stroke="#5b6e64" strokeWidth={1.5} />
          <g transform="translate(72 7)">
            {SEGMENTS.map((name, i) => {
              const lit = Boolean(bits & (1 << i));
              return (
                <path
                  key={name}
                  data-segment={name}
                  data-lit={lit}
                  d={SEG_PATHS[i]}
                  stroke={lit ? "#ff7667" : "#4a3935"}
                  strokeWidth={4.6}
                  strokeLinecap="round"
                />
              );
            })}
          </g>
        </g>
      );
    }

    case "tm1637": {
      const encoded = typeof st?.digits === "string" ? st.digits : "00000000";
      const brightness = 0.35 + (Number(st?.brightness ?? 0) / 7) * 0.65;
      const digit1Mask = st?.displayOn ? parseInt(encoded.slice(2, 4), 16) : 0;
      const colonLit = Boolean(digit1Mask & 0x80);
      return (
        <g>
          {[35, 65, 95, 125].map((px) => (
            <line key={px} x1={px} y1={66} x2={px} y2={80} stroke="#c8ba8c" strokeWidth={2.2} strokeLinecap="round" />
          ))}
          <rect x={10} y={6} width={142} height={62} rx={5} fill="#4d7b87" stroke="#2e515b" strokeWidth={1.4} />
          {([
            [17, 13],
            [145, 13],
            [17, 61],
            [145, 61],
          ] as const).map(([hx, hy], i) => (
            <circle key={i} cx={hx} cy={hy} r={2.4} fill="#d8dcc8" stroke="#2e515b" strokeWidth={0.8} />
          ))}
          <rect x={23} y={14} width={116} height={46} rx={3.5} fill="#1d2623" stroke="#364842" strokeWidth={1} />
          {[0, 1, 2, 3].map((i) => {
            const mask = st?.displayOn ? parseInt(encoded.slice(i * 2, i * 2 + 2), 16) : 0;
            const xOff = i < 2 ? 28 + i * 25 : 35 + i * 25;
            return (
              <g key={i} transform={`translate(${xOff} 18) scale(.5 .62)`}>
                {SEGMENTS.slice(0, 7).map((name, bit) => {
                  const lit = Boolean(mask & (1 << bit));
                  return (
                    <path
                      key={name}
                      d={SEG_PATHS[bit]}
                      stroke={lit ? "#ff7667" : "#4a3834"}
                      strokeOpacity={lit ? brightness : 1}
                      strokeWidth={5.2}
                      strokeLinecap="round"
                    />
                  );
                })}
              </g>
            );
          })}
          {/* Iconic TM1637 clock double-dot colon */}
          <circle cx={81} cy={31} r={2.3} fill={colonLit ? "#ff7667" : "#4a3834"} fillOpacity={colonLit ? brightness : 1} />
          <circle cx={81} cy={43} r={2.3} fill={colonLit ? "#ff7667" : "#4a3834"} fillOpacity={colonLit ? brightness : 1} />
        </g>
      );
    }

    case "ws2812": {
      const count = Math.max(1, Math.min(WS2812_MAX_PIXELS, Math.round(Number(st?.pixels ?? part.props.pixels ?? 8)) || 8));
      const cols = Math.min(16, count);
      const rows = Math.ceil(count / cols);
      const gap = Math.min(16, 128 / cols);
      const colors = typeof st?.colors === "string" ? st.colors : "";
      const offPalette = ["#8c5f58", "#8f7e54", "#5c856b", "#597c91"];
      return (
        <g>
          {[48, 88, 128].map((px, i) => (
            <line
              key={px}
              x1={px}
              y1={54}
              x2={px}
              y2={68}
              stroke={["#e6be6b", "#e07460", "#7c8b84"][i]}
              strokeWidth={2.4}
              strokeLinecap="round"
            />
          ))}
          {/* Sleek dark flexible NeoPixel strip */}
          <rect x={10} y={10} width={156} height={46} rx={5} fill="#283530" stroke="#5b6f64" strokeWidth={1.4} />
          {/* Copper end solder pads */}
          {[22, 33, 44].map((py) => (
            <g key={py}>
              <rect x={13} y={py - 2.5} width={6} height={5} rx={1} fill="#d6b870" />
              <rect x={157} y={py - 2.5} width={6} height={5} rx={1} fill="#d6b870" />
            </g>
          ))}
          {Array.from({ length: count }, (_, i) => {
            const x = 88 - ((cols - 1) * gap) / 2 + (i % cols) * gap;
            const y = 33 - ((rows - 1) * 10) / 2 + Math.floor(i / cols) * 10;
            const color = colors.slice(i * 6, i * 6 + 6);
            const lit = Boolean(color && color !== "000000");
            const sz = Math.min(11, gap - 2.5);
            return (
              <g key={i}>
                {lit && <circle cx={x} cy={y} r={sz * 0.85} fill={`#${color}`} opacity={0.28} />}
                <rect x={x - sz / 2} y={y - sz / 2} width={sz} height={sz} rx={1.5} fill="#e2e7dd" stroke="#4d5c53" strokeWidth={0.8} />
                <circle cx={x} cy={y} r={sz * 0.34} fill={lit ? `#${color}` : offPalette[i % offPalette.length]} />
              </g>
            );
          })}
        </g>
      );
    }

    default: {
      return (
        <g>
          <rect x={12} y={8} width={w - 24} height={h - 18} rx={5} fill="#6d867a" stroke="#475c52" strokeWidth={1.4} />
          <text x={w / 2} y={h / 2} textAnchor="middle" className="part-silk">{part.kind}</text>
        </g>
      );
    }
  }
}
