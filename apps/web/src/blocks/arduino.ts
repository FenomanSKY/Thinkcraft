// Arduino blocks for Blockly + a C++ (Arduino) code generator. Blocks → code only: in blocks mode the
// sketch is generated from the workspace; hand-written code is never parsed back into blocks.
// Works headless (node / vitest) as well as in the browser.
import * as Blockly from "blockly/core";
import "blockly/blocks"; // standard logic / loops / math / text / variables blocks
import * as En from "blockly/msg/en";

Blockly.setLocale(En as unknown as { [key: string]: string });

const DIGITAL = Array.from({ length: 14 }, (_, i) => [`D${i}`, String(i)] as [string, string]);
const ANALOG = Array.from({ length: 6 }, (_, i) => [`A${i}`, `A${i}`] as [string, string]);
const PWM = ["3", "5", "6", "9", "10", "11"].map((p) => [`D${p} ~`, p] as [string, string]);
const ANY_PIN = [...DIGITAL, ...ANALOG];

const C_IO = 210;
const C_TIME = 120;
const C_SERIAL = 160;
const C_PARTS = 30;
const C_PROGRAM = 45;

let defined = false;

/** Register the Arduino blocks once. */
export function defineArduinoBlocks(): void {
  if (defined) return;
  defined = true;
  Blockly.common.defineBlocksWithJsonArray([
    {
      type: "arduino_setup_loop",
      message0: "setup %1 %2",
      args0: [{ type: "input_dummy" }, { type: "input_statement", name: "SETUP" }],
      message1: "loop forever %1 %2",
      args1: [{ type: "input_dummy" }, { type: "input_statement", name: "LOOP" }],
      colour: C_PROGRAM,
      tooltip: "setup() runs once at power-up, loop() repeats forever.",
    },
    {
      type: "arduino_pin_mode",
      message0: "pin %1 mode %2",
      args0: [
        { type: "field_dropdown", name: "PIN", options: ANY_PIN },
        { type: "field_dropdown", name: "MODE", options: [["OUTPUT", "OUTPUT"], ["INPUT", "INPUT"], ["INPUT_PULLUP", "INPUT_PULLUP"]] },
      ],
      previousStatement: null, nextStatement: null, colour: C_IO,
    },
    {
      type: "arduino_digital_write",
      message0: "digital write pin %1 to %2",
      args0: [
        { type: "field_dropdown", name: "PIN", options: ANY_PIN },
        { type: "field_dropdown", name: "STATE", options: [["HIGH", "HIGH"], ["LOW", "LOW"]] },
      ],
      previousStatement: null, nextStatement: null, colour: C_IO,
    },
    {
      type: "arduino_digital_read",
      message0: "digital read pin %1",
      args0: [{ type: "field_dropdown", name: "PIN", options: ANY_PIN }],
      output: "Boolean", colour: C_IO,
    },
    {
      type: "arduino_analog_read",
      message0: "analog read %1",
      args0: [{ type: "field_dropdown", name: "PIN", options: ANALOG }],
      output: "Number", colour: C_IO, tooltip: "0–1023 for 0–5 V",
    },
    {
      type: "arduino_analog_write",
      message0: "PWM write pin %1 value %2",
      args0: [{ type: "field_dropdown", name: "PIN", options: PWM }, { type: "input_value", name: "VALUE", check: "Number" }],
      inputsInline: true, previousStatement: null, nextStatement: null, colour: C_IO, tooltip: "0–255",
    },
    {
      type: "arduino_pulse_in",
      message0: "pulse length (µs) on pin %1 level %2",
      args0: [
        { type: "field_dropdown", name: "PIN", options: ANY_PIN },
        { type: "field_dropdown", name: "LEVEL", options: [["HIGH", "HIGH"], ["LOW", "LOW"]] },
      ],
      output: "Number", colour: C_IO,
    },
    {
      type: "arduino_delay",
      message0: "wait %1 ms",
      args0: [{ type: "input_value", name: "MS", check: "Number" }],
      inputsInline: true, previousStatement: null, nextStatement: null, colour: C_TIME,
    },
    { type: "arduino_millis", message0: "milliseconds since start", output: "Number", colour: C_TIME },
    {
      type: "arduino_map",
      message0: "map %1 from %2 – %3 to %4 – %5",
      args0: [
        { type: "input_value", name: "VALUE", check: "Number" },
        { type: "input_value", name: "FROM_LOW", check: "Number" },
        { type: "input_value", name: "FROM_HIGH", check: "Number" },
        { type: "input_value", name: "TO_LOW", check: "Number" },
        { type: "input_value", name: "TO_HIGH", check: "Number" },
      ],
      inputsInline: true, output: "Number", colour: C_TIME,
    },
    {
      type: "arduino_serial_begin",
      message0: "serial begin %1 baud",
      args0: [{ type: "field_dropdown", name: "BAUD", options: [["9600", "9600"], ["115200", "115200"], ["57600", "57600"]] }],
      previousStatement: null, nextStatement: null, colour: C_SERIAL,
    },
    {
      type: "arduino_serial_print",
      message0: "serial print %1 new line %2",
      args0: [{ type: "input_value", name: "TEXT" }, { type: "field_checkbox", name: "NEWLINE", checked: true }],
      inputsInline: true, previousStatement: null, nextStatement: null, colour: C_SERIAL,
    },
    {
      type: "servo_attach",
      message0: "servo %1 attach to pin %2",
      args0: [{ type: "field_input", name: "NAME", text: "servo" }, { type: "field_dropdown", name: "PIN", options: DIGITAL }],
      previousStatement: null, nextStatement: null, colour: C_PARTS,
    },
    {
      type: "servo_write",
      message0: "servo %1 angle %2 °",
      args0: [{ type: "field_input", name: "NAME", text: "servo" }, { type: "input_value", name: "ANGLE", check: "Number" }],
      inputsInline: true, previousStatement: null, nextStatement: null, colour: C_PARTS,
    },
    {
      type: "hx711_begin",
      message0: "load cell DOUT %1 SCK %2 scale %3 tare",
      args0: [
        { type: "field_dropdown", name: "DOUT", options: DIGITAL },
        { type: "field_dropdown", name: "SCK", options: DIGITAL },
        { type: "field_number", name: "SCALE", value: 420 },
      ],
      previousStatement: null, nextStatement: null, colour: C_PARTS,
    },
    {
      type: "hx711_read",
      message0: "load cell grams (average of %1)",
      args0: [{ type: "field_number", name: "TIMES", value: 2, min: 1, max: 20, precision: 1 }],
      output: "Number", colour: C_PARTS,
    },
  ]);
}

