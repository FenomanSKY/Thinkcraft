// [Diubah oleh Gemini - 2026-11-28] Contoh sketsa SerialEcho (UART 9600 bps)

void setup() {
  Serial.begin(9600);
}

void loop() {
  while (Serial.available() > 0) {
    int incoming = Serial.read();
    Serial.write(incoming);
  }
}
