// [Diubah oleh Gemini - 2026-12-07] Perombakan Circuit Editor bergaya Tinkercad: pan/zoom kanvas bebas (tidak terkunci Fit), breadboard 400-lubang fungsional dengan sorotan hijau strip & snap komponen, Bebas Kabel (klik belokan, geser handle, warna 1-9, lengkung/siku), Rapikan Kabel otomatis anti-tumpuk, rotasi komponen (R), dan analisis listrik nyata (resistor/dioda/kapasitor/LED over-current).
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { PartInstance, WireWaypoint } from "@rakit/shared";
import { Icon } from "../components/Icon";
import { useStudio } from "../store/store";
import { effectiveWires } from "../project/ops";
import {
  BOARD_DEFAULT,
  BREADBOARD_DEFAULT,
  breadboardHolePos,
  isBreadboardEndpoint,
  nearestBreadboardHole,
  snapPartPinsToBreadboard,
  type Point,
} from "../circuit/breadboard";
import {
  compatibleBoardPins,
  isCompatible,
  missingPins,
  partDef,
  partPins,
  pinConflicts,
  type BoardPin,
} from "../circuit/catalog";
import {
  UnoBoardArt,
  BreadboardArt,
  boardAnchorForAt,
} from "../circuit/boardArt";
import {
  isPassivePart,
  solveCircuitNetlist,
  type PartElectricalDiag,
} from "../circuit/netlist";
import {
  PartIllustration,
  normalizeRot,
  primaryBoardPin,
  rotatedPartLayout,
} from "../circuit/partArt";
import { partValue } from "../circuit/partVisual";
import {
  TINKERCAD_WIRE_COLORS,
  routeAllWires,
  rubberBandPath,
  type RoutedWire,
} from "../circuit/routing";

const EMPTY_LAYOUT: Record<string, { x: number; y: number; rot?: number }> = {};

function partPos(
  layout: Record<string, { x: number; y: number; rot?: number }>,
  id: string,
  index: number,
): { x: number; y: number; rot: number } {
  const p = layout[id];
  if (p) return { x: p.x, y: p.y, rot: normalizeRot(p.rot) };
  return { x: 380 + (index % 3) * 190, y: 40 + Math.floor(index / 3) * 170, rot: 0 };
}

type PendingWire = {
  from: string;
  anchorPt: Point;
  /** Optional part pin type for direct Uno compatibility checks. */
  partPinType?: ReturnType<typeof partPins>[number]["type"];
  waypoints: WireWaypoint[];
};

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.5;

function clampZoom(z: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) * 100) / 100;
}

