// [Diubah oleh Gemini - 2026-12-07] Perluas ops proyek untuk kabel universal (Bebas Kabel, waypoints, curved, breadboard endpoints), Rapikan Kabel, rotasi komponen, dan gerak Uno/Breadboard.
// Pure project edits shared by the store (user actions) and the assistant (applied proposals).
// Each returns a new ProjectDoc (or the same object when nothing changes).
import type { PartKind, ProjectFile, WireSpec, WireWaypoint } from "@rakit/shared";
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

/** Stable identifier for any wire (supports legacy wires without an explicit id). */
export function wireIdOf(w: WireSpec, index: number): string {
  return w.id ?? `w:${w.from}->${w.to}#${index}`;
}

/**
 * Unified list of wires in the project: merges persisted `file.wires` with any legacy direct `part.pins`
 * connections that do not yet have an explicit wire entry.
 */
export function effectiveWires(d: ProjectDoc): (WireSpec & { id: string })[] {
  const f = fileOf(d);
  const out: (WireSpec & { id: string })[] = [];
  const seenDirect = new Set<string>();
  const usedIds = new Set<string>();

  const claimId = (raw: string): string => {
    let id = raw;
    let n = 2;
    while (usedIds.has(id)) id = `${raw}_${n++}`;
    usedIds.add(id);
    return id;
  };

  f.wires.forEach((w, i) => {
    if (!w.from || !w.to) return;
    const id = claimId(w.id ?? `wire_${i}_${w.from}_${w.to}`);
    out.push({ ...w, id });
    if (w.to.startsWith("uno.")) seenDirect.add(`${w.from}=>${w.to}`);
    if (w.from.startsWith("uno.")) seenDirect.add(`${w.to}=>${w.from}`);
  });

  // Backfill any legacy part.pins entry missing from file.wires (e.g. templates / starter / AI proposals).
  for (const part of d.parts) {
    if (part.kind === "arduino-uno") continue;
    const defs = partPins(part);
    for (const [pin, target] of Object.entries(part.pins)) {
      if (!target) continue;
      const from = `${part.id}.${pin}`;
      const to = `uno.${target}`;
      if (seenDirect.has(`${from}=>${to}`)) continue;
      seenDirect.add(`${from}=>${to}`);
      const idx = defs.findIndex((p) => p.name === pin);
      const color = defaultWireColor(defs[idx]?.type ?? "digital", out.length + Math.max(idx, 0));
      out.push({ id: claimId(`legacy_${from}_${target}`), from, to, color });
    }
  }

  return out;
}

function nextWireId(wires: WireSpec[]): string {
  const used = new Set(wires.map((w) => w.id).filter(Boolean));
  let n = wires.length + 1;
  while (used.has(`w${n}`)) n++;
  return `w${n}`;
}

export function addPartToDoc(d: ProjectDoc, kind: PartKind, opts: { id?: string; at?: { x: number; y: number } } = {}): { doc: ProjectDoc; id: string | null } {
  const def = partDef(kind);
  if (!def) return { doc: d, id: null };
  const id = opts.id && !d.parts.some((p) => p.id === opts.id) ? opts.id : nextPartId(d.parts, def.prefix);
  const f = fileOf(d);
  const placed = Object.keys(f.layout ?? {}).filter((k) => k !== "uno" && k !== "breadboard").length;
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
      wires: f.wires.filter((w) => !w.from.startsWith(`${id}.`) && !w.to.startsWith(`${id}.`)),
      bindings: f.bindings.filter((b) => b.partId !== id),
    },
  };
}

export function connectPinInDoc(d: ProjectDoc, partId: string, pin: string, target: BoardPin): ProjectDoc {
  const part = d.parts.find((p) => p.id === partId);
  if (!part) return d;
  const f = fileOf(d);
  const from = `${partId}.${pin}`;
  const old = f.wires.find((w) => (w.from === from && w.to.startsWith("uno.")) || (w.to === from && w.from.startsWith("uno.")));
  const defs = partPins(part);
  const idx = defs.findIndex((p) => p.name === pin);
  const color = old?.color ?? defaultWireColor(defs[idx]?.type ?? "digital", f.wires.length + Math.max(idx, 0));
  const id = old?.id ?? nextWireId(f.wires);
  const filtered = f.wires.filter((w) => !((w.from === from && w.to.startsWith("uno.")) || (w.to === from && w.from.startsWith("uno."))));
  return {
    ...d,
    parts: d.parts.map((p) => (p.id === partId ? { ...p, pins: { ...p.pins, [pin]: target } } : p)),
    file: { ...f, wires: [...filtered, { id, from, to: `uno.${target}`, color }] },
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
    file: { ...f, wires: f.wires.filter((w) => w.from !== from && w.to !== from) },
  };
}

