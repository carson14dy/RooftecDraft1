import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import {
  approvedProject,
  attemptWithMessage,
  erecordsConsent,
  execute,
  localDay,
  prepareAgreement,
  queue,
  readyToExecute,
  setS49,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { CASH, ODD_PRICES, accept, addPrices, approved, key, newOption, prepared, syntheticFull } from "./quote-helpers";

// Review items DG1 and F42 (T13). DG1: once another version of the project is accepted (F-A), a drafted reminder of
// another version is not reviewed into the queue, by the route or by the database. F42: delivery_recheck() (CG5) is the
// database's own copy of the pre-send check; each reason is proven by raw SQL as Owner/Admin on the request login,
// where the route's domain recheck cannot suppress first.

describe.skipIf(!hasDatabase)("T13 review: DG1 and F42", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13dg1f42") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  const asOwner = <T>(fn: (c: Parameters<Parameters<typeof withTenant>[2]>[0]) => Promise<T>) =>
    withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);

  async function draftReminder() {
    const q = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
    const r = await w.request(w.ownerA, "POST", "/api/deliveries", {
      idempotencyKey: key("rem"),
      mode: "manual",
      purpose: "reminder",
      versionId: q.versionId,
      agreementId: agreement.id,
      recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const reminder = r.body.deliveries[0];
    expect(reminder.status).toBe("draft");
    return { ...q, agreement, reminder };
  }

  const statusOf = async (id: string) => (await w.pool.query("select status from delivery where id = $1", [id])).rows[0].status as string;

  describe("DG1: no review into the queue once another version is accepted (F-A)", () => {
    it("control: with no accepted version, approve gives 200 queued", async () => {
      const p = await draftReminder();
      const ok = await w.request(w.ownerA, "POST", `/api/deliveries/${p.reminder.id}/approve`, {});
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.delivery.status).toBe("queued");
    });

    it("the route warns (acknowledge_required) and raw SQL refuses draft -> queued after another version is accepted; the row stays draft", async () => {
      const p = await draftReminder();
      const option = await newOption(w, w.ownerA, p.projectId, "Synthetic option 2");
      const other = await prepared(w, w.ownerA, p.projectId, { pricing: CASH, optionId: option });
      await approved(w, w.ownerA, other.version.id);
      const acc = await accept(w, w.ownerA, other.version.id);
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);

      const r = await w.request(w.ownerA, "POST", `/api/deliveries/${p.reminder.id}/approve`, {});
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      expect(await statusOf(p.reminder.id)).toBe("draft");

      const raw = await asOwner((c) => attemptWithMessage(c, "update delivery set status = 'queued' where id = $1", [p.reminder.id]));
      expect(raw).toMatch(/^RT409: version_accepted/);
      expect(await statusOf(p.reminder.id)).toBe("draft");
    });
  });

  describe("F42: delivery_recheck() reasons by raw SQL (CG5)", () => {
    const MOVE_SENT = "update delivery set status = 'sent' where id = $1";
    const MOVE_HANDED = "update delivery set status = 'handed', message_text = 'x', message_sha256 = encode(sha256('x'::bytea), 'hex') where id = $1";

    /** An approved project with an agreement, consent for SMS, and one queued delivery of the shape asked. */
    async function queued(shape: "agreement_in_person" | "quote_in_person" | "agreement_sms") {
      const p = await approvedProject(w, false);
      const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await erecordsConsent(w, p.owner, p.projectId, "sms");
      const recipient =
        shape === "agreement_sms"
          ? { projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }
          : { projectContactId: p.owner.projectContactId, channel: "in_person" };
      const [d] = await queue(w, {
        purpose: shape === "quote_in_person" ? "quote" : "agreement",
        versionId: p.versionId,
        ...(shape === "quote_in_person" ? {} : { agreementId: agreement.id }),
        recipients: [recipient],
        ...(shape === "agreement_sms" ? { linkExpiresOn: await localDay(w, 7) } : {}),
      });
      return { ...p, agreement, delivery: d! };
    }

    /** The raw move the database checks, then confirms the row did not move. */
    async function refused(id: string, statement: string, reason: string) {
      const raw = await asOwner((c) => attemptWithMessage(c, statement, [id]));
      expect(raw).toBe(`RT409: ${reason}: the pre-send check failed (CG5), so this delivery is not ${statement === MOVE_SENT ? "sent" : "handed off"}`);
      expect(await statusOf(id)).toBe("queued");
    }

    /** A statement run as the superuser with triggers off for this session only (the conditions the app's own routes forbid or log). */
    async function replica(statement: string, params: unknown[]) {
      const c = await w.pool.connect();
      try {
        await c.query("set session_replication_role = replica");
        await c.query(statement, params);
      } finally {
        await c.query("reset session_replication_role");
        c.release();
      }
    }

    const cases: Array<{ reason: string; shape: "agreement_in_person" | "quote_in_person" | "agreement_sms"; move: string; condition: (p: Awaited<ReturnType<typeof queued>>) => Promise<void> }> = [
      {
        reason: "opted_out",
        shape: "agreement_in_person",
        move: MOVE_SENT,
        condition: async (p) => {
          await w.pool.query("insert into encounter_outcome (company_id, project_id, kind, by_user_id) values ($1, $2, 'opt_out', $3)", [w.companyA, p.projectId, w.ownerA.userId]);
        },
      },
      {
        reason: "no_erecords_consent",
        shape: "agreement_sms",
        move: MOVE_HANDED,
        condition: async (p) => {
          await replica("delete from evidence where company_id = $1 and kind = 'e_records_consent' and subject_id = $2", [w.companyA, p.owner.projectContactId]);
        },
      },
      {
        reason: "recipient_changed",
        shape: "agreement_sms",
        move: MOVE_HANDED,
        condition: async (p) => {
          await w.pool.query("update contact_point set normalized = $2 where id = $1", [p.owner.phonePointId, "6055559999"]);
        },
      },
      {
        reason: "no_channel_consent",
        shape: "agreement_sms",
        move: MOVE_HANDED,
        condition: async (p) => {
          await w.pool.query("update contact_point set consent_text = false where id = $1", [p.owner.phonePointId]);
        },
      },
      {
        reason: "superseded",
        shape: "quote_in_person",
        move: MOVE_SENT,
        condition: async (p) => {
          await prepared(w, w.ownerA, p.projectId, { pricing: CASH });
        },
      },
    ];

    for (const k of cases) {
      it(`${k.reason}: the database refuses the ${k.move === MOVE_SENT ? "in-person send" : "handoff"} after the condition arises`, async () => {
        const p = await queued(k.shape);
        await k.condition(p);
        await refused(p.delivery.id, k.move, k.reason);
      });
    }

    it("agreement_cancelled: an executed copy queued in person, then the customer cancels", async () => {
      const r = await readyToExecute(w);
      const ran = await execute(w, r.agreement, r.owner);
      expect(ran.status, JSON.stringify(ran.body)).toBe(200);
      const copy = (await w.pool.query("select id, status from delivery where agreement_id = $1 and purpose = 'executed_copy'", [r.agreement.id])).rows[0];
      expect(copy.status).toBe("queued");
      const c = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        revision: ran.body.agreement.revision,
      });
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      await refused(copy.id, MOVE_SENT, "agreement_cancelled");
    });
  });
});
