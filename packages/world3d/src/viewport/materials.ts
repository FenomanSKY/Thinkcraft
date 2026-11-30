// [Diubah oleh Codex - 2026-11-29] Tampilan permukaan untuk preset material baru
// [Diubah oleh Gemini - 2026-11-29] Material three.js (Solid, Hole berarsir, tepi CAD, crease normals, grid workplane Z-up, sumbu, bounding box seleksi AABB/OBB)
import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { MaterialKind, ObjectRole } from "../scene-types.js";
import type { RawTriangleMesh } from "../geometry/mesh-math.js";
import type { WorldThemeTokens } from "../theme.js";

/**
 * Mengonversi RawTriangleMesh (terindeks, Z-up mm) menjadi BufferGeometry three.js siap render
 * dengan UV triplanar (agar arsir Hole selalu tajam) dan crease normals 36° (muka datar tajam, lengkung halus).
 */
export function rawMeshToBufferGeometry(raw: RawTriangleMesh): THREE.BufferGeometry {
  const base = new THREE.BufferGeometry();
  base.setAttribute("position", new THREE.BufferAttribute(new Float32Array(raw.positions), 3));
  base.setIndex(new THREE.BufferAttribute(new Uint32Array(raw.indices), 1));

  // Pisahkan normal pada sudut tajam > 36° sambil menjaga permukaan silinder/bola tetap halus
  const geom = toCreasedNormals(base, THREE.MathUtils.degToRad(36));
  base.dispose();

  // Hitung koordinat UV triplanar sederhana untuk tekstur arsir Hole
  const posAttr = geom.getAttribute("position");
  const normAttr = geom.getAttribute("normal");
  const uvs = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const nx = Math.abs(normAttr.getX(i));
    const ny = Math.abs(normAttr.getY(i));
    const nz = Math.abs(normAttr.getZ(i));
    if (nz >= nx && nz >= ny) {
      uvs[i * 2] = x + 0.5;
      uvs[i * 2 + 1] = y + 0.5;
    } else if (nx >= ny) {
      uvs[i * 2] = y + 0.5;
      uvs[i * 2 + 1] = z;
    } else {
      uvs[i * 2] = x + 0.5;
      uvs[i * 2 + 1] = z;
    }
  }
  geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/** Membuat tekstur arsir diagonal khas objek Hole (seperti j-shape-design.png). */
export function createHoleStripeTexture(stripeColor: string, fillColor: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = fillColor;
  ctx.fillRect(0, 0, 64, 64);

  ctx.strokeStyle = stripeColor;
  ctx.lineWidth = 3.5;
  for (let i = -64; i <= 128; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - 64, 64);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getMaterialProperties(kind: MaterialKind | undefined): {
  roughness: number;
  metalness: number;
} {
  switch (kind) {
    case "steel":
      return { roughness: 0.32, metalness: 0.58 };
    case "pla":
    case "plastic":
      return { roughness: 0.48, metalness: 0.04 };
    case "natural-rubber":
    case "rubber":
      return { roughness: 0.88, metalness: 0.0 };
    case "tomato":
      return { roughness: 0.48, metalness: 0 };
    case "glass":
      return { roughness: 0.18, metalness: 0.06 };
    case "wood":
    case "cardboard":
    case "foam":
      return { roughness: 0.85, metalness: 0 };
    case "custom":
      return { roughness: 0.55, metalness: 0.12 };
    case "aluminium":
    default:
      return { roughness: 0.42, metalness: 0.28 };
  }
}

export function createObjectMaterial(
  colorHex: string,
  materialKind: MaterialKind | undefined,
  role: ObjectRole,
  tokens: WorldThemeTokens,
  holeTexture: THREE.Texture | null
): THREE.MeshStandardMaterial {
  if (role === "hole") {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(tokens.info),
      map: holeTexture ?? undefined,
      transparent: true,
      opacity: 0.62,
      roughness: 0.5,
      metalness: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }

  const { roughness, metalness } = getMaterialProperties(materialKind);
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness,
    metalness,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

/**
 * Membangun grid workplane bidang XY (Z = 0) dengan garis minor (10 mm) dan mayor (50 mm),
 * ditambah sumbu datum X/Y/Z sesuai warna token CSS.
 */
export function buildWorkplaneGrid(
  tokens: WorldThemeTokens,
  halfExtentMm = 300,
  minorStepMm = 10,
  majorStepMm = 50
): THREE.Group {
  const group = new THREE.Group();
  group.name = "__rakit_workplane_grid";

  const minorVerts: number[] = [];
  const majorVerts: number[] = [];

  for (let n = -halfExtentMm; n <= halfExtentMm; n += minorStepMm) {
    const isMajor = Math.abs(n % majorStepMm) < 1e-6;
    if (n === 0) continue; // sumbu utama digambar tersendiri
    const target = isMajor ? majorVerts : minorVerts;
    target.push(n, -halfExtentMm, 0, n, halfExtentMm, 0);
    target.push(-halfExtentMm, n, 0, halfExtentMm, n, 0);
  }

  const minorGeo = new THREE.BufferGeometry();
  minorGeo.setAttribute("position", new THREE.Float32BufferAttribute(minorVerts, 3));
  const minorMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(tokens.grid),
    transparent: true,
    opacity: tokens.isLight ? 0.55 : 0.42,
  });
  group.add(new THREE.LineSegments(minorGeo, minorMat));

  const majorGeo = new THREE.BufferGeometry();
  majorGeo.setAttribute("position", new THREE.Float32BufferAttribute(majorVerts, 3));
  const majorMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(tokens.lineStrong),
    transparent: true,
    opacity: tokens.isLight ? 0.7 : 0.58,
  });
  group.add(new THREE.LineSegments(majorGeo, majorMat));

  // Sumbu X (merah muted) dan Y (hijau live) sepanjang bidang kerja + sumbu Z pendek di pusat
  const addAxis = (a: [number, number, number], b: [number, number, number], color: string, opacity = 0.85) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b], 3));
    const m = new THREE.LineBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity });
    group.add(new THREE.Line(g, m));
  };

  addAxis([-halfExtentMm, 0, 0.05], [0, 0, 0.05], tokens.lineStrong, 0.65);
  addAxis([0, 0, 0.05], [halfExtentMm, 0, 0.05], tokens.wireRed, 0.9);
  addAxis([0, -halfExtentMm, 0.05], [0, 0, 0.05], tokens.lineStrong, 0.65);
  addAxis([0, 0, 0.05], [0, halfExtentMm, 0.05], tokens.live, 0.9);
  addAxis([0, 0, 0.05], [0, 0, 60], tokens.info, 0.78);

  return group;
}

