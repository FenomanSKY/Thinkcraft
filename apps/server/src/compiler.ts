// [Diubah oleh Gemini - 2026-11-29] Modul kompilasi sketsa Arduino lewat proses arduino-cli (terisolasi, berantre, timeout 60 detik, cek lib HX711)

import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { CompileDiagnostic, CompileRequest, CompileResult } from "@rakit/shared";
import { ensureArduinoEnvironment, findArduinoCli, type ArduinoEnvironment } from "./arduino-env.js";
import { parseCompilerDiagnostics, parseMemoryUsage } from "./diagnostics.js";

export const DEFAULT_FQBN = "arduino:avr:uno";
export const SUPPORTED_FQBNS = new Set<string>([DEFAULT_FQBN]);
export const DEFAULT_COMPILE_TIMEOUT_MS = 60_000;

export interface CompilerOptions {
  /** Override path to arduino-cli executable. */
  arduinoCliPath?: string;
  /** Override isolated `.rakit/arduino` directory. */
  arduinoDir?: string;
  /** Max compile duration in ms before killing child process. Default: 60_000. */
  timeoutMs?: number;
}

export interface ProcessRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError?: Error;
}

export interface ArduinoHealthStatus {
  ok: boolean;
  arduinoCli: {
    found: boolean;
    path: string | null;
    version: string | null;
  };
  cores: {
    avrUnoInstalled: boolean;
    avrVersion: string | null;
  };
  libraries: {
    servoInstalled: boolean;
    hx711Installed: boolean;
  };
  dataDir: string;
}

/**
 * Run a child process with timeout and capture stdout/stderr without invoking a shell.
 */
export function runProcess(
  command: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; cwd?: string; timeoutMs?: number },
): Promise<ProcessRunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: options.env,
      cwd: options.cwd,
      shell: false,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const finish = (result: ProcessRunResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    const timer =
      options.timeoutMs && options.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            try {
              child.kill("SIGKILL");
            } catch {
              // ignore kill errors
            }
          }, options.timeoutMs)
        : null;

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", (err) => {
      finish({ exitCode: null, stdout, stderr, timedOut, spawnError: err });
    });

    child.on("close", (code) => {
      finish({ exitCode: code, stdout, stderr, timedOut });
    });
  });
}

function validateFileName(name: string): string | null {
  if (!name || typeof name !== "string") {
    return "File name must be a non-empty string";
  }
  if (name.includes("\0") || name.includes("/") || name.includes("\\") || name.includes("..")) {
    return `Invalid file name "${name}": subdirectories and path traversal are not allowed`;
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) {
    return `Invalid file name "${name}": only letters, digits, '.', '_', and '-' are allowed`;
  }
  return null;
}

