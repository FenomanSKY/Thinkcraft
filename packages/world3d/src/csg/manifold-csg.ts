// [Diubah oleh Codex - 2026-11-29] Dimensi conveyor masuk perhitungan mesh dan cache CSG
// [Diubah oleh Gemini - 2026-11-29] Engine CSG berbasis manifold-3d (Apache-2.0 WASM): union solid, kurangi hole, bentuk teknik CSG, dan cache per revisi
import Module, { type Manifold, type ManifoldToplevel } from "manifold-3d";
import type {
  GroupObject,
  MeshObject,
  ParametricShapeKind,
  SceneObject,
  ShapeObject,
  Vec3,
} from "../scene-types.js";
import {
  computeBounds,
  computeSignedVolume,
  ensureOutwardWinding,
  normalizeWorldMesh,
  transformNormalizedMesh,
  weldVertices,
  type BoundingBox3,
  type RawTriangleMesh,
} from "../geometry/mesh-math.js";
import { buildNormalizedParametricMesh } from "../geometry/parametric.js";

let manifoldPromise: Promise<ManifoldToplevel> | null = null;

/**
 * Menginisialisasi runtime WASM manifold-3d secara lazy singleton.
 * Bekerja baik di Node (Vitest) maupun browser/worker (Vite).
 */
export async function initManifold(wasmUrl?: string): Promise<ManifoldToplevel> {
  if (!manifoldPromise) {
    manifoldPromise = (async () => {
      const isNode =
        typeof process !== "undefined" &&
        typeof process.versions === "object" &&
        typeof process.versions.node === "string";
      const mod =
        !isNode && wasmUrl
          ? await Module({ locateFile: () => wasmUrl })
          : await Module();
      mod.setup();
      return mod;
    })();
  }
  return manifoldPromise;
}

export interface CsgEvalResult {
  mesh: RawTriangleMesh;
  volumeMm3: number;
  bounds: BoundingBox3;
  triangleCount: number;
}

const MAX_CACHE_ENTRIES = 128;
const csgCache = new Map<string, CsgEvalResult>();

export function clearCsgCache(): void {
  csgCache.clear();
}

export function getCsgCacheSize(): number {
  return csgCache.size;
}

function cacheSet(key: string, value: CsgEvalResult): void {
  if (csgCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = csgCache.keys().next().value;
    if (oldest !== undefined) csgCache.delete(oldest);
  }
  csgCache.set(key, value);
}

/** Mengonversi RawTriangleMesh (mm, Z-up) menjadi objek Manifold WASM. Pemanggil wajib memanggil .delete(). */
function rawMeshToManifold(wasm: ManifoldToplevel, raw: RawTriangleMesh): Manifold {
  const fixed = ensureOutwardWinding(weldVertices(raw.positions, raw.indices, 1e-5));
  const mesh = new wasm.Mesh({
    numProp: 3,
    vertProperties: new Float32Array(fixed.positions),
    triVerts: new Uint32Array(fixed.indices),
  });
  mesh.merge();
  const m = new wasm.Manifold(mesh);
  if (m.status() !== "NoError" || m.isEmpty()) {
    const status = m.status();
    m.delete();
    throw new Error(`Mesh tidak valid untuk operasi CSG manifold-3d (status: ${status}).`);
  }
  return m;
}

/** Mengekstrak RawTriangleMesh + metrik dari objek Manifold WASM. */
function manifoldToResult(m: Manifold): CsgEvalResult {
  const glMesh = m.getMesh();
  const numVert = glMesh.numVert;
  const numProp = glMesh.numProp;
  const positions = new Float32Array(numVert * 3);
  if (numProp === 3) {
    positions.set(glMesh.vertProperties.subarray(0, numVert * 3));
  } else {
    for (let i = 0; i < numVert; i++) {
      const base = i * numProp;
      positions[i * 3] = glMesh.vertProperties[base]!;
      positions[i * 3 + 1] = glMesh.vertProperties[base + 1]!;
      positions[i * 3 + 2] = glMesh.vertProperties[base + 2]!;
    }
  }
  const indices = new Uint32Array(glMesh.triVerts);
  const volumeMm3 = m.volume();
  const bounds = computeBounds(positions);
  return {
    mesh: { positions, indices },
    volumeMm3,
    bounds,
    triangleCount: Math.floor(indices.length / 3),
  };
}

function disposeAll(items: Manifold[]): void {
  for (const m of items) {
    try {
      m.delete();
    } catch {
      // Abaikan jika sudah dihapus
    }
  }
}

