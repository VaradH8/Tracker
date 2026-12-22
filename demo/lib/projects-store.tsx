"use client";

import { deleteRequest, scheduleUndoableDelete } from "./undo-delete";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Client, Project } from "./mock";
import { useAccounts } from "./account-store";

type CreateProjectInput = {
  name: string;
  clientId: number;
  status?: string;
  leads?: string[];
  coordinators?: string[];
  developers?: string[];
  bds?: string[];
  startDate?: string;
  targetDate?: string;
  budgetHours?: number;
  description?: string;
  health?: string;
};

type ProjectRolePatch = {
  leads?: string[];
  coordinators?: string[];
  developers?: string[];
  bds?: string[];
};

/** Names of everyone on a project's roster, whatever their role there.
 *  This is who a task on the project may be given to; the server enforces
 *  the same rule (assigneesOutsideProject). */
export function projectRosterNames(project: Project | undefined): string[] {
  if (!project) return [];
  return Array.from(
    new Set([
      ...(project.leads ?? []),
      ...(project.coordinators ?? []),
      ...(project.developers ?? []),
      ...(project.bds ?? []),
    ]),
  );
}

export type ProjectMemberRole = "Lead" | "Coordinator" | "Developer" | "BD";

type CreateClientInput = {
  name: string;
  industry?: string;
  primaryContact?: string;
  email?: string;
};

