// [Diubah oleh Gemini - 2026-12-07] Tambah tipe SceneCable (kabel 3D yang bisa diatur) dan properti gasPpm pada PhysicsSpec.
// [Diubah oleh Codex - 2026-11-30] Simpan penanda magnet dan definisikan keadaan layar 3D.
// [Diubah oleh Codex - 2026-11-29] Preset material fisik dan bentuk conveyor dengan kompatibilitas SceneDoc v1
// [Diubah oleh Gemini - 2026-11-29] Definisi tipe SceneDoc v1, migrasi, kontrak command, dan bentuk half-sphere untuk @rakit/world3d

import { conveyorLayout } from "./geometry/conveyor.js";
export { conveyorLayout } from "./geometry/conveyor.js";
export { IMU_INPUTS, type SensorEvent, type SensorSpec } from "./physics/sensor-types.js";

export const SCENE_DOC_VERSION = 1 as const;

/** Vektor 3 komponen dalam milimeter (Z-up) atau derajat rotasi [x, y, z]. */
export type Vec3 = [number, number, number];

export type AxisName = "x" | "y" | "z";
export type AlignMode = "min" | "center" | "max";
export type SnapStepMm = 0.5 | 1 | 2 | 5 | 10;
export type ImportUnit = "mm" | "cm" | "inch";
export type ImportFormat = "stl" | "obj" | "3mf";

export type ParametricShapeKind =
  | "box"
  | "cylinder"
  | "sphere"
  | "half-sphere"
  | "cone"
  | "pyramid"
  | "torus"
  | "tube"
  | "prism"
  | "wedge"
  | "text"
  | "roller"
  | "conveyor"
  | "perforated-plate"
  | "l-bracket"
  | "gear";

export const PARAMETRIC_SHAPE_KINDS: readonly ParametricShapeKind[] = [
  "box",
  "cylinder",
  "sphere",
  "half-sphere",
  "cone",
  "pyramid",
  "torus",
  "tube",
  "prism",
  "wedge",
  "text",
  "roller",
  "conveyor",
  "perforated-plate",
  "l-bracket",
  "gear",
] as const;

export const ENGINEERING_SHAPE_KINDS: readonly ParametricShapeKind[] = [
  "roller",
  "perforated-plate",
  "l-bracket",
  "gear",
] as const;

export type ObjectRole = "solid" | "hole";
export const MATERIAL_KINDS = [
  "rubber", "natural-rubber", "steel", "aluminium", "plastic", "pla",
  "wood", "glass", "foam", "cardboard", "tomato", "custom",
] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];
export type PhysicsBodyType = "static" | "dynamic" | "kinematic";
export type JointType = "revolute" | "prismatic";

export interface PhysicsSpec {
  body: PhysicsBodyType;
  massKg: number;
  friction: number;
  /** Undefined keeps the original SceneDoc v1 contact and mass behavior. */
  massLocked?: boolean;
  densityKgM3?: number;
  staticFriction?: number;
  dynamicFriction?: number;
  restitution?: number;
  stiffnessMPa?: number;
  rollingResistance?: number;
  /** Source for magnetic switches. False overrides the object name tag. */
  magnet?: boolean;
  /** Gas emission level in ppm (0..10000) for MQ-2 / gas sensors (e.g. ripe or rotten fruit). */
  gasPpm?: number;
}

const MATERIAL_OVERRIDE_LIMITS = {
  densityKgM3: [0.001, Number.MAX_VALUE],
  staticFriction: [0, 10],
  dynamicFriction: [0, 10],
  restitution: [0, 1],
  stiffnessMPa: [0.001, Number.MAX_VALUE],
  rollingResistance: [0, 1],
  gasPpm: [0, 10000],
} as const;

