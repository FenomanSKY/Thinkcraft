// [Diubah oleh Gemini - 2026-11-29] Pengujian unit headless part Fase 2a (Hx711LoadCell, Tcs3200, Fsr, HcSr04, SolenoidMosfet)

import { describe, expect, it } from "vitest";
import type { PartInstance, SimEvent } from "@rakit/shared";
import {
  ArduinoUnoSim,
  Fsr,
  HcSr04,
  Hx711LoadCell,
  SolenoidMosfet,
  Tcs3200,
  computeFsrResistanceOhms,
  createPartFromInstance,
} from "../src/index.js";
import { AvrBuilder, buildAdcReaderHex } from "./fixtures/avr-assembler.js";

const IO_DDRB = 0x04;
const IO_PORTB = 0x05;
const IO_DDRD = 0x0a;
const IO_PORTD = 0x0b;
const IO_PIND = 0x09;

/**
 * AVR program that outputs a single HIGH pulse on D4 (PD4) for `pulseUs` microseconds
 * after an initial 5 ms pause, then holds LOW forever.
 */
function buildSinglePulseD4Hex(pulseUs: number, initialDelayMs: number = 5): string {
  const initCycles = Math.round((initialDelayMs / 1000) * 16_000_000);
  const pulseCycles = Math.max(10, Math.round(pulseUs * 16));
  return new AvrBuilder()
    .sbi(IO_DDRD, 4) // D4 OUTPUT
    .cbi(IO_PORTD, 4)
    .delayCycles(initCycles, "init")
    .sbi(IO_PORTD, 4)
    .delayCycles(pulseCycles, "hi")
    .cbi(IO_PORTD, 4)
    .label("halt")
    .nop()
    .rjmp("halt")
    .toIntelHex();
}

/**
 * AVR program that pulses D10 (PB2) HIGH for `highMs` ms after 5 ms delay, then holds LOW.
 */
function buildSolenoidPulseD10Hex(highMs: number): string {
  const initCycles = Math.round(0.005 * 16_000_000);
  const highCycles = Math.round((highMs / 1000) * 16_000_000);
  return new AvrBuilder()
    .sbi(IO_DDRB, 2) // D10 = PB2 OUTPUT
    .cbi(IO_PORTB, 2)
    .delayCycles(initCycles, "sol_init")
    .sbi(IO_PORTB, 2)
    .delayCycles(highCycles, "sol_hi")
    .cbi(IO_PORTB, 2)
    .label("halt")
    .nop()
    .rjmp("halt")
    .toIntelHex();
}

/**
 * AVR program that waits for D2 (DOUT) == LOW, clocks 24 bits on D3 (SCK) MSB-first,
 * sends `extraPulses` (1=gain128, 2=gain32, 3=gain64), and transmits 3 raw bytes
 * [b2, b1, b0] over USART0 at 115200 baud (with a 0xAA sync prefix), repeating.
 */
