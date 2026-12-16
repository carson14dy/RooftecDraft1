import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, erecordsConsent, localDay, prepareAgreement, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, postSchedule, type ExecutedAt } from "./payment-api-helpers";
import { CASH, ODD_PRICES, accept, addPrices, approved, fingerprintsOf, key, newOption, prepared, syntheticFull } from "./quote-helpers";
import { asMember } from "./payment-sql-helpers";
import { approvedChange, preparedChange } from "./t15-api-helpers";

// gates2 sending (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "Nothing for the
// owner should be blocked"; "Keep the exceptions"): sending a version that has a newer one, sending beside another accepted version, a money document or a
// change order on an agreement that is not executed, handing off a reminder nobody reviewed, and a second active product on a recipe line warn and never stop.
// Without an acknowledgement the route answers 409 acknowledge_required and writes nothing; with it the action goes through, the press is recorded and shows in
// the job's History. A draft version stays a stop that says what to do first. Synthetic data only.

describe.skipIf(!hasDatabase)("gates2 sending: quotes, agreements and reminders", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("g2send") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  }, 120_000);
  afterAll(async () => w?.close());

  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;
  const count = async (sql: string, params: unknown[]) => Number((await one<{ n: string }>(sql, params)).n);
  const deliveriesOf = (versionId: string) => count("select count(*) as n from delivery where version_id = $1", [versionId]);
  const acksOf = async (subjectId: string) => (await w.pool.query<{ warning_key: string; project_id: string | null }>("select warning_key, project_id from warning_ack where subject_id = $1 order by warning_key", [subjectId])).rows;
  const history = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`)).body.history as Array<{ record: string }>;
  const post = (body: Record<string, unknown>, m: Member = w.ownerA) => w.request(m, "POST", "/api/deliveries", { idempotencyKey: key("g2"), mode: "manual", ...body });
  const keysOf = (r: { body: { warnings?: Array<{ key: string }> } }) => (r.body.warnings ?? []).map((x) => x.key);

  async function acceptAnother(projectId: string): Promise<string> {
    const option = await newOption(w, w.ownerA, projectId, "Synthetic option 2");
    const other = await prepared(w, w.ownerA, projectId, { pricing: CASH, optionId: option });
    await approved(w, w.ownerA, other.version.id);
    expect((await accept(w, w.ownerA, other.version.id)).status).toBe(200);
    return other.version.id as string;
  }

  it("another version accepted: the queue, the SMS handoff and the paper handoff each warn once; acknowledged, they go and the press is recorded on the version", async () => {
    const q = await approvedProject(w, false);
    await erecordsConsent(w, q.owner, q.projectId, "sms");
    await acceptAnother(q.projectId);
    const paper = { purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] };
    const first = await post(paper);
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(keysOf(first)).toEqual(["delivery.another_version_accepted"]);
    expect(await deliveriesOf(q.versionId)).toBe(0);
    expect(await acksOf(q.versionId)).toEqual([]);

    const second = await post({ ...paper, acknowledge: fingerprintsOf(first) });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(await deliveriesOf(q.versionId)).toBe(1);
    expect(await acksOf(q.versionId)).toEqual([{ warning_key: "delivery.another_version_accepted", project_id: q.projectId }]);
    expect((await history(q.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);

    // The same facts are not asked twice: the handoff of that row and an SMS to the same version go on the earlier press.
    const row = second.body.deliveries[0].id as string;
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${row}/handoff`, {});
    expect([sent.status, sent.body.status], JSON.stringify(sent.body)).toEqual([200, "sent"]);
    // Sending beside an accepted version never issues the version (it stays approved).
    expect((await one<{ state: string }>("select state from estimate_version where id = $1", [q.versionId])).state).toBe("approved");
    const sms = await post({ purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }], linkExpiresOn: await localDay(w, 3) });
    expect(sms.status, JSON.stringify(sms.body)).toBe(201);
    const handed = await w.request(w.ownerA, "POST", `/api/deliveries/${sms.body.deliveries[0].id}/handoff`, {});
    expect([handed.status, handed.body.status], JSON.stringify(handed.body)).toEqual([200, "handed"]);
    expect(await acksOf(q.versionId)).toHaveLength(1);
  });

  it("a version with a newer one: 409 acknowledge_required and no row; acknowledged, it queues, is not suppressed as superseded, and stays approved", async () => {
    const q = await approvedProject(w, false);
    const newer = await prepared(w, w.ownerA, q.projectId, { pricing: CASH });
    expect(newer.version.id).not.toBe(q.versionId);
    const body = { purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] };
    const first = await post(body);
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(keysOf(first)).toEqual(["delivery.superseded_version"]);
    expect(await deliveriesOf(q.versionId)).toBe(0);
    expect(await acksOf(q.versionId)).toEqual([]);
    const second = await post({ ...body, acknowledge: fingerprintsOf(first) });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(await acksOf(q.versionId)).toEqual([{ warning_key: "delivery.superseded_version", project_id: q.projectId }]);
    expect((await history(q.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${second.body.deliveries[0].id}/handoff`, {});
    expect([sent.status, sent.body.status], JSON.stringify(sent.body)).toEqual([200, "sent"]);
    expect((await one<{ state: string }>("select state from estimate_version where id = $1", [q.versionId])).state).toBe("approved");
  });

  it("a version that is still a draft stays a stop that says what to do first; nothing is written", async () => {
    const q = await approvedProject(w, false);
    const draft = await prepared(w, w.ownerA, q.projectId, { pricing: CASH, optionId: await newOption(w, w.ownerA, q.projectId, "Synthetic option 3") });
    const r = await post({ purpose: "quote", versionId: draft.version.id, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] });
    expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "version_closed"]);
    expect(r.body.message).toContain("Approve this version first.");
    expect(await deliveriesOf(draft.version.id)).toBe(0);
  });

  it("a reminder nobody reviewed: handoff answers 409 acknowledge_required and the draft stays; acknowledged, it is reviewed and handed in one step", async () => {
    const q = await approvedProject(w, false);
    await erecordsConsent(w, q.owner, q.projectId, "sms");
    const agreement = await prepareAgreement(w, q.versionId, [{ projectContactId: q.owner.projectContactId }]);
    const made = await post({
      purpose: "reminder", versionId: q.versionId, agreementId: agreement.id, linkExpiresOn: await localDay(w, 5),
      recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }],
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.deliveries[0].id as string;
    expect(made.body.deliveries[0].status).toBe("draft");
    const first = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(keysOf(first)).toEqual(["delivery.draft_not_reviewed"]);
    expect((await one<{ status: string; approved_by: string | null }>("select status, approved_by from delivery where id = $1", [id]))).toEqual({ status: "draft", approved_by: null });
    expect(await acksOf(id)).toEqual([]);
    expect((await w.request(w.estimatorA, "POST", `/api/deliveries/${id}/handoff`, {})).status).toBe(403);

    const second = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, { acknowledge: fingerprintsOf(first) });
    expect([second.status, second.body.status], JSON.stringify(second.body)).toEqual([200, "handed"]);
    expect((await one<{ status: string; approved_by: string }>("select status, approved_by from delivery where id = $1", [id])).approved_by).toBe(w.ownerA.userId);
    expect(await acksOf(id)).toEqual([{ warning_key: "delivery.draft_not_reviewed", project_id: q.projectId }]);
    expect((await history(q.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
  });

  it("an acknowledgement is for its own version: A's press does not open B, and A's fingerprints sent for B change nothing", async () => {
    const a = await approvedProject(w, false);
    await prepared(w, w.ownerA, a.projectId, { pricing: CASH });
    const b = await approvedProject(w, false);
    await prepared(w, w.ownerA, b.projectId, { pricing: CASH });
    const bodyOf = (q: { versionId: string; owner: { projectContactId: string } }) => ({ purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] });
    const askA = await post(bodyOf(a));
    expect([askA.status, askA.body.error]).toEqual([409, "acknowledge_required"]);
    expect((await post({ ...bodyOf(a), acknowledge: fingerprintsOf(askA) })).status).toBe(201);
    // Version B is a different subject: the same facts ("version 1 has a newer one") are a different fingerprint.
    const askB = await post({ ...bodyOf(b), acknowledge: fingerprintsOf(askA) });
    expect([askB.status, askB.body.error], JSON.stringify(askB.body)).toEqual([409, "acknowledge_required"]);
    expect(askB.body.warnings[0].fingerprint).not.toBe(askA.body.warnings[0].fingerprint);
    expect(await deliveriesOf(b.versionId)).toBe(0);
    expect(await acksOf(b.versionId)).toEqual([]);
    expect(await acksOf(a.versionId)).toHaveLength(1);
  });

  it("a retried send with the same idempotency key after Acknowledge makes one delivery", async () => {
    const q = await approvedProject(w, false);
    await prepared(w, w.ownerA, q.projectId, { pricing: CASH });
    const k = key("g2retry");
    const body = { idempotencyKey: k, purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] };
    const first = await post(body);
    expect([first.status, first.body.error]).toEqual([409, "acknowledge_required"]);
    const sent = await post({ ...body, acknowledge: fingerprintsOf(first) });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const again = await post({ ...body, acknowledge: fingerprintsOf(first) });
    expect(again.status, JSON.stringify(again.body)).toBeLessThan(300);
    expect(again.body.deliveries.map((d: { id: string }) => d.id)).toEqual(sent.body.deliveries.map((d: { id: string }) => d.id));
    expect(await deliveriesOf(q.versionId)).toBe(1);
    expect(await acksOf(q.versionId)).toHaveLength(1);
  });

  it("a version superseded after it was queued warns at the handoff (nothing is written), and is not suppressed once acknowledged", async () => {
    const q = await approvedProject(w, false);
    const queued = await post({ purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "in_person" }] });
    expect(queued.status, JSON.stringify(queued.body)).toBe(201);
    const id = queued.body.deliveries[0].id as string;
    await prepared(w, w.ownerA, q.projectId, { pricing: CASH });
    const first = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(keysOf(first)).toEqual(["delivery.superseded_version"]);
    expect((await one<{ status: string }>("select status from delivery where id = $1", [id])).status).toBe("queued");
    const second = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, { acknowledge: fingerprintsOf(first) });
    expect([second.status, second.body.status], JSON.stringify(second.body)).toEqual([200, "sent"]);
    expect((await one<{ state: string }>("select state from estimate_version where id = $1", [q.versionId])).state).toBe("approved");
  });

  it("legal 1 stays: an acknowledged send still needs e-records consent, and an opt-out after queueing still suppresses it", async () => {
    const q = await approvedProject(w, false);
    await prepared(w, w.ownerA, q.projectId, { pricing: CASH });
    const sms = { purpose: "quote", versionId: q.versionId, linkExpiresOn: await localDay(w, 3), recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }] };
    // No e-records consent on file: the consent stop is kept for an acknowledged send. The pre-send check suppresses it with its own reason, and no link exists.
    const plain = await post(sms);
    expect([plain.status, plain.body.error], JSON.stringify(plain.body)).toEqual([409, "acknowledge_required"]);
    const noConsent = await post({ ...sms, acknowledge: fingerprintsOf(plain) });
    expect(noConsent.status, JSON.stringify(noConsent.body)).toBe(201);
    const stopped = await w.request(w.ownerA, "POST", `/api/deliveries/${noConsent.body.deliveries[0].id}/handoff`, { acknowledge: fingerprintsOf(plain) });
    expect([stopped.status, stopped.body.status, stopped.body.reason], JSON.stringify(stopped.body)).toEqual([200, "suppressed", "no_erecords_consent"]);
    expect(stopped.body.uri).toBeUndefined();
    // With consent, the acknowledged send queues; an opt-out recorded afterwards suppresses it at the handoff, acknowledged or not.
    await erecordsConsent(w, q.owner, q.projectId, "sms");
    const made = await post({ ...sms, acknowledge: fingerprintsOf(plain) });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${q.projectId}/outcomes`, { kind: "opt_out", note: "Synthetic: asked not to be contacted" })).status).toBe(201);
    const id = made.body.deliveries[0].id as string;
    const handed = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, { acknowledge: fingerprintsOf(plain) });
    expect([handed.status, handed.body.status, handed.body.reason], JSON.stringify(handed.body)).toEqual([200, "suppressed", "opted_out"]);
  });
});

