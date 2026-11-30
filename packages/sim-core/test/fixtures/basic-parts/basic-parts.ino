// [Diubah oleh Codex - 2026-11-29] Sketch Uno untuk uji ADC, input digital, tone, RGB, relay, dan digit.
#include <Arduino.h>

void setup() {
  pinMode(12, INPUT_PULLUP);
  pinMode(2, INPUT_PULLUP);
  if (!digitalRead(12)) {
    for (uint8_t pin = 3; pin <= 10; pin++) pinMode(pin, OUTPUT);
    return;
  }
  Serial.begin(115200);
  pinMode(4, INPUT_PULLUP);
  pinMode(10, OUTPUT);
  analogWrite(5, 64);
  analogWrite(6, 128);
  analogWrite(9, 255);
}

void loop() {
  if (!digitalRead(12)) {
    const uint8_t segments = digitalRead(2) ? 0x3f : 0xdb;
    for (uint8_t bit = 0; bit < 8; bit++) digitalWrite(3 + bit, (segments >> bit) & 1);
    delay(5);
    return;
  }

  const bool enable = digitalRead(4) == LOW;
  static bool ringing = false;
  if (enable != ringing) {
    ringing = enable;
    if (ringing) tone(7, 440);
    else noTone(7);
  }
  digitalWrite(10, !enable);
  Serial.print(analogRead(A0));
  Serial.print(',');
  Serial.print(analogRead(A1));
  Serial.print(',');
  Serial.print(digitalRead(2));
  Serial.print(',');
  Serial.println(digitalRead(4));
  delay(5);
}
