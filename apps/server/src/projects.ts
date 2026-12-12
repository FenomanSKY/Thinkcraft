// [Diubah oleh Gemini - 2026-11-29] Penyimpanan proyek lokal atomik (.tmp -> rename) dengan cadangan .bak dan proteksi path traversal

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ProjectFile } from "@rakit/shared";
import { resolveRepoRoot } from "./arduino-env.js";

export interface ProjectStoreOptions {
  /** Override working projects root directory (default: RAKIT_PROJECTS_DIR or <repo>/.rakit/projects). */
  projectsDir?: string;
  /** Override templates root directory (default: <repo>/examples/projects). */
  templatesDir?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  board: ProjectFile["board"];
  updatedAt: string;
}

export interface TemplateSummary {
  id: string;
  name: string;
  board: ProjectFile["board"];
  // [Diubah oleh Claude - 2026-11-30] One-line summary for the Home card (optional "description" in project.json).
  description?: string;
}

export interface ProjectBundle {
  id: string;
  project: ProjectFile;
  sketch: string;
  scene: Record<string, unknown>;
  updatedAt: string;
}

export interface SaveProjectPayload {
  project: ProjectFile;
  sketch?: string;
  scene?: Record<string, unknown>;
}

export interface SaveProjectResult extends ProjectBundle {
  backups: string[];
}

export interface CreateProjectRequest {
  /** Template folder ID inside examples/projects (default "sortir-tomat", or "blank"). */
  template?: string;
  /** Optional desired project ID; auto-generated from name/template when omitted. */
  id?: string;
  /** Optional display name overriding the template name. */
  name?: string;
}

export class ProjectStoreError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "ProjectStoreError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const VALID_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const VALID_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

export function assertSafeId(rawId: unknown, label: string = "project id"): string {
  if (typeof rawId !== "string" || rawId.length === 0) {
    throw new ProjectStoreError(400, "INVALID_ID", `Invalid ${label}: must be a non-empty string`);
  }
  if (
    rawId.includes("..") ||
    rawId.includes("/") ||
    rawId.includes("\\") ||
    rawId.includes("\0") ||
    !VALID_ID_RE.test(rawId)
  ) {
    throw new ProjectStoreError(
      400,
      "INVALID_ID",
      `Invalid ${label} "${rawId}": only alphanumeric, '-', and '_' are allowed`,
    );
  }
  return rawId;
}

function assertSafeRelativeFile(rawName: unknown, ext: string, fieldName: string): string {
  if (typeof rawName !== "string" || rawName.length === 0) {
    throw new ProjectStoreError(400, "INVALID_PROJECT", `Project "${fieldName}" must be a non-empty filename`);
  }
  if (
    rawName.includes("..") ||
    rawName.includes("/") ||
    rawName.includes("\\") ||
    rawName.includes("\0") ||
    !VALID_FILENAME_RE.test(rawName) ||
    !rawName.toLowerCase().endsWith(ext)
  ) {
    throw new ProjectStoreError(
      400,
      "INVALID_PROJECT",
      `Invalid "${fieldName}" filename "${rawName}": must be a safe ${ext} filename with no path separators`,
    );
  }
  return rawName;
}

function resolveChildDirStrict(baseDir: string, id: string, label: string): string {
  const safeId = assertSafeId(id, label);
  const resolvedBase = path.resolve(baseDir);
  const candidate = path.resolve(resolvedBase, safeId);
  const rel = path.relative(resolvedBase, candidate);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || rel.includes(path.sep) || rel.includes("/")) {
    throw new ProjectStoreError(400, "PATH_TRAVERSAL", `Path traversal rejected for ${label} "${id}"`);
  }
  return candidate;
}

function resolveFileInDirStrict(dir: string, fileName: string): string {
  const resolvedDir = path.resolve(dir);
  const candidate = path.resolve(resolvedDir, fileName);
  const rel = path.relative(resolvedDir, candidate);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || rel.includes(path.sep) || rel.includes("/")) {
    throw new ProjectStoreError(400, "PATH_TRAVERSAL", `Path traversal rejected for file "${fileName}"`);
  }
  return candidate;
}

