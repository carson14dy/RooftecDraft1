import { createHash, randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// Carson DeYoung, 2026-12-10, A29 question 1 ("1. yes"): Sales log calls, book and change visits and record outcomes on a job that is their own (sold or accountable);
// the General contractor stays refused; the Project manager keeps every job. And A30 question 4 ("4. yes"): the Project manager lists the photos of every job, Sales of their own.
// Synthetic people and addresses only.
describe.skipIf(!hasDatabase)("Sales work their own jobs' contacts and visits; the photo list", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let other: Member; // Sales, who sold none of these jobs
  let accountable: Member; // Sales, accountable for one
  let street = 700;
  const open = async () => {
    const id = (await w.request(w.ownerA, "POST", "/api/projects", {
      idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Call back", nextActionDue: "2026-12-20",
      property: { addressLine: `${street++} Contact Ave`, city: "Sioux Falls" }, contact: { name: "Dana Lindqvist", phone: "605-555-0177", consentCall: true },
    })).body.project.id as string;
    return id;
  };
  const mine = async () => {
    const id = await open();
    await w.pool.query("update project set sold_by = $2 where id = $1", [id, w.estimatorA.userId]);
    return id;
  };
  const post = (m: Member, path: string, body: unknown = {}) => w.request(m, "POST", path, body);

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-sc@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-sc@company-a.test");
    other = await w.addMember(w.companyA, "estimator", "other-sc@company-a.test");
    accountable = await w.addMember(w.companyA, "estimator", "acct-sc@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("Sales on a job they sold log a call, book, confirm, mark arrived, reschedule and cancel visits, and record an outcome", async () => {
    const id = await mine();
    const s = w.estimatorA;
    const call = await post(s, `/api/projects/${id}/calls`, { outcome: "answered", note: "Talked it through" });
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    const a = (await post(s, `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z", endsAt: "2026-12-21T16:00:00Z" })).body;
    expect((await post(s, `/api/appointments/${a.id}/confirm`, { revision: a.revision, note: "Gate code on the fence" })).status).toBe(200);
    const arrived = await post(s, `/api/appointments/${a.id}/arrived`, {});
    expect(arrived.status, JSON.stringify(arrived.body)).toBe(201);
    expect(arrived.body.arrivedBy).toBe(s.userId);
    const b = (await post(s, `/api/projects/${id}/appointments`, { startsAt: "2026-12-22T15:00:00Z" })).body;
    const moved = await post(s, `/api/appointments/${b.id}/reschedule`, { revision: b.revision, startsAt: "2026-12-23T15:00:00Z" });
    expect(moved.status, JSON.stringify(moved.body)).toBe(201);
    const c = moved.body;
    const cancelled = await post(s, `/api/appointments/${c.id}/cancel`, { revision: c.revision, reason: "Customer is away" });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect((await post(s, `/api/projects/${id}/outcomes`, { kind: "opt_out", note: "Asked to stop" })).status).toBe(201);
    const read = (await w.request(s, "GET", `/api/projects/${id}`)).body;
    expect(read.calls).toHaveLength(1);
    expect(read.appointments.find((x: { id: string }) => x.id === a.id)).toMatchObject({ state: "confirmed", arrived_by: s.userId });
    expect(read.first_contact_at).not.toBeNull();
  });

  it("a Sales member accountable for the job works it too", async () => {
    const id = await open();
    await w.pool.query("update project set accountable_user_id = $2 where id = $1", [id, accountable.userId]);
    expect((await post(accountable, `/api/projects/${id}/calls`, { outcome: "no_answer" })).status).toBe(201);
    const a = (await post(accountable, `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" })).body;
    expect((await post(accountable, `/api/appointments/${a.id}/arrived`, {})).status).toBe(201);
    expect((await w.request(accountable, "GET", `/api/projects/${id}`)).body.may).toMatchObject({ logCall: true, bookVisit: true, manage: false });
  });

  it("Sales on a job that is not theirs are refused every one of them, and nothing is written", async () => {
    const id = await mine();
    const a = (await post(w.ownerA, `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" })).body;
    const refusals = [
      post(other, `/api/projects/${id}/calls`, { outcome: "answered" }),
      post(other, `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" }),
      post(other, `/api/appointments/${a.id}/confirm`, { revision: a.revision }),
      post(other, `/api/appointments/${a.id}/arrived`, {}),
      post(other, `/api/appointments/${a.id}/reschedule`, { revision: a.revision, startsAt: "2026-12-24T15:00:00Z" }),
      post(other, `/api/appointments/${a.id}/cancel`, { revision: a.revision, reason: "no" }),
      post(other, `/api/projects/${id}/outcomes`, { kind: "opt_out" }),
    ];
    for (const r of await Promise.all(refusals)) expect({ status: r.status, error: r.body.error }).toEqual({ status: 403, error: "not_your_job" });
    const read = (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body;
    expect(read.calls).toHaveLength(0);
    expect(read.outcomes).toHaveLength(0);
    expect(read.appointments).toHaveLength(1);
    expect(read.appointments[0]).toMatchObject({ state: "proposed", arrived_at: null });
    expect((await post(other, `/api/appointments/${randomUUID()}/confirm`, { revision: 1 })).status).toBe(404);
  });

  it("the General contractor and Crew stay refused; the Project manager and the Owner work every job", async () => {
    const id = await mine();
    const a = (await post(w.ownerA, `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" })).body;
    for (const m of [gc, w.crewA]) {
      for (const r of [post(m, `/api/projects/${id}/calls`, { outcome: "answered" }), post(m, `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" }), post(m, `/api/appointments/${a.id}/arrived`, {}), post(m, `/api/projects/${id}/outcomes`, { kind: "opt_out" })])
        expect((await r).status).toBe(403);
    }
    expect((await post(pm, `/api/projects/${id}/calls`, { outcome: "answered" })).status).toBe(201);
    expect((await post(pm, `/api/appointments/${a.id}/arrived`, {})).status).toBe(201);
    expect((await post(w.ownerA, `/api/projects/${id}/outcomes`, { kind: "opt_out" })).status).toBe(201);
  });

  it("the database guard on arrived names the same people: a Sales login on a job not theirs is refused beneath the route", async () => {
    const id = await mine();
    const a = (await post(w.ownerA, `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" })).body;
    await expect(
      withTenant(w.requests, { companyId: w.companyA, userId: other.userId }, (c) => c.query("update appointment set arrived_at = now() where id = $1", [a.id])),
    ).rejects.toThrow(/marks a visit arrived/);
    await expect(
      withTenant(w.requests, { companyId: w.companyA, userId: w.estimatorA.userId }, (c) => c.query("update appointment set arrived_at = now() where id = $1 returning arrived_by", [a.id])),
    ).resolves.toMatchObject({ rows: [{ arrived_by: w.estimatorA.userId }] });
  });

  it("the Log a contact list: GET /api/projects marks each job's mayLog, and the seller is not named", async () => {
    const id = await mine();
    const rows = async (m: Member) => (await w.request(m, "GET", "/api/projects")).body as Array<{ id: string; mayLog: boolean }>;
    expect((await rows(w.estimatorA)).find((r) => r.id === id)?.mayLog).toBe(true);
    expect((await rows(other)).find((r) => r.id === id)?.mayLog).toBe(false);
    expect((await rows(gc)).find((r) => r.id === id)?.mayLog).toBe(false);
    for (const m of [w.ownerA, pm]) expect((await rows(m)).find((r) => r.id === id)?.mayLog).toBe(true);
    expect(Object.keys((await rows(other))[0]!)).not.toContain("sold_by");
  });

  describe("A30 question 4: the photo list", () => {
    const jpeg = () => {
      const b = randomBytes(600);
      b.set([0xff, 0xd8, 0xff, 0xe0], 0);
      b.set([0xff, 0xd9], 598);
      return b;
    };
    const photoOn = async (projectId: string) => {
      const bytes = jpeg();
      const meta = { id: randomUUID(), projectId, stage: "inspection", capturedAt: new Date(Date.now() - 60_000).toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
      expect((await post(w.ownerA, "/api/photos", meta)).status).toBe(201);
      return meta.id;
    };
    const list = (m: Member, id: string) => w.request(m, "GET", `/api/projects/${id}/photos`);
    const flag = async (m: Member, id: string) => (await w.request(m, "GET", `/api/projects/${id}/overview`)).body.canListPhotos;

    it("the Project manager lists any job's photos; Sales their own and no other; the Owner and the General contractor as before; Crew not", async () => {
      const own = await mine();
      const notOwn = await open();
      const p1 = await photoOn(own);
      const p2 = await photoOn(notOwn);
      expect((await list(pm, own)).body.map((r: { id: string }) => r.id)).toEqual([p1]);
      expect((await list(pm, notOwn)).body.map((r: { id: string }) => r.id)).toEqual([p2]);
      expect((await list(w.estimatorA, own)).body.map((r: { id: string }) => r.id)).toEqual([p1]);
      const refused = await list(w.estimatorA, notOwn);
      expect({ status: refused.status, error: refused.body.error }).toEqual({ status: 403, error: "not_your_job" });
      expect((await list(w.ownerA, notOwn)).status).toBe(200);
      expect((await list(gc, notOwn)).status).toBe(200);
      expect((await list(w.crewA, own)).status).toBe(403);
      expect((await list(w.estimatorA, randomUUID())).status).toBe(404);
    });

    it("the overview's canListPhotos is the same answer; canOpenPhotos (the original) is unchanged: the Owner and the General contractor only", async () => {
      const own = await mine();
      const notOwn = await open();
      for (const [m, j, want] of [[pm, own, true], [pm, notOwn, true], [w.estimatorA, own, true], [w.estimatorA, notOwn, false], [w.ownerA, notOwn, true], [gc, notOwn, true]] as const) {
        expect({ who: m.email, flag: await flag(m, j) }).toEqual({ who: m.email, flag: want });
        expect((await list(m, j)).status === 200).toBe(want);
      }
      for (const m of [pm, w.estimatorA]) expect((await w.request(m, "GET", `/api/projects/${own}/overview`)).body.canOpenPhotos).toBe(false);
      const photo = await photoOn(own);
      for (const m of [pm, w.estimatorA]) expect((await w.request(m, "GET", `/api/photos/${photo}/original`)).status).toBe(403);
    });

    it("a General contractor whose stored Pipeline is none still lists photos, as on main (photo.read decides); the flag says the same", async () => {
      const notOwn = await open();
      const p1 = await photoOn(notOwn);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "general_contractor", area: "pipeline", level: "none" })).status).toBe(201);
      try {
        const r = await list(gc, notOwn);
        expect({ status: r.status, ids: r.status === 200 ? r.body.map((x: { id: string }) => x.id) : r.body }).toEqual({ status: 200, ids: [p1] });
        expect(await flag(gc, notOwn)).toBe(true);
      } finally {
        await w.pool.query("alter table role_permission disable trigger user");
        await w.pool.query("delete from role_permission where role = 'general_contractor' and area = 'pipeline'");
        await w.pool.query("alter table role_permission enable trigger user");
      }
    });
  });
});
