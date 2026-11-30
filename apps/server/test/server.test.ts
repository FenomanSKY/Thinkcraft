// [Diubah oleh Gemini - 2026-11-28] Pengujian unit & integrasi @rakit/server (diagnostik, validasi, /api/health, /api/compile, antrean serial)

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CompileResult } from "@rakit/shared";
import {
  ArduinoCompiler,
  createServer,
  parseCompilerDiagnostics,
  parseMemoryUsage,
} from "../src/index.js";
import { resolveRepoRoot } from "../src/arduino-env.js";

describe("parseCompilerDiagnostics", () => {
  it("parses Windows and POSIX GCC diagnostics with user-relative filenames and line numbers", () => {
    const userFiles = {
      "Broken.ino": [
        "void setup() {",
        "  pinMode(13, OUTPUT);",
        "}",
        "void loop() {",
        "  int x = 1",
        "  digitalWrite(13, HIGH);",
        "}",
      ].join("\n"),
    };

    const gccErr = [
      String.raw`C:\Users\dev\AppData\Local\Temp\rakit-compile-abc\Broken\Broken.ino: In function 'void loop()':`,
      String.raw`C:\Users\dev\AppData\Local\Temp\rakit-compile-abc\Broken\Broken.ino:6:3: error: expected ',' or ';' before 'digitalWrite'`,
      String.raw`   digitalWrite(13, HIGH);`,
      String.raw`   ^~~~~~~~~~~~`,
      String.raw`C:\Users\dev\AppData\Local\Temp\rakit-compile-abc\Broken\Broken.ino:5:7: warning: unused variable 'x' [-Wunused-variable]`,
    ].join("\n");

    const diags = parseCompilerDiagnostics(gccErr, {
      userFiles,
      primaryInoFile: "Broken.ino",
    });

    expect(diags).toHaveLength(2);
    expect(diags[0]).toEqual({
      file: "Broken.ino",
      line: 6,
      column: 3,
      severity: "error",
      message: "expected ',' or ';' before 'digitalWrite'",
    });
    expect(diags[1]).toEqual({
      file: "Broken.ino",
      line: 5,
      column: 7,
      severity: "warning",
      message: "unused variable 'x' [-Wunused-variable]",
    });
  });

  it("remaps generated .ino.cpp errors back to the primary .ino file", () => {
    const diags = parseCompilerDiagnostics(
      "/tmp/rakit/Demo/Demo.ino.cpp:2:1: error: 'unknownType' does not name a type",
      {
        userFiles: { "Demo.ino": "unknownType foo;\nvoid setup() {}\nvoid loop() {}\n" },
        primaryInoFile: "Demo.ino",
      },
    );

    expect(diags).toHaveLength(1);
    expect(diags[0].file).toBe("Demo.ino");
    expect(diags[0].line).toBe(2);
    expect(diags[0].severity).toBe("error");
  });

  it("extracts flashBytes and ramBytes from JSON sections or text log", () => {
    expect(
      parseMemoryUsage(
        {
          builder_result: {
            executable_sections: [
              { name: "text", size: 924 },
              { name: "data", size: 9 },
            ],
          },
        },
        "",
      ),
    ).toEqual({ flashBytes: 924, ramBytes: 9 });

    expect(
      parseMemoryUsage(
        null,
        "Sketch uses 1030 bytes (3%) of program storage space.\nGlobal variables use 18 bytes (0%) of dynamic memory.",
      ),
    ).toEqual({ flashBytes: 1030, ramBytes: 18 });
  });
});

