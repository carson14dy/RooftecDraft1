import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { directionsLinks } from "@rooftec/domain";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { hideUnder, trackBox } from "../../app/pages/maps/MapHost";
import { HOST_CSS } from "../../app/pages/maps/MapHost";
import { buildingFocus, directionsUrl, pageCss } from "../../app/pages/maps/MapsPage";
import type { DrawerBody, MapsActions, MapsData, MapsState, StormDayRow, StormReportRow } from "../../app/pages/maps/types";
import { mapsValues, shownReports } from "../../app/pages/maps/values";
import { PageAfter } from "../../app/ui/generated/_pages/Maps";

// A41b review round 1 (2026-12-10): the page's own rules: one set of storm reports for the count and the map, the neutral directions link, the two buttons
// the board has no switch for, the map box followed when the board draws it again, and the centre of a #building link.
const owner = viewerFrom({ userId: "u1", id: "m1", name: "T", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1, teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: false } as ViewerRecord);
const noop = new Proxy({}, { get: () => () => {} }) as unknown as MapsActions;
const okd = <T,>(data: T) => ({ status: "ok", data }) as const;
const day = (d: string, over: Partial<StormDayRow> = {}): StormDayRow => ({ day: d, hail: 2, wind: 1, tornado: 1, largestHail: 1.25, radarValidAt: null, radarMaxMm: 12, ...over });
const rep = (id: string, over: Partial<StormReportRow> = {}): StormReportRow => ({ id, source: "spc_daily", kind: "hail", occurredAt: "2026-12-09T22:52:00Z", magnitude: 1.25, unit: "in", fScale: null, lat: 43.5, lon: -96.7, endLat: null, endLon: null, place: null, county: null, state: "SD", office: null, preliminary: false, stormDay: "2026-12-09", ...over });
const state = (over: Partial<MapsState> = {}): MapsState => ({
  tab: "storms", query: "", selectedPropertyId: null, selectedBuildingId: null, stormDay: "2026-12-09", kinds: { Hail: true, Wind: true, Tornado: true }, period: "12 months", size: "Any size",
  layers: { dots: true, props: true, colour: false, reports: true, radar: true }, reportId: null, fullScreen: false, me: "unasked", popup: null, tagOpen: false, message: "", listOpen: false, mapFailure: null, aerial: false, now: new Date("2026-12-10T16:12:00Z"), ...over,
});
const drawer = (over: Partial<DrawerBody> = {}): DrawerBody => ({
  building: { id: "b1", source: "s", sourceId: "1", buildId: null, occupancy: null, primaryUse: null, secondaryUse: null, residential: true, sqFeet: 1800, validation: null, imageDate: null, productionDate: null, release: "2025-05", goneAt: null, lat: 43.51, lng: -96.71, words: { use: "", classCheck: "", size: "" }, credit: "" },
  properties: [{ id: "prop-1", addressLine: "101 Example Ave", match: "linked", matchWords: "", openProjects: 1, pinDistanceM: null, pinDistanceWords: "unknown" }],
  pinDistance: "unknown", watched: null, jobs: [{ id: "job-1", jobNumber: "J-1", status: "quote", workType: "reroof", address: "101 Example Ave" }],
  history: { state: "permits", message: null, address: "101", flaggedOutsideExtent: 0, label: "inferred", words: "", roofAge: null, roofAgeLine: "Roof age", cityDataAsOfText: "", credit: "", permits: [{ record: "City permit record", descriptionQuoted: "“x”", description: "x", flags: [], datesRoof: true, tag: "Roof", contractorName: "A" }] },
  storm: null, actions: [{ id: "change_tag", label: "Change tag" }, { id: "open_city_site", label: "Open on the City’s site" }], ...over,
} as DrawerBody);
const data = (over: Partial<MapsData> = {}): MapsData => ({
  properties: okd([]), stormDays: okd({ from: "", to: "", days: [day("2026-12-09"), day("2026-12-01", { largestHail: 0.75 })] }),
  stormReports: okd({ evidence: "reported", from: "", to: "", truncated: false, credit: "", reports: [rep("h1"), rep("h2"), rep("w1", { kind: "wind", magnitude: 60, unit: "mph" }), rep("t1", { kind: "tornado", fScale: "EF1" }), rep("other", { stormDay: "2026-12-01" })] }),
  stormSources: { status: "loading" }, credits: { status: "loading" }, layers: { status: "loading" }, watched: okd({ day: "2026-12-09", km: 3, minHailInches: null, addresses: [], unknownSize: [] }), drawer: { status: "idle" }, pipeline: { status: "loading" }, ...over,
});
const counted = (st: MapsState) => /(\d+) reports? shown as points/.exec(String(mapsValues(owner, data(), st, noop).pgOn?.stat))?.[1];

