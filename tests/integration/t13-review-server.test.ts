import { randomBytes } from "node:crypto";
import net from "node:net";

import { strFromU8, unzipSync } from "fflate";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { orderGate } from "../../server/agreements";
import { withLinkTenant, withTenant } from "../../server/db";
import { openRuntimePools } from "../../server/db-logins";
import { planExport } from "../../server/export";
import {
  PACK_48,
  agreementOf,
  approvedProject,
  attemptWithMessage,
  backdateExecution,
  erecordsConsent,
  execute,
  localDay,
  oralNotice,
  prepareAgreement,
  publicLink,
  queue,
  rawAcceptAndRecord,
  rawClocks,
  rawExecuteMove,
  readyToExecute,
  recordSignature,
  sendAgreementSms,
  setS49,
  sha256,
  signedPaper,
  uploadReturn,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, TEST_LOGIN_SECRET, type World } from "./helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// T13 review (database, server and deploy area): one regression test per confirmed finding, each written to fail
// before its fix. Every name, number and address is synthetic; backdating runs in the test database only.

/** Moves a delivery's link expiry day back, in the test database only (replica role, as agreement-helpers does). */
async function backdateLinkDay(w: World, deliveryId: string, days = 1) {
  const c = await w.pool.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query("update delivery set link_expires_on = link_expires_on - $2::int where id = $1", [deliveryId, days]);
    await c.query("commit");
  } finally {
    c.release();
  }
}

/** A raw HTTP request that sends its headers and part of its body, then waits: the status line and body, or "(no answer)". */
async function partialPost(w: World, path: string, headers: Record<string, string>, contentLength: number, sendBytes = 1024, waitMs = 1500): Promise<{ status: string; body: string }> {
  const u = new URL(w.baseURL);
  return new Promise((resolve) => {
    const socket = net.connect(Number(u.port), u.hostname);
    let got = Buffer.alloc(0);
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      const text = got.toString("latin1");
      const split = text.indexOf("\r\n\r\n");
      resolve({ status: text.split("\r\n")[0] || "(no answer)", body: split >= 0 ? text.slice(split + 4) : "" });
    };
    const timer = setTimeout(finish, waitMs);
    socket.on("data", (d: Buffer) => {
      got = Buffer.concat([got, d]);
      const text = got.toString("latin1");
      const split = text.indexOf("\r\n\r\n");
      if (split < 0) return;
      const length = /\r\ncontent-length: (\d+)/i.exec(text.slice(0, split));
      if (length && got.length - (split + 4) >= Number(length[1])) finish();
    });
    socket.on("error", finish);
    socket.on("close", finish);
    socket.write([`POST ${path} HTTP/1.1`, `Host: ${u.host}`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), `Content-Length: ${contentLength}`, "", ""].join("\r\n"));
    if (sendBytes > 0) socket.write(Buffer.alloc(sendBytes, 0x41));
  });
}

