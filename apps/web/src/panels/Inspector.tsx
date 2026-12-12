// [Diubah oleh Gemini - 2026-12-07] Tambah WireInspector 2D (warna, lengkung/siku, rapikan), editor nilai Resistor/Capacitor/Diode + pita warna dinamis, tombol Putar 90°, dan pembacaan arus/peringatan over-current LED + ObjectInspector kabel 3D.
// [Diubah oleh Codex - 2026-11-30] Pertahankan pengaturan suhu BMP280 saat tekanan berasal dari dunia.
// [Diubah oleh Codex - 2026-11-29] Kontrol alamat LCD, teks dua baris, dan RPM motor di Part Inspector.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PartInstance } from "@rakit/shared";
import { BASIC_INPUTS, KEYPAD_KEYS, RTC_DEFAULT_EPOCH, SEGMENTS, WS2812_MAX_PIXELS } from "@rakit/sim-core";
import { OledFrame } from "../circuit/OledFrame";
import { partValue } from "../circuit/partVisual";
import { compatibleBoardPins, partDef, partPins, PWM_PINS, type BoardPin } from "../circuit/catalog";
import { formatCapacitance, formatResistance, resistorColorBands, solveCircuitNetlist, type PartElectricalDiag } from "../circuit/netlist";
import { rotatedPartLayout } from "../circuit/partArt";
import { TINKERCAD_WIRE_COLORS } from "../circuit/routing";
import { effectiveWires } from "../project/ops";
import { Icon, PartThumb, type IconName } from "../components/Icon";
import { currentId, type HistoryDomain } from "../history/history";
import { useStudio } from "../store/store";
import { bindingOption } from "../world/bindingCatalog";
import { AssistantPanel } from "./AssistantPanel";
import { selectWorldObjects } from "./Library";
import { ObjectInspector } from "./ObjectInspector";

/** Stable empty list: a fresh [] in a store selector would re-render forever. */
const NO_BINDINGS: never[] = [];

const SWATCHES: { name: string; rgb: [number, number, number] }[] = [
  { name: "Ripe red", rgb: [200, 40, 30] },
  { name: "Turning orange", rgb: [230, 120, 40] },
  { name: "Unripe green", rgb: [90, 170, 60] },
  { name: "Rotten brown", rgb: [100, 70, 40] },
];

export function Inspector() {
  const historyOpen = useStudio((s) => s.ui.historyOpen);
  const assistantOpen = useStudio((s) => s.ui.assistantOpen);
  // 3D objects or cables win when they were selected last and a 3D view is on screen.
  const showObject = useStudio(
    (s) => s.ui.inspect === "object" && s.ui.view !== "circuit" && (s.worldSelection.length > 0 || s.selectedCableId !== null),
  );
  return (
    <aside className={assistantOpen && !historyOpen ? "inspector with-assistant" : "inspector"}>
      {historyOpen ? <HistoryPanel /> : assistantOpen ? <AssistantPanel /> : showObject ? <ObjectInspector /> : <PartInspector />}
    </aside>
  );
}

