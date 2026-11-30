<!-- [Diubah oleh Gemini - 2026-11-29] Dokumentasi API dan contoh pemakaian @rakit/sim-core (Fase 1 + Fase 2a) -->

# `@rakit/sim-core`

ATmega328P (Arduino Uno, 16 MHz) simulation core built on top of [`avr8js`](https://github.com/wokwi/avr8js) (MIT).
Implements the `SimCommand` / `SimEvent` / `PinId` / `PartInstance` contract from `@rakit/shared`, runs headlessly in Node.js for tests, and ships a Web Worker wrapper for browser UIs.

## Features (Phase 1 & Phase 2a)

- **MCU**: ATmega328P at 16 MHz, 32 KB Intel HEX flash loader, 2 KB SRAM, 1 KB EEPROM.
- **Peripherals**: GPIO Ports B / C / D (`D0`..`D13`, `A0`..`A5`), Timer0 / Timer1 / Timer2, USART0 (`Serial`, 9600..115200+ bps, buffered RX & TX), ADC (`A0`..`A5`, 0..5 V), cycle-accurate PWM duty tracking (`D3`, `D5`, `D6`, `D9`, `D10`, `D11`), plus a cycle-accurate part scheduler (`scheduleCycles`).
- **Event Batching**: Flushes up to ~60 Hz (`batchIntervalMs = 16` ms default). `pin` events fire only when pin levels change; high-frequency PWM / frequency-sensor / bit-bang chatter is coalesced while exact duty and sensor state are delivered via `pwm` and `partState` events.
- **Timing**: Exact CPU cycle accounting (`simTimeMs = cycles / 16_000`), real-time speed multiplier (`0.1`..`4`), `realTimeFactor` telemetry, plus synchronous `runFor(ms)` for deterministic headless tests.
- **Parts (`SimPart`)**:
  - `Led` — reflects digital pin level and PWM duty (`partState: { on, brightness }`).
  - `PushButton` — `pullup` or `pulldown` input controlled via `partInput` (`key: "pressed"`).
  - `Potentiometer` — normalized wiper position `0..1` mapped to ADC voltage `0..5 V`.
  - `Servo` — measures signal HIGH pulse width (`544..2400 µs` → `0..180°`, emits `partState: { angle, pulseUs }`).
  - `Hx711LoadCell` (`"hx711-load-cell"`) — full 24-bit signed DOUT/SCK bit-bang protocol (25/26/27 pulses for gain 128/32/64, 10/80 Hz data rate, 60 µs SCK power-down, `partInput key:"massGrams"`, optional seeded Gaussian noise).
  - `Tcs3200` (`"tcs3200"`) — S0/S1 frequency scaling (0/2/20/100%) and S2/S3 filter selection (R/G/B/clear), cycle-accurate square-wave OUT driven by `partInput` (`r`/`g`/`b`, `color`, `distanceMm`, `brightness`).
  - `Fsr` (`"fsr"`) — force-dependent nonlinear resistance curve in a 10 kΩ voltage divider to ADC (`partInput key:"forceN"`).
  - `HcSr04` (`"hc-sr04"`) — ultrasonic sensor (`TRIG` ≥ 10 µs → `ECHO` HIGH for `2 · distance / 343 m/s`, `partInput key:"distanceCm"`).
  - `SolenoidMosfet` (`"solenoid-mosfet"`) — MOSFET gate-driven solenoid with realistic pull-in/release delay (`20 ms` default, `partState: { energized, extended, position }`).

## Quick Example (Node / Headless)

```ts
import { ArduinoUnoSim, Led, PushButton } from "@rakit/sim-core";

const sim = new ArduinoUnoSim();
sim.setParts([
  new PushButton({ id: "btn1", pin: "D2", pull: "pullup" }),
  new Led({ id: "led1", pin: "D13" }),
]);

sim.on((event) => {
  if (event.type === "serial") process.stdout.write(event.text);
  if (event.type === "partState") console.log(event.partId, event.state);
});

sim.send({ type: "load", hex: intelHexString });
sim.runFor(50);

sim.send({ type: "partInput", partId: "btn1", key: "pressed", value: true });
sim.runFor(50);
sim.dispose();
```

## Browser Web Worker Usage

```ts
import type { SimEvent } from "@rakit/shared";
import type { SimWorkerCommand } from "@rakit/sim-core";

const worker = new Worker(
  new URL("@rakit/sim-core/worker", import.meta.url),
  { type: "module" },
);

worker.onmessage = (ev: MessageEvent<SimEvent>) => {
  console.log("SimEvent:", ev.data);
};

const send = (cmd: SimWorkerCommand) => worker.postMessage(cmd);
send({
  type: "setParts",
  parts: [{ id: "servo1", kind: "servo", pins: { signal: "D9" }, props: {} }],
});
send({ type: "load", hex: intelHexString });
send({ type: "start" });
```

## Scripts

- `npm test -w @rakit/sim-core` — run headless unit tests via Vitest.
- `npm run typecheck -w @rakit/sim-core` — TypeScript strict check.
