import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  approvedProject,
  attemptWithMessage,
  erecordsConsent,
  execute,
  localDay,
  prepareAgreement,
  publicLink,
  queue,
  readyToExecute,
  setS49,
  sha256,
  tokenOf,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// Owner-finish: the stored notice of cancellation sent on its own (purpose cancellation_notice; migrations 192 and 193). The Owner or an Admin sends it on
// an executed agreement through the delivery engine at $0: it carries the stored notice only, runs the same pre-send recheck as every purpose, and
// starts, stops and moves no clock, step, status or version. Every value is synthetic.

describe.skipIf(!hasDatabase)("owner-finish: the notice of cancellation sent on its own", () => {
  let w: World;
  let pm: Member;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("ofns") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    pm = await w.addMember(w.companyA, "project_manager", "pm-ofns@company-a.test");
  }, 180_000);
  afterAll(async () => w?.close());

  type Job = Awaited<ReturnType<typeof readyToExecute>>;
  /** A job executed in person; its agreement is `executed`. */
  async function executedJob(): Promise<Job & { executed: { id: string; revision: number } }> {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    return { ...r, executed: ran.body.agreement };
  }
  const noticeBody = (j: Job, over: Record<string, unknown> = {}) => ({
    purpose: "cancellation_notice",
    versionId: j.versionId,
    agreementId: j.agreement.id,
    recipients: [{ projectContactId: j.owner.projectContactId, channel: "sms_carson_phone", contactPointId: j.owner.phonePointId }],
    ...over,
  });
  const post = (m: Member, body: Record<string, unknown>) => w.request(m, "POST", "/api/deliveries", { idempotencyKey: key("notice"), mode: "manual", ...body });
  const noticeSha = async (agreementId: string) => (await w.pool.query<{ sha256: string }>("select sha256 from agreement_document where agreement_id = $1 and kind = 'notice'", [agreementId])).rows[0]!.sha256;

  /** What no notice delivery may move: the agreement, its clocks, the version, the project's steps. */
  async function snapshot(j: Job) {
    const q = async (sql: string, id: string) => (await w.pool.query(sql, [id])).rows;
    return {
      agreement: await q("select state, revision, executed_at, executed_xact, hold_released_at, oral_notice_at, cancelled_at from agreement where id = $1", j.agreement.id),
      clocks: await q("select * from deadline_clock where agreement_id = $1 order by kind", j.agreement.id),
      version: await q("select state, revision, issued_delivery_id from estimate_version where id = $1", j.versionId),
      steps: await q("select step from project_step_entered where project_id = $1 order by seq", j.projectId),
      page: (await w.request(w.ownerA, "GET", `/api/projects/${j.projectId}/agreement`)).body.agreement.clocks,
    };
  }

  it("queues, hands off and records the notice alone: its stored fingerprint, a documents link, no date in the message, and nothing else moves", async () => {
    const j = await executedJob();
    const before = await snapshot(j);
    const stored = await noticeSha(j.agreement.id);
    expect(stored).toBe(j.agreement.hashes.notice);
    const [d] = await queue(w, noticeBody(j, { linkExpiresOn: await localDay(w, 5) }));
    expect([d!.purpose, d!.status, d!.files]).toEqual(["cancellation_notice", "queued", [{ kind: "notice", sha256: stored }]]);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect([h.status, h.body.status], JSON.stringify(h.body)).toEqual([200, "handed"]);
    expect(h.body.message).toMatch(/your roof replacement notice of cancellation for /);
    expect(h.body.message).not.toMatch(/until|within|deadline|business|midnight|\b20\d\d\b/i);
    const token = tokenOf(h.body);
    expect((await w.pool.query("select purpose, files from signed_link where id = $1", [d!.link?.linkId ?? h.body.delivery.link.linkId])).rows[0]).toEqual({ purpose: "documents", files: [{ kind: "notice", sha256: stored }] });
    // The customer's link serves the notice as a document, byte for byte, and never signs.
    const page = await publicLink(w, token, "GET");
    expect([page.status, page.body.purpose, page.body.files.map((f: { kind: string; sha256: string }) => [f.kind, f.sha256])], JSON.stringify(page.body)).toEqual([200, "documents", [["notice", stored]]]);
    const file = await publicLink(w, token, "GET", `/files/${stored}`);
    expect(file.status).toBe(200);
    expect(sha256(file.bytes)).toBe(stored);
    expect((await publicLink(w, token, "POST", "/consent", {})).status).toBe(403);
    expect((await publicLink(w, token, "POST", "/sign", { typedName: "Pat Example", shownDocumentSha256: stored, idempotencyKey: key("sign") })).status).toBe(403);
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/outcome`, { outcome: "sent", revision: h.body.delivery.revision });
    expect([sent.status, sent.body.delivery.status], JSON.stringify(sent.body)).toEqual([200, "sent"]);
    expect(await snapshot(j)).toEqual(before);
    // The link still opens after the agreement moved on, as a paper of its own (the notice stays the customer's copy).
    expect((await publicLink(w, token, "GET")).status).toBe(200);
  });

  it("in person: sent at once, no link, and nothing else moves", async () => {
    const j = await executedJob();
    const before = await snapshot(j);
    const [d] = await queue(w, noticeBody(j, { recipients: [{ projectContactId: j.owner.projectContactId, channel: "in_person" }] }));
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect([h.status, h.body.status, h.body.uri], JSON.stringify(h.body)).toEqual([200, "sent", null]);
    expect(await snapshot(j)).toEqual(before);
  });

  it("is refused while the agreement is only approved, voided or cancelled", async () => {
    const approved = await readyToExecute(w);
    const early = await post(w.ownerA, noticeBody(approved, { linkExpiresOn: await localDay(w, 5) }));
    expect([early.status, early.body.error], JSON.stringify(early.body)).toEqual([409, "agreement_closed"]);

    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const voided = await w.request(w.ownerA, "POST", `/api/agreements/${ag.id}/void`, { reason: "Synthetic: prepared again", revision: ag.revision });
    expect(voided.status, JSON.stringify(voided.body)).toBe(200);
    const v = await post(w.ownerA, { purpose: "cancellation_notice", versionId: p.versionId, agreementId: ag.id, recipients: [{ projectContactId: p.owner.projectContactId, channel: "in_person" }] });
    expect([v.status, v.body.error]).toEqual([409, "agreement_closed"]);

    const j = await executedJob();
    const cancelled = await w.request(w.ownerA, "POST", `/api/agreements/${j.agreement.id}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: j.executed.revision,
    });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    const c = await post(w.ownerA, noticeBody(j, { linkExpiresOn: await localDay(w, 5) }));
    expect([c.status, c.body.error]).toEqual([409, "agreement_closed"]);
  });

  it("is the Owner's or an Admin's alone: a Project manager and Sales hand over a quote or agreement only, and a preview of another role is read only", async () => {
    const j = await executedJob();
    const body = noticeBody(j, { linkExpiresOn: await localDay(w, 5) });
    for (const m of [pm, w.estimatorA]) expect((await post(m, body)).status).toBe(403);
    const start = await w.request(w.ownerA, "POST", "/api/view-as", { membershipId: w.estimatorA.membershipId });
    expect(start.status).toBe(200);
    const viewing = await post(w.ownerA, body);
    expect([viewing.status, viewing.body.error]).toEqual([403, "view_as_read_only"]);
    expect((await w.request(w.ownerA, "DELETE", "/api/view-as")).status).toBe(200);
    expect((await w.pool.query("select count(*)::int as n from delivery where agreement_id = $1 and purpose = 'cancellation_notice'", [j.agreement.id])).rows[0].n).toBe(0);
  });

  it("is a recorded send, never a practice one, and needs a link day for a link", async () => {
    const j = await executedJob();
    const sim = await post(w.ownerA, noticeBody(j, { mode: "simulated", linkExpiresOn: await localDay(w, 5) }));
    expect([sim.status, sim.body.error]).toEqual([400, "invalid"]);
    const noDay = await post(w.ownerA, noticeBody(j));
    expect([noDay.status, noDay.body.error]).toEqual([400, "invalid"]);
  });

  it("is refused when no notice is stored", async () => {
    const j = await executedJob();
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica"); // a test-only tool: no route removes a stored paper
      await c.query("delete from agreement_document where agreement_id = $1 and kind = 'notice'", [j.agreement.id]);
      await c.query("commit");
    } finally {
      c.release();
    }
    const r = await post(w.ownerA, noticeBody(j, { linkExpiresOn: await localDay(w, 5) }));
    expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "no_document"]);
  });

  it("a Spanish paper or sale is held, at the queue and again at the hand-off", async () => {
    const setLanguage = async (projectId: string) => {
      const { rows } = await w.pool.query<{ revision: number }>("select revision from project where id = $1", [projectId]);
      const set = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/sales-language`, { salesLanguage: "es", note: "Synthetic: the customer's language", revision: rows[0]!.revision });
      expect(set.status, JSON.stringify(set.body)).toBe(201);
    };
    const refused = (res: { status: number; body: any }) => expect([res.status, res.body.error], JSON.stringify(res.body)).toEqual([409, "spanish_wording_not_lawyer_approved"]);
    const p = await approvedProject(w, false);
    await setLanguage(p.projectId);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    refused(await post(w.ownerA, { purpose: "cancellation_notice", versionId: p.versionId, agreementId: ag.id, recipients: [{ projectContactId: p.owner.projectContactId, channel: "in_person" }] }));
    // Queued while English, then the sale switches to Spanish: the hand-off holds, the row stays queued, no link exists.
    const j = await executedJob();
    const [d] = await queue(w, noticeBody(j, { linkExpiresOn: await localDay(w, 5) }));
    await setLanguage(j.projectId);
    refused(await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {}));
    expect((await w.pool.query("select status, link_id from delivery where id = $1", [d!.id])).rows[0]).toEqual({ status: "queued", link_id: null });
  });

  it("the pre-send recheck suppresses at the hand-off: an opt-out, a withdrawn text consent, no e-records consent for the channel", async () => {
    const reasonOf = async (j: Job, channel: "sms_carson_phone" | "email_carson_mailbox", after?: () => Promise<unknown>) => {
      const point = channel === "sms_carson_phone" ? j.owner.phonePointId : j.owner.emailPointId;
      const [d] = await queue(w, noticeBody(j, { recipients: [{ projectContactId: j.owner.projectContactId, channel, contactPointId: point }], linkExpiresOn: await localDay(w, 5) }));
      await after?.();
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
      expect(h.status, JSON.stringify(h.body)).toBe(200);
      expect(h.body.status).toBe("suppressed");
      expect((await w.pool.query("select status, link_id from delivery where id = $1", [d!.id])).rows[0]).toMatchObject({ status: "suppressed", link_id: null });
      return h.body.reason as string;
    };
    expect(await reasonOf(await executedJob(), "email_carson_mailbox")).toBe("no_erecords_consent");
    const withdrawn = await executedJob();
    expect(
      await reasonOf(withdrawn, "sms_carson_phone", () => w.pool.query("update contact_point set consent_text = false where id = $1", [withdrawn.owner.phonePointId])),
    ).toBe("no_channel_consent");
    const out = await executedJob();
    expect(
      await reasonOf(out, "sms_carson_phone", () => w.pool.query("insert into encounter_outcome (company_id, project_id, kind, by_user_id) values ($1, $2, 'opt_out', $3)", [w.companyA, out.projectId, w.ownerA.userId])),
    ).toBe("opted_out");
  });

  it("the database holds the same rules for a row no route made: executed agreement, manual, the notice only, Owner/Admin only", async () => {
    const j = await executedJob();
    const stored = await noticeSha(j.agreement.id);
    const contract = j.agreement.hashes.contract as string;
    const insert = `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
        recipient_snapshot, files, link_expires_on, status, idempotency_key, request_sha256)
      values (app_company_id(), $1, $2, $3, 'cancellation_notice', 'in_person', $4, $5, null, '-', $6::jsonb, null, 'queued', $7, $8)`;
    const args = (mode: string, files: unknown[]) => [j.projectId, j.versionId, j.agreement.id, mode, j.owner.projectContactId, JSON.stringify(files), `raw-${Math.random()}`, "a".repeat(64)];
    await asMember(w, w.ownerA, async (c) => {
      expect(await attemptWithMessage(c, insert, args("manual", [{ kind: "notice", sha256: stored }]))).toBe("no error");
      expect(await attemptWithMessage(c, insert, args("simulated", [{ kind: "notice", sha256: stored }]))).toMatch(/never simulated/);
      expect(await attemptWithMessage(c, insert, args("manual", [{ kind: "contract", sha256: contract }, { kind: "notice", sha256: stored }]))).toMatch(/exactly its bound documents/);
      expect(await attemptWithMessage(c, insert, args("manual", [{ kind: "notice", sha256: "f".repeat(64) }]))).toMatch(/exactly its bound documents/);
    });
    for (const m of [pm, w.estimatorA]) await asMember(w, m, async (c) => expect(await attemptWithMessage(c, insert, args("manual", [{ kind: "notice", sha256: stored }]))).toMatch(/only an active Owner\/Admin queues/));
    // Before signing the database refuses it too.
    const early = await readyToExecute(w);
    await asMember(w, w.ownerA, async (c) => {
      expect(await attemptWithMessage(c, insert, [early.projectId, early.versionId, early.agreement.id, "manual", early.owner.projectContactId, JSON.stringify([{ kind: "notice", sha256: early.agreement.hashes.notice }]), `raw-${Math.random()}`, "a".repeat(64)])).toMatch(/executed agreement/);
    });
  });

  it("an agreement send is unchanged: still the contract and the notice, still only while approved", async () => {
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, { purpose: "agreement", versionId: p.versionId, agreementId: ag.id, recipients: [{ projectContactId: p.owner.projectContactId, channel: "in_person" }] });
    expect(d!.files).toEqual([{ kind: "contract", sha256: ag.hashes.contract }, { kind: "notice", sha256: ag.hashes.notice }]);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect([h.status, h.body.status], JSON.stringify(h.body)).toEqual([200, "sent"]);
    const again = await post(w.ownerA, { purpose: "agreement", versionId: p.versionId, agreementId: ag.id, recipients: [{ projectContactId: p.owner.projectContactId, channel: "in_person" }] });
    expect(again.status).toBe(201);
  });
});
