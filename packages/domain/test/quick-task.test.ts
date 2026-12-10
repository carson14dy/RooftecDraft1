import { describe, expect, it } from "vitest";

import { parseDue, parseQuickTask } from "../src/quick-task";

// 2026-12-09 is a Wednesday.
const today = "2026-12-09";
const due = (text: string, t = today) => parseQuickTask(text, t).due;

describe("parseQuickTask (A21)", () => {
  it("reads tomorrow and a job token together", () => {
    expect(parseQuickTask("Call Pat tomorrow #P-1042", today)).toEqual({
      title: "Call Pat",
      due: "2026-12-10",
      jobNumber: "P-1042",
      dueError: null,
    });
  });
  it("reads today, next week and the weekday words", () => {
    expect(due("Order shingles today")).toBe(today);
    expect(due("Order shingles next week")).toBe("2026-12-16");
    expect(due("Walk roof Friday")).toBe("2026-12-11");
    expect(due("Walk roof fri")).toBe("2026-12-11");
    expect(due("Walk roof MONDAY")).toBe("2026-12-14");
  });
  it("makes today's own weekday seven days on", () => {
    expect(due("Meet wednesday")).toBe("2026-12-16");
    expect(due("Meet wed")).toBe("2026-12-16");
  });
  it("rolls over month and year ends", () => {
    expect(due("x tomorrow", "2026-12-31")).toBe("2027-01-01");
    expect(due("x next week", "2026-12-28")).toBe("2027-01-04");
    expect(due("x tomorrow", "2026-02-28")).toBe("2026-03-01");
    expect(due("x friday", "2026-12-30")).toBe("2027-01-01");
  });
  it("reads leap days", () => {
    expect(due("x tomorrow", "2028-02-28")).toBe("2028-02-29");
    expect(due("x tomorrow", "2027-02-28")).toBe("2027-03-01");
    expect(due("x 2/29/2028")).toBe("2028-02-29");
    expect(due("x 2/29")).toBe("2028-02-29");
    expect(parseQuickTask("x 2/29/2027", today).dueError).not.toBeNull();
  });
  it("reads M/D, M/D/YYYY and ISO days", () => {
    expect(due("Invoice 12/20")).toBe("2026-12-20");
    expect(due("Invoice 12/9")).toBe(today);
    expect(due("Invoice 3/4")).toBe("2027-03-04");
    expect(due("Invoice 12/8")).toBe("2027-12-08");
    expect(due("Invoice 1/5/2028")).toBe("2028-01-05");
    expect(due("Invoice 2026-12-24")).toBe("2026-12-24");
    expect(parseQuickTask("Invoice 12/20", today).title).toBe("Invoice");
  });
  it("never guesses an invalid date and leaves it in the title", () => {
    for (const t of ["Pay 2/30", "Pay 13/1", "Pay 2026-02-30", "Pay 4/31/2026"]) {
      const r = parseQuickTask(t, today);
      expect(r.due).toBeNull();
      expect(r.dueError).not.toBeNull();
      expect(r.title).toBe(t);
    }
  });
  it("leaves unknown words in the title", () => {
    const r = parseQuickTask("Call Pat soon", today);
    expect(r).toEqual({ title: "Call Pat soon", due: null, jobNumber: null, dueError: null });
  });
  it("cleans the title", () => {
    expect(parseQuickTask("  Call   Pat  tomorrow ,  re: bid  ", today).title).toBe("Call Pat, re: bid");
    expect(parseQuickTask("#P-7 Call Pat", today)).toMatchObject({ title: "Call Pat", jobNumber: "P-7" });
    expect(parseQuickTask("Call #p-1042 Pat", today)).toMatchObject({ title: "Call Pat", jobNumber: "P-1042" });
    expect(parseQuickTask("Call Pat tomorrow.", today).title).toBe("Call Pat.");
  });
  it("keeps the original text when nothing else is left", () => {
    expect(parseQuickTask("tomorrow", today)).toMatchObject({ title: "tomorrow", due: "2026-12-10" });
    expect(parseQuickTask("tomorrow #P-1042", today)).toMatchObject({ title: "tomorrow #P-1042", jobNumber: "P-1042" });
  });
  it("does not read words that merely contain a due word", () => {
    expect(due("Monday.com login")).toBeNull();
    expect(due("Fix sunroom")).toBeNull();
    expect(due("Call about #P-1042x")).toBeNull();
  });
  it("rejects a bad today", () => {
    expect(() => parseQuickTask("x", "nope")).toThrow(RangeError);
    expect(() => parseDue("x", "nope")).toThrow(RangeError);
  });
});

