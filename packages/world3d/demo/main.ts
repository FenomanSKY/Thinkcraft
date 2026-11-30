// [Diubah oleh Gemini - 2026-11-29] Driver demo interaktif @rakit/world3d (menguji semua API & simulasi koordinator undo/redo)
import {
  applyCommand,
  createEmptySceneDoc,
  createWorld,
  revertCommand,
  type ParametricShapeKind,
  type SnapStepMm,
  type WorldCommand,
  type WorldController,
} from "../src/index.js";
import { createDesignBracketScene, createTomatoSorterScene } from "./tomato-scene.js";

const viewportEl = document.getElementById("viewport")!;
const world = createWorld(viewportEl, { mode: "world", units: "mm", snapMm: 1 });

// Riwayat undo/redo dipegang oleh koordinator (demo), BUKAN di dalam world3d
const undoStack: WorldCommand[] = [];
const redoStack: WorldCommand[] = [];

const statusEl = document.getElementById("status-line")!;
const statsEl = document.getElementById("scene-stats")!;
const listEl = document.getElementById("object-list")!;
const btnUndo = document.getElementById("btn-undo") as HTMLButtonElement;
const btnRedo = document.getElementById("btn-redo") as HTMLButtonElement;
const btnModeWorld = document.getElementById("btn-mode-world") as HTMLButtonElement;
const btnModeDesign = document.getElementById("btn-mode-design") as HTMLButtonElement;
const btnCamOrbit = document.getElementById("btn-cam-orbit") as HTMLButtonElement;
const btnCamFly = document.getElementById("btn-cam-fly") as HTMLButtonElement;
const btnProj = document.getElementById("btn-proj") as HTMLButtonElement;
const btnTheme = document.getElementById("btn-theme") as HTMLButtonElement;
const inpL = document.getElementById("inp-l") as HTMLInputElement;
const inpW = document.getElementById("inp-w") as HTMLInputElement;
const inpH = document.getElementById("inp-h") as HTMLInputElement;

function setStatus(msg: string): void {
  statusEl.textContent = msg;
}

function refreshUi(): void {
  const doc = world.getScene();
  const sel = world.getSelection();
  statsEl.innerHTML = `Objects: <b>${doc.objects.length}</b> · Selected: <b>${sel.length}</b> · Undo: <b>${undoStack.length}</b>`;
  btnUndo.disabled = undoStack.length === 0;
  btnRedo.disabled = redoStack.length === 0;

  listEl.innerHTML = "";
  for (const obj of doc.objects) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `obj-item${sel.includes(obj.id) ? " active" : ""}`;
    b.dataset.objId = obj.id;
    const tag = obj.role === "hole" ? "HOLE" : obj.kind.toUpperCase();
    b.innerHTML = `<span>${obj.name}</span><small>${tag}</small>`;
    b.addEventListener("click", (e) => {
      if (e.shiftKey) {
        const next = sel.includes(obj.id) ? sel.filter((id) => id !== obj.id) : [...sel, obj.id];
        world.select(next);
      } else {
        world.select([obj.id]);
      }
    });
    listEl.appendChild(b);
  }

  const primary = doc.objects.find((o) => o.id === sel.at(-1));
  if (primary) {
    inpL.value = String(Number(primary.dimensions[0].toFixed(1)));
    inpW.value = String(Number(primary.dimensions[1].toFixed(1)));
    inpH.value = String(Number(primary.dimensions[2].toFixed(1)));
  }
}

world.on("command", (cmd) => {
  undoStack.push(cmd);
  redoStack.length = 0;
  setStatus(`Command: ${cmd.label}`);
  refreshUi();
});

world.on("select", () => refreshUi());

world.on("cameraChange", (cam) => {
  btnCamOrbit.classList.toggle("active", cam.mode === "orbit");
  btnCamFly.classList.toggle("active", cam.mode === "fly");
  btnProj.textContent = cam.projection === "perspective" ? "Perspective" : "Orthographic";
});

world.on("error", ({ message }) => setStatus(`Error: ${message}`));

// Muat scene Sortir Tomat awal
world.setScene(createTomatoSorterScene());
world.select(["diverter_arm"]);
world.fit("all");
refreshUi();

// ---------- Tombol Topbar ----------

btnModeWorld.addEventListener("click", () => {
  world.setMode("world");
  btnModeWorld.classList.add("active");
  btnModeDesign.classList.remove("active");
  refreshUi();
});

btnModeDesign.addEventListener("click", () => {
  world.setMode("design");
  btnModeDesign.classList.add("active");
  btnModeWorld.classList.remove("active");
  refreshUi();
});

btnCamOrbit.addEventListener("click", () => world.setCameraMode("orbit"));
btnCamFly.addEventListener("click", () => world.setCameraMode("fly"));

let currentProj: "perspective" | "orthographic" = "perspective";
btnProj.addEventListener("click", () => {
  currentProj = currentProj === "perspective" ? "orthographic" : "perspective";
  world.setProjection(currentProj);
});

