// [Diubah oleh Codex - 2026-11-29] Melayani build Vite opsional pada origin API untuk mode desktop.

import { createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import type { CompileRequest } from "@rakit/shared";
import { ArduinoCompiler, type CompilerOptions } from "./compiler.js";
import {
  ProjectStore,
  ProjectStoreError,
  type CreateProjectRequest,
  type ProjectStoreOptions,
  type SaveProjectPayload,
} from "./projects.js";
import { registerAssistantRoutes } from "./assistant/routes.js";

export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 5174;

const LOCAL_DEV_ORIGIN_RE =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

export interface CreateServerOptions {
  compiler?: ArduinoCompiler;
  compilerOptions?: CompilerOptions;
  projectStore?: ProjectStore;
  projectStoreOptions?: ProjectStoreOptions;
  logger?: boolean;
  /** Assistant agent time limit (ms); default 5 minutes. */
  assistantTimeoutMs?: number;
  /** Optional directory containing built web assets (`apps/web/dist`) to serve on the same origin as `/api/*`. */
  staticDir?: string | null;
}

const STATIC_MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function registerStaticWebHandler(app: FastifyInstance, staticDir: string): void {
  const rootDir = path.resolve(staticDir);
  const indexHtml = path.join(rootDir, "index.html");

  app.setNotFoundHandler((request, reply) => {
    const rawUrl = request.url;
    const qIdx = rawUrl.indexOf("?");
    const rawPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;

    if (
      rawPath === "/api" ||
      rawPath.startsWith("/api/") ||
      (request.method !== "GET" && request.method !== "HEAD")
    ) {
      return reply.code(404).send({
        statusCode: 404,
        error: "Not Found",
        message: `Route ${request.method}:${rawUrl} not found`,
      });
    }

    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      return reply.code(400).send({ error: "BAD_REQUEST", message: "Invalid URL encoding" });
    }

    if (decodedPath.includes("\0")) {
      return reply.code(400).send({ error: "BAD_REQUEST", message: "Invalid path" });
    }

    const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
    const candidate = path.resolve(rootDir, relativePath);
    if (candidate !== rootDir && !candidate.startsWith(rootDir + path.sep)) {
      return reply.code(403).send({ error: "FORBIDDEN", message: "Path outside static root" });
    }

    let targetFile: string | null = null;
    let fileSize = 0;
    try {
      if (existsSync(candidate)) {
        const st = statSync(candidate);
        if (st.isFile()) {
          targetFile = candidate;
          fileSize = st.size;
        }
      }
      if (!targetFile && !path.extname(relativePath) && existsSync(indexHtml)) {
        const st = statSync(indexHtml);
        if (st.isFile()) {
          targetFile = indexHtml;
          fileSize = st.size;
        }
      }
    } catch {
      targetFile = null;
    }

    if (!targetFile) {
      return reply.code(404).send({
        statusCode: 404,
        error: "Not Found",
        message: `Static asset ${rawPath} not found`,
      });
    }

    try {
      const realRoot = realpathSync(rootDir);
      const realFile = realpathSync(targetFile);
      if (!realFile.startsWith(realRoot + path.sep)) {
        return reply.code(403).send({ error: "FORBIDDEN", message: "Path outside static root" });
      }
      targetFile = realFile;
    } catch {
      return reply.code(404).send({ error: "NOT_FOUND", message: "Static asset not found" });
    }

    const ext = path.extname(targetFile).toLowerCase();
    const mime = STATIC_MIME_TYPES[ext] ?? "application/octet-stream";
    const isHashedAsset = relativePath.startsWith("assets/") && targetFile !== indexHtml;
    reply
      .code(200)
      .type(mime)
      .header("cache-control", isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache")
      .header("content-length", String(fileSize));

    if (request.method === "HEAD") {
      return reply.send();
    }
    return reply.send(createReadStream(targetFile));
  });
}

/**
 * Create a configured Fastify instance exposing `/api/health`, `/api/compile`,
 * `/api/templates`, and `/api/projects` (`GET`, `POST`, `GET /:id`, `PUT /:id`).
 * Bound only to local development origins via CORS.
 */
export async function createServer(
  options: CreateServerOptions = {},
): Promise<{ app: FastifyInstance; compiler: ArduinoCompiler; projectStore: ProjectStore }> {
  const compiler = options.compiler ?? new ArduinoCompiler(options.compilerOptions);
  const projectStore = options.projectStore ?? new ProjectStore(options.projectStoreOptions);

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 4 * 1024 * 1024, // 4 MiB max sketch / scene payload
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow non-browser clients (curl, vitest inject) with no Origin header
      if (!origin) {
        cb(null, true);
        return;
      }
      if (LOCAL_DEV_ORIGIN_RE.test(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    methods: ["GET", "POST", "PUT", "OPTIONS"],
  });

  registerAssistantRoutes(app, compiler, options.assistantTimeoutMs);

  app.get("/api/health", async () => {
    const health = await compiler.getHealth();
    return {
      status: health.ok ? "ready" : "degraded",
      ...health,
    };
  });

  app.post<{ Body: CompileRequest }>("/api/compile", async (request, reply) => {
    const body = request.body;
    if (!body || typeof body !== "object" || !body.files || typeof body.files !== "object") {
      return reply.code(400).send({
        ok: false,
        diagnostics: [
          {
            file: "sketch.ino",
            line: 1,
            column: 0,
            severity: "error",
            message: "Invalid request body: expected JSON with `files` object",
          },
        ],
        log: "Invalid request body: expected JSON with `files` object.",
        durationMs: 0,
      });
    }

    const result = await compiler.compile(body);
    return reply.code(200).send(result);
  });

  // ---------- Projects API ----------

  app.get("/api/templates", async () => {
    const templates = await projectStore.listTemplates();
    return { templates };
  });

  app.get("/api/projects", async () => {
    const projects = await projectStore.listProjects();
    return { projects };
  });

  app.post<{ Body: CreateProjectRequest }>("/api/projects", async (request, reply) => {
    try {
      const created = await projectStore.createProject(request.body ?? {});
      return reply.code(201).send(created);
    } catch (err) {
      if (err instanceof ProjectStoreError) {
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.get<{ Params: { id: string } }>("/api/projects/:id", async (request, reply) => {
    try {
      const bundle = await projectStore.getProject(request.params.id);
      return reply.code(200).send(bundle);
    } catch (err) {
      if (err instanceof ProjectStoreError) {
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.put<{ Params: { id: string }; Body: SaveProjectPayload }>(
    "/api/projects/:id",
    async (request, reply) => {
      try {
        const saved = await projectStore.saveProject(request.params.id, request.body);
        return reply.code(200).send(saved);
      } catch (err) {
        if (err instanceof ProjectStoreError) {
          return reply.code(err.statusCode).send({ error: err.code, message: err.message });
        }
        throw err;
      }
    },
  );

  if (options.staticDir) {
    registerStaticWebHandler(app, options.staticDir);
  }

  return { app, compiler, projectStore };
}
