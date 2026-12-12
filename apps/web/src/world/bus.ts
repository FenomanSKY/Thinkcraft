// [Diubah oleh Gemini - 2026-12-07] Tambah request dropToSurface, magnetSnap, selectCable, autoWireCables, dan startCableTool pada worldBus.
import type { MagnetSnapMode } from "@rakit/world3d";

/** Tiny event bus so panels outside the 3D view (library, bindings strip, inspector) can drive the mounted world. */
export type WorldRequest =
  | { type: "select"; ids: string[] }
  | { type: "import" }
  | { type: "dropToSurface"; ids?: string[] }
  | { type: "magnetSnap"; ids: string[]; mode: MagnetSnapMode }
  | { type: "selectCable"; id: string | null }
  | { type: "autoWireCables" }
  | { type: "startCableTool" };

const listeners = new Set<(r: WorldRequest) => void>();

export const worldBus = {
  emit(r: WorldRequest) {
    listeners.forEach((l) => l(r));
  },
  on(l: (r: WorldRequest) => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
