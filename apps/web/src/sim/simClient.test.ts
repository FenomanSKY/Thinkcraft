// [Diubah oleh Codex - 2026-11-30] Uji pengiriman timeline worker saat rAF berhenti.
import { afterEach, expect, it, vi } from "vitest";
import { SimClient } from "./simClient";
import type { TimedSimBatch } from "./timedSimulation";

class WorkerDouble {
  static current: WorkerDouble;
  onmessage?: (event: { data: TimedSimBatch }) => void;

  constructor() {
    WorkerDouble.current = this;
  }

  terminate(): void {}
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("delivers worker timestamps while hidden, independently of React frame batching", () => {
  vi.useFakeTimers();
  const document = Object.assign(new EventTarget(), { hidden: false });
  const requestFrame = vi.fn(() => 1); // No animation callback runs.
  vi.stubGlobal("document", document);
  vi.stubGlobal("requestAnimationFrame", requestFrame);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("Worker", WorkerDouble);
  const timeline = vi.fn();
  const ui = vi.fn();
  const client = new SimClient(timeline, ui);
  try {
    const deliver = (timeMs: number, energized: boolean) => WorkerDouble.current.onmessage?.({
      data: {
        timeMs, state: "running", reset: false,
        changes: [{ type: "partState", partId: "gate", timeMs, state: { energized } }],
        events: [{ type: "time", simTimeMs: timeMs, realTimeFactor: 1 }],
      },
    });

    deliver(4100, true);
    document.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    deliver(4600, false);
    expect(timeline.mock.calls.map(([batch]) => batch.changes[0].timeMs)).toEqual([4100, 4600]);
    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(ui).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    expect(ui).toHaveBeenCalledTimes(1);
    expect(ui.mock.calls[0]?.[0]).toHaveLength(2);
  } finally {
    client.dispose();
  }
});
