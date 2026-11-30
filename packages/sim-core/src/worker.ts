// [Diubah oleh Gemini - 2026-11-28] Pembungkus Web Worker untuk ArduinoUnoSim (aman di browser Worker maupun di-import di Node)

import type { PartInstance, SimCommand, SimEvent } from "@rakit/shared";
import { ArduinoUnoSim, type ArduinoUnoSimOptions } from "./arduino-uno-sim.js";

/**
 * Messages accepted by the simulation Web Worker.
 * Includes the full `@rakit/shared` SimCommand union plus optional circuit-part setup messages.
 */
export type SimWorkerCommand =
  | SimCommand
  | { type: "setParts"; parts: PartInstance[] }
  | { type: "addPart"; part: PartInstance }
  | { type: "removePart"; partId: string };

export interface WorkerPortLike {
  postMessage(message: SimEvent): void;
  onmessage: ((event: { data: SimWorkerCommand }) => void) | null;
}

/**
 * Bind an `ArduinoUnoSim` instance to a Web Worker-like message port.
 * Exported separately so Node tests can verify worker message handling without a browser runtime.
 */
export function attachSimWorker(
  port: WorkerPortLike,
  options?: ArduinoUnoSimOptions,
): { sim: ArduinoUnoSim; detach: () => void } {
  const sim = new ArduinoUnoSim(options);

  // Events are already throttled/batched by ArduinoUnoSim (~60 Hz max);
  // post each SimEvent cleanly matching the `@rakit/shared` SimEvent contract.
  const unsubscribe = sim.onBatch((batch) => {
    for (const event of batch) {
      port.postMessage(event);
    }
  });

  port.onmessage = (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
      return;
    }

    switch (msg.type) {
      case "setParts":
        sim.setParts(msg.parts);
        break;
      case "addPart":
        sim.addPart(msg.part);
        break;
      case "removePart":
        sim.removePart(msg.partId);
        break;
      default:
        sim.send(msg);
        break;
    }
  };

  return {
    sim,
    detach: () => {
      unsubscribe();
      port.onmessage = null;
      sim.dispose();
    },
  };
}

// Auto-bind only when actually executed inside a Web Worker global scope
// (never runs when imported directly in Node.js tests or main thread).
const g = globalThis as unknown as {
  self?: WorkerPortLike & { postMessage?: unknown };
  window?: unknown;
};

const isWebWorkerScope =
  typeof g.self !== "undefined" &&
  typeof g.self.postMessage === "function" &&
  typeof g.window === "undefined" &&
  typeof process === "undefined";

if (isWebWorkerScope && g.self) {
  attachSimWorker(g.self);
}