function PanelHead({ title, icon }: { title: string; icon: IconName }) {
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

function PartInspector() {
  const doc = useStudio((s) => s.doc);
  const parts = doc.parts;
  const bindings = useStudio((s) => s.doc.file?.bindings) ?? NO_BINDINGS;
  const objects = useStudio((s) => s.doc.scene.objects);
  const selection = useStudio((s) => s.ui.selection);
  const selectedWireId = useStudio((s) => s.selectedWireId);
  const simState = useStudio((s) => s.sim.state);
  const pinsHigh = useStudio((s) => s.pins);
  const pwmMap = useStudio((s) => s.pwm);
  const states = useStudio((s) => s.partStates);
  const partInput = useStudio((s) => s.partInput);
  const rotatePart = useStudio((s) => s.rotatePart);
  const setUi = useStudio((s) => s.setUi);
  const view = useStudio((s) => s.ui.view);
  // Kept in the store so the physics sensor feed (liveInput) can respect it.
  const overrides = useStudio((s) => s.manualOverrides);
  const setManualOverride = useStudio((s) => s.setManualOverride);

  const isLive = simState === "running" || simState === "paused";
  const part = parts.find((p) => p.id === selection);

  const netAnalysis = useMemo(() => {
    const layout = doc.file?.layout ?? {};
    const pinWorld = new Map<string, { x: number; y: number }>();
    const nonBoard = parts.filter((p) => p.kind !== "arduino-uno");
    nonBoard.forEach((p, idx) => {
      const pos = layout[p.id] ?? { x: 380 + (idx % 3) * 190, y: 40 + Math.floor(idx / 3) * 170 };
      const pl = rotatedPartLayout(p, pos.rot);
      for (const s of pl.pins) pinWorld.set(`${p.id}.${s.name}`, { x: pos.x + s.x, y: pos.y + s.y });
    });
    return solveCircuitNetlist({
      parts,
      wires: effectiveWires(doc),
      layout,
      pinWorldPositions: pinWorld,
      simPins: pinsHigh,
      simPwm: pwmMap,
      simActive: isLive,
    });
  }, [doc, parts, pinsHigh, pwmMap, isLive]);

  const isOverrideEnabled = (p: PartInstance): boolean => {
    if (p.id in overrides) return !!overrides[p.id];
    const boundRead = bindings.some((b) => b.partId === p.id && b.mapping.startsWith("sensor:"));
    return !boundRead;
  };
  const toggleOverride = (p: PartInstance, checked: boolean) => {
    setManualOverride(p.id, checked);
  };

  if (!part && selectedWireId) {
    return <WireInspector wireId={selectedWireId} />;
  }

  if (!part) {
    return (
      <div className="insp-shell">
        <PanelHead title={isLive ? "Live sensors" : "Inspector"} icon={isLive ? "chart" : "sliders"} />
        <div className="insp-scroll">
          {isLive ? (
            <LiveOverviewList
              parts={parts}
              states={states}
              simState={simState}
              isOverrideEnabled={isOverrideEnabled}
              toggleOverride={toggleOverride}
              onPick={(id) => setUi({ selection: id, inspect: "part" })}
            />
          ) : (
            <div className="insp-sec">
              <p className="insp-help">
                Select a part or wire in the circuit to edit its properties, or select an object in the 3D world.
              </p>
              <p className="muted small">Tip: drag empty canvas to pan, scroll to zoom, click breadboard holes or pins to wire.</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const st = states[part.id] ?? {};
  const diag = netAnalysis.partDiagnostics[part.id];
  const def = partDef(part.kind);
  const partBindings = bindings.filter((b) => b.partId === part.id);
  const otherLiveParts = isLive
    ? parts.filter((p) => p.id !== part.id && p.kind !== "arduino-uno" && LIVE_KINDS.has(p.kind)).slice(0, 4)
    : [];
  const overrideOn = isOverrideEnabled(part);

  return (
    <div className="insp-shell">
      <PanelHead title={isLive ? "Live sensors" : "Inspector"} icon={isLive ? "chart" : "sliders"} />
      <div className="insp-scroll">
        <section className="insp-sec">
          <div className="insp-obj-head">
            <span className="insp-obj-tile">
              <PartThumb kind={part.kind === "arduino-uno" ? "uno" : part.kind} size={35} />
            </span>
            <div className="insp-obj-meta">
              <div className="insp-caption">{def?.label ?? part.kind}</div>
              <h3>{part.id}</h3>
            </div>
            {part.kind !== "arduino-uno" && (
              <button
                type="button"
                className="icon-btn ghost"
                title="Rotate 90° (shortcut R)"
                aria-label={`Rotate ${part.id} 90 degrees`}
                onClick={() => rotatePart(part.id, 90)}
              >
                <Icon name="rotate" size={14} />
              </button>
            )}
            {isLive && (
              <span className={`insp-live-pill ${simState === "paused" ? "paused" : ""}`}>
                <i />
                {simState === "running" ? "Live" : "Paused"}
              </span>
            )}
          </div>
          {diag?.warning && (
            <div className="insp-elec-warn" role="alert">
              <Icon name="warn" size={13} />
              <span>{diag.warning}</span>
            </div>
          )}
          {isLive && (
            <p className="insp-help">Override an input to test the circuit response.</p>
          )}
        </section>

        <PartControlSection
          part={part}
          st={st}
          diag={diag}
          isLive={isLive}
          overrideOn={overrideOn}
          onToggleOverride={(c) => toggleOverride(part, c)}
          partInput={partInput}
        />

        {otherLiveParts.length > 0 && (
          <section className="insp-sec insp-live-others">
            <div className="insp-linehead">
              <h4>
                <Icon name="sensor" size={14} />
                <span>Other live readings</span>
              </h4>
            </div>
            <div className="insp-sensor-stack">
              {otherLiveParts.map((p) => (
                <CompactLiveRow
                  key={p.id}
                  part={p}
                  st={states[p.id] ?? {}}
                  overrideOn={isOverrideEnabled(p)}
                  onToggleOverride={(c) => toggleOverride(p, c)}
                  onSelect={() => setUi({ selection: p.id, inspect: "part" })}
                />
              ))}
            </div>
          </section>
        )}

        {partBindings.length > 0 && (
          <section className="insp-sec">
            <h4>
              <Icon name="link" size={14} />
              <span>Binding</span>
            </h4>
            <ul className="insp-binding-list">
              {partBindings.map((b, i) => {
                const obj = objects.find((o) => o.id === b.objectId);
                const opt = bindingOption(part.kind, b.mapping);
                const read = b.mapping.startsWith("sensor:");
                return (
                  <li key={`${b.objectId}-${b.mapping}-${i}`} className="insp-binding-card">
                    <div className="insp-bind-top">
                      <span className="insp-bind-status">
                        <i className="insp-led" />
                        Connected
                      </span>
                      <span className={`insp-bind-tag ${read ? "read" : "write"}`}>{read ? "Read" : "Actuate"}</span>
                    </div>
                    <button
                      type="button"
                      className="insp-bind-jump"
                      title={`Inspect ${obj?.name ?? b.objectId}`}
                      onClick={() => {
                        if (view === "circuit") setUi({ view: "split" });
                        selectWorldObjects([b.objectId]);
                      }}
                    >
                      <b>{obj?.name ?? b.objectId}</b>
                      <Icon name="chevron" size={13} />
                    </button>
                    <small className="insp-bind-sub">{opt?.label ?? b.mapping}</small>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <PinsEditor part={part} />

        <section className="insp-sec">
          <h4>
            <Icon name="bolt" size={14} />
            <span>Live state</span>
          </h4>
          {Object.keys(st).length > 0 ? (
            <dl className="insp-kv-list">
              {Object.entries(st).map(([k, v]) => (
                <div key={k} className="insp-kv">
                  <dt>{k}</dt>
                  <dd className="mono">{typeof v === "number" ? v.toFixed(2) : String(v)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="insp-help">Run the simulation to see live values.</p>
          )}
        </section>
      </div>
    </div>
  );
}

const MODULE_CONTROL_KINDS = new Set(["buzzer", "rgb-led", "relay", "seven-segment", "keypad-4x4", "stepper-28byj48", "tm1637", "ws2812"]);

const LIVE_KINDS = new Set([
  "dht11",
  "dht22",
  "ds18b20",
  "ds3231",
  "bmp280",
  "mpu6050",
  ...Object.keys(BASIC_INPUTS),
  "rotary-encoder",
  ...MODULE_CONTROL_KINDS,
  "hx711-load-cell",
  "tcs3200",
  "servo",
  "potentiometer",
  "fsr",
  "hc-sr04",
  "solenoid-mosfet",
  "dc-motor",
  "lcd-i2c",
  "ssd1306",
  "led",
]);

function readNum(st: Record<string, number | boolean | string>, props: Record<string, unknown>, key: string, fallback: number): number {
  if (typeof st[key] === "number") return st[key] as number;
  if (typeof props[key] === "number") return props[key] as number;
  return fallback;
}

function PartControlSection(props: {
  part: PartInstance;
  st: Record<string, number | boolean | string>;
  diag?: PartElectricalDiag;
  isLive: boolean;
  overrideOn: boolean;
  onToggleOverride: (checked: boolean) => void;
  partInput: (partId: string, key: string, value: number | boolean) => void;
}) {
  const { part, st, diag, isLive, overrideOn, onToggleOverride, partInput } = props;
  const updatePartProps = useStudio((s) => s.updatePartProps);

  if (part.kind === "resistor") {
    const ohms = typeof part.props.resistanceOhms === "number" ? part.props.resistanceOhms : 220;
    const unit = ohms >= 1_000_000 ? 1_000_000 : ohms >= 1_000 ? 1_000 : 1;
    const displayVal = Math.round((ohms / unit) * 100) / 100;
    const bands = resistorColorBands(ohms);
    const presets = [100, 220, 330, 1000, 4700, 10000, 100000];
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-linehead">
          <h4>Resistance</h4>
          <span className="mono">{formatResistance(ohms)}</span>
        </div>
        <div className="res-bands-preview" aria-label="Resistor 4-band color code">
          <span className="res-lead" />
          <span className="res-body">
            {bands.map((col, i) => (
              <i key={i} style={{ background: col }} />
            ))}
          </span>
          <span className="res-lead" />
        </div>
        <div className="res-input-row">
          <input
            type="number"
            aria-label="Resistance value"
            min={1}
            max={999}
            step="any"
            value={displayVal}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (Number.isFinite(v) && v > 0) {
                updatePartProps(part.id, { resistanceOhms: Math.min(99_000_000, Math.max(1, v * unit)) }, `Set ${part.id} resistance`);
              }
            }}
          />
          <select
            aria-label="Resistance unit"
            value={unit}
            onChange={(e) => {
              const nextUnit = Number(e.target.value);
              updatePartProps(part.id, { resistanceOhms: Math.min(99_000_000, Math.max(1, displayVal * nextUnit)) }, `Set ${part.id} unit`);
            }}
          >
            <option value={1}>Ω</option>
            <option value={1000}>kΩ</option>
            <option value={1000000}>MΩ</option>
          </select>
        </div>
        <div className="res-presets">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              className={Math.abs(ohms - p) < 0.5 ? "btn ghost res-pill on" : "btn ghost res-pill"}
              onClick={() => updatePartProps(part.id, { resistanceOhms: p }, `Set ${part.id} to ${formatResistance(p)}`)}
            >
              {formatResistance(p)}
            </button>
          ))}
        </div>
        {isLive && diag && (
          <dl className="insp-kv-list" style={{ marginTop: 8 }}>
            <div className="insp-kv"><dt>Current</dt><dd className="mono">{(diag.currentMa ?? 0).toFixed(2)} mA</dd></div>
            <div className="insp-kv"><dt>Voltage drop</dt><dd className="mono">{(diag.voltageDropV ?? 0).toFixed(2)} V</dd></div>
            <div className="insp-kv"><dt>Power</dt><dd className="mono">{(diag.powerMw ?? 0).toFixed(1)} mW</dd></div>
          </dl>
        )}
      </section>
    );
  }

  if (part.kind === "capacitor") {
    const uf = typeof part.props.capacitanceUf === "number" ? part.props.capacitanceUf : 100;
    const presets = [0.1, 1, 10, 100, 470, 1000];
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-linehead">
          <h4>Capacitance</h4>
          <span className="mono">{formatCapacitance(uf)}</span>
        </div>
        <div className="res-presets">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              className={Math.abs(uf - p) < 0.01 ? "btn ghost res-pill on" : "btn ghost res-pill"}
              onClick={() => updatePartProps(part.id, { capacitanceUf: p }, `Set ${part.id} to ${formatCapacitance(p)}`)}
            >
              {formatCapacitance(p)}
            </button>
          ))}
        </div>
        {isLive && diag && (
          <dl className="insp-kv-list" style={{ marginTop: 8 }}>
            <div className="insp-kv"><dt>Charge</dt><dd className="mono">{(diag.voltageDropV ?? 0).toFixed(2)} V</dd></div>
          </dl>
        )}
      </section>
    );
  }

  if (part.kind === "diode") {
    return (
      <section className="insp-sec insp-sensor-card">
        <h4>Diode 1N4007</h4>
        <dl className="insp-kv-list">
          <div className="insp-kv"><dt>Direction</dt><dd className="mono">Anode → Cathode</dd></div>
          <div className="insp-kv"><dt>Forward Vf</dt><dd className="mono">{Number(part.props.forwardV ?? 0.7).toFixed(1)} V</dd></div>
          {isLive && diag && <div className="insp-kv"><dt>State</dt><dd className="mono">{diag.status}</dd></div>}
        </dl>
      </section>
    );
  }

  if (part.kind === "led") {
    const color = typeof part.props.color === "string" ? part.props.color : "red";
    const ledColors = ["red", "green", "yellow", "blue", "white"] as const;
    const rawBright = typeof st.brightness === "number" ? st.brightness : st.on ? 1 : 0;
    const bright = diag?.brightnessScale !== undefined ? rawBright * diag.brightnessScale : rawBright;
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-linehead">
          <h4>LED color &amp; output</h4>
          <span className={diag?.status === "overcurrent" ? "mono danger-txt" : "mono"}>
            {isLive && diag?.currentMa !== undefined ? `${diag.currentMa.toFixed(1)} mA` : bright > 0.01 ? `${Math.round(bright * 100)}%` : "OFF"}
          </span>
        </div>
        <div className="insp-meter" aria-hidden="true" style={{ marginBottom: 8 }}>
          <span style={{ width: `${Math.round(Math.min(1, bright) * 100)}%` }} />
        </div>
        <div className="res-presets">
          {ledColors.map((c) => (
            <button
              key={c}
              type="button"
              className={color === c ? "btn ghost res-pill on" : "btn ghost res-pill"}
              onClick={() => updatePartProps(part.id, { color: c }, `Set ${part.id} color ${c}`)}
            >
              {c}
            </button>
          ))}
        </div>
        {diag && (
          <dl className="insp-kv-list" style={{ marginTop: 8 }}>
            <div className="insp-kv"><dt>Series R</dt><dd className="mono">{formatResistance(diag.seriesOhms ?? 0)}</dd></div>
            {isLive && <div className="insp-kv"><dt>Status</dt><dd className="mono">{diag.status}</dd></div>}
          </dl>
        )}
      </section>
    );
  }

  if (partDef(part.kind)?.controls || MODULE_CONTROL_KINDS.has(part.kind)) {
    const configure = (key: string, value: number | boolean) => updatePartProps(part.id, { [key]: value });
    return <BasicPartControls part={part} st={st} isLive={isLive} overrideOn={overrideOn}
      onToggleOverride={onToggleOverride} onConfig={configure}
      onInput={(key, value) => isLive ? partInput(part.id, key, value) : configure(key, value)} />;
  }

  if (part.kind === "potentiometer") {
    const pos = readNum(st, part.props, "position", 0.5);
    const volts = pos * 5;
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-minirow">
          <PartThumb kind="potentiometer" size={22} />
          <b>Position</b>
        </div>
        <div className="insp-sens-val">
          <strong>{volts.toFixed(2)}</strong>
          <span>V</span>
          <small className="insp-sens-extra">{Math.round(pos * 100)}%</small>
        </div>
        {isLive && (
          <label className="insp-override">
            <span>Manual override</span>
            <input type="checkbox" checked={overrideOn} onChange={(e) => onToggleOverride(e.target.checked)} />
          </label>
        )}
        <RangeSlider
          ariaLabel="Potentiometer position"
          min={0}
          max={1}
          step={0.01}
          value={pos}
          valueText={`${volts.toFixed(2)} volts`}
          disabled={isLive && !overrideOn}
          onChange={(v) => partInput(part.id, "position", v)}
        />
      </section>
    );
  }

  if (part.kind === "push-button") {
    const pressed = Boolean(st.pressed);
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-minirow">
          <PartThumb kind="push-button" size={22} />
          <b>Press</b>
        </div>
        <div className="insp-sens-val">
          <strong>{pressed ? "Pressed" : "Released"}</strong>
        </div>
        <button
          type="button"
          className={pressed ? "btn primary wide" : "btn wide"}
          onPointerDown={() => partInput(part.id, "pressed", true)}
          onPointerUp={() => partInput(part.id, "pressed", false)}
          onPointerLeave={() => pressed && partInput(part.id, "pressed", false)}
        >
          Hold to press
        </button>
      </section>
    );
  }

  if (part.kind === "hx711-load-cell") {
    const grams = readNum(st, part.props, "massGrams", 0);
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-minirow">
          <PartThumb kind="hx711-load-cell" size={22} />
          <b>Weight</b>
        </div>
        <div className="insp-sens-val">
          <strong>{Math.round(grams)}</strong>
          <span>g</span>
        </div>
        {isLive && (
          <label className="insp-override">
            <span>Manual override</span>
            <input type="checkbox" checked={overrideOn} onChange={(e) => onToggleOverride(e.target.checked)} />
          </label>
        )}
        <RangeSlider
          ariaLabel="Load on the plate"
          min={0}
          max={500}
          step={1}
          value={grams}
          valueText={`${Math.round(grams)} grams`}
          disabled={isLive && !overrideOn}
          onChange={(v) => partInput(part.id, "massGrams", v)}
        />
      </section>
    );
  }

  if (part.kind === "fsr") {
    const force = readNum(st, part.props, "forceN", 0);
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-minirow">
          <PartThumb kind="fsr" size={22} />
          <b>Force</b>
        </div>
        <div className="insp-sens-val">
          <strong>{force.toFixed(2)}</strong>
          <span>N</span>
        </div>
        {isLive && (
          <label className="insp-override">
            <span>Manual override</span>
            <input type="checkbox" checked={overrideOn} onChange={(e) => onToggleOverride(e.target.checked)} />
          </label>
        )}
        <RangeSlider
          ariaLabel="Force"
          min={0}
          max={10}
          step={0.01}
          value={force}
          valueText={`${force.toFixed(2)} newtons`}
          disabled={isLive && !overrideOn}
          onChange={(v) => partInput(part.id, "forceN", v)}
        />
      </section>
    );
  }

  if (part.kind === "hc-sr04") {
    const dist = readNum(st, part.props, "distanceCm", 20);
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-minirow">
          <PartThumb kind="hc-sr04" size={22} />
          <b>Distance</b>
        </div>
        <div className="insp-sens-val">
          <strong>{Math.round(dist)}</strong>
          <span>cm</span>
        </div>
        {isLive && (
          <label className="insp-override">
            <span>Manual override</span>
            <input type="checkbox" checked={overrideOn} onChange={(e) => onToggleOverride(e.target.checked)} />
          </label>
        )}
        <RangeSlider
          ariaLabel="Distance"
          min={2}
          max={400}
          step={1}
          value={dist}
          valueText={`${Math.round(dist)} cm`}
          disabled={isLive && !overrideOn}
          onChange={(v) => partInput(part.id, "distanceCm", v)}
        />
      </section>
    );
  }

  if (part.kind === "tcs3200") {
    return (
      <ColorControl
        partId={part.id}
        st={st}
        props={part.props}
        isLive={isLive}
        overrideOn={overrideOn}
        onToggleOverride={onToggleOverride}
      />
    );
  }

  if (part.kind === "servo") {
    const angle = readNum(st, part.props, "angle", typeof part.props.initialAngle === "number" ? part.props.initialAngle : 90);
    const pct = Math.max(0, Math.min(100, (angle / 180) * 100));
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-minirow">
          <PartThumb kind="servo" size={22} />
          <b>Gate angle</b>
        </div>
        <div className="insp-sens-val">
          <strong>{Math.round(angle)}</strong>
          <span>°</span>
        </div>
        <div className="insp-meter" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
      </section>
    );
  }

  if (part.kind === "dc-motor") {
    const rpm = typeof st.rpm === "number" ? Math.round(st.rpm) : 0;
    return (
      <section className="insp-sec insp-sensor-card">
        <h4>Motor speed</h4>
        <div className="insp-sens-val"><strong>{rpm}</strong><span>RPM</span></div>
        <p className="insp-help">{st.direction ? String(st.direction) : "EN for PWM. Wire IN1 and IN2 for direction control."}</p>
      </section>
    );
  }

  if (part.kind === "ssd1306") {
    const raw = part.props.address;
    const address = raw === 61 || raw === "61" || String(raw).toLowerCase() === "0x3d" ? "0x3D" : "0x3C";
    return (
      <section className="insp-sec insp-sensor-card">
        <h4>OLED display</h4>
        <OledFrame state={st} />
        <label>
          I2C address{" "}
          <select aria-label="OLED I2C address" value={address} disabled={isLive}
            onChange={(event) => updatePartProps(part.id, { address: event.target.value })}>
            <option value="0x3C">0x3C</option>
            <option value="0x3D">0x3D</option>
          </select>
        </label>
      </section>
    );
  }

  if (part.kind === "lcd-i2c") {
    const configured = part.props.address ?? part.props.i2cAddress;
    const address = configured === 63 || String(configured).toLowerCase() === "0x3f" || configured === "63" ? "0x3F" : "0x27";
    const rows = part.props.rows === 4 ? 4 : 2;
    const cols = part.props.cols === 20 ? 20 : 16;
    const text = typeof st.text === "string" ? st.text : Array(rows).fill(" ".repeat(cols)).join("\n");
    return (
      <section className="insp-sec insp-sensor-card">
        <h4>LCD display</h4>
        <pre aria-label="LCD text" className={st.backlight ? "insp-lcd lit" : "insp-lcd"}>{text}</pre>
        <label>
          I2C address{" "}
          <select aria-label="I2C address" value={address} disabled={isLive}
            onChange={(event) => updatePartProps(part.id, { address: event.target.value })}>
            <option value="0x27">0x27</option>
            <option value="0x3F">0x3F</option>
          </select>
        </label>
      </section>
    );
  }

  if (part.kind === "solenoid-mosfet") {
    const on = Boolean(st.energized || st.extended);
    return (
      <section className="insp-sec insp-sensor-card">
        <div className="insp-minirow">
          <PartThumb kind="solenoid-mosfet" size={22} />
          <b>Actuator</b>
        </div>
        <div className="insp-sens-val">
          <strong>{on ? "Energised" : "Idle"}</strong>
        </div>
      </section>
    );
  }

  return null;
}


