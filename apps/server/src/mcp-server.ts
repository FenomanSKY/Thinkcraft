// Thinkcraft MCP server (stdio). Started by the assistant session for a local agent CLI; it talks
// back to the Rakit server over HTTP with the session's token. Tools only read the shared context,
// compile-check a sketch, or record proposals; nothing here edits the project.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { circuitProposal, sketchProposal, worldProposal } from "./assistant/schemas.js";

const BASE = process.env.RAKIT_ASSISTANT_URL ?? "http://127.0.0.1:5174";
const SESSION = process.env.RAKIT_ASSISTANT_SESSION ?? "";
const TOKEN = process.env.RAKIT_ASSISTANT_TOKEN ?? "";

async function call(path: string, body?: unknown): Promise<unknown> {
  const res = await fetch(`${BASE}/api/assistant/sessions/${encodeURIComponent(SESSION)}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-rakit-token": TOKEN, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { message?: string }).message ?? `Rakit server answered ${res.status}`);
  return data;
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (err: unknown) => ({ content: [{ type: "text" as const, text: `Error: ${(err as Error).message ?? err}` }], isError: true });

const server = new McpServer({ name: "rakit-studio", version: "0.1.0" });

server.registerTool(
  "get_project",
  {
    description:
      "Read the open Thinkcraft project as the user shared it: sketch (with compile diagnostics), circuit parts and their Uno pins, " +
      "bindings between parts and 3D objects, a compact 3D scene, the recent serial log, and the part catalog (pins + binding options).",
    inputSchema: {},
  },
  async () => {
    try {
      const ctx = await call("/context");
      return text(JSON.stringify(ctx));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "check_sketch",
  {
    description: "Compile a complete sketch.ino for the Arduino Uno with the project's toolchain. Returns ok or the compiler errors (line:column message).",
    inputSchema: { sketch: z.string().min(1).max(200_000) },
  },
  async ({ sketch }) => {
    try {
      const r = (await call("/check", { sketch })) as { ok: boolean; diagnostics: { line: number; column?: number; severity: string; message: string }[] };
      if (r.ok) return text("Compiles without errors.");
      return text("Compile failed:\n" + r.diagnostics.map((d) => `${d.line}:${d.column ?? 0} ${d.severity}: ${d.message}`).join("\n"));
    } catch (err) {
      return fail(err);
    }
  },
);

const recorded = "Proposal recorded. The user will review it and choose Apply or Reject; it is not applied yet.";

server.registerTool(
  "propose_sketch",
  { description: "Propose a new sketch.ino. Send the complete file. The user sees a diff card and decides.", inputSchema: sketchProposal.shape },
  async (args) => {
    try {
      await call("/proposals", { domain: "sketch", ...args });
      return text(recorded);
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "propose_circuit",
  {
    description:
      "Propose circuit changes as a list of ops: addPart {kind, id?}, removePart {id}, connect {part, pin, board}, disconnect {part, pin}, " +
      "setProp {part, key, value}. A new part's id defaults to its kind prefix + number (servo2); give an id if later ops refer to it.",
    inputSchema: circuitProposal.shape,
  },
  async (args) => {
    try {
      await call("/proposals", { domain: "circuit", ...args });
      return text(recorded);
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "propose_world",
  {
    description:
      "Propose 3D scene changes as ops: updateObject {id, patch: {name, position, rotationDeg, dimensions, color, material, physics}} " +
      "(mm, degrees, kg), addBinding {partId, objectId, mapping, params}, removeBinding {partId, objectId, mapping}.",
    inputSchema: worldProposal.shape,
  },
  async (args) => {
    try {
      await call("/proposals", { domain: "world", ...args });
      return text(recorded);
    } catch (err) {
      return fail(err);
    }
  },
);

await server.connect(new StdioServerTransport());
