// [Diubah oleh Codex - 2026-11-29] Menjalankan Electron dari npm dan menyiapkan runtime bila diperlukan.

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const electronDir = path.join(repoRoot, "node_modules", "electron");
const runtime = {
  win32: "electron.exe",
  darwin: "Electron.app/Contents/MacOS/Electron",
}[process.platform] ?? "electron";
const electronExe = path.join(electronDir, "dist", runtime);
const install = path.join(electronDir, "install.js");

try {
  if (!existsSync(electronExe)) {
    if (!existsSync(install)) throw new Error('Electron is missing. Run "npm install" first.');
    console.log("[desktop] Downloading the Electron runtime...");
    const result = spawnSync(process.execPath, [install], { cwd: repoRoot, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0 || !existsSync(electronExe)) {
      throw new Error("Electron installation did not produce the runtime.");
    }
  }

  const child = spawn(
    electronExe,
    [path.join(repoRoot, "apps", "desktop"), ...process.argv.slice(2)],
    {
      cwd: repoRoot,
      env: { ...process.env, RAKIT_DESKTOP_LOG: process.env.RAKIT_DESKTOP_LOG ?? "1" },
      stdio: "inherit",
    },
  );
  child.once("error", (err) => {
    console.error("[desktop]", err.message);
    process.exitCode = 1;
  });
  child.once("exit", (code) => {
    process.exitCode = code ?? 1;
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      // Windows sends Ctrl+C to the console group. Calling child.kill there terminates Electron
      // immediately, bypassing its shutdown handlers.
      if (process.platform !== "win32") child.kill(signal);
    });
  }
} catch (err) {
  console.error("[desktop]", err.message);
  process.exitCode = 1;
}
