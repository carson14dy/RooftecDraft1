import { createHash, randomBytes, randomUUID } from "node:crypto";
import { closeSync, createReadStream, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

import { Unzip, UnzipInflate, UnzipPassThrough } from "fflate";
import type pg from "pg";

import type { BlobStore } from "./blob";
import { photoKey } from "./blob/shared";
import { BUNDLE_FORMAT, CHILDREN, NEVER_TABLE, PROJECT_FORMAT } from "./bundle-export";
import { NEVER } from "./project-export";
import { GRANDCHILD_TABLES } from "./project-history";

/**
 * Loading a project bundle (docs/briefs/sample7-export-bundle.md, part 2): `node server/cli.js import-bundle <file.zip> --email <owner>`.
 *
 * It restores rows as a restore does, not by replaying each service: the ids, times and audit rows stay as the bundle has them, because a replay
 * would make new hashes, times and audit rows. All of it is ONE transaction as the database owner:
 *   - the zip is untrusted input. It is streamed into a fresh temporary folder (never held whole), and every file is checked against bundle.json
 *     (format, schema version, size, SHA-256, safe names, nothing extra) before the database is touched. Table and column names reach SQL only after
 *     they are found in this database's own catalog, and always quoted;
 *   - every refusal comes before the first write and says why in plain words;
 *   - on the loaded tables the user triggers are switched off (an insert trigger would renumber jobs, write new audit rows, refuse rows that arrive
 *     already synced or accepted) and every foreign key is made deferrable and deferred, so rows go in in any order and ALL foreign keys are checked at
 *     once at the end. Check constraints and unique indexes stay on. Triggers and keys are put back before the commit; any failure rolls back
 *     everything, DDL included (PostgreSQL's DDL is transactional);
 *   - the stored files go through the blob store's own whole-file put, and the row keeps the key the store returns. Those puts are outside the
 *     transaction's reach: a failure removes the files this run added (a file that was already there is left alone).
 * The login must be a superuser or have BYPASSRLS (the tables the load writes force row-level security); a login with neither is refused, as the
 * restore tools do.
 */

// ---------- plain-words refusals ----------

/** A refusal: nothing was written. The message is shown to the person as it is. */
export class BundleRefusal extends Error {}

export const refuseFormat = (format: unknown): string => `This file is not a Rooftec project bundle this version can read (format ${typeof format === "string" && format ? format : "none"}).`;
export const refuseSchema = (bundle: unknown, local: unknown): string => `The bundle was made by a Rooftec at database version ${String(bundle)}; this one is at ${String(local)}. Update the older one (npm run db:migrate after pulling) and export again.`;
export const REFUSE_NOT_EMPTY = "This company already has jobs that are not in the bundle. Import into an empty company (bootstrap a new one).";
export const REFUSE_PARTIAL = "Some of this bundle's jobs are already in this company and some are not. Nothing was changed; import into an empty company.";
export const ALREADY_LOADED = "Already loaded: nothing changed.";
export const refuseOtherCompany = (table: string): string => `Rows of ${table} with the same ids as this bundle's already exist under another company in this database (for example a sample job added here earlier). Remove the other copy first.`;
export const refuseFiles = (problems: string[]): string => `The bundle's files do not match its bundle.json: ${listNames(problems)}.`;
export const refuseOtherCompanyValue = (where: string, token: string): string => `The bundle names another company of this database (${token}) in ${where}. A bundle only ever holds its own company; nothing was changed.`;
export const refuseNames = (what: string): string => `The bundle names ${what}, which this database does not have or never takes from a bundle. Nothing was changed.`;

/** The first few names, then a count of the rest. */
export function listNames(names: string[], cap = 8): string {
  const shown = names.slice(0, cap).join(", ");
  return names.length > cap ? `${shown} and ${names.length - cap} more` : shown;
}

// ---------- pure helpers (tests/unit/bundle-import.test.ts) ----------

/** A zip entry name that may be written under the temporary folder: relative, forward slashes, no `.` or `..` segment, no drive, no control character. */
export function isSafeEntryPath(name: string): boolean {
  if (!name || name.length > 500) return false;
  if (name.startsWith("/") || name.includes("\\") || /^[A-Za-z]:/.test(name) || name.includes("\0")) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(name)) return false;
  const parts = name.split("/");
  return parts.every((p) => p !== "" && p !== "." && p !== "..");
}

/** `value` with every string that is a key of `map` replaced by its value, at any depth (objects, arrays). Exact match only; the input is not changed. */
export function remapDeep(value: unknown, map: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((x) => remapDeep(x, map));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, remapDeep(v, map)]));
  return value;
}

/** Rows bootstrap (and the company's insert triggers) already made, matched by what names them rather than by id. */
export const NATURAL_KEYS: Readonly<Record<string, string>> = { area: "name", stage_definition: "key", company_lead_source: "key", team: "name" };

/** Bundle row id -> the target's row id, for the rows whose natural key the target already has. */
export function matchNaturalKeys(table: string, bundleRows: Array<Record<string, unknown>>, targetRows: Array<{ id: string; key: string }>): Map<string, string> {
  const col = NATURAL_KEYS[table];
  const out = new Map<string, string>();
  if (!col) return out;
  const byKey = new Map(targetRows.map((r) => [r.key, r.id]));
  for (const r of bundleRows) {
    const hit = typeof r[col] === "string" ? byKey.get(r[col] as string) : undefined;
    if (hit !== undefined && typeof r.id === "string") out.set(r.id, hit);
  }
  return out;
}

export interface Person {
  id: string;
  name: string;
  role: string;
  membershipIds: string[];
}

