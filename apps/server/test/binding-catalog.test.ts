// [Diubah oleh Codex - 2026-11-30] Uji skema proposal binding tanpa membuka port server.

import { expect, it } from "vitest";
import { bindingOptions } from "@rakit/shared";
import { circuitOp, worldOp } from "../src/assistant/schemas.js";

it("offers the same MPU6050 mapping to the assistant and the Inspector", () => {
  const mapping = bindingOptions("mpu6050")[0]?.mapping;
  expect(mapping).toBe("sensor:motionAxes");
  expect(circuitOp.safeParse({ op: "addPart", kind: "mpu6050" }).success).toBe(true);
  expect(worldOp.safeParse({ op: "addBinding", partId: "imu", objectId: "box", mapping }).success).toBe(true);
  expect(worldOp.safeParse({ op: "addBinding", partId: "imu", objectId: "box", mapping: "madeUp:effect" }).success).toBe(false);
});

it("lets assistant proposals mark an object as a magnet", () => {
  const op = worldOp.parse({ op: "updateObject", id: "magnet", patch: { physics: { magnet: true } } });
  expect(op).toMatchObject({ patch: { physics: { magnet: true } } });
});
