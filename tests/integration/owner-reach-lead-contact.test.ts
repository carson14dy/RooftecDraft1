import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { execute, localDay, readyToExecute, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { addPrices, ODD_PRICES, syntheticFull } from "./quote-helpers";

// Owner reach: the Owner edits the lead's primary contact (POST /api/projects/:id/contact). A changed or added phone or email starts with no consent:
// the choices for that point go to false in the same UPDATE. The consent stamp is whatever migration 057's trigger gives a non-owner role on an UPDATE
// (a changed choice stamps the editor and now(); an unchanged one keeps the earlier stamp). Clearing the stamp would need a trigger change, so it is NOT
// asserted here: Carson's open item. Synthetic people only. Needs a database (the CI database job runs it).
describe.skipIf(!hasDatabase)("Owner reach: edit the lead's contact", () => {
  let w: World;
  let pm: Member;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("orlc") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    pm = await w.addMember(w.companyA, "project_manager", "pm-orlc@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  let street = 300;
  const lead = (contact: Record<string, unknown> | undefined) => ({
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Call back", nextActionDue: "2026-12-20",
    property: { addressLine: `${street++} Contact Edit Ave`, city: "Sioux Falls" }, ...(contact ? { contact } : {}),
  });
  const make = async (contact: Record<string, unknown> | undefined) => (await w.request(w.ownerA, "POST", "/api/projects", lead(contact))).body.project.id as string;
  const read = async (id: string) => (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body.contacts[0];
  const point = (c: any, kind: string) => c.points.find((p: { kind: string }) => p.kind === kind);
  const edit = (id: string, body: Record<string, unknown>, m: Member = w.ownerA) => w.request(m, "POST", `/api/projects/${id}/contact`, body);
  const auditCount = async (table: string, recordId: string) => Number((await w.pool.query("select count(*) as n from audit_event where table_name = $1 and record_id = $2", [table, recordId])).rows[0].n);

  it("edits the name, bumps its revision and leaves the audit trail", async () => {
    const id = await make({ name: "Dana Lindqvist", phone: "605-555-0143", consentCall: true });
    const c = await read(id);
    const before = await auditCount("contact", c.id);
    const r = await edit(id, { name: "  Dana Lindqvist-Hale ", revision: c.revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ id: c.id, name: "Dana Lindqvist-Hale", revision: c.revision + 1, consentReset: [] });
    expect((await read(id)).name).toBe("Dana Lindqvist-Hale");
    expect(await auditCount("contact", c.id)).toBeGreaterThan(before);
    // Consent is untouched by a name edit.
    expect(point(await read(id), "phone")).toMatchObject({ call: true, revision: point(c, "phone").revision });
  });

  it("a changed phone starts with no consent: the choices are false, the point keeps its id, and the stamp is cleared", async () => {
    const id = await make({ name: "Pat Example", phone: "605-555-0150", consentCall: true, consentText: true });
    const c = await read(id);
    const p = point(c, "phone");
    expect(p).toMatchObject({ call: true, text: true });
    const before = await auditCount("contact_point", p.id);
    const r = await edit(id, { phone: "(605) 555-0177", phoneRevision: p.revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.consentReset).toEqual(["phone"]);
    expect(r.body.phone).toMatchObject({ id: p.id, value: "(605) 555-0177", consentCall: false, consentText: false, revision: p.revision + 1 });
    const after = point(await read(id), "phone");
    expect(after).toMatchObject({ id: p.id, value: "(605) 555-0177", call: false, text: false, mayText: false });
    // A yes that was reset is not the customer's answer for the new number: the stamp is cleared (migration 190), and the audit trail names the editor.
    expect(p.consentRecordedAt).not.toBeNull();
    expect(after.consentRecordedBy ?? null).toBeNull();
    expect(after.consentRecordedAt).toBeNull();
    expect((await w.pool.query("select normalized from contact_point where id = $1", [p.id])).rows[0].normalized).toBe("6055550177");
    expect(await auditCount("contact_point", p.id)).toBeGreaterThan(before);
  });

  it("a changed phone whose choices were already no loses the earlier stamp (it described the old number), and an unanswered one stays unstamped; both end with every choice false", async () => {
    const answeredNo = await make({ name: "No Answer", phone: "605-555-0151", consentCall: false });
    const p = point(await read(answeredNo), "phone");
    expect(p.consentRecordedAt).not.toBeNull();
    expect((await edit(answeredNo, { phone: "605-555-0178", phoneRevision: p.revision })).status).toBe(200);
    const kept = point(await read(answeredNo), "phone");
    expect(kept).toMatchObject({ call: false, text: false });
    expect([kept.consentRecordedBy ?? null, kept.consentRecordedAt]).toEqual([null, null]);
    const unanswered = await make({ name: "Never Asked", phone: "605-555-0152" });
    const u = point(await read(unanswered), "phone");
    expect(u.consentRecordedAt).toBeNull();
    expect((await edit(unanswered, { phone: "605-555-0179", phoneRevision: u.revision })).status).toBe(200);
    expect(point(await read(unanswered), "phone")).toMatchObject({ call: false, text: false, consentRecordedAt: null });
  });

  it("recording consent after a changed phone stamps the recorder afresh; an unrelated later edit does not refill a cleared stamp", async () => {
    const id = await make({ name: "Record Again", phone: "605-555-0160", consentCall: true });
    const p = point(await read(id), "phone");
    expect((await edit(id, { phone: "605-555-0180", phoneRevision: p.revision })).status).toBe(200);
    const cleared = point(await read(id), "phone");
    expect(cleared.consentRecordedAt).toBeNull();
    // Same number written differently: not an answer, the stamp stays null.
    expect((await edit(id, { phone: "(605) 555-0180", phoneRevision: cleared.revision })).status).toBe(200);
    expect(point(await read(id), "phone").consentRecordedAt).toBeNull();
    const again = point(await read(id), "phone");
    const r = await w.request(w.ownerA, "POST", `/api/contact-points/${p.id}/consent`, { consentCall: false, revision: again.revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.consentRecordedBy).toBe(w.ownerA.userId);
    expect(r.body.consentRecordedAt).not.toBeNull();
  });

  it("a changed email resets only the email choice; a phone on the same lead keeps its consent", async () => {
    const id = await make({ name: "Both Points", phone: "605-555-0153", email: "both@example.test", consentCall: true, consentText: true, consentEmail: true });
    const c = await read(id);
    const r = await edit(id, { email: "Both.New@Example.Test", emailRevision: point(c, "email").revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.consentReset).toEqual(["email"]);
    const after = await read(id);
    expect(point(after, "email")).toMatchObject({ value: "Both.New@Example.Test", email: false });
    expect(point(after, "phone")).toMatchObject({ call: true, text: true });
    expect((await w.pool.query("select normalized from contact_point where id = $1", [point(c, "email").id])).rows[0].normalized).toBe("both.new@example.test");
  });

  it("the same number written differently keeps its consent", async () => {
    const id = await make({ name: "Same Number", phone: "605-555-0154", consentCall: true });
    const p = point(await read(id), "phone");
    const r = await edit(id, { phone: "(605) 555-0154", phoneRevision: p.revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.consentReset).toEqual([]);
    expect(point(await read(id), "phone")).toMatchObject({ value: "(605) 555-0154", call: true, consentRecordedAt: p.consentRecordedAt });
  });

  it("adds a missing email or phone with no consent and no stamp, and needs no revision for the new point", async () => {
    const id = await make({ name: "Needs Email", phone: "605-555-0155", consentCall: true });
    const r = await edit(id, { email: "Needs.Email@example.test" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.consentReset).toEqual(["email"]);
    expect(point(await read(id), "email")).toMatchObject({ value: "Needs.Email@example.test", email: false, consentRecordedAt: null });
    expect(point(await read(id), "phone")).toMatchObject({ call: true });
    const emailOnly = await make({ name: "Needs Phone", email: "needs.phone@example.test", consentEmail: true });
    expect((await edit(emailOnly, { phone: "605-555-0156" })).status).toBe(200);
    expect(point(await read(emailOnly), "phone")).toMatchObject({ call: false, text: false, consentRecordedAt: null });
    expect(point(await read(emailOnly), "email")).toMatchObject({ email: true });
  });

  it("a stale revision is a 409 for that row and changes nothing", async () => {
    const id = await make({ name: "Stale Person", phone: "605-555-0157", consentCall: true });
    const c = await read(id);
    const p = point(c, "phone");
    const staleName = await edit(id, { name: "Changed", revision: c.revision + 4 });
    expect([staleName.status, staleName.body.error]).toEqual([409, "stale_revision"]);
    const stalePhone = await edit(id, { name: "Changed", revision: c.revision, phone: "605-555-0188", phoneRevision: p.revision + 4 });
    expect([stalePhone.status, stalePhone.body.error]).toEqual([409, "stale_revision"]);
    const after = await read(id);
    expect(after.name).toBe("Stale Person");
    expect(point(after, "phone")).toMatchObject({ value: "605-555-0157", call: true });
    expect((await edit(id, { name: "Changed" })).status).toBe(400);
    expect((await edit(id, { phone: "605-555-0188" })).status).toBe(400);
  });

  it("refuses an empty name, a cleared or bad phone or email, and an empty request; a lead with no customer answers 409", async () => {
    const id = await make({ name: "Valid Person", phone: "605-555-0158", email: "valid@example.test" });
    const c = await read(id);
    const rev = { revision: c.revision, phoneRevision: point(c, "phone").revision, emailRevision: point(c, "email").revision };
    for (const body of [{ name: "  ", revision: rev.revision }, { phone: "", phoneRevision: rev.phoneRevision }, { email: "", emailRevision: rev.emailRevision }, { phone: "12345", phoneRevision: rev.phoneRevision }, { email: "not-an-email", emailRevision: rev.emailRevision }, {}]) {
      expect((await edit(id, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await read(id)).toMatchObject({ name: "Valid Person" });
    const none = await make(undefined);
    const r = await edit(none, { name: "Nobody" });
    expect([r.status, r.body.error]).toEqual([409, "no_contact"]);
  });

  it("only the Owner or an Admin edits; the Project manager, Sales and Crew are refused, another company finds nothing", async () => {
    const id = await make({ name: "Role Check", phone: "605-555-0159", consentCall: true });
    const c = await read(id);
    for (const m of [pm, w.estimatorA, w.crewA]) expect((await edit(id, { name: "Nope", revision: c.revision }, m)).status, m.email).toBe(403);
    expect((await edit(id, { name: "Nope", revision: c.revision }, w.ownerB)).status).toBe(404);
    expect((await read(id)).name).toBe("Role Check");
  });

  it("is refused while the Owner views as another role", async () => {
    const id = await make({ name: "View As", phone: "605-555-0160" });
    const c = await read(id);
    expect((await w.request(w.ownerA, "POST", "/api/view-as", { membershipId: pm.membershipId })).status).toBe(200);
    try {
      const r = await edit(id, { name: "Nope", revision: c.revision });
      expect([r.status, String(r.body.message)]).toEqual([403, expect.stringMatching(/read only$/)]);
    } finally {
      await w.request(w.ownerA, "DELETE", "/api/view-as");
    }
    expect((await read(id)).name).toBe("View As");
  });

  it("leaves an opt-out recorded on the job as it was", async () => {
    const id = await make({ name: "Opted Out", phone: "605-555-0161", consentText: true });
    expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/outcomes`, { kind: "opt_out", note: "Synthetic" })).status).toBe(201);
    const p = point(await read(id), "phone");
    expect((await edit(id, { phone: "605-555-0189", phoneRevision: p.revision })).status).toBe(200);
    expect((await w.pool.query("select count(*)::int as n from encounter_outcome where project_id = $1 and kind = 'opt_out'", [id])).rows[0].n).toBe(1);
  });

  it("a delivery queued before the change fails its pre-send recheck (recipient_changed), and the consent is no", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner, {
      executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const c = await read(r.projectId);
    const p = point(c, "phone");
    expect(p).toMatchObject({ id: r.owner.phonePointId, text: true });
    const changed = await edit(r.projectId, { phone: "605-555-0999", phoneRevision: p.revision });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(point(await read(r.projectId), "phone")).toMatchObject({ id: r.owner.phonePointId, call: false, text: false, mayText: false });
    const [first] = (await w.pool.query("select id from delivery where agreement_id = $1 and purpose = 'executed_copy' order by created_at, id", [r.agreement.id])).rows;
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${first.id}/handoff`, {});
    expect([h.body.status, h.body.reason]).toEqual(["suppressed", "recipient_changed"]);
  });
});