/** Kotak wireframe putus-putus terorientasi (OBB) mengelilingi frame lokal objek terpilih. */
export function createOrientedSelectionBox(
  baseCenter: THREE.Vector3,
  ex: THREE.Vector3,
  ey: THREE.Vector3,
  ez: THREE.Vector3,
  dims: [number, number, number],
  accentColor: string
): THREE.LineSegments {
  const pad = 0.35;
  const hx = dims[0] * 0.5 + pad;
  const hy = dims[1] * 0.5 + pad;
  const z0 = -pad;
  const z1 = dims[2] + pad;

  const pt = (lx: number, ly: number, lz: number): THREE.Vector3 =>
    baseCenter
      .clone()
      .addScaledVector(ex, lx)
      .addScaledVector(ey, ly)
      .addScaledVector(ez, lz);

  const c000 = pt(-hx, -hy, z0);
  const c100 = pt(hx, -hy, z0);
  const c110 = pt(hx, hy, z0);
  const c010 = pt(-hx, hy, z0);
  const c001 = pt(-hx, -hy, z1);
  const c101 = pt(hx, -hy, z1);
  const c111 = pt(hx, hy, z1);
  const c011 = pt(-hx, hy, z1);

  const pairs: [THREE.Vector3, THREE.Vector3][] = [
    [c000, c100], [c100, c110], [c110, c010], [c010, c000],
    [c001, c101], [c101, c111], [c111, c011], [c011, c001],
    [c000, c001], [c100, c101], [c110, c111], [c010, c011],
  ];
  const verts: number[] = [];
  for (const [a, b] of pairs) {
    verts.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.LineDashedMaterial({
    color: new THREE.Color(accentColor),
    dashSize: 3.5,
    gapSize: 2.2,
    depthTest: true,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.computeLineDistances();
  lines.renderOrder = 10;
  return lines;
}

/** Membuat kotak wireframe putus-putus berwarna aksen (--accent) mengelilingi bounding box objek terpilih. */
export function createDashedSelectionBox(box: THREE.Box3, accentColor: string): THREE.LineSegments {
  const min = box.min;
  const max = box.max;
  const pad = 0.35;
  const x0 = min.x - pad, y0 = min.y - pad, z0 = min.z - pad;
  const x1 = max.x + pad, y1 = max.y + pad, z1 = max.z + pad;

  const verts = [
    x0, y0, z0, x1, y0, z0,
    x1, y0, z0, x1, y1, z0,
    x1, y1, z0, x0, y1, z0,
    x0, y1, z0, x0, y0, z0,

    x0, y0, z1, x1, y0, z1,
    x1, y0, z1, x1, y1, z1,
    x1, y1, z1, x0, y1, z1,
    x0, y1, z1, x0, y0, z1,

    x0, y0, z0, x0, y0, z1,
    x1, y0, z0, x1, y0, z1,
    x1, y1, z0, x1, y1, z1,
    x0, y1, z0, x0, y1, z1,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.LineDashedMaterial({
    color: new THREE.Color(accentColor),
    dashSize: 3.5,
    gapSize: 2.2,
    depthTest: true,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.computeLineDistances();
  lines.renderOrder = 10;
  return lines;
}

/** Membuang seluruh BufferGeometry dan Material secara rekursif dari suatu Object3D. */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh | THREE.LineSegments;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      for (const m of mat) m.dispose();
    } else if (mat) {
      mat.dispose();
    }
  });
}
