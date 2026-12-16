import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";

import { SIMULATED_PREFIX } from "@rooftec/domain";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { localDiskStore } from "../../server/blob";
import { withLinkTenant, withTenant } from "../../server/db";
import { startRuntime } from "../../server/runtime";
import {
  approvedProject,
  attemptWithMessage,
  erecordsConsent,
  execute,
  localDay,
  prepareAgreement,
  publicLink,
  queue,
  rawAcceptAndRecord,
  readyToExecute,
  recordSignature,
  seedContact,
  sendAgreementSms,
  setS49,
  sha256,
} from "./agreement-helpers";
import { createWorld, endPool, hasDatabase, type Member, signIn, TEST_LOGIN_SECRET, type World } from "./helpers";
import { CASH, ODD_PRICES, accept, addPrices, approved, fixture, key, newOption, prepare, prepared, syntheticFull } from "./quote-helpers";

// FX15, communications (T13; invariants 4, 9 and 10, CG5): approval revoked after queueing suppresses the send; a
// duplicate completion sends once; a simulated message satisfies no gate; a reminder waits for review; opted-out,
// unconsented and cancelled sends are suppressed. Case ids follow fixtures/golden/fx15-communications.json.

const FX15 = fixture<{ cases: Array<{ id: string; expect: Record<string, unknown> }> }>("fx15-communications.json");
const expected = (id: string) => FX15.cases.find((c) => c.id === id)!.expect;

