// [Diubah oleh Gemini - 2026-11-29] Parser impor STL (ASCII+biner), OBJ, 3MF (store/deflate) dan eksporter STL/OBJ
import {
  DEFAULT_SHAPE_COLORS,
  generateObjectId,
  type ImportFormat,
  type ImportUnit,
  type MeshObject,
  type Vec3,
} from "../scene-types.js";
import {
  computeBounds,
  normalizeWorldMesh,
  weldVertices,
  type BoundingBox3,
  type RawTriangleMesh,
} from "../geometry/mesh-math.js";

/** Batas aman impor sesuai spesifikasi: 8 MB dan 200.000 segitiga. */
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
export const MAX_IMPORT_TRIANGLES = 200_000;

export const UNIT_TO_MM: Record<ImportUnit, number> = {
  mm: 1,
  cm: 10,
  inch: 25.4,
};

const THREEMF_UNIT_TO_MM: Record<string, number> = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
};

export interface ParsedModel {
  name: string;
  format: ImportFormat;
  /** Satuan sumber yang terdeteksi dari file (3MF membawa atribut unit; STL/OBJ bawaan "mm"). */
  detectedUnit: ImportUnit;
  /** True jika satuan internal 3MF sudah diterapkan ke koordinat posisi (sehingga tidak diterapkan dua kali). */
  unitAlreadyApplied: boolean;
  /** Array posisi segitiga datar [x0,y0,z0, x1,y1,z1, x2,y2,z2, ...] */
  trianglePositions: Float32Array;
  triangleCount: number;
  bounds: BoundingBox3;
}

export interface ImportMeshOptions {
  /** Nama berkas (mis. "guide-roller.stl") untuk menentukan format & nama objek. */
  fileName: string;
  /** Isi berkas biner/teks. */
  data: ArrayBuffer | Uint8Array;
  /** Satuan sumber berkas (diterapkan untuk STL/OBJ, atau override untuk 3MF bila berbeda dari "mm"). */
  unit?: ImportUnit;
  /** Faktor skala tambahan (harus > 0, bawaan 1). */
  scale?: number;
  /** Posisi pusat alas objek hasil impor dalam mm (Z-up, bawaan [0, 0, 0]). */
  position?: Vec3;
  /** Jalur aset relatif opsional untuk disimpan di MeshObject.asset. */
  assetPath?: string;
  /** Warna objek bawaan. */
  color?: string;
}

