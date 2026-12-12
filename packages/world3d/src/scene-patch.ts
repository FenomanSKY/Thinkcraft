// [Diubah oleh Gemini - 2026-12-07] Dukung diff dan applyScenePatch untuk cables 3D pada Undo/Redo global.
// [Diubah oleh Gemini - 2026-11-29] Util delta patch dan command yang dapat diterapkan maju dan dibalik penuh (apply/revert)
import type { SceneDoc, SceneObject, ScenePatch, WorldCommand } from "./scene-types.js";

export function cloneSceneObject<T extends SceneObject>(obj: T): T {
  return structuredClone(obj);
}

export function cloneSceneDoc(doc: SceneDoc): SceneDoc {
  return structuredClone(doc);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

/**
 * Menghitung patch delta minimal antara beforeDoc dan afterDoc.
 * Menjamin applyScenePatch(beforeDoc, after) == afterDoc dan applyScenePatch(afterDoc, before) == beforeDoc.
 */
export function diffScene(
  beforeDoc: SceneDoc,
  afterDoc: SceneDoc
): { before: ScenePatch; after: ScenePatch; affectedIds: string[] } {
  const beforeMap = new Map(beforeDoc.objects.map((o) => [o.id, o]));
  const afterMap = new Map(afterDoc.objects.map((o) => [o.id, o]));

  const beforeUpsert: SceneObject[] = [];
  const beforeRemove: string[] = [];
  const afterUpsert: SceneObject[] = [];
  const afterRemove: string[] = [];
  const affectedSet = new Set<string>();

  for (const [id, afterObj] of afterMap) {
    const beforeObj = beforeMap.get(id);
    if (!beforeObj) {
      afterUpsert.push(cloneSceneObject(afterObj));
      beforeRemove.push(id);
      affectedSet.add(id);
    } else if (stableJson(beforeObj) !== stableJson(afterObj)) {
      afterUpsert.push(cloneSceneObject(afterObj));
      beforeUpsert.push(cloneSceneObject(beforeObj));
      affectedSet.add(id);
    }
  }

  for (const [id, beforeObj] of beforeMap) {
    if (!afterMap.has(id)) {
      afterRemove.push(id);
      beforeUpsert.push(cloneSceneObject(beforeObj));
      affectedSet.add(id);
    }
  }

  const beforeOrder = beforeDoc.objects.map((o) => o.id);
  const afterOrder = afterDoc.objects.map((o) => o.id);
  const orderChanged =
    beforeOrder.length !== afterOrder.length ||
    beforeOrder.some((id, idx) => id !== afterOrder[idx]);

  const before: ScenePatch = {};
  const after: ScenePatch = {};

  if (beforeUpsert.length > 0) before.upsert = beforeUpsert;
  if (beforeRemove.length > 0) before.remove = beforeRemove;
  if (afterUpsert.length > 0) after.upsert = afterUpsert;
  if (afterRemove.length > 0) after.remove = afterRemove;

  if (orderChanged) {
    before.order = beforeOrder;
    after.order = afterOrder;
  }

  if (beforeDoc.gridSnapMm !== afterDoc.gridSnapMm) {
    if (beforeDoc.gridSnapMm !== undefined) before.gridSnapMm = beforeDoc.gridSnapMm;
    if (afterDoc.gridSnapMm !== undefined) after.gridSnapMm = afterDoc.gridSnapMm;
  }

  const beforeCables = beforeDoc.cables ?? [];
  const afterCables = afterDoc.cables ?? [];
  if (stableJson(beforeCables) !== stableJson(afterCables)) {
    before.cables = structuredClone(beforeCables);
    after.cables = structuredClone(afterCables);
    for (const c of beforeCables) affectedSet.add(c.id);
    for (const c of afterCables) affectedSet.add(c.id);
  }

  return { before, after, affectedIds: [...affectedSet] };
}

export function isEmptyPatch(patch: ScenePatch): boolean {
  return (
    (!patch.upsert || patch.upsert.length === 0) &&
    (!patch.remove || patch.remove.length === 0) &&
    patch.order === undefined &&
    patch.gridSnapMm === undefined &&
    patch.cables === undefined
  );
}

export function createWorldCommand(
  label: string,
  domain: "world" | "design",
  beforeDoc: SceneDoc,
  afterDoc: SceneDoc
): WorldCommand | null {
  const { before, after, affectedIds } = diffScene(beforeDoc, afterDoc);
  if (isEmptyPatch(before) && isEmptyPatch(after)) {
    return null;
  }
  return { label, domain, affectedIds, before, after };
}

/**
 * Menerapkan ScenePatch secara immutable ke SceneDoc dan mengembalikan SceneDoc baru.
 */
export function applyScenePatch(scene: SceneDoc, patch: ScenePatch): SceneDoc {
  const next = cloneSceneDoc(scene);
  const byId = new Map(next.objects.map((o) => [o.id, o]));
  const currentOrder = next.objects.map((o) => o.id);

  if (patch.remove) {
    for (const id of patch.remove) {
      byId.delete(id);
    }
  }

  if (patch.upsert) {
    for (const obj of patch.upsert) {
      const existed = byId.has(obj.id);
      byId.set(obj.id, cloneSceneObject(obj));
      if (!existed && !currentOrder.includes(obj.id)) {
        currentOrder.push(obj.id);
      }
    }
  }

  if (patch.order) {
    const ordered: SceneObject[] = [];
    const seen = new Set<string>();
    for (const id of patch.order) {
      const item = byId.get(id);
      if (item && !seen.has(id)) {
        ordered.push(item);
        seen.add(id);
      }
    }
    for (const [id, item] of byId) {
      if (!seen.has(id)) {
        ordered.push(item);
      }
    }
    next.objects = ordered;
  } else {
    next.objects = currentOrder
      .map((id) => byId.get(id))
      .filter((o): o is SceneObject => o !== undefined);
  }

  if (patch.gridSnapMm !== undefined) {
    next.gridSnapMm = patch.gridSnapMm;
  }

  if (patch.cables !== undefined) {
    if (patch.cables.length > 0) next.cables = structuredClone(patch.cables);
    else delete next.cables;
  }

  return next;
}

export function applyCommand(scene: SceneDoc, cmd: WorldCommand): SceneDoc {
  return applyScenePatch(scene, cmd.after);
}

export function revertCommand(scene: SceneDoc, cmd: WorldCommand): SceneDoc {
  return applyScenePatch(scene, cmd.before);
}
