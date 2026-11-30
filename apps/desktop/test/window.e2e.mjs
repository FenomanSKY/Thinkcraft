// [Diubah oleh Codex - 2026-11-29] Menguji jendela Electron dari sumber atau paket, GPU, tangkapan layar, dan proses setelah ditutup.
import assert from "node:assert/strict";
import { once } from "node:events";
import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const testRoot = path.join(root, "tmp", "orca");
await mkdir(testRoot, { recursive: true });
const scratch = await mkdtemp(path.join(testRoot, "desktop-e2e-"));
const output = path.join(root, "apps", "web", "e2e", "out", "desktop-window.png");
const packaged = process.env.RAKIT_DESKTOP_PACKAGED_TEST === "1";
const executablePath = process.env.RAKIT_DESKTOP_TEST_EXE ?? path.join(root, ...(packaged
  ? ["Thinkcraft", "Thinkcraft.exe"]
  : ["node_modules", "electron", "dist", "electron.exe"]));
const args = ["--api-port=5284", ...process.argv.slice(2)];
if (!packaged) args.unshift(path.join(root, "apps", "desktop"));
process.env.DEBUG ??= "pw:browser";
const start = performance.now();
const app = await electron.launch({
  executablePath,
  args,
  cwd: root,
  env: {
    ...process.env,
    TEMP: scratch,
    TMP: scratch,
    RAKIT_DESKTOP_USER_DATA: path.join(scratch, "profile"),
    RAKIT_PROJECTS_DIR: packaged ? "" : path.join(scratch, "projects"),
    RAKIT_DESKTOP_NO_DIALOG: "1",
    RAKIT_DESKTOP_LOG: "1",
  },
  timeout: 120_000,
});

let pids;
let gpuEvidence;
try {
  const page = await app.firstWindow({ timeout: 120_000 });
  const msToWindow = Math.round(performance.now() - start);
  // [Diubah oleh Claude - 2026-11-29] The window opens on a startup page first, then navigates to the app.
  await page.waitForURL((url) => url.protocol === "http:" && url.hostname === "127.0.0.1", { timeout: 120_000 });
  const msToApp = Math.round(performance.now() - start);
  const info = await app.evaluate(({ app, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return {
      title: win.getTitle(),
      packaged: app.isPackaged,
      prefs: win.webContents.getLastWebPreferences(),
      services: app.rakitServices,
      pids: [process.pid, ...app.getAppMetrics().map(({ pid }) => pid), ...app.rakitServices.ownedPids],
    };
  });
  assert.equal(info.title, "Thinkcraft");
  assert.equal(info.packaged, packaged);
  assert.equal(info.prefs.contextIsolation, true);
  assert.equal(info.prefs.nodeIntegration, false);
  assert.equal(info.prefs.sandbox, true);
  // [Diubah oleh Claude - 2026-11-29] Electron 45 omits devTools from getLastWebPreferences() when false.
  assert.notEqual(info.prefs.devTools, true);
  assert.equal(info.services.reusedApi, false);
  assert.equal(info.services.appUrl, "http://127.0.0.1:5284/");
  await page.getByRole("button", { name: /Sortir Tomat/ }).first().click({ timeout: 30_000 });
  await page.getByRole("tab", { name: "World", exact: true }).click({ timeout: 30_000 });
  const canvas = page.locator(".world-canvas canvas").first();
  await canvas.waitFor({ state: "visible", timeout: 30_000 });
  const webgl = await canvas.evaluate((element) => {
    const gl = element.getContext("webgl2");
    const debug = gl?.getExtension("WEBGL_debug_renderer_info");
    return {
      live: !!gl && !gl.isContextLost(),
      width: element.width,
      height: element.height,
      renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER),
    };
  });
  assert.ok(webgl.live && webgl.width > 0 && webgl.height > 0);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const win = await app.browserWindow(page);
  assert.equal(await win.evaluate((window) => window.isVisible()), true);
  if (packaged) await access(path.join(scratch, "profile", "projects"));
  await mkdir(path.dirname(output), { recursive: true });
  const png = await win.evaluate(async (window) => (await window.webContents.capturePage()).toPNG().toString("base64"));
  await writeFile(output, Buffer.from(png, "base64"));
  const closing = await app.evaluate(({ app }) => ({
    pids: app.getAppMetrics().map(({ pid }) => pid),
    webgl: app.getGPUFeatureStatus().webgl,
  }));
  pids = [...new Set([...info.pids, ...closing.pids])];
  gpuEvidence = { status: closing.webgl, renderer: webgl.renderer };
  console.log(JSON.stringify({
    appUrl: info.services.appUrl,
    msToWindow,
    msToApp,
    msToCapture: Math.round(performance.now() - start),
    webgl,
    chromiumWebgl: closing.webgl,
    pids,
    output,
  }, null, 2));
  const exited = once(app, "close");
  await win.evaluate((window) => { setTimeout(() => window.close(), 100); });
  let timer;
  try {
    await Promise.race([exited, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Electron did not exit after its window closed.")), 10_000);
    })]);
  } finally {
    clearTimeout(timer);
  }
} finally {
  await app.close().catch(() => {});
}

const running = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err.code === "ESRCH") return false;
    throw err;
  }
};
let remaining = pids.filter(running);
for (let i = 0; remaining.length !== 0 && i < 30; i += 1) {
  await delay(250);
  remaining = pids.filter(running);
}
assert.deepEqual(remaining, []);
console.log("Remaining Electron/Node PIDs:", remaining);
assert.match(gpuEvidence.status, /^enabled(?:_|$)/, "Chromium reports WebGL without hardware acceleration.");
assert.ok(gpuEvidence.renderer && !/swiftshader|llvmpipe|software|basic render/i.test(gpuEvidence.renderer),
  "The 3D canvas did not expose a hardware WebGL renderer.");
