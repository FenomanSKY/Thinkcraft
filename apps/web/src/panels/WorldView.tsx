// [Diubah oleh Gemini - 2026-12-12] Integrasi Clean Simulation View (mode presentasi tanpa dasbor, kamera bebas, follow objek, toggle grid/overlay, snapshot PNG, dan CleanSimOverlay).
// [Diubah oleh Gemini - 2026-12-07] Tambah kontrol tombol Magnet snap/align ala Tinkercad (toggle M, Drop D, & worldBus magnetSnap).
// [Diubah oleh Gemini - 2026-12-06] Sinkronisasi overlay 3D sensor/connector/hubungan, kontrol filter overlay di toolbar, dan penyesuaian visual langsung (adjust).
// [Diubah oleh Codex - 2026-11-30] Hubungkan fisika dan sensor ke timeline worker di luar pembaruan React.
// [Diubah oleh Codex - 2026-11-30] Hubungkan input substep per binding dan bersihkan override visual yang terlepas.
// [Diubah oleh Codex - 2026-11-30] Paparkan snapshot dunia aktif melalui window.__thinkcraftWorld khusus DEV.
// [Diubah oleh Codex - 2026-11-29] Override motor/relay aktif sejak awal dan dibersihkan saat binding berubah
// [Diubah oleh Codex - 2026-11-29] Peralatan bentuk, penempatan dari Library, dan penguncian saat simulasi.
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_OVERLAY_OPTIONS,
  PARAMETRIC_SHAPE_KINDS,
  SHAPE_DISPLAY_NAMES,
  createWorld,
  type AlignMode,
  type AxisName,
  type CameraMode,
  type ParametricShapeKind,
  type ProjectionMode,
  type SceneDoc,
  type SensorEvent,
  type SnapStepMm,
  type TransformTool,
  type VisualAdjustEvent,
  type WorldController,
  type WorldMode,
  type WorldOverlayOptions,
} from "@rakit/world3d";
import { getSimTimelineSnapshot, subscribeSimTimeline, useStudio } from "../store/store";
import { bindingForSensor, bindingStates, sensorInputs, sensorSubscriptions } from "../world/bindings";
import { PhysicsTimeline, simOwnsWorld, type PartStates } from "../world/physicsTimeline";
import { buildWorldOverlays } from "../world/visualOverlays";
import { Icon, type IconName } from "../components/Icon";
import { worldBus } from "../world/bus";
import { SHAPE_DRAG_TYPE, shapePalette, type PaletteShape } from "./Library";
import { CleanSimOverlay } from "./CleanSimOverlay";

declare global {
  interface Window {
    __thinkcraftWorld?: {
      bodies: WorldController["physicsBodies"];
      camera: WorldController["getCameraSnapshot"];
    };
  }
}

const SNAPS: SnapStepMm[] = [0.5, 1, 2, 5, 10];
const IMPORT_ACCEPT = ".stl,.obj,.3mf";
const AXES = ["x", "y", "z"] as const;
const ALIGN_MODES = ["min", "center", "max"] as const;

function parsePaletteShape(data: string): PaletteShape | null {
  try {
    const value = JSON.parse(data) as PaletteShape | null;
    return value && PARAMETRIC_SHAPE_KINDS.includes(value.kind) &&
      (value.role === "solid" || value.role === "hole") ? value : null;
  } catch {
    return null;
  }
}

/**
 * The 3D viewport (World = simulation view, Design = Solid/Hole modeling).
 * Every edit the world makes arrives as a WorldCommand and goes through the global undo history;
 * undo/redo/open push the store's scene back into the world. Simulation state reaches the world
 * only as runtime overrides via project bindings (never saved, never undoable).
 * In World mode, Rapier physics runs while the simulation runs: tomatoes roll, the kinematic parts
 * follow their bindings, and physics sensors ("sensor:<input>" bindings) feed the simulated parts.
 */
