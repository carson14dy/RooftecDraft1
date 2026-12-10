import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  CANVASS_RESULTS,
  CANVASS_STATUS_WORDS,
  CANVASS_STATUSES,
  canvassCsv,
  checkStatusChange,
  DNK_REASON_NOT_RECORDED,
  DNK_REASONS,
  dnkReasonWords,
  isDnkReason,
  directionsLinks,
  isCanvassStatus,
  isKnockOutcome,
  KNOCK_OUTCOMES,
  licenceCurrent,
} from "../../packages/domain/src/canvass";

// MX4 canvassing rules (2026-11-08): plan decisions 3 and 4, LP3 (Do not knock is permanent) and W6 (a peddler
// licence on file before anyone knocks). Synthetic values only.

describe("canvass statuses", () => {
  it("are the six proposed in decision 4 and Come back (A42a-1, W19), each with words", () => {
    expect(CANVASS_STATUSES).toEqual(["not_visited", "no_answer", "not_interested", "interested", "inspection_booked", "do_not_knock", "come_back"]);
    expect(CANVASS_STATUSES.map((s) => CANVASS_STATUS_WORDS[s])).toEqual(["Not visited", "No answer", "Not interested", "Interested", "Inspection booked", "Do not knock", "Come back"]);
    expect(isCanvassStatus("interested")).toBe(true);
    expect(isCanvassStatus("damaged")).toBe(false);
  });

  it("count only the door outcomes as knocks: Not visited and Do not knock need no knock", () => {
    expect(KNOCK_OUTCOMES).toEqual(["no_answer", "not_interested", "interested", "inspection_booked", "come_back"]);
    expect(isKnockOutcome("come_back")).toBe(true);
    expect(isKnockOutcome("not_visited")).toBe(false);
    expect(isKnockOutcome("do_not_knock")).toBe(false);
  });
});

describe("checkStatusChange", () => {
  it("keeps Do not knock for good, whatever comes next and whoever records it (LP3)", () => {
    for (const next of CANVASS_STATUSES) {
      expect(checkStatusChange("do_not_knock", next, true, "sign_posted")).toMatchObject({ ok: false, code: "do_not_knock_permanent" });
    }
  });

  it("refuses a door-knock outcome without a peddler licence on file, and allows the rest (W6)", () => {
    for (const next of KNOCK_OUTCOMES) {
      expect(checkStatusChange(null, next, false)).toMatchObject({ ok: false, code: "peddler_licence_required" });
      expect(checkStatusChange("no_answer", next, true)).toEqual({ ok: true });
    }
    expect(checkStatusChange(null, "come_back", false)).toMatchObject({ ok: false, code: "peddler_licence_required" });
    expect(checkStatusChange("no_answer", "come_back", true)).toEqual({ ok: true });
    expect(checkStatusChange(null, "do_not_knock", false, "sign_posted")).toEqual({ ok: true });
    expect(checkStatusChange("interested", "not_visited", false)).toEqual({ ok: true });
  });

  it("needs a reason for a new Do not knock (W20), from the behaviours and the reason list", () => {
    expect(checkStatusChange(null, "do_not_knock", true)).toMatchObject({ ok: false, code: "dnk_reason_required" });
    for (const r of DNK_REASONS) expect(checkStatusChange("interested", "do_not_knock", true, r.key)).toEqual({ ok: true });
    expect(DNK_REASONS.map((r) => r.words)).toEqual(["Sign posted", "Asked not to return"]);
    expect(isDnkReason("sign_posted")).toBe(true);
    expect(isDnkReason("rude")).toBe(false);
    expect(dnkReasonWords("asked_not_to_return")).toBe("Asked not to return");
    expect(dnkReasonWords(null)).toBe("reason not recorded");
  });

  it("counts a licence as current through its last day, and one with no end date as current", () => {
    expect(licenceCurrent("2026-12-31", "2026-12-31")).toBe(true);
    expect(licenceCurrent("2026-12-31", "2027-01-01")).toBe(false);
    expect(licenceCurrent(null, "2030-01-01")).toBe(true);
  });
});

