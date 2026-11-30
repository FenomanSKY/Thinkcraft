import type { ProjectFile } from "@rakit/shared";

export interface ProjectSummary {
  id: string;
  name: string;
  board?: string;
  updatedAt?: string;
}
export interface TemplateSummary {
  id: string;
  name: string;
  board?: string;
  description?: string; // [Diubah oleh Claude - 2026-11-30]
}
export interface LoadedProject {
  id: string;
  project: ProjectFile;
  sketch: string;
  scene: unknown;
  updatedAt?: string;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      msg = body.error ?? body.message ?? msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const projectsApi = {
  async list(): Promise<ProjectSummary[]> {
    return (await json<{ projects: ProjectSummary[] }>(await fetch("/api/projects"))).projects;
  },
  async templates(): Promise<TemplateSummary[]> {
    return (await json<{ templates: TemplateSummary[] }>(await fetch("/api/templates"))).templates;
  },
  async create(template: string, name?: string): Promise<LoadedProject> {
    return json<LoadedProject>(
      await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template, name }),
      }),
    );
  },
  async load(id: string): Promise<LoadedProject> {
    return json<LoadedProject>(await fetch(`/api/projects/${encodeURIComponent(id)}`));
  },
  async save(id: string, project: ProjectFile, sketch: string, scene: unknown): Promise<void> {
    await json<unknown>(
      await fetch(`/api/projects/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project, sketch, scene }),
      }),
    );
  },
};