// ---------- generator ----------

export const Order = {
  ATOMIC: 0,
  POSTFIX: 1,
  PREFIX: 2,
  MULTIPLICATIVE: 3,
  ADDITIVE: 4,
  RELATIONAL: 6,
  EQUALITY: 7,
  LOGICAL_AND: 11,
  LOGICAL_OR: 12,
  CONDITIONAL: 13,
  ASSIGNMENT: 14,
  NONE: 99,
} as const;

type Gen = ArduinoGenerator;
type Out = string | [string, number] | null;

export class ArduinoGenerator extends Blockly.CodeGenerator {
  includes = new Set<string>();
  globals = new Map<string, string>();
  /** Lines every sketch needs in setup() (e.g. HX711 begin), keyed to avoid duplicates. */
  constructor() {
    super("Arduino");
    this.INDENT = "  ";
    this.addReservedWords(
      "setup,loop,if,else,for,while,do,return,break,continue,int,long,float,double,char,bool,boolean,byte,void,const,static," +
        "HIGH,LOW,INPUT,OUTPUT,INPUT_PULLUP,Serial,delay,millis,micros,pinMode,digitalWrite,digitalRead,analogRead,analogWrite,map," +
        "Servo,HX711,true,false,new,delete,class,struct,switch,case,default,unsigned,signed,short,auto,goto,this",
    );
  }

  override init(workspace: Blockly.Workspace): void {
    super.init(workspace);
    this.includes = new Set();
    this.globals = new Map();
    if (!this.nameDB_) this.nameDB_ = new Blockly.Names(this.RESERVED_WORDS_);
    else this.nameDB_.reset();
    this.nameDB_.setVariableMap(workspace.getVariableMap());
    this.nameDB_.populateVariables(workspace);
    // Blockly variables become global floats (Arduino numbers); declared before setup().
    for (const v of workspace.getVariableMap().getAllVariables()) {
      this.globals.set(`var:${v.getId()}`, `float ${this.getVariableName(v.getId())} = 0;`);
    }
    this.isInitialized = true;
  }

  override finish(code: string): string {
    const head = [
      "// Generated from blocks by Thinkcraft. Switch the editor to Text to edit this code by hand.",
      ...[...this.includes].map((i) => `#include <${i}>`),
    ];
    // Part objects (Servo, HX711) first, then the user's variables.
    const entries = [...this.globals.entries()];
    const globals = [...entries.filter(([k]) => !k.startsWith("var:")), ...entries.filter(([k]) => k.startsWith("var:"))].map(([, v]) => v);
    this.isInitialized = false;
    this.nameDB_?.reset();
    return [head.join("\n"), globals.length ? globals.join("\n") : "", code.trim()].filter(Boolean).join("\n\n") + "\n";
  }

