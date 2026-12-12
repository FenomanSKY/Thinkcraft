// [Diubah oleh Gemini - 2026-12-07] Upgrade Arduino Uno & Breadboard menjadi interaktif penuh ala Tinkercad: posisi bisa digeser, 400 lubang breadboard fungsional (a-e, f-j, rel +/-) dengan sorotan hijau strip terhubung.
import type { PointerEvent as ReactPointerEvent } from "react";
import { PWM_PINS, type BoardPin } from "./catalog";
import {
  BB_BOT_NEG_Y,
  BB_BOT_POS_Y,
  BB_BOT_ROWS_Y0,
  BB_BOT_ROW_NAMES,
  BB_COL_PITCH,
  BB_COL_X0,
  BB_ROW_PITCH,
  BB_TOP_NEG_Y,
  BB_TOP_POS_Y,
  BB_TOP_ROWS_Y0,
  BB_TOP_ROW_NAMES,
  BOARD_DEFAULT,
  BREADBOARD_DEFAULT,
  BREADBOARD_HOLES,
  breadboardHoleById,
  breadboardHolesInGroup,
  type BreadboardHole,
  type Point,
} from "./breadboard";
import type { BreadboardGroupState } from "./netlist";

export const BOARD = BOARD_DEFAULT;
export const BREADBOARD = BREADBOARD_DEFAULT;
export const BB_POS_RAIL_Y = BREADBOARD.y + BB_TOP_POS_Y;
export const BB_GND_RAIL_Y = BREADBOARD.y + BB_TOP_NEG_Y;

export const TOP_PINS: (BoardPin | null)[] = [
  "GND", "D13", "D12", "D11", "D10", "D9", "D8",
  null,
  "D7", "D6", "D5", "D4", "D3", "D2", "D1", "D0",
];

export const BOTTOM_PINS: (BoardPin | null)[] = [
  "3V3", "5V", "GND",
  null,
  "A0", "A1", "A2", "A3", "A4", "A5",
];

const PIN_STEP = 15.5;
const TOP_GAP = 10;
const BOTTOM_GAP = 16;

export interface BoardAnchor {
  pin: BoardPin;
  x: number;
  y: number;
  side: "top" | "bottom";
  /** Column index within its header side for ordered wire fanout. */
  order: number;
}

function buildHeader(
  list: (BoardPin | null)[],
  x0: number,
  y: number,
  side: "top" | "bottom",
  gap: number,
): BoardAnchor[] {
  const out: BoardAnchor[] = [];
  let x = x0;
  let order = 0;
  for (const p of list) {
    if (p === null) {
      x += gap;
      continue;
    }
    out.push({ pin: p, x, y, side, order: order++ });
    x += PIN_STEP;
  }
  return out;
}

/** Compute Arduino Uno pin anchor coordinates for any Uno board origin. */
export function boardAnchorsAt(unoOrigin: Point = BOARD_DEFAULT): BoardAnchor[] {
  return [
    ...buildHeader(TOP_PINS, unoOrigin.x + 56, unoOrigin.y + 12, "top", TOP_GAP),
    ...buildHeader(BOTTOM_PINS, unoOrigin.x + 122, unoOrigin.y + BOARD_DEFAULT.h - 12, "bottom", BOTTOM_GAP),
  ];
}

export const BOARD_ANCHORS: BoardAnchor[] = boardAnchorsAt(BOARD_DEFAULT);

