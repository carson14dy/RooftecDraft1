// The Measure page's writes (A30 T4a): the calls that change a MEASUREMENT or the frame it hangs on (structures, sections, scope). Functions of an injected
// `fetch`, as A28's data.ts is, so the tests run them without a network. Every create or measurement write carries an idempotency `key` in its body (invariant 4;
// the routes read `key`); a PATCH carries the `revision` the person read (invariant 7). A correction or retraction needs a reason, checked here before any
// request. A save of several calls (a new section, then its overhang, then its area) is a `Ticket`: each step has its own key, a step that went through is
// not sent again, and a second Save after a failure resumes at the step that failed (so an edited value never meets its first key).
import { type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import { newKey } from "../../../lib/api";
import { t } from "./words";

export type Fetch = typeof fetch;
export type Done<T = unknown> =
  | { ok: true; body: T }
  | { ok: false; status: number; code: string; message: string; details?: { changedBy?: string | null; changedAt?: string | null }; headId?: string | null; /** A 409 acknowledge_required: not a refusal, the warnings the person may acknowledge (docs/spec/acknowledge.md). */ warnings?: WarningView[] };

export async function send<T>(f: Fetch, method: string, path: string, json?: unknown): Promise<Done<T>> {
  let res: Response;
  try {
    res = await f(path, {
      method,
      credentials: "same-origin",
      headers: { accept: "application/json", ...(json !== undefined ? { "content-type": "application/json" } : {}) },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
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
  if (!res.ok) return { ok: false, status: res.status, code: String(body?.error ?? body?.code ?? "error"), message: String(body?.message ?? `Request failed (${res.status}).`), details: body?.details, headId: body?.headId ?? null, ...(res.status === 409 && body?.error === "acknowledge_required" && Array.isArray(body?.warnings) ? { warnings: body.warnings as WarningView[] } : {}) };
  return { ok: true, body: body as T };
}

/** A 409 that means "this changed since you read it": the section or structure moved on (stale_revision), or the value was measured or corrected meanwhile. */
export const isStale = (r: Done): boolean => !r.ok && r.status === 409 && (r.code === "stale_revision" || r.code === "already_measured" || r.code === "already_recorded" || r.code === "already_corrected");

export const refuse = (message: string, code = "invalid"): Done<never> => ({ ok: false, status: 400, code, message });
export const clean = (s: string | null | undefined): string => (s ?? "").trim();

// ---------- one save, in steps ----------

export interface Ticket {
  keys: Record<string, string>;
  done: string[];
  sectionId: string | null;
  revision: number | null;
  /** The fingerprints of the warnings the person acknowledged on this save: each write of the save sends them again (docs/spec/acknowledge.md). */
  ack: string[];
}
export const newTicket = (): Ticket => ({ keys: {}, done: [], sectionId: null, revision: null, ack: [] });
const withAck = <T extends Record<string, unknown>>(body: T, k: Ticket): T => (k.ack.length ? withAcknowledged(body, k.ack) : body);
export const keyOf = (k: Ticket, step: string): string => (k.keys[step] ??= newKey());

/** Run the steps in order; a step already done is skipped; the first refusal stops the save and is returned. */
export async function steps(k: Ticket, list: Array<[string, () => Promise<Done<any>>]>): Promise<Done> {
  let last: Done = { ok: true, body: null };
  for (const [id, run] of list) {
    if (k.done.includes(id)) continue;
    last = await run();
    if (!last.ok) return last;
    k.done.push(id);
  }
  return last;
}

// ---------- the values ----------

/** The pitch a person typed: one rise, or a range. Rises are text ("7", "6.5"): a pitch is never rounded. */
export type PitchIn = { kind: "exact"; rise: string } | { kind: "range"; low: string; high: string };
export type Label = "measured" | "entered";

const pitchFields = (p: PitchIn, label: Label): Record<string, unknown> => {
  const source = label === "measured" ? "gauge" : "report";
  return p.kind === "exact" ? { pitch: p.rise, pitchLabel: label, pitchSource: source } : { pitchLow: p.low, pitchHigh: p.high, pitchLabel: label, pitchSource: source };
};

/** Squares as typed ("18.40", at most two decimals) to whole square feet as text ("1840"), by whole hundredths. null when it is not that. */
export function squaresToSqFt(squares: string): string | null {
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(squares.trim());
  return m ? String(BigInt(m[1]!) * 100n + BigInt(((m[2] ?? "") + "00").slice(0, 2))) : null;
}

/** An area to record: where it goes (kind), how it was taken (method), its value in square feet as text. */
export interface AreaIn {
  kind: "roof_area" | "plan_area";
  value: string;
  method: "sloped_area_on_roof" | "typed_report_total" | "footprint";
  source: string;
  footprintEdge?: "walls" | "drip_line";
  /** A typed report total that already includes waste (P10). A correction of one carries it on, or the server stores the new total as a net area. */
  includesWaste?: boolean;
  /** The head of this area's chain, when there is one: this is then a correction. */
  supersedes?: string | null;
  reason?: string | null;
}

const areaBody = (projectId: string, sectionId: string, a: AreaIn, key: string, k: Ticket) => withAck({
  key, kind: a.kind, sectionId, method: a.method, source: a.source, value: a.value,
  ...(a.kind === "plan_area" ? { footprintEdge: a.footprintEdge ?? "walls" } : {}),
  ...(a.includesWaste && a.method === "typed_report_total" ? { includesWaste: true } : {}),
  // A blank reason is not sent: the server warns, and Acknowledge stores "No reason given (warning acknowledged)."
  ...(a.supersedes ? { supersedes: a.supersedes, ...(clean(a.reason) ? { reason: clean(a.reason) } : {}) } : {}),
}, k);

/** Record an area, or correct the one on file (supersedes + reason). */
async function postArea(f: Fetch, projectId: string, sectionId: string, a: AreaIn, key: string, k: Ticket): Promise<Done> {
  return send(f, "POST", `/api/projects/${projectId}/measurements`, areaBody(projectId, sectionId, a, key, k));
}

// ---------- structures ----------

export const STRUCTURE_KIND: Readonly<Record<string, string>> = { House: "house", "Detached garage": "detached_garage", Other: "other" };

/** PG-STR: add a structure to the job's property. */
export async function addStructure(f: Fetch, propertyId: string, v: { name: string; kind: string }, k: Ticket): Promise<Done> {
  const kind = STRUCTURE_KIND[v.kind];
  if (!clean(v.name) || !kind) return refuse(t("Name the structure and choose what it is."));
  return steps(k, [["structure", () => send(f, "POST", `/api/properties/${propertyId}/structures`, { key: keyOf(k, "structure"), name: clean(v.name), kind })]]);
}

// ---------- sections ----------

export interface SectionIn {
  name: string;
  pitch: PitchIn | null;
  label: Label;
  stories: number | null;
  layers: number | null;
  system: string | null;
  /** Inches of eave overhang as text, or null. */
  eave: string | null;
  area: AreaIn | null;
}

/** PG-SEC, Add a section: the section (name, pitch, conditions), then its overhang, then its area. */
export async function addSection(f: Fetch, projectId: string, structureId: string, v: SectionIn, k: Ticket): Promise<Done> {
  return steps(k, [
    ["section", async () => {
      const r = await send<{ id: string; revision: number }>(f, "POST", `/api/structures/${structureId}/sections`, {
        key: keyOf(k, "section"), name: clean(v.name),
        ...(v.pitch ? pitchFields(v.pitch, v.label) : {}),
        ...(v.stories === null ? {} : { stories: v.stories }), ...(v.layers === null ? {} : { layers: v.layers }), ...(v.system === null ? {} : { system: v.system }),
      });
      if (r.ok) {
        k.sectionId = r.body.id;
        k.revision = r.body.revision;
      }
      return r;
    }],
    ...(v.eave === null ? [] : [["eave", async () => {
      const r = await send<{ revision: number }>(f, "PATCH", `/api/sections/${k.sectionId}`, { revision: k.revision, eaveOverhangIn: v.eave });
      if (r.ok) k.revision = r.body.revision;
      return r;
    }] as [string, () => Promise<Done>]]),
    ...(v.area === null ? [] : [["area", () => postArea(f, projectId, k.sectionId!, v.area!, keyOf(k, "area"), k)] as [string, () => Promise<Done>]]),
  ]);
}

/** What an Edit changes, against what was on file; a field that is not there is not sent. */
export interface SectionEdit {
  section: { id: string; revision: number };
  name?: string;
  pitch?: { value: PitchIn; label: Label; /** Set when a pitch is on file: a correction, which needs a reason. */ reason?: string | null };
  stories?: number | null;
  layers?: number | null;
  system?: string | null;
  eave?: string | null;
  area?: AreaIn;
}

/** PG-SEC, Edit a section: one PATCH of what changed (the pitch with its reason when it corrects one), then the area. */
export async function editSection(f: Fetch, projectId: string, v: SectionEdit, k: Ticket): Promise<Done> {
  const patch: Record<string, unknown> = {
    ...(v.name === undefined ? {} : { name: clean(v.name) }),
    ...(v.pitch ? { ...pitchFields(v.pitch.value, v.pitch.label), ...(clean(v.pitch.reason) ? { reason: clean(v.pitch.reason) } : {}) } : {}),
    ...(v.stories === undefined ? {} : { stories: v.stories }), ...(v.layers === undefined ? {} : { layers: v.layers }), ...(v.system === undefined ? {} : { system: v.system }),
    ...(v.eave === undefined ? {} : { eaveOverhangIn: v.eave }),
  };
  const list: Array<[string, () => Promise<Done>]> = [];
  if (Object.keys(patch).length) list.push(["patch", () => send(f, "PATCH", `/api/sections/${v.section.id}`, withAck({ revision: v.section.revision, ...patch }, k))]);
  if (v.area) list.push(["area", () => postArea(f, projectId, v.section.id, v.area!, keyOf(k, "area"), k)]);
  if (!list.length) return { ok: true, body: null };
  return steps(k, list);
}

// ---------- correct and retract ----------

/** PG-COR, area: a new value for the area on file (the head's id is `supersedes`). A reason is asked for; without one the server warns and Acknowledge records that none was given. */
export async function correctArea(f: Fetch, projectId: string, sectionId: string, a: AreaIn & { supersedes: string }, k: Ticket): Promise<Done> {
  return steps(k, [["area", () => postArea(f, projectId, sectionId, a, keyOf(k, "area"), k)]]);
}

/** PG-RET, area: retract the area on file; the section's area reads unknown after. The reason is required. */
export async function retractArea(f: Fetch, projectId: string, sectionId: string, v: { kind: "roof_area" | "plan_area"; method: string; source: string; includesWaste?: boolean; supersedes: string; reason: string }, k: Ticket): Promise<Done> {
  return steps(k, [["area", () => send(f, "POST", `/api/projects/${projectId}/measurements`, withAck({ key: keyOf(k, "area"), kind: v.kind, sectionId, method: v.method, source: v.source, ...(v.includesWaste && v.method === "typed_report_total" ? { includesWaste: true } : {}), retract: true, supersedes: v.supersedes, ...(clean(v.reason) ? { reason: clean(v.reason) } : {}) }, k))]]);
}

/** PG-COR, pitch: a new pitch for the section (a PATCH with the reason, which the section's history keeps). A reason is asked for; without one the server warns and Acknowledge records that none was given. */
export async function correctPitch(f: Fetch, sectionId: string, v: { revision: number; pitch: PitchIn; label: Label; reason: string }, k: Ticket = newTicket()): Promise<Done> {
  return send(f, "PATCH", `/api/sections/${sectionId}`, withAck({ revision: v.revision, ...pitchFields(v.pitch, v.label), ...(clean(v.reason) ? { reason: clean(v.reason) } : {}) }, k));
}

/** PG-RET, pitch: clear the pitch (it reads unknown after). A reason is asked for; without one the server warns and Acknowledge records that none was given. */
export async function retractPitch(f: Fetch, sectionId: string, v: { revision: number; reason: string }, k: Ticket = newTicket()): Promise<Done> {
  return send(f, "PATCH", `/api/sections/${sectionId}`, withAck({ revision: v.revision, pitch: null, ...(clean(v.reason) ? { reason: clean(v.reason) } : {}) }, k));
}

// ---------- scope ----------

/** A section out of scope (with the reason that prints under Work not included) or back in. */
export async function setSectionScope(f: Fetch, sectionId: string, v: { revision: number; excluded: boolean; reason?: string }): Promise<Done> {
  if (v.excluded && !clean(v.reason)) return refuse(t("Say why it is not in this scope."));
  return send(f, "PATCH", `/api/sections/${sectionId}`, v.excluded ? { revision: v.revision, excluded: true, exclusionReason: clean(v.reason) } : { revision: v.revision, excluded: false });
}

// ---------- edges and counts ----------

export type EdgeKind = "eave" | "rake" | "hip" | "ridge" | "valley";
export type CountKind = "roof_vent" | "pipe_boot";
export interface BatchItem {
  kind: EdgeKind | CountKind;
  method: "tape" | "count" | "typed_report_total";
  edge?: { feet: string; inches?: string };
  count?: string;
  /** How it was taken, on each value (the server reads `source` per value, not once for the batch). */
  source?: string;
  /** The head of this value's chain when one is on file: a correction. */
  supersedes?: string;
  /** An edge typed from a report whose total includes waste: a correction of one carries it on (as for an area). */
  includesWaste?: boolean;
}
/**
 * POST /projects/:id/measurements/batch (server/measurements.ts, engine PR 120): the edge and count values of one structure saved together or not at
 * all (at most six, each kind once), each with its own supersedes and `source`, and one shared structureId, reason and key (the server derives each value's key).
 * A value carries no structureId, reason or key of its own: the server refuses them.
 */
export interface BatchBody {
  key: string;
  structureId: string;
  reason?: string;
  items: BatchItem[];
}

/** PG-EDGE: the edges and counts typed on the sheet. One shared reason when any item corrects a value on file. */
export async function saveEdges(f: Fetch, projectId: string, v: { structureId: string; source: string; items: BatchItem[]; reason?: string }, k: Ticket): Promise<Done> {
  if (!v.items.length) return refuse(t("Type at least one edge or count, or 0 where there is none."));
  const corrects = v.items.some((i) => i.supersedes);
  const body: BatchBody = { key: keyOf(k, "edges"), structureId: v.structureId, ...(corrects && clean(v.reason) ? { reason: clean(v.reason) } : {}), items: v.items.map((i) => ({ ...i, source: i.source ?? v.source })) };
  return steps(k, [["edges", () => send(f, "POST", `/api/projects/${projectId}/measurements/batch`, withAck(body as unknown as Record<string, unknown>, k))]]);
}
