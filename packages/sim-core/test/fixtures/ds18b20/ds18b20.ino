// [Diubah oleh Codex - 2026-11-29] Sketch Uno untuk ROM Search dan konversi temperatur 1-Wire.
#include <Arduino.h>
#ifdef DALLAS_LIBRARY
#include <OneWire.h>
#include <DallasTemperature.h>
OneWire bus(4);
DallasTemperature sensors(&bus);

void setup() {
  Serial.begin(115200);
  sensors.begin();
}

void loop() {
  sensors.requestTemperatures();
  Serial.println(sensors.getTempCByIndex(0), 4);
}
#else
const uint8_t data = 4;

bool resetBus() {
  pinMode(data, OUTPUT);
  digitalWrite(data, LOW);
  delayMicroseconds(490);
  pinMode(data, INPUT_PULLUP);
  delayMicroseconds(67);
  const bool present = digitalRead(data) == LOW;
  delayMicroseconds(420);
  return present;
}

void writeBit(bool bit) {
  pinMode(data, OUTPUT);
  digitalWrite(data, LOW);
  delayMicroseconds(bit ? 5 : 62);
  pinMode(data, INPUT_PULLUP);
  delayMicroseconds(bit ? 60 : 5);
}

bool readBit() {
  pinMode(data, OUTPUT);
  digitalWrite(data, LOW);
  delayMicroseconds(2);
  pinMode(data, INPUT_PULLUP);
  delayMicroseconds(8);
  const bool bit = digitalRead(data);
  delayMicroseconds(48);
  return bit;
}

void writeByte(uint8_t value) {
  for (uint8_t bit = 0; bit < 8; bit++) writeBit(value & (1 << bit));
}

uint8_t readByte() {
  uint8_t value = 0;
  for (uint8_t bit = 0; bit < 8; bit++) value |= uint8_t(readBit()) << bit;
  return value;
}

uint8_t crc(const uint8_t *bytes, uint8_t count) {
  uint8_t result = 0;
  while (count--) {
    result ^= *bytes++;
    for (uint8_t bit = 0; bit < 8; bit++) result = (result >> 1) ^ ((result & 1) ? 0x8c : 0);
  }
  return result;
}

uint8_t address[8] = {};
bool matchSensor() {
  if (!resetBus()) return false;
  writeByte(0x55);
  for (uint8_t value : address) writeByte(value);
  return true;
}

void setup() {
  Serial.begin(115200);
  if (!resetBus()) { Serial.println(F("missing")); return; }
  writeByte(0xf0);
  for (uint8_t index = 0; index < 64; index++) {
    const bool bit = readBit();
    if (bit == readBit()) { Serial.println(F("search")); return; }
    writeBit(bit);
    address[index / 8] |= uint8_t(bit) << (index % 8);
  }
  if (address[0] != 0x28 || crc(address, 7) != address[7]) { Serial.println(F("ROM CRC")); return; }
  Serial.println(F("ROM OK"));
}

void loop() {
  if (!matchSensor()) { Serial.println(F("missing")); return; }
  writeByte(0x44);
  if (readBit()) Serial.println(F("early ready"));
  const uint32_t start = millis();
  while (!readBit() && millis() - start < 800) delay(5);
  if (!matchSensor()) { Serial.println(F("missing")); return; }
  writeByte(0xbe);
  uint8_t scratch[9];
  for (uint8_t &byte : scratch) byte = readByte();
  if (crc(scratch, 8) != scratch[8]) { Serial.println(F("scratch CRC")); return; }
  const int16_t raw = (uint16_t(scratch[1]) << 8) | scratch[0];
  Serial.println(raw / 16.0, 4);
}
#endif
