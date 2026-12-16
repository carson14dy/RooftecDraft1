// The building drawer's values (A42b): the keys the shell's sheet P-101 (the building drawer, "Canvassing" section) and P-100 (Do not knock) read, built
// from the server's own answers: GET /api/canvass/buildings/:id (status, history, behaviours, assignment, directions) and the A41 drawer
// GET /api/maps/buildings/:id/drawer (owner line, City data, storms). Pure: no request, no hook, no DOM, no clock of its own. /maps can reuse it later.
//
// What it never does: derive an owner line (the drawer answer's `owner` is drawn as given and its absence draws nothing), call, text or mail anyone,
// or turn an unread answer into "none" (invariant 6). Fixed sentences about a person are not here: the assigner is named by role.
import { BUILDING_INDEX_WORDS, CANVASS_WORDS, directionsLinks } from "@rooftec/domain";

import type { Bag } from "../../ui/runtime";
import { kitLive } from "../../shell/kit-text";
import type { DrawerBody, DrawerPermit } from "../maps/types";
import { CANVASS_ORDER, type BuildingCanvassBody, type CanvassEvent, type CanvassLoad, type CanvassStatus, type DnkReason, type SelectionBuilding } from "../canvass/types";

const UNKNOWN = "unknown";

/** canvass.record: the Owner or an Admin, the Project manager and Sales (stored as estimator). The General contractor reads only; Crew never get here. */
export const mayRecord = (role: string | undefined): boolean => role === "owner_admin" || role === "project_manager" || role === "estimator";
/** lead.create is held by the same three roles. */
export const mayLead = mayRecord;

/** The page the person is on: its path and its own hash (#building=…, #territory=…), which a hand-off keeps. */
export interface PageHere { pathname: string; hash: string }

/**
 * Where Start a lead goes (A29): the same page with `?new=lead`, which the office layout reads on any office page (routes/_office.tsx) to open New lead (P-15).
 * It carries only the building id, its point and the City site address the drawer already shows (never an owner field), and keeps the page's hash.
 */
export function leadTarget(here: PageHere, buildingId: string | null, point: { lat: number; lng: number } | null, address?: string | null): string {
  const q = new URLSearchParams({ new: "lead" });
  if (buildingId) q.set("building", buildingId);
  if (buildingId && point && Number.isFinite(point.lat) && Number.isFinite(point.lng)) { q.set("lat", String(point.lat)); q.set("lng", String(point.lng)); }
  const a = (address ?? "").trim();
  if (buildingId && a) q.set("address", a);
  return `${here.pathname}?${q.toString()}${here.hash}`;
}

/** The City parcel's site address the drawer shows ("" when the answer has none: the key is absent for a role that may not read it). */
export const parcelSite = (dr: { parcel?: { address: string | null } } | null | undefined): string => (typeof dr?.parcel?.address === "string" ? dr.parcel.address.trim() : "");

/** The link that opens the person's own maps app: Apple's on an Apple device, else Google's. Only the building's coordinates are in either. */
export function directionsUrl(links: { apple: string; google: string }, userAgent: string): string {
  return /iPhone|iPad|iPod|Macintosh/i.test(userAgent) ? links.apple : links.google;
}

const NOTE_CONTACT = /@|\d{3}[\s.-]?\d{4}/;
/** The note box's own refusal, before anything is sent (the design's words). "" when the note may be sent. */
export function noteProblem(text: string): string {
  const n = text.trim();
  if (!n) return "Write the note first.";
  if (n.length > 1000) return "A note is 1000 characters or fewer.";
  if (NOTE_CONTACT.test(n)) return "Take out the phone or email. Notes hold what you saw, not who lives there.";
  return "";
}

// ---------- small words ----------

/** "Nov 16, 3:04 pm" in the company's zone; "unknown time" for a stamp that does not parse. */
export function whenWords(iso: string | null | undefined, zone: string): string {
  if (!iso) return "unknown time";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown time";
  const fmt = (timeZone: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(d);
  try {
    return fmt(zone);
  } catch {
    return fmt("America/Chicago");
  }
}

/** A date such as the imagery date: "May 3, 2025" for YYYY-MM-DD (read as a calendar day, no zone), the source's own text otherwise, "unknown" when none. */
export function dayWords(s: string | null | undefined): string {
  if (!s) return UNKNOWN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return s;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? s : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);
}

const ok = <T,>(l: CanvassLoad<T>): l is { status: "ok"; data: T } => l.status === "ok";
const sentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);
const fmtPoint = (n: number): string => n.toFixed(3);

