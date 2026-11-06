import type express from "express";
import type pg from "pg";

import { type Action, HttpError } from "./authorize";
import { geocode } from "./geocode";
import { type Handler, idParam, oneOf, optionalText, revision, staleOrMissing, text } from "./http";
import { isUuid } from "./db";

/**
 * Properties (T6): the one shared Property record behind Map, Leads, Projects and Organizer (G1).
 * Identity before address (A9, A23): a pin-only Property is allowed, and its location carries a source and
 * a label (a manual pin is entered; a Census point is a draft; City coordinates are never stored, F1).
 * Roof history is contractor-entered; a conflict keeps every source and the reviewer's selection (Dec. 9).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const STRUCTURE_KINDS = ["house", "detached_garage", "other"] as const;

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
              (select count(*)::int from project pj where pj.property_id = p.id and pj.status = 'open') as open_projects
       from property p order by p.created_at desc limit 500`,
    );
    return { body: rows };
  }));

  api.get("/properties/:id", route("property.read", async (req, _a, c) => {
    const id = idParam(req);
    const property = await getProperty(c, id);
    const q = async (sql: string) => (await c.query(sql, [id])).rows;
    return {
      body: {
        ...property,
        structures: await q(`select s.id, s.name, s.kind, s.revision,
                               coalesce(json_agg(json_build_object('id', r.id, 'name', r.name, 'pitch', r.pitch, 'pitchSource', r.pitch_source,
                                 'excluded', r.excluded_from_scope, 'revision', r.revision) order by r.created_at) filter (where r.id is not null), '[]') as sections
                             from structure s left join roof_section r on r.structure_id = s.id
                             where s.property_id = $1 group by s.id order by s.created_at`),
        projects: await q(`select id, work_type, status, lead_class, next_action, to_char(next_action_due, 'YYYY-MM-DD') as next_action_due,
                             repeat_of, created_at from project where property_id = $1 order by created_at`),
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

  // A detached garage is another Structure (S30); each has its own RoofSections (FX01).
  api.post("/properties/:id/structures", route("property.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    await getProperty(c, id);
    const { rows } = await c.query(
      "insert into structure (company_id, property_id, name, kind) values (app_company_id(), $1, $2, $3) returning id, name, kind, revision",
      [id, text(b, "name", 100), oneOf({ kind: b.kind ?? "house" }, "kind", STRUCTURE_KINDS)],
    );
    return { status: 201, body: rows[0] };
  }));
  api.post("/structures/:id/sections", route("property.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const pitch = b.pitch === undefined || b.pitch === null ? null : Number(b.pitch);
    if (pitch !== null && (!Number.isFinite(pitch) || pitch < 0 || pitch > 24)) throw new HttpError(400, "invalid", "pitch is rise per 12, from 0 to 24.");
    const exists = await c.query("select 1 from structure where id = $1", [id]);
    if (!exists.rowCount) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query(
      `insert into roof_section (company_id, structure_id, name, pitch, pitch_source) values (app_company_id(), $1, $2, $3, $4)
       returning id, name, pitch, pitch_source, revision`,
      [id, text(b, "name", 100), pitch, pitch === null ? null : optionalText(b, "pitchSource", 60) ?? "entered"],
    );
    return { status: 201, body: rows[0] };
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
  api.get("/geocode", route("property.read", async (req) => {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    if (q.trim().length < 3) throw new HttpError(400, "invalid", "Type at least three characters of the address.");
    return { body: await geocode(q) };
  }));
}
