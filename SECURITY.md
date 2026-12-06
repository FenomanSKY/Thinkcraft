<!-- [Diubah oleh Claude - 2026-11-30] What the app does on your computer, how to verify the installer, how to report issues. -->
<!-- [Diubah oleh Gemini - 2026-12-06] Add v0.0.2 Windows installer SHA-256 hash and network measurement verification. -->
# Security

Thinkcraft is a desktop app that runs entirely on your own computer. This page says exactly what it does on your
machine, so that you (or an AI agent you ask) can check it against the source code. For a guided audit, see
[AGENTS.md](AGENTS.md).

## "Windows protected your PC" (SmartScreen)

The Windows installer is **not code-signed**. Code-signing certificates cost money every year, and Windows shows the
blue SmartScreen screen for any new unsigned download, whatever it contains. The warning means "Windows does not
know this publisher yet". It does not mean a virus was found.

To install anyway: click **More info** and then **Run anyway**. Before you do, you can check that the file is the
one published here (below). If you prefer not to run a downloaded program at all, [build it from
source](README.md#run-from-source).

## Verify the installer

Every release lists the SHA-256 hash of its installer. GitHub also shows the hash next to each release file.

| Release | File | SHA-256 |
|---|---|---|
| v0.0.2 | `Thinkcraft.Setup.0.0.2.exe` (225,607,682 bytes) | `453d06c06fb6ca618741f70584b01c47280a6e3a2991161da4392beff59f9856` |
| v0.0.1 | `Thinkcraft.Setup.0.0.1.exe` (225,540,043 bytes) | `224f01074a9db08923760758e967b6a0fe1cfb55d7d7aa6342f813d271b8b4d7` |

Check the file you downloaded (PowerShell):

```powershell
Get-FileHash "$env:USERPROFILE\Downloads\Thinkcraft.Setup.0.0.2.exe" -Algorithm SHA256
```

The hash must match exactly. If it does not, delete the file and do not run it.

## What Thinkcraft does on your computer

**Network**
- No telemetry, analytics, crash reporting, accounts, ads or automatic update checks.
- The app starts a small server for its own window. It listens on `127.0.0.1` only, so other computers cannot
  reach it.
- The app window refuses every request that is not to that local server, so it cannot load scripts or pages from
  the internet (`apps/desktop/src/main.mjs`, `webRequest.onBeforeRequest`).
- Links you click open in your normal browser, and only `http`/`https` links are opened.
- The Arduino tools come inside the installer, so compiling needs no download. The Arduino CLI update check is
  switched off (`apps/server/src/arduino-env.ts`).
- Measured on v0.0.1 and v0.0.2: the packaged app was started, a project was compiled and run, and the Assistant tab was opened.
  Every TCP connection of Thinkcraft, `arduino-cli` and `avr-g++` was to `127.0.0.1`. There were no connections to
  the internet. Re-run the measurement with `node apps/desktop/test/network.e2e.mjs`.

**AI Assistant (optional)**
- Thinkcraft does not include an AI model and stores no API keys.
- If you have installed Claude Code, Codex or Antigravity yourself, the Assistant tab can start that program.
- That program then talks to its own provider, under your own login, as it normally does.
- Thinkcraft starts it with its own built-in tools switched off: no shell commands, no file reading or writing, no
  web access. It may only use five Thinkcraft tools on a local MCP server: `get_project`, `check_sketch`,
  `propose_sketch`, `propose_circuit` and `propose_world` (`apps/server/src/assistant/providers.ts`,
  `antigravity.ts`). Its proposals appear as cards that you apply yourself.
  - Claude Code: `--tools ""`, `--allowedTools` limited to those five, `--strict-mcp-config`.
  - Codex: `--sandbox read-only`, with the shell, apps, plugins, browser and hooks disabled.
  - Antigravity: commands and file or URL access denied, telemetry off.
- If you never use the Assistant, no such program is started.

**Programs it starts**
- `arduino-cli.exe` and the AVR compiler (`avr-g++`, `avr-gcc`), to compile your sketch.
- The optional assistant CLIs described above.
- Nothing runs in the background after you close the app, and nothing is added to Windows start-up.

**Files it writes**
- `%APPDATA%\Thinkcraft\`: your projects (`projects\`), window size, and a private copy of the Arduino toolchain
  and its build cache.
- The installer puts the app in your user programs folder and adds Start-menu and desktop shortcuts. Uninstall it
  from Windows Settings, then delete `%APPDATA%\Thinkcraft` if you also want to remove your projects.
- Thinkcraft does not change system settings, the registry outside its own uninstall entry, or other programs.

**App window hardening**
- Electron is configured with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` and
  `webSecurity: true`.
- The page can only read two values from the desktop app: that it is the desktop app, and the platform name
  (`apps/desktop/src/preload.cjs`).
- Only the clipboard-write and pointer-lock permissions are granted, and only to the app's own page.

## How the installer is built

The installer is built from this repository with `npm run desktop:installer` (electron-builder, NSIS). Arduino CLI,
the Arduino AVR core and the libraries come from their official sources. Their licences are in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and are also inside the app folder.

## Reporting a problem

If you find a security problem, please report it privately through
[Security → Report a vulnerability](https://github.com/FenomanSKY/Thinkcraft/security) on this repository, or open
an issue if it is not sensitive.