// [Diubah oleh Codex - 2026-11-29] Kontrol langsung sensor Fase 2 dan status aktuator.
function BasicPartControls({ part, st, isLive, overrideOn, onToggleOverride, onInput, onConfig }: {
  part: PartInstance;
  st: Record<string, number | boolean | string>;
  isLive: boolean;
  overrideOn: boolean;
  onToggleOverride: (value: boolean) => void;
  onInput: (key: string, value: number | boolean) => void;
  onConfig: (key: string, value: number | boolean) => void;
}) {
  const def = partDef(part.kind);
  const spec = BASIC_INPUTS[part.kind];
  const updatePartProps = useStudio((state) => state.updatePartProps);
  const epoch = part.props.epochSeconds;
  const initialTime = new Date(
    (typeof epoch === "number" && Number.isFinite(epoch) && epoch >= 946684800 && epoch < 7258118400 ? epoch : RTC_DEFAULT_EPOCH) * 1000,
  ).toISOString();
  const i2cAddressChoices = part.kind === "bmp280" ? ["0x76", "0x77"]
    : part.kind === "mpu6050" ? ["0x68", "0x69"] : null;
  const locked = isLive && !overrideOn;
  if (def?.controls) {
    return (
      <section className="insp-sec insp-sensor-card">
        <h4>{def.label}</h4>
        {isLive && <label className="insp-override">
          <span>Manual override</span>
          <input type="checkbox" checked={overrideOn} onChange={(event) => onToggleOverride(event.target.checked)} />
        </label>}
        {part.kind === "ds3231" && (
          <>
            <div className="insp-sens-val">
              <strong>{typeof st.dateTime === "string" && isLive ? st.dateTime.slice(11, 19) : initialTime.slice(11, 19)}</strong><span>UTC</span>
            </div>
            <label className="insp-override">
              <span>Initial time (UTC)</span>
              <input type="datetime-local" aria-label="Initial time (UTC)" disabled={isLive}
                min="2000-01-01T00:00:00" max="2199-12-31T23:59:59" step={1} value={initialTime.slice(0, 19)}
                onChange={(event) => {
                  const epoch = Date.parse(event.target.value + "Z") / 1000;
                  if (Number.isFinite(epoch)) onConfig("epochSeconds", epoch);
                }} />
            </label>
          </>
        )}
        {i2cAddressChoices && (
          <label className="insp-override">
            <span>I2C address</span>
            <select aria-label="Sensor I2C address" disabled={isLive}
              value={Number(part.props.address) === Number(i2cAddressChoices[1]) ? i2cAddressChoices[1] : i2cAddressChoices[0]}
              onChange={(event) => updatePartProps(part.id, { address: event.target.value })}>
              {i2cAddressChoices.map((address) => <option key={address} value={address}>{address}</option>)}
            </select>
          </label>
        )}
        {part.kind === "ds18b20" && isLive && typeof st.lastReadingC === "number" && (
          <p className="insp-help">{st.converting ? "Converting" : "Last reading"} · {st.lastReadingC} °C</p>
        )}
        {def.controls.map((control) => {
          const current = (isLive ? st[control.key] : undefined) ?? part.props[control.key] ?? control.initial;
          if (!("unit" in control)) return (
            <label className="insp-override" key={control.key}>
              <span>{control.label}</span>
              <input type="checkbox" checked={Boolean(current)} disabled={locked}
                onChange={(event) => onInput(control.key, event.target.checked)} />
            </label>
          );
          const value = typeof current === "number" && Number.isFinite(current)
            ? Math.min(control.max, Math.max(control.min, current)) : control.initial;
          return (
            <div key={control.key}>
              <div className="insp-override"><span>{control.label}</span><strong>{value} {control.unit}</strong></div>
              <RangeSlider ariaLabel={control.label} min={control.min} max={control.max} step={control.step}
                value={value} valueText={`${value} ${control.unit}`}
                disabled={locked && !(part.kind === "bmp280" && control.key === "temperatureC")}
                onChange={(next) => onInput(control.key, next)} />
            </div>
          );
        })}
        {spec?.analog.length === 1 && spec.digital && (
          <label className="insp-override">
            <span>Digital threshold</span>
            <input type="number" aria-label="Digital threshold" disabled={isLive}
              value={Number(part.props.threshold ?? spec.digital.threshold)}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                if (Number.isFinite(value)) onConfig("threshold", value);
              }} />
          </label>
        )}
      </section>
    );
  }

  if (part.kind === "tm1637") return (
    <section className="insp-sec insp-sensor-card">
      <h4>Display brightness</h4>
      <div className="insp-sens-val"><strong>{st.displayOn ? `${st.brightness ?? 0} / 7` : "Off"}</strong></div>
    </section>
  );

  if (part.kind === "ws2812") {
    const count = Math.max(1, Math.min(WS2812_MAX_PIXELS, Math.round(Number(part.props.pixels ?? 8)) || 8));
    const colors = typeof st.colors === "string" ? st.colors.match(/.{6}/g) ?? [] : [];
    return (
      <section className="insp-sec insp-sensor-card">
        <label className="insp-override">
          <span>Pixels</span>
          <input type="number" aria-label="Pixel count" min={1} max={WS2812_MAX_PIXELS} value={count} disabled={isLive}
            onChange={(event) => {
              const value = event.target.valueAsNumber;
              if (Number.isFinite(value)) onConfig("pixels", Math.max(1, Math.min(WS2812_MAX_PIXELS, Math.round(value))));
            }} />
        </label>
        {colors.length > 0 && <div className="insp-pixel-strip" aria-label="Pixel colors">
          {colors.map((color, i) => <span key={i} title={`Pixel ${i + 1} #${color}`} style={{ background: `#${color}` }} />)}
        </div>}
      </section>
    );
  }

  if (part.kind === "keypad-4x4") {
    const key = Number((isLive ? st.key : undefined) ?? part.props.key ?? 0);
    return (
      <section className="insp-sec insp-sensor-card">
        <h4>Keypad</h4>
        <div className="insp-keypad" role="group" aria-label="Matrix keys">
          {KEYPAD_KEYS.map((symbol, i) => (
            <button key={symbol} type="button" aria-pressed={key === i + 1}
              onClick={() => onInput("key", key === i + 1 ? 0 : i + 1)}>{symbol}</button>
          ))}
        </div>
      </section>
    );
  }

  if (part.kind === "stepper-28byj48") return (
    <section className="insp-sec insp-sensor-card">
      <h4>Shaft angle</h4>
      <div className="insp-sens-val"><strong>{Number(st.angle ?? 0).toFixed(1)}</strong><span>°</span></div>
      <p className="insp-help">{Number(st.position ?? 0)} half-steps · {st.energized ? "Energized" : "Idle"}</p>
    </section>
  );

  if (part.kind === "buzzer") {
    return <BuzzerMonitor key={part.id} frequency={Number(st.frequencyHz ?? 0)} />;
  }

  const configKey = part.kind === "relay" ? "activeLow" : "commonAnode";
  const common = part.pins.common;
  const polarity = part.kind === "relay" ? part.props.activeLow !== false
    : common ? common === "5V" || common === "3V3" : part.props.commonAnode === true;
  const mask = typeof st.segments === "number" ? st.segments : 0;
  const value = part.kind === "seven-segment"
    ? SEGMENTS.filter((_, i) => Boolean(mask & (1 << i))).join(" · ") || "Off"
    : partValue(part, st);
  return (
    <section className="insp-sec insp-sensor-card">
      <h4>{part.kind === "seven-segment" ? "Active segments" : "Output"}</h4>
      <div className="insp-sens-val"><strong>{value}</strong></div>
      <label className="insp-override">
        <span>{part.kind === "relay" ? "Active low" : "Common anode"}</span>
        <input type="checkbox" checked={polarity} disabled={isLive || Boolean(common)}
          onChange={(event) => onConfig(configKey, event.target.checked)} />
      </label>
    </section>
  );
}

