import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import {
  canManageStaff,
  canManageUsers,
  reportingManagerProblem,
  requireUser,
  staffChangeRefusal,
} from "@/lib/server-access";
import { loginRateKey, passwordIssue, revokeOtherSessions } from "@/lib/auth";
import { clearRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/db";
import type { Role } from "@/lib/role";
import { shortName } from "@/lib/short-name";
import { refreshShortNames } from "@/lib/server-names";
import { isCustomRoleBase } from "@/lib/custom-roles";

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
  const { id } = await context.params;
  if (id === me.id) {
    return NextResponse.json(
      { error: "You can't delete your own account." },
      { status: 400 },
    );
  }

  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  // Hard-delete the user. Cascades take care of Session, TaskAssignee,
  // ProjectMember, Notification, Leave, TimeEntry. We null-out any
  // task/project pointers manually so the work isn't lost, and we drop
  // the user's remarks + audit entries (history follows the person).
  await prisma.$transaction([
    prisma.task.updateMany({
      where: { responsibleId: id },
      data: { responsibleId: null },
    }),
    prisma.task.updateMany({
      where: { approvedById: id },
      data: { approvedById: null, approvedAt: null },
    }),
    prisma.taskAttachment.updateMany({
      where: { uploadedById: id },
      data: { uploadedById: null },
    }),
    prisma.remark.deleteMany({ where: { authorId: id } }),
    // Audit entries are kept — actorId cascades to null via the schema
    // so the trail of what this person did stays intact for compliance.
    prisma.user.delete({ where: { id } }),
  ]);

  return NextResponse.json({ ok: true });
}

