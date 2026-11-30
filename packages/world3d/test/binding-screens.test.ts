// [Diubah oleh Codex - 2026-11-30] Uji gambar layar dan versi tekstur pada konten yang sama.

import { expect, it } from "vitest";
import type { ScreenState } from "../src/scene-types.js";
import { createScreenView } from "../src/viewport/screen-view.js";

it("uploads the LCD texture only when its visible state changes", () => {
  const text: string[] = [];
  const ctx = {
    fillRect() {},
    fillText(line: string) { text.push(line); },
  };
  const canvas = { width: 0, height: 0, getContext: () => ({ ...ctx, canvas }) } as unknown as HTMLCanvasElement;
  const screen = createScreenView(canvas)!;
  const data: ScreenState = { kind: "lcd", text: "Thinkcraft", backlight: true, displayOn: true, blink: false };
  try {
    screen.update(data);
    expect(text).toEqual(["Thinkcraft"]);
    const version = screen.mesh.material.map?.version;
    screen.update({ ...data });
    expect(screen.mesh.material.map?.version).toBe(version);
    screen.update({ ...data, text: "Sensor ready" });
    expect(screen.mesh.material.map?.version).toBe((version ?? 0) + 1);
    expect(text).toEqual(["Thinkcraft", "Sensor ready"]);
  } finally {
    screen.dispose();
  }
});

it("applies OLED horizontal and vertical flips to the stored page pixels", () => {
  const rects: number[][] = [];
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({ canvas, fillRect: (...rect: number[]) => rects.push(rect) }),
  } as unknown as HTMLCanvasElement;
  const screen = createScreenView(canvas)!;
  try {
    screen.update({ kind: "oled", framebuffer: "01" + "00".repeat(1023), displayOn: true,
      inverse: false, allOn: false, flipX: true, flipY: true, startLine: 0 });
    expect(rects).toEqual([[0, 0, 128, 64], [127, 63, 1, 1]]);
  } finally {
    screen.dispose();
  }
});

it("draws each segment mask in display order, including the decimal point", () => {
  const rects: { x: number; y: number; color: string }[] = [];
  const ctx = {
    canvas: {} as HTMLCanvasElement,
    fillStyle: "",
    fillRect(x: number, y: number) { rects.push({ x, y, color: this.fillStyle }); },
  };
  const canvas = ctx.canvas;
  canvas.getContext = (() => ctx) as unknown as HTMLCanvasElement["getContext"];
  const screen = createScreenView(canvas)!;
  try {
    screen.update({ kind: "segments", masks: "0180", displayOn: true, brightness: 1 });
    expect(rects.filter(({ color }) => color.startsWith("rgba")).map(({ x, y }) => [x, y])).toEqual([[13, 6], [115, 73]]);
  } finally {
    screen.dispose();
  }
});