/** The short id: the first 8 characters of the uuid (the design's "b-es-001" is sample text). */
export const shortId = (id: string): string => id.slice(0, 8);

// ---------- P-101 ----------

export interface DrawerActions {
  /** A door result other than Do not knock (one POST). */
  record(status: CanvassStatus): void;
  /** Do not knock: the page opens P-100. */
  openDnk(): void;
  setNote(text: string): void;
  /** The note that passed noteProblem(), trimmed. */
  saveNote(text: string): void;
  noteError(message: string): void;
  /** "" clears (Nobody). */
  assign(membershipId: string | null): void;
  /** Start a lead here: the page navigates to leadTarget(): New lead opens on the same page. */
  lead(): void;
  /** Open this link in the person's maps app. */
  directions(links: { apple: string; google: string }): void;
}

export interface DrawerIn {
  buildingId: string;
  role: string | undefined;
  /** The company's time zone, for the times in the history. */
  timeZone: string;
  /** GET /api/canvass/buildings/:id */
  canvass: CanvassLoad<BuildingCanvassBody>;
  /** GET /api/maps/buildings/:id/drawer (the A41 answer, filtered by the server for this role). */
  drawer: CanvassLoad<DrawerBody>;
  /** The row the building was opened from, for what the drawer answer has not arrived with (its point, its class and its footprint). */
  row: SelectionBuilding | null;
  note: string;
  noteErr: string;
  busy: boolean;
  /** Gates 3: the server's warning sentence for Not visited over a recorded door, once the first tap was answered with it; the second tap is the Acknowledge. */
  nvWarn?: string | null;
  act: DrawerActions;
}

const permitRows = (permits: readonly DrawerPermit[]): Bag[] =>
  permits.map((p) => {
    const done = typeof p.completedOn === "string" ? `finaled ${p.completedOn}` : typeof p.status === "string" ? p.status : "";
    const credit = typeof p.credit === "string" ? p.credit : "";
    const desc = typeof p.description === "string" && p.description.trim() ? p.description : typeof p.descriptionQuoted === "string" && p.descriptionQuoted.trim() ? p.descriptionQuoted : "No description";
    // The contractor's name arrives only for the Owner and Admins (the key is absent for everyone else).
    const contractor = "contractorName" in p ? `Contractor on the permit: ${typeof p.contractorName === "string" && p.contractorName.trim() ? p.contractorName : UNKNOWN}` : "";
    return { tag: typeof p.tag === "string" && p.tag ? p.tag : "Permit", desc, meta: [typeof p.record === "string" ? p.record : "City permit record", done, credit, ...p.flags].filter(Boolean).join(" · "), contractor, review: "", canTag: false };
  });

function historyLines(events: readonly CanvassEvent[], seeDnk: boolean, zone: string): Array<{ t: string }> {
  return events
    .filter((e) => seeDnk || e.status !== "do_not_knock")
    .slice(0, 10)
    .map((e) => {
      const tail = `${e.by} · ${whenWords(e.at, zone)}`;
      if (e.kind === "note") return { t: `Note: ${e.note ?? ""} · ${tail}` };
      if (e.kind === "assign") return { t: `${e.assignedTo ? `Assigned to ${e.assignedName ?? "a member"}` : "Assignment cleared"} · ${tail}` };
      const why = e.status === "do_not_knock" ? ` (${e.dnkReasonWords ?? "reason not recorded"})` : "";
      return { t: `${e.statusWords ?? "A result"}${why} · ${tail}` };
    });
}

/**
 * P-101. Everything the sheet reads that the page has not set: kitOn.P101, kitBd, the six holes, the buttons and the note field.
 * The tiles are drawn only to a role that records; the General contractor sees the record, the history and the City data, never a tile, a note box
 * or an assign box, and is never told of Do not knock (D113.2).
 */
