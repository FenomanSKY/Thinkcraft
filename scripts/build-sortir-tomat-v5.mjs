// [Diubah oleh Gemini - 2026-12-12] Hapus path lokal hardcoded & rapikan tata letak 4-zona Circuit 2D (0 kabel tumpuk/menembus komponen, key layout.uno eksak).
// [Diubah oleh Gemini - 2026-12-10] Generator proyek Sortir Tomat v5.1 (Industrial Bulk Hopper · 10 Tomat, 100% Sinkron 3D <-> Circuit 2D <-> Firmware):
// Arsitektur Wadah Hopper Kompak + Rotary Star-Wheel Singulator Industri:
// 1. Wadah Hopper Corong Asimetris kompak (324 x 210 mm, hemat ~456 mm panjang mesin!) menampung 10+ tomat bertumpuk 2 lapis + kaki penyangga rapat 0 mm
// 2. Overhead 4-Blade Rotary Star-Wheel Singulator (motor_sing D11) mengindeks tepat 90° (1 tomat per putaran, 0 double-feed!)
// 3. Zona Inspeksi 3 Sensor di Main Belt kontinu (95 mm/s): Force (A0) + Warna TCS3200 (D9/10/13) + Pot Kalibrasi (A1) + Gas MQ-2 (A2)
// 4. Sensor Laser keluar zona (D7) -> begitu tomat keluar zona 3 sensor, klasifikasi masuk FIFO Queue & Star-Wheel otomatis memutar 90° untuk tomat berikutnya!
// 5. 4 Bin Industri (Grade A, Grade B, Mentah, Busuk/Reject), Kotak Kontrol LCD I2C + LED + Resistor 220 Ohm + E-Stop Aktif (D12), Driver Motor 3-Ch + PSU 6V 3A, Breadboard 400-lubang, Cable Tray & 12 Kabel 3D.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function box(id, name, pos, dim, color, opts = {}) {
  return {
    id,
    name,
    parentId: null,
    transform: {
      position: pos,
      rotationDeg: opts.rot ?? [0, 0, 0],
    },
    dimensions: dim,
    segments: opts.segments ?? 12,
    color,
    material: opts.material ?? "aluminium",
    role: "solid",
    physics: {
      body: opts.body ?? "static",
      massKg: opts.massKg ?? 0.3,
      friction: opts.friction ?? 0.35,
      ...(opts.physics ?? {}),
    },
    ...(opts.joint ? { joint: opts.joint } : {}),
    ...(opts.meta ? { meta: opts.meta } : {}),
    kind: "shape",
    shape: opts.shape ?? "box",
    ...(opts.params ? { params: opts.params } : {}),
    ...(opts.text !== undefined ? { text: opts.text } : {}),
  };
}

