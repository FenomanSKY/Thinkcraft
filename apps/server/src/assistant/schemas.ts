// [Diubah oleh Codex - 2026-11-30] Validasi mapping dan penanda magnet dengan katalog bersama.
// [Diubah oleh Codex - 2026-11-29] Mengizinkan preset dan properti fisik dari katalog material bersama
// Zod schemas for assistant proposals: the MCP tools use them as input schemas and the session
// store re-validates every proposal before the browser sees it.
import { z } from "zod";
import { BINDABLE_PART_KINDS, BINDING_MAPPINGS } from "@rakit/shared";
import { MATERIAL_KINDS } from "../../../../packages/world3d/src/scene-types.js";

export const PART_KINDS = BINDABLE_PART_KINDS;

// [Diubah oleh Codex - 2026-11-29] Array tiga angka terbaca oleh validator JSON Schema ACP.
const vec3 = z.array(z.number()).length(3);
const summary = z.string().min(1).max(400).describe("One short sentence the user sees on the proposal card");

export const circuitOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addPart"), kind: z.enum(PART_KINDS), id: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/).optional() }),
  z.object({ op: z.literal("removePart"), id: z.string() }),
  z.object({
    op: z.literal("connect"),
    part: z.string(),
    pin: z.string().describe("Part pin name from the catalog, e.g. signal, anode, dout"),
    board: z.string().regex(/^(D([0-9]|1[0-3])|A[0-5]|5V|3V3|GND)$/).describe("Uno pin: D0–D13, A0–A5, 5V, 3V3 or GND"),
  }),
  z.object({ op: z.literal("disconnect"), part: z.string(), pin: z.string() }),
  z.object({ op: z.literal("setProp"), part: z.string(), key: z.string(), value: z.union([z.number(), z.string(), z.boolean()]) }),
]);

export const objectPatch = z.object({
  name: z.string().min(1).max(80).optional(),
  position: vec3.optional().describe("mm, Z-up, centre of the object's base"),
  rotationDeg: vec3.optional().describe("Euler XYZ degrees"),
  dimensions: vec3.optional().describe("L (X), W (Y), H (Z) in mm"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  material: z.enum(MATERIAL_KINDS).optional().describe("Material ID from materialCatalog"),
  physics: z.object({
    body: z.enum(["static", "dynamic", "kinematic"]).optional(),
    massKg: z.number().positive().max(1000).optional(),
    friction: z.number().min(0).max(2).optional().describe("Legacy friction"),
    massLocked: z.boolean().optional().describe("False derives mass from density and volume. True uses massKg."),
    densityKgM3: z.number().positive().optional(),
    staticFriction: z.number().min(0).max(10).optional(),
    dynamicFriction: z.number().min(0).max(10).optional(),
    restitution: z.number().min(0).max(1).optional(),
    stiffnessMPa: z.number().positive().optional(),
    rollingResistance: z.number().min(0).max(1).optional(),
    magnet: z.boolean().optional().describe("Marks this object as a source for reed and Hall switches."),
  }).optional(),
});

export const worldOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("updateObject"), id: z.string(), patch: objectPatch }),
  z.object({
    op: z.literal("addBinding"),
    partId: z.string(),
    objectId: z.string(),
    mapping: z.enum(BINDING_MAPPINGS).describe('"<partState>:<effect>" (part drives object) or "sensor:<input>" (object feeds part)'),
    params: z.record(z.string(), z.number()).optional(),
  }),
  z.object({ op: z.literal("removeBinding"), partId: z.string(), objectId: z.string(), mapping: z.string() }),
]);

export const sketchProposal = z.object({
  summary,
  sketch: z.string().min(1).max(200_000).describe("The complete new sketch.ino (not a diff)"),
});
export const circuitProposal = z.object({ summary, ops: z.array(circuitOp).min(1).max(60) });
export const worldProposal = z.object({ summary, ops: z.array(worldOp).min(1).max(60) });

export const proposalBody = z.discriminatedUnion("domain", [
  sketchProposal.extend({ domain: z.literal("sketch") }),
  circuitProposal.extend({ domain: z.literal("circuit") }),
  worldProposal.extend({ domain: z.literal("world") }),
]);
