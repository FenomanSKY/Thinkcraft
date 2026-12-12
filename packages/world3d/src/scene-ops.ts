// [Diubah oleh Gemini - 2026-12-07] Bersihkan kabel 3D yang terhubung saat objek dihapus di removeObjectsInDoc.
// [Diubah oleh Codex - 2026-11-29] Menyelaraskan tinggi conveyor dengan diameter dan tebal sabuk dalam satu perintah
// [Diubah oleh Gemini - 2026-11-29] Operasi pemodelan dokumen murni: duplicate, mirror, align, array, update, ungroup
import {
  generateObjectId,
  conveyorDimensions,
  type AlignMode,
  type AxisName,
  type GroupObject,
  type ObjectRole,
  type PhysicsSpec,
  type SceneDoc,
  type SceneObject,
  type TransformSpec,
  type Vec3,
} from "./scene-types.js";
import { cloneSceneDoc, cloneSceneObject } from "./scene-patch.js";
import { computeBounds, type BoundingBox3 } from "./geometry/mesh-math.js";

export type ObjectUpdatePatch = Partial<{
  name: string;
  parentId: string | null;
  dimensions: Vec3;
  segments: number;
  color: string;
  material: SceneObject["material"];
  role: ObjectRole;
  locked: boolean;
  hidden: boolean;
  text: string;
  params: Record<string, number | string | boolean>;
  transform: Partial<TransformSpec>;
  physics: Partial<PhysicsSpec>;
  joint: SceneObject["joint"] | null;
  meta: Record<string, unknown>;
}>;

const AXIS_INDEX: Record<AxisName, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

export function uniqueObjectName(doc: SceneDoc, baseName: string): string {
  const existing = new Set(doc.objects.map((o) => o.name));
  if (!existing.has(baseName)) return baseName;
  let n = 2;
  while (existing.has(`${baseName} ${n}`)) n += 1;
  return `${baseName} ${n}`;
}

export function assignFreshIds(obj: SceneObject): SceneObject {
  const copy = cloneSceneObject(obj);
  copy.id = generateObjectId(copy.kind === "group" ? "grp" : copy.kind === "mesh" ? "msh" : "shp");
  if (copy.kind === "group") {
    copy.operands = copy.operands.map(assignFreshIds);
  }
  return copy;
}

export function computeApproxObjectBounds(obj: SceneObject): BoundingBox3 {
  const [dx, dy, dz] = obj.dimensions;
  const sx = obj.transform.scale?.[0] ?? 1;
  const sy = obj.transform.scale?.[1] ?? 1;
  const sz = obj.transform.scale?.[2] ?? 1;
  const hx = Math.abs(dx * sx) * 0.5;
  const hy = Math.abs(dy * sy) * 0.5;
  const hz = Math.abs(dz * sz);
  const [rx, ry, rz] = obj.transform.rotationDeg.map((d) => (d * Math.PI) / 180) as Vec3;
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  const [px, py, pz] = obj.transform.position;

  const corners: number[] = [];
  for (const x0 of [-hx, hx]) {
    for (const y0 of [-hy, hy]) {
      for (const z0 of [0, hz]) {
        let x = x0, y = y0, z = z0;
        const y1 = y * cx - z * sxr;
        const z1 = y * sxr + z * cx;
        y = y1; z = z1;
        const x2 = x * cy + z * syr;
        const z2 = -x * syr + z * cy;
        x = x2; z = z2;
        const x3 = x * cz - y * szr;
        const y3 = x * szr + y * cz;
        corners.push(x3 + px, y3 + py, z + pz);
      }
    }
  }
  return computeBounds(corners);
}

export function applyObjectUpdate(
  doc: SceneDoc,
  id: string,
  patch: ObjectUpdatePatch
): { nextDoc: SceneDoc; updated: SceneObject | null } {
  const nextDoc = cloneSceneDoc(doc);
  const idx = nextDoc.objects.findIndex((o) => o.id === id);
  if (idx < 0) return { nextDoc: doc, updated: null };

  const target = nextDoc.objects[idx]!;
  if (patch.name !== undefined && patch.name.trim()) target.name = patch.name.trim();
  if (patch.parentId !== undefined) target.parentId = patch.parentId;
  if (patch.dimensions) {
    target.dimensions = [
      Math.max(0.1, patch.dimensions[0]),
      Math.max(0.1, patch.dimensions[1]),
      Math.max(0.1, patch.dimensions[2]),
    ];
  }
  if (patch.segments !== undefined && Number.isFinite(patch.segments)) {
    target.segments = Math.max(6, Math.min(64, Math.round(patch.segments)));
  }
  if (patch.color !== undefined) target.color = patch.color;
  if (patch.material !== undefined) target.material = patch.material;
  if (patch.role !== undefined) target.role = patch.role;
  if (patch.locked !== undefined) target.locked = patch.locked;
  if (patch.hidden !== undefined) target.hidden = patch.hidden;
  if (patch.transform) {
    if (patch.transform.position) target.transform.position = [...patch.transform.position] as Vec3;
    if (patch.transform.rotationDeg) target.transform.rotationDeg = [...patch.transform.rotationDeg] as Vec3;
    if (patch.transform.scale) target.transform.scale = [...patch.transform.scale] as Vec3;
    if (patch.transform.mirror) {
      target.transform.mirror = { ...target.transform.mirror, ...patch.transform.mirror };
    }
  }
  if (patch.physics) {
    target.physics = { ...target.physics, ...patch.physics };
  }
  if (patch.joint !== undefined) {
    if (patch.joint === null) delete target.joint;
    else target.joint = structuredClone(patch.joint);
  }
  if (patch.meta !== undefined) {
    target.meta = structuredClone(patch.meta);
  }
  if (target.kind === "shape") {
    if (patch.text !== undefined) target.text = patch.text;
    if (patch.params !== undefined) target.params = { ...target.params, ...patch.params };
    target.dimensions = conveyorDimensions(target.shape, target.dimensions, target.params);
  }
  if (target.kind === "group") {
    target.revision = (target.revision ?? 1) + 1;
  }

  return { nextDoc, updated: target };
}

