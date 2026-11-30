// [Diubah oleh Codex - 2026-11-29] Sortir Tomat dengan loop karet, rangka baja, dan massa tomat terkunci
// [Diubah oleh Gemini - 2026-11-29] Scene contoh Sortir Tomat (konveyor, roller, lengan servo revolute, pelat timbang, tomat) & preset Design Bracket
import { SCENE_DOC_VERSION, type SceneDoc, type ShapeObject } from "../src/scene-types.js";

function shape(spec: Partial<ShapeObject> & Pick<ShapeObject, "id" | "name" | "shape">): ShapeObject {
  return {
    kind: "shape",
    parentId: null,
    transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] },
    dimensions: [24, 24, 24],
    segments: 24,
    color: "#9db7a2",
    material: "aluminium",
    role: "solid",
    physics: { body: "static", massKg: 0.2, friction: 0.45 },
    ...spec,
  };
}

/** Sortir Tomat example scene in mm (Z-up), physics-ready. */
export function createTomatoSorterScene(): SceneDoc {
  // Closed belt delivers tomatoes to the sloped transfer plate, then the gate and paddle route them.
  const steel = { body: "static" as const, massKg: 0.5, friction: 0.5 };
  const leg = (id: string, name: string, x: number, y: number) =>
    shape({ id, name, shape: "box", transform: { position: [x, y, 0], rotationDeg: [0, 0, 0] }, dimensions: [12, 12, 32], color: "#8aa094", material: "steel", physics: steel });
  const tomato = (id: string, name: string, x: number, d: number, color: string, massKg: number) =>
    shape({
      id,
      name,
      shape: "sphere",
      transform: { position: [x, 0, 51], rotationDeg: [0, 0, 0] },
      dimensions: [d, d, d],
      segments: 24,
      color,
      material: "tomato",
      physics: { body: "dynamic", massKg, friction: 0.6, massLocked: true, restitution: 0.05 },
    });

  return {
    version: SCENE_DOC_VERSION,
    units: "mm",
    upAxis: "Z",
    gridSnapMm: 1,
    objects: [
      shape({
        id: "floor",
        name: "Base plate",
        shape: "box",
        transform: { position: [80, 0, -4], rotationDeg: [0, 0, 0] },
        dimensions: [540, 340, 4],
        color: "#55615c",
        material: "plastic",
        physics: { body: "static", massKg: 5, friction: 0.7 },
      }),
      shape({
        id: "conveyor_bed",
        name: "Conveyor frame",
        shape: "box",
        transform: { position: [-70, 0, 23], rotationDeg: [0, 0, 0] },
        dimensions: [230, 74, 8],
        color: "#6d7d77",
        material: "steel",
        physics: steel,
      }),
      shape({
        id: "rail_front",
        name: "Front rail",
        shape: "box",
        transform: { position: [-30, -39, 32], rotationDeg: [0, 0, 0] },
        dimensions: [310, 6, 24],
        color: "#9db7a2",
        material: "aluminium",
        physics: steel,
      }),
      shape({
        id: "rail_back",
        name: "Back rail",
        shape: "box",
        transform: { position: [-30, 39, 32], rotationDeg: [0, 0, 0] },
        dimensions: [310, 6, 24],
        color: "#9db7a2",
        material: "aluminium",
        physics: steel,
      }),
      shape({
        id: "end_plate",
        name: "Conveyor end plate",
        shape: "box",
        transform: { position: [-202, 0, 24], rotationDeg: [0, 0, 0] },
        dimensions: [6, 84, 40],
        color: "#9db7a2",
        material: "aluminium",
        physics: steel,
      }),
      leg("leg_fl", "Leg FL", -170, -32),
      leg("leg_fr", "Leg FR", 30, -32),
      leg("leg_bl", "Leg BL", -170, 32),
      leg("leg_br", "Leg BR", 30, 32),
      shape({
        id: "conveyor_belt",
        name: "Belt conveyor",
        shape: "conveyor",
        // Pulley centres at −184 mm and 49 mm. The straight run meets the transfer plate at z=50.
        transform: { position: [-67.5, 0, 32], rotationDeg: [0, 0, 0] },
        dimensions: [251, 66, 18],
        color: "#333936",
        material: "rubber",
        physics: { ...steel, massLocked: false },
        params: { rollerDiameterMm: 14, idlers: 4, thicknessMm: 2, tensionN: 80, speedMmS: 30, direction: 1 },
      }),

      // Weigh plate on a load cell (badge 03): top level with the rollers, tilted 6° toward the gate.
      // Transfer plate: the next tomato waits here, so only one tomato is on the weigh plate at a time.
      shape({
        id: "transfer_plate",
        name: "Transfer plate",
        shape: "box",
        transform: { position: [61.5, 0, 42.9], rotationDeg: [0, 6, 0] },
        dimensions: [25, 66, 5],
        color: "#aab7ad",
        material: "aluminium",
        physics: { body: "static", massKg: 0.2, friction: 0.35 },
      }),
      shape({
        id: "load_cell",
        name: "Load cell",
        shape: "box",
        transform: { position: [94, 0, 0], rotationDeg: [0, 0, 0] },
        dimensions: [30, 14, 38],
        color: "#c9c3b4",
        material: "aluminium",
        physics: steel,
      }),
      shape({
        id: "weigh_plate",
        name: "Weigh plate",
        shape: "box",
        // One tomato long; continues the transfer plate's 6° slope (surface z = 49 − (x − 51)·tan 6°).
        transform: { position: [94, 0, 39.5], rotationDeg: [0, 6, 0] },
        dimensions: [40, 66, 5],
        color: "#ced9cf",
        material: "aluminium",
        physics: { body: "static", massKg: 0.3, friction: 0.35 },
        meta: { badge: "03", sensor: "mass" },
      }),

      // Colour sensor portal (badge 02) looking down at the plate.
      shape({
        id: "color_pillar_1",
        name: "Color pillar front",
        shape: "box",
        transform: { position: [94, -50, 0], rotationDeg: [0, 0, 0] },
        dimensions: [8, 8, 118],
        color: "#8ab0ad",
        material: "aluminium",
        physics: steel,
      }),
      shape({
        id: "color_pillar_2",
        name: "Color pillar back",
        shape: "box",
        transform: { position: [94, 50, 0], rotationDeg: [0, 0, 0] },
        dimensions: [8, 8, 118],
        color: "#8ab0ad",
        material: "aluminium",
        physics: steel,
      }),
      shape({
        id: "color_zone",
        name: "Color sensor (TCS3200)",
        shape: "box",
        transform: { position: [94, 0, 110], rotationDeg: [0, 0, 0] },
        dimensions: [40, 108, 8],
        color: "#b4c9bc",
        material: "plastic",
        physics: steel,
        meta: { badge: "02", sensor: "color" },
      }),
      shape({
        id: "led_status",
        name: "Status LED",
        shape: "sphere",
        transform: { position: [94, -50, 118], rotationDeg: [0, 0, 0] },
        dimensions: [10, 10, 10],
        color: "#6ad19b",
        material: "plastic",
        physics: steel,
      }),

      // Solenoid stopper gate at the end of the plate: drops 26 mm while the solenoid is energised.
      shape({
        id: "stopper_gate",
        name: "Stopper gate",
        shape: "box",
        transform: { position: [118, 0, 42], rotationDeg: [0, 0, 0] },
        dimensions: [6, 60, 24],
        color: "#d4aa67",
        material: "steel",
        physics: { body: "kinematic", massKg: 0.05, friction: 0.02 },
      }),
      // Ramp from the plate down to the floor.
      shape({
        id: "exit_ramp",
        name: "Exit ramp",
        shape: "box",
        transform: { position: [154, 0, 20], rotationDeg: [0, 25, 0] },
        dimensions: [76, 70, 4],
        color: "#9db7a2",
        material: "aluminium",
        physics: { body: "static", massKg: 0.3, friction: 0.3 },
      }),

      // Diverter paddle (badge 01) on the floor, hinged at x = 205 under the servo: servo 90° = straight.
      shape({
        id: "diverter_arm",
        name: "Diverter arm",
        shape: "box",
        transform: { position: [250, 0, 0], rotationDeg: [0, 0, 0] },
        dimensions: [90, 6, 40],
        color: "#efc376",
        material: "aluminium",
        physics: { body: "kinematic", massKg: 0.15, friction: 0.2 },
        joint: { type: "revolute", axis: "z", limits: [-90, 90], pivot: [-45, 0, 0] },
        meta: { badge: "01" },
      }),
      // Servo hangs from a bridge above the paddle hinge (bottom z 48) so tomatoes (Ø ≤ 31 mm) roll underneath.
      shape({
        id: "servo_housing",
        name: "Servo",
        shape: "box",
        transform: { position: [205, 0, 48], rotationDeg: [0, 0, 0] },
        dimensions: [22, 22, 16],
        color: "#c7964d",
        material: "plastic",
        physics: steel,
      }),
      shape({ id: "servo_post_1", name: "Servo post front", shape: "box", transform: { position: [205, -56, 0], rotationDeg: [0, 0, 0] }, dimensions: [8, 8, 70], color: "#8ab0ad", material: "aluminium", physics: steel }),
      shape({ id: "servo_post_2", name: "Servo post back", shape: "box", transform: { position: [205, 56, 0], rotationDeg: [0, 0, 0] }, dimensions: [8, 8, 70], color: "#8ab0ad", material: "aluminium", physics: steel }),
      shape({ id: "servo_bridge", name: "Servo bridge", shape: "box", transform: { position: [205, 0, 64], rotationDeg: [0, 0, 0] }, dimensions: [14, 120, 6], color: "#8ab0ad", material: "aluminium", physics: steel }),
      // Collection area: low walls round the floor end, dividers mark the lanes the paddle steers into.
      shape({ id: "wall_end", name: "End wall", shape: "box", transform: { position: [345, 0, 0], rotationDeg: [0, 0, 0] }, dimensions: [10, 340, 30], color: "#6d7d77", material: "aluminium", physics: steel }),
      shape({ id: "wall_left", name: "Left wall", shape: "box", transform: { position: [250, 165, 0], rotationDeg: [0, 0, 0] }, dimensions: [200, 10, 30], color: "#6d7d77", material: "aluminium", physics: steel }),
      shape({ id: "wall_right", name: "Right wall", shape: "box", transform: { position: [250, -165, 0], rotationDeg: [0, 0, 0] }, dimensions: [200, 10, 30], color: "#6d7d77", material: "aluminium", physics: steel }),
      shape({ id: "lane_divider_1", name: "Lane divider +Y", shape: "box", transform: { position: [320, 55, 0], rotationDeg: [0, 0, 0] }, dimensions: [40, 4, 20], color: "#9db7a2", material: "aluminium", physics: steel }),
      shape({ id: "lane_divider_2", name: "Lane divider −Y", shape: "box", transform: { position: [320, -55, 0], rotationDeg: [0, 0, 0] }, dimensions: [40, 4, 20], color: "#9db7a2", material: "aluminium", physics: steel }),

      // Three tomatoes: ripe red 120 g, turning orange 70 g, unripe green 130 g.
      tomato("tomato_1", "Tomato 1 (ripe)", -10, 30, "#d63a2f", 0.12),
      tomato("tomato_2", "Tomato 2 (turning)", -95, 26, "#e0883c", 0.07),
      tomato("tomato_3", "Tomato 3 (unripe)", -180, 31, "#6fae4f", 0.13),
    ],
  };
}

/** Preset mode Design (Servo mount L-bracket + Mounting bore Hole, seperti j-shape-design.png). */
export function createDesignBracketScene(): SceneDoc {
  return {
    version: SCENE_DOC_VERSION,
    units: "mm",
    upAxis: "Z",
    gridSnapMm: 1,
    objects: [
      shape({
        id: "servo_mount",
        name: "Servo mount",
        shape: "l-bracket",
        transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0] },
        dimensions: [82, 48, 38],
        color: "#9db7a2",
        material: "aluminium",
        role: "solid",
      }),
      shape({
        id: "mounting_bore",
        name: "Mounting bore",
        shape: "cylinder",
        transform: { position: [-16, -6, -1], rotationDeg: [0, 0, 0] },
        dimensions: [16, 16, 17],
        color: "#85a9ad",
        material: "aluminium",
        role: "hole",
      }),
    ],
  };
}
