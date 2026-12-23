import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canManageStaff, canManageUsers, requireUser, writeAudit } from "@/lib/server-access";
import { cleanRoleName, customRoleNameProblem, isCustomRoleBase } from "@/lib/custom-roles";

/**
 * Custom roles (see lib/custom-roles.ts).
 *
 *   GET  — the list, with how many people hold each. Admin and HR, who
 *          both pick roles for people on the Users page.
 *   POST — { name, baseRole } adds one. Admin only: deciding which access
 *          level a new role carries is an Admin call, like the roles
 *          themselves.
 */
export async function GET() {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  if (!canManageStaff(userOrResp)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const roles = await prisma.customRole.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { users: true } } },
  });
  return NextResponse.json({
    roles: roles.map((r) => ({
      id: r.id,
      name: r.name,
      baseRole: r.baseRole,
      people: r._count.users,
    })),
  });
}

export async function POST(req: Request) {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const me = userOrResp;
  if (!canManageUsers(me.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const name = cleanRoleName(body.name);
  const problem = customRoleNameProblem(name);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  if (!isCustomRoleBase(body.baseRole)) {
    return NextResponse.json(
      { error: "Pick the existing role this one should work as. Admin can't be used." },
      { status: 400 },
    );
  }
  // Compared in JS, not with Prisma's `mode: "insensitive"`: the list is
  // tiny, and "QA engineer" must clash with "QA Engineer".
  const existing = await prisma.customRole.findMany({ select: { name: true } });
  if (existing.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
    return NextResponse.json({ error: "A role with that name already exists." }, { status: 409 });
  }
  const role = await prisma.customRole.create({ data: { name, baseRole: body.baseRole } });
  await writeAudit(me.id, "role.create", {
    scope: role.name,
    after: `works as ${role.baseRole}`,
  });
  return NextResponse.json(
    { role: { id: role.id, name: role.name, baseRole: role.baseRole, people: 0 } },
    { status: 201 },
  );
}
