import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";

import { PHOTO_CAP_BYTES, PHOTO_MAX_BYTES } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, signIn, type World } from "./helpers";

// T8 (photo-contract.md, FX12): capture first and upload later, exactly once. A retry, a restart or a cut
// upload never makes a second photo; each photo ends as one original and one evidence record; corrupt,
// oversized and mismatched uploads are refused with a recovery path; Crew reach only their assigned jobs, and
// photos left on a phone when access ends can be recovered by the Owner.
describe.skipIf(!hasDatabase)("T8: photos, exactly once", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(async () => w?.close());

  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  /** A synthetic JPEG: the JPEG signature, random bytes, the end marker. Never a real photo. */
  const jpeg = (size: number) => {
    const b = randomBytes(size);
    b.set([0xff, 0xd8, 0xff, 0xe0], 0);
    b.set([0xff, 0xd9], size - 2);
    return b;
  };
  let pinLat = 43.5;
  const newProject = async (owner: Member = w.ownerA) => {
    pinLat += 0.01; // a fresh Property each time, well apart (DUP-2)
    const r = await w.request(owner, "POST", "/api/projects", {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "phone_call",
      nextAction: "Tear-off",
      nextActionDue: "2026-11-20",
      property: { lat: pinLat, lng: -96.7 },
    });
    expect(r.status).toBe(201);
    return r.body.project as { id: string; property_id: string };
  };
  const assign = async (projectId: string, member: Member) => {
    const r = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/crew`, { userId: member.userId });
    expect([200, 201]).toContain(r.status);
  };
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
  const put = (m: Member, id: string, bytes: Uint8Array, start: number, end: number, total = bytes.length) =>
    w.send(m, "PUT", `/api/photos/${id}/content`, bytes.subarray(start, end), {
      "content-type": "application/octet-stream",
      "content-range": `bytes ${start}-${end - 1}/${total}`,
    });
  /** Sends the rest of the photo from `from`, in chunks. Returns the last answer. */
  const upload = async (m: Member, id: string, bytes: Uint8Array, chunk = 64 * 1024, from = 0) => {
    let last: { status: number; body: any } = { status: 0, body: null };
    for (let start = from; start < bytes.length; start += chunk) {
      last = await put(m, id, bytes, start, Math.min(bytes.length, start + chunk));
      if (last.status !== 200) return last;
    }
    return last;
  };
  const evidenceFor = async (photoId: string) =>
    (await w.pool.query("select id, kind, capability_mode, captured_by from evidence where subject_table = 'photo' and subject_id = $1", [photoId])).rows;

  describe("the crew job view", () => {
    it("shows Crew only their assigned open jobs, with the four photo stages and no prices or contacts", async () => {
      const mine = await newProject();
      const other = await newProject();
      await assign(mine.id, w.crewA);
      const jobs = await w.request(w.crewA, "GET", "/api/crew/jobs");
      expect(jobs.status).toBe(200);
      expect(jobs.body.map((j: { id: string }) => j.id)).toEqual([mine.id]);
      const job = jobs.body[0];
      // A15: the order hold is one word on the crew phone ("Clear" or "On hold"), no reasons and no amount.
      expect(Object.keys(job).sort()).toEqual(["address", "city", "hold", "id", "point", "sections", "stages", "workType"]);
      expect(["Clear", "On hold"]).toContain(job.hold);
      expect(job.stages.map((s: { stage: string }) => s.stage)).toEqual(["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"]);
      expect(JSON.stringify(job)).not.toMatch(/price|rate|cost|phone|email|contact/i);
      // Owner/Admin sees every open job in the crew view; another company sees none of them.
      const owner = await w.request(w.ownerA, "GET", "/api/crew/jobs");
      expect(owner.body.map((j: { id: string }) => j.id)).toEqual(expect.arrayContaining([mine.id, other.id]));
      const b = await w.request(w.ownerB, "GET", "/api/crew/jobs");
      expect(b.body.find((j: { id: string }) => j.id === mine.id)).toBeUndefined();
    });

    it("lets only Owner/Admin assign, and only an active Crew member of the company", async () => {
      const p = await newProject();
      expect((await w.request(w.crewA, "POST", `/api/projects/${p.id}/crew`, { userId: w.crewA.userId })).status).toBe(403);
      expect((await w.request(w.ownerA, "POST", `/api/projects/${p.id}/crew`, { userId: w.ownerB.userId })).status).toBe(400);
      expect((await w.request(w.ownerB, "POST", `/api/projects/${p.id}/crew`, { userId: w.crewA.userId })).status).toBe(404);
      const first = await w.request(w.ownerA, "POST", `/api/projects/${p.id}/crew`, { userId: w.crewA.userId });
      const again = await w.request(w.ownerA, "POST", `/api/projects/${p.id}/crew`, { userId: w.crewA.userId });
      expect([first.status, again.status]).toEqual([201, 200]);
      expect(again.body.assignment.id).toBe(first.body.assignment.id);
      const list = await w.request(w.ownerA, "GET", `/api/projects/${p.id}/crew`);
      expect(list.body.assigned).toEqual([expect.objectContaining({ userId: w.crewA.userId, name: "crew-a" })]);
    });
  });

  describe("exactly once (FX12)", () => {
    it("uploads in chunks and ends as one original and one evidence record", async () => {
      const p = await newProject();
      await assign(p.id, w.crewA);
      const bytes = jpeg(200_000);
      const m = meta(p.id, bytes);
      const created = await w.request(w.crewA, "POST", "/api/photos", m);
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({ created: true, photo: { state: "pending", bytesReceived: 0, sizeBytes: 200_000 } });
      const done = await upload(w.crewA, m.id, bytes);
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({ state: "synced", bytesReceived: 200_000, originalStored: true, durableAt: null });

      const ev = await evidenceFor(m.id);
      expect(ev).toEqual([expect.objectContaining({ kind: "photo", capability_mode: "live", captured_by: w.crewA.userId })]);
      const row = (await w.pool.query("select evidence_id, blob_key, uploaded_by, captured_by from photo where id = $1", [m.id])).rows[0];
      expect(row).toMatchObject({ evidence_id: ev[0].id, uploaded_by: w.crewA.userId, captured_by: w.crewA.userId });
      expect(row.blob_key).toBe(`companies/${w.companyA}/photos/${m.sha256.slice(0, 2)}/${m.sha256}`);

      const original = await w.fetchBytes(w.ownerA, `/api/photos/${m.id}/original`);
      expect(original.status).toBe(200);
      expect(original.headers.get("content-type")).toBe("image/jpeg");
      expect(original.headers.get("cache-control")).toBe("private, no-store");
      expect(sha(original.bytes)).toBe(m.sha256);
    });

    it("on the disk store the register answer carries no upload link, and there is nothing to confirm (A52b)", async () => {
      const p = await newProject();
      const bytes = jpeg(5_000);
      const m = meta(p.id, bytes);
      const created = await w.request(w.ownerA, "POST", "/api/photos", m);
      expect(created.status).toBe(201);
      expect(created.body.upload).toBeUndefined();
      expect(await w.request(w.ownerA, "POST", `/api/photos/${m.id}/confirm`)).toMatchObject({ status: 400, body: { error: "no_upload_links" } });
      expect((await upload(w.ownerA, m.id, bytes)).body.state).toBe("synced");
    });

    it("answers a retry, a restart or a second tab with the same photo, never a second one", async () => {
      const p = await newProject();
      await assign(p.id, w.crewA);
      const bytes = jpeg(150_000);
      const m = meta(p.id, bytes);
      const [a, b] = await Promise.all([w.request(w.crewA, "POST", "/api/photos", m), w.request(w.crewA, "POST", "/api/photos", m)]);
      expect([a.status, b.status].sort()).toEqual([200, 201]);
      expect((await upload(w.crewA, m.id, bytes)).body.state).toBe("synced");
      // After the phone restarts it asks again: the same photo, already synced; sending the bytes again changes nothing.
      const again = await w.request(w.crewA, "POST", "/api/photos", m);
      expect(again).toMatchObject({ status: 200, body: { created: false, photo: { state: "synced" } } });
      expect((await upload(w.crewA, m.id, bytes)).body.state).toBe("synced");
      expect((await w.pool.query("select count(*)::int as n from photo where id = $1", [m.id])).rows[0].n).toBe(1);
      expect(await evidenceFor(m.id)).toHaveLength(1);
      // The same id with different bytes is another photo: refused.
      const clash = await w.request(w.crewA, "POST", "/api/photos", { ...m, sha256: sha(jpeg(1000)), sizeBytes: 1000 });
      expect(clash.status).toBe(409);
    });

    it("resumes a cut upload from the server's offset, without a duplicate", async () => {
      const p = await newProject();
      await assign(p.id, w.crewA);
      const bytes = jpeg(300_000);
      const m = meta(p.id, bytes);
      await w.request(w.crewA, "POST", "/api/photos", m);
      expect((await put(w.crewA, m.id, bytes, 0, 100_000)).body.bytesReceived).toBe(100_000);

      // The connection drops halfway through the second chunk: nothing of it is kept.
      await new Promise<void>((resolve) => {
        const url = new URL(`${w.baseURL}/api/photos/${m.id}/content`);
        const req = httpRequest(url, {
          method: "PUT",
          headers: {
            origin: w.baseURL,
            cookie: w.crewA.cookie,
            "content-type": "application/octet-stream",
            "content-range": `bytes 100000-199999/${bytes.length}`,
            "content-length": "100000",
          },
        });
        req.on("error", () => resolve());
        req.write(bytes.subarray(100_000, 150_000), () => setTimeout(() => {
          req.destroy();
          setTimeout(resolve, 200);
        }, 100));
      });
      const status = await w.request(w.crewA, "GET", `/api/photos/${m.id}`);
      expect(status.body).toMatchObject({ state: "pending", bytesReceived: 100_000 });

      // A phone that lost track starts from the beginning: told where to resume instead.
      const wrong = await put(w.crewA, m.id, bytes, 0, 100_000);
      expect(wrong).toMatchObject({ status: 409, body: { error: "offset_mismatch", offset: 100_000 } });
      const skipped = await put(w.crewA, m.id, bytes, 200_000, 300_000);
      expect(skipped).toMatchObject({ status: 409, body: { offset: 100_000 } });

      const done = await upload(w.crewA, m.id, bytes, 64 * 1024, status.body.bytesReceived);
      expect(done.body).toMatchObject({ state: "synced", bytesReceived: 300_000 });
      expect(await evidenceFor(m.id)).toHaveLength(1);
      expect(sha((await w.fetchBytes(w.ownerA, `/api/photos/${m.id}/original`)).bytes)).toBe(m.sha256);
    });

    it("serializes two copies of the same chunk: one is kept, the other is told the new offset", async () => {
      const p = await newProject();
      await assign(p.id, w.crewA);
      const bytes = jpeg(120_000);
      const m = meta(p.id, bytes);
      await w.request(w.crewA, "POST", "/api/photos", m);
      const [a, b] = await Promise.all([put(w.crewA, m.id, bytes, 0, 60_000), put(w.crewA, m.id, bytes, 0, 60_000)]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect((await upload(w.crewA, m.id, bytes, 60_000, 60_000)).body.state).toBe("synced");
    });

    it("audits the creation and the sync, not every chunk", async () => {
      const p = await newProject();
      const bytes = jpeg(100_000);
      const m = meta(p.id, bytes);
      await w.request(w.ownerA, "POST", "/api/photos", m);
      await upload(w.ownerA, m.id, bytes, 25_000);
      const { rows } = await w.pool.query("select action from audit_event where table_name = 'photo' and record_id = $1 order by id", [m.id]);
      expect(rows.map((r) => r.action)).toEqual(["insert", "update"]);
    });
  });

  describe("corrupt, oversized and mismatched uploads (FX12, A22)", () => {
    it("refuses bytes that do not match the fingerprint, keeps nothing, and takes the right bytes after", async () => {
      const p = await newProject();
      const good = jpeg(80_000);
      const m = meta(p.id, good);
      await w.request(w.ownerA, "POST", "/api/photos", m);
      const bad = Buffer.from(good);
      bad[40_000] = bad[40_000]! ^ 0xff; // one flipped byte in transit or on the phone
      const r = await upload(w.ownerA, m.id, bad, 40_000);
      expect(r).toMatchObject({ status: 422, body: { error: "hash_mismatch", offset: 0 } });
      expect(r.body.message).toMatch(/stays on the phone/);
      expect((await w.request(w.ownerA, "GET", `/api/photos/${m.id}`)).body).toMatchObject({ state: "pending", bytesReceived: 0 });
      expect(await evidenceFor(m.id)).toHaveLength(0);
      expect((await upload(w.ownerA, m.id, good, 40_000)).body.state).toBe("synced");
    });

    it("refuses bytes that are not the declared photo type", async () => {
      const p = await newProject();
      const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(5_000)]);
      const m = meta(p.id, pdf);
      expect((await w.request(w.ownerA, "POST", "/api/photos", m)).status).toBe(201);
      const r = await put(w.ownerA, m.id, pdf, 0, pdf.length);
      expect(r).toMatchObject({ status: 415, body: { error: "not_a_photo" } });
      expect((await w.request(w.ownerA, "GET", `/api/photos/${m.id}`)).body.bytesReceived).toBe(0);
    });

    it("refuses an unaccepted type, an oversized photo and an oversized chunk", async () => {
      const p = await newProject();
      const bytes = jpeg(1000);
      expect((await w.request(w.ownerA, "POST", "/api/photos", meta(p.id, bytes, { mime: "application/pdf" }))).status).toBe(400);
      const big = await w.request(w.ownerA, "POST", "/api/photos", meta(p.id, bytes, { sizeBytes: PHOTO_MAX_BYTES + 1 }));
      expect(big).toMatchObject({ status: 413, body: { error: "photo_too_large" } });
      expect(big.body.message).toMatch(/stays on the phone/);
      expect((await w.request(w.ownerA, "POST", "/api/photos", meta(p.id, bytes, { stage: "lunch_break" }))).status).toBe(400);
      expect((await w.request(w.ownerA, "POST", "/api/photos", meta(p.id, bytes, { capturedAt: "2099-01-01T00:00:00Z" }))).status).toBe(400);

      const m = meta(p.id, jpeg(9 * 1024 * 1024));
      await w.request(w.ownerA, "POST", "/api/photos", m);
      const chunk = await w.send(w.ownerA, "PUT", `/api/photos/${m.id}/content`, new Uint8Array(9 * 1024 * 1024), {
        "content-type": "application/octet-stream",
        "content-range": `bytes 0-${9 * 1024 * 1024 - 1}/${m.sizeBytes}`,
      });
      expect(chunk).toMatchObject({ status: 413, body: { error: "too_large" } });
      const wrongTotal = await w.send(w.ownerA, "PUT", `/api/photos/${m.id}/content`, new Uint8Array(10), {
        "content-type": "application/octet-stream",
        "content-range": "bytes 0-9/20",
      });
      expect(wrongTotal).toMatchObject({ status: 400, body: { error: "size_mismatch" } });
    });

    it("stops taking new photos at the company's cap (PHO-1), and the photo stays on the phone", async () => {
      const p = await newProject(w.ownerB);
      // Fill company B's store almost to the cap with one pending record (the bytes need not exist for the count).
      await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256)
         values ($1, $2, $3, 'before_work', $4, now(), 'image/jpeg', $5, $6)`,
        [randomUUID(), w.companyB, p.id, w.ownerB.userId, PHOTO_CAP_BYTES - 5_000, "0".repeat(64)],
      );
      const over = await w.request(w.ownerB, "POST", "/api/photos", meta(p.id, jpeg(6_000)));
      expect(over).toMatchObject({ status: 507, body: { error: "photo_cap_reached" } });
      expect(over.body.message).toMatch(/stays on the phone/);
      expect((await w.request(w.ownerB, "POST", "/api/photos", meta(p.id, jpeg(4_000)))).status).toBe(201);
      // Company A's room is its own.
      expect((await w.request(w.ownerA, "POST", "/api/photos", meta((await newProject()).id, jpeg(6_000)))).status).toBe(201);
    });
  });

  describe("tenants, Crew and recovery (FX02, permissions.md)", () => {
    it("keeps another company away from the photo, its bytes and its original", async () => {
      const p = await newProject();
      const bytes = jpeg(50_000);
      const m = meta(p.id, bytes);
      await w.request(w.ownerA, "POST", "/api/photos", m);
      await upload(w.ownerA, m.id, bytes);
      const bProject = await newProject(w.ownerB);
      expect((await w.request(w.ownerB, "POST", "/api/photos", meta(p.id, bytes))).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", `/api/photos/${m.id}`)).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", `/api/photos?ids=${m.id}`)).body).toEqual([]);
      expect((await w.fetchBytes(w.ownerB, `/api/photos/${m.id}/original`)).status).toBe(404);
      expect((await put(w.ownerB, m.id, bytes, 0, bytes.length)).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", `/api/projects/${p.id}/photos`)).status).toBe(404);
      // Company B cannot take company A's photo id either.
      expect((await w.request(w.ownerB, "POST", "/api/photos", meta(bProject.id, bytes, { id: m.id }))).status).toBe(409);
      // Blobs live in each company's own folder.
      expect(existsSync(join(w.blobDir, "companies", w.companyA))).toBe(true);
      expect(existsSync(join(w.blobDir, "companies", w.companyB, "photos", m.sha256.slice(0, 2), m.sha256))).toBe(false);
    });

    it("keeps Crew to their assigned jobs and their own photos, and away from originals", async () => {
      const assigned = await newProject();
      const unassigned = await newProject();
      await assign(assigned.id, w.crewA);
      const bytes = jpeg(30_000);
      const notMine = await w.request(w.crewA, "POST", "/api/photos", meta(unassigned.id, bytes));
      expect(notMine).toMatchObject({ status: 403, body: { error: "not_assigned" } });
      expect(notMine.body.message).toMatch(/stays on the phone/);
      expect((await w.request(w.crewA, "POST", "/api/photos", meta(assigned.id, bytes, { capturedBy: w.ownerA.userId }))).status).toBe(403);

      const ownerPhoto = meta(assigned.id, bytes);
      await w.request(w.ownerA, "POST", "/api/photos", ownerPhoto);
      expect((await w.request(w.crewA, "GET", `/api/photos/${ownerPhoto.id}`)).status).toBe(404);
      expect((await put(w.crewA, ownerPhoto.id, bytes, 0, bytes.length)).status).toBe(404);

      const mine = meta(assigned.id, bytes);
      await w.request(w.crewA, "POST", "/api/photos", mine);
      await upload(w.crewA, mine.id, bytes);
      expect((await w.fetchBytes(w.crewA, `/api/photos/${mine.id}/original`)).status).toBe(403);
      expect((await w.request(w.crewA, "GET", `/api/projects/${assigned.id}/photos`)).status).toBe(403);
      const list = await w.request(w.ownerA, "GET", `/api/projects/${assigned.id}/photos`);
      expect(list.body.find((x: { id: string }) => x.id === mine.id)).toMatchObject({ capturedBy: "crew-a", state: "synced" });
    });

    it("refuses Crew at the next connection when the assignment ends, and lets the Owner recover the photos", async () => {
      const p = await newProject();
      await assign(p.id, w.crewA);
      const bytes = jpeg(90_000);
      const m = meta(p.id, bytes, { stage: "decking_repairs" });
      await w.request(w.crewA, "POST", "/api/photos", m);
      await put(w.crewA, m.id, bytes, 0, 30_000);
      expect((await w.request(w.ownerA, "DELETE", `/api/projects/${p.id}/crew/${w.crewA.userId}`)).status).toBe(200);

      const refused = await put(w.crewA, m.id, bytes, 30_000, 60_000);
      expect(refused).toMatchObject({ status: 403, body: { error: "not_assigned" } });
      expect((await w.request(w.crewA, "GET", "/api/crew/jobs")).body.find((j: { id: string }) => j.id === p.id)).toBeUndefined();

      // The Owner signs in on that phone and sends what it kept: the capture stays the crew member's.
      const recovered = await upload(w.ownerA, m.id, bytes, 30_000, 30_000);
      expect(recovered.body.state).toBe("synced");
      const row = (await w.pool.query("select captured_by, uploaded_by from photo where id = $1", [m.id])).rows[0];
      expect(row).toEqual({ captured_by: w.crewA.userId, uploaded_by: w.ownerA.userId });
      // A photo the phone never managed to announce is recovered the same way.
      const never = meta(p.id, jpeg(20_000));
      const created = await w.request(w.ownerA, "POST", "/api/photos", { ...never, capturedBy: w.crewA.userId });
      expect(created.status).toBe(201);
      expect((await w.pool.query("select captured_by from photo where id = $1", [never.id])).rows[0].captured_by).toBe(w.crewA.userId);
      expect((await w.request(w.ownerA, "POST", "/api/photos", { ...meta(p.id, jpeg(1000)), capturedBy: w.ownerB.userId })).status).toBe(400);
    });

    it("refuses a revoked crew member at the next connection", async () => {
      const crew = await (async () => {
        const invite = await w.request(w.ownerA, "POST", "/api/members", { email: "crew-gone@company-a.test", name: "Crew Gone", role: "crew" });
        const password = `Rooftec-test-${randomBytes(6).toString("hex")}`;
        await w.request(null, "POST", "/api/auth/reset-password", { token: invite.body.setPasswordToken, newPassword: password });
        const s = await signIn(w, "crew-gone@company-a.test", password);
        return { membershipId: invite.body.member.id, userId: invite.body.member.user_id, cookie: s.cookie } as Member;
      })();
      const p = await newProject();
      await assign(p.id, crew);
      const bytes = jpeg(10_000);
      const m = meta(p.id, bytes);
      expect((await w.request(crew, "POST", "/api/photos", m)).status).toBe(201);
      await w.request(w.ownerA, "DELETE", `/api/members/${crew.membershipId}`);
      expect((await put(crew, m.id, bytes, 0, bytes.length)).status).toBe(401);
    });

    it("refuses a section from another property", async () => {
      const p = await newProject();
      const other = await newProject();
      const structure = await w.request(w.ownerA, "POST", `/api/properties/${other.property_id}/structures`, { name: "House", kind: "house" });
      const section = await w.request(w.ownerA, "POST", `/api/structures/${structure.body.id}/sections`, { name: "Front" });
      expect(section.status).toBe(201);
      const r = await w.request(w.ownerA, "POST", "/api/photos", meta(p.id, jpeg(1000), { sectionId: section.body.id }));
      expect(r.status).toBe(400);
    });
  });

  describe("records that do not change (invariant 2, photo-contract.md)", () => {
    it("keeps a synced photo's original and evidence, and its capture record, as they are", async () => {
      const p = await newProject();
      const bytes = jpeg(20_000);
      const m = meta(p.id, bytes);
      await w.request(w.ownerA, "POST", "/api/photos", m);
      await upload(w.ownerA, m.id, bytes);
      await expect(w.pool.query("update photo set blob_key = 'companies/x' where id = $1", [m.id])).rejects.toThrow(/keeps its original/);
      await expect(w.pool.query("update photo set state = 'pending', blob_key = null, evidence_id = null where id = $1", [m.id])).rejects.toThrow();
      await expect(w.pool.query("update photo set captured_at = now() where id = $1", [m.id])).rejects.toThrow(/capture record/);
      await expect(w.pool.query("update photo set stage = 'finished_cleanup' where id = $1", [m.id])).rejects.toThrow(/capture record/);
      await expect(w.pool.query("delete from photo where id = $1", [m.id])).rejects.toThrow(/append-only/);
      await w.pool.query("update photo set durable_at = now() where id = $1", [m.id]);
      await expect(w.pool.query("update photo set durable_at = now() + interval '1 day' where id = $1", [m.id])).rejects.toThrow(/set once/);
    });

    it("ends an assignment once and never deletes it", async () => {
      const p = await newProject();
      await assign(p.id, w.crewA);
      const { rows } = await w.pool.query("select id from crew_assignment where project_id = $1", [p.id]);
      await expect(w.pool.query("update crew_assignment set user_id = $2 where id = $1", [rows[0].id, w.ownerA.userId])).rejects.toThrow(/only ends/);
      await expect(w.pool.query("delete from crew_assignment where id = $1", [rows[0].id])).rejects.toThrow(/append-only/);
      await w.request(w.ownerA, "DELETE", `/api/projects/${p.id}/crew/${w.crewA.userId}`);
      await expect(w.pool.query("update crew_assignment set ended_at = now() where id = $1", [rows[0].id])).rejects.toThrow(/only ends/);
    });
  });

  describe("a wiped server (A10)", () => {
    it("takes the same bytes again when the original went missing, and the record stays as it was", async () => {
      const p = await newProject();
      await assign(p.id, w.crewA);
      const bytes = jpeg(70_000);
      const m = meta(p.id, bytes);
      await w.request(w.crewA, "POST", "/api/photos", m);
      await upload(w.crewA, m.id, bytes);
      const before = (await w.pool.query("select evidence_id, blob_key, synced_at from photo where id = $1", [m.id])).rows[0];
      rmSync(join(w.blobDir, before.blob_key));

      const status = await w.request(w.crewA, "GET", `/api/photos?ids=${m.id}`);
      expect(status.body).toEqual([expect.objectContaining({ id: m.id, state: "synced", originalStored: false, bytesReceived: 0 })]);
      expect((await w.fetchBytes(w.ownerA, `/api/photos/${m.id}/original`)).status).toBe(410);
      const again = await upload(w.crewA, m.id, bytes);
      expect(again.body).toMatchObject({ state: "synced", originalStored: true });
      const after = (await w.pool.query("select evidence_id, blob_key, synced_at from photo where id = $1", [m.id])).rows[0];
      expect(after).toEqual(before);
      expect(await evidenceFor(m.id)).toHaveLength(1);
      expect(sha((await w.fetchBytes(w.ownerA, `/api/photos/${m.id}/original`)).bytes)).toBe(m.sha256);
      const audit = await w.pool.query("select after from audit_event where table_name = 'photo' and record_id = $1 and action = 'update' order by id", [m.id]);
      expect(audit.rows.at(-1)?.after).toEqual({ originalRestored: before.blob_key });
    });

    it("forgets nothing on the phone's side: an unknown id is simply absent, so the phone sends it again", async () => {
      const unknown = randomUUID();
      const r = await w.request(w.crewA, "GET", `/api/photos?ids=${unknown}`);
      expect(r).toMatchObject({ status: 200, body: [] });
    });
  });

  it("leaves no partial files behind once photos are synced", () => {
    const partialDir = join(w.blobDir, "partial", w.companyA);
    const leftovers = existsSync(partialDir) ? readdirSync(partialDir) : [];
    // Only uploads deliberately left unfinished above (the type-mismatch and Owner-recovery cases) may remain.
    expect(leftovers.length).toBeLessThanOrEqual(2);
  });
});