  override scrubNakedValue(line: string): string {
    return `${line};\n`;
  }

  quote(text: string): string {
    return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
  }

  override scrub_(block: Blockly.Block, code: string, thisOnly?: boolean): string {
    const next = block.nextConnection?.targetBlock();
    return code + (thisOnly || !next ? "" : this.blockToCode(next));
  }

  /** Identifier from a user-typed name (servo names). */
  ident(name: string): string {
    const clean = name.trim().replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1") || "servo";
    return clean;
  }
}

/** Integer literals pass through untouched; expressions (float maths) get an explicit cast. */
const cast = (type: string, code: string, fallback = "0") => {
  const v = code || fallback;
  return /^-?\d+$/.test(v) ? v : `(${type})(${v})`;
};

const g: Record<string, (block: Blockly.Block, gen: Gen) => Out> = {
  arduino_setup_loop: (b, gen) => {
    const setup = gen.statementToCode(b, "SETUP");
    const loop = gen.statementToCode(b, "LOOP");
    return `void setup() {\n${setup}}\n\nvoid loop() {\n${loop}}\n`;
  },
  arduino_pin_mode: (b) => `pinMode(${b.getFieldValue("PIN")}, ${b.getFieldValue("MODE")});\n`,
  arduino_digital_write: (b) => `digitalWrite(${b.getFieldValue("PIN")}, ${b.getFieldValue("STATE")});\n`,
  arduino_digital_read: (b) => [`(digitalRead(${b.getFieldValue("PIN")}) == HIGH)`, Order.EQUALITY],
  arduino_analog_read: (b) => [`analogRead(${b.getFieldValue("PIN")})`, Order.POSTFIX],
  arduino_analog_write: (b, gen) => `analogWrite(${b.getFieldValue("PIN")}, ${cast("int", gen.valueToCode(b, "VALUE", Order.NONE))});\n`,
  arduino_pulse_in: (b) => [`pulseIn(${b.getFieldValue("PIN")}, ${b.getFieldValue("LEVEL")}, 30000UL)`, Order.POSTFIX],
  arduino_delay: (b, gen) => `delay(${cast("unsigned long", gen.valueToCode(b, "MS", Order.NONE))});\n`,
  arduino_millis: () => ["millis()", Order.POSTFIX],
  arduino_map: (b, gen) => {
    const v = (n: string) => gen.valueToCode(b, n, Order.NONE) || "0";
    return [`map(${v("VALUE")}, ${v("FROM_LOW")}, ${v("FROM_HIGH")}, ${v("TO_LOW")}, ${v("TO_HIGH")})`, Order.POSTFIX];
  },
  arduino_serial_begin: (b) => `Serial.begin(${b.getFieldValue("BAUD")});\n`,
  arduino_serial_print: (b, gen) => {
    const text = gen.valueToCode(b, "TEXT", Order.NONE) || '""';
    return `Serial.${b.getFieldValue("NEWLINE") === "TRUE" ? "println" : "print"}(${text});\n`;
  },
  servo_attach: (b, gen) => {
    const name = gen.ident(b.getFieldValue("NAME"));
    gen.includes.add("Servo.h");
    gen.globals.set(`servo:${name}`, `Servo ${name};`);
    return `${name}.attach(${b.getFieldValue("PIN")});\n`;
  },
  servo_write: (b, gen) => {
    const name = gen.ident(b.getFieldValue("NAME"));
    gen.includes.add("Servo.h");
    gen.globals.set(`servo:${name}`, `Servo ${name};`);
    return `${name}.write(${cast("int", gen.valueToCode(b, "ANGLE", Order.NONE), "90")});\n`;
  },
  hx711_begin: (b, gen) => {
    gen.includes.add("HX711.h");
    gen.globals.set("hx711", "HX711 scale;");
    return `scale.begin(${b.getFieldValue("DOUT")}, ${b.getFieldValue("SCK")});\nscale.set_scale(${Number(b.getFieldValue("SCALE")) || 1});\nscale.tare(2);\n`;
  },
  hx711_read: (b, gen) => {
    gen.includes.add("HX711.h");
    gen.globals.set("hx711", "HX711 scale;");
    return [`scale.get_units(${Math.max(1, Math.round(Number(b.getFieldValue("TIMES")) || 1))})`, Order.POSTFIX];
  },

  // ---- standard Blockly blocks ----
  controls_if: (b, gen) => {
    let code = "";
    let n = 0;
    do {
      const cond = gen.valueToCode(b, `IF${n}`, Order.NONE) || "false";
      code += `${n === 0 ? "if" : " else if"} (${cond}) {\n${gen.statementToCode(b, `DO${n}`)}}`;
      n++;
    } while (b.getInput(`IF${n}`));
    if (b.getInput("ELSE")) code += ` else {\n${gen.statementToCode(b, "ELSE")}}`;
    return code + "\n";
  },
  controls_repeat_ext: (b, gen) => {
    const times = gen.valueToCode(b, "TIMES", Order.NONE) || "0";
    const i = gen.nameDB_!.getDistinctName("i", Blockly.Names.NameType.VARIABLE);
    return `for (long ${i} = 0; ${i} < (long)(${times}); ${i}++) {\n${gen.statementToCode(b, "DO")}}\n`;
  },
  controls_whileUntil: (b, gen) => {
    const until = b.getFieldValue("MODE") === "UNTIL";
    const cond = gen.valueToCode(b, "BOOL", until ? Order.PREFIX : Order.NONE) || "false";
    return `while (${until ? `!${cond}` : cond}) {\n${gen.statementToCode(b, "DO")}}\n`;
  },
  controls_flow_statements: (b) => (b.getFieldValue("FLOW") === "BREAK" ? "break;\n" : "continue;\n"),
  logic_compare: (b, gen) => {
    const ops: Record<string, string> = { EQ: "==", NEQ: "!=", LT: "<", LTE: "<=", GT: ">", GTE: ">=" };
    const op = ops[b.getFieldValue("OP")] ?? "==";
    const order = op === "==" || op === "!=" ? Order.EQUALITY : Order.RELATIONAL;
    return [`${gen.valueToCode(b, "A", order) || "0"} ${op} ${gen.valueToCode(b, "B", order) || "0"}`, order];
  },
  logic_operation: (b, gen) => {
    const and = b.getFieldValue("OP") === "AND";
    const order = and ? Order.LOGICAL_AND : Order.LOGICAL_OR;
    return [`${gen.valueToCode(b, "A", order) || "false"} ${and ? "&&" : "||"} ${gen.valueToCode(b, "B", order) || "false"}`, order];
  },
  logic_negate: (b, gen) => [`!${gen.valueToCode(b, "BOOL", Order.PREFIX) || "true"}`, Order.PREFIX],
  logic_boolean: (b) => [b.getFieldValue("BOOL") === "TRUE" ? "true" : "false", Order.ATOMIC],
  math_number: (b) => {
    const n = Number(b.getFieldValue("NUM"));
    return [String(n), n < 0 ? Order.PREFIX : Order.ATOMIC];
  },
  math_arithmetic: (b, gen) => {
    const op = b.getFieldValue("OP");
    if (op === "POWER") {
      gen.includes.add("math.h");
      return [`pow(${gen.valueToCode(b, "A", Order.NONE) || "0"}, ${gen.valueToCode(b, "B", Order.NONE) || "0"})`, Order.POSTFIX];
    }
    const [sym, order] = ({ ADD: ["+", Order.ADDITIVE], MINUS: ["-", Order.ADDITIVE], MULTIPLY: ["*", Order.MULTIPLICATIVE], DIVIDE: ["/", Order.MULTIPLICATIVE] } as Record<string, [string, number]>)[op] ?? ["+", Order.ADDITIVE];
    // Right operand one tighter so a - (b - c) keeps its brackets.
    return [`${gen.valueToCode(b, "A", order) || "0"} ${sym} ${gen.valueToCode(b, "B", order - 0.5) || "0"}`, order];
  },
  math_change: (b, gen) => {
    const v = gen.getVariableName(b.getFieldValue("VAR"));
    return `${v} += ${gen.valueToCode(b, "DELTA", Order.ASSIGNMENT) || "0"};\n`;
  },
  text: (b, gen) => [gen.quote(b.getFieldValue("TEXT") ?? ""), Order.ATOMIC],
  variables_get: (b, gen) => [gen.getVariableName(b.getFieldValue("VAR")), Order.ATOMIC],
  variables_set: (b, gen) => `${gen.getVariableName(b.getFieldValue("VAR"))} = ${gen.valueToCode(b, "VALUE", Order.ASSIGNMENT) || "0"};\n`,
};

