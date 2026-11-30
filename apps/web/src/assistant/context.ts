// [Diubah oleh Codex - 2026-11-30] Sertakan parameter baku dan petunjuk 3D pada katalog asisten.
// What the browser shares with the agent for one request (only what the user ticked).
import type { AssistantAskRequest, AssistantContext, AssistantProposal, AssistantProviderId, AssistantProviderInfo, AssistantSessionState } from "@rakit/shared";
import { PART_DEFS } from "../circuit/catalog";
import { bindingOptions } from "../world/bindingCatalog";
import type { ProjectDoc } from "../store/store";
import { fileOf } from "../project/ops";

export type Include = AssistantContext["include"];

// [Diubah oleh Codex - 2026-11-29] Simpan preferensi pilihan Assistant di browser.
interface AssistantPreferences {
  provider: AssistantProviderId | null;
  models: Partial<Record<AssistantProviderId, string>>;
}

const PREFERENCES_KEY = "rakit.assistant.v1";
const PROVIDER_IDS: AssistantProviderId[] = ["claude", "codex", "antigravity", "mock"];

export function loadAssistantPreferences(): AssistantPreferences {
  const defaults: AssistantPreferences = { provider: null, models: {} };
  try {
    const data = JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? "null");
    const provider = PROVIDER_IDS.find((id) => id === data?.provider) ?? null;
    const models = defaults.models;
    for (const id of PROVIDER_IDS) {
      const model = data?.models?.[id];
      if (typeof model === "string") models[id] = model;
    }
    return { provider, models };
  } catch {
    return defaults;
  }
}

export function saveAssistantPreferences(prefs: AssistantPreferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ provider: prefs.provider, models: prefs.models }));
  } catch {
    // Storage can be disabled or full.
  }
}

export function selectedAssistantModel(provider: AssistantProviderInfo | undefined, models: AssistantPreferences["models"]): string | undefined {
  if (!provider) return;
  const saved = models[provider.id];
  return provider.models?.some((model) => model.id === saved) ? saved : provider.defaultModel;
}

export function buildContext(
  doc: ProjectDoc,
  opts: { include: Include; serial: string; diagnostics?: AssistantContext["diagnostics"]; history: AssistantContext["history"] },
): AssistantContext {
  const f = fileOf(doc);
  const ctx: AssistantContext = { projectName: doc.name, include: opts.include, history: opts.history };
  if (opts.include.code) {
    ctx.sketch = doc.sketch;
    if (opts.diagnostics?.length) ctx.diagnostics = opts.diagnostics.slice(0, 20);
  }
  if (opts.include.circuit || opts.include.scene) {
    ctx.parts = doc.parts;
    ctx.catalog = PART_DEFS.filter((d) => d.supported).map((d) => ({
      kind: d.kind,
      label: d.label,
      pins: d.pins.map((p) => `${p.name}:${p.type}${p.required ? "*" : ""}`),
      bindings: bindingOptions(d.kind).map((o) => [
        o.mapping, o.direction === "read" ? "object → part" : "part → object", o.label, o.hint,
        o.params && "Default params " + JSON.stringify(o.params),
      ].filter(Boolean).join(" · ")),
    }));
  }
  if (opts.include.scene) {
    ctx.bindings = f.bindings;
    ctx.scene = doc.scene.objects.map((o) => ({
      id: o.id,
      name: o.name,
      kind: o.kind === "shape" ? o.shape : o.kind,
      position: o.transform.position,
      rotationDeg: o.transform.rotationDeg,
      dimensions: o.dimensions,
      color: o.color,
      role: o.role,
      physics: o.physics,
      ...(o.joint ? { joint: o.joint } : {}),
      ...(o.meta && Object.keys(o.meta).length ? { meta: o.meta } : {}),
    }));
  }
  if (opts.include.serial && opts.serial) ctx.serialTail = opts.serial.slice(-4000);
  return ctx;
}

const BASE = "/api/assistant";

async function json<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { message?: string }).message ?? `Server answered ${res.status}`);
  return data as T;
}

export const assistantApi = {
  providers: async () => (await json<{ providers: AssistantProviderInfo[] }>(await fetch(`${BASE}/providers`))).providers,
  start: async (req: AssistantAskRequest) =>
    json<AssistantSessionState>(await fetch(`${BASE}/sessions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) })),
  get: async (id: string) => json<AssistantSessionState>(await fetch(`${BASE}/sessions/${id}`)),
  cancel: async (id: string) => json<AssistantSessionState>(await fetch(`${BASE}/sessions/${id}/cancel`, { method: "POST" })),
};

export type CardStatus = "pending" | "applied" | "rejected";
export interface ProposalCard {
  key: string;
  proposal: AssistantProposal;
  status: CardStatus;
  /** History entry created by Apply (for the card's Undo). */
  entryId?: number;
  problems?: string[];
}
export interface ChatItem {
  role: "user" | "assistant" | "error";
  text: string;
  /** Cards belong to the assistant message that produced them. */
  cards?: ProposalCard[];
  activity?: string[];
}