export function drawerBag(i: DrawerIn): Bag {
  const body = ok(i.canvass) ? i.canvass.data : null;
  const dr = ok(i.drawer) ? i.drawer.data : null;
  const seeDnk = i.role !== "general_contractor";
  const canRecord = mayRecord(i.role);
  const current: CanvassStatus = body?.status ?? "not_visited";
  const locked = body?.status === "do_not_knock";
  const onFile = body?.me.licence.onFile ?? false;
  const canManage = body?.me.canManage === true && i.role === "owner_admin";
  const point = dr ? { lat: dr.building.lat, lng: dr.building.lng } : i.row ? { lat: i.row.lat, lng: i.row.lng } : null;
  const links = body?.directions ?? (point ? directionsLinks(point.lat, point.lng) : null);
  const sq = dr?.building.sqFeet ?? i.row?.sqFeet ?? null;
  const use = i.row?.primaryUse ?? dr?.building.primaryUse ?? null;
  const hist = dr?.history;
  const prop = dr?.properties[0] ?? null;

  const chip = body
    ? locked && !seeDnk
      ? ""
      : [body.statusWords, body.statusAt ? whenWords(body.statusAt, i.timeZone) : "", body.assignedTo ? `assigned to ${body.assignedName ?? "a member"}` : "not assigned"].filter(Boolean).join(" · ")
    : i.canvass.status === "denied" ? "Door record: not available to your role" : i.canvass.status === "unavailable" ? "Door record: unknown, it could not be read" : "Reading the door record…";

  const why: Array<{ t: string }> = [];
  if (body && canRecord && !locked) {
    if (!onFile) why.push({ t: "A door result needs your peddler license on file." });
    if (i.nvWarn) why.push({ t: `${i.nvWarn} Tap Not visited again to Acknowledge.` });
  }
  const tiles = body && canRecord && !locked
    ? CANVASS_ORDER.map((id) => {
        const b = body.statuses.find((s) => s.id === id);
        const index = CANVASS_ORDER.indexOf(id);
        const dnk = b?.locksBuilding === true;
        // Legal 1 part 3 (a licence-less result warns) and gates 3 ("Not visited" over a result warns): no tile is off for a rule; the server asks to acknowledge.
        const off = i.busy || b === undefined;
        return {
          id: dnk ? "kit-dnk-b" : `kit-tile-${index}`, label: b?.words ?? id, dot: `kit-dot kit-s${index}`, pressed: current === id ? "true" : "false", popup: dnk ? "dialog" : "false", off,
          go: () => { if (current === id || off) return; if (dnk) i.act.openDnk(); else i.act.record(id); },
        };
      })
    : [];

  const ownerLine = dr?.owner?.line;
  const assigned = body?.assignedTo ?? null;
  const known = new Set((body?.canvassers ?? []).map((c) => c.id));
  const assignOpts = [
    { v: "", label: "Nobody" },
    ...(body?.canvassers ?? []).map((c) => ({ v: c.id, label: c.name })),
    ...(assigned && !known.has(assigned) ? [{ v: assigned, label: `${body?.assignedName ?? "A member"} · access ended` }] : []),
  ];
  const lines = body ? historyLines(body.history, seeDnk, i.timeZone) : [];
  const storm = dr?.storm ?? null;
  const prov = hist ? [typeof hist.cityDataAsOfText === "string" ? hist.cityDataAsOfText : "", typeof hist.credit === "string" ? hist.credit : ""].filter(Boolean).join(" · ") : "";
  const cityLine = `${prov ? sentence(`${/as of/i.test(prov) ? "" : "City data as of: "}${prov}`) : "City data as of: unknown."} Roof age is inferred and never printed on a customer paper.`;
  const parcelAddr = typeof dr?.parcel?.address === "string" ? dr.parcel.address.trim() : "";
  const kitBd: Bag = {
    id: shortId(i.buildingId),
    label: `${use ?? "Residential building"}${point ? ` near ${fmtPoint(point.lat)}, ${fmtPoint(point.lng)}` : ""}`,
    foot: sq === null ? UNKNOWN : sq.toLocaleString("en-US"),
    age: hist ? hist.roofAgeLine : "Roof age (inferred): unknown",
    ownerOn: dr?.owner !== undefined && i.role !== "general_contractor",
    owner: typeof ownerLine === "string" ? ownerLine.replace(/^Owner on record: /, "") : UNKNOWN,
    occ: dr?.owner?.occupiedLine ?? "occupancy unknown",
    hasProp: prop !== null, propHref: prop ? `/properties/${prop.id}` : "/maps",
    canLead: mayLead(i.role) && prop === null,
    props: !dr ? "Your properties here: unknown." : prop ? `Your properties here: ${dr.properties.map((p) => p.addressLine?.trim() || "address unknown").join("; ")}.` : "None of your properties is at this building.",
    storms: storm ? (storm.days.length ? storm.days.map((d) => ({ t: d.words })) : [{ t: storm.emptyText ?? "No storm report near this building." }]) : [{ t: "Storm days here: unknown." }],
    permits: permitRows(hist?.permits ?? []), noPermit: hist?.state === "no_record", cityLine,
    chip, dnk: locked && seeDnk, dnkWhy: locked && seeDnk ? `Reason: ${body?.dnkReasonWords ?? "reason not recorded"}.` : "",
    held: false, heldLine: "",
    tilesOn: tiles.length > 0, tiles, why: tiles.length > 0 ? why : [], back: false,
    write: body !== null && canRecord && !locked,
    canAssign: canManage, assign: assigned ?? "", assignOpts,
    noAssign: body !== null && !canManage, assignName: assigned ? body?.assignedName ?? "a member" : "nobody",
    histOn: body !== null, hist: lines.length ? lines : [{ t: "No door result yet." }],
  };
  return {
    ...kitLive(null),
    kitOn: { P101: true },
    kitBd,
    kitBdAddrLine: parcelAddr ? `${parcelAddr} (City parcel)` : UNKNOWN,
    kitBdClass: dr ? dr.building.words.use || UNKNOWN : UNKNOWN,
    kitBdImagery: dayWords(dr?.building.imageDate),
    kitBdRadarLine: storm ? storm.coverageLine : "Radar and report history: unknown.",
    kitBdAssignWho: ". The Owner or an Admin assigns buildings.",
    kitBdNoAddr: [body?.words.notALead ?? CANVASS_WORDS.notALead, BUILDING_INDEX_WORDS.noAddress, BUILDING_INDEX_WORDS.footprint, BUILDING_INDEX_WORDS.incomplete].join(" "),
    kitBdLead: () => i.act.lead(),
    kitBdDir: () => { if (links) i.act.directions(links); },
    kitBdCity: () => undefined,
    kitBdBack: () => undefined,
    kitBdNote: () => { const p = noteProblem(i.note); if (p) i.act.noteError(p); else i.act.saveNote(i.note.trim()); },
    kitBdAssign: (e: { target?: { value?: string } } | string) => { if (!canManage) return; const v = typeof e === "string" ? e : e?.target?.value ?? ""; i.act.assign(v || null); },
    kitF: { note: i.note, back: "" },
    kitIn: { note: (e: { target?: { value?: string } }) => i.act.setNote(e?.target?.value ?? ""), back: () => undefined },
    kitBad: { note: i.noteErr ? "true" : "false", back: "false" },
    kitErr: { note: i.noteErr, back: "", dnkWhy: "" },
  };
}