describe("the map gets exactly the reports the board counts", () => {
  const cases: Array<[string, Partial<MapsState>, string[]]> = [
    ["every kind, any size", {}, ["h1", "h2", "w1", "t1"]],
    ["hail off", { kinds: { Hail: false, Wind: true, Tornado: true } }, ["w1", "t1"]],
    ["wind only", { kinds: { Hail: false, Wind: true, Tornado: false } }, ["w1"]],
    ["hail 1.75 in or more (the day's largest hail is 1.25): the hail reports go, wind and tornado stay", { size: "1.75 in or more" }, ["w1", "t1"]],
    ["hail 1 in or more", { size: "1 in or more" }, ["h1", "h2", "w1", "t1"]],
  ];
  for (const [name, over, ids] of cases) {
    it(name, () => {
      const st = state(over);
      const got = shownReports(data(), st).map((r) => r.id);
      expect(got).toEqual(ids);
      expect(counted(st)).toBe(String(ids.length));
    });
  }
  it("no day, or a day the tiles drop, or reads not ok: nothing on the map", () => {
    expect(shownReports(data(), state({ stormDay: null }))).toEqual([]);
    expect(shownReports(data({ stormReports: { status: "loading" } }), state())).toEqual([]);
    expect(shownReports(data(), state({ kinds: { Hail: false, Wind: false, Tornado: true }, stormDay: "2026-12-01" }))).toEqual([]);
  });
  it("the page passes that set to the map, and no other", () => {
    const text = readFileSync(new URL("../../app/pages/maps/MapsPage.tsx", import.meta.url), "utf8");
    expect(text).toMatch(/const reports = shownReports\(data, st\)/);
    expect(text).not.toMatch(/stormReports\.data\.reports/);
  });
});