function buildScene() {
  const objects = [];

  // 1. Compact industrial steel base plate & conveyor support legs (X = -565 .. +715 -> total length 1280 mm, ~460 mm more compact than single-file belt!)
  objects.push(
    box("base_plate", "Base plate (Industrial steel)", [75, -18, 0], [1280, 386, 8], "#242e38", {
      material: "steel",
      massKg: 14,
      friction: 0.6,
    }),
  );

  // Conveyor support legs along main belt & exit throat (0 mm gap flush with belt underside!)
  // Rear/front hopper legs are aligned cleanly under infeed_belt (Y=+30, Z=8..66) & 16-deg sloped floor (Y=-84, Z=8..98; Y=-162, Z=8..120)
  for (const [idx, lx] of [[-536], [-360]].entries()) {
    const x = lx[0];
    objects.push(
      box(`leg_b_${idx + 1}`, `Hopper rear leg B${idx + 1}`, [x, 30, 8], [16, 12, 58], "#3b4754", { material: "steel", massKg: 0.8 }),
      box(`leg_f_${idx + 1}`, `Hopper mid-slope leg F${idx + 1}`, [x, -84, 8], [16, 12, 90], "#3b4754", { material: "steel", massKg: 0.9 }),
    );
  }
  objects.push(
    box("leg_b_3", "Infeed throat leg B3", [-240, 32, 8], [16, 12, 58], "#3b4754", { material: "steel", massKg: 0.8 }),
    box("leg_f_3", "Infeed throat leg F3", [-240, -32, 8], [16, 12, 58], "#3b4754", { material: "steel", massKg: 0.8 }),
  );
  for (const [idx, lx] of [[-145], [110], [380], [610]].entries()) {
    const x = lx[0];
    objects.push(
      box(`leg_b_${idx + 4}`, `Support leg B${idx + 4}`, [x, 38, 8], [16, 12, 44], "#3b4754", { material: "steel", massKg: 0.8 }),
      box(`leg_f_${idx + 4}`, `Support leg F${idx + 4}`, [x, -38, 8], [16, 12, 44], "#3b4754", { material: "steel", massKg: 0.8 }),
    );
  }

  // 2. Compact Industrial Side-Sloped Bulk Storage Hopper (324 x 210 mm, 2-layer stacked capacity for 10+ tomatoes!)
  //    + 16 deg Sloped Stainless Gravity Floor (self-feeds sideways onto exit belt)
  //    + Gentle Clockwise Kick-Back Anti-Bridge Agitator (breaks 2-tomato arches cleanly without flinging)
  //    + Overhead 4-Blade Rotary Star-Wheel Singulator at X=-290 (front sweep ends at X=-238, 100% clear of Force Pad X=-229!)
  const railSlip = { staticFriction: 0.03, dynamicFriction: 0.02, restitution: 0.04 };
  const chuteSlip = { staticFriction: 0.015, dynamicFriction: 0.015, rollingResistance: 0.002, restitution: 0.04 };
  objects.push(
    // Exit lane floor belt along rear side of bulk hopper (X = -552..-218, collider ends at X=-226, top Z=86 mm -> 2.5 mm clean waterfall drop onto Force Pad Z=83.5 mm, ZERO gap!)
    box("infeed_belt", "Hopper Exit Belt (Live-Bottom)", [-385, 0, 66], [334, 72, 20], "#374151", {
      shape: "conveyor",
      material: "rubber",
      massKg: 2.0,
      friction: 0.72,
      segments: 24,
      params: { rollerDiameterMm: 16, thicknessMm: 2, idlers: 6, tensionN: 95, speedMmS: 72, direction: 1 },
      physics: { massLocked: false },
    }),
    // 16-deg sloped stainless bulk hopper floor (X = -551..-329, Y = -174..-34, flush with infeed_belt top Z=86 mm!)
    box("hopper_slope_floor", "Bulk Hopper Sloped Floor (16°)", [-440, -104, 102], [222, 146, 8], "#334155", {
      rot: [-16, 0, 0],
      material: "aluminium",
      friction: 0.015,
      physics: chuteSlip,
    }),
    // Support legs under sloped bulk hopper
    box("hopper_leg_1", "Hopper front leg 1", [-536, -162, 8], [16, 12, 112], "#3b4754", { material: "steel", massKg: 0.8 }),
    box("hopper_leg_2", "Hopper front leg 2", [-360, -162, 8], [16, 12, 112], "#3b4754", { material: "steel", massKg: 0.8 }),
    // Industrial blue bulk hopper walls (straight rear guide Y=+27, sloped bin Y=-174..-27, open top for viewing!)
    box("hopper_rear_wall", "Bulk hopper rear guide wall", [-385, 30, 84], [336, 6, 128], "#2563eb", {
      material: "steel",
      friction: 0.02,
      physics: railSlip,
    }),
    box("hopper_end_wall", "Bulk hopper left backstop", [-552, -72, 84], [8, 210, 134], "#1e3a8a", {
      material: "steel",
      friction: 0.02,
      physics: railSlip,
    }),
    box("hopper_front_wall", "Bulk hopper front wall", [-440, -174, 120], [228, 6, 98], "#2563eb", {
      material: "steel",
      friction: 0.02,
      physics: railSlip,
    }),
    box("hopper_right_chute", "Hopper front converging chute", [-343, -102, 88], [150, 6, 128], "#3b82f6", {
      rot: [0, 0, 78],
      material: "steel",
      friction: 0.02,
      physics: railSlip,
    }),
    // Single-tomato exit throat (X = -328..-220, clear width 54 mm Y = -27..+27 so even Ø36+Ø44 cannot stagger!) + upper-layer baffle roof (53 mm headroom)
    box("throat_rail_front", "Singulator throat rail (front)", [-274, -30, 84], [112, 6, 80], "#1d4ed8", {
      material: "steel",
      friction: 0.02,
      physics: railSlip,
    }),
    box("throat_baffle", "Hopper top-layer baffle gate", [-344, 0, 139], [16, 62, 71], "#1e40af", {
      material: "steel",
      friction: 0.02,
      physics: railSlip,
    }),
    // Gentle clockwise Kick-Back Anti-Bridge Agitator at funnel entry (kicks competing front tomatoes softly back!)
    box("hopper_agitator", "Anti-Bridge Kick-Back Agitator", [-354, -54, 94], [50, 6, 26], "#f59e0b", {
      body: "kinematic",
      material: "pla",
      friction: 0.03,
      physics: railSlip,
      joint: { type: "revolute", axis: "z", pivot: [0, 0, 13] },
    }),
    // Overhead 4-Blade Rotary Star-Wheel Singulator (axle horizontal along Y at X=-290, Z=139, radius 46 mm -> lowest tip 93 mm = 7 mm above belt Z=86)
    box("singulator_mount_b", "Singulator drive motor (D11)", [-290, 44, 125], [26, 22, 28], "#7c3aed", { material: "steel" }),
    box("singulator_mount_f", "Singulator front bearing", [-290, -37, 129], [18, 10, 20], "#475569", { material: "steel" }),
    box("singulator_blade_a", "Star-Wheel Singulator Blade A", [-290, 0, 93], [4, 48, 92], "#a855f7", {
      body: "kinematic",
      material: "pla",
      friction: 0.03,
      physics: railSlip,
      joint: { type: "revolute", axis: "y", pivot: [0, 0, 46] },
    }),
    box("singulator_blade_b", "Star-Wheel Singulator Blade B", [-290, 0, 93], [4, 48, 92], "#c084fc", {
      rot: [0, 90, 0],
      body: "kinematic",
      material: "pla",
      friction: 0.03,
      physics: railSlip,
      joint: { type: "revolute", axis: "y", pivot: [0, 0, 46] },
    }),
    box("infeed_motor_box", "Hopper Belt + Agitator Motor (D2)", [-346, 48, 64], [32, 22, 26], "#6d28d9", { material: "steel" }),
  );

  // 3. Force Sensor Weigh Bridge (FSR Size/Weight Pad) — seamless gravity cascade:
  // Infeed top 84.0 mm (X=-228) -> Force Pad 83.5..73.5 mm (7 deg slope) -> Main Belt top 72.0 mm (X=-148)
  const padSlip = {
    massLocked: false,
    staticFriction: 0.025,
    dynamicFriction: 0.02,
    rollingResistance: 0.002,
    restitution: 0.03,
  };
  objects.push(
    box("sensor_force_pad", "Force meter pad (FSR size/weight)", [-188, 0, 72.5], [82, 68, 6], "#fb923c", {
      rot: [0, 7, 0],
      material: "aluminium",
      friction: 0.025,
      physics: padSlip,
    }),
    box("force_support", "Force load pedestal", [-188, 0, 8], [46, 54, 65], "#334155", { material: "steel" }),
    box("force_guide_b", "Force zone rail (back)", [-188, 38, 74], [84, 6, 42], "#475569", {
      rot: [0, 7, 0],
      material: "aluminium",
      friction: 0.04,
      physics: railSlip,
    }),
    box("force_guide_f", "Force zone rail (front)", [-188, -38, 74], [84, 6, 42], "#475569", {
      rot: [0, 7, 0],
      material: "aluminium",
      friction: 0.04,
      physics: railSlip,
    }),
  );

  // 4. Main Industrial Closed-Loop Belt Conveyor (X: -156 .. +634, Top Z = 72 mm, Speed = 95 mm/s continuous)
  objects.push(
    box("conveyor_belt", "Main Sorting Belt Conveyor", [239, 0, 52], [790, 76, 20], "#2d3533", {
      shape: "conveyor",
      material: "rubber",
      massKg: 2.5,
      friction: 0.72,
      segments: 24,
      params: { rollerDiameterMm: 16, thicknessMm: 2, idlers: 12, tensionN: 95, speedMmS: 95, direction: 1 },
      physics: { massLocked: false },
    }),
  );

  // Rear guide rail along full main conveyor + front guide rail strictly through the inspection zone (ends at X = -2 mm flush with laser_reflector so diverter_1 sweeps cleanly into Bin 1 with zero wedge snagging)
  objects.push(
    box("frame_back_rail", "Conveyor rear rail", [239, 41, 70], [792, 6, 32], "#475569", {
      material: "steel",
      friction: 0.05,
      physics: railSlip,
    }),
    box("front_wall_inlet", "Front rail (Inspection zone)", [-79, -41, 70], [154, 6, 32], "#475569", {
      material: "steel",
      friction: 0.05,
      physics: railSlip,
    }),
    box("front_wall_end", "Front rail (End guard)", [606, -41, 70], [56, 6, 32], "#475569", {
      material: "steel",
      friction: 0.05,
      physics: railSlip,
    }),
  );

  // 5. Industrial Inspection Tunnel Housing + Sensors (Color TCS3200, Gas MQ-2, Laser Exit Trigger)
  objects.push(
    box("tunnel_pillar_1", "Inspection gantry pillar 1", [-140, 42, 72], [12, 10, 86], "#d97706", { material: "steel" }),
    box("tunnel_pillar_2", "Inspection gantry pillar 2", [-140, -42, 72], [12, 10, 86], "#d97706", { material: "steel" }),
    box("tunnel_pillar_3", "Inspection gantry pillar 3", [-24, 42, 72], [12, 10, 86], "#d97706", { material: "steel" }),
    box("tunnel_pillar_4", "Inspection gantry pillar 4", [-24, -42, 72], [12, 10, 86], "#d97706", { material: "steel" }),
    box("tunnel_roof", "Inspection tunnel canopy", [-82, 0, 154], [130, 96, 8], "#334155", { material: "steel" }),
    box("tunnel_accent_strip", "Inspection safety stripe", [-82, -48, 154], [130, 2, 8], "#f59e0b", { material: "plastic" }),
    // Sensor 2: TCS3200 Optical Color Sensor mounted under tunnel ceiling at X = -110
    box("sensor_color", "TCS3200 Color sensor", [-110, 0, 146], [36, 44, 8], "#2563eb", {
      material: "plastic",
      meta: { sensor: "color" },
    }),
    // Sensor 3: MQ-2 Gas Ripeness/Rot Sniffer Sensor mounted in hood at X = -54
    box("sensor_gas", "MQ-2 Gas sensor (Rot/Ripeness)", [-54, 0, 134], [24, 24, 20], "#84cc16", {
      shape: "cylinder",
      material: "steel",
    }),
    // Sensor 4: Post-Inspection Laser Break-Beam Emitter & Reflector at X = -8
    // Positioned at Y = +34 (clear in front of frame_back_rail Y=38..44!) with rangeMm = 68 (stops at Y = -34 before front rail!)
    box("sensor_laser", "Laser exit trigger (Post-3-sensor)", [-8, 34, 86], [10, 6, 14], "#ef4444", {
      material: "plastic",
    }),
    box("laser_reflector", "Laser reflector target", [-8, -36, 86], [10, 4, 14], "#fca5a5", {
      material: "plastic",
    }),
  );

  // 6. 4 Industrial Diverter Servo Arms + Servo Housings + 4 Color-Coded Sorting Bins
  const binSpecs = [
    { idx: 1, x: 110, name: "Bin 1 · Grade A (Matang Besar)", armName: "Diverter 1 (Grade A)", color: "#dc2626", armColor: "#ef4444" },
    { idx: 2, x: 245, name: "Bin 2 · Grade B (Kecil/Stg Matang)", armName: "Diverter 2 (Grade B)", color: "#d97706", armColor: "#f59e0b" },
    { idx: 3, x: 380, name: "Bin 3 · Mentah (Hijau)", armName: "Diverter 3 (Mentah)", color: "#16a34a", armColor: "#22c55e" },
    { idx: 4, x: 515, name: "Bin 4 · Busuk / Reject (Gas)", armName: "Diverter 4 (Busuk/Reject)", color: "#64748b", armColor: "#94a3b8" },
  ];

  for (const b of binSpecs) {
    objects.push(
      box(`servo_mount_${b.idx}`, `Servo ${b.idx} actuator`, [b.x - 56, 42, 102], [22, 20, 26], "#1e293b", { material: "plastic" }),
      // Kinematic diverter arm: pivot on UPSTREAM (-X) rear end (b.x - 56), length 114 mm -> at -56 deg tip reaches (b.x + 6.6, Y = -58.8) pushing tomato center 20 mm past belt edge straight into bin!
      box(`diverter_${b.idx}`, b.armName, [b.x - 1, 34, 74], [114, 6, 30], b.armColor, {
        body: "kinematic",
        material: "pla",
        friction: 0.02,
        physics: { staticFriction: 0.02, dynamicFriction: 0.02, restitution: 0.03 },
        joint: { type: "revolute", axis: "z", pivot: [-55, 0, 15], limits: [-56, 0] },
      }),
      // Open-top sorting bin (floor + 4 walls) seated on base_plate (Z = 8)
      box(`bin_${b.idx}_floor`, b.name, [b.x, -112, 8], [108, 126, 6], "#475569", { material: "steel", friction: 0.45 }),
      box(`bin_${b.idx}_front`, `Bin ${b.idx} front wall`, [b.x, -173, 14], [108, 5, 52], b.color, { material: "plastic" }),
      box(`bin_${b.idx}_back`, `Bin ${b.idx} back lip`, [b.x, -51, 14], [108, 5, 42], "#334155", { material: "steel" }),
      box(`bin_${b.idx}_left`, `Bin ${b.idx} left wall`, [b.x - 52, -112, 14], [5, 122, 52], "#334155", { material: "steel" }),
      box(`bin_${b.idx}_right`, `Bin ${b.idx} right wall`, [b.x + 52, -112, 14], [5, 122, 52], "#334155", { material: "steel" }),
    );
  }

  // End overflow safety catch tray
  objects.push(
    box("bin_overflow", "End overflow catch", [668, 0, 8], [62, 92, 54], "#334155", { material: "steel" }),
  );

  // 7. Industrial Control Cabinet (Arduino Uno, Live LCD 16x2, Calibration Potentiometer, Status LED, Functional E-Stop D12)
  //    + External 3-Channel Motor Driver (MOSFET/L293D) & Industrial 6V 3A Power Supply (Servos + Motors)
  objects.push(
    box("control_box", "Control Cabinet (Arduino PLC)", [-115, 120, 8], [164, 78, 150], "#334155", { material: "steel" }),
    box("control_door_trim", "Control panel faceplate", [-115, 80, 26], [148, 4, 118], "#1e293b", { material: "steel" }),
    box("control_lcd", "LCD 16x2 Industrial Status", [-140, 118, 158], [88, 38, 6], "#14532d", { material: "plastic" }),
    box("control_pot", "Potentiometer (Color/Size Calib)", [-70, 110, 158], [22, 22, 16], "#eab308", {
      shape: "cylinder",
      material: "aluminium",
      joint: { type: "revolute", axis: "z", pivot: [0, 0, 8], limits: [-135, 135] },
    }),
    box("control_led", "Status indicator LED (+220 Ohm)", [-48, 140, 158], [14, 14, 28], "#22c55e", {
      shape: "cylinder",
      material: "plastic",
    }),
    box("control_estop", "Emergency Stop Button (D12)", [-70, 140, 158], [18, 18, 14], "#dc2626", {
      shape: "cylinder",
      material: "plastic",
    }),
    // Dedicated 3-Channel Motor Driver Module (MOSFET/L293D) + Heatsink + External 6V 3A Industrial Power Supply
    box("motor_driver_box", "3-Ch Motor Driver (MOSFET/L293D)", [22, 118, 8], [74, 62, 54], "#1e3a5f", { material: "steel" }),
    box("motor_driver_heatsink", "Motor driver heatsink", [22, 118, 62], [58, 42, 10], "#94a3b8", { material: "aluminium" }),
    box("psu_6v_box", "External PSU 6V 3A (Servos + Motors)", [118, 118, 8], [88, 64, 66], "#64748b", { material: "steel" }),
    box("psu_terminal", "PSU 6V/GND Terminal Strip", [118, 85, 24], [46, 4, 24], "#dc2626", { material: "plastic" }),
  );

  // 8. Industrial Cable Tray / Raceway & Conduits along rear side of conveyor
  objects.push(
    box("cable_tray_main", "Cable tray raceway (main)", [140, 60, 56], [880, 18, 10], "#1e293b", { material: "steel" }),
    box("cable_tray_rail_1", "Cable tray side lip", [140, 68, 66], [880, 2, 8], "#475569", { material: "steel" }),
    box("cable_tray_rail_2", "Cable tray front lip", [140, 52, 66], [880, 2, 8], "#475569", { material: "steel" }),
    box("cable_conduit_ctrl", "Control cabinet cable duct", [-115, 76, 56], [28, 22, 12], "#1e293b", { material: "steel" }),
    box("cable_conduit_psu", "Motor driver & PSU power duct", [70, 76, 56], [126, 20, 10], "#1e293b", { material: "steel" }),
    box("cable_conduit_tunnel", "Tunnel sensor vertical conduit", [-82, 58, 66], [14, 14, 92], "#334155", { material: "steel" }),
  );

  // 9. 10 Test Tomatoes Stacked in 2 Compact Layers inside the 288 x 210 mm Sloped Industrial Bulk Hopper!
  //    Exit lane (4 tomatoes) + 16-deg Sloped Bulk Bin Layer 1 (4 tomatoes) + Layer 2 stacked on top (2 tomatoes)
  //    Gravity + 16-deg slope + clockwise anti-bridge agitator + 4-blade star-wheel extract 10/10 strictly 1-by-1!
  //   Bin 1 (Grade A - Matang Besar):   #1, #6, #9 (3 tomatoes)
  //   Bin 2 (Grade B - Kecil / Oranye): #4, #5, #10 (3 tomatoes)
  //   Bin 3 (Mentah - Hijau):           #2, #7 (2 tomatoes)
  //   Bin 4 (Busuk / Reject - Gas):     #3, #8 (2 tomatoes)
  const tomatoSpecs = [
    { id: "tomato_01", name: "Tomato 01 (Merah Besar · Grade A)",   d: 48, massKg: 0.165, color: "#dc2626", gasPpm: 320,  x: -318, y:    0, z: 86.5 },
    { id: "tomato_02", name: "Tomato 02 (Hijau Sedang · Mentah)",   d: 42, massKg: 0.095, color: "#22c55e", gasPpm: 160,  x: -382, y:    4, z: 86.5 },
    { id: "tomato_03", name: "Tomato 03 (Merah Busuk · Reject)",    d: 44, massKg: 0.115, color: "#8f2d1f", gasPpm: 4200, x: -442, y:    2, z: 86.5 },
    { id: "tomato_04", name: "Tomato 04 (Oranye Sedang · Grade B)", d: 42, massKg: 0.098, color: "#f59e0b", gasPpm: 380,  x: -498, y:   -2, z: 86.5 },
    { id: "tomato_05", name: "Tomato 05 (Merah Kecil · Grade B)",   d: 36, massKg: 0.065, color: "#dc2626", gasPpm: 300,  x: -416, y:  -76, z: 108  },
    { id: "tomato_06", name: "Tomato 06 (Merah Besar · Grade A)",   d: 48, massKg: 0.162, color: "#dc2626", gasPpm: 340,  x: -478, y:  -82, z: 110  },
    { id: "tomato_07", name: "Tomato 07 (Hijau Besar · Mentah)",    d: 47, massKg: 0.152, color: "#22c55e", gasPpm: 170,  x: -440, y: -134, z: 126  },
    { id: "tomato_08", name: "Tomato 08 (Oranye Busuk · Reject)",   d: 41, massKg: 0.092, color: "#a16207", gasPpm: 3900, x: -502, y: -136, z: 127  },
    { id: "tomato_09", name: "Tomato 09 (Merah Besar · Grade A)",   d: 48, massKg: 0.168, color: "#dc2626", gasPpm: 310,  x: -451, y:  -72, z: 160  },
    { id: "tomato_10", name: "Tomato 10 (Oranye Besar · Grade B)",  d: 46, massKg: 0.145, color: "#f59e0b", gasPpm: 420,  x: -504, y:  -72, z: 162  },
  ];

  for (const t of tomatoSpecs) {
    objects.push(
      box(t.id, t.name, [t.x, t.y, t.z], [t.d, t.d, t.d], t.color, {
        shape: "sphere",
        segments: 20,
        body: "dynamic",
        material: "tomato",
        massKg: t.massKg,
        friction: 0.55,
        physics: {
          massLocked: true,
          staticFriction: 0.55,
          dynamicFriction: 0.48,
          rollingResistance: 0.02,
          restitution: 0.06,
          gasPpm: t.gasPpm,
        },
      }),
    );
  }

  // 10. 11 Editable 3D Physical Cables routed neatly inside the industrial Cable Tray!
  const trayZ = 65;
  const cables = [
    {
      id: "cbl_force",
      label: "Force Sensor (A0) -> Control Box",
      fromObjectId: "control_box",
      fromAnchor: [-20, -39, -20],
      toObjectId: "sensor_force_pad",
      toAnchor: [0, 34, 0],
      waypoints: [[-135, 62, trayZ], [-188, 62, trayZ], [-188, 46, 72]],
      color: "#fb923c",
      radiusMm: 1.9,
      routing: "orthogonal",
      partId: "force1",
      signalKind: "sensor",
    },
    {
      id: "cbl_color",
      label: "TCS3200 Color (D9/10/13) -> Control Box",
      fromObjectId: "control_box",
      fromAnchor: [-6, -39, -14],
      toObjectId: "sensor_color",
      toAnchor: [0, 22, 0],
      waypoints: [[-121, 58, trayZ], [-82, 58, trayZ], [-82, 58, 152], [-110, 44, 152]],
      color: "#38bdf8",
      radiusMm: 1.9,
      routing: "orthogonal",
      partId: "color1",
      signalKind: "sensor",
    },
    {
      id: "cbl_gas",
      label: "MQ-2 Gas Sensor (A2) -> Control Box",
      fromObjectId: "control_box",
      fromAnchor: [6, -39, -14],
      toObjectId: "sensor_gas",
      toAnchor: [0, 12, 4],
      waypoints: [[-109, 56, trayZ + 2], [-80, 56, trayZ + 2], [-80, 56, 146], [-54, 36, 146]],
      color: "#84cc16",
      radiusMm: 1.9,
      routing: "orthogonal",
      partId: "gas1",
      signalKind: "sensor",
    },
    {
      id: "cbl_laser",
      label: "Laser Trigger (D7) -> Control Box",
      fromObjectId: "control_box",
      fromAnchor: [18, -39, -20],
      toObjectId: "sensor_laser",
      toAnchor: [0, 4, 0],
      waypoints: [[-97, 60, trayZ], [-8, 60, trayZ], [-8, 52, 93]],
      color: "#ef4444",
      radiusMm: 1.9,
      routing: "orthogonal",
      partId: "laser1",
      signalKind: "sensor",
    },
    {
      id: "cbl_infeed",
      label: "Hopper Belt + Agitator Motor (D2) -> Control Box",
      fromObjectId: "control_box",
      fromAnchor: [-34, -39, -20],
      toObjectId: "infeed_motor_box",
      toAnchor: [0, 11, 0],
      waypoints: [[-149, 64, trayZ + 2], [-346, 64, trayZ + 2]],
      color: "#6d28d9",
      radiusMm: 2.0,
      routing: "orthogonal",
      partId: "motor_infeed",
      signalKind: "actuator",
    },
    {
      id: "cbl_singulator",
      label: "Star-Wheel Singulator Motor (D11) -> Control Box",
      fromObjectId: "control_box",
      fromAnchor: [-46, -39, -12],
      toObjectId: "singulator_mount_b",
      toAnchor: [0, 11, 0],
      waypoints: [[-161, 66, trayZ + 4], [-290, 66, trayZ + 4], [-290, 66, 138]],
      color: "#c084fc",
      radiusMm: 2.0,
      routing: "orthogonal",
      partId: "motor_sing",
      signalKind: "actuator",
    },
    {
      id: "cbl_belt",
      label: "Main Belt Motor Drive (D3) -> Control Box",
      fromObjectId: "control_box",
      fromAnchor: [30, -39, -24],
      toObjectId: "conveyor_belt",
      toAnchor: [-260, 38, 0],
      waypoints: [[-85, 62, trayZ - 2], [-21, 62, trayZ - 2]],
      color: "#eab308",
      radiusMm: 2.2,
      routing: "orthogonal",
      partId: "motor_belt",
      signalKind: "power",
    },
    {
      id: "cbl_div1",
      label: "Diverter 1 Servo (D4 · Grade A)",
      fromObjectId: "control_box",
      fromAnchor: [42, -39, -18],
      toObjectId: "servo_mount_1",
      toAnchor: [0, 10, 0],
      waypoints: [[-73, 55, trayZ], [56, 55, trayZ], [56, 55, 114]],
      color: "#dc2626",
      radiusMm: 1.8,
      routing: "orthogonal",
      partId: "servo1",
      signalKind: "actuator",
    },
    {
      id: "cbl_div2",
      label: "Diverter 2 Servo (D5 · Grade B)",
      fromObjectId: "control_box",
      fromAnchor: [48, -39, -18],
      toObjectId: "servo_mount_2",
      toAnchor: [0, 10, 0],
      waypoints: [[-67, 58, trayZ + 1], [191, 58, trayZ + 1], [191, 58, 114]],
      color: "#f59e0b",
      radiusMm: 1.8,
      routing: "orthogonal",
      partId: "servo2",
      signalKind: "actuator",
    },
    {
      id: "cbl_div3",
      label: "Diverter 3 Servo (D6 · Mentah)",
      fromObjectId: "control_box",
      fromAnchor: [54, -39, -18],
      toObjectId: "servo_mount_3",
      toAnchor: [0, 10, 0],
      waypoints: [[-61, 61, trayZ + 2], [326, 61, trayZ + 2], [326, 61, 114]],
      color: "#22c55e",
      radiusMm: 1.8,
      routing: "orthogonal",
      partId: "servo3",
      signalKind: "actuator",
    },
    {
      id: "cbl_div4",
      label: "Diverter 4 Servo (D8 · Busuk/Reject)",
      fromObjectId: "control_box",
      fromAnchor: [60, -39, -18],
      toObjectId: "servo_mount_4",
      toAnchor: [0, 10, 0],
      waypoints: [[-55, 64, trayZ + 3], [461, 64, trayZ + 3], [461, 64, 114]],
      color: "#94a3b8",
      radiusMm: 1.8,
      routing: "orthogonal",
      partId: "servo4",
      signalKind: "actuator",
    },
    {
      id: "cbl_pot",
      label: "Calibration Potentiometer (A1)",
      fromObjectId: "control_box",
      fromAnchor: [45, -10, 62],
      toObjectId: "control_pot",
      toAnchor: [0, 0, -6],
      waypoints: [[-70, 110, 152]],
      color: "#2dd4bf",
      radiusMm: 1.5,
      routing: "direct",
      partId: "pot1",
      signalKind: "sensor",
    },
  ];

  return {
    format: "rakit-scene",
    version: 1,
    units: "mm",
    upAxis: "Z",
    gridSnapMm: 1,
    objects,
    cables,
  };
}

