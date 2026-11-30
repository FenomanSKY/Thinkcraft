// [Diubah oleh Gemini - 2026-11-29] Contoh sketsa ColorSensor untuk TCS3200 memakai pulseIn per filter (R/G/B)

const uint8_t PIN_S0 = 4;
const uint8_t PIN_S1 = 5;
const uint8_t PIN_S2 = 6;
const uint8_t PIN_S3 = 7;
const uint8_t PIN_OUT = 8;

float readChannelHz(bool s2High, bool s3High) {
  digitalWrite(PIN_S2, s2High ? HIGH : LOW);
  digitalWrite(PIN_S3, s3High ? HIGH : LOW);
  delayMicroseconds(500);

  unsigned long sumUs = 0;
  uint8_t valid = 0;
  for (uint8_t i = 0; i < 3; i++) {
    unsigned long pw = pulseIn(PIN_OUT, LOW, 25000);
    if (pw > 0) {
      sumUs += pw;
      valid++;
    }
  }
  if (valid == 0) return 0.0f;
  float avgHalfPeriodUs = (float)sumUs / (float)valid;
  return 500000.0f / avgHalfPeriodUs;
}

void setup() {
  Serial.begin(9600);
  pinMode(PIN_S0, OUTPUT);
  pinMode(PIN_S1, OUTPUT);
  pinMode(PIN_S2, OUTPUT);
  pinMode(PIN_S3, OUTPUT);
  pinMode(PIN_OUT, INPUT);

  // Skala frekuensi 20% (S0 = HIGH, S1 = LOW)
  digitalWrite(PIN_S0, HIGH);
  digitalWrite(PIN_S1, LOW);
  Serial.println("READY");
}

void loop() {
  float fR = readChannelHz(false, false); // Red:   S2=LOW,  S3=LOW
  float fG = readChannelHz(true, true);   // Green: S2=HIGH, S3=HIGH
  float fB = readChannelHz(false, true);  // Blue:  S2=LOW,  S3=HIGH

  const char* dominant;
  float maxRG = fR > fG ? fR : fG;
  float diffRG = fR > fG ? (fR - fG) : (fG - fR);
  if (fR > fB * 2.0f && fG > fB * 2.0f && diffRG < maxRG * 0.35f) {
    dominant = "YELLOW";
  } else if (fR >= fG && fR >= fB) {
    dominant = "RED";
  } else if (fG >= fR && fG >= fB) {
    dominant = "GREEN";
  } else {
    dominant = "BLUE";
  }

  Serial.print("R:");
  Serial.print(fR, 0);
  Serial.print(" G:");
  Serial.print(fG, 0);
  Serial.print(" B:");
  Serial.print(fB, 0);
  Serial.print(" COLOR:");
  Serial.println(dominant);
  delay(40);
}
