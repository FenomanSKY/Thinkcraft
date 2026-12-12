// [Diubah oleh Gemini - 2026-12-07] Unit test model breadboard half-size 30-kolom (strip a-e / f-j, rel daya, snap pin).
import { describe, expect, it } from "vitest";
import {
  BB_COL_PITCH,
  BREADBOARD_DEFAULT,
  BREADBOARD_HOLES,
  breadboardConnectedHoles,
  breadboardHoleById,
  breadboardHolePos,
  isBreadboardEndpoint,
  nearestBreadboardHole,
  snapPartPinsToBreadboard,
} from "./breadboard";

describe("breadboard model", () => {
  it("contains 400 standard half-size tie-points (30x10 strips + 4x25 rails)", () => {
    expect(BREADBOARD_HOLES).toHaveLength(400);
    expect(isBreadboardEndpoint("bb.a1")).toBe(true);
    expect(isBreadboardEndpoint("bb.j30")).toBe(true);
    expect(isBreadboardEndpoint("bb.tp_1")).toBe(true);
    expect(isBreadboardEndpoint("bb.bn_25")).toBe(true);
    expect(isBreadboardEndpoint("uno.D13")).toBe(false);
  });

  it("connects a-e vertically per column and isolates f-j across the DIP trench", () => {
    const topCol10 = breadboardConnectedHoles("bb.a10").map((h) => h.id);
    expect(topCol10).toEqual(["bb.a10", "bb.b10", "bb.c10", "bb.d10", "bb.e10"]);

    const botCol10 = breadboardConnectedHoles("bb.f10").map((h) => h.id);
    expect(botCol10).toEqual(["bb.f10", "bb.g10", "bb.h10", "bb.i10", "bb.j10"]);

    // Top and bottom halves must be electrically isolated across the center trough.
    expect(breadboardHoleById("bb.e10")?.group).not.toBe(breadboardHoleById("bb.f10")?.group);
    expect(breadboardHoleById("bb.e10")?.group).not.toBe(breadboardHoleById("bb.e11")?.group);
  });

  it("connects all 25 holes along each power rail horizontally", () => {
    const topPlus = breadboardConnectedHoles("bb.tp_1");
    expect(topPlus).toHaveLength(25);
    expect(topPlus.every((h) => h.group === "bb.rail:top+")).toBe(true);
    expect(breadboardHoleById("bb.tp_1")?.group).not.toBe(breadboardHoleById("bb.tn_1")?.group);
    expect(breadboardHoleById("bb.tp_1")?.group).not.toBe(breadboardHoleById("bb.bp_1")?.group);
  });

  it("snaps a 4-column axial component cleanly onto two breadboard holes simultaneously", () => {
    const h10 = breadboardHolePos("bb.e10", BREADBOARD_DEFAULT)!;
    const h14 = breadboardHolePos("bb.e14", BREADBOARD_DEFAULT)!;
    expect(Math.abs(h14.x - h10.x - 4 * BB_COL_PITCH)).toBeLessThan(0.2);

    // Offset slightly (+3, -2) from e10 and e14
    const snap = snapPartPinsToBreadboard(
      [
        { x: h10.x + 3, y: h10.y - 2 },
        { x: h14.x + 3, y: h14.y - 2 },
      ],
      BREADBOARD_DEFAULT,
    );
    expect(snap).not.toBeNull();
    expect(snap!.snappedHoleIds).toEqual(["bb.e10", "bb.e14"]);
    expect(Math.abs(snap!.dx + 3)).toBeLessThan(0.2);
    expect(Math.abs(snap!.dy - 2)).toBeLessThan(0.2);

    // Far away point does not snap
    expect(nearestBreadboardHole({ x: 600, y: 100 }, BREADBOARD_DEFAULT)).toBeNull();
  });
});
