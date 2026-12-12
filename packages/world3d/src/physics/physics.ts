// [Diubah oleh Gemini - 2026-12-07] Tambah sampling sensor gas 3D (MQ-2) berdasarkan jarak dan emisi gasPpm objek.
// [Diubah oleh Gemini - 2026-12-06] Dukung parameter rangeMm opsional pada sensor distance (HC-SR04) dan color (TCS3200).
// [Diubah oleh Codex - 2026-11-30] Sampel sensor binding dari pose, kecepatan, collider, atau impuls tiap substep.
// [Diubah oleh Codex - 2026-11-30] Bagikan batas substep clock dan sediakan snapshot rigid body untuk hook DEV.
// [Diubah oleh Codex - 2026-11-29] Massa dan kontak material, traksi Coulomb, creep, dan fase rol
// Rapier rigid-body physics for a SceneDoc (framework-agnostic, runs in the browser and in Node).
// Scene units are mm (Z-up); Rapier runs in metres. Physics never edits the SceneDoc: it only
// produces runtime poses for dynamic bodies and sensor readings.
import RAPIER from "@dimforge/rapier3d-compat";
import { SENSOR_DEFAULTS, type SensorEvent, type SensorSpec, type SensorValue } from "./sensor-types.js";
export type { SensorEvent } from "./sensor-types.js";
import { beltAxialStiffness, conveyorLayout, conveyorSag, type ConveyorLayout } from "../geometry/conveyor.js";
import { effectiveRestitution, objectMassKg, resolveMaterial, type PhysicalMaterial } from "./materials.js";
import type { RawTriangleMesh } from "../geometry/mesh-math.js";
import { isMagnet, objectGasPpm, type SceneDoc, type SceneObject, type Vec3 } from "../scene-types.js";

const MM = 0.001;
const G = 9.81;
export const PHYSICS_STEP = 1 / 120;
export const MAX_SUBSTEPS = 8;
/** Mass readings are smoothed like a real load cell (time constant, seconds). */
const MASS_TAU = 0.12;
const MASS_EMIT_DELTA_G = 0.5;
const SENSOR_HEARTBEAT_S = 0.1;
/** How far below a colour sensor an object is still seen (mm). */
const COLOR_RANGE_MM = 140;
/** Kinematic parts (servo arms, solenoid gates) move at most this fast: m/s and rad/s (~SG90 servo: 600°/s). */
const KINEMATIC_MAX_SPEED = 0.8;
const KINEMATIC_MAX_ANGULAR = (600 * Math.PI) / 180;

export type Quat = [number, number, number, number];
export interface PhysicsPose {
  /** Object origin (centre of its base) in mm. */
  position: Vec3;
  quaternion: Quat;
}
export interface PhysicsBodySnapshot {
  id: string;
  /** Rigid-body origin, in mm. */
  position: Vec3;
  /** Linear velocity, in mm/s. */
  velocity: Vec3;
  asleep: boolean;
}
export interface ConveyorSpec {
  speedMmS: number;
  axis: "x" | "y";
  running?: boolean;
}
export interface PhysicsOptions {
  /** Normalised mesh (X/Y −0.5..0.5, Z 0..1) for shapes without a primitive collider. */
  meshOf?: (obj: SceneObject) => RawTriangleMesh | null | undefined;
}

let initPromise: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  initPromise ??= RAPIER.init();
  return initPromise;
}

