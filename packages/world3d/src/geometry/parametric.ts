// [Diubah oleh Codex - 2026-11-29] Mesh parametrik sabuk untuk viewport, CSG, dan ekspor
import { buildConveyorMesh, conveyorLayout } from "./conveyor.js";
// [Diubah oleh Gemini - 2026-11-29] Generator geometri parametrik manifold Z-up (15 bentuk dasar + half-sphere + teknik)
import type { ParametricShapeKind, ShapeObject, Vec3 } from "../scene-types.js";
import {
  ensureOutwardWinding,
  mergeRawMeshes,
  normalizeWorldMesh,
  transformNormalizedMesh,
  weldVertices,
  type RawTriangleMesh,
} from "./mesh-math.js";

const TAU = Math.PI * 2;

/** Font piksel 5x7 bawaan agar bentuk 3D text bekerja deterministik di browser maupun Node headless. */
const FONT_5X7: Record<string, readonly string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

/** Membuat kotak manifold di [x0..x1] × [y0..y1] × [z0..z1]. */
export function buildBoxRaw(
  x0 = -0.5,
  y0 = -0.5,
  z0 = 0,
  x1 = 0.5,
  y1 = 0.5,
  z1 = 1
): RawTriangleMesh {
  const positions = new Float32Array([
    x0, y0, z0, // 0
    x1, y0, z0, // 1
    x1, y1, z0, // 2
    x0, y1, z0, // 3
    x0, y0, z1, // 4
    x1, y0, z1, // 5
    x1, y1, z1, // 6
    x0, y1, z1, // 7
  ]);
  const indices = new Uint32Array([
    // Bawah (-Z)
    0, 2, 1, 0, 3, 2,
    // Atas (+Z)
    4, 5, 6, 4, 6, 7,
    // Depan (-Y)
    0, 1, 5, 0, 5, 4,
    // Kanan (+X)
    1, 2, 6, 1, 6, 5,
    // Belakang (+Y)
    2, 3, 7, 2, 7, 6,
    // Kiri (-X)
    3, 0, 4, 3, 4, 7,
  ]);
  return { positions, indices };
}

/** Membuat profil putar (lathe) tertutup di sekitar sumbu Z dengan tutup bawah & atas manifold. */
function buildLatheZ(
  profile: readonly [number, number][], // [radius, z]
  segments: number
): RawTriangleMesh {
  const n = Math.max(3, Math.round(segments));
  const verts: number[] = [];
  const idx: number[] = [];
  const ringStarts: number[] = [];

  for (const [r, z] of profile) {
    if (r <= 1e-7) {
      ringStarts.push(-(verts.length / 3) - 1); // tanda kutub tunggal
      verts.push(0, 0, z);
    } else {
      ringStarts.push(verts.length / 3);
      for (let i = 0; i < n; i++) {
        const a = (TAU * i) / n;
        verts.push(r * Math.cos(a), r * Math.sin(a), z);
      }
    }
  }

  for (let j = 0; j < profile.length - 1; j++) {
    const aStart = ringStarts[j]!;
    const bStart = ringStarts[j + 1]!;
    if (aStart < 0 && bStart < 0) continue;
    if (aStart < 0) {
      const pole = -aStart - 1;
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n;
        idx.push(pole, bStart + k, bStart + i);
      }
    } else if (bStart < 0) {
      const pole = -bStart - 1;
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n;
        idx.push(aStart + i, aStart + k, pole);
      }
    } else {
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n;
        idx.push(aStart + i, aStart + k, bStart + k);
        idx.push(aStart + i, bStart + k, bStart + i);
      }
    }
  }

  // Tutup bawah jika profil awal r > 0
  if (profile[0]![0] > 1e-7) {
    const botCenter = verts.length / 3;
    verts.push(0, 0, profile[0]![1]);
    const r0 = ringStarts[0]!;
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      idx.push(botCenter, r0 + k, r0 + i);
    }
  }

  // Tutup atas jika profil akhir r > 0
  const last = profile.length - 1;
  if (profile[last]![0] > 1e-7) {
    const topCenter = verts.length / 3;
    verts.push(0, 0, profile[last]![1]);
    const rl = ringStarts[last]!;
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      idx.push(topCenter, rl + i, rl + k);
    }
  }

  return ensureOutwardWinding({
    positions: new Float32Array(verts),
    indices: new Uint32Array(idx),
  });
}

