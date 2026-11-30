// [Diubah oleh Codex - 2026-11-29] Sketch Wire yang membaca ketiga perangkat register I2C.
#include <Wire.h>

void writeRegisters(uint8_t address, uint8_t reg, const uint8_t *data, uint8_t count) {
  Wire.beginTransmission(address);
  Wire.write(reg);
  Wire.write(data, count);
  Wire.endTransmission();
}
void writeByte(uint8_t address, uint8_t reg, uint8_t data) {
  writeRegisters(address, reg, &data, 1);
}
void readRegisters(uint8_t address, uint8_t reg, uint8_t *data, uint8_t count) {
  Wire.beginTransmission(address);
  Wire.write(reg);
  if (Wire.endTransmission(false) || Wire.requestFrom(address, count) != count) {
    Serial.println(F("Wire error"));
    memset(data, 0, count);
    return;
  }
  while (count--) *data++ = Wire.read();
}
uint8_t readByte(uint8_t address, uint8_t reg) {
  uint8_t byte;
  readRegisters(address, reg, &byte, 1);
  return byte;
}
uint16_t wordLE(const uint8_t *bytes) { return (uint16_t(bytes[1]) << 8) | bytes[0]; }
int16_t wordBE(const uint8_t *bytes) { return (uint16_t(bytes[0]) << 8) | bytes[1]; }
int32_t adc20(const uint8_t *bytes) { return (int32_t(bytes[0]) << 12) | (int32_t(bytes[1]) << 4) | (bytes[2] >> 4); }
uint8_t bcd(uint8_t n) { return 10 * (n >> 4) + (n & 15); }

uint8_t trim[24];
constexpr uint8_t RTC = 0x68;
constexpr uint8_t BMP = 0x76;
constexpr uint8_t MPU = 0x69;

void setup() {
  Serial.begin(115200);
  Wire.begin();
  if (readByte(BMP, 0xd0) != 0x58 || readByte(MPU, 0x75) != 0x68 || readByte(MPU, 0x6b) != 0x40) {
    Serial.println(F("Identity error"));
  }
  readRegisters(BMP, 0x88, trim, sizeof trim);
  writeByte(BMP, 0xf4, 0x25);
  if (!(readByte(BMP, 0xf3) & 8)) Serial.println(F("No forced conversion"));
  delay(12);
  if (readByte(BMP, 0xf3) & 8) Serial.println(F("Conversion timeout"));
  if (readByte(BMP, 0xf4) & 3) Serial.println(F("Forced mode did not sleep"));
  writeByte(BMP, 0xf4, 0x27);
  writeByte(MPU, 0x6b, 0x01);
  writeByte(MPU, 0x1c, 0x08);
  writeByte(MPU, 0x1b, 0x08);
  const uint8_t dateTime[] = {0x59, 0x59, 0x23, 5, 0x31, 0x12, 0x26};
  writeRegisters(RTC, 0x00, dateTime, sizeof dateTime);
}

void printBmp() {
  uint8_t sample[6];
  readRegisters(BMP, 0xf7, sample, sizeof sample);
  const float tRaw = adc20(sample + 3);
  const float a = tRaw / 16384.0f - wordLE(trim) / 1024.0f;
  const float b = tRaw / 131072.0f - wordLE(trim) / 8192.0f;
  const float fine = a * int16_t(wordLE(trim + 2)) + b * b * int16_t(wordLE(trim + 4));
  const float x = fine / 2.0f - 64000.0f;
  const float offset = x * x * int16_t(wordLE(trim + 16)) / 131072.0f + x * int16_t(wordLE(trim + 14)) / 2.0f + 65536.0f * int16_t(wordLE(trim + 12));
  const float gain = (1.0f + (int16_t(wordLE(trim + 10)) * x * x / 524288.0f + int16_t(wordLE(trim + 8)) * x) / 1073741824.0f) * wordLE(trim + 6);
  const float p = (1048576.0f - adc20(sample) - offset / 4096.0f) * 6250.0f / gain;
  const float adjustment = (int16_t(wordLE(trim + 22)) * p * p / 2147483648.0f + p * int16_t(wordLE(trim + 20)) / 32768.0f + int16_t(wordLE(trim + 18))) / 16.0f;
  Serial.print(fine / 5120.0f, 2);
  Serial.print(',');
  Serial.print((p + adjustment) / 100.0f, 2);
}

void loop() {
  uint8_t dateTime[7], mpuData[14], rtcTemp[2];
  readRegisters(RTC, 0x00, dateTime, sizeof dateTime);
  readRegisters(RTC, 0x11, rtcTemp, sizeof rtcTemp);
  readRegisters(MPU, 0x3b, mpuData, sizeof mpuData);
  Serial.print(bcd(dateTime[6]));
  Serial.print(',');
  Serial.print(bcd(dateTime[5]));
  Serial.print(',');
  Serial.print(bcd(dateTime[4]));
  Serial.print(',');
  Serial.print(bcd(dateTime[0]));
  Serial.print(',');
  Serial.print(wordBE(rtcTemp) / 256.0f, 2);
  Serial.print(',');
  printBmp();
  Serial.print(',');
  Serial.print(wordBE(mpuData) / 8192.0f, 3);
  Serial.print(',');
  Serial.print(wordBE(mpuData + 4) / 8192.0f, 3);
  Serial.print(',');
  Serial.println(wordBE(mpuData + 10) / 65.5f, 2);
  delay(50);
}
