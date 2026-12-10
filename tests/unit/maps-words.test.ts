import { createElement, Fragment } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import type { DrawerBody, MapsActions, MapsData, MapsLoad, MapsProperty, MapsState, PipelineRowLite, StormDayRow, StormReportRow, WatchedRing } from "../../app/pages/maps/types";
import { mapsValues } from "../../app/pages/maps/values";
import { walkWords } from "../../app/shell/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Maps";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";

// A41b review round 1 (2026-12-10), finding 5: the sentences the Maps values builder puts together (a day's line, "checked 12 min ago", "Contractor on the
// permit: ...", a report's size, "Storm day ...", the ring sentence, the day's count line) have word rows with value markers, so a person who reads Español
// sees Spanish. The page's wrapper is walked by the shell's word lookup (app/shell/words.ts), which is what this test runs over the real markup.
const W = makeWords({ en, es }, rules);
const NOW = new Date("2026-12-10T16:12:00Z"); // Thursday Dec 10, 10:12 am Central
const noop = new Proxy({}, { get: () => () => {} }) as unknown as MapsActions;
const owner = viewerFrom({ userId: "u1", id: "m1", name: "Test Person", role: "owner_admin", isOwner: true, language: "es", companyId: "c1", companyName: "Example Roofing", companyRevision: 1, teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: false } as ViewerRecord);

const okd = <T,>(data: T): MapsLoad<T> => ({ status: "ok", data });
const prop = (n: number, over: Partial<MapsProperty> = {}): MapsProperty => ({ id: `prop-${n}`, address_line: `${100 + n} Example Ave`, unit: null, city: "Sioux Falls", state: "SD", postal_code: null, lat: 43.5, lng: -96.7, location_source: "city_locator", location_label: null, city_source_id: null, city_source_at: null, revision: 1, open_projects: 1, ...over });
const pipe = (n: number): PipelineRowLite => ({ id: `job-${n}`, jobNumber: `J-${n}`, address: `${100 + n} Example Ave`, unit: null, city: "Sioux Falls", step: "quote", accountableUserId: "u9" });
const day = (d: string, over: Partial<StormDayRow> = {}): StormDayRow => ({ day: d, hail: 2, wind: 1, tornado: 1, largestHail: 1.25, radarValidAt: null, radarMaxMm: 12, ...over });
const rep = (id: string, over: Partial<StormReportRow> = {}): StormReportRow => ({ id, source: "spc_daily", kind: "hail", occurredAt: "2026-12-09T22:52:00Z", magnitude: 1.25, unit: "in", fScale: null, lat: 43.5, lon: -96.7, endLat: null, endLon: null, place: "3 E Example", county: "Example County", state: "SD", office: null, preliminary: false, stormDay: "2026-12-09", ...over });
const ring = (n: number): WatchedRing => ({ day: "2026-12-09", km: 3, minHailInches: null, unknownSize: [], addresses: Array.from({ length: n }, (_, i) => ({ watchedId: `w${i}`, propertyId: `prop-${i + 1}`, addressLine: "x", city: null, reports: 1, unknownSizeReports: 0, largestInches: 1.25, nearestKm: 1 })) });
const drawer = (): DrawerBody => ({
  building: { id: "b1", source: "s", sourceId: "1", buildId: null, occupancy: null, primaryUse: null, secondaryUse: null, residential: true, sqFeet: 1800, validation: null, imageDate: null, productionDate: null, release: "2025-05", goneAt: null, lat: 43.5, lng: -96.7, words: { use: "", classCheck: "", size: "" }, credit: "" },
  properties: [{ id: "prop-1", addressLine: "101 Example Ave", match: "linked", matchWords: "", openProjects: 1, pinDistanceM: null, pinDistanceWords: "unknown" }],
  pinDistance: "unknown", watched: { id: "w1", since: "2026-11-01", by: null }, jobs: [{ id: "job-1", jobNumber: "J-1", status: "quote", workType: "reroof", address: "101 Example Ave" }],
  parcel: { count: 1, parcelId: "pp1", address: "101 Example Ave" },
  owner: { line: "Owner on record: Example Owner", occupiedLine: "Owner occupied", mailingLine: "Mailing address: 1 Example Rd, Example, SD 57000" },
  history: {
    state: "permits", message: null, address: "101 Example Ave", flaggedOutsideExtent: 0, label: "inferred", words: "", roofAge: { roofYear: 2012, ageYears: 14, basis: "roof permit", label: "inferred" },
    roofAgeLine: "Roof age (inferred from City permits): 2012, 14 years, from a re-shingle permit", cityDataAsOfText: "as of Fri Dec 4", credit: "City credit line",
    permits: [{ record: "City permit record", descriptionQuoted: "“Reshingle”", description: "Reshingle", flags: [], datesRoof: true, tag: "Roof", status: "Finaled", contractorName: "Example Roofing Co" }, { record: "City permit record", descriptionQuoted: null, flags: [], datesRoof: false, contractorName: "" }],
  },
  storm: null, actions: [{ id: "change_tag", label: "Change tag" }, { id: "open_city_site", label: "Open on the City’s site" }],
});
const source = (name: string, over: Partial<{ checkedAt: string | null; ok: boolean; reason: string | null; holdsTo: string | null }> = {}) => ({ source: name, checkedAt: "2026-12-10T16:10:00Z", ok: true, reason: null, holdsFrom: null, holdsTo: null, ...over });