/**
 * Membangun 4 bentuk teknik (roller, perforated-plate, l-bracket, gear) secara parametrik
 * dari primitif dasar + operasi boolean CSG manifold-3d dalam ruang ternormalisasi X/Y [-0.5..0.5], Z [0..1].
 */
export async function buildEngineeringShapeCsg(
  kind: Extract<ParametricShapeKind, "roller" | "perforated-plate" | "l-bracket" | "gear">,
  segments = 24,
  params?: Record<string, number | string | boolean>,
  wasmUrl?: string
): Promise<RawTriangleMesh> {
  const seg = Math.max(12, Math.min(64, Math.round(segments / 4) * 4));
  const cacheKey = `eng:${kind}:${seg}:${JSON.stringify(params ?? {})}`;
  const cached = csgCache.get(cacheKey);
  if (cached) return cached.mesh;

  const wasm = await initManifold(wasmUrl);
  const { Manifold: M } = wasm;
  const toDelete: Manifold[] = [];

  try {
    let result: Manifold;

    if (kind === "roller") {
      const shaftRatio = typeof params?.shaftRatio === "number" ? params.shaftRatio : 0.24;
      const boreRatio = typeof params?.boreRatio === "number" ? params.boreRatio : 0.1;
      const drum = M.cylinder(0.76, 0.5, 0.5, seg, false).translate([0, 0, 0.12]);
      const shaft = M.cylinder(1.0, shaftRatio, shaftRatio, seg, false);
      toDelete.push(drum, shaft);
      const united = drum.add(shaft);
      toDelete.push(united);
      if (boreRatio > 0.01 && boreRatio < shaftRatio - 0.02) {
        const bore = M.cylinder(1.2, boreRatio, boreRatio, seg, false).translate([0, 0, -0.1]);
        toDelete.push(bore);
        result = united.subtract(bore);
      } else {
        result = united;
      }
      if (result !== united) toDelete.push(result);
    } else if (kind === "perforated-plate") {
      const cols = typeof params?.cols === "number" ? Math.max(1, Math.min(6, Math.round(params.cols))) : 2;
      const rows = typeof params?.rows === "number" ? Math.max(1, Math.min(6, Math.round(params.rows))) : 2;
      const plate = M.cube([1, 1, 1], true).translate([0, 0, 0.5]);
      toDelete.push(plate);

      const holes: Manifold[] = [];
      const holeR = Math.min(0.14, 0.22 / Math.max(cols, rows));
      for (let cx = 0; cx < cols; cx++) {
        for (let cy = 0; cy < rows; cy++) {
          const x = -0.5 + (cx + 0.5) / cols;
          const y = -0.5 + (cy + 0.5) / rows;
          const h = M.cylinder(1.4, holeR, holeR, Math.max(12, seg / 2), false).translate([x, y, -0.2]);
          holes.push(h);
          toDelete.push(h);
        }
      }
      const holeUnion = M.union(holes);
      toDelete.push(holeUnion);
      result = plate.subtract(holeUnion);
      toDelete.push(result);
    } else if (kind === "l-bracket") {
      const baseRatio = typeof params?.baseRatio === "number" ? Math.max(0.08, Math.min(0.45, params.baseRatio)) : 0.2;
      const wallRatio = typeof params?.wallRatio === "number" ? Math.max(0.08, Math.min(0.45, params.wallRatio)) : 0.2;
      const base = M.cube([1, 1, baseRatio], true).translate([0, 0, baseRatio * 0.5]);
      const wall = M.cube([1, wallRatio, 1], true).translate([0, 0.5 - wallRatio * 0.5, 0.5]);
      toDelete.push(base, wall);
      result = base.add(wall);
      toDelete.push(result);
    } else {
      // gear: hub silinder + gigi kotak diputar mengelilingi Z - lubang poros tengah
      const teeth = typeof params?.teeth === "number" ? Math.max(6, Math.min(28, Math.round(params.teeth))) : 12;
      const boreR = typeof params?.boreRatio === "number" ? Math.max(0.05, Math.min(0.3, params.boreRatio)) : 0.14;
      const rootR = 0.39;
      const toothWidth = (Math.PI * rootR) / teeth * 0.86;
      const toothRadialLen = 0.24;

      const parts: Manifold[] = [];
      const hub = M.cylinder(1, rootR, rootR, Math.max(24, teeth * 2), false);
      parts.push(hub);
      toDelete.push(hub);

      for (let i = 0; i < teeth; i++) {
        const angleDeg = (360 * i) / teeth;
        const tooth = M.cube([toothRadialLen, toothWidth, 1], true)
          .translate([0.5 - toothRadialLen * 0.5, 0, 0.5])
          .rotate([0, 0, angleDeg]);
        parts.push(tooth);
        toDelete.push(tooth);
      }
      const body = M.union(parts);
      const bore = M.cylinder(1.4, boreR, boreR, seg, false).translate([0, 0, -0.2]);
      toDelete.push(body, bore);
      result = body.subtract(bore);
      toDelete.push(result);
    }

    const evalRes = manifoldToResult(result);
    const norm = normalizeWorldMesh(evalRes.mesh).normalized;
    const finalRes: CsgEvalResult = {
      mesh: norm,
      volumeMm3: computeSignedVolume(norm.positions, norm.indices),
      bounds: computeBounds(norm.positions),
      triangleCount: Math.floor(norm.indices.length / 3),
    };
    cacheSet(cacheKey, finalRes);
    return norm;
  } finally {
    disposeAll(toDelete);
  }
}

