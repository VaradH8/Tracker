/**
 * Finding a task by what people actually type: part of its title, or its
 * ticket number ("P87-1760", "p87 1760", "#1760" or just "1760").
 *
 * This only ranks tasks the caller already holds. What a person may see is
 * decided by the server when the task list is loaded, not here.
 */

/** A task's ticket number: "<project key>-<task id>". The key falls back
 *  to "P<project id>", as it does in /api/v1 and the task drawer. */
export function ticketNumber(
  task: { id: number; projectId: number },
  projectKey?: string | null,
): string {
  return `${projectKey || `P${task.projectId}`}-${task.id}`;
}

/**
 * How well a task matches a search, or null when it does not.
 * 0 = the ticket number or task id exactly, 1 = part of the ticket
 * number, 2 = part of the title. Lower sorts first.
 */
export function taskMatchRank(
  query: string,
  task: { id: number; title: string },
  ticket: string,
): 0 | 1 | 2 | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  // "P87 1760", "p87 - 1760" and "#1760" are all the same ticket to a person.
  const asTicket = q.replace(/^#/, "").replace(/\s*-\s*|\s+/g, "-");
  const t = ticket.toLowerCase();
  if (asTicket === t || asTicket === String(task.id)) return 0;
  // A lone digit or two would match half the tickets in the system, so
  // partial ticket matches need the project part or at least 3 characters.
  if (asTicket.length >= 3 && t.includes(asTicket)) return 1;
  if (task.title.toLowerCase().includes(q)) return 2;
  return null;
}