document.getElementById("btn-fit-sel")!.addEventListener("click", () => world.fit("selection"));
document.getElementById("btn-fit-all")!.addEventListener("click", () => world.fit("all"));

btnUndo.addEventListener("click", () => {
  const cmd = undoStack.pop();
  if (!cmd) return;
  const prev = revertCommand(world.getScene(), cmd);
  redoStack.push(cmd);
  world.setScene(prev);
  setStatus(`Undo: ${cmd.label}`);
  refreshUi();
});

btnRedo.addEventListener("click", () => {
  const cmd = redoStack.pop();
  if (!cmd) return;
  const next = applyCommand(world.getScene(), cmd);
  undoStack.push(cmd);
  world.setScene(next);
  setStatus(`Redo: ${cmd.label}`);
  refreshUi();
});

btnTheme.addEventListener("click", () => {
  const isLight = document.documentElement.getAttribute("data-theme") === "light";
  document.documentElement.setAttribute("data-theme", isLight ? "dark" : "light");
  btnTheme.textContent = isLight ? "Light theme" : "Dark theme";
  world.refreshTheme();
});

// ---------- Presets ----------

document.getElementById("btn-preset-tomato")!.addEventListener("click", () => {
  undoStack.length = 0;
  redoStack.length = 0;
  world.setMode("world");
  btnModeWorld.classList.add("active");
  btnModeDesign.classList.remove("active");
  world.setScene(createTomatoSorterScene());
  world.select(["diverter_arm"]);
  world.fit("all");
  setStatus("Loaded Sortir Tomat scene.");
  refreshUi();
});

document.getElementById("btn-preset-design")!.addEventListener("click", () => {
  undoStack.length = 0;
  redoStack.length = 0;
  world.setMode("design");
  btnModeDesign.classList.add("active");
  btnModeWorld.classList.remove("active");
  world.setScene(createDesignBracketScene());
  world.select(["mounting_bore"]);
  world.fit("all");
  setStatus("Loaded Design Bracket preset.");
  refreshUi();
});

document.getElementById("btn-clear")!.addEventListener("click", () => {
  undoStack.length = 0;
  redoStack.length = 0;
  world.setScene(createEmptySceneDoc(1));
  setStatus("Cleared scene.");
  refreshUi();
});

// ---------- Shapes & CAD Ops ----------

const selShape = document.getElementById("sel-shape") as HTMLSelectElement;
document.getElementById("btn-add-shape")!.addEventListener("click", () => {
  const kind = selShape.value as ParametricShapeKind;
  world.addShape(kind);
});

document.getElementById("btn-add-box")!.addEventListener("click", () => {
  world.addShape("box", [0, 0, 0], { dimensions: [30, 30, 20] });
});

document.getElementById("btn-add-hole-cyl")!.addEventListener("click", () => {
  world.addShape("cylinder", [0, 0, -2], {
    name: "Hole Cylinder",
    dimensions: [14, 14, 24],
    role: "hole",
    color: "#85a9ad",
  });
});

document.getElementById("btn-role-solid")!.addEventListener("click", () => {
  const sel = world.getSelection();
  if (sel.length) world.setRole(sel, "solid");
});

document.getElementById("btn-role-hole")!.addEventListener("click", () => {
  const sel = world.getSelection();
  if (sel.length) world.setRole(sel, "hole");
});

document.getElementById("btn-group")!.addEventListener("click", async () => {
  const sel = world.getSelection();
  const ids = sel.length >= 2 ? sel : world.getScene().objects.slice(-2).map((o) => o.id);
  const res = await world.group(ids);
  if (res) setStatus(`Grouped -> ${res.name}`);
  refreshUi();
});

document.getElementById("btn-ungroup")!.addEventListener("click", () => {
  const id = world.getSelection().at(-1);
  if (id) world.ungroup(id);
});

document.getElementById("btn-dup")!.addEventListener("click", () => world.duplicate());
document.getElementById("btn-mirror")!.addEventListener("click", () => world.mirror("x"));
document.getElementById("btn-align")!.addEventListener("click", () => world.align(world.getSelection(), "x", "center"));
document.getElementById("btn-array")!.addEventListener("click", () => {
  const id = world.getSelection().at(-1);
  if (id) world.array(id, 3, [28, 0, 0]);
});
document.getElementById("btn-remove")!.addEventListener("click", () => world.remove(world.getSelection()));

document.getElementById("sel-snap")!.addEventListener("change", (e) => {
  const v = Number((e.target as HTMLSelectElement).value) as SnapStepMm;
  world.setSnap(v);
});

const toolBtns = {
  select: document.getElementById("btn-tool-select")!,
  translate: document.getElementById("btn-tool-move")!,
  rotate: document.getElementById("btn-tool-rotate")!,
};
for (const [k, btn] of Object.entries(toolBtns)) {
  btn.addEventListener("click", () => {
    world.setTool(k as "select" | "translate" | "rotate");
    Object.entries(toolBtns).forEach(([tk, tb]) => tb.classList.toggle("active", tk === k));
  });
}