const state = (over: Partial<MapsState> = {}): MapsState => ({
  tab: "storms", query: "", selectedPropertyId: null, selectedBuildingId: null, stormDay: "2026-12-09", kinds: { Hail: true, Wind: true, Tornado: true }, period: "12 months", size: "Any size",
  layers: { dots: true, props: true, colour: false, reports: true, radar: true }, reportId: "r1", fullScreen: false, me: "unasked", popup: "PG-REPORT", tagOpen: false, message: "", listOpen: false,
  mapFailure: null, aerial: false, now: NOW, ...over,
});
const data = (over: Partial<MapsData> = {}): MapsData => ({
  properties: okd([prop(1), prop(2), prop(3)]),
  stormDays: okd({ from: "", to: "", days: [day("2026-12-09"), day("2026-10-01", { largestHail: null, radarMaxMm: null, wind: 0, tornado: 0 }), day("2026-09-01", { hail: 0, wind: 4, tornado: 0, radarMaxMm: null })] }),
  stormReports: okd({ evidence: "reported", from: "", to: "", truncated: false, credit: "", reports: [rep("r1"), rep("r2", { magnitude: null }), rep("r3", { kind: "wind", magnitude: 60, unit: "mph" }), rep("r4", { kind: "wind", magnitude: null }), rep("r5", { kind: "tornado", fScale: "EF1", preliminary: true }), rep("r6", { kind: "tornado" })] }),
  stormSources: okd({ sources: [source("spc_daily", { holdsTo: "2026-12-09" }), source("spc_database", { checkedAt: "2026-12-10T16:11:40Z" }), source("mrms_mesh_max_1440", { checkedAt: "2026-12-10T10:00:00Z" }), source("other", { checkedAt: "2026-12-08T10:00:00Z" }), source("spc_daily", { ok: false, reason: "no answer" }), source("spc_daily", { checkedAt: null })], serviceArea: null, credit: "" }),
  credits: okd([]), layers: okd([]), watched: okd(ring(2)), drawer: okd(drawer()), pipeline: okd({ rows: [pipe(1)], today: "2026-12-10" }), ...over,
});

/** The board in Español: the real markup (renderToString keeps each text its own node, as the browser has them), walked by the shell's lookup. Returns what a person reads, text node by text node. */
function esTexts(d: MapsData, st: MapsState, office?: Record<string, unknown>): string[] {
  const v = mapsValues(owner, d, st, noop, office);
  const doc = new FDoc(`<div data-sh-words>${renderToString(createElement(Fragment, null, Page(v), PageAfter(v)))}</div>`);
  walkWords(doc as unknown as Document, W, "es");
  return doc.texts();
}
const read = (d: MapsData, st: MapsState, office?: Record<string, unknown>) => esTexts(d, st, office).join(" | ");

