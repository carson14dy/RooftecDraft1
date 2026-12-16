// The New lead sheet (P-15) with its duplicate card (P-16), A29 T5. Pure: no I/O of its own (every call is a function of an injected `fetch`), no clock (the
// caller gives `today`) and no design logic imported (what each key means follows app/ui/legacy/_shell.logic.ts kitSsDefaults and the P-15 block, read and not imported).
//
// What the server keeps, and so what is drawn (the rest is held, each an open item in docs/briefs/a29-lead-screen.md):
//   * One create: POST /api/projects, idempotent. One key per sheet open, so a double press or a retry returns the one job; "Save and add another" takes a new key.
//     The same address with an open job of the same work type opens that job (reason open_project_exists).
//   * Consent: sent only for a channel the person ticked. Unticked means unknown, so it is never sent as false (migration 057 stamps who and when only for an answer).
//   * A phone or an email is kept with a named person only (the server's contact needs a name): the sheet says so and keeps what was typed.
//   * "Lead from" is not a field here: the server writes found-by-the-seller for Sales and company for every other role (G5, G6 held).
//   * Held and undrawn (app/shell/popups/live.css): Area only, Use a pin, Use where I am, Sent by, the storm day (G10), Inquiry received (the server stamps now).
import { LEAD_SOURCES, typedDay as readTypedDay, WORK_TYPES } from "@rooftec/domain";

import { type WarningView, withAcknowledged } from "../../lib/acknowledge";
import type { Bag } from "../../ui/runtime";
import { kitLive } from "../kit-text";
import type { Geocode, Place } from "./place";
import { addressOf, type AreaLike, censusCityState, placeArea, propertyFor } from "./place";
import { t, tp } from "./words";

export type Fetch = typeof fetch;
export const WORK_LABEL: Record<keyof typeof WORK_TYPES, string> = { replacement: "Roof replacement", repair: "Repair", emergency_tarp: "Emergency tarp", other: "Other" };
const WORK_KEYS = Object.keys(WORK_LABEL) as (keyof typeof WORK_TYPES)[];
const SOURCE_KEYS = Object.keys(LEAD_SOURCES) as (keyof typeof LEAD_SOURCES)[];
const LANGS: Record<string, "en" | "es"> = { English: "en", Spanish: "es" };

export interface LeadForm {
  addr: string;
  unit: string;
  name: string;
  phone: string;
  email: string;
  mayCall: boolean;
  mayText: boolean;
  mayEmail: boolean;
  work: string;
  source: string;
  sourceOther: string;
  salesLanguage: string;
  repeat: boolean;
  dupOk: boolean;
  next: string;
  due: string;
}
export interface LeadPrefill {
  address?: string;
  lat?: number;
  lng?: number;
  building?: string;
  source?: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The New lead prefill an address (`?new=lead&lat=…&lng=…&building=…&address=…`) asks for. A pin needs both coordinates in range; a building must be a uuid. A bad value is ignored. */
export function prefillOf(q: URLSearchParams): LeadPrefill {
  const num = (k: string) => {
    const v = q.get(k);
    return v === null || v.trim() === "" ? NaN : Number(v);
  };
  const lat = num("lat");
  const lng = num("lng");
  const pin = Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180;
  const building = q.get("building");
  const address = q.get("address");
  return { ...(pin ? { lat, lng } : {}), ...(building && UUID.test(building) ? { building } : {}), ...(address ? { address } : {}) };
}
export const blankLead = (p: LeadPrefill = {}): { F: LeadForm; place: Place | null } => {
  const pin = typeof p.lat === "number" && typeof p.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng);
  return {
    F: {
      addr: pin ? "" : (p.address ?? ""), unit: "", name: "", phone: "", email: "", mayCall: false, mayText: false, mayEmail: false,
      work: WORK_LABEL.replacement, source: p.source && (SOURCE_KEYS as string[]).includes(p.source) ? p.source : "", sourceOther: "", salesLanguage: "English", repeat: false, dupOk: false, next: "", due: "",
    },
    place: pin ? { kind: "pin", text: p.address?.trim() || t("Pin set on the map"), point: { lat: p.lat!, lng: p.lng! }, building: p.building ?? null, ...(p.address?.trim() ? {} : { unnamed: true }) } : null,
  };
};

// ---------- reading the form ----------

const iso = (y: number, m: number, d: number): string | null => {
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null;
};
/**
 * "today", "tomorrow", 2026-12-11, 12/11 (this year; 12/11/26 or 12/11/2026), or the way the other sheets show a day: "Dec 18, 2026" and "Dec 18" (this year),
 * as a date; null when it is none of these. `today` is the company's day, given by the caller. */
