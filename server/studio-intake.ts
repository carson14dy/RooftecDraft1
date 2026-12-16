import { CONFIRMABLE_KINDS, type MeasurementKind, isConfirmable, parseStudioExport, studioSourceLabel, type ParsedStudioExport, type StudioLine } from "@rooftec/domain";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, HttpError } from "./authorize";
import type { BlobStore } from "./blob";
import { isUuid, withTenant } from "./db";
import { type Handler, headersOf, idParam } from "./http";
import { chainHead, getProjectRef, loadRoof, measurementView, NO_REASON_GIVEN, type MeasurementDbRow, type ProjectRef } from "./measurements";
import { requireAcknowledged, type Warning } from "./warnings";
import { sha256Hex } from "./quote-pdf";

/**
 * Roof Layer Studio intake, draft 1 (migration 140; docs/briefs/studio-intake-draft1.md). A studio file is kept unchanged as a blob and its
 * numbers become DRAFT lines, which are not measurements and price nothing. A person with measurement.write confirms a line, which writes one
 * real measurement row (method studio_model_total, label measured, from the follow-up of 2026-12-10; draft 1 wrote typed report total, entered) and the confirmation that says who and when. Nothing here logs the file's text: it
 * may hold a real address.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export const STUDIO_MEDIA_TYPE = "application/vnd.rooftec-studio+json";
export const STUDIO_MAX_BYTES = 2_000_000;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// ---------- the raw-body routes (preview and save) ----------

interface StudioFile {
  readonly bytes: Buffer;
  readonly fileName: string;
  readonly parsed: ParsedStudioExport;
}

const tooLarge = () => new HttpError(413, "too_large", `A Roof Layer Studio file is at most ${STUDIO_MAX_BYTES / 1_000_000} MB.`);

/** Authorized before the body is read (Owner/Admin: studio.import), a declared length over 2 MB refused unread, then parsed. */
function studioUpload(
  deps: { db: pg.Pool; auth: Auth },
  handler: (req: Request, actor: Actor, c: pg.PoolClient, file: StudioFile) => Promise<{ status?: number; body: unknown }>,
): express.RequestHandler {
  const parse = express.raw({ type: STUDIO_MEDIA_TYPE, limit: STUDIO_MAX_BYTES });
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(deps.auth, deps.db, headersOf(req)), "studio.import");
      const declared = Number(req.headers["content-length"] ?? Number.NaN);
      if (Number.isFinite(declared) && declared > STUDIO_MAX_BYTES) throw tooLarge();
      await new Promise<void>((resolve, reject) =>
        parse(req, res, (err?: unknown) => (err ? reject((err as { type?: string }).type === "entity.too.large" ? tooLarge() : err) : resolve())),
      );
      const mediaType = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
      if (mediaType !== STUDIO_MEDIA_TYPE) throw new HttpError(400, "invalid", `Send the file as ${STUDIO_MEDIA_TYPE}.`);
      const bytes = req.body as unknown;
      if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new HttpError(400, "invalid", "The file is empty.");
      // The browser's file name is never sent: a studio file is named after the job, often its address, and the proxy's
      // access log records the URL and the request headers (deploy/Caddyfile). The stored name says only which kind it is.
      if (req.query.fileName !== undefined) throw new HttpError(400, "invalid", "Send the file without its name: the name can hold the job's address.");
      const parsed = parseStudioExport(bytes.toString("utf8"));
      if (!parsed.ok) throw new HttpError(400, "invalid_studio_file", parsed.errors[0] ?? "This is not a Roof Layer Studio file.", { errors: parsed.errors });
      const fileName = parsed.export.format === "property-model-pipeline-detail" ? "detail.json" : "project.rooftec.json";
      const out = await withTenant(deps.db, { companyId: actor.companyId, userId: actor.userId }, (c) => handler(req, actor, c, { bytes, fileName, parsed: parsed.export }));
      res.status(out.status ?? 200).json(out.body);
    } catch (error) {
      next(error);
    }
  };
}

const lineView = (l: StudioLine) => ({
  kind: l.kind,
  value: l.value,
  unit: l.unit,
  label: l.label,
  studioZero: l.studioZero,
  note: l.note,
  uncertainty: l.uncertainty,
  confirmable: isConfirmable(l),
});

const estimateView = (e: ParsedStudioExport["estimate"]) => ({
  savedOn: e.savedOn,
  totals: e.rows.map((r) => ({ store: r.store, amountCents: r.amountCents, status: r.status })),
});

