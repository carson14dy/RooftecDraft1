import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { PHOTO_MAX_BYTES } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blobStoreFromEnv } from "../../server/blob";
import { type FakeBucket, roleEnv, startFakeBucket } from "../support/fake-bucket";
import { attemptWithMessage } from "./agreement-helpers";
import { asMember } from "./payment-sql-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";

// A28 S1: a job's model file. The Owner or an Admin attaches one PNG, JPEG or WebP picture; the bytes go to the blob store under the
// company's content-addressed key (never git); a replacement ends the earlier row and keeps it. Every byte here is generated.
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const png = (size = 600) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(size)]);
const jpeg = (size = 600) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(size), Buffer.from([0xff, 0xd9])]);
const webp = (size = 600) => Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP"), randomBytes(size)]);
const keyOf = (companyId: string, hash: string) => `companies/${companyId}/photos/${hash.slice(0, 2)}/${hash}`;
const headers = (type: string, name = "house.png") => ({ "content-type": type, "x-rooftec-file-name": encodeURIComponent(name) });

describe.skipIf(!hasDatabase)("A28 S1: the model file, disk store", () => {
  let w: World;
  let admin: Member;
  let pm: Member;
  let sales: Member;
  let gc: Member;
  let projectId: string;

  beforeAll(async () => {
    w = await createWorld();
    // Another Owner/Admin seat (not the marked Owner).
    admin = await w.addMember(w.companyA, "owner_admin", "admin-a28@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a28@company-a.test");
    sales = w.estimatorA;
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a28@company-a.test");
    projectId = (await newProject(w, w.ownerA, "1 Synthetic Model Way")).projectId;
  });
  afterAll(async () => {
    await w?.close();
  });

  const attach = (m: Member | null, bytes: Uint8Array, type = "image/png", name = "house.png", id = projectId) =>
    w.send(m, "POST", `/api/projects/${id}/model-file`, bytes, headers(type, name));
  const rows = async (id = projectId) => (await w.pool.query("select * from job_model_file where project_id = $1 order by attached_at, id", [id])).rows;

  it("refuses the Project manager, Sales, the General contractor, Crew and a stranger, and writes nothing", async () => {
    const bytes = png();
    for (const [who, m] of [["project manager", pm], ["Sales", sales], ["General contractor", gc], ["Crew", w.crewA]] as const) {
      const r = await attach(m, bytes);
      expect(r.status, who).toBe(403);
    }
    expect((await attach(null, bytes)).status).toBe(401);
    expect(await rows()).toHaveLength(0);
    expect(existsSync(join(w.blobDir, keyOf(w.companyA, sha(bytes))))).toBe(false);
  });

  it("accepts the Owner and an Admin; the bytes are a blob under the company's key, not a tracked file", async () => {
    const bytes = png(900);
    const r = await attach(w.ownerA, bytes, "image/png", "front.png");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ created: true, modelFile: { sha256: sha(bytes), byteSize: bytes.length, fileName: "front.png", mediaType: "image/png", attachedBy: w.ownerA.userId } });
    expect(JSON.stringify(r.body)).not.toContain("companies/"); // the key stays on the server
    const key = keyOf(w.companyA, sha(bytes));
    const [row] = await rows();
    expect(row.blob_key).toBe(key);
    expect(readFileSync(join(w.blobDir, key)).equals(bytes)).toBe(true);
    // Never in the repository: no tracked path carries the key or the hash, and the blob folder is outside the tree.
    const tracked = execFileSync("git", ["ls-files"], { cwd: join(__dirname, "../.."), maxBuffer: 64 * 1024 * 1024 }).toString();
    expect(tracked).not.toContain(sha(bytes));
    expect(tracked).not.toContain(key);
    expect(w.blobDir.startsWith(join(__dirname, "../.."))).toBe(false);

    const second = await attach(admin, jpeg(), "image/jpeg", "side.jpg");
    expect(second.status, JSON.stringify(second.body)).toBe(201);
  });

  it("a second attach ends the first row and keeps it: two or more rows, one live; the same file again changes nothing", async () => {
    const p = (await newProject(w, w.ownerA, "2 Synthetic Model Way")).projectId;
    const a = png();
    const b = webp();
    expect((await attach(w.ownerA, a, "image/png", "a.png", p)).status).toBe(201);
    const again = await attach(w.ownerA, a, "image/png", "a-again.png", p);
    expect(again).toMatchObject({ status: 200, body: { created: false, modelFile: { fileName: "a.png" } } });
    expect(await rows(p)).toHaveLength(1);
    const r = await attach(admin, b, "image/webp", "b.webp", p);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const all = await rows(p);
    expect(all).toHaveLength(2);
    expect(all.filter((x) => x.ended_at === null)).toHaveLength(1);
    const ended = all.find((x) => x.ended_at !== null)!;
    expect(ended).toMatchObject({ sha256: sha(a), ended_by: admin.userId });
    expect(all.find((x) => x.ended_at === null)).toMatchObject({ sha256: sha(b), media_type: "image/webp" });
    // The earlier bytes are still in the store.
    expect(existsSync(join(w.blobDir, keyOf(w.companyA, sha(a))))).toBe(true);
    // The database refuses a delete and any change but the ending, even for the owner's pool of rows (the trigger holds for every role).
    await expect(w.pool.query("delete from job_model_file where id = $1", [ended.id])).rejects.toThrow();
    await expect(w.pool.query("update job_model_file set file_name = 'x' where id = $1", [ended.id])).rejects.toThrow();
    await expect(w.pool.query("update job_model_file set ended_at = null, ended_by = null where id = $1", [ended.id])).rejects.toThrow();
    // Audited.
    const audit = await w.pool.query("select action from audit_event where table_name = 'job_model_file' and record_id = $1 order by id", [ended.id]);
    expect(audit.rows.map((x) => x.action)).toEqual(["insert", "update"]);
  });

  it("reads the type from the bytes, never the name: a PDF or text named .png is refused, and a wrong claim too", async () => {
    const p = (await newProject(w, w.ownerA, "3 Synthetic Model Way")).projectId;
    const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(200)]);
    expect([415, 400]).toContain((await attach(w.ownerA, pdf, "image/png", "model.png", p)).status);
    expect((await attach(w.ownerA, Buffer.from("just some text, not a picture at all"), "image/png", "model.png", p)).status).toBe(415);
    expect((await attach(w.ownerA, pdf, "application/pdf", "model.pdf", p)).status).toBeGreaterThanOrEqual(400);
    // A PNG sent as image/jpeg is stored as what its bytes are.
    const r = await attach(w.ownerA, png(), "image/jpeg", "really.jpg", p);
    expect(r.body.modelFile.mediaType).toBe("image/png");
    // A hash that does not match the bytes.
    const bad = await w.send(w.ownerA, "POST", `/api/projects/${p}/model-file`, jpeg(), { ...headers("image/jpeg"), "x-rooftec-sha256": "0".repeat(64) });
    expect(bad.status).toBe(400);
    expect(await rows(p)).toHaveLength(1);
  });

  it("refuses a file over the cap (PHO-3, the photo cap from the constants) before reading it", async () => {
    const r = await w.send(w.ownerA, "POST", `/api/projects/${projectId}/model-file`, png(PHOTO_MAX_BYTES + 100), headers("image/png"));
    expect(r.status).toBe(413);
  });

  it("is refused while the Owner previews someone (View as: read only), for a member whose access ended, and on a deleted job; the confirm too", async () => {
    const before = (await rows()).length;
    const gone = (await newProject(w, w.ownerA, "5 Synthetic Model Way")).projectId;
    await w.pool.query("update project set status = 'retired', retirement_reason = 'duplicate', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone, w.ownerA.userId]);
    const confirm = (m: Member, id = projectId) => w.request(m, "POST", `/api/projects/${id}/model-file/confirm`, { mime: "image/png", sizeBytes: 600, sha256: "0".repeat(64), fileName: "x.png" });
    // View as: refused before any handler by the one middleware ahead of every route (server/view-as.ts), so the previewed person's name shows.
    await w.pool.query(`update auth_user set name = 'Gabe' where id = $1`, [sales.userId]);
    expect((await w.request(w.ownerA, "POST", "/api/view-as", { membershipId: sales.membershipId })).status).toBe(200);
    try {
      const a = await attach(w.ownerA, png(), "image/png", "view.png");
      expect([a.status, a.body.error, a.body.message]).toEqual([403, "view_as_read_only", "Viewing as Gabe: read only"]);
      const c = await confirm(w.ownerA);
      expect([c.status, c.body.error]).toEqual([403, "view_as_read_only"]);
      expect((await w.request(w.ownerA, "GET", `/api/projects/${projectId}/model-file`)).status).toBe(200); // reads are still the preview's reads
    } finally {
      expect((await w.request(w.ownerA, "DELETE", "/api/view-as")).status).toBe(200);
    }
    // Access ended: the Admin's session ends with the membership, so the write is a 401 and writes nothing.
    const leaver = await w.addMember(w.companyA, "owner_admin", "leaver-a28@company-a.test");
    expect((await w.request(w.ownerA, "DELETE", `/api/members/${leaver.membershipId}`)).status).toBe(200);
    expect((await attach(leaver, png(), "image/png", "left.png")).status).toBe(401);
    expect((await confirm(leaver)).status).toBe(401);
    // A deleted job: the Owner's write is a 404 (not found); the S3 store's register and confirm on one are in the next describe.
    expect((await attach(w.ownerA, png(), "image/png", "gone.png", gone)).status).toBe(404);
    expect(await rows(gone)).toHaveLength(0);
    expect(await rows()).toHaveLength(before);
  });

  it("another company's job and a deleted job answer 404; so does a stranger's read", async () => {
    const theirs = (await newProject(w, w.ownerB, "9 Synthetic Other Way")).projectId;
    expect((await attach(w.ownerA, png(), "image/png", "x.png", theirs)).status).toBe(404);
    expect((await w.request(w.ownerA, "GET", `/api/projects/${theirs}/model-file`)).status).toBe(404);
    expect((await w.fetchBytes(w.ownerA, `/api/projects/${theirs}/model-file/content`)).status).toBe(404);
    expect((await attach(w.ownerA, png(), "image/png", "x.png", "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    const gone = (await newProject(w, w.ownerA, "4 Synthetic Model Way")).projectId;
    await w.pool.query("update project set status = 'retired', retirement_reason = 'duplicate', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone, w.ownerA.userId]);
    expect((await attach(w.ownerA, png(), "image/png", "x.png", gone)).status).toBe(404);
    expect(await rows(gone)).toHaveLength(0);
  });

  it("the record and the bytes go to anyone who may open the job; null before one is attached", async () => {
    const p = (await newProject(w, w.ownerA, "5 Synthetic Model Way")).projectId;
    for (const m of [w.ownerA, admin, pm, sales, gc]) {
      expect(await w.request(m, "GET", `/api/projects/${p}/model-file`), "before").toMatchObject({ status: 200, body: { modelFile: null } });
    }
    expect((await w.fetchBytes(w.ownerA, `/api/projects/${p}/model-file/content`)).status).toBe(404);
    const bytes = jpeg(2000);
    expect((await attach(w.ownerA, bytes, "image/jpeg", "m.jpg", p)).status).toBe(201);
    for (const m of [w.ownerA, admin, pm, sales, gc]) {
      const rec = await w.request(m, "GET", `/api/projects/${p}/model-file`);
      expect(rec.status).toBe(200);
      expect(rec.body.modelFile).toMatchObject({ sha256: sha(bytes), fileName: "m.jpg", mediaType: "image/jpeg", attachedByName: expect.any(String) });
      expect(JSON.stringify(rec.body)).not.toContain("companies/");
      const content = await w.fetchBytes(m, `/api/projects/${p}/model-file/content`);
      expect(content.status).toBe(200);
      expect(content.headers.get("content-type")).toBe("image/jpeg");
      expect(content.headers.get("x-content-type-options")).toBe("nosniff");
      expect(content.bytes.equals(bytes)).toBe(true);
    }
    // Crew only on a job assigned to them.
    expect((await w.request(w.crewA, "GET", `/api/projects/${p}/model-file`)).status).toBe(404);
    expect([200, 201]).toContain((await w.request(w.ownerA, "POST", `/api/projects/${p}/crew`, { userId: w.crewA.userId })).status);
    expect((await w.request(w.crewA, "GET", `/api/projects/${p}/model-file`)).status).toBe(200);
    expect((await w.fetchBytes(w.crewA, `/api/projects/${p}/model-file/content`)).status).toBe(200);
    expect((await w.request(null, "GET", `/api/projects/${p}/model-file`)).status).toBe(401);
  });

  it("the database itself refuses a model file inserted or ended by anyone but an active Owner or Admin (second layer, migration 100)", async () => {
    const p = (await newProject(w, w.ownerA, "7 Synthetic Model Way")).projectId;
    const hash = sha(Buffer.from("db-guard"));
    const ins = `insert into job_model_file (company_id, project_id, blob_key, sha256, byte_size, file_name, media_type, attached_by)
                 values ($1, $2, $3, $4, 100, 'x.png', 'image/png', $5)`;
    const params = (m: Member) => [w.companyA, p, `companies/${w.companyA}/photos/aa/${hash}`, hash, m.userId];
    for (const [who, m] of [["project manager", pm], ["Sales", sales], ["General contractor", gc], ["Crew", w.crewA]] as const) {
      expect(await asMember(w, m, (c) => attemptWithMessage(c, ins, params(m))), who).toMatch(/^42501: only an active Owner\/Admin attaches a model file/);
    }
    // An Owner or an Admin may, but only in their own name.
    expect(await asMember(w, admin, (c) => attemptWithMessage(c, ins, params(admin)))).toBe("no error");
    expect(await asMember(w, admin, (c) => attemptWithMessage(c, ins, params(pm)))).toMatch(/^42501: /);
    expect(await rows(p)).toHaveLength(0);
    // Ending a live row is the Owner's or an Admin's too: a Project manager's direct update is refused.
    expect((await attach(w.ownerA, png(), "image/png", "live.png", p)).status).toBe(201);
    const live = (await rows(p))[0];
    expect(await asMember(w, pm, (c) => attemptWithMessage(c, "update job_model_file set ended_by = $2, ended_at = now() where id = $1", [live.id, pm.userId]))).toMatch(/^42501: only an active Owner\/Admin ends a model file/);
    expect(await asMember(w, admin, (c) => attemptWithMessage(c, "update job_model_file set ended_by = $2, ended_at = now() where id = $1", [live.id, admin.userId]))).toBe("no error");
    expect((await rows(p))[0].ended_at).toBeNull();
  });

  it("the company export lists the table and carries the bytes by row, ended rows too", async () => {
    const p = (await newProject(w, w.ownerA, "6 Synthetic Model Way")).projectId;
    const a = png(300);
    const b = jpeg(300);
    expect((await attach(w.ownerA, a, "image/png", "one.png", p)).status).toBe(201);
    expect((await attach(w.ownerA, b, "image/jpeg", "two.jpg", p)).status).toBe(201);
    const ids = (await rows(p)).map((r) => r.id as string);
    const { planExport, streamExport } = await import("../../server/export");
    const { withTenant } = await import("../../server/db");
    const plan = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
      planExport(c, { userId: w.ownerA.userId, schemaVersion: "test", names: async () => new Map() }),
    );
    expect(plan.fileEntries.map((f) => f.table)).toContain("job_model_file");
    const docs = (plan.jobDocuments ?? []).filter((d) => ids.includes(d.id));
    expect(docs.map((d) => d.path).sort()).toEqual(ids.map((id, n) => `model-files/${p}/${id}.${n === 0 ? "png" : "jpg"}`).sort());
    expect(docs.map((d) => d.sha256).sort()).toEqual([sha(a), sha(b)].sort());
    expect(typeof streamExport).toBe("function");
  });
});

describe.skipIf(!hasDatabase)("A28 S1: the model file, S3 store (upload link and confirm)", () => {
  let w: World;
  let bucket: FakeBucket;
  let projectId: string;
  const saved: Record<string, string | undefined> = {};
  const ENV = ["AWS_CONTAINER_CREDENTIALS_FULL_URI", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE"];

  beforeAll(async () => {
    bucket = await startFakeBucket();
    for (const k of ENV) saved[k] = process.env[k];
    for (const k of ENV) delete process.env[k];
    process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI = roleEnv(bucket).AWS_CONTAINER_CREDENTIALS_FULL_URI;
    w = await createWorld({ blobs: blobStoreFromEnv(roleEnv(bucket)) });
    projectId = (await newProject(w, w.ownerA, "1 Synthetic S3 Model Way")).projectId;
  });
  afterAll(async () => {
    await w?.close();
    await bucket?.close();
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  const body = (bytes: Uint8Array, over: Record<string, unknown> = {}) => ({ sha256: sha(bytes), sizeBytes: bytes.length, mime: "image/png", fileName: "s3.png", ...over });
  const put = (link: { method: string; url: string; headers: Record<string, string> }, bytes: Uint8Array) => fetch(link.url, { method: link.method, headers: link.headers, body: new Uint8Array(bytes) });

  it("a link, a send and a confirm make one live row on the bucket's own key; the others are refused", async () => {
    const bytes = png(40_000);
    const path = `/api/projects/${projectId}/model-file`;
    for (const m of [w.crewA, w.estimatorA]) expect((await w.request(m, "POST", path, body(bytes))).status).toBe(403);
    expect((await w.request(w.crewA, "POST", `${path}/confirm`, body(bytes))).status).toBe(403);
    const reg = await w.request(w.ownerA, "POST", path, body(bytes));
    expect(reg.status, JSON.stringify(reg.body)).toBe(200);
    const key = keyOf(w.companyA, sha(bytes));
    expect(decodeURIComponent(new URL(reg.body.upload.url).pathname)).toBe(`/${bucket.bucket}/${key}`);
    // Not sent yet: the confirm refuses and no row exists.
    expect((await w.request(w.ownerA, "POST", `${path}/confirm`, body(bytes))).status).toBe(409);
    expect((await put(reg.body.upload, bytes)).status).toBe(200);
    const done = await w.request(w.ownerA, "POST", `${path}/confirm`, body(bytes));
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect((await w.pool.query("select blob_key from job_model_file where project_id = $1 and ended_at is null", [projectId])).rows).toEqual([{ blob_key: key }]);
    expect(bucket.objects.get(key)?.bytes.equals(bytes)).toBe(true);
    // The same file again is a replay, and a register for it answers with the live record, no link.
    expect((await w.request(w.ownerA, "POST", `${path}/confirm`, body(bytes))).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", path, body(bytes))).body).toMatchObject({ created: false, modelFile: { sha256: sha(bytes) } });
    // Read back through the app, streamed from the bucket.
    const got = await w.fetchBytes(w.ownerA, `${path}/content`);
    expect(got.status).toBe(200);
    expect(got.bytes.equals(bytes)).toBe(true);
    // A replacement ends the first row.
    const next = webp(3000);
    const reg2 = await w.request(w.ownerA, "POST", path, body(next, { mime: "image/webp" }));
    expect((await put(reg2.body.upload, next)).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", `${path}/confirm`, body(next, { mime: "image/webp" }))).status).toBe(201);
    const all = (await w.pool.query("select ended_at from job_model_file where project_id = $1", [projectId])).rows;
    expect(all).toHaveLength(2);
    expect(all.filter((r) => r.ended_at === null)).toHaveLength(1);
  });

  it("a deleted job: the register and the confirm answer 404 and make no link and no row", async () => {
    const gone = (await newProject(w, w.ownerA, "6 Synthetic S3 Model Way")).projectId;
    await w.pool.query("update project set status = 'retired', retirement_reason = 'duplicate', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone, w.ownerA.userId]);
    const bytes = png(900);
    const path = `/api/projects/${gone}/model-file`;
    expect((await w.request(w.ownerA, "POST", path, body(bytes))).status).toBe(404);
    expect((await w.request(w.ownerA, "POST", `${path}/confirm`, body(bytes))).status).toBe(404);
    expect((await w.pool.query("select 1 from job_model_file where project_id = $1", [gone])).rows).toHaveLength(0);
  });

  it("the confirm refuses a wrong size, wrong bytes and a non-image in the bucket; a bad request makes no link", async () => {
    const path = `/api/projects/${projectId}/model-file`;
    const bytes = png(2000);
    const reg = await w.request(w.ownerA, "POST", path, body(bytes));
    expect((await put(reg.body.upload, bytes)).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", `${path}/confirm`, body(bytes, { sizeBytes: bytes.length + 1 }))).status).toBe(422);
    // A non-image under its own hash: the bucket accepts the bytes, the confirm refuses the type.
    const text = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(500)]);
    const regText = await w.request(w.ownerA, "POST", path, body(text));
    expect((await put(regText.body.upload, text)).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", `${path}/confirm`, body(text))).status).toBe(415);
    expect((await w.request(w.ownerA, "POST", path, body(bytes, { mime: "application/pdf" }))).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", path, body(bytes, { sizeBytes: PHOTO_MAX_BYTES + 1 }))).status).toBe(413);
    expect((await w.request(w.ownerA, "POST", path, body(bytes, { sha256: "xyz" }))).status).toBe(400);
    expect((await w.pool.query("select 1 from job_model_file where sha256 = $1", [sha(text)])).rows).toHaveLength(0);
  });
});
