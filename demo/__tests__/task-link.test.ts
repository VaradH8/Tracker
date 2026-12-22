import { describe, it, expect } from "vitest";
import { taskIdFromSearch, taskLink } from "@/lib/task-link";

describe("taskLink", () => {
  it("builds a My Tasks link that names the task", () => {
    expect(taskLink("https://tracker.example.com", 142)).toBe(
      "https://tracker.example.com/my-tasks?task=142",
    );
  });

  it("tolerates a trailing slash on the origin", () => {
    expect(taskLink("https://tracker.example.com/", 7)).toBe(
      "https://tracker.example.com/my-tasks?task=7",
    );
  });

  it("round-trips through taskIdFromSearch", () => {
    const url = new URL(taskLink("https://t.example.com", 31));
    expect(taskIdFromSearch(url.search)).toBe(31);
  });
});

describe("taskIdFromSearch", () => {
  it("reads the id alongside other parameters", () => {
    expect(taskIdFromSearch("?new=task&task=12")).toBe(12);
  });

  it.each(["", "?task=", "?task=abc", "?task=-3", "?task=0", "?task=1.5", "?task=12abc", "?other=4"])(
    "returns null for %j",
    (search) => {
      expect(taskIdFromSearch(search)).toBeNull();
    },
  );
});
