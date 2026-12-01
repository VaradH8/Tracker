import { prisma } from "./db";

/** The person who leaves the organisation: their account is deactivated
 *  (all history and tasks stay) and their direct reports move up to the
 *  leaver's own Reporting Manager — or to none, if the leaver had none —
 *  in one transaction, with an audit entry. Returns who the reports moved
 *  to and how many there were. */
export async function removeFromHierarchy(
  actorId: string,
  target: { id: string; name: string },
  /** The leaver's Reporting Manager if still active, else null. */
  newManager: { id: string; name: string } | null,
): Promise<{ movedTo: string | null; moved: number }> {
  const movedTo = newManager?.id ?? null;
  const reports = await prisma.user.count({ where: { reportingManagerId: target.id } });
  await prisma.$transaction([
    prisma.user.updateMany({
      where: { reportingManagerId: target.id },
      data: { reportingManagerId: movedTo },
    }),
    prisma.user.update({
      where: { id: target.id },
      data: { isActive: false, reportingManagerId: null },
    }),
    prisma.auditEntry.create({
      data: {
        actorId,
        action: "user.left-org",
        scope: target.name,
        before: `${reports} direct report${reports === 1 ? "" : "s"}`,
        after: newManager ? `deactivated; reports moved to ${newManager?.name}` : "deactivated; reports have no manager",
      },
    }),
  ]);
  return { movedTo, moved: reports };
}
