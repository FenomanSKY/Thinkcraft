// [Diubah oleh Codex - 2026-11-30] Gunakan opsi part dari katalog saat menerapkan proposal binding.
// Turning assistant proposals into project edits, and describing them for the review cards.
import { bindingFitsObject, bindingOption, type AssistantCircuitOp, type AssistantProposal, type AssistantWorldOp, type PartKind } from "@rakit/shared";
import { applyObjectUpdate, type ObjectUpdatePatch, type SceneObject } from "@rakit/world3d";
import { isCompatible, partDef, partPins, type BoardPin } from "../circuit/catalog";
import { addPartToDoc, connectPinInDoc, disconnectPinInDoc, fileOf, removePartFromDoc } from "../project/ops";
import type { ProjectDoc } from "../store/store";

export interface ApplyResult {
  doc: ProjectDoc;
  /** Ops that could not be applied (the rest still are). */
  problems: string[];
}

export function applyProposal(d: ProjectDoc, p: AssistantProposal): ApplyResult {
  if (p.domain === "sketch") return { doc: d.sketch === p.sketch ? d : { ...d, sketch: p.sketch }, problems: [] };
  if (p.domain === "circuit") return applyCircuitOps(d, p.ops);
  return applyWorldOps(d, p.ops);
}

function applyCircuitOps(d: ProjectDoc, ops: AssistantCircuitOp[]): ApplyResult {
  const problems: string[] = [];
  let doc = d;
  // Ids the agent chose for new parts → ids actually given (they can differ if taken).
  const alias = new Map<string, string>();
  const ref = (id: string) => alias.get(id) ?? id;
  for (const op of ops) {
    switch (op.op) {
      case "addPart": {
        const def = partDef(op.kind as PartKind);
        if (!def?.supported) { problems.push(`${op.kind} is not simulated`); break; }
        const r = addPartToDoc(doc, op.kind as PartKind, { id: op.id });
        if (r.id && op.id && r.id !== op.id) alias.set(op.id, r.id);
        doc = r.doc;
        break;
      }
      case "removePart":
        if (!doc.parts.some((p) => p.id === ref(op.id))) problems.push(`no part ${op.id}`);
        else doc = removePartFromDoc(doc, ref(op.id));
        break;
      case "connect": {
        const part = doc.parts.find((p) => p.id === ref(op.part));
        const pin = part && partPins(part).find((x) => x.name === op.pin);
        if (!part) problems.push(`no part ${op.part}`);
        else if (!pin) problems.push(`${op.part} has no pin "${op.pin}"`);
        else if (!isCompatible(pin.type, op.board as BoardPin)) problems.push(`${op.part}.${op.pin} (${pin.type}) cannot go to ${op.board}`);
        else doc = connectPinInDoc(doc, part.id, op.pin, op.board as BoardPin);
        break;
      }
      case "disconnect":
        doc = disconnectPinInDoc(doc, ref(op.part), op.pin);
        break;
      case "setProp": {
        const part = doc.parts.find((p) => p.id === ref(op.part));
        if (!part) { problems.push(`no part ${op.part}`); break; }
        doc = { ...doc, parts: doc.parts.map((p) => (p === part ? { ...p, props: { ...p.props, [op.key]: op.value } } : p)) };
        break;
      }
    }
  }
  return { doc, problems };
}

function toPatch(o: SceneObject, patch: Extract<AssistantWorldOp, { op: "updateObject" }>["patch"]): ObjectUpdatePatch {
  const out: ObjectUpdatePatch = {};
  if (patch.name) out.name = patch.name;
  if (patch.position || patch.rotationDeg) out.transform = { ...(patch.position ? { position: patch.position } : {}), ...(patch.rotationDeg ? { rotationDeg: patch.rotationDeg } : {}) };
  if (patch.dimensions) out.dimensions = patch.dimensions;
  if (patch.color) out.color = patch.color;
  if (patch.material) out.material = patch.material;
  if (patch.physics) out.physics = { ...o.physics, ...patch.physics };
  return out;
}

