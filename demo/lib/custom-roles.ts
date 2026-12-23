/**
 * Custom roles: names an Admin adds on top of the built-in roles, such as
 * "QA Engineer" or "Project Manager".
 *
 * A custom role is a label over an existing access level, the way HR is a
 * label over Co-ordinator. Someone given one has `User.primaryRole` set to
 * the role's `baseRole`, so every permission check in the app keeps
 * working unchanged and a custom role can never grant more than its base.
 * Only the name people see differs.
 */
import type { AnyRole } from "./role-access";

/** Built-in roles a custom role may be based on. Admin is left out on
 *  purpose: full control is only ever handed out under its own name. */
export const CUSTOM_ROLE_BASES: AnyRole[] = [
  "Lead",
  "Coordinator",
  "HR",
  "BusinessDeveloper",
  "Developer",
];

export function isCustomRoleBase(value: unknown): value is AnyRole {
  return typeof value === "string" && (CUSTOM_ROLE_BASES as string[]).includes(value);
}

/** Names that would be mistaken for a built-in role, compared without
 *  case, spaces or hyphens ("co-ordinator", "Business Developer"). */
const RESERVED = [
  "admin",
  "administrator",
  "lead",
  "coordinator",
  "hr",
  "businessdeveloper",
  "developer",
  "serviceaccount",
];

export const CUSTOM_ROLE_NAME_MAX = 40;

/** Tidy a role name as typed: trimmed, inner whitespace collapsed. */
export function cleanRoleName(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
}

/** Why this name can't be used for a custom role, or null if it can. */
export function customRoleNameProblem(name: string): string | null {
  if (name.length < 2) return "Give the role a name of at least 2 characters.";
  if (name.length > CUSTOM_ROLE_NAME_MAX) {
    return `Keep the role name to ${CUSTOM_ROLE_NAME_MAX} characters or fewer.`;
  }
  if (RESERVED.includes(name.toLowerCase().replace(/[\s-]/g, ""))) {
    return "That name is already a built-in role.";
  }
  return null;
}
