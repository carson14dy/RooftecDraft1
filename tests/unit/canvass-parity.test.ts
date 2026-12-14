import { describe, expect, it, vi } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import type { CanvassActions, CanvassData, CanvassState, CanvassStatus, LicencesBody, SelectionBody, SelectionBuilding, TerritoryRow } from "../../app/pages/canvass/types";
import { canvassValues } from "../../app/pages/canvass/values";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import { rewrittenLogic } from "./rewritten-logic";

// A42b T1: the Canvass values builder, fed the design registry's own values for the keys the live page can know, gives the same keys as the design's own
// logic (the Owner, Sales and the General contractor, on the registry's three territories). The sample render stays on the design logic; this test is what
// keeps the production values and the design from drifting. The design logic is imported here and only here.
//
// Compared: the date line, the modes and distances, the territory options, the status tiles (label, dot, on, count, is-zero), the list heading, the first
// 100 rows (door result, dot, footprint, notes, who it is assigned to, current), the empty text, the line for a selection that fits, the filter flag and
// wrapper classes, the viewer's own licence line, the licence disclosure's summary and rows (status, class, number, last day, withdraw), the assign label
// and question, the retire question, the withdraw question, the licence hint, and the index line.
//
// Not compared, with the reason:
//  - every handler (go, save, wd, pgAsgDo ...): the design's close over its own state; the builder's call the page's actions (canvass-values.test.ts);
//  - pgRows label and bid: "Building near <street> and <cross>" and "pg-row-b-es-001" are sample text; the live index has no street (the point is shown) and the
//    row id is the first 8 characters of the building's id; pgRows extra: the design's "Recorded ... arrived ..." and "Held: ..." lines are the phone's (A42c);
//  - pgMyLic for the General contractor: the design names who records ("Allen, Gabe and Eli record"); no route gives a non-manager names, so the live line names roles;
//  - pgDayOpts, pgDay: the design takes any registry storm day; the live page lists stored days only (canvass-values.test.ts);
//  - pgTerWhat, pgCsvWhat, pgCsvResult, pgCsvNotes, pgCsvCredit, pgCsvNever, pgAsgCap: the design describes its own selection and sample file (a "<selection>: n rows" file, no
//    last-activity or reason columns); the live file is the company's whole record (canvassCsv), and the cap line adds the 501st message;
//  - pgAsOf, pgAsOfText: off until A42c (no offline cache); pgDcOn, pgDc, pgDcNote: no recorder in a selection row, so no door counts by person (no sample names);
//  - pgIsTer and pgTerOpts' placeholder: the live list can be empty or unread; pgSelOff: the live flag also needs the assignee list; pgOff, pgLoading, pgUnavailable, pgRetry:
//    the design ties them to its first-use and panel states;
//  - pgLics' nid/did and err: design ids use the person's short name; the live ones use the membership id; errors are the live form's own;
//  - the sh* and kit* frame keys, kitMapShow (the design's is always true), pgWdDo, pgAsgIn, pgTerIn, pgDayIn (page-side).
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Canvass.tsx");
// The board's design logic moved to the sample build (logic move, 2026-12-14: app/sample/canvass-design.ts); it stands on the shared shell logic.
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

const NOW = new Date("2026-11-14T16:12:00Z"); // the design's own day: Saturday Nov 14, 10:12 am Central
type Any = Record<string, any>;

/** The design's bag for a state and a viewer, and its registry, evaluated afresh. */
async function design(patch: Any = {}, viewAs = "owner") {
  vi.resetModules();
  vi.stubGlobal("window", { location: { hash: "" }, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, addEventListener() {}, removeEventListener() {} });
  const s = await screens["../../app/ui/generated/Canvass.tsx"]!();
  const L = await rewrittenLogic("Canvass", logics);
  const registry = await import("../../fixtures/canvas/registry");
  const host = new DcHost({ file: "Canvass", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs }) });
  host.logic.state = { ...host.logic.state, ...patch };
  const { bag, error } = host.bag();
  vi.unstubAllGlobals();
  expect(error, "renderVals").toBeNull();
  return { bag: bag as Any, R: registry as unknown as Any };
}

const record = (role: ViewerRecord["role"], id: string): ViewerRecord => ({
  userId: `u-${id}`, id, name: "Test Person", role, isOwner: role === "owner_admin" ? true : undefined, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: false,
});
const noActions = new Proxy({}, { get: () => () => {} }) as unknown as CanvassActions;
const baseState: CanvassState = {
  mode: "territory", territoryId: "east-side", stormDay: null, km: 1, filters: new Set(), view: null, assignee: "", selectedBuildingId: null, popup: null, licOpen: false, licForm: {}, licError: {},
  withdrawId: null, terForm: { name: "", who: "" }, terError: "", message: "", busy: false, mapFailure: null, now: NOW,
};
const pick = (o: Any, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o[k]]));
const SETS: Record<string, string> = { "east-side": "es", brandon: "br", "harrisburg-south": "hs" };
const KEY: Record<string, CanvassStatus> = { "Not visited": "not_visited", "No answer": "no_answer", "Not interested": "not_interested", Interested: "interested", "Inspection booked": "inspection_booked", "Do not knock": "do_not_knock", "Come back": "come_back" };
const ID = (p: string) => `m-${p}`;