export function parseDue(text: string, today: string): string | null {
  const s = text.trim().toLowerCase();
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  if (s === "today") return today;
  if (s === "tomorrow") return iso(y, m, d + 1);
  const a = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (a) return iso(Number(a[1]), Number(a[2]), Number(a[3]));
  const b = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/);
  if (b) return iso(b[3] ? (b[3].length === 2 ? 2000 + Number(b[3]) : Number(b[3])) : y, Number(b[1]), Number(b[2]));
  // "Dec 18" is this year, as 12/11 is; the rest ("Dec 18, 2026", "Thu Dec 18, 2026") is the quote sheet's own reader.
  const c = s.match(/^[a-z]{3,9}\.?\s+\d{1,2}$/);
  return readTypedDay(c ? `${text.trim()}, ${y}` : text);
}

const trim = (s: string) => s.trim();
/** What is missing, as the design words it (the line above Create), or "". */
export function missingFirst(F: LeadForm, place: Place | null): string {
  if (!place) return t("Choose an address or a pin first");
  if (!F.source) return t("Choose the lead source first");
  if (F.source === "other" && !trim(F.sourceOther)) return t("Name the other source first");
  if (!trim(F.next)) return t("Enter the next action first");
  if (!trim(F.due)) return t("Enter the due date first");
  return "";
}
export type Errs = Partial<Record<"addr" | "source" | "sourceOther" | "next" | "due" | "name" | "repeat", string>>;
export function errorsOf(F: LeadForm, place: Place | null, today: string, repeatOf: string | null): Errs {
  const e: Errs = {};
  if (!place) e.addr = t("Choose an address, a pin or Area only.");
  if (!F.source) e.source = t("Choose the lead source.");
  if (F.source === "other" && !trim(F.sourceOther)) e.sourceOther = t("Name the source.");
  // A blank next action or due date is not an error here: the server warns, and the person acknowledges it (Gates 3). A due date that is typed but is not a date stays one.
  if (trim(F.due) && !parseDue(F.due, today)) e.due = t("Enter the due date as today, tomorrow or a date like 12/11.");
  if ((trim(F.phone) || trim(F.email)) && !trim(F.name)) e.name = t("Name the person to keep a phone or an email.");
  if (F.repeat && !repeatOf) e.repeat = t("A repeat job needs the open job on this property: choose the address first.");
  return e;
}

/** The POST /api/projects body. Consent only for a ticked channel; the accountable person is the signed-in user (the server's default). */
export function leadBody(key: string, F: LeadForm, place: Place, today: string, repeatOf: string | null, area?: AreaLike | null): Record<string, unknown> {
  const work = WORK_KEYS.find((k) => WORK_LABEL[k] === F.work) ?? "replacement";
  const name = trim(F.name);
  return {
    idempotencyKey: key,
    workType: work,
    leadSource: F.source,
    ...(F.source === "other" ? { leadSourceOther: trim(F.sourceOther) } : {}),
    salesLanguage: LANGS[F.salesLanguage] ?? "en",
    ...(trim(F.next) ? { nextAction: trim(F.next) } : {}),
    ...(trim(F.due) ? { nextActionDue: parseDue(F.due, today) } : {}),
    ...(F.repeat && repeatOf ? { repeatOf } : {}),
    ...(area ? { areaId: area.id } : {}),
    property: { ...propertyFor(place, area), ...(trim(F.unit) ? { unit: trim(F.unit) } : {}) },
    ...(name
      ? {
          contact: {
            name,
            ...(trim(F.phone) ? { phone: trim(F.phone) } : {}),
            ...(trim(F.email) ? { email: trim(F.email) } : {}),
            ...(trim(F.phone) && F.mayCall ? { consentCall: true } : {}),
            ...(trim(F.phone) && F.mayText ? { consentText: true } : {}),
            ...(trim(F.email) && F.mayEmail ? { consentEmail: true } : {}),
          },
        }
      : {}),
  };
}

// ---------- the calls ----------