function normalizeMaterialPhysics(raw: Record<string, unknown>): Partial<PhysicsSpec> {
  const overrides: Partial<PhysicsSpec> = {};
  if (typeof raw.magnet === "boolean") overrides.magnet = raw.magnet;
  if (typeof raw.massLocked === "boolean") overrides.massLocked = raw.massLocked;
  for (const key of Object.keys(MATERIAL_OVERRIDE_LIMITS) as (keyof typeof MATERIAL_OVERRIDE_LIMITS)[]) {
    const value = raw[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const [min, max] = MATERIAL_OVERRIDE_LIMITS[key];
    overrides[key] = Math.min(max, Math.max(min, value));
  }
  return overrides;
}

export interface JointSpec {
  type: JointType;
  axis: AxisName | Vec3;
  /** Batas sudut (derajat untuk revolute) atau jarak (mm untuk prismatic). */
  limits?: [number, number];
  /** Titik pivot lokal opsional dalam mm relatif terhadap pusat objek. */
  pivot?: Vec3;
}

export interface MirrorSpec {
  x?: boolean;
  y?: boolean;
  z?: boolean;
}

export interface TransformSpec {
  /** Posisi pusat alas objek dalam mm (koordinat Z-up). */
  position: Vec3;
  /** Rotasi Euler XYZ dalam derajat. */
  rotationDeg: Vec3;
  /** Skala tambahan opsional (bawaan [1, 1, 1]). */
  scale?: Vec3;
  /** Status pencerminan pada sumbu lokal. */
  mirror?: MirrorSpec;
}

/**
 * Mesh segitiga ringan tersimpan (dalam ruang ternormalisasi X/Y [-0.5..0.5], Z [0..1])
 * agar dimensi mm dapat diubah tanpa kehilangan bentuk.
 */
export interface MeshData {
  /** Array datar [x0, y0, z0, x1, y1, z1, ...] */
  positions: number[];
  /** Indeks segitiga opsional [a, b, c, ...] */
  indices?: number[];
  /** Normal per vertex opsional */
  normals?: number[];
}

export interface SceneObjectBase {
  /** ID objek yang stabil lintas simpan/muat & binding. */
  id: string;
  name: string;
  /** ID induk opsional untuk hierarki objek. */
  parentId?: string | null;
  transform: TransformSpec;
  /** Dimensi [L (X), W (Y), H (Z)] dalam mm. */
  dimensions: Vec3;
  /** Jumlah segmen untuk primitif melengkung (6..64). */
  segments?: number;
  /** Warna heksadesimal, mis. "#9db7a2". */
  color: string;
  material?: MaterialKind;
  role: ObjectRole;
  physics: PhysicsSpec;
  joint?: JointSpec;
  locked?: boolean;
  hidden?: boolean;
  /** Metadata tambahan bebas (mis. nomor badge binding "01"). */
  meta?: Record<string, unknown>;
}

export function isMagnet(obj: SceneObjectBase): boolean {
  return obj.physics.magnet ?? /\bmagnet\b/i.test(obj.name);
}

export function objectGasPpm(obj: SceneObjectBase): number {
  const fromPhys = obj.physics.gasPpm;
  if (typeof fromPhys === "number" && Number.isFinite(fromPhys)) {
    return Math.max(0, Math.min(10000, fromPhys));
  }
  const fromMeta = obj.meta?.gasPpm;
  if (typeof fromMeta === "number" && Number.isFinite(fromMeta)) {
    return Math.max(0, Math.min(10000, fromMeta));
  }
  return 0;
}

export interface ShapeObject extends SceneObjectBase {
  kind: "shape";
  shape: ParametricShapeKind;
  /** Isi teks untuk bentuk "text". */
  text?: string;
  /** Parameter lanjutan opsional (mis. teeth pada gear, wallRatio pada l-bracket). */
  params?: Record<string, number | string | boolean>;
}

export interface GroupObject extends SceneObjectBase {
  kind: "group";
  /** Daftar operand Solid dan Hole yang dipertahankan agar ungroup dapat memulihkan aslinya. */
  operands: SceneObject[];
  /** Revisi untuk kunci cache CSG. */
  revision?: number;
  /** Batas saat group pertama dibentuk agar transformasi pasca-group diteruskan saat ungroup. */
  originalBounds?: {
    position: Vec3;
    dimensions: Vec3;
  };
}

export interface MeshObject extends SceneObjectBase {
  kind: "mesh";
  /** Jalur aset relatif terhadap folder proyek (mis. "assets/guide-roller.stl"). */
  asset?: string;
  sourceName?: string;
  sourceFormat?: ImportFormat;
  sourceUnit?: ImportUnit;
  /** Mesh segitiga ternormalisasi untuk pratinjau/CSG langsung tanpa membaca disk ulang. */
  mesh?: MeshData;
}

export type SceneObject = ShapeObject | GroupObject | MeshObject;

export type CableRouteMode = "orthogonal" | "smooth" | "direct";
export type CableSignalKind = "sensor" | "actuator" | "power" | "signal";

/** Editable 3D physical cable linking two scene objects (e.g. control box <-> sensor/servo). */
export interface SceneCable {
  id: string;
  label?: string;
  fromObjectId: string;
  /** Optional local offset [x, y, z] mm relative to fromObject's world center. */
  fromAnchor?: Vec3;
  toObjectId: string;
  /** Optional local offset [x, y, z] mm relative to toObject's world center. */
  toAnchor?: Vec3;
  /** Editable 3D bend points in world mm coordinates. */
  waypoints: Vec3[];
  /** Cable insulation jacket hex color, e.g. "#ef4444". */
  color: string;
  /** Outer radius in mm (default 1.8 mm). */
  radiusMm?: number;
  /** Path interpolation mode (default "orthogonal"). */
  routing?: CableRouteMode;
  /** Optional circuit partId so live simulation pulses travel along this cable. */
  partId?: string;
  signalKind?: CableSignalKind;
}

export interface SceneDoc {
  version: typeof SCENE_DOC_VERSION;
  units: "mm";
  upAxis?: "Z";
  gridSnapMm?: SnapStepMm;
  objects: SceneObject[];
  /** Editable 3D cables connecting sensors, actuators, and control enclosures. */
  cables?: SceneCable[];
}

/** Patch delta minimal terhadap SceneDoc agar riwayat undo global tetap hemat memori dan dapat dibalik penuh. */
export interface ScenePatch {
  /** Daftar objek yang ditambah atau diubah. */
  upsert?: SceneObject[];
  /** Daftar ID objek yang dihapus. */
  remove?: string[];
  /** Urutan ID objek jika daftar berubah panjang atau urutannya. */
  order?: string[];
  /** Perubahan gridSnapMm tingkat dokumen bila ada. */
  gridSnapMm?: SnapStepMm;
  /** Snapshot daftar kabel 3D ketika kabel ditambah/diubah/dihapus. */
  cables?: SceneCable[];
}

export interface WorldCommand {
  label: string;
  domain: "world" | "design";
  affectedIds: string[];
  /** Patch untuk membatalkan perubahan (undo). */
  before: ScenePatch;
  /** Patch untuk menerapkan perubahan (redo/forward). */
  after: ScenePatch;
}

/** Override visual sementara saat simulasi berjalan (tidak memicu command/undo). */
export interface ObjectRuntimeState {
  conveyorSpeedMmS?: number;
  rotationDeg?: Vec3;
  position?: Vec3;
  color?: string;
  glow?: number;
  screen?: ScreenState;
}

export type ScreenState =
  | { kind: "lcd"; text: string; displayOn: boolean; backlight: boolean; cursor?: [number, number]; blink: boolean }
  | { kind: "oled"; framebuffer: string; displayOn: boolean; inverse: boolean; allOn: boolean; flipX: boolean; flipY: boolean; startLine: number }
  | { kind: "segments"; masks: string; displayOn: boolean; brightness: number };

export const DEFAULT_SHAPE_COLORS: readonly string[] = [
  "#9db7a2",
  "#d4aa67",
  "#85a9ad",
  "#ca8774",
  "#a8a1bd",
] as const;

export const DEFAULT_SHAPE_DIMENSIONS: Record<ParametricShapeKind, Vec3> = {
  box: [24, 24, 24],
  cylinder: [24, 24, 24],
  sphere: [24, 24, 24],
  "half-sphere": [24, 24, 12],
  cone: [24, 24, 24],
  pyramid: [24, 24, 24],
  torus: [32, 32, 10],
  tube: [24, 24, 22],
  prism: [24, 24, 24],
  wedge: [24, 24, 24],
  text: [42, 16, 5],
  roller: [24, 24, 52],
  conveyor: [320, 90, 42],
  "perforated-plate": [80, 46, 5],
  "l-bracket": [82, 48, 38],
  gear: [40, 40, 8],
};

export const SHAPE_DISPLAY_NAMES: Record<ParametricShapeKind, string> = {
  box: "Box",
  cylinder: "Cylinder",
  sphere: "Sphere",
  "half-sphere": "Half sphere",
  cone: "Cone",
  pyramid: "Pyramid",
  torus: "Torus",
  tube: "Tube",
  prism: "Prism",
  wedge: "Wedge",
  text: "3D text",
  roller: "Roller",
  conveyor: "Belt conveyor",
  "perforated-plate": "Perforated plate",
  "l-bracket": "L bracket",
  gear: "Gear",
};

let idCounter = 0;

export function generateObjectId(prefix = "obj"): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}_${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

export function createEmptySceneDoc(gridSnapMm: SnapStepMm = 1): SceneDoc {
  return {
    version: SCENE_DOC_VERSION,
    units: "mm",
    upAxis: "Z",
    gridSnapMm,
    objects: [],
  };
}

export function createDefaultShapeObject(
  shape: ParametricShapeKind,
  overrides: Partial<Omit<ShapeObject, "kind" | "shape">> = {}
): ShapeObject {
  const dims = conveyorDimensions(shape, overrides.dimensions ?? DEFAULT_SHAPE_DIMENSIONS[shape], overrides.params);
  return {
    id: overrides.id ?? generateObjectId("shp"),
    name: overrides.name ?? SHAPE_DISPLAY_NAMES[shape],
    kind: "shape",
    shape,
    parentId: overrides.parentId ?? null,
    transform: {
      position: overrides.transform?.position ? [...overrides.transform.position] as Vec3 : [0, 0, 0],
      rotationDeg: overrides.transform?.rotationDeg ? [...overrides.transform.rotationDeg] as Vec3 : [0, 0, 0],
      ...(overrides.transform?.scale ? { scale: [...overrides.transform.scale] as Vec3 } : {}),
      ...(overrides.transform?.mirror ? { mirror: { ...overrides.transform.mirror } } : {}),
    },
    dimensions: [...dims],
    segments: overrides.segments ?? 24,
    color: overrides.color ?? (shape === "conveyor" ? "#454a48" : DEFAULT_SHAPE_COLORS[0]!),
    material: overrides.material ?? (shape === "conveyor" ? "rubber" : "aluminium"),
    role: overrides.role ?? "solid",
    physics: {
      body: overrides.physics?.body ?? "static",
      massKg: overrides.physics?.massKg ?? 0.15,
      friction: overrides.physics?.friction ?? 0.45,
      ...(shape === "conveyor" || !overrides.physics ? { massLocked: false } : {}),
      ...overrides.physics,
    },
    ...(overrides.joint ? { joint: structuredClone(overrides.joint) } : {}),
    ...(overrides.text !== undefined ? { text: overrides.text } : shape === "text" ? { text: "RAKIT" } : {}),
    ...(overrides.params ? { params: { ...overrides.params } } : {}),
    ...(overrides.locked !== undefined ? { locked: overrides.locked } : {}),
    ...(overrides.hidden !== undefined ? { hidden: overrides.hidden } : {}),
    ...(overrides.meta ? { meta: structuredClone(overrides.meta) } : {}),
  };
}

export function conveyorDimensions(shape: ParametricShapeKind, dimensions: Vec3, params?: ShapeObject["params"]): Vec3 {
  if (shape !== "conveyor") return dimensions;
  const layout = conveyorLayout(dimensions, params);
  return [layout.length, layout.width, layout.height];
}

const VALID_SNAPS = new Set<number>([0.5, 1, 2, 5, 10]);

function normalizeVec3(v: unknown, fallback: Vec3): Vec3 {
  if (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    return [v[0] as number, v[1] as number, v[2] as number];
  }
  return [...fallback];
}

function normalizeObject(raw: unknown): SceneObject {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid scene object entry");
  }
  const o = raw as Record<string, unknown>;
  const kind = o.kind;
  if (kind !== "shape" && kind !== "group" && kind !== "mesh") {
    throw new Error(`Unsupported scene object kind: ${String(kind)}`);
  }
  const transformRaw = (o.transform ?? {}) as Record<string, unknown>;
  const physicsRaw = (o.physics ?? {}) as Record<string, unknown>;
  const base: SceneObjectBase = {
    id: typeof o.id === "string" && o.id.length > 0 ? o.id : generateObjectId("obj"),
    name: typeof o.name === "string" && o.name.length > 0 ? o.name : "Object",
    parentId: typeof o.parentId === "string" ? o.parentId : null,
    transform: {
      position: normalizeVec3(transformRaw.position, [0, 0, 0]),
      rotationDeg: normalizeVec3(transformRaw.rotationDeg, [0, 0, 0]),
      ...(transformRaw.scale ? { scale: normalizeVec3(transformRaw.scale, [1, 1, 1]) } : {}),
      ...(transformRaw.mirror && typeof transformRaw.mirror === "object"
        ? { mirror: { ...(transformRaw.mirror as MirrorSpec) } }
        : {}),
    },
    dimensions: normalizeVec3(o.dimensions, [24, 24, 24]).map((d) => Math.max(0.1, d)) as Vec3,
    ...(typeof o.segments === "number" && Number.isFinite(o.segments)
      ? { segments: Math.max(6, Math.min(64, Math.round(o.segments))) }
      : {}),
    color: typeof o.color === "string" && o.color.length > 0 ? o.color : DEFAULT_SHAPE_COLORS[0]!,
    material: MATERIAL_KINDS.includes(o.material as MaterialKind)
      ? o.material as MaterialKind
      : o.shape === "conveyor" ? "rubber" : "aluminium",
    role: o.role === "hole" ? "hole" : "solid",
    physics: {
      body:
        physicsRaw.body === "dynamic" || physicsRaw.body === "kinematic"
          ? physicsRaw.body
          : "static",
      massKg:
        typeof physicsRaw.massKg === "number" && Number.isFinite(physicsRaw.massKg) && physicsRaw.massKg >= 0
          ? physicsRaw.massKg
          : 0.15,
      friction:
        typeof physicsRaw.friction === "number" && Number.isFinite(physicsRaw.friction) && physicsRaw.friction >= 0
          ? physicsRaw.friction
          : 0.45,
      ...(o.shape === "conveyor" ? { massLocked: false } : {}),
      ...normalizeMaterialPhysics(physicsRaw),
    },
    ...(o.joint && typeof o.joint === "object" ? { joint: structuredClone(o.joint as JointSpec) } : {}),
    ...(typeof o.locked === "boolean" ? { locked: o.locked } : {}),
    ...(typeof o.hidden === "boolean" ? { hidden: o.hidden } : {}),
    ...(o.meta && typeof o.meta === "object" ? { meta: structuredClone(o.meta as Record<string, unknown>) } : {}),
  };

  if (kind === "shape") {
    const shapeKind = PARAMETRIC_SHAPE_KINDS.includes(o.shape as ParametricShapeKind)
      ? (o.shape as ParametricShapeKind)
      : "box";
    return {
      ...base,
      kind: "shape",
      shape: shapeKind,
      dimensions: conveyorDimensions(shapeKind, base.dimensions, o.params as ShapeObject["params"]),
      ...(typeof o.text === "string" ? { text: o.text } : {}),
      ...(o.params && typeof o.params === "object"
        ? { params: structuredClone(o.params as Record<string, number | string | boolean>) }
        : {}),
    };
  }
  if (kind === "group") {
    const operands = Array.isArray(o.operands) ? o.operands.map(normalizeObject) : [];
    const ob = o.originalBounds as { position?: unknown; dimensions?: unknown } | undefined;
    return {
      ...base,
      kind: "group",
      operands,
      ...(typeof o.revision === "number" ? { revision: o.revision } : { revision: 1 }),
      ...(ob
        ? {
            originalBounds: {
              position: normalizeVec3(ob.position, base.transform.position),
              dimensions: normalizeVec3(ob.dimensions, base.dimensions),
            },
          }
        : {}),
    };
  }
  return {
    ...base,
    kind: "mesh",
    ...(typeof o.asset === "string" ? { asset: o.asset } : {}),
    ...(typeof o.sourceName === "string" ? { sourceName: o.sourceName } : {}),
    ...(o.sourceFormat === "stl" || o.sourceFormat === "obj" || o.sourceFormat === "3mf"
      ? { sourceFormat: o.sourceFormat }
      : {}),
    ...(o.sourceUnit === "mm" || o.sourceUnit === "cm" || o.sourceUnit === "inch"
      ? { sourceUnit: o.sourceUnit }
      : {}),
    ...(o.mesh && typeof o.mesh === "object" ? { mesh: structuredClone(o.mesh as MeshData) } : {}),
  };
}

