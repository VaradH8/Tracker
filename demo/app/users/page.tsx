"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  ScrollText,
  UserX,
  UserCheck,
  Pencil,
  Copy,
  KeyRound,
  Trash2,
  AlertTriangle,
  Tags,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyState } from "@/components/EmptyState";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmDialog";
import { ROLE_LABELS, roleLabelOf, type Role } from "@/lib/role";
import { CUSTOM_ROLE_BASES, CUSTOM_ROLE_NAME_MAX } from "@/lib/custom-roles";
import {
  useAccounts,
  DEMO_DEFAULT_PASSWORD,
  type Account,
} from "@/lib/account-store";

const ROLES: Role[] = [
  "Admin",
  "Lead",
  "Coordinator",
  "HR",
  "BusinessDeveloper",
  "Developer",
];

/** A role an Admin added: a name over a built-in role's access. */
type CustomRole = { id: number; name: string; baseRole: Role; people: number };

/** <select> value for a role: a built-in role's name, or "custom:<id>". */
const roleValue = (a: Pick<Account, "role" | "customRoleId">) =>
  a.customRoleId ? `custom:${a.customRoleId}` : a.role;

/** Reads a <select> value back into what the server takes. A custom role
 *  is sent with its base role; the server re-derives the base itself. */
function parseRoleValue(
  value: string,
  customRoles: CustomRole[],
): { role: Role; customRoleId: number | null; label: string } | null {
  if (value.startsWith("custom:")) {
    const custom = customRoles.find((r) => r.id === Number(value.slice(7)));
    return custom
      ? { role: custom.baseRole, customRoleId: custom.id, label: custom.name }
      : null;
  }
  return ROLES.includes(value as Role)
    ? { role: value as Role, customRoleId: null, label: ROLE_LABELS[value as Role] }
    : null;
}