/** The steps whose job opens on its Lead page (the same two routes/project-overview.tsx sends there). */
const LEAD_STEPS = new Set(["opportunity-leads", "leads"]);
/** Where a job opens after Create or open: the Lead page for a job in a lead step (the create answer says the step), else the Overview. */
export const jobHref = (id: string, step: string | null | undefined): string => `/projects/${encodeURIComponent(id)}${step && LEAD_STEPS.has(step) ? "/lead" : ""}`;
export type Result = { ok: true; id: string; created: boolean; reason: string | null; step: string | null } | { ok: false; message: string; code: string; warnings?: WarningView[] };
async function send(f: Fetch, method: string, path: string, json?: unknown): Promise<{ ok: true; body: any } | { ok: false; status: number; code: string; message: string; warnings?: WarningView[] }> {
  let res: Response;
  try {
    res = await f(path, { method, credentials: "same-origin", headers: { accept: "application/json", ...(json !== undefined ? { "content-type": "application/json" } : {}) }, body: json === undefined ? undefined : JSON.stringify(json) });
  } catch {
    return { ok: false, status: 0, code: "offline", message: t("Nothing was saved. There is no connection.") };
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text };
  }
  const warnings = res.status === 409 && body?.error === "acknowledge_required" && Array.isArray(body?.warnings) ? (body.warnings as WarningView[]) : undefined;
  if (!res.ok) return { ok: false, status: res.status, code: String(body?.error ?? body?.code ?? "error"), message: String(body?.message ?? `Request failed (${res.status}).`), ...(warnings ? { warnings } : {}) };
  return { ok: true, body };
}

/** One sheet open: its idempotency key, and one create in flight at a time (a second press while one runs sends nothing). */
export function leadSession(d: { fetch: Fetch; newKey: () => string; today: () => string; area?: () => AreaLike | null }) {
  let key = d.newKey();
  let busy = false;
  return {
    get key() {
      return key;
    },
    get busy() {
      return busy;
    },
    /** A fresh key: "Save and add another" is a new lead. */
    again() {
      key = d.newKey();
    },
    /** `acknowledge`: the fingerprints of the warnings the person pressed Acknowledge on; the same key and body go again with them. */
    async submit(F: LeadForm, place: Place, repeatOf: string | null, acknowledge: readonly string[] = []): Promise<Result> {
      if (busy) return { ok: false, code: "busy", message: "" };
      busy = true;
      try {
        const body = leadBody(key, F, place, d.today(), repeatOf, d.area?.() ?? null);
        const r = await send(d.fetch, "POST", "/api/projects", acknowledge.length ? withAcknowledged(body, acknowledge) : body);
        if (!r.ok) return { ok: false, code: r.code, message: r.message, ...(r.warnings ? { warnings: r.warnings } : {}) };
        return { ok: true, id: String(r.body?.project?.id), created: r.body?.created === true, reason: r.body?.reason ?? null, step: typeof r.body?.project?.step === "string" ? r.body.project.step : null };
      } finally {
        busy = false;
      }
    },
  };
}

// ---------- the duplicate card (P-16) ----------

export interface Dup {
  /** Why: "Same address" or "A pin within 15 m". */
  why: string;
  /** The open job on that property: the card opens it, and a repeat job repeats it. */
  job: { id: string; number: string; address: string };
  text: string;
}
export interface ProjectRow {
  id: string;
  property_id: string;
  jobNumber?: string;
  address_line?: string | null;
  /** GET /api/projects: the server's answer for "may this person log a call on this job" (Sales: only a job they own). Absent reads as yes. */
  mayLog?: boolean;
}
const withJob = (rows: ProjectRow[], propertyId: string | null | undefined) => {
  const r = propertyId ? rows.find((p) => p.property_id === propertyId) : undefined;
  return r ? { id: r.id, number: r.jobNumber ?? "", address: r.address_line ?? t("A pinned property") } : null;
};

/** What GET /api/duplicates asked for: the address as the create would send it, and a phone or an email only when whole. */
export function dupQuery(F: LeadForm, place: Place | null, area?: AreaLike | null): string | null {
  const a = addressOf(place, F.addr, area);
  const q = new URLSearchParams();
  if (a.addressLine) q.set("addressLine", a.addressLine);
  if (a.city) q.set("city", a.city);
  if (a.lat !== undefined && a.lng !== undefined) {
    q.set("lat", String(a.lat));
    q.set("lng", String(a.lng));
  }
  if (trim(F.unit)) q.set("unit", trim(F.unit));
  if (trim(F.phone).replace(/\D/g, "").length >= 10) q.set("phone", trim(F.phone));
  if (/^\S+@\S+\.\S+$/.test(trim(F.email))) q.set("email", trim(F.email));
  return ["addressLine", "lat", "phone", "email"].some((k) => q.has(k)) ? q.toString() : null;
}

/** The first warning, read against the open jobs: a same-address or nearby property with an open job draws the card (it can open that job); a phone or an email
 *  match, or a property with no open job, is said in the line above Create. */
