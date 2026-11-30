// [Diubah oleh Codex - 2026-11-29] Menyertakan katalog material bersama pada get_project
// HTTP routes for the assistant. Browser: providers, start, poll, cancel.
// MCP server (x-rakit-token header): context, check (compile), proposals.
import type { FastifyInstance } from "fastify";
import type { AssistantAskRequest } from "@rakit/shared";
import { ZodError } from "zod";
import { MATERIAL_CATALOG } from "../../../../packages/world3d/src/physics/materials.js";
import type { ArduinoCompiler } from "../compiler.js";
import { listProviders } from "./providers.js";
// [Diubah oleh Codex - 2026-11-29] Katalog async dan HTTP 400 untuk model yang tidak valid.
import { AssistantSessions, InvalidAssistantModel } from "./sessions.js";

export function registerAssistantRoutes(app: FastifyInstance, compiler: ArduinoCompiler, timeoutMs?: number): AssistantSessions {
  const sessions = new AssistantSessions({
    timeoutMs,
    baseUrl: () => {
      const a = app.server.address();
      return typeof a === "object" && a ? `http://127.0.0.1:${a.port}` : "http://127.0.0.1:5174";
    },
  });
  app.addHook("onClose", async () => sessions.dispose());

  const token = (h: unknown) => (typeof h === "string" ? h : undefined);

  app.get("/api/assistant/providers", async () => ({ providers: await listProviders() }));

  app.post<{ Body: AssistantAskRequest }>("/api/assistant/sessions", async (request, reply) => {
    const b = request.body;
    if (!b || typeof b.message !== "string" || !b.message.trim() || typeof b.provider !== "string" || (b.model !== undefined && typeof b.model !== "string") || !b.context) {
      return reply.code(400).send({ error: "bad_request", message: "Expected { provider, model?, message, context }" });
    }
    try {
      const state = await sessions.start({ ...b, message: b.message.slice(0, 8000) });
      return reply.code(201).send(state);
    } catch (err) {
      if (err instanceof InvalidAssistantModel) return reply.code(400).send({ error: "invalid_model", message: err.message });
      return reply.code(409).send({ error: "unavailable", message: (err as Error).message });
    }
  });

  app.get<{ Params: { id: string } }>("/api/assistant/sessions/:id", async (request, reply) => {
    const s = sessions.get(request.params.id);
    return s ? s : reply.code(404).send({ error: "not_found", message: "No such assistant session" });
  });

  app.post<{ Params: { id: string } }>("/api/assistant/sessions/:id/cancel", async (request, reply) => {
    const s = sessions.cancel(request.params.id);
    return s ? s : reply.code(404).send({ error: "not_found", message: "No such assistant session" });
  });

  // ---- called by the MCP server ----
  app.get<{ Params: { id: string } }>("/api/assistant/sessions/:id/context", async (request, reply) => {
    const ctx = sessions.context(request.params.id, token(request.headers["x-rakit-token"]));
    if (!ctx) return reply.code(403).send({ error: "forbidden", message: "Bad session or token" });
    sessions.addActivity(request.params.id, "Read the project");
    return { ...ctx, materialCatalog: MATERIAL_CATALOG };
  });

  app.post<{ Params: { id: string }; Body: { sketch?: string } }>("/api/assistant/sessions/:id/check", async (request, reply) => {
    const id = request.params.id;
    if (!sessions.authorised(id, token(request.headers["x-rakit-token"]))) return reply.code(403).send({ error: "forbidden", message: "Bad session or token" });
    const sketch = request.body?.sketch;
    if (typeof sketch !== "string" || !sketch.trim()) return reply.code(400).send({ error: "bad_request", message: "Expected { sketch }" });
    const r = await compiler.compile({ files: { "sketch.ino": sketch } });
    const errors = r.diagnostics.filter((d) => d.severity === "error").length;
    sessions.addActivity(id, r.ok ? "Checked the sketch: compiles" : `Checked the sketch: ${errors || "some"} error(s)`);
    return { ok: r.ok, diagnostics: r.diagnostics.slice(0, 30) };
  });

  app.post<{ Params: { id: string } }>("/api/assistant/sessions/:id/proposals", async (request, reply) => {
    const id = request.params.id;
    if (!sessions.authorised(id, token(request.headers["x-rakit-token"]))) return reply.code(403).send({ error: "forbidden", message: "Bad session or token" });
    try {
      const p = sessions.addProposal(id, request.body);
      sessions.addActivity(id, `Proposed a ${p.domain} change`);
      return reply.code(201).send({ id: p.id });
    } catch (err) {
      const message = err instanceof ZodError ? err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : (err as Error).message;
      return reply.code(400).send({ error: "invalid_proposal", message });
    }
  });

  return sessions;
}
