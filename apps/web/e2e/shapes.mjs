// [Diubah oleh Codex - 2026-11-29] Browser coverage for direct modeling and its undo history.
// Run with the local dev servers: node apps/web/e2e/shapes.mjs [outDir]
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("console", (message) => {
  if (message.type() === "error" && !/favicon|DevTools|GPU stall|WebGL/i.test(message.text())) errors.push(message.text());
});
const read = () => page.evaluate(() => {
  const s = window.__rakit.getState();
  return { objects: s.doc.scene.objects, selected: s.worldSelection };
});
const object = async (id) => (await read()).objects.find((obj) => obj.id === id);
const selected = async () => {
  const scene = await read();
  const result = scene.objects.find((obj) => obj.id === scene.selected.at(-1));
  assert.ok(result, "The last object is selected");
  return result;
};
const tool = (name) => page.getByRole("toolbar", { name: "Shape tools" }).getByRole("button", { name, exact: true });
const palette = (name) => page.getByRole("region", { name: "Shapes" }).getByRole("button", { name, exact: true });
const preset = (name) => page.getByRole("button", { name, exact: true }).click();
const handle = (key) => page.locator(`[data-handle="${key}"]`);
const dimensions = () => page.locator(".rk3d-dimension");
const corner = (x, y) => center(handle(`size:corner:${x}:${y}`));
const plus = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const minus = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const times = (a, scalar) => ({ x: a.x * scalar, y: a.y * scalar });

async function center(locator) {
  await locator.waitFor({ state: "visible" });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const rect = await locator.boundingBox();
  assert.ok(rect);
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

async function drag(from, to, modifier) {
  if (modifier) await page.keyboard.down(modifier);
  try {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 14 });
    await page.mouse.up();
  } finally {
    if (modifier) await page.keyboard.up(modifier);
  }
}

async function undoTo(before) {
  await page.keyboard.press("Control+z");
  assert.deepEqual(await object(before.id), before, "One undo restores the complete object");
  await page.waitForFunction((size) => size.every((value, i) => Number(document.querySelector(`[data-dimension="${i}"]`)?.getAttribute("data-value")) === value), before.dimensions);
}

async function enterSize(axis, value) {
  const label = { X: "L", Y: "W", Z: "H" }[axis];
  await page.getByRole("button", { name: `Edit dimension ${label}`, exact: true }).click();
  const input = page.getByRole("spinbutton", { name: `Set size ${axis}` });
  await input.fill(String(value));
  await input.press("Enter");
  await input.waitFor({ state: "hidden" });
}

async function topBasis() {
  const origin = await corner(-1, -1);
  const across = await corner(1, -1);
  const back = await corner(-1, 1);
  const { dimensions: [w, d] } = await selected();
  const x = times(minus(across, origin), 1 / w);
  const y = times(minus(back, origin), 1 / d);
  const throughCenter = plus(origin, plus(times(x, w / 2), times(y, d / 2)));
  return { origin, x, y, throughCenter };
}