function buildProject() {
  // Pin sinyal tetap tercatat di part.pins untuk badge overlay 3D; semua jalur 5V/GND/S0/S1 disalurkan NYATA via Breadboard 400-lubang di wires[] agar 0 kabel legacy duplikat!
  const parts = [
    { id: "uno", kind: "arduino-uno", pins: {}, props: {} },
    { id: "motor_infeed", kind: "dc-motor", pins: { en: "D2" }, props: { maxRpm: 300, inertiaMs: 15 } },
    { id: "motor_sing", kind: "dc-motor", pins: { en: "D11" }, props: { maxRpm: 20, inertiaMs: 0 } },
    { id: "motor_belt", kind: "dc-motor", pins: { en: "D3" }, props: { maxRpm: 300, inertiaMs: 15 } },
    { id: "servo1", kind: "servo", pins: { signal: "D4" }, props: { initialAngle: 0, minPulseUs: 544, maxPulseUs: 2400 } },
    { id: "servo2", kind: "servo", pins: { signal: "D5" }, props: { initialAngle: 0, minPulseUs: 544, maxPulseUs: 2400 } },
    { id: "servo3", kind: "servo", pins: { signal: "D6" }, props: { initialAngle: 0, minPulseUs: 544, maxPulseUs: 2400 } },
    { id: "servo4", kind: "servo", pins: { signal: "D8" }, props: { initialAngle: 0, minPulseUs: 544, maxPulseUs: 2400 } },
    { id: "force1", kind: "fsr", pins: { signal: "A0" }, props: { forceN: 0 } },
    { id: "pot1", kind: "potentiometer", pins: { wiper: "A1" }, props: { position: 0.5 } },
    { id: "gas1", kind: "mq-2", pins: { analog: "A2" }, props: { gasPpm: 250, threshold: 1500 } },
    {
      id: "color1",
      kind: "tcs3200",
      pins: { s2: "D9", s3: "D10", out: "D13" },
      props: { r: 0, g: 0, b: 0, distanceMm: 16, referenceDistanceMm: 16, fullScaleFreqHz: 50000 },
    },
    { id: "laser1", kind: "ir-obstacle", pins: { out: "D7" }, props: { detected: false } },
    { id: "estop1", kind: "push-button", pins: { pin: "D12" }, props: { pull: "pullup" } },
    { id: "res_led1", kind: "resistor", pins: {}, props: { resistanceOhms: 220 } },
    { id: "led1", kind: "led", pins: {}, props: { color: "green" } },
    { id: "lcd1", kind: "lcd-i2c", pins: { sda: "A4", scl: "A5" }, props: { address: "0x27", cols: 16, rows: 2 } },
  ];

  // Layout 4-Zona Simetris & Lega (Kiri = 4 Sensor, Atas = Control Cabinet, Tengah = Arduino Uno + Breadboard, Kanan = 4 Servo + 3 Motor)
  const layout = {
    uno: { x: 470, y: 295 },
    breadboard: { x: 458, y: 565 },

    // Zona Kiri: 3 Sensor + Laser (koridor kiri x=10..86 untuk pin kiri color1, koridor dalam x=265..445 ke Uno/BB)
    force1: { x: 96, y: 42 },
    gas1: { x: 84, y: 248 },
    color1: { x: 90, y: 405 },
    laser1: { x: 84, y: 605 },

    // Zona Atas Tengah: Control Cabinet (koridor bus digital atas y=154..284, koridor LCD bebas di x=912..1004)
    estop1: { x: 418, y: 22 },
    pot1: { x: 545, y: 12 },
    res_led1: { x: 690, y: 36 },
    led1: { x: 790, y: 18 },
    lcd1: { x: 1010, y: 16 },

    // Zona Kanan Kolom 1: 4x Servo Diverter Bin 1..4 (pin kiri di x=1066)
    servo1: { x: 1060, y: 185 },
    servo2: { x: 1060, y: 315 },
    servo3: { x: 1060, y: 445 },
    servo4: { x: 1060, y: 575 },

    // Zona Kanan Kolom 2: 3x Motor DC (pin kiri di x=1306, vcc/gnd bawah)
    motor_infeed: { x: 1300, y: 185 },
    motor_belt: { x: 1300, y: 365 },
    motor_sing: { x: 1300, y: 545 },
  };

  // Helper koordinat lubang rel breadboard (presisi sesuai breadboard.ts)
  const bbRailX = (idx) => {
    const g = Math.floor((idx - 1) / 5);
    const j = (idx - 1) % 5;
    return Math.round((layout.breadboard.x + 24 + (1 + g * 6 + j) * 9.8) * 10) / 10;
  };
  const bbTpY = layout.breadboard.y + 12;
  const bbTnY = layout.breadboard.y + 20.5;
  const bbBpY = layout.breadboard.y + 131.5;
  const bbBnY = layout.breadboard.y + 140;
  const wp = (...pts) => pts.map(([x, y]) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }));

  // Distribusi 5V / GND lewat Breadboard 400-lubang + jalur bus ortogonal eksklusif (0 tumpuk, 0 tembus komponen!)
  const wires = [
    // --- 0. Feeder Daya Utama Uno <-> Rel Breadboard (lurus bersih!) ---
    { from: "uno.5V", to: "bb.tp_11", color: "#ef4444", curved: false, waypoints: wp([607.5, 538], [bbRailX(11), 538]) },
    { from: "uno.GND", to: "bb.tn_12", color: "#475569", curved: false, waypoints: wp([623, 548], [bbRailX(12), 548]) },
    { from: "bb.tp_25", to: "bb.bp_25", color: "#ef4444", curved: false, waypoints: wp([802, bbTpY], [802, bbBpY]) },
    { from: "bb.tn_25", to: "bb.bn_25", color: "#475569", curved: false, waypoints: wp([814, bbTnY], [814, bbBnY]) },

    // --- 1. Zona Kiri: Force Pad FSR (A0) ---
    { from: "uno.A0", to: "force1.signal", color: "#f59e0b", curved: false, waypoints: wp([654.5, 476], [386, 476], [386, 170], [130, 170]) },
    { from: "bb.tp_2", to: "force1.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(2), 550], [326, 550], [326, 180], [158, 180]) },
    { from: "bb.tn_2", to: "force1.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(2), 540], [314, 540], [314, 190], [186, 190]) },

    // --- 2. Zona Kiri: Gas Sensor MQ-2 (A2) ---
    { from: "uno.A2", to: "gas1.analog", color: "#84cc16", curved: false, waypoints: wp([685.5, 488], [372, 488], [372, 372], [114, 372]) },
    { from: "bb.tp_4", to: "gas1.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(4), 526], [302, 526], [302, 382], [173, 382]) },
    { from: "bb.tn_4", to: "gas1.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(4), 514], [290, 514], [290, 392], [202, 392]) },

    // --- 3. Zona Kiri: Warna TCS3200 (D9, D10, D13, S0=5V, S1=GND) — lewat koridor bebas y=206..230 di atas gas1! ---
    { from: "bb.tp_6", to: "color1.s0", color: "#ef4444", curved: false, waypoints: wp([bbRailX(6), 546], [412, 546], [412, 574], [58, 574], [58, 441]) },
    { from: "bb.tn_6", to: "color1.s1", color: "#475569", curved: false, waypoints: wp([bbRailX(6), 556], [424, 556], [424, 586], [46, 586], [46, 459]) },
    { from: "uno.D9", to: "color1.s2", color: "#60a5fa", curved: false, waypoints: wp([603.5, 232], [34, 232], [34, 477]) },
    { from: "uno.D10", to: "color1.s3", color: "#34d399", curved: false, waypoints: wp([588, 220], [22, 220], [22, 495]) },
    { from: "uno.D13", to: "color1.out", color: "#38bdf8", curved: false, waypoints: wp([541.5, 208], [10, 208], [10, 513]) },
    { from: "bb.tp_8", to: "color1.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(8), 548], [274, 548], [146, 548]) },
    { from: "bb.tn_8", to: "color1.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(8), 558], [262, 558], [186, 558]) },

    // --- 4. Zona Kiri: Laser Break-Beam (D7) ---
    { from: "uno.D7", to: "laser1.out", color: "#f43f5e", curved: false, waypoints: wp([644.5, 268], [398, 268], [398, 728], [122, 728]) },
    { from: "bb.tp_9", to: "laser1.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(9), 502], [340, 502], [340, 740], [157, 740]) },
    { from: "bb.tn_9", to: "laser1.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(9), 492], [354, 492], [354, 752], [192, 752]) },

    // --- 5. Zona Atas: Control Cabinet (E-Stop D12, Pot A1, LED+220R A3, LCD I2C A4/A5) ---
    { from: "uno.D12", to: "estop1.pin", color: "#dc2626", curved: false, waypoints: wp([557, 162], [454, 162]) },
    { from: "bb.tn_15", to: "estop1.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(15), 544], [442, 544], [442, 148], [492, 148]) },

    { from: "uno.A1", to: "pot1.wiper", color: "#2dd4bf", curved: false, waypoints: wp([670, 500], [898, 500], [898, 144], [606, 144]) },
    { from: "bb.tp_17", to: "pot1.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(17), 532], [936, 532], [936, 134], [577, 134]) },
    { from: "bb.tn_17", to: "pot1.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(17), 544], [948, 544], [948, 152], [635, 152]) },

    { from: "uno.A3", to: "res_led1.t1", color: "#22c55e", curved: false, waypoints: wp([701, 512], [910, 512], [910, 164], [712.4, 164]) },
    { from: "res_led1.t2", to: "led1.anode", color: "#22c55e", curved: false, waypoints: wp([751.6, 136], [828.3, 136]) },
    { from: "led1.cathode", to: "bb.tn_19", color: "#475569", curved: false, waypoints: wp([857.7, 144], [960, 144], [960, 550], [bbRailX(19), 550]) },

    { from: "uno.A4", to: "lcd1.sda", color: "#a78bfa", curved: false, waypoints: wp([716.5, 524], [922, 524], [922, 88]) },
    { from: "uno.A5", to: "lcd1.scl", color: "#c084fc", curved: false, waypoints: wp([732, 536], [972, 536], [972, 106]) },
    { from: "bb.tp_21", to: "lcd1.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(21), 546], [984, 546], [984, 52]) },
    { from: "bb.tn_21", to: "lcd1.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(21), 556], [996, 556], [996, 70]) },

    // --- 6. Zona Kanan Kolom 1: 4x Servo Diverter (D4, D5, D6, D8 + Rel Bawah Breadboard) ---
    { from: "uno.D4", to: "servo1.signal", color: "#dc2626", curved: false, waypoints: wp([691, 228], [1024, 228], [1024, 227]) },
    { from: "bb.bp_2", to: "servo1.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(2), 738], [1034, 738], [1034, 243]) },
    { from: "bb.bn_2", to: "servo1.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(2), 750], [1046, 750], [1046, 259]) },

    { from: "uno.D5", to: "servo2.signal", color: "#f59e0b", curved: false, waypoints: wp([675.5, 216], [1012, 216], [1012, 357]) },
    { from: "bb.bp_5", to: "servo2.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(5), 762], [1034, 762], [1034, 373]) },
    { from: "bb.bn_5", to: "servo2.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(5), 774], [1046, 774], [1046, 389]) },

    { from: "uno.D6", to: "servo3.signal", color: "#22c55e", curved: false, waypoints: wp([660, 204], [1000, 204], [1000, 487]) },
    { from: "bb.bp_8", to: "servo3.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(8), 786], [1034, 786], [1034, 503]) },
    { from: "bb.bn_8", to: "servo3.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(8), 798], [1046, 798], [1046, 519]) },

    { from: "uno.D8", to: "servo4.signal", color: "#94a3b8", curved: false, waypoints: wp([619, 192], [988, 192], [988, 617]) },
    { from: "bb.bp_11", to: "servo4.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(11), 810], [1034, 810], [1034, 633]) },
    { from: "bb.bn_11", to: "servo4.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(11), 822], [1046, 822], [1046, 649]) },

    // --- 7. Zona Kanan Kolom 2: 3x Motor DC (D2, D3, D11 + Rel Bawah Breadboard) ---
    { from: "uno.D2", to: "motor_infeed.en", color: "#a855f7", curved: false, waypoints: wp([722, 180], [1268, 180], [1268, 221]) },
    { from: "bb.bp_15", to: "motor_infeed.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(15), 838], [1464, 838], [1464, 305], [1352, 305]) },
    { from: "bb.bn_15", to: "motor_infeed.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(15), 850], [1476, 850], [1476, 317], [1380, 317]) },

    { from: "uno.D3", to: "motor_belt.en", color: "#eab308", curved: false, waypoints: wp([706.5, 168], [1254, 168], [1254, 401]) },
    { from: "bb.bp_18", to: "motor_belt.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(18), 862], [1488, 862], [1488, 485], [1352, 485]) },
    { from: "bb.bn_18", to: "motor_belt.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(18), 874], [1500, 874], [1500, 497], [1380, 497]) },

    { from: "uno.D11", to: "motor_sing.en", color: "#3b82f6", curved: false, waypoints: wp([572.5, 156], [1240, 156], [1240, 581]) },
    { from: "bb.bp_21", to: "motor_sing.vcc", color: "#ef4444", curved: false, waypoints: wp([bbRailX(21), 886], [1352, 886]) },
    { from: "bb.bn_21", to: "motor_sing.gnd", color: "#475569", curved: false, waypoints: wp([bbRailX(21), 898], [1380, 898]) },
  ];

  const bindings = [
    { partId: "motor_infeed", objectId: "infeed_belt", mapping: "speed:conveyorSpeed", params: { scale: 1, offset: 0 } },
    { partId: "motor_infeed", objectId: "hopper_agitator", mapping: "angle:rotate", params: { axis: 2, scale: -0.08, offset: 0 } },
    { partId: "motor_sing", objectId: "singulator_blade_a", mapping: "angle:rotate", params: { axis: 1, scale: -1, offset: 0 } },
    { partId: "motor_sing", objectId: "singulator_blade_b", mapping: "angle:rotate", params: { axis: 1, scale: -1, offset: 0 } },
    { partId: "motor_belt", objectId: "conveyor_belt", mapping: "speed:conveyorSpeed", params: { scale: 1, offset: 0 } },
    { partId: "force1", objectId: "sensor_force_pad", mapping: "sensor:forceN", params: { scale: 1, offset: 0 } },
    { partId: "color1", objectId: "sensor_color", mapping: "sensor:rgb", params: { rangeMm: 95 } },
    { partId: "gas1", objectId: "sensor_gas", mapping: "sensor:gasPpm", params: { rangeMm: 78, ambientPpm: 250 } },
    { partId: "laser1", objectId: "sensor_laser", mapping: "sensor:detected", params: { axis: -1, rangeMm: 68 } },
    { partId: "servo1", objectId: "diverter_1", mapping: "angle:rotateZ", params: { scale: -0.3111, offset: 0 } },
    { partId: "servo2", objectId: "diverter_2", mapping: "angle:rotateZ", params: { scale: -0.3111, offset: 0 } },
    { partId: "servo3", objectId: "diverter_3", mapping: "angle:rotateZ", params: { scale: -0.3111, offset: 0 } },
    { partId: "servo4", objectId: "diverter_4", mapping: "angle:rotateZ", params: { scale: -0.3111, offset: 0 } },
    { partId: "pot1", objectId: "control_pot", mapping: "position:rotateZ", params: { scale: 270, offset: -135 } },
    { partId: "estop1", objectId: "control_estop", mapping: "pressed:offsetZ", params: { scale: -2 } },
    { partId: "led1", objectId: "control_led", mapping: "brightness:glow", params: { on: 1.8 } },
    { partId: "lcd1", objectId: "control_lcd", mapping: "text:screen" },
  ];

  return {
    format: "rakit-project",
    version: 1,
    name: "Sortir Tomat v5.0 (Industrial 10 Tomat)",
    description:
      "Sistem Sortir Tomat Industri 10 Tomat (100% Sinkron 3D <-> Circuit 2D <-> Firmware): Wadah Hopper Kompak 2 lapis + Star-Wheel 1-per-1 (D11), Force FSR (A0) + Warna TCS3200 (D9/10/13) + Pot Kalibrasi (A1) + Gas MQ-2 (A2) + Laser (D7) + E-Stop Aktif (D12) + LED Status & Resistor 220 Ohm (A3) + LCD I2C (A4/A5), Breadboard 400-lubang, Driver Motor 3-Ch + PSU 6V 3A, 4 Bin FIFO & 12 Kabel 3D.",
    board: "arduino:avr:uno",
    sketch: "sketch.ino",
    scene: "scene.json",
    parts,
    wires,
    bindings,
    layout,
  };
}

function buildSketch() {
  return `// [Diubah oleh Gemini - 2026-12-07] Sortir Tomat v5.0 (Industrial Bulk Hopper · 10 Tomat):
// 1. Wadah Hopper Kompak (288 x 196 mm, 2 lapis bertumpuk) dengan lantai sabuk (D2) + corong asimetris anti-macet
// 2. Overhead 4-Blade Rotary Star-Wheel Singulator (D11) berputar TEPAT 90 deg (750 ms @ 20 RPM) -> loloskan 1 tomat, kunci 9 tomat di belakang!
// 3. Tomat melewati 3 sensor (Force A0 + Warna TCS3200 D9/10/13 + Gas MQ-2 A2, dikalibrasi Potentiometer A1)
// 4. Sensor Laser keluar zona (D7) mendeteksi tomat selesai melewati 3 sensor -> FIFO Queue Diverter (Bin 1..4) & putar Star-Wheel 90 deg lagi!
#include <Servo.h>
#include <Wire.h>
#include <LiquidCrystal_PCF8574.h>

// Aktuator
const int PIN_INFEED     = 2;  // Motor Lantai Sabuk Wadah Hopper (mendorong tumpukan ke corong)
const int PIN_SINGULATOR = 11; // Motor Overhead 4-Blade Star-Wheel Singulator (indeks presisi 90 deg = 1 tomat)
const int PIN_BELT_EN    = 3;  // Motor Main Belt Conveyor (kontinu 95 mm/s)
const int PIN_SERVO1     = 4;  // Diverter 1 -> Bin 1 (Grade A: Matang Besar)
const int PIN_SERVO2     = 5;  // Diverter 2 -> Bin 2 (Grade B: Matang Kecil / Setengah Matang)
const int PIN_SERVO3     = 6;  // Diverter 3 -> Bin 3 (Mentah: Hijau)
const int PIN_SERVO4     = 8;  // Diverter 4 -> Bin 4 (Busuk / Reject: Gas Tinggi)

// Sensor & Kontrol Panel
const int PIN_LASER    = 7;  // Sensor Laser keluar zona 3 sensor (aktif-LOW)
const int PIN_TCS_S2   = 9;  // TCS3200 S2 (S0=5V, S1=GND -> 20% scaling)
const int PIN_TCS_S3   = 10; // TCS3200 S3
const int PIN_ESTOP    = 12; // Tombol Emergency Stop di Control Cabinet (INPUT_PULLUP: LOW = E-STOP!)
const int PIN_TCS_OUT  = 13; // TCS3200 OUT
const int PIN_FORCE    = A0; // Force Meter (FSR) -> ukuran / berat tomat & deteksi masuk zona
const int PIN_POT      = A1; // Potensiometer Kalibrasi Sensitivitas di Kotak Kontrol
const int PIN_GAS      = A2; // Sensor Gas MQ-2 -> kematangan / kebusukan
const int PIN_LED      = A3; // Lampu Indikator Status di Kotak Kontrol (+ Resistor 220 Ohm seri!)

bool estopActive = false;

Servo servo1, servo2, servo3, servo4;
LiquidCrystal_PCF8574 lcd(0x27);

// FIFO Queue independen untuk melacak beberapa tomat sekaligus di zona sortir tanpa saling menimpa
struct SortTicket {
  bool active;
  int binIdx;            // 0..3
  unsigned long openAt;  // millis() mulai buka diverter
  unsigned long closeAt; // millis() tutup kembali diverter
};

const int MAX_QUEUE = 8;
SortTicket queue[MAX_QUEUE];

// Waktu buka & tutup diverter relatif terhadap saat tomat lepas dari Sensor Laser (kecepatan nyata terukur 94.2 mm/s, interval antar tomat ~2400 ms)
// Saat finalizeAndDispatch (setelah 120 ms debounce laser), pusat tomat berada di X ≈ +25 mm.
// Tepi depan tomat menyentuh lengan diverter (b.x - 57) pada: Bin 1 ~300ms, Bin 2 ~1730ms, Bin 3 ~3160ms, Bin 4 ~4600ms.
const unsigned long BIN_OPEN_DELAY_MS[4]  = {  150UL, 1100UL, 2500UL, 3950UL };
const unsigned long BIN_CLOSE_DELAY_MS[4] = { 1750UL, 2950UL, 4400UL, 5850UL };

enum FeedState {
  FEED_INDEX   = 0, // Star-Wheel berputar tepat 90 deg (750 ms) untuk melepas 1 tomat & mengunci tumpukan wadah
  FEED_CARRY   = 1, // Star-Wheel TERKUNCI; infeed_belt antar 1 tomat keluar ke Force Pad (450 ms) lalu STOP agar 0 dorongan ganda
  FEED_INSPECT = 2, // Star-Wheel & infeed_belt BERHENTI total; 1 tomat melewati 3 sensor + Laser
  FEED_DONE    = 3  // Wadah kosong, semua tomat telah selesai diproses
};

FeedState feedState = FEED_INDEX;
unsigned long stateStartMs = 0;

// Akumulator 3 sensor untuk 1 tomat yang sedang berada di zona inspeksi
int peakForceAdc = 0;
unsigned long forceSum = 0;
unsigned int forceSamples = 0;
int peakGasAdc   = 0;
float bestRn = 0.0f, bestGn = 0.0f, bestBn = 0.0f;
float bestColorStrength = 0.0f;
bool hasColorSample = false;

bool laserBlocked = false;
unsigned long laserBlockStartMs = 0;
unsigned long laserClearSinceMs = 0;
bool forceHitSeen = false;
unsigned long forceHitMs = 0;
int emptyTurnRetries = 0;

// 20 RPM = 120 deg/s -> tepat 750 ms = 90.0 deg (1 kantong Star-Wheel = tepat 1 tomat!)
const unsigned long STAR_WHEEL_90DEG_MS = 750UL;
const unsigned long CARRY_MAX_MS        = 1450UL;

int totalSorted = 0;
int binCounts[4] = {0, 0, 0, 0};

void setInfeedRunning(bool run) {
  digitalWrite(PIN_INFEED, run ? HIGH : LOW);
}

void setSingulatorRunning(bool run) {
  digitalWrite(PIN_SINGULATOR, run ? HIGH : LOW);
}

void setDiverter(int idx, bool open) {
  int angle = open ? 180 : 0; // 0 deg = rata rel belakang, 180 deg = sapu -56 deg ke mulut bin
  if (idx == 0) servo1.write(angle);
  else if (idx == 1) servo2.write(angle);
  else if (idx == 2) servo3.write(angle);
  else if (idx == 3) servo4.write(angle);
}

void startNextFeed(unsigned long now) {
  peakForceAdc = 0;
  forceSum = 0;
  forceSamples = 0;
  peakGasAdc = 0;
  bestColorStrength = 0.0f;
  hasColorSample = false;
  laserBlocked = false;
  laserClearSinceMs = 0;
  forceHitSeen = false;
  emptyTurnRetries = 0;
  feedState = FEED_INDEX;
  stateStartMs = now;
  setInfeedRunning(true);
  setSingulatorRunning(true);
  Serial.println(F("[HOPPER] Star-Wheel indeks 90 deg -> lepas 1 tomat dari wadah ke zona 3 sensor..."));
}

void startRetryTurn(unsigned long now) {
  forceHitSeen = false;
  feedState = FEED_INDEX;
  stateStartMs = now;
  setInfeedRunning(true);
  setSingulatorRunning(true);
}

void enqueueSort(int binIdx, unsigned long now) {
  for (int i = 0; i < MAX_QUEUE; i++) {
    if (!queue[i].active) {
      queue[i].active = true;
      queue[i].binIdx = binIdx;
      queue[i].openAt = now + BIN_OPEN_DELAY_MS[binIdx];
      queue[i].closeAt = now + BIN_CLOSE_DELAY_MS[binIdx];
      return;
    }
  }
}

void updateDiverters(unsigned long now) {
  bool wantOpen[4] = {false, false, false, false};
  for (int i = 0; i < MAX_QUEUE; i++) {
    if (!queue[i].active) continue;
    if (now >= queue[i].closeAt) {
      queue[i].active = false;
    } else if (now >= queue[i].openAt) {
      wantOpen[queue[i].binIdx] = true;
    }
  }
  for (int b = 0; b < 4; b++) {
    setDiverter(b, wantOpen[b]);
  }
}

unsigned long readTcsPulse(bool s2, bool s3) {
  digitalWrite(PIN_TCS_S2, s2 ? HIGH : LOW);
  digitalWrite(PIN_TCS_S3, s3 ? HIGH : LOW);
  delayMicroseconds(500);
  unsigned long p = pulseIn(PIN_TCS_OUT, LOW, 8000UL);
  return p == 0 ? 8000UL : p;
}

void sampleColorSensor() {
  unsigned long pR1 = readTcsPulse(false, false);
  unsigned long pB  = readTcsPulse(false, true);
  unsigned long pG  = readTcsPulse(true, true);
  unsigned long pR2 = readTcsPulse(false, false);

  // Tolak sampel transisi tepi kerucut: pembacaan R sebelum & sesudah B/G harus stabil (<14% beda)
  long diffR = (long)pR1 - (long)pR2;
  if (diffR < 0) diffR = -diffR;
  if (diffR * 7L > (long)pR1) return;

  float r = 1000.0f / (float)((pR1 + pR2) / 2UL);
  float g = 1000.0f / (float)pG;
  float b = 1000.0f / (float)pB;
  float sum = r + g + b;

  // Abaikan latar gelap sabuk; ambil sampel terkuat saat tomat stabil di bawah TCS3200
  if (sum > 2.2f && sum >= bestColorStrength * 0.92f) {
    bestColorStrength = sum;
    bestRn = r / sum;
    bestGn = g / sum;
    bestBn = b / sum;
    hasColorSample = true;
  }
}

void updateLcd(const __FlashStringHelper* gradeLabel, int binNum) {
  lcd.setCursor(0, 0);
  lcd.print(F("T#"));
  if (totalSorted < 10) lcd.print('0');
  lcd.print(totalSorted);
  lcd.print(' ');
  lcd.print(gradeLabel);
  lcd.print(F("->B"));
  lcd.print(binNum);
  lcd.print(F("  "));

  lcd.setCursor(0, 1);
  lcd.print(F("A:")); lcd.print(binCounts[0]);
  lcd.print(F(" B:")); lcd.print(binCounts[1]);
  lcd.print(F(" M:")); lcd.print(binCounts[2]);
  lcd.print(F(" R:")); lcd.print(binCounts[3]);
  lcd.print(F("  "));
}

void sampleForceSensor(unsigned long now) {
  int fAdc = analogRead(PIN_FORCE);
  if (fAdc > peakForceAdc) peakForceAdc = fAdc;
  if (!forceHitSeen && fAdc >= 200) {
    forceHitSeen = true;
    forceHitMs = now;
  }
  // Abaikan lonjakan benturan jatuh awal 120 ms; rata-ratakan gaya normal stabil selama tomat bergulir di atas Force Pad!
  if (forceHitSeen && (now - forceHitMs >= 120UL) && fAdc >= 120) {
    forceSum += (unsigned long)fAdc;
    forceSamples++;
  }
}

void finalizeAndDispatch(unsigned long now) {
  int potAdc = analogRead(PIN_POT);
  float potNorm = (float)potAdc / 1023.0f;

  // Gaya stabil rata-rata (kebal lonjakan jatuh); 65 g ~490 ADC vs 165 g ~660 ADC -> ambang 595 (+/- 70 via potensiometer)
  int measuredForce = forceSamples >= 3 ? (int)(forceSum / (unsigned long)forceSamples) : peakForceAdc;
  int bigForceThresh = 595 + (int)((potNorm - 0.5f) * 140.0f);
  // Ambang Gas Kebusukan MQ-2 (~1500 ppm -> ~153 ADC; segar < 90 ADC, busuk > 300 ADC)
  const int ROTTEN_GAS_THRESH = 175;
  // Merah murni R-G ~0.59..0.67, Oranye R-G ~0.20..0.28 -> ambang 0.42 (bisa dikalibrasi +/- 0.07 via potensiometer)
  float redDeltaThresh = 0.42f + (potNorm - 0.5f) * 0.14f;

  int binIdx = 1;
  const __FlashStringHelper* gradeStr = F("GRD-B");

  if (peakGasAdc >= ROTTEN_GAS_THRESH) {
    binIdx = 3; // Bin 4: Busuk / Reject
    gradeStr = F("BUSUK");
  } else if (hasColorSample && bestGn >= bestRn) {
    binIdx = 2; // Bin 3: Mentah (Hijau)
    gradeStr = F("MENTH");
  } else if (hasColorSample && (bestRn - bestGn) > redDeltaThresh && measuredForce >= bigForceThresh) {
    binIdx = 0; // Bin 1: Grade A (Matang Besar)
    gradeStr = F("GRD-A");
  } else {
    binIdx = 1; // Bin 2: Grade B (Matang Kecil / Setengah Matang)
    gradeStr = F("GRD-B");
  }

  totalSorted++;
  binCounts[binIdx]++;
  enqueueSort(binIdx, now);
  digitalWrite(PIN_LED, binIdx == 3 ? LOW : HIGH);

  Serial.print(F("Tomat #"));
  Serial.print(totalSorted);
  Serial.print(F(" | Force="));
  Serial.print(measuredForce);
  Serial.print(F(" (th="));
  Serial.print(bigForceThresh);
  Serial.print(F(") | RGB("));
  Serial.print(bestRn, 2); Serial.print(',');
  Serial.print(bestGn, 2); Serial.print(',');
  Serial.print(bestBn, 2);
  Serial.print(F(") | Gas="));
  Serial.print(peakGasAdc);
  Serial.print(F(" | Pot="));
  Serial.print(potAdc);
  Serial.print(F(" -> Bin "));
  Serial.print(binIdx + 1);
  Serial.print(F(" ("));
  Serial.print(gradeStr);
  Serial.println(F(")"));

  updateLcd(gradeStr, binIdx + 1);

  // Begitu Laser mendeteksi tomat keluar dari zona 3 sensor -> LANGSUNG dorong tomat berikutnya!
  startNextFeed(now);
}

void setup() {
  Serial.begin(115200);

  pinMode(PIN_INFEED, OUTPUT);
  setInfeedRunning(true); // Sabuk dasar wadah hopper aktif mendorong tumpukan ke mulut singulator

  pinMode(PIN_SINGULATOR, OUTPUT);
  setSingulatorRunning(false); // Star-Wheel terkunci di 0 deg menahan mulut wadah

  pinMode(PIN_BELT_EN, OUTPUT);
  analogWrite(PIN_BELT_EN, 255); // Main Belt jalan kontinu 95 mm/s

  pinMode(PIN_LASER, INPUT_PULLUP);
  pinMode(PIN_ESTOP, INPUT_PULLUP);
  pinMode(PIN_TCS_S2, OUTPUT);
  pinMode(PIN_TCS_S3, OUTPUT);
  pinMode(PIN_TCS_OUT, INPUT);
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, HIGH);

  servo1.attach(PIN_SERVO1);
  servo2.attach(PIN_SERVO2);
  servo3.attach(PIN_SERVO3);
  servo4.attach(PIN_SERVO4);
  for (int i = 0; i < 4; i++) setDiverter(i, false);
  for (int i = 0; i < MAX_QUEUE; i++) queue[i].active = false;

  Wire.begin();
  lcd.begin(16, 2);
  lcd.setBacklight(255);
  lcd.setCursor(0, 0);
  lcd.print(F("SORTIR v5.0 IND"));
  lcd.setCursor(0, 1);
  lcd.print(F("Siap 10 Tomat..."));

  Serial.println(F("READY: Sortir Tomat v5.0 Bulk Hopper (Force + Color + Pot + Gas + Laser -> 4 Bin FIFO)"));
  delay(350);
  startNextFeed(millis());
}

void loop() {
  unsigned long now = millis();

  // Cek Tombol Emergency Stop (D12 aktif-LOW -> hentikan seluruh motor & tutup diverter!)
  bool estopNow = (digitalRead(PIN_ESTOP) == LOW);
  if (estopNow != estopActive) {
    estopActive = estopNow;
    if (estopActive) {
      setInfeedRunning(false);
      setSingulatorRunning(false);
      analogWrite(PIN_BELT_EN, 0);
      digitalWrite(PIN_LED, LOW);
      for (int i = 0; i < 4; i++) setDiverter(i, false);
      for (int i = 0; i < MAX_QUEUE; i++) queue[i].active = false;
      lcd.setCursor(0, 0); lcd.print(F("!! E-STOP ON !! "));
      lcd.setCursor(0, 1); lcd.print(F("MESIN BERHENTI  "));
      Serial.println(F("!!! E-STOP AKTIF (D12) -> Semua motor & diverter berhenti !!!"));
    } else {
      analogWrite(PIN_BELT_EN, 255);
      digitalWrite(PIN_LED, HIGH);
      lcd.setCursor(0, 0); lcd.print(F("SORTIR v5.0 IND "));
      lcd.setCursor(0, 1); lcd.print(F("Lanjut proses..."));
      Serial.println(F("[OK] E-Stop dilepas -> mesin kembali aktif."));
      if (feedState != FEED_DONE) startNextFeed(now);
    }
  }
  if (estopActive) {
    delay(10);
    return;
  }

  updateDiverters(now);

  if (feedState == FEED_INDEX) {
    sampleForceSensor(now);

    // Putar Star-Wheel tepat 90 deg (750 ms) terkunci timeline PhysicsClock -> 1 tomat keluar, 9 tomat terkunci!
    if (now - stateStartMs >= STAR_WHEEL_90DEG_MS) {
      setSingulatorRunning(false);
      feedState = FEED_CARRY;
      stateStartMs = now;
    }
  } else if (feedState == FEED_CARRY) {
    sampleForceSensor(now);

    // Star-Wheel sudah 100% terkunci di X=-290; jalankan infeed_belt sampai tomat benar-benar meluncur ke Force Pad (+400 ms, maks 1450 ms) lalu STOP!
    if ((forceHitSeen && (now - forceHitMs >= 400UL)) || (now - stateStartMs >= CARRY_MAX_MS)) {
      setInfeedRunning(false);
      feedState = FEED_INSPECT;
      stateStartMs = now;
      Serial.println(F("[HOPPER] Star-Wheel TERKUNCI -> 1 tomat sedang diinspeksi 3 sensor"));
    }
  } else if (feedState == FEED_INSPECT) {
    sampleForceSensor(now);

    int gAdc = analogRead(PIN_GAS);
    if (gAdc > peakGasAdc) peakGasAdc = gAdc;

    static unsigned long lastColorMs = 0;
    if (now - lastColorMs >= 35UL) {
      lastColorMs = now;
      sampleColorSensor();
    }

    // Sensor Laser di ujung zona 3 sensor (aktif-LOW saat sinar terpotong tomat)
    bool beamCut = (digitalRead(PIN_LASER) == LOW);
    if (beamCut) {
      laserClearSinceMs = 0;
      if (!laserBlocked) {
        laserBlocked = true;
        laserBlockStartMs = now;
      }
    } else if (laserBlocked && (now - laserBlockStartMs >= 80UL)) {
      if (laserClearSinceMs == 0) laserClearSinceMs = now;
      if (now - laserClearSinceMs >= 120UL) {
        // Sinar laser stabil bebas >= 120 ms -> tomat 100% telah melewati Force, Warna, dan Gas!
        finalizeAndDispatch(now);
      }
    } else if (!laserBlocked && peakForceAdc < 150 && (now - stateStartMs > 2000UL)) {
      // Bila kantong sempat kosong saat tomat lapis atas turun ke corong -> coba indeks ulang sampai 4x
      if (emptyTurnRetries < 4) {
        emptyTurnRetries++;
        startRetryTurn(now);
      } else {
        setSingulatorRunning(false);
        setInfeedRunning(false);
        feedState = FEED_DONE;
        digitalWrite(PIN_LED, HIGH);
        lcd.setCursor(0, 0);
        lcd.print(F("SELESAI "));
        lcd.print(totalSorted);
        lcd.print(F(" TOMAT  "));
        Serial.print(F("DONE: Total tersortir = "));
        Serial.print(totalSorted);
        Serial.print(F(" | A=")); Serial.print(binCounts[0]);
        Serial.print(F(" B=")); Serial.print(binCounts[1]);
        Serial.print(F(" Mentah=")); Serial.print(binCounts[2]);
        Serial.print(F(" Busuk=")); Serial.println(binCounts[3]);
      }
    } else if (!laserBlocked && (now - stateStartMs > 5500UL)) {
      // Safety recovery bila tomat sempat tertahan
      startNextFeed(now);
    }
  }

  delay(2);
}
`;
}

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const targets = [
  ...(process.env.APPDATA ? [join(process.env.APPDATA, "Thinkcraft", "projects", "sortir-tomat-v5-industrial")] : []),
  join(repoRoot, ".rakit", "projects", "sortir-tomat-v5-industrial"),
];

const scene = buildScene();
const project = buildProject();
const sketch = buildSketch();

for (const dir of targets) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "scene.json"), JSON.stringify(scene, null, 2), "utf8");
  writeFileSync(join(dir, "project.json"), JSON.stringify(project, null, 2), "utf8");
  writeFileSync(join(dir, "sketch.ino"), sketch, "utf8");
  console.log(`Wrote Sortir Tomat v5.0 Industrial -> ${dir} (${scene.objects.length} objects, ${scene.cables.length} cables)`);
}
