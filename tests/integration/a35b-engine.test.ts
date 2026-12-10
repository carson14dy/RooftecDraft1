import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, agreementOf, backdateExecution } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt, paymentApiWorld, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// A35b engine (migration 123): a store receipt's totals on a material order. A receipt is the order's committed job cost; the latest counts.
// Every value is synthetic.

const SHA = "0".repeat(64);

describe.skipIf(!hasDatabase)("A35b engine: receipts", () => {
  let w: World;
  let jaran: Member;
  let gabe: Member;
  let allen: Member;
  let rel: ExecutedAt; // hold released: the chain of receipts
  let rel2: ExecutedAt; // hold released: replay, the direct costs
  let rel3: ExecutedAt; // hold released: typed entries on other lines
  let rel4: ExecutedAt; // hold on until its test releases it: an estimate, an unknown cost
  let held: ExecutedAt; // hold on
  let TODAY = "";
  const get = (m: Member | null, path: string) => w.request(m, "GET", `/api${path}`);
  const post = (m: Member | null, path: string, body: unknown = {}) => w.request(m, "POST", `/api${path}`, body);
  const mats = (projectId: string, m: Member | null = jaran) => get(m, `/projects/${projectId}/materials`);
  const orderOf = async (projectId: string, m: Member = w.ownerA) => (await mats(projectId, m)).body.orders.find((o: { source: string }) => o.source === "execution_draft");
  const receipt = (m: Member, orderId: string, over: Record<string, unknown> = {}) =>
    post(m, `/material-orders/${orderId}/receipts`, { idempotencyKey: key("rc"), subtotal: "1000.00", tax: "70.00", total: "1070.00", occurredOn: TODAY, ...over });
  const ev = (m: Member, lineId: string, kind: string, units: number | string, over: Record<string, unknown> = {}) =>
    post(m, `/material-order-lines/${lineId}/events`, { idempotencyKey: key("ev"), kind, units, occurredOn: TODAY, ...over });
  const counted = async (projectId: string, orderId: string, m: Member = w.ownerA) => {
    const line = (await mats(projectId, m)).body.costViews.lines.find((l: { lineKey: string; materialOrderId: string }) => l.lineKey === "materials" && l.materialOrderId === orderId);
    return line?.counted;
  };
  const entriesOf = async (orderId: string) =>
    (await w.pool.query("select id, amount_cents::text as cents, corrects_id from cost_entry where material_order_id = $1 and line_key = 'materials' order by created_at, id", [orderId])).rows as Array<{ id: string; cents: string; corrects_id: string | null }>;
  const count = async (table: string, orderId: string) => Number((await w.pool.query(`select count(*)::int as n from ${table} where order_id = $1`, [orderId])).rows[0].n);
  const release = async (e: ExecutedAt) => {
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, e.projectId);
    const ok = await post(w.ownerA, `/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  };
  const fileDoc = (projectId: string, kind: string) =>
    asMember(w, w.ownerA, async (c) =>
      (await c.query<{ id: string }>(
        `insert into job_document (company_id, project_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, $4, 'image/jpeg', 1000, $5, $4) returning id`,
        [projectId, kind, `blob/${key("b")}`, SHA, key("doc")],
      )).rows[0]!.id);
  /** A receipt row written straight to the database, with a real committed entry for its total made in the same savepoint (rolled back). */
  const rawReceipt = (m: Member, e: ExecutedAt, orderId: string, over: { sub: number; tax: number; total: number; entry?: boolean }) =>
    asMember(w, m, (c) =>
      attemptWithMessage(c, async () => {
        let entryId: string = randomUUID();
        if (over.entry !== false) {
          entryId = (await c.query<{ id: string }>(
            `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, material_order_id, kind, idempotency_key, request_sha256)
             values (app_company_id(), $1, $1, 'materials', 'committed', $2, $3, 'material', $4, $5) returning id`,
            [e.projectId, over.total, orderId, key("raw-ce"), SHA],
          )).rows[0]!.id;
        }
        await c.query(
          `insert into material_receipt (company_id, order_id, subtotal_cents, tax_cents, total_cents, occurred_on, cost_entry_id, idempotency_key, request_sha256)
           values (app_company_id(), $1, $2, $3, $4, (now() at time zone 'America/Chicago')::date, $5, $6, $7)`,
          [orderId, over.sub, over.tax, over.total, entryId, key("raw-rc"), SHA],
        );
      }),
    );

  beforeAll(async () => {
    w = await paymentApiWorld("a35be");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    TODAY = await today(w);
    rel = await executedAt(w, "10000.00");
    rel2 = await executedAt(w, "10000.00");
    rel3 = await executedAt(w, "10000.00");
    rel4 = await executedAt(w, "10000.00");
    held = await executedAt(w, "10000.00");
    await release(rel);
    await release(rel2);
    await release(rel3);
  }, 240_000);
  afterAll(async () => w?.close());

  it("a. the hold refuses a receipt, by route and by the database, for Jaran and the Owner; nothing is written", async () => {
    const order = await orderOf(held.projectId);
    for (const m of [jaran, w.ownerA]) {
      const r = await receipt(m, order.id);
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("order_hold");
      expect(await rawReceipt(m, held, order.id, { sub: 100000, tax: 7000, total: 107000, entry: false }), `${m.email} database`).toMatch(/^RT409: order_hold/);
    }
    expect(await count("material_receipt", order.id)).toBe(0);
    expect((await entriesOf(order.id)).length).toBe(0);
  });

  it("b. only the Owner and the General contractor record a receipt: Sales, the Project manager and Crew are refused in the route and the database", async () => {
    const order = await orderOf(rel.projectId);
    for (const m of [gabe, allen, w.crewA]) {
      const r = await receipt(m, order.id);
      expect(r.status, `${m.email} ${JSON.stringify(r.body)}`).toBe(403);
      expect(await rawReceipt(m, rel, order.id, { sub: 100000, tax: 7000, total: 107000, entry: false }), `${m.email} database`).toMatch(/only an active Owner\/Admin or General contractor records a receipt/);
    }
    // control: the two who may are let through by the database (rolled back here), so the refusals above are the role, not a broken statement
    for (const m of [jaran, w.ownerA]) expect(await rawReceipt(m, rel, order.id, { sub: 100000, tax: 7000, total: 107000 }), m.email).toBe("no error");
    expect(await count("material_receipt", order.id)).toBe(0);
    expect((await entriesOf(order.id)).length).toBe(0);
  });

  it("c. the sum check: the route refuses a wrong total, and the database refuses it too; unknown amounts are never zero", async () => {
    const order = await orderOf(rel.projectId);
    const bad: Array<[string, Record<string, unknown>]> = [
      ["total is not subtotal plus tax", { total: "1070.01" }],
      ["subtotal 0", { subtotal: "0.00", total: "70.00" }],
      ["total 0", { subtotal: "0.00", tax: "0.00", total: "0.00" }],
      ["no subtotal", { subtotal: undefined }],
      ["no tax", { tax: undefined }],
      ["no total", { total: undefined }],
      ["a number, not text", { tax: 70 }],
      ["a negative tax", { tax: "-1.00", total: "999.00" }],
      ["a bad rebate", { rebate: "-1.00" }],
      ["a bad day", { occurredOn: "2026-13-40" }],
    ];
    for (const [why, over] of bad) {
      const r = await receipt(w.ownerA, order.id, over);
      expect(r.status, `${why} ${JSON.stringify(r.body)}`).toBe(400);
    }
    // a tax of $0.00 and no rebate are allowed (the first assertions of the chain below use them); a rebate of $0.00 is a known zero
    expect(await rawReceipt(w.ownerA, rel, order.id, { sub: 100000, tax: 7000, total: 107001 })).toMatch(/total_is_subtotal_plus_tax/);
    expect(await rawReceipt(w.ownerA, rel, order.id, { sub: 0, tax: 100, total: 100 })).toMatch(/subtotal_cents/);
    expect(await count("material_receipt", order.id)).toBe(0);
    expect((await entriesOf(order.id)).length).toBe(0);
  });

  it("d. a receipt after a typed committed entry corrects it; a second receipt corrects the first, so the latest counts; the General contractor and the Owner each", async () => {
    const order = await orderOf(rel.projectId);
    const typed = await post(w.ownerA, `/projects/${rel.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey: "materials", state: "committed", amount: "100.00", materialOrderId: order.id });
    expect(typed.status, JSON.stringify(typed.body)).toBe(201);
    expect(await counted(rel.projectId, order.id)).toEqual({ known: true, cents: "10000" });

    const r1 = await receipt(jaran, order.id, { rebate: "25.00" });
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    expect(r1.body.receipt).toMatchObject({ orderId: order.id, subtotal: "100000", tax: "7000", total: "107000", rebate: "2500", occurredOn: TODAY });
    expect(r1.body.corrects).toBe(typed.body.costEntry.id);
    expect(await counted(rel.projectId, order.id)).toEqual({ known: true, cents: "107000" }); // the typed $100.00 stops counting; nothing adds up
    expect(await counted(rel.projectId, order.id, jaran)).toEqual({ known: true, cents: "107000" });

    const r2 = await receipt(w.ownerA, order.id, { subtotal: "480.00", tax: "0.00", total: "480.00", rebate: "0.00" });
    expect(r2.status, JSON.stringify(r2.body)).toBe(201);
    expect(r2.body.receipt).toMatchObject({ tax: "0", rebate: "0" }); // a known zero, not unknown
    expect(r2.body.corrects).toBe(r1.body.costEntryId);
    expect(await counted(rel.projectId, order.id)).toEqual({ known: true, cents: "48000" }); // the latest, not the sum (the rebate never counts)

    const rows = await entriesOf(order.id);
    expect(rows.map((r) => [r.cents, r.corrects_id])).toEqual([["10000", null], ["107000", typed.body.costEntry.id], ["48000", r1.body.costEntryId]]);
    // a receipt row names the entry it wrote
    const saved = await w.pool.query("select total_cents::text as t, cost_entry_id from material_receipt where order_id = $1 order by created_at, id", [order.id]);
    expect(saved.rows.map((r) => [r.t, r.cost_entry_id])).toEqual([["107000", r1.body.costEntryId], ["48000", r2.body.costEntryId]]);
  });

  it("e. the answer carries the receipts, oldest first, to purchase.read only; Sales, the Project manager and Crew get no receipts key", async () => {
    const order = await orderOf(rel.projectId);
    for (const m of [jaran, w.ownerA]) {
      const o = await orderOf(rel.projectId, m);
      expect(o.receipts.map((r: { total: string }) => r.total), m.email).toEqual(["107000", "48000"]);
      expect(o.receipts[1]).toMatchObject({ subtotal: "48000", tax: "0", rebate: "0", jobDocumentId: null });
    }
    for (const m of [gabe, allen, w.crewA]) {
      const r = await mats(rel.projectId, m);
      expect([200, 403], m.email).toContain(r.status);
      if (r.status === 200) {
        expect(JSON.stringify(r.body), m.email).not.toMatch(/receipts|"rebate"|costEntryId/);
        expect(r.body.orders.length).toBeGreaterThan(0);
      }
    }
    expect(order.receipts).toHaveLength(2);
  });

  it("f. jobDirectCosts is unknown while a bought order has no cost entry and known (the receipt's total) after a receipt; the receipt with no typed entry writes the first committed entry", async () => {
    const order = await orderOf(rel2.projectId);
    const line = order.lines.find((l: { ordered: string | null }) => l.ordered !== null);
    expect((await ev(w.ownerA, line.id, "purchase", line.ordered)).status).toBe(201);
    const permit = await post(w.ownerA, `/projects/${rel2.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
    expect(permit.status, JSON.stringify(permit.body)).toBe(201);
    const direct = async (m: Member) => (await mats(rel2.projectId, m)).body.jobCosts.direct;
    expect((await direct(w.ownerA)).known, "bought, no cost entry").toBe(false);
    const k = key("rc-replay");
    const first = await receipt(jaran, order.id, { idempotencyKey: k, rebate: "10.00" });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.corrects).toBeNull();
    expect(await direct(w.ownerA)).toEqual({ known: true, cents: "107000" });
    expect(await direct(jaran)).toEqual({ known: true, cents: "107000" });
    // the same key replays 200 with the same receipt; another body on it is 409 key_reused; nothing more is written
    const again = await receipt(jaran, order.id, { idempotencyKey: k, rebate: "10.00" });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.receipt.id).toBe(first.body.receipt.id);
    const reused = await receipt(jaran, order.id, { idempotencyKey: k, rebate: "11.00" });
    expect(reused.status).toBe(409);
    expect(reused.body.error).toBe("key_reused");
    expect(await count("material_receipt", order.id)).toBe(1);
    expect((await entriesOf(order.id)).length).toBe(1);
  });

  it("g. a receipt leaves exactly one effective committed cost for the order, whatever lines typed entries used; jobDirectCosts counts it once", async () => {
    const order = await orderOf(rel3.projectId);
    const typed = async (lineKey: string, amount: string) => {
      const r = await post(w.ownerA, `/projects/${rel3.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey, state: "committed", amount, materialOrderId: order.id });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return r.body.costEntry.id as string;
    };
    const effective = async () =>
      (await w.pool.query(
        `select e.line_key, e.amount_cents::text as cents from cost_entry e where e.material_order_id = $1 and e.state = 'committed' and e.amount_cents is distinct from 0
            and not exists (select 1 from cost_entry n where n.corrects_id = e.id) order by e.created_at, e.created_xact, e.id`, [order.id])).rows as Array<{ line_key: string; cents: string }>;
    const line = order.lines.find((l: { ordered: string | null }) => l.ordered !== null);
    expect((await ev(w.ownerA, line.id, "purchase", line.ordered)).status).toBe(201);
    expect((await post(w.ownerA, `/projects/${rel3.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" })).status).toBe(201);
    const direct = async () => (await mats(rel3.projectId, w.ownerA)).body.jobCosts.direct;

    // a typed committed entry on another line (shingles) and a receipt: one figure, the receipt's total
    const shingles = await typed("shingles", "300.00");
    expect((await direct()).cents).toBe("30000");
    const r1 = await receipt(w.ownerA, order.id);
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    expect(r1.body.corrects).toBe(shingles);
    expect(await effective()).toEqual([{ line_key: "shingles", cents: "107000" }]);
    expect(await direct()).toEqual({ known: true, cents: "107000" });

    // two more typed committed entries (a hand-typed 'materials' addition and another line) and a second receipt: still one figure
    await typed("materials", "200.00");
    await typed("gutters", "50.00");
    expect((await effective()).length).toBe(3);
    expect(await direct()).toEqual({ known: true, cents: "132000" }); // the entries add up until a receipt replaces them
    const r2 = await receipt(w.ownerA, order.id, { subtotal: "480.00", tax: "0.00", total: "480.00" });
    expect(r2.status, JSON.stringify(r2.body)).toBe(201);
    expect(await effective()).toEqual([{ line_key: "gutters", cents: "48000" }]);
    expect(await direct()).toEqual({ known: true, cents: "48000" });
    // the entries it replaced are corrected by known $0 no-charge entries that say why
    const zeros = await w.pool.query("select line_key, no_charge_reason from cost_entry where material_order_id = $1 and amount_cents = 0 order by line_key", [order.id]);
    expect(zeros.rows).toEqual([
      { line_key: "materials", no_charge_reason: `replaced by the store receipt of ${TODAY}` },
      { line_key: "shingles", no_charge_reason: `replaced by the store receipt of ${TODAY}` },
    ]);
    // a replay writes nothing more
    const k2 = (await w.pool.query("select idempotency_key as k from material_receipt where id = $1", [r2.body.receipt.id])).rows[0].k;
    const again = await receipt(w.ownerA, order.id, { idempotencyKey: k2, subtotal: "480.00", tax: "0.00", total: "480.00" });
    expect(again.status).toBe(200);
    expect(await effective()).toEqual([{ line_key: "gutters", cents: "48000" }]);
  });

  it("g3. an estimate typed while the hold was on, an unknown committed cost, then a receipt on an order with no purchase: the receipt is the one cost, the order is known", async () => {
    const order = await orderOf(rel4.projectId);
    const typed = async (lineKey: string, state: string, over: Record<string, unknown>) => {
      const r = await post(w.ownerA, `/projects/${rel4.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey, state, materialOrderId: order.id, ...over });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    };
    expect((await post(w.ownerA, `/projects/${rel4.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" })).status).toBe(201);
    const direct = async () => (await mats(rel4.projectId, w.ownerA)).body.jobCosts.direct;
    const live = async () =>
      (await w.pool.query(
        `select e.state, e.line_key, e.amount_cents::text as cents, e.unknown_reason from cost_entry e where e.material_order_id = $1 and e.state in ('estimated', 'committed')
            and e.amount_cents is distinct from 0 and not exists (select 1 from cost_entry n where n.corrects_id = e.id) order by e.created_at, e.id`, [order.id])).rows;
    // an estimate is the only material state the hold allows; then the hold is released
    await typed("shingles", "estimated", { amount: "400.00" });
    await release(rel4);
    expect(await direct()).toEqual({ known: true, cents: "40000" });
    // an unknown committed cost makes the order's cost unknown
    await typed("dump", "committed", { unknownReason: "Synthetic: quote not in" });
    expect((await direct()).known).toBe(false);
    expect((await live()).map((r) => [r.state, r.line_key])).toEqual([["estimated", "shingles"], ["committed", "dump"]]);
    // no purchase event on this order: a receipt is still taken (the typed committed cost has never needed one)
    expect((await w.pool.query("select 1 from material_event e join material_order_line l on l.id = e.line_id where l.order_id = $1 and e.kind = 'purchase'", [order.id])).rowCount).toBe(0);
    const r = await receipt(w.ownerA, order.id);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await live()).toEqual([{ state: "committed", line_key: "dump", cents: "107000", unknown_reason: null }]); // estimate and unknown both replaced
    expect(await direct()).toEqual({ known: true, cents: "107000" }); // the receipt once, not estimate plus receipt
  });

  it("g4. the job's history names a receipt (Money) and a supplier's choice (Field) for the Owner, and a Money row never reaches the General contractor", async () => {
    const owner = await get(w.ownerA, `/projects/${rel.projectId}/history`);
    expect(owner.status).toBe(200);
    const rows = owner.body.history as Array<{ record: string; kind: string; whoId: string | null }>;
    expect(rows.some((x) => x.record === "Receipt" && x.kind === "Money")).toBe(true);
    expect(JSON.stringify(owner.body)).not.toMatch(/107000|48000|\$/);
    const gc = await get(jaran, `/projects/${rel.projectId}/history`);
    if (gc.status === 200) expect((gc.body.history as Array<{ kind: string }>).some((x) => x.kind === "Money")).toBe(false);
  });

  it("g2. the database refuses a receipt whose entry is not a committed material entry of the order for its total (receipt_entry_mismatch)", async () => {
    const order = await orderOf(rel.projectId);
    const other = await orderOf(rel2.projectId);
    const attempt = (entry: { project: string; order: string | null; state: string; kind: string; line: string; cents: number }, total: number) =>
      asMember(w, w.ownerA, (c) =>
        attemptWithMessage(c, async () => {
          const id = (await c.query<{ id: string }>(
            `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, material_order_id, kind, idempotency_key, request_sha256)
             values (app_company_id(), $1, $1, $2, $3, $4, $5, $6, $7, $8) returning id`,
            [entry.project, entry.line, entry.state, entry.cents, entry.order, entry.kind, key("raw-ce"), SHA],
          )).rows[0]!.id;
          await c.query(
            `insert into material_receipt (company_id, order_id, subtotal_cents, tax_cents, total_cents, occurred_on, cost_entry_id, idempotency_key, request_sha256)
             values (app_company_id(), $1, $2, 0, $2, (now() at time zone 'America/Chicago')::date, $3, $4, $5)`,
            [order.id, total, id, key("raw-rc"), SHA],
          );
        }),
      );
    const good = { project: rel.projectId, order: order.id as string | null, state: "committed", kind: "material", line: "shingles", cents: 5000 };
    expect(await attempt(good, 5000), "control: a committed material entry of the order on any line for its total").toBe("no error");
    expect(await attempt(good, 5001), "wrong total").toMatch(/receipt_entry_mismatch/);
    expect(await attempt({ ...good, project: rel2.projectId, order: other.id }, 5000), "another order").toMatch(/receipt_entry_mismatch/);
    expect(await attempt({ ...good, state: "invoiced" }, 5000), "wrong state").toMatch(/receipt_entry_mismatch/);
    expect(await attempt({ ...good, order: null, kind: "other" }, 5000), "no order, kind other").toMatch(/receipt_entry_mismatch/);
  });

  it("h. supplier invoices, credits and payments write no cost entry; a receipt's counted cost is untouched by them", async () => {
    const order = await orderOf(rel.projectId);
    const entriesBefore = (await entriesOf(order.id)).length;
    const allBefore = Number((await w.pool.query("select count(*)::int as n from cost_entry where project_id = $1", [rel.projectId])).rows[0].n);
    const sc = (m: Member, body: Record<string, unknown>) => post(m, `/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), occurredOn: TODAY, ...body });
    const inv = await sc(jaran, { kind: "supplier_invoice", amount: "900.00" });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    expect((await sc(jaran, { kind: "supplier_credit", amount: "50.00", invoiceId: inv.body.supplierCost.id })).status).toBe(201);
    expect((await sc(w.ownerA, { kind: "supplier_payment", amount: "850.00" })).status).toBe(201);
    expect((await entriesOf(order.id)).length).toBe(entriesBefore);
    expect(Number((await w.pool.query("select count(*)::int as n from cost_entry where project_id = $1", [rel.projectId])).rows[0].n)).toBe(allBefore);
    expect(await counted(rel.projectId, order.id)).toEqual({ known: true, cents: "48000" });
  });

  it("i. a receipt file must be a document of the order's own project; the document is kept on the receipt", async () => {
    const order = await orderOf(rel.projectId);
    const other = await fileDoc(rel2.projectId, "receipt");
    const wrong = await receipt(w.ownerA, order.id, { jobDocumentId: other, subtotal: "10.00", tax: "0.00", total: "10.00" });
    expect(wrong.status, JSON.stringify(wrong.body)).toBeGreaterThanOrEqual(400);
    expect(wrong.status).toBeLessThan(500);
    const mine = await fileDoc(rel.projectId, "receipt");
    const ok = await receipt(w.ownerA, order.id, { jobDocumentId: mine, subtotal: "480.00", tax: "0.00", total: "480.00" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.receipt.jobDocumentId).toBe(mine);
    expect(await counted(rel.projectId, order.id)).toEqual({ known: true, cents: "48000" }); // the latest receipt: still $480.00, one entry counts
  });

  it("j. the General contractor files no receipt, return or delivery photo; his `returned` event with an Owner-filed return photo is recorded", async () => {
    const order = await orderOf(rel.projectId);
    const line = order.lines.find((l: { ordered: string | null }) => l.ordered !== null);
    for (const kind of ["receipt", "return_photo", "delivery_photo"]) {
      const up = await w.send(jaran, "POST", `/api/projects/${rel.projectId}/job-documents`, Buffer.from(`%PDF-1.4\n% synthetic ${randomUUID()}\n%%EOF\n`, "latin1"), {
        "content-type": "application/pdf", "x-rooftec-idempotency-key": `a35be-${randomUUID()}`, "x-rooftec-kind": kind,
      });
      expect(up.status, `${kind} ${JSON.stringify(up.body)}`).toBe(403);
    }
    expect((await ev(jaran, line.id, "purchase", line.ordered)).status).toBe(201);
    const dl = await ev(jaran, line.id, "delivered", 1);
    expect(dl.status, JSON.stringify(dl.body)).toBe(201);
    const photo = await fileDoc(rel.projectId, "return_photo");
    const back = await ev(jaran, line.id, "returned", 1, { jobDocumentId: photo });
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    expect(back.body.event.jobDocumentId).toBe(photo);
  });
});