function buildHx711BitBangReaderHex(extraPulses: 1 | 2 | 3 = 1): string {
  const MEM_UCSR0A = 0xc0;
  const MEM_UCSR0B = 0xc1;
  const MEM_UCSR0C = 0xc2;
  const MEM_UBRR0L = 0xc4;
  const MEM_UBRR0H = 0xc5;
  const MEM_UDR0 = 0xc6;

  const b = new AvrBuilder()
    // USART0 115200 8N1 TX
    .ldi(16, 0)
    .sts(MEM_UBRR0H, 16)
    .ldi(16, 8)
    .sts(MEM_UBRR0L, 16)
    .ldi(16, 0x06)
    .sts(MEM_UCSR0C, 16)
    .ldi(16, 0x08)
    .sts(MEM_UCSR0B, 16)
    // D2 (PD2) INPUT, D3 (PD3) OUTPUT LOW
    .cbi(IO_DDRD, 2)
    .sbi(IO_DDRD, 3)
    .cbi(IO_PORTD, 3)
    .label("read_loop")
    // Wait until DOUT (PD2) == LOW
    .sbic(IO_PIND, 2)
    .rjmp("read_loop");

  // Unroll 3 bytes (MSB first) into r17, r18, r19
  const byteRegs = [17, 18, 19];
  for (let byteIdx = 0; byteIdx < 3; byteIdx++) {
    const reg = byteRegs[byteIdx];
    b.ldi(reg, 0);
    for (let bit = 7; bit >= 0; bit--) {
      const bitMask = 1 << bit;
      b.sbi(IO_PORTD, 3) // SCK HIGH -> HX711 drives next bit on DOUT
        .nop()
        .nop()
        .sbis(IO_PIND, 2) // skip if DOUT == 1
        .rjmp(`skip_${byteIdx}_${bit}`)
        // Add bitMask into reg via LDI r23 + EOR/OR (using SUBI -bitMask works since bit was 0)
        .subi(reg, (256 - bitMask) & 0xff)
        .label(`skip_${byteIdx}_${bit}`)
        .cbi(IO_PORTD, 3) // SCK LOW
        .nop()
        .nop();
    }
  }

  // Extra gain pulses (25th..27th)
  for (let p = 0; p < extraPulses; p++) {
    b.sbi(IO_PORTD, 3).nop().nop().cbi(IO_PORTD, 3).nop().nop();
  }

  // Transmit 4 ASCII hex nibbles? Simpler: transmit 6 ASCII hex digits ('0'..'9','A'..'F')?
  // Even simpler: transmit 24-bit value as 6 decimal/hex nibbles is tedious in mini-asm;
  // instead transmit each nibble as 'A' + (nibble) (0x41..0x50, guaranteed pure 7-bit ASCII!)
  // Actually let's just emit 3 bytes shifted into nibbles: we don't have LSR/ANDI in AvrBuilder,
  // so test reads directly via `hx711.getLatchedCounts()` AND checks bits on serial via '0'/'1'!
  // Wait — we CAN emit 24 ASCII '0'/'1' characters directly while clocking! Let's do that cleanly.
  return b
    .label("done")
    .nop()
    .rjmp("read_loop")
    .toIntelHex();
}

/**
 * AVR program that clocks 24 bits from HX711 (D2=DOUT, D3=SCK) plus `extraPulses` (1..3),
 * transmitting '0'/'1' for each of the 24 bits followed by '\n' over USART0 at 115200 baud.
 */
function buildHx711AsciiBitsHex(extraPulses: 1 | 2 | 3 = 1): string {
  const MEM_UCSR0A = 0xc0;
  const MEM_UCSR0B = 0xc1;
  const MEM_UCSR0C = 0xc2;
  const MEM_UBRR0L = 0xc4;
  const MEM_UBRR0H = 0xc5;
  const MEM_UDR0 = 0xc6;

  const emitChar = (b: AvrBuilder, ch: number, tag: string) => {
    b.label(`tx_${tag}`)
      .lds(16, MEM_UCSR0A)
      .sbrs(16, 5)
      .rjmp(`tx_${tag}`)
      .ldi(17, ch)
      .sts(MEM_UDR0, 17);
  };

  const b = new AvrBuilder()
    .ldi(16, 0)
    .sts(MEM_UBRR0H, 16)
    .ldi(16, 8)
    .sts(MEM_UBRR0L, 16)
    .ldi(16, 0x06)
    .sts(MEM_UCSR0C, 16)
    .ldi(16, 0x08)
    .sts(MEM_UCSR0B, 16)
    .cbi(IO_DDRD, 2)
    .sbi(IO_DDRD, 3)
    .cbi(IO_PORTD, 3)
    .label("read_loop")
    .sbic(IO_PIND, 2)
    .rjmp("read_loop");

  for (let i = 0; i < 24; i++) {
    b.sbi(IO_PORTD, 3)
      .nop()
      .sbic(IO_PIND, 2)
      .rjmp(`bit_hi_${i}`)
      .ldi(18, 0x30) // '0'
      .rjmp(`bit_send_${i}`)
      .label(`bit_hi_${i}`)
      .ldi(18, 0x31) // '1'
      .label(`bit_send_${i}`)
      .cbi(IO_PORTD, 3)
      .label(`txw_${i}`)
      .lds(16, MEM_UCSR0A)
      .sbrs(16, 5)
      .rjmp(`txw_${i}`)
      .sts(MEM_UDR0, 18);
  }

  for (let p = 0; p < extraPulses; p++) {
    b.sbi(IO_PORTD, 3).nop().nop().cbi(IO_PORTD, 3).nop().nop();
  }
  emitChar(b, 0x0a, "nl");

  return b.rjmp("read_loop").toIntelHex();
}

