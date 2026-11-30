import { useEffect, useMemo, useRef, useState } from "react";
import { useStudio, type DockTab } from "../store/store";
import { CodePane } from "./CodePane";
import { BlocksPane } from "./BlocksPane";
import { Icon, type IconName } from "../components/Icon";

const TABS: { id: DockTab; label: string; icon: IconName }[] = [
  { id: "code", label: "Code", icon: "code" },
  { id: "serial", label: "Serial Monitor", icon: "terminal" },
  { id: "plotter", label: "Plotter", icon: "chart" },
  { id: "build", label: "Build output", icon: "check" },
];

export function Dock() {
  const tab = useStudio((s) => s.ui.dockTab);
  const open = useStudio((s) => s.ui.dockOpen);
  const setUi = useStudio((s) => s.setUi);
  const build = useStudio((s) => s.build);
  const compile = useStudio((s) => s.compile);
  const errors = build.result?.diagnostics.filter((d) => d.severity === "error").length ?? 0;
  const editor = useStudio((s) => s.doc.file?.editor ?? "text");
  const hasBlocks = useStudio((s) => !!s.doc.file?.blocks);
  const setEditorMode = useStudio((s) => s.setEditorMode);
  const [confirmBlocks, setConfirmBlocks] = useState(false);

  return (
    <section className={open ? "dock" : "dock closed"} aria-label="Code and output">
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={open && tab === t.id}
            className={open && tab === t.id ? "tab active" : "tab"}
            onClick={() => setUi({ dockTab: t.id, dockOpen: true })}
          >
            <Icon name={t.id === "build" && errors > 0 ? "warn" : t.icon} size={14} />
            {t.label}
            {t.id === "build" && errors > 0 && <span className="badge danger">{errors}</span>}
          </button>
        ))}
        <span className="spacer" />
        <button className="icon-btn ghost" title={open ? "Hide code and output" : "Show code and output"} aria-label={open ? "Hide code and output" : "Show code and output"}
          onClick={() => setUi({ dockOpen: !open })}>
          <Icon name="bottom" />
        </button>
      </div>
      {open && tab === "code" && (
        <div className="code-bar">
          <Icon name="file" size={14} />
          <span className="mono">sketch.ino</span>
          <div className="segmented mini" role="group" aria-label="Code editor mode">
            <button className={editor === "text" ? "on" : ""} aria-pressed={editor === "text"}
              onClick={() => { setConfirmBlocks(false); setEditorMode("text"); }}>Text</button>
            <button className={editor === "blocks" ? "on" : ""} aria-pressed={editor === "blocks"}
              onClick={() => { if (editor !== "blocks") setConfirmBlocks(true); }}>Blocks</button>
          </div>
          {editor === "blocks" && <span className="muted small hide-sm">Code is generated from the blocks</span>}
          <span className="spacer" />
          <button className="btn" onClick={() => void compile()} disabled={build.status === "compiling"}>
            <Icon name="compile" size={14} /> {build.status === "compiling" ? "Compiling…" : "Compile"}
          </button>
        </div>
      )}
      {open && (
        <div className="dock-body">
          {tab === "code" && confirmBlocks && (
            <div className="confirmbar" role="alertdialog" aria-label="Switch to blocks">
              <span>{hasBlocks ? "Blocks will regenerate sketch.ino and replace text edits made since." : "Blocks replace sketch.ino with a starter program (Blink)."} You can undo this.</span>
              <button className="btn primary" onClick={() => { setConfirmBlocks(false); setEditorMode("blocks"); }}>Use blocks</button>
              <button className="link" onClick={() => setConfirmBlocks(false)}>Cancel</button>
            </div>
          )}
          {tab === "code" && (editor === "blocks" ? <BlocksPane /> : <CodePane />)}
          {tab === "serial" && <SerialMonitor />}
          {tab === "plotter" && <Plotter />}
          {tab === "build" && <BuildOutput />}
        </div>
      )}
      {open && tab === "code" && errors > 0 && build.result && (
        <div className="errorbar" role="status">
          Line {build.result.diagnostics[0]?.line} · {build.result.diagnostics[0]?.message}
        </div>
      )}
    </section>
  );
}

function SerialMonitor() {
  const serial = useStudio((s) => s.serial);
  const write = useStudio((s) => s.serialWrite);
  const clear = useStudio((s) => s.clearSerial);
  const [input, setInput] = useState("");
  const [follow, setFollow] = useState(true);
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [serial, follow]);
  return (
    <div className="serial">
      <pre ref={ref} className="serial-out" aria-live="off">
        {serial || "Serial output appears here when the simulation runs."}
      </pre>
      <form
        className="serial-in"
        onSubmit={(e) => {
          e.preventDefault();
          if (!input) return;
          write(input + "\n");
          setInput("");
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Send to Serial (Enter)" aria-label="Serial input" />
        <label className="check">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Autoscroll
        </label>
        <button type="button" className="btn ghost" onClick={clear}>
          Clear
        </button>
      </form>
    </div>
  );
}

const PLOT_COLORS = ["var(--accent)", "var(--info)", "var(--live)", "var(--wire-red)", "var(--wire-sda)"];

function Plotter() {
  const plot = useStudio((s) => s.plot);
  const keys = useMemo(() => {
    const k = new Set<string>();
    for (const p of plot.slice(-200)) Object.keys(p.values).forEach((x) => k.add(x));
    return [...k].slice(0, 5);
  }, [plot]);
  const W = 1000;
  const H = 240;
  const data = plot.slice(-400);
  let min = Infinity;
  let max = -Infinity;
  for (const p of data) for (const k of keys) {
    const v = p.values[k];
    if (v !== undefined) { min = Math.min(min, v); max = Math.max(max, v); }
  }
  if (!isFinite(min)) { min = 0; max = 1; }
  if (max === min) max = min + 1;
  const x = (i: number) => (i / Math.max(1, data.length - 1)) * W;
  const y = (v: number) => H - ((v - min) / (max - min)) * (H - 16) - 8;
  return (
    <div className="plotter">
      <div className="legend">
        {keys.length ? keys.map((k, i) => (
          <span key={k}><i style={{ background: PLOT_COLORS[i] }} />{k}</span>
        )) : <span className="muted">Print numbers or "name:value" pairs to Serial to plot them.</span>}
        {keys.length > 0 && <span className="muted mono">{min.toFixed(0)} … {max.toFixed(0)}</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Serial plot">
        {keys.map((k, i) => (
          <polyline
            key={k}
            fill="none"
            stroke={PLOT_COLORS[i]}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            points={data.map((p, j) => (p.values[k] === undefined ? "" : `${x(j)},${y(p.values[k]!)}`)).join(" ")}
          />
        ))}
      </svg>
    </div>
  );
}

function BuildOutput() {
  const build = useStudio((s) => s.build);
  const r = build.result;
  return (
    <div className="build">
      {r ? (
        <>
          <p className={r.ok ? "ok" : "danger"}>
            {r.ok ? "Build succeeded" : "Build failed"} · {Math.round(r.durationMs)} ms
            {r.flashBytes !== undefined && ` · flash ${r.flashBytes} B`}
            {r.ramBytes !== undefined && ` · RAM ${r.ramBytes} B`}
          </p>
          {r.diagnostics.map((d, i) => (
            <p key={i} className={d.severity === "error" ? "danger mono" : "mono"}>
              {d.file}:{d.line}:{d.column} {d.severity}: {d.message}
            </p>
          ))}
          <pre className="log">{r.log}</pre>
        </>
      ) : (
        <p className="muted">Compile the sketch to see the build output.</p>
      )}
    </div>
  );
}
