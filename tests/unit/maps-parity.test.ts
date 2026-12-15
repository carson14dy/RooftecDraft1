import { describe, expect, it, vi } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import type { DrawerBody, MapsActions, MapsData, MapsProperty, MapsState, PipelineRowLite, StormDayRow, StormReportRow, WatchedRing } from "../../app/pages/maps/types";
import { lineText, mapsValues } from "../../app/pages/maps/values";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";

// A41b T5: the Maps values builder, fed the design registry's own values for the keys the live page can know, gives the same keys as the design's
// own logic (the Owner and Sales; a fresh walk, then a storm day, a search, a selected property, a report). The sample render stays on the design
// logic; this test is what keeps the production values and the design from drifting. The design logic is imported here and only here.
//
// Compared: the date line and "As of" stamp, the tabs, the tiles, the Properties cards (address, draft, watched, selected, open count, the order
// with watched first, and the step of an open job whose address is on the list), the search results, the Storms day rows after the Kind, Period and
// Size tiles, the size note, the empty text, the chosen day's label, lines, key and button, the report popover, the Layers rows, the wrapper classes
// and the property panel's address, step, source, draft flag and permit rows (tag, description, contractor line, change-tag right).
//
// Not compared, with the reason:
//  - every handler (pick, go, tog, pgQIn, pgNewLead ...): the design's close over its own state; the builder's call the page's actions (maps-values.test.ts);
//  - ids, bids of cards, hrefs, openLabel, openAria, aria: the design's are P-numbers and its own design file addresses; the live page links /projects and /properties;
//  - the step and stepName of a card with no open job, and its id: the design names a closed job's last step, but /api/pipeline lists open jobs only, so the
//    live card reads "unknown" (never guessed). An address "No address yet (...)" is the design's sample words for a pin with no address: the live row has none
//    and reads "Address unknown";
//  - pgRes kind, pgDayRows' second row line: the design's sample wording ("City address match: shown, not stored"; "1.75 in" with no "reported");
//  - pgOn.stat, pgOn.watch, pgOn.select: sample sentences that name P-numbers and the 3 km, or a Canvass link (off in A41b);
//  - pgP.who (no member names reach the page), pgP.jobs, pgP.secs, pgP.work/measure/quote/href (sample job lines and design file addresses; the live ones
//    come from the drawer's jobs), pgP.watched/watchLine/canWatch (the drawer's watched spot and the ring's id), pgP.age/ageSrc (the server's own words),
//    pgP.permits[].meta/review (the design's sample provenance), pgP.credit;
//  - pgLayers "Canvass status colors" (no source in A41b: not listed), pgNoCol (off), pgAsOf (off: no offline cache), pgUnavailable (the design sets false),
//    pgMapDown and kitMapShow (the design ties them to its panel states), pgFresh, pgCreditRows, pgIndexLine (the server's words), pgDir, pgCitySite, pgUnwatch (page-side);
//  - the sh* and kit* frame keys, pgWx's chip (the settings chip comes from the office layout), pgPinTap (the page that owns the map supplies it).
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Maps.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/Maps.logic.ts");

const NOW = new Date("2026-11-14T16:12:00Z"); // the design's own day: Saturday Nov 14, 10:12 am Central

type Any = Record<string, any>;

/** The design's bag for a state and a viewer, and its registry, evaluated afresh. */
async function design(patch: Any = {}, viewAs = "owner") {
  vi.resetModules();
  vi.stubGlobal("window", { location: { hash: "" }, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, addEventListener() {}, removeEventListener() {} });
  const s = await screens["../../app/ui/generated/Maps.tsx"]!();
  const l = await logics["../../app/ui/legacy/Maps.logic.ts"]!();
  const registry = await import("../../fixtures/canvas/registry");
  const host = new DcHost({ file: "Maps", Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs }) });
  host.logic.state = { ...host.logic.state, ...patch };
  const { bag, error } = host.bag();
  vi.unstubAllGlobals();
  expect(error, "renderVals").toBeNull();
  return { bag: bag as Any, R: registry as unknown as Any };
}

const record = (role: ViewerRecord["role"]): ViewerRecord => ({
  userId: "u1", id: "m1", name: "Test Person", role, isOwner: role === "owner_admin" ? true : undefined, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: false,
});

