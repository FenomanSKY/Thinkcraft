// [Diubah oleh Gemini - 2026-12-07] Unit test solver netlist, breadboard, resistor 4-gelang, arus LED, over-current warning, dioda terbalik, dan pembagi tegangan.
import { describe, expect, it } from "vitest";
import type { PartInstance, WireSpec } from "@rakit/shared";
import { BREADBOARD_DEFAULT, breadboardHolePos } from "./breadboard";
import { formatResistance, resistorColorBands, solveCircuitNetlist } from "./netlist";

describe("resistor color code & formatting", () => {
  it("computes IEC 60062 4-band color codes accurately", () => {
    // 220 Ω = red, red, brown, gold
    expect(resistorColorBands(220)).toEqual(["#cf3a32", "#cf3a32", "#7b4628", "#d4af37"]);
    // 1 kΩ = brown, black, red, gold
    expect(resistorColorBands(1000)).toEqual(["#7b4628", "#1b1d1c", "#cf3a32", "#d4af37"]);
    // 10 kΩ = brown, black, orange, gold
    expect(resistorColorBands(10_000)).toEqual(["#7b4628", "#1b1d1c", "#e87d24", "#d4af37"]);
    expect(formatResistance(220)).toBe("220 Ω");
    expect(formatResistance(4700)).toBe("4.7 kΩ");
    expect(formatResistance(1_000_000)).toBe("1 MΩ");
  });
});

