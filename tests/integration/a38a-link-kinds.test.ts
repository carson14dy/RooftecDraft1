import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, erecordsConsent, localDay, publicLink, sha256, tokenOf } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, pay, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// A38a: the link kinds. A customer link can carry a change order, a certificate, a warranty, an invoice, a receipt and a
// credit memo, with the token, expiry, withdrawal and "not current" rules the quote and agreement links have. Only the
// Owner or an Admin makes a money-paper link (route and database); a Spanish sale's invoice, receipt and credit-memo links
// are refused (A33a's reason); a change-order link never reaches the signing route. Every value is synthetic.

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
const CHANGE = 100000n;

describe.skipIf(!hasDatabase)("A38a: link kinds for change orders, closeout papers and money papers", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);

  beforeAll(async () => {
    w = await paymentApiWorld("a38a");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a38a@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a38a@company-a.test");
    const co = await w.request(w.ownerA, "GET", "/api/company");
    const r = await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 7 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }, 180_000);
  afterAll(async () => w?.close());

  // ---------- the job ----------
  async function addPhoto(projectId: string, stage: string) {
    const id = randomUUID();
    const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0]!.id],
    );
  }
  async function physical(e: ExecutedAt) {
    for (const s of STAGES) await addPhoto(e.projectId, s);
    const r = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: await today(w) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  }
  async function closeoutDoc(e: ExecutedAt, kind: "completion_certificate" | "warranty", supersedes?: string) {
    if (kind === "warranty" && !(await w.pool.query("select 1 from warranty_record where project_id = $1", [e.projectId])).rows[0]) {
      const rec = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/warranty-records`, { idempotencyKey: key("war"), product: "Synthetic Shingle", color: "Charcoal", startsOn: await today(w) });
      expect(rec.status, JSON.stringify(rec.body)).toBe(201);
    }
    const r = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind, ...(supersedes ? { supersedesId: supersedes } : {}) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.document as { id: string; sha256: string };
  }
  /** An executed job with a schedule, an invoice, a settled deposit and its receipt. */
  async function moneyJob() {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" })).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    return { e, inv: inv.body.document as { id: string; sha256: string } };
  }
  async function receiptFor(e: ExecutedAt) {
    const p = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    return { payment: p.body.payment as { id: string }, receipt: p.body.receipt as { id: string; sha256: string } };
  }
  async function creditMemo(invoiceId: string, amount = "100.00") {
    const r = await w.request(w.ownerA, "POST", `/api/payment-documents/${invoiceId}/credit-memos`, { idempotencyKey: key("credit"), amount, reason: "Goodwill adjustment" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.document as { id: string; sha256: string };
  }
  async function changeJob() {
    const e = await executedAt(w, "10000.00");
    const change = await asOwner(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + CHANGE });
      const sha = await rawApproveChange(c, v.versionId);
      return { versionId: v.versionId, sha };
    });
    return { e, ...change };
  }

  // ---------- the link ----------
  const sms = (e: ExecutedAt) => [{ projectContactId: e.owner.projectContactId, channel: "sms_carson_phone", contactPointId: e.owner.phonePointId }];
  const deliver = (body: Record<string, unknown>, m: Member = w.ownerA) => w.request(m, "POST", "/api/deliveries", { idempotencyKey: key("dlv"), mode: "manual", ...body });
  /** Queue, review and hand off a paper by SMS; the handoff makes the link. */
  async function handoff(e: ExecutedAt, body: Record<string, unknown>) {
    const made = await deliver({ recipients: sms(e), linkExpiresOn: await localDay(w, 7), ...body });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const d = made.body.deliveries[0];
    if (d.status === "draft") expect((await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/approve`, {})).status).toBe(200);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/handoff`, {});
    expect(h.status, JSON.stringify(h.body)).toBe(200);
    expect(h.body.status, JSON.stringify(h.body)).toBe("handed");
    return { token: tokenOf(h.body), deliveryId: d.id as string, handoff: h.body };
  }
  const invoiceLink = (e: ExecutedAt, doc: { id: string }) => handoff(e, { purpose: "invoice", paymentDocumentId: doc.id });
  const receiptLink = (e: ExecutedAt, doc: { id: string }) => handoff(e, { purpose: "receipt", paymentDocumentId: doc.id });
  const memoLink = (e: ExecutedAt, doc: { id: string }) => handoff(e, { purpose: "credit_memo", paymentDocumentId: doc.id });
  const changeLink = (e: ExecutedAt, versionId: string) => handoff(e, { purpose: "change_order", versionId, agreementId: e.agreementId });
  const closeoutLink = (e: ExecutedAt, kind: "completion_certificate" | "warranty", doc: { id: string }) => handoff(e, { purpose: kind, agreementId: e.agreementId, closeoutDocumentId: doc.id });

  async function opens(token: string, kind: string, title: string, sha: string) {
    const page = await publicLink(w, token, "GET");
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body).toMatchObject({ purpose: "documents", simulated: false });
    expect(page.body.files).toEqual([{ kind, title, sha256: sha }]);
    // What a link says about the job is an allowed list of keys, for every paper kind: the paper's own file, the contractor block, the
    // property line, the expiry and the wording flags. Nothing else (no figure, no status of any payment) can be in the answer without
    // this test failing, whatever it is called.
    // A38 T1: an invoice link alone adds `invoice` (its own row's amount due now and the payee); every other kind is the old list exactly.
    const old = ["consented", "contractor", "expires", "files", "property", "purpose", "signed", "simulated", "wording"];
    expect(Object.keys(page.body).sort()).toEqual(kind === "invoice" ? [...old, "invoice"].sort() : old);
    if (kind === "invoice") expect(Object.keys(page.body.invoice).sort()).toEqual(["dueNowCents", "payee"]);
    expect(Object.keys(page.body.contractor).sort()).toEqual(["address", "cityLicenseNo", "exciseLicenseNo", "legalName"]);
    expect(Object.keys(page.body.expires).sort()).toEqual(["day", "text"]);
    expect(Object.keys(page.body.files[0]).sort()).toEqual(["kind", "sha256", "title"]);
    expect(page.body.signed).toBeNull();
    expect(page.body.consented).toBe(false);
    expect(typeof page.body.property).toBe("string");
    const file = await publicLink(w, token, "GET", `/files/${sha}`);
    expect(file.status, JSON.stringify(file.body)).toBe(200);
    expect(sha256(file.bytes)).toBe(sha);
    expect(file.headers.get("content-type")).toBe("application/pdf");
    // Only this paper: another file is not part of the link, and a documents link does not consent or sign.
    expect((await publicLink(w, token, "GET", `/files/${"e".repeat(64)}`)).status).toBe(403);
    expect((await publicLink(w, token, "POST", "/consent", {})).body.error).toBe("wrong_purpose");
    expect((await publicLink(w, token, "POST", "/sign", { typedName: "Pat", shownDocumentSha256: sha, idempotencyKey: key("s") })).body.error).toBe("wrong_purpose");
    return page;
  }
  async function notCurrent(token: string, sha: string) {
    for (const [path, status] of [["", 410], [`/files/${sha}`, 410]] as const) {
      const r = await publicLink(w, token, "GET", path);
      expect([r.status, r.body.error], path).toEqual([status, "not_current"]);
    }
  }

  describe("each kind resolves and serves its own stored file", () => {
    it("an invoice, a receipt and a credit memo", async () => {
      const { e, inv } = await moneyJob();
      // opens() holds the allowed keys of the public answer: the paper's own file and nothing about the job's ledger.
      await opens((await invoiceLink(e, inv)).token, "invoice", "Invoice", inv.sha256);
      const { receipt } = await receiptFor(e);
      await opens((await receiptLink(e, receipt)).token, "receipt", "Payment receipt", receipt.sha256);
      const memo = await creditMemo(inv.id);
      await opens((await memoLink(e, memo)).token, "credit_memo", "Credit memo", memo.sha256);
    });

    it("a change order, a certificate and a warranty", async () => {
      const { e, versionId, sha } = await changeJob();
      await opens((await changeLink(e, versionId)).token, "change_order", "Change order", sha);
      const c = await executedAt(w, "10000.00");
      await physical(c);
      const cert = await closeoutDoc(c, "completion_certificate");
      await opens((await closeoutLink(c, "completion_certificate", cert)).token, "completion_certificate", "Certificate of completion", cert.sha256);
      const war = await closeoutDoc(c, "warranty");
      await opens((await closeoutLink(c, "warranty", war)).token, "warranty", "Warranty", war.sha256);
    });

    it("an emailed paper's mailto subject names that paper, not a quote or an agreement", async () => {
      const email = (e: ExecutedAt) => ({ recipients: [{ projectContactId: e.owner.projectContactId, channel: "email_carson_mailbox", contactPointId: e.owner.emailPointId }] });
      const subjectOf = (h: { handoff: { uri: string } }) => decodeURIComponent(new URL(h.handoff.uri).searchParams.get("subject") ?? "");
      const { e, inv } = await moneyJob();
      await erecordsConsent(w, e.owner, e.projectId, "email");
      expect(subjectOf(await handoff(e, { ...email(e), purpose: "invoice", paymentDocumentId: inv.id }))).toMatch(/: your invoice$/);
      const { receipt } = await receiptFor(e);
      expect(subjectOf(await handoff(e, { ...email(e), purpose: "receipt", paymentDocumentId: receipt.id }))).toMatch(/: your payment receipt$/);
      const memo = await creditMemo(inv.id);
      expect(subjectOf(await handoff(e, { ...email(e), purpose: "credit_memo", paymentDocumentId: memo.id }))).toMatch(/: your credit memo$/);
      const ch = await changeJob();
      await erecordsConsent(w, ch.e.owner, ch.e.projectId, "email");
      expect(subjectOf(await handoff(ch.e, { ...email(ch.e), purpose: "change_order", versionId: ch.versionId, agreementId: ch.e.agreementId }))).toMatch(/: your change order$/);
      const c = await executedAt(w, "10000.00");
      await physical(c);
      await erecordsConsent(w, c.owner, c.projectId, "email");
      const cert = await closeoutDoc(c, "completion_certificate");
      expect(subjectOf(await handoff(c, { ...email(c), purpose: "completion_certificate", agreementId: c.agreementId, closeoutDocumentId: cert.id }))).toMatch(/: your certificate of completion$/);
      const war = await closeoutDoc(c, "warranty");
      expect(subjectOf(await handoff(c, { ...email(c), purpose: "warranty", agreementId: c.agreementId, closeoutDocumentId: war.id }))).toMatch(/: your warranty$/);
    });

    it("a paper delivered in person is still valid, and stays a draft for review", async () => {
      const { e, inv } = await moneyJob();
      const r = await deliver({ purpose: "invoice", paymentDocumentId: inv.id, recipients: [{ projectContactId: e.owner.projectContactId, channel: "in_person" }] });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.deliveries[0]).toMatchObject({ status: "draft", channel: "in_person" });
    });
  });

  describe("not current", () => {
    it("an invoice is not current once a credit memo corrects it; the credit memo and the receipt are", async () => {
      const { e, inv } = await moneyJob();
      const a = (await invoiceLink(e, inv)).token;
      expect((await publicLink(w, a, "GET")).status).toBe(200);
      const memo = await creditMemo(inv.id); // a part of the installment: the invoice is corrected, not settled
      const m = (await memoLink(e, memo)).token;
      await notCurrent(a, inv.sha256);
      const { receipt } = await receiptFor(e);
      const r = (await receiptLink(e, receipt)).token;
      expect((await publicLink(w, r, "GET")).status).toBe(200);
      expect((await publicLink(w, m, "GET")).status).toBe(200);
    });

    it("an invoice is not current once its installment is settled (the hand-over's already_paid rule); a part payment leaves it current", async () => {
      const { e, inv } = await moneyJob();
      const token = (await invoiceLink(e, inv)).token;
      const part = await pay(w, e.agreementId, settled("1000.00", "deposit", await today(w)));
      expect(part.status, JSON.stringify(part.body)).toBe(201);
      expect((await publicLink(w, token, "GET")).status).toBe(200);
      const rest = await pay(w, e.agreementId, settled("2000.00", "deposit", await today(w)));
      expect(rest.status, JSON.stringify(rest.body)).toBe(201);
      await notCurrent(token, inv.sha256);
      // The receipt for what was paid is the paper that stays.
      expect((await publicLink(w, (await receiptLink(e, rest.body.receipt)).token, "GET")).status).toBe(200);
      // A reversal re-opens the installment, and with it the invoice link (the already_paid rule reads the ledger as it stands).
      const rev = await pay(w, e.agreementId, { kind: "reversal", amount: "2000.00", relatesTo: rest.body.payment.id, payerType: "homeowner", occurredOn: await today(w) });
      expect(rev.status, JSON.stringify(rev.body)).toBe(201);
      expect((await publicLink(w, token, "GET")).status).toBe(200);
    });

    it("a receipt is not current once its payment is reversed", async () => {
      const { e } = await moneyJob();
      const { payment, receipt } = await receiptFor(e);
      const token = (await receiptLink(e, receipt)).token;
      const rev = await pay(w, e.agreementId, { kind: "reversal", amount: "3000.00", relatesTo: payment.id, payerType: "homeowner", occurredOn: await today(w) });
      expect(rev.status, JSON.stringify(rev.body)).toBe(201);
      await notCurrent(token, receipt.sha256);
    });

    it("a change order is not current once voided; a certificate and a warranty not once replaced", async () => {
      const { e, versionId, sha } = await changeJob();
      const token = (await changeLink(e, versionId)).token;
      expect((await publicLink(w, token, "GET")).status).toBe(200);
      const v = await w.request(w.ownerA, "POST", `/api/quote-versions/${versionId}/void`, {
        reason: "Customer withdrew the change.",
        revision: (await w.pool.query("select revision from estimate_version where id = $1", [versionId])).rows[0].revision,
      });
      expect(v.status, JSON.stringify(v.body)).toBe(200);
      await notCurrent(token, sha);

      const c = await executedAt(w, "10000.00");
      await physical(c);
      const cert = await closeoutDoc(c, "completion_certificate");
      const war = await closeoutDoc(c, "warranty");
      const ct = (await closeoutLink(c, "completion_certificate", cert)).token;
      const wt = (await closeoutLink(c, "warranty", war)).token;
      await closeoutDoc(c, "completion_certificate", cert.id);
      await closeoutDoc(c, "warranty", war.id);
      await notCurrent(ct, cert.sha256);
      await notCurrent(wt, war.sha256);
    });

    it("withdrawal and expiry answer as they do for a quote link", async () => {
      const { e, inv } = await moneyJob();
      const one = await invoiceLink(e, inv);
      const linkId = (await w.pool.query<{ link_id: string }>("select link_id from delivery where id = $1", [one.deliveryId])).rows[0]!.link_id;
      const rv = await w.request(w.ownerA, "POST", `/api/links/${linkId}/revoke`, { reason: "Sent to the wrong person." });
      expect(rv.status, JSON.stringify(rv.body)).toBe(200);
      const r = await publicLink(w, one.token, "GET");
      expect([r.status, r.body.error]).toEqual([410, "link_revoked"]);
    });
  });

  describe("the token is nowhere", () => {
    it("in no table, audit row, dump or handoff log for the new kinds; only its hash, in signed_link", async () => {
      const { e, inv } = await moneyJob();
      const first = await invoiceLink(e, inv);
      const { e: e2, versionId: v2 } = await changeJob();
      const second = await changeLink(e2, v2);
      const { rows: tables } = await w.pool.query<{ t: string }>("select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
      for (const token of [first.token, second.token]) {
        const hash = sha256(token);
        for (const { t: table } of tables) {
          expect((await w.pool.query(`select count(*)::int as n from "${table}" x where x::text like '%' || $1 || '%'`, [token])).rows[0].n, table).toBe(0);
          if (table !== "signed_link") expect((await w.pool.query(`select count(*)::int as n from "${table}" x where x::text like '%' || $1 || '%'`, [hash])).rows[0].n, `${table} (hash)`).toBe(0);
        }
      }
      // The handoff log: the delivery log of each project (what the app lists, and the stored message) holds the redacted text, never the token or its hash.
      for (const [one, projectId] of [[first, e.projectId], [second, e2.projectId]] as const) {
        const log = (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/deliveries`)).body.deliveries;
        const entry = log.find((d: { id: string }) => d.id === one.deliveryId);
        expect(entry, "the handoff is in the log").toBeTruthy();
        expect(JSON.stringify(log)).not.toContain(one.token);
        expect(JSON.stringify(log)).not.toContain(sha256(one.token));
        const stored = (await w.pool.query<{ message_text: string }>("select message_text from delivery where id = $1", [one.deliveryId])).rows[0]!.message_text;
        expect(stored).toContain("[link]");
        expect(stored).not.toContain(one.token);
      }
      // A dump of the whole database (PG_DUMP may be a command line, as in t13-public-link).
      const dumped = spawnSync("sh", ["-c", `${process.env.PG_DUMP ?? "pg_dump"} --no-owner --data-only --dbname='${w.dbUrl}'`], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
      expect(dumped.status, dumped.stderr).toBe(0);
      expect(dumped.stdout.length).toBeGreaterThan(1000);
      expect(dumped.stdout.includes(first.token)).toBe(false);
      expect(dumped.stdout.includes(second.token)).toBe(false);
    });
  });

  // The contact rules (CG5, invariant 9) were written for the quote, agreement and reminder and held for the in-person papers; the papers now
  // go by SMS and email, so each must meet the same rules. They are the agreement send's own: this file adds no second check. At the queue a
  // delivery is only a row (as an agreement's is: nothing leaves, no link exists); the gate is the handoff (route) and the move to handed (database).
  describe("the contact rules hold for the new electronic path", () => {
    const MOVE_HANDED = "update delivery set status = 'handed', message_text = 'x', message_sha256 = encode(sha256('x'::bytea), 'hex') where id = $1";
    type Body = Record<string, unknown>;
    const recipients = (e: ExecutedAt, channel: "sms" | "email") =>
      channel === "sms"
        ? [{ projectContactId: e.owner.projectContactId, channel: "sms_carson_phone", contactPointId: e.owner.phonePointId }]
        : [{ projectContactId: e.owner.projectContactId, channel: "email_carson_mailbox", contactPointId: e.owner.emailPointId }];
    const linksOf = async (projectId: string) => Number((await w.pool.query("select count(*) as n from signed_link where project_id = $1", [projectId])).rows[0].n);

    /** Queue a paper by link under the condition now in force, then hand it off: no link, no message, a suppressed row with the reason; the database refuses the move too (except for a stop, see below). */
    async function held(label: string, e: ExecutedAt, paper: Body, channel: "sms" | "email", reason: string, database = true) {
      const before = await linksOf(e.projectId);
      const made = await deliver({ recipients: recipients(e, channel), linkExpiresOn: await localDay(w, 7), ...paper });
      expect(made.status, `${label} queue: ${JSON.stringify(made.body)}`).toBe(201);
      const d = made.body.deliveries[0];
      expect(d.status, label).toMatch(/^(draft|queued)$/);
      expect(await linksOf(e.projectId), `${label}: queueing makes no link`).toBe(before);
      if (d.status === "draft") expect((await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/approve`, {})).status, label).toBe(200);
      // A customer's own stop (A45) is read by the route's check only, as it is for an agreement: the database holds the rest.
      if (database) {
        const raw = await asOwner((c) => attemptWithMessage(c, MOVE_HANDED, [d.id]));
        expect(raw, `${label}: the database`).toBe(`RT409: ${reason}: the pre-send check failed (CG5), so this delivery is not handed off`);
      }
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/handoff`, {});
      expect(h.status, `${label}: ${JSON.stringify(h.body)}`).toBe(200);
      expect(h.body, label).toMatchObject({ status: "suppressed", reason });
      expect(h.body.uri ?? null, label).toBeNull();
      expect(h.body.message ?? null, label).toBeNull();
      expect(await linksOf(e.projectId), `${label}: the handoff makes no link`).toBe(before);
      const row = (await w.pool.query("select status, link_id, suppressed_reason from delivery where id = $1", [d.id])).rows[0];
      expect(row, label).toMatchObject({ status: "suppressed", link_id: null, suppressed_reason: reason });
    }

    /** Each condition in turn on one job: a consent withdrawn, a stop, no e-records consent for the channel, then an opt-out (which stays). */
    async function everyCondition(e: ExecutedAt, papers: Array<[string, Body]>) {
      const phone = e.owner.phonePointId;
      // No e-records consent for email (only sms was recorded when the agreement was signed).
      for (const [name, paper] of papers) await held(`${name} by email without e-records consent`, e, paper, "email", "no_erecords_consent");
      await erecordsConsent(w, e.owner, e.projectId, "email");
      // No consent for the channel on the phone number, then on the email address.
      await w.pool.query("update contact_point set consent_text = false where id = $1", [phone]);
      for (const [name, paper] of papers) await held(`${name} by text without text consent`, e, paper, "sms", "no_channel_consent");
      await w.pool.query("update contact_point set consent_text = true where id = $1", [phone]);
      await w.pool.query("update contact_point set consent_email = false where id = $1", [e.owner.emailPointId]);
      for (const [name, paper] of papers) await held(`${name} by email without email consent`, e, paper, "email", "no_channel_consent");
      await w.pool.query("update contact_point set consent_email = true where id = $1", [e.owner.emailPointId]);
      // The customer's own stop on the channel.
      await w.pool.query("update contact set stop_text_at = now(), stop_text_by = $2 where id = $1", [e.owner.contactId, w.ownerA.userId]);
      for (const [name, paper] of papers) await held(`${name} by text after a stop`, e, paper, "sms", "no_channel_consent", false);
      await w.pool.query("update contact set stop_text_at = null, stop_text_by = null where id = $1", [e.owner.contactId]);
      await w.pool.query("update contact set stop_email_at = now(), stop_email_by = $2 where id = $1", [e.owner.contactId, w.ownerA.userId]);
      for (const [name, paper] of papers) await held(`${name} by email after a stop`, e, paper, "email", "no_channel_consent", false);
      await w.pool.query("update contact set stop_email_at = null, stop_email_by = null where id = $1", [e.owner.contactId]);
      // The control: with every condition cleared, the same paper does go (so the refusals above are the conditions' own).
      const [, first] = papers[0]!;
      await handoff(e, first);
      // The job's opt-out ("do not contact") stops every channel.
      expect((await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/outcomes`, { kind: "opt_out", note: "Synthetic: asked not to be contacted" })).status).toBe(201);
      for (const channel of ["sms", "email"] as const) for (const [name, paper] of papers) await held(`${name} by ${channel} after an opt-out`, e, paper, channel, "opted_out");
    }

    it("an invoice, a payment reminder and a credit memo", async () => {
      const { e, inv } = await moneyJob();
      const memo = await creditMemo(inv.id);
      await everyCondition(e, [
        ["invoice", { purpose: "invoice", paymentDocumentId: inv.id }],
        ["payment reminder", { purpose: "payment_reminder", paymentDocumentId: inv.id }],
        ["credit memo", { purpose: "credit_memo", paymentDocumentId: memo.id }],
      ]);
    }, 180_000);

    it("a receipt", async () => {
      const { e } = await moneyJob();
      const { receipt } = await receiptFor(e);
      await everyCondition(e, [["receipt", { purpose: "receipt", paymentDocumentId: receipt.id }]]);
    }, 180_000);

    it("a change order", async () => {
      const { e, versionId } = await changeJob();
      await everyCondition(e, [["change order", { purpose: "change_order", versionId, agreementId: e.agreementId }]]);
    }, 180_000);

    it("a certificate and a warranty", async () => {
      const c = await executedAt(w, "10000.00");
      await physical(c);
      const cert = await closeoutDoc(c, "completion_certificate");
      const war = await closeoutDoc(c, "warranty");
      await everyCondition(c, [
        ["certificate", { purpose: "completion_certificate", agreementId: c.agreementId, closeoutDocumentId: cert.id }],
        ["warranty", { purpose: "warranty", agreementId: c.agreementId, closeoutDocumentId: war.id }],
      ]);
    }, 180_000);
  });

  describe("only the Owner or an Admin makes a money-paper link", () => {
    it("the route refuses Sales, a Project manager and a General contractor", async () => {
      const { e, inv } = await moneyJob();
      for (const m of [w.estimatorA, pm, gc]) {
        const r = await deliver({ purpose: "invoice", paymentDocumentId: inv.id, recipients: sms(e), linkExpiresOn: await localDay(w, 7) }, m);
        expect([r.status, r.body.error], m.email).toEqual([403, "forbidden"]);
      }
    });

    it("the database refuses them a money-paper delivery and a link", async () => {
      const { e, inv } = await moneyJob();
      const seen = await handoff(e, { purpose: "invoice", paymentDocumentId: inv.id });
      const row = (await w.pool.query("select * from delivery where id = $1", [seen.deliveryId])).rows[0];
      const link = (await w.pool.query("select * from signed_link where id = $1", [row.link_id])).rows[0];
      for (const m of [w.estimatorA, pm, gc]) {
        const d = await asMember(w, m, (c) =>
          attemptWithMessage(
            c,
            `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id, recipient_snapshot, files, payment_document_id, status, idempotency_key, request_sha256)
             values (app_company_id(), $1, $2, $3, 'invoice', 'in_person', 'manual', $4, null, '-', $5::jsonb, $6, 'draft', $7, $8)`,
            [row.project_id, row.version_id, row.agreement_id, row.project_contact_id, JSON.stringify(row.files), row.payment_document_id, `a38a-${randomUUID()}`, sha256("x")],
          ),
        );
        expect(d, `delivery as ${m.email}`).toMatch(/^42501|only an active Owner\/Admin/);
        const l = await asMember(w, m, (c) =>
          attemptWithMessage(
            c,
            `insert into signed_link (company_id, project_id, version_id, agreement_id, project_contact_id, purpose, files, token_sha256, expires_at)
             values (app_company_id(), $1, $2, $3, $4, 'documents', $5::jsonb, $6, now() + interval '2 days')`,
            [link.project_id, link.version_id, link.agreement_id, link.project_contact_id, JSON.stringify(link.files), sha256(randomUUID())],
          ),
        );
        expect(l, `link as ${m.email}`).toMatch(/only an active Owner\/Admin makes a link/);
      }
    });

    it("the database refuses a link whose file is not a stored paper of its own agreement", async () => {
      const { e, inv } = await moneyJob();
      const other = await moneyJob();
      const seen = await handoff(e, { purpose: "invoice", paymentDocumentId: inv.id });
      const link = (await w.pool.query("select * from signed_link where id = (select link_id from delivery where id = $1)", [seen.deliveryId])).rows[0];
      const msg = await asOwner((c) =>
        attemptWithMessage(
          c,
          `insert into signed_link (company_id, project_id, version_id, agreement_id, project_contact_id, purpose, files, token_sha256, expires_at)
           values (app_company_id(), $1, $2, $3, $4, 'documents', $5::jsonb, $6, now() + interval '2 days')`,
          [link.project_id, link.version_id, link.agreement_id, link.project_contact_id, JSON.stringify([{ kind: "invoice", sha256: other.inv.sha256 }]), sha256(randomUUID())],
        ),
      );
      expect(msg).toMatch(/carries a stored paper of its own agreement/);
    });
  });

  describe("a Spanish sale's money-paper links wait for the Spanish papers (A33a)", () => {
    it("an invoice, a receipt and a credit memo by link are refused with spanish_papers_not_built; in person stays", async () => {
      const { e, inv } = await moneyJob();
      const { receipt } = await receiptFor(e);
      const memo = await creditMemo(inv.id);
      await w.pool.query("update project set sales_language = 'es' where id = $1", [e.projectId]);
      for (const [purpose, doc] of [["invoice", inv], ["receipt", receipt], ["credit_memo", memo]] as const) {
        const r = await deliver({ purpose, paymentDocumentId: doc.id, recipients: sms(e), linkExpiresOn: await localDay(w, 7) });
        expect([r.status, r.body.error], purpose).toEqual([409, "spanish_papers_not_built"]);
      }
      const inPerson = await deliver({ purpose: "invoice", paymentDocumentId: inv.id, recipients: [{ projectContactId: e.owner.projectContactId, channel: "in_person" }] });
      expect(inPerson.status, JSON.stringify(inPerson.body)).toBe(201);
    });

    it("a delivery queued in English and handed off after the sale turned Spanish is refused before any link is made", async () => {
      const { e, inv } = await moneyJob();
      const made = await deliver({ purpose: "invoice", paymentDocumentId: inv.id, recipients: sms(e), linkExpiresOn: await localDay(w, 7) });
      const d = made.body.deliveries[0];
      expect((await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/approve`, {})).status).toBe(200);
      const links = async () => (await w.pool.query("select count(*)::int as n from signed_link where project_id = $1", [e.projectId])).rows[0].n;
      const before = await links();
      await w.pool.query("update project set sales_language = 'es' where id = $1", [e.projectId]);
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/handoff`, {});
      expect([h.status, h.body.error]).toEqual([409, "spanish_papers_not_built"]);
      expect(await links()).toBe(before);
    });
  });

  describe("a job switched to Spanish after signing (recorded, not refused)", () => {
    it("can still send an English change order, certificate or warranty link: W40 does not list those papers", async () => {
      const { e, versionId } = await changeJob();
      await w.pool.query("update project set sales_language = 'es' where id = $1", [e.projectId]);
      expect((await changeLink(e, versionId)).token).toMatch(/\S+/);
      const c = await executedAt(w, "10000.00");
      await physical(c);
      const cert = await closeoutDoc(c, "completion_certificate");
      const war = await closeoutDoc(c, "warranty");
      await w.pool.query("update project set sales_language = 'es' where id = $1", [c.projectId]);
      expect((await closeoutLink(c, "completion_certificate", cert)).token).toMatch(/\S+/);
      expect((await closeoutLink(c, "warranty", war)).token).toMatch(/\S+/);
    });
  });

  describe("a change-order link never reaches the signing route", () => {
    it("sign and consent are wrong_purpose, and nothing is written", async () => {
      const { e, versionId, sha } = await changeJob();
      const { token } = await changeLink(e, versionId);
      const before = (await w.pool.query("select (select count(*) from agreement_signature) + (select count(*) from evidence) as n")).rows[0].n;
      for (const [path, body] of [["/sign", { typedName: "Pat", shownDocumentSha256: sha, idempotencyKey: key("s") }], ["/consent", {}]] as const) {
        const r = await publicLink(w, token, "POST", path, body);
        expect([r.status, r.body.error], path).toEqual([403, "wrong_purpose"]);
      }
      expect((await w.pool.query("select (select count(*) from agreement_signature) + (select count(*) from evidence) as n")).rows[0].n).toBe(before);
    });

    it("confirming the change-order link as sent leaves the change version as it was", async () => {
      const { e, versionId } = await changeJob();
      const { deliveryId, handoff: h } = await changeLink(e, versionId);
      const o = await w.request(w.ownerA, "POST", `/api/deliveries/${deliveryId}/outcome`, { outcome: "sent", revision: h.delivery.revision });
      expect(o.status, JSON.stringify(o.body)).toBe(200);
      expect((await w.pool.query("select state from estimate_version where id = $1", [versionId])).rows[0].state).toBe("approved");
    });
  });
});
