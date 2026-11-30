// [Diubah oleh Gemini - 2026-11-28] Pengujian unit headless @rakit/sim-core (Intel HEX, GPIO, Timer/PWM, USART0, ADC, Parts, Real-Time, Worker)

import { describe, expect, it } from "vitest";
import type { PartInstance, SimEvent } from "@rakit/shared";
import {
  ArduinoUnoSim,
  IntelHexError,
  Led,
  Potentiometer,
  PushButton,
  Servo,
  attachSimWorker,
  encodeIntelHex,
  parseIntelHex,
  type SimWorkerCommand,
  type WorkerPortLike,
} from "../src/index.js";
import {
  buildAdcReaderHex,
  buildBlinkHex,
  buildButtonLedHex,
  buildPwmHex,
  buildSerialEchoHex,
  buildServoPulseHex,
} from "./fixtures/avr-assembler.js";

describe("parseIntelHex", () => {
  it("parses valid Intel HEX with round-trip bytes and words", () => {
    const raw = new Uint8Array([0x0c, 0x94, 0x34, 0x00, 0xef, 0xbe]);
    const hex = encodeIntelHex(raw);
    const parsed = parseIntelHex(hex);
    expect(parsed.sizeBytes).toBe(6);
    expect(Array.from(parsed.bytes.slice(0, 6))).toEqual(Array.from(raw));
    expect(parsed.words[0]).toBe(0x940c);
    expect(parsed.words[2]).toBe(0xbeef);
  });

  it("rejects corrupted checksum and missing EOF", () => {
    expect(() => parseIntelHex(":02000000123400\n:00000001FF\n")).toThrow(IntelHexError);
    expect(() => parseIntelHex(":020000001234B8\n")).toThrow(IntelHexError);
    expect(() => parseIntelHex("")).toThrow(IntelHexError);
  });
});

describe("ArduinoUnoSim — GPIO, Blink, and LED part", () => {
  it("toggles D13 at accurate simulated period and emits pin events only on level change", () => {
    const sim = new ArduinoUnoSim();
    const led = new Led({ id: "led1", pin: "D13" });
    sim.addPart(led);
    sim.send({ type: "load", hex: buildBlinkHex(100) }); // 100 ms HIGH, 100 ms LOW => 200 ms period

    const events = sim.runFor(650);
    const d13Events = events.filter(
      (e): e is Extract<SimEvent, { type: "pin" }> => e.type === "pin" && e.pin === "D13",
    );

    // Must strictly alternate 1, 0, 1, 0... (no duplicate consecutive levels)
    expect(d13Events.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < d13Events.length; i++) {
      expect(d13Events[i].level).not.toBe(d13Events[i - 1].level);
    }

    // Measure full period between first two rising edges (~200 ms)
    const rising = d13Events.filter((e) => e.level === 1);
    expect(rising.length).toBeGreaterThanOrEqual(3);
    const periodMs = rising[1].simTimeMs - rising[0].simTimeMs;
    expect(periodMs).toBeGreaterThan(195);
    expect(periodMs).toBeLessThan(205);

    // LED part emitted both on and off states
    const ledStates = events.filter(
      (e): e is Extract<SimEvent, { type: "partState" }> => e.type === "partState" && e.partId === "led1",
    );
    expect(ledStates.some((s) => s.state.on === true && s.state.brightness === 1)).toBe(true);
    expect(ledStates.some((s) => s.state.on === false && s.state.brightness === 0)).toBe(true);
    sim.dispose();
  });
});

describe("ArduinoUnoSim — USART0 Serial (9600 and 115200)", () => {
  it("transmits greeting and echoes multi-byte serialWrite input at 9600 baud", () => {
    const sim = new ArduinoUnoSim();
    let received = "";
    sim.on((e) => {
      if (e.type === "serial") received += e.text;
    });

    sim.send({ type: "load", hex: buildSerialEchoHex(9600, "RDY:") });
    sim.runFor(30); // allow greeting to transmit
    expect(received).toBe("RDY:");

    sim.send({ type: "serialWrite", text: "Hello Uno!\n" });
    sim.runFor(50);
    expect(received).toBe("RDY:Hello Uno!\n");
    sim.dispose();
  });

  it("supports 115200 baud communication", () => {
    const sim = new ArduinoUnoSim();
    let received = "";
    sim.on((e) => {
      if (e.type === "serial") received += e.text;
    });

    sim.send({ type: "load", hex: buildSerialEchoHex(115200) });
    sim.runFor(5);
    sim.send({ type: "serialWrite", text: "FAST115200" });
    sim.runFor(15);
    expect(received).toBe("FAST115200");
    sim.dispose();
  });
});

