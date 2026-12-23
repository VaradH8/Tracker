import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canManageStaff, requireUser, visibleProjectIds } from "@/lib/server-access";

/** The reporting-line data behind /our-team. Every signed-in Tracker user
 *  may read it (it's a read-only org map for them); only Admin and HR get
 *  `canEdit`, which the PATCH/DELETE routes enforce again on their own.
 *  Inactive people and service accounts are never listed.
 *
 *  Each person carries their current projects (not Delivered), but only
 *  the ones the viewer may see themselves: the map must not reveal the
 *  name of a project someone isn't on. */
export async function GET() {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const me = userOrResp;

  const rows = await prisma.user.findMany({
    where: { isActive: true, isServiceAccount: false },
    select: {
      id: true,
      name: true,
      designation: true,
      primaryRole: true,
      isAdmin: true,
      reportingManagerId: true,
      customRole: { select: { name: true } },
    },
    orderBy: { name: "asc" },
  });
  const visible = await visibleProjectIds(me);
  const memberships = await prisma.projectMember.findMany({
    where: {
      userId: { in: rows.map((u) => u.id) },
      project: { status: { not: "Delivered" }, ...(visible === "all" ? {} : { id: { in: visible } }) },
    },
    select: { userId: true, project: { select: { id: true, name: true } } },
    orderBy: { project: { name: "asc" } },
  });
  const projectsOf = new Map<string, { id: number; name: string }[]>();
  for (const m of memberships) {
    const list = projectsOf.get(m.userId) ?? [];
    // One row per membership role: list each project once.
    if (!list.some((p) => p.id === m.project.id)) list.push(m.project);
    projectsOf.set(m.userId, list);
  }
  return NextResponse.json({
    canEdit: canManageStaff(me),
    people: rows.map((u) => ({
      id: u.id,
      name: u.name,
      designation: u.designation ?? "",
      role: u.isAdmin ? "Admin" : u.primaryRole,
      // Name of the person's custom role, if any; shown instead of `role`.
      roleLabel: u.customRole?.name ?? null,
      managerId: u.reportingManagerId,
      projects: projectsOf.get(u.id) ?? [],
    })),
  });
}
