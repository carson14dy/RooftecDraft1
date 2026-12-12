import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import type { DrawerBody, MapsActions, MapsData, MapsLoad, MapsProperty, MapsState, PipelineRowLite, StormDayRow, StormReportRow, WatchedRing } from "../../app/pages/maps/types";
import { clockText, dateLine, dayLabel, lineText, mapsValues, mayCreateLead, newLeadTarget } from "../../app/pages/maps/values";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Maps";
import type { Bag } from "../../app/ui/runtime";

// A41b T5: the Maps values builder (app/pages/maps/values.ts), from invented data: every key the board and its KitMap read is set; a part with no
// source draws no sample rows; unknown reads "unknown"; the General contractor and Crew get no write control; no call, text or mail value; the
// KitMap box under the production map has no pins, labels, paths or handlers.
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

const rec = (role: ViewerRecord["role"], over: Partial<ViewerRecord> = {}): ViewerRecord => ({
  userId: "u1", id: "m1", name: "Test Person", role, isOwner: role === "owner_admin" ? true : undefined, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: false, ...over,
});
const ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
const viewers = Object.fromEntries(ROLES.map((r) => [r, viewerFrom(rec(r))])) as Record<(typeof ROLES)[number], ReturnType<typeof viewerFrom>>;
const NOW = new Date("2026-12-10T16:12:00Z"); // Thursday Dec 10, 10:12 am Central

const state = (over: Partial<MapsState> = {}): MapsState => ({
  tab: "props", query: "", selectedPropertyId: null, selectedBuildingId: null, stormDay: null, kinds: { Hail: true, Wind: true, Tornado: true }, period: "12 months", size: "Any size",
  layers: { dots: true, props: true, colour: true, reports: true, radar: true }, reportId: null, fullScreen: false, me: "unasked", popup: null, tagOpen: false, message: "",
  listOpen: false, mapFailure: null, aerial: false, now: NOW, ...over,
});
const spies = () => {
  const names = ["selectTab", "search", "openBuilding", "openProperty", "closeDrawer", "watch", "unwatch", "chooseDay", "toggleKind", "setPeriod", "setSize", "toggleLayer", "openReport", "toggleFullScreen", "locate", "open", "toggleTagMenu", "changeTag", "retry", "mapFailed", "newLead"] as const;
  return Object.fromEntries(names.map((n) => [n, vi.fn()])) as unknown as MapsActions & Record<(typeof names)[number], ReturnType<typeof vi.fn>>;
};

// ---- invented data
const P = (n: number, over: Partial<MapsProperty> = {}): MapsProperty => ({
  id: `prop-${n}`, address_line: `${100 + n} Example Ave`, unit: null, city: "Sioux Falls", state: "SD", postal_code: null, lat: 43.5, lng: -96.7, location_source: "city_locator", location_label: null,
  city_source_id: null, city_source_at: null, revision: 1, open_projects: 1, ...over,
});
const props = [P(1), P(2, { open_projects: 0, location_source: "manual_pin" }), P(3, { address_line: null, open_projects: 0, location_source: "manual_pin" })];
const pipe = (n: number, over: Partial<PipelineRowLite> = {}): PipelineRowLite => ({ id: `job-${n}`, jobNumber: `J-${n}`, address: `${100 + n} Example Ave`, unit: null, city: "Sioux Falls", step: "quote", accountableUserId: "u9", ...over });
const day = (d: string, over: Partial<StormDayRow> = {}): StormDayRow => ({ day: d, hail: 2, wind: 1, tornado: 0, largestHail: 1.25, radarValidAt: null, radarMaxMm: 12, ...over });
const rep = (id: string, over: Partial<StormReportRow> = {}): StormReportRow => ({
  id, source: "spc_daily", kind: "hail", occurredAt: "2026-12-09T22:52:00Z", magnitude: 1.25, unit: "in", fScale: null, lat: 43.5, lon: -96.7, endLat: null, endLon: null, place: "3 E Example", county: "Example County", state: "SD",
  office: null, preliminary: false, stormDay: "2026-12-09", ...over,
});
const ring: WatchedRing = { day: "2026-12-09", km: 3, minHailInches: null, unknownSize: [], addresses: [{ watchedId: "w1", propertyId: "prop-1", addressLine: "101 Example Ave", city: "Sioux Falls", reports: 1, unknownSizeReports: 0, largestInches: 1.25, nearestKm: 1 }] };
const okd = <T,>(data: T): MapsLoad<T> => ({ status: "ok", data });
const ofKind = <T,>(status: "loading" | "unavailable" | "denied"): MapsLoad<T> => ({ status });

const drawer = (over: Partial<DrawerBody> = {}): DrawerBody => ({
  building: { id: "b1", source: "s", sourceId: "1", buildId: null, occupancy: null, primaryUse: null, secondaryUse: null, residential: true, sqFeet: 1800, validation: null, imageDate: null, productionDate: null, release: "2025-05", goneAt: null, lat: 43.5, lng: -96.7, words: { use: "", classCheck: "", size: "" }, credit: "" },
  properties: [{ id: "prop-1", addressLine: "101 Example Ave", match: "linked", matchWords: "Linked to the building", openProjects: 1, pinDistanceM: null, pinDistanceWords: "unknown" }],
  pinDistance: "unknown", watched: { id: "w1", since: "2026-11-01", by: null }, jobs: [{ id: "job-1", jobNumber: "J-1", status: "quote", workType: "reroof", address: "101 Example Ave" }],
  parcel: { count: 1, parcelId: "pp1", address: "101 Example Ave" },
  owner: { line: "Owner on record: Example Owner", occupiedLine: "Owner occupied", mailingLine: "Mailing address: 1 Example Rd, Example, SD 57000" },
  history: {
    state: "permits", message: null, address: "101 Example Ave", flaggedOutsideExtent: 0, label: "inferred", words: "", roofAge: { roofYear: 2012, ageYears: 14, basis: "roof permit", label: "inferred" },
    roofAgeLine: "Roof age (inferred from City permits): 2012, 14 years, from a re-shingle permit", cityDataAsOfText: "as of Fri Dec 4", credit: "City credit line",
    permits: [{ record: "City permit record", descriptionQuoted: "“Reshingle”", description: "Reshingle", flags: [], datesRoof: true, tag: "Roof", status: "Finaled", contractorName: "Example Roofing Co" }],
  },
  storm: null, actions: [{ id: "change_tag", label: "Change tag" }, { id: "open_city_site", label: "Open on the City’s site" }], ...over,
});
/** The drawer a role's answer holds: no owner, parcel, history or action keys for the General contractor; no mailing line or contractor name for Sales and the Project manager. */
const drawerFor = (role: (typeof ROLES)[number]): DrawerBody => {
  const d = drawer();
  if (role === "owner_admin") return d;
  const { owner: _o, parcel: _p, history: _h, ...rest } = d;
  void _o; void _p; void _h;
  if (role === "general_contractor" || role === "crew") return { ...rest, actions: [] };
  return { ...rest, owner: { line: d.owner!.line, occupiedLine: d.owner!.occupiedLine }, history: { ...d.history!, permits: d.history!.permits.map(({ contractorName: _c, ...p }) => { void _c; return p; }) }, actions: [] } as DrawerBody;
};

