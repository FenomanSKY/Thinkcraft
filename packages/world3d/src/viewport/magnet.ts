// [Diubah oleh Gemini - 2026-12-07] Mesin fitur Magnet ala Tinkercad (smart center/edge/surface height snap + panduan garis 3D).
import * as THREE from "three";
import type { BoundingBox3 } from "../geometry/mesh-math.js";
import type { AxisName, Vec3 } from "../scene-types.js";
import { disposeObject3D } from "./materials.js";

export type MagnetSnapMode = "center-xy" | "stack-top" | "center-top" | "match-z";

export interface MagnetTarget {
  id: string;
  name: string;
  bounds: BoundingBox3;
}

export interface MagnetGuideLine {
  axis: AxisName;
  kind: "center" | "edge" | "surface";
  from: Vec3;
  to: Vec3;
  label: string;
  targetId?: string;
}

export interface MagnetSnapResult {
  /** Additional correction offset [dx, dy, dz] in mm to apply to the candidate moving bounds. */
  correction: Vec3;
  /** Which axes snapped and a concise tag per axis. */
  snapped: Partial<Record<AxisName, string>>;
  /** Visual 3D guide lines to render during drag. */
  guides: MagnetGuideLine[];
  /** Human-readable HUD summary (null if nothing snapped). */
  summary: string | null;
}

export interface MagneticDragOptions {
  /** Allowed snap axes during this drag (e.g. ["x","y"] or ["z"]). */
  axes: readonly AxisName[];
  /** Snap pull radius for center alignment (mm, default 8). */
  centerThresholdMm?: number;
  /** Snap pull radius for edge alignment (mm, default 6). */
  edgeThresholdMm?: number;
  /** Snap pull radius for height/surface Z alignment (mm, default 7). */
  zThresholdMm?: number;
  /** Automatically sit object base flush onto overlapping surface beneath it during XY drag. */
  autoSurfaceZ?: boolean;
  /** Maximum Z difference (mm) allowed for autoSurfaceZ during XY drag (default 18 mm). */
  surfaceCaptureMm?: number;
}

function boundsOverlapXY(a: BoundingBox3, b: BoundingBox3, margin = 0.5): boolean {
  return (
    a.max[0] > b.min[0] + margin &&
    a.min[0] < b.max[0] - margin &&
    a.max[1] > b.min[1] + margin &&
    a.min[1] < b.max[1] - margin
  );
}

function shiftBounds(b: BoundingBox3, dx: number, dy: number, dz: number): BoundingBox3 {
  return {
    min: [b.min[0] + dx, b.min[1] + dy, b.min[2] + dz],
    max: [b.max[0] + dx, b.max[1] + dy, b.max[2] + dz],
    size: [...b.size],
    center: [b.center[0] + dx, b.center[1] + dy, b.center[2] + dz],
  };
}

function proximityScore(a: BoundingBox3, b: BoundingBox3): number {
  const dx = Math.max(0, Math.max(a.min[0] - b.max[0], b.min[0] - a.max[0]));
  const dy = Math.max(0, Math.max(a.min[1] - b.max[1], b.min[1] - a.max[1]));
  const dz = Math.max(0, Math.max(a.min[2] - b.max[2], b.min[2] - a.max[2]));
  return Math.hypot(dx, dy, dz);
}

/**
 * Compute Tinkercad-style magnetic alignment corrections (center XY, flush edges,
 * matching height Z, and surface sitting) while dragging one or more objects.
 */
