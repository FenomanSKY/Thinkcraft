// [Diubah oleh Gemini - 2026-12-12] Gunakan path relatif akar repo (fileURLToPath) agar bebas path lokal hardcoded.
// [Diubah oleh Gemini - 2026-12-07] Verifikasi closed-loop 10 tomat penuh (arduino-cli compile + AVR8JS + Rapier3D Physics) untuk Sortir Tomat v5.0 Industrial.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ProjectFile } from "../packages/shared/src/index.js";
import { PhysicsEngine } from "../packages/world3d/src/physics/physics.js";
import type { SceneDoc } from "../packages/world3d/src/scene-types.js";
import { PhysicsClock } from "../packages/world3d/src/physics/clock.js";
import { bindingForSensor, bindingStates, sensorInputs, sensorSubscriptions } from "../apps/web/src/world/bindings.js";
import { solveCircuitNetlist } from "../apps/web/src/circuit/netlist.js";
import { createTimedSimulation } from "../apps/web/src/sim/timedSimulation.js";
import { PhysicsTimeline, simOwnsWorld, type PartStates } from "../apps/web/src/world/physicsTimeline.js";
import { ArduinoCompiler } from "../apps/server/src/compiler.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const projectDir = join(repoRoot, ".rakit", "projects", "sortir-tomat-v5-industrial");
const project = JSON.parse(readFileSync(join(projectDir, "project.json"), "utf8")) as ProjectFile;
const scene = JSON.parse(readFileSync(join(projectDir, "scene.json"), "utf8")) as SceneDoc;
const sketch = readFileSync(join(projectDir, "sketch.ino"), "utf8");

// Regression guard: solve full Breadboard + Passive DC Netlist just like Thinkcraft.exe store.ts!
const net = solveCircuitNetlist({
  parts: project.parts,
  wires: project.wires ?? [],
  layout: project.layout,
  simPins: { A3: 1 },
  simActive: true,
});
if (net.shortCircuits.length > 0) {
  console.error("SHORT CIRCUITS:", net.shortCircuits);
  process.exit(1);
}
if (net.unwiredParts.length > 0) {
  console.error("UNWIRED PARTS (would be skipped by Thinkcraft.exe store.ts):", JSON.stringify(net.unwiredParts.map((u) => ({ id: u.part.id, missing: u.missing }))));
  process.exit(1);
}
if (net.warnings.length > 0) {
  console.error("ELECTRICAL WARNINGS (e.g. LED over-current):", JSON.stringify(net.warnings));
  process.exit(1);
}
const ledDiag = net.partDiagnostics.led1;
if (!ledDiag || ledDiag.status !== "ok" || ledDiag.seriesOhms !== 220) {
  console.error("LED SERIES RESISTOR CHECK FAILED:", JSON.stringify(ledDiag));
  process.exit(1);
}
const simParts = net.resolvedParts;
if (!simParts.some((p) => p.id === "estop1" && p.pins.pin === "D12")) {
  console.error("E-STOP (D12) NOT RESOLVED IN NETLIST!");
  process.exit(1);
}
console.log(
  `0. Circuit Netlist DC check PASS: ${simParts.length} active parts resolved, 0 shorts, 0 warnings, led1=${ledDiag.currentMa?.toFixed(1)} mA via ${ledDiag.seriesOhms} Ohm, estop1=D12`,
);

const cacheDir = join(repoRoot, "logs");
mkdirSync(cacheDir, { recursive: true });
const cacheFile = join(cacheDir, "sortir-v5-hex.json");
const sha = createHash("sha256").update(sketch).digest("hex");
let hex = "";
if (existsSync(cacheFile)) {
  const cached = JSON.parse(readFileSync(cacheFile, "utf8")) as { sha: string; hex: string };
  if (cached.sha === sha && cached.hex) hex = cached.hex;
}
if (!hex) {
  console.log("1. Compiling Sortir Tomat v5.0 Industrial sketch via arduino-cli...");
  const compiler = new ArduinoCompiler();
  const compiled = await compiler.compile({ files: { "sketch.ino": sketch } });
  if (!compiled.ok || !compiled.hex) {
    console.error("COMPILE FAILED:\n", compiled.log);
    process.exit(1);
  }
  hex = compiled.hex;
  writeFileSync(cacheFile, JSON.stringify({ sha, hex }), "utf8");
  console.log(`   Compiled OK (${compiled.flashBytes} B flash, ${compiled.ramBytes} B RAM, ${compiled.durationMs} ms)`);
} else {
  console.log("1. Using cached compiled hex for sketch.ino");
}