/**
 * Membangun objek Manifold WASM untuk satu SceneObject dalam koordinat dunia mm (Z-up).
 * Mendukung rekursi untuk GroupObject bersarang!
 */
async function buildObjectManifoldWorld(
  wasm: ManifoldToplevel,
  obj: SceneObject,
  wasmUrl?: string
): Promise<Manifold> {
  if (obj.kind === "shape") {
    let norm: RawTriangleMesh;
    if (
      obj.shape === "roller" ||
      obj.shape === "perforated-plate" ||
      obj.shape === "l-bracket" ||
      obj.shape === "gear"
    ) {
      norm = await buildEngineeringShapeCsg(obj.shape, obj.segments ?? 24, obj.params, wasmUrl);
    } else {
      norm = buildNormalizedParametricMesh(obj.shape, obj.segments ?? 24, obj.text ?? "RAKIT", obj.params, obj.dimensions);
    }
    const worldMesh = transformNormalizedMesh(norm, obj.dimensions, obj.transform);
    return rawMeshToManifold(wasm, worldMesh);
  }

  if (obj.kind === "mesh") {
    if (!obj.mesh || obj.mesh.positions.length < 9) {
      throw new Error(`Objek mesh "${obj.name}" belum memiliki data geometri.`);
    }
    const raw: RawTriangleMesh = {
      positions: new Float32Array(obj.mesh.positions),
      indices: obj.mesh.indices
        ? new Uint32Array(obj.mesh.indices)
        : Uint32Array.from({ length: obj.mesh.positions.length / 3 }, (_, i) => i),
    };
    const worldMesh = transformNormalizedMesh(raw, obj.dimensions, obj.transform);
    return rawMeshToManifold(wasm, worldMesh);
  }

  // GroupObject rekursif: evaluasi operand menjadi mesh ternormalisasi lalu terapkan transformasi group
  const groupNorm = await evaluateGroupNormalizedCsg(obj, wasmUrl);
  const worldMesh = transformNormalizedMesh(groupNorm.mesh, obj.dimensions, obj.transform);
  return rawMeshToManifold(wasm, worldMesh);
}

/**
 * Mengevaluasi operasi boolean CSG: gabungkan semua operand Solid, lalu kurangi setiap operand Hole.
 * Hasil dikembalikan dalam koordinat dunia mm (Z-up).
 */
export async function evaluateBooleanOperands(
  operands: SceneObject[],
  cacheKey?: string,
  wasmUrl?: string
): Promise<CsgEvalResult> {
  if (cacheKey) {
    const hit = csgCache.get(cacheKey);
    if (hit) return hit;
  }

  const solids = operands.filter((o) => o.role !== "hole");
  const holes = operands.filter((o) => o.role === "hole");
  if (solids.length === 0) {
    throw new Error("Operasi Group memerlukan minimal satu objek Solid.");
  }

  const wasm = await initManifold(wasmUrl);
  const toDelete: Manifold[] = [];

  try {
    const solidManifolds: Manifold[] = [];
    for (const s of solids) {
      const m = await buildObjectManifoldWorld(wasm, s, wasmUrl);
      solidManifolds.push(m);
      toDelete.push(m);
    }

    let combined: Manifold;
    if (solidManifolds.length === 1) {
      combined = solidManifolds[0]!;
    } else {
      combined = wasm.Manifold.union(solidManifolds);
      toDelete.push(combined);
    }

    if (holes.length > 0) {
      const holeManifolds: Manifold[] = [];
      for (const h of holes) {
        const m = await buildObjectManifoldWorld(wasm, h, wasmUrl);
        holeManifolds.push(m);
        toDelete.push(m);
      }
      const holeUnion =
        holeManifolds.length === 1 ? holeManifolds[0]! : wasm.Manifold.union(holeManifolds);
      if (holeManifolds.length > 1) toDelete.push(holeUnion);

      const cut = combined.subtract(holeUnion);
      toDelete.push(cut);
      combined = cut;
    }

    if (combined.isEmpty() || combined.numTri() === 0) {
      throw new Error("Lubang (Hole) menghapus seluruh volume Solid.");
    }

    const res = manifoldToResult(combined);
    if (cacheKey) cacheSet(cacheKey, res);
    return res;
  } finally {
    disposeAll(toDelete);
  }
}