export function createArduinoGenerator(): ArduinoGenerator {
  defineArduinoBlocks();
  const gen = new ArduinoGenerator();
  for (const [type, fn] of Object.entries(g)) gen.forBlock[type] = fn as unknown as (typeof gen.forBlock)[string];
  return gen;
}

/** Generate sketch.ino from a saved workspace (JSON from Blockly.serialization.workspaces.save). */
export function generateSketch(state: Record<string, unknown>): string {
  const gen = createArduinoGenerator();
  const ws = new Blockly.Workspace();
  try {
    Blockly.serialization.workspaces.load(state, ws);
    return gen.workspaceToCode(ws);
  } finally {
    ws.dispose();
  }
}

/** Blocks only cover what they cover: the block types the toolbox offers. */
export const TOOLBOX = {
  kind: "categoryToolbox",
  contents: [
    {
      kind: "category", name: "Program", colour: String(C_PROGRAM),
      contents: [{ kind: "block", type: "arduino_setup_loop" }],
    },
    {
      kind: "category", name: "Pins", colour: String(C_IO),
      contents: [
        { kind: "block", type: "arduino_pin_mode" },
        { kind: "block", type: "arduino_digital_write" },
        { kind: "block", type: "arduino_digital_read" },
        { kind: "block", type: "arduino_analog_read" },
        { kind: "block", type: "arduino_analog_write", inputs: { VALUE: { shadow: { type: "math_number", fields: { NUM: 128 } } } } },
        { kind: "block", type: "arduino_pulse_in" },
      ],
    },
    {
      kind: "category", name: "Time & maths", colour: String(C_TIME),
      contents: [
        { kind: "block", type: "arduino_delay", inputs: { MS: { shadow: { type: "math_number", fields: { NUM: 500 } } } } },
        { kind: "block", type: "arduino_millis" },
        { kind: "block", type: "math_number" },
        { kind: "block", type: "math_arithmetic" },
        {
          kind: "block", type: "arduino_map",
          inputs: Object.fromEntries([["FROM_LOW", 0], ["FROM_HIGH", 1023], ["TO_LOW", 0], ["TO_HIGH", 180]].map(([k, n]) => [k, { shadow: { type: "math_number", fields: { NUM: n } } }])),
        },
      ],
    },
    {
      kind: "category", name: "Logic & loops", colour: "210",
      contents: [
        { kind: "block", type: "controls_if" },
        { kind: "block", type: "logic_compare" },
        { kind: "block", type: "logic_operation" },
        { kind: "block", type: "logic_negate" },
        { kind: "block", type: "logic_boolean" },
        { kind: "block", type: "controls_repeat_ext", inputs: { TIMES: { shadow: { type: "math_number", fields: { NUM: 5 } } } } },
        { kind: "block", type: "controls_whileUntil" },
        { kind: "block", type: "controls_flow_statements" },
      ],
    },
    {
      kind: "category", name: "Serial", colour: String(C_SERIAL),
      contents: [
        { kind: "block", type: "arduino_serial_begin" },
        { kind: "block", type: "arduino_serial_print", inputs: { TEXT: { shadow: { type: "text", fields: { TEXT: "hello" } } } } },
        { kind: "block", type: "text" },
      ],
    },
    {
      kind: "category", name: "Parts", colour: String(C_PARTS),
      contents: [
        { kind: "block", type: "servo_attach" },
        { kind: "block", type: "servo_write", inputs: { ANGLE: { shadow: { type: "math_number", fields: { NUM: 90 } } } } },
        { kind: "block", type: "hx711_begin" },
        { kind: "block", type: "hx711_read" },
      ],
    },
    { kind: "category", name: "Variables", colour: "330", custom: "VARIABLE" },
  ],
};

const num = (n: number) => ({ shadow: { type: "math_number", fields: { NUM: n } } });

/** Starting workspace: Blink on D13 with a serial greeting. */
export const STARTER_BLOCKS: Record<string, unknown> = {
  blocks: {
    languageVersion: 0,
    blocks: [
      {
        type: "arduino_setup_loop", x: 20, y: 20,
        inputs: {
          SETUP: {
            block: {
              type: "arduino_serial_begin", fields: { BAUD: "9600" },
              next: { block: { type: "arduino_pin_mode", fields: { PIN: "13", MODE: "OUTPUT" } } },
            },
          },
          LOOP: {
            block: {
              type: "arduino_digital_write", fields: { PIN: "13", STATE: "HIGH" },
              next: { block: { type: "arduino_delay", inputs: { MS: num(500) },
                next: { block: { type: "arduino_digital_write", fields: { PIN: "13", STATE: "LOW" },
                  next: { block: { type: "arduino_delay", inputs: { MS: num(500) } } } } } } },
            },
          },
        },
      },
    ],
  },
};