function toUint8Array(data: ArrayBuffer | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function assertByteLimit(bytes: Uint8Array, label = "berkas"): void {
  if (bytes.byteLength > MAX_IMPORT_BYTES) {
    const mb = (bytes.byteLength / (1024 * 1024)).toFixed(2);
    throw new Error(
      `Ukuran ${label} (${mb} MB) melebihi batas aman 8 MB (${MAX_IMPORT_BYTES} byte).`
    );
  }
}

function assertTriangleLimit(count: number): void {
  if (count > MAX_IMPORT_TRIANGLES) {
    throw new Error(
      `Jumlah segitiga (${count.toLocaleString("en-US")}) melebihi batas aman ${MAX_IMPORT_TRIANGLES.toLocaleString("en-US")} segitiga.`
    );
  }
}

// ---------- STL (Binary & ASCII) ----------

export function parseStl(data: ArrayBuffer | Uint8Array, fileName = "model.stl"): ParsedModel {
  const bytes = toUint8Array(data);
  assertByteLimit(bytes, "STL");
  if (bytes.byteLength < 15) {
    throw new Error("Berkas STL kosong atau terlalu pendek.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerTriCount = bytes.byteLength >= 84 ? view.getUint32(80, true) : 0;
  const isBinary = headerTriCount > 0 && 84 + headerTriCount * 50 === bytes.byteLength;

  if (isBinary) {
    assertTriangleLimit(headerTriCount);
    const out = new Float32Array(headerTriCount * 9);
    let write = 0;
    for (let i = 0; i < headerTriCount; i++) {
      const base = 84 + i * 50 + 12; // lewati normal 12 byte
      for (let v = 0; v < 9; v++) {
        const val = view.getFloat32(base + v * 4, true);
        if (!Number.isFinite(val)) {
          throw new Error(`STL biner memuat angka tidak valid pada segitiga #${i + 1}.`);
        }
        out[write++] = val;
      }
    }
    return {
      name: fileName,
      format: "stl",
      detectedUnit: "mm",
      unitAlreadyApplied: false,
      trianglePositions: out,
      triangleCount: headerTriCount,
      bounds: computeBounds(out),
    };
  }

  // STL ASCII
  const text = new TextDecoder("utf-8").decode(bytes);
  const coords: number[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) continue;
    if (/^vertex\s+/i.test(trimmed)) {
      const parts = trimmed.split(/\s+/);
      if (parts.length < 4) {
        throw new Error(`Baris vertex STL ASCII tidak lengkap di baris ${i + 1}.`);
      }
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const z = Number(parts[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new Error(`Koordinat vertex STL ASCII tidak valid di baris ${i + 1}.`);
      }
      coords.push(x, y, z);
      if (coords.length % 9 === 0) {
        assertTriangleLimit(coords.length / 9);
      }
    }
  }

  const triCount = Math.floor(coords.length / 9);
  if (triCount === 0) {
    throw new Error("Berkas STL tidak memuat segitiga yang valid.");
  }
  const out = new Float32Array(coords.slice(0, triCount * 9));
  return {
    name: fileName,
    format: "stl",
    detectedUnit: "mm",
    unitAlreadyApplied: false,
    trianglePositions: out,
    triangleCount: triCount,
    bounds: computeBounds(out),
  };
}

// ---------- Wavefront OBJ ----------

export function parseObj(data: ArrayBuffer | Uint8Array, fileName = "model.obj"): ParsedModel {
  const bytes = toUint8Array(data);
  assertByteLimit(bytes, "OBJ");
  const text = new TextDecoder("utf-8").decode(bytes);
  const verts: Vec3[] = [];
  const coords: number[] = [];
  let triCount = 0;

  const lines = text.split(/\r?\n/);
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const raw = lines[lineIdx]!;
    const hashIdx = raw.indexOf("#");
    const cleaned = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw).trim();
    if (!cleaned) continue;
    const parts = cleaned.split(/\s+/);
    const key = parts[0];
    if (key === "v") {
      if (parts.length < 4) {
        throw new Error(`Vertex OBJ tidak lengkap di baris ${lineIdx + 1}.`);
      }
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const z = Number(parts[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new Error(`Vertex OBJ memuat nilai non-numerik di baris ${lineIdx + 1}.`);
      }
      verts.push([x, y, z]);
    } else if (key === "f") {
      const faceTokens = parts.slice(1);
      if (faceTokens.length < 3) continue;
      const faceVerts: Vec3[] = [];
      for (const tok of faceTokens) {
        const idxStr = tok.split("/")[0]!;
        const idxNum = Number.parseInt(idxStr, 10);
        if (!Number.isInteger(idxNum) || idxNum === 0) {
          throw new Error(`Indeks face OBJ tidak valid "${tok}" di baris ${lineIdx + 1}.`);
        }
        const resolved = idxNum < 0 ? verts.length + idxNum : idxNum - 1;
        const pt = verts[resolved];
        if (!pt) {
          throw new Error(`Indeks vertex OBJ ${idxNum} di luar jangkauan di baris ${lineIdx + 1}.`);
        }
        faceVerts.push(pt);
      }
      // Triangulasi kipas untuk poligon n-sisi
      const v0 = faceVerts[0]!;
      for (let k = 2; k < faceVerts.length; k++) {
        triCount += 1;
        assertTriangleLimit(triCount);
        const v1 = faceVerts[k - 1]!;
        const v2 = faceVerts[k]!;
        coords.push(v0[0], v0[1], v0[2], v1[0], v1[1], v1[2], v2[0], v2[1], v2[2]);
      }
    }
  }

  if (triCount === 0) {
    throw new Error("Berkas OBJ tidak memuat face segitiga yang valid.");
  }
  const out = new Float32Array(coords);
  return {
    name: fileName,
    format: "obj",
    detectedUnit: "mm",
    unitAlreadyApplied: false,
    trianglePositions: out,
    triangleCount: triCount,
    bounds: computeBounds(out),
  };
}

// ---------- 3MF (ZIP store / deflate-raw, single local model) ----------

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof globalThis.DecompressionStream === "function") {
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const stream = new Blob([copy])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  // Fallback untuk Node tanpa DecompressionStream global
  const zlib = await import("node:zlib");
  const inflated = zlib.inflateRawSync(compressed);
  return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
}

interface Parsed3mfObject {
  id: string;
  vertices: Vec3[];
  triangles: [number, number, number][];
  components: { objectId: string; transform: number[] | null }[];
}

function parseXmlAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrText)) !== null) {
    attrs[m[1]!] = m[2] ?? m[3] ?? "";
  }
  return attrs;
}

