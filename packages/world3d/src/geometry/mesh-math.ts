// [Diubah oleh Gemini - 2026-11-29] Utilitas matematika mesh murni (Z-up, mm): bbox, volume, welding, transformasi
import type { MirrorSpec, TransformSpec, Vec3 } from "../scene-types.js";

export interface RawTriangleMesh {
  /** Array datar vertex terindeks [x0,y0,z0, ...] */
  positions: Float32Array;
  /** Indeks segitiga [i0,i1,i2, ...] (CCW menghadap luar) */
  indices: Uint32Array;
}

export interface BoundingBox3 {
  min: Vec3;
  max: Vec3;
  size: Vec3;
  center: Vec3;
}

export function computeBounds(positions: ArrayLike<number>): BoundingBox3 {
  if (positions.length < 3) {
    return {
      min: [0, 0, 0],
      max: [0, 0, 0],
      size: [0, 0, 0],
      center: [0, 0, 0],
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    size: [maxX - minX, maxY - minY, maxZ - minZ],
    center: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5],
  };
}

/**
 * Menghitung volume bertanda (mm³) dari mesh segitiga tertutup (positif jika normal menghadap luar).
 */
export function computeSignedVolume(
  positions: ArrayLike<number>,
  indices?: ArrayLike<number>
): number {
  let vol6 = 0;
  if (indices) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]! * 3;
      const b = indices[i + 1]! * 3;
      const c = indices[i + 2]! * 3;
      const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
      const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
      const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
      vol6 +=
        ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx);
    }
  } else {
    for (let i = 0; i < positions.length; i += 9) {
      const ax = positions[i]!, ay = positions[i + 1]!, az = positions[i + 2]!;
      const bx = positions[i + 3]!, by = positions[i + 4]!, bz = positions[i + 5]!;
      const cx = positions[i + 6]!, cy = positions[i + 7]!, cz = positions[i + 8]!;
      vol6 +=
        ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx);
    }
  }
  return vol6 / 6;
}

/**
 * Menyatukan vertex duplikat dalam toleransi kuantisasi agar mesh menjadi manifold terindeks bersih.
 */
export function weldVertices(
  rawPositions: ArrayLike<number>,
  rawIndices?: ArrayLike<number>,
  tolerance = 1e-5
): RawTriangleMesh {
  const invTol = 1 / tolerance;
  const map = new Map<string, number>();
  const uniquePositions: number[] = [];
  const outIndices: number[] = [];

  const getIndex = (x: number, y: number, z: number): number => {
    const qx = Math.round(x * invTol);
    const qy = Math.round(y * invTol);
    const qz = Math.round(z * invTol);
    const key = `${qx},${qy},${qz}`;
    const existing = map.get(key);
    if (existing !== undefined) return existing;
    const idx = uniquePositions.length / 3;
    uniquePositions.push(x, y, z);
    map.set(key, idx);
    return idx;
  };

  if (rawIndices) {
    for (let i = 0; i < rawIndices.length; i += 3) {
      const a0 = rawIndices[i]! * 3;
      const b0 = rawIndices[i + 1]! * 3;
      const c0 = rawIndices[i + 2]! * 3;
      const ia = getIndex(rawPositions[a0]!, rawPositions[a0 + 1]!, rawPositions[a0 + 2]!);
      const ib = getIndex(rawPositions[b0]!, rawPositions[b0 + 1]!, rawPositions[b0 + 2]!);
      const ic = getIndex(rawPositions[c0]!, rawPositions[c0 + 1]!, rawPositions[c0 + 2]!);
      if (ia !== ib && ib !== ic && ic !== ia) {
        outIndices.push(ia, ib, ic);
      }
    }
  } else {
    for (let i = 0; i < rawPositions.length; i += 9) {
      const ia = getIndex(rawPositions[i]!, rawPositions[i + 1]!, rawPositions[i + 2]!);
      const ib = getIndex(rawPositions[i + 3]!, rawPositions[i + 4]!, rawPositions[i + 5]!);
      const ic = getIndex(rawPositions[i + 6]!, rawPositions[i + 7]!, rawPositions[i + 8]!);
      if (ia !== ib && ib !== ic && ic !== ia) {
        outIndices.push(ia, ib, ic);
      }
    }
  }

  return {
    positions: new Float32Array(uniquePositions),
    indices: new Uint32Array(outIndices),
  };
}

/**
 * Memastikan orientasi segitiga menghadap keluar (volume positif) pada mesh tertutup.
 */
export function ensureOutwardWinding(mesh: RawTriangleMesh): RawTriangleMesh {
  const vol = computeSignedVolume(mesh.positions, mesh.indices);
  if (vol >= 0) return mesh;
  const flipped = new Uint32Array(mesh.indices.length);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    flipped[i] = mesh.indices[i]!;
    flipped[i + 1] = mesh.indices[i + 2]!;
    flipped[i + 2] = mesh.indices[i + 1]!;
  }
  return { positions: mesh.positions, indices: flipped };
}

export function isOddMirror(mirror?: MirrorSpec): boolean {
  if (!mirror) return false;
  const count = (mirror.x ? 1 : 0) + (mirror.y ? 1 : 0) + (mirror.z ? 1 : 0);
  return count % 2 === 1;
}

