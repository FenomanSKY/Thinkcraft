// [Diubah oleh Gemini - 2026-11-29] Uji end-to-end: kompilasi 8 sketsa contoh + templat sortir-tomat lewat @rakit/server lalu simulasi di @rakit/sim-core

import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { CompileResult, SimEvent } from "@rakit/shared";
import {
  ArduinoUnoSim,
  HcSr04,
  Hx711LoadCell,
  Led,
  Potentiometer,
  PushButton,
  Servo,
  SolenoidMosfet,
  Tcs3200,
} from "@rakit/sim-core";
import { ArduinoCompiler, createServer, type ProjectBundle } from "../src/index.js";
import { resolveRepoRoot } from "../src/arduino-env.js";

function loadExampleSketch(name: string): { fileName: string; content: string } {
  const fileName = `${name}.ino`;
  const fullPath = path.join(resolveRepoRoot(), "examples", "sketches", name, fileName);
  return { fileName, content: readFileSync(fullPath, "utf8") };
}

describe("End-to-End: Compile example sketches -> simulate in ArduinoUnoSim", () => {
  let app: FastifyInstance;
  let compiler: ArduinoCompiler;

  async function compileSketch(name: string): Promise<string> {
    const { fileName, content } = loadExampleSketch(name);
    const res = await app.inject({
      method: "POST",
      url: "/api/compile",
      payload: {
        files: { [fileName]: content },
        fqbn: "arduino:avr:uno",
      },
    });
    expect(res.statusCode).toBe(200);
    const result = res.json<CompileResult>();
    if (!result.ok || !result.hex) {
      throw new Error(`Failed to compile ${name}: ${result.log}`);
    }
    return result.hex;
  }

  beforeAll(async () => {
    compiler = new ArduinoCompiler();
    const health = await compiler.getHealth();
    if (!health.ok) {
      throw new Error(
        `arduino-cli / arduino:avr core not ready for E2E tests (cliFound=${health.arduinoCli.found}, avrUnoInstalled=${health.cores.avrUnoInstalled})`,
      );
    }
    const created = await createServer({ compiler });
    app = created.app;
  }, 30_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it("Blink toggles D13 with ~1000 ms period", async () => {
    const hex = await compileSketch("Blink");
    const sim = new ArduinoUnoSim();
    const led = new Led({ id: "led13", pin: "D13" });
    sim.addPart(led);
    sim.send({ type: "load", hex });

    const events = sim.runFor(2300);
    const d13Rising = events.filter(
      (e): e is Extract<SimEvent, { type: "pin" }> =>
        e.type === "pin" && e.pin === "D13" && e.level === 1,
    );
    const d13Falling = events.filter(
      (e): e is Extract<SimEvent, { type: "pin" }> =>
        e.type === "pin" && e.pin === "D13" && e.level === 0,
    );

    expect(d13Rising.length).toBeGreaterThanOrEqual(2);
    expect(d13Falling.length).toBeGreaterThanOrEqual(2);

    const periodMs = d13Rising[1].simTimeMs - d13Rising[0].simTimeMs;
    expect(periodMs).toBeGreaterThan(960);
    expect(periodMs).toBeLessThan(1040);

    sim.dispose();
  }, 60_000);

  it("SerialEcho echoes text sent via serialWrite", async () => {
    const hex = await compileSketch("SerialEcho");
    const sim = new ArduinoUnoSim();
    let echoed = "";
    sim.on((e) => {
      if (e.type === "serial") echoed += e.text;
    });

    sim.send({ type: "load", hex });
    sim.runFor(50); // let setup() finish Serial.begin(9600)

    const payload = "Halo Rakit Studio!\n";
    sim.send({ type: "serialWrite", text: payload });
    sim.runFor(150);

    expect(echoed).toBe(payload);
    sim.dispose();
  }, 60_000);

  it("AnalogPot prints ADC value ~ position * 1023", async () => {
    const hex = await compileSketch("AnalogPot");
    const sim = new ArduinoUnoSim();
    const pot = new Potentiometer({ id: "potA0", pin: "A0", initialPosition: 0.75 });
    sim.addPart(pot);
    sim.send({ type: "load", hex });

    const collectLastPrintedNumber = (ms: number): number => {
      let buf = "";
      const unsub = sim.on((e) => {
        if (e.type === "serial") buf += e.text;
      });
      sim.runFor(ms);
      unsub();
      const lines = buf
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /^\d+$/.test(l));
      expect(lines.length).toBeGreaterThan(0);
      return parseInt(lines[lines.length - 1], 10);
    };

    const val75 = collectLastPrintedNumber(200);
    expect(Math.abs(val75 - Math.round(0.75 * 1023))).toBeLessThanOrEqual(4);

    sim.send({ type: "partInput", partId: "potA0", key: "position", value: 0.25 });
    const val25 = collectLastPrintedNumber(200);
    expect(Math.abs(val25 - Math.round(0.25 * 1023))).toBeLessThanOrEqual(4);

    sim.send({ type: "partInput", partId: "potA0", key: "position", value: 1.0 });
    const val100 = collectLastPrintedNumber(200);
    expect(Math.abs(val100 - 1023)).toBeLessThanOrEqual(2);

    sim.dispose();
  }, 60_000);

  it("ServoSweep moves servo angle from 0 to 180 degrees", async () => {
    const hex = await compileSketch("ServoSweep");
    const sim = new ArduinoUnoSim();
    const servo = new Servo({ id: "servoD9", pin: "D9" });
    sim.addPart(servo);
    sim.send({ type: "load", hex });

    const angles: number[] = [];
    sim.on((e) => {
      if (e.type === "partState" && e.partId === "servoD9" && typeof e.state.angle === "number") {
        angles.push(e.state.angle);
      }
    });

    // Setup takes 30 ms + 13 steps of 30 ms = ~420 ms for 0 -> 180
    sim.runFor(600);

    expect(angles.length).toBeGreaterThanOrEqual(5);
    const minAngle = Math.min(...angles);
    const maxAngle = Math.max(...angles);
    expect(minAngle).toBeLessThanOrEqual(5);
    expect(maxAngle).toBeGreaterThanOrEqual(175);

    // Verify upward progression from near-0 toward near-180
    const firstNearZeroIdx = angles.findIndex((a) => a <= 5);
    const firstNearMaxIdx = angles.findIndex((a) => a >= 175);
    expect(firstNearZeroIdx).toBeGreaterThanOrEqual(0);
    expect(firstNearMaxIdx).toBeGreaterThan(firstNearZeroIdx);

    sim.dispose();
  }, 60_000);

  it("ButtonLed turns on D13 LED while D2 button is pressed", async () => {
    const hex = await compileSketch("ButtonLed");
    const sim = new ArduinoUnoSim();
    const btn = new PushButton({ id: "btnD2", pin: "D2", pull: "pullup" });
    const led = new Led({ id: "ledD13", pin: "D13" });
    sim.setParts([btn, led]);
    sim.send({ type: "load", hex });

    sim.runFor(50);
    expect(sim.getPinLevel("D13")).toBe(0);
    expect(led.isOn()).toBe(false);

    sim.send({ type: "partInput", partId: "btnD2", key: "pressed", value: true });
    sim.runFor(50);
    expect(sim.getPinLevel("D13")).toBe(1);
    expect(led.isOn()).toBe(true);

    sim.send({ type: "partInput", partId: "btnD2", key: "pressed", value: false });
    sim.runFor(50);
    expect(sim.getPinLevel("D13")).toBe(0);
    expect(led.isOn()).toBe(false);

    sim.dispose();
  }, 60_000);

  it("LoadCell (HX711 library) calibrates via tare and reports input massGrams accurately", async () => {
    const hex = await compileSketch("LoadCell");
    const sim = new ArduinoUnoSim();
    const scale = new Hx711LoadCell({
      id: "scale1",
      doutPin: "D2",
      sckPin: "D3",
      initialMassGrams: 0,
      scaleCountsPerGram: 420,
      offsetCounts: 85_000,
      sampleRateHz: 10,
      noiseGrams: 0,
    });
    sim.addPart(scale);

    let serial = "";
    sim.on((e) => {
      if (e.type === "serial") serial += e.text;
    });

    sim.send({ type: "load", hex });
    // Setup does reset() + 1st read + tare(2) -> ~350 ms at 10 Hz
    sim.runFor(500);
    expect(serial).toContain("READY");

    // Place 120 g mass
    serial = "";
    sim.send({ type: "partInput", partId: "scale1", key: "massGrams", value: 120 });
    sim.runFor(500);

    const parseWeights = (txt: string) =>
      txt
        .split(/\r?\n/)
        .map((l) => /^WEIGHT:(-?\d+(?:\.\d+)?)$/.exec(l.trim()))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => parseFloat(m[1]));

    const w120 = parseWeights(serial);
    expect(w120.length).toBeGreaterThanOrEqual(1);
    expect(Math.abs(w120[w120.length - 1] - 120)).toBeLessThan(1.0);

    // Change mass to 45.5 g
    serial = "";
    sim.send({ type: "partInput", partId: "scale1", key: "massGrams", value: 45.5 });
    sim.runFor(500);

    const w45 = parseWeights(serial);
    expect(w45.length).toBeGreaterThanOrEqual(1);
    expect(Math.abs(w45[w45.length - 1] - 45.5)).toBeLessThan(1.0);

    sim.dispose();
  }, 60_000);

  it("ColorSensor (TCS3200 + pulseIn) distinguishes red, green, and yellow accurately", async () => {
    const hex = await compileSketch("ColorSensor");
    const sim = new ArduinoUnoSim();
    const color = new Tcs3200({
      id: "color1",
      s0Pin: "D4",
      s1Pin: "D5",
      s2Pin: "D6",
      s3Pin: "D7",
      outPin: "D8",
      r: 235,
      g: 30,
      b: 25,
    });
    sim.addPart(color);
    sim.send({ type: "load", hex });

    const sampleColorLine = (ms: number) => {
      let buf = "";
      const unsub = sim.on((e) => {
        if (e.type === "serial") buf += e.text;
      });
      sim.runFor(ms);
      unsub();
      // Take only complete newline-terminated lines so an in-flight UART line is never split mid-word
      const completedLines = buf
        .split(/\r?\n/)
        .slice(0, -1)
        .map((l) => l.trim())
        .filter((l) => /COLOR:(RED|GREEN|YELLOW|BLUE)$/.test(l));
      expect(completedLines.length).toBeGreaterThan(0);
      return completedLines[completedLines.length - 1];
    };

    // 1. Red
    const redLine = sampleColorLine(220);
    expect(redLine).toContain("COLOR:RED");

    // 2. Green
    sim.send({ type: "partInput", partId: "color1", key: "r", value: 35 });
    sim.send({ type: "partInput", partId: "color1", key: "g", value: 225 });
    sim.send({ type: "partInput", partId: "color1", key: "b", value: 40 });
    const greenLine = sampleColorLine(220);
    expect(greenLine).toContain("COLOR:GREEN");

    // 3. Yellow (high R & G, low B)
    sim.send({ type: "partInput", partId: "color1", key: "r", value: 235 });
    sim.send({ type: "partInput", partId: "color1", key: "g", value: 215 });
    sim.send({ type: "partInput", partId: "color1", key: "b", value: 25 });
    const yellowLine = sampleColorLine(220);
    expect(yellowLine).toContain("COLOR:YELLOW");

    sim.dispose();
  }, 60_000);

  it("Ultrasonic (HC-SR04) measures target distanceCm accurately via pulseIn", async () => {
    const hex = await compileSketch("Ultrasonic");
    const sim = new ArduinoUnoSim();
    const sonar = new HcSr04({
      id: "us1",
      trigPin: "D11",
      echoPin: "D12",
      initialDistanceCm: 25,
    });
    sim.addPart(sonar);
    sim.send({ type: "load", hex });

    const readLastDistance = (ms: number): number => {
      let buf = "";
      const unsub = sim.on((e) => {
        if (e.type === "serial") buf += e.text;
      });
      sim.runFor(ms);
      unsub();
      const matches = buf
        .split(/\r?\n/)
        .map((l) => /^DIST:(\d+(?:\.\d+)?)$/.exec(l.trim()))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => parseFloat(m[1]));
      expect(matches.length).toBeGreaterThan(0);
      return matches[matches.length - 1];
    };

    const d25 = readLastDistance(150);
    expect(Math.abs(d25 - 25)).toBeLessThan(1.5);

    sim.send({ type: "partInput", partId: "us1", key: "distanceCm", value: 85 });
    const d85 = readLastDistance(150);
    expect(Math.abs(d85 - 85)).toBeLessThan(2.0);

    sim.dispose();
  }, 60_000);

  it("Template sortir-tomat: 120 g red tomato -> MATANG BESAR (jalur 1), servo moves before solenoid stopper fires", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "rakit-e2e-sortir-"));
    const { app: projApp } = await createServer({
      compiler,
      projectStoreOptions: { projectsDir: tmpDir },
    });

    try {
      // 1. Instantiate project from examples/projects/sortir-tomat template via Projects API
      const createRes = await projApp.inject({
        method: "POST",
        url: "/api/projects",
        payload: { template: "sortir-tomat", id: "e2e-tomat" },
      });
      expect(createRes.statusCode).toBe(201);
      const bundle = createRes.json<ProjectBundle>();

      // 2. Compile template sketch.ino via /api/compile
      const compileRes = await projApp.inject({
        method: "POST",
        url: "/api/compile",
        payload: {
          files: { "sortir_tomat.ino": bundle.sketch },
          fqbn: "arduino:avr:uno",
        },
      });
      expect(compileRes.statusCode).toBe(200);
      const compiled = compileRes.json<CompileResult>();
      if (!compiled.ok || !compiled.hex) {
        throw new Error(`Failed to compile sortir-tomat template: ${compiled.log}`);
      }

      // 3. Load parts directly from project.json into ArduinoUnoSim
      const sim = new ArduinoUnoSim();
      sim.setParts(bundle.project.parts);
      expect(sim.getPart("servo1")).toBeInstanceOf(Servo);
      expect(sim.getPart("color1")).toBeInstanceOf(Tcs3200);
      expect(sim.getPart("scale1")).toBeInstanceOf(Hx711LoadCell);
      expect(sim.getPart("stopper1")).toBeInstanceOf(SolenoidMosfet);

      let serial = "";
      const timeline: Array<{ timeMs: number; partId: string; state: Record<string, number | boolean | string> }> = [];
      sim.on((e) => {
        if (e.type === "serial") serial += e.text;
        if (e.type === "partState") {
          timeline.push({ timeMs: sim.getSimTimeMs(), partId: e.partId, state: e.state });
        }
      });

      sim.send({ type: "load", hex: compiled.hex });

      // Wait until setup() finishes tare on empty scale (0 g)
      sim.runFor(500);
      expect(serial).toContain("READY: Sortir Tomat");

      // 4. Feed a 120 g ripe red tomato
      serial = "";
      timeline.length = 0;
      sim.send({ type: "partInput", partId: "scale1", key: "massGrams", value: 120 });
      sim.send({ type: "partInput", partId: "color1", key: "r", value: 235 });
      sim.send({ type: "partInput", partId: "color1", key: "g", value: 35 });
      sim.send({ type: "partInput", partId: "color1", key: "b", value: 30 });

      // Weight reading (~200 ms) + re-weigh until stable (2 × (250 ms + ~300 ms)) + colour (~20 ms) + servo settle (120 ms)
      // + solenoid pulse (500 ms) + release (80 ms). Sketch updated by Claude 2026-11-29 for the physics scene.
      sim.runFor(2600);

      // Verify classification matches reference logic (m >= 36 g, r-g >= 0.354, S' >= 0.653)
      expect(serial).toContain("MATANG BESAR -> jalur 1");
      expect(serial).toMatch(/Berat 120\.\d g/);

      // Verify actuator sequence: servo moves to jalur 1 (~45 deg) BEFORE solenoid extends, then solenoid retracts
      const servoToLane1 = timeline.find(
        (ev) => ev.partId === "servo1" && typeof ev.state.angle === "number" && Math.abs(ev.state.angle - 45) <= 3,
      );
      const solenoidExtended = timeline.find(
        (ev) => ev.partId === "stopper1" && ev.state.extended === true,
      );
      const solenoidRetractedAfter = timeline.find(
        (ev) =>
          ev.partId === "stopper1" &&
          ev.state.extended === false &&
          solenoidExtended !== undefined &&
          ev.timeMs > solenoidExtended.timeMs,
      );

      expect(servoToLane1).toBeDefined();
      expect(solenoidExtended).toBeDefined();
      expect(solenoidRetractedAfter).toBeDefined();
      expect(servoToLane1!.timeMs).toBeLessThan(solenoidExtended!.timeMs);

      const extendedDurationMs = solenoidRetractedAfter!.timeMs - solenoidExtended!.timeMs;
      expect(extendedDurationMs).toBeGreaterThan(450);
      expect(extendedDurationMs).toBeLessThan(580);

      // 5. Feed an unripe green tomato (60 g) -> MENTAH -> jalur 4, servo moves to ~165 deg
      serial = "";
      timeline.length = 0;
      sim.send({ type: "partInput", partId: "scale1", key: "massGrams", value: 60 });
      sim.send({ type: "partInput", partId: "color1", key: "r", value: 60 });
      sim.send({ type: "partInput", partId: "color1", key: "g", value: 205 });
      sim.send({ type: "partInput", partId: "color1", key: "b", value: 45 });

      sim.runFor(2600);
      expect(serial).toContain("MENTAH -> jalur 4");
      expect(
        timeline.some(
          (ev) =>
            ev.partId === "servo1" && typeof ev.state.angle === "number" && Math.abs(ev.state.angle - 165) <= 3,
        ),
      ).toBe(true);

      sim.dispose();
    } finally {
      await projApp.close();
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }, 120_000);
});
