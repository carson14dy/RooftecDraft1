import { createHash, randomUUID } from "node:crypto";

import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { authorize, HttpError } from "./authorize";
import { withTenant } from "./db";
import { headersOf } from "./http";

/**
 * The export upload (A15c; plan 1.4i): the file a person downloads from the City's Building Permit Database page (the last five years, with the
 * description the layer does not publish), joined to the permit store by permit number.
 *
 * - Started only by the Owner or an Admin (city.refresh), who attaches the file. Nothing fetches it.
 * - The join: each row's permit number to the permit store; the description, and the contractor column when the file has one, are kept as this
 *   company's own record (city_permit_export), not on the shared permit row. A blank cell never overrides an earlier value, so the same file twice
 *   gives the same result and the same counts.
 * - Every row that did not match is kept on the upload record. The file's hash, who and when are kept too (append-only).
 * - Only three columns are read: the permit number, the description and the contractor. Any other column (a phone number, an email address)
 *   is ignored and never stored.
 */

export const MAX_UPLOAD_BYTES = 50_000_000;
export const MAX_UPLOAD_ROWS = 300_000;

/** A CSV file as rows of cells: quotes, doubled quotes, commas and line breaks inside quotes, a leading byte-order mark. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const PERMIT_COLUMNS = ["permitnumber", "permitno", "permitnum", "permit", "number"];
const DESCRIPTION_COLUMNS = ["description", "workdescription", "projectdescription", "descriptionofwork", "scopeofwork"];
const CONTRACTOR_COLUMNS = ["contractor", "contractorname", "contractorcompany"];

export interface ExportRow {
  line: number;
  permit_number: string;
  description: string;
  contractor: string;
}

export interface ParsedExport {
  rows: ExportRow[];
  hasContractorColumn: boolean;
}

/** The file's rows, or a 400 that names the missing column. */
export function readExport(csv: string): ParsedExport {
  const table = parseCsv(csv);
  const header = table[0]?.map(norm) ?? [];
  const at = (names: string[]) => header.findIndex((h) => names.includes(h));
  const p = at(PERMIT_COLUMNS);
  const d = at(DESCRIPTION_COLUMNS);
  const k = at(CONTRACTOR_COLUMNS);
  if (p < 0) throw new HttpError(400, "invalid", "This file has no Permit Number column.");
  if (d < 0) throw new HttpError(400, "invalid", "This file has no Description column.");
  const rows = table.slice(1).map((r, i) => ({ line: i + 2, permit_number: (r[p] ?? "").trim(), description: (r[d] ?? "").trim(), contractor: k >= 0 ? (r[k] ?? "").trim() : "" }));
  if (rows.length > MAX_UPLOAD_ROWS) throw new HttpError(413, "too_large", `A City export is at most ${MAX_UPLOAD_ROWS} rows.`);
  return { rows, hasContractorColumn: k >= 0 };
}

export interface UploadResult {
  id: string;
  fileSha256: string;
  rowsInFile: number;
  matched: number;
  unmatched: number;
  descriptionsAdded: number;
  hasContractorColumn: boolean;
  unmatchedRows: Array<{ line: number; permitNumber: string; description: string }>;
  summary: string;
}

const CHUNK = 1000;

/**
 * Records the upload and joins the file to the store, inside the caller's tenant transaction. The file's lines are this company's own record
 * (city_permit_export, in line order, so a later duplicate line wins and a re-upload gives the same result); nothing is written on the shared
 * permit row. A line whose permit the store does not hold yet is kept and applies when a refresh brings the permit in. The unmatched rows kept on
 * the upload record hold the permit number and the description, never the contractor.
 */
