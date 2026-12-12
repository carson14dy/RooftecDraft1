import { DOCUMENT_WORDING_MANIFEST } from "@rooftec/domain/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, execute, prepareAgreement, readyToExecute, seedContact, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// A33b1 (docs/changes/2026-12-12-A33b.md): the stored notice prints from the notice templates, a copy pair per signer for each form
// the job needs, and records the wording versions it was printed with (migration 113). Synthetic data only.
// The job records no storm or insurance answer yet, so the answer is unknown and both forms print (A33a); the one-form and the
// storm-yes cases are covered where the paper is built (tests/unit/a33b-notice.test.ts, tests/unit/agreement-pdf.test.ts).

const FORMS = ["door_to_door_notice", "storm_notice"];
const pageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type \/Page /g) ?? []).length;

describe.skipIf(!hasDatabase)("A33b1: the notices from the templates and the wording record", () => {
  let w: World;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a33b") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  const rowsOf = async (agreementId: string) =>
    (
      await w.pool.query<{ kind: string; schema: string; wording_record: any; pdf: Buffer; sha256: string }>(
        "select kind, schema, wording_record, pdf, sha256 from agreement_document where agreement_id = $1 order by kind",
        [agreementId],
      )
    ).rows;

  for (const signers of [1, 2]) {
    it(`${signers} signer${signers === 1 ? "" : "s"}: the stored notice has the template schema, a wording record equal to the manifest, and three pages per signer per form`, async () => {
      const p = await approvedProject(w, false);
      const people = [p.owner.projectContactId];
      if (signers === 2) people.push((await seedContact(w, w.companyA, p.projectId, "Sam Tenant", "signer")).projectContactId);
      const ag = await prepareAgreement(w, p.versionId, people.map((projectContactId) => ({ projectContactId })));
      const rows = await rowsOf(ag.id);
      const notice = rows.find((r) => r.kind === "notice")!;
      expect(notice.schema).toBe("rooftec.cancellation-notice/2");
      expect(notice.wording_record.map((r: { kind: string }) => r.kind)).toEqual(FORMS);
      for (const r of notice.wording_record) {
        const m = DOCUMENT_WORDING_MANIFEST.find((x) => x.kind === r.kind && x.language === "en")!;
        expect(r).toEqual({ kind: m.kind, docId: m.docId, language: "en", version: m.version, fingerprint: m.fingerprint });
      }
      expect(pageCount(notice.pdf)).toBe(3 * signers * FORMS.length);
      expect(notice.sha256).toBe(ag.hashes.notice);
      // The contract keeps the line renderer: no wording record.
      const contract = rows.find((r) => r.kind === "contract")!;
      expect([contract.schema, contract.wording_record]).toEqual(["rooftec.contract/1", null]);
    });
  }

  it("the wording record cannot be changed or removed, and the execution record has none", async () => {
    const r = await readyToExecute(w);
    const notice = (await rowsOf(r.agreement.id)).find((x) => x.kind === "notice")!;
    await expect(w.pool.query("update agreement_document set wording_record = '[]'::jsonb where agreement_id = $1 and kind = 'notice'", [r.agreement.id])).rejects.toThrow();
    await expect(w.pool.query("update agreement_document set wording_record = null where agreement_id = $1 and kind = 'notice'", [r.agreement.id])).rejects.toThrow();
    await expect(w.pool.query("update agreement_document set wording_record = '[]'::jsonb where agreement_id = $1 and kind = 'contract'", [r.agreement.id])).rejects.toThrow();
    expect((await rowsOf(r.agreement.id)).find((x) => x.kind === "notice")!.wording_record).toEqual(notice.wording_record);
    const done = await execute(w, r.agreement, r.owner);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const record = (await rowsOf(r.agreement.id)).find((x) => x.kind === "execution_record")!;
    expect([record.schema, record.wording_record]).toEqual(["rooftec.execution-record/1", null]);
  });

  it("a Spanish sale is still refused with spanish_papers_not_built", async () => {
    const p = await approvedProject(w, false);
    const { rows } = await w.pool.query<{ revision: number }>("select revision from project where id = $1", [p.projectId]);
    const set = await w.request(w.ownerA, "POST", `/api/projects/${p.projectId}/sales-language`, { salesLanguage: "es", note: "Synthetic: the customer speaks Spanish", revision: rows[0]!.revision });
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    const res = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, {
      idempotencyKey: `a33b-es-${Math.random()}`,
      signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }],
      paperOfRecord: "rooftec_pdf",
    });
    expect([res.status, res.body.error]).toEqual([409, "spanish_papers_not_built"]);
  });
});
