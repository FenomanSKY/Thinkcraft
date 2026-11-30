// Pure project edits shared by the store (user actions) and the assistant (applied proposals).
// Each returns a new ProjectDoc (or the same object when nothing changes).
import type { PartKind, ProjectFile } from "@rakit/shared";
import { defaultWireColor, nextPartId, partDef, partPins, type BoardPin } from "../circuit/catalog";
import type { ProjectDoc } from "../store/store";

export type ProjectExtras = NonNullable<ProjectDoc["file"]>;

export const DEFAULT_FILE: ProjectExtras = {
  format: "rakit-project",
  version: 1,
  board: "arduino:avr:uno",
  sketch: "sketch.ino",
  scene: "scene.json",
  wires: [],
  bindings: [],
};

export function fileOf(d: ProjectDoc): ProjectExtras {
  return { ...DEFAULT_FILE, ...d.file };
}

export function addPartToDoc(d: ProjectDoc, kind: PartKind, opts: { id?: string; at?: { x: number; y: number } } = {}): { doc: ProjectDoc; id: string | null } {
  const def = partDef(kind);
  if (!def) return { doc: d, id: null };
  const id = opts.id && !d.parts.some((p) => p.id === opts.id) ? opts.id : nextPartId(d.parts, def.prefix);
  const f = fileOf(d);
  const placed = Object.keys(f.layout ?? {}).length;
  const pos = opts.at ?? { x: 380 + (placed % 3) * 190, y: 40 + Math.floor(placed / 3) * 170 };
  return {
    id,
    doc: { ...d, parts: [...d.parts, { id, kind, pins: {}, props: { ...def.props } }], file: { ...f, layout: { ...f.layout, [id]: pos } } },
  };
}

export function removePartFromDoc(d: ProjectDoc, id: string): ProjectDoc {
  if (id === "uno" || !d.parts.some((p) => p.id === id)) return d;
  const f = fileOf(d);
  const { [id]: _gone, ...layout } = f.layout ?? {};
  return {
    ...d,
    parts: d.parts.filter((p) => p.id !== id),
    file: {
      ...f,
      layout,
      wires: f.wires.filter((w) => !w.from.startsWith(`${id}.`)),
      bindings: f.bindings.filter((b) => b.partId !== id),
    },
  };
}

export function connectPinInDoc(d: ProjectDoc, partId: string, pin: string, target: BoardPin): ProjectDoc {
  const part = d.parts.find((p) => p.id === partId);
  if (!part) return d;
  const f = fileOf(d);
  const from = `${partId}.${pin}`;
  const old = f.wires.find((w) => w.from === from);
  const defs = partPins(part);
  const idx = defs.findIndex((p) => p.name === pin);
  const color = old?.color ?? defaultWireColor(defs[idx]?.type ?? "digital", f.wires.length + Math.max(idx, 0));
  return {
    ...d,
    parts: d.parts.map((p) => (p.id === partId ? { ...p, pins: { ...p.pins, [pin]: target } } : p)),
    file: { ...f, wires: [...f.wires.filter((w) => w.from !== from), { from, to: `uno.${target}`, color }] },
  };
}

export function disconnectPinInDoc(d: ProjectDoc, partId: string, pin: string): ProjectDoc {
  const f = fileOf(d);
  const from = `${partId}.${pin}`;
  return {
    ...d,
    parts: d.parts.map((p) => {
      if (p.id !== partId) return p;
      const { [pin]: _gone, ...pins } = p.pins;
      return { ...p, pins };
    }),
    file: { ...f, wires: f.wires.filter((w) => w.from !== from) },
  };
}

export type Binding = ProjectFile["bindings"][number];
