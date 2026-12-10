import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, backdateExecution, execute, prepareAgreement, readyToExecute, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, keysOf, type Member, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// A33a (docs/changes/2026-12-10-A33a.md): the agreement rules the tab reads, through the API. Synthetic data only.

describe.skipIf(!hasDatabase)("A33a: the agreement rules", () => {
  let w: World;
  let jaran: Member;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a33a") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@a33a.test");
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
      expect([...keysOf(read.body)].filter((k) => AMOUNT_KEY.test(k))).toEqual([]);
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

    it("a Spanish sale shows the lawyer-approval reason and prepares its papers in Spanish, never English", async () => {
      const p = await approvedProject(w, false);
      const { rows } = await w.pool.query<{ revision: number }>("select revision from project where id = $1", [p.projectId]);
      const set = await w.request(w.ownerA, "POST", `/api/projects/${p.projectId}/sales-language`, { salesLanguage: "es", note: "Synthetic: the customer speaks Spanish", revision: rows[0]!.revision });
      expect(set.status, JSON.stringify(set.body)).toBe(201);
      await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const page = (await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`)).body.agreement;
      expect(page.gate.reasons.map((r: { code: string }) => r.code)).toContain("spanish_wording_not_lawyer_approved");
      expect(page.salesLanguage).toBe("es");
      expect(page.paper.map((x: { ok: boolean; language: string }) => [x.ok, x.language])).toEqual([[true, "es"], [true, "es"], [true, "es"], [true, "es"]]);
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
      expect(c.note).toMatch(/^Postmark unreadable: honored as on time\. Synthetic: envelope smudged$/);
      expect(c.timeliness).toEqual([
        { window: "sd_signing", known: true, withinWindow: true, because: "postmark_unreadable", label: "pending counsel" },
        { window: "ftc", known: true, withinWindow: true, because: "postmark_unreadable", label: "pending counsel" },
      ]);
    });

    it("the refund line is the provisional tenth business day, and a storm job adds the earlier target (canceled day plus ten days)", async () => {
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
      expect(refund.stormTarget.known).toBe(true);
      expect(refund.stormTarget.day < refund.day.day).toBe(true);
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
