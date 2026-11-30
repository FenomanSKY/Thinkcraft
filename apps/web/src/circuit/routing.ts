// [Diubah oleh Gemini - 2026-11-29] Router kabel ortogonal (Manhattan) berpenghindar halangan dengan tikungan membulat, rel daya breadboard, dan pewarnaan berbasis token --wire-*.
import type { PartInstance } from "@rakit/shared";
import { partPins, type BoardPin, type PinDef } from "./catalog";
import { BB_GND_RAIL_Y, BB_POS_RAIL_Y, BOARD, BREADBOARD, boardAnchorFor } from "./boardArt";
import { partLayout, type PinSide } from "./partArt";

export interface Point {
  x: number;
  y: number;
}

export interface RoutedWire {
  key: string;
  partId: string;
  pin: PinDef;
  target: BoardPin;
  color: string;
  d: string;
  /** Optional breadboard power-rail tap dot for 5V / GND wires. */
  railTap?: { x: number; y: number; color: string };
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Semantic theme-aware wire colors anchored on tokens.css (--wire-*). */
const SIGNAL_PALETTE = [
  "var(--wire-signal)",
  "var(--wire-sda)",
  "var(--wire-sig-3)",
  "var(--wire-sig-4)",
  "var(--wire-sig-5)",
  "var(--wire-sig-6)",
];

export function wireColorFor(part: PartInstance, pin: PinDef, target: BoardPin, signalIdx: number): string {
  if (pin.type === "power" || target === "5V" || target === "3V3") return "var(--wire-red)";
  if (pin.type === "ground" || target === "GND") return "var(--wire-ground)";
  if (pin.type === "pwm" || pin.name === "signal") return "var(--wire-signal)";
  if (pin.name === "out" || pin.name === "sda" || pin.type === "analog") return "var(--wire-sda)";
  if (pin.name === "dout") return "var(--wire-signal)";
  return SIGNAL_PALETTE[signalIdx % SIGNAL_PALETTE.length]!;
}

/** Remove redundant collinear intermediate points. */
function simplify(pts: Point[]): Point[] {
  if (pts.length <= 2) return pts;
  const dedup: Point[] = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const prev = dedup[dedup.length - 1]!;
    const cur = pts[i]!;
    if (Math.abs(cur.x - prev.x) > 0.5 || Math.abs(cur.y - prev.y) > 0.5) dedup.push(cur);
  }
  if (dedup.length <= 2) return dedup;
  const out: Point[] = [dedup[0]!];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1]!;
    const b = dedup[i]!;
    const c = dedup[i + 1]!;
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!sameX && !sameY) out.push(b);
  }
  out.push(dedup[dedup.length - 1]!);
  return out;
}

/** Convert orthogonal polyline into a smooth SVG path with rounded corners (radius r). */
export function roundedOrthoPath(rawPts: Point[], r = 6): string {
  const pts = simplify(rawPts);
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0]!.x} ${pts[0]!.y}`;
  const parts: string[] = [`M ${round1(pts[0]!.x)} ${round1(pts[0]!.y)}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const dx1 = p1.x - p0.x;
    const dy1 = p1.y - p0.y;
    const len1 = Math.hypot(dx1, dy1);
    const dx2 = p2.x - p1.x;
    const dy2 = p2.y - p1.y;
    const len2 = Math.hypot(dx2, dy2);
    const rad = Math.min(r, len1 / 2, len2 / 2);
    if (rad < 1) {
      parts.push(`L ${round1(p1.x)} ${round1(p1.y)}`);
      continue;
    }
    const bx = p1.x - (dx1 / len1) * rad;
    const by = p1.y - (dy1 / len1) * rad;
    const ax = p1.x + (dx2 / len2) * rad;
    const ay = p1.y + (dy2 / len2) * rad;
    parts.push(`L ${round1(bx)} ${round1(by)} Q ${round1(p1.x)} ${round1(p1.y)} ${round1(ax)} ${round1(ay)}`);
  }
  const last = pts[pts.length - 1]!;
  parts.push(`L ${round1(last.x)} ${round1(last.y)}`);
  return parts.join(" ");
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function stubFrom(p: Point, side: PinSide, dist: number): Point {
  switch (side) {
    case "left":
      return { x: p.x - dist, y: p.y };
    case "right":
      return { x: p.x + dist, y: p.y };
    case "top":
      return { x: p.x, y: p.y - dist };
    case "bottom":
      return { x: p.x, y: p.y + dist };
  }
}