// ---------- P-100 ----------

export interface DnkIn {
  buildingId: string;
  role: string | undefined;
  /** The record is already Do not knock (it takes nothing more). */
  already: boolean;
  /** The two reasons as the server words them (GET /api/canvass/buildings/:id `dnkReasons`). */
  reasons: ReadonlyArray<{ id: DnkReason; words: string }>;
  chosen: DnkReason | null;
  err: string;
  busy: boolean;
  /** The label shown beside the id (the drawer's own). */
  label: string;
  pick(reason: DnkReason): void;
  /** One POST with the reason; the page reopens P-101 itself afterwards (the design's kitDnkFrom), whether or not it saved. */
  save(reason: DnkReason): void;
  fail(message: string): void;
  /**
   * Gates 3 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): with this set, pressing the button with no reason chosen warns first
   * (`warn`), and pressing it again (`warned`) saves with no reason. Without it the sheet asks for a reason as before.
   */
  noReason?: { warned: boolean; text: string; arm(): void; save(): void };
}

/** P-100: the sheet that replaces the drawer while the reason is asked for. A new Do not knock needs a reason (W20). */
export function dnkBag(i: DnkIn): Bag {
  const off = !mayRecord(i.role) || i.already || i.busy;
  return {
    kitSheetS: true, kitSheetId: "P-100", kitSheetTitle: "Mark do not knock?", kitSheetW: "width:400px", kitCloseAria: "Close do not knock",
    kitOn: { P100: true },
    kitDk: {
      id: shortId(i.buildingId), label: i.label, off, already: i.already,
      whys: i.reasons.map((r) => ({ label: r.words, pressed: i.chosen === r.id ? "true" : "false", pick: () => i.pick(r.id) })),
    },
    kitDkGo: () => {
      if (off) return;
      if (!i.chosen) {
        if (i.noReason?.warned) { i.noReason.save(); return; }
        if (i.noReason) { i.noReason.arm(); i.fail(i.noReason.text); return; }
        i.fail("Pick why: Sign posted or Asked not to return.");
        return;
      }
      i.save(i.chosen);
    },
    kitErr: { dnkWhy: i.err },
    kitOffline: false,
  };
}
