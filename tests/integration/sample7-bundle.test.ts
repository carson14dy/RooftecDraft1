import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { exportBundleCommand } from "../../server/app";
import { setSampleHouseDir } from "../../server/sample-job";
import { approvedProject, erecordsConsent, localDay, prepareAgreement, sendAgreementSms, signedPaper, uploadReturn } from "./agreement-helpers";
import { paymentApiWorld } from "./payment-api-helpers";
import { key, syntheticFull } from "./quote-helpers";
import { createWorld, hasDatabase, type Member, runtimeOn, type World } from "./helpers";

// Sample 7, part 1 (docs/briefs/sample7-export-bundle.md): the project bundle. The sample job is added through the app's own API (the folder house,
// as sample-job.test.ts does), then the bundle is read back from the route and checked against the database and the blob store.

const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] };
const V1 = readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url));
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

describe.skipIf(!hasDatabase)("sample 7: the project bundle", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
  let house: string;
  const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;

  /** POST /api/bundles as a member (null: signed out): the status, the headers and the raw bytes. */
  const download = async (m: Member | null, query = "") => {
    const cookie = m ? await rt.cookieFor(m) : null;
    const res = await fetch(`${rt.baseURL}/api/bundles${query}`, { method: "POST", headers: { origin: rt.baseURL, ...(cookie ? { cookie } : {}) } });
    return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
  };
  const unzip = (bytes: Uint8Array) => unzipSync(new Uint8Array(bytes));
  const text = (files: Record<string, Uint8Array>, path: string) => Buffer.from(files[path]!).toString("utf8");
  const json = (files: Record<string, Uint8Array>, path: string) => JSON.parse(text(files, path));

  beforeAll(async () => {
    house = mkdtempSync(join(tmpdir(), "rooftec-bundle-house-"));
    writeFileSync(join(house, "synthetic.rooftec.json"), V1);
    mkdirSync(join(house, "renders"));
    writeFileSync(join(house, "renders", "front.png"), png());
    writeFileSync(join(house, "renders", "manifest.json"), JSON.stringify({ photos: [{ phase: "after", stage: "finished_cleanup", shot: "front", group: "side:front", description: "d", file: "renders/front.png", captureDay: 2 }] }));
    w = await createWorld({ engineSettings: syntheticFull("bundle") });
    rt = await runtimeOn(w, { engineSettings: syntheticFull("bundle"), ownerPool: w.pool });
    expect((await rt.request(w.ownerA, "POST", "/api/areas", MISSOULA)).status).toBe(201);
    setSampleHouseDir(house);
    try {
      const added = await rt.request(w.ownerA, "POST", "/api/sample-job");
      expect(added.status, JSON.stringify(added.body)).toBe(201);
    } finally {
      setSampleHouseDir(null);
    }
    // Private notes and tasks on the main sample job: the Owner's own (in the bundle) and a second member's (never in it).
    const job = (await q("select p.id from project p join property pr on pr.id = p.property_id where p.sample and pr.address_line = '107 Sample Ct'"))[0].id as string;
    for (const [m, tag] of [[w.ownerA, "owner"], [w.estimatorA, "estimator"]] as const) {
      const list = (await q("insert into tool_list (company_id, membership_id, name) values ($1, $2, $3) returning id", [w.companyA, m.membershipId, `${tag} list`]))[0].id as string;
      await q("insert into tool_task (company_id, membership_id, list_id, project_id, title) values ($1, $2, $3, $4, $5)", [w.companyA, m.membershipId, list, job, `${tag} task`]);
      await q("insert into tool_note (company_id, membership_id, project_id, title, body) values ($1, $2, $3, $4, $5)", [w.companyA, m.membershipId, job, `${tag} note`, `${tag} private body`]);
    }
  }, 300_000);
  afterAll(async () => {
    setSampleHouseDir(null);
    await rt?.close();
    await w?.close();
    if (house) rmSync(house, { recursive: true, force: true });
  });

  it("is refused for Crew (403) and signed out (401), and a bad choice is a plain 400 or 404", async () => {
    expect((await download(w.crewA)).status).toBe(403);
    expect((await download(w.estimatorA)).status).toBe(403);
    expect((await download(null)).status).toBe(401);
    expect((await download(w.ownerA, "?scope=nothing")).status).toBe(400);
    expect((await download(w.ownerA, "?project=not-an-id")).status).toBe(400);
    expect((await download(w.ownerA, "?project=00000000-0000-4000-8000-000000000000")).status).toBe(404);
    // Another company's Owner sees none of company A's jobs: an empty, valid bundle.
    const other = await download(w.ownerB);
    expect(other.status).toBe(200);
    expect(json(unzip(other.bytes), "bundle.json").projects).toEqual([]);
  });

  it("holds every sample project, every file hashed as bundle.json says, and the photos as the blob store holds them", async () => {
    const got = await download(w.ownerA);
    expect(got.status, got.bytes.toString("utf8").slice(0, 500)).toBe(200);
    expect(got.headers.get("content-type")).toBe("application/zip");
    expect(got.headers.get("content-disposition")).toMatch(/^attachment; filename="rooftec-bundle-\d{4}-\d{2}-\d{2}\.zip"$/);
    expect(got.headers.get("cache-control")).toBe("private, no-store");
    const files = unzip(got.bytes);
    const manifest = json(files, "bundle.json");
    expect(manifest).toMatchObject({ format: "rooftec-bundle/1", choice: { scope: "sample" }, company: { name: "Company A Roofing" } });
    expect(manifest.exportId).toMatch(/^[0-9a-f-]{36}$/);
    expect(manifest.schemaVersion).not.toBe("unknown");

    // Every sample project, and only those.
    const sample = await q("select id, job_number from project where sample order by job_number, id");
    expect(sample.length).toBeGreaterThan(0);
    expect(manifest.projects.map((p: { projectId: string }) => p.projectId)).toEqual(sample.map((p) => p.id));
    expect(manifest.projects.map((p: { jobNumber: string }) => p.jobNumber)).toEqual(sample.map((p) => `P-${p.job_number}`));
    for (const p of manifest.projects) expect(p.sample).toBe(true);

    // Every file but bundle.json is listed once, with its size and SHA-256.
    const listed = new Map<string, { bytes: number; sha256: string }>(manifest.files.map((f: { path: string; bytes: number; sha256: string }) => [f.path, f]));
    expect(listed.size).toBe(manifest.files.length);
    expect([...listed.keys()].sort()).toEqual(Object.keys(files).filter((p) => p !== "bundle.json").sort());
    expect(manifest.files.map((f: { path: string }) => f.path)).toEqual([...listed.keys()].sort());
    for (const [path, f] of listed) {
      expect(sha(files[path]!), path).toBe(f.sha256);
      expect(files[path]!.length, path).toBe(f.bytes);
    }
    expect(manifest.changedSinceUpload).toEqual([]);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["README.md", "csv/projects.csv", "csv/customers.csv", "csv/quotes.csv", "csv/payments.csv", "csv/photos.csv"]));
    expect(Object.keys(files).at(-1)).toBe("bundle.json");

    // The main job: its records, its photos and its documents.
    const main = (await q("select p.id, p.job_number, p.property_id from project p join property pr on pr.id = p.property_id where p.sample and pr.address_line = '107 Sample Ct'"))[0];
    const dir = `projects/P-${main.job_number}`;
    const project = json(files, `${dir}/project.json`);
    expect(project).toMatchObject({ format: "rooftec-project/1", projectId: main.id, jobNumber: main.job_number, sample: true });
    expect(project.summary).toMatchObject({ address: "107 Sample Ct, Missoula, MT", city: "Missoula", state: "MT", customerNames: ["Sam Sample"], sample: true });
    expect(project.records.project.map((r: { id: string }) => r.id)).toEqual([main.id]);
    expect(project.records.property.map((r: { id: string }) => r.id)).toContain(main.property_id);
    expect(project.records.property[0].location).toMatch(/^SRID=4326;POINT\(/);
    expect(project.records.photo.length).toBeGreaterThan(0);
    expect(project.records.estimate_version.length).toBeGreaterThan(0);
    expect(project.columns.photo.captured_at).toBe("timestamptz");
    expect(project.history.length).toBeGreaterThan(0);
    expect(project.audit.length).toBeGreaterThan(0);
    expect(project.people.length).toBeGreaterThan(0);
    for (const person of project.people) {
      expect(Object.keys(person).sort()).toEqual(["id", "membershipIds", "name", "role"]);
      expect(person.membershipIds.length).toBeGreaterThan(0);
      expect(person.membershipIds).toEqual([...person.membershipIds].sort());
      const mine = (await q("select id::text as id from membership where user_id = $1 and company_id = $2", [person.id, w.companyA])).map((r) => r.id);
      for (const m of person.membershipIds) expect(mine).toContain(m);
    }
    // Photos still on the phone are named, not silently dropped.
    const waiting = (await q("select count(*)::int as n from photo where project_id = $1 and (state <> 'synced' or blob_key is null)", [main.id]))[0].n as number;
    const named = project.leftOut.filter((l: { what: string }) => /not yet uploaded from the phone/.test(l.what));
    expect(named.length).toBe(waiting > 0 ? 1 : 0);
    if (waiting > 0) expect(named[0].what).toBe(`${waiting} photo(s) not yet uploaded from the phone`);
    // Rows are in id order, tables by name.
    expect(Object.keys(project.records)).toEqual(Object.keys(project.records).sort());
    for (const rows of Object.values(project.records) as Array<Array<{ id?: string }>>) {
      const ids = rows.map((r) => r.id).filter((x): x is string => typeof x === "string");
      expect(ids).toEqual([...ids].sort());
    }

    const photos = json(files, `${dir}/photos/photos.json`).photos as Array<{ id: string; file: string; sha256: string; bytes: number; stage: string; caption: string; cameraPose: string; inspectionLinks: unknown[] }>;
    const rows = await q("select id, stage, blob_key, sha256, size_bytes from photo where project_id = $1 and state = 'synced' and blob_key is not null order by id", [main.id]);
    expect(photos.map((p) => p.id).sort()).toEqual(rows.map((r) => r.id).sort());
    for (const r of rows) {
      const p = photos.find((x) => x.id === r.id)!;
      expect(p.file).toBe(`photos/${r.stage}/${r.id}.${p.file.split(".").pop()}`);
      const onDisk = readFileSync(join(w.blobDir, r.blob_key));
      expect(Buffer.from(files[`${dir}/${p.file}`]!).equals(onDisk)).toBe(true);
      expect(p.sha256).toBe(r.sha256);
      expect(p.bytes).toBe(Number(r.size_bytes));
      expect(p).toMatchObject({ caption: "not recorded", cameraPose: "not recorded" });
    }
    const linked = (await q("select photo_id, count(*)::int as n from inspection_photo where project_id = $1 group by 1", [main.id])).map((r) => [r.photo_id, r.n]);
    expect(photos.filter((p) => p.inspectionLinks.length > 0).map((p) => [p.id, p.inspectionLinks.length]).sort()).toEqual(linked.sort());
    expect(text(files, "csv/photos.csv").split("\r\n")[0]).toBe("job_number,project_id,photo_id,stage,section_id,captured_at,mime,bytes,sha256,file");

    const docs = json(files, `${dir}/documents/documents.json`).documents as Array<{ file: string; sha256: string; kind: string }>;
    expect(docs.length).toBeGreaterThan(0);
    for (const d of docs) expect(sha(files[`${dir}/${d.file}`]!)).toBe(d.sha256);
    expect(Object.keys(files).some((p) => p.startsWith(`${dir}/models/`))).toBe(true);
    expect(text(files, "README.md")).toContain("$file");

    // The same names the history route gives: the job's own history route returns the same rows.
    const route = await rt.request(w.ownerA, "GET", `/api/projects/${main.id}/history`);
    expect(project.history).toEqual(route.body.history);
  }, 120_000);

  it("holds no auth table, session, password hash, two-factor value or link token, and no other member's private notes", async () => {
    const files = unzip((await download(w.ownerA)).bytes);
    const banned = /^(auth_.*|session|account|verification|two_factor|membership|company|notification)$/;
    const secretKeys = new Set(["token_sha256", "token_hash", "password", "passwordHash", "twoFactorSecret", "backupCodes", "secret"]);
    const walk = (v: unknown, path: string) => {
      if (Array.isArray(v)) return v.forEach((x) => walk(x, path));
      if (v && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) {
          expect(secretKeys.has(k), `${path}: ${k}`).toBe(false);
          walk(x, path);
        }
      }
    };
    let jobs = 0;
    for (const path of Object.keys(files).filter((p) => p.endsWith("/project.json"))) {
      jobs += 1;
      const project = json(files, path);
      for (const t of Object.keys(project.records)) expect(banned.test(t), `${path}: ${t}`).toBe(false);
      for (const t of Object.keys(project.columns)) expect(banned.test(t), `${path}: ${t}`).toBe(false);
      walk(project, path);
      for (const a of project.audit) expect(banned.test(a.table_name), `${path}: audit ${a.table_name}`).toBe(false);
    }
    expect(jobs).toBeGreaterThan(1);
    // The link token hash is left out and named, wherever the table is in a job.
    const named = JSON.stringify(json(files, "bundle.json").leftOut);
    expect(named).toMatch(/other members' private notes, tasks and lists/);
  }, 60_000);

  it("holds the Owner's own notes, tasks and lists on a job, never a second member's, and the job's step log", async () => {
    const files = unzip((await download(w.ownerA)).bytes);
    const main = (await q("select p.id, p.job_number from project p join property pr on pr.id = p.property_id where p.sample and pr.address_line = '107 Sample Ct'"))[0];
    const project = json(files, `projects/P-${main.job_number}/project.json`);
    // The Owner's own notes on the job: the one the sample job made and the one added here, and nobody else's.
    expect(project.records.tool_note.map((r: { title: string }) => r.title).sort()).toEqual(["Sample: what this job is (Sample Court, version 2)", "owner note"]);
    expect(project.records.tool_task.map((r: { title: string }) => r.title)).toContain("owner task");
    expect(project.records.tool_list.map((r: { name: string }) => r.name)).toContain("owner list");
    for (const t of ["tool_note", "tool_task", "tool_list"]) for (const r of project.records[t]) expect(r.membership_id).toBe(w.ownerA.membershipId);
    const everything = [...Object.values(files)].map((b) => Buffer.from(b).toString("utf8")).join("\n");
    expect(everything).not.toContain("estimator private body");
    expect(everything).not.toContain("estimator note");
    expect(everything).not.toContain("estimator task");
    expect(project.records.notification).toBeUndefined();
    expect(project.records.project_step_entered.length).toBe((await q("select count(*)::int as n from project_step_entered where project_id = $1", [main.id]))[0].n);
  }, 60_000);

  it("holds, for every table with a project_id, as many rows of each sample job as the database does (the Owner's own private rows only, no notifications)", async () => {
    const files = unzip((await download(w.ownerA)).bytes);
    const manifest = json(files, "bundle.json");
    const tables = (await q("select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and a.attname = 'project_id' and a.attnum > 0 and not a.attisdropped order by 1")).map((r) => r.t as string);
    expect(tables).toEqual(expect.arrayContaining(["photo", "estimate_version", "project_step_entered", "tool_note", "tool_task"]));
    const checked: string[] = [];
    for (const p of manifest.projects as Array<{ projectId: string; path: string }>) {
      const project = json(files, `${p.path}/project.json`);
      const named = new Set((project.leftOut as Array<{ what: string }>).map((l) => l.what));
      for (const t of tables) {
        if (t === "notification" || named.has(`table ${t}`)) continue;
        const mine = ["tool_note", "tool_task"].includes(t) ? " and membership_id = $2" : "";
        const inDb = (await q(`select count(*)::int as n from "${t}" where project_id = $1${mine}`, mine ? [p.projectId, w.ownerA.membershipId] : [p.projectId]))[0].n as number;
        const inBundle = ((project.records[t] ?? []) as Array<{ project_id?: string }>).filter((r) => r.project_id === p.projectId).length;
        expect(inBundle, `${p.path}: ${t}`).toBe(inDb);
        if (inDb > 0) checked.push(t);
      }
    }
    expect(checked.length).toBeGreaterThan(10);
  }, 120_000);

  it("holds the same bytes twice, except bundle.json's export id and time; each export leaves its own audit row", async () => {
    const before = (await q("select count(*)::int as n from audit_event where action = 'export' and table_name = 'export' and after ->> 'bundle' = 'true'"))[0].n as number;
    const a = unzip((await download(w.ownerA)).bytes);
    const b = unzip((await download(w.ownerA)).bytes);
    expect(Object.keys(b)).toEqual(Object.keys(a));
    for (const path of Object.keys(a)) {
      if (path === "bundle.json") continue;
      expect(Buffer.from(b[path]!).equals(Buffer.from(a[path]!)), path).toBe(true);
    }
    const strip = (m: Record<string, unknown>) => ({ ...m, exportId: null, exportedAt: null });
    expect(strip(json(b, "bundle.json"))).toEqual(strip(json(a, "bundle.json")));
    expect(json(b, "bundle.json").exportId).not.toBe(json(a, "bundle.json").exportId);
    // The route writes the audit row just after the last byte, so it may land a moment after the download resolves.
    let after = await q("select after from audit_event where action = 'export' and table_name = 'export' and after ->> 'bundle' = 'true' order by id");
    for (let i = 0; i < 50 && after.length - before < 2; i++) {
      await new Promise((r) => setTimeout(r, 100));
      after = await q("select after from audit_event where action = 'export' and table_name = 'export' and after ->> 'bundle' = 'true' order by id");
    }
    expect(after.length - before).toBe(2);
    const last = after.at(-1)!.after;
    expect(last).toMatchObject({ bundle: true, scope: "sample", projects: json(a, "bundle.json").projects.length, files: Object.keys(a).length });
    expect((await q("select count(*)::int as n from audit_event where action = 'export' and table_name = 'export' and actor_user_id = $1", [w.ownerA.userId]))[0].n).toBeGreaterThan(0);
  }, 120_000);

  it("names jobs by id, and scope=all holds at least the sample jobs", async () => {
    const one = (await q("select id, job_number from project where sample order by job_number limit 1"))[0];
    const got = await download(w.ownerA, `?project=${one.id}`);
    expect(got.status).toBe(200);
    const manifest = json(unzip(got.bytes), "bundle.json");
    expect(manifest.choice).toEqual({ scope: "projects", projects: [one.id] });
    expect(manifest.projects.map((p: { projectId: string }) => p.projectId)).toEqual([one.id]);
    const all = json(unzip((await download(w.ownerA, "?scope=all")).bytes), "bundle.json");
    expect(all.choice).toEqual({ scope: "all" });
    expect(all.projects.length).toBe((await q("select count(*)::int as n from project where deleted_at is null"))[0].n);
  }, 120_000);

  it("writes the same bundle through the command, deletes its session, and refuses a person who is not an Owner or Admin", async () => {
    const sessions = (await q("select count(*)::int as n from auth_session"))[0].n;
    const out = join(house, "cli.zip");
    const done = await exportBundleCommand({ email: w.ownerA.email, out, sampleOnly: true }, { owner: w.pool, runtime: w.runtime });
    expect(done.path).toBe(out);
    const files = unzip(readFileSync(out));
    expect(done.bytes).toBe(readFileSync(out).length);
    expect(done.files).toBe(Object.keys(files).length);
    expect(json(files, "bundle.json").projects.length).toBe(done.projects);
    expect((await q("select count(*)::int as n from auth_session"))[0].n).toBe(sessions);
    await expect(exportBundleCommand({ email: w.estimatorA.email, out: join(house, "no.zip") }, { owner: w.pool, runtime: w.runtime })).rejects.toThrow(/not an Owner or Admin/);
    await expect(exportBundleCommand({ email: "nobody@nowhere.test", out: join(house, "no.zip") }, { owner: w.pool, runtime: w.runtime })).rejects.toThrow(/No account/);
    // A path that cannot be written is a plain message (not an uncaught crash), the session is still deleted and no file is left.
    const bad = join(house, "no", "such", "dir", "x.zip");
    await expect(exportBundleCommand({ email: w.ownerA.email, out: bad }, { owner: w.pool, runtime: w.runtime })).rejects.toThrow(/^Cannot write the bundle to .*x\.zip: the folder does not exist\.$/);
    expect(existsSync(bad)).toBe(false);
    expect((await q("select count(*)::int as n from auth_session"))[0].n).toBe(sessions);
  }, 120_000);

  it("makes no download (no start, no byte) when the choice is refused, so the error is plain JSON", async () => {
    const { writeBundle } = await import("../../server/bundle-export");
    const out = new PassThrough();
    let wrote = 0;
    out.on("data", (d: Buffer) => (wrote += d.length));
    let started = 0;
    const actor = { userId: w.ownerA.userId, companyId: w.companyA, membershipId: w.ownerA.membershipId, role: "owner_admin" as const, readinessGrant: false, internalCosts: true };
    await expect(writeBundle({ db: w.requests, blobs: (await import("../../server/blob")).localDiskStore(w.blobDir) }, actor as never, { scope: "projects", projectIds: ["00000000-0000-4000-8000-000000000000"] }, out, { onStart: () => void (started += 1) })).rejects.toMatchObject({ status: 404 });
    expect([wrote, started]).toEqual([0, 0]);
  }, 60_000);

  it("refuses a bundle past one zip before writing a byte", async () => {
    const { writeBundle } = await import("../../server/bundle-export");
    const { HttpError } = await import("../../server/authorize");
    await w.pool.query("alter table photo disable trigger user");
    const victim = (await q("select id, size_bytes from photo where state = 'synced' limit 1"))[0];
    try {
      await w.pool.query("update photo set size_bytes = 4000000000, bytes_received = 4000000000 where id = $1", [victim.id]);
      const out = new PassThrough();
      let wrote = 0;
      out.on("data", (d: Buffer) => (wrote += d.length));
      const actor = { userId: w.ownerA.userId, companyId: w.companyA, membershipId: w.ownerA.membershipId, role: "owner_admin" as const, readinessGrant: false, internalCosts: true };
      let started = 0;
      await expect(writeBundle({ db: w.requests, blobs: (await import("../../server/blob")).localDiskStore(w.blobDir) }, actor as never, { scope: "sample" }, out, { onStart: () => void (started += 1) })).rejects.toBeInstanceOf(HttpError);
      expect(wrote).toBe(0);
      expect(started).toBe(0);
    } finally {
      await w.pool.query("update photo set size_bytes = $2, bytes_received = $2 where id = $1", [victim.id, victim.size_bytes]);
      await w.pool.query("alter table photo enable trigger user");
    }
  }, 60_000);
});

