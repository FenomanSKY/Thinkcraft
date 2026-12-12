// [Diubah oleh Gemini - 2026-12-12] Teruskan opsi force ke advancePhysics saat single-step dijalankan dalam kondisi paused.
// [Diubah oleh Codex - 2026-11-30] Terapkan binding sesudah substep yang mencapai timestamp MCU.
import type { SimState } from "@rakit/shared";
import type { WorldController } from "@rakit/world3d";
import type { PartStateChange, SimTimelineBatch } from "../sim/timedSimulation";

export type PartStates = Record<string, PartStateChange["state"]>;
type TimelineWorld = Pick<WorldController, "advancePhysics" | "setPhysicsRunning" | "resetPhysics">;

export interface TimelineSnapshot {
  partStates: PartStates;
  state: SimState;
  timeMs: number;
}

export function simOwnsWorld(state: SimState): boolean {
  return state === "running" || state === "paused";
}

export class PhysicsTimeline {
  private partStates: PartStates;
  private state: SimState;
  private queuedState: SimState;
  private timeMs: number;

  constructor(
    private readonly world: TimelineWorld,
    initial: TimelineSnapshot,
    private readonly apply: (parts: PartStates, state: SimState) => void,
    private readonly forgetReadings: () => void,
  ) {
    this.partStates = { ...initial.partStates };
    this.state = this.queuedState = initial.state;
    this.timeMs = initial.timeMs;
    world.advancePhysics(0);
    world.setPhysicsRunning(this.state === "running");
    this.refresh();
  }

  refresh(): void {
    this.apply(this.partStates, this.state);
  }

  ingest(batch: SimTimelineBatch): void {
    if (batch.reset) {
      this.world.setPhysicsRunning(false);
      this.world.resetPhysics();
      this.timeMs = 0;
      this.state = this.queuedState = "idle";
      this.partStates = {};
      this.forgetReadings();
      this.refresh();
    }

    const state = batch.state;
    const forceStep = state === "paused" && batch.timeMs > this.timeMs;

    // Apply all simultaneous changes together and retain their emission order for overlapping keys.
    for (let start = 0; start < batch.changes.length;) {
      const timeMs = batch.changes[start]!.timeMs;
      let end = start + 1;
      while (batch.changes[end]?.timeMs === timeMs) end++;
      const changes = batch.changes.slice(start, end);
      this.advanceTo(timeMs, () => {
        for (const { partId, state: partState } of changes) {
          this.partStates[partId] = { ...this.partStates[partId], ...partState };
        }
        if (simOwnsWorld(this.state) || forceStep) this.refresh();
      }, forceStep);
      start = end;
    }

    if (state === this.queuedState) {
      this.advanceTo(batch.timeMs, undefined, forceStep);
      return;
    }
    this.queuedState = state;
    this.advanceTo(batch.timeMs, () => {
      const wasActive = simOwnsWorld(this.state);
      this.state = state;
      this.world.setPhysicsRunning(state === "running");
      if (wasActive && !simOwnsWorld(state)) {
        this.world.resetPhysics();
        this.forgetReadings();
      }
      this.refresh();
    }, forceStep);
  }

  private advanceTo(timeMs: number, apply?: () => void, force = false): void {
    const seconds = (timeMs - this.timeMs) / 1000;
    this.world.advancePhysics(seconds, apply, force ? { force: true } : undefined);
    this.timeMs = timeMs;
  }
}