/** Interactive Tinkercad-style circuit editor with free infinite pan/zoom, functional breadboard, Bebas Kabel, and Rapikan Kabel. */
export function CircuitEditor() {
  const doc = useStudio((s) => s.doc);
  const projectId = useStudio((s) => s.projectId);
  const parts = doc.parts;
  const layout = doc.file?.layout ?? EMPTY_LAYOUT;
  const selection = useStudio((s) => s.ui.selection);
  const selectedWireId = useStudio((s) => s.selectedWireId);
  const pinsHigh = useStudio((s) => s.pins);
  const pwmMap = useStudio((s) => s.pwm);
  const states = useStudio((s) => s.partStates);
  const simState = useStudio((s) => s.sim.state);
  const setUi = useStudio((s) => s.setUi);
  const setSelectedWire = useStudio((s) => s.setSelectedWire);
  const movePart = useStudio((s) => s.movePart);
  const rotatePart = useStudio((s) => s.rotatePart);
  const moveBoardElement = useStudio((s) => s.moveBoardElement);
  const removePart = useStudio((s) => s.removePart);
  const addWire = useStudio((s) => s.addWire);
  const updateWire = useStudio((s) => s.updateWire);
  const removeWire = useStudio((s) => s.removeWire);
  const tidyWires = useStudio((s) => s.tidyWires);

  const simActive = simState === "running" || simState === "paused";
  const unoPos = useMemo<Point>(() => layout.uno ?? { x: BOARD_DEFAULT.x, y: BOARD_DEFAULT.y }, [layout.uno]);
  const bbPos = useMemo<Point>(() => layout.breadboard ?? { x: BREADBOARD_DEFAULT.x, y: BREADBOARD_DEFAULT.y }, [layout.breadboard]);
  const nonBoard = useMemo(() => parts.filter((p) => p.kind !== "arduino-uno"), [parts]);
  const wires = useMemo(() => effectiveWires(doc), [doc]);

  // Free camera state (panX, panY in screen px; zoom scale). NEVER auto-resets while building!
  const [cam, setCam] = useState<{ panX: number; panY: number; zoom: number }>({ panX: 20, panY: 20, zoom: 1 });
  const camRef = useRef(cam);
  camRef.current = cam;

  // Wire interaction modes: "free" (Bebas Kabel) lets user click to bend; "auto" auto-routes immediately.
  const [wireMode, setWireMode] = useState<"free" | "auto">("free");
  const [defaultCurved, setDefaultCurved] = useState(false);
  const [pending, setPending] = useState<PendingWire | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [alignGuide, setAlignGuide] = useState<{ x?: number; y?: number } | null>(null);
  const [hoveredWireId, setHoveredWireId] = useState<string | null>(null);
  const [hoveredBoardPin, setHoveredBoardPin] = useState<BoardPin | null>(null);
  const [hoveredBbHole, setHoveredBbHole] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showPinLabels, setShowPinLabels] = useState(true);

  // Active drag states
  const [panning, setPanning] = useState(false);
  const [drag, setDrag] = useState<{
    kind: "part" | "uno" | "breadboard";
    id: string;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    x: number;
    y: number;
    rot: number;
    moved: boolean;
    snappedHoleIds: string[];
  } | null>(null);

  const [bendDrag, setBendDrag] = useState<{
    wireId: string;
    index: number;
    waypoints: WireWaypoint[];
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const spaceDownRef = useRef(false);
  const framedProjectRef = useRef<string | null>("__init__");

  // Live preview positions during drag (smooth 60 fps without flooding undo stack).
  const liveUnoPos = drag?.kind === "uno" ? { x: drag.x, y: drag.y } : unoPos;
  const liveBbPos = drag?.kind === "breadboard" ? { x: drag.x, y: drag.y } : bbPos;
  const liveLayout = useMemo(() => {
    if (!drag) return layout;
    if (drag.kind === "uno") return { ...layout, uno: { x: drag.x, y: drag.y } };
    if (drag.kind === "breadboard") return { ...layout, breadboard: { x: drag.x, y: drag.y } };
    return { ...layout, [drag.id]: { x: drag.x, y: drag.y, ...(drag.rot ? { rot: drag.rot } : {}) } };
  }, [layout, drag]);

  // Precompute part geometries & pin world coordinates (respecting rotation & live drag!).
  const partGeoms = useMemo(() => {
    const map = new Map<string, { pos: { x: number; y: number; rot: number }; pLayout: ReturnType<typeof rotatedPartLayout> }>();
    const pinWorld = new Map<string, Point>();
    nonBoard.forEach((p, idx) => {
      const pos = partPos(liveLayout, p.id, idx);
      const pLayout = rotatedPartLayout(p, pos.rot);
      map.set(p.id, { pos, pLayout });
      for (const slot of pLayout.pins) {
        pinWorld.set(`${p.id}.${slot.name}`, { x: pos.x + slot.x, y: pos.y + slot.y });
      }
    });
    return { map, pinWorld };
  }, [nonBoard, liveLayout]);

  // Live electrical netlist analysis (breadboard strips, passive parts, LED current, warnings!).
  const netAnalysis = useMemo(
    () =>
      solveCircuitNetlist({
        parts,
        wires,
        layout: liveLayout,
        pinWorldPositions: partGeoms.pinWorld,
        simPins: pinsHigh,
        simPwm: pwmMap,
        simActive,
      }),
    [parts, wires, liveLayout, partGeoms.pinWorld, pinsHigh, pwmMap, simActive],
  );

  // Effective wires with live bend drag override so dragging a bend handle updates the curve at 60 fps.
  const displayWires = useMemo(() => {
    if (!bendDrag) return wires;
    return wires.map((w) => (w.id === bendDrag.wireId ? { ...w, waypoints: bendDrag.waypoints } : w));
  }, [wires, bendDrag]);

  const routedWires = useMemo<RoutedWire[]>(
    () =>
      routeAllWires({
        parts,
        wires: displayWires,
        layout: liveLayout,
        defaultCurved,
      }),
    [parts, displayWires, liveLayout, defaultCurved],
  );

  const railTaps = useMemo(
    () => routedWires.flatMap((w) => (w.railTap ? [w.railTap] : [])),
    [routedWires],
  );

  // Content bounding box (used ONLY when user clicks Fit, or once on initial project open, and for thumbs.mjs canvasW/H!).
  const contentBounds = useMemo(() => {
    let minX = Math.min(liveUnoPos.x - 16, liveBbPos.x - 8);
    let minY = Math.min(liveUnoPos.y - 36, liveBbPos.y - 16);
    let maxX = Math.max(liveUnoPos.x + BOARD_DEFAULT.w + 24, liveBbPos.x + BREADBOARD_DEFAULT.w + 24);
    let maxY = Math.max(liveUnoPos.y + BOARD_DEFAULT.h + 24, liveBbPos.y + BREADBOARD_DEFAULT.h + 36);
    for (const { pos, pLayout } of partGeoms.map.values()) {
      minX = Math.min(minX, pos.x - 14);
      minY = Math.min(minY, pos.y - 14);
      maxX = Math.max(maxX, pos.x + pLayout.w + 24);
      maxY = Math.max(maxY, pos.y + pLayout.h + 24);
    }
    for (const w of routedWires) {
      for (const pt of w.points) {
        minX = Math.min(minX, pt.x - 12);
        minY = Math.min(minY, pt.y - 12);
        maxX = Math.max(maxX, pt.x + 12);
        maxY = Math.max(maxY, pt.y + 12);
      }
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      w: Math.max(640, Math.ceil(maxX - minX)),
      h: Math.max(460, Math.ceil(maxY - minY)),
    };
  }, [liveUnoPos, liveBbPos, partGeoms.map, routedWires]);

  // Explicit Fit action (ONLY called on Fit button click, F key, or initial project load — NEVER locks user pan/zoom!).
  const fitView = useCallback((maxScale = 1.15) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    if (vw < 40 || vh < 40) return;
    const pad = 28;
    const z = clampZoom(Math.min(maxScale, (vw - pad * 2) / contentBounds.w, (vh - pad * 2) / contentBounds.h));
    const panX = Math.round((vw - contentBounds.w * z) / 2 - contentBounds.minX * z);
    const panY = Math.round((vh - contentBounds.h * z) / 2 - contentBounds.minY * z);
    setCam({ panX, panY, zoom: z });
  }, [contentBounds]);

  // Initial comfortable framing ONLY once per opened project (never fights user pan/zoom/edits afterwards).
  useEffect(() => {
    const key = projectId ?? "__starter__";
    if (framedProjectRef.current === key) return;
    framedProjectRef.current = key;
    const vp = viewportRef.current;
    if (!vp) return;
    // Frame cleanly without shrinking small starter/blank circuits unnecessarily.
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    if (vw < 40 || vh < 40) return;
    const pad = 28;
    const naturalZ = Math.min(1, (vw - pad * 2) / contentBounds.w, (vh - pad * 2) / contentBounds.h);
    const z = clampZoom(Math.max(0.65, naturalZ));
    const panX = Math.max(16, Math.round((vw - contentBounds.w * z) / 2 - contentBounds.minX * z));
    const panY = Math.max(16, Math.round((vh - contentBounds.h * z) / 2 - contentBounds.minY * z));
    setCam({ panX, panY, zoom: z });
  }, [projectId, contentBounds]);

  // Screen client coords -> circuit world coords.
  const clientToWorld = useCallback((clientX: number, clientY: number): Point => {
    const vp = viewportRef.current;
    if (!vp) return { x: 0, y: 0 };
    const r = vp.getBoundingClientRect();
    const { panX, panY, zoom } = camRef.current;
    return {
      x: (clientX - r.left - panX) / zoom,
      y: (clientY - r.top - panY) / zoom,
    };
  }, []);

  // Zoom around a viewport point (for smooth cursor-centered wheel zoom & +/- buttons).
  const zoomAt = useCallback((nextZoomRaw: number, pivotViewportX?: number, pivotViewportY?: number) => {
    const vp = viewportRef.current;
    const nextZ = clampZoom(nextZoomRaw);
    setCam((prev) => {
      if (Math.abs(nextZ - prev.zoom) < 0.001) return prev;
      const px = pivotViewportX ?? (vp ? vp.clientWidth / 2 : 300);
      const py = pivotViewportY ?? (vp ? vp.clientHeight / 2 : 200);
      const wx = (px - prev.panX) / prev.zoom;
      const wy = (py - prev.panY) / prev.zoom;
      return {
        zoom: nextZ,
        panX: Math.round(px - wx * nextZ),
        panY: Math.round(py - wy * nextZ),
      };
    });
  }, []);

  // Attach non-passive wheel listener so preventDefault() never triggers browser passive-listener console errors.
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(camRef.current.zoom * factor, e.clientX - r.left, e.clientY - r.top);
    };
    vp.addEventListener("wheel", handleWheel, { passive: false });
    return () => vp.removeEventListener("wheel", handleWheel);
  }, [zoomAt]);

  // Connected pins, conflicts, and occupied breadboard holes for visual highlighting.
  const conflicts = useMemo(() => pinConflicts(parts), [parts]);

  const connectedBoardPins = useMemo(() => {
    const s = new Set<BoardPin>();
    for (const w of wires) {
      if (w.from.startsWith("uno.")) s.add(w.from.slice(4) as BoardPin);
      if (w.to.startsWith("uno.")) s.add(w.to.slice(4) as BoardPin);
    }
    return s;
  }, [wires]);

  const wiredPartPins = useMemo(() => {
    const s = new Set<string>();
    for (const w of wires) {
      if (!w.from.startsWith("uno.") && !isBreadboardEndpoint(w.from)) s.add(w.from);
      if (!w.to.startsWith("uno.") && !isBreadboardEndpoint(w.to)) s.add(w.to);
    }
    for (const ep of netAnalysis.partPinBreadboardHoles.keys()) s.add(ep);
    return s;
  }, [wires, netAnalysis.partPinBreadboardHoles]);

  const wiredBbHoles = useMemo(() => {
    const s = new Set<string>();
    for (const w of wires) {
      if (isBreadboardEndpoint(w.from)) s.add(w.from);
      if (isBreadboardEndpoint(w.to)) s.add(w.to);
    }
    return s;
  }, [wires]);

  const pluggedBbHoles = useMemo(
    () => new Set<string>(netAnalysis.partPinBreadboardHoles.values()),
    [netAnalysis.partPinBreadboardHoles],
  );

  const snapHoleSet = useMemo(
    () => new Set<string>(drag?.snappedHoleIds ?? []),
    [drag?.snappedHoleIds],
  );

  // Highlight compatible Uno pins when wiring from a part pin.
  const highlightBoard = useMemo<Set<BoardPin>>(() => {
    if (!pending) return new Set();
    if (pending.partPinType) return new Set(compatibleBoardPins(pending.partPinType));
    return new Set();
  }, [pending]);

  const selectedWireObj = useMemo(
    () => routedWires.find((w) => w.id === selectedWireId) ?? null,
    [routedWires, selectedWireId],
  );

  const selectedBoardPin = useMemo<BoardPin | null>(() => {
    if (selectedWireObj?.target) return selectedWireObj.target;
    if (!selection) return null;
    const part = nonBoard.find((p) => p.id === selection);
    const prim = part ? primaryBoardPin(part) : undefined;
    return (prim as BoardPin | undefined) ?? null;
  }, [selectedWireObj, selection, nonBoard]);

  // ---------- Endpoint click handler (unified Uno / Part pin / Breadboard hole wiring!) ----------

  const finishOrStartWire = useCallback(
    (endpoint: string, anchorPt: Point, partPinType?: ReturnType<typeof partPins>[number]["type"]) => {
      setStatusMsg(null);
      if (!pending) {
        setPending({ from: endpoint, anchorPt, partPinType, waypoints: [] });
        setSelectedWire(null);
        return;
      }
      if (pending.from === endpoint) {
        setPending(null);
        return;
      }

      // Check direct part-pin <-> Uno compatibility (preserves safety guard & circuit.mjs contract).
      const fromIsUno = pending.from.startsWith("uno.");
      const toIsUno = endpoint.startsWith("uno.");
      const fromIsPart = !fromIsUno && !isBreadboardEndpoint(pending.from);
      const toIsPart = !toIsUno && !isBreadboardEndpoint(endpoint);

      if (fromIsPart && toIsUno && pending.partPinType && pending.partPinType !== "passive") {
        const bp = endpoint.slice(4) as BoardPin;
        if (!isCompatible(pending.partPinType, bp)) {
          setStatusMsg(`${pending.from} (${pending.partPinType}) cannot connect directly to ${bp}`);
          return;
        }
      }
      if (fromIsUno && toIsPart && partPinType && partPinType !== "passive") {
        const bp = pending.from.slice(4) as BoardPin;
        if (!isCompatible(partPinType, bp)) {
          setStatusMsg(`${endpoint} (${partPinType}) cannot connect directly to ${bp}`);
          return;
        }
      }

      const customPts = pending.waypoints.length > 0 ? pending.waypoints : undefined;
      addWire(pending.from, endpoint, {
        waypoints: customPts,
        curved: customPts ? defaultCurved : undefined,
      });
      setPending(null);
      setAlignGuide(null);
    },
    [pending, addWire, defaultCurved, setSelectedWire],
  );

  const clickBoardPin = (pin: BoardPin) => {
    const a = boardAnchorForAt(pin, liveUnoPos);
    if (!a) return;
    finishOrStartWire(`uno.${pin}`, { x: a.x, y: a.y });
  };

  const clickBbHole = (holeId: string) => {
    const pt = breadboardHolePos(holeId, liveBbPos);
    if (!pt) return;
    finishOrStartWire(holeId, pt);
  };

  const clickPartPin = (partId: string, pinName: string, pinType: ReturnType<typeof partPins>[number]["type"]) => {
    const pt = partGeoms.pinWorld.get(`${partId}.${pinName}`);
    if (!pt) return;
    finishOrStartWire(`${partId}.${pinName}`, pt, pinType);
  };

  // ---------- Keyboard shortcuts (Tinkercad-style: Esc, Delete/Backspace, R rotate, F fit, 1-9 wire colors, Space pan) ----------

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable], .monaco-editor, .blocks-ws")) return;

      if (e.code === "Space" && !e.repeat) {
        spaceDownRef.current = true;
      }

      if (e.key === "Escape") {
        if (pending) {
          setPending(null);
          setAlignGuide(null);
          setStatusMsg(null);
        } else {
          setSelectedWire(null);
          setUi({ selection: null });
        }
        return;
      }

      if (e.key === "Backspace" && pending) {
        e.preventDefault();
        if (pending.waypoints.length > 0) {
          setPending((prev) => (prev ? { ...prev, waypoints: prev.waypoints.slice(0, -1) } : null));
        } else {
          setPending(null);
        }
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && !pending) {
        if (selectedWireId) {
          e.preventDefault();
          removeWire(selectedWireId);
        } else if (selection && selection !== "uno") {
          e.preventDefault();
          removePart(selection);
        }
        return;
      }

      if ((e.key === "r" || e.key === "R") && !e.ctrlKey && !e.metaKey && selection && selection !== "uno") {
        e.preventDefault();
        rotatePart(selection, 90);
        return;
      }

      // Tinkercad wire color quick keys 1..9 when a wire is selected!
      if (selectedWireId && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const swatch = TINKERCAD_WIRE_COLORS.find((c) => c.key === e.key);
        if (swatch) {
          e.preventDefault();
          updateWire(selectedWireId, { color: swatch.hex }, `Wire color ${swatch.name}`);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceDownRef.current = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [pending, selectedWireId, selection, removeWire, removePart, rotatePart, updateWire, setSelectedWire, setUi]);

  // ---------- Viewport background pointer handling: Free Pan OR Click-to-Bend (Bebas Kabel) ----------

  const onViewportPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const isMiddleOrRight = e.button === 1 || e.button === 2;
    const isSpacePan = spaceDownRef.current && e.button === 0;

    // If wiring in Bebas Kabel mode and user left-clicks empty space -> drop a bend waypoint!
    if (pending && e.button === 0 && !isSpacePan) {
      const rawPt = clientToWorld(e.clientX, e.clientY);
      const lastPt = pending.waypoints[pending.waypoints.length - 1] ?? pending.anchorPt;
      const snappedPt = e.altKey ? rawPt : softSnapBend(rawPt, lastPt).pt;
      // Avoid tiny accidental double-point within 5 px.
      if (Math.hypot(snappedPt.x - lastPt.x, snappedPt.y - lastPt.y) > 5) {
        setPending((prev) =>
          prev ? { ...prev, waypoints: [...prev.waypoints, { x: Math.round(snappedPt.x), y: Math.round(snappedPt.y) }] } : null,
        );
      }
      return;
    }

    if (e.button !== 0 && !isMiddleOrRight) return;
    if (isMiddleOrRight) e.preventDefault();

    // Start free canvas pan!
    const startX = e.clientX;
    const startY = e.clientY;
    const startPanX = camRef.current.panX;
    const startPanY = camRef.current.panY;
    let moved = false;
    setPanning(true);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      setCam((prev) => ({ ...prev, panX: Math.round(startPanX + dx), panY: Math.round(startPanY + dy) }));
    };
    const onUp = () => {
      setPanning(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!moved && e.button === 0) {
        setSelectedWire(null);
        setUi({ selection: null });
        setStatusMsg(null);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onViewportPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pending) return;
    const raw = clientToWorld(e.clientX, e.clientY);
    const lastPt = pending.waypoints[pending.waypoints.length - 1] ?? pending.anchorPt;
    if (e.altKey) {
      setCursor(raw);
      setAlignGuide(null);
    } else {
      // Also softly magnetize preview cursor to breadboard holes when hovering near one.
      const bbHit = nearestBreadboardHole(raw, liveBbPos, 7);
      if (bbHit) {
        setCursor(bbHit.pos);
        setAlignGuide(null);
      } else {
        const s = softSnapBend(raw, lastPt);
        setCursor(s.pt);
        setAlignGuide(s.guide);
      }
    }
  };

  // ---------- Drag parts, Uno, or Breadboard freely ----------

  const startPartDrag = (part: PartInstance, index: number, e: ReactPointerEvent) => {
    if (e.button !== 0 || pending || spaceDownRef.current) return;
    e.stopPropagation();
    const pos = partPos(layout, part.id, index);
    const pLayout = rotatedPartLayout(part, pos.rot);
    const startX = e.clientX;
    const startY = e.clientY;
    const zoom = camRef.current.zoom;
    let curX = pos.x;
    let curY = pos.y;
    let moved = false;

    setSelectedWire(null);
    setUi({ selection: part.id, inspect: "part" });
    setDrag({
      kind: "part",
      id: part.id,
      startClientX: startX,
      startClientY: startY,
      originX: pos.x,
      originY: pos.y,
      x: pos.x,
      y: pos.y,
      rot: pos.rot,
      moved: false,
      snappedHoleIds: [],
    });

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      let nx = Math.round(pos.x + dx);
      let ny = Math.round(pos.y + dy);
      let snappedHoleIds: string[] = [];

      // Tinkercad-style snap to breadboard holes unless holding Alt!
      if (!ev.altKey) {
        const candidatePins = pLayout.pins.map((s) => ({ x: nx + s.x, y: ny + s.y }));
        const snap = snapPartPinsToBreadboard(candidatePins, bbPos, 11);
        if (snap) {
          nx = Math.round((nx + snap.dx) * 10) / 10;
          ny = Math.round((ny + snap.dy) * 10) / 10;
          snappedHoleIds = snap.snappedHoleIds;
        }
      }
      curX = nx;
      curY = ny;
      setDrag((d) => (d ? { ...d, x: nx, y: ny, moved, snappedHoleIds } : null));
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDrag(null);
      if (moved) movePart(part.id, curX, curY);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startBoardDrag = (kind: "uno" | "breadboard", e: ReactPointerEvent<SVGGElement>) => {
    if (e.button !== 0 || pending || spaceDownRef.current) return;
    e.stopPropagation();
    const origin = kind === "uno" ? unoPos : bbPos;
    const startX = e.clientX;
    const startY = e.clientY;
    const zoom = camRef.current.zoom;
    let curX = origin.x;
    let curY = origin.y;
    let moved = false;

    setDrag({
      kind,
      id: kind,
      startClientX: startX,
      startClientY: startY,
      originX: origin.x,
      originY: origin.y,
      x: origin.x,
      y: origin.y,
      rot: 0,
      moved: false,
      snappedHoleIds: [],
    });

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      curX = Math.round(origin.x + dx);
      curY = Math.round(origin.y + dy);
      setDrag((d) => (d ? { ...d, x: curX, y: curY, moved } : null));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDrag(null);
      if (moved) moveBoardElement(kind, curX, curY);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // ---------- Bebas Kabel: drag existing bend handles or insert new bend at segment midpoint ----------

  const startBendDrag = (wire: RoutedWire, bendIndex: number, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const initialWps = wire.waypoints.map((p) => ({ x: p.x, y: p.y }));
    const targetPt = initialWps[bendIndex];
    if (!targetPt) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const zoom = camRef.current.zoom;
    let latestWps = initialWps;

    setBendDrag({
      wireId: wire.id,
      index: bendIndex,
      waypoints: initialWps,
      startClientX: startX,
      startClientY: startY,
      originX: targetPt.x,
      originY: targetPt.y,
    });

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      let nx = Math.round(targetPt.x + dx);
      let ny = Math.round(targetPt.y + dy);

      // Gentle alignment snap to adjacent vertices unless holding Alt.
      if (!ev.altKey) {
        const prevVert = bendIndex === 0 ? wire.points[0] : latestWps[bendIndex - 1];
        const nextVert = bendIndex === initialWps.length - 1 ? wire.points[wire.points.length - 1] : latestWps[bendIndex + 1];
        if (prevVert && Math.abs(nx - prevVert.x) < 7) nx = Math.round(prevVert.x);
        else if (nextVert && Math.abs(nx - nextVert.x) < 7) nx = Math.round(nextVert.x);
        if (prevVert && Math.abs(ny - prevVert.y) < 7) ny = Math.round(prevVert.y);
        else if (nextVert && Math.abs(ny - nextVert.y) < 7) ny = Math.round(nextVert.y);
      }

      latestWps = initialWps.map((pt, i) => (i === bendIndex ? { x: nx, y: ny } : pt));
      setBendDrag((b) => (b ? { ...b, waypoints: latestWps } : null));
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setBendDrag(null);
      updateWire(wire.id, { waypoints: latestWps }, "Bend wire", `wire-bend-${wire.id}`);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const insertAndDragMidBend = (wire: RoutedWire, segIndex: number, midPt: Point, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const nextWps = [...wire.waypoints];
    nextWps.splice(segIndex, 0, { x: Math.round(midPt.x), y: Math.round(midPt.y) });
    // Commit immediately so simple click inserts a bend, and continue live dragging if user drags!
    const startX = e.clientX;
    const startY = e.clientY;
    const zoom = camRef.current.zoom;
    let latestWps = nextWps;

    setBendDrag({
      wireId: wire.id,
      index: segIndex,
      waypoints: nextWps,
      startClientX: startX,
      startClientY: startY,
      originX: midPt.x,
      originY: midPt.y,
    });

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      const nx = Math.round(midPt.x + dx);
      const ny = Math.round(midPt.y + dy);
      latestWps = nextWps.map((pt, i) => (i === segIndex ? { x: nx, y: ny } : pt));
      setBendDrag((b) => (b ? { ...b, waypoints: latestWps } : null));
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setBendDrag(null);
      updateWire(wire.id, { waypoints: latestWps }, "Add wire bend");
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const removeBendAt = (wire: RoutedWire, bendIndex: number) => {
    const nextWps = wire.waypoints.filter((_, i) => i !== bendIndex);
    updateWire(wire.id, { waypoints: nextWps }, "Remove wire bend");
  };

  const onWireDoubleClick = (wire: RoutedWire, e: React.MouseEvent) => {
    e.stopPropagation();
    const pt = clientToWorld(e.clientX, e.clientY);
    // Find nearest segment in wire.points and insert a new custom bend waypoint there.
    let bestSeg = 0;
    let bestDist = Infinity;
    for (let i = 0; i < wire.points.length - 1; i++) {
      const d = distToSegment(pt, wire.points[i]!, wire.points[i + 1]!);
      if (d < bestDist) {
        bestDist = d;
        bestSeg = i;
      }
    }
    const nextWps = [...wire.waypoints];
    nextWps.splice(bestSeg, 0, { x: Math.round(pt.x), y: Math.round(pt.y) });
    updateWire(wire.id, { waypoints: nextWps }, "Add wire bend");
    setSelectedWire(wire.id);
  };

  // ---------- Status bar copy ----------

  const primaryWarning = netAnalysis.warnings[0];
  const statusText = statusMsg
    ? statusMsg
    : pending
      ? `Menarik kabel dari ${pending.from} — klik kanvas untuk belokan, klik pin/lubang tujuan, Backspace hapus belokan, Esc batal`
      : primaryWarning
        ? primaryWarning.message
        : selectedWireObj
          ? `Kabel ${selectedWireObj.from} → ${selectedWireObj.to} · Seret titik bulat/+, tekan 1–9 ganti warna, Delete hapus`
          : "Geser layar bebas (drag area kosong) · Scroll zoom · Klik pin/breadboard untuk kabel · R putar";

  const bgSize = Math.max(8, Math.round(16 * cam.zoom * 10) / 10);

  return (
    <section className="circuit" aria-label="Circuit">
      <div className="pane-head">
        <b>Circuit</b>
        <div className="circuit-tools" role="toolbar" aria-label="Circuit tools">
          <button
            type="button"
            className={wireMode === "free" ? "btn ghost ctool on" : "btn ghost ctool"}
            aria-pressed={wireMode === "free"}
            title="Mode Bebas Kabel — klik kanvas saat menarik kabel untuk membuat belokan bebas, atau seret titik kabel"
            onClick={() => setWireMode((m) => (m === "free" ? "auto" : "free"))}
          >
            <Icon name="wire" size={13} />
            <span className="ctool-lbl">{wireMode === "free" ? "Bebas kabel" : "Auto kabel"}</span>
          </button>
          <button
            type="button"
            className="btn ghost ctool"
            title="Rapikan kabel — atur ulang semua kabel otomatis dengan jalur rapi tanpa menumpuk"
            disabled={wires.length === 0}
            onClick={() => tidyWires()}
          >
            <Icon name="tidy" size={13} />
            <span className="ctool-lbl">Rapikan kabel</span>
          </button>
          <button
            type="button"
            className="btn ghost ctool"
            title="Putar komponen terpilih 90° (shortcut R)"
            disabled={!selection || selection === "uno"}
            onClick={() => selection && selection !== "uno" && rotatePart(selection, 90)}
          >
            <Icon name="rotate" size={13} />
            <span className="ctool-lbl">Putar</span>
          </button>
        </div>
        <span className="spacer" />
        <div className="zoom">
          <button type="button" className="btn ghost" aria-label="Zoom out" onClick={() => zoomAt(cam.zoom / 1.18)}>−</button>
          <span className="mono">{Math.round(cam.zoom * 100)}%</span>
          <button type="button" className="btn ghost" aria-label="Zoom in" onClick={() => zoomAt(cam.zoom * 1.18)}>+</button>
          <button type="button" className="btn ghost" onClick={() => fitView(1.0)}>Fit</button>
        </div>
      </div>

      {/* Infinite free-panning & cursor-zooming Tinkercad viewport */}
      <div
        ref={viewportRef}
        className={[
          "circuit-scroll",
          panning && "panning",
          pending && "wiring",
        ].filter(Boolean).join(" ")}
        style={{
          backgroundPosition: `${cam.panX}px ${cam.panY}px`,
          backgroundSize: `${bgSize}px ${bgSize}px`,
        }}
        onPointerDown={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          ref={canvasRef}
          className={pending ? "circuit-canvas2 wiring" : "circuit-canvas2"}
          tabIndex={0}
          style={{
            width: contentBounds.w,
            height: contentBounds.h,
            transform: `translate(${cam.panX}px, ${cam.panY}px) scale(${cam.zoom})`,
            transformOrigin: "0 0",
          }}
        >
          {/* SVG Layer: Arduino Uno, Interactive Breadboard, Wires, Bend Handles */}
          <svg
            className="circuit-svg"
            width={contentBounds.w}
            height={contentBounds.h}
            style={{ overflow: "visible" }}
          >
            <UnoBoardArt
              pos={liveUnoPos}
              pinsHigh={pinsHigh}
              highlight={highlightBoard}
              pendingBoardPin={pending?.from.startsWith("uno.") ? (pending.from.slice(4) as BoardPin) : null}
              pendingIsPart={Boolean(pending?.partPinType && pending.partPinType !== "passive")}
              hoveredPin={hoveredBoardPin}
              selectedPin={selectedBoardPin}
              connectedPins={connectedBoardPins}
              conflicts={conflicts}
              simActive={simActive}
              onPin={clickBoardPin}
              onHoverPin={setHoveredBoardPin}
              onDragStart={(e) => startBoardDrag("uno", e)}
            />

            <BreadboardArt
              pos={liveBbPos}
              railTaps={railTaps}
              hoveredHoleId={hoveredBbHole}
              pendingEndpoint={pending?.from ?? null}
              snapHoleIds={snapHoleSet}
              wiredHoleIds={wiredBbHoles}
              pluggedHoleIds={pluggedBbHoles}
              groupStates={netAnalysis.breadboardGroupStates}
              onHoleClick={clickBbHole}
              onHoleHover={setHoveredBbHole}
              onDragStart={(e) => startBoardDrag("breadboard", e)}
            />

            {/* Alignment guide lines while placing a free-wire bend */}
            {pending && alignGuide && (
              <g className="wire-guides" pointerEvents="none">
                {alignGuide.x !== undefined && (
                  <line x1={alignGuide.x} y1={-4000} x2={alignGuide.x} y2={4000} className="wire-guide" />
                )}
                {alignGuide.y !== undefined && (
                  <line x1={-4000} y1={alignGuide.y} x2={4000} y2={alignGuide.y} className="wire-guide" />
                )}
              </g>
            )}

            {/* Routed & Free-Wire paths */}
            <g className="wires">
              {routedWires.map((w) => {
                const isSelected = selectedWireId === w.id;
                const isHovered = hoveredWireId === w.id;
                const isRelated = Boolean(
                  selection &&
                    (w.partId === selection || w.from.startsWith(`${selection}.`) || w.to.startsWith(`${selection}.`)),
                );
                return (
                  <g
                    key={w.id}
                    data-wire-id={w.id}
                    data-wire-custom={w.isCustom ? "true" : "false"}
                    className={[
                      "wire",
                      isSelected && "selected",
                      isHovered && "hovered",
                      isRelated && "related",
                    ].filter(Boolean).join(" ")}
                  >
                    <path d={w.d} className="wire-casing" />
                    <path d={w.d} className="wire-line" stroke={w.color} />
                    <path
                      d={w.d}
                      className="wire-hit"
                      onPointerEnter={() => setHoveredWireId(w.id)}
                      onPointerLeave={() => setHoveredWireId((h) => (h === w.id ? null : h))}
                      onPointerDown={(e) => {
                        if (pending) return;
                        e.stopPropagation();
                        setSelectedWire(w.id);
                      }}
                      onDoubleClick={(e) => onWireDoubleClick(w, e)}
                    >
                      <title>{`${w.from} → ${w.to} (double-click to add bend, Delete to remove)`}</title>
                    </path>

                    {/* Tinkercad-style editable bend handles + midpoint '+' insert handles on the selected wire */}
                    {isSelected && (
                      <g className="wire-handles">
                        {/* Midpoint '+' handles on every segment */}
                        {w.points.slice(0, -1).map((p1, segIdx) => {
                          const p2 = w.points[segIdx + 1]!;
                          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 28) return null;
                          const mx = (p1.x + p2.x) / 2;
                          const my = (p1.y + p2.y) / 2;
                          return (
                            <g
                              key={`mid-${segIdx}`}
                              className="wire-mid-handle"
                              data-wire-mid={segIdx}
                              transform={`translate(${mx} ${my})`}
                              onPointerDown={(e) => insertAndDragMidBend(w, segIdx, { x: mx, y: my }, e)}
                            >
                              <circle r={6.5} className="wire-mid-bg" />
                              <path d="M -2.8 0 H 2.8 M 0 -2.8 V 2.8" className="wire-mid-plus" />
                              <title>Drag or click to add a bend point</title>
                            </g>
                          );
                        })}

                        {/* Draggable round handles for every existing internal bend waypoint */}
                        {w.waypoints.map((pt, bIdx) => (
                          <g
                            key={`bend-${bIdx}`}
                            className="wire-bend-handle"
                            data-wire-bend={bIdx}
                            transform={`translate(${pt.x} ${pt.y})`}
                            onPointerDown={(e) => {
                              if (e.button === 2) {
                                e.stopPropagation();
                                removeBendAt(w, bIdx);
                                return;
                              }
                              startBendDrag(w, bIdx, e);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              removeBendAt(w, bIdx);
                            }}
                          >
                            <circle r={5.5} className="wire-bend-dot" stroke={w.color} />
                            <title>Drag to move bend · Double-click or right-click to remove bend</title>
                          </g>
                        ))}
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Active rubber-band wire while drawing (shows placed Bebas Kabel waypoints too!) */}
              {pending && cursor && (
                <g className="wire-rubber-group" pointerEvents="none">
                  <path
                    className="wire-rubber"
                    d={rubberBandPath(pending.anchorPt, pending.waypoints, cursor, defaultCurved)}
                  />
                  {pending.waypoints.map((pt, idx) => (
                    <circle key={`pw-${idx}`} cx={pt.x} cy={pt.y} r={3.6} className="wire-pending-dot" />
                  ))}
                </g>
              )}
            </g>
          </svg>

          {/* Illustrated Floating Components Layer */}
          {nonBoard.map((part, idx) => {
            const geom = partGeoms.map.get(part.id)!;
            const { pos, pLayout } = geom;
            const diag: PartElectricalDiag | undefined = netAnalysis.partDiagnostics[part.id];
            const resolvedPart = netAnalysis.resolvedParts.find((rp) => rp.id === part.id) ?? part;
            const missing = isPassivePart(part.kind) ? [] : missingPins(resolvedPart);
            const selected = selection === part.id;
            const dragging = drag?.kind === "part" && drag.id === part.id;
            const st = states[part.id];
            const pinTag = primaryBoardPin(resolvedPart);
            const baseVal = partValue(part, st);
            const val =
              part.kind === "led" && simActive && diag?.currentMa !== undefined && diag.currentMa > 0.05
                ? `${diag.status === "overcurrent" ? "⚠ " : ""}${baseVal === "ON" ? "ON · " : ""}${diag.currentMa.toFixed(1)} mA`
                : baseVal;
            const defs = partPins(part);

            return (
              <div
                key={part.id}
                className={[
                  "part-node",
                  selected && "selected",
                  dragging && "dragging",
                  missing.length > 0 && "unwired",
                  diag?.status === "overcurrent" && "overcurrent",
                ].filter(Boolean).join(" ")}
                data-part-id={part.id}
                data-part-rot={pos.rot}
                aria-label={`${part.id} (${partDef(part.kind)?.label ?? part.kind})`}
                style={{ left: pos.x, top: pos.y, width: pLayout.w, height: pLayout.h }}
              >
                <div
                  className={selected ? "part-tile selected" : "part-tile"}
                  role="button"
                  tabIndex={0}
                  title={diag?.warning ?? `${part.id} — drag to move (snaps to breadboard; hold Alt for free), R to rotate`}
                  onPointerDown={(e) => startPartDrag(part, idx, e)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setUi({ selection: part.id, inspect: "part" });
                    }
                  }}
                >
                  <div className="part-caption">
                    <span className="name">{part.id}</span>
                    {pinTag && <span className="pin-tag">{pinTag}</span>}
                    {val && <span className={diag?.status === "overcurrent" ? "value danger" : "value"}>{val}</span>}
                  </div>
                  <div className="part-art-wrap">
                    <PartIllustration part={part} st={st} rot={pos.rot} diag={diag} />
                  </div>
                </div>

                {/* Clickable pin sockets mapped directly to rotated hardware leads */}
                {pLayout.pins.map((slot) => {
                  const def = defs.find((d) => d.name === slot.name) ?? { name: slot.name, type: "digital" as const };
                  const ep = `${part.id}.${slot.name}`;
                  const resolvedPin = netAnalysis.partPinResolvedBoard.get(ep) ?? part.pins[slot.name];
                  const bbHole = netAnalysis.partPinBreadboardHoles.get(ep);
                  const isWired = wiredPartPins.has(ep) || Boolean(resolvedPin);
                  const isMissing = missing.includes(slot.name);
                  const isConflict = Boolean(resolvedPin && conflicts.has(resolvedPin));
                  const isActive = pending?.from === ep;
                  const isCompatibleTarget = Boolean(
                    pending &&
                      pending.from !== ep &&
                      (pending.from.startsWith("uno.")
                        ? def.type === "passive" || isCompatible(def.type, pending.from.slice(4) as BoardPin)
                        : true),
                  );
                  const cls = [
                    "part-pin",
                    `side-${slot.side}`,
                    `t-${def.type}`,
                    isWired && "wired",
                    bbHole && "plugged",
                    isMissing && "missing",
                    isConflict && "conflict",
                    isActive && "active",
                    isCompatibleTarget && "hl",
                  ].filter(Boolean).join(" ");

                  return (
                    <button
                      key={slot.name}
                      type="button"
                      className={cls}
                      style={{ left: slot.x, top: slot.y }}
                      aria-label={`${slot.name} pin${resolvedPin ? ` on ${resolvedPin}` : bbHole ? ` in ${bbHole.slice(3)}` : ""}`}
                      title={`${part.id}.${slot.name} (${def.type})${resolvedPin ? ` → ${resolvedPin}` : ""}${bbHole ? ` [Breadboard ${bbHole.slice(3)}]` : ""}`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        clickPartPin(part.id, slot.name, def.type);
                      }}
                    >
                      <span className="pin-socket" />
                      {showPinLabels && <span className="pin-micro-label">{slot.shortLabel}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Tinkercad-style Floating Wire Color & Style Bar when a wire is selected */}
        {selectedWireObj && (
          <div
            className="wire-floatbar"
            role="toolbar"
            aria-label="Wire properties"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="wire-swatches">
              {TINKERCAD_WIRE_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  className={selectedWireObj.color.toLowerCase() === c.hex.toLowerCase() ? "wire-swatch on" : "wire-swatch"}
                  style={{ background: c.hex }}
                  title={`${c.name} (key ${c.key})`}
                  aria-label={`Wire color ${c.name}`}
                  onClick={() => updateWire(selectedWireObj.id, { color: c.hex }, `Wire color ${c.name}`)}
                />
              ))}
            </div>
            <span className="wire-sep" />
            <button
              type="button"
              className={selectedWireObj.curved ? "btn ghost wf-btn on" : "btn ghost wf-btn"}
              title="Ubah gaya kabel: Lengkung organik vs Siku halus"
              onClick={() => updateWire(selectedWireObj.id, { curved: !selectedWireObj.curved }, "Toggle wire curve")}
            >
              {selectedWireObj.curved ? "Lengkung" : "Siku halus"}
            </button>
            {selectedWireObj.isCustom && (
              <button
                type="button"
                className="btn ghost wf-btn"
                title="Reset belokan kabel ini ke jalur otomatis rapi"
                onClick={() => updateWire(selectedWireObj.id, { waypoints: [] }, "Reset wire bends")}
              >
                Rapikan
              </button>
            )}
            <button
              type="button"
              className="btn ghost wf-btn danger"
              title="Hapus kabel (Delete)"
              aria-label="Delete selected wire"
              onClick={() => removeWire(selectedWireObj.id)}
            >
              <Icon name="trash" size={12} />
            </button>
          </div>
        )}
      </div>

      {/* Bottom status bar */}
      <div className="pane-foot circuit-status">
        <Icon name={primaryWarning ? "warn" : "wire"} size={13} className={primaryWarning ? "circuit-status-ico warn" : "circuit-status-ico"} />
        <span className={primaryWarning ? "circuit-status-text warn" : "circuit-status-text"}>{statusText}</span>
        <button
          type="button"
          className={defaultCurved ? "btn ghost pin-labels-toggle on" : "btn ghost pin-labels-toggle"}
          aria-pressed={defaultCurved}
          title="Gaya default kabel otomatis: Lengkung fleksibel vs Siku halus"
          onClick={() => setDefaultCurved((v) => !v)}
        >
          Lengkung
        </button>
        <button
          type="button"
          className={showPinLabels ? "btn ghost pin-labels-toggle on" : "btn ghost pin-labels-toggle"}
          aria-pressed={showPinLabels}
          title="Toggle component pin labels"
          onClick={() => setShowPinLabels((v) => !v)}
        >
          Pin labels
        </button>
      </div>
    </section>
  );
}

// ---------- Geometry helpers ----------

function softSnapBend(pt: Point, anchor: Point, threshold = 7): { pt: Point; guide: { x?: number; y?: number } | null } {
  let x = pt.x;
  let y = pt.y;
  const guide: { x?: number; y?: number } = {};
  if (Math.abs(x - anchor.x) <= threshold) {
    x = anchor.x;
    guide.x = anchor.x;
  }
  if (Math.abs(y - anchor.y) <= threshold) {
    y = anchor.y;
    guide.y = anchor.y;
  }
  return { pt: { x, y }, guide: guide.x !== undefined || guide.y !== undefined ? guide : null };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 0.001) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