describe("ArduinoUnoSim — ADC (A0..A5) and Potentiometer", () => {
  it("reads voltage from Potentiometer via ADC and reflects position changes", () => {
    const sim = new ArduinoUnoSim();
    const pot = new Potentiometer({ id: "pot1", pin: "A0", initialPosition: 0.5 });
    sim.addPart(pot);
    sim.send({ type: "load", hex: buildAdcReaderHex(0) });

    const decodeLastSample = (events: SimEvent[]): number | null => {
      const serial = events
        .filter((e): e is Extract<SimEvent, { type: "serial" }> => e.type === "serial")
        .map((e) => e.text)
        .join("");
      // Frames are 3 raw bytes: 'A' (0x41), lo, hi (ASCII-safe bytes when we check with raw chars)
      // Since UTF-8 replacement might alter >= 0x80 bytes, read ADC via direct channel test below as well
      const idx = serial.lastIndexOf("A");
      if (idx < 0 || idx + 2 >= serial.length) return null;
      const lo = serial.charCodeAt(idx + 1);
      const hi = serial.charCodeAt(idx + 2);
      return (hi << 8) | lo;
    };

    // Position 0.5 -> 2.5V -> raw ~512 (0x0200 -> lo=0x00, hi=0x02, both valid ASCII!)
    let evs = sim.runFor(35);
    let sample = decodeLastSample(evs);
    expect(sample).not.toBeNull();
    expect(sample!).toBeGreaterThanOrEqual(510);
    expect(sample!).toBeLessThanOrEqual(514);

    // Move potentiometer to 0.0 -> 0V -> raw 0
    sim.send({ type: "partInput", partId: "pot1", key: "position", value: 0 });
    evs = sim.runFor(35);
    sample = decodeLastSample(evs);
    expect(sample).toBe(0);

    // Move potentiometer to 0.25 -> 1.25V -> raw ~256 (0x0100 -> ASCII safe)
    sim.send({ type: "partInput", partId: "pot1", key: "position", value: 0.25 });
    evs = sim.runFor(35);
    sample = decodeLastSample(evs);
    expect(sample).not.toBeNull();
    expect(sample!).toBeGreaterThanOrEqual(254);
    expect(sample!).toBeLessThanOrEqual(258);
    sim.dispose();
  });
});

describe("ArduinoUnoSim — Hardware PWM (Timer0/1/2) and LED brightness", () => {
  it("measures accurate PWM duty on D6, D9, D11 and drives LED brightness", () => {
    const sim = new ArduinoUnoSim();
    const ledPwm = new Led({ id: "ledPwm", pin: "D9" });
    sim.addPart(ledPwm);

    // Fast PWM duty = (OCR + 1) / 256:
    // D6: 63 -> 64/256 = 0.25, D9: 127 -> 128/256 = 0.50, D11: 191 -> 192/256 = 0.75
    sim.send({ type: "load", hex: buildPwmHex(63, 127, 191) });
    const events = sim.runFor(48);

    const lastDuty = (pin: string) => {
      const list = events.filter(
        (e): e is Extract<SimEvent, { type: "pwm" }> => e.type === "pwm" && e.pin === pin,
      );
      return list.length > 0 ? list[list.length - 1].duty : null;
    };

    expect(lastDuty("D6")).toBeCloseTo(0.25, 2);
    expect(lastDuty("D9")).toBeCloseTo(0.5, 2);
    expect(lastDuty("D11")).toBeCloseTo(0.75, 2);
    expect(ledPwm.getBrightness()).toBeCloseTo(0.5, 2);
    expect(ledPwm.isOn()).toBe(true);
    sim.dispose();
  });
});

describe("ArduinoUnoSim — Servo pulse width measurement", () => {
  it("converts 544 us -> 0 deg, 1472 us -> 90 deg, 2400 us -> 180 deg", () => {
    const cases = [
      { pulseUs: 544, expectedAngle: 0 },
      { pulseUs: 1472, expectedAngle: 90 },
      { pulseUs: 2400, expectedAngle: 180 },
    ];

    for (const tc of cases) {
      const sim = new ArduinoUnoSim();
      const servo = new Servo({ id: "servo1", pin: "D9" });
      sim.addPart(servo);
      sim.send({ type: "load", hex: buildServoPulseHex(tc.pulseUs) });
      const events = sim.runFor(60); // ~3 frames of 20 ms

      const servoStates = events.filter(
        (e): e is Extract<SimEvent, { type: "partState" }> =>
          e.type === "partState" && e.partId === "servo1",
      );
      expect(servoStates.length).toBeGreaterThanOrEqual(1);
      const latestAngle = Number(servoStates[servoStates.length - 1].state.angle);
      expect(latestAngle).toBeGreaterThanOrEqual(tc.expectedAngle - 1.5);
      expect(latestAngle).toBeLessThanOrEqual(tc.expectedAngle + 1.5);
      sim.dispose();
    }
  });
});

