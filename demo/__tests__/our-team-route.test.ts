import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
    },
    auditEntry: { create: vi.fn() },
    projectMember: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => null, delete: () => null }),
}));
vi.mock("@/lib/server-names", () => ({ refreshShortNames: vi.fn() }));
// Real gates; only the session lookup is faked.
vi.mock("@/lib/server-access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server-access")>()),
  requireUser: vi.fn(),
  writeAudit: vi.fn(),
  visibleProjectIds: vi.fn(),
}));

import { prisma } from "@/lib/db";
import { requireUser, writeAudit, reportingManagerProblem, visibleProjectIds, type SessionUser } from "@/lib/server-access";
import { accessRole } from "@/lib/role-access";
import { GET } from "@/app/api/our-team/route";
import { PATCH, DELETE } from "@/app/api/our-team/[id]/route";
import { buildOrgTree, descendantIds, type OrgPerson } from "@/lib/org-tree";
import type { Role } from "@/lib/role";

const db = vi.mocked(prisma, true);

function actor(primary: Role, id = `u-${primary}`): SessionUser {
  return {
    id,
    email: `${primary.toLowerCase()}@example.com`,
    name: `Test ${primary}`,
    role: accessRole(primary),
    primaryRole: primary,
    isAdmin: primary === "Admin",
  };
}
const patch = (body: unknown) =>
  new Request("http://x/api/our-team/dev-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

const DEV = { id: "dev-1", name: "Dev One", primaryRole: "Developer", isAdmin: false, isActive: true, reportingManagerId: "lead-1" };
const ADMIN = { id: "adm-1", name: "Boss", primaryRole: "Admin", isAdmin: true, isActive: true, reportingManagerId: null };
const LEAD = { id: "lead-1", name: "Lead One", primaryRole: "Lead", isAdmin: false, isActive: true, reportingManagerId: "adm-1" };

beforeEach(() => {
  vi.mocked(requireUser).mockReset();
  vi.mocked(writeAudit).mockReset();
  for (const m of [db.user.findMany, db.user.findUnique, db.user.update, db.user.updateMany, db.user.count, db.auditEntry.create, db.$transaction]) {
    m.mockReset();
  }
  db.$transaction.mockResolvedValue([] as never);
  db.projectMember.findMany.mockReset();
  db.projectMember.findMany.mockResolvedValue([] as never);
  vi.mocked(visibleProjectIds).mockReset();
  vi.mocked(visibleProjectIds).mockResolvedValue("all");
});

describe("GET /api/our-team", () => {
  it("401s a signed-out caller", async () => {
    const { NextResponse } = await import("next/server");
    vi.mocked(requireUser).mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    expect((await GET()).status).toBe(401);
  });

  it.each(["Developer", "Lead", "HR", "Admin"] as const)("lets a %s read, and only Admin/HR may edit", async (role) => {
    vi.mocked(requireUser).mockResolvedValue(actor(role));
    db.user.findMany.mockResolvedValue([{ ...DEV, designation: null }] as never);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.canEdit).toBe(role === "Admin" || role === "HR");
    expect(body.people[0]).toMatchObject({ id: "dev-1", managerId: "lead-1" });
    expect(db.user.findMany.mock.calls[0][0]).toMatchObject({ where: { isActive: true } });
  });
});

describe("GET /api/our-team projects", () => {
  it("lists each person's current projects once, only those the viewer can see", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Developer"));
    vi.mocked(visibleProjectIds).mockResolvedValue([7]);
    db.user.findMany.mockResolvedValue([{ ...DEV, designation: null }] as never);
    db.projectMember.findMany.mockResolvedValue([
      { userId: "dev-1", project: { id: 7, name: "EniMAX" } },
      { userId: "dev-1", project: { id: 7, name: "EniMAX" } }, // a second membership role
    ] as never);
    const body = await (await GET()).json();
    expect(body.people[0].projects).toEqual([{ id: 7, name: "EniMAX" }]);
    const where = db.projectMember.findMany.mock.calls[0][0]!.where as { project: unknown };
    expect(where.project).toEqual({ status: { not: "Delivered" }, id: { in: [7] } });
  });

  it("an Admin sees every current project", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Admin"));
    db.user.findMany.mockResolvedValue([{ ...DEV, designation: null }] as never);
    await GET();
    const where = db.projectMember.findMany.mock.calls[0][0]!.where as { project: unknown };
    expect(where.project).toEqual({ status: { not: "Delivered" } });
  });
});