/** Mengekstrusi kontur luar + kontur lubang dalam (jumlah titik sama, searah CCW) sepanjang Z [z0..z1]. */
function buildAnnularExtrusion(
  outer: readonly [number, number][],
  inner: readonly [number, number][],
  z0 = 0,
  z1 = 1
): RawTriangleMesh {
  const n = outer.length;
  const verts: number[] = [];
  const idx: number[] = [];

  // 0..n-1: outer bottom, n..2n-1: outer top, 2n..3n-1: inner bottom, 3n..4n-1: inner top
  for (const [x, y] of outer) verts.push(x, y, z0);
  for (const [x, y] of outer) verts.push(x, y, z1);
  for (const [x, y] of inner) verts.push(x, y, z0);
  for (const [x, y] of inner) verts.push(x, y, z1);

  const oBot = 0;
  const oTop = n;
  const iBot = 2 * n;
  const iTop = 3 * n;

  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    // Dinding luar
    idx.push(oBot + i, oBot + k, oTop + k, oBot + i, oTop + k, oTop + i);
    // Dinding dalam (menghadap ke pusat)
    idx.push(iBot + k, iBot + i, iTop + i, iBot + k, iTop + i, iTop + k);
    // Tutup atas (+Z)
    idx.push(oTop + i, oTop + k, iTop + k, oTop + i, iTop + k, iTop + i);
    // Tutup bawah (-Z)
    idx.push(oBot + k, oBot + i, iBot + i, oBot + k, iBot + i, iBot + k);
  }

  return ensureOutwardWinding({
    positions: new Float32Array(verts),
    indices: new Uint32Array(idx),
  });
}

/** Mengekstrusi poligon 2D sederhana (CCW di bidang YZ) sepanjang X [-0.5..0.5]. */
function buildLBracketExtruded(baseRatio = 0.22, wallRatio = 0.22): RawTriangleMesh {
  // Profil L di bidang YZ: (y, z)
  // Dasar: y in [-0.5, 0.5], z in [0, baseRatio]
  // Dinding tegak: y in [0.5 - wallRatio, 0.5], z in [0, 1]
  const yWall = 0.5 - wallRatio;
  const poly: [number, number][] = [
    [-0.5, 0],
    [0.5, 0],
    [0.5, 1],
    [yWall, 1],
    [yWall, baseRatio],
    [-0.5, baseRatio],
  ];
  const m = poly.length;
  const verts: number[] = [];
  const idx: number[] = [];

  // Sisi X = -0.5 (indeks 0..m-1) dan X = +0.5 (indeks m..2m-1)
  for (const [y, z] of poly) verts.push(-0.5, y, z);
  for (const [y, z] of poly) verts.push(0.5, y, z);

  // Triangulasi tetap untuk profil L 6-titik (sudut cekung pada indeks 4)
  const capTris: [number, number, number][] = [
    [0, 1, 4],
    [0, 4, 5],
    [1, 2, 3],
    [1, 3, 4],
  ];
  // Tutup kanan (+X, normal +X)
  for (const [a, b, c] of capTris) {
    idx.push(m + a, m + b, m + c);
  }
  // Tutup kiri (-X, normal -X)
  for (const [a, b, c] of capTris) {
    idx.push(a, c, b);
  }
  // Dinding samping mengelilingi profil
  for (let i = 0; i < m; i++) {
    const k = (i + 1) % m;
    idx.push(i, k, m + k, i, m + k, m + i);
  }

  return ensureOutwardWinding({
    positions: new Float32Array(verts),
    indices: new Uint32Array(idx),
  });
}

