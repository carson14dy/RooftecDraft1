import { createHash, randomUUID } from "node:crypto";
import type { Writable } from "node:stream";

import { toCsvRow, type CsvValue } from "@rooftec/domain";
import type { PaymentSettings } from "@rooftec/domain";
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import type express from "express";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { authorize, HttpError } from "./authorize";
import type { BlobStore } from "./blob";
import { withTenant } from "./db";
import type { RequestPool } from "./db-logins";
import { headersOf, idParam } from "./http";
import { getProjectRef } from "./measurements";
import { textPdf, type PdfLine } from "./pdf";
import { GRANDCHILD_TABLES, GRANDCHILDREN, historyOf, type HistoryRow, PRIVATE_TABLES } from "./project-history";
import { overviewOf } from "./project-overview";
import { SAMPLE_PRICES_NOTE, projectIsSample } from "./sample-prices";
import type { ResolvedRulesPack } from "./rules-pack";

/**
 * "Export records and photos", Internal copy, for one job (A28, the EXP sheet; permissions.md:87: the Owner or an Admin only,
 * backup-restore.md:37,44). One zip that opens without Rooftec:
 *   * job-record.pdf: a plain readable PDF of the job file and its history;
 *   * csv/<table>.csv: one file per job-scoped table (rows with this project_id, and the grandchild tables reached through the
 *     job's records, project-history.ts), every cell escaped against spreadsheet formulas (A47's escaper, toCsvRow);
 *   * history.csv: the job's history as the history route returns it (no stored values);
 *   * photos/, job-documents/ and model-files/: the bytes, read by row from the blob store the way server/export.ts reads them,
 *     each hashed again as written; one missing or not whole is named in manifest.json;
 *   * manifest.json and README.txt.
 * Binary columns, geography and the signed-link token hash are left out of the CSVs (named in the manifest). The export is audited.
 * Dated reading, 2026-12-10: the job's returned signed files (agreement and change-order returns) are binary rows, not blobs, and
 * are not copied into this zip: their record rows are in csv/ and the company export (POST /exports) holds their bytes.
 */

type Deps = { db: RequestPool; auth: Auth; blobs: BlobStore; rulesPack: ResolvedRulesPack; settings: PaymentSettings };

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf" };
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
export const NEVER = new Set(["token_sha256", "token_hash"]);

function cellOf(v: unknown): CsvValue {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") return JSON.stringify(v);
  return v as CsvValue;
}
const csvOf = (cols: string[], rows: Record<string, unknown>[]) => [toCsvRow(cols), ...rows.map((r) => toCsvRow(cols.map((k) => cellOf(r[k]))))].join("\r\n") + "\r\n";

/** The tables this job has rows in: those with a project_id column, and the grandchild tables. Columns the caller may not select do not show. */
async function jobTables(c: pg.PoolClient): Promise<Array<{ table: string; cols: string[]; direct: boolean }>> {
  const { rows } = await c.query<{ table_name: string; column_name: string; data_type: string; udt_name: string }>(
    `select c.table_name, c.column_name, c.data_type, c.udt_name from information_schema.columns c
       join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
      where c.table_schema = 'public' order by c.table_name, c.ordinal_position`,
  );
  const by = new Map<string, string[]>();
  const withProject = new Set<string>();
  for (const r of rows) {
    if (r.data_type === "bytea" || ["geography", "geometry"].includes(r.udt_name) || NEVER.has(r.column_name)) continue;
    by.set(r.table_name, [...(by.get(r.table_name) ?? []), r.column_name]);
    if (r.column_name === "project_id") withProject.add(r.table_name);
  }
  const out: Array<{ table: string; cols: string[]; direct: boolean }> = [];
  if (by.has("project")) out.push({ table: "project", cols: by.get("project")!, direct: true });
  for (const t of [...withProject].sort()) if (t !== "project" && !PRIVATE_TABLES.includes(t)) out.push({ table: t, cols: by.get(t)!, direct: true });
  for (const t of GRANDCHILD_TABLES) if (by.has(t) && !withProject.has(t)) out.push({ table: t, cols: by.get(t)!, direct: false });
  return out;
}

interface Blob {
  id: string;
  path: string;
  blobKey: string;
  size: number;
  sha256: string;
}