try {
  await page.goto(process.env.RAKIT_URL ?? "http://127.0.0.1:5173/");
  await page.getByRole("button", { name: /Starter sandbox/ }).click();
  await page.getByRole("tab", { name: "World", exact: true }).click();
  const dock = page.getByRole("button", { name: "Code and output panel" });
  if (await dock.getAttribute("aria-pressed") === "true") await dock.click();
  const library = page.getByRole("button", { name: "Library panel" });
  if (await library.getAttribute("aria-pressed") === "false") await library.click();
  await page.getByRole("tab", { name: "Objects", exact: true }).click();
  assert.equal(await page.locator(".lib-shape").count(), 17);
  await page.screenshot({ path: join(out, "shapes-panel.png") });
  await preset("TOP view");
  await palette("Box").click();
  const box = await selected();
  assert.equal(box.shape, "box");
  assert.deepEqual(box.transform.position, [0, 0, 0], "Palette click uses the center of the workplane");
  await page.getByRole("button", { name: "Fit", exact: true }).click();

  const { x, y, throughCenter } = await topBasis();
  const face = plus(throughCenter, plus(times(x, 3), times(y, 3)));
  const blank = plus(throughCenter, times(x, -16));
  await page.mouse.click(blank.x, blank.y);
  assert.deepEqual((await read()).selected, []);
  await page.mouse.click(face.x, face.y);
  assert.equal((await selected()).id, box.id);
  const movedTo = plus(face, plus(times(x, 8), times(y, -5)));
  await drag(face, movedTo);
  const moved = await selected();
  assert.deepEqual(moved.transform.position, [8, -5, 0], "Body drag moves on the snapped XY workplane");
  await undoTo(box);
  console.log("Body drag: +8 mm X, −5 mm Y; undo OK");

  const shiftTo = plus(face, plus(times(x, 8), times(y, 3)));
  await drag(face, shiftTo, "Shift");
  assert.deepEqual((await selected()).transform.position, [8, 0, 0]);
  await undoTo(box);

  const farCorner = await corner(1, 1);
  await drag(farCorner, plus(farCorner, plus(times(x, 6), times(y, 4))));
  let resized = await selected();
  assert.deepEqual(resized.dimensions, [30, 28, 24]);
  assert.deepEqual(resized.transform.position, [3, 2, 0], "The opposite corner stays fixed");
  await undoTo(box);
  console.log("Corner drag: 24×24 → 30×28 mm; undo OK");

  await drag(farCorner, plus(farCorner, plus(times(x, 3), times(y, 3))), "Alt");
  resized = await selected();
  assert.deepEqual(resized.dimensions, [30, 30, 24]);
  assert.deepEqual(resized.transform.position, box.transform.position, "Alt preserves the center");
  await undoTo(box);

  const edge = await center(handle("size:edge:1:0"));
  await drag(edge, plus(edge, times(x, 4)));
  assert.deepEqual((await selected()).dimensions, [28, 24, 24]);
  await undoTo(box);

  const rotateZ = await center(handle("rot:2"));
  const offset = minus(rotateZ, throughCenter);
  const theta = Math.PI / 6;
  const rotatedTo = plus(throughCenter, {
    x: offset.x * Math.cos(theta) - offset.y * Math.sin(theta),
    y: offset.x * Math.sin(theta) + offset.y * Math.cos(theta),
  });
  await drag(rotateZ, rotatedTo);
  assert.equal(Math.abs((await selected()).transform.rotationDeg[2]), 30, "Rotation snaps to 15° increments");
  await undoTo(box);

  await preset("Iso");
  await page.getByRole("button", { name: "Persp", exact: true }).click();
  const top = await center(handle("size:top"));
  const bottom = times(plus(await corner(-1, -1), await corner(1, 1)), 0.5);
  const z = times(minus(top, bottom), 1 / box.dimensions[2]);
  await drag(top, plus(top, times(z, 10)));
  assert.deepEqual((await selected()).dimensions, [24, 24, 34]);
  assert.deepEqual((await selected()).transform.position, [0, 0, 0], "Height grows from the base");
  await undoTo(box);
  console.log("Top drag: 24 → 34 mm; undo OK");

  const lift = await center(handle("lift:2"));
  await drag(lift, plus(lift, times(z, 6)));
  assert.deepEqual((await selected()).transform.position, [0, 0, 6]);
  await undoTo(box);

  await enterSize("Z", 31.25);
  assert.deepEqual((await selected()).dimensions, [24, 24, 31.25]);
  await undoTo(box);
  console.log("Typed size: 31.25 mm; undo OK");

  assert.equal(await dimensions().count(), 3);
  await page.screenshot({ path: join(out, "shapes-handles.png") });

  await preset("TOP view");
  const basis = await topBasis();
  const drop = plus(basis.throughCenter, plus(times(basis.x, 19), times(basis.y, -12)));
  const tile = palette("Cylinder");
  await tile.scrollIntoViewIfNeeded();
  await drag(await center(tile), drop);
  const cylinder = await selected();
  assert.equal(cylinder.shape, "cylinder");
  assert.deepEqual(cylinder.transform.position, [19, -12, 0], "The drop point is projected onto XY and snapped");
  await page.keyboard.press("Control+z");
  assert.equal(await object(cylinder.id), undefined);
  console.log("Palette drop: [19, −12, 0] mm; undo OK");

  await page.getByRole("tab", { name: "Design", exact: true }).click();
  const row = (name) => page.locator(".obj-list").getByRole("button", { name, exact: true });
  await row("Box").click();
  await preset("TOP view");
  await palette("Cylinder hole").click();
  const hole = await selected();
  assert.equal(hole.role, "hole");
  assert.deepEqual(hole.transform.position, box.transform.position);
  await enterSize("X", 12);
  await enterSize("Y", 12);
  await enterSize("Z", 30);
  await row("Box").click({ modifiers: ["Shift"] });
  await tool("Group").click();
  await page.waitForFunction(() => window.__rakit.getState().doc.scene.objects.some((obj) => obj.kind === "group"));
  const group = await selected();
  assert.equal(group.kind, "group");
  assert.ok(group.operands.some((obj) => obj.shape === "cylinder" && obj.role === "hole"));
  await preset("TOP view");
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  const holeView = await topBasis();
  const bore = plus(holeView.throughCenter, times(holeView.x, 3));
  assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, bore), "CANVAS");
  await page.mouse.click(bore.x, bore.y);
  assert.deepEqual((await read()).selected, [], "A click through the bore hits no geometry");
  await row(group.name).click();
  await preset("Iso");
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await page.locator(".lib-scroll").evaluate((el) => { el.scrollTop = 0; });
  await center(handle("size:top"));
  await page.screenshot({ path: join(out, "shapes-hole.png") });
  await page.keyboard.press("Control+z");
  assert.equal(await object(group.id), undefined);
  assert.equal((await object(hole.id)).role, "hole");
  console.log("Design CSG: cylinder cuts through box; undo OK");

  await row("Box").click();
  await page.keyboard.press("Control+d");
  const duplicate = await selected();
  assert.notEqual(duplicate.id, box.id);
  await page.keyboard.press("Control+z");
  assert.equal(await object(duplicate.id), undefined);

  assert.deepEqual(errors, []);
  console.log("SHAPES PASSED");
} finally {
  await browser.close();
}
