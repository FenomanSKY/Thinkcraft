// [Diubah oleh Gemini - 2026-12-12] Tambah state cleanSim/cleanSimHudHidden, aksi stepSim (single-step), dan kecepatan slow-motion hingga 0.05x.
// [Diubah oleh Gemini - 2026-12-07] Tambah state & aksi undoable untuk Kabel 2D (Bebas Kabel, Rapikan Kabel, rotasi komponen, gerak Uno/Breadboard, netlist resolver saat Start) + Kabel 3D & gasPpm.
// [Diubah oleh Codex - 2026-11-30] Sediakan timeline simulasi langsung untuk WorldView dan input sensor substep.
import { create } from "zustand";
import type { CompileResult, PartInstance, PartKind, PinId, ProjectFile, SimEvent, SimState, WireSpec, WireWaypoint } from "@rakit/shared";
import { partDef, type BoardPin } from "../circuit/catalog";
import { solveCircuitNetlist } from "../circuit/netlist";
import { rotatedPartLayout } from "../circuit/partArt";
import {
  addPartToDoc,
  addWireInDoc,
  connectPinInDoc,
  disconnectPinInDoc,
  effectiveWires,
  fileOf,
  moveCircuitNodeInDoc,
  removePartFromDoc,
  removeWireInDoc,
  rotatePartInDoc,
  tidyWiresInDoc,
  updateWireInDoc,
  type Binding,
} from "../project/ops";
export type { Binding } from "../project/ops";
import type { AssistantProviderId, AssistantProviderInfo } from "@rakit/shared";
import { assistantApi, buildContext, loadAssistantPreferences, saveAssistantPreferences, selectedAssistantModel, type ChatItem, type Include } from "../assistant/context";
import { applyProposal } from "../assistant/proposals";
import { generateSketch, STARTER_BLOCKS } from "../blocks/arduino";
import { compileSketch } from "../api/compile";
import { projectsApi, type LoadedProject } from "../api/projects";
import { SimClient } from "../sim/simClient";
import type { SimTimelineBatch, TimedSimBatch } from "../sim/timedSimulation";
import { simOwnsWorld, type TimelineSnapshot } from "../world/physicsTimeline";
import {
  commit,
  emptyHistory,
  jumpTo,
  redo as redoH,
  undo as undoH,
  type Command,
  type HistoryDomain,
  type HistoryState,
} from "../history/history";
import { STARTER_PARTS, STARTER_SKETCH } from "./starter";
import {
  applyCommand,
  applyObjectUpdate,
  createEmptySceneDoc,
  migrateSceneDoc,
  type ObjectUpdatePatch,
  type SceneCable,
  type SceneDoc,
  type WorldCommand,
} from "@rakit/world3d";

/** Accept whatever scene.json holds; fall back to an empty scene if it is missing or invalid. */
export function normalizeScene(raw: unknown): SceneDoc {
  try {
    return migrateSceneDoc(raw);
  } catch {
    return createEmptySceneDoc();
  }
}

/** Everything that belongs to the saved project and is covered by undo/redo. */
export interface ProjectDoc {
  name: string;
  sketch: string;
  parts: PartInstance[];
  /** Everything else from project.json (wires, bindings, …) is carried through unchanged. */
  file?: Omit<ProjectFile, "name" | "parts">;
  /** scene.json content, edited in the 3D World/Design views. */
  scene: SceneDoc;
}

export type BuildStatus = "idle" | "compiling" | "ok" | "error";
export type CenterView = "split" | "world" | "circuit" | "design";
export type DockTab = "code" | "serial" | "plotter" | "build";
export type Theme = "dark" | "light";

export interface PlotSample {
  t: number;
  values: Record<string, number>;
}

const SERIAL_LIMIT = 64_000;
/** Part inputs that are part of the project (saved + undoable), not just live pokes. */
const PERSISTED_INPUTS = new Set(["position", "massGrams", "forceN", "distanceCm", "gasPpm", "r", "g", "b"]);
const PLOT_LIMIT = 1500;

// [Diubah oleh Gemini - 2026-11-29] Resizable panel limits & localStorage persistence (DESIGN.md).
export const LAYOUT_LIMITS = {
  libW: { min: 176, max: 315, def: 210 },
  inspW: { min: 223, max: 405, def: 253, assistantMin: 305 },
  splitPct: { min: 37, max: 69, def: 57 },
  dockH: { min: 112, max: 390, def: 234 },
} as const;

export interface LayoutSizes {
  libW: number | null;
  inspW: number | null;
  splitPct: number | null;
  dockH: number | null;
}

const LAYOUT_STORAGE_KEY = "rakit.layout.v1";

function clampLayoutNum(v: unknown, min: number, max: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.round(Math.min(max, Math.max(min, v)) * 10) / 10;
}