const noActions = new Proxy({}, { get: () => () => {} }) as unknown as MapsActions;
const baseState: MapsState = {
  tab: "props", query: "", selectedPropertyId: null, selectedBuildingId: null, stormDay: null, kinds: { Hail: true, Wind: true, Tornado: true }, period: "12 months", size: "Any size",
  layers: { dots: true, props: true, colour: true, reports: true, radar: true }, reportId: null, fullScreen: false, me: "unasked", popup: null, tagOpen: false, message: "",
  listOpen: false, mapFailure: null, aerial: false, now: NOW,
};
const owner = () => viewerFrom(record("owner_admin"));
const noAddress = (a: string) => /^No address yet/.test(a);
const isOpen = (c: Any) => c.open === "1 open job";
const pick = (o: Any, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o[k]]));

/** What the page would read for the registry's own saved properties, their open jobs, storm days and reports. */
function feed(R: Any, d0: Any) {
  const cards = d0.pgCards as Any[];
  const properties: MapsProperty[] = cards.map((c, i) => ({
    id: `prop-${i + 1}`, address_line: noAddress(c.addr) ? null : c.addr, unit: null, city: null, state: "SD", postal_code: null, lat: 43.5, lng: -96.7,
    location_source: c.draft ? "manual_pin" : "city_locator", location_label: null, city_source_id: null, city_source_at: null, revision: 1, open_projects: isOpen(c) ? 1 : 0,
  }));
  const rows: PipelineRowLite[] = cards.flatMap((c, i) => (isOpen(c) && properties[i]!.address_line ? [{ id: `job-${i + 1}`, jobNumber: c.id, address: properties[i]!.address_line, unit: null, city: null, step: c.step, accountableUserId: null }] : []));
  const days: StormDayRow[] = R.STORMS.days.map((d: Any) => ({
    day: d.date, hail: d.hail, wind: d.wind, tornado: d.tornado, largestHail: /unknown/.test(d.largest) ? null : parseFloat(d.largest), radarValidAt: null, radarMaxMm: /^no /.test(d.radar) ? null : 12,
  }));
  const reports: StormReportRow[] = R.MAP_REPORTS.map((r: Any, i: number) => ({
    id: r.id, source: "spc_daily", kind: "hail", occurredAt: ["2026-11-13T22:52:00Z", "2026-11-13T22:31:00Z", "2026-11-13T23:05:00Z"][i]!, magnitude: /not given/.test(r.size) ? null : parseFloat(r.size), unit: "in", fScale: null,
    lat: 43.5, lon: -96.7, endLat: null, endLon: null, place: r.place.split(", ")[0], county: r.place.split(", ")[1] ?? null, state: "SD", office: null, preliminary: r.note === "early report", stormDay: r.day,
  }));
  const idOf = (job: string) => properties[cards.findIndex((c) => c.id === job)]!.id;
  const ring: WatchedRing = {
    day: "2026-11-13", km: 3, minHailInches: null, unknownSize: [],
    addresses: ["P-1029", "P-1024"].map((job, i) => ({ watchedId: `w${i}`, propertyId: idOf(job), addressLine: "x", city: null, reports: 1, unknownSizeReports: 0, largestInches: 1.25, nearestKm: 1 })),
  };
  return { properties, rows, days, reports, ring, idOf };
}

function data(f: ReturnType<typeof feed>, over: Partial<MapsData> = {}): MapsData {
  return {
    properties: { status: "ok", data: f.properties }, stormDays: { status: "ok", data: { from: "2025-11-14", to: "2026-11-14", days: f.days } },
    stormReports: { status: "ok", data: { evidence: "reported", from: "2026-11-13", to: "2026-11-13", reports: f.reports, truncated: false, credit: "" } },
    stormSources: { status: "loading" }, credits: { status: "loading" }, layers: { status: "loading" }, watched: { status: "ok", data: f.ring }, drawer: { status: "loading" },
    pipeline: { status: "ok", data: { rows: f.rows, today: "2026-11-14" } }, ...over,
  };
}

