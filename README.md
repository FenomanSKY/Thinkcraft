<!-- [Diubah oleh Claude - 2026-11-30] Public README: features with real screenshots, PolyForm Noncommercial licence. -->
<!-- [Diubah oleh Gemini - 2026-12-06] Add 3D Visual Overlays & Direct Adjust section and update v0.0.2 installer SHA-256. -->
# Thinkcraft

**Design it, wire it, code it, and watch it work, all in one place.**

Thinkcraft is a free desktop app for learning and prototyping with Arduino, built as an alternative to Tinkercad.
You model the physical machine in 3D, wire the circuit on a virtual Arduino Uno, write the sketch (in C++ or blocks),
and press **Run**: the real compiled firmware runs on an emulated ATmega328P, and the 3D world reacts with
physics. A servo in the circuit swings an arm in 3D. A tomato on a 3D plate is weighed by a simulated load cell,
and the sketch decides which lane it goes to.

It runs entirely on your own computer: no account, no cloud, projects are plain files.

![Thinkcraft workbench running the Sortir Tomat example: 3D world, circuit, serial output and live sensors](docs/img/workbench.png)

> Thinkcraft is an independent project. It is not affiliated with, endorsed by, or connected to Autodesk or
> Tinkercad. "Tinkercad" is a trademark of Autodesk, Inc.

## Contents

