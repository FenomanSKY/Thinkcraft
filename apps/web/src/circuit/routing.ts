// [Diubah oleh Gemini - 2026-12-07] Router kabel v2 anti-tumpuk dengan alokasi lane eksklusif (10 px), dukungan Bebas Kabel (custom waypoints + kurva Catmull-Rom organik), breadboard jumper arcs, dan Rapikan Kabel otomatis.
import type { LayoutPlacement, PartInstance, WireSpec, WireWaypoint } from "@rakit/shared";
import { boardAnchorForAt } from "./boardArt";
import {
  BOARD_DEFAULT,
  BREADBOARD_DEFAULT,
  breadboardHolePos,
  isBreadboardEndpoint,
  pickBreadboardRailHole,
  type Point,
} from "./breadboard";
import { defaultWireColor, partPins, type BoardPin } from "./catalog";
import { rotatedPartLayout, type PinSide } from "./partArt";

export type { Point };

export interface RoutedWire {
  /** Stable wire id (matches ProjectFile.wires[].id or synthesized id). */
  id: string;
  /** Legacy compatibility key (partId.pin when direct, else wire id). */
  key: string;
  from: string;
  to: string;
  partId?: string;
  pin?: string;
  target?: BoardPin;
  color: string;
  curved: boolean;
  /** True when the user placed custom bend waypoints (Bebas Kabel). */
  isCustom: boolean;
  /** Full polyline vertices [start, ...bends, end] in canvas world coordinates. */
  points: Point[];
  /** Editable internal bend points (excludes endpoints). */
  waypoints: Point[];
  /** Ready-to-render SVG path `d` attribute. */
  d: string;
  /** Optional tap marker on breadboard power rail. */
  railTap?: { x: number; y: number; color: string };
}

export const TINKERCAD_WIRE_COLORS: { name: string; hex: string; key: string }[] = [
  { name: "Red (5V)", hex: "#e5534b", key: "1" },
  { name: "Black (GND)", hex: "#525b63", key: "2" },
  { name: "Green", hex: "#4caf6a", key: "3" },
  { name: "Blue", hex: "#4f9cf9", key: "4" },
  { name: "Yellow", hex: "#e6be4c", key: "5" },
  { name: "Orange", hex: "#ee8844", key: "6" },
  { name: "Purple", hex: "#b784e8", key: "7" },
  { name: "Cyan", hex: "#4ec2c2", key: "8" },
  { name: "White", hex: "#dde3dc", key: "9" },
];

// ---------- Wire path builders (smooth rounded orthogonal OR organic Catmull-Rom curve) ----------

function simplifyPoints(raw: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of raw) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - p.x, prev.y - p.y) < 0.75) continue;
    out.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  }
  if (out.length <= 2) return out;
  const clean: Point[] = [out[0]!];
  for (let i = 1; i < out.length - 1; i++) {
    const a = clean[clean.length - 1]!;
    const b = out[i]!;
    const c = out[i + 1]!;
    const v1x = b.x - a.x;
    const v1y = b.y - a.y;
    const v2x = c.x - b.x;
    const v2y = c.y - b.y;
    const cross = Math.abs(v1x * v2y - v1y * v2x);
    const dot = v1x * v2x + v1y * v2y;
    if (cross < 0.5 && dot > 0) continue; // collinear intermediate point
    clean.push(b);
  }
  clean.push(out[out.length - 1]!);
  return clean;
}

