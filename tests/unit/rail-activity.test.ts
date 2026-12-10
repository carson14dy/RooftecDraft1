import { describe, expect, it, vi } from "vitest";

import { NO_COUNTS } from "../../app/shell/bag";
import {
  afterRead, mergeBadges, noHeld, NO_RAIL_READ, onBadgesRefresh, parseBadges, refreshBadges, railActivityValues, railWebsiteValues, whenNoRead, type RailActivityState,
} from "../../app/shell/popups/rail-activity";
import type { ActivityAnswer, ActivityRow } from "../../app/pages/tools/values";

const row = (o: Partial<ActivityRow> = {}): ActivityRow => ({
  id: "r1", kind: "money", code: "app.activity-payment-settled", params: { job: "P-1001" }, jobNumber: "P-1001", projectId: "proj-1",
  at: "2026-12-10T15:00:00Z", actorName: "Pat Example", ...o,
});
const answer = (o: Partial<ActivityAnswer> = {}): ActivityAnswer => ({
  filter: "all", rows: [row({ amountCents: 123_456 })], nextBefore: null, today: "2026-12-10", timeZone: "America/Chicago",
  can: { money: true, audit: false, filters: ["all"] }, ...o,
});
const ready = (a: ActivityAnswer, stale = false): RailActivityState => ({ state: "ready", data: a, stale });
const values = (state: RailActivityState, filter = "all") => railActivityValues({ state, filter, onFilter: () => undefined, fallbackZone: "America/Chicago" });

describe("the rail's Activity values (P-13)", () => {
  it("draws a row from its code and params; the amount only from amountCents; View job only with a job; Reply is off", () => {
    const v = values(ready(answer()));
    const [r] = v.shActs as Record<string, unknown>[];
    expect(r).toMatchObject({ title: "Payment recorded · $1,234.56 · P-1001", job: "P-1001", open: true, canReply: false, href: "/projects/proj-1" });
    expect(v.shActNone).toBe(false);
    const noAmount = values(ready(answer({ rows: [row({ kind: "money" })] }))).shActs as Record<string, unknown>[];
    expect(noAmount[0]!.title).toBe("Payment recorded · P-1001");
    expect(JSON.stringify(noAmount)).not.toContain("$");
    const noJob = values(ready(answer({ rows: [row({ projectId: null, jobNumber: null, params: {} })] }))).shActs as Record<string, unknown>[];
    expect(noJob[0]).toMatchObject({ open: false, href: "", job: "" });
  });

  it("a code with no phrase is drawn as 'Activity', never the server's text", () => {
    const [r] = values(ready(answer({ rows: [row({ code: "app.unknown", kind: "cust" })] }))).shActs as Record<string, unknown>[];
    expect(r!.title).toBe("Activity");
  });

  it("'Nothing new.' only for a read feed with no rows and no older page; unread is never empty", () => {
    expect(values(ready(answer({ rows: [] }))).shActNone).toBe(true);
    expect(values(ready(answer({ rows: [], nextBefore: "2026-12-01T00:00:00Z" }))).shActNone).toBe(false);
    for (const s of [NO_RAIL_READ, { state: "unavailable" as const, data: null, stale: false }]) {
      expect(values(s)).toMatchObject({ shActNone: false, shActs: [] });
    }
  });

  it("a chip that empties the first page while an older page waits falls back to All, never 'Nothing new.'", () => {
    const a = answer({ rows: [row({ id: "a", kind: "team" })], nextBefore: "2026-12-01T00:00:00Z" });
    const v = values(ready(a), "cust");
    expect(v.shActs).toHaveLength(1);
    expect(v.shActNone).toBe(false);
    expect((v.shActFilters as { label: string; on: string }[]).find((f) => f.on === "true")!.label).toBe("All");
    // With nothing older, the chip is honest: the whole feed has no customer row.
    const whole = values(ready(answer({ rows: [row({ id: "a", kind: "team" })] })), "cust");
    expect(whole).toMatchObject({ shActs: [], shActNone: true });
  });

  it("the chips pick rows by kind, and Mentions (no engine) is not offered", () => {
    const a = answer({ rows: [row({ id: "a", kind: "cust" }), row({ id: "b", kind: "team" })] });
    expect(values(ready(a), "team").shActs).toHaveLength(1);
    expect(values(ready(a), "ment").shActs).toHaveLength(2);
    expect((values(ready(a)).shActFilters as { label: string }[]).map((f) => f.label)).toEqual(["All", "Customers", "Team"]);
  });
});

describe("the rail's Website values (P-14)", () => {
  it("the first-use text for a read that landed; nothing for an unread one; no site or figure", () => {
    const w = { state: "ready" as const, data: {} as never, stale: false };
    expect(railWebsiteValues(w)).toEqual({ shSiteNone: true, shSiteSome: false, shKpis: [] });
    expect(railWebsiteValues(NO_RAIL_READ).shSiteNone).toBe(false);
    expect(railWebsiteValues({ state: "unavailable", data: null, stale: false }).shSiteNone).toBe(false);
  });
});

describe("held reads", () => {
  it("a failed read keeps the last good answer for the same person, marked stale; another person gets none", () => {
    const good = afterRead(noHeld<number>(), "c:u1", 1);
    expect(good.state).toEqual({ state: "ready", data: 1, stale: false });
    expect(afterRead(good, "c:u1", null).state).toMatchObject({ state: "ready", data: 1, stale: true });
    expect(afterRead(good, "c:u2", null).state).toMatchObject({ state: "unavailable", data: null });
    expect(whenNoRead(NO_RAIL_READ, true).state).toBe("unavailable");
    expect(whenNoRead(NO_RAIL_READ, false).state).toBe("loading");
  });
});

describe("the rail's badges merged into the shell's counts", () => {
  it("fills bookings and siteRequests, leaves drafts and the notices as they are", () => {
    const c = { ...NO_COUNTS, unread: 3, drafts: 0 };
    expect(mergeBadges(c, { bookings: 2, siteRequests: 1 })).toEqual({ ...c, bookings: 2, siteRequests: 1 });
  });
  it("no read or a failed one leaves the counts as they were; a bad answer is a failed read", () => {
    const c = { ...NO_COUNTS, bookings: 4 };
    expect(mergeBadges(c, null)).toBe(c);
    expect(mergeBadges(c, undefined)).toBe(c);
    for (const bad of [null, {}, { bookings: -1, siteRequests: 0 }, { bookings: "1", siteRequests: 0 }, { bookings: 1.5, siteRequests: 0 }]) expect(parseBadges(bad)).toBeNull();
    expect(parseBadges({ bookings: 1, siteRequests: 0, extra: 9 })).toEqual({ bookings: 1, siteRequests: 0 });
  });
});

describe("the badges' refresh signal", () => {
  it("tells every listener once per call, and not after it stopped listening", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onBadgesRefresh(a);
    const offB = onBadgesRefresh(b);
    refreshBadges();
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
    offA();
    refreshBadges();
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 2]);
    offB();
    refreshBadges();
    expect(b).toHaveBeenCalledTimes(2);
  });
});
