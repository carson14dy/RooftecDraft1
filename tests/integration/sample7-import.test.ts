import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { unzipSync, zipSync } from "fflate";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { exportBundleCommand, importBundleCommand, summaryLines } from "../../server/app";
import { insertArea } from "../../server/areas";
import { localDiskStore } from "../../server/blob";
import { setSampleHouseDir } from "../../server/sample-job";
import { importBundle } from "../../server/bundle-import";
import { createWorld, freshDatabase, hasDatabase, runtimeOn, type World } from "./helpers";
import { syntheticFull } from "./quote-helpers";

// Sample 7, part 2 (docs/briefs/sample7-export-bundle.md): loading a project bundle. World A adds the sample job and exports the sample bundle. World B is a
// SECOND database (the kept ids collide in one database, by design) with its own company and Owner, and the bundle is loaded there through the command.

const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] as [number, number, number, number] };
const V1 = readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url));
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
type Files = Record<string, Uint8Array>;
const text = (f: Files, p: string) => Buffer.from(f[p]!).toString("utf8");
const json = (f: Files, p: string) => JSON.parse(text(f, p));

describe.skipIf(!hasDatabase)("sample 7 part 2: loading a project bundle", () => {
  let a: World;
  let b: World;
  let rtA: Awaited<ReturnType<typeof runtimeOn>>;
  let rtB: Awaited<ReturnType<typeof runtimeOn>>;
  let work: string;
  let zipA: string;
  let original: Files;
  let manifest: { exportId: string; leftOut: unknown; projects: Array<{ projectId: string; path: string; jobNumber: string }>; files: Array<{ path: string; bytes: number; sha256: string }> };
  let blobsB: ReturnType<typeof localDiskStore>;
  let areaOfB: string;
  const qa = async (sql: string, params: unknown[] = []) => (await a.pool.query(sql, params)).rows;
  const qb = async (sql: string, params: unknown[] = []) => (await b.pool.query(sql, params)).rows;

  /** Every table's row count. */
  const counts = async (pool: pg.Pool): Promise<Record<string, number>> => {
    const names = (await pool.query("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")).rows.map((r) => r.table_name as string).filter((n) => n !== "auth_session");
    const out: Record<string, number> = {};
    for (const n of names) out[n] = Number((await pool.query(`select count(*) as n from "${n}"`)).rows[0].n);
    return out;
  };
  const blobFiles = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort() : []);
  /** No trigger left switched off, no foreign key left deferrable. */
  const guardsBack = async (pool: pg.Pool) => {
    expect((await pool.query("select count(*)::int as n from pg_trigger where tgenabled = 'D'")).rows[0].n).toBe(0);
    expect((await pool.query("select count(*)::int as n from pg_constraint where contype = 'f' and condeferrable and connamespace = 'public'::regnamespace")).rows[0].n).toBe(0);
  };
  /** A variant of the original bundle, written to a file: `edit` changes the files; bundle.json is kept in step (sizes and hashes) unless asked not to. */
  const variant = (name: string, edit: (f: Files, m: Record<string, any>) => void, keepManifest = false): string => {
    const f: Files = { ...original };
    const m = JSON.parse(text(f, "bundle.json"));
    edit(f, m);
    if (!keepManifest) {
      for (const e of m.files) {
        if (f[e.path]) {
          e.bytes = f[e.path]!.length;
          e.sha256 = sha(f[e.path]!);
        }
      }
    }
    if ("bundle.json" in f) f["bundle.json"] = Buffer.from(JSON.stringify(m));
    const path = join(work, name);
    writeFileSync(path, zipSync(f, { level: 0 }));
    return path;
  };
  const owner = () => b.ownerA.email;
  const load = (file: string, who = owner(), seams?: Parameters<typeof importBundleCommand>[1] extends infer D ? (D extends { seams?: infer S } ? S : never) : never) => importBundleCommand({ email: who, file }, { owner: b.pool, blobs: blobsB, seams });

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "rooftec-import-test-"));
    const house = join(work, "house");
    mkdirSync(join(house, "renders"), { recursive: true });
    writeFileSync(join(house, "synthetic.rooftec.json"), V1);
    writeFileSync(join(house, "renders", "front.png"), png());
    writeFileSync(join(house, "renders", "manifest.json"), JSON.stringify({ photos: [{ phase: "after", stage: "finished_cleanup", shot: "front", group: "side:front", description: "d", file: "renders/front.png", captureDay: 2 }] }));
    a = await createWorld({ engineSettings: syntheticFull("import-a") });
    rtA = await runtimeOn(a, { engineSettings: syntheticFull("import-a"), ownerPool: a.pool });
    // The job's audit lines get numbers well above what a freshly made company holds (a real source database is far past a new install). The load never keeps an audit number, whatever it is;
    // the cases where numbers overlap the target's are their own tests, below.
    await a.pool.query("select setval('audit_event_id_seq', 1000)");
    expect((await rtA.request(a.ownerA, "POST", "/api/areas", MISSOULA)).status).toBe(201);
    setSampleHouseDir(house);
    try {
      const added = await rtA.request(a.ownerA, "POST", "/api/sample-job");
      expect(added.status, JSON.stringify(added.body)).toBe(201);
    } finally {
      setSampleHouseDir(null);
    }
    // The Owner's own notes (they come with the bundle), and a second member who touched the job (a person with no sign-in after the load).
    const job = (await qa("select p.id from project p join property pr on pr.id = p.property_id where p.sample and pr.address_line = '107 Sample Ct'"))[0].id as string;
    const list = (await qa("insert into tool_list (company_id, membership_id, name) values ($1, $2, 'owner list') returning id", [a.companyA, a.ownerA.membershipId]))[0].id as string;
    await qa("insert into tool_task (company_id, membership_id, list_id, project_id, title) values ($1, $2, $3, $4, 'owner task')", [a.companyA, a.ownerA.membershipId, list, job]);
    await qa("insert into tool_note (company_id, membership_id, project_id, title, body) values ($1, $2, $3, 'owner note', 'owner body')", [a.companyA, a.ownerA.membershipId, job]);
    const { rows: stages } = await a.pool.query("select id from project_stage_status where project_id = $1 limit 1", [job]);
    // An audit line by the second member (the audit trigger names only the signed-in actor, so the setup writes the line with it switched off).
    const c = await a.pool.connect();
    try {
      await c.query("begin");
      await c.query("alter table audit_event disable trigger user");
      await c.query("insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after) values ($1, $2, 'update', 'project_stage_status', $3, '{\"by\":\"estimator\"}')", [a.companyA, a.estimatorA.userId, stages[0].id]);
      await c.query("alter table audit_event enable trigger user");
      await c.query("commit");
    } finally {
      c.release();
    }
    zipA = join(work, "a.zip");
    await exportBundleCommand({ email: a.ownerA.email, out: zipA, sampleOnly: true }, { owner: a.pool, runtime: a.runtime, blobs: localDiskStore(a.blobDir) });
    original = unzipSync(new Uint8Array(readFileSync(zipA)));
    manifest = json(original, "bundle.json");
    // The export must be whole for the load to be whole: no stored file missing on the server.
    expect(JSON.stringify(manifest.leftOut)).not.toContain("missing on the server");

    b = await createWorld({ engineSettings: syntheticFull("import-b") });
    rtB = await runtimeOn(b, { engineSettings: syntheticFull("import-b"), ownerPool: b.pool });
    blobsB = localDiskStore(b.blobDir);
    // The target already has an area of the same name (what bootstrap --area makes): the bundle's area is matched by name, not duplicated.
    const client = await b.pool.connect();
    try {
      areaOfB = await insertArea(client, b.companyA, MISSOULA, true);
    } finally {
      client.release();
    }
  }, 300_000);
  afterAll(async () => {
    setSampleHouseDir(null);
    await rtA?.close();
    await rtB?.close();
    await a?.close();
    await b?.close();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it("refuses what it cannot read, in plain words, before writing anything", async () => {
    const before = await counts(b.pool);
    const blobs = blobFiles(b.blobDir);
    const none = join(work, "not-a-zip.zip");
    writeFileSync(none, "this is not a zip file");
    await expect(load(none)).rejects.toThrow(/^This file is not a Rooftec project bundle this version can read \(format .*\)\.$/);
    await expect(load(variant("fmt.zip", (_f, m) => void (m.format = "rooftec-bundle/2")))).rejects.toThrow("This file is not a Rooftec project bundle this version can read (format rooftec-bundle/2).");
    await expect(load(variant("nomanifest.zip", (f) => void delete f["bundle.json"], true))).rejects.toThrow(/not a Rooftec project bundle this version can read \(format none\)/);
    const local = (await qb("select schema_version() as v"))[0].v as string;
    await expect(load(variant("schema.zip", (_f, m) => void (m.schemaVersion = "0001")))).rejects.toThrow(`The bundle was made by a Rooftec at database version 0001; this one is at ${local}. Update the older one (npm run db:migrate after pulling) and export again.`);
    // A changed photo, a missing file, an extra file, and unsafe names: each is named.
    const photo = manifest.files.find((f) => /\/photos\/.*\.(png|jpg)$/.test(f.path))!.path;
    await expect(load(variant("tamper.zip", (f) => void (f[photo] = Buffer.concat([Buffer.from(f[photo]!), Buffer.from("x")])), true))).rejects.toThrow(new RegExp(`${photo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(changed`));
    await expect(load(variant("missing.zip", (f) => void delete f[photo], true))).rejects.toThrow(new RegExp(`${photo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(missing`));
    await expect(load(variant("extra.zip", (f) => void (f["projects/extra.txt"] = Buffer.from("x")), true))).rejects.toThrow(/projects\/extra\.txt \(not in bundle\.json\)/);
    const escape = join(work, "..", "rooftec-import-escape.txt");
    await expect(load(variant("dotdot.zip", (f) => void (f["../rooftec-import-escape.txt"] = Buffer.from("x")), true))).rejects.toThrow(/\.\.\/rooftec-import-escape\.txt.*unsafe name/);
    expect(existsSync(escape)).toBe(false);
    await expect(load(variant("abs.zip", (f) => void (f["/tmp/rooftec-import-abs.txt"] = Buffer.from("x")), true))).rejects.toThrow(/unsafe name/);
    await expect(load(variant("bslash.zip", (f) => void (f["a\\b.txt"] = Buffer.from("x")), true))).rejects.toThrow(/a\\\\b\.txt.*unsafe name/);
    // Names the database does not know, or never takes from a bundle (the files are re-hashed so only the names are wrong).
    const dir = manifest.projects[0]!.path;
    const edit = (fn: (p: any) => void) => (f: Files) => {
      const p = json(f, `${dir}/project.json`);
      fn(p);
      f[`${dir}/project.json`] = Buffer.from(JSON.stringify(p));
    };
    await expect(load(variant("tbl.zip", edit((p) => void (p.records.no_such_table = [{ id: "x" }]))))).rejects.toThrow(/names the table no_such_table/);
    await expect(load(variant("auth.zip", edit((p) => void (p.records.auth_user = [{ id: "x" }]))))).rejects.toThrow(/names the table auth_user/);
    await expect(load(variant("memb.zip", edit((p) => void (p.records.membership = [{ id: "x" }]))))).rejects.toThrow(/names the table membership/);
    await expect(load(variant("col.zip", edit((p) => void (p.records.project[0].no_such_column = 1))))).rejects.toThrow(/names the column project\.no_such_column/);
    await expect(load(variant("sql.zip", edit((p) => void (p.records['project"; drop table project; --'] = [{ id: "x" }]))))).rejects.toThrow(/names the table/);
    // Tables no export writes (nothing a job points to by a foreign key): refused by name, even though the database has them.
    await expect(load(variant("roleperm.zip", edit((p) => void (p.records.role_permission = [{ role: "crew", permission: "everything" }]))))).rejects.toThrow(/names the table role_permission/);
    await expect(load(variant("backup.zip", edit((p) => void (p.records.backup_run = [{ id: "1" }]))))).rejects.toThrow(/names the table backup_run/);
    // A link's token hash is never in an export: a bundle that carries one would make a live link whose token its author knows.
    await expect(
      load(variant("token.zip", edit((p) => void (p.records.signed_link = [{ id: "00000000-0000-4000-8000-0000000000bb", token_sha256: "a".repeat(64) }])))),
    ).rejects.toThrow(/names the secret column signed_link\.token_sha256/);
    // A row that needs a stored file the bundle does not hold is refused, naming the row, and its key (here another company's) is never kept.
    const foreignKey = "companies/00000000-0000-4000-8000-0000000000cc/photos/ab/abcdef";
    await expect(
      load(
        variant(
          "foreign-key.zip",
          edit((p) => {
            const project = p.records.project[0];
            const owner = p.people[0].id as string; // a person the bundle names (the first sample job may have no photos)
            (p.records.job_document ??= []).push({ id: "00000000-0000-4000-8000-0000000000dd", company_id: project.company_id, project_id: project.id, kind: "other", blob_key: foreignKey, sha256: "e".repeat(64), media_type: "application/pdf", byte_size: 10, idempotency_key: "crafted-document-1", request_sha256: "f".repeat(64), created_by: owner, created_xact: 1 });
          }),
        ),
      ),
    ).rejects.toThrow(/does not hold the stored file of job_document 00000000-0000-4000-8000-0000000000dd .*Nothing was changed/);
    // An audit number that is not a number is a plain refusal, not a parser error.
    await expect(load(variant("auditid.zip", edit((p) => void (p.audit[0].id = "not-a-number"))))).rejects.toThrow(/a value in audit_event\.id that is not a whole number/);
    // A person who is not an Owner or Admin, and one with no account.
    await expect(load(zipA, b.estimatorA.email)).rejects.toThrow(/not an Owner or Admin/);
    await expect(load(zipA, "nobody@nowhere.test")).rejects.toThrow(/No account/);
    // Nothing was written: not a row, not a stored file, no switched-off trigger.
    expect(await counts(b.pool)).toEqual(before);
    expect(blobFiles(b.blobDir)).toEqual(blobs);
    await guardsBack(b.pool);
  }, 300_000);

  it("refuses a company that already has other jobs, and ids that exist under another company", async () => {
    // Another company in the SAME database as the bundle was made in: the sample ids exist there, under company A.
    await expect(importBundleCommand({ email: a.ownerB.email, file: zipA }, { owner: a.pool, blobs: localDiskStore(a.blobDir) })).rejects.toThrow(/Rows of project with the same ids as this bundle's already exist under another company in this database.*Remove the other copy first\./);
    // A company with a job of its own.
    await b.pool.query("update area set is_default = is_default where id = $1", [areaOfB]);
    const own = await rtB.request(b.ownerB, "POST", "/api/areas", MISSOULA);
    expect(own.status).toBe(201);
    const made = await rtB.request(b.ownerB, "POST", "/api/projects", { idempotencyKey: "import-own-1", workType: "replacement", leadSource: "phone_call", nextAction: "Measure", nextActionDue: "2026-11-12", property: { addressLine: "1 Own Rd", city: "Missoula", state: "MT", lat: 46.87, lng: -113.99 } });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const before = await counts(b.pool);
    await expect(load(zipA, b.ownerB.email)).rejects.toThrow("This company already has jobs that are not in the bundle. Import into an empty company (bootstrap a new one).");
    expect(await counts(b.pool)).toEqual(before);
    await guardsBack(b.pool);
  }, 120_000);

  it("rolls back everything, files included, when the load fails half way, and leaves the guards on", async () => {
    const before = await counts(b.pool);
    const blobs = blobFiles(b.blobDir);
    await expect(load(zipA, owner(), { beforeCommit: async () => void (await Promise.reject(new Error("forced failure after the last row"))) })).rejects.toThrow("forced failure after the last row");
    expect(await counts(b.pool)).toEqual(before);
    expect(blobFiles(b.blobDir)).toEqual(blobs);
    await guardsBack(b.pool);
    // A foreign key the bundle breaks is caught at the end, and rolls back all the rest.
    const dir = manifest.projects[0]!.path;
    const broken = variant("fk.zip", (f) => {
      const p = json(f, `${dir}/project.json`);
      const link = p.records.inspection_photo?.[0] ?? p.records.estimate_version_measurement?.[0] ?? p.records.project_contact[0];
      const col = Object.keys(link).find((k) => k.endsWith("_id") && k !== "company_id" && k !== "project_id" && typeof link[k] === "string" && /^[0-9a-f-]{36}$/.test(link[k]))!;
      link[col] = "00000000-0000-4000-8000-0000000000aa";
      f[`${dir}/project.json`] = Buffer.from(JSON.stringify(p));
    });
    await expect(load(broken)).rejects.toThrow(/points at a row that is not in the bundle or this database/);
    expect(await counts(b.pool)).toEqual(before);
    expect(blobFiles(b.blobDir)).toEqual(blobs);
    // (A refused load may leave a gap in the audit numbers: the database hands them out as the rows go in, and a rollback does not take them back.)
    await guardsBack(b.pool);
  }, 300_000);

  let loaded: Awaited<ReturnType<typeof load>>;
  let afterLoad: Record<string, number>;

  it("loads the bundle into the empty company: the counts, the files and the guards", async () => {
    const before = await counts(b.pool);
    loaded = await load(zipA);
    afterLoad = await counts(b.pool);
    expect(loaded.alreadyLoaded).toBe(false);
    expect(loaded.projects).toEqual(manifest.projects.map((p) => p.jobNumber));
    // Every project, and for every table the rows the bundle holds (de-duplicated across jobs), less the rows the target already had.
    const projects = (await qb("select id::text as id, company_id::text as company_id, sample from project where company_id = $1 order by job_number", [b.companyA])).map((r) => r);
    expect(projects.map((p) => p.id)).toEqual(manifest.projects.map((p) => p.projectId));
    for (const p of projects) {
      expect(p.company_id).toBe(b.companyA);
      expect(p.sample).toBe(true);
    }
    const wanted = new Map<string, Set<string>>();
    for (const p of manifest.projects) {
      const rec = json(original, `${p.path}/project.json`).records as Record<string, Array<{ id?: string }>>;
      for (const [t, rows] of Object.entries(rec)) {
        const set = wanted.get(t) ?? new Set<string>();
        wanted.set(t, set);
        for (const r of rows) set.add(r.id ?? JSON.stringify(r));
      }
    }
    for (const [t, ids] of wanted) {
      const matched = ["area", "stage_definition", "company_lead_source", "team"].includes(t);
      const grew = afterLoad[t]! - before[t]!;
      if (matched) expect(grew, t).toBeLessThanOrEqual(ids.size);
      else if (!["data_region", "building_index"].includes(t)) expect(grew, t).toBe(ids.size);
      if (!matched && loaded.rows[t] !== undefined) expect(loaded.rows[t], t).toBe(grew);
    }
    // The area the target had is used, not copied.
    expect(afterLoad.area).toBe(before.area);
    expect((await qb("select count(*)::int as n from project where company_id = $1 and area_id is distinct from $2", [b.companyA, areaOfB]))[0].n).toBe(0);
    // The audit rows came with everything but their ids (new numbers, in the same order), and the import left its own single row.
    const imports = await qb("select actor_user_id, table_name, record_id, after from audit_event where action = 'import'");
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({ actor_user_id: b.ownerA.userId, table_name: "bundle", record_id: manifest.exportId });
    expect(imports[0].after).toMatchObject({ projects: loaded.projects });
    const own = (json(original, `${manifest.projects[0]!.path}/project.json`).audit as Array<{ id: string; table_name: string }>).filter((r) => !["area", "stage_definition", "company_lead_source", "team"].includes(r.table_name));
    expect(own.length).toBeGreaterThan(3);
    const ownFull = (json(original, `${manifest.projects[0]!.path}/project.json`).audit as Array<Record<string, unknown>>).filter((r) => !["area", "stage_definition", "company_lead_source", "team"].includes(String(r.table_name)));
    const keyOfAudit = (r: Record<string, unknown>) => JSON.stringify([r.at === null || r.at === undefined ? null : new Date(String(r.at)).toISOString(), r.action, r.table_name, r.record_id]);
    const gotAudit = await qb("select at::text as at, action, table_name, record_id, before, after from audit_event where company_id = $1 and action <> 'import' order by id", [b.companyA]);
    const gotKeys = new Set(gotAudit.map(keyOfAudit));
    for (const r of ownFull) expect(gotKeys.has(keyOfAudit(r)), `${r.table_name} ${r.record_id}`).toBe(true);
    // The bundle's own numbers are never kept: audit ids and every running number are new, in the order they had.
    expect(loaded.renumbered).toContain("audit_event.id");
    expect(loaded.renumbered).toContain("project_step_entered.seq");
    // Every stored file is in the target's blob store under the key the row names, with the right SHA-256, under the target company.
    let files = 0;
    for (const t of ["photo", "job_document", "job_model_file", "studio_import"]) {
      for (const r of await qb(`select id, blob_key, sha256 from "${t}" where blob_key is not null and company_id = $1`, [b.companyA])) {
        if (t === "photo" && r.blob_key === null) continue;
        expect(r.blob_key, `${t} ${r.id}`).toContain(`companies/${b.companyA}/`);
        const bytes = readFileSync(join(b.blobDir, r.blob_key));
        expect(sha(bytes), `${t} ${r.id}`).toBe(r.sha256);
        files += 1;
      }
    }
    expect(files).toBeGreaterThan(0);
    expect(loaded.files).toBeGreaterThan(0);
    // The sequences are past what came in; the real job counter was not touched (sample jobs never touch it).
    expect((await qb("select count(*)::int as n from job_counter where company_id = $1", [b.companyA]))[0].n).toBe((await qb("select count(*)::int as n from project p where p.company_id = $1 and not p.sample", [b.companyA]))[0].n > 0 ? 1 : 0);
    const next = (await qb("select nextval('audit_event_id_seq')::text as v"))[0].v;
    expect(BigInt(next)).toBeGreaterThan(BigInt((await qb("select max(id)::text as m from audit_event"))[0].m));
    await guardsBack(b.pool);
    const lines = summaryLines(loaded).join("\n");
    expect(lines).toMatch(/Loaded \d+ projects/);
    expect(lines).toMatch(/Open question for Carson/);
  }, 300_000);

  it("maps the exporting Owner to the importing Owner and everyone else to a person who cannot sign in", async () => {
    const people = manifest.projects.flatMap((p) => json(original, `${p.path}/project.json`).people as Array<{ id: string; membershipIds: string[]; role: string }>);
    expect(people.map((p) => p.id)).toContain(a.estimatorA.userId);
    // The bundle names its exporter, and the load used that (not a guess from notes and roles).
    expect((manifest as unknown as { exportedBy: unknown }).exportedBy).toEqual({ userId: a.ownerA.userId, membershipId: a.ownerA.membershipId });
    expect(summaryLines(loaded).join("\n")).toContain("names them as the person who exported it");
    // Nothing of the source Owner's user or membership exists here; their rows point at the importing Owner's membership.
    expect((await qb("select count(*)::int as n from auth_user where id = $1", [a.ownerA.userId]))[0].n).toBe(0);
    expect((await qb("select count(*)::int as n from membership where id = $1", [a.ownerA.membershipId]))[0].n).toBe(0);
    expect((await qb("select count(*)::int as n from tool_note where membership_id = $1", [b.ownerA.membershipId]))[0].n).toBeGreaterThan(0);
    // The second member: kept id, no account, a revoked membership, an address that is not a mailbox.
    const u = (await qb("select id, name, email, \"emailVerified\" as ev from auth_user where id = $1", [a.estimatorA.userId]))[0];
    expect(u.email).toMatch(/^imported-[0-9a-f]{16}@rooftec\.invalid$/);
    expect(u.ev).toBe(false);
    expect((await qb("select count(*)::int as n from auth_account where \"userId\" = $1", [a.estimatorA.userId]))[0].n).toBe(0);
    const m = await qb("select id::text as id, role::text as role, is_owner, revoked_at from membership where user_id = $1", [a.estimatorA.userId]);
    expect(m).toHaveLength(1);
    expect(m[0].revoked_at).not.toBeNull();
    expect(m[0].is_owner).toBe(false);
    expect(m[0].id).toBe(people.find((p) => p.id === a.estimatorA.userId)!.membershipIds[0]);
    // The company still has exactly one Owner who can sign in.
    expect((await qb("select count(*)::int as n from membership where company_id = $1 and revoked_at is null and role = 'owner_admin'", [b.companyA]))[0].n).toBe(1);
    const lines = summaryLines(loaded).join("\n");
    expect(lines).toContain(b.ownerA.email);
  }, 60_000);

  it("shows the projects in the target app", async () => {
    const list = await rtB.request(b.ownerA, "GET", "/api/projects");
    expect(list.status).toBe(200);
    const ids = (list.body as Array<{ id: string }>).map((p) => p.id);
    for (const p of manifest.projects) expect(ids).toContain(p.projectId);
    const main = manifest.projects[0]!;
    expect((await rtB.request(b.ownerA, "GET", `/api/projects/${main.projectId}/history`)).status).toBe(200);
    // Another company's Owner sees none of them.
    const other = await rtB.request(b.ownerB, "GET", "/api/projects");
    expect((other.body as Array<{ id: string }>).some((p) => ids.includes(p.id) && manifest.projects.some((m) => m.projectId === p.id))).toBe(false);
  }, 60_000);

  it("is safe to run again: it says so and changes no row, file or audit line", async () => {
    const before = await counts(b.pool);
    const blobs = blobFiles(b.blobDir);
    const again = await load(zipA);
    expect(again.alreadyLoaded).toBe(true);
    expect(summaryLines(again)).toEqual(["Already loaded: nothing changed."]);
    expect(await counts(b.pool)).toEqual(before);
    expect(blobFiles(b.blobDir)).toEqual(blobs);
    expect(before).toEqual(afterLoad);
    expect((await qb("select count(*)::int as n from audit_event where action = 'import'"))[0].n).toBe(1);
    await guardsBack(b.pool);
  }, 120_000);

  it("round trip: exporting from the target gives the same project data as the first bundle, apart from what the load changes by design", async () => {
    const zipB = join(work, "b.zip");
    await exportBundleCommand({ email: b.ownerA.email, out: zipB, sampleOnly: true }, { owner: b.pool, runtime: b.runtime, blobs: blobsB });
    const second = unzipSync(new Uint8Array(readFileSync(zipB)));
    const mb = json(second, "bundle.json");
    expect(mb.projects.map((p: { projectId: string }) => p.projectId)).toEqual(manifest.projects.map((p) => p.projectId));
    expect(Object.keys(second).sort()).toEqual(Object.keys(original).sort());

    /**
     * What the comparison IGNORES, and nothing else:
     *  - bundle.json: exportId, exportedAt, appVersion, company (the name of the company the bundle came from), choice, and the file list (it holds the
     *    hashes of the very files compared here, and of README.md and the csv folder, which carry the same ids);
     *  - every id that the load changes by design: the company id; the target's own rows that the bundle's rows were matched to by name (area, stage_definition,
     *    company_lead_source, team: their ids are mapped to the target's, and the rows themselves, with their times, revisions and audit rows, stay the target's, so
     *    those tables' rows are compared by name or key only); the exporting Owner's user and membership ids (they become the importing Owner's);
     *  - people: the exporting Owner's name (it becomes the importing Owner's) and the membership list of that person;
     *  - the audit rows about the target's own rows (matched ones), and the one 'import' audit row (it is not in the first bundle's job records at all);
     *  - audit_event.id, exactly and only: a bundle's audit numbers are never kept (the database gives new ones, in the same order), so the audit rows are compared
     *    in order without it; and every table's running number (seq): numbered anew in the same order, so only the order is compared;
     *  - data_region.created_at: a region the target already had stays as it was (global rows are never overwritten);
     *  - blob_key (the key the target's store returned, under the target's company);
     *  - the actor names in history (the Owner's) .
     * Everything else (every other column of every row, every audit row of the job's own records, every file's bytes) must be equal.
     */
    const nat = new Set(["area", "stage_definition", "company_lead_source", "team"]);
    const natKey: Record<string, string> = { area: "name", stage_definition: "key", company_lead_source: "key", team: "name" };
    const mapSrc = new Map<string, string>([[a.companyA, "COMPANY"], [b.companyA, "COMPANY"], [a.ownerA.userId, "OWNER"], [b.ownerA.userId, "OWNER"], [a.ownerA.membershipId, "OWNER_M"], [b.ownerA.membershipId, "OWNER_M"]]);
    const natIds = (f: Files, which: "src" | "dst") => {
      const out = new Map<string, string>();
      for (const p of manifest.projects) {
        const rec = json(f, `${p.path}/project.json`).records;
        for (const t of Object.keys(natKey)) for (const r of rec[t] ?? []) out.set(r.id, `${t}:${r[natKey[t]!]}`);
      }
      void which;
      return out;
    };
    const idsA = natIds(original, "src");
    const idsB = natIds(second, "dst");
    const norm = (f: Files, ids: Map<string, string>, p: string) => {
      const pj = json(f, p);
      const m = new Map([...mapSrc, ...ids]);
      const walk = (v: unknown): unknown => {
        // The company id is also moved inside text (a stored key in an audit payload), by design.
        if (typeof v === "string") return m.get(v) ?? v.split(a.companyA).join("COMPANY").split(b.companyA).join("COMPANY");
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
        return v;
      };
      const rec: Record<string, unknown[]> = {};
      for (const [t, rows] of Object.entries(pj.records as Record<string, Array<Record<string, unknown>>>)) {
        const stepRank = rows.length && rows.every((r) => "seq" in r) ? new Map([...rows].map((r) => Number(r.seq)).sort((x, y) => x - y).map((v, i) => [v, i])) : null;
        rec[t] = rows.map((r) => {
          const o = { ...r };
          if (stepRank) o.seq = stepRank.get(Number(r.seq));
          if (t === "data_region") delete o.created_at;
          if ("blob_key" in o) o.blob_key = o.blob_key === null ? null : "BLOB";
          return nat.has(t) ? { [natKey[t]!]: r[natKey[t]!] } : o;
        });
        // The matched tables' rows came out in the order of their (different) ids: compared in the order of their names.
        if (nat.has(t)) rec[t]!.sort((x, y) => String((x as Record<string, unknown>)[natKey[t]!]).localeCompare(String((y as Record<string, unknown>)[natKey[t]!])));
      }
      const matched = new Set(Object.keys(natKey));
      const audit = (pj.audit as Array<Record<string, unknown>>).filter((r) => !matched.has(String(r.table_name)) && r.action !== "import").map(({ id: _id, ...rest }) => rest);
      const people = (pj.people as Array<{ id: string; name: string; role: string; membershipIds: string[] }>).map((x) => (m.get(x.id) === "OWNER" ? { id: "OWNER", name: "OWNER", role: x.role, membershipIds: ["OWNER_M"] } : x));
      people.sort((x, y) => (x.id < y.id ? -1 : 1));
      return walk({ ...pj, records: rec, audit, people });
    };
    for (const p of manifest.projects) {
      const x = norm(original, idsA, `${p.path}/project.json`) as Record<string, unknown>;
      const y = norm(second, idsB, `${p.path}/project.json`) as Record<string, unknown>;
      // leftOut and summary and columns are compared as they are; records and audit rows one table at a time for a readable failure.
      for (const k of Object.keys(x)) {
        if (k === "records") {
          for (const t of Object.keys(x.records as object)) expect((y.records as Record<string, unknown>)[t], `${p.path} ${t}`).toEqual((x.records as Record<string, unknown>)[t]);
          expect(Object.keys(y.records as object)).toEqual(Object.keys(x.records as object));
        } else expect(y[k], `${p.path} ${k}`).toEqual(x[k]);
      }
    }
    // The other files: the same bytes, file by file (documents, photos, signature images and returned papers, models). The three listings that are JSON
    // (documents.json, photos.json, signatures.json) are compared after the same id mapping.
    const mapJson = (v: unknown): unknown => {
      if (typeof v === "string") return mapSrc.get(v) ?? idsA.get(v) ?? idsB.get(v) ?? v.split(a.companyA).join("COMPANY").split(b.companyA).join("COMPANY");
      if (Array.isArray(v)) return v.map(mapJson);
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => k !== "blob_key").map(([k, x]) => [k, mapJson(x)]));
      return v;
    };
    for (const path of Object.keys(original)) {
      if (/\/project\.json$|^bundle\.json$|^README\.md$|^csv\//.test(path)) continue;
      if (path.endsWith(".json") && /\/(documents|photos|signatures)\/[a-z]+\.json$/.test(path)) expect(mapJson(json(second, path)), path).toEqual(mapJson(json(original, path)));
      else expect(Buffer.from(second[path]!).equals(Buffer.from(original[path]!)), path).toBe(true);
    }
  }, 300_000);

  it("the app reads the import: a runtime started on the loaded database lists the jobs, opens one, and serves every photo original and document by the bundle's own SHA-256", async () => {
    // A runtime started AFTER the load, on the target database and its blob store, and the importing Owner signed in through the real sign-in.
    const rt = await runtimeOn(b, { engineSettings: syntheticFull("import-b-read"), ownerPool: b.pool });
    try {
      const cookie = await rt.cookieFor(b.ownerA);
      const bytesOf = async (path: string) => {
        const res = await fetch(`${rt.baseURL}${path}`, { headers: { cookie, origin: rt.baseURL } });
        return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()), headers: res.headers };
      };
      const inBundle = new Map(manifest.files.map((f) => [f.path, f]));

      // The list: every bundle project, with its job number.
      const list = await rt.request(b.ownerA, "GET", "/api/projects");
      expect(list.status).toBe(200);
      const rows = list.body as Array<{ id: string; jobNumber: string; address_line: string; sample: boolean }>;
      for (const p of manifest.projects) expect(rows.find((r) => r.id === p.projectId), p.jobNumber).toMatchObject({ jobNumber: p.jobNumber, sample: true });

      let photos = 0;
      let docs = 0;
      for (const p of manifest.projects) {
        // The job and the route the Overview uses.
        expect((await rt.request(b.ownerA, "GET", `/api/projects/${p.projectId}`)).status, `${p.jobNumber} project`).toBe(200);
        const overview = await rt.request(b.ownerA, "GET", `/api/projects/${p.projectId}/overview`);
        expect(overview.status, `${p.jobNumber} overview: ${JSON.stringify(overview.body)}`).toBe(200);
        expect(overview.body).toBeTruthy();

        // Every photo original the bundle holds: the route's bytes are the bundle's bytes.
        const shown = await rt.request(b.ownerA, "GET", `/api/projects/${p.projectId}/photos`);
        expect(shown.status, `${p.jobNumber} photos`).toBe(200);
        const listed = (original[`${p.path}/photos/photos.json`] ? json(original, `${p.path}/photos/photos.json`).photos : []) as Array<{ id: string; file: string; sha256: string; bytes: number }>;
        for (const ph of listed) {
          expect(shown.body.find((x: { id: string; sha256: string }) => x.id === ph.id), `photo ${ph.id} in the job's photo list`).toMatchObject({ sha256: ph.sha256 });
          const got = await bytesOf(`/api/photos/${ph.id}/original`);
          expect(got.status, `photo ${ph.id}`).toBe(200);
          expect(sha(got.bytes), `photo ${ph.id}`).toBe(ph.sha256);
          expect(inBundle.get(`${p.path}/${ph.file}`)?.sha256, `photo ${ph.id} in bundle.json`).toBe(ph.sha256);
          photos += 1;
        }

        // Every document the bundle holds: the Documents list shows it, and its file route gives the bundle's bytes.
        const shownDocs = await rt.request(b.ownerA, "GET", `/api/projects/${p.projectId}/documents`);
        expect(shownDocs.status, `${p.jobNumber} documents`).toBe(200);
        const held = (original[`${p.path}/documents/documents.json`] ? json(original, `${p.path}/documents/documents.json`).documents : []) as Array<{ id: string; file: string; sha256: string }>;
        for (const d of held) {
          expect((shownDocs.body.documents as Array<{ id: string }>).some((x) => x.id === d.id), `document ${d.id} in the job's list`).toBe(true);
          const got = await bytesOf(`/api/documents/${d.id}/file`);
          expect(got.status, `document ${d.id}`).toBe(200);
          expect(sha(got.bytes), `document ${d.id}`).toBe(d.sha256);
          expect(inBundle.get(`${p.path}/${d.file}`)?.sha256, `document ${d.id} in bundle.json`).toBe(d.sha256);
          docs += 1;
        }
      }
      expect(photos).toBeGreaterThan(0);
      expect(docs).toBeGreaterThan(0);
    } finally {
      await rt.close();
    }
  }, 300_000);

  /** A company, its Owner login and membership in a fresh database, as bootstrap makes them. */
  const bareTarget = async (pool: pg.Pool, name: string, userId: string) => {
    const company = (await pool.query("insert into company (name) values ($1) returning id", [name])).rows[0].id as string;
    await pool.query('insert into auth_user (id, name, email, "emailVerified") values ($1, $2, $3, true)', [userId, name, `${userId}@owner.test`]);
    const mem = (await pool.query("insert into membership (company_id, user_id, role) values ($1, $2, 'owner_admin') returning id", [company, userId])).rows[0].id as string;
    return { companyId: company, userId, membershipId: mem, name, email: `${userId}@owner.test` };
  };

  it("never writes under another company of the target database: every company column is forced to the target, and a value that names another company is refused", async () => {
    const c = await freshDatabase();
    const blobDir = mkdtempSync(join(tmpdir(), "rooftec-import-f-"));
    const blobs = localDiskStore(blobDir);
    try {
      const target = await bareTarget(c.pool, "Target Roofing", "target-owner");
      const second = (await c.pool.query("insert into company (name) values ('Second Roofing') returning id")).rows[0].id as string;
      // Per table, the rows that name the second company anywhere (any column, as text).
      const naming = async (): Promise<Record<string, number>> => {
        const out: Record<string, number> = {};
        const names = (await c.pool.query("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")).rows.map((r) => r.table_name as string);
        for (const n of names) {
          const k = Number((await c.pool.query(`select count(*) as n from "${n}" x where row_to_json(x)::text like $1`, [`%${second}%`])).rows[0].n);
          if (k) out[n] = k;
        }
        return out;
      };
      const before = await naming();
      const counted = await counts(c.pool);
      const dir = manifest.projects[0]!.path;
      const edit = (fn: (p: any) => void) => (f: Files) => {
        const p = json(f, `${dir}/project.json`);
        fn(p);
        f[`${dir}/project.json`] = Buffer.from(JSON.stringify(p));
      };

      // A value that names the second company is refused, in whatever column and shape: text, other case, no hyphens, inside jsonb, in an audit line.
      // (An audit line about a row the target seeds itself is left out of the load, so the lines used here are the job's own.)
      const ownAudit = (p: any) => p.audit.find((x: { table_name: string }) => !["area", "stage_definition", "company_lead_source", "team"].includes(x.table_name));
      const refusals: Array<[string, (p: any) => void]> = [
        ["text", (p) => void (p.records.project[0].next_action = `call ${second}`)],
        ["upper", (p) => void (p.records.project[0].next_action = second.toUpperCase())],
        ["bare", (p) => void (p.records.project[0].next_action = second.replace(/-/g, ""))],
        ["audit-after", (p) => void (ownAudit(p).after = { nested: [{ companyId: second.toUpperCase() }] })],
        ["audit-before", (p) => void (ownAudit(p).before = { note: `x ${second.replace(/-/g, "")}` })],
        // Every written form Postgres reads: a hyphen after any four digits, braces, and an object key.
        ["odd-hyphens", (p) => void (p.records.project[0].next_action = second.replace(/-/g, "").replace(/(.{4})(.{4})(.{4})(.{4})(.{4})(.{4})(.{4})(.{4})/, "$1-$2$3-$4$5-$6-$7$8"))],
        ["braces", (p) => void (p.records.project[0].next_action = `{${second}}`)],
        ["key", (p) => void (ownAudit(p).after = { [second.toUpperCase().replace(/-/g, "")]: 1 })],
      ];
      for (const [name, fn] of refusals) {
        await expect(importBundle(c.pool, variant(`other-${name}.zip`, edit(fn)), target, { blobs }), name).rejects.toThrow(/names another company of this database.*nothing was changed/);
      }
      expect(await counts(c.pool)).toEqual(counted);
      expect(await naming()).toEqual(before);
      await guardsBack(c.pool);

      // company_id (and sample_company_id on the shared building tables) naming the second company: forced to the target, never written under the second.
      const crafted = variant(
        "other-company-id.zip",
        edit((p) => {
          let changed = 0;
          for (const [t, rows] of Object.entries(p.records as Record<string, Array<Record<string, unknown>>>)) {
            if (t === "project") continue;
            for (const r of rows) {
              for (const col of ["company_id", "sample_company_id"]) if (col in r) (r[col] = second), (changed += 1);
            }
          }
          for (const a of p.audit) a.company_id = second;
          expect(changed).toBeGreaterThan(10);
        }),
      );
      const done = await importBundle(c.pool, crafted, target, { blobs });
      expect(done.alreadyLoaded).toBe(false);
      expect(await naming()).toEqual(before);
      expect((await c.pool.query("select count(*)::int as n from project where company_id = $1", [target.companyId])).rows[0].n).toBe(manifest.projects.length);
      // No company table holds a row of the bundle under the second company: its own seeded rows are all it has.
      for (const t of ["photo", "project_contact", "estimate_version", "property"]) {
        expect((await c.pool.query(`select count(*)::int as n from "${t}" where company_id = $1`, [second])).rows[0].n, t).toBe(0);
        expect((await c.pool.query(`select count(*)::int as n from "${t}" where company_id = $1`, [target.companyId])).rows[0].n, t).toBeGreaterThan(0);
      }
      expect((await c.pool.query("select count(*)::int as n from audit_event where company_id = $1 and action <> 'import' and table_name = 'photo'", [second])).rows[0].n).toBe(0);
      await guardsBack(c.pool);
    } finally {
      await c.drop();
      rmSync(blobDir, { recursive: true, force: true });
    }
  }, 300_000);

  it("does not refuse a bundle whose own source company is in the database: it is not another company, and ids written inside payloads move to the target", async () => {
    const c = await freshDatabase();
    const blobDir = mkdtempSync(join(tmpdir(), "rooftec-import-s-"));
    try {
      const target = await bareTarget(c.pool, "Moved Roofing", "moved-owner");
      // The bundle's source company exists here (as company A did before its copy was removed).
      const src = (await c.pool.query("insert into company (name) values ('Source Roofing') returning id")).rows[0].id as string;
      const moved = variant("source-in-db.zip", (f) => {
        for (const [i, pr] of manifest.projects.entries()) {
          const p = json(f, `${pr.path}/project.json`);
          for (const rows of Object.values(p.records as Record<string, Array<Record<string, unknown>>>)) for (const r of rows) if ("company_id" in r) r.company_id = src;
          if (i === 0) {
            const a = p.audit.find((x: { table_name: string }) => !["area", "stage_definition", "company_lead_source", "team"].includes(x.table_name));
            a.after = { path: `companies/${src}/areas/z/photos/q`, bare: src.replace(/-/g, "").toUpperCase() };
          }
          p.audit.forEach((x: Record<string, unknown>) => (x.company_id = src));
          f[`${pr.path}/project.json`] = Buffer.from(JSON.stringify(p));
        }
      });
      const done = await importBundle(c.pool, moved, target, { blobs: localDiskStore(blobDir) });
      expect(done.alreadyLoaded).toBe(false);
      expect((await c.pool.query("select count(*)::int as n from project where company_id = $1", [target.companyId])).rows[0].n).toBe(manifest.projects.length);
      expect((await c.pool.query("select count(*)::int as n from audit_event where row_to_json(audit_event)::text ilike $1", [`%${src.replace(/-/g, "")}%`])).rows[0].n).toBe(0);
      expect((await c.pool.query("select count(*)::int as n from audit_event where company_id = $1 and after::text like $2", [target.companyId, `%companies/${target.companyId}/areas/z/photos/q%`])).rows[0].n).toBe(1);
    } finally {
      await c.drop();
      rmSync(blobDir, { recursive: true, force: true });
    }
  }, 300_000);

  it("uses the exporter the bundle names to find the importing Owner, and guesses (their own notes) only for a bundle that does not name one", async () => {
    // Without exportedBy (a bundle from before the field): the Owner who wrote the private notes is matched, as before.
    const old = variant("no-exporter.zip", (_f, m) => void delete m.exportedBy);
    const c = await freshDatabase();
    const blobDir = mkdtempSync(join(tmpdir(), "rooftec-import-g-"));
    try {
      const target = await bareTarget(c.pool, "Guess Roofing", "guess-owner");
      const done = await importBundle(c.pool, old, target, { blobs: localDiskStore(blobDir) });
      expect(done.question).toContain("their own private notes are in the bundle");
      expect((await c.pool.query("select count(*)::int as n from auth_user where id = $1", [a.ownerA.userId])).rows[0].n).toBe(0);
      expect((await c.pool.query("select count(*)::int as n from auth_user where id = $1", [a.estimatorA.userId])).rows[0].n).toBe(1);
      expect((await c.pool.query("select count(*)::int as n from tool_note where membership_id = $1", [target.membershipId])).rows[0].n).toBeGreaterThan(0);
    } finally {
      await c.drop();
      rmSync(blobDir, { recursive: true, force: true });
    }
    // A bundle that names the estimator (not an Owner/Admin) as its exporter is refused, and so is one that names the Owner with the estimator's membership.
    const estimatorMembership = (await qa("select id::text as id from membership where user_id = $1", [a.estimatorA.userId]))[0].id as string;
    const d = await freshDatabase();
    const blobDirD = mkdtempSync(join(tmpdir(), "rooftec-import-h-"));
    try {
      const target = await bareTarget(d.pool, "Named Roofing", "named-owner");
      const wrong = variant("named-estimator.zip", (_f, m) => void (m.exportedBy = { userId: a.estimatorA.userId, membershipId: estimatorMembership }));
      await expect(importBundle(d.pool, wrong, target, { blobs: localDiskStore(blobDirD) })).rejects.toThrow(/^The bundle names its exporter wrongly/);
      const swapped = variant("named-swapped.zip", (_f, m) => void (m.exportedBy = { userId: a.ownerA.userId, membershipId: estimatorMembership }));
      await expect(importBundle(d.pool, swapped, target, { blobs: localDiskStore(blobDirD) })).rejects.toThrow(/^The bundle names its exporter wrongly/);
      expect((await d.pool.query("select count(*)::int as n from project")).rows[0].n).toBe(0);
      // The Owner named with their own membership is taken.
      const named = variant("named-owner.zip", (_f, m) => void (m.exportedBy = { userId: a.ownerA.userId, membershipId: a.ownerA.membershipId }));
      const done = await importBundle(d.pool, named, target, { blobs: localDiskStore(blobDirD) });
      expect(done.question).toContain("names them as the person who exported it");
      expect(done.people.find((x) => x.asImporter)?.id).toBe(a.ownerA.userId);
      expect((await d.pool.query("select count(*)::int as n from auth_user where id = $1", [a.ownerA.userId])).rows[0].n).toBe(0);
      expect((await d.pool.query("select count(*)::int as n from auth_user where id = $1", [a.estimatorA.userId])).rows[0].n).toBe(1);
    } finally {
      await d.drop();
      rmSync(blobDirD, { recursive: true, force: true });
    }
    // A bundle whose exportedBy is not whole is refused before anything is read.
    await expect(importBundleCommand({ email: b.ownerA.email, file: variant("bad-exporter.zip", (_f, m) => void (m.exportedBy = { userId: 5 })) }, { owner: b.pool, blobs: blobsB })).rejects.toThrow(/malformed exportedBy/);
  }, 300_000);

  it("loads into a bare install (no area, an audit number already taken), refuses a login without the rights and a switched-off trigger", async () => {
    const c = await freshDatabase();
    const loginName = `rt_import_${randomBytes(4).toString("hex")}`;
    const blobDir = mkdtempSync(join(tmpdir(), "rooftec-import-c-"));
    const blobs = localDiskStore(blobDir);
    try {
      // What bootstrap makes: a company (its insert triggers seed stages, lead sources and a team), an account and an Owner membership.
      const company = (await c.pool.query("insert into company (name) values ('Bare Roofing') returning id")).rows[0].id as string;
      await c.pool.query('insert into auth_user (id, name, email, "emailVerified") values ($1, $2, $3, true)', ["bare-owner", "Bare Owner", "bare@owner.test"]);
      const mem = (await c.pool.query("insert into membership (company_id, user_id, role) values ($1, 'bare-owner', 'owner_admin') returning id", [company])).rows[0].id as string;
      const target = { companyId: company, userId: "bare-owner", membershipId: mem, name: "Bare Owner", email: "bare@owner.test" };
      // Two audit numbers the bundle also uses are taken here (the bundle's numbers are never kept, taken or not).
      const own = (json(original, `${manifest.projects[0]!.path}/project.json`).audit as Array<{ id: string; table_name: string }>).filter((r) => !["area", "stage_definition", "company_lead_source", "team"].includes(r.table_name));
      const taken = own.slice(0, 2).map((r) => r.id);
      for (const id of taken) await c.pool.query("insert into audit_event (id, company_id, action, table_name, record_id) overriding system value values ($1::bigint, $2, 'insert', 'note', 'x')", [id, company]);
      const before = await counts(c.pool);

      // A login that is neither a superuser nor BYPASSRLS: refused in plain words, before anything is read.
      await c.pool.query(`create role ${loginName} login password 'pw'`);
      await c.pool.query(`grant all on all tables in schema public to ${loginName}`);
      const limited = new pg.Pool({ connectionString: c.url.replace(/\/\/[^@]*@/, `//${loginName}:pw@`), max: 1 });
      try {
        await expect(importBundle(limited, zipA, target, { blobs })).rejects.toThrow(/must be a superuser or have BYPASSRLS/);
      } finally {
        await limited.end();
        await c.pool.query(`drop owned by ${loginName}`);
        await c.pool.query(`drop role ${loginName}`);
      }
      // A trigger someone switched off would be switched on by the load: refused.
      await c.pool.query("alter table area disable trigger area_revision");
      await expect(importBundle(c.pool, zipA, target, { blobs })).rejects.toThrow(/area\.area_revision is switched off/);
      await c.pool.query("alter table area enable trigger area_revision");
      expect(await counts(c.pool)).toEqual(before);

      const done = await importBundle(c.pool, zipA, target, { blobs });
      expect(done.alreadyLoaded).toBe(false);
      expect(done.renumbered).toContain("audit_event.id");
      // The bundle's own area came in with its own id, since this install had none.
      const bundleArea = (json(original, `${manifest.projects[0]!.path}/project.json`).records.area as Array<{ id: string }>)[0]!.id;
      expect((await c.pool.query("select company_id::text as c from area where id = $1", [bundleArea])).rows[0].c).toBe(company);
      // The audit lines came in the order they had, with new numbers after the taken ones.
      const ids = new Set(manifest.projects.flatMap((p) => json(original, `${p.path}/project.json`).audit.map((r: { id: string }) => r.id)));
      const wanted = [...ids].filter((id) => !taken.includes(id));
      expect(wanted.length).toBeGreaterThan(0);
      const sourceOrder = manifest.projects.flatMap((p) => json(original, `${p.path}/project.json`).audit as Array<{ id: string; table_name: string; record_id: string; at: string }>).filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i).filter((r) => !["area", "stage_definition", "company_lead_source", "team"].includes(r.table_name)).sort((x, y) => Number(BigInt(x.id) - BigInt(y.id)));
      const got = (await c.pool.query("select table_name, record_id from audit_event where company_id = $1 and action <> 'import' and record_id <> 'x' and table_name not in ('company', 'membership', 'team', 'company_lead_source', 'stage_definition', 'area') order by id", [company])).rows;
      expect(got.map((r) => `${r.table_name}:${r.record_id}`)).toEqual(sourceOrder.map((r) => `${r.table_name}:${r.record_id}`));
      await guardsBack(c.pool);
      expect((await c.pool.query("select count(*)::int as n from project where company_id = $1", [company])).rows[0].n).toBe(manifest.projects.length);
      for (const r of (await c.pool.query("select blob_key, sha256 from photo where company_id = $1 and blob_key is not null", [company])).rows) expect(sha(readFileSync(join(blobDir, r.blob_key)))).toBe(r.sha256);
      expect((await importBundle(c.pool, zipA, target, { blobs })).alreadyLoaded).toBe(true);
    } finally {
      await c.drop();
      rmSync(blobDir, { recursive: true, force: true });
    }
  }, 300_000);

  it("never keeps the bundle's audit numbers: a target whose own audit numbers run up to just below the bundle's takes the bundle and its own import line", async () => {
    const c = await freshDatabase();
    const blobDir = mkdtempSync(join(tmpdir(), "rooftec-import-e-"));
    const blobs = localDiskStore(blobDir);
    try {
      const company = (await c.pool.query("insert into company (name) values ('Overlap Roofing') returning id")).rows[0].id as string;
      await c.pool.query('insert into auth_user (id, name, email, "emailVerified") values ($1, $2, $3, true)', ["overlap-owner", "Overlap Owner", "overlap@owner.test"]);
      const mem = (await c.pool.query("insert into membership (company_id, user_id, role) values ($1, 'overlap-owner', 'owner_admin') returning id", [company])).rows[0].id as string;
      const target = { companyId: company, userId: "overlap-owner", membershipId: mem, name: "Overlap Owner", email: "overlap@owner.test" };
      // What a bootstrapped database looks like: its own audit rows 1..L (the company's triggers wrote them), the sequence at L. The bundle, from another database, numbers
      // its audit rows from L + 1 on: none of its numbers is taken here, yet the next number this database hands out is one of them.
      const last = BigInt((await c.pool.query("select last_value::text as v from audit_event_id_seq")).rows[0].v);
      const shifted = variant("overlap.zip", (f) => {
        // The rows about tables the target seeds itself (matched by name, so left out) are numbered far away; the job's own rows run from L + 1 on, in their order.
        const matchedTables = ["area", "stage_definition", "company_lead_source", "team"];
        const rows = manifest.projects.flatMap((p) => json(f, `${p.path}/project.json`).audit as Array<{ id: string; table_name: string }>);
        const byId = new Map(rows.map((r) => [String(r.id), r]));
        const sorted = [...byId.values()].sort((x, y) => (BigInt(x.id) < BigInt(y.id) ? -1 : BigInt(x.id) > BigInt(y.id) ? 1 : 0));
        const to = new Map<string, string>();
        let near = last + 1n;
        let far = last + 1_000_000n;
        for (const r of sorted) to.set(String(r.id), (matchedTables.includes(r.table_name) ? far++ : near++).toString());
        for (const p of manifest.projects) {
          const pj = json(f, `${p.path}/project.json`);
          for (const r of pj.audit) r.id = to.get(String(r.id));
          f[`${p.path}/project.json`] = Buffer.from(JSON.stringify(pj));
        }
      });
      const bundleAudit = manifest.projects.flatMap((p) => json(unzipSync(new Uint8Array(readFileSync(shifted))), `${p.path}/project.json`).audit as Array<Record<string, unknown>>).filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i);
      expect(bundleAudit.every((r) => BigInt(String(r.id)) > last)).toBe(true);
      const ownBefore = (await c.pool.query("select count(*)::int as n from audit_event where company_id = $1", [company])).rows[0].n as number;
      const seqBefore = last.toString();

      const done = await importBundle(c.pool, shifted, target, { blobs });
      expect(done.alreadyLoaded).toBe(false);
      // Every audit row of the bundle is here (content, minus the id), the target's own row is untouched, and the import wrote one line of its own.
      const skipTables = ["area", "stage_definition", "company_lead_source", "team"];
      const wanted = bundleAudit.filter((r) => !skipTables.includes(String(r.table_name)));
      expect(wanted.length).toBeGreaterThan(3);
      const key = (r: Record<string, unknown>) => JSON.stringify([r.at === null || r.at === undefined ? null : new Date(String(r.at)).toISOString(), r.action, r.table_name, r.record_id]);
      const all = (await c.pool.query("select id::text as id, at::text as at, action, table_name, record_id from audit_event where company_id = $1 and action <> 'import' order by audit_event.id", [company])).rows;
      // The target's own rows (numbers up to L) stay as they were; everything after is the bundle's.
      expect(all.filter((r) => BigInt(r.id) <= last).length).toBe(ownBefore);
      const got = all.filter((r) => BigInt(r.id) > last);
      const gotKeys = new Set(got.map(key));
      for (const r of wanted) expect(gotKeys.has(key(r)), `${r.table_name} ${r.record_id}`).toBe(true);
      expect(got.filter((r) => !skipTables.includes(r.table_name)).length).toBe(wanted.length);
      expect((await c.pool.query("select count(*)::int as n from audit_event where company_id = $1 and action = 'import'", [company])).rows[0].n).toBe(1);
      expect((await c.pool.query("select count(*)::int as n from audit_event where company_id = $1", [company])).rows[0].n).toBeGreaterThanOrEqual(ownBefore + wanted.length + 1);
      // The numbers are new and in the bundle's order.
      for (const r of got.filter((x) => !skipTables.includes(x.table_name))) expect(BigInt(r.id)).toBeGreaterThan(BigInt(seqBefore));
      const order = wanted.sort((x, y) => Number(BigInt(String(x.id)) - BigInt(String(y.id)))).map((r) => `${r.table_name}:${r.record_id}`);
      const gotOrder = got.filter((r) => !skipTables.includes(r.table_name)).map((r) => `${r.table_name}:${r.record_id}`);
      expect(gotOrder).toEqual(order);
      // Run again: already loaded, nothing changed.
      const auditBefore = (await c.pool.query("select count(*)::int as n from audit_event")).rows[0].n as number;
      const again = await importBundle(c.pool, shifted, target, { blobs });
      expect(again.alreadyLoaded).toBe(true);
      expect(summaryLines(again)).toEqual(["Already loaded: nothing changed."]);
      expect((await c.pool.query("select count(*)::int as n from audit_event")).rows[0].n).toBe(auditBefore);
      await guardsBack(c.pool);
    } finally {
      await c.drop();
      rmSync(blobDir, { recursive: true, force: true });
    }
  }, 300_000);

  it("round trip of a real job: the job counter is carried over, so the next new job gets a number above the imported ones", async () => {
    const made: string[] = [];
    for (const n of [1, 2]) {
      const r = await rtA.request(a.ownerA, "POST", "/api/projects", { idempotencyKey: `import-real-${n}`, workType: "replacement", leadSource: "phone_call", nextAction: "Measure", nextActionDue: "2026-11-12", property: { addressLine: `${n} Real Rd`, city: "Missoula", state: "MT", lat: 46.87, lng: -113.99 } });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      made.push(r.body.id ?? r.body.project?.id);
    }
    expect(made.every((x) => typeof x === "string")).toBe(true);
    const numbers = (await qa("select job_number from project where id = any($1::uuid[]) order by job_number", [made])).map((r) => Number(r.job_number));
    expect(numbers.length).toBe(2);
    const zipReal = join(work, "real.zip");
    await exportBundleCommand({ email: a.ownerA.email, out: zipReal, projects: made }, { owner: a.pool, runtime: a.runtime, blobs: localDiskStore(a.blobDir) });
    const c = await freshDatabase();
    const blobDir = mkdtempSync(join(tmpdir(), "rooftec-import-d-"));
    try {
      const company = (await c.pool.query("insert into company (name) values ('Real Roofing') returning id")).rows[0].id as string;
      await c.pool.query('insert into auth_user (id, name, email, "emailVerified") values ($1, $2, $3, true)', ["real-owner", "Real Owner", "real@owner.test"]);
      const mem = (await c.pool.query("insert into membership (company_id, user_id, role) values ($1, 'real-owner', 'owner_admin') returning id", [company])).rows[0].id as string;
      const target = { companyId: company, userId: "real-owner", membershipId: mem, name: "Real Owner", email: "real@owner.test" };
      const done = await importBundle(c.pool, zipReal, target, { blobs: localDiskStore(blobDir) });
      expect(done.alreadyLoaded).toBe(false);
      expect((await c.pool.query("select job_number from project where company_id = $1 order by job_number", [company])).rows.map((r) => Number(r.job_number))).toEqual(numbers);
      expect(Number((await c.pool.query("select last_number from job_counter where company_id = $1", [company])).rows[0].last_number)).toBe(Math.max(...numbers));
      // A new job made here, as the app does, takes the next number.
      const fresh = (
        await c.pool.query(
          "insert into project (company_id, property_id, work_type, idempotency_key, lead_source, accountable_user_id, next_action, next_action_due) select company_id, property_id, 'repair', 'after-import-1', 'phone_call', $2, 'x', current_date from project where company_id = $1 limit 1 returning job_number",
          [company, "real-owner"],
        )
      ).rows[0];
      expect(Number(fresh.job_number)).toBeGreaterThan(Math.max(...numbers));
      expect(Number(fresh.job_number)).toBe(Math.max(...numbers) + 1);
      await guardsBack(c.pool);
    } finally {
      await c.drop();
      rmSync(blobDir, { recursive: true, force: true });
    }
  }, 300_000);
});