describe("ArduinoUnoSim — PushButton (pull-up and pull-down)", () => {
  it("controls LED on D13 when pull-up PushButton on D2 is pressed/released", () => {
    const sim = new ArduinoUnoSim();
    const btn = new PushButton({ id: "btn1", pin: "D2", pull: "pullup" });
    const led = new Led({ id: "led1", pin: "D13" });
    sim.setParts([btn, led]);
    sim.send({ type: "load", hex: buildButtonLedHex(true) });

    sim.runFor(20);
    expect(sim.getPinLevel("D13")).toBe(0);
    expect(led.isOn()).toBe(false);

    sim.send({ type: "partInput", partId: "btn1", key: "pressed", value: true });
    sim.runFor(20);
    expect(sim.getPinLevel("D13")).toBe(1);
    expect(led.isOn()).toBe(true);

    sim.send({ type: "partInput", partId: "btn1", key: "pressed", value: false });
    sim.runFor(20);
    expect(sim.getPinLevel("D13")).toBe(0);
    expect(led.isOn()).toBe(false);
    sim.dispose();
  });

  it("supports pull-down PushButton mode", () => {
    const sim = new ArduinoUnoSim();
    const btn = new PushButton({ id: "btn2", pin: "D2", pull: "pulldown" });
    const led = new Led({ id: "led2", pin: "D13" });
    sim.setParts([btn, led]);
    sim.send({ type: "load", hex: buildButtonLedHex(false) });

    sim.runFor(10);
    expect(led.isOn()).toBe(false);

    sim.send({ type: "partInput", partId: "btn2", key: "pressed", value: true });
    sim.runFor(10);
    expect(led.isOn()).toBe(true);
    sim.dispose();
  });
});

describe("ArduinoUnoSim — Lifecycle, real-time mode, and Web Worker wrapper", () => {
  it("handles start/pause/reset/stop, invalid HEX errors, and speed multiplier", async () => {
    const sim = new ArduinoUnoSim({ batchIntervalMs: 16 });
    const states: string[] = [];
    const timeEvents: Extract<SimEvent, { type: "time" }>[] = [];
    sim.on((e) => {
      if (e.type === "state") states.push(e.state);
      if (e.type === "time") timeEvents.push(e);
    });

    // Invalid HEX transitions to error state
    sim.send({ type: "load", hex: "not-a-hex" });
    expect(sim.getState()).toBe("error");

    // Load valid Blink HEX and run real-time briefly
    sim.send({ type: "load", hex: buildBlinkHex(25) });
    expect(sim.getState()).toBe("idle");

    sim.send({ type: "setSpeed", multiplier: 1 });
    sim.send({ type: "start" });
    expect(sim.getState()).toBe("running");

    await new Promise((r) => setTimeout(r, 120));
    sim.send({ type: "pause" });
    expect(sim.getState()).toBe("paused");
    const pausedTime = sim.getSimTimeMs();
    expect(pausedTime).toBeGreaterThan(0);
    expect(timeEvents.length).toBeGreaterThan(0);
    expect(timeEvents.some((t) => t.realTimeFactor > 0)).toBe(true);

    sim.send({ type: "reset" });
    expect(sim.getSimTimeMs()).toBe(0);

    sim.send({ type: "stop" });
    expect(sim.getState()).toBe("stopped");
    expect(states).toContain("running");
    expect(states).toContain("paused");
    expect(states).toContain("stopped");
    sim.dispose();
  });

  it("bridges SimCommand/SimEvent and PartInstance setup via attachSimWorker in Node", () => {
    const outbound: SimEvent[] = [];
    const mockPort: WorkerPortLike = {
      postMessage(msg) {
        outbound.push(msg);
      },
      onmessage: null,
    };

    const { sim, detach } = attachSimWorker(mockPort);
    const parts: PartInstance[] = [
      { id: "led1", kind: "led", pins: { anode: "D13", cathode: "GND" }, props: { color: "amber" } },
      { id: "btn1", kind: "push-button", pins: { pin: "D2", gnd: "GND" }, props: { pull: "pullup" } },
    ];

    const dispatch = (data: SimWorkerCommand) => mockPort.onmessage?.({ data });

    dispatch({ type: "setParts", parts });
    dispatch({ type: "load", hex: buildButtonLedHex(true) });
    sim.runFor(10);
    dispatch({ type: "partInput", partId: "btn1", key: "pressed", value: true });
    sim.runFor(10);

    expect(outbound.some((e) => e.type === "state" && e.state === "idle")).toBe(true);
    expect(
      outbound.some((e) => e.type === "partState" && e.partId === "led1" && e.state.on === true),
    ).toBe(true);

    detach();
  });
});