function loadLayoutSizes(): LayoutSizes {
  const empty: LayoutSizes = { libW: null, inspW: null, splitPct: null, dockH: null };
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return empty;
    const p = JSON.parse(raw) as Partial<Record<keyof LayoutSizes, unknown>>;
    return {
      libW: clampLayoutNum(p.libW, LAYOUT_LIMITS.libW.min, LAYOUT_LIMITS.libW.max),
      inspW: clampLayoutNum(p.inspW, LAYOUT_LIMITS.inspW.min, LAYOUT_LIMITS.inspW.max),
      splitPct: clampLayoutNum(p.splitPct, LAYOUT_LIMITS.splitPct.min, LAYOUT_LIMITS.splitPct.max),
      dockH: clampLayoutNum(p.dockH, LAYOUT_LIMITS.dockH.min, LAYOUT_LIMITS.dockH.max),
    };
  } catch {
    return empty;
  }
}

function saveLayoutSizes(sizes: LayoutSizes): void {
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // Ignore private-mode / quota storage failures.
  }
}

const INITIAL_SIZES = loadLayoutSizes();

export interface StudioState {
  doc: ProjectDoc;
  history: HistoryState<ProjectDoc>;
  /** Toast for the latest undoable action. */
  notice: { text: string; entryId: number } | null;

  build: { status: BuildStatus; result?: CompileResult; builtSketch?: string };
  sim: { state: SimState; timeMs: number; realTimeFactor: number; speed: number; message?: string };
  serial: string;
  plot: PlotSample[];
  pins: Partial<Record<PinId, 0 | 1>>;
  pwm: Partial<Record<PinId, number>>;
  partStates: Record<string, Record<string, number | boolean | string>>;

  ui: {
    theme: Theme; view: CenterView; dockTab: DockTab; selection: string | null; historyOpen: boolean; screen: "home" | "workbench";
    /** What the Inspector shows: the last thing selected (a circuit part or 3D objects). */
    inspect: "part" | "object";
    assistantOpen: boolean;
    /** Collapsible panels (layout icons next to the Workbench title). */
    libraryOpen: boolean; inspectorOpen: boolean; dockOpen: boolean;
    /** Distraction-free Clean Simulation View (full-viewport 3D simulation without dashboards). */
    cleanSim: boolean;
    /** Hide even the floating playback bar inside Clean Simulation View for a 100% unobstructed canvas. */
    cleanSimHudHidden: boolean;
    /** Resizable panel sizes (null = CSS default). Persisted in localStorage. */
    libW: number | null; inspW: number | null; splitPct: number | null; dockH: number | null;
  };
  assistant: {
    providers: AssistantProviderInfo[];
    provider: AssistantProviderId | null;
    models: Partial<Record<AssistantProviderId, string>>;
    chat: ChatItem[];
    sessionId: string | null;
    running: boolean;
    activity: string[];
    include: Include;
  };
  /** Objects selected in the 3D world (separate from the circuit selection). */
  worldSelection: string[];
  /** Currently selected editable 3D cable in the viewport. */
  selectedCableId: string | null;
  /** Currently selected 2D circuit wire in the Circuit editor. */
  selectedWireId: string | null;
  projectId: string | null;
  saveState: { status: "idle" | "saving" | "saved" | "error"; message?: string };

  // projects
  openBundle: (b: LoadedProject) => void;
  openProject: (id: string) => Promise<void>;
  createProject: (template: string, name?: string) => Promise<void>;
  save: () => Promise<void>;

  // project editing (undoable)
  run: (label: string, domain: HistoryDomain, apply: (d: ProjectDoc) => ProjectDoc, mergeKey?: string) => void;
  setSketch: (text: string) => void;
  /** Text = hand-written sketch; Blocks = sketch generated from the Blockly workspace (one undoable step). */
  setEditorMode: (mode: "text" | "blocks") => void;
  /** Blockly workspace changed: store it and regenerate the sketch (typing-style merge into one step). */
  setBlocks: (state: Record<string, unknown>) => void;
  updatePartProps: (id: string, props: Record<string, number | string | boolean>, label?: string) => void;
  // circuit editing (undoable)
  addPart: (kind: PartKind, at?: { x: number; y: number }) => string | null;
  removePart: (id: string) => void;
  movePart: (id: string, x: number, y: number) => void;
  rotatePart: (id: string, deltaDeg?: number) => void;
  moveBoardElement: (id: "uno" | "breadboard", x: number, y: number) => void;
  connectPin: (partId: string, pin: string, target: BoardPin) => void;
  disconnectPin: (partId: string, pin: string) => void;
  addWire: (from: string, to: string, opts?: { color?: string; waypoints?: WireWaypoint[]; curved?: boolean }) => string;
  updateWire: (id: string, patch: Partial<Pick<WireSpec, "color" | "waypoints" | "curved">>, label?: string, mergeKey?: string) => void;
  removeWire: (id: string) => void;
  tidyWires: (curved?: boolean) => void;
  setSelectedWire: (id: string | null) => void;
  /** Record a change made inside the 3D world as an undoable project edit. Returns the new scene. */
  applyWorldCommand: (cmd: WorldCommand) => SceneDoc;
  setWorldSelection: (ids: string[]) => void;
  setSelectedCable: (id: string | null) => void;
  /** Edit one 3D object's properties (Inspector). Undoable; typing in one field merges into one step. */
  updateWorldObject: (id: string, patch: ObjectUpdatePatch, label: string, mergeKey?: string) => void;
  /** Edit or remove an editable 3D cable (undoable). */
  updateWorldCable: (id: string, patch: Partial<Omit<SceneCable, "id">>, label?: string, mergeKey?: string) => void;
  removeWorldCable: (id: string) => void;
  /** Add a sim ↔ 3D binding. A read binding ("sensor:…") also marks the object as that physics sensor. */
  addBinding: (b: Binding, sensor?: "mass" | "color") => void;
  updateBinding: (index: number, patch: Partial<Binding>) => void;
  removeBinding: (index: number) => void;
  undo: () => void;
  redo: () => void;
  jump: (entryId: number) => void;

