// [Diubah oleh Claude - 2026-11-30] Uses LiquidCrystal_PCF8574 (BSD-3-Clause).
// [Diubah oleh Codex - 2026-11-29] Menggerakkan motor melalui H-bridge dan menulis status ke LCD.
#include <Wire.h>
#include <LiquidCrystal_PCF8574.h>

LiquidCrystal_PCF8574 lcd(0x27);

void setup() {
  pinMode(7, OUTPUT);
  pinMode(8, OUTPUT);
  digitalWrite(7, HIGH);
  digitalWrite(8, LOW);
  analogWrite(9, 128);
  lcd.begin(16, 2);
  lcd.setBacklight(255);
  lcd.print(F("Thinkcraft"));
  lcd.setCursor(0, 1);
  lcd.print(F("Motor running"));
}

void loop() {}
