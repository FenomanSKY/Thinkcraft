// [Diubah oleh Gemini - 2026-12-12] Overlay HUD mengambang bergaya kaca bersih untuk Clean Simulation View (tanpa dasbor, kamera bebas, slow-motion 0.05x-4x, single-step, follow objek, toggle grid/overlay, snapshot, dan mode 100% murni).
import { useEffect, useRef, useState } from "react";
import type { CameraMode, ViewPreset } from "@rakit/world3d";
import { Icon } from "../components/Icon";
import { useStudio } from "../store/store";

export const CLEAN_SIM_SPEEDS = [0.05, 0.1, 0.25, 0.5, 1, 2, 4] as const;

function fmtPreciseTime(ms: number): string {
  const safe = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

function fmtSpeed(m: number): string {
  const rounded = Math.round(m * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded : Number(rounded.toFixed(2))}×`;
}

export interface CleanSimOverlayProps {
  cameraMode: CameraMode;
  cameraSpeed: number;
  overlayVisible: boolean;
  gridVisible: boolean;
  followObjectId: string | null;
  followPickMode: boolean;
  onSetCameraMode: (mode: CameraMode) => void;
  onViewPreset: (preset: ViewPreset) => void;
  onFit: () => void;
  onResetCamera: () => void;
  onToggleOverlays: () => void;
  onToggleGrid: () => void;
  onToggleFollow: () => void;
  onClearFollow: () => void;
  onResetPhysics: () => void;
  onSnapshot: () => void;
}

export function CleanSimOverlay({
  cameraMode,
  cameraSpeed,
  overlayVisible,
  gridVisible,
  followObjectId,
  followPickMode,
  onSetCameraMode,
  onViewPreset,
  onFit,
  onResetCamera,
  onToggleOverlays,
  onToggleGrid,
  onToggleFollow,
  onClearFollow,
  onResetPhysics,
  onSnapshot,
}: CleanSimOverlayProps) {
  const sim = useStudio((s) => s.sim);
  const build = useStudio((s) => s.build);
  const ui = useStudio((s) => s.ui);
  const docName = useStudio((s) => s.doc.name);
  const sceneObjects = useStudio((s) => s.doc.scene.objects);
  const setUi = useStudio((s) => s.setUi);
  const start = useStudio((s) => s.start);
  const pause = useStudio((s) => s.pause);
  const resume = useStudio((s) => s.resume);
  const stop = useStudio((s) => s.stop);
  const reset = useStudio((s) => s.reset);
  const stepSim = useStudio((s) => s.stepSim);
  const setSpeed = useStudio((s) => s.setSpeed);

  const [viewsOpen, setViewsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [speedSliderOpen, setSpeedSliderOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const running = sim.state === "running";
  const paused = sim.state === "paused";
  const compiling = build.status === "compiling";
  const hudHidden = ui.cleanSimHudHidden;

  const followedObj = followObjectId ? sceneObjects.find((o) => o.id === followObjectId) : null;

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const exitCleanView = () => {
    setViewsOpen(false);
    setHelpOpen(false);
    setSpeedSliderOpen(false);
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setUi({ cleanSim: false, cleanSimHudHidden: false });
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  };

  const triggerPlayPause = () => {
    if (compiling) return;
    if (running) pause();
    else if (paused) resume();
    else void start();
  };

  const triggerRestart = () => {
    if (running || paused) reset();
    else onResetPhysics();
  };

  const triggerSnapshot = () => {
    onSnapshot();
    setToastMsg("Snapshot PNG saved");
  };

  // Keep latest state & callbacks in a ref so the global keydown listener attaches once with zero stale closures
  const latestRef = useRef({
    cameraMode,
    helpOpen,
    viewsOpen,
    followPickMode,
    exitCleanView,
    triggerPlayPause,
    triggerRestart,
    triggerSnapshot,
    stepSim,
    setSpeed,
    setUi,
    onToggleOverlays,
    onToggleGrid,
    onToggleFollow,
    onSetCameraMode,
    onViewPreset,
    onFit,
  });
  latestRef.current = {
    cameraMode,
    helpOpen,
    viewsOpen,
    followPickMode,
    exitCleanView,
    triggerPlayPause,
    triggerRestart,
    triggerSnapshot,
    stepSim,
    setSpeed,
    setUi,
    onToggleOverlays,
    onToggleGrid,
    onToggleFollow,
    onSetCameraMode,
    onViewPreset,
    onFit,
  };

  // Dedicated Clean Simulation View keyboard shortcuts (attached once so rapid state changes never drop keys)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const isText =
          (target.tagName === "INPUT" && (target as HTMLInputElement).type !== "range") ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable;
        if (isText) return;
      }
      if (e.ctrlKey || e.metaKey) return;

      const cur = latestRef.current;
      const k = e.key.toLowerCase();

      if (e.key === "Escape") {
        e.preventDefault();
        if (cur.helpOpen) { setHelpOpen(false); return; }
        if (cur.viewsOpen) { setViewsOpen(false); return; }
        if (cur.followPickMode) { cur.onToggleFollow(); return; }
        cur.exitCleanView();
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        cur.triggerPlayPause();
        return;
      }

      if (e.key === "." || e.key === ">") {
        e.preventDefault();
        const ms = e.shiftKey ? 50 : e.altKey ? 10 : 20;
        void cur.stepSim(ms);
        return;
      }

      if (k === "r" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        cur.triggerRestart();
        return;
      }

      if (k === "o" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        cur.onToggleOverlays();
        return;
      }

      if (k === "g" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        cur.onToggleGrid();
        return;
      }

      if (k === "h" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        cur.setUi({ cleanSimHudHidden: !useStudio.getState().ui.cleanSimHudHidden });
        return;
      }

      if (k === "p" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        cur.triggerSnapshot();
        return;
      }

      if (k === "t" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        cur.onToggleFollow();
        return;
      }

      if ((k === "v" || e.key === "Tab") && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        cur.onSetCameraMode(cur.cameraMode === "orbit" ? "fly" : "orbit");
        return;
      }

      if (k === "f" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        cur.onFit();
        return;
      }

      if (e.key === "[" || e.key === "]") {
        e.preventDefault();
        const speedNow = useStudio.getState().sim.speed;
        const idx = CLEAN_SIM_SPEEDS.findIndex((s) => s >= speedNow - 0.001);
        const safeIdx = idx < 0 ? CLEAN_SIM_SPEEDS.length - 1 : idx;
        const nextIdx = e.key === "[" ? Math.max(0, safeIdx - 1) : Math.min(CLEAN_SIM_SPEEDS.length - 1, safeIdx + 1);
        cur.setSpeed(CLEAN_SIM_SPEEDS[nextIdx]!);
        return;
      }

      if (e.key === "1") { e.preventDefault(); cur.onViewPreset("iso"); return; }
      if (e.key === "2") { e.preventDefault(); cur.onViewPreset("top"); return; }
      if (e.key === "3") { e.preventDefault(); cur.onViewPreset("front"); return; }
      if (e.key === "4") { e.preventDefault(); cur.onViewPreset("right"); return; }
      if (e.key === "5") { e.preventDefault(); cur.onFit(); return; }
      if (e.key === "?") { e.preventDefault(); setHelpOpen((v) => !v); }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const statusLabel = compiling
    ? "Compiling…"
    : running
      ? "Running"
      : paused
        ? "Paused"
        : sim.state === "error"
          ? "Error"
          : "Ready";

  const speedTag = sim.speed < 0.99 ? "Slow-Mo" : sim.speed > 1.01 ? "Fast" : null;

  return (
    <div
      className={hudHidden ? "cleansim-hud is-hidden" : "cleansim-hud"}
      role="region"
      aria-label="Clean simulation controls"
    >
      {/* Top-Left minimal status & exit pill */}
      <div className="cleansim-pill cleansim-top-left">
        <button
          type="button"
          className="cs-btn cs-exit"
          title="Exit clean simulation view (Esc)"
          aria-label="Exit clean view"
          onClick={exitCleanView}
        >
          <Icon name="arrow" size={14} className="cs-arrow-back" />
          <span>Exit</span>
          <kbd>Esc</kbd>
        </button>
        <span className="cs-vsep" />
        <span className="cs-project-name" title={docName}>{docName}</span>
        <span className={`cs-status ${sim.state}`} title={`Real-time factor ${sim.realTimeFactor.toFixed(2)}`}>
          <i />
          <span>{statusLabel}</span>
        </span>
        <span className="cs-clock mono" aria-label="Simulation clock" data-testid="cleansim-clock">
          {fmtPreciseTime(sim.timeMs)}
        </span>
        {speedTag && (
          <span
            className={sim.speed < 1 ? "cs-speed-badge slow" : "cs-speed-badge fast"}
            data-testid="cleansim-speed-badge"
          >
            {fmtSpeed(sim.speed)} {speedTag}
          </span>
        )}
      </div>

      {/* Top-Right minimal camera/follow/HUD actions */}
      <div className="cleansim-pill cleansim-top-right">
        {followedObj && (
          <span className="cs-follow-chip" data-testid="cleansim-follow-chip">
            <Icon name="follow" size={13} />
            <span>Following: {followedObj.name}</span>
            <button
              type="button"
              className="cs-mini-close"
              aria-label="Stop following"
              title="Stop following object"
              onClick={onClearFollow}
            >
              <Icon name="close" size={11} />
            </button>
          </span>
        )}
        {!followedObj && followPickMode && (
          <span className="cs-follow-chip picking" data-testid="cleansim-follow-pick">
            <Icon name="follow" size={13} />
            <span>Click any 3D object to follow</span>
            <button
              type="button"
              className="cs-mini-close"
              aria-label="Cancel follow pick"
              onClick={onToggleFollow}
            >
              <Icon name="close" size={11} />
            </button>
          </span>
        )}
        {cameraMode === "fly" && (
          <span className="cs-fly-chip mono" title="Scroll wheel adjusts fly camera speed">
            <Icon name="fly" size={13} /> Fly {cameraSpeed.toFixed(1)}×
          </span>
        )}
        <button
          type="button"
          className="cs-icon-btn"
          aria-label="Toggle theme"
          title="Toggle dark / light theme"
          onClick={() => setUi({ theme: ui.theme === "dark" ? "light" : "dark" })}
        >
          <Icon name={ui.theme === "dark" ? "sun" : "moon"} size={15} />
        </button>
        <button
          type="button"
          className="cs-icon-btn"
          aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          title={isFullscreen ? "Exit fullscreen (F11)" : "Fullscreen (F11)"}
          onClick={toggleFullscreen}
        >
          <Icon name={isFullscreen ? "compress" : "fullscreen"} size={15} />
        </button>
        <button
          type="button"
          className="cs-btn cs-hide-hud"
          aria-label="Hide controls"
          title="Hide all controls for 100% clean viewport (H)"
          onClick={() => setUi({ cleanSimHudHidden: true })}
        >
          <Icon name="eyeOff" size={14} />
          <span>Hide UI</span>
        </button>
      </div>

      {/* Transient toast inside Clean View (e.g., Snapshot saved) */}
      {toastMsg && (
        <div className="cleansim-toast" role="status">{toastMsg}</div>
      )}

      {/* Keyboard shortcuts cheat sheet popover */}
      {helpOpen && !hudHidden && (
        <div className="cleansim-popover cleansim-help-pop" role="dialog" aria-label="Clean view shortcuts">
          <div className="cs-pop-head">
            <b>Clean simulation controls</b>
            <button type="button" className="cs-mini-close" aria-label="Close help" onClick={() => setHelpOpen(false)}>
              <Icon name="close" size={12} />
            </button>
          </div>
          <div className="cs-shortcut-grid">
            <span><kbd>Space</kbd> Play / Pause</span>
            <span><kbd>.</kbd> Step 20ms (<kbd>Shift+.</kbd> 50ms)</span>
            <span><kbd>R</kbd> Restart simulation</span>
            <span><kbd>[</kbd> / <kbd>]</kbd> Slower / Faster</span>
            <span><kbd>WASD</kbd> + <kbd>Q/E</kbd> Free move</span>
            <span><kbd>Shift</kbd> Fast · <kbd>Alt</kbd> Slow glide</span>
            <span><kbd>Left-Drag</kbd> Orbit / Look</span>
            <span><kbd>Right-Drag</kbd> Pan · <kbd>Wheel</kbd> Zoom/Speed</span>
            <span><kbd>V</kbd> / <kbd>Tab</kbd> Orbit ↔ Free Fly</span>
            <span><kbd>T</kbd> Follow moving object</span>
            <span><kbd>1–4</kbd> Iso / Top / Front / Side</span>
            <span><kbd>F</kbd> Fit scene</span>
            <span><kbd>O</kbd> Toggle 3D overlays</span>
            <span><kbd>G</kbd> Toggle floor grid</span>
            <span><kbd>P</kbd> Save PNG snapshot</span>
            <span><kbd>H</kbd> Hide / Show HUD · <kbd>Esc</kbd> Exit</span>
          </div>
        </div>
      )}

      {/* Bottom-center floating glassmorphic playback + slow-mo + free camera dock */}
      <div className="cleansim-dock-wrap">
        {viewsOpen && !hudHidden && (
          <div className="cleansim-popover cleansim-views-pop" role="menu" aria-label="Camera presets">
            <button type="button" className="cs-btn" onClick={() => { onViewPreset("iso"); setViewsOpen(false); }}>Iso <kbd>1</kbd></button>
            <button type="button" className="cs-btn" onClick={() => { onViewPreset("top"); setViewsOpen(false); }}>Top <kbd>2</kbd></button>
            <button type="button" className="cs-btn" onClick={() => { onViewPreset("front"); setViewsOpen(false); }}>Front <kbd>3</kbd></button>
            <button type="button" className="cs-btn" onClick={() => { onViewPreset("right"); setViewsOpen(false); }}>Side <kbd>4</kbd></button>
            <span className="cs-vsep" />
            <button type="button" className="cs-btn" onClick={() => { onFit(); setViewsOpen(false); }}>Fit <kbd>F</kbd></button>
            <button type="button" className="cs-btn" onClick={() => { onResetCamera(); setViewsOpen(false); }}>Reset</button>
          </div>
        )}

        {speedSliderOpen && !hudHidden && (
          <div className="cleansim-popover cleansim-speed-pop" role="dialog" aria-label="Fine simulation speed">
            <span className="mono">Speed</span>
            <input
              type="range"
              aria-label="Fine simulation speed slider"
              min={0.05}
              max={4}
              step={0.05}
              value={sim.speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              onPointerUp={(e) => (e.currentTarget as HTMLInputElement).blur()}
            />
            <span className="mono cs-slider-val">{fmtSpeed(sim.speed)}</span>
          </div>
        )}

        <div className="cleansim-pill cleansim-dock" role="toolbar" aria-label="Simulation playback and camera">
          {/* 1. Transport controls */}
          <div className="cs-group" role="group" aria-label="Playback">
            <button
              type="button"
              className="cs-btn cs-primary"
              disabled={compiling}
              aria-label={running ? "Pause" : paused ? "Resume" : "Run"}
              title={running ? "Pause simulation (Space)" : paused ? "Resume simulation (Space)" : "Start simulation (Space)"}
              onClick={triggerPlayPause}
            >
              <Icon name={running ? "pause" : "play"} size={14} />
              <span>{running ? "Pause" : paused ? "Resume" : "Run"}</span>
            </button>
            <button
              type="button"
              className="cs-icon-btn"
              disabled={compiling}
              aria-label="Step frame"
              title="Step forward 20 ms frame-by-frame (.)"
              onClick={() => void stepSim(20)}
            >
              <Icon name="step" size={15} />
            </button>
            <button
              type="button"
              className="cs-icon-btn"
              disabled={!running && !paused}
              aria-label="Stop"
              title="Stop simulation"
              onClick={stop}
            >
              <Icon name="stop" size={14} />
            </button>
            <button
              type="button"
              className="cs-icon-btn"
              aria-label="Restart"
              title="Restart simulation and physics (R)"
              onClick={triggerRestart}
            >
              <Icon name="reset" size={15} />
            </button>
          </div>

          <span className="cs-vsep" />

          {/* 2. Slow-Motion & Speed Controls */}
          <div className="cs-group cs-speeds" role="group" aria-label="Simulation speed">
            {CLEAN_SIM_SPEEDS.map((m) => {
              const active = Math.abs(sim.speed - m) < 0.005;
              return (
                <button
                  key={m}
                  type="button"
                  className={active ? "cs-speed-chip on" : "cs-speed-chip"}
                  aria-pressed={active}
                  title={m < 1 ? `Slow-motion ${fmtSpeed(m)}` : m > 1 ? `Fast-forward ${fmtSpeed(m)}` : "Real-time 1×"}
                  onClick={() => setSpeed(m)}
                >
                  {fmtSpeed(m)}
                </button>
              );
            })}
            <button
              type="button"
              className={speedSliderOpen ? "cs-icon-btn on" : "cs-icon-btn"}
              aria-pressed={speedSliderOpen}
              aria-label="Fine speed slider"
              title="Fine speed slider (0.05× – 4×)"
              onClick={() => { setSpeedSliderOpen((v) => !v); setViewsOpen(false); setHelpOpen(false); }}
            >
              <Icon name="sliders" size={14} />
            </button>
          </div>

          <span className="cs-vsep" />

          {/* 3. Free Camera Controls */}
          <div className="cs-group" role="group" aria-label="Free camera">
            <button
              type="button"
              className={cameraMode === "orbit" ? "cs-btn on" : "cs-btn"}
              aria-pressed={cameraMode === "orbit"}
              aria-label="Orbit camera"
              title="Free Orbit (Left-drag orbit, Right-drag pan, WASD/QE glide) · V"
              onClick={() => onSetCameraMode("orbit")}
            >
              <Icon name="orbit" size={14} />
              <span>Orbit</span>
            </button>
            <button
              type="button"
              className={cameraMode === "fly" ? "cs-btn on" : "cs-btn"}
              aria-pressed={cameraMode === "fly"}
              aria-label="Free fly camera"
              title="Free Fly 6-DOF (WASD + Q/E + drag-look, Shift fast, Alt slow, Scroll speed) · V"
              onClick={() => onSetCameraMode("fly")}
            >
              <Icon name="fly" size={14} />
              <span>Fly</span>
            </button>
            <button
              type="button"
              className={followedObj || followPickMode ? "cs-icon-btn on" : "cs-icon-btn"}
              aria-pressed={Boolean(followedObj || followPickMode)}
              aria-label="Follow object"
              title="Follow a moving 3D object while orbiting freely (T)"
              onClick={onToggleFollow}
            >
              <Icon name="follow" size={15} />
            </button>
            <button
              type="button"
              className={viewsOpen ? "cs-icon-btn on" : "cs-icon-btn"}
              aria-expanded={viewsOpen}
              aria-label="Camera views"
              title="Camera presets: Iso, Top, Front, Side, Fit (1–5)"
              onClick={() => { setViewsOpen((v) => !v); setSpeedSliderOpen(false); setHelpOpen(false); }}
            >
              <Icon name="target" size={15} />
            </button>
          </div>

          <span className="cs-vsep" />

          {/* 4. Clean Scene Visual Toggles & Snapshot */}
          <div className="cs-group" role="group" aria-label="Visuals">
            <button
              type="button"
              className={overlayVisible ? "cs-icon-btn on" : "cs-icon-btn"}
              aria-pressed={overlayVisible}
              aria-label="Toggle 3D overlays"
              title="Show / hide 3D sensors, beams & cables (O)"
              onClick={onToggleOverlays}
            >
              <Icon name="eye" size={15} />
            </button>
            <button
              type="button"
              className={gridVisible ? "cs-icon-btn on" : "cs-icon-btn"}
              aria-pressed={gridVisible}
              aria-label="Toggle floor grid"
              title="Show / hide floor grid (G)"
              onClick={onToggleGrid}
            >
              <Icon name="grid" size={14} />
            </button>
            <button
              type="button"
              className="cs-icon-btn"
              aria-label="Capture PNG snapshot"
              title="Save clean PNG snapshot (P)"
              onClick={triggerSnapshot}
            >
              <Icon name="camera" size={15} />
            </button>
            <button
              type="button"
              className={helpOpen ? "cs-icon-btn on" : "cs-icon-btn"}
              aria-pressed={helpOpen}
              aria-label="Clean view shortcuts"
              title="Controls & keyboard shortcuts (?)"
              onClick={() => { setHelpOpen((v) => !v); setViewsOpen(false); setSpeedSliderOpen(false); }}
            >
              <Icon name="help" size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* Reveal trigger when 100% pure HUD-hidden cinema mode is active */}
      {hudHidden && (
        <div className="cleansim-reveal-zone">
          <button
            type="button"
            className="cleansim-reveal-btn"
            aria-label="Show clean simulation controls"
            title="Restore controls (H)"
            onClick={() => setUi({ cleanSimHudHidden: false })}
          >
            <Icon name="eye" size={13} /> Show controls <kbd>H</kbd>
          </button>
        </div>
      )}
    </div>
  );
}