document.getElementById("btn-apply-dims")!.addEventListener("click", () => {
  const id = world.getSelection().at(-1);
  if (!id) return;
  world.updateObject(id, {
    dimensions: [Number(inpL.value) || 10, Number(inpW.value) || 10, Number(inpH.value) || 10],
  });
});

// ---------- Simulasi Runtime (tanpa command) ----------

const rngServo = document.getElementById("rng-servo") as HTMLInputElement;
const servoVal = document.getElementById("servo-deg-val")!;
rngServo.addEventListener("input", () => {
  const deg = Number(rngServo.value);
  servoVal.textContent = `${deg}°`;
  world.setObjectState("diverter_arm", { rotationDeg: [0, 0, deg] });
});

let ledGlowing = false;
document.getElementById("btn-led-toggle")!.addEventListener("click", () => {
  ledGlowing = !ledGlowing;
  world.setObjectState("led_status", {
    color: ledGlowing ? "#6cff9a" : "#6ad19b",
    glow: ledGlowing ? 1.5 : 0,
  });
});

document.getElementById("btn-rt-clear")!.addEventListener("click", () => {
  ledGlowing = false;
  rngServo.value = "0";
  servoVal.textContent = "0°";
  world.clearObjectState();
});

// ---------- Impor / Ekspor Contoh ----------

const SAMPLE_STL_ASCII = `solid sample_block
  facet normal 0 0 -1
    outer loop
      vertex -10 -10 0
      vertex 10 10 0
      vertex 10 -10 0
    endloop
  endfacet
  facet normal 0 0 -1
    outer loop
      vertex -10 -10 0
      vertex -10 10 0
      vertex 10 10 0
    endloop
  endfacet
  facet normal 0 0 1
    outer loop
      vertex -10 -10 15
      vertex 10 -10 15
      vertex 10 10 15
    endloop
  endfacet
  facet normal 0 0 1
    outer loop
      vertex -10 -10 15
      vertex 10 10 15
      vertex -10 10 15
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex -10 -10 0
      vertex 10 -10 0
      vertex 10 -10 15
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex -10 -10 0
      vertex 10 -10 15
      vertex -10 -10 15
    endloop
  endfacet
  facet normal 1 0 0
    outer loop
      vertex 10 -10 0
      vertex 10 10 0
      vertex 10 10 15
    endloop
  endfacet
  facet normal 1 0 0
    outer loop
      vertex 10 -10 0
      vertex 10 10 15
      vertex 10 -10 15
    endloop
  endfacet
  facet normal 0 1 0
    outer loop
      vertex 10 10 0
      vertex -10 10 0
      vertex -10 10 15
    endloop
  endfacet
  facet normal 0 1 0
    outer loop
      vertex 10 10 0
      vertex -10 10 15
      vertex 10 10 15
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex -10 10 0
      vertex -10 -10 0
      vertex -10 -10 15
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex -10 10 0
      vertex -10 -10 15
      vertex -10 10 15
    endloop
  endfacet
endsolid sample_block`;

const SAMPLE_OBJ = `# Sample cube 1.5 cm
v -0.75 -0.75 0
v 0.75 -0.75 0
v 0.75 0.75 0
v -0.75 0.75 0
v -0.75 -0.75 1.5
v 0.75 -0.75 1.5
v 0.75 0.75 1.5
v -0.75 0.75 1.5
f 1 3 2
f 1 4 3
f 5 6 7 8
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f 4 1 5 8`;

document.getElementById("btn-import-stl")!.addEventListener("click", async () => {
  const bytes = new TextEncoder().encode(SAMPLE_STL_ASCII);
  const imported = await world.importMesh({
    fileName: "sample-block.stl",
    data: bytes,
    unit: "mm",
    scale: 1,
    position: [0, 75, 0],
  });
  setStatus(`Imported ${imported.name} (${imported.dimensions.join("×")} mm)`);
});

document.getElementById("btn-import-obj")!.addEventListener("click", async () => {
  const bytes = new TextEncoder().encode(SAMPLE_OBJ);
  const imported = await world.importMesh({
    fileName: "sample-cube.obj",
    data: bytes,
    unit: "cm",
    scale: 1,
    position: [45, 75, 0],
  });
  setStatus(`Imported ${imported.name} (${imported.dimensions.join("×")} mm)`);
});

document.getElementById("btn-export-stl")!.addEventListener("click", () => {
  const stl = world.exportMesh("stl") as string;
  setStatus(`Exported STL ASCII (${stl.length} chars)`);
});

document.getElementById("btn-export-obj")!.addEventListener("click", () => {
  const obj = world.exportMesh("obj") as string;
  setStatus(`Exported OBJ (${obj.length} chars)`);
});

// Ekspose handle untuk inspeksi & uji otomatis Playwright
declare global {
  interface Window {
    __world?: WorldController;
    __demoUndoStack?: WorldCommand[];
    __demoRedoStack?: WorldCommand[];
  }
}
window.__world = world;
window.__demoUndoStack = undoStack;
window.__demoRedoStack = redoStack;