/** A raw fetch with the world's origin (a browser on the app's own page), any headers and body. */
async function rawFetch(w: World, m: Member | null, method: string, path: string, headers: Record<string, string>, body?: string) {
  const res = await fetch(`${w.baseURL}${path}`, { method, headers: { origin: w.baseURL, ...(m ? { cookie: m.cookie } : {}), ...headers }, body });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

const asMember = <T>(w: World, m: Member, fn: (c: pg.PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: m.userId }, fn);

/** The executed copies of an agreement, oldest first. */
const copiesOf = async (w: World, agreementId: string) =>
  (await w.pool.query("select id, status, channel, capability_mode, suppressed_reason, files from delivery where agreement_id = $1 and purpose = 'executed_copy' order by created_at, id", [agreementId])).rows;

describe.skipIf(!hasDatabase)("T13 review: executed copies, deliveries and the execute route", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("F1: execute refuses an electronic executed copy the pre-send check would suppress, before anything commits", async () => {
    const r = await readyToExecute(w); // e-records consent for SMS only
    const ran = await execute(w, r.agreement, r.owner, {
      executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "email_carson_mailbox", contactPointId: r.owner.emailPointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    expect(ran.status, JSON.stringify(ran.body)).toBe(409);
    expect(ran.body).toMatchObject({ error: "executed_copy_unsendable", copies: [{ projectContactId: r.owner.projectContactId, channel: "email_carson_mailbox", reason: "no_erecords_consent" }] });
    expect((await w.pool.query("select state from agreement where id = $1", [r.agreement.id])).rows[0].state).toBe("approved");
    expect(await copiesOf(w, r.agreement.id)).toEqual([]);
  });

  it("F1: a failed executed copy is queued again for that signer, with the same three documents; the page says it was not delivered", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner, {
      executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const [first] = await copiesOf(w, r.agreement.id);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${first.id}/handoff`, {});
    expect(h.body.status, JSON.stringify(h.body)).toBe("handed");
    const failed = await w.request(w.ownerA, "POST", `/api/deliveries/${first.id}/outcome`, { outcome: "failed", reason: "Synthetic: wrong number", revision: h.body.delivery.revision });
    expect(failed.status, JSON.stringify(failed.body)).toBe(200);
    const page = await agreementOf(w, r.projectId);
    expect(page.agreement.signers[0]).toMatchObject({ executedCopyDelivered: false, executedCopy: { status: "failed", deliveryId: first.id } });
    // Owner/Admin only; the new copy goes in person and carries the same contract, notice and execution record.
    const body = { idempotencyKey: key("recopy"), projectContactId: r.owner.projectContactId, channel: "in_person" };
    expect((await w.request(w.estimatorA, "POST", `/api/agreements/${r.agreement.id}/executed-copies`, body)).status).toBe(403);
    const again = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/executed-copies`, body);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.delivery).toMatchObject({ purpose: "executed_copy", status: "queued", channel: "in_person", mode: "manual" });
    expect(again.body.delivery.files).toEqual(first.files);
    // A replay returns the same row; while a copy is live, another is refused.
    const replay = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/executed-copies`, body);
    expect([replay.status, replay.body.delivery?.id]).toEqual([200, again.body.delivery.id]);
    const live = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/executed-copies`, { ...body, idempotencyKey: key("recopy") });
    expect([live.status, live.body.error]).toEqual([409, "copy_live"]);
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${again.body.delivery.id}/handoff`, {});
    expect(sent.body.status, JSON.stringify(sent.body)).toBe("sent");
    const after = await agreementOf(w, r.projectId);
    expect(after.agreement.signers[0]).toMatchObject({ executedCopyDelivered: true, executedCopy: { status: "sent" } });
    expect((await copiesOf(w, r.agreement.id)).map((d) => d.status)).toEqual(["failed", "sent"]);
  });

  it("F1: a suppressed executed copy (the phone number changed) is queued again; the database allows only one live copy per signer", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner, {
      executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    await w.pool.query("update contact_point set normalized = '6055550999', value = '605-555-0999' where id = $1", [r.owner.phonePointId]);
    const [first] = await copiesOf(w, r.agreement.id);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${first.id}/handoff`, {});
    expect([h.body.status, h.body.reason]).toEqual(["suppressed", "recipient_changed"]);
    // Raw SQL as Owner/Admin: a replacement copy is allowed now (rolled back), and two live copies never are.
    const raw = (c: pg.PoolClient) =>
      c.query(
        `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
           recipient_snapshot, files, status, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, 'executed_copy', 'in_person', 'manual', $4, null, '-',
                 delivery_bound_files(app_company_id(), 'executed_copy', $2, $3), 'queued', $5, $6)`,
        [r.projectId, r.versionId, r.agreement.id, r.owner.projectContactId, key("raw-copy"), sha256(randomBytes(8))],
      );
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, () => raw(c)))).toBe("no error");
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, async () => { await raw(c); await raw(c); }))).toMatch(/^23505: /);
    // Through the route: by SMS to the number now on file.
    const again = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/executed-copies`, {
      idempotencyKey: key("recopy"),
      projectContactId: r.owner.projectContactId,
      channel: "sms_carson_phone",
      contactPointId: r.owner.phonePointId,
      linkExpiresOn: await localDay(w, 7),
    });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    const handed = await w.request(w.ownerA, "POST", `/api/deliveries/${again.body.delivery.id}/handoff`, {});
    expect(handed.body.status, JSON.stringify(handed.body)).toBe("handed");
    expect(handed.body.uri).toContain("sms:6055550999");
  });

  it("F2: executed copies are manual: a simulated copy is refused by the route (400) and by the database (42501)", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner, { executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "in_person", mode: "simulated" }] });
    expect(ran.status, JSON.stringify(ran.body)).toBe(400);
    expect((await w.pool.query("select state from agreement where id = $1", [r.agreement.id])).rows[0].state).toBe("approved");
    const execution = (c: pg.PoolClient) =>
      (async () => {
        const evidenceId = await rawAcceptAndRecord(c, { versionId: r.versionId, agreementId: r.agreement.id });
        await rawExecuteMove(c, r.agreement.id, evidenceId);
        const { RULES_PACK } = await import("@rooftec/domain/server");
        await rawClocks(c, r.agreement.id, RULES_PACK);
        await c.query(
          `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
             recipient_snapshot, files, status, idempotency_key, request_sha256)
           values (app_company_id(), $1, $2, $3, 'executed_copy', 'in_person', 'simulated', $4, null, '-',
                   delivery_bound_files(app_company_id(), 'executed_copy', $2, $3), 'queued', $5, $6)`,
          [r.projectId, r.versionId, r.agreement.id, r.owner.projectContactId, key("raw-sim"), sha256(randomBytes(8))],
        );
      })();
    const out = await asMember(w, w.ownerA, execution).then(() => "committed", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`);
    expect(out).toMatch(/^42501: /);
    expect((await w.pool.query("select state from agreement where id = $1", [r.agreement.id])).rows[0].state).toBe("approved");
  });

  it("F8: a quote SMS whose link day passed before the handoff is suppressed (link_expired), never a 400", async () => {
    const p = await approvedProject(w, false);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, {
      purpose: "quote",
      versionId: p.versionId,
      recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 0),
    });
    await backdateLinkDay(w, d!.id);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect(h.status, JSON.stringify(h.body)).toBe(200);
    expect([h.body.status, h.body.reason]).toEqual(["suppressed", "link_expired"]);
    expect((await w.pool.query("select status, suppressed_reason from delivery where id = $1", [d!.id])).rows[0]).toEqual({ status: "suppressed", suppressed_reason: "link_expired" });
    // The database's own recheck names the same reason.
    const back = await asMember(w, w.ownerA, async (c) => (await c.query("select delivery_recheck(d) as r from delivery d where d.id = $1", [d!.id])).rows[0].r);
    expect(back).toBe("link_expired");
  });

  it("F8: an executed copy whose link day passed is suppressed, then queued again", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner, {
      executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 0),
    });
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const [first] = await copiesOf(w, r.agreement.id);
    await backdateLinkDay(w, first.id);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${first.id}/handoff`, {});
    expect([h.status, h.body.status, h.body.reason]).toEqual([200, "suppressed", "link_expired"]);
    const again = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/executed-copies`, { idempotencyKey: key("recopy"), projectContactId: r.owner.projectContactId, channel: "in_person" });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
  });

  it("F12: 'sent now' is the database's time when sentAt is left out; a sending time in the future is refused in plain words", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, {
      purpose: "agreement",
      versionId: p.versionId,
      agreementId: agreement.id,
      recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    const ahead = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/outcome`, { outcome: "sent", sentAt: new Date(Date.now() + 60_000).toISOString(), revision: h.body.delivery.revision });
    expect(ahead.status).toBe(400);
    expect(ahead.body.message).not.toMatch(/sentAt/);
    const now = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/outcome`, { outcome: "sent", revision: h.body.delivery.revision });
    expect(now.status, JSON.stringify(now.body)).toBe(200);
    expect(now.body.delivery.status).toBe("sent");
    expect(now.body.version.state).toBe("issued");
    const { rows } = await w.pool.query("select sent_at >= handed_at and sent_at <= now() as ok from delivery where id = $1", [d!.id]);
    expect(rows[0].ok).toBe(true);
    // A replay of "now" is the same outcome.
    const replay = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/outcome`, { outcome: "sent", revision: h.body.delivery.revision });
    expect([replay.status, replay.body.replayed]).toEqual([200, true]);
  });

  it("F34: offsets PostgreSQL cannot read, and a sentAt that is not ISO, answer 400, never 500", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const notice = await w.request(w.ownerA, "POST", `/api/agreements/${agreement.id}/oral-notice`, { givenAt: "2026-11-01T10:00:00+16:00", givenBy: w.ownerA.userId, revision: agreement.revision });
    expect(notice.status, JSON.stringify(notice.body)).toBe(400);
    const consent = await w.request(w.ownerA, "POST", `/api/contacts/${p.owner.contactId}/erecords-consent`, { idempotencyKey: key("consent"), projectId: p.projectId, channel: "email", consentedAt: "2026-11-01T10:00:00-23:59", method: "in_writing" });
    expect(consent.status, JSON.stringify(consent.body)).toBe(400);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, { purpose: "quote", versionId: p.versionId, recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }], linkExpiresOn: await localDay(w, 3) });
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    for (const sentAt of ["2026-11-07T10:00:00+16:00", "Sat Nov 07 2026 10:00:00 GMT+1600"]) {
      const o = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/outcome`, { outcome: "sent", sentAt, revision: h.body.delivery.revision });
      expect(o.status, `${sentAt} ${JSON.stringify(o.body)}`).toBe(400);
    }
  });

  it("F35: an execute replay with the same key but another body answers 409 key_reused; the same body replays", async () => {
    const r = await readyToExecute(w);
    const k = key("execute");
    const first = await execute(w, r.agreement, r.owner, { idempotencyKey: k });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const same = await execute(w, r.agreement, r.owner, { idempotencyKey: k });
    expect([same.status, same.body.replayed]).toEqual([200, true]);
    const other = await execute(w, r.agreement, r.owner, {
      idempotencyKey: k,
      executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    expect([other.status, other.body.error]).toEqual([409, "key_reused"]);
  });

  it("F36: the manual e-records consent takes an idempotency key: a replay records one consent", async () => {
    const p = await approvedProject(w, false);
    const body = { idempotencyKey: key("consent"), projectId: p.projectId, channel: "email", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" };
    const first = await w.request(w.ownerA, "POST", `/api/contacts/${p.owner.contactId}/erecords-consent`, body);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await w.request(w.ownerA, "POST", `/api/contacts/${p.owner.contactId}/erecords-consent`, body);
    expect([again.status, again.body.evidenceId]).toEqual([200, first.body.evidenceId]);
    const changed = await w.request(w.ownerA, "POST", `/api/contacts/${p.owner.contactId}/erecords-consent`, { ...body, channel: "sms" });
    expect([changed.status, changed.body.error]).toEqual([409, "key_reused"]);
    const missing = await w.request(w.ownerA, "POST", `/api/contacts/${p.owner.contactId}/erecords-consent`, { ...body, idempotencyKey: undefined });
    expect(missing.status).toBe(400);
    const { rows } = await w.pool.query("select count(*)::int as n from evidence where kind = 'e_records_consent' and subject_id = $1", [p.owner.projectContactId]);
    expect(rows[0].n).toBe(1);
  });

  it("F9: an oral notice by a member whose name the PDF cannot print is refused when it is recorded, not at execution", async () => {
    const invited = await w.request(w.ownerA, "POST", "/api/members", { email: `an-${randomBytes(4).toString("hex")}@company-a.test`, name: "Nguyễn Văn An", role: "estimator" });
    expect(invited.status, JSON.stringify(invited.body)).toBe(201);
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const r = await w.request(w.ownerA, "POST", `/api/agreements/${agreement.id}/oral-notice`, { givenAt: new Date(Date.now() - 1000).toISOString(), givenBy: invited.body.member.user_id, revision: agreement.revision });
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body).toMatchObject({ error: "unprintable_text", fields: ["givenBy"] });
    expect((await w.pool.query("select oral_notice_at from agreement where id = $1", [agreement.id])).rows[0].oral_notice_at).toBeNull();
  });

  it("F22: a returned file (customer bytes) downloads as an attachment under a sandbox policy", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const up = await uploadReturn(w, agreement.id, Buffer.from("%PDF-<html><script>alert(1)</script></html>", "latin1"));
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const got = await w.fetchBytes(w.ownerA, `/api/agreements/${agreement.id}/returns/${up.body.file.id}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-disposition")).toMatch(/^attachment; /);
    expect(got.headers.get("content-security-policy") ?? "").toMatch(/\bsandbox\b/);
    // The agreement's own documents still open inline.
    const contract = await w.fetchBytes(w.ownerA, `/api/agreements/${agreement.id}/documents/contract.pdf`);
    expect(contract.headers.get("content-disposition")).toMatch(/^inline; /);
  });

  it("F40: the same bytes uploaded under another purpose get their own row, so they can be the cancellation's file", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const bytes = signedPaper("notice copy");
    const asSignature = await uploadReturn(w, agreement.id, bytes, "signature");
    expect([asSignature.status, asSignature.body.file.purpose]).toEqual([201, "signature"]);
    const asCancellation = await uploadReturn(w, agreement.id, bytes, "cancellation");
    expect([asCancellation.status, asCancellation.body.file.purpose]).toEqual([201, "cancellation"]);
    expect(asCancellation.body.file.id).not.toBe(asSignature.body.file.id);
    const again = await uploadReturn(w, agreement.id, bytes, "cancellation");
    expect([again.status, again.body.file.id]).toEqual([200, asCancellation.body.file.id]);
  });

  it("F21: the database ties a handoff's link to its delivery's expiry day and purpose", async () => {
    const p = await approvedProject(w, false);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, { purpose: "quote", versionId: p.versionId, recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }], linkExpiresOn: await localDay(w, 3) });
    const handoff = (expiresAt: string, purpose = "documents") => (c: pg.PoolClient) =>
      attemptWithMessage(c, async () => {
        const { rows } = await c.query<{ id: string }>(
          `insert into signed_link (company_id, project_id, version_id, project_contact_id, purpose, files, token_sha256, expires_at)
           select app_company_id(), d.project_id, d.version_id, d.project_contact_id, $3::link_purpose, d.files, $2, ${expiresAt} from delivery d where d.id = $1 returning id`,
          [d!.id, sha256(randomBytes(32)), purpose],
        );
        await c.query("update delivery set status = 'handed', link_id = $1, message_text = 'x', message_sha256 = encode(sha256('x'::bytea), 'hex') where id = $2", [rows[0]!.id, d!.id]);
      });
    const tz = "(select time_zone from company where id = app_company_id())";
    expect(await asMember(w, w.ownerA, handoff("now() + interval '100 years'"))).toMatch(/^42501: /);
    expect(await asMember(w, w.ownerA, handoff(`local_midnight_after(d.link_expires_on, ${tz})`))).toBe("no error");
  });
});

describe.skipIf(!hasDatabase)("T13 review: who may change the company's identity and the channel consent (F4)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv4") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("Crew and Estimator request SQL cannot rewrite the S49 block, the time zone or a contact point's consent; Owner/Admin can", async () => {
    const p = await approvedProject(w, false);
    const tries = (m: Member) =>
      asMember(w, m, async (c) => ({
        legal: await attemptWithMessage(c, "update company set legal_address = '1 Forged Rd, Elsewhere, SD 57000', legal_name = 'Forged LLC' where id = app_company_id()"),
        tz: await attemptWithMessage(c, "update company set time_zone = 'America/Denver' where id = app_company_id()"),
        consent: await attemptWithMessage(c, "update contact_point set consent_email = true, consent_text = true where id = $1", [p.owner.phonePointId]),
      }));
    for (const m of [w.crewA, w.estimatorA]) {
      const out = await tries(m);
      expect(out.legal, m.email).toMatch(/^42501: /);
      expect(out.tz, m.email).toMatch(/^42501: /);
      expect(out.consent, m.email).toMatch(/^42501: /);
    }
    expect(await tries(w.ownerA)).toEqual({ legal: "no error", tz: "no error", consent: "no error" });
    expect((await w.pool.query("select legal_name, time_zone from company where id = $1", [w.companyA])).rows[0]).toEqual({ legal_name: "Synthetic Roofing LLC", time_zone: "America/Chicago" });
  });
});

describe.skipIf(!hasDatabase)("T13 review: the execution record and the link page print the documents' own identity block (F25, F26)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv25") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("after the S49 block changes, the link page and the execution record show the contract's contractor", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const sent = await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, p.owner);
    const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
    await setS49(w, w.ownerA, { legalName: "Renamed Roofing LLC", legalAddress: null });
    const page = await publicLink(w, sent.token, "GET");
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.contractor).toMatchObject({ legalName: "Synthetic Roofing LLC", address: "200 Example St, Sioux Falls, SD 57104" });
    const ran = await execute(w, noticed, p.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const docs = (await w.pool.query<{ kind: string; document_json: string }>("select kind, document_json from agreement_document where agreement_id = $1", [agreement.id])).rows;
    const contractor = (kind: string) => JSON.parse(docs.find((d) => d.kind === kind)!.document_json).contractor;
    expect(contractor("execution_record")).toEqual(contractor("contract"));
    expect(contractor("execution_record").legalName).toBe("Synthetic Roofing LLC");
  });
});

describe.skipIf(!hasDatabase)("T13 review: the oral notice counts only when recorded before execution (F5)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv5") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("a notice entered after execution with an earlier stated time does not satisfy S24 or unlock the override", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, p.owner);
    const ran = await execute(w, sig.body.agreement, p.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    await backdateExecution(w, agreement.id, 30);
    const { rows } = await w.pool.query<{ at: string }>("select to_char((executed_at - interval '1 minute') at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') as at from agreement where id = $1", [agreement.id]);
    const before = await agreementOf(w, p.projectId);
    const late = await w.request(w.ownerA, "POST", `/api/agreements/${agreement.id}/oral-notice`, { givenAt: rows[0]!.at, givenBy: w.ownerA.userId, revision: before.agreement.revision });
    expect(late.status, JSON.stringify(late.body)).toBe(200);
    const page = await agreementOf(w, p.projectId);
    expect(page.agreement.hold.reasons).toContain("oral_notice_missing");
    expect(page.agreement.hold.canOverride).toBe(false);
    const override = await w.request(w.ownerA, "POST", `/api/agreements/${agreement.id}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: customer asked to start" } });
    expect([override.status, override.body.error]).toEqual([409, "oral_notice_missing"]);
    const raw = await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'Synthetic' where id = $1", [agreement.id]));
    expect(raw).toMatch(/^RT409: oral_notice_missing: /);
    expect((await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/order-gate`)).body.allowed).toBe(false);
  });
});

describe.skipIf(!hasDatabase)("T13 review: the order gate reads one snapshot (F10)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv10") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  /** The client, with `between` run (once) right after the first query whose SQL contains `after`. */
  const interleaved = (c: pg.PoolClient, after: string, between: () => Promise<void>): pg.PoolClient => {
    let fired = false;
    return new Proxy(c, {
      get(target, prop) {
        if (prop === "query") {
          return async (...args: unknown[]) => {
            const out = await (target.query as (...a: unknown[]) => Promise<unknown>)(...args);
            const sql = typeof args[0] === "string" ? args[0] : String((args[0] as { text?: string })?.text ?? "");
            if (!fired && sql.includes(after)) {
              fired = true;
              await between();
            }
            return out;
          };
        }
        const v = Reflect.get(target, prop);
        return typeof v === "function" ? v.bind(target) : v;
      },
    }) as pg.PoolClient;
  };

  async function executedAndEnded() {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    await backdateExecution(w, r.agreement.id, 30);
    return r;
  }

  it("a hold release committed between its statements never makes it throw", async () => {
    const r = await executedAndEnded();
    const page = await agreementOf(w, r.projectId);
    const gate = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
      orderGate(
        interleaved(c, "order by case a.state", async () => {
          const rel = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: customer asked to start" } });
          expect(rel.status, JSON.stringify(rel.body)).toBe(200);
        }),
        r.projectId,
      ),
    );
    expect(gate.allowed).toBe(false);
    expect((await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/order-gate`)).body.allowed).toBe(true);
  });

  it("a cancellation committed between its statements never makes it throw", async () => {
    const r = await executedAndEnded();
    const page = await agreementOf(w, r.projectId);
    const rel = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: customer asked to start" } });
    expect(rel.status, JSON.stringify(rel.body)).toBe(200);
    const at = new Date(Date.now() - 60_000).toISOString();
    const gate = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
      orderGate(
        interleaved(c, "order by case a.state", async () => {
          const can = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/cancellation`, { customerSentAt: at, receivedAt: at, method: "mail", revision: rel.body.agreement.revision });
          expect(can.status, JSON.stringify(can.body)).toBe(200);
        }),
        r.projectId,
      ),
    );
    expect(gate.allowed).toBe(true);
    expect((await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/order-gate`)).body.allowed).toBe(false);
  });
});