export function boardAnchorForAt(pin: BoardPin, unoOrigin: Point = BOARD_DEFAULT, near?: Point): BoardAnchor | undefined {
  const anchors = unoOrigin.x === BOARD_DEFAULT.x && unoOrigin.y === BOARD_DEFAULT.y ? BOARD_ANCHORS : boardAnchorsAt(unoOrigin);
  if (pin === "GND" || pin === "5V" || pin === "3V3") {
    if (!near) {
      const powerAnchor = anchors.find((a) => a.pin === pin && a.side === "bottom");
      if (powerAnchor) return powerAnchor;
    } else if (pin === "5V" || pin === "3V3") {
      const powerAnchor = anchors.find((a) => a.pin === pin && a.side === "bottom");
      if (powerAnchor) return powerAnchor;
    }
  }
  let best: BoardAnchor | undefined;
  let bestD = Infinity;
  for (const a of anchors) {
    if (a.pin !== pin) continue;
    if (!near) return a;
    const d = (a.x - near.x) ** 2 + (a.y - near.y) ** 2;
    if (d < bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

export function boardAnchorFor(pin: BoardPin, near?: Point): BoardAnchor | undefined {
  return boardAnchorForAt(pin, BOARD_DEFAULT, near);
}

export interface BoardArtProps {
  pos?: Point;
  pinsHigh: Partial<Record<string, 0 | 1>>;
  highlight: Set<BoardPin>;
  pendingBoardPin: BoardPin | null;
  pendingIsPart: boolean;
  hoveredPin: BoardPin | null;
  selectedPin: BoardPin | null;
  connectedPins: Set<BoardPin>;
  conflicts: Map<string, string[]>;
  simActive: boolean;
  onPin: (pin: BoardPin) => void;
  onHoverPin: (pin: BoardPin | null) => void;
  onDragStart?: (e: ReactPointerEvent<SVGGElement>) => void;
}

const DIP_LEGS = Array.from({ length: 14 }, (_, i) => i);

/** Illustrated Arduino Uno board with authentic headers, USB/power jacks, DIP IC, silkscreen, draggable body, and interactive pins. */
export function UnoBoardArt(props: BoardArtProps) {
  const pos = props.pos ?? BOARD_DEFAULT;
  const x = pos.x;
  const y = pos.y;
  const w = BOARD_DEFAULT.w;
  const h = BOARD_DEFAULT.h;
  const anchors = boardAnchorsAt(pos);
  const d13High = props.pinsHigh["D13"] === 1;
  const tipPin = props.hoveredPin ?? props.pendingBoardPin ?? props.selectedPin;
  const tipAnchor = tipPin ? anchors.find((a) => a.pin === tipPin) : undefined;

  const mountingHoles: [number, number][] = [
    [x + 14, y + 14],
    [x + w - 14, y + 14],
    [x + 14, y + h - 14],
    [x + w - 14, y + h - 14],
  ];

  return (
    <g className="uno" aria-label="Arduino Uno">
      {/* Draggable board body (stops below pins so pins remain clickable) */}
      <g className="board-drag-body" onPointerDown={props.onDragStart}>
        {/* Subtle drop shadow under PCB */}
        <rect x={x + 2} y={y + 4} width={w} height={h} rx={8} className="board-shadow" />

        {/* Main green-sage PCB */}
        <rect x={x} y={y} width={w} height={h} rx={8} fill="#47796c" stroke="#92ac9e" strokeWidth={1.6} />
        {/* Subtle inner copper traces */}
        <path
          d={`M ${x + 74} ${y + 24} V ${y + 46} H ${x + 114} M ${x + 132} ${y + 142} H ${x + 162} V ${y + 118} M ${x + 258} ${y + 24} V ${y + 72} H ${x + 278} M ${x + 218} ${y + 152} V ${y + 132} H ${x + 236}`}
          fill="none"
          stroke="#396458"
          strokeWidth={1.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* USB-B metallic connector (top-left) */}
        <rect x={x - 11} y={y + 24} width={40} height={38} rx={2.5} fill="#bcc3b3" stroke="#43564d" strokeWidth={1.3} />
        <rect x={x - 9} y={y + 30} width={8} height={26} rx={1} fill="#56655a" />
        <line x1={x + 4} y1={y + 28} x2={x + 24} y2={y + 28} stroke="#dde3d4" strokeWidth={1.4} opacity={0.7} />

        {/* Barrel DC power jack (bottom-left) */}
        <rect x={x - 7} y={y + h - 54} width={42} height={26} rx={3} fill="#33413b" stroke="#1f2a26" strokeWidth={1.2} />
        <rect x={x - 5} y={y + h - 49} width={7} height={16} rx={1} fill="#4c5c55" />

        {/* Corner mounting holes */}
        {mountingHoles.map(([hx, hy], idx) => (
          <g key={idx}>
            <circle cx={hx} cy={hy} r={5} fill="#c0cab7" stroke="#53685e" strokeWidth={0.8} />
            <circle cx={hx} cy={hy} r={2.5} fill="#385247" />
          </g>
        ))}

        {/* Reset tactile switch */}
        <rect x={x + 40} y={y + 42} width={17} height={14} rx={2} fill="#d4c6a6" stroke="#5d6e63" strokeWidth={0.9} />
        <circle cx={x + 48.5} cy={y + 49} r={4.5} fill="#925a42" stroke="#643c2b" strokeWidth={0.8} />

        {/* Secondary USB-serial controller IC */}
        <rect x={x + 54} y={y + 72} width={44} height={20} rx={2} fill="#263a32" stroke="#1b2b25" strokeWidth={0.9} />
        <circle cx={x + 60} cy={y + 78} r={1.6} fill="#536b60" />

        {/* 16 MHz metallic crystal oscillator */}
        <rect x={x + 52} y={y + 106} width={28} height={11} rx={5.5} fill="#a9b5a5" stroke="#586a5f" strokeWidth={0.9} />
        <line x1={x + 58} y1={y + 109.5} x2={x + 74} y2={y + 109.5} stroke="#d7dfd1" strokeWidth={1} />

        {/* ATmega328P DIP-28 microcontroller */}
        <g>
          {DIP_LEGS.map((i) => (
            <g key={i}>
              <rect x={x + 137 + i * 8.4} y={y + 83} width={3.2} height={4.5} fill="#c4c9b2" />
              <rect x={x + 137 + i * 8.4} y={y + 118.5} width={3.2} height={4.5} fill="#c4c9b2" />
            </g>
          ))}
          <rect x={x + 133} y={y + 87} width={120} height={32} rx={3} fill="#26362f" stroke="#18241f" strokeWidth={1.1} />
          <path d={`M ${x + 133} ${y + 98.5} A 4.5 4.5 0 0 1 ${x + 133} ${y + 107.5}`} fill="#3b4d45" />
          <text x={x + 193} y={y + 106} className="uno-ic-text">ATMEGA328P-PU</text>
        </g>

        {/* ICSP 2x3 header dots on right edge */}
        {[0, 1].map((col) =>
          [0, 1, 2].map((row) => (
            <circle key={`icsp-${col}-${row}`} cx={x + 281 + col * 8} cy={y + 92 + row * 8} r={2.1} fill="#d4c6a6" stroke="#42594e" strokeWidth={0.7} />
          )),
        )}

        {/* Status LEDs: ON + L (D13) */}
        <g>
          <rect x={x + 266} y={y + 54} width={7} height={4.5} rx={1} fill={props.simActive ? "var(--live)" : "#789485"} />
          <text x={x + 277} y={y + 58.5} className="uno-led-label">ON</text>
          <rect x={x + 266} y={y + 66} width={7} height={4.5} rx={1} fill={d13High ? "#f2c77e" : "#62786d"} />
          {d13High && <circle cx={x + 269.5} cy={y + 68.2} r={7} fill="#f2c77e" opacity={0.32} />}
          <text x={x + 277} y={y + 70.5} className="uno-led-label">L</text>
        </g>

        {/* Silkscreen brand & labels */}
        <text x={x + 118} y={y + 60} className="uno-title">UNO</text>
        <text x={x + 118} y={y + 73} className="uno-sub">ATmega328P</text>
        <text x={x + 137} y={y + 135} className="uno-group-label">POWER</text>
        <text x={x + 222} y={y + 135} className="uno-group-label">ANALOG IN</text>

        {/* Female black header strips */}
        <rect x={x + 49} y={y + 5} width={107} height={14} rx={2} fill="#25312a" stroke="#18221c" strokeWidth={0.9} />
        <rect x={x + 167.5} y={y + 5} width={122.5} height={14} rx={2} fill="#25312a" stroke="#18221c" strokeWidth={0.9} />
        <rect x={x + 115} y={y + h - 19} width={45.5} height={14} rx={2} fill="#25312a" stroke="#18221c" strokeWidth={0.9} />
        <rect x={x + 177.5} y={y + h - 19} width={91.5} height={14} rx={2} fill="#25312a" stroke="#18221c" strokeWidth={0.9} />
      </g>

      {/* Interactive board pin sockets */}
      {anchors.map((a, i) => {
        const hl = props.highlight.has(a.pin);
        const dim = props.pendingIsPart && !hl;
        const active = props.pendingBoardPin === a.pin;
        const high = props.pinsHigh[a.pin] === 1;
        const wired = props.connectedPins.has(a.pin);
        const conflict = props.conflicts.has(a.pin);
        const cls = [
          "uno-pin",
          hl && "hl",
          dim && "dim",
          active && "active",
          high && "high",
          wired && "wired",
          conflict && "conflict",
        ].filter(Boolean).join(" ");
        const short = a.pin.startsWith("D") ? a.pin.slice(1) : a.pin;
        const isPwm = PWM_PINS.has(a.pin);
        const labelY = a.side === "top" ? a.y + 19 : a.y - 13;
        return (
          <g key={`${a.pin}-${i}`} className="uno-pin-group">
            <circle
              cx={a.x}
              cy={a.y}
              r={7.5}
              className="uno-pin-hit"
              role="button"
              tabIndex={0}
              aria-label={`Board pin ${a.pin}`}
              onPointerDown={(e) => {
                e.stopPropagation();
                props.onPin(a.pin);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  props.onPin(a.pin);
                }
              }}
              onPointerEnter={() => props.onHoverPin(a.pin)}
              onPointerLeave={() => props.onHoverPin(null)}
              onFocus={() => props.onHoverPin(a.pin)}
              onBlur={() => props.onHoverPin(null)}
            >
              <title>{`UNO · ${a.pin}${isPwm ? " (PWM ~)" : ""}`}</title>
            </circle>
            <rect
              x={a.x - 4.2}
              y={a.y - 4.2}
              width={8.4}
              height={8.4}
              rx={1.5}
              className={cls}
              pointerEvents="none"
            />
            <rect
              x={a.x - 1.7}
              y={a.y - 1.7}
              width={3.4}
              height={3.4}
              rx={0.6}
              className={high ? "uno-pin-core high" : wired ? "uno-pin-core wired" : "uno-pin-core"}
              pointerEvents="none"
            />
            <text x={a.x} y={labelY} className={a.pin === "GND" || a.pin === "3V3" ? "uno-pin-label tiny" : "uno-pin-label"}>
              {isPwm ? `~${short}` : short}
            </text>
          </g>
        );
      })}

      {/* Floating instrument callout badge */}
      {tipPin && tipAnchor && (
        <g
          className="uno-callout"
          transform={`translate(${tipAnchor.x}, ${tipAnchor.side === "top" ? y - 22 : y + h + 22})`}
          pointerEvents="none"
        >
          <rect x={-38} y={-10} width={76} height={20} rx={4} className="uno-callout-bg" />
          <text x={0} y={3.5} className="uno-callout-txt">
            {`UNO · ${tipPin}`}
          </text>
        </g>
      )}
    </g>
  );
}

// ---------- Interactive Functional Half-Size Breadboard ----------

const COL_LABELS = [1, 5, 10, 15, 20, 25, 30];

export interface BreadboardArtProps {
  pos?: Point;
  railTaps: { x: number; y: number; color: string }[];
  hoveredHoleId: string | null;
  pendingEndpoint: string | null;
  /** Hole ids currently targeted by snapping a dragged component onto the breadboard. */
  snapHoleIds?: Set<string>;
  /** Hole ids that have a wire attached directly to them. */
  wiredHoleIds?: Set<string>;
  /** Hole ids occupied by a component lead physically plugged into the breadboard. */
  pluggedHoleIds?: Set<string>;
  /** Live electrical states of breadboard strip/rail groups (5V, GND, signal voltages). */
  groupStates?: Map<string, BreadboardGroupState>;
  onHoleClick?: (holeId: string) => void;
  onHoleHover?: (holeId: string | null) => void;
  onDragStart?: (e: ReactPointerEvent<SVGGElement>) => void;
}

/** Fully interactive 400-point half-size solderless breadboard with Tinkercad-style green connected-strip highlighting. */
export function BreadboardArt({
  pos = BREADBOARD_DEFAULT,
  railTaps,
  hoveredHoleId,
  pendingEndpoint,
  snapHoleIds,
  wiredHoleIds,
  pluggedHoleIds,
  groupStates,
  onHoleClick,
  onHoleHover,
  onDragStart,
}: BreadboardArtProps) {
  const { x, y } = pos;
  const { w, h } = BREADBOARD_DEFAULT;

  // Determine which electrical strip/rail groups should illuminate in bright Tinkercad green!
  const activeGroups = new Set<string>();
  const primaryHole = hoveredHoleId ? breadboardHoleById(hoveredHoleId) : undefined;
  if (primaryHole) activeGroups.add(primaryHole.group);
  if (pendingEndpoint?.startsWith("bb.")) {
    const ph = breadboardHoleById(pendingEndpoint);
    if (ph) activeGroups.add(ph.group);
  }
  if (snapHoleIds) {
    for (const hid of snapHoleIds) {
      const sh = breadboardHoleById(hid);
      if (sh) activeGroups.add(sh.group);
    }
  }

  // Build subtle green bus bars connecting every hole in each highlighted strip/rail so connectivity is unmistakable.
  const groupBars: { key: string; x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const grp of activeGroups) {
    const members = breadboardHolesInGroup(grp);
    if (members.length < 2) continue;
    const first = members[0]!;
    const last = members[members.length - 1]!;
    groupBars.push({
      key: grp,
      x1: x + first.rx,
      y1: y + first.ry,
      x2: x + last.rx,
      y2: y + last.ry,
    });
  }

  const tipHole: BreadboardHole | undefined = primaryHole;
  const tipState = tipHole ? groupStates?.get(tipHole.group) : undefined;
  const tipVoltage = tipState?.voltage !== undefined ? ` · ${tipState.voltage.toFixed(1)}V` : tipState?.rail ? ` · ${tipState.rail}` : "";

  return (
    <g className="breadboard" aria-label="Breadboard">
      {/* Draggable ABS white/cream body */}
      <g className="board-drag-body" onPointerDown={onDragStart}>
        <rect x={x + 2} y={y + 4} width={w} height={h} rx={7} className="board-shadow" />
        <rect x={x} y={y} width={w} height={h} rx={7} fill="#e5e5d8" stroke="#8f9a88" strokeWidth={1.5} />
        <rect x={x + 3} y={y + 3} width={w - 6} height={h - 6} rx={5} fill="none" stroke="#f4f4eb" strokeWidth={1} opacity={0.85} />

        {/* Subtle recessed power rail bands */}
        <rect x={x + 12} y={y + 5} width={w - 24} height={22} rx={3} fill="#dcdccf" opacity={0.65} />
        <rect x={x + 12} y={y + h - 27} width={w - 24} height={22} rx={3} fill="#dcdccf" opacity={0.65} />

        {/* Top power rail lines (+5V red, GND blue) */}
        <line x1={x + 18} y1={y + BB_TOP_POS_Y - 5.2} x2={x + w - 18} y2={y + BB_TOP_POS_Y - 5.2} stroke="#d14c3e" strokeWidth={1.5} strokeLinecap="round" />
        <line x1={x + 18} y1={y + BB_TOP_NEG_Y + 5.2} x2={x + w - 18} y2={y + BB_TOP_NEG_Y + 5.2} stroke="#3877a8" strokeWidth={1.5} strokeLinecap="round" />
        <text x={x + 7.5} y={y + BB_TOP_POS_Y + 2.5} className="bb-sign pos">+</text>
        <text x={x + 8} y={y + BB_TOP_NEG_Y + 2.5} className="bb-sign neg">−</text>
        <text x={x + w - 13} y={y + BB_TOP_POS_Y + 2.5} className="bb-sign pos">+</text>
        <text x={x + w - 12.5} y={y + BB_TOP_NEG_Y + 2.5} className="bb-sign neg">−</text>

        {/* Bottom power rail lines */}
        <line x1={x + 18} y1={y + BB_BOT_POS_Y - 5.2} x2={x + w - 18} y2={y + BB_BOT_POS_Y - 5.2} stroke="#d14c3e" strokeWidth={1.5} strokeLinecap="round" />
        <line x1={x + 18} y1={y + BB_BOT_NEG_Y + 5.2} x2={x + w - 18} y2={y + BB_BOT_NEG_Y + 5.2} stroke="#3877a8" strokeWidth={1.5} strokeLinecap="round" />
        <text x={x + 7.5} y={y + BB_BOT_POS_Y + 2.5} className="bb-sign pos">+</text>
        <text x={x + 8} y={y + BB_BOT_NEG_Y + 2.5} className="bb-sign neg">−</text>
        <text x={x + w - 13} y={y + BB_BOT_POS_Y + 2.5} className="bb-sign pos">+</text>
        <text x={x + w - 12.5} y={y + BB_BOT_NEG_Y + 2.5} className="bb-sign neg">−</text>

        {/* Center DIP IC ravine channel */}
        <rect x={x + 13} y={y + 73.5} width={w - 26} height={6.5} rx={3} fill="#c2c7b7" stroke="#9ea695" strokeWidth={0.8} />

        {/* Row letter markings (a-e, f-j) */}
        {BB_TOP_ROW_NAMES.map((rowName, ri) => {
          const ry = y + BB_TOP_ROWS_Y0 + ri * BB_ROW_PITCH + 2.2;
          return (
            <g key={`rl-t-${rowName}`}>
              <text x={x + 10.5} y={ry} className="bb-axis-label">{rowName}</text>
              <text x={x + w - 10.5} y={ry} className="bb-axis-label">{rowName}</text>
            </g>
          );
        })}
        {BB_BOT_ROW_NAMES.map((rowName, ri) => {
          const ry = y + BB_BOT_ROWS_Y0 + ri * BB_ROW_PITCH + 2.2;
          return (
            <g key={`rl-b-${rowName}`}>
              <text x={x + 10.5} y={ry} className="bb-axis-label">{rowName}</text>
              <text x={x + w - 10.5} y={ry} className="bb-axis-label">{rowName}</text>
            </g>
          );
        })}

        {/* Column numbers (1, 5, 10, 15, 20, 25, 30) */}
        {COL_LABELS.map((c) => {
          const cx = x + BB_COL_X0 + (c - 1) * BB_COL_PITCH;
          return (
            <g key={`cl-${c}`}>
              <text x={cx} y={y + 30.8} className="bb-col-num">{c}</text>
              <text x={cx} y={y + 125.2} className="bb-col-num">{c}</text>
            </g>
          );
        })}
      </g>

      {/* Tinkercad-style bright green strip/rail connectivity bar underneath highlighted holes */}
      {groupBars.map((b) => (
        <line
          key={`grp-${b.key}`}
          x1={b.x1}
          y1={b.y1}
          x2={b.x2}
          y2={b.y2}
          className="bb-strip-link"
          pointerEvents="none"
        />
      ))}

      {/* All 400 interactive tie-point holes */}
      {BREADBOARD_HOLES.map((hole) => {
        const hx = x + hole.rx;
        const hy = y + hole.ry;
        const inActiveGroup = activeGroups.has(hole.group);
        const isPrimary = hoveredHoleId === hole.id || pendingEndpoint === hole.id || Boolean(snapHoleIds?.has(hole.id));
        const isWired = Boolean(wiredHoleIds?.has(hole.id));
        const isPlugged = Boolean(pluggedHoleIds?.has(hole.id));
        const gState = groupStates?.get(hole.group);
        const isPowered = Boolean(gState?.active);

        return (
          <g key={hole.id} className="bb-hole-group">
            {/* Green connected-strip ring highlight */}
            {inActiveGroup && (
              <circle
                cx={hx}
                cy={hy}
                r={isPrimary ? 4.3 : 3.5}
                className={isPrimary ? "bb-hole-ring primary" : "bb-hole-ring"}
                pointerEvents="none"
              />
            )}
            {/* Square physical breadboard socket */}
            <rect
              x={hx - 2.05}
              y={hy - 2.05}
              width={4.1}
              height={4.1}
              rx={0.7}
              className={[
                "bb-hole",
                inActiveGroup && "connected",
                isPrimary && "primary",
                (isWired || isPlugged) && "occupied",
                isPowered && "powered",
              ].filter(Boolean).join(" ")}
              pointerEvents="none"
            />
            {/* Occupied / plugged contact dot */}
            {(isWired || isPlugged) && (
              <circle
                cx={hx}
                cy={hy}
                r={1.3}
                fill={isPlugged ? "#d8c07a" : "#67d39b"}
                pointerEvents="none"
              />
            )}
            {/* Interactive clickable hit target */}
            <circle
              cx={hx}
              cy={hy}
              r={4.6}
              className="bb-hole-hit"
              role="button"
              tabIndex={-1}
              data-bb-hole={hole.id}
              data-bb-group={hole.group}
              data-bb-connected={inActiveGroup ? "true" : undefined}
              aria-label={hole.label}
              onPointerDown={(e) => {
                e.stopPropagation();
                onHoleClick?.(hole.id);
              }}
              onPointerEnter={() => onHoleHover?.(hole.id)}
              onPointerLeave={() => onHoleHover?.(null)}
            >
              <title>{`${hole.label}${gState?.voltage !== undefined ? ` (${gState.voltage.toFixed(1)}V)` : ""}`}</title>
            </circle>
          </g>
        );
      })}

      {/* Legacy power rail tap dots for auto-routed 5V/GND jumpers */}
      {railTaps.map((t, i) => (
        <g key={`tap-${i}`} pointerEvents="none">
          <circle cx={t.x} cy={t.y} r={3.6} fill="var(--surface-0)" opacity={0.85} />
          <circle cx={t.x} cy={t.y} r={2.3} fill={t.color} />
        </g>
      ))}

      {/* Floating breadboard hole callout badge (e.g. BB · e10 · 5.0V) */}
      {tipHole && (
        <g
          className="bb-callout"
          transform={`translate(${x + tipHole.rx}, ${tipHole.ry < h / 2 ? y - 16 : y + h + 18})`}
          pointerEvents="none"
        >
          <rect x={-52} y={-9.5} width={104} height={19} rx={4} className="bb-callout-bg" />
          <text x={0} y={3.3} className="bb-callout-txt">
            {`BB · ${tipHole.id.slice(3)}${tipVoltage}`}
          </text>
        </g>
      )}

      <text x={x + 2} y={y + h + 15} className="bb-caption">Breadboard (Half-size · 400 tie-points)</text>
    </g>
  );
}
