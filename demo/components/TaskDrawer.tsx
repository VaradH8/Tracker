"use client";

import {
  X,
  ArrowLeft,
  Calendar,
  Clock,
  Users,
  UserCheck,
  MessageSquare,
  History,
  Plus,
  Link2,
  Paperclip,
  Upload,
  FileText,
  Trash2,
  CheckCircle2,
  ShieldCheck,
  Timer,
  ListTree,
  CornerLeftUp,
  Tag,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTaskDrawer } from "./TaskDrawerProvider";
import dynamic from "next/dynamic";
import {
  AssigneePicker,
  DateField,
  ImportantToggle,
  PriorityPicker,
  QuickActions,
  StatusPicker,
  TimerControls,
  formatDuration,
} from "./InlineActions";
import { useTasks } from "@/lib/tasks-store";
import { useRole } from "@/lib/role";
import { useMyFirstName } from "@/lib/account-store";
import {
  parseMentions,
  activeFirstNames,
  statusPill,
  type Priority,
  type Project,
  type Status,
  type TaskAttachment,
} from "@/lib/mock";
import { useBlockDialog } from "./BlockDialogProvider";
import { useToast } from "./Toast";
import { useConfirm } from "./ConfirmDialog";
import { useProjects } from "@/lib/projects-store";
import { useNotifications } from "@/lib/notifications-store";
import { taskLink } from "@/lib/task-link";

// The editor is loaded with the drawer's first open, not with every page:
// the drawer is mounted app-wide. It takes a moment
// to arrive, so the field is briefly empty on that first open.
const RichTextEditor = dynamic(() => import("./RichTextEditor"), {
  ssr: false,
  loading: () => null,
});