  // build + simulation
  compile: () => Promise<boolean>;
  start: () => Promise<void>;
  stepSim: (ms?: number) => Promise<void>;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  reset: () => void;
  setSpeed: (m: number) => void;
  serialWrite: (text: string) => void;
  partInput: (partId: string, key: string, value: number | boolean) => void;
  /** Live sensor value from the 3D physics world: sent to the running simulator, never saved or undoable. */
  liveInput: (partId: string, key: string, value: number) => void;
  /** Parts whose sensor input the user overrides by hand: physics readings (liveInput) skip them. */
  manualOverrides: Record<string, boolean>;
  setManualOverride: (partId: string, on: boolean) => void;
  clearSerial: () => void;

  // assistant
  loadProviders: () => Promise<void>;
  setAssistant: (patch: Partial<Pick<StudioState["assistant"], "provider" | "include">> & { model?: string }) => void;
  ask: (message: string) => Promise<void>;
  cancelAsk: () => Promise<void>;
  /** Apply one proposal card: one undoable step in the "assistant" domain. */
  applyCard: (key: string) => void;
  rejectCard: (key: string) => void;

  // ui
  setUi: (patch: Partial<StudioState["ui"]>) => void;
  dismissNotice: () => void;
}

let client: SimClient | null = null;
let simSnapshot: TimelineSnapshot = { state: "idle", timeMs: 0, partStates: {} };
const timelineListeners = new Set<(batch: SimTimelineBatch) => void>();

export function getSimTimelineSnapshot(): TimelineSnapshot {
  return simSnapshot;
}

export function subscribeSimTimeline(listener: (batch: SimTimelineBatch) => void): () => void {
  timelineListeners.add(listener);
  return () => timelineListeners.delete(listener);
}

function ingestTimeline(batch: TimedSimBatch): void {
  const partStates = batch.reset ? {} : { ...simSnapshot.partStates };
  for (const event of batch.events) {
    if (event.type === "partState") partStates[event.partId] = { ...partStates[event.partId], ...event.state };
  }
  simSnapshot = { partStates, timeMs: batch.timeMs, state: batch.state };
  for (const listener of timelineListeners) listener(batch);
}

function sim(): SimClient {
  return client ??= new SimClient(ingestTimeline, (events) => useStudio.getState().__ingest(events));
}

/** Parse "key:value key2:value2" or comma/space separated numbers from a serial line. */
export function parsePlotLine(line: string): Record<string, number> | null {
  const out: Record<string, number> = {};
  const named = [...line.matchAll(/([A-Za-z_][\w]*)\s*[:=]\s*(-?\d+(?:\.\d+)?)/g)];
  if (named.length) {
    for (const m of named) out[m[1]!] = Number(m[2]);
    return out;
  }
  const nums = line.trim().split(/[\s,;\t]+/).filter(Boolean);
  if (nums.length && nums.every((n) => /^-?\d+(?:\.\d+)?$/.test(n))) {
    nums.forEach((n, i) => (out[`v${i + 1}`] = Number(n)));
    return out;
  }
  return null;
}

type Internal = StudioState & { __ingest: (events: SimEvent[]) => void; __lineBuf: string };

// [Diubah oleh Codex - 2026-11-29] Persistensi model per provider dan pembatalan saat request masih dimulai.
let activeAssistantRequest: symbol | undefined;

