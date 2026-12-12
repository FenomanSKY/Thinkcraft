// [Diubah oleh Gemini - 2026-12-07] Renderer & router kabel 3D fisik yang dapat diatur (editable waypoints, konektor gland, pulsa sinyal live).
import * as THREE from "three";
import type { CableRouteMode, SceneCable, SceneDoc, SceneObject, Vec3 } from "../scene-types.js";
import { disposeObject3D } from "./materials.js";
import type { OverlayEntryRef, OverlayHandleSpec } from "./overlays.js";

export interface CableRuntimeActivity {
  /** Set of circuit partIds currently active / transmitting signal. */
  activePartIds?: ReadonlySet<string>;
}

/**
 * Compute world terminal position for one end of a cable attached to an object.
 */
export function resolveCableEndpoint(
  obj: SceneObject,
  entry: OverlayEntryRef | undefined,
  anchor?: Vec3,
): THREE.Vector3 {
  let center: THREE.Vector3;
  if (entry) {
    entry.pivot.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(entry.mesh);
    center = box.isEmpty()
      ? new THREE.Vector3(obj.transform.position[0], obj.transform.position[1], obj.transform.position[2] + obj.dimensions[2] * 0.5)
      : box.getCenter(new THREE.Vector3());
  } else {
    center = new THREE.Vector3(
      obj.transform.position[0],
      obj.transform.position[1],
      obj.transform.position[2] + obj.dimensions[2] * 0.5,
    );
  }
  if (!anchor) return center;
  return new THREE.Vector3(center.x + anchor[0], center.y + anchor[1], center.z + anchor[2]);
}

/**
 * Generate tidy default bend waypoints between two 3D points, optionally routing via a rear/side cable tray.
 */
export function autoRouteCableWaypoints(
  start: Vec3,
  end: Vec3,
  opts: { trayY?: number; trayZ?: number; liftMm?: number } = {},
): Vec3[] {
  const [x1, y1, z1] = start;
  const [x2, y2, z2] = end;
  const dist = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
  if (dist < 20) return [];

  if (opts.trayY !== undefined && opts.trayZ !== undefined) {
    const ty = Number(opts.trayY.toFixed(1));
    const tz = Number(opts.trayZ.toFixed(1));
    const pts: Vec3[] = [];
    if (Math.abs(y1 - ty) > 6 || Math.abs(z1 - tz) > 6) {
      pts.push([Number(x1.toFixed(1)), ty, tz]);
    }
    if (Math.abs(x2 - x1) > 8) {
      pts.push([Number(x2.toFixed(1)), ty, tz]);
    }
    return pts;
  }

  const lift = opts.liftMm ?? Math.max(12, Math.min(36, dist * 0.14));
  const topZ = Number((Math.max(z1, z2) + lift).toFixed(1));
  const midX = Number(((x1 + x2) * 0.5).toFixed(1));
  const midY = Number(((y1 + y2) * 0.5).toFixed(1));
  return [
    [Number(x1.toFixed(1)), Number(y1.toFixed(1)), topZ],
    [midX, midY, topZ],
    [Number(x2.toFixed(1)), Number(y2.toFixed(1)), topZ],
  ];
}

/**
 * Build a smooth 3D curve (filleted orthogonal polyline, Catmull-Rom spline, or gently sagging direct curve)
 * for TubeGeometry extrusion.
 */