describe.skipIf(!hasDatabase)("T13 review: handoff messages carry typographic text (F11)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv11") });
    await addPrices(w, w.ownerA, ODD_PRICES);
  });
  afterAll(async () => w?.close());

  async function queuedAgreementSms(mode: "manual" | "simulated" = "manual") {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, {
      purpose: "agreement",
      versionId: p.versionId,
      agreementId: agreement.id,
      mode,
      recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    return d!;
  }

  it("smart punctuation in the legal name becomes ASCII; text a message cannot carry answers 409 naming the field, never 500", async () => {
    await setS49(w, w.ownerA, { legalName: "DeYoung’s Synthetic Roofing – LLC" });
    const d = await queuedAgreementSms();
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/handoff`, {});
    expect(h.status, JSON.stringify(h.body)).toBe(200);
    expect(h.body.message).toContain("DeYoung's Synthetic Roofing - LLC: ");
    const sim = await queuedAgreementSms("simulated");
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${sim.id}/handoff`, {})).status).toBe(200);
    await setS49(w, w.ownerA, { legalName: "Section § Roofing LLC" });
    const bad = await queuedAgreementSms();
    const refused = await w.request(w.ownerA, "POST", `/api/deliveries/${bad.id}/handoff`, {});
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body).toMatchObject({ error: "unsendable_text", field: "companyName" });
    expect((await w.pool.query("select status from delivery where id = $1", [bad.id])).rows[0].status).toBe("queued");
    await setS49(w, w.ownerA, { legalName: `Synthetic ${"Long ".repeat(35)}Roofing LLC` });
    const long = await queuedAgreementSms();
    const tooLong = await w.request(w.ownerA, "POST", `/api/deliveries/${long.id}/handoff`, {});
    expect([tooLong.status, tooLong.body.error]).toEqual([409, "message_too_long"]);
  });
});

