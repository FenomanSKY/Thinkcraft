// [Diubah oleh Gemini - 2026-11-29] Pengujian unit & integrasi API proyek (/api/projects, tulis atomik + .bak, templat, anti path traversal)

import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProjectFile } from "@rakit/shared";
import { createServer, type ProjectBundle, type ProjectSummary, type SaveProjectResult } from "../src/index.js";

describe("@rakit/server Projects API (/api/projects)", () => {
  let tmpProjectsDir: string;

  beforeEach(async () => {
    tmpProjectsDir = await mkdtemp(path.join(os.tmpdir(), "rakit-projects-test-"));
  });

  afterEach(async () => {
    await rm(tmpProjectsDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it("lists templates, creates a project from sortir-tomat template, lists it, and reads it back", async () => {
    const { app } = await createServer({
      projectStoreOptions: { projectsDir: tmpProjectsDir },
    });
    try {
      // Templates include sortir-tomat
      const tplRes = await app.inject({ method: "GET", url: "/api/templates" });
      expect(tplRes.statusCode).toBe(200);
      const tpls = tplRes.json<{ templates: Array<{ id: string; name: string }> }>().templates;
      expect(tpls.some((t) => t.id === "sortir-tomat")).toBe(true);
      // [Diubah oleh Claude - 2026-11-30] Each template carries its own one-line description for the Home cards.
      const descriptions = (tpls as Array<{ id: string; description?: string }>).map((t) => t.description);
      expect(descriptions.every((d) => typeof d === "string" && d.length > 10)).toBe(true);
      expect(new Set(descriptions).size).toBe(tpls.length);

      // Initially empty projects directory
      const emptyRes = await app.inject({ method: "GET", url: "/api/projects" });
      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json<{ projects: ProjectSummary[] }>().projects).toEqual([]);

      // Create from sortir-tomat template
      const createRes = await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { template: "sortir-tomat", name: "Sortir Tomat Uji" },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json<ProjectBundle>();
      expect(created.id).toBe("sortir-tomat-uji");
      expect(created.project.format).toBe("rakit-project");
      expect(created.project.version).toBe(1);
      expect(created.project.name).toBe("Sortir Tomat Uji");
      expect(created.project.board).toBe("arduino:avr:uno");
      expect(created.project.parts.map((p) => p.kind)).toEqual([
        "arduino-uno",
        "servo",
        "tcs3200",
        "hx711-load-cell",
        "solenoid-mosfet",
      ]);
      expect(created.sketch).toContain("#include <HX711.h>");
      expect(created.sketch).toContain("#include <Servo.h>");
      expect(created.scene).toHaveProperty("objects");

      // Duplicate auto-slug gets -2 suffix; explicit duplicate ID returns 409
      const secondRes = await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { template: "sortir-tomat", name: "Sortir Tomat Uji" },
      });
      expect(secondRes.statusCode).toBe(201);
      expect(secondRes.json<ProjectBundle>().id).toBe("sortir-tomat-uji-2");

      const conflictRes = await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { template: "sortir-tomat", id: "sortir-tomat-uji" },
      });
      expect(conflictRes.statusCode).toBe(409);

      // GET /api/projects lists both projects with name & updatedAt
      const listRes = await app.inject({ method: "GET", url: "/api/projects" });
      expect(listRes.statusCode).toBe(200);
      const projects = listRes.json<{ projects: ProjectSummary[] }>().projects;
      expect(projects).toHaveLength(2);
      expect(projects[0].name).toBe("Sortir Tomat Uji");
      expect(Date.parse(projects[0].updatedAt)).not.toBeNaN();

      // GET /api/projects/:id returns full bundle
      const getRes = await app.inject({ method: "GET", url: "/api/projects/sortir-tomat-uji" });
      expect(getRes.statusCode).toBe(200);
      const loaded = getRes.json<ProjectBundle>();
      expect(loaded.id).toBe("sortir-tomat-uji");
      expect(loaded.project.parts).toHaveLength(5);

      // Missing project returns 404
      const missingRes = await app.inject({ method: "GET", url: "/api/projects/does-not-exist" });
      expect(missingRes.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("saves atomically via PUT /api/projects/:id, writes .bak of previous files, and leaves no .tmp files", async () => {
    const { app } = await createServer({
      projectStoreOptions: { projectsDir: tmpProjectsDir },
    });
    try {
      const createRes = await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { template: "sortir-tomat", id: "demo-save" },
      });
      expect(createRes.statusCode).toBe(201);
      const original = createRes.json<ProjectBundle>();

      const updatedProject: ProjectFile = {
        ...original.project,
        name: "Sortir Tomat v2",
      };
      const updatedSketch = "// updated sketch v2\nvoid setup() {}\nvoid loop() {}\n";
      const updatedScene = { format: "rakit-scene", version: 1, units: "mm", objects: [{ id: "belt1" }] };

      const putRes = await app.inject({
        method: "PUT",
        url: "/api/projects/demo-save",
        headers: { origin: "http://localhost:5173" },
        payload: {
          project: updatedProject,
          sketch: updatedSketch,
          scene: updatedScene,
        },
      });
      expect(putRes.statusCode).toBe(200);
      expect(putRes.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
      const saved = putRes.json<SaveProjectResult>();
      expect(saved.project.name).toBe("Sortir Tomat v2");
      expect(saved.sketch).toBe(updatedSketch);
      expect(saved.backups).toEqual(
        expect.arrayContaining(["project.json.bak", "sketch.ino.bak", "scene.json.bak"]),
      );

      // Inspect files on disk: backups hold previous content, no stray .tmp files exist
      const projDir = path.join(tmpProjectsDir, "demo-save");
      const diskFiles = await readdir(projDir);
      expect(diskFiles.some((f) => f.includes(".tmp."))).toBe(false);
      expect(diskFiles).toEqual(
        expect.arrayContaining([
          "project.json",
          "project.json.bak",
          "sketch.ino",
          "sketch.ino.bak",
          "scene.json",
          "scene.json.bak",
        ]),
      );

      const prevProjectBackup = JSON.parse(
        await readFile(path.join(projDir, "project.json.bak"), "utf8"),
      ) as ProjectFile;
      expect(prevProjectBackup.name).toBe("Sortir Tomat");

      const prevSketchBackup = await readFile(path.join(projDir, "sketch.ino.bak"), "utf8");
      expect(prevSketchBackup).toBe(original.sketch);

      const currentSketch = await readFile(path.join(projDir, "sketch.ino"), "utf8");
      expect(currentSketch).toBe(updatedSketch);
    } finally {
      await app.close();
    }
  });

  it("keeps circuit layout, editor mode and Blockly workspace through save + load", async () => {
    const { app } = await createServer({ projectStoreOptions: { projectsDir: tmpProjectsDir } });
    try {
      const created = (await app.inject({ method: "POST", url: "/api/projects", payload: { template: "sortir-tomat", name: "Keep" } })).json<ProjectBundle>();
      expect(created.project.layout?.servo1).toBeDefined(); // template layout survives create
      const blocks = { blocks: { languageVersion: 0, blocks: [{ type: "arduino_setup_loop", x: 10, y: 10 }] } };
      const project = { ...created.project, layout: { servo1: { x: 1, y: 2 } }, editor: "blocks", blocks } as ProjectFile;
      const put = await app.inject({ method: "PUT", url: `/api/projects/${created.id}`, payload: { project } });
      expect(put.statusCode).toBe(200);
      const back = (await app.inject({ method: "GET", url: `/api/projects/${created.id}` })).json<ProjectBundle>();
      expect(back.project.layout).toEqual({ servo1: { x: 1, y: 2 } });
      expect(back.project.editor).toBe("blocks");
      expect(back.project.blocks).toEqual(blocks);
      const bad = await app.inject({ method: "PUT", url: `/api/projects/${created.id}`, payload: { project: { ...project, editor: "voice" } } });
      expect(bad.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it("rejects path traversal attacks on id, template, sketch, and scene filenames", async () => {
    const { app, projectStore } = await createServer({
      projectStoreOptions: { projectsDir: tmpProjectsDir },
    });
    try {
      // Direct store-level checks ensure `..` and separator traversal always reject with 400
      for (const badDirect of ["..", "../outside", "..\\outside", ".hidden", "a/b", "bad name"]) {
        await expect(projectStore.getProject(badDirect)).rejects.toMatchObject({ statusCode: 400 });
        await expect(
          projectStore.saveProject(badDirect, {
            project: {
              format: "rakit-project",
              version: 1,
              name: "Evil",
              board: "arduino:avr:uno",
              sketch: "sketch.ino",
              scene: "scene.json",
              parts: [],
              wires: [],
              bindings: [],
            },
          }),
        ).rejects.toMatchObject({ statusCode: 400 });
      }

      // HTTP-level checks: encoded traversal returns 400; raw `..` URL normalization is blocked (400 or 404)
      const encodedBadIds = ["..%2Foutside", "..%5Coutside", ".hidden", "foo%2F..%2Fbar", "bad%20name"];
      for (const badId of encodedBadIds) {
        const getRes = await app.inject({ method: "GET", url: `/api/projects/${badId}` });
        expect(getRes.statusCode).toBe(400);

        const putRes = await app.inject({
          method: "PUT",
          url: `/api/projects/${badId}`,
          payload: {
            project: {
              format: "rakit-project",
              version: 1,
              name: "Evil",
              board: "arduino:avr:uno",
              sketch: "sketch.ino",
              scene: "scene.json",
              parts: [],
              wires: [],
              bindings: [],
            },
          },
        });
        expect(putRes.statusCode).toBe(400);
      }

      // Unencoded `..` segment is never allowed to read or write outside projectsDir
      const rawDotDotGet = await app.inject({ method: "GET", url: "/api/projects/.." });
      expect([400, 404]).toContain(rawDotDotGet.statusCode);
      const rawDotDotPut = await app.inject({
        method: "PUT",
        url: "/api/projects/..",
        payload: {
          project: {
            format: "rakit-project",
            version: 1,
            name: "Evil",
            board: "arduino:avr:uno",
            sketch: "sketch.ino",
            scene: "scene.json",
            parts: [],
            wires: [],
            bindings: [],
          },
        },
      });
      expect([400, 404]).toContain(rawDotDotPut.statusCode);

      // Path traversal via POST body id or template
      const badPostId = await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { template: "sortir-tomat", id: "../escaped" },
      });
      expect(badPostId.statusCode).toBe(400);

      const badPostTpl = await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { template: "../sketches", id: "safe-id" },
      });
      expect(badPostTpl.statusCode).toBe(400);

      // Path traversal inside project.sketch or project.scene fields
      const badSketchPath = await app.inject({
        method: "PUT",
        url: "/api/projects/safe-proj",
        payload: {
          project: {
            format: "rakit-project",
            version: 1,
            name: "Bad Sketch",
            board: "arduino:avr:uno",
            sketch: "../outside.ino",
            scene: "scene.json",
            parts: [],
            wires: [],
            bindings: [],
          },
          sketch: "// evil",
        },
      });
      expect(badSketchPath.statusCode).toBe(400);

      const badScenePath = await app.inject({
        method: "PUT",
        url: "/api/projects/safe-proj",
        payload: {
          project: {
            format: "rakit-project",
            version: 1,
            name: "Bad Scene",
            board: "arduino:avr:uno",
            sketch: "sketch.ino",
            scene: "..\\outside.json",
            parts: [],
            wires: [],
            bindings: [],
          },
        },
      });
      expect(badScenePath.statusCode).toBe(400);

      // Confirm nothing was created outside tmpProjectsDir
      expect(existsSync(path.resolve(tmpProjectsDir, "..", "escaped"))).toBe(false);
      expect(existsSync(path.resolve(tmpProjectsDir, "outside.ino"))).toBe(false);
    } finally {
      await app.close();
    }
  });
});
