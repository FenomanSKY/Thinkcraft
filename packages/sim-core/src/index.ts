// [Diubah oleh Codex - 2026-11-29] Mengekspor model motor, LCD, dan kontrak bus I2C.

export {
  ARDUINO_UNO_CLOCK_HZ,
  ARDUINO_UNO_SRAM_BYTES,
  ArduinoUnoSim,
  DEFAULT_BATCH_INTERVAL_MS,
  MAX_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
  type ArduinoUnoSimOptions,
  type SimBatchListener,
  type SimEventListener,
} from "./arduino-uno-sim.js";

export {
  ATMEGA328P_FLASH_BYTES,
  IntelHexError,
  encodeIntelHex,
  parseIntelHex,
  type ParsedIntelHex,
} from "./intel-hex.js";

export {
  ALL_UNO_PINS,
  PORT_BIT_TO_PIN,
  PWM_PINS,
  UNO_PIN_MAP,
  getPinInfo,
  isPinId,
  type PortName,
  type UnoPinInfo,
} from "./pins.js";

export { PwmTracker, type PwmUpdate } from "./pwm-tracker.js";

export {
  Led,
  Potentiometer,
  PushButton,
  Servo,
  createPartFromInstance,
  type ButtonPullMode,
  type LedOptions,
  type PotentiometerOptions,
  type PushButtonOptions,
  type ServoOptions,
  type SimPart,
  type SimPartHost,
} from "./parts.js";

export {
  Fsr,
  HcSr04,
  Hx711LoadCell,
  SolenoidMosfet,
  Tcs3200,
  computeFsrResistanceOhms,
  type FsrDividerMode,
  type FsrOptions,
  type HcSr04Options,
  type Hx711Gain,
  type Hx711LoadCellOptions,
  type Hx711SampleRateHz,
  type SolenoidMosfetOptions,
  type Tcs3200Filter,
  type Tcs3200Options,
} from "./sensors-actuators.js";

export {
  attachSimWorker,
  type SimWorkerCommand,
  type WorkerPortLike,
} from "./worker.js";

export { DcMotor, type DcMotorDirection, type DcMotorOptions } from "./dc-motor.js";
export { I2CBus, type I2CDevice } from "./i2c-bus.js";
export { LcdI2c, type LcdI2cOptions } from "./lcd-i2c.js";
// [Diubah oleh Codex - 2026-11-29] Metadata input bersama untuk simulator dan Inspector.
export { DS18B20_TEMPERATURE } from "./ds18b20.js";
export { WS2812_MAX_PIXELS } from "./serial-displays.js";
export { MPU_INPUTS, RTC_DEFAULT_EPOCH } from "./i2c-register-parts.js";
export { DHT_LIMITS, DhtSensor } from "./dht.js";
export { ENCODER_RANGE, KEYPAD_COLS, KEYPAD_KEYS, KEYPAD_ROWS, STEPPER_COILS } from "./gpio-protocols.js";
export { BASIC_INPUTS, RGB_CHANNELS, SEGMENTS, type PartInputControl } from "./basic-parts.js";