- [Features](#features)
- [Supported parts](#supported-parts)
- [Install](#install)
- [Is it safe?](#is-it-safe)
- [Run from source](#run-from-source)
- [Project files](#project-files)
- [Development](#development)
- [Licence](#licence)

## Features

### One project: 3D model, circuit and code together

Start from a template or a blank Arduino Uno. Every project keeps the 3D scene, the circuit, the sketch and the
links between them, and everything shares one undo history (Ctrl+Z / Ctrl+Y), including assistant changes.

![Home screen with the example templates](docs/img/home.png)

### Real Arduino code, really compiled and emulated

- Monaco code editor for `sketch.ino`, with compile errors shown on the line.
- Sketches are compiled by the real `arduino-cli` (Arduino AVR core 1.8.8) and the resulting firmware runs on an
  emulated ATmega328P (avr8js): GPIO, ADC, PWM, timers, Serial and I²C.
- Run, pause, reset, and simulation speed from 0.25× to 4×. The simulated clock keeps real time on a normal PC.
- Serial Monitor (send and receive) and a live Serial Plotter.

![Serial Plotter in the light theme](docs/img/plotter-light.png)

### Circuit editor with live parts

Drag parts onto the breadboard, click pin to pin to wire, and every part shows its live state while the sketch runs:
LCD text, OLED pixels, motor RPM, LED brightness, servo angle. Sensors have controls (sliders, buttons, keypads) so
you can test the sketch's response by hand.

![Circuit view: LCD and DC motor example running](docs/img/circuit.png)

### Blocks for beginners

An optional Blockly editor generates readable Arduino C++ (pins, timing, Serial, servo, load cell, …). Switch back
to text at any time; the generated code is yours to edit.

![Block editor next to the generated code](docs/img/blocks.png)

### 3D design tools

Boxes, cylinders, spheres, cones, wedges, text and engineering parts (rollers, perforated plates, brackets, gears).
Mark a shape as a **hole** to cut it from others (CSG), group, align, mirror, and set exact sizes in millimetres.
Import STL, OBJ and 3MF models.

![Design view: a hole subtracted from a box](docs/img/design.png)

### Physics with real materials

The 3D world runs rigid-body physics (Rapier), stepped by the simulated MCU clock, so a 500 ms pulse in the sketch
is a 500 ms pulse in the physics. Every object has a physical material: preset (rubber, steel, aluminium, ABS and
PLA plastic, wood, glass, foam, cardboard, soft fruit, or custom) with density, static and dynamic friction, restitution (bounciness), stiffness,
rolling resistance, and a magnet flag. Mass is computed from size and density, or locked to a value.

<p>
  <img src="docs/img/materials.png" alt="Material card in the Inspector" width="243">
</p>

### Conveyor belts that behave like belts

A conveyor is one closed rubber belt wrapped around its rollers. It carries objects through friction (not by
teleporting them), so heavy or slippery loads can slip. The belt slows down under load according to its tension and
stiffness, sags between rollers, and the rollers spin at the matching speed. Drive it from a DC motor or a relay.

![Closed-loop conveyor belt around its rollers](docs/img/conveyor.png)

### Bindings: the circuit drives the world, the world feeds the sensors

A binding connects a part to a 3D object. Write bindings move or light up objects; read bindings turn physics into
sensor readings that the sketch sees. 28 part types have bindings, for example:

| Part | 3D effect or reading |
| --- | --- |
| Servo, stepper, DC motor | Rotate an object (angle, steps, continuous spin), drive a conveyor |
| Solenoid, relay | Push an object (offset), glow, start or stop a conveyor |
| LED, RGB LED, WS2812B, buzzer | Glow and colour on objects |
| LCD, SSD1306 OLED, 7-segment, TM1637 | The display contents appear on the object's face |
| Load cell (HX711), FSR | Weight / force from physical contact |
| TCS3200 | Colour of the object in front of the sensor |
| MPU6050 | Acceleration and rotation rate of the object it is mounted on |
| HC-SR04, IR obstacle | Distance to the nearest object (ray cast) |
| IR line, PIR, reed / hall, tilt, rotary encoder, BMP280 | Surface colour, motion, magnets, tilt angle, rotation, altitude |

![Bindings: MPU6050 on a tilted box, RGB LED colouring a sphere, ultrasonic distance, LCD text on a panel](docs/img/bindings.png)

### Visual overlays & direct 3D adjust

Sensors, connectors, and their physical relationships are drawn right inside the 3D Sim Lab viewport so you can inspect and tune them visually:

- **Sensors:** laser/ultrasonic beams with live surface-hit markers, TCS3200 colour cones, and load-cell weigh-plate highlights.
- **Connectors & angles:** Tinkercad-style Axle Connector hubs, 3D angle protractor arcs (`Min`/`Max` sweep + live angle needle), linear actuator stroke tracks, and conveyor belt direction arrows.
- **Direct visual adjust:** click any 3D overlay badge to select its object, drag the 3D protractor angle / stroke / pivot / range handles directly in the viewport, or fine-tune values in the Inspector's **Connector / Joint** and **Binding** sliders (every change supports Ctrl+Z / Ctrl+Y). Use the **Visual overlays** toolbar button to toggle categories on or off.

![3D visual overlays for sensors, connectors, angle protractors, relationship links, and direct visual adjustment](docs/previews/thinkcraft-visual-overlays-preview.png)

### AI assistant that proposes, never overwrites

Ask Claude Code or Codex (if installed on your computer) about the project. They read it through a built-in MCP
server and can only **propose** changes as cards (code, circuit, 3D world). You apply each card yourself, and every
apply is one undo step. No API key is stored by Thinkcraft; the agents use their own login.

![Assistant proposal cards](docs/img/assistant.png)

*(Screenshot taken with the built-in test agent.)*

### Example: Sortir Tomat (tomato sorter)

The flagship template: tomatoes roll down a conveyor onto a weigh plate. The load cell and colour sensor feed the
sketch, which classifies each tomato by size and ripeness, opens the stopper gate and aims the servo diverter at the
right lane. Everything you see is driven by the compiled sketch and physics, not by animation.

![Sortir Tomat after sorting](docs/img/world.png)

## Supported parts

Arduino Uno, breadboard, and:

- **Output:** LED, RGB LED, WS2812B NeoPixel strip, piezo buzzer, relay module, micro servo, solenoid + MOSFET,
  DC motor (MOSFET or H-bridge driver), 28BYJ-48 stepper + ULN2003.
- **Displays:** LCD 16×2 I²C, SSD1306 OLED 128×64, 7-segment digit, TM1637 4-digit display.
- **Input:** push button, slide switch, potentiometer, joystick, rotary encoder, 4×4 matrix keypad.
- **Sensors:** load cell + HX711, TCS3200 colour, HC-SR04 ultrasonic, FSR, LDR, TMP36 / LM35, DHT11 / DHT22, DS18B20,
  BMP280, MPU6050, DS3231 clock, PIR, IR obstacle, IR line tracker, tilt, reed and hall switches, sound, MQ-2 gas,
  soil moisture, rain / water, flame.

The [user guide](docs/USER_GUIDE.md) lists each part's pins, libraries and controls.

## Install

**Windows (x64):** download `Thinkcraft Setup <version>.exe` from the
[Releases](https://github.com/FenomanSKY/Thinkcraft/releases) page and run it. The installer includes everything:
the app, Arduino CLI, the Arduino AVR core and the libraries used by the examples. No internet connection is needed
after installing. Projects are saved in `%APPDATA%\Thinkcraft\projects`.

The first launch takes a little longer while the Arduino toolchain is set up.

## Is it safe?

Windows may show **"Windows protected your PC"** when you run the installer. The installer is not code-signed
(signing certificates are a yearly paid service), and SmartScreen warns about every new unsigned download. It is
not a virus detection. Click **More info** → **Run anyway**.

Before that, you can check the file:

- **Hash:** `Get-FileHash .\Thinkcraft.Setup.0.0.2.exe -Algorithm SHA256` must print
  `453d06c06fb6ca618741f70584b01c47280a6e3a2991161da4392beff59f9856`.
- **What it does:** [SECURITY.md](SECURITY.md) lists every program it starts, every folder it writes and its network
  use (none: no telemetry, no update check, the window only talks to its own server on `127.0.0.1`). Each claim
  points to the code. You can ask an AI agent to check them; [AGENTS.md](AGENTS.md) tells it where to look.
- **Measure it yourself:** in a clone of this repository (after `npm install`),
  `node apps/desktop/test/network.e2e.mjs "<path to Thinkcraft.exe>"` runs the app, compiles and runs an example, and
  fails if any connection leaves your computer.
- **Or build it yourself** from this source code (below).

## Run from source

Thinkcraft is a desktop app: the window, the local server, the Arduino toolchain and the AI command-line agents
(Claude Code, Codex) all run on your computer, side by side. Requirements: Windows x64, Node.js 20+ and
[arduino-cli](https://arduino.github.io/arduino-cli/) on `PATH` (or set `RAKIT_ARDUINO_CLI`).

```bash
npm install
npm run setup:arduino -w @rakit/server   # installs arduino:avr and the example libraries into .rakit/arduino (once)
npm run desktop                           # opens Thinkcraft in its own window
```

On Windows you can also double-click **`start.cmd`**: it installs missing dependencies and opens the app.
`npm run desktop:dev` adds hot reload; Ctrl+Shift+I opens DevTools.
`powershell -NoProfile -File scripts/install-shortcut.ps1` creates a **Thinkcraft** shortcut on the Desktop.

### Build the Windows app

`npm run desktop:package` creates **`Thinkcraft\Thinkcraft.exe`** in the project folder, and
`npm run desktop:installer` also writes **`Thinkcraft Setup <version>.exe`** next to it. Packaging uses Electron
Builder and the project-local Arduino core and libraries prepared by `npm run setup:arduino -w @rakit/server`.

## Project files

Runs from source save projects under `.rakit/projects/<name>/` (`RAKIT_PROJECTS_DIR` overrides it).
Each project contains `project.json` (parts, wires, layout, editor mode, blocks, bindings), `sketch.ino` and
`scene.json` (3D objects and materials). They are plain text and work well with git.

| Variable | Default | Purpose |
|---|---|---|
| `RAKIT_ARDUINO_CLI` | `arduino-cli` on `PATH` / WinGet | Path to the arduino-cli executable |
| `RAKIT_ARDUINO_DIR` | `.rakit/arduino` | Isolated arduino-cli data (cores, libraries) |
| `RAKIT_PROJECTS_DIR` | `.rakit/projects` | Where projects are saved |

The server only listens on `127.0.0.1`.

## Development

The UI is a React app inside Electron. For fast UI work and the automated browser tests, `npm run dev` serves it
on 127.0.0.1:5173 with the API server on 127.0.0.1:5174; this developer mode is not a separate product.

```bash
npm test                 # unit + integration tests (server, sim-core, world3d, web)
npm run typecheck
node apps/web/e2e/smoke.mjs   # browser tests (dev servers running); see apps/web/e2e/README.md
node apps/desktop/test/window.e2e.mjs  # Windows window, WebGL and shutdown
```

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). UI design: [design/DESIGN.md](design/DESIGN.md).
Internal package names (`@rakit/*`, `RAKIT_*` variables) come from the project's earlier name and are kept for
compatibility.

## Licence

Thinkcraft is **source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE).
Copyright (c) 2026 FenomanSKY.

- **Free** for personal use, learning, teaching, schools, universities, research, hobby projects, and charitable
  or public-interest organisations. You may use, change and share it for these purposes.
- **Commercial use is not allowed** without permission: selling it, bundling it into a paid product or service,
  or using it inside a business for profit. To ask for a commercial licence, open an issue on this repository.

Third-party components keep their own licences. Main ones: avr8js (MIT), three.js (MIT), Monaco (MIT), React (MIT),
manifold-3d (Apache-2.0), Rapier (Apache-2.0), Blockly (Apache-2.0), Model Context Protocol SDK (MIT).
Thinkcraft runs [Arduino CLI](https://github.com/arduino/arduino-cli) (GPL-3.0) as a separate program. The Windows
package ships Arduino CLI, the Arduino AVR core and the libraries used by the examples; every bundled component and
its licence is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) (full texts in `licenses/`).
