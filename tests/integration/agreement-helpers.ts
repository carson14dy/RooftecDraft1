import { createHash, randomBytes } from "node:crypto";
import net from "node:net";

import { RULES_PACK_DATA, type RulesPack, rulesPackFromData } from "@rooftec/domain/server";
import pg from "pg";
import { expect } from "vitest";

import { buildRoof, endPool, type Member, type World } from "./helpers";
import { CASH, ODD_PRICES, addPrices, approved, key, oneSection, prepared } from "./quote-helpers";

// T13 test helpers: synthetic contacts, the S49 block, an approved version, an agreement through to execution, the
// public link's requests, and backdating in the test database only. Every name, number and address is synthetic.

/** The test-only pack: rules pack 0.1's data with a synthetic 48-hour mail grace (CLK-6 is unset on the constants page). */
export const PACK_48: RulesPack = rulesPackFromData(
  { ...(RULES_PACK_DATA as Record<string, unknown>), version: "synthetic-t13", "CLK-6": { graceHours: "48" } },
  { allowSynthetic: true },
);

export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

/** A tiny synthetic "signed paper" PDF: unique bytes each call. */
export function signedPaper(label = "signed"): Buffer {
  return Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
}

let phoneSeq = 10;
export interface SeededContact {
  contactId: string;
  projectContactId: string;
  phonePointId: string;
  emailPointId: string;
  phone: string;
  email: string;
  name: string;
}

