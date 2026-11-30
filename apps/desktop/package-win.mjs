// [Diubah oleh Codex - 2026-11-29] Menyiapkan web, server, dan toolchain Arduino ke dalam paket Windows.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { windowsBuilderConfig } from "./electron-builder.config.mjs";

const desktopDir = fileURLToPath(new URL("./", import.meta.url));
const repoRoot = path.resolve(desktopDir, "../..");
const outDir = path.join(desktopDir, "out"); // build cache only
// [Diubah oleh Claude - 2026-11-29] The finished app goes to the project's top folder: Thinkcraft\Thinkcraft.exe
// and the installer next to it, so people find it without opening apps\desktop.
const releaseDir = repoRoot;
const APP_FOLDER = "Thinkcraft";
const APP_EXE = "Thinkcraft.exe";
const distDir = path.join(desktopDir, "dist");
const desktop = JSON.parse(await readFile(path.join(desktopDir, "package.json"), "utf8"));
const stageOnly = process.argv.includes("--stage-only");
const installer = process.argv.includes("--installer");

function fromRepo(...parts) {
  return path.join(repoRoot, ...parts);
}

async function stageServer(packedRoot) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error("Run packaging through npm run desktop:stage or npm run desktop:package.");
  const listed = execFileSync(process.execPath, [
    npmCli, "ls", "--all", "--omit=dev", "--workspace=@rakit/server", "--parseable",
  ], { cwd: repoRoot, encoding: "utf8", windowsHide: true });
  const prefix = "node_modules" + path.sep;
  for (const installed of new Set(listed.trim().split(/\r?\n/))) {
    const relative = path.relative(repoRoot, installed);
    if (!relative.startsWith(prefix) || relative === path.join("node_modules", "@rakit", "server")) continue;
    const target = path.join(packedRoot, relative);
    if (relative.startsWith(path.join("node_modules", "@rakit") + path.sep)) {
      await mkdir(target, { recursive: true });
      await copyFile(path.join(installed, "package.json"), path.join(target, "package.json"));
      await cp(path.join(installed, "src"), path.join(target, "src"), { recursive: true });
    } else {
      await cp(installed, target, {
        recursive: true,
        filter: (file) => !path.relative(installed, file).split(path.sep).includes("node_modules"),
      });
    }
  }

  const server = path.join(packedRoot, "apps", "server");
  await mkdir(server, { recursive: true });
  await copyFile(fromRepo("apps", "server", "package.json"), path.join(server, "package.json"));
  await cp(fromRepo("apps", "server", "src"), path.join(server, "src"), { recursive: true });
  await cp(fromRepo("examples", "projects"), path.join(packedRoot, "examples", "projects"), { recursive: true });
  await bundleServer(server);
}

// [Diubah oleh Claude - 2026-11-29] Prebuild the server so the packaged app starts it without tsx/esbuild at runtime.
// Workspace packages (@rakit/*, TypeScript sources) are inlined; npm dependencies stay external in node_modules.
// The bundles sit in apps/server/dist, the same depth as src, so repo-root lookups keep working.
async function bundleServer(serverDir) {
  const esbuild = await import("esbuild");
  const keepExternal = {
    name: "external-npm",
    setup(build) {
      build.onResolve({ filter: /^[^./]/ }, (args) =>
        args.kind === "entry-point" || path.isAbsolute(args.path) || args.path.startsWith("@rakit/")
          ? undefined
          : { path: args.path, external: true });
    },
  };
  await esbuild.build({
    entryPoints: {
      index: fromRepo("apps", "server", "src", "index.ts"),
      "mcp-server": fromRepo("apps", "server", "src", "mcp-server.ts"),
      "mock-agent": fromRepo("apps", "server", "src", "assistant", "mock-agent.ts"),
    },
    outdir: path.join(serverDir, "dist"),
    outExtension: { ".js": ".mjs" },
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    plugins: [keepExternal],
    logLevel: "warning",
  });
}

async function stageArduino(packedRoot) {
  const seed = path.join(packedRoot, "arduino");
  const { findArduinoCli } = await import("../server/src/arduino-env.ts");
  const cli = findArduinoCli();
  if (!cli) throw new Error("Install arduino-cli or set RAKIT_ARDUINO_CLI to its Windows executable.");
  const source = fromRepo(".rakit", "arduino");
  const data = path.join(source, "data");
  const libraries = path.join(source, "user", "libraries");
  const avrBoards = path.join("packages", "arduino", "hardware", "avr");
  const dirs = [path.join(data, avrBoards), ...["Servo", "HX711", "LiquidCrystal_PCF8574"].map((name) => path.join(libraries, name))];
  for (const required of dirs) {
    if (!existsSync(required)) {
      throw new Error(`Missing ${required}. Run npm run setup:arduino -w @rakit/server first.`);
    }
  }

  await mkdir(seed, { recursive: true });
  await copyFile(await realpath(cli), path.join(seed, "arduino-cli.exe"));
  // [Diubah oleh Claude - 2026-11-30] arduino-cli is GPL-3.0: ship its licence text beside the binary.
  await copyFile(fromRepo("licenses", "GPL-3.0.txt"), path.join(seed, "arduino-cli.LICENSE.txt"));
  await cp(data, path.join(seed, "data"), {
    recursive: true,
    filter: (file) => !["tmp", "inventory.yaml"].includes(path.relative(data, file).split(path.sep)[0]),
  });
  await cp(libraries, path.join(seed, "user", "libraries"), { recursive: true });
  await writeFile(path.join(seed, "manifest.json"), JSON.stringify({ version: desktop.version }) + "\n");
}