// ---------- reading the sets ----------

interface ImportRow {
  id: string;
  file_name: string;
  sha256: string;
  byte_size: number;
  studio_format: string;
  studio_version: number;
  studio_name: string;
  studio_saved_at: Date | null;
  house_source: string;
  studio_tier: string;
  notes: string[];
  imported_by: string;
  imported_by_name: string | null;
  imported_at: Date;
  model_file_id: string | null;
  model_attached_at: Date | null;
  model_ended_at: Date | null;
}

interface LineRow {
  id: string;
  import_id: string;
  seq: number;
  kind: StudioLine["kind"];
  value: string | null;
  uncertainty: string | null;
  studio_value: string | null;
  unit: StudioLine["unit"];
  label: StudioLine["label"];
  studio_zero: boolean;
  note: string | null;
  measurement_id: string | null;
  as_zero: boolean | null;
  confirmed_at: Date | null;
  confirmed_by_name: string | null;
}

const num = (s: string | null): number | null => (s === null ? null : Number(s));

const isoOrNull = (d: Date | null): string | null => (d === null ? null : d.toISOString());

/** The source text a confirmed measurement carries: "Roof Layer Studio v1, field-confirmed, 2026-12-10, import 1a2b3c4d". */
function sourceOf(i: ImportRow): string {
  return `${studioSourceLabel({ version: i.studio_version, tier: i.studio_tier, savedAt: isoOrNull(i.studio_saved_at) })}, import ${i.id.slice(0, 8)}`.slice(0, 200);
}

/** The current (not superseded, not retracted) measurement of each chain on the Property, by section or structure and kind. */
function currentHeads(measurements: MeasurementDbRow[]): Map<string, MeasurementDbRow> {
  const superseded = new Set(measurements.flatMap((m) => (m.supersedesId === null ? [] : [m.supersedesId])));
  const heads = new Map<string, MeasurementDbRow>();
  for (const m of measurements) if (!superseded.has(m.id) && !m.retracted) heads.set(`${m.sectionId ?? m.structureId}:${m.kind}`, m);
  return heads;
}

/**
 * Whether the acting member reads the studio's own estimate: the database's own answer (can_read_studio_estimate, migration 140), the same test
 * the view applies, so the app never shows an "estimate" key the view would leave empty, nor hides one it would fill.
 */
async function canSeeEstimate(c: pg.PoolClient): Promise<boolean> {
  const { rows } = await c.query<{ ok: boolean | null }>("select can_read_studio_estimate(app_company_id()) as ok");
  return rows[0]?.ok === true;
}

