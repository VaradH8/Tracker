"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, ChevronDown, Network, UserMinus, UserPlus, Users2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmDialog";
import { inputCls } from "@/components/performance/ReviewParts";
import { ROLE_LABELS, type Role } from "@/lib/role";
import { buildOrgTree, descendantIds, type OrgNode, type OrgPerson } from "@/lib/org-tree";

type Data = { canEdit: boolean; people: OrgPerson[] };
type Dialog = { kind: "add" } | { kind: "move"; person: OrgPerson };

// A custom role's name (lib/custom-roles.ts) is shown in place of the
// built-in role it works as.
const roleLabel = (p: { role: string; roleLabel?: string | null }) =>
  p.roleLabel || (ROLE_LABELS[p.role as Role] ?? p.role);

export default function OrgChartPage() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toast = useToast();
  const confirm = useConfirm();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/our-team", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setData((await res.json()) as Data);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const people = useMemo(() => data?.people ?? [], [data]);
  const tree = useMemo(() => buildOrgTree(people), [people]);
  const canEdit = !!data?.canEdit;
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? "no one";

  // Everyone who has reports: what "Collapse all" folds away.
  const managerIds = useMemo(() => new Set(people.filter((p) => people.some((x) => x.managerId === p.id)).map((p) => p.id)), [people]);

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function remove(p: OrgNode | OrgPerson) {
    const manager = p.managerId ? people.find((x) => x.id === p.managerId) : null;
    const reports = people.filter((x) => x.managerId === p.id).length;
    const moveTo = manager ? manager.name : "no Reporting Manager (they will show as roots or Not placed yet)";
    const ok = await confirm({
      title: `Remove ${p.name} from the hierarchy?`,
      body:
        `${p.name} has left the organisation. Their account will be deactivated (their tasks and history stay). ` +
        (reports > 0
          ? `Their ${reports} direct report${reports === 1 ? "" : "s"} will move to ${moveTo}.`
          : "They have no direct reports."),
      confirmLabel: "Deactivate and remove",
      danger: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/our-team/${p.id}`, { method: "DELETE" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return toast.show(body.error ?? "Couldn't remove them.", "error");
    toast.show(`${p.name} was removed from the hierarchy.`);
    await load();
  }

  async function setManager(id: string, managerId: string | null): Promise<string | null> {
    const res = await fetch(`/api/our-team/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ managerId }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return body.error ?? "Couldn't save that.";
    await load();
    return null;
  }

  return (
    <AppShell>
      <div className="max-w-container-wide mx-auto px-6 py-8">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-heading text-3xl font-semibold">Our Team</h1>
            <p className="text-sm text-ink-500 mt-1">
              Who reports to whom. {canEdit ? "You can place people and change their manager." : "Read-only."}
            </p>
          </div>
          {canEdit && (
            <button className="btn-primary gap-2" onClick={() => setDialog({ kind: "add" })}>
              <UserPlus size={16} aria-hidden="true" /> Add to hierarchy
            </button>
          )}
        </header>

        {failed && (
          <div role="alert" className="card p-5 text-sm text-ink-700">
            Couldn&apos;t load the hierarchy.{" "}
            <button className="underline text-brand-blueText" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
        {!data && !failed && <div className="card p-5 text-sm text-ink-500">Loading…</div>}

        {data && (
          <div className="grid grid-cols-1 gap-6">
            <section className="card p-5" aria-labelledby="org-tree-h">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 id="org-tree-h" className="font-heading text-base font-semibold flex items-center gap-2">
                  <Network size={16} className="text-brand-blueText" aria-hidden="true" /> Reporting lines
                </h2>
                {tree.roots.length > 0 && (
                  <span className="flex gap-1">
                    <button className="btn-ghost text-xs px-3" onClick={() => setCollapsed(new Set())}>
                      Expand all
                    </button>
                    <button className="btn-ghost text-xs px-3" onClick={() => setCollapsed(new Set(managerIds))}>
                      Collapse all
                    </button>
                  </span>
                )}
              </div>
              {tree.roots.length === 0 ? (
                <p className="text-sm text-ink-500">No one is in the hierarchy yet.</p>
              ) : (
                // Wide teams scroll sideways; the tree is centred when it fits.
                <div className="overflow-x-auto pb-2">
                  <div className="family-tree inline-block min-w-full py-2">
                <ul aria-label="Reporting lines">
                  {tree.roots.map((n) => (
                    <TreeNode
                      key={n.id}
                      node={n}
                      collapsed={collapsed}
                      toggle={toggle}
                      canEdit={canEdit}
                      onMove={(p) => setDialog({ kind: "move", person: p })}
                      onRemove={remove}
                    />
                  ))}
                </ul>
                  </div>
                </div>
              )}
            </section>

            <section className="card p-5" aria-labelledby="org-unplaced-h">
              <h2 id="org-unplaced-h" className="font-heading text-base font-semibold mb-1 flex items-center gap-2">
                <Users2 size={16} className="text-brand-blueText" aria-hidden="true" /> Not placed yet
              </h2>
              <p className="text-xs text-ink-500 mb-3">Active people with no Reporting Manager.</p>
              {tree.unplaced.length === 0 ? (
                <p className="text-sm text-ink-500">Everyone is placed.</p>
              ) : (
                <ul className="divide-y divide-ink-100">
                  {tree.unplaced.map((p) => (
                    <li key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <PersonLabel p={p} />
                      {canEdit && (
                        <span className="flex gap-1">
                          <button
                            className="btn-ghost border border-ink-200 text-xs px-3"
                            onClick={() => setDialog({ kind: "move", person: p })}
                          >
                            Choose manager
                          </button>
                          <RemoveButton name={p.name} onClick={() => void remove(p)} />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>

      {dialog && (
        <PlaceDialog
          dialog={dialog}
          people={people}
          onClose={() => setDialog(null)}
          onSave={async (id, managerId) => {
            const err = await setManager(id, managerId);
            if (err) return err;
            toast.show(`${nameOf(id)} now reports to ${nameOf(managerId)}.`);
            setDialog(null);
            return null;
          }}
        />
      )}
    </AppShell>
  );
}

function PersonLabel({ p }: { p: OrgPerson }) {
  return (
    <span className="min-w-0">
      <span className="text-sm font-medium text-ink-900">{p.name}</span>
      <span className="block text-xs text-ink-500">
        {[roleLabel(p), p.designation].filter(Boolean).join(" · ")}
      </span>
    </span>
  );
}

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      className="btn-ghost border border-ink-200 text-xs px-3 text-brand-redText"
      onClick={onClick}
      aria-label={`Remove ${name} (left the org)`}
    >
      <UserMinus size={14} aria-hidden="true" className="mr-1" /> Remove (left the org)
    </button>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function IconButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`tap-target grid place-items-center h-7 w-7 rounded border border-ink-200 hover:bg-ink-100 ${
        danger ? "text-brand-redText" : "text-ink-700"
      }`}
    >
      {children}
    </button>
  );
}

/** Up to two project names on a person's box; the rest as "+N", all in the tooltip. */
function Projects({ projects }: { projects: { id: number; name: string }[] }) {
  if (projects.length === 0) return null;
  const shown = projects.slice(0, 2);
  const all = projects.map((p) => p.name).join(", ");
  return (
    <p className="mt-2 flex flex-wrap justify-center gap-1" title={`Projects: ${all}`} aria-label={`Projects: ${all}`}>
      {shown.map((p) => (
        <span key={p.id} className="pill-blue max-w-full truncate">
          {p.name}
        </span>
      ))}
      {projects.length > shown.length && <span className="pill-grey">+{projects.length - shown.length}</span>}
    </p>
  );
}

/** One person as a box in the family tree, with their reports below. */
function TreeNode({
  node,
  collapsed,
  toggle,
  canEdit,
  onMove,
  onRemove,
}: {
  node: OrgNode;
  collapsed: Set<string>;
  toggle: (id: string) => void;
  canEdit: boolean;
  onMove: (p: OrgPerson) => void;
  onRemove: (p: OrgNode) => void;
}) {
  const hasReports = node.reports.length > 0;
  const open = !collapsed.has(node.id);
  const head = node.role === "Admin";
  const sub = [roleLabel(node), node.designation].filter(Boolean).join(" · ");
  return (
    <li>
      <div className={`card w-48 p-3 text-center ${head ? "border-2 border-brand-blue" : ""}`}>
        <span
          aria-hidden="true"
          className={`mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full text-sm font-semibold ${
            head ? "bg-brand-blue text-white" : "bg-brand-blueBg text-brand-blueText"
          }`}
        >
          {initials(node.name)}
        </span>
        <p className="text-sm font-medium text-ink-900 truncate" title={node.name}>
          {node.name}
        </p>
        <p className="text-xs text-ink-500 truncate" title={sub}>
          {sub}
        </p>
        <Projects projects={node.projects ?? []} />
        {hasReports && (
          <button
            onClick={() => toggle(node.id)}
            aria-expanded={open}
            aria-label={`${open ? "Hide" : "Show"} ${node.name}'s reports`}
            className="tap-target mt-2 inline-flex items-center gap-1 rounded-pill bg-ink-100 px-3 py-1 text-xs font-medium text-ink-700 hover:bg-ink-200"
          >
            {node.reports.length} report{node.reports.length === 1 ? "" : "s"}
            {node.totalReports > node.reports.length ? ` · ${node.totalReports} in all` : ""}
            <ChevronDown size={14} aria-hidden="true" className={open ? "rotate-180" : ""} />
          </button>
        )}
        {canEdit && (
          <div className="mt-2 flex justify-center gap-1">
            <IconButton label={`Change manager for ${node.name}`} onClick={() => onMove(node)}>
              <ArrowLeftRight size={14} aria-hidden="true" />
            </IconButton>
            <IconButton label={`Remove ${node.name} (left the org)`} onClick={() => onRemove(node)} danger>
              <UserMinus size={14} aria-hidden="true" />
            </IconButton>
          </div>
        )}
      </div>
      {hasReports && open && (
        <ul aria-label={`Reports of ${node.name}`}>
          {node.reports.map((c) => (
            <TreeNode
              key={c.id}
              node={c}
              collapsed={collapsed}
              toggle={toggle}
              canEdit={canEdit}
              onMove={onMove}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function PlaceDialog({
  dialog,
  people,
  onClose,
  onSave,
}: {
  dialog: Dialog;
  people: OrgPerson[];
  onClose: () => void;
  onSave: (id: string, managerId: string | null) => Promise<string | null>;
}) {
  const isAdd = dialog.kind === "add";
  const fixed = dialog.kind === "move" ? dialog.person : null;
  const unplaced = useMemo(() => buildOrgTree(people).unplaced.filter((p) => p.role !== "Admin"), [people]);
  const [personId, setPersonId] = useState(fixed?.id ?? "");
  const [managerId, setManagerId] = useState(fixed?.managerId ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Managers: active Admins and Leads (only Admins for an Admin), never the
  // person or anyone below them.
  const blocked = useMemo(() => (personId ? descendantIds(people, personId) : new Set<string>()), [people, personId]);
  const personIsAdmin = people.find((p) => p.id === personId)?.role === "Admin";
  const managers = people.filter(
    (p) =>
      (p.role === "Admin" || (!personIsAdmin && p.role === "Lead")) && p.id !== personId && !blocked.has(p.id),
  );

  async function save() {
    setBusy(true);
    setError("");
    const err = await onSave(personId, managerId || null);
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <Modal title={isAdd ? "Add to hierarchy" : `Change manager for ${fixed?.name}`} onClose={onClose}>
      <p className="text-sm text-ink-500 mb-4">
        {isAdd
          ? "Place someone who has an account but no Reporting Manager yet."
          : "Their direct reports (and theirs) stay with them and move along."}
      </p>
      {isAdd && (
        <div className="mb-3">
          <label htmlFor="org-person" className="block text-xs font-medium text-ink-700 mb-1.5">
            Person
          </label>
          <select id="org-person" className={`${inputCls} w-full`} value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="">Choose someone…</option>
            {unplaced.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({roleLabel(p)})
              </option>
            ))}
          </select>
          <p className="text-xs text-ink-500 mt-1">
            Not in the list? Create their account first in{" "}
            <Link href="/users" className="underline text-brand-blueText">
              Users
            </Link>
            .
          </p>
        </div>
      )}
      <div className="mb-4">
        <label htmlFor="org-manager" className="block text-xs font-medium text-ink-700 mb-1.5">
          Reporting Manager
        </label>
        <select id="org-manager" className={`${inputCls} w-full`} value={managerId} onChange={(e) => setManagerId(e.target.value)}>
          <option value="">{isAdd ? "Choose a manager…" : "No manager"}</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} ({roleLabel(m)})
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="text-sm text-brand-redText mb-3">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn-primary" disabled={busy || !personId || (isAdd && !managerId)} onClick={() => void save()}>
          Save
        </button>
      </div>
    </Modal>
  );
}
