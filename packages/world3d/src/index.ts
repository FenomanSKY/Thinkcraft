// [Diubah oleh Gemini - 2026-12-12] Ekspor tipe CameraPoseSnapshot untuk fitur Clean Simulation View.
// [Diubah oleh Gemini - 2026-12-07] Ekspor API fitur Magnet snap & align 3D serta helper objectGasPpm.
// [Diubah oleh Gemini - 2026-12-06] Ekspor tipe dan helper overlay visual sensor, connector, dan hubungan 3D.
// [Diubah oleh Codex - 2026-11-30] Ekspor kontrak sensor binding dan layar.
// [Diubah oleh Codex - 2026-11-29] Ekspor katalog dan parameter conveyor untuk UI dan asisten
// [Diubah oleh Gemini - 2026-11-29] Pintu ekspor publik paket @rakit/world3d (framework-agnostic, tanpa React)

export {
  SCENE_DOC_VERSION,
  PARAMETRIC_SHAPE_KINDS,
  ENGINEERING_SHAPE_KINDS,
  MATERIAL_KINDS,
  DEFAULT_SHAPE_COLORS,
  DEFAULT_SHAPE_DIMENSIONS,
  SHAPE_DISPLAY_NAMES,
  generateObjectId,
  isMagnet,
  objectGasPpm,
  createEmptySceneDoc,
  createDefaultShapeObject,
  migrateSceneDoc,
  type Vec3,
  type AxisName,
  type AlignMode,
  type SnapStepMm,
  type ImportUnit,
  type ImportFormat,
  type ParametricShapeKind,
  type ObjectRole,
  type MaterialKind,
  type PhysicsBodyType,
  type JointType,
  type PhysicsSpec,
  type JointSpec,
  type MirrorSpec,
  type TransformSpec,
  type MeshData,
  type SceneObjectBase,
  type ShapeObject,
  type GroupObject,
  type MeshObject,
  type SceneObject,
  type CableRouteMode,
  type CableSignalKind,
  type SceneCable,
  type SceneDoc,
  type ScenePatch,
  type WorldCommand,
  type ObjectRuntimeState,
  type ScreenState,
} from "./scene-types.js";

export {
  cloneSceneDoc,
  cloneSceneObject,
  diffScene,
  isEmptyPatch,
  createWorldCommand,
  applyScenePatch,
  applyCommand,
  revertCommand,
} from "./scene-patch.js";

export {
  uniqueObjectName,
  applyObjectUpdate,
  duplicateObjectsInDoc,
  mirrorObjectsInDoc,
  alignObjectsInDoc,
  arrayObjectInDoc,
  removeObjectsInDoc,
  setRoleInDoc,
  ungroupObjectInDoc,
  type ObjectUpdatePatch,
} from "./scene-ops.js";

export {
  computeBounds,
  computeSignedVolume,
  weldVertices,
  ensureOutwardWinding,
  transformNormalizedMesh,
  normalizeWorldMesh,
  expandToTrianglePositions,
  mergeRawMeshes,
  type RawTriangleMesh,
  type BoundingBox3,
} from "./geometry/mesh-math.js";

export {
  buildBoxRaw,
  buildNormalizedParametricMesh,
  buildShapeWorldMesh,
} from "./geometry/parametric.js";

export {
  initManifold,
  clearCsgCache,
  getCsgCacheSize,
  buildEngineeringShapeCsg,
  evaluateBooleanOperands,
  evaluateGroupNormalizedCsg,
  resolveObjectWorldMesh,
  computeObjectGeometryKey,
  type CsgEvalResult,
} from "./csg/manifold-csg.js";

export { CsgService } from "./csg/csg-service.js";

export {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_TRIANGLES,
  UNIT_TO_MM,
  parseStl,
  parseObj,
  parse3mf,
  parseModelBuffer,
  importModelToMeshObject,
  exportMeshToStlAscii,
  exportMeshToStlBinary,
  exportMeshToObj,
  type ParsedModel,
  type ImportMeshOptions,
} from "./io/mesh-io.js";

export {
  readWorldThemeTokens,
  observeThemeChanges,
  type WorldThemeTokens,
} from "./theme.js";

export type {
  CameraMode,
  ProjectionMode,
  ViewPreset,
  CameraStateSnapshot,
  CameraPoseSnapshot,
} from "./viewport/camera-rig.js";

export {
  computeMagneticDragSnap,
  computeDropToSurfaceDeltaZ,
  computeMagnetSnapToTarget,
  type MagnetGuideLine,
  type MagnetSnapMode,
  type MagnetSnapResult,
  type MagnetTarget,
} from "./viewport/magnet.js";

export {
  autoRouteCableWaypoints,
  buildCableCurve,
  type CableRuntimeActivity,
} from "./viewport/cables.js";

export {
  createWorld,
  type WorldMode,
  type TransformTool,
  type WorldOptions,
  type WorldEvents,
  type WorldController,
} from "./world.js";

export {
  PhysicsEngine,
  initPhysics,
  eulerXYZToQuat,
  PHYSICS_STEP,
  type PhysicsPose,
  type ConveyorSpec,
  type PhysicsOptions,
} from "./physics/physics.js";

export { MATERIAL_CATALOG, resolveMaterial, objectMassKg, type PhysicalMaterial } from "./physics/materials.js";
export { beltAxialStiffness, conveyorLayout, type ConveyorLayout } from "./geometry/conveyor.js";

export { IMU_INPUTS, type SensorKind, type SensorSpec, type SensorEvent } from "./physics/sensor-types.js";

export {
  DEFAULT_OVERLAY_OPTIONS,
  RAY_AXIS_CYCLE,
  rayAxisLabel,
  nextRayAxis,
  rayAxisToLocalVec,
  jointAxisIndex,
  computeAngleSweep,
  angleParamsFromLimits,
  computeProtractorBasis,
  angleDegFromPointerRay,
  distanceAlongAxisFromRay,
  inferMountLinks,
  type WorldOverlayKind,
  type WorldOverlayItem,
  type WorldOverlayLink,
  type WorldOverlayOptions,
  type VisualAdjustEvent,
  type AngleSweepSpec,
} from "./viewport/overlays.js";
