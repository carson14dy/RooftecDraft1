import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { approvedProject, backdateExecution, execute, partialPost, prepareAgreement, readyToExecute, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, keysOf, type Member, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// A33a (docs/changes/2026-12-10-A33a.md): the agreement rules the tab reads, through the API. Synthetic data only.

describe.skipIf(!hasDatabase)("A33a: the agreement rules", () => {
  let w: World;
  let jaran: Member;
  let otherSales: Member;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a33a") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@a33a.test");
    otherSales = await w.addMember(w.companyA, "estimator", "other-sales@a33a.test");
  });
  afterAll(async () => w?.close());

  const AMOUNT_KEY = /^(contract\w*|total\w*|subtotal\w*|price\w*|amount\w*|cents\w*|\w*Cents|\w*Price|\w*Total|refund\w*|deposit\w*|paid\w*|collected\w*|outstanding\w*)$/i;

  describe("dated line: the General contractor reads without the contract amount and has no action", () => {
    it("reads the tab with every amount key left out, and every agreement write answers 403", async () => {
      const p = await approvedProject(w, false);
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const read = await w.request(jaran, "GET", `/api/projects/${p.projectId}/agreement`);
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      expect(read.body.amountsWithheld).toBe(true);
      expect([...keysOf(read.body)].filter((k) => k !== "amountsWithheld" && AMOUNT_KEY.test(k))).toEqual([]);
      // The owner still reads the same tab with the gate, and the amounts the General contractor does not get.
      const owner = await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`);
      expect(owner.body.amountsWithheld).toBeUndefined();

      const id = ag.id;
      const dummy = "00000000-0000-4000-8000-000000000001";
      const writes: Array<[string, string, unknown]> = [
        ["POST", `/api/quote-versions/${p.versionId}/agreements/preview`, {}],
        ["POST", `/api/quote-versions/${p.versionId}/agreements`, {}],
        ["POST", `/api/agreements/${id}/void`, { reason: "x", revision: 1 }],
        ["POST", `/api/agreements/${id}/oral-notice`, {}],
        ["POST", `/api/agreements/${id}/signatures`, {}],
        ["POST", `/api/agreements/${id}/signatures/${dummy}/acknowledgment`, {}],
        ["POST", `/api/contacts/${dummy}/erecords-consent`, {}],
        ["POST", `/api/agreements/${id}/execute`, {}],
        ["POST", `/api/agreements/${id}/release-hold`, {}],
        ["POST", `/api/agreements/${id}/cancellation`, {}],
      ];
      for (const [method, path, body] of writes) expect((await w.request(jaran, method, path, body)).status, `${method} ${path}`).toBe(403);
      const bytes = Buffer.from("%PDF-1.4\n%%EOF\n", "latin1");
      expect((await w.send(jaran, "POST", `/api/agreements/${id}/returns?purpose=signature`, bytes, { "content-type": "application/pdf", "x-rooftec-sha256": "0".repeat(64) })).status).toBe(403);
      expect((await w.request(jaran, "GET", `/api/agreements/${id}/returns/${dummy}`)).status).toBe(403);
    });
  });

  describe("dated line: Sales attach a signed copy on a job he sold, for an approved agreement (migration 110)", () => {
    const pdf = Buffer.from("%PDF-1.4\n% synthetic signed copy\n%%EOF\n", "latin1");
    const upload = (m: Member, agreementId: string, purpose = "signature") =>
      w.send(m, "POST", `/api/agreements/${agreementId}/returns?purpose=${purpose}`, pdf, {
        "content-type": "application/pdf",
        "x-rooftec-sha256": createHash("sha256").update(pdf).digest("hex"),
      });

    it("Sales upload on their own job (201), the Owner still does, and Sales cannot read the file back", async () => {
      const p = await approvedProject(w, false);
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const mine = await upload(w.estimatorA, ag.id);
      expect(mine.status, JSON.stringify(mine.body)).toBe(201);
      expect(mine.body.file.purpose).toBe("signature");
      const owner = await upload(w.ownerA, ag.id, "acknowledgment");
      expect(owner.status, JSON.stringify(owner.body)).toBe(201);
      expect((await w.request(w.estimatorA, "GET", `/api/agreements/${ag.id}/returns/${mine.body.file.id}`)).status).toBe(403);
      expect((await w.request(w.ownerA, "GET", `/api/agreements/${ag.id}/returns/${mine.body.file.id}`)).status).toBe(200);
    });

    it("is refused (403) on a job another Sales member sold, and for a purpose other than a signed copy", async () => {
      const p = await approvedProject(w, false);
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const refused = await upload(otherSales, ag.id);
      expect(refused.status, JSON.stringify(refused.body)).toBe(403);
      expect((await upload(w.estimatorA, ag.id, "cancellation")).status).toBe(403);
      const { rows } = await w.pool.query("select count(*)::int as n from agreement_return_file where agreement_id = $1", [ag.id]);
      expect(rows[0].n).toBe(0);
    });

    it("is refused (403) when the agreement is not approved, here a voided one", async () => {
      const p = await approvedProject(w, false);
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const page = (await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`)).body;
      const voided = await w.request(w.ownerA, "POST", `/api/agreements/${ag.id}/void`, { reason: "Synthetic: void for the test", revision: page.agreement.revision });
      expect(voided.status, JSON.stringify(voided.body)).toBe(200);
      expect((await upload(w.estimatorA, ag.id)).status).toBe(403);
    });

    it("honors the Owner's stored level: a stored 'none' on Quote refuses his upload, and storing the level back restores it", async () => {
      const p = await approvedProject(w, false);
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "quote", level: "none" })).status).toBe(201);
      try {
        const refused = await upload(w.estimatorA, ag.id);
        expect([refused.status, refused.body.error]).toEqual([403, "forbidden"]);
        const { rows } = await w.pool.query("select count(*)::int as n from agreement_return_file where agreement_id = $1", [ag.id]);
        expect(rows[0].n).toBe(0);
      } finally {
        expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "quote", level: "full" })).status).toBe(201);
      }
      expect((await upload(w.estimatorA, ag.id)).status).toBe(201);
    });

    it("is refused before the body is read: another Sales member's job, a voided agreement and another purpose answer 403 on a declared 49 MB body", async () => {
      const p = await approvedProject(w, false);
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const headers = (m: Member) => ({ "Content-Type": "application/pdf", Cookie: m.cookie });
      const early = async (m: Member, purpose = "signature") => (await partialPost(w, `/api/agreements/${ag.id}/returns?purpose=${purpose}`, headers(m), 49_000_000)).status;
      expect(await early(otherSales)).toMatch(/^HTTP\/1\.1 403/);
      expect(await early(w.estimatorA, "cancellation")).toMatch(/^HTTP\/1\.1 403/);
      const page = (await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`)).body;
      expect((await w.request(w.ownerA, "POST", `/api/agreements/${ag.id}/void`, { reason: "Synthetic: void for the test", revision: page.agreement.revision })).status).toBe(200);
      expect(await early(w.estimatorA)).toMatch(/^HTTP\/1\.1 403/);
    });

    it("the database guard refuses Sales on another's job and Crew, and takes Sales on his own", async () => {
      const p = await approvedProject(w, false);
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const insert = (m: Member) =>
        withTenant(w.requests, { companyId: w.companyA, userId: m.userId }, (c) =>
          c.query(
            "insert into agreement_return_file (company_id, agreement_id, purpose, media_type, bytes, byte_size, sha256) values (app_company_id(), $1, 'signature', 'application/pdf', $2, $3, $4)",
            [ag.id, pdf, pdf.length, createHash("sha256").update(pdf).digest("hex")],
          ),
        );
      await expect(insert(otherSales)).rejects.toMatchObject({ code: "42501" });
      await expect(insert(w.crewA)).rejects.toMatchObject({ code: "42501" });
      await expect(insert(w.estimatorA)).resolves.toBeDefined();
    });
  });

  describe("dated lines: the practice-copy gate, the notices and the paper language", () => {
    it("an English sale lists the unset values and the standing rule, requires the storm notice while the answer is unknown, and prints in English", async () => {
      const p = await approvedProject(w, false);
      await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const page = (await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`)).body.agreement;
      const codes = page.gate.reasons.map((r: { code: string }) => r.code);
      expect(page.gate.practice).toBe(true);
      expect(codes).toEqual(expect.arrayContaining(["city_license_not_set", "excise_license_not_set", "payment_schedule_not_set", "practice_mode_rule"]));
      expect(codes).not.toContain("legal_name_not_set");
      expect(codes).not.toContain("spanish_wording_not_lawyer_approved");
      expect(page.gate.reasons[0].wordKey).toMatch(/^app\.agreement-gate-/);
      expect(page.notices).toEqual({ kinds: ["door_to_door_notice", "storm_notice"], stormBecause: "unknown" });
      expect(page.salesLanguage).toBe("en");
      expect(page.paper.map((x: { language: string }) => x.language)).toEqual(["en", "en", "en", "en"]);
    });

    const setSpanish = async (projectId: string) => {
      const { rows } = await w.pool.query<{ revision: number }>("select revision from project where id = $1", [projectId]);
      const set = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/sales-language`, { salesLanguage: "es", note: "Synthetic: the customer speaks Spanish", revision: rows[0]!.revision });
      expect(set.status, JSON.stringify(set.body)).toBe(201);
    };
    const prepareBody = (p: { owner: { projectContactId: string } }) => ({ idempotencyKey: `spanish-${Math.random()}`, signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf" });

    it("a Spanish sale shows the lawyer-approval reason (a language set after the agreement was prepared)", async () => {
      const p = await approvedProject(w, false);
      await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await setSpanish(p.projectId);
      const page = (await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`)).body.agreement;
      expect(page.gate.reasons.map((r: { code: string }) => r.code)).toContain("spanish_wording_not_lawyer_approved");
      expect(page.salesLanguage).toBe("es");
      expect(page.paper.map((x: { ok: boolean; language: string }) => [x.ok, x.language])).toEqual([[true, "es"], [true, "es"], [true, "es"], [true, "es"]]);
    });

    it("W40/W59: until A33b, a Spanish sale's agreement is refused when preparing, previewing and sending, with a reason whose words are in both word files; an English sale is not", async () => {
      const p = await approvedProject(w, false);
      await setSpanish(p.projectId);
      const body = prepareBody(p);
      for (const path of [`/api/quote-versions/${p.versionId}/agreements`, `/api/quote-versions/${p.versionId}/agreements/preview`]) {
        const res = await w.request(w.ownerA, "POST", path, body);
        expect([res.status, res.body.error, res.body.wordKey, res.body.message], path).toEqual([409, "spanish_papers_not_built", "app.agreement-spanish-papers-not-built", "The Spanish papers are not built yet."]);
      }
      expect((await w.pool.query("select count(*)::int as n from agreement where project_id = $1", [p.projectId])).rows[0].n).toBe(0);
      // Sending: an agreement prepared while the sale was English, then the language changed to Spanish.
      const q = await approvedProject(w, false);
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await setSpanish(q.projectId);
      const sent = await w.request(w.ownerA, "POST", "/api/deliveries", {
        idempotencyKey: `spanish-send-${Math.random()}`, mode: "manual", purpose: "agreement", versionId: q.versionId, agreementId: ag.id,
        recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }],
      });
      expect([sent.status, sent.body.error]).toEqual([409, "spanish_papers_not_built"]);
      const words = ["en", "es"].map((l) => JSON.parse(readFileSync(`public/words/${l}.json`, "utf8")) as Record<string, string>);
      expect(words[0]!["app.agreement-spanish-papers-not-built"]).toBe("The Spanish papers are not built yet.");
      expect(words[1]!["app.agreement-spanish-papers-not-built"]).toMatch(/español/);
      // An English sale is unaffected.
      const e = await approvedProject(w, false);
      const ok = await w.request(w.ownerA, "POST", `/api/quote-versions/${e.versionId}/agreements`, prepareBody(e));
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    });
  });

  describe("dated lines: the cancellation (question 57, C2) and the override (question 53)", () => {
    async function executedAndAged(days: number) {
      const r = await readyToExecute(w);
      const ran = await execute(w, r.agreement, r.owner);
      expect(ran.status, JSON.stringify(ran.body)).toBe(200);
      if (days > 0) await backdateExecution(w, r.agreement.id, days);
      const page = (await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/agreement`)).body;
      return { r, revision: page.agreement.revision as number, page };
    }

    it("an unreadable postmark on a mailed cancellation is on time even after both windows; a readable one sent then is not", async () => {
      const late = await executedAndAged(10);
      const readable = await w.request(w.ownerA, "POST", `/api/agreements/${late.r.agreement.id}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        revision: late.revision,
      });
      expect(readable.status, JSON.stringify(readable.body)).toBe(200);
      expect(readable.body.agreement.cancellation.postmark).toBe("readable");
      expect(readable.body.agreement.cancellation.timeliness.map((t: { withinWindow: boolean }) => t.withinWindow)).toEqual([false, false]);

      const unreadable = await executedAndAged(10);
      const refused = await w.request(w.ownerA, "POST", `/api/agreements/${unreadable.r.agreement.id}/cancellation`, {
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "email",
        postmark: "unreadable",
        revision: unreadable.revision,
      });
      expect(refused.status).toBe(400);
      const ok = await w.request(w.ownerA, "POST", `/api/agreements/${unreadable.r.agreement.id}/cancellation`, {
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        postmark: "unreadable",
        note: "Synthetic: envelope smudged",
        revision: unreadable.revision,
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const c = ok.body.agreement.cancellation;
      expect(c.postmark).toBe("unreadable");
      expect(c.note).toBe("Synthetic: envelope smudged");
      const { rows: fact } = await w.pool.query("select cancellation_postmark_unreadable as u from agreement where id = $1", [unreadable.r.agreement.id]);
      expect(fact[0].u).toBe(true);
      // No sent time was given, so none is stored or shown: unknown is never the received time, and no canceled day is invented.
      const { rows: sent } = await w.pool.query("select cancellation_sent_at as s, cancellation_received_at as r from agreement where id = $1", [unreadable.r.agreement.id]);
      expect(sent[0].s).toBeNull();
      expect(sent[0].r).not.toBeNull();
      expect(c.customerSentAt).toBeNull();
      expect(c.receivedAt).not.toBeNull();
      expect(ok.body.agreement.refund.canceledDay).toBeNull();
      expect(ok.body.agreement.refund.receivedDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const { rows: other } = await w.pool.query("select cancellation_postmark_unreadable as u from agreement where id = $1", [late.r.agreement.id]);
      expect(other[0].u).toBe(false);
      expect(c.timeliness).toEqual([
        { window: "sd_signing", known: true, withinWindow: true, because: "postmark_unreadable", label: "pending counsel" },
        { window: "ftc", known: true, withinWindow: true, because: "postmark_unreadable", label: "pending counsel" },
      ]);
    });

    it("a mailed cancellation with a readable postmark needs its sent time; an unreadable one keeps a sent time when one is given", async () => {
      const e = await executedAndAged(0);
      const missing = await w.request(w.ownerA, "POST", `/api/agreements/${e.r.agreement.id}/cancellation`, {
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        revision: e.revision,
      });
      expect(missing.status).toBe(400);
      const given = new Date(Date.now() - 3600_000).toISOString();
      const ok = await w.request(w.ownerA, "POST", `/api/agreements/${e.r.agreement.id}/cancellation`, {
        customerSentAt: given,
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        postmark: "unreadable",
        revision: e.revision,
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.agreement.cancellation.customerSentAt).not.toBeNull();
      expect(ok.body.agreement.refund.canceledDay).not.toBeNull();
    });

    it("the refund line is the provisional tenth business day, and a storm job adds the storm target, which reads not set (no signed constant)", async () => {
      const e = await executedAndAged(0);
      const c = await w.request(w.ownerA, "POST", `/api/agreements/${e.r.agreement.id}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        revision: e.revision,
      });
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      const refund = c.body.agreement.refund;
      expect(refund.provisional).toBe(true);
      expect(refund.day).toMatchObject({ known: true, day: c.body.agreement.cancellation.refundDueBy.day });
      expect(refund.stormTarget).toEqual({ known: false, reason: expect.stringMatching(/^not set/) });
    });

    it("the override is not offered while the storm window (or the door-to-door window) is open, and release-hold refuses it", async () => {
      const e = await executedAndAged(0);
      const hold = e.page.agreement.hold;
      expect(hold.canOverride).toBe(false);
      expect(hold.reasons).toContain("windows_open");
      const r = await w.request(w.ownerA, "POST", `/api/agreements/${e.r.agreement.id}/release-hold`, { revision: e.revision, override: { reason: "Synthetic: too early" } });
      expect(r.status).toBe(409);
      expect(r.body.error).toBe("windows_open");
    });
  });
});
