// Maps (A41b): the values the generated board's Page(v) and PageAfter(v) read (app/ui/generated/_pages/Maps.tsx, with the KitMap box it embeds),
// built from the server's own answers. A pure builder: no request, no hook, no DOM, no clock of its own (the page passes `state.now`). It never
// imports app/ui/legacy, fixtures/canvas or draft/; the key table is docs/tasks/A41-maps-keys.md, the shapes are types.ts. Wording follows the design
// logic (app/ui/legacy/Maps.logic.ts, pageVals), copied here and not imported; tests/unit/maps-parity.test.ts keeps the two from drifting.
//
// A part with no server source sets its has-flag false and draws no sample rows. Unknown is never zero or blank: it reads "unknown".
// Stop watching is wired only for a viewer who holds lead.create (Owner/Admin, Project manager, Sales); the General contractor and Crew get none.
// New lead (and the board's "Place a pin", under the same switch) shows for lead.create and opens the A29 New lead sheet on this page (?new=lead, with the
// open building, its point and its City site address; 2026-12-12). Nothing is filed or pinned here; pgPin stays off. Nothing here calls, texts or mails: no phone, text or mail link is ever built.
import { STEP_LABELS, type Step } from "@rooftec/domain";
import { createElement, isValidElement, type ReactNode } from "react";

import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import { SampleLabel } from "../../kit/SampleLabel";
import { leadTarget, parcelSite, type PageHere } from "../shared/building-drawer";
import type { DrawerBody, DrawerPermit, MapsActions, MapsData, MapsLoad, MapsProperty, MapsState, PipelineRowLite, StormDayRow, StormReportRow, WatchedRing } from "./types";

const UNKNOWN = "unknown";
/** A permit row with no description: plain words, never inside quotation marks (MapsPage drops the board's quotes around exactly this text). */
export const NO_DESCRIPTION = "No description on the City record";
const noop = () => {};
// A design event handler gets a DOM event the builder does not model.
type Ev = { key?: string; target?: { value?: string }; preventDefault?: () => void; stopPropagation?: () => void } | undefined;

// ---------- the clock, in the company's zone (the Dashboard's rule: empty until the page has a clock) ----------

const DEFAULT_ZONE = "America/Chicago";
const validZone = (z: string | undefined) => { try { if (!z) return DEFAULT_ZONE; new Intl.DateTimeFormat("en-US", { timeZone: z }); return z; } catch { return DEFAULT_ZONE; } };
const partsOf = (d: Date, timeZone: string, o: Intl.DateTimeFormatOptions) => new Map(new Intl.DateTimeFormat("en-US", { timeZone, ...o }).formatToParts(d).map((x) => [x.type, x.value]));

/** "10:12 am" in the zone. */
export function clockText(d: Date, zone?: string): string {
  const t = partsOf(d, validZone(zone), { hour: "numeric", minute: "2-digit", hour12: true });
  return `${t.get("hour")}:${t.get("minute")} ${(t.get("dayPeriod") ?? "").toLowerCase()}`.trimEnd();
}

/** The design's date line: "Saturday, November 14 · 10:12 am Central" (the zone's plain name, with no "Standard" or "Daylight"). */
export function dateLine(now: Date, zone?: string): string {
  const tz = validZone(zone);
  const d = partsOf(now, tz, { weekday: "long", month: "long", day: "numeric" });
  const name = (partsOf(now, tz, { timeZoneName: "long" }).get("timeZoneName") ?? "").replace(/ (Standard|Daylight) Time$/, "");
  return `${d.get("weekday")}, ${d.get("month")} ${d.get("day")} · ${clockText(now, tz)} ${name}`.trimEnd();
}

const localDay = (d: Date, zone?: string) => { const p = partsOf(d, validZone(zone), { year: "numeric", month: "numeric", day: "numeric" }); return `${p.get("year")}-${p.get("month")}-${p.get("day")}`; };

/** "Fri Nov 13, 2026" for a storm day (YYYY-MM-DD), read as a calendar date. */
export function dayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(d.getTime())) return UNKNOWN;
  const p = partsOf(d, "UTC", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return `${p.get("weekday")} ${p.get("month")} ${p.get("day")}, ${p.get("year")}`;
}
const noYear = (label: string) => label.replace(/, \d{4}$/, "");

