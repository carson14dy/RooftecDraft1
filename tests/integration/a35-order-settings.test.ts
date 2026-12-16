import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, agreementOf, backdateExecution } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt, paymentApiWorld, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// A35 (migration 121): the supplier and pick-up or delivery of a material order, chosen after the order exists. Every value is synthetic.

const SHA = "0".repeat(64);

describe.skipIf(!hasDatabase)("A35: order settings (supplier, pick-up or delivery)", () => {
  let w: World;
  let jaran: Member;
  let gabe: Member;
  let allen: Member;
  let held: ExecutedAt; // hold on
  let relA: ExecutedAt; // hold released: Place order with a choice, deliveries
  let relB: ExecutedAt; // hold released: pick-up, reorder, supplier invoice
  let relC: ExecutedAt; // hold released: the General contractor's and the Owner's delivery
  let relD: ExecutedAt; // hold released: a settings change racing a delivery
  let relE: ExecutedAt; // hold released: a replayed Place order
  let relF: ExecutedAt; // hold released: a back-dated delivery, then a complete order
  let gone: ExecutedAt; // cancelled
  let TODAY = "";
  let supA = "";
  let supB = "";
  const get = (m: Member | null, path: string) => w.request(m, "GET", `/api${path}`);
  const post = (m: Member | null, path: string, body: unknown = {}) => w.request(m, "POST", `/api${path}`, body);
  const mats = (projectId: string, m: Member | null = jaran) => get(m, `/projects/${projectId}/materials`);
  const draftOrder = async (projectId: string) => (await mats(projectId)).body.orders.find((o: { source: string }) => o.source === "execution_draft");
  const setting = (m: Member, orderId: string, body: Record<string, unknown>) => post(m, `/material-orders/${orderId}/settings`, { idempotencyKey: key("set"), ...body });
  const ev = (m: Member, lineId: string, kind: string, units: number, over: Record<string, unknown> = {}) =>
    post(m, `/material-order-lines/${lineId}/events`, { idempotencyKey: key("ev"), kind, units, occurredOn: TODAY, ...over });
  const known = (o: { lines: { id: string; ordered: string | null }[] }) =>
    o.lines.filter((l) => l.ordered !== null).sort((a, b) => Number(BigInt(b.ordered!) - BigInt(a.ordered!))); // the biggest first
  const rows = async (orderId: string) => (await w.pool.query("select id, supplier_id, fulfilment, seq from material_order_setting where order_id = $1 order by seq", [orderId])).rows;
  const days = async (e: ExecutedAt) => Number((await w.pool.query("select count(*) as n from material_day where agreement_id = $1 and kind = 'delivery'", [e.agreementId])).rows[0].n);
  const settingSql = `insert into material_order_setting (company_id, order_id, supplier_id, fulfilment, idempotency_key, request_sha256)
    values (app_company_id(), $1, $2, $3, $4, '${SHA}')`;
  const orderSql = (fulfilment: string) =>
    `insert into material_order (company_id, project_id, agreement_id, contract_version_id, fulfilment, source, warnings, idempotency_key, request_sha256)
     select app_company_id(), a.project_id, a.id, agreement_contract_version(a.company_id, a.id), '${fulfilment}', 'reorder', '[]'::jsonb, $2, '${SHA}' from agreement a where a.id = $1`;
  const release = async (e: ExecutedAt) => {
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, e.projectId);
    const ok = await post(w.ownerA, `/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  };
  const supplier = async (name: string) => {
    const r = await post(w.ownerA, "/suppliers", { idempotencyKey: key("sup"), name, kind: "local" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.supplier.id as string;
  };
  /** A raw reorder-source order made as 'pickup' or 'delivery' (the order is made with its fulfilment), read back by key. */
  const rawOrder = async (e: ExecutedAt, fulfilment: string) => {
    const k = key("raw");
    await asMember(w, w.ownerA, (c) => c.query(orderSql(fulfilment), [e.agreementId, k]));
    return (await w.pool.query("select id from material_order where idempotency_key = $1", [k])).rows[0].id as string;
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a35set");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    TODAY = await today(w);
    held = await executedAt(w, "10000.00");
    relA = await executedAt(w, "10000.00");
    relB = await executedAt(w, "10000.00");
    relC = await executedAt(w, "10000.00");
    relD = await executedAt(w, "10000.00");
    relE = await executedAt(w, "10000.00");
    relF = await executedAt(w, "10000.00");
    gone = await executedAt(w, "10000.00");
    await release(relA);
    await release(relB);
    await release(relC);
    await release(relD);
    await release(relE);
    await release(relF);
    supA = await supplier("Synthetic Supply A");
    supB = await supplier("Synthetic Supply B");
  }, 300_000);
  afterAll(async () => w?.close());

  it("a. the Owner and Jaran write settings while the hold is on; a purchase is still refused; the readers agree", async () => {
    const order = await draftOrder(held.projectId);
    expect(order.effectiveFulfilment).toBe("undecided");
    expect(order.settingId).toBeNull();
    const r1 = await setting(w.ownerA, order.id, { supplierId: supA, expectedSettingId: null });
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    expect(r1.body.order.effectiveSupplierId).toBe(supA);
    expect(r1.body.order.effectiveSupplier.name).toBe("Synthetic Supply A");
    expect(r1.body.order.effectiveFulfilment).toBe("undecided");
    const r2 = await setting(jaran, order.id, { fulfilment: "delivery", expectedSettingId: r1.body.order.settingId });
    expect(r2.status, JSON.stringify(r2.body)).toBe(201);
    const got = await draftOrder(held.projectId);
    expect(got.effectiveSupplierId).toBe(supA);
    expect(got.effectiveFulfilment).toBe("delivery");
    expect(got.settingId).toBe(r2.body.order.settingId);
    expect(got.fulfilment).toBe("undecided"); // the order's own row is never changed
    expect(got.supplierId).toBeNull();
    expect((await rows(order.id)).map((r) => r.seq)).toEqual(["1", "2"]);
    // the newest row that sets a field wins for that field
    const r3 = await setting(jaran, order.id, { supplierId: supB, expectedSettingId: got.settingId });
    expect(r3.status).toBe(201);
    expect((await draftOrder(held.projectId)).effectiveFulfilment).toBe("delivery");
    expect((await draftOrder(held.projectId)).effectiveSupplierId).toBe(supB);
    // a purchase still waits for the hold
    const line = known(order)[0]!;
    const po = await post(jaran, `/material-orders/${order.id}/purchase`, { idempotencyKey: key("po"), occurredOn: TODAY, lines: [{ lineId: line.id }] });
    expect(po.status).toBe(409);
    expect(po.body.error).toBe("order_hold");
    // the database lets each allowed role write a row too
    for (const m of [w.ownerA, jaran]) {
      expect(await asMember(w, m, (c) => attemptWithMessage(c, settingSql, [order.id, supA, null, key("raw")]))).toBe("no error");
    }
  });

  it("b. Sales, the Project manager and Crew are refused in the route (403) and in the database", async () => {
    const order = await draftOrder(held.projectId);
    const before = (await rows(order.id)).length;
    for (const m of [gabe, allen, w.crewA]) {
      const r = await setting(m, order.id, { supplierId: supA, expectedSettingId: order.settingId });
      expect(r.status, `${m.email} ${JSON.stringify(r.body)}`).toBe(403);
      expect(await asMember(w, m, (c) => attemptWithMessage(c, settingSql, [order.id, supA, null, key("raw")])), m.email).not.toBe("");
    }
    expect((await rows(order.id)).length).toBe(before);
    // a reader without purchase.read sees the id and never the supplier's record
    for (const m of [gabe, allen]) {
      const r = await mats(held.projectId, m);
      if (r.status === 200) {
        const o = r.body.orders.find((x: { source: string }) => x.source === "execution_draft");
        expect(o.effectiveSupplierId).toBeTruthy();
        expect(o).not.toHaveProperty("effectiveSupplier");
        expect(r.body.suppliers).toEqual([]);
      }
    }
  });

  it("c. a stale head is 409 stale_revision; a replay answers 200 and writes nothing; another body on the key is 409 key_reused; a body with no choice is a warning (409 acknowledge_required)", async () => {
    const order = await draftOrder(relA.projectId);
    const k = key("set");
    const first = await post(jaran, `/material-orders/${order.id}/settings`, { idempotencyKey: k, supplierId: supA, expectedSettingId: null });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const replay = await post(jaran, `/material-orders/${order.id}/settings`, { idempotencyKey: k, supplierId: supA, expectedSettingId: null });
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect((await rows(order.id)).length).toBe(1);
    const reused = await post(jaran, `/material-orders/${order.id}/settings`, { idempotencyKey: k, supplierId: supB, expectedSettingId: null });
    expect(reused.status).toBe(409);
    expect(reused.body.error).toBe("key_reused");
    const stale = await setting(jaran, order.id, { supplierId: supB, expectedSettingId: null });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("stale_revision");
    // Gates 3: nothing chosen is a warning, not a 400; nothing is written without the press.
    const none = await setting(jaran, order.id, { expectedSettingId: first.body.order.settingId });
    expect(none.status, JSON.stringify(none.body)).toBe(409);
    expect(none.body.error).toBe("acknowledge_required");
    expect(none.body.warnings.map((x: { key: string }) => x.key)).toContain("materials.setting_nothing_chosen");
    expect((await post(jaran, `/material-orders/${order.id}/settings`, { idempotencyKey: key("set"), supplierId: supB })).status).toBe(400);
    expect((await setting(jaran, order.id, { supplierId: "00000000-0000-4000-8000-000000000000", expectedSettingId: first.body.order.settingId })).status).toBe(400);
    expect((await rows(order.id)).length).toBe(1);
  });

  it("d. pick-up or delivery warns on an order made as pick-up or delivery (409 acknowledge_required), and the database refuses it until the press is on record; its supplier may be chosen", async () => {
    for (const made of ["pickup", "delivery"]) {
      const id = await rawOrder(relA, made);
      const r = await setting(jaran, id, { fulfilment: made === "pickup" ? "delivery" : "pickup", expectedSettingId: null });
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      expect(r.body.warnings.map((x: { key: string }) => x.key)).toContain("materials.fulfilment_decided");
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, settingSql, [id, null, made, key("raw")]))).toMatch(/^RT409: fulfilment_decided/);
      const s = await setting(jaran, id, { supplierId: supA, expectedSettingId: null });
      expect(s.status, JSON.stringify(s.body)).toBe(201);
      expect(s.body.order.effectiveFulfilment).toBe(made);
    }
  });

  it("e. Place order with a choice writes one setting row in the same transaction; a refused purchase writes none; a replay writes no second row", async () => {
    // refused (hold on): no row
    const heldOrder = await draftOrder(held.projectId);
    const before = (await rows(heldOrder.id)).length;
    const refused = await post(jaran, `/material-orders/${heldOrder.id}/purchase`, { idempotencyKey: key("po"), occurredOn: TODAY, supplierId: supA, fulfilment: "delivery", lines: [{ lineId: known(heldOrder)[0]!.id }] });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("order_hold");
    expect((await rows(heldOrder.id)).length).toBe(before);

    const order = await draftOrder(relA.projectId); // supplier A already chosen in c
    const lines = known(order);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const body = { idempotencyKey: key("po"), occurredOn: TODAY, supplierId: supB, fulfilment: "delivery", lines: [{ lineId: lines[0]!.id }] };
    const placed = await post(jaran, `/material-orders/${order.id}/purchase`, body);
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const r = await rows(order.id);
    expect(r.length).toBe(2); // c's row, then exactly one for this purchase holding both choices
    expect(r[1]).toMatchObject({ supplier_id: supB, fulfilment: "delivery" });
    const same = await w.pool.query(
      "select s.created_xact = e.created_xact as same from material_order_setting s, material_event e where s.order_id = $1 and s.seq = 2 and e.line_id = $2",
      [order.id, lines[0]!.id],
    );
    expect(same.rows[0].same).toBe(true);
    const again = await post(jaran, `/material-orders/${order.id}/purchase`, body);
    expect(again.status).toBe(200);
    expect((await rows(order.id)).length).toBe(2);
    const reused = await post(jaran, `/material-orders/${order.id}/purchase`, { ...body, fulfilment: "pickup" });
    expect(reused.status).toBe(409);
    expect(reused.body.error).toBe("key_reused");
    // a second Place order for another line repeats the same choice: no error, no row
    const second = await post(jaran, `/material-orders/${order.id}/purchase`, { idempotencyKey: key("po"), occurredOn: TODAY, supplierId: supB, fulfilment: "delivery", lines: [{ lineId: lines[1]!.id }] });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect((await rows(order.id)).length).toBe(2);
    // until the order is complete the supplier may change, even after a purchase: with a purchase, and by the settings route
    const swap = await post(jaran, `/material-orders/${order.id}/purchase`, { idempotencyKey: key("po"), occurredOn: TODAY, supplierId: supA, lines: [{ lineId: lines[1]!.id, units: 1 }] });
    expect(swap.status, JSON.stringify(swap.body)).toBe(201);
    expect((await draftOrder(relA.projectId)).effectiveSupplierId).toBe(supA);
    const head = (await draftOrder(relA.projectId)).settingId;
    const sw = await setting(jaran, order.id, { supplierId: supB, expectedSettingId: head });
    expect(sw.status, JSON.stringify(sw.body)).toBe(201);
    expect((await rows(order.id)).length).toBe(4);
    const view = await draftOrder(relA.projectId);
    expect(view.effectiveSupplierId).toBe(supB);
    expect(view.effectiveFulfilment).toBe("delivery");
  });

  it("f. a delivery with no receivedAs on an undecided order takes the choice: delivery writes a lien day, then the fulfilment is locked", async () => {
    const order = await draftOrder(relA.projectId); // chosen 'delivery' in e
    // material_day's guard (028) is Owner/Admin only, so the Owner records the deliveries that write a lien day
    expect(await days(relA)).toBe(0);
    const line = known(order)[0]!;
    const d = await ev(w.ownerA, line.id, "delivered", 1);
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(d.body.event.receivedAs).toBe("delivered_to_site");
    expect(await days(relA)).toBe(1);
    const k = key("ev");
    expect((await ev(w.ownerA, line.id, "delivered", 1, { idempotencyKey: k })).status).toBe(201);
    expect((await ev(w.ownerA, line.id, "delivered", 1, { idempotencyKey: k })).status).toBe(200); // a replay with no receivedAs still answers
    // an explicit receivedAs still wins
    const pick = await ev(w.ownerA, line.id, "delivered", 1, { receivedAs: "picked_up" });
    expect(pick.status, JSON.stringify(pick.body)).toBe(201);
    expect(pick.body.event.receivedAs).toBe("picked_up");
    expect(await days(relA)).toBe(2);
    // the choice may change after a delivery (the order is not complete); each event keeps the receipt it was recorded with
    const head = (await draftOrder(relA.projectId)).settingId;
    const r = await setting(jaran, order.id, { fulfilment: "pickup", expectedSettingId: head });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await w.pool.query("select received_as from material_event where line_id = $1 and kind = 'delivered' order by created_at, id limit 1", [line.id])).rows[0].received_as).toBe("delivered_to_site");
    expect(await days(relA)).toBe(2);
  });

  it("g. pick-up: a delivery event writes no lien day; a reorder copies the effective supplier and fulfilment; a supplier invoice does not lock the supplier", async () => {
    const order = await draftOrder(relB.projectId);
    const l0 = known(order)[0]!;
    const r1 = await setting(jaran, order.id, { supplierId: supA, fulfilment: "pickup", expectedSettingId: null });
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    const d = await ev(w.ownerA, l0.id, "delivered", 1);
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(d.body.event.receivedAs).toBe("picked_up");
    expect(await days(relB)).toBe(0);
    // a reorder of shorted units copies what the order has now, not the creation values
    const sh = await ev(jaran, l0.id, "shorted", 1);
    expect(sh.status, JSON.stringify(sh.body)).toBe(201);
    const ro = await post(jaran, `/material-order-lines/${l0.id}/reorder`, { idempotencyKey: key("ro"), units: 1 });
    expect(ro.status, JSON.stringify(ro.body)).toBe(201);
    expect(ro.body.order.supplierId).toBe(supA);
    expect(ro.body.order.fulfilment).toBe("pickup");
    // an invoice does not lock the supplier either; only a complete order does
    const inv = await post(w.ownerA, `/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_invoice", amount: "10.00", occurredOn: TODAY });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const head = (await draftOrder(relB.projectId)).settingId;
    const sw = await setting(w.ownerA, order.id, { supplierId: supB, expectedSettingId: head });
    expect(sw.status, JSON.stringify(sw.body)).toBe(201);
    expect(sw.body.order.effectiveSupplierId).toBe(supB);
  });

  it("h. nothing is chosen on a cancelled agreement, in the route and in the database", async () => {
    const order = await draftOrder(gone.projectId);
    const page = await agreementOf(w, gone.projectId);
    const c = await post(w.ownerA, `/agreements/${gone.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
      receivedAt: new Date(Date.now() - 1800_000).toISOString(),
      method: "mail",
      note: "Synthetic: signed notice copy arrived by mail",
      revision: page.agreement.revision,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    for (const m of [w.ownerA, jaran]) {
      const r = await setting(m, order.id, { supplierId: supA, expectedSettingId: null });
      expect(r.status, `${m.email} ${JSON.stringify(r.body)}`).toBe(409);
      expect(r.body.error).toBe("order_closed");
      expect(await asMember(w, m, (cl) => attemptWithMessage(cl, settingSql, [order.id, supA, null, key("raw")]))).toMatch(/^RT409: order_closed/);
    }
    expect((await rows(order.id)).length).toBe(0);
  });

  it("j. the three modes; a delivery takes the choice only for a person who may write a lien day (A14.md:92): the Owner does, the General contractor saves as on main", async () => {
    const order = await draftOrder(relC.projectId);
    const line = known(order)[0]!;
    const a = await setting(jaran, order.id, { fulfilment: "delivery", expectedSettingId: null });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const b = await setting(jaran, order.id, { fulfilment: "undecided", expectedSettingId: a.body.order.settingId });
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    expect(b.body.order.effectiveFulfilment).toBe("undecided");
    const c = await setting(jaran, order.id, { fulfilment: "delivery", expectedSettingId: b.body.order.settingId });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.order.effectiveFulfilment).toBe("delivery");
    // Jaran, no receivedAs: saved with no stated receipt and no day, exactly as on main
    const j = await ev(jaran, line.id, "delivered", 1);
    expect(j.status, JSON.stringify(j.body)).toBe(201);
    expect(j.body.event.receivedAs).toBeNull();
    expect(await days(relC)).toBe(0);
    // the Owner, no receivedAs: takes the choice and writes the day
    const o = await ev(w.ownerA, line.id, "delivered", 1);
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    expect(o.body.event.receivedAs).toBe("delivered_to_site");
    expect(await days(relC)).toBe(1);
    // Jaran saying delivered_to_site himself: the day's guard (028) refuses him, as on main
    const x = await ev(jaran, line.id, "delivered", 1, { receivedAs: "delivered_to_site" });
    expect(x.status, JSON.stringify(x.body)).toBe(403);
    expect(await days(relC)).toBe(1);
    // and the mode may still go back to undecided after a delivery (the order is not complete)
    const back = await setting(jaran, order.id, { fulfilment: "undecided", expectedSettingId: c.body.order.settingId });
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    expect(back.body.order.effectiveFulfilment).toBe("undecided");
  });

  it("k. the delivered default uses the choice as it stands after the order's lock: a switch to pickup that commits first wins", async () => {
    const order = await draftOrder(relD.projectId);
    const line = known(order)[0]!;
    const a = await setting(w.ownerA, order.id, { fulfilment: "delivery", expectedSettingId: null });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    let pending: Promise<{ status: number; body: any }> | undefined;
    // One transaction switches the order to pickup and holds the order's lock (the guard takes it); the delivery is sent meanwhile and
    // can only read the choice after that transaction commits.
    await asMember(w, w.ownerA, async (c) => {
      await c.query(settingSql, [order.id, null, "pickup", key("raw")]);
      pending = ev(w.ownerA, line.id, "delivered", 1);
      await new Promise((r) => setTimeout(r, 800));
    });
    const d = await pending!;
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(d.body.event.receivedAs).toBe("picked_up");
    expect(await days(relD)).toBe(0);
  });

  it("l. a replay of a finished Place order writes no setting row, whatever the order has become since", async () => {
    const order = await draftOrder(relE.projectId);
    const lines = known(order);
    const a = await setting(w.ownerA, order.id, { fulfilment: "delivery", expectedSettingId: null });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const body = { idempotencyKey: key("po"), occurredOn: TODAY, fulfilment: "delivery", lines: [{ lineId: lines[0]!.id }] };
    const placed = await post(w.ownerA, `/material-orders/${order.id}/purchase`, body);
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    expect((await rows(order.id)).length).toBe(1); // equal to what the order had: no row
    const b = await setting(w.ownerA, order.id, { fulfilment: "pickup", expectedSettingId: a.body.order.settingId });
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    const again = await post(w.ownerA, `/material-orders/${order.id}/purchase`, body);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect((await rows(order.id)).length).toBe(2);
    const view = await draftOrder(relE.projectId);
    expect(view.effectiveFulfilment).toBe("pickup");
    expect(view.settingId).toBe(b.body.order.settingId);
  });

  it("m. a back-dated delivery on an order set to delivery is 400 (the defaulted receipt is dated-checked); once the order is complete nothing is chosen", async () => {
    const order = await draftOrder(relF.projectId);
    expect(order.lines.every((l: { ordered: string | null }) => l.ordered !== null)).toBe(true);
    const a = await setting(w.ownerA, order.id, { supplierId: supA, fulfilment: "delivery", expectedSettingId: null });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const line = order.lines[0];
    const old = await ev(w.ownerA, line.id, "delivered", 1, { occurredOn: "2000-01-01" });
    expect(old.status, JSON.stringify(old.body)).toBe(400);
    expect(old.body.error).toBe("invalid");
    expect(await days(relF)).toBe(0);
    for (const l of order.lines) {
      const d = await ev(w.ownerA, l.id, "delivered", Number(l.ordered));
      expect(d.status, JSON.stringify(d.body)).toBe(201);
    }
    expect(await days(relF)).toBe(order.lines.length);
    const head = (await draftOrder(relF.projectId)).settingId;
    for (const body of [{ supplierId: supB }, { fulfilment: "pickup" }]) {
      const r = await setting(w.ownerA, order.id, { ...body, expectedSettingId: head });
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      expect(r.body.warnings.map((x: { key: string }) => x.key)).toContain("materials.order_complete");
    }
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, settingSql, [order.id, supB, null, key("raw")]))).toMatch(/^RT409: order_complete/);
    expect(await asMember(w, jaran, (c) => attemptWithMessage(c, settingSql, [order.id, null, "pickup", key("raw")]))).toMatch(/^RT409: order_complete/);
    expect((await rows(order.id)).length).toBe(1);
  });

  /** Orders made straight in the database (their guards off for the insert only) so a line can have an unknown quantity or a chosen size. */
  const makeOrder = async (e: ExecutedAt, units: (number | null)[]) => {
    const cx = await w.pool.connect();
    try {
      await cx.query("begin");
      await cx.query("alter table material_order disable trigger user");
      await cx.query("alter table material_order_line disable trigger user");
      const o = await cx.query(
        `insert into material_order (company_id, project_id, agreement_id, contract_version_id, fulfilment, source, warnings, idempotency_key, request_sha256, created_by, created_xact)
         select a.company_id, a.project_id, a.id, agreement_contract_version(a.company_id, a.id), 'undecided', 'reorder', '[]'::jsonb, $2, $3, $4, 1 from agreement a where a.id = $1 returning id`,
        [e.agreementId, key("mk"), SHA, w.ownerA.userId],
      );
      const lineIds: string[] = [];
      for (const [i, u] of units.entries()) {
        const l = await cx.query(
          `insert into material_order_line (company_id, order_id, line_key, label, unit, ordered_units, quantity_unknown_reason, price_unknown_reason, created_by, created_xact)
           select company_id, id, $2, $2, 'bundle', $3::bigint, $4, 'Synthetic: no price', created_by, 1 from material_order where id = $1 returning id`,
          [o.rows[0].id, `line-${i}`, u, u === null ? "Synthetic: not measured" : null],
        );
        lineIds.push(l.rows[0].id);
      }
      await cx.query("alter table material_order enable trigger user");
      await cx.query("alter table material_order_line enable trigger user");
      await cx.query("commit");
      return { id: o.rows[0].id as string, lineIds };
    } catch (err) {
      await cx.query("rollback");
      throw err;
    } finally {
      cx.release();
    }
  };
  const head = async (orderId: string) => ((await w.pool.query("select id from material_order_setting where order_id = $1 order by seq desc limit 1", [orderId])).rows[0]?.id ?? null) as string | null;
  /** The route and a raw insert both take a choice. */
  const changeable = async (orderId: string) => {
    const r = await setting(w.ownerA, orderId, { supplierId: supB, expectedSettingId: await head(orderId) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, settingSql, [orderId, supA, null, key("raw")]))).toBe("no error");
  };
  const complete = async (orderId: string) => {
    const r = await setting(w.ownerA, orderId, { supplierId: supB, expectedSettingId: await head(orderId) });
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.error).toBe("acknowledge_required");
    expect(r.body.warnings.map((x: { key: string }) => x.key)).toContain("materials.order_complete");
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, settingSql, [orderId, supA, null, key("raw")]))).toMatch(/^RT409: order_complete/);
  };

  it("n. complete means nothing left to arrive or reorder: an unknown quantity, a shortage not reordered and an order with no lines are open; a return never reopens", async () => {
    // an unknown-quantity line keeps the order changeable even when its other line is fully delivered
    const unk = await makeOrder(relE, [4, null]);
    expect((await ev(w.ownerA, unk.lineIds[0]!, "delivered", 4)).status).toBe(201);
    await changeable(unk.id);
    // no lines: not complete (conservative)
    const none = await makeOrder(relE, []);
    await changeable(none.id);
    // a shortage not yet reordered keeps the order changeable; once reordered it is complete, and so is the reorder when delivered
    const sh = await makeOrder(relE, [5]);
    expect((await ev(w.ownerA, sh.lineIds[0]!, "delivered", 3)).status).toBe(201);
    expect((await ev(w.ownerA, sh.lineIds[0]!, "shorted", 2)).status).toBe(201);
    await changeable(sh.id);
    const ro = await post(w.ownerA, `/material-order-lines/${sh.lineIds[0]}/reorder`, { idempotencyKey: key("ro"), units: 2 });
    expect(ro.status, JSON.stringify(ro.body)).toBe(201);
    await complete(sh.id);
    await changeable(ro.body.order.id);
    expect((await ev(w.ownerA, ro.body.order.lines[0].id, "delivered", 2)).status).toBe(201);
    await complete(ro.body.order.id);
    // a return after full delivery does not reopen the order
    const rt = await makeOrder(relE, [5]);
    expect((await ev(w.ownerA, rt.lineIds[0]!, "delivered", 3)).status).toBe(201);
    await changeable(rt.id);
    expect((await ev(w.ownerA, rt.lineIds[0]!, "delivered", 2)).status).toBe(201);
    await complete(rt.id);
    const slip = Buffer.from(`%PDF-1.4\n% synthetic return slip ${key("slip")}\n%%EOF\n`, "latin1");
    const up = await w.send(w.ownerA, "POST", `/api/projects/${relE.projectId}/job-documents`, slip, { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "return_photo" });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const back = await ev(w.ownerA, rt.lineIds[0]!, "returned", 1, { jobDocumentId: up.body.document.id });
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    await complete(rt.id);
  });

  it("o. a second Place order on a bought order writes its choice, or is 409 stale_revision with nothing bought; the page reads complete from the database", async () => {
    const o = await makeOrder(relE, [6, 3]);
    const place = (over: Record<string, unknown>, lineIdx = 0, units = 1) =>
      post(w.ownerA, `/material-orders/${o.id}/purchase`, { idempotencyKey: key("po"), occurredOn: TODAY, lines: [{ lineId: o.lineIds[lineIdx], units }], ...over });
    const first = await place({ supplierId: supA });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const row1 = await head(o.id);
    // a new key on an order that already has a purchase: a different supplier and mode are written, not dropped
    const second = await place({ supplierId: supB, fulfilment: "pickup" }, 1);
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect((await rows(o.id)).length).toBe(2);
    let view = (await mats(relE.projectId, w.ownerA)).body.orders.find((x: { id: string }) => x.id === o.id);
    expect(view.effectiveSupplierId).toBe(supB);
    expect(view.effectiveFulfilment).toBe("pickup");
    // a stale head: refused whole, no purchase written (the same transaction)
    const eventsOf = async () => Number((await w.pool.query("select count(*) as n from material_event where line_id = any($1)", [o.lineIds])).rows[0].n);
    const before = await eventsOf();
    const stale = await place({ supplierId: supA, expectedSettingId: row1 });
    expect(stale.status, JSON.stringify(stale.body)).toBe(409);
    expect(stale.body.error).toBe("stale_revision");
    expect(await eventsOf()).toBe(before);
    expect((await rows(o.id)).length).toBe(2);
    // the head as read: written
    const fresh = await place({ supplierId: supA, expectedSettingId: await head(o.id) });
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(201);
    expect((await rows(o.id)).length).toBe(3);
    // complete, from material_order_complete(): false with open units, true when delivered, still true after a return
    const flag = async () => (await mats(relE.projectId, w.ownerA)).body.orders.find((x: { id: string }) => x.id === o.id).complete;
    expect(await flag()).toBe(false);
    for (const [i, n] of [6, 3].entries()) expect((await ev(w.ownerA, o.lineIds[i]!, "delivered", n)).status).toBe(201);
    expect(await flag()).toBe(true);
    const slip = Buffer.from(`%PDF-1.4\n% synthetic return slip ${key("slip")}\n%%EOF\n`, "latin1");
    const up = await w.send(w.ownerA, "POST", `/api/projects/${relE.projectId}/job-documents`, slip, { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "return_photo" });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect((await ev(w.ownerA, o.lineIds[0]!, "returned", 1, { jobDocumentId: up.body.document.id })).status).toBe(201);
    expect(await flag()).toBe(true);
    view = (await mats(relE.projectId, w.ownerA)).body.orders.find((x: { id: string }) => x.id === o.id);
    expect(view.complete).toBe(true);
  });

  it("i. another company's owner cannot reach the order", async () => {
    const order = await draftOrder(relA.projectId);
    const r = await setting(w.ownerB, order.id, { supplierId: supA, expectedSettingId: null });
    expect([403, 404]).toContain(r.status);
  });
});
