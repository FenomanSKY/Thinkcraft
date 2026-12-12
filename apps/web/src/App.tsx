// [Diubah oleh Gemini - 2026-12-12] Dukung Clean Simulation View (.clean-sim) tanpa unmount WorldView agar simulasi & fisika 3D tetap hidup mulus saat keluar/masuk view bersih.
// [Diubah oleh Gemini - 2026-11-29] Wire draggable panel splitters and persisted layout sizes into the Workbench shell.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { fetchHealth, type ServerHealth } from "./api/compile";
import { CircuitEditor } from "./panels/CircuitEditor";
import { WorldView } from "./panels/WorldView";
import { Dock } from "./panels/Dock";
import { Header } from "./panels/Header";
import { Home } from "./panels/Home";
import { Inspector } from "./panels/Inspector";
import { Library } from "./panels/Library";
import { BindingsStrip } from "./panels/BindingsStrip";
import { Icon, type IconName } from "./components/Icon";
import { Splitter } from "./components/Splitter";
import { isDirty } from "./history/history";
import { LAYOUT_LIMITS, useStudio, type CenterView } from "./store/store";

const VIEWS: { id: CenterView; label: string; icon: IconName }[] = [
  { id: "split", label: "Split", icon: "split" },
  { id: "world", label: "World", icon: "cube" },
  { id: "circuit", label: "Circuit", icon: "circuit" },
  { id: "design", label: "Design", icon: "layers" },
];

export function App() {
  const ui = useStudio((s) => s.ui);
  const setUi = useStudio((s) => s.setUi);
  const notice = useStudio((s) => s.notice);
  const undo = useStudio((s) => s.undo);
  const dismiss = useStudio((s) => s.dismissNotice);
  const [health, setHealth] = useState<ServerHealth | null | undefined>(undefined);
  const appRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = ui.theme;
    void fetchHealth().then(setHealth);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(dismiss, 6000);
    return () => clearTimeout(t);
  }, [notice, dismiss]);

  const bench = ui.screen === "workbench";
  const cleanSim = bench && ui.cleanSim;
  const assistantActive = ui.assistantOpen && bench;
  const wideInsp = assistantActive && !ui.historyOpen && ui.inspectorOpen;
  const cls = ["app"];
  if (bench && !ui.libraryOpen) cls.push("no-lib");
  if (bench && !ui.inspectorOpen) cls.push("no-insp");
  if (wideInsp) cls.push("wide-insp");
  if (!bench) cls.push("home-screen");
  if (cleanSim) cls.push("clean-sim");

  const appStyle = {
    ...(ui.libW !== null ? { "--lib-user": `${ui.libW}px` } : {}),
    ...(ui.inspW !== null ? { "--insp-user": `${ui.inspW}px` } : {}),
    ...(ui.splitPct !== null ? { "--split-pct": String(ui.splitPct) } : {}),
    ...(ui.dockH !== null ? { "--dock-user-h": `${ui.dockH}px` } : {}),
  } as CSSProperties;

  const libVal = ui.libW ?? LAYOUT_LIMITS.libW.def;
  const inspMin = wideInsp ? LAYOUT_LIMITS.inspW.assistantMin : LAYOUT_LIMITS.inspW.min;
  const inspVal = wideInsp ? Math.max(LAYOUT_LIMITS.inspW.assistantMin, ui.inspW ?? LAYOUT_LIMITS.inspW.def) : (ui.inspW ?? LAYOUT_LIMITS.inspW.def);
  const splitVal = ui.splitPct ?? LAYOUT_LIMITS.splitPct.def;
  const dockVal = ui.dockH ?? LAYOUT_LIMITS.dockH.def;

  return (
    <div ref={appRef} className={cls.join(" ")} style={appStyle}>
      <Header />
      <nav className="rail" aria-label="Main">
        <button className={!bench ? "rail-btn active" : "rail-btn"} title="Projects" aria-label="Projects" onClick={() => setUi({ screen: "home" })}><Icon name="home" size={18} /></button>
        <button className={bench && !assistantActive ? "rail-btn active" : "rail-btn"} title="Workbench" aria-label="Workbench" onClick={() => setUi({ screen: "workbench", assistantOpen: false })}><Icon name="bench" size={18} /></button>
        <button className={assistantActive ? "rail-btn active" : "rail-btn"} title="Assistant" aria-label="Assistant" aria-pressed={assistantActive}
          onClick={() => setUi({ screen: "workbench", assistantOpen: !assistantActive, historyOpen: false, inspectorOpen: true })}><Icon name="assistant" size={18} /></button>
        <span className="spacer" />
        <button className="rail-btn" title="Keyboard: Ctrl+S save · Ctrl+Z undo · Ctrl+Y redo · / search parts · Esc cancel wiring" aria-label="Keyboard shortcuts"><Icon name="keyboard" size={18} /></button>
      </nav>
      {!bench ? <Home /> : <>
        {ui.libraryOpen && <Library />}
        {ui.libraryOpen && (
          <Splitter
            className="splitter-lib"
            orientation="vertical"
            label="Library width"
            value={libVal}
            min={LAYOUT_LIMITS.libW.min}
            max={LAYOUT_LIMITS.libW.max}
            unit="px"
            direction={1}
            measureValue={() => appRef.current?.querySelector(".library")?.getBoundingClientRect().width ?? libVal}
            onChange={(next) => setUi({ libW: next })}
            onReset={() => setUi({ libW: null })}
          />
        )}
        <main ref={workspaceRef} className={ui.dockOpen ? "workspace" : "workspace no-dock"}>
          <div className="workspace-head">
            <Icon name="bench" size={18} />
            <h1>Workbench</h1>
            <span className="spacer" />
            <div className="segmented views" role="tablist" aria-label="View">
              {VIEWS.map((v) => (
                <button key={v.id} role="tab" aria-selected={ui.view === v.id} className={ui.view === v.id ? "on" : ""} onClick={() => setUi({ view: v.id })}>
                  <Icon name={v.icon} size={14} /> {v.label}
                </button>
              ))}
            </div>
            <div className="layout-toggles" role="group" aria-label="Panels">
              <button className={ui.libraryOpen ? "icon-btn ghost on" : "icon-btn ghost"} aria-pressed={ui.libraryOpen} title="Library panel" aria-label="Library panel" onClick={() => setUi({ libraryOpen: !ui.libraryOpen })}><Icon name="panel" /></button>
              <button className={ui.dockOpen ? "icon-btn ghost on" : "icon-btn ghost"} aria-pressed={ui.dockOpen} title="Code and output panel" aria-label="Code and output panel" onClick={() => setUi({ dockOpen: !ui.dockOpen })}><Icon name="bottom" /></button>
              <button className={ui.inspectorOpen ? "icon-btn ghost on" : "icon-btn ghost"} aria-pressed={ui.inspectorOpen} title="Inspector panel" aria-label="Inspector panel" onClick={() => setUi({ inspectorOpen: !ui.inspectorOpen })}><Icon name="rightpanel" /></button>
            </div>
          </div>
          <div ref={centerRef} className={`center view-${ui.view}`}>
            {(cleanSim || ui.view === "split" || ui.view === "world") && <WorldView mode="world" />}
            {ui.view === "split" && (
              <Splitter
                className="splitter-split"
                orientation="vertical"
                label="World and circuit split"
                value={splitVal}
                min={LAYOUT_LIMITS.splitPct.min}
                max={LAYOUT_LIMITS.splitPct.max}
                unit="%"
                direction={1}
                measureEl={() => centerRef.current}
                onChange={(next) => setUi({ splitPct: next })}
                onReset={() => setUi({ splitPct: null })}
              />
            )}
            {ui.view === "design" && <WorldView mode="design" />}
            {(ui.view === "split" || ui.view === "circuit") && <CircuitEditor />}
          </div>
          {ui.view !== "design" && <BindingsStrip />}
          {ui.dockOpen && (
            <Splitter
              className="splitter-dock"
              orientation="horizontal"
              label="Bottom panel height"
              value={dockVal}
              min={LAYOUT_LIMITS.dockH.min}
              max={LAYOUT_LIMITS.dockH.max}
              unit="px"
              direction={-1}
              measureValue={() => workspaceRef.current?.querySelector(".dock")?.getBoundingClientRect().height ?? dockVal}
              onChange={(next) => setUi({ dockH: next })}
              onReset={() => setUi({ dockH: null })}
            />
          )}
          <Dock />
        </main>
        {ui.inspectorOpen && (
          <Splitter
            className="splitter-insp"
            orientation="vertical"
            label="Inspector width"
            value={inspVal}
            min={inspMin}
            max={LAYOUT_LIMITS.inspW.max}
            unit="px"
            direction={-1}
            measureValue={() => appRef.current?.querySelector(".inspector")?.getBoundingClientRect().width ?? inspVal}
            onChange={(next) => setUi({ inspW: next })}
            onReset={() => setUi({ inspW: null })}
          />
        )}
        {ui.inspectorOpen && <Inspector />}
      </>}
      <StatusBar health={health} />
      {notice && !(cleanSim && ui.cleanSimHudHidden) && (
        <div className={cleanSim ? "toast cleansim-notice" : "toast"} role="status">
          {notice.text}
          {notice.entryId > 0 && !cleanSim && <button className="link" onClick={undo}>Undo</button>}
        </div>
      )}
    </div>
  );
}