console.log("2. Running closed-loop AVR8JS + Rapier3D physics simulation for 10 tomatoes...");
const physics = await PhysicsEngine.create(scene);
physics.setSensors(sensorSubscriptions(project.bindings, simParts));

let serial = "";
let latestLcdText = "";
let maxInSensorZone = 0;
let maxZoneTimeMs = 0;
let lastTraceMs = -1000;
const zoneViolations: string[] = [];

const traceMode = process.env.TRACE_ONLY === "1";
const crossings = new Map<string, Record<string, number>>();
let beltSpeedSample: number | undefined;
let lastDiagMs = -1000;

const clock = new PhysicsClock(
  () => true,
  (dt) => {
    physics.step(dt);
    const nowMs = Math.round(physics.time * 1000);
    // Check sensor zone occupancy (Force pad X=-222 through Laser X=-10)
    const snaps = physics.bodySnapshots().filter((b) => b.id.startsWith("tomato_"));
    if (traceMode) {
      for (const s of snaps) {
        const rec = crossings.get(s.id) ?? {};
        for (const xMark of [-8, 83, 218, 353, 488]) {
          const k = `x${xMark}`;
          if (rec[k] === undefined && s.position[0] >= xMark) {
            rec[k] = nowMs;
            crossings.set(s.id, rec);
          }
        }
      }
      if (nowMs - lastDiagMs >= 2000) {
        lastDiagMs = nowMs;
        const t1 = snaps.find((b) => b.id === "tomato_01");
        const t2 = snaps.find((b) => b.id === "tomato_02");
        console.log(
          `[DIAG t=${nowMs}ms] beltCmd=${beltSpeedSample?.toFixed(1)} | t01=(${t1?.position.map((n) => n.toFixed(1)).join(",")}) | t02=(${t2?.position.map((n) => n.toFixed(1)).join(",")})`,
        );
      }
    }
    const inZone = snaps.filter((b) => b.position[0] > -226 && b.position[0] < -10 && b.position[2] > 60);
    if (inZone.length > maxInSensorZone) {
      maxInSensorZone = inZone.length;
      maxZoneTimeMs = Math.round(physics.time * 1000);
    }
    if (inZone.length > 1 && Math.round(physics.time * 1000) - lastTraceMs >= 500) {
      lastTraceMs = Math.round(physics.time * 1000);
      zoneViolations.push(`t=${lastTraceMs}ms inZone=${inZone.map((b) => `${b.id}@${b.position[0].toFixed(1)}`).join(",")}`);
    }
    for (const reading of physics.drainSensorEvents()) {
      const binding = bindingForSensor(project.bindings, reading);
      if (!binding) continue;
      const part = simParts.find((p) => p.id === binding.partId);
      for (const [key, value] of sensorInputs(binding, reading, part?.kind)) {
        worker.send({ type: "partInput", partId: binding.partId, key, value });
      }
    }
  },
);

const worldShim = {
  setPhysicsRunning() {},
  resetPhysics() {},
  advancePhysics(seconds: number | null, apply?: () => void) {
    clock.advance(seconds, apply);
  },
};

const timeline = new PhysicsTimeline(
  worldShim,
  { state: "idle", timeMs: 0, partStates: {} },
  (parts: PartStates, state) => {
    const states = simOwnsWorld(state) ? bindingStates(project.bindings, parts, scene) : new Map();
    for (const [id, st] of states) {
      if ("conveyorSpeedMmS" in st) {
        if (id === "conveyor_belt") beltSpeedSample = st.conveyorSpeedMmS;
        physics.setConveyorSpeed(id, st.conveyorSpeedMmS);
      }
      if (st.position || st.rotationDeg) {
        const obj = scene.objects.find((o) => o.id === id);
        if (obj) physics.setKinematic(id, st.position ?? obj.transform.position, st.rotationDeg ?? obj.transform.rotationDeg);
      }
    }
    if (typeof parts.lcd1?.text === "string") latestLcdText = parts.lcd1.text;
  },
  () => {},
);

