// Local agent CLIs the assistant can drive. Each one runs with only the Rakit MCP tools (no shell,
// no file editing) in an empty scratch folder, so the only way it can change the project is by
// recording proposals that the user then applies in the browser.
// [Diubah oleh Codex - 2026-11-29] Katalog model provider, adapter Antigravity, dan konfigurasi Codex per sesi.
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AssistantProviderId, AssistantProviderInfo } from "@rakit/shared";
import { askAntigravity, configureAntigravity, RAKIT_TOOLS } from "./antigravity.js";
import { DEFAULT_AGY_MODEL, FALLBACK_AGY_MODELS, antigravityModels } from "./antigravity-models.js";

export interface LaunchSpec {
  command: string;
  args: string[];
  /** Prompt is written to stdin (avoids command-line length limits). */
  stdin?: string;
  exchange?: (child: ChildProcessWithoutNullStreams) => Promise<string>;
  /** Codex writes its final message to a file instead of stdout. */
  replyFile?: string;
}

export interface McpLaunch {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface ProviderAdapter {
  info(): AssistantProviderInfo | Promise<AssistantProviderInfo>;
  launch(opts: { prompt: string; system: string; model: string; mcp: McpLaunch; workDir: string; mcpConfigPath: string }): LaunchSpec;
  /** Extract the final answer from the process output. */
  parseReply(stdout: string, replyFileText?: string): string;
}

function findOnPath(names: string[]): string | null {
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const d of dirs) for (const n of names) {
    const p = join(d, n);
    if (existsSync(p)) return p;
  }
  return null;
}

