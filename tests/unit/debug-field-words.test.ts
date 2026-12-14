import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createElement, Fragment } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { makeWords } from "../../app/lib/words";
import type { CanvassActions, CanvassData, CanvassState } from "../../app/pages/canvass/types";
import { canvassValues } from "../../app/pages/canvass/values";
import type { MapsActions, MapsData, MapsProperty, MapsState } from "../../app/pages/maps/types";
import { mapsValues } from "../../app/pages/maps/values";
import { PANES } from "../../app/pages/settings/values";
import { jobLabel, statusWord } from "../../app/pages/team/customers/panel";
import { NO_TOOLS_UI, toolsValues, type ToolsData } from "../../app/pages/tools/values";
import { walkWords } from "../../app/shell/words";
import { Page as DrawerPage } from "../../app/ui/generated/_pages/CustomerDrawer";
import CanvassPhone from "../../app/ui/generated/Canvass-Phone";
import { Page as CanvassPage, PageAfter as CanvassAfter } from "../../app/ui/generated/_pages/Canvass";
import { Page as MapsPage, PageAfter as MapsAfter } from "../../app/ui/generated/_pages/Maps";
import { Page as ToolsPage, PageAfter as ToolsAfter } from "../../app/ui/generated/_pages/Tools";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";
import { foundIn } from "../support/jsx-words";

// Debug lane 2026-12-12: the field screens (Settings, Maps, Canvass, the canvass phone, Tools, the Team Hub panel, the Studio import and the
// crew phone) in Español. A text stayed English because it had no row, because a line the page builds had no row for its shape, or because the
// word "Open" (the button) was also the status of a job. Real markup, walked as the shell walks it.

const ROOT = join(__dirname, "..", "..");
const W = makeWords({ en, es }, rules);
const T = (s: string) => W.translate(s, "es");

/** What a person reads in Español: every text node, and the attributes the walk reads, of the markup in a word root. */
function walked(html: string): { texts: string[]; attrs: string[] } {
  const doc = new FDoc(`<div data-sh-words>${html}</div>`);
  walkWords(doc as unknown as Document, W, "es");
  const attrs: string[] = [];
  for (const a of ["aria-label", "placeholder", "title"]) for (const e of doc.querySelectorAll(`[${a}]`)) attrs.push(e.getAttribute(a)!);
  return { texts: doc.texts().map((t) => t.trim()).filter(Boolean), attrs };
}
const draw = (...parts: unknown[]) => renderToString(createElement(Fragment, null, ...(parts as never[])));
const reads = (w: { texts: string[]; attrs: string[] }) => [...w.texts, ...w.attrs];

// ---- the five generated pages: every fixed text has a Spanish twin (as a whole line, or part by part around a value) ----
const PAGES = ["Settings", "Maps", "Canvass", "Tools"].map((n) => `app/ui/generated/_pages/${n}.tsx`).concat("app/ui/generated/Canvass-Phone.tsx");
/** Texts that read the same in both languages or that no live page draws: the design's own sample text, a code, a brand. */
const SAME = new Set<string>([
  "MNY-7", "Español", "Español:",
  // the design's sample line for a booking that matches no job: the live page names no sample address
  "1408 E Aspen Ridge Pl matches no job.",
  // the design's sample revenue line (a count the live page does not have)
  "1 job won from a website lead this month. Shown because Show revenue totals is on for your role.",
]);
const isValue = (t: string) => !/[A-Za-z]{3}/.test(t.replace(/\{\d\}/g, "").replace(/\b(sq|ft|lf|in|ft²|psf|mph)\b/g, ""));
const covered = (text: string): boolean => {
  const shown = text.replace(/\{\d\}/g, "7");
  if (T(shown) !== shown) return true;
  const parts = text.split(/\{\d\}/).map((p) => p.trim()).filter((p) => /[A-Za-z]{2}/.test(p));
  return parts.length > 0 && parts.every((p) => T(p) !== p);
};

