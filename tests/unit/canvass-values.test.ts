import { readFileSync } from "node:fs";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { makeWords } from "../../app/lib/words";
import { walkWords } from "../../app/shell/words";
import { ASSIGN_LIMIT, canvassRights, canvassValues, licenceProblem, parseLastDay, shortDay, zoneName } from "../../app/pages/canvass/values";
import { CANVASS_ORDER, type BuildingCanvassBody, type CanvassActions, type CanvassData, type CanvassLoad, type CanvassState, type CanvassStatus, type LicencesBody, type SelectionBody, type SelectionBuilding, type TerritoryRow } from "../../app/pages/canvass/types";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Canvass";
import type { Bag } from "../../app/ui/runtime";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";

// A42b T1: the Canvass values builder (app/pages/canvass/values.ts), from invented data: every key the board and its KitMap read is set; a part with no
// source draws no sample rows; unknown reads "unknown"; each role gets its own controls; the built sentences read in Spanish; nothing calls, texts or mails.
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

const rec = (role: ViewerRecord["role"], over: Partial<ViewerRecord> = {}): ViewerRecord => ({
  userId: "u1", id: "m1", name: "Test Person", role, isOwner: role === "owner_admin" ? true : undefined, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: false, ...over,
});
const ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
type Role = (typeof ROLES)[number];
const viewers = Object.fromEntries(ROLES.map((r) => [r, viewerFrom(rec(r))])) as Record<Role, ReturnType<typeof viewerFrom>>;
const NOW = new Date("2026-12-10T16:12:00Z"); // Thursday Dec 10, 10:12 am Central

const state = (over: Partial<CanvassState> = {}): CanvassState => ({
  mode: "territory", territoryId: "t-1", stormDay: null, km: 1, filters: new Set(), view: null, assignee: "", selectedBuildingId: null, popup: null, licOpen: false, licForm: {}, licError: {},
  withdrawId: null, terForm: { name: "", who: "" }, terError: "", message: "", busy: false, mapFailure: null, now: NOW, ...over,
});
const NAMES = ["setMode", "chooseTerritory", "chooseStormDay", "setKm", "toggleFilter", "clearFilters", "openBuilding", "closeBuilding", "recordResult", "addNote", "assignOne", "assignSelection", "setAssignee", "createTerritory",
  "renameTerritory", "retireTerritory", "saveLicence", "loadWalkList", "exportCsv", "open", "toggleLicences", "setLicField", "setTerritoryField", "retry", "mapFailed"] as const;
const spies = () => Object.fromEntries(NAMES.map((n) => [n, vi.fn()])) as unknown as CanvassActions & Record<(typeof NAMES)[number], ReturnType<typeof vi.fn>>;

// ---- invented data
const okd = <T,>(data: T): CanvassLoad<T> => ({ status: "ok", data });
const ofKind = <T,>(status: "idle" | "loading" | "unavailable" | "denied"): CanvassLoad<T> => ({ status });
const bld = (n: number, over: Partial<SelectionBuilding> = {}): SelectionBuilding => ({
  id: `0000000${n}-aaaa-bbbb-cccc-dddddddddddd`, lat: 43.5 + n / 10000, lng: -96.7 - n / 10000, primaryUse: null, sqFeet: 1800 + n, status: null, statusWords: "Not visited", statusAt: null, assignedTo: null, notes: 0, ...over,
});
const byStatus = (over: Partial<Record<CanvassStatus, number>> = {}): Record<CanvassStatus, number> => ({ not_visited: 3, no_answer: 1, not_interested: 0, interested: 1, inspection_booked: 0, do_not_knock: 2, come_back: 0, ...over });
const selection = (over: Partial<SelectionBody> = {}): SelectionBody => {
  const buildings = [bld(1), bld(2, { status: "interested", assignedTo: "m2", notes: 1 }), bld(3, { status: "do_not_knock", notes: 3, sqFeet: null }), bld(4, { status: "no_answer", assignedTo: "m9", notes: 2 })];
  return { label: "Territory East side", buildings, shown: buildings.length, total: buildings.length, byStatus: byStatus(), limit: 500, words: { selection: "x", notALead: "y" }, credit: "c", ...over };
};
const terr = (n: number, over: Partial<TerritoryRow> = {}): TerritoryRow => ({ id: `t-${n}`, name: `Territory ${n}`, area: null, assignedTo: n === 1 ? "m2" : null, assignedName: n === 1 ? "Pat Example" : null, createdAt: "2026-12-01T00:00:00Z", revision: 3, buildings: 40 + n, stormDay: null, ...over });
const licences: LicencesBody = {
  words: "", canvassers: [
    { id: "m1", name: "Test Person", role: "owner_admin", licenceNumber: "L-100", expiresOn: "2027-12-31" },
    { id: "m2", name: "Pat Example", role: "estimator", licenceNumber: "L-200", expiresOn: "2026-06-30" },
    { id: "m3", name: "Lee Example", role: "project_manager", licenceNumber: null, expiresOn: null },
  ],
};
const buildingBody = (over: Partial<BuildingCanvassBody["me"]["licence"]> = {}): BuildingCanvassBody => ({
  buildingId: "b1", gone: false, status: null, statusWords: "Not visited", statusAt: null, dnkReason: null, dnkReasonWords: null, assignedTo: null, assignedName: null, history: [], directions: { apple: "", google: "" },
  me: { licence: { onFile: true, number: "L-1", expiresOn: "2027-01-31", ...over }, canManage: false }, canvassers: [], statuses: [], dnkReasons: [], words: { notALead: "", doNotKnock: "", licence: "", noContacts: "", selection: "" },
});
const data = (over: Partial<CanvassData> = {}): CanvassData => ({
  selection: okd(selection()), territories: okd([terr(1), terr(2)]), licences: okd(licences), stormDays: okd({ from: "2025-12-10", to: "2026-12-10", days: [{ day: "2026-12-09", hail: 2, wind: 1, tornado: 0, largestHail: 1.25, radarValidAt: null, radarMaxMm: 12 }] }),
  source: okd({ sources: [{ source: "usa_structures", release: "2025-05", checkedAt: null, ok: true, reason: null, stored: 90313, refused: 0, credit: "Example credit", shown: 90313, residential: 90313 }], words: {} }),
  building: ofKind("idle"), walkList: ofKind("idle"), ...over,
});
const allOf = (status: "idle" | "loading" | "unavailable" | "denied"): CanvassData => ({
  selection: ofKind(status), territories: ofKind(status), licences: ofKind(status), stormDays: ofKind(status), source: ofKind(status), building: ofKind(status), walkList: ofKind(status),
});
const build = (role: Role, d: CanvassData, st: CanvassState, a: CanvassActions = spies(), office?: Bag) => canvassValues(viewers[role], d, st, a, office);