const data = (over: Partial<MapsData> = {}): MapsData => ({
  properties: okd(props), stormDays: okd({ from: "2025-12-10", to: "2026-12-10", days: [day("2026-12-09"), day("2026-10-01", { largestHail: null, radarMaxMm: null })] }),
  stormReports: okd({ evidence: "reported", from: "2026-12-09", to: "2026-12-09", reports: [rep("r1"), rep("r2", { magnitude: null })], truncated: false, credit: "" }),
  stormSources: okd({ sources: [{ source: "spc_daily", checkedAt: "2026-12-10T15:00:00Z", ok: true, reason: null, holdsFrom: null, holdsTo: "2026-12-09" }, { source: "mrms_mesh_max_1440", checkedAt: null, ok: false, reason: null, holdsFrom: null, holdsTo: null }], serviceArea: null, credit: "" }),
  credits: okd([{ id: "street", title: "Street map", credit: "Street credit line" }, { id: "aerial", title: "Aerial photo", credit: "Aerial credit, flown August 5, 2022" }]),
  layers: okd([]), watched: okd(ring), drawer: okd(drawer()), pipeline: okd({ rows: [pipe(1)], today: "2026-12-10" }), ...over,
});
const allOf = (status: "loading" | "unavailable" | "denied"): MapsData => ({
  properties: ofKind(status), stormDays: ofKind(status), stormReports: ofKind(status), stormSources: ofKind(status), credits: ofKind(status), layers: ofKind(status), watched: ofKind(status), drawer: ofKind(status), pipeline: ofKind(status),
});

const build = (role: (typeof ROLES)[number], d: MapsData, st: MapsState, a: MapsActions = spies(), office?: Bag) => mapsValues(viewers[role], d, st, a, office);

/** Every string a value holds, functions skipped. */
function strings(x: unknown, out: string[] = []): string[] {
  if (typeof x === "string") out.push(x);
  else if (Array.isArray(x)) x.forEach((y) => strings(y, out));
  else if (x && typeof x === "object") Object.values(x).forEach((y) => strings(y, out));
  return out;
}

/** The scenarios: loading, failed, denied, ok but empty, ok with data, and with a storm day, a selected building, pin mode, a failed map. */
const SCENARIOS: Array<[string, (role: (typeof ROLES)[number]) => [MapsData, MapsState]]> = [
  ["all loading", () => [allOf("loading"), state()]],
  ["all unavailable", () => [allOf("unavailable"), state({ query: "ex", selectedBuildingId: "b1" })]],
  ["all denied", () => [allOf("denied"), state({ stormDay: "2026-12-09", selectedPropertyId: "prop-1" })]],
  ["ok and empty", () => [data({ properties: okd([]), stormDays: okd({ from: "", to: "", days: [] }), stormReports: okd({ evidence: "reported", from: "", to: "", reports: [], truncated: false, credit: "" }), pipeline: okd({ rows: [], today: "" }), drawer: okd(drawer({ properties: [], jobs: [], watched: null })) }), state({ selectedBuildingId: "b1" })]],
  ["ok with data", () => [data(), state({ query: "example" })]],
  ["a storm day, a report, the drawer, aerial, layers and pin mode", (role) => [data({ drawer: okd(drawerFor(role)) }), state({ tab: "storms", stormDay: "2026-12-09", reportId: "r1", selectedBuildingId: "b1", aerial: true, tagOpen: true, popup: "PG-REPORT", me: "shown" })]],
  ["the map failed, no clock", () => [data(), state({ mapFailure: "style", now: null })]],
];

