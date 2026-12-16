import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lienView } from "../../server/lien";
import { agreementOf, approvedProject, backdateExecution } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, paymentApiWorld, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { dropExecutionDraft, md5Rows } from "./t15-sql-helpers";

// A11 (plan A11, 1.4f, 1.4g, W51; Carson 2026-11-17 and 2026-11-18): every purchase write waits for the order hold; each delivery
// recorded on a material order is a material day that moves the lien reader's last-material date, and a return, a credit or a
// pick-up does not; job costs by state are never added together; the permit fee is a job cost line that reads "unknown" until
// typed; the job's direct costs and profit are one pure function; the 1099 paid amount is read from the paid cost entries.
// Round 2 (2026-11-29): the pick-up rule on the real execution-draft order (undecided: no stated receipt, no day), the hold's scope
// (it refuses new purchases, never the paying or invoicing of a cost that exists nor a non-material cost), cost coverage per order
// with a known $0 "no charge", one rule for the 1099 and the direct costs (an entry adds unless it names the one it corrects).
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
  // The execution-draft order is always 'undecided': a delivery is a lien day only when the event says it was delivered to the site.
  const del = (lineId: string, units: number | string, occurredOn: string, over: Record<string, unknown> = {}) => ev(lineId, "delivered", units, occurredOn, { receivedAs: "delivered_to_site", ...over });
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
      // an estimate is not a purchase; a cost that names no material order (labor, dump, permit, restocking) is never held, in any state (round 2)
      expect((await costEntry(held, { lineKey: "shingles", state: "estimated", amount: "100.00", materialOrderId: order.id })).status).toBe(201);
      for (const state of ["estimated", "committed", "invoiced", "paid"]) {
        const r = await costEntry(held, { lineKey: "dump", state, amount: "50.00" });
        expect(r.status, `${state}: ${JSON.stringify(r.body)}`).toBe(201);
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
      // a cost entry that names no material order is not held (round 2: labor, dump, permit and restocking are never blocked)
      expect(
        await refusal(`insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, idempotency_key, request_sha256) values (app_company_id(), $1, $1, 'raw', 'paid', 100, $2, $3)`, [held.projectId, key("raw"), sha]),
      ).toBe("written");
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
      expect((await del(line.id, 10, d10)).status).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d10 });
      expect((await lien(e)).lienBasis).toBe("material_delivery");
      expect((await del(line.id, 10, d5)).status).toBe(201);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d5 });
      // an earlier delivery recorded late never moves the date backwards
      expect((await del(line.id, 5, d8)).status).toBe(201);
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
      expect((await del(line.id, 2, d1)).status).toBe(201);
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
        const r = await del(line.id, 1, bad);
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
      expect(over.body.error).toBe("acknowledge_required");
      expect(over.body.warnings.map((x: { key: string }) => x.key)).toContain("materials.over_fulfilled");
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
      // the job has its execution-draft material order; with no purchase and no supplier invoice it needs no cost line (round 2), so the
      // reason is the plain one: no cost is recorded at all
      const jc = await jobCosts();
      expect(jc.direct).toEqual({ known: false, reason: "no cost recorded" });
      expect(jc.profit).toEqual({ known: false, reason: "no cost recorded" });
      expect(jc.contract).toEqual({ known: true, cents: "1000000" });
      expect(jc.permitFee).toEqual({ known: false, reason: "permit record not entered" });
    });

    it("a cost line's states sit side by side and each line counts once at its furthest state; they are never added together", async () => {
      for (const [lineKey, state, amount] of [["labor", "estimated", "2000.00"], ["labor", "committed", "2050.00"], ["labor", "paid", "2100.00"], ["shingles", "invoiced", "3800.00"]] as const) {
        if (lineKey === "shingles") {
          // labor alone is known; the draft order has no purchase yet, so it needs no cost line (the permit fee is what is missing)
          const mid = await jobCosts();
          expect(mid.recorded).toEqual({ known: true, cents: "210000" });
          expect(mid.direct).toEqual({ known: false, reason: "permit record not entered" });
          // once the order is bought it needs a covering cost entry: direct costs and profit stay unknown, named, until one is entered
          const line = biggest((await orders(e)).orders.find((o: { id: string }) => o.id === draftOrderId));
          expect((await ev(line.id, "purchase", 10, TODAY)).status).toBe(201);
          const bought = await jobCosts();
          expect(bought.direct).toEqual({ known: false, reason: "material cost not entered" });
          expect(bought.profit).toEqual({ known: false, reason: "material cost not entered" });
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
      // "No permit needed" carries no fee line and no card-fee line, even when a fee and a card fee were typed on the record (round 2)
      const none = await permit({ permitRequired: "no", noPermitReason: "Synthetic: no permit on this job", fee: "125.00", cardFee: "4.00" });
      expect(none.status, JSON.stringify(none.body)).toBe(201);
      jc = await jobCosts();
      expect(jc.permitFee).toBeNull();
      expect(jc.cardFee).toBeNull();
      expect(jc.direct).toEqual({ known: true, cents: "590000" });
      expect(jc.profit).toEqual({ known: true, cents: "410000" });
      // the fee, the profit and the costs are internal figures: an Estimator without the internal-cost grant reads none of them
      // (A14: Sales read Materials as the design's table says, status and quantities, with none of the money)
      const est = await get(w.estimatorA, `/api/projects/${e.projectId}/materials`);
      expect(est.status).toBe(200);
      expect(est.body.jobCosts).toBeUndefined();
      expect(est.body.costViews).toBeUndefined();
      expect(est.body.suppliers).toEqual([]);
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

    it("the 1099 paid amount adds every paid entry that names the member across jobs; an entry that names the one it corrects replaces it; unknown with none, never zero", async () => {
      const tax = async (q = "") => (await get(w.ownerA, `/api/crew-members/${crewId}/1099${q}`)).body;
      const year = Number((await w.pool.query<{ y: number }>("select extract(year from now() at time zone 'America/Chicago')::int as y")).rows[0]!.y);
      // the labor line was paid 2100.00 and names the member
      expect((await tax()).paid).toEqual({ known: true, cents: "210000", dollars: "2100.00" });
      expect((await tax()).year).toBe(year);
      // a second payment on the same line adds (no shared reference): 2100.00 + 2150.00
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "2150.00", crewMemberId: crewId })).status).toBe(201);
      expect((await tax()).paid).toMatchObject({ known: true, cents: "425000" });
      // a corrected entry: it names the entry it corrects (a payment reference merges nothing) and replaces it, never adds to it
      const chk = await costEntry(e, { lineKey: "labor", state: "paid", amount: "100.00", paidReference: "chk-100", crewMemberId: crewId });
      expect(chk.status, JSON.stringify(chk.body)).toBe(201);
      expect((await tax()).paid).toMatchObject({ known: true, cents: "435000" });
      const fix = await costEntry(e, { lineKey: "labor", state: "paid", amount: "150.00", paidReference: "chk-100", crewMemberId: crewId, correctsId: chk.body.costEntry.id });
      expect(fix.status, JSON.stringify(fix.body)).toBe(201);
      expect(fix.body.costEntry.correctsId).toBe(chk.body.costEntry.id);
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

    it("an Estimator with the internal-cost grant reads the costs but not the profit (the commission lock, A14 round 2); one with only the readiness grant is refused", async () => {
      const members = await get(w.ownerA, "/api/members");
      const row = members.body.find((x: { user_id: string }) => x.user_id === w.estimatorA.userId);
      const patched = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", internalCostGrant: true, readinessGrant: false, historyConfirmGrant: false, revision: row.revision });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      try {
        const r = await get(w.estimatorA, `/api/projects/${e.projectId}/materials`);
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        expect(r.body.jobCosts.direct).toBeDefined();
        expect(r.body.jobCosts.profit).toBeUndefined();
        expect(r.body.costViews).toBeDefined();
        const mgr = await post(w.estimatorA, `/api/projects/${e.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "x", state: "paid", amount: "1.00" });
        expect(mgr.status).toBe(403);
      } finally {
        await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", internalCostGrant: false, readinessGrant: false, historyConfirmGrant: false, revision: patched.body.revision ?? row.revision + 1 });
      }
    });
  });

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

  describe("round 1", () => {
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
      expect((await del(line.id, 10, d3)).status).toBe(201);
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
      const late = await del(line.id, 1, TODAY);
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
      // the same wait for an order-linked cost entry past the estimate and a supplier invoice
      const second = await w.pool.connect();
      try {
        await second.query("begin");
        await second.query("select lock_quote_chain($1, $2)", [e.projectId, option]);
        let a = false;
        let b = false;
        const cost = costEntry(e, { lineKey: "shingles", state: "invoiced", amount: "50.00", materialOrderId: order.id }).then((r) => ((a = true), r));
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

    it("a change-order order is one per change version unless acknowledged (a second one is refused by the order guard)", async () => {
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
      // Gates 3 (migration 367): the unique index became a plain index and the guard asks for the press (materials-warnings.test.ts).
      expect((await w.pool.query("select 1 from pg_indexes where indexname = 'material_order_one_per_change'")).rowCount).toBe(0);
      const idx = await w.pool.query("select indexdef from pg_indexes where indexname = 'material_order_per_change'");
      expect(idx.rows[0]!.indexdef).toMatch(/\(company_id, agreement_id, change_version_id\)/);
      expect(idx.rows[0]!.indexdef).toMatch(/source = 'change_order'/);
    });
  });
  describe("round 2", () => {
    const sha = (c: string) => c.repeat(64);
    async function cancel(e: ExecutedAt) {
      const page = await agreementOf(w, e.projectId);
      const r = await post(w.ownerA, `/api/agreements/${e.agreementId}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        note: "Synthetic: signed notice copy arrived by mail",
        revision: page.agreement.revision,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    const freshJob = async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const order = (await orders(e)).orders.find((o: { source: string }) => o.source === "execution_draft");
      return { e, order, line: biggest(order) };
    };
    const newCrew = async (name: string) => {
      const c = await post(w.ownerA, "/api/crew-members", { idempotencyKey: key("crew"), displayName: name, trades: ["shingle"], form1099: true });
      expect(c.status, JSON.stringify(c.body)).toBe(201);
      return c.body.crewMember.id as string;
    };
    const tax = async (crewId: string, q = "") => (await get(w.ownerA, `/api/crew-members/${crewId}/1099${q}`)).body;
    const shiftCreated = async (entryId: string, interval: string) => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        await c.query("update cost_entry set created_at = created_at - $2::interval where id = $1", [entryId, interval]);
        await c.query("commit");
      } finally {
        c.release();
      }
    };
    const days = (e: ExecutedAt) => count("select count(*) as n from material_day where agreement_id = $1", [e.agreementId]);

    it("FIX 1: the real execution-draft order is undecided, so a delivered event is a lien day only when it says it was delivered to the site (API and SQL)", async () => {
      const { e, order, line } = await freshJob();
      expect(order.fulfilment).toBe("undecided");
      const [d3, d2, d1] = [await day(-3), await day(-2), await day(-1)];
      // no stated receipt: recorded (it counts as received) but never a lien day
      const plain = await ev(line.id, "delivered", 2, d3);
      expect(plain.status, JSON.stringify(plain.body)).toBe(201);
      expect(plain.body.event.receivedAs).toBeNull();
      expect(await days(e)).toBe(0);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: false, reason: "no material delivery recorded" });
      // picked up: no day, and the day guard does not refuse a date outside the span
      const picked = await ev(line.id, "delivered", 2, d2, { receivedAs: "picked_up" });
      expect(picked.status, JSON.stringify(picked.body)).toBe(201);
      expect(picked.body.event.receivedAs).toBe("picked_up");
      expect((await ev(line.id, "delivered", 1, await day(-400), { receivedAs: "picked_up" })).status).toBe(201);
      expect(await days(e)).toBe(0);
      // the same rule for a raw writer
      const rawEvent = (receivedAs: string | null, on: string) =>
        asMember(w, w.ownerA, (c) =>
          c.query(`insert into material_event (company_id, line_id, kind, units, occurred_on, received_as, idempotency_key, request_sha256) values (app_company_id(), $1, 'delivered', 1, $2::date, $3, $4, $5)`, [line.id, on, receivedAs, key("raw"), sha("1")]),
        );
      await rawEvent(null, d3);
      await rawEvent("picked_up", d2);
      expect(await days(e)).toBe(0);
      // delivered to the site: a day, and the date moves
      const site = await del(line.id, 2, d3);
      expect(site.status, JSON.stringify(site.body)).toBe(201);
      expect(site.body.event.receivedAs).toBe("delivered_to_site");
      expect(await days(e)).toBe(1);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d3 });
      await rawEvent("delivered_to_site", d1);
      expect(await days(e)).toBe(2);
      expect((await lien(e)).lastMaterialDay).toEqual({ known: true, value: d1 });
      // the receipt is part of the request: the same key with another receipt is a different request
      const k = key("ev");
      expect((await ev(line.id, "delivered", 1, d3, { idempotencyKey: k, receivedAs: "delivered_to_site" })).status).toBe(201);
      expect((await ev(line.id, "delivered", 1, d3, { idempotencyKey: k, receivedAs: "picked_up" })).body.error).toBe("key_reused");
      // receivedAs goes only with a delivered event, and only with a listed value
      expect(await ev(line.id, "purchase", 1, d3, { receivedAs: "picked_up" })).toMatchObject({ status: 400, body: { error: "invalid", field: "receivedAs" } });
      expect((await ev(line.id, "delivered", 1, d3, { receivedAs: "left_on_porch" })).status).toBe(400);
      await expect(
        asMember(w, w.ownerA, (c) =>
          c.query(`insert into material_event (company_id, line_id, kind, units, occurred_on, received_as, idempotency_key, request_sha256) values (app_company_id(), $1, 'purchase', 1, $2::date, 'picked_up', $3, $4)`, [line.id, d3, key("raw"), sha("2")]),
        ),
      ).rejects.toMatchObject({ code: "23514" });
    });

    it("FIX 1: a delivery order writes a day unless the event says it was picked up; a pick-up order never does", async () => {
      const e = await executedAt(w, "10000.00");
      await release(e);
      const own = await ownOrder(e, "delivery");
      const d3 = await day(-3);
      expect((await ev(own.lineId, "delivered", 5, d3, { receivedAs: "picked_up" })).status).toBe(201);
      expect(await days(e)).toBe(0);
      expect((await ev(own.lineId, "delivered", 5, d3)).status).toBe(201);
      expect(await days(e)).toBe(1);
      const f = await executedAt(w, "10000.00");
      await release(f);
      const pk = await ownOrder(f, "pickup");
      expect((await ev(pk.lineId, "delivered", 5, d3, { receivedAs: "delivered_to_site" })).status).toBe(201);
      expect(await days(f)).toBe(0);
    });

    it("FIX 2: after a cancellation, paying and invoicing costs that exist, crew labor and a restocking fee are all recorded; a new purchase is still refused (API and SQL)", async () => {
      const { e, order, line } = await freshJob();
      const crewId = await newCrew("Synthetic Crew Cancel");
      const d3 = await day(-3);
      // before the cancellation: a purchase, a delivery, an invoice, a committed material cost and a committed labor cost
      expect((await ev(line.id, "purchase", 10, d3)).status).toBe(201);
      expect((await del(line.id, 10, d3)).status).toBe(201);
      const inv = await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_invoice", amount: "500.00", occurredOn: d3 });
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      expect((await costEntry(e, { lineKey: "shingles", state: "committed", amount: "500.00", materialOrderId: order.id })).status).toBe(201);
      expect((await costEntry(e, { lineKey: "labor", state: "committed", amount: "2000.00", crewMemberId: crewId })).status).toBe(201);
      await cancel(e);
      // 1. a supplier payment for the earlier invoice (API), and a raw one
      const pay = await post(w.ownerA, `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_payment", amount: "500.00", occurredOn: TODAY });
      expect(pay.status, JSON.stringify(pay.body)).toBe(201);
      await asMember(w, w.ownerA, (c) =>
        c.query(`insert into supplier_cost_event (company_id, order_id, kind, amount_cents, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, 'supplier_payment', 100, $2::date, $3, $4)`, [order.id, TODAY, key("raw"), sha("3")]),
      );
      // an invoice or a payment of an order-linked cost that exists
      const invoicedCost = await costEntry(e, { lineKey: "shingles", state: "invoiced", amount: "500.00", materialOrderId: order.id });
      expect(invoicedCost.status, JSON.stringify(invoicedCost.body)).toBe(201);
      expect((await costEntry(e, { lineKey: "shingles", state: "paid", amount: "500.00", materialOrderId: order.id })).status).toBe(201);
      // 2. crew labor paid after the cancellation reaches the 1099
      const labor = await costEntry(e, { lineKey: "labor", state: "paid", amount: "2000.00", crewMemberId: crewId });
      expect(labor.status, JSON.stringify(labor.body)).toBe(201);
      expect((await tax(crewId)).paid).toEqual({ known: true, cents: "200000", dollars: "2000.00" });
      // 3. a restocking fee and a dump fee, in any state, with no order named
      for (const state of ["committed", "invoiced", "paid"]) expect((await costEntry(e, { lineKey: "restocking_fee", state, amount: "75.00" })).status, state).toBe(201);
      await asMember(w, w.ownerA, (c) =>
        c.query(`insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, idempotency_key, request_sha256) values (app_company_id(), $1, $1, 'dump', 'paid', 100, $2, $3)`, [e.projectId, key("raw"), sha("4")]),
      );
      // a NEW purchase, reorder or order-linked commitment is refused, on a cancelled agreement too
      const before = {
        events: await count("select count(*) as n from material_event where line_id = $1", [line.id]),
        orders: await count("select count(*) as n from material_order where project_id = $1", [e.projectId]),
        costs: await count("select count(*) as n from cost_entry where project_id = $1", [e.projectId]),
      };
      const refused = [
        await ev(line.id, "purchase", 1, TODAY),
        await post(w.ownerA, `/api/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("re"), units: 1 }),
        await costEntry(e, { lineKey: "shingles", state: "committed", amount: "100.00", materialOrderId: order.id }),
      ];
      for (const r of refused) {
        expect(r.status, JSON.stringify(r.body)).toBe(409);
        expect(r.body.error).toBe("order_hold");
      }
      const refuse = async (sql: string, params: unknown[]) => {
        try {
          await asMember(w, w.ownerA, (c) => c.query(sql, params));
          return "written";
        } catch (error) {
          return `${(error as { code?: string }).code}: ${(error as Error).message}`;
        }
      };
      expect(await refuse(`insert into material_event (company_id, line_id, kind, units, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, 'purchase', 1, $2::date, $3, $4)`, [line.id, TODAY, key("raw"), sha("5")])).toMatch(/^RT409: order_hold: /);
      expect(await refuse(`insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, material_order_id, idempotency_key, request_sha256) values (app_company_id(), $1, $1, 'raw', 'committed', 100, $2, $3, $4)`, [e.projectId, order.id, key("raw"), sha("6")])).toMatch(/^RT409: order_hold: /);
      expect({
        events: await count("select count(*) as n from material_event where line_id = $1", [line.id]),
        orders: await count("select count(*) as n from material_order where project_id = $1", [e.projectId]),
        costs: await count("select count(*) as n from cost_entry where project_id = $1", [e.projectId]),
      }).toEqual(before);
    });

    it("FIX 2: a project with no agreement (a callback) takes its non-material costs in every state", async () => {
      const ap = await approvedProject(w, false);
      expect(await count("select count(*) as n from agreement where project_id = $1", [ap.projectId])).toBe(0);
      const crewId = await newCrew("Synthetic Crew Callback");
      const post1 = (over: Record<string, unknown>) => post(w.ownerA, `/api/projects/${ap.projectId}/cost-entries`, { idempotencyKey: key("cost"), ...over });
      for (const state of ["estimated", "committed", "invoiced", "paid"]) {
        const r = await post1({ lineKey: "callback_labor", state, amount: "300.00", ...(state === "paid" ? { crewMemberId: crewId } : {}) });
        expect(r.status, `${state}: ${JSON.stringify(r.body)}`).toBe(201);
      }
      expect((await tax(crewId)).paid).toEqual({ known: true, cents: "30000", dollars: "300.00" });
      // an order-linked cost needs an order of the project, and a project with no agreement has none
      const none = await post1({ lineKey: "shingles", state: "committed", amount: "10.00", materialOrderId: (await orders(rel)).orders[0].id });
      expect(none.status).toBe(404);
    });

    it("FIX 3: only an order with a purchase or a supplier invoice needs a cost entry; a known $0 no-charge entry covers a free reorder; coverage is per order", async () => {
      const { e, order, line } = await freshJob();
      const jc = async () => (await orders(e)).jobCosts;
      expect((await costEntry(e, { lineKey: "labor", state: "estimated", amount: "1000.00" })).status).toBe(201);
      expect((await post(w.ownerA, `/api/projects/${e.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);
      // the draft order has no purchase and no invoice: no cost line is needed, and the direct costs are known
      expect((await jc()).direct).toEqual({ known: true, cents: "100000" });
      // a purchase makes it need one
      expect((await ev(line.id, "purchase", 10, TODAY)).status).toBe(201);
      expect((await jc()).direct).toEqual({ known: false, reason: "material cost not entered" });
      const original = await costEntry(e, { lineKey: "shingles", state: "invoiced", amount: "3800.00", materialOrderId: order.id });
      expect(original.status, JSON.stringify(original.body)).toBe(201);
      expect((await jc()).direct).toEqual({ known: true, cents: "480000" });
      // a reorder nobody bought needs none; once bought, it needs its own
      expect((await ev(line.id, "shorted", 4, TODAY)).status).toBe(201);
      const re = await post(w.ownerA, `/api/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("re"), units: 4 });
      expect(re.status, JSON.stringify(re.body)).toBe(201);
      expect((await jc()).direct).toEqual({ known: true, cents: "480000" });
      const reLine = re.body.order.lines[0];
      expect((await ev(reLine.id, "purchase", 4, TODAY)).status).toBe(201);
      expect((await jc()).direct).toEqual({ known: false, reason: "material cost not entered" });
      // a typed zero is known: it needs a reason, in the API and in the table
      expect((await costEntry(e, { lineKey: "shingles", state: "invoiced", amount: "0.00", materialOrderId: re.body.order.id })).status).toBe(400);
      expect((await costEntry(e, { lineKey: "shingles", state: "invoiced", amount: "5.00", noChargeReason: "x", materialOrderId: re.body.order.id })).status).toBe(400);
      expect((await costEntry(e, { lineKey: "shingles", state: "invoiced", materialOrderId: re.body.order.id })).status).toBe(400);
      for (const [amount, reason] of [[0, null], [5, "free"], [-1, null]] as const) {
        await expect(
          asMember(w, w.ownerA, (c) =>
            c.query(`insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, no_charge_reason, idempotency_key, request_sha256) values (app_company_id(), $1, $1, 'raw', 'invoiced', $2, $3, $4, $5)`, [e.projectId, amount, reason, key("raw"), sha("7")]),
          ),
        ).rejects.toMatchObject({ code: "23514" });
      }
      const free = await costEntry(e, { lineKey: "shingles", state: "invoiced", noChargeReason: "Supplier replaced the shorted bundles at no charge", materialOrderId: re.body.order.id });
      expect(free.status, JSON.stringify(free.body)).toBe(201);
      expect(free.body.costEntry.amount).toEqual({ known: true, cents: "0" });
      expect(free.body.costEntry.noChargeReason).toMatch(/no charge/);
      // the same line key on another order replaces nothing: the original's 3,800.00 stays, the free one adds 0
      let body = await orders(e);
      expect(body.jobCosts.direct).toEqual({ known: true, cents: "480000" });
      expect(body.costViews.lines.filter((l: { lineKey: string }) => l.lineKey === "shingles")).toHaveLength(2);
      // a priced covering entry on the same line key adds to the original's amount instead of replacing it
      expect((await costEntry(e, { lineKey: "shingles", state: "invoiced", amount: "40.00", materialOrderId: re.body.order.id })).status).toBe(201);
      body = await orders(e);
      expect(body.jobCosts.direct).toEqual({ known: true, cents: "484000" });
      expect(body.costViews.byState.invoiced.total).toBe("384000");
    });

    it("FIX 3: an old cancelled agreement's draft order never leaves the costs unknown", async () => {
      const { e } = await freshJob();
      expect((await costEntry(e, { lineKey: "labor", state: "estimated", amount: "1000.00" })).status).toBe(201);
      await cancel(e);
      const jc = (await orders(e)).jobCosts;
      expect(jc.recorded).toEqual({ known: true, cents: "100000" });
      expect(jc.direct).not.toEqual({ known: false, reason: "material cost not entered" });
    });

    it("FIX 4: entries add up unless one names the entry it corrects; the 1099 and the direct costs read the same sum (5,000 then 4,000 is 9,000)", async () => {
      const { e } = await freshJob();
      const crewId = await newCrew("Synthetic Crew Sum");
      const a = await costEntry(e, { lineKey: "labor", state: "paid", amount: "5000.00", crewMemberId: crewId });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "4000.00", crewMemberId: crewId })).status).toBe(201);
      expect((await tax(crewId)).paid).toEqual({ known: true, cents: "900000", dollars: "9000.00" });
      let body = await orders(e);
      expect(body.costViews.byState.paid).toMatchObject({ total: "900000", lines: 1 });
      expect(body.costViews.counted).toEqual({ known: true, cents: "900000" });
      expect(body.jobCosts.recorded).toEqual({ known: true, cents: "900000" });
      // a reused reference such as "cash" merges nothing
      expect((await costEntry(e, { lineKey: "bonus", state: "paid", amount: "100.00", paidReference: "cash", crewMemberId: crewId })).status).toBe(201);
      expect((await costEntry(e, { lineKey: "bonus", state: "paid", amount: "250.00", paidReference: "cash", crewMemberId: crewId })).status).toBe(201);
      expect((await tax(crewId)).paid).toMatchObject({ known: true, cents: "935000" });
      body = await orders(e);
      expect(body.costViews.counted).toEqual({ known: true, cents: "935000" });
      // a correction replaces the entry it names, in both reads, and nothing else
      const fix = await costEntry(e, { lineKey: "labor", state: "paid", amount: "4500.00", crewMemberId: crewId, correctsId: a.body.costEntry.id });
      expect(fix.status, JSON.stringify(fix.body)).toBe(201);
      expect((await tax(crewId)).paid).toMatchObject({ known: true, cents: "885000" });
      body = await orders(e);
      expect(body.costViews.counted).toEqual({ known: true, cents: "885000" });
      expect(body.jobCosts.recorded).toEqual({ known: true, cents: "885000" });
      // the corrected entry stays on record (append-only)
      expect(await count("select count(*) as n from cost_entry where id = $1", [a.body.costEntry.id])).toBe(1);
      // a correction of a correction names the correction; correcting the same entry twice is refused
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "4400.00", crewMemberId: crewId, correctsId: a.body.costEntry.id })).body.error).toBe("already_corrected");
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "4400.00", crewMemberId: crewId, correctsId: fix.body.costEntry.id })).status).toBe(201);
      expect((await tax(crewId)).paid).toMatchObject({ known: true, cents: "875000" });
    });

    it("FIX 4: a correction names an entry of the same project, line, state, crew member and order; the table says the same", async () => {
      const { e } = await freshJob();
      const other = await freshJob();
      const crewId = await newCrew("Synthetic Crew Match");
      const crew2 = await newCrew("Synthetic Crew Other");
      const base = await costEntry(e, { lineKey: "labor", state: "paid", amount: "100.00", crewMemberId: crewId });
      expect(base.status).toBe(201);
      const id = base.body.costEntry.id as string;
      expect((await costEntry(e, { lineKey: "other_line", state: "paid", amount: "90.00", crewMemberId: crewId, correctsId: id })).body.error).toBe("corrects_mismatch");
      expect((await costEntry(e, { lineKey: "labor", state: "committed", amount: "90.00", crewMemberId: crewId, correctsId: id })).body.error).toBe("corrects_mismatch");
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "90.00", crewMemberId: crew2, correctsId: id })).body.error).toBe("corrects_mismatch");
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "90.00", correctsId: id })).body.error).toBe("corrects_mismatch");
      expect((await costEntry(other.e, { lineKey: "labor", state: "paid", amount: "90.00", crewMemberId: crewId, correctsId: id })).status).toBe(404);
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "90.00", crewMemberId: crewId, correctsId: "nope" })).status).toBe(400);
      const raw = (over: string, correctsId: string) =>
        asMember(w, w.ownerA, (c) =>
          c.query(`insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, crew_member_id, corrects_id, idempotency_key, request_sha256) values (app_company_id(), $1, $1, $2, 'paid', 90, $3, $4, $5, $6)`, [e.projectId, over, crewId, correctsId, key("raw"), sha("8")]),
        );
      await expect(raw("other_line", id)).rejects.toMatchObject({ code: "23514" });
      await raw("labor", id);
      await expect(raw("labor", id)).rejects.toMatchObject({ code: "23505" }); // an entry is corrected once
      // a correction is append-only like every entry
      await expect(asMember(w, w.ownerA, (c) => c.query("update cost_entry set corrects_id = null where id = $1", [id]))).rejects.toBeDefined();
    });

    it("FIX 4: a December payment corrected in January counts once, in the original entry's year", async () => {
      const { e } = await freshJob();
      const crewId = await newCrew("Synthetic Crew Year");
      const year = Number((await w.pool.query<{ y: number }>("select extract(year from now() at time zone 'America/Chicago')::int as y")).rows[0]!.y);
      const dec = await costEntry(e, { lineKey: "labor", state: "paid", amount: "5000.00", crewMemberId: crewId });
      expect(dec.status).toBe(201);
      await shiftCreated(dec.body.costEntry.id, "400 days"); // the December entry is a year or more old
      const lastYear = Number((await w.pool.query<{ y: number }>("select extract(year from (now() - interval '400 days') at time zone 'America/Chicago')::int as y")).rows[0]!.y);
      expect(lastYear).toBeLessThan(year);
      expect((await tax(crewId, `?year=${lastYear}`)).paid).toMatchObject({ known: true, cents: "500000" });
      // the correction is entered this year; the original's year keeps the (corrected) payment and this year has none
      const fix = await costEntry(e, { lineKey: "labor", state: "paid", amount: "4500.00", crewMemberId: crewId, correctsId: dec.body.costEntry.id });
      expect(fix.status, JSON.stringify(fix.body)).toBe(201);
      expect((await tax(crewId, `?year=${lastYear}`)).paid).toMatchObject({ known: true, cents: "450000" });
      expect((await tax(crewId, `?year=${year}`)).paid).toEqual({ known: false, reason: "no payment recorded" });
      // a payment entered this year, uncorrected, counts this year
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "700.00", crewMemberId: crewId })).status).toBe(201);
      expect((await tax(crewId, `?year=${year}`)).paid).toMatchObject({ known: true, cents: "70000" });
      expect((await tax(crewId, `?year=${lastYear}`)).paid).toMatchObject({ known: true, cents: "450000" });
    });

    it("FIX 5: when \"No permit needed\" is recorded neither the permit fee nor the card fee counts as a cost", async () => {
      const { e } = await freshJob();
      expect((await costEntry(e, { lineKey: "labor", state: "estimated", amount: "1000.00" })).status).toBe(201);
      const permit = (body: Record<string, unknown>, prior: string | null) => post(w.ownerA, `/api/projects/${e.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: prior, ...body });
      const first = await permit({ permitRequired: "yes", status: "pulled", authority: "Synthetic City", fee: "125.00", cardFee: "4.00" }, null);
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      expect((await orders(e)).jobCosts.direct).toEqual({ known: true, cents: "112900" });
      const none = await permit({ permitRequired: "no", noPermitReason: "Synthetic: no permit on this job", fee: "125.00", cardFee: "4.00" }, first.body.permit.id);
      expect(none.status, JSON.stringify(none.body)).toBe(201);
      const jc = (await orders(e)).jobCosts;
      expect(jc.permitFee).toBeNull();
      expect(jc.cardFee).toBeNull();
      expect(jc.direct).toEqual({ known: true, cents: "100000" });
    });

    // ---------- round 3 ----------
    const jc3 = async (e: ExecutedAt) => (await orders(e)).jobCosts;
    const rawCost = (e: ExecutedAt, kind: string, state: string, order: string | null, tag: string) =>
      asMember(w, w.ownerA, async (c) => {
        try {
          await c.query(
            `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, kind, amount_cents, material_order_id, idempotency_key, request_sha256) values (app_company_id(), $1, $1, 'raw', $2, $3, 100, $4, $5, $6)`,
            [e.projectId, state, kind, order, key("raw"), sha(tag)],
          );
          return "written";
        } catch (error) {
          return `${(error as { code?: string }).code}: ${(error as Error).message}`;
        }
      });

    it("ROUND 3 FIX 1: material delivered (or a supplier payment) with no purchase needs a cost entry; direct costs and profit read unknown until one is entered (API)", async () => {
      const { e, order, line } = await freshJob();
      expect((await costEntry(e, { lineKey: "labor", state: "paid", amount: "1000.00" })).status).toBe(201);
      expect((await post(w.ownerA, `/api/projects/${e.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "yes", status: "pulled", authority: "Synthetic City", fee: "125.00" })).status).toBe(201);
      expect((await jc3(e)).direct).toEqual({ known: true, cents: "112500" });
      // delivered, never purchased: the material is no longer $0
      expect((await del(line.id, 10, await day(-2))).status).toBe(201);
      const delivered = await jc3(e);
      expect(delivered.direct).toEqual({ known: false, reason: "material cost not entered" });
      expect(delivered.profit).toEqual({ known: false, reason: "material cost not entered" });
      expect((await costEntry(e, { lineKey: "shingles", state: "invoiced", amount: "3000.00", materialOrderId: order.id })).status).toBe(201);
      expect((await jc3(e)).direct).toEqual({ known: true, cents: "412500" });
      // a wrong-colour delivery is received material too (an accepted substitution needs one first, so it is covered by the same query); a supplier payment alone also needs coverage
      for (const kind of ["delivered_wrong"]) {
        const f = await freshJob();
        expect((await costEntry(f.e, { lineKey: "labor", state: "paid", amount: "1000.00" })).status).toBe(201);
        expect((await post(w.ownerA, `/api/projects/${f.e.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);
        expect((await jc3(f.e)).direct, kind).toEqual({ known: true, cents: "100000" });
        await asMember(w, w.ownerA, (c) =>
          c.query(`insert into material_event (company_id, line_id, kind, units, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, $2, 3, $3::date, $4, $5)`, [f.line.id, kind, TODAY, key("raw"), sha("7")]),
        );
        expect((await jc3(f.e)).direct, kind).toEqual({ known: false, reason: "material cost not entered" });
      }
      const g = await freshJob();
      expect((await costEntry(g.e, { lineKey: "labor", state: "paid", amount: "1000.00" })).status).toBe(201);
      expect((await post(w.ownerA, `/api/projects/${g.e.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);
      expect((await post(w.ownerA, `/api/material-orders/${g.order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_payment", amount: "200.00", occurredOn: TODAY })).status).toBe(201);
      expect((await jc3(g.e)).direct).toEqual({ known: false, reason: "material cost not entered" });
      expect((await costEntry(g.e, { lineKey: "shingles", state: "paid", amount: "200.00", materialOrderId: g.order.id })).status).toBe(201);
      expect((await jc3(g.e)).direct).toEqual({ known: true, cents: "120000" });
    });

    it("ROUND 3 FIX 2: while the hold is on a material cost with no order named is refused in every state past the estimate (API and SQL); other costs go through", async () => {
      const before = await count("select count(*) as n from cost_entry where project_id = $1", [held.projectId]);
      expect((await costEntry(held, { lineKey: "shingles", state: "estimated", kind: "material", amount: "100.00" })).status).toBe(201);
      for (const state of ["committed", "invoiced", "paid"]) {
        const r = await costEntry(held, { lineKey: "shingles", state, kind: "material", amount: "100.00" });
        expect(r.status, `${state}: ${JSON.stringify(r.body)}`).toBe(409);
        expect(r.body.error).toBe("order_hold");
      }
      expect(await count("select count(*) as n from cost_entry where project_id = $1", [held.projectId])).toBe(before + 1);
      expect(await rawCost(held, "material", "committed", null, "a")).toMatch(/^RT409: order_hold: /);
      expect(await rawCost(held, "material", "paid", null, "b")).toMatch(/^RT409: order_hold: /);
      expect(await rawCost(held, "material", "estimated", null, "c")).toBe("written");
      expect(await rawCost(held, "other", "paid", null, "d")).toBe("written");
      // an entry that names an order is material, whatever it says
      const order = (await orders(held)).orders.find((o: { source: string }) => o.source === "execution_draft");
      expect(await costEntry(held, { lineKey: "shingles", state: "estimated", kind: "other", amount: "1.00", materialOrderId: order.id })).toMatchObject({ status: 400, body: { error: "invalid", field: "kind" } });
      // the database makes a raw entry that names an order material, so the hold cannot be dodged by the default kind
      expect(await rawCost(held, "other", "paid", order.id, "e")).toMatch(/^RT409: order_hold: /);
    });

    it("ROUND 3 NOTE: after a cancellation a correction of an order-linked committed cost is recorded, even to a $0 no-charge entry; a new material commitment is still refused", async () => {
      const { e, order } = await freshJob();
      const first = await costEntry(e, { lineKey: "shingles", state: "committed", amount: "500.00", materialOrderId: order.id });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const loose = await costEntry(e, { lineKey: "tarp", state: "committed", kind: "material", amount: "80.00" });
      expect(loose.status, JSON.stringify(loose.body)).toBe(201);
      await cancel(e);
      const fix = await costEntry(e, { lineKey: "shingles", state: "committed", amount: "450.00", materialOrderId: order.id, correctsId: first.body.costEntry.id });
      expect(fix.status, JSON.stringify(fix.body)).toBe(201);
      const free = await costEntry(e, { lineKey: "shingles", state: "committed", noChargeReason: "Synthetic: supplier waived it", materialOrderId: order.id, correctsId: fix.body.costEntry.id });
      expect(free.status, JSON.stringify(free.body)).toBe(201);
      expect(free.body.costEntry.amount).toEqual({ known: true, cents: "0" });
      // a correction of a material cost that names no order is recorded too; a new commitment, with or without an order, is not
      const fixLoose = await costEntry(e, { lineKey: "tarp", state: "committed", kind: "material", amount: "60.00", correctsId: loose.body.costEntry.id });
      expect(fixLoose.status, JSON.stringify(fixLoose.body)).toBe(201);
      for (const over of [{ materialOrderId: order.id }, { kind: "material" }]) {
        const r = await costEntry(e, { lineKey: "new", state: "committed", amount: "10.00", ...over });
        expect(r.status, JSON.stringify(r.body)).toBe(409);
        expect(r.body.error).toBe("order_hold");
      }
      // invoicing and paying a material cost that exists, with no order named, is recorded
      expect((await costEntry(e, { lineKey: "tarp", state: "invoiced", kind: "material", amount: "60.00" })).status).toBe(201);
      expect((await costEntry(e, { lineKey: "tarp", state: "paid", kind: "material", amount: "60.00" })).status).toBe(201);
      // the database: the same correction by a raw writer
      expect(await rawCost(e, "material", "committed", null, "f")).toMatch(/^RT409: order_hold: /);
      const raw = await asMember(w, w.ownerA, async (c) => {
        const t = await c.query<{ id: string }>("select id from cost_entry where project_id = $1 and line_key = 'tarp' and state = 'committed' and corrects_id is not null", [e.projectId]);
        try {
          await c.query(
            `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, kind, amount_cents, corrects_id, idempotency_key, request_sha256) values (app_company_id(), $1, $1, 'tarp', 'committed', 'material', 55, $2, $3, $4)`,
            [e.projectId, t.rows[0]!.id, key("raw"), sha("9")],
          );
          return "written";
        } catch (error) {
          return `${(error as { code?: string }).code}: ${(error as Error).message}`;
        }
      });
      expect(raw).toBe("written");
    });
  });
});
