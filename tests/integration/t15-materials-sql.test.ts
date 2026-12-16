import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, attemptWithMessage, backdateExecution, agreementOf, prepareAgreement } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { asMember, executedAgreement, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { acceptChange, dropExecutionDraft, md5Rows, rawApproveChange, rawChangeVersion, t15World } from "./t15-sql-helpers";

// T15 (C.7, CG6, CG7, CG14; FX06, FX08): materials and costs at the database layer, migration 030. Raw SQL as
// rooftec_app under the signed tenant context. Expected numbers come from the golden fixtures. Synthetic values only.

const fixture = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../fixtures/golden/${name}`, import.meta.url)), "utf8"));
const FX08 = fixture("fx08-supplier-exceptions.json");
const FX06 = fixture("fx06-material-order.json");
const fx08 = (id: string) => FX08.cases.find((c: { id: string }) => c.id === id);

interface FxEvent { kind: string; units: string }
const SHA = createHash("sha256").update("synthetic").digest("hex");
const k = () => `mat-${randomUUID()}`;

class Rollback {
  constructor(readonly value: unknown) {}
}

const ORDER_SQL = `insert into material_order (company_id, project_id, agreement_id, contract_version_id, supplier_id, fulfilment, source, change_version_id, warnings, idempotency_key, request_sha256)
  select app_company_id(), coalesce($10::uuid, a.project_id), a.id, coalesce($2::uuid, agreement_contract_version(a.company_id, a.id)), $3::uuid, $4, $5, $6::uuid,
         coalesce($7::jsonb, (select v.warnings from estimate_version v where v.id = agreement_contract_version(a.company_id, a.id))), $8, $9
    from agreement a where a.id = $1 returning id`;
const LINE_SQL = `insert into material_order_line (company_id, order_id, line_key, label, unit, ordered_units, quantity_unknown_reason, unit_cents, price_unknown_reason, reorder_of_line_id)
  values (app_company_id(), $1, $2, $3, 'bundle', $4::bigint, $5, $6::bigint, $7, $8::uuid) returning id`;
// The agreements are written in Central time (CLK-1), and a material day is between the executed day and today there.
const TODAY = "(now() at time zone 'America/Chicago')::date";
const EVENT_SQL = `insert into material_event (company_id, line_id, kind, units, job_document_id, occurred_on, idempotency_key, request_sha256)
  values (app_company_id(), $1, $2, $3::bigint, $4::uuid, ${TODAY}, $5, $6) returning id`;
const COST_SQL = `insert into supplier_cost_event (company_id, order_id, kind, amount_cents, invoice_id, occurred_on, idempotency_key, request_sha256)
  values (app_company_id(), $1, $2, $3::bigint, $4::uuid, ${TODAY}, $5, $6) returning id`;
const ENTRY_SQL = `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, unknown_reason, paid_reference, idempotency_key, request_sha256)
  values (app_company_id(), $1, $2, 'materials', $3, $4::bigint, $5, $6, $7, $8) returning id`;
const SUPPLIER_SQL = `insert into supplier (company_id, name, kind, store_ref, idempotency_key, request_sha256)
  values (app_company_id(), $1, $2, $3, $4, $5) returning id`;

interface OrderOpts {
  contractVersionId?: string | null;
  supplierId?: string | null;
  fulfilment?: string;
  source?: string;
  changeVersionId?: string | null;
  warnings?: string | null;
  key?: string;
  projectId?: string | null;
}

describe.skipIf(!hasDatabase)("T15: materials and costs in SQL (migration 030)", () => {
  let w: World;
  let rel: ExecutedAgreement; // hold released
  let held: ExecutedAgreement; // hold not released
  let comm: ExecutedAgreement; // committed draft, change order
  let commOrder: string;
  let commLine: string;
  let relDoc: string; // a committed receipt on rel's project, for the fixtures' returned events
  const owner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  async function scratch<T>(fn: (c: pg.PoolClient) => Promise<T>, as: Member = w.ownerA): Promise<T> {
    try {
      await asMember(w, as, async (c) => {
        throw new Rollback(await fn(c));
      });
    } catch (error) {
      if (error instanceof Rollback) return error.value as T;
      throw error;
    }
    throw new Error("unreachable");
  }
  const attempt = (c: pg.PoolClient, sql: string, params: unknown[]) => attemptWithMessage(c, sql, params);

  const mkOrder = async (c: pg.PoolClient, e: ExecutedAgreement, o: OrderOpts = {}) => {
    const source = o.source ?? "execution_draft";
    const rows = await c.query<{ id: string }>(ORDER_SQL, orderParams(e, o, source));
    return rows.rows[0]!.id;
  };
  const orderParams = (e: ExecutedAgreement, o: OrderOpts, source = o.source ?? "execution_draft") => [
    e.agreementId, o.contractVersionId ?? null, o.supplierId ?? null, o.fulfilment ?? "pickup", source, o.changeVersionId ?? null,
    o.warnings === undefined ? (source === "reorder" ? "[]" : null) : o.warnings, o.key ?? (source === "execution_draft" ? `order:${e.agreementId}` : k()), SHA, o.projectId ?? null,
  ];
  const lineParams = (orderId: string, o: { key?: string; units?: string | null; reason?: string | null; cents?: string | null; priceReason?: string | null; of?: string | null } = {}) => [
    orderId, o.key ?? `line-${randomUUID().slice(0, 8)}`, "Synthetic shingles", o.units === undefined ? "84" : o.units, o.reason ?? null,
    o.cents === undefined ? "3500" : o.cents, o.priceReason ?? null, o.of ?? null,
  ];
  const mkLine = async (c: pg.PoolClient, orderId: string, o: Parameters<typeof lineParams>[1] = {}) => (await c.query<{ id: string }>(LINE_SQL, lineParams(orderId, o))).rows[0]!.id;
  const eventParams = (lineId: string, kind: string, units: string | bigint, doc: string | null = null, key = k()) => [lineId, kind, units.toString(), doc, key, SHA];
  const mkEvent = async (c: pg.PoolClient, lineId: string, kind: string, units: string | bigint, doc: string | null = null) =>
    (await c.query<{ id: string }>(EVENT_SQL, eventParams(lineId, kind, units, doc))).rows[0]!.id;
  const tryEvent = (c: pg.PoolClient, lineId: string, kind: string, units: string | bigint, doc: string | null = null) =>
    attempt(c, EVENT_SQL, eventParams(lineId, kind, units, doc));
  const mkDoc = async (c: pg.PoolClient, projectId: string) =>
    (await c.query<{ id: string }>(
      `insert into job_document (company_id, project_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
       values (app_company_id(), $1, 'receipt', $2, $3, 'image/jpeg', 1000, $4, $3) returning id`,
      [projectId, `blob/${randomUUID()}`, SHA, k()],
    )).rows[0]!.id;
  const fulfilment = async (c: pg.PoolClient, lineId: string) =>
    (await c.query(
      `select ordered::text, delivered::text, delivered_wrong::text, shorted::text, cancelled::text, substitution_accepted::text, substitution_refused::text,
              returned::text, reordered::text, fulfilled::text, pending_substitution::text, outstanding::text, reorderable::text
         from line_fulfilment(app_company_id(), $1)`, [lineId])).rows[0] as Record<string, string | null>;
  const code = (s: string) => s.replace(/^(\w+): ([a-z_0-9]+)?.*$/s, "$1 $2");

  beforeAll(async () => {
    w = await t15World("t15mat");
    rel = await executedAgreement(w);
    await backdateExecution(w, rel.agreementId, 30);
    const page = await agreementOf(w, rel.projectId);
    const released = await w.request(w.ownerA, "POST", `/api/agreements/${rel.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(released.status, JSON.stringify(released.body)).toBe(200);
    relDoc = await owner((c) => mkDoc(c, rel.projectId));
    held = await executedAgreement(w);
    comm = await executedAgreement(w);
    // The change-order and supplier-cost tests buy material, so that agreement's hold is released too (A11: purchases wait for the hold).
    await backdateExecution(w, comm.agreementId, 30);
    const commPage = await agreementOf(w, comm.projectId);
    const commReleased = await w.request(w.ownerA, "POST", `/api/agreements/${comm.agreementId}/release-hold`, { revision: commPage.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(commReleased.status, JSON.stringify(commReleased.body)).toBe(200);
    // Execute writes the one execution draft per agreement since stage 3; these tests write their own drafts in raw SQL.
    for (const e of [rel, held, comm]) expect(await dropExecutionDraft(w, e.agreementId)).toBe(1);
  }, 240_000);
  afterAll(async () => {
    await w?.close();
  });

  it("1: one execution draft per agreement; reorder and change orders are not limited that way", async () => {
    const out = await scratch(async (c) => {
      const first = await mkOrder(c, rel);
      const second = await attempt(c, ORDER_SQL, orderParams(rel, { key: k() }));
      const sameKey = await attempt(c, ORDER_SQL, orderParams(rel, {}));
      const reorder1 = await mkOrder(c, rel, { source: "reorder" });
      const reorder2 = await mkOrder(c, rel, { source: "reorder" });
      return { first, second, sameKey, two: reorder1 !== reorder2 };
    });
    expect(out.first).toMatch(/^[0-9a-f-]{36}$/);
    expect(out.second).toMatch(/^23505: .*material_order_one_draft/);
    expect(out.sameKey).toMatch(/^23505: /);
    expect(out.two).toBe(true);
  });

  it("2: an order on an agreement that is not executed, or on another project, is refused", async () => {
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const out = await scratch(async (c) => ({
      notExecuted: await attempt(c, ORDER_SQL, orderParams({ ...rel, agreementId: ag.id }, { contractVersionId: p.versionId, warnings: "[]" })),
      otherProject: await attempt(c, ORDER_SQL, orderParams(rel, { projectId: held.projectId })),
    }));
    expect(out.notExecuted).toMatch(/^RT409: not_executed: /);
    expect(out.otherProject).toMatch(/^23514: /);
  });

  it("3: a contract_version_id that is not the agreement's current contract version is contract_version_moved", async () => {
    const out = await scratch(async (c) => ({
      wrong: await attempt(c, ORDER_SQL, orderParams(rel, { contractVersionId: randomUUID() })),
      right: await attempt(c, ORDER_SQL, orderParams(rel, {})),
    }));
    expect(out.wrong).toMatch(/^RT409: contract_version_moved: /);
    expect(out.right).toBe("no error");
  });

  it("4: FX06: the draft's warnings equal the version's, are never edited, and carry nothing to acknowledge", async () => {
    const out = await scratch(async (c) => {
      const vw = (await c.query<{ warnings: unknown[] }>("select warnings from estimate_version where id = $1", [rel.versionId])).rows[0]!.warnings;
      const id = await mkOrder(c, rel);
      const stored = (await c.query<{ warnings: unknown[] }>("select warnings from material_order where id = $1", [id])).rows[0]!.warnings;
      const bad = ["[]", '[{"code":"invented"}]', JSON.stringify([...vw].reverse()), JSON.stringify([...vw, vw[0]])];
      const refused: string[] = [];
      for (const b of bad) {
        if (b === JSON.stringify(vw)) continue;
        refused.push(await attempt(c, ORDER_SQL, orderParams(rel, { warnings: b, key: k() })));
      }
      const notArray = await attempt(c, ORDER_SQL, orderParams(rel, { warnings: '{"a":1}', key: k() }));
      const reorderWithWarnings = await attempt(c, ORDER_SQL, orderParams(rel, { source: "reorder", warnings: JSON.stringify(vw) }));
      return { vw, stored, refused, notArray, reorderWithWarnings };
    });
    expect(out.vw.length).toBeGreaterThan(0);
    expect(out.stored).toEqual(out.vw);
    for (const r of out.refused) expect(r, r).toMatch(/^42501: /);
    expect(out.notArray).toMatch(/^42501: /); // the warnings guard answers before the jsonb_typeof check, which stays as its backstop
    expect(out.reorderWithWarnings).toMatch(/^42501: /);
    const keyPattern = new RegExp(FX06.expect.noKeyMatching);
    const keys = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keys) : v && typeof v === "object" ? Object.entries(v).flatMap(([a, b]) => [a, ...keys(b)]) : []);
    expect(keys(out.stored).filter((x) => keyPattern.test(x))).toEqual([]);
  });

  it("5: a line written in a later transaction is 42501; an order with lines commits (the committed world used below)", async () => {
    const made = await owner(async (c) => {
      const orderId = await mkOrder(c, comm);
      const lineId = await mkLine(c, orderId, { key: "shingles", units: "84" });
      await mkLine(c, orderId, { key: "starter", units: null, reason: "QTY-3: waste factor unset for starter", cents: null, priceReason: "MAT-7: price freshness unknown" });
      await mkEvent(c, lineId, "delivered", "70");
      return { orderId, lineId };
    });
    commOrder = made.orderId;
    commLine = made.lineId;
    const later = await owner((c) => attemptWithMessage(c, () => mkLine(c, commOrder, { key: "late" })));
    expect(later).toMatch(/^42501: .*written with their order/);
  });

  it("6: line shape: units or a reason, price or a reason, positive numbers", async () => {
    const out = await scratch(async (c) => {
      const o = await mkOrder(c, rel);
      const t = (p: Parameters<typeof lineParams>[1]) => attempt(c, LINE_SQL, lineParams(o, p));
      return {
        both: await t({ units: "5", reason: "QTY-3: x" }),
        neither: await t({ units: null }),
        zero: await t({ units: "0" }),
        priceBoth: await t({ cents: "100", priceReason: "MAT-7: x" }),
        priceNeither: await t({ cents: null }),
        priceZero: await t({ cents: "0" }),
        unknown: await t({ units: null, reason: "QTY-3: waste unset", cents: null, priceReason: "MAT-7: stale" }),
      };
    });
    for (const key of ["both", "neither", "zero", "priceBoth", "priceNeither", "priceZero"] as const) expect(out[key], key).toMatch(/^23514: /);
    expect(out.unknown).toBe("no error");
  });

  const fixtureRun = async (c: pg.PoolClient, o: string, events: FxEvent[], ordered = "84") => {
    const line = await mkLine(c, o, { units: ordered });
    for (const e of events) await mkEvent(c, line, e.kind, e.units, e.kind === "returned" ? relDoc : null);
    return { line };
  };
  const reorderTry = async (c: pg.PoolClient, line: string, units: string) => {
    const ro = await mkOrder(c, rel, { source: "reorder" });
    return attempt(c, LINE_SQL, lineParams(ro, { units, of: line }));
  };

  it("7: FX08-1: 70 of 84 delivered leaves 14 outstanding and nothing reorderable; a reorder of 1 is refused", async () => {
    const f = fx08("FX08-1");
    const out = await scratch(async (c) => {
      const { line } = await fixtureRun(c, await mkOrder(c, rel), f.events, f.ordered);
      return { f: await fulfilment(c, line), reorder: await reorderTry(c, line, f.expect.reorder[0].units) };
    });
    expect(out.f).toMatchObject({ ordered: "84", fulfilled: f.expect.fulfilled, outstanding: f.expect.outstanding, reorderable: f.expect.reorderable, reordered: "0" });
    expect(out.reorder).toMatch(/^RT409: reorder_exceeds_unfulfilled: /);
  });

  it("8: FX08-2: after 4 shorted, 10 outstanding and 4 reorderable; a reorder of 4 is allowed and of 5 refused", async () => {
    const f = fx08("FX08-2");
    const out = await scratch(async (c) => {
      const { line } = await fixtureRun(c, await mkOrder(c, rel), f.events, f.ordered);
      // the four actually written: the original line then shows them reordered, and a second reorder has nothing left
      const f0 = await fulfilment(c, line);
      const four = await reorderTry(c, line, "4");
      const five = await reorderTry(c, line, "5");
      const ro = await mkOrder(c, rel, { source: "reorder" });
      await mkLine(c, ro, { units: "4", of: line });
      return { f: f0, four, five, after: await fulfilment(c, line), more: await reorderTry(c, line, "1") };
    });
    expect(out.f).toMatchObject({ fulfilled: f.expect.fulfilled, outstanding: f.expect.outstanding, reorderable: f.expect.reorderable });
    expect(out.four).toBe("no error");
    expect(out.five).toMatch(/^RT409: reorder_exceeds_unfulfilled: /);
    expect(out.after).toMatchObject({ reordered: "4", reorderable: "0", outstanding: "10" });
    expect(out.more).toMatch(/^RT409: reorder_exceeds_unfulfilled: /);
    const multi = await scratch(async (c) => {
      const { line } = await fixtureRun(c, await mkOrder(c, rel), f.events, f.ordered);
      const ro = await mkOrder(c, rel, { source: "reorder" });
      // two lines in one statement: the second sees the first (3 + 2 > 4)
      return attempt(
        c,
        `insert into material_order_line (company_id, order_id, line_key, label, unit, ordered_units, unit_cents, reorder_of_line_id)
         values (app_company_id(), $1, 'a', 'Synthetic', 'bundle', 3, 3500, $2), (app_company_id(), $1, 'b', 'Synthetic', 'bundle', 2, 3500, $2)`,
        [ro, line],
      );
    });
    expect(multi).toMatch(/^RT409: reorder_exceeds_unfulfilled: /);
  });

  it("9: FX08-3: wrong-colour deliveries wait for a decision; acceptance fulfils them; the refusals are RT409", async () => {
    const f = fx08("FX08-3");
    const out = await scratch(async (c) => {
      const o = await mkOrder(c, rel);
      const a = await fixtureRun(c, o, f.events, f.ordered);
      const first = await fulfilment(c, a.line);
      const b = await fixtureRun(c, o, f.then.events, f.ordered);
      const second = await fulfilment(c, b.line);
      const refused: string[] = [];
      for (const r of f.refused) refused.push(await runRefused(c, o, r.events, f.ordered));
      return { first, second, refused };
    });
    expect(out.first).toMatchObject({ fulfilled: f.expect.fulfilled, outstanding: f.expect.outstanding, pending_substitution: f.expect.pendingSubstitution });
    expect(out.second).toMatchObject({ fulfilled: f.then.expect.fulfilled, outstanding: f.then.expect.outstanding, pending_substitution: f.then.expect.pendingSubstitution });
    expect(out.refused.map(code)).toEqual(f.refused.map((r: { code: string }) => `RT409 ${r.code}`));
  });

  /** Applies the events on a fresh line (a draft order of its own); the last one's outcome is returned. */
  async function runRefused(c: pg.PoolClient, o: string, events: FxEvent[], ordered: string): Promise<string> {
    await c.query("savepoint run_refused");
    try {
      const line = await mkLine(c, o, { units: ordered });
      for (const e of events.slice(0, -1)) await mkEvent(c, line, e.kind, e.units, e.kind === "returned" ? relDoc : null);
      const last = events[events.length - 1]!;
      return await tryEvent(c, line, last.kind, last.units, last.kind === "returned" ? relDoc : null);
    } catch (error) {
      const e = error as { code?: string; message?: string };
      return `${e.code}: ${e.message}`;
    } finally {
      await c.query("rollback to savepoint run_refused");
    }
  }

  for (const id of ["FX08-3r", "FX08-3s"] as const) {
    it(`10: ${id}: a return or a refused substitution reopens units; redelivery closes them; a short makes them reorderable`, async () => {
      const f = fx08(id);
      const out = await scratch(async (c) => {
        const o = await mkOrder(c, rel);
        const a = await fixtureRun(c, o, f.events, f.ordered);
        const base = await fulfilment(c, a.line);
        const r = await fixtureRun(c, o, f.redeliver.events, f.ordered);
        const redelivered = await fulfilment(c, r.line);
        const s = await fixtureRun(c, o, f.shortThenReorder.events, f.ordered);
        const shorted = await fulfilment(c, s.line);
        const reorders: string[] = [];
        for (const x of f.shortThenReorder.reorder) reorders.push(await reorderTry(c, s.line, x.units));
        const refused: string[] = [];
        for (const x of f.refused) refused.push(await runRefused(c, o, x.events, f.ordered));
        return { base, redelivered, shorted, reorders, refused };
      });
      expect(out.base).toMatchObject({ fulfilled: f.expect.fulfilled, outstanding: f.expect.outstanding, reorderable: f.expect.reorderable });
      expect(out.redelivered).toMatchObject({ fulfilled: f.redeliver.expect.fulfilled, outstanding: f.redeliver.expect.outstanding, reorderable: f.redeliver.expect.reorderable });
      expect(out.shorted).toMatchObject({ fulfilled: f.shortThenReorder.expect.fulfilled, outstanding: f.shortThenReorder.expect.outstanding, reorderable: f.shortThenReorder.expect.reorderable });
      expect(out.reorders[0]).toBe("no error");
      expect(out.reorders[1]).toMatch(/^RT409: reorder_exceeds_unfulfilled: /);
      expect(out.refused.map(code)).toEqual(f.refused.map((x: { code: string }) => `RT409 ${x.code}`));
    });
  }

  it("11: over_fulfilled, return_exceeds_delivered and substitution_exceeds_wrong, and a return needs a job document of the project", async () => {
    const out = await scratch(async (c) => {
      const o = await mkOrder(c, rel);
      const line = await mkLine(c, o);
      await mkEvent(c, line, "delivered", "70");
      const over = await tryEvent(c, line, "delivered_wrong", "15");
      const overShort = await tryEvent(c, line, "shorted", "15");
      const overCancel = await tryEvent(c, line, "cancelled_by_supplier", "15");
      const ret = await tryEvent(c, line, "returned", "71");
      await mkEvent(c, line, "delivered_wrong", "4");
      const sub = await tryEvent(c, line, "substitution_accepted", "5");
      const doc = await mkDoc(c, rel.projectId);
      const otherDoc = await mkDoc(c, held.projectId);
      const noDoc = await tryEvent(c, line, "returned", "1");
      const wrongDoc = await tryEvent(c, line, "returned", "1", otherDoc);
      const okReturn = await tryEvent(c, line, "returned", "1", doc);
      const docOnDelivery = await tryEvent(c, line, "supplier_ack", "1", otherDoc);
      const zero = await tryEvent(c, line, "delivered", "0");
      const badKind = await tryEvent(c, line, "lost", "1");
      return { over, overShort, overCancel, ret, sub, noDoc, wrongDoc, okReturn, docOnDelivery, zero, badKind };
    });
    expect(out.over).toMatch(/^RT409: over_fulfilled: /);
    expect(out.overShort).toMatch(/^RT409: over_fulfilled: /);
    expect(out.overCancel).toMatch(/^RT409: over_fulfilled: /);
    expect(out.ret).toMatch(/^RT409: return_exceeds_delivered: /);
    expect(out.sub).toMatch(/^RT409: substitution_exceeds_wrong: /);
    // Gates 3 (migration 366): the table's check became the guard's own refusal, which an acknowledged warning lets through (materials-warnings.test.ts).
    expect(out.noDoc).toMatch(/^23514: a return names its document/);
    expect(out.wrongDoc).toMatch(/^23514: /);
    expect(out.okReturn).toBe("no error");
    expect(out.docOnDelivery).toMatch(/^23514: /);
    expect(out.zero).toMatch(/^23514: /);
    expect(out.badKind).toMatch(/^23514: /);
  });

  it("12: a purchase is RT409 order_hold until the hold is released, and allowed after; other events are not held", async () => {
    const out = await scratch(async (c) => {
      const hO = await mkOrder(c, held);
      const hLine = await mkLine(c, hO);
      const rO = await mkOrder(c, rel);
      const rLine = await mkLine(c, rO);
      return {
        heldPurchase: await tryEvent(c, hLine, "purchase", "84"),
        heldAck: await tryEvent(c, hLine, "supplier_ack", "84"),
        heldDelivered: await tryEvent(c, hLine, "delivered", "10"),
        releasedPurchase: await tryEvent(c, rLine, "purchase", "84"),
      };
    });
    expect(out.heldPurchase).toMatch(/^RT409: order_hold: /);
    expect(out.heldAck).toBe("no error");
    expect(out.heldDelivered).toBe("no error");
    expect(out.releasedPurchase).toBe("no error");
  });

  it("13: a line with an unknown quantity takes no event (quantity_unknown); its order's outstanding units are unknown, never 0", async () => {
    const out = await scratch(async (c) => {
      const o = await mkOrder(c, rel);
      const known = await mkLine(c, o, { units: "84" });
      const unknown = await mkLine(c, o, { units: null, reason: "QTY-3: waste factor unset", cents: null, priceReason: "MAT-7: price freshness unknown" });
      return {
        event: await tryEvent(c, unknown, "delivered", "1"),
        ack: await tryEvent(c, unknown, "supplier_ack", "1"),
        f: await fulfilment(c, unknown),
        outstanding: (await c.query("select order_outstanding_units(app_company_id(), $1) as n", [o])).rows[0].n,
        pending: (await c.query("select order_pending_substitution(app_company_id(), $1)::text as n", [o])).rows[0].n,
        knownF: await fulfilment(c, known),
      };
    });
    expect(out.event).toMatch(/^RT409: quantity_unknown: /);
    expect(out.ack).toMatch(/^RT409: quantity_unknown: /);
    expect(out.f).toMatchObject({ ordered: null, fulfilled: null, outstanding: null, reorderable: null });
    expect(out.outstanding).toBeNull();
    expect(out.pending).toBe("0");
    expect(out.knownF).toMatchObject({ outstanding: "84" });
  });

  it("14: order_outstanding_units and order_pending_substitution sum the lines", async () => {
    const out = await scratch(async (c) => {
      const o = await mkOrder(c, rel);
      const a = await mkLine(c, o, { units: "84" });
      const b = await mkLine(c, o, { units: "10" });
      await mkEvent(c, a, "delivered", "70");
      await mkEvent(c, b, "delivered_wrong", "4");
      const q = async (fn: string) => (await c.query(`select ${fn}(app_company_id(), $1)::text as n`, [o])).rows[0].n as string | null;
      const empty = await mkOrder(c, rel, { source: "reorder" });
      return { outstanding: await q("order_outstanding_units"), pending: await q("order_pending_substitution"), empty: (await c.query("select order_outstanding_units(app_company_id(), $1)::text as n", [empty])).rows[0].n };
    });
    expect(out).toEqual({ outstanding: "24", pending: "4", empty: "0" });
  });

  it("15: reorder lines: only on a reorder order, naming a line of the same agreement", async () => {
    const out = await scratch(async (c) => {
      const o = await mkOrder(c, rel);
      const line = await mkLine(c, o);
      await mkEvent(c, line, "delivered", "70");
      await mkEvent(c, line, "shorted", "14");
      const ro = await mkOrder(c, rel, { source: "reorder" });
      const unknownLineOrder = await mkOrder(c, rel, { source: "reorder" });
      const unk = await mkLine(c, o, { units: null, reason: "QTY-3: x", cents: null, priceReason: "MAT-7: x" });
      return {
        reorderInDraft: await attempt(c, LINE_SQL, lineParams(o, { units: "1", of: line })),
        plainInReorder: await attempt(c, LINE_SQL, lineParams(ro, { units: "1" })),
        otherAgreement: await attempt(c, LINE_SQL, lineParams(ro, { units: "1", of: commLine })),
        unknownUnits: await attempt(c, LINE_SQL, lineParams(ro, { units: null, reason: "QTY-3: x", cents: "100", of: line })),
        ofUnknown: await attempt(c, LINE_SQL, lineParams(unknownLineOrder, { units: "1", of: unk })),
        ok: await attempt(c, LINE_SQL, lineParams(ro, { units: "14", of: line })),
      };
    });
    expect(out.reorderInDraft).toMatch(/^23514: /);
    expect(out.plainInReorder).toMatch(/^23514: /);
    expect(out.otherAgreement).toMatch(/^23514: /);
    expect(out.unknownUnits).toMatch(/^23514: /);
    expect(out.ofUnknown).toMatch(/^RT409: quantity_unknown: /);
    expect(out.ok).toBe("no error");
  });

  it("16: suppliers: store 3192 refused, revisioned update, the update grant is exactly the eight columns", async () => {
    const out = await scratch(async (c) => ({
      store3192: await attempt(c, SUPPLIER_SQL, ["Synthetic Lumber", "menards", "3192", k(), SHA]),
      kind: await attempt(c, SUPPLIER_SQL, ["Synthetic Lumber", "warehouse", null, k(), SHA]),
      blank: await attempt(c, SUPPLIER_SQL, ["", "local", null, k(), SHA]),
      ok: await attempt(c, SUPPLIER_SQL, ["Synthetic Lumber", "menards", "3190", k(), SHA]),
    }));
    // Gates 3 (migration 367): the check became the supplier guard's refusal, which an acknowledged warning lets through (materials-warnings.test.ts).
    expect(out.store3192).toMatch(/^23514: store 3192 is not used for orders/);
    expect(out.kind).toMatch(/^23514: /);
    expect(out.blank).toMatch(/^23514: /);
    expect(out.ok).toBe("no error");
    const id = await owner(async (c) => (await c.query<{ id: string }>(SUPPLIER_SQL, ["Synthetic Roofing Supply", "local", null, k(), SHA])).rows[0]!.id);
    const upd = await owner(async (c) => (await c.query("update supplier set phone = '605-555-0100', note = 'Synthetic' where id = $1 returning revision, updated_at >= created_at as ok", [id])).rows[0]);
    expect(upd).toEqual({ revision: 2, ok: true });
    const bad = await scratch(async (c) => ({
      store: await attempt(c, "update supplier set store_ref = '3192' where id = $1", [id]),
      createdBy: await attempt(c, "update supplier set created_by = created_by where id = $1", [id]),
      company: await attempt(c, "update supplier set company_id = company_id where id = $1", [id]),
      key: await attempt(c, "update supplier set idempotency_key = 'changed-key-0001' where id = $1", [id]),
      del: await attempt(c, "delete from supplier where id = $1", [id]),
      truncate: await attempt(c, "truncate supplier", []),
      estimator: await asMember(w, w.estimatorA, (e) => attempt(e, "update supplier set note = 'x' where id = $1", [id])),
      crew: await asMember(w, w.crewA, (e) => attempt(e, "update supplier set note = 'x' where id = $1", [id])),
      estimatorInsert: await asMember(w, w.estimatorA, (e) => attempt(e, SUPPLIER_SQL, ["Synthetic", "local", null, k(), SHA])),
    }));
    expect(bad.store).toMatch(/^23514: /);
    for (const key of ["createdBy", "company", "key", "del", "truncate", "estimator", "crew", "estimatorInsert"] as const) expect(bad[key], key).toMatch(/^42501: /);
    const cols = (await w.pool.query<{ column_name: string }>(
      "select column_name from information_schema.column_privileges where table_name = 'supplier' and grantee = 'rooftec_app' and privilege_type = 'UPDATE' order by 1",
    )).rows.map((r) => r.column_name);
    expect(cols).toEqual(["active", "address_line", "kind", "name", "note", "phone", "store_ref", "email"].sort());
    const tablePriv = (await w.pool.query<{ p: string }>("select privilege_type as p from information_schema.table_privileges where table_name = 'supplier' and grantee = 'rooftec_app' order by 1")).rows.map((r) => r.p);
    expect(tablePriv).toEqual(["INSERT", "SELECT"]);
  });

  it("17: supplier cost: FX08-4 net 380000; credits never pass the invoice; no customer money row changes", async () => {
    const f = fx08("FX08-4");
    const scope = async (c: pg.PoolClient) =>
      Promise.all([
        md5Rows(c, "select * from payment_schedule where agreement_id = $1", [comm.agreementId]),
        md5Rows(c, "select * from installment where agreement_id = $1", [comm.agreementId]),
        md5Rows(c, "select * from payment_event where agreement_id = $1", [comm.agreementId]),
        md5Rows(c, "select * from payment_document where agreement_id = $1", [comm.agreementId]),
        md5Rows(c, "select * from estimate_version where project_id = $1", [comm.projectId]),
      ]);
    await owner((c) => rawSchedule(c, { agreementId: comm.agreementId, amounts: splitThree(comm.totalCents) }));
    const before = await owner(scope);
    expect((await owner((c) => c.query("select count(*)::int as n from installment where agreement_id = $1", [comm.agreementId]))).rows[0].n).toBe(3);
    const ids: Record<string, string> = {};
    const made = await owner(async (c) => {
      for (const e of f.supplierEvents as Array<{ id: string; kind: string; amount: string; invoiceId: string | null }>) {
        ids[e.id] = (await c.query<{ id: string }>(COST_SQL, [commOrder, e.kind, e.amount, e.invoiceId === null ? null : ids[e.invoiceId], k(), SHA])).rows[0]!.id;
      }
      return (await c.query<{ invoiced: string; credited: string; net: string; paid: string }>(
        `select coalesce(sum(amount_cents) filter (where kind = 'supplier_invoice'), 0)::text as invoiced,
                coalesce(sum(amount_cents) filter (where kind = 'supplier_credit'), 0)::text as credited,
                (coalesce(sum(amount_cents) filter (where kind = 'supplier_invoice'), 0) - coalesce(sum(amount_cents) filter (where kind = 'supplier_credit'), 0))::text as net,
                coalesce(sum(amount_cents) filter (where kind = 'supplier_payment'), 0)::text as paid
           from supplier_cost_event where order_id = $1`, [commOrder])).rows[0]!;
    });
    expect(made).toEqual(f.expect);
    const out = await scratch(async (c) => ({
      second: await attempt(c, COST_SQL, [commOrder, "supplier_credit", "380001", ids.i1, k(), SHA]),
      exact: await attempt(c, COST_SQL, [commOrder, "supplier_credit", "380000", ids.i1, k(), SHA]),
      single: await attempt(c, COST_SQL, [commOrder, "supplier_credit", f.refused[0].events[1].amount, ids.i1, k(), SHA]),
      noInvoice: await attempt(c, COST_SQL, [commOrder, "supplier_credit", "100", null, k(), SHA]),
      invoiceNamesInvoice: await attempt(c, COST_SQL, [commOrder, "supplier_invoice", "100", ids.i1, k(), SHA]),
      creditNamesCredit: await attempt(c, COST_SQL, [commOrder, "supplier_credit", "100", ids.c1, k(), SHA]),
      zero: await attempt(c, COST_SQL, [commOrder, "supplier_invoice", "0", null, k(), SHA]),
      otherOrder: await (async () => {
        const o = await mkOrder(c, rel);
        return attempt(c, COST_SQL, [o, "supplier_credit", "100", ids.i1, k(), SHA]);
      })(),
    }));
    expect(out.second).toMatch(/^RT409: credit_exceeds_invoice: /);
    expect(out.exact).toBe("no error");
    expect(out.single).toMatch(/^RT409: credit_exceeds_invoice: /);
    expect(out.noInvoice).toMatch(/^23514: /);
    expect(out.invoiceNamesInvoice).toMatch(/^23514: /);
    expect(out.creditNamesCredit).toMatch(/^23514: /);
    expect(out.zero).toMatch(/^23514: /);
    expect(out.otherOrder).toMatch(/^23514: /);
    expect(await owner(scope)).toEqual(before);
  });

  it("18: cost_entry: posts only to its own project; an amount or a named reason; a reference only when paid", async () => {
    const out = await scratch(async (c) => {
      const p = rel.projectId;
      return {
        ok: await attempt(c, ENTRY_SQL, [p, p, "committed", "12000", null, null, k(), SHA]),
        other: await attempt(c, ENTRY_SQL, [p, held.projectId, "committed", "12000", null, null, k(), SHA]),
        unknownOk: await attempt(c, ENTRY_SQL, [p, p, "estimated", null, "MAT-7: price freshness unknown", null, k(), SHA]),
        both: await attempt(c, ENTRY_SQL, [p, p, "estimated", "100", "MAT-7: x", null, k(), SHA]),
        neither: await attempt(c, ENTRY_SQL, [p, p, "estimated", null, null, null, k(), SHA]),
        zero: await attempt(c, ENTRY_SQL, [p, p, "estimated", "0", null, null, k(), SHA]),
        refUnpaid: await attempt(c, ENTRY_SQL, [p, p, "invoiced", "100", null, "check 1001", k(), SHA]),
        refPaid: await attempt(c, ENTRY_SQL, [p, p, "paid", "100", null, "check 1001", k(), SHA]),
        state: await attempt(c, ENTRY_SQL, [p, p, "settled", "100", null, null, k(), SHA]),
      };
    });
    expect(out.ok).toBe("no error");
    expect(out.other).toMatch(/^23514: .*posts_to_not_allowed/);
    expect(out.unknownOk).toBe("no error");
    for (const key of ["both", "neither", "zero", "refUnpaid", "state"] as const) expect(out[key], key).toMatch(/^23514: /);
    expect(out.refPaid).toBe("no error");
  });

  it("19: Crew and Estimator are refused (42501) on every write, and read nothing they are not given", async () => {
    const inserts: Array<[string, string, unknown[]]> = [
      ["supplier", SUPPLIER_SQL, ["Synthetic", "local", null, k(), SHA]],
      ["material_order", ORDER_SQL, orderParams(rel, { key: k() })],
      ["material_order_line", LINE_SQL, lineParams(commOrder)],
      ["material_event", EVENT_SQL, eventParams(commLine, "supplier_ack", "1")],
      ["supplier_cost_event", COST_SQL, [commOrder, "supplier_invoice", "100", null, k(), SHA]],
      ["cost_entry", ENTRY_SQL, [rel.projectId, rel.projectId, "estimated", "100", null, null, k(), SHA]],
    ];
    for (const m of [w.crewA, w.estimatorA]) {
      const out = await scratch(async (c) => {
        const r: Record<string, string> = {};
        for (const [t, sql, p] of inserts) r[t] = await attempt(c, sql, p);
        return r;
      }, m);
      for (const [t, v] of Object.entries(out)) expect(v, `${m.email} ${t}`).toMatch(/^42501: /);
    }
  });

  it("20: a change order leaves the execution draft, its lines and its events as they were; a change_order order names the accepted version", async () => {
    const proof = (c: pg.PoolClient) =>
      Promise.all([
        md5Rows(c, "select * from material_order where agreement_id = $1", [comm.agreementId]),
        md5Rows(c, "select * from material_order_line where order_id = $1", [commOrder]),
        md5Rows(c, "select * from material_event where line_id = $1", [commLine]),
        md5Rows(c, "select * from supplier_cost_event where order_id = $1", [commOrder]),
      ]);
    const before = await owner(proof);
    const v2 = await owner(async (c) => {
      const made = await rawChangeVersion(c, { rootVersionId: comm.versionId, totalCents: comm.totalCents + 100000n, lines: [{ text: "Synthetic: two more squares", cents: 100000n }] });
      await rawApproveChange(c, made.versionId);
      await acceptChange(c, made.versionId);
      // the accepted change and its new schedule commit together: the final installment absorbs the change
      const s1 = (await c.query<{ id: string }>("select id from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1", [comm.agreementId])).rows[0]!.id;
      const old = splitThree(comm.totalCents);
      await rawSchedule(c, {
        agreementId: comm.agreementId, amounts: { ...old, final: old.final + 100000n }, scheduleNumber: 2, supersedesId: s1,
        versionId: made.versionId, contractCents: comm.totalCents + 100000n,
      });
      return made.versionId;
    });
    expect(await owner(proof)).toEqual(before);
    const out = await scratch(async (c) => {
      const co = (extra: OrderOpts) => attempt(c, ORDER_SQL, orderParams(comm, { source: "change_order", key: k(), ...extra }));
      return {
        noVersion: await co({ changeVersionId: null }),
        root: await co({ changeVersionId: comm.versionId }),
        unknown: await co({ changeVersionId: randomUUID() }),
        draftWithVersion: await attempt(c, ORDER_SQL, orderParams(comm, { source: "execution_draft", changeVersionId: v2, key: k() })),
        moved: await co({ changeVersionId: v2, contractVersionId: comm.versionId }),
        stale: await attempt(c, ORDER_SQL, orderParams(comm, { source: "reorder", contractVersionId: comm.versionId })),
        draftAgain: await attempt(c, ORDER_SQL, orderParams(comm, { contractVersionId: comm.versionId, key: k() })),
        ok: await co({ changeVersionId: v2 }),
        okWarnings: await (async () => {
          const id = await mkOrder(c, comm, { source: "change_order", changeVersionId: v2 });
          const same = await c.query("select o.warnings = v.warnings as same from material_order o join estimate_version v on v.id = o.contract_version_id where o.id = $1", [id]);
          const wrong = await attempt(c, ORDER_SQL, orderParams(comm, { source: "change_order", changeVersionId: v2, warnings: "[]", key: k() }));
          return { same: same.rows[0].same as boolean, wrong };
        })(),
      };
    });
    expect(out.noVersion).toMatch(/^23514: .*change_version_with_source/);
    expect(out.root).toMatch(/^23514: /);
    expect(out.unknown).toMatch(/^23514: /);
    expect(out.draftWithVersion).toMatch(/^23514: .*change_version_with_source/);
    expect(out.moved).toMatch(/^RT409: contract_version_moved: /);
    expect(out.stale).toMatch(/^RT409: contract_version_moved: /);
    expect(out.draftAgain).toMatch(/^RT409: contract_version_moved: /);
    expect(out.ok).toBe("no error");
    expect(out.okWarnings.same).toBe(true);
    expect(out.okWarnings.wrong).toMatch(/^42501: /);
  });

  it("21: a replayed idempotency key adds no row (unique violation) on every table", async () => {
    const out = await scratch(async (c) => {
      const key = k();
      const o = await mkOrder(c, rel);
      const line = await mkLine(c, o);
      const p = rel.projectId;
      const first = [
        [SUPPLIER_SQL, ["Synthetic A", "local", null, key, SHA]],
        [EVENT_SQL, eventParams(line, "supplier_ack", "1", null, key)],
        [COST_SQL, [o, "supplier_payment", "10", null, key, SHA]],
        [ENTRY_SQL, [p, p, "estimated", "10", null, null, key, SHA]],
        [ORDER_SQL, orderParams(rel, { source: "reorder", key })],
      ] as Array<[string, unknown[]]>;
      const res: string[] = [];
      for (const [sql, params] of first) {
        await c.query(sql, params);
        res.push(await attempt(c, sql, params));
      }
      return res;
    });
    for (const r of out) expect(r).toMatch(/^23505: /);
  });

  it("22: the append-only tables take no update, delete or truncate", async () => {
    const out = await scratch(async (c) => {
      const o = await mkOrder(c, rel);
      const line = await mkLine(c, o);
      const ev = await mkEvent(c, line, "supplier_ack", "1");
      const inv = (await c.query<{ id: string }>(COST_SQL, [o, "supplier_invoice", "1000", null, k(), SHA])).rows[0]!.id;
      const p = rel.projectId;
      const ent = (await c.query<{ id: string }>(ENTRY_SQL, [p, p, "estimated", "10", null, null, k(), SHA])).rows[0]!.id;
      const r: Record<string, string> = {};
      for (const [t, id, col] of [["material_order", o, "fulfilment"], ["material_order_line", line, "label"], ["material_event", ev, "note"], ["supplier_cost_event", inv, "amount_cents"], ["cost_entry", ent, "note"]] as const) {
        r[`${t} update`] = await attempt(c, `update ${t} set ${col} = ${col} where id = $1`, [id]);
        r[`${t} delete`] = await attempt(c, `delete from ${t} where id = $1`, [id]);
        r[`${t} truncate`] = await attempt(c, `truncate ${t}`, []);
      }
      return r;
    });
    for (const [what, v] of Object.entries(out)) expect(v, what).toMatch(/^42501: /);
  });

  it("23: company B sees none of company A's rows and cannot write against them", async () => {
    const tables = ["supplier", "material_order", "material_order_line", "material_event", "supplier_cost_event", "cost_entry"];
    for (const t of tables) {
      const a = (await w.pool.query(`select count(*)::int as n from ${t} where company_id = $1`, [w.companyA])).rows[0].n as number;
      if (t === "cost_entry" || t === "supplier") continue;
      expect(a, t).toBeGreaterThan(0);
    }
    const out = await scratch(async (c) => {
      const seen: Record<string, number> = {};
      for (const t of tables) seen[t] = (await c.query(`select count(*)::int as n from ${t}`)).rows[0].n;
      return {
        seen,
        order: await attempt(c, ORDER_SQL, orderParams(comm, { key: k() })),
        line: await attempt(c, LINE_SQL, lineParams(commOrder)),
        event: await attempt(c, EVENT_SQL, eventParams(commLine, "supplier_ack", "1")),
        cost: await attempt(c, COST_SQL, [commOrder, "supplier_invoice", "100", null, k(), SHA]),
      };
    }, w.ownerB);
    expect(Object.values(out.seen).every((n) => n === 0)).toBe(true);
    expect(out.order).toMatch(/^23503: |^no error$/);
    expect(out.line).toMatch(/^23503: /);
    expect(out.event).toMatch(/^23503: /);
    expect(out.cost).toMatch(/^23503: /);
  });

  it("24: the new functions are pinned, not security definer, revoked from public and granted to rooftec_app", async () => {
    const { rows } = await w.pool.query<{ proname: string; definer: boolean; cfg: string[] | null; pub: boolean; app: boolean }>(
      `select p.proname, p.prosecdef as definer, p.proconfig as cfg,
              has_function_privilege('public', p.oid, 'execute') as pub, has_function_privilege('rooftec_app', p.oid, 'execute') as app
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and (p.proname in ('line_fulfilment', 'order_outstanding_units', 'order_pending_substitution', 'cost_posts_to_allowed')
              or p.proname ~ '^(supplier|material_order|material_order_line|material_event|supplier_cost_event|cost_entry)_guard$')
        order by 1`,
    );
    expect(rows.map((r) => r.proname)).toEqual([
      "cost_entry_guard", "cost_posts_to_allowed", "line_fulfilment", "material_event_guard", "material_order_guard", "material_order_line_guard",
      "order_outstanding_units", "order_pending_substitution", "supplier_cost_event_guard", "supplier_guard",
    ]);
    for (const r of rows) {
      expect(r.definer, r.proname).toBe(false);
      expect(r.cfg, r.proname).toEqual(["search_path=public, pg_temp"]);
      expect(r.pub, r.proname).toBe(false);
      expect(r.app, r.proname).toBe(!r.proname.endsWith("_guard"));
    }
    const posts = await w.pool.query("select cost_posts_to_allowed($1, $2, $2) as same, cost_posts_to_allowed($1, $2, $3) as other", [w.companyA, rel.projectId, held.projectId]);
    expect(posts.rows[0]).toEqual({ same: true, other: false });
  });
  it("25: concurrent events and reorders on one order serialise on its lock: one wins, the other is refused", async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // 70 of 84 delivered on the committed draft: two deliveries of 14 would each pass alone, and cannot both stand.
    const race = await Promise.allSettled([
      owner(async (c) => {
        await c.query(EVENT_SQL, eventParams(commLine, "delivered", "14"));
        await c.query("select pg_sleep(0.8)");
      }),
      wait(200).then(() => owner((c) => c.query(EVENT_SQL, eventParams(commLine, "delivered", "14")))),
    ]);
    expect(race.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const lost = race.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ code: "RT409" });
    expect(String(lost.reason.message)).toMatch(/^over_fulfilled: /);
    expect((await w.pool.query("select delivered::text as d, outstanding::text as o from line_fulfilment($1, $2)", [w.companyA, commLine])).rows[0]).toEqual({ d: "84", o: "0" });

    // 70 delivered and 4 shorted on a second committed draft: two reorders of 4 are 8 > 4 reorderable. A reorder buys material, so
    // this agreement's hold is released first (A11).
    await backdateExecution(w, held.agreementId, 30);
    const heldPage = await agreementOf(w, held.projectId);
    const heldOk = await w.request(w.ownerA, "POST", `/api/agreements/${held.agreementId}/release-hold`, { revision: heldPage.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } });
    expect(heldOk.status, JSON.stringify(heldOk.body)).toBe(200);
    const base = await owner(async (c) => {
      const o = await mkOrder(c, held);
      const line = await mkLine(c, o, { units: "84" });
      await mkEvent(c, line, "delivered", "70");
      await mkEvent(c, line, "shorted", "4");
      return line;
    });
    const reorder = async (pause: boolean) =>
      owner(async (c) => {
        const ro = await mkOrder(c, held, { source: "reorder" });
        await mkLine(c, ro, { units: "4", of: base });
        if (pause) await c.query("select pg_sleep(0.8)");
      });
    const rr = await Promise.allSettled([reorder(true), wait(200).then(() => reorder(false))]);
    expect(rr.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const lostReorder = rr.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(lostReorder.reason.message)).toMatch(/^reorder_exceeds_unfulfilled: /);
    expect((await w.pool.query("select reordered::text as r, reorderable::text as o from line_fulfilment($1, $2)", [w.companyA, base])).rows[0]).toEqual({ r: "4", o: "0" });
  });
});
