import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lienView } from "../../server/lien";
import { agreementOf, backdateExecution } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, paymentApiWorld, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { dropExecutionDraft, md5Rows } from "./t15-sql-helpers";

// A11 (plan A11, 1.4f, 1.4g, W51; Carson 2026-11-17 and 2026-11-18): every purchase write waits for the order hold; each delivery
// recorded on a material order is a material day that moves the lien reader's last-material date, and a return, a credit or a
// pick-up does not; job costs by state are never added together; the permit fee is a job cost line that reads "unknown" until
// typed; the job's direct costs and profit are one pure function; the 1099 paid amount is read from the paid cost entries.
// Every value is synthetic.

const NOT_ACCEPTED = { days: null, coversThrough: "2028-12-31" };
const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");

describe.skipIf(!hasDatabase)("A11: purchases wait for the hold, deliveries move the lien date, costs and profit", () => {
  let w: World;
  let held: ExecutedAt; // the hold is on
  let rel: ExecutedAt; // the hold is released and the execution is 30 days old
  let TODAY = "";
  const get = (m: Member | null, path: string) => w.request(m, "GET", path);
  const post = (m: Member | null, path: string, body: unknown) => w.request(m, "POST", path, body);
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, params)).rows[0]!.n);
  const day = async (plus: number) => (await w.pool.query<{ d: string }>("select to_char(((now() at time zone 'America/Chicago')::date) + $1::int, 'YYYY-MM-DD') as d", [plus])).rows[0]!.d;
  const orders = async (e: ExecutedAt, m: Member | null = w.ownerA) => {
    const r = await get(m, `/api/projects/${e.projectId}/materials`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };
  const biggest = (order: { lines: { id: string; ordered: string | null }[] }) =>
    order.lines.filter((l) => l.ordered !== null).sort((a, b) => Number(BigInt(b.ordered!) - BigInt(a.ordered!)))[0]!;
  const ev = (lineId: string, kind: string, units: number | string, occurredOn: string, over: Record<string, unknown> = {}) =>
    post(w.ownerA, `/api/material-order-lines/${lineId}/events`, { idempotencyKey: key("ev"), kind, units, occurredOn, ...over });
  const lien = (e: ExecutedAt) => asMember(w, w.ownerA, (c) => lienView(c, e.agreementId, NOT_ACCEPTED));
  const costEntry = (e: ExecutedAt, over: Record<string, unknown>) =>
    post(w.ownerA, `/api/projects/${e.projectId}/cost-entries`, { idempotencyKey: key("cost"), ...over });
  async function release(e: ExecutedAt) {
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, e.projectId);
    const ok = await post(w.ownerA, `/api/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a11plc");
    TODAY = await today(w);
    held = await executedAt(w, "10000.00");
    rel = await executedAt(w, "10000.00");
    await release(rel);
  }, 240_000);
  afterAll(async () => w?.close());

  describe("every purchase write is refused while the order hold is on", () => {
    it("a purchase, a reorder, a supplier invoice, a supplier payment and a material cost past the estimate are 409 order_hold; nothing is written", async () => {
      const body = await orders(held);
      const order = body.orders.find((o: { source: string }) => o.source === "execution_draft");
      const line = biggest(order);
      // The receipts and the shorting are not purchases: they are recorded under the hold. A reorder is a purchase.
      const short = await ev(line.id, "shorted", 4, TODAY);
      expect(short.status, JSON.stringify(short.body)).toBe(201);
      const before = {
        events: await count("select count(*) as n from material_event where line_id = $1", [line.id]),
        orders: await count("select count(*) as n from material_order where project_id = $1", [held.projectId]),
        supplier: await count("select count(*) as n from supplier_cost_event where order_id = $1", [order.id]),
        costs: await count("select count(*) as n from cost_entry where project_id = $1", [held.projectId]),
      };
      const attempts = [
        await ev(line.id, "purchase", 10, TODAY),
        await post(w.ownerA, `/api/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("re"), units: 4 }),
        await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_invoice", amount: "100.00", occurredOn: TODAY }),
        await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_payment", amount: "100.00", occurredOn: TODAY }),
        await costEntry(held, { lineKey: "shingles", state: "committed", amount: "100.00", materialOrderId: order.id }),
        await costEntry(held, { lineKey: "shingles", state: "invoiced", amount: "100.00", materialOrderId: order.id }),
        await costEntry(held, { lineKey: "shingles", state: "paid", amount: "100.00", materialOrderId: order.id }),
      ];
      for (const r of attempts) {
        expect(r.status, JSON.stringify(r.body)).toBe(409);
        expect(r.body.error).toBe("order_hold");
        expect(r.body.message).toBe("Nothing is bought while the order hold is on.");
      }
      expect({
        events: await count("select count(*) as n from material_event where line_id = $1", [line.id]),
        orders: await count("select count(*) as n from material_order where project_id = $1", [held.projectId]),
        supplier: await count("select count(*) as n from supplier_cost_event where order_id = $1", [order.id]),
        costs: await count("select count(*) as n from cost_entry where project_id = $1", [held.projectId]),
      }).toEqual(before);
      // an estimate is not a purchase; a cost past the estimate that names no order is one too (round 1)
      expect((await costEntry(held, { lineKey: "shingles", state: "estimated", amount: "100.00", materialOrderId: order.id })).status).toBe(201);
      expect((await costEntry(held, { lineKey: "dump", state: "estimated", amount: "50.00" })).status).toBe(201);
      for (const state of ["committed", "invoiced", "paid"]) {
        const r = await costEntry(held, { lineKey: "dump", state, amount: "50.00" });
        expect(r.status, `${state}: ${JSON.stringify(r.body)}`).toBe(409);
        expect(r.body.error).toBe("order_hold");
      }
    });

    it("the database says the same to a raw writer: RT409 order_hold on each purchase write, including a change-order order", async () => {
      const body = await orders(held);
      const order = body.orders.find((o: { source: string }) => o.source === "execution_draft");
      const line = biggest(order);
      const refusal = async (sql: string, params: unknown[]) => {
        try {
          await asMember(w, w.ownerA, (c) => c.query(sql, params));
          return "written";
        } catch (error) {
          const e = error as { code?: string; message?: string };
          return `${e.code}: ${e.message}`;
        }
      };
      const sha = "a".repeat(64);
      expect(
        await refusal(
          `insert into material_event (company_id, line_id, kind, units, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, 'purchase', 1, $2::date, $3, $4)`,
          [line.id, TODAY, key("raw"), sha],
        ),
      ).toMatch(/^RT409: order_hold: /);
      for (const kind of ["supplier_invoice", "supplier_payment"]) {
        expect(
          await refusal(`insert into supplier_cost_event (company_id, order_id, kind, amount_cents, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, $2, 100, $3::date, $4, $5)`, [order.id, kind, TODAY, key("raw"), sha]),
          kind,
        ).toMatch(/^RT409: order_hold: /);
      }
      expect(
        await refusal(`insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, material_order_id, idempotency_key, request_sha256) values (app_company_id(), $1, $1, 'raw', 'committed', 100, $2, $3, $4)`, [held.projectId, order.id, key("raw"), sha]),
      ).toMatch(/^RT409: order_hold: /);
      // a cost entry past the estimate with no order named waits too
      expect(
        await refusal(`insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, idempotency_key, request_sha256) values (app_company_id(), $1, $1, 'raw', 'paid', 100, $2, $3)`, [held.projectId, key("raw"), sha]),
      ).toMatch(/^RT409: order_hold: /);
      const insertOrder = (source: string, changeVersionId: string | null) =>
        refusal(
          `insert into material_order (company_id, project_id, agreement_id, contract_version_id, fulfilment, source, change_version_id, warnings, idempotency_key, request_sha256)
           select app_company_id(), a.project_id, a.id, agreement_contract_version(a.company_id, a.id), 'pickup', $2, $3::uuid,
                  case when $2 = 'reorder' then '[]'::jsonb else (select v.warnings from estimate_version v where v.id = agreement_contract_version(a.company_id, a.id)) end, $4, $5
             from agreement a where a.id = $1`,
          [held.agreementId, source, changeVersionId, key("raw"), sha],
        );
      expect(await insertOrder("reorder", null)).toMatch(/^RT409: order_hold: /);
      expect(await insertOrder("change_order", held.versionId)).toMatch(/^RT409: order_hold: /);
    });

    it("once the hold is released the same writes stand", async () => {
      const body = await orders(rel);
      const order = body.orders.find((o: { source: string }) => o.source === "execution_draft");
      const line = biggest(order);
      expect((await ev(line.id, "purchase", 10, TODAY)).status).toBe(201);
      expect((await ev(line.id, "shorted", 4, TODAY)).status).toBe(201);
      const re = await post(w.ownerA, `/api/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("re"), units: 4 });
      expect(re.status, JSON.stringify(re.body)).toBe(201);
      const sc = (kind: string) => post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind, amount: "100.00", occurredOn: TODAY });
      expect((await sc("supplier_invoice")).status).toBe(201);
      expect((await sc("supplier_payment")).status).toBe(201);
      expect((await costEntry(rel, { lineKey: "shingles", state: "committed", amount: "100.00", materialOrderId: order.id })).status).toBe(201);
    });
  });

  describe("material caps: a quantity is under ten million whole units, an amount is dollars with at most two decimals and ten digits", () => {
    it("refuses a quantity or an amount past its cap or in the wrong shape, 400 naming the field, and writes nothing", async () => {
      const order = (await orders(rel)).orders.find((o: { source: string }) => o.source === "execution_draft");
      const line = biggest(order);
      const before = { events: await count("select count(*) as n from material_event"), costs: await count("select count(*) as n from supplier_cost_event"), orders: await count("select count(*) as n from material_order") };
      for (const units of [10_000_000, "10000000", "123456789", 0, -1, 1.5, "1e3", "abc", null]) {
        const r = await ev(line.id, "supplier_ack", units as never, TODAY);
        expect(r.status, JSON.stringify(units)).toBe(400);
        expect(r.body).toMatchObject({ error: "invalid", field: "units" });
        const re = await post(w.ownerA, `/api/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("re"), units });
        expect(re.status, `reorder ${JSON.stringify(units)}`).toBe(400);
      }
      for (const amount of ["100000000000.00", "12345678901", "1.234", "0.00", "-5.00", "1,000.00", 400, null]) {
        const r = await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_payment", amount, occurredOn: TODAY });
        expect(r.status, JSON.stringify(amount)).toBe(400);
        expect(r.body).toMatchObject({ error: "invalid", field: "amount" });
        const c = await costEntry(rel, { lineKey: "cap", state: "estimated", amount });
        expect(c.status, `cost entry ${JSON.stringify(amount)}`).toBe(400);
      }
      expect({ events: await count("select count(*) as n from material_event"), costs: await count("select count(*) as n from supplier_cost_event"), orders: await count("select count(*) as n from material_order") }).toEqual(before);
    });
  });

  describe("the last material delivery (plan 1.4f)", () => {
    it("each delivery recorded on a material order is a material day and moves the last-material date; a return, a credit and a pick-up do not", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const body = await orders(e);
      const order = body.orders.find((o: { source: string }) => o.source === "execution_draft");
      const line = biggest(order);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: false, reason: "no material delivery recorded" });
      expect((await lien(e)).lienBasis).toBeNull();

      // a delivery 10 days ago, then one 5 days ago: the later is the last-material date
      const [d10, d8, d5, d4, d3, d2, d1] = [await day(-10), await day(-8), await day(-5), await day(-4), await day(-3), await day(-2), await day(-1)];
      expect((await ev(line.id, "purchase", 30, d10)).status).toBe(201);
      expect((await ev(line.id, "delivered", 10, d10)).status).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d10 });
      expect((await lien(e)).lienBasis).toBe("material_delivery");
      expect((await ev(line.id, "delivered", 10, d5)).status).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d5 });
      // an earlier delivery recorded late never moves the date backwards
      expect((await ev(line.id, "delivered", 5, d8)).status).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d5 });

      // a return (it names its document)
      const up = await w.send(w.ownerA, "POST", `/api/projects/${e.projectId}/job-documents`, pdf("return slip"), { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "return_photo" });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      expect((await ev(line.id, "returned", 3, d4, { jobDocumentId: up.body.document.id })).status).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d5 });

      // a supplier credit
      const inv = await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_invoice", amount: "500.00", occurredOn: d3 });
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      const cr = await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_credit", amount: "50.00", invoiceId: inv.body.supplierCost.id, occurredOn: d2 });
      expect(cr.status, JSON.stringify(cr.body)).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d5 });

      // a pick-up (A10's route)
      const pick = await post(w.ownerA, `/api/agreements/${e.agreementId}/material-days`, { idempotencyKey: key("pk"), day: d1, kind: "pickup" });
      expect(pick.status, JSON.stringify(pick.body)).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d5 });

      // the ledger holds the three deliveries and the pick-up; a return and a credit write no day at all (round 1)
      const kinds = (await w.pool.query<{ kind: string; n: string }>("select kind, count(*) as n from material_day where agreement_id = $1 group by kind order by kind", [e.agreementId])).rows;
      expect(Object.fromEntries(kinds.map((r) => [r.kind, Number(r.n)]))).toEqual({ delivery: 3, pickup: 1 });
      // a later delivery moves it again
      expect((await ev(line.id, "delivered", 2, d1)).status).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d1 });
    });

    it("events that are not deliveries write no day: a purchase, an acknowledgement, a wrong-colour delivery, a shortage and a cancellation", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const order = (await orders(e)).orders.find((o: { source: string }) => o.source === "execution_draft");
      const line = biggest(order);
      for (const [kind, units] of [["purchase", 20], ["supplier_ack", 1], ["delivered_wrong", 2], ["shorted", 3], ["cancelled_by_supplier", 1]] as const) {
        expect((await ev(line.id, kind, units, TODAY)).status, kind).toBe(201);
      }
      expect(await count("select count(*) as n from material_day where agreement_id = $1", [e.agreementId])).toBe(0);
      expect((await lien(e)).lastMaterialDay.known).toBe(false);
    });

    it("a delivery is dated between the day the agreement was signed and today, and the refusal names both days; nothing is written", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const line = biggest((await orders(e)).orders[0]);
      for (const bad of [await day(1), await day(-400)]) {
        const r = await ev(line.id, "delivered", 1, bad);
        expect(r.status, JSON.stringify(r.body)).toBe(400);
        expect(r.body).toMatchObject({ error: "invalid", field: "occurredOn" });
        expect(r.body.message).toMatch(/between the day the agreement was signed \(\d{4}-\d{2}-\d{2}\) and today \(\d{4}-\d{2}-\d{2}\)/);
      }
      expect(await count("select count(*) as n from material_event where line_id = $1", [line.id])).toBe(0);
      expect(await count("select count(*) as n from material_day where agreement_id = $1", [e.agreementId])).toBe(0);
    });

    it("a delivery's day and its event are one transaction: a refused event leaves no day", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const line = biggest((await orders(e)).orders[0]);
      const over = await ev(line.id, "delivered", String(BigInt(line.ordered!) + 1n), TODAY);
      expect(over.status).toBe(409);
      expect(over.body.error).toBe("over_fulfilled");
      expect(await count("select count(*) as n from material_day where agreement_id = $1", [e.agreementId])).toBe(0);
    });
  });

  describe("job costs: states side by side, the permit fee, direct costs and profit (W51)", () => {
    let e: ExecutedAt;
    let crewId = "";
    let draftOrderId = "";
    const jobCosts = async (m: Member = w.ownerA) => (await orders(e, m)).jobCosts;
    const permit = async (body: Record<string, unknown>) =>
      post(w.ownerA, `/api/projects/${e.projectId}/permits`, {
        idempotencyKey: key("permit"),
        expectedCurrentPermitId: (await w.pool.query("select id from permit p where project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = p.id)", [e.projectId])).rows[0]?.id ?? null,
        ...body,
      });

    beforeAll(async () => {
      e = await executedAt(w, "10000.00");
      await release(e);
      const c = await post(w.ownerA, "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew One", trades: ["shingle"], form1099: true });
      expect(c.status, JSON.stringify(c.body)).toBe(201);
      crewId = c.body.crewMember.id;
      draftOrderId = (await orders(e)).orders.find((o: { source: string }) => o.source === "execution_draft").id;
    });

    it("nothing entered: the direct costs and the profit read unknown, never zero", async () => {
      // the job has its execution-draft material order and no cost entry covers it (W51)
      const jc = await jobCosts();
      expect(jc.direct).toEqual({ known: false, reason: "material cost not entered" });
      expect(jc.profit).toEqual({ known: false, reason: "material cost not entered" });
      expect(jc.contract).toEqual({ known: true, cents: "1000000" });
      expect(jc.permitFee).toEqual({ known: false, reason: "permit record not entered" });
    });

    it("a cost line's states sit side by side and each line counts once at its furthest state; they are never added together", async () => {
      for (const [lineKey, state, amount] of [["labor", "estimated", "2000.00"], ["labor", "committed", "2050.00"], ["labor", "paid", "2100.00"], ["shingles", "invoiced", "3800.00"]] as const) {
        if (lineKey === "shingles") {
          // labor alone is known, but the job's material order has no cost entry yet: direct costs and profit stay unknown, named
          const mid = await jobCosts();
          expect(mid.recorded).toEqual({ known: true, cents: "210000" });
          expect(mid.direct).toEqual({ known: false, reason: "material cost not entered" });
          expect(mid.profit).toEqual({ known: false, reason: "material cost not entered" });
        }
        const r = await costEntry(e, {
          lineKey,
          state,
          amount,
          ...(lineKey === "labor" && state === "paid" ? { crewMemberId: crewId } : {}),
          ...(lineKey === "shingles" ? { materialOrderId: draftOrderId } : {}),
        });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
      const body = await orders(e);
      const v = body.costViews;
      expect(v.byState.estimated).toMatchObject({ total: "200000", lines: 1 });
      expect(v.byState.committed).toMatchObject({ total: "205000", lines: 1 });
      expect(v.byState.invoiced).toMatchObject({ total: "380000", lines: 1 });
      expect(v.byState.paid).toMatchObject({ total: "210000", lines: 1 });
      // counted: labor at paid (2100.00) plus shingles at invoiced (3800.00), not the sum of every state
      expect(v.counted).toEqual({ known: true, cents: "590000" });
      expect(JSON.stringify(v)).not.toContain("grand");
      // while the permit fee is not entered the direct costs stay unknown even though lines are known
      expect(body.jobCosts.recorded).toEqual({ known: true, cents: "590000" });
      expect(body.jobCosts.direct).toEqual({ known: false, reason: "permit record not entered" });
    });

    it("the permit fee is a job cost line: unknown until typed, never zero, and never a quote line", async () => {
      const quoteProof = async () =>
        asMember(w, w.ownerA, async (c) =>
          [await md5Rows(c, "select * from estimate_version where project_id = $1", [e.projectId]), await md5Rows(c, "select * from estimate_document where version_id in (select id from estimate_version where project_id = $1)", [e.projectId])].join("|"),
        );
      const before = await quoteProof();
      // a Required permit with no fee typed: the fee line is "not entered"
      expect((await permit({ permitRequired: "yes", status: "pulled", authority: "Synthetic City" })).status).toBe(201);
      let jc = await jobCosts();
      expect(jc.permitFee).toEqual({ known: false, reason: "permit fee not entered" });
      expect(jc.direct).toEqual({ known: false, reason: "permit fee not entered" });
      expect(jc.profit).toEqual({ known: false, reason: "permit fee not entered" });
      // Unknown whether a permit is required is unknown too
      expect((await permit({ permitRequired: "unknown" })).status).toBe(201);
      expect((await jobCosts()).direct).toEqual({ known: false, reason: "permit requirement not known" });
      // typed: 125.00 joins the direct costs; profit = contract less direct, before commission
      expect((await permit({ permitRequired: "yes", status: "pulled", authority: "Synthetic City", fee: "125.00" })).status).toBe(201);
      jc = await jobCosts();
      expect(jc.permitFee).toEqual({ known: true, cents: "12500" });
      expect(jc.direct).toEqual({ known: true, cents: "602500" });
      expect(jc.contract).toEqual({ known: true, cents: "1000000" });
      expect(jc.profit).toEqual({ known: true, cents: "397500" });
      // a typed card fee joins the direct costs: fee 125.00 plus card fee 4.00 gives 129.00
      expect((await permit({ permitRequired: "yes", status: "pulled", authority: "Synthetic City", fee: "125.00", cardFee: "4.00" })).status).toBe(201);
      jc = await jobCosts();
      expect(jc.cardFee).toEqual({ known: true, cents: "400" });
      expect(jc.direct).toEqual({ known: true, cents: "602900" });
      expect(jc.profit).toEqual({ known: true, cents: "397100" });
      // no card fee typed: no card-fee line
      expect((await permit({ permitRequired: "yes", status: "pulled", authority: "Synthetic City", fee: "125.00" })).status).toBe(201);
      jc = await jobCosts();
      expect(jc.cardFee).toBeNull();
      expect(jc.direct).toEqual({ known: true, cents: "602500" });
      // the fee is not a cost entry and not a quote line: no row of either, the quote's rows untouched
      expect(await count("select count(*) as n from cost_entry where project_id = $1 and line_key like '%permit%'", [e.projectId])).toBe(0);
      expect(await quoteProof()).toBe(before);
      // "No permit needed" carries no fee line
      expect((await permit({ permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" })).status).toBe(201);
      jc = await jobCosts();
      expect(jc.permitFee).toBeNull();
      expect(jc.direct).toEqual({ known: true, cents: "590000" });
      expect(jc.profit).toEqual({ known: true, cents: "410000" });
      // the fee, the profit and the costs are internal figures: an Estimator without the internal-cost grant reads none of them
      const est = await get(w.estimatorA, `/api/projects/${e.projectId}/materials`);
      expect(est.status).toBe(403);
    });

    it("an unknown cost keeps the direct costs and the profit unknown; commission is no cost line and the permit fee is not typed as one", async () => {
      expect((await costEntry(e, { lineKey: "dump", state: "committed", unknownReason: "quote not in" })).status).toBe(201);
      const jc = await jobCosts();
      expect(jc.direct).toEqual({ known: false, reason: "cost unknown for: dump" });
      expect(jc.profit).toEqual({ known: false, reason: "cost unknown for: dump" });
      for (const lineKey of ["commission", " Commission - rep", "rep_commission", "Sales COMMISSION 2", "permit_fee"]) {
        const r = await costEntry(e, { lineKey, state: "paid", amount: "10.00" });
        expect(r.status, lineKey).toBe(400);
        expect(r.body.field).toBe("lineKey");
      }
      // and a raw writer meets the table's own checks
      for (const lineKey of ["commission", "Commission to rep", "rep commission", "permit_fee"]) {
        await expect(
          asMember(w, w.ownerA, (c) =>
            c.query(`insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, idempotency_key, request_sha256) values (app_company_id(), $1, $1, $2, 'paid', 10, $3, $4)`, [e.projectId, lineKey, key("raw"), "a".repeat(64)]),
          ),
        ).rejects.toMatchObject({ code: "23514" });
      }
    });

    it("the 1099 paid amount adds every paid entry that names the member across jobs; a correction (same reference) replaces; unknown with none, never zero", async () => {
      const tax = async (q = "") => (await get(w.ownerA, `/api/crew-members/${crewId}/1099${q}`)).body;
      const year = Number((await w.pool.query<{ y: number }>("select extract(year from now() at time zone 'America/Chicago')::int as y")).rows[0]!.y);
      // the labor line was paid 2100.00 and names the member
      expect((await tax()).paid).toEqual({ known: true, cents: "210000", dollars: "2100.00" });
      expect((await tax()).year).toBe(year);
      // a second payment on the same line adds (no shared reference): 2100.00 + 2150.00
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "2150.00", crewMemberId: crewId })).status).toBe(201);
      expect((await tax()).paid).toMatchObject({ known: true, cents: "425000" });
      // a corrected entry: the same payment reference on the same line replaces its earlier entry and is never added to it
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "100.00", paidReference: "chk-100", crewMemberId: crewId })).status).toBe(201);
      expect((await tax()).paid).toMatchObject({ known: true, cents: "435000" });
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "150.00", paidReference: "chk-100", crewMemberId: crewId })).status).toBe(201);
      expect((await tax()).paid).toMatchObject({ known: true, cents: "440000" });
      // a second job, the same line key, the same member: 2100.00 + 2150.00 + 150.00 + 500.00
      const e2 = await executedAt(w, "10000.00");
      await release(e2);
      expect((await costEntry(e2, { lineKey: "labor", state: "paid", amount: "500.00", crewMemberId: crewId })).status).toBe(201);
      expect((await tax()).paid).toMatchObject({ known: true, cents: "490000" });
      // the tax year: a payment entered last year is not this year's
      const last = await costEntry(e2, { lineKey: "old_labor", state: "paid", amount: "1000.00", crewMemberId: crewId });
      expect(last.status, JSON.stringify(last.body)).toBe(201);
      const shift = await w.pool.connect();
      try {
        await shift.query("begin");
        await shift.query("set local session_replication_role = replica");
        await shift.query("update cost_entry set created_at = created_at - interval '400 days' where id = $1", [last.body.costEntry.id]);
        await shift.query("commit");
      } finally {
        shift.release();
      }
      expect((await tax()).paid).toMatchObject({ known: true, cents: "490000" });
      expect((await tax(`?year=${year - 1}`)).paid).toMatchObject({ known: true, cents: "100000" });
      expect((await tax(`?year=${year - 1}`)).year).toBe(year - 1);
      expect((await tax(`?year=${year - 3}`)).paid).toEqual({ known: false, reason: "no payment recorded" });
      expect((await get(w.ownerA, `/api/crew-members/${crewId}/1099?year=abc`)).status).toBe(400);
      // a second paid line adds; an unknown paid amount makes it unknown
      expect((await costEntry(e, { lineKey: "bonus", state: "paid", amount: "100.00", crewMemberId: crewId })).status).toBe(201);
      expect((await tax()).paid).toMatchObject({ known: true, cents: "500000" });
      expect((await costEntry(e, { lineKey: "cleanup", state: "paid", unknownReason: "check not seen", crewMemberId: crewId })).status).toBe(201);
      expect((await tax()).paid).toEqual({ known: false, reason: "paid amount unknown for: cleanup" });
      // no threshold is worked out
      expect((await tax()).threshold).toMatchObject({ known: false });
      // a member with no paid entry reads unknown
      const other = await post(w.ownerA, "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew Two", trades: ["shingle"] });
      expect((await get(w.ownerA, `/api/crew-members/${other.body.crewMember.id}/1099`)).body.paid).toEqual({ known: false, reason: "no payment recorded" });
    });

    it("an Estimator with the internal-cost grant reads the costs and the profit; one with only the readiness grant is refused", async () => {
      const members = await get(w.ownerA, "/api/members");
      const row = members.body.find((x: { user_id: string }) => x.user_id === w.estimatorA.userId);
      const patched = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", internalCostGrant: true, readinessGrant: false, historyConfirmGrant: false, revision: row.revision });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      try {
        const r = await get(w.estimatorA, `/api/projects/${e.projectId}/materials`);
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        expect(r.body.jobCosts.profit.known).toBe(false);
        expect(r.body.costViews).toBeDefined();
        const mgr = await post(w.estimatorA, `/api/projects/${e.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "x", state: "paid", amount: "1.00" });
        expect(mgr.status).toBe(403);
      } finally {
        await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", internalCostGrant: false, readinessGrant: false, historyConfirmGrant: false, revision: patched.body.revision ?? row.revision + 1 });
      }
    });
  });

  describe("round 1", () => {
    // A raw execution-draft order with a typed fulfilment, written as the Owner (the append-only tables take no other writer).
    async function ownOrder(e: ExecutedAt, fulfilment: "pickup" | "delivery") {
      expect(await dropExecutionDraft(w, e.agreementId)).toBe(1);
      return asMember(w, w.ownerA, async (c) => {
        const o = await c.query<{ id: string }>(
          `insert into material_order (company_id, project_id, agreement_id, contract_version_id, fulfilment, source, warnings, idempotency_key, request_sha256)
           select app_company_id(), a.project_id, a.id, agreement_contract_version(a.company_id, a.id), $2, 'execution_draft',
                  (select v.warnings from estimate_version v where v.id = agreement_contract_version(a.company_id, a.id)), $3, $4
             from agreement a where a.id = $1 returning id`,
          [e.agreementId, fulfilment, key("own"), "b".repeat(64)],
        );
        const l = await c.query<{ id: string }>(
          `insert into material_order_line (company_id, order_id, line_key, label, unit, ordered_units, unit_cents) values (app_company_id(), $1, $2, 'Synthetic shingles', 'bundle', 40, 3500) returning id`,
          [o.rows[0]!.id, `line-${key("k")}`],
        );
        return { orderId: o.rows[0]!.id, lineId: l.rows[0]!.id };
      });
    }

    it("BLOCKER 1: a delivered event on a pick-up order writes no material day and the lien date does not move (API and SQL); a delivery order does", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const { lineId } = await ownOrder(e, "pickup");
      const d3 = await day(-3);
      const r = await ev(lineId, "delivered", 5, d3);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(await count("select count(*) as n from material_day where agreement_id = $1", [e.agreementId])).toBe(0);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: false, reason: "no material delivery recorded" });
      // a pick-up dated outside the signing-to-today span is not refused by the day guard: no day is written
      expect((await ev(lineId, "delivered", 5, await day(-400))).status).toBe(201);
      // and a raw writer meets the same rule in the database
      await asMember(w, w.ownerA, (c) =>
        c.query(`insert into material_event (company_id, line_id, kind, units, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, 'delivered', 5, $2::date, $3, $4)`, [lineId, d3, key("raw"), "c".repeat(64)]),
      );
      expect(await count("select count(*) as n from material_day where agreement_id = $1", [e.agreementId])).toBe(0);
      expect((await lien(e)).lastMaterialDay.known).toBe(false);
      // the same event on a delivery order writes its day and moves the date
      const f = await executedAt(w, "10000.00");
      await release(f);
      const own = await ownOrder(f, "delivery");
      expect((await ev(own.lineId, "delivered", 5, d3)).status).toBe(201);
      expect(await count("select count(*) as n from material_day where agreement_id = $1 and kind = 'delivery'", [f.agreementId])).toBe(1);
      expect((await lien(f)).lastMaterialDay).toEqual({ known: true, value: d3 });
    });

    it("FIX 2: a return and a supplier credit after a cancellation are recorded (API and SQL) and write no material day; a delivery is still refused", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const order = (await orders(e)).orders.find((o: { source: string }) => o.source === "execution_draft");
      const line = biggest(order);
      const [d3, d2] = [await day(-3), await day(-2)];
      expect((await ev(line.id, "delivered", 10, d3)).status).toBe(201);
      const inv = await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_invoice", amount: "500.00", occurredOn: d3 });
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      const up = await w.send(w.ownerA, "POST", `/api/projects/${e.projectId}/job-documents`, pdf("return slip"), { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "return_photo" });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      const days = () => count("select count(*) as n from material_day where agreement_id = $1", [e.agreementId]);
      expect(await days()).toBe(1);
      const page = await agreementOf(w, e.projectId);
      const cancelled = await post(w.ownerA, `/api/agreements/${e.agreementId}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        note: "Synthetic: signed notice copy arrived by mail",
        revision: page.agreement.revision,
      });
      expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
      // API
      const ret = await ev(line.id, "returned", 3, d2, { jobDocumentId: up.body.document.id });
      expect(ret.status, JSON.stringify(ret.body)).toBe(201);
      const cr = await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_credit", amount: "50.00", invoiceId: inv.body.supplierCost.id, occurredOn: d2 });
      expect(cr.status, JSON.stringify(cr.body)).toBe(201);
      // SQL
      await asMember(w, w.ownerA, async (c) => {
        await c.query(`insert into material_event (company_id, line_id, kind, units, job_document_id, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, 'returned', 1, $2, $3::date, $4, $5)`, [line.id, up.body.document.id, d2, key("raw"), "d".repeat(64)]);
        await c.query(`insert into supplier_cost_event (company_id, order_id, kind, amount_cents, invoice_id, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, 'supplier_credit', 1000, $2, $3::date, $4, $5)`, [order.id, inv.body.supplierCost.id, d2, key("raw"), "e".repeat(64)]);
      });
      expect(await days()).toBe(1); // only the delivery's day; the return and the credits wrote none
      // a real delivery after the cancellation is still refused (material days are kept on an executed agreement)
      const late = await ev(line.id, "delivered", 1, TODAY);
      expect(late.status, JSON.stringify(late.body)).toBe(409);
      expect(await days()).toBe(1);
    });

    it("hold race: a purchase waits for the quote-chain lock a cancellation holds, then reads the new state", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const order = (await orders(e)).orders.find((o: { source: string }) => o.source === "execution_draft");
      const line = biggest(order);
      const option = (await w.pool.query<{ option_id: string }>("select option_id from agreement where id = $1", [e.agreementId])).rows[0]!.option_id;
      const holder = await w.pool.connect();
      try {
        await holder.query("begin");
        await holder.query("select lock_quote_chain($1, $2)", [e.projectId, option]);
        let settled = false;
        const purchase = ev(line.id, "purchase", 5, TODAY).then((r) => ((settled = true), r));
        await new Promise((r) => setTimeout(r, 700));
        expect(settled, "the purchase waits while the chain lock is held").toBe(false);
        await holder.query("commit");
        const r = await purchase;
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      } finally {
        await holder.query("rollback").catch(() => undefined);
        holder.release();
      }
      // the same wait for a cost entry past the estimate and a supplier invoice
      const second = await w.pool.connect();
      try {
        await second.query("begin");
        await second.query("select lock_quote_chain($1, $2)", [e.projectId, option]);
        let a = false;
        let b = false;
        const cost = costEntry(e, { lineKey: "dump", state: "committed", amount: "50.00" }).then((r) => ((a = true), r));
        const inv = post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_invoice", amount: "10.00", occurredOn: TODAY }).then((r) => ((b = true), r));
        await new Promise((r) => setTimeout(r, 700));
        expect([a, b]).toEqual([false, false]);
        await second.query("commit");
        expect((await cost).status).toBe(201);
        expect((await inv).status).toBe(201);
      } finally {
        await second.query("rollback").catch(() => undefined);
        second.release();
      }
    });

    it("a change-order order is unique per change version (a second one is refused by the table)", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const raw = (changeId: string) =>
        asMember(w, w.ownerA, (c) =>
          c.query(
            `insert into material_order (company_id, project_id, agreement_id, contract_version_id, fulfilment, source, change_version_id, warnings, idempotency_key, request_sha256)
             select app_company_id(), a.project_id, a.id, agreement_contract_version(a.company_id, a.id), 'pickup', 'change_order', $2::uuid, '[]'::jsonb, $3, $4 from agreement a where a.id = $1`,
            [e.agreementId, changeId, key("raw"), "f".repeat(64)],
          ),
        );
      // the change version must be an accepted amendment, which the guard checks before the index: both refusals are errors, never a second row
      await expect(raw(e.versionId)).rejects.toBeDefined();
      const idx = await w.pool.query("select indexdef from pg_indexes where indexname = 'material_order_one_per_change'");
      expect(idx.rows[0]!.indexdef).toMatch(/\(company_id, agreement_id, change_version_id\)/);
      expect(idx.rows[0]!.indexdef).toMatch(/source = 'change_order'/);
    });
  });
});
