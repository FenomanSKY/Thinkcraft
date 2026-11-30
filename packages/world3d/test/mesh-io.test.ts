// [Diubah oleh Gemini - 2026-11-29] Uji Vitest headless untuk parser STL (ASCII+biner), OBJ, 3MF (store+deflate), konversi satuan, batas aman, dan ekspor
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_TRIANGLES,
  buildBoxRaw,
  computeBounds,
  exportMeshToObj,
  exportMeshToStlAscii,
  exportMeshToStlBinary,
  importModelToMeshObject,
  parse3mf,
  parseObj,
  parseStl,
  transformNormalizedMesh,
} from "../src/index.js";

const FIXTURES_DIR = resolve(__dirname, "fixtures");

function loadFixture(name: string): Uint8Array {
  const buf = readFileSync(resolve(FIXTURES_DIR, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe("Parser STL, OBJ, dan 3MF (fixture disk)", () => {
  it("mem-parse STL ASCII dan menghasilkan bbox 10×20×30 mm", () => {
    const parsed = parseStl(loadFixture("box-ascii.stl"), "box-ascii.stl");
    expect(parsed.format).toBe("stl");
    expect(parsed.triangleCount).toBe(12);
    expect(parsed.bounds.size[0]).toBeCloseTo(10, 3);
    expect(parsed.bounds.size[1]).toBeCloseTo(20, 3);
    expect(parsed.bounds.size[2]).toBeCloseTo(30, 3);
  });

  it("mem-parse STL biner dan menghasilkan bbox 20×20×20 mm", () => {
    const parsed = parseStl(loadFixture("box-binary.stl"), "box-binary.stl");
    expect(parsed.format).toBe("stl");
    expect(parsed.triangleCount).toBe(12);
    expect(parsed.bounds.size[0]).toBeCloseTo(20, 3);
    expect(parsed.bounds.size[1]).toBeCloseTo(20, 3);
    expect(parsed.bounds.size[2]).toBeCloseTo(20, 3);
  });

  it("mem-parse OBJ quad + indeks negatif menjadi 12 segitiga", () => {
    const parsed = parseObj(loadFixture("quad-box.obj"), "quad-box.obj");
    expect(parsed.format).toBe("obj");
    expect(parsed.triangleCount).toBe(12);
    expect(parsed.bounds.size[0]).toBeCloseTo(2, 3);
    expect(parsed.bounds.size[1]).toBeCloseTo(2, 3);
    expect(parsed.bounds.size[2]).toBeCloseTo(2, 3);
  });

  it("mem-parse 3MF store dan deflate dengan unit centimeter & transform build tepat satu kali", async () => {
    for (const file of ["box-store.3mf", "box-deflate.3mf"]) {
      const parsed = await parse3mf(loadFixture(file), file);
      expect(parsed.format).toBe("3mf");
      expect(parsed.detectedUnit).toBe("cm");
      expect(parsed.unitAlreadyApplied).toBe(true);
      expect(parsed.triangleCount).toBe(12);
      // Fixture 3MF: kotak 1×1×1 cm dengan transform skala 2× pada X -> 20×10×10 mm
      expect(parsed.bounds.size[0], `${file} X`).toBeCloseTo(20, 2);
      expect(parsed.bounds.size[1], `${file} Y`).toBeCloseTo(10, 2);
      expect(parsed.bounds.size[2], `${file} Z`).toBeCloseTo(10, 2);

      // Pastikan importModelToMeshObject TIDAK menerapkan konversi cm dua kali!
      const obj = await importModelToMeshObject({
        fileName: file,
        data: loadFixture(file),
        unit: "cm",
        scale: 1,
        position: [15, -10, 5],
      });
      expect(obj.dimensions[0]).toBeCloseTo(20, 2);
      expect(obj.dimensions[1]).toBeCloseTo(10, 2);
      expect(obj.dimensions[2]).toBeCloseTo(10, 2);
      expect(obj.transform.position).toEqual([15, -10, 5]);
    }
  });
});

describe("Konversi satuan, posisi alas, batas aman, dan round-trip ekspor", () => {
  it("mengonversi satuan mm / cm / inch, skala, dan meletakkan pusat alas di XYZ tujuan", async () => {
    const objRaw = loadFixture("quad-box.obj"); // 2 × 2 × 2 dalam satuan sumber

    const asMm = await importModelToMeshObject({
      fileName: "quad-box.obj",
      data: objRaw,
      unit: "mm",
      scale: 2,
      position: [10, 20, 3],
    });
    expect(asMm.dimensions).toEqual([4, 4, 4]);

    const asCm = await importModelToMeshObject({
      fileName: "quad-box.obj",
      data: objRaw,
      unit: "cm",
      scale: 1,
      position: [0, 0, 0],
    });
    expect(asCm.dimensions).toEqual([20, 20, 20]);

    const asInch = await importModelToMeshObject({
      fileName: "quad-box.obj",
      data: objRaw,
      unit: "inch",
      scale: 0.5,
      position: [-5, 8, 12],
    });
    expect(asInch.dimensions[0]).toBeCloseTo(25.4, 3);
    expect(asInch.dimensions[1]).toBeCloseTo(25.4, 3);
    expect(asInch.dimensions[2]).toBeCloseTo(25.4, 3);

    // Verifikasi posisi alas mesh hasil transformasi tepat di [-5, 8, 12]
    const worldMesh = transformNormalizedMesh(
      {
        positions: new Float32Array(asInch.mesh!.positions),
        indices: new Uint32Array(asInch.mesh!.indices!),
      },
      asInch.dimensions,
      asInch.transform
    );
    const b = computeBounds(worldMesh.positions);
    expect(b.center[0]).toBeCloseTo(-5, 2);
    expect(b.center[1]).toBeCloseTo(8, 2);
    expect(b.min[2]).toBeCloseTo(12, 2);
  });

  it("menolak berkas melebihi 8 MB atau melebihi 200.000 segitiga dengan pesan jelas", () => {
    const oversized = new Uint8Array(MAX_IMPORT_BYTES + 16);
    expect(() => parseStl(oversized, "huge.stl")).toThrow(/8 MB/i);

    // Buat header STL biner sintetis yang mengklaim 200.001 segitiga (uji batas cepat via OBJ/STL)
    // Untuk binary STL, panjang byte harus 84 + tri*50 (~10MB > 8MB), jadi uji batas segitiga juga lewat OBJ
    const objLines = ["v 0 0 0", "v 1 0 0", "v 0 1 0"];
    for (let i = 0; i < MAX_IMPORT_TRIANGLES + 1; i++) {
      objLines.push("f 1 2 3");
    }
    const hugeTriObj = new TextEncoder().encode(objLines.join("\n"));
    expect(hugeTriObj.byteLength).toBeLessThan(MAX_IMPORT_BYTES);
    expect(() => parseObj(hugeTriObj, "too-many.obj")).toThrow(/200,000/);
  });

  it("melakukan round-trip ekspor STL (ASCII + biner) dan OBJ dari mesh hasil transformasi", () => {
    const boxNorm = buildBoxRaw();
    const transformed = transformNormalizedMesh(boxNorm, [30, 15, 12], {
      position: [5, -10, 4],
      rotationDeg: [0, 0, 90],
    });

    const stlAscii = exportMeshToStlAscii(transformed, "part");
    const reparsedAscii = parseStl(new TextEncoder().encode(stlAscii), "part.stl");
    expect(reparsedAscii.triangleCount).toBe(12);
    // Setelah rotasi Z 90°, panjang 30 (X) dan lebar 15 (Y) bertukar
    expect(reparsedAscii.bounds.size[0]).toBeCloseTo(15, 2);
    expect(reparsedAscii.bounds.size[1]).toBeCloseTo(30, 2);
    expect(reparsedAscii.bounds.size[2]).toBeCloseTo(12, 2);
    expect(reparsedAscii.bounds.min[2]).toBeCloseTo(4, 2);

    const stlBin = exportMeshToStlBinary(transformed, "part_bin");
    const reparsedBin = parseStl(stlBin, "part_bin.stl");
    expect(reparsedBin.triangleCount).toBe(12);
    expect(reparsedBin.bounds.size[0]).toBeCloseTo(15, 2);

    const objStr = exportMeshToObj(transformed, "part_obj");
    const reparsedObj = parseObj(new TextEncoder().encode(objStr), "part_obj.obj");
    expect(reparsedObj.triangleCount).toBe(12);
    expect(reparsedObj.bounds.size[1]).toBeCloseTo(30, 2);
  });
});