describe.skipIf(!hasDatabase)("T13 review: request bodies, origins and errors (F6, F19, F37, F38)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv6") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("F6: a returned-paper upload is authorized before its body is read", async () => {
    const path = `/api/agreements/${"00000000-0000-4000-8000-000000000000"}/returns?purpose=signature`;
    const headers = (m: Member | null) => ({ "Content-Type": "application/pdf", ...(m ? { Cookie: m.cookie } : {}) });
    expect((await partialPost(w, path, headers(null), 49_000_000)).status).toMatch(/^HTTP\/1\.1 401/);
    expect((await partialPost(w, path, headers(w.crewA), 49_000_000)).status).toMatch(/^HTTP\/1\.1 403/);
    // Sales may attach a signed copy on a job he sold (A33a), so his refusal comes after the body; a Project manager is refused before it.
    const pm = await w.addMember(w.companyA, "project_manager", "pm@t13rv6.test");
    expect((await partialPost(w, path, headers(pm), 49_000_000)).status).toMatch(/^HTTP\/1\.1 403/);
  });

  it("F38: a returned file over PHO-3 is refused at once with the returned-file limit, not the photo-chunk message", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const out = await partialPost(w, `/api/agreements/${agreement.id}/returns?purpose=signature`, { "Content-Type": "application/pdf", Cookie: w.ownerA.cookie, "x-rooftec-sha256": "0".repeat(64) }, 50_000_001, 0, 3000);
    expect(out.status).toMatch(/^HTTP\/1\.1 413/);
    const body = JSON.parse(out.body);
    expect(body.error).toBe("too_large");
    expect(body.message).toMatch(/PHO-3/);
    expect(body.message).not.toMatch(/chunks/);
  });

  it("F19: a state-changing request from another origin is refused, before it moves anything", async () => {
    const p = await approvedProject(w, false);
    const [d] = await queue(w, { purpose: "quote", versionId: p.versionId, recipients: [{ projectContactId: p.owner.projectContactId, channel: "in_person" }] });
    const form = { "content-type": "application/x-www-form-urlencoded" };
    const sibling = await rawFetch(w, w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, { ...form, origin: "http://evil.127.0.0.1.nip.test" }, "a=b");
    expect([sibling.status, sibling.body.error]).toEqual([403, "cross_origin"]);
    const fetchSite = await fetch(`${w.baseURL}/api/deliveries/${d!.id}/handoff`, { method: "POST", headers: { ...form, cookie: w.ownerA.cookie, "sec-fetch-site": "same-site" }, body: "a=b" });
    expect(fetchSite.status).toBe(403);
    expect((await w.pool.query("select status from delivery where id = $1", [d!.id])).rows[0].status).toBe("queued");
    // The app's own page, and a client that is not a browser (no Origin, no Sec-Fetch-Site), go through.
    const own = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect(own.body.status, JSON.stringify(own.body)).toBe("sent");
  });

  it("F37: body-parser client errors answer 400 or 415, never 500, on the public link and the API", async () => {
    const r = await rawFetch(w, null, "POST", "/api/public/link/consent", { "content-type": "application/json", "content-encoding": "gzip", "x-rooftec-link": "a".repeat(43) }, "not gzip at all");
    expect(r.status, JSON.stringify(r.body)).toBe(400);
    const unknownEncoding = await rawFetch(w, null, "POST", "/api/public/link/consent", { "content-type": "application/json", "content-encoding": "x-unknown", "x-rooftec-link": "a".repeat(43) }, "{}");
    expect(unknownEncoding.status, JSON.stringify(unknownEncoding.body)).toBe(415);
    const charset = await rawFetch(w, w.ownerA, "POST", "/api/deliveries", { "content-type": "application/json; charset=latin1" }, "{}");
    expect(charset.status, JSON.stringify(charset.body)).toBe(415);
  });
});

