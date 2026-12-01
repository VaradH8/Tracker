import { NextResponse } from "next/server";
import { getCurrentUser, type SessionUser } from "./auth";
import { prisma } from "./db";
import { refreshShortNames } from "./server-names";

export type { SessionUser } from "./auth";

export async function requireUser(): Promise<SessionUser | NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Every route serializes people by shortName(); make sure it knows who
  // shares a first name before any of that happens.
  await refreshShortNames();
  return user;
}

export function requireRole(
  user: SessionUser,
  allowed: SessionUser["role"][],
): NextResponse | null {
  if (!allowed.includes(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}

export function canEditTasks(role: SessionUser["role"]): boolean {
  // Lead is a senior tech lead with Coord-level task authority across
  // projects they're on.
  return role === "Admin" || role === "Lead" || role === "Coordinator";
}

export function canManageUsers(role: SessionUser["role"]): boolean {
  return role === "Admin";
}

/** The Users page (/users): Admin, and HR — who onboard people. Admin
 *  keeps the rest of canManageUsers (settings, backups, clients…); HR only
 *  gets the people list, within the limits of staffChangeRefusal. */
export function canManageStaff(user: SessionUser): boolean {
  return user.role === "Admin" || user.primaryRole === "HR";
}

/** Why a staff manager may NOT make this change, or null if they may.
 *  Admins may do anything. HR may not touch Admin accounts, hand out the
 *  Admin role, or change their own role — so HR can't widen anyone's
 *  access past their own, including their own. */
export function staffChangeRefusal(
  actor: SessionUser,
  target: { id: string; primaryRole: string; isAdmin: boolean } | null,
  newRole?: string,
): string | null {
  if (actor.role === "Admin") return null;
  if (target && (target.isAdmin || target.primaryRole === "Admin")) {
    return "Only an Admin can change an Admin's account.";
  }
  if (newRole === "Admin") return "Only an Admin can make someone an Admin.";
  if (target && newRole !== undefined && target.id === actor.id) {
    return "You can't change your own role.";
  }
  return null;
}

/** Per-person hour *totals* on Resources. Oversight roles see every
 *  person's totals — otherwise anyone working outside the viewer's own
 *  projects reads as 0h, because time entries are project-scoped (see
 *  {@link visibleProjectIds}). Only totals are shared: no task, project
 *  or note leaves the server through this. */
export function canSeeTeamHours(role: SessionUser["role"]): boolean {
  return role === "Admin" || role === "Lead" || role === "Coordinator";
}

/** Resource Engagement & Project Forecast (/engagement): who is on what
 *  across every project, who is free, and what-if staffing for upcoming
 *  work. A planning tool, so it stays with the oversight roles — the same
 *  ones that see team hours. Mirrored client-side in lib/access.ts. */
export function canSeeEngagement(role: SessionUser["role"]): boolean {
  return role === "Admin" || role === "Lead" || role === "Coordinator";
}

/** Reporting Managers are Admins and Leads. Each employee can have their
 *  own (User.reportingManagerId), set from Users → Edit user or
 *  Performance → Edit details. That person rates and comments on their
 *  reviews and receives their "Send to: Reporting Manager" comments. An
 *  employee with none assigned falls back to every Admin and Lead. */
export const REPORTING_MANAGER_ROLES = ["Admin", "Lead"] as const;

export function canBeReportingManager(u: {
  primaryRole: string;
  isAdmin: boolean;
  isActive: boolean;
}): boolean {
  return (
    u.isActive &&
    (u.isAdmin || (REPORTING_MANAGER_ROLES as readonly string[]).includes(u.primaryRole))
  );
}

/** Admins head the organisation. An Admin may still report to another
 *  Admin (e.g. a director to the CEO), but never to a Lead. */
export function isAdminAccount(u: { primaryRole: string; isAdmin: boolean }): boolean {
  return u.isAdmin || u.primaryRole === "Admin";
}

/** Why `managerId` can't be `employeeId`'s Reporting Manager, or null if
 *  it can. Empty / null means "none" and is always fine. An Admin may only
 *  report to another Admin. `asRole` is the employee's role when it is set
 *  in the same request, or for an account that doesn't exist yet. */
export async function reportingManagerProblem(
  managerId: string | null | undefined,
  employeeId: string | null,
  asRole?: string,
): Promise<string | null> {
  if (!managerId) return null;
  if (employeeId && managerId === employeeId) return "A person can't be their own Reporting Manager.";
  const manager = await prisma.user.findUnique({
    where: { id: managerId },
    select: { primaryRole: true, isAdmin: true, isActive: true },
  });
  if (!manager || !canBeReportingManager(manager)) return "Reporting Manager must be an active Admin or Lead.";
  const adminOnly = "An Admin can only report to another Admin.";
  if (!employeeId && asRole === "Admin" && !isAdminAccount(manager)) return adminOnly;
  if (employeeId) {
    const employee = await prisma.user.findUnique({
      where: { id: employeeId },
      select: { primaryRole: true, isAdmin: true },
    });
    const employeeIsAdmin = asRole !== undefined ? asRole === "Admin" : !!employee && isAdminAccount(employee);
    if (employeeIsAdmin && !isAdminAccount(manager)) return adminOnly;
    // No loops: walk up from the proposed manager; if the employee is on
    // the way, the manager sits in the employee's own subtree.
    const seen = new Set<string>([managerId]);
    let cursor: string | null | undefined = (
      await prisma.user.findUnique({ where: { id: managerId }, select: { reportingManagerId: true } })
    )?.reportingManagerId;
    while (cursor && !seen.has(cursor)) {
      if (cursor === employeeId) return "That would make a loop: they already sit above that manager in the reporting line.";
      seen.add(cursor);
      cursor = (await prisma.user.findUnique({ where: { id: cursor }, select: { reportingManagerId: true } }))
        ?.reportingManagerId;
    }
  }
  return null;
}

/** Prisma `where` for the active Reporting Managers (Admins and Leads). */
export const reportingManagersWhere = {
  isActive: true,
  OR: [{ primaryRole: { in: [...REPORTING_MANAGER_ROLES] } }, { isAdmin: true }],
};

export function isReportingManager(role: SessionUser["role"]): boolean {
  return role === "Admin" || role === "Lead";
}

/** Performance reviews (/performance): the generated Monthly / Yearly
 *  reports. The Reporting Managers (Admin, Lead) and HR. Checks HR by the
 *  account's *real* role — a plain Co-ordinator only gets My Performance.
 *  A Lead is further limited to their own team (see canSeeReviewOf).
 *  Mirrored client-side in lib/access.ts. */
export function canSeePerformance(user: SessionUser): boolean {
  return user.role === "Admin" || user.role === "Lead" || user.primaryRole === "HR";
}

/** Whose review this viewer may open: a Lead only their own team — the
 *  people who report to them; Admin and HR anyone. */
export function canSeeReviewOf(
  user: SessionUser,
  employee: { reportingManagerId: string | null },
): boolean {
  if (user.role !== "Lead") return canSeePerformance(user);
  return employee.reportingManagerId === user.id;
}

/** My Performance (/my-performance): Developers and Co-ordinators view
 *  their own review and fill in their self-rating and self-assessment.
 *  HR resolves to Coordinator, so HR staff get it too. Mirrored
 *  client-side in lib/access.ts. */
export function canSelfReview(role: SessionUser["role"]): boolean {
  return role === "Developer" || role === "Coordinator";
}

/** The one privilege HR has over a Co-ordinator: downloading the review
 *  as the official Word document. Checks the account's *real* role, so
 *  a plain Co-ordinator never qualifies. */
export function canDownloadPerformance(user: SessionUser): boolean {
  return user.primaryRole === "HR";
}

/** The HR Evaluation section of a review is HR's alone — rated by an
 *  HR account (real role), not by Admins or the Reporting Manager. */
export function canRateHrEvaluation(user: SessionUser): boolean {
  return user.primaryRole === "HR";
}

/** Who can rate and comment on a review: HR, every Admin, and the
 *  Lead the employee reports to. */
export function canEditPerformance(
  user: SessionUser,
  employee: { reportingManagerId: string | null },
): boolean {
  if (user.role === "Admin" || user.primaryRole === "HR") return true;
  return user.role === "Lead" && employee.reportingManagerId === user.id;
}

/** Employee ID, department, joining date and reporting line — HR master
 *  data, kept by HR and Admin. */
export function canEditEmployeeRecord(user: SessionUser): boolean {
  return user.role === "Admin" || user.primaryRole === "HR";
}

export function canSeeProjectFinancials(role: SessionUser["role"]): boolean {
  return role !== "Developer";
}

export function canSeeProjectAudit(role: SessionUser["role"]): boolean {
  return role === "Admin" || role === "Lead" || role === "Coordinator";
}

/** Admin and Co-ordinator see every task in the projects they can access
 *  — they run the project and need the full board to assign and track
 *  work. A Lead sees their team's tasks (see {@link teamTaskFilter});
 *  everyone else (Developer, BusinessDeveloper) only their *own*: ones
 *  assigned to them or that they're the responsible owner of. See
 *  {@link taskAssignmentFilter}. On top of that, anyone designated Lead
 *  or Co-ordinator on a project's roster sees every task on that project
 *  — see {@link ledProjectIds}. */
export function canSeeAllProjectTasks(role: SessionUser["role"]): boolean {
  return role === "Admin" || role === "Coordinator";
}

/** A Lead's team: the people who report to them (User.reportingManagerId).
 *  Admin accounts are never part of anyone's team — they head the
 *  organisation. */
export async function teamMemberIds(leadId: string): Promise<string[]> {
  const reports = await prisma.user.findMany({
    where: { reportingManagerId: leadId, isAdmin: false, primaryRole: { not: "Admin" } },
    select: { id: true },
  });
  return reports.map((u) => u.id);
}

/** Prisma `where` fragment matching only the tasks a non-oversight user
 *  is entitled to see: assigned to them, or they're responsible for it
 *  (e.g. a BD who created the task). Combine with a project scope. */
export function taskAssignmentFilter(userId: string) {
  return {
    OR: [
      { assignees: { some: { userId } } },
      { responsibleId: userId },
    ],
  };
}

/** The tasks a Lead is entitled to see: their own and their team's —
 *  assigned to, or the responsibility of, any of them. */
export async function teamTaskFilter(leadId: string) {
  const people = [leadId, ...(await teamMemberIds(leadId))];
  return {
    OR: [
      { assignees: { some: { userId: { in: people } } } },
      { responsibleId: { in: people } },
    ],
  };
}

/** Projects where the user is designated Lead or Co-ordinator on the
 *  roster. They run those projects, so they see every task on them
 *  without having to be assigned — assignment is for the people doing
 *  the work, and it's what puts a task on someone's My Tasks. */
export async function ledProjectIds(userId: string): Promise<number[]> {
  const rows = await prisma.projectMember.findMany({
    where: { userId, role: { in: ["Lead", "Coordinator"] } },
    select: { projectId: true },
  });
  return Array.from(new Set(rows.map((r) => r.projectId)));
}

/** The `where` fragment limiting which tasks this user sees inside the
 *  projects they can access, or null when they see every task there.
 *  On top of their own (or, for a Lead, their team's) tasks, everyone
 *  sees all tasks on the projects they lead or co-ordinate. */
export async function taskVisibilityFilter(user: SessionUser) {
  if (canSeeAllProjectTasks(user.role)) return null;
  const base =
    user.role === "Lead"
      ? await teamTaskFilter(user.id)
      : taskAssignmentFilter(user.id);
  // A parent task is visible to whoever can see one of its subtasks, so
  // people see which output their subtask belongs to.
  const own = { OR: [...base.OR, { subtasks: { some: base } }] };
  const led = await ledProjectIds(user.id);
  if (!led.length) return own;
  return { OR: [{ projectId: { in: led } }, ...own.OR] };
}

/** True if this user is allowed to see a specific task. Admin and
 *  Co-ordinator see all; so does anyone designated Lead or Co-ordinator
 *  on the task's project; a Lead sees their team's; others must be an
 *  assignee or the responsible owner. Assumes project access has already
 *  been checked by the caller. */
export async function canSeeTask(
  user: SessionUser,
  task: { id: number; projectId: number; responsibleId: string | null },
): Promise<boolean> {
  if (canSeeAllProjectTasks(user.role)) return true;
  if (task.responsibleId === user.id) return true;
  if ((await ledProjectIds(user.id)).includes(task.projectId)) return true;
  if (user.role !== "Lead") {
    if (await isTaskAssignee(user.id, task.id)) return true;
    // The parent of a subtask they can see (see taskVisibilityFilter).
    const sub = await prisma.task.findFirst({
      where: { parentId: task.id, ...taskAssignmentFilter(user.id) },
      select: { id: true },
    });
    return sub !== null;
  }
  const team = await teamTaskFilter(user.id);
  const match = await prisma.task.findFirst({
    where: { id: task.id, OR: [...team.OR, { subtasks: { some: team } }] },
    select: { id: true },
  });
  return match !== null;
}

/** Who may upload or download a task's files. Project access alone is not
 *  enough: it also reaches projects you're on only through one task
 *  assignment, and would expose every other task's files there. So: anyone
 *  who can see the task, plus anyone rostered on its project — the people
 *  the attachment upload was always meant for ("anyone on the project can
 *  attach"), who also see colleagues' tasks through the forkable feed.
 *  Assumes project access has already been checked by the caller. */
export async function canUseTaskFiles(
  user: SessionUser,
  task: { id: number; projectId: number; responsibleId: string | null },
): Promise<boolean> {
  if (await canSeeTask(user, task)) return true;
  return isProjectMember(user.id, task.projectId);
}

/** The `completedAt` value to write when a task's status changes from
 *  `prev` to `next`. Stamps the completion time on the first move to Done,
 *  clears it if the task is reopened, and leaves it untouched otherwise.
 *  Returns `undefined` to mean "don't touch this column". */
export function completedAtUpdate(
  prev: string,
  next: string,
): Date | null | undefined {
  // Closed = Done or Cancelled; completedAt is the day it closed.
  const closed = (s: string) => s === "Done" || s === "Cancelled";
  if (closed(next) && !closed(prev)) return new Date();
  if (!closed(next) && closed(prev)) return null;
  return undefined;
}

/** True when a status change takes a finished task back to open work —
 *  counted on Task.reopenCount as rework for performance reviews. */
export function isReopen(prev: string, next: string): boolean {
  return prev === "Done" && next !== "Done" && next !== "Cancelled";
}

export async function visibleProjectIds(
  user: SessionUser,
): Promise<number[] | "all"> {
  // Admin still has the god view — see every project regardless of
  // assignment. Every other role only sees projects they're assigned to
  // (Lead / Coordinator / Developer / BD), with a fallback to projects
  // where they have a task even if no one's added them to the roster yet.
  if (user.role === "Admin") return "all";

  // Coordinators are scoped to the projects they actually coordinate (or
  // are designated Lead on) — NOT projects where they merely appear as a
  // worker/assignee. This keeps one coordinator from seeing another
  // coordinator's projects.
  if (user.role === "Coordinator") return ledProjectIds(user.id);

  const memberships = await prisma.projectMember.findMany({
    where: { userId: user.id },
    select: { projectId: true },
  });
  // A Lead also reaches the projects their team has work on, so every
  // task of their team is on a board they can open.
  const people = user.role === "Lead" ? [user.id, ...(await teamMemberIds(user.id))] : [user.id];
  const fromTasks = await prisma.taskAssignee.findMany({
    where: { userId: { in: people } },
    select: { task: { select: { projectId: true } } },
  });
  return Array.from(
    new Set([
      ...memberships.map((m) => m.projectId),
      ...fromTasks.map((r) => r.task.projectId),
    ]),
  );
}

export async function canAccessProject(
  user: SessionUser,
  projectId: number,
): Promise<boolean> {
  const ids = await visibleProjectIds(user);
  if (ids === "all") return true;
  return ids.includes(projectId);
}

export async function isTaskAssignee(
  userId: string,
  taskId: number,
): Promise<boolean> {
  const row = await prisma.taskAssignee.findUnique({
    where: { taskId_userId: { taskId, userId } },
  });
  return row !== null;
}

/** True if the user can manage tasks on this specific project. Either
 *  they're a global Admin/Coordinator, or they hold a per-project
 *  Lead/Coordinator role on this project. Lets a BD who created a
 *  project (auto-Coordinator on it) add tasks even though their global
 *  role doesn't allow task-edit org-wide. */
export async function canManageProjectTasks(
  user: SessionUser,
  projectId: number,
): Promise<boolean> {
  if (canEditTasks(user.role)) return true;
  const row = await prisma.projectMember.findFirst({
    where: {
      projectId,
      userId: user.id,
      role: { in: ["Lead", "Coordinator"] },
    },
    select: { userId: true },
  });
  return row !== null;
}

/** True if the user can *create* tasks on this project. A superset of
 *  canManageProjectTasks: in addition to Lead/Coordinator authority, a
 *  BusinessDeveloper or Developer who is rostered on the project may add
 *  tasks — a developer raises their own work rather than waiting for a
 *  Lead to enter it, and may hand it to a teammate on the same project.
 *  Neither can manage the team or reassign an existing task; that stays
 *  with the Lead/Coordinator (see canManageProjectTasks). A Developer's
 *  choice of assignee is additionally confined to the project roster —
 *  see {@link assigneesOutsideProject}. */
export async function canCreateProjectTasks(
  user: SessionUser,
  projectId: number,
): Promise<boolean> {
  if (await canManageProjectTasks(user, projectId)) return true;
  if (user.role !== "BusinessDeveloper" && user.role !== "Developer") {
    return false;
  }
  return isProjectMember(user.id, projectId);
}

/** The projects the user is actually rostered on. Narrower than
 *  {@link visibleProjectIds}, which also picks up projects reached only via
 *  a task assignment. The forkable feed uses this so it never offers a Fork
 *  button that the fork endpoint would then refuse. */
export async function rosteredProjectIds(userId: string): Promise<number[]> {
  const rows = await prisma.projectMember.findMany({
    where: { userId },
    select: { projectId: true },
  });
  return Array.from(new Set(rows.map((r) => r.projectId)));
}

/** True if the user holds any per-project role on this project. */
export async function isProjectMember(
  userId: string,
  projectId: number,
): Promise<boolean> {
  const row = await prisma.projectMember.findFirst({
    where: { projectId, userId },
    select: { userId: true },
  });
  return row !== null;
}

/** Of the given user ids, those NOT rostered on the project. Used to hold a
 *  Developer's assignment choices to their own project team: handing work to
 *  somebody who cannot even see the project helps nobody. Returns [] when
 *  every id checks out. */
export async function assigneesOutsideProject(
  projectId: number,
  userIds: string[],
): Promise<string[]> {
  if (!userIds.length) return [];
  const rostered = await prisma.projectMember.findMany({
    where: { projectId, userId: { in: userIds } },
    select: { userId: true },
  });
  const ok = new Set(rostered.map((r) => r.userId));
  return userIds.filter((id) => !ok.has(id));
}

/** Prisma `where` fragment for the read-only "forkable" list: work on the
 *  user's own projects that belongs to somebody else. Their own tasks are
 *  excluded — the board at /my-tasks already covers those, and forking your
 *  own task would just duplicate it.
 *
 *  This is deliberately narrower than lifting canSeeAllProjectTasks: it is a
 *  read-only feed for picking up a colleague's work, not a project board. */
export function forkableTasksFilter(userId: string) {
  return {
    NOT: {
      OR: [{ assignees: { some: { userId } } }, { responsibleId: userId }],
    },
  };
}

/** Resolve a first name (what the client sends for people) to an account.
 *
 *  First names are not unique. When several accounts share one, `prefer`
 *  breaks the tie: the signed-in user themselves first (a Developer
 *  self-assigning must land on their own account), then someone rostered
 *  on `projectId` (the picker only offers the project's roster, so that is
 *  who the client meant), then any active account. Without this, the
 *  first row the database happened to return won — which could be a
 *  namesake who is not on the project, and the roster check then rejected
 *  a perfectly valid self-assignment. */
export async function userByFirstName(
  firstName: string,
  prefer: { projectId?: number; userId?: string } = {},
) {
  const q = firstName.trim().toLowerCase();
  if (!q) return null;
  // Matched in JS rather than with Prisma's `mode: "insensitive"`, which
  // is Postgres-only and throws against the SQLite dev database — the same
  // reason lib/auth.ts and lib/domain-auth.ts compare names this way.
  const everyone = await prisma.user.findMany();
  const matches = everyone.filter((u) => {
    const name = u.name.trim().toLowerCase();
    return name === q || name.startsWith(q + " ");
  });
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  // Where two people share a first name the UI names them in full
  // ("Pushpalata Patil" vs "Pushpalata" — see lib/short-name.ts), so a
  // full-name hit is the person meant; only fall through to the
  // self/roster/active preferences when the name itself is ambiguous.
  const tidy = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
  const exact = matches.filter((u) => tidy(u.name) === tidy(q));
  if (exact.length === 1) return exact[0];

  if (prefer.userId) {
    const self = matches.find((u) => u.id === prefer.userId);
    if (self) return self;
  }
  if (prefer.projectId !== undefined) {
    const rostered = await prisma.projectMember.findMany({
      where: {
        projectId: prefer.projectId,
        userId: { in: matches.map((u) => u.id) },
      },
      select: { userId: true },
    });
    const onProject = new Set(rostered.map((r) => r.userId));
    const member =
      matches.find((u) => onProject.has(u.id) && u.isActive) ??
      matches.find((u) => onProject.has(u.id));
    if (member) return member;
  }
  return matches.find((u) => u.isActive) ?? matches[0];
}

/** Write a Notification + the matching EmailLog row in one shot, and
 *  fire a real SMTP email if SMTP_* env vars are configured. Mirrors
 *  what POST /api/notifications does, for callers that need to fire a
 *  notification directly from another route (e.g. leave approval /
 *  denial, password reset). SMTP failure never breaks the in-app
 *  notification — the EmailLog row stays as the admin-readable audit
 *  trail either way. */
export async function notifyUser(
  recipientId: string,
  opts: {
    kind: string;
    title: string;
    body: string;
    taskId?: number | null;
    /** Who did the thing — shown as "Assigned by" in the email. */
    actorName?: string | null;
    /** Request origin (e.g. https://tracker.example.com). When present
     *  the email gets an "Open in Tracker" button to /notifications. */
    baseUrl?: string | null;
  },
) {
  const target = await prisma.user.findUnique({ where: { id: recipientId } });
  if (!target) return;
  await prisma.$transaction([
    prisma.notification.create({
      data: {
        userId: target.id,
        kind: opts.kind,
        title: opts.title,
        body: opts.body,
        taskId: opts.taskId ?? null,
      },
    }),
    prisma.emailLog.create({
      data: {
        recipientId: target.id,
        toEmail: target.email,
        subject: opts.title,
        body: opts.body,
        kind: opts.kind,
        taskId: opts.taskId ?? null,
      },
    }),
  ]);
  // Fire-and-forget the SMTP send. Imported lazily so the auth bundle
  // doesn't pull nodemailer for routes that don't need it. The email is
  // the rich version: task details card + CTA when we have them; the
  // in-app notification and EmailLog keep the short title/body.
  const { sendEmail } = await import("./mailer");
  const { renderNotificationEmail, taskEmailDetails } = await import(
    "./email-html"
  );
  const details = opts.taskId
    ? await taskEmailDetails(opts.taskId, opts.actorName)
    : null;
  const subject = details
    ? `${opts.title} — ${details.title.slice(0, 80)}`
    : opts.title;
  void sendEmail({
    to: target.email,
    subject,
    body: opts.body,
    html: renderNotificationEmail({
      heading: opts.title,
      // When the body is just the task title, the card already shows it.
      intro: details && opts.body.trim() === details.title.trim() ? null : opts.body,
      task: details,
      ctaUrl: opts.baseUrl ? `${opts.baseUrl}/notifications` : null,
    }),
  });
}

export async function writeAudit(
  actorId: string,
  action: string,
  opts: {
    scope?: string;
    taskTitle?: string;
    before?: string;
    after?: string;
  } = {},
) {
  await prisma.auditEntry.create({
    data: {
      actorId,
      action,
      scope: opts.scope,
      taskTitle: opts.taskTitle,
      before: opts.before,
      after: opts.after,
    },
  });
}
