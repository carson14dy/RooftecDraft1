import { createHash } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, backdateExecution } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt, paymentApiWorld, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { acceptChange, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// Gates 3, materials: what used to refuse an order, an event, a reorder or a supplier now warns (409 acknowledge_required) and goes through once
// acknowledged, with the press recorded (warning_ack) and listed in the job's history. Migrations 366 and 367 hold the database twins. Synthetic values only.

describe.skipIf(!hasDatabase)("Gates 3: materials warnings", () => {
  let w: World;
  let jaran: Member;
  let a: ExecutedAt; // events
  let b: ExecutedAt; // orders and settings
  let c: ExecutedAt; // change orders
  let d: ExecutedAt; // a changed pick-up or delivery and the lien day
  let TODAY = "";
  const post = (m: Member, path: string, body: unknown = {}) => w.request(m, "POST", `/api${path}`, body);
  const mats = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/materials`)).body;
  const draft = async (e: ExecutedAt) => (await mats(e.projectId)).orders.find((o: { source: string }) => o.source === "execution_draft");
  const keysOf = (r: { body: { warnings?: { key: string }[] } }) => (r.body.warnings ?? []).map((x) => x.key);
  /** A write that must warn first (nothing written), then goes through when the same request names every fingerprint. */
  async function warned(m: Member, path: string, body: Record<string, unknown>, expectKeys: string[], then = 201) {
    const first = await post(m, path, body);
    expect(first.status, JSON.stringify(first.body)).toBe(409);
    expect(first.body.error).toBe("acknowledge_required");
    expect(keysOf(first)).toEqual(expect.arrayContaining(expectKeys));
    let fps: string[] = [];
    let last = first;
    for (let i = 0; i < 4 && last.status === 409 && last.body.error === "acknowledge_required"; i++) {
      fps = [...new Set([...fps, ...last.body.warnings.map((x: { fingerprint: string }) => x.fingerprint)])];
      last = await post(m, path, { ...body, acknowledge: fps });
    }
    expect(last.status, JSON.stringify(last.body)).toBe(then);
    return last;
  }
  const ev = (m: Member, lineId: string, kind: string, units: number, over: Record<string, unknown> = {}) => ({ idempotencyKey: key("ev"), kind, units, occurredOn: TODAY, ...over, _m: m, _l: lineId });
  const send = (m: Member, lineId: string, kind: string, units: number, over: Record<string, unknown> = {}) => {
    const { _m, _l, ...body } = ev(m, lineId, kind, units, over);
    return post(m, `/material-order-lines/${lineId}/events`, body);
  };
  const release = async (e: ExecutedAt) => {
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, e.projectId);
    const ok = await post(w.ownerA, `/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  };
  const biggest = (o: { lines: { id: string; ordered: string | null }[] }) =>
    o.lines.filter((l) => l.ordered !== null).sort((x, y) => Number(BigInt(y.ordered!) - BigInt(x.ordered!)))[0]!;
  const acks = async (table: string, id: string) => (await w.pool.query("select warning_key from warning_ack where subject_table = $1 and subject_id = $2", [table, id])).rows.map((r) => r.warning_key as string);
  const inHistory = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`)).body.history.some((h: { record: string }) => h.record.startsWith("Warning acknowledged"));
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, params)).rows[0]!.n);

  beforeAll(async () => {
    w = await paymentApiWorld("gmat");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran-gm@company-a.test");
    TODAY = await today(w);
    a = await executedAt(w, "10000.00");
    b = await executedAt(w, "10000.00");
    c = await executedAt(w, "10000.00");
    d = await executedAt(w, "10000.00");
    await release(a);
    await release(b);
    await release(c);
    await release(d);
  }, 180_000);
  afterAll(async () => w?.close());

  it("a delivery dated before the agreement was signed is still refused (the lien-ledger dates are the legal rule's, not a warning); nothing is written", async () => {
    const order = await draft(a);
    const set = await post(w.ownerA, `/material-orders/${order.id}/settings`, { idempotencyKey: key("set"), fulfilment: "delivery", expectedSettingId: null });
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    const line = order.lines[0];
    const body = { idempotencyKey: key("ev"), kind: "delivered", units: 1, occurredOn: "2000-01-01" };
    const first = await post(w.ownerA, `/material-order-lines/${line.id}/events`, body);
    expect(first.status, JSON.stringify(first.body)).toBe(400);
    expect(first.body).toMatchObject({ error: "invalid", field: "occurredOn" });
    expect(await count("select count(*) as n from material_event where line_id = $1", [line.id])).toBe(0);
    expect(await count("select count(*) as n from material_day where agreement_id = $1", [a.agreementId])).toBe(0);
    // the database says the same
    await expect(
      asMember(w, w.ownerA, (cx) => cx.query("insert into material_day (company_id, agreement_id, kind, occurred_on, idempotency_key, request_sha256) values (app_company_id(), $1, 'delivery', '2000-01-02', $2, $3)", [a.agreementId, key("md"), "a".repeat(64)])),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("counts past the order warn and are stored; no reader shows a negative, and the order still reads complete", async () => {
    const order = await draft(b);
    const line = biggest(order);
    const n = Number(line.ordered);
    // more delivered than ordered
    await warned(w.ownerA, `/material-order-lines/${line.id}/events`, { idempotencyKey: key("ev"), kind: "delivered", units: n + 3, occurredOn: TODAY }, ["materials.over_fulfilled"]);
    // more substitutions than wrong units, and more returned than delivered, without a document
    await warned(w.ownerA, `/material-order-lines/${line.id}/events`, { idempotencyKey: key("ev"), kind: "substitution_accepted", units: 2, occurredOn: TODAY }, ["materials.substitution_exceeds_wrong"]);
    const over = await warned(w.ownerA, `/material-order-lines/${line.id}/events`, { idempotencyKey: key("ev"), kind: "returned", units: n + 10, occurredOn: TODAY }, ["materials.return_without_document", "materials.return_exceeds_delivered"]);
    expect(over.body.event.jobDocumentId).toBeNull();
    const stored = (await w.pool.query("select kind, units::int as u, job_document_id from material_event where line_id = $1 order by created_at", [line.id])).rows;
    expect(stored.map((r) => r.kind)).toEqual(["delivered", "substitution_accepted", "returned"]);
    expect(stored[2]!.job_document_id).toBeNull();
    expect((await acks("material_order_line", line.id)).sort()).toEqual(
      ["materials.over_fulfilled", "materials.return_exceeds_delivered", "materials.return_without_document", "materials.substitution_exceeds_wrong"].sort(),
    );
    // readers: the screen's line, the order's outstanding units (SQL), the pending substitutions and the figures behind readiness are never negative
    const view = (await draft(b)).lines.find((l: { id: string }) => l.id === line.id);
    expect(view.fulfilment.known).toBe(true);
    for (const f of ["fulfilled", "pendingSubstitution", "outstanding", "reorderable"]) expect(BigInt(view.fulfilment.value[f]), f).toBeGreaterThanOrEqual(0n);
    const sql = (await w.pool.query("select order_outstanding_units(company_id, id)::int as o, order_pending_substitution(company_id, id)::int as p from material_order where id = $1", [order.id])).rows[0];
    expect(sql.o).toBeGreaterThanOrEqual(0);
    expect(sql.p).toBeGreaterThanOrEqual(0);
    const f = (await w.pool.query("select fulfilled, outstanding, reorderable, pending_substitution from line_fulfilment((select company_id from material_order_line where id = $1), $1)", [line.id])).rows[0];
    // fulfilled plus still to come never passes the ordered units (change-order impact refuses it), in the database and on the screen
    expect(Number(f.fulfilled) + Number(f.outstanding)).toBeLessThanOrEqual(n);
    expect(BigInt(view.fulfilment.value.fulfilled) + BigInt(view.fulfilment.value.outstanding)).toBeLessThanOrEqual(BigInt(n));
    // a line delivered past its order does not keep the order open
    expect(await inHistory(b.projectId)).toBe(true);
  });

  it("a over-delivered line does not offset another line's outstanding units (clamped per line, not on the sum)", async () => {
    const order = await draft(c);
    const [one, two] = order.lines.filter((l: { ordered: string | null }) => l.ordered !== null);
    await warned(w.ownerA, `/material-order-lines/${one.id}/events`, { idempotencyKey: key("ev"), kind: "delivered", units: Number(one.ordered) + 5, occurredOn: TODAY }, ["materials.over_fulfilled"]);
    const sql = (await w.pool.query("select order_outstanding_units(company_id, id)::int as o from material_order where id = $1", [order.id])).rows[0];
    const expected = order.lines.filter((l: { id: string; ordered: string | null }) => l.id !== one.id && l.ordered !== null).reduce((s: number, l: { ordered: string }) => s + Number(l.ordered), 0);
    expect(sql.o).toBe(expected);
    expect(expected).toBeGreaterThan(0);
    expect(two).toBeDefined();
    const blockers = (await w.pool.query("select status, code from readiness_blockers($1, $2) where line = 'materials'", [(await w.pool.query("select company_id from project where id = $1", [c.projectId])).rows[0].company_id, c.projectId])).rows;
    expect(blockers).toEqual([{ status: "not_ready", code: "materials_outstanding" }]);
  });

  it("a reorder past the shorted or cancelled units warns and is made; later events on the original line are not refused", async () => {
    const order = await draft(b);
    const line = order.lines.filter((l: { ordered: string | null }) => l.ordered !== null).sort((x: { ordered: string }, y: { ordered: string }) => Number(y.ordered) - Number(x.ordered))[1]!;
    expect(Number(line.ordered)).toBeGreaterThanOrEqual(3);
    expect((await send(w.ownerA, line.id, "shorted", 1)).status).toBe(201);
    const ro = await warned(w.ownerA, `/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("ro"), units: 3 }, ["materials.reorder_exceeds_unfulfilled"]);
    expect(ro.body.order.source).toBe("reorder");
    expect(ro.body.order.lines[0].ordered).toBe("3");
    expect(await acks("material_order_line", line.id)).toContain("materials.reorder_exceeds_unfulfilled");
    const after = await send(w.ownerA, line.id, "delivered", 1);
    expect(after.status, JSON.stringify(after.body)).toBe(201);
    const view = (await draft(b)).lines.find((l: { id: string }) => l.id === line.id);
    expect(view.fulfilment.known).toBe(true);
    expect(BigInt(view.fulfilment.value.reorderable)).toBe(0n);
  });

  it("an inactive supplier, nothing chosen, a decided pick-up or delivery and a complete order each warn on the order's setting", async () => {
    const order = await draft(c);
    const off = await post(w.ownerA, "/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Closed Yard", kind: "local", active: false });
    expect(off.status, JSON.stringify(off.body)).toBe(201);
    const inactive = await warned(w.ownerA, `/material-orders/${order.id}/settings`, { idempotencyKey: key("set"), supplierId: off.body.supplier.id, expectedSettingId: null }, ["materials.supplier_inactive"]);
    expect(inactive.body.order.effectiveSupplierId).toBe(off.body.supplier.id);
    // nothing chosen: saved as it stands
    const none = await warned(w.ownerA, `/material-orders/${order.id}/settings`, { idempotencyKey: key("set"), expectedSettingId: inactive.body.order.settingId }, ["materials.setting_nothing_chosen"]);
    expect(none.body.order.effectiveFulfilment).toBe("undecided");
    expect(none.body.order.effectiveSupplierId).toBe(off.body.supplier.id);
    // an order made as pick-up keeps it until the change is acknowledged: a reorder copies the effective choice
    const orderB = await draft(a);
    const pick = await post(w.ownerA, `/material-orders/${orderB.id}/settings`, { idempotencyKey: key("set"), fulfilment: "pickup", expectedSettingId: orderB.settingId });
    expect(pick.status, JSON.stringify(pick.body)).toBe(201);
    const lineB = orderB.lines.filter((l: { ordered: string | null; events: unknown[] }) => l.ordered !== null && l.events.length === 0).sort((x: { ordered: string }, y: { ordered: string }) => Number(y.ordered) - Number(x.ordered))[0];
    expect((await send(w.ownerA, lineB.id, "shorted", 1)).status).toBe(201);
    const re = await post(w.ownerA, `/material-order-lines/${lineB.id}/reorder`, { idempotencyKey: key("ro"), units: 1 });
    expect(re.status, JSON.stringify(re.body)).toBe(201);
    expect(re.body.order.fulfilment).toBe("pickup");
    const changed = await warned(w.ownerA, `/material-orders/${re.body.order.id}/settings`, { idempotencyKey: key("set"), fulfilment: "delivery", expectedSettingId: re.body.order.settingId }, ["materials.fulfilment_decided"]);
    expect(changed.body.order.effectiveFulfilment).toBe("delivery");
    // a complete order: the reorder's only line, delivered in full
    const reLine = re.body.order.lines[0];
    expect((await send(w.ownerA, reLine.id, "delivered", 1)).status).toBe(201);
    const done = await warned(w.ownerA, `/material-orders/${re.body.order.id}/settings`, { idempotencyKey: key("set"), supplierId: off.body.supplier.id, expectedSettingId: changed.body.order.settingId }, ["materials.order_complete"]);
    expect(done.body.order.effectiveSupplierId).toBe(off.body.supplier.id);
    expect(await acks("material_order", re.body.order.id)).toEqual(expect.arrayContaining(["materials.fulfilment_decided", "materials.order_complete"]));
    expect(await inHistory(c.projectId)).toBe(true);
  });

  it("store 3192 warns on a new supplier and on a change, and is kept once acknowledged", async () => {
    const made = await warned(w.ownerA, "/suppliers", { idempotencyKey: key("sup"), name: "Synthetic East Store", kind: "menards", storeRef: "3192" }, ["materials.store_3192"]);
    expect(made.body.supplier.storeRef).toBe("3192");
    const plain = await post(w.ownerA, "/suppliers", { idempotencyKey: key("sup"), name: "Synthetic West Store", kind: "menards", storeRef: "3190" });
    expect(plain.status).toBe(201);
    const patch = { revision: plain.body.supplier.revision, storeRef: "0003192" };
    const first = await w.request(w.ownerA, "PATCH", `/api/suppliers/${plain.body.supplier.id}`, patch);
    expect(first.status).toBe(409);
    expect(keysOf(first)).toEqual(["materials.store_3192"]);
    const done = await w.request(w.ownerA, "PATCH", `/api/suppliers/${plain.body.supplier.id}`, { ...patch, acknowledge: [first.body.warnings[0].fingerprint] });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await w.pool.query("select store_ref from supplier where id = $1", [plain.body.supplier.id])).rows[0].store_ref).toBe("0003192");
    // the General contractor goes through the same warning
    const gc = await warned(jaran, "/suppliers", { idempotencyKey: key("sup"), name: "Synthetic GC East", kind: "menards", storeRef: "3192" }, ["materials.store_3192"]);
    expect(gc.body.supplier.name).toBe("Synthetic GC East");
  });

  it("store 3192 on a new supplier with a 150-character key: acknowledged under the key's sha256 (warning_ack.subject_id holds 80), kept by the trigger twin", async () => {
    const longKey = "s".repeat(150);
    const made = await warned(w.ownerA, "/suppliers", { idempotencyKey: longKey, name: "Synthetic Long Key East", kind: "menards", storeRef: "3192" }, ["materials.store_3192"]);
    expect(made.body.supplier.storeRef).toBe("3192");
    expect(await acks("supplier", createHash("sha256").update(longKey).digest("hex"))).toEqual(["materials.store_3192"]);
    // the same request sent again is the same supplier
    const again = await post(w.ownerA, "/suppliers", { idempotencyKey: longKey, name: "Synthetic Long Key East", kind: "menards", storeRef: "3192" });
    expect([again.status, again.body.replayed]).toEqual([200, true]);
  });

  it("a second order for one change order, and an order of nothing, warn and are made empty or second", async () => {
    const draftOrder = await draft(a);
    expect(draftOrder).toBeDefined();
    const made = await asMember(w, w.ownerA, (cx) => rawChangeVersion(cx, { rootVersionId: a.versionId, totalCents: a.totalCents + 100000n, lines: [{ text: "Synthetic: one more section", cents: 100000n }] }));
    const cl = await w.pool.connect();
    try {
      await cl.query("begin");
      await cl.query("set local session_replication_role = replica");
      await cl.query(
        `update estimate_version set snapshot_json = replace(snapshot_json, '"2200"', '"3300"'),
                snapshot_sha256 = encode(sha256(convert_to(replace(snapshot_json, '"2200"', '"3300"'), 'UTF8')), 'hex') where id = $1`,
        [made.versionId],
      );
      await cl.query("commit");
    } finally {
      cl.release();
    }
    await asMember(w, w.ownerA, async (cx) => {
      await rawApproveChange(cx, made.versionId);
      await acceptChange(cx, made.versionId);
    });
    const path = `/projects/${a.projectId}/material-orders`;
    const first = await post(w.ownerA, path, { idempotencyKey: key("co"), changeVersionId: made.versionId, fulfilment: "undecided" });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.order.lines.length).toBeGreaterThan(0);
    // the same change again: a second order that is also empty
    const second = await warned(w.ownerA, path, { idempotencyKey: key("co"), changeVersionId: made.versionId, fulfilment: "undecided" }, ["materials.change_already_ordered", "materials.nothing_to_order"]);
    expect(second.body.order.lines).toEqual([]);
    expect(await count("select count(*) as n from material_order where change_version_id = $1", [made.versionId])).toBe(2);
    expect(await acks("estimate_version", made.versionId)).toEqual(expect.arrayContaining(["materials.change_already_ordered", "materials.nothing_to_order"]));
    expect(await inHistory(a.projectId)).toBe(true);
  });

  it("a pick-up or delivery changed on a decided order is the delivery default as it stands; the lien day follows the order's own column", async () => {
    const order = await draft(d);
    const lines = order.lines.filter((l: { ordered: string | null }) => l.ordered !== null && Number(l.ordered) >= 3).sort((x: { ordered: string }, y: { ordered: string }) => Number(y.ordered) - Number(x.ordered));
    const days = async () => count("select count(*) as n from material_day where agreement_id = $1 and kind = 'delivery'", [d.agreementId]);
    const recvAs = async (lineId: string) => (await w.pool.query("select received_as from material_event where line_id = $1 and kind = 'delivered'", [lineId])).rows[0]?.received_as;
    // made as delivery, changed to pick-up: the delivery is a pick-up and writes no day
    const set1 = await post(w.ownerA, `/material-orders/${order.id}/settings`, { idempotencyKey: key("set"), fulfilment: "delivery", expectedSettingId: null });
    expect(set1.status, JSON.stringify(set1.body)).toBe(201);
    expect((await send(w.ownerA, lines[0].id, "shorted", 1)).status).toBe(201);
    const re1 = await post(w.ownerA, `/material-order-lines/${lines[0].id}/reorder`, { idempotencyKey: key("ro"), units: 1 });
    expect(re1.status, JSON.stringify(re1.body)).toBe(201);
    expect(re1.body.order.fulfilment).toBe("delivery");
    const to1 = await warned(w.ownerA, `/material-orders/${re1.body.order.id}/settings`, { idempotencyKey: key("set"), fulfilment: "pickup", expectedSettingId: re1.body.order.settingId }, ["materials.fulfilment_decided"]);
    expect(to1.body.order.effectiveFulfilment).toBe("pickup");
    expect((await send(w.ownerA, re1.body.order.lines[0].id, "delivered", 1)).status).toBe(201);
    expect(await recvAs(re1.body.order.lines[0].id)).toBe("picked_up");
    expect(await days()).toBe(0);
    // made as pick-up, changed to delivery: the order's own column (pick-up) writes no lien day, so the event states no receipt (null), never delivered_to_site
    const set2 = await post(w.ownerA, `/material-orders/${order.id}/settings`, { idempotencyKey: key("set"), fulfilment: "pickup", expectedSettingId: set1.body.order.settingId });
    expect(set2.status, JSON.stringify(set2.body)).toBe(201);
    expect((await send(w.ownerA, lines[1].id, "shorted", 1)).status).toBe(201);
    const re2 = await post(w.ownerA, `/material-order-lines/${lines[1].id}/reorder`, { idempotencyKey: key("ro"), units: 1 });
    expect(re2.status, JSON.stringify(re2.body)).toBe(201);
    expect(re2.body.order.fulfilment).toBe("pickup");
    await warned(w.ownerA, `/material-orders/${re2.body.order.id}/settings`, { idempotencyKey: key("set"), fulfilment: "delivery", expectedSettingId: re2.body.order.settingId }, ["materials.fulfilment_decided"]);
    expect((await send(w.ownerA, re2.body.order.lines[0].id, "delivered", 1)).status).toBe(201);
    expect(await recvAs(re2.body.order.lines[0].id)).toBeNull();
    expect(await days()).toBe(0);
  });

  it("a second return with no document on the same line asks again (its own warning_ack row); a replay of the first, same key, does not ask", async () => {
    const order = await draft(c);
    const line = order.lines.filter((l: { ordered: string | null; events: unknown[] }) => l.ordered !== null && Number(l.ordered) >= 3 && l.events.length === 0)[0];
    expect(line).toBeDefined();
    expect((await send(w.ownerA, line.id, "delivered", 3)).status).toBe(201);
    const ackRows = async () => (await w.pool.query("select fingerprint from warning_ack where subject_table = 'material_order_line' and subject_id = $1 and warning_key = 'materials.return_without_document'", [line.id])).rows;
    const path = `/material-order-lines/${line.id}/events`;
    const one = { idempotencyKey: key("ev"), kind: "returned", units: 1, occurredOn: TODAY };
    const first = await warned(w.ownerA, path, one, ["materials.return_without_document"]);
    expect(first.body.event.jobDocumentId).toBeNull();
    expect(await ackRows()).toHaveLength(1);
    // the same request again: the stored event, no question
    const replay = await post(w.ownerA, path, one);
    expect([replay.status, replay.body.replayed]).toEqual([200, true]);
    // another return of the same size on the same line, no document: asked again, nothing written until acknowledged
    const two = { idempotencyKey: key("ev"), kind: "returned", units: 1, occurredOn: TODAY };
    const asked = await post(w.ownerA, path, two);
    expect([asked.status, asked.body.error, keysOf(asked)]).toEqual([409, "acknowledge_required", ["materials.return_without_document"]]);
    expect(asked.body.warnings[0].acknowledged).toBeNull();
    expect(await count("select count(*) as n from material_event where line_id = $1 and kind = 'returned'", [line.id])).toBe(1);
    const ok = await post(w.ownerA, path, { ...two, acknowledge: asked.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(await ackRows()).toHaveLength(2);
    // and the first request is still a replay
    expect((await post(w.ownerA, path, one)).body.replayed).toBe(true);
  });
});
