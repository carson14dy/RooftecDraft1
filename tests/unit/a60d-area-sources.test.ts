import { describe, expect, it } from "vitest";

import { isRunning, NAMED_REGIONS, storedRowsOf } from "../../app/pages/settings/AreaSourcesPane";
import { PUBLIC_SOURCES } from "../../server/public-sources";

describe("A60d Area data sources pane helpers", () => {
  it("names the same regions as the server's named-field sources", () => {
    expect([...NAMED_REGIONS].sort()).toEqual(Object.keys(PUBLIC_SOURCES).sort());
  });
  it("keeps a layer never read unknown, not zero", () => {
    expect(storedRowsOf(undefined)).toBeNull();
    expect(storedRowsOf({ store: null, lastRun: null, message: null })).toBeNull();
    expect(storedRowsOf({ store: { dataAsOf: "2026-12-01", rowCount: 5, storedRows: 7 }, lastRun: null, message: null })).toBe(7);
  });
  it("polls only while a run is running", () => {
    const run = (state: "running" | "done" | "failed") => ({ store: null, message: null, lastRun: { id: "r", state, rowsNew: 0, rowsChanged: 0, failure: null } });
    expect(isRunning(undefined)).toBe(false);
    expect(isRunning({ parcels: run("done"), permits: run("failed") })).toBe(false);
    expect(isRunning({ parcels: run("done"), permits: run("running") })).toBe(true);
  });
});