// [Diubah oleh Codex - 2026-11-29] Audio WebAudio opsional untuk buzzer yang dipilih.
function BuzzerMonitor({ frequency }: { frequency: number }) {
  const [audible, setAudible] = useState(false);
  const running = useStudio((state) => state.sim.state === "running");
  const audio = useRef<{ context: AudioContext; oscillator: OscillatorNode; gain: GainNode } | null>(null);

  useEffect(() => {
    const monitor = audio.current;
    if (!monitor) return;
    const now = monitor.context.currentTime;
    const active = running && audible && frequency > 0;
    monitor.oscillator.frequency.setValueAtTime(Math.min(20_000, Math.max(1, frequency)), now);
    monitor.gain.gain.setTargetAtTime(active ? 0.035 : 0, now, 0.008);
  }, [audible, frequency, running]);

  useEffect(() => () => {
    const monitor = audio.current;
    if (!monitor) return;
    audio.current = null;
    monitor.oscillator.stop();
    void monitor.context.close().catch(() => {});
  }, []);

  async function toggle(on: boolean) {
    if (!on) {
      setAudible(false);
      return;
    }
    try {
      if (!audio.current) {
        const context = new AudioContext();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "square";
        gain.gain.value = 0;
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        audio.current = { context, oscillator, gain };
      }
      await audio.current.context.resume();
      setAudible(true);
    } catch {
      setAudible(false);
    }
  }

  return (
    <section className="insp-sec insp-sensor-card">
      <h4>Tone frequency</h4>
      <div className="insp-sens-val"><strong>{frequency}</strong><span>Hz</span></div>
      {typeof AudioContext !== "undefined" && <label className="insp-override">
        <span>Monitor tone</span>
        <input type="checkbox" checked={audible} onChange={(event) => void toggle(event.target.checked)} />
      </label>}
    </section>
  );
}