describe("the Maps values equal the design logic's on the registry's values (A41b)", () => {
  for (const [who, role] of [["owner", "owner_admin"], ["sales-gabe", "estimator"]] as const) {
    it(`${who}: the header, tabs and Properties list`, async () => {
      const { bag: want, R } = await design({}, who);
      const f = feed(R, want);
      const got = mapsValues(viewerFrom(record(role)), data(f), baseState, noActions);
      for (const k of ["pgDateLine", "pgAsOfText", "pgTabP", "pgTabS", "pgTabPi", "pgTabSi", "pgHideP", "pgHideS", "pgFull", "pgMe", "pgMeOff", "pgMsg", "pgQ", "pgCount", "pgReady", "pgFirst", "pgLoading", "pgWrapCls", "pgNoRes", "pgHasRes", "pgSearchDown", "pgSEmptyT", "pgSLoading", "pgSDown"]) {
        expect(got[k], k).toEqual(want[k]);
      }
      expect(got.pgDateLine).toBe("Saturday, November 14 · 10:12 am Central");
      expect(got.pgAsOfText).toBe("As of 10:12 am");
      // New lead is on for lead.create and hands off to the New lead form (2026-12-10); no pin is placed here: the design's own pgPinP and pgPin are not compared.
      expect(got.pgCanLead).toBe(true);
      expect(got.pgFirstT).toBe(got.pgCanLead ? "No properties yet. New lead adds the first one." : "No properties yet.");
      const card = (c: Any) => ({ addr: noAddress(c.addr) ? "Address unknown" : c.addr, draft: c.draft, watch: c.watch, sel: c.sel, cls: c.cls, open: c.open });
      expect(got.pgCards.map(card)).toEqual(want.pgCards.map(card));
      // The step of a card whose job is open and whose address is on the list is the design's own.
      const both = want.pgCards.map((c: Any, i: number) => [c, got.pgCards[i]] as [Any, Any]);
      const withStep = both.filter(([c]: [Any, Any]) => isOpen(c) && !noAddress(c.addr));
      expect(withStep.length).toBeGreaterThan(5);
      for (const [c, g] of withStep) expect(pick(g, ["id", "step", "stepName"]), c.addr).toEqual(pick(c, ["id", "step", "stepName"]));
      // Every other card reads unknown, never a guessed step.
      for (const [c, g] of both.filter(([c]: [Any, Any]) => !isOpen(c) || noAddress(c.addr))) { expect(g.stepName, c.id).toBe("unknown"); expect(g.step).toBe("none"); }
      expect(got.pgSEmpty).toBe(false);
    }, 30_000);
  }

  it("a selected card, the property panel's own lines, and the search", async () => {
    const { bag: want, R } = await design({});
    const f = feed(R, want);
    const sel = f.idOf("P-1041");
    const g = mapsValues(owner(), data(f), { ...baseState, selectedPropertyId: sel }, noActions);
    const w = (await design({ pgSel: "P-1041", shPop: "PG-PROP" })).bag;
    expect(g.pgCards.map((c: Any) => [c.sel, c.cls])).toEqual(w.pgCards.map((c: Any) => [c.sel, c.cls]));
    expect(g.pgCards.filter((c: Any) => c.sel === "true")).toHaveLength(1);
    expect(pick(g.pgP, ["addr", "draft", "stepName", "source"])).toEqual(pick(w.pgP, ["addr", "draft", "stepName", "source"]));
    expect(g.pgP.who).toBe("unknown");
    // A draft pin: the draft flag and the source line.
    const wd = (await design({ pgSel: "P-1046", shPop: "PG-PROP" })).bag.pgP;
    const gd = mapsValues(owner(), data(f), { ...baseState, selectedPropertyId: f.idOf("P-1046") }, noActions).pgP;
    expect(pick(gd, ["draft", "source"])).toEqual(pick(wd, ["draft", "source"]));

    for (const q of ["s", "ave", "st", "e ", "willow", "p-1041", "zzz", "a"]) {
      const wq = (await design({ pgQ: q })).bag;
      const gq = mapsValues(owner(), data(f), { ...baseState, query: q }, noActions);
      expect(gq.pgHasRes, q).toBe(wq.pgHasRes);
      expect(gq.pgNoRes, q).toBe(wq.pgNoRes);
      // The design's first five matches by address or P-number, less its sample "No address yet" pins; the live ones step only where the job is open.
      expect(gq.pgRes.map((r: Any) => r.addr).filter((a: string) => a !== "Address unknown"), q).toEqual(wq.pgRes.map((r: Any) => r.addr).filter((a: string) => !noAddress(a)));
      for (const r of wq.pgRes as Any[]) {
        const mine = gq.pgRes.find((x: Any) => x.addr === r.addr), card = want.pgCards.find((c: Any) => c.addr === r.addr);
        if (mine && card && isOpen(card)) expect(mine.step, `${q} ${r.addr}`).toBe(r.step);
      }
    }
  }, 60_000);

  it("the Storms tab: tiles, day rows, the size note and the empty text, for several filters", async () => {
    const cases: Array<[string, Any, Partial<MapsState>]> = [
      ["fresh", {}, {}],
      ["30 days", { pgPer: "30 days" }, { period: "30 days" }],
      ["1 in or more", { pgSize: "1 in or more" }, { size: "1 in or more" }],
      ["1.75 in or more", { pgSize: "1.75 in or more" }, { size: "1.75 in or more" }],
      ["wind only", { pgKinds: { Hail: false, Wind: true, Tornado: false } }, { kinds: { Hail: false, Wind: true, Tornado: false } }],
      ["tornado only", { pgKinds: { Hail: false, Wind: false, Tornado: true } }, { kinds: { Hail: false, Wind: false, Tornado: true } }],
      ["storms tab, day on", { pgTab: "storms", pgDay: "2026-08-28" }, { tab: "storms", stormDay: "2026-08-28" }],
    ];
    for (const [name, dsg, st] of cases) {
      const { bag: want, R } = await design(dsg);
      const f = feed(R, (await design({})).bag);
      // The server answers the period (its own `from`); the tiles filter the kinds and sizes.
      const inPeriod = f.days.filter((d) => name !== "30 days" || d.day === "2026-11-13");
      const got = mapsValues(owner(), data(f, { stormDays: { status: "ok", data: { from: "x", to: "y", days: inPeriod } } }), { ...baseState, ...st }, noActions);
      expect(got.pgDayRows.map((r: Any) => [r.title, r.on, r.act, r.bid]), name).toEqual(want.pgDayRows.map((r: Any) => [r.title, r.on, r.act, r.bid]));
      // A day's line is the design's, except its second sample row, whose largest size has no "reported".
      for (const [i, r] of (want.pgDayRows as Any[]).entries()) if (!/^Storm day Fri Aug 28/.test(r.title)) expect(lineText(got.pgDayRows[i].line), `${name} ${r.title}`).toBe(r.line);
      for (const k of ["pgDayCount", "pgSReady", "pgSEmpty", "pgSEmptyT", "pgSizeNote", "pgTabP", "pgTabS", "pgHideP", "pgHideS"]) expect(got[k], `${name} ${k}`).toEqual(want[k]);
      for (const k of ["pgKindT", "pgPerT", "pgSizeT"]) expect(got[k].map((t: Any) => [t.label, t.on]), `${name} ${k}`).toEqual(want[k].map((t: Any) => [t.label, t.on]));
    }
  }, 60_000);

  it("a storm day on the map: its block, the ring, the report popover and the Layers rows", async () => {
    const { bag: want, R } = await design({ pgTab: "storms", pgDay: "2026-11-13" });
    const f = feed(R, want);
    const got = mapsValues(owner(), data(f), { ...baseState, tab: "storms", stormDay: "2026-11-13" }, noActions);
    expect(pick(got.pgOn, ["label", "lines", "key", "watchBtn"])).toEqual(pick(want.pgOn, ["label", "lines", "key", "watchBtn"]));
    expect(got.pgOn.watch).toBe("2 watched past-customer addresses lie within 3 km of a hail report.");
    expect(got.pgOn.stat).toContain("3 reports shown as points");
    expect(got.pgOn.select).toBe("");
    expect(got.pgWrapCls).toBe(want.pgWrapCls);
    expect(got.pgWx).toBe(want.pgWx); // WX-1 is set in the design's registry: no chip
    // Watched properties come first on Properties, and the data-watch ids are property ids.
    expect(got.pgCards.map((c: Any) => c.addr)).toEqual(want.pgCards.map((c: Any) => (noAddress(c.addr) ? "Address unknown" : c.addr)));
    expect(got.pgCards.map((c: Any) => c.watch)).toEqual(want.pgCards.map((c: Any) => c.watch));
    expect(got.pgWatchIds.split(" ").sort()).toEqual(["P-1029", "P-1024"].map(f.idOf).sort());
    // The three hail reports: one popover each.
    for (const r of R.MAP_REPORTS as Any[]) {
      const w = (await design({ pgDay: "2026-11-13", pgRep: r.id })).bag.pgRepV;
      const g = mapsValues(owner(), data(f), { ...baseState, stormDay: "2026-11-13", reportId: r.id }, noActions).pgRepV;
      expect(pick(g, ["title", "line"]), r.id).toEqual(pick(w, ["title", "line"]));
    }
    // The Layers rows: the design's five less the colour row (no source in A41b) and the Building dots row (MapView's own menu holds it), with no day, with one, and with two switched off.
    const shape = (l: Any) => [l.label, l.on, l.off, !!l.dis, l.why];
    for (const [dsg, st, layers] of [
      [{}, null, baseState.layers],
      [{ pgDay: "2026-11-13" }, "2026-11-13", baseState.layers],
      [{ pgDay: "2026-11-13", pgLay: { dots: false, props: true, colour: true, reports: false, radar: true } }, "2026-11-13", { dots: false, props: true, colour: true, reports: false, radar: true }],
    ] as const) {
      const w = (await design(dsg)).bag.pgLayers as Any[];
      const g = mapsValues(owner(), data(f), { ...baseState, stormDay: st, layers }, noActions).pgLayers as Any[];
      expect(g.map(shape)).toEqual(w.filter((l) => l.label !== "Canvass status colors" && l.label !== "Building dots").map(shape));
    }
    // Full screen, with the day on the map (pin mode is off on /maps).
    const w2 = (await design({ pgDay: "2026-11-13", pgFull: true })).bag;
    const g2 = mapsValues(owner(), data(f), { ...baseState, stormDay: "2026-11-13", fullScreen: true }, noActions);
    expect(pick(g2, ["pgWrapCls", "pgFull", "pgPin", "pgPinP"])).toEqual(pick(w2, ["pgWrapCls", "pgFull", "pgPin", "pgPinP"]));
  }, 60_000);

  it("the property panel's History: permit rows and the tag menu, for the Owner and for Sales", async () => {
    for (const [who, role, isOwner] of [["owner", "owner_admin", true], ["sales-gabe", "estimator", false]] as const) {
      const { bag: probe, R } = await design({}, who);
      const f = feed(R, probe);
      // A saved property that has a stored City permit in the registry.
      const rows = (R.CITY_DATA.rows as Any[]).filter((r) => probe.pgCards.some((c: Any) => c.id === r.job));
      expect(rows.length).toBeGreaterThan(0);
      const first = rows[0]!, job = first.job as string, idx = probe.pgCards.findIndex((c: Any) => c.id === job);
      const wantP = (await design({ pgSel: job, shPop: "PG-PROP", pgTagOpen: true }, who)).bag;
      expect(wantP.pgP.permits.length).toBeGreaterThan(0);
      const permit = { record: "City permit record", descriptionQuoted: null, description: first.desc, tag: "Roof", flags: [], datesRoof: true, ...(isOwner ? { contractorName: R.COMPANY.legalName } : {}) };
      const drawer = {
        building: { id: "b1", release: null }, properties: [{ id: f.properties[idx]!.id, addressLine: f.properties[idx]!.address_line, match: "linked", matchWords: "City address match", openProjects: 1, pinDistanceM: null, pinDistanceWords: "" }],
        jobs: [], watched: null, storm: null, pinDistance: "", actions: isOwner ? [{ id: "change_tag", label: "Change tag" }, { id: "open_city_site", label: "Open on the City’s site" }] : [],
        history: { state: "permits", message: null, address: "x", permits: [permit], flaggedOutsideExtent: 0, label: "inferred", words: "", roofAge: null, roofAgeLine: "Roof age (inferred): unknown" },
      } as unknown as DrawerBody;
      const got = mapsValues(viewerFrom(record(role)), data(f, { drawer: { status: "ok", data: drawer } }), { ...baseState, selectedBuildingId: "b1", tagOpen: true }, noActions);
      const row = (r: Any) => pick(r, ["tag", "desc", "contractor", "canTag"]);
      expect(got.pgP.permits.map(row), who).toEqual(wantP.pgP.permits.map(row));
      expect(pick(got, ["pgTagOpen", "pgTagX"]), who).toEqual(pick(wantP, ["pgTagOpen", "pgTagX"]));
      expect(got.pgTags.map((t: Any) => [t.label, t.on]), who).toEqual(isOwner ? wantP.pgTags.map((t: Any) => [t.label, t.on]) : []);
      expect(pick(got.pgP, ["addr", "draft"]), who).toEqual(pick(wantP.pgP, ["addr", "draft"])); // (this job is closed: its step reads unknown, as the cards do)
      expect(got.pgP.noPermit, who).toBe(wantP.pgP.noPermit);
    }
  }, 60_000);
});
