// [Diubah oleh Gemini - 2026-11-29] Contoh sketsa LoadCell menggunakan library HX711 (Rob Tillaart, MIT)

#include <HX711.h>

const uint8_t PIN_DOUT = 2;
const uint8_t PIN_SCK = 3;
const float SCALE_COUNTS_PER_GRAM = 420.0f;

HX711 scale;

void setup() {
  Serial.begin(9600);
  scale.begin(PIN_DOUT, PIN_SCK);
  scale.set_scale(SCALE_COUNTS_PER_GRAM);
  scale.tare(2);
  Serial.println("READY");
}

void loop() {
  float grams = scale.get_units(2);
  Serial.print("WEIGHT:");
  Serial.println(grams, 2);
  delay(50);
}
