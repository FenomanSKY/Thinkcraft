// [Diubah oleh Codex - 2026-11-29] Transport ACP Antigravity, konfigurasi Rakit per sesi, dan pelaporan batas kuota.
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { McpLaunch } from "./providers.js";

export const RAKIT_TOOLS = ["get_project", "check_sketch", "propose_sketch", "propose_circuit", "propose_world"];
const REPLY_LIMIT = 2 * 1024 * 1024;

export function configureAntigravity(workDir: string, system: string) {
  const workspace = join(workDir, "workspace");
  const geminiDir = join(workDir, "gemini");
  const settingsDir = join(geminiDir, "antigravity-cli");
  const agentDir = join(workspace, ".agents", "agents", "rakit-studio");
  mkdirSync(settingsDir, { recursive: true });
  mkdirSync(agentDir, { recursive: true });
  writeFileSync(join(agentDir, "agent.md"), [
    "---", "name: rakit-studio", "description: Thinkcraft project assistant",
    "mainAgent: true", "subagent: false", "commandExecutionPolicy: off",
    "excludeDefaultComponents: true",
    "mcpServers: " + JSON.stringify([{ name: "rakit", tools: Object.fromEntries(RAKIT_TOOLS.map((name) => [name, { eager: true }])) }]),
    "---", system, "",
  ].join("\n"));
  writeFileSync(join(settingsDir, "settings.json"), JSON.stringify({
    ...(process.env.GEMINI_API_KEY ? { modelProvider: "gemini" } : {}),
    agentMode: "",
    toolPermission: "request-review",
    enableTerminalSandbox: false,
    permissions: {
      allow: RAKIT_TOOLS.map((name) => `mcp(rakit/${name})`),
      deny: ["command(*)", "read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)"],
    },
  }));
  return {
    workspace,
    args: [
      "acp", "--gemini-dir", geminiDir, "--app-data-dir", "antigravity-cli",
      "--include-default-customizations=false", "--disable-telemetry",
      "--agent", "rakit-studio", "--log-file", join(workDir, "acp.log"),
    ],
  };
}

interface AcpMessage {
  id?: number | string;
  method?: string;
  params?: {
    sessionId?: string;
    options?: { kind?: string; optionId?: string }[];
    toolCall?: { kind?: string; name?: string };
    update?: { sessionUpdate?: string; content?: { type?: string; text?: string } };
  };
  result?: {
    protocolVersion?: number;
    sessionId?: string;
    models?: { availableModels?: { modelId?: string }[]; currentModelId?: string };

  };
  error?: { message?: string };
}

export async function askAntigravity(
  child: Pick<ChildProcessWithoutNullStreams, "stdin" | "stdout">,
  opts: { workspace: string; prompt: string; model: string; mcp: McpLaunch },
): Promise<string> {
  const lines = createInterface({ input: child.stdout });
  let nextId = 0;
  let reply = "";
  let sessionId: string | undefined;
  let closed = false;
  let pending: { id: number; resolve: (result: AcpMessage["result"]) => void; reject: (err: Error) => void } | undefined;

  const send = (data: Record<string, unknown>) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
  const disconnect = (err: Error) => {
    closed = true;
    pending?.reject(err);
    pending = undefined;
  };
  const request = (method: string, params: Record<string, unknown>) => new Promise<AcpMessage["result"]>((resolve, reject) => {
    if (closed) return reject(new Error("Antigravity closed the ACP connection"));
    const id = ++nextId;
    pending = { id, resolve, reject };
    send({ id, method, params });
  });
  const onStdinError = (err: Error) => disconnect(err);
  child.stdin.on("error", onStdinError);
  lines.once("close", () => disconnect(new Error("Antigravity closed the ACP connection")));
  lines.on("line", (line) => {
    if (closed || !line.trim()) return;
    try {
      const message = JSON.parse(line) as AcpMessage;
      if (message.method && message.id !== undefined) {
        if (message.method === "session/request_permission") {
          const call = message.params?.toolCall;
          const allowed = sessionId && message.params?.sessionId === sessionId && call?.kind === "other"
            && RAKIT_TOOLS.some((name) => call.name === `mcp_rakit_${name}`);
          const choice = message.params?.options?.find((option) => option.kind === (allowed ? "allow_once" : "reject_once") && option.optionId);
          send({ id: message.id, result: { outcome: choice
            ? { outcome: "selected", optionId: choice.optionId }
            : { outcome: "cancelled" } } });
        } else {
          send({ id: message.id, error: { code: -32601, message: "Client operation unavailable in Thinkcraft" } });
        }
      } else if (message.method === "session/update" && sessionId && message.params?.sessionId === sessionId) {
        const update = message.params.update;
        const content = update?.content;
        if (update?.sessionUpdate === "agent_message_chunk" && content?.type === "text" && typeof content.text === "string") {
          if (reply.length + content.text.length > REPLY_LIMIT) throw new Error("Antigravity reply exceeded the output limit");
          reply += content.text;
        }
      } else if (!message.method && pending && message.id === pending.id) {
        const call = pending;
        pending = undefined;
        if (message.error) call.reject(new Error(message.error.message ?? "Antigravity ACP request failed"));
        else call.resolve(message.result);
      }
    } catch (err) {
      disconnect(err instanceof Error ? err : new Error(String(err)));
    }
  });

  try {
    const { workspace, prompt, model, mcp } = opts;
    const init = await request("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    });
    if (init?.protocolVersion !== 1) throw new Error("Antigravity does not support ACP protocol version 1");
    const session = await request("session/new", {
      cwd: workspace,
      mcpServers: [{ name: "rakit", command: mcp.command, args: mcp.args, env: Object.entries(mcp.env).map(([name, value]) => ({ name, value })) }],
    });
    sessionId = session?.sessionId;
    if (!sessionId) throw new Error("Antigravity did not create an ACP session");
    if (session?.models?.availableModels && !session.models.availableModels.some((m) => m.modelId === model)) {
      throw new Error(`Antigravity model "${model}" is unavailable for this account`);
    }
    await request("session/set_model", { sessionId, modelId: model });
    await request("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text: prompt }],
    });
    const answer = reply.trim();
    // AGY 1.5.19 reports this quota failure as a message chunk followed by a successful RPC.
    if (/^⚠\uFE0F? Individual quota reached\./.test(answer)) throw new Error(answer);
    return answer;
  } finally {
    lines.close();
    child.stdin.end();
  }
}
