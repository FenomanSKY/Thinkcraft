import { useState } from "react";
import { partDef } from "../circuit/catalog";
import { Icon } from "../components/Icon";
import { useStudio } from "../store/store";
import { selectWorldObjects } from "./Library";

const FIRST = 3;
const NO_BINDINGS: never[] = [];

/** Bindings strip (design screen b): part ↔ 3D object pairs under the viewports. Click a card to edit it. */
export function BindingsStrip() {
  const bindings = useStudio((s) => s.doc.file?.bindings) ?? NO_BINDINGS;
  const objects = useStudio((s) => s.doc.scene.objects);
  const parts = useStudio((s) => s.doc.parts);
  const view = useStudio((s) => s.ui.view);
  const setUi = useStudio((s) => s.setUi);
  const [all, setAll] = useState(false);
  if (!bindings.length) return null;

  const shown = all ? bindings : bindings.slice(0, FIRST);
  const open = (objectId: string) => {
    setUi({ historyOpen: false, assistantOpen: false, inspectorOpen: true, ...(view === "circuit" ? { view: "split" as const } : {}) });
    selectWorldObjects([objectId]);
  };

  return (
    <section className={all ? "bindings-strip all" : "bindings-strip"} aria-label="Bindings">
      <div className="strip-head">
        <Icon name="link" />
        <b>Bindings</b>
        <span className="linked">{bindings.length} linked</span>
        <span className="spacer" />
        {bindings.length > FIRST && (
          <button className="link" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show less" : `Manage (${bindings.length})`} <Icon name="arrow" size={14} />
          </button>
        )}
      </div>
      <div className="strip-cards">
        {shown.map((b, i) => {
          const obj = objects.find((o) => o.id === b.objectId);
          const part = parts.find((p) => p.id === b.partId);
          const pin = part ? Object.values(part.pins ?? {})[0] : undefined;
          const def = part ? partDef(part.kind) : undefined;
          return (
            <button key={`${b.partId}-${b.objectId}-${b.mapping}`} className="binding-card" title={`${b.partId} → ${obj?.name ?? b.objectId} (${b.mapping})`}
              onClick={() => open(b.objectId)}>
              <span className="num mono">{String(i + 1).padStart(2, "0")}</span>
              <span className="txt">
                <b>{obj?.name ?? b.objectId}</b>
                <span className="mono">{def?.label ?? b.partId}{pin ? ` · ${pin}` : ""}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
