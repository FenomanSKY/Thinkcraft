// [Diubah oleh Gemini - 2026-11-28] Mini assembler ATmega328P & generator Intel HEX untuk fixture uji headless @rakit/sim-core

import { encodeIntelHex } from "../../src/intel-hex.js";

/**
 * Tiny ATmega328P instruction builder used exclusively in unit-test fixtures
 * so `@rakit/sim-core` can be verified thoroughly without requiring `arduino-cli`.
 */
export class AvrBuilder {
  private readonly words: number[] = [];
  private readonly labels = new Map<string, number>();
  private readonly fixups: Array<{ index: number; label: string; kind: "rjmp" | "brne" | "breq" | "brlo" | "brsh" }> = [];

  get pc(): number {
    return this.words.length;
  }

  label(name: string): this {
    this.labels.set(name, this.words.length);
    return this;
  }

  nop(): this {
    this.words.push(0x0000);
    return this;
  }

  sei(): this {
    this.words.push(0x9478);
    return this;
  }

  cli(): this {
    this.words.push(0x94f8);
    return this;
  }

  /** LDI Rd (16..31), K (0..255) */
  ldi(rd: number, k: number): this {
    if (rd < 16 || rd > 31) throw new Error(`LDI requires r16..r31, got r${rd}`);
    const imm = k & 0xff;
    this.words.push(0xe000 | ((imm & 0xf0) << 4) | ((rd - 16) << 4) | (imm & 0x0f));
    return this;
  }

  /** CPI Rd (16..31), K (0..255) */
  cpi(rd: number, k: number): this {
    if (rd < 16 || rd > 31) throw new Error(`CPI requires r16..r31, got r${rd}`);
    const imm = k & 0xff;
    this.words.push(0x3000 | ((imm & 0xf0) << 4) | ((rd - 16) << 4) | (imm & 0x0f));
    return this;
  }

  /** SUBI Rd (16..31), K (0..255) */
  subi(rd: number, k: number): this {
    if (rd < 16 || rd > 31) throw new Error(`SUBI requires r16..r31, got r${rd}`);
    const imm = k & 0xff;
    this.words.push(0x5000 | ((imm & 0xf0) << 4) | ((rd - 16) << 4) | (imm & 0x0f));
    return this;
  }

  /** SBCI Rd (16..31), K (0..255) */
  sbci(rd: number, k: number): this {
    if (rd < 16 || rd > 31) throw new Error(`SBCI requires r16..r31, got r${rd}`);
    const imm = k & 0xff;
    this.words.push(0x4000 | ((imm & 0xf0) << 4) | ((rd - 16) << 4) | (imm & 0x0f));
    return this;
  }

  /** EOR Rd, Rr */
  eor(rd: number, rr: number): this {
    this.words.push(0x2400 | ((rr & 0x10) << 5) | ((rd & 0x1f) << 4) | (rr & 0x0f));
    return this;
  }

  /** OUT ioAddr (0x00..0x3F), Rr */
  out(ioAddr: number, rr: number): this {
    this.words.push(0xb800 | ((ioAddr & 0x30) << 5) | ((rr & 0x1f) << 4) | (ioAddr & 0x0f));
    return this;
  }

  /** IN Rd, ioAddr (0x00..0x3F) */
  inReg(rd: number, ioAddr: number): this {
    this.words.push(0xb000 | ((ioAddr & 0x30) << 5) | ((rd & 0x1f) << 4) | (ioAddr & 0x0f));
    return this;
  }

  /** SBI ioAddr (0x00..0x1F), bit (0..7) */
  sbi(ioAddr: number, bit: number): this {
    this.words.push(0x9a00 | ((ioAddr & 0x1f) << 3) | (bit & 0x07));
    return this;
  }

  /** CBI ioAddr (0x00..0x1F), bit (0..7) */
  cbi(ioAddr: number, bit: number): this {
    this.words.push(0x9800 | ((ioAddr & 0x1f) << 3) | (bit & 0x07));
    return this;
  }

  /** SBIC ioAddr (0x00..0x1F), bit (0..7) */
  sbic(ioAddr: number, bit: number): this {
    this.words.push(0x9900 | ((ioAddr & 0x1f) << 3) | (bit & 0x07));
    return this;
  }

  /** SBIS ioAddr (0x00..0x1F), bit (0..7) */
  sbis(ioAddr: number, bit: number): this {
    this.words.push(0x9b00 | ((ioAddr & 0x1f) << 3) | (bit & 0x07));
    return this;
  }

