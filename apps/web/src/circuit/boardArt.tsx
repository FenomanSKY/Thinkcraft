// [Diubah oleh Gemini - 2026-11-29] Ilustrasi SVG orisinal Arduino Uno dan Breadboard beserta layout pin header dan callout pin.
import { PWM_PINS, type BoardPin } from "./catalog";

export const BOARD = { x: 34, y: 84, w: 308, h: 170 } as const;
export const BREADBOARD = { x: 34, y: 290, w: 308, h: 78 } as const;
export const BB_POS_RAIL_Y = BREADBOARD.y + 10; // 300 (+5V red rail)
export const BB_GND_RAIL_Y = BREADBOARD.y + 18; // 308 (GND slate rail)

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

export const BOARD_ANCHORS: BoardAnchor[] = [
  ...buildHeader(TOP_PINS, BOARD.x + 56, BOARD.y + 12, "top", TOP_GAP),
  ...buildHeader(BOTTOM_PINS, BOARD.x + 122, BOARD.y + BOARD.h - 12, "bottom", BOTTOM_GAP),
];

export function boardAnchorFor(pin: BoardPin, near?: { x: number; y: number }): BoardAnchor | undefined {
  // Power & ground wires prefer the bottom POWER header so they feed cleanly onto the breadboard rails.
  if (pin === "GND" || pin === "5V" || pin === "3V3") {
    const powerAnchor = BOARD_ANCHORS.find((a) => a.pin === pin && a.side === "bottom");
    if (powerAnchor) return powerAnchor;
  }
  let best: BoardAnchor | undefined;
  let bestD = Infinity;
  for (const a of BOARD_ANCHORS) {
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

export interface BoardArtProps {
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
}

const MOUNTING_HOLES: [number, number][] = [
  [BOARD.x + 14, BOARD.y + 14],
  [BOARD.x + BOARD.w - 14, BOARD.y + 14],
  [BOARD.x + 14, BOARD.y + BOARD.h - 14],
  [BOARD.x + BOARD.w - 14, BOARD.y + BOARD.h - 14],
];

const DIP_LEGS = Array.from({ length: 14 }, (_, i) => i);

/** Illustrated Arduino Uno board with authentic headers, USB/power jacks, DIP IC, silkscreen and interactive pins. */
export function UnoBoardArt(props: BoardArtProps) {
  const { x, y, w, h } = BOARD;
  const d13High = props.pinsHigh["D13"] === 1;
  const tipPin = props.hoveredPin ?? props.pendingBoardPin ?? props.selectedPin;
  const tipAnchor = tipPin ? BOARD_ANCHORS.find((a) => a.pin === tipPin) : undefined;

  return (
    <g className="uno" aria-label="Arduino Uno">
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
      {MOUNTING_HOLES.map(([hx, hy], idx) => (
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

      {/* Interactive board pin sockets */}
      {BOARD_ANCHORS.map((a, i) => {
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
            {/* Larger transparent hit area for reliable clicking & keyboard focus */}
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
            {/* Square female socket surround */}
            <rect
              x={a.x - 4.2}
              y={a.y - 4.2}
              width={8.4}
              height={8.4}
              rx={1.5}
              className={cls}
              pointerEvents="none"
            />
            {/* Metallic inner contact */}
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

      {/* Floating instrument callout badge (matches UNO · D9 pill in d-circuit.png) */}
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

const BB_COLS = Array.from({ length: 30 }, (_, i) => i);
const BB_RAIL_GROUPS = [0, 1, 2, 3, 4];

/** Illustrated solderless breadboard positioned below the Uno, matching d-circuit.png. */
export function BreadboardArt({
  railTaps,
}: {
  railTaps: { x: number; y: number; color: string }[];
}) {
  const { x, y, w, h } = BREADBOARD;
  const topRows = [y + 24, y + 29.5, y + 35];
  const botRows = [y + 45.5, y + 51, y + 56.5];
  return (
    <g className="breadboard" aria-label="Breadboard">
      <rect x={x + 2} y={y + 4} width={w} height={h} rx={6} className="board-shadow" />
      <rect x={x} y={y} width={w} height={h} rx={6} fill="#d7d7c2" stroke="#8c9684" strokeWidth={1.5} />
      <rect x={x + 3} y={y + 3} width={w - 6} height={h - 6} rx={4} fill="none" stroke="#e6e6d5" strokeWidth={1} opacity={0.65} />

      {/* Top power rail lines (+5V red, GND slate-teal) */}
      <line x1={x + 14} y1={BB_POS_RAIL_Y - 3} x2={x + w - 14} y2={BB_POS_RAIL_Y - 3} stroke="#b1705e" strokeWidth={1.3} />
      <line x1={x + 14} y1={BB_GND_RAIL_Y + 3} x2={x + w - 14} y2={BB_GND_RAIL_Y + 3} stroke="#6b8f96" strokeWidth={1.3} />
      <text x={x + 6} y={BB_POS_RAIL_Y + 2} className="bb-sign pos">+</text>
      <text x={x + 6.5} y={BB_GND_RAIL_Y + 2.5} className="bb-sign neg">−</text>

      {/* Top rail holes */}
      {BB_RAIL_GROUPS.map((g) =>
        [0, 1, 2, 3, 4].map((j) => {
          const hx = x + 22 + g * 55 + j * 9;
          return (
            <g key={`tr-${g}-${j}`}>
              <rect x={hx - 1.5} y={BB_POS_RAIL_Y - 1.5} width={3} height={3} rx={0.5} fill="#6e7c6f" />
              <rect x={hx - 1.5} y={BB_GND_RAIL_Y - 1.5} width={3} height={3} rx={0.5} fill="#6e7c6f" />
            </g>
          );
        }),
      )}

      {/* Center DIP channel */}
      <rect x={x + 12} y={y + 39} width={w - 24} height={3.5} rx={1.5} fill="#9caa97" />

      {/* Main tie-point matrix (6 rows × 30 cols) */}
      {BB_COLS.map((c) => {
        const hx = x + 19 + c * 9.3;
        return (
          <g key={`c-${c}`}>
            {topRows.map((ry, ri) => (
              <rect key={`t-${ri}`} x={hx - 1.5} y={ry - 1.5} width={3} height={3} rx={0.5} fill="#728072" />
            ))}
            {botRows.map((ry, ri) => (
              <rect key={`b-${ri}`} x={hx - 1.5} y={ry - 1.5} width={3} height={3} rx={0.5} fill="#728072" />
            ))}
          </g>
        );
      })}

      {/* Bottom power rails */}
      <line x1={x + 14} y1={y + h - 13} x2={x + w - 14} y2={y + h - 13} stroke="#b1705e" strokeWidth={1.3} />
      <line x1={x + 14} y1={y + h - 6} x2={x + w - 14} y2={y + h - 6} stroke="#6b8f96" strokeWidth={1.3} />
      {BB_RAIL_GROUPS.map((g) =>
        [0, 1, 2, 3, 4].map((j) => {
          const hx = x + 22 + g * 55 + j * 9;
          return (
            <rect key={`br-${g}-${j}`} x={hx - 1.5} y={y + h - 11} width={3} height={3} rx={0.5} fill="#6e7c6f" />
          );
        }),
      )}

      {/* Plugged-in wire terminal sockets on the power rails */}
      {railTaps.map((t, i) => (
        <g key={`tap-${i}`} pointerEvents="none">
          <circle cx={t.x} cy={t.y} r={3.6} fill="var(--surface-0)" opacity={0.85} />
          <circle cx={t.x} cy={t.y} r={2.3} fill={t.color} />
        </g>
      ))}

      <text x={x + 2} y={y + h + 14} className="bb-caption">Breadboard</text>
    </g>
  );
}