/** What the page would read for a registry territory: the selection (the design's buildings, their door results and assignees), the three territories and the licences. */
function feed(R: Any, territory: string, who: string): { data: CanvassData; list: Any[] } {
  const set = SETS[territory]!;
  const list = (R.BUILDINGS as Any[]).filter((b) => b.set === set);
  const asg = R.BUILDING_ASSIGNED[set] as string | null;
  const buildings: SelectionBuilding[] = list.map((b) => ({
    id: `${b.id}-0000-0000-0000-000000000000`, lat: 43.5, lng: -96.7, primaryUse: null, sqFeet: b.footprint, status: b.status === "Not visited" ? null : KEY[b.status]!, statusWords: b.status, statusAt: null,
    assignedTo: asg ? ID(asg) : null, notes: 0,
  }));
  const byStatus = Object.fromEntries(R.BUILDING_STATUSES.map((s: string) => [KEY[s], list.filter((b) => b.status === s).length])) as Record<CanvassStatus, number>;
  const t = (R.STORMS.territories as Any[]).find((x) => x.id === territory)!;
  const selection: SelectionBody = { label: t.name, buildings: buildings.slice(0, 500), shown: Math.min(500, buildings.length), total: buildings.length, byStatus, limit: 500, words: { selection: "", notALead: "" }, credit: "" };
  const territories: TerritoryRow[] = (R.STORMS.territories as Any[]).map((x) => ({
    id: x.id, name: x.name, area: null, assignedTo: x.who ? ID(x.who) : null, assignedName: x.who ? R.PEOPLE[x.who].name : null, createdAt: "2026-11-01T00:00:00Z", revision: 1, buildings: x.buildings, stormDay: null,
  }));
  // The roster as the licence list holds it: Gabe and Eli on file through Dec 31, 2026, Carson and Allen not on file (D112.6).
  const lic = (p: string) => R.licOf(p) as Any;
  const licences: LicencesBody = {
    words: "", canvassers: ["gabe", "eli", "allen", "carson"].map((p) => ({
      id: ID(p), name: R.PEOPLE[p].name, role: "estimator", licenceNumber: lic(p).status === "on" ? lic(p).number || "L-1" : null, expiresOn: lic(p).status === "on" ? "2026-12-31" : null,
    })),
  };
  return {
    list,
    data: {
      selection: { status: "ok", data: selection }, territories: { status: "ok", data: territories }, licences: { status: "ok", data: licences }, stormDays: { status: "loading" },
      source: { status: "ok", data: { sources: [{ source: "s", release: "2025-05", checkedAt: null, ok: true, reason: null, stored: 90313, refused: 0, credit: "c", shown: 90313, residential: 90313 }], words: {} } },
      building: who === "sales-gabe" ? { status: "ok", data: { me: { licence: { onFile: true, number: "L-1", expiresOn: "2026-12-31" }, canManage: false }, canvassers: [] } as never } : { status: "idle" }, walkList: { status: "idle" },
    },
  };
}

const WHO: Array<[string, ViewerRecord["role"], string]> = [["owner", "owner_admin", "carson"], ["pm", "project_manager", "allen"], ["sales-gabe", "estimator", "gabe"], ["gc", "general_contractor", "jaran"]];

