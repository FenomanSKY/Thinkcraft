// [Diubah oleh Codex - 2026-11-29] Mengaktifkan build web statis hanya saat launcher desktop menyediakan RAKIT_STATIC_DIR.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, DEFAULT_HOST, DEFAULT_PORT } from "./server.js";

export { createServer, DEFAULT_HOST, DEFAULT_PORT } from "./server.js";
export { ArduinoCompiler, DEFAULT_FQBN, DEFAULT_COMPILE_TIMEOUT_MS } from "./compiler.js";
export { ensureArduinoEnvironment, findArduinoCli } from "./arduino-env.js";
export { parseCompilerDiagnostics, parseMemoryUsage } from "./diagnostics.js";
export {
  ProjectStore,
  ProjectStoreError,
  assertSafeId,
  validateProjectFile,
  type CreateProjectRequest,
  type ProjectBundle,
  type ProjectStoreOptions,
  type ProjectSummary,
  type SaveProjectPayload,
  type SaveProjectResult,
  type TemplateSummary,
} from "./projects.js";

async function main(): Promise<void> {
  const port = Number(process.env.RAKIT_SERVER_PORT ?? process.env.PORT ?? DEFAULT_PORT);
  // Security: always bind strictly to loopback 127.0.0.1
  const host = DEFAULT_HOST;

  const rawStaticDir = process.env.RAKIT_STATIC_DIR?.trim();
  const staticDir = rawStaticDir && rawStaticDir !== "false" && rawStaticDir !== "0"
    ? path.resolve(rawStaticDir)
    : null;

  const { app } = await createServer({ logger: true, staticDir });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await app.listen({ host, port });
  console.log(`Thinkcraft server listening at http://${host}:${port}`);
}

const isMainModule =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isMainModule) {
  main().catch((err) => {
    console.error("Failed to start @rakit/server:", err);
    process.exit(1);
  });
}
