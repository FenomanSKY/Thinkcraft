// [Diubah oleh Gemini - 2026-12-07] Model breadboard half-size 30-kolom fungsional ala Tinkercad (strip vertikal a-e / f-j, rel daya +/- atas & bawah, grup koneksi hijau, dan snap lubang).

export interface Point {
  x: number;
  y: number;
}

export const BOARD_DEFAULT = { x: 34, y: 84, w: 308, h: 170 } as const;
export const BREADBOARD_DEFAULT = { x: 34, y: 280, w: 332, h: 152 } as const;

export const BB_COL_X0 = 24;
export const BB_COL_PITCH = 9.8;
export const BB_ROW_PITCH = 8.4;

export const BB_TOP_POS_Y = 12;
export const BB_TOP_NEG_Y = 20.5;
export const BB_TOP_ROWS_Y0 = 35;
export const BB_BOT_ROWS_Y0 = 85.5;
export const BB_BOT_POS_Y = 131.5;
export const BB_BOT_NEG_Y = 140;

export const BB_TOP_ROW_NAMES = ["a", "b", "c", "d", "e"] as const;
export const BB_BOT_ROW_NAMES = ["f", "g", "h", "i", "j"] as const;

export type BreadboardSection = "rail-top-pos" | "rail-top-neg" | "top-strip" | "bot-strip" | "rail-bot-pos" | "rail-bot-neg";

export interface BreadboardHole {
  /** Endpoint id used in ProjectFile.wires, e.g. "bb.e10", "bb.tp_5", "bb.bn_12". */
  id: string;
  /** Human-readable label shown in tooltips, e.g. "Breadboard e10", "Top + rail #5". */
  label: string;
  /** Electrical bus/strip group id. All holes sharing the same group are internally shorted by copper clips. */
  group: string;
  section: BreadboardSection;
  /** Column number (1..30 for strips, 1..25 for rails). */
  col: number;
  row: string;
  /** Coordinates relative to the breadboard's top-left origin. */
  rx: number;
  ry: number;
}

function buildHoles(): BreadboardHole[] {
  const holes: BreadboardHole[] = [];

  // Power rail holes: 5 groups × 5 holes aligned with columns 2..6, 8..12, 14..18, 20..24, 26..30.
  const railDefs: { prefix: string; label: string; group: string; section: BreadboardSection; ry: number }[] = [
    { prefix: "tp", label: "Top + rail", group: "bb.rail:top+", section: "rail-top-pos", ry: BB_TOP_POS_Y },
    { prefix: "tn", label: "Top − rail", group: "bb.rail:top-", section: "rail-top-neg", ry: BB_TOP_NEG_Y },
    { prefix: "bp", label: "Bottom + rail", group: "bb.rail:bot+", section: "rail-bot-pos", ry: BB_BOT_POS_Y },
    { prefix: "bn", label: "Bottom − rail", group: "bb.rail:bot-", section: "rail-bot-neg", ry: BB_BOT_NEG_Y },
  ];

  for (const r of railDefs) {
    let idx = 1;
    for (let g = 0; g < 5; g++) {
      for (let j = 0; j < 5; j++) {
        const colZero = 1 + g * 6 + j;
        const rx = Math.round((BB_COL_X0 + colZero * BB_COL_PITCH) * 10) / 10;
        holes.push({
          id: `bb.${r.prefix}_${idx}`,
          label: `${r.label} #${idx}`,
          group: r.group,
          section: r.section,
          col: idx,
          row: r.prefix,
          rx,
          ry: r.ry,
        });
        idx++;
      }
    }
  }

  // Main terminal strips: 30 columns × (a..e on top, f..j on bottom).
  for (let c = 1; c <= 30; c++) {
    const rx = Math.round((BB_COL_X0 + (c - 1) * BB_COL_PITCH) * 10) / 10;
    BB_TOP_ROW_NAMES.forEach((rowName, ri) => {
      holes.push({
        id: `bb.${rowName}${c}`,
        label: `Breadboard ${rowName}${c}`,
        group: `bb.top:${c}`,
        section: "top-strip",
        col: c,
        row: rowName,
        rx,
        ry: Math.round((BB_TOP_ROWS_Y0 + ri * BB_ROW_PITCH) * 10) / 10,
      });
    });
    BB_BOT_ROW_NAMES.forEach((rowName, ri) => {
      holes.push({
        id: `bb.${rowName}${c}`,
        label: `Breadboard ${rowName}${c}`,
        group: `bb.bot:${c}`,
        section: "bot-strip",
        col: c,
        row: rowName,
        rx,
        ry: Math.round((BB_BOT_ROWS_Y0 + ri * BB_ROW_PITCH) * 10) / 10,
      });
    });
  }

  return holes;
}

export const BREADBOARD_HOLES: readonly BreadboardHole[] = buildHoles();

const HOLE_BY_ID = new Map<string, BreadboardHole>(BREADBOARD_HOLES.map((h) => [h.id, h]));

const HOLES_BY_GROUP = new Map<string, BreadboardHole[]>();
for (const h of BREADBOARD_HOLES) {
  const list = HOLES_BY_GROUP.get(h.group);
  if (list) list.push(h);
  else HOLES_BY_GROUP.set(h.group, [h]);
}

