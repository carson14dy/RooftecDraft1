import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { finished } from "node:stream/promises";
import type { Writable } from "node:stream";

import { formatJobNumber, toCsvRow, type CsvValue } from "@rooftec/domain";
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import type pg from "pg";

import { type Actor, HttpError } from "./authorize";
import type { BlobStore } from "./blob";
import { isUuid, withTenant } from "./db";
import type { RequestPool } from "./db-logins";
import { documentsOfJob, openDocument } from "./documents";
import { EXPORT_PART_BYTES } from "./export";
import { fileExtensionOf } from "./job-documents";
import { NEVER } from "./project-export";
import { GRANDCHILD_TABLES, GRANDCHILDREN, historyOf, PRIVATE_TABLES } from "./project-history";

/**
 * The project bundle (docs/briefs/sample7-export-bundle.md, part 1): one zip with everything the app holds for the chosen jobs, as the
 * Owner or an Admin sees it (their own tenant connection, row-level security applied), read in ONE repeatable-read, read-only transaction
 * that stays open while the zip streams, one job at a time. The layout is written out in the README the zip carries.
 *
 * Which rows belong to a job: the project row; rows with its project_id; the grandchild tables of project-history.ts; rows of the job's
 * property (and of its building) that belong to no other job; then every row those point at through a foreign key, to a fixpoint. The
 * company, the auth tables, members (they become `people`) and the notifications never come in. The exporting person's OWN notes, tasks and lists
 * on the job do (never another member's: MEMBER_TABLES, filtered by membership_id in every read). The job's step log (project_step_entered) comes in
 * too, though the History screen leaves it out. A table or column the request login cannot read, and the link token hashes, are left out and named in leftOut.
 */

export const BUNDLE_FORMAT = "rooftec-bundle/1";
export const PROJECT_FORMAT = "rooftec-project/1";

export type BundleChoice = { scope: "sample" | "all" | "projects"; projectIds?: string[] };
export interface BundleDeps {
  db: RequestPool;
  blobs: BlobStore;
}
export interface BundleOptions {
  now?: Date;
  appVersion?: string;
  /** Called once, just before the first byte is written (the route sets its download headers here, so any error before it is a plain JSON error). */
  onStart?: () => void;
}
export interface BundleResult {
  projects: number;
  files: number;
  bytes: number;
}

type Row = Record<string, unknown>;
interface LeftOut {
  what: string;
  why: string;
}
interface Entry {
  path: string;
  bytes: number;
  sha256: string;
}

// ---------- pure helpers (tests/unit/bundle-export.test.ts) ----------

const sha256Of = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** A name that is safe as one path segment in any file system. */
export function safeSegment(name: string): string {
  const s = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").replace(/-+$/, "");
  return (s || "file").slice(0, 120);
}

export const projectDir = (jobNumber: number): string => `projects/${safeSegment(formatJobNumber(jobNumber))}`;

function normalized(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(normalized);
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, normalized(o[k])]));
  }
  return v;
}

/** JSON with every object's keys in sorted order and two-space indent, so the same data is the same bytes. */
export const stableJson = (v: unknown): string => JSON.stringify(normalized(v), null, 2) + "\n";

/** What a binary cell becomes in a project's records. */
export const fileCell = (path: string, bytes: Uint8Array) => ({ $file: path, sha256: sha256Of(bytes), bytes: bytes.length });

const MEDIA_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
  "application/vnd.rooftec-studio+json": "rooftec.json",
  "model/gltf-binary": "glb",
  "application/json": "json",
};
export const extOf = (mediaType: unknown): string => (typeof mediaType === "string" ? (MEDIA_EXT[mediaType] ?? fileExtensionOf(mediaType)) : "bin");

/** A value with every secret key (NEVER: the link token hashes) removed at any depth; `hit` says whether one was. Used on audit before/after and jsonb cells. */
export function withoutSecrets(v: unknown): { value: unknown; hit: boolean } {
  if (Array.isArray(v)) {
    const parts = v.map(withoutSecrets);
    return { value: parts.map((p) => p.value), hit: parts.some((p) => p.hit) };
  }
  if (v !== null && typeof v === "object" && !(v instanceof Date) && !Buffer.isBuffer(v)) {
    let hit = false;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (NEVER.has(k)) {
        hit = true;
        continue;
      }
      const r = withoutSecrets(x);
      hit ||= r.hit;
      out[k] = r.value;
    }
    return { value: out, hit };
  }
  return { value: v, hit: false };
}

/** The app version the manifest names: the GIT_SHA the image was built with, else the package's own version (server/health.ts reports none). */
export function appVersion(): string {
  if (process.env.GIT_SHA) return process.env.GIT_SHA;
  try {
    const v = (JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { version?: unknown }).version;
    if (typeof v === "string" && v) return v;
  } catch {
    /* no package.json beside the server */
  }
  return "unknown";
}

const keyOf = (row: Row): string => (row.id !== undefined && row.id !== null ? String(row.id) : stableJson(row));
/** Rows in a fixed order: by id as text (a table with no id: by its own JSON). */
export const sortedRows = (rows: Row[]): Row[] => [...rows].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));

