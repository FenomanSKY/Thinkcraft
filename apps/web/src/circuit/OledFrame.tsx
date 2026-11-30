// [Diubah oleh Codex - 2026-11-29] Render piksel OLED dari GDDRAM untuk rangkaian dan Inspector.
import { useMemo } from "react";
import type { LiveState } from "./partArt";

export function OledFrame({ state, x, y, width = "100%", height }: {
  state: LiveState;
  x?: number;
  y?: number;
  width?: number | string;
  height?: number;
}) {
  const { framebuffer, displayOn, inverse, allOn, flipX, flipY, startLine } = state ?? {};
  const path = useMemo(() => {
    if (!displayOn || typeof framebuffer !== "string" || framebuffer.length !== 2048) return "";
    if (allOn) return "M0 0h128v64H0z";
    const bytes = Uint8Array.from({ length: 1024 }, (_, index) => parseInt(framebuffer.slice(index * 2, index * 2 + 2), 16));
    const spans: string[] = [];
    for (let y = 0; y < 64; y++) {
      const sourceY = ((flipY ? 63 - y : y) + Number(startLine ?? 0)) & 63;
      const page = (sourceY >> 3) * 128;
      let first = -1;
      for (let x = 0; x <= 128; x++) {
        const col = flipX ? 127 - x : x;
        const pixel = x < 128 && (Boolean(bytes[page + col]! & (1 << (sourceY & 7))) !== Boolean(inverse));
        if (pixel && first < 0) first = x;
        if (!pixel && first >= 0) {
          spans.push(`M${first} ${y}h${x - first}v1H${first}z`);
          first = -1;
        }
      }
    }
    return spans.join("");
  }, [framebuffer, displayOn, inverse, allOn, flipX, flipY, startLine]);

  return (
    <svg x={x} y={y} width={width} height={height} viewBox="0 0 128 64" shapeRendering="crispEdges" aria-label="OLED pixels">
      <rect width={128} height={64} fill="#182d2c" />
      <path d={path} fill="#b9f3ea" data-oled-pixels />
    </svg>
  );
}
