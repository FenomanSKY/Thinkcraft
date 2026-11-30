import { BRAND } from "@rakit/shared";
import { useEffect, useState } from "react";
import { projectsApi, type ProjectSummary, type TemplateSummary } from "../api/projects";
import { useStudio } from "../store/store";
import { BrandMark } from "../components/Icon";

/** Projects home (design screen a): templates, recent projects, starter sandbox. */
export function Home() {
  const createProject = useStudio((s) => s.createProject);
  const openProject = useStudio((s) => s.openProject);
  const setUi = useStudio((s) => s.setUi);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([projectsApi.templates(), projectsApi.list()])
      .then(([t, p]) => {
        setTemplates(t);
        setProjects([...p].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))));
      })
      .catch((e) => setError(`Compile server offline: ${String(e)}`));
  }, []);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="home">
      <header className="home-head">
        <BrandMark size={48} />
        <div>
          <h1>{BRAND.name}</h1>
          <p className="muted">Model, wire, code and simulate an Arduino project in one place.</p>
        </div>
      </header>
      {error && <p className="danger" role="alert">{error}</p>}
      <section>
        <h2>Start from a template</h2>
        <div className="cards">
          {templates.map((t) => (
            <button key={t.id} className="card" disabled={busy} onClick={() => act(() => createProject(t.id))}>
              <strong>{t.name}</strong>
              <span className="muted mono">{t.board}</span>
              {t.description && <span className="muted">{t.description}</span>}{/* [Diubah oleh Claude - 2026-11-30] per-template text */}
            </button>
          ))}
          <button className="card" disabled={busy} onClick={() => act(() => createProject("blank", "Untitled"))}>
            <strong>Blank project</strong>
            <span className="muted">An Arduino Uno and an empty sketch.</span>
          </button>
          <button className="card" disabled={busy} onClick={() => setUi({ screen: "workbench" })}>
            <strong>Starter sandbox</strong>
            <span className="muted">Pot, button, LED and servo. Not saved.</span>
          </button>
        </div>
      </section>
      <section>
        <h2>Recent projects</h2>
        {projects.length ? (
          <ul className="recent">
            {projects.map((p) => (
              <li key={p.id}>
                <button className="row" disabled={busy} onClick={() => act(() => openProject(p.id))}>
                  <strong>{p.name}</strong>
                  <span className="muted mono">{p.id}</span>
                  <span className="muted small">{p.updatedAt ? new Date(p.updatedAt).toLocaleString() : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No saved projects yet.</p>
        )}
      </section>
    </div>
  );
}