/** The manifest's file list: sorted by path. */
export const manifestFiles = (entries: Entry[]): Entry[] => [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

const TOO_BIG = "The bundle is too big for one zip. Choose fewer projects.";
/** A bundle past what one zip holds (no ZIP64) is refused before it starts. */
export function assertFits(blobBytes: number, limit = EXPORT_PART_BYTES): void {
  if (blobBytes > limit) throw new HttpError(413, "too_large", TOO_BIG);
}

/**
 * What one collected row will put in the zip beyond its own JSON: the blob its table streams (photos that are synced, job files that are not a crew
 * member's own, model files, Studio files) and every binary cell it holds (written once as a file; a stored PDF is written again as a document).
 */
const PDF_DOCUMENT_TABLES = new Set(["estimate_document", "agreement_document", "payment_document", "closeout_document"]);
export function bytesOfRow(table: string, row: Row, byteaColumns: string[]): number {
  let n = 0;
  if (table === "photo") n += row.state === "synced" && row.blob_key ? Number(row.size_bytes ?? 0) : 0;
  else if (table === "job_document") n += row.crew_member_id === null || row.crew_member_id === undefined ? Number(row.byte_size ?? 0) : 0;
  else if (table === "job_model_file") n += Number(row.byte_size ?? 0);
  else if (table === "studio_import") n += row.blob_key ? Number(row.byte_size ?? 0) : 0;
  for (const col of byteaColumns) {
    const v = row[col];
    if (v !== null && v !== undefined) n += (v as Buffer).length * (PDF_DOCUMENT_TABLES.has(table) && col === "pdf" ? 2 : 1);
  }
  return n;
}

export const documentFileName = (kind: string, createdAt: string, id: string, ext: string): string => `${safeSegment(kind)}-${createdAt.slice(0, 10)}-${id.slice(0, 8)}.${ext}`;

function cellOf(v: unknown): CsvValue {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") return JSON.stringify(v);
  return v as CsvValue;
}
export const csvOf = (cols: string[], rows: Row[]): string => [toCsvRow(cols), ...rows.map((r) => toCsvRow(cols.map((k) => cellOf(r[k]))))].join("\r\n") + "\r\n";

// ---------- the zip, written as it streams ----------

export class ZipWriter {
  readonly entries: Entry[] = [];
  written = 0;
  private failure: Error | null = null;
  private readonly zip: Zip;

  /** `limit`: the most bytes the zip may hold (no ZIP64). Past it the writer fails with a 413 and writes nothing more, rather than emit a corrupt zip.
   *  `onFirstWrite` runs once, just before the first byte goes out (the route sets its download headers there). */
  constructor(
    private readonly out: Writable,
    private readonly mtime: Date,
    private readonly limit = EXPORT_PART_BYTES,
    private readonly onFirstWrite?: () => void,
  ) {
    this.zip = new Zip((err, data, final) => {
      if (err) {
        this.failure ??= err;
        return;
      }
      if (this.failure) return;
      if (out.destroyed || out.writableEnded) return;
      if (this.written + data.length > this.limit) {
        this.failure = new HttpError(413, "too_large", TOO_BIG);
        return;
      }
      if (this.written === 0) this.onFirstWrite?.();
      this.written += data.length;
      out.write(data);
      if (final) out.end();
    });
  }

  private drain(): Promise<void> {
    const out = this.out;
    return new Promise<void>((resolve, reject) => {
      if (this.failure) return reject(this.failure);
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
  }

  /** A whole small file, deflated. */
  async small(path: string, content: string | Uint8Array): Promise<Entry> {
    const bytes = typeof content === "string" ? strToU8(content) : content;
    const f = new ZipDeflate(path, { level: 6 });
    f.mtime = this.mtime;
    this.zip.add(f);
    f.push(bytes, true);
    await this.drain();
    const entry = { path, bytes: bytes.length, sha256: sha256Of(bytes) };
    this.entries.push(entry);
    return entry;
  }

  /** A large file streamed through, hashed as written. */
  async stream(path: string, source: AsyncIterable<Buffer | Uint8Array>): Promise<Entry> {
    const f = new ZipPassThrough(path);
    f.mtime = this.mtime;
    this.zip.add(f);
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const chunk of source) {
      hash.update(chunk);
      bytes += chunk.length;
      f.push(chunk);
      await this.drain();
    }
    f.push(new Uint8Array(0), true);
    await this.drain();
    const entry = { path, bytes, sha256: hash.digest("hex") };
    this.entries.push(entry);
    return entry;
  }

  async end(): Promise<void> {
    this.zip.end();
    if (this.failure) throw this.failure;
    await finished(this.out);
  }

  abort(): void {
    try {
      this.zip.terminate();
    } catch {
      /* already over */
    }
  }
}

// ---------- the database's shape ----------

interface Col {
  name: string;
  udt: string;
}
interface Table {
  all: Col[];
  /** The columns the request login may read and that are not secrets. */
  cols: Col[];
}
interface Fk {
  table: string;
  cols: string[];
  refTable: string;
  refCols: string[];
}
interface Schema {
  tables: Map<string, Table>;
  fks: Map<string, Fk[]>;
}

/** Members' own tables: row-level security shows the whole company's rows, so every read of these adds `membership_id = <the exporting person's membership>`. */
const MEMBER_TABLES = new Set(["tool_note", "tool_task", "tool_list"]);
/**
 * project-history.ts keeps PRIVATE_TABLES out of the History screen. The bundle holds more than History: the step log is the job's own record, and the
 * exporting person's own notes, tasks and lists are read (MEMBER_TABLES). What stays out of the bundle is the rest: today only `notification`.
 */
const BUNDLE_PRIVATE = PRIVATE_TABLES.filter((t) => t !== "project_step_entered" && !MEMBER_TABLES.has(t));
export const NEVER_TABLE = (t: string) => t.startsWith("auth_") || ["company", "membership", "audit_event", "schema_migrations", "spatial_ref_sys", "tenant_key"].includes(t) || BUNDLE_PRIVATE.includes(t);
/** Parent rows and the child tables that hang off them with no project_id of their own. */
export const CHILDREN: ReadonlyArray<{ parent: string; child: string; col: string }> = [
  { parent: "contact", child: "contact_point", col: "contact_id" },
  { parent: "structure", child: "roof_section", col: "structure_id" },
  { parent: "studio_import", child: "studio_import_line", col: "import_id" },
  { parent: "studio_import", child: "studio_import_estimate", col: "import_id" },
  { parent: "studio_import_line", child: "studio_import_confirmation", col: "line_id" },
];
/** Binary cells that are signed papers go to signatures/. */
const SIGNED_FILES = new Set(["agreement_return_file", "change_order_return_file", "quote_signed_copy"]);
const PRIVATE_LEFT_OUT: LeftOut = { what: "other members' private notes, tasks and lists", why: "they belong to each member, not to the job; the exporting person's own are in records" };
const SIGNATURE_TABLES = ["agreement_signature", "agreement_signer", "agreement_return_file", "change_order_return_file", "quote_signed_copy", "evidence"];

async function loadSchema(c: pg.PoolClient): Promise<Schema> {
  const cols = await c.query<{ t: string; col: string; udt: string; ok: boolean }>(
    `select c.relname as t, a.attname as col, ty.typname as udt, has_column_privilege(c.oid, a.attnum, 'select') as ok
       from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_type ty on ty.oid = a.atttypid
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
      order by c.relname, a.attnum`,
  );
  const tables = new Map<string, Table>();
  for (const r of cols.rows) {
    const t = tables.get(r.t) ?? { all: [], cols: [] };
    t.all.push({ name: r.col, udt: r.udt });
    if (r.ok && !NEVER.has(r.col)) t.cols.push({ name: r.col, udt: r.udt });
    tables.set(r.t, t);
  }
  const fkRows = await c.query<{ t: string; rt: string; cols: string[]; refcols: string[] }>(
    `select (select relname from pg_class where oid = k.conrelid) as t, (select relname from pg_class where oid = k.confrelid) as rt,
            (select array_agg(a.attname::text order by u.ord) from unnest(k.conkey) with ordinality u(n, ord) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n) as cols,
            (select array_agg(a.attname::text order by u.ord) from unnest(k.confkey) with ordinality u(n, ord) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n) as refcols
       from pg_constraint k where k.contype = 'f' and k.connamespace = 'public'::regnamespace
      order by 1, 2, 3`,
  );
  const fks = new Map<string, Fk[]>();
  for (const r of fkRows.rows) {
    const pairs = r.cols.map((c0, i) => [c0, r.refcols[i]!] as const).filter(([a, b]) => !(a === "company_id" && b === "company_id"));
    if (!pairs.length) continue;
    const list = fks.get(r.t) ?? [];
    list.push({ table: r.t, cols: pairs.map((p) => p[0]), refTable: r.rt, refCols: pairs.map((p) => p[1]) });
    fks.set(r.t, list);
  }
  return { tables, fks };
}

/** How one column is selected: geography as EWKT, times as exact ISO text, binary as bytes, the rest as the driver reads it. */
function selectExpr(col: Col): string {
  const n = `"${col.name}"`;
  switch (col.udt) {
    case "geography":
    case "geometry":
      return `st_asewkt(${n}) as ${n}`;
    case "timestamptz":
      return `to_char(${n} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ${n}`;
    case "timestamp":
    case "date":
    case "time":
    case "timetz":
    case "interval":
      return `${n}::text as ${n}`;
    default:
      return n;
  }
}

// ---------- collecting one job's rows ----------

class Records {
  readonly tables = new Map<string, Map<string, Row>>();
  add(table: string, row: Row): boolean {
    const m = this.tables.get(table) ?? new Map<string, Row>();
    this.tables.set(table, m);
    const k = keyOf(row);
    if (m.has(k)) return false;
    m.set(k, row);
    return true;
  }
  rows(table: string): Row[] {
    return sortedRows([...(this.tables.get(table)?.values() ?? [])]);
  }
  names(): string[] {
    return [...this.tables.keys()].filter((t) => this.tables.get(t)!.size > 0).sort();
  }
}

interface Collected {
  /** The job's own rows, from the seed fetch (the records may also hold another job's project row, reached through repeat_of). */
  project: Row;
  property: Row | undefined;
  records: Records;
  userIds: Set<string>;
  membershipIds: Set<string>;
  leftOut: Map<string, LeftOut>;
}

async function collectJob(c: pg.PoolClient, S: Schema, projectId: string, membershipId: string): Promise<Collected> {
  const records = new Records();
  const userIds = new Set<string>();
  const membershipIds = new Set<string>();
  const leftOut = new Map<string, LeftOut>();
  let fresh: Array<[string, Row]> = [];
  const unreadable = (table: string) => leftOut.set(`table ${table}`, { what: `table ${table}`, why: "the app's database login cannot read it" });

  const fetch = async (table: string, where: string, params: unknown[]): Promise<void> => {
    const t = S.tables.get(table);
    if (!t) return;
    if (!t.cols.length) return void unreadable(table);
    // A member's private table: only the exporting person's own rows, whatever the caller asked for.
    const own = MEMBER_TABLES.has(table) ? ` and "membership_id" = $${params.length + 1}::uuid` : "";
    const sql = `select ${t.cols.map(selectExpr).join(", ")} from "${table}" where (${where})${own}`;
    for (const row of (await c.query<Row>(sql, own ? [...params, membershipId] : params)).rows) if (records.add(table, row)) fresh.push([table, row]);
  };
  const has = (table: string, col: string) => S.tables.get(table)?.all.some((x) => x.name === col) ?? false;
  const udtOf = (table: string, col: string) => S.tables.get(table)?.cols.find((x) => x.name === col)?.udt;

  // The job's own project and property rows, taken before the foreign-key closure can bring in others (project.repeat_of, a neighbour's property).
  await fetch("project", "id = $1", [projectId]);
  const project = records.rows("project")[0];
  if (!project) throw new HttpError(404, "not_found", "Not found.");
  await fetch("property", "id = $1", [project.property_id]);
  const property = records.rows("property")[0];

  const names = [...S.tables.keys()].sort().filter((t) => !NEVER_TABLE(t));
  // Rows with this job's project_id.
  for (const t of names) if (t !== "project" && has(t, "project_id")) await fetch(t, "project_id = $1", [projectId]);
  // The grandchild tables, reached through the job's own records.
  for (const t of GRANDCHILD_TABLES) if (!NEVER_TABLE(t)) await fetch(t, `id::text in (select k.id from (${GRANDCHILDREN}) k where k.t = '${t}')`, [projectId]);
  // Rows of the job's property, and of its building, that belong to no other job.
  if (property) {
    for (const t of names) {
      if (t === "project" || t === "property") continue;
      const mine = has(t, "project_id") ? " and (project_id is null or project_id = $2)" : "";
      if (has(t, "property_id")) await fetch(t, `property_id = $1${mine}`, has(t, "project_id") ? [property.id, projectId] : [property.id]);
      if (property.building_id && has(t, "building_id")) await fetch(t, `building_id = $1${mine}`, has(t, "project_id") ? [property.building_id, projectId] : [property.building_id]);
    }
  }
  // Tables that are unreadable but would have held job rows are named.
  for (const t of names) {
    const tb = S.tables.get(t)!;
    if (!tb.cols.length && tb.all.some((x) => x.name === "project_id" || x.name === "property_id")) unreadable(t);
  }

  // Children, and every row a collected row points at, until nothing new comes in.
  while (fresh.length) {
    const batch = fresh;
    fresh = [];
    const by = new Map<string, Row[]>();
    for (const [t, r] of batch) by.set(t, [...(by.get(t) ?? []), r]);
    for (const [table, rows] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      for (const rule of CHILDREN) {
        if (rule.parent !== table || !has(rule.child, rule.col)) continue;
        await fetch(rule.child, `"${rule.col}" = any($1::uuid[])`, [rows.map((r) => r.id)]);
      }
      for (const fk of S.fks.get(table) ?? []) {
        const tuples = new Map<string, unknown[]>();
        for (const r of rows) {
          const vals = fk.cols.map((k) => r[k]);
          if (vals.some((v) => v === null || v === undefined)) continue;
          tuples.set(JSON.stringify(vals), vals);
        }
        if (!tuples.size) continue;
        if (fk.refTable === "auth_user") for (const v of tuples.values()) userIds.add(String(v[0]));
        else if (fk.refTable === "membership") for (const v of tuples.values()) membershipIds.add(String(v[0]));
        if (NEVER_TABLE(fk.refTable)) continue;
        const rt = S.tables.get(fk.refTable);
        if (!rt) continue;
        const types = fk.refCols.map((k) => udtOf(fk.refTable, k));
        if (!rt.cols.length || types.some((x) => x === undefined)) {
          unreadable(fk.refTable);
          continue;
        }
        const list = [...tuples.values()];
        if (fk.refCols.length === 1) await fetch(fk.refTable, `"${fk.refCols[0]}" = any($1::"${types[0]}"[])`, [list.map((v) => v[0])]);
        else
          await fetch(
            fk.refTable,
            `(${fk.refCols.map((k) => `"${k}"`).join(", ")}) in (select * from unnest(${fk.refCols.map((_, i) => `$${i + 1}::"${types[i]}"[]`).join(", ")}))`,
            fk.refCols.map((_, i) => list.map((v) => v[i])),
          );
      }
    }
  }
  return { project, property, records, userIds, membershipIds, leftOut };
}

// ---------- one job's files ----------

interface JobOut {
  projectId: string;
  jobNumber: number;
  path: string;
  sample: boolean;
  address: string;
  csv: { projects: Row; customers: Row[]; quotes: Row[]; payments: Row[]; photos: Row[] };
  areas: Row[];
  leftOut: LeftOut[];
  changed: string[];
}

const cellStr = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

async function writeJob(c: pg.PoolClient, S: Schema, deps: BundleDeps, actor: Actor, zip: ZipWriter, projectId: string): Promise<JobOut> {
  const { project, property: ownProperty, records, userIds, membershipIds, leftOut } = await collectJob(c, S, projectId, actor.membershipId);
  const jobNumber = Number(project.job_number);
  const dir = projectDir(jobNumber);
  const changed: string[] = [];
  const note = (what: string, why: string) => leftOut.set(what, { what, why });
  const property = ownProperty ?? {};

  // Binary cells: the signed papers to signatures/, any other to files/<table>/.
  const columns: Record<string, Record<string, string>> = {};
  const outRecords: Record<string, Row[]> = {};
  let secretsCut = false;
  for (const table of records.names()) {
    const tb = S.tables.get(table)!;
    columns[table] = Object.fromEntries(tb.cols.map((k) => [k.name, k.udt]));
    const bytea = tb.cols.filter((k) => k.udt === "bytea");
    const json = tb.cols.filter((k) => k.udt === "jsonb" || k.udt === "json");
    const rows: Row[] = [];
    for (const row of records.rows(table)) {
      const copy: Row = { ...row };
      for (const col of json) {
        const cleaned = withoutSecrets(row[col.name]);
        if (cleaned.hit) {
          copy[col.name] = cleaned.value;
          secretsCut = true;
        }
      }
      for (const col of bytea) {
        const v = row[col.name];
        if (v === null || v === undefined) continue;
        const bytes = new Uint8Array(v as Buffer);
        const ext = extOf(row.media_type) !== "bin" ? extOf(row.media_type) : col.name === "pdf" ? "pdf" : "bin";
        const path = SIGNED_FILES.has(table) ? `${dir}/signatures/${table}-${row.id}.${ext}` : `${dir}/files/${table}/${row.id}-${col.name}.${ext}`;
        await zip.small(path, bytes);
        copy[col.name] = fileCell(path.slice(dir.length + 1), bytes);
      }
      rows.push(copy);
    }
    outRecords[table] = rows;
  }
  for (const table of records.names()) {
    const tb = S.tables.get(table)!;
    for (const k of tb.all) {
      if (NEVER.has(k.name)) note(`${table}: a link token hash column`, "a secret that never leaves the server");
      else if (!tb.cols.some((x) => x.name === k.name)) note(`${table}.${k.name}`, "the app's database login cannot read it");
    }
  }

  // Documents, as the Documents list serves them.
  const docs: Array<Record<string, unknown>> = [];
  const listed = (await documentsOfJob(c, actor, projectId)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
  for (const d of listed) {
    const opened = await openDocument(c, actor, d.id);
    if (!("file" in opened)) {
      note(`document ${d.id}`, "the app would not open it");
      continue;
    }
    const f = opened.file;
    const name = documentFileName(d.kind, d.createdAt, d.id, f.type === "application/pdf" ? "pdf" : extOf(f.type));
    const path = `${dir}/documents/${name}`;
    let entry: Entry;
    if (f.how === "bytes") entry = await zip.small(path, new Uint8Array(f.bytes));
    else {
      if ((await deps.blobs.size(f.blobKey)) !== f.byteSize) {
        note(`document ${d.id}`, "missing on the server, or not whole; a backup holds it (ops/backup/README.md)");
        continue;
      }
      entry = await zip.stream(path, deps.blobs.read(f.blobKey));
      if (entry.sha256 !== f.sha256) changed.push(`${dir}/documents/${name}`);
    }
    docs.push({ id: d.id, kind: d.kind, title: d.title, createdAt: d.createdAt, sha256: entry.sha256, bytes: entry.bytes, file: `documents/${name}` });
  }
  if (docs.length || listed.length) await zip.small(`${dir}/documents/documents.json`, stableJson({ documents: docs }));
  const crewFiles = records.rows("job_document").filter((r) => r.crew_member_id !== null && r.crew_member_id !== undefined).length;
  if (crewFiles) note("job_document files of crew members", "a crew member's own papers are not in the Documents list; their rows are in records");

  // Photos.
  const photoOut: Array<Record<string, unknown>> = [];
  const links = records.rows("inspection_photo");
  const photos = records.rows("photo").filter((p) => p.state === "synced" && p.blob_key).sort((a, b) => (String(a.captured_at) + String(a.id) < String(b.captured_at) + String(b.id) ? -1 : 1));
  const csvPhotos: Row[] = [];
  const notUploaded = records.rows("photo").filter((p) => p.state !== "synced" || !p.blob_key).length;
  if (notUploaded) note(`${notUploaded} photo(s) not yet uploaded from the phone`, "their originals are still on the phone, so only their rows are in records");
  for (const p of photos) {
    const rel = `photos/${safeSegment(String(p.stage))}/${p.id}.${extOf(p.mime)}`;
    const key = String(p.blob_key);
    if ((await deps.blobs.size(key)) !== Number(p.size_bytes)) {
      note(`photo ${p.id}`, "missing on the server, or not whole; a backup holds it (ops/backup/README.md)");
      continue;
    }
    const entry = await zip.stream(`${dir}/${rel}`, deps.blobs.read(key));
    if (entry.sha256 !== p.sha256) changed.push(`${dir}/${rel}`);
    photoOut.push({
      id: p.id,
      stage: p.stage,
      sectionId: p.section_id ?? null,
      capturedAt: p.captured_at,
      mime: p.mime,
      bytes: entry.bytes,
      sha256: entry.sha256,
      file: rel,
      inspectionLinks: links.filter((l) => l.photo_id === p.id).map((l) => ({ line: l.line ?? null, findingId: l.finding_id ?? null, hiddenConditionId: l.hidden_condition_id ?? null })),
      caption: "not recorded",
      cameraPose: "not recorded",
    });
    csvPhotos.push({ job_number: formatJobNumber(jobNumber), project_id: projectId, photo_id: p.id, stage: p.stage, section_id: p.section_id, captured_at: p.captured_at, mime: p.mime, bytes: entry.bytes, sha256: entry.sha256, file: `${dir}/${rel}` });
  }
  if (photoOut.length || photos.length) await zip.small(`${dir}/photos/photos.json`, stableJson({ photos: photoOut }));

  // Model files: the job's model file rows and its Roof Layer Studio files.
  const models: Row[] = [
    ...records.rows("job_model_file").map((m) => ({ ...m, kind: "job_model_file" })),
    ...records.rows("studio_import").filter((m) => m.blob_key).map((m) => ({ ...m, kind: "studio_import", media_type: "application/vnd.rooftec-studio+json" })),
  ];
  const used = new Set<string>();
  for (const m of models) {
    const base = typeof m.file_name === "string" && m.file_name ? safeSegment(m.file_name) : `${m.id}.${extOf(m.media_type)}`;
    const name = used.has(base) ? `${String(m.id).slice(0, 8)}-${base}` : base;
    used.add(name);
    if (!m.blob_key || (await deps.blobs.size(String(m.blob_key))) !== Number(m.byte_size)) {
      note(`${m.kind} ${m.id}`, "missing on the server, or not whole; a backup holds it (ops/backup/README.md)");
      continue;
    }
    const entry = await zip.stream(`${dir}/models/${name}`, deps.blobs.read(String(m.blob_key)));
    if (entry.sha256 !== m.sha256) changed.push(`${dir}/models/${name}`);
  }

  // The signing records with their evidence.
  const sig: Record<string, Row[]> = {};
  for (const t of SIGNATURE_TABLES) if (outRecords[t]?.length) sig[t] = outRecords[t]!;
  if (Object.keys(sig).length) await zip.small(`${dir}/signatures/signatures.json`, stableJson(sig));

  // People: id, name and role only.
  const ids = new Set(userIds);
  if (membershipIds.size) for (const r of (await c.query<{ user_id: string }>("select user_id from membership where id = any($1::uuid[])", [[...membershipIds]])).rows) ids.add(r.user_id);

  // History, and the audit rows of the job's own records.
  const h = await historyOf(c, actor, projectId);
  if (h.truncated) note("history", "only the newest 1000 rows; the audit rows below hold the rest");
  const pairs: Array<[string, string]> = [];
  for (const t of records.names()) if (S.tables.get(t)!.cols.some((k) => k.name === "id")) for (const r of records.rows(t)) pairs.push([t, String(r.id)]);
  const auditCols = ["id", "at", "actor_user_id", "action", "table_name", "record_id", "before", "after"].filter((k) => S.tables.get("audit_event")?.cols.some((x) => x.name === k));
  const auditRows = auditCols.length && pairs.length
    ? (await c.query<Row>(
        `select ${auditCols.map((k) => (k === "at" ? `to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at` : k === "id" ? "id::text as id" : `"${k}"`)).join(", ")}
           from audit_event where (table_name, record_id) in (select * from unnest($1::text[], $2::text[])) order by audit_event.id`,
        [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
      )).rows
    : [];
  for (const a of auditRows) {
    if (typeof a.actor_user_id === "string") ids.add(a.actor_user_id);
    // The audit row holds the whole row as it was: the secrets and the binary columns come out of it as they do from the records.
    const tb = S.tables.get(String(a.table_name));
    for (const side of ["before", "after"] as const) {
      const v = a[side];
      if (v && typeof v === "object") {
        const cleaned = withoutSecrets(v);
        if (cleaned.hit) secretsCut = true;
        const o = { ...(cleaned.value as Record<string, unknown>) };
        for (const k of Object.keys(o)) if (tb?.all.some((x) => x.name === k && x.udt === "bytea")) delete o[k];
        a[side] = o;
      }
    }
  }
  if (secretsCut) note("link token hashes inside audit rows and JSON cells", "secrets that never leave the server; the keys are removed, the rest of the row is kept");
  const people: Array<{ id: string; name: string; role: string; membershipIds: string[] }> = [];
  if (ids.size) {
    const named = new Map((await c.query<{ user_id: string; name: string }>("select user_id, name from company_member_names() where user_id = any($1)", [[...ids]])).rows.map((r) => [r.user_id, r.name]));
    const roles = new Map<string, string>();
    // Every membership this person has in the company (the ones the job's rows point at are among them), for the import to map them.
    const memberships = new Map<string, Set<string>>();
    for (const r of (await c.query<{ id: string; user_id: string; role: string }>("select id::text as id, user_id, role::text as role from membership where user_id = any($1) or id = any($2::uuid[]) order by created_at, id", [[...ids], [...membershipIds]])).rows) {
      if (!roles.has(r.user_id)) roles.set(r.user_id, r.role);
      memberships.set(r.user_id, (memberships.get(r.user_id) ?? new Set<string>()).add(r.id));
    }
    for (const id of [...ids].sort()) people.push({ id, name: named.get(id) ?? "not recorded", role: roles.get(id) ?? "not recorded", membershipIds: [...(memberships.get(id) ?? [])].sort() });
  }

  const contacts = records.rows("project_contact").map((pc) => ({ pc, contact: records.rows("contact").find((x) => x.id === pc.contact_id) }));
  const customerNames = [...new Set(contacts.map((x) => cellStr(x.contact?.name)).filter((x): x is string => x !== null))].sort();
  const stages = Object.fromEntries(records.rows("project_stage_status").map((s) => [String(s.stage_key), s.state]));
  const address = [property.address_line, property.city, property.state].filter((x) => typeof x === "string" && x).join(", ") || "address unknown";
  const summary = {
    address,
    city: property.city ?? null,
    state: property.state ?? null,
    jobNumber: formatJobNumber(jobNumber),
    status: project.status ?? null,
    workType: project.work_type ?? null,
    stages,
    customerNames,
    created: project.created_at ?? null,
    sample: project.sample === true,
  };
  const leftOutList = [...leftOut.values()].sort((a, b) => (a.what < b.what ? -1 : a.what > b.what ? 1 : 0));
  leftOutList.push(PRIVATE_LEFT_OUT);

  await zip.small(
    `${dir}/project.json`,
    stableJson({ format: PROJECT_FORMAT, projectId, jobNumber, sample: project.sample === true, summary, records: outRecords, columns, leftOut: leftOutList, people, history: h.history, audit: auditRows }),
  );

  // The flat tables.
  const jn = formatJobNumber(jobNumber);
  const customers = contacts.map(({ pc, contact }) => {
    const pts = records.rows("contact_point").filter((p) => p.contact_id === pc.contact_id);
    const of = (kind: string) => pts.filter((p) => p.kind === kind).map((p) => String(p.value)).join("; ");
    return { job_number: jn, project_id: projectId, contact_id: pc.contact_id, name: contact?.name, role: pc.role, is_primary: pc.is_primary, phone: of("phone"), email: of("email") };
  });
  const quotes = records.rows("estimate_version").map((v) => ({ job_number: jn, project_id: projectId, version_id: v.id, number: v.number, state: v.state, pricing_mode: v.pricing_mode, base_cents: v.base_cents, total_cents: v.total_cents, total_unknown_reason: v.total_unknown_reason, approved_at: v.approved_at, accepted_at: v.accepted_at, created_at: v.created_at }));
  const payments = records.rows("payment_event").map((e) => ({ job_number: jn, project_id: projectId, event_id: e.id, kind: e.kind, amount_cents: e.amount_cents, installment_kind: e.installment_kind, occurred_on: e.occurred_on, tender: e.tender, reference: e.reference, recorded_at: e.recorded_at }));
  return {
    projectId,
    jobNumber,
    path: dir,
    sample: project.sample === true,
    address,
    csv: {
      projects: { job_number: jn, project_id: projectId, sample: project.sample === true, address_line: property.address_line, unit: property.unit, city: property.city, state: property.state, postal_code: property.postal_code, status: project.status, work_type: project.work_type, lead_source: project.lead_source, customers: customerNames.join("; "), created_at: project.created_at },
      customers,
      quotes,
      payments,
      photos: csvPhotos,
    },
    areas: records.rows("area"),
    leftOut: leftOutList,
    changed,
  };
}

// ---------- the bundle ----------

const CSV_COLUMNS = {
  projects: ["job_number", "project_id", "sample", "address_line", "unit", "city", "state", "postal_code", "status", "work_type", "lead_source", "customers", "created_at"],
  customers: ["job_number", "project_id", "contact_id", "name", "role", "is_primary", "phone", "email"],
  quotes: ["job_number", "project_id", "version_id", "number", "state", "pricing_mode", "base_cents", "total_cents", "total_unknown_reason", "approved_at", "accepted_at", "created_at"],
  payments: ["job_number", "project_id", "event_id", "kind", "amount_cents", "installment_kind", "occurred_on", "tender", "reference", "recorded_at"],
  photos: ["job_number", "project_id", "photo_id", "stage", "section_id", "captured_at", "mime", "bytes", "sha256", "file"],
} as const;

export const README = `Rooftec project bundle (format ${BUNDLE_FORMAT})

One zip with everything Rooftec holds for the jobs it names, as the Owner or an Admin sees it. It opens without Rooftec.

Layout
  bundle.json                      Written last. The format and schema versions, the app version, the export id and time, who exported
                                   (exportedBy: user id and membership id), the company and areas, the choice made, every project, and every other file here with its size and SHA-256
                                   (changedSinceUpload names a stored file whose bytes no longer match the hash recorded when it was stored;
                                   leftOut names what is not here and why).
  projects/<job number>/project.json
                                   summary: the plain fields first. records: every row, table by table, in order (rows by id). columns: each
                                   column's database type. people: id, name, role and membershipIds (the
                                   person's membership ids in the company) only. history: as the job's History shows it.
                                   audit: the audit rows of the job's own records. leftOut: what is not here and why.
  projects/<job number>/documents/ The papers the Documents list shows, as the app serves them, and documents.json.
  projects/<job number>/signatures/ Returned signed files and signature images, and signatures.json (the signing records and their evidence).
  projects/<job number>/photos/<stage>/<id>.<ext>
                                   The originals, and photos.json (stage, section, time taken, size, SHA-256, the inspection line each is linked
                                   to). Caption and camera pose read "not recorded": the app stores neither.
  projects/<job number>/models/    The job's model files and Roof Layer Studio files.
  projects/<job number>/files/<table>/
                                   Any other binary cell.
  csv/                             projects.csv, customers.csv, quotes.csv, payments.csv, photos.csv: flat tables for any other app. A cell
                                   that begins like a spreadsheet formula starts with a single quote.

Conventions
  A binary cell in records is { "$file": "<path inside the job's folder>", "sha256": "...", "bytes": n }.
  A geography cell is EWKT text (for example SRID=4326;POINT(-113.99 46.87)). A time is ISO 8601 in UTC. A whole number that may be large
  (cents, bytes of a bigint column) is text. A value the app does not know is null, never zero.
  Columns that are secrets (link token hashes) are not in the bundle; leftOut names them. Other members' private notes, tasks and lists are not either (the exporting person's own on the job are in records).

How to load it
  Into a local Rooftec (npm run stack): bootstrap an empty company with its Owner, then run
    node server/cli.js import-bundle <this file.zip> --email <that Owner's email>
  It checks every file's SHA-256 first and refuses an unknown format or database version in plain words. It keeps the ids, times and
  history, and a second run changes nothing. Any other program can read csv/*.csv and each project.json.
`;

type Chosen = { id: string; job_number: number };

async function chooseProjects(c: pg.PoolClient, choice: BundleChoice): Promise<Chosen[]> {
  if (choice.scope !== "projects") {
    return (await c.query<Chosen>(`select id::text as id, job_number from project where deleted_at is null ${choice.scope === "sample" ? "and sample" : ""} order by job_number, id`)).rows;
  }
  const parsed = (choice.projectIds ?? []).map((ref: string) => {
    if (isUuid(ref)) return { ref, id: ref.toLowerCase(), number: null as number | null };
    const m = /^(?:P-)?(\d{1,9})$/i.exec(String(ref).trim());
    if (!m) throw new HttpError(400, "invalid", `"${ref}" is not a project id or a job number.`);
    return { ref, id: null as string | null, number: Number(m[1]) };
  });
  const rows = (
    await c.query<Chosen>("select id::text as id, job_number from project where deleted_at is null and (id = any($1::uuid[]) or job_number = any($2::int[])) order by job_number, id", [
      parsed.flatMap((p) => (p.id ? [p.id] : [])),
      parsed.flatMap((p) => (p.number !== null ? [p.number] : [])),
    ])
  ).rows;
  for (const p of parsed) if (!rows.some((r) => (p.id ? r.id === p.id : r.job_number === p.number))) throw new HttpError(404, "not_found", `No project matches ${p.ref}.`);
  return rows;
}

/** Writes the bundle for `choice` to `out` and ends it. Everything is read in one repeatable-read, read-only transaction held open while it streams. */
export async function writeBundle(deps: BundleDeps, actor: Actor, choice: BundleChoice, out: Writable, opts: BundleOptions = {}): Promise<BundleResult> {
  const now = opts.now ?? new Date();
  return withTenant(
    deps.db,
    { companyId: actor.companyId, userId: actor.userId },
    async (c) => {
      const chosen = await chooseProjects(c, choice);
      const S = await loadSchema(c);
      // Refuse before a byte is written: collect each job's rows once (one job in memory at a time) and add up every blob and binary cell its
      // folder will hold, property-level files included. The zip writer's own limit is the last word (documents rendered on request are not counted here).
      let total = 0;
      for (const p of chosen) {
        const { records } = await collectJob(c, S, p.id, actor.membershipId);
        for (const table of records.names()) {
          const bytea = S.tables.get(table)!.cols.filter((k) => k.udt === "bytea").map((k) => k.name);
          for (const row of records.rows(table)) total += bytesOfRow(table, row, bytea);
        }
        assertFits(total);
      }
      const company = (await c.query<{ name: string; time_zone: string | null }>("select name, time_zone from company limit 1")).rows[0];
      const schemaVersion = (await c.query<{ v: string | null }>("select schema_version() as v")).rows[0]?.v ?? "unknown";

      const zip = new ZipWriter(out, now, EXPORT_PART_BYTES, opts.onStart);
      try {
        const jobs: JobOut[] = [];
        for (const p of chosen) jobs.push(await writeJob(c, S, deps, actor, zip, p.id));

        const csv = { projects: [] as Row[], customers: [] as Row[], quotes: [] as Row[], payments: [] as Row[], photos: [] as Row[] };
        for (const j of jobs) {
          csv.projects.push(j.csv.projects);
          csv.customers.push(...j.csv.customers);
          csv.quotes.push(...j.csv.quotes);
          csv.payments.push(...j.csv.payments);
          csv.photos.push(...j.csv.photos);
        }
        for (const name of ["projects", "customers", "quotes", "payments", "photos"] as const) await zip.small(`csv/${name}.csv`, csvOf([...CSV_COLUMNS[name]], csv[name]));
        await zip.small("README.md", README);

        const areas = new Map<string, Row>();
        for (const j of jobs) for (const a of j.areas) areas.set(String(a.id), { id: a.id, name: a.name, state: a.state, time_zone: a.time_zone });
        const manifest = {
          format: BUNDLE_FORMAT,
          schemaVersion,
          appVersion: opts.appVersion ?? appVersion(),
          exportId: randomUUID(),
          exportedAt: now.toISOString(),
          // Who exported: the load maps this person to whoever loads the bundle (an added field of rooftec-bundle/1; older bundles do not have it).
          exportedBy: { userId: actor.userId, membershipId: actor.membershipId },
          company: { name: company?.name ?? null, time_zone: company?.time_zone ?? null },
          areas: sortedRows([...areas.values()]),
          choice: { scope: choice.scope, ...(choice.projectIds ? { projects: choice.projectIds } : {}) },
          projects: jobs.map((j) => ({ jobNumber: formatJobNumber(j.jobNumber), projectId: j.projectId, address: j.address, sample: j.sample, path: j.path })),
          files: manifestFiles(zip.entries),
          changedSinceUpload: jobs.flatMap((j) => j.changed).sort(),
          leftOut: [
            { what: PRIVATE_LEFT_OUT.what, why: PRIVATE_LEFT_OUT.why },
            ...jobs.flatMap((j) => j.leftOut.filter((l) => l !== PRIVATE_LEFT_OUT).map((l) => ({ what: `${formatJobNumber(j.jobNumber)}: ${l.what}`, why: l.why }))),
          ],
        };
        await zip.small("bundle.json", stableJson(manifest));
        await zip.end();
        return { projects: jobs.length, files: zip.entries.length, bytes: zip.written };
      } catch (error) {
        zip.abort();
        throw error;
      }
    },
    { snapshot: true },
  );
}

/** The export's own audit row, written after the stream in its own transaction (an export is audited as the company's export is). */
export async function recordBundleExport(db: RequestPool, actor: Actor, choice: BundleChoice, result: BundleResult): Promise<void> {
  await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
    await c.query(
      `insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after)
       values (app_company_id(), app_user_id(), 'export', 'export', $1, $2)`,
      [randomUUID(), JSON.stringify({ bundle: true, scope: choice.scope, projects: result.projects, files: result.files })],
    );
  });
}