type Ctx = {
  projects: Project[];
  clients: Client[];
  hydrated: boolean;
  projectById: (id: number) => Project | undefined;
  clientById: (id: number) => Client | undefined;
  refresh: () => Promise<void>;
  createProject: (
    input: CreateProjectInput,
  ) => Promise<{ ok: true; project: Project } | { ok: false; error: string }>;
  updateProject: (
    id: number,
    patch: Partial<{
      name: string;
      status: string;
      startDate: string;
      targetDate: string;
      budgetHours: number;
      loggedHours: number;
      progress: number;
      health: string;
      description: string | null;
    }> &
      ProjectRolePatch,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  deleteProject: (id: number) => Promise<{ ok: boolean; error?: string }>;
  /** Take the project off screen now and delete it after the undo window
   *  (lib/undo-delete.ts). `onFailed` runs if the server refuses — the
   *  project is put back first. */
  deleteProjectWithUndo: (
    id: number,
    onFailed?: (error: string) => void,
  ) => { undo: () => void };
  toggleProjectMember: (
    id: number,
    name: string,
    role: ProjectMemberRole,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  updateClient: (
    id: number,
    patch: Partial<{
      name: string;
      industry: string;
      primaryContact: string;
      email: string;
    }>,
  ) => Promise<void>;
  createClient: (
    input: CreateClientInput,
  ) => Promise<{ ok: true; client: Client } | { ok: false; error: string }>;
  deleteClient: (id: number) => Promise<{ ok: boolean; error?: string }>;
};

const ProjectsCtx = createContext<Ctx | null>(null);

export function ProjectsProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [pRes, cRes] = await Promise.all([
        fetch("/api/projects", { cache: "no-store" }),
        fetch("/api/clients", { cache: "no-store" }),
      ]);
      if (pRes.ok) {
        const body = (await pRes.json()) as { projects: Project[] };
        setProjects(body.projects ?? []);
      } else {
        setProjects([]);
      }
      if (cRes.ok) {
        const body = (await cRes.json()) as { clients: Client[] };
        setClients(body.clients ?? []);
      } else {
        setClients([]);
      }
    } catch {
      /* ignore — network blip */
    }
  }, []);

  // Re-pull whenever the signed-in user changes. This provider mounts on
  // the login page, before there is a session, so a fetch-once-on-mount
  // got a 401, kept an empty list and never tried again — sign-in
  // navigates client-side, so the only way to see projects was a browser
  // reload. Keyed on the user id, it also swaps the list when one person
  // signs out and another signs in.
  const { current, hydrated: accountsHydrated } = useAccounts();
  const userId = current?.id ?? null;
  useEffect(() => {
    if (!accountsHydrated) return;
    if (!userId) {
      setProjects([]);
      setClients([]);
      setHydrated(true);
      return;
    }
    void refresh().finally(() => setHydrated(true));
  }, [accountsHydrated, userId, refresh]);

  const createProject = useCallback(
    async (input: CreateProjectInput) => {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return {
          ok: false as const,
          error: body.error ?? "Couldn't create project.",
        };
      }
      const body = (await res.json()) as { project: Project };
      setProjects((prev) => [body.project, ...prev]);
      return { ok: true as const, project: body.project };
    },
    [],
  );

  const updateProject = useCallback(
    async (
      id: number,
      patch: Partial<{
        name: string;
        status: string;
        startDate: string;
        targetDate: string;
        budgetHours: number;
        loggedHours: number;
        progress: number;
        health: string;
        description: string | null;
      }> &
        ProjectRolePatch,
    ) => {
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return {
          ok: false as const,
          error: body.error ?? "Couldn't save the project.",
        };
      }
      const body = await res.json().catch(() => ({}));
      if (body.project) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === id ? (body.project as Project) : p,
          ),
        );
      }
      return { ok: true as const };
    },
    [],
  );

  const deleteProject = useCallback(async (id: number) => {
    const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { ok: false, error: body.error ?? "Couldn't delete project." };
    }
    setProjects((prev) => prev.filter((p) => p.id !== id));
    return { ok: true };
  }, []);

  const deleteProjectWithUndo = useCallback(
    (id: number, onFailed?: (error: string) => void) => {
      let removed: { project: Project; index: number } | null = null;
      setProjects((prev) => {
        const index = prev.findIndex((p) => p.id === id);
        if (index >= 0) removed = { project: prev[index], index };
        return prev.filter((p) => p.id !== id);
      });
      return scheduleUndoableDelete(`project:${id}`, {
        commit: (keepalive) =>
          deleteRequest(`/api/projects/${id}`, keepalive, "Couldn't delete project."),
        restore: () => {
          const r = removed as { project: Project; index: number } | null;
          if (!r) return;
          setProjects((prev) => {
            if (prev.some((p) => p.id === id)) return prev;
            const next = [...prev];
            next.splice(Math.min(r.index, next.length), 0, r.project);
            return next;
          });
        },
        onFailed,
      });
    },
    [],
  );

  const toggleProjectMember = useCallback(
    async (id: number, name: string, role: ProjectMemberRole) => {
      const res = await fetch(`/api/projects/${id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, role, action: "toggle" }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return {
          ok: false as const,
          error: body.error ?? "Couldn't update the team roster.",
        };
      }
      const body = await res.json().catch(() => ({}));
      if (body.project) {
        setProjects((prev) =>
          prev.map((p) => (p.id === id ? (body.project as Project) : p)),
        );
      }
      return { ok: true as const };
    },
    [],
  );

  const updateClient = useCallback(
    async (
      id: number,
      patch: Partial<{
        name: string;
        industry: string;
        primaryContact: string;
        email: string;
      }>,
    ) => {
      const res = await fetch(`/api/clients/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) return;
      const body = await res.json().catch(() => ({}));
      if (body.client) {
        setClients((prev) =>
          prev.map((c) => (c.id === id ? (body.client as Client) : c)),
        );
      }
    },
    [],
  );

  const deleteClient = useCallback(async (id: number) => {
    const res = await fetch(`/api/clients/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { ok: false, error: body.error ?? "Couldn't delete client." };
    }
    setClients((prev) => prev.filter((c) => c.id !== id));
    return { ok: true };
  }, []);

  const createClient = useCallback(
    async (input: CreateClientInput) => {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return {
          ok: false as const,
          error: body.error ?? "Couldn't create client.",
        };
      }
      const body = (await res.json()) as { client: Client };
      setClients((prev) =>
        [...prev, body.client].sort((a, b) => a.name.localeCompare(b.name)),
      );
      return { ok: true as const, client: body.client };
    },
    [],
  );

  const projectById = useCallback(
    (id: number) => projects.find((p) => p.id === id),
    [projects],
  );
  const clientById = useCallback(
    (id: number) => clients.find((c) => c.id === id),
    [clients],
  );

  return (
    <ProjectsCtx.Provider
      value={{
        projects,
        clients,
        hydrated,
        projectById,
        clientById,
        refresh,
        createProject,
        updateProject,
        deleteProject,
        deleteProjectWithUndo,
        toggleProjectMember,
        createClient,
        updateClient,
        deleteClient,
      }}
    >
      {children}
    </ProjectsCtx.Provider>
  );
}

export function useProjects(): Ctx {
  const c = useContext(ProjectsCtx);
  if (!c) throw new Error("useProjects must be used within ProjectsProvider");
  return c;
}
