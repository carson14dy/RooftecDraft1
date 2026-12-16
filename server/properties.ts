import type express from "express";
import type pg from "pg";

import { parsePitchText, ROOF_SYSTEMS } from "@rooftec/domain";

import { type Action, can, HttpError } from "./authorize";
import { geocode, type GeocodeArea } from "./geocode";
import { getArea } from "./areas";
import { type Handler, idParam, oneOf, optionalText, revision, staleOrMissing, text } from "./http";
import { isUuid } from "./db";
import { NO_REASON_GIVEN } from "./measurements";
import { requireAcknowledged } from "./warnings";

/**
 * Properties (T6): the one shared Property record behind Map, Leads, Projects and Organizer (G1).
 * Identity before address (A9, A23): a pin-only Property is allowed, and its location carries a source and
 * a label (a manual pin is entered; a Census point is a draft; City coordinates are never stored, F1).
 * Roof history is contractor-entered; a conflict keeps every source and the reviewer's selection (Dec. 9).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const STRUCTURE_KINDS = ["house", "detached_garage", "other"] as const;
/** A section's pitch label: draft and inferred never sit on a section (N18-17). */
const PITCH_LABELS = ["measured", "entered"] as const;

export const STRUCTURE_COLUMNS = "id, property_id, name, kind, revision";
export const SECTION_COLUMNS = `id, structure_id, name, pitch::text as pitch, pitch_low::text as pitch_low, pitch_high::text as pitch_high,
  pitch_high_inclusive, pitch_label, pitch_source, pitch_at, pitch_reason, stories, layers, system, eave_overhang_in::text as eave_overhang_in,
  excluded_from_scope, exclusion_reason, revision`;

export function structureView(r: Record<string, unknown>) {
  return { id: r.id, propertyId: r.property_id, name: r.name, kind: r.kind, revision: r.revision };
}

export function sectionView(r: Record<string, unknown>) {
  return {
    id: r.id,
    structureId: r.structure_id,
    name: r.name,
    pitch: r.pitch,
    pitchLow: r.pitch_low,
    pitchHigh: r.pitch_high,
    pitchHighInclusive: r.pitch_high_inclusive,
    pitchLabel: r.pitch_label,
    pitchSource: r.pitch_source,
    pitchAt: r.pitch_at,
    pitchReason: r.pitch_reason,
    stories: r.stories,
    layers: r.layers,
    system: r.system,
    eaveOverhangIn: r.eave_overhang_in,
    excluded: r.excluded_from_scope,
    exclusionReason: r.exclusion_reason,
    revision: r.revision,
  };
}

/** An optional idempotency key: 8 to 200 characters, or absent. */
export function idempotencyKey(b: Record<string, unknown>): string | undefined {
  if (b.key === undefined || b.key === null) return undefined;
  if (typeof b.key !== "string" || b.key.length < 8 || b.key.length > 200) throw new HttpError(400, "invalid", "key must be 8 to 200 characters.");
  return b.key;
}

const same = (a: unknown, b: unknown): boolean => (a === null || a === undefined ? b === null || b === undefined : String(a) === String(b));

/**
 * The T7 pattern for a create with a key: the row this key made when the content matches, null when the key is
 * new, and 409 when the key was used for something else. `want` names columns and the values the request sends.
 * While the row is as it was made (revision 1) every column in `want` must match. Once someone has edited it, its
 * columns no longer say what the key carried, so only `fixed` (the columns that never change after a create)
 * must match, and a retry of the original create gets the row it made, as in T7 (review F17). `columns` must
 * include revision.
 */
export async function replay(
  c: pg.PoolClient,
  table: "structure" | "roof_section" | "product",
  columns: string,
  key: string,
  want: Record<string, unknown>,
  fixed: readonly string[],
): Promise<Record<string, unknown> | null> {
  const { rows } = await c.query<Record<string, unknown>>(`select ${columns} from ${table} where idempotency_key = $1`, [key]);
  const row = rows[0];
  if (!row) return null;
  const compared = row.revision === 1 ? Object.keys(want) : fixed;
  if (compared.every((col) => same(row[col], want[col]))) return row;
  throw new HttpError(409, "key_reused", "This key was already used for a different request.");
}

/** Rise per 12 as stored: text, at most 2 decimals, 0 to 24; never rounded (QTY-4, S28). */
function pitchText(value: unknown, key: string): string {
  try {
    return parsePitchText(value);
  } catch {
    throw new HttpError(400, "invalid", `${key} is rise per 12, from 0 to 24, with at most 2 decimals; it is never rounded.`);
  }
}

