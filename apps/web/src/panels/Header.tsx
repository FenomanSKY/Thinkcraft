// [Diubah oleh Gemini - 2026-12-12] Tambah tombol Clean View (Shift+F) dan pilihan slow-motion 0.05x/0.1x di Header.
import { BRAND } from "@rakit/shared";
import { useEffect } from "react";
import { useStudio } from "../store/store";
import { isDirty } from "../history/history";
import { BrandMark, Icon } from "../components/Icon";

function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}.${Math.floor((ms % 1000) / 100)}`;
}

export function Header() {
  const st = useStudio();
  const { sim, build, history, ui } = st;
  const running = sim.state === "running";
  const paused = sim.state === "paused";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void useStudio.getState().save();
        return;
      }
      const target = e.target as HTMLElement;
      if (target.closest(".monaco-editor") || target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "f") {
        const curUi = useStudio.getState().ui;
        if (curUi.screen === "workbench") {
          e.preventDefault();
          useStudio.getState().setUi({ cleanSim: !curUi.cleanSim, cleanSimHudHidden: false });
          return;
        }
      }
      if (useStudio.getState().ui.cleanSim) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) useStudio.getState().redo();
        else useStudio.getState().undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        useStudio.getState().redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const statusText =
    build.status === "compiling" ? "Compiling" : sim.state === "running" ? "Running" : sim.state === "paused" ? "Paused" : sim.state === "error" ? "Error" : "Ready";

  const saveLabel =
    st.saveState.status === "saving" ? "Saving…" : st.saveState.status === "error" ? "Save failed" : isDirty(history) ? "Unsaved changes" : st.projectId ? "Saved" : "Not saved";

  return (
    <header className="topbar">
      <div className="brand">
        <BrandMark />
        <span className="brand-name">{BRAND.name}</span>
      </div>
      <span className="vsep" />
      <nav className="crumbs" aria-label="Project">
        <button className="btn ghost" onClick={() => st.setUi({ screen: "home" })}><Icon name="folder" /> Projects</button>
        <Icon name="chevron" size={12} className="muted" />
        <strong className="crumb-name">{st.doc.name}</strong>
        {isDirty(history) && <span className="dot" title="Unsaved changes" />}
      </nav>
      <span className="vsep" />
      <div className="group">
        <button className="icon-btn ghost" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.past.length} onClick={st.undo}><Icon name="undo" /></button>
        <button className="icon-btn ghost" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!history.future.length} onClick={st.redo}><Icon name="redo" /></button>
        <button className={ui.historyOpen ? "btn ghost on" : "btn ghost"} aria-pressed={ui.historyOpen} onClick={() => st.setUi({ historyOpen: !ui.historyOpen })}>
          <Icon name="history" /> <span className="hide-sm">History</span>
        </button>
      </div>
      <span className="spacer" />
      <span className={`status ${sim.state}`}><i />{statusText}</span>
      <div className="runbox">
        {running ? (
          <button className="btn primary" onClick={st.pause}><Icon name="pause" /> Pause</button>
        ) : paused ? (
          <button className="btn primary" onClick={st.resume}><Icon name="play" /> Resume</button>
        ) : (
          <button className="btn primary" onClick={() => void st.start()} disabled={build.status === "compiling"}><Icon name="play" /> Run</button>
        )}
        <button className="icon-btn ghost" title="Stop" aria-label="Stop" onClick={st.stop} disabled={!running && !paused}><Icon name="stop" /></button>
        <button className="icon-btn ghost" title="Reset" aria-label="Reset" onClick={st.reset} disabled={!running && !paused}><Icon name="reset" /></button>
        <span className="vsep" />
        <span className="mono time" title={`Real-time factor ${sim.realTimeFactor.toFixed(2)}`}><Icon name="clock" size={14} /> {fmtTime(sim.timeMs)}</span>
        <select className="bare" aria-label="Simulation speed" value={sim.speed} onChange={(e) => st.setSpeed(Number(e.target.value))}>
          {[0.05, 0.1, 0.25, 0.5, 1, 2, 4].map((m) => (
            <option key={m} value={m}>{m}×</option>
          ))}
        </select>
      </div>
      {ui.screen === "workbench" && (
        <button
          type="button"
          className="btn ghost clean-view-trigger"
          title="Clean simulation view — full viewport without dashboards (Shift+F)"
          aria-label="Clean simulation view"
          onClick={() => st.setUi({ cleanSim: true, cleanSimHudHidden: false })}
        >
          <Icon name="cinema" size={15} /> <span className="hide-sm">Clean view</span>
        </button>
      )}
      <div className="group">
        <button className="icon-btn ghost" title={st.projectId ? `Save (Ctrl+S) · ${saveLabel}` : "The starter sandbox is not saved"} aria-label="Save"
          onClick={() => void st.save()} disabled={!st.projectId || st.saveState.status === "saving"}>
          <Icon name="save" />
        </button>
        <button className="icon-btn ghost" title="Toggle theme" aria-label="Toggle theme" onClick={() => st.setUi({ theme: ui.theme === "dark" ? "light" : "dark" })}>
          <Icon name={ui.theme === "dark" ? "sun" : "moon"} />
        </button>
      </div>
    </header>
  );
}