/** Every string a value holds, functions skipped. */
function strings(x: unknown, out: string[] = []): string[] {
  if (typeof x === "string") out.push(x);
  else if (Array.isArray(x)) x.forEach((y) => strings(y, out));
  else if (x && typeof x === "object") Object.values(x).forEach((y) => strings(y, out));
  return out;
}
const html = (v: Bag) => renderToStaticMarkup(createElement(Fragment, null, Page(v), PageAfter(v)));

const SCENARIOS: Array<[string, (role: Role) => [CanvassData, CanvassState]]> = [
  ["all idle", () => [allOf("idle"), state({ mode: "view" })]],
  ["all loading", () => [allOf("loading"), state()]],
  ["all unavailable", () => [allOf("unavailable"), state({ mode: "storm", selectedBuildingId: "b1" })]],
  ["all denied", () => [allOf("denied"), state()]],
  ["ok and empty", () => [data({ selection: okd(selection({ buildings: [], shown: 0, total: 0, byStatus: byStatus({ not_visited: 0, no_answer: 0, interested: 0, do_not_knock: 0 }) })), territories: okd([]) }), state()]],
  ["ok with data", () => [data({ building: okd(buildingBody()) }), state({ filters: new Set<CanvassStatus>(["interested"]), selectedBuildingId: "b1", popup: "PG-ASSIGN", licOpen: true })]],
  ["a storm day and the map view", () => [data(), state({ mode: "storm", stormDay: "2026-12-09", km: 3, view: { west: -96.8, south: 43.5, east: -96.7, north: 43.6, zoom: 15 }, popup: "PG-TERR" })]],
  ["the map failed, no clock", () => [data(), state({ mapFailure: "style", now: null, popup: "PG-CSV", withdrawId: "m2" })]],
];

// ---- the keys
describe("every key the board reads is set", () => {
  const files = ["app/ui/generated/_pages/Canvass.tsx", "app/ui/generated/_shell/KitMap.tsx", "app/ui/generated/_shell/KitPaper.tsx"];
  const keys = [...new Set(files.flatMap((f) => [...read(f).matchAll(/\bv\.([A-Za-z0-9_]+)/g)].map((m) => m[1]!)))].sort();
  // The design's own map handlers are left unset on purpose: the production map (MapHost) replaces them. pgMapDown does not exist on this board.
  const UNSET = ["kitMapAerial", "kitMapCancel", "kitMapDown", "kitMapIn", "kitMapKey", "kitMapMove", "kitMapOut", "kitMapStreet", "kitMapUp", "kitPaper"];

  it("the generated files read the keys the table names, holes included", () => {
    expect(keys.length).toBeGreaterThan(80);
    for (const k of ["pgDateLine", "pgAsOfText", "pgLicHint", "pgIndexLine", "pgCsvResult", "pgCsvNotes", "pgCsvCredit", "pgCsvNever", "pgRows", "pgTiles", "kitMapShow", "kitMap", "kitPaperShow", "shp"]) expect(keys, k).toContain(k);
  });
  for (const [name, mk] of SCENARIOS) {
    for (const role of ROLES) {
      it(`${name}, ${role}: every key is set, or one of the unset handlers`, () => {
        const [d, st] = mk(role);
        const v = build(role, d, st);
        for (const k of keys) {
          if (UNSET.includes(k)) expect(v[k], k).toBeUndefined();
          else expect(k in v, k).toBe(true);
        }
        for (const k of Object.keys(v).filter((k) => /^pg/.test(k))) expect(keys, `${k} is a key the board never reads`).toContain(k);
      });
    }
  }
  it("Page and PageAfter render for every scenario and role", () => {
    for (const [name, mk] of SCENARIOS) for (const role of ROLES) {
      const [d, st] = mk(role);
      expect(html(build(role, d, st)).length, `${name} ${role}`).toBeGreaterThan(200);
    }
  });
});

// ---- parts with no source
describe("a part with no source draws nothing, and never a sample row", () => {
  it("As of, door counts by person and the paper kit are off, with no sample names", () => {
    for (const [name, mk] of SCENARIOS) for (const role of ROLES) {
      const v = build(role, ...mk(role));
      expect(v.pgAsOf, name).toBe(false);
      expect(v.pgAsOfText, name).toBe("");
      expect(v.pgDcOn, name).toBe(false);
      expect(v.pgDc, name).toEqual([]);
      expect(v.kitPaperShow, name).toBe(false);
      const out = html(v);
      for (const sample of ["Eli", "Gabe", "Allen", "Carson", "Lindgren", "b-es-", "b-sx-", "East side · 212", "Brandon", "Harrisburg"]) expect(out, `${name} ${role} ${sample}`).not.toContain(sample);
    }
  });
  it("no row draws while a read is idle, loading, unavailable or denied", () => {
    for (const status of ["idle", "loading", "unavailable", "denied"] as const) {
      const v = build("owner_admin", allOf(status), state());
      expect(v.pgRows, status).toEqual([]);
      expect(v.pgListOn, status).toBe(false);
      expect(v.pgListNone, status).toBe(false);
      expect(v.pgLics, status).toEqual([]);
      expect(v.pgIsTer, status).toBe(false);
    }
  });
  it("ok and empty is its own state, not unavailable and not loading", () => {
    const v = build("owner_admin", data({ selection: okd(selection({ buildings: [], shown: 0, total: 0, byStatus: byStatus({ not_visited: 0, no_answer: 0, interested: 0, do_not_knock: 0 }) })) }), state());
    expect(v).toMatchObject({ pgListNone: true, pgListOn: false, pgLoading: false, pgUnavailable: false, pgNoneText: "No residential buildings in this selection.", pgLine: "Territory East side: no residential buildings." });
    const f = build("owner_admin", data({ selection: okd(selection({ buildings: [], shown: 0, total: 0 })) }), state({ filters: new Set<CanvassStatus>(["interested"]) }));
    expect(f.pgNoneText).toBe("No building in this selection has that door result.");
  });
  it("loading and unavailable draw their own blocks only", () => {
    expect(build("owner_admin", allOf("loading"), state())).toMatchObject({ pgLoading: true, pgUnavailable: false, pgLine: "Selecting…" });
    for (const status of ["unavailable", "denied"] as const) expect(build("owner_admin", allOf(status), state({ mode: "view" }))).toMatchObject({ pgLoading: false, pgUnavailable: true, pgLine: "The selection cannot be read right now. That is not the same as none." });
  });
});