// ---- the keys
describe("every key the board reads is set", () => {
  const files = ["app/ui/generated/_pages/Maps.tsx", "app/ui/generated/_shell/KitMap.tsx", "app/ui/generated/_shell/KitPaper.tsx"];
  const keys = [...new Set(files.flatMap((f) => [...read(f).matchAll(/\bv\.([A-Za-z0-9_]+)/g)].map((m) => m[1]!)))].sort();
  // The pointer, key and button handlers of the design's own map are left unset on purpose: the production map (MapHost) replaces them (brief, "Under the cover").
  const UNSET = ["kitMapAerial", "kitMapCancel", "kitMapDown", "kitMapIn", "kitMapKey", "kitMapMove", "kitMapOut", "kitMapStreet", "kitMapUp", "kitPaper"];

  it("the generated files read the keys the table names", () => {
    expect(keys.length).toBeGreaterThan(95);
    for (const k of ["pgDateLine", "pgAsOfText", "pgP", "pgOn", "kitMapShow", "kitMap", "kitPaperShow", "shp"]) expect(keys, k).toContain(k);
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
});

describe("the board draws from them", () => {
  it("Page and PageAfter render for every scenario and role, with no handler a missing one", () => {
    for (const [name, mk] of SCENARIOS) for (const role of ROLES) {
      const [d, st] = mk(role);
      const html = renderToStaticMarkup(createElement("div", null, Page(build(role, d, st)), PageAfter(build(role, d, st))));
      expect(html.length, `${name} ${role}`).toBeGreaterThan(200);
    }
  });
});

// ---- parts with no source
describe("a part with no source draws nothing, and never a sample row", () => {
  it("the has-flags that A41b has no source for are false", () => {
    for (const [name, mk] of SCENARIOS) {
      const [d, st] = mk("owner_admin");
      const v = build("owner_admin", d, st);
      expect(v.pgAsOf, name).toBe(false);
      expect(v.pgNoCol, name).toBe(false);
      expect(v.kitPaperShow, name).toBe(false);
      expect(v.pgOn === null || typeof v.pgOn === "object", name).toBe(true);
    }
  });
  it("no sample row draws while a read is loading, unavailable or denied", () => {
    for (const status of ["loading", "unavailable", "denied"] as const) {
      const v = build("owner_admin", allOf(status), state());
      expect(v.pgCards, status).toEqual([]);
      expect(v.pgRes, status).toEqual([]);
      expect(v.pgDayRows, status).toEqual([]);
      expect(v.pgFresh, status).toEqual([]);
      expect(v.pgOn, status).toBeNull();
      expect(v.pgReady, status).toBe(false);
      expect(v.pgSReady, status).toBe(false);
      expect(v.pgFirst, status).toBe(false);
      expect(v.pgSEmpty, status).toBe(false);
      expect(v.pgCount, status).toBe("");
      expect(v.pgDayCount, status).toBe("");
      expect(v.pgWatchIds, status).toBe("");
      expect(v.pgLoading, status).toBe(status === "loading");
      expect(v.pgSLoading, status).toBe(status === "loading");
      expect(v.pgUnavailable, status).toBe(status !== "loading");
      expect(v.pgSDown, status).toBe(status !== "loading");
      expect(v.pgCreditRows, status).toEqual(status === "loading" ? [] : [{ t: "Credits are unavailable. See /maps/credits." }]);
    }
  });
  it("ok and empty is its own first-use state, not unavailable", () => {
    const v = build("owner_admin", data({ properties: okd([]), stormDays: okd({ from: "", to: "", days: [] }) }), state());
    expect(v).toMatchObject({ pgFirst: true, pgReady: false, pgUnavailable: false, pgLoading: false, pgCount: " (0)", pgSEmpty: true, pgSReady: false, pgSDown: false, pgDayCount: " (0)" });
    expect(v.pgFirstT).toBe("No properties yet. New lead adds the first one.");
    expect(build("general_contractor", data({ properties: okd([]) }), state()).pgFirstT).toBe("No properties yet.");
  });
  it("no sample name or job number from the design reaches any value", () => {
    for (const [name, mk] of SCENARIOS) for (const role of ROLES) {
      const [d, st] = mk(role);
      for (const s of strings(build(role, d, st))) expect(s, `${name} ${role}`).not.toMatch(/P-10\d\d|Larkspur|Lindgren|DeYoung|90,313|September 19, 2023(?!\))/);
    }
  });
});

// ---- unknown
describe("unknown is shown as unknown", () => {
  it("a card's step reads unknown without a one-to-one match, and never a guess", () => {
    const v = build("owner_admin", data({ drawer: ofKind("loading") }), state());
    const [c1, c2, c3] = v.pgCards as Bag[];
    expect(c1).toMatchObject({ id: "J-1", step: "quote", stepName: "Quote", open: "1 open job", addr: "101 Example Ave" });
    expect(c2).toMatchObject({ id: "", step: "none", stepName: "unknown", open: "No open job", draft: true });
    expect(c3).toMatchObject({ addr: "Address unknown", stepName: "unknown" });
    for (const status of ["loading", "unavailable", "denied"] as const) {
      const w = build("owner_admin", data({ pipeline: ofKind(status) }), state());
      expect((w.pgCards as Bag[]).map((c) => c.stepName)).toEqual(["unknown", "unknown", "unknown"]);
    }
  });
  it("the join is by address only when it is one to one on both sides, and by job id from the drawer", () => {
    const twoProps = [P(1), P(1, { id: "prop-9" })];
    expect((build("owner_admin", data({ properties: okd(twoProps) }), state()).pgCards as Bag[]).map((c) => c.stepName)).toEqual(["unknown", "unknown"]);
    const twoRows = data({ pipeline: okd({ rows: [pipe(1), pipe(7, { address: "101 example ave" })], today: "" }) });
    expect((build("owner_admin", twoRows, state()).pgCards as Bag[])[0]!.stepName).toBe("unknown");
    expect((build("owner_admin", data({ properties: okd([P(1, { open_projects: 2 })]) }), state()).pgCards as Bag[])[0]!.stepName).toBe("unknown");
    // A card of a property with a unit does not match a row without it.
    expect((build("owner_admin", data({ properties: okd([P(1, { unit: "Apt 2" })]) }), state()).pgCards as Bag[])[0]!.stepName).toBe("unknown");
    // From the drawer: the job's id joins even where the address does not.
    const byJob = data({ properties: okd([]), pipeline: okd({ rows: [pipe(1, { address: "somewhere else", step: "install" })], today: "" }) });
    expect(build("owner_admin", byJob, state({ selectedBuildingId: "b1" })).pgP.stepName).toBe("Install");
    expect(build("owner_admin", data({ pipeline: ofKind("denied") }), state({ selectedBuildingId: "b1" })).pgP.stepName).toBe("unknown");
    expect(build("owner_admin", data({ pipeline: okd({ rows: [pipe(1, { step: "not-a-step" })], today: "" }) }), state({ selectedBuildingId: "b1" })).pgP.stepName).toBe("unknown");
  });
  it("the accountable person is unknown, never the id", () => {
    const v = build("owner_admin", data(), state({ selectedBuildingId: "b1" }));
    expect(v.pgP.who).toBe("unknown");
    expect(strings(v)).not.toContain("u9");
  });
  it("a day with no hail size and a source never checked read unknown, never zero", () => {
    const v = build("owner_admin", data(), state());
    expect(lineText((v.pgDayRows as Bag[])[1]!.line)).toBe("2 hail (size unknown) · 1 wind · no radar estimate stored");
    expect(v.pgFresh).toEqual([{ k: "Storm reports", v: "checked today 9:00 am · records to 2026-12-09" }, { k: "Radar estimates", v: "unknown" }]);
    const down = build("owner_admin", data({ stormSources: okd({ sources: [{ source: "spc_daily", checkedAt: "2026-12-10T15:00:00Z", ok: false, reason: "no answer", holdsFrom: null, holdsTo: null }], serviceArea: null, credit: "" }) }), state());
    expect((down.pgFresh as Bag[])[0]!.v).toBe("unavailable at the last check (no answer)");
  });
  it("a drawer that cannot be read draws unknown, and none and loading draw differently", () => {
    const failed = build("owner_admin", data({ drawer: ofKind("unavailable") }), state({ selectedBuildingId: "b1" })).pgP;
    expect(failed.addr).toBe("Address unknown");
    expect(failed.jobs).toEqual([{ t: "unknown" }]);
    expect(failed.secs).toEqual([{ t: "unknown", lab: "", labT: "" }]);
    expect(failed.age).toBe("Roof age (inferred): unknown");
    expect(failed.noPermit).toBe(false); // never "no City record" for a read that failed
    expect(build("owner_admin", data({ drawer: ofKind("loading") }), state({ selectedBuildingId: "b1" })).pgP.jobs).toEqual([]);
    const none = build("owner_admin", data({ drawer: okd(drawer({ properties: [], jobs: [], watched: null, history: { ...drawer().history!, state: "no_record", permits: [] } })) }), state({ selectedBuildingId: "b1" })).pgP;
    expect(none).toMatchObject({ addr: "101 Example Ave", jobs: [{ t: "No open job" }], noPermit: true, source: "unknown", work: false });
    const unverified = build("owner_admin", data({ drawer: okd(drawer({ properties: [], history: { ...drawer().history!, state: "unverified", message: "City records unverified for this building", permits: [] } })) }), state({ selectedBuildingId: "b1" })).pgP;
    expect(unverified.noPermit).toBe(false);
    expect(unverified.ageSrc).toContain("City records unverified for this building");
    expect(build("owner_admin", data({ drawer: okd(drawer({ properties: [], parcel: { count: 0, parcelId: null, address: null } })) }), state({ selectedBuildingId: "b1" })).pgP.addr).toBe("Address unknown");
  });
  it("the aerial flight date is read from the credits, else unknown; Street shows none", () => {
    expect(build("owner_admin", data(), state({ aerial: true })).pgAerQ).toBe("August 5, 2022");
    expect(build("owner_admin", data({ credits: okd([{ id: "aerial", title: "Aerial photo", credit: "Aerial photo: NAIP 2023" }]) }), state({ aerial: true })).pgAerQ).toBe("unknown");
    expect(build("owner_admin", data({ credits: ofKind("unavailable") }), state({ aerial: true })).pgAerQ).toBe("unknown");
    expect(build("owner_admin", data(), state()).pgAerQ).toBe("");
  });
  it("the clock: the date line and the As of stamp are the viewer's, in the company's zone, and empty before mount", () => {
    expect(build("owner_admin", data(), state()).pgDateLine).toBe("Thursday, December 10 · 10:12 am Central");
    expect(build("owner_admin", data(), state()).pgAsOfText).toBe("As of 10:12 am");
    const pt = mapsValues(viewerFrom(rec("owner_admin", { timeZone: "America/Denver" })), data(), state(), spies());
    expect(pt.pgDateLine).toBe("Thursday, December 10 · 9:12 am Mountain");
    expect(mapsValues(viewerFrom(rec("owner_admin", { timeZone: "Not/AZone" })), data(), state(), spies()).pgDateLine).toBe("Thursday, December 10 · 10:12 am Central");
    const early = build("owner_admin", data(), state({ now: null }));
    expect(early.pgDateLine).toBe("");
    expect(early.pgAsOfText).toBe("");
    expect(early.pgAsOf).toBe(false);
    expect(dateLine(NOW)).toBe("Thursday, December 10 · 10:12 am Central");
    expect(clockText(NOW)).toBe("10:12 am");
    expect(dayLabel("2026-11-13")).toBe("Fri Nov 13, 2026");
    expect(dayLabel("nope")).toBe("unknown");
  });
});

// ---- who may write
describe("write controls are for lead.create only", () => {
  it("the right: the Owner or an Admin, the Project manager and Sales; not the General contractor or Crew", () => {
    expect(ROLES.map((r) => mayCreateLead({ role: r }))).toEqual([true, true, true, false, false]);
  });
  // 2026-12-12: New lead shows for lead.create and opens New lead (P-15) on /maps itself; GC and Crew see none.
  it("New lead opens New lead on /maps: no prefill with no drawer; the building, its point and the City site address with one open; the hash stays", () => {
    const here = { pathname: "/maps", hash: "#building=b1" };
    expect(newLeadTarget(here, null, null)).toBe("/maps?new=lead#building=b1");
    expect(newLeadTarget({ pathname: "/maps", hash: "" }, "b1", null)).toBe("/maps?new=lead&building=b1");
    const d = { building: { lat: 43.5, lng: -96.7 }, parcel: { count: 1, parcelId: "x", address: " 4812 S Example Ave " } } as never;
    expect(newLeadTarget(here, "b1", d)).toBe("/maps?new=lead&building=b1&lat=43.5&lng=-96.7&address=4812+S+Example+Ave#building=b1");
    const noParcel = { building: { lat: 43.5, lng: -96.7 } } as never;
    expect(newLeadTarget(here, "b1", noParcel)).toBe("/maps?new=lead&building=b1&lat=43.5&lng=-96.7#building=b1");
  });
  for (const role of ROLES) {
    const may = mayCreateLead({ role });
    it(`${role}: New lead ${may ? "is shown and hands off" : "is not shown"}; no pin overlay; Stop watching only with lead.create`, () => {
      const a = spies();
      const v = build(role, data({ drawer: okd(drawerFor(role)) }), state({ selectedBuildingId: "b1", stormDay: "2026-12-09" }), a);
      expect(v.pgCanLead).toBe(may);
      expect(v.pgPin).toBe(false);
      expect(v.pgPinP).toBe("false");
      expect(v.pgWrapCls).not.toContain("is-pin");
      expect(v.pgP.canWatch).toBe(may);
      for (const k of ["pgNewLead", "pgPlacePin", "pgPinTap", "pgPinCancel"]) v[k]();
      expect(a.newLead).toHaveBeenCalledTimes(may ? 2 : 0);
      expect(a.chooseDay).not.toHaveBeenCalled();
      const pages = [
        [build(role, data({ drawer: okd(drawerFor(role)) }), state({ selectedBuildingId: "b1", stormDay: "2026-12-09" })), "building open"],
        [build(role, data({ drawer: okd(drawerFor(role)), properties: okd([]) }), state()), "no properties"],
      ] as const;
      for (const [vals, name] of pages) {
        const html = renderToStaticMarkup(createElement("div", null, Page(vals), PageAfter(vals)));
        expect(html.includes('id="pg-newlead"'), name).toBe(may);
        expect(html, name).not.toMatch(/>New lead here</);
        expect(html, name).not.toContain("pg-pinlay");
      }
    });
  }
  for (const role of ["general_contractor", "crew"] as const) {
    it(`${role}: no watch or Stop watching, and no handler calls an action`, () => {
      const a = spies();
      const v = build(role, data({ drawer: okd(drawerFor(role)) }), state({ selectedBuildingId: "b1", stormDay: "2026-12-09" }), a);
      v.pgUnwatch();
      expect(a.unwatch).not.toHaveBeenCalled();
      expect(a.watch).not.toHaveBeenCalled();
      expect(renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(v)))).not.toContain("Stop watching");
    });
  }
  for (const role of ["owner_admin", "project_manager", "estimator"] as const) {
    it(`${role}: Stop watching needs the drawer's watched id`, () => {
      const a = spies();
      const v = build(role, data({ drawer: okd(drawerFor(role)) }), state({ selectedBuildingId: "b1", stormDay: "2026-12-09" }), a);
      expect(v.pgP.canWatch).toBe(true);
      v.pgUnwatch();
      expect(a.unwatch).toHaveBeenCalledWith("w1");
      const html = renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(v)));
      expect(html).toContain("Stop watching this address");
      // The stop uses the watch id the drawer gives, so no ring is needed (A41b); a building not watched offers no Stop.
      const noRing = build(role, data({ watched: ofKind("unavailable"), drawer: okd(drawerFor(role)) }), state({ selectedBuildingId: "b1", stormDay: "2026-12-09" }), spies());
      expect(noRing.pgP.canWatch).toBe(true);
      const notWatched = build(role, data({ drawer: okd({ ...drawerFor(role), watched: null }) }), state({ selectedBuildingId: "b1" }), spies());
      expect(notWatched.pgP.watched).toBe(false);
      expect(notWatched.pgP.canWatch).toBe(false);
    });
  }
});