/**
 * Mentransformasi mesh ternormalisasi (X/Y [-0.5..0.5], Z [0..1]) menjadi koordinat dunia mm (Z-up)
 * dengan skala dimensions, mirror, rotasi Euler XYZ (derajat), dan translasi position.
 */
export function transformNormalizedMesh(
  mesh: RawTriangleMesh,
  dimensions: Vec3,
  transform: TransformSpec
): RawTriangleMesh {
  const sxScale = (transform.scale?.[0] ?? 1) * (transform.mirror?.x ? -1 : 1);
  const syScale = (transform.scale?.[1] ?? 1) * (transform.mirror?.y ? -1 : 1);
  const szScale = (transform.scale?.[2] ?? 1) * (transform.mirror?.z ? -1 : 1);

  const [dx, dy, dz] = dimensions;
  const [rx, ry, rz] = transform.rotationDeg.map((d) => (d * Math.PI) / 180) as Vec3;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  const [px, py, pz] = transform.position;

  const outPos = new Float32Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    let x = mesh.positions[i]! * dx * sxScale;
    let y = mesh.positions[i + 1]! * dy * syScale;
    // Jika dicerminkan di Z, tetap jaga rentang Z di [0..dz] agar alas tidak terbalik ke bawah
    const localZ = transform.mirror?.z ? 1 - mesh.positions[i + 2]! : mesh.positions[i + 2]!;
    let z = localZ * dz * Math.abs(szScale);

    // Rotasi X
    const y1 = y * cx - z * sx;
    const z1 = y * sx + z * cx;
    y = y1;
    z = z1;

    // Rotasi Y
    const x2 = x * cy + z * sy;
    const z2 = -x * sy + z * cy;
    x = x2;
    z = z2;

    // Rotasi Z
    const x3 = x * cz - y * sz;
    const y3 = x * sz + y * cz;
    x = x3;
    y = y3;

    outPos[i] = x + px;
    outPos[i + 1] = y + py;
    outPos[i + 2] = z + pz;
  }

  const flipWinding =
    ((sxScale < 0 ? 1 : 0) + (syScale < 0 ? 1 : 0) + (transform.mirror?.z ? 1 : 0)) % 2 === 1;

  if (!flipWinding) {
    return { positions: outPos, indices: new Uint32Array(mesh.indices) };
  }

  const outIdx = new Uint32Array(mesh.indices.length);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    outIdx[i] = mesh.indices[i]!;
    outIdx[i + 1] = mesh.indices[i + 2]!;
    outIdx[i + 2] = mesh.indices[i + 1]!;
  }
  return { positions: outPos, indices: outIdx };
}

/**
 * Menormalkan mesh ruang dunia (mm) ke kotak satuan X/Y [-0.5..0.5], Z [0..1]
 * serta mengembalikan posisi pusat alas dan dimensinya dalam mm.
 */
export function normalizeWorldMesh(mesh: RawTriangleMesh): {
  normalized: RawTriangleMesh;
  position: Vec3;
  dimensions: Vec3;
} {
  const b = computeBounds(mesh.positions);
  const sizeX = Math.max(1e-4, b.size[0]);
  const sizeY = Math.max(1e-4, b.size[1]);
  const sizeZ = Math.max(1e-4, b.size[2]);
  const baseX = (b.min[0] + b.max[0]) * 0.5;
  const baseY = (b.min[1] + b.max[1]) * 0.5;
  const baseZ = b.min[2];

  const normPos = new Float32Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    normPos[i] = (mesh.positions[i]! - baseX) / sizeX;
    normPos[i + 1] = (mesh.positions[i + 1]! - baseY) / sizeY;
    normPos[i + 2] = (mesh.positions[i + 2]! - baseZ) / sizeZ;
  }
  return {
    normalized: { positions: normPos, indices: new Uint32Array(mesh.indices) },
    position: [baseX, baseY, baseZ],
    dimensions: [sizeX, sizeY, sizeZ],
  };
}

/**
 * Mengubah RawTriangleMesh terindeks menjadi array posisi segitiga datar (9 angka per segitiga).
 */
export function expandToTrianglePositions(mesh: RawTriangleMesh): Float32Array {
  const out = new Float32Array(mesh.indices.length * 3);
  for (let i = 0; i < mesh.indices.length; i++) {
    const vi = mesh.indices[i]! * 3;
    const oi = i * 3;
    out[oi] = mesh.positions[vi]!;
    out[oi + 1] = mesh.positions[vi + 1]!;
    out[oi + 2] = mesh.positions[vi + 2]!;
  }
  return out;
}

/**
 * Menggabungkan beberapa RawTriangleMesh menjadi satu mesh tunggal (concat).
 */
export function mergeRawMeshes(meshes: RawTriangleMesh[]): RawTriangleMesh {
  let totalPos = 0;
  let totalIdx = 0;
  for (const m of meshes) {
    totalPos += m.positions.length;
    totalIdx += m.indices.length;
  }
  const positions = new Float32Array(totalPos);
  const indices = new Uint32Array(totalIdx);
  let posOffset = 0;
  let idxOffset = 0;
  let vertBase = 0;
  for (const m of meshes) {
    positions.set(m.positions, posOffset);
    for (let i = 0; i < m.indices.length; i++) {
      indices[idxOffset + i] = m.indices[i]! + vertBase;
    }
    posOffset += m.positions.length;
    idxOffset += m.indices.length;
    vertBase += m.positions.length / 3;
  }
  return { positions, indices };
}