// Fast binary min-heap for 2D grid A* routing.
class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, val: number) {
    let i = this.keys.length;
    this.keys.push(key);
    this.vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p]! <= key) break;
      this.keys[i] = this.keys[p]!;
      this.vals[i] = this.vals[p]!;
      i = p;
    }
    this.keys[i] = key;
    this.vals[i] = val;
  }
  pop(): number {
    const top = this.vals[0]!;
    const lastK = this.keys.pop()!;
    const lastV = this.vals.pop()!;
    if (this.keys.length > 0) {
      let i = 0;
      const n = this.keys.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let sm = i;
        if (l < n && this.keys[l]! < lastK) sm = l;
        if (r < n && this.keys[r]! < (sm === i ? lastK : this.keys[sm]!)) sm = r;
        if (sm === i) break;
        this.keys[i] = this.keys[sm]!;
        this.vals[i] = this.vals[sm]!;
        i = sm;
      }
      this.keys[i] = lastK;
      this.vals[i] = lastV;
    }
    return top;
  }
}

const DIRS: [number, number][] = [
  [1, 0],  // 0: right
  [-1, 0], // 1: left
  [0, 1],  // 2: down
  [0, -1], // 3: up
];

/**
 * Route all wired connections cleanly with orthogonal paths, avoiding Uno, Breadboard and part bodies.
 * 5V and GND wires plug from the Uno POWER header into the breadboard +5V / GND rails and branch to each part.
 */
