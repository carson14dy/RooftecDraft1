import { RULES_PACK } from "@rooftec/domain/server";
import { createHash } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import {
  agreementOf,
  approvedProject,
  erecordsConsent,
  execute,
  localDay,
  oralNotice,
  prepareAgreement,
  publicLink,
  rawAcceptAndRecord,
  rawClocks,
  rawExecuteMove,
  rawExecutedCopy,
  readyToExecute,
  recordSignature,
  seedContact,
  sendAgreementSms,
  setS49,
  tokenOf,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// T13 review F17 and F18. F17: invariant 2 holds in SQL for an executed agreement and its documents as the owner
// (a role with every grant), so the triggers carry the rule, not the column grants. F18: invariant 10 in the
// database is per signer: one manual signature and one simulated link signature never execute a two-signer agreement.

describe.skipIf(!hasDatabase)("T13 review: F17 executed documents are immutable as the owner; F18 every signer needs manual evidence", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rf17") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("F17: the owner cannot rewrite an executed contract, its signers, its clocks, or its bound hash (append-only and frozen triggers)", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const id = r.agreement.id;
    const read = async () =>
      (
        await w.pool.query<{ doc: string; size: number; contract: string }>(
          `select (select sha256 from agreement_document where agreement_id = a.id and kind = 'contract') as doc,
                  (select byte_size from agreement_document where agreement_id = a.id and kind = 'contract') as size, a.contract_sha256 as contract
             from agreement a where a.id = $1`,
          [id],
        )
      ).rows[0]!;
    const before = await read();
    expect(before.doc).toBe(before.contract);

    // New bytes whose hash and size agree with each other, so the CHECKs pass and only the trigger can refuse.
    const bytes = Buffer.from("%PDF-1.4\n% synthetic rewritten contract\n%%EOF\n", "latin1");
    const newSha = createHash("sha256").update(bytes).digest("hex");
    await expect(
      w.pool.query("update agreement_document set pdf = $2, sha256 = $3, byte_size = $4 where agreement_id = $1 and kind = 'contract'", [id, bytes, newSha, bytes.length]),
    ).rejects.toThrow(/append-only/);
    await expect(w.pool.query("delete from agreement_document where agreement_id = $1", [id])).rejects.toThrow(/append-only/);
    await expect(w.pool.query("update agreement_signer set relationship = 'tenant' where agreement_id = $1", [id])).rejects.toThrow(/append-only/);
    await expect(w.pool.query("update deadline_clock set rule = rule where agreement_id = $1", [id])).rejects.toThrow(/append-only/);
    await expect(w.pool.query("update agreement set contract_sha256 = repeat('0', 64) where id = $1", [id])).rejects.toThrow(/frozen/);

    expect(await read()).toEqual(before);
  });

  describe("F18: two signers, one manual and one simulated", () => {
    let t: Awaited<ReturnType<typeof setup>>;
    async function setup() {
      const p = await approvedProject(w, false);
      const second = await seedContact(w, w.companyA, p.projectId, "Casey Coowner", "signer");
      const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }, { projectContactId: second.projectContactId, relationship: "co_owner" }]);
      const expiry = await localDay(w, 7);
      const tokens: Record<string, string> = {};
      for (const contact of [p.owner, second]) {
        await erecordsConsent(w, contact, p.projectId, "sms");
        const sent = await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact, linkExpiresOn: expiry });
        tokens[contact.projectContactId] = tokenOf(sent.handoff);
      }
      const ownerSig = await recordSignature(w, agreement, p.owner);
      expect(ownerSig.status, JSON.stringify(ownerSig.body)).toBe(201);
      const token = tokens[second.projectContactId]!;
      expect((await publicLink(w, token, "POST", "/consent", {})).status).toBe(201);
      const sim = await publicLink(w, token, "POST", "/sign", { typedName: "Casey Coowner", shownDocumentSha256: agreement.hashes.contract, idempotencyKey: key("sim") });
      expect(sim.status, JSON.stringify(sim.body)).toBe(201);
      const current = (await agreementOf(w, p.projectId)).agreement;
      const noticed = await oralNotice(w, agreement.id, current.revision);
      return { ...p, second, agreement: { ...agreement, ...noticed } };
    }
    beforeAll(async () => {
      t = await setup();
    });

    const raw = (copiesFor: Array<{ projectContactId: string }>) => async (c: pg.PoolClient) => {
      const evidenceId = await rawAcceptAndRecord(c, { versionId: t.versionId, agreementId: t.agreement.id });
      await rawExecuteMove(c, t.agreement.id, evidenceId);
      await rawClocks(c, t.agreement.id, RULES_PACK);
      for (const s of copiesFor) await rawExecutedCopy(c, { projectId: t.projectId, versionId: t.versionId, agreementId: t.agreement.id, projectContactId: s.projectContactId });
    };
    const run = (fn: (c: pg.PoolClient) => Promise<unknown>) =>
      withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn).then(() => "committed", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`);
    const stateOf = async () => (await w.pool.query("select a.state, v.state as version from agreement a join estimate_version v on v.id = a.version_id where a.id = $1", [t.agreement.id])).rows[0];

    it("the route answers 409 simulated_only, and a raw execution is refused 42501 for the second signer alone", async () => {
      const page = (await agreementOf(w, t.projectId)).agreement;
      expect(page.signers.map((s: { signed: boolean; simulatedOnly: boolean }) => [s.signed, s.simulatedOnly])).toEqual(expect.arrayContaining([[true, false], [false, true]]));
      const r = await execute(w, page, t.owner, { executedCopyTo: [{ projectContactId: t.owner.projectContactId, channel: "in_person" }, { projectContactId: t.second.projectContactId, channel: "in_person" }] });
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("simulated_only");
      expect(await run(raw([t.owner, t.second]))).toMatch(/^42501: every signer needs manual or live signature evidence/);
      expect(await stateOf()).toEqual({ state: "approved", version: "issued" });
    });

    it("control: once the co-owner also has a manual signature, the same raw sequence commits", async () => {
      const page = (await agreementOf(w, t.projectId)).agreement;
      const sig = await recordSignature(w, page, t.second);
      expect(sig.status, JSON.stringify(sig.body)).toBe(201);
      expect(await run(raw([t.owner, t.second]))).toBe("committed");
      expect(await stateOf()).toEqual({ state: "executed", version: "accepted" });
    });
  });
});
