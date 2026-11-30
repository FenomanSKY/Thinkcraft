// [Diubah oleh Codex - 2026-11-30] Pindahkan sinkronisasi waktu ke timeline MCU.
// [Diubah oleh Codex - 2026-11-30] Petakan semua input dunia dan efek visual ke state asli komponen.
// [Diubah oleh Codex - 2026-11-29] Kecepatan sabuk bertanda dari keadaan runtime motor atau relay
import { bindingOption, bindingSensorMatches, type PartInstance, type ProjectFile } from "@rakit/shared";
import { conveyorLayout, IMU_INPUTS, type ObjectRuntimeState, type SceneDoc, type ScreenState,
  type SensorEvent, type SensorSpec, type Vec3 } from "@rakit/world3d/scene-types";

export type Binding = ProjectFile["bindings"][number];
type PartState = Record<string, number | boolean | string>;

/**
 * Turns a simulated part's live state into a runtime visual override for a 3D object.
 * `mapping` is "<stateKey>:<effect>", e.g. "angle:rotateZ", "energized:glow", "hex:color", "massGrams:offsetZ".
 * Runtime overrides never touch the saved scene or the undo history.
 */
export function bindingState(b: Binding, part: PartState | undefined, scene: SceneDoc): ObjectRuntimeState | null {
  const [key, effect] = b.mapping.split(":");
  if (!key || !effect) return null;
  const raw = part?.[key];
  if (!part && effect !== "conveyorSpeed") return null;
  if (raw === undefined && effect !== "conveyorSpeed" && effect !== "colorGlow") return null;
  const obj = scene.objects.find((o) => o.id === b.objectId);
  if (!obj) return null;
  const p = b.params ?? {};
  const num = typeof raw === "number" ? raw : raw === true ? 1 : raw === false ? 0 : Number(raw);
  const lin = (v: number) => clamp(v * (p.scale ?? 1) + (p.offset ?? 0), p.min, p.max);
  const [rx, ry, rz] = obj.transform.rotationDeg;
  const [px, py, pz] = obj.transform.position;

  switch (effect) {
    case "conveyorSpeed": {
      if (obj.kind !== "shape" || obj.shape !== "conveyor") return null;
      const { speedMmS, direction } = conveyorLayout(obj.dimensions, obj.params);
      const factor = Number.isFinite(num) && num !== 0 ? lin(num) : 0;
      return { conveyorSpeedMmS: factor ? factor * direction * speedMmS : 0 };
    }
    case "rotate": {
      const axis = Math.max(0, Math.min(2, Math.round(p.axis ?? 2)));
      const rotationDeg: Vec3 = [rx, ry, rz];
      rotationDeg[axis] = rotationDeg[axis]! + lin(num);
      return { rotationDeg };
    }
    case "rotateX":
      return { rotationDeg: [rx + lin(num), ry, rz] };
    case "rotateY":
      return { rotationDeg: [rx, ry + lin(num), rz] };
    case "rotateZ":
      return { rotationDeg: [rx, ry, rz + lin(num)] };
    case "offsetX":
      return { position: [px + lin(num), py, pz] };
    case "offsetY":
      return { position: [px, py + lin(num), pz] };
    case "offsetZ":
      return { position: [px, py, pz + lin(num)] };
    case "glow":
      return { glow: num > 0 ? (p.on ?? 1.5) * Math.min(1, num) : 0 };
    case "colorGlow": {
      const channels = [part?.r, part?.g, part?.b];
      if (!channels.every((v): v is number => typeof v === "number" && Number.isFinite(v))) return null;
      const rgb = channels.map((v) => Math.round(clamp(v, 0, 255)));
      return { color: "#" + rgb.map(byteHex).join(""), glow: (p.on ?? 1.5) * Math.max(...rgb) / 255 };
    }
    case "screen": {
      const screen = part && displayState(key, part);
      return screen ? { screen } : null;
    }
    case "color":
      return typeof raw === "string" && /^#[0-9a-f]{6}$/i.test(raw) ? { color: raw } : null;
    default:
      return null;
  }
}

function clamp(v: number, min?: number, max?: number): number {
  if (min !== undefined && v < min) return min;
  if (max !== undefined && v > max) return max;
  return v;
}


const byteHex = (n: number) => n.toString(16).padStart(2, "0");

