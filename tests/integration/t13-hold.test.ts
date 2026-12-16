import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { PACK_48, agreementOf, backdateExecution, execute, readyToExecute, recordSignature } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// The order hold (T13; S32, CLK-6, CLK-7, plan section 9). Orders stay held until the computed release; with CLK-6
// unset the release is unknown, and the only way out is an Owner override after both windows end, with the oral notice
// and every acknowledgment on record. The override never shortens a window. Backdating runs in the test database only.

const code = async (p: Promise<unknown>) => p.then(() => "no error", (e: { code?: string }) => String(e.code));

describe.skipIf(!hasDatabase)("T13: the order hold, with the real rules pack (CLK-6 unset)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13h") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    const company = await w.request(w.ownerA, "GET", "/api/company");
    await w.request(w.ownerA, "PATCH", "/api/company", { name: company.body.name, revision: company.body.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" });
    await w.request(w.ownerA, "PUT", "/api/company/legal", { companyPhone: "605-555-0100" });
  });
  afterAll(async () => w?.close());

  it("holds orders while the windows are open: release 409 hold_active, override 409 acknowledge_required (windows_open), a raw update with no acknowledgement refused, the acknowledged override goes ahead", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const a = ran.body.agreement;
    expect(a.hold).toMatchObject({ status: "held", canOverride: false });
    expect(a.hold.reasons).toEqual(["windows_open", "mail_grace_unset"]);
    const plain = await w.request(w.ownerA, "POST", `/api/agreements/${a.id}/release-hold`, { revision: a.revision });
    expect(plain.status).toBe(409);
    expect(plain.body).toMatchObject({ error: "hold_active", reasons: ["windows_open", "mail_grace_unset"] });
    const override = await w.request(w.ownerA, "POST", `/api/agreements/${a.id}/release-hold`, { revision: a.revision, override: { reason: "Synthetic: customer asked to start" } });
    expect(override.status).toBe(409);
    expect(override.body.error).toBe("acknowledge_required");
    expect(override.body.warnings.map((x: { key: string }) => x.key)).toEqual(["legal.hold.windows_open"]);
    expect(await code(withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
      c.query("update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'Synthetic' where id = $1", [a.id]),
    ))).toBe("RT409");
    expect((await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/order-gate`)).body).toEqual({
      allowed: false,
      releaseAt: "mail grace is not set (CLK-6)",
      reasons: ["windows_open", "mail_grace_unset"],
    });
    // Legal 1: with the warning acknowledged the override goes ahead; the clock rows are as they were and the press is in the job's history.
    const clocks = async () => (await w.pool.query("select kind, due_at, unknown_reason from deadline_clock where agreement_id = $1 order by kind", [a.id])).rows;
    const before = await clocks();
    const ok = await w.request(w.ownerA, "POST", `/api/agreements/${a.id}/release-hold`, {
      revision: a.revision,
      override: { reason: "Synthetic: customer asked to start" },
      acknowledge: override.body.warnings.map((x: { fingerprint: string }) => x.fingerprint),
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.agreement.hold).toMatchObject({ status: "released", released: { kind: "owner_override" } });
    expect(await clocks()).toEqual(before);
    const history = await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/history`);
    expect(JSON.stringify(history.body)).toContain("Warning acknowledged");
  });

  it("after both windows end: a plain release answers mail_grace_unset; the override with a reason releases and is audited", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    await backdateExecution(w, r.agreement.id, 30);
    const page = await agreementOf(w, r.projectId);
    expect(page.agreement.hold).toMatchObject({ status: "held", reasons: ["mail_grace_unset"], canOverride: true });
    const rev = page.agreement.revision;
    const plain = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: rev });
    expect(plain.status).toBe(409);
    expect(plain.body.error).toBe("mail_grace_unset");
    // A raw computed release is refused by the database too.
    expect(await code(withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
      c.query("update agreement set hold_release_kind = 'computed_time' where id = $1", [r.agreement.id]),
    ))).toBe("RT409");
    const ok = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: rev, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.agreement.hold).toMatchObject({ status: "released", released: { kind: "owner_override", overrideReason: "Synthetic: both windows ended; mail grace is not set" } });
    const { rows } = await w.pool.query("select hold_released_at = work_commenced_at as same, hold_released_by from agreement where id = $1", [r.agreement.id]);
    expect(rows[0]).toEqual({ same: true, hold_released_by: w.ownerA.userId });
    const { rows: audit } = await w.pool.query(
      "select actor_user_id, after ->> 'hold_override_reason' as reason from audit_event where table_name = 'agreement' and record_id = $1 and after ->> 'hold_release_kind' = 'owner_override'",
      [r.agreement.id],
    );
    expect(audit).toEqual([{ actor_user_id: w.ownerA.userId, reason: "Synthetic: both windows ended; mail grace is not set" }]);
    // The order gate and order_hold_allows() agree.
    expect((await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/order-gate`)).body).toEqual({ allowed: true, releaseAt: "released", reasons: [] });
    expect((await w.pool.query("select order_hold_allows($1, $2) as ok", [w.companyA, r.projectId])).rows[0].ok).toBe(true);
    // A second release answers 409.
    const again = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: ok.body.agreement.revision, override: { reason: "Synthetic" } });
    expect(again.body.error).toBe("already_released");
  });

  it("a missing oral notice or acknowledgment asks to acknowledge with an override, then goes ahead", async () => {
    // An oral notice recorded after execution: moved there in the test database only, with the triggers set aside.
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status).toBe(200);
    await backdateExecution(w, r.agreement.id, 30);
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query("update agreement set oral_notice_at = executed_at + interval '1 minute' where id = $1", [r.agreement.id]);
      await c.query("commit");
    } finally {
      c.release();
    }
    const page = await agreementOf(w, r.projectId);
    expect(page.agreement.hold.reasons).toContain("oral_notice_missing");
    expect(page.agreement.hold.canOverride).toBe(false);
    const o = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic" } });
    expect(o.status).toBe(409);
    expect(o.body.error).toBe("acknowledge_required");
    expect(o.body.warnings.map((x: { key: string }) => x.key)).toEqual(["legal.hold.oral_notice_missing"]);
    const o1 = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, {
      revision: page.agreement.revision,
      override: { reason: "Synthetic" },
      acknowledge: o.body.warnings.map((x: { fingerprint: string }) => x.fingerprint),
    });
    expect(o1.status, JSON.stringify(o1.body)).toBe(200);

    // No acknowledgment: a signature recorded without one.
    const s = await readyToExecuteNoAck(w);
    const ran2 = await execute(w, s.agreement, s.owner);
    expect(ran2.status, JSON.stringify(ran2.body)).toBe(200);
    await backdateExecution(w, s.agreement.id, 30);
    const page2 = await agreementOf(w, s.projectId);
    expect(page2.agreement.hold.reasons).toEqual(["mail_grace_unset", "acknowledgment_missing"]);
    const o2 = await w.request(w.ownerA, "POST", `/api/agreements/${s.agreement.id}/release-hold`, { revision: page2.agreement.revision, override: { reason: "Synthetic" } });
    expect(o2.body.error).toBe("acknowledge_required");
    expect(o2.body.warnings.map((x: { key: string }) => x.key)).toEqual(["legal.hold.acknowledgment_missing"]);
    const o3 = await w.request(w.ownerA, "POST", `/api/agreements/${s.agreement.id}/release-hold`, {
      revision: page2.agreement.revision,
      override: { reason: "Synthetic" },
      acknowledge: o2.body.warnings.map((x: { fingerprint: string }) => x.fingerprint),
    });
    expect(o3.status, JSON.stringify(o3.body)).toBe(200);
  });
});

/** As readyToExecute, with the signature's acknowledgment left out. */
async function readyToExecuteNoAck(w: World) {
  const { approvedProject, erecordsConsent, localDay, oralNotice, prepareAgreement, sendAgreementSms } = await import("./agreement-helpers");
  const p = await approvedProject(w, false);
  const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
  await erecordsConsent(w, p.owner, p.projectId, "sms");
  await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
  const sig = await recordSignature(w, agreement, p.owner, { noticeAcknowledgedAt: null });
  expect(sig.status, JSON.stringify(sig.body)).toBe(201);
  return { ...p, agreement: await oralNotice(w, agreement.id, sig.body.agreement.revision) };
}

describe.skipIf(!hasDatabase)("T13: the order hold, with a synthetic 48-hour mail grace (tests only)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13h48"), rulesPack: PACK_48 });
    await addPrices(w, w.ownerA, ODD_PRICES);
    const company = await w.request(w.ownerA, "GET", "/api/company");
    await w.request(w.ownerA, "PATCH", "/api/company", { name: company.body.name, revision: company.body.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" });
    await w.request(w.ownerA, "PUT", "/api/company/legal", { companyPhone: "605-555-0100" });
  });
  afterAll(async () => w?.close());

  it("puts the release at the FTC end plus 48 h, holds before it, and releases at the computed time after it", async () => {
    const r = await readyToExecute(w);
    expect(r.agreement.rulesPack.version).toBe("synthetic-t13");
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const { rows } = await w.pool.query(
      `select h.due_at = greatest(s.due_at, f.due_at) + interval '48 hours' as at_grace, f.due_at > s.due_at as ftc_later
         from deadline_clock h join deadline_clock s on s.agreement_id = h.agreement_id and s.kind = 'sd_signing'
         join deadline_clock f on f.agreement_id = h.agreement_id and f.kind = 'ftc' where h.agreement_id = $1 and h.kind = 'hold'`,
      [r.agreement.id],
    );
    expect(rows[0]).toEqual({ at_grace: true, ftc_later: true });
    const held = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: ran.body.agreement.revision });
    expect(held.body.error).toBe("hold_active");
    await backdateExecution(w, r.agreement.id, 30);
    const page = await agreementOf(w, r.projectId);
    expect(page.agreement.hold).toMatchObject({ status: "releasable" });
    const ok = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: page.agreement.revision });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.agreement.hold.released.kind).toBe("computed_time");
    expect((await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/order-gate`)).body.allowed).toBe(true);
    expect((await w.pool.query("select order_hold_allows($1, $2) as ok", [w.companyA, r.projectId])).rows[0].ok).toBe(true);
  });
});
