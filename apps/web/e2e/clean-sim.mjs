// [Diubah oleh Gemini - 2026-12-12] Uji Browser E2E lengkap untuk Clean Simulation View: full-viewport tanpa dasbor, kamera bebas (Orbit left-drag + WASD + Free Fly 6-DOF saat simulasi berjalan), slow-motion 0.05x/0.1x, single-step saat jeda, follow objek, toggle overlay/grid, pure hidden-HUD mode, snapshot PNG, tema gelap & terang, serta keluar mulus tanpa kehilangan state simulasi.
// Usage: node apps/web/e2e/clean-sim.mjs [outDir]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "apps/web/e2e/out";
mkdirSync(out, { recursive: true });
const URL = process.env.RAKIT_URL ?? "http://127.0.0.1:5173/";
const fail = (m) => { console.error("FAIL:", m); process.exitCode = 1; };

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

const st = (fn) => page.evaluate(fn);
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

try {
  await page.goto(URL);
  await page.waitForFunction(
    () => document.querySelector(".statusbar")?.textContent?.includes("arduino-cli"),
    null,
    { timeout: 15000 },
  );
  await page.locator(".cards .card", { hasText: "Sortir Tomat" }).click();
  await page.waitForSelector(".world-canvas canvas", { timeout: 30000 });
  await page.waitForTimeout(800);

  // 1. Enter Clean Simulation View from Header button
  await page.locator(".topbar .clean-view-trigger").click();
  await page.waitForSelector(".app.clean-sim .cleansim-dock", { timeout: 10000 });
  await page.waitForTimeout(450);

  // Verify ALL dashboards & workbench chrome are hidden and 3D viewport is 100% edge-to-edge
  const cleanMetrics = await page.evaluate(() => {
    const hiddenSels = [
      ".topbar",
      ".rail",
      ".library",
      ".inspector",
      ".workspace-head",
      ".bindings-strip",
      ".dock",
      ".statusbar",
      ".world-world > .pane-head",
      ".world-world > .world-actions",
      ".world-world > .world-bar",
      ".rk3d-readout",
      ".rk3d-viewcube",
      ".rk3d-orbit-help",
      ".rk3d-triad",
      ".rk3d-unit",
    ];
    const leaked = hiddenSels.filter((sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0;
    });
    const rect = document.querySelector(".world-world .world-canvas")?.getBoundingClientRect();
    return {
      leaked,
      canvasW: Math.round(rect?.width ?? 0),
      canvasH: Math.round(rect?.height ?? 0),
      innerW: window.innerWidth,
      innerH: window.innerHeight,
    };
  });
  if (cleanMetrics.leaked.length) fail(`Dashboard chrome leaked in Clean View: ${cleanMetrics.leaked.join(", ")}`);
  if (cleanMetrics.canvasW < cleanMetrics.innerW - 2 || cleanMetrics.canvasH < cleanMetrics.innerH - 2) {
    fail(`Clean View canvas ${cleanMetrics.canvasW}x${cleanMetrics.canvasH} did not fill ${cleanMetrics.innerW}x${cleanMetrics.innerH}`);
  }

  // 2. Start simulation inside Clean View using Space shortcut (or Run button)
  await page.locator(".cleansim-dock .cs-primary").click();
  await page.waitForFunction(() => window.__rakit.getState().sim.state === "running", null, { timeout: 120000 });
  await page.waitForFunction(() => /READY/.test(window.__rakit.getState().serial), null, { timeout: 30000 });
  await page.waitForTimeout(450);

  // 3. Test Slow-Motion (0.1x and 0.05x) while running
  await page.locator(".cs-speed-chip", { hasText: /^0\.1×$/ }).click();
  await page.waitForTimeout(100);
  const badge01 = await page.getByTestId("cleansim-speed-badge").textContent();
  if (!/0\.1×\s+Slow-Mo/i.test(badge01 ?? "")) fail(`Expected 0.1× Slow-Mo badge, got "${badge01}"`);

  const t0 = await st(() => window.__rakit.getState().sim.timeMs);
  await page.waitForTimeout(550);
  const t1 = await st(() => window.__rakit.getState().sim.timeMs);
  const slowDelta = t1 - t0;
  if (!(slowDelta > 5 && slowDelta < 220)) {
    fail(`0.1x slow-motion delta over 550ms wall time was ${slowDelta.toFixed(1)} ms (expected 5..220 ms)`);
  }

  await page.locator(".cs-speed-chip", { hasText: /^0\.05×$/ }).click();
  await page.waitForTimeout(120);
  const speed005 = await st(() => window.__rakit.getState().sim.speed);
  if (Math.abs(speed005 - 0.05) > 0.001) fail(`Expected 0.05x speed, got ${speed005}`);
  await page.screenshot({ path: join(out, "cleansim-running-slowmo.png") });

  // 4. Test Free Camera Movement DURING live running simulation: Orbit left-drag + WASD glide + Free Fly 6-DOF
  const camBeforeOrbit = await st(() => window.__thinkcraftWorld.camera());
  await page.mouse.move(720, 440);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(900, 360, { steps: 10 });
  await page.mouse.up({ button: "left" });
  await page.waitForTimeout(250);
  const camAfterOrbit = await st(() => window.__thinkcraftWorld.camera());
  const orbitMoveDist = dist3(camBeforeOrbit.position, camAfterOrbit.position);
  if (orbitMoveDist < 10) fail(`Left-drag orbit during Clean View moved only ${orbitMoveDist.toFixed(1)} mm`);

  // WASD glide right in Orbit mode
  await page.keyboard.down("KeyW");
  await page.keyboard.down("KeyD");
  await page.waitForTimeout(280);
  await page.keyboard.up("KeyW");
  await page.keyboard.up("KeyD");
  await page.waitForTimeout(180);
  const camAfterOrbitWasd = await st(() => window.__thinkcraftWorld.camera());
  const orbitWasdDist = dist3(camAfterOrbit.position, camAfterOrbitWasd.position);
  if (orbitWasdDist < 10) fail(`WASD glide in Clean View Orbit mode moved only ${orbitWasdDist.toFixed(1)} mm`);

  // Switch to Free Fly 6-DOF ('v' shortcut) and fly closer + elevate + drag-look
  await page.keyboard.press("v");
  await page.waitForTimeout(120);
  const camFlyStart = await st(() => window.__thinkcraftWorld.camera());
  if (camFlyStart.mode !== "fly") fail(`Expected fly mode after pressing 'v', got ${camFlyStart.mode}`);
  await page.keyboard.down("KeyW");
  await page.keyboard.down("KeyE");
  await page.waitForTimeout(300);
  await page.keyboard.up("KeyW");
  await page.keyboard.up("KeyE");
  await page.mouse.move(720, 450);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(620, 490, { steps: 8 });
  await page.mouse.up({ button: "left" });
  await page.waitForTimeout(220);
  const camFlyEnd = await st(() => window.__thinkcraftWorld.camera());
  const flyDist = dist3(camFlyStart.position, camFlyEnd.position);
  if (flyDist < 15) fail(`Free Fly movement during simulation moved only ${flyDist.toFixed(1)} mm`);
  await page.screenshot({ path: join(out, "cleansim-freefly-closeup.png") });

  // Return to Orbit + Fit scene
  await page.keyboard.press("v");
  await page.keyboard.press("f");
  await page.waitForTimeout(220);

  // 5. Test Follow Moving Object + 1x speed
  await page.locator(".cs-speed-chip", { hasText: /^1×$/ }).click();
  await st(() => window.__rakit.getState().setWorldSelection(["tomato_1"]));
  await page.keyboard.press("t");
  await page.waitForSelector("[data-testid='cleansim-follow-chip']", { timeout: 5000 });
  const followChipTxt = await page.getByTestId("cleansim-follow-chip").textContent();
  const followCam = await st(() => window.__thinkcraftWorld.camera());
  if (followCam.followObjectId !== "tomato_1") fail(`Follow target expected tomato_1, got ${followCam.followObjectId}`);
  await page.waitForTimeout(350);
  // Stop following cleanly
  await page.getByRole("button", { name: "Stop following" }).click();
  await page.waitForTimeout(120);

  // 6. Pause with Space and test Deterministic Single-Step ('.')
  await page.keyboard.press("Space");
  await page.waitForFunction(() => window.__rakit.getState().sim.state === "paused", null, { timeout: 5000 });
  await page.waitForTimeout(160);
  const pausedTime0 = await st(() => window.__rakit.getState().sim.timeMs);
  const stepTimes = [pausedTime0];
  for (let i = 0; i < 3; i++) {
    const targetMin = stepTimes[stepTimes.length - 1] + 18;
    await page.keyboard.press(".");
    await page.waitForFunction((minT) => window.__rakit.getState().sim.timeMs >= minT, targetMin, { timeout: 5000 });
    stepTimes.push(await st(() => window.__rakit.getState().sim.timeMs));
  }
  const pausedTime1 = stepTimes[stepTimes.length - 1];
  const pausedStateAfterStep = await st(() => window.__rakit.getState().sim.state);
  const stepDelta = pausedTime1 - pausedTime0;
  if (pausedStateAfterStep !== "paused") fail(`State after single-step expected paused, got ${pausedStateAfterStep}`);
  if (!(stepDelta >= 55 && stepDelta <= 65)) fail(`3x 20ms step advanced ${stepDelta.toFixed(2)} ms (expected ~60 ms, trace=${JSON.stringify(stepTimes)})`);

  // 7. Toggle Overlays (O), Grid (G), Pure Cinema Hidden HUD (H), Light Theme, Snapshot (P)
  await page.keyboard.press("o");
  await page.keyboard.press("g");
  await page.waitForTimeout(200);
  const ovPressed = await page.getByRole("button", { name: "Toggle 3D overlays" }).getAttribute("aria-pressed");
  const gridPressed = await page.getByRole("button", { name: "Toggle floor grid" }).getAttribute("aria-pressed");
  if (ovPressed !== "false") fail(`Overlays toggle 'o' did not set aria-pressed=false (got ${ovPressed})`);
  if (gridPressed !== "false") fail(`Grid toggle 'g' did not set aria-pressed=false (got ${gridPressed})`);

  // Pure 100% clean viewport with HUD completely hidden
  await page.keyboard.press("h");
  await page.waitForTimeout(300);
  const hudIsHidden = await page.locator(".cleansim-hud.is-hidden").count();
  if (hudIsHidden !== 1) fail("Pressing 'h' did not hide Clean View HUD");
  await page.screenshot({ path: join(out, "cleansim-pure-canvas.png") });

  // Restore HUD, turn Overlays + Grid back ON, verify both restored, test Light Theme + Snapshot PNG
  await page.keyboard.press("h");
  await page.keyboard.press("o");
  await page.keyboard.press("g");
  await page.waitForTimeout(150);
  const ovRestored = await page.getByRole("button", { name: "Toggle 3D overlays" }).getAttribute("aria-pressed");
  const gridRestored = await page.getByRole("button", { name: "Toggle floor grid" }).getAttribute("aria-pressed");
  if (ovRestored !== "true") fail(`Overlays toggle 'o' did not restore aria-pressed=true (got ${ovRestored})`);
  if (gridRestored !== "true") fail(`Grid toggle 'g' did not restore aria-pressed=true (got ${gridRestored})`);
  await page.locator(".cleansim-top-right [aria-label='Toggle theme']").click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(out, "cleansim-light.png") });
  await page.locator(".cleansim-top-right [aria-label='Toggle theme']").click();
  await page.waitForTimeout(150);

  await page.keyboard.press("p");
  await page.waitForSelector(".cleansim-toast", { timeout: 3000 });

  // 8. Exit Clean View via Escape -> verify Workbench restored & simulation state preserved without reset!
  const timeBeforeExit = await st(() => window.__rakit.getState().sim.timeMs);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".topbar", { state: "visible", timeout: 5000 });
  await page.waitForTimeout(300);
  const afterExit = await st(() => ({
    cleanSim: window.__rakit.getState().ui.cleanSim,
    simState: window.__rakit.getState().sim.state,
    timeMs: window.__rakit.getState().sim.timeMs,
  }));
  if (afterExit.cleanSim) fail("Escape did not exit Clean View");
  if (afterExit.simState !== "paused" || Math.abs(afterExit.timeMs - timeBeforeExit) > 1) {
    fail(`Simulation state lost on exit: ${JSON.stringify(afterExit)} vs timeBeforeExit=${timeBeforeExit}`);
  }

  // Stop simulation cleanly
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.waitForTimeout(200);

  const realErrors = errors.filter((e) => !/favicon|DevTools|GPU stall|WebGL/i.test(e));
  console.log(JSON.stringify({
    cleanMetrics,
    slowDelta: Number(slowDelta.toFixed(1)),
    orbitMoveDist: Number(orbitMoveDist.toFixed(1)),
    orbitWasdDist: Number(orbitWasdDist.toFixed(1)),
    flyDist: Number(flyDist.toFixed(1)),
    followChipTxt,
    stepDelta: Number(stepDelta.toFixed(1)),
    afterExit,
    consoleErrors: realErrors,
  }, null, 2));
  if (realErrors.length) fail(`Console errors: ${realErrors.join(" | ")}`);
} catch (err) {
  fail(err);
} finally {
  await browser.close();
}
console.log(process.exitCode ? "CLEAN SIM FAILED" : "CLEAN SIM PASSED");
