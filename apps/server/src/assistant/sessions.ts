// [Diubah oleh Codex - 2026-11-30] Validasi jenis part untuk binding dan terangkan parameter fisika kepada asisten.
// [Diubah oleh Codex - 2026-11-29] Menginstruksikan asisten memakai materialCatalog dan mode massa SceneDoc
// One assistant request = one session: a local agent CLI runs with the Rakit MCP server attached,
// reads the context the browser shared, and records proposals here. The browser polls the session.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
// [Diubah oleh Codex - 2026-11-29] Validasi model dan siklus proses agent, termasuk ACP.
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bindingOption, type AssistantAskRequest, type AssistantContext, type AssistantProposal, type AssistantSessionState } from "@rakit/shared";
import { PROVIDERS, type LaunchSpec, type McpLaunch } from "./providers.js";
import { proposalBody } from "./schemas.js";

export const ASSISTANT_TIMEOUT_MS = 5 * 60_000;
const MAX_OUTPUT = 2 * 1024 * 1024;
const KEEP_SESSIONS = 20;

export const SYSTEM_PROMPT = `You are the assistant inside Thinkcraft, a local Arduino Uno + 3D simulator. A project has a sketch (sketch.ino), a circuit (parts wired to Uno pins) and a 3D scene (millimetres, Z-up) linked to the circuit by bindings.
Rules:
- Start by calling get_project to see what the user shared (code, circuit, scene, serial log, part catalog, materialCatalog).
- You cannot edit anything yourself. To change the project call propose_sketch (the complete new file), propose_circuit (ops) or propose_world (ops). Each call becomes one card the user can Apply or Reject. Make at most one proposal per domain unless the user asks for alternatives.
- Before proposing a sketch, call check_sketch with it and fix any compile error first.
- Only use part kinds, pin names and binding mappings from the catalog. Uno pins: D0-D13 (PWM on 3, 5, 6, 9, 10, 11), A0-A5, 5V, 3V3, GND. D0/D1 carry Serial.
- Use binding parameters from the catalog and use conveyorSpeed only on a belt conveyor. For reed or Hall switches, set physics.magnet on the source object.
- To apply a physical material preset to an older scene object, set material from materialCatalog and physics.massLocked to false for density-based mass or true with a supplied massKg.
- If the user only asks a question, answer it without proposals.
- Reply briefly (a few sentences) in the user's language. Do not paste the whole sketch into the reply; the card shows the diff.`;

interface Session {
  state: AssistantSessionState;
  token: string;
  context: AssistantContext;
  child?: ChildProcess;
  workDir: string;
  timer?: NodeJS.Timeout;
}

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
// [Diubah oleh Claude - 2026-11-29] The desktop package runs a prebuilt bundle (apps/server/dist/*.mjs) instead of tsx:
// there the MCP server is the sibling bundle mcp-server.mjs, started directly by the same runtime.
const bundled = import.meta.url.endsWith(".mjs");
function mcpServerArgs(): string[] {
  return bundled ? [join(here, "mcp-server.mjs")] : [require.resolve("tsx/cli"), join(here, "..", "mcp-server.ts")];
}

export class InvalidAssistantModel extends Error {}

export class AssistantSessions {
  private sessions = new Map<string, Session>();

  constructor(private readonly opts: { baseUrl: () => string; timeoutMs?: number }) {}

  running(): AssistantSessionState | undefined {
    return [...this.sessions.values()].find((s) => s.state.status === "running")?.state;
  }

  get(id: string): AssistantSessionState | undefined {
    return this.sessions.get(id)?.state;
  }

  /** For the MCP server: the context, only with the session's token. */
  context(id: string, token: string | undefined): AssistantContext | undefined {
    const s = this.sessions.get(id);
    return s?.state.status === "running" && token === s.token ? s.context : undefined;
  }

  authorised(id: string, token: string | undefined): boolean {
    const s = this.sessions.get(id);
    return !!s && s.token === token && s.state.status === "running";
  }

  addProposal(id: string, body: unknown): AssistantProposal {
    const s = this.sessions.get(id);
    if (!s) throw new Error("No such session");
    const parsed = proposalBody.parse(body);
    if (parsed.domain === "world") {
      for (const op of parsed.ops) {
        if (op.op !== "addBinding") continue;
        const kind = s.context.parts?.find((part) => part.id === op.partId)?.kind;
        if (kind && !bindingOption(kind, op.mapping)) throw new Error(op.mapping + " is not available for " + kind);
      }
    }
    const proposal = { ...parsed, id: `p${s.state.proposals.length + 1}` } as AssistantProposal;
    s.state.proposals.push(proposal);
    return proposal;
  }

  addActivity(id: string, text: string): void {
    const s = this.sessions.get(id);
    if (s && s.state.activity.length < 100) s.state.activity.push(text.slice(0, 200));
  }