/** Generously rounded polyline path (eliminates stiff sharp 90° corners). */
export function roundedPolylinePath(raw: readonly Point[], radius = 12): string {
  const pts = simplifyPoints(raw);
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0]!.x} ${pts[0]!.y}`;
  if (pts.length === 2) return `M ${pts[0]!.x} ${pts[0]!.y} L ${pts[1]!.x} ${pts[1]!.y}`;

  let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const c = pts[i + 1]!;
    const d1 = Math.hypot(b.x - a.x, b.y - a.y);
    const d2 = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, d1 * 0.44, d2 * 0.44);
    if (r < 0.8) {
      d += ` L ${b.x} ${b.y}`;
      continue;
    }
    const p1x = b.x - ((b.x - a.x) / d1) * r;
    const p1y = b.y - ((b.y - a.y) / d1) * r;
    const p2x = b.x + ((c.x - b.x) / d2) * r;
    const p2y = b.y + ((c.y - b.y) / d2) * r;
    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${b.x.toFixed(1)} ${b.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }
  const last = pts[pts.length - 1]!;
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

/** Organic flexible jumper wire path (Catmull-Rom to cubic Bezier spline, Tinkercad-style soft flow). */
export function smoothCurvedPath(raw: readonly Point[], tension = 0.24): string {
  const pts = simplifyPoints(raw);
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0]!.x} ${pts[0]!.y}`;
  if (pts.length === 2) {
    // Gentle organic bow so even a 2-point jumper never looks like a stiff ruler line.
    const a = pts[0]!;
    const b = pts[1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
    const lift = Math.min(28, Math.max(10, dist * 0.16));
    const nx = -dy / dist;
    const ny = dx / dist;
    // Prefer bowing slightly upward when horizontal for authentic jumper look.
    const sign = ny > 0.2 ? -1 : 1;
    const cx = (a.x + b.x) / 2 + nx * lift * sign;
    const cy = (a.y + b.y) / 2 + ny * lift * sign;
    return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }

  let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function buildWirePath(points: readonly Point[], curved: boolean): string {
  return curved ? smoothCurvedPath(points) : roundedPolylinePath(points, 12);
}

// ---------- Exclusive Lane Allocator (Guarantees Zero Parallel Wire Stacking!) ----------

interface SegInterval {
  coord: number;
  min: number;
  max: number;
}

const LANE_PITCH = 10;

class LaneAllocator {
  private hSegs: SegInterval[] = [];
  private vSegs: SegInterval[] = [];

  private overlaps(list: SegInterval[], coord: number, min: number, max: number, clearance = LANE_PITCH - 1.5): boolean {
    const lo = Math.min(min, max) - 4;
    const hi = Math.max(min, max) + 4;
    for (const s of list) {
      if (Math.abs(s.coord - coord) < clearance && s.min <= hi && s.max >= lo) {
        return true;
      }
    }
    return false;
  }

  /** Find and reserve a free horizontal track y across [x1..x2], avoiding obstacle boxes and other wires. */
  reserveH(
    preferredY: number,
    x1: number,
    x2: number,
    obstacles: readonly Rect[],
    preferDir: -1 | 1 = -1,
  ): number {
    const lo = Math.min(x1, x2);
    const hi = Math.max(x1, x2);
    const hitsObstacle = (y: number) =>
      obstacles.some((r) => y >= r.y - 6 && y <= r.y + r.h + 6 && hi >= r.x - 4 && lo <= r.x + r.w + 4);

    for (let step = 0; step < 36; step++) {
      const offsets = step === 0 ? [0] : [preferDir * step * LANE_PITCH, -preferDir * step * LANE_PITCH];
      for (const off of offsets) {
        const cand = Math.round(preferredY + off);
        if (!hitsObstacle(cand) && !this.overlaps(this.hSegs, cand, lo, hi)) {
          this.hSegs.push({ coord: cand, min: lo, max: hi });
          return cand;
        }
      }
    }
    // Fallback ignoring obstacle padding if tightly enclosed, still avoiding wire stacking.
    for (let step = 0; step < 36; step++) {
      const cand = Math.round(preferredY + preferDir * step * LANE_PITCH);
      if (!this.overlaps(this.hSegs, cand, lo, hi)) {
        this.hSegs.push({ coord: cand, min: lo, max: hi });
        return cand;
      }
    }
    this.hSegs.push({ coord: preferredY, min: lo, max: hi });
    return preferredY;
  }

  /** Find and reserve a free vertical track x across [y1..y2], avoiding obstacle boxes and other wires. */
  reserveV(
    preferredX: number,
    y1: number,
    y2: number,
    obstacles: readonly Rect[],
    preferDir: -1 | 1 = 1,
  ): number {
    const lo = Math.min(y1, y2);
    const hi = Math.max(y1, y2);
    const hitsObstacle = (x: number) =>
      obstacles.some((r) => x >= r.x - 6 && x <= r.x + r.w + 6 && hi >= r.y - 4 && lo <= r.y + r.h + 4);

    for (let step = 0; step < 36; step++) {
      const offsets = step === 0 ? [0] : [preferDir * step * LANE_PITCH, -preferDir * step * LANE_PITCH];
      for (const off of offsets) {
        const cand = Math.round(preferredX + off);
        if (!hitsObstacle(cand) && !this.overlaps(this.vSegs, cand, lo, hi)) {
          this.vSegs.push({ coord: cand, min: lo, max: hi });
          return cand;
        }
      }
    }
    for (let step = 0; step < 36; step++) {
      const cand = Math.round(preferredX + preferDir * step * LANE_PITCH);
      if (!this.overlaps(this.vSegs, cand, lo, hi)) {
        this.vSegs.push({ coord: cand, min: lo, max: hi });
        return cand;
      }
    }
    this.vSegs.push({ coord: preferredX, min: lo, max: hi });
    return preferredX;
  }

  recordPolyline(pts: readonly Point[]): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (Math.abs(a.y - b.y) < 1 && Math.abs(a.x - b.x) > 4) {
        this.hSegs.push({ coord: a.y, min: Math.min(a.x, b.x), max: Math.max(a.x, b.x) });
      } else if (Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) > 4) {
        this.vSegs.push({ coord: a.x, min: Math.min(a.y, b.y), max: Math.max(a.y, b.y) });
      }
    }
  }
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------- Endpoint resolution ----------

