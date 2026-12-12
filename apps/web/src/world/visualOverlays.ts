// [Diubah oleh Gemini - 2026-12-07] Tambah dukungan overlay sensor gas MQ-2 (sensor:gasPpm).
// [Diubah oleh Gemini - 2026-12-06] Builder overlay visual 3D (sensor, connector/joint, konveyor, dan garis hubungan) dari ProjectDoc + live simulation state.
import { bindingOption, type PartInstance } from "@rakit/shared";
import {
  computeAngleSweep,
  conveyorLayout,
  inferMountLinks,
  jointAxisIndex,
  type SceneDoc,
  type SensorEvent,
  type WorldOverlayItem,
  type WorldOverlayLink,
} from "@rakit/world3d";
import { partDef, partPins } from "../circuit/catalog";
import type { Binding } from "./bindings";

type PartStates = Record<string, Record<string, number | boolean | string>>;

function primaryPin(part: PartInstance): string | undefined {
  const pins = partPins(part);
  for (const p of pins) {
    if (p.required && part.pins[p.name]) return part.pins[p.name];
  }
  for (const p of pins) {
    if (p.type !== "power" && p.type !== "ground" && part.pins[p.name]) return part.pins[p.name];
  }
  return Object.values(part.pins)[0];
}

function clamp(v: number, min?: number, max?: number): number {
  if (min !== undefined && v < min) return min;
  if (max !== undefined && v > max) return max;
  return v;
}

function axisFromEffect(effect: string, paramAxis?: number): 0 | 1 | 2 {
  if (effect.endsWith("X")) return 0;
  if (effect.endsWith("Y")) return 1;
  if (effect.endsWith("Z")) return 2;
  return jointAxisIndex(paramAxis ?? 2);
}

/**
 * Derive all 3D visual overlays (sensors, connectors/joints, belt drives, indicators)
 * and relationship links from the current project, scene, and live simulation state.
 */
