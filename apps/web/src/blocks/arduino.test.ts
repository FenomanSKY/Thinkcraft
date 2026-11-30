import { describe, expect, it } from "vitest";
import { generateSketch, STARTER_BLOCKS } from "./arduino";

const prog = (setup: unknown, loop: unknown) => ({
  blocks: { languageVersion: 0, blocks: [{ type: "arduino_setup_loop", inputs: { ...(setup ? { SETUP: { block: setup } } : {}), ...(loop ? { LOOP: { block: loop } } : {}) } }] },
});
const num = (n: number) => ({ shadow: { type: "math_number", fields: { NUM: n } } });

describe("Arduino block generator", () => {
  it("generates Blink from the starter workspace", () => {
    const code = generateSketch(STARTER_BLOCKS);
    expect(code).toContain("void setup() {\n  Serial.begin(9600);\n  pinMode(13, OUTPUT);\n}");
    expect(code).toContain("void loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);");
  });

  it("servo + potentiometer: includes, globals, map and nested expressions", () => {
    const code = generateSketch(prog(
      { type: "servo_attach", fields: { NAME: "arm", PIN: "9" } },
      { type: "servo_write", fields: { NAME: "arm" }, inputs: { ANGLE: { block: { type: "arduino_map", inputs: {
        VALUE: { block: { type: "arduino_analog_read", fields: { PIN: "A0" } } },
        FROM_LOW: num(0), FROM_HIGH: num(1023), TO_LOW: num(0), TO_HIGH: num(180) } } } } },
    ));
    expect(code).toContain("#include <Servo.h>");
    expect(code).toContain("Servo arm;");
    expect(code).toContain("arm.attach(9);");
    expect(code).toContain("arm.write((int)(map(analogRead(A0), 0, 1023, 0, 180)));");
  });

  it("variables, if/else, comparison, load cell and serial print", () => {
    const code = generateSketch({
      variables: [{ name: "berat", id: "v1" }],
      blocks: { languageVersion: 0, blocks: [{ type: "arduino_setup_loop", inputs: {
        SETUP: { block: { type: "hx711_begin", fields: { DOUT: "2", SCK: "3", SCALE: 420 } } },
        LOOP: { block: { type: "variables_set", fields: { VAR: { id: "v1" } }, inputs: { VALUE: { block: { type: "hx711_read", fields: { TIMES: 3 } } } },
          next: { block: { type: "controls_if", extraState: { hasElse: true }, inputs: {
            IF0: { block: { type: "logic_compare", fields: { OP: "GTE" }, inputs: { A: { block: { type: "variables_get", fields: { VAR: { id: "v1" } } } }, B: num(5) } } },
            DO0: { block: { type: "arduino_serial_print", fields: { NEWLINE: true }, inputs: { TEXT: { block: { type: "variables_get", fields: { VAR: { id: "v1" } } } } } } },
            ELSE: { block: { type: "arduino_digital_write", fields: { PIN: "13", STATE: "LOW" } } },
          } } } } },
      } }] },
    });
    expect(code).toContain("#include <HX711.h>");
    expect(code).toContain("HX711 scale;\nfloat berat = 0;");
    expect(code).toContain("scale.begin(2, 3);\n  scale.set_scale(420);\n  scale.tare(2);");
    expect(code).toContain("berat = scale.get_units(3);");
    expect(code).toContain("if (berat >= 5) {\n    Serial.println(berat);\n  } else {\n    digitalWrite(13, LOW);\n  }");
  });

  it("keeps operator precedence and quotes text", () => {
    const code = generateSketch(prog(null, {
      type: "arduino_serial_print", fields: { NEWLINE: false },
      inputs: { TEXT: { block: { type: "math_arithmetic", fields: { OP: "MINUS" }, inputs: {
        A: num(10),
        B: { block: { type: "math_arithmetic", fields: { OP: "MINUS" }, inputs: { A: num(4), B: num(1) } } } } } } },
      next: { block: { type: "arduino_serial_print", inputs: { TEXT: { block: { type: "text", fields: { TEXT: 'say "hi"' } } } } } },
    }));
    expect(code).toContain("Serial.print(10 - (4 - 1));");
    expect(code).toContain('Serial.println("say \\"hi\\"");');
  });
});
