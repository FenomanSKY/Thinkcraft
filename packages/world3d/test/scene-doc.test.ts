// [Diubah oleh Gemini - 2026-11-29] Uji Vitest headless untuk SceneDoc, migrasi v1, operasi dokumen, dan reversibilitas command patch
import { describe, expect, it } from "vitest";
import {
  SCENE_DOC_VERSION,
  alignObjectsInDoc,
  applyCommand,
  applyObjectUpdate,
  arrayObjectInDoc,
  createDefaultShapeObject,
  createEmptySceneDoc,
  createWorldCommand,
  duplicateObjectsInDoc,
  migrateSceneDoc,
  mirrorObjectsInDoc,
  removeObjectsInDoc,
  revertCommand,
  setRoleInDoc,
  ungroupObjectInDoc,
  type GroupObject,
  type SceneDoc,
  type WorldCommand,
} from "../src/index.js";

describe("SceneDoc & migrasi", () => {
  it("membuat dokumen v1 default yang valid dan menormalkan field lewat migrateSceneDoc", () => {
    const empty = createEmptySceneDoc(2);
    expect(empty.version).toBe(SCENE_DOC_VERSION);
    expect(empty.units).toBe("mm");
    expect(empty.gridSnapMm).toBe(2);

    const raw = {
      version: 1,
      units: "mm",
      objects: [
        {
          id: "b1",
          name: "Kotak Uji",
          kind: "shape",
          shape: "box",
          transform: { position: [10, 20, 0], rotationDeg: [0, 0, 45] },
          dimensions: [30, 20, 10],
          color: "#9db7a2",
          role: "solid",
          physics: { body: "dynamic", massKg: 0.5, friction: 0.4 },
          joint: { type: "revolute", axis: "z", limits: [0, 180] },
        },
      ],
    };

    const migrated = migrateSceneDoc(raw);
    expect(migrated.version).toBe(1);
    expect(migrated.units).toBe("mm");
    expect(migrated.upAxis).toBe("Z");
    expect(migrated.objects).toHaveLength(1);
    expect(migrated.objects[0]!.id).toBe("b1");
    expect(migrated.objects[0]!.joint?.type).toBe("revolute");

    // Mutasi hasil migrasi tidak boleh merusak objek mentah
    migrated.objects[0]!.dimensions[0] = 999;
    expect(raw.objects[0]!.dimensions[0]).toBe(30);
  });

  it("menolak versi SceneDoc yang lebih baru atau masukan bukan objek", () => {
    expect(() => migrateSceneDoc(null)).toThrow();
    expect(() => migrateSceneDoc({ version: 99, objects: [] })).toThrow(/lebih baru/i);
    expect(() => migrateSceneDoc({ version: 0, objects: [] })).toThrow(/tidak valid/i);
  });
});

describe("Command patch before/after reversibilitas penuh", () => {
  it("memenuhi apply(revert(y)) == y dan revert(apply(x)) == x untuk rangkaian operasi lengkap", () => {
    const history: { before: SceneDoc; after: SceneDoc; cmd: WorldCommand }[] = [];

    const runStep = (label: string, cur: SceneDoc, next: SceneDoc): SceneDoc => {
      const cmd = createWorldCommand(label, "design", cur, next);
      expect(cmd).not.toBeNull();
      history.push({ before: cur, after: next, cmd: cmd! });

      // Verifikasi langsung sifat balik
      expect(applyCommand(cur, cmd!)).toEqual(next);
      expect(revertCommand(next, cmd!)).toEqual(cur);
      expect(applyCommand(revertCommand(next, cmd!), cmd!)).toEqual(next);
      expect(revertCommand(applyCommand(cur, cmd!), cmd!)).toEqual(cur);
      return next;
    };

    let doc = createEmptySceneDoc(1);

    // 1. Tambah 2 bentuk
    const box = createDefaultShapeObject("box", {
      id: "box_1",
      name: "Plate",
      dimensions: [40, 30, 10],
      transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] },
    });
    const cyl = createDefaultShapeObject("cylinder", {
      id: "cyl_1",
      name: "Bore",
      dimensions: [10, 10, 15],
      transform: { position: [20, 5, 0], rotationDeg: [0, 0, 0] },
    });
    doc = runStep("Add box", doc, { ...doc, objects: [box] });
    doc = runStep("Add cyl", doc, { ...doc, objects: [...doc.objects, cyl] });

    // 2. Ubah dimensi & role Hole
    doc = runStep("Resize box", doc, applyObjectUpdate(doc, "box_1", { dimensions: [50, 30, 12] }).nextDoc);
    doc = runStep("Set Hole", doc, setRoleInDoc(doc, ["cyl_1"], "hole").nextDoc);

    // 3. Align, Mirror, Duplicate, Array
    doc = runStep("Align X center", doc, alignObjectsInDoc(doc, ["box_1", "cyl_1"], "x", "center").nextDoc);
    doc = runStep("Mirror X", doc, mirrorObjectsInDoc(doc, ["box_1"], "x").nextDoc);
    const dupRes = duplicateObjectsInDoc(doc, ["box_1"], [60, 0, 0]);
    doc = runStep("Duplicate", doc, dupRes.nextDoc);
    const arrRes = arrayObjectInDoc(doc, "box_1", 2, [0, 40, 0]);
    doc = runStep("Array", doc, arrRes.nextDoc);

    // 4. Simulasi Group & Ungroup + hapus
    const grp: GroupObject = {
      id: "grp_1",
      name: "Group 1",
      kind: "group",
      parentId: null,
      transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] },
      dimensions: [50, 30, 12],
      color: "#9db7a2",
      material: "aluminium",
      role: "solid",
      physics: { body: "static", massKg: 0.2, friction: 0.45 },
      operands: [doc.objects[0]!, doc.objects[1]!],
      revision: 1,
      originalBounds: { position: [0, 0, 0], dimensions: [50, 30, 12] },
    };
    const groupedDoc: SceneDoc = {
      ...doc,
      objects: [...doc.objects.slice(2), grp],
    };
    doc = runStep("Group", doc, groupedDoc);
    doc = runStep("Move group", doc, applyObjectUpdate(doc, "grp_1", { transform: { position: [15, -5, 2] } }).nextDoc);

    const ungrouped = ungroupObjectInDoc(doc, "grp_1");
    expect(ungrouped.restored).toHaveLength(2);
    // Setelah Align X center (0 & 20 -> 10) ditambah geser group +15 -> posisi X = 25
    expect(ungrouped.restored[0]!.transform.position[0]).toBeCloseTo(25, 3);
    doc = runStep("Ungroup", doc, ungrouped.nextDoc);

    doc = runStep("Delete", doc, removeObjectsInDoc(doc, [dupRes.created[0]!.id]).nextDoc);

    // Undo semua langkah berurutan dari akhir ke awal
    let cursor = doc;
    for (let i = history.length - 1; i >= 0; i--) {
      cursor = revertCommand(cursor, history[i]!.cmd);
      expect(cursor).toEqual(history[i]!.before);
    }
    expect(cursor.objects).toHaveLength(0);

    // Redo semua langkah berurutan dari awal ke akhir
    for (let i = 0; i < history.length; i++) {
      cursor = applyCommand(cursor, history[i]!.cmd);
      expect(cursor).toEqual(history[i]!.after);
    }
    expect(cursor).toEqual(doc);
  });
});
