// [Diubah oleh Codex - 2026-11-29] Mencatat asal scene JSON hasil generator
// Writes the demo Sortir Tomat scene into the project template (examples/projects/sortir-tomat/scene.json).
// Usage: npx tsx packages/world3d/demo/export-template-scene.ts
import { writeFileSync, readFileSync } from "node:fs";
import { createTomatoSorterScene } from "./tomato-scene";
import { migrateSceneDoc } from "../src/scene-types";

const dir = "examples/projects/sortir-tomat";
const scene = createTomatoSorterScene();
migrateSceneDoc(scene); // validate
writeFileSync(`${dir}/scene.json`, JSON.stringify({
  format: "rakit-scene",
  _comment: "// [Diubah oleh Codex - 2026-11-29] Loop conveyor dan material fisik. Dibuat oleh export-template-scene.ts.",
  ...scene,
}, null, 2) + "\n");

const projectPath = `${dir}/project.json`;
const project = JSON.parse(readFileSync(projectPath, "utf8"));
// Write (sim → 3D): "<partState>:<effect>". Read (3D physics sensor → sim input): "sensor:<input>".
project.bindings = [
  // Servo 0..180° → paddle −45..+45° (90° = straight through).
  { partId: "servo1", objectId: "diverter_arm", mapping: "angle:rotateZ", params: { scale: 0.5, offset: -45 } },
  // Solenoid energised → stopper gate drops 26 mm, status LED glows.
  { partId: "stopper1", objectId: "stopper_gate", mapping: "energized:offsetZ", params: { scale: -26 } },
  { partId: "stopper1", objectId: "led_status", mapping: "energized:glow", params: { on: 1.6 } },
  // Physics sensors feed the simulated HX711 and TCS3200.
  { partId: "scale1", objectId: "weigh_plate", mapping: "sensor:massGrams" },
  { partId: "color1", objectId: "color_zone", mapping: "sensor:rgb" },
];
const nextProject = JSON.stringify(project, null, 2) + "\n";
if (nextProject !== readFileSync(projectPath, "utf8")) writeFileSync(projectPath, nextProject);
console.log("objects:", scene.objects.length, "bindings:", project.bindings.length);
