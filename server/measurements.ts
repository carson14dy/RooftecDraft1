import { createHash } from "node:crypto";

import type express from "express";
import type pg from "pg";

import {
  COUNT_KINDS,
  type CountKind,
  type CurrentMeasurement,
  type CustomerValue,
  type DraftSection,
  type DraftSectionInput,
  type DraftStructureInput,
  EDGE_KINDS,
  type EdgeKind,
  type EngineSettings,
  type FootprintEdge,
  type Inches,
  type Maybe,
  type MeasurementKind,
  type MeasurementMethod,
  type MeasurementRow,
  type Pitch,
  type PlanArea,
  type RoofSystem,
  type Squares,
  type StructureKind,
  type Warning,
  type WarningCode,
  currentMeasurements,
  draft,
  draftQuote,
  entered,
  formatFeetInches,
  formatSquares,
  inferred,
  measured,
  parseAreaSqFt,
  parseCount,
  parseEdge,
} from "@rooftec/domain";

import { type Action, type Actor, HttpError } from "./authorize";
import { isUuid } from "./db";
import { changeDetails, type Handler, idParam, oneOf, optionalText, text } from "./http";
import { type SettingsFor } from "./settings";
import { requireAcknowledged, type Warning as AckWarning } from "./warnings";

/**
 * Measurements (T11, D1–D4). Rows are append-only on the Property's structures and sections; the Project in the
 * URL is recorded as provenance, so repeat Projects on one Property share one roof (FX01). A correction is a new
 * row naming the row it supersedes; a chain never forks (invariant 7). The label comes from the method and never
 * from the request: a typed report total is entered, anything taken on the roof is measured (R8). Draft values
 * show beside the measured ones and never fill them (N18-17). Nothing here carries money.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export const MEASUREMENT_KINDS: readonly MeasurementKind[] = ["roof_area", "plan_area", ...EDGE_KINDS, ...COUNT_KINDS];
export const MEASUREMENT_METHODS: readonly MeasurementMethod[] = ["sloped_area_on_roof", "footprint", "tape", "count", "typed_report_total"];
/** The most values one batch saves: the six edge and count values of a structure (A30). */
const BATCH_MAX = 6;
const FOOTPRINT_EDGES: readonly FootprintEdge[] = ["walls", "drip_line"];

const isArea = (k: MeasurementKind): boolean => k === "roof_area" || k === "plan_area";
const isEdge = (k: MeasurementKind): k is EdgeKind => (EDGE_KINDS as readonly string[]).includes(k);

/** The methods a kind may use (the database's method_fits_kind says the same). */
function methodsFor(kind: MeasurementKind): readonly MeasurementMethod[] {
  if (kind === "roof_area") return ["sloped_area_on_roof", "typed_report_total"];
  if (kind === "plan_area") return ["footprint"];
  if (isEdge(kind)) return ["tape", "typed_report_total"];
  return ["count", "typed_report_total"];
}

// ---------- loading one Property's roof ----------

export interface RoofStructureRow {
  id: string;
  name: string;
  kind: StructureKind;
  revision: number;
}

export interface RoofSectionRow {
  id: string;
  structureId: string;
  name: string;
  pitch: string | null;
  pitchLow: string | null;
  pitchHigh: string | null;
  pitchHighInclusive: boolean | null;
  pitchLabel: "measured" | "entered" | null;
  pitchSource: string | null;
  pitchAt: string | null;
  pitchReason: string | null;
  stories: number | null;
  layers: number | null;
  system: RoofSystem | null;
  eaveOverhangIn: string | null;
  excluded: boolean;
  exclusionReason: string | null;
  revision: number;
}

export interface MeasurementDbRow {
  id: string;
  structureId: string;
  sectionId: string | null;
  projectId: string | null;
  kind: MeasurementKind;
  /** numeric(12,2) as text: "1240.00". Null only when retracted. */
  value: string | null;
  method: MeasurementMethod;
  label: "measured" | "entered";
  source: string;
  uncertainty: string | null;
  includesWaste: boolean;
  footprintEdge: FootprintEdge | null;
  retracted: boolean;
  supersedesId: string | null;
  reason: string | null;
  measuredAt: string;
  recordedBy: string;
  recordedByName: string | null;
  recordedAt: string;
  /** True when a confirmed Roof Layer Studio line produced this row (studio_import_confirmation), whatever its method. */
  fromStudio?: boolean;
}

export interface DraftValueRow {
  id: string;
  sectionId: string;
  kind: "roof_area" | "plan_area" | "pitch";
  value: string;
  label: "draft" | "inferred";
  source: string;
  producedAt: string;
}

export interface Roof {
  structures: RoofStructureRow[];
  sections: RoofSectionRow[];
  measurements: MeasurementDbRow[];
  drafts: DraftValueRow[];
}

