// [Diubah oleh Codex - 2026-11-29] Katalog material, volume, berat, dan pendekatan elastisitas
import { conveyorLayout, conveyorLoopLength } from "../geometry/conveyor.js";
import { computeSignedVolume, type RawTriangleMesh } from "../geometry/mesh-math.js";
import { buildNormalizedParametricMesh } from "../geometry/parametric.js";
import type { MaterialKind, SceneObject } from "../scene-types.js";

export interface PhysicalMaterial {
  label: string;
  densityKgM3: number;
  staticFriction: number;
  dynamicFriction: number;
  restitution: number;
  stiffnessMPa: number;
  rollingResistance: number;
  grip: string;
}

function preset(label: string, densityKgM3: number, staticFriction: number, dynamicFriction: number,
  restitution: number, stiffnessMPa: number, rollingResistance: number, grip: string): PhysicalMaterial {
  return { label, densityKgM3, staticFriction, dynamicFriction, restitution, stiffnessMPa, rollingResistance, grip };
}

/** Representative dry-contact presets for prototyping; coefficients are dimensionless. */
export const MATERIAL_CATALOG: Readonly<Record<MaterialKind, PhysicalMaterial>> = {
  rubber: preset("Belt rubber", 1150, 0.95, 0.75, 0.16, 12, 0.026, "High"),
  "natural-rubber": preset("Soft natural rubber", 930, 1.15, 0.9, 0.55, 2, 0.045, "Very high"),
  steel: preset("Steel", 7850, 0.55, 0.42, 0.32, 200000, 0.002, "Medium"),
  aluminium: preset("Aluminium", 2700, 0.54, 0.4, 0.26, 69000, 0.003, "Medium"),
  plastic: preset("ABS plastic", 1050, 0.42, 0.3, 0.22, 2100, 0.009, "Medium"),
  pla: preset("PLA plastic", 1240, 0.38, 0.28, 0.2, 3300, 0.008, "Medium"),
  wood: preset("Wood", 650, 0.56, 0.42, 0.24, 11000, 0.012, "Medium"),
  glass: preset("Glass", 2500, 0.14, 0.09, 0.47, 70000, 0.003, "Low"),
  foam: preset("Foam", 45, 0.76, 0.55, 0.12, 0.08, 0.09, "High"),
  cardboard: preset("Cardboard", 350, 0.52, 0.38, 0.08, 300, 0.025, "Medium"),
  tomato: preset("Tomato / soft fruit", 980, 0.65, 0.6, 0.07, 0.3, 0.006, "Medium"),
  custom: preset("Custom", 1000, 0.5, 0.45, 0.05, 1000, 0, "As set"),
};

export function resolveMaterial(obj: SceneObject): PhysicalMaterial {
  const p = obj.physics;
  const base = MATERIAL_CATALOG[obj.material ?? "aluminium"];
  if (p.massLocked === undefined) {
    return { ...base, staticFriction: p.friction, dynamicFriction: p.friction, restitution: 0.05,
      stiffnessMPa: Infinity, rollingResistance: 0 };
  }
  const staticFriction = p.staticFriction ?? base.staticFriction;
  return {
    ...base, staticFriction,
    dynamicFriction: Math.min(staticFriction, p.dynamicFriction ?? base.dynamicFriction),
    densityKgM3: p.densityKgM3 ?? base.densityKgM3,
    restitution: p.restitution ?? base.restitution,
    stiffnessMPa: p.stiffnessMPa ?? base.stiffnessMPa,
    rollingResistance: p.rollingResistance ?? base.rollingResistance,
  };
}

export function effectiveRestitution(material: PhysicalMaterial): number {
  // Rapier JS exposes rigid contacts only. A 0.05 MPa reference damps rebound on soft surfaces.
  return material.restitution / Math.sqrt(1 + 0.05 / material.stiffnessMPa);
}

export function objectVolumeM3(obj: SceneObject, mesh?: RawTriangleMesh | null): number {
  const [x, y, z] = obj.dimensions;
  const [sx, sy, sz] = obj.transform.scale ?? [1, 1, 1];
  const box = Math.abs(x * y * z);
  let volume = box;
  if (obj.kind === "shape") {
    switch (obj.shape) {
      case "box": break;
      case "sphere":
      case "half-sphere": volume *= Math.PI / 6; break;
      case "cylinder": volume *= Math.PI / 4; break;
      case "cone": volume *= Math.PI / 12; break;
      case "conveyor": {
        const layout = conveyorLayout(obj.dimensions, obj.params);
        volume = conveyorLoopLength(layout, layout.radius + layout.thickness / 2) * layout.width * layout.thickness;
        break;
      }
      default: {
        const m = mesh ?? buildNormalizedParametricMesh(obj.shape, obj.segments, obj.text, obj.params);
        volume *= Math.abs(computeSignedVolume(m.positions, m.indices)) || 1;
      }
    }
  } else {
    const positions = mesh?.positions ?? (obj.kind === "mesh" ? obj.mesh?.positions : undefined);
    const indices = mesh?.indices ?? (obj.kind === "mesh" ? obj.mesh?.indices : undefined);
    if (positions && indices) volume *= Math.abs(computeSignedVolume(positions, indices)) || 1;
  }
  return volume * Math.abs(sx * sy * sz) * 1e-9;
}

export function objectMassKg(obj: SceneObject, mesh?: RawTriangleMesh | null): number {
  if (obj.physics.massLocked !== false) return obj.physics.massKg;
  const density = obj.physics.densityKgM3 ?? MATERIAL_CATALOG[obj.material ?? "aluminium"].densityKgM3;
  return density * objectVolumeM3(obj, mesh);
}
