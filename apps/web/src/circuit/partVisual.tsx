// [Diubah oleh Gemini - 2026-12-07] Tampilkan nilai komponen pasif (resistor Ω, capacitor µF, diode Vf) di ringkasan kartu.
// [Diubah oleh Codex - 2026-11-29] Nilai ringkas motor dan alamat LCD untuk caption rangkaian.
import { partDef } from "./catalog";
import { formatCapacitance, formatResistance } from "./netlist";
import type { PartInstance } from "@rakit/shared";

type LiveState = Record<string, number | boolean | string> | undefined;

/** Small live illustration of a part (servo horn angle, LED glow, knob, …). */
export function PartVisual({ part, st }: { part: PartInstance; st: LiveState }) {
  if (part.kind === "led") {
    const on = Boolean(st?.on);
    const b = typeof st?.brightness === "number" ? st.brightness : on ? 1 : 0;
    return <span className="led" style={{ opacity: 0.25 + 0.75 * b, boxShadow: b > 0.05 ? `0 0 ${8 + 16 * b}px var(--wire-red)` : "none" }} />;
  }
  if (part.kind === "servo") {
    const angle = typeof st?.angle === "number" ? st.angle : 90;
    return (
      <svg viewBox="0 0 60 40" className="servo-vis" aria-label={`Servo ${angle.toFixed(0)} degrees`}>
        <rect x="8" y="14" width="44" height="22" rx="3" className="servo-body" />
        <g transform={`rotate(${-angle + 90} 30 18)`}>
          <rect x="28" y="2" width="4" height="18" rx="2" className="servo-arm" />
        </g>
        <circle cx="30" cy="18" r="4" className="servo-hub" />
      </svg>
    );
  }
  if (part.kind === "potentiometer") {
    const pos = typeof part.props.position === "number" ? part.props.position : 0.5;
    return <span className="knob" style={{ transform: `rotate(${-135 + pos * 270}deg)` }} />;
  }
  if (part.kind === "push-button") return <span className={st?.pressed ? "button-cap down" : "button-cap"} />;
  if (part.kind === "tcs3200") {
    const c = [part.props.r, part.props.g, part.props.b].map((x) => (typeof x === "number" ? x : 0));
    return <span className="chip-color" style={{ background: `rgb(${c.join(",")})` }} />;
  }
  if (part.kind === "solenoid-mosfet") return <span className={st?.extended ? "plunger out" : "plunger"} />;
  const glyph: Partial<Record<string, string>> = { "hx711-load-cell": "⊟", fsr: "◉", "hc-sr04": "◖◗", "dc-motor": "⊛", "lcd-i2c": "▤" };
  return <span className="sensor-glyph" aria-hidden>{glyph[part.kind] ?? "◇"}</span>;
}

// [Diubah oleh Codex - 2026-11-29] Ringkasan input dan output GPIO di kartu rangkaian.
/** One-line live value shown on the part card. */
export function partValue(part: PartInstance, st: LiveState): string {
  const num = (k: string, d: number) => (typeof part.props[k] === "number" ? (part.props[k] as number) : d);
  if (part.kind === "ds3231") return typeof st?.dateTime === "string" ? st.dateTime.slice(11, 19) + " UTC" : "";
  if (part.kind === "mpu6050") return typeof st?.accelZ === "number" ? `Z ${st.accelZ} g` : "";
  const controls = partDef(part.kind)?.controls;
  if (controls) return controls.map((control) => {
    const value = st?.[control.key] ?? part.props[control.key] ?? control.initial;
    return "unit" in control ? `${value} ${control.unit}` : value ? control.label : "Idle";
  }).join(" · ");
  switch (part.kind) {
    case "resistor":
      return formatResistance(num("resistanceOhms", 220));
    case "capacitor":
      return formatCapacitance(num("capacitanceUf", 100));
    case "diode":
      return `${num("forwardV", 0.7).toFixed(1)}V`;
    case "tm1637":
      return st?.displayOn ? "On" : "Off";
    case "ws2812":
      return `${st?.pixels ?? part.props.pixels ?? 8} pixels`;
    case "keypad-4x4":
      return typeof st?.symbol === "string" && st.symbol ? st.symbol : "Released";
    case "stepper-28byj48":
      return typeof st?.angle === "number" ? `${st.angle.toFixed(1)}°` : "Idle";
    case "buzzer":
      return st?.frequencyHz ? `${st.frequencyHz} Hz` : "Off";
    case "rgb-led":
      return typeof st?.hex === "string" ? st.hex : "Off";
    case "relay":
      return st?.energized ? "Energized" : "Idle";
    case "seven-segment":
      return "";
    case "hx711-load-cell":
      return `${num("massGrams", 0)} g`;
    case "fsr":
      return `${num("forceN", 0)} N`;
    case "hc-sr04":
      return `${num("distanceCm", 20)} cm`;
    case "solenoid-mosfet":
      return st?.extended ? "extended" : "retracted";
    case "tcs3200":
      return `RGB ${num("r", 0)},${num("g", 0)},${num("b", 0)}`;
    case "dc-motor":
      return typeof st?.rpm === "number" ? `${Math.round(st.rpm)} RPM` : "";
    case "lcd-i2c":
    case "ssd1306":
      return typeof st?.address === "string" ? st.address : "";
    case "servo":
      return typeof st?.angle === "number" ? `${st.angle.toFixed(0)}°` : "";
    case "potentiometer":
      return `${Math.round(num("position", 0.5) * 100)}%`;
    case "led":
      return st?.on ? "ON" : "off";
    case "push-button":
      return st?.pressed ? "pressed" : "released";
    default:
      return "";
  }
}
