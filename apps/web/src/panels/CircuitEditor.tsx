// [Diubah oleh Gemini - 2026-11-29] Tampilan Circuit bergaya papan breadboard ilustrasi (Uno SVG, breadboard, komponen berilustrasi, kabel ortogonal, dan label pin).
import { useEffect, useMemo, useRef, useState } from "react";
import type { PartInstance } from "@rakit/shared";
import { useStudio } from "../store/store";
import {
  compatibleBoardPins,
  isCompatible,
  missingPins,
  partDef,
  partPins,
  pinConflicts,
  type BoardPin,
  type PinDef,
} from "../circuit/catalog";
import { Icon } from "../components/Icon";
import { partValue } from "../circuit/partVisual";
import {
  BOARD,
  BREADBOARD,
  BreadboardArt,
  UnoBoardArt,
  boardAnchorFor,
} from "../circuit/boardArt";
import {
  PartIllustration,
  partLayout,
  primaryBoardPin,
} from "../circuit/partArt";
import { routeCircuitWires, rubberBandPath } from "../circuit/routing";

const clampZoom = (z: number) => Math.min(1.6, Math.max(0.28, Math.round(z * 100) / 100));

type Pending =
  | { kind: "part"; partId: string; pin: PinDef }
  | { kind: "board"; pin: BoardPin };

interface HoveredPartPin {
  partId: string;
  pinName: string;
  target?: string;
}

/**
 * Circuit editor (design screen d): illustrated Arduino Uno + solderless breadboard,
 * illustrated draggable components with live state, and orthogonal colour-coded wires.
 * part.pins stays the single source of truth for the simulator.
 */
