import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, erecordsConsent, localDay, prepareAgreement, queue, seedContact, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { addPrices, key, ODD_PRICES, syntheticFull } from "./quote-helpers";

// A45 (plan 4.1), T1: the customer list and panel by role, and do-not-contact set and cleared (CG5: the consent on the contact points and the
// opt_out outcome, no store of its own). Merge and undo (T2) are at the end. Synthetic data only.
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
      expect(Object.keys(g.body).sort()).toEqual(["contactPoints", "doNotContact", "id", "jobs", "mergedContactIds", "name", "revision"]);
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

  describe("merge and undo (T2)", () => {
    let seq = 0;
    /** A fresh synthetic customer on a fresh job; sold by w.estimatorA unless `soldBy` is given. */
    const fresh = async (label: string, soldBy?: string) => {
      seq += 1;
      const p = await newProject(w, w.ownerA, `${seq} Synthetic Merge Lane ${label}`);
      if (soldBy) await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, soldBy]);
      const c = await seedContact(w, w.companyA, p.projectId, `Merge ${label} ${seq}`);
      return { projectId: p.projectId, ...c };
    };
    const merge = (m: Member, b: string, into: string, revision: number, k = key("merge")) => w.request(m, "POST", `/api/customers/${b}/merge`, { into, revision, idempotencyKey: k });
    const undo = (m: Member, b: string, revision: number) => w.request(m, "POST", `/api/customers/${b}/merge/undo`, { revision });
    const rev = async (id: string) => (await w.pool.query<{ revision: number }>("select revision from contact where id = $1", [id])).rows[0]!.revision;
    const pointer = async (id: string) => (await w.pool.query<{ merged_into: string | null }>("select merged_into from contact where id = $1", [id])).rows[0]!.merged_into;

    it("merges B into A by pointer and undoes it: the list shows A once with both jobs, B's panel is A's, nothing moves, the change is audited", async () => {
      const a = await fresh("A");
      const b = await fresh("B", eli.userId);
      const bPoints = (await w.pool.query("select id from contact_point where contact_id = $1 order by id", [b.contactId])).rows;
      const r = await merge(w.ownerA, b.contactId, a.contactId, await rev(b.contactId));
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.mergedInto).toBe(a.contactId);
      expect(await pointer(b.contactId)).toBe(a.contactId);
      const row = (await w.pool.query("select merged_by, merged_at from contact where id = $1", [b.contactId])).rows[0];
      expect(row.merged_by).toBe(w.ownerA.userId);
      expect(row.merged_at).not.toBeNull();
      // No row moved: B keeps its points and its job link.
      expect((await w.pool.query("select id from contact_point where contact_id = $1 order by id", [b.contactId])).rows).toEqual(bPoints);
      expect((await w.pool.query("select 1 from project_contact where contact_id = $1 and project_id = $2", [b.contactId, b.projectId])).rowCount).toBe(1);
      // Audited by the contact trigger.
      const audit = await w.pool.query("select actor_user_id from audit_event where table_name = 'contact' and record_id = $1 and action = 'update' and (after ->> 'merged_into') = $2", [b.contactId, a.contactId]);
      expect(audit.rowCount).toBe(1);
      // The list: A once, with both jobs; B is not listed.
      const list = await w.request(w.ownerA, "GET", "/api/customers");
      expect(names(list).filter((n: string) => n === a.name)).toHaveLength(1);
      expect(names(list)).not.toContain(b.name);
      const listed = list.body.customers.find((x: { id: string }) => x.id === a.contactId);
      expect(listed.jobs.map((j: { projectId: string }) => j.projectId).sort()).toEqual([a.projectId, b.projectId].sort());
      // B's panel is A's, with both contacts' points; the General contractor's still has no deliveries.
      const pb = await panel(w.ownerA, b.contactId);
      expect(pb.status).toBe(200);
      expect(pb.body.id).toBe(a.contactId);
      expect(pb.body.mergedContactIds).toEqual([b.contactId]);
      expect(pb.body.contactPoints).toHaveLength(4);
      expect(pb.body.jobs).toHaveLength(2);
      expect(pb.body.deliveries).toEqual([]);
      const g = await panel(gc, b.contactId);
      expect(g.status).toBe(200);
      expect(g.body.deliveries).toBeUndefined();
      // Sales: the merged customer is theirs only through a job of theirs, and only that job shows.
      const sa = await panel(w.estimatorA, a.contactId);
      expect(sa.body.jobs.map((j: { projectId: string }) => j.projectId)).toEqual([a.projectId]);
      const se = await panel(eli, a.contactId);
      expect(se.status).toBe(200);
      expect(se.body.jobs.map((j: { projectId: string }) => j.projectId)).toEqual([b.projectId]);
      expect((await panel(eli, b.contactId)).body.id).toBe(a.contactId);
      expect(names(await w.request(eli, "GET", "/api/customers"))).toContain(a.name);
      const other = await fresh("Other"); // a job of w.estimatorA only
      expect((await panel(eli, other.contactId)).status).toBe(404);
      // Undo: B is its own customer again, A has one job, the pointer is whole-null.
      const u = await undo(w.ownerA, b.contactId, r.body.revision);
      expect(u.status, JSON.stringify(u.body)).toBe(200);
      expect(await pointer(b.contactId)).toBeNull();
      expect((await w.pool.query("select merged_by, merged_at from contact where id = $1", [b.contactId])).rows[0]).toEqual({ merged_by: null, merged_at: null });
      const after = await w.request(w.ownerA, "GET", "/api/customers");
      expect(names(after)).toEqual(expect.arrayContaining([a.name, b.name]));
      expect(after.body.customers.find((x: { id: string }) => x.id === a.contactId).jobs).toHaveLength(1);
      expect((await panel(w.ownerA, b.contactId)).body.id).toBe(b.contactId);
      // A second undo has nothing to undo; a stale undo is refused.
      expect((await undo(w.ownerA, b.contactId, u.body.revision)).body.error).toBe("not_merged");
      const m2 = await merge(w.ownerA, b.contactId, a.contactId, u.body.revision);
      expect(m2.status).toBe(200);
      const stale = await undo(w.ownerA, b.contactId, u.body.revision);
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("stale_revision");
    });

    it("a stop from either contact stops the merged customer: opt-out and consent, in the list, the panel and the stop and clear", async () => {
      const a = await fresh("DncA");
      const b = await fresh("DncB");
      expect((await merge(w.ownerA, b.contactId, a.contactId, await rev(b.contactId))).status).toBe(200);
      const read = async () => (await panel(w.ownerA, a.contactId)).body;
      expect((await read()).doNotContact.text.suppressed).toBe(false);
      // B's text consent is withdrawn (a stop recorded on the merged contact): the customer is stopped for text only.
      await w.pool.query("update contact_point set consent_text = false where contact_id = $1 and kind = 'phone'", [b.contactId]);
      const stopped = await read();
      expect(stopped.doNotContact.text).toEqual({ suppressed: true, reason: "no_channel_consent" });
      expect(stopped.doNotContact.email.suppressed).toBe(false);
      const row = (await w.request(w.ownerA, "GET", "/api/customers")).body.customers.find((x: { id: string }) => x.id === a.contactId);
      expect(row.doNotContact.text).toBe(true);
      // Clearing on B's id acts on the survivor and every member: both consent again.
      const cleared = await clear(w.ownerA, b.contactId, ["text"], stopped.revision);
      expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
      expect(cleared.body.id).toBe(a.contactId);
      expect(cleared.body.doNotContact.text.suppressed).toBe(false);
      // Stopping on A reaches B's points too.
      const s = await stop(w.ownerA, a.contactId, ["email"], cleared.body.revision);
      expect(s.body.doNotContact.email.suppressed).toBe(true);
      expect((await w.pool.query("select consent_email from contact_point where contact_id = $1 and kind = 'email'", [b.contactId])).rows[0].consent_email).toBe(false);
      // An opt-out on B's job stops every channel of the merged customer, and is not cleared here.
      expect((await w.request(w.ownerA, "POST", `/api/projects/${b.projectId}/outcomes`, { kind: "opt_out", note: "Synthetic: asked not to be contacted" })).status).toBe(201);
      const o = await read();
      expect(o.doNotContact).toMatchObject({ optedOut: true, call: { reason: "opted_out" }, inPerson: { suppressed: true, reason: "opted_out" } });
      expect((await clear(w.ownerA, a.contactId, ["text"], o.revision)).body.error).toBe("opt_out_recorded");
    });

    it("a hand-over to B or to A is refused when the other contact has stopped that channel", async () => {
      for (const direction of ["to B (merged)", "to A (survivor)"] as const) {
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
        const other = await fresh("Stopped");
        await w.pool.query("update contact_point set consent_text = false where contact_id = $1 and kind = 'phone'", [other.contactId]);
        // The recipient (q.owner) consents to text itself; the other contact does not.
        const [bId, aId] = direction === "to B (merged)" ? [q.owner.contactId, other.contactId] : [other.contactId, q.owner.contactId];
        expect((await merge(w.ownerA, bId, aId, await rev(bId))).status, direction).toBe(200);
        const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
        expect(h.status, JSON.stringify(h.body)).toBe(200);
        expect(h.body, direction).toMatchObject({ status: "suppressed", reason: "no_channel_consent" });
      }
    });

    it("a hand-over to a merged contact goes ahead when nobody on the customer has stopped (the merge alone suppresses nothing)", async () => {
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
      const other = await fresh("Fine");
      expect((await merge(w.ownerA, q.owner.contactId, other.contactId, await rev(q.owner.contactId))).status).toBe(200);
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
      expect(h.status, JSON.stringify(h.body)).toBe(200);
      expect(h.body.status).not.toBe("suppressed");
      // The delivery shows on the merged customer's panel.
      expect((await panel(w.ownerA, other.contactId)).body.deliveries.map((x: { id: string }) => x.id)).toContain(d!.id);
    });

    it("refuses a merge into itself, into a merged contact, a chain, an already merged contact, another company's contact, and a stale revision", async () => {
      const a = await fresh("RA");
      const b = await fresh("RB");
      const c = await fresh("RC");
      const d = await fresh("RD");
      const code = async (r: Promise<{ status: number; body: { error?: string } }>) => {
        const x = await r;
        return `${x.status} ${x.body.error}`;
      };
      expect(await code(merge(w.ownerA, a.contactId, a.contactId, await rev(a.contactId)))).toBe("409 merge_self");
      const ok = await merge(w.ownerA, b.contactId, a.contactId, await rev(b.contactId));
      expect(ok.status).toBe(200);
      // Into a merged contact (b is merged into a).
      expect(await code(merge(w.ownerA, c.contactId, b.contactId, await rev(c.contactId)))).toBe("409 target_merged");
      // B is already merged: another target is refused.
      expect(await code(merge(w.ownerA, b.contactId, c.contactId, await rev(b.contactId)))).toBe("409 already_merged");
      // A chain: A already has b merged into it, so A cannot itself be merged elsewhere.
      expect(await code(merge(w.ownerA, a.contactId, d.contactId, await rev(a.contactId)))).toBe("409 has_merged");
      // Across companies: another company's contact is not found, whichever side it is on.
      const foreign = await w.pool.query<{ id: string }>("insert into contact (company_id, name) values ($1, 'Synthetic Foreign') returning id", [w.companyB]);
      expect(await code(merge(w.ownerA, c.contactId, foreign.rows[0]!.id, await rev(c.contactId)))).toBe("404 not_found");
      expect(await code(merge(w.ownerA, foreign.rows[0]!.id, c.contactId, 1))).toBe("404 not_found");
      expect(await code(merge(w.ownerB, c.contactId, d.contactId, 1))).toBe("404 not_found");
      // A stale revision writes nothing.
      expect(await code(merge(w.ownerA, c.contactId, d.contactId, (await rev(c.contactId)) + 1))).toBe("409 stale_revision");
      expect(await pointer(c.contactId)).toBeNull();
      // Bad requests.
      expect((await w.request(w.ownerA, "POST", `/api/customers/${c.contactId}/merge`, { into: d.contactId, revision: 1 })).status).toBe(400); // no key
      expect((await w.request(w.ownerA, "POST", `/api/customers/${c.contactId}/merge`, { into: "nope", revision: 1, idempotencyKey: key("m") })).status).toBe(400);
      // Only the Owner or an Admin merges or undoes.
      for (const m of [pm, w.estimatorA, gc, w.crewA]) {
        expect((await merge(m, c.contactId, d.contactId, await rev(c.contactId))).status, m.email).toBe(403);
        expect((await undo(m, b.contactId, await rev(b.contactId))).status, m.email).toBe(403);
      }
      expect(await pointer(c.contactId)).toBeNull();
    });

    it("a repeated press of the same merge makes no second effect, even with the old revision", async () => {
      const a = await fresh("PA");
      const b = await fresh("PB");
      const before = await rev(b.contactId);
      const k = key("merge");
      const first = await merge(w.ownerA, b.contactId, a.contactId, before, k);
      expect(first.status).toBe(200);
      const again = await merge(w.ownerA, b.contactId, a.contactId, before, k);
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect(again.body.replayed).toBe(true);
      expect(again.body.revision).toBe(first.body.revision);
      expect(await rev(b.contactId)).toBe(before + 1);
      const audits = await w.pool.query("select 1 from audit_event where table_name = 'contact' and record_id = $1 and (after ->> 'merged_into') = $2 and (before ->> 'merged_into') is null", [b.contactId, a.contactId]);
      expect(audits.rowCount).toBe(1);
    });
  });
});