describe("the door-result list and migration 152", () => {
  const sql = readFileSync(new URL("../../db/migrations/152_canvass_results.sql", import.meta.url), "utf8");
  const seed = sql.slice(sql.indexOf("insert into canvass_result"), sql.indexOf("grant select on canvass_result"));
  const rows = [...seed.matchAll(/\('([a-z_]+)',\s*'([^']+)',\s*(true|false),\s*(true|false),\s*(true|false),\s*(true|false)\)/g)].map((m) => ({
    key: m[1],
    wordsKey: m[2],
    countsAsKnock: m[3] === "true",
    needsLicence: m[4] === "true",
    locksBuilding: m[5] === "true",
    offersLead: m[6] === "true",
  }));

  it("is the same list, keys, words keys and behaviours, as the table the migration seeds", () => {
    expect(rows.length).toBe(CANVASS_RESULTS.length);
    expect(rows).toEqual(CANVASS_RESULTS.map(({ key, wordsKey, countsAsKnock, needsLicence, locksBuilding, offersLead }) => ({ key, wordsKey, countsAsKnock, needsLicence, locksBuilding, offersLead })));
  });

  it("holds the same Do not knock reasons as the column's check", () => {
    const m = sql.match(/dnk_reason in \(([^)]*)\)/);
    expect([...(m?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((x) => x[1])).toEqual(DNK_REASONS.map((r) => r.key));
  });

  it("has English and Spanish words for every result and reason", () => {
    const en = JSON.parse(readFileSync(new URL("../../public/words/en.json", import.meta.url), "utf8")) as Record<string, string>;
    const es = JSON.parse(readFileSync(new URL("../../public/words/es.json", import.meta.url), "utf8")) as Record<string, string>;
    for (const r of [...CANVASS_RESULTS, ...DNK_REASONS, DNK_REASON_NOT_RECORDED]) {
      expect(en[r.wordsKey], r.wordsKey).toBe(r.words);
      expect(es[r.wordsKey], r.wordsKey).toBeTruthy();
    }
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
        { buildingId: "b1", lat: 43.5, lng: -96.7, status: "interested", dnkReason: null, statusAt: "2026-11-08T17:00:00.000Z", assignedTo: "Sam, Estimator", notes: 2, lastActivityAt: "2026-11-08T17:05:00.000Z" },
        { buildingId: "b2", lat: 43.51, lng: -96.71, status: null, dnkReason: null, statusAt: null, assignedTo: null, notes: 0, lastActivityAt: "2026-11-08T17:06:00.000Z" },
        { buildingId: "b3", lat: 43.52, lng: -96.72, status: "do_not_knock", dnkReason: "sign_posted", statusAt: "2026-11-09T17:00:00.000Z", assignedTo: null, notes: 0, lastActivityAt: "2026-11-09T17:00:00.000Z" },
        { buildingId: "b4", lat: 43.53, lng: -96.73, status: "do_not_knock", dnkReason: null, statusAt: "2026-11-01T17:00:00.000Z", assignedTo: null, notes: 0, lastActivityAt: "2026-11-01T17:00:00.000Z" },
      ],
      "Buildings: USA Structures (CC BY 4.0).",
    );
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe("building_id,latitude,longitude,status,status_words,dnk_reason,status_at,assigned_to,notes,last_activity_at");
    expect(lines[0]).not.toMatch(/owner|phone|email|address|name/);
    expect(lines[1]).toBe('b1,43.500000,-96.700000,interested,Interested,,2026-11-08T17:00:00.000Z,"Sam, Estimator",2,2026-11-08T17:05:00.000Z');
    expect(lines[2]).toBe("b2,43.510000,-96.710000,,Not visited,,,,0,2026-11-08T17:06:00.000Z");
    expect(lines[3]).toBe("b3,43.520000,-96.720000,do_not_knock,Do not knock,Sign posted,2026-11-09T17:00:00.000Z,,0,2026-11-09T17:00:00.000Z");
    expect(lines[4]).toBe("b4,43.530000,-96.730000,do_not_knock,Do not knock,reason not recorded,2026-11-01T17:00:00.000Z,,0,2026-11-01T17:00:00.000Z");
    expect(lines[5]).toBe("Building locations: Buildings: USA Structures (CC BY 4.0).");
  });
});
