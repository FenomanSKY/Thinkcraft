// [Diubah oleh Gemini - 2026-12-12] Tambah gaya .rk3d-clean untuk menyembunyikan chrome HUD bawaan saat mode simulasi bersih aktif.
// [Diubah oleh Gemini - 2026-12-07] Tambah render & interaksi handle waypoint kabel 3D (cable-waypoint & cable-add-waypoint) di HUD SVG.
// [Diubah oleh Gemini - 2026-12-06] Tambahkan badge klik sensor/connector, label sudut/jarak, dan handle visual interaktif di HUD SVG.
// [Diubah oleh Codex - 2026-11-29] Ukuran rakitan conveyor mengikuti parameter Inspector
// [Diubah oleh Codex - 2026-11-29] Handle ukuran, lift, rotasi, dan dimensi presisi pada HUD World dan Design.
import * as THREE from "three";
import type { AxisName, SceneObject } from "../scene-types.js";
import { editPoint, objectSize, type EditAxis, type EditFrame, type EditHandle, type ResizeSides } from "./model-edit.js";
import type { CameraStateSnapshot, ViewPreset } from "./camera-rig.js";
import type { OverlayFrameProjection, OverlayHandleSpec } from "./overlays.js";

export interface HudCallbacks {
  onViewPreset: (preset: ViewPreset) => void;
  onHandlePointerDown: (handle: EditHandle, event: PointerEvent) => void;
  onDimensionCommit: (id: string, axis: EditAxis, value: number) => void;
  onOverlaySelect?: (objectId: string, event: MouseEvent) => void;
  onOverlayHandlePointerDown?: (handle: OverlayHandleSpec, event: PointerEvent) => void;
}

const STYLE_ID = "rakit-world3d-hud-style";

