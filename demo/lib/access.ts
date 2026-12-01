import type { Role } from "./role";
import type { Project, Task } from "./mock";

export function canSeeProjectFinancials(role: Role): boolean {
  return role !== "Developer";
}

export function canSeeProjectAudit(role: Role): boolean {
  return role === "Admin" || role === "Lead" || role === "Coordinator";
}

export function canExportData(role: Role): boolean {
  return role !== "Developer";
}

export function canSeeRemarkAuthor(role: Role, isAssignee: boolean): boolean {
  return (
    role === "Admin" ||
    role === "Lead" ||
    role === "Coordinator" ||
    isAssignee
  );
}

const ALLOWED: Record<Role, string[]> = {
  Admin: [
    "/dashboard",
    "/analytics",
    "/projects",
    "/sprints",
    "/resources",
    "/engagement",
    "/performance",
    "/clients",
    "/users",
    "/audit",
    "/leaves",
    "/settings",
    "/team-map",
    "/profile",
    "/calendar",
    "/notifications",
  ],
  Lead: [
    "/my-day",
    "/my-tasks",
    "/projects",
    "/sprints",
    "/resources",
    "/engagement",
    "/performance",
    "/leaves",
    "/team-map",
    "/profile",
    "/calendar",
    "/notifications",
    "/team",
  ],
  Coordinator: [
    "/my-day",
    "/my-tasks",
    "/projects",
    "/sprints",
    "/resources",
    "/engagement",
    // No /performance: a Co-ordinator sees only their own review.
    "/my-performance",
    "/leaves",
    "/team-map",
    "/profile",
    "/calendar",
    "/notifications",
    "/team",
  ],
  // HR = Co-ordinator access, plus Users (onboarding people) and report
  // downloads — both gated server-side. AppShell checks this list with
  // the account's real role.
  HR: [
    "/my-day",
    "/my-tasks",
    "/projects",
    "/sprints",
    "/resources",
    "/engagement",
    "/performance",
    "/my-performance",
    "/users",
    "/leaves",
    "/team-map",
    "/profile",
    "/calendar",
    "/notifications",
    "/team",
  ],
  BusinessDeveloper: [
    "/projects",
    "/clients",
    "/leaves",
    "/team-map",
    "/profile",
    "/calendar",
    "/notifications",
  ],
  Developer: [
    "/my-day",
    "/my-tasks",
    "/my-performance",
    "/projects",
    "/sprints",
    "/leaves",
    "/team-map",
    "/profile",
    "/calendar",
    "/notifications",
  ],
};

export function canAccess(role: Role, pathname: string): boolean {
  const rules = ALLOWED[role];
  return rules.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
  );
}

export function visibleProjects(
  role: Role,
  allProjects: Project[],
  allTasks: Task[],
  me: string,
): Project[] {
  // Admin: full visibility. Everyone else: only projects they're assigned
  // to (any of the four per-project roles) or where they have a task.
  if (role === "Admin") return allProjects;

  // Coordinators: only the projects they coordinate or lead (mirrors the
  // server-side rule in lib/server-access.ts visibleProjectIds).
  if (role === "Coordinator") {
    return allProjects.filter(
      (p) => p.coordinators.includes(me) || p.leads.includes(me),
    );
  }

  const fromTasks = new Set(
    allTasks
      .filter((t) => t.assignees.includes(me))
      .map((t) => t.projectId),
  );
  return allProjects.filter(
    (p) =>
      p.leads.includes(me) ||
      p.coordinators.includes(me) ||
      p.developers.includes(me) ||
      p.bds.includes(me) ||
      fromTasks.has(p.id),
  );
}

/** Ids of the projects `me` runs — designated Lead or Co-ordinator on the
 *  roster. Every task on them is their business without being assigned
 *  (assignment is for the people doing the work), so My Tasks lists them
 *  alongside anything they're on. Mirrors ledProjectIds on the server. */
export function projectsRunBy(projects: Project[], me: string): Set<number> {
  return new Set(
    projects
      .filter((p) => p.leads.includes(me) || p.coordinators.includes(me))
      .map((p) => p.id),
  );
}

export function canAccessProject(
  role: Role,
  projectId: number,
  allProjects: Project[],
  allTasks: Task[],
  me: string,
): boolean {
  return visibleProjects(role, allProjects, allTasks, me).some(
    (p) => p.id === projectId,
  );
}