describe.skipIf(!hasDatabase)("T13: FX15 communications", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13fx15") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  /** An approved project with an agreement to its owner, e-records consent, and a queued agreement SMS. */
  async function queuedSms(m: Member = w.ownerA, opts: { consent?: boolean } = {}) {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    if (opts.consent !== false) await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(
      w,
      {
        purpose: "agreement",
        versionId: p.versionId,
        agreementId: agreement.id,
        recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }],
        linkExpiresOn: await localDay(w, 7),
      },
      m,
    );
    return { ...p, agreement, delivery: d! };
  }

  const handoff = (id: string, m: Member = w.ownerA) => w.request(m, "POST", `/api/deliveries/${id}/handoff`, {});
  const versionOf = async (id: string) => (await w.request(w.ownerA, "GET", `/api/quote-versions/${id}`)).body.version;
  const linksFor = async (deliveryId: string) => (await w.pool.query("select count(*)::int as n from signed_link l join delivery d on d.link_id = l.id where d.id = $1", [deliveryId])).rows[0].n as number;

  /** Expects a suppressed handoff with no link and no URI. */
  async function expectSuppressed(deliveryId: string, reason: string) {
    const h = await handoff(deliveryId);
    expect(h.status, JSON.stringify(h.body)).toBe(200);
    expect(h.body).toMatchObject({ status: "suppressed", reason });
    expect(h.body.uri).toBeUndefined();
    expect(h.body.message).toBeUndefined();
    expect(await linksFor(deliveryId)).toBe(0);
    expect((await w.pool.query("select status, suppressed_reason from delivery where id = $1", [deliveryId])).rows[0]).toEqual({ status: "suppressed", suppressed_reason: reason });
  }

  describe("FX15-a: approval revoked after queueing suppresses the send", () => {
    it("FX15-a1: the version is voided", async () => {
      const q = await queuedSms();
      const v = await versionOf(q.versionId);
      expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${q.versionId}/void`, { reason: "Synthetic: priced wrong", revision: v.revision })).status).toBe(200);
      await expectSuppressed(q.delivery.id, expected("FX15-a1").suppressed as string);
    });

    it("FX15-a2: the version is superseded by v2", async () => {
      const q = await queuedSms();
      await prepared(w, w.ownerA, q.projectId, { pricing: CASH });
      // Gates 2 (Carson, 2026-12-16, in the change note): a version superseded after queueing warns at the handoff with Acknowledge instead of being suppressed
      // ("superseded", FX15-a2 before). Nothing is written until the press; then it goes, with its link.
      const early = await handoff(q.delivery.id);
      expect([early.status, early.body.error], JSON.stringify(early.body)).toEqual([409, "acknowledge_required"]);
      expect(early.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.superseded_version"]);
      expect((await w.pool.query("select status from delivery where id = $1", [q.delivery.id])).rows[0].status).toBe("queued");
      expect(await linksFor(q.delivery.id)).toBe(0);
      const go = await w.request(w.ownerA, "POST", `/api/deliveries/${q.delivery.id}/handoff`, { acknowledge: early.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
      expect([go.status, go.body.status], JSON.stringify(go.body)).toEqual([200, "handed"]);
    });

    it("FX15-a3: the customer's decline is recorded", async () => {
      const q = await queuedSms();
      const v = await versionOf(q.versionId);
      expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${q.versionId}/decline`, { reason: "Synthetic: not this year", revision: v.revision })).status).toBe(200);
      await expectSuppressed(q.delivery.id, expected("FX15-a3").suppressed as string);
    });

    it("FX15-a4: the agreement is voided", async () => {
      const q = await queuedSms();
      expect((await w.request(w.ownerA, "POST", `/api/agreements/${q.agreement.id}/void`, { reason: "Synthetic: wrong signer", revision: q.agreement.revision })).status).toBe(200);
      await expectSuppressed(q.delivery.id, expected("FX15-a4").suppressed as string);
    });

    it("FX15-a5: the approver is no longer an active Owner/Admin; a raw update to handed is refused", async () => {
      const second = await extraOwner(w);
      const q = await queuedSms(second);
      expect((await w.request(w.ownerA, "DELETE", `/api/members/${second.membershipId}`)).status).toBe(200);
      // Raw SQL as the Owner/Admin: the database's own pre-send check refuses the move.
      const raw = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => {
        await c.query("savepoint s");
        try {
          await c.query("update delivery set status = 'handed', message_text = 'x', message_sha256 = encode(sha256('x'::bytea), 'hex') where id = $1", [q.delivery.id]);
          return "no error";
        } catch (error) {
          return `${(error as { code?: string }).code}: ${(error as Error).message}`;
        } finally {
          await c.query("rollback to savepoint s");
        }
      });
      expect(raw).toMatch(/^RT409: approver_not_active/);
      await expectSuppressed(q.delivery.id, expected("FX15-a5").suppressed as string);
    });

    it("a void and a handoff at once serialize on the quote-chain locks: never a handoff after the void", async () => {
      for (let round = 0; round < 3; round += 1) {
        const q = await queuedSms();
        const v = await versionOf(q.versionId);
        const [voided, handed] = await Promise.all([
          w.request(w.ownerA, "POST", `/api/quote-versions/${q.versionId}/void`, { reason: "Synthetic: race", revision: v.revision }),
          handoff(q.delivery.id),
        ]);
        expect(voided.status).toBe(200);
        expect(handed.status).toBe(200);
        // Both hold the quote-chain locks while they write, so their audit rows are numbered in lock order.
        const { rows } = await w.pool.query(
          `select d.status,
                  (select max(id) from audit_event where table_name = 'delivery' and record_id = d.id::text and after ->> 'status' = 'handed')
                    < (select max(id) from audit_event where table_name = 'estimate_version' and record_id = d.version_id::text and after ->> 'state' = 'voided') as before_void
             from delivery d where d.id = $1`,
          [q.delivery.id],
        );
        if (rows[0].status === "handed") expect(rows[0].before_void).toBe(true);
        else expect(rows[0].status).toBe("suppressed");
      }
    });
  });

  describe("FX15-b: a duplicate completion sends once", () => {
    it("FX15-b1, b2: an execute replay and 20 concurrent executes give one execution and one executed copy per signer", async () => {
      const r = await readyToExecute(w);
      const k = key("execute");
      const body = { idempotencyKey: k, revision: r.agreement.revision, executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }] };
      const results = await Promise.all(Array.from({ length: 20 }, () => w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/execute`, body)));
      expect(results.map((x) => x.status)).toEqual(Array(20).fill(200));
      expect(results.filter((x) => x.body.replayed === true)).toHaveLength(19);
      const replay = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/execute`, body);
      expect(replay.status).toBe(200);
      expect(replay.body.replayed).toBe(true);
      const { rows } = await w.pool.query(
        `select (select count(*)::int from agreement where id = $1 and state = 'executed') as executions,
                (select count(*)::int from delivery where agreement_id = $1 and purpose = 'executed_copy') as copies,
                (select count(*)::int from agreement_document where agreement_id = $1 and kind = 'execution_record') as records,
                (select count(*)::int from deadline_clock where agreement_id = $1) as clocks,
                (select count(*)::int from delivery d join agreement a on a.id = d.agreement_id where a.id = $1 and d.created_xact = a.executed_xact and d.purpose = 'executed_copy') as invariant9`,
        [r.agreement.id],
      );
      expect(rows[0]).toEqual({ executions: expected("FX15-b2").executions, copies: expected("FX15-b2").executedCopiesPerSigner, records: 1, clocks: 3, invariant9: 1 });
    });

    it("FX15-b3: simulated sign replays with one key give one row", async () => {
      const r = await readyToExecute(w);
      expect((await publicLink(w, r.token, "POST", "/consent", {})).status).toBe(201);
      const body = { typedName: "Pat Example", shownDocumentSha256: r.agreement.hashes.contract, idempotencyKey: key("sign") };
      const results = await Promise.all(Array.from({ length: 5 }, () => publicLink(w, r.token, "POST", "/sign", body)));
      expect(results.map((x) => x.status).sort()).toEqual([200, 200, 200, 200, 201]);
      expect(new Set(results.map((x) => x.body.signatureId)).size).toBe(1);
      const { rows } = await w.pool.query("select count(*)::int as n from agreement_signature where agreement_id = $1 and capability_mode = 'simulated'", [r.agreement.id]);
      expect(rows[0].n).toBe(expected("FX15-b3").rows);
    });

    it("FX15-b4: a handed delivery is never handed again, and an outcome replay counts once", async () => {
      const q = await queuedSms();
      const h = await handoff(q.delivery.id);
      expect(h.body.status).toBe("handed");
      expect(h.body.uri).toMatch(/^sms:\d{10}\?body=/);
      const again = await handoff(q.delivery.id);
      expect(again.status).toBe((expected("FX15-b4").integration as { status: number }).status);
      expect(again.body.error).toBe((expected("FX15-b4").integration as { code: string }).code);
      const sentAt = new Date().toISOString();
      const o1 = await w.request(w.ownerA, "POST", `/api/deliveries/${q.delivery.id}/outcome`, { outcome: "sent", sentAt, revision: h.body.delivery.revision });
      expect(o1.status, JSON.stringify(o1.body)).toBe(200);
      expect(o1.body.version.state).toBe("issued");
      // A17: issuing the quote logs Proposal with no stage move (the stage statuses are untouched).
      const steps = await w.pool.query("select step from project_step_entered where project_id = $1 order by seq", [q.projectId]);
      expect(steps.rows.at(-1).step).toBe("proposal");
      const o2 = await w.request(w.ownerA, "POST", `/api/deliveries/${q.delivery.id}/outcome`, { outcome: "sent", sentAt, revision: h.body.delivery.revision });
      expect(o2.status).toBe(200);
      expect(o2.body.replayed).toBe(true);
      const o3 = await w.request(w.ownerA, "POST", `/api/deliveries/${q.delivery.id}/outcome`, { outcome: "failed", reason: "Synthetic", revision: h.body.delivery.revision });
      expect(o3.body.error).toBe("outcome_recorded");
      const { rows } = await w.pool.query("select count(*)::int as n from audit_event where table_name = 'delivery' and record_id = $1 and after ->> 'status' = 'sent'", [q.delivery.id]);
      expect(rows[0].n).toBe(1);
    });

    // A34 review, round 2: the recipient allow-list guards every hand-over, the agreement's included.
    async function queuedAgreementEmail(address: string) {
      const p = await approvedProject(w, false);
      const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await erecordsConsent(w, p.owner, p.projectId, "email");
      await w.pool.query("update contact_point set normalized = $2, value = $2 where id = $1", [p.owner.emailPointId, address]);
      const [d] = await queue(w, {
        purpose: "agreement",
        versionId: p.versionId,
        agreementId: agreement.id,
        recipients: [{ projectContactId: p.owner.projectContactId, channel: "email_carson_mailbox", contactPointId: p.owner.emailPointId }],
        linkExpiresOn: await localDay(w, 7),
      });
      return { ...p, delivery: d! };
    }

    it("an agreement hand-over to an address that could add a recipient is refused 409 unsafe_recipient, stays queued, and makes no link", async () => {
      const q = await queuedAgreementEmail("a@b.com?bcc=x@y.example");
      const linksBefore = (await w.pool.query("select count(*)::int as n from signed_link where project_id = $1", [q.projectId])).rows[0].n as number;
      const h = await handoff(q.delivery.id);
      expect([h.status, h.body.error], JSON.stringify(h.body)).toEqual([409, "unsafe_recipient"]);
      expect((await w.pool.query("select status, link_id from delivery where id = $1", [q.delivery.id])).rows[0]).toEqual({ status: "queued", link_id: null });
      expect((await w.pool.query("select count(*)::int as n from signed_link where project_id = $1", [q.projectId])).rows[0].n).toBe(linksBefore);
    });

    it("an agreement hand-over to an address with an apostrophe builds the mailto: link and records the hand-over", async () => {
      const address = "o'brien@example.com";
      const q = await queuedAgreementEmail(address);
      const h = await handoff(q.delivery.id);
      expect(h.status, JSON.stringify(h.body)).toBe(200);
      expect(h.body.status).toBe("handed");
      expect(h.body.uri).toMatch(/^mailto:o'brien@example\.com\?subject=[^&]+&body=/);
      expect(new URL(h.body.uri as string).searchParams.get("body")).toBe(h.body.message);
      expect((await w.pool.query("select status, recipient_snapshot from delivery where id = $1", [q.delivery.id])).rows[0]).toEqual({ status: "handed", recipient_snapshot: address });
      expect(await linksFor(q.delivery.id)).toBe(1);
    });

    it("a handed message confirmed sent after its version gets a newer version, or another version is accepted, records sent; the version is not issued", async () => {
      // A quote SMS, handed; then v2 is prepared before Carson confirms the send.
      const p = await approvedProject(w, false);
      await erecordsConsent(w, p.owner, p.projectId, "sms");
      const sms = (versionId: string) =>
        queue(w, { purpose: "quote", versionId, recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }], linkExpiresOn: null }).then(
          async ([d]) => {
            const h = await handoff(d!.id);
            expect(h.body.status, JSON.stringify(h.body)).toBe("handed");
            return { id: d!.id as string, revision: h.body.delivery.revision as number };
          },
        );
      const first = await sms(p.versionId);
      await prepared(w, w.ownerA, p.projectId, { pricing: CASH });
      const sentAt = new Date().toISOString();
      const o = await w.request(w.ownerA, "POST", `/api/deliveries/${first.id}/outcome`, { outcome: "sent", sentAt, revision: first.revision });
      expect(o.status, JSON.stringify(o.body)).toBe(200);
      expect(o.body.delivery).toMatchObject({ status: "sent", sentAt: expect.any(String) });
      expect(o.body.version).toEqual({ id: p.versionId, state: "approved" });
      expect((await w.pool.query("select state, issued_delivery_id from estimate_version where id = $1", [p.versionId])).rows[0]).toEqual({ state: "approved", issued_delivery_id: null });
      // A replay is the same answer.
      expect((await w.request(w.ownerA, "POST", `/api/deliveries/${first.id}/outcome`, { outcome: "sent", sentAt, revision: first.revision })).body.replayed).toBe(true);

      // Another option's version is accepted while a handed SMS of this option waits for its outcome.
      const q = await approvedProject(w, false);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const [d] = await queue(w, { purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }], linkExpiresOn: null });
      const h = await handoff(d!.id);
      expect(h.body.status).toBe("handed");
      const option2 = await newOption(w, w.ownerA, q.projectId, "Synthetic option 2");
      const other = await prepared(w, w.ownerA, q.projectId, { pricing: CASH, optionId: option2 });
      await approved(w, w.ownerA, other.version.id);
      const acc = await accept(w, w.ownerA, other.version.id);
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);
      const o2 = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/outcome`, { outcome: "sent", sentAt: new Date().toISOString(), revision: h.body.delivery.revision });
      expect(o2.status, JSON.stringify(o2.body)).toBe(200);
      expect(o2.body.delivery.status).toBe("sent");
      expect(o2.body.version).toEqual({ id: q.versionId, state: "approved" });
    });

    it("an in-person quote not yet handed over when another version of the project is accepted warns (gates 2), and goes once acknowledged (CG3)", async () => {
      const q = await approvedProject(w, false);
      const [d] = await queue(w, { purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] });
      const option2 = await newOption(w, w.ownerA, q.projectId, "Synthetic option 2");
      const other = await prepared(w, w.ownerA, q.projectId, { pricing: CASH, optionId: option2 });
      await approved(w, w.ownerA, other.version.id);
      expect((await accept(w, w.ownerA, other.version.id)).status).toBe(200);
      const h = await handoff(d!.id);
      expect(h.status, JSON.stringify(h.body)).toBe(409);
      expect(h.body.error).toBe("acknowledge_required");
      expect(h.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.another_version_accepted"]);
      expect((await w.pool.query("select status from delivery where id = $1", [d!.id])).rows[0].status).toBe("queued");
      expect((await w.pool.query("select state, issued_delivery_id from estimate_version where id = $1", [q.versionId])).rows[0]).toEqual({ state: "approved", issued_delivery_id: null });
      // Acknowledged, it is handed over in person; the version stays approved (it is never issued beside an accepted one).
      const ok = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, { acknowledge: h.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
      expect([ok.status, ok.body.status], JSON.stringify(ok.body)).toEqual([200, "sent"]);
      expect((await w.pool.query("select state, issued_delivery_id from estimate_version where id = $1", [q.versionId])).rows[0]).toEqual({ state: "approved", issued_delivery_id: null });
    });
  });

  // F-A (Carson-delegated, 2026-11-07): once a version of the project is accepted, no other version is queued, handed
  // off, sent or reached through a link; changes go through a change order. The accepted version's own documents
  // still go, and a cancelled agreement does not lift the block: another option becomes a new Project on the Property.
  describe("F-A: once a version of the project is accepted, no other version goes out", () => {
    /** Another option of the project, prepared, approved and accepted; returns its version id. */
    async function acceptAnother(projectId: string): Promise<string> {
      const option = await newOption(w, w.ownerA, projectId, "Synthetic option 2");
      const other = await prepared(w, w.ownerA, projectId, { pricing: CASH, optionId: option });
      await approved(w, w.ownerA, other.version.id);
      const acc = await accept(w, w.ownerA, other.version.id);
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);
      return other.version.id as string;
    }
    const deliveriesOf = async (versionId: string) => (await w.pool.query("select count(*)::int as n from delivery where version_id = $1", [versionId])).rows[0].n as number;

    it("queueing another version's quote or agreement answers 409 acknowledge_required and writes no row; acknowledged, it queues; the accepted version's own quote needs none", async () => {
      const q = await approvedProject(w, false);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const agreement = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      const acceptedId = await acceptAnother(q.projectId);
      for (const body of [
        { purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }], linkExpiresOn: await localDay(w, 3) },
        { purpose: "agreement", versionId: q.versionId, agreementId: agreement.id, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] },
      ]) {
        // The same facts are asked once: the quote's press is on the version, so the agreement that follows needs none.
        const k = key("d");
        const r = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: k, mode: "manual", ...body });
        if (body.purpose === "agreement") {
          expect(r.status, JSON.stringify(r.body)).toBe(201);
          continue;
        }
        expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "acknowledge_required"]);
        expect(r.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.another_version_accepted"]);
        expect(await deliveriesOf(q.versionId)).toBe(0);
        const ok = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: k, mode: "manual", ...body, acknowledge: r.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
        expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      }
      expect(await deliveriesOf(q.versionId)).toBe(2);
      const [own] = await queue(w, { purpose: "quote", versionId: acceptedId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] });
      const h = await handoff(own!.id);
      expect([h.status, h.body.status], JSON.stringify(h.body)).toEqual([200, "sent"]);
    });

    it("handing off another version's queued SMS answers 409 acknowledge_required and leaves it queued with no link; the database refuses a raw insert, handoff and send without the press", async () => {
      const q = await approvedProject(w, false);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const [sms] = await queue(w, { purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }], linkExpiresOn: null });
      const [paper] = await queue(w, { purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] });
      await acceptAnother(q.projectId);
      const h = await handoff(sms!.id);
      expect([h.status, h.body.error], JSON.stringify(h.body)).toEqual([409, "acknowledge_required"]);
      expect(h.body.uri).toBeUndefined();
      expect((await w.pool.query("select status from delivery where id = $1", [sms!.id])).rows[0].status).toBe("queued");
      expect(await linksFor(sms!.id)).toBe(0);
      expect((await w.pool.query("select count(*)::int as n from signed_link where version_id = $1", [q.versionId])).rows[0].n).toBe(0);
      // Raw SQL as the Owner/Admin on the request login: the database's own check, rolled back each time.
      const raw = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => ({
        insert: await attemptWithMessage(
          c,
          `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
             recipient_snapshot, files, status, idempotency_key, request_sha256)
           values (app_company_id(), $1, $2, null, 'quote', 'in_person', 'manual', $3, null, '-', delivery_bound_files(app_company_id(), 'quote', $2, null), 'queued', $4, $5)`,
          [q.projectId, q.versionId, q.owner.projectContactId, key("raw-delivery"), "d".repeat(64)],
        ),
        handed: await attemptWithMessage(c, "update delivery set status = 'handed', message_text = 'x', message_sha256 = encode(sha256('x'::bytea), 'hex') where id = $1", [sms!.id]),
        sent: await attemptWithMessage(c, "update delivery set status = 'sent' where id = $1", [paper!.id]),
      }));
      expect(raw.insert).toMatch(/^RT409: version_accepted: /);
      expect(raw.handed).toMatch(/^RT409: version_accepted: /);
      expect(raw.sent).toMatch(/^RT409: version_accepted: /);
      expect(await deliveriesOf(q.versionId)).toBe(2);
      expect((await w.pool.query("select status from delivery where id = $1", [paper!.id])).rows[0].status).toBe("queued");
    });

    it("another version's links handed out before the acceptance close: the page, its files, consent and sign answer 410 link_closed; a raw link signature is refused", async () => {
      const q = await approvedProject(w, false);
      await erecordsConsent(w, q.owner, q.projectId, "sms");
      const agreement = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
      const sent = await sendAgreementSms(w, { versionId: q.versionId, agreementId: agreement.id, contact: q.owner, linkExpiresOn: await localDay(w, 7) });
      expect((await publicLink(w, sent.token, "GET")).status).toBe(200);
      expect((await publicLink(w, sent.token, "POST", "/consent", {})).status).toBe(201);
      expect((await publicLink(w, sent.token, "GET", `/files/${agreement.hashes.contract}`)).status).toBe(200);
      await acceptAnother(q.projectId);
      const sign = { typedName: "Pat Example", shownDocumentSha256: agreement.hashes.contract, idempotencyKey: key("sign") };
      const answers = [
        await publicLink(w, sent.token, "GET"),
        await publicLink(w, sent.token, "GET", `/files/${agreement.hashes.contract}`),
        await publicLink(w, sent.token, "POST", "/consent", {}),
        await publicLink(w, sent.token, "POST", "/sign", sign),
      ];
      expect(answers.map((a) => [a.status, a.body?.error])).toEqual(Array(4).fill([410, "link_closed"]));
      expect((await w.pool.query("select count(*)::int as n from agreement_signature where agreement_id = $1", [agreement.id])).rows[0].n).toBe(0);
      // The database refuses the same signature written in the link's own context (rolled back).
      const raw = await withLinkTenant(w.requests, sha256(sent.token), { readOnly: false }, (c) =>
        attemptWithMessage(
          c,
          `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
             signed_at_stated, typed_name, link_id, idempotency_key, request_sha256, created_xact)
           values (app_company_id(), $1, $2, $3, $4, $5, 'signing_page', 'simulated', now(), 'Pat Example', app_link_id(), 'link:' || app_link_id()::text || ':raw-12345678', $6, 0)`,
          [agreement.id, q.versionId, q.owner.projectContactId, agreement.hashes.contract, agreement.hashes.notice, "e".repeat(64)],
        ),
      );
      expect(raw.status === "live" && raw.value).toMatch(/^RT409: version_accepted: /);
    });

    it("a cancelled agreement does not lift the block; another Project on the same Property is made by retiring the first (T7)", async () => {
      const r = await readyToExecute(w);
      const ran = await execute(w, r.agreement, r.owner);
      expect(ran.status, JSON.stringify(ran.body)).toBe(200);
      const cancelled = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/cancellation`, {
        customerSentAt: new Date(Date.now() - 600_000).toISOString(),
        receivedAt: new Date(Date.now() - 300_000).toISOString(),
        method: "hand_delivery",
        revision: ran.body.agreement.revision,
      });
      expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
      expect((await w.pool.query("select state from estimate_version where id = $1", [r.versionId])).rows[0].state).toBe("accepted");
      const option = await newOption(w, w.ownerA, r.projectId, "Synthetic cheaper option");
      for (const optionId of [undefined, option]) {
        const again = await prepare(w, w.ownerA, r.projectId, { pricing: CASH, ...(optionId ? { optionId } : {}) });
        expect([again.status, again.body.error], JSON.stringify(again.body)).toEqual([409, "version_accepted"]);
      }
      // T7 (DUP-1): while the first Project is open, a create on its Property opens it; once it is retired, a create makes a new one.
      const create = () =>
        w.request(w.ownerA, "POST", "/api/projects", { idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Quote the other option", nextActionDue: "2026-11-20", property: { id: r.propertyId } });
      const opened = await create();
      expect([opened.status, opened.body.reason, opened.body.project.id]).toEqual([200, "open_project_exists", r.projectId]);
      const first = (await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}`)).body;
      const retired = await w.request(w.ownerA, "POST", `/api/projects/${r.projectId}/retire`, { reason: "not_interested", revision: first.revision });
      expect(retired.status, JSON.stringify(retired.body)).toBe(200);
      const made = await create();
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.project.id).not.toBe(r.projectId);
      expect(made.body.project.property_id).toBe(r.propertyId);
      expect((await w.pool.query("select project_has_accepted_version(company_id, id, null) as blocked from project where id = $1", [made.body.project.id])).rows[0].blocked).toBe(false);
    });
  });

  describe("races (T13 concurrency)", () => {
    it("two handoffs of one delivery at once: one link and one handed row; the other answers already_handed", async () => {
      const q = await queuedSms();
      const both = await Promise.all([handoff(q.delivery.id), handoff(q.delivery.id), handoff(q.delivery.id)]);
      expect(both.map((x) => x.status).sort()).toEqual([200, 409, 409]);
      expect(both.filter((x) => x.status === 409).map((x) => x.body.error)).toEqual(["already_handed", "already_handed"]);
      expect(await linksFor(q.delivery.id)).toBe(1);
      expect((await w.pool.query("select count(*)::int as n from signed_link l where l.project_contact_id = $1", [q.owner.projectContactId])).rows[0].n).toBe(1);
    });

    it("a simulated signature and a revoke at once: a signature is stored exactly when the sign was answered 201", async () => {
      for (let round = 0; round < 3; round += 1) {
        const p = await approvedProject(w, false);
        const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
        await erecordsConsent(w, p.owner, p.projectId, "sms");
        const sent = await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
        expect((await publicLink(w, sent.token, "POST", "/consent", {})).status).toBe(201);
        const linkId = (await w.pool.query("select link_id from delivery where id = $1", [sent.delivery.id])).rows[0].link_id;
        const [sign, revoke] = await Promise.all([
          publicLink(w, sent.token, "POST", "/sign", { typedName: "Pat Example", shownDocumentSha256: agreement.hashes.contract, idempotencyKey: key("s") }),
          w.request(w.ownerA, "POST", `/api/links/${linkId}/revoke`, { reason: "Synthetic: race" }),
        ]);
        expect(revoke.status).toBe(200);
        expect([201, 403, 410]).toContain(sign.status);
        // The guard reads the link's latest committed state at the insert: a revoke committed first refuses it.
        const { rows } = await w.pool.query("select count(*)::int as n from agreement_signature where link_id = $1", [linkId]);
        expect(rows[0].n, `sign answered ${sign.status}`).toBe(sign.status === 201 ? 1 : 0);
        if (sign.status !== 201) expect(["link_revoked", "forbidden"]).toContain(sign.body.error);
      }
    });
  });

  describe("FX15-c: a simulated message is labelled and satisfies no gate", () => {
    it("FX15-c1, c2: labelled, no link or URI, never issues the version; the next manual signature still asks for an acknowledgement of not_delivered", async () => {
      const p = await approvedProject(w, false);
      const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await erecordsConsent(w, p.owner, p.projectId, "sms");
      const [d] = await queue(w, {
        purpose: "agreement",
        versionId: p.versionId,
        agreementId: agreement.id,
        mode: "simulated",
        recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }],
      });
      expect(d!.simulated).toBe(true);
      const h = await handoff(d!.id);
      expect(h.status, JSON.stringify(h.body)).toBe(200);
      expect(h.body.status).toBe("sent");
      expect(h.body.message.startsWith(expected("FX15-c1").startsWith as string)).toBe(true);
      expect(h.body.message.startsWith(SIMULATED_PREFIX)).toBe(true);
      expect(h.body.message).not.toMatch(/https?:|#t=/);
      expect(h.body.uri).toBeNull();
      expect(await linksFor(d!.id)).toBe(0);
      expect((await versionOf(p.versionId)).state).toBe("approved");
      const sig = await recordSignature(w, agreement, p.owner);
      // Legal 1 part 3 (Carson, 2026-12-16): the missing delivery is a warning to acknowledge, no longer a refusal; the simulated message still satisfies no gate.
      expect(sig.status).toBe(409);
      expect(sig.body.error).toBe("acknowledge_required");
      // FX15-c2's golden codes stay as they are (the domain check still answers them); the route words each as its warning key.
      expect(sig.body.warnings.map((x: { key: string }) => x.key)).toEqual((expected("FX15-c2").codes as string[]).map((c) => `legal.signature.${c}`));
    });

    it("FX15-c3: a simulated signature never executes: the route answers simulated_only and a raw execute 42501", async () => {
      const p = await approvedProject(w, false);
      const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await erecordsConsent(w, p.owner, p.projectId, "sms");
      const sent = await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
      expect((await publicLink(w, sent.token, "POST", "/consent", {})).status).toBe(201);
      const s = await publicLink(w, sent.token, "POST", "/sign", { typedName: "Pat Example", shownDocumentSha256: agreement.hashes.contract, idempotencyKey: key("sign") });
      expect(s.status, JSON.stringify(s.body)).toBe(201);
      const page = (await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`)).body.agreement;
      expect(page.executeCheck).toEqual({ ok: false, codes: expected("FX15-c3").codes });
      expect(page.signers[0]).toMatchObject({ signed: false, simulatedOnly: true });
      const r = await execute(w, page, p.owner);
      expect(r.status).toBe(409);
      expect(r.body.error).toBe("simulated_only");
      // A raw execution with everything else in place (the version accepted, the execution record stored in this
      // transaction) is refused by the database for the simulated signature alone (invariant 10, CG4); rolled back.
      const raw = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => {
        await c.query("savepoint s");
        try {
          const evidenceId = await rawAcceptAndRecord(c, { versionId: p.versionId, agreementId: agreement.id });
          return await attemptWithMessage(c, "update agreement set state = 'executed', execution_key = $1, acceptance_evidence_id = $2 where id = $3", [key("raw"), evidenceId, agreement.id]);
        } finally {
          await c.query("rollback to savepoint s");
        }
      });
      expect(raw).toBe("42501: every signer needs manual or live signature evidence; a simulated signature never executes an agreement (invariant 10)");
      expect((await w.pool.query("select a.state, v.state as version from agreement a join estimate_version v on v.id = a.version_id where a.id = $1", [agreement.id])).rows[0]).toEqual({
        state: "approved",
        version: "issued",
      });
    });
  });

  describe("FX15-d: a reminder waits for Owner/Admin review", () => {
    it("FX15-d1, d2: a reminder is a draft even for Owner/Admin; handoff answers not_reviewed until approved; an Estimator cannot", async () => {
      const q = await queuedSms();
      const [r] = await queue(w, {
        purpose: "reminder",
        versionId: q.versionId,
        agreementId: q.agreement.id,
        recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }],
        linkExpiresOn: await localDay(w, 5),
      });
      expect(r!.status).toBe(expected("FX15-d1").initialStatus);
      // Gates 2: the old not_reviewed stop is a warning; Acknowledge reviews and hands off in one step. Nothing is written until then.
      const early = await handoff(r!.id);
      expect(early.status).toBe(409);
      expect(early.body.error).toBe("acknowledge_required");
      expect(early.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.draft_not_reviewed"]);
      expect((await w.pool.query("select status from delivery where id = $1", [r!.id])).rows[0].status).toBe("draft");
      expect((await w.request(w.estimatorA, "POST", `/api/deliveries/${r!.id}/approve`, {})).status).toBe(403);
      expect((await w.request(w.estimatorA, "POST", "/api/deliveries", { idempotencyKey: key("d"), purpose: "reminder", versionId: q.versionId, agreementId: q.agreement.id, mode: "manual", recipients: [] })).status).toBe(403);
      const approve = await w.request(w.ownerA, "POST", `/api/deliveries/${r!.id}/approve`, {});
      expect(approve.status, JSON.stringify(approve.body)).toBe(200);
      expect(approve.body.delivery.status).toBe("queued");
      const h = await handoff(r!.id);
      expect(h.body.status).toBe("handed");
    });
  });

  describe("FX15-e: suppression", () => {
    it("FX15-e1: an opt_out outcome posted after queueing suppresses every channel, in person included", async () => {
      const q = await queuedSms();
      const [paper] = await queue(w, {
        purpose: "agreement",
        versionId: q.versionId,
        agreementId: q.agreement.id,
        recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }],
      });
      expect((await w.request(w.ownerA, "POST", `/api/projects/${q.projectId}/outcomes`, { kind: "opt_out", note: "Synthetic: asked not to be contacted" })).status).toBe(201);
      await expectSuppressed(q.delivery.id, expected("FX15-e1").suppressed as string);
      await expectSuppressed(paper!.id, "opted_out");
    });

    it("A29: an opt-out recorded on another job of the same person (or the same number) suppresses a queued text", async () => {
      const q = await queuedSms();
      const other = await approvedProject(w, false);
      // the same contact on a second job, and the opt-out is recorded there
      await w.pool.query("insert into project_contact (company_id, project_id, contact_id, role) values ($1, $2, $3, 'other')", [w.companyA, other.projectId, q.owner.contactId]);
      await w.pool.query("insert into encounter_outcome (company_id, project_id, kind, by_user_id) values ($1, $2, 'opt_out', $3)", [w.companyA, other.projectId, w.ownerA.userId]);
      await expectSuppressed(q.delivery.id, "opted_out");
      // the same number under another contact on another job
      const q2 = await queuedSms();
      const third = await approvedProject(w, false);
      const num = (await w.pool.query<{ normalized: string }>("select normalized from contact_point where id = $1", [q2.owner.phonePointId])).rows[0]!.normalized;
      const stranger = (await w.pool.query<{ id: string }>("insert into contact (company_id, name) values ($1, 'Same Number') returning id", [w.companyA])).rows[0]!.id;
      await w.pool.query("insert into contact_point (company_id, contact_id, kind, value, normalized, consent_text) values ($1, $2, 'phone', $3, $3, true)", [w.companyA, stranger, num]);
      await w.pool.query("insert into project_contact (company_id, project_id, contact_id, role) values ($1, $2, $3, 'owner')", [w.companyA, third.projectId, stranger]);
      await w.pool.query("insert into encounter_outcome (company_id, project_id, kind, by_user_id) values ($1, $2, 'opt_out', $3)", [w.companyA, third.projectId, w.ownerA.userId]);
      await expectSuppressed(q2.delivery.id, "opted_out");
    });

    it("FX15-e2: consent_text false gives no_channel_consent", async () => {
      const p = await approvedProject(w, false);
      const noText = await seedContact(w, w.companyA, p.projectId, "Robin Notext", "signer", { text: false });
      const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: noText.projectContactId }]);
      await erecordsConsent(w, noText, p.projectId, "sms");
      const [d] = await queue(w, {
        purpose: "agreement",
        versionId: p.versionId,
        agreementId: agreement.id,
        recipients: [{ projectContactId: noText.projectContactId, channel: "sms_carson_phone", contactPointId: noText.phonePointId }],
        linkExpiresOn: await localDay(w, 7),
      });
      await expectSuppressed(d!.id, expected("FX15-e2").suppressed as string);
    });

    it("FX15-e3: no e-records consent gives no_erecords_consent", async () => {
      const q = await queuedSms(w.ownerA, { consent: false });
      await expectSuppressed(q.delivery.id, expected("FX15-e3").suppressed as string);
    });

    it("FX15-e4: a reminder after cancellation gives agreement_cancelled", async () => {
      const r = await readyToExecute(w);
      const [rem] = await queue(w, {
        purpose: "reminder",
        versionId: r.versionId,
        agreementId: r.agreement.id,
        recipients: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
        linkExpiresOn: await localDay(w, 5),
      });
      expect((await w.request(w.ownerA, "POST", `/api/deliveries/${rem!.id}/approve`, {})).status).toBe(200);
      const ran = await execute(w, r.agreement, r.owner);
      expect(ran.status, JSON.stringify(ran.body)).toBe(200);
      const c = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/cancellation`, {
        customerSentAt: new Date(Date.now() - 600_000).toISOString(),
        receivedAt: new Date(Date.now() - 300_000).toISOString(),
        method: "hand_delivery",
        revision: ran.body.agreement.revision,
      });
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      await expectSuppressed(rem!.id, expected("FX15-e4").suppressed as string);
    });
  });

  // C.5 and F.4: a restart keeps every delivery's state; a handed row is never handed again by the new process.
  it("a new runtime on the same database keeps the handed row, and its second handoff answers 409 already_handed", async () => {
    const q = await queuedSms();
    expect((await handoff(q.delivery.id)).body.status).toBe("handed");
    const app = express();
    const listener = app.listen(0);
    await new Promise<void>((resolve) => listener.once("listening", () => resolve()));
    const baseURL = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
    const runtime = await startRuntime(w.pool, w.dbUrl, TEST_LOGIN_SECRET, { secret: randomBytes(32).toString("hex"), baseURL }, { blobs: localDiskStore(w.blobDir), engineSettings: syntheticFull("t13fx15") });
    app.use("/api", runtime.router);
    try {
      const res = await fetch(`${baseURL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: baseURL },
        body: JSON.stringify({ email: w.ownerA.email, password: w.ownerA.password }),
      });
      expect(res.status).toBe(200);
      const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      const page = await fetch(`${baseURL}/api/projects/${q.projectId}/deliveries`, { headers: { cookie, origin: baseURL } });
      const deliveries = (await page.json()) as { deliveries: Array<{ id: string; status: string; handed: unknown }> };
      expect(deliveries.deliveries.find((d) => d.id === q.delivery.id)).toMatchObject({ status: "handed", handed: expect.objectContaining({ userId: w.ownerA.userId }) });
      const again = await fetch(`${baseURL}/api/deliveries/${q.delivery.id}/handoff`, { method: "POST", headers: { cookie, origin: baseURL, "content-type": "application/json" }, body: "{}" });
      expect(again.status).toBe(409);
      expect(((await again.json()) as { error: string }).error).toBe("already_handed");
    } finally {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
      await endPool(runtime.requests);
      await endPool(runtime.authPool);
    }
  });
});

/** A second Owner/Admin in company A, invited and signed in through the API. */
async function extraOwner(w: World): Promise<Member> {
  const email = `owner2-${randomBytes(4).toString("hex")}@company-a.test`;
  const invited = await w.request(w.ownerA, "POST", "/api/members", { email, name: "Second Owner", role: "owner_admin" });
  expect(invited.status, JSON.stringify(invited.body)).toBe(201);
  const password = `Rooftec-test-${randomBytes(8).toString("hex")}`;
  const reset = await fetch(`${w.baseURL}/api/auth/reset-password`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: w.baseURL },
    body: JSON.stringify({ token: invited.body.setPasswordToken, newPassword: password }),
  });
  expect(reset.status).toBe(200);
  const signed = await signIn(w, email, password);
  expect(signed.status).toBe(200);
  return { email, password, userId: invited.body.member.user_id, membershipId: invited.body.member.id, cookie: signed.cookie };
}
