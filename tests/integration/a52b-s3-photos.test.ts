import { createHash, randomBytes, randomUUID } from "node:crypto";

import { PHOTO_CAP_BYTES, PHOTO_MAX_BYTES } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blobStoreFromEnv } from "../../server/blob";
import { type FakeBucket, roleEnv, startFakeBucket } from "../support/fake-bucket";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A52b (photo-contract.md rules 4, 5 and 10): the S3 photo store, against a stand-in bucket on a local port. The
// register answer carries an upload link for one object; the phone sends the whole photo to it; the app reads the
// object's size and SHA-256 back from the bucket before it marks the photo synced. No real bucket is touched: that,
// the link signed on the t4g server and the bucket's refusal of wrong bytes are proven at A53b.
describe.skipIf(!hasDatabase)("A52b: the S3 photo store, with upload links", () => {
  let w: World;
  let bucket: FakeBucket;
  const saved: Record<string, string | undefined> = {};
  const ENV = ["AWS_CONTAINER_CREDENTIALS_FULL_URI", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE"];

  beforeAll(async () => {
    bucket = await startFakeBucket();
    for (const k of ENV) saved[k] = process.env[k];
    // The server's role, as the stand-in serves it: no key anywhere, so the store's client falls through to it.
    for (const k of ENV) delete process.env[k];
    const env = roleEnv(bucket);
    process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI = env.AWS_CONTAINER_CREDENTIALS_FULL_URI;
    w = await createWorld({ blobs: blobStoreFromEnv(env) });
  });
  afterAll(async () => {
    await w?.close();
    await bucket?.close();
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  const jpeg = (size: number) => {
    const b = randomBytes(size);
    b.set([0xff, 0xd8, 0xff, 0xe0], 0);
    b.set([0xff, 0xd9], size - 2);
    return b;
  };
  let pinLat = 44.1;
  const newProject = async (owner: Member = w.ownerA) => {
    pinLat += 0.01;
    const r = await w.request(owner, "POST", "/api/projects", {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "phone_call",
      nextAction: "Tear-off",
      nextActionDue: "2026-11-20",
      property: { lat: pinLat, lng: -96.7 },
    });
    expect(r.status).toBe(201);
    return r.body.project as { id: string };
  };
  const assign = async (projectId: string, m: Member) => expect([200, 201]).toContain((await w.request(w.ownerA, "POST", `/api/projects/${projectId}/crew`, { userId: m.userId })).status);
  const meta = (projectId: string, bytes: Uint8Array, over: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    projectId,
    stage: "before_work",
    capturedAt: new Date(Date.now() - 60_000).toISOString(),
    mime: "image/jpeg",
    sizeBytes: bytes.length,
    sha256: sha(bytes),
    ...over,
  });
  interface Link {
    method: string;
    url: string;
    headers: Record<string, string>;
    contentLength: number;
    expiresAt: string;
  }
  /** What the phone does with a link: the whole file, the given headers, no cookie. */
  const sendTo = (link: Link, bytes: Uint8Array, headers: Record<string, string> = link.headers, url = link.url, method = link.method) =>
    fetch(url, { method, headers, body: method === "GET" ? undefined : new Uint8Array(bytes) });
  const confirm = (m: Member, id: string) => w.request(m, "POST", `/api/photos/${id}/confirm`);
  const evidenceFor = async (id: string) => (await w.pool.query("select id from evidence where subject_table = 'photo' and subject_id = $1", [id])).rows;
  const keyOf = (companyId: string, hash: string) => `companies/${companyId}/photos/${hash.slice(0, 2)}/${hash}`;
  /** Register, send to the link, confirm: the phone's whole path for one photo. */
  const phoneSends = async (m: Member, projectId: string, bytes: Uint8Array) => {
    const body = meta(projectId, bytes);
    const reg = await w.request(m, "POST", "/api/photos", body);
    expect(reg.status).toBe(201);
    expect((await sendTo(reg.body.upload, bytes)).status).toBe(200);
    return { body, reg, done: await confirm(m, body.id) };
  };

  it("answers the register with a link for one object, and a send plus confirm ends as one original and one evidence record", async () => {
    const p = await newProject();
    await assign(p.id, w.crewA);
    const bytes = jpeg(120_000);
    const m = meta(p.id, bytes);
    const reg = await w.request(w.crewA, "POST", "/api/photos", m);
    expect(reg.status).toBe(201);
    expect(reg.body).toMatchObject({ created: true, photo: { state: "pending", bytesReceived: 0, sizeBytes: 120_000 } });
    const link: Link = reg.body.upload;
    const key = keyOf(w.companyA, m.sha256);
    const u = new URL(link.url);
    expect(link.method).toBe("PUT");
    expect(decodeURIComponent(u.pathname)).toBe(`/${bucket.bucket}/${key}`);
    expect(link.contentLength).toBe(120_000);
    expect(link.headers).toEqual({ "content-type": "image/jpeg", "x-amz-checksum-sha256": Buffer.from(m.sha256, "hex").toString("base64"), "if-none-match": "*" });
    expect(u.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(new URL(link.url).searchParams.get("X-Amz-SignedHeaders")).toContain("x-amz-checksum-sha256");
    expect(new Date(link.expiresAt).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(new Date(link.expiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 15 * 60_000);

    // Nothing is synced before the bytes land and are confirmed.
    expect((await w.request(w.crewA, "GET", `/api/photos/${m.id}`)).body).toMatchObject({ state: "pending" });
    expect((await sendTo(link, bytes)).status).toBe(200);
    expect(bucket.objects.get(key)?.bytes.equals(bytes)).toBe(true);
    const done = await confirm(w.crewA, m.id);
    expect(done).toMatchObject({ status: 200, body: { state: "synced", bytesReceived: 120_000, originalStored: true, durableAt: null } });
    const row = (await w.pool.query("select blob_key, evidence_id, uploaded_by from photo where id = $1", [m.id])).rows[0];
    expect(row).toMatchObject({ blob_key: key, uploaded_by: w.crewA.userId });
    expect(await evidenceFor(m.id)).toHaveLength(1);
    const audit = await w.pool.query("select action from audit_event where table_name = 'photo' and record_id = $1 order by id", [m.id]);
    expect(audit.rows.map((r) => r.action)).toEqual(["insert", "update"]);

    // Read back through the app, with the role check, streamed from the bucket; there is no download link.
    const original = await w.fetchBytes(w.ownerA, `/api/photos/${m.id}/original`);
    expect(original.status).toBe(200);
    expect(sha(original.bytes)).toBe(m.sha256);
    expect(original.headers.get("cache-control")).toBe("private, no-store");
    expect((await w.fetchBytes(w.crewA, `/api/photos/${m.id}/original`)).status).toBe(403);
    expect((await w.fetchBytes(w.ownerB, `/api/photos/${m.id}/original`)).status).toBe(404);
    expect(JSON.stringify((await w.request(w.ownerA, "GET", `/api/projects/${p.id}/photos`)).body)).not.toContain(bucket.url);
  });

  it("takes the company from the session, never from the request", async () => {
    const pa = await newProject();
    const pb = await newProject(w.ownerB);
    const bytes = jpeg(20_000);
    // A body that names company A's id is ignored; Owner B's link is under B's folder.
    const mb = meta(pb.id, bytes, { companyId: w.companyA, company_id: w.companyA, blobKey: keyOf(w.companyA, sha(bytes)) });
    const regB = await w.request(w.ownerB, "POST", "/api/photos", mb);
    expect(regB.status).toBe(201);
    const path = decodeURIComponent(new URL(regB.body.upload.url).pathname);
    expect(path).toBe(`/${bucket.bucket}/${keyOf(w.companyB, mb.sha256)}`);
    expect(path).not.toContain(w.companyA);
    // Company B cannot ask for a link on company A's job or photo.
    expect((await w.request(w.ownerB, "POST", "/api/photos", meta(pa.id, bytes))).status).toBe(404);
    const ma = meta(pa.id, bytes);
    expect((await w.request(w.ownerA, "POST", "/api/photos", ma)).status).toBe(201);
    const stolen = await w.request(w.ownerB, "POST", "/api/photos", meta(pb.id, bytes, { id: ma.id }));
    expect(stolen.status).toBe(409);
    expect(stolen.body.upload).toBeUndefined();
    expect((await confirm(w.ownerB, ma.id)).status).toBe(404);
    // Both companies can hold the same bytes, each under its own folder.
    expect((await sendTo(regB.body.upload, bytes)).status).toBe(200);
    expect((await confirm(w.ownerB, mb.id)).status).toBe(200);
    expect(bucket.objects.has(keyOf(w.companyB, mb.sha256))).toBe(true);
    expect(bucket.objects.has(keyOf(w.companyA, mb.sha256))).toBe(false);
  });

  it("gives no link for a photo over PHO-3, an unaccepted type or a bad fingerprint, and none past the company's cap (PHO-1)", async () => {
    const p = await newProject();
    const bytes = jpeg(1000);
    const big = await w.request(w.ownerA, "POST", "/api/photos", meta(p.id, bytes, { sizeBytes: PHOTO_MAX_BYTES + 1 }));
    expect(big).toMatchObject({ status: 413, body: { error: "photo_too_large" } });
    expect(big.body.upload).toBeUndefined();
    const pdf = await w.request(w.ownerA, "POST", "/api/photos", meta(p.id, bytes, { mime: "application/pdf" }));
    expect(pdf.status).toBe(400);
    expect(pdf.body.upload).toBeUndefined();
    expect((await w.request(w.ownerA, "POST", "/api/photos", meta(p.id, bytes, { sha256: "nothex" }))).status).toBe(400);

    const pb = await newProject(w.ownerB);
    // Fill company B's store to 5,000 bytes below the cap (the bytes need not exist for the count).
    const used = Number((await w.pool.query("select coalesce(sum(size_bytes), 0) as n from photo where company_id = $1", [w.companyB])).rows[0].n);
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256)
       values ($1, $2, $3, 'before_work', $4, now(), 'image/jpeg', $5, $6)`,
      [randomUUID(), w.companyB, pb.id, w.ownerB.userId, PHOTO_CAP_BYTES - 5_000 - used, "0".repeat(64)],
    );
    const over = await w.request(w.ownerB, "POST", "/api/photos", meta(pb.id, jpeg(6_000)));
    expect(over).toMatchObject({ status: 507, body: { error: "photo_cap_reached" } });
    expect(over.body.upload).toBeUndefined();
    expect(over.body.message).toMatch(/stays on the phone/);
    const fits = await w.request(w.ownerB, "POST", "/api/photos", meta(pb.id, jpeg(4_000)));
    expect(fits.status).toBe(201);
    expect(fits.body.upload.url).toContain(bucket.bucket);
  });

  it("gives Crew a link only on a job assigned to them, and only for their own photo", async () => {
    const assigned = await newProject();
    const unassigned = await newProject();
    await assign(assigned.id, w.crewA);
    const bytes = jpeg(3_000);
    const refused = await w.request(w.crewA, "POST", "/api/photos", meta(unassigned.id, bytes));
    expect(refused).toMatchObject({ status: 403, body: { error: "not_assigned" } });
    expect(refused.body.upload).toBeUndefined();
    const ownerPhoto = meta(assigned.id, bytes);
    await w.request(w.ownerA, "POST", "/api/photos", ownerPhoto);
    expect((await w.request(w.crewA, "POST", "/api/photos", ownerPhoto)).status).toBe(409);
    expect((await confirm(w.crewA, ownerPhoto.id)).status).toBe(404);
    // Access ends: the next confirm is refused and the photo stays for the Owner's recovery.
    const mine = meta(assigned.id, bytes);
    const reg = await w.request(w.crewA, "POST", "/api/photos", mine);
    await sendTo(reg.body.upload, bytes);
    await w.request(w.ownerA, "DELETE", `/api/projects/${assigned.id}/crew/${w.crewA.userId}`);
    expect(await confirm(w.crewA, mine.id)).toMatchObject({ status: 403, body: { error: "not_assigned" } });
    expect((await w.request(w.ownerA, "GET", `/api/photos/${mine.id}`)).body.state).toBe("pending");
    const recovered = await confirm(w.ownerA, mine.id);
    expect(recovered).toMatchObject({ status: 200, body: { state: "synced" } });
    expect((await w.pool.query("select captured_by, uploaded_by from photo where id = $1", [mine.id])).rows[0]).toEqual({ captured_by: w.crewA.userId, uploaded_by: w.ownerA.userId });
  });

  describe("the link is for one object, one method, one size, one type and one SHA-256, for 15 minutes", () => {
    it("is refused by the bucket for another key, another method, other bytes, another size or type, and after it ends", async () => {
      const p = await newProject();
      const bytes = jpeg(30_000);
      const m = meta(p.id, bytes);
      const link: Link = (await w.request(w.ownerA, "POST", "/api/photos", m)).body.upload;
      const before = bucket.log.length;
      const otherKey = link.url.replace(m.sha256.slice(0, 2) + "/" + m.sha256, "ff/" + "f".repeat(64));
      expect((await sendTo(link, bytes, link.headers, otherKey)).status).toBe(403);
      expect((await sendTo(link, bytes, link.headers, link.url, "POST")).status).not.toBe(200);
      // Other bytes of the same size: the signed SHA-256 does not match them.
      const other = jpeg(30_000);
      expect((await sendTo(link, other)).status).toBe(400);
      // Another size: the signed Content-Length does not match.
      expect((await sendTo(link, jpeg(29_999))).status).toBe(403);
      // Another checksum or type than the one signed.
      expect((await sendTo(link, other, { ...link.headers, "x-amz-checksum-sha256": Buffer.from(sha(other), "hex").toString("base64") })).status).toBe(403);
      expect((await sendTo(link, bytes, { ...link.headers, "content-type": "text/html" })).status).toBe(403);
      expect(bucket.objects.has(keyOf(w.companyA, m.sha256))).toBe(false);
      expect(bucket.log.slice(before).every((e) => e.status !== 200)).toBe(true);
      // After 15 minutes the same link ends.
      bucket.setClock(() => new Date(Date.now() + 16 * 60_000));
      expect(await (await sendTo(link, bytes)).text()).toMatch(/expired/);
      bucket.setClock(() => new Date());
      expect((await sendTo(link, bytes)).status).toBe(200);
      expect((await confirm(w.ownerA, m.id)).status).toBe(200);
    });
  });

  describe("confirm reads size and SHA-256 from the bucket before it marks the photo synced", () => {
    it("refuses wrong bytes the bucket did not stop, marks nothing synced, and takes the right ones after", async () => {
      const lax = await startFakeBucket({ enforce: false });
      const laxEnv = roleEnv(lax);
      process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI = laxEnv.AWS_CONTAINER_CREDENTIALS_FULL_URI;
      const w2 = await createWorld({ blobs: blobStoreFromEnv(laxEnv) });
      try {
        const p = (await w2.request(w2.ownerA, "POST", "/api/projects", {
          idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Tear-off", nextActionDue: "2026-11-20", property: { lat: 43.7, lng: -96.7 },
        })).body.project as { id: string };
        const good = jpeg(40_000);
        const m = meta(p.id, good);
        const link: Link = (await w2.request(w2.ownerA, "POST", "/api/photos", m)).body.upload;
        const ev = async () => (await w2.pool.query("select id from evidence where subject_table = 'photo' and subject_id = $1", [m.id])).rows;
        const key = keyOf(w2.companyA, m.sha256);

        // Nothing there yet.
        expect(await w2.request(w2.ownerA, "POST", `/api/photos/${m.id}/confirm`)).toMatchObject({ status: 409, body: { error: "not_uploaded", offset: 0 } });
        // The right size, other bytes (a bucket that did not enforce the checksum).
        const bad = jpeg(40_000);
        expect((await sendTo(link, bad)).status).toBe(200);
        const wrongHash = await w2.request(w2.ownerA, "POST", `/api/photos/${m.id}/confirm`);
        expect(wrongHash).toMatchObject({ status: 422, body: { error: "hash_mismatch", offset: 0 } });
        expect(wrongHash.body.message).toMatch(/stays on the phone/);
        // A shorter object.
        expect((await sendTo(link, bad.subarray(0, 30_000))).status).toBe(200);
        expect(await w2.request(w2.ownerA, "POST", `/api/photos/${m.id}/confirm`)).toMatchObject({ status: 422, body: { error: "size_mismatch" } });
        expect((await w2.request(w2.ownerA, "GET", `/api/photos/${m.id}`)).body).toMatchObject({ state: "pending", bytesReceived: 0 });
        expect(await ev()).toHaveLength(0);
        expect((await w2.pool.query("select blob_key, evidence_id from photo where id = $1", [m.id])).rows[0]).toEqual({ blob_key: null, evidence_id: null });
        // The right bytes now replace them, and the photo syncs.
        expect((await sendTo(link, good)).status).toBe(200);
        expect(lax.objects.get(key)!.puts).toBe(3);
        expect(await w2.request(w2.ownerA, "POST", `/api/photos/${m.id}/confirm`)).toMatchObject({ status: 200, body: { state: "synced", originalStored: true } });
        expect(await ev()).toHaveLength(1);
      } finally {
        await w2.close();
        await lax.close();
        process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI = roleEnv(bucket).AWS_CONTAINER_CREDENTIALS_FULL_URI;
      }
    });

    it("reads the object back and hashes it when the bucket reports no checksum, and still refuses wrong bytes", async () => {
      const quiet = await startFakeBucket({ enforce: false, reportChecksum: false });
      const quietEnv = roleEnv(quiet);
      process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI = quietEnv.AWS_CONTAINER_CREDENTIALS_FULL_URI;
      const w2 = await createWorld({ blobs: blobStoreFromEnv(quietEnv) });
      try {
        const p = (await w2.request(w2.ownerA, "POST", "/api/projects", {
          idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Tear-off", nextActionDue: "2026-11-20", property: { lat: 43.8, lng: -96.7 },
        })).body.project as { id: string };
        const good = jpeg(25_000);
        const m = meta(p.id, good);
        const link: Link = (await w2.request(w2.ownerA, "POST", "/api/photos", m)).body.upload;
        const bad = jpeg(25_000);
        await sendTo(link, bad);
        expect(await w2.request(w2.ownerA, "POST", `/api/photos/${m.id}/confirm`)).toMatchObject({ status: 422, body: { error: "hash_mismatch" } });
        await sendTo(link, good);
        expect(await w2.request(w2.ownerA, "POST", `/api/photos/${m.id}/confirm`)).toMatchObject({ status: 200, body: { state: "synced" } });
      } finally {
        await w2.close();
        await quiet.close();
        process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI = roleEnv(bucket).AWS_CONTAINER_CREDENTIALS_FULL_URI;
      }
    });

    it("refuses an object whose bytes are not the declared photo type, even with a matching fingerprint (A22)", async () => {
      const p = await newProject();
      const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(4_000)]);
      const m = meta(p.id, pdf);
      const reg = await w.request(w.ownerA, "POST", "/api/photos", m);
      expect((await sendTo(reg.body.upload, pdf)).status).toBe(200);
      expect(await confirm(w.ownerA, m.id)).toMatchObject({ status: 415, body: { error: "not_a_photo" } });
      expect((await w.request(w.ownerA, "GET", `/api/photos/${m.id}`)).body.state).toBe("pending");
      expect(await evidenceFor(m.id)).toHaveLength(0);
    });
  });

  describe("exactly once (FX12)", () => {
    it("sending the same photo twice ends as one original and one evidence record", async () => {
      const p = await newProject();
      const bytes = jpeg(60_000);
      const { body, reg, done } = await phoneSends(w.ownerA, p.id, bytes);
      expect(done.status).toBe(200);
      // The phone restarts and asks again: the same photo, already synced, no new link.
      const again = await w.request(w.ownerA, "POST", "/api/photos", body);
      expect(again).toMatchObject({ status: 200, body: { created: false, photo: { state: "synced", originalStored: true } } });
      expect(again.body.upload).toBeUndefined();
      // It sends the bytes to its old link anyway: the bucket already holds the photo (if-none-match: *), answers 412,
      // and the phone goes straight to confirm. No second version is stored.
      expect((await sendTo(reg.body.upload, bytes)).status).toBe(412);
      expect(bucket.objects.get(keyOf(w.companyA, body.sha256))!.puts).toBe(1);
      expect(await confirm(w.ownerA, body.id)).toMatchObject({ status: 200, body: { state: "synced" } });
      expect((await w.pool.query("select count(*)::int as n from photo where id = $1", [body.id])).rows[0].n).toBe(1);
      expect(await evidenceFor(body.id)).toHaveLength(1);
      expect([...bucket.objects.keys()].filter((k) => k.endsWith(body.sha256))).toEqual([keyOf(w.companyA, body.sha256)]);
      expect(bucket.objects.get(keyOf(w.companyA, body.sha256))!.bytes.equals(bytes)).toBe(true);
    });

    it("two tabs that register, send and confirm at once end as one photo and one evidence record", async () => {
      const p = await newProject();
      const bytes = jpeg(45_000);
      const body = meta(p.id, bytes);
      const [a, b] = await Promise.all([w.request(w.ownerA, "POST", "/api/photos", body), w.request(w.ownerA, "POST", "/api/photos", body)]);
      expect([a.status, b.status].sort()).toEqual([200, 201]);
      const sends = await Promise.all([sendTo(a.body.upload, bytes), sendTo(b.body.upload, bytes)]);
      expect(sends.map((r) => r.status).sort()).toEqual([200, 412]);
      const [c, d] = await Promise.all([confirm(w.ownerA, body.id), confirm(w.ownerA, body.id)]);
      expect([c.status, d.status]).toEqual([200, 200]);
      expect(c.body.state).toBe("synced");
      expect(await evidenceFor(body.id)).toHaveLength(1);
      expect((await w.pool.query("select count(*)::int as n from photo where id = $1", [body.id])).rows[0].n).toBe(1);
    });

    it("a failed send leaves nothing to resume from: a second link sends the whole file from byte 0 and it ends as one original", async () => {
      const p = await newProject();
      const bytes = jpeg(200_000);
      const body = meta(p.id, bytes);
      const reg = await w.request(w.ownerA, "POST", "/api/photos", body);
      // What this proves: a send the bucket refuses (here a body shorter than the signed size, so the signature fails)
      // stores nothing and the app keeps no partial to resume from. It does not cut a connection mid-body; the browser
      // test (tests/e2e/t8-photos.spec.ts) aborts a real send. Real mid-body cuts are A53b's.
      const cut = await sendTo(reg.body.upload, bytes.subarray(0, 100_000)); // fewer bytes than signed
      expect(cut.status).not.toBe(200);
      expect((await w.request(w.ownerA, "GET", `/api/photos/${body.id}`)).body).toMatchObject({ state: "pending", bytesReceived: 0 });
      expect(await confirm(w.ownerA, body.id)).toMatchObject({ status: 409, body: { error: "not_uploaded", offset: 0 } });
      // The phone registers again for a fresh link and sends the whole file from byte 0.
      const second = await w.request(w.ownerA, "POST", "/api/photos", body);
      expect(second).toMatchObject({ status: 200, body: { created: false, photo: { bytesReceived: 0 } } });
      expect((await sendTo(second.body.upload, bytes)).status).toBe(200);
      expect(await confirm(w.ownerA, body.id)).toMatchObject({ status: 200, body: { state: "synced" } });
      expect(await evidenceFor(body.id)).toHaveLength(1);
      expect([...bucket.objects.keys()].filter((k) => k.endsWith(body.sha256))).toHaveLength(1);
    });

    it("takes the record as the truth for a synced photo: no HeadObject per photo for a list or a poll, and /original says 410 when the bucket lost it", async () => {
      const p = await newProject();
      const bytes = jpeg(33_000);
      const { body } = await phoneSends(w.ownerA, p.id, bytes);
      const heads = bucket.reads.head;
      const list = await w.request(w.ownerA, "GET", `/api/projects/${p.id}/photos`);
      const poll = await w.request(w.ownerA, "GET", `/api/photos?ids=${body.id}`);
      const one = await w.request(w.ownerA, "GET", `/api/photos/${body.id}`);
      expect([list.status, poll.status, one.status]).toEqual([200, 200, 200]);
      expect(poll.body).toEqual([expect.objectContaining({ state: "synced", originalStored: true })]);
      expect(bucket.reads.head).toBe(heads);
      // Confirming a synced photo again reads nothing either.
      expect((await confirm(w.ownerA, body.id)).status).toBe(200);
      expect(bucket.reads.head).toBe(heads);
      // /original does read the bucket; a missing object (404, the role may list companies/) is 410, a failing bucket is 503, and so is a real 403 denial.
      const key = keyOf(w.companyA, body.sha256);
      const held = bucket.objects.get(key)!;
      bucket.objects.delete(key);
      expect((await w.fetchBytes(w.ownerA, `/api/photos/${body.id}/original`)).status).toBe(410);
      bucket.objects.set(key, held);
      bucket.options.failReads = true;
      const down = await w.fetchBytes(w.ownerA, `/api/photos/${body.id}/original`);
      bucket.options.failReads = false;
      expect(down.status).toBe(503);
      expect(JSON.parse(down.bytes.toString()).error).toBe("store_unavailable");
      // A 403 (the role lost its list right, or a policy fault) is a denial, not "missing": 503, with no bucket name.
      bucket.objects.delete(key);
      bucket.options.roleMayList = false;
      const denied = await w.fetchBytes(w.ownerA, `/api/photos/${body.id}/original`);
      bucket.options.roleMayList = true;
      bucket.objects.set(key, held);
      expect(denied.status).toBe(503);
      expect(denied.bytes.toString()).not.toContain(bucket.bucket);
    });

    it("answers 503 store_unavailable, not 409, when the bucket does not answer a confirm, and marks nothing synced", async () => {
      const p = await newProject();
      const bytes = jpeg(12_000);
      const body = meta(p.id, bytes);
      const reg = await w.request(w.ownerA, "POST", "/api/photos", body);
      expect((await sendTo(reg.body.upload, bytes)).status).toBe(200);
      bucket.options.failReads = true;
      const r = await confirm(w.ownerA, body.id);
      bucket.options.failReads = false;
      expect(r).toMatchObject({ status: 503, body: { error: "store_unavailable" } });
      expect((await w.request(w.ownerA, "GET", `/api/photos/${body.id}`)).body.state).toBe("pending");
      expect((await confirm(w.ownerA, body.id)).status).toBe(200);
    });

    it("answers a missing object 409 not_uploaded (404 from the bucket), but a 403 denial 503 store_unavailable", async () => {
      const p = await newProject();
      const bytes = jpeg(6_000);
      const body = meta(p.id, bytes);
      await w.request(w.ownerA, "POST", "/api/photos", body);
      expect(await confirm(w.ownerA, body.id)).toMatchObject({ status: 409, body: { error: "not_uploaded" } });
      bucket.options.roleMayList = false;
      const denied = await confirm(w.ownerA, body.id);
      bucket.options.roleMayList = true;
      expect(denied).toMatchObject({ status: 503, body: { error: "store_unavailable" } });
      expect(JSON.stringify(denied.body)).not.toContain(bucket.bucket);
      expect((await w.request(w.ownerA, "GET", `/api/photos/${body.id}`)).body.state).toBe("pending");
    });

    it("finishes a pending photo at register, with no new link, when its object is already in the bucket (only the confirm was lost)", async () => {
      const p = await newProject();
      const bytes = jpeg(18_000);
      const body = meta(p.id, bytes);
      const reg = await w.request(w.ownerA, "POST", "/api/photos", body);
      expect((await sendTo(reg.body.upload, bytes)).status).toBe(200); // the confirm never happens
      const again = await w.request(w.ownerA, "POST", "/api/photos", body);
      expect(again).toMatchObject({ status: 200, body: { created: false, photo: { state: "synced", originalStored: true } } });
      expect(again.body.upload).toBeUndefined();
      expect(await evidenceFor(body.id)).toHaveLength(1);
      // Nothing in the bucket yet: a link as before.
      const fresh = meta(p.id, jpeg(9_000));
      await w.request(w.ownerA, "POST", "/api/photos", fresh);
      const second = await w.request(w.ownerA, "POST", "/api/photos", fresh);
      expect(second.body.upload).toBeDefined();
      expect(second.body.photo.state).toBe("pending");
    });

    it("keeps Crew from claiming bytes already in the bucket under someone else's photo; the Owner's recovery confirms them (409 existing_object)", async () => {
      const p = await newProject();
      await assign(p.id, w.crewA);
      const bytes = jpeg(14_000);
      const ownerShot = await phoneSends(w.ownerA, p.id, bytes); // the Owner's photo of these bytes is synced
      // Crew A registers the same bytes as their own photo: no fast finish, a link as usual.
      const mine = meta(p.id, bytes);
      const reg = await w.request(w.crewA, "POST", "/api/photos", mine);
      expect(reg).toMatchObject({ status: 201, body: { photo: { state: "pending" } } });
      expect(reg.body.upload).toBeDefined();
      // The bucket already holds the object, so the send is refused (412) and the confirm is too.
      expect((await sendTo(reg.body.upload, bytes)).status).toBe(412);
      const refused = await confirm(w.crewA, mine.id);
      expect(refused).toMatchObject({ status: 409, body: { error: "existing_object", offset: 0 } });
      expect(refused.body.message).toMatch(/Owner/);
      expect((await w.request(w.crewA, "GET", `/api/photos/${mine.id}`)).body.state).toBe("pending");
      expect(await evidenceFor(mine.id)).toHaveLength(0);
      // Registering again does not finish it either.
      expect((await w.request(w.crewA, "POST", "/api/photos", mine)).body.photo.state).toBe("pending");
      // The Owner/Admin may confirm it (recovery): one evidence record for each of the two photos.
      expect(await confirm(w.ownerA, mine.id)).toMatchObject({ status: 200, body: { state: "synced" } });
      expect(await evidenceFor(mine.id)).toHaveLength(1);
      expect(await evidenceFor(ownerShot.body.id)).toHaveLength(1);
      // A Crew member's own earlier photo of the same bytes does not block them: same capturer.
      const q = await newProject();
      await assign(q.id, w.crewA);
      const own = await phoneSends(w.crewA, q.id, jpeg(7_000));
      const again = meta(q.id, Buffer.from(bucket.objects.get(keyOf(w.companyA, own.body.sha256))!.bytes));
      const reg2 = await w.request(w.crewA, "POST", "/api/photos", again);
      expect(reg2.status).toBe(201);
      expect((await sendTo(reg2.body.upload, bucket.objects.get(keyOf(w.companyA, own.body.sha256))!.bytes)).status).toBe(412);
      expect(await confirm(w.crewA, again.id)).toMatchObject({ status: 200, body: { state: "synced" } });
    });
  });

  it("does not take chunks: the disk path answers 400 use_upload_link on the S3 store", async () => {
    const p = await newProject();
    const bytes = jpeg(5_000);
    const m = meta(p.id, bytes);
    await w.request(w.ownerA, "POST", "/api/photos", m);
    const r = await w.send(w.ownerA, "PUT", `/api/photos/${m.id}/content`, bytes, { "content-type": "application/octet-stream", "content-range": `bytes 0-4999/5000` });
    expect(r).toMatchObject({ status: 400, body: { error: "use_upload_link" } });
  });
});