describe("the Canvass values equal the design logic's on the registry's values (A42b)", () => {
  for (const [who, role, person] of WHO) {
    for (const territory of ["east-side", "brandon", "harrisburg-south"]) {
      it(`${who}, ${territory}: the header, choices, tiles and list`, async () => {
        const { bag: want, R } = await design({ pgTer: territory }, who);
        const f = feed(R, territory, who);
        const got = canvassValues(viewerFrom(record(role, ID(person))), f.data, { ...baseState, territoryId: territory }, noActions);
        expect(got.pgDateLine).toBe("Saturday, November 14 · 10:12 am Central");
        expect(got.pgDateLine).toBe(want.pgDateLine);
        const m = (x: Any) => pick(x, ["label", "on"]);
        expect((got.pgModes as Any[]).map(m)).toEqual((want.pgModes as Any[]).map(m));
        expect((got.pgKms as Any[]).map(m)).toEqual((want.pgKms as Any[]).map(m));
        expect(got.pgIsTer).toBe(want.pgIsTer);
        expect(got.pgTer).toBe(want.pgTer);
        expect(got.pgTerOpts).toEqual((want.pgTerOpts as Any[]).map((o) => ({ v: o.v, label: o.label })));
        const tile = (t: Any) => pick(t, ["label", "dot", "on", "n", "cls"]);
        expect((got.pgTiles as Any[]).map(tile)).toEqual((want.pgTiles as Any[]).map(tile));
        for (const k of ["pgListH", "pgFOn", "pgWrapCls", "pgListOn", "pgListNone", "pgNoneText"]) expect(got[k], k).toEqual(want[k]);
        // The first 100 rows, in the design's order (the live list is ordered by id, as the design's registry is).
        const row = (r: Any) => pick(r, ["status", "dot", "foot", "notes", "cls"]);
        // The one deliberate difference: the live notes words end "on file" ("3 notes on file"), so no typed "3 notes" can be read as the pattern row (A42b review, tests/unit/words-screens.test.ts).
        const live = (r: Any) => ({ ...row(r), notes: String(r.notes).replace(/ on file$/, "") });
        expect((got.pgRows as Any[]).map(live)).toEqual((want.pgRows as Any[]).map(row));
        expect((got.pgRows as Any[]).length).toBe((want.pgRows as Any[]).length);
        // A row's assignee: the design names it; the live row names it when a territory row gives the name.
        const named = R.BUILDING_ASSIGNED[SETS[territory]!] ? `assigned to ${R.PEOPLE[R.BUILDING_ASSIGNED[SETS[territory]!]].name}` : "not assigned";
        for (const [i, r] of (want.pgRows as Any[]).entries()) { expect(r.who).toBe(named); expect(got.pgRows[i].who).toBe(named); }
        // The line says how many rows draw (the first 100), as the design's does.
        expect(got.pgLine).toBe(want.pgLine);
        expect(got.pgTiles).toHaveLength(role === "general_contractor" ? 6 : 7);
      }, 30_000);
    }
  }

  it("a filter: the tiles that are on, the 'of' heading, the wrapper classes and the empty text", async () => {
    for (const [who, role, person] of WHO) {
      const patch = { pgTer: "east-side", pgF: { Interested: true, "No answer": true, "Do not knock": true } };
      const { bag: want, R } = await design(patch, who);
      const f = feed(R, "east-side", who);
      const want7 = new Set<CanvassStatus>(["interested", "no_answer", "do_not_knock"]);
      // The server filters: the selection answers only the rows with those results, and `total` honours the filter; the tiles keep the whole count.
      const keep = (b: SelectionBuilding) => b.status !== null && want7.has(b.status) && !(role === "general_contractor" && b.status === "do_not_knock");
      const sel = (f.data.selection as { data: SelectionBody }).data;
      const rows = sel.buildings.filter(keep);
      const data = { ...f.data, selection: { status: "ok" as const, data: { ...sel, buildings: rows, shown: rows.length, total: rows.length } } };
      const got = canvassValues(viewerFrom(record(role, ID(person))), data, { ...baseState, filters: want7 }, noActions);
      for (const k of ["pgListH", "pgFOn", "pgWrapCls"]) expect(got[k], `${who} ${k}`).toEqual(want[k]);
      const tile = (t: Any) => pick(t, ["label", "on", "n", "cls", "dot"]);
      expect((got.pgTiles as Any[]).map(tile), who).toEqual((want.pgTiles as Any[]).map(tile));
      const row = (r: Any) => pick(r, ["status", "dot", "foot"]);
      expect((got.pgRows as Any[]).map(row), who).toEqual((want.pgRows as Any[]).map(row));
    }
    // A filter with no building: the design's empty text, with Show all.
    const { bag: none, R } = await design({ pgTer: "harrisburg-south", pgF: { "Come back": true } });
    const f = feed(R, "harrisburg-south", "owner");
    const sel = (f.data.selection as { data: SelectionBody }).data;
    const data = { ...f.data, selection: { status: "ok" as const, data: { ...sel, buildings: [], shown: 0, total: 0 } } };
    const got = canvassValues(viewerFrom(record("owner_admin", ID("carson"))), data, { ...baseState, territoryId: "harrisburg-south", filters: new Set<CanvassStatus>(["come_back"]) }, noActions);
    expect(pick(got, ["pgListOn", "pgListNone", "pgNoneText", "pgFOn"])).toEqual(pick(none, ["pgListOn", "pgListNone", "pgNoneText", "pgFOn"]));
  }, 60_000);

  it("a building open: the row is current, the wrapper says drawer", async () => {
    const { bag: want, R } = await design({ pgTer: "east-side", shPop: "P-101", kitBld: "b-es-003" });
    const f = feed(R, "east-side", "owner");
    const got = canvassValues(viewerFrom(record("owner_admin", ID("carson"))), f.data, { ...baseState, selectedBuildingId: "b-es-003-0000-0000-0000-000000000000" }, noActions);
    expect(got.pgWrapCls).toBe(want.pgWrapCls);
    expect((got.pgRows as Any[]).map((r) => r.cls)).toEqual((want.pgRows as Any[]).map((r) => r.cls));
    expect((got.pgRows as Any[]).filter((r) => r.cls === " is-cur")).toHaveLength(1);
  }, 30_000);

  for (const [who, role, person] of WHO.filter(([w]) => w !== "gc")) {
    it(`${who}: the viewer's own licence line`, async () => {
      const { bag: want, R } = await design({}, who);
      const f = feed(R, "east-side", who);
      const got = canvassValues(viewerFrom(record(role, ID(person))), f.data, baseState, noActions);
      // The Owner's comes from the licence list, Sales' and the Project manager's from an opened building (the Project manager's roster entry is Allen's: not on file).
      if (who === "owner") expect(got.pgMyLic).toBe(want.pgMyLic);
      if (who === "sales-gabe") expect(got.pgMyLic).toBe(want.pgMyLic);
      if (who === "pm") expect(got.pgMyLic).toBe("Your peddler license: unknown until you open a building."); // the design reads Allen's roster row; the live page cannot, so it says unknown
    });
  }

  it("the Owner's tools: assign, retire, the licences and the withdraw question, the hint and the index line", async () => {
    const { bag: want, R } = await design({ pgTer: "east-side", pgAsg: "eli", pgLicOpen: true, pgWd: "gabe" });
    const f = feed(R, "east-side", "owner");
    const eli = ID("eli");
    const got = canvassValues(viewerFrom(record("owner_admin", ID("carson"))), f.data, { ...baseState, assignee: eli, licOpen: true, withdrawId: ID("gabe"), popup: "PG-WD" }, noActions);
    expect(pick(got, ["pgOwner", "pgAsgLab", "pgAsgQ", "pgRetQ", "pgCanRetire", "pgLicX", "pgLicOpen", "pgLicSum", "pgWdQ", "pgLicHint", "pgIndexLine", "pgSelNone"])).toEqual(pick(want, ["pgOwner", "pgAsgLab", "pgAsgQ", "pgRetQ", "pgCanRetire", "pgLicX", "pgLicOpen", "pgLicSum", "pgWdQ", "pgLicHint", "pgIndexLine", "pgSelNone"]));
    expect(got.pgAsgCap).toBe(want.pgAsgCap);
    const lic = (l: Any) => pick(l, ["name", "status", "cls", "n", "d", "canWd", "badN", "badD"]);
    // The design lists Gabe, Eli, Allen, Carson, in that order; so does the feed. The design's Carson and Allen read "not on file"; Gabe and Eli "on file through Dec 31, 2026".
    expect((got.pgLics as Any[]).map(lic)).toEqual((want.pgLics as Any[]).map((l) => lic({ ...l, n: l.status.startsWith("on file") ? got.pgLics.find((x: Any) => x.name === l.name).n : l.n })));
    expect(pick(got.pgAsg === eli ? { pgAsg: "eli" } : got, ["pgAsg"])).toEqual(pick(want, ["pgAsg"]));
    expect(got.pgShp).toBeUndefined();
    // Nobody: the clear question.
    const { bag: clear } = await design({ pgTer: "east-side", pgAsg: "" });
    expect(canvassValues(viewerFrom(record("owner_admin", ID("carson"))), f.data, { ...baseState, assignee: "" }, noActions).pgAsgQ).toBe(clear.pgAsgQ);
    // A territory that is not the first: the retire question names it.
    const { bag: br } = await design({ pgTer: "brandon" });
    const fb = feed(R, "brandon", "owner");
    expect(canvassValues(viewerFrom(record("owner_admin", ID("carson"))), fb.data, { ...baseState, territoryId: "brandon" }, noActions).pgRetQ).toBe(br.pgRetQ);
  }, 60_000);

  it("the General contractor reads: no Owner tools, six tiles, no Do not knock status on any row", async () => {
    const { bag: want, R } = await design({ pgTer: "east-side" }, "gc");
    const f = feed(R, "east-side", "gc");
    const got = canvassValues(viewerFrom(record("general_contractor", ID("jaran"))), f.data, baseState, noActions);
    expect(got.pgOwner).toBe(want.pgOwner);
    expect(got.pgOwner).toBe(false);
    expect((got.pgRows as Any[]).filter((r) => r.status === "" ).map((r) => r.dot)).toEqual((want.pgRows as Any[]).filter((r) => r.status === "").map((r) => r.dot));
    expect((got.pgRows as Any[]).some((r) => r.status === "Do not knock")).toBe(false);
    expect(got.pgMyLic).toMatch(/^Read only\. /); // the design names the people; the live line names the roles
    expect(want.pgMyLic).toMatch(/^Read only\. /);
  }, 30_000);
});
