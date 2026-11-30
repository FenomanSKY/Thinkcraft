// [Diubah oleh Codex - 2026-11-29] Mengelola instance Electron, keamanan jendela, dan profil aplikasi terpaket.

import { app, BrowserWindow, dialog, Menu, screen, session, shell } from "electron";
import { cpSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_API_PORT,
  DEFAULT_WEB_PORT,
  resolveRepoRoot,
  startServices,
} from "./server-manager.mjs";
import {
  DEFAULT_WINDOW_STATE,
  loadWindowState,
  trackWindowState,
} from "./window-state.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Matches --surface-0 in apps/web/src/styles/tokens.css so the window never flashes white.
const DARK_BG_COLOR = "#131919";

function parseArgs(argv, isPackaged) {
  const args = argv.slice(1);
  let isDev = process.env.RAKIT_DESKTOP_DEV === "1";
  const defaultApiPort = isPackaged ? 5274 : DEFAULT_API_PORT;
  let apiPort = Number(process.env.RAKIT_SERVER_PORT ?? defaultApiPort);
  let webPort = Number(process.env.RAKIT_WEB_PORT ?? DEFAULT_WEB_PORT);

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "--dev") {
      isDev = true;
    } else if (a === "--api-port" && args[i + 1]) {
      apiPort = Number(args[i + 1]);
      i += 1;
    } else if (a.startsWith("--api-port=")) {
      apiPort = Number(a.slice("--api-port=".length));
    } else if (a === "--web-port" && args[i + 1]) {
      webPort = Number(args[i + 1]);
      i += 1;
    } else if (a.startsWith("--web-port=")) {
      webPort = Number(a.slice("--web-port=".length));
    }
  }

  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) apiPort = defaultApiPort;
  if (!Number.isInteger(webPort) || webPort < 1 || webPort > 65535) webPort = DEFAULT_WEB_PORT;

  return { isDev: !isPackaged && isDev, apiPort, webPort, rebuild: args.includes("--rebuild") };
}

function isAllowedOrigin(rawUrl, allowedOrigin) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" && parsed.origin === allowedOrigin;
  } catch {
    return false;
  }
}

function isSafeExternalHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function buildApplicationMenu() {
  if (process.platform === "darwin") {
    return Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [{ role: "about" }, { type: "separator" }, { role: "hide" }, { role: "quit" }],
      },
      {
        label: "Edit",
        submenu: [
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
    ]);
  }
  // Hide the default menu bar completely on Windows/Linux so Ctrl+S / Ctrl+Z / Ctrl+Y / / go straight to the web app.
  return null;
}

const config = parseArgs(process.argv, app.isPackaged);
const repoRoot = resolveRepoRoot();

app.setName("Thinkcraft");
if (process.env.RAKIT_DESKTOP_USER_DATA) {
  app.setPath("userData", path.resolve(process.env.RAKIT_DESKTOP_USER_DATA));
} else if (app.isPackaged) {
  migrateLegacyProfile();
}

// [Diubah oleh Claude - 2026-11-29] The app was called "Rakit Studio" before; copy (never move or delete) the saved
// projects and window size from the old profile on the first Thinkcraft launch.
function migrateLegacyProfile() {
  const legacy = path.join(app.getPath("appData"), "Rakit Studio");
  const current = app.getPath("userData");
  try {
    for (const name of ["projects", "window-state.json"]) {
      const from = path.join(legacy, name);
      const to = path.join(current, name);
      if (existsSync(from) && !existsSync(to)) cpSync(from, to, { recursive: true, errorOnExist: false, force: false });
    }
  } catch (err) {
    console.error("[desktop] Could not copy the old Rakit Studio profile:", err instanceof Error ? err.message : err);
  }
}
if (process.platform === "win32") {
  app.setAppUserModelId("app.thinkcraft.desktop");
}

let mainWindow = null;
let serviceHandle = null;
const startup = new AbortController();

function stopManagedServices() {
  startup.abort();
  if (serviceHandle) {
    try {
      serviceHandle.stop();
    } finally {
      serviceHandle = null;
    }
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
  process.exit(0);
}

app.on("second-instance", () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
});

app.on("before-quit", () => {
  stopManagedServices();
});

app.on("will-quit", () => {
  stopManagedServices();
});

process.on("SIGINT", () => {
  stopManagedServices();
  app.quit();
});

process.on("SIGTERM", () => {
  stopManagedServices();
  app.quit();
});

process.on("exit", () => {
  stopManagedServices();
});

app.on("window-all-closed", () => {
  app.quit();
});