// ---- unknown
describe("unknown is shown as unknown", () => {
  it("a tile count never reads 0 for an unread selection; is-zero only when read and 0", () => {
    for (const status of ["idle", "unavailable", "denied"] as const) for (const t of build("owner_admin", allOf(status), state()).pgTiles as Bag[]) expect(t, status).toMatchObject({ n: "unknown", cls: "" });
    for (const t of build("owner_admin", allOf("loading"), state()).pgTiles as Bag[]) expect(t).toMatchObject({ n: "…", cls: "" });
    const tiles = build("owner_admin", data(), state()).pgTiles as Bag[];
    expect(tiles.map((t) => [t.label, t.n, t.cls])).toEqual([["Not visited", "3", ""], ["No answer", "1", ""], ["Not interested", "0", " is-zero"], ["Interested", "1", ""], ["Inspection booked", "0", " is-zero"], ["Do not knock", "2", ""], ["Come back", "0", " is-zero"]]);
  });
  it("a row's footprint, assignee and notes: unknown size, no name, never a guess", () => {
    const rows = build("owner_admin", data(), state()).pgRows as Bag[];
    expect(rows).toHaveLength(4);
    expect(rows[2]).toMatchObject({ foot: "unknown", notes: "3 notes on file", who: "not assigned" });
    expect(rows[0]).toMatchObject({ id: "00000001", bid: "pg-row-00000001-aaaa-bbbb-cccc-dddddddddddd", foot: "1,801", notes: "no notes on file", extra: "", cls: "" });
    expect(rows[1]).toMatchObject({ who: "assigned to Pat Example", notes: "1 note on file" }); // m2 is named by the territory's assignedName and the licence list
    expect(rows[3]).toMatchObject({ who: "assigned" }); // m9 has no name anywhere
    expect(rows[0]!.label).toBe("Residential building near 43.500, -96.700");
    expect(html(build("owner_admin", data(), state()))).toContain('<span class="sc-interp">unknown</span> sq ft footprint');
  });
  it("a row's label uses the building's use when the index says one", () => {
    const d = data({ selection: okd(selection({ buildings: [bld(1, { primaryUse: "Single family" })], shown: 1, total: 1 })) });
    expect((build("owner_admin", d, state()).pgRows as Bag[])[0]!.label).toBe("Single family near 43.500, -96.700");
  });
  it("the list heading: plain before ready, the filter and the first 100 listed", () => {
    expect(build("owner_admin", allOf("loading"), state()).pgListH).toBe("Buildings");
    expect(build("owner_admin", data(), state()).pgListH).toBe("Buildings · 4");
    expect(build("owner_admin", data(), state({ filters: new Set<CanvassStatus>(["interested"]) })).pgListH).toBe("Buildings · 4 of 7");
    const many = Array.from({ length: 250 }, (_, i) => bld(i + 1));
    const big = data({ selection: okd(selection({ buildings: many, shown: 250, total: 250 })) });
    expect(build("owner_admin", big, state()).pgListH).toBe("Buildings · 250, first 100 listed");
    expect(build("owner_admin", big, state()).pgRows).toHaveLength(100);
  });
  it("the line: zoom in, choose a day, a territory, and the first 100", () => {
    expect(build("owner_admin", allOf("idle"), state({ mode: "view" })).pgLine).toBe("Zoom in to select the buildings in view.");
    expect(build("owner_admin", data({ selection: ofKind("idle") }), state({ mode: "storm" })).pgLine).toBe("Choose a storm day.");
    expect(build("owner_admin", data({ selection: ofKind("idle") }), state({ territoryId: null })).pgLine).toBe("Choose a territory.");
    expect(build("owner_admin", data({ selection: ofKind("idle"), territories: okd([]) }), state()).pgLine).toBe("No territory is active.");
    expect(build("owner_admin", data({ selection: ofKind("idle"), territories: ofKind("unavailable") }), state()).pgLine).toBe("The territories cannot be read right now. That is not the same as none.");
    const d = data({ selection: okd(selection({ shown: 500, total: 1200 })) });
    expect(build("owner_admin", d, state()).pgLine).toBe("Territory East side: 1,200 residential buildings, the first 100 listed.");
    expect(build("owner_admin", data(), state()).pgLine).toBe("Territory East side: 4 residential buildings, all listed.");
    expect(build("owner_admin", data({ selection: okd(selection({ buildings: [bld(1)], shown: 1, total: 1 })) }), state()).pgLine).toBe("Territory East side: 1 residential building, all listed.");
  });
  it("the date line is the viewer's, in the company's zone, and empty before mount; As of is empty until A42c", () => {
    expect(build("owner_admin", data(), state()).pgDateLine).toBe("Thursday, December 10 · 10:12 am Central");
    expect(build("owner_admin", data(), state({ now: null })).pgDateLine).toBe("");
    const ny = canvassValues(viewerFrom(rec("owner_admin", { timeZone: "America/New_York" })), data(), state(), spies());
    expect(ny.pgDateLine).toBe("Thursday, December 10 · 11:12 am Eastern");
    expect(ny.pgLicHint).toBe("Type the last day like Dec 31, 2026. A license counts through its last day, Eastern time.");
    expect(zoneName("Not/AZone")).toBe("Central");
  });
  it("the index line: the count and release, or release unknown", () => {
    expect(build("owner_admin", data(), state()).pgIndexLine).toBe("90,313 residential buildings in the index, May 2025 release, incomplete and without addresses.");
    expect(build("owner_admin", allOf("unavailable"), state()).pgIndexLine).toBe("The building index: release unknown");
    const noRel = data({ source: okd({ sources: [{ source: "s", release: null, checkedAt: null, ok: true, reason: null, stored: null, refused: null, credit: "", shown: 1, residential: 5 }], words: {} }) });
    expect(build("owner_admin", noRel, state()).pgIndexLine).toBe("5 residential buildings in the index, release unknown, incomplete and without addresses.");
  });
  it("the pickers: no select without a territory; storm days are stored days only; an unread day list says so and picks nothing", () => {
    expect(build("owner_admin", data({ territories: ofKind("loading") }), state()).pgIsTer).toBe(false);
    expect(build("owner_admin", data({ territories: okd([]) }), state()).pgIsTer).toBe(false);
    const t = build("owner_admin", data(), state());
    expect(t).toMatchObject({ pgIsTer: true, pgTer: "t-1" });
    expect(t.pgTerOpts).toEqual([{ v: "t-1", label: "Territory 1 · 41 · Pat Example" }, { v: "t-2", label: "Territory 2 · 42 · Nobody" }]);
    expect(build("owner_admin", data(), state({ territoryId: null })).pgTerOpts[0]).toEqual({ v: "", label: "Choose a territory" });
    const s = build("owner_admin", data(), state({ mode: "storm", stormDay: "2026-12-09" }));
    expect(s).toMatchObject({ pgIsStorm: true, pgDay: "2026-12-09", pgDayOpts: [{ v: "2026-12-09", label: "Wed Dec 9, 2026" }] });
    expect(build("owner_admin", data({ stormDays: ofKind("unavailable") }), state({ mode: "storm", stormDay: "2026-12-09" }))).toMatchObject({ pgDay: "", pgDayOpts: [{ v: "", label: "Storm days are unavailable" }] });
    expect(build("owner_admin", data({ stormDays: ofKind("denied") }), state({ mode: "storm" })).pgDayOpts).toEqual([{ v: "", label: "Storm days are unavailable" }]);
    expect(build("owner_admin", data({ stormDays: okd({ from: "", to: "", days: [] }) }), state({ mode: "storm" })).pgDayOpts).toEqual([{ v: "", label: "No stored storm days" }]);
    expect((build("owner_admin", data(), state()).pgKms as Bag[]).map((k) => [k.label, k.on])).toEqual([["0.5 km", "false"], ["1 km", "true"], ["3 km", "false"]]);
  });
  it("a licence is unknown until it is read: the Owner's from the list, Sales' from an opened building, never 'no licence'", () => {
    expect(build("owner_admin", data(), state()).pgMyLic).toBe("Your peddler license: on file through Dec 31, 2027.");
    expect(build("owner_admin", data({ licences: ofKind("loading") }), state()).pgMyLic).toBe("Your peddler license: unknown.");
    expect(build("owner_admin", data({ licences: okd({ words: "", canvassers: [] }) }), state()).pgMyLic).toBe(""); // no row: nothing is said
    for (const role of ["estimator", "project_manager"] as const) {
      const before = build(role, data({ licences: ofKind("denied") }), state()).pgMyLic;
      expect(before).toBe("Your peddler license: unknown until you open a building.");
      expect(before).not.toMatch(/not on file|no license/i);
      expect(build(role, data({ licences: ofKind("denied"), building: okd(buildingBody()) }), state()).pgMyLic).toBe("Your peddler license: on file through Jan 31, 2027.");
      expect(build(role, data({ licences: ofKind("denied"), building: okd(buildingBody({ onFile: false, number: null, expiresOn: null })) }), state()).pgMyLic).toBe("Your peddler license: not on file. A door result needs your peddler license on file.");
      expect(build(role, data({ licences: ofKind("denied"), building: okd(buildingBody({ onFile: false, number: "L-1", expiresOn: "2026-06-30" })) }), state()).pgMyLic).toBe("Your peddler license ended Jun 30. A door result needs your peddler license on file.");
    }
  });
  it("the licence disclosure summary and rows: ended, on file, not on file; 'unknown' while unread", () => {
    const v = build("owner_admin", data(), state({ licOpen: true }));
    expect(v.pgLicSum).toBe("2 without one"); // Pat's ended Jun 30, Lee has none
    expect((v.pgLics as Bag[]).map((l) => [l.name, l.status, l.cls, l.canWd, l.n, l.d])).toEqual([
      ["Test Person", "on file through Dec 31, 2027", "", true, "L-100", "Dec 31, 2027"], ["Pat Example", "license ended Jun 30", "pg-bad", true, "L-200", "Jun 30, 2026"], ["Lee Example", "not on file", "", false, "", ""],
    ]);
    expect(build("owner_admin", data({ licences: ofKind("unavailable") }), state()).pgLicSum).toBe("unknown");
    expect(build("owner_admin", data({ licences: okd({ words: "", canvassers: [licences.canvassers[0]!] }) }), state()).pgLicSum).toBe("all on file");
  });
});