export function computeMagneticDragSnap(
  moving: BoundingBox3,
  targets: readonly MagnetTarget[],
  opts: MagneticDragOptions,
): MagnetSnapResult {
  const centerTol = opts.centerThresholdMm ?? 8;
  const edgeTol = opts.edgeThresholdMm ?? 6;
  const zTol = opts.zThresholdMm ?? 7;
  const surfaceCapture = opts.surfaceCaptureMm ?? 22;

  const correction: Vec3 = [0, 0, 0];
  const snapped: Partial<Record<AxisName, string>> = {};
  const guides: MagnetGuideLine[] = [];

  // Filter targets within reasonable spatial reach (650 mm) so distant objects never hijack drags
  const nearby = targets.filter((t) => proximityScore(moving, t.bounds) <= 650);

  // 1. Horizontal magnetic snap (X & Y: center-to-center priority, then flush edges)
  for (const axisName of ["x", "y"] as const) {
    if (!opts.axes.includes(axisName)) continue;
    const ax = axisName === "x" ? 0 : 1;
    const perp = ax === 0 ? 1 : 0;

    let best: {
      delta: number;
      score: number;
      kind: "center" | "edge";
      label: string;
      coord: number;
      target: MagnetTarget;
    } | null = null;

    for (const target of nearby) {
      const tb = target.bounds;
      const distBonus = proximityScore(moving, tb) * 0.004;

      // Center-to-center (highest priority, slightly preferred over edge)
      const cDelta = tb.center[ax] - moving.center[ax];
      if (Math.abs(cDelta) <= centerTol) {
        const score = Math.abs(cDelta) * 0.72 + distBonus;
        if (!best || score < best.score) {
          best = {
            delta: cDelta,
            score,
            kind: "center",
            label: `Center ${axisName.toUpperCase()}`,
            coord: tb.center[ax],
            target,
          };
        }
      }

      // Edge-to-edge & flush contact candidates
      const edgeCandidates: { delta: number; coord: number; tag: string }[] = [
        { delta: tb.max[ax] - moving.min[ax], coord: tb.max[ax], tag: `Flush ${axisName.toUpperCase()}` },
        { delta: tb.min[ax] - moving.max[ax], coord: tb.min[ax], tag: `Flush ${axisName.toUpperCase()}` },
        { delta: tb.min[ax] - moving.min[ax], coord: tb.min[ax], tag: `Edge ${axisName.toUpperCase()}` },
        { delta: tb.max[ax] - moving.max[ax], coord: tb.max[ax], tag: `Edge ${axisName.toUpperCase()}` },
      ];
      for (const cand of edgeCandidates) {
        if (Math.abs(cand.delta) > edgeTol) continue;
        const score = Math.abs(cand.delta) + 0.6 + distBonus;
        if (!best || score < best.score) {
          best = {
            delta: cand.delta,
            score,
            kind: "edge",
            label: cand.tag,
            coord: cand.coord,
            target,
          };
        }
      }
    }

    if (best) {
      correction[ax] = Number(best.delta.toFixed(4));
      snapped[axisName] = best.label;
      const tb = best.target.bounds;
      const shifted = shiftBounds(moving, correction[0], correction[1], correction[2]);
      const spanMin = Math.min(shifted.min[perp], tb.min[perp]) - 18;
      const spanMax = Math.max(shifted.max[perp], tb.max[perp]) + 18;
      const zLine = Math.max(shifted.min[2], tb.min[2], 1);
      const from: Vec3 = ax === 0 ? [best.coord, spanMin, zLine] : [spanMin, best.coord, zLine];
      const to: Vec3 = ax === 0 ? [best.coord, spanMax, zLine] : [spanMax, best.coord, zLine];
      guides.push({
        axis: axisName,
        kind: best.kind,
        from,
        to,
        label: best.label,
        targetId: best.target.id,
      });
    }
  }

  const afterXY = shiftBounds(moving, correction[0], correction[1], 0);

  // 2. Vertical magnetic snap (Z: explicit Z drag OR auto-surface sitting during XY drag)
  if (opts.axes.includes("z")) {
    let bestZ: {
      delta: number;
      score: number;
      kind: "center" | "edge" | "surface";
      label: string;
      zCoord: number;
      target?: MagnetTarget;
    } | null = null;

    // Workplane floor Z = 0 (tighter 2.5 mm capture so small intentional lifts like +5..6 mm never get pulled back to 0)
    const floorTol = Math.min(2.5, zTol);
    if (Math.abs(0 - afterXY.min[2]) <= floorTol) {
      bestZ = {
        delta: -afterXY.min[2],
        score: Math.abs(afterXY.min[2]) * 0.85,
        kind: "surface",
        label: "Floor Z=0",
        zCoord: 0,
      };
    }

    for (const target of nearby) {
      const tb = target.bounds;
      const overlaps = boundsOverlapXY(afterXY, tb, 0.2);
      const distBonus = overlaps ? 0 : proximityScore(afterXY, tb) * 0.005 + 0.5;
      const zCandidates: { delta: number; coord: number; kind: "center" | "edge" | "surface"; label: string; prio: number }[] = [
        // Sit base flush on top surface of target
        { delta: tb.max[2] - afterXY.min[2], coord: tb.max[2], kind: "surface", label: `Top Z ${Math.round(tb.max[2])}mm`, prio: 0.7 },
        // Center Z match
        { delta: tb.center[2] - afterXY.center[2], coord: tb.center[2], kind: "center", label: "Center Z", prio: 0.85 },
        // Base height match
        { delta: tb.min[2] - afterXY.min[2], coord: tb.min[2], kind: "edge", label: `Base Z ${Math.round(tb.min[2])}mm`, prio: 1.0 },
        // Top flush with underside of ceiling/tunnel
        { delta: tb.min[2] - afterXY.max[2], coord: tb.min[2], kind: "surface", label: `Under Z ${Math.round(tb.min[2])}mm`, prio: 0.9 },
        // Top-to-top flush
        { delta: tb.max[2] - afterXY.max[2], coord: tb.max[2], kind: "edge", label: `Flush Top Z`, prio: 1.05 },
      ];
      for (const c of zCandidates) {
        if (Math.abs(c.delta) > zTol) continue;
        const score = Math.abs(c.delta) * c.prio + distBonus;
        if (!bestZ || score < bestZ.score) {
          bestZ = { delta: c.delta, score, kind: c.kind, label: c.label, zCoord: c.coord, target };
        }
      }
    }

    if (bestZ) {
      correction[2] = Number(bestZ.delta.toFixed(4));
      snapped.z = bestZ.label;
      const tb = bestZ.target?.bounds;
      const x1 = tb ? Math.min(afterXY.min[0], tb.min[0]) - 14 : afterXY.min[0] - 20;
      const x2 = tb ? Math.max(afterXY.max[0], tb.max[0]) + 14 : afterXY.max[0] + 20;
      const yMid = tb ? (afterXY.center[1] + tb.center[1]) * 0.5 : afterXY.center[1];
      guides.push({
        axis: "z",
        kind: bestZ.kind,
        from: [x1, yMid, bestZ.zCoord],
        to: [x2, yMid, bestZ.zCoord],
        label: bestZ.label,
        targetId: bestZ.target?.id,
      });
    }
  } else if (opts.autoSurfaceZ) {
    // During XY drag with Magnet ON, gently snap base Z onto overlapping surface when close
    let bestSupport: { target: MagnetTarget; zTop: number; gap: number } | null = null;
    for (const target of nearby) {
      const tb = target.bounds;
      if (!boundsOverlapXY(afterXY, tb, 1.0)) continue;
      // Don't snap onto an object that towers far above the dragged item (e.g. tunnel roof when moving inside tunnel)
      const gap = tb.max[2] - afterXY.min[2];
      if (Math.abs(gap) <= surfaceCapture) {
        if (!bestSupport || Math.abs(gap) < Math.abs(bestSupport.gap)) {
          bestSupport = { target, zTop: tb.max[2], gap };
        }
      }
    }
    if (bestSupport && Math.abs(bestSupport.gap) > 1e-4) {
      correction[2] = Number(bestSupport.gap.toFixed(4));
      snapped.z = `On ${bestSupport.target.name} (${Math.round(bestSupport.zTop)}mm)`;
      const tb = bestSupport.target.bounds;
      guides.push({
        axis: "z",
        kind: "surface",
        from: [Math.min(afterXY.min[0], tb.min[0]) - 10, afterXY.center[1], bestSupport.zTop],
        to: [Math.max(afterXY.max[0], tb.max[0]) + 10, afterXY.center[1], bestSupport.zTop],
        label: `Surface Z ${Math.round(bestSupport.zTop)}mm`,
        targetId: bestSupport.target.id,
      });
    }
  }

  const parts = [snapped.x, snapped.y, snapped.z].filter((s): s is string => Boolean(s));
  return {
    correction,
    snapped,
    guides,
    summary: parts.length > 0 ? `Magnet: ${parts.join(" · ")}` : null,
  };
}