/** How long ago a source was checked, in the design's words ("checked 12 min ago", "checked today 5:00 am"). */
function checkedText(iso: string | null, now: Date | null, zone?: string): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return UNKNOWN;
  if (!now) return `checked ${iso!.slice(0, 10)}`;
  const mins = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (mins >= 0 && mins < 1) return "checked just now";
  if (mins >= 1 && mins < 60) return `checked ${mins} min ago`;
  if (localDay(at, zone) === localDay(now, zone)) return `checked today ${clockText(at, zone)}`;
  const p = partsOf(at, validZone(zone), { month: "short", day: "numeric" });
  return `checked ${p.get("month")} ${p.get("day")}`;
}

// ---------- the viewer's rights ----------

/** Where New lead goes (A29): the same page with `?new=lead`, which opens New lead (P-15). With a building's drawer open it carries the building, its point and the City site address the drawer shows; with none it carries nothing. The page's hash stays. */
export function newLeadTarget(here: PageHere, buildingId: string | null, drawer: Pick<DrawerBody, "building" | "parcel"> | null): string {
  return leadTarget(here, buildingId, drawer && buildingId ? { lat: drawer.building.lat, lng: drawer.building.lng } : null, parcelSite(drawer));
}

/** lead.create (server/authorize.ts): the Owner or an Admin, the Project manager and Sales. The General contractor and Crew hold none. */
export function mayCreateLead(viewer: Pick<Viewer, "role">): boolean {
  return viewer.role === "owner_admin" || viewer.role === "project_manager" || viewer.role === "estimator";
}

// ---------- properties and steps ----------

const ok = <T>(l: MapsLoad<T>): l is { status: "ok"; data: T } => l.status === "ok";
const failed = (l: MapsLoad<unknown>) => l.status === "unavailable" || l.status === "denied";

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const keyOf = (address: string | null, unit: string | null, city: string | null) => (norm(address) === "" ? "" : `${norm(address)}|${norm(unit)}|${norm(city)}`);

/** "4812 S Example Ave, Unit 2", or "Address unknown". */
function addressOf(p: Pick<MapsProperty, "address_line" | "unit">): string {
  const a = (p.address_line ?? "").trim();
  if (!a) return "Address unknown";
  return (p.unit ?? "").trim() ? `${a}, ${p.unit!.trim()}` : a;
}

const isDraft = (p: MapsProperty | null) => p?.location_source === "manual_pin";
/** Where the point came from, in words; unknown when no row says. */
function sourceWords(p: MapsProperty | null): string {
  if (!p) return UNKNOWN;
  if (p.location_source === "manual_pin") return "Pin placed by hand";
  if (p.location_source === "city_locator") return "City address match";
  return p.lat !== null && p.lng !== null ? "Address match" : UNKNOWN;
}
const stepKey = (step: string | null | undefined) => (step !== null && step !== undefined && Object.prototype.hasOwnProperty.call(STEP_LABELS, step) ? (step as Step) : null);
const stepName = (step: string | null | undefined) => { const k = stepKey(step); return k ? STEP_LABELS[k] : UNKNOWN; };

interface Joins {
  /** The pipeline row of a project id (the drawer's job). */
  byJob(id: string): PipelineRowLite | null;
  /** The step of a property row: exactly one open job on it, one pipeline row at its address, and no other property at that address. Else null. */
  byAddress(p: MapsProperty): PipelineRowLite | null;
}

function joinsOf(pipeline: MapsData["pipeline"], props: MapsProperty[]): Joins {
  if (!ok(pipeline)) return { byJob: () => null, byAddress: () => null };
  const rows = pipeline.data.rows;
  const rowAt = new Map<string, PipelineRowLite[]>();
  for (const r of rows) { const k = keyOf(r.address, r.unit, r.city); if (k) rowAt.set(k, [...(rowAt.get(k) ?? []), r]); }
  const propAt = new Map<string, number>();
  for (const p of props) { const k = keyOf(p.address_line, p.unit, p.city); if (k) propAt.set(k, (propAt.get(k) ?? 0) + 1); }
  return {
    byJob: (id) => rows.find((r) => r.id === id) ?? null,
    byAddress: (p) => {
      const k = keyOf(p.address_line, p.unit, p.city);
      const here = k ? rowAt.get(k) : undefined;
      return k && p.open_projects === 1 && here?.length === 1 && propAt.get(k) === 1 ? here[0]! : null;
    },
  };
}

const openWords = (n: number) => (n === 0 ? "No open job" : n === 1 ? "1 open job" : `${n} open jobs`);

// ---------- storm days ----------