export async function applyExport(c: pg.PoolClient, bytes: Buffer, fileName: string | null, today: string, region: string): Promise<UploadResult> {
  // The upload belongs to the company's area for the City source's region; none, and the area stays unknown (null), never the default area.
  const areaId = (await c.query<{ id: string }>("select id from area where company_id = app_company_id() and data_region_key = $1 order by name, id limit 1", [region])).rows[0]?.id ?? null;
  const sha = createHash("sha256").update(bytes).digest("hex");
  const parsed = readExport(bytes.toString("utf8"));
  const matchedNumbers = new Set<string>();
  const keyed = parsed.rows.filter((r) => r.permit_number !== "");
  const numbers = [...new Set(keyed.map((r) => r.permit_number))];
  for (let i = 0; i < numbers.length; i += CHUNK) {
    const { rows } = await c.query<{ permit_number: string }>("select permit_number from city_permit_facts where permit_number = any($1) and region_key = $2", [numbers.slice(i, i + CHUNK), region]);
    for (const r of rows) matchedNumbers.add(r.permit_number);
  }
  const hit = (r: ExportRow) => matchedNumbers.has(r.permit_number);
  const unmatchedRows = parsed.rows.filter((r) => !hit(r)).map((r) => ({ line: r.line, permitNumber: r.permit_number, description: r.description }));
  const matched = parsed.rows.length - unmatchedRows.length;
  const added = parsed.rows.filter((r) => hit(r) && r.description !== "").length;
  const id = randomUUID();
  await c.query(
    `insert into city_export_upload (id, company_id, area_id, uploaded_by, file_name, file_sha256, rows_in_file, matched, unmatched, has_contractor_column, unmatched_rows)
     values ($1, app_company_id(), $9, app_user_id(), $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [id, fileName, sha, parsed.rows.length, matched, unmatchedRows.length, parsed.hasContractorColumn, JSON.stringify(unmatchedRows), areaId],
  );
  const source = `City Building Permit Database export, uploaded ${today}`;
  for (let i = 0; i < keyed.length; i += CHUNK) {
    const part = keyed.slice(i, i + CHUNK);
    await c.query(
      `insert into city_permit_export (company_id, area_id, upload_id, line, permit_number, description, contractor, source)
       select app_company_id(), $7, $1, l, n, nullif(d, ''), nullif(k, ''), $6
         from unnest($2::int[], $3::text[], $4::text[], $5::text[]) with ordinality as t (l, n, d, k, o) order by o`,
      [id, part.map((r) => r.line), part.map((r) => r.permit_number), part.map((r) => r.description), part.map((r) => r.contractor), source, areaId],
    );
  }
  return {
    id,
    fileSha256: sha,
    rowsInFile: parsed.rows.length,
    matched,
    unmatched: unmatchedRows.length,
    descriptionsAdded: added,
    hasContractorColumn: parsed.hasContractorColumn,
    unmatchedRows: unmatchedRows.slice(0, 100),
    summary: `${added} descriptions added · ${unmatchedRows.length} not matched`,
  };
}

/**
 * POST /city/export-uploads: the CSV as the request body (text/csv), authorized as city.refresh before the body is read. An optional
 * x-rooftec-file-name names it; x-rooftec-sha256, when sent, must match the bytes.
 */
export function cityUploadRoute(deps: { db: pg.Pool; auth: Auth; region: string }): express.RequestHandler {
  const parse = express.raw({ type: ["text/csv", "text/plain", "application/csv", "application/vnd.ms-excel"], limit: MAX_UPLOAD_BYTES });
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(deps.auth, deps.db, headersOf(req)), "city.refresh");
      const declared = Number(req.headers["content-length"] ?? Number.NaN);
      if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) throw new HttpError(413, "too_large", "A City export is at most 50 MB.");
      await new Promise<void>((resolve, reject) =>
        parse(req, res, (err?: unknown) => (err ? reject((err as { type?: string }).type === "entity.too.large" ? new HttpError(413, "too_large", "A City export is at most 50 MB.") : err) : resolve())),
      );
      const bytes = req.body as unknown;
      if (!Buffer.isBuffer(bytes) || bytes.length < 5) throw new HttpError(400, "invalid", "Send the City export as a CSV file (Content-Type: text/csv).");
      const claimed = req.headers["x-rooftec-sha256"];
      if (claimed !== undefined && claimed !== createHash("sha256").update(bytes).digest("hex")) throw new HttpError(400, "hash_mismatch", "x-rooftec-sha256 must be the SHA-256 of the bytes sent.");
      const name = typeof req.headers["x-rooftec-file-name"] === "string" ? String(req.headers["x-rooftec-file-name"]).slice(0, 200) : null;
      const out = await withTenant(deps.db, { companyId: actor.companyId, userId: actor.userId }, (c) => applyExport(c, bytes, name, new Date().toISOString().slice(0, 10), deps.region));
      res.status(201).json(out);
    } catch (error) {
      next(error);
    }
  };
}