export function readDuplicates(answer: any, projects: ProjectRow[]): { dup: Dup | null; note: string } {
  const warnings: any[] = Array.isArray(answer?.warnings) ? answer.warnings : [];
  const card = (why: string, job: Dup["job"]): { dup: Dup; note: string } => ({ dup: { why, job, text: [job.number, job.address].filter(Boolean).join(" · ") }, note: "" });
  const same = withJob(projects, answer?.sameAddressPropertyId);
  if (same) return card(t("Same address"), same);
  for (const w of warnings) {
    const j = w?.kind === "nearby_property" ? withJob(projects, w.propertyId) : null;
    if (j) return card(t("A pin within 15 m"), j);
  }
  const c = warnings.find((w) => w?.kind === "same_phone" || w?.kind === "same_email");
  if (c) return { dup: null, note: `${c.kind === "same_phone" ? t("Same phone") : t("Same email")}: ${String(c.detail ?? "")}` };
  return { dup: null, note: "" };
}

/** null when the server did not answer (the sheet keeps what it had). */
export async function checkDuplicates(f: Fetch, F: LeadForm, place: Place | null, projects: ProjectRow[], area?: AreaLike | null): Promise<{ dup: Dup | null; note: string } | null> {
  const q = dupQuery(F, place, area);
  if (!q) return { dup: null, note: "" };
  const r = await send(f, "GET", `/api/duplicates?${q}`);
  return r.ok ? readDuplicates(r.body, projects) : null;
}
export async function openProjects(f: Fetch): Promise<ProjectRow[]> {
  const r = await send(f, "GET", "/api/projects");
  return r.ok && Array.isArray(r.body) ? r.body : [];
}
/** The sources a new lead may pick (GET /api/lead-sources, not retired); null when the server did not answer, and the sheet keeps the built-in list. */
export async function openLeadSources(f: Fetch): Promise<{ key: string; label: string }[] | null> {
  const r = await send(f, "GET", "/api/lead-sources");
  if (!r.ok || !Array.isArray(r.body?.sources)) return null;
  return r.body.sources.filter((x: { retired?: boolean }) => !x.retired).map((x: { key: string; label: string }) => ({ key: x.key, label: x.label }));
}
export async function searchAddress(f: Fetch, q: string, area?: AreaLike | null): Promise<Geocode | null> {
  const r = await send(f, "GET", `/api/geocode?q=${encodeURIComponent(q)}${area ? `&area=${encodeURIComponent(area.id)}` : ""}`);
  return r.ok ? r.body : null;
}

/** The places an address search offers: each City record (or the Census match when the City has none), and the address as typed. */
export function placesFrom(geo: Geocode | null, typed: string): Place[] {
  const out: Place[] = [];
  for (const c of geo?.city.candidates.slice(0, 4) ?? []) out.push({ kind: "city", text: c.address, candidate: c, census: geo?.census.match ?? null });
  if (!out.length && geo?.census.match) out.push({ kind: "census", text: geo.census.match.address.split(",")[0]!, match: geo.census.match });
  if (typed.trim()) out.push({ kind: "typed", text: typed.trim() });
  return out;
}
/** The city a result is shown in: Sioux Falls with no area; the City's records are Sioux Falls always; a Census match its own city; anything else the area's. */
export function cityLabel(p: Place, areaIn?: AreaLike | null): string {
  const area = placeArea(areaIn);
  if (!area || p.kind === "city") return "Sioux Falls";
  return p.kind === "census" ? censusCityState(p.match.address, area).city : area.name.split(",")[0]!.trim();
}
const lower = (x: string) => x.replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(" · ", ", ");
const kindOf = (p: Place) => (p.kind === "pin" ? t("set on the map") : lower(resultKind(p)));
function resultKind(p: Place): string {
  return (p.kind === "city" ? t("City address record · shown, not stored") : p.kind === "census" ? t("Census match · saved as a draft") : t("Approximate · saved as a draft"));
}

// ---------- the sheet's values ----------

export interface LeadView {
  F: LeadForm;
  place: Place | null;
  errs: Errs;
  msg: string;
  busy: boolean;
  offline: boolean;
  results: Place[];
  /** The geocoder's own notice (the Census terms line), word for word; "" when the answer carries none. Drawn under the address matches (LeadSheets), not by the pinned block. */
  notice?: string;
  dup: Dup | null;
  dupNote: string;
  /** The company's active sources; none read yet means the built-in list. */
  sources?: { key: string; label: string }[] | null;
  /** Sales find their own leads; every other role's are company leads. */
  found: boolean;
  /** The current area (A60b), or none: then every word and value is today's Sioux Falls. */
  area?: AreaLike | null;
}
export interface LeadActs {
  set: (k: keyof LeadForm, v: string) => void;
  toggle: (k: "mayCall" | "mayText" | "mayEmail" | "repeat") => void;
  pick: (p: Place) => void;
  change: () => void;
  anyway: () => void;
  repeat: () => void;
  create: (again: boolean) => void;
}
const noop = () => {};