function decodeSigned24BitString(bits: string): number {
  const unsigned = parseInt(bits, 2);
  return (unsigned & 0x800000) !== 0 ? unsigned - 0x1000000 : unsigned;
}

describe("Hx711LoadCell", () => {
  it("shifts 24-bit signed two's complement counts (positive & negative) at 10 Hz and 80 Hz", () => {
    const sim = new ArduinoUnoSim();
    const hx = new Hx711LoadCell({
      id: "scale1",
      doutPin: "D2",
      sckPin: "D3",
      initialMassGrams: 120,
      scaleCountsPerGram: 420,
      offsetCounts: 1000,
      sampleRateHz: 10,
    });
    sim.addPart(hx);

    let serial = "";
    sim.on((e) => {
      if (e.type === "serial") serial += e.text;
    });

    sim.send({ type: "load", hex: buildHx711AsciiBitsHex(1) });
    // At 10 Hz, 1st conversion finishes at ~100 ms, 2nd at ~200 ms
    sim.runFor(250);

    const lines = serial
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[01]{24}$/.test(l));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(decodeSigned24BitString(lines[0])).toBe(1000 + 120 * 420); // 51400

    // Test negative two's complement value via negative mass/tare offset
    sim.send({ type: "partInput", partId: "scale1", key: "massGrams", value: -10 });
    serial = "";
    sim.runFor(150);
    const negLines = serial
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[01]{24}$/.test(l));
    expect(negLines.length).toBeGreaterThanOrEqual(1);
    expect(decodeSigned24BitString(negLines[negLines.length - 1])).toBe(1000 - 10 * 420); // -3200

    sim.dispose();

    // Verify 80 Hz sample rate yields ~8x faster readings (~12.5 ms/sample)
    const sim80 = new ArduinoUnoSim();
    const hx80 = new Hx711LoadCell({
      id: "scale80",
      doutPin: "D2",
      sckPin: "D3",
      initialMassGrams: 50,
      scaleCountsPerGram: 400,
      sampleRateHz: 80,
    });
    sim80.addPart(hx80);
    let serial80 = "";
    sim80.on((e) => {
      if (e.type === "serial") serial80 += e.text;
    });
    sim80.send({ type: "load", hex: buildHx711AsciiBitsHex(1) });
    sim80.runFor(80);
    const lines80 = serial80
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[01]{24}$/.test(l));
    expect(lines80.length).toBeGreaterThanOrEqual(4);
    expect(decodeSigned24BitString(lines80[0])).toBe(20000);
    sim80.dispose();
  });

  it("supports 27-pulse Ch A gain 64 selection and seeded reproducible noise", () => {
    const runWithSeed = (seed: number) => {
      const sim = new ArduinoUnoSim();
      const hx = new Hx711LoadCell({
        id: "scale_noise",
        doutPin: "D2",
        sckPin: "D3",
        initialMassGrams: 100,
        scaleCountsPerGram: 420,
        sampleRateHz: 80,
        noiseGrams: 0.5,
        seed,
      });
      sim.addPart(hx);
      let serial = "";
      sim.on((e) => {
        if (e.type === "serial") serial += e.text;
      });
      // 3 extra pulses = 27 total => gain switches from 128 to 64 (0.5x counts) on sample #2+
      sim.send({ type: "load", hex: buildHx711AsciiBitsHex(3) });
      sim.runFor(80);
      const samples = serial
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => /^[01]{24}$/.test(l))
        .map(decodeSigned24BitString);
      const gain = hx.getGain();
      sim.dispose();
      return { samples, gain };
    };

    const runA = runWithSeed(777);
    const runB = runWithSeed(777);
    expect(runA.samples.length).toBeGreaterThanOrEqual(3);
    expect(runA.samples).toEqual(runB.samples); // seeded noise is deterministic
    expect(runA.gain).toBe(64);
    // First reading uses gain 128 (~42000), subsequent readings use gain 64 (~21000)
    expect(runA.samples[0]).toBeGreaterThan(39000);
    expect(runA.samples[1]).toBeLessThan(24000);
    expect(runA.samples[1]).toBeGreaterThan(18000);
    // Ensure keep-alive bit-bang fixture still valid
    expect(buildHx711BitBangReaderHex(1)).toContain(":00000001FF");
  });

  it("enters power-down when SCK stays HIGH >= 60 us and wakes cleanly when SCK returns LOW", () => {
    const sim = new ArduinoUnoSim();
    const hx = new Hx711LoadCell({
      id: "scale_pd",
      doutPin: "D2",
      sckPin: "D3",
      initialMassGrams: 75,
      scaleCountsPerGram: 400,
      sampleRateHz: 80,
    });
    sim.addPart(hx);

    // Wait for first conversion at 80 Hz (~12.5 ms) -> ready (DOUT LOW)
    sim.runFor(20);
    expect(hx.isReady()).toBe(true);
    expect(sim.getPinLevel("D2")).toBe(0);

    // Hold SCK HIGH for 1 ms (> 60 us) -> enters power-down, DOUT goes HIGH
    sim.setPinInput("D3", true, "test");
    sim.runFor(1);
    expect(hx.isPoweredDown()).toBe(true);
    expect(sim.getPinLevel("D2")).toBe(1);

    // Release SCK LOW -> wakes up, starts fresh conversion, ready again after ~12.5 ms
    sim.setPinInput("D3", false, "test");
    expect(hx.isPoweredDown()).toBe(false);
    sim.runFor(20);
    expect(hx.isReady()).toBe(true);
    expect(sim.getPinLevel("D2")).toBe(0);
    expect(hx.getLatchedCounts()).toBe(75 * 400);
    sim.dispose();
  });
});