// ---- the roles
describe("each role's controls", () => {
  it("the rights", () => {
    expect(canvassRights(viewers.owner_admin)).toEqual({ manage: true, record: true, readOnly: false, refused: false });
    expect(canvassRights(viewers.project_manager)).toEqual({ manage: false, record: true, readOnly: false, refused: false });
    expect(canvassRights(viewers.estimator)).toEqual({ manage: false, record: true, readOnly: false, refused: false });
    expect(canvassRights(viewers.general_contractor)).toEqual({ manage: false, record: false, readOnly: true, refused: false });
    expect(canvassRights(viewers.crew)).toEqual({ manage: false, record: false, readOnly: false, refused: true });
  });
  for (const role of ROLES) {
    const manage = role === "owner_admin";
    it(`${role}: Owner tools ${manage ? "shown" : "not shown"}, and no write handler does anything without the right`, () => {
      const a = spies();
      const v = build(role, data(), state({ mode: "view", view: { west: -96.8, south: 43.5, east: -96.7, north: 43.6, zoom: 15 }, assignee: "m2", withdrawId: "m2", licOpen: true }), a);
      expect(v.pgOwner).toBe(manage);
      expect(v.pgLicOpen).toBe(manage);
      for (const k of ["pgAsgGo", "pgAsgDo", "pgTerOpen", "pgTerSave", "pgRetOpen", "pgRetDo", "pgWdDo", "pgCsvOpen", "pgCsvDo"]) v[k]();
      for (const l of v.pgLics as Bag[]) { l.save(); l.wd(); }
      const wrote = ["open", "assignSelection", "createTerritory", "retireTerritory", "saveLicence", "exportCsv"] as const;
      if (manage) {
        expect(a.assignSelection).toHaveBeenCalledTimes(1);
        expect(a.createTerritory).toHaveBeenCalledTimes(1);
        expect(a.exportCsv).toHaveBeenCalledTimes(1);
      } else for (const n of wrote) expect(a[n], n).not.toHaveBeenCalled();
    });
  }
  it("only the Owner or an Admin sees the manage tools in the markup", () => {
    for (const role of ROLES) {
      const out = html(build(role, data(), state()));
      for (const w of ["Owner tools", "Download the canvass CSV", "Peddler licenses"]) {
        if (role === "owner_admin") expect(out, `${role} ${w}`).toContain(w); else expect(out, `${role} ${w}`).not.toContain(w);
      }
    }
  });
  it("the General contractor sees six tiles, no Do not knock status on a row, a neutral dot, and the read-only line", () => {
    const v = build("general_contractor", data(), state());
    expect((v.pgTiles as Bag[]).map((t) => t.label)).not.toContain("Do not knock");
    expect(v.pgTiles).toHaveLength(6);
    const rows = v.pgRows as Bag[];
    expect(rows[2]).toMatchObject({ status: "", dot: "kit-dot kit-sp" });
    expect(rows[0]).toMatchObject({ status: "Not visited", dot: "kit-dot kit-s0" });
    expect(v.pgMyLic).toBe("Read only. Owner, Admin, Project manager and Sales record door results and notes.");
    // a Do not knock filter a viewer cannot see does not filter
    const f = build("general_contractor", data(), state({ filters: new Set<CanvassStatus>(["do_not_knock"]) }));
    expect(f).toMatchObject({ pgFOn: false, pgWrapCls: "" });
    expect(build("project_manager", data(), state()).pgTiles).toHaveLength(7);
  });
  it("Crew are refused: the board's own denied panel, not the page", () => {
    const v = build("crew", data(), state());
    expect(v).toMatchObject({ shPageOk: false, shPageDenied: true, pgOwner: false, pgMyLic: "" });
    expect(build("general_contractor", data(), state())).toMatchObject({ shPageOk: true, shPageDenied: false });
  });
  it("the Project manager and Sales read their own licence from an opened building only", () => {
    for (const role of ["project_manager", "estimator"] as const) {
      expect(build(role, data(), state()).pgOwner).toBe(false);
      expect(build(role, data(), state()).pgLicSum).toBe("2 without one"); // the data holds a list the server would refuse; the section is hidden by pgOwner
    }
  });
});

