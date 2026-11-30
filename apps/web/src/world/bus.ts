/** Tiny event bus so panels outside the 3D view (library, bindings strip) can drive the mounted world. */
export type WorldRequest = { type: "select"; ids: string[] } | { type: "import" };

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
