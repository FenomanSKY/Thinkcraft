<!-- // [Diubah oleh Codex - 2026-11-29] Periferal TWI, LCD dan motor di sim-core. -->
# Thinkcraft — Architecture (v0, Phase 1)

Thinkcraft is a local web app (`localhost`) that keeps the 3D model, the circuit and the Arduino code in ONE project and simulates them together. Source-available, free for noncommercial use (PolyForm Noncommercial 1.0.0). The product name lives only in `packages/shared/src/brand.ts` so it can be renamed.

## Layout (npm workspaces, TypeScript everywhere)

| Path | Owner (Phase 1) | Purpose |
|---|---|---|
| `packages/shared` | Claude | Types shared by all packages: project file format, circuit, scene, sim events, compile API. **The contract.** Change only by agreement. |
| `packages/sim-core` | Gemini | AVR (ATmega328P / Arduino Uno) simulation on top of `avr8js` (MIT). Runs in a Web Worker in the browser and in plain Node for tests. Peripherals: GPIO, ADC, PWM, USART (Serial), timers; parts: LED, push button, potentiometer, servo. |
| `apps/server` | Gemini | Local backend (Node, Fastify). `POST /api/compile` calls `arduino-cli` (separate GPL binary, invoked as a process — never linked). Project files on disk later. |
| `apps/web` | Claude | UI (Vite + React + TypeScript + Zustand), implements `design/` (tokens, layout, screens). Monaco editor, Serial Monitor, plotter, circuit view, three.js world. |
| `examples/sketches` | Gemini | Test sketches (Blink, SerialEcho, AnalogPot, ServoSweep, Button). |
| `design/` | Codex | UI/UX source of truth: `DESIGN.md`, `tokens.css`, prototype, `HANDOFF.md`. |

<!-- [Diubah oleh Codex - 2026-11-29] Mendokumentasikan origin, proses, keamanan, dan data paket desktop. -->
## Desktop

`apps/desktop` runs Electron with a single instance and restores the window from Electron's `userData`.
The main process builds the Vite UI when needed and starts Fastify on loopback with `apps/web/dist` enabled.
This puts the UI and `/api/*` on the same origin. When an API-only Rakit server is already running, Electron
reuses it and serves the build through a local HTTP server that proxies `/api/*` to Fastify. In dev mode
Vite serves the UI with HMR and proxies the API. Closing the desktop window stops Electron's own subprocesses.

The Windows package starts its bundled Fastify server on port 5274 by default using Electron's Node runtime.
`resources/rakit-root` contains the server and its dependencies, the Vite build, project templates and the Arduino toolchain.
The package initializes a writable Arduino data directory under Electron `userData` and stores projects under
`userData/projects` by default. Its dedicated API keeps those projects available when a source server is running on 5174.

The renderer uses a sandbox, context isolation, and a minimal preload. External HTTP and HTTPS links open in the
system browser. Production disables DevTools.

## Data flow

```
Monaco (sketch.ino) --POST /api/compile--> server --arduino-cli--> .hex + diagnostics
        hex --> Web Worker (sim-core ArduinoUnoSim) <--> parts (LED, button, pot, servo, later HX711/TCS3200)
        worker --SimEvent stream (serial, pin, pwm, servo angle, time)--> UI (serial monitor, plotter, circuit, 3D bindings)
        UI --SimCommand (start/pause/reset, input changes, serial write)--> worker
```

## Phases
1. Core: editor, compile, avr8js, Serial, LED/button/pot/servo. ← now
2. Circuit editor, save/open projects (`project.json`, `sketch.ino`, `scene.json`), HX711 and TCS3200.
3. 3D world: shape library + CSG (manifold-3d, Apache-2.0), STL/OBJ/3MF import, physics (Rapier), free camera, sensors and servos bound to 3D objects.
4. MCP server + AI assistant panel (Claude Code / Codex / Antigravity), diffs with approve/undo.
5. Blocks (Blockly) ✓, user docs ✓ (`README.md`, `docs/USER_GUIDE.md`), analog solver, release (needs owner OK).

Global undo/redo uses the command pattern across scene, circuit, code and AI changes (see `design/HANDOFF.md`).