export function duplicateObjectsInDoc(
  doc: SceneDoc,
  ids: string[],
  offset: Vec3 = [10, 0, 0]
): { nextDoc: SceneDoc; created: SceneObject[] } {
  const nextDoc = cloneSceneDoc(doc);
  const idSet = new Set(ids);
  const created: SceneObject[] = [];
  for (const obj of doc.objects) {
    if (!idSet.has(obj.id)) continue;
    const copy = assignFreshIds(obj);
    copy.name = uniqueObjectName(nextDoc, obj.name);
    copy.transform.position = [
      copy.transform.position[0] + offset[0],
      copy.transform.position[1] + offset[1],
      copy.transform.position[2] + offset[2],
    ];
    nextDoc.objects.push(copy);
    created.push(copy);
  }
  return { nextDoc, created };
}

export function mirrorObjectsInDoc(
  doc: SceneDoc,
  ids: string[],
  axis: AxisName
): { nextDoc: SceneDoc; touched: string[] } {
  const nextDoc = cloneSceneDoc(doc);
  const idSet = new Set(ids);
  const touched: string[] = [];
  for (const obj of nextDoc.objects) {
    if (!idSet.has(obj.id) || obj.locked) continue;
    const prev = obj.transform.mirror?.[axis] ?? false;
    obj.transform.mirror = {
      ...obj.transform.mirror,
      [axis]: !prev,
    };
    if (obj.kind === "group") {
      obj.revision = (obj.revision ?? 1) + 1;
    }
    touched.push(obj.id);
  }
  return { nextDoc, touched };
}

export function alignObjectsInDoc(
  doc: SceneDoc,
  ids: string[],
  axis: AxisName,
  mode: AlignMode,
  getBounds: (obj: SceneObject) => BoundingBox3 = computeApproxObjectBounds
): { nextDoc: SceneDoc; touched: string[] } {
  const nextDoc = cloneSceneDoc(doc);
  const selected = nextDoc.objects.filter((o) => ids.includes(o.id) && !o.locked);
  if (selected.length < 2) {
    return { nextDoc: doc, touched: [] };
  }
  const axIdx = AXIS_INDEX[axis];
  const boundsList = selected.map((o) => getBounds(o));
  const anchors = boundsList.map((b) =>
    mode === "min" ? b.min[axIdx] : mode === "max" ? b.max[axIdx] : b.center[axIdx]
  );

  const target =
    mode === "min"
      ? Math.min(...anchors)
      : mode === "max"
      ? Math.max(...anchors)
      : anchors.reduce((a, b) => a + b, 0) / anchors.length;

  const touched: string[] = [];
  selected.forEach((obj, i) => {
    const delta = target - anchors[i]!;
    if (Math.abs(delta) > 1e-6) {
      obj.transform.position[axIdx] = Number((obj.transform.position[axIdx] + delta).toFixed(4));
      touched.push(obj.id);
    }
  });
  return { nextDoc, touched };
}

export function arrayObjectInDoc(
  doc: SceneDoc,
  id: string,
  count: number,
  offset: Vec3
): { nextDoc: SceneDoc; created: SceneObject[] } {
  const cleanCount = Math.max(1, Math.min(64, Math.floor(count)));
  const source = doc.objects.find((o) => o.id === id);
  if (!source) return { nextDoc: doc, created: [] };

  const nextDoc = cloneSceneDoc(doc);
  const created: SceneObject[] = [];
  for (let step = 1; step <= cleanCount; step++) {
    const copy = assignFreshIds(source);
    copy.name = uniqueObjectName(nextDoc, source.name);
    copy.transform.position = [
      Number((source.transform.position[0] + offset[0] * step).toFixed(4)),
      Number((source.transform.position[1] + offset[1] * step).toFixed(4)),
      Number((source.transform.position[2] + offset[2] * step).toFixed(4)),
    ];
    nextDoc.objects.push(copy);
    created.push(copy);
  }
  return { nextDoc, created };
}

