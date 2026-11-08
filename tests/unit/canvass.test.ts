import { describe, expect, it } from "vitest";

import {
  CANVASS_STATUS_WORDS,
  CANVASS_STATUSES,
  canvassCsv,
  checkStatusChange,
  directionsLinks,
  isCanvassStatus,
  isKnockOutcome,
  KNOCK_OUTCOMES,
  licenceCurrent,
} from "../../packages/domain/src/canvass";

// MX4 canvassing rules (2026-11-08): plan decisions 3 and 4, LP3 (Do not knock is permanent) and W6 (a peddler
// licence on file before anyone knocks). Synthetic values only.

describe("canvass statuses", () => {
  it("are the six proposed in decision 4, each with words", () => {
    expect(CANVASS_STATUSES).toEqual(["not_visited", "no_answer", "not_interested", "interested", "inspection_booked", "do_not_knock"]);
    expect(CANVASS_STATUSES.map((s) => CANVASS_STATUS_WORDS[s])).toEqual(["Not visited", "No answer", "Not interested", "Interested", "Inspection booked", "Do not knock"]);
    expect(isCanvassStatus("interested")).toBe(true);
    expect(isCanvassStatus("damaged")).toBe(false);
  });

  it("count only the four door outcomes as knocks: Not visited and Do not knock need no knock", () => {
    expect(KNOCK_OUTCOMES).toEqual(["no_answer", "not_interested", "interested", "inspection_booked"]);
    expect(isKnockOutcome("not_visited")).toBe(false);
    expect(isKnockOutcome("do_not_knock")).toBe(false);
  });
});

describe("checkStatusChange", () => {
  it("keeps Do not knock for good, whatever comes next and whoever records it (LP3)", () => {
    for (const next of CANVASS_STATUSES) {
      expect(checkStatusChange("do_not_knock", next, true)).toMatchObject({ ok: false, code: "do_not_knock_permanent" });
    }
  });

  it("refuses a door-knock outcome without a peddler licence on file, and allows the rest (W6)", () => {
    for (const next of KNOCK_OUTCOMES) {
      expect(checkStatusChange(null, next, false)).toMatchObject({ ok: false, code: "peddler_licence_required" });
      expect(checkStatusChange("no_answer", next, true)).toEqual({ ok: true });
    }
    expect(checkStatusChange(null, "do_not_knock", false)).toEqual({ ok: true });
    expect(checkStatusChange("interested", "not_visited", false)).toEqual({ ok: true });
  });

  it("counts a licence as current through its last day, and one with no end date as current", () => {
    expect(licenceCurrent("2026-12-31", "2026-12-31")).toBe(true);
    expect(licenceCurrent("2026-12-31", "2027-01-01")).toBe(false);
    expect(licenceCurrent(null, "2030-01-01")).toBe(true);
  });
});

describe("directions and the export", () => {
  it("opens the phone's own maps app with only the building's coordinates", () => {
    expect(directionsLinks(43.5449952, -96.8047664)).toEqual({
      apple: "https://maps.apple.com/?daddr=43.544995,-96.804766",
      google: "https://www.google.com/maps/dir/?api=1&destination=43.544995,-96.804766",
    });
  });

  it("writes the company's rows with no address or contact column, quotes what needs it, and ends with the credit", () => {
    const csv = canvassCsv(
      [
        { buildingId: "b1", lat: 43.5, lng: -96.7, status: "interested", statusAt: "2026-11-08T17:00:00.000Z", assignedTo: "Sam, Estimator", notes: 2, lastActivityAt: "2026-11-08T17:05:00.000Z" },
        { buildingId: "b2", lat: 43.51, lng: -96.71, status: null, statusAt: null, assignedTo: null, notes: 0, lastActivityAt: "2026-11-08T17:06:00.000Z" },
      ],
      "Buildings: USA Structures (CC BY 4.0).",
    );
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe("building_id,latitude,longitude,status,status_words,status_at,assigned_to,notes,last_activity_at");
    expect(lines[0]).not.toMatch(/owner|phone|email|address|name/);
    expect(lines[1]).toBe('b1,43.500000,-96.700000,interested,Interested,2026-11-08T17:00:00.000Z,"Sam, Estimator",2,2026-11-08T17:05:00.000Z');
    expect(lines[2]).toBe("b2,43.510000,-96.710000,,Not visited,,,0,2026-11-08T17:06:00.000Z");
    expect(lines[3]).toBe("Building locations: Buildings: USA Structures (CC BY 4.0).");
  });
});