function buildWedgeRaw(): RawTriangleMesh {
  // Prisma segitiga siku-siku: alas [-0.5..0.5] x [-0.5..0.5] di z=0, punggung naik di x=-0.5 z=1
  const positions = new Float32Array([
    -0.5, -0.5, 0, // 0
    0.5, -0.5, 0,  // 1
    -0.5, -0.5, 1, // 2
    -0.5, 0.5, 0,  // 3
    0.5, 0.5, 0,   // 4
    -0.5, 0.5, 1,  // 5
  ]);
  const indices = new Uint32Array([
    // Depan (-Y)
    0, 1, 2,
    // Belakang (+Y)
    3, 5, 4,
    // Bawah (-Z)
    0, 3, 4, 0, 4, 1,
    // Kiri (-X)
    0, 2, 5, 0, 5, 3,
    // Bidang miring (+X/+Z)
    1, 4, 5, 1, 5, 2,
  ]);
  return ensureOutwardWinding({ positions, indices });
}

function buildPyramidRaw(): RawTriangleMesh {
  const positions = new Float32Array([
    -0.5, -0.5, 0, // 0
    0.5, -0.5, 0,  // 1
    0.5, 0.5, 0,   // 2
    -0.5, 0.5, 0,  // 3
    0, 0, 1,       // 4 puncak
  ]);
  const indices = new Uint32Array([
    // Alas (-Z)
    0, 2, 1, 0, 3, 2,
    // 4 sisi miring
    0, 1, 4,
    1, 2, 4,
    2, 3, 4,
    3, 0, 4,
  ]);
  return ensureOutwardWinding({ positions, indices });
}

function buildSphereRaw(segments: number): RawTriangleMesh {
  const lon = Math.max(8, Math.round(segments));
  const lat = Math.max(6, Math.round(lon / 2));
  const profile: [number, number][] = [];
  for (let i = 0; i <= lat; i++) {
    const theta = (Math.PI * i) / lat;
    const r = i === 0 || i === lat ? 0 : 0.5 * Math.sin(theta);
    const z = 0.5 - 0.5 * Math.cos(theta);
    profile.push([r, z]);
  }
  return buildLatheZ(profile, lon);
}

function buildHalfSphereRaw(segments: number): RawTriangleMesh {
  const lon = Math.max(8, Math.round(segments));
  const lat = Math.max(4, Math.round(lon / 4));
  const profile: [number, number][] = [];
  for (let i = 0; i <= lat; i++) {
    const phi = (Math.PI * 0.5 * i) / lat;
    const r = i === lat ? 0 : 0.5 * Math.cos(phi);
    const z = Math.sin(phi);
    profile.push([r, z]);
  }
  return buildLatheZ(profile, lon);
}

function buildTorusRaw(segments: number, tubeRatio = 0.16): RawTriangleMesh {
  const majorSeg = Math.max(12, Math.round(segments / 4) * 4);
  const minorSeg = Math.max(8, Math.round((majorSeg * 0.6) / 4) * 4);
  const R = 0.5 - tubeRatio;
  const rXY = tubeRatio;
  const rZ = 0.5;
  const verts: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i < majorSeg; i++) {
    const u = (TAU * i) / majorSeg;
    const cu = Math.cos(u);
    const su = Math.sin(u);
    for (let j = 0; j < minorSeg; j++) {
      const v = (TAU * j) / minorSeg;
      const cv = Math.cos(v);
      const sv = Math.sin(v);
      const radial = R + rXY * cv;
      verts.push(radial * cu, radial * su, 0.5 + rZ * sv);
    }
  }

  for (let i = 0; i < majorSeg; i++) {
    const ni = (i + 1) % majorSeg;
    for (let j = 0; j < minorSeg; j++) {
      const nj = (j + 1) % minorSeg;
      const a = i * minorSeg + j;
      const b = ni * minorSeg + j;
      const c = ni * minorSeg + nj;
      const d = i * minorSeg + nj;
      idx.push(a, b, c, a, c, d);
    }
  }

  return ensureOutwardWinding({
    positions: new Float32Array(verts),
    indices: new Uint32Array(idx),
  });
}

