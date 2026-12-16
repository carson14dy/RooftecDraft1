import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { exportBundleCommand } from "../../server/app";
import { setSampleHouseDir } from "../../server/sample-job";
import { syntheticFull } from "./quote-helpers";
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
    for (const person of project.people) expect(Object.keys(person).sort()).toEqual(["id", "name", "role"]);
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

  it("holds no auth table, session, password hash, two-factor value or link token, and the Owner's private notes stay out", async () => {
    const files = unzip((await download(w.ownerA)).bytes);
    const banned = /^(auth_.*|session|account|verification|two_factor|membership|company|tool_note|tool_task|tool_list|notification)$/;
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
    expect(named).toMatch(/private notes/);
  }, 60_000);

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
    const after = await q("select after from audit_event where action = 'export' and table_name = 'export' and after ->> 'bundle' = 'true' order by id");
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
    expect((await q("select count(*)::int as n from auth_session"))[0].n).toBe(sessions);
  }, 120_000);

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
      await expect(writeBundle({ db: w.requests, blobs: (await import("../../server/blob")).localDiskStore(w.blobDir) }, actor as never, { scope: "sample" }, out)).rejects.toBeInstanceOf(HttpError);
      expect(wrote).toBe(0);
    } finally {
      await w.pool.query("update photo set size_bytes = $2, bytes_received = $2 where id = $1", [victim.id, victim.size_bytes]);
      await w.pool.query("alter table photo enable trigger user");
    }
  }, 60_000);
});

describe.skipIf(!hasDatabase)("sample 7: the project bundle of the whole sample court", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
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

  it("holds all eight jobs with their photos, inspection links, models and documents, each file as hashed", async () => {
    const cookie = await rt.cookieFor(w.ownerA);
    const res = await fetch(`${rt.baseURL}/api/bundles`, { method: "POST", headers: { origin: rt.baseURL, cookie } });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const manifest = JSON.parse(Buffer.from(files["bundle.json"]!).toString("utf8"));
    expect(manifest.projects).toHaveLength(8);
    for (const f of manifest.files) expect(sha(files[f.path]!), f.path).toBe(f.sha256);
    const main = manifest.projects.find((p: { address: string }) => p.address.startsWith("107 Sample Ct"));
    const photos = JSON.parse(Buffer.from(files[`${main.path}/photos/photos.json`]!).toString("utf8")).photos as Array<{ inspectionLinks: unknown[] }>;
    expect(photos).toHaveLength(57);
    expect(photos.reduce((n, p) => n + p.inspectionLinks.length, 0)).toBe(16);
    expect(Object.keys(files).filter((p) => p.startsWith(`${main.path}/models/`)).length).toBeGreaterThan(0);
    expect(Object.keys(files).filter((p) => p.startsWith(`${main.path}/documents/`) && p.endsWith(".pdf")).length).toBeGreaterThan(0);
    expect(manifest.changedSinceUpload).toEqual([]);
  }, 240_000);
});