export function WorldView({ mode }: { mode: WorldMode }) {
  const host = useRef<HTMLDivElement>(null);
  const worldRef = useRef<WorldController | null>(null);
  const lastScene = useRef<SceneDoc | null>(null);
  const timelineRef = useRef<PhysicsTimeline | null>(null);
  const activeWrites = useRef(new Set<string>());
  const latestReadings = useRef(new Map<string, SensorEvent>());
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const simState = useStudio((s) => s.sim.state);
  const editingDisabled = simOwnsWorld(simState);
  const fileInput = useRef<HTMLInputElement>(null);
  const [tool, setTool] = useState<TransformTool>("translate");
  const [camera, setCamera] = useState<CameraMode>("orbit");
  const [cameraSpeed, setCameraSpeed] = useState(1);
  const [projection, setProjection] = useState<ProjectionMode>("perspective");
  const [shape, setShape] = useState<ParametricShapeKind>("box");
  const [error, setError] = useState<string | null>(null);
  const [magnetEnabled, setMagnetEnabled] = useState(true);
  const [gridVisible, setGridVisible] = useState(true);
  const [followObjectId, setFollowObjectId] = useState<string | null>(null);
  const [followPickMode, setFollowPickMode] = useState(false);
  const [editMenu, setEditMenu] = useState(false);
  const [overlayMenu, setOverlayMenu] = useState(false);
  const [overlayOpts, setOverlayOpts] = useState<WorldOverlayOptions>(() => ({
    ...DEFAULT_OVERLAY_OPTIONS,
    links: mode === "world",
  }));
  const overlayOptsRef = useRef(overlayOpts);
  overlayOptsRef.current = overlayOpts;

  const scene = useStudio((s) => s.doc.scene);
  const snap = scene.gridSnapMm ?? 1;
  const theme = useStudio((s) => s.ui.theme);
  const cleanSim = useStudio((s) => s.ui.cleanSim && s.ui.screen === "workbench");
  const isCleanWorld = cleanSim && mode === "world";
  const cleanWorldRef = useRef(isCleanWorld);
  cleanWorldRef.current = isCleanWorld;
  const followPickRef = useRef(followPickMode);
  followPickRef.current = followPickMode;
  const selection = useStudio((s) => s.worldSelection);

  // Create / dispose the world.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const world = createWorld(el, { mode, units: "mm", snapMm: snap, magnet: true });
    worldRef.current = world;
    activeWrites.current.clear();
    latestReadings.current.clear();
    if (import.meta.env.DEV && mode === "world") {
      window.__thinkcraftWorld = {
        bodies: () => world.physicsBodies(),
        camera: () => world.getCameraSnapshot(),
      };
    }
    const initial = useStudio.getState().doc.scene;
    world.setScene(initial);
    lastScene.current = initial;
    // Fit once the canvas has its real size (the first layout happens after mount).
    const fitId = requestAnimationFrame(() => {
      world.resize();
      if (initial.objects.length) world.fit("all");
    });
    const offs = [
      world.on("command", (cmd) => {
        lastScene.current = useStudio.getState().applyWorldCommand(cmd);
      }),
      world.on("select", (ids) => {
        useStudio.getState().setWorldSelection(ids);
        if (cleanWorldRef.current && followPickRef.current && ids.length > 0) {
          world.setFollowObject(ids[0]!);
          setFollowPickMode(false);
        }
      }),
      world.on("cableSelect", (id) => useStudio.getState().setSelectedCable(id)),
      world.on("cameraChange", (state) => {
        setCamera(state.mode);
        setProjection(state.projection);
        setCameraSpeed(state.speed);
      }),
      world.on("followChange", (id) => setFollowObjectId(id)),
      world.on("magnetChange", (on) => setMagnetEnabled(on)),
      world.on("error", (e) => setError(e.message)),
      world.on("adjust", (ev) => applyVisualAdjust(ev)),
      world.on("sensor", (reading) => {
        if (reading.sensorId === undefined) return;
        const previous = latestReadings.current.get(reading.sensorId);
        latestReadings.current.set(reading.sensorId, reading);
        sendReading(reading, previous);
        syncVisualOverlays(world, latestReadings.current, undefined, undefined, false);
      }),
    ];
    const initialSim = getSimTimelineSnapshot();
    world.setEditingEnabled(!simOwnsWorld(initialSim.state));
    world.setOverlayOptions({ ...overlayOptsRef.current, links: mode === "world" ? overlayOptsRef.current.links : false });
    if (mode === "world") {
      configureSensors(world, latestReadings.current);
      const timeline = new PhysicsTimeline(world, initialSim, (parts, state) => {
        applyBindings(world, activeWrites.current, parts, simOwnsWorld(state));
        syncVisualOverlays(world, latestReadings.current, parts, simOwnsWorld(state), false);
      }, () => {
        latestReadings.current.clear();
        syncVisualOverlays(world, latestReadings.current, undefined, undefined, true);
      });
      timelineRef.current = timeline;
      offs.push(subscribeSimTimeline((batch) => timeline.ingest(batch)));
    } else {
      refreshBindings();
    }
    syncVisualOverlays(world, latestReadings.current);
    const ro = new ResizeObserver(() => world.resize());
    ro.observe(el);
    return () => {
      cancelAnimationFrame(fitId);
      ro.disconnect();
      offs.forEach((off) => off());
      if (import.meta.env.DEV && mode === "world") delete window.__thinkcraftWorld;
      const pending = pendingOverlaySync.get(world);
      if (pending !== undefined) {
        clearTimeout(pending);
        pendingOverlaySync.delete(world);
      }
      world.dispose();
      worldRef.current = null;
      timelineRef.current = null;
      useStudio.getState().setWorldSelection([]);
      useStudio.getState().setSelectedCable(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Undo / redo / project switch: push the store's scene into the world.
  useEffect(() => {
    const world = worldRef.current;
    if (!world || scene === lastScene.current) return;
    world.setScene(scene);
    lastScene.current = scene;
    activeWrites.current.clear();
    latestReadings.current.clear();
    refreshBindings();
    syncVisualOverlays(world, latestReadings.current);
  }, [scene]);

  useEffect(() => {
    worldRef.current?.setOverlayOptions(overlayOpts);
  }, [overlayOpts]);

  useEffect(() => {
    const world = worldRef.current;
    if (!world || mode !== "world") return;
    world.setPresentationMode(isCleanWorld);
    if (!isCleanWorld) {
      setFollowPickMode(false);
      world.setGridVisible(true);
      setGridVisible(true);
    } else {
      setEditMenu(false);
      setOverlayMenu(false);
    }
    const id1 = requestAnimationFrame(() => {
      world.resize();
      requestAnimationFrame(() => world.resize());
    });
    return () => cancelAnimationFrame(id1);
  }, [isCleanWorld, mode]);

  useEffect(() => {
    // Wait a frame so the new theme tokens are applied to the document first.
    const id = requestAnimationFrame(() => worldRef.current?.refreshTheme());
    return () => cancelAnimationFrame(id);
  }, [theme]);

  function refreshBindings() {
    const world = worldRef.current;
    if (!world) return;
    const timeline = timelineRef.current;
    if (timeline) timeline.refresh();
    else {
      const { partStates, sim } = useStudio.getState();
      applyBindings(world, activeWrites.current, partStates, simOwnsWorld(sim.state));
    }
  }

  // Project edits and manual sensor overrides still come from the Studio store.
  useEffect(
    () =>
      useStudio.subscribe((s, prev) => {
        const world = worldRef.current;
        if (!world) return;
        const bindingsChanged = s.doc.file?.bindings !== prev.doc.file?.bindings;
        if (modeRef.current === "world" && (bindingsChanged || s.doc.parts !== prev.doc.parts)) {
          configureSensors(world, latestReadings.current);
        }
        if (bindingsChanged || (!timelineRef.current && (s.partStates !== prev.partStates || s.sim.state !== prev.sim.state))) {
          refreshBindings();
        }
        if (bindingsChanged || s.doc.parts !== prev.doc.parts || s.doc.scene !== prev.doc.scene || s.sim.state !== prev.sim.state || s.partStates !== prev.partStates) {
          const forceSync =
            !simOwnsWorld(s.sim.state) ||
            s.sim.state !== prev.sim.state ||
            bindingsChanged ||
            s.doc.parts !== prev.doc.parts ||
            s.doc.scene !== prev.doc.scene;
          syncVisualOverlays(world, latestReadings.current, undefined, undefined, forceSync);
        }
        if (s.manualOverrides !== prev.manualOverrides) {
          for (const reading of latestReadings.current.values()) {
            const partId = bindingForSensor(s.doc.file?.bindings ?? [], reading)?.partId;
            if (partId && prev.manualOverrides[partId] && !s.manualOverrides[partId]) sendReading(reading);
          }
        }
        if (s.worldSelection !== prev.worldSelection) {
          const cur = world.getSelection();
          const same = cur.length === s.worldSelection.length && cur.every((id, i) => id === s.worldSelection[i]);
          if (!same) world.select(s.worldSelection);
        }
        if (s.selectedCableId !== prev.selectedCableId) {
          if (world.getSelectedCable() !== s.selectedCableId) world.selectCable(s.selectedCableId);
        }
        if (s.partStates !== prev.partStates || s.sim.state !== prev.sim.state) {
          const activePartIds = new Set<string>();
          if (simOwnsWorld(s.sim.state)) {
            for (const [partId, stPart] of Object.entries(s.partStates)) {
              if (
                stPart.energized ||
                stPart.active ||
                stPart.detected ||
                (typeof stPart.rpm === "number" && Math.abs(stPart.rpm) > 1) ||
                (typeof stPart.angle === "number" && Math.abs(stPart.angle) > 1) ||
                (typeof stPart.forceN === "number" && stPart.forceN > 0.2) ||
                (typeof stPart.gasPpm === "number" && stPart.gasPpm >= 1500)
              ) {
                activePartIds.add(partId);
              }
            }
          }
          world.setCableActivity({ activePartIds });
        }
        if (s.sim.state !== prev.sim.state) world.setEditingEnabled(!simOwnsWorld(s.sim.state));
      }),
    [],
  );

  const w = () => worldRef.current;

  useEffect(
    () =>
      worldBus.on((r) => {
        const world = worldRef.current;
        if (!world) return;
        if (r.type === "select") {
          world.select(r.ids);
          if (r.ids.length) world.fit("selection");
        } else if (r.type === "import" && modeRef.current === "design" && !simOwnsWorld(useStudio.getState().sim.state)) {
          fileInput.current?.click();
        } else if (r.type === "dropToSurface") {
          world.dropToSurface(r.ids);
        } else if (r.type === "magnetSnap") {
          world.magnetSnap(r.ids, r.mode);
        } else if (r.type === "selectCable") {
          world.selectCable(r.id);
        } else if (r.type === "autoWireCables") {
          world.autoWireBindings(useStudio.getState().doc.file?.bindings ?? []);
        } else if (r.type === "startCableTool") {
          setTool("cable");
          world.setTool("cable");
        }
      }),
    [],
  );
  useEffect(() => {
    const add = (e: Event) => {
      const { kind, role } = (e as CustomEvent<PaletteShape>).detail;
      if (!simOwnsWorld(useStudio.getState().sim.state)) worldRef.current?.addShape(kind, undefined, { role });
    };
    const duplicate = (e: KeyboardEvent) => {
      const target = e.target;
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "d" ||
        !(target instanceof HTMLElement) || target.closest("input, textarea, select, [contenteditable], .monaco-editor, .blocks-ws")) return;
      const state = useStudio.getState();
      if (simOwnsWorld(state.sim.state) || !state.worldSelection.length || !worldRef.current) return;
      e.preventDefault();
      if (!e.repeat) worldRef.current.duplicate(state.worldSelection);
    };
    shapePalette.addEventListener("add", add);
    window.addEventListener("keydown", duplicate);
    return () => {
      shapePalette.removeEventListener("add", add);
      window.removeEventListener("keydown", duplicate);
    };
  }, []);
  const onImport = async (file: File) => {
    setError(null);
    try {
      const world = w();
      if (!world || editingDisabled) return;
      const data = await file.arrayBuffer();
      if (world !== w()) return;
      await world.importMesh({ fileName: file.name, data, unit: "mm" });
      if (world === w()) world.fit("selection");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const has = selection.length > 0;
  const editable = scene.objects.filter((obj) => selection.includes(obj.id) && !obj.locked);
  const editableIds = editable.map((obj) => obj.id);
  const canChange = !editingDisabled && editable.length > 0;

  const captureCleanSnapshot = () => {
    const dataUrl = w()?.captureSnapshot();
    if (!dataUrl) return;
    const slug = (useStudio.getState().doc.name || "thinkcraft")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "thinkcraft";
    const tSec = Math.round(useStudio.getState().sim.timeMs / 100) / 10;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${slug}-${tSec}s.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const toggleFollow = () => {
    const world = w();
    if (!world) return;
    if (followObjectId) {
      world.setFollowObject(null);
      setFollowPickMode(false);
      return;
    }
    if (followPickMode) {
      setFollowPickMode(false);
      return;
    }
    const sel = world.getSelection();
    if (sel.length > 0) {
      world.setFollowObject(sel[0]!);
      return;
    }
    setFollowPickMode(true);
  };

  const objectCount = scene.objects.length;
  const TOOL_ICON: Record<TransformTool, IconName> = { select: "pointer", translate: "move", rotate: "rotate", cable: "cable" };
  const TOOL_LABEL: Record<TransformTool, string> = { select: "Select", translate: "Move", rotate: "Rotate", cable: "Cable (C)" };

  return (
    <section className={`world world-${mode}`} aria-label={mode === "design" ? "Shape design" : "3D world"}>
      <div className="pane-head">
        <Icon name={mode === "design" ? "layers" : "cube"} />
        <b>{mode === "design" ? "Shape design" : "3D world"}</b>
        <span className="spacer" />
        <span className="mono muted">{objectCount} object{objectCount === 1 ? "" : "s"}{mode === "design" ? " · mm" : ""}</span>
      </div>
      <div className="world-actions" role="toolbar" aria-label="Shape tools">
        <div className="world-action-group">
          <select aria-label="Shape" disabled={editingDisabled} value={shape} onChange={(e) => setShape(e.target.value as ParametricShapeKind)}>
            {PARAMETRIC_SHAPE_KINDS.map((k) => (
              <option key={k} value={k}>{SHAPE_DISPLAY_NAMES[k]}</option>
            ))}
          </select>
          <button className="btn" disabled={editingDisabled} onClick={() => w()?.addShape(shape)}><Icon name="plus" size={14} /> Add</button>
        </div>
        <div className="world-edit-menu" onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setEditMenu(false);
        }} onKeyDown={(e) => {
          if (e.key === "Escape" && editMenu) {
            setEditMenu(false);
            e.currentTarget.querySelector("button")?.focus();
          }
        }}>
          <button type="button" className="btn ghost world-edit-trigger" aria-expanded={editMenu}
            onClick={() => setEditMenu(!editMenu)}>
            <Icon name="sliders" size={14} /> Selection tools
          </button>
          <div className={editMenu ? "world-selection-tools is-open" : "world-selection-tools"}>
            <div className="world-action-group">
              <button className="btn ghost" disabled={!canChange} aria-pressed={editable.length > 0 && editable.every((o) => o.role === "solid")} onClick={() => w()?.setRole(editableIds, "solid")}>Solid</button>
              <button className="btn ghost" disabled={!canChange} aria-pressed={editable.length > 0 && editable.every((o) => o.role === "hole")} onClick={() => w()?.setRole(editableIds, "hole")}>Hole</button>
              <button className="btn ghost" disabled={!canChange || editable.length < 2 || !editable.some((o) => o.role === "solid")} onClick={() => void w()?.group(editableIds)}>Group</button>
              <button className="btn ghost" disabled={!canChange || selection.length !== 1 || editable[0]?.kind !== "group"} onClick={() => w()?.ungroup(editableIds[0]!)}>Ungroup</button>
            </div>
            <div className="world-action-group">
              <button className="btn ghost" disabled={editingDisabled || !has} title="Duplicate (Ctrl+D)" onClick={() => w()?.duplicate(selection)}><Icon name="copy" size={14} /> Duplicate</button>
              <select aria-label="Align" disabled={!canChange || editable.length < 2} value="" onChange={(e) => {
                const [axis, alignMode] = e.target.value.split(":") as [AxisName, AlignMode];
                w()?.align(editableIds, axis, alignMode);
              }}>
                <option value="" disabled>Align</option>
                {AXES.map((axis) => (
                  <optgroup key={axis} label={axis.toUpperCase()}>
                    {ALIGN_MODES.map((edge) => <option key={edge} value={`${axis}:${edge}`}>{axis.toUpperCase()} {edge}</option>)}
                  </optgroup>
                ))}
              </select>
              <select aria-label="Mirror" disabled={!canChange} value="" onChange={(e) => w()?.mirror(editableIds, e.target.value as AxisName)}>
                <option value="" disabled>Mirror</option>
                {AXES.map((axis) => <option key={axis} value={axis}>{axis.toUpperCase()}</option>)}
              </select>
              <input type="color" className="world-color" aria-label="Selection color" title="Selection color"
                disabled={!canChange} value={/^#[\da-f]{6}$/i.test(editable[0]?.color ?? "") ? editable[0]!.color : "#9db7a2"}
                onChange={(e) => w()?.setColor(editableIds, e.target.value)} />
              <button className="icon-btn ghost" title="Delete selection" aria-label="Delete" disabled={!canChange} onClick={() => w()?.remove(editableIds)}><Icon name="trash" /></button>
              {mode === "design" && (
                <button className="icon-btn ghost" aria-label="Import…" title="Import model" disabled={editingDisabled}
                  onClick={() => fileInput.current?.click()}><Icon name="upload" size={14} /></button>
              )}
            </div>
          </div>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept={IMPORT_ACCEPT}
          hidden
          aria-label="Import model file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void onImport(f);
          }}
        />
      </div>
      <div ref={host} className="world-canvas"
        onDragOver={(e) => {
          if (editingDisabled || !e.dataTransfer.types.includes(SHAPE_DRAG_TYPE)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          if (editingDisabled || !e.dataTransfer.types.includes(SHAPE_DRAG_TYPE)) return;
          e.preventDefault();
          const world = w();
          const at = world?.workplanePoint(e.clientX, e.clientY);
          if (world && at) {
            const value = parsePaletteShape(e.dataTransfer.getData(SHAPE_DRAG_TYPE));
            if (value) world.addShape(value.kind, at, { role: value.role });
          }
        }}>
        {editingDisabled && !isCleanWorld && <span className="world-edit-hint" role="status">Stop the simulation to edit</span>}
        {isCleanWorld && (
          <CleanSimOverlay
            cameraMode={camera}
            cameraSpeed={cameraSpeed}
            overlayVisible={overlayOpts.visible}
            gridVisible={gridVisible}
            followObjectId={followObjectId}
            followPickMode={followPickMode}
            onSetCameraMode={(m) => { setCamera(m); w()?.setCameraMode(m); }}
            onViewPreset={(preset) => w()?.viewFrom(preset)}
            onFit={() => w()?.fit("all")}
            onResetCamera={() => w()?.resetCamera()}
            onToggleOverlays={() => setOverlayOpts((o) => ({ ...o, visible: !o.visible }))}
            onToggleGrid={() => {
              setGridVisible((prev) => {
                const next = !prev;
                w()?.setGridVisible(next);
                return next;
              });
            }}
            onToggleFollow={toggleFollow}
            onClearFollow={() => { w()?.setFollowObject(null); setFollowPickMode(false); }}
            onResetPhysics={() => w()?.resetPhysics()}
            onSnapshot={captureCleanSnapshot}
          />
        )}
        {overlayMenu && !isCleanWorld && (
          <div className="world-overlay-popover" role="dialog" aria-label="Visual overlays">
            <div className="world-overlay-head">
              <b>Visual overlays</b>
              <button type="button" className="icon-btn ghost" aria-label="Close overlays menu" onClick={() => setOverlayMenu(false)}>
                <Icon name="close" size={13} />
              </button>
            </div>
            <label>
              <input
                type="checkbox"
                checked={overlayOpts.visible}
                onChange={(e) => setOverlayOpts((o) => ({ ...o, visible: e.target.checked }))}
              />
              <span>Show all overlays</span>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!overlayOpts.visible}
                checked={overlayOpts.sensors}
                onChange={(e) => setOverlayOpts((o) => ({ ...o, sensors: e.target.checked }))}
              />
              <span>Sensors &amp; laser beams</span>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!overlayOpts.visible}
                checked={overlayOpts.connectors}
                onChange={(e) => setOverlayOpts((o) => ({ ...o, connectors: e.target.checked }))}
              />
              <span>Connectors &amp; angles</span>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!overlayOpts.visible}
                checked={overlayOpts.links}
                onChange={(e) => setOverlayOpts((o) => ({ ...o, links: e.target.checked }))}
              />
              <span>Relationship links</span>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!overlayOpts.visible}
                checked={overlayOpts.cables !== false}
                onChange={(e) => setOverlayOpts((o) => ({ ...o, cables: e.target.checked }))}
              />
              <span>3D cables ({scene.cables?.length ?? 0})</span>
            </label>
            <button
              type="button"
              className="btn"
              disabled={editingDisabled}
              style={{ marginTop: 6, width: "100%", justifyContent: "center" }}
              onClick={() => w()?.autoWireBindings(useStudio.getState().doc.file?.bindings ?? [])}
            >
              <Icon name="cable" size={13} /> Auto-wire 3D cables
            </button>
          </div>
        )}
      </div>
      <div className="world-bar">
        <div className="tool-group" role="group" aria-label="Transform tool">
          {(["select", "translate", "rotate", "cable"] as TransformTool[]).map((t) => (
            <button key={t} className={tool === t ? "icon-btn ghost on" : "icon-btn ghost"} aria-pressed={tool === t} aria-label={TOOL_LABEL[t]} title={TOOL_LABEL[t]}
              onClick={() => { setTool(t); w()?.setTool(t); }}>
              <Icon name={TOOL_ICON[t]} />
            </button>
          ))}
        </div>
        <select className="bare" disabled={editingDisabled} aria-label="Snap" title="Snap step" value={snap} onChange={(e) => { const v = Number(e.target.value) as SnapStepMm; w()?.setSnap(v); }}>
          {SNAPS.map((s) => <option key={s} value={s}>{s} mm</option>)}
        </select>
        <button
          type="button"
          className={magnetEnabled ? "btn ghost on" : "btn ghost"}
          disabled={editingDisabled}
          aria-pressed={magnetEnabled}
          aria-label="Magnet"
          title="Magnet snap (M): tempel permukaan, tinggi & tengah objek otomatis (tahan Alt saat drag untuk bebas)"
          onClick={() => {
            const next = !magnetEnabled;
            setMagnetEnabled(next);
            w()?.setMagnetEnabled(next);
          }}
        >
          <Icon name="magnet" size={14} /> <span className="magnet-lbl">Magnet</span>
        </button>
        <button
          type="button"
          className="icon-btn ghost"
          disabled={!canChange}
          aria-label="Drop to surface"
          title="Tempel alas ke permukaan bawah (D)"
          onClick={() => w()?.dropToSurface(editableIds)}
        >
          <Icon name="download" size={14} />
        </button>
        <span className="sep" />
        <div className="tool-group" role="group" aria-label="Camera mode">
          {(["orbit", "fly"] as CameraMode[]).map((c) => (
            <button key={c} className={camera === c ? "icon-btn ghost on" : "icon-btn ghost"} aria-pressed={camera === c} aria-label={c === "orbit" ? "Orbit" : "Fly"}
              title={c === "orbit" ? "Orbit camera" : "Fly camera (WASD)"} onClick={() => { setCamera(c); w()?.setCameraMode(c); }}>
              <Icon name={c === "orbit" ? "orbit" : "fly"} />
            </button>
          ))}
        </div>
        <button className="btn ghost mono proj" title="Perspective / orthographic"
          onClick={() => {
            const p: ProjectionMode = projection === "perspective" ? "orthographic" : "perspective";
            setProjection(p);
            w()?.setProjection(p);
          }}>
          {projection === "perspective" ? "Persp" : "Ortho"}
        </button>
        <span className="spacer" />
        {mode === "world" && (
          <>
            <span className={`physics-chip ${simState === "running" ? "on" : ""}`} aria-label="Physics status" title="Physics runs with the simulation">
              <i /> <span className="chip-txt">Physics {simState === "running" ? "running" : simState === "paused" ? "paused" : "off"}</span>
            </span>
            <button className="icon-btn ghost" title="Reset physics: put every object back where the scene places it" aria-label="Reset physics" onClick={() => w()?.resetPhysics()}>
              <Icon name="reset" />
            </button>
          </>
        )}
        <button
          type="button"
          className={overlayOpts.visible ? "icon-btn ghost on" : "icon-btn ghost"}
          aria-pressed={overlayOpts.visible}
          aria-expanded={overlayMenu}
          aria-label="Visual overlays"
          title="Sensors, connectors & links overlay"
          onClick={() => setOverlayMenu((v) => !v)}
        >
          <Icon name="eye" />
        </button>
        {mode === "world" && (
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Clean simulation view"
            title="Clean simulation view — full viewport without dashboards (Shift+F)"
            onClick={() => useStudio.getState().setUi({ cleanSim: true, cleanSimHudHidden: false })}
          >
            <Icon name="cinema" />
          </button>
        )}
        <button className="icon-btn ghost" title={has ? "Fit selection" : "Fit all"} aria-label="Fit" onClick={() => w()?.fit(has ? "selection" : "all")}><Icon name="target" /></button>
      </div>
      {error && (
        <div className="world-error" role="alert">
          {error} <button className="link" onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}
    </section>
  );
}