function StatusBar({ health }: { health: ServerHealth | null | undefined }) {
  const projectId = useStudio((s) => s.projectId);
  const bindings = useStudio((s) => s.doc.file?.bindings?.length ?? 0);
  const dirty = useStudio((s) => isDirty(s.history));
  const saveState = useStudio((s) => s.saveState.status);
  const saved = !projectId ? "Not saved (sandbox)" : saveState === "saving" ? "Saving…" : saveState === "error" ? "Save failed" : dirty ? "Unsaved changes" : "Saved locally";
  return (
    <footer className="statusbar">
      <span title={health?.ok ? "Local compile server" : "Start the server: npm run dev"}>
        <i className={health?.ok ? "ok-dot" : "bad-dot"} />
        {health === undefined ? "Checking compiler…" : health?.ok ? `arduino-cli ${health.arduinoCli?.version} · avr ${health.cores?.avrVersion}` : "Compile server offline — run: npm run dev"}
      </span>
      {projectId && <span className="hide-sm"><Icon name="file" size={13} /> {projectId}/project.json</span>}
      <span className="spacer" />
      <span><Icon name="chip" size={13} /> Arduino Uno</span>
      <span className="hide-sm"><Icon name="link" size={13} /> {bindings} binding{bindings === 1 ? "" : "s"}</span>
      <span className={saveState === "error" ? "danger" : ""}><Icon name={dirty || !projectId ? "warn" : "check"} size={13} /> {saved}</span>
    </footer>
  );
}
