// [Diubah oleh Gemini - 2026-11-29] Contoh sketsa Ultrasonic untuk HC-SR04 (TRIG 10 us -> pulseIn ECHO)

const uint8_t PIN_TRIG = 11;
const uint8_t PIN_ECHO = 12;

void setup() {
  Serial.begin(9600);
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  digitalWrite(PIN_TRIG, LOW);
  Serial.println("READY");
}

void loop() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);

  unsigned long durationUs = pulseIn(PIN_ECHO, HIGH, 30000);
  float distanceCm = ((float)durationUs * 0.0343f) / 2.0f;

  Serial.print("DIST:");
  Serial.println(distanceCm, 2);
  delay(40);
}