type MigrationStep = (doc: Record<string, unknown>) => Record<string, unknown>;

/**
 * Tabel migrasi skema SceneDoc.
 * Saat ini versi aktif adalah 1 sehingga belum ada langkah migrasi antar versi (migrasi kosong).
 */
const SCENE_MIGRATIONS: Record<number, MigrationStep> = {
  // Contoh masa depan: 1: (doc) => ({ ...doc, version: 2 })
};

/**
 * Memigrasikan dan menormalkan dokumen mentah (mis. hasil JSON.parse) ke SceneDoc versi aktif (v1).
 * Mengembalikan salinan baru sehingga objek masukan tidak pernah bermutasi.
 */
function normalizeCable(raw: unknown): SceneCable | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.fromObjectId !== "string" || typeof c.toObjectId !== "string") return null;
  if (!c.fromObjectId || !c.toObjectId) return null;
  const waypoints: Vec3[] = Array.isArray(c.waypoints)
    ? c.waypoints
        .filter((p): p is number[] => Array.isArray(p) && p.length === 3 && p.every((n) => typeof n === "number" && Number.isFinite(n)))
        .map((p) => [p[0]!, p[1]!, p[2]!] as Vec3)
    : [];
  const routing: CableRouteMode =
    c.routing === "smooth" || c.routing === "direct" || c.routing === "orthogonal" ? c.routing : "orthogonal";
  const signalKind: CableSignalKind | undefined =
    c.signalKind === "sensor" || c.signalKind === "actuator" || c.signalKind === "power" || c.signalKind === "signal"
      ? c.signalKind
      : undefined;
  return {
    id: typeof c.id === "string" && c.id.length > 0 ? c.id : generateObjectId("cbl"),
    ...(typeof c.label === "string" && c.label.trim() ? { label: c.label.trim() } : {}),
    fromObjectId: c.fromObjectId,
    ...(c.fromAnchor ? { fromAnchor: normalizeVec3(c.fromAnchor, [0, 0, 0]) } : {}),
    toObjectId: c.toObjectId,
    ...(c.toAnchor ? { toAnchor: normalizeVec3(c.toAnchor, [0, 0, 0]) } : {}),
    waypoints,
    color: typeof c.color === "string" && c.color.length > 0 ? c.color : "#38bdf8",
    radiusMm:
      typeof c.radiusMm === "number" && Number.isFinite(c.radiusMm)
        ? Math.max(0.6, Math.min(8, c.radiusMm))
        : 1.8,
    routing,
    ...(typeof c.partId === "string" && c.partId.length > 0 ? { partId: c.partId } : {}),
    ...(signalKind ? { signalKind } : {}),
  };
}