export function removeObjectsInDoc(
  doc: SceneDoc,
  ids: string[]
): { nextDoc: SceneDoc; removedIds: string[] } {
  const idSet = new Set(ids);
  const nextDoc = cloneSceneDoc(doc);
  const removedIds: string[] = [];
  nextDoc.objects = nextDoc.objects.filter((o) => {
    if (idSet.has(o.id) && !o.locked) {
      removedIds.push(o.id);
      return false;
    }
    return true;
  });
  if (removedIds.length > 0 && nextDoc.cables && nextDoc.cables.length > 0) {
    const removedSet = new Set(removedIds);
    const remaining = nextDoc.cables.filter((c) => !removedSet.has(c.fromObjectId) && !removedSet.has(c.toObjectId));
    if (remaining.length > 0) nextDoc.cables = remaining;
    else delete nextDoc.cables;
  }
  return { nextDoc, removedIds };
}

export function setRoleInDoc(
  doc: SceneDoc,
  ids: string[],
  role: ObjectRole
): { nextDoc: SceneDoc; touched: string[] } {
  const idSet = new Set(ids);
  const nextDoc = cloneSceneDoc(doc);
  const touched: string[] = [];
  for (const obj of nextDoc.objects) {
    if (idSet.has(obj.id) && !obj.locked && obj.role !== role) {
      obj.role = role;
      touched.push(obj.id);
    }
  }
  return { nextDoc, touched };
}

/**
 * Mengurai GroupObject menjadi operand aslinya dan meneruskan perubahan posisi/skala/rotasi group jika ada.
 */
export function ungroupObjectInDoc(
  doc: SceneDoc,
  groupId: string
): { nextDoc: SceneDoc; restored: SceneObject[] } {
  const idx = doc.objects.findIndex((o) => o.id === groupId);
  if (idx < 0) return { nextDoc: doc, restored: [] };
  const target = doc.objects[idx]!;
  if (target.kind !== "group" || target.locked) {
    return { nextDoc: doc, restored: [] };
  }

  const nextDoc = cloneSceneDoc(doc);
  const grp = nextDoc.objects[idx] as GroupObject;
  const orig = grp.originalBounds ?? {
    position: [...grp.transform.position] as Vec3,
    dimensions: [...grp.dimensions] as Vec3,
  };

  const dx = grp.transform.position[0] - orig.position[0];
  const dy = grp.transform.position[1] - orig.position[1];
  const dz = grp.transform.position[2] - orig.position[2];
  const sx = orig.dimensions[0] > 1e-6 ? grp.dimensions[0] / orig.dimensions[0] : 1;
  const sy = orig.dimensions[1] > 1e-6 ? grp.dimensions[1] / orig.dimensions[1] : 1;
  const sz = orig.dimensions[2] > 1e-6 ? grp.dimensions[2] / orig.dimensions[2] : 1;
  const hasScale = Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4 || Math.abs(sz - 1) > 1e-4;
  const hasRot = grp.transform.rotationDeg.some((r) => Math.abs(r) > 1e-4);

  const restored = grp.operands.map((op) => {
    const child = cloneSceneObject(op);
    // Terapkan skala relatif terhadap pusat alas group asal, lalu geser delta translasi
    if (hasScale) {
      child.transform.position = [
        orig.position[0] + (child.transform.position[0] - orig.position[0]) * sx + dx,
        orig.position[1] + (child.transform.position[1] - orig.position[1]) * sy + dy,
        orig.position[2] + (child.transform.position[2] - orig.position[2]) * sz + dz,
      ];
      child.dimensions = [
        Math.max(0.1, child.dimensions[0] * sx),
        Math.max(0.1, child.dimensions[1] * sy),
        Math.max(0.1, child.dimensions[2] * sz),
      ];
    } else {
      child.transform.position = [
        child.transform.position[0] + dx,
        child.transform.position[1] + dy,
        child.transform.position[2] + dz,
      ];
    }
    if (hasRot) {
      child.transform.rotationDeg = [
        child.transform.rotationDeg[0] + grp.transform.rotationDeg[0],
        child.transform.rotationDeg[1] + grp.transform.rotationDeg[1],
        child.transform.rotationDeg[2] + grp.transform.rotationDeg[2],
      ];
    }
    if (grp.transform.mirror) {
      child.transform.mirror = {
        x: Boolean(child.transform.mirror?.x) !== Boolean(grp.transform.mirror.x),
        y: Boolean(child.transform.mirror?.y) !== Boolean(grp.transform.mirror.y),
        z: Boolean(child.transform.mirror?.z) !== Boolean(grp.transform.mirror.z),
      };
    }
    return child;
  });

  nextDoc.objects.splice(idx, 1, ...restored);
  return { nextDoc, restored };
}