// ---- the owner, mailing and contractor lines come from the drawer's answer, as it gives them
describe("owner, mailing and contractor lines are the drawer's, word for word", () => {
  const allText = (v: Bag) => strings(v).join("\n");
  it("the City provenance sentence never ends in two periods, and a permit with no description is plain words", () => {
    const d = drawerFor("owner_admin");
    const withCredit = (credit: string) => ({ ...d, history: { ...d.history!, credit, permits: [{ ...d.history!.permits[0]!, description: "" }] } });
    for (const credit of ["City credit line", "City credit line."]) {
      const v = build("owner_admin", data({ drawer: okd(withCredit(credit)) }), state({ selectedBuildingId: "b1" }));
      expect(v.pgP.ageSrc).not.toContain("..");
      expect(v.pgP.ageSrc).toContain("City credit line. Never printed on a customer paper.");
      expect(v.pgP.permits[0].desc).toBe("No description on the City record");
    }
  });

  it("the Owner and Admin: all three, and the City tag actions", () => {
    const v = build("owner_admin", data({ drawer: okd(drawerFor("owner_admin")) }), state({ selectedBuildingId: "b1" }));
    const t = allText(v);
    expect(t).toContain("Owner on record: Example Owner");
    expect(t).toContain("Owner occupied");
    expect(t).toContain("Mailing address: 1 Example Rd, Example, SD 57000");
    expect(v.pgP.permits[0]).toMatchObject({ contractor: "Contractor on the permit: Example Roofing Co", canTag: true, tag: "Roof", desc: "Reshingle" });
    expect(v.pgP).toMatchObject({ owner: "Owner on record: Example Owner", occupied: "Owner occupied", mailing: "Mailing address: 1 Example Rd, Example, SD 57000" });
    const html = renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(v)));
    expect(html).toContain("Change tag");
    expect(html).toContain("Open on the City’s site");
    expect(html).toContain("Mailing address: 1 Example Rd");
    expect(html).toContain("Owner on record: Example Owner");
  });
  for (const role of ["project_manager", "estimator"] as const) {
    it(`${role}: the owner line only`, () => {
      const v = build(role, data({ drawer: okd(drawerFor(role)) }), state({ selectedBuildingId: "b1" }));
      const t = allText(v);
      expect(t).toContain("Owner on record: Example Owner");
      expect(t).not.toMatch(/Mailing|Contractor/);
      expect(v.pgP.permits[0]).toMatchObject({ contractor: "", canTag: false });
      expect(v.pgTags).toEqual([]);
      const html = renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(v)));
      expect(html).not.toContain("Change tag");
      expect(html).not.toContain("Open on the City’s site");
    });
  }
  for (const role of ["general_contractor", "crew"] as const) {
    it(`${role}: none of the three, anywhere`, () => {
      const v = build(role, data({ drawer: okd(drawerFor(role)) }), state({ selectedBuildingId: "b1" }));
      expect(allText(v)).not.toMatch(/Owner on record|Owner occupied|Mailing|Contractor|Example Owner|Example Roofing Co/);
      expect(v.pgP.owner).toBeUndefined();
      expect(v.pgP.permits).toEqual([]);
      expect(v.pgP.age).toBe("Roof age (inferred): unknown");
    });
  }
  it("a role whose answer has no key gets no line, even when the viewer is an Owner (the builder never derives one)", () => {
    const v = build("owner_admin", data({ drawer: okd(drawerFor("general_contractor")) }), state({ selectedBuildingId: "b1" }));
    expect(strings(v).join("\n")).not.toMatch(/Owner on record|Mailing|Contractor on/);
    // A permit with a null contractor name (a key held, nothing stored) reads unknown.
    const d = drawer(); d.history!.permits = [{ ...d.history!.permits[0]!, contractorName: null }];
    expect(build("owner_admin", data({ drawer: okd(d) }), state({ selectedBuildingId: "b1" })).pgP.permits[0].contractor).toBe("Contractor on the permit: unknown");
  });
});