export function eulerXYZToQuat(deg: Vec3): Quat {
  const [x, y, z] = deg.map((d) => (d * Math.PI) / 360) as Vec3;
  const c1 = Math.cos(x), c2 = Math.cos(y), c3 = Math.cos(z);
  const s1 = Math.sin(x), s2 = Math.sin(y), s3 = Math.sin(z);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

function isSpinningRoller(obj: SceneObject): boolean {
  return obj.kind === "shape" && (obj.shape === "roller" || obj.shape === "cylinder") && !!readConveyor(obj);
}

export interface ConveyorMotion {
  distanceMm: number;
  rollerAngleRad: number;
  sagMm: number;
  speedMmS: number;
}

interface BeltDrive {
  layout: ConveyorLayout;
  direction: Vec3;
  up: Vec3;
  motion: ConveyorMotion;
  strainPerNewton: number;
  radiusMm: number;
}

function rotate(v: Vec3, [x, y, z, w]: Quat): Vec3 {
  const [a, b, c] = v;
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
}

const RAD_TO_DEG = 180 / Math.PI;
const ULTRASONIC_RANGE_MM = 4000;
const AXES: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

interface SensorChannel {
  spec: SensorSpec;
  signature: string;
  velocity?: RAPIER.Vector;
  rotation?: Quat;
  angle?: number;
  last?: SensorValue;
  lastTime?: number;
}

function inverse([x, y, z, w]: Quat): Quat {
  return [-x, -y, -z, w];
}

/** The component of the relative rotation about one local axis, in (-180, 180]. */
function twistDeg([x, y, z, w]: Quat, [a, b, c, d]: Quat, axis: number): number {
  const component = [w * a - x * d - y * c + z * b, w * b - y * d - z * a + x * c, w * c - z * d - x * b + y * a][axis]!;
  const scalar = w * d + x * a + y * b + z * c;
  if (Math.hypot(component, scalar) < 1e-8) return 0;
  return ((2 * Math.atan2(component, scalar) * RAD_TO_DEG + 540) % 360) - 180;
}

function rounded(value: number, factor: number): number {
  return Math.round(value * factor) / factor || 0;
}

interface BodyEntry {
  material: PhysicalMaterial;
  obj: SceneObject;
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  type: "static" | "dynamic" | "kinematic";
  /** Joint pivot (object-local, mm). The body origin sits at position + pivot. */
  pivot: Vec3;
  /** Kinematic target (metres, quaternion). */
  target?: { p: Vec3; q: Quat };
}

/** Rotate quaternion a toward b by at most maxAngle radians. */
function slerpToward(a: Quat, b: Quat, maxAngle: number): { x: number; y: number; z: number; w: number } {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const bb: Quat = dot < 0 ? [-b[0], -b[1], -b[2], -b[3]] : b;
  dot = Math.min(1, Math.abs(dot));
  const angle = 2 * Math.acos(dot);
  if (angle <= maxAngle || angle < 1e-6) return { x: bb[0], y: bb[1], z: bb[2], w: bb[3] };
  const t = maxAngle / angle;
  const half = angle / 2;
  const sinHalf = Math.sin(half);
  const wa = Math.sin((1 - t) * half) / sinHalf;
  const wb = Math.sin(t * half) / sinHalf;
  const q: Quat = [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
  const n = Math.hypot(...q);
  return { x: q[0] / n, y: q[1] / n, z: q[2] / n, w: q[3] / n };
}

function readConveyor(obj: SceneObject): ConveyorSpec | null {
  const c = obj.meta?.conveyor as Partial<ConveyorSpec> | undefined;
  if (!c || typeof c.speedMmS !== "number") return null;
  return { speedMmS: c.speedMmS, axis: c.axis === "y" ? "y" : "x", running: c.running !== false };
}

export class PhysicsEngine {
  private readonly world: RAPIER.World;
  private readonly entries = new Map<string, BodyEntry>();
  private readonly owner = new Map<number, string>();
  private readonly conveyors = new Map<string, ConveyorSpec>();
  private readonly belts = new Map<string, BeltDrive>();
  private readonly conveyorSpeeds = new Map<string, number>();
  private readonly massSensors: string[] = [];
  private readonly colorSensors: string[] = [];
  private readonly massEma = new Map<string, number>();
  private readonly lastSent = new Map<string, { value: number | string; t: number }>();
  private readonly pending: SensorEvent[] = [];
  private channels = new Map<string, SensorChannel>();
  private acc = 0;
  /** Simulated physics time in seconds. */
  time = 0;

  /** Create once Rapier's WASM is ready (`await initPhysics()` first, or use `PhysicsEngine.create`). */
  constructor(private readonly scene: SceneDoc, private readonly opts: PhysicsOptions = {}) {
    this.world = new RAPIER.World({ x: 0, y: 0, z: -G });
    this.world.timestep = PHYSICS_STEP;
    for (const obj of scene.objects) this.addObject(obj);
  }

  static async create(scene: SceneDoc, opts?: PhysicsOptions): Promise<PhysicsEngine> {
    await initPhysics();
    return new PhysicsEngine(scene, opts);
  }

  get kinematicIds(): string[] {
    return [...this.entries.values()].filter((e) => e.type === "kinematic").map((e) => e.obj.id);
  }

  get dynamicIds(): string[] {
    return [...this.entries.values()].filter((e) => e.type === "dynamic").map((e) => e.obj.id);
  }

  private addObject(obj: SceneObject): void {
    if (obj.role === "hole" || obj.parentId || !obj.physics) return;
    const layout = obj.kind === "shape" && obj.shape === "conveyor" ? conveyorLayout(obj.dimensions, obj.params) : null;
    const type = layout ? "static" : obj.physics.body;
    const material = resolveMaterial(obj);
    const t = obj.transform;
    const pivot: Vec3 = obj.joint?.pivot ?? [0, 0, 0];
    const q = eulerXYZToQuat(t.rotationDeg);
    const origin: Vec3 = [t.position[0] + pivot[0], t.position[1] + pivot[1], t.position[2] + pivot[2]];
    const desc =
      type === "dynamic" ? RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(1.2)
      : type === "kinematic" && isSpinningRoller(obj) ? RAPIER.RigidBodyDesc.kinematicVelocityBased()
      : type === "kinematic" ? RAPIER.RigidBodyDesc.kinematicPositionBased()
      : RAPIER.RigidBodyDesc.fixed();
    desc.setTranslation(origin[0] * MM, origin[1] * MM, origin[2] * MM);
    desc.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
    const body = this.world.createRigidBody(desc);

    const colliders = this.buildColliders(obj, pivot).map((cd) => {
      const friction = layout ? 0 : material.dynamicFriction;
      cd.setFriction(friction).setRestitution(effectiveRestitution(material));
      // The belt supplies its own tangential impulse. Material contacts use the less grippy surface.
      if (layout || obj.physics.massLocked !== undefined || friction <= 0.1) {
        cd.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
      }
      if (obj.physics.massLocked !== undefined) cd.setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max);
      if (type === "dynamic") {
        const kg = objectMassKg(obj, this.opts.meshOf?.(obj));
        cd.setMass(Math.max(obj.physics.massLocked === undefined ? 0.001 : 1e-9, kg));
      }
      cd.setActiveEvents(RAPIER.ActiveEvents.NONE);
      const c = this.world.createCollider(cd, body);
      this.owner.set(c.handle, obj.id);
      return c;
    });
    this.entries.set(obj.id, { obj, body, colliders, type, pivot, material });

    if (layout) {
      const [sx, sy, sz] = obj.transform.scale ?? [1, 1, 1];
      const mirrorX = obj.transform.mirror?.x ? -1 : 1;
      const mirrorZ = obj.transform.mirror?.z ? -1 : 1;
      const radiusMm = layout.radius * Math.abs(sz);
      this.belts.set(obj.id, {
        layout, radiusMm, direction: rotate([Math.sign(sx) * mirrorX * mirrorZ, 0, 0], q),
        up: rotate([0, 0, 1], q),
        strainPerNewton: 1 / beltAxialStiffness(layout, material.stiffnessMPa, sy * sz),
        motion: { distanceMm: 0, rollerAngleRad: 0, sagMm: conveyorSag(layout, 0), speedMmS: 0 },
      });
      this.conveyors.set(obj.id, { speedMmS: layout.direction * layout.speedMmS, axis: "x", running: true });
    }
    const conv = layout ? null : readConveyor(obj);
    if (conv) {
      this.conveyors.set(obj.id, conv);
      this.updateRollerSpin(obj.id);
    }
    if (obj.meta?.sensor === "mass") this.massSensors.push(obj.id);
    if (obj.meta?.sensor === "color") this.colorSensors.push(obj.id);
  }

  private buildColliders(obj: SceneObject, pivot: Vec3): RAPIER.ColliderDesc[] {
    const s = obj.transform.scale ?? [1, 1, 1];
    const [L, W, H] = [obj.dimensions[0] * s[0], obj.dimensions[1] * s[1], obj.dimensions[2] * s[2]];
    const off = (x: number, y: number, z: number): [number, number, number] => [(x - pivot[0]) * MM, (y - pivot[1]) * MM, (z - pivot[2]) * MM];
    const zUp = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // Rapier's Y-axis primitives → Z
    const shape = obj.kind === "shape" ? obj.shape : null;
    const place = (cd: RAPIER.ColliderDesc, rot?: typeof zUp) => {
      cd.setTranslation(...off(0, 0, H / 2));
      if (rot) cd.setRotation(rot);
      return cd;
    };
    if (obj.kind === "shape" && obj.shape === "conveyor") {
      const layout = conveyorLayout(obj.dimensions, obj.params);
      const thickness = layout.thickness * Math.abs(s[2]);
      return [RAPIER.ColliderDesc.cuboid(layout.halfSpan * Math.abs(s[0]) * MM, Math.abs(W) / 2 * MM, thickness / 2 * MM)
        .setTranslation(...off(0, 0, layout.height * Math.abs(s[2]) - thickness / 2))];
    }
    if (shape === "box") return [place(RAPIER.ColliderDesc.cuboid((L / 2) * MM, (W / 2) * MM, (H / 2) * MM))];
    if (shape === "sphere") return [place(RAPIER.ColliderDesc.ball(((L + W + H) / 6) * MM))];
    if (shape === "cylinder" || shape === "roller")
      return [place(RAPIER.ColliderDesc.cylinder((H / 2) * MM, (Math.max(L, W) / 2) * MM), zUp)];
    if (shape === "cone") return [place(RAPIER.ColliderDesc.cone((H / 2) * MM, (Math.max(L, W) / 2) * MM), zUp)];

    const mesh = this.opts.meshOf?.(obj);
    if (mesh && mesh.positions.length >= 9) {
      const pts = new Float32Array(mesh.positions.length);
      for (let i = 0; i < mesh.positions.length; i += 3) {
        const p = off(mesh.positions[i]! * L, mesh.positions[i + 1]! * W, mesh.positions[i + 2]! * H);
        pts[i] = p[0];
        pts[i + 1] = p[1];
        pts[i + 2] = p[2];
      }
      if (obj.physics.body === "dynamic") {
        const hull = RAPIER.ColliderDesc.convexHull(pts);
        if (hull) return [hull];
      } else {
        return [RAPIER.ColliderDesc.trimesh(pts, new Uint32Array(mesh.indices))];
      }
    }
    // Fallback: bounding box.
    return [place(RAPIER.ColliderDesc.cuboid((L / 2) * MM, (W / 2) * MM, (H / 2) * MM))];
  }

  /** Replace binding subscriptions. Preserve measurements for unchanged channels. */
  setSensors(specs: readonly SensorSpec[]): void {
    const next = new Map<string, SensorChannel>();
    for (const spec of specs) {
      const signature = JSON.stringify(spec);
      const previous = this.channels.get(spec.id);
      next.set(spec.id, previous?.signature === signature ? previous : { spec, signature });
    }
    this.channels = next;
  }

  /** Target pose for a kinematic object (object position + Euler rotation, as in SceneDoc / runtime state). */
  setKinematic(id: string, position: Vec3, rotationDeg: Vec3): void {
    const e = this.entries.get(id);
    if (!e || e.type !== "kinematic" || this.isRoller(id)) return;
    e.target = {
      p: [(position[0] + e.pivot[0]) * MM, (position[1] + e.pivot[1]) * MM, (position[2] + e.pivot[2]) * MM],
      q: eulerXYZToQuat(rotationDeg),
    };
  }

  /**
   * Kinematic parts move toward their target at a realistic speed instead of teleporting
   * (a teleported part leaves stale contacts behind and can pin or tunnel through bodies).
   */
  private driveKinematics(): void {
    const maxLin = KINEMATIC_MAX_SPEED * PHYSICS_STEP;
    const maxAng = KINEMATIC_MAX_ANGULAR * PHYSICS_STEP;
    for (const e of this.entries.values()) {
      if (!e.target) continue;
      const t = e.body.translation();
      const r = e.body.rotation();
      const d: Vec3 = [e.target.p[0] - t.x, e.target.p[1] - t.y, e.target.p[2] - t.z];
      const len = Math.hypot(d[0], d[1], d[2]);
      const k = len > maxLin ? maxLin / len : 1;
      const rotating = Math.abs(Math.abs(r.x * e.target.q[0] + r.y * e.target.q[1] + r.z * e.target.q[2] + r.w * e.target.q[3]) - 1) > 1e-9;
      if (len > 1e-7 || rotating) {
        // Rapier 0.21 keeps a resting body's contact with a kinematic part that moves away (the body
        // stays pinned). Re-setting the collider's local offset marks it modified so contacts refresh.
        e.body.wakeUp();
        for (const c of e.colliders) {
          const lt = c.translationWrtParent();
          if (lt) c.setTranslationWrtParent(lt);
        }
      }
      e.body.setNextKinematicTranslation({ x: t.x + d[0] * k, y: t.y + d[1] * k, z: t.z + d[2] * k });
      e.body.setNextKinematicRotation(slerpToward([r.x, r.y, r.z, r.w], e.target.q, maxAng));
    }
  }

  setConveyorRunning(id: string, running: boolean): void {
    const c = this.conveyors.get(id);
    if (c) c.running = running;
    this.updateRollerSpin(id);
  }

  setConveyorSpeed(id: string, speedMmS: number | undefined): void {
    if (speedMmS === undefined) this.conveyorSpeeds.delete(id);
    else if (Number.isFinite(speedMmS)) this.conveyorSpeeds.set(id, Math.max(-10000, Math.min(10000, speedMmS)));
    this.updateRollerSpin(id);
  }

  conveyorMotion(id: string): Readonly<ConveyorMotion> | undefined {
    return this.belts.get(id)?.motion;
  }

  private isRoller(id: string): boolean {
    const e = this.entries.get(id);
    return !!e && e.type === "kinematic" && isSpinningRoller(e.obj);
  }

  /** A conveyor roller spins about its axis so friction carries objects: top surface speed = belt speed. */
  private updateRollerSpin(id: string): void {
    const e = this.entries.get(id);
    const c = this.conveyors.get(id);
    if (!e || !c || !this.isRoller(id)) return;
    const s = e.obj.transform.scale ?? [1, 1, 1];
    const r = (Math.max(e.obj.dimensions[0] * s[0], e.obj.dimensions[1] * s[1]) / 2) * MM;
    const w = c.running === false ? 0 : ((this.conveyorSpeeds.get(id) ?? c.speedMmS) * MM) / r;
    // ω = (v / r) · (Z × d): d = +X → ω about +Y; d = +Y → ω about −X.
    e.body.setAngvel(c.axis === "x" ? { x: 0, y: w, z: 0 } : { x: -w, y: 0, z: 0 }, true);
  }

  /** Advance by `dt` seconds of simulated time (fixed sub-steps). */
  step(dt: number): void {
    this.acc += Math.max(0, dt);
    let n = 0;
    while (this.acc >= PHYSICS_STEP && n < MAX_SUBSTEPS) {
      this.driveKinematics();
      this.applyConveyors();
      this.applyRollingResistance();
      for (const channel of this.channels.values()) {
        if (channel.spec.kind !== "imu" || channel.velocity) continue;
        const entry = this.entries.get(channel.spec.objectId);
        if (entry) channel.velocity = entry.body.velocityAtPoint(entry.body.translation());
      }
      this.world.step();
      this.time += PHYSICS_STEP;
      this.measure();
      this.acc -= PHYSICS_STEP;
      n++;
    }
    if (n === MAX_SUBSTEPS) this.acc = 0; // fell behind: drop time instead of spiralling
  }

  private dynamicTouching(collider: RAPIER.Collider, fn: (e: BodyEntry, other: RAPIER.Collider) => void): void {
    this.world.contactPairsWith(collider, (other) => {
      const id = this.owner.get(other.handle);
      const e = id ? this.entries.get(id) : undefined;
      if (!e || e.type !== "dynamic") return;
      let contacts = 0;
      this.world.contactPair(collider, other, (m) => (contacts += m.numContacts()));
      if (contacts > 0) fn(e, other);
    });
  }

  private applyConveyors(): void {
    // Legacy box conveyors retain the v1 behavior. Rollers carry objects by spinning.
    const blend = Math.min(1, 10 * PHYSICS_STEP);
    for (const [id, c] of this.conveyors) {
      const e = this.entries.get(id);
      if (!e || this.isRoller(id)) continue;
      const commanded = c.running === false ? 0 : this.conveyorSpeeds.get(id) ?? c.speedMmS;
      const belt = this.belts.get(id);
      if (belt) {
        this.driveBelt(e, belt, commanded);
        continue;
      }
      if (!c.running) continue;
      const target = commanded * MM;
      const seen = new Set<string>();
      for (const col of e.colliders) {
        this.dynamicTouching(col, (d) => {
          if (seen.has(d.obj.id)) return;
          seen.add(d.obj.id);
          const v = d.body.linvel();
          if (c.axis === "x") d.body.setLinvel({ x: v.x + (target - v.x) * blend, y: v.y, z: v.z }, true);
          else d.body.setLinvel({ x: v.x, y: v.y + (target - v.y) * blend, z: v.z }, true);
        });
      }
    }
  }

  private driveBelt(e: BodyEntry, belt: BeltDrive, commanded: number): void {
    const col = e.colliders[0]!;
    const [ux, uy, uz] = belt.up;
    const [dx, dy, dz] = belt.direction;
    const touches: { item: BodyEntry; normalImpulse: number }[] = [];
    let loadN = 0;
    this.dynamicTouching(col, (item, other) => {
      let normalImpulse = 0;
      this.world.contactPair(col, other, (m, flipped) => {
        const n = m.normal();
        const alignment = (n.x * ux + n.y * uy + n.z * uz) * (flipped ? -1 : 1);
        if (alignment < 0.75) return; // only the carrying side can drive a load
        for (let k = 0; k < m.numContacts(); k++) normalImpulse += Math.max(0, m.contactImpulse(k)) * alignment;
      });
      if (normalImpulse <= 0) return;
      const bounded = Math.min(normalImpulse, item.body.mass() * G * PHYSICS_STEP);
      touches.push({ item, normalImpulse: bounded });
      loadN += bounded / PHYSICS_STEP;
    });

    const creep = Math.min(0.12, loadN * (0.15 / belt.layout.tensionN + belt.strainPerNewton));
    const speed = commanded * (1 - creep);
    belt.motion.speedMmS = speed;
    belt.motion.distanceMm += speed * PHYSICS_STEP;
    belt.motion.rollerAngleRad += speed / Math.max(0.001, belt.radiusMm) * PHYSICS_STEP;
    belt.motion.sagMm = conveyorSag(belt.layout, loadN);

    for (const { item, normalImpulse } of touches) {
      const v = item.body.linvel();
      const vn = v.x * ux + v.y * uy + v.z * uz;
      const target = speed * MM;
      const delta = [target * dx - (v.x - vn * ux), target * dy - (v.y - vn * uy), target * dz - (v.z - vn * uz)] as const;
      const needed = Math.hypot(...delta) * item.body.mass();
      if (needed < 1e-10) continue;
      const staticLimit = Math.min(e.material.staticFriction, item.material.staticFriction) * normalImpulse;
      const dynamicLimit = Math.min(e.material.dynamicFriction, item.material.dynamicFriction) * normalImpulse;
      const ratio = needed <= staticLimit ? 1 : dynamicLimit / needed;
      item.body.setLinvel({ x: v.x + delta[0] * ratio, y: v.y + delta[1] * ratio, z: v.z + delta[2] * ratio }, true);
      // Rapier 0.21 may retain a speculative manifold while a slow load meets a second surface.
      for (const c of item.colliders) {
        const offset = c.translationWrtParent();
        if (offset) c.setTranslationWrtParent(offset);
      }
    }
  }

  private applyRollingResistance(): void {
    for (const e of this.entries.values()) {
      const shape = e.obj.kind === "shape" ? e.obj.shape : null;
      if (e.type !== "dynamic" || (shape !== "sphere" && shape !== "cylinder" && shape !== "roller")) continue;
      let resistance = 0;
      for (const col of e.colliders) {
        this.world.contactPairsWith(col, (other) => {
          const support = this.entries.get(this.owner.get(other.handle) ?? "");
          if (!support) return;
          const coefficient = Math.max(e.material.rollingResistance, support.material.rollingResistance);
          if (coefficient === 0) return;
          this.world.contactPair(col, other, (m, flipped) => {
            const normalZ = m.normal().z * (flipped ? 1 : -1);
            if (normalZ <= 0.5) return;
            for (let k = 0; k < m.numContacts(); k++) {
              resistance += coefficient * Math.max(0, m.contactImpulse(k)) * normalZ;
            }
          });
        });
      }
      const spin = e.body.angvel();
      const planar = Math.hypot(spin.x, spin.y);
      if (resistance <= 0 || planar === 0) continue;
      const scale = e.obj.transform.scale ?? [1, 1, 1];
      const r = Math.max(e.obj.dimensions[0] * scale[0], e.obj.dimensions[1] * scale[1]) * MM / 2;
      const ratio = Math.max(0, 1 - resistance / (e.body.mass() * r * planar));
      e.body.setAngvel({ x: spin.x * ratio, y: spin.y * ratio, z: spin.z }, true);
    }
  }

  private measure(): void {
    const alpha = 1 - Math.exp(-PHYSICS_STEP / MASS_TAU);
    const mass = new Map<string, number>();
    const weigh = (entry: BodyEntry) => {
      const { id } = entry.obj;
      const cached = mass.get(id);
      if (cached !== undefined) return cached;
      const grams = this.contactForce(entry, true) / G * 1000;
      const previous = this.massEma.get(id) ?? 0;
      const ema = previous + (grams - previous) * alpha;
      this.massEma.set(id, ema);
      const value = rounded(Math.max(0, ema), 10);
      mass.set(id, value);
      return value;
    };
    for (const id of this.massSensors) {
      const entry = this.entries.get(id);
      if (entry) this.emit(id, "mass", weigh(entry));
    }
    for (const id of this.colorSensors) this.emit(id, "color", this.colorUnder(id));
    for (const channel of this.channels.values()) {
      const { id, objectId, kind } = channel.spec;
      const entry = this.entries.get(objectId);
      if (!entry) continue;
      const value = kind === "mass" ? weigh(entry) : this.sample(channel, entry);
      const last = channel.last;
      const unchanged = typeof value === "object" && typeof last === "object"
        ? Object.keys(value).every((key) => value[key as keyof typeof value] === last[key as keyof typeof last])
        : value === last;
      const waitingForMass = kind === "mass" && typeof value === "number" && typeof last === "number"
        && Math.abs(value - last) < MASS_EMIT_DELTA_G && this.time - (channel.lastTime ?? 0) < SENSOR_HEARTBEAT_S;
      if (!unchanged && !waitingForMass) {
        channel.last = value;
        channel.lastTime = this.time;
        this.pending.push({ sensorId: id, objectId, kind, value });
      }
    }
  }

  private contactForce(entry: BodyEntry, verticalLoad: boolean): number {
    let impulse = 0;
    for (const col of entry.colliders) {
      const measure = (other: RAPIER.Collider) => {
        this.world.contactPair(col, other, (manifold) => {
          const projection = verticalLoad ? Math.abs(manifold.normal().z) : 1;
          for (let i = 0; i < manifold.numContacts(); i++) impulse += Math.max(0, manifold.contactImpulse(i)) * projection;
        });
      };
      if (verticalLoad) this.dynamicTouching(col, (_other, collider) => measure(collider));
      else this.world.contactPairsWith(col, measure);
    }
    return impulse / PHYSICS_STEP;
  }

  private castFrom(entry: BodyEntry, direction: Vec3, rangeMm: number): RAPIER.RayColliderHit | null {
    const position = entry.colliders[0]?.translation() ?? entry.body.translation();
    const [x, y, z] = direction;
    return this.world.castRay(new RAPIER.Ray(position, { x, y, z }), rangeMm * MM, true,
      undefined, undefined, undefined, entry.body);
  }

  private sample(channel: SensorChannel, entry: BodyEntry): SensorValue {
    const { kind, params, objectId } = channel.spec;
    const defaults: Record<string, number> = SENSOR_DEFAULTS[kind];
    const param = (key: string) => {
      const value = params?.[key];
      return value !== undefined && Number.isFinite(value) ? value : defaults[key]!;
    };
    const rot = entry.body.rotation();
    const q: Quat = [rot.x, rot.y, rot.z, rot.w];
    const pos = entry.body.translation();
    const centre = entry.colliders[0]?.translation() ?? pos;
    const axisIndex = (axis: number) => Math.max(0, Math.min(2, Math.round(axis)));
    switch (kind) {
      case "imu": {
        const velocity = entry.body.velocityAtPoint(pos);
        const previous = channel.velocity ?? velocity;
        channel.velocity = velocity;
        // Specific force is acceleration minus world gravity, expressed in the object frame.
        const [ax, ay, az] = rotate([
          (velocity.x - previous.x) / (PHYSICS_STEP * G),
          (velocity.y - previous.y) / (PHYSICS_STEP * G),
          1 + (velocity.z - previous.z) / (PHYSICS_STEP * G),
        ], inverse(q));
        const angular = entry.body.angvel();
        const [gx, gy, gz] = rotate([angular.x, angular.y, angular.z], inverse(q));
        return { accelX: rounded(ax, 1000), accelY: rounded(ay, 1000), accelZ: rounded(az, 1000),
          gyroX: rounded(gx * RAD_TO_DEG, 10), gyroY: rounded(gy * RAD_TO_DEG, 10), gyroZ: rounded(gz * RAD_TO_DEG, 10) };
      }
      case "barometer": {
        const altitudeM = (pos.z - entry.pivot[2] * MM) * param("scale") + param("offsetM");
        return rounded(1013.25 * Math.max(0, 1 - altitudeM / 44330) ** 5.255, 1000);
      }
      case "tilt": {
        const angle = Math.acos(Math.max(-1, Math.min(1, rotate([0, 0, 1], q)[2]))) * RAD_TO_DEG;
        return Number(angle > Math.max(0, Math.min(180, param("thresholdDeg"))) + 1e-5);
      }
      case "distance":
      case "obstacle": {
        const axis = param("axis");
        const direction = AXES[axis === -3 ? 0 : axisIndex(Math.abs(axis))]!.map((v) => axis < 0 ? -v : v) as Vec3;
        const customRange = params?.rangeMm;
        const range = kind === "distance"
          ? (typeof customRange === "number" && Number.isFinite(customRange) && customRange > 0 ? customRange : ULTRASONIC_RANGE_MM)
          : Math.max(0, param("rangeMm"));
        const hit = this.castFrom(entry, rotate(direction, q), range);
        return kind === "obstacle" ? Number(hit !== null) : hit ? rounded(hit.timeOfImpact / MM, 10) : range;
      }
      case "color": {
        const customRange = params?.rangeMm;
        const maxDist = typeof customRange === "number" && Number.isFinite(customRange) && customRange > 0 ? customRange : COLOR_RANGE_MM;
        return this.colorUnderDynamic(objectId, maxDist);
      }
      case "line": {
        const color = this.colorUnder(objectId, Math.max(0, param("rangeMm")));
        if (!color || !/^#[a-f0-9]{6}$/i.test(color)) return 0;
        const hex = Number.parseInt(color.slice(1), 16);
        const brightness = 0.2126 * (hex >> 16) + 0.7152 * ((hex >> 8) & 255) + 0.0722 * (hex & 255);
        return Number(brightness <= Math.max(0, Math.min(255, param("threshold"))));
      }
      case "motion": {
        const padding = Math.max(0, param("rangeMm"));
        const scale = entry.obj.transform.scale ?? [1, 1, 1];
        const half = entry.obj.dimensions.map((d, i) => (Math.abs(d * scale[i]!) / 2 + padding) * MM);
        const zone = new RAPIER.Cuboid(half[0]!, half[1]!, half[2]!);
        let moving = false;
        this.world.intersectionsWithShape(centre, rot, zone, (collider) => {
          const body = collider.parent();
          if (!body) return true;
          const { x, y, z } = body.linvel();
          moving = Math.hypot(x, y, z) > Math.max(0, param("speedMmS")) * MM;
          return !moving;
        }, RAPIER.QueryFilterFlags.ONLY_DYNAMIC, undefined, undefined, entry.body);
        return Number(moving);
      }
      case "magnet": {
        const range = Math.max(0, param("rangeMm")) * MM;
        for (const other of this.entries.values()) {
          if (other === entry || !isMagnet(other.obj)) continue;
          const point = other.colliders[0]?.translation() ?? other.body.translation();
          if (Math.hypot(point.x - centre.x, point.y - centre.y, point.z - centre.z) <= range) return 1;
        }
        return 0;
      }
      case "gas": {
        const range = Math.max(1, param("rangeMm")) * MM;
        const ambient = Math.max(0, Math.min(10000, param("ambientPpm")));
        let peakExtra = 0;
        for (const other of this.entries.values()) {
          if (other === entry) continue;
          const emitPpm = objectGasPpm(other.obj);
          if (emitPpm <= 0) continue;
          const point = other.colliders[0]?.translation() ?? other.body.translation();
          const dist = Math.hypot(point.x - centre.x, point.y - centre.y, point.z - centre.z);
          if (dist > range) continue;
          // Full concentration inside core 55% radius, smooth linear falloff to outer range boundary
          const norm = dist <= range * 0.55 ? 1 : Math.max(0, 1 - (dist - range * 0.55) / (range * 0.45));
          peakExtra = Math.max(peakExtra, emitPpm * norm);
        }
        return Math.min(10000, rounded(ambient + peakExtra, 1));
      }
      case "force":
        return rounded(Math.max(0, this.contactForce(entry, false) * param("scale") + param("offset")), 100);
      case "encoder": {
        channel.angle = (channel.angle ?? 0) + twistDeg(channel.rotation ?? [0, 0, 0, 1], q, axisIndex(param("axis")));
        channel.rotation = q;
        return Math.max(-24, Math.min(24, rounded(channel.angle / Math.max(0.01, param("degreesPerDetent")) + param("offset"), 1)));
      }
      case "mass":
        return 0; // The load cell is sampled once per object by measure().
    }
  }

  /** Legacy footprint sampling for TCS3200. A range selects the actual surface under an IR tracker. */
  private colorUnder(id: string): string;
  private colorUnder(id: string, rangeMm: number): string | undefined;
  private colorUnder(id: string, rangeMm?: number): string | undefined {
    const e = this.entries.get(id);
    if (!e) return undefined;
    if (rangeMm !== undefined) {
      const hit = this.castFrom(e, [0, 0, -1], rangeMm);
      return hit ? this.entries.get(this.owner.get(hit.collider.handle) ?? "")?.obj.color : undefined;
    }
    return this.colorUnderDynamic(id, COLOR_RANGE_MM);
  }

  private colorUnderDynamic(id: string, maxRangeMm: number): string {
    const e = this.entries.get(id);
    if (!e) return "#000000";
    const t = e.obj.transform;
    const [L, W] = e.obj.dimensions;
    let best: { d: number; color: string } | null = null;
    for (const d of this.entries.values()) {
      if (d.type !== "dynamic") continue;
      // Use the collider centre (the body origin is the object's base and orbits the centre while rolling).
      const p = d.colliders[0]?.translation() ?? d.body.translation();
      const x = p.x / MM, y = p.y / MM, z = p.z / MM;
      if (Math.abs(x - t.position[0]) > L / 2 || Math.abs(y - t.position[1]) > W / 2) continue;
      const below = t.position[2] - z;
      if (below < 0 || below > maxRangeMm) continue;
      if (!best || below < best.d) best = { d: below, color: d.obj.color };
    }
    return best?.color ?? "#000000";
  }

  private emit(objectId: string, kind: SensorEvent["kind"], value: number | string): void {
    const id = kind + ":" + objectId;
    const last = this.lastSent.get(id);
    const changed =
      !last ||
      (typeof value === "number" && typeof last.value === "number"
        ? Math.abs(value - last.value) >= MASS_EMIT_DELTA_G ||
          (value !== last.value && this.time - last.t >= SENSOR_HEARTBEAT_S)
        : value !== last.value);
    if (!changed) return;
    this.lastSent.set(id, { value, t: this.time });
    this.pending.push({ objectId, kind, value });
  }

  /** Sensor readings produced since the last call. */
  drainSensorEvents(): SensorEvent[] {
    return this.pending.splice(0);
  }

  /** Current pose of every dynamic body (object origin in mm). */
  poses(): Map<string, PhysicsPose> {
    const out = new Map<string, PhysicsPose>();
    for (const e of this.entries.values()) {
      if (e.type !== "dynamic") continue;
      const p = e.body.translation();
      const r = e.body.rotation();
      // Same convention as the renderer: body origin = object position + joint pivot (unrotated).
      out.set(e.obj.id, {
        position: [p.x / MM - e.pivot[0], p.y / MM - e.pivot[1], p.z / MM - e.pivot[2]],
        quaternion: [r.x, r.y, r.z, r.w],
      });
    }
    return out;
  }

  bodySnapshots(): PhysicsBodySnapshot[] {
    return [...this.entries.values()].map(({ obj, body }) => {
      const p = body.translation();
      const v = body.linvel();
      return {
        id: obj.id,
        position: [p.x / MM, p.y / MM, p.z / MM],
        velocity: [v.x / MM, v.y / MM, v.z / MM],
        asleep: body.isSleeping(),
      };
    });
  }

  dispose(): void {
    this.world.free();
    this.entries.clear();
    this.owner.clear();
  }
}