function parse3mfTransform(raw: string | undefined): number[] | null {
  if (!raw || !raw.trim()) return null;
  const nums = raw.trim().split(/\s+/).map(Number);
  if (nums.length !== 12 || nums.some((n) => !Number.isFinite(n))) {
    throw new Error(`Matriks transform 3MF tidak valid: "${raw}"`);
  }
  return nums;
}

function apply3mfMatrix(p: Vec3, m: number[] | null): Vec3 {
  if (!m) return p;
  return [
    p[0] * m[0]! + p[1] * m[3]! + p[2] * m[6]! + m[9]!,
    p[0] * m[1]! + p[1] * m[4]! + p[2] * m[7]! + m[10]!,
    p[0] * m[2]! + p[1] * m[5]! + p[2] * m[8]! + m[11]!,
  ];
}

function parse3mfModelXml(xmlText: string): {
  unitFactorMm: number;
  detectedUnit: ImportUnit;
  trianglePositions: Float32Array;
  triangleCount: number;
} {
  // Ekstrak unit dari tag <model ...>
  const modelTagMatch = /<(?:\w+:)?model\b([^>]*)>/i.exec(xmlText);
  if (!modelTagMatch) {
    throw new Error("XML 3MF tidak valid: elemen <model> tidak ditemukan.");
  }
  const modelAttrs = parseXmlAttributes(modelTagMatch[1] ?? "");
  const unitName = (modelAttrs.unit || "millimeter").toLowerCase();
  const unitFactorMm = THREEMF_UNIT_TO_MM[unitName] ?? 1;
  const detectedUnit: ImportUnit =
    unitName === "centimeter" ? "cm" : unitName === "inch" ? "inch" : "mm";

  // Parse setiap <object id="...">...</object>
  const objects = new Map<string, Parsed3mfObject>();
  const objectRe = /<(?:\w+:)?object\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?object>/gi;
  let objMatch: RegExpExecArray | null;
  while ((objMatch = objectRe.exec(xmlText)) !== null) {
    const attrs = parseXmlAttributes(objMatch[1] ?? "");
    const id = attrs.id;
    if (!id) continue;
    const body = objMatch[2] ?? "";

    const vertices: Vec3[] = [];
    const vertexRe = /<(?:\w+:)?vertex\b([^>]*)\/?>/gi;
    let vm: RegExpExecArray | null;
    while ((vm = vertexRe.exec(body)) !== null) {
      const va = parseXmlAttributes(vm[1] ?? "");
      const x = Number(va.x);
      const y = Number(va.y);
      const z = Number(va.z);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new Error(`Vertex 3MF pada objek #${id} memuat angka tidak valid.`);
      }
      vertices.push([x, y, z]);
    }

    const triangles: [number, number, number][] = [];
    const triRe = /<(?:\w+:)?triangle\b([^>]*)\/?>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = triRe.exec(body)) !== null) {
      const ta = parseXmlAttributes(tm[1] ?? "");
      const v1 = Number.parseInt(ta.v1 ?? "", 10);
      const v2 = Number.parseInt(ta.v2 ?? "", 10);
      const v3 = Number.parseInt(ta.v3 ?? "", 10);
      if (
        !Number.isInteger(v1) ||
        !Number.isInteger(v2) ||
        !Number.isInteger(v3) ||
        !vertices[v1] ||
        !vertices[v2] ||
        !vertices[v3]
      ) {
        throw new Error(`Indeks segitiga 3MF pada objek #${id} tidak valid.`);
      }
      triangles.push([v1, v2, v3]);
    }

    const components: { objectId: string; transform: number[] | null }[] = [];
    const compRe = /<(?:\w+:)?component\b([^>]*)\/?>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = compRe.exec(body)) !== null) {
      const ca = parseXmlAttributes(cm[1] ?? "");
      if (ca.objectid) {
        components.push({
          objectId: ca.objectid,
          transform: parse3mfTransform(ca.transform),
        });
      }
    }

    objects.set(id, { id, vertices, triangles, components });
  }

  // Parse <build><item objectid="..." transform="..."/></build>
  const buildMatch = /<(?:\w+:)?build\b[^>]*>([\s\S]*?)<\/(?:\w+:)?build>/i.exec(xmlText);
  const buildItems: { objectId: string; transform: number[] | null }[] = [];
  if (buildMatch) {
    const itemRe = /<(?:\w+:)?item\b([^>]*)\/?>/gi;
    let im: RegExpExecArray | null;
    while ((im = itemRe.exec(buildMatch[1] ?? "")) !== null) {
      const ia = parseXmlAttributes(im[1] ?? "");
      if (ia.objectid) {
        buildItems.push({
          objectId: ia.objectid,
          transform: parse3mfTransform(ia.transform),
        });
      }
    }
  }

  if (buildItems.length === 0) {
    throw new Error("Berkas 3MF tidak memiliki <item> pada bagian <build>.");
  }

  const outCoords: number[] = [];
  let triCount = 0;

  const collectObject = (
    objectId: string,
    parentTransforms: (number[] | null)[],
    stack: Set<string>
  ): void => {
    if (stack.has(objectId)) {
      throw new Error(`Referensi komponen 3MF melingkar pada objek #${objectId}.`);
    }
    const obj = objects.get(objectId);
    if (!obj) {
      throw new Error(`Objek 3MF #${objectId} tidak ditemukan di <resources>.`);
    }
    const nextStack = new Set(stack);
    nextStack.add(objectId);

    const applyChain = (pt: Vec3): Vec3 => {
      let cur = pt;
      for (let i = parentTransforms.length - 1; i >= 0; i--) {
        cur = apply3mfMatrix(cur, parentTransforms[i]!);
      }
      return [cur[0] * unitFactorMm, cur[1] * unitFactorMm, cur[2] * unitFactorMm];
    };

    for (const [i1, i2, i3] of obj.triangles) {
      triCount += 1;
      assertTriangleLimit(triCount);
      const a = applyChain(obj.vertices[i1]!);
      const b = applyChain(obj.vertices[i2]!);
      const c = applyChain(obj.vertices[i3]!);
      outCoords.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    }

    for (const comp of obj.components) {
      collectObject(comp.objectId, [...parentTransforms, comp.transform], nextStack);
    }
  };

  for (const item of buildItems) {
    collectObject(item.objectId, [item.transform], new Set());
  }

  if (triCount === 0) {
    throw new Error("Model 3MF tidak menghasilkan segitiga apa pun.");
  }

  return {
    unitFactorMm,
    detectedUnit,
    trianglePositions: new Float32Array(outCoords),
    triangleCount: triCount,
  };
}

