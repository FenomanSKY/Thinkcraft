// [Diubah oleh Gemini - 2026-12-12] Tambah mode Presentasi/Simulasi Bersih (setPresentationMode, setGridVisible, setFollowObject, captureSnapshot, getCameraSnapshot), interpolasi pose 60fps untuk slow-motion, dan dukungan single-step saat jeda.
// [Diubah oleh Gemini - 2026-12-07] Tambah fitur Magnet snap/align 3D ala Tinkercad (center XY, edge flush, surface Z, Drop D, & panduan garis 3D).
// [Diubah oleh Gemini - 2026-12-06] Integrasi overlay visual 3D sensor/connector/hubungan, klik badge, dan handle adjust langsung (sudut, pivot, stroke, range, arah sinar).
// [Diubah oleh Codex - 2026-11-30] Antrikan perubahan runtime pada clock MCU dan perbarui visual sekali per frame.
// [Diubah oleh Codex - 2026-11-30] Terapkan binding dan kirim sensor per substep MCU, perbarui pose visual sekali per frame.
// [Diubah oleh Codex - 2026-11-30] Pasang langganan sensor fisika dan bidang layar pada sisi atas objek.
// [Diubah oleh Codex - 2026-11-30] Sinkronkan langkah fisika eksternal saat batch MCU tiba dan sediakan snapshot untuk hook DEV.
// [Diubah oleh Codex - 2026-11-29] Render belt dan rol mengikuti fase Rapier, termasuk override penggerak
// [Diubah oleh Codex - 2026-11-29] Penyuntingan langsung pada viewport World dan Design, dengan satu riwayat untuk setiap gestur.
import * as THREE from "three";
import {
  createDefaultShapeObject,
  createEmptySceneDoc,
  ENGINEERING_SHAPE_KINDS,
  generateObjectId,
  migrateSceneDoc,
  type AlignMode,
  type AxisName,
  type GroupObject,
  type MeshObject,
  type ObjectRole,
  type ObjectRuntimeState,
  type ParametricShapeKind,
  type SceneCable,
  type SceneDoc,
  type SceneObject,
  type ShapeObject,
  type SnapStepMm,
  type Vec3,
  type WorldCommand,
} from "./scene-types.js";
import { cloneSceneDoc, cloneSceneObject, createWorldCommand } from "./scene-patch.js";
import {
  alignObjectsInDoc,
  applyObjectUpdate,
  arrayObjectInDoc,
  duplicateObjectsInDoc,
  mirrorObjectsInDoc,
  removeObjectsInDoc,
  setRoleInDoc,
  ungroupObjectInDoc,
  uniqueObjectName,
  type ObjectUpdatePatch,
} from "./scene-ops.js";
import {
  computeBounds,
  mergeRawMeshes,
  normalizeWorldMesh,
  transformNormalizedMesh,
  type BoundingBox3,
  type RawTriangleMesh,
} from "./geometry/mesh-math.js";
import { buildNormalizedParametricMesh } from "./geometry/parametric.js";
import { createConveyorView } from "./viewport/conveyor-view.js";
import { createScreenView } from "./viewport/screen-view.js";
import type { SensorSpec } from "./physics/sensor-types.js";
import { PhysicsClock } from "./physics/clock.js";
import { PhysicsEngine, type PhysicsBodySnapshot, type PhysicsPose, type SensorEvent } from "./physics/physics.js";
import { CsgService } from "./csg/csg-service.js";
import {
  exportMeshToObj,
  exportMeshToStlAscii,
  exportMeshToStlBinary,
  importModelToMeshObject,
  type ImportMeshOptions,
} from "./io/mesh-io.js";
import { observeThemeChanges, readWorldThemeTokens, type WorldThemeTokens } from "./theme.js";
import {
  buildWorkplaneGrid,
  createDashedSelectionBox,
  createHoleStripeTexture,
  createObjectMaterial,
  getMaterialProperties,
  disposeObject3D,
  rawMeshToBufferGeometry,
} from "./viewport/materials.js";
import {
  CameraRig,
  type CameraMode,
  type CameraPoseSnapshot,
  type CameraStateSnapshot,
  type ProjectionMode,
  type ViewPreset,
} from "./viewport/camera-rig.js";
import { ViewportHud } from "./viewport/hud.js";
import {
  editPoint, liftDelta, movementPlane, objectSize, planePoint, pointerRay, resizeDelta, resizedSize, rotateDelta,
  rotationAxis, screenVerticalDelta, setObjectSize, snapValue, VERTICAL, type EditAxis, type EditFrame, type EditHandle,
} from "./viewport/model-edit.js";
import {
  angleDegFromPointerRay,
  angleParamsFromLimits,
  distanceAlongAxisFromRay,
  nextRayAxis,
  WorldOverlayManager,
  type OverlayHandleSpec,
  type VisualAdjustEvent,
  type WorldOverlayItem,
  type WorldOverlayLink,
  type WorldOverlayOptions,
} from "./viewport/overlays.js";
import {
  computeDropToSurfaceDeltaZ,
  computeMagneticDragSnap,
  computeMagnetSnapToTarget,
  MagnetGuideOverlay,
  type MagnetSnapMode,
  type MagnetTarget,
} from "./viewport/magnet.js";
import {
  autoRouteCableWaypoints,
  resolveCableEndpoint,
  WorldCableManager,
  type CableRuntimeActivity,
} from "./viewport/cables.js";

export type WorldMode = "world" | "design";
export type TransformTool = "select" | "translate" | "rotate" | "cable";

export interface WorldOptions {
  mode?: WorldMode;
  units?: "mm";
  snapMm?: SnapStepMm;
  showRuler?: boolean;
  /** Aktifkan fitur Magnet snap & align ala Tinkercad (bawaan true). */
  magnet?: boolean;
  /** Aktifkan Web Worker CSG (bawaan true di browser). */
  useCsgWorker?: boolean;
}

export interface WorldEvents {
  command: WorldCommand;
  select: string[];
  cameraChange: CameraStateSnapshot;
  error: { message: string; cause?: unknown };
  /** Physics sensor reading from a binding subscription or legacy scene metadata. */
  sensor: SensorEvent;
  /** Visual direct-manipulation adjustment emitted by dragging a 3D sensor or connector handle. */
  adjust: VisualAdjustEvent;
  /** Emitted when Magnet snap mode is toggled (e.g. via M shortcut or API). */
  magnetChange: boolean;
  /** Emitted when a 3D cable is selected or deselected. */
  cableSelect: string | null;
  /** Emitted when the followed camera target changes (Clean Simulation View). */
  followChange: string | null;
}

export interface WorldController {
  setScene(scene: SceneDoc): void;
  getScene(): SceneDoc;
  on<K extends keyof WorldEvents>(event: K, listener: (payload: WorldEvents[K]) => void): () => void;
  off<K extends keyof WorldEvents>(event: K, listener: (payload: WorldEvents[K]) => void): void;

  select(ids: string[]): void;
  getSelection(): string[];
  setMode(mode: WorldMode): void;
  getMode(): WorldMode;
  setTool(tool: TransformTool): void;
  getTool(): TransformTool;
  setSnap(snapMm: SnapStepMm): void;
  getSnap(): SnapStepMm;
  setMagnetEnabled(enabled: boolean): void;
  isMagnetEnabled(): boolean;
  dropToSurface(ids?: string[]): void;
  magnetSnap(ids: string[], mode: MagnetSnapMode): void;
  setRulerVisible(visible: boolean): void;
  setEditingEnabled(enabled: boolean): void;
  workplanePoint(clientX?: number, clientY?: number): Vec3 | null;

  setCameraMode(mode: CameraMode): void;
  setCameraSpeed(multiplier: number): void;
  setProjection(projection: ProjectionMode): void;
  fit(target: "selection" | "all"): void;
  viewFrom(preset: ViewPreset): void;
  resetCamera(): void;
  /** Clean presentation / simulation showcase mode (hides default viewport chrome, enables free left-drag orbit & smooth WASD/QE flight). */
  setPresentationMode(enabled: boolean): void;
  isPresentationMode(): boolean;
  /** Toggle visibility of the floor workplane grid & axes. */
  setGridVisible(visible: boolean): void;
  isGridVisible(): boolean;
  /** Track a moving 3D object smoothly while keeping full orbit/zoom freedom. */
  setFollowObject(id: string | null): void;
  getFollowObject(): string | null;
  /** Render a fresh frame and return a PNG data URL of the 3D viewport. */
  captureSnapshot(): string;
  /** Return current camera mode, speed, position, target, and follow target. */
  getCameraSnapshot(): CameraPoseSnapshot;

  setObjectState(id: string, state: ObjectRuntimeState): void;
  setSensors(specs: readonly SensorSpec[]): void;
  setOverlays(items: readonly WorldOverlayItem[], links?: readonly WorldOverlayLink[]): void;
  setOverlayOptions(patch: Partial<WorldOverlayOptions>): void;
  getOverlayOptions(): WorldOverlayOptions;
  selectCable(id: string | null): void;
  getSelectedCable(): string | null;
  addCable(cable: Omit<SceneCable, "id"> & { id?: string }): SceneCable | null;
  updateCable(id: string, patch: Partial<Omit<SceneCable, "id">>): SceneCable | null;
  removeCable(id: string): void;
  autoWireBindings(
    bindings: readonly { partId: string; objectId: string; mapping: string }[],
    hubObjectId?: string,
  ): SceneCable[];
  setCableActivity(activity: CableRuntimeActivity): void;

  /** Run Rapier physics (dynamic bodies fall/roll, kinematic bodies follow runtime state). */
  setPhysicsRunning(running: boolean): void;
  /** Throw away physics state: every object returns to its SceneDoc pose. */
  resetPhysics(): void;
  /** Physics time multiplier (follows the simulation speed), 0.05–4. */
  setPhysicsSpeed(multiplier: number): void;
  /**
   * Drive physics from an external clock (the simulated MCU time) instead of wall time × speed:
   * physics completes fixed steps up to the new time before calling apply.
   * Pass `null` to go back to the wall clock. Pass `{ force: true }` to step while paused.
   */
  advancePhysics(seconds: number | null, apply?: () => void, options?: { force?: boolean }): void;
  /** Start/stop a conveyor (object with meta.conveyor). */
  setConveyorRunning(objectId: string, running: boolean): void;
  isPhysicsRunning(): boolean;
  physicsBodies(): PhysicsBodySnapshot[];
  clearObjectState(id?: string): void;

  addShape(
    kind: ParametricShapeKind,
    at?: Vec3,
    overrides?: Partial<Omit<ShapeObject, "kind" | "shape">>
  ): ShapeObject;
  updateObject(id: string, patch: ObjectUpdatePatch): SceneObject | null;
  setRole(ids: string[], role: ObjectRole): void;
  setColor(ids: string[], color: string): void;
  group(ids: string[]): Promise<GroupObject | null>;
  ungroup(id: string): SceneObject[] | null;
  duplicate(ids?: string[], offset?: Vec3): SceneObject[];
  mirror(axis: AxisName): void;
  mirror(ids: string[], axis: AxisName): void;
  align(ids: string[], axis: AxisName, mode: AlignMode): void;
  array(id: string, count: number, offset: Vec3): SceneObject[];
  remove(ids: string[]): void;

  importMesh(options: ImportMeshOptions): Promise<MeshObject>;
  exportMesh(
    format: "stl" | "obj",
    options?: { ids?: string[]; binary?: boolean; name?: string }
  ): string | Uint8Array;

  refreshTheme(): void;
  resize(): void;
  dispose(): void;
}

interface SceneMeshEntry {
  id: string;
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  edges: THREE.LineSegments;
  glowLight?: THREE.PointLight;
  screen?: ReturnType<typeof createScreenView>;
  conveyor?: ReturnType<typeof createConveyorView>;
  normalizedMesh: RawTriangleMesh;
  geometryKey: string;
}

const VALID_SNAPS = new Set<number>([0.5, 1, 2, 5, 10]);

function isEngineeringShape(kind: ParametricShapeKind): kind is "roller" | "perforated-plate" | "l-bracket" | "gear" {
  return ENGINEERING_SHAPE_KINDS.includes(kind);
}

