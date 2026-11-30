// [Diubah oleh Codex - 2026-11-29] Menyimpan posisi, ukuran, dan status maximized jendela di userData.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const DEFAULT_WINDOW_STATE = Object.freeze({
  width: 1440,
  height: 900,
  minWidth: 1100,
  minHeight: 640,
  isMaximized: false,
});

function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Compute visible intersection area between two rectangles.
 */
function intersectionArea(a, b) {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return xOverlap * yOverlap;
}

/**
 * Clamp and validate saved bounds against the currently connected displays so
 * the window always opens visibly on screen and fits the active display.
 */
export function resolveWindowBounds(saved, displays, primaryWorkArea) {
  const work = primaryWorkArea ?? { x: 0, y: 0, width: 1440, height: 900 };
  const minW = Math.min(DEFAULT_WINDOW_STATE.minWidth, work.width);
  const minH = Math.min(DEFAULT_WINDOW_STATE.minHeight, work.height);

  const rawWidth = isFiniteNumber(saved?.width) ? Math.round(saved.width) : DEFAULT_WINDOW_STATE.width;
  const rawHeight = isFiniteNumber(saved?.height) ? Math.round(saved.height) : DEFAULT_WINDOW_STATE.height;

  const width = Math.max(minW, Math.min(rawWidth, work.width));
  const height = Math.max(minH, Math.min(rawHeight, work.height));
  const isMaximized = Boolean(saved?.isMaximized);

  if (isFiniteNumber(saved?.x) && isFiniteNumber(saved?.y)) {
    const candidate = {
      x: Math.round(saved.x),
      y: Math.round(saved.y),
      width,
      height,
    };
    const areas = Array.isArray(displays) && displays.length > 0 ? displays.map((d) => d.workArea ?? d) : [work];
    const isVisible = areas.some((area) => {
      // Keep at least a 160x80 region (including top title bar) visible on a display.
      const topStrip = { x: candidate.x, y: candidate.y, width: candidate.width, height: Math.min(candidate.height, 80) };
      return intersectionArea(candidate, area) >= 160 * 80 && intersectionArea(topStrip, area) >= 120 * 24;
    });
    if (isVisible) {
      return { ...candidate, isMaximized };
    }
  }

  return {
    x: Math.round(work.x + Math.max(0, (work.width - width) / 2)),
    y: Math.round(work.y + Math.max(0, (work.height - height) / 2)),
    width,
    height,
    isMaximized,
  };
}

export function loadWindowState(filePath, displays, primaryWorkArea) {
  let saved = null;
  try {
    const text = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object") {
      saved = parsed;
    }
  } catch {
    // First launch or unreadable state file: fall back cleanly to defaults.
  }
  return resolveWindowBounds(saved, displays, primaryWorkArea);
}

export function saveWindowState(filePath, state) {
  try {
    mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp.${process.pid}`;
    writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal: failing to persist window geometry should never block exit.
  }
}

export function trackWindowState(win, filePath, initialState) {
  let normalBounds = {
    x: initialState.x,
    y: initialState.y,
    width: initialState.width,
    height: initialState.height,
  };
  let isMaximized = Boolean(initialState.isMaximized);
  let timer = null;

  const capture = () => {
    if (win.isDestroyed()) return;
    isMaximized = win.isMaximized();
    if (!isMaximized && !win.isMinimized()) {
      normalBounds = win.getNormalBounds();
    }
  };

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    capture();
    saveWindowState(filePath, {
      x: normalBounds.x,
      y: normalBounds.y,
      width: normalBounds.width,
      height: normalBounds.height,
      isMaximized,
    });
  };

  const scheduleSave = () => {
    capture();
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 250);
  };

  win.on("resize", scheduleSave);
  win.on("move", scheduleSave);
  win.on("maximize", scheduleSave);
  win.on("unmaximize", scheduleSave);
  win.on("close", flush);
}