export const useStudio = create<Internal>((set, get) => ({
  doc: { name: "Starter", sketch: STARTER_SKETCH, parts: STARTER_PARTS, scene: createEmptySceneDoc() },
  worldSelection: [],
  selectedCableId: null,
  selectedWireId: null,
  history: emptyHistory<ProjectDoc>(),
  notice: null,
  build: { status: "idle" },
  sim: { state: "idle", timeMs: 0, realTimeFactor: 0, speed: 1 },
  serial: "",
  plot: [],
  pins: {},
  pwm: {},
  partStates: {},
  ui: { theme: "dark", view: "split", dockTab: "code", selection: null, historyOpen: false, screen: "home", inspect: "part", assistantOpen: false, libraryOpen: true, inspectorOpen: true, dockOpen: true, cleanSim: false, cleanSimHudHidden: false, ...INITIAL_SIZES },
  assistant: {
    providers: [],
    ...loadAssistantPreferences(),
    chat: [],
    sessionId: null,
    running: false,
    activity: [],
    include: { code: true, circuit: true, scene: true, serial: false },
  },
  projectId: null,
  saveState: { status: "idle" },
  __lineBuf: "",

  openBundle: (b) => {
    const { name, parts, ...file } = b.project;
    // Each opened project gets a fresh simulator worker (no state carried over from the previous project).
    client?.dispose();
    client = null;
    // [Diubah oleh Claude - 2026-11-30] The new worker starts at MCU time 0: tell the physics timeline, or its first
    // batch is a negative interval ("Invalid elapsed MCU time" after pause → open project → Run).
    ingestTimeline({ timeMs: 0, state: "idle", reset: true, changes: [], events: [] });
    const running = get().assistant.sessionId;
    activeAssistantRequest = undefined;
    set({
      projectId: b.id,
      doc: { name, parts, sketch: b.sketch, file, scene: normalizeScene(b.scene) },
      worldSelection: [],
      selectedCableId: null,
      selectedWireId: null,
      history: emptyHistory<ProjectDoc>(),
      notice: null,
      build: { status: "idle" },
      sim: { state: "idle", timeMs: 0, realTimeFactor: 0, speed: get().sim.speed },
      serial: "",
      plot: [],
      pins: {},
      pwm: {},
      partStates: {},
      saveState: { status: "idle" },
      ui: { ...get().ui, screen: "workbench", selection: null, historyOpen: false, cleanSim: false, cleanSimHudHidden: false },
      // Proposals belong to the project they were made for.
      assistant: { ...get().assistant, chat: [], sessionId: null, running: false, activity: [] },
    });
    if (running) void assistantApi.cancel(running).catch(() => undefined);
  },
  openProject: async (id) => get().openBundle(await projectsApi.load(id)),
  createProject: async (template, name) => get().openBundle(await projectsApi.create(template, name)),
  save: async () => {
    const { projectId, doc, history } = get();
    if (!projectId) return;
    set({ saveState: { status: "saving" } });
    const project = {
      format: "rakit-project",
      version: 1,
      board: "arduino:avr:uno",
      sketch: "sketch.ino",
      scene: "scene.json",
      wires: [],
      bindings: [],
      ...doc.file,
      name: doc.name,
      parts: doc.parts,
    } as ProjectFile;
    try {
      await projectsApi.save(projectId, project, doc.sketch, { format: "rakit-scene", ...doc.scene });
      const savedAt = history.past[history.past.length - 1]?.id ?? 0;
      set({ history: { ...get().history, savedAt }, saveState: { status: "saved" } });
    } catch (err) {
      set({ saveState: { status: "error", message: String(err) } });
    }
  },

  run: (label, domain, apply, mergeKey) => {
    const before = get().doc;
    const after = apply(before);
    if (after === before) return;
    const command: Command<ProjectDoc> = {
      label,
      domain,
      mergeKey,
      apply: () => after,
      revert: () => before,
    };
    const [doc, history] = commit(before, get().history, command);
    const entryId = history.past[history.past.length - 1]?.id ?? 0;
    set({ doc, history, notice: mergeKey ? get().notice : { text: label, entryId } });
  },

  setEditorMode: (mode) => {
    const f = fileOf(get().doc);
    if ((f.editor ?? "text") === mode) return;
    if (mode === "text") {
      get().run("Edit as text", "sketch", (d) => ({ ...d, file: { ...fileOf(d), editor: "text" } }));
      return;
    }
    const state = f.blocks ?? STARTER_BLOCKS;
    const sketch = generateSketch(state);
    get().run("Edit with blocks", "sketch", (d) => ({ ...d, sketch, file: { ...fileOf(d), editor: "blocks", blocks: state } }));
  },
  setBlocks: (state) => {
    const sketch = generateSketch(state);
    get().run("Edit blocks", "sketch", (d) => ({ ...d, sketch, file: { ...fileOf(d), blocks: state } }), "blocks-edit");
  },
  setSketch: (text) => get().run("Edit sketch.ino", "sketch", (d) => (d.sketch === text ? d : { ...d, sketch: text }), "sketch-typing"),

  updatePartProps: (id, props, label) =>
    get().run(
      label ?? `Change ${id}`,
      "circuit",
      (d) => ({ ...d, parts: d.parts.map((p) => (p.id === id ? { ...p, props: { ...p.props, ...props } } : p)) }),
      `part-${id}`,
    ),

  addPart: (kind, at) => {
    const def = partDef(kind);
    if (!def) return null;
    const { id } = addPartToDoc(get().doc, kind, { at });
    if (!id) return null;
    get().run(`Add ${def.label}`, "circuit", (d) => addPartToDoc(d, kind, { id, at }).doc);
    set({ ui: { ...get().ui, selection: id, inspect: "part" } });
    return id;
  },
  removePart: (id) => {
    if (id === "uno") return;
    get().run(`Remove ${id}`, "circuit", (d) => removePartFromDoc(d, id));
    if (get().ui.selection === id) set({ ui: { ...get().ui, selection: null } });
  },
  movePart: (id, x, y) =>
    get().run(`Move ${id}`, "circuit", (d) => moveCircuitNodeInDoc(d, id, x, y), `move-${id}`),
  rotatePart: (id, deltaDeg = 90) =>
    get().run(`Rotate ${id}`, "circuit", (d) => rotatePartInDoc(d, id, deltaDeg)),
  moveBoardElement: (id, x, y) =>
    get().run(`Move ${id === "uno" ? "Arduino Uno" : "Breadboard"}`, "circuit", (d) => moveCircuitNodeInDoc(d, id, x, y), `move-${id}`),
  connectPin: (partId, pin, target) =>
    get().run(`Wire ${partId}.${pin} → ${target}`, "circuit", (d) => connectPinInDoc(d, partId, pin, target)),
  disconnectPin: (partId, pin) =>
    get().run(`Unwire ${partId}.${pin}`, "circuit", (d) => disconnectPinInDoc(d, partId, pin)),
  addWire: (from, to, opts) => {
    const preview = addWireInDoc(get().doc, from, to, opts);
    get().run(`Wire ${from} → ${to}`, "circuit", (d) => addWireInDoc(d, from, to, opts).doc);
    set({ selectedWireId: preview.id });
    return preview.id;
  },
  updateWire: (id, patch, label = "Edit wire", mergeKey) =>
    get().run(label, "circuit", (d) => updateWireInDoc(d, id, patch), mergeKey),
  removeWire: (id) => {
    get().run("Remove wire", "circuit", (d) => removeWireInDoc(d, id));
    if (get().selectedWireId === id) set({ selectedWireId: null });
  },
  tidyWires: (curved) =>
    get().run("Tidy circuit wires", "circuit", (d) => tidyWiresInDoc(d, curved)),
  setSelectedWire: (id) =>
    set({
      selectedWireId: id,
      ui: id ? { ...get().ui, selection: null, inspect: "part" } : get().ui,
    }),

  applyWorldCommand: (cmd) => {
    get().run(cmd.label, cmd.domain, (d) => ({ ...d, scene: applyCommand(d.scene, cmd) }));
    return get().doc.scene;
  },
  setWorldSelection: (ids) =>
    set({
      worldSelection: ids,
      selectedCableId: ids.length ? null : get().selectedCableId,
      ui: ids.length ? { ...get().ui, inspect: "object" } : get().ui,
    }),

  setSelectedCable: (id) =>
    set({
      selectedCableId: id,
      worldSelection: id ? [] : get().worldSelection,
      ui: id ? { ...get().ui, inspect: "object" } : get().ui,
    }),

  updateWorldObject: (id, patch, label, mergeKey) =>
    get().run(
      label,
      get().ui.view === "design" ? "design" : "world",
      (d) => {
        const { nextDoc, updated } = applyObjectUpdate(d.scene, id, patch);
        return updated ? { ...d, scene: nextDoc } : d;
      },
      mergeKey,
    ),

  updateWorldCable: (id, patch, label = "Edit 3D cable", mergeKey) =>
    get().run(
      label,
      "world",
      (d) => {
        const cables = d.scene.cables ?? [];
        if (!cables.some((c) => c.id === id)) return d;
        const nextCables = cables.map((c) => (c.id === id ? { ...c, ...patch, id: c.id } : c));
        return { ...d, scene: { ...d.scene, cables: nextCables } };
      },
      mergeKey,
    ),

  removeWorldCable: (id) => {
    get().run("Remove 3D cable", "world", (d) => {
      const cables = d.scene.cables ?? [];
      if (!cables.some((c) => c.id === id)) return d;
      const remaining = cables.filter((c) => c.id !== id);
      const nextScene = { ...d.scene };
      if (remaining.length > 0) nextScene.cables = remaining;
      else delete nextScene.cables;
      return { ...d, scene: nextScene };
    });
    if (get().selectedCableId === id) set({ selectedCableId: null });
  },

  addBinding: (b, sensor) =>
    get().run(`Bind ${b.partId} → ${b.objectId}`, "world", (d) => {
      const f = fileOf(d);
      let scene = d.scene;
      const obj = scene.objects.find((o) => o.id === b.objectId);
      if (sensor && obj && obj.meta?.sensor !== sensor) {
        scene = applyObjectUpdate(scene, obj.id, { meta: { ...(obj.meta ?? {}), sensor } }).nextDoc;
      }
      return { ...d, scene, file: { ...f, bindings: [...f.bindings, b] } };
    }),

  updateBinding: (index, patch) =>
    get().run(
      "Edit binding",
      "world",
      (d) => {
        const f = fileOf(d);
        const cur = f.bindings[index];
        if (!cur) return d;
        const bindings = f.bindings.map((b, i) => (i === index ? { ...b, ...patch } : b));
        return { ...d, file: { ...f, bindings } };
      },
      `binding-${index}`,
    ),

  removeBinding: (index) =>
    get().run("Remove binding", "world", (d) => {
      const f = fileOf(d);
      if (!f.bindings[index]) return d;
      return { ...d, file: { ...f, bindings: f.bindings.filter((_, i) => i !== index) } };
    }),

  undo: () => {
    const [doc, history] = undoH(get().doc, get().history);
    set({ doc, history, notice: null });
  },
  redo: () => {
    const [doc, history] = redoH(get().doc, get().history);
    set({ doc, history, notice: null });
  },
  jump: (entryId) => {
    const [doc, history] = jumpTo(get().doc, get().history, entryId);
    set({ doc, history, notice: null });
  },

  compile: async () => {
    const sketch = get().doc.sketch;
    set({ build: { status: "compiling" } });
    const result = await compileSketch({ files: { "sketch.ino": sketch } });
    // Design screen g: errors stay in the code view (inline markers + error bar); the
    // Build output tab shows a badge. Only jump to Build output if the server is unreachable.
    const unreachable = !result.ok && result.diagnostics.length === 0;
    set({
      build: { status: result.ok ? "ok" : "error", result, builtSketch: result.ok ? sketch : undefined },
      ui: { ...get().ui, dockTab: unreachable ? "build" : get().ui.dockTab === "build" ? "build" : "code" },
    });
    return result.ok;
  },

  start: async () => {
    const { build, doc } = get();
    if (build.status !== "ok" || build.builtSketch !== doc.sketch) {
      const ok = await get().compile();
      if (!ok) return;
    }
    const hex = get().build.result?.hex;
    if (!hex) return;
    const c = sim();
    set({ serial: "", plot: [], pins: {}, pwm: {}, partStates: {}, __lineBuf: "" });
    // Resolve breadboard strips, jumper wires, and series passive parts into effective Uno pins for sim-core.
    const curDoc = get().doc;
    const layout = curDoc.file?.layout ?? {};
    const pinWorldPositions = new Map<string, { x: number; y: number }>();
    const nonBoardParts = curDoc.parts.filter((p) => p.kind !== "arduino-uno");
    nonBoardParts.forEach((p, idx) => {
      const placement = layout[p.id] ?? { x: 380 + (idx % 3) * 190, y: 40 + Math.floor(idx / 3) * 170 };
      const pLayout = rotatedPartLayout(p, placement.rot);
      for (const slot of pLayout.pins) {
        pinWorldPositions.set(`${p.id}.${slot.name}`, { x: placement.x + slot.x, y: placement.y + slot.y });
      }
    });
    const netAnalysis = solveCircuitNetlist({
      parts: curDoc.parts,
      wires: effectiveWires(curDoc),
      layout,
      pinWorldPositions,
      simActive: false,
    });
    const ready = netAnalysis.resolvedParts;
    const skipped = netAnalysis.unwiredParts;
    if (netAnalysis.shortCircuits.length) {
      set({ notice: { text: netAnalysis.shortCircuits[0]!, entryId: -1 } });
    } else if (skipped.length) {
      const text = `Not simulated (unwired): ${skipped.map((u) => `${u.part.id} ${u.missing.join("/")}`).join(", ")}`;
      set({ notice: { text, entryId: -1 } });
    }
    const readyIds = new Set(ready.map((p) => p.id));
    c.send({ type: "setParts", parts: ready });
    c.send({ type: "load", hex });
    // Re-apply saved input values (pot position, load on the scale, colour, distance…).
    // Sent after load so they apply to the fresh MCU. Note: a load already on the scale
    // at power-up is zeroed by scale.tare() in setup(), exactly like real hardware.
    for (const p of curDoc.parts) {
      if (!readyIds.has(p.id)) continue;
      for (const [k, v] of Object.entries(p.props)) {
        if (PERSISTED_INPUTS.has(k) && typeof v === "number") c.send({ type: "partInput", partId: p.id, key: k, value: v });
      }
    }
    c.send({ type: "setSpeed", multiplier: get().sim.speed });
    c.send({ type: "start" });
  },
  stepSim: async (ms = 20) => {
    const curState = get().sim.state;
    if (curState === "running" || curState === "paused") {
      sim().send({ type: "step", ms });
      return;
    }
    const { build, doc } = get();
    if (build.status !== "ok" || build.builtSketch !== doc.sketch) {
      const ok = await get().compile();
      if (!ok) return;
    }
    const hex = get().build.result?.hex;
    if (!hex) return;
    const c = sim();
    set({ serial: "", plot: [], pins: {}, pwm: {}, partStates: {}, __lineBuf: "" });
    const curDoc = get().doc;
    const layout = curDoc.file?.layout ?? {};
    const pinWorldPositions = new Map<string, { x: number; y: number }>();
    const nonBoardParts = curDoc.parts.filter((p) => p.kind !== "arduino-uno");
    nonBoardParts.forEach((p, idx) => {
      const placement = layout[p.id] ?? { x: 380 + (idx % 3) * 190, y: 40 + Math.floor(idx / 3) * 170 };
      const pLayout = rotatedPartLayout(p, placement.rot);
      for (const slot of pLayout.pins) {
        pinWorldPositions.set(`${p.id}.${slot.name}`, { x: placement.x + slot.x, y: placement.y + slot.y });
      }
    });
    const netAnalysis = solveCircuitNetlist({
      parts: curDoc.parts,
      wires: effectiveWires(curDoc),
      layout,
      pinWorldPositions,
      simActive: false,
    });
    const ready = netAnalysis.resolvedParts;
    const readyIds = new Set(ready.map((p) => p.id));
    c.send({ type: "setParts", parts: ready });
    c.send({ type: "load", hex });
    for (const p of curDoc.parts) {
      if (!readyIds.has(p.id)) continue;
      for (const [k, v] of Object.entries(p.props)) {
        if (PERSISTED_INPUTS.has(k) && typeof v === "number") c.send({ type: "partInput", partId: p.id, key: k, value: v });
      }
    }
    c.send({ type: "setSpeed", multiplier: get().sim.speed });
    c.send({ type: "step", ms });
  },
  pause: () => sim().send({ type: "pause" }),
  resume: () => sim().send({ type: "start" }),
  stop: () => sim().send({ type: "stop" }),
  reset: () => {
    set({ serial: "", plot: [], __lineBuf: "" });
    sim().send({ type: "reset" });
  },
  setSpeed: (m) => {
    const clamped = Math.round(Math.max(0.05, Math.min(4, Number.isFinite(m) ? m : 1)) * 100) / 100;
    set({ sim: { ...get().sim, speed: clamped } });
    sim().send({ type: "setSpeed", multiplier: clamped });
  },
  serialWrite: (text) => sim().send({ type: "serialWrite", text }),
  partInput: (partId, key, value) => {
    sim().send({ type: "partInput", partId, key, value });
    // Keep the project value in sync for inputs that are part of the design (pot position).
    if (PERSISTED_INPUTS.has(key) && typeof value === "number") {
      get().updatePartProps(partId, { [key]: value }, `Set ${partId} ${key}`);
    }
  },
  manualOverrides: {},
  setManualOverride: (partId, on) => set({ manualOverrides: { ...get().manualOverrides, [partId]: on } }),
  liveInput: (partId, key, value) => {
    if (!simOwnsWorld(simSnapshot.state)) return;
    if (get().manualOverrides[partId]) return; // the user's manual value wins over the 3D sensor
    sim().send({ type: "partInput", partId, key, value });
  },
  clearSerial: () => set({ serial: "", plot: [] }),

  loadProviders: async () => {
    try {
      const providers = await assistantApi.providers();
      const a = get().assistant;
      const keep = providers.find((p) => p.id === a.provider && p.available);
      set({ assistant: { ...get().assistant, providers, provider: keep?.id ?? providers.find((p) => p.available)?.id ?? null } });
    } catch {
      set({ assistant: { ...get().assistant, providers: [] } });
    }
  },
  setAssistant: ({ model, ...patch }) => {
    const a = { ...get().assistant, ...patch };
    const provider = a.providers.find((p) => p.id === a.provider);
    if (model !== undefined && provider?.models.some((m) => m.id === model)) {
      a.models = { ...a.models, [provider.id]: model };
    }
    if (patch.provider !== undefined || model !== undefined) saveAssistantPreferences(a);
    set({ assistant: a });
  },

  ask: async (message) => {
    const a = get().assistant;
    const text = message.trim();
    const provider = a.providers.find((p) => p.id === a.provider && p.available);
    if (!text || a.running || !provider) return;
    const request = Symbol();
    activeAssistantRequest = request;
    const history = a.chat.filter((c) => c.role !== "error").slice(-8).map((c) => ({ role: c.role as "user" | "assistant", text: c.text }));
    const context = buildContext(get().doc, {
      include: a.include,
      serial: get().serial,
      diagnostics: get().build.result?.diagnostics,
      history,
    });
    const chat: ChatItem[] = [...a.chat, { role: "user", text }];
    set({ assistant: { ...a, chat, running: true, activity: [], sessionId: null } });
    const done = (item: ChatItem) =>
      set({ assistant: { ...get().assistant, chat: [...get().assistant.chat, item], running: false, sessionId: null, activity: [] } });
    try {
      let st = await assistantApi.start({ provider: provider.id, model: selectedAssistantModel(provider, a.models), message: text, context });
      if (activeAssistantRequest !== request) {
        if (st.status === "running") await assistantApi.cancel(st.id).catch(() => undefined);
        return;
      }
      set({ assistant: { ...get().assistant, sessionId: st.id } });
      while (st.status === "running") {
        await new Promise((r) => setTimeout(r, 700));
        if (get().assistant.sessionId !== st.id) return; // cancelled / project switched
        st = await assistantApi.get(st.id);
        if (activeAssistantRequest !== request) return;
        set({ assistant: { ...get().assistant, activity: st.activity } });
      }
      if (st.status === "cancelled") return done({ role: "error", text: "Stopped." });
      if (st.status === "error") return done({ role: "error", text: st.error ?? "The assistant failed.", activity: st.activity });
      done({
        role: "assistant",
        text: st.reply || (st.proposals.length ? "Here are my proposed changes." : "(no answer)"),
        activity: st.activity,
        cards: st.proposals.map((proposal) => ({ key: `${st.id}:${proposal.id}`, proposal, status: "pending" as const })),
      });
    } catch (err) {
      if (activeAssistantRequest === request) done({ role: "error", text: (err as Error).message });
    } finally {
      if (activeAssistantRequest === request) activeAssistantRequest = undefined;
    }
  },
  cancelAsk: async () => {
    const a = get().assistant;
    if (!a.running) return;
    activeAssistantRequest = undefined;
    set({ assistant: { ...a, sessionId: null, running: false, activity: [], chat: [...a.chat, { role: "error", text: "Stopped." }] } });
    if (a.sessionId) await assistantApi.cancel(a.sessionId).catch(() => undefined);
  },
  applyCard: (key) => {
    const card = get().assistant.chat.flatMap((c) => c.cards ?? []).find((c) => c.key === key);
    if (!card || card.status === "rejected") return;
    // An applied card can be applied again only after its step was undone.
    if (card.status === "applied" && get().history.past.some((e) => e.id === card.entryId)) return;
    const { problems } = applyProposal(get().doc, card.proposal);
    const before = get().history.past.length;
    get().run(`AI: ${card.proposal.summary}`, "assistant", (d) => applyProposal(d, card.proposal).doc);
    const entryId = get().history.past.length > before ? get().history.past[get().history.past.length - 1]?.id : undefined;
    const update = (c: { key: string }) => (c.key === key ? { ...card, status: "applied" as const, entryId, problems } : c);
    set({ assistant: { ...get().assistant, chat: get().assistant.chat.map((m) => (m.cards ? { ...m, cards: m.cards.map(update) } : m)) as ChatItem[] } });
  },
  rejectCard: (key) =>
    set({
      assistant: {
        ...get().assistant,
        chat: get().assistant.chat.map((m) => (m.cards ? { ...m, cards: m.cards.map((c) => (c.key === key ? { ...c, status: "rejected" as const } : c)) } : m)),
      },
    }),

  setUi: (patch) => {
    const ui = { ...get().ui, ...patch };
    if (patch.selection) ui.inspect = "part";
    if (patch.theme) document.documentElement.dataset.theme = patch.theme;
    if ("libW" in patch || "inspW" in patch || "splitPct" in patch || "dockH" in patch) {
      saveLayoutSizes({ libW: ui.libW, inspW: ui.inspW, splitPct: ui.splitPct, dockH: ui.dockH });
    }
    set(patch.selection ? { ui, selectedWireId: null } : { ui });
  },
  dismissNotice: () => set({ notice: null }),

  __ingest: (events) => {
    const s = get();
    let { serial, plot, __lineBuf } = s;
    const pins = { ...s.pins };
    const pwm = { ...s.pwm };
    const partStates = { ...s.partStates };
    let simState = s.sim;
    for (const e of events) {
      switch (e.type) {
        case "state":
          simState = { ...simState, state: e.state, message: e.message };
          break;
        case "time":
          simState = { ...simState, timeMs: e.simTimeMs, realTimeFactor: e.realTimeFactor };
          break;
        case "serial": {
          serial = (serial + e.text).slice(-SERIAL_LIMIT);
          __lineBuf += e.text;
          const lines = __lineBuf.split(/\r?\n/);
          __lineBuf = lines.pop() ?? "";
          for (const line of lines) {
            const values = parsePlotLine(line);
            if (values) plot = [...plot, { t: simState.timeMs, values }].slice(-PLOT_LIMIT);
          }
          break;
        }
        case "pin":
          pins[e.pin] = e.level;
          break;
        case "pwm":
          pwm[e.pin] = e.duty;
          break;
        case "partState":
          partStates[e.partId] = { ...partStates[e.partId], ...e.state };
          break;
      }
    }
    set({ serial, plot, __lineBuf, pins, pwm, partStates, sim: simState });
  },
}));