function LiveOverviewList(props: {
  parts: PartInstance[];
  states: Record<string, Record<string, number | boolean | string>>;
  simState: string;
  isOverrideEnabled: (p: PartInstance) => boolean;
  toggleOverride: (p: PartInstance, c: boolean) => void;
  onPick: (id: string) => void;
}) {
  const active = props.parts.filter((p) => p.kind !== "arduino-uno" && LIVE_KINDS.has(p.kind));
  return (
    <>
      <section className="insp-sec">
        <div className="insp-linehead">
          <h4>Sensor readings</h4>
          <span className={`insp-live-pill ${props.simState === "paused" ? "paused" : ""}`}>
            <i />
            {props.simState === "running" ? "Live" : "Paused"}
          </span>
        </div>
        <p className="insp-help">Override an input to test the sorting response.</p>
      </section>
      {active.map((p) => (
        <div key={p.id} className="insp-sec insp-sensor-card">
          <CompactLiveRow
            part={p}
            st={props.states[p.id] ?? {}}
            overrideOn={props.isOverrideEnabled(p)}
            onToggleOverride={(c) => props.toggleOverride(p, c)}
            onSelect={() => props.onPick(p.id)}
          />
        </div>
      ))}
    </>
  );
}

function CompactLiveRow(props: {
  part: PartInstance;
  st: Record<string, number | boolean | string>;
  overrideOn: boolean;
  onToggleOverride: (checked: boolean) => void;
  onSelect: () => void;
}) {
  const { part, st, overrideOn, onToggleOverride, onSelect } = props;
  const partInput = useStudio((s) => s.partInput);

  if (part.kind === "hx711-load-cell") {
    const grams = readNum(st, part.props, "massGrams", 0);
    return (
      <div className="insp-compact-sensor">
        <button type="button" className="insp-minirow-btn" onClick={onSelect}>
          <PartThumb kind="hx711-load-cell" size={22} />
          <b>Weight</b>
          <span className="muted mono small">{part.id}</span>
        </button>
        <div className="insp-sens-val">
          <strong>{Math.round(grams)}</strong>
          <span>g</span>
        </div>
        <label className="insp-override">
          <span>Manual override</span>
          <input type="checkbox" checked={overrideOn} onChange={(e) => onToggleOverride(e.target.checked)} />
        </label>
        <RangeSlider
          ariaLabel={`${part.id} weight override`}
          min={0}
          max={500}
          step={1}
          value={grams}
          valueText={`${Math.round(grams)} grams`}
          disabled={!overrideOn}
          onChange={(v) => partInput(part.id, "massGrams", v)}
        />
      </div>
    );
  }

  if (part.kind === "tcs3200") {
    const r = Math.round(readNum(st, part.props, "r", 0));
    const g = Math.round(readNum(st, part.props, "g", 0));
    const b = Math.round(readNum(st, part.props, "b", 0));
    return (
      <div className="insp-compact-sensor">
        <button type="button" className="insp-minirow-btn" onClick={onSelect}>
          <PartThumb kind="tcs3200" size={22} />
          <b>Color · red</b>
          <span className="insp-color-dot" style={{ background: `rgb(${r},${g},${b})` }} />
        </button>
        <div className="insp-sens-val">
          <strong>{r}</strong>
          <span>/ 255</span>
        </div>
        <label className="insp-override">
          <span>Manual override</span>
          <input type="checkbox" checked={overrideOn} onChange={(e) => onToggleOverride(e.target.checked)} />
        </label>
        <RangeSlider
          ariaLabel={`${part.id} red channel override`}
          min={0}
          max={255}
          step={1}
          value={r}
          valueText={`Red ${r} of 255`}
          disabled={!overrideOn}
          onChange={(v) => partInput(part.id, "r", v)}
        />
      </div>
    );
  }

  if (part.kind === "servo") {
    const angle = readNum(st, part.props, "angle", 90);
    return (
      <div className="insp-compact-sensor">
        <button type="button" className="insp-minirow-btn" onClick={onSelect}>
          <PartThumb kind="servo" size={22} />
          <b>Gate angle</b>
          <span className="muted mono small">{part.id}</span>
        </button>
        <div className="insp-sens-val">
          <strong>{Math.round(angle)}</strong>
          <span>°</span>
        </div>
        <div className="insp-meter" aria-hidden="true">
          <span style={{ width: `${Math.max(0, Math.min(100, (angle / 180) * 100))}%` }} />
        </div>
      </div>
    );
  }

  const label = partDef(part.kind)?.label ?? part.id;
  let display = "—";
  let unit = "";
  if (part.kind === "potentiometer") {
    display = (readNum(st, part.props, "position", 0.5) * 5).toFixed(2);
    unit = "V";
  } else if (part.kind === "fsr") {
    display = readNum(st, part.props, "forceN", 0).toFixed(2);
    unit = "N";
  } else if (part.kind === "hc-sr04") {
    display = String(Math.round(readNum(st, part.props, "distanceCm", 20)));
    unit = "cm";
  } else if (part.kind === "led") {
    const b = typeof st.brightness === "number" ? st.brightness : st.on ? 1 : 0;
    display = b > 0.01 ? `${Math.round(b * 100)}%` : "OFF";
  } else if (part.kind === "dc-motor") {
    display = typeof st.rpm === "number" ? String(Math.round(st.rpm)) : "—";
    unit = "RPM";
  } else if (part.kind === "ssd1306") {
    display = st.displayOn ? String(st.address ?? "On") : "Off";
  } else if (part.kind === "lcd-i2c") {
    display = typeof st.line0 === "string" ? st.line0.trim() : "—";
  } else if (part.kind === "solenoid-mosfet") {
    display = st.energized || st.extended ? "ON" : "OFF";
  } else if (partDef(part.kind)?.controls || MODULE_CONTROL_KINDS.has(part.kind)) {
    display = partValue(part, st) || "—";
  }
  return (
    <div className="insp-compact-sensor">
      <button type="button" className="insp-minirow-btn" onClick={onSelect}>
        <PartThumb kind={part.kind === "arduino-uno" ? "uno" : part.kind} size={22} />
        <b>{label}</b>
        <span className="muted mono small">{part.id}</span>
      </button>
      <div className="insp-sens-val">
        <strong>{display}</strong>
        {unit && <span>{unit}</span>}
      </div>
    </div>
  );
}