/** The sets on a Project, newest first (or one set), with each line's confirmation and the job's current value beside it. */
async function setsView(c: pg.PoolClient, project: ProjectRef, only?: string) {
  const { rows: sets } = await c.query<ImportRow>(
    `select i.id, i.file_name, i.sha256, i.byte_size, i.studio_format, i.studio_version, i.studio_name, i.studio_saved_at, i.house_source,
            i.studio_tier, i.notes, i.imported_by, (select n.name from company_member_names() n where n.user_id = i.imported_by) as imported_by_name, i.imported_at,
            i.model_file_id, m.attached_at as model_attached_at, m.ended_at as model_ended_at
       from studio_import i
       left join job_model_file m on m.company_id = i.company_id and m.id = i.model_file_id
      where i.project_id = $1 and ($2::uuid is null or i.id = $2) order by i.imported_at desc, i.id desc`,
    [project.id, only ?? null],
  );
  const ids = sets.map((s) => s.id);
  const { rows: lines } = await c.query<LineRow>(
    `select l.id, l.import_id, l.seq, l.kind, l.value::text as value, l.uncertainty::text as uncertainty, l.studio_value::text as studio_value, l.unit, l.label,
            l.studio_zero, l.note, cf.measurement_id, cf.as_zero, cf.confirmed_at,
            (select n.name from company_member_names() n where n.user_id = cf.confirmed_by) as confirmed_by_name
       from studio_import_line l
       left join studio_import_confirmation cf on cf.company_id = l.company_id and cf.line_id = l.id
      where l.import_id = any($1::uuid[]) order by l.import_id, l.seq`,
    [ids],
  );
  const roof = await loadRoof(c, project.property_id);
  const heads = currentHeads(roof.measurements);
  const currentFor = (kind: StudioLine["kind"]) => {
    if (!(CONFIRMABLE_KINDS as readonly string[]).includes(kind)) return [];
    if (kind === "roof_area") {
      return roof.sections.flatMap((s) => {
        const h = heads.get(`${s.id}:roof_area`);
        return h ? [{ scope: "section" as const, id: s.id, name: s.name, measurement: measurementView(h) }] : [];
      });
    }
    return roof.structures.flatMap((st) => {
      const h = heads.get(`${st.id}:${kind}`);
      return h ? [{ scope: "structure" as const, id: st.id, name: st.name, measurement: measurementView(h) }] : [];
    });
  };
  const withEstimate = await canSeeEstimate(c);
  const estimates = new Map<string, { savedOn: string | null; totals: { store: string; amountCents: number | null; status: string | null }[] }>();
  if (withEstimate && ids.length > 0) {
    const { rows } = await c.query<{ import_id: string; store: string; amount_cents: string | null; status: string | null; saved_on: string | null }>(
      "select import_id, store, amount_cents::text as amount_cents, status, saved_on::text as saved_on from studio_import_estimate_visible where import_id = any($1::uuid[]) order by store, id",
      [ids],
    );
    for (const r of rows) {
      const e = estimates.get(r.import_id) ?? { savedOn: r.saved_on, totals: [] };
      e.totals.push({ store: r.store, amountCents: num(r.amount_cents), status: r.status });
      estimates.set(r.import_id, e);
    }
  }
  return sets.map((s) => ({
    id: s.id,
    fileName: s.file_name,
    sha256: s.sha256,
    byteSize: s.byte_size,
    format: s.studio_format,
    version: s.studio_version,
    name: s.studio_name,
    savedAt: isoOrNull(s.studio_saved_at),
    houseSource: s.house_source,
    tier: s.studio_tier,
    source: studioSourceLabel({ version: s.studio_version, tier: s.studio_tier, savedAt: isoOrNull(s.studio_saved_at) }),
    notes: s.notes,
    importedBy: s.imported_by,
    importedByName: s.imported_by_name,
    importedAt: s.imported_at.toISOString(),
    // A28: the job's model file live when this was saved (null when none was attached); ended later or not.
    modelFile: s.model_file_id ? { id: s.model_file_id, attachedAt: s.model_attached_at!.toISOString(), ended: s.model_ended_at !== null } : null,
    lines: lines
      .filter((l) => l.import_id === s.id)
      .map((l) => {
        const value = num(l.value);
        const confirmed = l.measurement_id !== null;
        return {
          id: l.id,
          kind: l.kind,
          value,
          unit: l.unit,
          label: l.label,
          studioZero: l.studio_zero,
          note: l.note,
          uncertainty: num(l.uncertainty),
          confirmable: !confirmed && isConfirmable({ kind: l.kind, value, unit: l.unit, label: l.label, studioZero: l.studio_zero, note: l.note, studioValue: num(l.studio_value), uncertainty: num(l.uncertainty) }),
          confirmation: confirmed ? { by: l.confirmed_by_name, at: isoOrNull(l.confirmed_at), measurementId: l.measurement_id, asZero: l.as_zero === true } : null,
          current: currentFor(l.kind),
        };
      }),
    // Only with cost.read (the view returns nothing to anyone else); the key is absent, never null, for everyone else.
    ...(withEstimate ? { estimate: estimates.get(s.id) ?? { savedOn: null, totals: [] } } : {}),
  }));
}

// ---------- routes ----------

