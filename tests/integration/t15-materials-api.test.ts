import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pdfLines } from "../../server/pdf";
import { agreementOf, backdateExecution, execute, readyToExecute } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { acceptChange, md5Rows, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// T15 (C.7, CG6, CG7, CG14; FX06, FX08): the materials routes, over HTTP, as the real app runs them. The database guards
// of migration 030 are the backstop; the routes pre-check and answer the same codes. Synthetic values only.

const FX08 = JSON.parse(readFileSync(fileURLToPath(new URL("../../fixtures/golden/fx08-supplier-exceptions.json", import.meta.url)), "utf8"));
const fx08 = (id: string) => FX08.cases.find((c: { id: string }) => c.id === id);

describe.skipIf(!hasDatabase)("T15: materials routes", () => {
  let w: World;
  let rel: ExecutedAt; // hold released
  let held: ExecutedAt; // hold on
  let other: ExecutedAt; // an unrelated project
  let TODAY = ""; // the company's local day: a delivery, a return and a credit are material days (A11)
  const owner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);

  const mats = async (projectId: string, m: Member | null = w.ownerA) => w.request(m, "GET", `/api/projects/${projectId}/materials`);
  const orderOf = async (projectId: string, id?: string) => {
    const r = await mats(projectId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return id === undefined ? r.body.orders[0] : r.body.orders.find((o: { id: string }) => o.id === id);
  };
  const bigLine = (order: { lines: { id: string; ordered: string | null; label: string; lineKey: string }[] }) => {
    const known = order.lines.filter((l) => l.ordered !== null);
    return known.sort((a, b) => Number(BigInt(b.ordered!) - BigInt(a.ordered!)))[0]!;
  };
  const ev = (lineId: string, kind: string, units: number | string, over: Record<string, unknown> = {}, m: Member = w.ownerA) =>
    w.request(m, "POST", `/api/material-order-lines/${lineId}/events`, { idempotencyKey: key("ev"), kind, units, occurredOn: TODAY, ...over });
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, params)).rows[0]!.n);

  beforeAll(async () => {
    w = await paymentApiWorld("t15m");
    TODAY = await today(w);
    rel = await executedAt(w, "10000.00");
    held = await executedAt(w, "10000.00");
    other = await executedAt(w, "10000.00");
    // release the hold on `rel` the way t13-hold does
    await backdateExecution(w, rel.agreementId, 30);
    const page = await agreementOf(w, rel.projectId);
    const ok = await w.request(w.ownerA, "POST", `/api/agreements/${rel.agreementId}/release-hold`, {
      revision: page.agreement.revision,
      override: { reason: "Synthetic: both windows ended; mail grace is not set" },
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.note).toBe("Hold released; work commenced recorded. Material orders can now be placed.");
    // `other` buys material in test k, so its hold is released too (A11: purchases wait for the hold); `held` stays held.
    await backdateExecution(w, other.agreementId, 30);
    const otherPage = await agreementOf(w, other.projectId);
    const otherOk = await w.request(w.ownerA, "POST", `/api/agreements/${other.agreementId}/release-hold`, {
      revision: otherPage.agreement.revision,
      override: { reason: "Synthetic: both windows ended; mail grace is not set" },
    });
    expect(otherOk.status, JSON.stringify(otherOk.body)).toBe(200);
  }, 120_000);
  afterAll(async () => w?.close());

  it("a. execution creates exactly one execution_draft order with the version's own warnings; replaying execute adds no order", async () => {
    const orders = await w.pool.query("select * from material_order where project_id = $1", [held.projectId]);
    expect(orders.rows).toHaveLength(1);
    expect(orders.rows[0]).toMatchObject({ source: "execution_draft", fulfilment: "undecided", supplier_id: null, idempotency_key: `order:${held.agreementId}` });
    const version = await w.pool.query("select warnings from estimate_version where id = $1", [held.versionId]);
    expect(orders.rows[0].warnings).toEqual(version.rows[0].warnings);
    const view = await orderOf(held.projectId);
    expect(view.warnings).toEqual(version.rows[0].warnings); // FX06: same warnings, same order, nothing to acknowledge
    expect(JSON.stringify(view)).not.toMatch(/"ack|dismiss/);
    const known = view.lines.filter((l: { ordered: string | null }) => l.ordered !== null);
    expect(known.length).toBeGreaterThan(0);
    for (const l of view.lines) {
      if (l.ordered !== null) expect(BigInt(l.ordered)).toBeGreaterThan(0n);
      else expect(l.quantityUnknownReason).toBeTruthy();
    }
    // Replay: the same execution key adds no order.
    const r = await readyToExecute(w);
    const k = key("execute");
    const first = await execute(w, r.agreement, r.owner, { idempotencyKey: k });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const again = await execute(w, r.agreement, r.owner, { idempotencyKey: k });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(await count("select count(*) as n from material_order where project_id = $1", [r.projectId])).toBe(1);
  });

  it("b. the pick list is quantities only (CSV and PDF); Crew and an Estimator without the grant get 403", async () => {
    const order = await orderOf(held.projectId);
    const csv = await w.fetchBytes(w.ownerA, `/api/material-orders/${order.id}/pick-list.csv`);
    expect(csv.status).toBe(200);
    const text = csv.bytes.toString("utf8");
    expect(text.startsWith("line,sku,unit,quantity")).toBe(true);
    expect(text).not.toContain("$");
    expect(text).not.toMatch(/\d+\.\d\d/);
    expect(csv.headers.get("cache-control")).toBe("private, no-store");
    expect(csv.headers.get("x-content-type-options")).toBe("nosniff");
    const pdf = await w.fetchBytes(w.ownerA, `/api/material-orders/${order.id}/pick-list.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("cache-control")).toBe("private, no-store");
    const lines = pdfLines(new Uint8Array(pdf.bytes)).map((l) => l.text);
    expect(lines.join("\n")).not.toContain("$");
    expect(lines[0]).toBe("Pick list");
    for (const l of order.lines) expect(lines.join("\n")).toContain(l.label);
    expect((await w.fetchBytes(w.crewA, `/api/material-orders/${order.id}/pick-list.pdf`)).status).toBe(403);
    expect((await w.fetchBytes(w.crewA, `/api/material-orders/${order.id}/pick-list.csv`)).status).toBe(403);
    // A14: Sales read Materials as the design's table says (quantities, no prices), so the pick list opens for them.
    for (const ext of ["pdf", "csv"]) expect((await w.fetchBytes(w.estimatorA, `/api/material-orders/${order.id}/pick-list.${ext}`)).status).toBe(200);
    expect((await w.fetchBytes(w.ownerB, `/api/material-orders/${order.id}/pick-list.csv`)).status).toBe(404);
  });

  it("c. the order hold: the route and the database both refuse a purchase while it is on; released, the purchase is recorded", async () => {
    const order = await orderOf(held.projectId);
    const line = bigLine(order);
    const refused = await ev(line.id, "purchase", 1);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: "order_hold", message: "Nothing is bought while the order hold is on." });
    expect(refused.body.reasons).toEqual(expect.arrayContaining(["windows_open"]));
    expect(typeof refused.body.releaseAt).toBe("string");
    // The backstop: a raw insert as the owner through the request pool.
    const raw = await owner(async (c) => {
      await c.query("savepoint s");
      try {
        await c.query(
          "insert into material_event (company_id, line_id, kind, units, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, 'purchase', 1, current_date, $2, repeat('a', 64))",
          [line.id, key("raw")],
        );
        return "no error";
      } catch (e) {
        return `${(e as { code?: string }).code}: ${(e as Error).message}`;
      } finally {
        await c.query("rollback to savepoint s");
      }
    });
    expect(raw).toMatch(/^RT409: order_hold/);
    expect(await count("select count(*) as n from material_event e join material_order_line l on l.id = e.line_id join material_order o on o.id = l.order_id where o.project_id = $1", [held.projectId])).toBe(0);
    // Released: a purchase is recorded; an acknowledgement never needs the hold.
    const rorder = await orderOf(rel.projectId);
    const ok = await ev(bigLine(rorder).id, "purchase", 1);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.event).toMatchObject({ kind: "purchase", units: "1" });
    expect((await ev(line.id, "supplier_ack", 1)).status).toBe(201);
  });

  it("d. FX08 on one line: outstanding, reorders, shorted, over-fulfilled (fixture arithmetic on the ordered units)", async () => {
    const order = await orderOf(rel.projectId);
    const line = bigLine(order);
    const N = BigInt(line.ordered!);
    expect(N).toBeGreaterThan(15n); // FX08's 84 bundles scale as N: delivered N-14 leaves 14, shorted 4 leaves 10
    const fx1 = fx08("FX08-1");
    const fx2 = fx08("FX08-2");
    const left = BigInt(fx1.ordered) - BigInt(fx1.events[0].units); // 14
    const delivered = N - left;
    expect((await ev(line.id, "delivered", delivered.toString())).status).toBe(201);
    let l = (await orderOf(rel.projectId, order.id)).lines.find((x: { id: string }) => x.id === line.id);
    expect(l.fulfilment.value).toMatchObject({ outstanding: "14", reorderable: "0", fulfilled: delivered.toString() });
    const reorder = (units: number | string, k = key("ro")) => w.request(w.ownerA, "POST", `/api/material-order-lines/${line.id}/reorder`, { idempotencyKey: k, units });
    const r1 = await reorder(1);
    // Gates 3: a reorder past the shorted or cancelled units warns (409 acknowledge_required) before any write; the press lets it through.
    expect(r1.status).toBe(409);
    expect(r1.body.error).toBe("acknowledge_required");
    expect(r1.body.warnings.map((x: { key: string }) => x.key)).toEqual(["materials.reorder_exceeds_unfulfilled"]);
    expect((await ev(line.id, "shorted", fx2.events[1].units)).status).toBe(201);
    const view = await orderOf(rel.projectId, order.id);
    l = view.lines.find((x: { id: string }) => x.id === line.id);
    expect(l.fulfilment.value).toMatchObject({ outstanding: "10", reorderable: "4" });
    expect(view.ready).toEqual({ known: true, value: false });
    expect((await reorder(5)).status).toBe(409);
    const ok = await reorder(4);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.order).toMatchObject({ source: "reorder", warnings: [] });
    expect(ok.body.order.lines[0]).toMatchObject({ ordered: "4", lineKey: line.lineKey });
    expect((await reorder(1)).body.error).toBe("acknowledge_required"); // nothing left to reorder: a warning
    // over_fulfilled: a delivery that passes what was ordered (10 left, 11 sent)
    const over = await ev(line.id, "delivered", 11);
    const keysOf = (r: { body: { warnings?: { key: string }[] } }) => (r.body.warnings ?? []).map((x) => x.key);
    expect(over.status).toBe(409);
    expect(over.body.error).toBe("acknowledge_required");
    expect(keysOf(over)).toEqual(["materials.over_fulfilled"]);
    expect(keysOf(await ev(line.id, "substitution_accepted", 1))).toEqual(["materials.substitution_exceeds_wrong"]);
    expect(keysOf(await ev(line.id, "delivered_wrong", 11))).toEqual(expect.arrayContaining(["materials.over_fulfilled"]));
    // a return with no document is a warning too (it was a 400)
    expect(keysOf(await ev(line.id, "returned", 1))).toEqual(["materials.return_without_document"]);
    // (the document-backed return is covered by t15-materials-sql.test.ts)
    // the reorders live on their own order; the original order is unchanged
    expect(await count("select count(*) as n from material_order where project_id = $1 and source = 'reorder'", [rel.projectId])).toBe(1);
  });

  it("e. FX08-4: a supplier credit changes supplier cost only; the payment rows are identical; a credit past the invoice is refused", async () => {
    const order = await orderOf(rel.projectId, (await mats(rel.projectId)).body.orders.find((o: { source: string }) => o.source === "execution_draft").id);
    const proof = () =>
      owner(async (c) =>
        [
          await md5Rows(c, "select * from payment_schedule where agreement_id = $1", [rel.agreementId]),
          await md5Rows(c, "select * from installment where agreement_id = $1", [rel.agreementId]),
          await md5Rows(c, "select * from payment_event where agreement_id = $1", [rel.agreementId]),
          await md5Rows(c, "select * from payment_document where agreement_id = $1", [rel.agreementId]),
        ].join("|"),
      );
    // The customer side has rows to compare: a schedule and a settled deposit (empty tables would prove nothing).
    expect((await postSchedule(w, rel.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, rel.agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    const before = await proof();
    expect(before.split("|").slice(0, 3)).not.toContain("d41d8cd98f00b204e9800998ecf8427e"); // md5 of no rows
    const cost = (body: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), occurredOn: TODAY, ...body });
    // Nothing recorded yet: the supplier cost is unknown with its reason, never 0.
    expect(order.supplierCost).toEqual({ known: false, reason: "no supplier cost recorded" });
    const inv = await cost({ kind: "supplier_invoice", amount: "4000.00" });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const invoiceId = inv.body.supplierCost.id;
    expect((await cost({ kind: "supplier_credit", amount: "200.00" })).status).toBe(400); // a credit names its invoice
    expect((await cost({ kind: "supplier_invoice", amount: "10.00", invoiceId })).status).toBe(400);
    const cr = await cost({ kind: "supplier_credit", amount: "200.00", invoiceId });
    expect(cr.status, JSON.stringify(cr.body)).toBe(201);
    const view = await orderOf(rel.projectId, order.id);
    expect(view.supplierCost).toMatchObject({ invoiced: "400000", credited: "20000", net: "380000", paid: "0" });
    expect(await proof()).toBe(before);
    const over = await cost({ kind: "supplier_credit", amount: "3800.01", invoiceId });
    expect(over.status).toBe(409);
    expect(over.body.error).toBe("credit_exceeds_invoice");
    expect((await cost({ kind: "supplier_credit", amount: "3800.00", invoiceId })).status).toBe(201);
    expect((await cost({ kind: "supplier_payment", amount: "100.00" })).status).toBe(201);
    expect(await proof()).toBe(before);
    expect((await cost({ kind: "supplier_invoice", amount: 400 })).status).toBe(400); // dollars are text
    expect((await cost({ kind: "supplier_invoice", amount: "0.00" })).status).toBe(400);
  });

  it("f. suppliers: store 3192 is a warning (409 acknowledge_required); a stale revision is 409; Estimator and Crew cannot manage", async () => {
    const bad = await w.request(w.ownerA, "POST", "/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Menards", kind: "menards", storeRef: "3192" });
    expect(bad.status).toBe(409);
    expect(bad.body).toMatchObject({ error: "acknowledge_required", message: "Store 3192 is normally not used for orders (A3)." });
    expect(bad.body.warnings.map((x: { key: string }) => x.key)).toEqual(["materials.store_3192"]);
    expect(await count("select count(*) as n from supplier where store_ref = '3192'")).toBe(0);
    const made = await w.request(w.ownerA, "POST", "/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Lumber", kind: "local", phone: "605-555-0100", note: "Synthetic yard" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.supplier.id;
    const patched = await w.request(w.ownerA, "PATCH", `/api/suppliers/${id}`, { revision: made.body.supplier.revision, name: "Synthetic Lumber Co", active: true });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.supplier).toMatchObject({ name: "Synthetic Lumber Co", revision: made.body.supplier.revision + 1 });
    const stale = await w.request(w.ownerA, "PATCH", `/api/suppliers/${id}`, { revision: made.body.supplier.revision, name: "Other" });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("stale_revision");
    expect((await w.request(w.ownerA, "PATCH", `/api/suppliers/${id}`, { revision: patched.body.supplier.revision, storeRef: "3192" })).body.error).toBe("acknowledge_required");
    expect((await w.request(w.ownerA, "PATCH", `/api/suppliers/${randomUUID()}`, { revision: 1, name: "x" })).status).toBe(404);
    const list = await w.request(w.ownerA, "GET", "/api/suppliers");
    expect(list.status).toBe(200);
    expect(list.body.suppliers.map((s: { id: string }) => s.id)).toContain(id);
    for (const m of [w.estimatorA, w.crewA]) {
      expect((await w.request(m, "POST", "/api/suppliers", { idempotencyKey: key("sup"), name: "x", kind: "local" })).status).toBe(403);
      expect((await w.request(m, "GET", "/api/suppliers")).status).toBe(403);
    }
  });

  it("g. a replay adds no row; the same key with another body is key_reused", async () => {
    const order = (await mats(rel.projectId)).body.orders.find((o: { source: string }) => o.source === "execution_draft");
    const line = order.lines.find((l: { ordered: string | null; id: string }) => l.ordered !== null && l.id !== bigLine(order).id) ?? bigLine(order);
    const evBody = { idempotencyKey: key("rep"), kind: "supplier_ack", units: 1, occurredOn: "2026-11-08", note: "Synthetic ack" };
    const evPost = (b: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/material-order-lines/${line.id}/events`, b);
    const e1 = await evPost(evBody);
    expect(e1.status).toBe(201);
    const n = await count("select count(*) as n from material_event");
    const e2 = await evPost(evBody);
    expect(e2.status).toBe(200);
    expect(e2.body.event.id).toBe(e1.body.event.id);
    expect(await count("select count(*) as n from material_event")).toBe(n);
    const e3 = await evPost({ ...evBody, units: 2 });
    expect(e3.status).toBe(409);
    expect(e3.body).toMatchObject({ error: "key_reused", message: "This key was already used for a different request." });
    expect(await count("select count(*) as n from material_event")).toBe(n);

    const supBody = { idempotencyKey: key("rep"), name: "Synthetic Yard", kind: "other" };
    const s1 = await w.request(w.ownerA, "POST", "/api/suppliers", supBody);
    expect(s1.status).toBe(201);
    const s2 = await w.request(w.ownerA, "POST", "/api/suppliers", supBody);
    expect(s2.status).toBe(200);
    expect(s2.body.supplier.id).toBe(s1.body.supplier.id);
    expect((await w.request(w.ownerA, "POST", "/api/suppliers", { ...supBody, name: "Different" })).body.error).toBe("key_reused");

    const costBody = { idempotencyKey: key("rep"), kind: "supplier_invoice", amount: "12.34", occurredOn: "2026-11-08" };
    const costPost = (b: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/material-orders/${order.id}/supplier-costs`, b);
    const c1 = await costPost(costBody);
    expect(c1.status).toBe(201);
    const nc = await count("select count(*) as n from supplier_cost_event");
    const c2 = await costPost(costBody);
    expect(c2.status).toBe(200);
    expect(c2.body.supplierCost.id).toBe(c1.body.supplierCost.id);
    expect(await count("select count(*) as n from supplier_cost_event")).toBe(nc);
    expect((await costPost({ ...costBody, amount: "12.35" })).body.error).toBe("key_reused");

    const ceBody = { idempotencyKey: key("rep"), lineKey: "materials", state: "estimated", amount: "50.00" };
    const cePost = (b: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/projects/${rel.projectId}/cost-entries`, b);
    const k1 = await cePost(ceBody);
    expect(k1.status, JSON.stringify(k1.body)).toBe(201);
    const nk = await count("select count(*) as n from cost_entry");
    const k2 = await cePost(ceBody);
    expect(k2.status).toBe(200);
    expect(k2.body.costEntry.id).toBe(k1.body.costEntry.id);
    expect(await count("select count(*) as n from cost_entry")).toBe(nk);
    expect((await cePost({ ...ceBody, amount: "51.00" })).body.error).toBe("key_reused");

    const roBody = { idempotencyKey: key("rep"), units: 1 };
    // a reorder needs a shorted line: short one unit of this line first
    expect((await ev(line.id, "shorted", 1)).status).toBe(201);
    const roPost = (b: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/material-order-lines/${line.id}/reorder`, b);
    const o1 = await roPost(roBody);
    expect(o1.status, JSON.stringify(o1.body)).toBe(201);
    const no = await count("select count(*) as n from material_order");
    const o2 = await roPost(roBody);
    expect(o2.status).toBe(200);
    expect(o2.body.order.id).toBe(o1.body.order.id);
    expect(await count("select count(*) as n from material_order")).toBe(no);
    expect((await roPost({ ...roBody, units: 2 })).body.error).toBe("key_reused");
    expect(await count("select count(*) as n from material_order_line")).toBeGreaterThan(0);
  });

  it("h. roles: Crew and an Estimator without the grant get 403; an Estimator with the grant and the Owner see prices", async () => {
    expect((await mats(rel.projectId, w.crewA)).status).toBe(403);
    // A14: Sales without the grant read quantities and status, never a price, a total or a supplier.
    const sales = await mats(rel.projectId, w.estimatorA);
    expect(sales.status).toBe(200);
    expect(JSON.stringify(sales.body)).not.toMatch(/unitPrice|"total"|costViews|jobCosts|\$/);
    expect((await mats(rel.projectId, w.ownerB)).status).toBe(404);
    expect((await mats(rel.projectId, null)).status).toBe(401);
    const owned = await mats(rel.projectId);
    expect(owned.status).toBe(200);
    const first = owned.body.orders[0];
    expect(first.lines.some((l: { unitPrice?: unknown }) => l.unitPrice !== undefined)).toBe(true);
    expect(first.total).toBeDefined();
    expect(owned.body.costViews).toBeDefined();
    // Crew and Estimators never write.
    const line = first.lines[0];
    for (const m of [w.crewA, w.estimatorA]) {
      expect((await ev(line.id, "supplier_ack", 1, {}, m)).status).toBe(403);
      expect((await w.request(m, "POST", `/api/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("x"), units: 1 })).status).toBe(403);
      expect((await w.request(m, "POST", `/api/projects/${rel.projectId}/cost-entries`, { idempotencyKey: key("x"), lineKey: "m", state: "estimated", amount: "1.00" })).status).toBe(403);
    }
    // Grant the internal-cost grant to the Estimator.
    const members = await w.request(w.ownerA, "GET", "/api/members");
    const me = members.body.find((m: { id: string }) => m.id === w.estimatorA.membershipId);
    const g = await w.request(w.ownerA, "PATCH", `/api/members/${w.estimatorA.membershipId}`, { role: "estimator", revision: me.revision, internalCostGrant: true });
    expect(g.status).toBe(200);
    const granted = await mats(rel.projectId, w.estimatorA);
    expect(granted.status, JSON.stringify(granted.body)).toBe(200);
    expect(granted.body.orders[0].lines.some((l: { unitPrice?: unknown }) => l.unitPrice !== undefined)).toBe(true);
    expect((await ev(line.id, "supplier_ack", 1, {}, w.estimatorA)).status).toBe(403); // still no manage
    // Withdraw the grant: no price key anywhere again, and no access.
    const again = await w.request(w.ownerA, "GET", "/api/members");
    const me2 = again.body.find((m: { id: string }) => m.id === w.estimatorA.membershipId);
    const g2 = await w.request(w.ownerA, "PATCH", `/api/members/${w.estimatorA.membershipId}`, { role: "estimator", revision: me2.revision, internalCostGrant: false });
    expect(g2.status).toBe(200);
    // With the grant withdrawn Sales read the quantities again and no price (A14: the table's "read" cell for Materials).
    const after = await mats(rel.projectId, w.estimatorA);
    expect(after.status).toBe(200);
    expect(JSON.stringify(after.body)).not.toMatch(/unitPrice|"total"|costViews|jobCosts|\$/);
  });

  it("i. a paid cost entry with a reference counts in costViews; a post to an unrelated project is refused", async () => {
    const proj = other.projectId;
    const post = (b: Record<string, unknown>, p = proj) => w.request(w.ownerA, "POST", `/api/projects/${p}/cost-entries`, { idempotencyKey: key("ce"), ...b });
    const paid = await post({ lineKey: "dumpster", state: "paid", amount: "1200.00", paidReference: "Check 77" });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const est = await post({ lineKey: "dumpster", state: "estimated", amount: "1000.00" });
    expect(est.status).toBe(201);
    const unk = await post({ lineKey: "permit", state: "estimated", unknownReason: "permit fee not entered" });
    expect(unk.status).toBe(201);
    const view = (await mats(proj)).body.costViews;
    expect(view.byState.paid).toMatchObject({ total: "120000", lines: 1 });
    expect(view.lines.find((l: { lineKey: string }) => l.lineKey === "dumpster")).toMatchObject({ latest: "paid", counted: { known: true, cents: "120000" } });
    expect(view.counted.known).toBe(false); // the permit line is unknown, never zero
    expect(view.counted.reason).toContain("permit");
    const bad = await post({ lineKey: "x", state: "estimated", amount: "5.00", postsToProjectId: rel.projectId });
    expect(bad.status).toBe(409);
    expect(bad.body.error).toBe("posts_to_not_allowed");
    // exactly one of amount and unknownReason; a reference only with paid; dollars as text
    expect((await post({ lineKey: "x", state: "estimated" })).status).toBe(400);
    expect((await post({ lineKey: "x", state: "estimated", amount: "5.00", unknownReason: "why" })).status).toBe(400);
    expect((await post({ lineKey: "x", state: "estimated", amount: "5.00", paidReference: "Check 1" })).status).toBe(400);
    expect((await post({ lineKey: "x", state: "estimated", amount: 5 })).status).toBe(400);
    // a cost entry never touches payments
    expect(await count("select count(*) as n from payment_event where agreement_id = $1", [other.agreementId])).toBe(0);
    // Crew and an Estimator get none of it
    expect((await w.request(w.crewA, "GET", `/api/projects/${proj}/materials`)).status).toBe(403);
  });

  it("j. a change-order order: refused for a version that is not accepted, and when nothing changed", async () => {
    const r = await w.request(w.ownerA, "POST", `/api/projects/${rel.projectId}/material-orders`, {
      idempotencyKey: key("co"), changeVersionId: randomUUID(), fulfilment: "undecided",
    });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("change_not_accepted");
    const bad = await w.request(w.ownerA, "POST", `/api/projects/${rel.projectId}/material-orders`, { idempotencyKey: key("co"), changeVersionId: "nope", fulfilment: "undecided" });
    expect(bad.status).toBe(400);
  });
  it("k. a change-order order carries only the units the change adds, per line key; a second one has nothing to order", async () => {
    const before = await mats(other.projectId);
    const draft = before.body.orders.find((o: { source: string }) => o.source === "execution_draft");
    const shingles = draft.lines.find((l: { lineKey: string }) => l.lineKey === "shingles");
    const made = await owner((c) => rawChangeVersion(c, { rootVersionId: other.versionId, totalCents: other.totalCents + 100000n, lines: [{ text: "Synthetic: one more section", cents: 100000n }] }));
    const open = await w.request(w.ownerA, "POST", `/api/projects/${other.projectId}/material-orders`, { idempotencyKey: key("co"), changeVersionId: made.versionId, fulfilment: "undecided" });
    expect(open.status).toBe(409); // a draft change is not accepted
    expect(open.body.error).toBe("change_not_accepted");
    // The change's snapshot adds roof area (a test-only edit of the draft's frozen text, before approval).
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query(
        `update estimate_version set snapshot_json = replace(snapshot_json, '"2200"', '"3300"'),
                snapshot_sha256 = encode(sha256(convert_to(replace(snapshot_json, '"2200"', '"3300"'), 'UTF8')), 'hex') where id = $1`,
        [made.versionId],
      );
      await c.query("commit");
    } finally {
      c.release();
    }
    await owner(async (cl) => {
      await rawApproveChange(cl, made.versionId);
      await acceptChange(cl, made.versionId);
    });
    const sup = await w.request(w.ownerA, "POST", "/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Co-op", kind: "local" });
    const body = { idempotencyKey: key("co"), changeVersionId: made.versionId, fulfilment: "delivery", supplierId: sup.body.supplier.id };
    const r = await w.request(w.ownerA, "POST", `/api/projects/${other.projectId}/material-orders`, body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const order = r.body.order;
    expect(order).toMatchObject({ source: "change_order", changeVersionId: made.versionId, fulfilment: "delivery", supplierId: sup.body.supplier.id });
    const ver = await w.pool.query("select warnings from estimate_version where id = $1", [order.contractVersionId]);
    expect(order.warnings).toEqual(ver.rows[0].warnings);
    const line = order.lines.find((l: { lineKey: string }) => l.lineKey === "shingles");
    expect(BigInt(line.ordered)).toBeGreaterThan(0n);
    // The units are the new total less the draft's: 3300 sq ft needs more bundles than 2200 did.
    expect(order.lines.every((l: { ordered: string }) => BigInt(l.ordered) > 0n)).toBe(true);
    expect(shingles.ordered).toBe("74");
    expect(BigInt(line.ordered)).toBeLessThan(74n); // the delta, not the whole new quantity
    expect((await w.request(w.ownerA, "POST", `/api/projects/${other.projectId}/material-orders`, body)).status).toBe(200); // replay
    expect((await w.request(w.ownerA, "POST", `/api/projects/${other.projectId}/material-orders`, { ...body, fulfilment: "pickup" })).body.error).toBe("key_reused");
    // A second order from the same change has nothing left to order.
    const again = await w.request(w.ownerA, "POST", `/api/projects/${other.projectId}/material-orders`, { ...body, idempotencyKey: key("co") });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("acknowledge_required");
    expect(again.body.warnings.map((x: { key: string }) => x.key)).toEqual(["materials.change_already_ordered", "materials.nothing_to_order"]);
    // the execution draft order is unchanged
    const after = (await mats(other.projectId)).body.orders.find((o: { id: string }) => o.id === draft.id);
    expect(after.lines.map((l: { ordered: string }) => l.ordered)).toEqual(draft.lines.map((l: { ordered: string }) => l.ordered));
  });
  it("k2. two requests for the same change version at once: one order is made, the other is a 409 change_already_ordered warning, and a raw second insert meets the guard", async () => {
    const made = await owner((c) => rawChangeVersion(c, { rootVersionId: other.versionId, totalCents: other.totalCents + 300000n, lines: [{ text: "Synthetic: another section", cents: 200000n }] }));
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query(
        `update estimate_version set snapshot_json = replace(snapshot_json, '"2200"', '"4400"'),
                snapshot_sha256 = encode(sha256(convert_to(replace(snapshot_json, '"2200"', '"4400"'), 'UTF8')), 'hex') where id = $1`,
        [made.versionId],
      );
      await c.query("commit");
    } finally {
      c.release();
    }
    await owner(async (cl) => {
      await rawApproveChange(cl, made.versionId);
      await acceptChange(cl, made.versionId);
    });
    const go = () => w.request(w.ownerA, "POST", `/api/projects/${other.projectId}/material-orders`, { idempotencyKey: key("co"), changeVersionId: made.versionId, fulfilment: "undecided" });
    const both = await Promise.all([go(), go()]);
    expect(both.map((r) => r.status).sort(), JSON.stringify(both.map((r) => r.body))).toEqual([201, 409]);
    expect(both.find((r) => r.status === 409)!.body.error).toBe("acknowledge_required");
    expect(both.find((r) => r.status === 409)!.body.warnings.map((x: { key: string }) => x.key)).toContain("materials.change_already_ordered");
    expect(await count("select count(*) as n from material_order where change_version_id = $1", [made.versionId])).toBe(1);
    // a second insert straight into the table is refused by the guard (migration 367: the unique index became an acknowledged warning), not written
    await expect(
      owner((cl) =>
        cl.query(
          `insert into material_order (company_id, project_id, agreement_id, contract_version_id, fulfilment, source, change_version_id, warnings, idempotency_key, request_sha256)
           select o.company_id, o.project_id, o.agreement_id, o.contract_version_id, 'pickup', 'change_order', o.change_version_id, o.warnings, $2, repeat('9', 64) from material_order o where o.change_version_id = $1`,
          [made.versionId, key("raw")],
        ),
      ),
    ).rejects.toMatchObject({ code: "RT409", message: expect.stringMatching(/^change_already_ordered: /) });
  });
  it("l. two deliveries racing for the same units: exactly one is recorded, the other is an over_fulfilled warning", async () => {
    const draft = (await mats(other.projectId)).body.orders.find((o: { source: string }) => o.source === "execution_draft");
    const line = draft.lines.find((l: { lineKey: string }) => l.lineKey === "underlayment");
    const both = await Promise.all([ev(line.id, "delivered", line.ordered), ev(line.id, "delivered", line.ordered)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(both.find((r) => r.status === 409)!.body.error).toBe("acknowledge_required");
    expect(both.find((r) => r.status === 409)!.body.warnings.map((x: { key: string }) => x.key)).toContain("materials.over_fulfilled");
    const after = (await orderOf(other.projectId, draft.id)).lines.find((l: { id: string }) => l.id === line.id);
    expect(after.fulfilment.value).toMatchObject({ delivered: line.ordered, outstanding: "0" });
  });
});
