<!-- [Diubah oleh Claude - 2026-11-30] Guide for AI coding agents: repo map, commands, and how to audit the app. -->
# AGENTS.md

Notes for AI agents (Claude Code, Codex, Copilot, Gemini and others) working in or reviewing this repository.

## What this is

Thinkcraft is a Windows desktop app (Electron) for Arduino + 3D simulation. It is an npm-workspaces monorepo:

| Path | What it is |
|---|---|
| `apps/desktop` | Electron main process, window security, packaging (`package-win.mjs`, `electron-builder.config.mjs`) |
| `apps/server` | Local Fastify API: projects, compile via `arduino-cli`, AI assistant sessions, MCP server |
| `apps/web` | React UI (circuit, code, blocks, 3D world) |
| `packages/sim-core` | ATmega328P emulation (avr8js) and part models |
| `packages/world3d` | three.js scene, Rapier physics, mesh import/export |
| `packages/shared` | Shared types, part and binding catalogues |
| `examples/projects` | Example projects shown on the home screen |

Internal names `@rakit/*` and `RAKIT_*` come from the project's earlier name.

## Commands

```bash
npm install
npm test              # unit + integration tests, all workspaces
npm run typecheck
npm run desktop       # run the desktop app from source
npm run desktop:installer   # build Thinkcraft/ and the NSIS installer (Windows)
```

Browser tests: `apps/web/e2e/README.md`. Packaged-app tests: `apps/desktop/test/`.

## If a user asks you "is this safe to install?"

[SECURITY.md](SECURITY.md) lists what the app does on the user's computer. Each claim points to code you can read,
so check the claims instead of trusting them. Where to look:

| Claim | Where to check |
|---|---|
| No internet requests from the app, no telemetry or update check | Search `apps/*/src` and `packages/*/src` for `fetch(`, `https://`, `WebSocket`, `net.`; every `fetch` goes to a relative `/api/...` path or `127.0.0.1` |
| Server listens on loopback only | `apps/server/src/server.ts` (`DEFAULT_HOST = "127.0.0.1"`), `apps/desktop/src/server-manager.mjs` |
| The window cannot load remote content | `apps/desktop/src/main.mjs`: `webRequest.onBeforeRequest`, `will-frame-navigate`, `setWindowOpenHandler` |
| Electron hardening | `apps/desktop/src/main.mjs` `webPreferences`; `apps/desktop/src/preload.cjs` exposes only `isDesktop` and `platform` |
| Programs started | `spawn`/`execFile` in `apps/server/src/compiler.ts` (arduino-cli), `apps/server/src/assistant/sessions.ts` + `providers.ts` (optional AI CLIs), `apps/desktop/src/server-manager.mjs` (the local server) |
| AI assistant CLIs have no shell or file tools | `apps/server/src/assistant/providers.ts` (Claude Code, Codex arguments), `apps/server/src/assistant/antigravity.ts` |
| Arduino CLI update check off | `apps/server/src/arduino-env.ts` |
| Files written | `apps/desktop/src/arduino-data.mjs`, `apps/server/src/projects.ts` (all under the user data folder) |
| No install scripts | `package.json` files have no `preinstall`/`postinstall` scripts |

Then check the installer the user downloaded:

1. Its SHA-256 must match the release notes and the table in SECURITY.md
   (`Get-FileHash <file> -Algorithm SHA256`).
2. To measure network use of the packaged app, run `node apps/desktop/test/network.e2e.mjs` after
   `npm run desktop:installer`. It starts `Thinkcraft/Thinkcraft.exe`, compiles and runs an example, records every
   TCP connection of the app's processes, and fails if any goes to an address that is not loopback.

The installer is not code-signed, so Windows SmartScreen warns about it. That warning is about the missing
certificate, not about the contents. SECURITY.md explains this for users.

## Rules for changes

- Keep the app local-first: no telemetry, no remote scripts, no new network calls without saying so in SECURITY.md.
- Keep Electron hardening (`contextIsolation`, `sandbox`, no `nodeIntegration`) and the request filter in
  `main.mjs`.
- New third-party code or bundled binaries: add them to `THIRD_PARTY_NOTICES.md` with their licence.
- Licence: PolyForm Noncommercial 1.0.0 (see `LICENSE`). Do not relicense files.