## Rules
- No names, logos or assets of other products (Tinkercad, Autodesk, Wokwi…).
- Dependencies must be MIT/Apache/BSD compatible; GPL tools only as external processes.
- Every package has `npm test` that runs headless.

## Sim-core peripherals and parts

`ArduinoUnoSim` hosts an avr8js TWI peripheral. The reusable `I2CBus` dispatches address,
read, write and STOP events to registered slaves, which persist across MCU rebuilds.
On the Uno, the bus uses A4 (SDA) and A5 (SCL). LCD I2C decodes the PCF8574 latch into HD44780 commands
and emits display rows, address and backlight state. DC motor samples GPIO and PWM, integrates motor RPM
on the simulated clock and publishes shaft angle so a 3D object can follow `angle:rotateZ`. The circuit
and Inspector consume the same `partState` events.

<!-- // [Diubah oleh Codex - 2026-11-29] Model input ADC/GPIO dan pembacaan aktuator Fase 2. -->
Analog input models map the configured quantity to an Uno ADC voltage, and digital sensors drive the resolved GPIO input.
The browser and simulator share the input ranges and defaults. Joystick X/Y use separate ADC channels.
RGB uses the effective PWM duty of each channel, and the piezo buzzer measures consecutive GPIO rising edges in CPU cycles.
The relay and seven-segment digit report their GPIO state at each simulation batch.

GPIO protocols receive pin edges or schedule external drives at CPU-cycle resolution. DHT sends 40-bit frames and
DS18B20 implements ROM search, address matching, conversion polling, and the CRC-protected scratchpad for a single probe.
The rotary encoder sends Gray code transitions, and the keypad connects the selected row to its active-low column.
The stepper accepts half- and full-step sequences. TM1637 acknowledges bytes over GPIO and the WS2812B receiver latches
whole 24-bit GRB words after the reset gap.

SSD1306, DS3231, BMP280, and MPU6050 share hardware TWI with the LCD. The OLED stores and publishes GDDRAM.
The DS3231 exposes BCD clock registers, BMP280 synthesizes raw ADC words from its calibration data, and the
MPU6050 scales its six axes according to the firmware's selected ranges.

## AI assistant (Phase 4, first version)

<!-- [Diubah oleh Codex - 2026-11-29] Pemilihan model dan isolasi provider ACP. -->
The assistant never edits the project by itself.

1. `GET /api/assistant/providers` lists installed CLIs and their model choices. The browser remembers the
   provider and each provider's model locally. It sends the chosen model and selected project context to
   `POST /api/assistant/sessions`. The server validates the model before launching the CLI.
2. Claude Code, Codex and Antigravity run in scratch folders with the Rakit MCP server attached over stdio.
   Claude Code uses strict MCP configuration. Codex runs with the user config, hooks, shell and web search disabled.
   Antigravity uses `agy acp`, a private configuration directory and a custom agent exposing the Rakit MCP tools.
   Its model catalog comes from `agy models` and is cached for ten minutes. Low-effort entries are filtered out.
