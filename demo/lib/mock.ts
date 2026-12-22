import type { Role } from "./role";
import { isActiveWork, isClosed, isEvaluated } from "./task-status";

export type Priority = "Critical" | "High" | "Medium" | "Low";
export type Status =
  | "To Do"
  | "In Progress"
  | "Blocked"
  | "In review"
  | "Hold"
  | "Done"
  | "Cancelled";

/** Closed = Done or Cancelled (finished). Hold = paused. See lib/task-status.ts. */
export {
  CLOSED_STATUSES,
  isActiveWork,
  isClosed,
  isEvaluated,
  isOnHold,
} from "./task-status";
export type ProjectStatus = "Discovery" | "Active" | "On Hold" | "Delivered";
export type PerformanceFlag = "On track" | "Watch" | "Idle";

export type Client = {
  id: number;
  name: string;
  industry: string;
  primaryContact: string;
  email: string;
  since: string;
};

export type ProjectRoleAssignment =
  | "Lead"
  | "Coordinator"
  | "Developer"
  | "BD";

export type Project = {
  id: number;
  name: string;
  /** Ticket prefix: the project's own key, or "P<id>" until one is set.
   *  A task's ticket number is "<key>-<task id>", e.g. "P87-1760". */
  key?: string;
  clientId: number;
  status: ProjectStatus;
  /** Per-project role rosters, all first-names. Same person may appear in
   *  more than one (e.g. lead + developer). A user sees this project iff
   *  their first name appears in at least one of these arrays (admins see
   *  every project regardless). */
  leads: string[];
  coordinators: string[];
  developers: string[];
  bds: string[];
  startDate: string;
  targetDate: string;
  budgetHours: number;
  loggedHours: number;
  progress: number;
  health: "green" | "yellow" | "red";
  description?: string;
};

export type Task = {
  id: number;
  title: string;
  description?: string;
  projectId: number;
  priority: Priority;
  status: Status;
  /** Person Responsible — who assigned / created the task (single, by first name) */
  responsible: string;
  /** Person Accountable — the doer(s), by first name */
  assignees: string[];
  /** User ids of the assignees, parallel to `assignees`. Names can repeat
   *  across people, so "is this person on the task?" must use these.
   *  Absent on mock/demo data, where names are the only identity. */
  assigneeIds?: string[];
  startDate?: string;
  /** The deadline, or null when nobody has set one. Never auto-filled —
   *  an undated task stays undated until a user picks a date. */
  targetDate: string | null;
  estimatedHours: number | null;
  actualHours?: number | null;
  important: boolean;
  /** Date (YYYY-MM-DD) the task was marked Done, or null. Anchors a
   *  completed task to the week it was finished on the weekly board. */
  completedAt?: string | null;
  overdueDays?: number;
  remarks?: Remark[];
  /** IDs of tasks that block this one. The task can't progress until they're Done. */
  dependsOn?: number[];
  attachments?: TaskAttachment[];
  /** Sign-off — set when a Done task is approved by Lead / Coord / Responsible. */
  approvedBy?: string;
  approvedAt?: string;
  /** Id of the task this one was forked from, or null if it was raised
   *  outright. The fork is independent work — the original is untouched. */
  forkedFromId?: number | null;
  /** Who held the original at the moment of the fork, by first name. Only
   *  present where the caller asked for the lineage to be resolved. */
  forkedFromOwner?: string;
  /** Date (YYYY-MM-DD) the fork was taken. */
  forkedAt?: string | null;
  /** Parent task id when this is a subtask; null/absent for a top-level task. */
  parentId?: number | null;
  /** Sprint the task is planned into; null = backlog. */
  sprintId?: number | null;
  tags?: string[];
  progressPercent?: number;
  blockedReason?: string | null;
};

export type Remark = {
  id: number;
  author: string;
  body: string;
  when: string;
};