describe("directions", () => {
  it("is the domain's neutral link (its rounding), Apple Maps on an Apple device, and the page holds no maps address of its own", () => {
    const at = { lat: 43.54612345678, lng: -96.7312345678 };
    expect(directionsUrl(at, false)).toBe(directionsLinks(at.lat, at.lng).google);
    expect(directionsUrl(at, true)).toBe(directionsLinks(at.lat, at.lng).apple);
    expect(directionsUrl(at, false)).toContain("43.546123,-96.731235");
    expect(readFileSync(new URL("../../app/pages/maps/MapsPage.tsx", import.meta.url), "utf8")).not.toMatch(/https?:\/\//);
  });
});

describe("the two buttons the board has no switch for are hidden by the page's rule", () => {
  const board = (over: Partial<MapsData>) => renderToStaticMarkup(createElement("div", null, PageAfter(mapsValues(owner, data(over), state({ selectedBuildingId: "b1" }), { ...noop, directions: () => {} } as MapsActions))));
  it("the City button is the one right after Change tag, and the Directions button is the one after the job links", () => {
    const html = board({ drawer: okd(drawer()) });
    expect(html).toMatch(/<button[^>]*aria-controls="pg-tags"[^>]*>Change tag<\/button><button[^>]*>Open on the City’s site<\/button>/);
    expect(html).toMatch(/<a class="sv-btn sv-pri[^"]*"[^>]*>[^<]*<span[^>]*>[^<]*<\/span><\/a>(<a[^>]*>[^<]*<\/a>)*<button[^>]*>Directions<\/button>/);
    expect(html.match(/<button[^>]*>Directions<\/button>/g)).toHaveLength(1);
  });
  it("the rule names both, and the Directions rule is there only when there is no point", () => {
    expect(pageCss(true)).toContain('button[aria-controls="pg-tags"]+button{display:none}');
    expect(pageCss(true)).not.toContain("a.sv-pri~button");
    expect(pageCss(false)).toContain("#pg-prop .kit-row>a.sv-pri~button{display:none}");
  });
  it("the page's and the host's style rules reach only the page's own elements, and the sheets are elements, so they leave with the page", () => {
    for (const css of [pageCss(true), pageCss(false)]) {
      for (const rule of css.split("}").filter(Boolean)) expect(rule.startsWith("#pg-prop "), rule).toBe(true);
    }
    for (const rule of HOST_CSS.split("}").map((r) => r.trim()).filter(Boolean)) expect(rule.split("{")[0]!.split(",").every((sel) => sel.trim().startsWith(".pg-maphost")), rule).toBe(true);
  });
  it("the values say whether there is a point to open", () => {
    const has = (d: MapsData, st: MapsState) => mapsValues(owner, d, st, { ...noop, directions: () => {} } as MapsActions).pgP.hasPoint;
    expect(has(data({ drawer: okd(drawer()) }), state({ selectedBuildingId: "b1" }))).toBe(true);
    expect(has(data({ drawer: { status: "loading" } }), state({ selectedBuildingId: "b1" }))).toBe(false);
  });
});

describe("a #building link centres the map", () => {
  it("on the building's own point, once its drawer is read", () => {
    expect(buildingFocus(okd(drawer()), "b1")).toEqual({ lat: 43.51, lng: -96.71 });
    expect(buildingFocus({ status: "loading" }, "b1")).toBeNull();
    expect(buildingFocus(okd(drawer()), "other")).toBeNull();
    expect(buildingFocus(okd(drawer()), null)).toBeNull();
  });
});

describe("the host follows the board's box", () => {
  const el = (id?: string) => ({ id }) as unknown as HTMLElement;
  it("finds the box again when the board draws a new one, and says none when it is gone", () => {
    let box: HTMLElement | null = el("a");
    let fire: () => void = () => {};
    const disconnect = vi.fn();
    const seen: Array<HTMLElement | null> = [];
    const stop = trackBox({ getElementById: () => box, body: {} as Node }, (b) => seen.push(b), (cb) => ({ observe: () => (fire = cb), disconnect }));
    const first = box, second = el("b");
    fire(); // nothing changed: no call
    box = second;
    fire();
    box = null;
    fire();
    expect(seen).toEqual([first, second, null]);
    stop();
    expect(disconnect).toHaveBeenCalled();
  });
  it("hides what the board holds under the host, including later children, and puts every one back", () => {
    const mk = (cls = "", display = "") => ({ style: { display }, classList: { contains: (c: string) => c === cls } }) as unknown as HTMLElement;
    const art = mk("", "block"), tools = mk(), host = mk("pg-maphost");
    const box = { children: [art, host, tools] } as unknown as HTMLElement;
    let fire: () => void = () => {};
    const restore = hideUnder(box, (cb) => ({ observe: () => (fire = cb), disconnect() {} }));
    expect([art.style.display, tools.style.display, host.style.display]).toEqual(["none", "none", ""]);
    const late = mk();
    (box as unknown as { children: HTMLElement[] }).children.push(late);
    fire();
    expect(late.style.display).toBe("none");
    restore();
    expect([art.style.display, tools.style.display, late.style.display, host.style.display]).toEqual(["block", "", "", ""]);
  });
});