function parsePartEndpoint(ep: string): { partId: string; pin: string } | null {
  if (ep.startsWith("uno.") || ep.startsWith("bb.")) return null;
  const dot = ep.indexOf(".");
  if (dot <= 0) return null;
  return { partId: ep.slice(0, dot), pin: ep.slice(dot + 1) };
}

/** Add a universal circuit wire (Uno, part pin, or breadboard hole) with optional custom bend waypoints and curve style. */
export function addWireInDoc(
  d: ProjectDoc,
  from: string,
  to: string,
  opts: { color?: string; waypoints?: WireWaypoint[]; curved?: boolean } = {},
): { doc: ProjectDoc; id: string } {
  const base = effectiveWires(d);
  const f = fileOf(d);
  // Normalize part -> uno direction for clean consistency with legacy format when wiring part pin to Uno.
  let a = from;
  let b = to;
  if (a.startsWith("uno.") && parsePartEndpoint(b)) {
    a = to;
    b = from;
  }

  const partA = parsePartEndpoint(a);
  const isDirectToUno = Boolean(partA && b.startsWith("uno."));
  const boardTarget = isDirectToUno ? (b.slice(4) as BoardPin) : null;

  // Replace existing direct wire on the same part pin -> uno so Inspector stays 1:1.
  let nextWires = base.map((w) => ({ ...w }));
  let reusedColor: string | undefined;
  let reusedId: string | undefined;
  if (isDirectToUno) {
    const existing = nextWires.find((w) => (w.from === a && w.to.startsWith("uno.")) || (w.to === a && w.from.startsWith("uno.")));
    if (existing) {
      reusedColor = existing.color;
      reusedId = existing.id;
      nextWires = nextWires.filter((w) => w.id !== existing.id);
    }
  } else {
    // Avoid creating exact duplicate wire between the same two endpoints.
    const dup = nextWires.find((w) => (w.from === a && w.to === b) || (w.from === b && w.to === a));
    if (dup) {
      reusedColor = dup.color;
      reusedId = dup.id;
      nextWires = nextWires.filter((w) => w.id !== dup.id);
    }
  }

  // Pick a sensible default wire color (red for 5V/+, dark grey for GND/-, palette for signal).
  let color = opts.color ?? reusedColor;
  if (!color) {
    if (a === "uno.5V" || b === "uno.5V" || a === "uno.3V3" || b === "uno.3V3" || a.startsWith("bb.tp_") || b.startsWith("bb.tp_") || a.startsWith("bb.bp_") || b.startsWith("bb.bp_")) {
      color = "#e5534b";
    } else if (a === "uno.GND" || b === "uno.GND" || a.startsWith("bb.tn_") || b.startsWith("bb.tn_") || a.startsWith("bb.bn_") || b.startsWith("bb.bn_")) {
      color = "#7d8590";
    } else if (partA) {
      const part = d.parts.find((p) => p.id === partA.partId);
      const defs = part ? partPins(part) : [];
      const idx = defs.findIndex((p) => p.name === partA.pin);
      color = defaultWireColor(defs[idx]?.type ?? "digital", nextWires.length + Math.max(idx, 0));
    } else {
      color = defaultWireColor("digital", nextWires.length);
    }
  }

  const id = reusedId ?? nextWireId(nextWires);
  const cleanWaypoints = opts.waypoints?.length
    ? opts.waypoints.map((pt) => ({ x: Math.round(pt.x), y: Math.round(pt.y) }))
    : undefined;
  const newWire: WireSpec & { id: string } = {
    id,
    from: a,
    to: b,
    color,
    ...(cleanWaypoints ? { waypoints: cleanWaypoints } : {}),
    ...(opts.curved !== undefined ? { curved: opts.curved } : {}),
  };
  nextWires.push(newWire);

  let nextParts = d.parts;
  if (isDirectToUno && partA && boardTarget) {
    nextParts = d.parts.map((p) => (p.id === partA.partId ? { ...p, pins: { ...p.pins, [partA.pin]: boardTarget } } : p));
  }

  return {
    id,
    doc: {
      ...d,
      parts: nextParts,
      file: { ...f, wires: nextWires },
    },
  };
}