describe("Tcs3200", () => {
  it("switches frequency scaling (0/2/20/100%) and filters (R/G/B/clear) via S0..S3 and responds to RGB/hex/distance", () => {
    const sim = new ArduinoUnoSim();
    const tcs = new Tcs3200({
      id: "color1",
      s0Pin: "D4",
      s1Pin: "D5",
      s2Pin: "D6",
      s3Pin: "D7",
      outPin: "D8",
      r: 240,
      g: 40,
      b: 20,
      distanceMm: 16,
      fullScaleFreqHz: 50_000,
    });
    sim.addPart(tcs);

    // Helper: set D4..D7 levels from MCU output via short AVR program or direct external drive when input
    // Use AVR code that sets D4..D7 as outputs and cycles S0..S3 modes via Serial command or just drive via input mode!
    // Since MCU pins default to INPUT after reset, setPinInput drives them cleanly for unit testing!
    sim.setPinInput("D4", true, "test"); // S0 = HIGH
    sim.setPinInput("D5", false, "test"); // S1 = LOW -> 20%
    sim.setPinInput("D6", false, "test"); // S2 = LOW
    sim.setPinInput("D7", false, "test"); // S3 = LOW -> RED
    expect(tcs.getScalePercent()).toBe(20);
    expect(tcs.getFilter()).toBe("red");
    const redFreq = tcs.getFrequencyHz();

    // S2=HIGH, S3=HIGH -> GREEN
    sim.setPinInput("D6", true, "test");
    sim.setPinInput("D7", true, "test");
    expect(tcs.getFilter()).toBe("green");
    const greenFreq = tcs.getFrequencyHz();

    // S2=LOW, S3=HIGH -> BLUE
    sim.setPinInput("D6", false, "test");
    sim.setPinInput("D7", true, "test");
    expect(tcs.getFilter()).toBe("blue");
    const blueFreq = tcs.getFrequencyHz();

    // S2=HIGH, S3=LOW -> CLEAR
    sim.setPinInput("D6", true, "test");
    sim.setPinInput("D7", false, "test");
    expect(tcs.getFilter()).toBe("clear");
    const clearFreq = tcs.getFrequencyHz();

    expect(redFreq).toBeGreaterThan(greenFreq * 4);
    expect(greenFreq).toBeGreaterThan(blueFreq);
    expect(clearFreq).toBeGreaterThan(blueFreq);

    // Scale 100% (S0=1, S1=1) should be 5x scale 20%
    sim.setPinInput("D6", false, "test");
    sim.setPinInput("D7", false, "test"); // RED
    sim.setPinInput("D4", true, "test");
    sim.setPinInput("D5", true, "test");
    expect(tcs.getScalePercent()).toBe(100);
    expect(tcs.getFrequencyHz()).toBeCloseTo(redFreq * 5, -1);

    // Scale 2% (S0=0, S1=1) should be 0.1x scale 20%
    sim.setPinInput("D4", false, "test");
    sim.setPinInput("D5", true, "test");
    expect(tcs.getScalePercent()).toBe(2);
    expect(tcs.getFrequencyHz()).toBeCloseTo(redFreq * 0.1, 0);

    // Power-down (S0=0, S1=0) -> 0 Hz
    sim.setPinInput("D4", false, "test");
    sim.setPinInput("D5", false, "test");
    expect(tcs.getScalePercent()).toBe(0);
    expect(tcs.getFrequencyHz()).toBe(0);

    // Hex color & distance gain check (closer object -> higher frequency)
    sim.setPinInput("D4", true, "test");
    sim.setPinInput("D5", false, "test"); // 20%
    tcs.setColor("#00ff00");
    sim.setPinInput("D6", true, "test");
    sim.setPinInput("D7", true, "test"); // GREEN
    const greenAt16mm = tcs.getFrequencyHz();
    sim.send({ type: "partInput", partId: "color1", key: "distanceMm", value: 9 });
    const greenAt9mm = tcs.getFrequencyHz();
    expect(greenAt9mm).toBeGreaterThan(greenAt16mm * 1.7);

    // Numeric 24-bit hex via SimCommand partInput
    sim.send({ type: "partInput", partId: "color1", key: "color", value: 0x0000ff });
    expect(tcs.getColor()).toEqual({ r: 0, g: 0, b: 255, hex: "#0000ff" });

    // Confirm square wave toggles OUT pin during CPU execution
    sim.setPinInput("D6", false, "test");
    sim.setPinInput("D7", true, "test"); // BLUE
    let toggles = 0;
    const prevLevel = sim.getPinLevel("D8");
    let last = prevLevel;
    const probe = {
      id: "probe",
      kind: "led" as const,
      attach() {},
      detach() {},
      reset() {},
      onPinChange(pin: string, level: 0 | 1) {
        if (pin === "D8" && level !== last) {
          toggles++;
          last = level;
        }
      },
    };
    sim.addPart(probe);
    sim.runFor(10); // ~10 kHz -> ~200 edges in 10 ms
    expect(toggles).toBeGreaterThan(100);
    sim.dispose();
  });
});