/** A contact on the project (seeded as the owner, like a CLI import): a phone with text consent and an email with email consent. */
export async function seedContact(
  w: World,
  companyId: string,
  projectId: string,
  name: string,
  role: "owner" | "signer" | "payer" = "owner",
  consent: { text?: boolean; email?: boolean } = {},
): Promise<SeededContact> {
  phoneSeq += 1;
  const digits = `60555501${String(phoneSeq).padStart(2, "0")}`;
  const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}.${phoneSeq}@example.test`;
  const contactId = (await w.pool.query<{ id: string }>("insert into contact (company_id, name) values ($1, $2) returning id", [companyId, name])).rows[0]!.id;
  const phonePointId = (
    await w.pool.query<{ id: string }>(
      "insert into contact_point (company_id, contact_id, kind, value, normalized, consent_text) values ($1, $2, 'phone', $3, $4, $5) returning id",
      [companyId, contactId, `605-555-01${String(phoneSeq).padStart(2, "0")}`, digits, consent.text ?? true],
    )
  ).rows[0]!.id;
  const emailPointId = (
    await w.pool.query<{ id: string }>(
      "insert into contact_point (company_id, contact_id, kind, value, normalized, consent_email) values ($1, $2, 'email', $3, $3, $4) returning id",
      [companyId, contactId, email, consent.email ?? true],
    )
  ).rows[0]!.id;
  const projectContactId = (
    await w.pool.query<{ id: string }>(
      "insert into project_contact (company_id, project_id, contact_id, role, is_primary) values ($1, $2, $3, $4, $5) returning id",
      [companyId, projectId, contactId, role, role === "owner"],
    )
  ).rows[0]!.id;
  return { contactId, projectContactId, phonePointId, emailPointId, phone: digits, email, name };
}

/** The S49 block through PATCH /company (synthetic values). */
export async function setS49(w: World, m: Member = w.ownerA, over: Record<string, unknown> = {}, phone: string | null = "605-555-0100") {
  const company = await w.request(m, "GET", "/api/company");
  const r = await w.request(m, "PATCH", "/api/company", {
    name: company.body.name,
    revision: company.body.revision,
    legalName: "Synthetic Roofing LLC",
    legalAddress: "200 Example St, Sioux Falls, SD 57104",
    ...over,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  // The company phone prints on the notices and is never unknown (A33b1): an agreement cannot be prepared without it.
  if (phone !== null) {
    const p = await w.request(m, "PUT", "/api/company/legal", { companyPhone: phone, companyEmail: "office@example.test" });
    expect([200, 201], JSON.stringify(p.body)).toContain(p.status);
  }
  return r.body;
}

let addressSeq = 0;
export interface ApprovedProject {
  projectId: string;
  propertyId: string;
  versionId: string;
  owner: SeededContact;
}

/** A Project with a roof, one owner contact, and an approved version (the world's settings decide CLK-10). */
export async function approvedProject(w: World, prices = true, m: Member = w.ownerA): Promise<ApprovedProject> {
  if (prices) await addPrices(w, m, ODD_PRICES);
  addressSeq += 1;
  const built = await buildRoof(w, m, `${addressSeq} Synthetic Agreement Way`, oneSection("2200", "6.00"), m);
  const owner = await seedContact(w, m === w.ownerB ? w.companyB : w.companyA, built.projectId, `Pat Example ${addressSeq}`, "owner");
  const v = await prepared(w, m, built.projectId, { pricing: CASH });
  if (m === w.ownerA) await approved(w, m, v.version.id);
  else {
    const read = await w.request(m, "GET", `/api/quote-versions/${v.version.id}`);
    const r = await w.request(m, "POST", `/api/quote-versions/${v.version.id}/approve`, { revision: read.body.version.revision, snapshotSha256: read.body.hashes.snapshotSha256 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }
  return { projectId: built.projectId, propertyId: built.propertyId, versionId: v.version.id, owner };
}

/**
 * A request that, when it answers 409 acknowledge_required (legal1: a warning, never a wall), is sent again with every pending warning acknowledged.
 * A test of a gate itself sends w.request directly instead.
 */
export async function acknowledging(w: World, m: Member, method: string, path: string, body: Record<string, unknown>) {
  const first = await w.request(m, method, path, body);
  if (first.status !== 409 || first.body.error !== "acknowledge_required") return first;
  const prints = (first.body.warnings as Array<{ fingerprint: string; acknowledged: unknown }>).filter((x) => !x.acknowledged).map((x) => x.fingerprint);
  return w.request(m, method, path, { ...body, acknowledge: prints });
}

/** POST /quote-versions/:id/agreements, expecting 201 (a legal warning is acknowledged on the way). */
export async function prepareAgreement(w: World, versionId: string, signers: Array<{ projectContactId: string; relationship?: string }>, over: Record<string, unknown> = {}) {
  const r = await acknowledging(w, w.ownerA, "POST", `/api/quote-versions/${versionId}/agreements`, {
    idempotencyKey: key("agreement"),
    signers: signers.map((s) => ({ relationship: "owner", ...s })),
    paperOfRecord: "rooftec_pdf",
    ownerCheck: { source: "county_record", on: "2026-11-02" },
    ...over,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.agreement;
}

export async function agreementOf(w: World, projectId: string, m: Member = w.ownerA) {
  const r = await w.request(m, "GET", `/api/projects/${projectId}/agreement`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

export async function erecordsConsent(w: World, c: SeededContact, projectId: string, channel: "sms" | "email" = "sms", m: Member = w.ownerA) {
  const r = await w.request(m, "POST", `/api/contacts/${c.contactId}/erecords-consent`, {
    idempotencyKey: key("consent"),
    projectId,
    channel,
    consentedAt: new Date(Date.now() - 60_000).toISOString(),
    method: "in_writing",
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}

/** Queue a delivery (one recipient), expecting 201. */
export async function queue(w: World, body: Record<string, unknown>, m: Member = w.ownerA) {
  const r = await w.request(m, "POST", "/api/deliveries", { idempotencyKey: key("delivery"), mode: "manual", ...body });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.deliveries as Array<Record<string, any>>;
}

/** The token in a handoff's composed message, from the URL fragment. */
export function tokenOf(handoff: { message?: string | null; uri?: string | null }): string {
  const m = /#t=([A-Za-z0-9_-]+)/.exec(handoff.message ?? handoff.uri ?? "");
  if (!m) throw new Error(`no link in ${JSON.stringify(handoff)}`);
  return m[1]!;
}

/** Queue an agreement SMS to the contact, hand it off, and confirm it sent: returns the token and the delivery. */
export async function sendAgreementSms(w: World, p: { versionId: string; agreementId: string; contact: SeededContact; linkExpiresOn: string; purpose?: string }) {
  const [d] = await queue(w, {
    purpose: p.purpose ?? "agreement",
    versionId: p.versionId,
    agreementId: p.agreementId,
    recipients: [{ projectContactId: p.contact.projectContactId, channel: "sms_carson_phone", contactPointId: p.contact.phonePointId }],
    linkExpiresOn: p.linkExpiresOn,
  });
  const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
  expect(h.status, JSON.stringify(h.body)).toBe(200);
  expect(h.body.status, JSON.stringify(h.body)).toBe("handed");
  const sentAt = new Date().toISOString();
  const o = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/outcome`, { outcome: "sent", sentAt, revision: h.body.delivery.revision });
  expect(o.status, JSON.stringify(o.body)).toBe(200);
  return { token: tokenOf(h.body), delivery: o.body.delivery, handoff: h.body };
}