// [Diubah oleh Claude - 2026-11-29] The window opens on this page while the services start (the first packaged
// launch copies ~330 MB of Arduino toolchain into the profile), then navigates to the app.
const STARTUP_PAGE = "data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><meta charset="utf-8">
<title>Thinkcraft</title>
<style>
  html,body{height:100%;margin:0;background:${DARK_BG_COLOR};color:#e6eeee;font:14px "Segoe UI",system-ui,sans-serif}
  body{display:grid;place-content:center;gap:14px;text-align:center}
  h1{margin:0;font-size:22px;font-weight:600;letter-spacing:.02em}
  .bar{width:220px;height:3px;margin:0 auto;border-radius:2px;background:#26302f;overflow:hidden}
  .bar::after{content:"";display:block;width:35%;height:100%;background:#4fd1c5;animation:slide 1.2s ease-in-out infinite}
  @keyframes slide{from{transform:translateX(-100%)}to{transform:translateX(290%)}}
  p{margin:0;color:#9fb0af}
  .later{opacity:0;animation:show .4s 3s forwards}
  @keyframes show{to{opacity:1}}
  @media (prefers-reduced-motion:reduce){.bar::after{animation:none;width:100%}}
</style>
<h1>Thinkcraft</h1><div class="bar"></div><p>Starting&hellip;</p>
<p class="later">The first launch takes longer while the Arduino toolchain is set up.</p>`);

function configureWebContentsSecurity(webContents, getAllowedOrigin, isDev) {
  const openExternal = (url) => {
    if (isSafeExternalHttpUrl(url)) {
      void shell.openExternal(url).catch((err) => console.error("[desktop]", err.message));
    }
  };

  webContents.setWindowOpenHandler(({ url }) => {
    if (!isAllowedOrigin(url, getAllowedOrigin())) openExternal(url);
    return { action: "deny" };
  });

  webContents.on("will-frame-navigate", (event) => {
    if (isAllowedOrigin(event.url, getAllowedOrigin())) return;
    event.preventDefault();
    if (event.isMainFrame) openExternal(event.url);
  });

  webContents.on("will-redirect", (event) => {
    if (!isAllowedOrigin(event.url, getAllowedOrigin())) event.preventDefault();
  });

  webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });

  webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const keyLower = input.key.toLowerCase();
    const isDevToolsShortcut = input.control && input.shift && keyLower === "i";

    if (isDevToolsShortcut) {
      event.preventDefault();
      if (isDev) {
        if (webContents.isDevToolsOpened()) webContents.closeDevTools();
        else webContents.openDevTools({ mode: "detach" });
      }
      return;
    }

    if (isDev && ((input.control && !input.shift && keyLower === "r") || input.key === "F5")) {
      event.preventDefault();
      webContents.reload();
    }
    // Web app shortcuts (Ctrl+S, Ctrl+Z, Ctrl+Y, /, Delete, Escape, Monaco) pass through untouched.
  });
}

function createMainWindow() {
  const statePath = path.join(app.getPath("userData"), "window-state.json");
  const displays = screen.getAllDisplays();
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const initialState = loadWindowState(statePath, displays, primaryWorkArea);

  const iconPath = path.join(repoRoot, "scripts", "thinkcraft.ico");
  const preloadPath = path.join(__dirname, "preload.cjs");

  const win = new BrowserWindow({
    title: "Thinkcraft",
    icon: existsSync(iconPath) ? iconPath : undefined,
    x: initialState.x,
    y: initialState.y,
    width: initialState.width,
    height: initialState.height,
    minWidth: Math.min(DEFAULT_WINDOW_STATE.minWidth, primaryWorkArea.width),
    minHeight: Math.min(DEFAULT_WINDOW_STATE.minHeight, primaryWorkArea.height),
    backgroundColor: DARK_BG_COLOR,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      devTools: config.isDev,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      preload: preloadPath,
    },
  });

  if (process.platform !== "darwin") {
    win.removeMenu();
  }

  win.on("page-title-updated", (event) => {
    // Keep the window title clean and consistent across navigation/reloads.
    event.preventDefault();
    if (!win.isDestroyed()) {
      win.setTitle("Thinkcraft");
    }
  });

  trackWindowState(win, statePath, initialState);
  configureWebContentsSecurity(win.webContents, () => serviceHandle?.allowedOrigin, config.isDev);

  let revealed = false;
  const revealWindow = () => {
    if (revealed || win.isDestroyed()) return;
    revealed = true;
    if (initialState.isMaximized) {
      win.maximize();
    }
    win.show();
    win.focus();
  };

  win.once("ready-to-show", revealWindow);

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  mainWindow = win;
  win.loadURL(STARTUP_PAGE).catch(() => undefined);
  return win;
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(buildApplicationMenu());

  const permits = (url, permission) => (
    serviceHandle !== null && isAllowedOrigin(url, serviceHandle.allowedOrigin) &&
    (permission === "clipboard-sanitized-write" || permission === "pointerLock")
  );
  const uiSession = session.defaultSession;
  uiSession.setPermissionCheckHandler((_contents, permission, origin) => permits(origin, permission));
  uiSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(permits(details.requestingUrl, permission));
  });
  uiSession.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    const origin = serviceHandle?.allowedOrigin;
    const localDevSocket = config.isDev && url.origin === origin?.replace("http:", "ws:");
    callback({
      cancel: !(url.origin === origin || localDevSocket || url.protocol === "data:"),
    });
  });

  const win = createMainWindow();
  try {
    serviceHandle = await startServices({
      repoRoot,
      isDev: config.isDev,
      apiPort: config.apiPort,
      webPort: config.webPort,
      rebuild: config.rebuild,
      packagedUserData: app.isPackaged ? app.getPath("userData") : undefined,
      signal: startup.signal,
      onLog: (msg) => {
        if (config.isDev || process.env.RAKIT_DESKTOP_LOG === "1") {
          console.log(msg);
        }
      },
    });

    // Expose metadata for automated verification (e.g. Playwright _electron) without affecting runtime behavior.
    app.rakitServices = {
      appUrl: serviceHandle.appUrl,
      allowedOrigin: serviceHandle.allowedOrigin,
      apiUrl: serviceHandle.apiUrl,
      reusedApi: serviceHandle.reusedApi,
      reusedWeb: serviceHandle.reusedWeb,
      usedFallbackProxy: serviceHandle.usedFallbackProxy,
      ownedPids: serviceHandle.ownedPids,
      isDev: config.isDev,
    };

    if (!win.isDestroyed()) await win.loadURL(serviceHandle.appUrl);
  } catch (err) {
    if (startup.signal.aborted) return;
    stopManagedServices();
    const message = err instanceof Error ? err.message : String(err);
    console.error("[desktop] Failed to start Thinkcraft:", message);
    if (process.env.RAKIT_DESKTOP_NO_DIALOG !== "1") {
      dialog.showErrorBox("Thinkcraft failed to start", message);
    }
    app.exit(1);
  }
});