export function registerProjectExportRoutes(api: express.Router, deps: Deps): void {
  const { db, auth, blobs } = deps;
  api.post("/projects/:id/export", async (req, res, next) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "export.create");
      if (actor.role !== "owner_admin") throw new HttpError(403, "forbidden", "Only the Owner or an Admin exports a job's records.");
      const projectId = idParam(req);
      const plan = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
        const ref = await getProjectRef(c, projectId); // 404: another company's job (row-level security) or no such job
        const history = (await historyOf(c, actor, projectId)).history;
        const overview = await overviewOf(c, actor, projectId, deps);
        const files: Array<{ path: string; bytes: Uint8Array; rows?: number }> = [];
        const tables = await jobTables(c);
        for (const t of tables) {
          const cols = t.cols.map((k) => `"${k}"`).join(", ");
          const { rows } = await c.query<Record<string, unknown>>(
            t.table === "project"
              ? `select ${cols} from project where id = $1`
              : t.direct
                ? `select ${cols} from "${t.table}" where project_id = $1`
                : `select ${cols} from "${t.table}" where id::text in (select k.id from (${GRANDCHILDREN}) k where k.t = '${t.table}')`,
            [projectId],
          );
          files.push({ path: `csv/${t.table}.csv`, bytes: strToU8(csvOf(t.cols, rows)), rows: rows.length });
        }
        files.push({
          path: "history.csv",
          bytes: strToU8(csvOf(["at", "who", "whoId", "record", "action", "kind"], history as unknown as Record<string, unknown>[])),
          rows: history.length,
        });
        files.unshift({ path: "job-record.pdf", bytes: recordPdf(ref, overview, history, (await projectIsSample(c, projectId)) ? SAMPLE_PRICES_NOTE : undefined) });

        const blobsOut: Blob[] = [];
        for (const p of (await c.query<{ id: string; stage: string; mime: string; blob_key: string; size_bytes: string; sha256: string }>(
          "select id, stage::text, mime, blob_key, size_bytes::text, sha256 from photo where project_id = $1 and state = 'synced' and blob_key is not null order by captured_at, id", [projectId])).rows)
          blobsOut.push({ id: p.id, path: `photos/${p.stage}/${p.id}.${EXT[p.mime] ?? "bin"}`, blobKey: p.blob_key, size: Number(p.size_bytes), sha256: p.sha256 });
        for (const d of (await c.query<{ id: string; media_type: string; blob_key: string; byte_size: number; sha256: string }>(
          "select id, media_type, blob_key, byte_size, sha256 from job_document where project_id = $1 order by created_at, id", [projectId])).rows)
          blobsOut.push({ id: d.id, path: `job-documents/${d.id}.${EXT[d.media_type] ?? "bin"}`, blobKey: d.blob_key, size: d.byte_size, sha256: d.sha256 });
        for (const m of (await c.query<{ id: string; media_type: string; blob_key: string; byte_size: number; sha256: string }>(
          "select id, media_type, blob_key, byte_size, sha256 from job_model_file where project_id = $1 order by attached_at, id", [projectId])).rows)
          blobsOut.push({ id: m.id, path: `model-files/${m.id}.${EXT[m.media_type] ?? "bin"}`, blobKey: m.blob_key, size: m.byte_size, sha256: m.sha256 });

        const exportId = randomUUID();
        await c.query(
          `insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after)
           values (app_company_id(), app_user_id(), 'export', 'export', $1, $2)`,
          [exportId, JSON.stringify({ project_id: projectId, copy: "internal", tables: tables.length, blobs: blobsOut.length })],
        );
        return { exportId, files, blobs: blobsOut, tables: tables.map((t) => t.table), createdAt: new Date() };
      });

      res.status(200);
      res.setHeader("content-type", "application/zip");
      res.setHeader("content-disposition", `attachment; filename="rooftec-job-${projectId}.zip"`);
      res.setHeader("x-rooftec-export-id", plan.exportId);
      res.setHeader("cache-control", "private, no-store");
      await writeZip(plan, blobs, res);
    } catch (error) {
      if (res.headersSent) {
        if (!res.destroyed) console.error("job export stream failed", error);
        res.destroy();
        return;
      }
      next(error);
    }
  });
}

