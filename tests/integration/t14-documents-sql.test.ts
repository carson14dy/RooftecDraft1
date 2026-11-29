import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  buildCreditMemo,
  buildInvoice,
  buildReceipt,
  canonicalJson,
  entered,
  paymentDocumentToCanonical,
  type CreditMemoDocument,
  type InvoiceDocument,
  type ReceiptDocument,
  type S49Block,
} from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 (P4, P18, C.2, invariant 2): invoices, receipts and credit memos at the database layer. Documents are built with
// the domain builders and stored through request SQL (role rooftec_app, row-level security applies); the database
// recomputes every figure, so a forged one is refused. Every value is synthetic.

const PDF = Buffer.from("%PDF-1.4\n% synthetic\n%%EOF\n", "latin1");
const DAY = "2026-11-07";
const ent = (v: string) => entered(v, "synthetic test", "");
const S49: S49Block = { legalName: ent("Synthetic Roofing LLC"), address: ent("200 Example St, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };
const REASON = "NUM-1 format not set";

type Kind = "deposit" | "progress" | "final";
interface Setup {
  e: ExecutedAgreement;
  amt: { deposit: bigint; progress: bigint; final: bigint };
  scheduleId: string;
}

describe.skipIf(!hasDatabase)("T14: payment_document", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14docs");
  });
  afterAll(async () => w?.close());

  const fresh = async (): Promise<Setup> => {
    const e = await executedAgreement(w);
    const amt = splitThree(e.totalCents);
    const scheduleId = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: amt }));
    return { e, amt, scheduleId };
  };
  const total = (s: Setup) => s.e.totalCents;

  // ---------- ledger rows through request SQL (local helpers) ----------
  interface Pay {
    kind?: "settled" | "pending";
    amount: bigint;
    installment: Kind;
    mode?: "manual" | "simulated";
  }
  async function record(c: pg.PoolClient, s: Setup, p: Pay): Promise<string> {
    const mode = p.mode ?? "manual";
    const kind = p.kind ?? "settled";
    // no digits: a random hex key can hold 12 in a row, which the card-like guard refuses
    const eventId = key("ev").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);
    const body: Record<string, unknown> = {
      kind, amount: p.amount, installment: p.installment, relatesTo: null, payerType: "homeowner", payerContactId: null,
      occurredOn: DAY, tender: mode === "manual" ? "check" : null, reference: null,
    };
    if (mode === "simulated") body.eventId = eventId;
    const payload = canonicalJson(body);
    const inb = await c.query<{ id: string }>(
      `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, received_by, received_xact)
       values (app_company_id(), $1, $2, $3::inbound_source, $4, $5, encode(sha256(convert_to($5::text, 'UTF8')), 'hex'), $6::capability_mode, app_user_id(), 0) returning id`,
      [s.e.projectId, s.e.agreementId, mode === "manual" ? "manual" : "simulated_provider", eventId, payload, mode],
    );
    const pay = await c.query<{ id: string }>(
      `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, payer_type, occurred_on,
                                  tender, capability_mode, recorded_by, recorded_xact)
       values (app_company_id(), $1, $2, $3, $4, $5::payment_event_kind, $6::bigint, $7::installment_kind, 'homeowner', $8::date, $9, $10::capability_mode, app_user_id(), 0) returning id`,
      [s.e.projectId, s.e.agreementId, s.scheduleId, inb.rows[0]!.id, kind, p.amount.toString(), p.installment, DAY, mode === "manual" ? "check" : null, mode],
    );
    return pay.rows[0]!.id;
  }
  const pay = (s: Setup, p: Pay) => asMember(w, w.ownerA, (c) => record(c, s, p));

  // ---------- documents ----------
  interface Put {
    kind: "invoice" | "receipt" | "credit_memo";
    installment: Kind;
    doc: InvoiceDocument | ReceiptDocument | CreditMemoDocument;
    contract?: bigint;
    paid?: bigint | null;
    due?: bigint | null;
    amount?: bigint | null;
    eventId?: string | null;
    correctsId?: string | null;
    number?: string | null;
    reason?: string | null;
    pdf?: Buffer;
    jsonSha?: string;
    sha?: string;
    idem?: string;
    /** Rewrites the canonical document text before it is stored (the hash is computed from the result). */
    rewrite?: (json: string) => string;
  }
  const SCHEMA = { invoice: "rooftec.invoice/1", receipt: "rooftec.receipt/1", credit_memo: "rooftec.credit-memo/1" } as const;
  async function put(c: pg.PoolClient, s: Setup, p: Put): Promise<string> {
    const json = (p.rewrite ?? ((j: string) => j))(paymentDocumentToCanonical(p.doc));
    const idem = p.idem ?? key("doc");
    const big = (v: bigint | null | undefined, d: bigint | null) => (v === undefined ? d : v)?.toString() ?? null;
    const r = await c.query<{ id: string }>(
      `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, payment_event_id, corrects_document_id, schema,
                                     contract_cents, paid_to_date_cents, due_now_cents, amount_cents, number, number_unknown_reason,
                                     document_json, document_json_sha256, pdf, byte_size, sha256, idempotency_key, request_sha256, created_by, created_xact)
       values (app_company_id(), $1, $2, $3, $4::payment_document_kind, $5::installment_kind, $6::uuid, $7::uuid, $8,
               $9::bigint, $10::bigint, $11::bigint, $12::bigint, $13::text, $14::text,
               $15::text, coalesce($16::text, encode(sha256(convert_to($15::text, 'UTF8')), 'hex')), $17::bytea, octet_length($17::bytea),
               coalesce($18::text, encode(sha256($17::bytea), 'hex')), $19, encode(sha256(convert_to($19::text, 'UTF8')), 'hex'), app_user_id(), 0)
       returning id`,
      [
        s.e.projectId, s.e.agreementId, s.scheduleId, p.kind, p.installment, p.eventId ?? null, p.correctsId ?? null, SCHEMA[p.kind],
        big(p.contract, total(s)), big(p.paid, null), big(p.due, null), big(p.amount, null),
        p.number ?? null, p.number === undefined || p.number === null ? (p.reason === undefined ? REASON : p.reason) : (p.reason ?? null),
        json, p.jsonSha ?? null, p.pdf ?? PDF, p.sha ?? null, idem,
      ],
    );
    return r.rows[0]!.id;
  }

  const DUE_UPON: Record<Kind, string> = { deposit: "at signing", progress: "at material delivery", final: "at completion" };
  const cum = (s: Setup, k: Kind): bigint => (k === "deposit" ? s.amt.deposit : k === "progress" ? s.amt.deposit + s.amt.progress : total(s));

  const invoiceDoc = (s: Setup, k: Kind, paid: bigint, due: bigint, over: { lien?: "none" | "progress" | "final"; dueUpon?: string; contract?: bigint } = {}) =>
    buildInvoice({
      s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"), issuedDay: DAY, installment: k,
      dueUpon: ent(over.dueUpon ?? DUE_UPON[k]), contract: over.contract ?? total(s), paidToDate: paid, dueNow: due, lienWaiver: over.lien ?? "none",
    });
  /** A truthful invoice for installment k with `collected` already paid. */
  const invoice = (c: pg.PoolClient, s: Setup, k: Kind, collected = 0n, over: Partial<Put> = {}) => {
    const due = cum(s, k) - collected;
    return put(c, s, { kind: "invoice", installment: k, doc: invoiceDoc(s, k, collected, due), paid: collected, due, ...over });
  };
  const receiptDoc = (s: Setup, k: Kind, amount: bigint, paid: bigint, remaining: bigint) =>
    buildReceipt({
      s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"),
      payment: { amount, receivedOn: DAY, tender: ent("check"), installment: k }, paidToDate: paid, remaining,
    });
  const receipt = (c: pg.PoolClient, s: Setup, eventId: string, k: Kind, amount: bigint, paid: bigint, over: Partial<Put> = {}) =>
    put(c, s, { kind: "receipt", installment: k, doc: receiptDoc(s, k, amount, paid, total(s) > paid ? total(s) - paid : 0n), paid, amount, eventId, ...over });
  const memoDoc = (amount: bigint, k: Kind) =>
    buildCreditMemo({ s49: S49, customer: ent("Synthetic Customer"), issuedDay: DAY, invoiceRef: { issuedOn: DAY, installment: k }, amount, reason: ent("Corrected quantity") });
  const memo = (c: pg.PoolClient, s: Setup, invoiceId: string, k: Kind, amount: bigint, over: Partial<Put> = {}) =>
    put(c, s, { kind: "credit_memo", installment: k, doc: memoDoc(amount, k), amount, correctsId: invoiceId, ...over });

  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const countOf = async (s: Setup, kind: string) =>
    Number((await w.pool.query("select count(*)::int as n from payment_document where agreement_id = $1 and kind = $2", [s.e.agreementId, kind])).rows[0].n);

  it("1. grants are insert and select to rooftec_app only; the triggers are on; update, delete and truncate are refused", async () => {
    const t = "payment_document";
    const g = await w.pool.query("select privilege_type from information_schema.role_table_grants where grantee = 'rooftec_app' and table_name = $1 order by 1", [t]);
    expect(g.rows.map((r) => r.privilege_type)).toEqual(["INSERT", "SELECT"]);
    expect((await w.pool.query("select 1 from information_schema.column_privileges where grantee = 'rooftec_app' and table_name = $1 and privilege_type = 'UPDATE'", [t])).rowCount).toBe(0);
    expect((await w.pool.query("select 1 from information_schema.role_table_grants where grantee in ('rooftec_web', 'PUBLIC') and table_name = $1", [t])).rowCount).toBe(0);
    const trg = await w.pool.query("select tgname from pg_trigger where tgrelid = $1::regclass and tgenabled = 'O'", [t]);
    const names = trg.rows.map((r) => r.tgname as string);
    for (const n of [`${t}_guard`, `${t}_append_only`, `${t}_no_truncate`, `${t}_audit`, "refuse_link_writes"]) expect(names, n).toContain(n);
    const sched = await w.pool.query("select tgname from pg_trigger where tgrelid = 'payment_schedule'::regclass and tgenabled = 'O'");
    expect(sched.rows.map((r) => r.tgname)).toContain("payment_schedule_invoiced_guard");
    const rls = await w.pool.query("select relrowsecurity, relforcerowsecurity from pg_class where oid = $1::regclass", [t]);
    expect(rls.rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    await asOwner(async (c) => {
      for (const sql of [`update ${t} set company_id = company_id`, `delete from ${t}`, `truncate ${t}`]) {
        expect(await attemptWithMessage(c, sql), sql).toMatch(/^42501: /);
      }
    });
  });

  it("2. an invoice for the deposit with nothing paid stores due = deposit; a second one for it is refused (already_invoiced, the unique index behind it)", async () => {
    const s = await fresh();
    const id = await asOwner((c) => invoice(c, s, "deposit"));
    const row = (await w.pool.query("select paid_to_date_cents::text as p, due_now_cents::text as d, contract_cents::text as k, number, number_unknown_reason as r, created_xact > 0 as forced from payment_document where id = $1", [id])).rows[0];
    expect(row).toMatchObject({ p: "0", d: s.amt.deposit.toString(), k: total(s).toString(), number: null, r: REASON, forced: true });
    const audit = await w.pool.query("select after from audit_event where table_name = 'payment_document' and action = 'insert' and record_id = $1", [id]);
    expect(audit.rowCount).toBe(1);
    expect(Object.keys(audit.rows[0].after ?? {})).not.toEqual(expect.arrayContaining(["pdf"]));
    expect(Object.keys(audit.rows[0].after ?? {})).not.toContain("document_json");
    expect(Object.keys(audit.rows[0].after)).toContain("document_json_sha256");
    await asOwner(async (c) => {
      // Since T15 (027) the guard refuses it first, across the agreement's schedules; the per-agreement unique index stays behind it.
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit"))).toMatch(/^RT409: already_invoiced: /);
    });
    expect(await countOf(s, "invoice")).toBe(1);
  });

  it("3. forged figures are each refused with 42501", async () => {
    const s = await fresh();
    const D = s.amt.deposit;
    await asOwner(async (c) => {
      const attempts: Array<[string, () => Promise<unknown>]> = [
        ["due_now + 1", () => put(c, s, { kind: "invoice", installment: "deposit", doc: invoiceDoc(s, "deposit", 0n, D + 1n), paid: 0n, due: D + 1n })],
        ["paid_to_date 1 with nothing collected", () => put(c, s, { kind: "invoice", installment: "deposit", doc: invoiceDoc(s, "deposit", 1n, D), paid: 1n, due: D })],
        ["contract + 1", () => put(c, s, { kind: "invoice", installment: "deposit", doc: invoiceDoc(s, "deposit", 0n, D, { contract: total(s) + 1n }), contract: total(s) + 1n, paid: 0n, due: D })],
        ["JSON dueNow differs from the column", () => put(c, s, { kind: "invoice", installment: "deposit", doc: invoiceDoc(s, "deposit", 0n, D - 1n), paid: 0n, due: D })],
        ["JSON installment differs", () => put(c, s, { kind: "invoice", installment: "deposit", doc: invoiceDoc(s, "progress", 0n, D), paid: 0n, due: D })],
        ["JSON lienWaiver differs from the installment's", () => put(c, s, { kind: "invoice", installment: "progress", doc: invoiceDoc(s, "progress", 0n, D + s.amt.progress, { lien: "progress" }), paid: 0n, due: D + s.amt.progress })],
        ["JSON dueUpon differs from the installment's", () => put(c, s, { kind: "invoice", installment: "deposit", doc: invoiceDoc(s, "deposit", 0n, D, { dueUpon: "whenever" }), paid: 0n, due: D })],
      ];
      for (const [name, fn] of attempts) expect(await attemptWithMessage(c, fn), name).toMatch(/^42501: /);
      // the truthful one still goes in
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit"))).toBe("no error");
    });
  });

  it("4. a progress invoice after the deposit is settled nets what is collected: due = progress, paid_to_date = deposit", async () => {
    const s = await fresh();
    await pay(s, { amount: s.amt.deposit, installment: "deposit" });
    const id = await asOwner((c) => invoice(c, s, "progress", s.amt.deposit));
    const row = (await w.pool.query("select paid_to_date_cents::text as p, due_now_cents::text as d from payment_document where id = $1", [id])).rows[0];
    expect(row).toEqual({ p: s.amt.deposit.toString(), d: s.amt.progress.toString() });
    // a pending or simulated payment never counts as collected
    const t = await fresh();
    await pay(t, { amount: t.amt.deposit, installment: "deposit", kind: "pending" });
    await pay(t, { amount: t.amt.deposit, installment: "deposit", mode: "simulated" });
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => invoice(c, t, "progress", t.amt.deposit))).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, () => invoice(c, t, "progress", 0n))).toBe("no error");
    });
  });

  it("5. with the deposit and progress settled in full, a progress invoice is refused: nothing_due", async () => {
    const s = await fresh();
    await pay(s, { amount: s.amt.deposit, installment: "deposit" });
    await pay(s, { amount: s.amt.progress, installment: "progress" });
    await asOwner(async (c) => {
      const paid = s.amt.deposit + s.amt.progress;
      const out = await attemptWithMessage(c, () => put(c, s, { kind: "invoice", installment: "progress", doc: invoiceDoc(s, "progress", paid, 1n), paid, due: 1n }));
      expect(out).toMatch(/^RT409: nothing_due: /);
      expect(await attemptWithMessage(c, () => invoice(c, s, "final", paid))).toBe("no error");
    });
  });

  it("6. a number is refused while NUM-1 is unset (42501), in the column and in the stored JSON; no number and no reason is a check violation", async () => {
    const s = await fresh();
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", 0n, { number: "1001", reason: null }))).toMatch(/^42501: .*NUM-1/);
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", 0n, { number: null, reason: null }))).toMatch(/^23514: .*number_or_reason/);
      // the stored customer document carries no number either: "number":"1001" in the JSON (hash recomputed), column null
      const numbered = (j: string) => JSON.stringify({ ...JSON.parse(j), number: "1001" });
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", 0n, { rewrite: numbered }))).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit"))).toBe("no error");
    });
  });

  it("7. a receipt is for a manual settled payment: its amount, installment, paid to date and remaining are recomputed", async () => {
    const s = await fresh();
    const D = s.amt.deposit;
    const settled = await pay(s, { amount: D, installment: "deposit" });
    const pending = await pay(s, { amount: s.amt.progress, installment: "progress", kind: "pending" });
    const sim = await pay(s, { amount: s.amt.progress, installment: "progress", mode: "simulated" });
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => receipt(c, s, pending, "progress", s.amt.progress, D))).toMatch(/^42501: .*manual settled/);
      expect(await attemptWithMessage(c, () => receipt(c, s, sim, "progress", s.amt.progress, D))).toMatch(/^42501: .*manual settled/);
      expect(await attemptWithMessage(c, () => receipt(c, s, settled, "deposit", D + 1n, D + 1n, { amount: D + 1n }))).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, () => receipt(c, s, settled, "progress", D, D))).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, () => receipt(c, s, settled, "deposit", D, D + 1n))).toMatch(/^42501: /);
      // JSON remaining that is not contract - paid
      expect(
        await attemptWithMessage(c, () => put(c, s, { kind: "receipt", installment: "deposit", doc: receiptDoc(s, "deposit", D, D, 1n), paid: D, amount: D, eventId: settled })),
      ).toMatch(/^42501: /);
    });
    const id = await asOwner((c) => receipt(c, s, settled, "deposit", D, D));
    const row = (await w.pool.query("select amount_cents::text as a, paid_to_date_cents::text as p, due_now_cents as d, installment_kind::text as k, document_json::jsonb #>> '{amounts,remaining,$n}' as rem from payment_document where id = $1", [id])).rows[0];
    expect(row).toEqual({ a: D.toString(), p: D.toString(), d: null, k: "deposit", rem: (total(s) - D).toString() });
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => receipt(c, s, settled, "deposit", D, D))).toMatch(/^23505: /);
    });
  });

  it("8. a credit memo corrects an invoice up to its amount due, and nothing else", async () => {
    const s = await fresh();
    const D = s.amt.deposit;
    const inv = await asOwner((c) => invoice(c, s, "deposit"));
    const settled = await pay(s, { amount: D, installment: "deposit" });
    const rec = await asOwner((c) => receipt(c, s, settled, "deposit", D, D));
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => memo(c, s, rec, "deposit", 1n))).toMatch(/^RT409: not_invoice: /);
      expect(await attemptWithMessage(c, () => memo(c, s, inv, "progress", 1n))).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, () => memo(c, s, inv, "deposit", D + 1n))).toMatch(/^RT409: exceeds_due: /);
      expect(await attemptWithMessage(c, () => memo(c, s, inv, "deposit", 1n, { amount: 2n }))).toMatch(/^42501: /);
    });
    await asOwner(async (c) => {
      await memo(c, s, inv, "deposit", D);
      expect(await attemptWithMessage(c, () => memo(c, s, inv, "deposit", 1n))).toMatch(/^RT409: exceeds_due: /);
    });
    expect(await countOf(s, "credit_memo")).toBe(1);
  });

  it("9. the stored bytes are checked: a PDF header, its hash and size, and the JSON's hash", async () => {
    const s = await fresh();
    const bad = "0".repeat(64);
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", 0n, { pdf: Buffer.from("NOT A PDF AT ALL", "latin1") }))).toMatch(/^23514: .*pdf_shape/);
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", 0n, { sha: bad }))).toMatch(/^23514: .*pdf_hash/);
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", 0n, { jsonSha: bad }))).toMatch(/^23514: .*document_json_hash/);
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit"))).toBe("no error");
    });
    const size = await c0(s);
    expect(size).toBe(PDF.length);
  });
  // The stored size of the last (rolled back) attempt is not visible; this stores one and reads the size back.
  async function c0(s: Setup): Promise<number> {
    const id = await asOwner((c) => invoice(c, s, "deposit"));
    const r = await w.pool.query("select byte_size, sha256 = encode(sha256(pdf), 'hex') as same from payment_document where id = $1", [id]);
    expect(r.rows[0].same).toBe(true);
    return r.rows[0].byte_size as number;
  }

  it("10. a schedule with an invoice is not superseded; without one the supersede commits", async () => {
    const s = await fresh();
    await asOwner((c) => invoice(c, s, "deposit"));
    await asOwner(async (c) => {
      const out = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: s.e.agreementId, amounts: s.amt, scheduleNumber: 2, supersedesId: s.scheduleId }));
      expect(out).toMatch(/^RT409: schedule_invoiced: /);
    });
    const t = await fresh();
    const second = await asOwner((c) => rawSchedule(c, { agreementId: t.e.agreementId, amounts: t.amt, scheduleNumber: 2, supersedesId: t.scheduleId }));
    expect((await w.pool.query("select supersedes_id from payment_schedule where id = $1", [second])).rows[0].supersedes_id).toBe(t.scheduleId);
  });

  it("11. an Estimator and a Crew member are refused; company B sees none of company A's documents", async () => {
    const s = await fresh();
    for (const m of [w.estimatorA, w.crewA]) {
      await asMember(w, m, async (c) => {
        expect(await attemptWithMessage(c, () => invoice(c, s, "deposit"))).toMatch(/^42501: /);
      });
    }
    await asOwner((c) => invoice(c, s, "deposit"));
    expect(Number((await w.pool.query("select count(*)::int as n from payment_document")).rows[0].n)).toBeGreaterThan(0);
    const b = await asMember(w, w.ownerB, (c) => c.query("select count(*)::int as n from payment_document"));
    expect(b.rows[0].n).toBe(0);
  });

  it("12. concurrency: 8 invoices for one installment leave one; 8 credit memos of a sixth leave 6 and never exceed the amount due", async () => {
    const s = await fresh();
    const runs = await Promise.allSettled(Array.from({ length: 8 }, () => asOwner((c) => invoice(c, s, "deposit"))));
    expect(runs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    // Since T15 (027) the losers wait on the agreement's lock and the guard answers already_invoiced (the unique index stays behind it).
    for (const r of runs) if (r.status === "rejected") expect((r.reason as { code?: string }).code).toBe("RT409");
    expect(await countOf(s, "invoice")).toBe(1);

    const inv = (await w.pool.query("select id from payment_document where agreement_id = $1 and kind = 'invoice'", [s.e.agreementId])).rows[0].id as string;
    const due = s.amt.deposit;
    const r = due / 6n;
    expect(r).toBeGreaterThan(6n);
    const memos = await Promise.allSettled(Array.from({ length: 8 }, () => asOwner((c) => memo(c, s, inv, "deposit", r))));
    expect(memos.filter((x) => x.status === "fulfilled")).toHaveLength(6);
    for (const x of memos) {
      if (x.status === "rejected") {
        expect((x.reason as { code?: string }).code).toBe("RT409");
        expect((x.reason as { message?: string }).message).toMatch(/^exceeds_due: /);
      }
    }
    const credits = BigInt((await w.pool.query("select coalesce(sum(amount_cents), 0)::text as t from payment_document where corrects_document_id = $1", [inv])).rows[0].t);
    expect(credits).toBe(6n * r);
    expect(credits <= due).toBe(true);
  });

  it("13. collected never reads documents: neither 017 nor the money functions mention payment_document", async () => {
    expect(readFileSync(join(process.cwd(), "db/migrations/017_payment_ledger.sql"), "utf8")).not.toContain("payment_document");
    for (const f of ["money_collected", "installment_paid_cents", "payment_event_installment"]) {
      const def = await w.pool.query("select pg_get_functiondef(p.oid) as d from pg_proc p where p.proname = $1", [f]);
      expect(def.rowCount, f).toBeGreaterThan(0);
      for (const r of def.rows) expect(r.d, f).not.toContain("payment_document");
    }
  });

  it("14. nothing internal reaches a customer document: a cost or margin key, a reference, a mode or a constant ID is refused", async () => {
    const s = await fresh();
    const addKey = (k: string, v: unknown) => (j: string) => JSON.stringify({ ...JSON.parse(j), [k]: v });
    const nested = (j: string) => {
      const d = JSON.parse(j);
      d.amounts.directCost = { $n: "100" };
      return JSON.stringify(d);
    };
    await asOwner(async (c) => {
      const rewrites: Array<[string, (j: string) => string]> = [
        ["margin key", addKey("margin", { $n: "100" })],
        ["impliedMargin key", addKey("impliedMargin", "0.2")],
        ["nested directCost key", nested],
        ["reference key", addKey("reference", "chk 4432")],
        ["capabilityMode key", addKey("capabilityMode", "manual")],
        ["simulated marker", (j) => j.replace("Synthetic Customer", "Synthetic Customer (simulated)")],
        ["constant ID", (j) => j.replace("Synthetic Customer", "Synthetic Customer MNY-7")],
      ];
      for (const [name, rewrite] of rewrites) {
        expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", 0n, { rewrite })), name).toMatch(/^42501: internal_figure: /);
      }
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit"))).toBe("no error");
    });
  });
});
