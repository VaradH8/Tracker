import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/server-access";
import { shortName } from "@/lib/short-name";

export async function GET() {
  const userOrResp = await requireUser();
  if (userOrResp instanceof NextResponse) return userOrResp;
  const user = userOrResp;
  // The name of the person's custom role, if they hold one. A label only:
  // access still follows `role` below.
  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { customRoleId: true, customRole: { select: { name: true } } },
  });
  return NextResponse.json({
    id: user.id,
    name: user.name,
    shortName: shortName(user.name),
    email: user.email,
    // The real role (HR stays HR) — the client maps it to access itself.
    role: user.primaryRole ?? user.role,
    customRoleId: row?.customRoleId ?? null,
    roleLabel: row?.customRole?.name ?? null,
    isAdmin: user.isAdmin,
    canAssignAnyone: !!user.canAssignAnyone,
  });
}