describe("@rakit/server HTTP endpoints", () => {
  it("responds to GET /api/health with cli & core status and enforces local-only CORS", async () => {
    const { app } = await createServer();
    try {
      const res = await app.inject({
        method: "GET",
        url: "/api/health",
        headers: { origin: "http://localhost:5173" },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
      const body = res.json();
      expect(body).toHaveProperty("arduinoCli");
      expect(body).toHaveProperty("cores");
      expect(body).toHaveProperty("dataDir");

      const blocked = await app.inject({
        method: "GET",
        url: "/api/health",
        headers: { origin: "https://evil.example" },
      });
      expect(blocked.statusCode).toBe(200);
      expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
    } finally {
      await app.close();
    }
  }, 20_000);

  it("rejects invalid compile requests (no .ino, multiple .ino, path traversal, bad fqbn)", async () => {
    const { app } = await createServer();
    try {
      const noIno = await app.inject({
        method: "POST",
        url: "/api/compile",
        payload: { files: { "helper.h": "int x = 1;" } },
      });
      expect(noIno.statusCode).toBe(200);
      expect(noIno.json<CompileResult>().ok).toBe(false);

      const twoIno = await app.inject({
        method: "POST",
        url: "/api/compile",
        payload: { files: { "A.ino": "", "B.ino": "" } },
      });
      expect(twoIno.json<CompileResult>().ok).toBe(false);

      const traversal = await app.inject({
        method: "POST",
        url: "/api/compile",
        payload: { files: { "../evil.ino": "" } },
      });
      expect(traversal.json<CompileResult>().ok).toBe(false);

      const badFqbn = await app.inject({
        method: "POST",
        url: "/api/compile",
        payload: { files: { "Test.ino": "void setup(){} void loop(){}" }, fqbn: "esp32:esp32:esp32" },
      });
      expect(badFqbn.json<CompileResult>().ok).toBe(false);
    } finally {
      await app.close();
    }
  }, 20_000);

  it("compiles Blink successfully and reports accurate diagnostic line for a broken sketch", async () => {
    const compiler = new ArduinoCompiler();
    const health = await compiler.getHealth();
    if (!health.ok) {
      throw new Error(
        `arduino-cli or arduino:avr core is not ready (found=${health.arduinoCli.found}, avrUnoInstalled=${health.cores.avrUnoInstalled}). Run \`npm run setup:arduino -w @rakit/server\` first.`,
      );
    }

    const { app } = await createServer({ compiler });
    try {
      // 1. Compile Blink sketch from examples/sketches/Blink/Blink.ino
      const blinkPath = path.join(resolveRepoRoot(), "examples", "sketches", "Blink", "Blink.ino");
      const blinkSource = readFileSync(blinkPath, "utf8");

      const okRes = await app.inject({
        method: "POST",
        url: "/api/compile",
        payload: {
          files: { "Blink.ino": blinkSource },
          fqbn: "arduino:avr:uno",
        },
      });
      expect(okRes.statusCode).toBe(200);
      const okBody = okRes.json<CompileResult>();
      expect(okBody.ok).toBe(true);
      expect(okBody.hex).toBeDefined();
      expect(okBody.hex!.trim().startsWith(":")).toBe(true);
      expect(okBody.hex!).toContain(":00000001FF");
      expect(okBody.flashBytes).toBeGreaterThan(0);
      expect(okBody.durationMs).toBeGreaterThanOrEqual(0);

      // 2. Compile broken sketch with an intentional error on line 6
      const brokenSource = [
        "// Line 1",
        "void setup() {",
        "  pinMode(13, OUTPUT);",
        "}",
        "void loop() {",
        "  undeclaredVariable = 42;",
        "}",
      ].join("\n");

      const errRes = await app.inject({
        method: "POST",
        url: "/api/compile",
        payload: {
          files: { "Broken.ino": brokenSource },
          fqbn: "arduino:avr:uno",
        },
      });
      expect(errRes.statusCode).toBe(200);
      const errBody = errRes.json<CompileResult>();
      expect(errBody.ok).toBe(false);
      expect(errBody.hex).toBeUndefined();
      expect(errBody.diagnostics.length).toBeGreaterThan(0);

      const line6Error = errBody.diagnostics.find(
        (d) => d.file === "Broken.ino" && d.line === 6 && d.severity === "error",
      );
      expect(line6Error).toBeDefined();
      expect(line6Error!.message).toContain("undeclaredVariable");

      // 3. Concurrent requests queue cleanly and both succeed
      const [q1, q2] = await Promise.all([
        app.inject({
          method: "POST",
          url: "/api/compile",
          payload: { files: { "Blink.ino": blinkSource } },
        }),
        app.inject({
          method: "POST",
          url: "/api/compile",
          payload: { files: { "Blink.ino": blinkSource } },
        }),
      ]);
      expect(q1.json<CompileResult>().ok).toBe(true);
      expect(q2.json<CompileResult>().ok).toBe(true);
    } finally {
      await app.close();
    }
  }, 90_000);
});
