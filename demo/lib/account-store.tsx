"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { firstNameOf } from "./mock";
import type { Role } from "./role";

/**
 * Real auth: cookies + DB sessions. The provider mirrors the previous
 * localStorage surface so consumers don't have to change, but every call
 * now goes to the server. See lib/auth.ts for the implementation.
 */

export type Account = {
  id: string;
  name: string;
  /** How the app names this person on tasks, projects and pickers — the
   *  first name, or the full name when someone shares it. Set by the
   *  server (lib/short-name.ts); read it through labelOf(). */
  shortName?: string;
  email: string;
  role: Role;
  /** Custom role held, if any (lib/custom-roles.ts), and its name. The
   *  name is what to show; `role` stays the access level. */
  customRoleId?: number | null;
  roleLabel?: string | null;
  active: boolean;
  isAdmin?: boolean;
  createdAt?: string;
  lastLogin?: string | null;
  designation?: string;
  phone?: string;
  location?: string;
  hourlyRate?: number;
  capacityPerWeek?: number;
  /** This person's Reporting Manager (an Admin or Lead), if assigned.
   *  Sent to Admin and HR only. */
  reportingManagerId?: string | null;
  /** May assign tasks to anyone active, Admins included — not only the
   *  Developers the pickers normally offer. Set by an Admin. */
  canAssignAnyone?: boolean;
};

export const DEMO_DEFAULT_PASSWORD = "tracker2026";

type SignInResult =
  | { ok: true; account: Account }
  | { ok: false; error: string };

type RegisterInput = {
  name: string;
  email: string;
  role: Role;
  /** Give the new person this custom role; `role` is then its base. */
  customRoleId?: number | null;
  password: string;
  reportingManagerId?: string | null;
  /** First-admin sign-up only, when the server sets SETUP_TOKEN. */
  setupToken?: string;
};