describe("parseDue (A21)", () => {
  it("gives no day and no error for empty text", () => {
    expect(parseDue("", today)).toEqual({ due: null, error: null });
    expect(parseDue("   ", today)).toEqual({ due: null, error: null });
  });
  it("reads each form", () => {
    expect(parseDue("Tomorrow", today).due).toBe("2026-12-10");
    expect(parseDue(" next  week ", today).due).toBe("2026-12-16");
    expect(parseDue("thu", today).due).toBe("2026-12-10");
    expect(parseDue("1/2", today).due).toBe("2027-01-02");
    expect(parseDue("1/2/2030", today).due).toBe("2030-01-02");
    expect(parseDue("2026-12-09", today).due).toBe(today);
  });
  it("names unreadable text", () => {
    expect(parseDue("blah", today)).toEqual({ due: null, error: "Could not read “blah” as a date." });
    expect(parseDue("soon tomorrow", today).error).toBe("Could not read “soon tomorrow” as a date.");
  });
  it("reads a day before 'in the ...' as a day: 'in' is a unit only when no phrase follows it", () => {
    expect(parseQuickTask("Call Pat due 3/4 in the morning", today)).toMatchObject({ title: "Call Pat due in the morning", due: "2027-03-04" });
    expect(due("Visit 3/4 in a week")).toBe("2027-03-04");
    expect(due("Visit 3/4 in my truck")).toBe("2027-03-04");
  });
  it("errors on an impossible date", () => {
    const r = parseDue("2/30", today);
    expect(r.due).toBeNull();
    expect(r.error).toContain("2/30");
  });
  it("does not read a size or a plain word as a day", () => {
    expect(parseQuickTask("Order 3/4 inch plywood", today)).toMatchObject({ title: "Order 3/4 inch plywood", due: null, dueError: null });
    expect(due('Order 3/4" plywood')).toBeNull();
    expect(due("Cut 1/2 in ply")).toBeNull();
    expect(due("Buy 5/8 ft stock")).toBeNull();
    expect(due("Cut 1/2 in. ply")).toBeNull();
    expect(due("Cut 1/2 in")).toBeNull();
    expect(due("Order 3/4 inch plywood friday")).toBe("2026-12-11");
    expect(parseQuickTask("Order 3/4 inch plywood 12/20", today)).toMatchObject({ title: "Order 3/4 inch plywood", due: "2026-12-20" });
    expect(parseQuickTask("Check sun shade", today)).toMatchObject({ title: "Check sun shade", due: null });
    expect(due("Fix sat dish today")).toBe(today);
    expect(parseQuickTask("Fix sat dish today", today).title).toBe("Fix sat dish");
    expect(due("Call mon amie")).toBeNull();
  });
  it("takes a short weekday only last or after on, by or due", () => {
    expect(due("Walk roof fri")).toBe("2026-12-11");
    expect(due("Walk roof fri.")).toBe("2026-12-11");
    expect(due("Walk by fri roof")).toBe("2026-12-11");
    expect(due("Report due mon morning")).toBe("2026-12-14");
    expect(due("Report on thurs afternoon")).toBe("2026-12-10");
    expect(due("Walk fri roof")).toBeNull();
    expect(due("Meet friday at the shop")).toBe("2026-12-11");
  });
});
