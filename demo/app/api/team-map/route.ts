import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canManageStaff, requireUser } from "@/lib/server-access";

/** The reporting-line data behind /team-map. Every signed-in Tracker user
 *  may read it (it's a read-only org map for them); only Admin and HR get
 *  `canEdit`, which the PATCH/DELETE routes enforce again on their own.
 *  Inactive people and service accounts are never listed. */
export async function GET() {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const me = userOrResp;

  const rows = await prisma.user.findMany({
    where: { isActive: true, isServiceAccount: false },
    select: { id: true, name: true, designation: true, primaryRole: true, isAdmin: true, reportingManagerId: true },
    orderBy: { name: "asc" },
  });
  return NextResponse.json({
    canEdit: canManageStaff(me),
    people: rows.map((u) => ({
      id: u.id,
      name: u.name,
      designation: u.designation ?? "",
      role: u.isAdmin ? "Admin" : u.primaryRole,
      managerId: u.reportingManagerId,
    })),
  });
}
