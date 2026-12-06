// [Diubah oleh Codex - 2026-11-29] Mengelola server lokal, build Vite, dan runtime terpaket beserta proses turunannya.
// [Diubah oleh Gemini - 2026-12-06] Tambah probeTimeoutMs dan timeout cold-start lebih panjang untuk /api/health pada runtime terpaket.

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { preparePackagedEnvironment } from "./arduino-data.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_API_PORT = 5174;
export const DEFAULT_WEB_PORT = 5173;

const MIME_TYPES = {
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

export function resolveRepoRoot() {
  if (process.env.RAKIT_REPO_ROOT) {
    return path.resolve(process.env.RAKIT_REPO_ROOT);
  }
  const candidate = path.resolve(__dirname, "..", "..", "..");
  if (existsSync(path.join(candidate, "apps", "server", "package.json"))) {
    return candidate;
  }
  // Support unpacked Electron builds where app files live under resources/app
  if (process.resourcesPath) {
    const packedRoot = path.join(process.resourcesPath, "rakit-root");
    if (existsSync(path.join(packedRoot, "apps", "server", "package.json"))) {
      return packedRoot;
    }
  }
  return candidate;
}

/**
 * Locate the Node.js executable for spawning local workspace servers without
 * opening a console window on Windows. Falls back to Electron in Node mode.
 */
export function resolveNodeCommand() {
  if (process.env.RAKIT_NODE_EXE && existsSync(process.env.RAKIT_NODE_EXE)) {
    return { command: process.env.RAKIT_NODE_EXE, extraEnv: {} };
  }

  const exeName = process.platform === "win32" ? "node.exe" : "node";
  const pathDirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    const candidate = path.join(dir, exeName);
    if (existsSync(candidate)) {
      return { command: candidate, extraEnv: {} };
    }
  }

  if (process.platform === "win32" && process.env.ProgramFiles) {
    const pfNode = path.join(process.env.ProgramFiles, "nodejs", "node.exe");
    if (existsSync(pfNode)) {
      return { command: pfNode, extraEnv: {} };
    }
  }

  return {
    command: process.execPath,
    extraEnv: { ELECTRON_RUN_AS_NODE: "1" },
  };
}

/**
 * Probe an HTTP endpoint on loopback with an explicit timeout.
 */
export function probeHttp(urlString, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = http.get(urlString, { timeout: timeoutMs }, (res) => {
      const chunks = [];
      let total = 0;
      res.on("data", (chunk) => {
        if (total < 16_384) {
          chunks.push(chunk);
          total += chunk.length;
        }
      });
      res.on("end", () => {
        finish({
          ok: (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 400,
          statusCode: res.statusCode ?? 0,
          contentType: String(res.headers["content-type"] ?? ""),
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });

    req.on("timeout", () => {
      req.destroy();
      finish({ ok: false, statusCode: 0, contentType: "", body: "" });
    });

    req.on("error", () => {
      finish({ ok: false, statusCode: 0, contentType: "", body: "" });
    });
  });
}

function isRakitHealthResponse(res) {
  if (!res.ok || res.statusCode !== 200) return false;
  try {
    const data = JSON.parse(res.body);
    return typeof data === "object" && data !== null && "arduinoCli" in data;
  } catch {
    return false;
  }
}

function isHtmlResponse(res) {
  return res.ok && res.statusCode === 200 &&
    res.contentType.toLowerCase().includes("text/html") &&
    res.body.includes("<title>Thinkcraft</title>");

}

/**
 * Kill a child process and its entire descendant tree synchronously so no
 * orphaned node/tsx/vite processes remain after the desktop window closes.
 */
export function killProcessTree(child) {
  if (!child || !child.pid || child.exitCode !== null) return;
  const pid = child.pid;
  if (process.platform === "win32") {
    try {
      const result = spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
        timeout: 5000,
      });
      if (result.status !== 0) child.kill("SIGKILL");
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        // Already exited.
      }
    }
    return;
  }

  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // Already exited.
    }
  }
}