describe.skipIf(!hasDatabase)("gates2 sending: money documents, change orders and the price book", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("g2sendmoney");
  }, 120_000);
  afterAll(async () => w?.close());

  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;
  const count = async (sql: string, params: unknown[]) => Number((await one<{ n: string }>(sql, params)).n);
  const acksOf = async (subjectId: string) => (await w.pool.query<{ warning_key: string; project_id: string | null }>("select warning_key, project_id from warning_ack where subject_id = $1 order by warning_key", [subjectId])).rows;
  const history = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`)).body.history as Array<{ record: string }>;
  const cancel = async (e: ExecutedAt) => {
    const read = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/agreement`);
    const c = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: read.body.agreement.revision,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
  };

  it("a money document on an agreement that is not executed: 409 acknowledge_required and no row; acknowledged, it queues and the pre-send check does not suppress it for that", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" })).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    await cancel(e);
    const body = { purpose: "invoice", paymentDocumentId: inv.body.document.id, recipients: [{ projectContactId: e.owner.projectContactId, channel: "in_person" }] };
    const rows = () => count("select count(*) as n from delivery where agreement_id = $1 and purpose = 'invoice'", [e.agreementId]);
    const first = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: key("g2m"), mode: "manual", ...body });
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.money_document_not_executed"]);
    expect(await rows()).toBe(0);
    expect(await acksOf(e.agreementId)).toEqual([]);

    const second = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: key("g2m"), mode: "manual", ...body, acknowledge: first.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(await rows()).toBe(1);
    expect(await acksOf(e.agreementId)).toEqual([{ warning_key: "delivery.money_document_not_executed", project_id: e.projectId }]);
    expect((await history(e.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    const id = second.body.deliveries[0].id as string;
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${id}/approve`, {})).status).toBe(200);
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
    expect([sent.status, sent.body.status], JSON.stringify(sent.body)).toEqual([200, "sent"]);
  });

  it("a change order on an agreement that is not executed: 409 acknowledge_required and no row; acknowledged, it queues", async () => {
    const e = await executedAt(w, "10000.00");
    const p = await preparedChange(w, w.ownerA, e.projectId, { total: "11300.00" });
    await approvedChange(w, p.version.id);
    await cancel(e);
    const body = { purpose: "change_order", versionId: p.version.id, agreementId: e.agreementId, recipients: [{ projectContactId: e.owner.projectContactId, channel: "in_person" }], linkExpiresOn: null };
    const first = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: key("g2c"), mode: "manual", ...body });
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.change_order_not_executed"]);
    expect(await count("select count(*) as n from delivery where version_id = $1", [p.version.id])).toBe(0);
    const second = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: key("g2c"), mode: "manual", ...body, acknowledge: first.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(await acksOf(e.agreementId)).toEqual([{ warning_key: "delivery.change_order_not_executed", project_id: e.projectId }]);
  });

  const fp = (r: { body: { warnings?: Array<{ fingerprint: string; acknowledged: unknown }> } }) => (r.body.warnings ?? []).filter((x) => !x.acknowledged).map((x) => x.fingerprint);
  const queueInvoice = (e: ExecutedAt, docId: string, over: Record<string, unknown> = {}) =>
    w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: key("g2i"), mode: "manual", purpose: "invoice", paymentDocumentId: docId, recipients: [{ projectContactId: e.owner.projectContactId, channel: "in_person" }], ...over });
  const invoiceOn = async (e: ExecutedAt) => {
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" })).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    return inv.body.document.id as string;
  };
  const rowsOn = (agreementId: string) => count("select count(*) as n from delivery where agreement_id = $1 and purpose = 'invoice'", [agreementId]);

  it("an acknowledgement is for its own agreement: X's press does not open Y; a retry with the same idempotency key after Acknowledge makes one delivery", async () => {
    const x = await executedAt(w, "10000.00");
    const y = await executedAt(w, "10000.00");
    const dx = await invoiceOn(x);
    const dy = await invoiceOn(y);
    await cancel(x);
    await cancel(y);
    const k = key("g2x");
    const askX = await queueInvoice(x, dx, { idempotencyKey: k });
    expect([askX.status, askX.body.error], JSON.stringify(askX.body)).toEqual([409, "acknowledge_required"]);
    expect((await queueInvoice(x, dx, { idempotencyKey: k, acknowledge: fp(askX) })).status).toBe(201);
    const again = await queueInvoice(x, dx, { idempotencyKey: k, acknowledge: fp(askX) });
    expect(again.status, JSON.stringify(again.body)).toBeLessThan(300);
    expect(await rowsOn(x.agreementId)).toBe(1);
    expect(await acksOf(x.agreementId)).toHaveLength(1);
    // Agreement Y has the same facts and a different subject: X's fingerprints open nothing.
    const askY = await queueInvoice(y, dy, { acknowledge: fp(askX) });
    expect([askY.status, askY.body.error], JSON.stringify(askY.body)).toEqual([409, "acknowledge_required"]);
    expect(askY.body.warnings[0].fingerprint).not.toBe(askX.body.warnings[0].fingerprint);
    expect(await rowsOn(y.agreementId)).toBe(0);
    expect(await acksOf(y.agreementId)).toEqual([]);
  });

  it("the agreement's warning and the version's warning are asked together: one 409, one press records both", async () => {
    const e = await executedAt(w, "10000.00");
    const first = await preparedChange(w, w.ownerA, e.projectId, { total: "11300.00" });
    await approvedChange(w, first.version.id);
    // A newer change version supersedes the first, and the agreement is cancelled: a change order for the first has two warnings.
    const newer = await preparedChange(w, w.ownerA, e.projectId, { total: "11500.00" });
    expect(newer.version.id).not.toBe(first.version.id);
    await cancel(e);
    const body = { purpose: "change_order", versionId: first.version.id, agreementId: e.agreementId, recipients: [{ projectContactId: e.owner.projectContactId, channel: "in_person" }], linkExpiresOn: null };
    const ask = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: key("g2both"), mode: "manual", ...body });
    expect([ask.status, ask.body.error], JSON.stringify(ask.body)).toEqual([409, "acknowledge_required"]);
    expect(ask.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.change_order_not_executed", "delivery.superseded_version"]);
    expect(await count("select count(*) as n from delivery where version_id = $1", [first.version.id])).toBe(0);
    // One press (every fingerprint, sent at once) goes through, and each is recorded on its own subject.
    const done = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: key("g2both"), mode: "manual", ...body, acknowledge: fp(ask) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(await acksOf(e.agreementId)).toEqual([{ warning_key: "delivery.change_order_not_executed", project_id: e.projectId }]);
    expect(await acksOf(first.version.id)).toEqual([{ warning_key: "delivery.superseded_version", project_id: e.projectId }]);
  });

  it("a press given for one agreement state never lets a send through in another: the handoff after the agreement was cancelled asks again, and the database does not take the old press", async () => {
    const e = await executedAt(w, "10000.00");
    const doc = await invoiceOn(e);
    const queued = await queueInvoice(e, doc);
    expect(queued.status, JSON.stringify(queued.body)).toBe(201);
    const id = queued.body.deliveries[0].id as string;
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${id}/approve`, {})).status).toBe(200);
    // A press on record from when the agreement was approved (the state it is not in any more).
    await w.pool.query(
      `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
       values ($1, $2, 'delivery.money_document_not_executed', 'agreement', $3, $4, 'Synthetic stale press', '{"agreementState":"approved"}'::jsonb, $5)`,
      [w.companyA, e.projectId, e.agreementId, "b".repeat(64), w.ownerA.userId],
    );
    await cancel(e);
    // The database's own pre-send check, as the Owner's session reads it (it never takes a press that was given for another state).
    const recheck = async () => (await asMember(w, w.ownerA, (c) => c.query<{ r: string | null }>("select delivery_recheck(d) as r from delivery d where d.id = $1", [id]))).rows[0]!.r;
    const first = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, { acknowledge: ["b".repeat(64)] });
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings.map((x: { values: unknown }) => x.values)).toEqual([{ agreementState: "cancelled" }]);
    expect((await one<{ status: string }>("select status from delivery where id = $1", [id])).status).toBe("queued");
    expect(await recheck()).toBe("agreement_cancelled");
    const second = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, { acknowledge: fp(first) });
    expect([second.status, second.body.status], JSON.stringify(second.body)).toEqual([200, "sent"]);
    expect(await recheck()).toBeNull();
  });

  describe("the price book: one active product per recipe line", () => {
    const make = (body: Record<string, unknown>) =>
      w.request(w.ownerA, "POST", "/api/pricebook/products", { idempotencyKey: key("prod"), packageUnit: "bundle", coverage: "33", coverageSource: "synthetic label", ...body });
    const activeOn = async (line: string) => (await w.pool.query<{ id: string }>("select id from product where recipe_line = $1 and active and not sample", [line])).rows.map((r) => r.id);
    const keyed = (r: { body: { warnings?: Array<{ key: string; fingerprint: string }> } }) => ({ keys: (r.body.warnings ?? []).map((x) => x.key), prints: (r.body.warnings ?? []).map((x) => x.fingerprint) });

    it("a second active product on a line: 409 acknowledge_required and nothing changes; acknowledged, the old one is deactivated and the new one added (no job on the record)", async () => {
      // The world may already hold an active product on the line; whichever is active is the one that gets replaced.
      const before = await activeOn("starter");
      const a = before.length ? { body: { id: before[0] } } : await make({ recipeLine: "starter", name: "Synthetic starter A", sku: "G2-A" });
      expect(a.body.id).toBeTruthy();
      expect(await activeOn("starter")).toEqual([a.body.id]);
      const body = { recipeLine: "starter", name: "Synthetic starter B", sku: "G2-B" };
      const k = key("prod");
      const first = await make({ ...body, idempotencyKey: k });
      expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
      expect(keyed(first).keys).toEqual(["pricebook.replace_active_product"]);
      expect(await activeOn("starter")).toEqual([a.body.id]);
      expect(await count("select count(*) as n from product where name = 'Synthetic starter B'", [])).toBe(0);
      expect(await acksOf(a.body.id)).toEqual([]);

      const second = await make({ ...body, idempotencyKey: k, acknowledge: keyed(first).prints });
      expect(second.status, JSON.stringify(second.body)).toBe(201);
      expect(await activeOn("starter")).toEqual([second.body.id]);
      expect((await one<{ active: boolean }>("select active from product where id = $1", [a.body.id])).active).toBe(false);
      expect(await acksOf(a.body.id)).toEqual([{ warning_key: "pricebook.replace_active_product", project_id: null }]);
    });

    it("bringing a retired product back onto a line that has an active one asks the same way; a duplicate SKU on another product stays refused", async () => {
      const before = await activeOn("hip_ridge");
      const a = before.length ? { body: { id: before[0], revision: (await one<{ revision: number }>("select revision from product where id = $1", [before[0]])).revision } } : await make({ recipeLine: "hip_ridge", name: "Synthetic ridge A", sku: "G2-R1" });
      const retired = await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${a.body.id}`, { active: false, revision: a.body.revision });
      expect(retired.status, JSON.stringify(retired.body)).toBe(200);
      const b = await make({ recipeLine: "hip_ridge", name: "Synthetic ridge B", sku: "G2-R2" });
      expect(b.status, JSON.stringify(b.body)).toBe(201);
      const back = await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${a.body.id}`, { active: true, revision: (await one<{ revision: number }>("select revision from product where id = $1", [a.body.id])).revision });
      expect([back.status, back.body.error], JSON.stringify(back.body)).toEqual([409, "acknowledge_required"]);
      expect(await activeOn("hip_ridge")).toEqual([b.body.id]);
      const ok = await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${a.body.id}`, { active: true, revision: (await one<{ revision: number }>("select revision from product where id = $1", [a.body.id])).revision, acknowledge: keyed(back).prints });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(await activeOn("hip_ridge")).toEqual([a.body.id]);
      // A SKU that another active product holds is still refused (kept: duplicate SKU), whatever line the new product is for.
      const spec = { packageUnit: "each", coverage: undefined, coverageSource: undefined };
      const first = await make({ ...spec, recipeLine: "vents", name: "Synthetic vent", sku: "G2-V1" });
      const holder = first.status === 409 ? await make({ ...spec, recipeLine: "vents", name: "Synthetic vent", sku: "G2-V1", acknowledge: keyed(first).prints }) : first;
      expect(holder.status, JSON.stringify(holder.body)).toBe(201);
      const dup = await make({ ...spec, recipeLine: "pipe_boots", name: "Synthetic boot", sku: "G2-V1" });
      expect([dup.status, dup.body.error]).toEqual([409, "duplicate"]);
    });
  });
});