const SIZE_MIN: Record<MapsState["size"], number> = { "Any size": 0, "1 in or more": 1, "1.75 in or more": 1.75 };

/** The reports of a storm day that the Kind and Size tiles keep. The one rule for the count on the board and the points on the map. */
export function keptReports(reports: readonly StormReportRow[], day: StormDayRow, st: Pick<MapsState, "kinds" | "size">): StormReportRow[] {
  const min = SIZE_MIN[st.size] ?? 0;
  return reports.filter((r) => r.stormDay === day.day && st.kinds[KIND_WORD[r.kind] as "Hail" | "Wind" | "Tornado"] && (r.kind !== "hail" || !min || (day.largestHail !== null && day.largestHail >= min)));
}

/** The chosen day's kept reports, or none while the day, its reports or the tiles do not allow one. The map draws exactly this set and the board counts it. */
export function shownReports(data: Pick<MapsData, "stormDays" | "stormReports">, st: MapsState): StormReportRow[] {
  if (!st.stormDay || !ok(data.stormDays) || !ok(data.stormReports)) return [];
  const chosen = keptDays(data.stormDays.data.days, st).find((d) => d.day === st.stormDay);
  return chosen ? keptReports(data.stormReports.data.reports, chosen, st) : [];
}

/** The days the Kind and Size tiles keep. A day whose largest hail is unknown shows under Any size only. */
function keptDays(days: StormDayRow[], st: MapsState): StormDayRow[] {
  const K = st.kinds, min = SIZE_MIN[st.size] ?? 0;
  return days.filter((d) => (K.Hail && d.hail > 0 && (!min || (d.largestHail !== null && d.largestHail >= min))) || (K.Wind && d.wind > 0) || (K.Tornado && d.tornado > 0));
}

/**
 * The day's line, as its parts, each in its own span with " · " between: the word lookup (app/shell/words.ts) looks up the pieces of one element as one
 * line, and the design's own row "{1#} hail{2}" would take that whole line and leave the rest in English. In separate spans each part is looked up by itself
 * and reads in the person's language. `lineText` joins it back into the design's single line.
 */
function dayLine(d: StormDayRow, st: MapsState): ReactNode[] {
  const K = st.kinds, min = SIZE_MIN[st.size] ?? 0;
  const parts = [
    K.Hail && d.hail > 0 && (!min || (d.largestHail !== null && d.largestHail >= min)) ? `${d.hail} hail (${d.largestHail === null ? "size unknown" : `largest ${d.largestHail} in reported`})` : "",
    K.Wind && d.wind > 0 ? `${d.wind} wind` : "",
    K.Tornado && d.tornado > 0 ? `${d.tornado} tornado` : "",
    d.radarMaxMm === null ? "no radar estimate stored" : "radar estimate stored",
  ];
  return parts.filter(Boolean).flatMap((x, i) => (i === 0 ? [createElement("span", { key: i }, x)] : [" · ", createElement("span", { key: i }, x)]));
}

/** A day's line as the one string the design draws. */
export const lineText = (line: unknown): string => (Array.isArray(line) ? line.map((x) => (isValidElement(x) ? String((x.props as { children?: unknown }).children ?? "") : String(x))).join("") : String(line ?? ""));

const KIND_WORD: Record<StormReportRow["kind"], string> = { hail: "Hail", wind: "Wind", tornado: "Tornado" };

function reportSize(r: StormReportRow): string {
  if (r.kind === "hail") return r.magnitude === null ? "size unknown" : `${r.magnitude} ${r.unit ?? "in"} reported`;
  if (r.kind === "wind") return r.magnitude === null ? "speed unknown" : `${r.magnitude} ${r.unit ?? "mph"}`;
  return r.fScale ?? "rating unknown";
}

const FRESH_LABEL: Record<string, string> = { spc_daily: "Storm reports", spc_database: "Report archive", mrms_mesh_max_1440: "Radar estimates" };

// ---------- the drawer ----------

const TAGS = ["Roof", "Roof related", "Not roof", "Unclear"] as const;

