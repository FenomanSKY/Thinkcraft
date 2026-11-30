// [Diubah oleh Gemini - 2026-11-28] Contoh sketsa Blink (D13, periode 1000 ms)

const int LED_PIN = 13;

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(500);
  digitalWrite(LED_PIN, LOW);
  delay(500);
}
