import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, erecordsConsent, localDay, prepareAgreement, queue, seedContact, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { addPrices, ODD_PRICES, syntheticFull } from "./quote-helpers";

// A45 (plan 4.1), T1: the customer list and panel by role, and do-not-contact set and cleared (CG5: the consent on the contact points and the
// opt_out outcome, no store of its own). Merge and undo are T2. Synthetic data only.
describe.skipIf(!hasDatabase)("A45: customers and the customer panel", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let eli: Member;
  let mine: { projectId: string; contactId: string; name: string };
  let elis: { projectId: string; contactId: string; name: string };
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a45") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    const a = await newProject(w, w.ownerA, "1 Synthetic Customer Way"); // sold by w.estimatorA
    const b = await newProject(w, w.ownerA, "2 Synthetic Customer Way");
    await w.pool.query("update project set sold_by = $2 where id = $1", [b.projectId, eli.userId]);
    const ca = await seedContact(w, w.companyA, a.projectId, "Alma Customer-One");
    const cb = await seedContact(w, w.companyA, b.projectId, "Bert Customer-Two");
    mine = { projectId: a.projectId, contactId: ca.contactId, name: ca.name };
    elis = { projectId: b.projectId, contactId: cb.contactId, name: cb.name };
  }, 120_000);
  afterAll(async () => w?.close());

  const names = (r: { body: { customers: Array<{ name: string }> } }) => r.body.customers.map((c) => c.name);
  const panel = async (m: Member, id: string) => w.request(m, "GET", `/api/customers/${id}`);
  const stop = (m: Member, id: string, channels: string[], revision: number) => w.request(m, "POST", `/api/customers/${id}/do-not-contact`, { channels, revision });
  const clear = (m: Member, id: string, channels: string[], revision: number) => w.request(m, "DELETE", `/api/customers/${id}/do-not-contact`, { channels, revision });

  describe("who sees which customer", () => {
    it("the Owner, the Project manager and the General contractor see every customer; Sales see only customers on jobs they sold", async () => {
      for (const m of [w.ownerA, pm, gc]) {
        const r = await w.request(m, "GET", "/api/customers");
        expect(r.status, m.email).toBe(200);
        expect(names(r)).toEqual(expect.arrayContaining([mine.name, elis.name]));
      }
      const own = await w.request(w.estimatorA, "GET", "/api/customers");
      expect(own.status).toBe(200);
      expect(names(own)).toContain(mine.name);
      expect(names(own)).not.toContain(elis.name);
      const his = await w.request(eli, "GET", "/api/customers");
      expect(names(his)).toContain(elis.name);
      expect(names(his)).not.toContain(mine.name);
      // A customer who is not on a job of theirs is not found, the same as a missing one.
      expect((await panel(w.estimatorA, elis.contactId)).status).toBe(404);
      expect((await panel(w.estimatorA, mine.contactId)).status).toBe(200);
      expect((await panel(eli, mine.contactId)).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", `/api/customers/${mine.contactId}`)).status).toBe(404);
      expect(names(await w.request(w.ownerB, "GET", "/api/customers"))).not.toContain(mine.name);
    });

    it("Crew is refused the list and the panel, and a request without a session is refused", async () => {
      expect((await w.request(w.crewA, "GET", "/api/customers")).status).toBe(403);
      expect((await panel(w.crewA, mine.contactId)).status).toBe(403);
      expect((await w.request(null, "GET", "/api/customers")).status).toBe(401);
    });

    it("lists a customer's jobs with the job number and address, and no amount", async () => {
      const r = await w.request(w.ownerA, "GET", "/api/customers");
      const c = r.body.customers.find((x: { name: string }) => x.name === mine.name);
      expect(c.jobs).toHaveLength(1);
      expect(c.jobs[0]).toMatchObject({ projectId: mine.projectId, address: "1 Synthetic Customer Way", role: "owner" });
      expect(c.jobs[0].jobNumber).toMatch(/\d/);
      expect(JSON.stringify(r.body)).not.toMatch(/cents|amount|price|total|\$\d/i);
    });
  });

  describe("the panel by role", () => {
    it("holds the contact points with their consent, the jobs and the deliveries for the Owner, the Project manager and the Sales who sold the job", async () => {
      const q = await approvedProject(w, false);
      const agreement = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const [d] = await queue(w, {
        purpose: "agreement",
        versionId: q.versionId,
        agreementId: agreement.id,
        recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }],
        linkExpiresOn: await localDay(w, 7),
      });
      for (const m of [w.ownerA, pm, w.estimatorA]) {
        const r = await panel(m, q.owner.contactId);
        expect(r.status, m.email).toBe(200);
        expect(r.body.contactPoints.map((p: { kind: string }) => p.kind).sort()).toEqual(["email", "phone"]);
        expect(r.body.contactPoints.find((p: { kind: string }) => p.kind === "phone").consent).toEqual({ call: false, text: true, email: false });
        expect(r.body.deliveries.map((x: { id: string }) => x.id)).toContain(d!.id);
        expect(r.body.jobs.map((j: { projectId: string }) => j.projectId)).toContain(q.projectId);
      }
      // The General contractor reads the panel with no delivery, no sent document and no amount: the keys are absent, not empty.
      const g = await panel(gc, q.owner.contactId);
      expect(g.status).toBe(200);
      expect(Object.keys(g.body).sort()).toEqual(["contactPoints", "doNotContact", "id", "jobs", "name", "revision"]);
      expect(JSON.stringify(g.body)).not.toMatch(/cents|amount|price|total|\$\d|delivery|document/i);
      // Another Sales member does not see this customer or its deliveries.
      expect((await panel(eli, q.owner.contactId)).status).toBe(404);
    });
  });

  describe("do-not-contact", () => {
    it("stopping a channel is honoured at once: the panel shows it and the queued text to that customer is refused", async () => {
      const q = await approvedProject(w, false);
      const agreement = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const [d] = await queue(w, {
        purpose: "agreement",
        versionId: q.versionId,
        agreementId: agreement.id,
        recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }],
        linkExpiresOn: await localDay(w, 7),
      });
      const before = await panel(w.ownerA, q.owner.contactId);
      expect(before.body.doNotContact.text).toEqual({ suppressed: false, reason: null });
      expect(before.body.doNotContact.email).toEqual({ suppressed: false, reason: null });
      const r = await stop(w.ownerA, q.owner.contactId, ["text"], before.body.revision);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.revision).toBe(before.body.revision + 1);
      expect(r.body.doNotContact.text).toEqual({ suppressed: true, reason: "no_channel_consent" });
      expect(r.body.doNotContact.email.suppressed).toBe(false); // the other channel is not touched
      expect(r.body.doNotContact.inPerson.suppressed).toBe(false);
      const after = await panel(w.ownerA, q.owner.contactId);
      expect(after.body.contactPoints.find((p: { kind: string }) => p.kind === "phone").consent.text).toBe(false);
      // The same day: the hand-over of the queued text is suppressed.
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
      expect(h.status, JSON.stringify(h.body)).toBe(200);
      expect(h.body).toMatchObject({ status: "suppressed", reason: "no_channel_consent" });
      // Clearing it records consent for the channel again.
      const back = await clear(w.ownerA, q.owner.contactId, ["text"], r.body.revision);
      expect(back.status, JSON.stringify(back.body)).toBe(200);
      expect(back.body.doNotContact.text.suppressed).toBe(false);
      expect(back.body.revision).toBe(r.body.revision + 1);
      // Email works the same way.
      const e = await stop(w.ownerA, q.owner.contactId, ["email"], back.body.revision);
      expect(e.body.doNotContact.email.suppressed).toBe(true);
      expect((await clear(w.ownerA, q.owner.contactId, ["email"], e.body.revision)).body.doNotContact.email.suppressed).toBe(false);
    });

    it("refuses a stale revision, and a repeat of the same request does not apply twice", async () => {
      const read = await panel(w.ownerA, mine.contactId);
      const first = await stop(w.ownerA, mine.contactId, ["call"], read.body.revision);
      expect(first.status).toBe(200);
      const again = await stop(w.ownerA, mine.contactId, ["call"], read.body.revision);
      expect(again.status).toBe(409);
      expect(again.body.error).toBe("stale_revision");
      expect((await panel(w.ownerA, mine.contactId)).body.revision).toBe(read.body.revision + 1);
    });

    it("refuses a bad request before it writes anything", async () => {
      const read = await panel(w.ownerA, mine.contactId);
      for (const body of [{ revision: read.body.revision }, { channels: [], revision: read.body.revision }, { channels: ["fax"], revision: read.body.revision }, { channels: ["text"] }, { channels: "text", revision: read.body.revision }]) {
        expect((await w.request(w.ownerA, "POST", `/api/customers/${mine.contactId}/do-not-contact`, body)).status, JSON.stringify(body)).toBe(400);
        expect((await w.request(w.ownerA, "DELETE", `/api/customers/${mine.contactId}/do-not-contact`, body)).status, JSON.stringify(body)).toBe(400);
      }
      expect((await w.request(w.ownerA, "POST", "/api/customers/not-an-id/do-not-contact", { channels: ["text"], revision: 1 })).status).toBe(404);
      expect((await w.request(w.ownerA, "POST", `/api/customers/${mine.contactId.replace(/.$/, "0")}/do-not-contact`, { channels: ["text"], revision: 1 })).status).toBe(404);
      const after = await panel(w.ownerA, mine.contactId);
      expect(after.body.revision).toBe(read.body.revision);
    });

    it("is the Owner's or an Admin's alone: the Project manager, Sales, the General contractor and Crew are refused (the database guards consent)", async () => {
      const read = await panel(w.ownerA, elis.contactId);
      for (const m of [pm, w.estimatorA, eli, gc, w.crewA]) {
        expect((await stop(m, elis.contactId, ["text"], read.body.revision)).status, m.email).toBe(403);
        expect((await clear(m, elis.contactId, ["text"], read.body.revision)).status, m.email).toBe(403);
      }
      expect((await w.request(w.ownerB, "POST", `/api/customers/${elis.contactId}/do-not-contact`, { channels: ["text"], revision: read.body.revision })).status).toBe(404);
      expect((await panel(w.ownerA, elis.contactId)).body.revision).toBe(read.body.revision);
    });

    it("a recorded opt-out stops every channel, in person included, and is not cleared here", async () => {
      const q = await newProject(w, w.ownerA, "9 Synthetic Optout Way");
      const c = await seedContact(w, w.companyA, q.projectId, "Opal Optout");
      expect((await w.request(w.ownerA, "POST", `/api/projects/${q.projectId}/outcomes`, { kind: "opt_out", note: "Synthetic: asked not to be contacted" })).status).toBe(201);
      const r = await panel(w.ownerA, c.contactId);
      expect(r.body.doNotContact).toMatchObject({
        optedOut: true,
        call: { suppressed: true, reason: "opted_out" },
        text: { suppressed: true, reason: "opted_out" },
        email: { suppressed: true, reason: "opted_out" },
        inPerson: { suppressed: true, reason: "opted_out" },
      });
      const cleared = await clear(w.ownerA, c.contactId, ["text", "email"], r.body.revision);
      expect(cleared.status).toBe(409);
      expect(cleared.body.error).toBe("opt_out_recorded");
      expect((await panel(w.ownerA, c.contactId)).body.revision).toBe(r.body.revision);
      const list = await w.request(w.ownerA, "GET", "/api/customers");
      expect(list.body.customers.find((x: { name: string }) => x.name === "Opal Optout").doNotContact.optedOut).toBe(true);
    });
  });
});
