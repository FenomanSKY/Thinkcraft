// [Diubah oleh Gemini - 2026-11-28] Parser diagnostik GCC/arduino-cli dengan pemetaan nomor baris relatif ke berkas pengguna

import path from "node:path";
import type { CompileDiagnostic, DiagnosticSeverity } from "@rakit/shared";

// Matches both Windows ("C:\tmp\Blink\Blink.ino:12:5: error: ...") and POSIX ("/tmp/Blink.ino:12:5: error: ...")
const GCC_DIAG_RE =
  /^(?<filepath>(?:[A-Za-z]:)?[^:\r\n]+):(?<line>\d+)(?::(?<col>\d+))?:\s*(?<severity>fatal error|error|warning|note):\s*(?<message>.+)$/;

// Matches linker/preprocessor errors without column or severity prefix, e.g. "Blink.ino:10: undefined reference to ..."
const GCC_FALLBACK_RE =
  /^(?<filepath>(?:[A-Za-z]:)?[^:\r\n]+\.(?:ino|cpp|c|h|hpp)):(?<line>\d+)(?::(?<col>\d+))?:\s*(?<message>.+)$/;

export interface ParseDiagnosticsOptions {
  /** User-submitted file names mapped to their source contents. */
  userFiles: Record<string, string>;
  /** Primary .ino sketch filename (e.g. "Blink.ino"). */
  primaryInoFile: string;
}

function normalizeSeverity(raw: string): DiagnosticSeverity {
  const lower = raw.toLowerCase();
  if (lower.includes("error")) return "error";
  if (lower === "warning") return "warning";
  return "note";
}

function mapFileToUserFile(
  rawPath: string,
  userFiles: Record<string, string>,
  primaryInoFile: string,
): { file: string; isUserFile: boolean; lineCount: number } {
  const normalized = rawPath.replace(/\\/g, "/").trim();
  const base = path.posix.basename(normalized);

  // Direct match against submitted file names
  if (Object.prototype.hasOwnProperty.call(userFiles, base)) {
    const content = userFiles[base];
    return {
      file: base,
      isUserFile: true,
      lineCount: Math.max(1, content.split(/\r?\n/).length),
    };
  }

  // Case-insensitive match (Windows paths)
  const lowerBase = base.toLowerCase();
  for (const name of Object.keys(userFiles)) {
    if (name.toLowerCase() === lowerBase) {
      return {
        file: name,
        isUserFile: true,
        lineCount: Math.max(1, userFiles[name].split(/\r?\n/).length),
      };
    }
  }

  // Arduino preprocessor generates `<Sketch>.ino.cpp`
  if (lowerBase === `${primaryInoFile.toLowerCase()}.cpp`) {
    return {
      file: primaryInoFile,
      isUserFile: true,
      lineCount: Math.max(1, userFiles[primaryInoFile].split(/\r?\n/).length),
    };
  }

  return {
    file: base || primaryInoFile,
    isUserFile: false,
    lineCount: Number.MAX_SAFE_INTEGER,
  };
}

/**
 * Parse GCC / arduino-cli compiler stderr/stdout text into structured `CompileDiagnostic[]`
 * with 1-based line numbers relative to the user's sketch files.
 */
export function parseCompilerDiagnostics(
  compilerOutput: string,
  options: ParseDiagnosticsOptions,
): CompileDiagnostic[] {
  const { userFiles, primaryInoFile } = options;
  const diagnostics: CompileDiagnostic[] = [];
  const seen = new Set<string>();

  const lines = compilerOutput.split(/\r?\n/);

  for (const rawLine of lines) {
    const lineText = rawLine.trim();
    if (!lineText) continue;

    let match = GCC_DIAG_RE.exec(lineText);
    let severity: DiagnosticSeverity = "error";
    if (match?.groups) {
      severity = normalizeSeverity(match.groups.severity);
    } else {
      match = GCC_FALLBACK_RE.exec(lineText);
      if (!match?.groups) continue;
      // Skip "In function '...':" context headers
      if (/^In (?:function|file included from|member function)/i.test(match.groups.message)) {
        continue;
      }
      severity = match.groups.message.toLowerCase().includes("warning:") ? "warning" : "error";
    }

    const groups = match.groups!;
    const mapped = mapFileToUserFile(groups.filepath, userFiles, primaryInoFile);

    let line = parseInt(groups.line, 10);
    if (!Number.isFinite(line) || line < 1) {
      line = 1;
    }
    if (mapped.isUserFile && line > mapped.lineCount) {
      line = mapped.lineCount;
    }

    const column = groups.col ? Math.max(0, parseInt(groups.col, 10) || 0) : 0;
    const message = groups.message.trim();

    const dedupeKey = `${mapped.file}:${line}:${column}:${severity}:${message}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    diagnostics.push({
      file: mapped.file,
      line,
      column,
      severity,
      message,
    });
  }

  return diagnostics;
}

/**
 * Parse flash and RAM usage bytes from arduino-cli JSON `builder_result.executable_sections`
 * or fallback text output ("Sketch uses N bytes ... Global variables use M bytes ...").
 */
export function parseMemoryUsage(
  jsonResult: unknown,
  rawLog: string,
): { flashBytes?: number; ramBytes?: number } {
  let flashBytes: number | undefined;
  let ramBytes: number | undefined;

  if (jsonResult && typeof jsonResult === "object") {
    const sections = (jsonResult as { builder_result?: { executable_sections?: Array<{ name?: string; size?: number }> } })
      ?.builder_result?.executable_sections;
    if (Array.isArray(sections)) {
      for (const sec of sections) {
        if (sec?.name === "text" && typeof sec.size === "number") {
          flashBytes = sec.size;
        } else if (sec?.name === "data" && typeof sec.size === "number") {
          ramBytes = sec.size;
        }
      }
    }
  }

  if (flashBytes === undefined) {
    const flashMatch = /Sketch uses\s+(\d+)\s+bytes/i.exec(rawLog);
    if (flashMatch) {
      flashBytes = parseInt(flashMatch[1], 10);
    }
  }

  if (ramBytes === undefined) {
    const ramMatch = /Global variables use\s+(\d+)\s+bytes/i.exec(rawLog);
    if (ramMatch) {
      ramBytes = parseInt(ramMatch[1], 10);
    }
  }

  return { flashBytes, ramBytes };
}
