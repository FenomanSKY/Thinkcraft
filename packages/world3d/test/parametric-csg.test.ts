// [Diubah oleh Gemini - 2026-11-29] Uji Vitest headless untuk 14 bentuk parametrik, CSG manifold-3d (Solid-Hole & Union), bentuk teknik CSG, dan cache revisi
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHAPE_DIMENSIONS,
  ENGINEERING_SHAPE_KINDS,
  PARAMETRIC_SHAPE_KINDS,
  buildEngineeringShapeCsg,
  buildShapeWorldMesh,
  clearCsgCache,
  computeBounds,
  computeSignedVolume,
  createDefaultShapeObject,
  evaluateBooleanOperands,
  getCsgCacheSize,
  initManifold,
} from "../src/index.js";

describe("Geometri parametrik (14 bentuk)", () => {
  it("menghasilkan jumlah segitiga > 0, volume positif, dan bbox sesuai dimensi mm", () => {
    for (const kind of PARAMETRIC_SHAPE_KINDS) {
      const dims = DEFAULT_SHAPE_DIMENSIONS[kind];
      const pos: [number, number, number] = [12, -8, 5];
      const obj = createDefaultShapeObject(kind, {
        dimensions: dims,
        transform: { position: pos, rotationDeg: [0, 0, 0] },
        segments: 24,
        text: "RAKIT",
      });

      const mesh = buildShapeWorldMesh(obj);
      const triCount = mesh.indices.length / 3;
      expect(triCount, `segitiga ${kind}`).toBeGreaterThan(0);

      const vol = computeSignedVolume(mesh.positions, mesh.indices);
      expect(vol, `volume positif ${kind}`).toBeGreaterThan(0);

      const bounds = computeBounds(mesh.positions);
      expect(bounds.size[0], `L ${kind}`).toBeCloseTo(dims[0], 1);
      expect(bounds.size[1], `W ${kind}`).toBeCloseTo(dims[1], 1);
      expect(bounds.size[2], `H ${kind}`).toBeCloseTo(dims[2], 1);

      // Pusat alas harus berada tepat di transform.position
      expect(bounds.center[0], `centerX ${kind}`).toBeCloseTo(pos[0], 1);
      expect(bounds.center[1], `centerY ${kind}`).toBeCloseTo(pos[1], 1);
      expect(bounds.min[2], `minZ ${kind}`).toBeCloseTo(pos[2], 1);
    }
  });
});

describe("CSG manifold-3d (Solid/Hole & Bentuk Teknik)", () => {
  it("mengurangi kotak 20 mm dengan silinder lubang sehingga volume berkurang sesuai rumus analitik", async () => {
    await initManifold();
    clearCsgCache();

    const box = createDefaultShapeObject("box", {
      id: "solid_box",
      dimensions: [20, 20, 20],
      transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] },
      role: "solid",
    });

    const holeCylinder = createDefaultShapeObject("cylinder", {
      id: "hole_cyl",
      dimensions: [10, 10, 26], // diameter 10 mm -> jari-jari 5 mm, menembus seluruh tinggi 20 mm
      segments: 32,
      transform: { position: [0, 0, -3], rotationDeg: [0, 0, 0] },
      role: "hole",
    });

    const res = await evaluateBooleanOperands([box, holeCylinder], "test:box20-cyl10");
    const boxVol = 20 * 20 * 20; // 8000 mm^3
    const expectedHoleVol = Math.PI * 5 * 5 * 20; // ~1570.796 mm^3
    const expectedRemaining = boxVol - expectedHoleVol; // ~6429.204 mm^3

    expect(res.triangleCount).toBeGreaterThan(20);
    expect(res.volumeMm3).toBeLessThan(boxVol);
    // Toleransi 1.5% karena poligonisasi silinder 32 segmen
    expect(Math.abs(res.volumeMm3 - expectedRemaining) / expectedRemaining).toBeLessThan(0.015);
    expect(res.bounds.size[0]).toBeCloseTo(20, 2);
    expect(res.bounds.size[1]).toBeCloseTo(20, 2);
    expect(res.bounds.size[2]).toBeCloseTo(20, 2);

    // Pastikan cache berfungsi
    expect(getCsgCacheSize()).toBeGreaterThanOrEqual(1);
    const cached = await evaluateBooleanOperands([box, holeCylinder], "test:box20-cyl10");
    expect(cached.volumeMm3).toBe(res.volumeMm3);
  });

  it("menggabungkan dua kotak Solid bertumpuk (union) dengan volume tepat", async () => {
    const a = createDefaultShapeObject("box", {
      id: "u1",
      dimensions: [20, 20, 20],
      transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] },
    });
    const b = createDefaultShapeObject("box", {
      id: "u2",
      dimensions: [20, 20, 20],
      transform: { position: [10, 0, 0], rotationDeg: [0, 0, 0] },
    });

    const res = await evaluateBooleanOperands([a, b]);
    // 20x20x20 + 20x20x20 - tumpang tindih 10x20x20 = 12000 mm^3
    expect(res.volumeMm3).toBeCloseTo(12000, 1);
    expect(res.bounds.size[0]).toBeCloseTo(30, 2);
  });

  it("menolak bila Hole menghapus seluruh volume Solid", async () => {
    const solid = createDefaultShapeObject("box", {
      id: "s1",
      dimensions: [10, 10, 10],
      transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] },
      role: "solid",
    });
    const hugeHole = createDefaultShapeObject("box", {
      id: "h1",
      dimensions: [30, 30, 30],
      transform: { position: [0, 0, -5], rotationDeg: [0, 0, 0] },
      role: "hole",
    });
    await expect(evaluateBooleanOperands([solid, hugeHole])).rejects.toThrow(/seluruh volume/i);
  });

  it("membangun semua bentuk teknik (roller, perforated-plate, l-bracket, gear) via primitif + CSG manifold-3d", async () => {
    for (const kind of ENGINEERING_SHAPE_KINDS) {
      const norm = await buildEngineeringShapeCsg(kind as "roller" | "perforated-plate" | "l-bracket" | "gear", 24);
      expect(norm.indices.length / 3, `segitiga CSG ${kind}`).toBeGreaterThan(10);
      const vol = computeSignedVolume(norm.positions, norm.indices);
      expect(vol, `volume CSG ${kind}`).toBeGreaterThan(0.05);
      expect(vol, `volume CSG ${kind} < 1`).toBeLessThan(1.0);
      const b = computeBounds(norm.positions);
      expect(b.size[0]).toBeCloseTo(1, 2);
      expect(b.size[1]).toBeCloseTo(1, 2);
      expect(b.size[2]).toBeCloseTo(1, 2);
    }
  });
});
