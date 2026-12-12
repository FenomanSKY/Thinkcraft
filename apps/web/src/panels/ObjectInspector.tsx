// [Diubah oleh Gemini - 2026-12-07] Tambah kontrol Gas emission (ppm) per objek untuk sensor gas 3D (MQ-2).
// [Diubah oleh Gemini - 2026-12-06] Tambahkan editor Connector/Joint (Axle/Hinge/Slider, pivot, batas sudut) serta slider visual sudut/stroke/jarak/arah sinar pada Binding.
// [Diubah oleh Codex - 2026-11-30] Sediakan checkbox Magnet, pilihan sumbu, parameter, dan petunjuk sensor.
// [Diubah oleh Codex - 2026-11-29] Kartu Material dan Conveyor dengan unit, petunjuk, dan satu undo per edit
// [Diubah oleh Codex - 2026-11-29] Inspector menampilkan ukuran efektif dan menonaktifkan edit selama simulasi.
import { useEffect, useState, type CSSProperties } from "react";
import { bindingFitsObject, type PartInstance } from "@rakit/shared";
import { angleParamsFromLimits, autoRouteCableWaypoints, beltAxialStiffness, computeAngleSweep, conveyorLayout, isMagnet, jointAxisIndex,
  MATERIAL_CATALOG, MATERIAL_KINDS, objectGasPpm, objectMassKg, resolveMaterial,
  type AxisName, type CableRouteMode, type JointSpec, type JointType, type MaterialKind, type ObjectRole, type PhysicsBodyType,
  type PhysicsSpec, type SceneCable, type SceneObject, type Vec3,
} from "@rakit/world3d";
import { partDef, partPins } from "../circuit/catalog";
import { Icon, PartThumb, type IconName } from "../components/Icon";
import { useStudio, type Binding } from "../store/store";
import { bindingOption, bindingOptions, editableParams } from "../world/bindingCatalog";
import { worldBus } from "../world/bus";
import { selectWorldObjects } from "./Library";

/** Stable empty list: a fresh [] in a store selector would re-render forever. */
const NO_BINDINGS: never[] = [];

const BODIES: { id: PhysicsBodyType; label: string; title: string }[] = [
  { id: "static", label: "Static", title: "Static (fixed in space)" },
  { id: "kinematic", label: "Kinematic", title: "Kinematic (moved by a binding)" },
  { id: "dynamic", label: "Dynamic", title: "Dynamic (falls, rolls with physics)" },
];

