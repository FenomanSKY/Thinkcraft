// [Diubah oleh Codex - 2026-11-29] Sketch Uno untuk ACK TM1637 dan pulsa GRB 800 kHz.
#include <Arduino.h>
#ifdef DISPLAY_LIBRARIES
#include <TM1637Display.h>
#include <Adafruit_NeoPixel.h>
TM1637Display tm(4, 5);
Adafruit_NeoPixel strip(2, 6, NEO_GRB | NEO_KHZ800);
#else
const uint8_t clk = 4;
const uint8_t dio = 5;
void line(uint8_t pin, bool bit) {
  if (bit) pinMode(pin, INPUT_PULLUP);
  else {
    digitalWrite(pin, LOW);
    pinMode(pin, OUTPUT);
  }
  delayMicroseconds(5);
}

bool transaction(const uint8_t *bytes, uint8_t count) {
  bool ack = true;
  line(dio, true);
  line(clk, true);
  line(dio, false);
  while (count--) {
    const uint8_t byte = *bytes++;
    for (uint8_t bit = 0; bit < 8; bit++) {
      line(clk, false);
      line(dio, byte & (1 << bit));
      line(clk, true);
    }
    line(clk, false);
    line(dio, true);
    line(clk, true);
    ack = ack && (digitalRead(dio) == LOW);
    line(clk, false);
  }
  line(dio, false);
  line(clk, true);
  line(dio, true);
  return ack;
}

// Each bit takes exactly 20 CPU cycles (1.25 µs). The falling edge is at cycle 6 or 12.
#define NOP "nop\n\t"
#define WS_BIT(reg, bit) \
  "out %[port], %[hi]\n\t" NOP NOP NOP NOP \
  "sbrs %[" #reg "], " #bit "\n\t" \
  "out %[port], %[lo]\n\t" NOP NOP NOP NOP NOP \
  "out %[port], %[lo]\n\t" NOP NOP NOP NOP NOP NOP NOP
#define WS_BYTE(reg) WS_BIT(reg, 7) WS_BIT(reg, 6) WS_BIT(reg, 5) WS_BIT(reg, 4) WS_BIT(reg, 3) WS_BIT(reg, 2) WS_BIT(reg, 1) WS_BIT(reg, 0)

void sendPixels(const uint8_t *bytes) {
  const uint8_t lo = PORTD & ~_BV(PD6);
  const uint8_t hi = lo | _BV(PD6);
  const uint8_t old = SREG;
  cli();
  asm volatile(WS_BYTE(g0) WS_BYTE(r0) WS_BYTE(b0) WS_BYTE(g1) WS_BYTE(r1) WS_BYTE(b1)
    : : [port] "I" (_SFR_IO_ADDR(PORTD)), [hi] "r" (hi), [lo] "r" (lo),
    [g0] "r" (bytes[0]), [r0] "r" (bytes[1]), [b0] "r" (bytes[2]),
    [g1] "r" (bytes[3]), [r1] "r" (bytes[4]), [b1] "r" (bytes[5]) : "memory");
  SREG = old;
}
#endif

void setup() {
  pinMode(6, OUTPUT);
  pinMode(13, OUTPUT);
#ifdef DISPLAY_LIBRARIES
  strip.begin();
#endif
}

void loop() {
  const int mode = analogRead(A0) / 256;
  static int previous = -1;
  if (mode == previous) return;
  previous = mode;
  const uint8_t start[] = {0x06, 0x5b, 0x4f, 0x66};
  const uint8_t updated[] = {0x7f, 0x3f, 0x77, 0x80};
  const uint8_t colors1[] = {0x20, 0x40, 0x10, 0x01, 0x02, 0x04};
  const uint8_t colors2[] = {0x00, 0xff, 0x7f, 0xaa, 0x10, 0x58};
  const uint8_t *colors = mode == 0 ? colors1 : colors2;
#ifdef DISPLAY_LIBRARIES
  tm.setBrightness(mode ? 2 : 5, mode != 2);
  tm.setSegments(mode ? updated : start);
  digitalWrite(13, HIGH);
  if (mode < 2) {
    strip.setPixelColor(0, colors[1], colors[0], colors[2]);
    strip.setPixelColor(1, colors[4], colors[3], colors[5]);
    strip.show();
  }
#else
  const uint8_t data[] = {0x40};
  const uint8_t brightness[] = {uint8_t(mode == 0 ? 0x8d : mode == 1 ? 0x8a : 0x82)};
  const uint8_t *digits = mode == 0 ? start : updated;
  const uint8_t display[] = {0xc0, digits[0], digits[1], digits[2], digits[3]};
  const bool ackMode = transaction(data, sizeof data);
  const bool ackData = transaction(display, sizeof display);
  const bool ackDisplay = transaction(brightness, sizeof brightness);
  digitalWrite(13, ackMode && ackData && ackDisplay);
  if (mode < 2) sendPixels(colors);
  else {
    digitalWrite(6, HIGH);
    delayMicroseconds(9);
    digitalWrite(6, LOW);
  }
#endif
  delayMicroseconds(350);
}