function buildTubeRaw(segments: number, innerRatio = 0.32): RawTriangleMesh {
  const n = Math.max(8, Math.round(segments));
  const rIn = Math.max(0.05, Math.min(0.45, innerRatio));
  const outer: [number, number][] = [];
  const inner: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n;
    outer.push([0.5 * Math.cos(a), 0.5 * Math.sin(a)]);
    inner.push([rIn * Math.cos(a), rIn * Math.sin(a)]);
  }
  return buildAnnularExtrusion(outer, inner, 0, 1);
}

function buildPrismRaw(sides = 6): RawTriangleMesh {
  const n = Math.max(3, Math.min(16, Math.round(sides)));
  const raw = buildLatheZ(
    [
      [0.5, 0],
      [0.5, 1],
    ],
    n
  );
  return normalizeWorldMesh(raw).normalized;
}

function buildRollerRaw(segments: number): RawTriangleMesh {
  const n = Math.max(12, Math.round(segments));
  return buildLatheZ(
    [
      [0.24, 0],
      [0.24, 0.12],
      [0.5, 0.12],
      [0.5, 0.88],
      [0.24, 0.88],
      [0.24, 1],
    ],
    n
  );
}

function buildPerforatedPlateFallback(segments: number): RawTriangleMesh {
  const n = Math.max(12, Math.round(segments));
  const outerSquare: [number, number][] = [];
  const innerHole: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const k = 0.5 / Math.max(Math.abs(ca), Math.abs(sa));
    outerSquare.push([ca * k, sa * k]);
    innerHole.push([0.19 * ca, 0.19 * sa]);
  }
  const cell = buildAnnularExtrusion(outerSquare, innerHole, 0, 1);
  const cells: RawTriangleMesh[] = [];
  for (const ox of [-0.25, 0.25]) {
    for (const oy of [-0.25, 0.25]) {
      const pos = new Float32Array(cell.positions.length);
      for (let i = 0; i < cell.positions.length; i += 3) {
        pos[i] = cell.positions[i]! * 0.5 + ox;
        pos[i + 1] = cell.positions[i + 1]! * 0.5 + oy;
        pos[i + 2] = cell.positions[i + 2]!;
      }
      cells.push({ positions: pos, indices: new Uint32Array(cell.indices) });
    }
  }
  return weldVertices(mergeRawMeshes(cells).positions, mergeRawMeshes(cells).indices, 1e-5);
}

function buildGearFallback(teeth = 12, boreRadius = 0.14): RawTriangleMesh {
  const t = Math.max(6, Math.min(32, Math.round(teeth)));
  const count = t * 4;
  const rOuter = 0.5;
  const rRoot = 0.39;
  const outer: [number, number][] = [];
  const inner: [number, number][] = [];

  for (let i = 0; i < count; i++) {
    const a = (TAU * i) / count;
    const phase = i % 4;
    const r = phase === 1 || phase === 2 ? rOuter : rRoot;
    outer.push([r * Math.cos(a), r * Math.sin(a)]);
    inner.push([boreRadius * Math.cos(a), boreRadius * Math.sin(a)]);
  }
  const mesh = buildAnnularExtrusion(outer, inner, 0, 1);
  return normalizeWorldMesh(mesh).normalized;
}

