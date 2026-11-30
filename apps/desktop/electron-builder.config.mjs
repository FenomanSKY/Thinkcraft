// [Diubah oleh Codex - 2026-11-29] Konfigurasi Windows x64 untuk aplikasi mandiri dan installer NSIS.
import path from "node:path";

export function windowsBuilderConfig(repoRoot, stage, electronVersion) {
  const icon = path.join(repoRoot, "scripts", "thinkcraft.ico");
  return {
    appId: "app.thinkcraft.desktop",
    productName: "Thinkcraft",
    electronVersion,
    electronDist: path.join(repoRoot, "node_modules", "electron", "dist"),
    directories: {
      app: path.join(stage, "app"),
      output: path.join(stage, "output"),
    },
    asar: true,
    npmRebuild: false,
    files: ["package.json", "src/**", "LICENSE"],
    // [Diubah oleh Claude - 2026-11-29] electron-builder always drops node_modules from extraResources; afterPack copies them in
    // (before the NSIS installer is built, so the installer gets them too).
    extraResources: [{ from: path.join(stage, "rakit-root"), to: "rakit-root" }],
    // [Diubah oleh Claude - 2026-11-30] Licence texts next to Thinkcraft.exe (and in the installed folder).
    extraFiles: [
      { from: path.join(repoRoot, "LICENSE"), to: "LICENSE.txt" },
      { from: path.join(repoRoot, "THIRD_PARTY_NOTICES.md"), to: "THIRD_PARTY_NOTICES.md" },
      { from: path.join(repoRoot, "licenses"), to: "licenses" },
    ],
    afterPack: async (context) => {
      const fs = await import("node:fs/promises");
      await fs.cp(path.join(stage, "rakit-root", "node_modules"), path.join(context.appOutDir, "resources", "rakit-root", "node_modules"), { recursive: true, dereference: true });
    },
    win: { icon, signExecutable: false },
    nsis: {
      artifactName: "Thinkcraft Setup ${version}.exe",
      installerIcon: icon,
      uninstallerIcon: icon,
      runAfterFinish: false,
    },
  };
}
