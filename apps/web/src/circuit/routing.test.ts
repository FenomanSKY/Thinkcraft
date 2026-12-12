// [Diubah oleh Gemini - 2026-12-07] Unit test router kabel v2 (anti-tumpuk lane paralel, custom waypoints Bebas Kabel, lengkung jumper breadboard).
import { describe, expect, it } from "vitest";
import type { PartInstance, WireSpec } from "@rakit/shared";
import { routeAllWires } from "./routing";

describe("circuit wire router v2", () => {
  it("assigns distinct non-stacking parallel horizontal lanes for multiple Uno top-header wires", () => {
    const parts: PartInstance[] = [
      { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
      { id: "s1", kind: "servo", pins: { signal: "D9" }, props: {} },
      { id: "s2", kind: "servo", pins: { signal: "D10" }, props: {} },
      { id: "s3", kind: "servo", pins: { signal: "D11" }, props: {} },
    ];
    const wires: (WireSpec & { id: string })[] = [
      { id: "w1", from: "s1.signal", to: "uno.D9" },
      { id: "w2", from: "s2.signal", to: "uno.D10" },
      { id: "w3", from: "s3.signal", to: "uno.D11" },
    ];
    const layout = {
      s1: { x: 420, y: 40 },
      s2: { x: 420, y: 150 },
      s3: { x: 420, y: 260 },
    };

    const routed = routeAllWires({ parts, wires, layout });
    expect(routed).toHaveLength(3);

    // Every wire's top horizontal highway Y must be distinct (spaced by >= 8 px, zero stacking).
    const topYs = routed.map((w) => Math.min(...w.points.map((p) => p.y)));
    const sorted = [...topYs].sort((a, b) => a - b);
    expect(sorted[1]! - sorted[0]!).toBeGreaterThanOrEqual(8);
    expect(sorted[2]! - sorted[1]!).toBeGreaterThanOrEqual(8);
  });

  it("fans multiple GND wires onto distinct breadboard rail taps without stacking", () => {
    const parts: PartInstance[] = [
      { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
      { id: "led1", kind: "led", pins: { cathode: "GND" }, props: {} },
      { id: "led2", kind: "led", pins: { cathode: "GND" }, props: {} },
    ];
    const wires: (WireSpec & { id: string })[] = [
      { id: "g1", from: "led1.cathode", to: "uno.GND" },
      { id: "g2", from: "led2.cathode", to: "uno.GND" },
    ];
    const layout = {
      led1: { x: 420, y: 80 },
      led2: { x: 560, y: 80 },
    };
    const routed = routeAllWires({ parts, wires, layout });
    expect(routed).toHaveLength(2);
    expect(routed[0]!.railTap).toBeDefined();
    expect(routed[1]!.railTap).toBeDefined();
    expect(routed[0]!.railTap!.x).not.toBe(routed[1]!.railTap!.x);
  });

  it("preserves exact user waypoints in Bebas Kabel mode and supports smooth organic curves", () => {
    const parts: PartInstance[] = [
      { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
      { id: "led1", kind: "led", pins: { anode: "D13" }, props: {} },
    ];
    const customWaypoints = [{ x: 260, y: 20 }, { x: 350, y: 120 }];
    const routed = routeAllWires({
      parts,
      wires: [{ id: "free1", from: "led1.anode", to: "uno.D13", waypoints: customWaypoints, curved: true }],
      layout: { led1: { x: 440, y: 100 } },
    });
    expect(routed).toHaveLength(1);
    expect(routed[0]!.isCustom).toBe(true);
    expect(routed[0]!.waypoints).toEqual(customWaypoints);
    expect(routed[0]!.d).toContain(" C "); // smooth cubic bezier curve
  });

  it("draws an organic curved arc for breadboard-to-breadboard jumper wires", () => {
    const routed = routeAllWires({
      parts: [{ id: "uno", kind: "arduino-uno", pins: {}, props: {} }],
      wires: [{ id: "bb1", from: "bb.e10", to: "bb.e15", color: "#4caf6a" }],
    });
    expect(routed).toHaveLength(1);
    expect(routed[0]!.curved).toBe(true);
    expect(routed[0]!.d).toContain(" C ");
  });
});