export function routeCircuitWires(
  parts: PartInstance[],
  posOf: (id: string) => Point,
  canvasSize: { w: number; h: number },
): RoutedWire[] {
  // Collect all wired endpoints first so we can order fanouts cleanly.
  interface Job {
    key: string;
    part: PartInstance;
    pin: PinDef;
    target: BoardPin;
    partPt: Point;
    partSide: PinSide;
    boardPt: Point;
    boardSide: "top" | "bottom";
    boardOrder: number;
    color: string;
    isPowerRail: boolean;
    railKind?: "5V" | "GND";
  }

  const jobs: Job[] = [];
  let sigIdx = 0;
  for (const part of parts) {
    const pos = posOf(part.id);
    const layout = partLayout(part);
    const slotMap = new Map(layout.pins.map((s) => [s.name, s]));
    for (const pin of partPins(part)) {
      const target = part.pins[pin.name] as BoardPin | undefined;
      if (!target) continue;
      const slot = slotMap.get(pin.name);
      if (!slot) continue;
      const partPt = { x: pos.x + slot.x, y: pos.y + slot.y };
      const anchor = boardAnchorFor(target, partPt);
      if (!anchor) continue;
      const isSignal = pin.type !== "power" && pin.type !== "ground" && target !== "5V" && target !== "3V3" && target !== "GND";
      const color = wireColorFor(part, pin, target, isSignal ? sigIdx++ : 0);
      const railKind = target === "5V" ? "5V" : target === "GND" ? "GND" : undefined;
      jobs.push({
        key: `${part.id}.${pin.name}`,
        part,
        pin,
        target,
        partPt,
        partSide: slot.side,
        boardPt: { x: anchor.x, y: anchor.y },
        boardSide: anchor.side,
        boardOrder: anchor.order,
        color,
        isPowerRail: railKind !== undefined,
        railKind,
      });
    }
  }

  if (jobs.length === 0) return [];

  // Build dynamic grid over the active area.
  const STEP = canvasSize.w > 1400 || canvasSize.h > 900 ? 12 : 8;
  const cols = Math.ceil((canvasSize.w + 16) / STEP) + 1;
  const rows = Math.ceil((canvasSize.h + 16) / STEP) + 1;
  const total = cols * rows;

  const toCol = (x: number) => Math.max(1, Math.min(cols - 2, Math.round(x / STEP)));
  const toRow = (y: number) => Math.max(1, Math.min(rows - 2, Math.round(y / STEP)));

  // Mark static obstacles: Uno PCB, Breadboard, and every part body (with a small clearance margin).
  const obstacles: Box[] = [
    { x1: BOARD.x - 10, y1: BOARD.y - 2, x2: BOARD.x + BOARD.w + 4, y2: BOARD.y + BOARD.h + 2 },
    { x1: BREADBOARD.x - 2, y1: BREADBOARD.y - 2, x2: BREADBOARD.x + BREADBOARD.w + 2, y2: BREADBOARD.y + BREADBOARD.h + 14 },
  ];
  for (const part of parts) {
    const pos = posOf(part.id);
    const { body } = partLayout(part);
    obstacles.push({
      x1: pos.x + body.x - 4,
      y1: pos.y - 2,
      x2: pos.x + body.x + body.w + 4,
      y2: pos.y + body.y + body.h + 4,
    });
  }

  const blocked = new Uint8Array(total);
  for (const box of obstacles) {
    const c1 = Math.max(0, Math.floor(box.x1 / STEP));
    const c2 = Math.min(cols - 1, Math.ceil(box.x2 / STEP));
    const r1 = Math.max(0, Math.floor(box.y1 / STEP));
    const r2 = Math.min(rows - 1, Math.ceil(box.y2 / STEP));
    for (let r = r1; r <= r2; r++) {
      const off = r * cols;
      for (let c = c1; c <= c2; c++) blocked[off + c] = 1;
    }
  }

  // Per-cell usage counts so parallel wires fan out cleanly into separate lanes instead of overlapping!
  const usedH = new Uint8Array(total);
  const usedV = new Uint8Array(total);

  // Sort jobs: route top-board signals from rightmost pin (D0) to leftmost (D13) so higher bus lanes nest neatly!
  const sortedJobs = [...jobs].sort((a, b) => {
    if (a.isPowerRail !== b.isPowerRail) return a.isPowerRail ? 1 : -1;
    if (a.boardSide !== b.boardSide) return a.boardSide === "top" ? -1 : 1;
    return b.boardOrder - a.boardOrder;
  });

  // Assign staggered top-bus departure heights for Uno top pins so D2..D10 fan out cleanly.
  const topJobs = sortedJobs.filter((j) => j.boardSide === "top" && !j.isPowerRail);
  const topClearance = new Map<string, number>();
  topJobs.forEach((j, idx) => {
    // Innermost pins get lower tracks, outer/left pins step up cleanly in 7.5px lanes.
    const lift = 16 + (idx % 9) * 7.5;
    topClearance.set(j.key, Math.max(8, BOARD.y - lift));
  });

  // Reusable typed buffers for A* (fast, zero GC churn).
  const states = total * 4;
  const gScore = new Int32Array(states);
  const cameFrom = new Int32Array(states);
  const stamp = new Int32Array(states);
  let runStamp = 0;

  function routeGrid(startPt: Point, endPt: Point, prefStartDir: number): Point[] {
    const sc = toCol(startPt.x);
    const sr = toRow(startPt.y);
    const ec = toCol(endPt.x);
    const er = toRow(endPt.y);

    runStamp++;
    const heap = new MinHeap();
    const startIdx = (sr * cols + sc) * 4 + prefStartDir;
    stamp[startIdx] = runStamp;
    gScore[startIdx] = 0;
    cameFrom[startIdx] = -1;
    heap.push((Math.abs(ec - sc) + Math.abs(er - sr)) * 10, startIdx);

    let bestGoal = -1;
    let expanded = 0;
    const MAX_EXPAND = 18_000;

    while (heap.size > 0 && expanded++ < MAX_EXPAND) {
      const cur = heap.pop();
      const curDir = cur & 3;
      const cell = cur >> 2;
      const cr = Math.floor(cell / cols);
      const cc = cell - cr * cols;

      if (cc === ec && cr === er) {
        bestGoal = cur;
        break;
      }

      const curG = gScore[cur]!;
      for (let d = 0; d < 4; d++) {
        // Disallow 180-degree reversal.
        if ((d ^ 1) === curDir) continue;
        const nc = cc + DIRS[d]![0];
        const nr = cr + DIRS[d]![1];
        if (nc <= 0 || nc >= cols - 1 || nr <= 0 || nr >= rows - 1) continue;
        const nCell = nr * cols + nc;
        const isEnd = nc === ec && nr === er;
        const isStartNear = Math.abs(nc - sc) + Math.abs(nr - sr) <= 1;

        let stepCost = 10;
        if (d !== curDir) stepCost += 22; // Prefer long straight segments over staircases.
        if (blocked[nCell] && !isEnd && !isStartNear) {
          // Soft-hard wall: strongly avoid cutting through boards/parts, but allow escape if completely trapped.
          stepCost += 2400;
        }
        // Discourage overlapping an existing wire in the same orientation; small penalty for clean perpendicular crossing.
        const horiz = d < 2;
        if (horiz) {
          stepCost += usedH[nCell]! * 95 + usedV[nCell]! * 14;
        } else {
          stepCost += usedV[nCell]! * 95 + usedH[nCell]! * 14;
        }

        const nState = (nCell << 2) | d;
        const ng = curG + stepCost;
        if (stamp[nState] !== runStamp || ng < gScore[nState]!) {
          stamp[nState] = runStamp;
          gScore[nState] = ng;
          cameFrom[nState] = cur;
          const h = (Math.abs(ec - nc) + Math.abs(er - nr)) * 10;
          heap.push(ng + h, nState);
        }
      }
    }

    if (bestGoal === -1) {
      // Fallback: simple orthogonal dogleg.
      const midX = Math.round((startPt.x + endPt.x) / 2);
      return [startPt, { x: midX, y: startPt.y }, { x: midX, y: endPt.y }, endPt];
    }

    // Reconstruct grid path and record track occupancy.
    const rev: Point[] = [];
    let s = bestGoal;
    while (s !== -1) {
      const dir = s & 3;
      const cell = s >> 2;
      const r = Math.floor(cell / cols);
      const c = cell - r * cols;
      if (dir < 2) usedH[cell] = Math.min(250, usedH[cell]! + 1);
      else usedV[cell] = Math.min(250, usedV[cell]! + 1);
      rev.push({ x: c * STEP, y: r * STEP });
      s = cameFrom[s]!;
    }
    rev.reverse();
    return rev;
  }

  const routedMap = new Map<string, RoutedWire>();

  for (const job of sortedJobs) {
    if (job.isPowerRail && job.railKind) {
      // Route Uno POWER pin -> Breadboard power rail -> branch out cleanly to part's vcc/gnd pin.
      const is5v = job.railKind === "5V";
      const railY = is5v ? BB_POS_RAIL_Y : BB_GND_RAIL_Y;
      const feederX = Math.round(job.boardPt.x);
      const tapX = BREADBOARD.x + BREADBOARD.w - 18;
      const exitX = BREADBOARD.x + BREADBOARD.w + (is5v ? 10 : 18);

      const partStub = stubFrom(job.partPt, job.partSide, 14);
      const midPath = routeGrid({ x: exitX, y: railY }, partStub, 0);
      const midStart = midPath[0] ?? { x: exitX, y: railY };
      const midEnd = midPath[midPath.length - 1] ?? partStub;

      // Stitch exact Uno anchor -> straight down to breadboard rail -> right edge -> A* path -> exact part pin.
      const pts: Point[] = [
        job.boardPt,
        { x: feederX, y: railY },
        { x: exitX, y: railY },
        { x: exitX, y: midStart.y },
        ...midPath,
        job.partSide === "left" || job.partSide === "right"
          ? { x: midEnd.x, y: partStub.y }
          : { x: partStub.x, y: midEnd.y },
        partStub,
        job.partPt,
      ];

      routedMap.set(job.key, {
        key: job.key,
        partId: job.part.id,
        pin: job.pin,
        target: job.target,
        color: job.color,
        d: roundedOrthoPath(pts, 5.5),
        railTap: { x: tapX, y: railY, color: job.color },
      });
      continue;
    }

    // Standard signal / analog / 3V3 wire:
    const boardStubY =
      job.boardSide === "top"
        ? (topClearance.get(job.key) ?? BOARD.y - 24)
        : BOARD.y + BOARD.h + 22;
    const boardStub: Point = { x: job.boardPt.x, y: boardStubY };
    const partStub = stubFrom(job.partPt, job.partSide, 14);
    const prefDir = job.boardSide === "top" ? 3 : 2;
    const gridPts = routeGrid(boardStub, partStub, prefDir);

    // Connect exact board pin -> board stub -> grid route -> part stub -> exact part pin!
    const gStart = gridPts[0] ?? boardStub;
    const gEnd = gridPts[gridPts.length - 1] ?? partStub;
    const pts: Point[] = [
      job.boardPt,
      { x: job.boardPt.x, y: boardStub.y },
      { x: gStart.x, y: boardStub.y },
      ...gridPts,
      job.partSide === "left" || job.partSide === "right"
        ? { x: gEnd.x, y: partStub.y }
        : { x: partStub.x, y: gEnd.y },
      partStub,
      job.partPt,
    ];

    routedMap.set(job.key, {
      key: job.key,
      partId: job.part.id,
      pin: job.pin,
      target: job.target,
      color: job.color,
      d: roundedOrthoPath(pts, 6),
    });
  }

  // Return in original deterministic part/pin order so DOM order stays predictable for tests.
  return jobs.map((j) => routedMap.get(j.key)!);
}

/** Orthogonal rubber-band preview path while the user is actively wiring a pin. */
export function rubberBandPath(from: Point, to: Point): string {
  const midX = Math.round((from.x + to.x) / 2);
  return roundedOrthoPath([from, { x: midX, y: from.y }, { x: midX, y: to.y }, to], 6);
}
