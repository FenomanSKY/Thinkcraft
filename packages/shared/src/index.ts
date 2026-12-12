// [Diubah oleh Codex - 2026-11-30] Ekspor katalog binding yang dipakai oleh web dan server.
// Thinkcraft shared contract. Changing a type here affects every package:
// agree on it with the coordinator first.

export * from "./brand.js";

// ---------- Compile API (apps/server) ----------

export interface CompileRequest {
  /** File name -> contents. Must contain exactly one .ino file. */
  files: Record<string, string>;
  /** Fully qualified board name. Phase 1: only "arduino:avr:uno". */
  fqbn?: string;
}

export type DiagnosticSeverity = "error" | "warning" | "note";

export interface CompileDiagnostic {
  file: string;
  line: number; // 1-based, relative to the user's file (not the generated .cpp)
  column: number; // 1-based, 0 when unknown
  severity: DiagnosticSeverity;
  message: string;
}

export interface CompileResult {
  ok: boolean;
  /** Intel HEX text, present when ok. */
  hex?: string;
  diagnostics: CompileDiagnostic[];
  /** Raw compiler output for the Build output panel. */
  log: string;
  /** Flash / RAM usage when available. */
  flashBytes?: number;
  ramBytes?: number;
  durationMs: number;
}

// ---------- Simulation (packages/sim-core) ----------

/** Arduino Uno pin names: digital "D0".."D13", analog "A0".."A5". */
export type PinId =
  | `D${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13}`
  | `A${0 | 1 | 2 | 3 | 4 | 5}`;

export type SimState = "idle" | "running" | "paused" | "stopped" | "error";

// [Diubah oleh Gemini - 2026-12-12] Tambah perintah SimCommand "step" (single-step saat jeda) dan rentang kecepatan 0.05x..4x untuk mode simulasi slow-motion.
/** Commands the UI sends to the simulator (worker or direct). */
export type SimCommand =
  | { type: "load"; hex: string }
  | { type: "start" }
  | { type: "pause" }
  | { type: "step"; ms?: number }
  | { type: "reset" }
  | { type: "stop" }
  | { type: "setSpeed"; multiplier: number } // 0.05 .. 4, 1 = real time
  | { type: "serialWrite"; text: string }
  | { type: "partInput"; partId: string; key: string; value: number | boolean };

/** Events the simulator emits. Batched by the worker at most every ~16 ms. */
export type SimEvent =
  | { type: "state"; state: SimState; message?: string }
  | { type: "time"; simTimeMs: number; realTimeFactor: number }
  | { type: "serial"; text: string }
  | { type: "pin"; pin: PinId; level: 0 | 1; simTimeMs: number }
  | { type: "pwm"; pin: PinId; duty: number } // 0..1
  | { type: "partState"; partId: string; state: Record<string, number | boolean | string> };

// ---------- Parts placed in a circuit ----------

// [Diubah oleh Gemini - 2026-12-07] Tambah komponen pasif (resistor, capacitor, diode), WireSpec (waypoints/curved), dan rotasi layout untuk Circuit Editor bergaya Tinkercad.
export type PartKind =
  | "arduino-uno"
  | "led"
  | "push-button"
  | "potentiometer"
  | "servo"
  // Phase 2+
  | "hx711-load-cell"
  | "tcs3200"
  | "fsr"
  | "hc-sr04"
  | "solenoid-mosfet"
  | "dc-motor"
  | "lcd-i2c"
  // [Diubah oleh Codex - 2026-11-29] Jenis part GPIO Fase 2.
  | "slide-switch"
  | "tilt-switch"
  | "ldr"
  | "tmp36"
  | "lm35"
  | "pir"
  | "ir-obstacle"
  | "ir-line"
  | "sound-sensor"
  | "mq-2"
  | "soil-moisture"
  | "rain-sensor"
  | "flame-sensor"
  | "hall-switch"
  | "reed-switch"
  | "joystick"
  | "buzzer"
  | "rgb-led"
  | "relay"
  | "seven-segment"
  | "dht11"
  | "dht22"
  | "rotary-encoder"
  | "keypad-4x4"
  | "stepper-28byj48"
  | "ds18b20"
  | "ssd1306"
  | "ds3231"
  | "bmp280"
  | "mpu6050"
  | "tm1637"
  | "ws2812"
  | "resistor"
  | "capacitor"
  | "diode";

export interface PartInstance {
  id: string; // unique in the project, e.g. "servo1"
  kind: PartKind;
  /** Logical pin wiring for simulation, e.g. { signal: "D9" } or { anode: "D13" }. */
  pins: Record<string, PinId | "5V" | "3V3" | "GND">;
  props: Record<string, number | string | boolean>;
}

// ---------- Project file (Phase 2 writes it to disk) ----------

export interface WireWaypoint {
  x: number;
  y: number;
}

