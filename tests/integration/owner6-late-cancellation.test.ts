import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  type SeededContact,
  agreementOf,
  approvedProject,
  attemptWithMessage,
  backdateExecution,
  erecordsConsent,
  execute,
  localDay,
  oralNotice,
  prepareAgreement,
  recordSignature,
  sendAgreementSms,
  setS49,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import { syntheticFull } from "./quote-helpers";

// owner6 (migration 230): a customer's notice sent after every cancellation window shown to have ended is a late cancellation request, not a
// cancellation. The Owner releases (the agreement is cancelled through the cancellation's own writes) or holds. Synthetic data only.

describe.skipIf(!hasDatabase)("owner6: a late cancellation notice becomes a request the Owner decides", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("owner6") });
    await setS49(w);
  });
  afterAll(async () => w?.close());

  /** An executed agreement (storm and insurance answered as given; unanswered is unknown), optionally moved `backdate` days into the past. */
  async function executed(answers: { stormAnswer?: "yes" | "no"; insuranceAnswer?: "yes" | "no" }, backdate = 0) {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }], answers);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, p.owner);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
    const ran = await execute(w, noticed, p.owner as SeededContact);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    if (backdate > 0) await backdateExecution(w, agreement.id, backdate);
    const page = await agreementOf(w, p.projectId);
    return { projectId: p.projectId, id: agreement.id as string, revision: page.agreement.revision as number };
  }
  const NO_STORM = { stormAnswer: "no", insuranceAnswer: "no" } as const;
  const times = () => ({ customerSentAt: new Date(Date.now() - 3600_000).toISOString(), receivedAt: new Date(Date.now() - 1800_000).toISOString() });
  const cancel = (id: string, revision: number, over: Record<string, unknown> = {}) =>
    w.request(w.ownerA, "POST", `/api/agreements/${id}/cancellation`, { ...times(), method: "email", revision, ...over });
  const decide = (id: string, requestId: string, body: Record<string, unknown>, m = w.ownerA) =>
    w.request(m, "POST", `/api/agreements/${id}/cancellation-requests/${requestId}/decision`, body);
  const counts = async (id: string) =>
    (
      await w.pool.query<{ refund: number; requests: number; decisions: number }>(
        `select (select count(*) from deadline_clock where agreement_id = $1 and kind = 'refund')::int as refund,
                (select count(*) from cancellation_request where agreement_id = $1)::int as requests,
                (select count(*) from cancellation_decision d join cancellation_request r on r.id = d.request_id where r.agreement_id = $1)::int as decisions`,
        [id],
      )
    ).rows[0]!;

  it("a notice sent inside a window cancels exactly as today and records no request", async () => {
    const a = await executed(NO_STORM);
    const r = await cancel(a.id, a.revision);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.agreement.state).toBe("cancelled");
    expect(r.body.lateRequest).toBeUndefined();
    expect(r.body.agreement.cancellationRequests).toEqual([]);
    expect(await counts(a.id)).toEqual({ refund: 1, requests: 0, decisions: 0 });
  });

  it("a late notice on a job with no storm or insurance is stored as a request: the agreement stays executed, with no refund clock", async () => {
    const a = await executed(NO_STORM, 30);
    const r = await cancel(a.id, a.revision, { note: "Synthetic: letter arrived after the windows" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.agreement.state).toBe("executed");
    expect(r.body.agreement.revision).toBe(a.revision);
    expect(r.body.agreement.cancellation).toBeNull();
    expect(r.body.lateRequest).toMatchObject({ why: "sent_after_both_windows", method: "email", note: "Synthetic: letter arrived after the windows", insurerDenial: null, decisions: [] });
    expect(r.body.agreement.cancellationRequests).toHaveLength(1);
    expect(await counts(a.id)).toEqual({ refund: 0, requests: 1, decisions: 0 });
    // the page reads it for the Owner
    const page = await agreementOf(w, a.projectId);
    expect(page.agreement.cancellationRequests[0]).toMatchObject({ id: r.body.lateRequest.id, why: "sent_after_both_windows" });
  });

  it("refuses a second request while one has no decision (409), allows one after a hold, and refuses a decision from another company, role or revision", async () => {
    const a = await executed(NO_STORM, 30);
    const first = await cancel(a.id, a.revision);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const id1 = first.body.lateRequest.id as string;
    const second = await cancel(a.id, a.revision);
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("request_pending");
    expect((await counts(a.id)).requests).toBe(1);

    expect((await decide(a.id, id1, { decision: "hold", revision: a.revision }, w.estimatorA)).status).toBe(403);
    expect((await decide(a.id, id1, { decision: "hold", revision: a.revision }, w.crewA)).status).toBe(403);
    expect((await decide(a.id, id1, { decision: "hold", revision: a.revision }, w.ownerB)).status).toBe(404);
    expect((await decide(a.id, id1, { decision: "hold", revision: a.revision + 1 })).body.error).toBe("stale_revision");
    expect((await decide(a.id, id1, { decision: "keep", revision: a.revision })).status).toBe(400);
    expect((await decide(a.id, id1, { decision: "hold", costsKeptCents: "100", revision: a.revision })).status).toBe(400);
    expect((await decide(a.id, "00000000-0000-4000-8000-000000000000", { decision: "hold", revision: a.revision })).status).toBe(404);

    const held = await decide(a.id, id1, { decision: "hold", note: "Synthetic: holding to the contract", revision: a.revision });
    expect(held.status, JSON.stringify(held.body)).toBe(200);
    expect(held.body.agreement.state).toBe("executed");
    expect(held.body.agreement.cancellationRequests[0].decisions).toMatchObject([{ decision: "hold", costsKeptCents: null, note: "Synthetic: holding to the contract" }]);
    expect(await counts(a.id)).toEqual({ refund: 0, requests: 1, decisions: 1 });
    // a second hold (a retried click) is refused and adds no row
    expect((await decide(a.id, id1, { decision: "hold", revision: a.revision })).body.error).toBe("already_held");
    expect(await counts(a.id)).toEqual({ refund: 0, requests: 1, decisions: 1 });

    // a held request counts as decided: a new request is allowed
    const again = await cancel(a.id, a.revision);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.agreement.cancellationRequests).toHaveLength(2);
    expect(again.body.lateRequest.id).not.toBe(id1);
  });

  it("a held request may be released later: the agreement is cancelled with the refund clock, the costs kept are recorded, and no further decision is taken", async () => {
    const a = await executed(NO_STORM, 30);
    const made = await cancel(a.id, a.revision, { note: "Synthetic: signed letter" });
    const rid = made.body.lateRequest.id as string;
    expect((await decide(a.id, rid, { decision: "hold", revision: a.revision })).status).toBe(200);
    const released = await decide(a.id, rid, { decision: "release", costsKeptCents: "125000", note: "Synthetic: documented restocking", revision: a.revision });
    expect(released.status, JSON.stringify(released.body)).toBe(200);
    const ag = released.body.agreement;
    expect(ag.state).toBe("cancelled");
    expect(ag.cancellation).toMatchObject({ refundLabel: "pending counsel", orders: "Orders permanently blocked", note: "Synthetic: signed letter", method: "email" });
    expect(ag.cancellation.refundDueBy.known).toBe(true);
    expect(ag.cancellationRequests[0].decisions.map((d: { decision: string }) => d.decision)).toEqual(["hold", "release"]);
    expect(ag.cancellationRequests[0].decisions[1]).toMatchObject({ costsKeptCents: "125000", note: "Synthetic: documented restocking" });
    const { rows } = await w.pool.query(
      `select k.created_xact = a.cancelled_xact as same, a.cancellation_sent_at = r.sent_at as sent_same, a.cancellation_received_at = r.received_at as received_same,
              to_char(k.due_local_day, 'YYYY-MM-DD') = to_char(a.refund_due_by, 'YYYY-MM-DD') as due_same
         from deadline_clock k join agreement a on a.id = k.agreement_id join cancellation_request r on r.agreement_id = a.id where a.id = $1 and k.kind = 'refund'`,
      [a.id],
    );
    expect(rows).toEqual([{ same: true, sent_same: true, received_same: true, due_same: true }]);
    expect(await counts(a.id)).toEqual({ refund: 1, requests: 1, decisions: 2 });
    // The job's History lists the request and both decisions for the Owner, and never a stored value: no kept-costs figure.
    const hist = await w.request(w.ownerA, "GET", `/api/projects/${a.projectId}/history`);
    expect(hist.status, JSON.stringify(hist.body)).toBe(200);
    const text = JSON.stringify(hist.body);
    expect(text).toContain("Late cancellation request");
    expect(text).toContain("Late cancellation decision");
    expect(text).not.toContain("125000");
    expect(text).not.toContain("1,250.00");
    // Sales see no money-kind row (the decision may carry the costs kept), and no figure either.
    const sales = await w.request(w.estimatorA, "GET", `/api/projects/${a.projectId}/history`);
    expect(JSON.stringify(sales.body)).not.toContain("Late cancellation decision");
    expect(JSON.stringify(sales.body)).not.toContain("125000");
    // released: no further decision, and no new request on a cancelled agreement
    const more = await decide(a.id, rid, { decision: "hold", revision: ag.revision });
    expect(more.status).toBe(409);
    expect((await cancel(a.id, ag.revision)).body.error).toBe("not_executed");
  });

  it("a release with no costs stated records null, never 0", async () => {
    const a = await executed(NO_STORM, 30);
    const rid = (await cancel(a.id, a.revision)).body.lateRequest.id as string;
    const r = await decide(a.id, rid, { decision: "release", revision: a.revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.agreement.cancellationRequests[0].decisions[0].costsKeptCents).toBeNull();
    const { rows } = await w.pool.query("select costs_kept_cents from cancellation_decision d join cancellation_request r on r.id = d.request_id where r.agreement_id = $1", [a.id]);
    expect(rows).toEqual([{ costs_kept_cents: null }]);
  });

  it("a late notice on a job whose storm answers are unknown, or storm or insurance, cancels as today unless the Owner states no denial", async () => {
    const unknown = await executed({}, 30);
    const u = await cancel(unknown.id, unknown.revision);
    expect(u.status, JSON.stringify(u.body)).toBe(200);
    expect(u.body.agreement.state).toBe("cancelled");
    expect(await counts(unknown.id)).toEqual({ refund: 1, requests: 0, decisions: 0 });

    const storm = await executed({ stormAnswer: "yes", insuranceAnswer: "no" }, 30);
    const denied = await cancel(storm.id, storm.revision, { insurerDenial: "denied_within_72_hours" });
    expect(denied.status, JSON.stringify(denied.body)).toBe(200);
    expect(denied.body.agreement.state).toBe("cancelled");

    const storm2 = await executed({ stormAnswer: "yes", insuranceAnswer: "no" }, 30);
    const stated = await cancel(storm2.id, storm2.revision, { insurerDenial: "none_within_72_hours" });
    expect(stated.status, JSON.stringify(stated.body)).toBe(200);
    expect(stated.body.agreement.state).toBe("executed");
    expect(stated.body.lateRequest).toMatchObject({ why: "sent_after_both_windows_no_insurer_denial", insurerDenial: "none_within_72_hours" });

    const insured = await executed({ stormAnswer: "no", insuranceAnswer: "yes" }, 30);
    const plain = await cancel(insured.id, insured.revision);
    expect(plain.body.agreement.state).toBe("cancelled");

    expect((await cancel(unknown.id, unknown.revision, { insurerDenial: "maybe" })).status).toBe(400);
  });

  it("a mailed notice with an unreadable postmark cancels, even sent late", async () => {
    const a = await executed(NO_STORM, 30);
    const r = await cancel(a.id, a.revision, { method: "mail", postmark: "unreadable", customerSentAt: undefined });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.agreement.state).toBe("cancelled");
    expect((await counts(a.id)).requests).toBe(0);
  });

  it("the tables refuse update, delete and truncate, and another company reads none of it", async () => {
    const a = await executed(NO_STORM, 30);
    const rid = (await cancel(a.id, a.revision)).body.lateRequest.id as string;
    expect((await decide(a.id, rid, { decision: "hold", revision: a.revision })).status).toBe(200);
    for (const t of ["cancellation_request", "cancellation_decision"]) {
      // truncate names both tables: truncating the request table alone is refused first by its foreign key from the decision table.
      for (const sql of [`update ${t} set company_id = company_id`, `delete from ${t}`, "truncate cancellation_request, cancellation_decision"]) {
        await expect(w.pool.query(sql), `${t}: ${sql}`).rejects.toThrow(/append|only|not allowed|refus/i);
      }
      const msgs = await asMember(w, w.ownerA, async (c) => [
        await attemptWithMessage(c, `update ${t} set company_id = company_id`),
        await attemptWithMessage(c, `delete from ${t}`),
      ]);
      for (const m of msgs) expect(m, t).not.toBe("no error");
    }
    await asMember(w, w.ownerB, async (c) => {
      expect((await c.query("select 1 from cancellation_request")).rowCount).toBe(0);
      expect((await c.query("select 1 from cancellation_decision")).rowCount).toBe(0);
    });
    await asMember(w, w.ownerA, async (c) => {
      expect((await c.query("select 1 from cancellation_request where agreement_id = $1", [a.id])).rowCount).toBe(1);
    });
  });

  it("the database refuses a negative cost kept, a cost on a hold, a release that did not cancel, and a request on an agreement that is not executed", async () => {
    const a = await executed(NO_STORM, 30);
    const rid = (await cancel(a.id, a.revision)).body.lateRequest.id as string;
    const insert = (decision: string, costs: string | null) => ({
      sql: "insert into cancellation_decision (company_id, request_id, decision, costs_kept_cents) values (app_company_id(), $1, $2, $3::bigint)",
      params: [rid, decision, costs],
    });
    await asMember(w, w.ownerA, async (c) => {
      for (const [d, costs] of [["release", "-1"], ["hold", "5"], ["release", null]] as const) {
        const q = insert(d, costs);
        expect(await attemptWithMessage(c, q.sql, q.params), `${d} ${costs}`).not.toBe("no error");
      }
    });
    await asMember(w, w.ownerA, async (c) => {
      expect(
        await attemptWithMessage(
          c,
          `insert into cancellation_request (company_id, agreement_id, sent_at, received_at, method, why, recorded_by)
           values (app_company_id(), $1, now() - interval '2 hours', now() - interval '1 hour', 'email', 'sent_after_both_windows', app_user_id())`,
          [a.id],
        ),
      ).toMatch(/request_pending/);
    });
    // a cancelled agreement takes no request
    const done = await executed({}, 30);
    expect((await cancel(done.id, done.revision)).body.agreement.state).toBe("cancelled");
    await asMember(w, w.ownerA, async (c) => {
      expect(
        await attemptWithMessage(
          c,
          `insert into cancellation_request (company_id, agreement_id, sent_at, received_at, method, why, recorded_by)
           values (app_company_id(), $1, now() - interval '2 hours', now() - interval '1 hour', 'email', 'sent_after_both_windows', app_user_id())`,
          [done.id],
        ),
      ).toMatch(/not_executed/);
    });
  });
});