describe("circuit netlist & DC electrical solver", () => {
  it("resolves LED wired via breadboard strips + 220Ω resistor and computes safe current", () => {
    const parts: PartInstance[] = [
      { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
      { id: "r1", kind: "resistor", pins: {}, props: { resistanceOhms: 220 } },
      { id: "led1", kind: "led", pins: {}, props: { color: "red" } },
    ];
    // UNO D13 -> bb.e10 (strip top:10) <- r1.t1 plugged into a10, r1.t2 plugged into a14
    // led1.anode plugged into e14 (strip top:14), led1.cathode plugged into e16 (strip top:16)
    // bb.a16 -> bb.tn_16 (top- rail) -> UNO GND via bb.tn_2
    const wires: WireSpec[] = [
      { id: "w1", from: "uno.D13", to: "bb.e10" },
      { id: "w2", from: "bb.a16", to: "bb.tn_16" },
      { id: "w3", from: "bb.tn_2", to: "uno.GND" },
    ];
    const pinWorldPositions = new Map([
      ["r1.t1", breadboardHolePos("bb.a10", BREADBOARD_DEFAULT)!],
      ["r1.t2", breadboardHolePos("bb.a14", BREADBOARD_DEFAULT)!],
      ["led1.anode", breadboardHolePos("bb.e14", BREADBOARD_DEFAULT)!],
      ["led1.cathode", breadboardHolePos("bb.e16", BREADBOARD_DEFAULT)!],
    ]);

    const res = solveCircuitNetlist({
      parts,
      wires,
      pinWorldPositions,
      simPins: { D13: 1 },
      simActive: true,
    });

    // Passive r1 is not sent to sim-core, and led1 resolves cleanly to D13 & GND!
    const simLed = res.resolvedParts.find((p) => p.id === "led1");
    expect(simLed?.pins).toEqual({ anode: "D13", cathode: "GND" });
    expect(res.resolvedParts.some((p) => p.id === "r1")).toBe(false);
    expect(res.unwiredParts).toHaveLength(0);

    // Current = (5.0 - 2.0) / (220 + 25) * 1000 ≈ 12.24 mA -> safe OK!
    const ledDiag = res.partDiagnostics.led1!;
    expect(ledDiag.status).toBe("ok");
    expect(ledDiag.seriesOhms).toBe(220);
    expect(ledDiag.currentMa!).toBeGreaterThan(11);
    expect(ledDiag.currentMa!).toBeLessThan(14);
    expect(ledDiag.warning).toBeUndefined();

    // Resistor sees the live LED branch current and power dissipation!
    const rDiag = res.partDiagnostics.r1!;
    expect(rDiag.status).toBe("ok");
    expect(rDiag.currentMa!).toBeGreaterThan(11);
    expect(rDiag.powerMw!).toBeGreaterThan(25);
  });

  it("warns with Tinkercad-style overcurrent when LED is wired directly to D13 + GND without resistor", () => {
    const parts: PartInstance[] = [
      { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
      { id: "led1", kind: "led", pins: { anode: "D13", cathode: "GND" }, props: { color: "red" } },
    ];
    const res = solveCircuitNetlist({
      parts,
      wires: [
        { from: "led1.anode", to: "uno.D13" },
        { from: "led1.cathode", to: "uno.GND" },
      ],
      simPins: { D13: 1 },
      simActive: true,
    });

    expect(res.partDiagnostics.led1?.status).toBe("overcurrent");
    expect(res.partDiagnostics.led1?.currentMa).toBeGreaterThan(80);
    expect(res.partDiagnostics.led1?.warning).toMatch(/220 Ω/);
    expect(res.warnings.some((w) => w.partId === "led1")).toBe(true);
  });

  it("dims LED realistically when series resistance is very large (10 kΩ)", () => {
    const parts: PartInstance[] = [
      { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
      { id: "r1", kind: "resistor", pins: {}, props: { resistanceOhms: 10_000 } },
      { id: "led1", kind: "led", pins: {}, props: { color: "red" } },
    ];
    const res = solveCircuitNetlist({
      parts,
      wires: [
        { from: "uno.D13", to: "r1.t1" },
        { from: "r1.t2", to: "led1.anode" },
        { from: "led1.cathode", to: "uno.GND" },
      ],
      simPins: { D13: 1 },
      simActive: true,
    });

    expect(res.partDiagnostics.led1?.status).toBe("dim");
    expect(res.partDiagnostics.led1?.currentMa).toBeLessThan(0.5);
    expect(res.partDiagnostics.led1?.brightnessScale).toBeLessThan(0.3);
  });

  it("blocks LED current when a series diode is reverse-biased", () => {
    const parts: PartInstance[] = [
      { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
      { id: "d1", kind: "diode", pins: {}, props: { forwardV: 0.7 } },
      { id: "led1", kind: "led", pins: {}, props: { color: "red" } },
    ];
    // Reversed: D13 -> diode.cathode, diode.anode -> led1.anode
    const res = solveCircuitNetlist({
      parts,
      wires: [
        { from: "uno.D13", to: "d1.cathode" },
        { from: "d1.anode", to: "led1.anode" },
        { from: "led1.cathode", to: "uno.GND" },
      ],
      simPins: { D13: 1 },
      simActive: true,
    });

    expect(res.partDiagnostics.led1?.status).toBe("reverse-blocked");
    expect(res.partDiagnostics.led1?.brightnessScale).toBe(0);
    expect(res.unwiredParts.some((u) => u.part.id === "led1")).toBe(true);
  });

  it("solves a 5V resistive voltage divider accurately and detects 5V-GND shorts", () => {
    const parts: PartInstance[] = [
      { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
      { id: "r1", kind: "resistor", pins: {}, props: { resistanceOhms: 10_000 } },
      { id: "r2", kind: "resistor", pins: {}, props: { resistanceOhms: 10_000 } },
    ];
    const res = solveCircuitNetlist({
      parts,
      wires: [
        { from: "uno.5V", to: "r1.t1" },
        { from: "r1.t2", to: "bb.e5" },
        { from: "r2.t1", to: "bb.a5" },
        { from: "r2.t2", to: "uno.GND" },
      ],
      simActive: true,
    });

    expect(res.voltageAt("bb.c5")).toBeCloseTo(2.5, 2);
    expect(res.shortCircuits).toHaveLength(0);

    const shortRes = solveCircuitNetlist({
      parts: [{ id: "uno", kind: "arduino-uno", pins: {}, props: {} }],
      wires: [
        { from: "uno.5V", to: "bb.tp_1" },
        { from: "bb.tp_20", to: "uno.GND" },
      ],
      simActive: true,
    });
    expect(shortRes.shortCircuits.length).toBeGreaterThan(0);
  });
});