export function isBreadboardEndpoint(endpoint: string): boolean {
  return HOLE_BY_ID.has(endpoint);
}

export function breadboardHoleById(id: string): BreadboardHole | undefined {
  return HOLE_BY_ID.get(id);
}

/** World coordinates of a breadboard hole given the breadboard's current origin. */
export function breadboardHolePos(id: string, bbOrigin: Point = BREADBOARD_DEFAULT): Point | undefined {
  const h = HOLE_BY_ID.get(id);
  if (!h) return undefined;
  return { x: bbOrigin.x + h.rx, y: bbOrigin.y + h.ry };
}

/** Return all holes electrically connected to the given hole (same vertical 5-hole strip or same power rail). */
export function breadboardConnectedHoles(holeId: string): readonly BreadboardHole[] {
  const h = HOLE_BY_ID.get(holeId);
  if (!h) return [];
  return HOLES_BY_GROUP.get(h.group) ?? [];
}

/** Return all holes belonging to a breadboard electrical group id (e.g. "bb.top:10" or "bb.rail:top+"). */
export function breadboardHolesInGroup(group: string): readonly BreadboardHole[] {
  return HOLES_BY_GROUP.get(group) ?? [];
}

/** Find the closest breadboard hole within maxDist (px) of a world point. */
export function nearestBreadboardHole(
  worldPt: Point,
  bbOrigin: Point = BREADBOARD_DEFAULT,
  maxDist = 9,
): { hole: BreadboardHole; pos: Point; dist: number } | null {
  const lx = worldPt.x - bbOrigin.x;
  const ly = worldPt.y - bbOrigin.y;
  if (lx < -maxDist || ly < -maxDist || lx > BREADBOARD_DEFAULT.w + maxDist || ly > BREADBOARD_DEFAULT.h + maxDist) {
    return null;
  }
  let best: BreadboardHole | null = null;
  let bestD2 = maxDist * maxDist;
  for (const h of BREADBOARD_HOLES) {
    const dx = lx - h.rx;
    const dy = ly - h.ry;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = h;
    }
  }
  if (!best) return null;
  return {
    hole: best,
    pos: { x: bbOrigin.x + best.rx, y: bbOrigin.y + best.ry },
    dist: Math.sqrt(bestD2),
  };
}

/**
 * Compute a snap offset for dragging a component near the breadboard so its pins land cleanly inside holes.
 * Returns null if no pin is close enough to any breadboard hole.
 */
export function snapPartPinsToBreadboard(
  pinWorldPositions: readonly Point[],
  bbOrigin: Point = BREADBOARD_DEFAULT,
  maxSnapDist = 11,
): { dx: number; dy: number; snappedHoleIds: string[] } | null {
  if (pinWorldPositions.length === 0) return null;

  // Pick the pin closest to any breadboard hole as the anchor, then verify how many pins land cleanly.
  let bestShift: { dx: number; dy: number; score: number; snappedHoleIds: string[] } | null = null;

  for (const p of pinWorldPositions) {
    const hit = nearestBreadboardHole(p, bbOrigin, maxSnapDist);
    if (!hit) continue;
    const dx = hit.pos.x - p.x;
    const dy = hit.pos.y - p.y;
    const snappedHoleIds: string[] = [];
    let totalErr = 0;
    for (const q of pinWorldPositions) {
      const shifted = { x: q.x + dx, y: q.y + dy };
      const qHit = nearestBreadboardHole(shifted, bbOrigin, 3.8);
      if (qHit) {
        snappedHoleIds.push(qHit.hole.id);
        totalErr += qHit.dist;
      }
    }
    // Prefer shifts that snap the most pins simultaneously, breaking ties by shortest travel.
    const score = snappedHoleIds.length * 100 - totalErr - hit.dist;
    if (!bestShift || score > bestShift.score) {
      bestShift = { dx, dy, score, snappedHoleIds };
    }
  }

  if (!bestShift || bestShift.snappedHoleIds.length === 0) return null;
  return { dx: bestShift.dx, dy: bestShift.dy, snappedHoleIds: bestShift.snappedHoleIds };
}

/** Pick an unoccupied power-rail hole closest to a target X coordinate (for tidy non-stacking rail taps). */
export function pickBreadboardRailHole(
  rail: "top+" | "top-" | "bot+" | "bot-",
  targetX: number,
  bbOrigin: Point,
  usedHoleIds: Set<string>,
): { hole: BreadboardHole; pos: Point } {
  const holes = HOLES_BY_GROUP.get(`bb.rail:${rail}`) ?? [];
  let best = holes[0]!;
  let bestScore = Infinity;
  for (const h of holes) {
    const wx = bbOrigin.x + h.rx;
    const penalty = usedHoleIds.has(h.id) ? 1000 : 0;
    const score = Math.abs(wx - targetX) + penalty;
    if (score < bestScore) {
      bestScore = score;
      best = h;
    }
  }
  usedHoleIds.add(best.id);
  return { hole: best, pos: { x: bbOrigin.x + best.rx, y: bbOrigin.y + best.ry } };
}