describe.skipIf(!hasDatabase)("sample 7: a job signed with a returned file", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
  const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;
  beforeAll(async () => {
    w = await paymentApiWorld("bundle-sig");
    rt = await runtimeOn(w, { engineSettings: syntheticFull("bundle-sig"), ownerPool: w.pool });
  }, 300_000);
  afterAll(async () => {
    await rt?.close();
    await w?.close();
  });

  it("puts the returned signed file in signatures/ byte for byte, lists the signature, points the record at the file, and holds the agreement PDF in documents/", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const paper = signedPaper("bundle-signed");
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
    const up = await uploadReturn(w, agreement.id, paper);
    expect([200, 201], JSON.stringify(up.body)).toContain(up.status);
    const now = new Date().toISOString();
    const signed = await w.request(w.ownerA, "POST", `/api/agreements/${agreement.id}/signatures`, {
      idempotencyKey: key("signature"),
      projectContactId: p.owner.projectContactId,
      method: "pdf_returned",
      returnedFileId: up.body.file.id,
      signedAtStated: now,
      noticeAcknowledgedAt: now,
      contractSha256: agreement.hashes.contract,
      noticeSha256: agreement.hashes.notice,
    });
    expect(signed.status, JSON.stringify(signed.body)).toBe(201);

    const cookie = await rt.cookieFor(w.ownerA);
    const res = await fetch(`${rt.baseURL}/api/bundles?project=${p.projectId}`, { method: "POST", headers: { origin: rt.baseURL, cookie } });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const manifest = JSON.parse(Buffer.from(files["bundle.json"]!).toString("utf8"));
    expect(manifest.choice).toEqual({ scope: "projects", projects: [p.projectId] });
    expect(manifest.projects).toHaveLength(1);
    const dir: string = manifest.projects[0].path;
    const read = (path: string) => JSON.parse(Buffer.from(files[path]!).toString("utf8"));
    const text = (path: string) => Buffer.from(files[path]!).toString("utf8");

    // The database's own bytes of the returned file.
    const rows = await q("select id, bytes, sha256 from agreement_return_file where agreement_id = $1", [agreement.id]);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(Buffer.from(row.bytes).equals(paper)).toBe(true);

    // The record's cell is a $file pointing into signatures/, and bundle.json lists that file with the same hash.
    const project = read(`${dir}/project.json`);
    const record = project.records.agreement_return_file.find((r: { id: string }) => r.id === row.id);
    expect(record.bytes).toEqual({ $file: expect.stringMatching(/^signatures\/agreement_return_file-.+/), sha256: sha(paper), bytes: paper.length });
    const filePath = `${dir}/${record.bytes.$file}`;
    expect(Buffer.from(files[filePath]!).equals(Buffer.from(row.bytes))).toBe(true);
    const listed = manifest.files.find((f: { path: string }) => f.path === filePath);
    expect(listed).toMatchObject({ sha256: sha(paper), bytes: paper.length });
    expect(Object.keys(files).filter((f) => f.startsWith(`${dir}/signatures/agreement_return_file-`))).toEqual([filePath]);

    // signatures.json lists the agreement_signature row, as in the database.
    const sig = read(`${dir}/signatures/signatures.json`);
    const dbSigs = await q("select id, method from agreement_signature where agreement_id = $1", [agreement.id]);
    expect(dbSigs).toHaveLength(1);
    expect(sig.agreement_signature.map((s: { id: string }) => s.id)).toEqual(dbSigs.map((s) => s.id));
    expect(sig.agreement_signature[0]).toMatchObject({ method: "pdf_returned", returned_file_id: row.id });
    expect(sig.agreement_return_file.map((r: { id: string }) => r.id)).toEqual([row.id]);

    // documents/ holds the agreement PDF the Documents list shows the Owner, as the app serves it.
    const list = await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/documents`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const shown = (list.body.documents as Array<{ id: string; kind: string }>).filter((d) => d.kind === "agreement");
    expect(shown.length).toBeGreaterThan(0);
    const docs = read(`${dir}/documents/documents.json`).documents as Array<{ id: string; kind: string; file: string; sha256: string; bytes: number }>;
    const contract = docs.filter((d) => d.kind === "agreement");
    expect(contract.map((d) => d.id).sort()).toEqual(shown.map((d) => d.id).sort());
    const stored = (await q("select pdf, sha256 from agreement_document where agreement_id = $1 and kind = 'contract'", [agreement.id]))[0];
    for (const d of contract) {
      expect(d.file).toMatch(/\.pdf$/);
      expect(Buffer.from(files[`${dir}/${d.file}`]!).equals(Buffer.from(stored.pdf))).toBe(true);
      expect(d.sha256).toBe(stored.sha256);
      expect(sha(files[`${dir}/${d.file}`]!)).toBe(d.sha256);
    }
    for (const f of manifest.files) expect(sha(files[f.path]!), f.path).toBe(f.sha256);
    expect(manifest.changedSinceUpload).toEqual([]);

    // No secret anywhere in the job's project.json (records, audit before/after, history), though the job sent a signing link.
    const wholeText = text(`${dir}/project.json`);
    for (const secret of ["token_sha256", "token_hash", "password"]) expect(wholeText, secret).not.toContain(secret);
    expect(JSON.stringify(manifest.leftOut)).toMatch(/link token hash/);
    expect(manifest.appVersion).not.toBe("unknown");
    // bundle.json names who exported: the Owner who pressed the button (an added field of rooftec-bundle/1).
    expect(manifest.exportedBy).toEqual({ userId: w.ownerA.userId, membershipId: w.ownerA.membershipId });
  }, 120_000);
});

describe.skipIf(!hasDatabase)("sample 7: the project bundle of the whole sample court", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
  const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("bundle-court") });
    rt = await runtimeOn(w, { engineSettings: syntheticFull("bundle-court"), ownerPool: w.pool });
    expect((await rt.request(w.ownerA, "POST", "/api/areas", MISSOULA)).status).toBe(201);
    expect((await rt.request(w.ownerA, "POST", "/api/sample-job")).status).toBe(201);
  }, 300_000);
  afterAll(async () => {
    await rt?.close();
    await w?.close();
  });

  it("holds all twelve Sample Court jobs (sample 2e: every home is a project) with their photos, inspection links, models and documents, each file as hashed", async () => {
    const cookie = await rt.cookieFor(w.ownerA);
    const res = await fetch(`${rt.baseURL}/api/bundles`, { method: "POST", headers: { origin: rt.baseURL, cookie } });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const manifest = JSON.parse(Buffer.from(files["bundle.json"]!).toString("utf8"));
    expect(manifest.projects).toHaveLength(12);
    for (const f of manifest.files) expect(sha(files[f.path]!), f.path).toBe(f.sha256);
    const main = manifest.projects.find((p: { address: string }) => p.address.startsWith("107 Sample Ct"));
    const photos = JSON.parse(Buffer.from(files[`${main.path}/photos/photos.json`]!).toString("utf8")).photos as Array<{ inspectionLinks: unknown[] }>;
    expect(photos).toHaveLength(57);
    expect(photos.reduce((n, p) => n + p.inspectionLinks.length, 0)).toBe(16);
    expect(Object.keys(files).filter((p) => p.startsWith(`${main.path}/models/`)).length).toBeGreaterThan(0);
    expect(Object.keys(files).filter((p) => p.startsWith(`${main.path}/documents/`) && p.endsWith(".pdf")).length).toBeGreaterThan(0);
    expect(manifest.changedSinceUpload).toEqual([]);
  }, 240_000);

  it("keeps a repeat job under its own job number, folder and address, though its repeat_of points at a job with a lower id", async () => {
    const [first, second] = await q("select p.id, p.job_number, p.property_id, p.company_id, p.accountable_user_id, pr.address_line from project p join property pr on pr.id = p.property_id where p.sample order by p.job_number limit 2");
    // The repeat job: the highest possible id text, its own property (the second job's), repeat_of the first job.
    const repeatId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    expect(first.id < repeatId && first.property_id !== second.property_id).toBe(true);
    await q(
      `insert into project (id, company_id, property_id, work_type, repeat_of, idempotency_key, lead_source, accountable_user_id, next_action, next_action_due)
       select $1, company_id, $2, work_type, $3, 'repeat-job-bundle-test', lead_source, accountable_user_id, 'Call back', current_date from project where id = $3`,
      [repeatId, second.property_id, first.id],
    );
    const repeat = (await q("select id, job_number from project where id = $1", [repeatId]))[0];
    const cookie = await rt.cookieFor(w.ownerA);
    const res = await fetch(`${rt.baseURL}/api/bundles?project=${repeatId}`, { method: "POST", headers: { origin: rt.baseURL, cookie } });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const manifest = JSON.parse(Buffer.from(files["bundle.json"]!).toString("utf8"));
    expect(manifest.projects).toHaveLength(1);
    expect(manifest.projects[0]).toMatchObject({ projectId: repeatId, jobNumber: `P-${repeat.job_number}`, path: `projects/P-${repeat.job_number}` });
    expect(manifest.projects[0].address).toContain(second.address_line);
    const project = JSON.parse(Buffer.from(files[`projects/P-${repeat.job_number}/project.json`]!).toString("utf8"));
    expect(project).toMatchObject({ projectId: repeatId, jobNumber: repeat.job_number });
    expect(project.summary.jobNumber).toBe(`P-${repeat.job_number}`);
    expect(project.summary.address).toContain(second.address_line);
    // The job it repeats comes in as a foreign-key row, never as this job's own identity.
    expect(project.records.project.map((r: { id: string }) => r.id)).toContain(first.id);
    const csv = Buffer.from(files["csv/projects.csv"]!).toString("utf8").split("\r\n");
    expect(csv[1]).toContain(`P-${repeat.job_number},${repeatId}`);
    expect(Object.keys(files).some((p) => p.startsWith(`projects/P-${first.job_number}/`))).toBe(false);
  }, 120_000);
});
