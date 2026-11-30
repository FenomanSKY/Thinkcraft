// [Diubah oleh Codex - 2026-11-29] Sketch AVR untuk dua LCD di satu bus dan kedua mode motor.
#include <Wire.h>
#ifdef LCD_LIBRARY
#include <LiquidCrystal_PCF8574.h>
#endif

#ifdef LCD_LIBRARY
void showText() {
  // [Diubah oleh Claude - 2026-11-30] LiquidCrystal_PCF8574 (BSD-3-Clause) instead of LiquidCrystal_I2C.
  LiquidCrystal_PCF8574 lcd(0x27);
  LiquidCrystal_PCF8574 alternate(0x3F);
  lcd.begin(16, 2);
  lcd.setBacklight(255);
  lcd.print(F("Rakit Studio"));
  lcd.setCursor(0, 1);
  lcd.print(F("Motor ready"));
  alternate.begin(16, 2);
  alternate.print(F("Second LCD"));
}
#else
void sendNibble(uint8_t address, uint8_t bits, bool data) {
  const uint8_t port = (bits & 0xF0) | 0x08 | data;
  Wire.beginTransmission(address);
  Wire.write(port);
  Wire.write(port | 0x04);
  Wire.write(port);
  Wire.endTransmission();
}

void sendByte(uint8_t address, uint8_t value, bool data = false) {
  sendNibble(address, value, data);
  sendNibble(address, value << 4, data);
}

void initDisplay(uint8_t address) {
  sendNibble(address, 0x30, false);
  delay(5);
  sendNibble(address, 0x30, false);
  delayMicroseconds(150);
  sendNibble(address, 0x30, false);
  sendNibble(address, 0x20, false);
  sendByte(address, 0x28);
  sendByte(address, 0x0C);
  sendByte(address, 0x01);
  delay(2);
  sendByte(address, 0x06);
}

void text(uint8_t address, const char *value) {
  while (*value) sendByte(address, *value++, true);
}

void showText() {
  Wire.begin();
  delay(50);
  initDisplay(0x27);
  text(0x27, "Rakit Studio");
  sendByte(0x27, 0xC0);
  text(0x27, "Motor ready");
  initDisplay(0x3F);
  text(0x3F, "Second LCD");
}
#endif

void setup() {
  pinMode(7, OUTPUT);
  pinMode(8, OUTPUT);
  digitalWrite(7, HIGH);
  analogWrite(9, 128);
  analogWrite(5, 64);
  showText();
  Wire.beginTransmission(0x20);
  pinMode(13, OUTPUT);
  digitalWrite(13, Wire.endTransmission() == 2 ? HIGH : LOW);
}

void loop() {
  uint8_t mode = analogRead(A0) / 256;
  digitalWrite(7, mode != 1);
  digitalWrite(8, mode == 1 || mode == 2);
  analogWrite(9, mode == 3 ? 0 : 128);
  delay(5);
}