const MEASUREMENT_JSON = `json_build_object('id', m.id, 'structureId', m.structure_id, 'sectionId', m.section_id, 'projectId', m.project_id,
  'kind', m.kind, 'value', m.value::text, 'method', m.method, 'label', m.label, 'source', m.source, 'uncertainty', m.uncertainty::text,
  'includesWaste', m.includes_waste, 'footprintEdge', m.footprint_edge, 'retracted', m.retracted, 'supersedesId', m.supersedes_id,
  'reason', m.reason, 'measuredAt', m.measured_at, 'recordedBy', m.recorded_by,
  'recordedByName', (select n.name from company_member_names() n where n.user_id = m.recorded_by), 'recordedAt', m.recorded_at,
  'fromStudio', exists (select 1 from studio_import_confirmation sc where sc.company_id = m.company_id and sc.measurement_id = m.id))`;

/** One query for the Property's structures, sections, measurements and draft values. Decimals come back as text. */
export async function loadRoof(c: pg.PoolClient, propertyId: string): Promise<Roof> {
  const { rows } = await c.query<Roof>(
    `select
       (select coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'revision', s.revision)
                                 order by s.created_at, s.id), '[]')
          from structure s where s.property_id = $1) as structures,
       (select coalesce(json_agg(json_build_object('id', r.id, 'structureId', r.structure_id, 'name', r.name, 'pitch', r.pitch::text,
                                   'pitchLow', r.pitch_low::text, 'pitchHigh', r.pitch_high::text, 'pitchHighInclusive', r.pitch_high_inclusive,
                                   'pitchLabel', r.pitch_label, 'pitchSource', r.pitch_source, 'pitchAt', r.pitch_at, 'pitchReason', r.pitch_reason, 'stories', r.stories,
                                   'layers', r.layers, 'system', r.system, 'eaveOverhangIn', r.eave_overhang_in::text,
                                   'excluded', r.excluded_from_scope, 'exclusionReason', r.exclusion_reason, 'revision', r.revision)
                                 order by st.created_at, st.id, r.created_at, r.id), '[]')
          from roof_section r join structure st on st.company_id = r.company_id and st.id = r.structure_id
         where st.property_id = $1) as sections,
       (select coalesce(json_agg(${MEASUREMENT_JSON} order by m.recorded_at, m.id), '[]')
          from measurement m where m.property_id = $1) as measurements,
       (select coalesce(json_agg(json_build_object('id', d.id, 'sectionId', d.section_id, 'kind', d.kind, 'value', d.value::text,
                                   'label', d.label, 'source', d.source, 'producedAt', d.produced_at)
                                 order by d.produced_at, d.created_at, d.id), '[]')
          from section_draft_value d
          join roof_section r on r.company_id = d.company_id and r.id = d.section_id
          join structure st on st.company_id = r.company_id and st.id = r.structure_id
         where st.property_id = $1) as drafts`,
    [propertyId],
  );
  return rows[0]!;
}

/** A whole number stored as numeric(12,2) text ("2550.00"), as a bigint. The database keeps these whole. */
const wholeOf = (value: string): bigint => parseAreaSqFt(value, { whole: true }) / 100n;

const domainRow = (m: MeasurementDbRow): MeasurementRow => ({
  id: m.id,
  structureId: m.structureId,
  sectionId: m.sectionId,
  kind: m.kind,
  value: m.value,
  method: m.method,
  label: m.label,
  source: m.source,
  supersedesId: m.supersedesId,
  retracted: m.retracted,
  includesWaste: m.includesWaste,
  measuredAt: m.measuredAt,
  footprintEdge: m.footprintEdge,
  uncertainty: m.uncertainty,
});

function sectionPitch(r: RoofSectionRow): Pitch {
  if (r.pitch !== null) return { kind: "exact", rise: r.pitch };
  if (r.pitchLow !== null && r.pitchHigh !== null) {
    return { kind: "range", low: r.pitchLow, high: r.pitchHigh, highInclusive: r.pitchHighInclusive ?? true };
  }
  return { kind: "unknown" };
}

/** Wraps a value with the head row's own label (measured or entered); nothing else reaches the engine (R8). */
function labelled<T>(value: T, label: "measured" | "entered", source: string, at: string): CustomerValue<T> {
  return label === "entered" ? entered(value, source, at) : measured(value, source, at);
}

export interface RoofInput {
  sections: DraftSectionInput[];
  structures: DraftStructureInput[];
  current: ReadonlyMap<string, CurrentMeasurement>;
}