describe("the field pages have a Spanish twin for every fixed English text", () => {
  for (const file of PAGES) {
    it(file, () => {
      const missing = [...new Set(foundIn(join(ROOT, file)).map((f) => f.text))].filter((t) => !SAME.has(t) && !isValue(t) && !covered(t));
      expect(missing).toEqual([]);
    });
  }
});

// ---- Settings: the side menu and the company rows ----
describe("Settings", () => {
  it("the side menu's panes and the company rows' hints read in Español", () => {
    for (const [, label] of PANES) expect(T(label), label).not.toBe(label);
    const src = readFileSync(join(ROOT, "app/pages/settings/values.ts"), "utf8");
    for (const s of ["Shown on screens and document headers.", "Shown where a legal name belongs.", "What you can see about the company.", "Getting ready", "Lists", "Storm and map data"]) {
      expect(src, s).toContain(s);
      expect(T(s), s).not.toBe(s);
    }
  });
});

// ---- Maps ----
const noop = new Proxy({}, { get: () => () => {} }) as unknown as MapsActions;
const rec = (language: "en" | "es"): ViewerRecord => ({ userId: "u1", id: "m1", name: "Test Person", role: "owner_admin", isOwner: true, language, companyId: "c1", companyName: "Example Roofing", companyRevision: 1, teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: false } as ViewerRecord);
const owner = viewerFrom(rec("es"));
const prop = (n: number): MapsProperty => ({ id: `prop-${n}`, address_line: `${100 + n} Example Ave`, unit: null, city: "Sioux Falls", state: "SD", postal_code: null, lat: 43.5, lng: -96.7, location_source: "city_locator", location_label: null, city_source_id: null, city_source_at: null, revision: 1, open_projects: 1 });
const down = { status: "unavailable" } as never;
const mapsData = { properties: { status: "ok", data: [prop(1)] }, stormDays: down, stormReports: down, stormSources: down, credits: down, layers: down, watched: down, drawer: down, pipeline: down } as unknown as MapsData;
const mapsState = { tab: "props", query: "", selectedPropertyId: null, selectedBuildingId: null, stormDay: null, kinds: { Hail: true, Wind: true, Tornado: true }, period: "12 months", size: "Any size", layers: { dots: true, props: true, colour: false, reports: true, radar: true }, reportId: null, fullScreen: false, me: "unasked", popup: null, tagOpen: false, message: "", listOpen: false, mapFailure: "device", aerial: false, now: new Date("2026-12-10T16:12:00Z") } as unknown as MapsState;

describe("Maps", () => {
  const v = mapsValues(owner, mapsData, mapsState, noop);
  const r = reads(walked(draw(MapsPage(v), MapsAfter(v))));
  const english = (s: string) => expect(r, s).not.toContain(s);
  it("the search card, the list tabs, the map's failure and the credits read in Español", () => {
    for (const s of ["Find properties and storm days", "Find a property or address", "Address or P-number", "Results appear under the field as you type.", "Map lists", "The map could not start on this device.", "Use the property list", "Map and data credits"]) english(s);
    expect(r.some((s) => /^Type the pin.s coordinates instead\.$/.test(s))).toBe(false);
    expect(r).toContain("Buscar una propiedad o dirección");
    expect(r).toContain("Dirección o número P");
  });
  it("a property row's aria label ('Open property, {address}') reads in Español and keeps the typed address", () => {
    expect(r).toContain("Abrir propiedad, 101 Example Ave");
  });
});

