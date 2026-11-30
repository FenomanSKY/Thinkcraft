// [Diubah oleh Codex - 2026-11-29] Workplane and selection-handle geometry for pointer editing.
import * as THREE from "three";
import type { SceneObject, Vec3 } from "../scene-types.js";

export type EditAxis = 0 | 1 | 2;
export type ResizeSide = -1 | 0 | 1;
export type ResizeSides = readonly [ResizeSide, ResizeSide, ResizeSide];
export type EditHandle =
  | { type: "size"; sides: ResizeSides }
  | { type: "lift" }
  | { type: "rotate"; axis: EditAxis };

export interface EditFrame {
  center: THREE.Vector3;
  half: THREE.Vector3;
  rotation: THREE.Quaternion;
}

export const EDIT_AXES = [0, 1, 2] as const;
export const VERTICAL = new THREE.Vector3(0, 0, 1);
const MIN_SIZE = 0.1;

export function snapValue(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toFixed(4));
}

export function editPoint(frame: EditFrame, sides: readonly number[]): THREE.Vector3 {
  return new THREE.Vector3(sides[0], sides[1], sides[2]).multiply(frame.half).applyQuaternion(frame.rotation).add(frame.center);
}

export function pointerRay(camera: THREE.Camera, rect: DOMRect, x: number, y: number): THREE.Ray {
  const ndc = new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
  camera.updateMatrixWorld();
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray;
}

export function planePoint(ray: THREE.Ray, normal: THREE.Vector3, through: THREE.Vector3, minDot = 0.01): THREE.Vector3 | null {
  if (Math.abs(ray.direction.dot(normal)) < minDot) return null;
  return ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, through), new THREE.Vector3());
}

export function movementPlane(ray: THREE.Ray): THREE.Vector3 {
  if (Math.abs(ray.direction.z) >= 0.06) return VERTICAL;
  return new THREE.Vector3(ray.direction.x, ray.direction.y, 0).normalize();
}

export function screenVerticalDelta(camera: THREE.Camera, anchor: THREE.Vector3, pixels: number, height: number): number {
  const ndc = anchor.clone().project(camera);
  ndc.y += 2 / Math.max(1, height);
  return pixels * ndc.unproject(camera).distanceTo(anchor);
}

function lineCoordinate(ray: THREE.Ray, anchor: THREE.Vector3, axis: THREE.Vector3): number {
  const parallel = ray.direction.dot(axis);
  const divisor = 1 - parallel * parallel;
  if (divisor < 0.015) return 0;
  const relative = ray.origin.clone().sub(anchor);
  return (relative.dot(axis) - relative.dot(ray.direction) * parallel) / divisor;
}

export function resizeDelta(first: THREE.Ray, ray: THREE.Ray, frame: EditFrame, sides: ResizeSides): Vec3 {
  const active = EDIT_AXES.filter((axis) => sides[axis] !== 0);
  const delta: Vec3 = [0, 0, 0];
  const anchor = editPoint(frame, sides[2] ? sides : [sides[0], sides[1], -1]);
  const localZ = VERTICAL.clone().applyQuaternion(frame.rotation);
  if (active.length === 2) {
    const from = planePoint(first, localZ, anchor, 0.12);
    const to = planePoint(ray, localZ, anchor, 0.12);
    if (from && to) {
      const local = to.sub(from).applyQuaternion(frame.rotation.clone().invert());
      return [local.x, local.y, 0];
    }
  }
  for (const i of active) {
    const axis = new THREE.Vector3().setComponent(i, 1).applyQuaternion(frame.rotation);
    delta[i] = lineCoordinate(ray, anchor, axis) - lineCoordinate(first, anchor, axis);
  }
  return delta;
}

export function liftDelta(first: THREE.Ray, ray: THREE.Ray, anchor: THREE.Vector3): number {
  return lineCoordinate(ray, anchor, VERTICAL) - lineCoordinate(first, anchor, VERTICAL);
}

export function objectSize(obj: SceneObject): Vec3 {
  return EDIT_AXES.map((i) => obj.dimensions[i] * Math.abs(obj.transform.scale?.[i] ?? 1)) as Vec3;
}

export function setObjectSize(obj: SceneObject, size: Vec3): void {
  const scale = obj.transform.scale ?? [1, 1, 1];
  if (obj.kind === "shape") {
    obj.dimensions = EDIT_AXES.map((i) => size[i] / Math.abs(scale[i] || 1)) as Vec3;
  } else {
    obj.transform.scale = EDIT_AXES.map((i) => (size[i] / obj.dimensions[i]) * Math.sign(scale[i] || 1)) as Vec3;
  }
}

export function resizedSize(before: Vec3, sides: ResizeSides, delta: Vec3, step: number, proportional: boolean, centered: boolean): Vec3 {
  const next = [...before] as Vec3;
  for (const axis of EDIT_AXES) {
    if (sides[axis] === 0 || Math.abs(delta[axis]) < 1e-7) continue;
    const value = before[axis] + delta[axis] * sides[axis] * (centered ? 2 : 1);
    next[axis] = Math.max(MIN_SIZE, snapValue(value, step));
  }
  if (!proportional || !sides[0] || !sides[1]) return next;
  const ratios = [next[0] / before[0], next[1] / before[1]] as const;
  const ratio = Math.abs(ratios[0] - 1) >= Math.abs(ratios[1] - 1) ? ratios[0] : ratios[1];
  return EDIT_AXES.map((i) => Number((before[i] * Math.max(ratio, MIN_SIZE / Math.min(...before))).toFixed(4))) as Vec3;
}

export function rotationAxis(obj: SceneObject, axis: EditAxis): THREE.Vector3 {
  const [x, y] = obj.transform.rotationDeg.map(THREE.MathUtils.degToRad);
  const prefix = new THREE.Euler(axis > 0 ? x : 0, axis > 1 ? y : 0, 0, "XYZ");
  return new THREE.Vector3().setComponent(axis, 1).applyEuler(prefix);
}

export function rotateDelta(first: THREE.Ray, ray: THREE.Ray, axis: THREE.Vector3, center: THREE.Vector3): number | null {
  const start = planePoint(first, axis, center, 0.2)?.sub(center);
  const end = planePoint(ray, axis, center, 0.2)?.sub(center);
  if (!start || !end || start.lengthSq() < 0.001 || end.lengthSq() < 0.001) return null;
  return THREE.MathUtils.radToDeg(Math.atan2(axis.dot(start.clone().cross(end)), start.dot(end)));
}
