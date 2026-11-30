// [Diubah oleh Codex - 2026-11-29] Menyalin toolchain Arduino bawaan ke profil Windows saat pertama dipakai.
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

export async function preparePackagedEnvironment(repoRoot, userData) {
  const seed = path.join(repoRoot, "arduino");
  const { version } = JSON.parse(await readFile(path.join(seed, "manifest.json"), "utf8"));
  if (typeof version !== "string" || !/^[\w][\w.+-]*$/.test(version)) {
    throw new Error("The bundled Arduino manifest has an invalid version.");
  }

  const parent = path.join(userData, "arduino");
  const arduinoDir = path.join(parent, version);
  const installed = await stat(arduinoDir).catch((err) => {
    if (err.code !== "ENOENT") throw err;
    return null;
  });
  if (!installed?.isDirectory()) {
    await mkdir(parent, { recursive: true });
    const scratch = await mkdtemp(path.join(parent, ".install-"));
    let installedFromScratch = false;
    try {
      await cp(path.join(seed, "data"), path.join(scratch, "data"), { recursive: true });
      await cp(path.join(seed, "user"), path.join(scratch, "user"), { recursive: true });
      await rename(scratch, arduinoDir);
      installedFromScratch = true;
    } finally {
      if (!installedFromScratch) await rm(scratch, { recursive: true, force: true });
    }
  }

  return {
    RAKIT_ARDUINO_CLI: path.join(seed, "arduino-cli.exe"),
    RAKIT_ARDUINO_DIR: arduinoDir,
    ARDUINO_BUILD_CACHE_PATH: path.join(arduinoDir, "cache"),
    RAKIT_PROJECTS_DIR: process.env.RAKIT_PROJECTS_DIR || path.join(userData, "projects"),
  };
}
