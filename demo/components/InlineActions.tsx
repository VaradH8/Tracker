"use client";

import { useEffect, useRef, useState } from "react";
import {
  Play,
  Check,
  Lock,
  RotateCcw,
  Calendar,
  Users,
  Star,
  Clock,
  Square,
  CheckCircle2,
} from "lucide-react";
import { Popover } from "./Popover";
import {
  priorityPill,
  statusPill,
  type Priority,
  type Status,
  type Task,
} from "@/lib/mock";
import { labelOf, useAccounts } from "@/lib/account-store";
import { projectRosterNames, useProjects } from "@/lib/projects-store";

const STATUSES: Status[] = [
  "To Do",
  "In Progress",
  "Blocked",
  "In review",
  "Hold",
  "Done",
  "Cancelled",
];
const PRIORITIES: Priority[] = ["Critical", "High", "Medium", "Low"];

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

export function StatusPicker({
  value,
  onChange,
  onBlock,
  readOnly,
}: {
  value: Status;
  onChange: (s: Status) => void;
  /** If provided, picking "Blocked" calls this instead (to collect a reason). */
  onBlock?: () => void;
  readOnly?: boolean;
}) {
  if (readOnly) {
    return <span className={statusPill(value)}>{value}</span>;
  }
  return (
    <Popover
      trigger={() => (
        <span
          className={
            statusPill(value) +
            " cursor-pointer hover:ring-2 hover:ring-brand-blue/30 transition"
          }
          title="Change status"
        >
          {value}
        </span>
      )}
    >
      {(close) => (
        <ul className="text-sm">
          {STATUSES.map((s) => (
            <li key={s}>
              <button
                onClick={() => {
                  if (s === "Blocked" && onBlock) onBlock();
                  else onChange(s);
                  close();
                }}
                className={`w-full text-left px-2 py-1.5 rounded hover:bg-ink-100 flex items-center gap-2 ${
                  value === s ? "bg-brand-blueBg" : ""
                }`}
              >
                <span className={statusPill(s)}>{s}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}

export function PriorityPicker({
  value,
  onChange,
  readOnly,
}: {
  value: Priority;
  onChange: (p: Priority) => void;
  readOnly?: boolean;
}) {
  if (readOnly) {
    return <span className={priorityPill(value)}>{value}</span>;
  }
  return (
    <Popover
      label={`Priority: ${value}. Change priority`}
      trigger={() => (
        <span
          className={
            priorityPill(value) +
            " cursor-pointer hover:ring-2 hover:ring-brand-blue/30 transition"
          }
          title="Change priority"
        >
          {value}
        </span>
      )}
    >
      {(close) => (
        <ul className="text-sm">
          {PRIORITIES.map((p) => (
            <li key={p}>
              <button
                onClick={() => {
                  onChange(p);
                  close();
                }}
                className={`w-full text-left px-2 py-1.5 rounded hover:bg-ink-100 flex items-center gap-2 ${
                  value === p ? "bg-brand-blueBg" : ""
                }`}
              >
                <span className={priorityPill(p)}>{p}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}

export function DateField({
  value,
  onChange,
  readOnly,
  label,
}: {
  /** null when no date is set — rendered as a prompt to pick one, never
   *  as a stand-in date. */
  value: string | null;
  onChange: (d: string) => void;
  readOnly?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const formatted = value ? formatRelativeDate(value) : "Set date";
  const tone = value
    ? relativeTone(value)
    : { text: "text-ink-400 italic" };
  const title = value
    ? label
      ? `${label}: ${value}`
      : value
    : `No ${(label ?? "target date").toLowerCase()} set`;

  // Nothing to show and nothing to click — an undated read-only field
  // stays blank rather than displaying a date that doesn't exist.
  if (readOnly && !value) {
    return <span className="text-xs text-ink-400">—</span>;
  }

  return (
    <span
      className={
        readOnly
          ? `inline-flex items-center gap-1 text-xs ${tone.text}`
          : `inline-flex items-center gap-1 text-xs ${tone.text} hover:underline cursor-pointer`
      }
      title={title}
    >
      <button
        type="button"
        disabled={readOnly}
        onClick={(e) => {
          e.stopPropagation();
          ref.current?.showPicker?.();
          ref.current?.focus();
        }}
        className="inline-flex items-center gap-1"
      >
        <Calendar size={11} />
        {formatted}
      </button>
      <input
        ref={ref}
        type="date"
        value={value ?? ""}
        disabled={readOnly}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        className="sr-only"
        aria-label={label ?? "Target date"}
      />
    </span>
  );
}

export function ImportantToggle({
  value,
  onChange,
  readOnly,
}: {
  value: boolean;
  onChange: (next: boolean) => void;
  readOnly?: boolean;
}) {
  if (readOnly && !value) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (!readOnly) onChange(!value);
      }}
      disabled={readOnly}
      className={`tap-target p-1 -m-1 rounded ${readOnly ? "" : "hover:bg-brand-yellowBg"}`}
      title={
        readOnly
          ? "Important — pinned to org dashboard"
          : value
            ? "Click to unpin from org dashboard"
            : "Pin to org dashboard"
      }
      aria-label="Toggle Important"
    >
      <Star
        size={14}
        className={
          value
            ? "text-brand-yellowText fill-brand-yellow"
            : "text-ink-400 hover:text-brand-yellowText"
        }
      />
    </button>
  );
}

export function AssigneePicker({
  selected,
  onToggle,
  readOnly,
  projectId,
}: {
  selected: string[];
  onToggle: (name: string) => void;
  readOnly?: boolean;
  /** The task's project: only people on its roster are offered. */
  projectId: number;
}) {
  if (readOnly) {
    return (
      <div className="flex -space-x-1.5">
        {selected.slice(0, 3).map((a, i) => (
          <Avatar key={a} name={a} colorIdx={i} />
        ))}
        {selected.length > 3 && (
          <div className="w-6 h-6 rounded-full border-2 border-white grid place-items-center text-xs font-medium bg-ink-100 text-ink-700">
            +{selected.length - 3}
          </div>
        )}
      </div>
    );
  }

  return (
    <Popover
      trigger={() => (
        <div
          className="flex -space-x-1.5 cursor-pointer hover:opacity-80"
          title="Click to change assignees"
        >
          {selected.length === 0 ? (
            <span className="inline-flex items-center gap-1 text-xs text-ink-400 hover:text-brand-blueText">
              <Users size={12} /> Assign
            </span>
          ) : (
            selected
              .slice(0, 3)
              .map((a, i) => <Avatar key={a} name={a} colorIdx={i} />)
          )}
          {selected.length > 3 && (
            <div className="w-6 h-6 rounded-full border-2 border-white grid place-items-center text-xs font-medium bg-ink-100 text-ink-700">
              +{selected.length - 3}
            </div>
          )}
        </div>
      )}
    >
      {() => (
        <AssigneeMenu selected={selected} onToggle={onToggle} projectId={projectId} />
      )}
    </Popover>
  );
}

function AssigneeMenu({
  selected,
  onToggle,
  projectId,
}: {
  selected: string[];
  onToggle: (name: string) => void;
  projectId: number;
}) {
  const [q, setQ] = useState("");
  const { accounts, current } = useAccounts();
  const { projectById } = useProjects();
  // Only people on the task's project are listed, whatever their role
  // (an Admin on the roster included). A Co-ordinator is listed first,
  // since taking a task on themselves is how they track their own work.
  // Anyone already on the task stays listed even if they have left the
  // project or been deactivated, so they can still be taken off.
  const roster = new Set(projectRosterNames(projectById(projectId)));
  const selfId = current?.role === "Coordinator" ? current.id : null;
  const people = accounts
    .filter(
      (a) =>
        (a.active && roster.has(labelOf(a))) || selected.includes(labelOf(a)),
    )
    .filter((a) => a.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.id === selfId) - Number(a.id === selfId));

  return (
    <div className="min-w-[240px]">
      <div className="px-2.5 py-1.5 text-xs text-ink-500 border-b border-ink-100 flex items-center justify-between">
        <span>
          {selected.length === 0
            ? "Pick one or more people"
            : `${selected.length} assigned — tap to add or remove`}
        </span>
      </div>
      <div className="p-1.5 border-b border-ink-100">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search people…"
          className="w-full px-2 py-1 text-sm rounded border border-ink-200 focus:outline-none focus:ring-2 focus:ring-brand-blue"
        />
      </div>
      <ul className="text-sm max-h-56 overflow-y-auto py-1">
        {people.length === 0 && (
          <li className="px-3 py-2 text-xs text-ink-400 italic">
            No one on this project matches.
          </li>
        )}
        {people.map((a, i) => {
          const first = labelOf(a);
          const checked = selected.includes(first);
          return (
            <li key={a.id}>
              <button
                onClick={() => onToggle(first)}
                className="w-full text-left px-2 py-1.5 rounded hover:bg-ink-100 flex items-center gap-2"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  readOnly
                  className="accent-brand-blue"
                />
                <Avatar name={first} colorIdx={i} size="sm" />
                <span className="flex-1">
                  {a.name}
                  {a.id === selfId && (
                    <span className="text-ink-400"> (you)</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Avatar({
  name,
  colorIdx,
  size = "md",
}: {
  name: string;
  colorIdx: number;
  size?: "sm" | "md";
}) {
  const dim = size === "sm" ? "w-5 h-5 text-xs" : "w-6 h-6 text-xs";
  return (
    <div
      title={name}
      className={`${dim} rounded-full border-2 border-white grid place-items-center font-heading font-medium text-white ${AVATAR_COLORS[colorIdx % AVATAR_COLORS.length]}`}
    >
      {initials(name)}
    </div>
  );
}

type QuickButton = {
  label: string;
  tip: string;
  icon: typeof Play;
  tone: string;
  next: Status | "BLOCK";
};

export function QuickActions({
  task,
  onStatus,
  onBlock,
  isAssignee,
  canEdit,
}: {
  task: Task;
  onStatus: (s: Status) => void;
  /** Picking "Block" calls this (to collect a reason) instead of onStatus. */
  onBlock?: () => void;
  isAssignee: boolean;
  canEdit: boolean;
}) {
  const allowed = isAssignee || canEdit;
  if (!allowed) return null;

  const buttons: QuickButton[] = [];
  switch (task.status) {
    case "To Do":
      buttons.push({
        label: "Start",
        tip: "Move to In Progress",
        icon: Play,
        tone: "text-brand-blueText hover:bg-brand-blueBg",
        next: "In Progress",
      });
      break;
    case "In Progress":
      buttons.push({
        label: "Review",
        tip: "Send to In review",
        icon: Check,
        tone: "text-brand-yellowText hover:bg-brand-yellowBg",
        next: "In review",
      });
      buttons.push({
        label: "Block",
        tip: "Mark as Blocked",
        icon: Lock,
        tone: "text-brand-redText hover:bg-brand-redBg",
        next: "BLOCK",
      });
      break;
    case "In review":
      // Reviewing a submitted task is a checker's job: only Admin / Lead /
      // Co-ordinator can sign it off as reviewed → Done. The doer can
      // still pull it back if they submitted by mistake.
      if (canEdit) {
        buttons.push({
          label: "Mark reviewed",
          tip: "Reviewed — mark as Done",
          icon: CheckCircle2,
          tone: "text-brand-greenText hover:bg-brand-greenBg",
          next: "Done",
        });
      }
      buttons.push({
        label: "Back",
        tip: "Move back to In Progress",
        icon: RotateCcw,
        tone: "text-ink-500 hover:bg-ink-100",
        next: "In Progress",
      });
      break;
    case "Blocked":
      buttons.push({
        label: "Unblock",
        tip: "Move back to In Progress",
        icon: Play,
        tone: "text-brand-blueText hover:bg-brand-blueBg",
        next: "In Progress",
      });
      break;
    case "Hold":
      buttons.push({
        label: "Resume",
        tip: "Take off hold: move back to To Do",
        icon: Play,
        tone: "text-brand-blueText hover:bg-brand-blueBg",
        next: "To Do",
      });
      break;
    case "Done":
    case "Cancelled":
      buttons.push({
        label: "Reopen",
        tip: "Move back to In Progress",
        icon: RotateCcw,
        tone: "text-ink-500 hover:bg-ink-100",
        next: "In Progress",
      });
      break;
  }

  return (
    <div className="flex items-center gap-0.5">
      {buttons.map((b) => {
        const Icon = b.icon;
        return (
          <button
            key={b.label}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (b.next === "BLOCK") {
                if (onBlock) onBlock();
                else onStatus("Blocked");
              } else {
                onStatus(b.next);
              }
            }}
            title={b.tip}
            className={`px-1.5 py-0.5 rounded text-xs font-medium inline-flex items-center gap-1 ${b.tone}`}
          >
            <Icon size={11} /> {b.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Format a duration (in hours, possibly a tiny fraction) as a clean
 * h/m/s string. 0.0049h becomes "17s", 1.5h becomes "1h 30m", etc.
 * Keeps each segment to two digits so the badge never gets ugly-wide.
 */
export function formatDuration(hours: number): string {
  const total = Math.max(0, Math.floor(hours * 3600));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
  return `${String(s).padStart(2, "0")}s`;
}

/**
 * Live total-time display for a running timer. Updates every second.
 * Shows the *cumulative* time spent on the task — previously closed
 * intervals plus the currently open one — so the user sees one number
 * instead of two ("5s logged" + "01m 30s running" was confusing).
 */
function ElapsedTimer({
  startedAt,
  baseHours = 0,
}: {
  startedAt: string;
  baseHours?: number;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const ms = Math.max(0, now - new Date(startedAt).getTime());
  return (
    <span className="font-mono">
      {formatDuration(baseHours + ms / 3_600_000)}
    </span>
  );
}

/**
 * Start / Stop / Done controls for a task. Replaces the old manual
 * "+2h today" log popover — users now click Start to begin timing,
 * Stop to pause (resume by clicking Start again, even days later),
 * and Done to finish the task (stops the timer + marks status Done).
 */
export function TimerControls({
  task,
  canRun,
  loggedHours,
  active,
  onStart,
  onStop,
  onDone,
  size = "sm",
}: {
  task: Task;
  canRun: boolean;
  loggedHours: number;
  active: { taskId: number; startedAt: string } | null;
  onStart: () => void;
  onStop: () => void;
  onDone: () => void;
  size?: "sm" | "md";
}) {
  const running = active?.taskId === task.id;
  const elseTimed = !!active && active.taskId !== task.id;
  const isDone = task.status === "Done";

  const loggedLabel = formatDuration(loggedHours);

  if (!canRun) {
    return loggedHours > 0 ? (
      <span className="inline-flex items-center gap-1 text-xs text-ink-500">
        <Clock size={11} /> {loggedLabel}
      </span>
    ) : null;
  }

  if (isDone) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-ink-500">
        <Clock size={11} /> {loggedLabel}
      </span>
    );
  }

  const btnCls =
    size === "md"
      ? "inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium"
      : "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium";

  return (
    <div className="inline-flex items-center gap-1">
      {/* When the timer is NOT running, show the cumulative logged total.
          While running, the Stop button's live counter already shows the
          cumulative total (banked time + this session counting up from it),
          so we hide this chip to avoid two competing clocks. */}
      {!running && loggedHours > 0 && (
        <span
          className="inline-flex items-center gap-1 text-xs text-ink-400"
          title={`${loggedLabel} logged total`}
        >
          <Clock size={11} /> {loggedLabel}
        </span>
      )}
      {running ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStop();
          }}
          className={`${btnCls} bg-brand-redText text-white hover:bg-brand-redHover`}
          title="Stop the timer (resume later with Start)"
        >
          <Square size={11} fill="currentColor" />
          <ElapsedTimer startedAt={active.startedAt} baseHours={loggedHours} />
        </button>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStart();
          }}
          className={`${btnCls} text-brand-blueText hover:bg-brand-blueBg`}
          title={
            elseTimed
              ? "You're timing another task. Starting here will stop that one."
              : "Start timing"
          }
        >
          <Play size={11} fill="currentColor" /> Start
        </button>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDone();
        }}
        className={`${btnCls} text-brand-greenText hover:bg-brand-greenBg`}
        title="Stop the timer and mark this task Done"
      >
        <CheckCircle2 size={11} /> Done
      </button>
    </div>
  );
}

/**
 * Legacy quick-log popover (kept for admin corrections only).
 */
export function TimeLogChip({
  loggedHours,
  estimatedHours,
  canLog,
  onLog,
}: {
  loggedHours: number;
  estimatedHours?: number | null;
  canLog: boolean;
  onLog: (hours: number) => void;
}) {
  const over =
    estimatedHours != null && estimatedHours > 0 && loggedHours > estimatedHours;

  if (!canLog) {
    if (loggedHours <= 0) return null;
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs ${
          over ? "text-brand-redText" : "text-ink-500"
        }`}
        title={`${formatDuration(loggedHours)} logged${
          estimatedHours != null ? ` of ${estimatedHours}h estimated` : ""
        }`}
      >
        <Clock size={11} />
        {formatDuration(loggedHours)}
      </span>
    );
  }

  return (
    <Popover
      trigger={() => (
        <span
          className={`inline-flex items-center gap-1 text-xs cursor-pointer hover:underline ${
            over
              ? "text-brand-redText"
              : "text-ink-500 hover:text-brand-blueText"
          }`}
          title={
            loggedHours > 0
              ? `${formatDuration(loggedHours)} logged — click to log more`
              : "Log time on this task"
          }
        >
          <Clock size={12} />
          {loggedHours > 0 && formatDuration(loggedHours)}
        </span>
      )}
    >
      {(close) => (
        <QuickLogMenu
          onLog={(h) => {
            onLog(h);
            close();
          }}
        />
      )}
    </Popover>
  );
}

function QuickLogMenu({ onLog }: { onLog: (hours: number) => void }) {
  const [custom, setCustom] = useState("");
  const presets = [0.5, 1, 2, 4];

  return (
    <div className="min-w-[208px]">
      <div className="px-2 py-1 text-xs text-ink-400 uppercase tracking-wide font-semibold">
        Log time — today
      </div>
      <div className="flex flex-wrap gap-1 px-1 py-1">
        {presets.map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => onLog(h)}
            className="px-2.5 py-1 rounded border border-ink-200 text-xs font-medium hover:bg-brand-blueBg hover:border-brand-blue hover:text-brand-blueText"
          >
            +{h}h
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const h = Number(custom);
          if (h > 0) onLog(h);
        }}
        className="flex items-center gap-1 px-1 pt-1"
      >
        <input
          type="number"
          step="0.5"
          min="0"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Custom hours"
          className="flex-1 w-full px-2 py-1 rounded border border-ink-200 text-xs focus:outline-none focus:ring-2 focus:ring-brand-blue"
        />
        <button
          type="submit"
          disabled={!Number(custom)}
          className="btn-primary text-xs py-1 px-2.5 disabled:opacity-50"
        >
          Log
        </button>
      </form>
    </div>
  );
}

function formatRelativeDate(iso: string): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(iso + "T00:00:00");
  const diff = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
  );
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1 && diff <= 6) return `in ${diff}d`;
  if (diff < -1 && diff >= -6) return `${-diff}d ago`;
  // Far from today — show the canonical "25 June 2026" form.
  return target.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function relativeTone(iso: string): { text: string } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(iso + "T00:00:00");
  const diff = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
  );
  if (diff < 0) return { text: "text-brand-redText font-medium" };
  if (diff === 0) return { text: "text-brand-blueText font-medium" };
  if (diff === 1) return { text: "text-ink-700" };
  return { text: "text-ink-500" };
}