/** The engine's input from the stored roof: current heads only, and the latest draft area beside each section. */
export function roofToDraftInput(roof: Roof): RoofInput {
  const current = currentMeasurements(roof.measurements.map(domainRow));
  // A studio whole-roof total stays one after a hand correction: the flag follows the chain back to any row a studio confirmation wrote, so the
  // double-count warning does not stop while both areas still count (done gate, 2026-12-10). The walk stops at a retraction: a value entered by hand
  // after the studio total was retracted is the section's own area, so retract-then-re-enter clears the warning.
  const rowById = new Map(roof.measurements.map((m) => [m.id, m]));
  const chainFromStudio = (id: string): boolean => {
    const seen = new Set<string>();
    for (let m = rowById.get(id); m !== undefined && !seen.has(m.id); m = m.supersedesId === null ? undefined : rowById.get(m.supersedesId)) {
      if (m.fromStudio === true) return true;
      if (m.retracted) return false;
      seen.add(m.id);
    }
    return false;
  };
  const head = (key: string): MeasurementRow | null => {
    const cur = current.get(key);
    return cur === undefined || cur.retracted ? null : cur.head.value;
  };
  const sections: DraftSectionInput[] = roof.sections.map((r) => {
    const pitch = sectionPitch(r);
    const roofHead = head(`${r.id}:roof_area`);
    const planHead = head(`${r.id}:plan_area`);
    const roofValue = roofHead === null ? null : labelled(wholeOf(roofHead.value!), roofHead.label as "measured" | "entered", roofHead.source, roofHead.measuredAt);
    const plan: CustomerValue<PlanArea> | null =
      planHead === null
        ? null
        : labelled<PlanArea>(
            { kind: "plan", sqFt: planHead.value!, ...(planHead.footprintEdge ? { edge: planHead.footprintEdge } : {}) },
            planHead.label as "measured" | "entered",
            planHead.source,
            planHead.measuredAt,
          );
    // The latest draft area for the section (T16 writes them): shown beside the measured one, never priced.
    const latest = roof.drafts.filter((d) => d.sectionId === r.id && d.kind === "roof_area").at(-1);
    const draftArea: Squares | null = latest === undefined ? null : parseAreaSqFt(latest.value, { whole: false }) / 100n;
    return {
      id: r.id,
      structureId: r.structureId,
      name: r.name,
      excluded: r.excluded ? { reason: r.exclusionReason ?? "excluded" } : null,
      system: r.system,
      stories: r.stories,
      layers: r.layers,
      pitch: pitch.kind === "unknown" || r.pitchLabel === null ? null : labelled(pitch, r.pitchLabel, r.pitchSource ?? "entered", r.pitchAt ?? ""),
      roof: roofValue,
      plan,
      draft:
        latest === undefined || draftArea === null
          ? null
          : latest.label === "inferred"
            ? inferred(draftArea, latest.source, latest.producedAt)
            : draft(draftArea, latest.source, latest.producedAt),
      measurementIds: [...(roofHead ? [roofHead.id] : []), ...(planHead ? [planHead.id] : [])],
      ...(roofHead?.includesWaste ? { roofIncludesWaste: true } : {}),
      ...(roofHead !== null && chainFromStudio(roofHead.id) ? { roofWholeRoofStudio: true } : {}),
      // The ± recorded with each current area row: the engine warns on it and prices the value as recorded (Dec. 6).
      uncertainty: {
        ...(roofHead?.uncertainty ? { roof_area: roofHead.uncertainty } : {}),
        ...(planHead?.uncertainty ? { plan_area: planHead.uncertainty } : {}),
      },
    };
  });
  const structures: DraftStructureInput[] = roof.structures.map((st) => {
    const edges = {} as Record<EdgeKind, CustomerValue<Inches> | null>;
    const counts = {} as Record<CountKind, CustomerValue<bigint> | null>;
    const ids: Partial<Record<EdgeKind | CountKind, string>> = {};
    const withWaste: EdgeKind[] = [];
    const uncertainty: Partial<Record<EdgeKind | CountKind, string>> = {};
    for (const k of EDGE_KINDS) {
      const h = head(`${st.id}:${k}`);
      edges[k] = h === null ? null : labelled(wholeOf(h.value!), h.label as "measured" | "entered", h.source, h.measuredAt);
      if (h) ids[k] = h.id;
      if (h?.includesWaste) withWaste.push(k);
      if (h?.uncertainty) uncertainty[k] = h.uncertainty;
    }
    for (const k of COUNT_KINDS) {
      const h = head(`${st.id}:${k}`);
      counts[k] = h === null ? null : labelled(wholeOf(h.value!), h.label as "measured" | "entered", h.source, h.measuredAt);
      if (h) ids[k] = h.id;
      if (h?.uncertainty) uncertainty[k] = h.uncertainty;
    }
    return { id: st.id, name: st.name, kind: st.kind, edges, counts, measurementIds: ids, includesWaste: withWaste, uncertainty };
  });
  return { sections, structures, current };
}

// ---------- views: bigints and decimals as strings; a Maybe as {known, value} or {known, reason} ----------

export type MaybeView<T> = { known: true; value: T } | { known: false; reason: string };

export function maybeView<T, U>(m: Maybe<T>, f: (v: T) => U): MaybeView<U> {
  return m.known ? { known: true, value: f(m.value) } : { known: false, reason: m.reason };
}

const keep = <T>(v: T): T => v;

