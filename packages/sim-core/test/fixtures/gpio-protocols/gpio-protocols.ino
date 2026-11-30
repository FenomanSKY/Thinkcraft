// [Diubah oleh Codex - 2026-11-29] GPIO Uno real untuk kuadratur, scan matriks, dan sekuens stepper.
#include <Arduino.h>

const uint8_t sequence[] = {1, 3, 2, 6, 4, 12, 8, 9};
const char keys[] = "123A456B789C*0#D";
int edges = 0;
uint8_t lastEncoder = 3;
uint8_t phase = 0;
uint32_t stepAt = 0;
uint32_t printAt = 0;

void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT_PULLUP);
  pinMode(3, INPUT_PULLUP);
  pinMode(8, INPUT_PULLUP);
  for (uint8_t row = 0; row < 4; row++) pinMode(A0 + row, INPUT_PULLUP);
  for (uint8_t coil = 0; coil < 4; coil++) pinMode(9 + coil, OUTPUT);
}

void loop() {
  const uint8_t encoder = (digitalRead(2) << 1) | digitalRead(3);
  if (encoder != lastEncoder) {
    const uint8_t transition = (lastEncoder << 2) | encoder;
    const bool forward = transition == 13 || transition == 4 || transition == 2 || transition == 11;
    edges += forward ? 1 : -1;
    lastEncoder = encoder;
  }

  char key = '-';
  for (uint8_t col = 0; col < 4; col++) {
    pinMode(4 + col, OUTPUT);
    digitalWrite(4 + col, LOW);
    for (uint8_t row = 0; row < 4; row++) {
      if (digitalRead(A0 + row) == LOW) key = keys[row * 4 + col];
    }
    pinMode(4 + col, INPUT);
  }

  const uint32_t now = millis();
  if (now - stepAt >= 4) {
    stepAt = now;
    phase = (phase + (digitalRead(8) ? 1 : 6)) & 7;
    for (uint8_t i = 0; i < 4; i++) digitalWrite(9 + i, (sequence[phase] >> i) & 1);
  }

  if (now - printAt >= 5) {
    printAt = now;
    Serial.print(edges);
    Serial.print(',');
    Serial.println(key);
  }
}