async function prepareStage(stage) {
  const appDir = path.join(stage, "app");
  const packedRoot = path.join(stage, "rakit-root");
  const scripts = path.join(packedRoot, "scripts");
  await mkdir(path.join(appDir, "src"), { recursive: true });
  await mkdir(scripts, { recursive: true });
  for (const name of ["main.mjs", "preload.cjs", "server-manager.mjs", "window-state.mjs", "arduino-data.mjs"]) {
    await copyFile(path.join(desktopDir, "src", name), path.join(appDir, "src", name));
  }
  await copyFile(fromRepo("LICENSE"), path.join(appDir, "LICENSE"));
  await copyFile(fromRepo("scripts", "thinkcraft.ico"), path.join(scripts, "thinkcraft.ico"));
  const { version, description, license, type, main } = desktop;
  await writeFile(path.join(appDir, "package.json"), JSON.stringify({
    name: "thinkcraft", productName: "Thinkcraft", version, description, license, type, main,
  }, null, 2) + "\n");

  await stageServer(packedRoot);
  await stageArduino(packedRoot);
  execFileSync(process.execPath, [
    fromRepo("node_modules", "vite", "bin", "vite.js"), "build",
    "--outDir", path.join(packedRoot, "apps", "web", "dist"),
  ], { cwd: fromRepo("apps", "web"), stdio: "inherit", windowsHide: true });
  console.log(`[desktop] Stage: ${stage}`);
}

async function installUnpacked(stage) {
  const built = path.join(stage, "output", "win-unpacked");
  const destination = path.join(releaseDir, APP_FOLDER);
  const previous = path.join(stage, "previous");
  if (!existsSync(path.join(built, APP_EXE))) throw new Error("Expected Windows executable is missing.");
  if (existsSync(destination)) {
    if (await realpath(destination) !== path.join(await realpath(releaseDir), path.basename(destination))) {
      throw new Error("The existing Windows output directory resolves outside its expected path.");
    }
    await rename(destination, previous);
  }
  try {
    await rename(built, destination);
  } catch (err) {
    if (existsSync(previous)) await rename(previous, destination);
    throw err;
  }

  console.log(`[desktop] ${path.join(destination, APP_EXE)}`);
  if (installer) {
    const name = `Thinkcraft Setup ${desktop.version}.exe`;
    await copyFile(path.join(stage, "output", name), path.join(releaseDir, name));
    console.log(`[desktop] ${path.join(releaseDir, name)}`);
  }
}

async function main() {
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw new Error("Build this package with x64 Node.js on Windows.");
  }
  const builder = stageOnly ? null : await import("electron-builder").catch((err) => {
    if (err.code !== "ERR_MODULE_NOT_FOUND" || !err.message.includes("'electron-builder'")) throw err;
    throw new Error("Run npm install --save-dev --save-exact --workspace @rakit/desktop electron-builder@26.18.1");
  });
  const electronVersion = desktop.devDependencies.electron;
  if (!stageOnly) {
    const localVersion = (await readFile(fromRepo("node_modules", "electron", "dist", "version"), "utf8"))
      .trim().replace(/^v/, "");
    if (localVersion !== electronVersion) throw new Error(`Expected Electron ${electronVersion}, found ${localVersion}.`);
  }

  await mkdir(distDir, { recursive: true });
  const stage = await mkdtemp(path.join(distDir, "package-"));
  try {
    await prepareStage(stage);
    if (stageOnly) return;

    const { build, Platform, Arch } = builder.default ?? builder;
    process.env.ELECTRON_BUILDER_CACHE ??= path.join(outDir, "builder-cache");
    process.env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
    await build({
      projectDir: repoRoot,
      targets: Platform.WINDOWS.createTarget([installer ? "nsis" : "dir"], Arch.x64),
      config: windowsBuilderConfig(repoRoot, stage, electronVersion),
      publish: "never",
    });
    await installUnpacked(stage);
  } finally {
    if (!stageOnly) {
      const stageParent = await realpath(distDir);
      if (await realpath(stage) !== path.join(stageParent, path.basename(stage))) {
        throw new Error("The temporary packaging directory resolves outside the build directory.");
      }
      await rm(stage, { recursive: true, force: true });
    }
  }
}

main().catch((err) => {
  console.error("[desktop]", err.message);
  process.exitCode = 1;
});