  /** SBRS Rr, bit */
  sbrs(rr: number, bit: number): this {
    this.words.push(0xfe00 | ((rr & 0x1f) << 4) | (bit & 0x07));
    return this;
  }

  /** SBRC Rr, bit */
  sbrc(rr: number, bit: number): this {
    this.words.push(0xfc00 | ((rr & 0x1f) << 4) | (bit & 0x07));
    return this;
  }

  /** STS dataAddr (0x0000..0xFFFF), Rr */
  sts(dataAddr: number, rr: number): this {
    this.words.push(0x9200 | ((rr & 0x1f) << 4), dataAddr & 0xffff);
    return this;
  }

  /** LDS Rd, dataAddr (0x0000..0xFFFF) */
  lds(rd: number, dataAddr: number): this {
    this.words.push(0x9000 | ((rd & 0x1f) << 4), dataAddr & 0xffff);
    return this;
  }

  rjmp(label: string): this {
    this.fixups.push({ index: this.words.length, label, kind: "rjmp" });
    this.words.push(0xc000);
    return this;
  }

  brne(label: string): this {
    this.fixups.push({ index: this.words.length, label, kind: "brne" });
    this.words.push(0xf401);
    return this;
  }

  breq(label: string): this {
    this.fixups.push({ index: this.words.length, label, kind: "breq" });
    this.words.push(0xf001);
    return this;
  }

  /**
   * Emit an exact busy-wait delay using a 24-bit counter in r20:r21:r22.
   * Each iteration executes SUBI(1) + SBCI(1) + SBCI(1) + BRNE(2) = 5 cycles (4 on final).
   */
  delayCycles(targetCycles: number, tag: string): this {
    const iters = Math.max(1, Math.round(targetCycles / 5));
    const b0 = iters & 0xff;
    const b1 = (iters >> 8) & 0xff;
    const b2 = (iters >> 16) & 0xff;
    this.ldi(20, b0)
      .ldi(21, b1)
      .ldi(22, b2)
      .label(`__delay_${tag}`)
      .subi(20, 1)
      .sbci(21, 0)
      .sbci(22, 0)
      .brne(`__delay_${tag}`);
    return this;
  }

  toBytes(): Uint8Array {
    const resolved = [...this.words];
    for (const fix of this.fixups) {
      const target = this.labels.get(fix.label);
      if (target === undefined) {
        throw new Error(`Undefined AVR label "${fix.label}"`);
      }
      const rel = target - (fix.index + 1);
      if (fix.kind === "rjmp") {
        if (rel < -2048 || rel > 2047) throw new Error(`RJMP out of range: ${rel}`);
        resolved[fix.index] = 0xc000 | (rel & 0x0fff);
      } else if (fix.kind === "brne") {
        if (rel < -64 || rel > 63) throw new Error(`BRNE out of range: ${rel}`);
        resolved[fix.index] = 0xf401 | ((rel & 0x7f) << 3);
      } else if (fix.kind === "breq") {
        if (rel < -64 || rel > 63) throw new Error(`BREQ out of range: ${rel}`);
        resolved[fix.index] = 0xf001 | ((rel & 0x7f) << 3);
      }
    }

    const bytes = new Uint8Array(resolved.length * 2);
    for (let i = 0; i < resolved.length; i++) {
      bytes[i * 2] = resolved[i] & 0xff;
      bytes[i * 2 + 1] = (resolved[i] >> 8) & 0xff;
    }
    return bytes;
  }

  toIntelHex(): string {
    return encodeIntelHex(this.toBytes());
  }
}

// ATmega328P register addresses
const IO_DDRB = 0x04;  // mem 0x24
const IO_PORTB = 0x05; // mem 0x25
const IO_PIND = 0x09;  // mem 0x29
const IO_DDRD = 0x0a;  // mem 0x2A
const IO_PORTD = 0x0b; // mem 0x2B
const IO_TCCR0A = 0x24; // mem 0x44
const IO_TCCR0B = 0x25; // mem 0x45
const IO_OCR0A = 0x27;  // mem 0x47
const IO_OCR0B = 0x28;  // mem 0x48

const MEM_ADCL = 0x78;
const MEM_ADCH = 0x79;
const MEM_ADCSRA = 0x7a;
const MEM_ADMUX = 0x7c;
const MEM_TCCR1A = 0x80;
const MEM_TCCR1B = 0x81;
const MEM_OCR1AL = 0x88;
const MEM_OCR1AH = 0x89;
const MEM_TCCR2A = 0xb0;
const MEM_TCCR2B = 0xb1;
const MEM_OCR2A = 0xb3;
const MEM_UCSR0A = 0xc0;
const MEM_UCSR0B = 0xc1;
const MEM_UCSR0C = 0xc2;
const MEM_UBRR0L = 0xc4;
const MEM_UBRR0H = 0xc5;
const MEM_UDR0 = 0xc6;