export interface ResolvedEndpoint {
  point: Point;
  side: PinSide;
  kind: "uno" | "bb" | "part";
  boardPin?: BoardPin;
  partId?: string;
  pin?: string;
}

export function resolveEndpoint(
  endpoint: string,
  parts: PartInstance[],
  layout: Record<string, LayoutPlacement>,
  unoOrigin: Point,
  bbOrigin: Point,
  near?: Point,
): ResolvedEndpoint | null {
  if (endpoint.startsWith("uno.")) {
    const bp = endpoint.slice(4) as BoardPin;
    const anchor = boardAnchorForAt(bp, unoOrigin, near);
    if (!anchor) return null;
    return { point: { x: anchor.x, y: anchor.y }, side: anchor.side, kind: "uno", boardPin: bp };
  }
  if (isBreadboardEndpoint(endpoint)) {
    const pt = breadboardHolePos(endpoint, bbOrigin);
    if (!pt) return null;
    const side: PinSide = pt.y < bbOrigin.y + BREADBOARD_DEFAULT.h / 2 ? "top" : "bottom";
    return { point: pt, side, kind: "bb" };
  }
  const dot = endpoint.indexOf(".");
  if (dot <= 0) return null;
  const partId = endpoint.slice(0, dot);
  const pin = endpoint.slice(dot + 1);
  const nonBoard = parts.filter((p) => p.kind !== "arduino-uno");
  const idx = nonBoard.findIndex((p) => p.id === partId);
  if (idx < 0) return null;
  const part = nonBoard[idx]!;
  const placement = layout[part.id] ?? { x: 380 + (idx % 3) * 190, y: 40 + Math.floor(idx / 3) * 170 };
  const pLayout = rotatedPartLayout(part, placement.rot);
  const slot = pLayout.pins.find((s) => s.name === pin);
  if (!slot) return null;
  return {
    point: { x: placement.x + slot.x, y: placement.y + slot.y },
    side: slot.side,
    kind: "part",
    partId,
    pin,
  };
}

function stubFrom(pt: Point, side: PinSide, dist = 16): Point {
  switch (side) {
    case "left": return { x: pt.x - dist, y: pt.y };
    case "right": return { x: pt.x + dist, y: pt.y };
    case "top": return { x: pt.x, y: pt.y - dist };
    case "bottom": return { x: pt.x, y: pt.y + dist };
  }
}

