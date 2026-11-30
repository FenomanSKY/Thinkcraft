// Assistant pipeline: session → agent (mock) → Rakit MCP server (stdio) → HTTP → proposals.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
// [Diubah oleh Codex - 2026-11-29] Kontrak model, katalog Antigravity, dan regresi kuota ACP.
import type { AssistantProviderInfo, AssistantSessionState } from "@rakit/shared";
import { createServer } from "../src/index.js";
import { ArduinoCompiler } from "../src/compiler.js";
import { parseAntigravityModels } from "../src/assistant/antigravity-models.js";
import { askAntigravity } from "../src/assistant/antigravity.js";

process.env.RAKIT_ASSISTANT_MOCK = "1";

/** Compiler stand-in: no arduino-cli needed for these tests. */
class FakeCompiler extends ArduinoCompiler {
  override async compile(req: { files: Record<string, string> }) {
    const ok = !req.files["sketch.ino"]!.includes("SYNTAX ERROR");
    return { ok, diagnostics: ok ? [] : [{ file: "sketch.ino", line: 1, column: 1, severity: "error" as const, message: "boom" }], log: "", durationMs: 1 };
  }
}

let app: FastifyInstance;
let base = "";
const context = {
  projectName: "Test",
  include: { code: true, circuit: true, scene: true, serial: false },
  sketch: "void setup() {\n}\nvoid loop() {}\n",
  parts: [{ id: "uno", kind: "arduino-uno", pins: {}, props: {} }],
};

async function ask(message: string, model?: string): Promise<AssistantSessionState> {
  const res = await fetch(`${base}/api/assistant/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider: "mock", model, message, context }),
  });
  expect(res.status).toBe(201);
  let s = (await res.json()) as AssistantSessionState;
  for (let i = 0; i < 300 && s.status === "running"; i++) {
    await new Promise((r) => setTimeout(r, 100));
    s = (await (await fetch(`${base}/api/assistant/sessions/${s.id}`)).json()) as AssistantSessionState;
  }
  return s;
}

beforeAll(async () => {
  ({ app } = await createServer({ compiler: new FakeCompiler() }));
  await app.listen({ host: "127.0.0.1", port: 0 });
  const a = app.server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
afterAll(async () => {
  await app.close();
});

describe("assistant", () => {
  it("lists providers (mock only when enabled)", async () => {
    const { providers } = (await (await fetch(`${base}/api/assistant/providers`)).json()) as { providers: AssistantProviderInfo[] };
    expect(providers.map((p) => p.id)).toEqual(expect.arrayContaining(["claude", "codex", "antigravity", "mock"]));
    expect(providers.find((p) => p.id === "mock")!.available).toBe(true);
    expect(providers.find((p) => p.id === "antigravity")!.models.every((m) => !m.id.endsWith("-low"))).toBe(true);
    for (const provider of providers) expect(provider.models.map((m) => m.id)).toContain(provider.defaultModel);
  }, 30_000);

  it("an agent reads the project through MCP and records validated proposals", async () => {
    const s = await ask("add an LED and recolour the arm", "mock-brief");
    expect(s.model).toBe("mock-brief");
    expect(s.error).toBeUndefined();
    expect(s.status).toBe("done");
    expect(s.reply).toContain("I read 1 parts.");
    expect(s.reply).toContain("Compiles without errors");
    expect(s.proposals.map((p) => p.domain)).toEqual(["sketch", "circuit", "world"]);
    const sketch = s.proposals[0]!;
    expect(sketch.domain === "sketch" && sketch.sketch.includes("pinMode(PIN_LED_AI, OUTPUT)")).toBe(true);
    expect(s.activity).toEqual(expect.arrayContaining(["Read the project", "Checked the sketch: compiles", "Proposed a circuit change"]));
  }, 60_000);

  it("rejects invalid proposals and MCP calls without the session token", async () => {
    const s = await ask("make an invalid proposal");
    expect(s.model).toBe("default");
    expect(s.status).toBe("done");
    expect(s.proposals).toHaveLength(0);
    expect(s.reply).toMatch(/Invalid proposal answered: .*(error|Error|invalid)/i);
    const forged = await fetch(`${base}/api/assistant/sessions/${s.id}/context`);
    expect(forged.status).toBe(403);
  }, 60_000);

  it("rejects arbitrary models before launching an agent", async () => {
    const res = await fetch(`${base}/api/assistant/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "mock", model: "gemini-4-neon-high", message: "hi", context }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_model" });
  });

  it("parses the agy model table and drops low-effort entries", () => {
    expect(parseAntigravityModels("gemini-4-neon-high\tGemini 4 Neon (High)\r\ngemini-4-neon-low\tGemini 4 Neon (Low)\nstatus line")).toEqual([
      { id: "gemini-4-neon-high", label: "Gemini 4 Neon (High)" },
    ]);
  });

  it("reports an ACP quota warning as a failed ask", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const requests = createInterface({ input: stdin });
    const sessionId = "quota-test";
    const warning = "⚠ Individual quota reached. Resets in 1h.";
    const send = (message: object) => stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
    requests.on("line", (line) => {
      const { id, method } = JSON.parse(line);
      if (method === "initialize") return send({ id, result: { protocolVersion: 1 } });
      if (method === "session/new") return send({ id, result: { sessionId } });
      if (method === "session/prompt") {
        send({ method: "session/update", params: {
          sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: warning } },
        } });
      }
      send({ id, result: {} });
    });

    try {
      await expect(askAntigravity({ stdin, stdout }, {
        workspace: ".", prompt: "Read the project", model: "gemini-4-neon-high",
        mcp: { command: "node", args: [], env: {} },
      })).rejects.toThrow(warning);
    } finally {
      requests.close();
      stdout.end();
    }
  });

  it("refuses an unavailable provider", async () => {
    const res = await fetch(`${base}/api/assistant/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "gemini", message: "hi", context }),
    });
    expect(res.status).toBe(409);
  });
});