function permitRows(drawer: DrawerBody | null, canTag: boolean): Bag[] {
  const permits: DrawerPermit[] = drawer?.history?.permits ?? [];
  return permits.map((p) => {
    const done = typeof p.completedOn === "string" ? `finaled ${p.completedOn}` : typeof p.status === "string" ? p.status : "";
    const credit = typeof p.credit === "string" ? p.credit : "";
    const meta = [typeof p.record === "string" ? p.record : "City permit record", done, credit, ...p.flags].filter(Boolean).join(" · ");
    // The contractor's name arrives only for the Owner and Admins (the key is absent for everyone else): its line is built only when the key is there.
    const contractor = "contractorName" in p ? `Contractor on the permit: ${typeof p.contractorName === "string" && p.contractorName.trim() ? p.contractorName : UNKNOWN}` : "";
    return { tag: typeof p.tag === "string" && p.tag ? p.tag : UNKNOWN, desc: typeof p.description === "string" && p.description.trim() ? p.description : NO_DESCRIPTION, meta, contractor, review: "", canTag };
  });
}

// ---------- the builder ----------

/** The shell's own keys the office layout passes (popups, menus, the page's role check), with safe defaults. */
const SHELL_KEY = /^(sh|kitAnch$|kitChips$|\$link$)/;

/**
 * Every key Page and PageAfter read, and the KitMap box's own keys. `office` carries the shell's keys through (sh*, kitAnch, kitChips, $link).
 * A key the page's own state decides (popups, the close button) is set here after them.
 */
