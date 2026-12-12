import { useEffect, useRef } from "react";
import { buildNormalizedParametricMesh, DEFAULT_SHAPE_DIMENSIONS, type ParametricShapeKind } from "@rakit/world3d";
import type { PartKind } from "@rakit/shared";
import { BRAND_MARK, ICON_PATHS, PART_THUMBS, type IconName } from "./artwork";

export type { IconName };

/** Line icon from the design system (24×24 grid, 1.65 stroke, currentColor). */
export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={className ? `ico ${className}` : "ico"} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

// [Diubah oleh Gemini - 2026-12-07] Tambah thumbnail unik untuk komponen pasif (resistor, capacitor, diode) di THUMB_OF.
// [Diubah oleh Gemini - 2026-11-29] Mapped every catalog PartKind to its own distinct thumbnail in THUMB_OF (keeping motor only as last-resort fallback).
export const THUMB_OF: Record<PartKind | "uno" | "breadboard", string> = {
  uno: "uno",
  "arduino-uno": "uno",
  breadboard: "bread",
  resistor: "resistor",
  capacitor: "capacitor",
  diode: "diode",
  servo: "servo",
  "solenoid-mosfet": "solenoid",
  led: "led",
  "dc-motor": "motor",
  buzzer: "buzzer",
  "rgb-led": "rgb-led",
  relay: "relay",
  "stepper-28byj48": "stepper",
  tcs3200: "color",
  "hx711-load-cell": "load",
  fsr: "fsr",
  "hc-sr04": "ultrasonic",
  potentiometer: "pot",
  "push-button": "button",
  "slide-switch": "slide-switch",
  "tilt-switch": "tilt-switch",
  ldr: "ldr",
  tmp36: "tmp36",
  lm35: "lm35",
  pir: "pir",
  "ir-obstacle": "ir-obstacle",
  "ir-line": "ir-line",
  "sound-sensor": "sound-sensor",
  "mq-2": "mq-2",
  "soil-moisture": "soil-moisture",
  "rain-sensor": "rain-sensor",
  "flame-sensor": "flame-sensor",
  "hall-switch": "hall-switch",
  "reed-switch": "reed-switch",
  joystick: "joystick",
  "rotary-encoder": "rotary-encoder",
  "keypad-4x4": "keypad-4x4",
  ds3231: "ds3231",
  bmp280: "bmp280",
  mpu6050: "mpu6050",
  ds18b20: "ds18b20",
  dht11: "dht11",
  dht22: "dht22",
  "seven-segment": "seven-segment",
  tm1637: "tm1637",
  ws2812: "ws2812",
  ssd1306: "ssd1306",
  "lcd-i2c": "lcd",
};

/** Small illustration of a part, as in the design library. */
export function PartThumb({ kind, size = 28 }: { kind: PartKind | "uno" | "breadboard"; size?: number }) {
  const inner = PART_THUMBS[THUMB_OF[kind] ?? "motor"] ?? "";
  return <svg className="part-thumb" width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" dangerouslySetInnerHTML={{ __html: inner }} />;
}

export function BrandMark({ size = 30 }: { size?: number }) {
  return <svg className="brandmark" width={size} height={size} viewBox="0 0 34 34" aria-hidden="true" dangerouslySetInnerHTML={{ __html: BRAND_MARK }} />;
}

// [Diubah oleh Codex - 2026-11-29] Thumbnails rendered from Rakit's own parametric geometry.
const shapeThumbnails = new Map<string, HTMLCanvasElement>();
const THUMB_WIDTH = 100;
const THUMB_HEIGHT = 68;

function drawShapeThumbnail(kind: ParametricShapeKind, hole: boolean): HTMLCanvasElement {
  const image = document.createElement("canvas");
  image.width = THUMB_WIDTH;
  image.height = THUMB_HEIGHT;
  const ctx = image.getContext("2d");
  if (!ctx) return image;

  const { positions, indices } = buildNormalizedParametricMesh(kind, 16, "Aa");
  const dimensions = DEFAULT_SHAPE_DIMENSIONS[kind];
  const scale = 49 / Math.max(...dimensions);
  const projected = Array.from({ length: positions.length / 3 }, (_, i) => {
    const x = positions[i * 3]! * dimensions[0] * scale;
    const y = positions[i * 3 + 1]! * dimensions[1] * scale;
    const z = (positions[i * 3 + 2]! - 0.5) * dimensions[2] * scale;
    return {
      x: 0.84 * x - 0.54 * y + THUMB_WIDTH / 2,
      y: 0.29 * x + 0.46 * y - 0.84 * z + THUMB_HEIGHT / 2,
      depth: 0.45 * x + 0.71 * y + 0.54 * z,
    };
  });
  const faces = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = projected[indices[i]!]!;
    const b = projected[indices[i + 1]!]!;
    const c = projected[indices[i + 2]!]!;
    const u = [b.x - a.x, b.y - a.y, b.depth - a.depth];
    const v = [c.x - a.x, c.y - a.y, c.depth - a.depth];
    const nx = u[1]! * v[2]! - u[2]! * v[1]!;
    const ny = u[2]! * v[0]! - u[0]! * v[2]!;
    const nz = u[0]! * v[1]! - u[1]! * v[0]!;
    if (nz <= 0.001) continue;
    const light = (-0.25 * nx + 0.55 * ny + 0.55 * nz) / Math.hypot(nx, ny, nz);
    faces.push({ a, b, c, depth: a.depth + b.depth + c.depth, light });
  }
  const hue = hole ? 179 : ["cylinder", "roller", "cone", "tube"].includes(kind) ? 48 : 146;
  ctx.lineWidth = 0.7;
  ctx.lineJoin = "round";
  for (const { a, b, c, light } of faces.sort((a, b) => a.depth - b.depth)) {
    ctx.fillStyle = ctx.strokeStyle = `hsl(${hue} 18% ${58 + light * 28}%)`;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (hole) {
    ctx.globalCompositeOperation = "source-atop";
    ctx.strokeStyle = "rgba(30, 69, 70, .72)";
    ctx.lineWidth = 2;
    for (let x = 0; x < THUMB_WIDTH + THUMB_HEIGHT; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x - THUMB_HEIGHT, THUMB_HEIGHT);
      ctx.stroke();
    }
  }
  return image;
}

export function ShapeThumb({ kind, hole }: { kind: ParametricShapeKind; hole: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const key = `${kind}:${hole}`;
    const image = shapeThumbnails.get(key) ?? drawShapeThumbnail(kind, hole);
    shapeThumbnails.set(key, image);
    const ctx = ref.current?.getContext("2d");
    ctx?.clearRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
    ctx?.drawImage(image, 0, 0);
  }, [kind, hole]);
  return <canvas ref={ref} className="shape-thumb" width={THUMB_WIDTH} height={THUMB_HEIGHT} aria-hidden="true" />;
}