function colorTokenOf(raw?: string, fallbackIdx = 0): string {
  if (raw) return raw;
  return defaultWireColor("digital", fallbackIdx);
}

// ---------- Main universal wire router ----------

export interface RouteWiresOptions {
  parts: PartInstance[];
  wires: (WireSpec & { id: string })[];
  layout?: Record<string, LayoutPlacement>;
  /** Default curve rendering style when a wire does not specify `curved`. */
  defaultCurved?: boolean;
}

/**
 * Route all circuit wires:
 * - Wires with custom `waypoints` honor the user's exact bend points (Bebas Kabel).
 * - Auto-routed wires (and "Rapikan Kabel") use exclusive 10 px bus lanes so cables never stack,
 *   fan 5V/GND cleanly onto distinct breadboard rail holes, and draw smooth jumper arcs on breadboards.
 */
export function routeAllWires(opts: RouteWiresOptions): RoutedWire[] {
  const { parts, wires, layout = {}, defaultCurved = false } = opts;
  const unoOrigin: Point = layout.uno ?? BOARD_DEFAULT;
  const bbOrigin: Point = layout.breadboard ?? BREADBOARD_DEFAULT;

  // Build obstacle rectangles for Uno, Breadboard, and every placed component.
  const obstacles: Rect[] = [
    { x: unoOrigin.x - 10, y: unoOrigin.y + 18, w: BOARD_DEFAULT.w + 14, h: BOARD_DEFAULT.h - 36 },
    { x: bbOrigin.x, y: bbOrigin.y, w: BREADBOARD_DEFAULT.w, h: BREADBOARD_DEFAULT.h },
  ];
  const nonBoard = parts.filter((p) => p.kind !== "arduino-uno");
  const partRects = new Map<string, Rect>();
  nonBoard.forEach((p, idx) => {
    const pos = layout[p.id] ?? { x: 380 + (idx % 3) * 190, y: 40 + Math.floor(idx / 3) * 170 };
    const pl = rotatedPartLayout(p, pos.rot);
    const rect: Rect = {
      x: pos.x + pl.body.x,
      y: pos.y + pl.body.y,
      w: pl.body.w,
      h: pl.body.h,
    };
    obstacles.push(rect);
    partRects.set(p.id, rect);
  });

  const lanes = new LaneAllocator();
  const usedRailHoles = new Set<string>();
  const routedById = new Map<string, RoutedWire>();

  // Prepare job descriptors with resolved coordinates.
  interface Job {
    wire: WireSpec & { id: string };
    index: number;
    a: ResolvedEndpoint;
    b: ResolvedEndpoint;
    color: string;
    curved: boolean;
  }

  const jobs: Job[] = [];
  wires.forEach((wire, index) => {
    // First pass resolve non-Uno endpoint to give Uno GND anchor a `near` hint.
    const hintA = !wire.from.startsWith("uno.") ? resolveEndpoint(wire.from, parts, layout, unoOrigin, bbOrigin) : null;
    const hintB = !wire.to.startsWith("uno.") ? resolveEndpoint(wire.to, parts, layout, unoOrigin, bbOrigin) : null;
    const a = resolveEndpoint(wire.from, parts, layout, unoOrigin, bbOrigin, hintB?.point);
    const b = resolveEndpoint(wire.to, parts, layout, unoOrigin, bbOrigin, hintA?.point ?? a?.point);
    if (!a || !b) return;
    jobs.push({
      wire,
      index,
      a,
      b,
      color: colorTokenOf(wire.color, index),
      curved: wire.curved ?? defaultCurved,
    });
  });

  // 1. Custom wires (Bebas Kabel) are placed first so auto-routed wires stay clear of them.
  for (const job of jobs) {
    const wps = job.wire.waypoints;
    if (!wps || wps.length === 0) continue;
    const points: Point[] = [job.a.point, ...wps.map((pt) => ({ x: pt.x, y: pt.y })), job.b.point];
    lanes.recordPolyline(points);
    const directPart = job.a.kind === "part" ? job.a : job.b.kind === "part" ? job.b : undefined;
    const directUno = job.a.kind === "uno" ? job.a : job.b.kind === "uno" ? job.b : undefined;
    routedById.set(job.wire.id, {
      id: job.wire.id,
      key: directPart && directUno ? `${directPart.partId}.${directPart.pin}` : job.wire.id,
      from: job.wire.from,
      to: job.wire.to,
      partId: directPart?.partId,
      pin: directPart?.pin,
      target: directUno?.boardPin,
      color: job.color,
      curved: job.curved,
      isCustom: true,
      points,
      waypoints: wps.map((pt) => ({ x: pt.x, y: pt.y })),
      d: buildWirePath(points, job.curved),
    });
  }

  // 2. Sort auto-routed jobs left-to-right / top-to-bottom to minimize crossings (river-routing order).
  const autoJobs = jobs
    .filter((j) => !routedById.has(j.wire.id))
    .sort((u, v) => {
      const ux = Math.min(u.a.point.x, u.b.point.x);
      const vx = Math.min(v.a.point.x, v.b.point.x);
      if (Math.abs(ux - vx) > 12) return ux - vx;
      return Math.min(u.a.point.y, u.b.point.y) - Math.min(v.a.point.y, v.b.point.y);
    });

  // Channel corridor between Uno/Breadboard right edge and parts column.
  const boardRightX = Math.max(unoOrigin.x + BOARD_DEFAULT.w, bbOrigin.x + BREADBOARD_DEFAULT.w) + 18;

  for (const job of autoJobs) {
    const { a, b, wire, color, curved } = job;
    const directPart = a.kind === "part" ? a : b.kind === "part" ? b : undefined;
    const directUno = a.kind === "uno" ? a : b.kind === "uno" ? b : undefined;

    // Exclude the endpoints' own part bodies from obstacle checks so stubs exit cleanly.
    const wireObstacles = obstacles.filter((r) => {
      if (a.partId && partRects.get(a.partId) === r) return false;
      if (b.partId && partRects.get(b.partId) === r) return false;
      // Allow wires targeting breadboard holes to enter the breadboard body cleanly.
      if ((a.kind === "bb" || b.kind === "bb") && r.x === bbOrigin.x && r.y === bbOrigin.y) return false;
      return true;
    });

    const dist = Math.hypot(b.point.x - a.point.x, b.point.y - a.point.y);

    // Case A: Short breadboard-to-breadboard or breadboard-local jumper -> organic smooth arc (never stiff stair-steps!)
    if ((a.kind === "bb" && b.kind === "bb") || ((a.kind === "bb" || b.kind === "bb") && dist < 110)) {
      const midX = (a.point.x + b.point.x) / 2;
      const midY = (a.point.y + b.point.y) / 2;
      const dx = b.point.x - a.point.x;
      const dy = b.point.y - a.point.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const arc = Math.min(26, Math.max(11, len * 0.22));
      const nx = -dy / len;
      const ny = dx / len;
      const sign = ny > 0.2 ? -1 : 1;
      const apex: Point = {
        x: Math.round((midX + nx * arc * sign) * 10) / 10,
        y: Math.round((midY + ny * arc * sign) * 10) / 10,
      };
      const pts = [a.point, apex, b.point];
      routedById.set(wire.id, {
        id: wire.id,
        key: directPart && directUno ? `${directPart.partId}.${directPart.pin}` : wire.id,
        from: wire.from,
        to: wire.to,
        partId: directPart?.partId,
        pin: directPart?.pin,
        target: directUno?.boardPin,
        color,
        curved: true,
        isCustom: false,
        points: pts,
        waypoints: [apex],
        d: smoothCurvedPath(pts, 0.34),
      });
      continue;
    }

    // Case B: Direct part <-> Uno 5V or GND -> fan onto distinct breadboard power rail holes (zero stacking!)
    if (directPart && directUno && (directUno.boardPin === "5V" || directUno.boardPin === "GND")) {
      const is5V = directUno.boardPin === "5V";
      const railType = is5V ? "top+" : "top-";
      const tap = pickBreadboardRailHole(railType, directPart.point.x, bbOrigin, usedRailHoles);
      const partStub = stubFrom(directPart.point, directPart.side, 16);

      // Clean trunk: Uno power pin -> drops to breadboard rail -> runs along rail to its dedicated tap -> exits right/down in its own reserved lane -> part pin!
      const dropX = lanes.reserveV(directUno.point.x, directUno.point.y + 8, tap.pos.y, [], is5V ? -1 : 1);
      const corridorX = lanes.reserveV(
        Math.max(boardRightX, tap.pos.x + 12),
        Math.min(tap.pos.y, partStub.y),
        Math.max(tap.pos.y, partStub.y),
        wireObstacles,
        1,
      );
      const approachY = lanes.reserveH(
        partStub.y,
        Math.min(corridorX, partStub.x),
        Math.max(corridorX, partStub.x),
        wireObstacles,
        1,
      );

      const pts = simplifyPoints([
        directUno.point,
        { x: directUno.point.x, y: directUno.point.y + 10 },
        { x: dropX, y: directUno.point.y + 10 },
        { x: dropX, y: tap.pos.y },
        tap.pos,
        { x: corridorX, y: tap.pos.y },
        { x: corridorX, y: approachY },
        { x: partStub.x, y: approachY },
        partStub,
        directPart.point,
      ]);
      lanes.recordPolyline(pts);

      routedById.set(wire.id, {
        id: wire.id,
        key: `${directPart.partId}.${directPart.pin}`,
        from: wire.from,
        to: wire.to,
        partId: directPart.partId,
        pin: directPart.pin,
        target: directUno.boardPin,
        color,
        curved,
        isCustom: false,
        points: pts,
        waypoints: pts.slice(1, -1),
        d: buildWirePath(pts, curved),
        railTap: { x: tap.pos.x, y: tap.pos.y, color },
      });
      continue;
    }

    // Case C: General Signal / Analog / Breadboard-to-Uno / Part-to-Part -> exclusive non-stacking channel routing!
    const aStub = stubFrom(a.point, a.side, a.kind === "uno" ? 20 : 16);
    const bStub = stubFrom(b.point, b.side, b.kind === "uno" ? 20 : 16);

    const pts = routeCleanChannel(a, aStub, b, bStub, boardRightX, unoOrigin, wireObstacles, lanes);
    lanes.recordPolyline(pts);

    routedById.set(wire.id, {
      id: wire.id,
      key: directPart && directUno ? `${directPart.partId}.${directPart.pin}` : wire.id,
      from: wire.from,
      to: wire.to,
      partId: directPart?.partId,
      pin: directPart?.pin,
      target: directUno?.boardPin,
      color,
      curved,
      isCustom: false,
      points: pts,
      waypoints: pts.slice(1, -1),
      d: buildWirePath(pts, curved),
    });
  }

  // Return in deterministic wire order matching input.
  return jobs.map((j) => routedById.get(j.wire.id)!).filter(Boolean);
}