/** Native range slider styled cross-browser with synced CSS custom properties for active fill. */
function RangeSlider(props: {
  ariaLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  valueText?: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const style = {
    "--attr-min": props.min,
    "--attr-max": props.max,
    "--control-value": props.value,
  } as CSSProperties;
  return (
    <input
      type="range"
      className="insp-range"
      aria-label={props.ariaLabel}
      aria-valuetext={props.valueText}
      min={props.min}
      max={props.max}
      step={props.step}
      value={props.value}
      disabled={props.disabled}
      style={style}
      onChange={(e) => props.onChange(Number(e.target.value))}
    />
  );
}

function PinsEditor({ part }: { part: PartInstance }) {
  const connectPin = useStudio((s) => s.connectPin);
  const disconnectPin = useStudio((s) => s.disconnectPin);
  const removePart = useStudio((s) => s.removePart);
  if (part.kind === "arduino-uno") return null;
  return (
    <section className="insp-sec">
      <h4>
        <Icon name="pin" size={14} />
        <span>Pins</span>
      </h4>
      <div className="insp-pin-list">
        {partPins(part).map((pin) => (
          <label key={pin.name} className="insp-field">
            <span className="insp-pin-label">
              {pin.name}
              {pin.required ? " *" : ""}
              <small className="muted"> {pin.type}</small>
            </span>
            <select
              aria-label={`${part.id} ${pin.name} pin`}
              value={part.pins[pin.name] ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                if (v) connectPin(part.id, pin.name, v as BoardPin);
                else disconnectPin(part.id, pin.name);
              }}
            >
              <option value="">— not wired —</option>
              {compatibleBoardPins(pin.type).map((b) => (
                <option key={b} value={b}>{b}{PWM_PINS.has(b) ? " ~" : ""}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <button type="button" className="btn danger-outline wide insp-remove-btn" onClick={() => removePart(part.id)}>
        Remove {part.id}
      </button>
    </section>
  );
}

function ColorControl(props: {
  partId: string;
  st: Record<string, number | boolean | string>;
  props: Record<string, unknown>;
  isLive: boolean;
  overrideOn: boolean;
  onToggleOverride: (checked: boolean) => void;
}) {
  const partInput = useStudio((s) => s.partInput);
  const r = Math.round(readNum(props.st, props.props, "r", 0));
  const g = Math.round(readNum(props.st, props.props, "g", 0));
  const b = Math.round(readNum(props.st, props.props, "b", 0));
  const set = (rgb: [number, number, number]) => {
    partInput(props.partId, "r", rgb[0]);
    partInput(props.partId, "g", rgb[1]);
    partInput(props.partId, "b", rgb[2]);
  };
  const hex = "#" + [r, g, b].map((x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, "0")).join("");
  const locked = props.isLive && !props.overrideOn;

  return (
    <section className="insp-sec insp-sensor-card">
      <div className="insp-minirow">
        <PartThumb kind="tcs3200" size={22} />
        <b>Color · red</b>
        <span className="insp-color-dot" style={{ background: hex }} title={`RGB ${r}, ${g}, ${b}`} />
      </div>
      <div className="insp-sens-val">
        <strong>{r}</strong>
        <span>/ 255</span>
        <small className="insp-sens-extra">RGB {r}, {g}, {b}</small>
      </div>
      {props.isLive && (
        <label className="insp-override">
          <span>Manual override</span>
          <input type="checkbox" checked={props.overrideOn} onChange={(e) => props.onToggleOverride(e.target.checked)} />
        </label>
      )}
      <RangeSlider
        ariaLabel="Red channel"
        min={0}
        max={255}
        step={1}
        value={r}
        valueText={`Red ${r} of 255`}
        disabled={locked}
        onChange={(v) => partInput(props.partId, "r", v)}
      />
      <div className="insp-swatches">
        {SWATCHES.map((s) => (
          <button
            key={s.name}
            type="button"
            className="swatch"
            title={s.name}
            aria-label={s.name}
            disabled={locked}
            style={{ background: `rgb(${s.rgb.join(",")})` }}
            onClick={() => set(s.rgb)}
          />
        ))}
        <input
          type="color"
          value={hex}
          disabled={locked}
          aria-label="Custom colour"
          onChange={(e) => {
            const v = e.target.value;
            set([parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)]);
          }}
        />
      </div>
    </section>
  );
}

const DOMAIN_ICON: Record<HistoryDomain | "project", IconName> = {
  project: "folder",
  world: "cube",
  design: "layers",
  circuit: "circuit",
  sketch: "code",
  assistant: "assistant",
};

const DOMAIN_LABEL: Record<HistoryDomain | "project", string> = {
  project: "Project",
  world: "World",
  design: "Design",
  circuit: "Circuit",
  sketch: "Sketch",
  assistant: "Assistant",
};

function WireInspector({ wireId }: { wireId: string }) {
  const doc = useStudio((s) => s.doc);
  const updateWire = useStudio((s) => s.updateWire);
  const removeWire = useStudio((s) => s.removeWire);
  const tidyWires = useStudio((s) => s.tidyWires);
  const setSelectedWire = useStudio((s) => s.setSelectedWire);
  const wire = effectiveWires(doc).find((w) => w.id === wireId);

  if (!wire) {
    return (
      <div className="insp-shell">
        <PanelHead title="Wire" icon="wire" />
        <div className="insp-scroll">
          <div className="insp-sec">
            <p className="insp-help">Wire no longer exists.</p>
          </div>
        </div>
      </div>
    );
  }

  const bends = wire.waypoints?.length ?? 0;

  return (
    <div className="insp-shell">
      <PanelHead title="Wire" icon="wire" />
      <div className="insp-scroll">
        <section className="insp-sec">
          <div className="insp-linehead">
            <h4>Connection</h4>
            <span className="insp-tag">{bends > 0 ? `Bebas (${bends} bend)` : "Auto rapi"}</span>
          </div>
          <dl className="insp-kv-list">
            <div className="insp-kv"><dt>From</dt><dd className="mono">{wire.from}</dd></div>
            <div className="insp-kv"><dt>To</dt><dd className="mono">{wire.to}</dd></div>
          </dl>
        </section>

        <section className="insp-sec">
          <h4>Wire color (keys 1–9)</h4>
          <div className="insp-wire-swatches">
            {TINKERCAD_WIRE_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                className={(wire.color ?? "").toLowerCase() === c.hex.toLowerCase() ? "wire-swatch lg on" : "wire-swatch lg"}
                style={{ background: c.hex }}
                title={`${c.name} (${c.key})`}
                aria-label={`Set wire color ${c.name}`}
                onClick={() => updateWire(wire.id, { color: c.hex }, `Wire color ${c.name}`)}
              />
            ))}
          </div>
        </section>

        <section className="insp-sec">
          <h4>Routing &amp; shape</h4>
          <div className="res-presets">
            <button
              type="button"
              className={!wire.curved ? "btn ghost res-pill on" : "btn ghost res-pill"}
              onClick={() => updateWire(wire.id, { curved: false }, "Wire rounded bends")}
            >
              Siku halus
            </button>
            <button
              type="button"
              className={wire.curved ? "btn ghost res-pill on" : "btn ghost res-pill"}
              onClick={() => updateWire(wire.id, { curved: true }, "Wire smooth curve")}
            >
              Lengkung
            </button>
          </div>
          <p className="muted small" style={{ marginTop: 8 }}>
            Seret titik bulat pada kabel untuk membelokkan bebas, atau klik/seret ikon + untuk menambah belokan baru.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
            {bends > 0 && (
              <button
                type="button"
                className="btn wide"
                onClick={() => updateWire(wire.id, { waypoints: [] }, "Reset wire bends")}
              >
                <Icon name="tidy" size={14} /> Rapikan kabel ini
              </button>
            )}
            <button
              type="button"
              className="btn wide"
              onClick={() => tidyWires()}
            >
              <Icon name="tidy" size={14} /> Rapikan semua kabel
            </button>
            <button
              type="button"
              className="btn danger-outline wide"
              onClick={() => {
                removeWire(wire.id);
                setSelectedWire(null);
              }}
            >
              <Icon name="trash" size={14} /> Delete wire
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function HistoryPanel() {
  const history = useStudio((s) => s.history);
  const jump = useStudio((s) => s.jump);
  const cur = currentId(history);
  const rows = [...history.past, ...history.future];
  return (
    <div className="insp-shell">
      <PanelHead title="History" icon="history" />
      <div className="insp-scroll">
        <section className="insp-sec">
          <div className="insp-linehead">
            <h4>Project history</h4>
            <span className="insp-tag">{rows.length} {rows.length === 1 ? "edit" : "edits"}</span>
          </div>
          <p className="insp-help">Select a step to restore the project to that moment.</p>
        </section>
        <ol className="timeline history">
          <li className={cur === 0 ? "present" : ""}>
            <button
              type="button"
              className={cur === 0 ? "step current" : "step"}
              aria-current={cur === 0 ? "step" : undefined}
              onClick={() => jump(0)}
            >
              <span className="history-marker">
                <Icon name="folder" size={15} />
              </span>
              <span className="history-copy">
                <small>Project{cur === 0 ? " · Current" : ""}</small>
                <b>Opened project</b>
              </span>
            </button>
          </li>
          {rows.map((e) => {
            const isCur = e.id === cur;
            const future = history.future.includes(e);
            const domain = e.command.domain;
            return (
              <li key={e.id} className={isCur ? "present" : future ? "future" : ""}>
                <button
                  type="button"
                  className={isCur ? "step current" : future ? "step future" : "step"}
                  aria-current={isCur ? "step" : undefined}
                  onClick={() => jump(e.id)}
                >
                  <span className="history-marker">
                    <Icon name={DOMAIN_ICON[domain] ?? "file"} size={15} />
                  </span>
                  <span className="history-copy">
                    <small>{DOMAIN_LABEL[domain] ?? domain}{isCur ? " · Current" : ""}</small>
                    <b>{e.command.label}</b>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
