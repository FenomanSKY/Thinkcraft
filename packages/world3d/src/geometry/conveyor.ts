// [Diubah oleh Codex - 2026-11-29] Geometri lintasan sabuk tertutup, idler, dan lendutan
import type { ShapeObject, Vec3 } from "../scene-types.js";
import { ensureOutwardWinding, type RawTriangleMesh } from "./mesh-math.js";

export interface ConveyorLayout {
  length: number;
  width: number;
  height: number;
  radius: number;
  thickness: number;
  halfSpan: number;
  idlers: number;
  tensionN: number;
  speedMmS: number;
  direction: 1 | -1;
}

export function conveyorLayout(dimensions: Vec3, params?: ShapeObject["params"]): ConveyorLayout {
  const number = (key: string, fallback: number, min: number, max = Infinity) => {
    const value = params?.[key];
    return Math.max(min, Math.min(max, typeof value === "number" && Number.isFinite(value) ? value : fallback));
  };
  const length = Math.max(8, dimensions[0]);
  const radius = number("rollerDiameterMm", 36, 4, Math.max(4, length * 0.45)) / 2;
  const thickness = number("thicknessMm", 3, 0.5, radius / 2);
  return {
    length, width: Math.max(0.1, dimensions[1]), height: 2 * (radius + thickness), radius, thickness,
    halfSpan: length / 2 - radius - thickness,
    idlers: Math.round(number("idlers", 4, 0, 24)),
    tensionN: number("tensionN", 80, 1),
    speedMmS: number("speedMmS", 60, 0, 10000),
    direction: params?.direction === -1 ? -1 : 1,
  };
}

export function conveyorLoopLength(layout: ConveyorLayout, radius: number): number {
  return 4 * layout.halfSpan + 2 * Math.PI * radius;
}

/** Point and outward normal on the belt path at distance s, starting above the tail. */
export function conveyorPoint(layout: ConveyorLayout, radius: number, s: number, sagMm: number) {
  const { halfSpan, height, idlers } = layout;
  const span = halfSpan * 2;
  const arc = Math.PI * radius;
  const total = 2 * (span + arc);
  const distance = ((s % total) + total) % total;
  if (distance < span) {
    const u = (distance / span) * (idlers + 1);
    const dip = sagMm * Math.sin(Math.PI * u) ** 2;
    const slope = -(Math.PI * sagMm * (idlers + 1) / span) * Math.sin(2 * Math.PI * u);
    const norm = Math.hypot(slope, 1);
    return { x: distance - halfSpan, z: height / 2 + radius - dip, nx: -slope / norm, nz: 1 / norm };
  }
  if (distance >= span + arc && distance < 2 * span + arc) {
    return { x: halfSpan - (distance - span - arc), z: height / 2 - radius, nx: 0, nz: -1 };
  }
  const head = distance < span + arc;
  const angle = (distance - (head ? span : 2 * span + arc)) / radius;
  const sign = head ? 1 : -1;
  return {
    x: sign * (halfSpan + radius * Math.sin(angle)),
    z: height / 2 + sign * radius * Math.cos(angle),
    nx: sign * Math.sin(angle), nz: sign * Math.cos(angle),
  };
}

/** Samples both straight runs and half wraps, including each pulley extreme. */
export function conveyorSamples(layout: ConveyorLayout, radius: number): number[] {
  const span = layout.halfSpan * 2;
  const arc = Math.PI * radius;
  const upperSteps = (layout.idlers + 1) * 8;
  const fractions = (steps: number) => Array.from({ length: steps }, (_, i) => i / steps);
  return [
    ...fractions(upperSteps).map((u) => u * span),
    ...fractions(24).map((u) => span + u * arc),
    span + arc,
    ...fractions(24).map((u) => 2 * span + arc + u * arc),
  ];
}

export function beltAxialStiffness(layout: ConveyorLayout, stiffnessMPa: number, areaScale = 1): number {
  // MPa × mm² = N.
  return Math.max(1, stiffnessMPa * layout.width * layout.thickness * Math.abs(areaScale));
}

export function conveyorSag(layout: ConveyorLayout, loadN: number): number {
  const spacing = 2 * layout.halfSpan / (layout.idlers + 1);
  return Math.min(layout.radius * 0.18, spacing * 0.03,
    (0.002 * spacing + loadN / (layout.idlers + 1)) * spacing / (8 * layout.tensionN));
}

export function buildConveyorMesh(layout: ConveyorLayout): RawTriangleMesh {
  const radius = layout.radius + layout.thickness / 2;
  const samples = conveyorSamples(layout, radius);
  const positions: number[] = [];
  const indices: number[] = [];
  for (const distance of samples) {
    const { x, z, nx, nz } = conveyorPoint(layout, radius, distance, conveyorSag(layout, 0));
    for (const [y, side] of [[-0.5, 1], [0.5, 1], [0.5, -1], [-0.5, -1]]) {
      const offset = side! * layout.thickness / 2;
      positions.push((x + nx * offset) / layout.length, y!, (z + nz * offset) / layout.height);
    }
  }
  for (let i = 0; i < samples.length; i++) {
    for (let j = 0; j < 4; j++) {
      const a = i * 4 + j;
      const b = i * 4 + (j + 1) % 4;
      const c = ((i + 1) % samples.length) * 4 + j;
      const d = ((i + 1) % samples.length) * 4 + (j + 1) % 4;
      indices.push(a, b, c, b, d, c);
    }
  }
  return ensureOutwardWinding({ positions: new Float32Array(positions), indices: new Uint32Array(indices) });
}
