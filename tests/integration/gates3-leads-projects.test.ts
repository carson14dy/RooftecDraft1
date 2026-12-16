import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// Gates 3, PR A1 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): the lead and project stops that were refusals are warnings with an
// Acknowledge. Each: 409 acknowledge_required without it and nothing written; success with it; a warning_ack row; History lists it where the subject has a job.
// Kept refusals (the database or exception 3 forbids them) are asserted at the end. Synthetic data only.
describe.skipIf(!hasDatabase)("Gates 3 A1: lead and project warnings", () => {
  let w: World;
  let street = 100;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => w?.close());

  const lead = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Call back", nextActionDue: "2026-12-20",
    property: { addressLine: `${street++} Gates Three Ave`, city: "Sioux Falls" }, ...over,
  });
  const post = (path: string, body: unknown, m: Member = w.ownerA) => w.request(m, "POST", path, body);
  const acks = async (subjectId: string) => (await w.pool.query("select warning_key, project_id from warning_ack where subject_id = $1", [subjectId])).rows;
  const fingerprints = (r: { body: { warnings: { fingerprint: string }[] } }) => r.body.warnings.map((x) => x.fingerprint);
  const projectCount = async () => Number((await w.pool.query("select count(*) as n from project")).rows[0].n);
  const historyHas = async (id: string) =>
    (await w.request(w.ownerA, "GET", `/api/projects/${id}/history`)).body.history.some((h: { record: string }) => h.record.startsWith("Warning acknowledged"));
  const made = async () => (await post("/api/projects", lead())).body.project as { id: string; revision: number };

  it("a missing next action or due date: 409 with nothing written, then the lead is made with a stated placeholder", async () => {
    const body = lead({ nextAction: "  ", nextActionDue: undefined });
    const before = await projectCount();
    const asked = await post("/api/projects", body);
    expect([asked.status, asked.body.error, asked.body.warnings[0].key]).toEqual([409, "acknowledge_required", "project.open_without_next_action"]);
    expect(asked.body.warnings[0].values.missing).toEqual(["next action", "due date"]);
    expect(asked.body.message).toContain("Not set: next action, due date");
    expect(await projectCount()).toBe(before);
    expect(await acks(body.idempotencyKey)).toHaveLength(0);
    const done = await post("/api/projects", { ...body, acknowledge: fingerprints(asked) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.project.next_action).toBe("No next action set (warning acknowledged).");
    expect(done.body.project.next_action_due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await acks(body.idempotencyKey)).toEqual([{ warning_key: "project.open_without_next_action", project_id: null }]);
    // the same request again returns the Project it made and asks nothing
    expect((await post("/api/projects", body)).body).toMatchObject({ created: false, reason: "same_request" });
  });

  it("a malformed due date is still a 400 (a bad value, not a missing one)", async () => {
    const r = await post("/api/projects", lead({ nextActionDue: "Nov 9" }));
    expect(r.status).toBe(400);
  });

  it("a retired lead source on a new lead: 409, then the lead keeps the source key", async () => {
    const e = (await w.request(w.ownerA, "GET", "/api/lead-sources")).body.sources.find((x: { key: string }) => x.key === "yard_sign");
    expect((await w.request(w.ownerA, "PATCH", "/api/lead-sources/yard_sign", { retired: true, revision: e.revision })).status).toBe(200);
    const body = lead({ leadSource: "yard_sign" });
    const asked = await post("/api/projects", body);
    expect([asked.status, asked.body.warnings[0].key, asked.body.warnings[0].values]).toEqual([409, "project.lead_source_retired", { leadSource: "yard_sign" }]);
    const done = await post("/api/projects", { ...body, acknowledge: fingerprints(asked) });
    expect(done.status).toBe(201);
    expect(done.body.project.lead_source).toBe("yard_sign");
    expect(await acks(body.idempotencyKey)).toHaveLength(1);
  });

  it("an accountable person who left: 409, then the job names them; a stranger from another company is still a 400", async () => {
    const gone = await w.addMember(w.companyA, "estimator", "gone-g3@company-a.test");
    await w.pool.query("update membership set revoked_at = now() where user_id = $1", [gone.userId]);
    const body = lead({ accountableUserId: gone.userId });
    const asked = await post("/api/projects", body);
    expect([asked.status, asked.body.warnings[0].key]).toEqual([409, "project.accountable_not_active"]);
    const done = await post("/api/projects", { ...body, acknowledge: fingerprints(asked) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.project.accountable_user_id).toBe(gone.userId);
    expect((await post("/api/projects", lead({ accountableUserId: w.ownerB.userId }))).status).toBe(400);
  });

  it("PATCH without a next action or due date: 409 and nothing changed, then it is kept as it was; the warning shows in History", async () => {
    const p = await made();
    const patch = (body: Record<string, unknown>) => w.request(w.ownerA, "PATCH", `/api/projects/${p.id}`, { accountableUserId: w.ownerA.userId, revision: p.revision, ...body });
    const asked = await patch({ nextAction: "", nextActionDue: "" });
    expect([asked.status, asked.body.warnings[0].key]).toEqual([409, "project.open_without_next_action"]);
    expect((await w.request(w.ownerA, "GET", `/api/projects/${p.id}`)).body).toMatchObject({ next_action: "Call back", revision: p.revision });
    const done = await patch({ nextAction: "", nextActionDue: "", acknowledge: fingerprints(asked) });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ next_action: "Call back", next_action_due: "2026-12-20" });
    expect(await acks(p.id)).toEqual([{ warning_key: "project.open_without_next_action", project_id: p.id }]);
    expect(await historyHas(p.id)).toBe(true);
  });

  it("marking a lead dead with no reason: 409, then it is dead with the stated reason; restoring with none is the same", async () => {
    const p = await made();
    const cls = (body: Record<string, unknown>) => post(`/api/projects/${p.id}/lead-class`, body);
    const asked = await cls({ leadClass: "dead", revision: p.revision });
    expect([asked.status, asked.body.warnings[0].key]).toEqual([409, "project.lead_class_without_reason"]);
    expect((await w.request(w.ownerA, "GET", `/api/projects/${p.id}`)).body.lead_class).toBe("unverified");
    const dead = await cls({ leadClass: "dead", revision: p.revision, acknowledge: fingerprints(asked) });
    expect(dead.status, JSON.stringify(dead.body)).toBe(200);
    expect(dead.body).toMatchObject({ lead_class: "dead", lead_class_reason: "No reason given (warning acknowledged)." });
    const back = await cls({ leadClass: "active", revision: dead.body.revision });
    expect(back.status).toBe(409);
    const restored = await cls({ leadClass: "active", revision: dead.body.revision, acknowledge: fingerprints(back) });
    expect(restored.status).toBe(200);
    expect(restored.body.lead_class).toBe("active");
    expect((await acks(p.id)).map((r) => r.warning_key)).toEqual(["project.lead_class_without_reason", "project.lead_class_without_reason"]);
    expect(await historyHas(p.id)).toBe(true);
  });

  it("clearing a phone or email: 409, then the value and its consent are cleared; the lead page read shows none", async () => {
    const p = (await post("/api/projects", lead({ contact: { name: "Synthetic Person", phone: "605-555-0161", email: "synthetic@example.test", consentCall: true, consentText: true, consentEmail: true } }))).body.project;
    const read = async () => (await w.request(w.ownerA, "GET", `/api/projects/${p.id}`)).body.contacts[0];
    const c = await read();
    const point = (kind: string) => c.points.find((x: { kind: string }) => x.kind === kind);
    const body = { phone: "", phoneRevision: point("phone").revision, email: "", emailRevision: point("email").revision };
    const asked = await post(`/api/projects/${p.id}/contact`, body);
    expect([asked.status, asked.body.warnings[0].key]).toEqual([409, "contact.clear_value"]);
    expect(asked.body.message).toContain("also clears its consent");
    expect((await read()).points).toHaveLength(2);
    const done = await post(`/api/projects/${p.id}/contact`, { ...body, acknowledge: fingerprints(asked) });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ phone: null, email: null, consentReset: ["phone", "email"] });
    expect((await read()).points).toEqual([]);
    const row = (await w.pool.query("select value, normalized, consent_call, consent_text, consent_email, consent_recorded_at from contact_point where contact_id = $1", [c.id])).rows;
    expect(row).toHaveLength(2);
    for (const r of row) expect(r).toMatchObject({ value: "", normalized: "", consent_call: false, consent_text: false, consent_email: false, consent_recorded_at: null });
    expect((await acks(c.id)).map((r) => r.warning_key)).toEqual(["contact.clear_value"]);
    expect(await historyHas(p.id)).toBe(true);
    // clearing what is already clear asks nothing; a number can be entered again
    const phoneRev = async () => (await w.pool.query("select revision from contact_point where contact_id = $1 and kind = 'phone'", [c.id])).rows[0].revision;
    expect((await post(`/api/projects/${p.id}/contact`, { phone: "", phoneRevision: await phoneRev() })).status).toBe(200);
    const again = await post(`/api/projects/${p.id}/contact`, { phone: "605-555-0162", phoneRevision: await phoneRev() });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect((await read()).points).toHaveLength(1);
  });

  describe("kept: the database or exception 3 makes these impossible", () => {
    it("a visit that arrived is not cancelled or moved, and a cancelled visit is not marked arrived (the database trigger raises the same)", async () => {
      const p = await made();
      const visit = (await post(`/api/projects/${p.id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" })).body;
      expect((await post(`/api/appointments/${visit.id}/arrived`, {})).status).toBe(201);
      const cancel = await post(`/api/appointments/${visit.id}/cancel`, { reason: "weather", revision: visit.revision });
      expect([cancel.status, cancel.body.error]).toEqual([409, "arrived"]);
      expect((await post(`/api/appointments/${visit.id}/reschedule`, { startsAt: "2026-12-22T15:00:00Z", revision: visit.revision })).status).toBe(409);
      // the same rule in the database, as the app's own role
      await expect(asMember(w, w.ownerA, (c) => c.query("update appointment set state = 'cancelled', cancel_reason = 'x' where id = $1", [visit.id]))).rejects.toThrow(/arrived cannot be cancelled/);
      const other = (await post(`/api/projects/${p.id}/appointments`, { startsAt: "2026-12-23T15:00:00Z" })).body;
      expect((await post(`/api/appointments/${other.id}/cancel`, { reason: "x", revision: other.revision })).status).toBe(200);
      expect((await post(`/api/appointments/${other.id}/arrived`, {})).body.error).toBe("cancelled");
    });

    it("a lead with no customer on file says what to add; a property with no address and no pin says what to add", async () => {
      const p = await made();
      const r = await post(`/api/projects/${p.id}/contact`, { name: "Nobody" });
      expect([r.status, r.body.error]).toEqual([409, "no_contact"]);
      expect(r.body.message).toContain("name, phone or email");
      const none = await post("/api/projects", lead({ property: {} }));
      expect([none.status, none.body.message]).toEqual([400, "A Property needs an address or a pin. Add a street address and city, or drop a pin on the map."]);
    });
  });
});