export async function parse3mf(
  data: ArrayBuffer | Uint8Array,
  fileName = "model.3mf"
): Promise<ParsedModel> {
  const bytes = toUint8Array(data);
  assertByteLimit(bytes, "3MF");
  if (bytes.byteLength < 22) {
    throw new Error("Berkas 3MF bukan arsip ZIP yang valid.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.byteLength - 22;
  const minEocd = Math.max(0, bytes.byteLength - 65557);
  while (eocd >= minEocd && view.getUint32(eocd, true) !== 0x06054b50) {
    eocd -= 1;
  }
  if (eocd < minEocd || view.getUint32(eocd, true) !== 0x06054b50) {
    throw new Error("Paket 3MF rusak: End of Central Directory ZIP tidak ditemukan.");
  }

  const entryCount = view.getUint16(eocd + 10, true);
  let cdOffset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder("utf-8");

  interface ZipModelEntry {
    name: string;
    localHeaderOffset: number;
    method: number;
    compressedSize: number;
    uncompressedSize: number;
  }

  const modelEntries: ZipModelEntry[] = [];

  for (let i = 0; i < entryCount; i++) {
    if (cdOffset + 46 > bytes.byteLength || view.getUint32(cdOffset, true) !== 0x02014b50) {
      throw new Error("Paket 3MF rusak: Central Directory header tidak valid.");
    }
    const method = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const uncompressedSize = view.getUint32(cdOffset + 24, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);
    const entryName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));

    if (/^3d\/[^/]+\.model$/i.test(entryName)) {
      modelEntries.push({
        name: entryName,
        localHeaderOffset,
        method,
        compressedSize,
        uncompressedSize,
      });
    }
    cdOffset += 46 + nameLen + extraLen + commentLen;
  }

  if (modelEntries.length === 0) {
    throw new Error("Paket 3MF tidak memiliki berkas model lokal (3D/*.model).");
  }
  if (modelEntries.length > 1) {
    throw new Error("Hanya 3MF dengan satu berkas model lokal yang didukung.");
  }

  const chosen = modelEntries[0]!;
  if (chosen.uncompressedSize > MAX_IMPORT_BYTES) {
    throw new Error("Ukuran XML model 3MF terdekompresi melebihi batas aman 8 MB.");
  }

  if (
    chosen.localHeaderOffset + 30 > bytes.byteLength ||
    view.getUint32(chosen.localHeaderOffset, true) !== 0x04034b50
  ) {
    throw new Error("Paket 3MF rusak: local file header tidak valid.");
  }
  const localNameLen = view.getUint16(chosen.localHeaderOffset + 26, true);
  const localExtraLen = view.getUint16(chosen.localHeaderOffset + 28, true);
  const dataStart = chosen.localHeaderOffset + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + chosen.compressedSize;
  if (dataEnd > bytes.byteLength) {
    throw new Error("Paket 3MF rusak: ukuran payload melebihi berkas.");
  }

  const payload = bytes.subarray(dataStart, dataEnd);
  let xmlBytes: Uint8Array;
  if (chosen.method === 0) {
    xmlBytes = payload;
  } else if (chosen.method === 8) {
    xmlBytes = await inflateRawBytes(payload);
    assertByteLimit(xmlBytes, "model 3MF terdekompresi");
  } else {
    throw new Error(`Metode kompresi ZIP 3MF (${chosen.method}) tidak didukung (hanya store/deflate).`);
  }

  const xmlText = decoder.decode(xmlBytes);
  const parsedXml = parse3mfModelXml(xmlText);
  return {
    name: fileName,
    format: "3mf",
    detectedUnit: parsedXml.detectedUnit,
    unitAlreadyApplied: true,
    trianglePositions: parsedXml.trianglePositions,
    triangleCount: parsedXml.triangleCount,
    bounds: computeBounds(parsedXml.trianglePositions),
  };
}

