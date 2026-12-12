// [Diubah oleh Gemini - 2026-12-07] Tambah visualisasi kubah/cincin sensor gas 3D (MQ-2) dengan indikator ambang kebusukan/gas tinggi.
// [Diubah oleh Gemini - 2026-12-06] 3D visual overlays for sensors (laser/ray/color/contact/zone/orientation), connectors (axle/hinge angle protractor, linear slider, belt hubs), and relationship links.
import * as THREE from "three";
import { conveyorLayout } from "../geometry/conveyor.js";
import type { SensorKind } from "../physics/sensor-types.js";
import { isMagnet, type AxisName, type ObjectRuntimeState, type SceneDoc, type SceneObject, type Vec3 } from "../scene-types.js";
import type { WorldThemeTokens } from "../theme.js";
import { disposeObject3D } from "./materials.js";

export type WorldOverlayKind =
  | "sensor-ray"
  | "sensor-color"
  | "sensor-contact"
  | "sensor-zone"
  | "sensor-orient"
  | "connector-axle"
  | "connector-slider"
  | "connector-belt"
  | "indicator";

export interface WorldOverlayItem {
  /** Stable identifier (e.g. "bind:0", "joint:diverter_arm", "conveyor:conveyor_belt"). */
  id: string;
  /** Index in ProjectFile.bindings when backed by a binding. */
  bindingIndex?: number;
  objectId: string;
  partId?: string;
  partKind?: string;
  partLabel?: string;
  pin?: string;
  mapping?: string;
  kind: WorldOverlayKind;
  sensorKind?: SensorKind;
  /** Local axis index (0=X, 1=Y, 2=Z) or ray axis (-3=-X, -1=-Y, -2=-Z). */
  axis?: number;
  /** Detection reach in mm for ray, color, motion, or magnet sensors. */
  rangeMm?: number;
  /** Tilt threshold in degrees for tilt-switch. */
  thresholdDeg?: number;
  /** Input span for angle bindings (180 for servo, 1 for potentiometer, 360 for motor/stepper). */
  inputSpan?: number;
  /** Angular sweep bounds in degrees relative to the object's rest pose. */
  angleStartDeg?: number;
  angleEndDeg?: number;
  angleRestDeg?: number;
  angleCurrentDeg?: number;
  /** True for continuously spinning drives (DC motor / stepper / conveyor). */
  continuous?: boolean;
  /** Signed travel stroke in mm for linear/prismatic connectors. */
  strokeMm?: number;
  strokeCurrentMm?: number;
  /** Belt speed in mm/s for conveyor overlays. */
  speedMmS?: number;
  /** Local pivot offset in mm (from obj.joint.pivot or [0, 0, 0]). */
  pivot?: Vec3;
  /** Live readout string for HUD pill (e.g. "12.4 cm", "120.3 g", "+30°"). */
  liveText?: string;
  /** Optional swatch hex color (e.g. detected TCS3200 RGB). */
  liveColor?: string;
  /** True when the sensor/actuator is currently active or triggered. */
  active?: boolean;
  /** Sequential binding badge ("01", "02", ...). */
  badge?: string;
  /** Source of the overlay ("binding", "joint", or "conveyor"). */
  source: "binding" | "joint" | "conveyor";
}

export interface WorldOverlayLink {
  id: string;
  fromObjectId: string;
  toObjectId: string;
  kind: "shared-part" | "signal-flow" | "mount";
  label?: string;
  active?: boolean;
}

export interface WorldOverlayOptions {
  visible: boolean;
  sensors: boolean;
  connectors: boolean;
  links: boolean;
  cables?: boolean;
}

export const DEFAULT_OVERLAY_OPTIONS: WorldOverlayOptions = {
  visible: true,
  sensors: true,
  connectors: true,
  links: true,
  cables: true,
};

export type VisualAdjustEvent =
  | { kind: "binding-angle"; bindingIndex: number; objectId: string; scale: number; offset: number; startDeg: number; endDeg: number }
  | { kind: "binding-stroke"; bindingIndex: number; objectId: string; scale: number }
  | { kind: "binding-range"; bindingIndex: number; objectId: string; rangeMm: number }
  | { kind: "binding-axis"; bindingIndex: number; objectId: string; axis: number }
  | { kind: "joint-limits"; objectId: string; limits: [number, number] }
  | { kind: "joint-pivot"; objectId: string; pivot: Vec3 };

export interface OverlayBadgeProjection {
  id: string;
  objectId: string;
  badge?: string;
  label: string;
  detail?: string;
  liveColor?: string;
  category: "sensor" | "connector" | "indicator";
  anchor: THREE.Vector3;
  selected: boolean;
  active: boolean;
}

export type OverlayHandleSpec =
  | {
      kind: "angle-start" | "angle-end";
      itemId: string;
      objectId: string;
      bindingIndex?: number;
      source: "binding" | "joint";
      inputSpan: number;
      axisIndex: 0 | 1 | 2;
      pivotWorld: THREE.Vector3;
      axisWorld: THREE.Vector3;
      refDirWorld: THREE.Vector3;
      radius: number;
      anchor: THREE.Vector3;
      startDeg: number;
      endDeg: number;
      currentDeg: number;
      label: string;
    }
  | {
      kind: "pivot";
      itemId: string;
      objectId: string;
      anchor: THREE.Vector3;
      pivot: Vec3;
      label: string;
    }
  | {
      kind: "stroke";
      itemId: string;
      objectId: string;
      bindingIndex?: number;
      axisIndex: 0 | 1 | 2;
      originWorld: THREE.Vector3;
      axisWorld: THREE.Vector3;
      anchor: THREE.Vector3;
      strokeMm: number;
      label: string;
    }
  | {
      kind: "range";
      itemId: string;
      objectId: string;
      bindingIndex: number;
      originWorld: THREE.Vector3;
      dirWorld: THREE.Vector3;
      anchor: THREE.Vector3;
      rangeMm: number;
      maxRangeMm: number;
      label: string;
    }
  | {
      kind: "axis-cycle";
      itemId: string;
      objectId: string;
      bindingIndex: number;
      anchor: THREE.Vector3;
      axis: number;
      label: string;
    }
  | {
      kind: "cable-waypoint";
      cableId: string;
      waypointIndex: number;
      anchor: THREE.Vector3;
      position: Vec3;
      label: string;
    }
  | {
      kind: "cable-add-waypoint";
      cableId: string;
      insertIndex: number;
      anchor: THREE.Vector3;
      position: Vec3;
      label: string;
    };

export interface OverlayReadoutLabel {
  id: string;
  anchor: THREE.Vector3;
  text: string;
  tone: "sensor" | "connector" | "angle" | "hit";
  color?: string;
}

export interface OverlayFrameProjection {
  badges: OverlayBadgeProjection[];
  handles: OverlayHandleSpec[];
  readouts: OverlayReadoutLabel[];
}

export interface OverlayEntryRef {
  id: string;
  pivot: THREE.Group;
  mesh: THREE.Mesh;
}

const AXES_VEC: readonly Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

export const RAY_AXIS_CYCLE = [0, 1, 2, -3, -1, -2] as const;

export function rayAxisLabel(axis: number): string {
  switch (axis) {
    case 0: return "+X";
    case 1: return "+Y";
    case 2: return "+Z";
    case -3: return "−X";
    case -1: return "−Y";
    case -2: return "−Z";
    default: return "+X";
  }
}

export function nextRayAxis(axis: number): number {
  const idx = RAY_AXIS_CYCLE.indexOf(axis as (typeof RAY_AXIS_CYCLE)[number]);
  return RAY_AXIS_CYCLE[(idx + 1) % RAY_AXIS_CYCLE.length]!;
}

/** Match physics.ts axis decoding identically: 0:+X, 1:+Y, 2:+Z, -3:-X, -1:-Y, -2:-Z. */
export function rayAxisToLocalVec(axis: number): Vec3 {
  const idx = axis === -3 ? 0 : Math.max(0, Math.min(2, Math.round(Math.abs(axis))));
  const base = AXES_VEC[idx]!;
  return axis < 0 ? [-base[0] || 0, -base[1] || 0, -base[2] || 0] : [base[0], base[1], base[2]];
}

export function jointAxisIndex(axis: AxisName | Vec3 | number | undefined): 0 | 1 | 2 {
  if (typeof axis === "number") return Math.max(0, Math.min(2, Math.round(Math.abs(axis === -3 ? 0 : axis)))) as 0 | 1 | 2;
  if (axis === "x") return 0;
  if (axis === "y") return 1;
  if (axis === "z") return 2;
  if (Array.isArray(axis)) {
    const abs = axis.map((v) => Math.abs(v));
    if (abs[0]! >= abs[1]! && abs[0]! >= abs[2]!) return 0;
    if (abs[1]! >= abs[2]!) return 1;
    return 2;
  }
  return 2;
}

export interface AngleSweepSpec {
  startDeg: number;
  endDeg: number;
  restDeg: number;
  spanDeg: number;
}

