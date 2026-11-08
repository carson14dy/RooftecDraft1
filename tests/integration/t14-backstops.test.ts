import { buildInvoice, canonicalJson, entered, paymentDocumentToCanonical, type S49Block } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 backstops (plan section 10): the six payment tables are append-only below every grant. The owner's login is a
// superuser, so it passes row-level security and grants; the append-only and no-truncate triggers still refuse it. One
// stored row in each table makes the row triggers fire. Every value is synthetic.

const TABLES = ["payment_schedule", "installment", "inbound_event", "payment_event", "payment_document", "work_day"];
const PDF = Buffer.from("%PDF-1.4\n% synthetic\n%%EOF\n", "latin1");
const ent = (v: string) => entered(v, "synthetic test", "");
const S49: S49Block = { legalName: ent("Synthetic Roofing LLC"), address: ent("200 Example St, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };

describe.skipIf(!hasDatabase)("T14 backstops: append-only payment tables", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14back");
    const e = await executedAgreement(w);
    const amt = splitThree(e.totalCents);
    const sid = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: amt }));
    await asMember(w, w.ownerA, async (c: pg.PoolClient) => {
      // A manual settled deposit: its inbound row, then the payment row that applies it.
      const eventId = key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);
      const payload = canonicalJson({
        kind: "settled", amount: amt.deposit, installment: "deposit", relatesTo: null, payerType: "homeowner", payerContactId: null,
        occurredOn: "2026-11-07", tender: "check", reference: null,
      });
      const inb = await c.query<{ id: string }>(
        `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, received_by, received_xact)
         values (app_company_id(), $1, $2, 'manual', $3, $4, $5, 'manual', app_user_id(), 0) returning id`,
        [e.projectId, e.agreementId, eventId, payload, sha256(payload)],
      );
      await c.query(
        `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, payer_type, occurred_on,
                                    tender, capability_mode, recorded_by, recorded_xact)
         values (app_company_id(), $1, $2, $3, $4, 'settled', $5::bigint, 'deposit', 'homeowner', '2026-11-07', 'check', 'manual', app_user_id(), 0)`,
        [e.projectId, e.agreementId, sid, inb.rows[0]!.id, amt.deposit.toString()],
      );
      // The progress invoice nets the settled deposit.
      const doc = buildInvoice({
        s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"), issuedDay: "2026-11-07", installment: "progress",
        dueUpon: ent("at material delivery"), contract: e.totalCents, paidToDate: amt.deposit, dueNow: amt.progress, lienWaiver: "none",
      });
      const json = paymentDocumentToCanonical(doc);
      const idem = key("doc");
      await c.query(
        `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, schema, contract_cents, paid_to_date_cents, due_now_cents,
                                       number_unknown_reason, document_json, document_json_sha256, pdf, byte_size, sha256, idempotency_key, request_sha256, created_by, created_xact)
         values (app_company_id(), $1, $2, $3, 'invoice', 'progress', 'rooftec.invoice/1', $4::bigint, $5::bigint, $6::bigint, 'NUM-1 format not set',
                 $7, $8, $9::bytea, octet_length($9::bytea), encode(sha256($9::bytea), 'hex'), $10, $11, app_user_id(), 0)`,
        [e.projectId, e.agreementId, sid, e.totalCents.toString(), amt.deposit.toString(), amt.progress.toString(), json, sha256(json), PDF, idem, sha256(idem)],
      );
      await c.query(
        `insert into work_day (company_id, agreement_id, work_day, idempotency_key, request_sha256, entered_by, entered_xact)
         select company_id, id, (now() at time zone time_zone)::date, $2, $3, app_user_id(), 0 from agreement where id = $1`,
        [e.agreementId, key("wd"), sha256("wd")],
      );
    });
  });
  afterAll(async () => w?.close());

  it("each table holds a stored row", async () => {
    for (const t of TABLES) expect(Number((await w.pool.query(`select count(*)::int as n from ${t}`)).rows[0].n), t).toBeGreaterThan(0);
  });

  it("update and delete are refused by the append-only trigger even to the owner's login, which passes every grant", async () => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      for (const t of TABLES) {
        expect(await attemptWithMessage(c, `update ${t} set company_id = company_id`), `update ${t}`).toMatch(new RegExp(`^42501: ${t} is append-only`));
        expect(await attemptWithMessage(c, `delete from ${t}`), `delete ${t}`).toMatch(new RegExp(`^42501: ${t} is append-only`));
      }
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  it("truncate is refused by the no-truncate trigger even to the owner's login", async () => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      // work_day and payment_document's dependants aside, the payment tables are referenced, so a bare truncate would stop
      // at the foreign keys; the leaf table work_day shows its own trigger, and cascade reaches every other one.
      expect(await attemptWithMessage(c, "truncate work_day")).toMatch(/^42501: work_day is append-only/);
      for (const t of TABLES) expect(await attemptWithMessage(c, `truncate ${t} cascade`), t).toMatch(/^42501: \w+ is append-only/);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});
