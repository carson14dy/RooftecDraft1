// Canvass (A42b): the values the generated board's Page(v) and PageAfter(v) read (app/ui/generated/_pages/Canvass.tsx, with the KitMap box it embeds),
// built from the server's own answers. A pure builder: no request, no hook, no DOM, no clock of its own (the page passes `state.now`). It never imports
// app/ui/legacy, fixtures/canvas or draft/; the key table is docs/tasks/A42-canvass-keys.md, the shapes are types.ts. Wording follows the design logic
// (once app/ui/legacy/Canvass.logic.ts, now the sample board's app/sample/canvass-design.ts, pageVals), copied here and not imported; tests/unit/canvass-parity.test.ts keeps the two from drifting.
//
// A part with no server source sets its has-flag false and draws no sample rows. Unknown is never zero or blank: it reads "unknown".
// Roles: the Owner or an Admin manages (assign up to 500, save the map view as a territory, retire a territory, licences, the CSV); the Project manager and
// Sales record door results and notes and manage nothing; the General contractor only reads (no Do not knock tile or status); Crew never reach the page.
// A control the server lacks is not drawn: saving a territory is "This map view" only (the server stores a box). Renaming or re-assigning one has no control
// anywhere (the server's PATCH /territories/:id takes a name and assignedTo, but no board or old screen offers them); the board's design waits for Carson.
// Every sentence the page builds goes through `S(text, ...values)`: one row in public/words/en.json and es.json (a literal, so the tests can find it).
// Nothing here calls, texts or mails anyone: no phone, text or mail link value is ever built.
import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import { dateLine, dayLabel } from "../maps/values";
import { CANVASS_ORDER, type CanvassActions, type CanvassData, type CanvassLoad, type CanvassState, type CanvassStatus, type SelectionBuilding, type SelectionBody } from "./types";

const UNKNOWN = "unknown";
const DEFAULT_ZONE = "America/Chicago";
/** The most buildings one assignment takes (server SELECTION_LIMIT; the 501st is refused in the route). */
export const ASSIGN_LIMIT = 500;
/** The board lists this many rows however many the selection holds. */
export const LIST_ROWS = 100;
const noop = () => {};
type Ev = { target?: { value?: string } } | undefined;

/** A sentence with its value markers ({1}, {2}) filled. The English text is the word row's key text (public/words/*.json): keep it a string literal. */
const S = (text: string, ...values: Array<string | number>): string => text.replace(/\{(\d)\}/g, (_m, i: string) => String(values[Number(i) - 1] ?? UNKNOWN));
const fmt = (n: number) => Number(n).toLocaleString("en-US");

/** The door results as the board words them, in the board's order (kit-s0 .. kit-s6). Rows: app.canvass-result-*. */
export const STATUS_LABEL: Readonly<Record<CanvassStatus, string>> = {
  not_visited: "Not visited", no_answer: "No answer", not_interested: "Not interested", interested: "Interested", inspection_booked: "Inspection booked", do_not_knock: "Do not knock", come_back: "Come back",
};

// ---------- the viewer's rights (permissions.md; server canvass.read, canvass.record, canvass.manage) ----------

export interface CanvassRights {
  /** canvass.manage: the Owner or an Admin. */
  manage: boolean;
  /** canvass.record: the Owner or an Admin, the Project manager and Sales. */
  record: boolean;
  /** canvass.read, read only: the General contractor (no Do not knock, no note box, no assign). */
  readOnly: boolean;
  /** Crew are refused at the route; the page never renders for them. */
  refused: boolean;
}
export function canvassRights(viewer: Pick<Viewer, "role">): CanvassRights {
  const r = viewer.role;
  return { manage: r === "owner_admin", record: r === "owner_admin" || r === "project_manager" || r === "estimator", readOnly: r === "general_contractor", refused: r === "crew" };
}

// ---------- days and the zone ----------