// ---- the owner's tools
describe("the Owner tools", () => {
  const view = { west: -96.8, south: 43.5, east: -96.7, north: 43.6, zoom: 15 };
  it("Assign: the question, the 500 cap, the 501st message, and one request with the shown ids", () => {
    const a = spies();
    const v = build("owner_admin", data(), state({ assignee: "m2", popup: "PG-ASSIGN" }), a);
    expect(v).toMatchObject({ pgAsgLab: "Assign the 4 selected to", pgAsgQ: "Assign 4 buildings to Pat Example?", pgAsgCap: "", pgSelNone: false, pgSelOff: false });
    v.pgAsgGo(); expect(a.open).toHaveBeenCalledWith("PG-ASSIGN");
    v.pgAsgDo(); expect(a.assignSelection).toHaveBeenCalledWith(selection().buildings.map((b) => b.id), "m2");
    expect(build("owner_admin", data(), state({ assignee: "" })).pgAsgQ).toBe("Clear who is assigned on 4 buildings?");
    const one = build("owner_admin", data({ selection: okd(selection({ buildings: [bld(1)], shown: 1, total: 1 })) }), state({ assignee: "m2" }));
    expect(one.pgAsgQ).toBe("Assign 1 building to Pat Example?");
    const many = Array.from({ length: ASSIGN_LIMIT }, (_, i) => bld(i + 1));
    const big = build("owner_admin", data({ selection: okd(selection({ buildings: many, shown: 500, total: 1200 })) }), state({ assignee: "m2" }));
    expect(big.pgAsgCap).toBe("Assigning covers the first 500 of 1,200. A request takes 500 at most: the 501st building and later are left as they are.");
    expect(html(big)).not.toContain("tel:");
  });
  it("Assign and Save are disabled with nothing selected, offline, or an unread assignee list; a busy or offline press does nothing", () => {
    const a = spies();
    expect(build("owner_admin", allOf("idle"), state(), a)).toMatchObject({ pgSelNone: true, pgSelOff: true });
    expect(build("owner_admin", data({ licences: ofKind("unavailable") }), state())).toMatchObject({ pgSelOff: true, pgWhoOpts: [{ v: "", label: "Nobody" }] });
    const off = build("owner_admin", data(), state({ assignee: "m2" }), a, { shOffline: true });
    expect(off).toMatchObject({ pgOff: true, pgSelOff: true, pgCsvOff: true });
    off.pgAsgDo(); off.pgCsvDo(); off.pgRetDo();
    const busy = build("owner_admin", data(), state({ assignee: "m2", busy: true }), a);
    busy.pgAsgDo(); busy.pgTerSave(); busy.pgRetDo();
    expect(a.assignSelection).not.toHaveBeenCalled();
    expect(a.exportCsv).not.toHaveBeenCalled();
    expect(a.retireTerritory).not.toHaveBeenCalled();
    expect(build("owner_admin", data(), state()).pgWhoOpts).toEqual([{ v: "m1", label: "Test Person" }, { v: "m2", label: "Pat Example" }, { v: "m3", label: "Lee Example" }, { v: "", label: "Nobody" }]);
  });
  it("a territory is saved from 'This map view' only, as a box; rename and re-assign have no control", () => {
    const a = spies();
    const v = build("owner_admin", data(), state({ mode: "view", view, terForm: { name: "  North  ", who: "m2" } }), a);
    expect(v.pgTerWhat).toBe("This map view: the box on screen becomes the territory, 7 buildings in it now.");
    v.pgTerOpen(); expect(a.open).toHaveBeenCalledWith("PG-TERR");
    v.pgTerSave();
    expect(a.createTerritory).toHaveBeenCalledWith({ name: "North", box: { west: -96.8, south: 43.5, east: -96.7, north: 43.6 }, assignedTo: "m2" });
    expect(a.createTerritory.mock.calls[0]![0]).not.toHaveProperty("stormDay");
    for (const mode of ["territory", "storm"] as const) {
      const b = spies();
      const w = build("owner_admin", data(), state({ mode, view }), b);
      w.pgTerOpen(); w.pgTerSave();
      expect(b.open, mode).not.toHaveBeenCalled();
      expect(b.createTerritory, mode).not.toHaveBeenCalled();
    }
    const c = spies();
    build("owner_admin", data(), state({ mode: "view", view: null }), c).pgTerOpen();
    expect(c.open).not.toHaveBeenCalled();
    for (const k of Object.keys(v)) expect(k).not.toMatch(/rename|reassign/i);
    expect(v.pgTerE).toBe("");
    expect(build("owner_admin", data(), state({ mode: "view", view, terError: "A territory with this name exists." })).pgTerE).toBe("A territory with this name exists.");
    expect(build("owner_admin", allOf("loading"), state({ mode: "view", view })).pgTerWhat).toBe("This map view: the box on screen becomes the territory.");
  });
  it("Retire: with a territory chosen, by id and revision", () => {
    const a = spies();
    const v = build("owner_admin", data(), state(), a);
    expect(v).toMatchObject({ pgCanRetire: true, pgRetQ: "Retire Territory 1? It stays in the records but leaves the list." });
    v.pgRetOpen(); expect(a.open).toHaveBeenCalledWith("PG-RETIRE");
    v.pgRetDo(); expect(a.retireTerritory).toHaveBeenCalledWith("t-1", 3);
    expect(build("owner_admin", data(), state({ territoryId: null })).pgCanRetire).toBe(false);
    expect(build("owner_admin", data(), state({ mode: "view" })).pgCanRetire).toBe(false);
  });
  it("Licences: the typed day becomes YYYY-MM-DD; a refused form does not save; Withdraw names the member", () => {
    const a = spies();
    const form = { m3: { number: "LIC-77", lastDay: "Dec 31, 2026" } };
    const v = build("owner_admin", data(), state({ licOpen: true, licForm: form, withdrawId: "m2" }), a);
    const lee = (v.pgLics as Bag[])[2]!;
    expect(lee).toMatchObject({ n: "LIC-77", d: "Dec 31, 2026", err: "", badN: "false", badD: "false" });
    lee.save(); expect(a.saveLicence).toHaveBeenCalledWith("m3", "LIC-77", "2026-12-31");
    lee.nIn({ target: { value: "X1" } }); expect(a.setLicField).toHaveBeenCalledWith("m3", "number", "X1");
    lee.dIn({ target: { value: "Jan 1, 2027" } }); expect(a.setLicField).toHaveBeenCalledWith("m3", "lastDay", "Jan 1, 2027");
    const bad = build("owner_admin", data(), state({ licOpen: true, licForm: { m3: { number: "", lastDay: "soon" } } }), spies());
    expect((bad.pgLics as Bag[])[2]).toMatchObject({ err: "Enter the license number.", badN: "true", badD: "false" });
    const b2 = spies();
    const bad2 = build("owner_admin", data(), state({ licOpen: true, licForm: { m3: { number: "LIC-77", lastDay: "soon" } } }), b2);
    expect((bad2.pgLics as Bag[])[2]).toMatchObject({ err: "Enter the last day, like Dec 31, 2026.", badN: "false", badD: "true" });
    (bad2.pgLics as Bag[])[2]!.save();
    expect(b2.saveLicence).not.toHaveBeenCalled();
    expect(v.pgWdQ).toBe("Withdraw Pat Example’s peddler license? Door results stop for Pat Example until a new one is saved.");
    v.pgWdDo(); expect(a.saveLicence).toHaveBeenCalledWith("m2", null, null);
    // the withdraw button names whose licence: the page's own action when it gives one, else the contract's open
    const w = { ...spies(), openWithdraw: vi.fn() };
    (build("owner_admin", data(), state(), w).pgLics as Bag[])[1]!.wd();
    expect(w.openWithdraw).toHaveBeenCalledWith("m2");
    (v.pgLics as Bag[])[0]!.wd(); expect(a.open).toHaveBeenCalledWith("PG-WD");
    expect(licenceProblem("A", "Dec 31, 2026")).toBe("Enter the license number.");
    expect(licenceProblem("A".repeat(41), "Dec 31, 2026")).toBe("Enter the license number.");
    expect(build("owner_admin", data(), state({ licError: { m2: "Not saved." } })).pgLics[1].err).toBe("Not saved.");
  });
  it("the last-day parser and writer", () => {
    for (const [text, iso] of [["Dec 31, 2026", "2026-12-31"], ["December 31 2026", "2026-12-31"], ["dec 1, 2027", "2027-12-01"], ["2026-12-31", "2026-12-31"], ["2026-2-3", "2026-02-03"]] as const) expect(parseLastDay(text), text).toBe(iso);
    for (const text of ["", "soon", "Feb 30, 2026", "Dec 31", "Foo 3, 2026", "Dec 31, 1999", "Dec 31, 2101", "13/1/2026"]) expect(parseLastDay(text), text).toBeNull();
    expect(shortDay("2026-12-31")).toBe("Dec 31, 2026");
    expect(shortDay(null)).toBe("unknown");
  });
  it("the CSV popup states the real columns, the whole company's file, and no owner names, phones or emails", () => {
    const v = build("owner_admin", data(), state({ popup: "PG-CSV" }));
    expect(v.pgCsvWhat).toMatch(/^Every building your company has a canvass record on, one row each\. The whole company's file, not this selection\./);
    for (const col of ["building_id", "latitude", "longitude", "status", "status_words", "dnk_reason", "status_at", "assigned_to", "notes", "last_activity_at"]) expect(v.pgCsvWhat, col).toContain(col);
    expect(v.pgCsvResult).toContain("dnk_reason");
    expect(v.pgCsvNotes).toContain("last_activity_at");
    expect(v.pgCsvCredit).toBe("A last line: Building locations, Example credit. Index release: May 2025.");
    expect(build("owner_admin", allOf("unavailable"), state()).pgCsvCredit).toBe("A last line: Building locations, unknown. Index release: unknown.");
    expect(v.pgCsvNever).toBe("No owner names, phones or emails");
    expect(v.pgCsvLabel).toBe("Download");
    const a = spies(); build("owner_admin", data(), state(), a).pgCsvDo(); expect(a.exportCsv).toHaveBeenCalledTimes(1);
    // the file is the company's, so an empty or unread selection does not turn the download off: only offline does
    expect(build("owner_admin", allOf("idle"), state()).pgCsvOff).toBe(false);
    expect(build("owner_admin", data(), state(), spies(), { shOffline: true }).pgCsvOff).toBe(true);
  });
  it("the popups open by state, and the close button closes the popup first, then the building", () => {
    for (const [popup, key] of [["PG-ASSIGN", "PGASSIGN"], ["PG-TERR", "PGTERR"], ["PG-RETIRE", "PGRETIRE"], ["PG-WD", "PGWD"], ["PG-CSV", "PGCSV"]] as const) {
      const shp = build("owner_admin", data(), state({ popup }), spies(), { shp: { OTHER: true } }).shp as Record<string, boolean>;
      expect(shp[key], popup).toBe(true);
      expect(Object.entries(shp).filter(([k, x]) => x && k !== "OTHER").map(([k]) => k), popup).toEqual([key]);
      expect(shp.OTHER).toBe(true);
    }
    const a = spies();
    build("owner_admin", data(), state({ popup: "PG-CSV" }), a).shCloseBtn(); expect(a.open).toHaveBeenCalledWith(null); expect(a.closeBuilding).not.toHaveBeenCalled();
    build("owner_admin", data(), state({ selectedBuildingId: "b1" }), a).shCloseBtn(); expect(a.closeBuilding).toHaveBeenCalledTimes(1);
  });
});

// ---- the choices call the page's actions
describe("the tiles, modes and pickers call the page's actions", () => {
  it("each handler calls its action", () => {
    const a = spies();
    const v = build("owner_admin", data(), state({ filters: new Set<CanvassStatus>(["interested"]), selectedBuildingId: "00000001-aaaa-bbbb-cccc-dddddddddddd" }), a);
    (v.pgModes as Bag[])[2]!.go(); expect(a.setMode).toHaveBeenCalledWith("storm");
    (v.pgModes as Bag[])[1]!.go(); expect(a.setMode).toHaveBeenCalledTimes(1); // already on
    v.pgTerIn({ target: { value: "t-2" } }); expect(a.chooseTerritory).toHaveBeenCalledWith("t-2");
    v.pgTerIn({ target: { value: "t-1" } }); expect(a.chooseTerritory).toHaveBeenCalledTimes(1);
    (v.pgKms as Bag[])[2]!.go(); expect(a.setKm).toHaveBeenCalledWith(3);
    (v.pgTiles as Bag[])[3]!.go(); expect(a.toggleFilter).toHaveBeenCalledWith("interested");
    expect(v.pgFOn).toBe(true);
    v.pgFAll(); expect(a.clearFilters).toHaveBeenCalled();
    (v.pgRows as Bag[])[0]!.go(); expect(a.openBuilding).toHaveBeenCalledWith("00000001-aaaa-bbbb-cccc-dddddddddddd");
    expect((v.pgRows as Bag[])[0]!.cls).toBe(" is-cur");
    expect(v.pgWrapCls).toMatch(/^ is-drawer pg-f pg-f3$/);
    v.pgRetry(); expect(a.retry).toHaveBeenCalled();
    v.pgLicTog(); expect(a.toggleLicences).toHaveBeenCalled();
    v.pgAsgIn({ target: { value: "m3" } }); expect(a.setAssignee).toHaveBeenCalledWith("m3");
    v.pgTerName({ target: { value: "N" } }); expect(a.setTerritoryField).toHaveBeenCalledWith("name", "N");
    v.pgTerWho({ target: { value: "m2" } }); expect(a.setTerritoryField).toHaveBeenCalledWith("who", "m2");
    build("owner_admin", data(), state({ mode: "storm" }), a).pgDayIn({ target: { value: "2026-12-09" } }); expect(a.chooseStormDay).toHaveBeenCalledWith("2026-12-09");
  });
  it("the office layout's shell keys pass through, and the page's own popup keys win", () => {
    const v = build("owner_admin", data(), state({ popup: "PG-CSV" }), spies(), { shPageOk: false, shPermTitle: "T", shOffline: false, shp: { PGCSV: false, X: 1 }, pgLine: "not mine", other: 1 });
    expect(v).toMatchObject({ shPageOk: false, shPermTitle: "T" });
    expect(v.shp).toMatchObject({ PGCSV: true, X: 1 });
    expect(v.pgLine).not.toBe("not mine");
    expect(v.other).toBeUndefined();
  });
});

// ---- the KitMap box under the production map
describe("the KitMap box under the production map", () => {
  const sty = ["gSty", "streetSty", "roadSty", "bandSty", "hailSty", "windSty", "aerialSty"];
  for (const role of ["owner_admin", "estimator", "general_contractor"] as const) {
    it(`${role}: shown, a label, no pins, labels, paths or handlers`, () => {
      const v = build(role, data(), state());
      expect(v.kitMapShow).toBe(true);
      expect(v.kitPaperShow).toBe(false);
      expect("pgMapDown" in v).toBe(false);
      const m = v.kitMap as Bag;
      expect(m).toMatchObject({ hasTitle: false, title: "", aria: "Map", cardCls: "", dragCls: "", status: "", legend: [], office: false, maxed: true, minned: true, aerial: false });
      expect(m.summary.length).toBeGreaterThan(0);
      for (const k of sty) expect(m[k], k).toBe("display:none");
      for (const k of ["pins", "labels", "dots", "leads", "bubbles", "marks", "tools", "officePos"]) expect(m[k], k).toBeUndefined();
      for (const k of Object.keys(v).filter((k) => /^kit(Map|Paper)/.test(k))) expect(typeof v[k], k).not.toBe("function");
      const out = html(v);
      expect(out).toContain('id="kit-map"');
      for (const w of ["kit-pin", "kit-mark", "kit-bubble", "kit-lead"]) expect(out, w).not.toContain(w);
    });
  }
  it("the map failing turns the box off", () => {
    for (const reason of ["device", "style", "timeout", "context"] as const) {
      const v = build("owner_admin", data(), state({ mapFailure: reason }));
      expect(v.kitMapShow).toBe(false);
      expect(html(v)).not.toContain('id="kit-map"');
    }
  });
});

// ---- no call, text or mail
describe("no call, text or mail", () => {
  it("no tel:, sms: or mailto: in any value, any scenario, any role; no link at all but the shell's", () => {
    for (const [name, mk] of SCENARIOS) for (const role of ROLES) {
      const v = build(role, ...mk(role));
      for (const s of strings(v)) expect(s, `${name} ${role}`).not.toMatch(/\b(tel|sms|mailto):/i);
      expect(html(v), `${name} ${role}`).not.toMatch(/(tel|sms|mailto):/i);
    }
  });
});

// ---- Spanish
describe("the page's words", () => {
  const E = en as Record<string, string>;
  const S_ = es as Record<string, string>;
  const norm = (x: string) => x.replace(/\{(\d)#\}/g, "{$1}");
  const text = read("app/pages/canvass/values.ts");
  const found = new Set<string>();
  for (const m of text.matchAll(/\bS\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));

  it("every sentence the builder writes is a row in both word files with the same markers, and every call writes a literal", () => {
    expect([...text.matchAll(/\bS\(\s*([^"\s])/g)].map((m) => m[1]).filter((c) => c !== "t")).toEqual([]); // S(text, ...values) is the definition
    expect(found.size).toBeGreaterThan(60);
    const known = new Map(Object.entries(E).map(([k, v]) => [norm(v), k]));
    const markers = (t: string) => [...t.matchAll(/\{(\d)\}/g)].map((m) => m[1]).sort().join("");
    const bad: string[] = [];
    for (const s of found) {
      const k = known.get(s);
      if (!k) bad.push(`en: ${s}`);
      else if (!S_[k]) bad.push(`es: ${s}`);
      else if (markers(norm(S_[k]!)) !== markers(s)) bad.push(`markers: ${s}`);
    }
    expect(bad).toEqual([]);
    for (const w of ["Not visited", "No answer", "Not interested", "Interested", "Inspection booked", "Do not knock", "Come back"]) expect(Object.values(E), w).toContain(w);
  });
  it("turns the built sentences, with values in them, into Spanish when the page is drawn", () => {
    const W = makeWords({ en, es }, rules);
    const english = ["residential building", "Buildings", "Your peddler license", "without one", "Zoom in", "cannot be read", "Assigning covers", "Withdraw Pat", "Every building your company", "Door result:", "A last line", "No owner names", "in the index", "Near a storm day", "Nobody"];
    const cases: Array<[Role, CanvassData, CanvassState]> = [
      ["owner_admin", data(), state({ licOpen: true, popup: "PG-CSV", filters: new Set<CanvassStatus>(["interested"]) })],
      ["owner_admin", data({ selection: okd(selection({ shown: 500, total: 1200 })) }), state({ popup: "PG-ASSIGN", assignee: "m2", mode: "storm", stormDay: "2026-12-09" })],
      ["owner_admin", data(), state({ popup: "PG-WD", withdrawId: "m2", mode: "view", view: { west: -96.8, south: 43.5, east: -96.7, north: 43.6, zoom: 15 } })],
      ["owner_admin", allOf("unavailable"), state({ popup: "PG-TERR", mode: "view" })],
      ["estimator", data({ licences: ofKind("denied") }), state()],
      ["general_contractor", data(), state()],
    ];
    for (const [role, d, st] of cases) {
      const v = build(role, d, st);
      const doc = new FDoc(`<div data-sh-words>${html(v)}</div>`);
      walkWords(doc as unknown as Document, W, "es");
      const shown = doc.texts().join(" | ");
      for (const w of english) expect(shown, `${role} ${st.popup} ${w}`).not.toContain(w);
      // Typed text stays as typed: the server's own label and a territory name.
      if (d.selection.status === "ok") expect(shown).toContain("Territory East side");
    }
    // A sentence with a value, by itself.
    expect(W.translate("Territory East side: 4 residential buildings, all listed.", "es")).toBe("Territory East side: 4 edificios residenciales, todos en la lista.");
    expect(W.translate("Your peddler license: on file through Dec 31, 2027.", "es")).toContain("Su licencia de vendedor ambulante: registrada hasta el");
    expect(W.translate("Buildings · 4 of 7, first 100 listed", "es")).toBe("Edificios · 4 de 7, los primeros 100 en la lista");
  });
});

// ---- the file itself
describe("the builder's file", () => {
  const text = read("app/pages/canvass/values.ts");
  it("imports nothing from app/ui/legacy, fixtures/canvas or draft/, and no I/O", () => {
    const imports = [...text.matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]!);
    expect(imports.length).toBeGreaterThan(2);
    for (const i of imports) expect(i, i).not.toMatch(/(^|\/)(legacy|draft|sample)(\/|$)|fixtures\/canvas|ui\/legacy/);
    expect(text).not.toMatch(/\bfetch\s*\(|\bwindow\b|\bdocument\b|\blocalStorage\b|\bnew Date\(\)|Date\.now\s*\(|Math\.random|\bprocess\.env/);
    expect(text).not.toMatch(/(tel|sms|mailto):/i);
  });
  it("never sets the KitMap's pins, labels, dots, leads, marks, bubbles or tools", () => {
    expect(text).not.toMatch(/\b(pins|labels|dots|leads|marks|bubbles|tools|officePos)\s*:/);
  });
  it("lists the door results in the board's order", () => {
    expect(CANVASS_ORDER).toEqual(["not_visited", "no_answer", "not_interested", "interested", "inspection_booked", "do_not_knock", "come_back"]);
  });
});
