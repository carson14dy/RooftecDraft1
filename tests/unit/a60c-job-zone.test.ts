import { afterEach, describe, expect, it, vi } from "vitest";

import { forgetJobZones, jobZoneFor, pickZone } from "../../app/lib/job-zone";

// A60c: a job's pages read dates in the job's own time zone (its area's, else the company's); the viewer's zone and then the pages' own literal come after it.
afterEach(() => {
  forgetJobZones();
  vi.unstubAllGlobals();
});
const answer = (body: unknown, ok = true) => vi.fn(async () => ({ ok, text: async () => JSON.stringify(body) }));

describe("which zone a job page reads in", () => {
  it("the job's zone first, then the viewer's, then nothing (the page's own literal)", () => {
    expect(pickZone("America/Denver", "America/Chicago")).toBe("America/Denver");
    expect(pickZone(null, "America/Chicago")).toBe("America/Chicago");
    expect(pickZone(undefined, undefined)).toBeUndefined();
  });
  it("a zone the browser cannot use is ignored", () => {
    expect(pickZone("Not/AZone", "America/Chicago")).toBe("America/Chicago");
  });
});

describe("the job's zone from the project read", () => {
  it("reads GET /api/projects/:id once per job and keeps the answer", async () => {
    const f = answer({ id: "j1", time_zone: "America/Denver" });
    vi.stubGlobal("fetch", f);
    expect(await jobZoneFor("j1")).toBe("America/Denver");
    expect(await jobZoneFor("j1")).toBe("America/Denver");
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls as unknown as string[][])[0]![0]).toBe("/api/projects/j1");
  });
  it("no zone in the read, or a failed read: null, and a failure is tried again later", async () => {
    vi.stubGlobal("fetch", answer({ id: "j2" }));
    expect(await jobZoneFor("j2")).toBeNull();
    vi.stubGlobal("fetch", answer({ message: "no" }, false));
    expect(await jobZoneFor("j3")).toBeNull();
    const f = answer({ time_zone: "America/Denver" });
    vi.stubGlobal("fetch", f);
    expect(await jobZoneFor("j3")).toBe("America/Denver");
  });
});
