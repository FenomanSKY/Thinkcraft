// [Diubah oleh Gemini - 2026-12-07] Solver netlist & analisis DC rangkaian nyata (strip breadboard, resistor 4-gelang, dioda searah, kapasitor, arus LED + peringatan over-current ala Tinkercad).
import type { LayoutPlacement, PartInstance, PartKind, PinId, WireSpec } from "@rakit/shared";
import {
  BREADBOARD_DEFAULT,
  breadboardHoleById,
  isBreadboardEndpoint,
  nearestBreadboardHole,
  type Point,
} from "./breadboard";
import { missingPins, type BoardPin } from "./catalog";

export const PASSIVE_KINDS = new Set<PartKind>(["resistor", "capacitor", "diode"]);

export function isPassivePart(kind: PartKind): boolean {
  return PASSIVE_KINDS.has(kind);
}

// ---------- Resistor 4-band IEC 60062 color code ----------

const DIGIT_COLORS = [
  "#1b1d1c", // 0 black
  "#7b4628", // 1 brown
  "#cf3a32", // 2 red
  "#e87d24", // 3 orange
  "#eac635", // 4 yellow
  "#38964b", // 5 green
  "#2e72c4", // 6 blue
  "#7d46ad", // 7 violet
  "#80878c", // 8 grey
  "#f1f2ee", // 9 white
] as const;

const MULTIPLIER_COLORS: Record<number, string> = {
  [-2]: "#bfc5c9", // silver (0.01)
  [-1]: "#d4af37", // gold (0.1)
  0: DIGIT_COLORS[0],
  1: DIGIT_COLORS[1],
  2: DIGIT_COLORS[2],
  3: DIGIT_COLORS[3],
  4: DIGIT_COLORS[4],
  5: DIGIT_COLORS[5],
  6: DIGIT_COLORS[6],
  7: DIGIT_COLORS[7],
};

/** Compute standard 4-band resistor SVG fill colors [band1, band2, multiplier, tolerance(gold)]. */
export function resistorColorBands(ohmsRaw: number): [string, string, string, string] {
  const ohms = Number.isFinite(ohmsRaw) && ohmsRaw > 0 ? Math.min(99_000_000, Math.max(1, ohmsRaw)) : 220;
  const exp = Math.floor(Math.log10(ohms));
  const multExp = Math.max(-2, Math.min(7, exp - 1));
  const scaled = Math.round(ohms / 10 ** multExp);
  const clamped = Math.max(10, Math.min(99, scaled));
  const d1 = Math.floor(clamped / 10) % 10;
  const d2 = clamped % 10;
  return [
    DIGIT_COLORS[d1] ?? DIGIT_COLORS[2],
    DIGIT_COLORS[d2] ?? DIGIT_COLORS[2],
    MULTIPLIER_COLORS[multExp] ?? DIGIT_COLORS[1],
    "#d4af37", // ±5% gold tolerance band
  ];
}

export function formatResistance(ohms: number): string {
  if (!Number.isFinite(ohms) || ohms <= 0) return "0 Ω";
  if (ohms >= 1_000_000) return `${trimZeros(ohms / 1_000_000)} MΩ`;
  if (ohms >= 1_000) return `${trimZeros(ohms / 1_000)} kΩ`;
  return `${trimZeros(ohms)} Ω`;
}

export function formatCapacitance(uf: number): string {
  if (!Number.isFinite(uf) || uf <= 0) return "0 µF";
  if (uf < 0.001) return `${trimZeros(uf * 1_000_000)} pF`;
  if (uf < 1) return `${trimZeros(uf * 1_000)} nF`;
  return `${trimZeros(uf)} µF`;
}

function trimZeros(v: number): string {
  const s = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
  return s.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
}

// ---------- Electrical diagnostics types ----------

export interface PartElectricalDiag {
  partId: string;
  kind: PartKind;
  status: "ok" | "idle" | "overcurrent" | "dim" | "reverse-blocked" | "overload" | "forward" | "charged";
  currentMa?: number;
  voltageDropV?: number;
  powerMw?: number;
  seriesOhms?: number;
  brightnessScale?: number;
  warning?: string;
}