// ---- Canvass ----
const canvassState = { mode: "territory", territoryId: "t1", stormDay: null, km: 1, filters: new Set(), view: null, assignee: "", selectedBuildingId: null, popup: null, licOpen: true, licForm: {}, licError: {}, withdrawId: null, terForm: { name: "", who: "" }, terError: "", message: "", busy: false, mapFailure: null, now: new Date("2026-12-10T16:12:00Z") } as unknown as CanvassState;
const sel = (label: string, n: number) => ({ status: "ok", data: { label, buildings: Array.from({ length: n }, (_, i) => ({ id: `${i}-0000-0000-0000-000000000000`, lat: 43.5, lng: -96.7, primaryUse: null, sqFeet: 1800, status: null, statusWords: "Not visited", statusAt: null, assignedTo: null, notes: 0 })), shown: n, total: n, byStatus: {}, limit: 500 } });
const lic = (id: string, number: string | null) => ({ id, name: `Person ${id}`, role: "estimator", licenceNumber: number, expiresOn: number ? "2026-12-31" : null });
const canvassData = (label: string) => ({
  selection: sel(label, 6), territories: { status: "ok", data: [] }, licences: { status: "ok", data: { words: "", canvassers: [lic("a", null), lic("b", null), lic("c", "L-1"), lic("d", "L-2"), lic("e", "L-3")] } },
  stormDays: down, source: down, building: { status: "idle" }, walkList: { status: "idle" },
}) as unknown as CanvassData;
const canvassNoop = new Proxy({}, { get: () => () => {} }) as unknown as CanvassActions;