// ---- no call, text or mail
describe("no call, text or mail", () => {
  it("no tel:, sms: or mailto: in any value, any scenario, any role", () => {
    for (const [name, mk] of SCENARIOS) for (const role of ROLES) {
      const [d, st] = mk(role);
      for (const s of strings(build(role, d, st))) expect(s, `${name} ${role}`).not.toMatch(/\b(tel|sms|mailto):/i);
    }
  });
  it("and none in the rendered page", () => {
    for (const role of ROLES) {
      const [d, st] = SCENARIOS[5]![1](role);
      const v = build(role, d, st);
      expect(renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(v)))).not.toMatch(/(tel|sms|mailto):/i);
    }
  });
  it("every link the values build is on this site", () => {
    for (const role of ROLES) {
      const [d, st] = SCENARIOS[5]![1](role);
      const v = build(role, d, st);
      for (const h of [...(v.pgCards as Bag[]).map((c) => c.href), v.pgP.href, v.pgP.measure, v.pgP.quote, v.pgRepV.href, v.pgOn?.select].filter(Boolean)) expect(h as string).toMatch(/^\/(maps|properties|projects)(\/|$)/);
    }
  });
});

// ---- what the values hold
describe("property ids, the ring and the Properties list", () => {
  it("pgWatchIds holds property ids, never job numbers, and watched properties come first", () => {
    const v = build("owner_admin", data(), state({ stormDay: "2026-12-09" }), spies());
    expect(v.pgWatchIds).toBe("prop-1");
    expect(v.pgWatchIds).not.toContain("J-");
    expect(v.pgWrapCls).toContain("is-watch");
    const only2 = data({ watched: okd({ ...ring, addresses: [{ ...ring.addresses[0]!, watchedId: "w3", propertyId: "prop-2" }] }) });
    expect((build("owner_admin", only2, state({ stormDay: "2026-12-09" })).pgCards as Bag[]).map((c) => c.bid)).toEqual(["pg-card-prop-2", "pg-card-prop-1", "pg-card-prop-3"]);
    // The ring's addresses with a hail size and those with none are both ringed.
    const d = data({ watched: okd({ ...ring, addresses: [{ ...ring.addresses[0]!, watchedId: "w3", propertyId: "prop-2" }], unknownSize: [{ ...ring.addresses[0]!, watchedId: "w4", propertyId: "prop-1" }] }) });
    const w = build("owner_admin", d, state({ stormDay: "2026-12-09" }));
    expect(w.pgWatchIds).toBe("prop-2 prop-1");
    expect(w.pgOn.watch).toBe("2 watched past-customer addresses lie within 3 km of a hail report.");
    expect(build("owner_admin", d, state()).pgWatchIds).toBe("");
    expect(build("owner_admin", data({ watched: ofKind("denied") }), state({ stormDay: "2026-12-09" })).pgWatchIds).toBe("");
  });
  it("a card and a result open the property; Enter picks the first result; Escape clears", () => {
    const a = spies();
    const v = build("owner_admin", data(), state({ query: "101", selectedPropertyId: "prop-1" }), a);
    expect((v.pgCards as Bag[])[0]).toMatchObject({ sel: "true", cls: " is-sel", href: "/properties/prop-1", openLabel: "Open property" });
    (v.pgCards as Bag[])[1]!.pick();
    expect(a.openProperty).toHaveBeenLastCalledWith("prop-2");
    expect(v.pgRes).toHaveLength(1);
    v.pgRes[0].pick();
    expect(a.openProperty).toHaveBeenLastCalledWith("prop-1");
    const prevent = vi.fn(), stop = vi.fn();
    v.pgQKey({ key: "Enter", preventDefault: prevent });
    expect(a.openProperty).toHaveBeenCalledTimes(3);
    expect(prevent).toHaveBeenCalled();
    v.pgQKey({ key: "Escape", preventDefault: prevent, stopPropagation: stop });
    expect(a.search).toHaveBeenLastCalledWith("");
    v.pgQIn({ target: { value: "abc" } });
    expect(a.search).toHaveBeenLastCalledWith("abc");
    // A search needs two characters; an unavailable list says so.
    expect(build("owner_admin", data(), state({ query: "1" })).pgHasRes).toBe(false);
    expect(build("owner_admin", data({ properties: ofKind("unavailable") }), state({ query: "ab" }))).toMatchObject({ pgSearchDown: true, pgHasRes: false, pgNoRes: false });
    expect(build("owner_admin", data({ properties: ofKind("unavailable") }), state({ query: "a" })).pgSearchDown).toBe(false);
    expect(build("owner_admin", data(), state({ query: "zzz" }))).toMatchObject({ pgNoRes: true, pgHasRes: false });
    expect(build("owner_admin", data({ properties: ofKind("loading") }), state({ query: "zzz" })).pgNoRes).toBe(false);
  });
  it("the tabs, tiles, layers, popups and the shell's close button call the page's actions", () => {
    const a = spies();
    const v = build("owner_admin", data(), state({ tab: "storms" }), a);
    expect(v).toMatchObject({ pgTabP: "false", pgTabS: "true", pgTabPi: "-1", pgTabSi: "0", pgHideP: true, pgHideS: false });
    v.pgTabProps(); expect(a.selectTab).toHaveBeenLastCalledWith("props");
    v.pgTabStorms(); expect(a.selectTab).toHaveBeenLastCalledWith("storms");
    v.pgTabKey({ key: "ArrowLeft", preventDefault: () => {} }); expect(a.selectTab).toHaveBeenLastCalledWith("props");
    v.pgTabKey({ key: "End", preventDefault: () => {} }); expect(a.selectTab).toHaveBeenLastCalledWith("storms");
    const n = a.selectTab.mock.calls.length; v.pgTabKey({ key: "a" }); expect(a.selectTab.mock.calls.length).toBe(n);
    v.pgKindT[1].go(); expect(a.toggleKind).toHaveBeenCalledWith("Wind");
    v.pgPerT[0].go(); expect(a.setPeriod).toHaveBeenCalledWith("30 days");
    v.pgPerT[1].go(); expect(a.setPeriod).toHaveBeenCalledTimes(1); // the period already on
    v.pgSizeT[2].go(); expect(a.setSize).toHaveBeenCalledWith("1.75 in or more");
    v.pgDayRows[0].go(); expect(a.chooseDay).toHaveBeenLastCalledWith("2026-12-09");
    build("owner_admin", data(), state({ stormDay: "2026-12-09" }), a).pgDayRows[0].go(); expect(a.chooseDay).toHaveBeenLastCalledWith(null);
    v.pgDayOff(); expect(a.chooseDay).toHaveBeenLastCalledWith(null);
    v.pgDayDef(); expect(a.open).toHaveBeenLastCalledWith("PG-DAYDEF");
    v.pgCredits(); expect(a.open).toHaveBeenLastCalledWith("PG-CREDITS");
    v.pgLocYes(); expect(a.locate).toHaveBeenCalled();
    v.pgLocNo(); expect(a.open).toHaveBeenLastCalledWith(null);
    v.pgRetry(); expect(a.retry).toHaveBeenCalled();
    v.pgUseList(); expect(a.selectTab).toHaveBeenLastCalledWith("props");
    // Layers: the two day layers need a day.
    expect((v.pgLayers as Bag[]).map((l) => [l.label, l.dis, l.why])).toEqual([["My properties", false, ""], ["Storm reports", true, "Pick a storm day first"], ["Radar estimates", true, "Pick a storm day first"]]);
    v.pgLayers[0].tog(); expect(a.toggleLayer).toHaveBeenLastCalledWith("props");
    v.pgLayers[1].tog(); expect(a.toggleLayer).toHaveBeenCalledTimes(1);
    const withDay = build("owner_admin", data(), state({ stormDay: "2026-12-09" }), a);
    withDay.pgLayers[2].tog(); expect(a.toggleLayer).toHaveBeenLastCalledWith("radar");
    // The popups the page's state opens, and the close button.
    const pop = build("owner_admin", data(), state({ popup: "PG-LAYERS", selectedBuildingId: "b1" }), a);
    expect(pop.shp).toMatchObject({ PGLAYERS: true, PGPROP: true, PGLOCATE: false, PGREPORT: false, PGDAYDEF: false, PGCREDITS: false });
    pop.shCloseBtn(); expect(a.open).toHaveBeenLastCalledWith(null);
    const closed = a.closeDrawer.mock.calls.length;
    build("owner_admin", data(), state({ selectedBuildingId: "b1" }), a).shCloseBtn(); expect(a.closeDrawer.mock.calls.length).toBe(closed + 1);
    expect(build("owner_admin", data(), state()).shp).toMatchObject({ PGPROP: false });
    expect(build("owner_admin", data(), state({ popup: "PG-REPORT", reportId: "r1" })).shp.PGREPORT).toBe(true);
    expect(build("owner_admin", data(), state({ popup: "PG-REPORT", reportId: null })).shp.PGREPORT).toBe(false);
    expect(build("owner_admin", data(), state({ popup: "PG-CREDITS" }))).toMatchObject({ pgCredX: "true", pgDefX: "false" });
  });
  it("the office layout's shell keys pass through, and the page's own popup keys win", () => {
    const office = { shPageOk: false, shPageDenied: true, shPermTitle: "T", shp: { OTHER: true, PGPROP: true }, kitAnch: "left:1px", kitChips: { WX1: { cls: "c", aria: "a", label: "l", open: () => {} } }, shMenuKey: () => "k", pgDateLine: "no", kitMap: { aria: "no" }, kitMapShow: false, $link: () => "x" };
    const v = build("owner_admin", data(), state(), spies(), office);
    expect(v).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "T", kitAnch: "left:1px", pgDateLine: "Thursday, December 10 · 10:12 am Central", kitMapShow: true });
    expect(v.shp).toMatchObject({ OTHER: true, PGPROP: false });
    expect(v.kitMap.aria).toBe("Map"); // the page's keys are not the office's to set
    expect(v.shMenuKey()).toBe("k");
    expect(v.kitChips.WX1.label).toBe("l");
    expect(build("owner_admin", data(), state()).shPageOk).toBe(true);
  });
});