/**
 * Blink D13 (PB5) HIGH for `halfPeriodMs`, then LOW for `halfPeriodMs` (full period = 2 * halfPeriodMs).
 */
export function buildBlinkHex(halfPeriodMs: number = 100): string {
  const halfCycles = Math.round((halfPeriodMs / 1000) * 16_000_000);
  return new AvrBuilder()
    .sbi(IO_DDRB, 5) // pinMode(13, OUTPUT)
    .label("loop")
    .sbi(IO_PORTB, 5) // HIGH
    .delayCycles(halfCycles, "hi")
    .cbi(IO_PORTB, 5) // LOW
    .delayCycles(halfCycles, "lo")
    .rjmp("loop")
    .toIntelHex();
}

/**
 * USART0 echo program at given baud rate (e.g. 9600 or 115200).
 * Optionally sends a greeting string first, then echoes every RX byte back to TX.
 */
export function buildSerialEchoHex(baud: number = 9600, greeting: string = ""): string {
  // Normal mode (U2X=0): UBRR = round(16_000_000 / (16 * baud)) - 1
  const ubrr = Math.max(0, Math.round(16_000_000 / (16 * baud)) - 1);
  const b = new AvrBuilder()
    .ldi(16, (ubrr >> 8) & 0xff)
    .sts(MEM_UBRR0H, 16)
    .ldi(16, ubrr & 0xff)
    .sts(MEM_UBRR0L, 16)
    .ldi(16, 0x06) // 8N1
    .sts(MEM_UCSR0C, 16)
    .ldi(16, 0x18) // RXEN0 | TXEN0
    .sts(MEM_UCSR0B, 16);

  for (let i = 0; i < greeting.length; i++) {
    const ch = greeting.charCodeAt(i) & 0xff;
    b.label(`wait_tx_init_${i}`)
      .lds(16, MEM_UCSR0A)
      .sbrs(16, 5) // UDRE0
      .rjmp(`wait_tx_init_${i}`)
      .ldi(17, ch)
      .sts(MEM_UDR0, 17);
  }

  return b
    .label("wait_rx")
    .lds(16, MEM_UCSR0A)
    .sbrs(16, 7) // RXC0
    .rjmp("wait_rx")
    .lds(17, MEM_UDR0)
    .label("wait_tx")
    .lds(16, MEM_UCSR0A)
    .sbrs(16, 5) // UDRE0
    .rjmp("wait_tx")
    .sts(MEM_UDR0, 17)
    .rjmp("wait_rx")
    .toIntelHex();
}

/**
 * Read ADC channel (0..5) once in a loop and transmit 2 raw bytes [ADCL, ADCH] over USART0 (115200 bps)
 * every ~10 ms.
 */
export function buildAdcReaderHex(channel: number = 0): string {
  const ubrr = 8; // ~111111 bps (115200 nominal at 16 MHz U2X=0)
  return new AvrBuilder()
    .ldi(16, 0)
    .sts(MEM_UBRR0H, 16)
    .ldi(16, ubrr)
    .sts(MEM_UBRR0L, 16)
    .ldi(16, 0x06)
    .sts(MEM_UCSR0C, 16)
    .ldi(16, 0x08) // TXEN0
    .sts(MEM_UCSR0B, 16)
    // ADMUX = REFS0 (AVCC=5V, bit 6) | channel
    .ldi(16, 0x40 | (channel & 0x07))
    .sts(MEM_ADMUX, 16)
    .label("loop")
    // ADCSRA = ADEN(7) | ADSC(6) | prescaler 128 (0x07)
    .ldi(16, 0xc7)
    .sts(MEM_ADCSRA, 16)
    .label("wait_adc")
    .lds(16, MEM_ADCSRA)
    .sbrc(16, 6) // while ADSC == 1
    .rjmp("wait_adc")
    .lds(17, MEM_ADCL)
    .lds(18, MEM_ADCH)
    // Send marker 'A', then ADCL, then ADCH
    .label("tx_m")
    .lds(16, MEM_UCSR0A)
    .sbrs(16, 5)
    .rjmp("tx_m")
    .ldi(19, 0x41) // 'A'
    .sts(MEM_UDR0, 19)
    .label("tx_lo")
    .lds(16, MEM_UCSR0A)
    .sbrs(16, 5)
    .rjmp("tx_lo")
    .sts(MEM_UDR0, 17)
    .label("tx_hi")
    .lds(16, MEM_UCSR0A)
    .sbrs(16, 5)
    .rjmp("tx_hi")
    .sts(MEM_UDR0, 18)
    .delayCycles(160_000, "adc_pause") // ~10 ms
    .rjmp("loop")
    .toIntelHex();
}

