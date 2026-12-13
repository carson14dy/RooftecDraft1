import { readFileSync } from "node:fs";

import { DOCUMENT_WORDING_MANIFEST } from "@rooftec/domain/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, erecordsConsent, execute, localDay, oralNotice, prepareAgreement, readyToExecute, recordSignature, seedContact, sendAgreementSms, setS49, uploadReturn } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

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

    it("a signed return cannot be recorded: the paper was never delivered (not_delivered)", async () => {
      const p = await spanishJob();
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      expect((await uploadReturn(w, ag.id)).status).toBe(201); // the file upload itself is open; recording the signature is what needs a delivery
      const sig = await recordSignature(w, ag, p.owner);
      expect([sig.status, sig.body.error]).toEqual([409, "not_delivered"]);
    });

    it("the order gate stays closed: there is no executed agreement", async () => {
      const p = await spanishJob();
      await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const gate = await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/order-gate`);
      expect(gate.body).toMatchObject({ allowed: false, reasons: ["no_executed_agreement"] });
    });

    it("execute is refused with the lawyer-approval reason, before the execute check, and nothing moves", async () => {
      const p = await spanishJob();
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      expectRefused(await execute(w, ag, p.owner), "execute");
      const { rows } = await w.pool.query("select state from agreement where id = $1", [ag.id]);
      expect(rows[0].state).toBe("approved");
    });

    it("a job switched to English after prepare still cannot send or execute its Spanish paper", async () => {
      const p = await spanishJob();
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await setLanguage(p.projectId, "en");
      expectRefused(await deliver(p, ag.id, { projectContactId: p.owner.projectContactId, channel: "in_person" }), "send after switch");
      expectRefused(await execute(w, ag, p.owner), "execute after switch");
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
      expectRefused(await execute(w, r.agreement, r.owner), "execute English paper on a Spanish job");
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