export function registerStudioIntakeRoutes(api: express.Router, route: Route, deps: { db: pg.Pool; auth: Auth; blobs: BlobStore }): void {
  const { db, auth, blobs } = deps;

  api.post(
    "/projects/:id/studio-imports/preview",
    studioUpload({ db, auth }, async (req, _actor, c, file) => {
      await getProjectRef(c, idParam(req));
      const p = file.parsed;
      return {
        body: {
          ok: true,
          format: p.format,
          version: p.version,
          name: p.name,
          savedAt: p.savedAt,
          houseSource: p.houseSource,
          tier: p.tier,
          lines: p.lines.map(lineView),
          notes: p.notes,
          ...((await canSeeEstimate(c)) ? { estimate: estimateView(p.estimate) } : {}),
        },
      };
    }),
  );

  api.post(
    "/projects/:id/studio-imports",
    studioUpload({ db, auth }, async (req, actor, c, file) => {
      const project = await getProjectRef(c, idParam(req));
      const sha256 = sha256Hex(file.bytes);
      const existing = async () =>
        (await c.query<{ id: string }>("select id from studio_import where project_id = $1 and sha256 = $2", [project.id, sha256])).rows[0]?.id;
      const same = await existing();
      if (same) return { status: 200, body: { set: (await setsView(c, project, same))[0] } };

      // Content-addressed and never overwritten: the same bytes are stored once (server/job-documents.ts storeJobDocument).
      const { rows: company } = await c.query<{ id: string }>("select app_company_id() as id");
      const areaId = (await c.query<{ area_id: string | null }>("select area_id from project where id = $1", [project.id])).rows[0]?.area_id ?? null;
      const blobKey = await blobs.put(company[0]!.id, sha256, file.bytes, areaId);

      const p = file.parsed;
      const { rows } = await c.query<{ id: string }>(
        `insert into studio_import (company_id, project_id, property_id, blob_key, sha256, byte_size, file_name, studio_format, studio_version, studio_name,
           studio_saved_at, house_source, studio_tier, notes, model_file_id)
         values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11, $12, $13,
           (select m.id from job_model_file m where m.company_id = app_company_id() and m.project_id = $1 and m.ended_at is null))
         on conflict (company_id, project_id, sha256) do nothing returning id`,
        [project.id, project.property_id, blobKey, sha256, file.bytes.length, file.fileName, p.format, p.version, p.name, p.savedAt, p.houseSource, p.tier, p.notes],
      );
      if (!rows[0]) {
        // A concurrent save of the same file won; this request answers with its set.
        return { status: 200, body: { set: (await setsView(c, project, (await existing())!))[0] } };
      }
      const importId = rows[0].id;
      for (const [seq, l] of p.lines.entries()) {
        await c.query(
          `insert into studio_import_line (company_id, import_id, seq, kind, value, uncertainty, studio_value, unit, label, studio_zero, note)
           values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [importId, seq, l.kind, l.value, l.uncertainty, l.studioValue, l.unit, l.label, l.studioZero, l.note],
        );
      }
      for (const r of p.estimate.rows) {
        await c.query(
          "insert into studio_import_estimate (company_id, import_id, store, amount_cents, status, saved_on) values (app_company_id(), $1, $2, $3, $4, $5::date)",
          [importId, r.store.slice(0, 100), r.amountCents, r.status, p.estimate.savedOn /* a real calendar day or null (normalizeSavedOn) */],
        );
      }
      return { status: 201, body: { set: (await setsView(c, project, importId))[0] } };
    }),
  );

  api.get("/projects/:id/studio-imports", route("measurement.read", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    return { body: { sets: await setsView(c, project) } };
  }));

  api.post("/projects/:id/studio-imports/:importId/confirm", route("measurement.write", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const importId = req.params.importId;
    if (!isUuid(importId)) throw new HttpError(404, "not_found", "Not found.");
    const { rows: imps } = await c.query<ImportRow>(
      `select i.id, i.studio_version, i.studio_tier, i.studio_saved_at from studio_import i where i.id = $1 and i.project_id = $2`,
      [importId.toLowerCase(), project.id],
    );
    const imp = imps[0];
    if (!imp) throw new HttpError(404, "not_found", "Not found.");

    const b = obj(req.body);
    const uuids = (key: string): string[] => {
      const v = b[key];
      if (v === undefined || v === null) return [];
      if (!Array.isArray(v) || v.length > 50 || !v.every((x) => isUuid(x))) throw new HttpError(400, "invalid", `${key} must be a list of at most 50 line ids.`);
      return [...new Set((v as string[]).map((x) => x.toLowerCase()))];
    };
    const lineIds = uuids("lineIds");
    const asZero = uuids("asZero");
    if (b.all !== undefined && typeof b.all !== "boolean") throw new HttpError(400, "invalid", "all must be true or false.");
    if (b.replace !== undefined && typeof b.replace !== "boolean") throw new HttpError(400, "invalid", "replace must be true or false.");
    const all = b.all === true;
    const replace = b.replace === true;
    if (all && (lineIds.length > 0 || asZero.length > 0)) throw new HttpError(400, "invalid", "Confirm all lines, or name the lines; asZero is for named lines only.");
    if (!all && lineIds.length === 0 && asZero.length === 0) throw new HttpError(400, "invalid", "Name the lines to confirm (lineIds), or send all: true.");
    const reason = typeof b.reason === "string" && b.reason.trim() ? b.reason.trim() : null;
    if (b.reason !== undefined && b.reason !== null && (typeof b.reason !== "string" || b.reason.length > 1000)) throw new HttpError(400, "invalid", "reason must be text of at most 1000 characters.");
    if (!isUuid(b.structureId)) throw new HttpError(400, "invalid", "structureId is required: the structure the edges belong to.");
    if (b.sectionId !== undefined && b.sectionId !== null && !isUuid(b.sectionId)) throw new HttpError(400, "invalid", "sectionId must be a section id.");
    const structureId = (b.structureId as string).toLowerCase();
    const sectionId = typeof b.sectionId === "string" ? b.sectionId.toLowerCase() : null;

    const { rows: st } = await c.query("select 1 from structure where id = $1 and property_id = $2", [structureId, project.property_id]);
    if (!st[0]) throw new HttpError(404, "not_found", "That structure is not on this Project's property.");
    let sectionStructure: string | null = null;
    if (sectionId !== null) {
      const { rows } = await c.query<{ structure_id: string }>(
        `select r.structure_id from roof_section r join structure s on s.company_id = r.company_id and s.id = r.structure_id where r.id = $1 and s.property_id = $2`,
        [sectionId, project.property_id],
      );
      if (!rows[0]) throw new HttpError(404, "not_found", "That section is not on this Project's property.");
      sectionStructure = rows[0].structure_id;
    }

    // One confirm at a time per Property: a whole-roof area must not land beside another section's area from a concurrent confirm, and the
    // chain heads read below must still be the heads when the new row is written.
    await c.query("select pg_advisory_xact_lock(hashtextextended('studio-confirm:' || $1::uuid::text, 0))", [project.property_id]);

    const { rows: lines } = await c.query<LineRow>(
      `select l.id, l.import_id, l.seq, l.kind, l.value::text as value, l.uncertainty::text as uncertainty, l.unit, l.label, l.studio_zero, cf.measurement_id
         from studio_import_line l left join studio_import_confirmation cf on cf.company_id = l.company_id and cf.line_id = l.id
        where l.import_id = $1 order by l.seq`,
      [imp.id],
    );
    const byId = new Map(lines.map((l) => [l.id, l]));
    const asLine = (l: LineRow): StudioLine => ({ kind: l.kind, value: num(l.value), unit: l.unit, label: l.label, studioZero: l.studio_zero, note: null, studioValue: null, uncertainty: num(l.uncertainty) });

    const targets: { line: LineRow; zero: boolean }[] = [];
    const skipped: { lineId: string; kind: string; reason: string }[] = [];
    if (all) {
      for (const l of lines) {
        const reason2 =
          l.measurement_id !== null ? "already_confirmed"
          : l.label !== "draft" ? "illustrative"
          : !(CONFIRMABLE_KINDS as readonly string[]).includes(l.kind) ? "reference_only"
          : l.value === null ? "unknown"
          : l.kind === "roof_area" && sectionId === null ? "needs_section"
          : null;
        if (reason2) skipped.push({ lineId: l.id, kind: l.kind, reason: reason2 });
        else targets.push({ line: l, zero: false });
      }
    } else {
      for (const id of new Set([...lineIds, ...asZero])) {
        const l = byId.get(id);
        if (!l) throw new HttpError(404, "not_found", "That line is not in this import.");
        if (l.measurement_id !== null) throw new HttpError(409, "already_confirmed", "That line is already confirmed.", { lineId: id });
        const zero = asZero.includes(id);
        if (zero) {
          if (!l.studio_zero || l.label !== "draft" || !(CONFIRMABLE_KINDS as readonly string[]).includes(l.kind)) {
            throw new HttpError(400, "not_confirmable", "Only a draft line the file wrote as 0 is confirmed as 0.", { lineId: id });
          }
        } else if (!isConfirmable(asLine(l))) {
          throw new HttpError(400, "not_confirmable", "That line cannot be confirmed: it is a sample house's value, a reference-only line or unknown.", { lineId: id });
        }
        targets.push({ line: l, zero });
      }
      targets.sort((x, y) => x.line.seq - y.line.seq);
    }

    // Warnings first, from the record and before any write (docs/spec/acknowledge.md): nothing here stops the Owner.
    const warnings: Warning[] = [];
    const replaceOk = new Set<string>();
    if (replace && !reason) {
      warnings.push({ key: "studio.replace_without_reason", text: "Replacing a measurement is normally given a reason, and none was given. It is recorded as: " + NO_REASON_GIVEN, values: { lineIds: targets.map((t) => t.line.id).sort() } });
    }
    for (const { line } of targets) {
      if (line.kind !== "roof_area") continue;
      if (sectionId === null || sectionStructure === null) throw new HttpError(400, "invalid", "The roof area belongs to a section: send sectionId.", { lineId: line.id });
      // A whole-roof total beside another section's area is counted twice by every reader that adds the sections of a property.
      const { rows: other } = await c.query<{ id: string }>(
        `select m.id from measurement m where m.property_id = $1 and m.kind = 'roof_area' and m.section_id <> $2 and not m.retracted
            and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`,
        [project.property_id, sectionId],
      );
      if (other[0]) {
        warnings.push({
          key: "studio.would_double_count",
          text: "Another section on this property already has a roof area. If you continue, the property's roof area counts both sections added together, so the same roof may be counted twice.",
          values: { lineId: line.id, sectionId, otherMeasurementIds: other.map((o) => o.id).sort() },
        });
      }
    }
    for (const { line } of targets) {
      const kind = line.kind as MeasurementKind;
      const section = line.kind === "roof_area" ? sectionId : null;
      const structure = line.kind === "roof_area" ? sectionStructure! : structureId;
      const headId = await chainHead(c, project.property_id, structure, section, kind);
      if (headId === null) continue;
      const { rows: h } = await c.query<{ retracted: boolean; value: string | null }>("select retracted, value::text as value from measurement where id = $1", [headId]);
      if (h[0]!.retracted || replace) continue;
      replaceOk.add(line.id);
      warnings.push({
        key: "studio.already_measured",
        text: `This line is already measured (${h[0]!.value ?? "no value"}${line.unit ? " " + line.unit : ""}). If you continue, the studio's ${line.value ?? "value"} replaces it and the old value stays in the history.`,
        values: { lineId: line.id, kind: line.kind, headId, existing: h[0]!.value },
      });
    }
    if (warnings.length) await requireAcknowledged(c, { table: "project", id: project.id, projectId: project.id }, warnings, req.body);

    const source = sourceOf(imp);
    for (const { line, zero } of targets) {
      const kind = line.kind as MeasurementKind;
      let section: string | null = null;
      let structure = structureId;
      if (line.kind === "roof_area") {
        section = sectionId;
        structure = sectionStructure!;
      }
      const headId = await chainHead(c, project.property_id, structure, section, kind);
      let supersedes: string | null = null;
      let why: string | null = null;
      if (headId !== null) {
        const { rows: h } = await c.query<{ retracted: boolean }>("select retracted from measurement where id = $1", [headId]);
        if (h[0]!.retracted) {
          // A retracted chain has no current value, but its root is taken: the new value is a correction of the retraction.
          supersedes = headId;
          why = `Re-entered from ${source}.`;
        } else if (!replace && !replaceOk.has(line.id)) {
          // The same chain written earlier in this confirm: it was not in the record when the warnings were read.
          throw new HttpError(409, "already_measured", "This is already measured: confirm with replace to correct it.", { lineId: line.id, headId });
        } else {
          supersedes = headId;
          why = reason ?? NO_REASON_GIVEN;
        }
      }
      const value = zero ? "0.00" : line.value!;
      // measured_at is the confirmation time (now): the studio's saved time is the file's, not the moment a person accepted the number.
      const { rows: made } = await c.query<{ id: string }>(
        `insert into measurement (company_id, property_id, structure_id, section_id, project_id, kind, value, method, label, source, uncertainty,
           includes_waste, retracted, supersedes_id, reason, measured_at, recorded_by)
         values (app_company_id(), $1, $2, $3, $4, $5, $6, 'studio_model_total', 'measured', $7, $8, false, false, $9, $10, now(), $11)
         on conflict do nothing returning id`,
        [project.property_id, structure, section, project.id, kind, value, source, line.uncertainty, supersedes, why, actor.userId],
      );
      if (!made[0]) throw new HttpError(409, "already_measured", "This was measured while you confirmed; read it and try again.", { lineId: line.id });
      const { rows: conf } = await c.query<{ id: string }>(
        `insert into studio_import_confirmation (company_id, line_id, measurement_id, as_zero) values (app_company_id(), $1, $2, $3)
         on conflict do nothing returning id`,
        [line.id, made[0].id, zero],
      );
      if (!conf[0]) throw new HttpError(409, "already_confirmed", "That line was confirmed while you confirmed it.", { lineId: line.id });
    }
    return { body: { set: (await setsView(c, project, imp.id))[0], confirmed: targets.length, skipped } };
  }));
}
