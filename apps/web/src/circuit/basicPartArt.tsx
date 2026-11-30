// [Diubah oleh Codex - 2026-11-29] Ilustrasi part GPIO dengan status dan segmen hidup.
import { BASIC_INPUTS, KEYPAD_KEYS, SEGMENTS, WS2812_MAX_PIXELS } from "@rakit/sim-core";
import type { PartInstance } from "@rakit/shared";
import { partDef } from "./catalog";
import type { LiveState } from "./partArt";

const traces = [
  "M 52 14 H 86", "M 90 18 V 34", "M 90 42 V 58", "M 52 62 H 86",
  "M 48 42 V 58", "M 48 18 V 34", "M 52 38 H 86", "M 98 62 h 1",
];

export function BasicPartArt({ part, st, width }: { part: PartInstance; st: LiveState; width: number }) {
  return <g transform={`translate(${(width - 138) / 2} 0)`}>
    <rect x={15} y={5} width={108} height={64} rx={5} fill="#678b75" stroke="#405b4c" strokeWidth={1.3} />
    <circle cx={22} cy={12} r={2.4} fill="#d8dcc8" />
    <circle cx={116} cy={62} r={2.4} fill="#d8dcc8" />
    <Body part={part} st={st} />
  </g>;
}

function Body({ part, st }: { part: PartInstance; st: LiveState }) {
  const active = Boolean(st?.active);
  switch (part.kind) {
    case "tm1637": {
      const encoded = typeof st?.digits === "string" ? st.digits : "00000000";
      const brightness = 0.35 + Number(st?.brightness ?? 0) / 7 * 0.65;
      return <g>
        <rect x={21} y={13} width={96} height={48} rx={4} fill="#242d27" />
        {[0, 1, 2, 3].map((i) => {
          const mask = st?.displayOn ? parseInt(encoded.slice(i * 2, i * 2 + 2), 16) : 0;
          return <g key={i} transform={`translate(${5 + 23 * i} 7) scale(.4 .76)`}>
            {SEGMENTS.map((name, bit) => {
              const lit = mask & (1 << bit);
              return <path key={name} d={traces[bit]} stroke={lit ? "#ff7667" : "#553d37"}
                strokeOpacity={lit ? brightness : 1} strokeWidth={5} strokeLinecap="round" />;
            })}
          </g>;
        })}
      </g>;
    }
    case "ws2812": {
      const count = Math.max(1, Math.min(WS2812_MAX_PIXELS, Math.round(Number(st?.pixels ?? part.props.pixels ?? 8)) || 8));
      const cols = Math.min(16, count);
      const gap = Math.min(13, 90 / cols);
      const colors = typeof st?.colors === "string" ? st.colors : "";
      return <g>
        {Array.from({ length: count }, (_, i) => {
          const x = 69 - ((cols - 1) * gap) / 2 + (i % cols) * gap;
          const y = 35 - (Math.ceil(count / cols) - 1) * 6 + Math.floor(i / cols) * 12;
          const color = colors.slice(i * 6, i * 6 + 6);
          return <g key={i}>
            <rect x={x - gap / 2 + 0.6} y={y - 5} width={gap - 1.2} height={10} rx={1} fill="#273931" />
            <rect x={x - gap / 3} y={y - 3} width={gap * 2 / 3} height={6} rx={0.8}
              fill={color && color !== "000000" ? `#${color}` : "#a1a48f"} />
          </g>;
        })}
      </g>;
    }
    case "seven-segment": {
      const bits = Number(st?.segments ?? 0);
      return <g>
        <rect x={40} y={8} width={64} height={60} rx={4} fill="#242d27" />
        {SEGMENTS.map((name, i) => <path key={name} data-segment={name} data-lit={Boolean(bits & (1 << i))}
          d={traces[i]} stroke={bits & (1 << i) ? "#ff7667" : "#553d37"} strokeWidth={5} strokeLinecap="round" />)}
      </g>;
    }
    case "rgb-led": {
      const color = typeof st?.hex === "string" ? st.hex : "#000000";
      return <g>
        <path d="M 59 55 V 39 A 10 10 0 0 1 79 39 V 55 Z" fill="#d4dcd1" stroke="#42564a" />
        <circle cx={69} cy={42} r={8} fill={color} opacity={st?.brightness ? 1 : 0.17} />
        <path d="M 63 56 v 8 M 68 56 v 8 M 73 56 v 8 M 78 56 v 8" stroke="#d5c89c" strokeWidth={1.3} />
      </g>;
    }
    case "buzzer":
      return <g>
        <circle cx={69} cy={37} r={22} fill="#323d35" stroke="#202e25" />
        <circle cx={69} cy={37} r={6} fill="#1a221d" />
        <circle cx={69} cy={37} r={2} fill={st?.on ? "#f0d37b" : "#918971"} />
        {st?.on && <path d="M 100 24 Q 114 37 100 50 M 95 29 Q 104 37 95 45" fill="none" stroke="#f0d37b" strokeWidth={2} />}
      </g>;
    case "relay":
      return <g>
        <rect x={35} y={17} width={68} height={39} rx={4} fill="#537a98" stroke="#344f65" />
        <path d={st?.energized ? "M 48 41 H 89" : "M 48 41 H 61 L 83 29 M 86 41 H 89"} stroke="#edf3ed" strokeWidth={2} fill="none" />
        <circle cx={108} cy={17} r={3} fill={st?.energized ? "#ee9c73" : "#405b4c"} />
      </g>;
    case "joystick": {
      const x = Number(st?.x ?? part.props.x ?? 0);
      const y = Number(st?.y ?? part.props.y ?? 0);
      return <g>
        <rect x={40} y={10} width={58} height={55} rx={7} fill="#455851" stroke="#313e37" />
        <circle cx={69} cy={37} r={19} fill="#29352d" />
        <circle cx={69 + x * 0.12} cy={37 - y * 0.12} r={13} fill={st?.pressed ? "#889b83" : "#aeba9f"} stroke="#546750" />
      </g>;
    }
    case "slide-switch":
    case "tilt-switch":
    case "reed-switch":
      return <g>
        <rect x={45} y={24} width={48} height={21} rx={9} fill="#304337" />
        <rect x={active ? 71 : 50} y={27} width={17} height={15} rx={3} fill="#c5c4ac" />
        <text x={69} y={60} className="part-silk" textAnchor="middle">{partDef(part.kind)?.label}</text>
      </g>;
    case "pir":
      return <g>
        <circle cx={69} cy={35} r={22} fill="#c9d4bd" stroke="#536b57" />
        <circle cx={69} cy={35} r={14} fill={active ? "#e8e5bc" : "#b1c4ad"} stroke="#829d85" />
        <path d="M 52 35 H 86 M 69 18 V 52 M 57 23 L 81 47 M 57 47 L 81 23" stroke="#8ca78e" fill="none" />
      </g>;
    case "ir-obstacle":
    case "ir-line":
      return <g>
        <circle cx={55} cy={32} r={11} fill="#4b625c" stroke="#293c33" />
        <circle cx={83} cy={32} r={11} fill={active ? "#df9968" : "#34433c"} stroke="#293c33" />
        <text x={69} y={59} className="part-silk" textAnchor="middle">{part.kind === "ir-line" ? "IR LINE" : "IR PROX"}</text>
      </g>;
    case "rotary-encoder": {
      const angle = Number(st?.detents ?? part.props.position ?? 0) * 15;
      return <g>
        <circle cx={69} cy={36} r={25} fill="#9ea99c" stroke="#45584b" />
        <g transform={`rotate(${angle} 69 36)`}>
          <circle cx={69} cy={36} r={16} fill={st?.pressed ? "#758776" : "#657a69"} stroke="#425348" />
          <path d="M 69 23 v 8" stroke="#e2d49e" strokeWidth={2.4} />
        </g>
      </g>;
    }
    case "keypad-4x4":
      return <g>
        <rect x={34} y={8} width={70} height={58} rx={4} fill="#3f5347" />
        {KEYPAD_KEYS.map((symbol, i) => {
          const x = 39 + (i % 4) * 15;
          const y = 12 + Math.floor(i / 4) * 13;
          const down = Number(st?.key ?? part.props.key ?? 0) === i + 1;
          return <g key={symbol}>
            <rect x={x} y={y} width={14} height={12} rx={2} fill={down ? "#b65f45" : "#758b78"} />
            <text x={x + 7} y={y + 9} textAnchor="middle" className="part-silk" style={{ fontSize: 8 }}>{symbol}</text>
          </g>;
        })}
      </g>;
    case "stepper-28byj48": {
      const angle = Number(st?.angle ?? 0);
      const coils = Number(st?.coils ?? 0);
      return <g>
        <circle cx={68} cy={35} r={24} fill="#a5ae9d" stroke="#4b6254" strokeWidth={1.4} />
        <g transform={`rotate(${angle} 68 35)`}>
          <circle cx={68} cy={35} r={10} fill="#607665" />
          <path d="M 68 27 v 9 h 7" fill="none" stroke="#e9d6a0" strokeWidth={2} />
        </g>
        {[0, 1, 2, 3].map((i) => <circle key={i} cx={103} cy={16 + i * 12} r={3}
          fill={coils & (1 << i) ? "#ead080" : "#405b4c"} />)}
      </g>;
    }
    case "ds3231":
    case "bmp280":
    case "mpu6050": {
      const chip = part.kind === "ds3231" ? "DS3231" : part.kind === "bmp280" ? "BMP280" : "MPU6050";
      const detail = st?.dateTime;
      return <g>
        {part.kind === "ds3231" && <circle cx={43} cy={32} r={17} fill="#a8afa1" stroke="#425849" />}
        <rect x={part.kind === "ds3231" ? 70 : 57} y={15} width={25} height={26} rx={3} fill="#303b34" stroke="#27362b" />
        {part.kind === "bmp280" && <circle cx={69} cy={28} r={3} fill="#88988c" />}
        <text x={69} y={53} className="part-silk" textAnchor="middle">{chip}</text>
        {typeof detail === "string" && <text x={69} y={64} className="part-silk" textAnchor="middle">{detail.slice(11, 19)}</text>}
      </g>;
    }
    case "ds18b20":
      return <g>
        <path d="M 29 42 H 61" stroke="#26372c" strokeWidth={5} />
        <rect x={58} y={32} width={51} height={19} rx={9} fill="#a5afa0" stroke="#536a59" />
        <path d="M 67 37 H 99" stroke="#c0cdbf" strokeWidth={2} />
        <text x={69} y={64} className="part-silk" textAnchor="middle">DS18B20</text>
      </g>;
    case "dht11":
    case "dht22": {
      const blue = part.kind === "dht11";
      return <g>
        <rect x={51} y={11} width={36} height={47} rx={4} fill={blue ? "#72a2b1" : "#d9dccb"} stroke="#485e50" />
        <path d="M 57 20 H 81 M 57 25 H 81 M 57 30 H 81 M 57 35 H 81 M 57 40 H 81"
          stroke={blue ? "#3c6471" : "#7f8c7b"} strokeWidth={2} />
        <path d="M 60 58 v 7 M 69 58 v 7 M 78 58 v 7" stroke="#d5c89c" strokeWidth={1.4} />
        <text x={69} y={51} className="part-silk" textAnchor="middle">{part.kind.toUpperCase()}</text>
      </g>;
    }
    case "ldr":
      return <g>
        <circle cx={69} cy={36} r={19} fill="#d3b980" stroke="#856b49" />
        <path d="M 58 46 V 29 h 7 v 13 h 7 V 29 h 8 v 16" stroke="#8a4d43" strokeWidth={2} fill="none" />
      </g>;
    case "soil-moisture":
    case "rain-sensor":
      return <g>
        <rect x={44} y={11} width={50} height={45} rx={4} fill="#304c3b" />
        <path d="M 51 19 H 85 M 51 25 H 85 M 51 31 H 85 M 51 37 H 85 M 51 43 H 85 M 51 49 H 85"
          fill="none" stroke="#d0b773" strokeWidth={1.5} />
        <circle cx={103} cy={20} r={3} fill={active ? "#df9968" : "#405b4c"} />
      </g>;
    case "mq-2":
    case "sound-sensor":
      return <g>
        <circle cx={69} cy={35} r={20} fill="#94a28f" stroke="#394b3e" strokeWidth={2} />
        <path d="M 56 29 H 82 M 56 35 H 82 M 56 41 H 82 M 62 22 V 48 M 69 22 V 48 M 76 22 V 48" stroke="#56675b" />
        <circle cx={102} cy={20} r={3} fill={active ? "#df9968" : "#405b4c"} />
        <text x={69} y={66} className="part-silk" textAnchor="middle">{part.kind === "mq-2" ? "MQ-2" : "MIC"}</text>
      </g>;
    default:
      return <g>
        <rect x={55} y={15} width={28} height={26} rx={4} fill="#354139" stroke="#26382b" />
        <path d="M 62 41 v 10 M 69 41 v 10 M 76 41 v 10" stroke="#bec7ab" strokeWidth={1.6} />
        <circle cx={102} cy={20} r={3} fill={active ? "#df9968" : "#405b4c"} />
        <text x={69} y={62} className="part-silk" textAnchor="middle">{BASIC_INPUTS[part.kind]?.label}</text>
      </g>;
  }
}