export function validateProjectFile(input: unknown): ProjectFile {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ProjectStoreError(400, "INVALID_PROJECT", "Project payload must be a JSON object");
  }
  const obj = input as Record<string, unknown>;
  if (obj.format !== "rakit-project") {
    throw new ProjectStoreError(400, "INVALID_PROJECT", 'Project "format" must be "rakit-project"');
  }
  if (obj.version !== 1) {
    throw new ProjectStoreError(400, "INVALID_PROJECT", 'Project "version" must be 1');
  }
  if (typeof obj.name !== "string" || obj.name.trim().length === 0) {
    throw new ProjectStoreError(400, "INVALID_PROJECT", 'Project "name" must be a non-empty string');
  }
  if (obj.board !== "arduino:avr:uno") {
    throw new ProjectStoreError(400, "INVALID_PROJECT", 'Project "board" must be "arduino:avr:uno"');
  }
  const sketch = assertSafeRelativeFile(obj.sketch ?? "sketch.ino", ".ino", "sketch");
  const scene = assertSafeRelativeFile(obj.scene ?? "scene.json", ".json", "scene");
  if (!Array.isArray(obj.parts)) {
    throw new ProjectStoreError(400, "INVALID_PROJECT", 'Project "parts" must be an array');
  }
  if (!Array.isArray(obj.wires)) {
    throw new ProjectStoreError(400, "INVALID_PROJECT", 'Project "wires" must be an array');
  }
  if (!Array.isArray(obj.bindings)) {
    throw new ProjectStoreError(400, "INVALID_PROJECT", 'Project "bindings" must be an array');
  }

  const out: ProjectFile = {
    format: "rakit-project",
    version: 1,
    name: obj.name.trim(),
    board: "arduino:avr:uno",
    sketch,
    scene,
    parts: obj.parts as ProjectFile["parts"],
    wires: obj.wires as ProjectFile["wires"],
    bindings: obj.bindings as ProjectFile["bindings"],
  };
  // [Diubah oleh Gemini - 2026-12-07] Izinkan rotasi opsional pada layout serta waypoints/curved pada wires.
  // Optional fields (added by Claude 2026-11-29): circuit layout, code editor mode, Blockly workspace.
  if (obj.layout !== undefined) {
    const ok = obj.layout && typeof obj.layout === "object" && !Array.isArray(obj.layout) &&
      Object.values(obj.layout as Record<string, unknown>).every((v) => {
        if (!v || typeof v !== "object") return false;
        const p = v as { x?: unknown; y?: unknown; rot?: unknown };
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
        if (p.rot !== undefined && !Number.isFinite(p.rot)) return false;
        return true;
      });
    if (!ok) throw new ProjectStoreError(400, "INVALID_PROJECT", "Project \"layout\" must map part ids to { x, y, rot? }");
    out.layout = obj.layout as ProjectFile["layout"];
  }
  if (obj.editor !== undefined) {
    if (obj.editor !== "text" && obj.editor !== "blocks") throw new ProjectStoreError(400, "INVALID_PROJECT", "Project \"editor\" must be \"text\" or \"blocks\"");
    out.editor = obj.editor;
  }
  if (obj.blocks !== undefined && obj.blocks !== null) {
    if (typeof obj.blocks !== "object" || Array.isArray(obj.blocks)) throw new ProjectStoreError(400, "INVALID_PROJECT", "Project \"blocks\" must be a Blockly workspace object");
    out.blocks = obj.blocks as Record<string, unknown>;
  }
  return out;
}

function slugifyId(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "project";
}