export type TaskAttachment = {
  id: number;
  name: string;
  size: string;
  uploadedBy: string;
  when: string;
  kind: "pdf" | "image" | "doc" | "sheet" | "other";
};

export type TaskTemplate = {
  id: number;
  name: string;
  description: string;
  priority: Priority;
  estimatedHours: number;
  defaultStatus: Status;
  /** What the template is good for — shown in the picker. */
  hint: string;
};

export type Resource = {
  id: number;
  name: string;
  email: string;
  phone: string;
  location: string;
  joined: string;
  designation: string;
  primaryRole:
    | "Admin"
    | "Lead"
    | "Coordinator"
    | "HR"
    | "BusinessDeveloper"
    | "Developer";
  isAdmin: boolean;
  status: "Active" | "Deactivated";
  lastLogin: string;

  hoursLast7: number;
  hoursLast30: number;
  capacityPerWeek: number;
  tasksDone30: number;
  tasksOpen: number;
  tasksOverdue: number;
  /** 100 = estimates matched actuals, <100 = overran. Null until the
   *  person has completed work that carried an estimate — a real number
   *  or nothing, never a placeholder dressed as a measurement. */
  estimateAccuracy: number | null;
  /** Where Hours / 5d came from: time actually logged, or — when nothing
   *  has been logged — the creators' estimates on open tasks. Optional so
   *  literal fixtures elsewhere need not supply it. */
  hoursSource?: "logged" | "estimated";
  lastStatusChange: string;
  performance: PerformanceFlag;
  flags: string[];

  /** Internal hourly cost, INR. Admin-only. */
  hourlyRate: number;

  upcomingLeaveStart?: string;
  upcomingLeaveEnd?: string;
};

/** A single logged block of work against a task. */
export type TimeEntry = {
  id: number;
  taskId: number;
  person: string; // short name — see lib/short-name.ts
  userId?: string;
  date: string; // YYYY-MM-DD
  hours: number;
  note?: string;
};

export type NotificationKind =
  | "assigned"
  | "status_change"
  | "mention"
  | "blocked"
  | "important"
  | "overdue"
  | "leave_approved"
  | "leave_denied"
  | "leave_requested";

export type AppNotification = {
  id: number;
  recipient: string; // first name
  kind: NotificationKind;
  title: string;
  body: string;
  taskId?: number;
  when: string;
  read: boolean;
};

export type EmailLogEntry = {
  id: number;
  to: string; // first name
  toEmail: string;
  subject: string;
  body: string;
  when: string;
  kind: NotificationKind;
  taskId?: number;
};

export type LeaveEntry = {
  id: number;
  /** Who the leave belongs to — the UI uses these with
   *  lib/leave-access.ts to decide whether to offer Approve / Deny. */
  userId: string;
  role: Role;
  resourceName: string;
  start: string;
  end: string;
  /** Configurable in Settings (Sick Leave / Casual Leave / …). */
  type: string;
  note?: string;
  approved: boolean;
};

export type AuditEntry = {
  id: number;
  when: string;
  /** Exact event time as an ISO string, for showing absolute date+time. */
  whenExact: string;
  actor: string;
  action: string;
  scope: string;
  taskTitle?: string;
  before?: string;
  after?: string;
};

export const CLIENTS: Client[] = [];

export const PROJECTS: Project[] = [];

/* --- Sales pipeline (deals before they become active projects) ----- */

export type PipelineStage = "Lead" | "Quoted" | "Won" | "Kicked off";

export type PipelineDeal = {
  id: number;
  name: string;
  client: string;
  stage: PipelineStage;
  /** estimated contract value, INR */
  estimatedValue: number;
  expectedStart: string;
  /** win probability, percent */
  probability: number;
  bd: string;
};

export const PIPELINE_STAGES: PipelineStage[] = [
  "Lead",
  "Quoted",
  "Won",
  "Kicked off",
];

export const PIPELINE: PipelineDeal[] = [];

export const TASKS: Task[] = [];