function spawnHiddenNode(args, { cwd, env, label, onLog, embeddedNode = false }) {
  const { command, extraEnv } = embeddedNode
    ? { command: process.execPath, extraEnv: { ELECTRON_RUN_AS_NODE: "1" } }
    : resolveNodeCommand();
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...extraEnv, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    shell: false,
    detached: process.platform !== "win32",
  });

  const tail = [];
  const pushLines = (chunk) => {
    const text = String(chunk);
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      tail.push(line);
      if (tail.length > 40) tail.shift();
      if (onLog) onLog(`[${label}] ${line}`);
    }
  };

  let spawnError;
  child.on("error", (err) => { spawnError = err; });
  child.stdout?.on("data", pushLines);
  child.stderr?.on("data", pushLines);

  return { child, getSpawnError: () => spawnError, getTail: () => tail.join("\n") };
}

export async function waitForEndpoint(urlString, predicate, { timeoutMs = 30_000, probeTimeoutMs = 1500, child, getSpawnError, getTail, label, signal }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    const spawnError = getSpawnError?.();
    if (spawnError) throw spawnError;
    if (child && (child.exitCode !== null || child.signalCode !== null)) {
      const detail = getTail?.() || String(child.exitCode ?? child.signalCode);
      throw new Error(label + " exited before becoming ready:\n" + detail);
    }
    const remainingMs = Math.max(250, deadline - Date.now());
    const res = await probeHttp(urlString, Math.min(probeTimeoutMs, remainingMs));
    signal?.throwIfAborted();
    if (predicate(res)) return res;
    await new Promise((r) => setTimeout(r, 150));
  }
  const detail = getTail?.() ? `\nLast output:\n${getTail()}` : "";
  throw new Error(`Timed out waiting for ${label} at ${urlString}${detail}`);
}

function changedSince(target, timestamp) {
  if (!existsSync(target)) return false;
  const stat = statSync(target);
  if (!stat.isDirectory()) return stat.mtimeMs > timestamp;
  return readdirSync(target, { withFileTypes: true }).some((entry) =>
    !entry.isSymbolicLink() && changedSince(path.join(target, entry.name), timestamp),
  );
}

async function ensureWebDistBuilt(repoRoot, { distDir, rebuild, onLog, ownedChildren }) {
  const webDir = path.join(repoRoot, "apps", "web");
  const indexHtml = path.join(distDir, "index.html");
  if (!rebuild && existsSync(indexHtml)) {
    const buildTime = statSync(indexHtml).mtimeMs;
    const inputs = [
      "package-lock.json",
      "apps/web/index.html",
      "apps/web/public",
      "apps/web/src",
      "apps/web/vite.config.ts",
      "packages/shared/src",
      "packages/sim-core/src",
      "packages/world3d/src",
    ];
    if (!inputs.some((input) => changedSince(path.join(repoRoot, input), buildTime))) return;
  }

  const viteBin = path.join(repoRoot, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(viteBin)) throw new Error('Vite is missing. Run "npm install" first.');
  onLog?.("[desktop] Building @rakit/web production bundle");
  const { child, getTail } = spawnHiddenNode([viteBin, "build", "--outDir", distDir], {
    cwd: webDir,
    env: {},
    label: "web-build",
    onLog,
  });
  ownedChildren.push(child);
  try {
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error("Web build failed:\n" + getTail()));
      });
    });
  } finally {
    if (ownedChildren.includes(child)) ownedChildren.splice(ownedChildren.indexOf(child), 1);
  }
  if (!existsSync(indexHtml)) throw new Error("Web build did not produce index.html.");
}

/**
 * Lightweight in-process fallback server (127.0.0.1:0) that serves `apps/web/dist`
 * and reverse-proxies `/api/*` to a pre-existing Rakit server that does not yet
 * serve static assets directly. Keeps `/api/*` same-origin with zero CORS change.
 */
