import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    customRole: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
    auditEntry: { create: vi.fn() },
  },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => null, delete: () => null }),
}));

// Real gates (canManageStaff, canManageUsers); only the session is faked.
vi.mock("@/lib/server-access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server-access")>()),
  requireUser: vi.fn(),
}));

import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { requireUser } from "@/lib/server-access";
import { accessRole } from "@/lib/role-access";
import { GET, POST } from "@/app/api/roles/route";
import { DELETE } from "@/app/api/roles/[id]/route";
import { cleanRoleName, customRoleNameProblem } from "@/lib/custom-roles";
import type { Role } from "@/lib/role";

function actor(primary: Role): SessionUser {
  return {
    id: `u-${primary}`,
    email: `${primary.toLowerCase()}@example.com`,
    name: `Test ${primary}`,
    role: accessRole(primary),
    primaryRole: primary,
    isAdmin: primary === "Admin",
  };
}

const post = (body: unknown) =>
  POST(
    new Request("http://x/api/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
const del = (id: string) =>
  DELETE(new Request(`http://x/api/roles/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  vi.mocked(requireUser).mockReset().mockResolvedValue(actor("Admin"));
  const p = vi.mocked(prisma, true);
  p.customRole.findMany.mockReset().mockResolvedValue([] as never);
  p.customRole.findUnique.mockReset().mockResolvedValue(null as never);
  p.customRole.create
    .mockReset()
    .mockImplementation((async (a: { data: { name: string; baseRole: string } }) => ({
      id: 1,
      ...a.data,
    })) as never);
  p.customRole.delete.mockReset();
  p.auditEntry.create.mockReset();
});

describe("GET /api/roles", () => {
  it.each(["Lead", "Coordinator", "Developer", "BusinessDeveloper"] as const)(
    "403s a %s",
    async (role) => {
      vi.mocked(requireUser).mockResolvedValue(actor(role));
      expect((await GET()).status).toBe(403);
      expect(prisma.customRole.findMany).not.toHaveBeenCalled();
    },
  );

  it.each(["Admin", "HR"] as const)("lists roles with their head count for %s", async (role) => {
    vi.mocked(requireUser).mockResolvedValue(actor(role));
    vi.mocked(prisma.customRole.findMany).mockResolvedValue([
      { id: 1, name: "QA Engineer", baseRole: "Developer", _count: { users: 2 } },
    ] as never);
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).roles).toEqual([
      { id: 1, name: "QA Engineer", baseRole: "Developer", people: 2 },
    ]);
  });
});

describe("POST /api/roles — adding a role is an Admin call", () => {
  it.each(["HR", "Lead", "Coordinator", "Developer", "BusinessDeveloper"] as const)(
    "403s a %s",
    async (role) => {
      vi.mocked(requireUser).mockResolvedValue(actor(role));
      const res = await post({ name: "QA Engineer", baseRole: "Developer" });
      expect(res.status).toBe(403);
      expect(prisma.customRole.create).not.toHaveBeenCalled();
    },
  );

  it("creates the role and records it in the audit log", async () => {
    const res = await post({ name: "  QA   Engineer ", baseRole: "Developer" });
    expect(res.status).toBe(201);
    expect(prisma.customRole.create).toHaveBeenCalledWith({
      data: { name: "QA Engineer", baseRole: "Developer" },
    });
    expect(prisma.auditEntry.create).toHaveBeenCalled();
  });

  it.each(["Admin", "Service Account", "Nonsense", undefined])(
    "400s a base role of %j",
    async (baseRole) => {
      const res = await post({ name: "Boss", baseRole });
      expect(res.status).toBe(400);
      expect(prisma.customRole.create).not.toHaveBeenCalled();
    },
  );

  it.each(["", "Q", "admin", "Co-ordinator", "Business Developer", "x".repeat(41)])(
    "400s the name %j",
    async (name) => {
      const res = await post({ name, baseRole: "Developer" });
      expect(res.status).toBe(400);
      expect(prisma.customRole.create).not.toHaveBeenCalled();
    },
  );

  it("409s a name that only differs by case", async () => {
    vi.mocked(prisma.customRole.findMany).mockResolvedValue([{ name: "QA Engineer" }] as never);
    const res = await post({ name: "qa engineer", baseRole: "Lead" });
    expect(res.status).toBe(409);
    expect(prisma.customRole.create).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/roles/[id]", () => {
  it.each(["HR", "Lead", "Coordinator", "Developer", "BusinessDeveloper"] as const)(
    "403s a %s",
    async (role) => {
      vi.mocked(requireUser).mockResolvedValue(actor(role));
      expect((await del("1")).status).toBe(403);
      expect(prisma.customRole.delete).not.toHaveBeenCalled();
    },
  );

  it("404s a role that isn't there", async () => {
    expect((await del("7")).status).toBe(404);
    expect(prisma.customRole.delete).not.toHaveBeenCalled();
  });

  it("400s a malformed id", async () => {
    expect((await del("abc")).status).toBe(400);
  });

  it("removes the role and says how many people held it", async () => {
    vi.mocked(prisma.customRole.findUnique).mockResolvedValue({
      id: 1,
      name: "QA Engineer",
      baseRole: "Developer",
      _count: { users: 3 },
    } as never);
    const res = await del("1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, people: 3 });
    expect(prisma.customRole.delete).toHaveBeenCalledWith({ where: { id: 1 } });
  });
});

describe("custom role names", () => {
  it("tidies whitespace", () => {
    expect(cleanRoleName("  QA   Engineer ")).toBe("QA Engineer");
    expect(cleanRoleName(42)).toBe("");
  });

  it("accepts an ordinary name", () => {
    expect(customRoleNameProblem("Project Manager")).toBeNull();
    // Contains a built-in name but isn't one.
    expect(customRoleNameProblem("Lead Designer")).toBeNull();
  });
});