/** The section's computed values that carry no money: area used, slope factor, two-mode, draft beside measured. */
export function sectionResultView(s: DraftSection) {
  return {
    scope: s.scope,
    pitch: s.pitch,
    area: { squares: maybeView(s.area.squares, formatSquares), method: s.area.method, exactSqFt: s.area.exactSqFt },
    slopeFactor: s.slopeFactor,
    twoMode:
      s.twoMode === null
        ? null
        : {
            fromFootprint: s.twoMode.fromFootprint,
            difference: s.twoMode.difference,
            differencePercent: s.twoMode.differencePercent,
            agrees: s.twoMode.agrees,
          },
    draftBeside: {
      draft: s.draftBeside.draft === null ? null : formatSquares(s.draftBeside.draft),
      measured: maybeView(s.draftBeside.measured, formatSquares),
      difference: s.draftBeside.difference,
    },
  };
}

function display(m: MeasurementDbRow): string {
  if (m.value === null) return "retracted";
  if (m.kind === "plan_area") return `${m.value} sq ft`;
  if (m.kind === "roof_area") return `${wholeOf(m.value).toString()} sq ft`;
  if (isEdge(m.kind)) return formatFeetInches(wholeOf(m.value));
  return wholeOf(m.value).toString();
}

export function measurementView(m: MeasurementDbRow) {
  return {
    id: m.id,
    structureId: m.structureId,
    sectionId: m.sectionId,
    projectId: m.projectId,
    kind: m.kind,
    value: m.value === null ? null : m.kind === "plan_area" ? m.value : wholeOf(m.value).toString(),
    display: display(m),
    method: m.method,
    label: m.label,
    source: m.source,
    uncertainty: m.uncertainty,
    includesWaste: m.includesWaste,
    footprintEdge: m.footprintEdge,
    retracted: m.retracted,
    supersedesId: m.supersedesId,
    reason: m.reason,
    measuredAt: m.measuredAt,
    recordedBy: m.recordedBy,
    recordedByName: m.recordedByName,
    recordedAt: m.recordedAt,
  };
}

/** One chain: its current value (unknown when never measured or retracted, never 0), its head row and its length. */
function chainView(key: string, roof: Roof, current: ReadonlyMap<string, CurrentMeasurement>, byId: ReadonlyMap<string, MeasurementDbRow>) {
  const cur = current.get(key);
  if (cur === undefined) return { current: { known: false as const, reason: "not measured" }, headId: null, versions: 0 };
  const superseded = new Set(roof.measurements.flatMap((m) => (m.supersedesId === null ? [] : [m.supersedesId])));
  const headRow = roof.measurements.find((m) => `${m.sectionId ?? m.structureId}:${m.kind}` === key && !superseded.has(m.id))!;
  if (cur.retracted) {
    return { current: { known: false as const, reason: `retracted: ${headRow.reason ?? "no reason given"}` }, headId: headRow.id, versions: cur.versions };
  }
  return { current: { known: true as const, value: measurementView(byId.get(cur.head.value.id)!) }, headId: headRow.id, versions: cur.versions };
}

/** The measurement warnings: sections, edges, counts and two-mode. No money, no prices. */
const MEASUREMENT_WARNINGS = new Set<WarningCode>([
  "area-missing",
  "pitch-unknown",
  "pitch-range-crosses-threshold",
  "labor-band-unknown",
  "layers-not-one",
  "layers-missing",
  "system-missing",
  "system-unsupported",
  "footprint-walls",
  "edges-scope-check",
  "whole-roof-may-double-count",
  "primitive-missing",
  "two-mode-not-run",
  "two-mode-disagrees",
  "measurement-uncertain",
]);

export interface ProjectRef {
  id: string;
  property_id: string;
  work_type: string;
  status: string;
  address_line: string | null;
  unit: string | null;
  city: string | null;
}

export async function getProjectRef(c: pg.PoolClient, id: string): Promise<ProjectRef> {
  const { rows } = await c.query<ProjectRef>(
    `select p.id, p.property_id, p.work_type, p.status, pr.address_line, pr.unit, pr.city
       from project p join property pr on pr.company_id = p.company_id and pr.id = p.property_id where p.id = $1`,
    [id],
  );
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return rows[0];
}