/** The same person across jobs: ids and membership ids merged, sorted. */
export function mergePeople(lists: Person[][]): Person[] {
  const by = new Map<string, Person>();
  for (const p of lists.flat()) {
    const have = by.get(p.id);
    if (!have) by.set(p.id, { ...p, membershipIds: [...new Set(p.membershipIds)].sort() });
    else have.membershipIds = [...new Set([...have.membershipIds, ...p.membershipIds])].sort();
  }
  return [...by.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Which exported person becomes the importing Owner. A bundle with `exportedBy` names the exporter. For an older one that does not, in order: the one Owner/Admin whose own private notes, tasks
 * or lists are in the bundle (those are only ever the exporter's); the only Owner/Admin; else the Owner/Admin with the lowest id (a deterministic guess,
 * and the summary says so). Null when nobody exported is an Owner/Admin.
 */
export function pickSourceOwner(
  people: Person[],
  privateMembershipIds: ReadonlySet<string>,
  exportedBy: { userId: string; membershipId: string } | null = null,
): { person: Person; rule: "named by the bundle" | "own notes" | "only owner" | "lowest id" } | null {
  // A bundle that names its exporter (exportedBy) settles it: that person, or nobody when they touched no row of the bundle. Never a guess then,
  // because a guess could map a different Owner to the importer.
  if (exportedBy) {
    const named = people.find((p) => p.id === exportedBy.userId);
    if (!named) return null;
    // The name is trusted only when the bundle's own people agree with it: an Owner/Admin who holds the membership it gives. Otherwise a crafted exportedBy
    // could make any person, or any membership, become the importing Owner.
    if (named.role !== "owner_admin" || !named.membershipIds.includes(exportedBy.membershipId)) {
      throw new BundleRefusal(`The bundle names its exporter wrongly: ${named.name} is not an Owner or Admin holding the membership it gives. Nothing was changed.`);
    }
    return { person: named, rule: "named by the bundle" };
  }
  const owners = people.filter((p) => p.role === "owner_admin");
  if (!owners.length) return null;
  const writers = owners.filter((p) => p.membershipIds.some((m) => privateMembershipIds.has(m)));
  if (writers.length === 1) return { person: writers[0]!, rule: "own notes" };
  if (owners.length === 1) return { person: owners[0]!, rule: "only owner" };
  return { person: [...owners].sort((a, b) => (a.id < b.id ? -1 : 1))[0]!, rule: "lowest id" };
}

/** A uuid written any way Postgres accepts (any case, with or without hyphens), as one comparable key. */
export const uuidKey = (s: string): string => s.toLowerCase().replace(/-/g, "");
const UUID_TOKEN = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi;

/**
 * The first company id (a uuidKey in `companies`) that appears in `value`: any string at any depth (objects, arrays), as a whole or inside longer
 * text, in any case and with or without hyphens. Null when none does. A `$file` cell is skipped (it names a file of the zip, not a value).
 */
export function namesCompany(value: unknown, companies: ReadonlySet<string>): string | null {
  if (typeof value === "string") {
    for (const m of value.matchAll(UUID_TOKEN)) if (companies.has(uuidKey(m[0]))) return m[0];
    // Postgres also takes a hyphen after any group of four digits, and braces: drop both, lower-case, and look for each company's 32 digits.
    const flat = value.toLowerCase().replace(/[-{}]/g, "");
    for (const c of companies) if (c.length === 32 && flat.includes(c)) return `${c.slice(0, 8)}-${c.slice(8, 12)}-${c.slice(12, 16)}-${c.slice(16, 20)}-${c.slice(20)}`;
    return null;
  }
  if (Array.isArray(value)) {
    for (const x of value) {
      const hit = namesCompany(x, companies);
      if (hit) return hit;
    }
    return null;
  }
  if (value !== null && typeof value === "object") {
    if ("$file" in (value as object)) return null;
    for (const [k, x] of Object.entries(value as Record<string, unknown>)) {
      const hit = namesCompany(k, companies) ?? namesCompany(x, companies);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * `value` with the source company's id replaced by the target's wherever it is written inside a string or an object key (in any case, bare, or with a hyphen after any
 * group of four digits), e.g. `companies/<id>/...` in an audit or evidence payload. A source that is not a uuid is left alone (remapDeep still maps exact matches).
 */
export function embedCompany(value: unknown, source: string, target: string): unknown {
  const k = uuidKey(source);
  if (!/^[0-9a-f]{32}$/.test(k) || k === uuidKey(target)) return value;
  const re = new RegExp(k.match(/.{4}/g)!.join("-?"), "gi");
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(re, target);
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === "object") {
      if ("$file" in (v as object)) return v;
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([kk, x]) => [walk(kk) as string, walk(x)]));
    }
    return v;
  };
  return walk(value);
}

/** The address a person with no sign-in gets: not a real mailbox (.invalid), stable from their id. */
export const placeholderEmail = (userId: string): string => `imported-${createHash("sha256").update(userId).digest("hex").slice(0, 16)}@rooftec.invalid`;

/** The area a stored key sits under (`companies/<c>/areas/<a>/photos/...`), or null for the older shape. */
export function areaOfKey(key: string): string | null {
  const m = /^companies\/[0-9a-f-]{36}\/areas\/([0-9a-f-]{36})\//i.exec(key);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * The tables an export can write (server/bundle-export.ts collectJob): the project and its property; every table with a project_id, property_id or
 * building_id column; the grandchild tables; the child tables of the exporter's CHILDREN rules; then every table an allowed table points at by a foreign
 * key, again and again. Never a table NEVER_TABLE names. A bundle that carries rows of any other table is not an export of this app.
 */
export function exportableTables(
  columns: ReadonlyMap<string, readonly string[]>,
  fks: ReadonlyArray<{ t: string; rt: string }>,
  never: (t: string) => boolean = NEVER_TABLE,
  grandchildren: readonly string[] = GRANDCHILD_TABLES,
  children: ReadonlyArray<{ child: string }> = CHILDREN,
): Set<string> {
  const allowed = new Set<string>();
  const queue: string[] = [];
  const take = (t: string) => {
    if (!columns.has(t) || never(t) || allowed.has(t)) return;
    allowed.add(t);
    queue.push(t);
  };
  take("project");
  take("property");
  for (const [t, cols] of columns) if (cols.some((c) => c === "project_id" || c === "property_id" || c === "building_id")) take(t);
  for (const t of grandchildren) take(t);
  for (const c of children) take(c.child);
  while (queue.length) {
    const t = queue.pop()!;
    for (const f of fks) if (f.t === t) take(f.rt);
  }
  return allowed;
}

/** A whole number a bundle gives for an identity column (an audit id, a sequence number), or a plain refusal naming the column. */
export function wholeNumber(v: unknown, what: string): bigint {
  if ((typeof v === "string" && /^-?\d{1,19}$/.test(v)) || (typeof v === "number" && Number.isSafeInteger(v))) return BigInt(v);
  throw new BundleRefusal(refuseNames(`a value in ${what} that is not a whole number (${JSON.stringify(v)?.slice(0, 40)})`));
}

const sha256Of = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const SHA = /^[0-9a-f]{64}$/;

// ---------- the zip, streamed into a folder ----------

export interface Unpacked {
  /** name -> what was written */
  entries: Map<string, { bytes: number; sha256: string }>;
  /** names refused while unpacking (unsafe, or twice) */
  problems: string[];
}

/** The most one bundle may unpack to: what one zip holds (no ZIP64), and so what an export can write. */
export const UNPACK_LIMIT = 4_294_967_295;

/**
 * Streams `zipPath` into `dir` with fflate's streaming Unzip: one chunk at a time, each file hashed as it is written, never the whole zip in memory.
 * An entry with an unsafe name, or one that comes twice, is not written and is named in `problems`. Sizes in a streamed zip may be absent from the
 * headers, so the running total is capped by `limit`.
 */
export async function unpackZip(zipPath: string, dir: string, limit = UNPACK_LIMIT): Promise<Unpacked> {
  const entries = new Map<string, { bytes: number; sha256: string }>();
  const problems: string[] = [];
  const seen = new Set<string>();
  const open = new Set<number>();
  let failure: BundleRefusal | null = null;
  let started = 0;
  let total = 0;
  const root = resolve(dir);

  const un = new Unzip();
  un.register(UnzipInflate);
  un.register(UnzipPassThrough);
  un.onfile = (f) => {
    if (failure) return;
    const name = f.name;
    if (name.endsWith("/")) return; // a folder entry: nothing to write
    if (!isSafeEntryPath(name)) {
      problems.push(`${JSON.stringify(name)} (unsafe name)`);
      return;
    }
    if (seen.has(name)) {
      problems.push(`${name} (twice in the zip)`);
      return;
    }
    seen.add(name);
    if (seen.size > 200_000) {
      failure = new BundleRefusal("The bundle holds more than 200000 files.");
      return;
    }
    const target = resolve(root, ...name.split("/"));
    if (!target.startsWith(root + sep)) {
      problems.push(`${name} (outside the folder)`);
      return;
    }
    let fd: number;
    try {
      mkdirSync(dirname(target), { recursive: true });
      fd = openSync(target, "wx");
    } catch {
      problems.push(`${name} (cannot be unpacked: its name clashes with another file)`);
      return;
    }
    open.add(fd);
    started += 1;
    const hash = createHash("sha256");
    let bytes = 0;
    f.ondata = (err, data, final) => {
      if (failure) return;
      if (err) {
        failure = new BundleRefusal(`The zip cannot be read: ${err.message}`);
        return;
      }
      total += data.length;
      bytes += data.length;
      if (total > limit) {
        failure = new BundleRefusal("The bundle unpacks to more than 4 GB, which no export makes. Nothing was changed.");
        return;
      }
      hash.update(data);
      let off = 0;
      while (off < data.length) off += writeSync(fd, data, off);
      if (final) {
        closeSync(fd);
        open.delete(fd);
        entries.set(name, { bytes, sha256: hash.digest("hex") });
        started -= 1;
      }
    };
    f.start();
  };

  try {
    for await (const chunk of createReadStream(zipPath)) {
      un.push(chunk as Uint8Array);
      if (failure) break;
    }
    if (!failure) un.push(new Uint8Array(0), true);
  } catch (error) {
    failure ??= new BundleRefusal(`The zip cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    for (const fd of open) {
      try {
        closeSync(fd);
      } catch {
        /* already closed */
      }
    }
  }
  if (failure) throw failure;
  if (started > 0) throw new BundleRefusal("The zip is cut short (a file in it does not end). Nothing was changed.");
  return { entries, problems };
}

// ---------- the manifest and the files, checked ----------

export interface Manifest {
  format: string;
  schemaVersion: string;
  exportId: string;
  exportedBy?: { userId: string; membershipId: string };
  files: Array<{ path: string; bytes: number; sha256: string }>;
  projects: Array<{ jobNumber: string; projectId: string; path: string; sample: boolean; address?: string }>;
}

/** bundle.json from the unpacked folder, with the format and shape checked. Throws the refusal when it is not a bundle this version reads. */
export function readManifest(dir: string, unpacked: Unpacked): Manifest {
  if (!unpacked.entries.has("bundle.json")) throw new BundleRefusal(refuseFormat(unpacked.entries.size === 0 ? "not a zip, or empty" : "none"));
  let m: unknown;
  try {
    m = JSON.parse(readFileSync(join(dir, "bundle.json"), "utf8"));
  } catch {
    throw new BundleRefusal(refuseFormat("bundle.json is not JSON"));
  }
  const o = (m ?? {}) as Record<string, unknown>;
  if (o.format !== BUNDLE_FORMAT) throw new BundleRefusal(refuseFormat(o.format));
  if (typeof o.schemaVersion !== "string") throw new BundleRefusal(refuseFormat(`${BUNDLE_FORMAT} without a schema version`));
  if (!Array.isArray(o.files) || !Array.isArray(o.projects)) throw new BundleRefusal(refuseFormat(`${BUNDLE_FORMAT} without its file and project lists`));
  if (o.exportedBy !== undefined) {
    const e = o.exportedBy as Record<string, unknown> | null;
    if (e === null || typeof e !== "object" || Array.isArray(e) || typeof e.userId !== "string" || !e.userId || typeof e.membershipId !== "string" || !e.membershipId) {
      throw new BundleRefusal(refuseFormat(`${BUNDLE_FORMAT} with a malformed exportedBy`));
    }
  }
  return o as unknown as Manifest;
}

/** What is wrong between bundle.json and the unpacked files: unsafe or double names, a listed file missing or changed, a file nobody listed. */
export function checkFiles(manifest: Manifest, unpacked: Unpacked): string[] {
  const problems = [...unpacked.problems];
  const listed = new Set<string>();
  for (const f of manifest.files) {
    const path = typeof f?.path === "string" ? f.path : "";
    if (!isSafeEntryPath(path)) {
      problems.push(`${JSON.stringify(path)} (unsafe name in bundle.json)`);
      continue;
    }
    listed.add(path);
    const got = unpacked.entries.get(path);
    if (!got) problems.push(`${path} (missing)`);
    else if (got.sha256 !== f.sha256 || got.bytes !== f.bytes) problems.push(`${path} (changed: its SHA-256 or size differs from bundle.json)`);
  }
  for (const name of unpacked.entries.keys()) if (name !== "bundle.json" && !listed.has(name)) problems.push(`${name} (not in bundle.json)`);
  for (const p of manifest.projects) {
    if (typeof p?.projectId !== "string" || !isSafeEntryPath(String(p.path)) || !listed.has(`${p.path}/project.json`)) problems.push(`${JSON.stringify(p?.path)} (a project without its project.json)`);
  }
  return [...new Set(problems)];
}

// ---------- reading the projects ----------

type Row = Record<string, unknown>;
interface ProjectFile {
  path: string;
  projectId: string;
  sample: boolean;
  records: Record<string, Row[]>;
  people: Person[];
  audit: Row[];
  leftOut: Array<{ what: string; why: string }>;
}

function readProject(dir: string, entry: Manifest["projects"][number]): ProjectFile {
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(readFileSync(join(dir, entry.path, "project.json"), "utf8")) as Record<string, unknown>;
  } catch {
    throw new BundleRefusal(refuseFiles([`${entry.path}/project.json (not JSON)`]));
  }
  if (p.format !== PROJECT_FORMAT) throw new BundleRefusal(refuseFormat(`${String(p.format)} in ${entry.path}/project.json`));
  if (p.projectId !== entry.projectId) throw new BundleRefusal(refuseFiles([`${entry.path}/project.json (names another project than bundle.json does)`]));
  const records = p.records;
  if (records === null || typeof records !== "object" || Array.isArray(records)) throw new BundleRefusal(refuseFormat(`${PROJECT_FORMAT} without records`));
  for (const [t, rows] of Object.entries(records)) if (!Array.isArray(rows) || rows.some((r) => r === null || typeof r !== "object" || Array.isArray(r))) throw new BundleRefusal(refuseNames(`rows of ${t} that are not objects`));
  return {
    path: entry.path,
    projectId: entry.projectId,
    sample: entry.sample === true,
    records: records as Record<string, Row[]>,
    people: Array.isArray(p.people) ? (p.people as Person[]).map((x) => ({ id: String(x.id), name: String(x.name ?? "not recorded"), role: String(x.role ?? "not recorded"), membershipIds: Array.isArray(x.membershipIds) ? x.membershipIds.map(String) : [] })) : [],
    audit: Array.isArray(p.audit) ? (p.audit as Row[]) : [],
    leftOut: Array.isArray(p.leftOut) ? (p.leftOut as Array<{ what: string; why: string }>) : [],
  };
}

// ---------- the database's shape ----------

interface Col {
  name: string;
  udt: string;
  notNull: boolean;
  hasDefault: boolean;
  generated: boolean;
  identity: boolean;
}
type Catalog = Map<string, Col[]>;

async function loadCatalog(c: pg.PoolClient): Promise<Catalog> {
  const r = await c.query<{ t: string; col: string; udt: string; nn: boolean; hasdef: boolean; gen: string; ident: string }>(
    `select c.relname as t, a.attname as col, ty.typname as udt, a.attnotnull as nn, a.atthasdef as hasdef, a.attgenerated::text as gen, a.attidentity::text as ident
       from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_type ty on ty.oid = a.atttypid
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
      order by c.relname, a.attnum`,
  );
  const out: Catalog = new Map();
  for (const x of r.rows) {
    const list = out.get(x.t) ?? [];
    list.push({ name: x.col, udt: x.udt, notNull: x.nn, hasDefault: x.hasdef, generated: x.gen !== "", identity: x.ident !== "" });
    out.set(x.t, list);
  }
  return out;
}

const q = (name: string): string => `"${name.replace(/"/g, '""')}"`;
const keyOf = (r: Row): string => (r.id !== undefined && r.id !== null ? String(r.id) : JSON.stringify(r));
const byKey = (a: Row, b: Row): number => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0);

// ---------- the load ----------

export interface ImportTarget {
  companyId: string;
  userId: string;
  membershipId: string;
  name: string;
  email: string;
}
export interface ImportDeps {
  blobs: BlobStore;
  now?: Date;
  /** Test seam: runs after every row is in and checked, before the commit. A throw rolls everything back. */
  beforeCommit?: () => Promise<void>;
  /** Test seam: runs after the zip is unpacked and checked, before the database is touched. */
  afterUnpack?: (dir: string) => Promise<void>;
}
export interface ImportSummary {
  alreadyLoaded: boolean;
  exportId: string;
  projects: string[];
  rows: Record<string, number>;
  rowTotal: number;
  files: number;
  binaryCells: number;
  people: { id: string; name: string; asImporter: boolean; created: boolean }[];
  skippedAudit: number;
  renumbered: string[];
  deadLinks: string[];
  unrestoredFiles: string[];
  leftOut: string[];
  question: string | null;
}

/** The lines the CLI prints. */
export function summaryLines(s: ImportSummary): string[] {
  if (s.alreadyLoaded) return [ALREADY_LOADED];
  const lines = [`Loaded ${s.projects.length} project${s.projects.length === 1 ? "" : "s"} (${s.projects.join(", ")}): ${s.rowTotal} rows, ${s.files} stored files, ${s.binaryCells} binary cells.`];
  lines.push(`Rows by table: ${Object.entries(s.rows).sort().map(([t, n]) => `${t} ${n}`).join(", ")}`);
  if (s.skippedAudit) lines.push(`Audit rows left out: ${s.skippedAudit} (they describe rows this company already had; those keep their own history).`);
  if (s.renumbered.length) lines.push(`Renumbered, order kept (the bundle's own numbers are never kept): ${s.renumbered.join(", ")}.`);
  for (const d of s.deadLinks) lines.push(`Dead link: ${d}`);
  for (const f of s.unrestoredFiles) lines.push(`File not in the bundle: ${f}`);
  if (s.leftOut.length) lines.push(`Left out of the bundle by the export: ${s.leftOut.join("; ")}`);
  if (s.question) lines.push(`Open question for Carson: ${s.question}`);
  return lines;
}

const BATCH_ROWS = 500;
const BATCH_BYTES = 8_000_000;

interface Plan {
  /** table -> the rows to insert, each ready as a JSON object for jsonb_populate_recordset */
  tables: Map<string, Row[]>;
  cols: Map<string, string[]>;
  renumber: Set<string>;
}

/** Loads the bundle at `zipPath` into the company of `target`. Throws BundleRefusal (nothing written) or the failure that rolled everything back. */
export async function importBundle(owner: pg.Pool, zipPath: string, target: ImportTarget, deps: ImportDeps): Promise<ImportSummary> {
  const now = deps.now ?? new Date();
  const dir = mkdtempSync(join(tmpdir(), "rooftec-import-"));
  const createdBlobs: string[] = [];
  try {
    const unpacked = await unpackZip(zipPath, dir);
    const manifest = readManifest(dir, unpacked);
    const client = await owner.connect();
    try {
      // The login first: the tables the load writes force row-level security, so a login with neither superuser nor BYPASSRLS cannot load a bundle.
      const login = (await client.query<{ ok: boolean }>("select (rolsuper or rolbypassrls) as ok from pg_roles where rolname = current_user")).rows[0];
      if (!login?.ok) throw new BundleRefusal("The database login (DATABASE_URL) must be a superuser or have BYPASSRLS to load a bundle, as the restore tools need. Nothing was changed.");
      // The schema version next: a bundle from another version is refused before anything else is looked at.
      const local = (await client.query<{ v: string | null }>("select schema_version() as v")).rows[0]?.v ?? "unknown";
      if (manifest.schemaVersion !== local) throw new BundleRefusal(refuseSchema(manifest.schemaVersion, local));
      const bad = checkFiles(manifest, unpacked);
      if (bad.length) throw new BundleRefusal(refuseFiles(bad));
      await deps.afterUnpack?.(dir);
      const projects = manifest.projects.map((p) => readProject(dir, p));
      return await load(client, dir, manifest, unpacked, projects, target, deps, now, createdBlobs);
    } finally {
      client.release();
    }
  } catch (error) {
    // The files this run added to the blob store go; a file that was already there was never in the list.
    for (const key of createdBlobs) await deps.blobs.delete(key).catch(() => undefined);
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function load(client: pg.PoolClient, dir: string, manifest: Manifest, unpacked: Unpacked, projects: ProjectFile[], target: ImportTarget, deps: ImportDeps, now: Date, createdBlobs: string[]): Promise<ImportSummary> {
  const exportId = typeof manifest.exportId === "string" ? manifest.exportId : "unknown";
  const summary: ImportSummary = { alreadyLoaded: false, exportId, projects: manifest.projects.map((p) => String(p.jobNumber)), rows: {}, rowTotal: 0, files: 0, binaryCells: 0, people: [], skippedAudit: 0, renumbered: [], deadLinks: [], unrestoredFiles: [], leftOut: [], question: null };
  const catalog = await loadCatalog(client);
  const fkPairs = (
    await client.query<{ t: string; rt: string }>(
      `select distinct c.relname as t, r.relname as rt from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class r on r.oid = k.confrelid
        where k.contype = 'f' and k.connamespace = 'public'::regnamespace`,
    )
  ).rows;
  const allowedTables = exportableTables(new Map([...catalog].map(([t, cols]) => [t, cols.map((x) => x.name)])), fkPairs);

  // ---- names: every table and column must be in this database, and none may be one a bundle never carries ----
  const merged = new Map<string, Map<string, Row>>();
  const unknownTables: string[] = [];
  const unknownColumns: string[] = [];
  const neverColumns: string[] = [];
  for (const p of projects) {
    for (const [t, rows] of Object.entries(p.records)) {
      const cols = catalog.get(t);
      if (!cols || !allowedTables.has(t)) {
        unknownTables.push(t);
        continue;
      }
      const names = new Set(cols.map((x) => x.name));
      const into = merged.get(t) ?? new Map<string, Row>();
      merged.set(t, into);
      for (const r of rows) {
        for (const k of Object.keys(r)) {
          if (!names.has(k)) unknownColumns.push(`${t}.${k}`);
          else if (NEVER.has(k)) neverColumns.push(`${t}.${k}`);
        }
        if (!into.has(keyOf(r))) into.set(keyOf(r), r);
      }
    }
  }
  if (unknownTables.length) throw new BundleRefusal(refuseNames(`the table${new Set(unknownTables).size === 1 ? "" : "s"} ${listNames([...new Set(unknownTables)].sort())}`));
  if (unknownColumns.length) throw new BundleRefusal(refuseNames(`the column${new Set(unknownColumns).size === 1 ? "" : "s"} ${listNames([...new Set(unknownColumns)].sort())}`));
  // A link's token hash is never exported; one in a bundle would make a live link whose token the bundle's author knows.
  if (neverColumns.length) throw new BundleRefusal(refuseNames(`the secret column${new Set(neverColumns).size === 1 ? "" : "s"} ${listNames([...new Set(neverColumns)].sort())}`));
  const projectRows = projects.map((p) => p.records.project?.find((r) => r.id === p.projectId));
  if (projectRows.some((r) => !r)) throw new BundleRefusal(refuseFiles(["a project.json without its own project row"]));
  const sourceCompanies = new Set(projectRows.map((r) => String(r!.company_id)));
  if (sourceCompanies.size > 1) throw new BundleRefusal("The bundle's projects come from more than one company. Nothing was changed.");
  const sourceCompany = [...sourceCompanies][0] ?? target.companyId;

  const auditAll = new Map<string, Row>();
  for (const p of projects) for (const a of p.audit) if (a && typeof a === "object") auditAll.set(String(a.id), a);

  await client.query("begin");
  try {
    await client.query("set local lock_timeout = '20s'");
    // One import at a time on this database.
    await client.query("select pg_advisory_xact_lock(hashtextextended('rooftec-import-bundle', 0))");

    // ---- the target company: empty, or already holding exactly this bundle ----
    const ids = projects.map((p) => p.projectId);
    const there = (await client.query<{ id: string; company_id: string }>("select id::text as id, company_id::text as company_id from project where id = any($1::uuid[])", [ids])).rows;
    if (there.some((r) => r.company_id !== target.companyId)) throw new BundleRefusal(refuseOtherCompany("project"));
    if (there.length === ids.length && ids.length > 0) {
      await client.query("rollback");
      return { ...summary, alreadyLoaded: true };
    }
    if (there.length > 0) throw new BundleRefusal(REFUSE_PARTIAL);
    const held = Number((await client.query<{ n: string }>("select count(*) as n from project where company_id = $1", [target.companyId])).rows[0]!.n);
    if (held > 0) throw new BundleRefusal(REFUSE_NOT_EMPTY);

    // ---- what to load, and into which tables ----
    const loaded = new Set<string>([...merged.keys(), "audit_event", "auth_user", "membership"]);
    const loadedList = [...loaded].sort();
    const stray = (
      await client.query<{ t: string; tg: string; st: string }>(
        `select c.relname as t, g.tgname as tg, g.tgenabled::text as st from pg_trigger g join pg_class c on c.oid = g.tgrelid
          where not g.tgisinternal and g.tgenabled <> 'O' and c.relnamespace = 'public'::regnamespace and c.relname = any($1::text[])`,
        [loadedList],
      )
    ).rows;
    if (stray.length) throw new BundleRefusal(`A trigger on ${listNames(stray.map((s) => `${s.t}.${s.tg}`))} is switched off or set to a replica mode in this database; the load would switch it on. Nothing was changed.`);

    // ---- the remap: company, rows bootstrap made, people ----
    const remap = new Map<string, string>();
    if (sourceCompany !== target.companyId) remap.set(sourceCompany, target.companyId);
    const matchedSourceRows = new Map<string, Set<string>>(); // table -> bundle ids of rows the target already has
    for (const [t, key] of Object.entries(NATURAL_KEYS)) {
      const rows = [...(merged.get(t)?.values() ?? [])];
      if (!rows.length) continue;
      const have = (await client.query<{ id: string; k: string }>(`select id::text as id, ${q(key)}::text as k from ${q(t)} where company_id = $1`, [target.companyId])).rows;
      const hit = matchNaturalKeys(t, rows, have.map((h) => ({ id: h.id, key: h.k })));
      matchedSourceRows.set(t, new Set(hit.keys()));
      for (const [src, tgt] of hit) if (src !== tgt) remap.set(src, tgt);
    }

    const people = mergePeople(projects.map((p) => p.people));
    const privateMemberships = new Set<string>();
    for (const t of ["tool_note", "tool_task", "tool_list"]) for (const r of merged.get(t)?.values() ?? []) if (typeof r.membership_id === "string") privateMemberships.add(r.membership_id);
    const sourceOwner = pickSourceOwner(people, privateMemberships, manifest.exportedBy ? { userId: manifest.exportedBy.userId, membershipId: manifest.exportedBy.membershipId } : null);
    const newUsers: Row[] = [];
    const newMemberships: Row[] = [];
    const roles = new Set(((await client.query<{ r: string[] }>("select enum_range(null::member_role)::text[] as r")).rows[0]?.r) ?? []);
    for (const person of people) {
      const asImporter = sourceOwner?.person.id === person.id && person.id !== target.userId;
      if (asImporter) {
        remap.set(person.id, target.userId);
        for (const m of person.membershipIds) remap.set(m, target.membershipId);
        if (manifest.exportedBy) remap.set(manifest.exportedBy.membershipId, target.membershipId);
        summary.people.push({ id: person.id, name: person.name, asImporter: true, created: false });
        continue;
      }
      const haveUser = (await client.query("select 1 from auth_user where id = $1", [person.id])).rows.length > 0;
      if (!haveUser) newUsers.push({ id: person.id, name: person.name, email: placeholderEmail(person.id), emailVerified: false });
      if (!person.membershipIds.length) {
        summary.people.push({ id: person.id, name: person.name, asImporter: false, created: !haveUser });
        continue;
      }
      const live = (await client.query<{ id: string }>("select id::text as id from membership where company_id = $1 and user_id = $2 order by created_at, id limit 1", [target.companyId, person.id])).rows[0];
      if (live) {
        for (const m of person.membershipIds) if (m !== live.id) remap.set(m, live.id);
      } else {
        const first = person.membershipIds[0]!;
        const taken = (await client.query("select 1 from membership where id = $1::uuid", [first])).rows.length > 0;
        const id = taken ? randomUUID() : first;
        for (const m of person.membershipIds) if (m !== id) remap.set(m, id);
        newMemberships.push({ id, company_id: target.companyId, user_id: person.id, role: roles.has(person.role) ? person.role : "crew", revoked_at: now.toISOString(), is_owner: false });
      }
      summary.people.push({ id: person.id, name: person.name, asImporter: false, created: !haveUser });
    }
    if (sourceOwner && summary.people.some((p) => p.asImporter)) {
      const via = { "named by the bundle": "the bundle names them as the person who exported it", "own notes": "their own private notes are in the bundle", "only owner": "they are the only Owner/Admin in it", "lowest id": "more than one Owner/Admin is in it and this older bundle does not say who exported, so the one with the lowest id was taken" }[sourceOwner.rule];
      summary.question = `the person "${sourceOwner.person.name}" in the bundle (${via}) was matched to ${target.email}, who is importing, so what they owned or approved shows under this login. Every other person became a name-only member with no password who cannot sign in. Is that the right way to treat the exporting Owner?`;
    }

    // ---- rows that cannot go in as they are: ids already used elsewhere ----
    for (const t of loaded) {
      const cols = catalog.get(t)!;
      if (!cols.some((x) => x.name === "company_id") || !cols.some((x) => x.name === "id")) continue;
      const mine = [...(merged.get(t)?.values() ?? [])].filter((r) => !matchedSourceRows.get(t)?.has(String(r.id))).map((r) => remapDeep(r.id, remap)).filter((x): x is string => typeof x === "string");
      if (!mine.length) continue;
      const clash = await client.query(`select 1 from ${q(t)} where id::text = any($1::text[]) and company_id <> $2 limit 1`, [mine, target.companyId]);
      if (clash.rows.length) throw new BundleRefusal(refuseOtherCompany(t));
    }

    // Every column that points at a company is forced to the target (company_id on every company table, sample_company_id on the shared building tables), and
    // no other value may name another company of this database: a bundle only ever holds its own company.
    const companyCols = new Map<string, Set<string>>();
    for (const r of (
      await client.query<{ t: string; col: string }>(
        `select c.relname as t, a.attname as col from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
          where k.contype = 'f' and k.confrelid = 'public.company'::regclass and k.connamespace = 'public'::regnamespace and cardinality(k.conkey) = 1`,
      )
    ).rows) companyCols.set(r.t, (companyCols.get(r.t) ?? new Set()).add(r.col));
    // The bundle's own source company is not "another company": a bundle made in company A and loaded into company B of one database (A's copy removed) is fine.
    const otherCompanies = new Set((await client.query<{ id: string }>("select id::text as id from company where id <> $1", [target.companyId])).rows.map((r) => uuidKey(r.id)));
    otherCompanies.delete(uuidKey(sourceCompany));

    // ---- the rows themselves, made ready (this also puts the files in the blob store) ----
    const plan = await prepare(client, dir, unpacked, projects, merged, catalog, remap, matchedSourceRows, target, deps, summary, createdBlobs, auditAll, companyCols, otherCompanies, sourceCompany);

    // ---- switch the guards off, load, check every key at once, put everything back ----
    for (const t of loadedList) await client.query(`alter table ${q(t)} disable trigger user`);
    const fks = (
      await client.query<{ t: string; name: string }>(
        `select c.relname as t, k.conname as name from pg_constraint k join pg_class c on c.oid = k.conrelid
          where k.contype = 'f' and not k.condeferrable and c.relnamespace = 'public'::regnamespace and c.relname = any($1::text[]) order by 1, 2`,
        [loadedList],
      )
    ).rows;
    for (const f of fks) await client.query(`alter table ${q(f.t)} alter constraint ${q(f.name)} deferrable initially deferred`);
    await client.query("set constraints all deferred");

    let added = 0;
    const insertRows = async (table: string, rows: Row[], cols: string[], global: boolean): Promise<number> => {
      if (!rows.length) return 0;
      let done = 0;
      const colList = cols.map(q).join(", ");
      const sel = cols.map((c) => `r.${q(c)}`).join(", ");
      const sql = `insert into ${q(table)} (${colList}) overriding system value select ${sel} from jsonb_populate_recordset(null::${q(table)}, $1::jsonb) with ordinality as r order by r.ordinality on conflict do nothing`;
      for (let i = 0; i < rows.length; ) {
        const batch: Row[] = [];
        let size = 0;
        while (i < rows.length && batch.length < BATCH_ROWS && size < BATCH_BYTES) {
          const row = rows[i++]!;
          batch.push(row);
          size += JSON.stringify(row).length;
        }
        done += (await client.query(sql, [JSON.stringify(batch)])).rowCount ?? 0;
      }
      if (!global && done !== rows.length) throw new BundleRefusal(`${rows.length - done} row${rows.length - done === 1 ? "" : "s"} of ${table} could not be loaded: a row with the same id or the same unique value is already in this database. Nothing was changed.`);
      return done;
    };

    // People first (they are rows too, with no triggers to name them), then the job's tables.
    const userCols = ["id", "name", "email", "emailVerified"];
    const added0 = await insertRows("auth_user", newUsers, userCols, false);
    const memCols = ["id", "company_id", "user_id", "role", "revoked_at", "is_owner"];
    const added1 = await insertRows("membership", newMemberships, memCols, false);
    added += added0 + added1;
    if (added0) summary.rows.auth_user = added0;
    if (added1) summary.rows.membership = added1;
    // A renumbered table (audit_event among them) takes its new numbers from its identity sequence. A number stored past the sequence (an insert that
    // overrode it, as an earlier load or a hand fix can) would collide with one the sequence hands out: move each sequence past the table's highest
    // number first. Numbers are only ever skipped, never reused.
    for (const t of [...plan.tables.keys()].filter((x) => plan.renumber.has(x) || x === "audit_event").sort()) {
      for (const col of catalog.get(t)!.filter((c) => c.identity)) {
        await client.query(`select setval(s, greatest(coalesce((select max(${q(col.name)}) from ${q(t)}), 0), nextval(s))) from (select pg_get_serial_sequence($1, $2) as s) x where s is not null`, [`public.${t}`, col.name]);
      }
    }
    for (const t of [...plan.tables.keys()].sort()) {
      const rows = plan.tables.get(t)!;
      const global = !catalog.get(t)!.some((x) => x.name === "company_id");
      const n = await insertRows(t, rows, plan.cols.get(t)!, global);
      if (n) summary.rows[t] = n;
      summary.rowTotal += n;
      added += n;
    }
    summary.rowTotal += added0 + added1;

    const real = projectRows.filter((r) => r!.sample !== true).map((r) => Number(r!.job_number));
    if (real.length) {
      await client.query(
        `insert into job_counter as c (company_id, last_number) values ($1, $2) on conflict (company_id) do update set last_number = greatest(c.last_number, excluded.last_number), updated_at = now()`,
        [target.companyId, Math.max(1001, ...real)],
      );
    }

    await client.query("set constraints all immediate");
    for (const f of fks) await client.query(`alter table ${q(f.t)} alter constraint ${q(f.name)} not deferrable`);
    // The one audit row for the import itself, only when something was added. After every key is checked, so a refused load uses up no number.
    if (added > 0) {
      await client.query(
        `insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after) values ($1, $2, 'import', 'bundle', $3, $4::jsonb)`,
        [target.companyId, target.userId, exportId, JSON.stringify({ projects: summary.projects, rows: summary.rowTotal, files: summary.files })],
      );
    }

    for (const t of loadedList) await client.query(`alter table ${q(t)} enable trigger user`);
    const left = (
      await client.query<{ n: string }>(
        `select (select count(*) from pg_trigger g join pg_class tc on tc.oid = g.tgrelid where g.tgenabled = 'D' and not g.tgisinternal and tc.relnamespace = 'public'::regnamespace and tc.relname = any($1::text[]))
              + (select count(*) from pg_constraint k join pg_class c on c.oid = k.conrelid where k.contype = 'f' and k.condeferrable and c.relnamespace = 'public'::regnamespace and c.relname = any($1::text[])) as n`,
        [loadedList],
      )
    ).rows[0]!.n;
    if (Number(left) > 0) throw new Error("A trigger or key was not put back after the load; rolled back.");
    await deps.beforeCommit?.();
    // The sequences go past what came in. Last, because setval is the one thing a rollback does not undo.
    for (const t of loadedList) {
      for (const col of catalog.get(t)!.filter((x) => x.identity)) {
        const max = (await client.query<{ m: string | null }>(`select max(${q(col.name)})::text as m from ${q(t)}`)).rows[0]!.m;
        if (max === null) continue;
        const seq = (await client.query<{ s: string | null }>("select pg_get_serial_sequence($1, $2) as s", [q(t), col.name])).rows[0]!.s;
        if (!seq) continue;
        const cur = (await client.query<{ last_value: string; is_called: boolean }>(`select last_value::text, is_called from ${seq}`)).rows[0]!;
        const floor = cur.is_called ? BigInt(cur.last_value) : 0n;
        const want = BigInt(max) > floor ? BigInt(max) : floor;
        if (want > 0n && (want !== floor || !cur.is_called)) await client.query("select setval($1::regclass, $2::bigint, true)", [seq, want.toString()]);
      }
    }
    await client.query("commit");
    return summary;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    if (error instanceof BundleRefusal) throw error;
    const e = error as { code?: string; message?: string; table?: string; constraint?: string; detail?: string };
    if (e.code === "23503") throw new Error(`A row points at a row that is not in the bundle or this database (${e.constraint ?? "a foreign key"}${e.detail ? `: ${e.detail}` : ""}). Nothing was changed.`);
    if (typeof e.code === "string" && e.code.startsWith("23")) throw new Error(`The bundle's rows were refused by the database (${e.message}${e.detail ? `; ${e.detail}` : ""}). Nothing was changed.`);
    if (e.code === "55P03") throw new Error("The database is busy with the app; stop the app (npm run stack:down, then start only the database) and try again. Nothing was changed.");
    throw error;
  }
}

// ---------- rows made ready ----------

async function prepare(
  client: pg.PoolClient,
  dir: string,
  unpacked: Unpacked,
  projects: ProjectFile[],
  merged: Map<string, Map<string, Row>>,
  catalog: Catalog,
  remap: Map<string, string>,
  matched: Map<string, Set<string>>,
  target: ImportTarget,
  deps: ImportDeps,
  summary: ImportSummary,
  createdBlobs: string[],
  auditAll: Map<string, Row>,
  companyCols: ReadonlyMap<string, ReadonlySet<string>>,
  otherCompanies: ReadonlySet<string>,
  sourceCompany: string,
): Promise<Plan> {
  const plan: Plan = { tables: new Map(), cols: new Map(), renumber: new Set() };
  const stored = new Map<string, string>(); // sha256 -> the key the store returned
  const leftOut = new Set<string>();
  for (const p of projects) for (const l of p.leftOut) if (l && typeof l.what === "string") leftOut.add(l.what);
  summary.leftOut = [...leftOut].filter((w) => !/^other members' private/.test(w)).sort();

  // Each project's files by SHA-256, for the rows that name a stored original.
  const bySha = new Map<string, Map<string, { path: string; bytes: number }>>();
  for (const p of projects) {
    const m = new Map<string, { path: string; bytes: number }>();
    for (const [name, e] of [...unpacked.entries].sort((a, b) => (a[0] < b[0] ? -1 : 1))) if (name.startsWith(`${p.path}/`) && !m.has(e.sha256)) m.set(e.sha256, { path: name, bytes: e.bytes });
    bySha.set(p.path, m);
  }
  const owner = new Map<string, ProjectFile>(); // "table:key" -> the first project that holds the row, for its files
  for (const p of projects) for (const [t, rows] of Object.entries(p.records)) for (const r of rows) if (!owner.has(`${t}:${keyOf(r)}`)) owner.set(`${t}:${keyOf(r)}`, p);

  for (const [table, rowsByKey] of [...merged].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const cols = catalog.get(table)!;
    const insertable = cols.filter((c) => !c.generated);
    const rows = [...rowsByKey.values()].sort(byKey).filter((r) => !matched.get(table)?.has(String(r.id)));
    if (!rows.length) continue;
    const present = new Set<string>();
    for (const r of rows) for (const k of Object.keys(r)) present.add(k);

    // Identity numbers (seq) the bundle brings are never kept: the database gives new ones, in the order the bundle's numbers had. A kept number could
    // meet one this database hands out later (the sequence is only moved past what came in at the very end), and a number only orders rows.
    const identity = insertable.filter((c) => c.identity && present.has(c.name));
    const renumber = identity.length > 0;
    if (renumber) {
      for (const c of identity) for (const r of rows) if (r[c.name] !== null && r[c.name] !== undefined) wholeNumber(r[c.name], `${table}.${c.name}`);
      summary.renumbered.push(`${table}.${identity.map((c) => c.name).join(", ")}`);
      // New numbers are given in insert order, so the rows go in in the order of the numbers they had.
      const first = identity[0]!.name;
      const num = (r: Row): bigint => wholeNumber(r[first] ?? 0, `${table}.${first}`);
      rows.sort((x, y) => (num(x) < num(y) ? -1 : num(x) > num(y) ? 1 : byKey(x, y)));
    }
    const use = insertable.filter((c) => present.has(c.name) && !(renumber && c.identity));
    // A required column the export left out: a link's token hash gets a hash of random bytes (the link is dead); any other is a refusal.
    const filled: Col[] = [];
    for (const c of insertable) {
      if (present.has(c.name) || !c.notNull || c.hasDefault) continue;
      if (NEVER.has(c.name)) filled.push(c);
      else throw new BundleRefusal(`The bundle leaves out ${table}.${c.name}, which this database requires, so ${table} cannot be loaded. Nothing was changed.`);
    }
    if (filled.length) summary.deadLinks.push(`${table}: ${filled.map((c) => c.name).join(", ")} was left out of the bundle, so ${rows.length} link${rows.length === 1 ? "" : "s"} got a random hash and can never be opened`);

    const out: Row[] = [];
    for (const src of rows) {
      const row: Row = {};
      const project = owner.get(`${table}:${keyOf(src)}`)!;
      for (const c of use) {
        let v = src[c.name];
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "$file" in (v as object)) {
          if (c.udt !== "bytea") throw new BundleRefusal(refuseNames(`a file in ${table}.${c.name}, which is not a binary column`));
          v = "\\x" + (await readCell(dir, unpacked, project, v as Row)).toString("hex");
          summary.binaryCells += 1;
        } else if (c.udt === "bytea" && v !== null && v !== undefined) {
          throw new BundleRefusal(refuseNames(`a binary value in ${table}.${c.name} that is not a file of the bundle`));
        }
        if (c.name === "company_id") row[c.name] = target.companyId;
        else if (companyCols.get(table)?.has(c.name)) row[c.name] = v === null || v === undefined ? v : target.companyId;
        else {
          row[c.name] = embedCompany(remapDeep(v, remap), sourceCompany, target.companyId);
          // The stored key is dropped below (and never kept), so it is not read here.
          const other = c.name === "blob_key" ? null : namesCompany(row[c.name], otherCompanies);
          if (other) throw new BundleRefusal(refuseOtherCompanyValue(`${table}.${c.name}`, other));
        }
      }
      for (const c of filled) row[c.name] = sha256Of(randomBytes(32));
      const blobCol = use.find((c) => c.name === "blob_key");
      if (blobCol) await restoreBlob(table, src, row, project, bySha, remap, target, deps, summary, stored, createdBlobs, dir, blobCol.notNull);
      out.push(row);
    }
    plan.tables.set(table, out);
    plan.cols.set(table, [...use.map((c) => c.name), ...filled.map((c) => c.name)]);
    if (renumber) plan.renumber.add(table);
  }

  // The audit rows the job's records carry, as they were (everything but the id: the database gives new ids, in the order the bundle's ids had),
  // minus those about rows the target already had.
  const auditCols = catalog.get("audit_event")!;
  const skipped = (a: Row) => matched.get(String(a.table_name))?.has(String(a.record_id)) === true;
  const auditNo = (a: Row): bigint => wholeNumber(a.id, "audit_event.id");
  const auditRows = [...auditAll.values()].sort((a, b) => (auditNo(a) < auditNo(b) ? -1 : auditNo(a) > auditNo(b) ? 1 : 0)).filter((a) => !skipped(a));
  summary.skippedAudit = auditAll.size - auditRows.length;
  if (auditRows.length) {
    const allowed = new Set(auditCols.filter((c) => !c.generated).map((c) => c.name));
    for (const a of auditRows) for (const k of Object.keys(a)) if (!allowed.has(k)) throw new BundleRefusal(refuseNames(`the column audit_event.${k}`));
    summary.renumbered.push("audit_event.id");
    const names = ["company_id", "at", "actor_user_id", "action", "table_name", "record_id", "before", "after"];
    plan.tables.set(
      "audit_event",
      auditRows.map((a) => {
        const row: Row = { company_id: target.companyId };
        for (const k of names) {
          if (k === "company_id" || !(k in a)) continue;
          row[k] = embedCompany(remapDeep(a[k], remap), sourceCompany, target.companyId);
          const other = namesCompany(row[k], otherCompanies);
          if (other) throw new BundleRefusal(refuseOtherCompanyValue(`audit_event.${k}`, other));
        }
        return row;
      }),
    );
    plan.cols.set("audit_event", names.filter((k) => k === "company_id" || auditRows.some((a) => k in a)));
  }
  return plan;
}

/** The bytes of one `$file` cell: inside the row's own project folder, listed in bundle.json, and the size and SHA-256 the cell says. */
async function readCell(dir: string, unpacked: Unpacked, project: ProjectFile, cell: Row): Promise<Buffer> {
  const rel = String(cell.$file);
  const path = `${project.path}/${rel}`;
  if (!isSafeEntryPath(rel) || !unpacked.entries.has(path)) throw new BundleRefusal(refuseFiles([`${path} (a binary cell points at a file that is not in the bundle)`]));
  const e = unpacked.entries.get(path)!;
  if (e.sha256 !== cell.sha256 || e.bytes !== cell.bytes) throw new BundleRefusal(refuseFiles([`${path} (differs from what its row says)`]));
  return readFileSync(join(dir, path));
}

/** Stores the original a row names through the blob store, and points the row at the key the store returns. */
export async function restoreBlob(table: string, src: Row, row: Row, project: ProjectFile, bySha: Map<string, Map<string, { path: string; bytes: number }>>, remap: Map<string, string>, target: ImportTarget, deps: ImportDeps, summary: ImportSummary, stored: Map<string, string>, createdBlobs: string[], dir: string, required: boolean): Promise<void> {
  const oldKey = typeof src.blob_key === "string" ? src.blob_key : null;
  // The key in the bundle's JSON is never kept: it could name another company's object, and this install's store would serve it.
  row.blob_key = null;
  if (oldKey === null) return;
  const sha = typeof src.sha256 === "string" && SHA.test(src.sha256) ? src.sha256 : null;
  const file = sha ? bySha.get(project.path)?.get(sha) : undefined;
  if (!sha || !file) {
    // The bytes are not in the bundle (a crew member's own paper, a photo still on the phone): the old key names nothing here.
    if (required) throw new BundleRefusal(`The bundle does not hold the stored file of ${table} ${String(src.id)}${sha ? ` (SHA-256 ${sha})` : ""} in ${project.path}, and that row cannot exist without it. Nothing was changed.`);
    summary.unrestoredFiles.push(`${table} ${String(src.id)}`);
    return;
  }
  let key = stored.get(sha);
  if (!key) {
    const area = areaOfKey(oldKey);
    const areaId = area ? (remap.get(area) ?? area) : null;
    const bytes = readFileSync(join(dir, file.path));
    // The store's key is content-addressed (photoKey), so a file already under it is found, not added; only an added file is removed on a failure.
    const existed = (await deps.blobs.size(photoKey(target.companyId, sha, areaId))) !== null;
    key = await deps.blobs.put(target.companyId, sha, bytes, areaId);
    if (!existed) createdBlobs.push(key);
    stored.set(sha, key);
    summary.files += 1;
  }
  row.blob_key = key;
}