export function migrateSceneDoc(raw: unknown): SceneDoc {
  if (!raw || typeof raw !== "object") {
    throw new Error("SceneDoc harus berupa objek JSON yang valid");
  }
  let working = structuredClone(raw) as Record<string, unknown>;
  let version = typeof working.version === "number" ? working.version : 1;
  if (!Number.isInteger(version) || version < 1) {
    throw new Error(`Versi SceneDoc tidak valid: ${String(working.version)}`);
  }
  if (version > SCENE_DOC_VERSION) {
    throw new Error(
      `SceneDoc versi ${version} lebih baru dari versi yang didukung (${SCENE_DOC_VERSION})`
    );
  }
  while (version < SCENE_DOC_VERSION) {
    const step = SCENE_MIGRATIONS[version];
    if (!step) {
      throw new Error(`Langkah migrasi SceneDoc dari v${version} tidak ditemukan`);
    }
    working = step(working);
    version += 1;
  }

  const rawObjects = Array.isArray(working.objects) ? working.objects : [];
  const rawCables = Array.isArray(working.cables)
    ? working.cables.map(normalizeCable).filter((c): c is SceneCable => c !== null)
    : undefined;
  const snap =
    typeof working.gridSnapMm === "number" && VALID_SNAPS.has(working.gridSnapMm)
      ? (working.gridSnapMm as SnapStepMm)
      : 1;

  return {
    version: SCENE_DOC_VERSION,
    units: "mm",
    upAxis: "Z",
    gridSnapMm: snap,
    objects: rawObjects.map(normalizeObject),
    ...(rawCables && rawCables.length > 0 ? { cables: rawCables } : {}),
  };
}
