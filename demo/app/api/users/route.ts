import { NextResponse } from "next/server";
import {
  canManageStaff,
  canManageUsers,
  reportingManagerProblem,
  requireUser,
  staffChangeRefusal,
} from "@/lib/server-access";
import { createAccount } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { Role } from "@/lib/role";
import { shortName } from "@/lib/short-name";
import { refreshShortNames } from "@/lib/server-names";
import { isCustomRoleBase } from "@/lib/custom-roles";

const ROLES: Role[] = [
  "Admin",
  "Lead",
  "Coordinator",
  "HR",
  "BusinessDeveloper",
  "Developer",
];

export async function GET() {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const user = userOrResp;
  // Non-admins get the basic roster of active people — names + roles —
  // so they can assign tasks and staff project teams. HR / contact fields
  // (salary, phone, location) are redacted; only admins see those.
  if (!canManageStaff(user)) {
    const roster = await prisma.user.findMany({
      where: { isActive: true, isServiceAccount: false },
      orderBy: [{ name: "asc" }],
      include: { customRole: true },
    });
    return NextResponse.json({ users: roster.map(serializeRoster) });
  }
  // Service accounts (API integrations) are managed under
  // /api/admin/service-accounts, never as people.
  const users = await prisma.user.findMany({
    where: { isServiceAccount: false },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    include: { customRole: true },
  });
  // HR gets the full people records for onboarding, but pay (hourly
  // rate) stays Admin-only.
  const showPay = canManageUsers(user.role);
  return NextResponse.json({
    users: users.map((u) => ({ ...serialize(u), hourlyRate: showPay ? u.hourlyRate : 0 })),
  });
}

export async function POST(req: Request) {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const me = userOrResp;
  if (!canManageStaff(me)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? "");
  const email = String(body.email ?? "");
  const password = String(body.password ?? "");
  // A custom role (lib/custom-roles.ts) decides the built-in role: the
  // person gets its base role's access, and every check below runs on that.
  let customRoleId: number | null = null;
  let roleInput = String(body.role ?? "Developer") as Role;
  if (body.customRoleId !== undefined && body.customRoleId !== null) {
    const custom = Number.isInteger(body.customRoleId)
      ? await prisma.customRole.findUnique({ where: { id: body.customRoleId } })
      : null;
    if (!custom || !isCustomRoleBase(custom.baseRole)) {
      return NextResponse.json({ error: "That role no longer exists." }, { status: 400 });
    }
    customRoleId = custom.id;
    roleInput = custom.baseRole;
  }
  const role = ROLES.includes(roleInput) ? roleInput : "Developer";
  const refusal = staffChangeRefusal(me, null, role);
  if (refusal) return NextResponse.json({ error: refusal }, { status: 403 });
  // An Admin may report to another Admin (checked below), never to a Lead.
  const reportingManagerId =
    typeof body.reportingManagerId === "string" && body.reportingManagerId ? body.reportingManagerId : null;
  const managerProblem = await reportingManagerProblem(reportingManagerId, null, role);
  if (managerProblem) return NextResponse.json({ error: managerProblem }, { status: 400 });
  const result = await createAccount({ name, email, role, password });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  if (reportingManagerId || customRoleId) {
    await prisma.user.update({
      where: { id: result.user.id },
      data: {
        ...(reportingManagerId ? { reportingManagerId } : {}),
        ...(customRoleId ? { customRoleId } : {}),
      },
    });
  }
  // A new namesake changes both people's labels — pick it up now.
  await refreshShortNames(true);
  const created = await prisma.user.findUnique({
    where: { id: result.user.id },
    include: { customRole: true },
  });
  return NextResponse.json({ user: created ? serialize(created) : null });
}

function serialize(u: {
  id: string;
  email: string;
  name: string;
  primaryRole: string;
  isAdmin: boolean;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  designation: string | null;
  phone: string | null;
  location: string | null;
  hourlyRate: number;
  capacityPerWeek: number;
  reportingManagerId: string | null;
  canAssignAnyone: boolean;
  customRoleId?: number | null;
  customRole?: { name: string } | null;
}) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    shortName: shortName(u.name),
    role: u.primaryRole as Role,
    customRoleId: u.customRoleId ?? null,
    roleLabel: u.customRole?.name ?? null,
    isAdmin: u.isAdmin,
    active: u.isActive,
    lastLogin: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    designation: u.designation ?? "",
    phone: u.phone ?? "",
    location: u.location ?? "",
    hourlyRate: u.hourlyRate,
    capacityPerWeek: u.capacityPerWeek,
    reportingManagerId: u.reportingManagerId,
    canAssignAnyone: u.canAssignAnyone,
  };
}

/** Roster view for non-admins: identity + role only. Salary and personal
 *  contact details are redacted so the people-pickers and team/resources
 *  views work without leaking HR data. */
function serializeRoster(u: {
  id: string;
  email: string;
  name: string;
  primaryRole: string;
  isAdmin: boolean;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  designation: string | null;
  capacityPerWeek: number;
  customRoleId?: number | null;
  customRole?: { name: string } | null;
}) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    shortName: shortName(u.name),
    role: u.primaryRole as Role,
    customRoleId: u.customRoleId ?? null,
    roleLabel: u.customRole?.name ?? null,
    isAdmin: u.isAdmin,
    active: u.isActive,
    lastLogin: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    designation: u.designation ?? "",
    phone: "",
    location: "",
    hourlyRate: 0,
    capacityPerWeek: u.capacityPerWeek,
  };
}
