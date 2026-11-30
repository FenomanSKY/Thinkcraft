<!-- // [Diubah oleh Codex - 2026-11-29] Referensi motor, LCD I2C, dan templat. -->
# Thinkcraft — User guide

This guide walks through one project from start to finish. Setup is in the [README](../README.md).

## 1. Home

The home screen lists your recent projects and two ways to start:

- **Starter sandbox**: an Arduino Uno with a potentiometer, a push button, an LED on D13 and a servo.
  Good for trying things; it is not saved until you press **Save**.
- **Sortir Tomat** (example): a tomato sorter. Tomatoes roll onto a weigh plate, a load cell (HX711)
  and a colour sensor (TCS3200) measure them, and a servo + solenoid push each one into a lane.

## 2. The workbench

| Area | What it does |
|---|---|
| Header | Projects › project name, **Undo / Redo**, **History**, run box (**Run** / Pause, Stop, Reset, run time, speed 0.25×–4×), **Save** icon, theme |
| Library (left) | **Components**: search (press `/`), groups you can fold, click a part to add it. **Objects**: the 3D objects of the scene; click one to select it. **Import model** at the bottom |
| Centre | **Split** (3D + circuit), **World**, **Circuit**, **Design**. Each view has a title bar; the 3D tools (select, move, rotate, snap, orbit/fly, perspective, physics, reset, fit) sit in the bar under the view. The three layout icons hide or show the Library, the Dock and the Inspector |
| Bindings strip | Part ↔ object pairs (first three; **Manage** shows all). Click a card to select that object |
| Dock (bottom) | **Code** (with `sketch.ino`, **Text / Blocks** and **Compile**), **Serial Monitor**, **Plotter**, **Build output**; the icon on the right folds it |
| Inspector (right) | Settings and live controls of the selected part or 3D object |
| Rail (far left) | Projects, Workbench, **Assistant**, keyboard shortcuts |

Status bar (bottom): compiler, project file, board, number of bindings and whether everything is saved.

