// [Diubah oleh Codex - 2026-11-29] Fixture Uno untuk pulsa DHT11/DHT22 dan DHT.h.
#include <Arduino.h>
#ifdef DHT_ADAFRUIT
#include <DHT.h>
DHT dht11(4, DHT11);
DHT dht22(7, DHT22);

void reportSensor(DHT &sensor) {
  const float humidity = sensor.readHumidity(true);
  const float temperature = sensor.readTemperature();
  if (isnan(humidity) || isnan(temperature)) {
    Serial.println(F("timeout"));
    return;
  }
  Serial.print(humidity, 1);
  Serial.print(',');
  Serial.println(temperature, 1);
}
#else
uint16_t waitWhile(uint8_t pin, uint8_t level) {
  const uint32_t start = micros();
  while (digitalRead(pin) == level) {
    if (micros() - start > 200) return 0;
  }
  return micros() - start;
}

void reportSensor(uint8_t pin, bool dht11) {
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
  if (dht11) delay(20);
  else delayMicroseconds(1100);
  pinMode(pin, INPUT_PULLUP);
  delayMicroseconds(55);

  if (!waitWhile(pin, LOW) || !waitWhile(pin, HIGH)) {
    Serial.println(F("timeout"));
    return;
  }
  uint8_t bytes[5] = {};
  for (uint8_t bit = 0; bit < 40; bit++) {
    const uint16_t lo = waitWhile(pin, LOW);
    const uint16_t hi = waitWhile(pin, HIGH);
    if (!lo || !hi) {
      Serial.println(F("timeout"));
      return;
    }
    bytes[bit / 8] <<= 1;
    bytes[bit / 8] |= hi > lo;
  }
  if (uint8_t(bytes[0] + bytes[1] + bytes[2] + bytes[3]) != bytes[4]) {
    Serial.println(F("checksum"));
    return;
  }
  const float humidity = dht11 ? bytes[0] + bytes[1] * 0.1f : ((bytes[0] << 8) | bytes[1]) * 0.1f;
  const float temperature = dht11 ? bytes[2] + bytes[3] * 0.1f
    : (((bytes[2] & 0x7f) << 8) | bytes[3]) * ((bytes[2] & 0x80) ? -0.1f : 0.1f);
  Serial.print(humidity, 1);
  Serial.print(',');
  Serial.println(temperature, 1);
}
#endif

void setup() {
  Serial.begin(115200);
#ifdef DHT_ADAFRUIT
  dht11.begin();
  dht22.begin();
#endif
}

void loop() {
#ifdef DHT_ADAFRUIT
  reportSensor(dht11);
  reportSensor(dht22);
#else
  reportSensor(4, true);
  reportSensor(7, false);
#endif
  delay(12);
}
