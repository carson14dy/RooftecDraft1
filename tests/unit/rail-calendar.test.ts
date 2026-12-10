// A22 T4: the rail's Calendar popup (P-10) from the Tools page's calendar feed: today and the next events in the company's
// day and zone (never the browser's), rows linking to /tools/cal, no amount, first use, unread is not empty. Synthetic data only.
import { describe, expect, it } from "vitest";

import { viewerFrom } from "../../app/lib/viewer";
import type { CalEvent, CalFeed } from "../../app/pages/tools/values";
import { LIVE_LOCAL, liveValues } from "../../app/shell/popups/live";
import { PopupManager } from "../../app/shell/popups/manager";
import { afterCalRead, NO_CAL_HELD, NO_RAIL_CAL, onReopen, whenNoRead, type RailCalState } from "../../app/shell/popups/rail-cal";
import { localStore } from "../../app/shell/popups/state";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";

const me = viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role: "owner_admin", companyName: "Example Roofing" }));
const ev = (id: string, over: Partial<CalEvent> = {}): CalEvent => ({
  source: "calendar", id, kind: "office", title: "Event " + id, startsOn: "2026-12-10", endsOn: "2026-12-10", startTime: "09:30", endTime: "10:30", state: "confirmed", projectId: null, jobNumber: null, ...over,
});
const feed = (over: Partial<CalFeed> = {}): CalFeed => ({
  from: "2026-12-06", to: "2026-12-12", today: "2026-12-10", timeZone: "America/Chicago", hasAny: true,
  can: { write: true, office: true, decide: true, settings: true }, events: [], chips: [], undated: [], ...over,
});
const ready = (f: CalFeed, stale = false): RailCalState => ({ state: "ready", feed: f, stale });

function values(railCal: RailCalState | undefined, local = LIVE_LOCAL, onLocal: (p: any) => void = () => undefined) {
  return liveValues(new PopupManager(localStore()), {
    viewer: me, query: "", offline: false, keys: true, onKeys: () => undefined, act: NO_PEOPLE, local, onLocal, railCal,
  }) as Record<string, any>;
}