describe("the Storms tab", () => {
  it("a day row, the day's block, the ring sentence, the report popover and the sources", () => {
    const v = build("owner_admin", data(), state({ stormDay: "2026-12-09", reportId: "r1" }));
    expect(lineText((v.pgDayRows as Bag[])[0]!.line)).toBe("2 hail (largest 1.25 in reported) · 1 wind · radar estimate stored");
    expect((v.pgDayRows as Bag[])[0]).toMatchObject({ title: "Storm day Wed Dec 9, 2026", on: "true", act: "On the map. Press again to take it off." });
    expect(v.pgOn).toMatchObject({ label: "Wed Dec 9, 2026", watch: "1 watched past-customer address lies within 3 km of a hail report.", watchBtn: "Show it first on Properties", select: "" });
    expect(v.pgOn.stat).toBe("Wed Dec 9, 2026: 2 reports shown as points. Radar hail estimates are shaded in three size bands.");
    expect(build("owner_admin", data(), state({ stormDay: "2026-12-09" }), spies(), { kitChips: { WX1: {} } }).pgOn.stat).toContain("until hail sizes are set (WX-1)");
    expect((v.pgOn.key as Bag[]).map((k) => k.cls)).toEqual(["pg-rk", "pg-nk", "pg-wk"]);
    expect(v.pgRepV).toEqual({ title: "Hail report", href: "", line: "Hail · 1.25 in reported · Wed Dec 9, 4:52 pm · 3 E Example · Example County" });
    expect(build("owner_admin", data(), state({ stormDay: "2026-12-09", reportId: "r2" })).pgRepV.line).toContain("size unknown");
    expect(build("owner_admin", data(), state({ stormDay: "2026-12-09", reportId: "none" })).pgRepV).toEqual({ title: "", line: "", href: "" });
    // WX-1: the chip draws when the office layout says the setting is unset.
    expect(v.pgWx).toBe(false);
    expect(build("owner_admin", data(), state({ stormDay: "2026-12-09" }), spies(), { kitChips: { WX1: { label: "x" } } }).pgWx).toBe(true);
    // No radar for the day: a line says so, and no chip.
    const noRadar = build("owner_admin", data({ stormDays: okd({ from: "", to: "", days: [day("2026-12-09", { radarMaxMm: null })] }) }), state({ stormDay: "2026-12-09" }), spies(), { kitChips: { WX1: {} } });
    expect(noRadar.pgOn.lines[0]).toEqual({ t: "No radar estimate is stored for this storm day." });
    expect(noRadar.pgWx).toBe(false);
    // Layers off say so.
    expect(build("owner_admin", data(), state({ stormDay: "2026-12-09", layers: { dots: true, props: true, colour: true, reports: false, radar: false } })).pgOn.stat).toContain("report points are off in Layers");
    // The reads that are not ok: no block, never an invented one; the ring unavailable says unknown.
    expect(build("owner_admin", data({ stormReports: ofKind("loading") }), state({ stormDay: "2026-12-09" })).pgOn).toBeNull();
    expect(build("owner_admin", data({ stormDays: ofKind("loading") }), state({ stormDay: "2026-12-09" })).pgOn).toBeNull();
    const noWatched = build("owner_admin", data({ watched: ofKind("unavailable") }), state({ stormDay: "2026-12-09" }));
    expect(noWatched.pgOn.watch).toBe("");
    expect(noWatched.pgOn.lines).toContainEqual({ t: "Watched addresses near this day: unknown." });
    expect(build("general_contractor", data({ watched: ofKind("denied") }), state({ stormDay: "2026-12-09" })).pgOn.lines).not.toContainEqual({ t: "Watched addresses near this day: unknown." });
  });
  it("the Kind and Size tiles keep the days the design keeps", () => {
    const days = data({ stormDays: okd({ from: "", to: "", days: [day("2026-12-09", { largestHail: 1.25 }), day("2026-10-01", { largestHail: null, wind: 0 }), day("2026-09-01", { hail: 0, wind: 2, largestHail: null }), day("2026-08-01", { hail: 0, wind: 0, tornado: 1, largestHail: null })] }) });
    const rows = (st: Partial<MapsState>) => (build("owner_admin", days, state(st)).pgDayRows as Bag[]).map((r) => r.bid.replace("pg-day-", ""));
    expect(rows({})).toEqual(["2026-12-09", "2026-10-01", "2026-09-01", "2026-08-01"]);
    expect(rows({ size: "1 in or more" })).toEqual(["2026-12-09", "2026-09-01", "2026-08-01"]);
    const hailOnly = { Hail: true, Wind: false, Tornado: false };
    expect(rows({ size: "1.75 in or more" })).toEqual(["2026-12-09", "2026-09-01", "2026-08-01"]); // the wind and tornado days stay; a hail day under 1.75 in does not count as hail
    expect(rows({ size: "1 in or more", kinds: hailOnly })).toEqual(["2026-12-09"]);
    expect(rows({ size: "1.75 in or more", kinds: hailOnly })).toEqual([]);
    expect(rows({ kinds: hailOnly })).toEqual(["2026-12-09", "2026-10-01"]);
    expect(rows({ kinds: { Hail: false, Wind: true, Tornado: false } })).toEqual(["2026-12-09", "2026-09-01"]);
    expect(rows({ kinds: { Hail: false, Wind: false, Tornado: true } })).toEqual(["2026-08-01"]);
    expect(build("owner_admin", days, state({ size: "1 in or more" })).pgSizeNote).toBe("A day whose largest hail size is unknown shows under Any size only.");
    expect(build("owner_admin", days, state({ size: "1 in or more", kinds: { Hail: false, Wind: true, Tornado: true } })).pgSizeNote).toBe("");
    expect(build("owner_admin", days, state()).pgSizeNote).toBe("");
    expect(build("owner_admin", days, state()).pgDayCount).toBe(" (4)");
  });
});

