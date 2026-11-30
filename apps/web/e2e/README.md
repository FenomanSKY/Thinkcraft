# Browser smoke test

1. `npm run dev -w @rakit/server` (127.0.0.1:5174) and `npm run dev -w @rakit/web` (127.0.0.1:5173)
2. `node apps/web/e2e/smoke.mjs <outDir>` — uses the system Chrome via playwright-core.

Covers: home screen, starter sandbox (compile, run, pot → ADC → servo, button → LED, undo, plotter, light theme,
compile error marker), Sortir Tomat template (create, run, ripe red 120 g tomato → "MATANG BESAR -> jalur 1", Ctrl+S, Recent list).
Each run creates a new `sortir-tomat-N` project in `.rakit/projects/`; delete them afterwards.

`repro-sortir-realtime.ts` runs the template headless in real-time mode (needs the server for compiling).

Other browser tests (same dev servers): `world.mjs`, `circuit.mjs`, `inspector.mjs`, `blocks.mjs` (switch to blocks, edit a field, run, LED D13 blinks, undo back to text), and `assistant.mjs` (start the server with `RAKIT_ASSISTANT_MOCK=1`; uses a scripted agent, no AI quota).
