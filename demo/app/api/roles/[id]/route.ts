import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canManageUsers, requireUser, writeAudit } from "@/lib/server-access";

/**
 * DELETE — remove a custom role. Admin only.
 *
 * Nobody loses or gains access: people who held it keep the base role it
 * stood for (their primaryRole already is that role) and are simply shown
 * under the base role's name again.
 */
export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const me = userOrResp;
  if (!canManageUsers(me.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id: idStr } = await context.params;
  const id = Number(idStr);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  const role = await prisma.customRole.findUnique({
    where: { id },
    include: { _count: { select: { users: true } } },
  });
  if (!role) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // The foreign key is ON DELETE SET NULL, so holders fall back to the
  // base role by themselves.
  await prisma.customRole.delete({ where: { id } });
  await writeAudit(me.id, "role.delete", {
    scope: role.name,
    before: `works as ${role.baseRole}, held by ${role._count.users}`,
  });
  return NextResponse.json({ ok: true, people: role._count.users });
}