describe.skipIf(!hasDatabase)("T13 review: the customer's link (F23, F36)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv23") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  async function reviewLink() {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const sent = await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
    return { ...p, agreement, token: sent.token, linkId: sent.delivery.link.linkId as string };
  }

  it("F36: concurrent consents on one link record one consent", async () => {
    const r = await reviewLink();
    const statuses = await Promise.all(Array.from({ length: 5 }, () => publicLink(w, r.token, "POST", "/consent", {}).then((x) => x.status)));
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 200)).toHaveLength(4);
    const { rows } = await w.pool.query("select count(*)::int as n from evidence where kind = 'e_records_consent' and detail ->> 'link_id' = $1", [r.linkId]);
    expect(rows[0].n).toBe(1);
  });

  it("F20: a large object a link session writes is taken over by the owner at the next start, out of every company's reach", async () => {
    const r = await reviewLink();
    const made = await withLinkTenant(w.requests, sha256(r.token), { readOnly: false }, async (c) =>
      (await c.query<{ oid: string }>("select lo_from_bytea(0, convert_to('from a company A link', 'UTF8'))::text as oid")).rows[0]!.oid,
    );
    expect(made.status).toBe("live");
    const oid = (made as { value: string }).value;
    const readB = () => withTenant(w.requests, { companyId: w.companyB, userId: w.ownerB.userId }, async (c) => (await c.query("select convert_from(lo_get($1::oid), 'UTF8') as t", [oid])).rows[0].t).then((t) => String(t), (e: { code?: string }) => String(e.code));
    expect(await readB()).toBe("from a company A link"); // the known limit, until the start-up takeover
    const pools = await openRuntimePools(w.pool, w.dbUrl, TEST_LOGIN_SECRET);
    try {
      expect(await readB()).toBe("42501");
    } finally {
      await Promise.all([pools.requests.end(), pools.auth.end()]);
      await w.pool.query("select lo_unlink($1::oid)", [oid]);
    }
  });

  it("F23: one simulated signature per link: a fresh key returns the first row, concurrent signs record one, and the page says it was recorded", async () => {
    const r = await reviewLink();
    expect((await publicLink(w, r.token, "POST", "/consent", {})).status).toBe(201);
    const sign = (name = "Pat Example") => publicLink(w, r.token, "POST", "/sign", { typedName: name, shownDocumentSha256: r.agreement.hashes.contract, idempotencyKey: key("sign") });
    const outs = await Promise.all([sign(), sign(), sign()]);
    const ids = new Set(outs.map((o) => o.body.signatureId));
    expect(ids.size, JSON.stringify(outs.map((o) => o.body))).toBe(1);
    expect(outs.map((o) => o.status).sort()).toEqual([200, 200, 201]);
    const later = await sign("Someone Else");
    expect([later.status, later.body.signatureId]).toEqual([200, [...ids][0]]);
    const { rows } = await w.pool.query("select count(*)::int as n from agreement_signature where link_id = $1", [r.linkId]);
    expect(rows[0].n).toBe(1);
    const page = await publicLink(w, r.token, "GET");
    expect(page.body.signed).toMatchObject({ typedName: "Pat Example", simulated: true });
    expect(typeof page.body.signed.at).toBe("string");
  });
});

