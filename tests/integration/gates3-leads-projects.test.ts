import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { mergedStops } from "../../server/deliveries";
import { paperSendControls } from "../../server/paper-send";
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

  it("a 150-character idempotency key acknowledges: the subject id is the key's sha256 (warning_ack.subject_id holds 80)", async () => {
    const body = lead({ nextAction: "", nextActionDue: undefined, idempotencyKey: "k".repeat(150) });
    const asked = await post("/api/projects", body);
    expect([asked.status, asked.body.error]).toEqual([409, "acknowledge_required"]);
    const done = await post("/api/projects", { ...body, acknowledge: fingerprints(asked) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    const subject = createHash("sha256").update(body.idempotencyKey as string).digest("hex");
    expect(await acks(subject)).toEqual([{ warning_key: "project.open_without_next_action", project_id: null }]);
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

  it("with two phones, one cleared: a later edit changes the phone the page shows, not the blank row", async () => {
    const p = (await post("/api/projects", lead({ contact: { name: "Two Phones", phone: "605-555-0181" } }))).body.project;
    const read = async () => (await w.request(w.ownerA, "GET", `/api/projects/${p.id}`)).body.contacts[0];
    const c = await read();
    await w.pool.query("insert into contact_point (company_id, contact_id, kind, value, normalized) values ($1, $2, 'phone', '605-555-0182', '6055550182')", [w.companyA, c.id]);
    const first = c.points.find((x: { kind: string }) => x.kind === "phone");
    // clear the first phone (the one the route finds first when both have a value)
    const body = { phone: "", phoneRevision: first.revision };
    const asked = await post(`/api/projects/${p.id}/contact`, body);
    expect(asked.status).toBe(409);
    expect((await post(`/api/projects/${p.id}/contact`, { ...body, acknowledge: fingerprints(asked) })).status).toBe(200);
    const shown = (await read()).points.filter((x: { kind: string }) => x.kind === "phone");
    expect(shown.map((x: { value: string }) => x.value)).toEqual(["605-555-0182"]);
    const edit = await post(`/api/projects/${p.id}/contact`, { phone: "605-555-0183", phoneRevision: shown[0].revision });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    expect(edit.body.phone).toMatchObject({ id: shown[0].id, value: "605-555-0183" });
    const rows = (await w.pool.query("select id, normalized from contact_point where contact_id = $1 and kind = 'phone' order by created_at, id", [c.id])).rows;
    expect(rows.map((r) => r.normalized).sort()).toEqual(["", "6055550183"]);
    expect((await read()).points.filter((x: { kind: string }) => x.kind === "phone")).toHaveLength(1);
  });

  describe("a cleared phone is no phone: it is never matched, offered or counted", () => {
    const phoneLead = async (phone: string, name: string) => {
      const p = (await post("/api/projects", lead({ contact: { name, phone, consentCall: true, consentText: true } }))).body.project;
      const c = (await w.request(w.ownerA, "GET", `/api/projects/${p.id}`)).body.contacts[0];
      const point = c.points.find((x: { kind: string }) => x.kind === "phone");
      const pcId = (await w.pool.query("select id from project_contact where project_id = $1", [p.id])).rows[0].id as string;
      return { p, contactId: c.id as string, revision: c.revision as number, point: point as { id: string; revision: number }, pcId };
    };
    const clearIt = async (x: Awaited<ReturnType<typeof phoneLead>>) => {
      const body = { phone: "", phoneRevision: x.point.revision };
      const asked = await post(`/api/projects/${x.p.id}/contact`, body);
      expect(asked.status).toBe(409);
      expect((await post(`/api/projects/${x.p.id}/contact`, { ...body, acknowledge: fingerprints(asked) })).status).toBe(200);
    };
    const sql = <T>(fn: (c: import("pg").PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);

    it("an opt-out on one cleared phone does not opt out another cleared phone", async () => {
      const a = await phoneLead("605-555-0171", "Blank One");
      const b = await phoneLead("605-555-0172", "Blank Two");
      await clearIt(a);
      await clearIt(b);
      expect((await post(`/api/projects/${a.p.id}/outcomes`, { kind: "opt_out" })).status).toBe(201);
      const states = await sql(async (c) => ({
        a: (await c.query("select contact_point_opted_out($1) as o, contact_point_may_contact($1, 'text') as m", [a.point.id])).rows[0],
        b: (await c.query("select contact_point_opted_out($1) as o, contact_point_may_contact($1, 'text') as m", [b.point.id])).rows[0],
      }));
      expect(states.a).toEqual({ o: true, m: false }); // its own customer opted out
      expect(states.b).toEqual({ o: false, m: false }); // a blank value never matches another blank value; and a blank point is never offered
    });

    it("a customer's other, real phone is not refused for the blank one merged into it", async () => {
      const real = await phoneLead("605-555-0173", "Real Phone");
      const gone = await phoneLead("605-555-0174", "Gone Phone");
      await clearIt(gone);
      const key = randomUUID();
      const merged = await post(`/api/customers/${gone.contactId}/merge`, { into: real.contactId, revision: gone.revision, idempotencyKey: key });
      const done = merged.status === 409 ? await post(`/api/customers/${gone.contactId}/merge`, { into: real.contactId, revision: gone.revision, idempotencyKey: key, acknowledge: fingerprints(merged) }) : merged;
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      const r = await sql(async (c) => ({
        may: (await c.query("select contact_point_may_contact($1, 'text', $2) as m", [real.point.id, real.p.id])).rows[0].m,
        stops: await mergedStops(c, gone.pcId),
      }));
      expect(r.may).toBe(true);
      expect(r.stops.consentFalseText).toBe(false);
      // the customer's panel lists the one real number, not the blank
      const panel = (await w.request(w.ownerA, "GET", `/api/customers/${real.contactId}`)).body;
      expect(panel.contactPoints).toHaveLength(1);
      expect(panel.contactPoints[0]).toMatchObject({ id: real.point.id, contact: "605-555-0173" });
    });

    it("a blank phone is not a send target for a paper, and a delivery rechecks it as gone", async () => {
      const x = await phoneLead("605-555-0175", "Send Target");
      const doc = { id: randomUUID(), kind: "receipt" } as never;
      const agreement = { state: "executed", project_id: x.p.id } as never;
      await w.pool.query("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail) values ($1, 'e_records_consent', 'manual', 'project_contact', $2, $3::jsonb)", [w.companyA, x.pcId, JSON.stringify({ channel: "sms" })]);
      const offered = await sql((c) => paperSendControls(c, agreement, [doc]));
      expect(offered.get((doc as { id: string }).id)?.text?.recipients).toEqual([{ projectContactId: x.pcId, contactPointId: x.point.id, name: "Send Target" }]);
      await clearIt(x);
      // consent is also cleared, so give the blank point every yes the database allows: it must still not be offered
      await w.pool.query("update contact_point set consent_text = true where id = $1", [x.point.id]);
      const after = await sql((c) => paperSendControls(c, agreement, [doc]));
      expect(after.get((doc as { id: string }).id)).toBeUndefined();
    });
  });

  describe("visits: a visit that arrived and a cancelled visit", () => {
    const visitOf = async () => {
      const p = await made();
      const v = (await post(`/api/projects/${p.id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" })).body as { id: string; revision: number };
      return { p, v };
    };
    const row = async (id: string) => (await w.pool.query("select state, arrived_at, arrived_by, cancel_reason from appointment where id = $1", [id])).rows[0];
    const ackKeys = async (id: string) => (await acks(id)).map((r) => r.warning_key);

    it("cancelling a visit that arrived: 409 with nothing written, then it is cancelled and the arrival time stays the first one", async () => {
      const { p, v } = await visitOf();
      const arrived = await post(`/api/appointments/${v.id}/arrived`, {});
      expect(arrived.status).toBe(201);
      const first = await row(v.id);
      const body = { reason: "weather", revision: arrived.body.revision };
      const asked = await post(`/api/appointments/${v.id}/cancel`, body);
      expect([asked.status, asked.body.error, asked.body.warnings[0].key]).toEqual([409, "acknowledge_required", "appointment.change_after_arrival"]);
      expect(await row(v.id)).toMatchObject({ state: "proposed", cancel_reason: null });
      expect(await ackKeys(v.id)).toEqual([]);
      const done = await post(`/api/appointments/${v.id}/cancel`, { ...body, acknowledge: fingerprints(asked) });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      const after = await row(v.id);
      expect(after).toMatchObject({ state: "cancelled", cancel_reason: "weather" });
      expect(after.arrived_at).toEqual(first.arrived_at);
      expect(await ackKeys(v.id)).toEqual(["appointment.change_after_arrival"]);
      expect(await historyHas(p.id)).toBe(true);
    });

    it("moving a visit that arrived: 409, then the new visit is made; a different new time asks again", async () => {
      const { v } = await visitOf();
      const arrived = await post(`/api/appointments/${v.id}/arrived`, {});
      expect(arrived.status).toBe(201);
      const body = { startsAt: "2026-12-22T15:00:00Z", revision: arrived.body.revision };
      const asked = await post(`/api/appointments/${v.id}/reschedule`, body);
      expect([asked.status, asked.body.warnings[0].key]).toEqual([409, "appointment.change_after_arrival"]);
      expect(asked.body.warnings[0].values).toMatchObject({ action: "reschedule", newStart: "2026-12-22T15:00:00.000Z" });
      expect((await row(v.id)).state).toBe("proposed");
      const elsewhere = await post(`/api/appointments/${v.id}/reschedule`, { ...body, startsAt: "2026-12-23T15:00:00Z", acknowledge: fingerprints(asked) });
      expect([elsewhere.status, elsewhere.body.error]).toEqual([409, "acknowledge_required"]);
      const done = await post(`/api/appointments/${v.id}/reschedule`, { ...body, acknowledge: fingerprints(asked) });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(done.body).toMatchObject({ rescheduled_from: v.id, state: "proposed" });
      expect((await row(v.id)).state).toBe("cancelled");
    });

    it("a stale revision on an acknowledged cancel is still the stale answer and records no press", async () => {
      const { v } = await visitOf();
      expect((await post(`/api/appointments/${v.id}/arrived`, {})).status).toBe(201);
      const asked = await post(`/api/appointments/${v.id}/cancel`, { reason: "x", revision: v.revision + 7 });
      expect(asked.status).toBe(409);
      const stale = await post(`/api/appointments/${v.id}/cancel`, { reason: "x", revision: v.revision + 7, acknowledge: fingerprints(asked) });
      expect([stale.status, stale.body.error]).toEqual([409, "stale_revision"]);
      expect(await ackKeys(v.id)).toEqual([]);
    });

    it("marking a cancelled visit arrived: 409, then it is booked again with the arrival recorded; never both cancelled and arrived", async () => {
      const { p, v } = await visitOf();
      expect((await post(`/api/appointments/${v.id}/cancel`, { reason: "x", revision: v.revision })).status).toBe(200);
      const asked = await post(`/api/appointments/${v.id}/arrived`, {});
      expect([asked.status, asked.body.error, asked.body.warnings[0].key]).toEqual([409, "acknowledge_required", "appointment.arrive_after_cancel"]);
      expect(await row(v.id)).toMatchObject({ state: "cancelled", arrived_at: null });
      const done = await post(`/api/appointments/${v.id}/arrived`, { acknowledge: fingerprints(asked) });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(done.body).toMatchObject({ changed: true, arrivedBy: w.ownerA.userId });
      const after = await row(v.id);
      expect(after.state).toBe("proposed");
      expect(after.arrived_at).not.toBeNull();
      expect(await ackKeys(v.id)).toEqual(["appointment.arrive_after_cancel"]);
      expect(await historyHas(p.id)).toBe(true);
      // pressed again: the first answer, nothing asked
      expect((await post(`/api/appointments/${v.id}/arrived`, {})).body).toMatchObject({ changed: false });
    });

    it("the database trigger twin: refused without an acknowledgement, allowed with one, as the app's own role", async () => {
      const { v } = await visitOf();
      expect((await post(`/api/appointments/${v.id}/arrived`, {})).status).toBe(201);
      const cancel = "update appointment set state = 'cancelled', cancel_reason = 'x' where id = $1";
      const move = "update appointment set starts_at = starts_at + interval '1 day' where id = $1";
      await expect(asMember(w, w.ownerA, (c) => c.query(cancel, [v.id]))).rejects.toThrow(/arrived cannot be cancelled/);
      await expect(asMember(w, w.ownerA, (c) => c.query(move, [v.id]))).rejects.toThrow(/arrived cannot be moved/);
      const press = (key: string) => w.pool.query(
        `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
         select company_id, project_id, $2, 'appointment', id::text, $3, 'pressed', '{}'::jsonb, $4 from appointment where id = $1`,
        [v.id, key, "a".repeat(64), w.ownerA.userId],
      );
      await press("appointment.change_after_arrival");
      await asMember(w, w.ownerA, (c) => c.query(move, [v.id]));
      await asMember(w, w.ownerA, (c) => c.query(cancel, [v.id]));
      const { state, arrived_at } = await row(v.id);
      expect(state).toBe("cancelled");
      expect(arrived_at).not.toBeNull();
      // a cancelled visit arrived at, by SQL: refused until its own key is pressed; then it is booked again, and arrival and cancel in one statement stay refused
      const other = (await visitOf()).v;
      await w.pool.query("update appointment set state = 'cancelled', cancel_reason = 'y' where id = $1", [other.id]);
      const arrive = "update appointment set arrived_at = now() where id = $1";
      await expect(asMember(w, w.ownerA, (c) => c.query(arrive, [other.id]))).rejects.toThrow(/cancelled visit has no arrived time/);
      await w.pool.query(
        `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
         select company_id, project_id, 'appointment.arrive_after_cancel', 'appointment', id::text, $2, 'pressed', '{}'::jsonb, $3 from appointment where id = $1`,
        [other.id, "b".repeat(64), w.ownerA.userId],
      );
      await asMember(w, w.ownerA, (c) => c.query(arrive, [other.id]));
      expect(await row(other.id)).toMatchObject({ state: "proposed" });
      expect((await row(other.id)).arrived_at).not.toBeNull();
      // arriving and cancelling in one statement stays refused, press or no press: the visit would be both
      const third = (await visitOf()).v;
      await expect(asMember(w, w.ownerA, (c) => c.query("update appointment set arrived_at = now(), state = 'cancelled', cancel_reason = 'z' where id = $1", [third.id]))).rejects.toThrow(/cancelled visit has no arrived time/);
    });
  });

  describe("an inquiry filed: the create's own warnings ask the same way", () => {
    const inquiry = async (address: string) =>
      (await w.pool.query("insert into inquiry (company_id, address_line, city, source_kind) values ($1, $2, 'Sioux Falls', 'storm_opportunity') returning id", [w.companyA, address])).rows[0].id as string;
    const projectOf = async (id: string) => (await w.pool.query("select filed_project_id from inquiry where id = $1", [id])).rows[0].filed_project_id as string | null;

    it("filing with no next action: 409 with the warning and nothing filed; with the fingerprint it is filed and the press is recorded", async () => {
      const id = await inquiry("1 Inquiry Ln");
      const asked = await post(`/api/inquiries/${id}/file`, { workType: "replacement" });
      expect([asked.status, asked.body.error, asked.body.warnings[0].key]).toEqual([409, "acknowledge_required", "project.open_without_next_action"]);
      expect(await projectOf(id)).toBeNull();
      const done = await post(`/api/inquiries/${id}/file`, { workType: "replacement", acknowledge: fingerprints(asked) });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(done.body.project.next_action).toBe("No next action set (warning acknowledged).");
      expect(await projectOf(id)).toBe(done.body.project.id);
      expect((await acks(`inquiry-${id}`)).map((r) => r.warning_key)).toEqual(["project.open_without_next_action"]);
    });

    it("a dismissed inquiry with no next action: the dismissal asks first, then the create's warning, and both together file it", async () => {
      const id = await inquiry("2 Inquiry Ln");
      expect((await post(`/api/inquiries/${id}/dismiss`, { reason: "spam" })).status).toBe(200);
      const body = { workType: "replacement" };
      const first = await post(`/api/inquiries/${id}/file`, body);
      expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["inquiry.dismissed"]);
      const second = await post(`/api/inquiries/${id}/file`, { ...body, acknowledge: fingerprints(first) });
      expect([second.status, second.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, ["project.open_without_next_action"]]);
      expect(await projectOf(id)).toBeNull();
      expect((await w.pool.query("select dismissed_at is not null as d from inquiry where id = $1", [id])).rows[0].d).toBe(true);
      const both = await post(`/api/inquiries/${id}/file`, { ...body, acknowledge: [...fingerprints(first), ...fingerprints(second)] });
      expect(both.status, JSON.stringify(both.body)).toBe(201);
      expect(await projectOf(id)).toBe(both.body.project.id);
    });
  });

  describe("kept: exception 3, impossible actions", () => {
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