// ---- the map under the cover
describe("the KitMap box under the production map", () => {
  const sty = ["gSty", "streetSty", "roadSty", "bandSty", "hailSty", "windSty", "aerialSty"];
  for (const role of ROLES) {
    it(`${role}: shown, a label, no pins, labels, paths or handlers`, () => {
      const v = build(role, data(), state());
      expect(v.kitMapShow).toBe(true);
      expect(v.kitPaperShow).toBe(false);
      expect(v.pgMapDown).toBe(false);
      const m = v.kitMap as Bag;
      expect(m).toMatchObject({ hasTitle: false, title: "", aria: "Map", cardCls: "", dragCls: "", status: "", legend: [], office: false, maxed: true, minned: true, aerial: false });
      expect(typeof m.summary).toBe("string");
      expect(m.summary.length).toBeGreaterThan(0);
      for (const k of sty) expect(m[k], k).toBe("display:none");
      for (const k of ["pins", "labels", "dots", "leads", "bubbles", "marks", "tools", "officePos"]) expect(m[k], k).toBeUndefined();
      for (const k of Object.keys(v).filter((k) => /^kit(Map|Paper)/.test(k))) expect(typeof v[k], k).not.toBe("function");
      for (const k of ["kitMapDown", "kitMapMove", "kitMapUp", "kitMapKey", "kitMapIn", "kitMapOut", "kitMapStreet", "kitMapAerial", "kitMapCancel"]) expect(v[k], k).toBeUndefined();
      // The board draws the box with nothing in it but the design's own base.
      const html = renderToStaticMarkup(createElement("div", null, Page(v)));
      expect(html).toContain('id="kit-map"');
      expect(html).toContain('aria-label="Map"');
      expect(html).not.toContain("kit-pin");
      expect(html).not.toContain("kit-mark");
      expect(html).not.toContain("kit-bubble");
      expect(html).not.toContain("kit-lead");
      expect(html).toContain("display:none");
    });
  }
  it("the map failing turns the box off and the failure panel on; the index line says so", () => {
    for (const reason of ["device", "style", "timeout", "context"] as const) {
      const v = build("owner_admin", data(), state({ mapFailure: reason }));
      expect(v).toMatchObject({ kitMapShow: false, pgMapDown: true, pgIndexLine: "The building index is not loaded. Properties and pins still work." });
      const html = renderToStaticMarkup(createElement("div", null, Page(v)));
      expect(html).toContain("The map could not start on this device.");
      expect(html).not.toContain('id="kit-map"');
    }
    expect(build("owner_admin", data(), state()).pgIndexLine).toBe("The building index: release unknown");
    expect(build("owner_admin", data(), state({ selectedBuildingId: "b1" })).pgIndexLine).toBe("The building index: release 2025-05.");
  });
  it("full screen, locate me, the notice and the credits rows", () => {
    const v = build("owner_admin", data(), state({ fullScreen: true, me: "refused", message: "At least one kind stays on." }));
    expect(v).toMatchObject({ pgFull: true, pgMe: false, pgMeOff: true, pgMsg: "At least one kind stays on.", pgWrapCls: " is-full" });
    expect(build("owner_admin", data(), state({ me: "shown" }))).toMatchObject({ pgMe: true, pgMeOff: false });
    expect(v.pgCreditRows).toEqual([{ t: "Street credit line" }, { t: "Aerial credit, flown August 5, 2022" }]);
  });
});