function cap(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

function formatKind(obj: SceneObject): string {
  const raw = obj.kind === "shape" ? obj.shape : obj.kind;
  return raw
    .split(/[-_]+/)
    .map((w) => (w.toLowerCase() === "l" ? "L" : cap(w)))
    .join(" ");
}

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

function bindingRange(b: Binding): string {
  if (/^angle:rotate[XYZ]$/.test(b.mapping)) return "0–180°";
  if (b.mapping === "sensor:massGrams") return "0–500 g";
  if (b.mapping === "sensor:gasPpm") return "0–10000 ppm";
  if (b.mapping === "sensor:rgb") return "RGB 0–255";
  if (b.mapping.startsWith("energized:")) return "On / Off";
  if (b.mapping === "brightness:glow") return "0–100%";
  if (b.mapping === "position:rotateZ") return "0–270°";
  return "";
}

function InspectorHead({ title = "Inspector", icon = "sliders" }: { title?: string; icon?: IconName }) {
  const setUi = useStudio((s) => s.setUi);
  return (
    <div className="panel-head">
      <Icon name={icon} />
      <h2>{title}</h2>
      <span className="spacer" />
      <button
        type="button"
        className="icon-btn ghost"
        title="Hide inspector"
        aria-label="Hide inspector"
        onClick={() => setUi({ inspectorOpen: false })}
      >
        <Icon name="rightpanel" />
      </button>
    </div>
  );
}

/** Inspector for the objects or 3D cable selected in the 3D world / Design view. Every edit is one undoable step. */
export function ObjectInspector() {
  const ids = useStudio((s) => s.worldSelection);
  const selectedCableId = useStudio((s) => s.selectedCableId);
  const objects = useStudio((s) => s.doc.scene.objects);
  const cables = useStudio((s) => s.doc.scene.cables);
  const selected = ids.map((id) => objects.find((o) => o.id === id)).filter((o): o is SceneObject => !!o);

  if (selected.length === 0 && selectedCableId) {
    const cable = (cables ?? []).find((c) => c.id === selectedCableId);
    if (cable) return <CableInspector key={cable.id} cable={cable} objects={objects} />;
  }

  if (selected.length === 0) {
    return (
      <div className="insp-shell">
        <InspectorHead />
        <div className="insp-scroll">
          <div className="insp-sec">
            <p className="insp-help">The selected object no longer exists.</p>
          </div>
        </div>
      </div>
    );
  }

  if (selected.length > 1) {
    return (
      <div className="insp-shell">
        <InspectorHead />
        <div className="insp-scroll">
          <div className="insp-sec">
            <div className="insp-obj-head">
              <span className="insp-obj-tile">
                <Icon name="layers" size={22} />
              </span>
              <div className="insp-obj-meta">
                <div className="insp-caption">3D selection</div>
                <h3>{selected.length} objects</h3>
              </div>
            </div>
            <ul className="insp-multi-list">
              {selected.map((o) => (
                <li key={o.id}>
                  <Icon name={o.role === "hole" ? "minus" : "cube"} size={14} />
                  <span className="insp-multi-name">{o.name}</span>
                  <span className="muted mono small">{o.id}</span>
                </li>
              ))}
            </ul>
            <p className="insp-help">Last selected ({selected.at(-1)!.name}) acts as the magnet anchor. Snap the others onto it:</p>
            <div className="insp-conn-add">
              <button type="button" className="btn" onClick={() => worldBus.emit({ type: "magnetSnap", ids, mode: "center-xy" })}>
                <Icon name="magnet" size={13} /> Center XY
              </button>
              <button type="button" className="btn" onClick={() => worldBus.emit({ type: "magnetSnap", ids, mode: "stack-top" })}>
                Stack on top
              </button>
              <button type="button" className="btn" onClick={() => worldBus.emit({ type: "magnetSnap", ids, mode: "center-top" })}>
                Center + Top
              </button>
              <button type="button" className="btn" onClick={() => worldBus.emit({ type: "magnetSnap", ids, mode: "match-z" })}>
                Match Z
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return <SingleObject key={selected[0]!.id} obj={selected[0]!} />;
}

function SingleObject({ obj }: { obj: SceneObject }) {
  const update = useStudio((s) => s.updateWorldObject);
  const editingDisabled = useStudio((s) => s.sim.state === "running" || s.sim.state === "paused");
  const view = useStudio((s) => s.ui.view);
  const bindings = useStudio((s) => s.doc.file?.bindings) ?? NO_BINDINGS;
  const parts = useStudio((s) => s.doc.parts);

  const isDesign = view === "design";
  const t = obj.transform;
  const set = (label: string, patch: Parameters<typeof update>[1], key?: string) => {
    const { sim } = useStudio.getState();
    if (sim.state === "running" || sim.state === "paused") return;
    update(obj.id, patch, label, key && `obj-${obj.id}-${key}`);
  };
  const vec = (v: Vec3, i: number, x: number): Vec3 => v.map((c, k) => (k === i ? x : c)) as Vec3;
  const scale: Vec3 = t.scale ?? [1, 1, 1];
  const size = obj.dimensions.map((v, i) => v * Math.abs(scale[i]!)) as Vec3;
  const resize = (i: number, value: number) => {
    const patch = obj.kind === "shape"
      ? { dimensions: vec(obj.dimensions, i, value / (Math.abs(scale[i]!) || 1)) }
      : { transform: { scale: vec(scale, i, value / obj.dimensions[i]! * Math.sign(scale[i]! || 1)) } };
    set(`Resize ${obj.name}`, patch, "size");
  };
  const sensor = typeof obj.meta?.sensor === "string" ? obj.meta.sensor : null;
  const legacyConveyor = obj.meta?.conveyor as { speedMmS?: number; axis?: string } | undefined;
  const belt = obj.kind === "shape" && obj.shape === "conveyor" ? conveyorLayout(obj.dimensions, obj.params) : null;
  const material = resolveMaterial(obj);
  const legacyMaterial = obj.physics.massLocked === undefined;
  const massG = objectMassKg(obj) * 1000;
  const setPhysical = (physics: Partial<PhysicsSpec>) => set("Material " + obj.name, { physics });

  const firstBinding = bindings.find((b) => b.objectId === obj.id);
  const linkedPart = firstBinding ? parts.find((p) => p.id === firstBinding.partId) : undefined;
  const objTypeLabel = (sensor || bindings.some((b) => b.objectId === obj.id && b.mapping.startsWith("sensor:"))) ? "Sensor zone" : formatKind(obj);
  const captionText = isDesign
    ? formatKind(obj)
    : obj.role === "hole"
      ? "Scene object · Hole"
      : "Scene object";

  const renderTile = () => {
    if (linkedPart && linkedPart.kind !== "arduino-uno") {
      return <PartThumb kind={linkedPart.kind} size={35} />;
    }
    if (sensor === "mass") return <PartThumb kind="hx711-load-cell" size={35} />;
    if (sensor === "color") return <PartThumb kind="tcs3200" size={35} />;
    if (belt || legacyConveyor) return <Icon name="motor" size={22} />;
    if (obj.kind === "group") return <Icon name="layers" size={22} />;
    return <Icon name="cube" size={22} />;
  };

  const roleSwitch = (compact = false) => (
    <div className={compact ? "insp-solid-switch mini" : "insp-solid-switch"} role="radiogroup" aria-label="Role">
      <button
        type="button"
        role="radio"
        aria-checked={obj.role === "solid"}
        className={obj.role === "solid" ? "picked" : ""}
        onClick={() => obj.role !== "solid" && set(`Make ${obj.name} solid`, { role: "solid" as ObjectRole })}
      >
        <Icon name="cube" size={14} />
        <span>Solid</span>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={obj.role === "hole"}
        className={obj.role === "hole" ? "picked hole-opt" : "hole-opt"}
        onClick={() => obj.role !== "hole" && set(`Make ${obj.name} hole`, { role: "hole" as ObjectRole })}
      >
        <span className="hole-hatch" aria-hidden="true" />
        <span>Hole</span>
      </button>
    </div>
  );

  const transformSection = (
    <section className="insp-sec">
      <h4>
        <Icon name={isDesign ? "ruler" : "move"} size={14} />
        <span>{isDesign ? "Geometry" : "Transform"}</span>
      </h4>

      {isDesign && !belt && (
        <>
          <div className="insp-axis-head">
            <span>Dimensions</span>
            <small>mm</small>
          </div>
          <div className="insp-axes">
            {(["L", "W", "H"] as const).map((a, i) => (
              <AxisNumField
                disabled={obj.locked}
                key={a}
                axisIndex={i}
                short={a}
                label={`Size ${a}`}
                value={size[i]!}
                min={0.1}
                onCommit={(x) => resize(i, x)}
              />
            ))}
          </div>
        </>
      )}

      <div className="insp-axis-head">
        <span>Position</span>
        <small>mm</small>
      </div>
      <div className="insp-axes">
        {(["X", "Y", "Z"] as const).map((a, i) => (
          <AxisNumField
            disabled={obj.locked}
            key={a}
            axisIndex={i}
            short={a}
            label={`Position ${a}`}
            value={t.position[i]!}
            onCommit={(x) => set(`Move ${obj.name}`, { transform: { position: vec(t.position, i, x) } }, "pos")}
          />
        ))}
      </div>
      <div className="insp-conn-add" style={{ marginTop: 6 }}>
        <button
          type="button"
          className="btn"
          disabled={obj.locked}
          title="Tempelkan alas objek tepat di atas permukaan bawahnya (shortcut D)"
          onClick={() => worldBus.emit({ type: "dropToSurface", ids: [obj.id] })}
        >
          <Icon name="magnet" size={13} /> Drop surface
        </button>
        <button
          type="button"
          className="btn"
          disabled={obj.locked}
          title="Tempelkan tepat ke tengah XY & permukaan atas objek pendukung di bawahnya"
          onClick={() => worldBus.emit({ type: "magnetSnap", ids: [obj.id], mode: "center-top" })}
        >
          Center + Top
        </button>
      </div>

      <div className="insp-axis-head">
        <span>Rotation</span>
        <small>°</small>
      </div>
      <div className="insp-axes">
        {(["X", "Y", "Z"] as const).map((a, i) => (
          <AxisNumField
            disabled={obj.locked}
            key={a}
            axisIndex={i}
            short={a}
            label={`Rotation ${a}`}
            value={t.rotationDeg[i]!}
            onCommit={(x) => set(`Rotate ${obj.name}`, { transform: { rotationDeg: vec(t.rotationDeg, i, x) } }, "rot")}
          />
        ))}
      </div>

      {!isDesign && !belt && (
        <>
          <div className="insp-axis-head">
            <span>Size</span>
            <small>mm</small>
          </div>
          <div className="insp-axes">
            {(["L", "W", "H"] as const).map((a, i) => (
              <AxisNumField
                disabled={obj.locked}
                key={a}
                axisIndex={i}
                short={a}
                label={`Size ${a}`}
                value={size[i]!}
                min={0.1}
                onCommit={(x) => resize(i, x)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );

  const surfaceSection = (
    <section className="insp-sec">
      <h4>
        <Icon name="layers" size={14} />
        <span>Surface</span>
      </h4>
      <label className="insp-field">
        <span>Color</span>
        <input
          type="color"
          className="insp-color-bar"
          aria-label="Object colour"
          value={obj.color}
          onChange={(e) => set(`Colour ${obj.name}`, { color: e.target.value }, "color")}
        />
      </label>
      {!isDesign && (
        <div className="insp-field">
          <span>Role</span>
          {roleSwitch(true)}
        </div>
      )}
      <div className="insp-checks">
        <label>
          <input
            type="checkbox"
            checked={!!obj.hidden}
            onChange={(e) => set(`${e.target.checked ? "Hide" : "Show"} ${obj.name}`, { hidden: e.target.checked })}
          />
          <span>Hidden</span>
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!obj.locked}
            onChange={(e) => set(`${e.target.checked ? "Lock" : "Unlock"} ${obj.name}`, { locked: e.target.checked })}
          />
          <span>Locked</span>
        </label>
      </div>
    </section>
  );


  const materialSection = (
    <section className="insp-sec" aria-label="Material">
      <h4><Icon name="layers" size={14} /><span>Material</span></h4>
      <label className="insp-field">
        <span>{belt ? "Belt material" : "Preset"}</span>
        <select
          aria-label="Material"
          value={obj.material ?? "aluminium"}
          onChange={(e) => set("Material " + obj.name, {
            material: e.target.value as MaterialKind,
            physics: { massLocked: obj.physics.massLocked ?? false },
          })}
        >
          {MATERIAL_KINDS.map((m) => (
            <option key={m} value={m}>{MATERIAL_CATALOG[m].label}</option>
          ))}
        </select>
      </label>
      {legacyMaterial ? (
        <>
          <p className="insp-help">This object uses legacy mass and friction.</p>
          <UnitNumField label="Mass" unit="g" value={massG} min={0.1}
            onCommit={(g) => setPhysical({ massKg: g / 1000 })} />
          <UnitNumField label="Friction" unit="μ" value={obj.physics.friction} min={0} max={2} step={0.05}
            onCommit={(friction) => setPhysical({ friction })} />
          <button type="button" className="btn" onClick={() => setPhysical({ massLocked: false })}>
            Use physical preset
          </button>
        </>
      ) : (
        <>
          <UnitNumField label="Density" unit="kg/m³" value={material.densityKgM3} min={0.001}
            hint="Mass per volume of the material." onCommit={(densityKgM3) => setPhysical({ densityKgM3 })} />
          <div className="insp-checks">
            <label>
              <input type="checkbox" checked={obj.physics.massLocked} onChange={(e) => setPhysical({
                massLocked: e.target.checked,
                ...(e.target.checked ? { massKg: massG / 1000 } : {}),
              })} />
              <span>Lock mass</span>
            </label>
          </div>
          {obj.physics.massLocked ? (
            <UnitNumField label="Mass" unit="g" value={massG} min={0.000001}
              hint="Mass stays fixed when size or density changes." onCommit={(g) => setPhysical({ massKg: g / 1000 })} />
          ) : (
            <div className="insp-kv"><span>Calculated mass</span><b>{fmt(massG)} g</b></div>
          )}
          <UnitNumField label="Static friction" unit="μₛ" value={material.staticFriction} min={0} max={10} step={0.01}
            hint="Grip at rest: how hard it holds before it starts to slip." onCommit={(staticFriction) => setPhysical({ staticFriction })} />
          <UnitNumField label="Dynamic friction" unit="μᵈ" value={material.dynamicFriction} min={0} max={material.staticFriction} step={0.01}
            hint="Friction while the surfaces slide." onCommit={(dynamicFriction) => setPhysical({ dynamicFriction })} />
          <UnitNumField label="Restitution" unit="e" value={material.restitution} min={0} max={1} step={0.01}
            hint="0 absorbs impacts, 1 bounces back fully." onCommit={(restitution) => setPhysical({ restitution })} />
          <UnitNumField label="Stiffness" unit="MPa" value={material.stiffnessMPa} min={0.001} step={0.01}
            hint="Lower is softer and stretches more." onCommit={(stiffnessMPa) => setPhysical({ stiffnessMPa })} />
          <UnitNumField label="Rolling resistance" unit="Cᵣᵣ" value={material.rollingResistance} min={0} max={1} step={0.001}
            hint="Higher makes rolling objects slow down sooner." onCommit={(rollingResistance) => setPhysical({ rollingResistance })} />
        </>
      )}
      <div className="insp-checks">
        <label title="Detectable by reed and Hall switches">
          <input type="checkbox" checked={isMagnet(obj)} onChange={(e) => setPhysical({ magnet: e.target.checked })} />
          <span>Magnet</span>
        </label>
      </div>
      <UnitNumField
        label="Gas emission"
        unit="ppm"
        value={objectGasPpm(obj)}
        min={0}
        max={10000}
        step={50}
        hint="Detected by MQ-2 gas sensors in 3D (e.g. >1500 ppm for rotten produce)."
        onCommit={(gasPpm) => setPhysical({ gasPpm })}
      />
    </section>
  );

  const conveyorSection = belt && (
    <section className="insp-sec" aria-label="Conveyor">
      <h4><Icon name="motor" size={14} /><span>Conveyor</span></h4>
      <UnitNumField label="Conveyor length" unit="mm" value={size[0]} min={8 * Math.abs(scale[0])}
        onCommit={(v) => resize(0, v)} />
      <UnitNumField label="Belt width" unit="mm" value={size[1]} min={0.1}
        onCommit={(v) => resize(1, v)} />
      <UnitNumField label="Roller diameter" unit="mm" value={belt.radius * 2} min={4} max={Math.max(4, belt.length * 0.45)}
        onCommit={(v) => set("Diameter " + obj.name, { params: { rollerDiameterMm: v } })} />
      <UnitNumField label="Idler rollers" unit="pcs" value={belt.idlers} min={0} max={24}
        onCommit={(v) => set("Idler " + obj.name, { params: { idlers: Math.round(v) } })} />
      <UnitNumField label="Belt thickness" unit="mm" value={belt.thickness} min={0.5} max={belt.radius / 2} step={0.1}
        onCommit={(v) => set("Belt thickness " + obj.name, { params: { thicknessMm: v } })} />
      <UnitNumField label="Belt tension" unit="N" value={belt.tensionN} min={1}
        hint="Low tension adds sag and slip under load."
        onCommit={(v) => set("Belt tension " + obj.name, { params: { tensionN: v } })} />
      <div className="insp-kv"><span>Initial stretch (estimate)</span>
        <b>{fmt(100 * belt.tensionN / beltAxialStiffness(belt, material.stiffnessMPa, scale[1] * scale[2]))}%</b>
      </div>
      <UnitNumField label="Belt speed" unit="mm/s" value={belt.speedMmS} min={0} max={10000}
        onCommit={(v) => set("Belt speed " + obj.name, { params: { speedMmS: v } })} />
      <label className="insp-field">
        <span>Belt direction</span>
        <select value={belt.direction} onChange={(e) => set("Belt direction " + obj.name, { params: { direction: Number(e.target.value) } })}>
          <option value={1}>+X (local)</option>
          <option value={-1}>−X (local)</option>
        </select>
      </label>
    </section>
  );

  const physicsSection = !belt && (
    <section className="insp-sec">
      <h4><Icon name="cube" size={14} /><span>Physics</span></h4>
      <label className="insp-field">
        <span>Body type</span>
        <select aria-label="Physics body" value={obj.physics.body}
          onChange={(e) => set("Physics body " + obj.name, { physics: { body: e.target.value as PhysicsBodyType } })}>
          {BODIES.map((b) => <option key={b.id} value={b.id} title={b.title}>{b.label}</option>)}
        </select>
      </label>
      {legacyConveyor && (
        <UnitNumField label="Belt speed" unit="mm/s" value={legacyConveyor.speedMmS ?? 0} min={0} max={500}
          onCommit={(v) => set("Belt speed " + obj.name, { meta: { ...obj.meta, conveyor: { ...legacyConveyor, speedMmS: v } } }, "belt")} />
      )}
    </section>
  );

  const jointAxisName = (axis: JointSpec["axis"]): AxisName => (["x", "y", "z"] as const)[jointAxisIndex(axis)]!;
  const updateJoint = (patch: Partial<JointSpec>, label = `Edit ${obj.name} connector`, key?: string) => {
    const base: JointSpec = obj.joint ?? { type: "revolute", axis: "z", limits: [-90, 90], pivot: [0, 0, 0] };
    set(label, { joint: { ...base, ...patch } }, key);
  };
  const jointLimits = obj.joint?.limits ?? (obj.joint?.type === "prismatic" ? [0, 30] : [-90, 90]);
  const jointPivot: Vec3 = obj.joint?.pivot ?? [0, 0, 0];

  const jointOrSensorSection = (
    <>
      {!belt && obj.role === "solid" && (
        <section className="insp-sec insp-joints" aria-label="Connector">
          <div className="insp-linehead">
            <h4>
              <Icon name="rotate" size={14} />
              <span>Connector / Joint</span>
            </h4>
            {obj.joint && (
              <button
                type="button"
                className="insp-bind-remove"
                aria-label="Remove connector"
                title="Remove connector"
                onClick={() => set(`Remove ${obj.name} connector`, { joint: null })}
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </div>
          {!obj.joint ? (
            <>
              <p className="insp-help">Add a visual axle hinge or linear slider to see and adjust its pivot and angle range in 3D.</p>
              <div className="insp-conn-add">
                <button
                  type="button"
                  className="btn"
                  onClick={() => set(`Add axle connector to ${obj.name}`, {
                    joint: { type: "revolute", axis: "z", limits: [-45, 45], pivot: [0, 0, 0] },
                  })}
                >
                  + Axle / Hinge
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => set(`Add slider connector to ${obj.name}`, {
                    joint: { type: "prismatic", axis: "z", limits: [0, 30], pivot: [0, 0, 0] },
                  })}
                >
                  + Slider
                </button>
              </div>
            </>
          ) : (
            <>
              <label className="insp-field">
                <span>Type</span>
                <select
                  aria-label="Connector type"
                  value={obj.joint.type}
                  onChange={(e) => {
                    const type = e.target.value as JointType;
                    updateJoint({
                      type,
                      limits: type === "revolute" ? [-45, 45] : [0, 30],
                    }, `Change ${obj.name} connector type`);
                  }}
                >
                  <option value="revolute">Axle / Hinge</option>
                  <option value="prismatic">Slider (Linear)</option>
                </select>
              </label>
              <div className="insp-field">
                <span>{obj.joint.type === "revolute" ? "Rotation axis" : "Slide axis"}</span>
                <div className="insp-axis-pills" role="radiogroup" aria-label="Connector axis">
                  {(["x", "y", "z"] as const).map((ax) => {
                    const picked = jointAxisName(obj.joint!.axis) === ax;
                    return (
                      <button
                        key={ax}
                        type="button"
                        role="radio"
                        aria-checked={picked}
                        className={picked ? "picked" : ""}
                        onClick={() => updateJoint({ axis: ax }, `Set ${obj.name} connector axis`)}
                      >
                        {ax.toUpperCase()}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="insp-axis-head">
                <span>Pivot offset</span>
                <small>mm</small>
              </div>
              <div className="insp-axes">
                {(["X", "Y", "Z"] as const).map((a, i) => (
                  <AxisNumField
                    disabled={obj.locked}
                    key={a}
                    axisIndex={i}
                    short={a}
                    label={`Pivot ${a}`}
                    value={jointPivot[i]!}
                    onCommit={(x) => updateJoint({ pivot: vec(jointPivot, i, x) }, `Move ${obj.name} pivot`, "pivot")}
                  />
                ))}
              </div>
              <div className="insp-pivot-presets" role="group" aria-label="Pivot presets">
                <button type="button" className="btn ghost" onClick={() => updateJoint({ pivot: [0, 0, 0] }, `Center ${obj.name} pivot`)}>Center</button>
                <button type="button" className="btn ghost" onClick={() => updateJoint({ pivot: [Number((-size[0] / 2).toFixed(2)), 0, 0] }, `Snap ${obj.name} pivot −X`)}>−X edge</button>
                <button type="button" className="btn ghost" onClick={() => updateJoint({ pivot: [Number((size[0] / 2).toFixed(2)), 0, 0] }, `Snap ${obj.name} pivot +X`)}>+X edge</button>
                <button type="button" className="btn ghost" onClick={() => updateJoint({ pivot: [0, Number((-size[1] / 2).toFixed(2)), 0] }, `Snap ${obj.name} pivot −Y`)}>−Y</button>
                <button type="button" className="btn ghost" onClick={() => updateJoint({ pivot: [0, Number((size[1] / 2).toFixed(2)), 0] }, `Snap ${obj.name} pivot +Y`)}>+Y</button>
              </div>
              <VisualRangeSlider
                label={obj.joint.type === "revolute" ? "Min angle" : "Min travel"}
                ariaLabel={`Connector min ${obj.joint.type === "revolute" ? "angle" : "travel"}`}
                unit={obj.joint.type === "revolute" ? "°" : "mm"}
                min={obj.joint.type === "revolute" ? -180 : -150}
                max={obj.joint.type === "revolute" ? 180 : 150}
                step={obj.joint.type === "revolute" ? 1 : 1}
                value={jointLimits[0]}
                onChange={(v) => updateJoint({ limits: [v, Math.max(v, jointLimits[1])] }, `Set ${obj.name} connector min`, "joint-min")}
              />
              <VisualRangeSlider
                label={obj.joint.type === "revolute" ? "Max angle" : "Max travel"}
                ariaLabel={`Connector max ${obj.joint.type === "revolute" ? "angle" : "travel"}`}
                unit={obj.joint.type === "revolute" ? "°" : "mm"}
                min={obj.joint.type === "revolute" ? -180 : -150}
                max={obj.joint.type === "revolute" ? 180 : 150}
                step={obj.joint.type === "revolute" ? 1 : 1}
                value={jointLimits[1]}
                onChange={(v) => updateJoint({ limits: [Math.min(jointLimits[0], v), v] }, `Set ${obj.name} connector max`, "joint-max")}
              />
            </>
          )}
        </section>
      )}
      {sensor && (
        <section className="insp-sec insp-joints">
          <h4>
            <Icon name="sensor" size={14} />
            <span>Sensor zone</span>
          </h4>
          <div className="insp-kv">
            <span>Shape</span>
            <b>{sensor === "color" ? "Optical scan beam" : "Contact surface"}</b>
          </div>
          <div className="insp-kv">
            <span>Reads</span>
            <b>{sensor === "color" ? "Surface RGB" : "Contact load"}</b>
          </div>
        </section>
      )}
    </>
  );

  return (
    <div className="insp-shell object-inspector">
      <InspectorHead />
      <fieldset className="insp-scroll object-fields" disabled={editingDisabled}>
        <section className="insp-sec">
          <div className="insp-obj-head">
            <span className="insp-obj-tile">{renderTile()}</span>
            <div className="insp-obj-meta">
              <div className="insp-caption">{captionText}</div>
              <TextField label="Name" value={obj.name} onCommit={(v) => set(`Rename ${obj.id}`, { name: v })} heading />
            </div>
          </div>
          {isDesign ? (
            roleSwitch(false)
          ) : (
            <div className="insp-kv">
              <span>Object type</span>
              <b>{objTypeLabel}</b>
            </div>
          )}
        </section>

        {isDesign ? (
          <>
            {transformSection}
            {surfaceSection}
            {conveyorSection}
            {materialSection}
            {physicsSection}
            <BindingsEditor obj={obj} />
            <ObjectCablesSection obj={obj} />
            {jointOrSensorSection}
          </>
        ) : (
          <>
            {transformSection}
            {conveyorSection}
            {materialSection}
            {physicsSection}
            <BindingsEditor obj={obj} />
            <ObjectCablesSection obj={obj} />
            {jointOrSensorSection}
            {surfaceSection}
          </>
        )}
      </fieldset>
    </div>
  );
}

const CABLE_COLOR_PRESETS = ["#ef4444", "#f59e0b", "#22c55e", "#38bdf8", "#a855f7", "#eab308", "#94a3b8", "#1f2937"] as const;

function ObjectCablesSection({ obj }: { obj: SceneObject }) {
  const cables = useStudio((s) => s.doc.scene.cables) ?? [];
  const objects = useStudio((s) => s.doc.scene.objects);
  const linked = cables.filter((c) => c.fromObjectId === obj.id || c.toObjectId === obj.id);

  return (
    <section className="insp-sec" aria-label="3D Cables">
      <h4>
        <Icon name="cable" size={14} />
        <span>3D Cables ({linked.length})</span>
      </h4>
      {linked.length === 0 ? (
        <p className="insp-help">No physical 3D cables attached yet. Use the Cable tool (C) or Auto-wire.</p>
      ) : (
        <ul className="insp-binding-list">
          {linked.map((c) => {
            const otherId = c.fromObjectId === obj.id ? c.toObjectId : c.fromObjectId;
            const other = objects.find((o) => o.id === otherId);
            return (
              <li key={c.id} className="insp-binding-card">
                <button
                  type="button"
                  className="insp-bind-jump"
                  onClick={() => worldBus.emit({ type: "selectCable", id: c.id })}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span style={{ width: 9, height: 9, borderRadius: "50%", background: c.color, display: "inline-block" }} />
                    <b>{c.label ?? `${obj.name} ↔ ${other?.name ?? otherId}`}</b>
                  </span>
                  <Icon name="chevron" size={13} />
                </button>
                <small className="insp-bind-sub">
                  {c.routing ?? "orthogonal"} · {c.waypoints.length} bend{c.waypoints.length === 1 ? "" : "s"}
                </small>
              </li>
            );
          })}
        </ul>
      )}
      <div className="insp-conn-add" style={{ marginTop: 6 }}>
        <button type="button" className="btn" onClick={() => worldBus.emit({ type: "startCableTool" })}>
          <Icon name="cable" size={13} /> Draw cable (C)
        </button>
        <button type="button" className="btn" onClick={() => worldBus.emit({ type: "autoWireCables" })}>
          Auto-wire
        </button>
      </div>
    </section>
  );
}

function CableInspector({ cable, objects }: { cable: SceneCable; objects: readonly SceneObject[] }) {
  const editingDisabled = useStudio((s) => s.sim.state === "running" || s.sim.state === "paused");
  const updateCable = useStudio((s) => s.updateWorldCable);
  const removeCable = useStudio((s) => s.removeWorldCable);

  const fromObj = objects.find((o) => o.id === cable.fromObjectId);
  const toObj = objects.find((o) => o.id === cable.toObjectId);
  const objCenter = (o?: SceneObject): Vec3 =>
    o ? [o.transform.position[0], o.transform.position[1], o.transform.position[2] + o.dimensions[2] * 0.5] : [0, 0, 0];

  const updateWaypoint = (idx: number, axis: 0 | 1 | 2, val: number) => {
    const next = cable.waypoints.map((w, i) => {
      if (i !== idx) return [...w] as Vec3;
      const copy: Vec3 = [...w];
      copy[axis] = val;
      return copy;
    });
    updateCable(cable.id, { waypoints: next }, `Move bend ${idx + 1}`, `cbl-${cable.id}-wp-${idx}-${axis}`);
  };

  const addBend = () => {
    const start = objCenter(fromObj);
    const end = objCenter(toObj);
    const prev = cable.waypoints.at(-1) ?? start;
    const mid: Vec3 = [
      Number(((prev[0] + end[0]) * 0.5).toFixed(1)),
      Number(((prev[1] + end[1]) * 0.5).toFixed(1)),
      Number((Math.max(prev[2], end[2]) + 10).toFixed(1)),
    ];
    updateCable(cable.id, { waypoints: [...cable.waypoints, mid] }, "Add cable bend");
  };

  const removeBend = (idx: number) => {
    updateCable(
      cable.id,
      { waypoints: cable.waypoints.filter((_, i) => i !== idx) },
      `Remove bend ${idx + 1}`,
    );
  };

  const autoRoute = () => {
    const tray = objects.find((o) => !o.hidden && /cable.?tray|raceway|conduit/i.test(o.id + " " + o.name));
    const trayHints = tray
      ? { trayY: tray.transform.position[1], trayZ: tray.transform.position[2] + tray.dimensions[2] - 2 }
      : {};
    const wps = autoRouteCableWaypoints(objCenter(fromObj), objCenter(toObj), trayHints);
    updateCable(cable.id, { waypoints: wps }, "Auto-route 3D cable");
  };

  return (
    <div className="insp-shell object-inspector">
      <InspectorHead title="3D Cable" icon="cable" />
      <fieldset className="insp-scroll object-fields" disabled={editingDisabled}>
        <section className="insp-sec">
          <div className="insp-obj-head">
            <span className="insp-obj-tile" style={{ borderColor: cable.color }}>
              <Icon name="cable" size={20} />
            </span>
            <div className="insp-obj-meta">
              <div className="insp-caption">3D Cable · {cable.signalKind ?? "signal"}</div>
              <TextField
                label="Cable label"
                value={cable.label ?? cable.id}
                onCommit={(label) => updateCable(cable.id, { label }, "Rename 3D cable")}
                heading
              />
            </div>
          </div>
          <div className="insp-kv">
            <span>From</span>
            <button type="button" className="link" onClick={() => fromObj && selectWorldObjects([fromObj.id])}>
              {fromObj?.name ?? cable.fromObjectId}
            </button>
          </div>
          <div className="insp-kv">
            <span>To</span>
            <button type="button" className="link" onClick={() => toObj && selectWorldObjects([toObj.id])}>
              {toObj?.name ?? cable.toObjectId}
            </button>
          </div>
        </section>

        <section className="insp-sec">
          <h4>
            <Icon name="sliders" size={14} />
            <span>Style &amp; Routing</span>
          </h4>
          <label className="insp-field">
            <span>Routing</span>
            <select
              aria-label="Cable routing"
              value={cable.routing ?? "orthogonal"}
              onChange={(e) => updateCable(cable.id, { routing: e.target.value as CableRouteMode }, "Change cable routing")}
            >
              <option value="orthogonal">Orthogonal (Cable Tray)</option>
              <option value="smooth">Smooth Curve</option>
              <option value="direct">Direct Drop</option>
            </select>
          </label>
          <UnitNumField
            label="Radius"
            unit="mm"
            value={cable.radiusMm ?? 1.8}
            min={0.6}
            max={8}
            step={0.2}
            onCommit={(radiusMm) => updateCable(cable.id, { radiusMm }, "Resize cable", `cbl-${cable.id}-rad`)}
          />
          <label className="insp-field">
            <span>Jacket color</span>
            <input
              type="color"
              className="insp-color-bar"
              aria-label="Cable color"
              value={cable.color}
              onChange={(e) => updateCable(cable.id, { color: e.target.value }, "Color cable", `cbl-${cable.id}-col`)}
            />
          </label>
          <div className="insp-pivot-presets" role="group" aria-label="Cable color presets">
            {CABLE_COLOR_PRESETS.map((hex) => (
              <button
                key={hex}
                type="button"
                className="btn ghost"
                aria-label={`Color ${hex}`}
                style={{ padding: "2px 6px" }}
                onClick={() => updateCable(cable.id, { color: hex }, "Color cable")}
              >
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: hex, display: "inline-block" }} />
              </button>
            ))}
          </div>
        </section>

        <section className="insp-sec">
          <div className="insp-linehead">
            <h4>
              <Icon name="move" size={14} />
              <span>Bend Waypoints ({cable.waypoints.length})</span>
            </h4>
          </div>
          <p className="insp-help">Drag golden handles in 3D (hold Alt to adjust Z), or click + on a cable segment to add bends.</p>
          {cable.waypoints.map((wp, idx) => (
            <div key={idx} style={{ marginBottom: 8 }}>
              <div className="insp-axis-head">
                <span>Bend {idx + 1}</span>
                <button
                  type="button"
                  className="insp-bind-remove"
                  aria-label={`Delete bend ${idx + 1}`}
                  title={`Delete bend ${idx + 1}`}
                  onClick={() => removeBend(idx)}
                >
                  <Icon name="close" size={11} />
                </button>
              </div>
              <div className="insp-axes">
                {(["X", "Y", "Z"] as const).map((a, ax) => (
                  <AxisNumField
                    key={a}
                    axisIndex={ax}
                    short={a}
                    label={`Bend ${idx + 1} ${a}`}
                    value={wp[ax]!}
                    onCommit={(v) => updateWaypoint(idx, ax as 0 | 1 | 2, v)}
                  />
                ))}
              </div>
            </div>
          ))}
          <div className="insp-conn-add">
            <button type="button" className="btn" onClick={addBend}>+ Add bend</button>
            <button type="button" className="btn" onClick={autoRoute}>Auto-route</button>
          </div>
        </section>

        <section className="insp-sec">
          <button
            type="button"
            className="btn wide"
            style={{ color: "#f87171", borderColor: "rgba(248,113,113,0.4)" }}
            onClick={() => removeCable(cable.id)}
          >
            <Icon name="trash" size={13} /> Delete cable
          </button>
        </section>
      </fieldset>
    </div>
  );
}

const LOCAL_AXES = [[0, "X"], [1, "Y"], [2, "Z"]] as const;
const RAY_AXES = [[0, "+X"], [1, "+Y"], [2, "+Z"], [-3, "−X"], [-1, "−Y"], [-2, "−Z"]] as const;
const PARAM_LABELS: Record<string, string> = {
  on: "Glow", rangeMm: "Range (mm)", ambientPpm: "Ambient (ppm)", speedMmS: "Speed (mm/s)", thresholdDeg: "Tilt (°)",
  offsetM: "Altitude offset (m)", degreesPerDetent: "Degrees / detent",
};

function BindingsEditor({ obj }: { obj: SceneObject }) {
  const bindings = useStudio((s) => s.doc.file?.bindings) ?? NO_BINDINGS;
  const parts = useStudio((s) => s.doc.parts);
  const objects = useStudio((s) => s.doc.scene.objects);
  const addBinding = useStudio((s) => s.addBinding);
  const updateBinding = useStudio((s) => s.updateBinding);
  const removeBinding = useStudio((s) => s.removeBinding);
  const setUi = useStudio((s) => s.setUi);

  const belt = obj.kind === "shape" && obj.shape === "conveyor";
  const optionsFor = (p: PartInstance) => bindingOptions(p.kind).filter((o) => bindingFitsObject(o.mapping, obj));
  const candidates = parts.filter((p) => optionsFor(p).length > 0);
  const [partId, setPartId] = useState("");
  const [mapping, setMapping] = useState("");
  const part = candidates.find((p) => p.id === partId) ?? candidates[0];
  const options = part ? optionsFor(part) : [];
  const option = options.find((o) => o.mapping === mapping) ?? options[0];
  const mine = bindings.map((b, index) => ({ b, index })).filter(({ b }) => b.objectId === obj.id);

  return (
    <section className="insp-sec">
      <h4>
        <Icon name="link" size={14} />
        <span>Binding</span>
      </h4>
      {mine.length === 0 && (
        <p className="insp-help">Nothing in the circuit drives or reads this object yet.</p>
      )}
      {mine.length > 0 && (
        <ul className="insp-binding-list">
          {mine.map(({ b, index }) => {
            const p = parts.find((x) => x.id === b.partId);
            const def = p ? partDef(p.kind) : undefined;
            const pin = p ? primaryPin(p) : undefined;
            const opt = p && bindingOption(p.kind, b.mapping);
            const read = b.mapping.startsWith("sensor:");
            const range = bindingRange(b);
            const params = editableParams(b.mapping, opt);
            const headline = `${def?.label ?? b.partId}${pin ? ` · ${pin}` : ""}`;
            return (
              <li key={index} className="binding-row insp-binding-card">
                <div className="insp-bind-top">
                  <span className="insp-bind-status">
                    <i className="insp-led" />
                    Connected
                  </span>
                  <span className={`insp-bind-tag ${read ? "read" : "write"}`}>{read ? "Read" : "Actuate"}</span>
                  <button
                    type="button"
                    className="insp-bind-remove"
                    aria-label={`Remove binding ${b.partId} ${b.mapping}`}
                    title={`Remove binding ${b.partId} ${b.mapping}`}
                    onClick={() => removeBinding(index)}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
                <button
                  type="button"
                  className="insp-bind-jump"
                  title={`Inspect ${b.partId}`}
                  onClick={() => p && setUi({ selection: p.id, inspect: "part" })}
                >
                  <b>{headline}</b>
                  <Icon name="chevron" size={13} />
                </button>
                <small className="insp-bind-sub">
                  {opt?.label ?? b.mapping}
                  {range ? ` · ${range}` : ""}
                </small>
                {opt?.hint && <p className="insp-help">{opt.hint}</p>}
                {(() => {
                  const effect = b.mapping.split(":")[1] ?? "";
                  const isRotate = /^rotate[XYZ]?$/.test(effect);
                  const isContinuous = p?.kind === "dc-motor" || p?.kind === "stepper-28byj48";
                  const isLinear = /^offset[XYZ]$/.test(effect);
                  const isRaySensor = opt?.sensor === "distance" || opt?.sensor === "obstacle";
                  const isRangeSensor = isRaySensor || opt?.sensor === "color" || opt?.sensor === "line" || opt?.sensor === "motion" || opt?.sensor === "magnet" || opt?.sensor === "gas";
                  const isTilt = opt?.sensor === "tilt";
                  const siblings = bindings
                    .filter((other) => other.partId === b.partId && other.objectId !== obj.id)
                    .map((other) => objects.find((o) => o.id === other.objectId))
                    .filter((o): o is SceneObject => !!o);

                  const inputSpan = p?.kind === "potentiometer" ? 1 : isContinuous ? 360 : 180;
                  const scaleVal = b.params?.scale ?? opt?.params?.scale ?? 1;
                  const offsetVal = b.params?.offset ?? opt?.params?.offset ?? 0;
                  const sweep = isRotate ? computeAngleSweep(scaleVal, offsetVal, inputSpan, b.params?.min, b.params?.max) : null;
                  const rangeVal = b.params?.rangeMm ?? opt?.params?.rangeMm ?? (opt?.sensor === "distance" ? 4000 : opt?.sensor === "color" ? 140 : 100);
                  const rayAxisVal = b.params?.axis ?? opt?.params?.axis ?? 0;
                  const tiltVal = b.params?.thresholdDeg ?? opt?.params?.thresholdDeg ?? 30;

                  return (
                    <>
                      {isRotate && sweep && (
                        <div className="insp-visual-tune">
                          <div className="insp-angle-summary">
                            <span>Angle sweep</span>
                            <b className="mono">
                              {sweep.startDeg > 0 ? "+" : ""}{sweep.startDeg}° → {sweep.endDeg > 0 ? "+" : ""}{sweep.endDeg}°
                              {" "}({sweep.spanDeg}°)
                            </b>
                          </div>
                          {!isContinuous && (
                            <>
                              <VisualRangeSlider
                                label="Start angle (0°)"
                                ariaLabel={`${b.partId} min angle`}
                                unit="°"
                                min={-180}
                                max={180}
                                step={1}
                                value={sweep.startDeg}
                                onChange={(nextStart) => {
                                  const next = angleParamsFromLimits(nextStart, sweep.endDeg, inputSpan);
                                  updateBinding(index, { params: { ...b.params, ...next } });
                                }}
                              />
                              <VisualRangeSlider
                                label="End angle (180°)"
                                ariaLabel={`${b.partId} max angle`}
                                unit="°"
                                min={-180}
                                max={180}
                                step={1}
                                value={sweep.endDeg}
                                onChange={(nextEnd) => {
                                  const next = angleParamsFromLimits(sweep.startDeg, nextEnd, inputSpan);
                                  updateBinding(index, { params: { ...b.params, ...next } });
                                }}
                              />
                            </>
                          )}
                        </div>
                      )}
                      {isLinear && (
                        <div className="insp-visual-tune">
                          <VisualRangeSlider
                            label="Travel stroke"
                            ariaLabel={`${b.partId} stroke mm`}
                            unit="mm"
                            min={-120}
                            max={120}
                            step={1}
                            value={scaleVal}
                            onChange={(v) => updateBinding(index, { params: { ...b.params, scale: v } })}
                          />
                        </div>
                      )}
                      {isRaySensor && (
                        <div className="insp-visual-tune">
                          <div className="insp-axis-head">
                            <span>Laser / beam direction</span>
                          </div>
                          <div className="insp-ray-pills" role="radiogroup" aria-label={`${b.partId} beam direction`}>
                            {RAY_AXES.map(([ax, lbl]) => (
                              <button
                                key={ax}
                                type="button"
                                role="radio"
                                aria-checked={rayAxisVal === ax}
                                className={rayAxisVal === ax ? "picked" : ""}
                                onClick={() => updateBinding(index, { params: { ...b.params, axis: ax } })}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {isRangeSensor && (
                        <div className="insp-visual-tune">
                          <VisualRangeSlider
                            label={opt?.sensor === "color" ? "Scan height" : "Sensor range"}
                            ariaLabel={`${b.partId} range mm`}
                            unit="mm"
                            min={10}
                            max={opt?.sensor === "distance" ? 4000 : opt?.sensor === "color" || opt?.sensor === "line" ? 350 : 500}
                            step={opt?.sensor === "distance" ? 10 : 5}
                            value={rangeVal}
                            onChange={(v) => updateBinding(index, { params: { ...b.params, rangeMm: v } })}
                          />
                        </div>
                      )}
                      {isTilt && (
                        <div className="insp-visual-tune">
                          <VisualRangeSlider
                            label="Tilt trigger angle"
                            ariaLabel={`${b.partId} tilt threshold`}
                            unit="°"
                            min={5}
                            max={85}
                            step={1}
                            value={tiltVal}
                            onChange={(v) => updateBinding(index, { params: { ...b.params, thresholdDeg: v } })}
                          />
                        </div>
                      )}
                      {siblings.length > 0 && (
                        <div className="insp-rel-row">
                          <span>Linked via {b.partId}:</span>
                          {siblings.map((sib) => (
                            <button
                              key={sib.id}
                              type="button"
                              className="insp-rel-chip"
                              onClick={() => selectWorldObjects([sib.id])}
                            >
                              <Icon name="link" size={11} />
                              <span>{sib.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
                {params.length > 0 && (
                  <div className="insp-bind-params">
                    {params.map((key) => {
                      const value = b.params?.[key] ?? opt?.params?.[key] ?? (key === "scale" ? 1 : 0);
                      const ariaLabel = [b.partId, b.mapping, key].join(" ");
                      const onCommit = (v: number) => updateBinding(index, { params: { ...b.params, [key]: v } });
                      if (key === "axis") {
                        const axes = opt?.sensor === "distance" || opt?.sensor === "obstacle" ? RAY_AXES : LOCAL_AXES;
                        return (
                          <label key={key} className="insp-param-box">
                            <span aria-hidden="true">Axis</span>
                            <select aria-label={ariaLabel} value={value} onChange={(e) => onCommit(Number(e.target.value))}>
                              {axes.map(([axis, label]) => <option key={axis} value={axis}>{label}</option>)}
                            </select>
                          </label>
                        );
                      }
                      return <InlineParamField key={key} short={PARAM_LABELS[key] ?? cap(key)}
                        ariaLabel={ariaLabel} value={value} step={key === "on" || key === "scale" ? 0.1 : 1} onCommit={onCommit} />;
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {candidates.length === 0 ? (
        <p className="insp-help">{belt ? "Add a DC motor or relay to the circuit to drive the belt." : "Add a servo, solenoid, LED or sensor to the circuit to bind it here."}</p>
      ) : (
        <div className="insp-bind-add">
          <select aria-label="Binding part" value={part?.id ?? ""} onChange={(e) => { setPartId(e.target.value); setMapping(""); }}>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>{p.id} ({p.kind})</option>
            ))}
          </select>
          <select aria-label="Binding effect" value={option?.mapping ?? ""} onChange={(e) => setMapping(e.target.value)}>
            {options.map((o) => (
              <option key={o.mapping} value={o.mapping}>{o.direction === "read" ? "⟵ " : "⟶ "}{o.label}</option>
            ))}
          </select>
          <button
            type="button"
            className="btn wide"
            disabled={!part || !option}
            onClick={() =>
              part &&
              option &&
              addBinding(
                { partId: part.id, objectId: obj.id, mapping: option.mapping, ...(option.params ? { params: { ...option.params } } : {}) },
                option.sensor === "mass" || option.sensor === "color" ? option.sensor : undefined,
              )
            }
          >
            + Bind
          </button>
        </div>
      )}
    </section>
  );
}

/** Shared commit-on-Enter/blur/spinner number field hook. */
function useCommittedNumber(value: number, onCommit: (v: number) => void, min?: number, max?: number) {
  const [text, setText] = useState(fmt(value));
  useEffect(() => setText(fmt(value)), [value]);
  const commit = (raw: string) => {
    const v = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(v)) {
      setText(fmt(value));
      return;
    }
    const c = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
    if (c !== value) onCommit(c);
    setText(fmt(c));
  };
  return { text, setText, commit };
}

/** Compact X/Y/Z or L/W/H input with the coloured axis letter inside the field. */
function AxisNumField(props: {
  disabled?: boolean;
  axisIndex: number;
  short: string;
  label: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const { text, setText, commit } = useCommittedNumber(props.value, props.onCommit, props.min, props.max);
  return (
    <label className={`insp-axis axis-${props.axisIndex}`}>
      <span aria-hidden="true">{props.short}</span>
      <input
        type="number"
        aria-label={props.label}
        disabled={props.disabled}
        value={text}
        step={props.step ?? 1}
        onChange={(e) => {
          setText(e.target.value);
          if (!(e.nativeEvent as InputEvent).inputType) commit(e.target.value);
        }}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
          if (e.key === "Escape") setText(fmt(props.value));
        }}
      />
    </label>
  );
}

/** Label-left / value+unit-right edge-aligned numeric property row (Mass, Friction, Belt speed). */
function UnitNumField(props: {
  label: string;
  unit: string;
  hint?: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const { text, setText, commit } = useCommittedNumber(props.value, props.onCommit, props.min, props.max);
  return (
    <label className="insp-field">
      <span>{props.label}{props.hint && <small className="insp-field-hint">{props.hint}</small>}</span>
      <span className="insp-unit-input">
        <input
          type="number"
          aria-label={props.label}
          value={text}
          step={props.step ?? 1}
          onChange={(e) => {
            setText(e.target.value);
            if (!(e.nativeEvent as InputEvent).inputType) commit(e.target.value);
          }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
            if (e.key === "Escape") setText(fmt(props.value));
          }}
        />
        <small>{props.unit}</small>
      </span>
    </label>
  );
}

/** Compact binding parameter input inside a Connected binding card. */
function InlineParamField(props: {
  short: string;
  ariaLabel: string;
  value: number;
  onCommit: (v: number) => void;
  step?: number;
}) {
  const { text, setText, commit } = useCommittedNumber(props.value, props.onCommit);
  return (
    <label className="insp-param-box">
      <span aria-hidden="true">{props.short}</span>
      <input
        type="number"
        aria-label={props.ariaLabel}
        value={text}
        step={props.step ?? 1}
        onChange={(e) => {
          setText(e.target.value);
          if (!(e.nativeEvent as InputEvent).inputType) commit(e.target.value);
        }}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
          if (e.key === "Escape") setText(fmt(props.value));
        }}
      />
    </label>
  );
}

function TextField({ label, value, onCommit, heading }: { label: string; value: string; onCommit: (v: string) => void; heading?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => (text.trim() && text !== value ? onCommit(text.trim()) : setText(value));
  return (
    <input
      className={heading ? "insp-title-input" : undefined}
      aria-label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setText(value);
      }}
    />
  );
}

function VisualRangeSlider(props: {
  label: string;
  ariaLabel: string;
  unit: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
}) {
  const clamped = Math.max(props.min, Math.min(props.max, props.value));
  const style = {
    "--attr-min": props.min,
    "--attr-max": props.max,
    "--control-value": clamped,
  } as CSSProperties;
  return (
    <div className="insp-slider-field">
      <div className="insp-slider-head">
        <span>{props.label}</span>
        <b className="mono">{fmt(props.value)} {props.unit}</b>
      </div>
      <input
        type="range"
        className="insp-range"
        aria-label={props.ariaLabel}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={clamped}
        style={style}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </div>
  );
}

function fmt(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}
