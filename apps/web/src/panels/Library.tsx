import { useEffect, useMemo, useRef, useState } from "react";
import { PART_DEFS } from "../circuit/catalog";
import { useStudio } from "../store/store";
import { Icon, PartThumb, ShapeThumb } from "../components/Icon";
import { worldBus } from "../world/bus";
import { ENGINEERING_SHAPE_KINDS, PARAMETRIC_SHAPE_KINDS, SHAPE_DISPLAY_NAMES, type ObjectRole, type ParametricShapeKind } from "@rakit/world3d";

// [Diubah oleh Gemini - 2026-12-07] Tambah grup "Passive" di Library komponen rangkaian.
const GROUPS = ["Passive", "Actuators", "Sensors & input", "Displays"] as const;
/** Short names as in the design library; the full label stays in the tooltip. */
const SHORT: Record<string, string> = { tcs3200: "TCS3200", "hc-sr04": "HC-SR04", fsr: "FSR", "hx711-load-cell": "Load cell + HX711" };

/** Library (design screen b): components to add, or the scene's objects; import at the bottom. */
export function Library() {
  const [tab, setTab] = useState<"components" | "objects">("components");
  const setUi = useStudio((s) => s.setUi);
  return (
    <aside className="library" aria-label="Component library">
      <div className="panel-head">
        <Icon name="layers" />
        <h2>Library</h2>
        <span className="spacer" />
        <button className="icon-btn ghost" title="Hide library" aria-label="Hide library" onClick={() => setUi({ libraryOpen: false })}>
          <Icon name="panel" />
        </button>
      </div>
      <div className="lib-tabs" role="tablist" aria-label="Library content">
        <button role="tab" aria-selected={tab === "components"} className={tab === "components" ? "on" : ""} onClick={() => setTab("components")}>Components</button>
        <button role="tab" aria-selected={tab === "objects"} className={tab === "objects" ? "on" : ""} onClick={() => setTab("objects")}>Objects</button>
      </div>
      <div className="lib-scroll">{tab === "components" ? <Components /> : <Objects />}</div>
      <div className="lib-foot">
        <button className="btn wide" onClick={() => { setUi({ view: "design" }); requestAnimationFrame(() => worldBus.emit({ type: "import" })); }}>
          <Icon name="upload" /> Import model
        </button>
      </div>
    </aside>
  );
}

