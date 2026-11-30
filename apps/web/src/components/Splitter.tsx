// [Diubah oleh Gemini - 2026-11-29] Accessible draggable panel splitter (pointer + keyboard + dblclick reset).
import { useRef, useState } from "react";

export interface SplitterProps {
  orientation: "vertical" | "horizontal";
  label: string;
  /** Current size in px or % (used for ARIA and as drag start fallback). */
  value: number;
  min: number;
  max: number;
  unit: "px" | "%";
  /** 1 = dragging right/down increases value; -1 = dragging left/up increases value. */
  direction?: 1 | -1;
  /** Keyboard step in pixels (converted to % via measureEl when unit === "%"). Defaults to 12. */
  stepPx?: number;
  /** Returns the container element used to measure width/height (needed for "%" and actual px). */
  measureEl?: () => HTMLElement | null;
  /** Returns the current live rendered value (e.g. when dockH starts from CSS clamp). */
  measureValue?: () => number;
  className?: string;
  onChange: (next: number) => void;
  onReset: () => void;
}

/**
 * 1 px visual separator with an expanded pointer hit area, focusable with arrow keys
 * and double-click to reset to the default layout size.
 */
export function Splitter({
  orientation,
  label,
  value,
  min,
  max,
  unit,
  direction = 1,
  stepPx = 12,
  measureEl,
  measureValue,
  className,
  onChange,
  onReset,
}: SplitterProps) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startPos: number;
    startVal: number;
    containerPx: number;
  } | null>(null);

  const clamp = (n: number) => Math.round(Math.min(max, Math.max(min, n)) * 10) / 10;

  const endDrag = (el?: HTMLElement | null, pointerId?: number) => {
    if (!dragRef.current) return;
    if (el && pointerId !== undefined && el.hasPointerCapture(pointerId)) {
      try {
        el.releasePointerCapture(pointerId);
      } catch {
        // Ignore if capture was already lost.
      }
    }
    dragRef.current = null;
    setDragging(false);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const startVal = measureValue ? measureValue() : value;
    const container = measureEl?.();
    const containerPx = container
      ? orientation === "vertical"
        ? container.clientWidth
        : container.clientHeight
      : 1;
    dragRef.current = {
      pointerId: e.pointerId,
      startPos: orientation === "vertical" ? e.clientX : e.clientY,
      startVal,
      containerPx: Math.max(1, containerPx),
    };
    setDragging(true);
    document.body.style.cursor = orientation === "vertical" ? "col-resize" : "row-resize";
    document.body.style.userSelect = "none";
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const pos = orientation === "vertical" ? e.clientX : e.clientY;
    const deltaPx = pos - d.startPos;
    const delta = unit === "%" ? (deltaPx * 100) / d.containerPx : deltaPx;
    onChange(clamp(d.startVal + delta * direction));
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dec = orientation === "vertical" ? e.key === "ArrowLeft" : e.key === "ArrowUp";
    const inc = orientation === "vertical" ? e.key === "ArrowRight" : e.key === "ArrowDown";
    if (dec || inc) {
      e.preventDefault();
      const base = measureValue ? measureValue() : value;
      const container = measureEl?.();
      const px = container ? (orientation === "vertical" ? container.clientWidth : container.clientHeight) : 0;
      const delta = unit === "%" ? (px > 0 ? (stepPx * 100) / px : 2) : stepPx;
      // ArrowLeft/ArrowUp moves the separator left/up; ArrowRight/ArrowDown moves it right/down.
      const sign = dec ? -1 : 1;
      onChange(clamp(base + sign * delta * direction));
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(min);
    } else if (e.key === "End") {
      e.preventDefault();
      onChange(max);
    }
  };

  const rounded = Math.round(value);
  const cls = ["splitter", orientation, dragging ? "dragging" : "", className ?? ""].filter(Boolean).join(" ");

  return (
    <div
      role="separator"
      tabIndex={0}
      className={cls}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={rounded}
      aria-valuetext={`${rounded} ${unit === "%" ? "percent" : "pixels"}`}
      title={`${label} (drag or use arrow keys; double-click to reset)`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e.currentTarget, e.pointerId)}
      onPointerCancel={(e) => endDrag(e.currentTarget, e.pointerId)}
      onLostPointerCapture={() => endDrag()}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