// ---------- Unified Parser & MeshObject Factory ----------

export async function parseModelBuffer(
  fileName: string,
  data: ArrayBuffer | Uint8Array
): Promise<ParsedModel> {
  const ext = fileName.split(".").at(-1)?.toLowerCase();
  if (ext === "stl") return parseStl(data, fileName);
  if (ext === "obj") return parseObj(data, fileName);
  if (ext === "3mf") return parse3mf(data, fileName);
  throw new Error(`Format berkas ".${ext ?? ""}" tidak didukung. Gunakan STL, OBJ, atau 3MF.`);
}

export async function importModelToMeshObject(options: ImportMeshOptions): Promise<MeshObject> {
  const scale = options.scale ?? 1;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error("Faktor skala impor harus berupa angka positif.");
  }
  const position: Vec3 = options.position ? ([...options.position] as Vec3) : [0, 0, 0];
  if (position.some((v) => !Number.isFinite(v))) {
    throw new Error("Koordinat posisi impor harus berupa angka valid.");
  }

  const parsed = await parseModelBuffer(options.fileName, options.data);

  // Terapkan konversi satuan tepat satu kali (3MF sudah menerapkan satuan internalnya ke mm)
  let unitFactor = 1;
  let sourceUnit: ImportUnit = parsed.detectedUnit;
  if (!parsed.unitAlreadyApplied) {
    sourceUnit = options.unit ?? "mm";
    unitFactor = UNIT_TO_MM[sourceUnit];
  } else if (options.unit && options.unit !== parsed.detectedUnit) {
    // Jika pengguna secara eksplisit memilih satuan override berbeda pada 3MF
    sourceUnit = options.unit;
    unitFactor = UNIT_TO_MM[options.unit] / UNIT_TO_MM[parsed.detectedUnit];
  }

  const totalFactor = unitFactor * scale;
  const scaledPos = new Float32Array(parsed.trianglePositions.length);
  for (let i = 0; i < parsed.trianglePositions.length; i++) {
    scaledPos[i] = parsed.trianglePositions[i]! * totalFactor;
  }

  const welded = weldVertices(scaledPos, undefined, 1e-5);
  const { normalized, dimensions } = normalizeWorldMesh(welded);

  const cleanName = options.fileName.replace(/\.[^.]+$/, "").trim() || "Imported mesh";

  return {
    id: generateObjectId("msh"),
    name: cleanName,
    kind: "mesh",
    parentId: null,
    asset: options.assetPath ?? `assets/${options.fileName}`,
    sourceName: options.fileName,
    sourceFormat: parsed.format,
    sourceUnit,
    transform: {
      position,
      rotationDeg: [0, 0, 0],
    },
    dimensions: [
      Number(dimensions[0].toFixed(4)),
      Number(dimensions[1].toFixed(4)),
      Number(dimensions[2].toFixed(4)),
    ],
    color: options.color ?? DEFAULT_SHAPE_COLORS[0]!,
    material: "aluminium",
    role: "solid",
    physics: {
      body: "static",
      massKg: 0.15,
      friction: 0.45,
    },
    mesh: {
      positions: Array.from(normalized.positions),
      indices: Array.from(normalized.indices),
    },
  };
}

