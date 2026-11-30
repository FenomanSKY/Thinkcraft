// Repro: sortir-tomat in real-time mode (start) vs runFor. Run with: npx tsx apps/web/e2e/repro-sortir-realtime.ts (needs apps/server running)
import { readFileSync } from "node:fs";
import { ArduinoUnoSim } from "../../../packages/sim-core/src/index.js";

const dir = "examples/projects/sortir-tomat";
const project = JSON.parse(readFileSync(`${dir}/project.json`, "utf8"));
const sketch = readFileSync(`${dir}/sketch.ino`, "utf8");
const res = await fetch("http://127.0.0.1:5174/api/compile", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ files: { "sketch.ino": sketch } }),
});
const { hex, ok } = (await res.json()) as { hex: string; ok: boolean };
if (!ok) throw new Error("compile failed");

const shared = new ArduinoUnoSim();
shared.send({ type: "load", hex });
shared.send({ type: "start" });
await new Promise((r) => setTimeout(r, 1500));
shared.send({ type: "pause" });
shared.send({ type: "stop" });
for (const mode of ["mass0-then-120", "color-first-then-mass"] as const) {
  const sim = mode === "reused-after-stop" ? shared : new ArduinoUnoSim();
  let serial = "";
  let ready = "";
  sim.on((e) => {
    if (e.type === "serial") serial += e.text;
    if (e.type === "partState" && e.partId === "scale1" && "ready" in e.state) ready = String(e.state.ready);
  });
  sim.setParts(project.parts);
  const inputs = () => {
    sim.send({ type: "partInput", partId: "scale1", key: "massGrams", value: 120 });
    sim.send({ type: "partInput", partId: "color1", key: "r", value: 200 });
    sim.send({ type: "partInput", partId: "color1", key: "g", value: 40 });
    sim.send({ type: "partInput", partId: "color1", key: "b", value: 30 });
  };
  if (mode === "realtime-input-before-load") inputs();
  sim.send({ type: "load", hex });
  if (mode === "after-load-before-start") inputs();
  if (mode === "mass0-then-120" || mode === "reused-after-stop") sim.send({ type: "partInput", partId: "scale1", key: "massGrams", value: 0 });
  if (mode === "runFor") {
    sim.runFor(1500);
    inputs();
    sim.runFor(4000);
  } else {
    sim.send({ type: "start" });
    await new Promise((r) => setTimeout(r, 1500));
    if (mode === "color-first-then-mass") {
      sim.send({ type: "partInput", partId: "color1", key: "r", value: 200 });
      sim.send({ type: "partInput", partId: "color1", key: "g", value: 40 });
      sim.send({ type: "partInput", partId: "color1", key: "b", value: 30 });
      await new Promise((r) => setTimeout(r, 1500));
    }
    inputs();
    await new Promise((r) => setTimeout(r, 5000));
    sim.send({ type: "pause" });
  }
  const lines = serial.split(/\r?\n/).filter(Boolean);
  console.log(`[${mode}] lines=${lines.length} lastReady=${ready} last=${lines.at(-1)?.slice(0, 110)}`);
  sim.dispose();
}
