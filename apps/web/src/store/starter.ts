import type { PartInstance } from "@rakit/shared";

export const STARTER_SKETCH = `#include <Servo.h>

// Starter: potentiometer on A0 drives the servo on D9,
// the button on D2 lights the LED on D13. Values go to Serial.
const int POT_PIN = A0;
const int BUTTON_PIN = 2;
const int LED_PIN = 13;
const int SERVO_PIN = 9;

Servo arm;

void setup() {
  Serial.begin(9600);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  arm.attach(SERVO_PIN);
  Serial.println("Rakit starter ready");
}

void loop() {
  int raw = analogRead(POT_PIN);
  int angle = map(raw, 0, 1023, 0, 180);
  arm.write(angle);

  bool pressed = digitalRead(BUTTON_PIN) == LOW;
  digitalWrite(LED_PIN, pressed ? HIGH : LOW);

  Serial.print("pot:");
  Serial.print(raw);
  Serial.print(" angle:");
  Serial.println(angle);
  delay(100);
}
`;

export const STARTER_PARTS: PartInstance[] = [
  { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
  { id: "pot1", kind: "potentiometer", pins: { wiper: "A0" }, props: { position: 0.5 } },
  { id: "btn1", kind: "push-button", pins: { pin: "D2" }, props: { pull: "pullup" } },
  { id: "led1", kind: "led", pins: { anode: "D13" }, props: { color: "red" } },
  { id: "servo1", kind: "servo", pins: { signal: "D9" }, props: {} },
];