// ---------- Exporters (STL ASCII, STL Binary, OBJ) ----------

function triNormal(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number
): Vec3 {
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export function exportMeshToStlAscii(mesh: RawTriangleMesh, solidName = "rakit_mesh"): string {
  const lines: string[] = [`solid ${solidName}`];
  const { positions, indices } = mesh;
  const fmt = (n: number) => Number(n.toFixed(6)).toString();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3;
    const b = indices[i + 1]! * 3;
    const c = indices[i + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
    const [nx, ny, nz] = triNormal(ax, ay, az, bx, by, bz, cx, cy, cz);
    lines.push(
      `  facet normal ${fmt(nx)} ${fmt(ny)} ${fmt(nz)}`,
      "    outer loop",
      `      vertex ${fmt(ax)} ${fmt(ay)} ${fmt(az)}`,
      `      vertex ${fmt(bx)} ${fmt(by)} ${fmt(bz)}`,
      `      vertex ${fmt(cx)} ${fmt(cy)} ${fmt(cz)}`,
      "    endloop",
      "  endfacet"
    );
  }
  lines.push(`endsolid ${solidName}`);
  return lines.join("\n");
}

export function exportMeshToStlBinary(mesh: RawTriangleMesh, headerText = "Rakit Studio STL mm"): Uint8Array {
  const triCount = Math.floor(mesh.indices.length / 3);
  const buffer = new ArrayBuffer(84 + triCount * 50);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  const enc = new TextEncoder().encode(headerText.slice(0, 79));
  bytes.set(enc, 0);
  view.setUint32(80, triCount, true);

  const { positions, indices } = mesh;
  let offset = 84;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3;
    const b = indices[i + 1]! * 3;
    const c = indices[i + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
    const [nx, ny, nz] = triNormal(ax, ay, az, bx, by, bz, cx, cy, cz);

    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    view.setFloat32(offset + 12, ax, true);
    view.setFloat32(offset + 16, ay, true);
    view.setFloat32(offset + 20, az, true);
    view.setFloat32(offset + 24, bx, true);
    view.setFloat32(offset + 28, by, true);
    view.setFloat32(offset + 32, bz, true);
    view.setFloat32(offset + 36, cx, true);
    view.setFloat32(offset + 40, cy, true);
    view.setFloat32(offset + 44, cz, true);
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }
  return bytes;
}

export function exportMeshToObj(mesh: RawTriangleMesh, objectName = "rakit_mesh"): string {
  const lines: string[] = [`# Rakit Studio OBJ (mm, Z-up)`, `o ${objectName}`];
  const { positions, indices } = mesh;
  const fmt = (n: number) => Number(n.toFixed(6)).toString();
  for (let i = 0; i < positions.length; i += 3) {
    lines.push(`v ${fmt(positions[i]!)} ${fmt(positions[i + 1]!)} ${fmt(positions[i + 2]!)}`);
  }
  for (let i = 0; i < indices.length; i += 3) {
    lines.push(`f ${indices[i]! + 1} ${indices[i + 1]! + 1} ${indices[i + 2]! + 1}`);
  }
  return lines.join("\n");
}