export function computeAngleSweep(
  scale: number,
  offset: number,
  inputSpan = 180,
  minClamp?: number,
  maxClamp?: number,
): AngleSweepSpec {
  const clamp = (v: number) => {
    let out = v;
    if (minClamp !== undefined && out < minClamp) out = minClamp;
    if (maxClamp !== undefined && out > maxClamp) out = maxClamp;
    return Number(out.toFixed(2));
  };
  const startDeg = clamp(offset);
  const endDeg = clamp(inputSpan * scale + offset);
  const restDeg = clamp(inputSpan * 0.5 * scale + offset);
  return {
    startDeg,
    endDeg,
    restDeg,
    spanDeg: Number(Math.abs(endDeg - startDeg).toFixed(2)),
  };
}

/** Convert user-friendly start/end degrees back to Thinkcraft binding scale + offset. */
export function angleParamsFromLimits(
  startDeg: number,
  endDeg: number,
  inputSpan = 180,
): { scale: number; offset: number } {
  const span = Math.max(1e-6, inputSpan);
  const offset = Number(startDeg.toFixed(2));
  const scale = Number(((endDeg - startDeg) / span).toFixed(4));
  return { scale, offset };
}

/** Compute an orthogonal reference vector perpendicular to `axis` in the object's rest frame. */
export function computeProtractorBasis(
  axisWorld: THREE.Vector3,
  pivotWorld: THREE.Vector3,
  objectCenterWorld: THREE.Vector3,
  restQuat: THREE.Quaternion,
): { refDir: THREE.Vector3; bitangent: THREE.Vector3 } {
  const axis = axisWorld.clone().normalize();
  const arm = objectCenterWorld.clone().sub(pivotWorld);
  arm.addScaledVector(axis, -arm.dot(axis));
  let refDir: THREE.Vector3;
  if (arm.lengthSq() > 1) {
    refDir = arm.normalize();
  } else {
    const candidate = Math.abs(axis.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(restQuat))) < 0.9
      ? new THREE.Vector3(1, 0, 0).applyQuaternion(restQuat)
      : new THREE.Vector3(0, 1, 0).applyQuaternion(restQuat);
    refDir = candidate.addScaledVector(axis, -candidate.dot(axis)).normalize();
  }
  const bitangent = new THREE.Vector3().crossVectors(axis, refDir).normalize();
  return { refDir, bitangent };
}

/** Project a signed angle in degrees around `axisWorld` relative to `refDirWorld` from a pointer ray. */
export function angleDegFromPointerRay(
  ray: THREE.Ray,
  pivotWorld: THREE.Vector3,
  axisWorld: THREE.Vector3,
  refDirWorld: THREE.Vector3,
): number | null {
  const axis = axisWorld.clone().normalize();
  const denom = Math.abs(ray.direction.dot(axis));
  if (denom < 0.08) return null;
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(axis, pivotWorld);
  const hit = ray.intersectPlane(plane, new THREE.Vector3());
  if (!hit) return null;
  const v = hit.sub(pivotWorld);
  v.addScaledVector(axis, -v.dot(axis));
  if (v.lengthSq() < 1e-4) return null;
  v.normalize();
  const ref = refDirWorld.clone().normalize();
  const bitangent = new THREE.Vector3().crossVectors(axis, ref).normalize();
  return THREE.MathUtils.radToDeg(Math.atan2(v.dot(bitangent), v.dot(ref)));
}

/** Project signed distance along an axis ray from a pointer ray (used for linear slider stroke & sensor range handles). */
export function distanceAlongAxisFromRay(
  ray: THREE.Ray,
  originWorld: THREE.Vector3,
  dirWorld: THREE.Vector3,
): number | null {
  const dir = dirWorld.clone().normalize();
  const parallel = ray.direction.dot(dir);
  const divisor = 1 - parallel * parallel;
  if (divisor < 0.015) return null;
  const rel = ray.origin.clone().sub(originWorld);
  return (rel.dot(dir) - rel.dot(ray.direction) * parallel) / divisor;
}

/** Detect natural mechanical mount links (e.g. a hinged diverter arm directly beneath a servo housing). */
export function inferMountLinks(scene: SceneDoc): WorldOverlayLink[] {
  const links: WorldOverlayLink[] = [];
  for (const obj of scene.objects) {
    if (obj.hidden || obj.role === "hole") continue;
    if (obj.parentId && scene.objects.some((p) => p.id === obj.parentId && !p.hidden)) {
      links.push({
        id: `mount:parent:${obj.id}`,
        fromObjectId: obj.parentId,
        toObjectId: obj.id,
        kind: "mount",
      });
    }
    if (!obj.joint?.pivot) continue;
    const pivotWorld: Vec3 = [
      obj.transform.position[0] + obj.joint.pivot[0],
      obj.transform.position[1] + obj.joint.pivot[1],
      obj.transform.position[2] + obj.joint.pivot[2],
    ];
    let best: { id: string; dist: number } | null = null;
    for (const other of scene.objects) {
      if (other.id === obj.id || other.hidden || other.role === "hole" || other.physics.body === "dynamic") continue;
      const xyDist = Math.hypot(
        other.transform.position[0] - pivotWorld[0],
        other.transform.position[1] - pivotWorld[1],
      );
      if (xyDist > 12) continue;
      const zDist = Math.abs(other.transform.position[2] - pivotWorld[2]);
      if (zDist < 5 || zDist > 90) continue;
      if (!best || zDist < best.dist) best = { id: other.id, dist: zDist };
    }
    if (best) {
      links.push({
        id: `mount:joint:${obj.id}:${best.id}`,
        fromObjectId: best.id,
        toObjectId: obj.id,
        kind: "mount",
        label: "Shaft",
      });
    }
  }
  return links;
}

function fmtDeg(deg: number): string {
  const r = Math.round(deg);
  return `${r > 0 ? "+" : ""}${r}°`;
}

function fmtMm(mm: number): string {
  const r = Math.round(mm * 10) / 10;
  return `${r} mm`;
}

function eulerQuat(deg: Vec3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(deg[0]),
      THREE.MathUtils.degToRad(deg[1]),
      THREE.MathUtils.degToRad(deg[2]),
      "XYZ",
    ),
  );
}

function localAxisDir(axis: 0 | 1 | 2, quat: THREE.Quaternion): THREE.Vector3 {
  return new THREE.Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0).applyQuaternion(quat).normalize();
}

function quatFromZTo(dir: THREE.Vector3): THREE.Quaternion {
  const n = dir.clone().normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
}

function quatFromYTo(dir: THREE.Vector3): THREE.Quaternion {
  const n = dir.clone().normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
}

/**
 * Manages the Three.js 3D gizmos for sensors, connectors, and relationship links.
 * Rebuilds lightweight geometry on demand and computes projected HUD badges/handles each frame.
 */
export class WorldOverlayManager {
  public readonly group = new THREE.Group();
  private items: WorldOverlayItem[] = [];
  private links: WorldOverlayLink[] = [];
  private trackedObjectIds = new Set<string>();
  private options: WorldOverlayOptions = { ...DEFAULT_OVERLAY_OPTIONS };
  private raycaster = new THREE.Raycaster();
  private revision = 0;
  private lastPayloadKey = "";
  private lastGeomKey = "";
  private lastBuildSignature = "";
  private animatedBeads: { mesh: THREE.Mesh; curve: THREE.QuadraticBezierCurve3 }[] = [];
  private lastProjection: OverlayFrameProjection = { badges: [], handles: [], readouts: [] };
  private activePreview: { itemId: string; startDeg?: number; endDeg?: number; strokeMm?: number; rangeMm?: number; pivot?: Vec3 } | null = null;

  constructor() {
    this.group.name = "__rakit_visual_overlays";
    this.group.renderOrder = 8;
  }

  private computeGeomKey(items: readonly WorldOverlayItem[], links: readonly WorldOverlayLink[]): string {
    return JSON.stringify([
      items.map((it) => [
        it.id,
        it.objectId,
        it.kind,
        it.sensorKind,
        it.axis,
        it.rangeMm,
        it.angleStartDeg,
        it.angleEndDeg,
        it.angleCurrentDeg !== undefined ? Math.round(it.angleCurrentDeg / 2) * 2 : undefined,
        it.continuous,
        it.strokeMm,
        it.speedMmS,
        it.pivot,
        it.active ? 1 : 0,
        it.liveColor ?? "",
      ]),
      links.map((l) => [l.id, l.fromObjectId, l.toObjectId, l.kind, l.active ? 1 : 0]),
    ]);
  }

  setOverlays(items: readonly WorldOverlayItem[], links: readonly WorldOverlayLink[]): void {
    const key = JSON.stringify([items, links]);
    if (key === this.lastPayloadKey) return;
    this.lastPayloadKey = key;
    this.items = [...items];
    this.links = [...links];
    this.trackedObjectIds = new Set(items.map((it) => it.objectId));

    const geomKey = this.computeGeomKey(items, links);
    if (geomKey !== this.lastGeomKey) {
      this.lastGeomKey = geomKey;
      this.revision++;
      this.lastBuildSignature = "";
      return;
    }

    // Only text/live readout changed (e.g. "120.1 g" -> "120.2 g"): patch badges in-place with ZERO 3D geometry rebuild!
    const byId = new Map(items.map((it) => [it.id, it]));
    for (const b of this.lastProjection.badges) {
      const it = byId.get(b.id);
      if (!it) continue;
      if (it.liveText !== undefined) {
        if (it.kind === "connector-axle" && !it.continuous) {
          const s = it.angleStartDeg ?? -90;
          const e = it.angleEndDeg ?? 90;
          b.detail = `${it.liveText} (${fmtDeg(s)}..${fmtDeg(e)})`;
        } else {
          b.detail = it.liveText;
        }
      }
      if (it.liveColor !== undefined) b.liveColor = it.liveColor;
      b.active = Boolean(it.active);
    }
  }

