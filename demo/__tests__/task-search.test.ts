import { describe, it, expect } from "vitest";
import { taskMatchRank, ticketNumber } from "@/lib/task-search";

const task = { id: 1760, projectId: 87, title: "Fix cable sizing report" };

describe("ticketNumber", () => {
  it("uses the project's key when it has one", () => {
    expect(ticketNumber(task, "CRM")).toBe("CRM-1760");
  });

  it("falls back to P<project id>", () => {
    expect(ticketNumber(task)).toBe("P87-1760");
    expect(ticketNumber(task, null)).toBe("P87-1760");
    expect(ticketNumber(task, "")).toBe("P87-1760");
  });
});

describe("taskMatchRank", () => {
  const rank = (q: string) => taskMatchRank(q, task, "P87-1760");

  it.each(["P87-1760", "p87-1760", "  P87-1760 ", "p87 1760", "P87 - 1760", "1760", "#1760"])(
    "%j is an exact ticket match",
    (q) => {
      expect(rank(q)).toBe(0);
    },
  );

  it("matches part of the ticket number", () => {
    expect(rank("P87-17")).toBe(1);
    expect(rank("p87")).toBe(1);
    expect(rank("176")).toBe(1);
  });

  it("does not match a ticket on one or two characters", () => {
    expect(rank("17")).toBeNull();
    expect(rank("87")).toBeNull();
  });

  it("matches part of the title, whatever the case", () => {
    expect(rank("cable SIZING")).toBe(2);
    // A short query still searches titles.
    expect(rank("fi")).toBe(2);
  });

  it("returns null for no match and for an empty query", () => {
    expect(rank("P88-1760")).toBeNull();
    expect(rank("invoice")).toBeNull();
    expect(rank("   ")).toBeNull();
  });

  it("prefers the ticket over a title that happens to contain the query", () => {
    const other = { id: 5, title: "Follow up on P87-1760" };
    expect(taskMatchRank("P87-1760", other, "P87-5")).toBe(2);
    expect(rank("P87-1760")).toBe(0);
  });
});
