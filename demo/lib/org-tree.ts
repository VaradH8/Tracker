/**
 * The reporting-line tree (Our Team page), as pure functions so the
 * server route, the page and the tests all agree on its shape.
 *
 * Roots are Admins and Leads with no active Reporting Manager (they head
 * the organisation or a branch); an Admin may report to another Admin.
 * Everyone else with no active manager is "not placed yet". Inactive
 * people never appear.
 */

export type OrgPerson = {
  id: string;
  name: string;
  designation: string;
  role: string;
  /** Name of the person's custom role, if any; shown instead of `role`. */
  roleLabel?: string | null;
  /** Reporting Manager's User.id, or null. May point at someone inactive. */
  managerId: string | null;
  /** Their current projects that the viewer may see (from /api/our-team). */
  projects?: { id: number; name: string }[];
};

export type OrgNode = OrgPerson & { reports: OrgNode[]; totalReports: number };

export type OrgTree = { roots: OrgNode[]; unplaced: OrgPerson[] };

export function buildOrgTree(people: OrgPerson[]): OrgTree {
  const byId = new Map(people.map((p) => [p.id, p]));
  const childrenOf = new Map<string, OrgPerson[]>();
  const isHead = (p: OrgPerson) => p.role === "Admin";
  const hasManager = (p: OrgPerson) =>
    !!p.managerId && p.managerId !== p.id && byId.has(p.managerId) &&
    // An Admin under a non-Admin (old data) heads their own branch instead.
    (!isHead(p) || isHead(byId.get(p.managerId) as OrgPerson));

  for (const p of people) {
    if (!hasManager(p)) continue;
    const list = childrenOf.get(p.managerId as string) ?? [];
    list.push(p);
    childrenOf.set(p.managerId as string, list);
  }

  const seen = new Set<string>();
  function node(p: OrgPerson): OrgNode {
    seen.add(p.id);
    const reports = (childrenOf.get(p.id) ?? [])
      .filter((c) => !seen.has(c.id)) // a bad cycle in old data must not recurse forever
      .map(node)
      .sort(byName);
    const totalReports = reports.reduce((n, r) => n + 1 + r.totalReports, 0);
    return { ...p, reports, totalReports };
  }

  const roots = people
    .filter((p) => !hasManager(p) && (isHead(p) || p.role === "Lead"))
    .map(node)
    .sort(byName);
  const unplaced = people
    .filter((p) => !seen.has(p.id))
    .sort(byName);
  return { roots, unplaced };
}

function byName(a: { name: string }, b: { name: string }) {
  return a.name.localeCompare(b.name);
}

/** Ids of everyone below `id` in the reporting line (not `id` itself). */
export function descendantIds(people: OrgPerson[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop() as string;
    for (const p of people) {
      if (p.managerId === cur && !out.has(p.id) && p.id !== id) {
        out.add(p.id);
        stack.push(p.id);
      }
    }
  }
  return out;
}