type Ctx = {
  accounts: Account[];
  current: Account | null;
  hydrated: boolean;
  signIn: (
    usernameOrEmail: string,
    password: string,
  ) => Promise<SignInResult>;
  signOut: () => Promise<void>;
  register: (input: RegisterInput) => Promise<SignInResult>;
  changePassword: (
    currentPassword: string,
    nextPassword: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  updateAccount: (
    id: string,
    patch: Partial<
      Pick<
        Account,
        | "name"
        | "email"
        | "role"
        | "active"
        | "designation"
        | "phone"
        | "location"
        | "hourlyRate"
        | "capacityPerWeek"
        | "reportingManagerId"
        | "canAssignAnyone"
        | "customRoleId"
      > & {
        password?: string;
      }
    >,
  ) => Promise<{ ok: true; account: Account | null } | { ok: false; error: string }>;
  createAccount: (
    input: RegisterInput,
  ) => Promise<{ ok: true; account: Account } | { ok: false; error: string }>;
  deleteAccount: (id: string) => Promise<{ ok: boolean; error?: string }>;
  /** Re-read the people list, e.g. after a custom role is removed. */
  refreshAccounts: () => Promise<void>;
};

const AccountsCtx = createContext<Ctx | null>(null);

export function AccountsProvider({ children }: { children: ReactNode }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [current, setCurrent] = useState<Account | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate on mount: read /api/me to learn who's signed in, then pull
  // the roster from /api/users (the API itself decides what's visible).
  useEffect(() => {
    void refresh().finally(() => setHydrated(true));
  }, []);

  async function refresh() {
    try {
      const meRes = await fetch("/api/me", { cache: "no-store" });
      if (meRes.ok) {
        const me = (await meRes.json()) as {
          id: string;
          name: string;
          shortName?: string;
          email: string;
          role: Role;
          customRoleId?: number | null;
          roleLabel?: string | null;
          isAdmin: boolean;
          canAssignAnyone?: boolean;
        };
        const acc: Account = {
          id: me.id,
          name: me.name,
          shortName: me.shortName,
          email: me.email,
          role: me.role,
          customRoleId: me.customRoleId ?? null,
          roleLabel: me.roleLabel ?? null,
          active: true,
          isAdmin: me.isAdmin,
          canAssignAnyone: !!me.canAssignAnyone,
        };
        setCurrent(acc);
        await refreshAccounts();
      } else {
        setCurrent(null);
        setAccounts([]);
      }
    } catch {
      setCurrent(null);
    }
  }

  async function refreshAccounts() {
    try {
      const res = await fetch("/api/users", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as { users: Account[] };
      setAccounts(body.users ?? []);
    } catch {
      /* ignore */
    }
  }

  const signIn = useCallback(
    async (usernameOrEmail: string, password: string): Promise<SignInResult> => {
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: usernameOrEmail, password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return { ok: false, error: body.error ?? "Sign-in failed." };
      }
      const body = (await res.json()) as {
        user: {
          id: string;
          name: string;
          email: string;
          role: Role;
          isAdmin: boolean;
          canAssignAnyone?: boolean;
        };
      };
      const acc: Account = {
        id: body.user.id,
        name: body.user.name,
        email: body.user.email,
        role: body.user.role,
        active: true,
        isAdmin: body.user.isAdmin,
        // Dropping this left the pickers on Developers only until a full
        // reload re-read /api/me.
        canAssignAnyone: !!body.user.canAssignAnyone,
      };
      setCurrent(acc);
      void refreshAccounts();
      // The sign-in response doesn't carry the custom role's name; pick it
      // up so the header doesn't show the base role until the next reload.
      void fetch("/api/me", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((me: { id?: string; customRoleId?: number | null; roleLabel?: string | null } | null) => {
          if (!me?.roleLabel) return;
          setCurrent((c) =>
            c && c.id === me.id
              ? { ...c, customRoleId: me.customRoleId ?? null, roleLabel: me.roleLabel }
              : c,
          );
        })
        .catch(() => null);
      return { ok: true, account: acc };
    },
    [],
  );

  const signOut = useCallback(async () => {
    await fetch("/api/auth/signout", { method: "POST" }).catch(() => null);
    setCurrent(null);
    setAccounts([]);
  }, []);

  const register = useCallback(
    async (input: RegisterInput): Promise<SignInResult> => {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return { ok: false, error: body.error ?? "Couldn't create account." };
      }
      const body = (await res.json()) as {
        user: { id: string; name: string; email: string; role: Role; isAdmin: boolean };
      };
      const acc: Account = {
        id: body.user.id,
        name: body.user.name,
        email: body.user.email,
        role: body.user.role,
        active: true,
        isAdmin: body.user.isAdmin,
      };
      setCurrent(acc);
      void refreshAccounts();
      return { ok: true, account: acc };
    },
    [],
  );

  const changePassword = useCallback(
    async (currentPassword: string, nextPassword: string) => {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, nextPassword }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return { ok: false, error: body.error ?? "Couldn't change password." };
      }
      return { ok: true };
    },
    [],
  );

  const updateAccount = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<
          Account,
          | "name"
          | "email"
          | "role"
          | "active"
          | "designation"
          | "phone"
          | "location"
          | "hourlyRate"
          | "capacityPerWeek"
          | "reportingManagerId"
          | "canAssignAnyone"
          | "customRoleId"
        > & {
          password?: string;
        }
      >,
    ) => {
      const res = await fetch(`/api/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = await res.json().catch(() => ({}));
      // Report a refusal instead of swallowing it — callers used to say
      // "updated" while the server had kept nothing.
      if (!res.ok) {
        return { ok: false as const, error: body.error ?? "Couldn't save the changes." };
      }
      if (body.user) {
        setAccounts((prev) =>
          prev.map((a) => (a.id === id ? (body.user as Account) : a)),
        );
        if (current && current.id === id) setCurrent(body.user as Account);
      }
      return { ok: true as const, account: (body.user as Account) ?? null };
    },
    [current],
  );

  const createAccount = useCallback(
    async (input: RegisterInput) => {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return {
          ok: false as const,
          error: body.error ?? "Couldn't create account.",
        };
      }
      const body = (await res.json()) as { user: Account };
      setAccounts((prev) => [...prev, body.user]);
      return { ok: true as const, account: body.user };
    },
    [],
  );

  const deleteAccount = useCallback(async (id: string) => {
    const res = await fetch(`/api/users/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { ok: false, error: body.error ?? "Couldn't delete account." };
    }
    setAccounts((prev) => prev.filter((a) => a.id !== id));
    return { ok: true };
  }, []);

  return (
    <AccountsCtx.Provider
      value={{
        accounts,
        current,
        hydrated,
        signIn,
        signOut,
        register,
        changePassword,
        updateAccount,
        createAccount,
        deleteAccount,
        refreshAccounts,
      }}
    >
      {children}
    </AccountsCtx.Provider>
  );
}

export function useAccounts(): Ctx {
  const c = useContext(AccountsCtx);
  if (!c) throw new Error("useAccounts must be used within AccountsProvider");
  return c;
}

/** The signed-in user's first name. Empty string when no session. */
/** The name this account goes by on tasks, rosters and pickers — what
 *  task.assignees / project.developers etc. contain. Never derive it from
 *  `name` directly: two people can share a first name. */
export function labelOf(a: Pick<Account, "name" | "shortName">): string {
  return a.shortName ?? firstNameOf(a.name);
}

/** The signed-in person's label (see labelOf). Kept under its old name —
 *  it's the first name unless someone else shares it. */
export function useMyFirstName(): string {
  const { current } = useAccounts();
  return current ? labelOf(current) : "";
}
