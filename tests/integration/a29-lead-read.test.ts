import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A29 T0 (2026-12-10): the lead read. `may` is what the matching writes answer (G2), names beside ids (G3), the seller's name beside "Lead from" (G5). Synthetic people and addresses only.
describe.skipIf(!hasDatabase)("A29: the lead read", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let seller2: Member;
  let street = 500;
  const open = async (over: Record<string, unknown> = {}) =>
    (await w.request(w.ownerA, "POST", "/api/projects", {
      idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Call back", nextActionDue: "2026-12-20",
      property: { addressLine: `${street++} Lead Read Ave`, city: "Sioux Falls" },
      contact: { name: "Dana Lindqvist", phone: "605-555-0177", consentCall: true },
      ...over,
    })).body.project.id as string;
  const read = (m: Member, id: string) => w.request(m, "GET", `/api/projects/${id}`);

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a29r@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a29r@company-a.test");
    seller2 = await w.addMember(w.companyA, "estimator", "seller2-a29r@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  describe("G3 and G5: names beside ids, the seller beside Lead from", () => {
    it("calls, consent, language history and arrived-by carry a name; the ids stay", async () => {
      const id = await open();
      await w.request(w.ownerA, "POST", `/api/projects/${id}/calls`, { outcome: "left_message" });
      const base = (await read(w.ownerA, id)).body;
      const appt = (await w.request(w.ownerA, "POST", `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" })).body;
      await w.request(w.ownerA, "POST", `/api/appointments/${appt.id}/arrived`, {});
      await w.request(w.ownerA, "POST", `/api/projects/${id}/sales-language`, { salesLanguage: "es", note: "Customer asked", revision: base.revision });
      const point = base.contacts[0].points[0];
      await w.request(w.ownerA, "POST", `/api/contact-points/${point.id}/consent`, { consentCall: false, revision: point.revision });
      const r = (await read(w.ownerA, id)).body;
      const me = w.ownerA.userId;
      expect(r.calls[0]).toMatchObject({ by_user_id: me });
      expect(typeof r.calls[0].byName).toBe("string");
      const name = r.calls[0].byName;
      expect(r.salesLanguageHistory[0]).toMatchObject({ changedBy: me, changedByName: name });
      expect(r.appointments[0]).toMatchObject({ arrived_by: me, arrivedByName: name });
      const p = r.contacts[0].points[0];
      expect(p).toMatchObject({ consentRecordedBy: me, consentRecordedByName: name });
    });

    it("a point with no recorded person has a null name, never a made-up one", async () => {
      const id = await open();
      await w.pool.query("update contact_point set consent_recorded_by = null where contact_id in (select contact_id from project_contact where project_id = $1)", [id]).catch(() => undefined);
      const r = (await read(w.ownerA, id)).body;
      for (const p of r.contacts[0].points) if (p.consentRecordedBy === null) expect(p.consentRecordedByName).toBeNull();
    });

    it("the seller's name is read by the Owner or an Admin beside Lead from, and by nobody else", async () => {
      const id = await open();
      await w.pool.query("update project set sold_by = $2 where id = $1", [id, seller2.userId]);
      const o = (await read(w.ownerA, id)).body;
      expect(o.leadFrom).toBe("company");
      expect(o.soldBy).toBe(seller2.userId);
      expect(typeof o.soldByName).toBe("string");
      for (const m of [pm, seller2, gc]) {
        const b = (await read(m, id)).body;
        expect(b).not.toHaveProperty("leadFrom");
        expect(b).not.toHaveProperty("soldBy");
        expect(b).not.toHaveProperty("soldByName");
      }
    });
  });

  describe("G2: may is what the matching write answers", () => {
    const KEYS = ["manage", "consent", "leadType", "language", "historyConfirm", "movePin", "dnc", "logCall", "bookVisit"] as const;
    let id: string;
    let contactId: string;
    let pointId: string;
    let propertyId: string;
    let historyId: string;
    beforeAll(async () => {
      id = await open();
      await w.pool.query("update project set sold_by = $2 where id = $1", [id, w.estimatorA.userId]);
      const r = (await read(w.ownerA, id)).body;
      propertyId = r.property_id;
      contactId = r.contacts[0].id;
      pointId = r.contacts[0].points[0].id;
      historyId = randomUUID();
    });
    // A write is allowed when the role gate and the job scope let it reach its own validation: anything but 401, 403 or 404.
    const allowed = (r: { status: number }) => ![401, 403, 404].includes(r.status);
    const attempts = (m: Member): Record<(typeof KEYS)[number], () => Promise<{ status: number }>> => ({
      // project.manage itself: a lead-class move (Sales log calls, book visits and record outcomes on their own jobs without it, 2026-12-10).
      manage: () => w.request(m, "POST", `/api/projects/${id}/lead-class`, { leadClass: "bogus" }),
      consent: () => w.request(m, "POST", `/api/contact-points/${pointId}/consent`, { consentCall: true, revision: 999 }),
      leadType: () => w.request(m, "POST", `/api/projects/${id}/lead-type`, { leadType: "company", reason: "same" }),
      // The real revision and a different language, so a refusal can only come from the role gate or the database trigger (058), not validation.
      language: async () => {
        const cur = (await read(w.ownerA, id)).body;
        return w.request(m, "POST", `/api/projects/${id}/sales-language`, { salesLanguage: cur.sales_language === "en" ? "es" : "en", note: "x", revision: cur.revision });
      },
      historyConfirm: () => w.request(m, "POST", `/api/history/${historyId}/select`, {}),
      movePin: () => w.request(m, "PATCH", `/api/properties/${propertyId}/location`, { lat: "x", lng: 0 }),
      dnc: () => w.request(m, "POST", `/api/customers/${contactId}/do-not-contact`, { channels: ["call"], revision: 999 }),
      logCall: () => w.request(m, "POST", `/api/projects/${id}/calls`, { outcome: "bogus" }),
      bookVisit: () => w.request(m, "POST", `/api/projects/${id}/appointments`, {}),
    });
    const who = (): Array<[string, Member]> => [["owner", w.ownerA], ["estimator own", w.estimatorA], ["estimator not own", seller2], ["project manager", pm], ["general contractor", gc]];

    for (const [label, pick] of [["owner", () => w.ownerA], ["estimator own", () => w.estimatorA], ["estimator not own", () => seller2], ["project manager", () => pm], ["general contractor", () => gc]] as const) {
      it(`${label}: each flag equals the write's answer`, async () => {
        const m = pick();
        const may = (await read(m, id)).body.may;
        expect(Object.keys(may).sort()).toEqual([...KEYS].filter((k) => k !== "leadType" || may.leadType === true).sort());
        const call = attempts(m);
        for (const k of KEYS) expect({ k, v: may[k] === true }).toEqual({ k, v: allowed(await call[k]()) });
        if (!may.leadType) expect(may).not.toHaveProperty("leadType");
      });
    }

    it("the Owner may do everything; the General contractor nothing here; Sales on their own job log a call, book a visit and stop contact, not manage (Carson, 2026-12-10)", async () => {
      const may = async (m: Member) => (await read(m, id)).body.may;
      expect(Object.values(await may(w.ownerA)).every(Boolean)).toBe(true);
      expect(Object.values(await may(gc)).some(Boolean)).toBe(false);
      expect(await may(w.estimatorA)).toMatchObject({ manage: false, dnc: true, logCall: true, bookVisit: true, consent: false, language: false });
      expect(await may(seller2)).toMatchObject({ manage: false, dnc: false, logCall: false, bookVisit: false });
      expect((await may(pm)).consent).toBe(false);
      expect(who()).toHaveLength(5);
    });

    it("Sales given project.manage through the permission store: may.language stays false and the language write is refused (058)", async () => {
      const seller3 = await w.addMember(w.companyA, "estimator", "seller3-a29r@company-a.test");
      const before = (await read(seller3, id)).body;
      expect(before.may.manage).toBe(false);
      const granted = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: seller3.membershipId, area: "pipeline", level: "full" });
      expect(granted.status, JSON.stringify(granted.body)).toBe(201);
      const cur = (await read(w.ownerA, id)).body;
      const may = (await read(seller3, id)).body.may;
      expect(may.manage).toBe(true);
      expect(may.language).toBe(false);
      // The New menu's Log a contact reads the person's own answer, GET /api/me/access may.logCall: plain Sales no, Sales with a stored Pipeline Full yes.
      expect((await w.request(seller3, "GET", "/api/me/access")).body.may).toEqual({ logCall: true, reports: "none" });
      // Plain Sales: yes too (Carson, 2026-12-10); the Log a contact sheet then lists only the jobs the server accepts (GET /api/projects mayLog).
      expect((await w.request(seller2, "GET", "/api/me/access")).body.may).toEqual({ logCall: true, reports: "none" });
      const r = await w.request(seller3, "POST", `/api/projects/${id}/sales-language`, { salesLanguage: cur.sales_language === "en" ? "es" : "en", note: "x", revision: cur.revision });
      expect([401, 403, 404]).toContain(r.status);
      expect((await read(w.ownerA, id)).body.sales_language).toBe(cur.sales_language);
    });

    it("GET /api/me/access may.logCall equals the job's may.logCall for every role but Sales, who are yes for some job (the General contractor: never)", async () => {
      for (const [label, m] of who()) {
        const job = (await read(m, id)).body.may.logCall === true;
        const mine = (await w.request(m, "GET", "/api/me/access")).body.may.logCall;
        expect({ label, mine }).toEqual({ label, mine: label.startsWith("estimator") ? true : job });
      }
      expect((await w.request(gc, "GET", "/api/me/access")).body.may.logCall).toBe(false);
    });

    it("Crew cannot read the lead at all", async () => {
      expect((await read(w.crewA, id)).status).toBe(403);
    });
  });
});
