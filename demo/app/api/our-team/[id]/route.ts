import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { removeFromHierarchy } from "@/lib/org-hierarchy";
import {
  canManageStaff,
  reportingManagerProblem,
  requireUser,
  staffChangeRefusal,
  writeAudit,
  type SessionUser,
} from "@/lib/server-access";

type Ctx = { params: Promise<{ id: string }> };

/** The gate shared by both edits: Admin or HR, on an active person they're
 *  allowed to touch (HR never edits Admin accounts). */
async function loadTarget(me: SessionUser, id: string) {
  if (!canManageStaff(me)) {
    return { resp: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, primaryRole: true, isAdmin: true, isActive: true, reportingManagerId: true },
  });
  if (!target || !target.isActive) {
    return { resp: NextResponse.json({ error: "User not found." }, { status: 404 }) };
  }
  const refusal = staffChangeRefusal(me, target);
  if (refusal) return { resp: NextResponse.json({ error: refusal }, { status: 403 }) };
  return { target };
}

/** Add to the hierarchy / change manager: body `{ managerId }` (a string,
 *  or null to take the person out of any reporting line). Their reports
 *  stay with them, so a whole subtree moves along. */
export async function PATCH(req: Request, context: Ctx) {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const { id } = await context.params;
  const loaded = await loadTarget(userOrResp, id);
  if (loaded.resp) return loaded.resp;
  const target = loaded.target;

  const body = await req.json().catch(() => ({}));
  if (typeof body.managerId !== "string" && body.managerId !== null) {
    return NextResponse.json({ error: "managerId must be a user id or null." }, { status: 400 });
  }
  const managerId: string | null = body.managerId || null;
  const problem = await reportingManagerProblem(managerId, id);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  await prisma.user.update({ where: { id }, data: { reportingManagerId: managerId } });
  await writeAudit(userOrResp.id, "user.reporting-manager", {
    scope: target.name,
    before: target.reportingManagerId ?? "none",
    after: managerId ?? "none",
  });
  return NextResponse.json({ ok: true, managerId });
}

/** Remove from hierarchy (the person left the organisation): deactivates
 *  the account and moves their direct reports up to their manager. */
export async function DELETE(_req: Request, context: Ctx) {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const me = userOrResp;
  const { id } = await context.params;
  const loaded = await loadTarget(me, id);
  if (loaded.resp) return loaded.resp;
  const target = loaded.target;

  if (id === me.id) {
    return NextResponse.json({ error: "You can't remove your own account." }, { status: 400 });
  }
  if (target.isAdmin || target.primaryRole === "Admin") {
    const otherAdmins = await prisma.user.count({
      where: { isActive: true, id: { not: id }, OR: [{ isAdmin: true }, { primaryRole: "Admin" }] },
    });
    if (otherAdmins === 0) {
      return NextResponse.json({ error: "That is the last active Admin." }, { status: 400 });
    }
  }

  const manager = target.reportingManagerId
    ? await prisma.user.findUnique({
        where: { id: target.reportingManagerId },
        select: { id: true, name: true, isActive: true },
      })
    : null;
  // A manager who has already left can't take the reports.
  const newManager = manager?.isActive ? { id: manager.id, name: manager.name } : null;
  const result = await removeFromHierarchy(me.id, target, newManager);
  return NextResponse.json({ ok: true, ...result, movedToName: newManager?.name ?? null });
}