function displayState(key: string, part: PartState): ScreenState | undefined {
  switch (key) {
    case "text":
      if (typeof part.text !== "string") return;
      return { kind: "lcd", text: part.text, displayOn: Boolean(part.displayOn), backlight: Boolean(part.backlight),
        ...(part.cursorOn || part.blinkOn ? { cursor: [Number(part.cursorRow), Number(part.cursorCol)] } : {}),
        blink: Boolean(part.blinkOn) };
    case "framebuffer":
      if (typeof part.framebuffer !== "string" || !/^[0-9a-f]{2048}$/i.test(part.framebuffer)) return;
      return { kind: "oled", framebuffer: part.framebuffer, displayOn: Boolean(part.displayOn),
        inverse: Boolean(part.inverse), allOn: Boolean(part.allOn), flipX: Boolean(part.flipX), flipY: Boolean(part.flipY),
        startLine: Number(part.startLine ?? 0) };
    case "segments":
      if (typeof part.segments !== "number") return;
      return { kind: "segments", masks: byteHex(part.segments & 255), displayOn: true, brightness: 1 };
    case "digits":
      if (typeof part.digits !== "string" || !/^[0-9a-f]{8}$/i.test(part.digits)) return;
      return { kind: "segments", masks: part.digits, displayOn: Boolean(part.displayOn),
        brightness: (clamp(Number(part.brightness ?? 0), 0, 7) + 1) / 8 };
  }
}

/** Assemble a complete set of overrides, including optional WS2812 child pixels. */
export function bindingStates(bindings: readonly Binding[], partStates: Record<string, PartState>, scene: SceneDoc): Map<string, ObjectRuntimeState> {
  const states = new Map<string, ObjectRuntimeState>();
  const apply = (id: string, state: ObjectRuntimeState) => states.set(id, { ...states.get(id), ...state });
  for (const binding of bindings) {
    const part = partStates[binding.partId];
    if (binding.mapping === "colors:pixels") {
      const colors = typeof part?.colors === "string" && /^(?:[0-9a-f]{6})+$/i.test(part.colors) ? part.colors.match(/.{6}/g) : null;
      if (!colors || !scene.objects.some((obj) => obj.id === binding.objectId)) continue;
      const children = scene.objects.filter((obj) => obj.parentId === binding.objectId && obj.role === "solid");
      const ids = children.length ? children.map((obj) => obj.id) : [binding.objectId];
      ids.slice(0, colors.length).forEach((id, i) => apply(id, { color: "#" + colors[i] }));
    } else {
      const state = bindingState(binding, part, scene);
      if (state) apply(binding.objectId, state);
    }
  }
  return states;
}

function bindingSensorId(binding: Binding, index: number): string {
  return index + ":" + binding.partId;
}

export function bindingForSensor(bindings: readonly Binding[], reading: SensorEvent): Binding | undefined {
  if (reading.sensorId === undefined) return;
  const index = Number(reading.sensorId.split(":", 1)[0]);
  const binding = bindings[index];
  return binding && bindingSensorId(binding, index) === reading.sensorId ? binding : undefined;
}

export function sensorSubscriptions(bindings: readonly Binding[], parts: readonly PartInstance[]): SensorSpec[] {
  const kinds = new Map(parts.map(({ id, kind }) => [id, kind]));
  return bindings.flatMap((binding, index) => {
    const partKind = kinds.get(binding.partId);
    const kind = partKind && bindingOption(partKind, binding.mapping)?.sensor;
    return kind ? [{ id: bindingSensorId(binding, index), kind, objectId: binding.objectId, params: binding.params }] : [];
  });
}

/** Convert world units and structured sensor events to the simulator's input keys. */
export function sensorInputs(b: Binding, reading: SensorEvent, partKind?: PartInstance["kind"]): [string, number][] {
  const [dir, key] = b.mapping.split(":");
  if (dir !== "sensor" || !key || b.objectId !== reading.objectId) return [];
  if (partKind ? reading.kind !== bindingOption(partKind, b.mapping)?.sensor : !bindingSensorMatches(b.mapping, reading.kind)) return [];
  const { value } = reading;
  if (key === "motionAxes") {
    if (typeof value !== "object") return [];
    return IMU_INPUTS.flatMap((axis) => Number.isFinite(value[axis]) ? [[axis, value[axis]]] : []);
  }
  if (key === "rgb") {
    if (typeof value !== "string") return [];
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
    if (!m) return [];
    return [["r", parseInt(m[1]!, 16)], ["g", parseInt(m[2]!, 16)], ["b", parseInt(m[3]!, 16)]];
  }
  const v = Number(value);
  return Number.isFinite(v) ? [[key, key === "distanceCm" ? v / 10 : v]] : [];
}
