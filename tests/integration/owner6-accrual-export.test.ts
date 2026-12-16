import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type Member, type World } from "./helpers";
import { fingerprintsOf, key } from "./quote-helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { formatJobNumber } from "../../packages/domain/src";

// Owner6: the accrual-basis CPA export (basis=accrual), over HTTP. Synthetic. The cash export (no basis, or basis=cash) is byte-identical.

const PATH = "/api/reports/cpa-export.csv";
const HEADER = "job_number,job_deleted,agreement_state,installment,row_kind,event_date,mode,payer_type,tender,reference,amount_cents,revenue_cents,receivable_cents,deposit_liability_cents,payable_cents,expense_cents,cash_cents,closing_receivable_cents,closing_deposit_liability_cents,closing_payable_cents,owner_furnished,basis";

/** An RFC 4180 reader: returns the lines as objects keyed by the header row. */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\r" && text[i + 1] === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; }
    else cell += ch;
  }
  expect(cell === "" && row.length === 0, "the file ends with CRLF").toBe(true);
  const [head, ...rest] = rows;
  return rest.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ""])));
}

describe.skipIf(!hasDatabase)("Owner6: accrual CPA export", () => {
  let w: World;
  let day: string;
  let job: string;
  let agreementId: string;
  let projectId: string;
  const others: Member[] = [];

  const shift = async (n: number) => (await w.pool.query<{ d: string }>("select to_char($1::date + $2::int, 'YYYY-MM-DD') as d", [day, n])).rows[0]!.d;
  const get = (q: string, m: Member | null = w.ownerA) => w.request(m, "GET", `${PATH}${q}`);
  const accrual = async (from: number, to: number) => {
    const r = await get(`?from=${await shift(from)}&to=${await shift(to)}&basis=accrual`);
    expect(r.status, String(r.body)).toBe(200);
    return { text: r.body as string, rows: parseCsv(r.body as string) };
  };
  const mine = (rows: Record<string, string>[]) => rows.filter((r) => r.job_number === job);
  const effects = (r: Record<string, string>) => [r.row_kind, r.installment, r.event_date, r.amount_cents, r.revenue_cents, r.receivable_cents, r.deposit_liability_cents, r.payable_cents, r.expense_cents, r.cash_cents];

  beforeAll(async () => {
    w = await paymentApiWorld("owner6acc", { paymentSeams: { simulatedProvider: true } });
    for (const [role, email] of [["project_manager", "pm"], ["general_contractor", "gc"]] as const) others.push(await w.addMember(w.companyA, role, `${email}-acc@company-a.test`));
    others.push(w.estimatorA, w.crewA);
    day = await today(w);

    // 10,000 job: deposit 3,000 invoiced (day-3), paid (day-2); final 3,000 invoiced (day-1), unpaid; a pending row (moves nothing).
    const e = await executedAt(w, "10000.00");
    agreementId = e.agreementId;
    projectId = e.projectId;
    expect((await postSchedule(w, agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    const depInv = await invoice(w, agreementId, "deposit");
    expect(depInv.status, JSON.stringify(depInv.body)).toBe(201);
    const dep = await pay(w, agreementId, settled("3000.00", "deposit", day));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const finInv = await invoice(w, agreementId, "final");
    expect(finInv.status, JSON.stringify(finInv.body)).toBe(201);
    expect((await pay(w, agreementId, { kind: "pending", amount: "700.00", installment: "final", payerType: "homeowner", occurredOn: day })).status).toBe(201);
    job = formatJobNumber((await w.pool.query<{ n: number }>("select job_number as n from project where id = $1", [projectId])).rows[0]!.n);

    // Supplier events on the job's material order, written past the hold (as a48a forces rows): an invoice of 4,000 (day-1) and a payment of 1,000 (day).
    const order = (await w.pool.query<{ id: string }>("select id from material_order where agreement_id = $1 order by created_at limit 1", [agreementId])).rows[0]!.id;
    const f = await w.pool.connect();
    try {
      await f.query("set session_replication_role = replica");
      // Days: deposit invoice day-3, deposit payment day-2, final invoice day-1.
      for (const [kind, n] of [["deposit", -3], ["final", -1]] as const) {
        await f.query(
          `update payment_document d set created_at = (($2::date + time '12:00') at time zone a.time_zone)
             from agreement a where a.id = d.agreement_id and d.agreement_id = $1 and d.kind = 'invoice' and d.installment_kind = $3::installment_kind`,
          [agreementId, await shift(n), kind],
        );
      }
      await f.query("update payment_event set occurred_on = $2::date where agreement_id = $1 and kind = 'settled'", [agreementId, await shift(-2)]);
      for (const [kind, amount, n, k] of [["supplier_invoice", 400000, -1, "inv"], ["supplier_payment", 100000, 0, "pay"]] as const) {
        await f.query(
          `insert into supplier_cost_event (company_id, order_id, kind, amount_cents, occurred_on, idempotency_key, request_sha256, created_by, created_xact)
           values ($1, $2, $3, $4, $5::date, $6, repeat('a', 64), $7, 0)`,
          [w.companyA, order, kind, amount, await shift(n), `owner6-${k}-${order}`, w.ownerA.userId],
        );
      }
    } finally {
      await f.query("reset session_replication_role");
      f.release();
    }
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true })).status).toBe(200);
  }, 300_000);
  afterAll(async () => w?.close());

  it("the cash export is byte-identical with no basis and with basis=cash, and its audit row has no basis", async () => {
    const q = `?from=${await shift(-30)}&to=${await shift(30)}`;
    const a = await get(q);
    const b = await get(`${q}&basis=cash`);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body).toBe(a.body);
    expect((a.body as string).split("\r\n")[0]).toContain("collected_direction");
    const audit = await w.pool.query("select after from audit_event where after->>'report' = 'cpa-export' order by id desc limit 2");
    for (const r of audit.rows) expect(Object.keys(r.after).sort()).toEqual(["from", "report", "rows", "to"]);
  });

  it("writes the accrual header, CRLF line ends, basis and owner_furnished on every row, and an audit row with basis accrual", async () => {
    const { text, rows } = await accrual(-30, 30);
    expect(text.split("\r\n")[0]).toBe(HEADER);
    expect(text.endsWith("\r\n")).toBe(true);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.basis === "accrual" && r.owner_furnished === "unknown")).toBe(true);
    const audit = await w.pool.query("select action, table_name, after from audit_event where after->>'report' = 'cpa-export' order by id desc limit 1");
    expect(audit.rows[0]).toMatchObject({ action: "export", table_name: "export", after: { report: "cpa-export", from: await shift(-30), to: await shift(30), rows: rows.length, basis: "accrual" } });
  });

  it("a deposit invoice, then its payment, then the final invoice: the effects, the deposit_earned row and the pending row that moves nothing", async () => {
    const { rows } = await accrual(-30, 0);
    const d3 = await shift(-3), d2 = await shift(-2), d1 = await shift(-1);
    const flow = mine(rows).filter((r) => !(r.row_kind ?? "").startsWith("supplier") && r.row_kind !== "closing_balance");
    expect(flow.filter((r) => r.row_kind !== "pending").map(effects)).toEqual([
      ["invoice", "deposit", d3, "300000", "0", "300000", "300000", "", "", "0"],
      ["settled", "deposit", d2, "300000", "0", "-300000", "0", "", "", "300000"],
      ["invoice", "final", d1, "300000", "300000", "300000", "0", "", "", "0"],
      ["deposit_earned", "deposit", d1, "", "300000", "0", "-300000", "", "", ""],
    ]);
    const pending = flow.find((r) => r.row_kind === "pending")!;
    expect([pending.revenue_cents, pending.receivable_cents, pending.deposit_liability_cents, pending.cash_cents]).toEqual(["", "", "", ""]);
    // The invoice rows carry no mode, payer, tender or reference.
    expect(flow.filter((r) => r.row_kind === "invoice").every((r) => r.mode === "" && r.tender === "" && r.reference === "")).toBe(true);
  });

  it("an acknowledged second invoice for the same installment is a document, not a second charge: the revenue, receivable and closing balance equal the single invoice's (gates 2)", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    const one = await invoice(w, e.agreementId, "progress");
    expect(one.status, JSON.stringify(one.body)).toBe(201);
    const jobTwo = formatJobNumber((await w.pool.query<{ n: number }>("select job_number as n from project where id = $1", [e.projectId])).rows[0]!.n);
    const totals = async () => {
      const { rows } = await accrual(-30, 0);
      const own = rows.filter((r) => r.job_number === jobTwo);
      const sum = (c: string) => own.filter((r) => r.row_kind !== "closing_balance").reduce((t, r) => t + BigInt(r[c] || "0"), 0n);
      const close = own.find((r) => r.row_kind === "closing_balance")!;
      return { revenue: sum("revenue_cents"), receivable: sum("receivable_cents"), closing: [close.closing_receivable_cents, close.closing_deposit_liability_cents], kinds: own.map((r) => r.row_kind) };
    };
    const single = await totals();
    expect(single).toMatchObject({ revenue: 400000n, receivable: 400000n, closing: ["400000", "0"] });
    const warn = await invoice(w, e.agreementId, "progress");
    expect([warn.status, warn.body.error]).toEqual([409, "acknowledge_required"]);
    const two = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/invoices`, { idempotencyKey: key("inv"), installment: "progress", acknowledge: fingerprintsOf(warn) });
    expect(two.status, JSON.stringify(two.body)).toBe(201);
    const double = await totals();
    expect(double.kinds.filter((k) => k === "invoice").length).toBe(2);
    expect({ revenue: double.revenue, receivable: double.receivable, closing: double.closing }).toEqual({ revenue: single.revenue, receivable: single.receivable, closing: single.closing });
  });

  it("a supplier invoice and a supplier payment move the payable, the expense and the cash", async () => {
    const { rows } = await accrual(-30, 0);
    const sup = mine(rows).filter((r) => (r.row_kind ?? "").startsWith("supplier"));
    expect(sup.map(effects)).toEqual([
      ["supplier_invoice", "", await shift(-1), "400000", "", "", "", "400000", "400000", "0"],
      ["supplier_payment", "", day, "100000", "", "", "", "-100000", "0", "-100000"],
    ]);
  });

  it("closes each job's period: one closing_balance row dated the last day, from the whole history even when the period starts later", async () => {
    const { rows } = await accrual(-1, 0);
    const closing = rows.filter((r) => r.row_kind === "closing_balance");
    expect(new Set(closing.map((r) => r.job_number)).size).toBe(closing.length);
    const c = mine(closing);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ event_date: day, closing_receivable_cents: "300000", closing_deposit_liability_cents: "0", closing_payable_cents: "300000", revenue_cents: "", cash_cents: "", basis: "accrual" });
    // The deposit invoice (day-3) and payment (day-2) are history: balances, not rows.
    expect(mine(rows).filter((r) => r.row_kind === "invoice" && r.installment === "deposit")).toHaveLength(0);
    expect(rows.at(-1)!.row_kind).toBe("closing_balance");
    // A period that ends before the final invoice closes with the deposit still a liability.
    const early = await accrual(-30, -2);
    expect(mine(early.rows).filter((r) => r.row_kind === "closing_balance")[0]).toMatchObject({ event_date: await shift(-2), closing_receivable_cents: "0", closing_deposit_liability_cents: "300000", closing_payable_cents: "0" });
  });

  it("refuses an unknown basis (400 invalid) and any other period fault as the cash export does", async () => {
    for (const q of [`?from=${day}&to=${day}&basis=other`, `?from=${day}&to=${day}&basis=`, `?from=${day}&to=${day}&basis=Accrual`]) {
      const r = await get(q);
      expect(r.status, q).toBe(400);
      expect(r.body.error ?? r.body.code, q).toBe("invalid");
    }
    for (const q of ["?basis=accrual", `?from=${day}&basis=accrual`, "?from=2026-02-30&to=2026-03-01&basis=accrual", "?from=2026-05-02&to=2026-05-01&basis=accrual"]) {
      expect((await get(q)).status, q).toBe(400);
    }
  });

  it("is guarded as the cash export is: 401 signed out, 403 for every role but Owner/Admin (the revenue-switch-off 403 is the cash export's own guard, run before the basis is read)", async () => {
    const q = `?from=${day}&to=${day}&basis=accrual`;
    expect((await get(q, null)).status).toBe(401);
    for (const m of others) expect((await get(q, m)).status, m.email).toBe(403);
    expect((await get(q)).status).toBe(200);
  });
});
