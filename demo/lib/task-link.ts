/**
 * A link that opens one task, for pasting into chat or email.
 *
 * It points at My Tasks, a page every role can open, with the task id in
 * the query. TaskDrawerProvider reads it on load and opens the drawer.
 * The link itself grants nothing: the task is fetched with the reader's
 * own session, so someone who may not see it gets a "no access" message.
 */
const PARAM = "task";

export function taskLink(origin: string, taskId: number): string {
  return `${origin.replace(/\/+$/, "")}/my-tasks?${PARAM}=${taskId}`;
}

/** The task id named in a URL's query string, or null if there is none
 *  or it is not a positive whole number. */
export function taskIdFromSearch(search: string): number | null {
  const raw = new URLSearchParams(search).get(PARAM);
  if (!raw || !/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