/**
 * Enable hardware PWM on D6 (OC0A, Timer0 Fast PWM), D9 (OC1A, Timer1 8-bit Fast PWM),
 * and D11 (OC2A, Timer2 Fast PWM) with independent 0..255 duty registers.
 */
export function buildPwmHex(dutyD6: number, dutyD9: number, dutyD11: number): string {
  return new AvrBuilder()
    // Pin outputs: D6=PD6, D9=PB1, D11=PB3
    .sbi(IO_DDRD, 6)
    .sbi(IO_DDRB, 1)
    .sbi(IO_DDRB, 3)
    // Timer0 Fast PWM on OC0A (D6), prescaler 64
    .ldi(16, dutyD6 & 0xff)
    .out(IO_OCR0A, 16)
    .ldi(16, 0x83) // COM0A1 | WGM01 | WGM00
    .out(IO_TCCR0A, 16)
    .ldi(16, 0x03) // CS01 | CS00 (prescaler 64)
    .out(IO_TCCR0B, 16)
    // Timer1 Fast PWM 8-bit on OC1A (D9), prescaler 64
    .ldi(16, 0)
    .sts(MEM_OCR1AH, 16)
    .ldi(16, dutyD9 & 0xff)
    .sts(MEM_OCR1AL, 16)
    .ldi(16, 0x81) // COM1A1 | WGM10
    .sts(MEM_TCCR1A, 16)
    .ldi(16, 0x0b) // WGM12 | CS11 | CS10
    .sts(MEM_TCCR1B, 16)
    // Timer2 Fast PWM on OC2A (D11), prescaler 64
    .ldi(16, dutyD11 & 0xff)
    .sts(MEM_OCR2A, 16)
    .ldi(16, 0x83) // COM2A1 | WGM21 | WGM20
    .sts(MEM_TCCR2A, 16)
    .ldi(16, 0x04) // CS22 (prescaler 64 for Timer2)
    .sts(MEM_TCCR2B, 16)
    // Keep alive
    .label("idle")
    .nop()
    .rjmp("idle")
    .toIntelHex();
}

/**
 * Generate a precise 50 Hz servo pulse train on D9 (PB1) with pulse width `pulseUs` microseconds
 * inside a 20_000 us frame.
 */
export function buildServoPulseHex(pulseUs: number): string {
  const highCycles = Math.round(pulseUs * 16);
  const lowCycles = Math.round((20_000 - pulseUs) * 16);
  return new AvrBuilder()
    .sbi(IO_DDRB, 1) // D9 OUTPUT
    .label("frame")
    .sbi(IO_PORTB, 1)
    .delayCycles(highCycles, "servo_hi")
    .cbi(IO_PORTB, 1)
    .delayCycles(lowCycles, "servo_lo")
    .rjmp("frame")
    .toIntelHex();
}

/**
 * Mirror D2 input to D13 output.
 * When `activeLow` is true (INPUT_PULLUP button), D2 LOW -> D13 HIGH.
 */
export function buildButtonLedHex(activeLow: boolean = true): string {
  const b = new AvrBuilder()
    .cbi(IO_DDRD, 2) // D2 INPUT
    .sbi(IO_DDRB, 5); // D13 OUTPUT
  if (activeLow) {
    b.sbi(IO_PORTD, 2); // enable internal pull-up on D2
  } else {
    b.cbi(IO_PORTD, 2);
  }

  b.label("poll");
  if (activeLow) {
    b.sbic(IO_PIND, 2) // skip next if D2 == 0 (pressed)
      .rjmp("off")
      .sbi(IO_PORTB, 5)
      .rjmp("poll")
      .label("off")
      .cbi(IO_PORTB, 5)
      .rjmp("poll");
  } else {
    b.sbis(IO_PIND, 2) // skip next if D2 == 1 (pressed)
      .rjmp("off")
      .sbi(IO_PORTB, 5)
      .rjmp("poll")
      .label("off")
      .cbi(IO_PORTB, 5)
      .rjmp("poll");
  }
  return b.toIntelHex();
}