/**
 * Mengevaluasi GroupObject menjadi mesh ternormalisasi (X/Y [-0.5..0.5], Z [0..1]) dengan cache per revisi.
 */
export async function evaluateGroupNormalizedCsg(
  group: GroupObject,
  wasmUrl?: string
): Promise<{ mesh: RawTriangleMesh; position: Vec3; dimensions: Vec3; volumeMm3: number }> {
  const key = `grp:${group.id}:r${group.revision ?? 1}:${JSON.stringify(
    group.operands.map((o) => [o.id, o.role, o.transform, o.dimensions, o.kind === "shape" ? [o.shape, o.segments, o.text, o.params] : o.kind === "group" ? o.revision : o.asset])
  )}`;

  const res = await evaluateBooleanOperands(group.operands, key, wasmUrl);
  const norm = normalizeWorldMesh(res.mesh);
  return {
    mesh: norm.normalized,
    position: norm.position,
    dimensions: norm.dimensions,
    volumeMm3: res.volumeMm3,
  };
}

/**
 * Menghitung mesh dunia akhir (mm, Z-up) untuk satu SceneObject (mendukung Shape, Group CSG, dan Mesh impor).
 */
export async function resolveObjectWorldMesh(
  obj: SceneObject,
  wasmUrl?: string
): Promise<RawTriangleMesh> {
  if (obj.kind === "shape") {
    let norm: RawTriangleMesh;
    if (
      obj.shape === "roller" ||
      obj.shape === "perforated-plate" ||
      obj.shape === "l-bracket" ||
      obj.shape === "gear"
    ) {
      norm = await buildEngineeringShapeCsg(obj.shape, obj.segments ?? 24, obj.params, wasmUrl);
    } else {
      norm = buildNormalizedParametricMesh(obj.shape, obj.segments ?? 24, obj.text ?? "RAKIT", obj.params, obj.dimensions);
    }
    return transformNormalizedMesh(norm, obj.dimensions, obj.transform);
  }

  if (obj.kind === "mesh") {
    if (!obj.mesh || obj.mesh.positions.length < 9) {
      throw new Error(`Objek mesh "${obj.name}" tidak memiliki data vertex.`);
    }
    const raw: RawTriangleMesh = {
      positions: new Float32Array(obj.mesh.positions),
      indices: obj.mesh.indices
        ? new Uint32Array(obj.mesh.indices)
        : Uint32Array.from({ length: obj.mesh.positions.length / 3 }, (_, i) => i),
    };
    return transformNormalizedMesh(raw, obj.dimensions, obj.transform);
  }

  const grpNorm = await evaluateGroupNormalizedCsg(obj, wasmUrl);
  return transformNormalizedMesh(grpNorm.mesh, obj.dimensions, obj.transform);
}

/**
 * Mengonversi MeshObject/ShapeObject menjadi cacheable key agar viewport tidak mengulang CSG yang sama.
 */
export function computeObjectGeometryKey(obj: SceneObject): string {
  if (obj.kind === "shape") {
    return `shape:${obj.shape}:${obj.shape === "conveyor" ? obj.dimensions.join(",") : ""}:s${obj.segments ?? 24}:t${obj.text ?? ""}:p${JSON.stringify(obj.params ?? {})}`;
  }
  if (obj.kind === "mesh") {
    return `mesh:${obj.id}:${obj.asset ?? ""}:${obj.mesh?.positions.length ?? 0}`;
  }
  return `group:${obj.id}:r${obj.revision ?? 1}:n${obj.operands.length}`;
}

export type { ShapeObject, GroupObject, MeshObject };