/** Update visual or routing properties (color, custom bend waypoints, curved mode) of a circuit wire. */
export function updateWireInDoc(
  d: ProjectDoc,
  wireId: string,
  patch: Partial<Pick<WireSpec, "color" | "waypoints" | "curved">>,
): ProjectDoc {
  const base = effectiveWires(d);
  if (!base.some((w) => w.id === wireId)) return d;
  const f = fileOf(d);
  const nextWires = base.map((w) => {
    if (w.id !== wireId) return w;
    const updated: WireSpec = { ...w, ...patch, id: w.id };
    if (patch.waypoints !== undefined) {
      if (patch.waypoints.length === 0) delete updated.waypoints;
      else updated.waypoints = patch.waypoints.map((pt) => ({ x: Math.round(pt.x), y: Math.round(pt.y) }));
    }
    return updated;
  });
  return { ...d, file: { ...f, wires: nextWires } };
}

/** Remove a circuit wire by id (also removes the mirrored `part.pins` entry if it was a direct part->Uno wire). */
export function removeWireInDoc(d: ProjectDoc, wireId: string): ProjectDoc {
  const base = effectiveWires(d);
  const target = base.find((w) => w.id === wireId);
  if (!target) return d;
  const f = fileOf(d);
  const nextWires = base.filter((w) => w.id !== wireId);

  let nextParts = d.parts;
  const pFrom = parsePartEndpoint(target.from);
  const pTo = parsePartEndpoint(target.to);
  if (pFrom && target.to.startsWith("uno.")) {
    const boardPin = target.to.slice(4);
    nextParts = d.parts.map((p) => {
      if (p.id !== pFrom.partId || p.pins[pFrom.pin] !== boardPin) return p;
      const { [pFrom.pin]: _gone, ...pins } = p.pins;
      return { ...p, pins };
    });
  } else if (pTo && target.from.startsWith("uno.")) {
    const boardPin = target.from.slice(4);
    nextParts = d.parts.map((p) => {
      if (p.id !== pTo.partId || p.pins[pTo.pin] !== boardPin) return p;
      const { [pTo.pin]: _gone, ...pins } = p.pins;
      return { ...p, pins };
    });
  }

  return { ...d, parts: nextParts, file: { ...f, wires: nextWires } };
}

/** Clear custom bends on all wires (or reset to clean auto-routed tidy paths) in one undoable step. */
export function tidyWiresInDoc(d: ProjectDoc, curved?: boolean): ProjectDoc {
  const base = effectiveWires(d);
  if (base.length === 0) return d;
  const f = fileOf(d);
  const nextWires = base.map((w) => {
    const clean: WireSpec = { id: w.id, from: w.from, to: w.to, color: w.color };
    if (curved !== undefined) clean.curved = curved;
    else if (w.curved !== undefined) clean.curved = w.curved;
    return clean;
  });
  return { ...d, file: { ...f, wires: nextWires } };
}

/** Rotate a placed component clockwise by `deltaDeg` (default 90°). */
export function rotatePartInDoc(d: ProjectDoc, partId: string, deltaDeg = 90): ProjectDoc {
  if (partId === "uno" || !d.parts.some((p) => p.id === partId)) return d;
  const f = fileOf(d);
  const cur = f.layout?.[partId] ?? { x: 380, y: 40 };
  const nextRot = (((cur.rot ?? 0) + deltaDeg) % 360 + 360) % 360;
  return {
    ...d,
    file: {
      ...f,
      layout: {
        ...f.layout,
        [partId]: nextRot === 0 ? { x: cur.x, y: cur.y } : { x: cur.x, y: cur.y, rot: nextRot },
      },
    },
  };
}

/** Move a part or board element ("uno" | "breadboard") while preserving its rotation. */
export function moveCircuitNodeInDoc(d: ProjectDoc, id: string, x: number, y: number): ProjectDoc {
  const f = fileOf(d);
  const prev = f.layout?.[id];
  const next = prev?.rot ? { x: Math.round(x), y: Math.round(y), rot: prev.rot } : { x: Math.round(x), y: Math.round(y) };
  return { ...d, file: { ...f, layout: { ...f.layout, [id]: next } } };
}

export type Binding = ProjectFile["bindings"][number];