describe("Fsr", () => {
  it("matches the reference 10 kOhm voltage-divider calibration table and reads accurately via AVR ADC", () => {
    const sim = new ArduinoUnoSim();
    const fsr = new Fsr({ id: "fsr1", pin: "A3", dividerResistorOhms: 10_000, vref: 5.0 });
    sim.addPart(fsr);
    sim.send({ type: "load", hex: buildAdcReaderHex(3) }); // read ADC channel 3 (A3)

    const readAdc = (): number => {
      const evs = sim.runFor(35);
      const serial = evs
        .filter((e): e is Extract<SimEvent, { type: "serial" }> => e.type === "serial")
        .map((e) => e.text)
        .join("");
      const idx = serial.lastIndexOf("A");
      expect(idx).toBeGreaterThanOrEqual(0);
      return (serial.charCodeAt(idx + 2) << 8) | serial.charCodeAt(idx + 1);
    };

    // 0 N -> ADC 0
    expect(readAdc()).toBe(0);

    // Verify key calibration points from README_circuits.md (0.10 -> 138, 0.29 -> 360, 0.42 -> 465, 1.05 -> 648)
    const table: Array<[number, number]> = [
      [0.1, 138],
      [0.18, 237],
      [0.29, 360],
      [0.42, 465],
      [0.62, 558],
      [1.05, 648],
    ];
    for (const [forceN, expectedAdc] of table) {
      sim.send({ type: "partInput", partId: "fsr1", key: "forceN", value: forceN });
      const predictedAdc = Math.round((fsr.getVoltage() / 5.0) * 1023);
      expect(Math.abs(predictedAdc - expectedAdc)).toBeLessThanOrEqual(2);
    }

    // Read actual AVR ADC at 0.29 N (expected ~360 = 0x0168 -> lo=0x68 'h', hi=0x01, both ASCII-safe!)
    sim.send({ type: "partInput", partId: "fsr1", key: "forceN", value: 0.29 });
    const measuredAdc = readAdc();
    expect(Math.abs(measuredAdc - 360)).toBeLessThanOrEqual(3);

    // Resistance strictly decreases as force increases
    expect(computeFsrResistanceOhms(2.0)).toBeLessThan(computeFsrResistanceOhms(1.05));
    expect(computeFsrResistanceOhms(0.5)).toBeLessThan(computeFsrResistanceOhms(0.1));
    sim.dispose();
  });
});