export interface WireSpec {
  id?: string;
  from: string; // "partId.pin", "uno.D13", or "bb.e10"
  to: string;
  color?: string;
  /** Custom bend waypoints in circuit canvas coordinates (Bebas Kabel mode). */
  waypoints?: WireWaypoint[];
  /** Smooth organic jumper curve when true; rounded orthogonal segments otherwise. */
  curved?: boolean;
}

export interface LayoutPlacement {
  x: number;
  y: number;
  /** Clockwise rotation in degrees (0, 90, 180, or 270). */
  rot?: number;
}

export interface ProjectFile {
  format: "rakit-project";
  version: 1;
  name: string;
  board: "arduino:avr:uno";
  sketch: string; // path relative to project folder, usually "sketch.ino"
  parts: PartInstance[];
  wires: WireSpec[];
  scene: string; // "scene.json"
  bindings: { partId: string; objectId: string; mapping: string; params?: Record<string, number> }[];
  /** Circuit editor positions (px in the circuit canvas), keyed by part id ("uno", "breadboard", or partId). */
  layout?: Record<string, LayoutPlacement>;
  /** Which code editor the sketch comes from: hand-written text (default) or Blockly blocks. */
  editor?: "text" | "blocks";
  /** Blockly workspace (Blockly.serialization.workspaces.save). In blocks mode the sketch is generated from it. */
  blocks?: Record<string, unknown>;
}

// ---------- AI assistant (Phase 4) ----------
// The assistant never edits the project directly: a local agent CLI (Claude Code, Codex) reads the
// project through the Rakit MCP server and records proposals; the user applies or rejects each one,
// and every applied proposal is one undoable step in the project history (domain "assistant").

// [Diubah oleh Codex - 2026-11-29] Tipe pilihan model dan provider Antigravity.
export type AssistantProviderId = "claude" | "codex" | "antigravity" | "mock";

export interface AssistantProviderInfo {
  id: AssistantProviderId;
  label: string;
  command: string;
  available: boolean;
  models: { id: string; label: string }[];
  defaultModel: string;
  /** Why it cannot be used, or extra info ("experimental"). */
  note?: string;
}

/** What the browser shares with the agent for one request (only the parts the user included). */
export interface AssistantContext {
  projectName: string;
  include: { code: boolean; circuit: boolean; scene: boolean; serial: boolean };
  sketch?: string;
  diagnostics?: CompileDiagnostic[];
  parts?: PartInstance[];
  bindings?: ProjectFile["bindings"];
  /** Compact scene: one entry per object (no meshes). */
  scene?: Record<string, unknown>[];
  serialTail?: string;
  /** Part kinds the circuit supports: pins + binding options, so the agent proposes valid changes. */
  catalog?: Record<string, unknown>[];
  /** The user's conversation so far (short), oldest first. */
  history?: { role: "user" | "assistant"; text: string }[];
}

export type AssistantCircuitOp =
  | { op: "addPart"; kind: PartKind; id?: string }
  | { op: "removePart"; id: string }
  | { op: "connect"; part: string; pin: string; board: string }
  | { op: "disconnect"; part: string; pin: string }
  | { op: "setProp"; part: string; key: string; value: number | string | boolean };

// [Diubah oleh Codex - 2026-11-29] Tipe perubahan material/fisika untuk proposal objek SceneDoc.
export interface AssistantObjectPatch {
  name?: string;
  position?: [number, number, number];
  rotationDeg?: [number, number, number];
  dimensions?: [number, number, number];
  color?: string;
  material?: import("../../world3d/src/scene-types.js").MaterialKind;
  physics?: Partial<import("../../world3d/src/scene-types.js").PhysicsSpec>;
}

export type AssistantWorldOp =
  | { op: "updateObject"; id: string; patch: AssistantObjectPatch }
  | { op: "addBinding"; partId: string; objectId: string; mapping: string; params?: Record<string, number> }
  | { op: "removeBinding"; partId: string; objectId: string; mapping: string };

export type AssistantProposal =
  | { id: string; domain: "sketch"; summary: string; sketch: string }
  | { id: string; domain: "circuit"; summary: string; ops: AssistantCircuitOp[] }
  | { id: string; domain: "world"; summary: string; ops: AssistantWorldOp[] };

export type AssistantStatus = "running" | "done" | "error" | "cancelled";

export interface AssistantSessionState {
  id: string;
  provider: AssistantProviderId;
  model: string;
  status: AssistantStatus;
  /** Final answer text from the agent. */
  reply?: string;
  error?: string;
  proposals: AssistantProposal[];
  /** Tool calls the agent made, for the activity line ("Read the project", "Checked the sketch: ok"). */
  activity: string[];
  startedAt: number;
  finishedAt?: number;
}

export interface AssistantAskRequest {
  provider: AssistantProviderId;
  model?: string;
  message: string;
  context: AssistantContext;
}

export { BINDABLE_PART_KINDS, BINDING_MAPPINGS, bindingFitsObject, bindingOption, bindingOptions, bindingSensorMatches, type BindingOption } from "./binding-catalog.js";