const HUD_CSS = `/* [Diubah oleh Codex - 2026-11-29] Gaya HUD viewport @rakit/world3d berbasis CSS variable token */
.rk3d-root {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--canvas, #202a28);
  user-select: none;
  touch-action: none;
  font-family: var(--font-ui, 'Segoe UI', system-ui, sans-serif);
  color: var(--text, #f0f2e9);
}
.rk3d-root canvas {
  display: block;
  width: 100%;
  height: 100%;
  outline: none;
}
.rk3d-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
}
.rk3d-readout {
  position: absolute;
  top: 12px;
  left: 14px;
  font-family: var(--font-mono, Consolas, monospace);
  font-size: 11px;
  color: var(--text-muted, #b1beb6);
  display: flex;
  align-items: center;
  gap: 6px;
}
.rk3d-readout-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  border: 1.3px solid var(--text-muted, #b1beb6);
  display: inline-block;
}
.rk3d-readout-design {
  position: absolute;
  top: 14px;
  left: 16px;
  display: grid;
  gap: 2px;
}
.rk3d-readout-design b {
  font-size: 13px;
  font-weight: 600;
  color: var(--text, #f0f2e9);
}
.rk3d-readout-design span {
  font-family: var(--font-mono, Consolas, monospace);
  font-size: 11px;
  color: var(--text-muted, #b1beb6);
}
.rk3d-unit {
  position: absolute;
  right: 14px;
  bottom: 10px;
  font-family: var(--font-mono, Consolas, monospace);
  font-size: 11px;
  color: var(--text-muted, #b1beb6);
}
.rk3d-viewcube {
  position: absolute;
  top: 12px;
  right: 14px;
  width: 76px;
  display: grid;
  justify-items: center;
  gap: 3px;
  pointer-events: auto;
}
.rk3d-viewcube svg {
  width: 100%;
  overflow: visible;
}
.rk3d-viewcube g {
  cursor: pointer;
}
.rk3d-viewcube polygon {
  fill: var(--surface-3, #2c3735);
  stroke: var(--line-strong, #52635b);
  stroke-width: 1.35;
  transition: fill 110ms ease, stroke 110ms ease;
}
.rk3d-viewcube g[data-face="top"] polygon {
  fill: var(--surface-hover, #364440);
}
.rk3d-viewcube g:hover polygon,
.rk3d-viewcube g:focus-visible polygon {
  stroke: var(--accent, #efc376);
  stroke-width: 1.9;
}
.rk3d-viewcube g[aria-pressed="true"] polygon {
  fill: var(--accent-wash, #41392b);
  stroke: var(--accent, #efc376);
}
.rk3d-viewcube text {
  font: 600 8px var(--font-mono, Consolas, monospace);
  fill: var(--text, #f0f2e9);
  text-anchor: middle;
  pointer-events: none;
}
.rk3d-cube-iso {
  appearance: none;
  border: 1px solid var(--line-strong, #52635b);
  border-radius: 3px;
  background: var(--surface-1, #1b2323);
  color: var(--text-muted, #b1beb6);
  font: 10px var(--font-mono, Consolas, monospace);
  padding: 2px 9px;
  cursor: pointer;
}
.rk3d-cube-iso:hover {
  border-color: var(--accent, #efc376);
  color: var(--text, #f0f2e9);
}
.rk3d-cube-iso[aria-pressed="true"] {
  color: var(--accent, #efc376);
  border-color: var(--accent, #efc376);
  background: var(--accent-wash, #41392b);
}
.rk3d-orbit-help {
  position: absolute;
  left: 50%;
  bottom: 10px;
  transform: translateX(-50%);
  white-space: nowrap;
  background: var(--surface-1, #1b2323);
  border: 1px solid var(--line, #35413d);
  border-radius: 4px;
  color: var(--text-muted, #b1beb6);
  font: 10.5px/1.45 var(--font-mono, Consolas, monospace);
  padding: 4px 10px;
}
.rk3d-fly-aim {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 9px;
  height: 9px;
  transform: translate(-50%, -50%);
  border: 1.3px solid var(--text, #f0f2e9);
  border-radius: 50%;
  box-shadow: 0 0 0 1px var(--surface-0, #131919);
}
.rk3d-fly-guide {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  width: max-content;
  max-width: calc(100% - 48px);
  padding: 8px 13px;
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 6px 16px;
  border: 1px solid var(--line-strong, #52635b);
  border-radius: 5px;
  background: var(--surface-1, #1b2323);
  color: var(--text-muted, #b1beb6);
  font-size: 11px;
}
.rk3d-fly-guide b {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--accent, #efc376);
  font-size: 12px;
  font-weight: 600;
}
.rk3d-fly-guide > span {
  justify-self: end;
  font-size: 11px;
}
.rk3d-fly-keys {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.rk3d-fly-guide kbd {
  background: var(--surface-2, #222c2b);
  border: 1px solid var(--line-strong, #52635b);
  border-radius: 3px;
  padding: 1px 5px;
  font: 10.5px var(--font-mono, Consolas, monospace);
  color: var(--text, #f0f2e9);
}
.rk3d-fly-guide kbd:not(:first-child) {
  margin-left: 6px;
}
.rk3d-triad {
  position: absolute;
  left: 12px;
  bottom: 8px;
  width: 48px;
  height: 44px;
}
.rk3d-ruler {
  position: absolute;
  left: 22px;
  bottom: 14px;
  width: 210px;
  height: 30px;
}
.rk3d-ruler path {
  fill: none;
  stroke: var(--text-muted, #b1beb6);
  stroke-width: 1.1;
}
.rk3d-ruler text {
  fill: var(--text-muted, #b1beb6);
  font: 10.5px var(--font-mono, Consolas, monospace);
}
.rk3d-overlay-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}
.rk3d-size-handle, .rk3d-lift-handle, .rk3d-rot-handle, .rk3d-dimension { pointer-events: auto; }
.rk3d-size-handle { cursor: nwse-resize; }
.rk3d-size-handle[data-handle="size:top"], .rk3d-lift-handle { cursor: ns-resize; }
.rk3d-rot-handle, .rk3d-root.rk3d-editing canvas { cursor: grabbing; }
.rk3d-rot-handle { cursor: grab; }
.rk3d-root:not(.rk3d-editing):not(.rk3d-readonly) canvas[data-tool="translate"] { cursor: move; }
.rk3d-square { fill: #fafbf8; stroke: #33413e; stroke-width: 1.15; }
.rk3d-size-handle:hover .rk3d-square { fill: var(--accent, #efc376); }
.rk3d-lift-handle path { fill: #344341; stroke: #fafbf8; stroke-width: 1.4; }
.rk3d-lift-line, .rk3d-dimension-line { fill: none; stroke: var(--accent, #efc376); stroke-width: 1; }
.rk3d-lift-line { stroke-dasharray: 3 3; }
.rk3d-rotation-axis { fill: currentColor; font: 700 8px var(--font-mono, Consolas, monospace); text-anchor: middle; pointer-events: none; }
.rk3d-rot-handle path { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.rk3d-rot-handle circle, .rk3d-dimension rect, .rk3d-angle rect {
  fill: var(--surface-1, #1b2323);
  stroke: var(--line-strong, #52635b);
  stroke-width: 1;
}
.rk3d-rot-handle:hover circle, .rk3d-rot-handle.focus circle, .rk3d-dimension:hover rect, .rk3d-dimension:focus rect {
  stroke: var(--accent, #efc376);
}
.rk3d-dimension { cursor: text; outline: none; }
.rk3d-dimension text, .rk3d-angle text {
  fill: var(--accent, #efc376);
  font: 600 10.5px var(--font-mono, Consolas, monospace);
  text-anchor: middle;
  pointer-events: none;
}
.rk3d-dimension-input {
  position: absolute;
  z-index: 2;
  width: 76px;
  height: 26px;
  transform: translate(-50%, -50%);
  pointer-events: auto;
  color: var(--text, #f0f2e9);
  background: var(--surface-1, #1b2323);
  border: 1px solid var(--accent, #efc376);
  border-radius: 4px;
  font: 600 12px var(--font-mono, Consolas, monospace);
  text-align: center;
}
.rk3d-badge-line {
  fill: none;
  stroke: var(--text-muted, #b1beb6);
  stroke-width: 1.1;
}
.rk3d-badge-line.active {
  stroke: var(--accent, #efc376);
}
.rk3d-badge-box {
  fill: var(--surface-1, #1b2323);
  stroke: var(--line-strong, #52635b);
  stroke-width: 1.2;
}
.rk3d-badge-box.active {
  fill: var(--accent-wash, #41392b);
  stroke: var(--accent, #efc376);
}
.rk3d-badge-text {
  fill: var(--text, #f0f2e9);
  font: 600 10px var(--font-mono, Consolas, monospace);
  text-anchor: middle;
}
.rk3d-badge-text.active {
  fill: var(--accent, #efc376);
}
.rk3d-ov-badge {
  pointer-events: auto;
  cursor: pointer;
}
.rk3d-ov-badge rect {
  fill: var(--surface-1, #1b2323);
  stroke: var(--line-strong, #52635b);
  stroke-width: 1.15;
  opacity: 0.94;
}
.rk3d-ov-badge.sensor rect {
  stroke: var(--info, #4ee3cf);
}
.rk3d-ov-badge.connector rect {
  stroke: #f59e0b;
}
.rk3d-ov-badge.active rect,
.rk3d-ov-badge:hover rect {
  stroke: #fb923c;
  stroke-width: 1.65;
  fill: var(--accent-wash, #41392b);
}
.rk3d-ov-badge text {
  font: 600 9.5px var(--font-mono, Consolas, monospace);
  fill: var(--text, #f0f2e9);
  pointer-events: none;
}
.rk3d-ov-badge .rk3d-ov-sub {
  font-weight: 500;
  fill: var(--text-muted, #b1beb6);
}
.rk3d-ov-badge.active .rk3d-ov-sub {
  fill: var(--accent, #efc376);
}
.rk3d-ov-readout rect {
  fill: var(--surface-0, #131919);
  stroke: var(--line-strong, #52635b);
  stroke-width: 1;
  opacity: 0.92;
}
.rk3d-ov-readout text {
  font: 600 9.5px var(--font-mono, Consolas, monospace);
  text-anchor: middle;
  pointer-events: none;
}
.rk3d-ov-handle {
  pointer-events: auto;
  cursor: grab;
}
.rk3d-ov-handle[data-overlay-handle="pivot"],
.rk3d-ov-handle[data-overlay-handle="cable-waypoint"] {
  cursor: move;
}
.rk3d-ov-handle[data-overlay-handle="axis-cycle"],
.rk3d-ov-handle[data-overlay-handle="cable-add-waypoint"] {
  cursor: pointer;
}
.rk3d-ov-handle circle,
.rk3d-ov-handle polygon,
.rk3d-ov-handle rect {
  stroke-width: 1.5;
  transition: transform 90ms ease;
}
.rk3d-ov-handle:hover circle,
.rk3d-ov-handle:hover polygon,
.rk3d-ov-handle:hover rect {
  stroke: #ffffff;
  stroke-width: 2;
}
.rk3d-ov-handle text {
  font: 700 9px var(--font-mono, Consolas, monospace);
  text-anchor: middle;
  pointer-events: none;
}
.rk3d-root.rk3d-clean,
.rk3d-root.rk3d-clean:focus,
.rk3d-root.rk3d-clean:focus-visible {
  outline: none !important;
}
.rk3d-root.rk3d-clean .rk3d-readout,
.rk3d-root.rk3d-clean .rk3d-readout-design,
.rk3d-root.rk3d-clean .rk3d-viewcube,
.rk3d-root.rk3d-clean .rk3d-orbit-help,
.rk3d-root.rk3d-clean .rk3d-fly-guide,
.rk3d-root.rk3d-clean .rk3d-fly-aim,
.rk3d-root.rk3d-clean .rk3d-triad,
.rk3d-root.rk3d-clean .rk3d-ruler,
.rk3d-root.rk3d-clean .rk3d-unit {
  display: none !important;
}
`;

function ensureHudStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = HUD_CSS;
  document.head.appendChild(style);
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

export class ViewportHud {
  public readonly element: HTMLDivElement;
  private readonly readoutEl: HTMLDivElement;
  private readonly viewCubeEl: HTMLDivElement;
  private readonly bottomCenterEl: HTMLDivElement;
  private readonly aimEl: HTMLDivElement;
  private readonly triadSvg: SVGSVGElement;
  private readonly rulerSvg: SVGSVGElement;
  private readonly overlaySvg: SVGSVGElement;
  private readonly badgeLayer = svgEl("g");
  private readonly readoutLayer = svgEl("g");
  private readonly overlayHandleLayer = svgEl("g");
  private readonly handleLayer = svgEl("g");
  private readonly dimensionInput = document.createElement("input");
  private dimensionTarget: { id: string; axis: EditAxis } | null = null;
  private handleSignature = "";
  private overlayHandleSignature = "";
  private overlayBadgeSignature = "";
  private overlayReadoutSignature = "";
  private activeHandle: EditHandle | null = null;
  private activeOverlayHint: { x: number; y: number; text: string } | null = null;

  private mode: "world" | "design" = "world";
  private rulerVisible = true;
  private cameraState: CameraStateSnapshot = {
    mode: "orbit",
    projection: "perspective",
    view: "iso",
    speed: 1,
    pointerLocked: false,
  };

