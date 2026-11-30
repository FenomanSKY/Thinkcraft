// [Diubah oleh Gemini - 2026-11-28] Contoh sketsa ServoSweep (Servo di D9, sweep 0..180)
#include <Servo.h>

const int SERVO_PIN = 9;
Servo servo;

void setup() {
  servo.attach(SERVO_PIN);
  servo.write(0);
  delay(30);
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 15) {
    servo.write(angle);
    delay(30);
  }
  for (int angle = 180; angle >= 0; angle -= 15) {
    servo.write(angle);
    delay(30);
  }
}