/** The values the generated Sheets block (app/ui/generated/_shell/Sheets.tsx, P-15) reads. */
export function leadValues(v: LeadView, a: LeadActs): Bag {
  const why = missingFirst(v.F, v.place);
  const fields = ["addr", "unit", "name", "phone", "email", "work", "source", "sourceOther", "salesLanguage", "next", "due"] as const;
  const kitIn = Object.fromEntries(fields.map((k) => [k, (e: { target?: { value?: string } }) => a.set(k, e?.target?.value ?? "")]));
  const bad = (k: keyof Errs) => (v.errs[k] ? "true" : "false");
  const place = v.place;
  return {
    ...kitLive(null), kitSheetS: true, kitSheetId: "P-15", kitSheetTitle: t("New lead"), kitSheetW: "width:560px", kitCloseAria: t("Close new lead"), kitOn: { P15: true },
    kitF: { ...v.F, inquiry: "", sentBy: "", who: "", area: "", areaOnly: false },
    kitIn, kitTog: { mayCall: () => a.toggle("mayCall"), mayText: () => a.toggle("mayText"), mayEmail: () => a.toggle("mayEmail"), repeat: () => a.toggle("repeat") },
    kitBad: { addr: bad("addr"), source: bad("source"), sourceOther: bad("sourceOther"), next: bad("next"), due: bad("due"), area: "false" },
    kitErr: { addr: v.errs.addr ?? "", source: v.errs.source ?? "", sourceOther: v.errs.sourceOther ?? "", next: v.errs.next ?? "", due: v.errs.due ?? "", area: "" },
    kitMsg: "", kitBusy: v.busy || v.offline, kitOffline: false, kitStale: false, kitStaleReload: noop, kitStaleKeep: noop, kitChips: {}, kitPeople: [],
    kitL: {
      results: v.results.map((p) => ({ label: p.kind === "typed" ? tp("Use “{1}” as typed", p.text) : p.text + ", " + cityLabel(p, v.area), kind: resultKind(p), pick: () => a.pick(p) })),
      hasResults: !place && v.results.length > 0, notice: !place && v.results.length > 0 ? (v.notice ?? "").trim() : "", place: place ? `${place.text} · ${kindOf(place)}` : "", hasPlace: !!place, searchOn: !place, areaOn: false,
      hasPin: place?.kind === "pin", pinDist: place?.kind === "pin" ? t("Distance to the nearest building: unknown.") : "", pinWarn: "", wide: false, narrow: false,
      dup: !!v.dup && !v.F.dupOk && !v.F.repeat, dupWhy: v.dup?.why ?? "", dupText: v.dup?.text ?? "", dupHref: v.dup ? `/projects/${v.dup.job.id}` : "",
      works: WORK_KEYS.map((k) => ({ v: WORK_LABEL[k] })), langs: [{ v: "English" }, { v: "Spanish" }],
      sources: [{ v: "", label: "Choose a source" }, ...(v.sources ?? SOURCE_KEYS.map((k) => ({ key: k as string, label: LEAD_SOURCES[k] as string }))).map((x) => ({ v: x.key, label: x.label }))],
      sentOn: false, sentOpts: [], stormDay: "", otherOn: v.F.source === "other", tarp: false, pickWho: false,
      leadFrom: v.area
        ? v.found
          ? tp("Lead from: found by you, in {1}. The Owner or an Admin can change this.", v.area.name)
          : tp("Lead from: company lead, in {1}.", v.area.name)
        : v.found
          ? t("Lead from: found by you. The Owner or an Admin can change this.")
          : t("Lead from: company lead."),
      why: v.msg || v.errs.name || v.errs.repeat || (v.offline ? t("New lead needs a connection.") : why || v.dupNote || t("Ready to create.")),
      createLabel: v.busy ? t("Creating…") : t("Create lead"),
    },
    kitLChange: a.change, kitLPin: noop, kitLHere: noop, kitLArea: noop, kitLRepeat: a.repeat, kitLAnyway: a.anyway,
    kitLCreate: () => a.create(false), kitLAgain: () => a.create(true),
  };
}