function applyWorldOps(d: ProjectDoc, ops: AssistantWorldOp[]): ApplyResult {
  const problems: string[] = [];
  let scene = d.scene;
  let bindings = [...fileOf(d).bindings];
  for (const op of ops) {
    if (op.op === "updateObject") {
      const obj = scene.objects.find((o) => o.id === op.id);
      if (!obj) { problems.push(`no 3D object ${op.id}`); continue; }
      scene = applyObjectUpdate(scene, op.id, toPatch(obj, op.patch)).nextDoc;
    } else if (op.op === "addBinding") {
      const part = d.parts.find((p) => p.id === op.partId);
      if (!part) { problems.push("no part " + op.partId); continue; }
      const obj = scene.objects.find((o) => o.id === op.objectId);
      if (!obj) { problems.push(`no 3D object ${op.objectId}`); continue; }
      const option = bindingOption(part.kind, op.mapping);
      if (!option || !bindingFitsObject(option.mapping, obj)) {
        problems.push(op.mapping + " cannot bind " + part.id + " to " + obj.name);
        continue;
      }
      const sensor = option.sensor;
      if ((sensor === "mass" || sensor === "color") && !obj.meta?.sensor) {
        scene = applyObjectUpdate(scene, obj.id, { meta: { ...obj.meta, sensor } }).nextDoc;
      }
      const params = option.params || op.params ? { ...option.params, ...op.params } : undefined;
      bindings.push({ partId: op.partId, objectId: op.objectId, mapping: op.mapping, ...(params ? { params } : {}) });
    } else {
      const n = bindings.length;
      bindings = bindings.filter((b) => !(b.partId === op.partId && b.objectId === op.objectId && b.mapping === op.mapping));
      if (bindings.length === n) problems.push(`no binding ${op.partId} → ${op.objectId} (${op.mapping})`);
    }
  }
  return { doc: { ...d, scene, file: { ...fileOf(d), bindings } }, problems };
}

/** Human-readable lines for a circuit / world card. */
export function describeOps(d: ProjectDoc, p: AssistantProposal): { sign: "+" | "-" | "~"; text: string }[] {
  if (p.domain === "circuit") {
    return p.ops.map((op) => {
      switch (op.op) {
        case "addPart": return { sign: "+", text: `${partDef(op.kind as PartKind)?.label ?? op.kind}${op.id ? ` (${op.id})` : ""}` };
        case "removePart": return { sign: "-", text: `Remove ${op.id}` };
        case "connect": return { sign: "+", text: `${op.part}.${op.pin} → UNO ${op.board}` };
        case "disconnect": return { sign: "-", text: `${op.part}.${op.pin} unwired` };
        case "setProp": return { sign: "~", text: `${op.part}.${op.key} = ${String(op.value)}` };
      }
    });
  }
  if (p.domain === "world") {
    type Line = { sign: "+" | "-" | "~"; text: string };
    return p.ops.flatMap((op): Line[] => {
      if (op.op === "addBinding") return [{ sign: "+" as const, text: `Bind ${op.partId} → ${op.objectId} (${op.mapping})` }];
      if (op.op === "removeBinding") return [{ sign: "-" as const, text: `Unbind ${op.partId} → ${op.objectId} (${op.mapping})` }];
      const o = d.scene.objects.find((x) => x.id === op.id);
      const name = o?.name ?? op.id;
      const lines: Line[] = [];
      const v = (a: unknown) => (Array.isArray(a) ? a.map((n) => Math.round(Number(n) * 100) / 100).join(", ") : String(a));
      const pairs: [string, unknown, unknown][] = [
        ["name", o?.name, op.patch.name],
        ["position", o?.transform.position, op.patch.position],
        ["rotation", o?.transform.rotationDeg, op.patch.rotationDeg],
        ["size", o?.dimensions, op.patch.dimensions],
        ["colour", o?.color, op.patch.color],
        ["material", o?.material, op.patch.material],
        ["body", o?.physics.body, op.patch.physics?.body],
        ["mass kg", o?.physics.massKg, op.patch.physics?.massKg],
        ["friction", o?.physics.friction, op.patch.physics?.friction],
        ["magnet", o?.physics.magnet, op.patch.physics?.magnet],
      ];
      for (const [k, before, after] of pairs) if (after !== undefined) lines.push({ sign: "~", text: `${name} ${k}: ${before === undefined ? "?" : v(before)} → ${v(after)}` });
      return lines;
    });
  }
  return [];
}

export interface DiffLine { kind: " " | "+" | "-" | "…"; text: string; line?: number }

/** Line diff (LCS) with 2 lines of context around changes; long files fall back to a summary. */
export function diffLines(before: string, after: string, context = 2): DiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  if (a.length * b.length > 4_000_000) return [{ kind: "…", text: `${a.length} → ${b.length} lines (too long to diff)` }];
  const n = a.length, m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const all: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { all.push({ kind: " ", text: a[i]!, line: j + 1 }); i++; j++; }
    else if (j < m && (i >= n || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) { all.push({ kind: "+", text: b[j]!, line: j + 1 }); j++; }
    else { all.push({ kind: "-", text: a[i]! }); i++; }
  }
  const keep = all.map((l, k) => l.kind !== " " || all.slice(Math.max(0, k - context), k + context + 1).some((x) => x.kind !== " "));
  const out: DiffLine[] = [];
  all.forEach((l, k) => {
    if (keep[k]) out.push(l);
    else if (out.at(-1)?.kind !== "…") out.push({ kind: "…", text: "" });
  });
  return out;
}
