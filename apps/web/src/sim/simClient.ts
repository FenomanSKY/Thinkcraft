// [Diubah oleh Codex - 2026-11-30] Kirim timeline ke fisika saat pesan worker tiba dan batch telemetri React terpisah.
import type { SimEvent, SimState } from "@rakit/shared";
import type { SimWorkerCommand } from "@rakit/sim-core";
import type { TimedSimBatch } from "./timedSimulation";

export class SimClient {
  private readonly worker = new Worker(new URL("./sim.worker.ts", import.meta.url), { type: "module" });
  private pending: SimEvent[] = [];
  private frame = 0;
  private hiddenTimer: ReturnType<typeof setTimeout> | undefined;
  private latestTimeMs = 0;

  constructor(
    private readonly onBatch: (batch: TimedSimBatch) => void,
    private readonly onFrame: (events: SimEvent[]) => void,
  ) {
    this.worker.onmessage = ({ data }: MessageEvent<TimedSimBatch>) => this.receive(data);
    this.worker.onerror = (ev) => {
      const state: SimState = "error";
      this.receive({
        state, timeMs: this.latestTimeMs, reset: false, changes: [],
        events: [{ type: "state", state, message: ev.message || "Simulator worker crashed" }],
      });
      this.flush();
    };
    document.addEventListener("visibilitychange", this.scheduleFrame);
  }

  send(cmd: SimWorkerCommand): void {
    this.worker.postMessage(cmd);
  }

  dispose(): void {
    document.removeEventListener("visibilitychange", this.scheduleFrame);
    this.cancelFrame();
    this.worker.terminate();
    this.pending = [];
  }

  private receive(batch: TimedSimBatch): void {
    this.latestTimeMs = batch.timeMs;
    this.onBatch(batch);
    for (const event of batch.events) this.pending.push(event);
    this.scheduleFrame();
  }

  private scheduleFrame = (): void => {
    if (!this.pending.length) return;
    if (document.hidden) {
      // Keep UI telemetry memory bounded even when the renderer stops painting.
      if (this.frame) cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.hiddenTimer ??= setTimeout(() => this.flush(), 250);
    } else {
      clearTimeout(this.hiddenTimer);
      this.hiddenTimer = undefined;
      if (!this.frame) this.frame = requestAnimationFrame(() => this.flush());
    }
  };

  private cancelFrame(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    clearTimeout(this.hiddenTimer);
    this.frame = 0;
    this.hiddenTimer = undefined;
  }

  private flush(): void {
    this.cancelFrame();
    if (!this.pending.length) return;
    const events = this.pending;
    this.pending = [];
    this.onFrame(events);
  }
}