/** The Measurements screen's data for one Project's Property. */
export async function measurementsView(c: pg.PoolClient, project: ProjectRef, settings: EngineSettings) {
  const roof = await loadRoof(c, project.property_id);
  const input = roofToDraftInput(roof);
  // The same engine as the draft quote, with no products: areas, slope factors, two-mode and warnings agree.
  const q = draftQuote({ sections: input.sections, structures: input.structures, products: {}, nowMs: 0n }, settings);
  const byId = new Map(roof.measurements.map((m) => [m.id, m]));
  const computed = new Map(q.sections.map((s) => [s.id, s]));
  const chain = (key: string) => chainView(key, roof, input.current, byId);
  return {
    project: { id: project.id, propertyId: project.property_id, workType: project.work_type, status: project.status },
    property: { id: project.property_id, addressLine: project.address_line, unit: project.unit, city: project.city },
    constantsVersion: settings.version,
    structures: roof.structures.map((st) => ({
      id: st.id,
      name: st.name,
      kind: st.kind,
      revision: st.revision,
      edges: Object.fromEntries(EDGE_KINDS.map((k) => [k, chain(`${st.id}:${k}`)])),
      counts: Object.fromEntries(COUNT_KINDS.map((k) => [k, chain(`${st.id}:${k}`)])),
      sections: roof.sections
        .filter((r) => r.structureId === st.id)
        .map((r) => {
          const latest = roof.drafts.filter((d) => d.sectionId === r.id && d.kind === "roof_area").at(-1);
          return {
            id: r.id,
            structureId: r.structureId,
            name: r.name,
            revision: r.revision,
            pitchText: { exact: r.pitch, low: r.pitchLow, high: r.pitchHigh, highInclusive: r.pitchHighInclusive },
            pitchLabel: r.pitchLabel,
            pitchSource: r.pitchSource,
            pitchAt: r.pitchAt,
            pitchReason: r.pitchReason,
            stories: r.stories,
            layers: r.layers,
            system: r.system,
            eaveOverhangIn: r.eaveOverhangIn,
            excluded: r.excluded,
            exclusionReason: r.exclusionReason,
            roofArea: chain(`${r.id}:roof_area`),
            planArea: chain(`${r.id}:plan_area`),
            draft: latest === undefined ? null : { value: latest.value, label: latest.label, source: latest.source, producedAt: latest.producedAt },
            ...sectionResultView(computed.get(r.id)!),
          };
        }),
    })),
    warnings: q.warnings.filter((w: Warning) => MEASUREMENT_WARNINGS.has(w.code)),
  };
}

// ---------- recording a measurement ----------

/** Text with at most 2 decimals and no sign, padded to 2 decimals ("1.5" → "1.50"). */
function twoDecimals(value: unknown, key: string): string {
  if (typeof value !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(value.trim())) {
    throw new HttpError(400, "invalid", `${key} must be a number as text with at most 2 decimals.`);
  }
  const [whole, frac = ""] = value.trim().split(".");
  return `${BigInt(whole!).toString()}.${frac.padEnd(2, "0")}`;
}

/** numeric(12,2) holds an absolute value below 10^10: whole sq ft, inches or each. */
const STORED_LIMIT = 10n ** 10n;

/**
 * The stored value, as numeric(12,2) text, from the body's value, edge or count. Extra precision is refused, never
 * rounded, and a value too large to store is refused with the kind named, never a server error (review F12).
 */
function readValue(kind: MeasurementKind, b: Record<string, unknown>): string {
  const stored = parseValue(kind, b);
  if (BigInt(stored.split(".")[0]!) >= STORED_LIMIT) {
    throw new HttpError(400, "invalid", `${kind}: that is too large to record (at most 9,999,999,999 ${isArea(kind) ? "sq ft" : isEdge(kind) ? "inches" : "each"}).`);
  }
  return stored;
}

function parseValue(kind: MeasurementKind, b: Record<string, unknown>): string {
  try {
    if (kind === "roof_area") {
      if (typeof b.value !== "string") throw new RangeError("value is the area in sq ft, as text");
      return `${(parseAreaSqFt(b.value, { whole: true }) / 100n).toString()}.00`;
    }
    if (kind === "plan_area") {
      if (typeof b.value !== "string") throw new RangeError("value is the footprint in sq ft, as text");
      return formatSquares(parseAreaSqFt(b.value, { whole: false }));
    }
    if (isEdge(kind)) {
      const e = obj(b.edge);
      if ("lf" in e) {
        if (typeof e.lf !== "string") throw new RangeError("edge.lf is linear feet, as text");
        return `${parseEdge({ lf: e.lf }).toString()}.00`;
      }
      if (typeof e.feet !== "string" || (e.inches !== undefined && typeof e.inches !== "string")) {
        throw new RangeError("edge is { feet, inches } or { lf }, as text");
      }
      return `${parseEdge({ feet: e.feet, ...(e.inches === undefined ? {} : { inches: e.inches as string }) }).toString()}.00`;
    }
    if (typeof b.count !== "string") throw new RangeError("count is a whole number, as text");
    return `${parseCount(b.count).toString()}.00`;
  } catch (error) {
    if (error instanceof RangeError) {
      const what = kind === "roof_area" ? "whole sq ft" : kind === "plan_area" ? "sq ft with at most 2 decimals" : isEdge(kind) ? "feet and inches (0 to 11), or linear feet that come to whole inches" : "a whole count";
      throw new HttpError(400, "invalid", `${kind}: ${error.message}. Enter ${what}; nothing is rounded.`);
    }
    throw error;
  }
}

function isoTime(value: unknown, key: string): string | null {
  if (value === undefined || value === null) return null;
  const at = typeof value === "string" ? new Date(value) : null;
  // Years 1 to 9999 only: the database refuses a year before 1 (review F12).
  if (at === null || Number.isNaN(at.getTime()) || at.getUTCFullYear() < 1 || at.getUTCFullYear() > 9999) {
    throw new HttpError(400, "invalid", `${key} must be a date and time.`);
  }
  if (at.getTime() > Date.now() + 5 * 60_000) throw new HttpError(400, "invalid", `${key} cannot be in the future.`);
  return at.toISOString();
}