describe.skipIf(!hasDatabase)("T13 review: the held_until message carries no raw UTC time (F41)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv41"), rulesPack: PACK_48 });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("a raw computed release before the release time names no UTC instant", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const out = await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update agreement set hold_release_kind = 'computed_time' where id = $1", [r.agreement.id]));
    expect(out).toMatch(/^RT409: held_until: /);
    expect(out).not.toMatch(/\+00|\d{2}:\d{2}:\d{2}/);
  });
});


describe.skipIf(!hasDatabase)("T13 review: the export streams returned files once, sized with the photos (F31)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13rv31") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("a returned file is not held in the plan's in-memory records; it is read while the zip streams, hashed, and listed once", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const paper = signedPaper("export");
    expect((await uploadReturn(w, agreement.id, paper)).status).toBe(201);
    const plan = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
      planExport(c, { userId: w.ownerA.userId, schemaVersion: "test", names: async () => new Map() }),
    );
    expect(plan.files.filter((f) => f.path.includes("-return-"))).toEqual([]);
    expect(plan.returned).toEqual([expect.objectContaining({ size: paper.length, sha256: sha256(paper) })]);
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { origin: w.baseURL, cookie: w.ownerA.cookie } });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const path = Object.keys(files).find((k) => k.includes("-return-"))!;
    expect(path).toBe(`agreements/${p.projectId}/${agreement.id}-return-signature-${sha256(paper).slice(0, 12)}.pdf`);
    expect(sha256(files[path]!)).toBe(sha256(paper));
    const manifest = JSON.parse(strFromU8(files["manifest.json"]!));
    expect(manifest.files.filter((f: { path: string }) => f.path === path)).toEqual([expect.objectContaining({ sha256: sha256(paper), bytes: paper.length })]);
    expect(strFromU8(files["SHA256SUMS"]!)).toContain(`${sha256(paper)}  ${path}`);
  });
});