export async function uploadReturn(w: World, agreementId: string, bytes: Buffer = signedPaper(), purpose = "signature", headers: Record<string, string> = {}) {
  return w.send(w.ownerA, "POST", `/api/agreements/${agreementId}/returns?purpose=${purpose}`, bytes, {
    "content-type": "application/pdf",
    "x-rooftec-sha256": sha256(bytes),
    ...headers,
  });
}

/** Record a signed return for the contact (uploaded first), with its acknowledgment unless told not to. */
export async function recordSignature(w: World, a: { id: string; hashes: { contract: string; notice: string } }, contact: SeededContact, over: Record<string, unknown> = {}) {
  const up = await uploadReturn(w, a.id);
  expect([200, 201], JSON.stringify(up.body)).toContain(up.status);
  const now = new Date().toISOString();
  return w.request(w.ownerA, "POST", `/api/agreements/${a.id}/signatures`, {
    idempotencyKey: key("signature"),
    projectContactId: contact.projectContactId,
    method: "pdf_returned",
    returnedFileId: up.body.file.id,
    signedAtStated: now,
    noticeAcknowledgedAt: now,
    contractSha256: a.hashes.contract,
    noticeSha256: a.hashes.notice,
    ...over,
  });
}

/** Oral notice by the Owner/Admin, now. */
export async function oralNotice(w: World, agreementId: string, revision: number) {
  const r = await w.request(w.ownerA, "POST", `/api/agreements/${agreementId}/oral-notice`, { givenAt: new Date(Date.now() - 1000).toISOString(), givenBy: w.ownerA.userId, revision });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.agreement;
}

/** The local day `days` from today in America/Chicago, from SQL. */
export async function localDay(w: World, days = 0): Promise<string> {
  const { rows } = await w.pool.query<{ d: string }>("select to_char((now() at time zone 'America/Chicago')::date + $1::int, 'YYYY-MM-DD') as d", [days]);
  return rows[0]!.d;
}

/**
 * An approved project with an agreement to its owner, delivered by SMS (sent), signed (manual, acknowledged) and with
 * the oral notice recorded: ready to execute. The world needs CLK-10 set (syntheticFull) for execution to go through.
 */
export async function readyToExecute(w: World, opts: { prices?: boolean } = {}) {
  const p = await approvedProject(w, opts.prices ?? false);
  const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
  await erecordsConsent(w, p.owner, p.projectId, "sms");
  const sent = await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
  const sig = await recordSignature(w, agreement, p.owner);
  expect(sig.status, JSON.stringify(sig.body)).toBe(201);
  const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
  return { ...p, agreement: noticed, token: sent.token, delivery: sent.delivery };
}

export async function execute(w: World, agreement: { id: string; revision: number }, contact: SeededContact, over: Record<string, unknown> = {}) {
  return acknowledging(w, w.ownerA, "POST", `/api/agreements/${agreement.id}/execute`, {
    idempotencyKey: key("execute"),
    revision: agreement.revision,
    executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }],
    ...over,
  });
}