const hundredths = (pitch: string): bigint => BigInt(pitch.replace(".", ""));

interface PitchInput {
  pitch: string | null;
  low: string | null;
  high: string | null;
  highInclusive: boolean | null;
  label: (typeof PITCH_LABELS)[number] | null;
  source: string | null;
}

/** An exact pitch or a range (top included unless said otherwise), with its label and source; or no pitch. */
function readPitch(b: Record<string, unknown>): PitchInput {
  const present = (k: string) => b[k] !== undefined && b[k] !== null;
  if (present("pitchLabel") && !PITCH_LABELS.includes(b.pitchLabel as never)) {
    throw new HttpError(400, "invalid", "pitchLabel must be measured or entered: a draft or inferred pitch never sits on a section (N18-17).");
  }
  const exact = present("pitch");
  const ranged = present("pitchLow") || present("pitchHigh");
  if (exact && ranged) throw new HttpError(400, "invalid", "Send an exact pitch or a range, not both.");
  if (!exact && !ranged) {
    // A label or source with no pitch would be dropped, so it is refused, on a create as on an edit (review F16).
    if (present("pitchLabel") || present("pitchSource") || present("pitchHighInclusive")) {
      throw new HttpError(400, "invalid", "Send the pitch (or its range) together with its label and source.");
    }
    return { pitch: null, low: null, high: null, highInclusive: null, label: null, source: null };
  }
  const label = (present("pitchLabel") ? b.pitchLabel : "entered") as PitchInput["label"];
  const source = optionalText(b, "pitchSource", 60) ?? "entered";
  if (exact) return { pitch: pitchText(b.pitch, "pitch"), low: null, high: null, highInclusive: null, label, source };
  if (!present("pitchLow") || !present("pitchHigh")) throw new HttpError(400, "invalid", "A pitch range needs pitchLow and pitchHigh.");
  const low = pitchText(b.pitchLow, "pitchLow");
  const high = pitchText(b.pitchHigh, "pitchHigh");
  const inclusive = b.pitchHighInclusive === undefined || b.pitchHighInclusive === null ? true : b.pitchHighInclusive;
  if (typeof inclusive !== "boolean") throw new HttpError(400, "invalid", "pitchHighInclusive must be true or false.");
  if (!(hundredths(low) < hundredths(high) || (low === high && inclusive))) throw new HttpError(400, "invalid", "The pitch range is empty.");
  return { pitch: null, low, high, highInclusive: inclusive, label, source };
}

const wholeIn = (value: unknown, key: string, min: number, max: number): number | null => {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, "invalid", `${key} must be a whole number from ${min} to ${max}.`);
  }
  return value;
};

/** Stories, layers and system (S30). Undefined means "not sent", which a PATCH leaves as it is. */
function readConditions(b: Record<string, unknown>, patch: boolean) {
  const pick = (k: string) => (b[k] === undefined ? (patch ? undefined : null) : b[k]);
  const stories = pick("stories");
  const layers = pick("layers");
  const system = pick("system");
  return {
    stories: stories === undefined ? undefined : wholeIn(stories, "stories", 1, 10),
    layers: layers === undefined ? undefined : wholeIn(layers, "layers", 0, 5),
    system: system === undefined || system === null ? system : oneOf({ system }, "system", ROOF_SYSTEMS),
  };
}

/** The eave overhang in inches, to one decimal (W4), as text; null clears it. */
function overhang(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{1,4}(\.\d)?$/.test(value.trim())) {
    throw new HttpError(400, "invalid", "eaveOverhangIn is inches as text, with at most one decimal.");
  }
  return value.trim();
}

const PROPERTY_COLUMNS = `p.id, p.address_line, p.unit, p.city, p.state, p.postal_code,
  st_y(p.location::geometry) as lat, st_x(p.location::geometry) as lng, p.location_source, p.location_label,
  p.city_source_id, p.city_source_at, p.revision`;