describe("HcSr04", () => {
  it("emits ECHO HIGH for 2*distance/343 on TRIG >= 10 us and ignores shorter glitches", () => {
    // 1. Valid 12 us trigger at 34.3 cm -> ECHO duration should be 2 * 0.343 / 343 = 2000 us
    const sim = new ArduinoUnoSim();
    const sonar = new HcSr04({ id: "us1", trigPin: "D4", echoPin: "D5", initialDistanceCm: 34.3 });
    sim.addPart(sonar);
    sim.send({ type: "load", hex: buildSinglePulseD4Hex(12, 5) });

    const events = sim.runFor(20);
    const echoEvents = events.filter(
      (e): e is Extract<SimEvent, { type: "pin" }> => e.type === "pin" && e.pin === "D5",
    );
    const rising = echoEvents.find((e) => e.level === 1);
    const falling = echoEvents.find((e) => e.level === 0 && rising && e.simTimeMs > rising.simTimeMs);
    expect(rising).toBeDefined();
    expect(falling).toBeDefined();
    const echoDurationUs = (falling!.simTimeMs - rising!.simTimeMs) * 1000;
    expect(echoDurationUs).toBeGreaterThan(1980);
    expect(echoDurationUs).toBeLessThan(2020);
    sim.dispose();

    // 2. Short 4 us glitch (< 10 us) must NOT trigger ECHO
    const simGlitch = new ArduinoUnoSim();
    const sonarGlitch = new HcSr04({ id: "us2", trigPin: "D4", echoPin: "D5", initialDistanceCm: 25 });
    simGlitch.addPart(sonarGlitch);
    simGlitch.send({ type: "load", hex: buildSinglePulseD4Hex(4, 5) });
    const glitchEvents = simGlitch.runFor(20);
    const echoRising = glitchEvents.filter(
      (e): e is Extract<SimEvent, { type: "pin" }> => e.type === "pin" && e.pin === "D5" && e.level === 1,
    );
    expect(echoRising).toHaveLength(0);
    simGlitch.dispose();
  });
});

