// [Diubah oleh Gemini - 2026-12-12] Tandai reset timeline saat perintah "step" dimulai dari kondisi stopped/error.
// [Diubah oleh Codex - 2026-11-30] Catat perubahan part pada siklus MCU sebelum sim-core menggabungkan telemetri UI.
import type { PartInstance, SimEvent, SimState } from "@rakit/shared";
import type { SimWorkerCommand } from "@rakit/sim-core";
// Import the core modules without the package entry point's worker auto-bind.
import { ArduinoUnoSim } from "../../../../packages/sim-core/src/arduino-uno-sim";
import { createPartFromInstance, type SimPart } from "../../../../packages/sim-core/src/parts";

export type PartStateChange = Extract<SimEvent, { type: "partState" }> & { timeMs: number };

export interface SimTimelineBatch {
  timeMs: number;
  state: SimState;
  reset: boolean;
  changes: PartStateChange[];
}

export interface TimedSimBatch extends SimTimelineBatch {
  events: SimEvent[];
}

export function createTimedSimulation(publish: (batch: TimedSimBatch) => void) {
  const sim = new ArduinoUnoSim();
  let changes: PartStateChange[] = [];
  let resetAt: SimState | undefined;
  function timedPart(instance: PartInstance): SimPart | null {
    const part = createPartFromInstance(instance);
    if (!part) return null;
    const attach = part.attach.bind(part);
    part.attach = (host) => attach({
      ...host,
      emitPartState(partId, state) {
        changes.push({ type: "partState", partId, state: { ...state }, timeMs: host.getSimTimeMs() });
        host.emitPartState(partId, state);
      },
    });
    return part;
  }

  sim.onBatch((events) => {
    const state = sim.getState();
    const reset = resetAt === state;
    const batch = { timeMs: sim.getSimTimeMs(), state, reset, changes, events };
    changes = [];
    resetAt = undefined;
    publish(batch);
  });

  return {
    sim,
    send(command: SimWorkerCommand) {
      if (!command || typeof command !== "object") return;
      switch (command.type) {
        case "setParts":
          sim.setParts(command.parts.map(timedPart).filter((part) => part !== null));
          break;
        case "addPart": {
          const part = timedPart(command.part);
          if (part) sim.addPart(part);
          break;
        }
        case "removePart":
          sim.removePart(command.partId);
          break;
        default: {
          const state = sim.getState();
          if (command.type === "load") resetAt = "idle";
          if (command.type === "stop") resetAt = "stopped";
          if (command.type === "reset") resetAt = state === "running" ? "running" : "idle";
          if (command.type === "start" && (state === "stopped" || state === "error")) resetAt = "running";
          if (command.type === "step" && (state === "stopped" || state === "error")) resetAt = "paused";
          if (resetAt) changes = [];
          sim.send(command);
          resetAt = undefined;
        }
      }
    },
  };
}