describe("PATCH /api/our-team/[id] (add / change manager)", () => {
  it.each(["Developer", "Lead", "Coordinator", "BusinessDeveloper"] as const)("403s a %s", async (role) => {
    vi.mocked(requireUser).mockResolvedValue(actor(role));
    const res = await PATCH(patch({ managerId: "lead-1" }), params("dev-1"));
    expect(res.status).toBe(403);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("404s an unknown or inactive person", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Admin"));
    db.user.findUnique.mockResolvedValueOnce({ ...DEV, isActive: false } as never);
    expect((await PATCH(patch({ managerId: "lead-1" }), params("dev-1"))).status).toBe(404);
  });

  it("won't let HR move an Admin", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("HR"));
    db.user.findUnique.mockResolvedValueOnce(ADMIN as never);
    const res = await PATCH(patch({ managerId: "lead-1" }), params("adm-1"));
    expect(res.status).toBe(403);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("refuses to give an Admin a manager", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Admin"));
    db.user.findUnique
      .mockResolvedValueOnce(ADMIN as never) // target
      .mockResolvedValueOnce(LEAD as never) // manager
      .mockResolvedValueOnce(ADMIN as never); // employee
    const res = await PATCH(patch({ managerId: "lead-1" }), params("adm-1"));
    expect(res.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("lets HR move a Developer under a Lead, with an audit entry", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("HR"));
    db.user.findUnique
      .mockResolvedValueOnce({ ...DEV, reportingManagerId: null } as never) // target
      .mockResolvedValueOnce({ ...LEAD, reportingManagerId: null } as never) // manager
      .mockResolvedValueOnce(DEV as never) // employee
      .mockResolvedValueOnce({ reportingManagerId: null } as never); // walk up from the manager
    const res = await PATCH(patch({ managerId: "lead-1" }), params("dev-1"));
    expect(res.status).toBe(200);
    expect(db.user.update.mock.calls[0][0]).toMatchObject({ where: { id: "dev-1" }, data: { reportingManagerId: "lead-1" } });
    expect(writeAudit).toHaveBeenCalled();
  });

  it("refuses a loop: a Lead can't report to someone in their own subtree", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Admin"));
    const lead2 = { ...LEAD, id: "lead-2", name: "Lead Two", reportingManagerId: "lead-1" };
    db.user.findUnique
      .mockResolvedValueOnce({ ...LEAD, reportingManagerId: null } as never) // target lead-1
      .mockResolvedValueOnce(lead2 as never) // manager lead-2
      .mockResolvedValueOnce({ ...LEAD, reportingManagerId: null } as never) // employee lead-1
      .mockResolvedValueOnce({ reportingManagerId: "lead-1" } as never); // lead-2's manager is lead-1
    const res = await PATCH(patch({ managerId: "lead-2" }), params("lead-1"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/loop/);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("refuses a Developer as manager", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Admin"));
    db.user.findUnique
      .mockResolvedValueOnce(DEV as never)
      .mockResolvedValueOnce({ primaryRole: "Developer", isAdmin: false, isActive: true } as never);
    expect((await PATCH(patch({ managerId: "dev-9" }), params("dev-1"))).status).toBe(400);
  });
});

describe("reportingManagerProblem cycle check (shared with Users and Performance edits)", () => {
  it("catches a deeper loop and passes a clean line", async () => {
    // a -> b -> c. Making a report to c would loop.
    const rows: Record<string, { primaryRole: string; isAdmin: boolean; isActive: boolean; reportingManagerId: string | null }> = {
      a: { primaryRole: "Lead", isAdmin: false, isActive: true, reportingManagerId: null },
      b: { primaryRole: "Lead", isAdmin: false, isActive: true, reportingManagerId: "a" },
      c: { primaryRole: "Lead", isAdmin: false, isActive: true, reportingManagerId: "b" },
    };
    db.user.findUnique.mockImplementation((async (a: { where: { id: string } }) => rows[a.where.id] ?? null) as never);
    expect(await reportingManagerProblem("c", "a")).toMatch(/loop/);
    expect(await reportingManagerProblem("a", "c")).toBeNull();
  });
});

describe("DELETE /api/our-team/[id] (left the org)", () => {
  const del = (id: string) => DELETE(new Request(`http://x/api/our-team/${id}`, { method: "DELETE" }), params(id));

  it.each(["Developer", "Lead", "Coordinator"] as const)("403s a %s", async (role) => {
    vi.mocked(requireUser).mockResolvedValue(actor(role));
    expect((await del("dev-1")).status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("won't let HR remove an Admin", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("HR"));
    db.user.findUnique.mockResolvedValueOnce(ADMIN as never);
    expect((await del("adm-1")).status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("won't remove your own account or the last Admin", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Admin", "adm-1"));
    db.user.findUnique.mockResolvedValueOnce(ADMIN as never);
    expect((await del("adm-1")).status).toBe(400);
    vi.mocked(requireUser).mockResolvedValue(actor("Admin", "adm-2"));
    db.user.findUnique.mockResolvedValueOnce(ADMIN as never);
    db.user.count.mockResolvedValueOnce(0);
    expect((await del("adm-1")).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("deactivates the person and moves their reports to their manager, in one transaction", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("HR"));
    db.user.findUnique
      .mockResolvedValueOnce(LEAD as never) // target: lead-1, managed by adm-1
      .mockResolvedValueOnce({ id: "adm-1", name: "Boss", isActive: true } as never); // their manager
    db.user.count.mockResolvedValueOnce(3);
    const res = await del("lead-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ moved: 3, movedTo: "adm-1", movedToName: "Boss" });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.user.updateMany.mock.calls[0][0]).toEqual({
      where: { reportingManagerId: "lead-1" },
      data: { reportingManagerId: "adm-1" },
    });
    expect(db.user.update.mock.calls[0][0]).toMatchObject({ where: { id: "lead-1" }, data: { isActive: false } });
    expect(db.auditEntry.create).toHaveBeenCalled();
  });

  it("moves reports to no one when the leaver had no manager", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Admin"));
    db.user.findUnique.mockResolvedValueOnce({ ...LEAD, reportingManagerId: null } as never);
    db.user.count.mockResolvedValueOnce(1);
    await del("lead-1");
    expect(db.user.updateMany.mock.calls[0][0]).toMatchObject({ data: { reportingManagerId: null } });
  });
});

describe("tree building", () => {
  const P = (id: string, role: string, managerId: string | null): OrgPerson => ({
    id, name: id, designation: "", role, managerId,
  });
  const people = [
    P("adm", "Admin", null),
    P("lead", "Lead", "adm"),
    P("dev", "Developer", "lead"),
    P("free", "Developer", null),
    P("solo-lead", "Lead", null),
    P("orphan", "Developer", "gone"), // manager inactive, so not in the list
  ];

  it("roots are Admins and manager-less Leads; the rest unplaced", () => {
    const t = buildOrgTree(people);
    expect(t.roots.map((r) => r.id)).toEqual(["adm", "solo-lead"]);
    expect(t.roots[0].totalReports).toBe(2);
    expect(t.unplaced.map((p) => p.id)).toEqual(["free", "orphan"]);
  });

  it("finds a subtree", () => {
    expect([...descendantIds(people, "adm")].sort()).toEqual(["dev", "lead"]);
  });

  it("puts an Admin under the Admin they report to, but never under a Lead", () => {
    const t = buildOrgTree([
      P("director", "Admin", null),
      P("vp", "Admin", "director"),
      P("lead", "Lead", "vp"),
      P("odd-admin", "Admin", "lead"), // old data: an Admin under a Lead heads their own branch
    ]);
    expect(t.roots.map((r) => r.id)).toEqual(["director", "odd-admin"]);
    expect(t.roots[0].reports.map((r) => r.id)).toEqual(["vp"]);
    expect(t.roots[0].totalReports).toBe(2);
  });
});

describe("reportingManagerProblem for Admins", () => {
  it("accepts an Admin over an Admin and refuses a Lead, also for a new account", async () => {
    const rows: Record<string, unknown> = {
      "adm-1": { primaryRole: "Admin", isAdmin: true, isActive: true, reportingManagerId: null },
      "adm-2": { primaryRole: "Admin", isAdmin: true, isActive: true, reportingManagerId: null },
      "lead-1": { primaryRole: "Lead", isAdmin: false, isActive: true, reportingManagerId: null },
    };
    db.user.findUnique.mockImplementation(((a: { where: { id: string } }) => Promise.resolve(rows[a.where.id] ?? null)) as never);
    expect(await reportingManagerProblem("adm-2", "adm-1")).toBeNull();
    expect(await reportingManagerProblem("lead-1", "adm-1")).toMatch(/only report to another Admin/);
    expect(await reportingManagerProblem("lead-1", null, "Admin")).toMatch(/only report to another Admin/);
    expect(await reportingManagerProblem("adm-2", null, "Admin")).toBeNull();
  });
});