export function createWorld(container: HTMLElement, opts: WorldOptions = {}): WorldController {
  let mode: WorldMode = opts.mode ?? "world";
  let tool: TransformTool = "translate";
  let snapMm: SnapStepMm = opts.snapMm && VALID_SNAPS.has(opts.snapMm) ? opts.snapMm : 1;
  let magnetEnabled = opts.magnet ?? true;
  let sceneDoc: SceneDoc = createEmptySceneDoc(snapMm);
  let selectedIds: string[] = [];
  let selectedCableId: string | null = null;
  let cableStartObjectId: string | null = null;
  let cableActivity: CableRuntimeActivity = {};
  let presentationMode = false;
  let gridVisible = true;
  let followObjectId: string | null = null;
  let lastFollowCenter: THREE.Vector3 | null = null;
  let followPullRemaining = 0;
  let disposed = false;

  const listeners: { [K in keyof WorldEvents]: Set<(payload: WorldEvents[K]) => void> } = {
    command: new Set(),
    select: new Set(),
    cameraChange: new Set(),
    error: new Set(),
    sensor: new Set(),
    adjust: new Set(),
    magnetChange: new Set(),
    cableSelect: new Set(),
    followChange: new Set(),
  };

  function emit<K extends keyof WorldEvents>(event: K, payload: WorldEvents[K]): void {
    for (const fn of listeners[event]) {
      fn(payload);
    }
  }

  // Root DOM terisolasi di dalam container
  const rootEl = document.createElement("div");
  rootEl.className = "rk3d-root";
  rootEl.tabIndex = 0;
  container.appendChild(rootEl);

  const width = Math.max(100, rootEl.clientWidth || container.clientWidth || 800);
  const height = Math.max(100, rootEl.clientHeight || container.clientHeight || 500);

  let tokens: WorldThemeTokens = readWorldThemeTokens();

  // Renderer Three.js
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  rootEl.appendChild(renderer.domElement);

  // Scene Z-up
  const threeScene = new THREE.Scene();
  threeScene.up.set(0, 0, 1);
  threeScene.background = new THREE.Color(tokens.canvas);

  // Pencahayaan rapi & bayangan lembut
  const hemiLight = new THREE.HemisphereLight(0xf6f9f4, 0x26322f, tokens.isLight ? 1.15 : 0.85);
  hemiLight.position.set(0, 0, 400);
  threeScene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfffaf0, tokens.isLight ? 1.45 : 1.7);
  keyLight.position.set(-180, -240, 380);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 20;
  keyLight.shadow.camera.far = 1400;
  keyLight.shadow.camera.left = -360;
  keyLight.shadow.camera.right = 360;
  keyLight.shadow.camera.top = 360;
  keyLight.shadow.camera.bottom = -360;
  keyLight.shadow.bias = -0.0005;
  threeScene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xcbe8e6, tokens.isLight ? 0.45 : 0.65);
  rimLight.position.set(240, 220, 170);
  threeScene.add(rimLight);

  // Bidang penangkap bayangan transparan pada Z = -0.04
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1600, 1600),
    new THREE.ShadowMaterial({ opacity: tokens.isLight ? 0.14 : 0.28 })
  );
  shadowPlane.position.z = -0.04;
  shadowPlane.receiveShadow = true;
  threeScene.add(shadowPlane);

  // Grid workplane & sumbu
  let gridGroup = buildWorkplaneGrid(tokens);
  threeScene.add(gridGroup);

  const objectsRoot = new THREE.Group();
  objectsRoot.name = "__rakit_objects";
  threeScene.add(objectsRoot);

  const selectionOverlayRoot = new THREE.Group();
  selectionOverlayRoot.name = "__rakit_selection";
  threeScene.add(selectionOverlayRoot);

  const overlayManager = new WorldOverlayManager();
  threeScene.add(overlayManager.group);

  const magnetGuideOverlay = new MagnetGuideOverlay();
  threeScene.add(magnetGuideOverlay.group);

  const cableManager = new WorldCableManager();
  threeScene.add(cableManager.group);

  let holeTexture = createHoleStripeTexture(tokens.info, tokens.isLight ? "#d7ebea" : "#223b3b");

  // Layanan CSG (Worker + fallback main-thread)
  const csgService = new CsgService(opts.useCsgWorker ?? true);
  const meshEntries = new Map<string, SceneMeshEntry>();
  const runtimeStates = new Map<string, ObjectRuntimeState>();
  const runtimeVisualsDirty = new Set<string>();
  // Physics (Rapier): created lazily on first run, discarded on reset / scene change.
  let physics: PhysicsEngine | null = null;
  let sensors: readonly SensorSpec[] = [];
  let physicsLoading: Promise<void> | null = null;
  let physicsRunning = false;
  let physicsSpeed = 1;
  /** Pending external-clock time (seconds); null = wall clock × physicsSpeed. */
  const physicsClock = new PhysicsClock(
    (force) => physics !== null && (physicsRunning || Boolean(force)),
    (dt, force) => stepPhysics(dt, force),
  );
  const prevPhysicsPoses = new Map<string, PhysicsPose>();
  const physicsPoses = new Map<string, PhysicsPose>();
  let physicsVisualsDirty = false;
  let lastAppliedAlpha = 1;
  const conveyorOverrides = new Map<string, boolean>();
  let physicsEpoch = 0;

  function ensurePhysics(): void {
    if (physics || physicsLoading) return;
    const epoch = physicsEpoch;
    physicsLoading = PhysicsEngine.create(cloneSceneDoc(sceneDoc), {
      meshOf: (obj) => meshEntries.get(obj.id)?.normalizedMesh,
    })
      .then((engine) => {
        if (disposed || epoch !== physicsEpoch) {
          engine.dispose();
          return;
        }
        physics = engine;
        engine.setSensors(sensors);
        for (const [id, running] of conveyorOverrides) engine.setConveyorRunning(id, running);
        for (const [id, state] of runtimeStates) engine.setConveyorSpeed(id, state.conveyorSpeedMmS);
        physicsClock.flush();
      })
      .catch((cause) => emit("error", { message: "Physics failed to start", cause }))
      .finally(() => {
        physicsLoading = null;
        if (!disposed && physicsRunning && epoch !== physicsEpoch) ensurePhysics();
      });
  }

  function discardPhysics(): void {
    physicsEpoch++;
    physics?.dispose();
    physics = null;
    physicsVisualsDirty = false;
    prevPhysicsPoses.clear();
    lastAppliedAlpha = 1;
    for (const entry of meshEntries.values()) entry.conveyor?.animate();
    if (physicsPoses.size) {
      const ids = [...physicsPoses.keys()];
      physicsPoses.clear();
      for (const id of ids) {
        const obj = sceneDoc.objects.find((o) => o.id === id);
        const entry = meshEntries.get(id);
        if (obj && entry) applyEntryTransform(entry, obj);
      }
    }
  }

  function stepPhysics(dt: number, force = false): void {
    if (!physics || (!physicsRunning && !force)) return;
    for (const id of physics.kinematicIds) {
      const obj = sceneDoc.objects.find((o) => o.id === id);
      if (!obj) continue;
      const rt = runtimeStates.get(id);
      physics.setKinematic(id, rt?.position ?? obj.transform.position, rt?.rotationDeg ?? obj.transform.rotationDeg);
    }
    const beforeTime = physics.time;
    physics.step(dt);
    if (physics.time > beforeTime) {
      prevPhysicsPoses.clear();
      for (const [id, pose] of physicsPoses) prevPhysicsPoses.set(id, pose);
      for (const [id, pose] of physics.poses()) physicsPoses.set(id, pose);
      physicsVisualsDirty = true;
      invalidate(100);
    }
    for (const e of physics.drainSensorEvents()) emit("sensor", e);
  }

  function refreshPhysicsVisuals(): void {
    if (!physics) return;
    const alpha = physicsRunning ? physicsClock.interpolationAlpha() : 1;
    const interpChanged =
      physicsRunning && prevPhysicsPoses.size > 0 && Math.abs(alpha - lastAppliedAlpha) > 1e-4;
    if (!physicsVisualsDirty && !interpChanged) return;
    physicsVisualsDirty = false;
    lastAppliedAlpha = alpha;
    for (const [id, entry] of meshEntries) {
      entry.conveyor?.animate(physics.conveyorMotion(id));
    }
    for (const id of physicsPoses.keys()) {
      const obj = sceneDoc.objects.find((o) => o.id === id);
      const entry = meshEntries.get(id);
      if (obj && entry) applyEntryTransform(entry, obj, alpha);
    }
  }
  const csgNormalizedCache = new Map<string, RawTriangleMesh>();
  let sceneSyncToken = 0;

  let hudRef: ViewportHud | null = null;
  const cameraRig = new CameraRig(renderer.domElement, width, height, (camState) => {
    hudRef?.setCameraState(camState);
    emit("cameraChange", camState);
  });
  cameraRig.setOnUserMove(() => {
    if (followObjectId !== null) {
      followObjectId = null;
      lastFollowCenter = null;
      followPullRemaining = 0;
      emit("followChange", null);
    }
  });

  let editingEnabled = true;
  const canEdit = () => editingEnabled && !physicsRunning && !presentationMode && !disposed;
  const editHint = "Stop the simulation to edit";
  const canvas = renderer.domElement;
  canvas.dataset.tool = tool;
  const preview = new Map<string, SceneObject>();
  let pendingBody: { event: PointerEvent; id?: string; cableId?: string; point?: THREE.Vector3 } | null = null;
  let gesture: {
    pointerId: number;
    label: string;
    update: (e: PointerEvent) => void;
    onFinish?: (commit: boolean) => void;
  } | null = null;

  function rayAt(e: PointerEvent): THREE.Ray {
    return pointerRay(cameraRig.activeCamera, canvas.getBoundingClientRect(), e.clientX, e.clientY);
  }

  function editFrame(entry: SceneMeshEntry): EditFrame {
    const { geometry, position, scale } = entry.mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const center = box.getCenter(new THREE.Vector3()).multiply(scale).add(position)
      .applyQuaternion(entry.pivot.quaternion).add(entry.pivot.position);
    const half = box.getSize(new THREE.Vector3()).multiply(new THREE.Vector3(Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z))).multiplyScalar(0.5);
    return { center, half, rotation: entry.pivot.quaternion.clone() };
  }

  function copyForPreview(obj: SceneObject): SceneObject {
    return { ...obj, transform: { ...obj.transform, position: [...obj.transform.position], rotationDeg: [...obj.transform.rotationDeg] } };
  }

  function shifted(obj: SceneObject, delta: THREE.Vector3): void {
    obj.transform.position = new THREE.Vector3(...obj.transform.position).add(delta).toArray()
      .map((v) => Number(v.toFixed(4))) as Vec3;
  }

  function anchoredSize(start: SceneObject, entry: SceneMeshEntry, frame: EditFrame, size: Vec3, anchor: Vec3): SceneObject {
    if (objectSize(start).every((value, i) => value === size[i])) return start;
    const updated = copyForPreview(start);
    setObjectSize(updated, size);
    applyEntryTransform(entry, updated);
    shifted(updated, editPoint(frame, anchor).sub(editPoint(editFrame(entry), anchor)));
    return updated;
  }

  function beginGesture(
    e: PointerEvent,
    label: string,
    update: (e: PointerEvent) => void,
    onFinish?: (commit: boolean) => void,
  ): void {
    gesture = { pointerId: e.pointerId, label, update, onFinish };
    cameraRig.setOrbitEnabled(false);
    rootEl.classList.add("rk3d-editing");
  }

  function finishGesture(commit: boolean): void {
    const active = gesture;
    gesture = null;
    pendingBody = null;
    if (!active) return;
    cameraRig.setOrbitEnabled(true);
    rootEl.classList.remove("rk3d-editing");
    hud.setActiveHandle(null);
    hud.setActiveOverlayHint(null);
    overlayManager.setPreview(null);
    cableManager.setWaypointPreview(null);
    magnetGuideOverlay.clear();
    if (active.onFinish) {
      active.onFinish(commit && canEdit());
      return;
    }
    const objects = sceneDoc.objects.map((obj) => preview.get(obj.id) ?? obj);
    preview.clear();
    if (commit && canEdit()) commitMutation(active.label, { ...sceneDoc, objects });
    else rebuildSelectionHighlights();
  }

  const hud = new ViewportHud({
    onViewPreset: (preset) => {
      finishGesture(false);
      cameraRig.viewFrom(preset);
    },
    onHandlePointerDown: (handle: EditHandle, e: PointerEvent) => {
      if (!canEdit() || gesture || pendingBody) return;
      const id = selectedIds.at(-1);
      const start = sceneDoc.objects.find((obj) => obj.id === id && !obj.locked && !obj.hidden);
      const entry = start && meshEntries.get(start.id);
      if (!start || !entry) return;
      rootEl.focus({ preventScroll: true });
      const first = rayAt(e);
      const frame = editFrame(entry);
      const startSize = objectSize(start);
      const axis = handle.type === "rotate" ? rotationAxis(start, handle.axis) : null;
      const center = start.joint ? entry.pivot.position.clone() : frame.center;
      const top = editPoint(frame, [0, 0, 1]);
      let previous = e;
      let previousRay = first;
      let rotationTotal = 0;
      const verb = handle.type === "rotate" ? "Rotate" : handle.type === "lift" ? "Lift" : "Resize";
      hud.setActiveHandle(handle);
      beginGesture(e, `${verb} ${start.name}`, (move) => {
        const ray = rayAt(move);
        let updated = copyForPreview(start);
        const verticalFallback = () => screenVerticalDelta(cameraRig.activeCamera, top, e.clientY - move.clientY, canvas.clientHeight);
        if (handle.type === "size") {
          const { sides } = handle;
          const delta = resizeDelta(first, ray, frame, sides);
          if (sides[2] && Math.abs(first.direction.dot(VERTICAL.clone().applyQuaternion(frame.rotation))) > 0.985) delta[2] = verticalFallback();
          const proportional = move.shiftKey && !!sides[0] && !!sides[1];
          const size = resizedSize(startSize, sides, delta, snapMm, proportional, move.altKey);
          const anchor: Vec3 = move.altKey ? [0, 0, 0] : [-sides[0], -sides[1], proportional ? -1 : -sides[2]];
          updated = anchoredSize(start, entry, frame, size, anchor);
        } else if (handle.type === "lift") {
          const delta = Math.abs(first.direction.z) > 0.985 ? verticalFallback() : liftDelta(first, ray, top);
          if (Math.abs(delta) > 1e-7) {
            let nextZ = snapValue(start.transform.position[2] + delta, snapMm);
            if (magnetEnabled && !move.altKey) {
              const baseBounds = getWorldBoundsForObj(start);
              const dzBase = nextZ - start.transform.position[2];
              const shiftedBounds: BoundingBox3 = {
                min: [baseBounds.min[0], baseBounds.min[1], baseBounds.min[2] + dzBase],
                max: [baseBounds.max[0], baseBounds.max[1], baseBounds.max[2] + dzBase],
                size: [...baseBounds.size],
                center: [baseBounds.center[0], baseBounds.center[1], baseBounds.center[2] + dzBase],
              };
              const targets = collectMagnetTargets(new Set([start.id]));
              const snapRes = computeMagneticDragSnap(shiftedBounds, targets, { axes: ["z"] });
              nextZ = Number((nextZ + snapRes.correction[2]).toFixed(4));
              magnetGuideOverlay.setGuides(snapRes.guides);
              const rect = canvas.getBoundingClientRect();
              hud.setActiveOverlayHint(snapRes.summary ? { x: move.clientX - rect.left, y: move.clientY - rect.top, text: snapRes.summary } : null);
            } else {
              magnetGuideOverlay.clear();
              hud.setActiveOverlayHint(null);
            }
            updated.transform.position[2] = nextZ;
          }
        } else {
          const dx = move.clientX - previous.clientX;
          const dy = move.clientY - previous.clientY;
          const projected = rotateDelta(previousRay, ray, axis!, center);
          rotationTotal += projected ?? (dx + dy) * 0.75;
          previous = move;
          previousRay = ray;
          const rotation = start.transform.rotationDeg[handle.axis];
          updated.transform.rotationDeg[handle.axis] = snapValue(rotation + rotationTotal, move.shiftKey ? 1 : 15);
          if (!start.joint) {
            applyEntryTransform(entry, updated);
            shifted(updated, center.clone().sub(editFrame(entry).center));
          }
        }
        preview.set(start.id, updated);
        rebuildSelectionHighlights();
      });
    },
    onDimensionCommit: (id: string, axis: EditAxis, value: number) => {
      if (!canEdit() || gesture || !selectedIds.includes(id)) return;
      const start = sceneDoc.objects.find((obj) => obj.id === id && !obj.locked && !obj.hidden);
      const entry = meshEntries.get(id);
      if (!start || !entry) return;
      const size = objectSize(start);
      size[axis] = value;
      const updated = anchoredSize(start, entry, editFrame(entry), size, axis === 2 ? [0, 0, -1] : [0, 0, 0]);
      commitMutation(`Resize ${start.name}`, { ...sceneDoc, objects: sceneDoc.objects.map((obj) => obj.id === id ? updated : obj) });
    },
    onOverlaySelect: (objectId: string, e: MouseEvent) => {
      if (gesture) return;
      if (e.shiftKey) {
        showSelection(selectedIds.includes(objectId) ? selectedIds.filter((k) => k !== objectId) : [...selectedIds, objectId]);
      } else {
        showSelection([objectId]);
      }
      invalidate(120);
    },
    onOverlayHandlePointerDown: (h: OverlayHandleSpec, e: PointerEvent) => {
      if (!canEdit() || gesture || pendingBody) return;
      rootEl.focus({ preventScroll: true });
      const rect = canvas.getBoundingClientRect();
      const hintPos = (ev: PointerEvent) => ({ x: ev.clientX - rect.left, y: ev.clientY - rect.top });

      if (h.kind === "axis-cycle") {
        emit("adjust", {
          kind: "binding-axis",
          bindingIndex: h.bindingIndex,
          objectId: h.objectId,
          axis: nextRayAxis(h.axis),
        });
        overlayManager.invalidate();
        invalidate(120);
        return;
      }

      if (h.kind === "angle-start" || h.kind === "angle-end") {
        let startDeg = h.startDeg;
        let endDeg = h.endDeg;
        const isStart = h.kind === "angle-start";
        let changed = false;
        beginGesture(
          e,
          "Adjust connector angle",
          (move) => {
            const ray = rayAt(move);
            const raw = angleDegFromPointerRay(ray, h.pivotWorld, h.axisWorld, h.refDirWorld);
            const fallbackDeg = (isStart ? h.startDeg : h.endDeg) + (move.clientX - e.clientX) * 0.6;
            const deg = Math.max(-180, Math.min(180, snapValue(raw ?? fallbackDeg, move.shiftKey ? 1 : 5)));
            if (isStart) startDeg = deg;
            else endDeg = deg;
            changed = true;
            overlayManager.setPreview({ itemId: h.itemId, startDeg, endDeg });
            const p = hintPos(move);
            hud.setActiveOverlayHint({
              x: p.x,
              y: p.y,
              text: `${startDeg > 0 ? "+" : ""}${startDeg}° .. ${endDeg > 0 ? "+" : ""}${endDeg}°`,
            });
          },
          (commit) => {
            if (!commit || !changed) return;
            if (h.source === "binding" && h.bindingIndex !== undefined) {
              const { scale, offset } = angleParamsFromLimits(startDeg, endDeg, h.inputSpan);
              emit("adjust", {
                kind: "binding-angle",
                bindingIndex: h.bindingIndex,
                objectId: h.objectId,
                scale,
                offset,
                startDeg,
                endDeg,
              });
            } else {
              emit("adjust", {
                kind: "joint-limits",
                objectId: h.objectId,
                limits: [Math.min(startDeg, endDeg), Math.max(startDeg, endDeg)],
              });
            }
          },
        );
        return;
      }

      if (h.kind === "stroke") {
        let strokeMm = h.strokeMm;
        let changed = false;
        beginGesture(
          e,
          "Adjust connector stroke",
          (move) => {
            const ray = rayAt(move);
            const raw = distanceAlongAxisFromRay(ray, h.originWorld, h.axisWorld);
            const fallback = h.strokeMm + (e.clientY - move.clientY) * 0.4;
            strokeMm = Math.max(-250, Math.min(250, snapValue(raw ?? fallback, move.shiftKey ? 0.5 : snapMm)));
            changed = true;
            overlayManager.setPreview({ itemId: h.itemId, strokeMm });
            const p = hintPos(move);
            hud.setActiveOverlayHint({ x: p.x, y: p.y, text: `Stroke ${strokeMm} mm` });
          },
          (commit) => {
            if (!commit || !changed) return;
            if (h.bindingIndex !== undefined) {
              emit("adjust", { kind: "binding-stroke", bindingIndex: h.bindingIndex, objectId: h.objectId, scale: strokeMm });
            } else {
              emit("adjust", {
                kind: "joint-limits",
                objectId: h.objectId,
                limits: [Math.min(0, strokeMm), Math.max(0, strokeMm)],
              });
            }
          },
        );
        return;
      }

      if (h.kind === "range") {
        let rangeMm = h.rangeMm;
        let changed = false;
        beginGesture(
          e,
          "Adjust sensor range",
          (move) => {
            const ray = rayAt(move);
            const raw = distanceAlongAxisFromRay(ray, h.originWorld, h.dirWorld);
            const fallback = h.rangeMm + (move.clientX - e.clientX) * 0.8;
            rangeMm = Math.max(10, Math.min(h.maxRangeMm, snapValue(raw ?? fallback, move.shiftKey ? 1 : Math.max(5, snapMm))));
            changed = true;
            overlayManager.setPreview({ itemId: h.itemId, rangeMm });
            const p = hintPos(move);
            hud.setActiveOverlayHint({ x: p.x, y: p.y, text: `Range ${rangeMm} mm` });
          },
          (commit) => {
            if (!commit || !changed) return;
            emit("adjust", { kind: "binding-range", bindingIndex: h.bindingIndex, objectId: h.objectId, rangeMm });
          },
        );
        return;
      }

      if (h.kind === "cable-add-waypoint") {
        const cable = (sceneDoc.cables ?? []).find((c) => c.id === h.cableId);
        if (!cable) return;
        const nextWps = cable.waypoints.map((w) => [...w] as Vec3);
        nextWps.splice(h.insertIndex, 0, [...h.position] as Vec3);
        controller.updateCable(cable.id, { waypoints: nextWps });
        return;
      }

      if (h.kind === "cable-waypoint") {
        const cable = (sceneDoc.cables ?? []).find((c) => c.id === h.cableId);
        if (!cable) return;
        const firstRay = rayAt(e);
        const planeNormal = movementPlane(firstRay);
        const startPt = planePoint(firstRay, planeNormal, h.anchor, 0.045) ?? h.anchor.clone();
        let nextPos: Vec3 = [...h.position];
        let changed = false;
        beginGesture(
          e,
          "Move cable waypoint",
          (move) => {
            if (move.altKey) {
              const dz = screenVerticalDelta(cameraRig.activeCamera, h.anchor, e.clientY - move.clientY, canvas.clientHeight);
              nextPos = [
                h.position[0],
                h.position[1],
                Math.max(1, snapValue(h.position[2] + dz, snapMm)),
              ];
            } else {
              const pt = planePoint(rayAt(move), planeNormal, startPt, 0.045);
              if (!pt) return;
              const d = pt.sub(startPt);
              nextPos = [
                snapValue(h.position[0] + d.x, snapMm),
                snapValue(h.position[1] + d.y, snapMm),
                h.position[2],
              ];
            }
            changed = true;
            cableManager.setWaypointPreview({ cableId: h.cableId, waypointIndex: h.waypointIndex, pos: nextPos });
            const p = hintPos(move);
            hud.setActiveOverlayHint({
              x: p.x,
              y: p.y,
              text: `Bend ${h.waypointIndex + 1}: ${nextPos.join(", ")} mm (Alt=Z)`,
            });
          },
          (commit) => {
            cableManager.setWaypointPreview(null);
            if (!commit || !changed) return;
            const cur = (sceneDoc.cables ?? []).find((c) => c.id === h.cableId);
            if (!cur) return;
            const nextWps = cur.waypoints.map((w, idx) => (idx === h.waypointIndex ? [...nextPos] as Vec3 : [...w] as Vec3));
            controller.updateCable(cur.id, { waypoints: nextWps });
          },
        );
        return;
      }

      if (h.kind === "pivot") {
        const firstRay = rayAt(e);
        const planeNormal = movementPlane(firstRay);
        const startPt = planePoint(firstRay, planeNormal, h.anchor, 0.045) ?? h.anchor.clone();
        let nextPivot: Vec3 = [...h.pivot];
        let changed = false;
        beginGesture(
          e,
          "Adjust connector pivot",
          (move) => {
            const pt = planePoint(rayAt(move), planeNormal, startPt, 0.045);
            if (!pt) return;
            const d = pt.sub(startPt);
            nextPivot = [
              snapValue(h.pivot[0] + d.x, snapMm),
              snapValue(h.pivot[1] + d.y, snapMm),
              snapValue(h.pivot[2] + (move.altKey ? d.z : 0), snapMm),
            ];
            changed = true;
            overlayManager.setPreview({ itemId: h.itemId, pivot: nextPivot });
            const p = hintPos(move);
            hud.setActiveOverlayHint({ x: p.x, y: p.y, text: `Pivot ${nextPivot.join(", ")} mm` });
          },
          (commit) => {
            if (!commit || !changed) return;
            emit("adjust", { kind: "joint-pivot", objectId: h.objectId, pivot: nextPivot });
          },
        );
      }
    },
  });
  hudRef = hud;
  hud.setMode(mode);
  hud.setRulerVisible(opts.showRuler ?? true);
  hud.setCameraState(cameraRig.getState());
  rootEl.appendChild(hud.element);

  // ---------- Sinkronisasi Mesh & Transform ----------

  function computeGeometryKey(obj: SceneObject): string {
    if (obj.kind === "shape") {
      return `shape:${obj.shape}:${obj.shape === "conveyor" ? obj.dimensions.join(",") : ""}:s${obj.segments ?? 24}:t${obj.text ?? ""}:p${JSON.stringify(obj.params ?? {})}`;
    }
    if (obj.kind === "mesh") {
      return `mesh:${obj.id}:${obj.asset ?? ""}:${obj.mesh?.positions.length ?? 0}`;
    }
    return `group:${obj.id}:r${obj.revision ?? 1}:${JSON.stringify(
      obj.operands.map((op) => [op.id, op.role, op.transform, op.dimensions])
    )}`;
  }

  function getSyncFallbackNormalizedMesh(obj: SceneObject): RawTriangleMesh {
    const key = computeGeometryKey(obj);
    const cached = csgNormalizedCache.get(key);
    if (cached) return cached;

    if (obj.kind === "shape") {
      return buildNormalizedParametricMesh(obj.shape, obj.segments ?? 24, obj.text ?? "RAKIT", obj.params, obj.dimensions);
    }
    if (obj.kind === "mesh" && obj.mesh && obj.mesh.positions.length >= 9) {
      return {
        positions: new Float32Array(obj.mesh.positions),
        indices: obj.mesh.indices
          ? new Uint32Array(obj.mesh.indices)
          : Uint32Array.from({ length: obj.mesh.positions.length / 3 }, (_, i) => i),
      };
    }
    if (obj.kind === "group") {
      const solidOps = obj.operands.filter((o) => o.role !== "hole");
      if (solidOps.length > 0) {
        const meshes = solidOps.map((op) =>
          transformNormalizedMesh(getSyncFallbackNormalizedMesh(op), op.dimensions, op.transform)
        );
        return normalizeWorldMesh(mergeRawMeshes(meshes)).normalized;
      }
    }
    return buildNormalizedParametricMesh("box");
  }

  const _tmpQuatA = new THREE.Quaternion();
  const _tmpQuatB = new THREE.Quaternion();

  function applyEntryTransform(entry: SceneMeshEntry, obj: SceneObject, interpAlpha = 1): void {
    const rt = runtimeStates.get(obj.id);
    const pos = rt?.position ?? obj.transform.position;
    const rotDeg = rt?.rotationDeg ?? obj.transform.rotationDeg;

    const sx = obj.dimensions[0] * (obj.transform.scale?.[0] ?? 1) * (obj.transform.mirror?.x ? -1 : 1);
    const sy = obj.dimensions[1] * (obj.transform.scale?.[1] ?? 1) * (obj.transform.mirror?.y ? -1 : 1);
    const sz = obj.dimensions[2] * (obj.transform.scale?.[2] ?? 1) * (obj.transform.mirror?.z ? -1 : 1);

    entry.pivot.position.set(pos[0], pos[1], pos[2]);
    entry.pivot.rotation.order = "XYZ";
    entry.pivot.rotation.set(
      THREE.MathUtils.degToRad(rotDeg[0]),
      THREE.MathUtils.degToRad(rotDeg[1]),
      THREE.MathUtils.degToRad(rotDeg[2])
    );

    // Jika objek punya pivot joint lokal, geser mesh terhadap pivot agar rotasi memutar di engsel
    const jointPivot = obj.joint?.pivot;
    if (jointPivot) {
      entry.mesh.position.set(-jointPivot[0], -jointPivot[1], obj.transform.mirror?.z ? Math.abs(sz) - jointPivot[2] : -jointPivot[2]);
      entry.pivot.position.set(pos[0] + jointPivot[0], pos[1] + jointPivot[1], pos[2] + jointPivot[2]);
    } else {
      entry.mesh.position.set(0, 0, obj.transform.mirror?.z ? Math.abs(sz) : 0);
    }

    // Physics owns dynamic bodies while it runs: position (object origin) + quaternion.
    // During slow-motion, interpolate smoothly between previous and current fixed ticks at 60 fps.
    const pose = physicsPoses.get(obj.id);
    if (pose) {
      const jp = obj.joint?.pivot ?? [0, 0, 0];
      const prev = interpAlpha < 0.999 ? prevPhysicsPoses.get(obj.id) : undefined;
      const dx = prev ? pose.position[0] - prev.position[0] : 0;
      const dy = prev ? pose.position[1] - prev.position[1] : 0;
      const dz = prev ? pose.position[2] - prev.position[2] : 0;
      if (prev && dx * dx + dy * dy + dz * dz < 10_000) {
        entry.pivot.position.set(
          prev.position[0] + dx * interpAlpha + jp[0],
          prev.position[1] + dy * interpAlpha + jp[1],
          prev.position[2] + dz * interpAlpha + jp[2],
        );
        _tmpQuatA.set(prev.quaternion[0], prev.quaternion[1], prev.quaternion[2], prev.quaternion[3]);
        _tmpQuatB.set(pose.quaternion[0], pose.quaternion[1], pose.quaternion[2], pose.quaternion[3]);
        entry.pivot.quaternion.copy(_tmpQuatA).slerp(_tmpQuatB, interpAlpha);
      } else {
        entry.pivot.position.set(pose.position[0] + jp[0], pose.position[1] + jp[1], pose.position[2] + jp[2]);
        entry.pivot.quaternion.set(pose.quaternion[0], pose.quaternion[1], pose.quaternion[2], pose.quaternion[3]);
      }
    }

    entry.mesh.scale.set(sx, sy, sz);
    if (entry.conveyor) {
      entry.conveyor.group.position.copy(entry.mesh.position);
      entry.conveyor.group.scale.set(sx / obj.dimensions[0], sy / obj.dimensions[1], sz / obj.dimensions[2]);
      entry.conveyor.group.visible = obj.role !== "hole";
    }
    entry.edges.position.copy(entry.mesh.position);
    entry.edges.scale.copy(entry.mesh.scale);

    // Perbarui winding sisi material jika mirror ganjil
    const oddMirror = (sx < 0 ? 1 : 0) + (sy < 0 ? 1 : 0) + (sz < 0 ? 1 : 0);
    const mat = entry.mesh.material as THREE.MeshStandardMaterial;
    if (obj.role !== "hole") {
      mat.side = oddMirror % 2 === 1 ? THREE.DoubleSide : THREE.FrontSide;
      const baseColor = rt?.color ?? obj.color;
      mat.color.set(baseColor);
      const { roughness, metalness } = getMaterialProperties(obj.material);
      mat.roughness = roughness;
      mat.metalness = metalness;
      const glow = rt?.glow ?? 0;
      if (glow > 0) {
        mat.emissive.set(baseColor);
        mat.emissiveIntensity = Math.min(2.5, glow * 1.4);
        if (!entry.glowLight) {
          entry.glowLight = new THREE.PointLight(new THREE.Color(baseColor), glow * 2.2, 120);
          entry.glowLight.position.set(0, 0, Math.abs(sz) * 0.5);
          entry.pivot.add(entry.glowLight);
        } else {
          entry.glowLight.color.set(baseColor);
          entry.glowLight.intensity = glow * 2.2;
          entry.glowLight.visible = true;
        }
      } else {
        const isSelected = !presentationMode && selectedIds.includes(obj.id);
        mat.emissive.set(isSelected ? tokens.accent : "#000000");
        mat.emissiveIntensity = isSelected ? 0.14 : 0;
        if (entry.glowLight) entry.glowLight.visible = false;
      }
    }

    if (rt?.screen && obj.role !== "hole") {
      if (!entry.screen) {
        entry.screen = createScreenView();
        if (entry.screen) entry.pivot.add(entry.screen.mesh);
      }
      const screen = entry.screen;
      if (screen) {
        screen.update(rt.screen);
        const width = Math.min(Math.abs(sx), Math.abs(sy) * screen.aspect) * 0.92;
        screen.mesh.scale.set(width, width / screen.aspect, 1);
        screen.mesh.position.copy(entry.mesh.position);
        screen.mesh.position.z += Math.max(0, sz) + 0.18;
      }
    } else if (entry.screen) {
      entry.screen.dispose();
      entry.screen = undefined;
    }
    entry.pivot.visible = !obj.hidden;
  }

  function replaceEntryGeometry(entry: SceneMeshEntry, normMesh: RawTriangleMesh): void {
    entry.normalizedMesh = normMesh;
    const newGeo = rawMeshToBufferGeometry(normMesh);
    entry.mesh.geometry.dispose();
    entry.mesh.geometry = newGeo;

    const newEdgesGeo = new THREE.EdgesGeometry(newGeo, 28);
    entry.edges.geometry.dispose();
    entry.edges.geometry = newEdgesGeo;
  }

  function createEntry(obj: SceneObject): SceneMeshEntry {
    const key = computeGeometryKey(obj);
    const normMesh = getSyncFallbackNormalizedMesh(obj);
    const geo = rawMeshToBufferGeometry(normMesh);
    const mat = createObjectMaterial(obj.color, obj.material, obj.role, tokens, holeTexture);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = obj.role !== "hole";
    mesh.receiveShadow = obj.role !== "hole";
    mesh.userData.objectId = obj.id;

    const edgesGeo = new THREE.EdgesGeometry(geo, 28);
    const edgesMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(obj.role === "hole" ? tokens.info : tokens.isLight ? "#36453f" : "#111817"),
      transparent: true,
      opacity: obj.role === "hole" ? 0.72 : 0.48,
    });
    const edges = new THREE.LineSegments(edgesGeo, edgesMat);
    edges.renderOrder = 2;

    const pivot = new THREE.Group();
    pivot.name = `obj_${obj.id}`;
    pivot.userData.objectId = obj.id;
    pivot.add(mesh, edges);

    const entry: SceneMeshEntry = {
      id: obj.id,
      pivot,
      mesh,
      edges,
      normalizedMesh: normMesh,
      geometryKey: key,
    };
    syncConveyorView(entry, obj);
    applyEntryTransform(entry, obj);
    objectsRoot.add(pivot);
    return entry;
  }

  function syncConveyorView(entry: SceneMeshEntry, obj: SceneObject): void {
    if (entry.conveyor) {
      entry.pivot.remove(entry.conveyor.group);
      disposeObject3D(entry.conveyor.group);
      delete entry.conveyor;
    }
    if (obj.kind !== "shape" || obj.shape !== "conveyor") return;
    entry.conveyor = createConveyorView(obj, entry.mesh);
    entry.pivot.add(entry.conveyor.group);
  }

  function syncSceneGraph(): void {
    const token = ++sceneSyncToken;
    const activeIds = new Set(sceneDoc.objects.map((o) => o.id));

    // Hapus mesh untuk objek yang tidak ada lagi
    for (const [id, entry] of meshEntries) {
      if (!activeIds.has(id)) {
        entry.screen?.dispose();
        objectsRoot.remove(entry.pivot);
        disposeObject3D(entry.pivot);
        meshEntries.delete(id);
      }
    }

    // Buat atau perbarui mesh
    for (const obj of sceneDoc.objects) {
      const key = computeGeometryKey(obj);
      let entry = meshEntries.get(obj.id);
      if (!entry) {
        entry = createEntry(obj);
        meshEntries.set(obj.id, entry);
      } else {
        // Perbarui material jika role berubah
        const oldIsHole = (entry.mesh.material as THREE.MeshStandardMaterial).depthWrite === false;
        const nextIsHole = obj.role === "hole";
        if (oldIsHole !== nextIsHole) {
          (entry.mesh.material as THREE.Material).dispose();
          entry.mesh.material = createObjectMaterial(obj.color, obj.material, obj.role, tokens, holeTexture);
          entry.mesh.castShadow = !nextIsHole;
          entry.mesh.receiveShadow = !nextIsHole;
          const eMat = entry.edges.material as THREE.LineBasicMaterial;
          eMat.color.set(nextIsHole ? tokens.info : tokens.isLight ? "#36453f" : "#111817");
          eMat.opacity = nextIsHole ? 0.72 : 0.48;
        }
        if (entry.geometryKey !== key) {
          entry.geometryKey = key;
          replaceEntryGeometry(entry, getSyncFallbackNormalizedMesh(obj));
          syncConveyorView(entry, obj);
        }
        applyEntryTransform(entry, obj);
      }

      // Evaluasi CSG asinkron (Worker/WASM) untuk GroupObject & bentuk teknik tanpa memblokir frame pertama
      const needsAsyncCsg =
        !csgNormalizedCache.has(key) &&
        (obj.kind === "group" || (obj.kind === "shape" && isEngineeringShape(obj.shape)));

      if (needsAsyncCsg) {
        const targetEntry = entry;
        const targetObj = cloneSceneObject(obj);
        void (async () => {
          try {
            let evaluated: RawTriangleMesh;
            if (targetObj.kind === "group") {
              const res = await csgService.evaluateGroup(targetObj);
              evaluated = res.mesh;
            } else if (targetObj.kind === "shape" && isEngineeringShape(targetObj.shape)) {
              evaluated = await csgService.buildEngineeringShape(
                targetObj.shape,
                targetObj.segments ?? 24,
                targetObj.params
              );
            } else {
              return;
            }
            if (disposed || token !== sceneSyncToken) return;
            csgNormalizedCache.set(key, evaluated);
            if (meshEntries.get(targetObj.id) === targetEntry && targetEntry.geometryKey === key) {
              replaceEntryGeometry(targetEntry, evaluated);
              rebuildSelectionHighlights();
            }
          } catch (err) {
            if (!disposed) {
              emit("error", {
                message: err instanceof Error ? err.message : String(err),
                cause: err,
              });
            }
          }
        })();
      }
    }

    // Saring selectedIds agar hanya memuat ID yang masih ada
    const filteredSel = selectedIds.filter((id) => activeIds.has(id));
    if (filteredSel.length !== selectedIds.length) {
      selectedIds = filteredSel;
      emit("select", [...selectedIds]);
    }
    if (selectedCableId && !(sceneDoc.cables ?? []).some((c) => c.id === selectedCableId)) {
      selectedCableId = null;
      emit("cableSelect", null);
    }

    rebuildSelectionHighlights();
    overlayManager.invalidate();
    cableManager.invalidate();
  }

  function computeEntryWorldBox(entry: SceneMeshEntry): THREE.Box3 {
    entry.pivot.updateWorldMatrix(true, true);
    return new THREE.Box3().setFromObject(entry.mesh);
  }

  function rebuildSelectionHighlights(): void {
    while (selectionOverlayRoot.children.length > 0) {
      const child = selectionOverlayRoot.children[0]!;
      selectionOverlayRoot.remove(child);
      disposeObject3D(child);
    }

    for (const obj of sceneDoc.objects) {
      const entry = meshEntries.get(obj.id);
      if (!entry) continue;
      applyEntryTransform(entry, preview.get(obj.id) ?? obj);
      if (!presentationMode && selectedIds.includes(obj.id) && !obj.hidden) {
        const frame = editFrame(entry);
        const box = createDashedSelectionBox(new THREE.Box3(frame.half.clone().negate(), frame.half), tokens.accent);
        box.position.copy(frame.center);
        box.quaternion.copy(frame.rotation);
        selectionOverlayRoot.add(box);
      }
    }

  }

  // ---------- Seleksi dan drag pada bidang XY ----------
  function showCableSelection(cableId: string | null): void {
    if (selectedCableId === cableId) return;
    selectedCableId = cableId;
    if (cableId !== null && selectedIds.length > 0) {
      selectedIds = [];
      rebuildSelectionHighlights();
      emit("select", []);
    }
    cableManager.invalidate();
    emit("cableSelect", selectedCableId);
  }

  function showSelection(ids: string[]): void {
    if (ids.length > 0 && selectedCableId !== null) {
      selectedCableId = null;
      cableManager.invalidate();
      emit("cableSelect", null);
    }
    if (selectedIds.length === ids.length && selectedIds.every((id, i) => id === ids[i])) return;
    selectedIds = ids;
    rebuildSelectionHighlights();
    emit("select", [...selectedIds]);
  }

  function findTrayRouteHints(): { trayY?: number; trayZ?: number } {
    const tray = sceneDoc.objects.find((o) => !o.hidden && /cable.?tray|raceway|conduit/i.test(o.id + " " + o.name));
    if (!tray) return {};
    const b = getWorldBoundsForObj(tray);
    return { trayY: b.center[1], trayZ: b.max[2] - 2 };
  }

  function onCanvasPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || gesture || pendingBody || cameraRig.getState().mode === "fly") return;
    rootEl.focus({ preventScroll: true });
    const ray = rayAt(e);
    const raycaster = new THREE.Raycaster();
    raycaster.ray.copy(ray);
    objectsRoot.updateMatrixWorld(true);
    const pickables = [...meshEntries.values()].filter((entry) => entry.pivot.visible).map((entry) => entry.mesh);
    const hit = raycaster.intersectObjects(pickables, false)[0];
    const hitCableId = tool !== "cable" ? cableManager.pickCable(ray) : null;
    if (hitCableId && !hit) {
      pendingBody = { event: e, cableId: hitCableId };
      return;
    }
    // If both cable and object are hit, check if cable is closer to camera
    if (hitCableId && hit) {
      const rcCbl = new THREE.Raycaster();
      rcCbl.ray.copy(ray);
      const cHit = rcCbl.intersectObjects(cableManager.group.children, true)[0];
      if (cHit && cHit.distance <= hit.distance + 4) {
        pendingBody = { event: e, cableId: hitCableId };
        return;
      }
    }
    pendingBody = { event: e, id: hit?.object.userData.objectId as string | undefined, point: hit?.point };
  }

  function onEditPointerMove(e: PointerEvent): void {
    if (gesture?.pointerId === e.pointerId) {
      if (canEdit()) gesture.update(e);
      invalidate(INTERACTION_MS);
      return;
    }
    const pending = pendingBody;
    if (!pending || pending.event.pointerId !== e.pointerId ||
      Math.hypot(e.clientX - pending.event.clientX, e.clientY - pending.event.clientY) < 4) return;
    pendingBody = null;
    const hit = sceneDoc.objects.find((obj) => obj.id === pending.id);
    if (!canEdit() || tool === "cable" || !hit || hit.locked || !pending.point) return;
    if (!selectedIds.includes(hit.id)) showSelection([hit.id]);
    const start = pending.point;
    const normal = movementPlane(rayAt(pending.event));
    const moved = sceneDoc.objects.filter((obj) => selectedIds.includes(obj.id) && !obj.locked && !obj.hidden);
    const movedIds = new Set(moved.map((m) => m.id));
    const startUnionBounds = unionWorldBounds(moved);
    const magnetTargets = collectMagnetTargets(movedIds);
    beginGesture(pending.event, `Move ${moved.length > 1 ? moved.length + " objects" : hit.name}`, (move) => {
      const point = planePoint(rayAt(move), normal, start, 0.045);
      if (!point) return;
      const delta = point.sub(start);
      const [x, y] = hit.transform.position;
      const useX = !move.shiftKey || Math.abs(delta.x) >= Math.abs(delta.y);
      const useY = !move.shiftKey || !useX;
      delta.set(
        useX && Math.abs(delta.x) > 1e-7 ? snapValue(x + delta.x, snapMm) - x : 0,
        useY && Math.abs(delta.y) > 1e-7 ? snapValue(y + delta.y, snapMm) - y : 0,
        0,
      );
      if (magnetEnabled && !move.altKey && startUnionBounds && magnetTargets.length > 0) {
        const candBounds: BoundingBox3 = {
          min: [startUnionBounds.min[0] + delta.x, startUnionBounds.min[1] + delta.y, startUnionBounds.min[2]],
          max: [startUnionBounds.max[0] + delta.x, startUnionBounds.max[1] + delta.y, startUnionBounds.max[2]],
          size: [...startUnionBounds.size],
          center: [startUnionBounds.center[0] + delta.x, startUnionBounds.center[1] + delta.y, startUnionBounds.center[2]],
        };
        const activeAxes: AxisName[] = [];
        if (useX) activeAxes.push("x");
        if (useY) activeAxes.push("y");
        const snapRes = computeMagneticDragSnap(candBounds, magnetTargets, {
          axes: activeAxes,
          autoSurfaceZ: true,
        });
        delta.x += snapRes.correction[0];
        delta.y += snapRes.correction[1];
        delta.z += snapRes.correction[2];
        magnetGuideOverlay.setGuides(snapRes.guides);
        const rect = canvas.getBoundingClientRect();
        hud.setActiveOverlayHint(snapRes.summary ? { x: move.clientX - rect.left, y: move.clientY - rect.top, text: snapRes.summary } : null);
      } else {
        magnetGuideOverlay.clear();
        hud.setActiveOverlayHint(null);
      }
      for (const obj of moved) {
        const updated = copyForPreview(obj);
        shifted(updated, delta);
        preview.set(obj.id, updated);
      }
      rebuildSelectionHighlights();
    });
    onEditPointerMove(e);
  }

  function onEditPointerUp(e: PointerEvent): void {
    if (gesture?.pointerId === e.pointerId) {
      finishGesture(true);
      return;
    }
    const pending = pendingBody;
    if (!pending || pending.event.pointerId !== e.pointerId) return;
    pendingBody = null;
    if (Math.hypot(e.clientX - pending.event.clientX, e.clientY - pending.event.clientY) >= 4) return;
    const { id, cableId } = pending;
    if (tool === "cable" && canEdit()) {
      if (!id) {
        cableStartObjectId = null;
        hud.setActiveOverlayHint(null);
        return;
      }
      if (!cableStartObjectId) {
        cableStartObjectId = id;
        const fromObj = sceneDoc.objects.find((o) => o.id === id);
        const rect = canvas.getBoundingClientRect();
        hud.setActiveOverlayHint({
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          text: `Cable from ${fromObj?.name ?? id} -> click target (Esc cancel)`,
        });
        showSelection([id]);
        return;
      }
      if (cableStartObjectId === id) {
        cableStartObjectId = null;
        hud.setActiveOverlayHint(null);
        return;
      }
      const fromId = cableStartObjectId;
      cableStartObjectId = null;
      hud.setActiveOverlayHint(null);
      const fromObj = sceneDoc.objects.find((o) => o.id === fromId);
      const toObj = sceneDoc.objects.find((o) => o.id === id);
      if (fromObj && toObj) {
        const startPt = resolveCableEndpoint(fromObj, meshEntries.get(fromObj.id));
        const endPt = resolveCableEndpoint(toObj, meshEntries.get(toObj.id));
        const wps = autoRouteCableWaypoints(
          [startPt.x, startPt.y, startPt.z],
          [endPt.x, endPt.y, endPt.z],
          findTrayRouteHints(),
        );
        const palette = ["#38bdf8", "#f59e0b", "#22c55e", "#ef4444", "#a855f7", "#eab308"];
        const color = palette[(sceneDoc.cables?.length ?? 0) % palette.length]!;
        const created = controller.addCable({
          label: `${fromObj.name} -> ${toObj.name}`,
          fromObjectId: fromId,
          toObjectId: id,
          waypoints: wps,
          color,
          routing: "orthogonal",
          radiusMm: 1.8,
        });
        if (created) showCableSelection(created.id);
      }
      return;
    }
    if (cableId) {
      showCableSelection(cableId);
      return;
    }
    if (!id) {
      if (!e.shiftKey) {
        showSelection([]);
        showCableSelection(null);
      }
    } else if (e.shiftKey) {
      showSelection(selectedIds.includes(id) ? selectedIds.filter((key) => key !== id) : [...selectedIds, id]);
    } else {
      showSelection([id]);
    }
  }

  function onEditPointerCancel(e: PointerEvent): void {
    if (e.pointerId === gesture?.pointerId || e.pointerId === pendingBody?.event.pointerId) finishGesture(false);
  }

  const onEditBlur = () => finishGesture(false);
  canvas.addEventListener("pointerdown", onCanvasPointerDown);
  window.addEventListener("pointermove", onEditPointerMove);
  window.addEventListener("pointerup", onEditPointerUp);
  window.addEventListener("pointercancel", onEditPointerCancel);
  window.addEventListener("blur", onEditBlur);

  // ---------- Pintasan Keyboard Lokal Canvas (V/G/R, Delete) ----------
  const onRootKeyDown = (e: KeyboardEvent) => {
    if (presentationMode || cameraRig.getState().mode === "fly") return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") {
      finishGesture(false);
      cableStartObjectId = null;
      hud.setActiveOverlayHint(null);
    }
    const k = e.key.toLowerCase();
    if (k === "v") {
      controller.setTool("select");
    } else if (k === "g") {
      controller.setTool("translate");
    } else if (k === "r") {
      controller.setTool("rotate");
    } else if (k === "c") {
      controller.setTool("cable");
    } else if (k === "m") {
      controller.setMagnetEnabled(!magnetEnabled);
    } else if (k === "d" && selectedIds.length > 0) {
      e.preventDefault();
      controller.dropToSurface([...selectedIds]);
    } else if ((k === "delete" || k === "backspace") && selectedCableId && selectedIds.length === 0) {
      e.preventDefault();
      controller.removeCable(selectedCableId);
    } else if ((k === "delete" || k === "backspace") && selectedIds.length > 0) {
      e.preventDefault();
      controller.remove([...selectedIds]);
    }
  };
  rootEl.addEventListener("keydown", onRootKeyDown);

  // ---------- Helper Emit Command ----------

  function commitMutation(label: string, nextDoc: SceneDoc, nextSelection?: string[]): void {
    finishGesture(false);
    const beforeDoc = sceneDoc;
    const cmd = createWorldCommand(label, mode, beforeDoc, nextDoc);
    if (!cmd) { rebuildSelectionHighlights(); return; }
    sceneDoc = nextDoc;
    if (nextSelection !== undefined) {
      selectedIds = nextSelection;
    }
    syncSceneGraph();
    if (nextSelection !== undefined) {
      emit("select", [...selectedIds]);
    }
    emit("command", cmd);
  }

  // ---------- Resize & Theme Observer ----------

  function doResize(): void {
    if (disposed) return;
    const w = Math.max(100, rootEl.clientWidth || container.clientWidth || 800);
    const h = Math.max(100, rootEl.clientHeight || container.clientHeight || 500);
    renderer.setSize(w, h, false);
    cameraRig.resize(w, h);
  }

  const resizeObserver =
    typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => doResize()) : null;
  resizeObserver?.observe(rootEl);

  function applyTheme(): void {
    tokens = readWorldThemeTokens();
    threeScene.background = new THREE.Color(tokens.canvas);
    hemiLight.intensity = tokens.isLight ? 1.15 : 0.85;
    hemiLight.groundColor.set(tokens.isLight ? 0x9aa89e : 0x26322f);
    keyLight.intensity = tokens.isLight ? 1.45 : 1.7;
    rimLight.intensity = tokens.isLight ? 0.45 : 0.65;
    (shadowPlane.material as THREE.ShadowMaterial).opacity = tokens.isLight ? 0.14 : 0.28;

    threeScene.remove(gridGroup);
    disposeObject3D(gridGroup);
    gridGroup = buildWorkplaneGrid(tokens);
    gridGroup.visible = gridVisible;
    threeScene.add(gridGroup);

    holeTexture?.dispose();
    holeTexture = createHoleStripeTexture(tokens.info, tokens.isLight ? "#d7ebea" : "#223b3b");

    for (const obj of sceneDoc.objects) {
      const entry = meshEntries.get(obj.id);
      if (!entry) continue;
      if (obj.role === "hole") {
        const m = entry.mesh.material as THREE.MeshStandardMaterial;
        m.color.set(tokens.info);
        m.map = holeTexture;
        m.needsUpdate = true;
      }
      const em = entry.edges.material as THREE.LineBasicMaterial;
      em.color.set(obj.role === "hole" ? tokens.info : tokens.isLight ? "#36453f" : "#111817");
    }
    rebuildSelectionHighlights();
    overlayManager.invalidate();
  }

  const stopThemeObserver = observeThemeChanges(() => applyTheme());

  // ---------- Loop Render ----------

  let rafId = 0;
  let lastTime = performance.now();
  // On-demand rendering: full frame rate only while the camera moves or the user interacts;
  // otherwise a slow idle refresh catches async changes (CSG results, runtime state). A
  // continuous loop kept a CPU core busy (and starved the local compile server in headless runs).
  const IDLE_RENDER_MS = 250;
  const INTERACTION_MS = 700;
  let activeUntil = 0;
  let lastRenderAt = -Infinity;
  const camSig = new Float64Array(32);
  const invalidate = (ms = 0): void => {
    activeUntil = Math.max(activeUntil, performance.now() + ms);
  };
  const onInteraction = (): void => invalidate(INTERACTION_MS);
  const interactionEvents = ["pointerdown", "pointermove", "pointerup", "wheel", "keydown", "keyup"] as const;
  for (const ev of interactionEvents) rootEl.addEventListener(ev, onInteraction, { passive: true });
  window.addEventListener("keydown", onInteraction, { passive: true });

  function cameraMoved(): boolean {
    const cam = cameraRig.activeCamera;
    cam.updateMatrixWorld();
    const a = cam.matrixWorld.elements;
    const b = cam.projectionMatrix.elements;
    let moved = false;
    for (let i = 0; i < 16; i++) {
      if (camSig[i] !== a[i] || camSig[16 + i] !== b[i]) moved = true;
      camSig[i] = a[i]!;
      camSig[16 + i] = b[i]!;
    }
    return moved;
  }

  function renderFrame(now: number): void {
    if (disposed) return;
    rafId = requestAnimationFrame(renderFrame);
    const dt = (now - lastTime) / 1000;
    lastTime = now;

    cameraRig.update(dt);
    if (cameraRig.hasActiveMotion()) invalidate(100);
    if (physicsRunning && physics) {
      physicsClock.frame(Math.min(dt, 0.1) * physicsSpeed);
      invalidate(50);
    }
    refreshPhysicsVisuals();
    let overlayObjectMoved = false;
    for (const id of runtimeVisualsDirty) {
      const obj = sceneDoc.objects.find((o) => o.id === id);
      const entry = meshEntries.get(id);
      if (obj && entry) applyEntryTransform(entry, obj);
      if (!physicsRunning && obj && overlayManager.tracksObject(id) && !(obj.kind === "shape" && obj.shape === "conveyor")) {
        overlayObjectMoved = true;
      }
    }
    if (overlayObjectMoved) {
      overlayManager.invalidate();
    }
    runtimeVisualsDirty.clear();

    // Smooth camera tracking when following a 3D object (e.g. a rolling tomato in Clean Simulation View)
    if (followObjectId) {
      const fEntry = meshEntries.get(followObjectId);
      const fObj = sceneDoc.objects.find((o) => o.id === followObjectId);
      if (!fEntry || !fObj || fObj.hidden) {
        followObjectId = null;
        lastFollowCenter = null;
        followPullRemaining = 0;
        emit("followChange", null);
      } else {
        const fBox = computeEntryWorldBox(fEntry);
        if (!fBox.isEmpty()) {
          const center = fBox.getCenter(new THREE.Vector3());
          if (!lastFollowCenter) {
            lastFollowCenter = center.clone();
          } else {
            const dx = center.x - lastFollowCenter.x;
            const dy = center.y - lastFollowCenter.y;
            const dz = center.z - lastFollowCenter.z;
            lastFollowCenter.copy(center);
            if (dx * dx + dy * dy + dz * dz > 1e-8) {
              cameraRig.translateBoth(dx, dy, dz);
              invalidate(50);
            }
          }
          if (followPullRemaining > 0) {
            const pullAlpha = 1 - Math.exp(-10 * Math.min(dt, 0.05));
            const curTarget = cameraRig.orbit.target;
            const px = (center.x - curTarget.x) * pullAlpha;
            const py = (center.y - curTarget.y) * pullAlpha;
            const pz = (center.z - curTarget.z) * pullAlpha;
            cameraRig.translateBoth(px, py, pz);
            followPullRemaining = Math.max(0, followPullRemaining - dt);
            invalidate(50);
          }
        }
      }
    }
    if (!cameraMoved() && now > activeUntil && now - lastRenderAt < IDLE_RENDER_MS) return;
    lastRenderAt = now;

    const overlayProjection = overlayManager.update({
      scene: sceneDoc,
      entries: meshEntries,
      runtimeStates,
      selectedIds,
      tokens,
      canEdit: canEdit(),
      physicsRunning,
      nowMs: now,
    });
    const cableHandles = cableManager.update({
      scene: sceneDoc,
      entries: meshEntries,
      selectedCableId,
      canEdit: canEdit(),
      physicsRunning,
      nowMs: now,
      activity: cableActivity,
    });
    const combinedProjection = cableHandles.length > 0
      ? { ...overlayProjection, handles: [...overlayProjection.handles, ...cableHandles] }
      : overlayProjection;

    renderer.render(threeScene, cameraRig.activeCamera);

    const w = renderer.domElement.clientWidth || width;
    const h = renderer.domElement.clientHeight || height;

    // Proyeksi badge binding & handle dimensi ke overlay SVG
    const primaryId = selectedIds.at(-1);
    const primaryObj = primaryId ? preview.get(primaryId) ?? sceneDoc.objects.find((o) => o.id === primaryId) ?? null : null;
    const primaryEntry = primaryId ? meshEntries.get(primaryId) : undefined;
    const frame = canEdit() && selectedIds.length === 1 && primaryEntry && primaryObj &&
      !primaryObj.hidden && !primaryObj.locked && cameraRig.getState().mode === "orbit" ? editFrame(primaryEntry) : null;

    const badges: { id: string; badge: string; anchor: THREE.Vector3; selected: boolean }[] = [];
    if (mode === "world" && overlayManager.getOptions().visible && overlayProjection.badges.length === 0) {
      for (const obj of sceneDoc.objects) {
        const badge = typeof obj.meta?.badge === "string" ? obj.meta.badge : null;
        if (!badge || obj.hidden) continue;
        const entry = meshEntries.get(obj.id);
        if (!entry) continue;
        const box = computeEntryWorldBox(entry);
        if (box.isEmpty()) continue;
        const center = box.getCenter(new THREE.Vector3());
        badges.push({
          id: obj.id,
          badge,
          anchor: new THREE.Vector3(center.x, center.y, box.max.z),
          selected: selectedIds.includes(obj.id),
        });
      }
    }

    hud.updateFrame(cameraRig.activeCamera, w, h, primaryObj, frame, badges, tool === "rotate", combinedProjection);
  }
  rafId = requestAnimationFrame(renderFrame);

  // ---------- Public Controller ----------

  function getWorldBoundsForObj(obj: SceneObject): BoundingBox3 {
    const entry = meshEntries.get(obj.id);
    if (entry) {
      const box = computeEntryWorldBox(entry);
      if (!box.isEmpty()) {
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        return {
          min: [box.min.x, box.min.y, box.min.z],
          max: [box.max.x, box.max.y, box.max.z],
          size: [size.x, size.y, size.z],
          center: [center.x, center.y, center.z],
        };
      }
    }
    const worldMesh = transformNormalizedMesh(getSyncFallbackNormalizedMesh(obj), obj.dimensions, obj.transform);
    return computeBounds(worldMesh.positions);
  }

  function collectMagnetTargets(excludeIds: ReadonlySet<string>): MagnetTarget[] {
    const out: MagnetTarget[] = [];
    for (const obj of sceneDoc.objects) {
      if (excludeIds.has(obj.id) || obj.hidden || obj.role === "hole") continue;
      out.push({ id: obj.id, name: obj.name, bounds: getWorldBoundsForObj(obj) });
    }
    return out;
  }

  function unionWorldBounds(objs: readonly SceneObject[]): BoundingBox3 | null {
    if (objs.length === 0) return null;
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const obj of objs) {
      const b = getWorldBoundsForObj(obj);
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i]!, b.min[i]!);
        max[i] = Math.max(max[i]!, b.max[i]!);
      }
    }
    return {
      min,
      max,
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      center: [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5],
    };
  }

  const controller: WorldController = {
    setScene(scene: SceneDoc): void {
      finishGesture(false);
      sceneDoc = migrateSceneDoc(scene);
      if (sceneDoc.gridSnapMm && VALID_SNAPS.has(sceneDoc.gridSnapMm)) {
        snapMm = sceneDoc.gridSnapMm;
      }
      runtimeStates.clear();
      runtimeVisualsDirty.clear();
      discardPhysics();
      syncSceneGraph();
      if (physicsRunning) ensurePhysics();
    },

    getScene(): SceneDoc {
      return cloneSceneDoc(sceneDoc);
    },

    on<K extends keyof WorldEvents>(event: K, listener: (payload: WorldEvents[K]) => void): () => void {
      listeners[event].add(listener);
      return () => listeners[event].delete(listener);
    },

    off<K extends keyof WorldEvents>(event: K, listener: (payload: WorldEvents[K]) => void): void {
      listeners[event].delete(listener);
    },

    select(ids: string[]): void {
      finishGesture(false);
      const valid = new Set(sceneDoc.objects.map((o) => o.id));
      selectedIds = [...new Set(ids.filter((id) => valid.has(id)))];
      rebuildSelectionHighlights();
      emit("select", [...selectedIds]);
    },

    getSelection(): string[] {
      return [...selectedIds];
    },

    setMode(nextMode: WorldMode): void {
      mode = nextMode;
      hud.setMode(mode);
      rebuildSelectionHighlights();
    },

    getMode(): WorldMode {
      return mode;
    },

    setTool(nextTool: TransformTool): void {
      tool = nextTool;
      if (nextTool !== "cable") {
        cableStartObjectId = null;
        hud.setActiveOverlayHint(null);
      }
      canvas.dataset.tool = nextTool;
    },

    getTool(): TransformTool {
      return tool;
    },

    setSnap(nextSnap: SnapStepMm): void {
      if (!canEdit() || !VALID_SNAPS.has(nextSnap)) return;
      snapMm = nextSnap;
      const nextDoc = cloneSceneDoc(sceneDoc);
      nextDoc.gridSnapMm = snapMm;
      commitMutation(`Set grid snap ${snapMm} mm`, nextDoc);
    },

    getSnap(): SnapStepMm {
      return snapMm;
    },

    setMagnetEnabled(enabled: boolean): void {
      const next = Boolean(enabled);
      if (magnetEnabled === next) return;
      magnetEnabled = next;
      if (!magnetEnabled) {
        magnetGuideOverlay.clear();
        hud.setActiveOverlayHint(null);
      }
      emit("magnetChange", magnetEnabled);
    },

    isMagnetEnabled(): boolean {
      return magnetEnabled;
    },

    dropToSurface(ids?: string[]): void {
      if (!canEdit()) return;
      const targetIds = ids && ids.length > 0 ? ids : selectedIds;
      const movable = sceneDoc.objects.filter((o) => targetIds.includes(o.id) && !o.locked && !o.hidden);
      if (movable.length === 0) return;
      const exclude = new Set(movable.map((o) => o.id));
      const targets = collectMagnetTargets(exclude);
      const nextDoc = cloneSceneDoc(sceneDoc);
      let changed = false;
      for (const obj of nextDoc.objects) {
        if (!exclude.has(obj.id)) continue;
        const b = getWorldBoundsForObj(obj);
        const dz = computeDropToSurfaceDeltaZ(b, targets);
        if (Math.abs(dz) > 1e-4) {
          obj.transform.position[2] = Number((obj.transform.position[2] + dz).toFixed(4));
          changed = true;
        }
      }
      if (changed) {
        commitMutation(movable.length === 1 ? `Drop ${movable[0]!.name} to surface` : `Drop ${movable.length} objects to surface`, nextDoc);
      }
    },

    magnetSnap(ids: string[], snapMode: MagnetSnapMode): void {
      if (!canEdit()) return;
      const targetIds = ids.length > 0 ? ids : selectedIds;
      const selectedObjs = targetIds
        .map((id) => sceneDoc.objects.find((o) => o.id === id))
        .filter((o): o is SceneObject => Boolean(o && !o.hidden));
      if (selectedObjs.length === 0) return;

      // Single selection: snap against the nearest supporting surface beneath (or closest object)
      if (selectedObjs.length === 1) {
        const obj = selectedObjs[0]!;
        if (obj.locked) return;
        const movingBounds = getWorldBoundsForObj(obj);
        const targets = collectMagnetTargets(new Set([obj.id]));
        // Prefer the highest overlapping support beneath, otherwise closest object in XY
        let anchor: MagnetTarget | null = null;
        let bestScore = Infinity;
        for (const t of targets) {
          const overlap =
            movingBounds.max[0] > t.bounds.min[0] &&
            movingBounds.min[0] < t.bounds.max[0] &&
            movingBounds.max[1] > t.bounds.min[1] &&
            movingBounds.min[1] < t.bounds.max[1];
          const xyDist = Math.hypot(t.bounds.center[0] - movingBounds.center[0], t.bounds.center[1] - movingBounds.center[1]);
          const score = overlap ? -1000 + Math.abs(t.bounds.max[2] - movingBounds.min[2]) : xyDist;
          if (score < bestScore) {
            bestScore = score;
            anchor = t;
          }
        }
        if (!anchor) return;
        const delta = computeMagnetSnapToTarget(movingBounds, anchor.bounds, snapMode);
        if (delta.every((v) => Math.abs(v) < 1e-4)) return;
        const nextDoc = cloneSceneDoc(sceneDoc);
        const editObj = nextDoc.objects.find((o) => o.id === obj.id);
        if (!editObj) return;
        editObj.transform.position = [
          Number((editObj.transform.position[0] + delta[0]).toFixed(4)),
          Number((editObj.transform.position[1] + delta[1]).toFixed(4)),
          Number((editObj.transform.position[2] + delta[2]).toFixed(4)),
        ];
        commitMutation(`Magnet snap ${obj.name} (${snapMode})`, nextDoc);
        return;
      }

      // Multi-selection: last selected object is the anchor; earlier unlocked objects snap to it
      const anchorObj = selectedObjs.at(-1)!;
      const anchorBounds = getWorldBoundsForObj(anchorObj);
      const nextDoc = cloneSceneDoc(sceneDoc);
      let changed = false;
      for (const obj of selectedObjs.slice(0, -1)) {
        if (obj.locked) continue;
        const delta = computeMagnetSnapToTarget(getWorldBoundsForObj(obj), anchorBounds, snapMode);
        if (delta.every((v) => Math.abs(v) < 1e-4)) continue;
        const editObj = nextDoc.objects.find((o) => o.id === obj.id);
        if (!editObj) continue;
        editObj.transform.position = [
          Number((editObj.transform.position[0] + delta[0]).toFixed(4)),
          Number((editObj.transform.position[1] + delta[1]).toFixed(4)),
          Number((editObj.transform.position[2] + delta[2]).toFixed(4)),
        ];
        changed = true;
      }
      if (changed) {
        commitMutation(`Magnet snap (${snapMode}) to ${anchorObj.name}`, nextDoc);
      }
    },

    setRulerVisible(visible: boolean): void {
      hud.setRulerVisible(visible);
    },

    setEditingEnabled(enabled: boolean): void {
      editingEnabled = enabled;
      if (!enabled) { finishGesture(false); hud.closeDimensionEditor(); }
      rootEl.classList.toggle("rk3d-readonly", !canEdit());
    },

    workplanePoint(clientX?: number, clientY?: number): Vec3 | null {
      const rect = canvas.getBoundingClientRect();
      const x = clientX ?? rect.left + rect.width / 2;
      const y = clientY ?? rect.top + rect.height / 2;
      if (!rect.width || !rect.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
      const ray = pointerRay(cameraRig.activeCamera, rect, x, y);
      // With Magnet ON during pointer drop, land directly onto a hovered top surface if pointer strikes one
      if (magnetEnabled && clientX !== undefined && clientY !== undefined) {
        const rc = new THREE.Raycaster();
        rc.ray.copy(ray);
        objectsRoot.updateMatrixWorld(true);
        const pickables = [...meshEntries.values()]
          .filter((entry) => entry.pivot.visible)
          .map((entry) => entry.mesh);
        const surfHit = rc.intersectObjects(pickables, false)[0];
        if (surfHit && surfHit.face) {
          const worldNormal = surfHit.face.normal.clone().transformDirection(surfHit.object.matrixWorld).normalize();
          if (worldNormal.z > 0.5) {
            return [
              snapValue(surfHit.point.x, snapMm),
              snapValue(surfHit.point.y, snapMm),
              Number(surfHit.point.z.toFixed(2)),
            ];
          }
        }
      }
      const normal = movementPlane(ray);
      const hit = planePoint(ray, normal, normal === VERTICAL ? new THREE.Vector3() : cameraRig.orbit.target);
      if (hit) return [snapValue(hit.x, snapMm), snapValue(hit.y, snapMm), 0];
      if (clientX !== undefined) return null;
      return [snapValue(cameraRig.orbit.target.x, snapMm), snapValue(cameraRig.orbit.target.y, snapMm), 0];
    },

    setCameraMode(camMode: CameraMode): void {
      finishGesture(false);
      cameraRig.setMode(camMode);
      rebuildSelectionHighlights();
    },

    setCameraSpeed(multiplier: number): void {
      cameraRig.setSpeed(multiplier);
    },

    setProjection(projection: ProjectionMode): void {
      cameraRig.setProjection(projection);
    },

    fit(target: "selection" | "all"): void {
      const box = new THREE.Box3();
      const ids = target === "selection" && selectedIds.length > 0 ? selectedIds : sceneDoc.objects.map((o) => o.id);
      for (const id of ids) {
        const entry = meshEntries.get(id);
        if (entry && entry.pivot.visible) {
          box.union(computeEntryWorldBox(entry));
        }
      }
      cameraRig.fitBox(box);
    },

    viewFrom(preset: ViewPreset): void {
      cameraRig.viewFrom(preset);
    },

    resetCamera(): void {
      followObjectId = null;
      lastFollowCenter = null;
      followPullRemaining = 0;
      emit("followChange", null);
      cameraRig.reset();
    },

    setPresentationMode(enabled: boolean): void {
      const next = Boolean(enabled);
      if (presentationMode === next) return;
      presentationMode = next;
      if (next) {
        finishGesture(false);
        hud.closeDimensionEditor();
      } else if (followObjectId !== null) {
        followObjectId = null;
        lastFollowCenter = null;
        followPullRemaining = 0;
        emit("followChange", null);
      }
      rootEl.classList.toggle("rk3d-clean", next);
      rootEl.classList.toggle("rk3d-readonly", !canEdit());
      cameraRig.setPresentationMode(next);
      rebuildSelectionHighlights();
      overlayManager.invalidate();
    },

    isPresentationMode(): boolean {
      return presentationMode;
    },

    setGridVisible(visible: boolean): void {
      gridVisible = Boolean(visible);
      gridGroup.visible = gridVisible;
    },

    isGridVisible(): boolean {
      return gridVisible;
    },

    setFollowObject(id: string | null): void {
      const validId = id && sceneDoc.objects.some((o) => o.id === id && !o.hidden) ? id : null;
      if (followObjectId === validId) return;
      followObjectId = validId;
      lastFollowCenter = null;
      followPullRemaining = validId ? 0.55 : 0;
      if (validId) {
        const entry = meshEntries.get(validId);
        if (entry) {
          const box = computeEntryWorldBox(entry);
          if (!box.isEmpty()) lastFollowCenter = box.getCenter(new THREE.Vector3());
        }
      }
      emit("followChange", followObjectId);
    },

    getFollowObject(): string | null {
      return followObjectId;
    },

    captureSnapshot(): string {
      renderer.render(threeScene, cameraRig.activeCamera);
      return renderer.domElement.toDataURL("image/png");
    },

    getCameraSnapshot(): CameraPoseSnapshot {
      return {
        ...cameraRig.getState(),
        position: cameraRig.getPosition(),
        target: cameraRig.getTarget(),
        followObjectId,
      };
    },

    setPhysicsRunning(running: boolean): void {
      physicsRunning = running;
      if (running) {
        finishGesture(false);
        ensurePhysics();
        physicsClock.flush();
      }
      rootEl.classList.toggle("rk3d-readonly", !canEdit());
    },

    resetPhysics(): void {
      physicsClock.reset();
      discardPhysics();
      if (physicsRunning) ensurePhysics();
    },

    advancePhysics(seconds: number | null, apply?: () => void, options?: { force?: boolean }): void {
      if (options?.force && !physics) ensurePhysics();
      physicsClock.advance(seconds, apply, options);
    },

    setPhysicsSpeed(multiplier: number): void {
      physicsSpeed = Math.min(4, Math.max(0.05, Number.isFinite(multiplier) ? multiplier : 1));
    },

    setConveyorRunning(objectId: string, running: boolean): void {
      conveyorOverrides.set(objectId, running);
      physics?.setConveyorRunning(objectId, running);
    },

    isPhysicsRunning(): boolean {
      return physicsRunning;
    },

    physicsBodies(): PhysicsBodySnapshot[] {
      return physics?.bodySnapshots() ?? [];
    },

    setSensors(specs: readonly SensorSpec[]): void {
      sensors = specs;
      physics?.setSensors(sensors);
    },

    setOverlays(items: readonly WorldOverlayItem[], links: readonly WorldOverlayLink[] = []): void {
      overlayManager.setOverlays(items, links);
    },

    setOverlayOptions(patch: Partial<WorldOverlayOptions>): void {
      overlayManager.setOptions(patch);
      const optsNow = overlayManager.getOptions();
      cableManager.setVisible(optsNow.visible && optsNow.cables !== false);
    },

    getOverlayOptions(): WorldOverlayOptions {
      return overlayManager.getOptions();
    },

    selectCable(id: string | null): void {
      if (id && !(sceneDoc.cables ?? []).some((c) => c.id === id)) {
        showCableSelection(null);
        return;
      }
      showCableSelection(id);
    },

    getSelectedCable(): string | null {
      return selectedCableId;
    },

    addCable(cable: Omit<SceneCable, "id"> & { id?: string }): SceneCable | null {
      if (!canEdit()) return null;
      const fromExists = sceneDoc.objects.some((o) => o.id === cable.fromObjectId);
      const toExists = sceneDoc.objects.some((o) => o.id === cable.toObjectId);
      if (!fromExists || !toExists) return null;
      const nextDoc = cloneSceneDoc(sceneDoc);
      const created: SceneCable = {
        ...structuredClone(cable),
        id: cable.id ?? generateObjectId("cbl"),
        waypoints: cable.waypoints.map((w) => [...w] as Vec3),
        radiusMm: cable.radiusMm ?? 1.8,
        routing: cable.routing ?? "orthogonal",
      };
      nextDoc.cables = [...(nextDoc.cables ?? []), created];
      commitMutation(`Add cable ${created.label ?? created.id}`, nextDoc);
      return structuredClone(created);
    },

    updateCable(id: string, patch: Partial<Omit<SceneCable, "id">>): SceneCable | null {
      if (!canEdit()) return null;
      const idx = (sceneDoc.cables ?? []).findIndex((c) => c.id === id);
      if (idx < 0) return null;
      const nextDoc = cloneSceneDoc(sceneDoc);
      const cur = nextDoc.cables![idx]!;
      const updated: SceneCable = {
        ...cur,
        ...structuredClone(patch),
        id: cur.id,
      };
      nextDoc.cables![idx] = updated;
      commitMutation(`Edit cable ${updated.label ?? updated.id}`, nextDoc);
      return structuredClone(updated);
    },

    removeCable(id: string): void {
      if (!canEdit()) return;
      const existing = sceneDoc.cables ?? [];
      if (!existing.some((c) => c.id === id)) return;
      const nextDoc = cloneSceneDoc(sceneDoc);
      const remaining = (nextDoc.cables ?? []).filter((c) => c.id !== id);
      if (remaining.length > 0) nextDoc.cables = remaining;
      else delete nextDoc.cables;
      if (selectedCableId === id) {
        selectedCableId = null;
        emit("cableSelect", null);
      }
      commitMutation("Remove cable", nextDoc);
    },

    autoWireBindings(
      bindings: readonly { partId: string; objectId: string; mapping: string }[],
      hubObjectId?: string,
    ): SceneCable[] {
      if (!canEdit()) return [];
      const hub =
        (hubObjectId ? sceneDoc.objects.find((o) => o.id === hubObjectId) : undefined) ??
        sceneDoc.objects.find((o) => !o.hidden && /control.?box|controller|plc|arduino/i.test(o.id + " " + o.name));
      const trayHints = findTrayRouteHints();
      const existing = sceneDoc.cables ?? [];
      const created: SceneCable[] = [];
      const paletteSensor = ["#38bdf8", "#84cc16", "#ef4444", "#2dd4bf", "#a855f7"];
      const paletteActuator = ["#f59e0b", "#fb923c", "#f97316", "#eab308", "#ec4899"];
      let sIdx = 0;
      let aIdx = 0;

      const hasPair = (a: string, b: string) =>
        [...existing, ...created].some(
          (c) => (c.fromObjectId === a && c.toObjectId === b) || (c.fromObjectId === b && c.toObjectId === a),
        );

      if (hub) {
        for (const b of bindings) {
          if (b.objectId === hub.id || hasPair(hub.id, b.objectId)) continue;
          const target = sceneDoc.objects.find((o) => o.id === b.objectId && !o.hidden);
          if (!target) continue;
          const isSensor = b.mapping.startsWith("sensor:");
          const startPt = resolveCableEndpoint(hub, meshEntries.get(hub.id));
          const endPt = resolveCableEndpoint(target, meshEntries.get(target.id));
          const wps = autoRouteCableWaypoints(
            [startPt.x, startPt.y, startPt.z],
            [endPt.x, endPt.y, endPt.z],
            trayHints,
          );
          created.push({
            id: generateObjectId("cbl"),
            label: `${b.partId} (${target.name})`,
            fromObjectId: hub.id,
            toObjectId: target.id,
            waypoints: wps,
            color: isSensor ? paletteSensor[sIdx++ % paletteSensor.length]! : paletteActuator[aIdx++ % paletteActuator.length]!,
            radiusMm: 1.8,
            routing: "orthogonal",
            partId: b.partId,
            signalKind: isSensor ? "sensor" : "actuator",
          });
        }
      } else {
        // Without a control box, connect sensors directly to actuators
        const sensorsList = bindings.filter((b) => b.mapping.startsWith("sensor:"));
        const actuatorsList = bindings.filter((b) => !b.mapping.startsWith("sensor:"));
        for (const s of sensorsList) {
          const sObj = sceneDoc.objects.find((o) => o.id === s.objectId && !o.hidden);
          if (!sObj) continue;
          for (const a of actuatorsList) {
            if (s.objectId === a.objectId || hasPair(s.objectId, a.objectId)) continue;
            const aObj = sceneDoc.objects.find((o) => o.id === a.objectId && !o.hidden);
            if (!aObj) continue;
            const startPt = resolveCableEndpoint(sObj, meshEntries.get(sObj.id));
            const endPt = resolveCableEndpoint(aObj, meshEntries.get(aObj.id));
            const wps = autoRouteCableWaypoints(
              [startPt.x, startPt.y, startPt.z],
              [endPt.x, endPt.y, endPt.z],
              trayHints,
            );
            created.push({
              id: generateObjectId("cbl"),
              label: `${s.partId} -> ${a.partId}`,
              fromObjectId: s.objectId,
              toObjectId: a.objectId,
              waypoints: wps,
              color: paletteActuator[aIdx++ % paletteActuator.length]!,
              radiusMm: 1.8,
              routing: "smooth",
              partId: a.partId,
              signalKind: "signal",
            });
          }
        }
      }
      if (created.length === 0) return [];
      const nextDoc = cloneSceneDoc(sceneDoc);
      nextDoc.cables = [...existing, ...created];
      commitMutation(`Auto-wire ${created.length} 3D cables`, nextDoc);
      return structuredClone(created);
    },

    setCableActivity(activity: CableRuntimeActivity): void {
      cableActivity = activity;
    },

    setObjectState(id: string, state: ObjectRuntimeState): void {
      const prev = runtimeStates.get(id) ?? {};
      runtimeStates.set(id, { ...prev, ...state });
      if ("conveyorSpeedMmS" in state && prev.conveyorSpeedMmS !== state.conveyorSpeedMmS) {
        physics?.setConveyorSpeed(id, state.conveyorSpeedMmS);
      }
      runtimeVisualsDirty.add(id);
    },

    clearObjectState(id?: string): void {
      if (id) {
        runtimeStates.delete(id);
        physics?.setConveyorSpeed(id, undefined);
        runtimeVisualsDirty.add(id);
      } else {
        for (const id of runtimeStates.keys()) {
          physics?.setConveyorSpeed(id, undefined);
          runtimeVisualsDirty.add(id);
        }
        runtimeStates.clear();
      }
    },

    addShape(
      kind: ParametricShapeKind,
      at?: Vec3,
      overrides: Partial<Omit<ShapeObject, "kind" | "shape">> = {}
    ): ShapeObject {
      if (!canEdit()) throw new Error(editHint);
      const nextDoc = cloneSceneDoc(sceneDoc);
      const pos: Vec3 = at
        ? [snapValue(at[0], snapMm), snapValue(at[1], snapMm), snapValue(at[2], snapMm)]
        : controller.workplanePoint() ?? [0, 0, 0];
      const baseName = overrides.name ?? createDefaultShapeObject(kind).name;
      const shape = createDefaultShapeObject(kind, {
        ...overrides,
        name: uniqueObjectName(nextDoc, baseName),
        transform: {
          ...overrides.transform,
          position: overrides.transform?.position ?? pos,
          rotationDeg: overrides.transform?.rotationDeg ?? [0, 0, 0],
        },
      });
      nextDoc.objects.push(shape);
      commitMutation(`Add ${shape.name}`, nextDoc, [shape.id]);
      return cloneSceneObject(shape);
    },

    updateObject(id: string, patch: ObjectUpdatePatch): SceneObject | null {
      if (!canEdit()) return null;
      const { nextDoc, updated } = applyObjectUpdate(sceneDoc, id, patch);
      if (!updated) return null;
      commitMutation(`Update ${updated.name}`, nextDoc);
      return cloneSceneObject(updated);
    },

    setRole(ids: string[], role: ObjectRole): void {
      if (!canEdit()) return;
      const { nextDoc, touched } = setRoleInDoc(sceneDoc, ids, role);
      if (touched.length === 0) return;
      commitMutation(`Set ${touched.length === 1 ? "object" : `${touched.length} objects`} to ${role}`, nextDoc);
    },

    setColor(ids: string[], color: string): void {
      if (!canEdit()) return;
      const objects = sceneDoc.objects.map((obj) => ids.includes(obj.id) && !obj.locked ? { ...obj, color } : obj);
      commitMutation("Set selection color", { ...sceneDoc, objects });
    },

    async group(ids: string[]): Promise<GroupObject | null> {
      if (!canEdit()) return null;
      const chosen = sceneDoc.objects.filter((o) => ids.includes(o.id) && !o.locked);
      const solids = chosen.filter((o) => o.role !== "hole");
      const holes = chosen.filter((o) => o.role === "hole");
      if (chosen.length < 2 || solids.length === 0) {
        const msg = "Pilih minimal 1 objek Solid dan 1 objek lain untuk Group.";
        emit("error", { message: msg });
        return null;
      }

      try {
        const csgRes = await csgService.evaluateOperands(chosen);
        if (!canEdit() || chosen.some((obj) => !sceneDoc.objects.includes(obj))) return null;
        const norm = normalizeWorldMesh(csgRes.mesh);

        const nextDoc = cloneSceneDoc(sceneDoc);
        const groupId = generateObjectId("grp");
        const groupObj: GroupObject = {
          id: groupId,
          name: uniqueObjectName(nextDoc, "Group"),
          kind: "group",
          parentId: null,
          transform: {
            position: [
              Number(norm.position[0].toFixed(4)),
              Number(norm.position[1].toFixed(4)),
              Number(norm.position[2].toFixed(4)),
            ],
            rotationDeg: [0, 0, 0],
          },
          dimensions: [
            Number(norm.dimensions[0].toFixed(4)),
            Number(norm.dimensions[1].toFixed(4)),
            Number(norm.dimensions[2].toFixed(4)),
          ],
          color: solids[0]!.color,
          material: solids[0]!.material ?? "aluminium",
          role: "solid",
          physics: { ...solids[0]!.physics },
          operands: chosen.map(cloneSceneObject),
          revision: 1,
          originalBounds: {
            position: [...norm.position] as Vec3,
            dimensions: [...norm.dimensions] as Vec3,
          },
        };

        // Simpan hasil CSG yang baru saja dievaluasi langsung ke cache render!
        csgNormalizedCache.set(computeGeometryKey(groupObj), norm.normalized);

        const chosenSet = new Set(chosen.map((c) => c.id));
        nextDoc.objects = nextDoc.objects.filter((o) => !chosenSet.has(o.id));
        nextDoc.objects.push(groupObj);

        commitMutation(
          holes.length > 0 ? "Subtract hole and group" : "Group solids",
          nextDoc,
          [groupObj.id]
        );
        return cloneSceneObject(groupObj);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        emit("error", { message: msg, cause: err });
        return null;
      }
    },

    ungroup(id: string): SceneObject[] | null {
      if (!canEdit()) return null;
      const { nextDoc, restored } = ungroupObjectInDoc(sceneDoc, id);
      if (restored.length === 0) return null;
      commitMutation("Ungroup", nextDoc, restored.map((r) => r.id));
      return restored.map(cloneSceneObject);
    },

    duplicate(ids?: string[], offset: Vec3 = [10, 0, 0]): SceneObject[] {
      if (!canEdit()) return [];
      const targetIds = ids && ids.length > 0 ? ids : selectedIds;
      if (targetIds.length === 0) return [];
      const { nextDoc, created } = duplicateObjectsInDoc(sceneDoc, targetIds, offset);
      if (created.length === 0) return [];
      commitMutation(`Duplicate ${created.length === 1 ? created[0]!.name : `${created.length} objects`}`, nextDoc, created.map((c) => c.id));
      return created.map(cloneSceneObject);
    },

    mirror(axisOrIds: AxisName | string[], maybeAxis?: AxisName): void {
      if (!canEdit()) return;
      const ids = Array.isArray(axisOrIds) ? axisOrIds : selectedIds;
      const axis: AxisName = Array.isArray(axisOrIds) ? (maybeAxis ?? "x") : axisOrIds;
      if (ids.length === 0) return;
      const { nextDoc, touched } = mirrorObjectsInDoc(sceneDoc, ids, axis);
      if (touched.length === 0) return;
      commitMutation(`Mirror on ${axis.toUpperCase()}`, nextDoc);
    },

    align(ids: string[], axis: AxisName, alignMode: AlignMode): void {
      if (!canEdit()) return;
      const targetIds = ids.length > 0 ? ids : selectedIds;
      if (targetIds.length < 2) return;
      const { nextDoc, touched } = alignObjectsInDoc(sceneDoc, targetIds, axis, alignMode, getWorldBoundsForObj);
      if (touched.length === 0) return;
      commitMutation(`Align ${targetIds.length} objects (${axis.toUpperCase()} ${alignMode})`, nextDoc);
    },

    array(id: string, count: number, offset: Vec3): SceneObject[] {
      if (!canEdit()) return [];
      const { nextDoc, created } = arrayObjectInDoc(sceneDoc, id, count, offset);
      if (created.length === 0) return [];
      commitMutation(`Array (${count} copies)`, nextDoc, [id, ...created.map((c) => c.id)]);
      return created.map(cloneSceneObject);
    },

    remove(ids: string[]): void {
      if (!canEdit()) return;
      const targetIds = ids.length > 0 ? ids : selectedIds;
      if (targetIds.length === 0) return;
      const { nextDoc, removedIds } = removeObjectsInDoc(sceneDoc, targetIds);
      if (removedIds.length === 0) return;
      const removedSet = new Set(removedIds);
      const nextSel = selectedIds.filter((s) => !removedSet.has(s));
      commitMutation(`Delete ${removedIds.length === 1 ? "object" : `${removedIds.length} objects`}`, nextDoc, nextSel);
    },

    async importMesh(options: ImportMeshOptions): Promise<MeshObject> {
      if (!canEdit()) throw new Error(editHint);
      const source = sceneDoc;
      const meshObj = await importModelToMeshObject(options);
      if (!canEdit()) throw new Error(editHint);
      if (source !== sceneDoc) throw new Error("The scene changed during import. Try again.");
      const nextDoc = cloneSceneDoc(sceneDoc);
      meshObj.name = uniqueObjectName(nextDoc, meshObj.name);
      nextDoc.objects.push(meshObj);
      commitMutation(`Import ${options.fileName}`, nextDoc, [meshObj.id]);
      return cloneSceneObject(meshObj);
    },

    exportMesh(
      format: "stl" | "obj",
      options: { ids?: string[]; binary?: boolean; name?: string } = {}
    ): string | Uint8Array {
      const requestedIds =
        options.ids && options.ids.length > 0
          ? options.ids
          : selectedIds.length > 0
          ? selectedIds
          : sceneDoc.objects.filter((o) => o.role !== "hole" && !o.hidden).map((o) => o.id);

      const meshes: RawTriangleMesh[] = [];
      for (const id of requestedIds) {
        const obj = sceneDoc.objects.find((o) => o.id === id);
        if (!obj) continue;
        const entry = meshEntries.get(id);
        const normMesh = entry?.normalizedMesh ?? getSyncFallbackNormalizedMesh(obj);
        meshes.push(transformNormalizedMesh(normMesh, obj.dimensions, obj.transform));
      }

      if (meshes.length === 0) {
        throw new Error("Tidak ada geometri solid yang dipilih untuk diekspor.");
      }

      const merged = mergeRawMeshes(meshes);
      const exportName = (options.name ?? "rakit_model").replace(/[^a-zA-Z0-9_-]/g, "_");
      if (format === "obj") {
        return exportMeshToObj(merged, exportName);
      }
      if (options.binary) {
        return exportMeshToStlBinary(merged, exportName);
      }
      return exportMeshToStlAscii(merged, exportName);
    },

    refreshTheme(): void {
      applyTheme();
    },

    resize(): void {
      doResize();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      physicsClock.reset();
      cancelAnimationFrame(rafId);
      physics?.dispose();
      physics = null;
      for (const ev of interactionEvents) rootEl.removeEventListener(ev, onInteraction);
      window.removeEventListener("keydown", onInteraction);
      stopThemeObserver();
      resizeObserver?.disconnect();
      canvas.removeEventListener("pointerdown", onCanvasPointerDown);
      window.removeEventListener("pointermove", onEditPointerMove);
      window.removeEventListener("pointerup", onEditPointerUp);
      window.removeEventListener("pointercancel", onEditPointerCancel);
      window.removeEventListener("blur", onEditBlur);
      rootEl.removeEventListener("keydown", onRootKeyDown);
      cameraRig.dispose();
      hud.dispose();
      overlayManager.dispose();
      magnetGuideOverlay.dispose();
      cableManager.dispose();
      csgService.dispose();
      holeTexture?.dispose();
      for (const entry of meshEntries.values()) entry.screen?.dispose();
      disposeObject3D(threeScene);
      renderer.dispose();
      rootEl.remove();
    },
  };

  // Any public call (setScene, setObjectState, select, tool changes…) redraws on the next frame.
  for (const key of Object.keys(controller) as (keyof WorldController)[]) {
    const fn = controller[key] as unknown;
    if (typeof fn !== "function" || key === "dispose" || key === "on" || key === "off") continue;
    (controller as unknown as Record<string, unknown>)[key] = (...args: unknown[]) => {
      invalidate(50);
      const result = (fn as (...a: unknown[]) => unknown).apply(controller, args);
      if (result instanceof Promise) void result.then(() => invalidate(50), () => invalidate(50));
      return result;
    };
  }

  return controller;
}
