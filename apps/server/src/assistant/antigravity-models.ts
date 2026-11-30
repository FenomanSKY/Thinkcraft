// [Diubah oleh Codex - 2026-11-29] Katalog agy, batas 20 detik, dan cache per instalasi.
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssistantProviderInfo } from "@rakit/shared";

type Models = AssistantProviderInfo["models"];
export const DEFAULT_AGY_MODEL = "gemini-4-neon-high";
export const FALLBACK_AGY_MODELS: Models = [
  { id: DEFAULT_AGY_MODEL, label: "Gemini 4 Neon (High)" },
  { id: "gemini-4-carbon-high", label: "Gemini 4 Carbon (High)" },
  { id: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)" },
];

export function parseAntigravityModels(stdout: string): Models {
  const models = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const [rawId, rawLabel] = line.trim().split("\t", 2);
    const id = rawId?.trim();
    const label = rawLabel?.trim();
    if (id && label && /^[a-z0-9][a-z0-9._-]*$/i.test(id) && !/-low$/i.test(id) && !models.has(id)) {
      models.set(id, label);
    }
  }
  return Array.from(models, ([id, label]) => ({ id, label }));
}

const CACHE_MS = 10 * 60_000;
let cache: { command: string; until: number; models: Promise<Models> } | undefined;

export function antigravityModels(command: string): Promise<Models> {
  if (cache?.command !== command || Date.now() >= cache.until) {
    cache = { command, until: Number.POSITIVE_INFINITY, models: fetchModels(command) };
    const entry = cache;
    void entry.models.then(() => { entry.until = Date.now() + CACHE_MS; });
  }
  return cache.models;
}

async function fetchModels(command: string): Promise<Models> {
  let scratch: string | undefined;
  try {
    scratch = await mkdtemp(join(tmpdir(), "rakit-agy-models-"));
    // agy models has no config flag. Give that subprocess a private config location too.
    const root = scratch;
    const settingsDir = join(root, ".gemini", "antigravity-cli");
    await mkdir(settingsDir, { recursive: true });
    await writeFile(join(settingsDir, "settings.json"), JSON.stringify({
      ...(process.env.GEMINI_API_KEY ? { modelProvider: "gemini" } : {}),
      enableTelemetry: false,
    }));
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(command, ["models"], {
        cwd: root,
        env: { ...process.env, ...(process.platform === "win32" ? { USERPROFILE: root } : { HOME: root }) },
        timeout: 20_000,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      }, (err, output) => err ? reject(err) : resolve(output));
    });
    const models = parseAntigravityModels(stdout);
    return models.length ? models : FALLBACK_AGY_MODELS;
  } catch {
    return FALLBACK_AGY_MODELS;
  } finally {
    if (scratch) void rm(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 }).catch(() => undefined);
  }
}
