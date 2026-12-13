import { randomBytes } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ownerReadsAllCompanies } from "../../server/owner-reach";
import { erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms } from "./agreement-helpers";
import { buildRoof, hasDatabase, type World } from "./helpers";
import { executedAt, ledger, paymentApiWorld } from "./payment-api-helpers";
import { CASH, approved, key, newOption, oneSection, prepared } from "./quote-helpers";

// T14 review, core-misc: F9 (the work-day route takes the agreement lock), F18 (the Agreement page's Payments line reads
// the executed-or-cancelled agreement), F11 (the start-up resumer needs an owner that reads across companies).

describe.skipIf(!hasDatabase)("T14 review: core misc", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14cm");
  });
  afterAll(async () => {
    await w?.close?.();
  });

  const post = (agreementId: string, body: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/agreements/${agreementId}/work-days`, body);
  const dayOf = async (agreementId: string) =>
    (await w.pool.query<{ d: string }>("select to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') as d from agreement where id = $1", [agreementId])).rows[0]!.d;

  it("F9 concurrent: eight identical work-day posts give one 201 and seven replays", async () => {
    const e = await executedAt(w, "10000.00");
    const day = await dayOf(e.agreementId);
    const k = key("wd");
    const rs = await Promise.all(Array.from({ length: 8 }, () => post(e.agreementId, { idempotencyKey: k, day })));
    expect(rs.map((r) => r.status).sort(), JSON.stringify(rs.map((r) => r.body))).toEqual([200, 200, 200, 200, 200, 200, 200, 201]);
    expect(rs.filter((r) => r.status === 200).every((r) => r.body.replayed === true)).toBe(true);
    expect((await w.pool.query("select 1 from work_day where agreement_id = $1", [e.agreementId])).rowCount).toBe(1);
  });

  it("F9 concurrent: eight corrections of one work day give one 201 and seven already_corrected", async () => {
    const e = await executedAt(w, "10000.00");
    const day = await dayOf(e.agreementId);
    const first = await post(e.agreementId, { idempotencyKey: key("wd"), day });
    expect(first.status).toBe(201);
    const rs = await Promise.all(Array.from({ length: 8 }, () => post(e.agreementId, { idempotencyKey: key("wd"), day, correctsId: first.body.workDay.id })));
    expect(rs.map((r) => r.status).sort(), JSON.stringify(rs.map((r) => r.body))).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.error === "already_corrected")).toBe(true);
    expect((await w.pool.query("select 1 from work_day where agreement_id = $1", [e.agreementId])).rowCount).toBe(2);
  });

  it("F18: the Agreement page's Payments line is the executed agreement's when a newer option's agreement is only approved", async () => {
    const built = await buildRoof(w, w.ownerA, "18 Synthetic Options Way", oneSection("2200", "6.00"), w.ownerA);
    const owner = await seedContact(w, w.companyA, built.projectId, "Pat Options", "owner");
    const v1 = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "10000.00" } });
    await approved(w, w.ownerA, v1.version.id);
    const optionB = await newOption(w, w.ownerA, built.projectId, "Second option");
    const v2 = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "12000.00" }, optionId: optionB });
    await approved(w, w.ownerA, v2.version.id);
    await erecordsConsent(w, owner, built.projectId, "sms");
    const signed = [];
    for (const v of [v1, v2]) {
      const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: owner.projectContactId }]);
      await sendAgreementSms(w, { versionId: v.version.id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
      const sig = await recordSignature(w, agreement, owner);
      expect(sig.status, JSON.stringify(sig.body)).toBe(201);
      signed.push(await oralNotice(w, agreement.id, sig.body.agreement.revision));
    }
    const ran1 = await execute(w, signed[0]!, owner);
    expect(ran1.status, JSON.stringify(ran1.body)).toBe(200);
    const ran2 = await execute(w, signed[1]!, owner);
    expect(ran2.status).toBe(409);
    expect(ran2.body.error).toBe("another_version_accepted");

    const page = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/agreement`);
    expect(page.status).toBe(200);
    const pay = await ledger(w, built.projectId);
    expect(pay.body.agreement.id).toBe(signed[0]!.id);
    expect(page.body.payments, JSON.stringify(page.body.payments)).toEqual({ collected: pay.body.summary.collected, outstanding: pay.body.summary.outstanding, refunded: pay.body.summary.refunded, reversed: pay.body.summary.reversed, state: "executed" });
    expect(page.body.payments.outstanding).toBe("10000.00");
    const crew = await w.request(w.crewA, "GET", `/api/projects/${built.projectId}/agreement`);
    expect(crew.status).toBe(403);
  });

  describe("F11: ownerReadsAllCompanies", () => {
    const role = `t14rv_owner_${randomBytes(4).toString("hex")}`;
    const password = randomBytes(12).toString("hex");
    let limited: pg.Pool | null = null;
    beforeAll(async () => {
      await w.pool.query(`create role ${role} login password '${password}' nosuperuser nobypassrls`);
      const url = new URL(w.dbUrl);
      url.username = role;
      url.password = password;
      limited = new pg.Pool({ connectionString: url.toString(), max: 1 });
    });
    afterAll(async () => {
      if (limited) {
        limited.on("error", () => {});
        await limited.end();
      }
      await w.pool.query(`drop role if exists ${role}`);
    });

    it("is true for the superuser owner and false for a plain login", async () => {
      expect(await ownerReadsAllCompanies(w.pool)).toBe(true);
      expect(await ownerReadsAllCompanies(limited!)).toBe(false);
    });

    it("confirms the premise: inbound_event forces row level security", async () => {
      const { rows } = await w.pool.query("select relrowsecurity, relforcerowsecurity from pg_class where relname = 'inbound_event'");
      expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    });
  });
});