/** A request to the customer's public link: the token in the X-Rooftec-Link header only. */
export async function publicLink(w: World, token: string | null, method: "GET" | "POST", path = "", body?: unknown) {
  const res = await fetch(`${w.baseURL}/api/public/link${path}`, {
    method,
    headers: { origin: w.baseURL, ...(body === undefined ? {} : { "content-type": "application/json" }), ...(token === null ? {} : { "x-rooftec-link": token }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const bytes = Buffer.from(await res.arrayBuffer());
  let json: any = null;
  if ((res.headers.get("content-type") ?? "").includes("json")) json = JSON.parse(bytes.toString("utf8"));
  return { status: res.status, body: json, bytes, headers: res.headers };
}

/**
 * Moves an executed agreement `days` into the past, in the test database only: its times, its signatures, its clocks and
 * their local days, with the triggers set aside for this one transaction (replica role, a test-only tool that
 * tests/unit/no-trigger-bypass.test.ts allows in tests/ and forbids everywhere else).
 */
export async function backdateExecution(w: World, agreementId: string, days: number) {
  const c = await w.pool.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const shift = `make_interval(days => ${Number(days)})`;
    await c.query(
      `update agreement set approved_at = approved_at - ${shift}, executed_at = executed_at - ${shift},
              oral_notice_at = oral_notice_at - ${shift}, oral_notice_recorded_at = oral_notice_recorded_at - ${shift} where id = $1`,
      [agreementId],
    );
    await c.query(
      `update agreement_signature set signed_at_stated = signed_at_stated - ${shift}, notice_acknowledged_at = notice_acknowledged_at - ${shift},
              recorded_at = recorded_at - ${shift} where agreement_id = $1`,
      [agreementId],
    );
    await c.query(
      `update deadline_clock set starts_at = starts_at - ${shift}, due_at = due_at - ${shift}, start_local_day = start_local_day - ${Number(days)},
              due_local_day = due_local_day - ${Number(days)} where agreement_id = $1`,
      [agreementId],
    );
    await c.query("commit");
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

/** Expires a link, in the test database only (replica role, as above). */
export async function expireLink(w: World, linkId: string) {
  const c = await w.pool.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query("update signed_link set expires_at = now() - interval '1 minute' where id = $1", [linkId]);
    await c.query("commit");
  } finally {
    c.release();
  }
}

/**
 * The first half of an execution done by hand in raw SQL, as the acting member inside withTenant: the version accepted
 * through quote_acceptance evidence, and an execution record stored in this transaction. Returns the evidence id, which
 * the agreement's move to executed names. Each statement throws as the database refuses it.
 */
export async function rawAcceptAndRecord(c: pg.PoolClient, r: { versionId: string; agreementId: string }): Promise<string> {
  const v = (await c.query<{ document_sha256: string }>("select document_sha256 from estimate_version where id = $1", [r.versionId])).rows[0]!;
  const ev = await c.query<{ id: string }>(
    "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail) values (app_company_id(), 'quote_acceptance', 'manual', 'estimate_version', $1, $2) returning id",
    [r.versionId, JSON.stringify({ documentSha256: v.document_sha256 })],
  );
  await c.query("update estimate_version set state = 'accepted', accepted_evidence_id = $1, acceptance_key = $2 where id = $3", [ev.rows[0]!.id, `agreement:${r.agreementId}`, r.versionId]);
  const pdf = Buffer.from("%PDF-1.4\n% synthetic execution record\n%%EOF\n", "latin1");
  await c.query(
    `insert into agreement_document (company_id, agreement_id, kind, schema, document_json, document_json_sha256, pdf, byte_size, sha256)
     values (app_company_id(), $1, 'execution_record', 'rooftec.execution-record/1', '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), $2::bytea, octet_length($2::bytea), encode(sha256($2::bytea), 'hex'))`,
    [r.agreementId, pdf],
  );
  return ev.rows[0]!.id;
}

/** The move to executed, in raw SQL, naming the acceptance evidence. */
export async function rawExecuteMove(c: pg.PoolClient, agreementId: string, evidenceId: string) {
  await c.query("update agreement set state = 'executed', execution_key = $1, acceptance_evidence_id = $2 where id = $3", [`raw-${randomBytes(8).toString("hex")}`, evidenceId, agreementId]);
}

/** The SD, FTC and hold clocks of an agreement executed in this transaction, computed as the server does and inserted in raw SQL. */
export async function rawClocks(c: pg.PoolClient, agreementId: string, pack: RulesPack) {
  const { computeAgreementClocks } = await import("../../server/clocks");
  const a = (
    await c.query<{ at: string; tz: string; v: string; s: string; rs: "SD" | "unknown" }>(
      `select to_char(executed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at, time_zone as tz, rules_pack_version as v, rules_pack_sha256 as s, rule_set as rs
         from agreement where id = $1`,
      [agreementId],
    )
  ).rows[0]!;
  const clocks = await computeAgreementClocks(c, { executedAt: a.at, timeZone: a.tz, pack, ruleSet: a.rs });
  for (const row of clocks.rows) {
    await c.query(
      `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, unknown_reason, rule, rules_pack_version, rules_pack_sha256)
       values (app_company_id(), $1, $2, $3, $4::timestamptz, $5::date, $6::timestamptz, $7::date, $8, $9, $10, $11)`,
      [agreementId, row.kind, row.trigger, row.startsAt, row.startLocalDay, row.dueAt, row.dueLocalDay, row.unknownReason, JSON.stringify(row.rule), a.v, a.s],
    );
  }
}

/** An executed copy for one signer, queued in raw SQL with its bound documents and handed over in person. */
export async function rawExecutedCopy(c: pg.PoolClient, r: { projectId: string; versionId: string; agreementId: string; projectContactId: string }) {
  await c.query(
    `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
       recipient_snapshot, files, status, idempotency_key, request_sha256)
     values (app_company_id(), $1, $2, $3, 'executed_copy', 'in_person', 'manual', $4, null, '-',
             delivery_bound_files(app_company_id(), 'executed_copy', $2, $3), 'queued', $5, $6)`,
    [r.projectId, r.versionId, r.agreementId, r.projectContactId, `raw-copy-${randomBytes(8).toString("hex")}`, sha256(`raw-copy-${r.projectContactId}`)],
  );
}

/** One statement (or a few, as a function) in a savepoint, rolled back: "no error", or the database's code and message. */
export async function attemptWithMessage(c: pg.PoolClient, statement: string | (() => Promise<unknown>), params: unknown[] = []): Promise<string> {
  await c.query("savepoint attempt_m");
  try {
    if (typeof statement === "string") await c.query(statement, params);
    else await statement();
    return "no error";
  } catch (error) {
    const e = error as { code?: string; message?: string };
    return `${e.code}: ${e.message}`;
  } finally {
    await c.query("rollback to savepoint attempt_m");
  }
}

/** A pool of one connection on the request login, signing as the world's request pool does (F12 escape-6 tests). */
export async function oneConnectionPool(w: World, secret: string) {
  const { createPool, signTenantsOn } = await import("../../server/db");
  const { loginPassword, loginUrl } = await import("../../server/db-logins");
  const pool = createPool(loginUrl(w.dbUrl, "rooftec_web", loginPassword(secret, "rooftec_web")), { name: "t13-one", max: 1 });
  const key = (await w.pool.query<{ key: Buffer }>("select key from tenant_key")).rows[0]!.key;
  signTenantsOn(pool, key);
  return { pool, key, end: () => endPool(pool) };
}

export { pg };

/** A raw HTTP request that sends its headers and part of its body, then waits: the status line and body, or "(no answer)". */
export async function partialPost(w: World, path: string, headers: Record<string, string>, contentLength: number, sendBytes = 1024, waitMs = 1500): Promise<{ status: string; body: string }> {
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