async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  const suffix = `${process.pid}.${Date.now()}.${randomBytes(4).toString("hex")}`;
  const tmpPath = `${filePath}.tmp.${suffix}`;
  try {
    await writeFile(tmpPath, content, "utf8");
    // Retry briefly on transient Windows EPERM/EBUSY during atomic rename
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await rename(tmpPath, filePath);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        lastErr = err;
        if (code === "EPERM" || code === "EBUSY") {
          await new Promise((r) => setTimeout(r, 15 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  } catch (err) {
    await unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

/**
 * Atomically write `filePath` via tmp+rename, preserving the previous version as `<filePath>.bak`
 * whenever `filePath` already exists.
 */
async function atomicWriteWithBackup(
  filePath: string,
  content: string,
): Promise<{ backupFile: string | null }> {
  let backupFile: string | null = null;
  if (existsSync(filePath)) {
    const previous = await readFile(filePath, "utf8");
    const bakPath = `${filePath}.bak`;
    await atomicWriteFile(bakPath, previous);
    backupFile = path.basename(bakPath);
  }
  await atomicWriteFile(filePath, content);
  return { backupFile };
}

const DEFAULT_BLANK_SKETCH = [
  "// Blank Arduino Uno sketch",
  "void setup() {",
  "  Serial.begin(9600);",
  "}",
  "",
  "void loop() {",
  "  delay(1000);",
  "}",
  "",
].join("\n");

const DEFAULT_EMPTY_SCENE: Record<string, unknown> = {
  format: "rakit-scene",
  version: 1,
  units: "mm",
  objects: [],
};

export class ProjectStore {
  readonly projectsDir: string;
  readonly templatesDir: string;

  constructor(options: ProjectStoreOptions = {}) {
    const repoRoot = resolveRepoRoot();
    this.projectsDir = path.resolve(
      options.projectsDir ??
        process.env.RAKIT_PROJECTS_DIR ??
        path.join(repoRoot, ".rakit", "projects"),
    );
    this.templatesDir = path.resolve(
      options.templatesDir ?? path.join(repoRoot, "examples", "projects"),
    );
  }

  async ensureProjectsDir(): Promise<void> {
    await mkdir(this.projectsDir, { recursive: true });
  }

  async listProjects(): Promise<ProjectSummary[]> {
    if (!existsSync(this.projectsDir)) {
      return [];
    }

    const entries = await readdir(this.projectsDir, { withFileTypes: true });
    const summaries: ProjectSummary[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!VALID_ID_RE.test(entry.name)) continue;

      const dir = resolveChildDirStrict(this.projectsDir, entry.name, "project id");
      const projectJsonPath = resolveFileInDirStrict(dir, "project.json");
      if (!existsSync(projectJsonPath)) continue;

      try {
        const raw = await readFile(projectJsonPath, "utf8");
        const parsed = validateProjectFile(JSON.parse(raw));
        const updatedAt = await this.computeUpdatedAt(dir, parsed);
        summaries.push({
          id: entry.name,
          name: parsed.name,
          board: parsed.board,
          updatedAt,
        });
      } catch {
        // Ignore malformed project folders when listing so one bad folder never breaks the list
      }
    }

    summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
    return summaries;
  }

  async listTemplates(): Promise<TemplateSummary[]> {
    const results: TemplateSummary[] = [];
    if (existsSync(this.templatesDir)) {
      const entries = await readdir(this.templatesDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
        const dir = resolveChildDirStrict(this.templatesDir, entry.name, "template id");
        const pj = resolveFileInDirStrict(dir, "project.json");
        if (!existsSync(pj)) continue;
        try {
          const raw = JSON.parse(await readFile(pj, "utf8")) as { description?: unknown };
          const parsed = validateProjectFile(raw);
          const description = typeof raw.description === "string" ? raw.description : undefined;
          results.push({ id: entry.name, name: parsed.name, board: parsed.board, ...(description ? { description } : {}) });
        } catch {
          // Skip invalid templates
        }
      }
    }
    return results;
  }

  async getProject(id: string): Promise<ProjectBundle> {
    const dir = resolveChildDirStrict(this.projectsDir, id, "project id");
    const projectJsonPath = resolveFileInDirStrict(dir, "project.json");
    if (!existsSync(projectJsonPath)) {
      throw new ProjectStoreError(404, "PROJECT_NOT_FOUND", `Project "${id}" not found`);
    }

    let project: ProjectFile;
    try {
      project = validateProjectFile(JSON.parse(await readFile(projectJsonPath, "utf8")));
    } catch (err) {
      if (err instanceof ProjectStoreError) throw err;
      throw new ProjectStoreError(500, "CORRUPT_PROJECT", `Failed to parse project.json for "${id}"`);
    }

    const sketchPath = resolveFileInDirStrict(dir, project.sketch);
    const scenePath = resolveFileInDirStrict(dir, project.scene);

    const sketch = existsSync(sketchPath) ? await readFile(sketchPath, "utf8") : "";
    let scene: Record<string, unknown> = { ...DEFAULT_EMPTY_SCENE };
    if (existsSync(scenePath)) {
      try {
        const parsedScene = JSON.parse(await readFile(scenePath, "utf8"));
        if (parsedScene && typeof parsedScene === "object" && !Array.isArray(parsedScene)) {
          scene = parsedScene as Record<string, unknown>;
        }
      } catch {
        scene = { ...DEFAULT_EMPTY_SCENE };
      }
    }

    const updatedAt = await this.computeUpdatedAt(dir, project);
    return { id, project, sketch, scene, updatedAt };
  }

  async saveProject(id: string, payload: SaveProjectPayload): Promise<SaveProjectResult> {
    const dir = resolveChildDirStrict(this.projectsDir, id, "project id");
    if (!payload || typeof payload !== "object") {
      throw new ProjectStoreError(400, "INVALID_PAYLOAD", "Request body must be a JSON object");
    }

    const project = validateProjectFile(payload.project);
    await this.ensureProjectsDir();
    await mkdir(dir, { recursive: true });

    const projectJsonPath = resolveFileInDirStrict(dir, "project.json");
    const sketchPath = resolveFileInDirStrict(dir, project.sketch);
    const scenePath = resolveFileInDirStrict(dir, project.scene);

    const backups: string[] = [];

    const projWrite = await atomicWriteWithBackup(
      projectJsonPath,
      `${JSON.stringify(project, null, 2)}\n`,
    );
    if (projWrite.backupFile) backups.push(projWrite.backupFile);

    let sketchText: string;
    if (typeof payload.sketch === "string") {
      const sketchWrite = await atomicWriteWithBackup(sketchPath, payload.sketch);
      if (sketchWrite.backupFile) backups.push(sketchWrite.backupFile);
      sketchText = payload.sketch;
    } else if (existsSync(sketchPath)) {
      sketchText = await readFile(sketchPath, "utf8");
    } else {
      await atomicWriteFile(sketchPath, DEFAULT_BLANK_SKETCH);
      sketchText = DEFAULT_BLANK_SKETCH;
    }

    let sceneObj: Record<string, unknown>;
    if (payload.scene !== undefined) {
      if (!payload.scene || typeof payload.scene !== "object" || Array.isArray(payload.scene)) {
        throw new ProjectStoreError(400, "INVALID_SCENE", '"scene" must be a JSON object');
      }
      const sceneWrite = await atomicWriteWithBackup(
        scenePath,
        `${JSON.stringify(payload.scene, null, 2)}\n`,
      );
      if (sceneWrite.backupFile) backups.push(sceneWrite.backupFile);
      sceneObj = payload.scene;
    } else if (existsSync(scenePath)) {
      try {
        sceneObj = JSON.parse(await readFile(scenePath, "utf8")) as Record<string, unknown>;
      } catch {
        sceneObj = { ...DEFAULT_EMPTY_SCENE };
      }
    } else {
      await atomicWriteFile(scenePath, `${JSON.stringify(DEFAULT_EMPTY_SCENE, null, 2)}\n`);
      sceneObj = { ...DEFAULT_EMPTY_SCENE };
    }

    const updatedAt = await this.computeUpdatedAt(dir, project);
    return { id, project, sketch: sketchText, scene: sceneObj, updatedAt, backups };
  }

  async createProject(req: CreateProjectRequest = {}): Promise<ProjectBundle> {
    await this.ensureProjectsDir();

    const templateId = assertSafeId(req.template ?? "sortir-tomat", "template");
    let templateProject: ProjectFile;
    let templateSketch: string;
    let templateScene: Record<string, unknown>;

    if (templateId === "blank" && !existsSync(path.join(this.templatesDir, "blank", "project.json"))) {
      templateProject = {
        format: "rakit-project",
        version: 1,
        name: req.name?.trim() || "Untitled Project",
        board: "arduino:avr:uno",
        sketch: "sketch.ino",
        scene: "scene.json",
        parts: [{ id: "uno", kind: "arduino-uno", pins: {}, props: {} }],
        wires: [],
        bindings: [],
      };
      templateSketch = DEFAULT_BLANK_SKETCH;
      templateScene = { ...DEFAULT_EMPTY_SCENE };
    } else {
      const tplDir = resolveChildDirStrict(this.templatesDir, templateId, "template");
      const tplJsonPath = resolveFileInDirStrict(tplDir, "project.json");
      if (!existsSync(tplJsonPath)) {
        throw new ProjectStoreError(404, "TEMPLATE_NOT_FOUND", `Template "${templateId}" not found`);
      }

      templateProject = validateProjectFile(JSON.parse(await readFile(tplJsonPath, "utf8")));
      if (req.name && req.name.trim().length > 0) {
        templateProject = { ...templateProject, name: req.name.trim() };
      }

      const tplSketchPath = resolveFileInDirStrict(tplDir, templateProject.sketch);
      const tplScenePath = resolveFileInDirStrict(tplDir, templateProject.scene);

      templateSketch = existsSync(tplSketchPath)
        ? await readFile(tplSketchPath, "utf8")
        : DEFAULT_BLANK_SKETCH;

      if (existsSync(tplScenePath)) {
        templateScene = JSON.parse(await readFile(tplScenePath, "utf8")) as Record<string, unknown>;
      } else {
        templateScene = { ...DEFAULT_EMPTY_SCENE };
      }
    }

    let projectId: string;
    if (req.id !== undefined) {
      projectId = assertSafeId(req.id, "project id");
      const targetDir = resolveChildDirStrict(this.projectsDir, projectId, "project id");
      if (existsSync(targetDir)) {
        throw new ProjectStoreError(409, "PROJECT_EXISTS", `Project "${projectId}" already exists`);
      }
    } else {
      const baseSlug = slugifyId(req.name?.trim() || templateId);
      projectId = baseSlug;
      let counter = 2;
      while (existsSync(path.join(this.projectsDir, projectId))) {
        projectId = `${baseSlug}-${counter}`;
        counter++;
      }
    }

    const saved = await this.saveProject(projectId, {
      project: templateProject,
      sketch: templateSketch,
      scene: templateScene,
    });

    return {
      id: saved.id,
      project: saved.project,
      sketch: saved.sketch,
      scene: saved.scene,
      updatedAt: saved.updatedAt,
    };
  }

  private async computeUpdatedAt(dir: string, project: ProjectFile): Promise<string> {
    const candidates = [
      resolveFileInDirStrict(dir, "project.json"),
      resolveFileInDirStrict(dir, project.sketch),
      resolveFileInDirStrict(dir, project.scene),
    ];
    let latestMs = 0;
    for (const file of candidates) {
      try {
        const info = await stat(file);
        if (info.mtimeMs > latestMs) {
          latestMs = info.mtimeMs;
        }
      } catch {
        // Ignore missing optional file
      }
    }
    return new Date(latestMs || Date.now()).toISOString();
  }
}
