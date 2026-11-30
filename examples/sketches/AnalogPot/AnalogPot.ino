// [Diubah oleh Gemini - 2026-11-28] Contoh sketsa AnalogPot (baca A0, cetak ke Serial)

const int POT_PIN = A0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int value = analogRead(POT_PIN);
  Serial.println(value);
  delay(50);
}
