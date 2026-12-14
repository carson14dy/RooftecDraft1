import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blobStoreFromEnv, KEY, photoKey } from "../../server/blob";
import { type FakeBucket, roleEnv, startFakeBucket } from "../support/fake-bucket";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";

// A60a: a new original is stored under its job's area, `companies/<co>/areas/<area>/photos/<aa>/<sha>`; a job with no area keeps the
// older shape, and an upload link issued before areas (the older key) is still found by confirm. Every byte is generated.
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const jpeg = (size: number) => {
  const b = randomBytes(size);
  b.set([0xff, 0xd8, 0xff, 0xe0], 0);
  b.set([0xff, 0xd9], size - 2);
  return b;
};
const png = (size = 600) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(size)]);
const AREA = { name: "Missoula, MT", state: "MT", time_zone: "America/Denver" };
const addArea = async (w: World, companyId: string): Promise<string> =>
  (
    await w.pool.query<{ id: string }>(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default)
       values ($1, $2, $3, $4, -113.994, 46.872, 11.5, st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), true) returning id`,
      [companyId, AREA.name, AREA.state, AREA.time_zone],
    )
  ).rows[0]!.id;

describe("A60a: the blob key", () => {
  const co = randomUUID();
  const area = randomUUID();
  const hash = "ab" + "0".repeat(62);
  it("carries the area when known and keeps the older shape without one; the disk store accepts both", () => {
    expect(photoKey(co, hash)).toBe(`companies/${co}/photos/ab/${hash}`);
    expect(photoKey(co, hash, null)).toBe(`companies/${co}/photos/ab/${hash}`);
    expect(photoKey(co, hash, area)).toBe(`companies/${co}/areas/${area}/photos/ab/${hash}`);
    expect(KEY.test(photoKey(co, hash))).toBe(true);
    expect(KEY.test(photoKey(co, hash, area))).toBe(true);
    expect(KEY.test(`companies/${co}/areas/../photos/ab/${hash}`)).toBe(false);
    expect(KEY.test(`companies/${co}/areas/x/photos/ab/${hash}`)).toBe(false);
    expect(() => photoKey(co, hash, "not-a-uuid")).toThrow();
  });
});

describe.skipIf(!hasDatabase)("A60a: disk store, a world with an area", () => {
  let w: World;
  let areaId: string;
  beforeAll(async () => {
    w = await createWorld();
    areaId = await addArea(w, w.companyA);
  }, 120_000);
  afterAll(async () => w?.close());

  it("stores a photo and a model file under areas/<id>/, and a company with no area keeps the older shape", async () => {
    const p = await newProject(w, w.ownerA, "1 Synthetic Key Way", { lat: 46.872, lng: -113.994 });
    expect((await w.pool.query("select area_id from project where id = $1", [p.projectId])).rows[0].area_id).toBe(areaId);
    await w.request(w.ownerA, "POST", `/api/projects/${p.projectId}/crew`, { userId: w.crewA.userId });
    const bytes = jpeg(5000);
    const meta = { id: randomUUID(), projectId: p.projectId, stage: "before_work", capturedAt: new Date(Date.now() - 60_000).toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: sha(bytes) };
    expect((await w.request(w.crewA, "POST", "/api/photos", meta)).status).toBe(201);
    const put = await w.send(w.crewA, "PUT", `/api/photos/${meta.id}/content`, bytes, { "content-type": "application/octet-stream", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const row = (await w.pool.query("select blob_key, area_id from photo where id = $1", [meta.id])).rows[0];
    expect(row).toEqual({ blob_key: `companies/${w.companyA}/areas/${areaId}/photos/${meta.sha256.slice(0, 2)}/${meta.sha256}`, area_id: areaId });
    const back = await w.fetchBytes(w.ownerA, `/api/photos/${meta.id}/original`);
    expect(back.status).toBe(200);
    expect(sha(back.bytes)).toBe(meta.sha256);

    const model = png(900);
    const m = await w.send(w.ownerA, "POST", `/api/projects/${p.projectId}/model-file`, model, { "content-type": "image/png", "x-rooftec-file-name": "house.png" });
    expect(m.status, JSON.stringify(m.body)).toBe(201);
    const mk = (await w.pool.query("select blob_key, area_id from job_model_file where project_id = $1", [p.projectId])).rows[0];
    expect(mk).toEqual({ blob_key: `companies/${w.companyA}/areas/${areaId}/photos/${sha(model).slice(0, 2)}/${sha(model)}`, area_id: areaId });
    expect(existsSync(join(w.blobDir, mk.blob_key))).toBe(true);

    // Company B has no area: its job and its file keep the older key shape.
    const pb = await newProject(w, w.ownerB, "1 Synthetic Key Way");
    expect((await w.pool.query("select area_id from project where id = $1", [pb.projectId])).rows[0].area_id).toBeNull();
    const mb = await w.send(w.ownerB, "POST", `/api/projects/${pb.projectId}/model-file`, model, { "content-type": "image/png" });
    expect(mb.status, JSON.stringify(mb.body)).toBe(201);
    expect((await w.pool.query("select blob_key from job_model_file where project_id = $1", [pb.projectId])).rows[0].blob_key).toBe(`companies/${w.companyB}/photos/${sha(model).slice(0, 2)}/${sha(model)}`);
  });
});

describe.skipIf(!hasDatabase)("A60a: S3 store, a world with an area", () => {
  let w: World;
  let bucket: FakeBucket;
  let areaId: string;
  const saved: Record<string, string | undefined> = {};
  const ENV = ["AWS_CONTAINER_CREDENTIALS_FULL_URI", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE"];
  beforeAll(async () => {
    bucket = await startFakeBucket();
    for (const k of ENV) saved[k] = process.env[k];
    for (const k of ENV) delete process.env[k];
    process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI = roleEnv(bucket).AWS_CONTAINER_CREDENTIALS_FULL_URI;
    w = await createWorld({ blobs: blobStoreFromEnv(roleEnv(bucket)) });
    areaId = await addArea(w, w.companyA);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
    await bucket?.close();
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  const areaKey = (company: string, h: string) => `companies/${company}/areas/${areaId}/photos/${h.slice(0, 2)}/${h}`;
  const legacyKey = (company: string, h: string) => `companies/${company}/photos/${h.slice(0, 2)}/${h}`;
  const putObject = (key: string, bytes: Uint8Array) => bucket.objects.set(key, { bytes: Buffer.from(bytes), checksum: createHash("sha256").update(bytes).digest("base64"), puts: 1 });
  const photoMeta = (projectId: string, bytes: Uint8Array) => ({ id: randomUUID(), projectId, stage: "before_work", capturedAt: new Date(Date.now() - 60_000).toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: sha(bytes) });

  it("signs the link for the area key and confirms there; confirm still finds an upload made to the older key", async () => {
    const p = await newProject(w, w.ownerA, "1 Synthetic Link Way", { lat: 46.872, lng: -113.994 });
    const owner: Member = w.ownerA;

    const fresh = jpeg(6000);
    const a = photoMeta(p.projectId, fresh);
    const regA = await w.request(owner, "POST", "/api/photos", a);
    expect(regA.status).toBe(201);
    expect(decodeURIComponent(new URL(regA.body.upload.url).pathname)).toBe(`/${bucket.bucket}/${areaKey(w.companyA, a.sha256)}`);
    expect((await fetch(regA.body.upload.url, { method: "PUT", headers: regA.body.upload.headers, body: new Uint8Array(fresh) })).status).toBe(200);
    expect((await w.request(owner, "POST", `/api/photos/${a.id}/confirm`)).status).toBe(200);
    expect((await w.pool.query("select blob_key from photo where id = $1", [a.id])).rows[0].blob_key).toBe(areaKey(w.companyA, a.sha256));

    // A link issued before this deploy named the older key: the bytes are there, and confirm finds them.
    const old = jpeg(7000);
    const b = photoMeta(p.projectId, old);
    expect((await w.request(owner, "POST", "/api/photos", b)).status).toBe(201);
    putObject(legacyKey(w.companyA, b.sha256), old);
    const done = await w.request(owner, "POST", `/api/photos/${b.id}/confirm`);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ state: "synced", originalStored: true });
    expect((await w.pool.query("select blob_key from photo where id = $1", [b.id])).rows[0].blob_key).toBe(legacyKey(w.companyA, b.sha256));
    expect((await w.fetchBytes(owner, `/api/photos/${b.id}/original`)).status).toBe(200);

    // Crew may not claim an older-key object another person's photo already holds (the dedupe checks both keys).
    await w.request(owner, "POST", `/api/projects/${p.projectId}/crew`, { userId: w.crewA.userId });
    const c = photoMeta(p.projectId, old);
    expect((await w.request(w.crewA, "POST", "/api/photos", c)).status).toBe(201);
    const claim = await w.request(w.crewA, "POST", `/api/photos/${c.id}/confirm`);
    expect(claim.status).toBe(409);
    expect(claim.body.error).toBe("existing_object");
  });

  it("a model file's link names the area key, and its confirm finds an older-key upload", async () => {
    const p = await newProject(w, w.ownerA, "2 Synthetic Link Way", { lat: 46.872, lng: -113.994 });
    const bytes = png(1200);
    const body = { mime: "image/png", sizeBytes: bytes.length, sha256: sha(bytes), fileName: "house.png" };
    const link = await w.request(w.ownerA, "POST", `/api/projects/${p.projectId}/model-file`, body);
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    expect(decodeURIComponent(new URL(link.body.upload.url).pathname)).toBe(`/${bucket.bucket}/${areaKey(w.companyA, body.sha256)}`);
    putObject(legacyKey(w.companyA, body.sha256), bytes);
    const done = await w.request(w.ownerA, "POST", `/api/projects/${p.projectId}/model-file/confirm`, body);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect((await w.pool.query("select blob_key from job_model_file where project_id = $1", [p.projectId])).rows[0].blob_key).toBe(legacyKey(w.companyA, body.sha256));
  });
});