export function buildCableCurve(
  start: THREE.Vector3,
  waypoints: readonly Vec3[],
  end: THREE.Vector3,
  routing: CableRouteMode = "orthogonal",
): THREE.Curve<THREE.Vector3> {
  const pts: THREE.Vector3[] = [start.clone()];
  for (const wp of waypoints) {
    const v = new THREE.Vector3(wp[0], wp[1], wp[2]);
    if (v.distanceTo(pts.at(-1)!) > 0.5) pts.push(v);
  }
  if (end.distanceTo(pts.at(-1)!) > 0.5) pts.push(end.clone());

  if (pts.length < 2) {
    return new THREE.LineCurve3(start.clone(), start.clone().add(new THREE.Vector3(0, 0, 1)));
  }

  if (routing === "direct" && pts.length === 2) {
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const sag = Math.min(18, start.distanceTo(end) * 0.08);
    mid.z = Math.max(2, mid.z - sag);
    return new THREE.QuadraticBezierCurve3(start.clone(), mid, end.clone());
  }

  if (routing === "smooth" || pts.length === 2) {
    return new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.35);
  }

  // Orthogonal / industrial tray routing with smooth circular-like quadratic corner fillets
  const path = new THREE.CurvePath<THREE.Vector3>();
  let cursor = pts[0]!.clone();
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!;
    const curr = pts[i]!;
    const next = pts[i + 1]!;
    const dPrev = curr.distanceTo(prev);
    const dNext = next.distanceTo(curr);
    const fillet = Math.min(9, dPrev * 0.38, dNext * 0.38);
    if (fillet < 0.8) {
      path.add(new THREE.LineCurve3(cursor, curr.clone()));
      cursor = curr.clone();
      continue;
    }
    const dirIn = curr.clone().sub(prev).normalize();
    const dirOut = next.clone().sub(curr).normalize();
    const pIn = curr.clone().addScaledVector(dirIn, -fillet);
    const pOut = curr.clone().addScaledVector(dirOut, fillet);
    if (cursor.distanceTo(pIn) > 0.2) {
      path.add(new THREE.LineCurve3(cursor, pIn));
    }
    path.add(new THREE.QuadraticBezierCurve3(pIn, curr.clone(), pOut));
    cursor = pOut;
  }
  const last = pts.at(-1)!;
  if (cursor.distanceTo(last) > 0.2) {
    path.add(new THREE.LineCurve3(cursor, last.clone()));
  }
  return path;
}

function quatFromYTo(dir: THREE.Vector3): THREE.Quaternion {
  const n = dir.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  if (n.dot(up) < -0.9999) return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  return new THREE.Quaternion().setFromUnitVectors(up, n);
}

interface PulseBead {
  mesh: THREE.Mesh;
  curve: THREE.Curve<THREE.Vector3>;
  phaseOffset: number;
}

export class WorldCableManager {
  public readonly group = new THREE.Group();
  private visible = true;
  private lastGeomKey = "";
  private cableMeshes: THREE.Mesh[] = [];
  private pulseBeads: PulseBead[] = [];
  private previewWaypoint: { cableId: string; waypointIndex: number; pos: Vec3 } | null = null;
  private cachedHandles: OverlayHandleSpec[] = [];

  constructor() {
    this.group.name = "__rakit_cables";
    this.group.renderOrder = 5;
  }

  setVisible(v: boolean): void {
    if (this.visible === v) return;
    this.visible = v;
    this.group.visible = v;
    this.invalidate();
  }

  isVisible(): boolean {
    return this.visible;
  }

  setWaypointPreview(pv: { cableId: string; waypointIndex: number; pos: Vec3 } | null): void {
    this.previewWaypoint = pv;
    this.invalidate();
  }

  invalidate(): void {
    this.lastGeomKey = "";
  }

  /** Raycast directly against rendered 3D cable tubes. */
  pickCable(ray: THREE.Ray): string | null {
    if (!this.visible || this.cableMeshes.length === 0) return null;
    const rc = new THREE.Raycaster();
    rc.ray.copy(ray);
    this.group.updateMatrixWorld(true);
    const hit = rc.intersectObjects(this.cableMeshes, false)[0];
    return typeof hit?.object.userData.cableId === "string" ? hit.object.userData.cableId : null;
  }

