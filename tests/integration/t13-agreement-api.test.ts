import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  type ApprovedProject,
  agreementOf,
  approvedProject,
  backdateExecution,
  erecordsConsent,
  execute,
  localDay,
  prepareAgreement,
  readyToExecute,
  recordSignature,
  seedContact,
  sendAgreementSms,
  setS49,
  sha256,
  signedPaper,
  uploadReturn,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, key, pdfText, syntheticFull } from "./quote-helpers";

// T13 agreements through the API (plan section 9), with synthetic settings so CLK-10 (price-hold days) is set and
// execution can accept the version. Owner/Admin prepares (and so approves), records signed returns and executes;
// Estimators read; Crew gets nothing; another company's ids answer 404.

describe.skipIf(!hasDatabase)("T13: agreements, signatures and execution through the API", () => {
  let w: World;
  let p: ApprovedProject;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13a") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    p = await approvedProject(w, false);
    // A15: Sales read an agreement only on a job they sold.
    await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, w.estimatorA.userId]);
  });
  afterAll(async () => w?.close());

  describe("prepare", () => {
    it("needs the S49 legal name and address (required_fields), and is Owner/Admin only", async () => {
      const body = { idempotencyKey: key("ag"), signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf" };
      const missing = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, body);
      expect(missing.status, JSON.stringify(missing.body)).toBe(409);
      expect(missing.body).toMatchObject({ error: "required_fields", fields: ["legalName", "legalAddress", "company_phone"] });
      for (const m of [w.estimatorA, w.crewA]) expect((await w.request(m, "POST", `/api/quote-versions/${p.versionId}/agreements`, body)).status).toBe(403);
      expect((await w.request(w.ownerB, "POST", `/api/quote-versions/${p.versionId}/agreements`, body)).status).toBe(404);
      // The page still reads: S49 lines "not set", the rules pack pending counsel, the order gate closed.
      const page = await agreementOf(w, p.projectId, w.estimatorA);
      expect(page.company).toMatchObject({ legalName: "not set", cityLicenseNo: "not set", exciseLicenseNo: "not set", companyPhone: "not set" });
      expect(page.company.notSet).toContain("companyPhone");
      expect(page.rulesPack).toMatchObject({ version: "0.1", counsel: "pending counsel", line: "Rules pack v0.1 - pending counsel" });
      expect(page.orderGate).toEqual({ allowed: false, releaseAt: "no executed agreement", reasons: ["no_executed_agreement"] });
      expect((await w.request(w.crewA, "GET", `/api/projects/${p.projectId}/agreement`)).status).toBe(403);
      expect((await w.request(w.ownerB, "GET", `/api/projects/${p.projectId}/agreement`)).status).toBe(404);
    });

    it("refuses a company time zone other than the pack's (time_zone_mismatch)", async () => {
      await setS49(w);
      await w.pool.query("update company set time_zone = 'America/Denver' where id = $1", [w.companyA]);
      try {
        const r = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, {
          idempotencyKey: key("ag"),
          signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }],
          paperOfRecord: "rooftec_pdf",
        });
        expect(r.status).toBe(409);
        expect(r.body.error).toBe("time_zone_mismatch");
      } finally {
        await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
      }
    });

    it("stores the contract and notice once, with their hashes; a replay returns it; a second live agreement is refused", async () => {
      const tenant = await seedContact(w, w.companyA, p.projectId, "Sam Tenant", "signer");
      const body = {
        idempotencyKey: key("ag"),
        signers: [
          { projectContactId: p.owner.projectContactId, relationship: "owner" },
          { projectContactId: tenant.projectContactId, relationship: "tenant" },
        ],
        paperOfRecord: "rooftec_pdf",
        ownerCheck: null,
      };
      const preview = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements/preview`, body);
      expect(preview.status, JSON.stringify(preview.body)).toBe(200);
      expect(preview.body.warnings).toEqual(["non_owner_signer", "owner_check_missing"]);
      const made = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, body);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const a = made.body.agreement;
      expect(a).toMatchObject({ state: "approved", shown: "approved", versionNumber: 1, paperOfRecord: "rooftec_pdf", warnings: ["non_owner_signer", "owner_check_missing"] });
      expect(a.rulesPack).toMatchObject({ version: "0.1", counsel: "pending counsel", current: true });
      expect(a.signers.map((s: { name: string; relationship: string }) => `${s.name}:${s.relationship}`)).toEqual([`${p.owner.name}:owner`, "Sam Tenant:tenant"]);
      // The stored bytes are the bound hashes; the contract prints pending counsel on every term and "not set" for the licences.
      for (const kind of ["contract", "notice"] as const) {
        const pdf = await w.fetchBytes(w.ownerA, `/api/agreements/${a.id}/documents/${kind}.pdf`);
        expect(pdf.status).toBe(200);
        expect(sha256(pdf.bytes)).toBe(a.hashes[kind]);
        expect(pdf.headers.get("x-rooftec-document-sha256")).toBe(a.hashes[kind]);
        expect(pdf.headers.get("cache-control")).toBe("private, no-store");
      }
      const contract = (await w.fetchBytes(w.estimatorA, `/api/agreements/${a.id}/documents/contract.pdf`)).bytes;
      const text = pdfText(contract).join(" ");
      // A33b2: the contract prints from the agreement template: "not set" for the licences and the payment schedule, the pending mark on every section.
      expect(text).toContain("City contractor license: not set");
      expect(text).toContain("Price valid until:");
      expect(text).toContain("Payment schedule: not set");
      expect(text).toContain("(pending counsel)");
      expect(text).not.toMatch(/\$0\.00/);
      expect((await w.fetchBytes(w.crewA, `/api/agreements/${a.id}/documents/contract.pdf`)).status).toBe(403);
      const replay = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, body);
      expect(replay.status).toBe(200);
      expect(replay.body.agreement.id).toBe(a.id);
      const reused = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, { ...body, paperOfRecord: "other_paper" });
      expect(reused.body.error).toBe("key_reused");
      const second = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, { ...body, idempotencyKey: key("ag") });
      expect(second.status).toBe(409);
      expect(second.body.error).toBe("agreement_exists");
      // Void it, so the rest of this file starts fresh.
      const voided = await w.request(w.ownerA, "POST", `/api/agreements/${a.id}/void`, { reason: "Synthetic: prepared again", revision: a.revision });
      expect(voided.status, JSON.stringify(voided.body)).toBe(200);
      expect(voided.body.agreement.state).toBe("voided");
    });
  });

  describe("signatures", () => {
    it("refuses document_mismatch, not_delivered and a wrong upload hash; counts a manual signature once", async () => {
      const a = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const bytes = signedPaper();
      const wrong = await uploadReturn(w, a.id, bytes, "signature", { "x-rooftec-sha256": sha256("something else") });
      expect(wrong.status).toBe(400);
      expect(wrong.body.error).toBe("hash_mismatch");
      const up = await uploadReturn(w, a.id, bytes);
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      expect((await uploadReturn(w, a.id, bytes)).status).toBe(200); // idempotent by hash
      const sign = (over: Record<string, unknown> = {}) =>
        w.request(w.ownerA, "POST", `/api/agreements/${a.id}/signatures`, {
          idempotencyKey: key("sig"),
          projectContactId: p.owner.projectContactId,
          method: "pdf_returned",
          returnedFileId: up.body.file.id,
          signedAtStated: new Date().toISOString(),
          contractSha256: a.hashes.contract,
          noticeSha256: a.hashes.notice,
          ...over,
        });
      expect((await sign({ contractSha256: "f".repeat(64) })).body.error).toBe("document_mismatch");
      const undelivered = await sign();
      expect(undelivered.status).toBe(409);
      expect(undelivered.body.error).toBe("acknowledge_required"); // legal 1 part 3: a warning, acknowledged elsewhere (legal-ack-part3)
      await erecordsConsent(w, p.owner, p.projectId, "sms");
      await sendAgreementSms(w, { versionId: p.versionId, agreementId: a.id, contact: p.owner, linkExpiresOn: await localDay(w, 5) });
      const k = key("sig");
      const signedAt = new Date().toISOString();
      const ok = await sign({ idempotencyKey: k, signedAtStated: signedAt });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.agreement.shown).toBe("partially_signed");
      expect(ok.body.agreement.signatures).toEqual([expect.objectContaining({ mode: "manual", counts: true, method: "pdf_returned" })]);
      expect((await sign({ idempotencyKey: k, signedAtStated: signedAt })).status).toBe(200); // a replay counts once
      expect((await sign({ idempotencyKey: k })).body.error).toBe("key_reused");
      expect((await sign()).body.error).toBe("already_signed");
      const { rows } = await w.pool.query("select count(*)::int as n from agreement_signature where agreement_id = $1", [a.id]);
      expect(rows[0].n).toBe(1);
      await w.request(w.ownerA, "POST", `/api/agreements/${a.id}/void`, { reason: "Synthetic: done with signatures", revision: ok.body.agreement.revision });
      // After the void, a signature is late.
      const late = await sign({ projectContactId: p.owner.projectContactId });
      expect(late.status).toBe(409);
      expect(late.body.error).toBe("late_signature");
    });
  });

  describe("a signature after a newer version", () => {
    it("is late once the agreement's version has a successor (v2)", async () => {
      const q = await approvedProject(w, false);
      const a = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      await sendAgreementSms(w, { versionId: q.versionId, agreementId: a.id, contact: q.owner, linkExpiresOn: await localDay(w, 5) });
      const v2 = await w.request(w.ownerA, "POST", `/api/projects/${q.projectId}/quote-versions`, {
        idempotencyKey: key("v2"),
        pricing: { mode: "direct-rate", basis: "cash" },
        expectedHeadVersionId: q.versionId,
      });
      expect(v2.status, JSON.stringify(v2.body)).toBe(201);
      const late = await recordSignature(w, a, q.owner);
      expect(late.status).toBe(409);
      expect(late.body.error).toBe("late_signature");
      const page = await agreementOf(w, q.projectId);
      expect(page.agreement.shown).toBe("superseded");
    });
  });

  describe("execution", () => {
    it("is one transaction: the version accepted through quote_acceptance, executed_at the database time, SD exactly 72 h, FTC from the local day", async () => {
      const r = await readyToExecute(w);
      // Before execution the hold has no executed agreement and the clocks have not started.
      expect(r.agreement.clocks).toEqual({ started: false, note: "Windows start when the agreement is executed" });
      expect(r.agreement.executeCheck).toEqual({ ok: true });
      const ran = await execute(w, r.agreement, r.owner);
      expect(ran.status, JSON.stringify(ran.body)).toBe(200);
      const a = ran.body.agreement;
      expect(a.state).toBe("executed");
      expect(a.version.state).toBe("accepted");
      const { rows: ev } = await w.pool.query(
        "select e.kind, e.capability_mode, e.detail from evidence e join estimate_version v on v.accepted_evidence_id = e.id where v.id = $1",
        [r.versionId],
      );
      expect(ev[0]).toMatchObject({ kind: "quote_acceptance", capability_mode: "manual", detail: { method: "agreement_executed", agreementId: a.id, contractSha256: a.hashes.contract } });
      const { rows: k } = await w.pool.query(
        `select k.kind, k.starts_at = a.executed_at as from_execution, k.due_at - k.starts_at as span, k.start_local_day = (a.executed_at at time zone 'America/Chicago')::date as local_day,
                k.due_at = local_midnight_after(k.due_local_day, 'America/Chicago') as midnight, k.unknown_reason, a.executed_xact = k.created_xact as same_xact,
                a.executed_at = (select created_at from agreement_document d where d.agreement_id = a.id and d.kind = 'execution_record') as one_time
           from deadline_clock k join agreement a on a.id = k.agreement_id where a.id = $1 order by k.kind`,
        [a.id],
      );
      const by = Object.fromEntries(k.map((x) => [x.kind, x]));
      expect(by.sd_signing).toMatchObject({ from_execution: true, local_day: true, same_xact: true, one_time: true });
      expect(by.sd_signing.span).toMatchObject({ days: 3 });
      expect(by.ftc).toMatchObject({ from_execution: true, local_day: true, midnight: true, same_xact: true });
      expect(by.hold).toMatchObject({ unknown_reason: "mail grace is not set (CLK-6)" });
      // Invariant 9: the executed copy was queued in the executing transaction.
      const { rows: copies } = await w.pool.query(
        "select d.status, d.created_xact = a.executed_xact as same from delivery d join agreement a on a.id = d.agreement_id where d.agreement_id = $1 and d.purpose = 'executed_copy'",
        [a.id],
      );
      expect(copies).toEqual([{ status: "queued", same: true }]);
      const record = await w.fetchBytes(w.ownerA, `/api/agreements/${a.id}/documents/execution_record.pdf`);
      expect(record.status).toBe(200);
      const text = pdfText(record.bytes).join(" ");
      expect(text).toContain("Order hold release: unknown - mail grace is not set (CLK-6) - pending counsel");
      expect(text).not.toMatch(/GMT|UTC/);
      expect(a.hold).toMatchObject({ status: "held", reasons: expect.arrayContaining(["windows_open"]), canOverride: true });
      const replay = await execute(w, { id: a.id, revision: a.revision }, r.owner);
      expect(replay.status).toBe(409);
      expect(replay.body.error).toBe("already_executed");
    });

    it("with the real constants (CLK-10 unset) execute answers 409 validity_unknown", async () => {
      const real = await createWorld();
      try {
        await setS49(real);
        const q = await approvedProject(real, true);
        const ag = await prepareAgreement(real, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
        await erecordsConsent(real, q.owner, q.projectId, "sms");
        await sendAgreementSms(real, { versionId: q.versionId, agreementId: ag.id, contact: q.owner, linkExpiresOn: await localDay(real, 3) });
        const sig = await recordSignature(real, ag, q.owner);
        expect(sig.status, JSON.stringify(sig.body)).toBe(201);
        expect(sig.body.agreement.executeCheck).toEqual({ ok: false, codes: ["validity_unknown"] });
        const r = await execute(real, sig.body.agreement, q.owner);
        expect(r.status).toBe(409);
        expect(r.body.error).toBe("validity_unknown");
      } finally {
        await real.close();
      }
    });
  });

  describe("decline and cancellation", () => {
    it("a decline voids the version's live agreement in the same transaction", async () => {
      const q = await approvedProject(w, false);
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      const v = await w.request(w.ownerA, "GET", `/api/quote-versions/${q.versionId}`);
      expect((await w.request(w.estimatorA, "POST", `/api/quote-versions/${q.versionId}/decline`, { reason: "x", revision: v.body.version.revision })).status).toBe(403);
      const d = await w.request(w.ownerA, "POST", `/api/quote-versions/${q.versionId}/decline`, { reason: "Synthetic: the customer went with another roofer", revision: v.body.version.revision });
      expect(d.status, JSON.stringify(d.body)).toBe(200);
      expect(d.body.version.state).toBe("declined");
      const page = await agreementOf(w, q.projectId);
      expect(page.history).toEqual([{ id: ag.id, state: "voided", versionNumber: 1 }]);
      expect(page.agreement.voided.reason).toMatch(/^The customer declined quote version 1: /);
    });

    it("a day-2 cancellation gives refund_due_by on the CLK-4 calendar, blocks orders for good, and is executed-only", async () => {
      const r = await readyToExecute(w);
      const early = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        revision: r.agreement.revision,
      });
      expect(early.body.error).toBe("not_executed");
      const ran = await execute(w, r.agreement, r.owner);
      expect(ran.status, JSON.stringify(ran.body)).toBe(200);
      // Received "Tuesday 2027-06-01" is in the future here, so the stated times are today's: refund_due_by follows refundDueDay().
      const c = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        note: "Synthetic: signed notice copy 2 arrived by mail",
        revision: ran.body.agreement.revision,
      });
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      const a = c.body.agreement;
      expect(a.state).toBe("cancelled");
      expect(a.cancellation).toMatchObject({ refundLabel: "pending counsel", restocking: "amount not set - pending counsel", orders: "Orders permanently blocked" });
      expect(a.cancellation.refundDueBy.known).toBe(true);
      expect(a.cancellation.timeliness.map((t: { withinWindow: boolean }) => t.withinWindow)).toEqual([true, true]);
      const { rows } = await w.pool.query(
        "select to_char(k.due_local_day, 'YYYY-MM-DD') as due, to_char(a.refund_due_by, 'YYYY-MM-DD') as by, k.created_xact = a.cancelled_xact as same from deadline_clock k join agreement a on a.id = k.agreement_id where a.id = $1 and k.kind = 'refund'",
        [a.id],
      );
      expect(rows[0]).toEqual({ due: a.cancellation.refundDueBy.day, by: a.cancellation.refundDueBy.day, same: true });
      expect((await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/order-gate`)).body).toMatchObject({ allowed: false, reasons: ["cancelled"] });
      const release = await w.request(w.ownerA, "POST", `/api/agreements/${a.id}/release-hold`, { revision: a.revision, override: { reason: "Synthetic" } });
      expect(release.body.error).toBe("cancelled");
    });

    it("S31-R1 through the route, in the past: a day-2 cancellation received the Tuesday after a Monday holiday gives refund_due_by 10 business days on", async () => {
      // S31-R1's own days (received Tue 2027-06-01, the day after Memorial Day) are in the future, and a stated time
      // cannot be. Its analogue in the pack's 2026 table has the same shape: executed Friday 2026-09-04 (backdated, test
      // database only), Labor Day Monday 2026-09-07, received Tuesday 2026-09-08 (FTC business day 2). Ten business days
      // on the CLK-4 calendar (Saturdays count; Sunday 09-13 is skipped; no holiday until 10-12) end Saturday 2026-09-19.
      await setS49(w);
      const r = await readyToExecute(w);
      const ran = await execute(w, r.agreement, r.owner);
      expect(ran.status, JSON.stringify(ran.body)).toBe(200);
      const today = await localDay(w);
      await backdateExecution(w, r.agreement.id, Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse("2026-09-04T12:00:00Z")) / 86_400_000));
      const page = await agreementOf(w, r.projectId);
      const c = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/cancellation`, {
        customerSentAt: "2026-09-07T09:00:00-05:00",
        receivedAt: "2026-09-08T10:00:00-05:00",
        method: "mail",
        revision: page.agreement.revision,
      });
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      expect(c.body.agreement.cancellation.refundDueBy).toMatchObject({ known: true, day: "2026-09-19" });
      const { rows } = await w.pool.query(
        `select to_char(k.start_local_day, 'YYYY-MM-DD') as start, to_char(k.due_local_day, 'YYYY-MM-DD') as due, to_char(a.refund_due_by, 'YYYY-MM-DD') as by, k.rule
           from deadline_clock k join agreement a on a.id = k.agreement_id where a.id = $1 and k.kind = 'refund'`,
        [r.agreement.id],
      );
      const business = (day: string, n: number) => ({ day: `2026-09-${day}`, kind: "business", n: String(n) });
      expect(rows[0]).toEqual({
        start: "2026-09-08",
        due: "2026-09-19",
        by: "2026-09-19",
        rule: {
          clock: "CLK-8",
          businessDays: "10",
          calendar: expect.any(String),
          days: [business("09", 1), business("10", 2), business("11", 3), business("12", 4), { day: "2026-09-13", kind: "sunday", n: null },
            business("14", 5), business("15", 6), business("16", 7), business("17", 8), business("18", 9), business("19", 10)],
        },
      });
    });
  });

  describe("other companies and roles", () => {
    it("answers 404 to company B for every agreement, delivery and link route with a valid body, and 403 to Crew and Estimators for writes", async () => {
      // A live agreement with everything a route can name: a sent delivery with its link, a returned file and a signature.
      const r = await readyToExecute(w);
      const a = r.agreement;
      const ids = (
        await w.pool.query<{ delivery: string; link: string; file: string; signature: string; revision: number }>(
          `select d.id as delivery, d.link_id as link, g.returned_file_id as file, g.id as signature, d.revision
             from delivery d join agreement_signature g on g.agreement_id = d.agreement_id where d.agreement_id = $1 and d.link_id is not null`,
          [a.id],
        )
      ).rows[0]!;
      const v = (await w.request(w.ownerA, "GET", `/api/quote-versions/${r.versionId}`)).body.version;
      const now = new Date(Date.now() - 60_000).toISOString();
      const routes: Array<[string, string, Record<string, unknown> | undefined]> = [
        ["GET", `/api/projects/${r.projectId}/agreement`, undefined],
        ["GET", `/api/agreements/${a.id}/documents/contract.pdf`, undefined],
        ["GET", `/api/agreements/${a.id}/returns/${ids.file}`, undefined],
        ["GET", `/api/projects/${r.projectId}/order-gate`, undefined],
        ["GET", `/api/projects/${r.projectId}/deliveries`, undefined],
        ["POST", `/api/quote-versions/${r.versionId}/agreements/preview`, { signers: [{ projectContactId: r.owner.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf" }],
        ["POST", `/api/agreements/${a.id}/void`, { reason: "Synthetic", revision: a.revision }],
        ["POST", `/api/agreements/${a.id}/oral-notice`, { givenAt: now, givenBy: w.ownerB.userId, revision: a.revision }],
        [
          "POST",
          `/api/agreements/${a.id}/signatures`,
          {
            idempotencyKey: key("x"),
            projectContactId: r.owner.projectContactId,
            method: "pdf_returned",
            returnedFileId: ids.file,
            signedAtStated: now,
            noticeAcknowledgedAt: now,
            contractSha256: a.hashes.contract,
            noticeSha256: a.hashes.notice,
          },
        ],
        ["POST", `/api/agreements/${a.id}/signatures/${ids.signature}/acknowledgment`, { acknowledgedAt: now }],
        ["POST", `/api/contacts/${r.owner.contactId}/erecords-consent`, { idempotencyKey: key("consent"), projectId: r.projectId, channel: "sms", consentedAt: now, method: "in_writing" }],
        ["POST", `/api/agreements/${a.id}/execute`, { idempotencyKey: key("x"), revision: a.revision, executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }] }],
        ["POST", `/api/agreements/${a.id}/release-hold`, { revision: a.revision }],
        ["POST", `/api/agreements/${a.id}/cancellation`, { customerSentAt: now, receivedAt: now, method: "mail", revision: a.revision }],
        ["POST", `/api/quote-versions/${r.versionId}/decline`, { reason: "Synthetic", revision: v.revision }],
        [
          "POST",
          "/api/deliveries",
          {
            idempotencyKey: key("x"),
            mode: "manual",
            purpose: "agreement",
            versionId: r.versionId,
            agreementId: a.id,
            recipients: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }],
          },
        ],
        ["POST", `/api/deliveries/${ids.delivery}/approve`, {}],
        ["POST", `/api/deliveries/${ids.delivery}/handoff`, {}],
        ["POST", `/api/deliveries/${ids.delivery}/outcome`, { outcome: "sent", sentAt: now, revision: ids.revision }],
        ["POST", `/api/links/${ids.link}/revoke`, { reason: "Synthetic" }],
      ];
      for (const [method, path, body] of routes) {
        const b = await w.request(w.ownerB, method, path, body);
        expect(b.status, `${method} ${path}: ${JSON.stringify(b.body)}`).toBe(404);
        if (method === "POST") {
          expect((await w.request(w.crewA, method, path, body)).status, path).toBe(403);
          // Queuing a delivery of an approved agreement is the hand-over Sales may do since A14; a14-roles.test.ts covers it.
          if (path !== "/api/deliveries") expect((await w.request(w.estimatorA, method, path, body)).status, path).toBe(403);
        }
      }
      // The returned-file upload too (raw bytes, its hash in the header).
      const paper = signedPaper();
      expect((await w.send(w.ownerB, "POST", `/api/agreements/${a.id}/returns?purpose=signature`, paper, { "content-type": "application/pdf", "x-rooftec-sha256": sha256(paper) })).status).toBe(404);
      // Nothing moved: the agreement, its delivery and its link are as they were.
      expect((await w.pool.query("select state, revision from agreement where id = $1", [a.id])).rows[0]).toEqual({ state: "approved", revision: a.revision });
      expect((await w.pool.query("select status, revision from delivery where id = $1", [ids.delivery])).rows[0]).toEqual({ status: "sent", revision: ids.revision });
      expect((await w.pool.query("select revoked_at from signed_link where id = $1", [ids.link])).rows[0].revoked_at).toBeNull();
      expect((await w.pool.query("select count(*)::int as n from agreement_return_file where agreement_id = $1", [a.id])).rows[0].n).toBe(1);
      // The oral notice needs an active member of this company as its giver (an agreement with no oral notice yet).
      const q = await approvedProject(w, false);
      const open = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      const crossGiver = await w.request(w.ownerA, "POST", `/api/agreements/${open.id}/oral-notice`, { givenAt: now, givenBy: w.ownerB.userId, revision: open.revision });
      expect(crossGiver.status, JSON.stringify(crossGiver.body)).toBe(400);
      expect(crossGiver.body.message).toBe("givenBy is an active member of the company.");
    });
  });
});