describe("Canvass", () => {
  const v = canvassValues(owner, canvassData("The map's view"), canvassState, canvassNoop);
  const r = reads(walked(draw(CanvassPage(v), CanvassAfter(v))));
  it("the selection controls and the owner tools read in Español", () => {
    for (const s of ["Select by", "A selection is a list to look at. It never creates leads.", "Filter the list and the map by door result", "Owner tools", "A map dot is not a lead and not a verified building match."]) expect(r, s).not.toContain(s);
  });
  it("the built lines read whole: the selection's source, the license count, the footprint line", () => {
    expect(r.filter((s) => /map's view|The map|Peddler licenses|sq ft footprint/.test(s))).toEqual([]);
    expect(r.some((s) => s.startsWith("Licencias de vendedor ambulante · 2 sin licencia"))).toBe(true);
    expect(r.some((s) => /^La vista del mapa: 6 edificios/.test(s))).toBe(true);
    expect(r).toContain("pies cuadrados de superficie ·");
  });
});

// ---- the canvass phone ----
describe("the canvass phone", () => {
  const bag = { shPageOk: true, pgOn: true, pgCnt: { doors: 3, int: 1, insp: 0 }, pgD: { first: false, last: false } };
  const r = reads(walked(draw(CanvassPhone(bag as never))));
  it("the status pill, the day's count line and the previous and next door buttons read in Español", () => {
    for (const s of ["Up to date", "Today:", "doors ·", "interested ·", "Previous door", "Next door"]) expect(r, s).not.toContain(s);
    expect(r).toContain("Al día");
    expect(r).toContain("Puerta anterior");
    expect(r).toContain("Puerta siguiente");
    expect(r.join(" ")).toMatch(/Hoy:.*puertas ·.*interesados ·/);
  });
});

// ---- Tools ----
describe("Tools", () => {
  const data = { state: "ready", today: "2026-12-10", defaultListId: null, lists: [], notes: [], tasks: [], jobs: [], cal: { state: "ready", feed: { from: "2026-12-06", to: "2026-12-12", today: "2026-12-10", timeZone: "America/Chicago", hasAny: true, can: { write: true, office: true, decide: true, settings: true }, events: [], chips: [], undated: [] }, bookings: { can: { write: true, office: true, decide: true, settings: true }, seesJobs: true, bookings: [] }, contactText: "", availability: { weekly: [null, null, null, null, null, null, null], noticeHours: null, dailyCap: 4, allowInspection: true, allowEstimateReview: false, revision: 1, fallbackWeekly: null } } } as unknown as ToolsData;
  const v = toolsValues({ viewer: owner, tool: "cal", data, ui: NO_TOOLS_UI });
  const r = reads(walked(draw(ToolsPage(v), ToolsAfter(v))));
  it("the week's range reads 'Semana del dic 6 al 12'", () => {
    expect(v.pgCalRange).toBe("Week of Dec 6 to 12");
    expect(r).toContain("Semana del dic 6 al 12");
    expect(T("Week of Dec 28 to Jan 3")).toBe("Semana del dic 28 al ene 3");
  });
  it("the booking types' toggles and the legend read in Español", () => {
    expect(r).toContain("Inspección de techo reservable");
    expect(r).toContain("Revisión de estimado reservable");
    for (const s of ["Roof inspection bookable", "Estimate review bookable", "Proposed, tentative or a booking request", "Cancelled or moved"]) expect(r, s).not.toContain(s);
  });
});

// ---- the Team Hub panel ----
describe("the Team Hub panel", () => {
  it("a job's status 'Open' reads Abierto, not the button word Abrir", () => {
    const j = { jobNumber: "P-1001", status: "open", projectId: "p1" } as never;
    expect(statusWord("open")).toBe("Open");
    expect(T(jobLabel(j))).toBe("P-1001 · Abierto");
    expect(T("Project · Open")).toBe("Proyecto · Abierto");
    expect(T("P-1001 · Open · no address yet")).toBe("P-1001 · Abierto · aún sin dirección");
    expect(T("P-1001 · Retired")).toBe("P-1001 · Retirado");
    // the button keeps its verb
    expect(T("Open")).toBe("Abrir");
  });
  it("no row reads a typed text ending ' · Open' as a status (the rows' first slot is a digits-only job number, or there is none)", () => {
    // a customer's name or a note, typed: it is never turned to Abierto
    for (const t of ["acme · Open", "Acme · Open", "Acme Co · Open", "P-A1 · Open", "P-1001a · Open", "x · Open · 12 Example St"]) expect(T(t), t).not.toContain("Abierto");
    // and a drawn page keeps it: a typed value is marked data-sh-nw
    expect(walked(`<b data-sh-nw>acme · Open</b><span>P-1001 · Open</span>`).texts).toEqual(["acme · Open", "P-1001 · Abierto"]);
    // no pattern row in the word files has a free slot before ' · Open'
    const free = Object.entries(en).filter(([, t]) => /\{\d\} · Open/.test(t));
    expect(free).toEqual([]);
  });
});

// ---- the Team Hub customer drawer's still list ----
const stillRow = { id: "P-1001", step: "Open", sw: "background:#8A97A6", cust: "Acme Co" };
const drawerStill = (lang: "en" | "es") => {
  const v = { pgStillOn: true, pgStill: [stillRow], shPageOk: true } as never;
  const doc = new FDoc(`<div data-sh-words>${draw(DrawerPage(v))}</div>`);
  if (lang === "es") walkWords(doc as unknown as Document, W, "es");
  return doc.texts().map((t) => t.trim()).filter(Boolean).filter((t) => /P-1001|Open|Abi|Abr|Acme/.test(t));
};
describe("the Team Hub customer drawer's still list", () => {
  it("reads 'Open' in English", () => {
    expect(drawerStill("en")).toEqual(["P-1001", "Open", "Acme Co"]);
  });
  // OPEN ITEM (docs/changes/2026-12-12-debug-field-spanish.md): the drawer draws `{I(id)}{" · "}{I(step)}` next to the empty span.th-sw, and the
  // word walk joins a line's pieces only when every child is text or a value span, so it sees the lone text "Open" and finds the button word
  // (Abrir). The fix is a walker change (join across the empty swatch span), which the debug lane does not make. `it.fails` passes while the
  // gap stands and fails when it is closed: then change it to `it`.
  it.fails("reads 'Abierto' in Español (gap: the walk sees the lone text 'Open')", () => {
    expect(drawerStill("es")).toEqual(["P-1001", "Abierto", "Acme Co"]);
  });
  it("today it reads the button word (the gap, pinned so it is not forgotten)", () => {
    expect(drawerStill("es")).toEqual(["P-1001", "Abrir", "Acme Co"]);
  });
});

// ---- the Studio import ----
describe("the Studio import", () => {
  const src = readFileSync(join(ROOT, "app/routes/project-studio-import.tsx"), "utf8");
  const dom = readFileSync(join(ROOT, "packages/domain/src/studio-intake.ts"), "utf8");
  it("the page's sub line, its line names and its skip words read in Español", () => {
    for (const s of ["Studio numbers stay draft until a person confirms them. Draft lines never price a quote.", "Roof area", "Step flashing", "Headwall", "Waste %", "already confirmed", "reference only", "needs a section", "a sample house's value"]) {
      expect(src, s).toContain(s);
      expect(T(s), s).not.toBe(s);
    }
  });
  it("the page is an office page: no old Cream piece, and its confirm count reads in Español", () => {
    expect(src).not.toMatch(/components\/(Shell|PageHead|StatePanel)|styles\/old/);
    expect(src).toContain("data-sh-words");
    expect(T("3 lines confirmed.")).toBe("3 líneas confirmadas.");
    expect(T("1 line confirmed.")).toBe("1 línea confirmada.");
    expect(T("Import from Roof Layer Studio…")).not.toBe("Import from Roof Layer Studio…");
  });
  it("the notes the intake writes read in Español", () => {
    const notes = [
      "The source writes 0 for a line it has not measured; Rooftec keeps it unknown until a person confirms it.",
      "The studio value was unusable (negative or not a number); Rooftec keeps it unknown.",
      "The file does not say which house it was measured on; Rooftec treats it as illustrative.",
      "The studio value is out of range; Rooftec keeps it unknown.",
      "Per-face pitches are in the studio's measure block; draft 1 shows none.",
      "The source gave no usable waste percentage.",
      "The source gave no roof plane pitches.",
      "The studio gave no usable waste percentage.",
      "Pitch of the studio's sample house.",
    ];
    for (const s of notes) {
      expect(dom, s).toContain(s);
      expect(T(s), s).not.toBe(s);
    }
    // a line's note and the house note, joined by one space as the intake joins them
    expect(T(`${notes[0]} ${notes[2]}`)).not.toBe(`${notes[0]} ${notes[2]}`);
    expect(T(`${notes[0]} ${notes[2]}`)).not.toMatch(/Rooftec keeps|The source writes/);
  });
});

// ---- the crew phone ----
describe("the crew phone", () => {
  it("a job's work type (a fixed word of the domain) and the sync note read in Español", () => {
    for (const s of ["Full replacement", "Repair", "Emergency tarp", "Other"]) expect(T(s), s).not.toBe(s);
    expect(T("Jobs saved at 9:39 PM. Last upload check 9:39 PM.")).toBe("Trabajos guardados a las 9:39 PM. Última revisión de subidas 9:39 PM.");
    expect(T("Last upload check 9:39 PM.")).toBe("Última revisión de subidas 9:39 PM.");
  });
});

// ---- the strings the Tools, Settings and canvass phone debug pull requests add (#182, #184, #181) ----
// Those pages draw these texts whole, in a word root, so a row is all they need. Strings built around server or typed text (the server's
// company refusals other than the email rule, a truncated job option's "…", a joined list of unit values) are not rows and stay English.
const SIBLING_ROWS: ReadonlyArray<readonly [string, string]> = [
  ["Owner or Admin sets this", "Lo define el Propietario o un Administrador"],
  ["Only the Owner or an Admin can change this", "Solo el Propietario o un Administrador puede cambiarlo"],
  ["Roof inspection bookable, Only the Owner or an Admin can change this", "Inspección de techo reservable, Solo el Propietario o un Administrador puede cambiarlo"],
  ["Estimate review bookable, Only the Owner or an Admin can change this", "Revisión de estimado reservable, Solo el Propietario o un Administrador puede cambiarlo"],
  ["Only the Owner or an Admin changes the company identity.", "Solo el Propietario o un Administrador cambia la identidad de la empresa."],
  ["The company email must be an email address, such as office@example.com.", "El correo de la empresa debe ser una dirección de correo, como office@example.com."],
  ["Nothing was saved. Enter the display name.", "No se guardó nada. Escriba el nombre para mostrar."],
  ["Nothing was saved. The company email must be an email address, such as office@example.com.", "No se guardó nada. El correo de la empresa debe ser una dirección de correo, como office@example.com."],
  ["Part was saved; the phone and email were not. The company email must be an email address, such as office@example.com.", "Se guardó una parte; el teléfono y el correo no. El correo de la empresa debe ser una dirección de correo, como office@example.com."],
  ["a percent, such as 25", "un porcentaje, como 25"],
  ["a whole number of days, such as 30", "un número entero de días, como 30"],
  ["a hail size in inches, such as 1.5 or 3/4", "un tamaño de granizo en pulgadas, como 1.5 o 3/4"],
  ["dollars, such as 385.00", "dólares, como 385.00"],
  ["a rise per 12, such as 6.50", "una elevación por 12, como 6.50"],
  ["a number or text, as the line states it", "un número o texto, como lo indica la línea"],
  ["1 hour", "1 hora"],
  ["{1#} hours", "{1#} horas"],
  ["1 second", "1 segundo"],
  ["{1#} seconds", "{1#} segundos"],
  ["{1#} days", "{1#} días"],
  ["1 point", "1 punto"],
  ["{1#} points", "{1#} puntos"],
  ["{1#} points per inch", "{1#} puntos por pulgada"],
  ["{1#} at most", "{1#} como máximo"],
  ["{1#} points at most", "{1#} puntos como máximo"],
  ["{1#} at least", "{1#} como mínimo"],
  ["1 door result held.", "1 resultado de puerta retenido."],
  ["{1#} door results held.", "{1#} resultados de puerta retenidos."],
  ["1 door result sent, 1 door result held.", "1 resultado de puerta enviado, 1 resultado de puerta retenido."],
  ["1 door result sent, {1#} door results held.", "1 resultado de puerta enviado, {1#} resultados de puerta retenidos."],
  ["{1#} door results sent, 1 door result held.", "{1#} resultados de puerta enviados, 1 resultado de puerta retenido."],
  ["{1#} door results sent, {2#} door results held.", "{1#} resultados de puerta enviados, {2#} resultados de puerta retenidos."],
  ["Back online. 1 door result held.", "De nuevo en línea. 1 resultado de puerta retenido."],
  ["Back online. {1#} door results held.", "De nuevo en línea. {1#} resultados de puerta retenidos."],
  ["Back online. 1 door result sent.", "De nuevo en línea. 1 resultado de puerta enviado."],
  ["Back online. 1 door result sent, 1 door result held.", "De nuevo en línea. 1 resultado de puerta enviado, 1 resultado de puerta retenido."],
  ["Back online. 1 door result sent, {1#} door results held.", "De nuevo en línea. 1 resultado de puerta enviado, {1#} resultados de puerta retenidos."],
  ["Back online. {1#} door results sent.", "De nuevo en línea. {1#} resultados de puerta enviados."],
  ["Back online. {1#} door results sent, 1 door result held.", "De nuevo en línea. {1#} resultados de puerta enviados, 1 resultado de puerta retenido."],
  ["Back online. {1#} door results sent, {2#} door results held.", "De nuevo en línea. {1#} resultados de puerta enviados, {2#} resultados de puerta retenidos."],
];

describe("the sibling debug pull requests' new texts read in Español", () => {
  it("has a Spanish twin for each fixed text and digit-slot shape", () => {
    const fill = (s: string) => s.replace(/\{(\d)#\}/g, (_m, i: string) => String(Number(i) * 7 + 3));
    for (const [english, spanish] of SIBLING_ROWS) expect(T(fill(english)), english).toBe(fill(spanish));
  });
  it("reads a typed text of the same shape as typed (a digits-only slot, never a free one)", () => {
    expect(T("Acme at most")).toBe("Acme at most");
    expect(T("Back online. Acme door results sent.")).toBe("Back online. Acme door results sent.");
  });
});