/**
 * The current head of a chain: $1 property, $2 structure, $3 section (null for edges and counts), $4 kind. The
 * property narrows it through measurement_property_idx, so a write never scans every measurement (review F27).
 */
export const CHAIN_HEAD_SQL = `select m.id from measurement m
      where m.property_id = $1 and m.structure_id = $2 and m.section_id is not distinct from $3 and m.kind = $4
        and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`;

/** What a correction, retraction or replacement records when the person acknowledged the warning and gave no reason (Carson, 2026-12-16). */
export const NO_REASON_GIVEN = "No reason given (warning acknowledged).";

/** The current head of a chain, or null when the chain is empty. */
export async function chainHead(c: pg.PoolClient, propertyId: string, structureId: string, sectionId: string | null, kind: MeasurementKind): Promise<string | null> {
  const { rows } = await c.query<{ id: string }>(CHAIN_HEAD_SQL, [propertyId, structureId, sectionId, kind]);
  return rows[0]?.id ?? null;
}

const ROW_COLUMNS = `id, structure_id, section_id, project_id, kind, value::text as value, method, source, uncertainty::text as uncertainty,
  includes_waste, footprint_edge, retracted, supersedes_id, reason, measured_at`;

interface Wanted {
  structure_id: string;
  section_id: string | null;
  project_id: string;
  kind: MeasurementKind;
  value: string | null;
  method: MeasurementMethod;
  source: string;
  uncertainty: string | null;
  includes_waste: boolean;
  footprint_edge: FootprintEdge | null;
  retracted: boolean;
  supersedes_id: string | null;
  reason: string | null;
  measured_at: string | null;
}

const same = (a: unknown, b: unknown): boolean => (a === null || a === undefined ? b === null || b === undefined : String(a) === String(b));

/** The same key with the same content is a replay; with other content it is refused (invariant 4). */
async function replayMeasurement(c: pg.PoolClient, key: string, want: Wanted): Promise<string | null> {
  const { rows } = await c.query<Record<string, unknown>>(`select ${ROW_COLUMNS} from measurement where idempotency_key = $1`, [key]);
  const row = rows[0];
  if (!row) return null;
  const matches = Object.entries(want).every(([col, v]) => {
    if (col === "measured_at") return v === null || new Date(row.measured_at as Date).toISOString() === v;
    return same(row[col], v);
  });
  if (!matches) throw new HttpError(409, "key_reused", "This key was already used for a different measurement.");
  return row.id as string;
}

/**
 * A30 (decision 6): while the Project has an accepted quote version, a checklist answer or a finding answers 409 `locked_after_acceptance`
 * (the inspection routes call this). Measurement writes are NOT locked here (2026-12-10): FX07 and the change order re-measure after
 * acceptance, and the accepted version's pinned measurements (estimate_version_measurement, append-only) are the lock.
 */
export async function assertQuoteNotAccepted(c: pg.PoolClient, projectId: string): Promise<void> {
  const { rows } = await c.query("select 1 from estimate_version where project_id = $1 and state = 'accepted' limit 1", [projectId]);
  if (rows[0]) throw new HttpError(409, "locked_after_acceptance", "This job has an accepted quote version; its checklist and findings no longer change.");
}

function noReasonWarning(corrections: { kind: string; supersedes: unknown }[], retraction: boolean): AckWarning {
  return {
    key: "measurement.correction_without_reason",
    text: `A ${retraction ? "retraction" : "correction"} is normally given a reason, and none was given. It is recorded as: ${NO_REASON_GIVEN}`,
    values: { corrections: corrections.map((x) => ({ kind: x.kind, supersedes: String(x.supersedes) })).sort((p, q) => p.kind.localeCompare(q.kind)) },
  };
}