/** The options of a role <select>: built-in roles, then the added ones. */
function RoleOptions({ roles, customRoles }: { roles: Role[]; customRoles: CustomRole[] }) {
  return (
    <>
      {roles.map((r) => (
        <option key={r} value={r}>
          {ROLE_LABELS[r]}
        </option>
      ))}
      {customRoles.length > 0 && (
        <optgroup label="Added roles">
          {customRoles.map((r) => (
            <option key={r.id} value={`custom:${r.id}`}>
              {r.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

export default function UsersPage() {
  const { accounts, current, createAccount, updateAccount, deleteAccount, refreshAccounts } =
    useAccounts();
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [rolesOpen, setRolesOpen] = useState(false);
  const loadRoles = useCallback(async () => {
    const res = await fetch("/api/roles", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const body = (await res.json().catch(() => ({}))) as { roles?: CustomRole[] };
    setCustomRoles(body.roles ?? []);
  }, []);
  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "All" | "Active" | "Deactivated"
  >("All");
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [resetting, setResetting] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const toast = useToast();
  const confirm = useConfirm();

  // Admin and HR both manage people here. HR can't touch Admin accounts,
  // hand out the Admin role, change their own role, delete anyone or set
  // hourly rates — the server enforces all of it; this only hides it.
  const viewerIsAdmin = current?.role === "Admin" || !!current?.isAdmin;
  const roleOptions = viewerIsAdmin ? ROLES : ROLES.filter((r) => r !== "Admin");
  const isLocked = (a: Account) => !viewerIsAdmin && (a.role === "Admin" || !!a.isAdmin);
  const managers = reportingManagerOptions(accounts);
  const managerName = (id: string | null | undefined) =>
    (id && accounts.find((a) => a.id === id)?.name) || "";

  const visible = accounts
    .filter((a) => {
      if (statusFilter === "All") return true;
      if (statusFilter === "Active") return a.active;
      return !a.active;
    })
    .filter((a) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q)
      );
    });

  async function changeRole(id: string, value: string) {
    const a = accounts.find((x) => x.id === id);
    const next = parseRoleValue(value, customRoles);
    if (!a || !next || roleValue(a) === value) return;
    // An added role only renames things when its base is the role the
    // person already has; say which it is so the Admin isn't surprised.
    const sameAccess = a.role === next.role;
    const ok = await confirm({
      title: `Change ${a.name}'s role?`,
      body: sameAccess
        ? `${a.name} will go from ${roleLabelOf(a)} to ${next.label}. What they can see and do stays the same.`
        : `${a.name} will go from ${roleLabelOf(a)} to ${next.label}${
            next.customRoleId ? `, which works as ${ROLE_LABELS[next.role]}` : ""
          }. This changes what they can see and do.`,
      confirmLabel: `Make ${next.label}`,
    });
    if (!ok) return;
    const r = await updateAccount(id, { role: next.role, customRoleId: next.customRoleId });
    if (!r.ok) {
      toast.show(r.error, "error");
      return;
    }
    toast.show(`${a.name} is now ${next.label}.`);
    void loadRoles();
  }

  function toggleActive(a: Account) {
    updateAccount(a.id, { active: !a.active });
    toast.show(
      a.active
        ? `${a.name} deactivated. They can't sign in.`
        : `${a.name} reactivated.`,
      a.active ? "info" : "success",
    );
  }

  return (
    <AppShell>
      <div className="max-w-container mx-auto px-6 py-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="font-heading text-3xl font-semibold">Users</h1>
            <p className="text-sm text-ink-500 mt-1">
              {accounts.filter((a) => a.active).length} active ·{" "}
              {accounts.filter((a) => !a.active).length} deactivated
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {viewerIsAdmin && (
              <button onClick={() => setRolesOpen(true)} className="btn-ghost border border-ink-200">
                <Tags size={16} className="mr-1.5" aria-hidden="true" /> Manage roles
              </button>
            )}
            <button onClick={() => setAddOpen(true)} className="btn-primary">
              <Plus size={16} className="mr-1.5" /> Add user
            </button>
          </div>
        </div>

        <div className="card p-3 mb-6 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or email…"
              className="w-full pl-9 pr-3 py-1.5 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue"
            />
          </div>
          {(["All", "Active", "Deactivated"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setStatusFilter(f)}
              className={
                statusFilter === f
                  ? "pill-blue cursor-pointer"
                  : "pill-grey cursor-pointer hover:bg-ink-200"
              }
            >
              {f}
            </button>
          ))}
        </div>

        {visible.length === 0 ? (
          <EmptyState
            Icon={Search}
            title="No users match"
            message="Try a different search term or status filter."
          />
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-500 font-heading font-semibold uppercase tracking-wide border-b border-ink-200 bg-ink-50">
                  <th className="py-3 px-5">Name</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Reporting Manager</th>
                  <th className="py-3 px-3">Last sign-in</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((u) => (
                  <tr
                    key={u.id}
                    className="border-b border-ink-100 last:border-0 hover:bg-ink-50"
                  >
                    <td className="py-3 px-5">
                      <div className="font-medium text-ink-900">{u.name}</div>
                      <div className="text-xs text-ink-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        aria-label={`Role for ${u.name}`}
                        value={roleValue(u)}
                        onChange={(e) => changeRole(u.id, e.target.value)}
                        disabled={!u.active || isLocked(u) || (!viewerIsAdmin && u.id === current?.id)}
                        title={isLocked(u) ? "Only an Admin can change an Admin's account" : undefined}
                        className="text-sm rounded border border-ink-200 px-2 py-1 disabled:bg-ink-50 disabled:text-ink-400"
                      >
                        <RoleOptions
                          roles={isLocked(u) ? ROLES : roleOptions}
                          customRoles={customRoles}
                        />
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      {managerName(u.reportingManagerId) ||
                        (isAdminAccount(u) ? (
                          <span className="text-ink-400">—</span>
                        ) : (
                          <span className="text-ink-400">Admins &amp; Leads</span>
                        ))}
                    </td>
                    <td className="py-3 px-3 text-ink-500">
                      {u.lastLogin ?? "never"}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={u.active ? "pill-green" : "pill-grey"}
                      >
                        {u.active ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1 justify-end">
                        {!isLocked(u) && (
                        <>
                        <button
                          onClick={() => setEditing(u)}
                          title="Edit details and Reporting Manager"
                          className="p-1.5 rounded text-ink-400 hover:text-brand-blueText hover:bg-brand-blueBg"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          onClick={() => setResetting(u)}
                          title="Reset password"
                          className="p-1.5 rounded text-ink-400 hover:text-brand-blueText hover:bg-brand-blueBg"
                        >
                          <KeyRound size={14} />
                        </button>
                        <Link
                          href={`/audit?actor=${encodeURIComponent(u.name)}`}
                          title="View this user's audit trail"
                          className="p-1.5 rounded text-ink-400 hover:text-brand-blueText hover:bg-brand-blueBg"
                        >
                          <ScrollText size={14} />
                        </Link>
                        <button
                          onClick={() => toggleActive(u)}
                          title={u.active ? "Deactivate" : "Reactivate"}
                          className={
                            u.active
                              ? "p-1.5 rounded text-ink-400 hover:text-brand-redText hover:bg-brand-redBg"
                              : "p-1.5 rounded text-ink-400 hover:text-brand-greenText hover:bg-brand-greenBg"
                          }
                        >
                          {u.active ? (
                            <UserX size={14} />
                          ) : (
                            <UserCheck size={14} />
                          )}
                        </button>
                        </>
                        )}
                        {viewerIsAdmin && current && u.id !== current.id && (
                          <button
                            onClick={() => setDeleting(u)}
                            title="Delete user permanently"
                            className="p-1.5 rounded text-ink-400 hover:text-brand-redText hover:bg-brand-redBg"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {addOpen && (
        <AddUserModal
          roles={roleOptions}
          customRoles={customRoles}
          managers={managers}
          onClose={() => setAddOpen(false)}
          onCreate={async (input) => {
            const result = await createAccount(input);
            if (!result.ok) {
              toast.show(result.error, "error");
              return;
            }
            setAddOpen(false);
            toast.show(
              `${result.account.name} added — they can now sign in with this password.`,
            );
            void loadRoles();
          }}
        />
      )}

      {rolesOpen && (
        <ManageRolesModal
          roles={customRoles}
          onClose={() => setRolesOpen(false)}
          onChanged={async () => {
            // Removing a role renames the people who held it.
            await Promise.all([loadRoles(), refreshAccounts()]);
          }}
        />
      )}

      {editing && (
        <EditUserModal
          account={editing}
          managers={managers.filter((m) => m.id !== editing.id)}
          canSetRate={viewerIsAdmin}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            const r = await updateAccount(editing.id, patch);
            if (!r.ok) {
              toast.show(r.error, "error");
              return;
            }
            toast.show(`${patch.name ?? editing.name}'s details updated.`);
            setEditing(null);
          }}
        />
      )}

      {resetting && (
        <ResetPasswordModal
          account={resetting}
          onClose={() => setResetting(null)}
          onReset={(newPassword) => {
            updateAccount(resetting.id, { password: newPassword });
            toast.show(
              `Password reset for ${resetting.name}. Share it with them securely.`,
            );
            setResetting(null);
          }}
        />
      )}

      {deleting && (
        <DeleteUserModal
          account={deleting}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            const result = await deleteAccount(deleting.id);
            if (!result.ok) {
              toast.show(result.error ?? "Couldn't delete.", "error");
              return;
            }
            toast.show(`${deleting.name} deleted.`, "info");
            setDeleting(null);
          }}
        />
      )}
    </AppShell>
  );
}

function DeleteUserModal({
  account,
  onClose,
  onConfirm,
}: {
  account: Account;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  const [confirmName, setConfirmName] = useState("");
  const armed = confirmName.trim() === account.name;

  return (
    <Modal title="Delete user" onClose={onClose}>
      <div className="flex items-start gap-3 mb-4 p-3 rounded-card bg-brand-redBg border border-brand-red/30">
        <AlertTriangle
          size={18}
          className="text-brand-redText shrink-0 mt-0.5"
        />
        <div className="text-sm text-ink-700">
          <p className="font-medium text-brand-redText mb-1">
            This permanently removes {account.name}.
          </p>
          <p>
            Their sign-in account and all activity they authored (remarks,
            audit entries) are deleted. Tasks they owned become unassigned
            and time logs they wrote are removed too. There is no undo.
          </p>
          <p className="mt-2">
            If you just want to revoke access without losing history, close
            this and click <strong>Deactivate</strong> instead.
          </p>
        </div>
      </div>

      <label htmlFor="users-type-to-confirm" className="block text-xs font-medium text-ink-700 mb-1.5">
        Type <code className="bg-ink-100 px-1 rounded">{account.name}</code>{" "}
        to confirm
      </label>
      <input id="users-type-to-confirm"
        autoFocus
        value={confirmName}
        onChange={(e) => setConfirmName(e.target.value)}
        className="w-full px-3 py-2 mb-6 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-red"
      />

      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="btn-ghost">
          Cancel
        </button>
        <button
          onClick={() => onConfirm()}
          disabled={!armed}
          className="btn-primary bg-brand-red hover:bg-brand-redText"
        >
          <Trash2 size={14} className="mr-1.5" /> Delete user
        </button>
      </div>
    </Modal>
  );
}

function AddUserModal({
  roles,
  customRoles,
  managers,
  onClose,
  onCreate,
}: {
  roles: Role[];
  customRoles: CustomRole[];
  managers: Account[];
  onClose: () => void;
  onCreate: (input: {
    name: string;
    email: string;
    role: Role;
    customRoleId: number | null;
    password: string;
    reportingManagerId: string | null;
  }) => void;
}) {
  const [reportingManagerId, setReportingManagerId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  // A built-in role's name or "custom:<id>"; `role` below is the access
  // level either way.
  const [roleChoice, setRoleChoice] = useState<string>("Developer");
  const chosen = parseRoleValue(roleChoice, customRoles);
  const role: Role = chosen?.role ?? "Developer";
  const [password, setPassword] = useState(DEMO_DEFAULT_PASSWORD);
  const [copied, setCopied] = useState(false);

  function autoEmail(n: string) {
    return n.trim().toLowerCase().replace(/\s+/g, ".") + "@example.com";
  }

  function copyPassword() {
    navigator.clipboard.writeText(password).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <Modal title="Add user" onClose={onClose}>
      <p className="text-sm text-ink-500 mb-5">
        Internal tool — the user is created directly. Share the initial
        password with them; they can change it after signing in.
      </p>

      <label htmlFor="users-full-name" className="block text-xs font-medium text-ink-700 mb-1.5">
        Full name
      </label>
      <input id="users-full-name"
        autoFocus
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          // Auto-suggest email until user manually edits it
          if (
            !email ||
            email === autoEmail(name) ||
            email.endsWith("@example.com")
          ) {
            setEmail(autoEmail(e.target.value));
          }
        }}
        placeholder="e.g. Neha Sharma"
        className="w-full px-3 py-2 mb-4 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue"
      />

      <label htmlFor="users-email" className="block text-xs font-medium text-ink-700 mb-1.5">
        Email
      </label>
      <input id="users-email"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="name@example.com"
        className="w-full px-3 py-2 mb-4 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue"
      />

      <label htmlFor="users-role" className="block text-xs font-medium text-ink-700 mb-1.5">
        Role
      </label>
      <select id="users-role"
        value={roleChoice}
        onChange={(e) => setRoleChoice(e.target.value)}
        className="w-full px-3 py-2 mb-4 rounded border border-ink-200 text-sm"
      >
        <RoleOptions roles={roles} customRoles={customRoles} />
      </select>

      <ReportingManagerField
        value={reportingManagerId}
        onChange={setReportingManagerId}
        managers={role === "Admin" ? managers.filter(isAdminAccount) : managers}
      />

      <label htmlFor="users-initial-password" className="block text-xs font-medium text-ink-700 mb-1.5">
        Initial password
      </label>
      <div className="flex gap-2 mb-6">
        <input id="users-initial-password"
          type="text"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="flex-1 px-3 py-2 rounded border border-ink-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-blue"
        />
        <button
          type="button"
          onClick={copyPassword}
          className="btn-ghost border border-ink-200 text-xs px-3"
        >
          <Copy size={14} className="mr-1.5" />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="btn-ghost">
          Cancel
        </button>
        <button
          onClick={() =>
            onCreate({
              name: name.trim() || "New User",
              email: email.trim(),
              role,
              customRoleId: chosen?.customRoleId ?? null,
              password,
              reportingManagerId: reportingManagerId || null,
            })
          }
          disabled={!name.trim() || !email.trim() || password.length < 6}
          className="btn-primary"
        >
          Add user
        </button>
      </div>
    </Modal>
  );
}

function EditUserModal({
  account,
  managers,
  canSetRate,
  onClose,
  onSave,
}: {
  account: Account;
  managers: Account[];
  canSetRate: boolean;
  onClose: () => void;
  onSave: (patch: {
    name: string;
    email: string;
    designation: string;
    phone: string;
    location: string;
    hourlyRate?: number;
    capacityPerWeek: number;
    reportingManagerId: string | null;
  }) => void;
}) {
  const [reportingManagerId, setReportingManagerId] = useState(account.reportingManagerId ?? "");
  const [name, setName] = useState(account.name);
  const [email, setEmail] = useState(account.email);
  const [designation, setDesignation] = useState(account.designation ?? "");
  const [phone, setPhone] = useState(account.phone ?? "");
  const [location, setLocation] = useState(account.location ?? "");
  const [hourlyRate, setHourlyRate] = useState(
    String(account.hourlyRate ?? 0),
  );
  const [capacityPerWeek, setCapacityPerWeek] = useState(
    String(account.capacityPerWeek ?? 40),
  );

  return (
    <Modal title="Edit user" onClose={onClose} size="lg">
      <p className="text-sm text-ink-500 mb-5">
        Account + HR details, and who this person reports to. Use the role
        dropdown on the row to change role, and the key icon to reset the
        password.
      </p>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <label htmlFor="users-full-name-2" className="block text-xs font-medium text-ink-700 mb-1.5">
            Full name
          </label>
          <input id="users-full-name-2"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue"
          />
        </div>
        <div>
          <label htmlFor="users-email-2" className="block text-xs font-medium text-ink-700 mb-1.5">
            Email
          </label>
          <input id="users-email-2"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue"
          />
        </div>
      </div>

      <label htmlFor="users-designation" className="block text-xs font-medium text-ink-700 mb-1.5">
        Designation
      </label>
      <input id="users-designation"
        value={designation}
        onChange={(e) => setDesignation(e.target.value)}
        placeholder="e.g. Senior Developer"
        className="w-full px-3 py-2 mb-4 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue"
      />

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <label htmlFor="users-phone" className="block text-xs font-medium text-ink-700 mb-1.5">
            Phone
          </label>
          <input id="users-phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 …"
            className="w-full px-3 py-2 rounded border border-ink-200 text-sm"
          />
        </div>
        <div>
          <label htmlFor="users-location" className="block text-xs font-medium text-ink-700 mb-1.5">
            Location
          </label>
          <input id="users-location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="City"
            className="w-full px-3 py-2 rounded border border-ink-200 text-sm"
          />
        </div>
      </div>

      <ReportingManagerField
        value={reportingManagerId}
        onChange={setReportingManagerId}
        managers={(isAdminAccount(account) ? managers.filter(isAdminAccount) : managers).filter(
          (m) => m.id !== account.id,
        )}
      />

      <div className="grid grid-cols-2 gap-3 mb-6">
        {canSetRate && (
        <div>
          <label htmlFor="users-hourly-rate-admin-only" className="block text-xs font-medium text-ink-700 mb-1.5">
            Hourly rate (₹)
            <span className="text-ink-400 font-normal"> — admin only</span>
          </label>
          <input id="users-hourly-rate-admin-only"
            type="number"
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
            className="w-full px-3 py-2 rounded border border-ink-200 text-sm"
          />
        </div>
        )}
        <div>
          <label htmlFor="users-capacity-hrs-week" className="block text-xs font-medium text-ink-700 mb-1.5">
            Capacity (hrs/week)
          </label>
          <input id="users-capacity-hrs-week"
            type="number"
            value={capacityPerWeek}
            onChange={(e) => setCapacityPerWeek(e.target.value)}
            className="w-full px-3 py-2 rounded border border-ink-200 text-sm"
          />
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="btn-ghost">
          Cancel
        </button>
        <button
          onClick={() =>
            onSave({
              name: name.trim() || account.name,
              email: email.trim() || account.email,
              designation: designation.trim(),
              phone: phone.trim(),
              location: location.trim(),
              ...(canSetRate ? { hourlyRate: Number(hourlyRate) || 0 } : {}),
              capacityPerWeek: Number(capacityPerWeek) || 40,
              reportingManagerId: reportingManagerId || null,
            })
          }
          disabled={!name.trim() || !email.trim()}
          className="btn-primary"
        >
          Save changes
        </button>
      </div>
    </Modal>
  );
}

function ResetPasswordModal({
  account,
  onClose,
  onReset,
}: {
  account: Account;
  onClose: () => void;
  onReset: (newPassword: string) => void;
}) {
  const [password, setPassword] = useState(DEMO_DEFAULT_PASSWORD);
  const [copied, setCopied] = useState(false);

  function copyPassword() {
    navigator.clipboard.writeText(password).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <Modal title="Reset password" onClose={onClose}>
      <p className="text-sm text-ink-500 mb-5">
        Reset the password for{" "}
        <span className="font-medium text-ink-700">{account.name}</span>. They
        can change it again after signing in.
      </p>

      <label htmlFor="users-new-password" className="block text-xs font-medium text-ink-700 mb-1.5">
        New password
      </label>
      <div className="flex gap-2 mb-6">
        <input id="users-new-password"
          autoFocus
          type="text"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="flex-1 px-3 py-2 rounded border border-ink-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-blue"
        />
        <button
          type="button"
          onClick={copyPassword}
          className="btn-ghost border border-ink-200 text-xs px-3"
        >
          <Copy size={14} className="mr-1.5" />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="btn-ghost">
          Cancel
        </button>
        <button
          onClick={() => onReset(password)}
          disabled={password.length < 6}
          className="btn-primary"
        >
          Reset password
        </button>
      </div>
    </Modal>
  );
}

/** Admins head the organisation; one may report only to another Admin. */
function isAdminAccount(a: Account): boolean {
  return a.role === "Admin" || !!a.isAdmin;
}

/** Active Admins and Leads — who can be someone's Reporting Manager. */
function reportingManagerOptions(accounts: Account[]): Account[] {
  return accounts
    .filter((a) => a.active && (a.role === "Admin" || a.role === "Lead" || !!a.isAdmin))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Admin-only: add or remove the named roles that sit on top of the
 *  built-in ones. The server (/api/roles) enforces who may do this. */
function ManageRolesModal({
  roles,
  onClose,
  onChanged,
}: {
  roles: CustomRole[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const nameId = useId();
  const baseId = useId();
  const [name, setName] = useState("");
  const [baseRole, setBaseRole] = useState<Role>("Developer");
  const [busy, setBusy] = useState(false);

  async function add() {
    setBusy(true);
    const res = await fetch("/api/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, baseRole }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) ?? {};
    setBusy(false);
    if (!res?.ok) {
      toast.show(body.error ?? "Couldn't add the role.", "error");
      return;
    }
    toast.show(`Role “${body.role?.name ?? name.trim()}” added.`);
    setName("");
    await onChanged();
  }

  async function remove(r: CustomRole) {
    const ok = await confirm({
      title: `Remove the role “${r.name}”?`,
      body:
        r.people > 0
          ? `${r.people} ${r.people === 1 ? "person holds" : "people hold"} it. They keep the same access and are shown as ${ROLE_LABELS[r.baseRole]} again.`
          : "Nobody holds it, so nothing else changes.",
      confirmLabel: "Remove role",
      danger: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/roles/${r.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => ({}))) ?? {};
      toast.show(body.error ?? "Couldn't remove the role.", "error");
      return;
    }
    toast.show(`Role “${r.name}” removed.`);
    await onChanged();
  }

  return (
    <Modal title="Manage roles" onClose={onClose}>
      <p className="text-sm text-ink-500 mb-5">
        Add your own role names, such as “QA Engineer”. Each one works exactly like the
        existing role you pick for it: people in it see and can do the same things, and are
        shown under the new name.
      </p>

      {roles.length === 0 ? (
        <p className="text-sm text-ink-500 mb-5">No roles added yet.</p>
      ) : (
        <ul className="mb-5 divide-y divide-ink-100 rounded border border-ink-200">
          {roles.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink-900 truncate">{r.name}</div>
                <div className="text-xs text-ink-500">
                  Works as {ROLE_LABELS[r.baseRole] ?? r.baseRole} · {r.people}{" "}
                  {r.people === 1 ? "person" : "people"}
                </div>
              </div>
              <button
                onClick={() => remove(r)}
                className="tap-target p-1.5 rounded text-ink-400 hover:text-brand-redText hover:bg-brand-redBg"
                aria-label={`Remove the role ${r.name}`}
                title="Remove role"
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        <div>
          <label htmlFor={nameId} className="block text-xs font-medium text-ink-700 mb-1.5">
            New role name
          </label>
          <input
            id={nameId}
            value={name}
            maxLength={CUSTOM_ROLE_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. QA Engineer"
            className="w-full px-3 py-2 rounded border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue"
          />
        </div>
        <div>
          <label htmlFor={baseId} className="block text-xs font-medium text-ink-700 mb-1.5">
            Works as
          </label>
          <select
            id={baseId}
            value={baseRole}
            onChange={(e) => setBaseRole(e.target.value as Role)}
            className="w-full px-3 py-2 rounded border border-ink-200 text-sm"
          >
            {CUSTOM_ROLE_BASES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="btn-ghost">
          Close
        </button>
        <button onClick={add} disabled={busy || name.trim().length < 2} className="btn-primary">
          Add role
        </button>
      </div>
    </Modal>
  );
}

function ReportingManagerField({
  value,
  onChange,
  managers,
}: {
  value: string;
  onChange: (v: string) => void;
  managers: Account[];
}) {
  return (
    <div className="mb-4">
      <label htmlFor="users-reporting-manager" className="block text-xs font-medium text-ink-700 mb-1.5">
        Reporting Manager
      </label>
      <select id="users-reporting-manager"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 rounded border border-ink-200 text-sm"
      >
        <option value="">Not assigned — every Admin &amp; Lead</option>
        {managers.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} · {roleLabelOf(m)}
          </option>
        ))}
      </select>
      <p className="text-xs text-ink-500 mt-1">
        Rates and comments on this person&apos;s performance reviews and gets
        the comments they send to their Reporting Manager.
      </p>
    </div>
  );
}
