// [Diubah oleh Gemini - 2026-11-29] Uji browser E2E Playwright untuk demo @rakit/world3d + tangkapan screenshot ke test/out/
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgDir = resolve(__dirname, "..");
const outDir = resolve(__dirname, "out");
mkdirSync(outDir, { recursive: true });

const fail = (msg) => {
  console.error("FAIL:", msg);
  process.exitCode = 1;
};

// Jalankan server Vite demo in-process pada port khusus agar tidak bentrok dengan apps/web
const viteServer = await createServer({
  configFile: resolve(pkgDir, "vite.config.ts"),
  server: { host: "127.0.0.1", port: 5176, strictPort: false },
  logLevel: "error",
});
await viteServer.listen();
const addr = viteServer.httpServer?.address();
const port = typeof addr === "object" && addr ? addr.port : 5176;
const demoUrl = `http://127.0.0.1:${port}/`;

let browser;
try {
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-gl=angle", "--enable-webgl", "--ignore-gpu-blocklist"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  const consoleErrors = [];
  const failedUrls = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));
  page.on("response", (res) => {
    if (res.status() >= 400) failedUrls.push(`${res.status()} ${res.url()}`);
  });

  await page.goto(demoUrl, { waitUntil: "networkidle" });
  await page.waitForSelector("#viewport canvas", { timeout: 20000 });
  await page.waitForFunction(() => Boolean(window.__world), null, { timeout: 10000 }).catch((e) => {
    console.error("Browser console/page errors during boot:", consoleErrors);
    throw e;
  });
  // Beri waktu worker/WASM manifold-3d menyelesaikan bentuk teknik (roller & perforated-plate)
  await page.waitForTimeout(1500);

  // 1. Cek scene Sortir Tomat & uji setObjectState (simulasi tanpa command)
  const initialStats = await page.evaluate(() => ({
    objects: window.__world.getScene().objects.length,
    undoCount: window.__demoUndoStack.length,
  }));
  if (initialStats.objects < 15) {
    fail(`Scene Sortir Tomat diharapkan >= 15 objek, ditemukan ${initialStats.objects}`);
  }
  await page.evaluate(() => {
    window.__world.setObjectState("diverter_arm", { rotationDeg: [0, 0, 35] });
    window.__world.setObjectState("led_status", { color: "#6cff9a", glow: 1.4 });
  });
  await page.waitForTimeout(350);
  const undoAfterSim = await page.evaluate(() => window.__demoUndoStack.length);
  if (undoAfterSim !== 0) {
    fail(`setObjectState seharusnya tidak memicu command undo, tetapi undoCount=${undoAfterSim}`);
  }
  await page.screenshot({ path: resolve(outDir, "orbit.png") });

  // 2. Mode Fly (cek HUD Fly + gerak WASD + Esc kembali ke Orbit)
  await page.click("#btn-cam-fly");
  await page.waitForSelector(".rk3d-fly-guide", { timeout: 5000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(outDir, "fly.png") });
  await page.keyboard.press("Escape");
  await page.waitForSelector(".rk3d-orbit-help", { timeout: 5000 });

  // 3. Mode Design dengan handle dimensi mm & lubang berarsir (L-bracket + Mounting bore)
  await page.click("#btn-preset-design");
  await page.waitForSelector(".rk3d-dim-handle", { timeout: 5000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: resolve(outDir, "design-handles.png") });

  // 4. Alur inti: kosongkan scene -> tambah kotak -> tambah silinder hole -> pilih keduanya -> Group CSG
  await page.click("#btn-clear");
  await page.waitForTimeout(150);
  await page.click("#btn-add-box");
  await page.waitForTimeout(150);
  await page.click("#btn-add-hole-cyl");
  await page.waitForTimeout(200);

  const countBeforeGroup = await page.evaluate(() => window.__world.getScene().objects.length);
  if (countBeforeGroup !== 2) {
    fail(`Jumlah objek sebelum Group diharapkan 2, ditemukan ${countBeforeGroup}`);
  }

  // Pilih kedua objek lalu jalankan Group (mengurangi silinder Hole dari kotak Solid)
  await page.evaluate(() => {
    const ids = window.__world.getScene().objects.map((o) => o.id);
    window.__world.select(ids);
  });
  await page.click("#btn-group");
  await page.waitForFunction(
    () => {
      const objs = window.__world.getScene().objects;
      return objs.length === 1 && objs[0]?.kind === "group";
    },
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => window.__world.fit("all"));
  await page.waitForTimeout(600);
  await page.screenshot({ path: resolve(outDir, "group-hole-result.png") });

  const afterGroup = await page.evaluate(() => {
    const objs = window.__world.getScene().objects;
    return {
      count: objs.length,
      kind: objs[0]?.kind,
      operandCount: objs[0]?.kind === "group" ? objs[0].operands.length : 0,
      undoCount: window.__demoUndoStack.length,
    };
  });

  if (afterGroup.count !== 1 || afterGroup.kind !== "group" || afterGroup.operandCount !== 2) {
    fail(`Hasil Group tidak sesuai: ${JSON.stringify(afterGroup)}`);
  }

  // Uji Undo & Redo via koordinator demo
  await page.click("#btn-undo");
  await page.waitForTimeout(200);
  const countAfterUndo = await page.evaluate(() => window.__world.getScene().objects.length);
  if (countAfterUndo !== 2) {
    fail(`Jumlah objek setelah Undo Group diharapkan 2, ditemukan ${countAfterUndo}`);
  }
  await page.click("#btn-redo");
  await page.waitForTimeout(200);
  const countAfterRedo = await page.evaluate(() => window.__world.getScene().objects.length);
  if (countAfterRedo !== 1) {
    fail(`Jumlah objek setelah Redo Group diharapkan 1, ditemukan ${countAfterRedo}`);
  }

  // Uji Impor STL contoh & Ekspor STL/OBJ + tema terang
  await page.click("#btn-import-stl");
  await page.waitForTimeout(300);
  const countAfterImport = await page.evaluate(() => window.__world.getScene().objects.length);
  if (countAfterImport !== 2) {
    fail(`Jumlah objek setelah Import Sample STL diharapkan 2, ditemukan ${countAfterImport}`);
  }
  await page.click("#btn-export-stl");
  await page.click("#btn-export-obj");

  await page.click("#btn-preset-tomato");
  await page.click("#btn-theme");
  await page.waitForTimeout(600);
  await page.screenshot({ path: resolve(outDir, "orbit-light.png") });

  const realErrors = consoleErrors.filter((e) => !/favicon/i.test(e));
  console.log(
    JSON.stringify(
      {
        demoUrl,
        initialStats,
        undoAfterSim,
        countBeforeGroup,
        afterGroup,
        countAfterUndo,
        countAfterRedo,
        countAfterImport,
        screenshots: [
          "orbit.png",
          "fly.png",
          "design-handles.png",
          "group-hole-result.png",
          "orbit-light.png",
        ],
        consoleErrors: realErrors,
        failedUrls,
      },
      null,
      2
    )
  );

  if (realErrors.length > 0 || failedUrls.length > 0) {
    fail(`Ditemukan galat konsol/jaringan browser: ${[...realErrors, ...failedUrls].join(" | ")}`);
  }
} finally {
  await browser?.close();
  await viteServer.close();
}

console.log(process.exitCode ? "BROWSER TEST FAILED" : "BROWSER TEST PASSED");
