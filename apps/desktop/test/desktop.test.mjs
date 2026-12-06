// [Diubah oleh Codex - 2026-11-29] Menguji pemulihan geometri, aset build, dan proxy API pada loopback.
// [Diubah oleh Gemini - 2026-12-06] Tambah uji regresi waitForEndpoint untuk /api/health lambat (cold-start) dan resolusi path absolut preparePackagedEnvironment.

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";
import { loadWindowState, resolveWindowBounds, saveWindowState } from "../src/window-state.mjs";
import { preparePackagedEnvironment } from "../src/arduino-data.mjs";
import { probeHttp, startFallbackStaticProxy, waitForEndpoint } from "../src/server-manager.mjs";

const testRoot = fileURLToPath(new URL("../../../tmp/orca/", import.meta.url));
mkdirSync(testRoot, { recursive: true });

test("window-state clamps bounds to workArea and recenters off-screen positions", () => {
  const work = { x: 0, y: 0, width: 1280, height: 680 };
  const displays = [{ workArea: work }];

  // Default 1440x900 clamps cleanly to 1280x680 on a 1080p@150% screen
  const def = resolveWindowBounds(null, displays, work);
  assert.equal(def.width, 1280);
  assert.equal(def.height, 680);
  assert.equal(def.x, 0);
  assert.equal(def.y, 0);
  assert.equal(def.isMaximized, false);

  // Off-screen saved coordinates (e.g. unplugged secondary monitor) recenter on primary
  const off = resolveWindowBounds({ x: 3500, y: 200, width: 1200, height: 660, isMaximized: true }, displays, work);
  assert.equal(off.x, 40);
  assert.equal(off.y, 10);
  assert.equal(off.width, 1200);
  assert.equal(off.height, 660);
  assert.equal(off.isMaximized, true);

  // Visible saved coordinates are preserved
  const vis = resolveWindowBounds({ x: 30, y: 20, width: 1150, height: 650, isMaximized: false }, displays, work);
  assert.equal(vis.x, 30);
  assert.equal(vis.y, 20);
  assert.equal(vis.width, 1150);
  assert.equal(vis.height, 650);
});

test("window-state saves and reloads atomically from disk", () => {
  const tmpDir = mkdtempSync(path.join(testRoot, "rakit-winstate-"));
  try {
    const filePath = path.join(tmpDir, "window-state.json");
    const work = { x: 0, y: 0, width: 1920, height: 1040 };
    saveWindowState(filePath, { x: 120, y: 80, width: 1360, height: 820, isMaximized: true });
    const loaded = loadWindowState(filePath, [{ workArea: work }], work);
    assert.deepEqual(loaded, { x: 120, y: 80, width: 1360, height: 820, isMaximized: true });
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("fallback static+proxy server serves dist, proxies /api/*, and blocks path traversal", async () => {
  const tmpDir = mkdtempSync(path.join(testRoot, "rakit-proxy-"));
  const distDir = path.join(tmpDir, "dist");
  mkdirSync(path.join(distDir, "assets"), { recursive: true });
  writeFileSync(path.join(distDir, "index.html"), "<!doctype html><title>Rakit Test</title>", "utf8");
  writeFileSync(path.join(distDir, "assets", "app.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d]));
  writeFileSync(path.join(tmpDir, "secret.txt"), "do-not-read", "utf8");

  const apiMock = http.createServer((req, res) => {
    if (req.url === "/api/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ready", arduinoCli: { found: true } }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => apiMock.listen(0, "127.0.0.1", r));
  const apiPort = apiMock.address().port;

  const proxy = await startFallbackStaticProxy({ distDir, apiPort });
  try {
    const html = await probeHttp(`${proxy.origin}/`);
    assert.equal(html.statusCode, 200);
    assert.match(html.contentType, /text\/html/);
    assert.match(html.body, /Rakit Test/);

    const wasm = await probeHttp(`${proxy.origin}/assets/app.wasm`);
    assert.equal(wasm.statusCode, 200);
    assert.equal(wasm.contentType, "application/wasm");

    const api = await probeHttp(`${proxy.origin}/api/health`);
    assert.equal(api.statusCode, 200);
    assert.equal(JSON.parse(api.body).status, "ready");

    const traversal = await probeHttp(`${proxy.origin}/..%2Fsecret.txt`);
    assert.equal(traversal.statusCode, 403);
    assert.ok(!traversal.body.includes("do-not-read"));
  } finally {
    await proxy.close();
    await new Promise((r) => apiMock.close(r));
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("waitForEndpoint succeeds when a cold /api/health probe takes longer than 1200ms", async () => {
  let requests = 0;
  const slowApi = http.createServer((req, res) => {
    requests += 1;
    const timer = setTimeout(() => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ready", arduinoCli: { found: true } }));
    }, 1450);
    req.on("close", () => clearTimeout(timer));
  });
  await new Promise((r) => slowApi.listen(0, "127.0.0.1", r));
  const port = slowApi.address().port;

  try {
    const res = await waitForEndpoint(
      `http://127.0.0.1:${port}/api/health`,
      (r) => r.ok && r.statusCode === 200 && r.body.includes("arduinoCli"),
      { timeoutMs: 3500, probeTimeoutMs: 3000, label: "slow health" },
    );
    assert.equal(res.statusCode, 200);
    assert.equal(requests, 1);
  } finally {
    await new Promise((r) => slowApi.close(r));
  }
});

test("preparePackagedEnvironment resolves relative userData into absolute env paths", async () => {
  const tmpDir = mkdtempSync(path.join(testRoot, "rakit-arddata-"));
  const repoDir = path.join(tmpDir, "repo");
  const seedDir = path.join(repoDir, "arduino");
  mkdirSync(path.join(seedDir, "data"), { recursive: true });
  mkdirSync(path.join(seedDir, "user"), { recursive: true });
  writeFileSync(path.join(seedDir, "manifest.json"), JSON.stringify({ version: "0.0.2" }), "utf8");

  const relUserData = path.relative(process.cwd(), path.join(tmpDir, "profile"));
  try {
    const env = await preparePackagedEnvironment(repoDir, relUserData);
    assert.equal(path.isAbsolute(env.RAKIT_ARDUINO_DIR), true, `expected absolute path, got ${env.RAKIT_ARDUINO_DIR}`);
    assert.equal(path.isAbsolute(env.ARDUINO_BUILD_CACHE_PATH), true);
    assert.equal(path.isAbsolute(env.RAKIT_PROJECTS_DIR), true);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
