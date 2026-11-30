// [Diubah oleh Codex - 2026-11-29] Memverifikasi paket web, API, kompilasi offline, dan shutdown melalui Node.
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { startServices } from "../src/server-manager.mjs";

const stage = process.argv[2];
if (!stage) throw new Error("Usage: node apps/desktop/test/package.e2e.mjs <desktop:stage path>");
const testDir = fileURLToPath(new URL("../../../tmp/orca/", import.meta.url));
await mkdir(testDir, { recursive: true });
const scratch = await mkdtemp(path.join(testDir, "desktop-package-e2e-"));
const userData = path.join(scratch, "profile");
const repoRoot = path.resolve(stage, "rakit-root");
process.env.TEMP = scratch;
process.env.TMP = scratch;
process.env.RAKIT_PROJECTS_DIR = "";
process.env.RAKIT_ARDUINO_CLI = path.join(scratch, "nonexistent-arduino-cli.exe");
process.env.RAKIT_ARDUINO_DIR = path.join(scratch, "unused-arduino-data");

const started = performance.now();
const services = await startServices({ repoRoot, packagedUserData: userData, apiPort: 5484 });
const serviceReadyMs = Math.round(performance.now() - started);
try {
  const get = (route, init) => fetch(new URL(route, services.appUrl), { ...init, signal: AbortSignal.timeout(90_000) });
  const main = await get("/");
  assert.equal(main.status, 200);
  const html = await main.text();
  assert.match(html, /<title>Thinkcraft<\/title>/);
  const modulePath = html.match(/<script type="module"[^>]* src="([^"]+)"/)?.[1];
  assert.ok(modulePath);
  const module = await get(modulePath);
  assert.equal(module.status, 200);
  assert.match(module.headers.get("content-type"), /javascript/);
  await module.arrayBuffer();

  const health = await (await get("/api/health")).json();
  assert.equal(health.ok, true, JSON.stringify(health));
  assert.ok(JSON.stringify(health).toLowerCase().includes("arduino-cli"));

  const { templates } = await (await get("/api/templates")).json();
  const example = templates.find((template) => template.name.match(/Sortir Tomat/i));
  assert.ok(example);
  const creation = await get("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ templateId: example.id, name: "Desktop offline test" }),
  });
  assert.equal(creation.status, 201);
  const project = await creation.json();
  assert.ok(project.sketch);
  await access(path.join(userData, "projects", project.id, "sketch.ino"));

  const compileStarted = performance.now();
  const compile = await get("/api/compile", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ files: { "sketch.ino": project.sketch } }),
  });
  assert.equal(compile.status, 200);
  const result = await compile.json();
  assert.equal(result.ok, true, result.log);
  assert.ok(result.hex && result.hex.startsWith(":"));
  console.log(JSON.stringify({
    serviceReadyMs,
    compileMs: Math.round(performance.now() - compileStarted),
    ownedPids: services.ownedPids,
    project: project.id,
    health,
    hexBytes: result.hex.length,
  }, null, 2));
} finally {
  services.stop();
  let remaining = services.ownedPids;
  for (let attempt = 0; remaining.length > 0 && attempt < 20; attempt += 1) {
    remaining = remaining.filter((pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (err) {
        if (err.code === "ESRCH") return false;
        throw err;
      }
    });
    if (remaining.length > 0) await delay(200);
  }
  assert.deepEqual(remaining, []);
  console.log("Remaining owned Node PIDs:", remaining);
}
