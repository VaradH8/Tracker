import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SessionUser } from "@/lib/auth";

vi.mock("@/lib/db", () => ({
  prisma: {
    task: { findUnique: vi.fn() },
    taskAssignee: { findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
  },
}));

vi.mock("@/lib/server-access", () => ({
  requireUser: vi.fn(),
  canAccessProject: vi.fn(),
  assigneesOutsideProject: vi.fn(),
  userByFirstName: vi.fn(),
  canEditTasks: (r: string) => r === "Admin" || r === "Lead" || r === "Coordinator",
}));

import { prisma } from "@/lib/db";
import {
  assigneesOutsideProject,
  canAccessProject,
  requireUser,
  userByFirstName,
} from "@/lib/server-access";
import { POST } from "@/app/api/tasks/[id]/assignees/route";

function actor(role: SessionUser["role"]): SessionUser {
  return { id: `u-${role}`, email: `${role}@x.com`, name: role, role, isAdmin: role === "Admin" };
}

function call(body: Record<string, unknown>) {
  return POST(
    new Request("http://t/api/tasks/5/assignees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "5" }) },
  );
}

beforeEach(() => {
  vi.mocked(requireUser).mockReset().mockResolvedValue(actor("Coordinator"));
  vi.mocked(canAccessProject).mockReset().mockResolvedValue(true);
  vi.mocked(assigneesOutsideProject).mockReset().mockResolvedValue([]);
  vi.mocked(userByFirstName)
    .mockReset()
    .mockResolvedValue({ id: "u-target", name: "Tar Get" } as never);
  // First call loads the task, the second re-reads it for the response.
  vi.mocked(prisma.task.findUnique)
    .mockReset()
    .mockResolvedValue({ projectId: 7, assignees: [] } as never);
  vi.mocked(prisma.taskAssignee.findUnique).mockReset().mockResolvedValue(null);
  vi.mocked(prisma.taskAssignee.create).mockReset();
  vi.mocked(prisma.taskAssignee.delete).mockReset();
});

describe("POST /api/tasks/[id]/assignees — only the project's own people", () => {
  it("403 for a Developer, who cannot reassign at all", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Developer"));
    const res = await call({ name: "Tar", action: "add" });
    expect(res.status).toBe(403);
    expect(prisma.taskAssignee.create).not.toHaveBeenCalled();
  });

  it("403 adding somebody who is not on the task's project", async () => {
    vi.mocked(assigneesOutsideProject).mockResolvedValue(["u-target"]);
    const res = await call({ name: "Tar", action: "add" });
    expect(res.status).toBe(403);
    expect(assigneesOutsideProject).toHaveBeenCalledWith(7, ["u-target"]);
    expect(prisma.taskAssignee.create).not.toHaveBeenCalled();
  });

  it("403 for an Admin too: the rule is about the assignee, not the assigner", async () => {
    vi.mocked(requireUser).mockResolvedValue(actor("Admin"));
    vi.mocked(assigneesOutsideProject).mockResolvedValue(["u-target"]);
    const res = await call({ name: "Tar", action: "toggle" });
    expect(res.status).toBe(403);
    expect(prisma.taskAssignee.create).not.toHaveBeenCalled();
  });

  it("adds somebody who is on the project", async () => {
    const res = await call({ name: "Tar", action: "add" });
    expect(res.status).toBe(200);
    expect(prisma.taskAssignee.create).toHaveBeenCalledWith({
      data: { taskId: 5, userId: "u-target" },
    });
  });

  it("still takes off somebody who has since left the project", async () => {
    vi.mocked(prisma.taskAssignee.findUnique).mockResolvedValue({
      taskId: 5,
      userId: "u-target",
    } as never);
    vi.mocked(assigneesOutsideProject).mockResolvedValue(["u-target"]);
    const res = await call({ name: "Tar", action: "toggle" });
    expect(res.status).toBe(200);
    expect(prisma.taskAssignee.delete).toHaveBeenCalled();
  });
});
