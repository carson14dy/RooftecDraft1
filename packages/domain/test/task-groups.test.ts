import { describe, expect, it } from "vitest";

import { taskGroup } from "../src/task-groups";

describe("taskGroup (A21)", () => {
  const today = "2026-12-09";
  it("puts an open task before today in overdue, on today in today, after it in later", () => {
    expect(taskGroup({ due: "2026-12-08", done: false }, today)).toBe("overdue");
    expect(taskGroup({ due: "2025-12-31", done: false }, today)).toBe("overdue");
    expect(taskGroup({ due: "2026-12-09", done: false }, today)).toBe("today");
    expect(taskGroup({ due: "2026-12-10", done: false }, today)).toBe("later");
    expect(taskGroup({ due: "2027-01-01", done: false }, today)).toBe("later");
  });
  it("compares across a month and a year end", () => {
    expect(taskGroup({ due: "2026-12-31", done: false }, "2027-01-01")).toBe("overdue");
    expect(taskGroup({ due: "2027-01-01", done: false }, "2026-12-31")).toBe("later");
    expect(taskGroup({ due: "2028-02-29", done: false }, "2028-02-29")).toBe("today");
  });
  it("gives a task with no due date its own group, never overdue or today", () => {
    expect(taskGroup({ due: null, done: false }, today)).toBe("no-date");
  });
  it("keeps a done task in done whatever its due date", () => {
    for (const due of ["2026-12-01", today, "2027-01-01", null]) expect(taskGroup({ due, done: true }, today)).toBe("done");
  });
  it("refuses a date that is not a day", () => {
    expect(() => taskGroup({ due: "tomorrow", done: false }, today)).toThrow(RangeError);
    expect(() => taskGroup({ due: null, done: false }, "2026-13-40")).toThrow(RangeError);
  });
});