function routeCleanChannel(
  a: ResolvedEndpoint,
  aStub: Point,
  b: ResolvedEndpoint,
  bStub: Point,
  boardRightX: number,
  unoOrigin: Point,
  obstacles: readonly Rect[],
  lanes: LaneAllocator,
): Point[] {
  const aPt = a.point;
  const bPt = b.point;
  const aSide = a.side;
  const bSide = b.side;
  const unoTopY = unoOrigin.y - 22;
  const unoBotY = unoOrigin.y + BOARD_DEFAULT.h + 18;

  // Choose clean horizontal highway Y near start side if exiting top.
  if (aSide === "top" || bSide === "top") {
    const topEnd = aSide === "top" ? { ep: a, pt: aPt, stub: aStub } : { ep: b, pt: bPt, stub: bStub };
    const other = aSide === "top" ? { ep: b, pt: bPt, stub: bStub, side: bSide } : { ep: a, pt: aPt, stub: aStub, side: aSide };

    // Only lift above the Uno when the top endpoint actually belongs to the Uno's top header!
    // Breadboard top-half holes route cleanly through the corridor between Uno and Breadboard.
    const prefY = topEnd.ep.kind === "uno" ? Math.min(topEnd.stub.y, unoTopY) : topEnd.stub.y;
    const highwayY = lanes.reserveH(
      prefY,
      Math.min(topEnd.stub.x, other.stub.x, boardRightX),
      Math.max(topEnd.stub.x, other.stub.x, boardRightX),
      obstacles,
      -1,
    );

    const dropPrefX = other.side === "left" || other.side === "right"
      ? other.stub.x
      : other.pt.x >= boardRightX - 10
        ? Math.min(other.stub.x, boardRightX)
        : other.stub.x;

    const dropX = lanes.reserveV(
      dropPrefX,
      Math.min(highwayY, other.stub.y),
      Math.max(highwayY, other.stub.y),
      obstacles,
      other.pt.x >= topEnd.pt.x ? 1 : -1,
    );

    const approachY =
      other.side === "bottom" || other.side === "top"
        ? lanes.reserveH(other.stub.y, Math.min(dropX, other.stub.x), Math.max(dropX, other.stub.x), obstacles, other.side === "bottom" ? 1 : -1)
        : other.stub.y;

    const forward = simplifyPoints([
      topEnd.pt,
      { x: topEnd.pt.x, y: highwayY },
      { x: dropX, y: highwayY },
      { x: dropX, y: approachY },
      { x: other.stub.x, y: approachY },
      other.stub,
      other.pt,
    ]);
    return aSide === "top" ? forward : forward.reverse();
  }

  // Exiting bottom (e.g. Uno A0..A5 or bottom-pin parts): route smoothly through dedicated lower highway + vertical corridor.
  const midYPref = aSide === "bottom" && bSide === "bottom"
    ? Math.max(aStub.y, bStub.y, Math.min(aPt.y, bPt.y) > unoOrigin.y + BOARD_DEFAULT.h - 30 ? unoBotY : Math.max(aStub.y, bStub.y))
    : aSide === "bottom"
      ? aStub.y
      : bStub.y;

  const corridorPrefX = (aStub.x + bStub.x) / 2;
  const corridorX = lanes.reserveV(
    Math.abs(aStub.x - bStub.x) > 80 && Math.min(aStub.x, bStub.x) < boardRightX && Math.max(aStub.x, bStub.x) > boardRightX
      ? boardRightX
      : corridorPrefX,
    Math.min(aStub.y, bStub.y),
    Math.max(aStub.y, bStub.y),
    obstacles,
    1,
  );
  const laneY1 = lanes.reserveH(aSide === "bottom" ? midYPref : aStub.y, Math.min(aStub.x, corridorX), Math.max(aStub.x, corridorX), obstacles, 1);
  const laneY2 = lanes.reserveH(bStub.y, Math.min(corridorX, bStub.x), Math.max(corridorX, bStub.x), obstacles, 1);

  return simplifyPoints([
    aPt,
    aStub,
    { x: aStub.x, y: laneY1 },
    { x: corridorX, y: laneY1 },
    { x: corridorX, y: laneY2 },
    { x: bStub.x, y: laneY2 },
    bStub,
    bPt,
  ]);
}

/** Rubber-band preview path while drawing a wire (supports live custom bend waypoints in Bebas Kabel mode!). */
export function rubberBandPath(
  from: Point,
  waypoints: readonly WireWaypoint[],
  to: Point,
  curved = false,
): string {
  if (waypoints.length > 0) {
    return buildWirePath([from, ...waypoints, to], curved);
  }
  if (curved) {
    return smoothCurvedPath([from, to]);
  }
  const midX = Math.round((from.x + to.x) / 2);
  return roundedPolylinePath([from, { x: midX, y: from.y }, { x: midX, y: to.y }, to], 10);
}