function Components() {
  const [q, setQ] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const search = useRef<HTMLInputElement>(null);
  const view = useStudio((s) => s.ui.view);
  const setUi = useStudio((s) => s.setUi);
  const addPart = useStudio((s) => s.addPart);

  // "/" focuses the search box (unless the user is typing somewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || t.closest("input, textarea, select, [contenteditable], .monaco-editor, .blocks-ws")) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const needle = q.trim().toLowerCase();
  const match = (label: string) => !needle || label.toLowerCase().includes(needle);
  const groups = useMemo(
    () => GROUPS.map((g) => ({ g, defs: PART_DEFS.filter((d) => d.group === g && match(d.label)) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [needle],
  );
  const showBoard = match("Arduino Uno");
  const empty = !showBoard && groups.every((x) => !x.defs.length);

  return (
    <>
      <label className="search">
        <Icon name="search" />
        <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parts" aria-label="Search parts"
          onKeyDown={(e) => e.key === "Escape" && (setQ(""), e.currentTarget.blur())} />
        <kbd>/</kbd>
      </label>
      {showBoard && (
        <Group title="Controllers" closed={!!closed.Controllers} toggle={() => setClosed({ ...closed, Controllers: !closed.Controllers })}>
          <li><div className="lib-item fixed" title="The board of this project"><PartThumb kind="uno" /><span>Arduino Uno</span></div></li>
        </Group>
      )}
      {groups.filter((x) => x.defs.length).map(({ g, defs }) => (
        <Group key={g} title={g} closed={!!closed[g] && !needle} toggle={() => setClosed({ ...closed, [g]: !closed[g] })}>
          {defs.map((d) => (
            <li key={d.kind}>
              <button className="lib-item" disabled={!d.supported} title={d.supported ? `Add ${d.label} to the circuit` : `${d.label}: not simulated yet`}
                onClick={() => {
                  addPart(d.kind);
                  if (view === "world" || view === "design") setUi({ view: "circuit" });
                }}>
                <PartThumb kind={d.kind} />
                <span>{SHORT[d.kind] ?? d.label}</span>
                <span className="add" aria-hidden>{d.supported ? <Icon name="plus" size={14} /> : "soon"}</span>
              </button>
            </li>
          ))}
        </Group>
      ))}
      {empty && <p className="muted small pad">No parts match “{q}”.</p>}
    </>
  );
}

function Group({ title, closed, toggle, children }: { title: string; closed: boolean; toggle: () => void; children: React.ReactNode }) {
  return (
    <section className="lib-group">
      <button className="lib-group-head" aria-expanded={!closed} onClick={toggle}>
        <Icon name="chevron" size={12} className={closed ? "" : "rot-cw"} /> {title}
      </button>
      {!closed && <ul>{children}</ul>}
    </section>
  );
}

// [Diubah oleh Codex - 2026-11-29] Objek teknik conveyor memakai thumbnail loop sabuk dari mesh parametrik.
export const SHAPE_DRAG_TYPE = "application/x-rakit-shape";
export const shapePalette = new EventTarget();

const shapeSections: { title: string; kinds: readonly ParametricShapeKind[]; role?: ObjectRole }[] = [
  { title: "Basic", kinds: PARAMETRIC_SHAPE_KINDS.filter((kind) => kind !== "conveyor" && !ENGINEERING_SHAPE_KINDS.includes(kind)) },
  { title: "Holes", kinds: ["box", "cylinder"], role: "hole" },
  { title: "Engineering", kinds: [...ENGINEERING_SHAPE_KINDS, "conveyor"] },
];

export type PaletteShape = { kind: ParametricShapeKind; role: ObjectRole };

function ShapePalette({ disabled, add }: { disabled: boolean; add: (shape: PaletteShape) => void }) {
  return (
    <section className="lib-shapes" aria-label="Shapes">
      <h3>Shapes</h3>
      {shapeSections.map(({ title, kinds, role = "solid" }) => (
        <div key={title} className="lib-shape-section">
          <h4>{title}</h4>
          <div className="lib-shape-grid">
            {kinds.map((kind) => {
              const label = SHAPE_DISPLAY_NAMES[kind] + (role === "hole" ? " hole" : "");
              const title = kind === "conveyor" ? "Belt conveyor: pulleys, idlers and a closed-loop belt" : label;
              return (
                <button
                  key={kind}
                  className={kind === "conveyor" ? "lib-assembly" : "lib-shape"}
                  type="button"
                  title={disabled ? "Stop the simulation to edit" : title}
                  disabled={disabled}
                  draggable={!disabled}
                  onClick={() => add({ kind, role })}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "copy";
                    e.dataTransfer.setData(SHAPE_DRAG_TYPE, JSON.stringify({ kind, role }));
                  }}
                >
                  <ShapeThumb kind={kind} hole={role === "hole"} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

function Objects() {
  const objects = useStudio((s) => s.doc.scene.objects);
  const selection = useStudio((s) => s.worldSelection);
  const view = useStudio((s) => s.ui.view);
  const setUi = useStudio((s) => s.setUi);
  const editingDisabled = useStudio((s) => s.sim.state === "running" || s.sim.state === "paused");
  return (
    <>
    <ShapePalette disabled={editingDisabled} add={(shape) => {
      if (view === "circuit") {
        setUi({ view: "split" });
        requestAnimationFrame(() => shapePalette.dispatchEvent(new CustomEvent("add", { detail: shape })));
      } else {
        shapePalette.dispatchEvent(new CustomEvent("add", { detail: shape }));
      }
    }} />
    <h3 className="lib-object-title">Scene objects</h3>
    {objects.length === 0 && <p className="muted small pad">No 3D objects yet.</p>}
    <ul className="obj-list">
      {objects.map((o) => (
        <li key={o.id}>
          <button className={selection.includes(o.id) ? "lib-item on" : "lib-item"} onClick={(e) => {
            if (view === "circuit") setUi({ view: "split" });
            selectWorldObjects(e.shiftKey ? (selection.includes(o.id) ? selection.filter((id) => id !== o.id) : [...selection, o.id]) : [o.id]);
          }}>
            <Icon name={o.role === "hole" ? "minus" : "cube"} />
            <span className={o.hidden ? "muted" : ""}>{o.name}</span>
            {o.locked && <Icon name="key" size={12} className="muted" />}
          </button>
        </li>
      ))}
    </ul>
    </>
  );
}

/** Select objects in the mounted 3D view (or directly in the store when no 3D view is mounted yet). */
export function selectWorldObjects(ids: string[]) {
  useStudio.getState().setWorldSelection(ids);
  // [Diubah oleh Claude - 2026-11-29] The world select runs one frame later (the view may still be mounting). Skip it
  // when the selection changed in that frame (e.g. Ctrl+D selected the copy), or it would restore the stale selection.
  requestAnimationFrame(() => {
    const now = useStudio.getState().worldSelection;
    if (now.length !== ids.length || now.some((id, i) => id !== ids[i])) return;
    worldBus.emit({ type: "select", ids });
  });
}
