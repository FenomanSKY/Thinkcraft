/**
 * Project-wide undo/redo (command pattern, see design/HANDOFF.md "Satu riwayat lintas-domain").
 * A command knows how to apply and revert itself against a state snapshot producer.
 * Domains: world, circuit, sketch, assistant, project.
 */
export type HistoryDomain = "project" | "world" | "circuit" | "sketch" | "assistant" | "design";

export interface Command<S> {
  /** Human readable, e.g. "Add wire D9 → Servo". */
  label: string;
  domain: HistoryDomain;
  /** Commands with the same mergeKey committed within MERGE_WINDOW_MS are merged (typing, dragging). */
  mergeKey?: string;
  apply(state: S): S;
  revert(state: S): S;
}

export interface HistoryEntry<S> {
  id: number;
  command: Command<S>;
  at: number;
}

export const MERGE_WINDOW_MS = 800;
export const HISTORY_LIMIT = 200;

export interface HistoryState<S> {
  past: HistoryEntry<S>[];
  future: HistoryEntry<S>[];
  /** Entry id that matches the saved file (for the dirty indicator); 0 = initial state. */
  savedAt: number;
}

export function emptyHistory<S>(): HistoryState<S> {
  return { past: [], future: [], savedAt: 0 };
}

let nextId = 1;

/** Apply a command and record it. Merges with the previous entry when allowed. */
export function commit<S>(state: S, h: HistoryState<S>, command: Command<S>, now = Date.now()): [S, HistoryState<S>] {
  const next = command.apply(state);
  const last = h.past[h.past.length - 1];
  if (
    last &&
    command.mergeKey &&
    last.command.mergeKey === command.mergeKey &&
    now - last.at < MERGE_WINDOW_MS &&
    last.id !== h.savedAt
  ) {
    const first = last.command;
    const merged: Command<S> = {
      ...command,
      apply: (s) => command.apply(first.apply(s)),
      revert: (s) => first.revert(command.revert(s)),
    };
    const past = [...h.past.slice(0, -1), { id: last.id, command: merged, at: now }];
    return [next, { ...h, past, future: [] }];
  }
  const entry: HistoryEntry<S> = { id: nextId++, command, at: now };
  const past = [...h.past, entry].slice(-HISTORY_LIMIT);
  return [next, { ...h, past, future: [] }];
}

export function undo<S>(state: S, h: HistoryState<S>): [S, HistoryState<S>] {
  const entry = h.past[h.past.length - 1];
  if (!entry) return [state, h];
  return [entry.command.revert(state), { ...h, past: h.past.slice(0, -1), future: [entry, ...h.future] }];
}

export function redo<S>(state: S, h: HistoryState<S>): [S, HistoryState<S>] {
  const entry = h.future[0];
  if (!entry) return [state, h];
  return [entry.command.apply(state), { ...h, past: [...h.past, entry], future: h.future.slice(1) }];
}

/** Jump to the state right after `entryId` (0 = before the first entry). */
export function jumpTo<S>(state: S, h: HistoryState<S>, entryId: number): [S, HistoryState<S>] {
  let s = state;
  let cur = h;
  const inPast = entryId === 0 || cur.past.some((e) => e.id === entryId);
  if (inPast) {
    while (cur.past.length && cur.past[cur.past.length - 1]!.id !== entryId) [s, cur] = undo(s, cur);
  } else {
    while (cur.future.length && cur.past[cur.past.length - 1]?.id !== entryId) [s, cur] = redo(s, cur);
  }
  return [s, cur];
}

export function currentId<S>(h: HistoryState<S>): number {
  return h.past[h.past.length - 1]?.id ?? 0;
}

export function isDirty<S>(h: HistoryState<S>): boolean {
  return currentId(h) !== h.savedAt;
}