/**
 * Compute Z delta to drop an object neatly onto the highest surface directly beneath its XY footprint
 * (or onto the Z = 0 workplane floor if nothing lies underneath).
 */
export function computeDropToSurfaceDeltaZ(moving: BoundingBox3, targets: readonly MagnetTarget[]): number {
  let highestSupportZ = 0;
  for (const target of targets) {
    const tb = target.bounds;
    if (!boundsOverlapXY(moving, tb, 0.5)) continue;
    // Support must lie at or below the object's vertical midpoint (or slightly above base when slightly sunken)
    if (tb.max[2] <= moving.min[2] + Math.max(4, moving.size[2] * 0.45) && tb.max[2] > highestSupportZ) {
      highestSupportZ = tb.max[2];
    }
  }
  return Number((highestSupportZ - moving.min[2]).toFixed(4));
}

/**
 * Compute delta [dx, dy, dz] to magnetically snap `moving` onto `anchor` (e.g. centered on top).
 */
export function computeMagnetSnapToTarget(
  moving: BoundingBox3,
  anchor: BoundingBox3,
  mode: MagnetSnapMode,
): Vec3 {
  const dx = mode === "center-xy" || mode === "center-top" ? anchor.center[0] - moving.center[0] : 0;
  const dy = mode === "center-xy" || mode === "center-top" ? anchor.center[1] - moving.center[1] : 0;
  let dz = 0;
  if (mode === "stack-top" || mode === "center-top") {
    dz = anchor.max[2] - moving.min[2];
  } else if (mode === "match-z") {
    dz = anchor.min[2] - moving.min[2];
  }
  return [Number(dx.toFixed(4)), Number(dy.toFixed(4)), Number(dz.toFixed(4))];
}