  constructor(private readonly callbacks: HudCallbacks) {
    ensureHudStyles();

    this.element = document.createElement("div");
    this.element.className = "rk3d-hud";

    this.overlaySvg = svgEl("svg", { class: "rk3d-overlay-svg", "aria-label": "3D handles and callouts" });
    this.overlaySvg.append(this.badgeLayer, this.readoutLayer, this.overlayHandleLayer, this.handleLayer);
    this.dimensionInput.className = "rk3d-dimension-input";
    this.dimensionInput.type = "number";
    this.dimensionInput.min = "0.1";
    this.dimensionInput.step = "any";
    this.dimensionInput.required = true;
    this.dimensionInput.hidden = true;
    this.dimensionInput.addEventListener("blur", () => this.closeDimensionEditor());
    this.dimensionInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.closeDimensionEditor();
      if (event.key !== "Enter" || !this.dimensionTarget) return;
      const value = this.dimensionInput.valueAsNumber;
      if (!Number.isFinite(value) || value < 0.1) { this.dimensionInput.reportValidity(); return; }
      const { id, axis } = this.dimensionTarget;
      this.closeDimensionEditor();
      this.callbacks.onDimensionCommit(id, axis, value);
      this.element.parentElement?.focus({ preventScroll: true });
    });
    this.readoutEl = document.createElement("div");
    this.viewCubeEl = this.buildViewCube();
    this.aimEl = document.createElement("div");
    this.aimEl.className = "rk3d-fly-aim";
    this.aimEl.style.display = "none";

    this.bottomCenterEl = document.createElement("div");

    this.triadSvg = svgEl("svg", { class: "rk3d-triad", viewBox: "-24 -24 48 48", "aria-hidden": "true" });
    this.rulerSvg = this.buildRuler();

    const unitEl = document.createElement("div");
    unitEl.className = "rk3d-unit";
    unitEl.textContent = "mm";

    this.element.append(
      this.overlaySvg,
      this.readoutEl,
      this.viewCubeEl,
      this.aimEl,
      this.bottomCenterEl,
      this.triadSvg,
      this.rulerSvg,
      unitEl,
      this.dimensionInput
    );

    this.syncStaticHud();
  }

  private buildViewCube(): HTMLDivElement {
    const wrap = document.createElement("div");
    wrap.className = "rk3d-viewcube";
    const svg = svgEl("svg", { viewBox: "0 0 83 73", role: "group", "aria-label": "View cube" });
    const faces: [ViewPreset, string, string, number, number][] = [
      ["top", "TOP", "40,3 76,19 42,36 7,20", 42, 23],
      ["front", "FRONT", "7,21 41,37 41,67 7,49", 24, 46],
      ["right", "RIGHT", "43,37 76,21 76,49 43,67", 59, 46],
    ];
    for (const [preset, label, pts, tx, ty] of faces) {
      const g = svgEl("g", {
        "data-face": preset,
        role: "button",
        tabindex: "0",
        "aria-label": `${label} view`,
        "aria-pressed": "false",
      });
      g.appendChild(svgEl("polygon", { points: pts }));
      const t = svgEl("text", { x: tx, y: ty });
      t.textContent = label;
      g.appendChild(t);
      g.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onViewPreset(preset);
      });
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          this.callbacks.onViewPreset(preset);
        }
      });
      svg.appendChild(g);
    }
    const isoBtn = document.createElement("button");
    isoBtn.type = "button";
    isoBtn.className = "rk3d-cube-iso";
    isoBtn.dataset.face = "iso";
    isoBtn.textContent = "Iso";
    isoBtn.setAttribute("aria-pressed", "true");
    isoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.callbacks.onViewPreset("iso");
    });

    wrap.append(svg, isoBtn);
    return wrap;
  }

  private buildRuler(): SVGSVGElement {
    const svg = svgEl("svg", { class: "rk3d-ruler", viewBox: "0 0 210 30", "aria-hidden": "true" });
    let d = "M2 14 H182";
    for (let i = 0; i <= 10; i++) {
      const x = 2 + i * 18;
      d += ` M${x} 14 V${i % 2 === 0 ? 5 : 9}`;
    }
    svg.appendChild(svgEl("path", { d }));
    const labels: [number, string][] = [
      [2, "0"],
      [86, "25"],
      [168, "50 mm"],
    ];
    for (const [x, txt] of labels) {
      const t = svgEl("text", { x, y: 27 });
      t.textContent = txt;
      svg.appendChild(t);
    }
    return svg;
  }

  setMode(mode: "world" | "design"): void {
    this.mode = mode;
    this.syncStaticHud();
  }

  setRulerVisible(visible: boolean): void {
    this.rulerVisible = visible;
    this.syncStaticHud();
  }

  setCameraState(state: CameraStateSnapshot): void {
    this.cameraState = state;
    this.syncStaticHud();
  }

  private syncStaticHud(): void {
    const { mode: camMode, projection, view, pointerLocked } = this.cameraState;
    const viewLabel = view === "free" ? "Free" : view.charAt(0).toUpperCase() + view.slice(1);
    const projLabel = projection === "perspective" ? "Perspective" : "Orthographic";
    const camLabel = camMode === "fly" ? "Fly" : "Orbit";

    if (this.mode === "design") {
      this.readoutEl.className = "rk3d-readout-design";
      this.readoutEl.innerHTML = `<b>Workplane</b><span>XY · ${viewLabel} · ${projLabel}</span>`;
    } else {
      this.readoutEl.className = "rk3d-readout";
      this.readoutEl.innerHTML = `<span class="rk3d-readout-dot"></span><span>${camLabel} · ${projLabel}</span>`;
    }

    // Perbarui status aktif View Cube
    this.viewCubeEl.querySelectorAll("[data-face]").forEach((el) => {
      const f = el.getAttribute("data-face");
      el.setAttribute("aria-pressed", String(f === view));
    });

    // Mode Fly HUD & crosshair
    if (camMode === "fly") {
      this.aimEl.style.display = "block";
      this.bottomCenterEl.className = "rk3d-fly-guide";
      this.bottomCenterEl.innerHTML = `
        <b>✈ Fly mode</b>
        <span>${pointerLocked ? "Mouse look active" : "Click canvas for mouse look"}</span>
        <div class="rk3d-fly-keys">
          <kbd>WASD</kbd> Move
          <kbd>Q/E</kbd> Down/up
          <kbd>Shift</kbd> Faster
          <kbd>ESC</kbd> Exit
        </div>
      `;
    } else {
      this.aimEl.style.display = "none";
      this.bottomCenterEl.className = "rk3d-orbit-help";
      this.bottomCenterEl.textContent = "Right-drag orbit · Middle-drag pan · Wheel zoom";
    }

    this.triadSvg.style.display = this.mode === "world" ? "block" : "none";
    this.rulerSvg.style.display = this.mode === "design" && this.rulerVisible ? "block" : "none";
  }

  private projectToPx(
    pt: THREE.Vector3,
    camera: THREE.Camera,
    width: number,
    height: number
  ): { x: number; y: number; visible: boolean } {
    const v = pt.clone().project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * width,
      y: (-v.y * 0.5 + 0.5) * height,
      visible: v.z >= -1 && v.z <= 1,
    };
  }

  /** Memperbarui orientasi mini-triad sumbu XYZ serta overlay handle dimensi / badge tiap frame. */
  updateFrame(
    camera: THREE.Camera,
    width: number,
    height: number,
    selectedObj: SceneObject | null,
    frame: EditFrame | null,
    badges: { id: string; badge: string; anchor: THREE.Vector3; selected: boolean }[],
    rotationFocus: boolean,
    overlay?: OverlayFrameProjection | null,
  ): void {
    // 1. Mini axis triad (hanya mode world)
    if (this.mode === "world") {
      const invQ = camera.quaternion.clone().invert();
      const axes: [AxisName, THREE.Vector3, string][] = [
        ["x", new THREE.Vector3(1, 0, 0), "var(--wire-red, #eb7d65)"],
        ["y", new THREE.Vector3(0, 1, 0), "var(--live, #99d9b1)"],
        ["z", new THREE.Vector3(0, 0, 1), "var(--info, #8fcecc)"],
      ];
      const projected = axes
        .map(([name, vec, color]) => {
          const p = vec.clone().applyQuaternion(invQ);
          return { name, x: p.x * 16, y: -p.y * 16, z: p.z, color };
        })
        .sort((a, b) => a.z - b.z);

      this.triadSvg.innerHTML = "";
      for (const a of projected) {
        this.triadSvg.appendChild(
          svgEl("line", { x1: 0, y1: 0, x2: a.x.toFixed(1), y2: a.y.toFixed(1), stroke: a.color, "stroke-width": 1.4 })
        );
        const t = svgEl("text", {
          x: (a.x * 1.28).toFixed(1),
          y: (a.y * 1.28 + 3).toFixed(1),
          fill: a.color,
          "font-size": 8,
          "font-family": "var(--font-mono, Consolas, monospace)",
          "text-anchor": "middle",
        });
        t.textContent = a.name;
        this.triadSvg.appendChild(t);
      }
    }

    // 2. Overlay SVG (sensor/connector callouts, angle/laser readouts, interactive visual handles)
    this.overlaySvg.setAttribute("viewBox", `0 0 ${Math.max(1, width)} ${Math.max(1, height)}`);

    const clampPx = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), v));
    const hasRichOverlays = Boolean(overlay && (overlay.badges.length > 0 || overlay.readouts.length > 0 || overlay.handles.length > 0));

    if (hasRichOverlays && overlay) {
      // Fan badges radially around their screen-space centroid so pills NEVER stack into a cluttered tower
      // or cover the top simulation banner ("Stop the simulation to edit", top 42 px).
      const handleObjectIds = new Set(overlay.handles.flatMap((h) => ("objectId" in h ? [h.objectId] : [])));
      const projectedBadges = overlay.badges
        .map((b) => ({ b, p: this.projectToPx(b.anchor, camera, width, height) }))
        .filter(({ p }) => p.visible);

      const badgeSig = JSON.stringify([
        width,
        height,
        selectedObj?.id ?? "",
        frame ? [Math.round(frame.center.x), Math.round(frame.center.y), Math.round(frame.center.z)] : null,
        projectedBadges.map(({ b, p }) => [
          b.id,
          b.label,
          b.detail ?? "",
          b.liveColor ?? "",
          b.selected ? 1 : 0,
          Math.round(p.x * 2),
          Math.round(p.y * 2),
        ]),
        overlay.readouts.map((r) => [r.id, r.text]),
        overlay.handles.map((h) => h.kind),
      ]);

      if (badgeSig !== this.overlayBadgeSignature) {
        this.overlayBadgeSignature = badgeSig;
        this.badgeLayer.replaceChildren();
        const cx = projectedBadges.reduce((acc, item) => acc + item.p.x, 0) / Math.max(1, projectedBadges.length);
        const cy = projectedBadges.reduce((acc, item) => acc + item.p.y, 0) / Math.max(1, projectedBadges.length);

        const placed: { x: number; y: number; w: number; h: number }[] = [];
        // Reserve keep-out rectangles for readouts, 3D overlay handles, and selected object's edit handles
        const obstacles: { x: number; y: number; w: number; h: number }[] = [];
        for (const r of overlay.readouts) {
          const rp = this.projectToPx(r.anchor, camera, width, height);
          if (!rp.visible) continue;
          const rw = Math.max(40, r.text.length * 6.0 + 16);
          obstacles.push({ x: clampPx(rp.x, rw / 2 + 6, width - rw / 2 - 6), y: clampPx(rp.y, 14, height - 30), w: rw + 8, h: 26 });
        }
        for (const h of overlay.handles) {
          const hp = this.projectToPx(h.anchor, camera, width, height);
          if (!hp.visible) continue;
          obstacles.push({ x: clampPx(hp.x, 18, width - 18), y: clampPx(hp.y, 18, height - 26), w: 68, h: 36 });
        }
        if (selectedObj && frame) {
          const sp = this.projectToPx(frame.center, camera, width, height);
          if (sp.visible) {
            obstacles.push({ x: sp.x, y: sp.y, w: 174, h: 138 });
          }
        }

        const minTopY = 50;
        const maxBotY = Math.max(minTopY + 20, height - 42);

        // Place left-to-right so horizontal spreading stays deterministic and readable
        const ordered = [...projectedBadges].sort((a, b) => a.p.x - b.p.x);
        for (const { b, p } of ordered) {
          // When an object is selected with live 3D edit handles, keep its badge unobtrusive and tucked to the side
          const hasOwnHandles = b.selected && handleObjectIds.has(b.objectId);
          const head = b.badge ? `${b.badge} · ${b.label}` : b.label;
          const sub = b.detail ?? "";
          const compact = !b.selected && projectedBadges.length >= 4;
          const textOneLine = sub ? `${head} · ${sub}` : head;
          const pillW = compact
            ? Math.min(185, Math.max(76, textOneLine.length * 5.6 + 22))
            : Math.min(200, Math.max(88, Math.max(head.length * 5.9, sub.length * 5.5) + 22));
          const pillH = compact || !sub ? 20 : 30;

          // Fan radially outward from centroid so left sensors go left, right connectors go right
          const dx = p.x - cx;
          const dy = p.y - cy;
          const radialX = dx < -12 ? -Math.min(130, pillW * 0.78) : dx > 12 ? Math.min(130, pillW * 0.78) : 0;
          const radialY = hasOwnHandles ? -74 : dy > 14 ? 58 : -48;

          let ox = clampPx(p.x + radialX, pillW / 2 + 12, width - pillW / 2 - 96);
          let oy = clampPx(p.y + radialY, minTopY, maxBotY);

          const collides = (tx: number, ty: number) =>
            placed.some((r) => Math.abs(r.x - tx) < (r.w + pillW) * 0.5 + 6 && Math.abs(r.y - ty) < (r.h + pillH) * 0.5 + 5) ||
            obstacles.some((r) => Math.abs(r.x - tx) < (r.w + pillW) * 0.5 + 4 && Math.abs(r.y - ty) < (r.h + pillH) * 0.5 + 4);

          if (collides(ox, oy)) {
            const stepY = pillH + 7;
            const stepX = pillW * 0.72;
            const candidates: [number, number][] = [
              [ox - stepX, oy],
              [ox + stepX, oy],
              [ox, oy - stepY],
              [ox, oy + stepY],
              [ox - stepX, oy - stepY],
              [ox + stepX, oy - stepY],
              [ox - stepX, oy + stepY],
              [ox + stepX, oy + stepY],
              [ox - stepX * 1.45, oy],
              [ox + stepX * 1.45, oy],
              [ox, oy - 2 * stepY],
              [ox, oy + 2 * stepY],
              [ox - stepX, oy - 2 * stepY],
              [ox + stepX, oy - 2 * stepY],
              [ox - stepX, oy + 2 * stepY],
              [ox + stepX, oy + 2 * stepY],
              [ox, oy + 3 * stepY],
              [ox, oy - 3 * stepY],
            ];
            for (const [cxTry, cyTry] of candidates) {
              const tx = clampPx(cxTry, pillW / 2 + 12, width - pillW / 2 - 96);
              const ty = clampPx(cyTry, minTopY, maxBotY);
              if (!collides(tx, ty)) {
                ox = tx;
                oy = ty;
                break;
              }
            }
          }
          placed.push({ x: ox, y: oy, w: pillW, h: pillH });

          const cls = `rk3d-ov-badge ${b.category}${b.selected ? " active" : ""}`;
          const lineCls = `rk3d-badge-line${b.selected ? " active" : ""}`;
          const edgeY = oy < p.y ? oy + pillH * 0.5 : oy - pillH * 0.5;
          this.badgeLayer.appendChild(
            svgEl("path", {
              class: lineCls,
              d: `M${p.x.toFixed(1)} ${p.y.toFixed(1)} L${ox.toFixed(1)} ${edgeY.toFixed(1)}`,
            }),
          );
          const g = svgEl("g", {
            class: cls,
            role: "button",
            tabindex: "0",
            "data-overlay-badge": b.id,
            "data-object-id": b.objectId,
            "aria-label": `${b.label}${sub ? ` ${sub}` : ""}`,
          });
          const left = ox - pillW / 2;
          const top = oy - pillH / 2;
          g.appendChild(svgEl("rect", { x: left.toFixed(1), y: top.toFixed(1), width: pillW.toFixed(1), height: pillH, rx: 5 }));

          const dotColor = b.liveColor ?? (b.category === "sensor" ? "#4ee3cf" : b.category === "connector" ? "#f59e0b" : "#efc376");
          g.appendChild(svgEl("circle", { cx: (left + 9).toFixed(1), cy: (top + 10).toFixed(1), r: 3.3, fill: dotColor }));

          if (compact || !sub) {
            const t1 = svgEl("text", { x: (left + 16.5).toFixed(1), y: (top + 13.3).toFixed(1) });
            t1.textContent = textOneLine.length > 30 ? `${textOneLine.slice(0, 29)}…` : textOneLine;
            g.appendChild(t1);
          } else {
            const t1 = svgEl("text", { x: (left + 16.5).toFixed(1), y: (top + 12.8).toFixed(1) });
            t1.textContent = head;
            g.appendChild(t1);
            const t2 = svgEl("text", { class: "rk3d-ov-sub", x: (left + 16.5).toFixed(1), y: (top + 24.5).toFixed(1) });
            t2.textContent = sub;
            g.appendChild(t2);
          }

          g.addEventListener("pointerdown", (ev) => {
            ev.stopPropagation();
          });
          g.addEventListener("click", (ev) => {
            ev.stopPropagation();
            this.callbacks.onOverlaySelect?.(b.objectId, ev);
          });
          this.badgeLayer.appendChild(g);
        }
      }

      // Precision readout callouts at laser hit dots, angle needle tips, and slider endpoints (signature-cached!)
      const projectedReadouts = overlay.readouts
        .map((r) => ({ r, p: this.projectToPx(r.anchor, camera, width, height) }))
        .filter(({ p }) => p.visible);
      const readoutSig = JSON.stringify([
        projectedReadouts.map(({ r, p }) => [r.id, r.text, r.color ?? "", Math.round(p.x * 2), Math.round(p.y * 2)]),
        this.activeOverlayHint ? [this.activeOverlayHint.text, Math.round(this.activeOverlayHint.x), Math.round(this.activeOverlayHint.y)] : null,
      ]);
      if (readoutSig !== this.overlayReadoutSignature) {
        this.overlayReadoutSignature = readoutSig;
        this.readoutLayer.replaceChildren();
        for (const { r, p } of projectedReadouts) {
          const wBox = Math.max(36, r.text.length * 6.0 + 12);
          const rx = clampPx(p.x, wBox / 2 + 6, width - wBox / 2 - 6);
          const ry = clampPx(p.y, 14, height - 30);
          const g = svgEl("g", { class: "rk3d-ov-readout", "data-overlay-readout": r.id });
          const rect = svgEl("rect", { x: (rx - wBox / 2).toFixed(1), y: (ry - 9).toFixed(1), width: wBox.toFixed(1), height: 18, rx: 4 });
          if (r.color) rect.setAttribute("stroke", r.color);
          const t = svgEl("text", { x: rx.toFixed(1), y: (ry + 3.2).toFixed(1), fill: r.color ?? "var(--accent, #efc376)" });
          t.textContent = r.text;
          g.append(rect, t);
          this.readoutLayer.appendChild(g);
        }
        if (this.activeOverlayHint) {
          const hint = svgEl("g", { class: "rk3d-angle", "data-overlay": "overlay-hint" });
          this.addPill(
            hint,
            this.activeOverlayHint.text,
            clampPx(this.activeOverlayHint.x, 48, width - 48),
            clampPx(this.activeOverlayHint.y - 22, 16, height - 24),
          );
          this.readoutLayer.appendChild(hint);
        }
      }

      this.renderOverlayHandles(overlay.handles, camera, width, height);
    } else {
      this.overlayBadgeSignature = "";
      this.overlayReadoutSignature = "";
      this.badgeLayer.replaceChildren();
      this.readoutLayer.replaceChildren();
      this.overlayHandleLayer.replaceChildren();
      this.overlayHandleSignature = "";
      if (this.mode === "world" && badges.length > 0) {
        for (const b of badges) {
          const p = this.projectToPx(b.anchor, camera, width, height);
          if (!p.visible) continue;
          const ox = p.x - 44;
          const oy = p.y - 34;
          const cls = b.selected ? " active" : "";
          this.badgeLayer.appendChild(
            svgEl("path", {
              class: `rk3d-badge-line${cls}`,
              d: `M${p.x.toFixed(1)} ${p.y.toFixed(1)} L${(ox + 15).toFixed(1)} ${(oy + 10).toFixed(1)}`,
            })
          );
          this.badgeLayer.appendChild(
            svgEl("rect", {
              class: `rk3d-badge-box${cls}`,
              x: (ox - 16).toFixed(1),
              y: (oy - 10).toFixed(1),
              width: 32,
              height: 20,
              rx: 4,
            })
          );
          const txt = svgEl("text", {
            class: `rk3d-badge-text${cls}`,
            x: ox.toFixed(1),
            y: (oy + 3.5).toFixed(1),
          });
          txt.textContent = b.badge;
          this.badgeLayer.appendChild(txt);
        }
      }
      if (this.activeOverlayHint) {
        const hint = svgEl("g", { class: "rk3d-angle", "data-overlay": "overlay-hint" });
        this.addPill(
          hint,
          this.activeOverlayHint.text,
          clampPx(this.activeOverlayHint.x, 48, width - 48),
          clampPx(this.activeOverlayHint.y - 22, 16, height - 24),
        );
        this.readoutLayer.appendChild(hint);
      }
    }

    if (!selectedObj || !frame) {
      this.handleLayer.replaceChildren();
      this.handleSignature = "";
      this.closeDimensionEditor();
      return;
    }
    if (this.dimensionTarget?.id !== selectedObj.id) this.closeDimensionEditor();
    const signature = JSON.stringify([
      selectedObj.id, objectSize(selectedObj), selectedObj.transform.rotationDeg, selectedObj.transform.position[2],
      frame.center.toArray(), frame.half.toArray(), frame.rotation.toArray(),
      camera.matrixWorld.elements, camera.projectionMatrix.elements, width, height, rotationFocus, this.activeHandle,
    ]);
    if (signature !== this.handleSignature) {
      this.handleSignature = signature;
      this.renderHandles(selectedObj, frame, camera, width, height, rotationFocus);
    }
  }

  private attachHandle(el: SVGElement, handle: EditHandle): void {
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.closeDimensionEditor();
      this.callbacks.onHandlePointerDown(handle, e);
    });
  }

  setActiveHandle(handle: EditHandle | null): void {
    this.activeHandle = handle;
  }

  setActiveOverlayHint(hint: { x: number; y: number; text: string } | null): void {
    this.activeOverlayHint = hint;
  }

  private renderOverlayHandles(handles: readonly OverlayHandleSpec[], camera: THREE.Camera, width: number, height: number): void {
    if (handles.length === 0) {
      if (this.overlayHandleLayer.childNodes.length) this.overlayHandleLayer.replaceChildren();
      this.overlayHandleSignature = "";
      return;
    }
    const projected = handles
      .map((h) => ({ h, p: this.projectToPx(h.anchor, camera, width, height) }))
      .filter(({ p }) => p.visible);

    const sig = JSON.stringify(
      projected.map(({ h, p }) => ["itemId" in h ? h.itemId : h.cableId, h.kind, h.label, Math.round(p.x * 2), Math.round(p.y * 2)]),
    );
    if (sig === this.overlayHandleSignature) return;
    this.overlayHandleSignature = sig;

    const clampPx = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), v));
    this.overlayHandleLayer.replaceChildren();
    for (const { h, p } of projected) {
      const px = clampPx(p.x, 18, width - 18);
      const py = clampPx(p.y, 18, height - 26);
      const itemKey = "itemId" in h ? h.itemId : h.cableId;
      const g = svgEl("g", {
        class: "rk3d-ov-handle",
        role: "button",
        tabindex: "0",
        "data-overlay-handle": h.kind,
        "data-overlay-item": itemKey,
        "aria-label": h.label,
        transform: `translate(${px.toFixed(1)} ${py.toFixed(1)})`,
      });
      if (h.kind === "angle-start" || h.kind === "angle-end") {
        const fill = h.kind === "angle-start" ? "#f59e0b" : "#fb923c";
        const textFill = "var(--accent, #fb923c)";
        const pivPx = this.projectToPx(h.pivotWorld, camera, width, height);
        const dx = px - pivPx.x;
        const dy = py - pivPx.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const ox = (dx / len) * 32;
        const oy = (dy / len) * 20;
        g.append(
          svgEl("circle", { r: 10, fill: "transparent" }),
          svgEl("circle", { r: 6.5, fill, stroke: "var(--surface-0, #1b2323)" }),
        );
        const wLbl = Math.max(50, h.label.length * 5.8 + 10);
        const pill = svgEl("rect", {
          x: (ox - wLbl / 2).toFixed(1),
          y: (oy - 7.5).toFixed(1),
          width: wLbl.toFixed(1),
          height: 15,
          rx: 3.5,
          fill: "var(--surface-1, #1b2323)",
          stroke: textFill,
        });
        const txt = svgEl("text", { x: ox.toFixed(1), y: (oy + 3.2).toFixed(1), fill: textFill });
        txt.textContent = h.label;
        g.append(pill, txt);
      } else if (h.kind === "pivot") {
        g.append(
          svgEl("circle", { r: 10, fill: "transparent" }),
          svgEl("circle", { r: 6, fill: "#38bdf8", stroke: "var(--surface-0, #1b2323)" }),
          svgEl("circle", { r: 2, fill: "#ffffff" }),
        );
      } else if (h.kind === "stroke" || h.kind === "range") {
        const fill = h.kind === "range" ? "#2dd4bf" : "#f59e0b";
        const textFill = h.kind === "range" ? "var(--info, #4ee3cf)" : "var(--accent, #f59e0b)";
        g.append(
          svgEl("circle", { r: 11, fill: "transparent" }),
          svgEl("polygon", { points: "0,-7 7,0 0,7 -7,0", fill, stroke: "var(--surface-0, #1b2323)" }),
        );
        const wLbl = Math.max(54, h.label.length * 5.8 + 10);
        const pill = svgEl("rect", {
          x: (-wLbl / 2).toFixed(1),
          y: 11,
          width: wLbl.toFixed(1),
          height: 15,
          rx: 3.5,
          fill: "var(--surface-1, #1b2323)",
          stroke: textFill,
        });
        const txt = svgEl("text", { x: 0, y: 21.5, fill: textFill });
        txt.textContent = h.label;
        g.append(pill, txt);
      } else if (h.kind === "axis-cycle") {
        const wLbl = Math.max(48, (h.label.length + 2) * 5.8 + 10);
        g.append(
          svgEl("rect", {
            x: (-wLbl / 2).toFixed(1),
            y: -9,
            width: wLbl.toFixed(1),
            height: 18,
            rx: 4,
            fill: "var(--surface-1, #1b2323)",
            stroke: "var(--info, #4ee3cf)",
          }),
        );
        const txt = svgEl("text", { x: 0, y: 3.2, fill: "var(--info, #4ee3cf)" });
        txt.textContent = `${h.label} ↻`;
        g.append(txt);
      } else if (h.kind === "cable-waypoint") {
        g.append(
          svgEl("circle", { r: 11, fill: "transparent" }),
          svgEl("circle", { r: 6.5, fill: "#efc376", stroke: "var(--surface-0, #131919)" }),
          svgEl("circle", { r: 2.2, fill: "#131919" }),
        );
        const wLbl = Math.max(36, h.label.length * 5.8 + 8);
        const pill = svgEl("rect", {
          x: (-wLbl / 2).toFixed(1),
          y: -24,
          width: wLbl.toFixed(1),
          height: 14,
          rx: 3.5,
          fill: "var(--surface-1, #1b2323)",
          stroke: "#efc376",
        });
        const txt = svgEl("text", { x: 0, y: -14, fill: "#efc376" });
        txt.textContent = h.label;
        g.append(pill, txt);
      } else if (h.kind === "cable-add-waypoint") {
        g.append(
          svgEl("circle", { r: 10, fill: "transparent" }),
          svgEl("circle", { r: 6, fill: "var(--surface-1, #1b2323)", stroke: "var(--info, #4ee3cf)" }),
        );
        const txt = svgEl("text", { x: 0, y: 3.2, fill: "var(--info, #4ee3cf)" });
        txt.textContent = "+";
        g.append(txt);
      }
      g.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        this.closeDimensionEditor();
        this.callbacks.onOverlayHandlePointerDown?.(h, ev);
      });
      this.overlayHandleLayer.appendChild(g);
    }
  }

  closeDimensionEditor(): void {
    this.dimensionTarget = null;
    this.dimensionInput.hidden = true;
  }

  private openDimensionEditor(id: string, axis: EditAxis, x: number, y: number, value: number): void {
    this.dimensionTarget = { id, axis };
    const input = this.dimensionInput;
    input.setAttribute("aria-label", `Set size ${["X", "Y", "Z"][axis]}`);
    input.style.left = `${x}px`;
    input.style.top = `${y}px`;
    input.value = String(Number(value.toFixed(4)));
    input.hidden = false;
    input.focus({ preventScroll: true });
    input.select();
  }

  private renderHandles(
    obj: SceneObject,
    frame: EditFrame,
    camera: THREE.Camera,
    width: number,
    height: number,
    rotationFocus: boolean,
  ): void {
    const layer = svgEl("g");
    const project = (sides: readonly number[]) => this.projectToPx(editPoint(frame, sides), camera, width, height);
    const clamp = (value: number, pad: number, span: number) => Math.max(pad, Math.min(span - pad, value));
    const dims = objectSize(obj);
    const isConveyor = obj.kind === "shape" && obj.shape === "conveyor";
    const center = project([0, 0, 0]);
    const top = project([0, 0, 1]);
    const bottom = project([0, 0, -1]);
    const squares: { sides: ResizeSides; anchor: ResizeSides; key: string; label: string; corner?: boolean }[] = [
      { sides: [-1, -1, 0], anchor: [-1, -1, -1], key: "corner:-1:-1", label: "Resize corner −X −Y", corner: true },
      { sides: [1, -1, 0], anchor: [1, -1, -1], key: "corner:1:-1", label: "Resize corner +X −Y", corner: true },
      { sides: [1, 1, 0], anchor: [1, 1, -1], key: "corner:1:1", label: "Resize corner +X +Y", corner: true },
      { sides: [-1, 1, 0], anchor: [-1, 1, -1], key: "corner:-1:1", label: "Resize corner −X +Y", corner: true },
      { sides: [-1, 0, 0], anchor: [-1, 0, -1], key: "edge:-1:0", label: "Resize −X" },
      { sides: [1, 0, 0], anchor: [1, 0, -1], key: "edge:1:0", label: "Resize +X" },
      { sides: [0, -1, 0], anchor: [0, -1, -1], key: "edge:0:-1", label: "Resize −Y" },
      { sides: [0, 1, 0], anchor: [0, 1, -1], key: "edge:0:1", label: "Resize +Y" },
      { sides: [0, 0, 1], anchor: [0, 0, 1], key: "top", label: "Resize height" },
    ];

    // Place dimensions outside the silhouette with room for the input to use the same position.
    const outline = squares.filter(({ corner }) => corner).map(({ anchor }) => project(anchor));
    const left = Math.min(...outline.map((pt) => pt.x));
    const right = Math.max(...outline.map((pt) => pt.x));
    const low = Math.max(...outline.map((pt) => pt.y));
    const labels = [
      { point: project([1, 0, -1]), x: center.x + 33, y: low + 24, name: "L" },
      { point: project([0, 1, -1]), x: center.x - 46, y: low + 24, name: "W" },
      { point: top, x: right + 48, y: (top.y + bottom.y) / 2, name: "H" },
    ] as const;
    labels.forEach(({ point, x, y, name }, i) => {
      if (isConveyor || !point.visible) return;
      const px = clamp(x, 44, width);
      const py = THREE.MathUtils.clamp(y, 15, Math.max(15, height - 44));
      const axis = i as EditAxis;
      const value = dims[axis];
      const label = `${name} ${Number(value.toFixed(2))} mm`;
      layer.append(svgEl("path", { class: "rk3d-dimension-line", "data-overlay": `dimension-line:${axis}`, d: `M${point.x} ${point.y}L${px} ${py}` }));
      const pill = svgEl("g", {
        class: "rk3d-dimension", role: "button", tabindex: 0, "aria-label": `Edit dimension ${name}`, "data-dimension": i,
        "data-id": obj.id, "data-x": px, "data-y": py, "data-value": value,
      });
      this.addPill(pill, label, px, py);
      const open = () => this.openDimensionEditor(pill.dataset.id!, axis, Number(pill.dataset.x), Number(pill.dataset.y), Number(pill.dataset.value));
      pill.addEventListener("click", open);
      pill.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
      });
      layer.append(pill);
    });

    for (const { sides, anchor, key, label, corner } of isConveyor ? [] : squares) {
      const pt = project(anchor);
      if (!pt.visible) continue;
      const g = svgEl("g", { class: "rk3d-size-handle", "data-handle": `size:${key}`, role: "button", "aria-label": label });
      const size = corner || key === "top" ? 9 : 7;
      g.append(
        svgEl("rect", { x: pt.x - 6, y: pt.y - 6, width: 12, height: 12, fill: "transparent" }),
        svgEl("rect", { class: "rk3d-square", x: pt.x - size / 2, y: pt.y - size / 2, width: size, height: size }),
      );
      this.attachHandle(g, { type: "size", sides });
      layer.append(g);
    }

    if (top.visible) {
      const liftY = clamp(top.y - 30, 16, height);
      layer.append(svgEl("path", { class: "rk3d-lift-line", "data-overlay": "lift-line", d: `M${top.x} ${top.y - 7}V${liftY + 5}` }));
      const lift = svgEl("g", { class: "rk3d-lift-handle", "data-handle": "lift:2", role: "button", "aria-label": "Lift Z", transform: `translate(${top.x} ${liftY})` });
      lift.append(svgEl("path", { d: "M0 -8L7 5Q0 9 -7 5Z" }));
      this.attachHandle(lift, { type: "lift" });
      layer.append(lift);
    }

    const rotationControls = [
      { x: left - 23, y: center.y, color: "var(--wire-red, #eb7d65)", label: "X" },
      { x: right + 23, y: Math.min(center.y, top.y) - 18, color: "var(--live, #99d9b1)", label: "Y" },
      { x: center.x - 36, y: Math.min(top.y - 28, center.y - 29), color: "var(--info, #8fcecc)", label: "Z" },
    ] as const;
    rotationControls.forEach(({ x, y, color, label }, i) => {
      if (!center.visible) return;
      const px = clamp(x, 16, width);
      const py = clamp(y, 16, height);
      const axis = i as EditAxis;
      const g = svgEl("g", {
        class: `rk3d-rot-handle${rotationFocus ? " focus" : ""}`, "data-handle": `rot:${axis}`, role: "button",
        "aria-label": `Rotate ${label}`, transform: `translate(${px} ${py})`, color,
      });
      const axisLabel = svgEl("text", { class: "rk3d-rotation-axis", x: 0, y: 3 });
      axisLabel.textContent = label;
      g.append(svgEl("circle", { r: 11 }), svgEl("path", { d: "M-6 4A7.5 7.5 0 1 1 7 -1M4 -3L7 0 9 -5" }), axisLabel);
      this.attachHandle(g, { type: "rotate", axis });
      layer.append(g);
      if (this.activeHandle?.type === "rotate" && this.activeHandle.axis === axis) {
        const angle = svgEl("g", { class: "rk3d-angle", "data-overlay": "angle" });
        this.addPill(angle, `${label} ${obj.transform.rotationDeg[axis]}°`, clamp(px + 35, 40, width), clamp(py - 17, 11, height));
        layer.append(angle);
      }
    });
    this.syncHandles(layer);
  }

  // Updating the existing SVG nodes preserves focus and the browser's pointer-down target.
  private syncHandles(next: SVGGElement): void {
    const key = (element: Element) =>
      element.getAttribute("data-handle") ?? element.getAttribute("data-dimension") ?? element.getAttribute("data-overlay");
    const previous = new Map(Array.from(this.handleLayer.children, (element) => [key(element), element]));
    const update = (element: Element, values: Element) => {
      for (const attr of values.attributes) {
        if (element.getAttribute(attr.name) !== attr.value) element.setAttribute(attr.name, attr.value);
      }
      if (values.children.length) Array.from(values.children).forEach((child, index) => update(element.children[index]!, child));
      else if (element.textContent !== values.textContent) element.textContent = values.textContent;
    };
    Array.from(next.children).forEach((node, i) => {
      const id = key(node);
      const element = previous.get(id) ?? node;
      previous.delete(id);
      if (element !== node) update(element, node);
      const at = this.handleLayer.children.item(i);
      if (at !== element) this.handleLayer.insertBefore(element, at);
    });
    previous.forEach((element) => element.remove());
  }

  private addPill(group: SVGGElement, label: string, x: number, y: number): void {
    const width = Math.max(58, label.length * 6.1 + 12);
    group.append(svgEl("rect", { x: x - width / 2, y: y - 10, width, height: 20, rx: 4 }));
    const text = svgEl("text", { x, y: y + 3.5 });
    text.textContent = label;
    group.append(text);
  }

  dispose(): void {
    this.element.remove();
  }
}