function configureSensors(world: WorldController, latest: Map<string, SensorEvent>) {
  const { doc } = useStudio.getState();
  const specs = sensorSubscriptions(doc.file?.bindings ?? [], doc.parts);
  for (const [id, reading] of latest) {
    if (!specs.some((spec) => spec.id === id && spec.objectId === reading.objectId && spec.kind === reading.kind)) latest.delete(id);
  }
  world.setSensors(specs);
}

function sendReading(reading: SensorEvent, previous?: SensorEvent) {
  const st = useStudio.getState();
  const binding = bindingForSensor(st.doc.file?.bindings ?? [], reading);
  if (!binding) return;
  const part = st.doc.parts.find(({ id }) => id === binding.partId);
  if (!part) return;
  const oldInputs = previous ? new Map(sensorInputs(binding, previous, part.kind)) : undefined;
  for (const [key, value] of sensorInputs(binding, reading, part.kind)) {
    if (oldInputs?.get(key) !== value) st.liveInput(binding.partId, key, value);
  }
}

function applyBindings(world: WorldController, active: Set<string>, partStates: PartStates, enabled: boolean) {
  const { doc } = useStudio.getState();
  const states = enabled
    ? bindingStates(doc.file?.bindings ?? [], partStates, doc.scene)
    : new Map();
  for (const id of active) if (!states.has(id)) world.clearObjectState(id);
  active.clear();
  for (const [id, state] of states) {
    world.setObjectState(id, {
      conveyorSpeedMmS: undefined, rotationDeg: undefined, position: undefined, color: undefined, glow: undefined, screen: undefined,
      ...state,
    });
    active.add(id);
  }
}

