// [Diubah oleh Gemini - 2026-12-07] Perbarui assert catalogCount thumbs.mjs ke 46 (43 part awal + resistor, capacitor, diode).
// [Diubah oleh Gemini - 2026-11-29] E2E visual verification for all 45 part thumbnails (dark/light 28px+56px contact sheets) and all 43 breadboard-view part illustrations.
// Usage: node apps/web/e2e/thumbs.mjs [outDir]
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const URL = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({ viewport: { width: 1520, height: 1000 } });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(URL);
  await page.waitForFunction(() => !!window.__rakit);
  // Open in-memory Starter sandbox (leaves .rakit/projects untouched).
  await page.getByRole("button", { name: /Starter sandbox/ }).click();
  await page.waitForSelector(".library .lib-item");
  await page.getByRole("tab", { name: "Circuit" }).click();
  await page.waitForSelector(".circuit-canvas2");

  // 1. Collect all rendered Library items + verify every catalog part renders a unique SVG thumbnail.
  const thumbInfo = await page.evaluate(async () => {
    const [{ PART_DEFS }, { PART_THUMBS }, { THUMB_OF }] = await Promise.all([
      import("/src/circuit/catalog.ts"),
      import("/src/components/artwork.ts"),
      import("/src/components/Icon.tsx"),
    ]);

    const libItems = Array.from(document.querySelectorAll(".library .lib-item"));
    const rendered = libItems.map((el) => {
      const svg = el.querySelector("svg.part-thumb");
      const name = el.querySelector("span")?.textContent?.trim() ?? "";
      return { name, markup: svg?.innerHTML.trim() ?? "" };
    });

    const entries = [
      { kind: "uno", label: "Arduino Uno", group: "Controllers", markup: PART_THUMBS[THUMB_OF.uno] ?? "" },
      { kind: "breadboard", label: "Breadboard", group: "Controllers", markup: PART_THUMBS[THUMB_OF.breadboard] ?? "" },
      ...PART_DEFS.map((d) => ({
        kind: d.kind,
        label: d.label,
        group: d.group,
        markup: PART_THUMBS[THUMB_OF[d.kind]] ?? "",
      })),
    ];

    return {
      catalogCount: PART_DEFS.length,
      catalogKinds: PART_DEFS.map((d) => d.kind),
      rendered,
      entries,
    };
  });

  assert.equal(thumbInfo.catalogCount, 46, `expected 46 catalog parts, got ${thumbInfo.catalogCount}`);
  assert.equal(thumbInfo.rendered.length, 47, `expected 47 rendered Library items (Uno + 46 parts), got ${thumbInfo.rendered.length}`);
  const uniqueRendered = new Set(thumbInfo.rendered.map((r) => r.markup));
  assert.equal(uniqueRendered.size, 47, `expected 47 unique rendered Library thumbnails, got ${uniqueRendered.size}`);
  for (const r of thumbInfo.rendered) {
    assert.ok(r.markup.length > 0, `empty rendered thumbnail for ${r.name}`);
  }

  // 2. Render contact sheets at 28px and 56px in Dark and Light themes using real tokens.css variables.
  async function renderContactSheet(theme, filename) {
    await page.evaluate(({ theme, entries }) => {
      document.documentElement.setAttribute("data-theme", theme);
      document.getElementById("thumb-sheet")?.remove();

      const sheet = document.createElement("div");
      sheet.id = "thumb-sheet";
      Object.assign(sheet.style, {
        position: "fixed",
        inset: "0",
        zIndex: "9999",
        overflow: "auto",
        background: "var(--surface-0)",
        color: "var(--text)",
        fontFamily: "var(--font-ui)",
        padding: "20px 24px 28px",
        boxSizing: "border-box",
      });

      const header = document.createElement("div");
      header.style.cssText = "display:flex;align-items:baseline;justify-content:space-between;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--line)";
      header.innerHTML = `<h1 style="margin:0;font:700 20px var(--font-display)">Thinkcraft — Library Part Thumbnails (${theme} theme)</h1>` +
        `<span style="font:12px var(--font-mono);color:var(--text-muted)">${entries.length} distinct thumbnails (28 px &amp; 56 px) · 43 catalog parts + Uno + Breadboard</span>`;
      sheet.appendChild(header);

      const grid = document.createElement("div");
      grid.style.cssText = "display:grid;grid-template-columns:repeat(5, minmax(0, 1fr));gap:10px";

      for (const item of entries) {
        const card = document.createElement("div");
        card.style.cssText = "display:flex;flex-direction:column;gap:8px;padding:10px 11px;border:1px solid var(--line);border-radius:7px;background:var(--surface-1)";

        const icons = document.createElement("div");
        icons.style.cssText = "display:flex;align-items:center;gap:12px";

        const box28 = document.createElement("div");
        box28.style.cssText = "display:grid;place-items:center;width:38px;height:38px;border-radius:5px;border:1px solid var(--line);background:var(--surface-0)";
        box28.innerHTML = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">${item.markup}</svg>`;

        const box56 = document.createElement("div");
        box56.style.cssText = "display:grid;place-items:center;width:66px;height:66px;border-radius:6px;border:1px solid var(--line);background:var(--surface-2)";
        box56.innerHTML = `<svg width="56" height="56" viewBox="0 0 28 28" aria-hidden="true">${item.markup}</svg>`;

        const meta = document.createElement("div");
        meta.style.cssText = "min-width:0;flex:1;display:flex;flex-direction:column;gap:2px";
        meta.innerHTML =
          `<div style="font:600 12px/1.25 var(--font-ui);color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${item.label}</div>` +
          `<div style="font:10.5px/1.2 var(--font-mono);color:var(--text-muted)">${item.kind}</div>` +
          `<div style="font:10px/1.2 var(--font-ui);color:var(--text-subtle)">${item.group}</div>`;

        icons.append(box28, box56, meta);
        card.appendChild(icons);
        grid.appendChild(card);
      }

      sheet.appendChild(grid);
      document.body.appendChild(sheet);
    }, { theme, entries: thumbInfo.entries });

    const height = await page.evaluate(() => {
      const sheet = document.getElementById("thumb-sheet");
      return sheet ? Math.ceil(sheet.scrollHeight) : 1000;
    });
    await page.setViewportSize({ width: 1520, height });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(out, filename) });
  }

  await renderContactSheet("dark", "thumbs-dark.png");
  await renderContactSheet("light", "thumbs-light.png");

  // Clean up overlay and switch back to dark theme for full breadboard circuit art showcase.
  await page.evaluate(() => {
    document.getElementById("thumb-sheet")?.remove();
    document.documentElement.setAttribute("data-theme", "dark");
  });

  // 3. Place ALL 43 catalog parts in a crisp non-overlapping grid on the real Circuit breadboard canvas.
  await page.evaluate((kinds) => {
    const store = window.__rakit.getState();
    // Clear existing starter parts (except uno).
    for (const p of [...store.doc.parts]) {
      if (p.kind !== "arduino-uno") store.removePart(p.id);
    }
    // Collapse dock, library & inspector so the full breadboard art grid gets maximum breathing room.
    store.setUi({ libraryOpen: false, inspectorOpen: false, dockOpen: false, view: "circuit", selection: null });

    // Place all 43 catalog parts in a tidy grid with generous whitespace so long captions never touch:
    // Top 3 rows to the right of Uno+Breadboard (5 cols), then full-width rows below Breadboard (7 cols).
    const colsRight = 5;
    const rightRowCount = 3; // 15 parts beside Uno+Breadboard
    const colsFull = 7;      // 28 parts across 4 full rows below Breadboard
    const colW = 216;
    const rowH = 140;

    kinds.forEach((kind, idx) => {
      let x;
      let y;
      if (idx < colsRight * rightRowCount) {
        const col = idx % colsRight;
        const row = Math.floor(idx / colsRight);
        x = 420 + col * colW;
        y = 14 + row * rowH;
      } else {
        const sub = idx - colsRight * rightRowCount;
        const col = sub % colsFull;
        const row = Math.floor(sub / colsFull);
        x = 24 + col * colW;
        y = 442 + row * rowH;
      }
      store.addPart(kind, { x, y });
    });
    store.setUi({ selection: null });
    // Hide transient "Add ..." toast so the bottom row of parts is completely unobstructed.
    if (store.dismissToast) store.dismissToast();
  }, thumbInfo.catalogKinds);

  await page.evaluate(() => {
    document.querySelectorAll(".toast").forEach((el) => { el.style.display = "none"; });
  });

  await page.setViewportSize({ width: 1480, height: 1080 });
  await page.waitForTimeout(250);

  // Set circuit zoom to 100% by clicking Fit or adjusting viewport so every part is crystal-clear at full detail.
  const artAudit = await page.evaluate((kinds) => {
    const nodes = Array.from(document.querySelectorAll(".circuit-canvas2 .part-node"));
    const genericFallbacks = [];
    const clippedOrEmpty = [];
    for (const node of nodes) {
      const svg = node.querySelector("svg.part-art-svg");
      if (!svg) {
        clippedOrEmpty.push(node.getAttribute("aria-label") ?? "unknown");
        continue;
      }
      const r = svg.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) {
        clippedOrEmpty.push(`${node.getAttribute("aria-label")} (${r.width}x${r.height})`);
      }
      // Generic fallback in partArt.tsx renders just a single <rect> + <text>{part.kind}</text> inside <g>.
      const shapes = svg.querySelectorAll("rect, circle, path, line, polygon, ellipse");
      if (shapes.length <= 1) {
        genericFallbacks.push(node.getAttribute("aria-label") ?? "unknown");
      }
    }
    const canvas = document.querySelector(".circuit-canvas2");
    return {
      placedCount: nodes.length,
      expectedCount: kinds.length,
      genericFallbacks,
      clippedOrEmpty,
      canvasW: canvas ? parseFloat(canvas.style.width) : 0,
      canvasH: canvas ? parseFloat(canvas.style.height) : 0,
    };
  }, thumbInfo.catalogKinds);

  assert.equal(artAudit.placedCount, 46, `expected 46 parts in circuit view, got ${artAudit.placedCount}`);
  assert.deepEqual(artAudit.genericFallbacks, [], `generic box fallback detected: ${artAudit.genericFallbacks.join(", ")}`);
  assert.deepEqual(artAudit.clippedOrEmpty, [], `clipped or empty SVG detected: ${artAudit.clippedOrEmpty.join(", ")}`);

  // Size viewport to fit the entire circuit canvas cleanly at 100% zoom, then click Fit & capture parts-art.png!
  const targetW = Math.max(1500, Math.ceil(artAudit.canvasW + 96));
  const targetH = Math.max(1100, Math.ceil(artAudit.canvasH + 170));
  await page.setViewportSize({ width: targetW, height: targetH });
  await page.waitForTimeout(200);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, "parts-art.png") });

  const realErrors = errors.filter((e) => !/favicon|DevTools|GPU stall|WebGL/i.test(e));
  console.log(JSON.stringify({
    catalogCount: thumbInfo.catalogCount,
    renderedLibraryItems: thumbInfo.rendered.length,
    uniqueLibraryThumbs: uniqueRendered.size,
    placedCircuitParts: artAudit.placedCount,
    canvasSize: `${artAudit.canvasW}x${artAudit.canvasH}`,
    consoleErrors: realErrors,
  }, null, 2));
  assert.deepEqual(realErrors, [], `console errors: ${realErrors.join(" | ")}`);
  console.log("THUMBS PASSED");
} finally {
  await browser.close();
}
