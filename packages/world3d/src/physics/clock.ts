// [Diubah oleh Gemini - 2026-12-12] Tambah interpolationAlpha() untuk slow-motion halus 60 fps dan opsi force single-step saat jeda.
// [Diubah oleh Codex - 2026-11-30] Proses timestamp MCU berurutan tanpa membuang backlog saat renderer atau mesin fisika tertunda.
import { PHYSICS_STEP } from "./physics.js";

type Segment = { tick: number; apply?: () => void; force?: boolean };
const WORK_PER_TASK = 32;
const TASK_BUDGET_MS = 8;

export class PhysicsClock {
  private elapsed: number | null = null;
  private tick = 0;
  private queue: Segment[] = [];
  private head = 0;
  private scheduled = false;
  private flushing = false;

  constructor(
    private readonly canStep: (force?: boolean) => boolean,
    private readonly step: (seconds: number, force?: boolean) => void,
  ) {}

  advance(seconds: number | null, apply?: () => void, options?: { force?: boolean }): void {
    if (seconds === null) {
      this.reset();
      this.elapsed = null;
      return;
    }
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("Invalid elapsed MCU time");
    const force = Boolean(options?.force);
    this.elapsed = (this.elapsed ?? 0) + seconds;
    // Full ticks complete before the write. A fractional interval carries across the edge.
    const tick = Math.floor((this.elapsed + 1e-9) / PHYSICS_STEP);
    const tail = this.queue.at(-1);
    if (this.head < this.queue.length && tail && !tail.apply) {
      tail.tick = tick;
      tail.apply = apply;
      if (force) tail.force = true;
    } else if (apply || tick > this.tick) {
      this.queue.push({ tick, apply, force });
    }
    this.requestFlush();
  }

  /** Fractional progress [0..1] between completed fixed physics ticks for silky slow-motion rendering. */
  interpolationAlpha(): number {
    if (this.elapsed === null) return 1;
    const frac = (this.elapsed - this.tick * PHYSICS_STEP) / PHYSICS_STEP;
    return Math.max(0, Math.min(1, frac));
  }

  /** Process a bounded slice. The world also calls this when physics becomes ready. */
  flush(): void {
    if (this.flushing) return;
    this.flushing = true;
    const deadline = performance.now() + TASK_BUDGET_MS;
    let blocked = false;
    try {
      for (let work = 0; this.head < this.queue.length && work < WORK_PER_TASK; work++) {
        const segment = this.queue[this.head]!;
        if (this.tick < segment.tick) {
          if (!this.canStep(segment.force)) {
            blocked = true;
            break;
          }
          this.tick++;
          this.step(PHYSICS_STEP, segment.force);
        } else {
          this.head++;
          segment.apply?.();
        }
        if (performance.now() >= deadline) break;
      }
    } finally {
      this.flushing = false;
      if (this.head === this.queue.length || this.head >= 256) {
        this.queue = this.queue.slice(this.head);
        this.head = 0;
      }
    }
    if (!blocked) this.requestFlush(true);
  }

  private requestFlush(yieldToTasks = false): void {
    if (this.scheduled || this.flushing || this.head === this.queue.length) return;
    this.scheduled = true;
    const run = () => {
      this.scheduled = false;
      this.flush();
    };
    // Deliver normal worker batches before the next paint. Yield between backlog slices.
    if (!yieldToTasks) {
      queueMicrotask(run);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      run();
    };
    port2.postMessage(null);
  }

  frame(seconds: number): void {
    if (this.elapsed === null && this.canStep()) this.step(seconds);
  }

  reset(): void {
    if (this.elapsed !== null) this.elapsed = 0;
    this.tick = this.head = 0;
    this.queue = [];
  }
}
