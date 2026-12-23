# 02 — Roles & Permissions

Two modules, two separate sets of roles. Every rule below is enforced on the server; the UI only hides what the server would refuse.

## Tracker roles

Each account has one global role (`User.primaryRole`). On top of it, a person can be rostered on a project as **Lead**, **Co-ordinator**, **Developer** or **BD**, which widens what they can do on that project only.

| Role | In one line | Lands on |
| --- | --- | --- |
| **Admin** | Runs the organisation: every project, users, settings, backups, clients. | `/dashboard` |
| **Lead** | Senior tech lead: task authority on their projects; sees their team (people who report to them); a Reporting Manager. | `/my-day` |
| **Coordinator** | Runs the projects they co-ordinate: plans, assigns and tracks every task there. | `/my-day` |
| **HR** | Co-ordinator access, plus onboarding people (Users page, never Admins) and the official performance review download and HR rating. | `/my-day` |
| **BusinessDeveloper** | Clients, pipeline and the projects they create or are rostered on. | `/projects` |
| **Developer** | Their own tasks: updates status, logs time, raises tasks on projects they're rostered on. | `/my-tasks` |

HR is resolved to **Coordinator** for every access check (`lib/role-access.ts`); the real role is kept only for HR-specific privileges and labels.

### Custom roles

An Admin can add role names of their own from **Users → Manage roles**, for example "QA Engineer" or "Project Manager" (`CustomRole` table, rules in `demo/lib/custom-roles.ts`).

- A custom role is a **name over an existing access level**. It is created with a base role (Lead, Coordinator, HR, BusinessDeveloper or Developer — never Admin), and a person given it has `User.primaryRole` set to that base. Every permission check therefore runs on the base role, unchanged; a custom role can never grant more than its base.
- The custom name is what people see: the Users page, Our Team, Team, Resources, the profile and the header.
- Only an Admin may add or remove a custom role (`POST /api/roles`, `DELETE /api/roles/{id}`). Admin and HR may list them and give them to people, within the same limits as any role change (`staffChangeRefusal`).
- Removing a custom role changes nobody's access: people who held it keep the base role and are shown under its name again.
- `/api/v1` reports the base role in `role`, as before.

Adding a role with permissions of its own is still a code change: see hard rule 6 in `CLAUDE.md`.

### Pages per role

| Page | Admin | Lead | Coordinator | HR | BD | Developer |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| Dashboard, Analytics, Audit, Settings | ✅ | | | | | |
| My Day, My Tasks | | ✅ | ✅ | ✅ | | ✅ |
| My team | | ✅ | ✅ | ✅ | | |
| Projects | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Resources, Engagement | ✅ | ✅ | ✅ | ✅ | | |
| Performance (others' reviews) | ✅ | ✅ (own team) | | ✅ | | |
| My performance | | | ✅ | ✅ | | ✅ |
| Users | ✅ | | | ✅ | | |
| Clients | ✅ | | | | ✅ | |
| Our Team (view) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Our Team (edit) | ✅ | | | ✅ | | |
| Leaves, Calendar, Notifications, Profile | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

Source of truth: `demo/lib/access.ts` (client) and the server helpers in `demo/lib/server-access.ts`.

### Key server rules

| Area | Rule | Helper |
| --- | --- | --- |
| Projects | Admin sees all. Co-ordinators see projects they co-ordinate or lead. Everyone else sees projects they are rostered on, or have a task on (a Lead also via their team). | `visibleProjectIds`, `canAccessProject` |
| Tasks | Admin and Co-ordinator see every task in their projects; a Lead sees their team's; others see tasks assigned to them or that they are responsible for; anyone rostered as Lead/Co-ordinator on a project sees all of its tasks. | `taskVisibilityFilter`, `canSeeTask` |
| Creating tasks | Admin/Lead/Co-ordinator, project Lead/Co-ordinators, and BD/Developers rostered on the project (a task can only be given to people on that project's roster, whatever their role — Admins included; enforced by `assigneesOutsideProject`). | `canCreateProjectTasks` |
| Task files | Upload/download: can see the task, or rostered on its project. Delete: an editor or an assignee of that task, and the file must belong to that task. | `canUseTaskFiles` |
| Someone else's time log or remark | Admin/Lead/Co-ordinator, on a project they can access. Owners can always remove their own. | route checks |
| Users | Admin manages everyone. HR manages non-Admins, can't grant Admin, can't change their own role. | `canManageStaff`, `staffChangeRefusal` |
| Our Team | Everyone signed in reads it; Admin and HR edit (HR never touches an Admin). Only active Admins and Leads can be a Reporting Manager, an Admin may report only to another Admin (e.g. a VP to the Director), and nobody may report to someone in their own subtree. "Remove (left the org)" deactivates the account and moves its direct reports to the leaver's own manager, in one transaction, with an audit entry. | `canManageStaff`, `staffChangeRefusal`, `reportingManagerProblem`, `removeFromHierarchy` |
| Performance | Reporting Manager (Admin or Lead) rates and comments; a Lead only for their reports; HR rates the HR section and downloads the Word form. | `canEditPerformance`, `canDownloadPerformance` |
| Financials, audit | Hidden from Developers; project audit for Admin/Lead/Co-ordinator. | `canSeeProjectFinancials`, `canSeeProjectAudit` |
| Settings, backups, email log, clients edit | Admin only. | `canManageUsers` |

## Engineering roles

`DomainUser.role`, one per account.

| Role | In one line |
| --- | --- |
| **Admin** | Runs the module: people, projects, allocations, KPIs. |
| **CEO** | Read-only portfolio view: dashboard, projects, forecast, resource engagement. |
| **Lead** | Manages projects and people, approves submissions; can also hold tags. |
| **TeamLead** | Supervises (approvals, forecast, people) and also does hands-on work. |
| **SME** | Hands-on: holds tags, submits deliveries, works Engineering tasks. |
| **Actionee** | Hands-on, as SME. |

| Screen | Who |
| --- | --- |
| Dashboard, Projects | Everyone, including CEO |
| My tags | Lead, TeamLead, SME, Actionee (tag holders) |
| Task log | Admin, Lead, TeamLead, SME, Actionee |
| Approvals, People | Admin, Lead, TeamLead (supervisors) |
| Forecast, Resource engagement | Supervisors + CEO |
| KPIs | Admin |

Source of truth: `demo/lib/domain.ts` (`SUPERVISOR_ROLES`, `PORTFOLIO_VIEWER_ROLES`, `TAG_HOLDER_ROLES`, `WORKING_ROLES`) and `requireDomainRole` in each `/api/domain/*` route.

## Accounts and sign-in

- Passwords: 10+ characters with a letter and a digit or symbol; stored with bcrypt.
- Sessions: 30 days, httpOnly + Secure + SameSite=Lax cookie; the database stores only the token's SHA-256. Any password change (self, admin reset, reset link) ends the account's other sessions.
- Lockout: 5 failed attempts per account / 50 per IP in 15 minutes (failures only).
- First admin: while a module has no users, its sign-up/bootstrap form creates an Admin. If `SETUP_TOKEN` is set, that form also asks for it.
- Forgot password (Tracker): a single-use 60-minute link by email. Without SMTP configured, the link waits in the Admin email log to be forwarded; with SMTP on, the log keeps no link.