const worker = createTimedSimulation(({ events, ...batch }) => {
  for (const ev of events) {
    if (ev.type === "serial") serial += ev.text;
  }
  timeline.ingest(batch);
});

worker.send({ type: "setParts", parts: simParts });
worker.send({ type: "load", hex });
worker.send({ type: "start" });

const SIM_MS = traceMode ? 20_000 : 68_000;
for (let t = 0; worker.sim.getSimTimeMs() < SIM_MS; t++) {
  worker.sim.runFor(16);
  let drained = false;
  clock.advance(0, () => { drained = true; });
  while (!drained) clock.flush();
  if (serial.includes("DONE:") && worker.sim.getSimTimeMs() > 25_000) {
    // Allow 8 more seconds for final tomatoes to settle into bins
    const extraEnd = worker.sim.getSimTimeMs() + 7500;
    while (worker.sim.getSimTimeMs() < extraEnd) {
      worker.sim.runFor(16);
      let d2 = false;
      clock.advance(0, () => { d2 = true; });
      while (!d2) clock.flush();
    }
    break;
  }
}

const finalTomatoes = physics
  .bodySnapshots()
  .filter((b) => b.id.startsWith("tomato_"))
  .sort((a, b) => a.id.localeCompare(b.id));

worker.sim.dispose();
physics.dispose();

console.log("\n=== SERIAL OUTPUT ===");
console.log(serial.trim());
console.log("\n=== LCD 16x2 FINAL ===");
console.log(latestLcdText || "(empty)");
console.log(`\n=== SENSOR ZONE OCCUPANCY ===\nMax simultaneous tomatoes in 3-sensor zone: ${maxInSensorZone} (at t=${maxZoneTimeMs} ms)`);
if (zoneViolations.length) console.log("Zone overlap samples:\n  " + zoneViolations.slice(0, 12).join("\n  "));

const expectedBins: Record<string, number> = {
  tomato_01: 1, // Merah Besar -> Grade A (Bin 1)
  tomato_02: 3, // Hijau Sedang -> Mentah (Bin 3)
  tomato_03: 4, // Merah Busuk -> Reject (Bin 4)
  tomato_04: 2, // Oranye Sedang -> Grade B (Bin 2)
  tomato_05: 2, // Merah Kecil -> Grade B (Bin 2)
  tomato_06: 1, // Merah Besar -> Grade A (Bin 1)
  tomato_07: 3, // Hijau Besar -> Mentah (Bin 3)
  tomato_08: 4, // Oranye Busuk -> Reject (Bin 4)
  tomato_09: 1, // Merah Besar -> Grade A (Bin 1)
  tomato_10: 2, // Oranye Besar -> Grade B (Bin 2)
};

const binCenters = [
  { bin: 1, x: 110 },
  { bin: 2, x: 245 },
  { bin: 3, x: 380 },
  { bin: 4, x: 515 },
];

function detectPhysicalBin(pos: [number, number, number]): number | string {
  const [x, y, z] = pos;
  if (y < -48 && y > -178 && z < 75) {
    for (const b of binCenters) {
      if (Math.abs(x - b.x) <= 56) return b.bin;
    }
  }
  return `OUTSIDE (x=${x.toFixed(1)}, y=${y.toFixed(1)}, z=${z.toFixed(1)})`;
}

console.log("\n=== FINAL PHYSICAL POSITIONS (10 TOMATOES) ===");
let passCount = 0;
for (const snap of finalTomatoes) {
  const want = expectedBins[snap.id];
  const got = detectPhysicalBin(snap.position);
  const ok = got === want;
  if (ok) passCount++;
  console.log(
    `  ${ok ? "PASS" : "FAIL"} ${snap.id}: want Bin ${want}, got Bin ${got} | pos=[${snap.position.map((n) => n.toFixed(1)).join(", ")}]`,
  );
}

if (traceMode) {
  console.log("\n=== CROSSING TIMES (ms) ===");
  for (const [id, rec] of [...crossings.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    console.log(`  ${id}:`, JSON.stringify(rec));
  }
}
console.log(`\nRESULT: ${passCount}/10 tomatoes physically sorted into exact target bin! maxInSensorZone=${maxInSensorZone}`);
if (passCount !== 10 || maxInSensorZone > 1) {
  process.exit(1);
}
