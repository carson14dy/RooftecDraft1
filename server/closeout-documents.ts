import {
  CloseoutDocumentError,
  type CompletionCertificate,
  LABOR_YEARS_NOT_SET,
  LaborYearsNotSetError,
  type IsoDay,
  type WarrantyDocument,
  buildCompletionCertificate,
  buildWarranty,
  warrantySquares,
  canonicalJson,
  closeoutDocumentToCanonical,
  closeoutUnprintable,
  customerFromCanonical,
  entered,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { obj } from "./agreements";
import { type Action, HttpError } from "./authorize";
import type { BinaryHandler } from "./buildings/routes";
import { renderCompletionCertificatePdf, renderWarrantyPdf } from "./closeout-pdf";
import { isUuid } from "./db";
import { type Handler, idParam, oneOf, optionalText } from "./http";
import { getProjectRef } from "./measurements";
import { agreementPropertyText, customerDocumentFacts, NUMBER_UNSET_REASON } from "./payment-documents";
import { idempotency, printable } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import { SAMPLE_PRICES_NOTE, projectIsSample } from "./sample-prices";

/**
 * The completion certificate, the warranty records and the warranty document (T15, migration 032; section 8, R8, S49).
 * Both documents carry only entered or measured values: no money, no cost, no reference, no constant ID and no mode. The
 * labor-warranty years are the company setting copied as it stands (null while unset, and then no warranty document is generated: no default exists), the
 * registration number prints only when entered, and the document number stays empty with its reason (NUM-1). A stored
 * document never changes: a new one names the head it replaces (document_moved otherwise). The certificate waits for
 * physical completion. The database guards (closeout_document_guard, warranty_record_guard) are the backstop.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const KEY_REUSED = "That idempotency key was already used for a different request.";
const RECORD_FIELDS = new Set(["idempotencyKey", "supersedesId", "product", "color", "startsOn", "manufacturerRegistrationNumber", "shiftCodeDocumentId", "receiptDocumentId", "registrationDocumentId"]);
const DOCUMENT_FIELDS = new Set(["idempotencyKey", "kind", "supersedesId"]);
const KINDS = ["completion_certificate", "warranty"] as const;
type Kind = (typeof KINDS)[number];

function onlyFields(b: Record<string, unknown>, allowed: Set<string>): void {
  for (const k of Object.keys(b)) if (!allowed.has(k)) throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
}

function optionalUuid(b: Record<string, unknown>, key: string): string | null {
  const v = b[key];
  if (v === undefined || v === null) return null;
  if (!isUuid(v)) throw new HttpError(400, "invalid", `${key} must be an id.`);
  return v.toLowerCase();
}

function optionalDay(b: Record<string, unknown>, key: string): string | null {
  const v = b[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
    throw new HttpError(400, "invalid", `${key} is a day, YYYY-MM-DD.`);
  }
  return v;
}

/** The same text rules as the database's internal_figure backstop, raised where the text is typed. */
function customerText(value: string | undefined, key: string, max: number): string | null {
  if (value === undefined) return null;
  const v = printable(value.normalize("NFC").trim(), key);
  if (v.length > max) throw new HttpError(400, "invalid", `${key} is at most ${max} characters.`);
  if (/simulated/i.test(v) || /(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]/.test(v)) {
    throw new HttpError(409, "internal_figure", `${key} cannot contain the word "simulated" or a constant ID such as MNY-7: it would print on a customer document.`, { field: key });
  }
  return v;
}

const lockCloseout = (c: pg.PoolClient, projectId: string) => c.query("select pg_advisory_xact_lock(hashtextextended('closeout:' || $1::text, 0))", [projectId]);

// ---------- rows and views

interface RecordRow {
  id: string;
  labor_years: number | null;
  manufacturer_registration_number: string | null;
  product: string | null;
  color: string | null;
  starts_on: string | null;
  shift_code_document_id: string | null;
  receipt_document_id: string | null;
  registration_document_id: string | null;
  supersedes_id: string | null;
  request_sha256: string;
  created_by: string;
  created_at: Date;
}

const RECORD_SELECT = `
  select id, labor_years, manufacturer_registration_number, product, color, to_char(starts_on, 'YYYY-MM-DD') as starts_on, shift_code_document_id,
         receipt_document_id, registration_document_id, supersedes_id, request_sha256, created_by, created_at
    from warranty_record`;

const recordView = (r: RecordRow) => ({
  id: r.id,
  laborYears: r.labor_years,
  manufacturerRegistrationNumber: r.manufacturer_registration_number,
  product: r.product,
  color: r.color,
  startsOn: r.starts_on,
  shiftCodeDocumentId: r.shift_code_document_id,
  receiptDocumentId: r.receipt_document_id,
  registrationDocumentId: r.registration_document_id,
  supersedesId: r.supersedes_id,
  by: r.created_by,
  at: r.created_at.toISOString(),
});

interface DocRow {
  id: string;
  agreement_id: string;
  kind: Kind;
  schema: string;
  contract_version_id: string;
  number_unknown_reason: string | null;
  supersedes_id: string | null;
  sha256: string;
  byte_size: number;
  request_sha256: string;
  created_by: string;
  created_at: Date;
}

const DOC_SELECT = `
  select id, agreement_id, kind, schema, contract_version_id, number_unknown_reason, supersedes_id, sha256, byte_size, request_sha256, created_by, created_at
    from closeout_document`;

const documentView = (r: DocRow) => ({
  id: r.id,
  kind: r.kind,
  schema: r.schema,
  agreementId: r.agreement_id,
  contractVersionId: r.contract_version_id,
  number: null,
  numberUnknownReason: r.number_unknown_reason ?? NUMBER_UNSET_REASON,
  supersedesId: r.supersedes_id,
  sha256: r.sha256,
  byteSize: r.byte_size,
  by: r.created_by,
  at: r.created_at.toISOString(),
  pdfUrl: `/api/closeout-documents/${r.id}/document.pdf`,
});

/** The builders' refusals as 409s: an incomplete S49 block names what is missing; an internal word or an unprintable character names itself. */
function building<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof CloseoutDocumentError) {
      throw new HttpError(409, "required_fields", "A closeout document needs the contractor's legal name and address (S49) on the company record.", { missing: error.missing });
    }
    if (error instanceof LaborYearsNotSetError) {
      throw new HttpError(409, "labor_years_not_set", `${LABOR_YEARS_NOT_SET}. The warranty document is not generated until the company's years are typed in Settings and a warranty record is written with them.`);
    }
    if (error instanceof RangeError) {
      if (/internal word or constant ID/.test(error.message)) {
        throw new HttpError(409, "internal_figure", `The document would print an internal word or constant ID (${error.message}); correct the text, then try again.`);
      }
      throw new HttpError(409, "unprintable_text", `The document cannot print its text: ${error.message}.`);
    }
    throw error;
  }
}

