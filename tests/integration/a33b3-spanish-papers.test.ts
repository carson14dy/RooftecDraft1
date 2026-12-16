import { readFileSync } from "node:fs";

import { DOCUMENT_WORDING_MANIFEST } from "@rooftec/domain/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, erecordsConsent, execute, localDay, oralNotice, prepareAgreement, publicLink, queue, readyToExecute, recordSignature, seedContact, sendAgreementSms, setS49, uploadReturn } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, postSchedule } from "./payment-api-helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// A33b3 (docs/changes/2026-12-13-A33b3.md): a Spanish sale prepares its agreement and both notices in Spanish, as practice copies; only
// prepare and preview open. Execution and every send are refused for a Spanish paper (the stored wording record) and for any paper once
// the job's sales language is Spanish. Synthetic data only.

const REFUSAL = { error: "spanish_wording_not_lawyer_approved", wordKey: "app.agreement-gate-spanish-wording-not-lawyer-approved", message: "A lawyer has not approved the Spanish wording yet." };

describe.skipIf(!hasDatabase)("A33b3: the Spanish agreement papers", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a33b3") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  const setLanguage = async (projectId: string, language: "es" | "en") => {
    const { rows } = await w.pool.query<{ revision: number }>("select revision from project where id = $1", [projectId]);
    const set = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/sales-language`, { salesLanguage: language, note: "Synthetic: the customer's language", revision: rows[0]!.revision });
    expect(set.status, JSON.stringify(set.body)).toBe(201);
  };
  const spanishJob = async () => {
    const p = await approvedProject(w, false);
    await setLanguage(p.projectId, "es");
    return p;
  };
  const body = (p: { owner: { projectContactId: string } }) => ({ idempotencyKey: `es-${Math.random()}`, signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf" });
  const docs = async (agreementId: string) =>
    (await w.pool.query<{ kind: string; schema: string; wording_record: any[]; document_json: string; pdf: Buffer }>("select kind, schema, wording_record, document_json, pdf from agreement_document where agreement_id = $1 order by kind", [agreementId])).rows;
  /** A row no route can make (a delivery or link on a Spanish paper), written with the triggers set aside: a test-only tool (replica role). */
  const rawWrite = async <T extends Record<string, unknown>>(sql: string, params: unknown[]): Promise<T[]> => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      const { rows } = await c.query<T>(sql, params);
      await c.query("commit");
      return rows;
    } catch (error) {
      await c.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
  };
  const pageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type \/Page /g) ?? []).length;
  const expectRefused = (res: { status: number; body: any }, label: string) =>
    expect([res.status, res.body.error, res.body.wordKey, res.body.message], `${label}: ${JSON.stringify(res.body)}`).toEqual([409, REFUSAL.error, REFUSAL.wordKey, REFUSAL.message]);
  const deliver = (p: { versionId: string }, agreementId: string, recipient: Record<string, unknown>, purpose = "agreement") =>
    w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: `es-send-${Math.random()}`, mode: "manual", purpose, versionId: p.versionId, agreementId, recipients: [recipient] });

  it("the refusal's words are in both word files", () => {
    const [en, es] = ["en", "es"].map((l) => JSON.parse(readFileSync(`public/words/${l}.json`, "utf8")) as Record<string, string>);
    expect(en![REFUSAL.wordKey]).toBe(REFUSAL.message);
    expect(es![REFUSAL.wordKey]).toMatch(/abogado/);
  });

  it("preview and prepare print the Spanish papers: the wording record says es, the PDFs are Spanish and the notices are 6 pages", async () => {
    const p = await spanishJob();
    const preview = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements/preview`, body(p));
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.contract.lines.map((l: { text: string }) => l.text).join("\n")).toContain("Contrato de techado");
    expect(preview.body.unprintable).toEqual([]);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const rows = await docs(ag.id);
    for (const row of rows.filter((r) => r.kind !== "execution_record")) {
      expect(row.wording_record.length).toBeGreaterThan(0);
      for (const r of row.wording_record) {
        const m = DOCUMENT_WORDING_MANIFEST.find((x) => x.kind === r.kind && x.language === "es")!;
        expect(r, row.kind).toEqual({ kind: m.kind, docId: m.docId, language: "es", version: m.version, fingerprint: m.fingerprint });
      }
    }
    const notice = rows.find((r) => r.kind === "notice")!;
    const contract = rows.find((r) => r.kind === "contract")!;
    expect([notice.schema, contract.schema]).toEqual(["rooftec.cancellation-notice/2", "rooftec.contract/2"]);
    expect(pageCount(notice.pdf)).toBe(6);
    expect(contract.document_json).toContain("Contrato de techado");
    expect(notice.document_json).toContain("AVISO DE CANCELACIÓN");
    expect(notice.pdf.toString("latin1")).toContain("P\\341gina 1 de 6");
    expect(contract.pdf.toString("latin1")).toContain("/Title (Contrato ");
    // The screen still says why it is a practice copy.
    const page = (await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`)).body.agreement;
    expect(page.gate.reasons.map((r: { code: string }) => r.code)).toContain("spanish_wording_not_lawyer_approved");
  });

  describe("every route that acts on a Spanish agreement", () => {
    it("in-person hand-over, a link send and a reminder are refused, before anything is written", async () => {
      const p = await spanishJob();
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await erecordsConsent(w, p.owner, p.projectId, "sms");
      expectRefused(await deliver(p, ag.id, { projectContactId: p.owner.projectContactId, channel: "in_person" }), "in person");
      const sms = { projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId };
      expectRefused(await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: `es-sms-${Math.random()}`, mode: "manual", purpose: "agreement", versionId: p.versionId, agreementId: ag.id, recipients: [sms], linkExpiresOn: await localDay(w, 7) }), "sms link");
      expectRefused(await deliver(p, ag.id, { projectContactId: p.owner.projectContactId, channel: "in_person" }, "reminder"), "reminder");
      // No delivery and so no signed link exists, which is why the link's sign cannot be reached for a Spanish paper.
      expect((await w.pool.query("select count(*)::int as n from delivery where agreement_id = $1", [ag.id])).rows[0].n).toBe(0);
      expect((await w.pool.query("select count(*)::int as n from signed_link where agreement_id = $1", [ag.id])).rows[0].n).toBe(0);
    });

    it("a signed return on a paper never delivered warns first (acknowledge_required, legal 1 part 3)", async () => {
      const p = await spanishJob();
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      expect((await uploadReturn(w, ag.id)).status).toBe(201); // the file upload itself is open; recording the signature is what needs a delivery
      const sig = await recordSignature(w, ag, p.owner);
      expect([sig.status, sig.body.error]).toEqual([409, "acknowledge_required"]);
      expect(sig.body.warnings[0].key).toBe("legal.signature.not_delivered");
    });

    it("the order gate stays closed: there is no executed agreement", async () => {
      const p = await spanishJob();
      await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const gate = await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/order-gate`);
      expect(gate.body).toMatchObject({ allowed: false, reasons: ["no_executed_agreement"] });
    });

    it("execute on an unsigned Spanish paper says what to add (a signed return), and nothing moves", async () => {
      const p = await spanishJob();
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const ran = await execute(w, ag, p.owner);
      expect([ran.status, ran.body.error], JSON.stringify(ran.body)).toEqual([409, "signature_missing"]);
      const { rows } = await w.pool.query("select state from agreement where id = $1", [ag.id]);
      expect(rows[0].state).toBe("approved");
    });

    it("a job switched to English after prepare still cannot send or execute its Spanish paper", async () => {
      const p = await spanishJob();
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await setLanguage(p.projectId, "en");
      expectRefused(await deliver(p, ag.id, { projectContactId: p.owner.projectContactId, channel: "in_person" }), "send after switch");
      expect((await execute(w, ag, p.owner)).body.error, "execute after switch: the English paper's signer return is missing").toBe("signature_missing");
      // A new prepare after the switch is English (void the Spanish one first): the paper follows the sale's language at prepare time.
      const read = await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`);
      const voided = await w.request(w.ownerA, "POST", `/api/agreements/${ag.id}/void`, { reason: "Synthetic: switch to English", revision: read.body.agreement.revision });
      expect(voided.status, JSON.stringify(voided.body)).toBe(200);
      const again = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      expect((await docs(again.id)).find((r) => r.kind === "notice")!.wording_record.every((r: { language: string }) => r.language === "en")).toBe(true);
    });

    it("an English paper is held once the job is switched to Spanish: send and execute are refused, nothing is written, and a new Spanish paper is held too", async () => {
      const r = await readyToExecute(w);
      const count = async (table: string, agreementId: string) => (await w.pool.query(`select count(*)::int as n from ${table} where agreement_id = $1`, [agreementId])).rows[0].n as number;
      const [deliveriesBefore, linksBefore] = [await count("delivery", r.agreement.id), await count("signed_link", r.agreement.id)];
      await setLanguage(r.projectId, "es");
      // Legal 1: the lawyer-approval reason is a warning at execute; it asks, and nothing is written until it is acknowledged (legal-ack-gates.test.ts executes after it).
      const asked = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/execute`, {
        idempotencyKey: `es-exec-${Math.random()}`,
        revision: r.agreement.revision,
        executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }],
      });
      expect([asked.status, asked.body.error, asked.body.warnings.map((x: { key: string }) => x.key)], JSON.stringify(asked.body)).toEqual([409, "acknowledge_required", ["legal.spanish_wording_not_lawyer_approved"]]);
      const state = await w.pool.query("select state, execution_key from agreement where id = $1", [r.agreement.id]);
      expect([state.rows[0].state, state.rows[0].execution_key]).toEqual(["approved", null]);
      expect([await count("delivery", r.agreement.id), await count("signed_link", r.agreement.id)]).toEqual([deliveriesBefore, linksBefore]);
      // A second job: English paper prepared, job switched, send refused with no delivery or link written.
      const q = await approvedProject(w, false);
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await setLanguage(q.projectId, "es");
      expectRefused(await deliver(q, ag.id, { projectContactId: q.owner.projectContactId, channel: "in_person" }), "send English paper on a Spanish job");
      expectRefused(await deliver(q, ag.id, { projectContactId: q.owner.projectContactId, channel: "in_person" }, "reminder"), "reminder");
      expect((await w.pool.query("select count(*)::int as n from delivery where agreement_id = $1", [ag.id])).rows[0].n).toBe(0);
      expect((await w.pool.query("select count(*)::int as n from signed_link where agreement_id = $1", [ag.id])).rows[0].n).toBe(0);
      // Preparing a new version in Spanish (void the English one first) gives a Spanish paper, which is still held.
      const read = await w.request(w.ownerA, "GET", `/api/projects/${q.projectId}/agreement`);
      const voided = await w.request(w.ownerA, "POST", `/api/agreements/${ag.id}/void`, { reason: "Synthetic: the sale is Spanish", revision: read.body.agreement.revision });
      expect(voided.status, JSON.stringify(voided.body)).toBe(200);
      const again = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      expect((await docs(again.id)).find((x) => x.kind === "notice")!.wording_record.every((x: { language: string }) => x.language === "es")).toBe(true);
      expectRefused(await deliver(q, again.id, { projectContactId: q.owner.projectContactId, channel: "in_person" }), "send the new Spanish paper");
      void [seedContact, sendAgreementSms, oralNotice];
    });

    it("a delivery queued while the paper and the sale were English is refused at hand-over and at approve once the job is switched to Spanish", async () => {
      const q = await approvedProject(w, false);
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const [inPerson] = await queue(w, { purpose: "agreement", versionId: q.versionId, agreementId: ag.id, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] });
      const [sms] = await queue(w, {
        purpose: "agreement",
        versionId: q.versionId,
        agreementId: ag.id,
        recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }],
        linkExpiresOn: await localDay(w, 7),
      });
      const [reminder] = await queue(w, { purpose: "reminder", versionId: q.versionId, agreementId: ag.id, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] });
      expect([inPerson!.status, sms!.status, reminder!.status]).toEqual(["queued", "queued", "draft"]);
      await setLanguage(q.projectId, "es");
      const state = async () => (await w.pool.query("select id, status, link_id from delivery where agreement_id = $1 order by id", [ag.id])).rows;
      const before = await state();
      expectRefused(await w.request(w.ownerA, "POST", `/api/deliveries/${inPerson!.id}/handoff`, {}), "in-person hand-over");
      expectRefused(await w.request(w.ownerA, "POST", `/api/deliveries/${sms!.id}/handoff`, {}), "sms hand-over");
      expectRefused(await w.request(w.ownerA, "POST", `/api/deliveries/${reminder!.id}/approve`, {}), "reminder approve");
      expect(await state()).toEqual(before);
      expect((await w.pool.query("select count(*)::int as n from signed_link where agreement_id = $1", [ag.id])).rows[0].n).toBe(0);
    });

    it("a Spanish paper's executed copy is refused at hand-over (the paper is Spanish), even when the job is English again", async () => {
      const q = await spanishJob();
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      const rows = await rawWrite<{ id: string }>(
        `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, recipient_snapshot, files, status, idempotency_key, request_sha256, created_by, approved_by, approved_at, created_xact)
         select company_id, project_id, version_id, id, 'executed_copy', 'in_person', 'manual', $2, '-', $4::jsonb, 'queued', 'es-copy-' || id::text, repeat('0', 64), $3, $3, now(), 0 from agreement where id = $1 returning id`,
        [ag.id, q.owner.projectContactId, w.ownerA.userId, JSON.stringify([{ kind: "contract", sha256: ag.hashes.contract }])],
      );
      await setLanguage(q.projectId, "en");
      expectRefused(await w.request(w.ownerA, "POST", `/api/deliveries/${rows[0]!.id}/handoff`, {}), "Spanish paper executed copy");
      expect((await w.pool.query("select status from delivery where id = $1", [rows[0]!.id])).rows[0].status).toBe("queued");
    });

    it("a Spanish paper's queued delivery (job switched back to English) is refused at hand-over too", async () => {
      const q = await spanishJob();
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      // Queued in a window the paper was English cannot exist for a Spanish paper; insert the row as the queue would have stored it.
      const rows = await rawWrite<{ id: string }>(
        `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, recipient_snapshot, files, status, idempotency_key, request_sha256, created_by, approved_by, approved_at, created_xact)
         select company_id, project_id, version_id, id, 'agreement', 'in_person', 'manual', $2, '-', $4::jsonb, 'queued', 'es-direct-' || id::text, repeat('0', 64), $3, $3, now(), 0 from agreement where id = $1 returning id`,
        [ag.id, q.owner.projectContactId, w.ownerA.userId, JSON.stringify([{ kind: "contract", sha256: ag.hashes.contract }])],
      );
      await setLanguage(q.projectId, "en");
      expectRefused(await w.request(w.ownerA, "POST", `/api/deliveries/${rows[0]!.id}/handoff`, {}), "Spanish paper hand-over");
      expect((await w.pool.query("select status from delivery where id = $1", [rows[0]!.id])).rows[0].status).toBe("queued");
    });

    it("an English paper's signing link, issued before the job is switched to Spanish, can be read but no longer signed; a Spanish paper's link never signs", async () => {
      const q = await approvedProject(w, false);
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const { token } = await sendAgreementSms(w, { versionId: q.versionId, agreementId: ag.id, contact: q.owner, linkExpiresOn: await localDay(w, 7) });
      expect((await publicLink(w, token, "POST", "/consent", {})).status).toBe(201);
      const sign = (typedName: string) => publicLink(w, token, "POST", "/sign", { typedName, shownDocumentSha256: ag.hashes.contract, idempotencyKey: `es-sign-${typedName}-12345678` });
      const signatures = async () => (await w.pool.query("select count(*)::int as n from agreement_signature where agreement_id = $1 and method = 'signing_page'", [ag.id])).rows[0].n as number;
      await setLanguage(q.projectId, "es");
      const refused = await sign("Pat Example");
      expect([refused.status, refused.body.error, refused.body.message]).toEqual([409, REFUSAL.error, REFUSAL.message]);
      expect(await signatures()).toBe(0);
      expect((await publicLink(w, token, "GET")).status).toBe(200);
      expect((await publicLink(w, token, "GET", `/files/${ag.hashes.contract}`)).status).toBe(200);
      // Back to English: the English paper signs again (the hold follows the job's language now, as send and execute do).
      await setLanguage(q.projectId, "en");
      expect((await sign("Pat Example")).status).toBe(201);
      expect(await signatures()).toBe(1);
    });

    it("a signature recorded before the job was switched to Spanish still answers its stored result on a replay, and any key on that link gets the same row (one signature per link)", async () => {
      const q = await approvedProject(w, false);
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const { token } = await sendAgreementSms(w, { versionId: q.versionId, agreementId: ag.id, contact: q.owner, linkExpiresOn: await localDay(w, 7) });
      expect((await publicLink(w, token, "POST", "/consent", {})).status).toBe(201);
      const body = (idempotencyKey: string) => ({ typedName: "Pat Example", shownDocumentSha256: ag.hashes.contract, idempotencyKey });
      const first = await publicLink(w, token, "POST", "/sign", body("before-switch-12345678"));
      expect(first.status).toBe(201);
      await setLanguage(q.projectId, "es");
      const replay = await publicLink(w, token, "POST", "/sign", body("before-switch-12345678"));
      expect([replay.status, replay.body.signatureId]).toEqual([200, first.body.signatureId]);
      const fresh = await publicLink(w, token, "POST", "/sign", body("after-switch-123456789"));
      expect([fresh.status, fresh.body.signatureId]).toEqual([200, first.body.signatureId]);
      const rows = (await w.pool.query("select id, idempotency_key from agreement_signature where agreement_id = $1 and method = 'signing_page'", [ag.id])).rows;
      expect(rows.map((r) => r.id)).toEqual([first.body.signatureId]);
      expect(rows[0].idempotency_key).toContain("before-switch-12345678");
    });

    it("a link already issued on a Spanish paper cannot sign even when the job is switched back to English", async () => {
      const q = await spanishJob();
      const ag = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      // No route issues a link for a Spanish paper, so issue the link row as an earlier hand-over would have (token hash only).
      const token = "es-paper-link-token-0123456789abcdef";
      await rawWrite(
        `insert into signed_link (company_id, project_id, version_id, agreement_id, project_contact_id, purpose, files, token_sha256, expires_at, created_by, created_xact)
         select company_id, project_id, version_id, id, $2, 'review_and_sign', $5::jsonb, encode(sha256($3::bytea), 'hex'), now() + interval '3 days', $4, 0 from agreement where id = $1`,
        [ag.id, q.owner.projectContactId, token, w.ownerA.userId, JSON.stringify([{ kind: "contract", sha256: ag.hashes.contract }])],
      );
      await setLanguage(q.projectId, "en");
      expect((await publicLink(w, token, "POST", "/consent", {})).status).toBe(201);
      const refused = await publicLink(w, token, "POST", "/sign", { typedName: "Pat Example", shownDocumentSha256: ag.hashes.contract, idempotencyKey: "es-sign-spanish-12345678" });
      expect([refused.status, refused.body.error]).toEqual([409, REFUSAL.error]);
      expect((await w.pool.query("select count(*)::int as n from agreement_signature where agreement_id = $1", [ag.id])).rows[0].n).toBe(0);
    });

    it("the money papers keep spanish_papers_not_built (A34b)", async () => {
      const q = await approvedProject(w, false);
      await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      await setLanguage(q.projectId, "es");
      const src = readFileSync("server/deliveries.ts", "utf8");
      expect(src.match(/refuseSpanishPapers\(c, /g)?.length).toBe(2);
      expect(readFileSync("server/paper-send.ts", "utf8")).toContain("refuseSpanishPapers(c, a.project_id)");
    });
  });
});

