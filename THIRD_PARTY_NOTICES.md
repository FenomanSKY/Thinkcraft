<!-- [Diubah oleh Claude - 2026-11-30] Third-party components shipped with Thinkcraft and their licences. -->
# Third-party notices

Thinkcraft itself is released under the PolyForm Noncommercial License 1.0.0 (`LICENSE`). The Windows app and installer also ship the
third-party components below. Each keeps its own licence; full texts are in `licenses/` and, for Arduino libraries,
inside each library folder (`resources/rakit-root/arduino/user/libraries/<name>/`).

Checked on 2026-11-30 against the files that are actually packaged (`npm run desktop:package`).

## Runtime and toolchain (bundled as separate programs)

| Component | Version | Licence | Source |
| --- | --- | --- | --- |
| Electron (incl. Chromium, Node.js) | 45.5.0 | MIT; Chromium components listed in `LICENSES.chromium.html` next to `Thinkcraft.exe` | https://github.com/electron/electron |
| Arduino CLI (`arduino-cli.exe`) | 1.6.0 | GPL-3.0 (`licenses/GPL-3.0.txt`) | https://github.com/arduino/arduino-cli/tree/v1.6.0 |
| Arduino AVR core (`arduino:avr`) | 1.8.8 | LGPL-2.1 (`licenses/LGPL-2.1.txt`) | https://github.com/arduino/ArduinoCore-avr/tree/1.8.8 |
| avr-gcc toolchain | 7.3.0-atmel3.6.1-arduino7 | GPL-3.0 (compiler; runtime libraries carry the GCC Runtime Library Exception / avr-libc BSD licence) | https://github.com/arduino/toolchain-avr |
| avrdude | 8.0.0-arduino1 | GPL-2.0 (`licenses/GPL-2.0.txt`) | https://github.com/avrdudes/avrdude |
| arduinoOTA | 1.3.0 | GPL-3.0 | https://github.com/arduino/arduinoOTA |
| serial-discovery, mdns-discovery, dfu-discovery | 1.5.2, 1.1.0, 0.1.2 | GPL-3.0 | https://github.com/arduino |

These programs are run as separate executables (Thinkcraft starts them as child processes); they are not linked
into Thinkcraft. Their source code is available at the links above, at the listed versions.

## Arduino libraries (bundled source, compiled into the user's sketch)

| Library | Version | Licence |
| --- | --- | --- |
| Servo | 1.3.0 | LGPL-2.1 |
| HX711 (Rob Tillaart) | 0.6.6 | MIT |
| LiquidCrystal_PCF8574 (Matthias Hertel) | 2.2.0 | BSD-3-Clause |
| OneWire | 2.3.8 | MIT-style (notice in `OneWire.cpp`) |
| DallasTemperature | 4.0.6 | MIT |
| DHT sensor library (Adafruit) | 1.4.7 | MIT |
| Adafruit Unified Sensor | 1.1.15 | Apache-2.0 |
| Adafruit BusIO | 1.17.4 | MIT |
| Adafruit GFX Library | 2.0.0 | BSD-3-Clause |
| Adafruit SSD1306 | 2.5.18 | BSD-3-Clause |
| Adafruit BMP280 | 3.0.0 | MIT |
| Adafruit MPU6050 | 2.2.9 | BSD-3-Clause |
| RTClib (Adafruit) | 2.1.4 | MIT |
| TM1637 (Avishay Orpaz) | 1.2.0 | LGPL-3.0 (`licenses/LGPL-3.0.txt`) |
| Adafruit NeoPixel | 1.15.6 | LGPL-3.0 |

LGPL libraries are shipped as unmodified source; sketches compiled with them can be rebuilt by the user with a
modified copy of the library, which satisfies the LGPL relinking requirement.

`LiquidCrystal_I2C` 1.1.2 is not shipped: it has no licence, so the LCD examples use `LiquidCrystal_PCF8574` instead.
Users who prefer it can install it themselves with `arduino-cli lib install "LiquidCrystal I2C"`.

## npm packages

Server (bundled in `resources/rakit-root/node_modules`, 138 packages): MIT 123, ISC 10, BSD-3-Clause 4,
BSD-2-Clause 1. Each package keeps its own `LICENSE` file in that folder.

Web app (bundled into `apps/web/dist`): MIT (React, Zustand, Monaco Editor, three.js, glTF-Transform, marked, …),
Apache-2.0 (Blockly, Rapier `@dimforge/rapier3d-compat`, `manifold-3d`), MPL-2.0 OR Apache-2.0 (DOMPurify), ISC (semver).