export interface CircuitWarning {
  partId?: string;
  severity: "error" | "warn";
  message: string;
}

export interface BreadboardGroupState {
  voltage?: number;
  rail?: "5V" | "3V3" | "GND" | "signal";
  active: boolean;
}

export interface CircuitAnalysis {
  /** Active parts with effective Uno pins resolved across breadboard strips, jumper wires, and series passives. */
  resolvedParts: PartInstance[];
  /** Active parts still missing required pins even after netlist resolution. */
  unwiredParts: { part: PartInstance; missing: string[] }[];
  /** Map "partId.pin" -> breadboard hole id for pins physically plugged into breadboard holes. */
  partPinBreadboardHoles: Map<string, string>;
  /** Map "partId.pin" -> effective resolved BoardPin (direct or via breadboard/passives). */
  partPinResolvedBoard: Map<string, BoardPin>;
  /** Per-part electrical status (LED current/overcurrent, resistor drop/power, diode direction, capacitor V). */
  partDiagnostics: Record<string, PartElectricalDiag>;
  /** DC voltage of each breadboard strip/rail group when known. */
  breadboardGroupStates: Map<string, BreadboardGroupState>;
  /** Map of union-find root net id -> solved DC voltage (V). */
  netVoltages: Map<string, number>;
  /** Short-circuit descriptions (e.g. 5V directly shorted to GND). */
  shortCircuits: string[];
  /** Combined human-readable warnings for status bar & inspector. */
  warnings: CircuitWarning[];
  /** Helper to query solved DC voltage at any endpoint ("uno.D13", "bb.e10", "resistor1.t1"). */
  voltageAt: (endpoint: string) => number | undefined;
}

export interface SolveCircuitInput {
  parts: PartInstance[];
  wires: WireSpec[];
  layout?: Record<string, LayoutPlacement>;
  /** Optional world coordinates for every "partId.pin" so physical insertion into breadboard holes connects automatically. */
  pinWorldPositions?: Map<string, Point>;
  simPins?: Partial<Record<PinId, 0 | 1>>;
  simPwm?: Partial<Record<PinId, number>>;
  simActive?: boolean;
}

// ---------- Union-Find ----------

class UnionFind {
  private parent = new Map<string, string>();

  find(x: string): string {
    let cur = x;
    while (this.parent.has(cur) && this.parent.get(cur) !== cur) {
      cur = this.parent.get(cur)!;
    }
    let p = x;
    while (p !== cur) {
      const next = this.parent.get(p) ?? cur;
      this.parent.set(p, cur);
      p = next;
    }
    if (!this.parent.has(cur)) this.parent.set(cur, cur);
    return cur;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }

  roots(): string[] {
    const out = new Set<string>();
    for (const k of this.parent.keys()) out.add(this.find(k));
    return [...out];
  }
}

const ALL_BOARD_PINS: BoardPin[] = [
  "5V", "3V3", "GND",
  "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13",
  "A0", "A1", "A2", "A3", "A4", "A5",
];

const LED_VF: Record<string, number> = {
  red: 2.0,
  yellow: 2.1,
  amber: 2.1,
  green: 2.2,
  blue: 3.1,
  white: 3.1,
};

/** Normalize an endpoint string to its electrical node id (breadboard holes collapse to their copper strip group). */
export function electricalNodeOf(endpoint: string): string {
  if (isBreadboardEndpoint(endpoint)) {
    return breadboardHoleById(endpoint)!.group;
  }
  return endpoint;
}

interface PassiveEdge {
  part: PartInstance;
  kind: "resistor" | "diode" | "capacitor";
  netA: string; // resistor.t1, diode.anode, capacitor.pos
  netB: string; // resistor.t2, diode.cathode, capacitor.neg
  ohms: number;
  forwardV: number;
  capacitanceUf: number;
}