const DEFAULT_MODEL = { id: "default", label: "Default" };
const CLAUDE_MODELS = [
  DEFAULT_MODEL,
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
];
const CODEX_MODELS = [
  DEFAULT_MODEL,
  { id: "gpt-6.2-astra", label: "GPT-6.2 Astra" },
  { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
];

const claude: ProviderAdapter = {
  info() {
    const exe = findOnPath(process.platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"]);
    return { id: "claude", label: "Claude Code", command: "claude", available: !!exe, models: CLAUDE_MODELS, defaultModel: DEFAULT_MODEL.id, note: exe ? undefined : "CLI not found on PATH" };
  },
  launch({ prompt, system, model, mcpConfigPath }) {
    const exe = findOnPath(process.platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"]) ?? "claude";
    return {
      command: exe,
      args: [
        "-p",
        "--output-format", "json",
        ...(model === DEFAULT_MODEL.id ? [] : ["--model", model]),
        "--no-session-persistence",
        "--mcp-config", mcpConfigPath,
        "--strict-mcp-config",
        "--tools", "",
        "--allowedTools", RAKIT_TOOLS.map((t) => `mcp__rakit__${t}`).join(","),
        // Skip the user's own settings/hooks: the scratch folder has none of its own.
        "--setting-sources", "project",
        "--system-prompt", system,
      ],
      stdin: prompt,
    };
  },
  parseReply(stdout) {
    try {
      const j = JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? "{}");
      if (j.is_error) throw new Error(String(j.result ?? "Claude Code reported an error"));
      return String(j.result ?? "");
    } catch (err) {
      if (err instanceof SyntaxError) return stdout.trim();
      throw err;
    }
  },
};

function codexEntry(): string | null {
  const cmd = findOnPath(process.platform === "win32" ? ["codex.cmd"] : ["codex"]);
  if (!cmd) return null;
  const js = join(dirname(cmd), "node_modules", "@openai", "codex", "bin", "codex.js");
  return existsSync(js) ? js : null;
}

const toml = (s: string) => JSON.stringify(s); // TOML basic strings share JSON escaping for our paths

const codex: ProviderAdapter = {
  info() {
    const js = codexEntry();
    return { id: "codex", label: "Codex", command: "codex", available: !!js, models: CODEX_MODELS, defaultModel: DEFAULT_MODEL.id, note: js ? "experimental" : "CLI not found on PATH" };
  },
  launch({ prompt, system, model, mcp, workDir }) {
    const js = codexEntry() ?? "codex.js";
    const replyFile = join(workDir, "reply.txt");
    const env = Object.entries(mcp.env).map(([k, v]) => `${k}=${toml(v)}`).join(",");
    return {
      command: process.execPath,
      args: [
        js, "exec",
        "--skip-git-repo-check",
        "--sandbox", "read-only",
        "--ignore-user-config",
        "--ephemeral",
        "--disable", "hooks",
        "--disable", "shell_tool",
        "--disable", "apps",
        "--disable", "plugins",
        "--disable", "browser_use",
        "--disable", "computer_use",
        "-c", 'web_search="disabled"',
        ...(model === DEFAULT_MODEL.id ? [] : ["-m", model]),
        "--output-last-message", replyFile,
        "-c", `mcp_servers.rakit.command=${toml(mcp.command)}`,
        "-c", `mcp_servers.rakit.args=[${mcp.args.map(toml).join(",")}]`,
        "-c", `mcp_servers.rakit.env={${env}}`,
        "-",
      ],
      stdin: `${system}\n\n${prompt}`,
      replyFile,
    };
  },
  parseReply(stdout, replyFileText) {
    return (replyFileText ?? stdout).trim();
  },
};

function agyEntry(): string | null {
  if (process.platform !== "win32") return findOnPath(["agy"]);
  const onPath = findOnPath(["agy.exe", "agy"]);
  if (onPath) return onPath;
  const localAppData = process.env.LOCALAPPDATA;
  const installed = localAppData && join(localAppData, "agy", "bin", "agy.exe");
  return installed && existsSync(installed) ? installed : null;
}

const antigravity: ProviderAdapter = {
  async info() {
    const exe = agyEntry();
    const models = exe ? await antigravityModels(exe) : FALLBACK_AGY_MODELS;
    return {
      id: "antigravity", label: "Antigravity", command: "agy", available: !!exe, models,
      defaultModel: models.some((model) => model.id === DEFAULT_AGY_MODEL) ? DEFAULT_AGY_MODEL : models[0]!.id,
      note: exe ? undefined : "CLI not found on PATH",
    };
  },
  launch({ prompt, system, model, mcp, workDir }) {
    const command = agyEntry();
    if (!command) throw new Error("Antigravity CLI not found");
    const { workspace, args } = configureAntigravity(workDir, system);
    return { command, args, exchange: (child) => askAntigravity(child, { workspace, prompt, model, mcp }) };
  },
  parseReply: (s) => s.trim(),
};

/** Test-only agent: drives the same MCP tools with fixed moves (RAKIT_ASSISTANT_MOCK=1). */
const mock: ProviderAdapter = {
  info() {
    return { id: "mock", label: "Mock agent (tests)", command: "node", available: process.env.RAKIT_ASSISTANT_MOCK === "1", models: [DEFAULT_MODEL, { id: "mock-brief", label: "Mock Brief" }], defaultModel: DEFAULT_MODEL.id };
  },
  launch({ prompt, mcp }) {
    // [Diubah oleh Claude - 2026-11-29] Bundled server (desktop package): run mock-agent.mjs directly, no tsx.
    const bundled = import.meta.url.endsWith(".mjs");
    const script = join(dirname(fileURLToPath(import.meta.url)), bundled ? "mock-agent.mjs" : "mock-agent.ts");
    return { command: mcp.command, args: bundled ? [script, JSON.stringify(mcp)] : [mcp.args[0]!, script, JSON.stringify(mcp)], stdin: prompt };
  },
  parseReply: (s) => s.trim(),
};

export const PROVIDERS: Record<AssistantProviderId, ProviderAdapter> = { claude, codex, antigravity, mock };

export async function listProviders(): Promise<AssistantProviderInfo[]> {
  return (await Promise.all(Object.values(PROVIDERS).map((adapter) => adapter.info())))
    .filter((p) => p.id !== "mock" || p.available);
}