// A33b3 and A34b: "reminder" is the agreement reminder (a quote version and an agreement, guarded by the lawyer-approval reason); a payment
// reminder is a money paper that carries the invoice (purpose "payment_reminder"), which never reaches that guard: its Spanish refusal is
// A33a's and A34b's, spanish_papers_not_built, by link; in person stays.
describe.skipIf(!hasDatabase)("A33b3: a payment reminder keeps the money papers' Spanish reason", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("a33b3-money");
  }, 180_000);
  afterAll(async () => w?.close());

  it("a Spanish sale's payment reminder by link is refused with spanish_papers_not_built, not the lawyer reason; in person stays", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" })).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    await w.pool.query("update project set sales_language = 'es' where id = $1", [e.projectId]);
    const remind = async (recipients: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
      w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: key("dlv"), mode: "manual", purpose: "payment_reminder", paymentDocumentId: inv.body.document.id, recipients, ...extra });
    const sms = [{ projectContactId: e.owner.projectContactId, channel: "sms_carson_phone", contactPointId: e.owner.phonePointId }];
    const refused = await remind(sms, { linkExpiresOn: await localDay(w, 7) });
    expect([refused.status, refused.body.error, refused.body.wordKey]).toEqual([409, "spanish_papers_not_built", "app.agreement-spanish-papers-not-built"]);
    // The agreement reminder on the same sale answers the other reason.
    const agreementReminder = await w.request(w.ownerA, "POST", "/api/deliveries", {
      idempotencyKey: key("dlv"), mode: "manual", purpose: "reminder", versionId: e.versionId, agreementId: e.agreementId,
      recipients: [{ projectContactId: e.owner.projectContactId, channel: "in_person" }],
    });
    expect([agreementReminder.status, agreementReminder.body.error]).toEqual([409, "spanish_wording_not_lawyer_approved"]);
    const inPerson = await remind([{ projectContactId: e.owner.projectContactId, channel: "in_person" }]);
    expect(inPerson.status, JSON.stringify(inPerson.body)).toBe(201);
  }, 180_000);
});