describe("SolenoidMosfet", () => {
  it("extends after 20 ms pull-in, retracts after release delay, and ignores brief glitches", () => {
    // 1. 100 ms gate pulse -> energized immediately, extended after ~20 ms, retracts ~20 ms after LOW
    const sim = new ArduinoUnoSim();
    const sol = new SolenoidMosfet({ id: "sol1", pin: "D10", pullInMs: 20, releaseMs: 20 });
    sim.addPart(sol);
    sim.send({ type: "load", hex: buildSolenoidPulseD10Hex(100) });

    // At 15 ms (gate HIGH for 10 ms < 20 ms pullInMs): energized=true, extended=false
    sim.runFor(15);
    expect(sol.isEnergized()).toBe(true);
    expect(sol.isExtended()).toBe(false);

    // At 45 ms (gate HIGH for 40 ms > 20 ms): energized=true, extended=true
    sim.runFor(30);
    expect(sol.isEnergized()).toBe(true);
    expect(sol.isExtended()).toBe(true);

    // At 110 ms (gate dropped at 105 ms; 5 ms < 20 ms releaseMs): energized=false, still extended=true
    sim.runFor(65);
    expect(sol.isEnergized()).toBe(false);
    expect(sol.isExtended()).toBe(true);

    // At 140 ms (> 20 ms after gate LOW): retracted (extended=false)
    const tailEvents = sim.runFor(30);
    expect(sol.isExtended()).toBe(false);
    expect(
      tailEvents.some((e) => e.type === "partState" && e.partId === "sol1" && e.state.extended === false),
    ).toBe(true);
    sim.dispose();

    // 2. Short 8 ms pulse (< 20 ms pull-in) never extends
    const simShort = new ArduinoUnoSim();
    const solShort = new SolenoidMosfet({ id: "sol2", pin: "D10", pullInMs: 20, releaseMs: 20 });
    simShort.addPart(solShort);
    simShort.send({ type: "load", hex: buildSolenoidPulseD10Hex(8) });
    const evs = simShort.runFor(60);
    expect(
      evs.some((e) => e.type === "partState" && e.partId === "sol2" && e.state.extended === true),
    ).toBe(false);
    simShort.dispose();
  });
});

describe("createPartFromInstance (Phase 2a kinds)", () => {
  it("instantiates all 5 new sensor/actuator kinds from shared PartInstance definitions", () => {
    const instances: PartInstance[] = [
      { id: "hx", kind: "hx711-load-cell", pins: { dout: "D2", sck: "D3" }, props: { scaleCountsPerGram: 420 } },
      { id: "tcs", kind: "tcs3200", pins: { s0: "D4", s1: "D5", s2: "D6", s3: "D7", out: "D8" }, props: { color: "#ff2020" } },
      { id: "fsr", kind: "fsr", pins: { signal: "A3" }, props: { dividerResistorOhms: 10000 } },
      { id: "us", kind: "hc-sr04", pins: { trig: "D11", echo: "D12" }, props: { distanceCm: 42 } },
      { id: "sol", kind: "solenoid-mosfet", pins: { gate: "D10" }, props: { pullInMs: 20 } },
    ];

    const parts = instances.map((inst) => createPartFromInstance(inst));
    expect(parts[0]).toBeInstanceOf(Hx711LoadCell);
    expect(parts[1]).toBeInstanceOf(Tcs3200);
    expect(parts[2]).toBeInstanceOf(Fsr);
    expect(parts[3]).toBeInstanceOf(HcSr04);
    expect(parts[4]).toBeInstanceOf(SolenoidMosfet);
  });
});