async function getProperty(c: pg.PoolClient, id: string) {
  const { rows } = await c.query(`select ${PROPERTY_COLUMNS} from property p where p.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return rows[0];
}

export function registerPropertyRoutes(api: express.Router, route: Route): void {
  // The map's list: stored points only (pins and Census drafts); City-located properties have none.
  api.get("/properties", route("property.read", async (_req, _a, c) => {
    const { rows } = await c.query(
      `select ${PROPERTY_COLUMNS},
              (select count(*)::int from project pj where pj.property_id = p.id and pj.status = 'open' and pj.deleted_at is null) as open_projects
       from property p order by p.created_at desc limit 500`,
    );
    return { body: rows };
  }));

  api.get("/properties/:id", route("property.read", async (req, actor, c) => {
    const id = idParam(req);
    const property = await getProperty(c, id);
    const q = async (sql: string) => (await c.query(sql, [id])).rows;
    return {
      body: {
        ...property,
        // Decimals go out as text, exactly as stored; a range's ends, its label and the S30 conditions with them.
        structures: await q(`select s.id, s.name, s.kind, s.revision,
                               coalesce(json_agg(json_build_object('id', r.id, 'name', r.name, 'pitch', r.pitch::text, 'pitchSource', r.pitch_source,
                                 'pitchLow', r.pitch_low::text, 'pitchHigh', r.pitch_high::text, 'pitchHighInclusive', r.pitch_high_inclusive,
                                 'pitchLabel', r.pitch_label, 'pitchReason', r.pitch_reason, 'stories', r.stories, 'layers', r.layers, 'system', r.system,
                                 'excluded', r.excluded_from_scope, 'exclusionReason', r.exclusion_reason, 'revision', r.revision)
                                 order by r.created_at) filter (where r.id is not null), '[]') as sections
                             from structure s left join roof_section r on r.structure_id = s.id
                             where s.property_id = $1 group by s.id order by s.created_at`),
        // Without project.read (the Estimator) only what the Measurements link needs, never the lead or its next
        // action (permissions.md: enforced on fields; review F13).
        projects: can(actor, "project.read")
          ? await q(`select id, work_type, status, lead_class, next_action, to_char(next_action_due, 'YYYY-MM-DD') as next_action_due,
                       repeat_of, created_at from project where property_id = $1 and deleted_at is null order by created_at`)
          : await q("select id, work_type, status from project where property_id = $1 and deleted_at is null order by created_at"),
        history: await q(`select e.id, e.year, e.work, e.detail, e.selected_source_id, e.selected_by, e.selected_at, e.selection_reason, e.revision,
                            coalesce(json_agg(json_build_object('id', s.id, 'kind', s.kind, 'givenBy', s.given_by, 'claim', s.claim,
                              'evidence', s.evidence) order by s.created_at) filter (where s.id is not null), '[]') as sources
                          from roof_history_entry e left join roof_history_source s on s.entry_id = e.id
                          where e.property_id = $1 group by e.id order by e.year desc, e.created_at desc`),
      },
    };
  }));

  // A manual pin is an entered location (A23).
  api.patch("/properties/:id/location", route("property.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const { lat, lng } = b;
    if (typeof lat !== "number" || typeof lng !== "number" || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new HttpError(400, "invalid", "lat and lng must be numbers in range.");
    }
    const { rows } = await c.query(
      `update property set location = st_setsrid(st_makepoint($1, $2), 4326)::geography, location_source = 'manual_pin', location_label = 'entered'
       where id = $3 and revision = $4 returning id`,
      [lng, lat, id, revision(b)],
    );
    return rows[0] ? { body: await getProperty(c, id) } : staleOrMissing(c, "property", id);
  }));

  // A detached garage is another Structure (S30); each has its own RoofSections (FX01). Structures and sections are
  // measurements' frame, so Owner/Admin and the Estimator edit them (Dec. 10). Creates carry an optional key: the
  // same key and content returns what it made, and the same key with other content is refused (invariant 4).
  api.post("/properties/:id/structures", route("measurement.write", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const key = idempotencyKey(b);
    const want = { property_id: id, name: text(b, "name", 100), kind: oneOf({ kind: b.kind ?? "house" }, "kind", STRUCTURE_KINDS) };
    const again = key ? await replay(c, "structure", STRUCTURE_COLUMNS, key, want, ["property_id"]) : null;
    if (again) return { body: structureView(again) };
    await getProperty(c, id);
    const { rows } = await c.query(
      `insert into structure (company_id, property_id, name, kind, idempotency_key) values (app_company_id(), $1, $2, $3, $4)
       on conflict do nothing returning ${STRUCTURE_COLUMNS}`,
      [id, want.name, want.kind, key ?? null],
    );
    if (rows[0]) return { status: 201, body: structureView(rows[0]) };
    // Another request with this key won the race.
    return { body: structureView((await replay(c, "structure", STRUCTURE_COLUMNS, key!, want, ["property_id"]))!) };
  }));
  api.patch("/structures/:id", route("measurement.write", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const sets: Array<[string, unknown]> = [];
    if (b.name !== undefined) sets.push(["name", text(b, "name", 100)]);
    if (b.kind !== undefined) sets.push(["kind", oneOf(b, "kind", STRUCTURE_KINDS)]);
    const rev = revision(b);
    if (!sets.length) throw new HttpError(400, "invalid", "Send name or kind to change.");
    const { rows } = await c.query(
      `update structure set ${sets.map(([col], i) => `${col} = $${i + 1}`).join(", ")} where id = $${sets.length + 1} and revision = $${sets.length + 2}
       returning ${STRUCTURE_COLUMNS}`,
      [...sets.map(([, v]) => v), id, rev],
    );
    return rows[0] ? { body: structureView(rows[0]) } : staleOrMissing(c, "structure", id);
  }));

  api.post("/structures/:id/sections", route("measurement.write", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const key = idempotencyKey(b);
    // A create takes the name, pitch and conditions; the overhang and an exclusion are set by editing the section,
    // never silently dropped (review F16).
    for (const k of ["eaveOverhangIn", "excluded", "exclusionReason"]) {
      if (b[k] !== undefined && b[k] !== null) throw new HttpError(400, "invalid", `${k} is set by editing the section once it is added.`);
    }
    const pitch = readPitch(b);
    const conditions = readConditions(b, false);
    const want = {
      structure_id: id,
      name: text(b, "name", 100),
      pitch: pitch.pitch,
      pitch_low: pitch.low,
      pitch_high: pitch.high,
      pitch_high_inclusive: pitch.highInclusive,
      pitch_label: pitch.label,
      pitch_source: pitch.source,
      stories: conditions.stories ?? null,
      layers: conditions.layers ?? null,
      system: conditions.system ?? null,
    };
    const again = key ? await replay(c, "roof_section", SECTION_COLUMNS, key, want, ["structure_id"]) : null;
    if (again) return { body: sectionView(again) };
    const exists = await c.query("select 1 from structure where id = $1", [id]);
    if (!exists.rowCount) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query(
      `insert into roof_section (company_id, structure_id, name, pitch, pitch_low, pitch_high, pitch_high_inclusive, pitch_label, pitch_source,
         pitch_at, stories, layers, system, idempotency_key)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, case when $7::data_label is null then null else now() end, $9, $10, $11, $12)
       on conflict do nothing returning ${SECTION_COLUMNS}`,
      [id, want.name, want.pitch, want.pitch_low, want.pitch_high, want.pitch_high_inclusive, want.pitch_label, want.pitch_source,
        want.stories, want.layers, want.system, key ?? null],
    );
    if (rows[0]) return { status: 201, body: sectionView(rows[0]) };
    return { body: sectionView((await replay(c, "roof_section", SECTION_COLUMNS, key!, want, ["structure_id"]))!) };
  }));

  // Edits a section with the revision it read (invariant 7). A section never moves to another structure, and it
  // is excluded with a reason rather than deleted (photos point at it). The audit row keeps before and after.
  api.patch("/sections/:id", route("measurement.write", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    if (b.structureId !== undefined || b.structure_id !== undefined) {
      throw new HttpError(400, "invalid", "A section stays on its structure; add a new section on the other one instead.");
    }
    const rev = revision(b);
    const sets: Array<[string, unknown, string?]> = [];
    const at0 = (col: string) => sets.findIndex(([name]) => name === col);
    if (b.name !== undefined) sets.push(["name", text(b, "name", 100)]);
    const pitchKeys = ["pitch", "pitchLow", "pitchHigh", "pitchHighInclusive", "pitchLabel", "pitchSource"];
    let sourceSent = false;
    if (["pitch", "pitchLow", "pitchHigh"].some((k) => k in b)) {
      const pitch = readPitch(b);
      // An edit names the pitch's label: the create's "entered" default would relabel a measured pitch (review F6).
      if (pitch.label !== null && (b.pitchLabel === undefined || b.pitchLabel === null)) {
        throw new HttpError(400, "invalid", "Send pitchLabel (measured or entered) with the pitch; an edit never relabels a pitch by default.");
      }
      sourceSent = b.pitchSource !== undefined && b.pitchSource !== null;
      sets.push(
        ["pitch", pitch.pitch, "numeric"],
        ["pitch_low", pitch.low, "numeric"],
        ["pitch_high", pitch.high, "numeric"],
        ["pitch_high_inclusive", pitch.highInclusive, "boolean"],
        ["pitch_label", pitch.label, "data_label"],
        ["pitch_source", pitch.source, "text"],
      );
    } else if (pitchKeys.some((k) => k in b)) {
      throw new HttpError(400, "invalid", "Send the pitch (or its range) together with its label and source.");
    }
    const conditions = readConditions(b, true);
    if (conditions.stories !== undefined) sets.push(["stories", conditions.stories]);
    if (conditions.layers !== undefined) sets.push(["layers", conditions.layers]);
    if (conditions.system !== undefined) sets.push(["system", conditions.system, "roof_system"]);
    if ("eaveOverhangIn" in b) sets.push(["eave_overhang_in", overhang(b.eaveOverhangIn)]);
    if ("excluded" in b) {
      if (typeof b.excluded !== "boolean") throw new HttpError(400, "invalid", "excluded must be true or false.");
      const reason = optionalText(b, "exclusionReason", 500);
      if (b.excluded && !reason) throw new HttpError(400, "invalid", "Excluding a section needs a reason (it prints under Work not included).");
      sets.push(["excluded_from_scope", b.excluded], ["exclusion_reason", b.excluded ? reason : null]);
    } else if ("exclusionReason" in b) {
      throw new HttpError(400, "invalid", "Send exclusionReason together with excluded.");
    }
    if (!sets.length) throw new HttpError(400, "invalid", "Nothing to change.");
    // A30: a reason sent with a pitch change or retraction is kept with the section and in the audit history. Changing or retracting a pitch
    // already on file with no reason is a warning (Carson, 2026-12-16): Acknowledge stores NO_REASON_GIVEN. A change without a reason on a
    // section with no pitch yet clears the earlier reason.
    if (at0("pitch") >= 0) {
      const reason = optionalText(b, "reason", 500);
      const cols = ["pitch", "pitch_low", "pitch_high", "pitch_high_inclusive", "pitch_label"];
      const { rows: before } = await c.query<{ unchanged: boolean; had: boolean }>(
        `select row(pitch, pitch_low, pitch_high, pitch_high_inclusive, pitch_label) is not distinct from row(${cols.map((col, i) => `$${i + 1}::${sets[at0(col)]![2]}`).join(", ")}) as unchanged,
                (pitch is not null or pitch_low is not null) as had
           from roof_section where id = $${cols.length + 1}`,
        [...cols.map((col) => sets[at0(col)]![1]), id],
      );
      if (before[0] && !before[0].unchanged) {
        const retract = sets[at0("pitch")]![1] === null && sets[at0("pitch_low")]![1] === null;
        if (before[0].had && !reason) {
          const now = retract ? "retract" : sets[at0("pitch")]![1] !== null ? String(sets[at0("pitch")]![1]) : `${String(sets[at0("pitch_low")]![1])} to ${String(sets[at0("pitch_high")]![1])}`;
          await requireAcknowledged(c, { table: "roof_section", id, projectId: null }, [{
            key: "measurement.pitch_without_reason",
            text: `${retract ? "A pitch retraction" : "A pitch correction"} is normally given a reason, and none was given. It is recorded as: ${NO_REASON_GIVEN}`,
            values: { pitch: now, revision: rev },
          }], b);
        }
        sets.push(["pitch_reason", reason ?? (before[0].had ? NO_REASON_GIVEN : null), "text"]);
      }
    }
    const assignments = sets.map(([col, , cast], i) => `${col} = $${i + 1}${cast ? `::${cast}` : ""}`);
    const at = (col: string) => sets.findIndex(([name]) => name === col);
    if (at("pitch") >= 0) {
      // The same pitch, range and label is not a new reading: its time stays, and so does its source unless one is
      // sent (review F6). On the right of SET, the columns are the stored values.
      const param = (col: string) => `$${at(col) + 1}::${sets[at(col)]![2]}`;
      const stored = "row(pitch, pitch_low, pitch_high, pitch_high_inclusive, pitch_label)";
      const unchanged = `${stored} is not distinct from row(${["pitch", "pitch_low", "pitch_high", "pitch_high_inclusive", "pitch_label"].map(param).join(", ")})`;
      if (!sourceSent) assignments[at("pitch_source")] = `pitch_source = case when ${unchanged} then pitch_source else ${param("pitch_source")} end`;
      assignments.push(`pitch_at = case when ${unchanged} then pitch_at when ${param("pitch_label")} is null then null else now() end`);
    }
    const { rows } = await c.query(
      `update roof_section set ${assignments.join(", ")} where id = $${sets.length + 1} and revision = $${sets.length + 2} returning ${SECTION_COLUMNS}`,
      [...sets.map(([, v]) => v), id, rev],
    );
    return rows[0] ? { body: sectionView(rows[0]) } : staleOrMissing(c, "roof_section", id);
  }));

  // Roof history (Dec. 9): an entry with its first source; more sources make a conflict; Owner/Admin selects.
  const source = (b: Record<string, unknown>) => ({
    kind: text(b, "kind", 80),
    givenBy: text(b, "givenBy", 120),
    claim: optionalText(b, "claim", 1000) ?? null,
    evidence: optionalText(b, "evidence", 500) ?? null,
  });
  api.post("/properties/:id/history", route("property.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    await getProperty(c, id);
    const year = text(b, "year", 4);
    if (!/^\d{4}$/.test(year)) throw new HttpError(400, "invalid", "year must be four digits.");
    const s = source(obj(b.source));
    const entry = await c.query<{ id: string }>(
      "insert into roof_history_entry (company_id, property_id, year, work, detail) values (app_company_id(), $1, $2, $3, $4) returning id",
      [id, year, text(b, "work", 200), optionalText(b, "detail", 2000) ?? null],
    );
    await c.query(
      "insert into roof_history_source (company_id, entry_id, kind, given_by, claim, evidence) values (app_company_id(), $1, $2, $3, $4, $5)",
      [entry.rows[0]!.id, s.kind, s.givenBy, s.claim, s.evidence],
    );
    return { status: 201, body: { id: entry.rows[0]!.id } };
  }));
  api.post("/history/:id/sources", route("property.manage", async (req, _a, c) => {
    const id = idParam(req);
    const s = source(obj(req.body));
    const exists = await c.query("select 1 from roof_history_entry where id = $1", [id]);
    if (!exists.rowCount) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query(
      "insert into roof_history_source (company_id, entry_id, kind, given_by, claim, evidence) values (app_company_id(), $1, $2, $3, $4, $5) returning id",
      [id, s.kind, s.givenBy, s.claim, s.evidence],
    );
    return { status: 201, body: rows[0] };
  }));
  api.post("/history/:id/select", route("history.confirm", async (req, a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    if (!isUuid(b.sourceId)) throw new HttpError(400, "invalid", "sourceId must be one of this entry's sources.");
    const belongs = await c.query("select 1 from roof_history_source where id = $1 and entry_id = $2", [b.sourceId, id]);
    if (!belongs.rowCount) throw new HttpError(400, "invalid", "sourceId must be one of this entry's sources.");
    const { rows } = await c.query(
      `update roof_history_entry set selected_source_id = $1, selected_by = $2, selected_at = now(), selection_reason = $3
       where id = $4 and revision = $5 returning id`,
      [b.sourceId, a.userId, text(b, "reason", 1000), id, revision(b)],
    );
    if (!rows[0]) {
      const r = await c.query<{ revision: number }>("select revision from roof_history_entry where id = $1", [id]);
      if (!r.rows[0]) throw new HttpError(404, "not_found", "Not found.");
      throw new HttpError(409, "stale_revision", `This entry changed since you read it; it is now at revision ${r.rows[0].revision}.`);
    }
    return { body: { id, selectedSourceId: b.sourceId } };
  }));

  // Address search: City first, Census fallback (F1). Read-only; nothing here is stored.
  api.get("/geocode", route("property.read", async (req, _a, c) => {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    if (q.trim().length < 3) throw new HttpError(400, "invalid", "Type at least three characters of the address.");
    // A60b: an `area` names the city and box the search is held to. None given: Sioux Falls exactly as before (never the company's default).
    let area: GeocodeArea | undefined;
    const wanted = req.query.area;
    if (wanted !== undefined) {
      const found = typeof wanted === "string" && isUuid(wanted) ? await getArea(c, wanted) : null;
      if (!found) throw new HttpError(400, "invalid", "area must be one of this company's areas.");
      area = found;
    }
    return { body: await geocode(q, { area }) };
  }));
}