export function CircuitEditor() {
  const parts = useStudio((s) => s.doc.parts);
  const file = useStudio((s) => s.doc.file);
  const projectId = useStudio((s) => s.projectId);
  const selection = useStudio((s) => s.ui.selection);
  const pinsHigh = useStudio((s) => s.pins);
  const simState = useStudio((s) => s.sim.state);
  const { setUi, connectPin, disconnectPin, movePart, removePart } = useStudio.getState();

  const [pending, setPending] = useState<Pending | null>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const [selectedWire, setSelectedWire] = useState<string | null>(null);
  const [hoveredBoardPin, setHoveredBoardPin] = useState<BoardPin | null>(null);
  const [hoveredPartPin, setHoveredPartPin] = useState<HoveredPartPin | null>(null);
  const [hoveredWire, setHoveredWire] = useState<string | null>(null);
  const [showPinLabels, setShowPinLabels] = useState(true);
  const [drag, setDrag] = useState<{
    id: string;
    ox: number;
    oy: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  const others = useMemo(() => parts.filter((p) => p.kind !== "arduino-uno"), [parts]);

  const layout = useMemo(() => {
    const saved = file?.layout ?? {};
    const out: Record<string, { x: number; y: number }> = {};
    let auto = 0;
    for (const p of others) {
      const pos = saved[p.id];
      if (pos) {
        out[p.id] = pos;
      } else {
        out[p.id] = {
          x: 410 + (auto % 2) * 192,
          y: 26 + Math.floor(auto / 2) * 180,
        };
        auto++;
      }
    }
    return out;
  }, [file?.layout, others]);

  const posOf = (id: string) => (drag?.id === id ? { x: drag.x, y: drag.y } : layout[id]!);

  const conflicts = useMemo(() => pinConflicts(others), [others]);

  const connectedBoardPins = useMemo(() => {
    const set = new Set<BoardPin>();
    for (const p of others) {
      for (const target of Object.values(p.pins)) {
        if (target) set.add(target as BoardPin);
      }
    }
    return set;
  }, [others]);

  /** Content bounds covering Uno, Breadboard and all placed parts. */
  const content = useMemo(() => {
    let w = Math.max(BOARD.x + BOARD.w, BREADBOARD.x + BREADBOARD.w) + 32;
    let h = BREADBOARD.y + BREADBOARD.h + 24;
    for (const p of others) {
      const pos = layout[p.id]!;
      const spec = partLayout(p);
      w = Math.max(w, pos.x + spec.w + 28);
      h = Math.max(h, pos.y + spec.h + 18);
    }
    return { w, h };
  }, [others, layout]);

  const canvasSize = useMemo(
    () => ({ w: Math.max(780, content.w + 24), h: Math.max(396, content.h + 10) }),
    [content.w, content.h],
  );

  const routedWires = useMemo(
    () => routeCircuitWires(others, posOf, canvasSize),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [others, layout, drag, canvasSize.w, canvasSize.h],
  );

  const railTaps = useMemo(() => {
    const seen = new Set<string>();
    const out: { x: number; y: number; color: string }[] = [];
    for (const w of routedWires) {
      if (!w.railTap) continue;
      // Add feeder tap where Uno power pin meets breadboard rail, plus branch tap.
      const anchor = boardAnchorFor(w.target);
      if (anchor) {
        const fx = Math.round(anchor.x);
        const fk = `${fx},${w.railTap.y}`;
        if (!seen.has(fk)) {
          seen.add(fk);
          out.push({ x: fx, y: w.railTap.y, color: w.railTap.color });
        }
      }
      const tk = `${w.railTap.x},${w.railTap.y}`;
      if (!seen.has(tk)) {
        seen.add(tk);
        out.push(w.railTap);
      }
    }
    return out;
  }, [routedWires]);

  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };

  // Zoom: fit the whole circuit cleanly in narrow Split view, 100% centered in wide Circuit view.
  const fitZoom = () => {
    const el = scrollRef.current;
    if (!el) return;
    const z = Math.min((el.clientWidth - 16) / content.w, (el.clientHeight - 16) / content.h);
    el.scrollTo({ left: 0, top: 0 });
    setZoom(clampZoom(Math.min(1, z)));
  };

  const userZoomed = useRef(false);
  const fitRef = useRef(fitZoom);
  fitRef.current = fitZoom;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let lastW = -1;
    let lastH = -1;
    const ro = new ResizeObserver(() => {
      if (userZoomed.current) return;
      if (Math.abs(el.clientWidth - lastW) < 2 && Math.abs(el.clientHeight - lastH) < 2) return;
      lastW = el.clientWidth;
      lastH = el.clientHeight;
      fitRef.current();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-fit when switching projects (unless the user manually zoomed).
  useEffect(() => {
    userZoomed.current = false;
    fitRef.current();
  }, [projectId]);

  const zoomBy = (f: number) => {
    userZoomed.current = true;
    setZoom((z) => clampZoom(z * f));
  };

  const finish = (partId: string, pin: PinDef, target: BoardPin) => {
    if (isCompatible(pin.type, target)) connectPin(partId, pin.name, target);
    setPending(null);
  };

  const clickPartPin = (part: PartInstance, pin: PinDef) => {
    setSelectedWire(null);
    if (pending?.kind === "board") return finish(part.id, pin, pending.pin);
    if (pending?.kind === "part" && pending.partId === part.id && pending.pin.name === pin.name) {
      return setPending(null);
    }
    setPending({ kind: "part", partId: part.id, pin });
    setUi({ selection: part.id });
  };

  const clickBoardPin = (pin: BoardPin) => {
    setSelectedWire(null);
    if (pending?.kind === "part") return finish(pending.partId, pending.pin, pin);
    setPending(pending?.kind === "board" && pending.pin === pin ? null : { kind: "board", pin });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest(".monaco-editor") || /INPUT|SELECT|TEXTAREA/.test(t.tagName))) return;
      if (e.key === "Escape") {
        setPending(null);
        setSelectedWire(null);
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedWire) {
          const [pid, pin] = selectedWire.split(".");
          disconnectPin(pid!, pin!);
          setSelectedWire(null);
          e.preventDefault();
        } else if (canvasRef.current?.contains(document.activeElement) && selection && selection !== "uno") {
          removePart(selection);
          e.preventDefault();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedWire, selection, disconnectPin, removePart]);

  const pendingPart = pending?.kind === "part" ? pending : null;
  const highlight = useMemo(
    () => new Set<BoardPin>(pendingPart ? compatibleBoardPins(pendingPart.pin.type) : []),
    [pendingPart],
  );

  const pendingFrom = (() => {
    if (!pending || !mouse) return null;
    if (pending.kind === "board") {
      const a = boardAnchorFor(pending.pin, mouse);
      return a ? { x: a.x, y: a.y } : null;
    }
    const part = others.find((p) => p.id === pending.partId);
    if (!part) return null;
    const slot = partLayout(part).pins.find((s) => s.name === pending.pin.name);
    if (!slot) return null;
    const pos = posOf(part.id);
    return { x: pos.x + slot.x, y: pos.y + slot.y };
  })();

  const selectedBoardPin = useMemo(() => {
    if (!selection) return null;
    const part = others.find((p) => p.id === selection);
    const pin = part ? primaryBoardPin(part) : undefined;
    return (pin as BoardPin | undefined) ?? null;
  }, [others, selection]);

  const unwired = others.filter((p) => missingPins(p).length > 0);
  const simActive = simState === "running" || simState === "paused";
  const status = pending
    ? pending.kind === "part"
      ? `Pick a board pin for ${pending.partId}.${pending.pin.name} (${pending.pin.type}) · Esc to cancel`
      : `Pick a part pin for UNO · ${pending.pin} · Esc to cancel`
    : selectedWire
      ? `Wire ${selectedWire} selected · Delete to remove`
      : hoveredPartPin
        ? `${hoveredPartPin.partId}.${hoveredPartPin.pinName}${hoveredPartPin.target ? ` → ${hoveredPartPin.target}` : " (unwired)"}`
        : hoveredBoardPin
          ? `UNO · ${hoveredBoardPin} · click to wire`
          : hoveredWire
            ? `Wire ${hoveredWire} · click to select`
            : conflicts.size
              ? `Shared pin: ${[...conflicts].map(([pin, u]) => `${pin} (${u.join(", ")})`).join("; ")}`
              : unwired.length
                ? `Unwired: ${unwired.map((p) => `${p.id} ${missingPins(p).join("/")}`).join(", ")}`
                : "Click a pin, then a pin on the board to wire it";

  return (
    <div className="circuit">
      <div className="pane-head">
        <Icon name="circuit" />
        <b>Circuit</b>
        <span className="muted mono small-hide">
          {simActive ? "Wiring changes apply on next Run" : "Breadboard view"}
        </span>
        <span className="zoom">
          <button className="btn ghost" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
            −
          </button>
          <span className="mono">{Math.round(zoom * 100)}%</span>
          <button className="btn ghost" aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
            +
          </button>
          <button
            className="btn ghost"
            onClick={() => {
              userZoomed.current = false;
              fitZoom();
            }}
          >
            Fit
          </button>
        </span>
      </div>

      <div className="circuit-scroll" ref={scrollRef}>
        <div
          className="circuit-sizer"
          style={{ width: canvasSize.w * zoom, height: canvasSize.h * zoom }}
        >
          <div
            ref={canvasRef}
            className={pending ? "circuit-canvas2 wiring" : "circuit-canvas2"}
            style={{
              width: canvasSize.w,
              height: canvasSize.h,
              transform: `scale(${zoom})`,
              transformOrigin: "0 0",
            }}
            tabIndex={0}
            aria-label="Circuit canvas"
            onPointerMove={(e) => {
              const m = toCanvas(e);
              if (pending) setMouse(m);
              if (drag) {
                const x = Math.max(0, m.x - drag.ox);
                const y = Math.max(0, m.y - drag.oy);
                setDrag({
                  ...drag,
                  x,
                  y,
                  moved:
                    drag.moved ||
                    Math.abs(x - layout[drag.id]!.x) + Math.abs(y - layout[drag.id]!.y) > 3,
                });
              }
            }}
            onPointerUp={() => {
              if (drag?.moved) movePart(drag.id, drag.x, drag.y);
              setDrag(null);
            }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget || e.target === svgRef.current) {
                setPending(null);
                setSelectedWire(null);
                setUi({ selection: null });
              }
            }}
          >
            <svg
              ref={svgRef}
              className="circuit-svg"
              width={canvasSize.w}
              height={canvasSize.h}
              aria-hidden={false}
            >
              <UnoBoardArt
                pinsHigh={pinsHigh}
                highlight={highlight}
                pendingBoardPin={pending?.kind === "board" ? pending.pin : null}
                pendingIsPart={pending?.kind === "part"}
                hoveredPin={hoveredBoardPin}
                selectedPin={selectedBoardPin}
                connectedPins={connectedBoardPins}
                conflicts={conflicts}
                simActive={simActive}
                onPin={clickBoardPin}
                onHoverPin={setHoveredBoardPin}
              />
              <BreadboardArt railTaps={railTaps} />

              <g className="wire-layer">
                {routedWires.map((w) => {
                  const sel = selectedWire === w.key;
                  const related = selection === w.partId;
                  const cls = [
                    "wire",
                    sel && "selected",
                    related && "related",
                    hoveredWire === w.key && "hovered",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <g key={w.key} className={cls}>
                      <path d={w.d} className="wire-casing" />
                      <path
                        d={w.d}
                        className="wire-hit"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setPending(null);
                          setSelectedWire(w.key);
                        }}
                        onPointerEnter={() => setHoveredWire(`${w.key} → ${w.target}`)}
                        onPointerLeave={() => setHoveredWire(null)}
                      >
                        <title>{`${w.key} → ${w.target}`}</title>
                      </path>
                      <path d={w.d} className="wire-line" stroke={w.color} />
                    </g>
                  );
                })}
                {pending && pendingFrom && mouse && (
                  <path className="wire-rubber" d={rubberBandPath(pendingFrom, mouse)} />
                )}
              </g>
            </svg>

            {others.map((part) => (
              <PartNode
                key={part.id}
                part={part}
                pos={posOf(part.id)}
                selected={selection === part.id}
                dragging={drag?.id === part.id && drag.moved}
                showPinLabels={showPinLabels}
                pending={pendingPart}
                boardPending={pending?.kind === "board" ? pending.pin : null}
                conflicts={conflicts}
                onSelect={() => {
                  setSelectedWire(null);
                  setUi({ selection: part.id });
                }}
                onDragStart={(e) => {
                  const m = toCanvas(e);
                  const p = layout[part.id]!;
                  setDrag({ id: part.id, ox: m.x - p.x, oy: m.y - p.y, x: p.x, y: p.y, moved: false });
                }}
                onPin={(pin) => clickPartPin(part, pin)}
                onHoverPartPin={setHoveredPartPin}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="circuit-status mono" role="status">
        <Icon name="wire" size={14} className="circuit-status-ico" />
        <span className="circuit-status-text">{status}</span>
        <button
          type="button"
          className={showPinLabels ? "btn ghost pin-labels-toggle on" : "btn ghost pin-labels-toggle"}
          aria-pressed={showPinLabels}
          onClick={() => setShowPinLabels((v) => !v)}
        >
          Pin labels
        </button>
      </div>
    </div>
  );
}

function PartNode(props: {
  part: PartInstance;
  pos: { x: number; y: number };
  selected: boolean;
  dragging: boolean;
  showPinLabels: boolean;
  pending: { partId: string; pin: PinDef } | null;
  boardPending: BoardPin | null;
  conflicts: Map<string, string[]>;
  onSelect: () => void;
  onDragStart: (e: React.PointerEvent) => void;
  onPin: (pin: PinDef) => void;
  onHoverPartPin: (info: HoveredPartPin | null) => void;
}) {
  const { part, pos } = props;
  const st = useStudio((s) => s.partStates[part.id]);
  const def = partDef(part.kind);
  const pins = partPins(part);
  const pinMap = new Map(pins.map((p) => [p.name, p]));
  const spec = partLayout(part);
  const missing = missingPins(part);
  const mainPin = primaryBoardPin(part);
  const liveVal = partValue(part, st);

  return (
    <div
      className={[
        "part-node",
        props.selected && "selected",
        missing.length > 0 && "unwired",
        props.dragging && "dragging",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ left: pos.x, top: pos.y, width: spec.w, height: spec.h }}
      role="group"
      aria-label={`${part.id} ${def?.label ?? part.kind}`}
    >
      <button
        type="button"
        className={props.selected ? "part-tile selected" : "part-tile"}
        aria-pressed={props.selected}
        onPointerDown={(e) => {
          if (e.button === 0) {
            props.onSelect();
            props.onDragStart(e);
          }
        }}
        onClick={props.onSelect}
        title={`${part.id} (${def?.label ?? part.kind}) — drag to move`}
      >
        <span className="part-caption">
          <span className="name">{part.id}</span>
          {mainPin && <span className="pin-tag">{` · ${mainPin}`}</span>}
          <span className="mono value">{liveVal}</span>
        </span>
        <span className="part-art-wrap">
          <PartIllustration part={part} st={st} />
        </span>
      </button>

      {spec.pins.map((slot) => {
        const pin = pinMap.get(slot.name) ?? { name: slot.name, type: "digital" as const };
        const target = part.pins[pin.name];
        const isPending = props.pending?.partId === part.id && props.pending.pin.name === pin.name;
        const canTake = props.boardPending ? isCompatible(pin.type, props.boardPending) : false;
        const isConflict = Boolean(target && props.conflicts.has(target));
        const isMissing = Boolean(pin.required && !target);
        const cls = [
          "part-pin",
          `side-${slot.side}`,
          `t-${pin.type}`,
          target && "wired",
          isPending && "active",
          canTake && "hl",
          isMissing && "missing",
          isConflict && "conflict",
        ]
          .filter(Boolean)
          .join(" ");

        return (
          <button
            key={pin.name}
            type="button"
            className={cls}
            style={{ left: slot.x, top: slot.y }}
            aria-label={`${pin.name} pin${target ? ` (${target})` : pin.required ? " (not wired)" : ""}`}
            title={`${part.id}.${pin.name}${target ? ` → ${target}` : pin.required ? " (required)" : ""}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              props.onPin(pin);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                props.onPin(pin);
              }
            }}
            onPointerEnter={() => props.onHoverPartPin({ partId: part.id, pinName: pin.name, target })}
            onPointerLeave={() => props.onHoverPartPin(null)}
            onFocus={() => props.onHoverPartPin({ partId: part.id, pinName: pin.name, target })}
            onBlur={() => props.onHoverPartPin(null)}
          >
            <i className="pin-socket" />
            {props.showPinLabels && <span className="pin-micro-label">{slot.shortLabel}</span>}
          </button>
        );
      })}
    </div>
  );
}