const pendingOverlaySync = new WeakMap<WorldController, ReturnType<typeof setTimeout>>();

function syncVisualOverlays(
  world: WorldController,
  readings: ReadonlyMap<string, SensorEvent>,
  partStatesOverride?: PartStates,
  simRunningOverride?: boolean,
  force = true,
) {
  const flush = (parts?: PartStates, running?: boolean) => {
    const st = useStudio.getState();
    const { items, links } = buildWorldOverlays({
      scene: st.doc.scene,
      parts: st.doc.parts,
      bindings: st.doc.file?.bindings ?? [],
      partStates: parts ?? st.partStates,
      readings,
      simRunning: running ?? simOwnsWorld(st.sim.state),
    });
    world.setOverlays(items, links);
  };

  const st = useStudio.getState();
  const running = simRunningOverride ?? simOwnsWorld(st.sim.state);
  if (!force && running) {
    // Never steal ms from PhysicsClock's 8 ms substep budget: defer live overlay sync onto a 180 ms timer!
    if (pendingOverlaySync.has(world)) return;
    const timer = setTimeout(() => {
      pendingOverlaySync.delete(world);
      flush();
    }, 180);
    pendingOverlaySync.set(world, timer);
    return;
  }
  const existing = pendingOverlaySync.get(world);
  if (existing !== undefined) {
    clearTimeout(existing);
    pendingOverlaySync.delete(world);
  }
  flush(partStatesOverride, running);
}