function quatFromYTo(dir: THREE.Vector3): THREE.Quaternion {
  const n = dir.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  if (n.dot(up) < -0.9999) return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  return new THREE.Quaternion().setFromUnitVectors(up, n);
}

/**
 * Renders bold 3D magnetic snap alignment guide lines (real CylinderGeometry so ANGLE never thins them to 1 px).
 */
export class MagnetGuideOverlay {
  public readonly group = new THREE.Group();

  constructor() {
    this.group.name = "__rakit_magnet_guides";
    this.group.renderOrder = 14;
  }

  setGuides(guides: readonly MagnetGuideLine[]): void {
    this.clear();
    if (guides.length === 0) return;

    for (const g of guides) {
      const from = new THREE.Vector3(...g.from);
      const to = new THREE.Vector3(...g.to);
      const delta = to.clone().sub(from);
      const len = delta.length();
      if (len < 0.5) continue;

      const color = g.kind === "center" ? "#22d3ee" : g.kind === "surface" ? "#34d399" : "#facc15";
      const dir = delta.clone().divideScalar(len);
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 0.95, len, 8),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthTest: false }),
      );
      shaft.position.copy(from).addScaledVector(dir, len * 0.5);
      shaft.quaternion.copy(quatFromYTo(dir));
      shaft.renderOrder = 14;
      this.group.add(shaft);

      const capMat = new THREE.MeshBasicMaterial({ color, depthTest: false });
      const capGeo = new THREE.SphereGeometry(2.3, 10, 8);
      const c1 = new THREE.Mesh(capGeo, capMat);
      c1.position.copy(from);
      c1.renderOrder = 15;
      const c2 = new THREE.Mesh(capGeo, capMat);
      c2.position.copy(to);
      c2.renderOrder = 15;
      this.group.add(c1, c2);
    }
  }

  clear(): void {
    while (this.group.children.length > 0) {
      const child = this.group.children[0]!;
      this.group.remove(child);
      disposeObject3D(child);
    }
  }

  dispose(): void {
    this.clear();
  }
}