  async start(req: AssistantAskRequest): Promise<AssistantSessionState> {
    if (this.running()) throw new Error("Another assistant request is still running");
    const adapter = Object.hasOwn(PROVIDERS, req.provider) ? PROVIDERS[req.provider] : undefined;
    const info = await adapter?.info();
    if (!adapter || !info?.available) throw new Error(`Assistant provider "${req.provider}" is not available`);
    const model = req.model ?? info.defaultModel;
    if (!info.models.some((option) => option.id === model)) {
      throw new InvalidAssistantModel(`Model "${model}" is not available for ${info.label}`);
    }
    // A second request can start while the provider loads its model catalog.
    if (this.running()) throw new Error("Another assistant request is still running");

    const id = randomUUID();
    const token = randomUUID();
    const workDir = mkdtempSync(join(tmpdir(), "rakit-assistant-"));
    const mcp: McpLaunch = {
      command: process.execPath,
      args: mcpServerArgs(),
      env: {
        RAKIT_ASSISTANT_URL: this.opts.baseUrl(), RAKIT_ASSISTANT_SESSION: id, RAKIT_ASSISTANT_TOKEN: token,
        // Inside the desktop app process.execPath is "Thinkcraft.exe": it must run as plain Node for the MCP server.
        ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
      },
    };
    const mcpConfigPath = join(workDir, "mcp.json");

    const state: AssistantSessionState = { id, provider: req.provider, model, status: "running", proposals: [], activity: [], startedAt: Date.now() };
    const session: Session = { state, token, context: req.context, workDir };
    this.sessions.set(id, session);
    this.prune();

    let spec: LaunchSpec;
    try {
      if (req.provider === "claude") {
        writeFileSync(mcpConfigPath, JSON.stringify({ mcpServers: { rakit: { type: "stdio", ...mcp } } }));
      }
      spec = adapter.launch({ prompt: buildPrompt(req), system: SYSTEM_PROMPT, model, mcp, workDir, mcpConfigPath });
    } catch (err) {
      this.finish(session, "error", undefined, String((err as Error).message ?? err));
      return state;
    }

    let stdout = "";
    let stderr = "";
    const child = spawn(spec.command, spec.args, {
      cwd: workDir,
      env: { ...process.env, ...(req.provider === "mock" ? mcp.env : {}) },
      stdio: "pipe",
      detached: process.platform !== "win32",
      windowsHide: true,
    });
    session.child = child;
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-MAX_OUTPUT); });
    child.on("error", (err) => this.finish(session, "error", undefined, `Could not start ${spec.command}: ${err.message}`));
    if (spec.exchange) {
      void spec.exchange(child).then((reply) => {
        this.finish(session, "done", reply);
      }, (err: Error) => {
        if (state.status !== "running") return;
        this.kill(session);
        this.finish(session, "error", undefined, err.message);
      });
    } else {
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
        if (stdout.length < MAX_OUTPUT) stdout += chunk.slice(0, MAX_OUTPUT - stdout.length);
      });
      child.on("close", (code) => {
        if (state.status !== "running") return;
        try {
          const replyText = spec.replyFile && existsSync(spec.replyFile) ? readFileSync(spec.replyFile, "utf8") : undefined;
          const reply = adapter.parseReply(stdout, replyText);
          if (code !== 0 && !reply) this.finish(session, "error", undefined, tail(stderr) || `Agent exited with code ${code}`);
          else this.finish(session, "done", reply);
        } catch (err) {
          this.finish(session, "error", undefined, String((err as Error).message ?? err));
        }
      });
      child.stdin.on("error", () => {});
      child.stdin.end(spec.stdin);
    }
    session.timer = setTimeout(() => {
      this.kill(session);
      this.finish(session, "error", undefined, `The agent did not finish within ${Math.round((this.opts.timeoutMs ?? ASSISTANT_TIMEOUT_MS) / 1000)} s`);
    }, this.opts.timeoutMs ?? ASSISTANT_TIMEOUT_MS);
    return state;
  }

  cancel(id: string): AssistantSessionState | undefined {
    const s = this.sessions.get(id);
    if (!s) return undefined;
    if (s.state.status === "running") {
      this.kill(s);
      this.finish(s, "cancelled");
    }
    return s.state;
  }

  dispose(): void {
    for (const s of this.sessions.values()) if (s.state.status === "running") { this.kill(s); this.finish(s, "cancelled"); }
  }

  private kill(s: Session): void {
    const pid = s.child?.pid;
    if (!pid || s.child?.exitCode !== null) return;
    if (process.platform === "win32") {
      const taskkill = spawn("taskkill.exe", ["/pid", String(pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
      taskkill.on("error", () => s.child?.kill());
      taskkill.on("exit", (code) => { if (code !== 0) s.child?.kill(); });
    } else {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        s.child.kill("SIGTERM");
      }
    }
  }

  private finish(s: Session, status: AssistantSessionState["status"], reply?: string, error?: string): void {
    if (s.state.status !== "running") return;
    s.state.status = status;
    if (reply !== undefined) s.state.reply = reply;
    if (error !== undefined) s.state.error = error;
    s.state.finishedAt = Date.now();
    if (s.timer) clearTimeout(s.timer);
    // Give a just-exited process a moment to release files before removing the scratch folder.
    setTimeout(() => {
      void rm(s.workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 }).catch(() => undefined);
    }, 2000).unref();
  }

  private prune(): void {
    const done = [...this.sessions.values()].filter((s) => s.state.status !== "running");
    while (this.sessions.size > KEEP_SESSIONS && done.length) this.sessions.delete(done.shift()!.state.id);
  }
}

function tail(s: string): string {
  return s.trim().split(/\r?\n/).slice(-6).join("\n").slice(-1500);
}

export function buildPrompt(req: AssistantAskRequest): string {
  const hist = (req.context.history ?? []).slice(-8);
  const lines = [`Project: ${req.context.projectName}`];
  if (hist.length) {
    lines.push("", "Conversation so far:");
    for (const h of hist) lines.push(`${h.role === "user" ? "User" : "Assistant"}: ${h.text.slice(0, 1500)}`);
  }
  lines.push("", "User request:", req.message);
  return lines.join("\n");
}