export function registerMeasurementRoutes(api: express.Router, route: Route, options: { settingsFor: SettingsFor }): void {
  const { settingsFor } = options;

  api.get("/projects/:id/measurements", route("measurement.read", async (req, _a, c) => {
    const project = await getProjectRef(c, idParam(req));
    return { body: await measurementsView(c, project, await settingsFor(c, project.id)) };
  }));

  /** Records one measurement (or answers its conflict): the body of POST /projects/:id/measurements, and each value of a batch. */
  const recordMeasurement = async (c: pg.PoolClient, actor: Actor, project: ProjectRef, b: Record<string, unknown>, askedAlready = false): Promise<{ status: number; body: Record<string, unknown> }> => {
    const key = b.key === undefined || b.key === null ? null : b.key;
    if (key !== null && (typeof key !== "string" || key.length < 8 || key.length > 200)) throw new HttpError(400, "invalid", "key must be 8 to 200 characters.");
    const kind = oneOf(b, "kind", MEASUREMENT_KINDS);
    const method = oneOf(b, "method", MEASUREMENT_METHODS);
    if (!methodsFor(kind).includes(method)) throw new HttpError(400, "invalid", `${kind} is taken by ${methodsFor(kind).join(" or ")}, not ${method}.`);

    // Where it belongs: an area on a section, an edge or count on a structure, on this Project's Property (else 404).
    let structureId: string;
    let sectionId: string | null = null;
    if (isArea(kind)) {
      if (!isUuid(b.sectionId)) throw new HttpError(400, "invalid", "An area belongs to a section: send sectionId.");
      const { rows } = await c.query<{ structure_id: string }>(
        `select r.structure_id from roof_section r join structure st on st.company_id = r.company_id and st.id = r.structure_id
          where r.id = $1 and st.property_id = $2`,
        [b.sectionId, project.property_id],
      );
      if (!rows[0]) throw new HttpError(404, "not_found", "That section is not on this Project's property.");
      structureId = rows[0].structure_id;
      sectionId = b.sectionId;
    } else {
      if (b.sectionId !== undefined && b.sectionId !== null) throw new HttpError(400, "invalid", "Edges and counts belong to the structure: send structureId, not sectionId.");
      if (!isUuid(b.structureId)) throw new HttpError(400, "invalid", "Edges and counts belong to a structure: send structureId.");
      const { rows } = await c.query("select 1 from structure where id = $1 and property_id = $2", [b.structureId, project.property_id]);
      if (!rows[0]) throw new HttpError(404, "not_found", "That structure is not on this Project's property.");
      structureId = b.structureId;
    }

    const retract = b.retract === true;
    if (b.retract !== undefined && typeof b.retract !== "boolean") throw new HttpError(400, "invalid", "retract must be true or false.");
    const supersedes = b.supersedes === undefined || b.supersedes === null ? null : b.supersedes;
    if (supersedes !== null && !isUuid(supersedes)) throw new HttpError(400, "invalid", "supersedes must be the id of the measurement you are correcting.");
    const reason = optionalText(b, "reason", 1000) ?? null;
    if (retract && supersedes === null) throw new HttpError(400, "invalid", "A retraction names the measurement it retracts in supersedes.");
    const value = retract ? null : readValue(kind, b);
    const includesWaste = b.includesWaste === true;
    if (b.includesWaste !== undefined && typeof b.includesWaste !== "boolean") throw new HttpError(400, "invalid", "includesWaste must be true or false.");
    if (includesWaste && (method !== "typed_report_total" || kind === "roof_vent" || kind === "pipe_boot")) {
      throw new HttpError(400, "invalid", "Only a typed report total of an area or edge can include waste (P10).");
    }
    let footprintEdge: FootprintEdge | null = null;
    if (kind === "plan_area" && !retract) footprintEdge = oneOf(b, "footprintEdge", FOOTPRINT_EDGES);
    else if (b.footprintEdge !== undefined && b.footprintEdge !== null) throw new HttpError(400, "invalid", "footprintEdge belongs to a footprint area.");
    // A ± in the stored value's own unit: sq ft for areas, inches for edges, each for counts. Above 0 it raises a
    // nonblocking warning on the draft quote and the Measurements screen; the value still counts as recorded (Dec. 6).
    const uncertainty = b.uncertainty === undefined || b.uncertainty === null ? null : twoDecimals(b.uncertainty, "uncertainty");

    const want: Wanted = {
      structure_id: structureId,
      section_id: sectionId,
      project_id: project.id,
      kind,
      value,
      method,
      source: text(b, "source", 200),
      uncertainty,
      includes_waste: includesWaste,
      footprint_edge: footprintEdge,
      retracted: retract,
      supersedes_id: supersedes,
      reason: reason ?? (supersedes !== null ? NO_REASON_GIVEN : null),
      measured_at: isoTime(b.measuredAt, "measuredAt"),
    };

    const done = async (id: string, status: number) => {
      const view = await measurementsView(c, project, await settingsFor(c, project.id));
      const st = view.structures.find((s) => s.id === structureId)!;
      const { rows } = await c.query<MeasurementDbRow>(`select ${MEASUREMENT_JSON} as m from measurement m where m.id = $1`, [id]);
      const row = (rows[0] as unknown as { m: MeasurementDbRow }).m;
      return {
        status,
        body: {
          measurement: measurementView(row),
          ...(sectionId === null
            ? { structure: { id: st.id, name: st.name, edges: st.edges, counts: st.counts } }
            : { section: st.sections.find((s) => s.id === sectionId)! }),
          warnings: view.warnings,
        },
      };
    };

    if (key !== null) {
      const again = await replayMeasurement(c, key, want);
      if (again) return done(again, 200);
    }

    const conflict = async () => {
      // A concurrent request with this key may have made the row after the first replay check: a retry gets its
      // own row back, never a 409 (invariant 4; review F30, seen in CI under load).
      if (key !== null) {
        const again = await replayMeasurement(c, key, want);
        if (again) return done(again, 200);
      }
      const headId = await chainHead(c, project.property_id, structureId, sectionId, kind);
      if (supersedes !== null) {
        return {
          status: 409,
          body: { error: "stale_revision", message: "That measurement was already corrected; correct the current one instead.", headId, ...(headId === null ? {} : { details: await changeDetails(c, "measurement", headId) }) },
        };
      }
      return {
        status: 409,
        body: { error: "already_measured", message: "This is already measured: send supersedes with the current measurement's id to correct it.", headId, ...(headId === null ? {} : { details: await changeDetails(c, "measurement", headId) }) },
      };
    };

    if (supersedes !== null) {
      const { rows } = await c.query<{ structure_id: string; section_id: string | null; kind: MeasurementKind }>(
        "select structure_id, section_id, kind from measurement where id = $1",
        [supersedes],
      );
      const prior = rows[0];
      if (!prior) throw new HttpError(404, "not_found", "The measurement to correct was not found.");
      if (prior.structure_id !== structureId || prior.section_id !== sectionId || prior.kind !== kind) {
        throw new HttpError(400, "invalid", "A correction keeps the section or structure and the kind of the measurement it corrects.");
      }
      const next = await c.query("select 1 from measurement where supersedes_id = $1", [supersedes]);
      if (next.rowCount) return conflict();
    } else if (await chainHead(c, project.property_id, structureId, sectionId, kind)) {
      return conflict();
    }

    // A correction or retraction is normally given a reason: without one the person is warned, and the record says so (not a block).
    if (supersedes !== null && !reason && !askedAlready) {
      await requireAcknowledged(c, { table: "project", id: project.id, projectId: project.id }, [noReasonWarning([{ kind, supersedes }], retract)], b);
    }
    const label = method === "typed_report_total" ? "entered" : "measured";
    const inserted = await c.query<{ id: string }>(
      `insert into measurement (company_id, property_id, structure_id, section_id, project_id, kind, value, method, label, source, uncertainty,
         includes_waste, footprint_edge, retracted, supersedes_id, reason, idempotency_key, measured_at, recorded_by)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, coalesce($17::timestamptz, now()), $18)
       on conflict do nothing returning id`,
      [project.property_id, structureId, sectionId, project.id, kind, value, method, label, want.source, uncertainty, includesWaste,
        footprintEdge, retract, supersedes, want.reason, key, want.measured_at, actor.userId],
    );
    if (inserted.rows[0]) return done(inserted.rows[0].id, 201);
    // A concurrent request took the key, the correction or the first row of the chain.
    if (key !== null) {
      const again = await replayMeasurement(c, key, want);
      if (again) return done(again, 200);
    }
    return conflict();
  };

  api.post("/projects/:id/measurements", route("measurement.write", async (req, actor, c) => recordMeasurement(c, actor, await getProjectRef(c, idParam(req)), obj(req.body))));

  // A30: up to six edge and count values for one structure, saved together in this one transaction: each with its own supersedes, one
  // shared reason, one key (each value's own key derives from it). A refusal on any one answers with that error and writes none of them.
  api.post("/projects/:id/measurements/batch", route("measurement.write", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    const key = b.key === undefined || b.key === null ? null : b.key;
    if (key !== null && (typeof key !== "string" || key.length < 8 || key.length > 200)) throw new HttpError(400, "invalid", "key must be 8 to 200 characters.");
    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > BATCH_MAX) throw new HttpError(400, "invalid", `items is 1 to ${BATCH_MAX} edge or count values.`);
    if (!isUuid(b.structureId)) throw new HttpError(400, "invalid", "Edges and counts belong to a structure: send structureId.");
    const reason = optionalText(b, "reason", 1000);
    const items = b.items.map((raw: unknown) => obj(raw));
    const kinds = items.map((i) => oneOf(i, "kind", [...EDGE_KINDS, ...COUNT_KINDS] as const));
    if (new Set(kinds).size !== kinds.length) throw new HttpError(400, "invalid", "Each kind appears once in a batch.");
    const corrections = items.flatMap((i, n) => (i.supersedes !== undefined && i.supersedes !== null ? [{ kind: kinds[n]!, supersedes: i.supersedes }] : []));
    if (corrections.length && !reason) {
      await requireAcknowledged(c, { table: "project", id: project.id, projectId: project.id }, [noReasonWarning(corrections, items.some((i) => i.retract === true))], b);
    }
    const results: Array<{ status: number; body: Record<string, unknown> }> = [];
    for (const [i, item] of items.entries()) {
      if (item.structureId !== undefined || item.sectionId !== undefined || item.reason !== undefined || item.key !== undefined) {
        throw new HttpError(400, "invalid", "structureId, reason and key are sent once for the batch, not on each value.");
      }
      results.push(await recordMeasurement(c, actor, project, { ...item, structureId: b.structureId, ...(reason === undefined ? {} : { reason }), ...(key === null ? {} : { key: `${createHash("sha256").update(key).digest("hex")}:${i}` }) }, true));
    }
    const failed = results.find((r) => r.status >= 400);
    if (failed) {
      // Thrown, so the transaction rolls back and no value of the batch is kept.
      const { error, message, ...extra } = failed.body as { error: string; message: string } & Record<string, unknown>;
      throw new HttpError(failed.status, error, message, extra);
    }
    const last = results.at(-1)!.body;
    return {
      status: results.some((r) => r.status === 201) ? 201 : 200,
      body: { measurements: results.map((r) => r.body.measurement), structure: last.structure, warnings: last.warnings },
    };
  }));
}