function buildTextRaw(word = "RAKIT"): RawTriangleMesh {
  const clean = (word.trim() || "R").toUpperCase().slice(0, 12);
  const charW = 5;
  const gap = 1;
  const rows = 7;
  const totalCols = clean.length * charW + (clean.length - 1) * gap;
  const boxes: RawTriangleMesh[] = [];

  for (let c = 0; c < clean.length; c++) {
    const glyph = FONT_5X7[clean[c]!] ?? FONT_5X7["R"]!;
    const colBase = c * (charW + gap);
    for (let r = 0; r < rows; r++) {
      const rowBits = glyph[r]!;
      let runStart = -1;
      for (let col = 0; col <= charW; col++) {
        const on = col < charW && rowBits[col] === "1";
        if (on && runStart < 0) runStart = col;
        if (!on && runStart >= 0) {
          // Sedikit celah mikro antar-baris agar setiap balok terpisah secara manifold jika tanpa union CSG
          const eps = 0.002;
          const x0 = (colBase + runStart) / totalCols - 0.5;
          const x1 = (colBase + col) / totalCols - 0.5;
          const y1 = 0.5 - r / rows - eps;
          const y0 = 0.5 - (r + 1) / rows + eps;
          boxes.push(buildBoxRaw(x0, y0, 0, x1, y1, 1));
          runStart = -1;
        }
      }
    }
  }

  if (boxes.length === 0) {
    return buildBoxRaw();
  }
  return normalizeWorldMesh(mergeRawMeshes(boxes)).normalized;
}

/**
 * Menghasilkan mesh parametrik ternormalisasi (X/Y [-0.5..0.5], Z [0..1]) secara sinkron.
 * Semua bentuk dijamin tertutup dan memiliki winding CCW menghadap keluar.
 */
export function buildNormalizedParametricMesh(
  kind: ParametricShapeKind,
  segments = 24,
  text = "RAKIT",
  params?: Record<string, number | string | boolean>,
  dimensions: [number, number, number] = [320, 90, 42]
): RawTriangleMesh {
  const seg = Math.max(6, Math.min(64, Math.round(segments)));
  // Pastikan segmen genap kelipatan 4 untuk bentuk bundar agar bbox XY tepat [-0.5..0.5]
  const circSeg = Math.max(8, Math.round(seg / 4) * 4);

  switch (kind) {
    case "box":
      return buildBoxRaw();
    case "conveyor":
      return buildConveyorMesh(conveyorLayout(dimensions, params));
    case "cylinder":
      return buildLatheZ(
        [
          [0.5, 0],
          [0.5, 1],
        ],
        circSeg
      );
    case "sphere":
      return buildSphereRaw(circSeg);
    case "half-sphere":
      return buildHalfSphereRaw(circSeg);
    case "cone":
      return buildLatheZ(
        [
          [0.5, 0],
          [0, 1],
        ],
        circSeg
      );
    case "pyramid":
      return buildPyramidRaw();
    case "torus": {
      const tubeRatio = typeof params?.tubeRatio === "number" ? params.tubeRatio : 0.16;
      return buildTorusRaw(circSeg, tubeRatio);
    }
    case "tube": {
      const innerRatio = typeof params?.innerRatio === "number" ? params.innerRatio : 0.32;
      return buildTubeRaw(circSeg, innerRatio);
    }
    case "prism": {
      const sides = typeof params?.sides === "number" ? params.sides : 6;
      return buildPrismRaw(sides);
    }
    case "wedge":
      return buildWedgeRaw();
    case "text":
      return buildTextRaw(text);
    case "roller":
      return buildRollerRaw(circSeg);
    case "perforated-plate":
      return buildPerforatedPlateFallback(circSeg);
    case "l-bracket": {
      const baseRatio = typeof params?.baseRatio === "number" ? params.baseRatio : 0.22;
      const wallRatio = typeof params?.wallRatio === "number" ? params.wallRatio : 0.22;
      return buildLBracketExtruded(baseRatio, wallRatio);
    }
    case "gear": {
      const teeth = typeof params?.teeth === "number" ? params.teeth : 12;
      const bore = typeof params?.boreRatio === "number" ? params.boreRatio : 0.14;
      return buildGearFallback(teeth, bore);
    }
  }
}

/**
 * Menghasilkan mesh ruang dunia (dalam mm, Z-up) untuk ShapeObject.
 */
export function buildShapeWorldMesh(obj: ShapeObject): RawTriangleMesh {
  const norm = buildNormalizedParametricMesh(obj.shape, obj.segments ?? 24, obj.text ?? "RAKIT", obj.params, obj.dimensions);
  return transformNormalizedMesh(norm, obj.dimensions, obj.transform);
}
