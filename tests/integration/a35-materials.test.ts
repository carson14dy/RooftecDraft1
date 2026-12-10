import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { canonicalJson } from "@rooftec/domain";

import { pdfLines } from "../../server/pdf";
import { sha256Hex } from "../../server/quote-pdf";
import {
  attemptWithMessage, agreementOf, backdateExecution, erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms, sha256,
} from "./agreement-helpers";
import { buildRoof, hasDatabase, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { approved, key, oneSection, prepared } from "./quote-helpers";
import { acceptChangeApi, approvedChange, preparedChange, uploadedChangeReturn } from "./t15-api-helpers";

// A35 (plan A35): the General contractor's purchasing and Costs in the back end: price paid on a purchase, the Costs tab,
// the permit fee line, delivery notices and the order hold. Every value is synthetic.

const FEE = "731.19";
const SHA = "0".repeat(64);

describe.skipIf(!hasDatabase)("A35: materials engine", () => {
  let w: World;
  let jaran: Member;
  let gabe: Member;
  let allen: Member;
  let rel: ExecutedAt; // hold released
  let held: ExecutedAt; // hold on
  let TODAY = "";
  const get = (m: Member | null, path: string) => w.request(m, "GET", `/api${path}`);
  const post = (m: Member | null, path: string, body: unknown = {}) => w.request(m, "POST", `/api${path}`, body);
  const mats = (projectId: string, m: Member | null = jaran) => get(m, `/projects/${projectId}/materials`);
  const ev = (m: Member, lineId: string, kind: string, units: number | string, over: Record<string, unknown> = {}) =>
    post(m, `/material-order-lines/${lineId}/events`, { idempotencyKey: key("ev"), kind, units, occurredOn: TODAY, ...over });
  const draftOrder = async (projectId: string) => (await mats(projectId)).body.orders.find((o: { source: string }) => o.source === "execution_draft");
  const usd = (cents: string) => `${BigInt(cents) / 100n}.${(BigInt(cents) % 100n).toString().padStart(2, "0")}`;
  const keysDeep = (v: unknown, out: string[] = []): string[] => {
    if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) (out.push(k), keysDeep(x, out));
    return out;
  };
  const release = async (e: ExecutedAt) => {
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, e.projectId);
    const ok = await post(w.ownerA, `/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  };
  const orderSql = (source: string) =>
    `insert into material_order (company_id, project_id, agreement_id, contract_version_id, fulfilment, source, warnings, idempotency_key, request_sha256)
     select app_company_id(), a.project_id, a.id, agreement_contract_version(a.company_id, a.id), 'pickup', '${source}', '[]'::jsonb, $2, '${SHA}' from agreement a where a.id = $1`;
  const eventSql = `insert into material_event (company_id, line_id, kind, units, occurred_on, idempotency_key, request_sha256)
    values (app_company_id(), $1, 'purchase', 1, (now() at time zone 'America/Chicago')::date, $2, '${SHA}')`;
  let seq = 0;
  /** Like executedAt, but `beforeAgreement` runs once the Project exists and before the quote is prepared, so every document made afterwards could carry what it typed. */
  async function executedAfter(total: string, beforeAgreement: (projectId: string) => Promise<void>): Promise<ExecutedAt> {
    seq += 1;
    const built = await buildRoof(w, w.ownerA, `${seq} Synthetic Permit Fee Way`, oneSection("2200", "6.00"), w.ownerA);
    await beforeAgreement(built.projectId);
    const owner = await seedContact(w, w.companyA, built.projectId, `Pat Fee ${seq}`, "owner");
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total } });
    await approved(w, w.ownerA, v.version.id);
    const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: owner.projectContactId }]);
    await erecordsConsent(w, owner, built.projectId, "sms");
    await sendAgreementSms(w, { versionId: v.version.id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, owner);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    const ran = await execute(w, await oralNotice(w, agreement.id, sig.body.agreement.revision), owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    return { agreementId: agreement.id, projectId: built.projectId, versionId: v.version.id, owner, revision: ran.body.agreement.revision, totalCents: BigInt(total.replace(".", "")) };
  }
  async function addPhoto(projectId: string, stage: string): Promise<void> {
    const id = randomUUID();
    const evi = await w.pool.query<{ id: string }>(
      "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, evi.rows[0]!.id],
    );
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a35");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    TODAY = await today(w);
    rel = await executedAt(w, "10000.00");
    held = await executedAt(w, "10000.00");
    await release(rel);
  }, 180_000);
  afterAll(async () => w?.close());

  it("a. with the hold on a purchase is refused 409 order_hold, by route and by the database, for Jaran and the Owner", async () => {
    const order = await draftOrder(held.projectId);
    const line = order.lines[0];
    for (const m of [jaran, w.ownerA]) {
      const r = await ev(m, line.id, "purchase", 1);
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("order_hold");
      const po = await post(m, `/material-orders/${order.id}/purchase`, { idempotencyKey: key("po"), occurredOn: TODAY, lines: [{ lineId: line.id }] });
      expect(po.status).toBe(409);
      expect(po.body.error).toBe("order_hold");
      expect(await asMember(w, m, (c) => attemptWithMessage(c, eventSql, [line.id, key("raw")]))).toMatch(/^RT409: order_hold/);
    }
    expect((await w.pool.query("select 1 from material_event where line_id = $1", [line.id])).rowCount).toBe(0);
  });

  it("m. the route and the database refuse a reorder and a change-order order while the hold is on, for Jaran and the Owner", async () => {
    // route: a reorder of a line of the held job, and a material order for a change order accepted on the held job
    const line = (await draftOrder(held.projectId)).lines[0];
    const change = await preparedChange(w, w.ownerA, held.projectId, { total: "11200.00", kind: "price", lines: [{ text: "Synthetic hold change", amount: "1200.00" }] });
    await approvedChange(w, change.version.id);
    const accepted = await acceptChangeApi(w, change.version.id, await uploadedChangeReturn(w, change.version.id));
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    for (const m of [jaran, w.ownerA]) {
      const ro = await post(m, `/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("ro"), units: 1 });
      expect(ro.status, `${m.email} reorder ${JSON.stringify(ro.body)}`).toBe(409);
      expect(ro.body.error).toBe("order_hold");
      const co = await post(m, `/projects/${held.projectId}/material-orders`, { idempotencyKey: key("co"), changeVersionId: change.version.id, fulfilment: "pickup" });
      expect(co.status, `${m.email} change order ${JSON.stringify(co.body)}`).toBe(409);
      expect(co.body.error).toBe("order_hold");
    }
    expect((await w.pool.query("select 1 from material_order where project_id = $1 and source in ('reorder', 'change_order')", [held.projectId])).rowCount).toBe(0);
    for (const m of [jaran, w.ownerA]) {
      for (const source of ["reorder", "change_order"]) {
        expect(await asMember(w, m, (c) => attemptWithMessage(c, orderSql(source), [held.agreementId, key("raw")])), `${m.email} ${source}`).toMatch(/^RT409: order_hold/);
      }
    }
  });

  it("l. the hold-release route with an override refuses Jaran", async () => {
    const page = await agreementOf(w, held.projectId);
    const r = await post(jaran, `/agreements/${held.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: Jaran tries an override" } });
    expect(r.status).toBe(403);
  });

  it("b, c, j, k. purchases with the price paid, then every other event, supplier cost, reorder; the pricebook never moves", async () => {
    const order = await draftOrder(rel.projectId);
    const priced = order.lines.filter((l: { ordered: string | null; unitPrice?: { known: boolean } }) => l.ordered !== null && l.unitPrice?.known);
    expect(priced.length).toBeGreaterThanOrEqual(2);
    const big = [...priced].sort((a, b) => Number(BigInt(b.ordered) - BigInt(a.ordered)))[0];
    const other = priced.find((l: { id: string }) => l.id !== big.id);
    expect(BigInt(big.ordered)).toBeGreaterThanOrEqual(8n);
    const versionBefore = (await w.pool.query("select md5(row(v.*)::text) as m from estimate_version v where v.id = $1", [rel.versionId])).rows[0].m;
    const linesBefore = (await w.pool.query("select md5(string_agg(row(l.*)::text, '|' order by l.id)) as m from material_order_line l where l.order_id = $1", [order.id])).rows[0].m;

    // c: no price paid reads unknown "not entered", no cents, never 0
    const k0 = key("p0");
    const none = await ev(jaran, big.id, "purchase", big.ordered, { idempotencyKey: k0 });
    expect(none.status, JSON.stringify(none.body)).toBe(201);
    expect(none.body.event.pricePaid).toEqual({ known: false, reason: "price paid not entered" });
    // k: the same key replays with the same body (the new fields are absent from the hash when not given)
    const again = await ev(jaran, big.id, "purchase", big.ordered, { idempotencyKey: k0 });
    expect(again.status).toBe(200);
    expect(again.body.event.pricePaid).toEqual({ known: false, reason: "price paid not entered" });
    expect((await w.pool.query("select request_sha256 from material_event where idempotency_key = $1", [k0])).rows[0].request_sha256).toMatch(/^[0-9a-f]{64}$/);
    // A purchase made before A35 had this exact hash: it hashes the old fields only.
    const sameKeyOther = await ev(jaran, big.id, "purchase", big.ordered, { idempotencyKey: k0, paidUnitPrice: "1.00" });
    expect(sameKeyOther.status).toBe(409);

    // a price paid that differs from the pricebook
    const differs = await ev(jaran, other.id, "purchase", other.ordered, { paidUnitPrice: "0.01" });
    expect(differs.status, JSON.stringify(differs.body)).toBe(201);
    expect(differs.body.event.pricePaid).toEqual({ known: true, cents: "1" });
    const reason = await ev(jaran, big.id, "purchase", 1, { paidPriceUnknownReason: "Synthetic: yard quote pending" });
    expect(reason.body.event.pricePaid).toEqual({ known: false, reason: "Synthetic: yard quote pending" });
    expect((await ev(jaran, big.id, "purchase", 1, { paidUnitPrice: "1.00", paidPriceUnknownReason: "x" })).status).toBe(400);
    expect((await ev(jaran, big.id, "delivered", 1, { paidUnitPrice: "1.00" })).status).toBe(400);
    expect((await ev(jaran, big.id, "purchase", 1, { paidUnitPrice: "0.00" })).status).toBe(400);

    const view = await draftOrder(rel.projectId);
    const o = view.lines.find((l: { id: string }) => l.id === other.id);
    expect(o.pricePaidDiffers).toBe(true);
    expect(o.unitPrice).toEqual(priced.find((l: { id: string }) => l.id === other.id).unitPrice); // the pricebook price is unchanged
    expect(o.paid).toEqual({ known: true, cents: (BigInt(other.ordered) * 1n).toString() });
    const b0 = view.lines.find((l: { id: string }) => l.id === big.id);
    expect(b0.paid.known).toBe(false); // unknown while any purchase has no price paid, never 0
    expect(b0.paid).not.toHaveProperty("cents");
    // paying exactly the pricebook price does not differ
    const sameLine = priced.find((l: { id: string }) => l.id !== big.id && l.id !== other.id);
    if (sameLine) {
      const r = await ev(jaran, sameLine.id, "purchase", sameLine.ordered, { paidUnitPrice: usd(sameLine.unitPrice.cents) });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect((await draftOrder(rel.projectId)).lines.find((l: { id: string }) => l.id === sameLine.id).pricePaidDiffers).toBe(false);
    }

    // j: no price paid for anyone without purchase.read
    // Sales, the Project manager (no grant yet) and Crew lack purchase.read: every road to a purchase is closed to them (403), and what they may
    // still read (the order, the pick list) never carries a price paid.
    const lineId = order.lines[0].id;
    let readers = 0;
    for (const m of [gabe, allen, w.crewA]) {
      const r = await mats(rel.projectId, m);
      expect([200, 403], `${m.email} GET materials`).toContain(r.status);
      if (r.status === 200) {
        // control: the body is a real one (this job's order and its lines), so the absence below is a real finding
        readers += 1;
        expect(r.body.orders.length, m.email).toBeGreaterThan(0);
        expect(r.body.orders[0].lines.length, m.email).toBeGreaterThan(0);
      }
      expect(JSON.stringify(r.body), m.email).not.toMatch(/pricePaid|paid"|purchaseRef|unitPrice/);
      for (const [name, res] of [
        ["event", await ev(m, lineId, "purchase", 1, { paidUnitPrice: "9.99" })],
        ["purchase", await post(m, `/material-orders/${order.id}/purchase`, { idempotencyKey: key("po"), occurredOn: TODAY, lines: [{ lineId, paidUnitPrice: "9.99" }] })],
        ["replay", await ev(m, lineId, "purchase", big.ordered, { idempotencyKey: k0 })],
      ] as Array<[string, { status: number; body?: unknown }]>) {
        expect(res.status, `${m.email} ${name}`).toBe(403);
        expect(JSON.stringify(res.body), `${m.email} ${name}`).not.toMatch(/pricePaid|paid"|purchaseRef|"cents"|999/);
      }
      // the pick list is material.read: where a reader gets it, it holds no price at all
      const pc = await w.fetchBytes(m, `/api/material-orders/${order.id}/pick-list.csv`);
      const pp = await w.fetchBytes(m, `/api/material-orders/${order.id}/pick-list.pdf`);
      for (const [name, res, text] of [
        ["csv", pc, pc.bytes.toString("utf8")],
        ["pdf", pp, pdfLines(new Uint8Array(pp.bytes)).map((l) => l.text).join("\n")],
      ] as const) {
        expect([200, 403], `${m.email} ${name}`).toContain(res.status);
        if (res.status === 200) expect(text.length, `${m.email} ${name} is a real document`).toBeGreaterThan(40);
        expect(text, `${m.email} ${name}`).not.toMatch(/paid|\$|9\.99|pricePaid|purchaseRef/i);
      }
    }
    expect(readers, "at least one of them can read the order, so the stripped body was really checked").toBeGreaterThan(0);
    expect((await w.pool.query("select 1 from material_event where paid_unit_cents = 999")).rowCount).toBe(0);
    const order2 = await draftOrder(rel.projectId);
    const csv = await w.fetchBytes(jaran, `/api/material-orders/${order2.id}/pick-list.csv`);
    const pdf = await w.fetchBytes(jaran, `/api/material-orders/${order2.id}/pick-list.pdf`);
    const csvText = csv.bytes.toString("utf8");
    const pickText = pdfLines(new Uint8Array(pdf.bytes)).map((l) => l.text).join("\n");
    // controls: both documents print this order's lines, so the absence below is a real finding
    expect(csv.status).toBe(200);
    expect(pdf.status).toBe(200);
    for (const l of order2.lines.slice(0, 3)) {
      expect(csvText).toContain(l.label);
      expect(pickText).toContain(l.label);
    }
    expect(csvText).not.toMatch(/paid|\$|\.01\b/i);
    expect(pickText).not.toMatch(/paid|\$/i);

    // b: deliveries, a short, a wrong item, substitutions, a return, a reorder, supplier invoice, credit and payment
    const N = BigInt(big.ordered);
    expect(N).toBeGreaterThanOrEqual(8n);
    expect((await ev(jaran, big.id, "supplier_ack", 1)).status).toBe(201);
    expect((await ev(jaran, big.id, "delivered", 2)).status).toBe(201);
    expect((await ev(jaran, big.id, "delivered_wrong", 2)).status).toBe(201);
    expect((await ev(jaran, big.id, "substitution_accepted", 1)).status).toBe(201);
    expect((await ev(jaran, big.id, "substitution_refused", 1)).status).toBe(201);
    expect((await ev(jaran, big.id, "shorted", 2)).status).toBe(201);
    const doc = await asMember(w, w.ownerA, async (c) =>
      (await c.query<{ id: string }>(
        `insert into job_document (company_id, project_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
         values (app_company_id(), $1, 'receipt', $2, $3, 'image/jpeg', 1000, $4, $3) returning id`,
        [rel.projectId, `blob/${key("b")}`, SHA, key("doc")],
      )).rows[0]!.id);
    expect((await ev(jaran, big.id, "returned", 1, { jobDocumentId: doc })).status).toBe(201);
    const ro = await post(jaran, `/material-order-lines/${big.id}/reorder`, { idempotencyKey: key("ro"), units: 2 });
    expect(ro.status, JSON.stringify(ro.body)).toBe(201);
    const sc = (body: Record<string, unknown>) => post(jaran, `/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), occurredOn: TODAY, ...body });
    const inv = await sc({ kind: "supplier_invoice", amount: "100.00" });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    expect((await sc({ kind: "supplier_credit", amount: "10.00", invoiceId: inv.body.cost?.id ?? inv.body.supplierCost?.id ?? inv.body.event?.id })).status).toBe(201);
    expect((await sc({ kind: "supplier_payment", amount: "90.00" })).status).toBe(201);

    // c: the pricebook price on the line and the quote are unchanged by all of it
    expect((await w.pool.query("select md5(row(v.*)::text) as m from estimate_version v where v.id = $1", [rel.versionId])).rows[0].m).toBe(versionBefore);
    expect((await w.pool.query("select md5(string_agg(row(l.*)::text, '|' order by l.id)) as m from material_order_line l where l.order_id = $1", [order.id])).rows[0].m).toBe(linesBefore);
  });

  it("k. a purchase-event key written before this change (the old hash, no new fields) still replays 200", async () => {
    const line = (await draftOrder(rel.projectId)).lines.find((l: { ordered: string | null }) => l.ordered !== null && BigInt(l.ordered) >= 1n);
    const k = key("legacy");
    // The hash exactly as server/materials.ts computed it on origin/main, before paidUnitCents and purchaseRef existed.
    const legacy = sha256Hex(canonicalJson({ kind: "material_event", lineId: line.id, eventKind: "purchase", units: "1", occurredOn: TODAY, note: null, jobDocumentId: null, receivedAs: null }));
    await asMember(w, jaran, (c) =>
      c.query(
        `insert into material_event (company_id, line_id, kind, units, occurred_on, idempotency_key, request_sha256)
         values (app_company_id(), $1, 'purchase', 1, $2::date, $3, $4)`,
        [line.id, TODAY, k, legacy],
      ));
    const r = await ev(jaran, line.id, "purchase", 1, { idempotencyKey: k });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.replayed).toBe(true);
    expect(r.body.event.pricePaid).toEqual({ known: false, reason: "price paid not entered" });
    expect((await w.pool.query("select 1 from material_event where idempotency_key = $1", [k])).rowCount).toBe(1);
    // a new field on the same key is a different request
    expect((await ev(jaran, line.id, "purchase", 1, { idempotencyKey: k, paidUnitPrice: "1.00" })).status).toBe(409);
  });

  it("b. Place order: one purchase event per line, replay-safe, the hold checked, only this order's lines", async () => {
    const order = await draftOrder(rel.projectId);
    const known = order.lines.filter((l: { ordered: string | null }) => l.ordered !== null);
    const target = (await w.pool.query<{ id: string }>(
      "select l.id from material_order_line l where l.order_id = $1 and l.ordered_units is not null order by l.line_key limit 2", [order.id])).rows;
    expect(target.length).toBeGreaterThan(0);
    const body = { idempotencyKey: key("po"), occurredOn: TODAY, reference: "SYN-REF-1", lines: target.map((t, i) => (i === 0 ? { lineId: t.id, paidUnitPrice: "2.50" } : { lineId: t.id, units: 1 })) };
    const r = await post(jaran, `/material-orders/${order.id}/purchase`, body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.events).toHaveLength(target.length);
    expect(r.body.events[0].pricePaid).toEqual({ known: true, cents: "250" });
    expect(r.body.events[0].purchaseRef).toBe("SYN-REF-1");
    if (target[1]) expect(r.body.events[1].pricePaid.known).toBe(false);
    const again = await post(jaran, `/material-orders/${order.id}/purchase`, body);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect((await w.pool.query("select 1 from material_event where purchase_ref = 'SYN-REF-1'")).rowCount).toBe(target.length);
    expect((await post(jaran, `/material-orders/${order.id}/purchase`, { ...body, reference: "OTHER" })).status).toBe(409);
    const foreign = (await draftOrder(held.projectId)).lines[0].id;
    expect((await post(jaran, `/material-orders/${order.id}/purchase`, { idempotencyKey: key("po"), occurredOn: TODAY, lines: [{ lineId: foreign }] })).status).toBe(400);
    expect(known.length).toBeGreaterThan(0);
    // Sales may not place an order
    expect((await post(gabe, `/material-orders/${order.id}/purchase`, { ...body, idempotencyKey: key("po") })).status).toBe(403);
  });

  it("i. a delivery notice goes to the Owner when Jaran records a delivery, never to Jaran or Crew, and holds no amount", async () => {
    const order = await draftOrder(rel.projectId);
    const line = order.lines.find((l: { ordered: string | null; fulfilment: { value: { outstanding: string; delivered: string } } }) => l.ordered !== null && BigInt(l.ordered) >= 2n && l.fulfilment.value.outstanding !== "0" && BigInt(l.fulfilment.value.outstanding) >= 1n && l.fulfilment.value.delivered === "0");
    expect(line).toBeTruthy();
    await w.pool.query("delete from notification where kind = 'material_delivery'");
    const r = await ev(jaran, line.id, "delivered", 1);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const { rows } = await w.pool.query<{ user_id: string; payload: Record<string, unknown> }>(
      "select m.user_id, n.payload from notification n join membership m on m.id = n.membership_id where n.kind = 'material_delivery'");
    const users = rows.map((x) => x.user_id);
    expect(users).toContain(w.ownerA.userId);
    expect(users).not.toContain(jaran.userId);
    expect(users).not.toContain(w.crewA.userId);
    for (const x of rows) {
      expect(x.payload).toMatchObject({ eventKind: "delivered", units: "1", projectId: rel.projectId });
      expect(JSON.stringify(x.payload)).not.toMatch(/cents|amount|price|\$/i);
    }
    // a purchase writes no delivery notice: record a real purchase on the same job and the count does not move
    const before = rows.length;
    expect(before).toBeGreaterThan(0);
    const bought = await ev(jaran, line.id, "purchase", 1);
    expect(bought.status, JSON.stringify(bought.body)).toBe(201);
    expect(bought.body.event.kind).toBe("purchase");
    expect((await w.pool.query("select 1 from notification where kind = 'material_delivery'")).rowCount).toBe(before);
  });

  it("d, g, e. costs by state stay apart; commission is no cost line; Jaran never sees contract, profit, margin, commission or an override", async () => {
    const ce = async (lineKey: string, state: string, amount: string) =>
      expect((await post(w.ownerA, `/projects/${rel.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey, state, amount })).status).toBe(201);
    await ce("a35-est", "estimated", "100.00");
    await ce("a35-com", "committed", "200.00");
    await ce("a35-inv", "invoiced", "300.00");
    await ce("a35-paid", "paid", "400.00");
    const r = await mats(rel.projectId);
    const by = r.body.costViews.byState;
    expect(Object.keys(by).sort()).toEqual(["committed", "estimated", "invoiced", "paid"]);
    expect([by.estimated.total, by.committed.total, by.invoiced.total, by.paid.total]).toEqual(["10000", "20000", "30000", "40000"]);
    expect(JSON.stringify(r.body.costViews)).not.toMatch(/"(total|sum|all)":"100000"/);
    expect(JSON.stringify(r.body.costViews)).not.toMatch(/commission/i);
    // e
    const bad = keysDeep(r.body).filter((k) => k !== "contractVersionId" && /profit|contract|margin|commission|override/i.test(k)); // contractVersionId is an id, not an amount
    expect(bad).toEqual([]);
    expect(Object.keys(r.body.jobCosts)).toEqual(expect.arrayContaining(["direct", "recorded"]));
    const owner = await mats(rel.projectId, w.ownerA);
    expect(owner.body.jobCosts.profit).toBeDefined();
    // g: a commission line does not move direct costs. First make one really exist: a seller, a schedule, a cleared deposit.
    const directOf = async (m: Member) => (await mats(rel.projectId, m)).body.jobCosts.direct;
    const ownerBefore = await directOf(w.ownerA);
    const jaranBefore = await directOf(jaran);
    expect((await w.pool.query("select 1 from commission_line where project_id = $1", [rel.projectId])).rowCount).toBe(0);
    await w.pool.query("update project set sold_by = $2 where id = $1", [rel.projectId, gabe.userId]);
    expect((await postSchedule(w, rel.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    const cleared = await pay(w, rel.agreementId, settled("3000.00", "deposit", TODAY));
    expect(cleared.status, JSON.stringify(cleared.body)).toBe(201);
    expect((await post(w.ownerA, `/projects/${rel.projectId}/commission/refresh`)).status).toBeLessThan(300);
    expect(Number((await w.pool.query("select count(*) as n from commission_line where project_id = $1", [rel.projectId])).rows[0].n)).toBeGreaterThan(0);
    expect(await directOf(w.ownerA)).toEqual(ownerBefore);
    expect(await directOf(jaran)).toEqual(jaranBefore);
    for (const m of [w.ownerA, jaran]) {
      const body = (await mats(rel.projectId, m)).body;
      expect(keysDeep(body).filter((k) => /commission/i.test(k)), m.email).toEqual([]);
      expect(JSON.stringify(body), m.email).not.toMatch(/commission/i);
    }
    expect((await post(w.ownerA, `/projects/${rel.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey: "Sales commission", state: "estimated", amount: "1.00" })).status).toBe(400);
  });

  it("f, h, n. the permit fee reads not entered until typed, is withheld from the Project manager, and prints on no customer document", async () => {
    const fee = async (m: Member, id: string) => (await mats(id, m)).body.jobCosts.permitFee;
    // The fee is typed first, before the quote is prepared or the agreement is executed, so every document made afterwards could carry it.
    const e = await executedAfter("10000.00", async (projectId) => {
      expect(JSON.stringify(await fee(jaran, projectId))).toMatch(/not entered/);
      expect(JSON.stringify(await fee(jaran, projectId))).not.toMatch(/cents/);
      const p1 = await post(jaran, `/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "yes", status: "drafted", authority: "Synthetic City" });
      expect(p1.status, JSON.stringify(p1.body)).toBe(201);
      expect(await fee(jaran, projectId)).toEqual({ known: false, reason: "permit fee not entered" });
      const p2 = await post(jaran, `/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: p1.body.permit.id, permitRequired: "yes", status: "drafted", authority: "Synthetic City", fee: FEE });
      expect(p2.status, JSON.stringify(p2.body)).toBe(201);
    });
    // positive control: the fee is on the books and the Owner and Jaran read it, so the needle below is real
    expect(await fee(jaran, e.projectId)).toEqual({ known: true, cents: "73119" });
    expect(await fee(w.ownerA, e.projectId)).toEqual({ known: true, cents: "73119" });
    expect(JSON.stringify((await mats(e.projectId, w.ownerA)).body)).toMatch(/73119/);
    // f: the Project manager with the internal-cost grant never gets it
    const row = ((await get(w.ownerA, "/members")).body as Array<{ id: string; user_id: string; revision: number }>).find((m) => m.user_id === allen.userId)!;
    expect((await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "project_manager", revision: row.revision, internalCostGrant: true })).status).toBe(200);
    const pm = (await mats(e.projectId, allen)).body;
    expect(pm.jobCosts.direct).toEqual({ withheld: true });
    expect(pm.jobCosts.recorded).toEqual({ withheld: true });
    expect(pm.jobCosts).not.toHaveProperty("permitFee");
    expect(pm.jobCosts).not.toHaveProperty("cardFee");
    expect(JSON.stringify(pm)).not.toMatch(/73119|731\.19/);

    // h, n: every customer document of the job, all made after the fee was typed
    const texts: string[] = [JSON.stringify((await get(w.ownerA, `/quote-versions/${e.versionId}`)).body), JSON.stringify(await agreementOf(w, e.projectId))];
    const pdfs = [`/quote-versions/${e.versionId}/document.pdf`, ...["contract.pdf", "notice.pdf", "execution_record.pdf"].map((f) => `/agreements/${e.agreementId}/documents/${f}`)];
    // payment documents: a schedule, a settled deposit (receipt) and an invoice
    const sched = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
    expect(sched.status, JSON.stringify(sched.body)).toBe(201);
    const paid = await pay(w, e.agreementId, settled("3000.00", "deposit", TODAY));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect((await invoice(w, e.agreementId, "progress")).status).toBe(201);
    const led = await get(w.ownerA, `/projects/${e.projectId}/payments`);
    texts.push(JSON.stringify(led.body));
    const payDocs = (led.body.documents ?? []) as Array<{ id: string }>;
    expect(payDocs.length).toBeGreaterThanOrEqual(2);
    for (const d of payDocs) pdfs.push(`/payment-documents/${d.id}/pdf`);
    // a change order, taken to acceptance
    const change = await preparedChange(w, w.ownerA, e.projectId, { total: "11200.00", kind: "price", lines: [{ text: "Skylight flashing and curb", amount: "1200.00" }] });
    await approvedChange(w, change.version.id);
    const accepted = await acceptChangeApi(w, change.version.id, await uploadedChangeReturn(w, change.version.id));
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    texts.push(JSON.stringify((await get(w.ownerA, `/quote-versions/${change.version.id}`)).body));
    pdfs.push(`/quote-versions/${change.version.id}/document.pdf`);
    // closeout: the completion certificate and the warranty document
    for (const stage of ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"]) await addPhoto(e.projectId, stage);
    const phys = await post(w.ownerA, `/projects/${e.projectId}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: await today(w) });
    expect(phys.status, JSON.stringify(phys.body)).toBe(201);
    const cert = await post(w.ownerA, `/projects/${e.projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind: "completion_certificate" });
    expect(cert.status, JSON.stringify(cert.body)).toBe(201);
    texts.push(JSON.stringify(cert.body));
    pdfs.push(`/closeout-documents/${cert.body.document.id}/document.pdf`);
    // the stored text of every quote, change-order and agreement document row, read straight from the tables
    const stored = await w.pool.query<{ t: string }>(
      `select d.document_json::text as t from estimate_document d join estimate_version v on v.id = d.version_id where v.project_id = $1
       union all select to_jsonb(a.*)::text from agreement_document a where a.agreement_id = $2`, [e.projectId, e.agreementId]);
    expect(stored.rowCount).toBeGreaterThanOrEqual(3);
    for (const r of stored.rows) texts.push(r.t);

    let opened = 0;
    for (const p of pdfs) {
      const r = await w.fetchBytes(w.ownerA, `/api${p}`);
      expect(r.status, p).toBe(200); // every document must really open, or the check would pass on nothing
      opened += 1;
      texts.push(r.bytes.toString("latin1"));
      texts.push(pdfLines(new Uint8Array(r.bytes)).map((l) => l.text).join("\n"));
    }
    expect(opened).toBe(pdfs.length);
    expect(opened).toBeGreaterThanOrEqual(8);
    // positive control: the SAME search (pdfLines) must see printed text in every one of these PDFs, and must find known printed values
    const printed = async (p: string) => pdfLines(new Uint8Array((await w.fetchBytes(w.ownerA, `/api${p}`)).bytes)).map((l) => l.text).join("\n");
    for (const p of pdfs) expect((await printed(p)).length, `${p}: pdfLines reads no text`).toBeGreaterThan(40);
    expect(await printed(`/agreements/${e.agreementId}/documents/contract.pdf`)).toMatch(/10,000\.00/); // the contract total
    expect(await printed(`/quote-versions/${e.versionId}/document.pdf`)).toMatch(/10,000\.00/);
    for (const t of texts) expect(t).not.toMatch(/731\.19|73119|731,19/);
  });

  it("h, n. no customer-document builder reads the permit fee or the card fee (source guard)", () => {
    const files = [
      "packages/domain/src/quote-document.ts", "packages/domain/src/agreement-document.ts", "packages/domain/src/change-order-document.ts",
      "packages/domain/src/closeout-document.ts", "packages/domain/src/payment-document.ts",
      "server/quote-pdf.ts", "server/agreement-pdf.ts", "server/change-order-pdf.ts", "server/change-orders.ts", "server/closeout-pdf.ts", "server/closeout-documents.ts", "server/payment-pdf.ts",
    ];
    for (const f of files) expect(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"), f).not.toMatch(/fee_cents|permitFee|permit_fee|card_?fee|PERMIT_FEE/i);
  });
});