const validZone = (z: string | undefined) => { try { if (!z) return DEFAULT_ZONE; new Intl.DateTimeFormat("en-US", { timeZone: z }); return z; } catch { return DEFAULT_ZONE; } };
/** The zone's plain name ("Central"). */
export function zoneName(zone?: string): string {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: validZone(zone), timeZoneName: "long" }).formatToParts(new Date("2026-01-15T12:00:00Z")).find((x) => x.type === "timeZoneName")?.value ?? "";
  return p.replace(/ (Standard|Daylight) Time$/, "");
}
const todayIn = (now: Date, zone?: string): string => {
  const p = new Map(new Intl.DateTimeFormat("en-US", { timeZone: validZone(zone), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.get("year")}-${p.get("month")}-${p.get("day")}`;
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 31, 2026" for a YYYY-MM-DD day (the design's form); "unknown" for anything else. */
export function shortDay(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : UNKNOWN;
}
/** The last day a person typed ("Dec 31, 2026", "December 31 2026" or "2026-12-31") as YYYY-MM-DD, or null when it is not a real day between 2000 and 2100. */
export function parseLastDay(text: string): string | null {
  const s = String(text ?? "").trim();
  let y: number, mo: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const named = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (iso) { y = Number(iso[1]); mo = Number(iso[2]); d = Number(iso[3]); }
  else if (named) {
    mo = MONTHS.findIndex((m) => m.toLowerCase() === named[1]!.slice(0, 3).toLowerCase()) + 1;
    if (mo === 0) return null;
    y = Number(named[3]); d = Number(named[2]);
  } else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (y < 2000 || y > 2100 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
/** What is wrong with a licence form, in the board's words, or "". The number is 2 to 40 characters (server rule). */
export function licenceProblem(numberText: string, lastDayText: string): string {
  const n = String(numberText ?? "").trim();
  if (n.length < 2 || n.length > 40) return S("Enter the license number.");
  if (parseLastDay(lastDayText) === null) return S("Enter the last day, like Dec 31, 2026.");
  return "";
}

type LicenceState = "on" | "ended" | "none";
function licenceState(number: string | null, expiresOn: string | null, now: Date | null, zone?: string): LicenceState {
  if (!number) return "none";
  return expiresOn && now && expiresOn < todayIn(now, zone) ? "ended" : "on";
}
/** The last day of a license that has ended, without the year: "Jun 30". */
const endedDay = (expiresOn: string | null): string => shortDay(expiresOn).replace(/, \d{4}$/, "");
const licenceWords = (st: LicenceState, expiresOn: string | null): string => (st === "none" ? S("not on file") : st === "ended" ? S("license ended {1}", endedDay(expiresOn)) : expiresOn ? S("on file through {1}", shortDay(expiresOn)) : S("on file"));

// ---------- loads ----------

const ok = <T>(l: CanvassLoad<T>): l is { status: "ok"; data: T } => l.status === "ok";
const failed = (l: CanvassLoad<unknown>) => l.status === "unavailable" || l.status === "denied";
/** "2025-05" is "May 2025"; any other release text stays as the server wrote it. */
const releaseWords = (release: string): string => { const m = /^(\d{4})-(\d{2})$/.exec(release); return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(m[2]) - 1]} ${m[1]}` : release; };

/** The page's own actions the contract lacks, used when the page gives them (CanvassPage may add them; without them the values fall back to the contract's). */
export interface CanvassActionsExtra {
  /** Opens PG-WD for this member (the contract's `open("PG-WD")` cannot say whose licence). */
  openWithdraw?(membershipId: string): void;
  /** Shows a licence form's refusal under its row. */
  setLicError?(membershipId: string, text: string): void;
}

/** The shell's own keys the office layout passes (popups, menus, the page's role check), with safe defaults. */
const SHELL_KEY = /^(sh|kitAnch$|kitChips$|\$link$)/;

/** Every key Page and PageAfter read, and the KitMap box's own keys. `office` carries the shell's keys through (sh*, kitAnch, kitChips, $link). */
export function canvassValues(viewer: Viewer, data: CanvassData, state: CanvassState, actions: CanvassActions, office?: Readonly<Record<string, unknown>>): Bag {
  const rights = canvassRights(viewer);
  const { manage, readOnly } = rights;
  const zone = viewer.timeZone;
  const now = state.now;
  const extra = actions as CanvassActions & CanvassActionsExtra;
  const shell = Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => SHELL_KEY.test(k)));
  const offline = Boolean((office as { shOffline?: unknown } | undefined)?.shOffline);

  // ---- who can be named: only what the server's answers carry
  const names = new Map<string, string>();
  if (ok(data.territories)) for (const t of data.territories.data) if (t.assignedTo && t.assignedName) names.set(t.assignedTo, t.assignedName);
  if (ok(data.licences)) for (const c of data.licences.data.canvassers) names.set(c.id, c.name);
  if (ok(data.building)) for (const c of data.building.data.canvassers) names.set(c.id, c.name);

  // ---- the selection
  const selLoad = data.selection;
  const sel: SelectionBody | null = ok(selLoad) ? selLoad.data : null;
  const whole = sel ? CANVASS_ORDER.reduce((t, s) => t + (sel.byStatus[s] ?? 0), 0) : null;
  const seen = (s: CanvassStatus | null) => (readOnly && s === "do_not_knock" ? "" : STATUS_LABEL[s ?? "not_visited"]);
  const filters = new Set([...state.filters].filter((s) => !(readOnly && s === "do_not_knock")));
  const fOn = filters.size > 0;
  const shown = sel ? sel.buildings.length : 0;
  const hasRows = sel !== null && shown > 0;

  const territories = ok(data.territories) ? data.territories.data : [];
  const territory = state.territoryId ? territories.find((t) => t.id === state.territoryId) ?? null : null;

  const lineOf = (): string => {
    if (state.mode === "territory" && !sel) {
      if (failed(data.territories)) return S("The territories cannot be read right now. That is not the same as none.");
      if (ok(data.territories) && territories.length === 0) return S("No territory is active.");
    }
    if (selLoad.status === "loading") return S("Selecting…");
    if (failed(selLoad)) return S("The selection cannot be read right now. That is not the same as none.");
    if (!sel) return state.mode === "view" ? S("Zoom in to select the buildings in view.") : state.mode === "storm" ? S("Choose a storm day.") : S("Choose a territory.");
    if (sel.total === 0) return S("{1}: no residential buildings.", sel.label);
    if (sel.total === 1) return S("{1}: 1 residential building, all listed.", sel.label);
    return sel.total > shown || shown > LIST_ROWS ? S("{1}: {2} residential buildings, the first 100 listed.", sel.label, fmt(sel.total)) : S("{1}: {2} residential buildings, all listed.", sel.label, fmt(sel.total));
  };

  const tiles = CANVASS_ORDER.filter((s) => !(readOnly && s === "do_not_knock")).map((s) => {
    const i = CANVASS_ORDER.indexOf(s);
    const count = sel ? sel.byStatus[s] ?? 0 : null;
    return {
      label: STATUS_LABEL[s], dot: `kit-dot kit-s${i}`, on: filters.has(s) ? "true" : "false",
      n: count !== null ? fmt(count) : selLoad.status === "loading" ? "…" : UNKNOWN, cls: count === 0 ? " is-zero" : "", go: () => actions.toggleFilter(s),
    };
  });

  const noteWords = (n: number) => (n === 0 ? S("no notes on file") : n === 1 ? S("1 note on file") : S("{1} notes on file", fmt(n)));
  const whoWords = (b: SelectionBuilding) => (b.assignedTo === null ? S("not assigned") : names.has(b.assignedTo) ? S("assigned to {1}", names.get(b.assignedTo)!) : S("assigned"));
  const rows = (sel?.buildings ?? []).slice(0, LIST_ROWS).map((b) => {
    // The server answers a Do not knock building to a role that is not shown it with no status and no words: that is drawn as not shown, never as "Not visited".
    const st = b.status === null && b.statusWords === "" ? "" : seen(b.status);
    const at = [b.lat.toFixed(3), b.lng.toFixed(3)] as const;
    return {
      id: b.id.slice(0, 8), bid: `pg-row-${b.id}`,
      label: b.primaryUse ? S("{1} near {2}, {3}", b.primaryUse, ...at) : S("Residential building near {1}, {2}", ...at),
      status: st, extra: "", dot: st ? `kit-dot kit-s${CANVASS_ORDER.indexOf(b.status ?? "not_visited")}` : "kit-dot kit-sp",
      foot: b.sqFeet === null ? UNKNOWN : fmt(b.sqFeet), notes: noteWords(b.notes), who: whoWords(b),
      cls: state.selectedBuildingId === b.id ? " is-cur" : "", go: () => actions.openBuilding(b.id),
    };
  });
  const listH = !sel ? S("Buildings")
    : fOn ? (sel.total > LIST_ROWS ? S("Buildings · {1} of {2}, first 100 listed", fmt(sel.total), fmt(whole!)) : S("Buildings · {1} of {2}", fmt(sel.total), fmt(whole!)))
    : sel.total > LIST_ROWS ? S("Buildings · {1}, first 100 listed", fmt(sel.total)) : S("Buildings · {1}", fmt(sel.total));

  // ---- the choices: modes, territory, storm day, distance
  const modes = ([["view", S("This map view")], ["territory", S("A territory")], ["storm", S("Near a storm day")]] as const).map(([m, label]) => ({ label, on: state.mode === m ? "true" : "false", go: () => { if (state.mode !== m) actions.setMode(m); } }));
  const terOpts: Bag[] = territories.map((t) => ({ v: t.id, label: `${t.name} · ${fmt(t.buildings)} · ${t.assignedName ?? S("Nobody")}` }));
  const pgTerOpts = territory ? terOpts : [{ v: "", label: S("Choose a territory") }, ...terOpts];
  const days = ok(data.stormDays) ? data.stormDays.data.days : [];
  const dayOpts: Bag[] = ok(data.stormDays)
    ? days.length === 0 ? [{ v: "", label: S("No stored storm days") }] : [...(state.stormDay && days.some((d) => d.day === state.stormDay) ? [] : [{ v: "", label: S("Choose a storm day") }]), ...days.map((d) => ({ v: d.day, label: dayLabel(d.day) }))]
    : failed(data.stormDays) ? [{ v: "", label: S("Storm days are unavailable") }] : [{ v: "", label: S("Reading the storm days…") }];

  // ---- licences
  const licences = ok(data.licences) ? data.licences.data.canvassers : [];
  const licNeeds = (c: { licenceNumber: string | null; expiresOn: string | null }) => licenceState(c.licenceNumber, c.expiresOn, now, zone) !== "on";
  const myLicence = (): string => {
    if (readOnly) return S("Read only. Owner, Admin, Project manager and Sales record door results and notes.");
    if (rights.refused) return "";
    let st: LicenceState | null = null, exp: string | null = null;
    if (manage) {
      if (failed(data.licences) || data.licences.status === "loading") return S("Your peddler license: unknown.");
      const mine = licences.find((c) => c.id === viewer.id);
      if (!mine) return "";
      st = licenceState(mine.licenceNumber, mine.expiresOn, now, zone); exp = mine.expiresOn;
    } else if (ok(data.building)) {
      const l = data.building.data.me.licence;
      st = l.onFile ? "on" : "none"; exp = l.expiresOn;
      if (!l.onFile && l.number && l.expiresOn) st = "ended";
    } else return S("Your peddler license: unknown until you open a building.");
    if (st === "ended") return S("Your peddler license ended {1}. A door result needs your peddler license on file.", endedDay(exp));
    return st === "on" ? S("Your peddler license: {1}.", licenceWords(st, exp)) : S("Your peddler license: {1}. A door result needs your peddler license on file.", licenceWords(st, exp));
  };
  const lics = licences.map((c) => {
    const st = licenceState(c.licenceNumber, c.expiresOn, now, zone);
    const form = state.licForm[c.id];
    const numberText = form?.number ?? c.licenceNumber ?? "";
    const dayText = form?.lastDay ?? (c.expiresOn ? shortDay(c.expiresOn) : "");
    const err = state.licError[c.id] ?? (form ? licenceProblem(numberText, dayText) : "");
    return {
      name: c.name, status: licenceWords(st, c.expiresOn), cls: st === "ended" ? "pg-bad" : "", nid: `pg-lic-${c.id}-n`, did: `pg-lic-${c.id}-d`, n: numberText, d: dayText, err,
      badN: /number/.test(err) ? "true" : "false", badD: /last day/.test(err) ? "true" : "false",
      nIn: (e?: Ev) => actions.setLicField(c.id, "number", e?.target?.value ?? ""),
      dIn: (e?: Ev) => actions.setLicField(c.id, "lastDay", e?.target?.value ?? ""),
      save: () => {
        if (!manage || offline || state.busy) return;
        const problem = licenceProblem(numberText, dayText);
        if (problem) { extra.setLicError?.(c.id, problem); return; }
        void actions.saveLicence(c.id, numberText.trim(), parseLastDay(dayText));
      },
      canWd: st !== "none",
      wd: () => { if (!manage) return; if (extra.openWithdraw) extra.openWithdraw(c.id); else actions.open("PG-WD"); },
    };
  });
  const wdWho = state.withdrawId ? licences.find((c) => c.id === state.withdrawId) ?? null : null;

  // ---- the assign box, the territory popup and the file
  const whoOpts: Bag[] = [...(ok(data.licences) ? licences.map((c) => ({ v: c.id, label: c.name })) : []), { v: "", label: S("Nobody") }];
  const whoName = state.assignee ? names.get(state.assignee) ?? null : null;
  const assignDisabled = !hasRows || offline || !ok(data.licences);
  const asgQ = !hasRows ? "" : state.assignee
    ? (shown === 1 ? S("Assign 1 building to {1}?", whoName ?? UNKNOWN) : S("Assign {1} buildings to {2}?", fmt(shown), whoName ?? UNKNOWN))
    : (shown === 1 ? S("Clear who is assigned on 1 building?") : S("Clear who is assigned on {1} buildings?", fmt(shown)));
  const box = state.view ? { west: state.view.west, south: state.view.south, east: state.view.east, north: state.view.north } : null;
  const canSaveTerritory = manage && state.mode === "view" && box !== null && hasRows && !offline;
  const terWhat = whole === null || state.mode !== "view" ? S("This map view: the box on screen becomes the territory.")
    : whole === 1 ? S("This map view: the box on screen becomes the territory, 1 building in it now.") : S("This map view: the box on screen becomes the territory, {1} buildings in it now.", fmt(whole));

  const source = ok(data.source) ? data.source.data.sources.find((s) => s.residential > 0) ?? data.source.data.sources[0] ?? null : null;
  const index = source ? { release: source.release ? releaseWords(source.release) : null, residential: source.residential, credit: source.credit } : null;
  const indexLine = !index ? S("The building index: release unknown")
    : index.release ? S("{1} residential buildings in the index, {2} release, incomplete and without addresses.", fmt(index.residential), index.release)
      : S("{1} residential buildings in the index, release unknown, incomplete and without addresses.", fmt(index.residential));

  // ---- popups, the close button
  const popup = state.popup;
  const closeTop = () => { if (state.popup !== null) actions.open(null); else actions.closeBuilding(); };
  const shp = { ...((office?.shp as Bag | undefined) ?? {}), PGASSIGN: popup === "PG-ASSIGN", PGTERR: popup === "PG-TERR", PGRETIRE: popup === "PG-RETIRE", PGWD: popup === "PG-WD", PGCSV: popup === "PG-CSV" };

  // ---- the filter classes the design's sample dots use (the real dots are the host's `statusFilter`)
  const wrapCls = (state.selectedBuildingId !== null ? " is-drawer" : "") + (fOn ? " pg-f" + CANVASS_ORDER.map((s, i) => (filters.has(s) ? ` pg-f${i}` : "")).join("") : "");

  // The KitMap box under the production map: no pins, labels, paths, tools or handlers (types.ts MapHostMount).
  const mapDown = state.mapFailure !== null;
  const hidden = "display:none";
  const kitMap: Bag = {
    hasTitle: false, title: "", summary: S("The map. The building list beside it holds the same buildings."), aria: "Map", cardCls: "", dragCls: "", status: "", legend: [],
    gSty: hidden, streetSty: hidden, roadSty: hidden, bandSty: hidden, hailSty: hidden, windSty: hidden, aerialSty: hidden,
    streetP: "true", aerialP: "false", maxed: true, minned: true, aerial: false, office: false,
  };

  return {
    // The shell's frame: safe defaults, then the office layout's own values, then the keys this page's state decides.
    shPageOk: true, shPageDenied: false, shPermTitle: "", shPermText: "", shPermLink: "", shPermHref: "", shx: {}, shOpen: {}, kitAnch: "", kitChips: {}, shMenuKey: noop,
    ...shell, shp, shCloseBtn: closeTop, shScrim: closeTop,
    ...(rights.refused ? { shPageOk: false, shPageDenied: true } : {}),

    // Header
    pgDateLine: now ? dateLine(now, zone) : "", pgAsOf: false, pgAsOfText: "", // no offline cache until A42c
    pgLicHint: S("Type the last day like Dec 31, 2026. A license counts through its last day, {1} time.", zoneName(zone)),
    pgIndexLine: indexLine,

    // Choose doors
    pgWrapCls: wrapCls, pgModes: modes,
    pgIsTer: state.mode === "territory" && ok(data.territories) && territories.length > 0, pgTer: territory?.id ?? "", pgTerOpts,
    pgTerIn: (e?: Ev) => { const v = e?.target?.value ?? ""; if (v && v !== state.territoryId) actions.chooseTerritory(v); },
    pgIsStorm: state.mode === "storm", pgDay: state.stormDay && days.some((d) => d.day === state.stormDay) ? state.stormDay : "", pgDayOpts: dayOpts,
    pgDayIn: (e?: Ev) => { const v = e?.target?.value ?? ""; if (v && v !== state.stormDay) actions.chooseStormDay(v); },
    pgKms: ([0.5, 1, 3] as const).map((k) => ({ label: `${k} km`, on: state.km === k ? "true" : "false", go: () => { if (state.km !== k) actions.setKm(k); } })),
    pgLine: lineOf(), pgMyLic: myLicence(),

    // Door results
    pgTiles: tiles, pgFOn: fOn, pgFAll: actions.clearFilters,
    // off: no recorder in a selection row, so no door counts by person (no sample names)
    pgDcOn: false, pgDc: [], pgDcNote: "",

    // The list
    pgListH: listH, pgRows: rows, pgListOn: hasRows,
    pgListNone: sel !== null && shown === 0,
    pgNoneText: fOn ? S("No building in this selection has that door result.") : S("No residential buildings in this selection."),
    pgLoading: selLoad.status === "loading", pgUnavailable: failed(selLoad), pgRetry: actions.retry,

    // Owner tools (canvass.manage)
    pgOwner: manage, pgOff: offline, pgSelNone: !hasRows, pgSelOff: assignDisabled,
    pgWhoOpts: whoOpts, pgAsg: state.assignee, pgAsgIn: (e?: Ev) => actions.setAssignee(e?.target?.value ?? ""),
    pgAsgLab: sel ? S("Assign the {1} selected to", fmt(shown)) : S("Assign the selected buildings to"),
    pgAsgGo: () => { if (manage && !assignDisabled) actions.open("PG-ASSIGN"); },
    pgAsgQ: asgQ,
    pgAsgCap: sel && sel.total > sel.shown ? S("Assigning covers the first {1} of {2}. A request takes 500 at most: the 501st building and later are left as they are.", fmt(sel.shown), fmt(sel.total)) : "",
    pgAsgDo: () => {
      if (!manage || offline || state.busy || !sel || shown === 0 || shown > ASSIGN_LIMIT) return;
      void actions.assignSelection(sel.buildings.map((b) => b.id), state.assignee || null);
    },

    // Save this view as a territory: "This map view" only (the server stores a box)
    pgTerOpen: () => { if (canSaveTerritory) actions.open("PG-TERR"); },
    pgTerWhat: terWhat, pgTerF: { name: state.terForm.name, who: state.terForm.who }, pgTerE: state.terError, pgTerBad: state.terError ? "true" : "false",
    pgTerName: (e?: Ev) => actions.setTerritoryField("name", e?.target?.value ?? ""), pgTerWho: (e?: Ev) => actions.setTerritoryField("who", e?.target?.value ?? ""),
    pgTerSave: () => {
      if (!canSaveTerritory || state.busy || !box) return;
      void actions.createTerritory({ name: state.terForm.name.trim(), box, assignedTo: state.terForm.who || null });
    },

    // Retire a territory
    pgCanRetire: manage && state.mode === "territory" && territory !== null,
    pgRetQ: territory ? S("Retire {1}? It stays in the records but leaves the list.", territory.name) : "",
    pgRetOpen: () => { if (manage && state.mode === "territory" && territory) actions.open("PG-RETIRE"); },
    pgRetDo: () => { if (!manage || offline || state.busy || !territory) return; void actions.retireTerritory(territory.id, territory.revision); },

    // Peddler licences
    pgLicX: state.licOpen ? "true" : "false", pgLicOpen: manage && state.licOpen, pgLicTog: actions.toggleLicences,
    pgLicSum: ok(data.licences) ? (licences.filter(licNeeds).length > 0 ? S("{1} without one", licences.filter(licNeeds).length) : S("all on file")) : UNKNOWN,
    pgLics: lics,
    pgWdQ: wdWho ? S("Withdraw {1}’s peddler license? Door results stop for {1} until a new one is saved.", wdWho.name) : "",
    pgWdDo: () => { if (!manage || offline || state.busy || !wdWho) return; void actions.saveLicence(wdWho.id, null, null); },

    // The canvass CSV: the company's whole file (canvassCsv in packages/domain/src/canvass.ts), not the selection
    pgCsvOpen: () => { if (manage) actions.open("PG-CSV"); },
    pgCsvWhat: S("Every building your company has a canvass record on, one row each. The whole company's file, not this selection. Columns: building_id, latitude, longitude, status, status_words, dnk_reason, status_at, assigned_to, notes, last_activity_at."),
    pgCsvResult: S("Door result: status, status_words, dnk_reason (the Do not knock reason) and status_at (when it was recorded)"),
    pgCsvNotes: S("How many notes it has (notes) and the last activity time (last_activity_at)"),
    pgCsvCredit: S("A last line: Building locations, {1}. Index release: {2}.", index?.credit || UNKNOWN, index?.release ?? UNKNOWN),
    pgCsvNever: S("No owner names, phones or emails"),
    pgCsvOff: offline, pgCsvLabel: S("Download"),
    pgCsvDo: () => { if (!manage || offline) return; void actions.exportCsv(); },

    // The map box under the production map
    kitMapShow: !mapDown, kitMap, kitPaperShow: false,
  };
}
