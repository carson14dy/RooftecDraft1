import { describe, expect, it } from "vitest";

import { runWords } from "../../app/pages/settings/StormImport";

// A60e: the words under "Import storms". A source that did not answer is counted, never shown as "no storms".
const run = { id: "r", from: "2026-11-15", to: "2026-12-14", reportsStored: 4, meshDays: 2, sourceDaysUnavailable: 0, failure: null };

describe("A60e: storm import words", () => {
  it("says so when nothing was imported yet, and while running", () => {
    expect(runWords(null)).toBe("No storm import yet.");
    expect(runWords({ ...run, state: "running" })).toBe("Importing storms for 2026-11-15 to 2026-12-14…");
  });
  it("shows the range and the counts, and counts the source days that did not answer", () => {
    expect(runWords({ ...run, state: "done" })).toBe("Last storm import: 2026-11-15 to 2026-12-14. 4 reports and 2 radar days stored.");
    expect(runWords({ ...run, state: "done", sourceDaysUnavailable: 3 })).toContain("3 source days unavailable.");
  });
  it("shows the failure line", () => {
    expect(runWords({ ...run, state: "failed", failure: "the import stopped (x)" })).toBe("Last storm import failed. the import stopped (x)");
  });
});