export function mapsValues(viewer: Viewer, data: MapsData, state: MapsState, actions: MapsActions, office?: Readonly<Record<string, unknown>>): Bag {
  const zone = viewer.timeZone;
  const canLead = mayCreateLead(viewer); // lead.create: New lead (hands off to a lead form on an office page) and Stop watching
  const now = state.now;
  const shell = Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => SHELL_KEY.test(k)));
  const wxUnset = Boolean((office as { kitChips?: { WX1?: unknown } } | undefined)?.kitChips?.WX1);

  // ---- properties, the list and the search
  const propsLoad = data.properties;
  const props: MapsProperty[] = ok(propsLoad) ? propsLoad.data : [];
  const joins = joinsOf(data.pipeline, props);
  const ring: WatchedRing | null = ok(data.watched) && state.stormDay ? data.watched.data : null;
  const ringed = new Map<string, string>(); // property id -> watched id
  for (const a of [...(ring?.addresses ?? []), ...(ring?.unknownSize ?? [])]) if (!ringed.has(a.propertyId)) ringed.set(a.propertyId, a.watchedId);
  const ordered = ringed.size ? [...props.filter((p) => ringed.has(p.id)), ...props.filter((p) => !ringed.has(p.id))] : props;

  const stepOfRow = (p: MapsProperty) => joins.byAddress(p);
  const cards = ordered.map((p) => {
    const row = stepOfRow(p), key = stepKey(row?.step), sName = stepName(row?.step), addr = addressOf(p), sel = state.selectedPropertyId === p.id, w = ringed.has(p.id);
    const job = row?.jobNumber ?? "", open = openWords(p.open_projects), draft = isDraft(p);
    return {
      id: job, bid: `pg-card-${p.id}`, addr, step: key ?? "none", stepName: sName, draft, watch: w, sel: sel ? "true" : "false", cls: sel ? " is-sel" : "", open,
      aria: [job, addr, sName, open.toLowerCase()].filter(Boolean).join(", ") + (draft ? ", location is a draft" : "") + (w ? ", watched" : "") + ". Open its panel",
      href: `/properties/${p.id}`, openLabel: "Open property", openAria: `Open property, ${addr}`, pick: () => actions.openProperty(p.id),
    };
  });

  const q = state.query.trim().toLowerCase();
  const searchDown = failed(propsLoad) && q.length >= 2;
  const hits = !searchDown && q.length >= 2 && ok(propsLoad)
    ? ordered.map((p, i) => ({ p, c: cards[i]! })).filter(({ p, c }) => addressOf(p).toLowerCase().includes(q) || c.id.toLowerCase().includes(q)).slice(0, 5)
    : [];
  const res = hits.map(({ p, c }) => ({ id: c.id, addr: c.addr, step: c.stepName, kind: sourceWords(p), pick: () => actions.openProperty(p.id) }));

  // ---- storm days
  const days = ok(data.stormDays) ? keptDays(data.stormDays.data.days, state) : [];
  const dayRows = days.map((d) => {
    const on = state.stormDay === d.day;
    return { bid: `pg-day-${d.day}`, title: `Storm day ${dayLabel(d.day)}`, line: dayLine(d, state), on: on ? "true" : "false", act: on ? "On the map. Press again to take it off." : "Put it on the map", go: () => actions.chooseDay(on ? null : d.day) };
  });
  const chosen = state.stormDay ? days.find((d) => d.day === state.stormDay) ?? null : null;
  const reportsLoad = data.stormReports;
  const L = state.layers;

  let pgOn: Bag | null = null;
  if (chosen && ok(reportsLoad)) {
    const shownAll = keptReports(reportsLoad.data.reports, chosen, state);
    const shown = L.reports ? shownAll : [];
    const radarHere = chosen.radarMaxMm !== null;
    const label = dayLabel(chosen.day);
    const bits = L.reports ? `${shown.length} report${shown.length === 1 ? "" : "s"} shown as points` : "report points are off in Layers";
    const radarSentence = !radarHere ? "" : !L.radar ? " Radar estimates are off in Layers." : wxUnset ? " Radar estimates above zero are shaded: any size, even a trace, until hail sizes are set (WX-1)." : " Radar hail estimates are shaded in three size bands.";
    const lines: Bag[] = [];
    if (!radarHere) lines.push({ t: "No radar estimate is stored for this storm day." });
    const ringedCount = ring ? ring.addresses.length + ring.unknownSize.length : 0;
    if (data.watched.status === "unavailable") lines.push({ t: "Watched addresses near this day: unknown." });
    lines.push({ t: "A reason to look, not proof that any roof was damaged." });
    const key: Bag[] = [];
    for (const kind of ["hail", "wind", "tornado"] as const) {
      if (shown.some((r) => r.kind === kind)) key.push({ cls: "pg-rk", s: KIND_WORD[kind][0], t: `${KIND_WORD[kind]} report, from a spotter or the weather service` });
    }
    if (radarHere && L.radar) key.push({ cls: "pg-nk", s: "", t: "Radar estimate (not a hail report). Outside radar coverage: no estimate, not “no hail”" });
    if (ringedCount > 0) key.push({ cls: "pg-wk", s: "", t: "Watched past customer, ringed" });
    pgOn = {
      label, stat: `${label}: ${bits}.${radarSentence}`, lines, key,
      watch: ring && ringedCount > 0 ? `${ringedCount} watched past-customer ${ringedCount === 1 ? "address lies" : "addresses lie"} within ${ring.km} km of a hail report.` : "",
      watchBtn: ringedCount === 1 ? "Show it first on Properties" : "Show them first on Properties",
      select: "", // off: the design links to Canvass, which is /canvass (A42b)
    };
  }
  const pgWx = pgOn !== null && L.radar && wxUnset && chosen !== null && chosen.radarMaxMm !== null;

  const report = ok(reportsLoad) && state.reportId ? reportsLoad.data.reports.find((r) => r.id === state.reportId) ?? null : null;
  const pgRepV = report
    ? {
      title: `${KIND_WORD[report.kind]} report`, href: "",
      line: [KIND_WORD[report.kind], reportSize(report), `${noYear(dayLabel(report.stormDay))}, ${clockText(new Date(report.occurredAt), zone)}`, report.place, report.county, report.preliminary ? "early report" : null].filter((x): x is string => !!x).join(" · "),
    }
    : { title: "", line: "", href: "" };

  const freshRows: Bag[] = ok(data.stormSources)
    ? data.stormSources.data.sources.map((s) => ({
      k: FRESH_LABEL[s.source] ?? "Other source",
      v: s.checkedAt === null ? UNKNOWN : !s.ok ? `unavailable at the last check (${s.reason ?? "no answer"})` : checkedText(s.checkedAt, now, zone) + (s.holdsTo ? ` · records to ${s.holdsTo}` : ""),
    }))
    : [];

  // ---- the drawer panel (pgP)
  const drawerLoad = data.drawer;
  const drawer: DrawerBody | null = state.selectedBuildingId !== null && ok(drawerLoad) ? drawerLoad.data : null;
  const drawerOpen = state.selectedBuildingId !== null || state.selectedPropertyId !== null;
  const firstProp = drawer?.properties[0] ?? null;
  const propId = state.selectedBuildingId !== null && drawer ? firstProp?.id ?? null : state.selectedPropertyId;
  const row = propId ? props.find((p) => p.id === propId) ?? null : null;
  const jobs = drawer?.jobs ?? [];
  const jobRow = jobs.map((j) => joins.byJob(j.id)).find((r): r is PipelineRowLite => r !== null) ?? (row ? stepOfRow(row) : null);
  const drawerWatched = drawer?.watched ?? null;
  // The watch's own id comes with the drawer's watched answer (the ring knows addresses by property, not the drawer's building).
  const watchedId = drawer?.watched?.id ?? null;
  const actionIds = new Set((drawer?.actions ?? []).map((a) => a.id));
  const canTag = actionIds.has("change_tag");
  const permits = permitRows(drawer, canTag);
  const currentTag = permits[0]?.tag ?? "";
  const hist = drawer?.history;
  const prov = hist ? [typeof hist.cityDataAsOfText === "string" ? hist.cityDataAsOfText : "", typeof hist.credit === "string" ? hist.credit : ""].filter(Boolean).join(" · ") : "";
  // The role-filtered lines, word for word as the drawer answer gives them: the key is absent for a role that may not read it.
  const ownerLines = [drawer?.owner?.line, drawer?.owner?.occupiedLine, drawer?.owner?.mailingLine].filter((x): x is string => typeof x === "string" && x !== "");
  const ageSrc = [hist?.state === "unverified" && hist.message ? `${hist.message}.` : "", prov ? `From stored City data, ${/[.]$/.test(prov) ? prov : `${prov}.`} Never printed on a customer paper.` : "", ...ownerLines.map((l) => (/[.]$/.test(l) ? l : `${l}.`))].filter(Boolean).join(" ");
  const first = jobs[0] ?? null;
  const km = ok(data.watched) ? data.watched.data.km : null;
  const dirPoint = drawer ? { lat: drawer.building.lat, lng: drawer.building.lng } : row && row.lat !== null && row.lng !== null ? { lat: row.lat, lng: row.lng } : null;
  const pgDrawerFailed = state.selectedBuildingId !== null && failed(drawerLoad);

  const pgP: Bag = drawerOpen
    ? {
      id: first?.sample === true || (drawer?.properties ?? []).some((p) => p.sample === true) ? createElement("span", null, createElement(SampleLabel), " ", first?.jobNumber ?? "") : first?.jobNumber ?? "",
      addr: row ? addressOf(row) : firstProp?.addressLine?.trim() || (drawer?.parcel?.address ?? "").trim() || "Address unknown",
      draft: isDraft(row),
      stepName: stepName(jobRow?.step),
      who: UNKNOWN, // no route gives member names to the page (A41b): never invented, never the id
      source: firstProp?.matchWords?.trim() || sourceWords(row),
      jobs: drawer
        ? jobs.length ? jobs.map((j) => ({ t: [j.jobNumber, stepKey(joins.byJob(j.id)?.step) ? stepName(joins.byJob(j.id)!.step) : j.status, j.workType].filter(Boolean).join(" · ") })) : [{ t: "No open job" }]
        : pgDrawerFailed ? [{ t: UNKNOWN }]
        : row && state.selectedBuildingId === null ? [{ t: openWords(row.open_projects) }] : [],
      secs: [{ t: UNKNOWN, lab: "", labT: "" }], // no property-detail read in the contract (types.ts MapsData): structures read unknown, never "none"
      href: first ? `/projects/${first.id}` : row ? `/properties/${row.id}` : "/maps",
      openLabel: first ? "Open job" : row ? "Open property" : "Back to Maps",
      work: first !== null, measure: first ? `/projects/${first.id}/measure` : "", quote: first ? `/projects/${first.id}/quote` : "",
      watched: drawerWatched !== null,
      // Not read by the board (it has no switch for Directions): the page hides the button when there is no point to open (MapsPage, pageCss).
      hasPoint: dirPoint !== null && Boolean(actions.directions),
      watchLine: km !== null ? `An alert comes when a storm report lands within ${km} km.` : "An alert comes when a storm report lands near it.",
      canWatch: canLead && drawerWatched !== null && watchedId !== null,
      age: hist ? hist.roofAgeLine : "Roof age (inferred): unknown",
      ageSrc, permits, noPermit: hist?.state === "no_record", tags: canTag ? TAGS.map((g) => ({ label: g, on: g === currentTag ? "true" : "false", go: () => { if (g !== currentTag) actions.changeTag(g); } })) : [],
      // Lines the board has no slot for yet (the owner section and the storm days at the building): carried whole, drawn when the board gets a place for them.
      owner: drawer?.owner?.line, occupied: drawer?.owner?.occupiedLine ?? undefined, mailing: drawer?.owner?.mailingLine,
      storm: drawer?.storm ? { coverage: drawer.storm.coverageLine, days: drawer.storm.days.map((d) => d.words), empty: drawer.storm.emptyText } : null,
    }
    : { jobs: [], secs: [], permits: [], tags: [] };

  // ---- the map area, layers, credits
  const mapDown = state.mapFailure !== null;
  const layerRow = (k: "props" | "reports" | "radar", label: string, needDay: boolean): Bag => {
    const off = needDay && !state.stormDay;
    return { label, on: L[k] && !off ? "true" : "false", off: off ? "true" : "false", dis: off, why: off ? "Pick a storm day first" : "", tog: () => { if (!off) actions.toggleLayer(k); } };
  };
  // "Canvass status colors" has no server source in A41b (pgNoCol is off), and "Building dots" cannot be switched from here (MapView keeps the building
  // dots in its own Layers menu, which shows): the menu does not list a switch that changes nothing.
  const pgLayers = [layerRow("props", "My properties", false), layerRow("reports", "Storm reports", true), layerRow("radar", "Radar estimates", true)];

  const credits = ok(data.credits) ? data.credits.data : null;
  const aerialLine = credits?.find((c) => c.id === "aerial" || /aerial/i.test(c.title))?.credit ?? "";
  const flown = /[A-Z][a-z]+ \d{1,2}, \d{4}/.exec(aerialLine)?.[0] ?? UNKNOWN;
  const pgAerQ = state.aerial ? (credits ? flown : data.credits.status === "loading" ? "checking" : UNKNOWN) : "";
  const creditRows: Bag[] = credits ? credits.map((c) => ({ t: c.credit })) : failed(data.credits) ? [{ t: "Credits are unavailable. See /maps/credits." }] : [];

  const release = drawer?.building.release;
  const pgIndexLine = mapDown ? "The building index is not loaded. Properties and pins still work." : release ? `The building index: release ${release}.` : "The building index: release unknown";

  const popup = state.popup;
  const closeTop = () => { if (state.popup !== null) actions.open(null); else actions.closeDrawer(); };
  const shp = { ...((office?.shp as Bag | undefined) ?? {}), PGPROP: drawerOpen, PGLAYERS: popup === "PG-LAYERS", PGLOCATE: popup === "PG-LOCATE", PGREPORT: popup === "PG-REPORT" && state.reportId !== null, PGDAYDEF: popup === "PG-DAYDEF", PGCREDITS: popup === "PG-CREDITS" };

  const goTab = (t: MapsState["tab"]) => actions.selectTab(t);
  const wrapCls = (drawerOpen ? " is-drawer" : "") + (state.fullScreen ? " is-full" : "") + (pgAerQ ? " is-aerq" : "") + (ringed.size ? " is-watch" : "");

  // The KitMap box under the production map: no pins, labels, paths, tools or handlers (types.ts MapHostMount; brief, "Under the cover").
  const hidden = "display:none";
  const kitMap: Bag = {
    hasTitle: false, title: "", summary: "The map. The property list beside it holds the same places.", aria: "Map", cardCls: "", dragCls: "", status: "", legend: [],
    gSty: hidden, streetSty: hidden, roadSty: hidden, bandSty: hidden, hailSty: hidden, windSty: hidden, aerialSty: hidden,
    streetP: state.aerial ? "false" : "true", aerialP: state.aerial ? "true" : "false", maxed: true, minned: true, aerial: false, office: false,
  };

  return {
    // The shell's frame: safe defaults, then the office layout's own values, then the keys this page's state decides.
    shPageOk: true, shPageDenied: false, shPermTitle: "", shPermText: "", shPermLink: "", shPermHref: "", shx: {}, shOpen: {}, kitAnch: "", kitChips: {}, shMenuKey: noop,
    ...shell, shp, shCloseBtn: closeTop,

    // Header
    pgDateLine: now ? dateLine(now, zone) : "", pgAsOf: false, pgAsOfText: now ? `As of ${clockText(now, zone)}` : "",
    // New lead (lead.create only) hands off to the old map page (A29 sheet is not on main). The board draws "Place a pin" under the same switch, so it hands off too.
    // No pin is placed here: pgPin stays off and the pin overlay never draws.
    pgCanLead: canLead, pgNewLead: canLead ? actions.newLead : noop, pgPlacePin: canLead ? actions.newLead : noop, pgPinP: "false",

    // Search
    pgQ: state.query, pgQIn: (e?: Ev) => actions.search(e?.target?.value ?? ""),
    pgQKey: (e?: Ev) => {
      if (e?.key === "Enter" && res.length && !searchDown) { e.preventDefault?.(); actions.openProperty(hits[0]!.p.id); }
      else if (e?.key === "Escape" && state.query) { e.preventDefault?.(); e.stopPropagation?.(); actions.search(""); }
    },
    pgSearchDown: searchDown, pgHasRes: res.length > 0, pgRes: res, pgNoRes: !searchDown && ok(propsLoad) && q.length >= 2 && res.length === 0,

    // Tabs
    pgTabP: state.tab === "storms" ? "false" : "true", pgTabS: state.tab === "storms" ? "true" : "false", pgTabPi: state.tab === "storms" ? "-1" : "0", pgTabSi: state.tab === "storms" ? "0" : "-1",
    pgHideP: state.tab === "storms", pgHideS: state.tab !== "storms", pgTabProps: () => goTab("props"), pgTabStorms: () => goTab("storms"),
    pgTabKey: (e?: Ev) => { if (!e?.key || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return; e.preventDefault?.(); goTab(e.key === "Home" ? "props" : e.key === "End" ? "storms" : state.tab === "storms" ? "props" : "storms"); },

    // Properties
    pgCount: ok(propsLoad) ? ` (${props.length})` : "", pgReady: ok(propsLoad) && props.length > 0, pgCards: cards, pgFirst: ok(propsLoad) && props.length === 0,
    pgFirstT: canLead ? "No properties yet. New lead adds the first one." : "No properties yet.", pgLoading: propsLoad.status === "loading", pgUnavailable: failed(propsLoad),
    pgRetry: actions.retry, pgMsg: state.message,

    // Storms
    pgDayCount: ok(data.stormDays) ? ` (${days.length})` : "", pgDefX: popup === "PG-DAYDEF" ? "true" : "false", pgDayDef: () => actions.open("PG-DAYDEF"),
    pgKindT: (["Hail", "Wind", "Tornado"] as const).map((k) => ({ label: k, on: state.kinds[k] ? "true" : "false", go: () => actions.toggleKind(k) })),
    pgPerT: (["30 days", "12 months", "5 years"] as const).map((p) => ({ label: p, on: state.period === p ? "true" : "false", go: () => { if (state.period !== p) actions.setPeriod(p); } })),
    pgSizeT: (["Any size", "1 in or more", "1.75 in or more"] as const).map((s) => ({ label: s, on: state.size === s ? "true" : "false", go: () => { if (state.size !== s) actions.setSize(s); } })),
    pgSizeNote: state.kinds.Hail && state.size !== "Any size" && ok(data.stormDays) && data.stormDays.data.days.some((d) => d.hail > 0 && d.largestHail === null) ? "A day whose largest hail size is unknown shows under Any size only." : "",
    pgSReady: ok(data.stormDays) && days.length > 0, pgDayRows: dayRows, pgSEmpty: ok(data.stormDays) && days.length === 0, pgSEmptyT: "No stored storm in this period for these kinds.",
    pgSLoading: data.stormDays.status === "loading", pgSDown: failed(data.stormDays), pgFresh: freshRows,
    pgOn, pgWx, pgDayOff: () => actions.chooseDay(null), pgShowWatched: () => goTab("props"), pgWatchIds: [...ringed.keys()].join(" "), pgRepV, pgUseList: () => goTab("props"),

    // Map area, tools, pin, layers
    kitMapShow: !mapDown, kitMap, kitPaperShow: false, pgMapDown: mapDown, pgFull: state.fullScreen, pgWrapCls: wrapCls, pgAerQ,
    pgPin: false, pgPinTap: noop, pgPinCancel: noop,
    pgMe: state.me === "shown", pgMeOff: state.me === "refused", pgNoCol: false, pgLayers,
    pgLocYes: actions.locate, pgLocNo: () => actions.open(null),
    pgDir: dirPoint && actions.directions ? () => actions.directions!(dirPoint) : noop, // the page opens the person's maps app at the point; no name or address is sent
    pgIndexLine, pgCredits: () => actions.open("PG-CREDITS"), pgCredX: popup === "PG-CREDITS" ? "true" : "false", pgCreditRows: creditRows,

    // Property panel
    pgP, pgUnwatch: canLead && watchedId ? () => actions.unwatch(watchedId) : noop,
    pgTagOpen: state.tagOpen && canTag, pgTagX: state.tagOpen ? "true" : "false", pgTags: pgP.tags as Bag[], pgTagTog: canTag ? actions.toggleTagMenu : noop,
    pgCitySite: noop, // no City link in the drawer answer (only the action id): the button is hidden by the page (MapsPage, PageCss), never a dead button
  };
}