function extractArduinoJson(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    // Sometimes arduino-cli emits warning lines before the JSON block
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Serialized Arduino sketch compiler backed by an external `arduino-cli` process.
 * Enforces one compilation at a time (FIFO queue), isolated `.rakit/arduino` state,
 * 60-second timeout, and automatic temporary directory cleanup.
 */
export class ArduinoCompiler {
  private readonly explicitCliPath?: string;
  private readonly timeoutMs: number;
  private readonly arduinoEnv: ArduinoEnvironment;

  // FIFO serial queue: guarantees only one compilation runs at a time
  private queueTail: Promise<unknown> = Promise.resolve();
  private healthCache: { value: ArduinoHealthStatus; expiresAt: number } | null = null;
  private healthInFlight: Promise<ArduinoHealthStatus> | null = null;

  constructor(options: CompilerOptions = {}) {
    this.explicitCliPath = options.arduinoCliPath;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_COMPILE_TIMEOUT_MS;
    this.arduinoEnv = ensureArduinoEnvironment(options.arduinoDir);
  }

  get env(): ArduinoEnvironment {
    return this.arduinoEnv;
  }

  getCliPath(): string | null {
    return findArduinoCli(this.explicitCliPath);
  }

  /**
   * Inspect `arduino-cli` availability, version, `arduino:avr` core, and `Servo` library.
   * Deduplicates concurrent calls and caches results briefly (3 s) to avoid spawning
   * overlapping `arduino-cli` processes against the same `.rakit/arduino` directory.
   */
  async getHealth(options: { bypassCache?: boolean } = {}): Promise<ArduinoHealthStatus> {
    const now = Date.now();
    if (!options.bypassCache && this.healthCache && now < this.healthCache.expiresAt) {
      return this.healthCache.value;
    }
    if (this.healthInFlight) {
      return this.healthInFlight;
    }

    const promise = this.computeHealth().then((status) => {
      this.healthCache = { value: status, expiresAt: Date.now() + 3_000 };
      return status;
    });
    this.healthInFlight = promise;
    try {
      return await promise;
    } finally {
      if (this.healthInFlight === promise) {
        this.healthInFlight = null;
      }
    }
  }

  private async computeHealth(): Promise<ArduinoHealthStatus> {
    const cliPath = this.getCliPath();
    if (!cliPath) {
      return {
        ok: false,
        arduinoCli: { found: false, path: null, version: null },
        cores: { avrUnoInstalled: false, avrVersion: null },
        libraries: { servoInstalled: false, hx711Installed: false },
        dataDir: this.arduinoEnv.dataDir,
      };
    }

    const commonArgs = ["--config-file", this.arduinoEnv.configFile];

    // Run sequentially so arduino-cli never contends with itself on `.rakit/arduino` index files
    const versionRes = await runProcess(cliPath, [...commonArgs, "version", "--format", "json"], {
      env: this.arduinoEnv.env,
      timeoutMs: 25_000,
    });
    const coreRes = await runProcess(cliPath, [...commonArgs, "core", "list", "--format", "json"], {
      env: this.arduinoEnv.env,
      timeoutMs: 25_000,
    });
    const libRes = await runProcess(cliPath, [...commonArgs, "lib", "list", "--format", "json"], {
      env: this.arduinoEnv.env,
      timeoutMs: 25_000,
    });

    let version: string | null = null;
    const versionJson = extractArduinoJson(versionRes.stdout);
    if (versionJson && typeof versionJson.VersionString === "string") {
      version = versionJson.VersionString;
    } else if (versionRes.stdout.trim()) {
      const m = /Version:\s*([^\s]+)/i.exec(versionRes.stdout);
      version = m ? m[1] : versionRes.stdout.trim().split(/\r?\n/)[0];
    }

    let avrUnoInstalled = false;
    let avrVersion: string | null = null;
    const coreJson = extractArduinoJson(coreRes.stdout);
    const platforms =
      (coreJson?.platforms as Array<{ id?: string; installed_version?: string }> | undefined) ??
      (Array.isArray(coreJson) ? (coreJson as Array<{ id?: string; installed_version?: string }>) : undefined);
    if (Array.isArray(platforms)) {
      const avr = platforms.find((p) => p?.id === "arduino:avr");
      if (avr) {
        avrUnoInstalled = true;
        avrVersion = avr.installed_version ?? null;
      }
    } else if (/\barduino:avr\b/.test(coreRes.stdout)) {
      avrUnoInstalled = true;
    }

    let servoInstalled = false;
    let hx711Installed = false;
    const libJson = extractArduinoJson(libRes.stdout);
    const installedLibs =
      (libJson?.installed_libraries as Array<{ library?: { name?: string } }> | undefined) ?? [];
    if (Array.isArray(installedLibs)) {
      servoInstalled = installedLibs.some((item) => item?.library?.name === "Servo");
      hx711Installed = installedLibs.some(
        (item) =>
          item?.library?.name === "HX711" || item?.library?.name === "HX711 Arduino Library",
      );
    } else {
      if (/\bServo\b/.test(libRes.stdout)) servoInstalled = true;
      if (/\bHX711\b/.test(libRes.stdout)) hx711Installed = true;
    }

    return {
      ok: Boolean(version) && avrUnoInstalled,
      arduinoCli: {
        found: Boolean(version),
        path: cliPath,
        version,
      },
      cores: {
        avrUnoInstalled,
        avrVersion,
      },
      libraries: {
        servoInstalled,
        hx711Installed,
      },
      dataDir: this.arduinoEnv.dataDir,
    };
  }

  /**
   * Queue a compilation request so only one `arduino-cli compile` runs at any time.
   */
  compile(request: CompileRequest): Promise<CompileResult> {
    const task = this.queueTail.then(
      () => this.executeCompile(request),
      () => this.executeCompile(request),
    );
    this.queueTail = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  private async executeCompile(request: CompileRequest): Promise<CompileResult> {
    const startedAt = performance.now();
    const duration = () => Math.round(performance.now() - startedAt);

    // 1. Validate request payload
    if (!request || typeof request !== "object" || !request.files || typeof request.files !== "object") {
      return {
        ok: false,
        diagnostics: [
          { file: "sketch.ino", line: 1, column: 0, severity: "error", message: "Request must include a `files` map" },
        ],
        log: "Invalid CompileRequest: missing `files` object.",
        durationMs: duration(),
      };
    }

    const fqbn = request.fqbn?.trim() || DEFAULT_FQBN;
    if (!SUPPORTED_FQBNS.has(fqbn)) {
      return {
        ok: false,
        diagnostics: [
          {
            file: "sketch.ino",
            line: 1,
            column: 0,
            severity: "error",
            message: `Unsupported FQBN "${fqbn}". Phase 1 only supports "${DEFAULT_FQBN}".`,
          },
        ],
        log: `Unsupported FQBN "${fqbn}".`,
        durationMs: duration(),
      };
    }

    const fileEntries = Object.entries(request.files);
    if (fileEntries.length === 0) {
      return {
        ok: false,
        diagnostics: [
          { file: "sketch.ino", line: 1, column: 0, severity: "error", message: "No source files provided" },
        ],
        log: "Invalid CompileRequest: no files provided.",
        durationMs: duration(),
      };
    }

    const inoFiles: string[] = [];
    for (const [name, content] of fileEntries) {
      const err = validateFileName(name);
      if (err) {
        return {
          ok: false,
          diagnostics: [{ file: name || "sketch.ino", line: 1, column: 0, severity: "error", message: err }],
          log: err,
          durationMs: duration(),
        };
      }
      if (typeof content !== "string") {
        return {
          ok: false,
          diagnostics: [
            { file: name, line: 1, column: 0, severity: "error", message: `File "${name}" content must be a string` },
          ],
          log: `Invalid file content for "${name}".`,
          durationMs: duration(),
        };
      }
      if (name.toLowerCase().endsWith(".ino")) {
        inoFiles.push(name);
      }
    }

    if (inoFiles.length !== 1) {
      const msg =
        inoFiles.length === 0
          ? "Request must contain exactly one .ino file (found 0)"
          : `Request must contain exactly one .ino file (found ${inoFiles.length}: ${inoFiles.join(", ")})`;
      return {
        ok: false,
        diagnostics: [{ file: inoFiles[0] ?? "sketch.ino", line: 1, column: 0, severity: "error", message: msg }],
        log: msg,
        durationMs: duration(),
      };
    }

    const primaryInoFile = inoFiles[0];
    const sketchName = primaryInoFile.slice(0, -4); // strip ".ino"
    if (!sketchName) {
      return {
        ok: false,
        diagnostics: [{ file: primaryInoFile, line: 1, column: 0, severity: "error", message: "Invalid .ino filename" }],
        log: "Invalid .ino filename.",
        durationMs: duration(),
      };
    }

    const cliPath = this.getCliPath();
    if (!cliPath) {
      const msg =
        "arduino-cli not found. Install arduino-cli or set RAKIT_ARDUINO_CLI environment variable.";
      return {
        ok: false,
        diagnostics: [{ file: primaryInoFile, line: 1, column: 0, severity: "error", message: msg }],
        log: msg,
        durationMs: duration(),
      };
    }

    // 2. Write sketch files into an isolated temporary folder where folder name == .ino base name
    const tmpBase = await mkdtemp(path.join(os.tmpdir(), "rakit-compile-"));
    const sketchDir = path.join(tmpBase, sketchName);
    const outDir = path.join(tmpBase, "build");

    try {
      await mkdir(sketchDir, { recursive: true });
      await mkdir(outDir, { recursive: true });

      for (const [name, content] of fileEntries) {
        await writeFile(path.join(sketchDir, name), content, "utf8");
      }

      // 3. Execute arduino-cli compile
      const args = [
        "--config-file",
        this.arduinoEnv.configFile,
        "compile",
        "--fqbn",
        fqbn,
        "--output-dir",
        outDir,
        "--format",
        "json",
        sketchDir,
      ];

      const proc = await runProcess(cliPath, args, {
        env: this.arduinoEnv.env,
        timeoutMs: this.timeoutMs,
      });

      if (proc.spawnError) {
        const msg = `Failed to start arduino-cli: ${proc.spawnError.message}`;
        return {
          ok: false,
          diagnostics: [{ file: primaryInoFile, line: 1, column: 0, severity: "error", message: msg }],
          log: msg,
          durationMs: duration(),
        };
      }

      if (proc.timedOut) {
        const msg = `Compilation timed out after ${Math.round(this.timeoutMs / 1000)}s`;
        return {
          ok: false,
          diagnostics: [{ file: primaryInoFile, line: 1, column: 0, severity: "error", message: msg }],
          log: [proc.stdout, proc.stderr, msg].filter(Boolean).join("\n"),
          durationMs: duration(),
        };
      }

      // 4. Parse JSON and raw compiler output
      const parsedJson = extractArduinoJson(proc.stdout);
      const compilerOut =
        typeof parsedJson?.compiler_out === "string" ? parsedJson.compiler_out : "";
      const compilerErr =
        typeof parsedJson?.compiler_err === "string" ? parsedJson.compiler_err : "";
      const cliError =
        typeof parsedJson?.error === "string" ? parsedJson.error : "";

      const combinedLog = [compilerOut, compilerErr, cliError, proc.stderr]
        .filter((s) => s && s.trim().length > 0)
        .join("\n")
        .trim();

      const fallbackLog = combinedLog || proc.stdout.trim();
      const diagnostics: CompileDiagnostic[] = parseCompilerDiagnostics(
        [compilerErr, compilerOut, proc.stderr].filter(Boolean).join("\n"),
        {
          userFiles: request.files,
          primaryInoFile,
        },
      );

      const { flashBytes, ramBytes } = parseMemoryUsage(parsedJson, fallbackLog);
      const succeeded =
        proc.exitCode === 0 && (parsedJson?.success === undefined || Boolean(parsedJson.success));

      if (!succeeded) {
        // Ensure at least one error diagnostic is returned when compilation fails
        if (!diagnostics.some((d) => d.severity === "error")) {
          const fallbackMessage =
            cliError ||
            compilerErr.split(/\r?\n/).find((l) => l.trim().length > 0) ||
            proc.stderr.split(/\r?\n/).find((l) => l.trim().length > 0) ||
            `Compilation failed with exit code ${proc.exitCode ?? "unknown"}`;
          diagnostics.push({
            file: primaryInoFile,
            line: 1,
            column: 0,
            severity: "error",
            message: fallbackMessage.trim(),
          });
        }

        return {
          ok: false,
          diagnostics,
          log: fallbackLog,
          flashBytes,
          ramBytes,
          durationMs: duration(),
        };
      }

      // 5. Read generated Intel HEX artifact (prefer `<sketch>.ino.hex`, not `.with_bootloader.hex`)
      const outFiles = await readdir(outDir);
      const exactHex = outFiles.find(
        (f) => f.toLowerCase() === `${primaryInoFile.toLowerCase()}.hex`,
      );
      const anyHex =
        exactHex ??
        outFiles.find(
          (f) => f.toLowerCase().endsWith(".hex") && !f.toLowerCase().includes("with_bootloader"),
        ) ??
        outFiles.find((f) => f.toLowerCase().endsWith(".hex"));

      if (!anyHex) {
        const msg = "Compilation succeeded but no .hex file was produced";
        return {
          ok: false,
          diagnostics: [
            ...diagnostics,
            { file: primaryInoFile, line: 1, column: 0, severity: "error", message: msg },
          ],
          log: fallbackLog,
          flashBytes,
          ramBytes,
          durationMs: duration(),
        };
      }

      const hex = await readFile(path.join(outDir, anyHex), "utf8");

      return {
        ok: true,
        hex,
        diagnostics,
        log: fallbackLog,
        flashBytes,
        ramBytes,
        durationMs: duration(),
      };
    } finally {
      await rm(tmpBase, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