// What the values builder writes in English that a Spanish reader must not see.
const ENGLISH = /\b(hail \(|radar estimate stored|checked |records to|reports? shown as points|report points are off|Contractor on the permit|watched past-customer|An alert comes|building index: release|open jobs|report, from a spotter|speed unknown|rating unknown|early report|finaled|Radar (hail )?estimates (are|above))/;

const SCENES: Array<[string, MapsData, MapsState, Record<string, unknown>?]> = [
  ["a storm day with every kind of report", data(), state()],
  ["the same day, report points and radar off", data(), state({ layers: { dots: true, props: true, colour: false, reports: false, radar: false } })],
  ["a wind report, radar sizes unset", data(), state({ reportId: "r3" }), { kitChips: { WX1: {} } }],
  ["one watched address, a tornado report, a size filter", data({ watched: okd(ring(1)) }), state({ reportId: "r5", selectedBuildingId: "b1", size: "1 in or more" })],
  ["a day with no radar and a report with no size, no clock", data(), state({ reportId: "r4", now: null, stormDay: "2026-10-01" })],
  ["the watched read failed, one report", data({ watched: { status: "unavailable" } }), state({ stormDay: "2026-10-01", reportId: "r2", layers: { dots: true, props: true, colour: false, reports: true, radar: false } })],
  ["a property with two open jobs", data({ properties: okd([prop(1, { open_projects: 2 })]) }), state({ tab: "props", stormDay: null, reportId: null, popup: null })],
];

describe("Maps in Español: the sentences the page puts together", () => {
  for (const [name, d, st, office] of SCENES) {
    it(`${name}: no composite line is left in English`, () => {
      const texts = esTexts(d, st, office);
      expect(texts.filter((t) => ENGLISH.test(t))).toEqual([]);
    });
  }

  it("each composite line reads in Spanish", () => {
    const day = read(data(), state({ selectedBuildingId: "b1" }));
    for (const line of [
      // the day's line, part by part (each part is its own text, with " · " between)
      "2 granizo (el mayor: 1.25 pulg. reportado)", "1 viento", "1 tornado", "estimación de radar guardada", "2 granizo (tamaño desconocido)", "sin estimación de radar guardada",
      "revisado hace 2 min · registros hasta 2026-12-09", // checkedText, "records to"
      "revisado hace un momento", "revisado hoy 4:00 am", "revisado dic 8",
      "Contratista en el permiso: Example Roofing Co", "Contratista en el permiso: desconocido", // permit contractor
      "Reporte de granizo", "Reporte de viento", "Reporte de tornado", // report titles
      "Reporte de granizo, de un observador o del servicio meteorológico", // the key
      "mié dic 9, 2026: 6 reportes mostrados como puntos. Las estimaciones de radar de granizo están sombreadas en tres bandas de tamaño.", // the day's count line
      "2 direcciones vigiladas de clientes anteriores están a menos de 3 km de un reporte de granizo.", // the ring sentence
      "Llega una alerta cuando un reporte de tormenta cae a menos de 3 km.",
      "El índice de edificios: versión 2025-05.",
    ]) expect(day, line).toContain(line);
    expect(read(data(), state({ reportId: "r4" }))).toContain("Viento · velocidad desconocida");
    expect(read(data(), state({ reportId: "r5" }))).toContain("reporte preliminar");
    expect(read(data(), state({ reportId: "r6" }))).toContain("categoría desconocida");
    expect(read(data({ watched: okd(ring(1)) }), state())).toContain("1 dirección vigilada de un cliente anterior está a menos de 3 km de un reporte de granizo.");
    expect(read(data(), state({ layers: { dots: true, props: true, colour: false, reports: false, radar: true } }))).toContain("los puntos de reportes están desactivados en Capas.");
    expect(read(data(), state(), { kitChips: { WX1: {} } })).toContain("hasta que se fijen los tamaños de granizo (WX-1)");
    expect(read(data({ properties: okd([prop(1, { open_projects: 2 })]) }), state({ tab: "props", stormDay: null, reportId: null, popup: null }))).toContain("2 trabajos abiertos");
  });

  it("the same lines read in English for an English reader (nothing is translated without a row)", () => {
    const v = mapsValues(owner, data(), state({ selectedBuildingId: "b1" }), noop);
    const doc = new FDoc(`<div data-sh-words>${renderToString(createElement(Fragment, null, Page(v), PageAfter(v)))}</div>`);
    walkWords(doc as unknown as Document, W, "en");
    const t = doc.texts().join(" | ");
    for (const part of ["2 hail (largest 1.25 in reported)", "1 wind", "1 tornado", "radar estimate stored"]) expect(t, part).toContain(part);
    expect(t).toContain("Wed Dec 9, 2026: 6 reports shown as points. Radar hail estimates are shaded in three size bands.");
    expect(t).toContain("Contractor on the permit: Example Roofing Co");
  });

  it("every English sentence the builder writes has a word row, and the Spanish row keeps the same value markers", () => {
    const markers = (x: string) => [...x.matchAll(/\{(\d)#?\}/g)].map((m) => m[1]).sort().join("");
    for (const k of Object.keys(en).filter((k) => k.startsWith("app.maps-"))) expect(markers(es[k as keyof typeof es] as string), k).toBe(markers(en[k as keyof typeof en] as string));
  });
});

describe("Maps in Español: the drawer's fixed words", () => {
  it("the heading reads Propiedad guardada, and a permit with no description reads in Spanish", () => {
    const d = drawer();
    d.history!.permits = [{ ...d.history!.permits[0]!, description: "" }];
    const texts = esTexts(data({ drawer: okd(d) }), state({ selectedBuildingId: "b1", popup: "PG-PROP" }));
    expect(texts).toContain("Propiedad guardada");
    expect(texts).toContain("Sin descripción en el registro de la Ciudad");
  });
});
