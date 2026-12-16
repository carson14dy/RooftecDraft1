import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, execute, localDay, readyToExecute, seedContact, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { addPrices, ODD_PRICES, syntheticFull } from "./quote-helpers";
import { asMember } from "./payment-sql-helpers";

// A29 (Project: lead), engine part (Carson, 2026-12-09, Owner first): a visit's arrived time and confirm note (057), consent recorded by and
// when (057), "text only with consent", the sales language with its history (058), create-or-open that changes nothing on a reopen, and
// "lead from" shown only to the Owner or an Admin. Synthetic people and addresses only. "Lead from" being changed by no one else is
// already tested in a15b-commission.test.ts ("a job's lead type ... only the Owner or an Admin changes it").
describe.skipIf(!hasDatabase)("A29: the lead engine", () => {
  let w: World;
  let pm: Member;
  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a29@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  // A fresh address per lead: a repeated address reuses its property's open job (server/projects.ts), which made a random one flaky.
  let street = 100;
  const lead = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "phone_call",
    nextAction: "Call back with an inspection time",
    nextActionDue: "2026-12-20",
    property: { addressLine: `${street++} Lead Engine Ave`, city: "Sioux Falls" },
    contact: { name: "Dana Lindqvist", phone: "605-555-0143", consentCall: true, consentText: true },
    ...over,
  });
  const read = async (id: string, m: Member = w.ownerA) => (await w.request(m, "GET", `/api/projects/${id}`)).body;
  const phonePoint = (p: any) => p.contacts[0].points.find((x: { kind: string }) => x.kind === "phone");

  describe("a visit: arrived and the confirm note (057)", () => {
    let projectId: string;
    beforeAll(async () => {
      projectId = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project.id;
    });
    const visit = async () =>
      (await w.request(w.ownerA, "POST", `/api/projects/${projectId}/appointments`, { startsAt: "2026-12-21T15:00:00Z", endsAt: "2026-12-21T16:00:00Z" })).body;

    it("confirm takes an optional note, kept on the visit", async () => {
      const a = await visit();
      const b = await visit();
      const plain = await w.request(w.ownerA, "POST", `/api/appointments/${a.id}/confirm`, { revision: a.revision });
      expect(plain.body).toMatchObject({ state: "confirmed", confirm_note: null });
      const noted = await w.request(w.ownerA, "POST", `/api/appointments/${b.id}/confirm`, { revision: b.revision, note: "Gate code is on the fence" });
      expect(noted.body).toMatchObject({ state: "confirmed", confirm_note: "Gate code is on the fence" });
      expect((await read(projectId)).appointments.find((x: { id: string }) => x.id === b.id).confirm_note).toBe("Gate code is on the fence");
    });

    it("arrived is stamped by the server once; a second press returns the first answer and changes nothing", async () => {
      const a = await visit();
      // the request cannot name the time
      const first = await w.request(w.ownerA, "POST", `/api/appointments/${a.id}/arrived`, { arrivedAt: "2001-01-01T00:00:00Z", arrivedBy: w.crewA.userId });
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ changed: true, arrivedBy: w.ownerA.userId });
      expect(new Date(first.body.arrivedAt).getFullYear()).toBeGreaterThan(2020);
      const second = await w.request(w.ownerA, "POST", `/api/appointments/${a.id}/arrived`, {});
      expect(second.status).toBe(200);
      expect(second.body).toMatchObject({ changed: false, arrivedAt: first.body.arrivedAt, arrivedBy: first.body.arrivedBy, revision: first.body.revision });
      // a press by someone else later still returns the first answer
      expect((await w.request(pm, "POST", `/api/appointments/${a.id}/arrived`, {})).body).toMatchObject({ arrivedBy: w.ownerA.userId, changed: false });
      expect((await read(projectId)).appointments.find((x: { id: string }) => x.id === a.id)).toMatchObject({ arrived_by: w.ownerA.userId });
      // the database holds it: the app role cannot move or clear the time
      const db = await asMember(w, w.ownerA, async (c) => {
        await c.query("update appointment set arrived_at = '2001-01-01T00:00:00Z' where id = $1", [a.id]);
        return (await c.query("select arrived_at from appointment where id = $1", [a.id])).rows[0].arrived_at.toISOString();
      });
      expect(db).toBe(first.body.arrivedAt);
    });

    it("a cancelled visit marked arrived warns first (Acknowledge, then it is booked again); a stale revision is a conflict; Sales and Crew are refused", async () => {
      const a = await visit();
      await w.request(w.ownerA, "POST", `/api/appointments/${a.id}/cancel`, { reason: "Customer moved it", revision: a.revision });
      const asked = await w.request(w.ownerA, "POST", `/api/appointments/${a.id}/arrived`, {});
      expect([asked.status, asked.body.error, asked.body.warnings[0].key]).toEqual([409, "acknowledge_required", "appointment.arrive_after_cancel"]);
      const done = await w.request(w.ownerA, "POST", `/api/appointments/${a.id}/arrived`, { acknowledge: [asked.body.warnings[0].fingerprint] });
      expect([done.status, done.body.changed]).toEqual([201, true]);
      expect((await w.pool.query("select state from appointment where id = $1", [a.id])).rows[0].state).toBe("proposed");
      const b = await visit();
      expect((await w.request(w.ownerA, "POST", `/api/appointments/${b.id}/arrived`, { revision: b.revision + 5 })).status).toBe(409);
      for (const m of [w.estimatorA, w.crewA]) expect((await w.request(m, "POST", `/api/appointments/${b.id}/arrived`, {})).status, m.email).toBe(403);
      expect((await w.request(w.ownerB, "POST", `/api/appointments/${b.id}/arrived`, {})).status).toBe(404);
    });
  });

  describe("consent: recorded by and when; text only with consent", () => {
    it("the stamp is set by the database on insert and on a change, never by the request", async () => {
      const made = await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: "Stamp Person", phone: "605-555-0150", email: "stamp@example.test", consentText: true, consentRecordedBy: w.crewA.userId, consentRecordedAt: "2001-01-01T00:00:00Z" } }));
      const p = await read(made.body.project.id);
      const phone = phonePoint(p);
      expect(phone).toMatchObject({ text: true, call: false, consentRecordedBy: w.ownerA.userId });
      expect(new Date(phone.consentRecordedAt).getFullYear()).toBeGreaterThan(2020);
      // a change of a choice restamps; a body that changes nothing does not
      const before = phone.consentRecordedAt;
      const same = await w.request(w.ownerA, "POST", `/api/contact-points/${phone.id}/consent`, { consentText: true, revision: phone.revision });
      expect(new Date(same.body.consentRecordedAt).getTime()).toBe(new Date(before).getTime());
      const changed = await w.request(w.ownerA, "POST", `/api/contact-points/${phone.id}/consent`, { consentCall: true, revision: same.body.revision });
      expect(changed.status).toBe(200);
      expect(changed.body).toMatchObject({ consentCall: true, consentText: true, consentRecordedBy: w.ownerA.userId });
      expect(new Date(changed.body.consentRecordedAt).getTime()).toBeGreaterThanOrEqual(new Date(before).getTime());
      // the request cannot write the stamp columns
      const sneaky = await w.request(w.ownerA, "POST", `/api/contact-points/${phone.id}/consent`, { consentCall: false, consentRecordedBy: w.crewA.userId, revision: changed.body.revision });
      expect(sneaky.body.consentRecordedBy).toBe(w.ownerA.userId);
      // a stale revision conflicts; an email point holds only the email choice
      expect((await w.request(w.ownerA, "POST", `/api/contact-points/${phone.id}/consent`, { consentCall: true, revision: 1 })).status).toBe(409);
      const email = (await read(made.body.project.id)).contacts[0].points.find((x: { kind: string }) => x.kind === "email");
      expect((await w.request(w.ownerA, "POST", `/api/contact-points/${email.id}/consent`, { consentText: true, revision: email.revision })).status).toBe(400);
      expect((await w.request(w.ownerA, "POST", `/api/contact-points/${email.id}/consent`, { consentEmail: true, revision: email.revision })).body).toMatchObject({ consentEmail: true });
      expect((await w.request(w.ownerA, "POST", `/api/contact-points/${phone.id}/consent`, { revision: 1 })).status).toBe(400);
    });

    it("rows from before the record read 'not recorded' (null), and nobody is made up for them", async () => {
      const made = await w.request(w.ownerA, "POST", "/api/projects", lead());
      await w.pool.query(
        "update contact_point set consent_recorded_by = null, consent_recorded_at = null where contact_id in (select contact_id from project_contact where project_id = $1)",
        [made.body.project.id],
      );
      expect(phonePoint(await read(made.body.project.id))).toMatchObject({ consentRecordedBy: null, consentRecordedAt: null });
    });

    it("only the Owner or an Admin records consent: the route and the database refuse the Project manager, Sales, Crew and another company", async () => {
      const made = await w.request(w.ownerA, "POST", "/api/projects", lead());
      const phone = phonePoint(await read(made.body.project.id));
      for (const m of [pm, w.estimatorA, w.crewA]) {
        expect((await w.request(m, "POST", `/api/contact-points/${phone.id}/consent`, { consentText: false, revision: phone.revision })).status, m.email).toBe(403);
      }
      expect((await w.request(w.ownerB, "POST", `/api/contact-points/${phone.id}/consent`, { consentText: false, revision: phone.revision })).status).toBe(404);
      const db = await asMember(w, pm, (c) => attemptWithMessage(c, "update contact_point set consent_text = false where id = $1", [phone.id]));
      expect(db).toMatch(/^42501.*only an active Owner\/Admin changes a contact point's consent/);
      expect(phonePoint(await read(made.body.project.id))).toMatchObject({ text: true });
    });

    // Legal audit: "text is offered" means the app offers the text action only while the person's text choice is yes and no opt-out is
    // recorded on the job. Whether that choice satisfies the law for a text (the wording asked, what it covers, how long it lasts) is not
    // decided here; delivery still refuses an SMS without consent and without the e-records consent evidence (014).
    it("text is offered (mayText) only with text consent and no opt-out", async () => {
      const yes = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project.id;
      const no = (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: "No Text", phone: "605-555-0161", consentCall: true } }))).body.project.id;
      const noContact = (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: undefined }))).body.project.id;
      const y = await read(yes);
      expect([y.mayText, phonePoint(y).mayText]).toEqual([true, true]);
      const n = await read(no);
      expect([n.mayText, phonePoint(n).mayText]).toEqual([false, false]);
      expect((await read(noContact)).mayText).toBe(false);
      // an opt-out on the job turns text off, whatever the choice says
      await w.request(w.ownerA, "POST", `/api/projects/${yes}/outcomes`, { kind: "opt_out", note: "Asked us to stop" });
      const opted = await read(yes);
      expect([opted.mayText, phonePoint(opted).text, phonePoint(opted).mayText]).toEqual([false, true, false]);
      // withdrawing the choice turns it off; giving it again turns it on (on a job with no opt-out)
      const p = phonePoint(await read(no));
      const on = await w.request(w.ownerA, "POST", `/api/contact-points/${p.id}/consent`, { consentText: true, revision: p.revision });
      expect(on.status).toBe(200);
      expect((await read(no)).mayText).toBe(true);
    });
  });

  describe("sales language (W40) with its history (058)", () => {
    it("is English unless set at create; Spanish at create makes no history row", async () => {
      const en = await w.request(w.ownerA, "POST", "/api/projects", lead());
      const es = await w.request(w.ownerA, "POST", "/api/projects", lead({ salesLanguage: "es" }));
      expect([en.body.project.sales_language, es.body.project.sales_language]).toEqual(["en", "es"]);
      expect((await read(es.body.project.id)).salesLanguageHistory).toEqual([]);
      expect((await w.request(w.ownerA, "POST", "/api/projects", lead({ salesLanguage: "fr" }))).status).toBe(400);
      // Sales sets it at create too (the language travels with the lead)
      expect((await w.request(w.estimatorA, "POST", "/api/projects", lead({ salesLanguage: "es" }))).body.project.sales_language).toBe("es");
    });

    it("a change takes a note and is kept in history; the same language again changes nothing", async () => {
      const made = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project;
      const noNote = await w.request(w.ownerA, "POST", `/api/projects/${made.id}/sales-language`, { salesLanguage: "es", revision: made.revision });
      expect(noNote.status).toBe(400);
      expect((await w.request(w.ownerA, "POST", `/api/projects/${made.id}/sales-language`, { salesLanguage: "es", note: "  ", revision: made.revision })).status).toBe(400);
      expect((await read(made.id)).sales_language).toBe("en");
      const changed = await w.request(w.ownerA, "POST", `/api/projects/${made.id}/sales-language`, { salesLanguage: "es", note: "Customer speaks Spanish at home", revision: made.revision });
      expect(changed.status).toBe(201);
      expect(changed.body).toMatchObject({ sales_language: "es", changed: true });
      // the same value again, and a stale revision
      const again = await w.request(w.ownerA, "POST", `/api/projects/${made.id}/sales-language`, { salesLanguage: "es", note: "again", revision: changed.body.revision });
      expect(again.body).toMatchObject({ changed: false, sales_language: "es" });
      expect((await w.request(w.ownerA, "POST", `/api/projects/${made.id}/sales-language`, { salesLanguage: "en", note: "x", revision: made.revision })).status).toBe(409);
      // the PM may change it (project.manage); a second change keeps the first in history, newest first
      const back = await w.request(pm, "POST", `/api/projects/${made.id}/sales-language`, { salesLanguage: "en", note: "Spouse prefers English", revision: changed.body.revision });
      expect(back.status).toBe(201);
      const history = (await read(made.id)).salesLanguageHistory;
      expect(history.map((h: any) => [h.previous, h.language, h.note, h.changedBy])).toEqual([
        ["es", "en", "Spouse prefers English", pm.userId],
        ["en", "es", "Customer speaks Spanish at home", w.ownerA.userId],
      ]);
      await expect(w.pool.query("update project_sales_language_change set note = 'x' where project_id = $1", [made.id])).rejects.toThrow(/append-only/);
    });

    it("Sales, Crew and another company cannot change it; the database moves the language only with its history row", async () => {
      const made = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project;
      const body = { salesLanguage: "es", note: "x", revision: made.revision };
      for (const m of [w.estimatorA, w.crewA]) expect((await w.request(m, "POST", `/api/projects/${made.id}/sales-language`, body)).status, m.email).toBe(403);
      expect((await w.request(w.ownerB, "POST", `/api/projects/${made.id}/sales-language`, body)).status).toBe(404);
      const direct = await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update project set sales_language = 'es' where id = $1", [made.id]));
      expect(direct).toMatch(/^23514.*needs its note in the history/);
      const lie = await asMember(w, w.ownerA, (c) =>
        attemptWithMessage(c, "insert into project_sales_language_change (company_id, project_id, previous_language, new_language, note) values (app_company_id(), $1, 'es', 'en', 'x')", [made.id]),
      );
      expect(lie).toMatch(/^23514.*names the language it replaces/);
      expect((await read(made.id)).sales_language).toBe("en");
    });
  });

  describe("create-or-open stays idempotent (FX01, invariant 4)", () => {
    it("a repeated create with different consent or language changes nothing on the reopened project", async () => {
      const first = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "5 Reopen Ct", city: "Sioux Falls" }, contact: { name: "Reopen Person", phone: "605-555-0171", consentCall: true, consentText: false } }));
      expect(first.status).toBe(201);
      const id = first.body.project.id;
      const before = await read(id);
      // a second tab: a different key, the same address and work type, other consent, another language, another contact
      const tab = await w.request(w.ownerA, "POST", "/api/projects", lead({
        property: { addressLine: "5 Reopen Ct", city: "Sioux Falls" }, salesLanguage: "es",
        contact: { name: "Someone Else", phone: "605-555-0172", email: "else@example.test", consentCall: false, consentText: true, consentEmail: true },
      }));
      expect(tab.body).toMatchObject({ created: false, reason: "open_project_exists" });
      expect(tab.body.project.id).toBe(id);
      expect(tab.body.project.sales_language).toBe("en");
      const after = await read(id);
      expect(after).toEqual(before);
      expect((await w.pool.query("select count(*)::int as n from contact where name in ('Someone Else')")).rows[0].n).toBe(0);
      expect(phonePoint(after)).toMatchObject({ call: true, text: false, mayText: false });
      expect(after.salesLanguageHistory).toEqual([]);
    });

    it("the same key returns the same project whatever else the second request carries", async () => {
      const body = lead({ property: { addressLine: "6 Same Key Ct", city: "Sioux Falls" } });
      const first = await w.request(w.ownerA, "POST", "/api/projects", body);
      const second = await w.request(w.ownerA, "POST", "/api/projects", { ...body, salesLanguage: "es", contact: { name: "Other", phone: "605-555-0180", consentText: false } });
      expect(second.body).toMatchObject({ created: false, reason: "same_request" });
      expect(second.body.project).toEqual(first.body.project);
      expect(phonePoint(await read(first.body.project.id))).toMatchObject({ text: true });
    });
  });

  describe("lead from: shown only to the Owner or an Admin", () => {
    it("the project read, the create answer and the reopen carry it for the Owner and nobody else", async () => {
      const made = await w.request(w.ownerA, "POST", "/api/projects", lead());
      expect(made.body.project.leadFrom).toBe("company");
      expect((await read(made.body.project.id)).leadFrom).toBe("company");
      // Sales enters a lead himself: found by him (A15b); only the Owner sees the word
      const sold = await w.request(w.estimatorA, "POST", "/api/projects", lead());
      expect(sold.status).toBe(201);
      expect(sold.body.project).not.toHaveProperty("leadFrom");
      expect(await read(sold.body.project.id, w.estimatorA)).not.toHaveProperty("leadFrom");
      expect((await read(sold.body.project.id)).leadFrom).toBe("found");
      const reopen = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { id: sold.body.project.property_id } }));
      expect(reopen.body).toMatchObject({ created: false, project: { leadFrom: "found" } });
      for (const m of [pm, w.estimatorA]) {
        const p = await read(made.body.project.id, m);
        expect(p, m.email).not.toHaveProperty("leadFrom");
        expect(JSON.stringify(p), m.email).not.toMatch(/leadFrom|lead_type|commission/);
      }
      expect((await w.request(pm, "GET", "/api/projects")).body.some((p: object) => "leadFrom" in p)).toBe(false);
      // changing it stays the Owner's alone (a15b): the Owner changes it and the read follows
      expect((await w.request(w.ownerA, "POST", `/api/projects/${made.body.project.id}/lead-type`, { leadType: "found", reason: "Rep found it" })).status).toBe(201);
      expect((await read(made.body.project.id)).leadFrom).toBe("found");
      expect((await w.request(pm, "POST", `/api/projects/${made.body.project.id}/lead-type`, { leadType: "company", reason: "x" })).status).toBe(403);
    });
  });
  // Review round 1 (fixes 1-8).
  describe("review round 1", () => {
    let gc: Member;
    beforeAll(async () => {
      gc = await w.addMember(w.companyA, "general_contractor", "gc-a29@company-a.test");
    });

    it("an unanswered consent choice stays unknown: no stamp, text off; an explicit yes or no is stamped; the first answer to an unknown point stamps once", async () => {
      const unknown = (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: "Unknown Ann", phone: "605-555-0201", email: "ann.unknown@example.test" } }))).body.project.id;
      const u = await read(unknown);
      for (const pt of u.contacts[0].points) expect(pt, pt.kind).toMatchObject({ call: false, text: false, email: false, consentRecordedAt: null, consentRecordedBy: null, mayText: false });
      // an explicit "no" is an answer
      const no = (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: "No Nate", phone: "605-555-0202", consentText: false } }))).body.project.id;
      expect(phonePoint(await read(no))).toMatchObject({ text: false, consentRecordedBy: w.ownerA.userId });
      // an email answered on its own does not stamp the unanswered phone
      const mixed = (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: "Mix Max", phone: "605-555-0203", email: "max.mix@example.test", consentEmail: false } }))).body.project.id;
      const m = await read(mixed);
      expect(phonePoint(m).consentRecordedAt).toBeNull();
      expect(m.contacts[0].points.find((x: { kind: string }) => x.kind === "email").consentRecordedAt).not.toBeNull();
      // the Owner's first explicit answer to the unknown phone stamps it, even a "no"; the same body again does not restamp
      const ph = phonePoint(u);
      const first = await w.request(w.ownerA, "POST", `/api/contact-points/${ph.id}/consent`, { consentText: false, revision: ph.revision });
      expect(first.body).toMatchObject({ consentText: false, consentRecordedBy: w.ownerA.userId });
      expect(first.body.consentRecordedAt).not.toBeNull();
      const again = await w.request(w.ownerA, "POST", `/api/contact-points/${ph.id}/consent`, { consentText: false, revision: first.body.revision });
      expect(new Date(again.body.consentRecordedAt).getTime()).toBe(new Date(first.body.consentRecordedAt).getTime());
    });

    it("an opt-out on one job wins for the same number on every job of the company: mayText, the send form and delivery", async () => {
      const phone = "605-555-0210";
      const a = (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: "Shared Sam", phone, consentText: true } }))).body.project.id;
      const b = (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: "Shared Sam", phone, consentText: true } }))).body.project.id;
      const other = (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: "Other Olive", phone: "605-555-0211", consentText: true } }))).body.project.id;
      expect(phonePoint(await read(a)).mayText).toBe(true);
      expect((await w.request(w.ownerA, "POST", `/api/projects/${b}/outcomes`, { kind: "opt_out", note: "Asked us to stop" })).status).toBe(201);
      for (const id of [a, b]) {
        const p = await read(id);
        expect([id, p.mayText, phonePoint(p).mayText]).toEqual([id, false, false]);
      }
      expect(phonePoint(await read(other)).mayText).toBe(true);
      const pts = (await w.pool.query<{ id: string }>("select cp.id from contact_point cp join project_contact pc on pc.contact_id = cp.contact_id where pc.project_id = $1 and cp.kind = 'phone' order by cp.id", [a])).rows;
      expect((await asMember(w, w.ownerA, async (c) => (await c.query("select contact_point_opted_out($1) as o", [pts[0]!.id])).rows[0].o))).toBe(true);
      // the agreement send form offers SMS by the same rule
      const form = await w.request(w.ownerA, "GET", `/api/projects/${a}/agreement`);
      expect(form.status, JSON.stringify(form.body)).toBe(200);
      expect(form.body.contacts[0].points.find((x: { kind: string }) => x.kind === "phone").consent).toBe(false);
      const fine = await w.request(w.ownerA, "GET", `/api/projects/${other}/agreement`);
      expect(fine.body.contacts[0].points.find((x: { kind: string }) => x.kind === "phone").consent).toBe(true);
    });

    it("the database sets the language only with a history row that matches it at commit (no fake history)", async () => {
      const made = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project;
      const ins = "insert into project_sales_language_change (company_id, project_id, previous_language, new_language, note) values (app_company_id(), $1, 'en', 'es', 'phantom')";
      await expect(asMember(w, w.ownerA, (c) => c.query(ins, [made.id]))).rejects.toThrow(/must match the job's language at commit/);
      expect((await read(made.id)).salesLanguageHistory).toEqual([]);
      // a real change in one transaction commits
      await asMember(w, w.ownerA, async (c) => {
        await c.query(ins, [made.id]);
        await c.query("update project set sales_language = 'es' where id = $1", [made.id]);
      });
      expect((await read(made.id)).sales_language).toBe("es");
    });

    it("the database refuses a language change or an arrived time from Sales, Crew and a General contractor; the Project manager may", async () => {
      const made = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project;
      const ins = "insert into project_sales_language_change (company_id, project_id, previous_language, new_language, note) values (app_company_id(), $1, 'en', 'es', 'x')";
      for (const m of [w.estimatorA, w.crewA, gc]) {
        const r = await asMember(w, m, (c) => attemptWithMessage(c, ins, [made.id]));
        expect(r, m.email).toMatch(/^42501.*only an active Owner, Admin or Project manager changes a job's sales language/);
      }
      const visit = (await w.request(w.ownerA, "POST", `/api/projects/${made.id}/appointments`, { startsAt: "2026-12-22T15:00:00Z" })).body;
      for (const m of [w.estimatorA, w.crewA, gc]) {
        const r = await asMember(w, m, (c) => attemptWithMessage(c, "update appointment set arrived_at = now() where id = $1", [visit.id]));
        expect(r, m.email).toMatch(/42501|insufficient|only an active Owner, Admin or Project manager marks a visit arrived/);
      }
      expect((await w.pool.query("select arrived_at from appointment where id = $1", [visit.id])).rows[0].arrived_at).toBeNull();
      await asMember(w, pm, async (c) => {
        await c.query(ins, [made.id]);
        await c.query("update project set sales_language = 'es' where id = $1", [made.id]);
        await c.query("update appointment set arrived_at = now() where id = $1", [visit.id]);
      });
      expect((await w.pool.query("select arrived_at is not null as a from appointment where id = $1", [visit.id])).rows[0].a).toBe(true);
    });

    it("an arrived visit cannot be cancelled or rescheduled without an Acknowledge, in the route and in the database", async () => {
      const id = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project.id;
      const v = (await w.request(w.ownerA, "POST", `/api/projects/${id}/appointments`, { startsAt: "2026-12-23T15:00:00Z" })).body;
      expect((await w.request(w.ownerA, "POST", `/api/appointments/${v.id}/arrived`, {})).status).toBe(201);
      const cancel = await w.request(w.ownerA, "POST", `/api/appointments/${v.id}/cancel`, { reason: "oops", revision: v.revision });
      expect([cancel.status, cancel.body.error, cancel.body.warnings[0].key]).toEqual([409, "acknowledge_required", "appointment.change_after_arrival"]);
      expect(cancel.body.message).toMatch(/marked arrived/);
      const resched = await w.request(w.ownerA, "POST", `/api/appointments/${v.id}/reschedule`, { startsAt: "2026-12-24T15:00:00Z", revision: v.revision });
      expect([resched.status, resched.body.error]).toEqual([409, "acknowledge_required"]);
      const db = await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update appointment set state = 'cancelled' where id = $1", [v.id]));
      expect(db).toMatch(/^23514.*cannot be cancelled/);
      expect((await read(id)).appointments.find((x: { id: string }) => x.id === v.id).state).toBe("proposed");
    });

    it("the sales language follows the other project edits on a retired job (allowed, with history), and every write answer gives the Owner leadFrom", async () => {
      const made = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project;
      const retired = await w.request(w.ownerA, "POST", `/api/projects/${made.id}/retire`, { reason: "not_interested", revision: made.revision });
      expect(retired.status).toBe(200);
      expect(retired.body.leadFrom).toBe("company");
      // a next-action edit on a retired job is allowed today; so is the language, and it keeps its note
      const patch = await w.request(w.ownerA, "PATCH", `/api/projects/${made.id}`, { accountableUserId: w.ownerA.userId, nextAction: "Send a card", nextActionDue: "2026-12-30", revision: retired.body.revision });
      expect(patch.status).toBe(200);
      expect(patch.body.leadFrom).toBe("company");
      const lang = await w.request(w.ownerA, "POST", `/api/projects/${made.id}/sales-language`, { salesLanguage: "es", note: "Customer asked", revision: patch.body.revision });
      expect(lang.status).toBe(201);
      expect(lang.body).toMatchObject({ sales_language: "es", status: "retired", leadFrom: "company" });
      const cls = await w.request(w.ownerA, "POST", `/api/projects/${made.id}/lead-class`, { leadClass: "unverified", revision: lang.body.revision });
      expect(cls.body.leadFrom).toBe("company");
      // the Project manager still does not see the word
      const pmLang = await w.request(pm, "POST", `/api/projects/${made.id}/sales-language`, { salesLanguage: "en", note: "Back", revision: cls.body.revision });
      expect(pmLang.status).toBe(201);
      expect(pmLang.body).not.toHaveProperty("leadFrom");
    });
  });
  describe("a customer's stop and the merge group win over consent wherever text or email is offered (round 2)", () => {
    let seq = 300;
    const mk = async (over: Record<string, unknown> = {}) => {
      const n = seq++;
      return (await w.request(w.ownerA, "POST", "/api/projects", lead({ contact: { name: `Stop Sam ${n}`, phone: `605-555-${String(n).padStart(4, "0")}`, email: `stop${n}@example.test`, consentText: true, consentEmail: true, ...over } }))).body.project.id as string;
    };
    const contactOf = async (pid: string) => (await w.pool.query("select contact_id from project_contact where project_id = $1", [pid])).rows[0].contact_id as string;
    const rev = async (cid: string) => (await w.pool.query("select revision from contact where id = $1", [cid])).rows[0].revision as number;
    const stop = async (cid: string, channels: string[]) =>
      expect((await w.request(w.ownerA, "POST", `/api/customers/${cid}/do-not-contact`, { channels, revision: await rev(cid) })).status).toBe(200);
    const merge = async (member: string, into: string) =>
      expect((await w.request(w.ownerA, "POST", `/api/customers/${member}/merge`, { into, revision: await rev(member), idempotencyKey: randomUUID() })).status).toBe(200);
    const form = async (pid: string) => {
      const f = await w.request(w.ownerA, "GET", `/api/projects/${pid}/agreement`);
      expect(f.status, JSON.stringify(f.body)).toBe(200);
      const pts = f.body.contacts[0].points as { kind: string; consent: boolean }[];
      return { phone: pts.find((x) => x.kind === "phone")!.consent, email: pts.find((x) => x.kind === "email")!.consent };
    };
    const emailPoint = (p: any) => p.contacts[0].points.find((x: { kind: string }) => x.kind === "email");

    it("a stopped contact: mayText false and the form's phone consent false; a text stop leaves email, an email stop leaves text", async () => {
      const a = await mk();
      expect(await form(a)).toEqual({ phone: true, email: true });
      await stop(await contactOf(a), ["text"]);
      expect(phonePoint(await read(a)).mayText).toBe(false);
      expect((await read(a)).mayText).toBe(false);
      expect(await form(a)).toEqual({ phone: false, email: true });
      const b = await mk();
      await stop(await contactOf(b), ["email"]);
      expect(await form(b)).toEqual({ phone: true, email: false });
      expect(phonePoint(await read(b)).mayText).toBe(true);
    });

    it("the stop reaches the whole merge group, from the survivor and from the member", async () => {
      const keep = await mk(), member = await mk(), other = await mk();
      const ck = await contactOf(keep), cm = await contactOf(member);
      await stop(cm, ["text", "email"]); // stop recorded on the member, then merged into the survivor
      await merge(cm, ck);
      for (const id of [keep, member]) {
        expect([id, phonePoint(await read(id)).mayText]).toEqual([id, false]);
        expect([id, await form(id)]).toEqual([id, { phone: false, email: false }]);
      }
      expect((await form(other)).phone).toBe(true);
      // and the other way: stop on the survivor, seen from a member merged later
      const s2 = await mk(), m2 = await mk();
      await stop(await contactOf(s2), ["text"]);
      await merge(await contactOf(m2), await contactOf(s2));
      expect(phonePoint(await read(m2)).mayText).toBe(false);
      expect((await form(m2)).phone).toBe(false);
    });

    it("an opt-out on a merged sibling's job stops text and email on every job of the group", async () => {
      const keep = await mk(), member = await mk();
      await merge(await contactOf(member), await contactOf(keep));
      expect((await w.request(w.ownerA, "POST", `/api/projects/${member}/outcomes`, { kind: "opt_out", note: "Stop" })).status).toBe(201);
      for (const id of [keep, member]) {
        expect(phonePoint(await read(id)).mayText, id).toBe(false);
        expect(emailPoint(await read(id)).mayText ?? false, id).toBe(false);
        expect(await form(id), id).toEqual({ phone: false, email: false });
      }
    });

    it("the send form's email row honours an email stop and an opt-out", async () => {
      const a = await mk();
      await stop(await contactOf(a), ["email"]);
      expect((await form(a)).email).toBe(false);
      const b = await mk();
      expect((await w.request(w.ownerA, "POST", `/api/projects/${b}/outcomes`, { kind: "opt_out", note: "Stop" })).status).toBe(201);
      expect((await form(b)).email).toBe(false);
    });

    it("the lookup is plain SQL (not security definer, fixed search_path) and answers false for another company's point", async () => {
      const row = (await w.pool.query("select prosecdef, proconfig from pg_proc where proname in ('contact_point_opted_out', 'contact_point_may_contact')")).rows;
      expect(row.length).toBe(2);
      for (const r of row) {
        expect(r.prosecdef).toBe(false);
        expect(String(r.proconfig)).toMatch(/search_path/);
      }
      const a = await mk();
      const pt = (await w.pool.query("select cp.id from contact_point cp join project_contact pc on pc.contact_id = cp.contact_id where pc.project_id = $1 and cp.kind = 'phone'", [a])).rows[0].id;
      expect(await asMember(w, w.ownerB, async (c) => (await c.query("select contact_point_may_contact($1, 'text') as v, contact_point_opted_out($1) as o", [pt])).rows[0])).toEqual({ v: false, o: false });
    });

    it("an arrived visit's times are frozen in the database, as the runtime role", async () => {
      const id = await mk();
      const v = (await w.request(w.ownerA, "POST", `/api/projects/${id}/appointments`, { startsAt: "2026-12-24T15:00:00Z", endsAt: "2026-12-24T16:00:00Z" })).body;
      await asMember(w, w.ownerA, (c) => c.query("update appointment set starts_at = starts_at - interval '1 hour' where id = $1", [v.id])); // before arrival: allowed
      expect((await w.request(w.ownerA, "POST", `/api/appointments/${v.id}/arrived`, {})).status).toBe(201);
      for (const sql of ["update appointment set starts_at = starts_at - interval '1 day' where id = $1", "update appointment set ends_at = null where id = $1"]) {
        expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, sql, [v.id])), sql).toMatch(/cannot be moved/);
      }
    });
  });

  describe("review round 3", () => {
    it("a proposed visit cannot arrive and be cancelled in one statement, as the runtime role", async () => {
      const id = (await w.request(w.ownerA, "POST", "/api/projects", lead())).body.project.id;
      const v = (await w.request(w.ownerA, "POST", `/api/projects/${id}/appointments`, { startsAt: "2026-12-28T15:00:00Z" })).body;
      const r = await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update appointment set arrived_at = now(), state = 'cancelled', cancel_reason = 'x' where id = $1", [v.id]));
      expect(r).toMatch(/^23514.*cancelled visit has no arrived time/);
      expect((await w.pool.query("select state, arrived_at from appointment where id = $1", [v.id])).rows[0]).toMatchObject({ state: "proposed", arrived_at: null });
    });

    it("the opt-out lookups have indexes: project_contact by contact, encounter_outcome opt-outs by job", async () => {
      const { rows } = await w.pool.query("select indexname from pg_indexes where indexname in ('project_contact_contact_idx', 'encounter_outcome_opt_out_idx')");
      expect(rows.map((x: { indexname: string }) => x.indexname).sort()).toEqual(["encounter_outcome_opt_out_idx", "project_contact_contact_idx"]);
    });

    describe("an executed copy is refused at the request when the handoff would suppress it", () => {
      let w2: World;
      beforeAll(async () => {
        w2 = await createWorld({ engineSettings: syntheticFull("a29r3") });
        await addPrices(w2, w2.ownerA, ODD_PRICES);
        await setS49(w2);
      }, 120_000);
      afterAll(async () => w2?.close());
      const optOut = (projectId: string) => w2.request(w2.ownerA, "POST", `/api/projects/${projectId}/outcomes`, { kind: "opt_out", note: "Synthetic: asked not to be contacted" });

      it("a number that opted out on another job", async () => {
        const r = await readyToExecute(w2);
        const other = await newProject(w2, w2.ownerA, "9 Synthetic Optout Way");
        const o = await seedContact(w2, w2.companyA, other.projectId, "Other Job Opt Out");
        await w2.pool.query("update contact_point set normalized = (select normalized from contact_point where id = $2) where id = $1", [o.phonePointId, r.owner.phonePointId]);
        expect((await optOut(other.projectId)).status).toBe(201);
        const refused = await execute(w2, r.agreement, r.owner, {
          executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
          linkExpiresOn: await localDay(w2, 7),
        });
        expect(refused.status, JSON.stringify(refused.body)).toBe(409);
        expect(refused.body).toMatchObject({ error: "executed_copy_unsendable", copies: [{ reason: "opted_out" }] });
        expect((await w2.pool.query("select state from agreement where id = $1", [r.agreement.id])).rows[0].state).toBe("approved");
        expect((await w2.pool.query("select count(*)::int as n from delivery where agreement_id = $1 and purpose = 'executed_copy'", [r.agreement.id])).rows[0].n).toBe(0);
      });

      it("the job's own opt-out", async () => {
        const r = await readyToExecute(w2);
        expect((await optOut(r.projectId)).status).toBe(201);
        const refused = await execute(w2, r.agreement, r.owner);
        expect(refused.status, JSON.stringify(refused.body)).toBe(409);
        expect(refused.body).toMatchObject({ error: "executed_copy_unsendable", copies: [{ reason: "opted_out" }] });
      });
    });
  });
});