export const TASK_TEMPLATES: TaskTemplate[] = [
  {
    id: 1,
    name: "Bug — production incident",
    description:
      "Reproduce on the affected environment, isolate the failing branch, ship a fix with a regression test, and close out the customer-facing ticket.",
    priority: "Critical",
    estimatedHours: 4,
    defaultStatus: "In Progress",
    hint: "Use for hotfixes that need a fast turnaround.",
  },
  {
    id: 2,
    name: "Client deliverable — drawing review",
    description:
      "Pull the latest revision, mark up red-lines, circulate to the lead, incorporate feedback, package final PDF for client.",
    priority: "High",
    estimatedHours: 6,
    defaultStatus: "To Do",
    hint: "Standard P&ID / mechanical drawing review cycle.",
  },
  {
    id: 3,
    name: "Weekly client check-in",
    description:
      "Draft the status update from the project board, schedule the call, send the agenda 24 hours before, log notes after.",
    priority: "Medium",
    estimatedHours: 1.5,
    defaultStatus: "To Do",
    hint: "Recurring stakeholder cadence.",
  },
  {
    id: 4,
    name: "Internal — onboarding session",
    description:
      "Prepare the deck, book the room, walk the new hire through accounts and SOPs, assign their first ticket.",
    priority: "Low",
    estimatedHours: 2,
    defaultStatus: "To Do",
    hint: "For a new joiner's first day.",
  },
];

export const RECENT_ACTIVITY: {
  who: string;
  what: string;
  target: string;
  when: string;
}[] = [];

export const RESOURCES: Resource[] = [];

export const LEAVES: LeaveEntry[] = [];

export const AUDIT_LOG: AuditEntry[] = [];

export const TIME_ENTRIES: TimeEntry[] = [];

export const NOTIFICATIONS: AppNotification[] = [];

export const CURRENT_USER = {
  name: "Manasi Kulkarni",
  firstName: "Manasi",
  email: "manasi@example.com",
};

export const ADMIN_USER = {
  name: "Varad Hadawale",
  firstName: "Varad",
  email: "varad@example.com",
};

export const DEVELOPER_USER = {
  name: "Sanjana Jadhav",
  firstName: "Sanjana",
  email: "sanjana@example.com",
};

export const BD_USER = {
  name: "Rohit Mehra",
  firstName: "Rohit",
  email: "rohit@example.com",
};

export function clientById(id: number): Client | undefined {
  return CLIENTS.find((c) => c.id === id);
}

export function projectById(id: number): Project | undefined {
  return PROJECTS.find((p) => p.id === id);
}

export function priorityPill(p: Priority): string {
  switch (p) {
    case "Critical":
      return "pill-red";
    case "High":
      return "pill-yellow";
    case "Medium":
      return "pill-blue";
    case "Low":
      return "pill-grey";
  }
}

export function statusPill(s: Status): string {
  switch (s) {
    case "To Do":
      return "pill-grey";
    case "In Progress":
      return "pill-blue";
    case "Blocked":
      return "pill-red";
    case "In review":
      return "pill-yellow";
    case "Done":
      return "pill-green";
    case "Hold":
      return "pill-grey";
    case "Cancelled":
      return "pill-grey";
  }
}

/** Format a date as "25 June 2026". Accepts ISO strings (YYYY-MM-DD),
 *  full ISO timestamps, or Date objects. Empty / invalid input → "—".
 *  This is the canonical UI date format for the app — anywhere a
 *  date is shown to a user, route it through here. */