  tracksObject(objectId: string): boolean {
    return this.trackedObjectIds.has(objectId);
  }

  setOptions(patch: Partial<WorldOverlayOptions>): void {
    this.options = { ...this.options, ...patch };
    this.group.visible = this.options.visible;
    this.revision++;
    this.lastBuildSignature = "";
  }

  getOptions(): WorldOverlayOptions {
    return { ...this.options };
  }

  setPreview(preview: typeof this.activePreview): void {
    this.activePreview = preview;
    this.revision++;
    this.lastBuildSignature = "";
  }

  invalidate(): void {
    this.revision++;
    this.lastBuildSignature = "";
  }

  private clearChildren(): void {
    this.animatedBeads = [];
    while (this.group.children.length > 0) {
      const child = this.group.children[0]!;
      this.group.remove(child);
      disposeObject3D(child);
    }
  }

  dispose(): void {
    this.clearChildren();
  }

  /**
   * Synchronize 3D gizmos and return projected HUD badges, angle/range/stroke/pivot handles, and callouts.
   */
  update(params: {
    scene: SceneDoc;
    entries: Map<string, OverlayEntryRef>;
    runtimeStates: Map<string, ObjectRuntimeState>;
    selectedIds: readonly string[];
    tokens: WorldThemeTokens;
    canEdit: boolean;
    physicsRunning: boolean;
    nowMs: number;
  }): OverlayFrameProjection {
    const { scene, entries, runtimeStates, selectedIds, tokens, canEdit, physicsRunning, nowMs } = params;
    if (!this.options.visible) {
      if (this.group.children.length > 0) this.clearChildren();
      this.lastBuildSignature = "hidden";
      this.lastProjection = { badges: [], handles: [], readouts: [] };
      return this.lastProjection;
    }

    // Reuse cached 3D gizmos & anchors while orbiting OR running physics; animate signal beads in-place with zero allocations!
    const sig = `${this.revision}|${selectedIds.join(",")}|${tokens.isLight ? 1 : 0}|${canEdit ? 1 : 0}|${physicsRunning ? 1 : 0}`;
    if (sig === this.lastBuildSignature) {
      if (physicsRunning && this.animatedBeads.length > 0) {
        const phase = (nowMs % 1600) / 1600;
        for (const b of this.animatedBeads) b.mesh.position.copy(b.curve.getPoint(phase));
      }
      return this.lastProjection;
    }
    this.lastBuildSignature = sig;
    const projection: OverlayFrameProjection = { badges: [], handles: [], readouts: [] };

    const objMap = new Map(scene.objects.map((o) => [o.id, o]));
    const selectedSet = new Set(selectedIds);
    const pickableMeshes: { id: string; mesh: THREE.Mesh; obj: SceneObject }[] = [];
    for (const obj of scene.objects) {
      if (obj.hidden || obj.role === "hole") continue;
      const entry = entries.get(obj.id);
      if (!entry || !entry.pivot.visible) continue;
      entry.pivot.updateWorldMatrix(true, true);
      pickableMeshes.push({ id: obj.id, mesh: entry.mesh, obj });
    }

    const getCenterAndSize = (obj: SceneObject, entry: OverlayEntryRef) => {
      const geo = entry.mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const box = geo.boundingBox!;
      const centerLocal = box.getCenter(new THREE.Vector3()).multiply(entry.mesh.scale).add(entry.mesh.position);
      const centerWorld = centerLocal.clone().applyQuaternion(entry.pivot.quaternion).add(entry.pivot.position);
      const size = box.getSize(new THREE.Vector3()).multiply(
        new THREE.Vector3(Math.abs(entry.mesh.scale.x), Math.abs(entry.mesh.scale.y), Math.abs(entry.mesh.scale.z)),
      );
      const worldBox = new THREE.Box3().setFromObject(entry.mesh);
      return { centerWorld, size, worldBox };
    };

    const getPivotWorld = (obj: SceneObject, entry: OverlayEntryRef, centerWorld: THREE.Vector3, pivotOverride?: Vec3): THREE.Vector3 => {
      const pv = pivotOverride ?? obj.joint?.pivot;
      if (pv) {
        if (obj.joint?.pivot && !pivotOverride) return entry.pivot.position.clone();
        return new THREE.Vector3(
          obj.transform.position[0] + pv[0],
          obj.transform.position[1] + pv[1],
          obj.transform.position[2] + pv[2],
        );
      }
      return centerWorld.clone();
    };

    // Rebuild 3D geometry cleanly each time transforms, selection, runtime, or preview change.
    this.clearChildren();

    const sensorColor = tokens.isLight ? "#0f766e" : "#4ee3cf";
    const laserColor = "#ff4d4f";
    const laserHitColor = "#ffd166";
    const connectorColor = "#f59e0b"; // Tinkercad Sim Lab warm orange/amber
    const connectorAccent = "#38bdf8"; // Tinkercad cyan collar ring
    const connectorSelected = "#fb923c";
    const linkColor = tokens.isLight ? "#4d7c74" : "#8fcecc";
    const linkSharedColor = tokens.accent;

    const anchorByObject = new Map<string, THREE.Vector3>();
    const pulsePhase = physicsRunning ? (nowMs * 0.0014) % 1 : 0;

    for (const rawItem of this.items) {
      const isSensor = rawItem.kind.startsWith("sensor-");
      const isConnector = rawItem.kind.startsWith("connector-");
      if (isSensor && !this.options.sensors) continue;
      if (isConnector && !this.options.connectors) continue;
      if (rawItem.kind === "indicator" && !this.options.links && !this.options.connectors) continue;

      const obj = objMap.get(rawItem.objectId);
      const entry = entries.get(rawItem.objectId);
      if (!obj || !entry || obj.hidden) continue;

      const pv = this.activePreview?.itemId === rawItem.id ? this.activePreview : null;
      const item: WorldOverlayItem = pv
        ? {
            ...rawItem,
            ...(pv.startDeg !== undefined ? { angleStartDeg: pv.startDeg } : {}),
            ...(pv.endDeg !== undefined ? { angleEndDeg: pv.endDeg } : {}),
            ...(pv.strokeMm !== undefined ? { strokeMm: pv.strokeMm } : {}),
            ...(pv.rangeMm !== undefined ? { rangeMm: pv.rangeMm } : {}),
            ...(pv.pivot !== undefined ? { pivot: pv.pivot } : {}),
          }
        : rawItem;

      const selected = selectedSet.has(obj.id);
      const { centerWorld, size, worldBox } = getCenterAndSize(obj, entry);
      const restQuat = eulerQuat(obj.transform.rotationDeg);
      const liveQuat = entry.pivot.quaternion.clone();
      const topAnchor = new THREE.Vector3(centerWorld.x, centerWorld.y, worldBox.max.z);
      anchorByObject.set(obj.id, centerWorld.clone());

      // ---------- 1. RAY / LASER / LINE SENSORS ----------
      if (item.kind === "sensor-ray") {
        const isLine = item.sensorKind === "line";
        const isUltrasonic = item.sensorKind === "distance";
        const axisCode = isLine ? -2 : (item.axis ?? 0);
        const localDir = new THREE.Vector3(...rayAxisToLocalVec(axisCode));
        const worldDir = isLine ? new THREE.Vector3(0, 0, -1) : localDir.clone().applyQuaternion(liveQuat).normalize();
        const maxRange = Math.max(10, item.rangeMm ?? (isUltrasonic ? 4000 : isLine ? 140 : 100));

        // Real-time 3D raycast against all other solid meshes (works both idle and while running!)
        this.raycaster.set(centerWorld, worldDir);
        this.raycaster.near = 0.5;
        this.raycaster.far = maxRange;
        const others = pickableMeshes.filter((p) => p.id !== obj.id).map((p) => p.mesh);
        const hits = this.raycaster.intersectObjects(others, false);
        const hit = hits[0];
        const visualCap = isUltrasonic && item.rangeMm === undefined ? 200 : maxRange;
        const beamLength = hit ? hit.distance : Math.min(maxRange, visualCap);
        const endPoint = centerWorld.clone().addScaledVector(worldDir, beamLength);

        const beamHex = isUltrasonic ? (hit ? "#38e8d8" : "#56c7e8") : isLine ? "#f472b6" : laserColor;
        const hitHex = hit ? (isUltrasonic ? "#4ee3cf" : laserHitColor) : beamHex;

        // Emitter collar / lens ring on the sensor face
        const emitter = this.buildSensorEmitter(centerWorld, worldDir, beamHex, selected);
        this.group.add(emitter);

        // Luminous core beam + translucent outer sheath (laser / ultrasonic cone)
        const beamGroup = new THREE.Group();
        const coreRadius = selected ? 1.05 : 0.75;
        const coreGeo = new THREE.CylinderGeometry(coreRadius, coreRadius, beamLength, 10, 1, true);
        const coreMat = new THREE.MeshBasicMaterial({
          color: beamHex,
          transparent: true,
          opacity: hit ? 0.94 : 0.78,
          depthWrite: false,
        });
        const coreMesh = new THREE.Mesh(coreGeo, coreMat);
        coreMesh.position.copy(centerWorld).addScaledVector(worldDir, beamLength * 0.5);
        coreMesh.quaternion.copy(quatFromYTo(worldDir));
        beamGroup.add(coreMesh);

        // Outer translucent cone (ultrasonic acoustic wave / laser halo)
        const endRadius = isUltrasonic ? Math.min(26, Math.max(4, beamLength * 0.12)) : isLine ? 4.5 : 2.6;
        const coneGeo = new THREE.CylinderGeometry(endRadius, 2.2, beamLength, 16, 1, true);
        const coneMat = new THREE.MeshBasicMaterial({
          color: beamHex,
          transparent: true,
          opacity: selected ? 0.2 : 0.12,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const coneMesh = new THREE.Mesh(coneGeo, coneMat);
        coneMesh.position.copy(coreMesh.position);
        coneMesh.quaternion.copy(coreMesh.quaternion);
        beamGroup.add(coneMesh);

        // Acoustic wave rings for HC-SR04 or pulse ring along laser
        const ringCount = isUltrasonic ? 3 : 1;
        for (let i = 1; i <= ringCount; i++) {
          const frac = ((i / (ringCount + 1)) + (physicsRunning ? pulsePhase : 0)) % 1;
          const dist = Math.max(8, beamLength * frac);
          const rad = isUltrasonic ? 2.2 + (endRadius - 2.2) * (dist / Math.max(1, beamLength)) : 3.2;
          const rMesh = new THREE.Mesh(
            new THREE.TorusGeometry(rad, 0.42, 8, 24),
            new THREE.MeshBasicMaterial({ color: beamHex, transparent: true, opacity: 0.55, depthWrite: false }),
          );
          rMesh.position.copy(centerWorld).addScaledVector(worldDir, dist);
          rMesh.quaternion.copy(quatFromZTo(worldDir));
          beamGroup.add(rMesh);
        }

        // Hit target sphere + crosshair ring when the beam strikes a surface
        if (hit) {
          const dot = new THREE.Mesh(
            new THREE.SphereGeometry(selected ? 3.2 : 2.5, 14, 14),
            new THREE.MeshBasicMaterial({ color: hitHex }),
          );
          dot.position.copy(endPoint);
          beamGroup.add(dot);

          const halo = new THREE.Mesh(
            new THREE.TorusGeometry(5.5, 0.55, 8, 24),
            new THREE.MeshBasicMaterial({ color: hitHex, transparent: true, opacity: 0.85, depthWrite: false }),
          );
          halo.position.copy(endPoint);
          halo.quaternion.copy(quatFromZTo(worldDir));
          beamGroup.add(halo);
        } else {
          // Arrow tip showing beam direction when nothing is hit
          const tip = new THREE.Mesh(
            new THREE.ConeGeometry(2.6, 7.5, 12),
            new THREE.MeshBasicMaterial({ color: beamHex, transparent: true, opacity: 0.85 }),
          );
          tip.position.copy(endPoint);
          tip.quaternion.copy(quatFromYTo(worldDir));
          beamGroup.add(tip);
        }

        this.group.add(beamGroup);

        const distText = hit
          ? (isUltrasonic ? `${(hit.distance / 10).toFixed(1)} cm` : `${Math.round(hit.distance)} mm HIT`)
          : (isUltrasonic ? `${Math.round(maxRange / 10)} cm max` : `${Math.round(maxRange)} mm`);

        projection.readouts.push({
          id: `${item.id}:beam`,
          anchor: hit ? endPoint.clone().add(new THREE.Vector3(0, 0, 8)) : endPoint.clone(),
          text: item.liveText ?? distText,
          tone: hit ? "hit" : "sensor",
          color: tokens.isLight ? (hit ? "#0f766e" : "#155e75") : (hit ? hitHex : beamHex),
        });

        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId}${item.pin ? ` · ${item.pin}` : ""}` : obj.name,
          detail: item.liveText ?? `${rayAxisLabel(axisCode)} · ${distText}`,
          category: "sensor",
          anchor: topAnchor,
          selected,
          active: Boolean(hit) || Boolean(item.active),
        });

        // Interactive Range handle & Direction-cycle chip when selected
        if (selected && canEdit && item.bindingIndex !== undefined) {
          // Keep default 4000 mm ultrasonic range handle reachable just beyond the visible beam tip
          const handleDist =
            isUltrasonic && item.rangeMm === undefined
              ? hit
                ? Math.min(maxRange, Math.max(40, beamLength + 24))
                : Math.min(maxRange, visualCap)
              : Math.min(maxRange, visualCap);
          const handleAnchor = centerWorld.clone().addScaledVector(worldDir, handleDist);
          projection.handles.push({
            kind: "range",
            itemId: item.id,
            objectId: obj.id,
            bindingIndex: item.bindingIndex,
            originWorld: centerWorld.clone(),
            dirWorld: worldDir.clone(),
            anchor: handleAnchor,
            rangeMm: maxRange,
            maxRangeMm: isUltrasonic ? 4000 : 600,
            label: `Range ${Math.round(maxRange)} mm`,
          });
          if (!isLine) {
            projection.handles.push({
              kind: "axis-cycle",
              itemId: item.id,
              objectId: obj.id,
              bindingIndex: item.bindingIndex,
              anchor: centerWorld.clone().addScaledVector(worldDir, Math.min(28, Math.max(16, beamLength * 0.35))),
              axis: axisCode,
              label: `Dir ${rayAxisLabel(axisCode)}`,
            });
          }
        }
        continue;
      }

      // ---------- 2. COLOR SENSOR (TCS3200) ----------
      if (item.kind === "sensor-color") {
        const rangeMm = Math.max(15, item.rangeMm ?? 140);
        const startZ = obj.transform.position[2];
        const downDir = new THREE.Vector3(0, 0, -1);
        const origin = new THREE.Vector3(centerWorld.x, centerWorld.y, startZ);

        // Raycast downward to find the first surface / tomato under the color sensor
        // During live physics, Rapier already provides item.liveColor — skip expensive Three.js mesh raycasts per frame!
        let hit: THREE.Intersection | undefined;
        if (!physicsRunning) {
          this.raycaster.set(origin, downDir);
          this.raycaster.near = 0.5;
          this.raycaster.far = rangeMm;
          const others = pickableMeshes.filter((p) => p.id !== obj.id).map((p) => p.mesh);
          hit = this.raycaster.intersectObjects(others, false)[0];
        }
        const beamH = hit ? hit.distance : Math.min(rangeMm, Math.max(20, startZ));
        const endPt = origin.clone().addScaledVector(downDir, beamH);

        const detectedColor =
          item.liveColor && item.liveColor !== "#000000"
            ? item.liveColor
            : hit
              ? pickableMeshes.find((p) => p.mesh === hit.object)?.obj.color
              : undefined;
        const tint = detectedColor ?? sensorColor;

        // Downward optical scanning frustum (tapered 4-sided cone) + 4 corner laser rays + scan spot
        const topW = Math.max(8, Math.min(size.x * 0.5, 22));
        const botW = Math.max(18, Math.min(size.x, 42));
        const beamD = Math.max(18, Math.min(size.y * 0.55, 42));
        const frustum = new THREE.Mesh(
          new THREE.CylinderGeometry(topW * 0.55, botW * 0.65, Math.max(4, beamH), 4, 1, true),
          new THREE.MeshBasicMaterial({
            color: tint,
            transparent: true,
            opacity: selected ? 0.28 : 0.18,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        frustum.position.set(origin.x, origin.y, origin.z - beamH * 0.5);
        frustum.rotation.x = Math.PI / 2;
        frustum.rotation.y = Math.PI / 4;
        this.group.add(frustum);

        // 4 corner optical rays + central laser shaft (real 3D cylinders so WebGL never thins them to 1px)
        const rayMat = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: selected ? 0.92 : 0.72, depthWrite: false });
        const centerShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, Math.max(2, beamH), 10), rayMat);
        centerShaft.position.set(origin.x, origin.y, origin.z - beamH * 0.5);
        centerShaft.rotation.x = Math.PI / 2;
        this.group.add(centerShaft);

        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const p0 = new THREE.Vector3(origin.x + sx * topW * 0.35, origin.y + sy * topW * 0.35, origin.z);
          const p1 = new THREE.Vector3(origin.x + sx * botW * 0.45, origin.y + sy * beamD * 0.45, endPt.z);
          this.group.add(this.buildSegmentCylinder(p0, p1, 0.48, tint, selected ? 0.78 : 0.48));
        }

        // Target scan rings on the surface below
        const spot = new THREE.Mesh(
          new THREE.TorusGeometry(8.5, 1.05, 10, 28),
          new THREE.MeshBasicMaterial({ color: tint }),
        );
        spot.position.copy(endPt).add(new THREE.Vector3(0, 0, 0.6));
        this.group.add(spot);

        const innerDot = new THREE.Mesh(
          new THREE.CircleGeometry(3.2, 18),
          new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.75, side: THREE.DoubleSide }),
        );
        innerDot.position.copy(endPt).add(new THREE.Vector3(0, 0, 0.7));
        this.group.add(innerDot);

        const emitter = this.buildSensorEmitter(origin, downDir, tint, selected);
        this.group.add(emitter);

        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId}${item.pin ? ` · ${item.pin}` : ""}` : "Color sensor",
          detail: item.liveText ?? (detectedColor ? `RGB ${detectedColor.toUpperCase()}` : `${Math.round(rangeMm)} mm`),
          liveColor: detectedColor,
          category: "sensor",
          anchor: topAnchor,
          selected,
          active: Boolean(detectedColor && detectedColor !== "#000000"),
        });

        if (selected && canEdit && item.bindingIndex !== undefined) {
          projection.handles.push({
            kind: "range",
            itemId: item.id,
            objectId: obj.id,
            bindingIndex: item.bindingIndex,
            originWorld: origin.clone(),
            dirWorld: downDir.clone(),
            anchor: origin.clone().addScaledVector(downDir, Math.min(rangeMm, Math.max(20, startZ))),
            rangeMm,
            maxRangeMm: 350,
            label: `Scan ${Math.round(rangeMm)} mm`,
          });
        }
        continue;
      }

      // ---------- 3. CONTACT / MASS / FORCE SENSORS (HX711, FSR) ----------
      if (item.kind === "sensor-contact") {
        const padHex = item.active ? "#5eead4" : sensorColor;
        const padGroup = new THREE.Group();
        padGroup.position.copy(centerWorld);
        padGroup.quaternion.copy(liveQuat);

        // Luminous 3D perimeter frame on top sensing surface
        const padW = Math.max(8, size.x + 2);
        const padD = Math.max(8, size.y + 2);
        const topZ = size.z * 0.5 + 0.8;
        const corners = [
          new THREE.Vector3(-padW / 2, -padD / 2, topZ),
          new THREE.Vector3(padW / 2, -padD / 2, topZ),
          new THREE.Vector3(padW / 2, padD / 2, topZ),
          new THREE.Vector3(-padW / 2, padD / 2, topZ),
        ];
        const barR = selected || item.active ? 1.05 : 0.75;
        for (let i = 0; i < 4; i++) {
          padGroup.add(this.buildSegmentCylinder(corners[i]!, corners[(i + 1) % 4]!, barR, padHex, selected || item.active ? 0.95 : 0.78));
        }

        const padGlow = new THREE.Mesh(
          new THREE.PlaneGeometry(padW, padD),
          new THREE.MeshBasicMaterial({ color: padHex, transparent: true, opacity: item.active ? 0.3 : 0.16, side: THREE.DoubleSide, depthWrite: false }),
        );
        padGlow.position.z = topZ;
        padGroup.add(padGlow);

        // Downward force arrow showing load sensing direction
        const arrowLen = Math.min(22, Math.max(14, size.x * 0.42));
        const arrow = this.buildArrow3D(
          new THREE.Vector3(0, 0, topZ + arrowLen + 2),
          new THREE.Vector3(0, 0, topZ + 1),
          padHex,
          1.15,
          3.4,
        );
        padGroup.add(arrow);
        this.group.add(padGroup);

        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId}${item.pin ? ` · ${item.pin}` : ""}` : "Load cell",
          detail: item.liveText ?? (item.sensorKind === "force" ? "Force (N)" : "Load (g)"),
          category: "sensor",
          anchor: topAnchor,
          selected,
          active: Boolean(item.active),
        });
        continue;
      }

      // ---------- 4. ZONE / FIELD SENSORS (PIR, REED, HALL, MQ-2 GAS) ----------
      if (item.kind === "sensor-zone") {
        const isMagnetSensor = item.sensorKind === "magnet";
        const isGasSensor = item.sensorKind === "gas";
        const rangeMm = Math.max(8, item.rangeMm ?? (isMagnetSensor ? 40 : isGasSensor ? 75 : 50));
        const zoneHex = isGasSensor
          ? (item.active ? "#ef4444" : "#84cc16")
          : (item.active ? "#fbbf24" : isMagnetSensor ? "#c084fc" : "#38bdf8");

        if (isGasSensor) {
          // Volumetric gas sensing dome & sniffing rings around MQ-2 sensor hood
          const ringMat = new THREE.MeshBasicMaterial({
            color: zoneHex,
            transparent: true,
            opacity: selected || item.active ? 0.85 : 0.5,
            depthWrite: false,
          });
          const outerRing = new THREE.Mesh(new THREE.TorusGeometry(rangeMm * 0.62, selected ? 0.85 : 0.55, 8, 36), ringMat);
          outerRing.position.set(centerWorld.x, centerWorld.y, centerWorld.z - Math.min(28, rangeMm * 0.36));
          const midRing = new THREE.Mesh(new THREE.TorusGeometry(rangeMm * 0.38, selected ? 0.7 : 0.45, 8, 32), ringMat.clone());
          midRing.position.set(centerWorld.x, centerWorld.y, centerWorld.z - Math.min(14, rangeMm * 0.18));
          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(rangeMm * 0.65, 20, 14, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58),
            new THREE.MeshBasicMaterial({
              color: zoneHex,
              transparent: true,
              opacity: item.active ? 0.24 : selected ? 0.14 : 0.08,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
          dome.position.copy(centerWorld);
          dome.rotation.x = Math.PI / 2;
          this.group.add(outerRing, midRing, dome);
        } else if (isMagnetSensor) {
          // 3 orthogonal magnetic field rings around the sensor center
          const ringGeo = new THREE.TorusGeometry(rangeMm, selected ? 0.7 : 0.45, 8, 40);
          const ringMat = new THREE.MeshBasicMaterial({ color: zoneHex, transparent: true, opacity: selected || item.active ? 0.8 : 0.45, depthWrite: false });
          const rXY = new THREE.Mesh(ringGeo, ringMat);
          rXY.position.copy(centerWorld);
          const rXZ = new THREE.Mesh(ringGeo, ringMat.clone());
          rXZ.position.copy(centerWorld);
          rXZ.rotation.x = Math.PI / 2;
          this.group.add(rXY, rXZ);

          // Draw dashed link to any magnet object in the scene
          for (const other of scene.objects) {
            if (other.id === obj.id || other.hidden || !isMagnet(other)) continue;
            const otherEntry = entries.get(other.id);
            if (!otherEntry) continue;
            const otherCenter = getCenterAndSize(other, otherEntry).centerWorld;
            const inRange = otherCenter.distanceTo(centerWorld) <= rangeMm;
            const l = this.buildDashedLine(centerWorld, otherCenter, inRange ? "#fbbf24" : zoneHex, 3, 2);
            this.group.add(l);
          }
        } else {
          // PIR padded bounding box
          const boxGeo = new THREE.BoxGeometry(size.x + rangeMm * 2, size.y + rangeMm * 2, size.z + rangeMm * 2);
          const wire = new THREE.LineSegments(
            new THREE.EdgesGeometry(boxGeo),
            new THREE.LineBasicMaterial({ color: zoneHex, transparent: true, opacity: selected || item.active ? 0.85 : 0.45 }),
          );
          wire.position.copy(centerWorld);
          wire.quaternion.copy(liveQuat);
          this.group.add(wire);

          const fill = new THREE.Mesh(
            boxGeo,
            new THREE.MeshBasicMaterial({ color: zoneHex, transparent: true, opacity: item.active ? 0.14 : 0.05, depthWrite: false }),
          );
          fill.position.copy(centerWorld);
          fill.quaternion.copy(liveQuat);
          this.group.add(fill);
        }

        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId}${item.pin ? ` · ${item.pin}` : ""}` : obj.name,
          detail: item.liveText ?? `Zone ${Math.round(rangeMm)} mm`,
          category: "sensor",
          anchor: topAnchor,
          selected,
          active: Boolean(item.active),
        });

        if (selected && canEdit && item.bindingIndex !== undefined) {
          const dir = new THREE.Vector3(1, 0, 0).applyQuaternion(liveQuat).normalize();
          const offsetFromCenter = isMagnetSensor ? rangeMm : isGasSensor ? rangeMm * 0.62 : size.x * 0.5 + rangeMm;
          projection.handles.push({
            kind: "range",
            itemId: item.id,
            objectId: obj.id,
            bindingIndex: item.bindingIndex,
            originWorld: centerWorld.clone().addScaledVector(dir, isMagnetSensor || isGasSensor ? 0 : size.x * 0.5),
            dirWorld: dir,
            anchor: centerWorld.clone().addScaledVector(dir, offsetFromCenter),
            rangeMm,
            maxRangeMm: 400,
            label: `Range ${Math.round(rangeMm)} mm`,
          });
        }
        continue;
      }

      // ---------- 5. ORIENTATION / TILT / ALTITUDE / ENCODER SENSORS ----------
      if (item.kind === "sensor-orient") {
        const len = Math.max(22, Math.max(size.x, size.y, size.z) * 0.85);
        if (item.sensorKind === "tilt") {
          const thresh = Math.max(2, Math.min(88, item.thresholdDeg ?? 30));
          const rad = Math.tan(THREE.MathUtils.degToRad(thresh)) * len;
          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(rad, len, 24, 1, true),
            new THREE.MeshBasicMaterial({
              color: item.active ? "#f97316" : sensorColor,
              transparent: true,
              opacity: 0.16,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
          cone.position.copy(centerWorld).add(new THREE.Vector3(0, 0, len * 0.5));
          cone.rotation.x = -Math.PI / 2;
          this.group.add(cone);

          const upLocal = new THREE.Vector3(0, 0, 1).applyQuaternion(liveQuat);
          this.group.add(this.buildArrow3D(centerWorld, centerWorld.clone().addScaledVector(upLocal, len * 1.1), item.active ? "#f97316" : "#4ee3cf", 0.7, 2.4));
        } else if (item.sensorKind === "barometer") {
          const ground = new THREE.Vector3(centerWorld.x, centerWorld.y, 0);
          this.group.add(this.buildDashedLine(ground, centerWorld, sensorColor, 3, 2));
        } else if (item.sensorKind === "encoder") {
          const axisIdx = jointAxisIndex(item.axis ?? 2);
          const axisDir = localAxisDir(axisIdx, liveQuat);
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(Math.max(14, Math.max(size.x, size.y) * 0.65), 0.75, 8, 32),
            new THREE.MeshBasicMaterial({ color: sensorColor, transparent: true, opacity: 0.85 }),
          );
          ring.position.copy(centerWorld);
          ring.quaternion.copy(quatFromZTo(axisDir));
          this.group.add(ring);
        } else {
          // MPU6050 local XYZ axis triad
          const colors = ["#eb7d65", "#99d9b1", "#8fcecc"] as const;
          for (let a = 0; a < 3; a++) {
            const d = localAxisDir(a as 0 | 1 | 2, liveQuat);
            this.group.add(this.buildArrow3D(centerWorld, centerWorld.clone().addScaledVector(d, len), colors[a]!, 0.7, 2.2));
          }
        }

        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId}${item.pin ? ` · ${item.pin}` : ""}` : obj.name,
          detail: item.liveText ?? (item.sensorKind === "tilt" ? `Tilt > ${item.thresholdDeg ?? 30}°` : item.sensorKind?.toUpperCase()),
          category: "sensor",
          anchor: topAnchor,
          selected,
          active: Boolean(item.active),
        });
        continue;
      }

      // ---------- 6. AXLE / HINGE / SERVO CONNECTOR (TINKERCAD SIM LAB STYLE!) ----------
      if (item.kind === "connector-axle") {
        const axisIdx = jointAxisIndex(item.axis ?? obj.joint?.axis ?? 2);
        const pivotWorld = getPivotWorld(obj, entry, centerWorld, item.pivot);
        const axisWorld = localAxisDir(axisIdx, restQuat);
        const shaftLen = Math.max(24, size.getComponent(axisIdx) + 18);
        const hubRadius = Math.max(6.5, Math.min(12, Math.min(size.x, size.y, size.z) * 0.45 + 4));

        // 6a. Tinkercad-style machined Axle Connector Hub + Shaft Pin + Collar Rings
        const axleGroup = this.buildAxleHub3D(
          pivotWorld,
          axisWorld,
          hubRadius,
          shaftLen,
          selected ? connectorSelected : connectorColor,
          connectorAccent,
          selected,
        );
        this.group.add(axleGroup);

        // 6b. 3D Angle Protractor Arc showing exact min/max degrees & live needle!
        const rt = runtimeStates.get(obj.id);
        const currentDeltaDeg =
          item.angleCurrentDeg !== undefined
            ? item.angleCurrentDeg
            : rt?.rotationDeg
              ? rt.rotationDeg[axisIdx]! - obj.transform.rotationDeg[axisIdx]!
              : (item.angleRestDeg ?? 0);

        const startDeg = item.angleStartDeg ?? obj.joint?.limits?.[0] ?? -90;
        const endDeg = item.angleEndDeg ?? obj.joint?.limits?.[1] ?? 90;
        const arcCenter = pivotWorld.clone().addScaledVector(axisWorld, size.getComponent(axisIdx) * 0.5 + 6);
        // Compute reference arm direction in the rest frame (pointing along the arm body from pivot!)
        const restCenter = new THREE.Vector3(
          obj.transform.position[0],
          obj.transform.position[1],
          obj.transform.position[2] + size.z * 0.5,
        );
        const { refDir, bitangent } = computeProtractorBasis(axisWorld, pivotWorld, restCenter, restQuat);
        const armExtent = Math.hypot(restCenter.x - pivotWorld.x, restCenter.y - pivotWorld.y, restCenter.z - pivotWorld.z);
        const arcRadius = Math.max(38, Math.min(82, armExtent > 8 ? armExtent * 1.28 : Math.max(size.x, size.y) * 0.78 + 16));

        const protractor = this.buildAngleProtractor3D({
          center: arcCenter,
          axis: axisWorld,
          refDir,
          bitangent,
          radius: arcRadius,
          startDeg,
          endDeg,
          currentDeg: currentDeltaDeg,
          continuous: Boolean(item.continuous),
          selected,
          color: selected ? connectorSelected : connectorColor,
          accentColor: connectorAccent,
        });
        this.group.add(protractor);

        // Point helper on arc
        const pointOnArc = (deg: number, r = arcRadius) => {
          const rad = THREE.MathUtils.degToRad(deg);
          return arcCenter
            .clone()
            .addScaledVector(refDir, Math.cos(rad) * r)
            .addScaledVector(bitangent, Math.sin(rad) * r);
        };

        // Live angle readout directly at the needle tip (during simulation or when handles aren't crowding the arc)
        if (!item.continuous && (physicsRunning || !selected || !canEdit)) {
          projection.readouts.push({
            id: `${item.id}:angle-live`,
            anchor: pointOnArc(currentDeltaDeg, arcRadius + 12),
            text: `${fmtDeg(currentDeltaDeg)}`,
            tone: "angle",
            color: tokens.isLight ? "#b45309" : (selected ? connectorSelected : connectorColor),
          });
        }

        const rangeSummary = item.continuous
          ? (item.liveText ?? `Spin ${["X", "Y", "Z"][axisIdx]}`)
          : `${fmtDeg(startDeg)}..${fmtDeg(endDeg)}`;

        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId}${item.pin ? ` · ${item.pin}` : ""}` : `Axle · ${["X", "Y", "Z"][axisIdx]}`,
          detail: item.liveText ? `${item.liveText} (${rangeSummary})` : rangeSummary,
          category: "connector",
          anchor: arcCenter.clone().addScaledVector(axisWorld, 12),
          selected,
          active: Boolean(item.active) || Math.abs(currentDeltaDeg) > 0.5,
        });

        // Interactive 3D Angle Limit Handles & Pivot Handle when selected!
        if (selected && canEdit) {
          if (!item.continuous) {
            const inputSpan = item.inputSpan ?? 180;
            projection.handles.push(
              {
                kind: "angle-start",
                itemId: item.id,
                objectId: obj.id,
                bindingIndex: item.bindingIndex,
                source: item.source === "binding" ? "binding" : "joint",
                inputSpan,
                axisIndex: axisIdx,
                pivotWorld: arcCenter.clone(),
                axisWorld: axisWorld.clone(),
                refDirWorld: refDir.clone(),
                radius: arcRadius,
                anchor: pointOnArc(startDeg, arcRadius),
                startDeg,
                endDeg,
                currentDeg: currentDeltaDeg,
                label: `Min ${fmtDeg(startDeg)}`,
              },
              {
                kind: "angle-end",
                itemId: item.id,
                objectId: obj.id,
                bindingIndex: item.bindingIndex,
                source: item.source === "binding" ? "binding" : "joint",
                inputSpan,
                axisIndex: axisIdx,
                pivotWorld: arcCenter.clone(),
                axisWorld: axisWorld.clone(),
                refDirWorld: refDir.clone(),
                radius: arcRadius,
                anchor: pointOnArc(endDeg, arcRadius),
                startDeg,
                endDeg,
                currentDeg: currentDeltaDeg,
                label: `Max ${fmtDeg(endDeg)}`,
              },
            );
          }

          projection.handles.push({
            kind: "pivot",
            itemId: item.id,
            objectId: obj.id,
            anchor: pivotWorld.clone().addScaledVector(axisWorld, shaftLen * 0.52),
            pivot: [...(item.pivot ?? obj.joint?.pivot ?? [0, 0, 0])] as Vec3,
            label: "Pivot",
          });
        }
        continue;
      }

      // ---------- 7. LINEAR / SLIDER / SOLENOID CONNECTOR ----------
      if (item.kind === "connector-slider") {
        const axisIdx = jointAxisIndex(item.axis ?? obj.joint?.axis ?? 2);
        const axisWorld = localAxisDir(axisIdx, restQuat);
        const strokeMm = item.strokeMm ?? -20;
        const origin = new THREE.Vector3(
          obj.transform.position[0],
          obj.transform.position[1],
          obj.transform.position[2] + size.z * 0.5,
        );
        const target = origin.clone().addScaledVector(axisWorld, strokeMm);
        const col = selected ? connectorSelected : connectorColor;

        // Slider collar hub at rest origin
        const hub = new THREE.Mesh(
          new THREE.CylinderGeometry(4.5, 4.5, 5, 16),
          new THREE.MeshBasicMaterial({ color: col }),
        );
        hub.position.copy(origin);
        hub.quaternion.copy(quatFromYTo(axisWorld));
        this.group.add(hub);

        // Travel arrow along stroke vector
        this.group.add(this.buildArrow3D(origin, target, col, selected ? 1.15 : 0.85, 3.6));

        // Dashed ghost box at stroke endpoint
        const ghost = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)),
          new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: selected ? 0.65 : 0.3 }),
        );
        ghost.position.copy(target);
        ghost.quaternion.copy(restQuat);
        this.group.add(ghost);

        projection.readouts.push({
          id: `${item.id}:stroke`,
          anchor: target.clone(),
          text: fmtMm(strokeMm),
          tone: "connector",
          color: tokens.isLight ? "#b45309" : col,
        });

        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId}${item.pin ? ` · ${item.pin}` : ""}` : `Slider · ${["X", "Y", "Z"][axisIdx]}`,
          detail: item.liveText ?? `${["X", "Y", "Z"][axisIdx]} ${fmtMm(strokeMm)}`,
          category: "connector",
          anchor: topAnchor,
          selected,
          active: Boolean(item.active),
        });

        if (selected && canEdit) {
          projection.handles.push({
            kind: "stroke",
            itemId: item.id,
            objectId: obj.id,
            bindingIndex: item.bindingIndex,
            axisIndex: axisIdx,
            originWorld: origin.clone(),
            axisWorld: axisWorld.clone(),
            anchor: target.clone(),
            strokeMm,
            label: `Stroke ${fmtMm(strokeMm)}`,
          });
        }
        continue;
      }

      // ---------- 8. BELT / CONVEYOR ROLLER AXLE CONNECTORS ----------
      if (item.kind === "connector-belt" && obj.kind === "shape" && obj.shape === "conveyor") {
        const layout = conveyorLayout(obj.dimensions, obj.params);
        const speed = item.speedMmS ?? layout.speedMmS * layout.direction;
        const scale = obj.transform.scale ?? [1, 1, 1];
        const col = selected ? connectorSelected : connectorColor;
        const rollerCount = layout.idlers + 2;

        // Place bold Tinkercad-style axle connector medallions protruding outside the front rail
        const rollerStep = rollerCount > 5 ? 2 : 1;
        for (let i = 0; i < rollerCount; i++) {
          const isEnd = i === 0 || i === rollerCount - 1;
          if (!isEnd && i % rollerStep !== 0) continue;
          const lx = (-layout.halfSpan + (2 * layout.halfSpan * i) / (rollerCount - 1)) * scale[0];
          const lz = (layout.height * 0.5) * scale[2];
          const lyFront = -(layout.width * 0.5 + 9.5) * Math.abs(scale[1]);
          const localPos = new THREE.Vector3(lx, lyFront, lz);
          const worldPos = localPos.applyQuaternion(liveQuat).add(entry.pivot.position);
          const yAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(liveQuat).normalize();
          const hubR = isEnd ? Math.max(7.2, layout.radius * 0.95) : Math.max(5.6, layout.radius * 0.76);
          this.group.add(
            this.buildAxleHub3D(
              worldPos,
              yAxis,
              hubR,
              isEnd ? 14 : 11,
              isEnd || selected ? col : "#e6923e",
              connectorAccent,
              selected && isEnd,
              true,
            ),
          );
        }

        // Belt flow direction chevron arrow above top belt surface
        const dirSign = speed >= 0 ? 1 : -1;
        const dirWorld = new THREE.Vector3(dirSign, 0, 0).applyQuaternion(liveQuat).normalize();
        const beltTop = new THREE.Vector3(0, 0, layout.height * Math.abs(scale[2]) + 4).applyQuaternion(liveQuat).add(entry.pivot.position);
        const arrowHalf = Math.min(34, layout.halfSpan * 0.35);
        this.group.add(
          this.buildArrow3D(
            beltTop.clone().addScaledVector(dirWorld, -arrowHalf),
            beltTop.clone().addScaledVector(dirWorld, arrowHalf),
            selected ? connectorSelected : "#38bdf8",
            0.9,
            3.2,
          ),
        );

        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId} · Belt` : "Belt drive",
          detail: `${Math.round(Math.abs(speed))} mm/s ${dirSign > 0 ? "+X" : "−X"}`,
          category: "connector",
          anchor: beltTop.clone().add(new THREE.Vector3(0, 0, 8)),
          selected,
          active: Math.abs(speed) > 0.1 && (physicsRunning || Boolean(item.active)),
        });
        continue;
      }

      // ---------- 9. INDICATOR (LED / DISPLAY / BUZZER) ----------
      if (item.kind === "indicator") {
        projection.badges.push({
          id: item.id,
          objectId: obj.id,
          badge: item.badge,
          label: item.partId ? `${item.partId}${item.pin ? ` · ${item.pin}` : ""}` : obj.name,
          detail: item.liveText,
          liveColor: item.liveColor,
          category: "indicator",
          anchor: topAnchor,
          selected,
          active: Boolean(item.active),
        });
      }
    }

    // ---------- 10. RELATIONSHIP LINKS (SENSOR ↔ CONNECTOR / SHARED PART / SHAFT MOUNT) ----------
    if (this.options.links && this.links.length > 0) {
      const anySelected = selectedSet.size > 0;
      for (const link of this.links) {
        const fromEntry = entries.get(link.fromObjectId);
        const toEntry = entries.get(link.toObjectId);
        const fromObj = objMap.get(link.fromObjectId);
        const toObj = objMap.get(link.toObjectId);
        if (!fromEntry || !toEntry || !fromObj || !toObj || fromObj.hidden || toObj.hidden) continue;

        const fromPos = anchorByObject.get(link.fromObjectId) ?? getCenterAndSize(fromObj, fromEntry).centerWorld;
        const toPos = anchorByObject.get(link.toObjectId) ?? getCenterAndSize(toObj, toEntry).centerWorld;
        const highlighted = selectedSet.has(link.fromObjectId) || selectedSet.has(link.toObjectId);

        if (link.kind === "mount") {
          // Bold vertical/axial shaft coupling cylinder
          this.group.add(
            this.buildSegmentCylinder(
              fromPos,
              toPos,
              highlighted ? 1.35 : 0.95,
              highlighted ? connectorSelected : connectorAccent,
              highlighted ? 0.92 : 0.65,
            ),
          );
          continue;
        }

        // Smooth elevated 3D Bezier tube arc between related sensor & connector or shared-part objects
        const dist = fromPos.distanceTo(toPos);
        const arcLift = Math.max(34, Math.min(92, dist * 0.3));
        const mid = fromPos.clone().add(toPos).multiplyScalar(0.5);
        mid.z = Math.max(fromPos.z, toPos.z) + arcLift;
        const curve = new THREE.QuadraticBezierCurve3(fromPos, mid, toPos);
        const col = link.kind === "shared-part" ? linkSharedColor : linkColor;
        const opacity = highlighted ? 0.94 : link.active ? 0.78 : anySelected ? 0.3 : 0.52;
        const tubeR = highlighted ? 1.55 : link.kind === "shared-part" ? 1.15 : 0.88;

        const tubeGeo = new THREE.TubeGeometry(curve, 14, tubeR, 5, false);
        const tubeMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity, depthWrite: false });
        this.group.add(new THREE.Mesh(tubeGeo, tubeMat));

        // Endpoint dots + animated signal pulse bead when highlighted or simulation is running
        const endDotMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: Math.min(1, opacity + 0.22) });
        const d1 = new THREE.Mesh(new THREE.SphereGeometry(2.6, 7, 6), endDotMat);
        d1.position.copy(fromPos);
        const d2 = new THREE.Mesh(new THREE.SphereGeometry(2.6, 7, 6), endDotMat);
        d2.position.copy(toPos);
        this.group.add(d1, d2);

        if (physicsRunning || highlighted) {
          const t = physicsRunning ? pulsePhase : 0.5;
          const beadPos = curve.getPoint(t);
          const bead = new THREE.Mesh(
            new THREE.SphereGeometry(highlighted ? 3.5 : 2.8, 8, 6),
            new THREE.MeshBasicMaterial({ color: highlighted ? connectorSelected : col }),
          );
          bead.position.copy(beadPos);
          this.group.add(bead);
          if (physicsRunning) this.animatedBeads.push({ mesh: bead, curve });
        }
      }
    }

    this.lastProjection = projection;
    return projection;
  }

  private buildSensorEmitter(origin: THREE.Vector3, dir: THREE.Vector3, color: string, selected: boolean): THREE.Group {
    const g = new THREE.Group();
    g.position.copy(origin);
    g.quaternion.copy(quatFromZTo(dir));

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(selected ? 4.4 : 3.6, 0.75, 10, 24),
      new THREE.MeshBasicMaterial({ color }),
    );
    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(selected ? 3.2 : 2.6, 18),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    g.add(ring, lens);
    return g;
  }

  private buildAxleHub3D(
    pivot: THREE.Vector3,
    axis: THREE.Vector3,
    radius: number,
    shaftLen: number,
    mainColor: string,
    ringColor: string,
    selected: boolean,
    frontOnly = false,
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.copy(pivot);
    g.quaternion.copy(quatFromZTo(axis));

    if (!frontOnly) {
      // Central axle shaft cylinder along local Z
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.34, radius * 0.34, shaftLen, 12),
        new THREE.MeshBasicMaterial({ color: mainColor, transparent: true, opacity: selected ? 0.96 : 0.85 }),
      );
      shaft.rotation.x = Math.PI / 2;
      g.add(shaft);
    }

    // Tinkercad-style split-tone orange/white axle medallion caps with blue/highlight collar rings
    const signs = frontOnly ? [-1] : [-1, 1];
    for (const sign of signs) {
      const z = frontOnly ? 0 : sign * shaftLen * 0.5;
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.92, radius * 0.92, 2.4, 16),
        new THREE.MeshBasicMaterial({ color: mainColor }),
      );
      cap.rotation.x = Math.PI / 2;
      cap.position.z = z;
      g.add(cap);

      // Contrast half-disc wedge (Tinkercad Sim Lab orange/white split axle look)
      const splitHalf = new THREE.Mesh(
        new THREE.CircleGeometry(radius * 0.82, 12, 0, Math.PI),
        new THREE.MeshBasicMaterial({ color: "#f1f5f9", side: THREE.DoubleSide }),
      );
      splitHalf.position.z = z + sign * 1.26;
      g.add(splitHalf);

      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.98, selected ? 1.25 : 0.9, 8, 16),
        new THREE.MeshBasicMaterial({ color: selected ? "#fff3d6" : ringColor }),
      );
      collar.position.z = z + sign * 1.2;
      g.add(collar);

      // Dark mechanical center pin
      const dot = new THREE.Mesh(
        new THREE.CircleGeometry(radius * 0.28, 10),
        new THREE.MeshBasicMaterial({ color: selected ? "#1b2323" : "#0f172a", side: THREE.DoubleSide }),
      );
      dot.position.z = z + sign * 1.35;
      g.add(dot);
    }

    return g;
  }

  private buildAngleProtractor3D(opts: {
    center: THREE.Vector3;
    axis: THREE.Vector3;
    refDir: THREE.Vector3;
    bitangent: THREE.Vector3;
    radius: number;
    startDeg: number;
    endDeg: number;
    currentDeg: number;
    continuous: boolean;
    selected: boolean;
    color: string;
    accentColor: string;
  }): THREE.Group {
    const { center, refDir, bitangent, radius, startDeg, endDeg, currentDeg, continuous, selected, color, accentColor } = opts;
    const g = new THREE.Group();
    const pt = (deg: number, r = radius) => {
      const rad = THREE.MathUtils.degToRad(deg);
      return center.clone().addScaledVector(refDir, Math.cos(rad) * r).addScaledVector(bitangent, Math.sin(rad) * r);
    };

    if (continuous) {
      // Full 360° spin torus ribbon + live needle
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, selected ? 1.25 : 0.85, 8, 48),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: selected ? 0.95 : 0.78 }),
      );
      ring.position.copy(center);
      ring.quaternion.copy(quatFromZTo(opts.axis));
      g.add(ring);
      const needleEnd = pt(currentDeg, radius * 1.08);
      g.add(this.buildArrow3D(center, needleEnd, accentColor, 1.0, 3.2));
      return g;
    }

    const lo = Math.min(startDeg, endDeg);
    const hi = Math.max(startDeg, endDeg);
    const sweep = Math.max(0.5, hi - lo);
    const steps = Math.max(14, Math.min(64, Math.ceil(sweep / 4)));

    // 1. Translucent swept wedge sector showing the full reachable angular range
    const positions: number[] = [];
    const rimPositions: number[] = [];
    const rimInner = Math.max(2, radius - (selected ? 2.4 : 1.7));
    for (let i = 0; i < steps; i++) {
      const a0 = lo + (sweep * i) / steps;
      const a1 = lo + (sweep * (i + 1)) / steps;
      const p0 = pt(a0);
      const p1 = pt(a1);
      positions.push(center.x, center.y, center.z, p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);

      const q0 = pt(a0, rimInner);
      const q1 = pt(a1, rimInner);
      rimPositions.push(
        q0.x, q0.y, q0.z, p0.x, p0.y, p0.z, p1.x, p1.y, p1.z,
        q0.x, q0.y, q0.z, p1.x, p1.y, p1.z, q1.x, q1.y, q1.z,
      );
    }
    const sectorGeo = new THREE.BufferGeometry();
    sectorGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.add(
      new THREE.Mesh(
        sectorGeo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: selected ? 0.34 : 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );

    // 2. Bold outer protractor arc ribbon (real 3D quad strip, always crisp on Windows ANGLE!)
    const rimGeo = new THREE.BufferGeometry();
    rimGeo.setAttribute("position", new THREE.Float32BufferAttribute(rimPositions, 3));
    g.add(
      new THREE.Mesh(
        rimGeo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: selected ? 0.98 : 0.88,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );

    // 3. Radial limit arms (Min & Max bounds as real 3D cylinders)
    const startPt = pt(startDeg);
    const endPt = pt(endDeg);
    const armR = selected ? 1.05 : 0.72;
    g.add(
      this.buildSegmentCylinder(center, startPt, armR, color, 0.92),
      this.buildSegmentCylinder(center, endPt, armR, color, 0.92),
    );

    // 4. Degree tick marks every 15° (longer at 0° & 45° multiples)
    const firstTick = Math.ceil(lo / 15) * 15;
    for (let deg = firstTick; deg <= hi + 1e-4; deg += 15) {
      const major = Math.abs(deg % 45) < 0.1;
      const inner = pt(deg, radius * (major ? 0.78 : 0.88));
      const outer = pt(deg, radius);
      g.add(this.buildSegmentCylinder(inner, outer, major ? 0.65 : 0.42, "#ffffff", selected ? 0.8 : 0.5));
    }

    // 5. Neutral 0° reference ray
    if (lo <= 0 && hi >= 0) {
      g.add(this.buildSegmentCylinder(center, pt(0, radius * 1.06), 0.5, "#ffffff", 0.55));
    }

    // 6. Bright live angle needle
    const needleTip = pt(currentDeg, radius * 1.1);
    g.add(this.buildArrow3D(center, needleTip, selected ? "#fff3d6" : accentColor, selected ? 1.2 : 0.95, 3.4));

    return g;
  }

  private buildSegmentCylinder(
    from: THREE.Vector3,
    to: THREE.Vector3,
    radius: number,
    color: string,
    opacity = 0.9,
  ): THREE.Mesh {
    const delta = to.clone().sub(from);
    const len = Math.max(0.05, delta.length());
    const dir = delta.clone().divideScalar(len);
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, len, 8),
      new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 0.95 }),
    );
    mesh.position.copy(from).addScaledVector(dir, len * 0.5);
    mesh.quaternion.copy(quatFromYTo(dir));
    return mesh;
  }

  private buildArrow3D(
    from: THREE.Vector3,
    to: THREE.Vector3,
    color: string,
    shaftRadius = 0.8,
    headRadius = 2.6,
  ): THREE.Group {
    const g = new THREE.Group();
    const delta = to.clone().sub(from);
    const len = delta.length();
    if (len < 0.2) return g;
    const dir = delta.clone().divideScalar(len);
    const headLen = Math.min(len * 0.4, headRadius * 2.5);
    const shaftLen = Math.max(0.1, len - headLen);

    const mat = new THREE.MeshBasicMaterial({ color });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLen, 10), mat);
    shaft.position.copy(from).addScaledVector(dir, shaftLen * 0.5);
    shaft.quaternion.copy(quatFromYTo(dir));

    const head = new THREE.Mesh(new THREE.ConeGeometry(headRadius, headLen, 12), mat);
    head.position.copy(from).addScaledVector(dir, shaftLen + headLen * 0.5);
    head.quaternion.copy(quatFromYTo(dir));

    g.add(shaft, head);
    return g;
  }

  private buildDashedLine(
    from: THREE.Vector3,
    to: THREE.Vector3,
    color: string,
    dashSize = 4,
    gapSize = 2.5,
    opacity = 0.75,
  ): THREE.Line {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([from, to]),
      new THREE.LineDashedMaterial({ color, dashSize, gapSize, transparent: true, opacity }),
    );
    line.computeLineDistances();
    return line;
  }
}