  update(params: {
    scene: SceneDoc;
    entries: ReadonlyMap<string, OverlayEntryRef>;
    selectedCableId: string | null;
    canEdit: boolean;
    physicsRunning: boolean;
    nowMs: number;
    activity?: CableRuntimeActivity;
  }): OverlayHandleSpec[] {
    const { scene, entries, selectedCableId, canEdit, physicsRunning, nowMs, activity } = params;
    const cables = scene.cables ?? [];

    if (!this.visible || cables.length === 0) {
      if (this.group.children.length > 0) this.clear();
      this.cachedHandles = [];
      return [];
    }

    const activeKey = activity?.activePartIds ? [...activity.activePartIds].sort().join(",") : "";
    const geomKey = JSON.stringify({
      selectedCableId,
      canEdit,
      physicsRunning,
      activeKey,
      preview: this.previewWaypoint,
      cables: cables.map((c) => {
        const fromEntry = entries.get(c.fromObjectId);
        const toEntry = entries.get(c.toObjectId);
        return [
          c.id,
          c.fromObjectId,
          c.toObjectId,
          c.fromAnchor,
          c.toAnchor,
          c.waypoints,
          c.color,
          c.radiusMm,
          c.routing,
          fromEntry?.pivot.position.toArray().map((n) => Math.round(n * 10)),
          toEntry?.pivot.position.toArray().map((n) => Math.round(n * 10)),
        ];
      }),
    });

    const pulsePhase = (nowMs * 0.00075) % 1;
    if (geomKey === this.lastGeomKey) {
      if (physicsRunning && this.pulseBeads.length > 0) {
        for (const bead of this.pulseBeads) {
          bead.mesh.position.copy(bead.curve.getPoint((pulsePhase + bead.phaseOffset) % 1));
        }
      }
      return this.cachedHandles;
    }

    this.lastGeomKey = geomKey;
    this.clear();

    const objMap = new Map(scene.objects.map((o) => [o.id, o]));
    const handles: OverlayHandleSpec[] = [];

    cables.forEach((rawCable, idx) => {
      const fromObj = objMap.get(rawCable.fromObjectId);
      const toObj = objMap.get(rawCable.toObjectId);
      if (!fromObj || !toObj || fromObj.hidden || toObj.hidden) return;

      const start = resolveCableEndpoint(fromObj, entries.get(fromObj.id), rawCable.fromAnchor);
      const end = resolveCableEndpoint(toObj, entries.get(toObj.id), rawCable.toAnchor);

      const waypoints: Vec3[] = rawCable.waypoints.map((wp, wi) =>
        this.previewWaypoint && this.previewWaypoint.cableId === rawCable.id && this.previewWaypoint.waypointIndex === wi
          ? [...this.previewWaypoint.pos] as Vec3
          : [...wp] as Vec3,
      );

      const selected = selectedCableId === rawCable.id;
      const radius = Math.max(0.7, Math.min(8, rawCable.radiusMm ?? 1.8));
      const routing: CableRouteMode = rawCable.routing ?? "orthogonal";
      const curve = buildCableCurve(start, waypoints, end, routing);

      const tubularSegments = Math.max(20, Math.min(96, (waypoints.length + 2) * 16));
      const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, selected ? radius * 1.25 : radius, 8, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: rawCable.color,
        roughness: 0.42,
        metalness: 0.08,
        emissive: selected ? new THREE.Color(rawCable.color) : new THREE.Color("#000000"),
        emissiveIntensity: selected ? 0.35 : 0,
      });
      const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
      tubeMesh.castShadow = true;
      tubeMesh.receiveShadow = true;
      tubeMesh.userData.cableId = rawCable.id;
      this.group.add(tubeMesh);
      this.cableMeshes.push(tubeMesh);

      if (selected) {
        const haloGeo = new THREE.TubeGeometry(curve, tubularSegments, radius * 1.9, 8, false);
        const haloMesh = new THREE.Mesh(
          haloGeo,
          new THREE.MeshBasicMaterial({ color: "#efc376", transparent: true, opacity: 0.28, depthWrite: false }),
        );
        this.group.add(haloMesh);
      }

      // Connector ferrules / cable glands at both endpoints
      const startTangent = curve.getTangent(0.01);
      const endTangent = curve.getTangent(0.99);
      this.group.add(this.buildConnectorBoot(start, startTangent, radius, rawCable.color));
      this.group.add(this.buildConnectorBoot(end, endTangent.clone().negate(), radius, rawCable.color));

      // Live signal pulse bead travelling from source to target when running
      const isActive = Boolean(rawCable.partId && activity?.activePartIds?.has(rawCable.partId));
      if (physicsRunning || selected) {
        const beadColor = isActive ? "#fef08a" : selected ? "#ffffff" : rawCable.color;
        const phaseOffset = (idx * 0.17) % 1;
        const bead = new THREE.Mesh(
          new THREE.SphereGeometry(Math.max(2.6, radius * 1.55), 10, 8),
          new THREE.MeshBasicMaterial({ color: beadColor }),
        );
        bead.position.copy(curve.getPoint(physicsRunning ? (pulsePhase + phaseOffset) % 1 : 0.5));
        this.group.add(bead);
        if (physicsRunning) {
          this.pulseBeads.push({ mesh: bead, curve, phaseOffset });
        }
      }

      // Interactive waypoint & segment midpoint handles when selected and editable
      if (selected && canEdit) {
        const allPts: THREE.Vector3[] = [start, ...waypoints.map((w) => new THREE.Vector3(w[0], w[1], w[2])), end];
        waypoints.forEach((wp, wi) => {
          const anchor = new THREE.Vector3(wp[0], wp[1], wp[2]);
          const node = new THREE.Mesh(
            new THREE.SphereGeometry(Math.max(3.2, radius * 1.7), 12, 10),
            new THREE.MeshBasicMaterial({ color: "#efc376" }),
          );
          node.position.copy(anchor);
          this.group.add(node);
          handles.push({
            kind: "cable-waypoint",
            cableId: rawCable.id,
            waypointIndex: wi,
            anchor,
            position: [...wp] as Vec3,
            label: `WP ${wi + 1}`,
          });
        });

        for (let seg = 0; seg < allPts.length - 1; seg++) {
          const a = allPts[seg]!;
          const b = allPts[seg + 1]!;
          if (a.distanceTo(b) < 16) continue;
          const mid = a.clone().add(b).multiplyScalar(0.5);
          handles.push({
            kind: "cable-add-waypoint",
            cableId: rawCable.id,
            insertIndex: seg,
            anchor: mid,
            position: [Number(mid.x.toFixed(1)), Number(mid.y.toFixed(1)), Number(mid.z.toFixed(1))],
            label: "+ Bend",
          });
        }
      }
    });

    this.cachedHandles = handles;
    return handles;
  }

  private buildConnectorBoot(pos: THREE.Vector3, dir: THREE.Vector3, radius: number, color: string): THREE.Group {
    const g = new THREE.Group();
    g.position.copy(pos);
    g.quaternion.copy(quatFromYTo(dir));

    const glandR = Math.max(2.6, radius * 1.65);
    const boot = new THREE.Mesh(
      new THREE.CylinderGeometry(glandR * 0.85, glandR, 6.5, 10),
      new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.45, metalness: 0.55 }),
    );
    boot.position.y = 2.6;
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(glandR * 1.05, glandR * 1.05, 2.0, 10),
      new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.1 }),
    );
    collar.position.y = 0.6;
    g.add(boot, collar);
    return g;
  }

  clear(): void {
    this.cableMeshes = [];
    this.pulseBeads = [];
    while (this.group.children.length > 0) {
      const child = this.group.children[0]!;
      this.group.remove(child);
      disposeObject3D(child);
    }
  }

  dispose(): void {
    this.clear();
  }
}