Keyboard: **/** search parts, **Ctrl+S** save, **Ctrl+Z** undo, **Ctrl+Y** (or Ctrl+Shift+Z) redo, **Delete** removes the selected wire,
**Esc** cancels wiring.

## 3. Write the code

**Text**: the Code tab is a full editor. **Compile** checks the sketch without running it; errors are underlined
and the first one is shown under the editor. Full compiler output is in **Build output**.

**Blocks**: switch the toggle above the editor from **Text** to **Blocks**. Rakit asks first, because blocks
generate `sketch.ino` and replace the text (you can undo the switch). The workspace is on the left, the
generated code on the right.

![Block editor](img/blocks.png)

Block categories:

- *Program*: `setup` / `loop forever`
- *Pins*: pin mode, digital write/read, analog read, PWM write, pulseIn
- *Time & maths*: wait (ms), millis, map, numbers and arithmetic
- *Logic & loops*: if/else, comparisons, repeat, while
- *Serial*: begin, print / println
- *Parts*: servo attach / write, HX711 begin / read grams
- *Variables*

Switching back to **Text** keeps the generated code so you can continue by hand. Blocks are saved with the project.

## 4. Build the circuit

1. Click a part in the Library (e.g. **LED**). It appears next to the board.
2. Click a pin on the part, then a pin on the board. A wire is drawn; the Inspector shows the connection.
3. Select a wire and press **Delete** to remove it.

Wiring changes apply the next time you press **Run**. While running, the Inspector shows live values
(LED on/off, servo angle, load cell grams) and controls (turn the pot, hold the button, set the force on the FSR,
set the distance for the ultrasonic sensor).

### Component reference

<!-- // [Diubah oleh Codex - 2026-11-29] Pindahkan tabel part ke panduan rangkaian dan satukan tabel pin. -->

| Part | Signals | Live value |
|---|---|---|
| DC motor with MOSFET | EN from a PWM pin | Signed RPM and shaft angle |
| DC motor with L293D/L298N-style driver | IN1 and IN2 for direction, EN for PWM. An unwired EN uses the difference between the two inputs. | Signed RPM, direction and shaft angle |
| LCD I2C (16×2) | SDA → A4, SCL → A5. Choose 0x27 or 0x3F in the Inspector to match the sketch. | Display characters and backlight |
| Piezo buzzer | SIG to a digital pin | Frequency from `tone()` in Hz |
| RGB LED | R, G, B to GPIO or PWM. COM to GND for common cathode or 5 V for common anode. | RGB and brightness |
| Relay module | IN to a digital pin. Select the input polarity in the Inspector. | Energised state |
| Slide switch, tilt switch, reed switch | OUT to a digital pin | Closed state, active low |
| Photoresistor (LDR) | AO to an analog pin | Illuminance in lx and divider voltage |
| TMP36, LM35 | AO to an analog pin | Temperature in °C. TMP36 adds a 0.5 V offset. |
| PIR (HC-SR501) | OUT to a digital pin | Motion, active high |
| IR obstacle, IR line tracker, Hall switch | OUT to a digital pin | Detection, active low |
| Sound, MQ-2, soil moisture, rain/water, flame | AO to an analog pin and/or OUT to a digital pin | Adjustable level and active-low threshold |
| Joystick | X and Y to analog pins, SW to a digital pin | Two axes and active-low button |
| 7-segment digit | A–G and optionally DP to digital pins. COM selects polarity. | Individual segments |
| DHT11, DHT22 | DATA to a digital pin | Temperature and relative humidity sent as pulse-width frames |
| DS18B20 | DATA to a digital pin, one probe per pin | 1-Wire conversion and scratchpad temperature |
| Rotary encoder | A and B to digital pins, SW optional | Detents and active-low button |
| 4×4 matrix keypad | R1–R4 and C1–C4 to digital pins. Drive one column low at a time. | Selected key |
| 28BYJ-48 + ULN2003 | IN1–IN4 to digital pins in coil order | Signed half-steps and shaft angle |
| TM1637 | CLK and DIO to digital pins | Four seven-segment digits and display brightness |
| SSD1306 OLED (128×64) | SDA → A4, SCL → A5, 0x3C or 0x3D | Monochrome framebuffer |
| DS3231 | SDA → A4, SCL → A5, 0x68 | Simulated UTC clock and sensor temperature |
| BMP280 | SDA → A4, SCL → A5, 0x76 or 0x77 | Temperature and pressure |
| MPU6050 | SDA → A4, SCL → A5, 0x68 or 0x69 | Six manually adjustable acceleration and angular-rate axes |
| WS2812B strip | DATA to a digital pin, 800 kHz GRB | Colors of 1–64 pixels |

<!-- // [Diubah oleh Codex - 2026-11-29] Tabel part GPIO dan pustaka LCD yang digunakan. -->
Home includes **LCD and DC motor**, **Motor speed with potentiometer**, and **LCD thermometer**. The LCD templates use
Matthias Hertel’s `LiquidCrystal_PCF8574` 2.2.0 (BSD-3-Clause): `#include <LiquidCrystal_PCF8574.h>`,
`LiquidCrystal_PCF8574 lcd(0x27);`, `lcd.begin(16, 2);`, `lcd.setBacklight(255);`. The simulated LCD emulates the
PCF8574 backpack and the HD44780 controller, so other I²C LCD libraries work too once installed.

The level sliders represent simulated quantities. AO scales linearly from 0 to 5 V on the comparator modules.
OUT asserts when the input reaches the threshold set in the Inspector. Select **Monitor tone** on the buzzer to hear it.
The buzzer starts muted and audio follows the selected part while the simulation runs.

I2C modules can share A4 and A5. Give each module a unique address. If the DS3231 is on the bus, choose 0x69 on
the MPU6050. The RTC clock advances with the simulated Uno, including when its speed changes.

## 5. Run

Press **Run**: the sketch is compiled (first time takes longer) and the simulated Uno starts.
Use **Serial Monitor** to read and send text, and **Plotter** to graph numbers you print
(`Serial.println(value)` or `name:value` pairs).

## 6. The 3D world

<!-- // [Diubah oleh Codex - 2026-11-29] Document direct shape editing in World and Design. -->

Open **World** or **Design** and stop the simulation to edit. Use right-drag to orbit, middle-drag to pan
and the wheel to zoom. **Fit** frames the selection or the scene.

1. Open **Library → Objects → Shapes**. Click a thumbnail to add it at the center of the view or drag it
   onto the workplane. Use **Shape** and **Add** on the toolbar, or import an **STL, OBJ or 3MF** model.
2. Click an object to select it. Drag its body to move on the XY workplane at the chosen snap step.
   Hold **Shift** to constrain movement to one axis. Drag the cone above the object to lift it on Z.
3. Drag a white bottom corner to resize X and Y, an edge midpoint to resize one axis, or the top
   square to change height. Hold **Shift** on a corner to keep proportions. Hold **Alt** to resize from
   the center. Click an **L**, **W** or **H** label, enter a size in millimeters and press **Enter**.
4. Drag a curved arrow to rotate about its axis. Rotation snaps to 15° increments or to 1° with **Shift**.
5. Use **Shift+click** to select multiple objects. Use **Align** to match edges or centers along an axis,
   **Mirror** to flip on an axis, and **Ctrl+D** to duplicate. To cut a hole, overlap a **Hole** with a
   **Solid**, select both, then click **Group**. **Ungroup** restores the operands.

The **Inspector** also edits name, dimensions, position, color, material and physics properties such as
mass and friction. Locked objects stay in place. Each completed drag can be undone with **Ctrl+Z**.

**Physics** starts with **Run** and follows the simulated Arduino clock. **Stop** returns objects to
their scene positions and enables editing again. **Reset physics** resets the physics poses.


<!-- [Diubah oleh Codex - 2026-11-29] Panduan material fisik dan conveyor. -->
### Material dan belt conveyor

Pilih objek 3D dan buka **Material** di Inspector. Preset seperti baja, karet, kaca, atau tomat mengatur densitas,
gesekan, pantulan, kekakuan, dan hambatan gulir. **Massa terhitung** mengikuti densitas dan volume objek. Aktifkan
**Kunci massa** untuk memasukkan massa tetap dalam gram. Pada proyek lama, **Gunakan preset fisik** menerapkan
nilai bahan ke objek yang dipilih. Setiap perubahan bisa dibatalkan dengan **Undo**.

Tambahkan **Belt conveyor** melalui **Library → Objects → Engineering**. Atur panjang, lebar, diameter rol,
jumlah idler, ketebalan sabuk, tegangan, kecepatan, dan arah di kartu **Conveyor**. Material sabuk ada di kartu
**Material**. Sabuk mengitari dua puli. Tanda melintang memperlihatkan gerak sabuk dan rol berputar mengikuti laju
sabuk. Tegangan yang lebih rendah membuat sabuk lebih melendut dan kehilangan lebih banyak kecepatan saat berbeban.

Buka **World** lalu tekan **Run**. Conveyor tanpa binding memakai laju yang diatur di Inspector, seperti pada
**Sortir Tomat**. Untuk mengaturnya dari rangkaian, pilih **Atur laju sabuk dari motor** pada motor DC atau
**Nyalakan sabuk saat relay aktif** pada relay. Motor mengalikan kecepatan preset dengan keluaran bertanda. Relay
mengaktifkan laju preset saat berenergi. Bahan licin lebih lambat mengikuti sabuk, dan benda jatuh jika ujungnya
tidak terhubung ke permukaan penerima.

## 7. Bindings: connect parts to objects

A binding links a circuit part to a 3D object. In the object Inspector, under **Bindings**:

1. Choose the **part** (e.g. `servo1`) and the **effect** (e.g. `angle → rotate Z`), then **+ Bind**.
2. Adjust *scale* and *offset* (e.g. servo 0–180° → arm −45…45° is scale 0.5, offset −45).

| Part | Effects |
|---|---|
| Servo | angle → rotate X/Y/Z |
| DC motor | shaft angle → rotate Z via the binding in the motor templates |
| Solenoid | energised → offset along X/Y/Z |
| LED | brightness → glow |
| Load cell (HX711) | reads the mass of objects resting on the bound plate |
| Colour sensor (TCS3200) | reads the colour of the object over the bound zone |

Sensor bindings make the object a physics sensor automatically.

## 8. The assistant

<!-- [Diubah oleh Codex - 2026-11-29] Pilihan provider, model, dan autentikasi Antigravity. -->
Press **✦** on the rail. The **Provider** menu shows which local CLIs are installed: Claude Code (`claude`),
Codex (`codex`), and Antigravity (`agy`). Use **Model** to choose a model. Rakit remembers your provider and
your model choice for each provider. Codex support is experimental. Antigravity uses an isolated configuration
for each session and can use `GEMINI_API_KEY` from the environment that starts Thinkcraft.

- Choose what the assistant may read: **Code**, **Circuit**, **Scene**, **Serial log**.
- Ask a question, e.g. *"Why does the servo not move?"* or *"Add a status LED on D13 that lights while the
  solenoid is on."* (Ctrl+Enter sends.)
- The agent runs in an empty folder with only Rakit's tools: it can read the project and check that a sketch
  compiles, but it cannot touch your files.
- Proposed changes arrive as **cards** with a diff. **Apply** makes the change as one undo step; **Reject**
  discards it; after undoing, **Apply again** is offered. **Stop** cancels a running request.

## 9. Save, history and files

**Save** (Ctrl+S) writes the project to `.rakit/projects/<name>/`. "Unsaved changes" in the header means the
history has moved since the last save. **History** lists every step; click one to go back to it.

## Troubleshooting

| Problem | Fix |
|---|---|
| Status bar says arduino-cli is missing | Install arduino-cli, or set `RAKIT_ARDUINO_CLI`, then run `npm run setup:arduino -w @rakit/server` |
| `Servo.h` / `HX711.h` / `LiquidCrystal_PCF8574.h` not found | Run the setup command above (it installs the libraries into `.rakit/arduino`) |
| First Run is slow | The first compile builds the Arduino core; later runs reuse it |
| Wiring change has no effect | Press Stop, then Run again |
| Assistant says "Unavailable" | Install `claude`, `codex`, or `agy`, then reopen the panel |
