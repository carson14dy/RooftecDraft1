import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { formatJobNumber } from "../../packages/domain/src";
import { loadLedger } from "../../server/payment-ledger";

// A48a R4: the CPA export (a cash ledger CSV), over HTTP. Synthetic. The test parses the CSV itself and checks it against the ledger
// (loadLedger) and against raw SQL over payment_event and payment_document.

const PATH = "/api/reports/cpa-export.csv";
const SPLIT = { deposit: "3000.00", progress: "4000.00", final: "3000.00" };

/** An RFC 4180 reader for the export: quoted cells, doubled quotes, CRLF lines. Returns objects keyed by the header row. */
const COLS = ["job_number", "job_deleted", "agreement_state", "installment", "row_kind", "event_date", "mode", "payer_type", "tender", "reference", "amount_cents", "collected_direction", "collected_cents", "credited_cents", "owner_furnished"] as const;
type Row = Record<(typeof COLS)[number], string>;

function parseCsv(text: string): Row[] {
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
  expect(head).toEqual([...COLS]);
  return rest.map((r) => Object.fromEntries(COLS.map((h, i) => [h, r[i] ?? ""])) as Row);
}

describe.skipIf(!hasDatabase)("A48a R4: CPA export", () => {
  let w: World;
  let day: string;
  let late: { agreementId: string; projectId: string; jobNumber: string; localDay: string; utcDay: string };
  let jobs: Record<"main" | "cancelled" | "deleted" | "edge", { agreementId: string; versionId: string; projectId: string; jobNumber: string }>;
  const others: Member[] = [];

  const get = (q: string, m: Member = w.ownerA) => w.request(m, "GET", `${PATH}${q}`);
  const wide = async () => {
    const r = await get(`?from=${await shift(-30)}&to=${await shift(30)}`);
    expect(r.status, String(r.body)).toBe(200);
    return { text: r.body as string, rows: parseCsv(r.body as string) };
  };
  const shift = async (n: number) => (await w.pool.query<{ d: string }>("select to_char($1::date + $2::int, 'YYYY-MM-DD') as d", [day, n])).rows[0]!.d;
  const jobNumber = async (projectId: string) => formatJobNumber((await w.pool.query<{ n: number }>("select job_number as n from project where id = $1", [projectId])).rows[0]!.n);

  async function seed(e: Awaited<ReturnType<typeof executedAt>>, split = SPLIT) {
    expect((await postSchedule(w, e.agreementId, split)).status).toBe(201);
    return { agreementId: e.agreementId, versionId: e.versionId, projectId: e.projectId, jobNumber: "" };
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a48acpa", { paymentSeams: { simulatedProvider: true } });
    for (const [role, email] of [["project_manager", "pm"], ["general_contractor", "gc"]] as const) others.push(await w.addMember(w.companyA, role, `${email}-cpa@company-a.test`));
    others.push(w.estimatorA, w.crewA);
    day = await today(w);

    // Main job: every row kind. Deposit paid (a typed reference that starts with "="), progress invoiced, a credit memo on it, 4,000 settled,
    // a 500 refund, and a separate 200 settled that is then reversed whole; a pending row and a held row on the final; a simulated settled row (counts nowhere).
    const main = await seed(await executedAt(w, "10000.00"));
    expect((await invoice(w, main.agreementId, "deposit")).status).toBe(201);
    expect((await pay(w, main.agreementId, settled("3000.00", "deposit", day, { reference: "=SUM(A1:A9)", tender: "Check 1042" }))).status).toBe(201);
    const inv = await invoice(w, main.agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("memo"), amount: "100.00", reason: "Synthetic goodwill" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    const prog = await pay(w, main.agreementId, settled("3900.00", "progress", day));
    expect(prog.status, JSON.stringify(prog.body)).toBe(201);
    expect((await pay(w, main.agreementId, { kind: "refund", amount: "500.00", relatesTo: prog.body.payment.id, payerType: "homeowner", occurredOn: day })).status).toBe(201);
    const small = await pay(w, main.agreementId, settled("200.00", "final", day));
    expect(small.status, JSON.stringify(small.body)).toBe(201);
    const rev = await pay(w, main.agreementId, { kind: "reversal", amount: "200.00", relatesTo: small.body.payment.id, payerType: "homeowner", occurredOn: day });
    expect(rev.status, JSON.stringify(rev.body)).toBe(201);
    expect((await pay(w, main.agreementId, { kind: "pending", amount: "700.00", installment: "final", payerType: "homeowner", occurredOn: day })).status).toBe(201);
    expect((await pay(w, main.agreementId, { kind: "held_by_mortgagee", amount: "1000.00", installment: "final", payerType: "mortgagee", occurredOn: day })).status).toBe(201);
    const sim = await w.request(w.ownerA, "POST", "/api/simulated-provider/events", { agreementId: main.agreementId, eventId: `evt-${key("sim")}`, kind: "settled", amount: "250.00", installment: "deposit", payerType: "homeowner", occurredOn: day });
    expect(sim.status, JSON.stringify(sim.body)).toBe(201);

    // A cancelled agreement with a settled payment and a refund.
    const cancelled = await seed(await executedAt(w, "10000.00"));
    const c1 = await pay(w, cancelled.agreementId, settled("3000.00", "deposit", day));
    expect(c1.status, JSON.stringify(c1.body)).toBe(201);
    expect((await pay(w, cancelled.agreementId, { kind: "refund", amount: "300.00", relatesTo: c1.body.payment.id, payerType: "homeowner", occurredOn: day })).status).toBe(201);
    const ag = await w.request(w.ownerA, "GET", `/api/projects/${cancelled.projectId}/agreement`);
    const canc = await w.request(w.ownerA, "POST", `/api/agreements/${cancelled.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: ag.body.agreement.revision,
    });
    expect(canc.status, JSON.stringify(canc.body)).toBe(200);

    // A deleted job with a payment (forced past the executed-agreement guard, as the receivables test does).
    const deleted = await seed(await executedAt(w, "10000.00"));
    expect((await pay(w, deleted.agreementId, settled("1200.00", "deposit", day))).status).toBe(201);
    const forced = await w.pool.connect();
    try {
      await forced.query("set session_replication_role = replica");
      await forced.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [deleted.projectId, w.ownerA.userId]);
    } finally {
      await forced.query("reset session_replication_role");
      forced.release();
    }

    // Period edges: three settled rows (100, 200, 400), moved to the day before, the day itself and the day after.
    const edge = await seed(await executedAt(w, "10000.00"));
    for (const amt of ["100.00", "200.00", "400.00"]) expect((await pay(w, edge.agreementId, settled(amt, "deposit", day))).status).toBe(201);
    const ids = (await w.pool.query<{ id: string }>("select id from payment_event where agreement_id = $1 order by amount_cents", [edge.agreementId])).rows.map((r) => r.id);
    const f2 = await w.pool.connect();
    try {
      await f2.query("set session_replication_role = replica");
      await f2.query("update payment_event set occurred_on = $2::date - 1 where id = $1", [ids[0], day]);
      await f2.query("update payment_event set occurred_on = $2::date + 1 where id = $1", [ids[2], day]);
    } finally {
      await f2.query("reset session_replication_role");
      f2.release();
    }
    // Review round 1: a job outside `jobs` (so the per-job reconciliation above is untouched) with a payment whose stored reference holds a
    // CR LF, and a credit memo back-dated to 23:30 local time on a day whose UTC date is the next day. The audit row counts data rows.
    const lateSeed = await seed(await executedAt(w, "10000.00"));
    expect((await pay(w, lateSeed.agreementId, settled("50.00", "deposit", day, { reference: "line one line two" }))).status).toBe(201);
    const lateInv = await invoice(w, lateSeed.agreementId, "deposit");
    expect(lateInv.status, JSON.stringify(lateInv.body)).toBe(201);
    const lateMemo = await w.request(w.ownerA, "POST", `/api/payment-documents/${lateInv.body.document.id}/credit-memos`, { idempotencyKey: key("memo"), amount: "7.00", reason: "Synthetic late memo" });
    expect(lateMemo.status, JSON.stringify(lateMemo.body)).toBe(201);
    const localDay = await shift(-7);
    const f3 = await w.pool.connect();
    try {
      await f3.query("set session_replication_role = replica");
      const u = await f3.query<{ utc: string }>(
        `update payment_document d set created_at = (($2::date + time '23:30') at time zone a.time_zone)
           from agreement a where a.id = d.agreement_id and d.agreement_id = $1 and d.kind = 'credit_memo'
         returning to_char(d.created_at at time zone 'UTC', 'YYYY-MM-DD') as utc`,
        [lateSeed.agreementId, localDay],
      );
      expect(u.rowCount).toBe(1);
      // The payment API refuses control characters in a reference, so the CR LF is forced into the stored row (a legacy or imported row).
      const ref = await f3.query("update payment_event set reference = $2 where agreement_id = $1 and reference = 'line one line two'", [lateSeed.agreementId, "line one\r\nline two"]);
      expect(ref.rowCount).toBe(1);
      late = { agreementId: lateSeed.agreementId, projectId: lateSeed.projectId, jobNumber: await jobNumber(lateSeed.projectId), localDay, utcDay: u.rows[0]!.utc };
    } finally {
      await f3.query("reset session_replication_role");
      f3.release();
    }
    jobs = { main, cancelled, deleted, edge };
    for (const j of Object.values(jobs)) j.jobNumber = await jobNumber(j.projectId);
  }, 300_000);
  afterAll(async () => w?.close());

  it("is refused to the Owner while the revenue switch is off, and to every role but Owner/Admin", async () => {
    const off = await get(`?from=${day}&to=${day}`);
    expect(off.status).toBe(403);
    expect(await w.pool.query("select 1 from audit_event where after->>'report' = 'cpa-export'").then((r) => r.rowCount)).toBe(0);
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true })).status).toBe(200);
    for (const m of others) expect((await get(`?from=${day}&to=${day}`, m)).status, m.email).toBe(403);
    expect((await w.request(null, "GET", `${PATH}?from=${day}&to=${day}`)).status).toBe(401);
    expect((await get(`?from=${day}&to=${day}`)).status).toBe(200);
  });

  // Review round 3: a stored Payments Read opens payment.read for Sales, the Project manager and the General contractor, and the revenue switch
  // can be turned on for their roles, but the export lists deleted jobs' payments and typed references (A47): Owner/Admin only.
  it("is refused to a General contractor, Project manager and Sales with a stored Payments Read and their revenue switch on; the Owner still gets 200", async () => {
    const [pmM, gcM] = others as [Member, Member];
    const given = [[pmM, "project_manager"], [gcM, "general_contractor"], [w.estimatorA, "estimator"]] as const;
    for (const [m, role] of given) {
      expect((await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: m.membershipId, area: "payments", level: "read" })).status, m.email).toBe(201);
      expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role, on: true, confirmed: true })).status, role).toBe(200);
    }
    const before = (await w.pool.query("select 1 from audit_event where after->>'report' = 'cpa-export'")).rowCount;
    for (const [m] of given) {
      const r = await get(`?from=${day}&to=${day}`, m);
      expect(r.status, m.email).toBe(403);
      expect(JSON.stringify(r.body)).not.toMatch(/job_number|=SUM/);
    }
    expect((await w.pool.query("select 1 from audit_event where after->>'report' = 'cpa-export'")).rowCount).toBe(before);
    expect((await get(`?from=${day}&to=${day}`)).status).toBe(200);
  });

  it("refuses a missing, malformed, impossible or reversed period (400 invalid)", async () => {
    for (const q of ["", `?from=${day}`, `?to=${day}`, "?from=2026-02-30&to=2026-03-01", "?from=2026-1-1&to=2026-03-01", `?from=${day}&to=nope`, "?from=2026-05-02&to=2026-05-01"]) {
      const r = await get(q);
      expect(r.status, q).toBe(400);
      expect(r.body.error ?? r.body.code, q).toBe("invalid");
    }
  });

  it("writes the header, CRLF line ends and one audit export row per download", async () => {
    const before = Number((await w.pool.query("select count(*)::int as n from audit_event where after->>'report' = 'cpa-export'")).rows[0].n);
    const { text, rows } = await wide();
    expect(text.split("\r\n")[0]).toBe("job_number,job_deleted,agreement_state,installment,row_kind,event_date,mode,payer_type,tender,reference,amount_cents,collected_direction,collected_cents,credited_cents,owner_furnished");
    const audit = await w.pool.query("select action, table_name, after from audit_event where after->>'report' = 'cpa-export' order by id desc limit 1");
    expect(Number((await w.pool.query("select count(*)::int as n from audit_event where after->>'report' = 'cpa-export'")).rows[0].n)).toBe(before + 1);
    expect(audit.rows[0]).toMatchObject({ action: "export", table_name: "export", after: { report: "cpa-export", from: await shift(-30), to: await shift(30), rows: rows.length } });
    expect(rows.every((r) => r.owner_furnished === "unknown")).toBe(true);
    // Order: event date, then job number.
    const order = rows.map((r) => `${r.event_date} ${r.job_number.padStart(12, "0")}`);
    expect(order).toEqual([...order].sort());
  });

  it("the audit row counts the data rows, not the lines: a reference holding a CR LF is one row", async () => {
    const { text, rows } = await wide();
    const withBreak = rows.filter((r) => r.reference.includes("\r\n"));
    expect(withBreak).toHaveLength(1);
    expect(withBreak[0]).toMatchObject({ job_number: late.jobNumber, reference: "line one\r\nline two" });
    expect(text.split("\r\n").length - 2).toBeGreaterThan(rows.length); // the line count the old audit used overshoots
    const audit = await w.pool.query("select after from audit_event where after->>'report' = 'cpa-export' order by id desc limit 1");
    expect(audit.rows[0].after.rows).toBe(rows.length);
  });

  it("a credit memo made at 23:30 local time is in the period of its local date, not the next day", async () => {
    expect(late.utcDay, "the memo's UTC date is the next day").not.toBe(late.localDay);
    const memos = async (d: string) => parseCsv((await get(`?from=${d}&to=${d}`)).body as string).filter((r) => r.row_kind === "credit_memo" && r.job_number === late.jobNumber);
    const onLocal = await memos(late.localDay);
    expect(onLocal).toHaveLength(1);
    expect(onLocal[0]).toMatchObject({ event_date: late.localDay, credited_cents: "700" });
    expect(await memos(late.utcDay)).toHaveLength(0);
  });

  it("per agreement and in total: in minus out is the ledger's collected and the raw SQL sum; credited is the ledger's and the raw SQL sum", async () => {
    const { rows } = await wide();
    let totalIn = 0n;
    let totalCredit = 0n;
    for (const j of Object.values(jobs)) {
      const mine = rows.filter((r) => r.job_number === j.jobNumber);
      const sum = (dir: string) => mine.filter((r) => r.collected_direction === dir).reduce((s, r) => s + BigInt(r.collected_cents), 0n);
      const net = sum("in") - sum("out");
      const credited = mine.reduce((s, r) => s + (r.credited_cents === "" ? 0n : BigInt(r.credited_cents)), 0n);
      const ledger = await asMember(w, w.ownerA, (c) => loadLedger(c, { id: j.agreementId, version_id: j.versionId }));
      const rawNet = BigInt((await w.pool.query<{ s: string }>(
        `select coalesce(sum(case when kind = 'settled' then amount_cents when kind in ('refund', 'reversal') then -amount_cents else 0 end), 0)::text as s
           from payment_event where agreement_id = $1 and capability_mode = 'manual'`, [j.agreementId])).rows[0]!.s);
      const rawCredit = BigInt((await w.pool.query<{ s: string }>("select coalesce(sum(amount_cents), 0)::text as s from payment_document where agreement_id = $1 and kind = 'credit_memo'", [j.agreementId])).rows[0]!.s);
      expect(net, `${j.jobNumber} net`).toBe(ledger.summary.collected);
      expect(net, `${j.jobNumber} raw`).toBe(rawNet);
      expect(credited, `${j.jobNumber} credited`).toBe(ledger.summary.credited);
      expect(credited, `${j.jobNumber} raw credited`).toBe(rawCredit);
      totalIn += net;
      totalCredit += credited;
    }
    // By hand: main 3,000 + 3,900 - 500 + 200 - 200 = 6,400; cancelled 3,000 - 300 = 2,700; deleted 1,200; edge 100 + 200 + 400 = 700 (its dates moved, all in the wide period).
    expect(totalIn).toBe(1_100_000n);
    expect(totalCredit).toBe(10_000n);
    const mainRows = rows.filter((r) => r.job_number === jobs.main.jobNumber);
    expect(mainRows.map((r) => r.row_kind).sort()).toEqual(["credit_memo", "held_by_mortgagee", "pending", "refund", "reversal", "settled", "settled", "settled", "settled"].sort());
  });

  it("pending, held and simulated rows carry their amount and no collected cents; direction and kind follow the ledger", async () => {
    const { rows } = await wide();
    const mine = rows.filter((r) => r.job_number === jobs.main.jobNumber);
    for (const r of mine.filter((x) => ["pending", "held_by_mortgagee"].includes(x.row_kind) || x.mode === "simulated")) {
      expect([r.collected_direction, r.collected_cents, r.credited_cents], r.row_kind).toEqual(["", "", ""]);
      expect(r.amount_cents).not.toBe("");
    }
    expect(mine.find((r) => r.mode === "simulated")).toMatchObject({ row_kind: "settled", amount_cents: "25000", installment: "deposit" });
    expect(mine.find((r) => r.row_kind === "refund")).toMatchObject({ collected_direction: "out", collected_cents: "50000", amount_cents: "50000", mode: "manual" });
    expect(mine.find((r) => r.row_kind === "reversal")).toMatchObject({ collected_direction: "out", collected_cents: "20000", installment: "final" });
    expect(mine.find((r) => r.row_kind === "credit_memo")).toMatchObject({ mode: "", payer_type: "", collected_direction: "", collected_cents: "", credited_cents: "10000", amount_cents: "10000", installment: "progress", event_date: day });
    expect(mine.filter((r) => r.row_kind === "settled" && r.mode === "manual").map((r) => [r.collected_direction, r.collected_cents])).toEqual(expect.arrayContaining([["in", "300000"], ["in", "390000"]]));
  });

  it("includes a cancelled agreement's rows and a deleted job's rows, flagged", async () => {
    const { rows } = await wide();
    const c = rows.filter((r) => r.job_number === jobs.cancelled.jobNumber);
    expect(c.map((r) => r.row_kind).sort()).toEqual(["refund", "settled"]);
    expect(c.every((r) => r.agreement_state === "cancelled" && r.job_deleted === "no")).toBe(true);
    const d = rows.filter((r) => r.job_number === jobs.deleted.jobNumber);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ job_deleted: "yes", agreement_state: "executed", row_kind: "settled", collected_cents: "120000" });
    expect(rows.filter((r) => r.job_number === jobs.main.jobNumber).every((r) => r.job_deleted === "no")).toBe(true);
  });

  it("escapes a typed reference that begins with =", async () => {
    const { text, rows } = await wide();
    expect(rows.find((r) => r.reference.includes("SUM"))!.reference).toBe("'=SUM(A1:A9)");
    expect(text).not.toMatch(/(^|,)=SUM/m);
  });

  it("the period is by the event's date, ends included", async () => {
    const dayBefore = await shift(-1);
    const dayAfter = await shift(1);
    const edgeRows = async (from: string, to: string) => {
      const r = await get(`?from=${from}&to=${to}`);
      expect(r.status).toBe(200);
      return parseCsv(r.body as string).filter((x) => x.job_number === jobs.edge.jobNumber).map((x) => x.amount_cents).sort();
    };
    expect(await edgeRows(day, day)).toEqual(["20000"]); // the day before and the day after are out
    expect(await edgeRows(dayBefore, day)).toEqual(["10000", "20000"]); // `from` itself is in
    expect(await edgeRows(day, dayAfter)).toEqual(["20000", "40000"]); // `to` itself is in
    expect(await edgeRows(dayBefore, dayAfter)).toEqual(["10000", "20000", "40000"]);
    expect(await edgeRows(await shift(2), await shift(5))).toEqual([]);
    expect(await edgeRows(await shift(-5), await shift(-2))).toEqual([]);
    // A credit memo is dated by its creation day: the main job's memo is in [day, day] and out of the day after.
    const memoIn = parseCsv((await get(`?from=${day}&to=${day}`)).body as string).filter((r) => r.row_kind === "credit_memo");
    expect(memoIn).toHaveLength(1);
    expect(parseCsv((await get(`?from=${dayAfter}&to=${await shift(3)}`)).body as string).filter((r) => r.row_kind === "credit_memo")).toHaveLength(0);
  });
});
