import type { CompileRequest, CompileResult } from "@rakit/shared";

export interface ServerHealth {
  ok: boolean;
  status: string;
  arduinoCli?: { found: boolean; path?: string; version?: string };
  cores?: { avrUnoInstalled: boolean; avrVersion?: string };
  libraries?: Record<string, boolean>;
}

export async function compileSketch(req: CompileRequest, signal?: AbortSignal): Promise<CompileResult> {
  const t0 = performance.now();
  try {
    const res = await fetch("/api/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fqbn: "arduino:avr:uno", ...req }),
      signal,
    });
    const body = (await res.json()) as CompileResult;
    return body;
  } catch (err) {
    return {
      ok: false,
      diagnostics: [],
      log: `Cannot reach the local compile server (apps/server on 127.0.0.1:5174).\n${String(err)}`,
      durationMs: performance.now() - t0,
    };
  }
}

export async function fetchHealth(): Promise<ServerHealth | null> {
  try {
    const res = await fetch("/api/health");
    return (await res.json()) as ServerHealth;
  } catch {
    return null;
  }
}