// ---- idle, the watch id and directions (A41b page)
describe("idle answers, the watch id, directions and the pin overlay", () => {
  const idle = (over: Partial<MapsData> = {}) => data({ stormReports: { status: "idle" }, watched: { status: "idle" }, drawer: { status: "idle" }, ...over });
  it("before a day or a building is chosen nothing is loading, failed or drawn: no day block, no ring, no drawer", () => {
    const v = build("owner_admin", idle(), state());
    expect(v).toMatchObject({ pgOn: null, pgWatchIds: "", pgRepV: { title: "", line: "", href: "" } });
    expect(v.shp.PGPROP).toBe(false);
    expect(v.pgP).toMatchObject({ jobs: [], permits: [] });
    expect(v.pgIndexLine).toBe("The building index: release unknown");
    // A building chosen whose drawer has not come yet: its card holds no job line, and the read has not failed.
    const wait = build("owner_admin", idle({ drawer: { status: "loading" } }), state({ selectedBuildingId: "b1" }));
    expect(wait.pgP.jobs).toEqual([]);
    expect(wait.pgP.ageSrc).not.toContain("Owner on record");
  });
  it("Stop watching goes by the watch id in the drawer's answer, with no ring and no storm day", () => {
    const a = spies();
    const v = build("owner_admin", idle({ drawer: okd(drawer()) }), state({ selectedBuildingId: "b1" }), a);
    expect(v.pgP).toMatchObject({ watched: true, canWatch: true });
    v.pgUnwatch();
    expect(a.unwatch).toHaveBeenCalledWith("w1");
  });
  it("Directions gives the page the building's point and nothing else; it is inert without a point or a page action", () => {
    const a = { ...spies(), directions: vi.fn() } as MapsActions;
    build("owner_admin", data(), state({ selectedBuildingId: "b1" }), a).pgDir();
    expect(a.directions).toHaveBeenCalledWith({ lat: 43.5, lng: -96.7 });
    expect(() => build("owner_admin", data(), state({ selectedBuildingId: "b1" }), spies()).pgDir()).not.toThrow();
  });
  it("the board's pin overlay never shows", () => {
    expect(build("owner_admin", data(), state()).pgPin).toBe(false);
    expect(renderToStaticMarkup(createElement("div", null, Page(build("owner_admin", data(), state()))))).not.toContain("pg-pinlay");
  });
});

// ---- the file itself
describe("the builder's file", () => {
  const text = read("app/pages/maps/values.ts");
  it("never sets the KitMap's pins, labels, dots, leads, marks, bubbles or tools (the live page draws no .kit-pin)", () => {
    expect(text).not.toMatch(/\b(pins|labels|dots|leads|marks|bubbles|tools|officePos)\s*:/);
    const v = build("owner_admin", data({ watched: okd(ring) }), state({ stormDay: "2026-12-09", aerial: true }));
    for (const k of ["pins", "labels", "dots", "leads", "marks", "bubbles", "tools"]) expect((v.kitMap as Bag)[k], k).toBeUndefined();
  });
  it("imports nothing from app/ui/legacy, fixtures/canvas or draft/, and no I/O", () => {
    const imports = [...text.matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]!);
    expect(imports.length).toBeGreaterThan(2);
    for (const i of imports) expect(i, i).not.toMatch(/(^|\/)(legacy|draft|sample)(\/|$)|fixtures\/canvas|ui\/legacy/);
    expect(text).not.toMatch(/\bfetch\s*\(|\bwindow\b|\bdocument\b|\blocalStorage\b|\bnew Date\(\)|Date\.now\s*\(|Math\.random|\bprocess\.env/);
    expect(text).not.toMatch(/(tel|sms|mailto):/i);
  });
});
