import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A29 T0 (2026-12-10): the lead read. Call notes stay from a General contractor on a job not assigned to him (G1), `may` is what the
// matching writes answer (G2), names beside ids (G3), the seller's name beside "Lead from" (G5). Synthetic people and addresses only.
describe.skipIf(!hasDatabase)("A29: the lead read", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let gc2: Member | null = null;
  let seller2: Member;
  let street = 500;
  const NOTE = "Customer says the gate code is 4471";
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

  describe("G1: call notes and the General contractor", () => {
    let mine: string;
    let theirs: string;
    beforeAll(async () => {
      mine = await open();
      theirs = await open();
      for (const id of [mine, theirs]) {
        expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/calls`, { outcome: "answered", note: NOTE })).status).toBe(201);
        expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/outcomes`, { kind: "lost", note: NOTE })).status).toBe(201);
        const v = (await w.request(w.ownerA, "POST", `/api/projects/${id}/appointments`, { startsAt: "2026-12-21T15:00:00Z" })).body;
        expect((await w.request(w.ownerA, "POST", `/api/appointments/${v.id}/confirm`, { revision: v.revision, note: NOTE })).status).toBe(200);
        const cur = (await read(w.ownerA, id)).body;
        expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/sales-language`, { salesLanguage: "es", note: NOTE, revision: cur.revision })).status).toBeLessThan(300);
      }
    });

    it("a company with one General contractor: the unassigned job's calls carry no note (the key is absent)", async () => {
      const r = await read(gc, theirs);
      expect(r.status).toBe(200);
      expect(r.body.calls).toHaveLength(1);
      expect(r.body.calls[0]).toMatchObject({ outcome: "answered" });
      expect("note" in r.body.calls[0]).toBe(false);
      expect(r.body.calls[0].at).toBeTruthy();
      expect(JSON.stringify(r.body.calls)).not.toContain("4471");
      // the other typed sentences: rows stay listed, the note keys are absent (not null)
      expect(r.body.outcomes).toHaveLength(1);
      expect(r.body.outcomes[0]).toMatchObject({ kind: "lost" });
      expect("note" in r.body.outcomes[0]).toBe(false);
      expect(r.body.appointments).toHaveLength(1);
      expect(r.body.appointments[0]).toMatchObject({ state: "confirmed" });
      expect("confirm_note" in r.body.appointments[0]).toBe(false);
      expect(r.body.salesLanguageHistory).toHaveLength(1);
      expect("note" in r.body.salesLanguageHistory[0]).toBe(false);
      expect(JSON.stringify(r.body)).not.toContain("4471");
      // contact details stay
      expect(r.body.contacts[0].points.find((p: { kind: string }) => p.kind === "phone").value).toBeTruthy();
    });

    it("a job assigned to him reads the note; the next job of another General contractor does not", async () => {
      expect((await w.request(w.ownerA, "POST", `/api/projects/${mine}/gc-assignment`, { membershipId: gc.membershipId })).status).toBe(201);
      const own = (await read(gc, mine)).body;
      expect(own.calls[0].note).toBe(NOTE);
      expect(own.outcomes[0].note).toBe(NOTE);
      expect(own.appointments[0].confirm_note).toBe(NOTE);
      expect(own.salesLanguageHistory[0].note).toBe(NOTE);
      gc2 = await w.addMember(w.companyA, "general_contractor", "gc2-a29r@company-a.test");
      const other = (await read(gc2, mine)).body;
      expect("note" in other.calls[0]).toBe(false);
      expect("note" in other.outcomes[0]).toBe(false);
      expect("confirm_note" in other.appointments[0]).toBe(false);
      expect("note" in other.salesLanguageHistory[0]).toBe(false);
      expect("note" in (await read(gc, theirs)).body.calls[0]).toBe(false);
    });

    it("every other role reads the note", async () => {
      for (const m of [w.ownerA, pm, w.estimatorA]) {
        const b = (await read(m, mine)).body;
        expect([b.calls[0].note, b.outcomes[0].note, b.appointments[0].confirm_note, b.salesLanguageHistory[0].note]).toEqual([NOTE, NOTE, NOTE, NOTE]);
      }
    });
  });

  describe("G1: typed free text on the job itself (coordinator, 2026-12-10)", () => {
    const TYPED = ["next_action", "lead_source_other", "lead_class_reason", "retirement_reason"] as const;
    const SENTENCE = "Budget is 9,000 dollars";
    let mineOpen: string;
    let theirsOpen: string;
    let mineRetired: string;
    let theirsRetired: string;
    let gcA: Member;
    const typed = async (assignTo: Member | null, retire: boolean) => {
      const id = await open({ leadSource: "other", leadSourceOther: SENTENCE, nextAction: SENTENCE });
      let rev = (await read(w.ownerA, id)).body.revision;
      expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/lead-class`, { leadClass: "dead", reason: SENTENCE, revision: rev })).status).toBe(200);
      if (retire) {
        rev = (await read(w.ownerA, id)).body.revision;
        expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/retire`, { reason: "not_interested", revision: rev })).status).toBe(200);
      }
      if (assignTo) expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/gc-assignment`, { membershipId: assignTo.membershipId })).status).toBe(201);
      return id;
    };
    beforeAll(async () => {
      gcA = await w.addMember(w.companyA, "general_contractor", "gc3-a29r@company-a.test");
      const gcB = await w.addMember(w.companyA, "general_contractor", "gc4-a29r@company-a.test");
      mineOpen = await typed(gcA, false);
      theirsOpen = await typed(gcB, false);
      mineRetired = await typed(gcA, true);
      theirsRetired = await typed(gcB, true);
    });
    const list = async (m: Member, status: "open" | "retired") => ((await w.request(m, "GET", `/api/projects?status=${status}`)).body as Array<Record<string, unknown>>);

    it("a job not assigned to him: the four keys are absent (not null) on the job and on the list", async () => {
      for (const [id, status] of [[theirsOpen, "open"], [theirsRetired, "retired"]] as const) {
        const one = (await read(gcA, id)).body;
        const row = (await list(gcA, status)).find((r) => r.id === id)!;
        expect(row).toBeTruthy();
        for (const k of TYPED) {
          expect(k in one, `GET /projects/:id ${k}`).toBe(false);
          expect(k in row, `GET /projects ${k}`).toBe(false);
        }
        expect(JSON.stringify(one)).not.toContain(SENTENCE);
        expect(JSON.stringify(row)).not.toContain(SENTENCE);
        expect(row.lead_source).toBe("other"); // the rest of the row stays
      }
    });

    it("a job assigned to him reads them on both reads", async () => {
      const one = (await read(gcA, mineOpen)).body;
      expect(one).toMatchObject({ next_action: SENTENCE, lead_source_other: SENTENCE, lead_class_reason: SENTENCE });
      const row = (await list(gcA, "open")).find((r) => r.id === mineOpen)!;
      expect(row).toMatchObject({ next_action: SENTENCE, lead_source_other: SENTENCE, lead_class_reason: SENTENCE });
      const retired = (await list(gcA, "retired")).find((r) => r.id === mineRetired)!;
      expect(retired).toMatchObject({ retirement_reason: "not_interested" });
      expect(await read(gcA, mineRetired).then((r) => r.body.retirement_reason)).toBe("not_interested");
    });

    it("every other role reads them on every job", async () => {
      for (const m of [w.ownerA, pm, w.estimatorA]) {
        for (const id of [theirsOpen, mineOpen]) expect((await read(m, id)).body).toMatchObject({ next_action: SENTENCE, lead_source_other: SENTENCE, lead_class_reason: SENTENCE });
        expect((await list(m, "open")).find((r) => r.id === theirsOpen)).toMatchObject({ next_action: SENTENCE });
        expect((await list(m, "retired")).find((r) => r.id === theirsRetired)).toMatchObject({ retirement_reason: "not_interested" });
      }
    });
  });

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
    const KEYS = ["manage", "consent", "leadFrom", "language", "historyConfirm", "movePin", "dnc", "logCall", "bookVisit"] as const;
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
      manage: () => w.request(m, "POST", `/api/projects/${id}/outcomes`, { kind: "bogus" }),
      consent: () => w.request(m, "POST", `/api/contact-points/${pointId}/consent`, { consentCall: true, revision: 999 }),
      leadFrom: () => w.request(m, "POST", `/api/projects/${id}/lead-type`, { leadType: "company", reason: "same" }),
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
        expect(Object.keys(may).sort()).toEqual([...KEYS].sort());
        const call = attempts(m);
        for (const k of KEYS) expect({ k, v: may[k] }).toEqual({ k, v: allowed(await call[k]()) });
      });
    }

    it("the Owner may do everything; the General contractor nothing here; Sales their own do-not-contact only", async () => {
      const may = async (m: Member) => (await read(m, id)).body.may;
      expect(Object.values(await may(w.ownerA)).every(Boolean)).toBe(true);
      expect(Object.values(await may(gc)).some(Boolean)).toBe(false);
      expect((await may(w.estimatorA)).dnc).toBe(true);
      expect((await may(seller2)).dnc).toBe(false);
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
      const r = await w.request(seller3, "POST", `/api/projects/${id}/sales-language`, { salesLanguage: cur.sales_language === "en" ? "es" : "en", note: "x", revision: cur.revision });
      expect([401, 403, 404]).toContain(r.status);
      expect((await read(w.ownerA, id)).body.sales_language).toBe(cur.sales_language);
    });

    it("Crew cannot read the lead at all", async () => {
      expect((await read(w.crewA, id)).status).toBe(403);
    });
  });
});
