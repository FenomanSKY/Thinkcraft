// [Diubah oleh Codex - 2026-11-30] Render display ke satu CanvasTexture yang disegarkan saat konten berubah.

import * as THREE from "three";
import type { ScreenState } from "../scene-types.js";

const SEGMENTS = [
  [13, 6, 32, 6], [44, 11, 6, 29], [44, 45, 6, 29],
  [13, 73, 32, 6], [8, 45, 6, 29], [8, 11, 6, 29], [13, 39, 32, 6], [53, 73, 6, 6],
] as const;

function drawLcd(ctx: CanvasRenderingContext2D, state: Extract<ScreenState, { kind: "lcd" }>): void {
  const lines = state.text.split("\n");
  const cols = Math.max(1, ...lines.map((line) => line.length));
  ctx.canvas.width = cols * 13 + 16;
  ctx.canvas.height = lines.length * 23 + 14;
  ctx.fillStyle = state.backlight ? "#b5d679" : "#283320";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (!state.displayOn) return;
  ctx.fillStyle = state.backlight ? "#162613" : "#85996c";
  ctx.font = "21px monospace";
  ctx.textBaseline = "top";
  lines.forEach((line, row) => ctx.fillText(line, 8, 7 + row * 23));
  if (state.cursor) {
    const [row, col] = state.cursor;
    const height = state.blink ? 16 : 2;
    ctx.fillRect(8 + col * 13, 7 + row * 23 + 20 - height, 12, height);
  }
}

function drawOled(ctx: CanvasRenderingContext2D, state: Extract<ScreenState, { kind: "oled" }>): void {
  ctx.canvas.width = 128;
  ctx.canvas.height = 64;
  ctx.fillStyle = "#102023";
  ctx.fillRect(0, 0, 128, 64);
  if (!state.displayOn) return;
  ctx.fillStyle = "#b9f3ea";
  if (state.allOn) {
    ctx.fillRect(0, 0, 128, 64);
    return;
  }
  const bytes = Uint8Array.from({ length: 1024 }, (_, i) => parseInt(state.framebuffer.slice(i * 2, i * 2 + 2), 16));
  for (let y = 0; y < 64; y++) {
    const sourceY = ((state.flipY ? 63 - y : y) + state.startLine) & 63;
    const page = (sourceY >> 3) * 128;
    const mask = 1 << (sourceY & 7);
    for (let x = 0; x < 128; x++) {
      const col = state.flipX ? 127 - x : x;
      if (Boolean(bytes[page + col]! & mask) !== state.inverse) ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawSegments(ctx: CanvasRenderingContext2D, state: Extract<ScreenState, { kind: "segments" }>): void {
  const count = state.masks.length / 2;
  ctx.canvas.width = count * 62;
  ctx.canvas.height = 85;
  ctx.fillStyle = "#171819";
  ctx.fillRect(0, 0, ctx.canvas.width, 85);
  if (!state.displayOn) return;
  const lit = "rgba(255, 86, 64, " + (0.2 + state.brightness * 0.8) + ")";
  for (let i = 0; i < count; i++) {
    const mask = parseInt(state.masks.slice(i * 2, i * 2 + 2), 16);
    SEGMENTS.forEach(([x, y, width, height], bit) => {
      ctx.fillStyle = mask & (1 << bit) ? lit : "#2b2220";
      ctx.fillRect(x + i * 62, y, width, height);
    });
  }
}

export function createScreenView(canvas = document.createElement("canvas")) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  let signature = "";
  return {
    mesh,
    get aspect() { return canvas.width / canvas.height; },
    update(state: ScreenState): void {
      const next = JSON.stringify(state);
      if (signature === next) return;
      switch (state.kind) {
        case "lcd": drawLcd(ctx, state); break;
        case "oled": drawOled(ctx, state); break;
        case "segments": drawSegments(ctx, state); break;
      }
      signature = next;
      texture.needsUpdate = true;
    },
    dispose(): void {
      mesh.removeFromParent();
      texture.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
    },
  };
}