export async function startFallbackStaticProxy({ distDir, apiPort }) {
  const rootDir = realpathSync(distDir);
  const indexHtml = path.join(rootDir, "index.html");

  const server = http.createServer((req, res) => {
    const reqUrl = req.url ?? "/";
    const qIdx = reqUrl.indexOf("?");
    const rawPath = qIdx >= 0 ? reqUrl.slice(0, qIdx) : reqUrl;

    if (rawPath === "/api" || rawPath.startsWith("/api/")) {
      const proxyReq = http.request(
        {
          hostname: "127.0.0.1",
          port: apiPort,
          path: reqUrl,
          method: req.method,
          headers: {
            ...req.headers,
            host: `127.0.0.1:${apiPort}`,
          },
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
          proxyRes.on("error", () => res.destroy());
          proxyRes.pipe(res);
        },
      );
      proxyReq.on("error", (err) => {
        if (!res.headersSent) {
          res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
        }
        res.end(JSON.stringify({ error: "API_PROXY_ERROR", message: err.message }));
      });
      res.on("close", () => proxyReq.destroy());
      req.pipe(proxyReq);
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "content-type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      res.end("Bad Request");
      return;
    }

    if (decodedPath.includes("\0")) {
      res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      res.end("Bad Request");
      return;
    }

    const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
    const candidate = path.resolve(rootDir, relativePath);
    if (candidate !== rootDir && !candidate.startsWith(rootDir + path.sep)) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    let targetFile = null;
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        targetFile = candidate;
      } else if (!path.extname(relativePath) && existsSync(indexHtml)) {
        targetFile = indexHtml;
      }
    } catch {
      targetFile = null;
    }

    if (!targetFile) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    try {
      targetFile = realpathSync(targetFile);
      if (!targetFile.startsWith(rootDir + path.sep)) {
        res.writeHead(403).end("Forbidden");
        return;
      }
    } catch {
      res.writeHead(404).end("Not Found");
      return;
    }
    const ext = path.extname(targetFile).toLowerCase();
    const mime = MIME_TYPES[ext] ?? "application/octet-stream";
    const cacheControl =
      targetFile === indexHtml ? "no-cache" : relativePath.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    res.writeHead(200, {
      "content-type": mime,
      "cache-control": cacheControl,
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    const stream = createReadStream(targetFile);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    origin: `http://127.0.0.1:${port}`,
    url: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

/**
 * Ensure the Rakit local backend (and Vite dev server in `--dev` mode) is up.
 * Reuses any already-running Rakit server on `apiPort`; only tracks and kills
 * processes spawned by this desktop app instance.
 */
export async function startServices({
  repoRoot = resolveRepoRoot(),
  isDev = false,
  apiPort = DEFAULT_API_PORT,
  webPort = DEFAULT_WEB_PORT,
  distDir = path.join(repoRoot, "apps", "web", "dist"),
  rebuild = false,
  packagedUserData,
  signal,
  onLog,
} = {}) {
  const ownedChildren = [];
  let fallbackServer = null;
  let cleanedUp = false;

  const stop = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    signal?.removeEventListener("abort", stop);
    if (fallbackServer) {
      void fallbackServer.close().catch(() => {});
      fallbackServer = null;
    }
    for (const child of ownedChildren) {
      killProcessTree(child);
    }
    ownedChildren.length = 0;
  };

  signal?.throwIfAborted();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    if (packagedUserData) {
      if (!existsSync(path.join(distDir, "index.html"))) {
        throw new Error("The packaged web build is missing.");
      }
    } else if (!isDev) {
      await ensureWebDistBuilt(repoRoot, { distDir, rebuild, onLog, ownedChildren });
    }
    signal?.throwIfAborted();

    const apiOrigin = `http://127.0.0.1:${apiPort}`;
    const healthUrl = `${apiOrigin}/api/health`;
    let reusedApi = false;
    let reusedWeb = false;
    let usedFallbackProxy = false;

    const existingApi = await probeHttp(healthUrl, 10_000);
    signal?.throwIfAborted();
    if (packagedUserData && existingApi.statusCode) {
      throw new Error(`The desktop API port ${apiPort} is in use. Choose another with --api-port.`);
    }
    if (isRakitHealthResponse(existingApi)) {
      reusedApi = true;
      onLog?.(`[desktop] Reusing running Rakit server at ${apiOrigin}`);
    } else {
      const serverDir = path.join(repoRoot, "apps", "server");
      // [Diubah oleh Claude - 2026-11-29] Packages ship a prebuilt bundle: no tsx/esbuild at runtime (faster start,
      // no extra esbuild.exe + conhost.exe). The source checkout still runs the TypeScript through tsx.
      const bundle = path.join(serverDir, "dist", "index.mjs");
      let serverArgs;
      if (existsSync(bundle)) {
        serverArgs = [bundle];
      } else {
        const tsxCli = path.join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
        if (!existsSync(tsxCli)) {
          throw new Error(`tsx binary not found at ${tsxCli}. Run "npm install" first.`);
        }
        serverArgs = ["--import", "tsx", "src/index.ts"];
      }
      const packagedEnv = packagedUserData
        ? await preparePackagedEnvironment(repoRoot, packagedUserData)
        : {};
      signal?.throwIfAborted();
      const env = {
        ...packagedEnv,
        RAKIT_SERVER_PORT: String(apiPort),
        RAKIT_STATIC_DIR: isDev ? "false" : distDir,
      };
      onLog?.(`[desktop] Starting @rakit/server on ${apiOrigin}`);
      const spawned = spawnHiddenNode(serverArgs, {
        cwd: serverDir,
        env,
        label: "server",
        onLog,
        embeddedNode: Boolean(packagedUserData && process.versions.electron),
      });
      ownedChildren.push(spawned.child);
      await waitForEndpoint(healthUrl, isRakitHealthResponse, {
        timeoutMs: packagedUserData ? 120_000 : 60_000,
        probeTimeoutMs: 25_000,
        ...spawned,
        signal,
        label: "@rakit/server",
      });
    }

    if (isDev) {
      const webOrigin = `http://127.0.0.1:${webPort}`;
      const webUrl = `${webOrigin}/`;
      const webHealthUrl = webOrigin + "/api/health";
      const [existingWeb, existingWebApi] = await Promise.all([
        probeHttp(webUrl, 1200),
        probeHttp(webHealthUrl, 1200),
      ]);
      signal?.throwIfAborted();
      if (isHtmlResponse(existingWeb) && isRakitHealthResponse(existingWebApi) && apiPort === DEFAULT_API_PORT) {
        reusedWeb = true;
        onLog?.(`[desktop] Reusing running Vite dev server at ${webOrigin}`);
      } else {
        const viteBin = path.join(repoRoot, "node_modules", "vite", "bin", "vite.js");
        if (!existsSync(viteBin)) {
          throw new Error(`Vite binary not found at ${viteBin}. Run "npm install" first.`);
        }
        const webDir = path.join(repoRoot, "apps", "web");
        onLog?.(`[desktop] Starting @rakit/web Vite dev server on ${webOrigin}`);
        const spawned = spawnHiddenNode(
          [viteBin, "--config", path.join(__dirname, "vite.config.mjs"), "--port", String(webPort)],
          {
            cwd: webDir,
            env: {
              RAKIT_SERVER_PORT: String(apiPort),
            },
            label: "web",
            onLog,
          },
        );
        ownedChildren.push(spawned.child);
        await waitForEndpoint(webUrl, isHtmlResponse, {
          timeoutMs: 45_000,
          ...spawned,
          signal,
          label: "@rakit/web (Vite)",
        });
        await waitForEndpoint(webHealthUrl, isRakitHealthResponse, {
          probeTimeoutMs: 10_000,
          ...spawned,
          signal,
          label: "@rakit/web API proxy",
        });
      }

      return {
        appUrl: webUrl,
        allowedOrigin: webOrigin,
        apiUrl: apiOrigin,
        reusedApi,
        reusedWeb,
        usedFallbackProxy,
        ownedPids: ownedChildren.map((c) => c.pid).filter(Boolean),
        stop,
      };
    }

    const rootProbe = await probeHttp(`${apiOrigin}/`, 1500);
    signal?.throwIfAborted();
    if (isHtmlResponse(rootProbe)) {
      return {
        appUrl: `${apiOrigin}/`,
        allowedOrigin: apiOrigin,
        apiUrl: apiOrigin,
        reusedApi,
        reusedWeb,
        usedFallbackProxy,
        ownedPids: ownedChildren.map((c) => c.pid).filter(Boolean),
        stop,
      };
    }

    // Fallback when reusing an older server process that does not serve static dist yet.
    onLog?.(`[desktop] ${apiOrigin}/ did not serve HTML; starting in-process static+proxy server`);
    fallbackServer = await startFallbackStaticProxy({ distDir, apiPort });
    if (signal?.aborted) {
      await fallbackServer.close();
      signal.throwIfAborted();
    }
    usedFallbackProxy = true;

    return {
      appUrl: fallbackServer.url,
      allowedOrigin: fallbackServer.origin,
      apiUrl: apiOrigin,
      reusedApi,
      reusedWeb,
      usedFallbackProxy,
      ownedPids: ownedChildren.map((c) => c.pid).filter(Boolean),
      stop,
    };
  } catch (err) {
    stop();
    throw err;
  }
}