const AVATAR_COLORS = [
  "bg-brand-blue",
  "bg-brand-red",
  "bg-brand-green",
  "bg-brand-yellow",
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

export function TaskDrawer({
  taskId,
  backLabel,
  onClose,
}: {
  taskId: number;
  /** Set when the drawer was opened from inside another drawer that is
   *  still mounted underneath — swaps the close X for a labelled Back
   *  control that names where closing returns you to. */
  backLabel?: string;
  onClose: () => void;
}) {
  const store = useTasks();
  const { projects, projectById } = useProjects();
  const [role] = useRole();
  const me = useMyFirstName();
  const blockDialog = useBlockDialog();
  const { notify } = useNotifications();
  const toast = useToast();
  const confirm = useConfirm();
  const [newRemark, setNewRemark] = useState("");
  const [estimateEdit, setEstimateEdit] = useState<string>("");
  const [editingEstimate, setEditingEstimate] = useState(false);
  const [depPickerOpen, setDepPickerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const drawer = useTaskDrawer();
  const projectFieldId = useId();
  const task = store.byId(taskId);
  const meta = useTaskMeta(taskId, [
    task?.status,
    task?.targetDate,
    task?.startDate,
    task?.priority,
    task?.title,
    task?.description,
    task?.estimatedHours,
    task?.important,
  ]);

  if (!task) return null;
  const subtasks = store.tasks.filter((t) => t.parentId === task.id);
  const subtasksDone = subtasks.filter((t) => t.status === "Done").length;

  // A refused status change (the server said no) is shown, rather than
  // silently leaving the task where it was.
  const changeStatus = async (s: Status) => {
    const res = await store.setStatus(task.id, s);
    if (!res.ok) toast.show(res.error, "error");
  };
  const changePriority = async (p: Priority) => {
    const res = await store.setPriority(task.id, p);
    if (!res.ok) toast.show(res.error, "error");
  };

  const isAssignee = task.assignees.includes(me);
  const canEdit =
    role === "Admin" || role === "Lead" || role === "Coordinator";
  // The date is for whoever is doing or owns the work; the estimate is
  // for whoever owns the plan. Mirrors the PATCH route exactly.
  const canEditDate = canEdit || isAssignee || me === task.responsible;
  const canEditHours = role === "Admin" || role === "Lead";
  // Deleting is separate from editing: a developer can remove a task they
  // raised without gaining the right to edit every field on it.
  const canDelete = canEdit || me === task.responsible;
  // Time is logged by whoever does the work, or by an editor correcting it.
  const canLogTime = isAssignee || canEdit;
  // Roll the individual start/stop intervals up into one line per person
  // per day — the total plus how many sessions made it up — instead of a
  // noisy row for every short stretch.
  const timeGroups = Object.values(
    store.entriesForTask(task.id).reduce(
      (acc, e) => {
        const key = `${e.person}__${e.date}`;
        if (!acc[key]) {
          acc[key] = { key, person: e.person, date: e.date, hours: 0, ids: [] };
        }
        acc[key].hours += e.hours;
        acc[key].ids.push(e.id);
        return acc;
      },
      {} as Record<
        string,
        { key: string; person: string; date: string; hours: number; ids: number[] }
      >,
    ),
  ).sort(
    (a, b) => b.date.localeCompare(a.date) || a.person.localeCompare(b.person),
  );
  // Server-tracked cumulative total: incremented as each interval closes,
  // so it stays right across start/stop cycles.
  const totalLogged = task.actualHours ?? 0;
  const project = projectById(task.projectId);
  // Priority and project are the plan's, so they follow the server's
  // editor rule: a global Admin/Lead/Co-ordinator, or someone rostered as
  // Lead/Co-ordinator on this project.
  const runs = (p?: Project) =>
    !!p && (p.leads.includes(me) || p.coordinators.includes(me));
  const canPlan = canEdit || runs(project);
  // Where it can go: projects this person can also manage. The server
  // checks both ends again.
  const moveTargets = projects
    .filter((p) => p.id === task.projectId || canEdit || runs(p))
    .sort((a, b) => a.name.localeCompare(b.name));

  async function moveToProject(projectId: number) {
    if (!task || projectId === task.projectId) return;
    const dest = projectById(projectId);
    const n = subtasks.length;
    const ok = await confirm({
      title: `Move "${task.title}" to ${dest?.name ?? "another project"}?`,
      body: [
        n > 0 ? `Its ${n} subtask${n === 1 ? "" : "s"} move${n === 1 ? "s" : ""} with it.` : null,
        task.sprintId ? "It leaves its current sprint and lands in the new project's backlog." : null,
        "Time logs, remarks, files and history stay with the task.",
      ]
        .filter(Boolean)
        .join(" "),
      confirmLabel: "Move task",
    });
    if (!ok) return;
    const res = await store.setProject(task.id, projectId);
    if (res.ok) toast.show(`Moved to ${dest?.name ?? "the new project"}.`);
    else toast.show(res.error, "error");
  }
  // Sign-off is the Person Responsible (assigner), any project Lead, or
  // a Coordinator/Admin. Doers can't approve their own work.
  const canApprove =
    canEdit ||
    me === task.responsible ||
    (project?.leads ?? []).includes(me);
  const taskAudit = store.auditLog.filter((a) => a.taskTitle === task.title);

  function reassign(name: string) {
    if (!task) return;
    const wasAssigned = task.assignees.includes(name);
    store.toggleAssignee(task.id, name);
    if (wasAssigned) return;
    if (name !== me) {
      notify({
        recipient: name,
        kind: "assigned",
        title: "Assigned to a task",
        body: task.title,
        taskId: task.id,
      });
    }
    if (name === me && task.responsible && task.responsible !== me) {
      notify({
        recipient: task.responsible,
        kind: "assigned",
        title: `${me} self-assigned to a task`,
        body: task.title,
        taskId: task.id,
      });
    }
  }

  function postRemark() {
    if (!task) return;
    const body = newRemark.trim();
    if (!body) return;
    store.addRemark(task.id, me, body);
    // Fire @-mention notifications. Skip mentioning yourself.
    const mentioned = parseMentions(body, activeFirstNames());
    for (const recipient of mentioned) {
      if (recipient === me) continue;
      notify({
        recipient,
        kind: "mention",
        title: `${me} mentioned you`,
        body: body.length > 140 ? body.slice(0, 140) + "…" : body,
        taskId: task.id,
      });
    }
    setNewRemark("");
  }

  function saveEstimate() {
    if (!task) return;
    const v = estimateEdit.trim();
    const n = v === "" ? null : Number(v);
    const valid = n === null || (Number.isFinite(n) && n >= 0);
    if (valid && n !== task.estimatedHours) {
      store.setEstimatedHours(task.id, n);
    }
    setEditingEstimate(false);
  }

  async function onFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !task) return;
    const res = await store.addAttachment(task.id, file);
    if (!res.ok) {
      toast.show(res.error, "error");
    } else {
      toast.show(`Uploaded "${file.name}".`);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex">
      <div
        className="flex-1 bg-ink-900/30 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <aside className="w-full max-w-[480px] bg-white shadow-2xl flex flex-col h-full overflow-hidden">
        <div className="px-5 py-4 border-b border-ink-200 flex items-center gap-3">
          {backLabel && (
            <button
              onClick={onClose}
              className="inline-flex items-center gap-1 -ml-1 pl-1 pr-2 py-1 rounded text-xs font-medium text-brand-blueText hover:bg-brand-blueBg shrink-0"
            >
              <ArrowLeft size={14} /> {backLabel}
            </button>
          )}
          <PriorityPicker
            value={task.priority}
            onChange={changePriority}
            readOnly={!canPlan}
          />
          {project && (
            <span
              className="pill-grey truncate max-w-[180px]"
              title={project.name}
            >
              {project.name}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1">
            <ImportantToggle
              value={task.important}
              onChange={() => store.toggleImportant(task.id)}
              readOnly={!canEdit}
            />
            <button
              onClick={async () => {
                // The Clipboard API is missing on plain-http pages and can
                // be refused; say so rather than claim the copy worked.
                try {
                  await navigator.clipboard.writeText(
                    taskLink(window.location.origin, task.id),
                  );
                  toast.show("Link copied. Paste it anywhere.");
                } catch {
                  toast.show("Couldn't copy the link in this browser.", "error");
                }
              }}
              className="tap-target p-1.5 rounded text-ink-400 hover:text-brand-blueText hover:bg-ink-100"
              aria-label="Copy link to this task"
              title="Copy link to this task"
            >
              <Link2 size={16} />
            </button>
            {canDelete && (
              <button
                onClick={async () => {
                  const ok = await confirm({
                    title: `Delete "${task.title}"?`,
                    body: "Remarks, time logs, attachments, and dependencies on this task go with it. You'll have a few seconds to undo.",
                    confirmLabel: "Delete task",
                    danger: true,
                  });
                  if (!ok) return;
                  const title = task.title;
                  const { undo } = store.deleteTaskWithUndo(task.id, (error) =>
                    toast.show(error, "error"),
                  );
                  onClose();
                  toast.show(`Deleted "${title}".`, "info", {
                    label: "Undo",
                    onClick: undo,
                  });
                }}
                className="p-1.5 rounded text-ink-400 hover:text-brand-redText hover:bg-brand-redBg"
                aria-label="Delete task"
                title="Delete task"
              >
                <Trash2 size={16} />
              </button>
            )}
            {!backLabel && (
              <button
                onClick={onClose}
                className="tap-target p-1.5 rounded hover:bg-ink-100"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 flex-wrap text-xs">
              {meta?.key && <span className="pill-grey font-mono">{meta.key}</span>}
              <span className={statusPill(task.status)}>{task.status}</span>
              {meta?.sprint ? (
                <span className="pill-blue" title={`${meta.sprint.startDate} → ${meta.sprint.endDate} (${meta.sprint.status})`}>
                  {meta.sprint.name}
                </span>
              ) : (
                <span className="pill-grey">Backlog</span>
              )}
            </div>
            {task.parentId != null && (
              <button
                type="button"
                onClick={() => store.byId(task.parentId!) && drawer.open(task.parentId!)}
                disabled={!store.byId(task.parentId)}
                className="flex items-center gap-1.5 text-xs text-ink-500 hover:text-brand-blueText disabled:hover:text-ink-500 text-left"
                title="Open the parent task"
              >
                <CornerLeftUp size={12} className="shrink-0" />
                <span className="truncate">
                  Subtask of{" "}
                  <strong className="font-medium">
                    {meta?.parent?.title ?? store.byId(task.parentId)?.title ?? `task #${task.parentId}`}
                  </strong>
                </span>
              </button>
            )}
            <h2 className="font-heading text-lg font-semibold leading-tight break-words">
              {task.title}
            </h2>
          </div>

          {(canEdit || isAssignee || canPlan) && (
            <div className="p-3 rounded-card bg-ink-50 space-y-3">
              {(canEdit || isAssignee) && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-ink-500">Status</span>
                    <StatusPicker
                      value={task.status}
                      onChange={changeStatus}
                      onBlock={() => blockDialog.requestBlock(task.id)}
                    />
                  </div>
                  <QuickActions
                    task={task}
                    isAssignee={isAssignee}
                    canEdit={canEdit}
                    onStatus={changeStatus}
                    onBlock={() => blockDialog.requestBlock(task.id)}
                  />
                </div>
              )}
              {/* Priority and project, changed the same way as status. */}
              {canPlan && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-ink-500">Priority</span>
                    <PriorityPicker value={task.priority} onChange={changePriority} />
                  </div>
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {task.parentId ? (
                      // A subtask lives in its parent's project.
                      <>
                        <span className="text-xs text-ink-500 shrink-0">Project</span>
                        <span className="text-xs text-ink-500 truncate">
                          {project?.name ?? "—"} · moves with its parent task
                        </span>
                      </>
                    ) : (
                      <>
                        <label htmlFor={projectFieldId} className="text-xs text-ink-500 shrink-0">
                          Project
                        </label>
                        <select
                          id={projectFieldId}
                          value={task.projectId}
                          onChange={(e) => void moveToProject(Number(e.target.value))}
                          className="min-w-0 flex-1 max-w-xs text-sm rounded border border-ink-200 bg-white px-2 py-1 focus:outline-none focus:ring-2 focus:ring-brand-blue"
                        >
                          {moveTargets.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {task.status === "Done" && (
            <div
              className={`p-3 rounded-card border text-sm flex items-center gap-2 flex-wrap ${
                task.approvedBy
                  ? "bg-brand-greenBg border-brand-green/30"
                  : "bg-brand-yellowBg border-brand-yellowBorder"
              }`}
            >
              {task.approvedBy ? (
                <>
                  <CheckCircle2
                    size={16}
                    className="text-brand-greenText shrink-0"
                  />
                  <span className="text-ink-900">
                    Approved by{" "}
                    <strong>{task.approvedBy}</strong>
                    {task.approvedAt && (
                      <span className="text-ink-500">
                        {" "}
                        · {task.approvedAt}
                      </span>
                    )}
                  </span>
                  {canEdit && (
                    <button
                      onClick={() => store.unapproveTask(task.id)}
                      className="ml-auto text-xs text-ink-500 hover:text-brand-redText"
                    >
                      Revoke
                    </button>
                  )}
                </>
              ) : (
                <>
                  <ShieldCheck
                    size={16}
                    className="text-brand-yellowText shrink-0"
                  />
                  <span className="text-ink-700 flex-1 min-w-0">
                    Done — needs sign-off from{" "}
                    {(project?.leads?.length ?? 0) > 0
                      ? project!.leads.join(" / ")
                      : "the Lead"}
                    {task.responsible &&
                    !(project?.leads ?? []).includes(task.responsible)
                      ? `, ${task.responsible},`
                      : ""}{" "}
                    or a Co-ordinator.
                  </span>
                  {canApprove && (
                    <button
                      onClick={() => store.approveTask(task.id, me)}
                      className="btn-primary text-xs py-1 px-3"
                    >
                      Approve
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {canEdit && (
            <Field label="Description">
              <RichTextEditor
                key={task.id}
                value={task.description ?? ""}
                onCommit={(md) => {
                  if (md !== (task.description ?? "")) {
                    store.setDescription(task.id, md);
                  }
                }}
                placeholder="What needs to be done?"
                ariaLabel="Description"
              />
            </Field>
          )}

          {!canEdit && task.description && (
            <Field label="Description">
              <RichTextEditor
                key={task.id}
                value={task.description}
                editable={false}
                ariaLabel="Description"
              />
            </Field>
          )}

          <Field
            label="Person Responsible"
            icon={<UserCheck size={14} />}
            hint="The person who assigned this task"
          >
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-brand-blue text-white grid place-items-center text-xs font-heading font-medium shrink-0">
                {(task.responsible ?? "?")[0]}
              </div>
              <span className="text-sm text-ink-900 font-medium">
                {task.responsible ?? "Unassigned"}
              </span>
            </div>
          </Field>

          <Field
            label="Person Accountable"
            icon={<Users size={14} />}
            hint="The person(s) doing the work"
          >
            <div className="flex items-center gap-2">
              <AssigneePicker
                selected={task.assignees}
                projectId={task.projectId}
                onToggle={reassign}
                readOnly={!canEdit}
              />
              <span className="text-xs text-ink-500">
                {task.assignees.join(", ") || "Unassigned"}
              </span>
            </div>
          </Field>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Start date" icon={<Calendar size={14} />}>
              {canEdit ? (
                <input
                  type="date"
                  value={task.startDate ?? ""}
                  max={task.targetDate || undefined}
                  onChange={(e) => store.setStartDate(task.id, e.target.value)}
                  className="text-xs rounded border border-ink-200 px-2 py-1 bg-white w-full"
                  aria-label="Start date"
                />
              ) : (
                <span className="text-xs text-ink-700">
                  {task.startDate ? task.startDate : "—"}
                </span>
              )}
            </Field>
            <Field label="Target date" icon={<Calendar size={14} />}>
              <DateField
                value={task.targetDate}
                onChange={(d) => store.setTargetDate(task.id, d)}
                readOnly={!canEditDate}
                label="Target date"
              />
            </Field>
            <Field label="Estimated" icon={<Clock size={14} />}>
              {canEditHours ? (
                editingEstimate ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      autoFocus
                      value={estimateEdit}
                      onChange={(e) => setEstimateEdit(e.target.value)}
                      onBlur={saveEstimate}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveEstimate();
                        if (e.key === "Escape") setEditingEstimate(false);
                      }}
                      placeholder="hrs"
                      className="w-20 px-2 py-1 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue"
                    />
                    <span className="text-xs text-ink-400">hrs</span>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      setEstimateEdit(
                        task.estimatedHours != null
                          ? String(task.estimatedHours)
                          : "",
                      );
                      setEditingEstimate(true);
                    }}
                    className="text-sm text-ink-700 hover:text-brand-blueText text-left"
                  >
                    {task.estimatedHours != null
                      ? `${task.estimatedHours} hrs`
                      : "+ Set estimate"}
                  </button>
                )
              ) : (
                <span className="text-sm text-ink-700">
                  {task.estimatedHours != null
                    ? `${task.estimatedHours} hrs`
                    : "—"}
                </span>
              )}
            </Field>
          </div>

          {((task.tags?.length ?? 0) > 0 || (task.progressPercent ?? 0) > 0 || (task.status === "Blocked" && task.blockedReason)) && (
            <div className="space-y-3">
              {(task.progressPercent ?? 0) > 0 && (
                <Field label={`Progress · ${task.progressPercent}%`}>
                  <div className="h-1.5 rounded-full bg-ink-100 overflow-hidden">
                    <div className="h-full bg-brand-blue" style={{ width: `${Math.min(100, task.progressPercent ?? 0)}%` }} />
                  </div>
                </Field>
              )}
              {task.status === "Blocked" && task.blockedReason && (
                <Field label="Blocked reason">
                  <p className="text-sm text-brand-redText">{task.blockedReason}</p>
                </Field>
              )}
              {(task.tags?.length ?? 0) > 0 && (
                <Field label="Tags" icon={<Tag size={14} />}>
                  <div className="flex flex-wrap gap-1">
                    {task.tags!.map((t) => (
                      <span key={t} className="pill-grey text-xs">{t}</span>
                    ))}
                  </div>
                </Field>
              )}
            </div>
          )}

          {subtasks.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold text-ink-700 uppercase tracking-wide mb-2 flex items-center gap-2">
                <ListTree size={12} /> Subtasks
                <span className="font-medium normal-case text-ink-400">
                  ({subtasksDone} of {subtasks.length} done)
                </span>
              </h3>
              <div className="h-1.5 rounded-full bg-ink-100 overflow-hidden mb-2">
                <div className="h-full bg-brand-green" style={{ width: `${(subtasksDone / subtasks.length) * 100}%` }} />
              </div>
              <ul className="divide-y divide-ink-100 border border-ink-100 rounded-card">
                {subtasks.map((st) => (
                  <li key={st.id}>
                    <button
                      type="button"
                      onClick={() => drawer.open(st.id)}
                      className="w-full text-left px-3 py-2 hover:bg-ink-50 flex items-start gap-2"
                    >
                      <span className={`${statusPill(st.status)} shrink-0`}>{st.status}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-ink-900 break-words">
                          {st.title.startsWith(task.title + ": ") ? st.title.slice(task.title.length + 2) : st.title}
                        </span>
                        <span className="block text-xs text-ink-500">
                          {st.assignees.join(", ") || "Unassigned"}
                          {st.startDate ? ` · from ${st.startDate}` : ""}
                          {st.targetDate ? ` · due ${st.targetDate}` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-ink-700 uppercase tracking-wide flex items-center gap-2">
                <Link2 size={12} /> Blocked by
                <span className="font-medium normal-case text-ink-400">
                  ({task.dependsOn?.length ?? 0})
                </span>
              </h3>
              {canEdit && !depPickerOpen && (
                <button
                  onClick={() => setDepPickerOpen(true)}
                  className="text-xs text-brand-blueText hover:underline inline-flex items-center gap-1"
                >
                  <Plus size={12} /> Add
                </button>
              )}
            </div>
            <ul className="space-y-1.5">
              {(task.dependsOn ?? []).map((depId) => {
                const dep = store.byId(depId);
                if (!dep) return null;
                return (
                  <li
                    key={depId}
                    className="flex items-center gap-2 text-sm py-1.5 px-2 rounded border border-ink-200"
                  >
                    <span className={statusPill(dep.status)}>{dep.status}</span>
                    <span
                      className={`flex-1 truncate ${
                        dep.status === "Done"
                          ? "line-through text-ink-400"
                          : "text-ink-900"
                      }`}
                      title={dep.title}
                    >
                      {dep.title}
                    </span>
                    {canEdit && (
                      <button
                        onClick={() => store.toggleDependency(task.id, depId)}
                        className="tap-target text-ink-400 hover:text-brand-redText"
                        aria-label="Remove dependency"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </li>
                );
              })}
              {(task.dependsOn ?? []).length === 0 && !depPickerOpen && (
                <li className="text-xs text-ink-400 italic">
                  No dependencies — this task can move on its own.
                </li>
              )}
            </ul>
            {depPickerOpen && (
              <div className="mt-2 flex items-center gap-2">
                <select
                  autoFocus
                  defaultValue=""
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    if (id) {
                      store.toggleDependency(task.id, id);
                      setDepPickerOpen(false);
                    }
                  }}
                  className="flex-1 px-2 py-1.5 rounded border border-ink-200 text-sm"
                >
                  <option value="">Choose a task to depend on…</option>
                  {store
                    .forProject(task.projectId)
                    .filter(
                      (t) =>
                        t.id !== task.id &&
                        !(task.dependsOn ?? []).includes(t.id),
                    )
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                </select>
                <button
                  onClick={() => setDepPickerOpen(false)}
                  className="text-xs text-ink-500 hover:text-ink-900 px-1"
                >
                  Cancel
                </button>
              </div>
            )}
          </section>

          <section>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-ink-700 uppercase tracking-wide flex items-center gap-2">
                <Paperclip size={12} /> Attachments
                <span className="font-medium normal-case text-ink-400">
                  ({task.attachments?.length ?? 0})
                </span>
              </h3>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="text-xs text-brand-blueText hover:underline inline-flex items-center gap-1"
              >
                <Upload size={12} /> Upload
              </button>
            </div>
            <ul className="space-y-1.5">
              {(task.attachments ?? []).map((a) => (
                <li
                  key={a.id}
                  className="flex items-center gap-2 text-sm py-1.5 px-2 rounded border border-ink-200"
                >
                  <FileText size={14} className="text-ink-400 shrink-0" />
                  <a
                    href={`/api/tasks/${task.id}/attachments/${a.id}`}
                    className="flex-1 truncate text-ink-900 hover:text-brand-blueText hover:underline"
                    title={`Download ${a.name}`}
                  >
                    {a.name}
                  </a>
                  <span className="text-xs text-ink-400 shrink-0">
                    {a.size}
                  </span>
                  <span className="text-xs text-ink-400 shrink-0 hidden sm:inline">
                    {a.uploadedBy} · {a.when}
                  </span>
                  {canEdit && (
                    <button
                      onClick={() => store.removeAttachment(task.id, a.id)}
                      className="tap-target text-ink-400 hover:text-brand-redText"
                      aria-label="Remove attachment"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </li>
              ))}
              {(task.attachments ?? []).length === 0 && (
                <li className="text-xs text-ink-400 italic">
                  No attachments yet.
                </li>
              )}
            </ul>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={onFileChosen}
            />
          </section>

          <section>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-ink-700 uppercase tracking-wide flex items-center gap-2">
                <Timer size={12} /> Time
                <span className="font-medium normal-case text-ink-400">
                  {formatDuration(totalLogged)} logged
                  {task.estimatedHours != null &&
                    ` of ${formatDuration(task.estimatedHours)} est.`}
                </span>
              </h3>
            </div>

            {canLogTime && (
              <div className="mb-3">
                <TimerControls
                  task={task}
                  canRun={canLogTime}
                  loggedHours={totalLogged}
                  active={store.activeTimer}
                  size="md"
                  onStart={() => void store.startTimer(task.id)}
                  onStop={() => void store.stopTimer(task.id)}
                  onDone={async () => {
                    const res = await store.doneTimer(task.id);
                    if (!res.ok) toast.show(res.error, "error");
                  }}
                />
              </div>
            )}

            {task.estimatedHours != null && task.estimatedHours > 0 && (
              <div className="h-1.5 bg-ink-100 rounded-full overflow-hidden mb-3">
                <div
                  className={
                    totalLogged > task.estimatedHours
                      ? "h-full bg-brand-red"
                      : "h-full bg-brand-blue"
                  }
                  style={{
                    width: `${Math.min(
                      100,
                      (totalLogged / task.estimatedHours) * 100,
                    )}%`,
                  }}
                />
              </div>
            )}

            <ul className="space-y-1.5 mb-1">
              {timeGroups.map((g) => {
                const canDeleteEntry = canEdit || g.person === me;
                const sessions = g.ids.length;
                return (
                  <li
                    key={g.key}
                    className="flex items-center gap-2 text-sm py-1 group"
                  >
                    <span className="w-16 shrink-0 font-mono font-medium text-ink-900 text-xs">
                      {formatDuration(g.hours)}
                    </span>
                    <span className="text-ink-700">{g.person}</span>
                    <span className="text-ink-400 text-xs">
                      · {sessions} session{sessions === 1 ? "" : "s"}
                    </span>
                    <span className="ml-auto text-xs text-ink-400 shrink-0">
                      {g.date}
                    </span>
                    {canDeleteEntry && (
                      <button
                        onClick={async () => {
                          const ok = await confirm({
                            title: "Remove this day's time?",
                            body: `${formatDuration(g.hours)} across ${sessions} session${sessions === 1 ? "" : "s"} on ${g.date} will be removed.`,
                            confirmLabel: "Remove",
                            danger: true,
                          });
                          if (!ok) return;
                          for (const id of g.ids) {
                            await store.deleteTimeEntry(id);
                          }
                        }}
                        className="opacity-0 group-hover:opacity-100 transition-opacity p-1 -m-1 text-ink-400 hover:text-brand-redText"
                        aria-label="Delete this day's time"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </li>
                );
              })}
              {timeGroups.length === 0 && (
                <li className="text-xs text-ink-400 italic">
                  No time logged yet.
                </li>
              )}
            </ul>
          </section>

          <section>
            <h3 className="text-xs font-semibold text-ink-700 uppercase tracking-wide mb-2 flex items-center gap-2">
              <MessageSquare size={12} /> Comments
              <span className="font-medium normal-case text-ink-400">
                ({task.remarks?.length ?? 0})
              </span>
            </h3>
            <ul className="space-y-3 mb-3">
              {(task.remarks ?? []).map((r) => {
                const idx = (task.remarks ?? []).indexOf(r);
                const canDeleteRemark = canEdit || r.author === me;
                return (
                  <li key={r.id} className="flex gap-2.5 text-sm group">
                    <div
                      className={`w-7 h-7 rounded-full text-white grid place-items-center text-xs font-heading font-medium shrink-0 ${AVATAR_COLORS[idx % AVATAR_COLORS.length]}`}
                    >
                      {initials(r.author)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="font-medium text-ink-900">
                          {r.author}
                        </span>
                        <span className="text-xs text-ink-400">{r.when}</span>
                        {canDeleteRemark && (
                          <button
                            onClick={async () => {
                              const ok = await confirm({
                                title: "Delete this comment?",
                                confirmLabel: "Delete",
                                danger: true,
                              });
                              if (ok) void store.deleteRemark(task.id, r.id);
                            }}
                            className="ml-auto opacity-0 group-hover:opacity-100 transition-opacity p-1 -m-1 text-ink-400 hover:text-brand-redText"
                            aria-label="Delete comment"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                      <p className="text-ink-700">{r.body}</p>
                    </div>
                  </li>
                );
              })}
              {(task.remarks ?? []).length === 0 && (
                <li className="text-xs text-ink-400 italic">
                  No comments yet.
                </li>
              )}
            </ul>
            {(canEdit || isAssignee) && (
              <div className="border border-ink-200 rounded-card p-2">
                <textarea
                  value={newRemark}
                  onChange={(e) => setNewRemark(e.target.value)}
                  rows={2}
                  placeholder="Add a comment…  (use @ to mention)"
                  className="w-full text-sm focus:outline-none resize-none"
                />
                <div className="flex justify-end pt-1.5 border-t border-ink-100 mt-1.5">
                  <button
                    onClick={postRemark}
                    disabled={!newRemark.trim()}
                    className="btn-primary text-xs py-1 px-3"
                  >
                    Post
                  </button>
                </div>
              </div>
            )}
          </section>

          <section>
            <h3 className="text-xs font-semibold text-ink-700 uppercase tracking-wide mb-2 flex items-center gap-2">
              <History size={12} /> Status &amp; change history
              <span className="font-medium normal-case text-ink-400">
                ({meta?.history.length ?? 0})
              </span>
            </h3>
            <ul className="space-y-2 text-xs text-ink-500">
              {!meta ? (
                <li className="italic">Loading…</li>
              ) : meta.history.length === 0 ? (
                <li className="italic">No recorded changes yet.</li>
              ) : (
                meta.history.map((h) => (
                  <li key={h.id} className="flex gap-2">
                    <span className="mt-1 w-1.5 h-1.5 rounded-full bg-ink-300 shrink-0" />
                    <span className="min-w-0">
                      <span className="font-medium text-ink-900">{h.by ?? "Someone"}</span>
                      {h.onBehalfOf && <span> for {h.onBehalfOf}</span>}{" "}
                      {historyText(h)}
                      <span className="text-ink-400"> · {fmtWhen(h.at)}</span>
                      {h.note && <span className="block text-ink-400 italic break-words">{h.note}</span>}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </section>

          <details>
            <summary className="text-xs font-semibold text-ink-700 uppercase tracking-wide cursor-pointer flex items-center gap-2">
              <History size={12} /> Activity log
              <span className="font-medium normal-case text-ink-400">
                ({taskAudit.length})
              </span>
            </summary>
            <ul className="mt-2 space-y-1.5 text-xs text-ink-500 pl-5">
              {taskAudit.length === 0 ? (
                <li className="italic">No tracked changes yet.</li>
              ) : (
                taskAudit.map((a) => (
                  <li key={a.id}>
                    <span className="font-medium text-ink-900">
                      {a.actor}
                    </span>{" "}
                    {auditVerb(a.action)}
                    {a.before && a.after && (
                      <span className="text-ink-400">
                        {" "}
                        · {a.before} → {a.after}
                      </span>
                    )}{" "}
                    · {a.when}
                  </li>
                ))
              )}
            </ul>
          </details>
        </div>
      </aside>
    </div>
  );
}

type TaskMeta = {
  key: string;
  parent: { id: number; title: string; status: string } | null;
  sprint: { id: number; name: string; status: string; startDate: string | null; endDate: string | null } | null;
  history: {
    id: number;
    at: string;
    field: string;
    old: unknown;
    new: unknown;
    by: string | null;
    onBehalfOf: string | null;
    note: string | null;
  }[];
};

/** Key, sprint, parent and change history for the open task, refetched
 *  whenever one of the task's tracked fields changes. */
function useTaskMeta(taskId: number, deps: unknown[]): TaskMeta | null {
  const [meta, setMeta] = useState<TaskMeta | null>(null);
  const depKey = JSON.stringify(deps);
  useEffect(() => {
    let live = true;
    fetch(`/api/tasks/${taskId}/history`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => live && setMeta(d))
      .catch(() => live && setMeta(null));
    return () => {
      live = false;
    };
  }, [taskId, depKey]);
  return meta;
}

const FIELD_LABELS: Record<string, string> = {
  status: "status",
  due_date: "due date",
  start_date: "start date",
  priority: "priority",
  title: "title",
  estimate_hours: "estimate",
  progress_percent: "progress",
  sprint_id: "sprint",
  parent_id: "parent task",
  assignee_ids: "assignees",
  blocked_reason: "blocked reason",
  important: "important flag",
  tags: "tags",
};

function showValue(field: string, v: unknown): string {
  if (v == null || v === "") return "none";
  if (Array.isArray(v)) return v.length ? `${v.length} selected` : "none";
  if (field === "estimate_hours") return `${v} hrs`;
  if (field === "progress_percent") return `${v}%`;
  return String(v);
}

function historyText(h: TaskMeta["history"][number]): string {
  if (h.field === "created") return "created the task";
  if (h.field === "description") return "edited the description";
  const label = FIELD_LABELS[h.field] ?? h.field.replace(/_/g, " ");
  return `changed ${label}: ${showValue(h.field, h.old)} → ${showValue(h.field, h.new)}`;
}

function fmtWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function auditVerb(action: string): string {
  switch (action) {
    case "task.status_change":
      return "changed status";
    case "task.mark_important":
      return "marked Important";
    case "task.reassign":
      return "reassigned";
    case "task.responsible_change":
      return "changed who's responsible";
    case "task.create":
      return "created task";
    case "task.approve":
      return "approved";
    default:
      return action;
  }
}

function Field({
  label,
  icon,
  hint,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  hint?: string;
  children: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <div>
      <p id={titleId} className="flex items-center gap-1.5 text-xs font-semibold text-ink-700 uppercase tracking-wide mb-1">
        {icon}
        {label}
      </p>
      {hint && <p className="text-xs text-ink-400 mb-1.5">{hint}</p>}
      {/* Names whatever control the caller puts here (a select, a picker,
          a date pair) — a <label> can only point at one input. */}
      <div role="group" aria-labelledby={titleId}>
        {children}
      </div>
    </div>
  );
}
