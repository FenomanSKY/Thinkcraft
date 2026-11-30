// [Diubah oleh Claude - 2026-11-30] Uses LiquidCrystal_PCF8574 (BSD-3-Clause).
// [Diubah oleh Codex - 2026-11-29] Tampilkan suhu TMP36 pada LCD dan warna pada RGB LED.
#include <Wire.h>
#include <LiquidCrystal_PCF8574.h>

LiquidCrystal_PCF8574 lcd(0x27);

void setup() {
  lcd.begin(16, 2);
  lcd.setBacklight(255);
  lcd.print(F("TMP36 temp"));
}

void loop() {
  const float volts = analogRead(A0) * (5.0f / 1024.0f);
  const float celsius = (volts - 0.5f) * 100.0f;
  lcd.setCursor(0, 1);
  lcd.print(F("                "));
  lcd.setCursor(0, 1);
  lcd.print(celsius, 1);
  lcd.print(F(" C"));

  const bool hot = celsius >= 32.0f;
  const bool cool = celsius < 18.0f;
  analogWrite(9, hot ? 220 : 0);
  analogWrite(10, hot || cool ? 0 : 150);
  analogWrite(11, cool ? 220 : 0);
  delay(250);
}