function applyVisualAdjust(ev: VisualAdjustEvent) {
  const st = useStudio.getState();
  if (simOwnsWorld(st.sim.state)) return;
  const bindings = st.doc.file?.bindings ?? [];
  if (ev.kind === "binding-angle") {
    const cur = bindings[ev.bindingIndex];
    if (!cur) return;
    st.updateBinding(ev.bindingIndex, { params: { ...cur.params, scale: ev.scale, offset: ev.offset } });
    return;
  }
  if (ev.kind === "binding-stroke") {
    const cur = bindings[ev.bindingIndex];
    if (!cur) return;
    st.updateBinding(ev.bindingIndex, { params: { ...cur.params, scale: ev.scale } });
    return;
  }
  if (ev.kind === "binding-range") {
    const cur = bindings[ev.bindingIndex];
    if (!cur) return;
    st.updateBinding(ev.bindingIndex, { params: { ...cur.params, rangeMm: ev.rangeMm } });
    return;
  }
  if (ev.kind === "binding-axis") {
    const cur = bindings[ev.bindingIndex];
    if (!cur) return;
    st.updateBinding(ev.bindingIndex, { params: { ...cur.params, axis: ev.axis } });
    return;
  }
  const obj = st.doc.scene.objects.find((o) => o.id === ev.objectId);
  if (!obj) return;
  if (ev.kind === "joint-limits") {
    const base = obj.joint ?? { type: "revolute" as const, axis: "z" as const };
    st.updateWorldObject(obj.id, { joint: { ...base, limits: ev.limits } }, `Adjust ${obj.name} connector limits`);
    return;
  }
  if (ev.kind === "joint-pivot") {
    const base = obj.joint ?? { type: "revolute" as const, axis: "z" as const };
    st.updateWorldObject(obj.id, { joint: { ...base, pivot: ev.pivot } }, `Move ${obj.name} connector pivot`);
  }
}