export function formatDateLong(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const date =
    typeof d === "string"
      ? new Date(d.length === 10 ? `${d}T00:00:00` : d)
      : d;
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Format today as a long form like "Monday, 25 June 2026". Used by
 *  page subtitles. */
export function formatTodayLong(): string {
  return new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** "Good morning/afternoon/evening" from the viewer's local clock.
 *  Morning until noon, afternoon until 5pm, evening after. */
export function greetingNow(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/** Today's date as a YYYY-MM-DD string. Evaluated at call time so it
 *  reflects the actual current date — not the date a module bundle was
 *  built (which is what a top-level `new Date().toISOString()` would do).
 *  Every page should call this on render to stay correct across midnights
 *  and to avoid hardcoded anchor dates. */
export function todayISO(): string {
  const d = new Date();
  // Use local-time components so "today" matches what the user sees
  // on their wall clock, not UTC.
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * @deprecated Hardcoded reference anchor from the demo dataset. Kept
 * temporarily for any callers I missed during the migration to
 * todayISO(); always prefer the function.
 */
export const TODAY_ISO = "2026-05-06";

/**
 * ISO 8601 week number for a YYYY-MM-DD string. Matches the "Week 19/20/21..."
 * grouping the Excel tracker uses. Week 1 contains the first Thursday of the
 * year; weeks run Monday → Sunday.
 */
export function weekNumberOf(iso: string): number {
  const d = new Date(iso + "T00:00:00Z");
  const target = new Date(d.valueOf());
  const dayNr = (d.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setUTCMonth(0, 1);
  if (target.getUTCDay() !== 4) {
    target.setUTCMonth(0, 1 + ((4 - target.getUTCDay() + 7) % 7));
  }
  return 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);
}

/** Current ISO week, computed at call time (see todayISO()). */
export function currentWeek(): number {
  return weekNumberOf(todayISO());
}

/**
 * Statuses that represent unfinished work. Every task that isn't Done
 * rolls forward into the next week (see taskInWeek) instead of dropping
 * off the tracker — To Do, In Progress, Blocked, and In review all stay
 * visible in the current week until completed. "Done" ends the carry.
 */
export function isCarriedForward(status: Status): boolean {
  // Finished work stops; paused (Hold) work waits in its own week.
  return isActiveWork(status);
}

/**
 * Whether a task belongs in a given ISO week's list.
 *
 * Completed tasks: a Done task settles into the week it was *completed*
 * (from completedAt) and shows only there — it never carries forward and
 * never appears in its earlier target/carry weeks. Legacy Done rows with
 * no completedAt fall back to their target week, never later than this
 * week (see finishedOn).
 *
 * Open tasks — base rule: a task lives in the week its target date falls in.
 * Carry-forward: any task not yet Done at the end of its week keeps
 * appearing every following week until it's marked Done — so unfinished
 * work is never lost. It's the same task object each week (no duplicate
 * row) and all its details ride along.
 *
 * Status is the task's current value (the app keeps no per-week history), so
 * "at the end of the week" is judged by where the task stands now: a task
 * still open carries into the current week and beyond; once Done it stops.
 */
export function taskInWeek(task: Task, week: number): boolean {
  if (isClosed(task.status)) return weekAnchorOf(task) === week;
  const native = weekAnchorOf(task);
  // No target date — unscheduled work is native to no week at all, so it
  // rides along with the current week and every week after, exactly the
  // way unfinished dated work carries forward. Without this it would be
  // invisible in every week view and reachable only via "All weeks".
  if (native == null) return week >= currentWeek();
  if (native === week) return true;
  return native < week && isCarriedForward(task.status);
}

/** The day a Done task counts as finished on the board: completedAt, else
 *  its target date for legacy rows — but never later than today. A task
 *  that is Done now cannot finish in the future; one created straight into
 *  Done, or imported with its deadline still ahead, would otherwise file
 *  under a week that hasn't happened yet. With neither date it files
 *  under today rather than vanishing from every week. */
export function finishedOn(
  task: Pick<Task, "completedAt" | "targetDate">,
): string {
  const today = todayISO();
  const d = task.completedAt ?? task.targetDate ?? today;
  return d < today ? d : today;
}

/** The primary ISO week a task is filed under on the weekly board: its
 *  completion week once Done (see finishedOn), otherwise its target week.
 *  Use this to populate a week picker so every task's week is selectable. */
export function weekAnchorOf(task: Task): number | null {
  const anchor = isClosed(task.status) ? finishedOn(task) : task.targetDate;
  return anchor ? weekNumberOf(anchor) : null;
}

/** Monday-to-Sunday window of an ISO week, as YYYY-MM-DD bounds.
 *  `weeksAgo` counts back from the current week: 0 = this week,
 *  1 = last week. Local-time based, so the window matches the user's
 *  wall clock the same way todayISO() does. */
export function isoWeekRange(weeksAgo: number): { from: string; to: string } {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  // getDay() is Sunday-first; ISO weeks start Monday.
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - weeksAgo * 7);
  const from = localISO(d);
  d.setDate(d.getDate() + 6);
  return { from, to: localISO(d) };
}

function localISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Does a task belong in a date window (inclusive bounds)?
 *
 *  Carries the weekly board's rule over to arbitrary ranges: a task lands
 *  in the window when its target date falls inside it, and unfinished
 *  work dated before the window carries forward into it — so nothing
 *  overdue is ever hidden. Completed work is filed under the day it was
 *  finished. An unscheduled task has no day of its own, so it rides along
 *  with any window that reaches the present. */
export function taskInRange(task: Task, from: string, to: string): boolean {
  if (isClosed(task.status)) {
    const done = finishedOn(task);
    return done >= from && done <= to;
  }
  if (!task.targetDate) return to >= todayISO();
  // Paused work isn't overdue, so it doesn't carry into later windows.
  if (!isActiveWork(task.status)) return task.targetDate >= from && task.targetDate <= to;
  // Still in the future relative to this window; everything else is either
  // inside it or overdue into it.
  return task.targetDate <= to;
}

/** Sort comparator for target dates that keeps undated tasks last —
 *  they carry no deadline, so they never outrank dated work. */
export function byTargetDate(a: Task, b: Task): number {
  if (!a.targetDate && !b.targetDate) return 0;
  if (!a.targetDate) return 1;
  if (!b.targetDate) return -1;
  return a.targetDate.localeCompare(b.targetDate);
}

/**
 * @deprecated Computed once at module load (sticks at build time on the
 * client bundle). Use currentWeek() instead.
 */
export const CURRENT_WEEK = weekNumberOf(TODAY_ISO);

export function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0];
}

/** True if this person is an assignee. Matches on user id when the task
 *  carries ids — two people sharing a first name would otherwise pool
 *  each other's tasks — and falls back to first name for mock data. */
export function isAssignedTo(
  task: Pick<Task, "assignees" | "assigneeIds">,
  person: { id: string; name: string },
): boolean {
  if (task.assigneeIds) return task.assigneeIds.includes(person.id);
  return task.assignees.includes(firstNameOf(person.name));
}

export function formatINR(n: number): string {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}

/**
 * Rough number of days a relative label like "5d ago" / "yesterday" /
 * "3h ago" / "just now" represents. Used to detect idle resources.
 */
export function daysSince(label: string): number {
  const d = label.match(/^(\d+)\s*d/);
  if (d) return Number(d[1]);
  if (/^(yesterday|1\s*day)/i.test(label)) return 1;
  return 0;
}

function daysAgo(iso: string): number {
  const today = new Date(todayISO() + "T00:00:00");
  const d = new Date(iso + "T00:00:00");
  return Math.round((today.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
}

/** Hours a person logged, optionally only within the last `withinDays`. */
export function loggedHours(
  person: string,
  entries: TimeEntry[],
  withinDays?: number,
): number {
  return entries
    .filter((e) => e.person === person)
    .filter((e) => withinDays == null || daysAgo(e.date) < withinDays)
    .reduce((sum, e) => sum + e.hours, 0);
}

/** Auto-calculated project progress: % of the project's tasks that are
 *  Done. Replaces the old manually-typed progress field. */
export function projectProgress(projectId: number, tasks: Task[]): number {
  // Cancelled and on-hold work is out of scope, so it counts neither way.
  const own = tasks.filter((t) => t.projectId === projectId && isEvaluated(t.status));
  if (own.length === 0) return 0;
  const done = own.filter((t) => t.status === "Done").length;
  return Math.round((done / own.length) * 100);
}

/** Total hours logged against a single task by anyone. */
export function loggedHoursForTask(
  taskId: number,
  entries: TimeEntry[],
): number {
  return entries
    .filter((e) => e.taskId === taskId)
    .reduce((sum, e) => sum + e.hours, 0);
}

/** Estimate accuracy for a resource's done tasks: 100 = perfect, <100 = overran. */
export function estimateAccuracyFor(
  person: string,
  tasks: Task[],
  entries: TimeEntry[],
): number | null {
  const done = tasks.filter(
    (t) => t.status === "Done" && t.assignees.includes(person) && t.estimatedHours,
  );
  if (done.length === 0) return null;
  let est = 0;
  let act = 0;
  for (const t of done) {
    est += t.estimatedHours ?? 0;
    const logged = loggedHoursForTask(t.id, entries);
    act += t.actualHours ?? (logged || t.estimatedHours || 0);
  }
  if (act === 0) return 100;
  return Math.round((est / act) * 100);
}

/** Share of a person's done tasks delivered on or before target date. */
export function onTimeRate(person: string, tasks: Task[]): number | null {
  const done = tasks.filter(
    (t) => t.status === "Done" && t.assignees.includes(person),
  );
  if (done.length === 0) return null;
  const onTime = done.filter((t) => !t.overdueDays).length;
  return Math.round((onTime / done.length) * 100);
}

export function resourceByFirstName(name: string): Resource | undefined {
  return RESOURCES.find((r) => firstNameOf(r.name) === name);
}

export function firstNameToEmail(firstName: string): string {
  return (
    resourceByFirstName(firstName)?.email ??
    `${firstName.toLowerCase()}@example.com`
  );
}

/** First-names of every active person — used by @-mention parsing. */
export function activeFirstNames(): string[] {
  return RESOURCES.filter((r) => r.status === "Active").map((r) =>
    firstNameOf(r.name),
  );
}

/**
 * Parse `@firstname` mentions from free text. Matches case-insensitively
 * against the live roster so renames are picked up automatically. Returns
 * canonical first names (the casing used in the roster).
 */
export function parseMentions(body: string, roster: string[]): string[] {
  const found = new Set<string>();
  const lcRoster = new Map(roster.map((r) => [r.toLowerCase(), r]));
  const re = /@([A-Za-z][A-Za-z'-]{1,30})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const canonical = lcRoster.get(m[1].toLowerCase());
    if (canonical) found.add(canonical);
  }
  return Array.from(found);
}

/** Labour cost of a project: Σ (logged hours × that person's hourly rate). */
export function projectLaborCost(
  projectId: number,
  tasks: Task[],
  entries: TimeEntry[],
): number {
  const taskIds = new Set(
    tasks.filter((t) => t.projectId === projectId).map((t) => t.id),
  );
  let cost = 0;
  for (const e of entries) {
    if (!taskIds.has(e.taskId)) continue;
    const r = resourceByFirstName(e.person);
    cost += e.hours * (r?.hourlyRate ?? 0);
  }
  return cost;
}

export function projectStatusPill(s: ProjectStatus): string {
  switch (s) {
    case "Discovery":
      return "pill-grey";
    case "Active":
      return "pill-blue";
    case "On Hold":
      return "pill-yellow";
    case "Delivered":
      return "pill-green";
  }
}

export function performancePill(f: PerformanceFlag): {
  cls: string;
  dot: string;
} {
  switch (f) {
    case "On track":
      return { cls: "pill-green", dot: "bg-brand-green" };
    case "Watch":
      return { cls: "pill-yellow", dot: "bg-brand-yellow" };
    case "Idle":
      return { cls: "pill-red", dot: "bg-brand-red" };
  }
}
