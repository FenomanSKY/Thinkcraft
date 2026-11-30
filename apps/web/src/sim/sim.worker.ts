// [Diubah oleh Codex - 2026-11-30] Kirim telemetri UI dan timeline part dalam satu pesan worker.
import type { SimWorkerCommand } from "@rakit/sim-core";
import { createTimedSimulation } from "./timedSimulation";

const simulation = createTimedSimulation((batch) => self.postMessage(batch));
self.onmessage = ({ data }: MessageEvent<SimWorkerCommand>) => simulation.send(data);