function recordPdf(ref: { address_line: string | null; city: string | null }, o: Awaited<ReturnType<typeof overviewOf>>, history: HistoryRow[], sampleNote?: string): Uint8Array {
  const L: PdfLine[] = [];
  const h = (text: string) => L.push({ text, size: 13, bold: true, gap: 12 });
  const t = (text: string) => L.push({ text, size: 10 });
  L.push({ text: `Job record: ${ref.address_line ?? "address unknown"}${ref.city ? `, ${ref.city}` : ""}`, size: 16, bold: true });
  t("Internal copy. Every value is as recorded; a missing value reads unknown.");
  h("Where the job stands");
  t(`Step: ${o.step.label}. Accountable: ${o.step.accountable?.name ?? "not recorded"}.${o.step.due ? ` Next: ${o.step.due.text ?? "unknown"}${o.step.due.on ? `, due ${o.step.due.on}` : ""}.` : ""}`);
  for (const r of o.trio) t(`${r.k}: ${r.v}`);
  h("Before the next step");
  for (const r of o.rail) t(`${r.word}: ${r.text}`);
  h("Clocks and lien");
  t(o.clocks.line);
  t(o.lien.known ? `Lien deadline ${o.lien.deadline} (${o.lien.label}).` : o.lien.label);
  h("Job file");
  for (const r of o.file) t(`${r.k}: ${r.v}`);
  h("Sections");
  if (!o.sections.length) t("No sections recorded.");
  for (const s of o.sections) t(`${s.name}: ${s.squares ?? "unknown"} squares${s.pitch ? ` at ${s.pitch}` : ""} (${s.measured ? "measured" : "draft"})`);
  h("History, newest first");
  if (!history.length) t("Nothing recorded.");
  for (const r of history) t(`${r.at}  ${r.who}  ${r.record} ${r.action}`);
  return textPdf("Rooftec job record", L, sampleNote === undefined ? {} : { sampleNote });
}

async function writeZip(plan: { exportId: string; files: Array<{ path: string; bytes: Uint8Array; rows?: number }>; blobs: Blob[]; tables: string[]; createdAt: Date }, store: BlobStore, out: Writable): Promise<void> {
  let failure: Error | null = null;
  const zip = new Zip((err, data, final) => {
    if (err) {
      failure = err;
      return;
    }
    if (out.destroyed || out.writableEnded) return;
    out.write(data);
    if (final) out.end();
  });
  const drain = () =>
    new Promise<void>((resolve, reject) => {
      if (failure) return reject(failure);
      if (out.destroyed || out.writableEnded) return reject(new Error("the download was closed before it finished"));
      if (!out.writableNeedDrain) return resolve();
      const done = (e?: Error) => {
        out.off("drain", onDrain);
        out.off("close", onClose);
        e ? reject(e) : resolve();
      };
      const onDrain = () => done();
      const onClose = () => done(new Error("the download was closed before it finished"));
      out.on("drain", onDrain);
      out.on("close", onClose);
    });
  const small = async (path: string, bytes: Uint8Array) => {
    const f = new ZipDeflate(path, { level: 6 });
    f.mtime = plan.createdAt;
    zip.add(f);
    f.push(bytes, true);
    await drain();
  };
  const entries: Array<{ path: string; bytes: number; sha256: string; rows?: number }> = [];
  for (const f of plan.files) {
    await small(f.path, f.bytes);
    entries.push({ path: f.path, bytes: f.bytes.length, sha256: sha256(f.bytes), ...(f.rows === undefined ? {} : { rows: f.rows }) });
  }
  const missing: string[] = [];
  const changed: string[] = [];
  for (const b of plan.blobs) {
    if ((await store.size(b.blobKey)) !== b.size) {
      missing.push(b.id);
      continue;
    }
    const f = new ZipPassThrough(b.path);
    f.mtime = plan.createdAt;
    zip.add(f);
    const hash = createHash("sha256");
    for await (const chunk of store.read(b.blobKey)) {
      hash.update(chunk as Buffer);
      f.push(chunk as Buffer);
      await drain();
    }
    f.push(new Uint8Array(0), true);
    const actual = hash.digest("hex");
    if (actual !== b.sha256) changed.push(b.id);
    entries.push({ path: b.path, bytes: b.size, sha256: actual });
  }
  const manifest = {
    exportId: plan.exportId,
    madeAt: plan.createdAt.toISOString(),
    copy: "internal",
    tables: plan.tables,
    files: entries,
    changedSinceUpload: changed,
    leftOut: [
      ...(missing.length ? [{ what: `${missing.length} file(s): ${missing.join(", ")}`, why: "missing on the server, or not whole; a backup holds each (ops/backup/README.md)" }] : []),
      { what: "binary columns, geography columns and link token hashes", why: "not readable as text, or secrets that never leave the server" },
      { what: "returned signed files' bytes", why: "stored as database rows; the company export (POST /exports) holds them" },
      { what: "members' private notes, tasks and lists", why: "they belong to each member, not to the job" },
    ],
  };
  await small("manifest.json", strToU8(JSON.stringify(manifest, null, 2) + "\n"));
  await small("README.txt", strToU8("Rooftec job export (Internal copy).\n  - job-record.pdf opens in any PDF reader.\n  - csv/*.csv and history.csv open in any spreadsheet; a cell that begins like a formula starts with a single quote.\n  - photos/, job-documents/ and model-files/ hold the stored files. manifest.json lists each file's SHA-256 and what was left out.\n"));
  zip.end();
  if (failure) throw failure;
}