// ---------- the routes

export function registerCloseoutDocumentRoutes(api: express.Router, route: Route, binaryRoute: (action: Action, handler: BinaryHandler) => express.RequestHandler): void {
  // A warranty record: the facts the warranty prints. An append-only chain; the first record has no predecessor, every
  // later one names the head it replaces (warranty_moved otherwise). The labor years are the company setting, read in
  // this transaction and copied as it stands (null when unset).
  api.post("/projects/:id/warranty-records", route("closeout.manage", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    onlyFields(b, RECORD_FIELDS);
    const key = idempotency(b);
    const supersedesId = optionalUuid(b, "supersedesId");
    const product = customerText(optionalText(b, "product", 200), "product", 200);
    const color = customerText(optionalText(b, "color", 100), "color", 100);
    const registration = customerText(optionalText(b, "manufacturerRegistrationNumber", 100), "manufacturerRegistrationNumber", 100);
    const startsOn = optionalDay(b, "startsOn");
    const docs = {
      shiftCodeDocumentId: optionalUuid(b, "shiftCodeDocumentId"),
      receiptDocumentId: optionalUuid(b, "receiptDocumentId"),
      registrationDocumentId: optionalUuid(b, "registrationDocumentId"),
    };
    const requestSha256 = sha256Hex(canonicalJson({ projectId: project.id, supersedesId, product, color, startsOn, registration, ...docs }));
    await lockCloseout(c, project.id);
    const prior = await c.query<RecordRow>(`${RECORD_SELECT} where idempotency_key = $1`, [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { body: { record: recordView(prior.rows[0]) } };
    }
    const head = (await c.query<{ id: string }>(
      `select x.id from warranty_record x where x.project_id = $1 and not exists (select 1 from warranty_record n where n.company_id = x.company_id and n.supersedes_id = x.id)`,
      [project.id],
    )).rows[0]?.id ?? null;
    if (supersedesId !== head) {
      throw new HttpError(409, "warranty_moved", head === null ? "There is no warranty record to replace." : "A warranty record exists: name it as supersedesId (read it again first).");
    }
    for (const [field, id] of Object.entries(docs)) {
      if (id === null) continue;
      const found = await c.query("select 1 from job_document where id = $1 and project_id = $2", [id, project.id]);
      if (found.rowCount === 0) throw new HttpError(400, "invalid", `${field} is not a document of this project.`);
    }
    const years = (await c.query<{ y: number | null }>("select labor_warranty_years as y from company where id = app_company_id()")).rows[0]!.y;
    // The company's years can change between the read above and this insert (PATCH /company): the guard then refuses the copy.
    const { rows } = await c.query<{ id: string }>(
      `insert into warranty_record (company_id, project_id, labor_years, manufacturer_registration_number, product, color, starts_on, shift_code_document_id,
          receipt_document_id, registration_document_id, supersedes_id, idempotency_key, request_sha256, created_by, created_xact)
       values (app_company_id(), $1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, $11, $12, app_user_id(), 0) returning id`,
      [project.id, years, registration, product, color, startsOn, docs.shiftCodeDocumentId, docs.receiptDocumentId, docs.registrationDocumentId, supersedesId, key, requestSha256],
    ).catch((error: unknown) => {
      const e = error as { code?: string; message?: string };
      if (e.code === "42501" && /^the labor warranty years are the company setting/.test(e.message ?? "")) {
        throw new HttpError(409, "labor_years_changed", "The company's labor warranty years changed while this was written. Read them again, then write the record again.");
      }
      throw error;
    });
    const stored = await c.query<RecordRow>(`${RECORD_SELECT} where id = $1`, [rows[0]!.id]);
    return { status: 201, body: { record: recordView(stored.rows[0]!) } };
  }));

  // Render and store the completion certificate or the warranty for the executed agreement's contract version.
  api.post("/projects/:id/closeout-documents", route("closeout.paperwork", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    onlyFields(b, DOCUMENT_FIELDS);
    const key = idempotency(b);
    const kind = oneOf(b, "kind", KINDS);
    const supersedesId = optionalUuid(b, "supersedesId");
    const requestSha256 = sha256Hex(canonicalJson({ projectId: project.id, kind, supersedesId }));
    await lockCloseout(c, project.id);
    // A sample job's papers carry the SAMPLE-prices line, as its quote does (sample 2c); a real job's bytes are unchanged.
    const sampleNote = (await projectIsSample(c, project.id)) ? SAMPLE_PRICES_NOTE : undefined;
    const prior = await c.query<DocRow>(`${DOC_SELECT} where idempotency_key = $1`, [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { body: { document: documentView(prior.rows[0]) } };
    }
    const agreement = (await c.query<{ id: string; version_id: string; version_number: number }>(
      "select id, version_id, version_number from agreement where project_id = $1 and state = 'executed' order by executed_at desc limit 1",
      [project.id],
    )).rows[0];
    if (!agreement) throw new HttpError(409, "not_executed", "A closeout document is written on an executed agreement.");
    const contract = (await c.query<{ id: string; customer_json: string }>(
      "select v.id, v.customer_json from estimate_version v where v.id = agreement_contract_version(app_company_id(), $1)",
      [agreement.id],
    )).rows[0];
    if (!contract) throw new HttpError(409, "not_executed", "The agreement has no accepted contract version.");
    const head = (await c.query<{ id: string }>(
      `select x.id from closeout_document x where x.project_id = $1 and x.kind = $2 and not exists (select 1 from closeout_document n where n.company_id = x.company_id and n.supersedes_id = x.id)`,
      [project.id, kind],
    )).rows[0]?.id ?? null;
    if (supersedesId !== head) {
      throw new HttpError(409, "document_moved", head === null ? "There is no document of this kind to replace." : "A document of this kind exists: name it as supersedesId (read it again first).");
    }
    const { s49, customer } = await customerDocumentFacts(c, agreement.id);
    const property = await agreementPropertyText(c, agreement.id);
    let doc: CompletionCertificate | WarrantyDocument;
    let pdf: Uint8Array;
    if (kind === "completion_certificate") {
      const physical = (await c.query<{ day: string }>(
        `select to_char(r.completed_on, 'YYYY-MM-DD') as day
           from completion_record r where r.project_id = $1 and r.kind = 'physical'
            and not exists (select 1 from completion_record n where n.company_id = r.company_id and n.supersedes_id = r.id)`,
        [project.id],
      )).rows[0];
      if (!physical) throw new HttpError(409, "physical_missing", "Record physical completion first.");
      const changes = (await c.query<{ number: number }>("select number from estimate_version where amends_id = $1 and state = 'accepted' order by number", [agreement.version_id])).rows.map((r) => r.number);
      const view = customerFromCanonical(contract.customer_json);
      const built = building(() =>
        buildCompletionCertificate({
          s49,
          customer,
          property,
          contractVersion: agreement.version_number,
          changeOrders: changes,
          physicalCompletionOn: physical.day as IsoDay,
          scope: view.sections.map((s) => `${s.structureName}, ${s.name}`),
        }),
      );
      doc = built;
      pdf = building(() => renderCompletionCertificatePdf(built, sampleNote));
    } else {
      const wr = (await c.query<RecordRow>(
        `${RECORD_SELECT} x where not exists (select 1 from warranty_record n where n.company_id = x.company_id and n.supersedes_id = x.id) and x.project_id = $1`,
        [project.id],
      )).rows[0];
      if (!wr) throw new HttpError(409, "required_fields", "Record the warranty facts first.", { missing: ["warranty record"] });
      // No number is assumed (question 58): a record written while the company's years were unset keeps that, and no document comes of it.
      if (wr.labor_years === null) {
        throw new HttpError(409, "labor_years_not_set", `${LABOR_YEARS_NOT_SET}. The warranty document is not generated until the company's years are typed in Settings and a warranty record is written with them.`);
      }
      const missing = [wr.product === null ? "product" : null, wr.color === null ? "color" : null, wr.starts_on === null ? "start day" : null].filter((m): m is string => m !== null);
      if (missing.length > 0) throw new HttpError(409, "required_fields", `The warranty needs its ${missing.join(" and ")}.`, { missing });
      const typed = (v: string, what: string) => entered(v, what, "");
      const built = building(() =>
        buildWarranty({
          s49,
          customer,
          property,
          laborYears: wr.labor_years,
          startsOn: wr.starts_on as IsoDay,
          product: typed(wr.product!, "warranty record"),
          color: typed(wr.color!, "warranty record"),
          squares: warrantySquares(customerFromCanonical(contract.customer_json).sections),
          registrationNumber: wr.manufacturer_registration_number === null ? null : typed(wr.manufacturer_registration_number, "warranty record"),
        }),
      );
      doc = built;
      pdf = building(() => renderWarrantyPdf(built, sampleNote));
    }
    const unprintable = closeoutUnprintable(doc);
    if (unprintable.length > 0) {
      throw new HttpError(409, "unprintable_text", `The document cannot print some of its text: ${[...new Set(unprintable)].join(", ")}. Correct it, then try again.`, { fields: unprintable });
    }
    const json = closeoutDocumentToCanonical(doc);
    const bytes = Buffer.from(pdf);
    const { rows } = await c.query<{ id: string }>(
      `insert into closeout_document (company_id, project_id, agreement_id, kind, schema, contract_version_id, canonical_json, canonical_sha256, pdf, byte_size, sha256,
          number, number_unknown_reason, supersedes_id, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, null, $11, $12, $13, $14) returning id`,
      [project.id, agreement.id, kind, doc.schema, contract.id, json, sha256Hex(json), bytes, bytes.length, sha256Hex(bytes), NUMBER_UNSET_REASON, supersedesId, key, requestSha256],
    );
    const stored = await c.query<DocRow>(`${DOC_SELECT} where id = $1`, [rows[0]!.id]);
    return { status: 201, body: { document: documentView(stored.rows[0]!) } };
  }));

  // The stored bytes, served as stored. A binary route: a refusal keeps the shared JSON error shape.
  api.get(
    "/closeout-documents/:id/document.pdf",
    binaryRoute("closeout.read", async (req, _actor, c) => {
      const id = idParam(req);
      const { rows } = await c.query<{ pdf: Buffer; sha256: string; kind: string }>("select pdf, sha256, kind from closeout_document where id = $1", [id]);
      const r = rows[0];
      if (!r) throw new HttpError(404, "not_found", "Not found.");
      return {
        body: r.pdf,
        contentType: "application/pdf",
        cacheControl: "private, no-store",
        headers: {
          "content-disposition": `inline; filename="${r.kind.replace("_", "-")}-${id.slice(0, 8)}.pdf"`,
          etag: `"${r.sha256}"`,
          "x-rooftec-document-sha256": r.sha256,
          "x-content-type-options": "nosniff",
        },
      };
    }),
  );
}