interface PathMatch {
  boardPin: BoardPin;
  seriesOhms: number;
  diodeDropV: number;
  /** True when the path passed through a diode in the reverse direction (cathode -> anode). */
  reverseBlocked: boolean;
  /** Resistors traversed along this path, for distributing LED branch current display. */
  resistorIds: string[];
}

function isBoardPinEndpoint(ep: string): ep is `uno.${BoardPin}` {
  return ep.startsWith("uno.") && ALL_BOARD_PINS.includes(ep.slice(4) as BoardPin);
}

/**
 * Full electrical netlist solver + DC analyzer for the circuit editor and simulator.
 */
export function solveCircuitNetlist(input: SolveCircuitInput): CircuitAnalysis {
  const { parts, wires, layout, pinWorldPositions, simPins = {}, simPwm = {}, simActive = false } = input;
  const uf = new UnionFind();
  const bbOrigin: Point = layout?.breadboard ?? BREADBOARD_DEFAULT;

  // Register all Arduino Uno pins as distinct electrical nodes.
  for (const pin of ALL_BOARD_PINS) {
    uf.find(`uno.${pin}`);
  }

  // Track which part pins have explicit wires or breadboard insertion.
  const explicitPartPins = new Set<string>();
  const partPinBreadboardHoles = new Map<string, string>();

  // 1. Connect all explicit wires from ProjectFile.wires.
  for (const w of wires) {
    if (!w.from || !w.to) continue;
    const a = electricalNodeOf(w.from);
    const b = electricalNodeOf(w.to);
    uf.union(a, b);
    if (!w.from.startsWith("uno.") && !isBreadboardEndpoint(w.from)) explicitPartPins.add(w.from);
    if (!w.to.startsWith("uno.") && !isBreadboardEndpoint(w.to)) explicitPartPins.add(w.to);
  }

  // 2. Connect pins physically plugged into breadboard holes (within 5.5 px of a hole center).
  if (pinWorldPositions) {
    for (const [ep, pt] of pinWorldPositions.entries()) {
      const hit = nearestBreadboardHole(pt, bbOrigin, 5.5);
      if (hit) {
        partPinBreadboardHoles.set(ep, hit.hole.id);
        uf.union(ep, hit.hole.group);
      }
    }
  }

  // 3. Backward-compatibility: honor legacy PartInstance.pins entries whenever no explicit wire already overrides them.
  for (const p of parts) {
    if (p.kind === "arduino-uno") continue;
    for (const [pinName, target] of Object.entries(p.pins)) {
      if (!target) continue;
      const ep = `${p.id}.${pinName}`;
      if (!explicitPartPins.has(ep)) {
        uf.union(ep, `uno.${target}`);
      }
    }
  }

  // Map each net root -> set of BoardPins directly on that ideal conductor net.
  const netBoardPins = new Map<string, Set<BoardPin>>();
  for (const pin of ALL_BOARD_PINS) {
    const root = uf.find(`uno.${pin}`);
    const set = netBoardPins.get(root);
    if (set) set.add(pin);
    else netBoardPins.set(root, new Set([pin]));
  }

  // Detect hard short circuits (5V or 3V3 directly shorted to GND).
  const shortCircuits: string[] = [];
  const warnings: CircuitWarning[] = [];
  const rootGnd = uf.find("uno.GND");
  const root5V = uf.find("uno.5V");
  const root3V3 = uf.find("uno.3V3");
  if (root5V === rootGnd) {
    const msg = "Short circuit: 5V is connected directly to GND!";
    shortCircuits.push(msg);
    warnings.push({ severity: "error", message: msg });
  }
  if (root3V3 === rootGnd) {
    const msg = "Short circuit: 3V3 is connected directly to GND!";
    shortCircuits.push(msg);
    warnings.push({ severity: "error", message: msg });
  }

  // 4. Build passive component edge graph between electrical nets.
  const passiveEdges: PassiveEdge[] = [];
  const adj = new Map<string, { edge: PassiveEdge; toNet: string; forward: boolean }[]>();
  const addAdj = (fromNet: string, item: { edge: PassiveEdge; toNet: string; forward: boolean }) => {
    const list = adj.get(fromNet);
    if (list) list.push(item);
    else adj.set(fromNet, [item]);
  };

  for (const p of parts) {
    if (p.kind === "resistor") {
      const ohms = typeof p.props.resistanceOhms === "number" && p.props.resistanceOhms > 0 ? p.props.resistanceOhms : 220;
      const netA = uf.find(`${p.id}.t1`);
      const netB = uf.find(`${p.id}.t2`);
      const edge: PassiveEdge = { part: p, kind: "resistor", netA, netB, ohms, forwardV: 0, capacitanceUf: 0 };
      passiveEdges.push(edge);
      if (netA !== netB) {
        addAdj(netA, { edge, toNet: netB, forward: true });
        addAdj(netB, { edge, toNet: netA, forward: true });
      }
    } else if (p.kind === "diode") {
      const forwardV = typeof p.props.forwardV === "number" && p.props.forwardV >= 0 ? p.props.forwardV : 0.7;
      const netA = uf.find(`${p.id}.anode`);
      const netB = uf.find(`${p.id}.cathode`);
      const edge: PassiveEdge = { part: p, kind: "diode", netA, netB, ohms: 1, forwardV, capacitanceUf: 0 };
      passiveEdges.push(edge);
      if (netA !== netB) {
        // When tracing backward from a load's anode toward a source, current flows source -> diode.anode -> diode.cathode -> load.
        // Forward flag marks anode -> cathode direction.
        addAdj(netA, { edge, toNet: netB, forward: true });
        addAdj(netB, { edge, toNet: netA, forward: false });
      }
    } else if (p.kind === "capacitor") {
      const capacitanceUf = typeof p.props.capacitanceUf === "number" && p.props.capacitanceUf > 0 ? p.props.capacitanceUf : 100;
      const netA = uf.find(`${p.id}.pos`);
      const netB = uf.find(`${p.id}.neg`);
      passiveEdges.push({ part: p, kind: "capacitor", netA, netB, ohms: Infinity, forwardV: 0, capacitanceUf });
    }
  }

  /**
   * Trace from a starting net through resistors/diodes to find reachable Arduino Uno pins.
   * `flowDirection`:
   *   - "fromSource": current flows FROM boardPin INTO startNet (e.g. searching for anode supply pin).
   *                   Moving away from startNet toward boardPin traverses diodes in reverse (cathode -> anode = forward=false).
   *   - "toGround":   current flows FROM startNet INTO boardPin (e.g. searching for cathode GND pin).
   *                   Moving away from startNet toward boardPin traverses diodes forward (anode -> cathode = forward=true).
   *   - "any":        bidirectional signal trace (allows resistor paths; diodes allowed either way for discovery).
   */
  function findBoardPinPaths(
    startNet: string,
    flowDirection: "fromSource" | "toGround" | "any",
    filterPin?: (pin: BoardPin) => boolean,
  ): PathMatch[] {
    interface QItem {
      net: string;
      seriesOhms: number;
      diodeDropV: number;
      reverseBlocked: boolean;
      resistorIds: string[];
      depth: number;
    }
    const results: PathMatch[] = [];
    const visitedBest = new Map<string, number>(); // key = `${net}|${reverseBlocked}` -> minOhms
    const queue: QItem[] = [{ net: startNet, seriesOhms: 0, diodeDropV: 0, reverseBlocked: false, resistorIds: [], depth: 0 }];

    while (queue.length > 0) {
      queue.sort((a, b) => (a.reverseBlocked === b.reverseBlocked ? a.seriesOhms - b.seriesOhms : a.reverseBlocked ? 1 : -1));
      const cur = queue.shift()!;
      const vKey = `${cur.net}|${cur.reverseBlocked ? 1 : 0}`;
      const prevBest = visitedBest.get(vKey);
      if (prevBest !== undefined && prevBest <= cur.seriesOhms) continue;
      visitedBest.set(vKey, cur.seriesOhms);

      const pinsHere = netBoardPins.get(cur.net);
      if (pinsHere) {
        for (const bp of pinsHere) {
          if (!filterPin || filterPin(bp)) {
            results.push({
              boardPin: bp,
              seriesOhms: cur.seriesOhms,
              diodeDropV: cur.diodeDropV,
              reverseBlocked: cur.reverseBlocked,
              resistorIds: cur.resistorIds,
            });
          }
        }
      }

      if (cur.depth >= 6) continue;
      const neighbors = adj.get(cur.net);
      if (!neighbors) continue;
      for (const n of neighbors) {
        if (n.edge.kind === "capacitor") continue;
        if (n.edge.kind === "resistor") {
          queue.push({
            net: n.toNet,
            seriesOhms: cur.seriesOhms + n.edge.ohms,
            diodeDropV: cur.diodeDropV,
            reverseBlocked: cur.reverseBlocked,
            resistorIds: [...cur.resistorIds, n.edge.part.id],
            depth: cur.depth + 1,
          });
        } else if (n.edge.kind === "diode") {
          // If tracing fromSource (load -> source), current moves source -> load, so stepping load -> source crosses cathode -> anode (n.forward === false).
          // If tracing toGround (load -> ground), current moves load -> ground, so stepping load -> ground crosses anode -> cathode (n.forward === true).
          const isForwardFlow =
            flowDirection === "any"
              ? true
              : flowDirection === "fromSource"
                ? !n.forward
                : n.forward;
          queue.push({
            net: n.toNet,
            seriesOhms: cur.seriesOhms + 1,
            diodeDropV: cur.diodeDropV + n.edge.forwardV,
            reverseBlocked: cur.reverseBlocked || !isForwardFlow,
            resistorIds: cur.resistorIds,
            depth: cur.depth + 1,
          });
        }
      }
    }

    return results;
  }

  // 5. Solve DC node voltages via Gauss-Seidel relaxation on resistive network.
  const fixedVoltages = new Map<string, number>();
  fixedVoltages.set(uf.find("uno.GND"), 0);
  if (simActive) {
    fixedVoltages.set(uf.find("uno.5V"), 5);
    fixedVoltages.set(uf.find("uno.3V3"), 3.3);
    for (const pin of ALL_BOARD_PINS) {
      if (pin === "5V" || pin === "3V3" || pin === "GND") continue;
      const pId = pin as PinId;
      const pwmDuty = simPwm[pId];
      const digital = simPins[pId];
      if (typeof pwmDuty === "number" && pwmDuty > 0) {
        fixedVoltages.set(uf.find(`uno.${pin}`), 5 * Math.max(0, Math.min(1, pwmDuty)));
      } else if (digital === 1) {
        fixedVoltages.set(uf.find(`uno.${pin}`), 5);
      } else if (digital === 0) {
        fixedVoltages.set(uf.find(`uno.${pin}`), 0);
      }
    }
  }

  const netVoltages = new Map<string, number>(fixedVoltages);
  const resNeighbors = new Map<string, { to: string; g: number }[]>();
  for (const e of passiveEdges) {
    if (e.kind !== "resistor" || e.netA === e.netB) continue;
    const g = 1 / Math.max(1, e.ohms);
    resNeighbors.set(e.netA, [...(resNeighbors.get(e.netA) ?? []), { to: e.netB, g }]);
    resNeighbors.set(e.netB, [...(resNeighbors.get(e.netB) ?? []), { to: e.netA, g }]);
  }

  // Propagate initial guesses & relax free resistive nodes (24 iterations converges voltage dividers cleanly).
  for (let iter = 0; iter < 24; iter++) {
    for (const [net, nbs] of resNeighbors.entries()) {
      if (fixedVoltages.has(net)) continue;
      let num = 0;
      let den = 0;
      for (const nb of nbs) {
        const v = netVoltages.get(nb.to);
        if (v !== undefined) {
          num += v * nb.g;
          den += nb.g;
        }
      }
      if (den > 0) netVoltages.set(net, num / den);
    }
  }

  // 6. Resolve effective pins for active parts & compute per-part electrical diagnostics.
  const resolvedParts: PartInstance[] = [];
  const unwiredParts: { part: PartInstance; missing: string[] }[] = [];
  const partPinResolvedBoard = new Map<string, BoardPin>();
  const partDiagnostics: Record<string, PartElectricalDiag> = {};
  const extraResistorCurrentMa = new Map<string, number>();

  const pinVoltage = (pin: BoardPin): number | undefined => {
    if (pin === "GND") return 0;
    if (pin === "5V") return simActive ? 5 : undefined;
    if (pin === "3V3") return simActive ? 3.3 : undefined;
    if (!simActive) return undefined;
    const pId = pin as PinId;
    const pwm = simPwm[pId];
    if (typeof pwm === "number" && pwm > 0) return 5 * Math.max(0, Math.min(1, pwm));
    const level = simPins[pId];
    return level === 1 ? 5 : level === 0 ? 0 : undefined;
  };

  for (const p of parts) {
    if (p.kind === "arduino-uno") {
      resolvedParts.push(p);
      continue;
    }
    if (isPassivePart(p.kind)) continue;

    const effectivePins: Record<string, BoardPin> = { ...p.pins };

    // Inspect every declared pin + any pin referenced by wires/breadboard.
    const candidatePinNames = new Set<string>(Object.keys(p.pins));
    for (const w of wires) {
      if (w.from.startsWith(`${p.id}.`)) candidatePinNames.add(w.from.slice(p.id.length + 1));
      if (w.to.startsWith(`${p.id}.`)) candidatePinNames.add(w.to.slice(p.id.length + 1));
    }
    for (const ep of partPinBreadboardHoles.keys()) {
      if (ep.startsWith(`${p.id}.`)) candidatePinNames.add(ep.slice(p.id.length + 1));
    }
    // Always check standard pins for common components so breadboard-only wiring works cleanly.
    if (p.kind === "led") {
      candidatePinNames.add("anode");
      candidatePinNames.add("cathode");
    }

    for (const pinName of candidatePinNames) {
      const ep = `${p.id}.${pinName}`;
      const net = uf.find(ep);
      const isPowerPin = pinName === "vcc";
      const isGroundPin = pinName === "gnd" || pinName === "cathode";
      const flowDir = p.kind === "led" ? (pinName === "anode" ? "fromSource" : "toGround") : "any";

      const paths = findBoardPinPaths(net, flowDir, (bp) => {
        if (isPowerPin) return bp === "5V" || bp === "3V3";
        if (isGroundPin) return bp === "GND" || (p.kind === "led" && bp !== "5V" && bp !== "3V3");
        if (pinName === "anode") return bp !== "GND";
        return bp !== "5V" && bp !== "3V3" && bp !== "GND";
      });

      // Pick best non-blocked path (lowest series resistance, preferring direct MCU pin).
      const bestValid = paths.find((m) => !m.reverseBlocked);
      if (bestValid) {
        effectivePins[pinName] = bestValid.boardPin;
        partPinResolvedBoard.set(ep, bestValid.boardPin);
      } else if (explicitPartPins.has(ep) && !bestValid) {
        // Explicit wire exists but does not reach a compatible Uno pin: do not retain stale direct pin.
        delete effectivePins[pinName];
      }
    }

    // Special electrical analysis for LED (real series resistance, current, diode direction & Tinkercad overcurrent badge).
    if (p.kind === "led") {
      const anodeNet = uf.find(`${p.id}.anode`);
      const cathodeNet = uf.find(`${p.id}.cathode`);
      const anodePaths = findBoardPinPaths(anodeNet, "fromSource", (bp) => bp !== "GND");
      const cathodePaths = findBoardPinPaths(cathodeNet, "toGround", (bp) => bp === "GND" || (bp !== "5V" && bp !== "3V3"));

      const bestAnode = anodePaths.find((m) => !m.reverseBlocked) ?? anodePaths[0];
      const bestCathode = cathodePaths.find((m) => !m.reverseBlocked) ?? cathodePaths[0];

      const blocked = Boolean(bestAnode?.reverseBlocked || bestCathode?.reverseBlocked);
      if (blocked) {
        delete effectivePins.anode;
        partDiagnostics[p.id] = {
          partId: p.id,
          kind: "led",
          status: "reverse-blocked",
          currentMa: 0,
          brightnessScale: 0,
          warning: `${p.id}: blocked by reverse-biased diode`,
        };
        if (simActive) {
          warnings.push({ partId: p.id, severity: "warn", message: `${p.id}: blocked by reverse-biased diode` });
        }
      } else if (bestAnode) {
        const seriesOhms = bestAnode.seriesOhms + (bestCathode ? bestCathode.seriesOhms : 0);
        const diodeDropV = bestAnode.diodeDropV + (bestCathode ? bestCathode.diodeDropV : 0);
        const colorName = typeof p.props.color === "string" ? p.props.color.toLowerCase() : "red";
        const vf = LED_VF[colorName] ?? 2.0;

        // If cathode is wired to GND (or a LOW pin), compute true branch current; if cathode is omitted in a legacy quick test, stay compatible.
        const vAnode = pinVoltage(bestAnode.boardPin);
        const vCathode = bestCathode ? pinVoltage(bestCathode.boardPin) : undefined;
        const hasReturnPath = Boolean(bestCathode);

        if (simActive && vAnode !== undefined && (!hasReturnPath || (vCathode !== undefined && vAnode > vCathode))) {
          const vDiff = hasReturnPath && vCathode !== undefined ? vAnode - vCathode : vAnode;
          const headroom = Math.max(0, vDiff - vf - diodeDropV);
          const rTotal = Math.max(25, seriesOhms + 25); // 25 Ω ATmega328P pin output driver impedance
          const currentMa = hasReturnPath ? (headroom / rTotal) * 1000 : (headroom / Math.max(220, seriesOhms + 220)) * 1000;

          // Propagate branch current to series resistors so their Inspector readout reflects the live LED load.
          for (const rId of [...bestAnode.resistorIds, ...(bestCathode?.resistorIds ?? [])]) {
            extraResistorCurrentMa.set(rId, (extraResistorCurrentMa.get(rId) ?? 0) + currentMa);
          }

          if (hasReturnPath && currentMa > 25) {
            const msg = `Current through ${p.id} is ${Math.round(currentMa)} mA (max 20 mA). Add a 220 Ω resistor!`;
            partDiagnostics[p.id] = {
              partId: p.id,
              kind: "led",
              status: "overcurrent",
              currentMa,
              seriesOhms,
              brightnessScale: 1,
              warning: msg,
            };
            warnings.push({ partId: p.id, severity: "warn", message: msg });
          } else if (currentMa <= 0.05) {
            partDiagnostics[p.id] = {
              partId: p.id,
              kind: "led",
              status: "idle",
              currentMa: 0,
              seriesOhms,
              brightnessScale: 0,
            };
          } else if (currentMa < 4) {
            partDiagnostics[p.id] = {
              partId: p.id,
              kind: "led",
              status: "dim",
              currentMa,
              seriesOhms,
              brightnessScale: Math.max(0.12, Math.min(0.65, currentMa / 5)),
            };
          } else {
            partDiagnostics[p.id] = {
              partId: p.id,
              kind: "led",
              status: "ok",
              currentMa,
              seriesOhms,
              brightnessScale: Math.min(1, 0.48 + (currentMa / 15) * 0.52),
            };
          }
        } else {
          partDiagnostics[p.id] = {
            partId: p.id,
            kind: "led",
            status: "idle",
            currentMa: 0,
            seriesOhms,
            brightnessScale: 0,
          };
        }
      }
    }

    const resolved: PartInstance = { ...p, pins: effectivePins };
    const missing = missingPins(resolved);
    if (missing.length > 0) {
      unwiredParts.push({ part: resolved, missing });
    } else {
      resolvedParts.push(resolved);
    }
  }

  // 7. Compute live electrical readouts for passive components (resistor, diode, capacitor).
  for (const e of passiveEdges) {
    const va = netVoltages.get(e.netA);
    const vb = netVoltages.get(e.netB);
    if (e.kind === "resistor") {
      let currentMa = 0;
      let voltageDropV = 0;
      if (simActive && va !== undefined && vb !== undefined) {
        voltageDropV = Math.abs(va - vb);
        currentMa = (voltageDropV / Math.max(1, e.ohms)) * 1000;
      }
      const branchMa = extraResistorCurrentMa.get(e.part.id) ?? 0;
      if (branchMa > currentMa) {
        currentMa = branchMa;
        voltageDropV = (branchMa / 1000) * e.ohms;
      }
      const powerMw = (currentMa * voltageDropV);
      const overload = simActive && powerMw > 250; // standard 1/4 W resistor
      const warning = overload ? `${e.part.id}: ${powerMw.toFixed(0)} mW exceeds 250 mW (1/4 W) rating` : undefined;
      if (warning) warnings.push({ partId: e.part.id, severity: "warn", message: warning });
      partDiagnostics[e.part.id] = {
        partId: e.part.id,
        kind: "resistor",
        status: !simActive ? "idle" : overload ? "overload" : "ok",
        currentMa,
        voltageDropV,
        powerMw,
        seriesOhms: e.ohms,
        warning,
      };
    } else if (e.kind === "diode") {
      if (simActive && va !== undefined && vb !== undefined) {
        const diff = va - vb;
        const forward = diff >= e.forwardV;
        partDiagnostics[e.part.id] = {
          partId: e.part.id,
          kind: "diode",
          status: forward ? "forward" : diff < -0.1 ? "reverse-blocked" : "idle",
          voltageDropV: forward ? e.forwardV : Math.abs(diff),
        };
      } else {
        partDiagnostics[e.part.id] = { partId: e.part.id, kind: "diode", status: "idle" };
      }
    } else if (e.kind === "capacitor") {
      const vDiff = simActive && va !== undefined && vb !== undefined ? Math.abs(va - vb) : 0;
      partDiagnostics[e.part.id] = {
        partId: e.part.id,
        kind: "capacitor",
        status: simActive && vDiff > 0.05 ? "charged" : "idle",
        voltageDropV: vDiff,
      };
    }
  }

  // 8. Summarize electrical state of every breadboard strip/rail group for live UI feedback.
  const breadboardGroupStates = new Map<string, BreadboardGroupState>();
  const allGroups = [
    "bb.rail:top+", "bb.rail:top-", "bb.rail:bot+", "bb.rail:bot-",
    ...Array.from({ length: 30 }, (_, i) => `bb.top:${i + 1}`),
    ...Array.from({ length: 30 }, (_, i) => `bb.bot:${i + 1}`),
  ];
  for (const g of allGroups) {
    const root = uf.find(g);
    const pinsHere = netBoardPins.get(root);
    const voltage = netVoltages.get(root);
    let rail: BreadboardGroupState["rail"];
    if (pinsHere?.has("5V")) rail = "5V";
    else if (pinsHere?.has("3V3")) rail = "3V3";
    else if (pinsHere?.has("GND")) rail = "GND";
    else if (pinsHere && pinsHere.size > 0) rail = "signal";
    const active = Boolean(simActive && ((voltage !== undefined && voltage > 0.5) || rail === "5V" || rail === "3V3"));
    if (rail || voltage !== undefined) {
      breadboardGroupStates.set(g, { voltage, rail, active });
    }
  }

  const voltageAt = (endpoint: string): number | undefined => {
    if (isBoardPinEndpoint(endpoint)) {
      return pinVoltage(endpoint.slice(4) as BoardPin);
    }
    return netVoltages.get(uf.find(electricalNodeOf(endpoint)));
  };

  return {
    resolvedParts,
    unwiredParts,
    partPinBreadboardHoles,
    partPinResolvedBoard,
    partDiagnostics,
    breadboardGroupStates,
    netVoltages,
    shortCircuits,
    warnings,
    voltageAt,
  };
}