3. MCP tools: `get_project`, `check_sketch` (compiles with the project's arduino-cli), `propose_sketch`,
   `propose_circuit` (ops), `propose_world` (ops). Proposals are validated with zod and stored on the session;
   the MCP server reaches the Rakit server over HTTP with a per-session token.
4. The browser polls the session and shows one card per proposal (sketch diff, circuit ops, world before → after).
   **Apply** makes one undoable history step in the `assistant` domain. **Reject** discards the proposal.
   **Stop** or the five-minute timeout terminates the CLI process tree. Replies support bold, inline code, and lists.

Tests: `apps/server/test/assistant.test.ts` and `apps/web/e2e/assistant.mjs` use a mock agent that drives the
real MCP server (server started with `RAKIT_ASSISTANT_MOCK=1`).

## Physics and bindings

Rapier runs in the World view on the simulated MCU clock. Bindings in `project.json`:
`"<partState>:<effect>"` makes a part drive an object (rotate/offset/glow/color); `"sensor:massGrams"` and
`"sensor:rgb"` make an object's physics sensor feed the part. Edit them in the Inspector (select a 3D object).


<!-- [Diubah oleh Codex - 2026-11-29] Model kontak material dan conveyor parametrik. -->
### Material dan conveyor

- SceneDoc v1 menyimpan ID material dan override opsional. Katalog di `world3d` memasok Inspector, fisika, dan
  respons `get_project` asisten. Preset mewakili kondisi kering secara perkiraan. Setiap koefisien gesek, restitusi,
  dan hambatan gulir tidak berdimensi.
- Dengan `massLocked: false`, massa `m = ρV` memakai m³ dan memperhitungkan skala. `massLocked: true` memakai
  `massKg`. Volume primitif dihitung secara analitik, dan mesh tertutup memakai volume segitiga bertanda. Untuk
  sabuk, volume memakai luas penampang × panjang lintasan tengah. Objek v1 tanpa `massLocked` mempertahankan
  massa, gesekan, dan restitusi 0,05 dari perilaku sebelumnya.
- Kontak biasa memakai satu koefisien Coulomb dinamis dari Rapier. Jika salah satu objek memakai preset fisik,
  gesekan pasangan ialah `min(μd,A, μd,B)` dan restitusi pasangan ialah `max(eEf,A, eEf,B)`.
  Kontak antara dua objek lama memakai rata-rata, dengan aturan minimum untuk gesekan ≤ 0,1. Untuk kekakuan
  `E` dalam MPa, `eEf = e / √(1 + 0,05/E)` meredam pantulan benda lunak. Rapier JS 0.21 memakai benda tegar
  tanpa kekakuan kontak per collider. Hambatan gulir pada benda bundar memakai `max(Crr,A, Crr,B)` dan
  mengurangi putaran pada kontak penopang. Kerekatan berasal dari gesekan dan pilihan restitusi bahan.
- Pada setiap substep, sabuk membaca impuls normal top run dari langkah sebelumnya dan membatasinya pada
  `Jn ≤ mgΔt`. Koreksi impuls tangensial menuju kecepatan sabuk diterapkan penuh jika `|J| ≤ min(μs,A, μs,B) · Jn`.
  Saat selip, batasnya `min(μd,A, μd,B) · Jn`. Karena itu percepatan maksimum pada sabuk datar mendekati `μg`.
  Pendekatan ini memberi impuls pada pusat massa. Collider pembawa mengikuti bentang atas yang datar.
- Dengan beban `F = ΣJn/Δt`, tegangan `T`, dan kekakuan aksial `EA`, kecepatan efektif
  `v = vPerintah × (1 − min(0,12, F × (0,15/T + 1/EA)))`. Regangan awal diperkirakan dengan `T/(EA)`.
  Lendutan visual mengikuti `wℓ/(8T)` per bentang, dengan beban dibagi rata ke bentang dan lendutan dibatasi.
  Fase sabuk mengintegrasikan `vΔt` dan rol mengintegrasikan `ωΔt` dengan `ω = v/r`. Putaran, selip, dan
  semua sensor tetap mengikuti waktu MCU. Sabuk, puli, dan idler digambar sebagai rakitan. Lendutan, putaran
  puli, dan lintasan balik merupakan visual. Kontak benda berakhir saat benda meninggalkan pembawa.
- `speed:conveyorSpeed` mengalikan laju preset bertanda dengan keluaran motor. `energized:conveyorSpeed`
  memakai laju itu saat relay aktif. Keduanya hanya berlaku pada runtime dan berhenti saat MCU berhenti.

## Blocks (Blockly)

`apps/web/src/blocks/arduino.ts` defines the Arduino blocks, the toolbox and a C++ generator (`ArduinoGenerator`:
`#include`s and globals are collected, then `setup()`/`loop()`; integer literals are written as-is, expressions get a cast).
Blocks are one-way: the workspace (`ProjectFile.blocks`, Blockly JSON) is the source and `sketch.ino` is regenerated on
every change (`setBlocks`, merged into one undo step per edit burst). `ProjectFile.editor` (`text` | `blocks`) picks the
editor; switching to blocks asks first because it replaces the sketch. `BlocksPane` reloads the workspace with events off
when undo/redo changes `blocks`. In Node tests Blockly loads through its CJS build (vitest), so generator tests do not need
a browser; e2e: `apps/web/e2e/blocks.mjs`.