const ROLES: Role[] = [
  "Admin",
  "Lead",
  "Coordinator",
  "HR",
  "BusinessDeveloper",
  "Developer",
];

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const me = userOrResp;
  const { id } = await context.params;

  // Staff managers (Admin, HR) edit anyone they're allowed to; everyone
  // else can only patch themselves, and only their display / contact
  // fields. Hourly rate stays with Admin.
  const isAdmin = canManageUsers(me.role);
  const isStaffManager = canManageStaff(me);
  if (!isStaffManager && me.id !== id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  // A custom role (lib/custom-roles.ts) is given by id. It decides the
  // built-in role: from here on the request is treated as a change to the
  // custom role's base role, so every existing check applies to it as is.
  let customRoleId: number | null | undefined;
  if (isStaffManager && body.customRoleId !== undefined && body.customRoleId !== null) {
    const custom = Number.isInteger(body.customRoleId)
      ? await prisma.customRole.findUnique({ where: { id: body.customRoleId } })
      : null;
    if (!custom || !isCustomRoleBase(custom.baseRole)) {
      return NextResponse.json({ error: "That role no longer exists." }, { status: 400 });
    }
    customRoleId = custom.id;
    body.role = custom.baseRole;
  }
  if (isStaffManager && !isAdmin) {
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, primaryRole: true, isAdmin: true },
    });
    if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
    const refusal = staffChangeRefusal(
      me,
      target,
      typeof body.role === "string" ? body.role : undefined,
    );
    if (refusal) return NextResponse.json({ error: refusal }, { status: 403 });
  }
  const data: {
    name?: string;
    email?: string;
    primaryRole?: Role;
    isAdmin?: boolean;
    isActive?: boolean;
    passwordHash?: string;
    designation?: string | null;
    phone?: string | null;
    location?: string | null;
    hourlyRate?: number;
    capacityPerWeek?: number;
    reportingManagerId?: string | null;
    canAssignAnyone?: boolean;
    customRoleId?: number | null;
  } = {};

  if (typeof body.name === "string" && body.name.trim()) {
    data.name = body.name.trim();
  }
  if (isStaffManager && typeof body.email === "string" && body.email.trim()) {
    data.email = body.email.trim().toLowerCase();
  }
  if (
    isStaffManager &&
    typeof body.role === "string" &&
    ROLES.includes(body.role as Role)
  ) {
    const newRole = body.role as Role;
    data.primaryRole = newRole;
    // Keep the boolean `isAdmin` column in lock-step with the role
    // string. Without this, promoting someone to Admin via the role
    // dropdown left isAdmin=false and demoting an existing Admin
    // left isAdmin=true — both stick around as ghost privileges in
    // any code path that checks the boolean directly.
    data.isAdmin = newRole === "Admin";
    // Picking a plain built-in role drops any custom role the person had.
    data.customRoleId = customRoleId ?? null;
  }
  if (isStaffManager && typeof body.active === "boolean") {
    data.isActive = body.active;
  }
  if (isStaffManager && typeof body.password === "string") {
    const pwIssue = passwordIssue(body.password);
    if (pwIssue) {
      return NextResponse.json({ error: pwIssue }, { status: 400 });
    }
    data.passwordHash = await bcrypt.hash(body.password, 10);
  }
  // HR fields — self can edit own designation/phone/location; admin can
  // edit anyone's including hourly rate + capacity.
  if (typeof body.designation === "string" || body.designation === null) {
    data.designation = body.designation;
  }
  if (typeof body.phone === "string" || body.phone === null) {
    data.phone = body.phone;
  }
  if (typeof body.location === "string" || body.location === null) {
    data.location = body.location;
  }
  if (isAdmin && typeof body.hourlyRate === "number") {
    data.hourlyRate = body.hourlyRate;
  }
  // Widening who someone may hand work to is an Admin call, like pay.
  if (isAdmin && typeof body.canAssignAnyone === "boolean") {
    data.canAssignAnyone = body.canAssignAnyone;
  }
  if (isStaffManager && typeof body.capacityPerWeek === "number") {
    data.capacityPerWeek = body.capacityPerWeek;
  }
  if (isStaffManager && (typeof body.reportingManagerId === "string" || body.reportingManagerId === null)) {
    const managerId = body.reportingManagerId || null;
    const problem = await reportingManagerProblem(managerId, id, data.primaryRole);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    data.reportingManagerId = managerId;
  }
  // An Admin reports only to another Admin: promoting someone whose manager
  // is a Lead ends that reporting line instead of leaving it invalid.
  if (data.primaryRole === "Admin" && data.reportingManagerId === undefined) {
    const current = await prisma.user.findUnique({ where: { id }, select: { reportingManagerId: true } });
    if (current?.reportingManagerId && (await reportingManagerProblem(current.reportingManagerId, id, "Admin"))) {
      data.reportingManagerId = null;
    }
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  // Email uniqueness check
  if (data.email) {
    const clash = await prisma.user.findFirst({
      where: { email: data.email, NOT: { id } },
      select: { id: true },
    });
    if (clash) {
      return NextResponse.json(
        { error: "That email already has an account." },
        { status: 409 },
      );
    }
  }

  const updated = await prisma.user.update({
    where: { id },
    data,
    include: { customRole: true },
  });
  // A password set by someone else is usually set because the old one is
  // forgotten or suspect: end every session issued under it, and lift any
  // login lockout so the new password works straight away.
  if (data.passwordHash) {
    await revokeOtherSessions(id);
    clearRateLimit(loginRateKey(updated.email));
  }
  // A rename can create or end a first-name clash — relabel now.
  if (data.name !== undefined) await refreshShortNames(true);

  return NextResponse.json({
    user: {
      id: updated.id,
      name: updated.name,
      shortName: shortName(updated.name),
      email: updated.email,
      role: updated.primaryRole as Role,
      customRoleId: updated.customRoleId ?? null,
      roleLabel: updated.customRole?.name ?? null,
      isAdmin: updated.isAdmin,
      active: updated.isActive,
      lastLogin: updated.lastLoginAt
        ? updated.lastLoginAt.toISOString()
        : null,
      createdAt: updated.createdAt.toISOString(),
      designation: updated.designation ?? "",
      phone: updated.phone ?? "",
      location: updated.location ?? "",
      hourlyRate: updated.hourlyRate,
      capacityPerWeek: updated.capacityPerWeek,
      reportingManagerId: updated.reportingManagerId,
      canAssignAnyone: updated.canAssignAnyone,
    },
  });
}
