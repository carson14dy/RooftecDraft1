import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blobStoreFromEnv, photoKey } from "../../server/blob";
import { type FakeBucket, roleEnv, startFakeBucket } from "../support/fake-bucket";
import { createWorld, hasDatabase, newProject, type World } from "./helpers";

// Owner 8 (A28's open item, 2026-12-10): with PHOTO_BUCKET set, Add file on a job once failed, because the S3 store took no
// partial upload. A job file, and a Roof Layer Studio file, now go to the bucket in one PUT with the server's role and come back
// through the app, as on disk. The bucket is the stand-in (tests/support/fake-bucket.ts): no network, no AWS account, and it
// checks the signature, the SHA-256 and if-none-match as S3 does. Every byte is generated; the studio file is a synthetic fixture.

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const pdf = () => Buffer.concat([Buffer.from("%PDF-1.4\n% synthetic owner 8\n", "latin1"), randomBytes(4000), Buffer.from("\n%%EOF\n", "latin1")]);
const STUDIO = readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url), "utf8");

describe.skipIf(!hasDatabase)("owner 8: job files on the S3 store", () => {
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
    projectId = (await newProject(w, w.ownerA, "8 Synthetic File Way")).projectId;
  }, 120_000);
  afterAll(async () => {
    await w?.close();
    await bucket?.close();
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  const add = (bytes: Buffer, key = `owner8-${randomUUID()}`, kind = "other") =>
    w.send(w.ownerA, "POST", `/api/projects/${projectId}/job-documents`, bytes, {
      "content-type": "application/pdf",
      "x-rooftec-idempotency-key": key,
      "x-rooftec-kind": kind,
      "x-rooftec-file-name": encodeURIComponent("synthetic permit.pdf"),
    });

  it("adds a file to the job: the bytes are in the bucket under the job's key, and the download gives them back", async () => {
    const bytes = pdf();
    const r = await add(bytes, undefined, "permit");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const row = (await w.pool.query("select blob_key, sha256, byte_size from job_document where id = $1", [r.body.document.id])).rows[0];
    expect(row).toEqual({ blob_key: photoKey(w.companyA, sha(bytes)), sha256: sha(bytes), byte_size: bytes.length });
    expect(bucket.objects.get(row.blob_key)?.bytes.equals(bytes)).toBe(true);
    expect(bucket.log.filter((l) => l.key === row.blob_key)).toEqual([{ key: row.blob_key, status: 200 }]);

    const back = await w.fetchBytes(w.ownerA, `/api/job-documents/${r.body.document.id}`);
    expect(back.status).toBe(200);
    expect(back.headers.get("content-type")).toBe("application/pdf");
    expect(back.headers.get("x-rooftec-document-sha256")).toBe(sha(bytes));
    expect(sha(back.bytes)).toBe(sha(bytes));

    const list = await w.request(w.ownerA, "GET", `/api/projects/${projectId}/job-documents`);
    expect(list.body.documents.map((d: { id: string }) => d.id)).toContain(r.body.document.id);
  });

  it("a replay is the same row; the same bytes under a new key are a new row on the one original, with no second version", async () => {
    const bytes = pdf();
    const key = `owner8-${randomUUID()}`;
    const first = await add(bytes, key);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const replay = await add(bytes, key);
    expect(replay.status).toBe(200);
    expect(replay.body.document.id).toBe(first.body.document.id);

    const again = await add(bytes);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.document.id).not.toBe(first.body.document.id);
    const keys = (await w.pool.query("select distinct blob_key from job_document where sha256 = $1", [sha(bytes)])).rows.map((r) => r.blob_key);
    expect(keys).toEqual([photoKey(w.companyA, sha(bytes))]);
    expect(bucket.objects.get(keys[0])?.puts).toBe(1);
    expect(bucket.log.filter((l) => l.key === keys[0]).map((l) => l.status)).toEqual([200, 412]);
    expect((await w.fetchBytes(w.ownerA, `/api/job-documents/${again.body.document.id}`)).bytes.equals(bytes)).toBe(true);
  });

  it("a file whose original is missing from the bucket answers 410, not a broken download", async () => {
    const bytes = pdf();
    const r = await add(bytes);
    expect(r.status).toBe(201);
    bucket.objects.delete(photoKey(w.companyA, sha(bytes)));
    expect((await w.fetchBytes(w.ownerA, `/api/job-documents/${r.body.document.id}`)).status).toBe(410);
  });

  it("saves a Roof Layer Studio file to the bucket too (the same write)", async () => {
    const r = await w.send(w.ownerA, "POST", `/api/projects/${projectId}/studio-imports`, Buffer.from(STUDIO), { "content-type": "application/vnd.rooftec-studio+json" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const key = photoKey(w.companyA, sha(Buffer.from(STUDIO)));
    expect((await w.pool.query("select blob_key from studio_import where id = $1", [r.body.set.id])).rows[0].blob_key).toBe(key);
    expect(bucket.objects.get(key)?.bytes.toString("utf8")).toBe(STUDIO);
  });
});