export function buildWorldOverlays(params: {
  scene: SceneDoc;
  parts: readonly PartInstance[];
  bindings: readonly Binding[];
  partStates: PartStates;
  readings: ReadonlyMap<string, SensorEvent>;
  simRunning: boolean;
}): { items: WorldOverlayItem[]; links: WorldOverlayLink[] } {
  const { scene, parts, bindings, partStates, readings, simRunning } = params;
  const partMap = new Map(parts.map((p) => [p.id, p]));
  const objMap = new Map(scene.objects.map((o) => [o.id, o]));
  const items: WorldOverlayItem[] = [];
  const handledJointObjects = new Set<string>();
  const handledBeltObjects = new Set<string>();
  const handledLegacySensors = new Set<string>();

  // 1. Overlays derived from circuit <-> 3D bindings
  bindings.forEach((b, index) => {
    const obj = objMap.get(b.objectId);
    if (!obj || obj.hidden) return;
    const part = partMap.get(b.partId);
    const opt = part ? bindingOption(part.kind, b.mapping) : undefined;
    const def = part ? partDef(part.kind) : undefined;
    const pin = part ? primaryPin(part) : undefined;
    const state = partStates[b.partId];
    const badge = String(index + 1).padStart(2, "0");
    const sensorId = `${index}:${b.partId}`;
    const reading = readings.get(sensorId);
    const [key, effect] = b.mapping.split(":");
    const p = b.params ?? {};

    // Read bindings (Sensors)
    if (key === "sensor" && opt?.sensor) {
      const sk = opt.sensor;
      if (sk === "mass" || sk === "color") handledLegacySensors.add(obj.id);
      if (sk === "distance" || sk === "obstacle" || sk === "line") {
        const axis = sk === "line" ? -2 : (p.axis ?? opt.params?.axis ?? 0);
        const rangeMm = p.rangeMm ?? opt.params?.rangeMm;
        let liveText: string | undefined;
        let active = false;
        if (simRunning && reading) {
          if (sk === "distance" && typeof reading.value === "number") {
            const cm = reading.value / 10;
            liveText = cm >= 399.9 ? "CLEAR" : `${cm.toFixed(1)} cm`;
            active = cm < 399.9;
          } else if (sk === "obstacle") {
            active = Boolean(reading.value);
            liveText = active ? "DETECTED" : "CLEAR";
          } else if (sk === "line") {
            active = Boolean(reading.value);
            liveText = active ? "DARK LINE" : "LIGHT";
          }
        }
        items.push({
          id: `bind:${index}`,
          bindingIndex: index,
          objectId: obj.id,
          partId: b.partId,
          partKind: part?.kind,
          partLabel: def?.label,
          pin,
          mapping: b.mapping,
          kind: "sensor-ray",
          sensorKind: sk,
          axis,
          rangeMm,
          liveText,
          active,
          badge,
          source: "binding",
        });
        return;
      }

      if (sk === "color") {
        const liveHex =
          typeof reading?.value === "string"
            ? reading.value
            : typeof state?.hex === "string"
              ? state.hex
              : undefined;
        const active = Boolean(liveHex && liveHex !== "#000000");
        items.push({
          id: `bind:${index}`,
          bindingIndex: index,
          objectId: obj.id,
          partId: b.partId,
          partKind: part?.kind,
          partLabel: def?.label,
          pin,
          mapping: b.mapping,
          kind: "sensor-color",
          sensorKind: "color",
          rangeMm: p.rangeMm ?? 140,
          liveColor: active ? liveHex : undefined,
          liveText: active && liveHex ? liveHex.toUpperCase() : undefined,
          active,
          badge,
          source: "binding",
        });
        return;
      }

      if (sk === "mass" || sk === "force") {
        const val = typeof reading?.value === "number" ? reading.value : undefined;
        const active = val !== undefined && val > 0.5;
        items.push({
          id: `bind:${index}`,
          bindingIndex: index,
          objectId: obj.id,
          partId: b.partId,
          partKind: part?.kind,
          partLabel: def?.label,
          pin,
          mapping: b.mapping,
          kind: "sensor-contact",
          sensorKind: sk,
          liveText: val !== undefined ? (sk === "mass" ? `${val.toFixed(1)} g` : `${val.toFixed(2)} N`) : undefined,
          active,
          badge,
          source: "binding",
        });
        return;
      }

      if (sk === "motion" || sk === "magnet" || sk === "gas") {
        if (sk === "gas") {
          const ppm = typeof reading?.value === "number"
            ? reading.value
            : typeof state?.gasPpm === "number"
              ? state.gasPpm
              : undefined;
          const threshold = typeof part?.props.threshold === "number" ? part.props.threshold : 1500;
          const active = ppm !== undefined && ppm >= threshold;
          items.push({
            id: `bind:${index}`,
            bindingIndex: index,
            objectId: obj.id,
            partId: b.partId,
            partKind: part?.kind,
            partLabel: def?.label,
            pin,
            mapping: b.mapping,
            kind: "sensor-zone",
            sensorKind: "gas",
            rangeMm: p.rangeMm ?? opt.params?.rangeMm ?? 75,
            liveText: ppm !== undefined ? `${Math.round(ppm)} ppm` : simRunning ? "250 ppm" : undefined,
            active,
            badge,
            source: "binding",
          });
          return;
        }
        const active = Boolean(reading?.value);
        items.push({
          id: `bind:${index}`,
          bindingIndex: index,
          objectId: obj.id,
          partId: b.partId,
          partKind: part?.kind,
          partLabel: def?.label,
          pin,
          mapping: b.mapping,
          kind: "sensor-zone",
          sensorKind: sk,
          rangeMm: p.rangeMm ?? opt.params?.rangeMm ?? (sk === "magnet" ? 40 : 50),
          liveText: simRunning ? (active ? (sk === "magnet" ? "MAGNET" : "MOTION") : "IDLE") : undefined,
          active,
          badge,
          source: "binding",
        });
        return;
      }

      // Orientation / tilt / barometer / encoder
      const thresholdDeg = p.thresholdDeg ?? opt.params?.thresholdDeg;
      const axis = p.axis ?? opt.params?.axis;
      let liveText: string | undefined;
      let active = false;
      if (simRunning && reading) {
        if (sk === "tilt") {
          active = Boolean(reading.value);
          liveText = active ? "TILTED" : "LEVEL";
        } else if (sk === "barometer" && typeof reading.value === "number") {
          liveText = `${reading.value.toFixed(1)} hPa`;
        } else if (sk === "encoder" && typeof reading.value === "number") {
          liveText = `${reading.value} det`;
          active = reading.value !== 0;
        } else if (sk === "imu" && typeof reading.value === "object") {
          liveText = `Z ${(reading.value.accelZ ?? 0).toFixed(2)}g`;
        }
      }
      items.push({
        id: `bind:${index}`,
        bindingIndex: index,
        objectId: obj.id,
        partId: b.partId,
        partKind: part?.kind,
        partLabel: def?.label,
        pin,
        mapping: b.mapping,
        kind: "sensor-orient",
        sensorKind: sk,
        axis,
        thresholdDeg,
        liveText,
        active,
        badge,
        source: "binding",
      });
      return;
    }

    // Write bindings: Rotational Axle / Hinge connectors
    if (effect && (/^rotate[XYZ]?$/.test(effect))) {
      handledJointObjects.add(obj.id);
      const axis = axisFromEffect(effect, p.axis ?? opt?.params?.axis);
      const continuous = part?.kind === "dc-motor" || part?.kind === "stepper-28byj48";
      const inputSpan = part?.kind === "potentiometer" ? 1 : continuous ? 360 : 180;
      const scale = p.scale ?? opt?.params?.scale ?? 1;
      const offset = p.offset ?? opt?.params?.offset ?? 0;
      const sweep = computeAngleSweep(scale, offset, inputSpan, p.min, p.max);
      const rawInput = key ? state?.[key] : undefined;
      const hasLive = simRunning && typeof rawInput === "number" && Number.isFinite(rawInput);
      const currentDeg = hasLive ? clamp(rawInput * scale + offset, p.min, p.max) : sweep.restDeg;

      items.push({
        id: `bind:${index}`,
        bindingIndex: index,
        objectId: obj.id,
        partId: b.partId,
        partKind: part?.kind,
        partLabel: def?.label,
        pin,
        mapping: b.mapping,
        kind: "connector-axle",
        axis,
        inputSpan,
        angleStartDeg: sweep.startDeg,
        angleEndDeg: sweep.endDeg,
        angleRestDeg: sweep.restDeg,
        angleCurrentDeg: currentDeg,
        continuous,
        pivot: obj.joint?.pivot,
        liveText: hasLive ? `${Math.round(currentDeg) > 0 ? "+" : ""}${Math.round(currentDeg)}°` : undefined,
        active: hasLive,
        badge,
        source: "binding",
      });
      return;
    }

    // Write bindings: Linear Slider / Solenoid connectors
    if (effect && /^offset[XYZ]$/.test(effect)) {
      handledJointObjects.add(obj.id);
      const axis = axisFromEffect(effect);
      const strokeMm = p.scale ?? opt?.params?.scale ?? -20;
      const rawVal = key ? state?.[key] : undefined;
      const numVal = typeof rawVal === "number" ? rawVal : rawVal === true ? 1 : 0;
      const active = simRunning && numVal > 0;
      items.push({
        id: `bind:${index}`,
        bindingIndex: index,
        objectId: obj.id,
        partId: b.partId,
        partKind: part?.kind,
        partLabel: def?.label,
        pin,
        mapping: b.mapping,
        kind: "connector-slider",
        axis,
        strokeMm,
        strokeCurrentMm: active ? strokeMm * numVal : 0,
        liveText: active ? "OPEN" : undefined,
        active,
        badge,
        source: "binding",
      });
      return;
    }

    // Write bindings: Conveyor belt drive
    if (effect === "conveyorSpeed" && obj.kind === "shape" && obj.shape === "conveyor") {
      handledBeltObjects.add(obj.id);
      const layout = conveyorLayout(obj.dimensions, obj.params);
      const rawVal = key ? state?.[key] : undefined;
      const numVal = typeof rawVal === "number" ? rawVal : rawVal === true ? 1 : 0;
      const factor = simRunning ? numVal * (p.scale ?? 1) + (p.offset ?? 0) : 1;
      const speedMmS = factor * layout.direction * layout.speedMmS;
      items.push({
        id: `bind:${index}`,
        bindingIndex: index,
        objectId: obj.id,
        partId: b.partId,
        partKind: part?.kind,
        partLabel: def?.label,
        pin,
        mapping: b.mapping,
        kind: "connector-belt",
        speedMmS,
        active: simRunning && Math.abs(speedMmS) > 0.1,
        badge,
        source: "binding",
      });
      return;
    }

    // Other write bindings (LED glow, RGB, screens, WS2812)
    const rawVal = key ? state?.[key] : undefined;
    const active = simRunning && Boolean(rawVal && rawVal !== "#000000");
    const liveColor =
      typeof rawVal === "string" && /^#[0-9a-f]{6}$/i.test(rawVal)
        ? rawVal
        : undefined;
    items.push({
      id: `bind:${index}`,
      bindingIndex: index,
      objectId: obj.id,
      partId: b.partId,
      partKind: part?.kind,
      partLabel: def?.label,
      pin,
      mapping: b.mapping,
      kind: "indicator",
      liveColor,
      liveText: active ? (effect === "screen" ? "DISPLAY ON" : "ON") : undefined,
      active,
      badge,
      source: "binding",
    });
  });

  // 2. Unbound joints, belt conveyors, and legacy metadata sensors
  for (const obj of scene.objects) {
    if (obj.hidden || obj.role === "hole") continue;

    if (obj.joint && !handledJointObjects.has(obj.id)) {
      const axis = jointAxisIndex(obj.joint.axis);
      if (obj.joint.type === "revolute") {
        const [lo, hi] = obj.joint.limits ?? [-90, 90];
        items.push({
          id: `joint:${obj.id}`,
          objectId: obj.id,
          kind: "connector-axle",
          axis,
          angleStartDeg: lo,
          angleEndDeg: hi,
          angleRestDeg: 0,
          angleCurrentDeg: 0,
          pivot: obj.joint.pivot,
          source: "joint",
        });
      } else {
        const [lo, hi] = obj.joint.limits ?? [0, 30];
        items.push({
          id: `joint:${obj.id}`,
          objectId: obj.id,
          kind: "connector-slider",
          axis,
          strokeMm: Math.abs(hi) >= Math.abs(lo) ? hi : lo,
          source: "joint",
        });
      }
    }

    if (obj.kind === "shape" && obj.shape === "conveyor" && !handledBeltObjects.has(obj.id)) {
      const layout = conveyorLayout(obj.dimensions, obj.params);
      items.push({
        id: `conveyor:${obj.id}`,
        objectId: obj.id,
        kind: "connector-belt",
        speedMmS: layout.direction * layout.speedMmS,
        active: simRunning,
        source: "conveyor",
      });
    }

    const legacySensor = typeof obj.meta?.sensor === "string" ? obj.meta.sensor : null;
    if ((legacySensor === "mass" || legacySensor === "color") && !handledLegacySensors.has(obj.id)) {
      items.push({
        id: `legacy:${obj.id}`,
        objectId: obj.id,
        kind: legacySensor === "color" ? "sensor-color" : "sensor-contact",
        sensorKind: legacySensor,
        rangeMm: legacySensor === "color" ? 140 : undefined,
        source: "joint",
      });
    }
  }

  // 3. Relationship links
  const links: WorldOverlayLink[] = [...inferMountLinks(scene)];
  const seenLink = new Set(links.map((l) => `${l.fromObjectId}->${l.toObjectId}`));

  // 3a. Shared-part links (e.g. stopper1 drives both stopper_gate and led_status)
  const objectsByPart = new Map<string, string[]>();
  for (const b of bindings) {
    if (!objMap.has(b.objectId)) continue;
    const arr = objectsByPart.get(b.partId) ?? [];
    if (!arr.includes(b.objectId)) arr.push(b.objectId);
    objectsByPart.set(b.partId, arr);
  }
  for (const [partId, ids] of objectsByPart) {
    for (let i = 1; i < ids.length; i++) {
      const a = ids[0]!;
      const b = ids[i]!;
      const key = `${a}->${b}`;
      if (seenLink.has(key)) continue;
      seenLink.add(key);
      links.push({
        id: `shared:${partId}:${a}:${b}`,
        fromObjectId: a,
        toObjectId: b,
        kind: "shared-part",
        label: partId,
        active: simRunning,
      });
    }
  }

  // 3b. Sensor -> Connector signal flow links (keeps users oriented on how sensors feed actuators in the scene)
  const sensorItems = items.filter((i) => i.kind.startsWith("sensor-"));
  const actuatorItems = items.filter((i) => i.kind === "connector-axle" || i.kind === "connector-slider");
  if (sensorItems.length > 0 && actuatorItems.length > 0) {
    for (const s of sensorItems) {
      for (const a of actuatorItems) {
        if (s.objectId === a.objectId) continue;
        const key = `${s.objectId}->${a.objectId}`;
        if (seenLink.has(key)) continue;
        seenLink.add(key);
        links.push({
          id: `flow:${s.objectId}:${a.objectId}`,
          fromObjectId: s.objectId,
          toObjectId: a.objectId,
          kind: "signal-flow",
          active: Boolean(s.active || a.active),
        });
      }
    }
  }

  return { items, links };
}