describe("the rail's Calendar popup shows the feed's today and next events (A22)", () => {
  it("draws the feed's week and today, not the browser's clock", () => {
    const v = values(ready(feed()));
    expect(v.shCalDays.map((d: any) => d.n + (d.on === "true" ? "*" : ""))).toEqual(["6", "7", "8", "9", "10*", "11", "12"]);
    expect(v.shCalDays[4]).toMatchObject({ cls: " is-today", label: "Thursday, Dec 10, today", w: "T" });
    expect(v.shCalHead).toBe("Today · Thursday, Dec 10");
  });

  it("lists today's events, then the next days', each linking to /tools/cal; earlier days are left out", () => {
    const v = values(ready(feed({ events: [
      ev("past", { startsOn: "2026-12-08", endsOn: "2026-12-08" }),
      ev("later", { startsOn: "2026-12-11", endsOn: "2026-12-11", startTime: "08:00" }),
      ev("pm", { startTime: "14:30" }),
      ev("am"),
      ev("gone", { state: "cancelled" }),
      ev("run", { startsOn: "2026-12-09", endsOn: "2026-12-11", startTime: null, endTime: null, kind: "install", source: "schedule", jobNumber: "P-0007" }),
    ] })));
    expect(v.shCalItems.map((r: any) => [r.time, r.title])).toEqual([["9:30 am", "Event am"], ["2:30 pm", "Event pm"], ["All day", "Install P-0007"], ["8:00 am", "Event later"]]);
    expect(v.shCalItems.every((r: any) => r.href === "/tools/cal")).toBe(true);
    expect(v.shCalItems[3].sub).toBe("Fri Dec 11");
    expect(v.shCalCount).toBe("4 events · Times are Central");
    expect(v.shCalNone).toBe(false);
  });

  it("a picked day shows only that day; a legal date is an all-day row with no amount", () => {
    const f = feed({ events: [ev("a"), ev("b", { startsOn: "2026-12-11", endsOn: "2026-12-11" })], chips: [{ kind: "ftc", category: "legal", label: "server label", jobNumber: "P-0009", projectId: "p9", sourceId: "s", day: "2026-12-11" }] });
    let got: any = null;
    const v = values(ready(f), { ...LIVE_LOCAL, calDay: 5 }, (p) => (got = p));
    expect(v.shCalHead).toBe("Friday, Dec 11");
    expect(v.shCalItems.map((r: any) => [r.time, r.title])).toEqual([["9:30 am", "Event b"], ["All day", "FTC cancellation window ends · P-0009"]]);
    expect(JSON.stringify(v.shCalItems)).not.toMatch(/\$|amount/i);
    v.shCalDays[2].pick();
    expect(got).toEqual({ calDay: 2 });
  });

  it("an empty day says nothing scheduled; first use and unread are never drawn as an empty day", () => {
    expect(values(ready(feed())).shCalNone).toBe(true);
    const first = values(ready(feed({ hasAny: false })));
    expect(first).toMatchObject({ shCalNone: false, shCalCount: "No appointments yet.", shCalItems: [] });
    for (const s of [NO_RAIL_CAL, undefined, { state: "unavailable" as const, feed: null, stale: false }]) {
      const v = values(s);
      expect(v).toMatchObject({ shCalNone: false, shCalItems: [], shCalDays: [], shBookShow: false });
      expect(v.shCalCount).not.toBe("");
    }
    expect(values(ready(feed({ events: [ev("a")] }), true)).shCalCount).toMatch(/could not be refreshed/);
  });

  it("a failed read keeps the last good feed for the same person, and another person never sees it", () => {
    const good = afterCalRead(NO_CAL_HELD, "c:u1", feed());
    expect(good.state).toMatchObject({ state: "ready", stale: false });
    expect(afterCalRead(good, "c:u1", null).state).toMatchObject({ state: "ready", stale: true });
    expect(afterCalRead(good, "c:u2", null).state).toMatchObject({ state: "unavailable", feed: null });
    expect(afterCalRead(NO_CAL_HELD, "c:u1", null).state.state).toBe("unavailable");
  });

  it("the count counts events only: a legal date is a row, not an event", () => {
    const chip = { kind: "ftc", category: "legal", label: "x", jobNumber: "P-0009", projectId: "p9", sourceId: "s", day: "2026-12-10" };
    const v = values(ready(feed({ events: [ev("a")], chips: [chip, { ...chip, kind: "sd_signing", sourceId: "t" }] })));
    expect(v.shCalItems).toHaveLength(3);
    expect(v.shCalCount).toBe("1 event · Times are Central");
    expect(values(ready(feed({ chips: [chip] }))).shCalCount).toBe("");
  });

  it("opening again keeps the held feed as it was (only a failed read marks it out of date); offline with nothing read is unavailable, never Loading", () => {
    const held = afterCalRead(NO_CAL_HELD, "c:u1", feed());
    expect(onReopen(held, "c:u1")).toBe(held);
    expect(onReopen(held, "c:u1").state).toMatchObject({ state: "ready", stale: false });
    expect(afterCalRead(held, "c:u1", null).state).toMatchObject({ state: "ready", stale: true });
    expect(onReopen(held, "c:u2")).toBe(held);
    expect(onReopen(NO_CAL_HELD, "c:u1")).toBe(NO_CAL_HELD);
    expect(afterCalRead(onReopen(held, "c:u1"), "c:u1", feed()).state.stale).toBe(false);
    expect(whenNoRead(NO_RAIL_CAL, true)).toMatchObject({ state: "unavailable", feed: null });
    expect(whenNoRead(NO_RAIL_CAL, false)).toBe(NO_RAIL_CAL);
    const keep = ready(feed());
    expect(whenNoRead(keep, true)).toBe(keep);
    expect(values(whenNoRead(NO_RAIL_CAL, true)).shCalCount).toMatch(/cannot be shown/);
  });

  it("the pinned booking card (its sample line and address) stays undrawn", () => {
    expect(values(ready(feed())).shBookShow).toBe(false);
  });
});
