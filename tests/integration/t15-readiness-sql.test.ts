import { createHash, randomUUID } from "node:crypto";

import { factsCanonical, READINESS_LINES, type ReadinessFact } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, approvedProject, attemptWithMessage, backdateExecution, prepareAgreement } from "./agreement-helpers";
import { hasDatabase, newProject, type Member, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember, rawSchedule, splitThree } from "./payment-sql-helpers";
import { acceptChange, dropExecutionDraft, md5Rows, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// A11 (CG8, C.6, FX11, FX09-e2, invariant 10; plan 1.4g): readiness at the database layer, migration 031. readiness_blockers is the
// derived view of the eight lines; readiness_signoff is the append-only record. Raw SQL as rooftec_app through the signed
// tenant context. One record changes at a time; changes that cannot be undone run in transactions that are rolled back.
// Every value is synthetic.

type Row = Record<string, unknown>;
type Blocker = { line: string; code: string; status: string };
const SHA = createHash("sha256").update("synthetic").digest("hex");
const k = () => `rdy-${randomUUID()}`;
/** The agreements are in Central time (CLK-1): a delivery is dated between the executed day and today there. */
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };
const nr = (line: string, code: string): Blocker => ({ line, code, status: "not_ready" });
const unk = (line: string, code: string): Blocker => ({ line, code, status: "unknown" });

class Rollback {
  constructor(readonly value: unknown) {}
}

interface Base {
  e: ExecutedAt;
}
interface Ids {
  orderId: string | null;
  lineId: string | null;
  crewId: string | null;
  entryId: string | null;
  woId: string | null;
  insuranceId: string | null;
  reviewId: string | null;
}
interface LayerOpts {
  omit?: Array<"materials" | "permit" | "crew" | "wo" | "acceptance" | "entry" | "review" | "insurance">;
  form1099?: boolean | null;
  entryStatus?: "tentative" | "confirmed";
  insuranceExpires?: string | null;
  permit?: { required: "yes" | "no" | "unknown"; status?: string | null };
  decision?: "accepted" | "rejected";
  weatherOk?: boolean;
}

const SIGN_SQL = `insert into readiness_signoff (company_id, project_id, agreement_id, contract_version_id, work_order_version_id, schedule_entry_id,
                                                  schema, facts_json, facts_sha256, idempotency_key, request_sha256)
                  values (app_company_id(), $1, $2, $3, $4, $5, 'rooftec.readiness/1', $6, $7, $8, $9) returning id`;
const READY_FACTS: ReadinessFact[] = READINESS_LINES.map((line) => ({ line, status: "ready", code: "ok", source: null, nextAction: null }));
const factsText = (facts: ReadinessFact[] = READY_FACTS) => factsCanonical(facts);
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

describe.skipIf(!hasDatabase)("T15: readiness in SQL (migration 031)", () => {
  let w: World;
  let S: Base; // layered in rolled-back transactions
  let R: Base; // the committed, fully ready world
  let X: Base; // the committed world of the reversal (FX09-e2)
  let U: Base; // executed, no schedule, hold not released
  let rIds: Ids;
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

  const ins = async (c: pg.PoolClient, table: string, row: Row): Promise<string> => {
    const keyed = table !== "material_order_line";
    const r: Row = { company_id: w.companyA, ...(keyed ? { idempotency_key: k(), request_sha256: SHA } : {}), ...row };
    const cols = Object.keys(r);
    const { rows } = await c.query<{ id: string }>(`insert into ${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(r));
    return rows[0]!.id;
  };
  /** A permit record that supersedes the project's current one (A10): "No permit needed" carries its reason; a required permit its state. */
  const addPermit = async (c: pg.PoolClient, projectId: string, p: { required: "yes" | "no" | "unknown"; status?: string | null }) => {
    const head = (await c.query<{ id: string }>("select x.id from permit x where x.project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = x.id)", [projectId])).rows[0]?.id ?? null;
    return ins(c, "permit", {
      project_id: projectId, permit_required: p.required, status: p.required === "yes" ? (p.status ?? "pulled") : null,
      no_permit_reason: p.required === "no" ? "Synthetic: no permit on this job" : null, supersedes_id: head,
    });
  };
  const wo = (n: number) => JSON.stringify({ schema: "rooftec.work-order/1", number: n, scope: [{ text: "tear off and re-roof", unit: "squares", quantity: 24 }] });
  const insDoc = (c: pg.PoolClient, crewId: string, kind: string) =>
    ins(c, "job_document", { crew_member_id: crewId, kind, blob_key: `blob/${randomUUID()}`, sha256: SHA, media_type: "application/pdf", byte_size: 1000 });
  const addWorkOrder = async (c: pg.PoolClient, b: Base, n: number, supersedes: string | null, contractVersionId?: string) => {
    const json = wo(n);
    const cv = contractVersionId ?? (await c.query<{ v: string }>("select agreement_contract_version(app_company_id(), $1) as v", [b.e.agreementId])).rows[0]!.v;
    return ins(c, "work_order_version", {
      project_id: b.e.projectId, agreement_id: b.e.agreementId, number: n, supersedes_id: supersedes, contract_version_id: cv, schema: "rooftec.work-order/1",
      content_json: json, content_sha256: sha(json),
    });
  };
  const decide = (c: pg.PoolClient, woId: string, crewId: string, decision: "accepted" | "rejected" = "accepted") =>
    ins(c, "work_order_acceptance", {
      work_order_version_id: woId, crew_member_id: crewId, decision, typed_name: "Synthetic Crew", reason: decision === "rejected" ? "Synthetic: cannot start that week" : null, on_behalf: true,
    });
  const event = (c: pg.PoolClient, lineId: string, kind: string, units: number) =>
    ins(c, "material_event", { line_id: lineId, kind, units, occurred_on: TODAY });
  const ORDER_SQL = `insert into material_order (company_id, project_id, agreement_id, contract_version_id, fulfilment, source, warnings, idempotency_key, request_sha256)
    select app_company_id(), a.project_id, a.id, agreement_contract_version(a.company_id, a.id), 'pickup', $2,
           case when $2 = 'reorder' then '[]'::jsonb else (select v.warnings from estimate_version v where v.id = agreement_contract_version(a.company_id, a.id)) end, $3, $4
      from agreement a where a.id = $1 returning id`;
  const addOrder = async (c: pg.PoolClient, b: Base, source: string, units: number | null, deliver: number, reorderOf: string | null = null): Promise<{ orderId: string; lineId: string }> => {
    const orderId = (await c.query<{ id: string }>(ORDER_SQL, [b.e.agreementId, source, source === "execution_draft" ? `order:${b.e.agreementId}` : k(), SHA])).rows[0]!.id;
    const lineId = await ins(c, "material_order_line", {
      order_id: orderId, line_key: `line-${randomUUID().slice(0, 8)}`, label: "Synthetic shingles", unit: "bundle", ordered_units: units,
      quantity_unknown_reason: units === null ? "Synthetic: not measured" : null, unit_cents: 3500, price_unknown_reason: null, reorder_of_line_id: reorderOf,
    });
    if (deliver > 0) await ins(c, "material_event", { line_id: lineId, kind: "delivered", units: deliver, occurred_on: TODAY });
    return { orderId, lineId };
  };

  /** Everything the raw records of a ready install hold, in the caller's transaction; omit leaves one thing out. */
  async function layer(c: pg.PoolClient, b: Base, o: LayerOpts = {}): Promise<Ids> {
    const omit = new Set(o.omit ?? []);
    const ids: Ids = { orderId: null, lineId: null, crewId: null, entryId: null, woId: null, insuranceId: null, reviewId: null };
    if (!omit.has("materials")) Object.assign(ids, { ...(await addOrder(c, b, "execution_draft", 10, 10)) });
    if (!omit.has("permit")) await addPermit(c, b.e.projectId, { required: o.permit?.required ?? "no", status: o.permit?.status ?? null });
    if (!omit.has("crew")) {
      ids.crewId = await ins(c, "crew_member", { display_name: "Synthetic Crew", form_1099: o.form1099 === undefined ? false : o.form1099 });
      if (!omit.has("insurance")) {
        const doc = await insDoc(c, ids.crewId, "insurance_certificate");
        ids.insuranceId = await ins(c, "crew_document", {
          crew_member_id: ids.crewId, kind: "insurance_certificate", job_document_id: doc, expires_on: o.insuranceExpires === undefined ? "2027-06-30" : o.insuranceExpires,
        });
      }
    }
    if (!omit.has("entry")) {
      const status = o.entryStatus ?? "confirmed";
      ids.entryId = await ins(c, "schedule_entry", {
        project_id: b.e.projectId, kind: "install", starts_on: "2026-12-07", ends_on: "2026-12-08", status, crew_member_id: ids.crewId,
        confirmation_note: status === "confirmed" ? "Customer confirmed by phone" : null,
      });
      if (!omit.has("review")) {
        ids.reviewId = await ins(c, "site_review", { project_id: b.e.projectId, schedule_entry_id: ids.entryId, weather_ok: o.weatherOk ?? true, site_ok: true });
      }
    }
    if (!omit.has("wo")) {
      ids.woId = await addWorkOrder(c, b, 1, null);
      if (!omit.has("acceptance") && ids.crewId !== null) await decide(c, ids.woId, ids.crewId, o.decision);
    }
    return ids;
  }

  const blockers = async (c: pg.PoolClient, b: Base): Promise<Blocker[]> =>
    (await c.query<Blocker>("select line, code, status from readiness_blockers($1, $2)", [w.companyA, b.e.projectId])).rows;

  const heads = async (c: pg.PoolClient, b: Base) =>
    (await c.query<{ cv: string | null; wo: string | null; en: string | null }>(
      `select agreement_contract_version(app_company_id(), $2) as cv,
              (select x.id from work_order_version x where x.project_id = $1 and not exists (select 1 from work_order_version n where n.supersedes_id = x.id)) as wo,
              (select x.id from schedule_entry x where x.project_id = $1 and x.kind = 'install' and not exists (select 1 from schedule_entry n where n.supersedes_id = x.id)) as en`,
      [b.e.projectId, b.e.agreementId],
    )).rows[0]!;

  const signParams = async (c: pg.PoolClient, b: Base, over: { facts?: string; agreement?: string; cv?: string | null; wo?: string | null; en?: string | null; hash?: string } = {}) => {
    const h = await heads(c, b);
    const facts = over.facts ?? factsText();
    return [
      b.e.projectId, over.agreement ?? b.e.agreementId, over.cv === undefined ? h.cv : over.cv, over.wo === undefined ? h.wo : over.wo, over.en === undefined ? h.en : over.en,
      facts, over.hash ?? sha(facts), k(), SHA,
    ];
  };
  const trySign = async (c: pg.PoolClient, b: Base, over: Parameters<typeof signParams>[2] = {}) => attemptWithMessage(c, SIGN_SQL, await signParams(c, b, over));
  const sign = async (c: pg.PoolClient, b: Base, over: Parameters<typeof signParams>[2] = {}) => (await c.query<{ id: string }>(SIGN_SQL, await signParams(c, b, over))).rows[0]!.id;
  const signCount = async (b: Base) => Number((await w.pool.query<{ n: string }>("select count(*) as n from readiness_signoff where project_id = $1", [b.e.projectId])).rows[0]!.n);
  const setGrant = (on: boolean) => w.pool.query("update membership set readiness_grant = $1 where company_id = $2 and user_id = $3", [on, w.companyA, w.estimatorA.userId]);

  /** One case: the blockers are exactly these, and the first one refuses the sign-off. */
  async function expectBlockers(b: Base, build: (c: pg.PoolClient) => Promise<unknown>, expected: Blocker[]) {
    const out = await scratch(async (c) => {
      await build(c);
      return { list: await blockers(c, b), sign: await trySign(c, b) };
    });
    expect(out.list).toEqual(expected);
    if (expected.length === 0) expect(out.sign).toBe("no error");
    else expect(out.sign).toMatch(new RegExp(`^RT409: not_ready: ${expected[0]!.line}:${expected[0]!.code}$`));
  }

  /** An executed agreement with a schedule, the deposit settled by the route and the hold released. */
  async function paidWorld(releaseHold = true): Promise<Base> {
    const e = await executedAt(w, "10000.00");
    // Execute writes the execution draft since stage 3; these tests layer their own order in raw SQL.
    expect(await dropExecutionDraft(w, e.agreementId)).toBe(1);
    const s = await postSchedule(w, e.agreementId, SPLIT);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const p = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    if (releaseHold) {
      await backdateExecution(w, e.agreementId, 30);
      const page = await agreementOf(w, e.projectId);
      const rel = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended" } });
      expect(rel.status, JSON.stringify(rel.body)).toBe(200);
    }
    return { e };
  }

  beforeAll(async () => {
    w = await paymentApiWorld("t15rdy");
    S = await paidWorld();
    R = await paidWorld();
    X = await paidWorld();
    U = { e: await executedAt(w, "10000.00") };
    expect(await dropExecutionDraft(w, U.e.agreementId)).toBe(1);
    rIds = await owner((c) => layer(c, R));
    const xIds = await owner((c) => layer(c, X));
    void xIds;
  }, 300_000);
  afterAll(async () => w?.close());

  describe("the ready world and who may sign", () => {
    it("1: no blockers; a sign-off commits with facts_sha256 matching, the signer, a transaction and an audit row", async () => {
      expect(await owner((c) => blockers(c, R))).toEqual([]);
      const facts = factsText();
      const id = await owner((c) => sign(c, R, { facts }));
      const { rows } = await w.pool.query<Row>("select * from readiness_signoff where id = $1", [id]);
      const row = rows[0]!;
      expect(row.facts_sha256).toBe(sha(facts));
      expect(row.facts_json).toBe(facts);
      expect(row.signed_by).toBe(w.ownerA.userId);
      expect(row.signed_xact).not.toBeNull();
      expect(row.schema).toBe("rooftec.readiness/1");
      const heads2 = await owner((c) => heads(c, R));
      expect([row.contract_version_id, row.work_order_version_id, row.schedule_entry_id, row.agreement_id]).toEqual([heads2.cv, heads2.wo, heads2.en, R.e.agreementId]);
      const audit = await w.pool.query("select 1 from audit_event where table_name = 'readiness_signoff' and record_id = $1", [id]);
      expect(audit.rowCount).toBe(1);
      expect(rIds.woId).toBe(heads2.wo);
    });

    it("2: Crew and an ungranted Estimator are refused 42501; a granted Estimator may sign", async () => {
      await setGrant(false);
      expect(await scratch((c) => trySign(c, R), w.crewA)).toMatch(/^42501: /);
      expect(await scratch((c) => trySign(c, R), w.estimatorA)).toMatch(/^42501: /);
      await setGrant(true);
      try {
        expect(await scratch((c) => trySign(c, R), w.estimatorA)).toBe("no error");
        expect(await scratch((c) => trySign(c, R), w.crewA)).toMatch(/^42501: /);
      } finally {
        await setGrant(false);
      }
    });

    it("3: a sign-off row never changes: update, delete and truncate are refused 42501", async () => {
      const id = await owner((c) => sign(c, R));
      const out = await scratch(async (c) => ({
        update: await attemptWithMessage(c, "update readiness_signoff set facts_json = facts_json where id = $1", [id]),
        delete: await attemptWithMessage(c, "delete from readiness_signoff where id = $1", [id]),
        truncate: await attemptWithMessage(c, "truncate readiness_signoff"),
      }));
      for (const [name, v] of Object.entries(out)) expect(v, name).toMatch(/^42501: /);
      const raw = await w.pool.query("select 1 from readiness_signoff where id = $1", [id]);
      expect(raw.rowCount).toBe(1);
    });
  });

  describe("each line's codes, one record at a time", () => {
    it("4: the layered base is ready (sanity)", async () => {
      await expectBlockers(S, (c) => layer(c, S), []);
    });

    it("5: agreement: missing, not executed, cancelled", async () => {
      const none = await newProject(w, w.ownerA, "900 Readiness Missing Way");
      const missing: Base = { e: { projectId: none.projectId, agreementId: randomUUID(), versionId: randomUUID() } as ExecutedAt };
      expect(await owner((c) => blockers(c, missing))).toEqual([nr("agreement", "agreement_missing"), unk("pre_start_payment", "payment_unknown"), nr("materials", "material_order_missing"),
        nr("permits_holds", "order_hold"), nr("crew", "crew_not_assigned"), nr("crew_documents", "crew_documents_other_member"), nr("schedule", "schedule_missing"),
        nr("site_weather_safety", "site_review_missing")]);
      expect(await owner((c) => attemptWithMessage(c, SIGN_SQL, [none.projectId, randomUUID(), randomUUID(), randomUUID(), randomUUID(), factsText(), sha(factsText()), k(), SHA]))).toBe(
        "RT409: not_ready: agreement:agreement_missing",
      );

      const p = await approvedProject(w, false);
      await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const approvedOnly: Base = { e: { projectId: p.projectId, agreementId: randomUUID(), versionId: p.versionId } as ExecutedAt };
      expect((await owner((c) => blockers(c, approvedOnly)))[0]).toEqual(nr("agreement", "agreement_not_executed"));
      expect(await owner((c) => attemptWithMessage(c, SIGN_SQL, [p.projectId, randomUUID(), randomUUID(), randomUUID(), randomUUID(), factsText(), sha(factsText()), k(), SHA]))).toBe(
        "RT409: not_ready: agreement:agreement_not_executed",
      );

      const e = await executedAt(w, "10000.00");
      const sent = new Date(Date.now() - 3600_000).toISOString();
      const got = new Date(Date.now() - 1800_000).toISOString();
      const cancelled = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, { customerSentAt: sent, receivedAt: got, method: "mail", note: "Synthetic: notice by mail", revision: e.revision });
      expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
      const cb: Base = { e };
      expect((await owner((c) => blockers(c, cb)))[0]).toEqual(nr("agreement", "agreement_cancelled"));
      expect(await owner((c) => attemptWithMessage(c, SIGN_SQL, [e.projectId, e.agreementId, e.versionId, randomUUID(), randomUUID(), factsText(), sha(factsText()), k(), SHA]))).toBe(
        "RT409: not_ready: agreement:agreement_cancelled",
      );
    });

    it("6: pre_start_payment: payment_unknown (MNY-7: no schedule) is unknown; deposit_not_paid once a schedule exists", async () => {
      const full = (c: pg.PoolClient) => layer(c, U);
      // with no schedule the amounts are unknown; the hold is not released on U, so the permits line holds too
      const out = await scratch(async (c) => {
        await full(c);
        const first = await blockers(c, U);
        await rawSchedule(c, { agreementId: U.e.agreementId, amounts: splitThree(U.e.totalCents) });
        return { first, second: await blockers(c, U), sign: await trySign(c, U) };
      });
      expect(out.first).toEqual([unk("pre_start_payment", "payment_unknown"), nr("permits_holds", "order_hold")]);
      expect(out.second).toEqual([nr("pre_start_payment", "deposit_not_paid"), nr("permits_holds", "order_hold")]);
      expect(out.sign).toMatch(/^RT409: not_ready: pre_start_payment:deposit_not_paid$/);
      // unknown blocks the sign-off and names its constant in the domain's next action; the status is 'unknown', never ready
      const unknownSign = await scratch(async (c) => {
        await full(c);
        return trySign(c, U);
      });
      expect(unknownSign).toMatch(/^RT409: not_ready: pre_start_payment:payment_unknown$/);
    });

    it("7: materials: order missing, outstanding units, an unknown quantity, a reorder; a wrong delivery leaves units outstanding", async () => {
      const bare = (c: pg.PoolClient) => layer(c, S, { omit: ["materials"] });
      await expectBlockers(S, bare, [nr("materials", "material_order_missing")]);
      await expectBlockers(S, async (c) => {
        await bare(c);
        await addOrder(c, S, "execution_draft", 10, 7);
      }, [nr("materials", "materials_outstanding")]);
      await expectBlockers(S, async (c) => {
        await bare(c);
        await addOrder(c, S, "execution_draft", null, 0);
      }, [unk("materials", "materials_quantity_unknown")]);
      await expectBlockers(S, async (c) => {
        await bare(c);
        await addOrder(c, S, "execution_draft", 10, 10);
      }, []);
      // units the supplier shorted are no longer outstanding; the reorder order is an order of the same agreement, whatever its source
      await expectBlockers(S, async (c) => {
        await bare(c);
        const o = await addOrder(c, S, "execution_draft", 10, 7);
        await event(c, o.lineId, "shorted", 3);
        await addOrder(c, S, "reorder", 3, 0, o.lineId);
      }, [nr("materials", "materials_outstanding")]);
      await expectBlockers(S, async (c) => {
        await bare(c);
        const o = await addOrder(c, S, "execution_draft", 10, 7);
        await event(c, o.lineId, "shorted", 3);
        await addOrder(c, S, "reorder", 3, 3, o.lineId);
      }, []);
      // a wrong-colour delivery waits for a decision AND leaves its units outstanding, so outstanding answers first: the
      // over-fulfilment guard keeps substitution_pending (the line's code of its own) from standing alone
      const pending = await scratch(async (c) => {
        await bare(c);
        const o = await addOrder(c, S, "execution_draft", 10, 7);
        await event(c, o.lineId, "delivered_wrong", 3);
        return {
          list: await blockers(c, S),
          pending: (await c.query<{ p: string }>("select order_pending_substitution(app_company_id(), $1)::text as p", [o.orderId])).rows[0]!.p,
        };
      });
      expect(pending.pending).toBe("3");
      expect(pending.list).toEqual([nr("materials", "materials_outstanding")]);
    });

    it("8: permits_holds, the permit gate: missing, unknown, Drafted and Applied not ready; Pulled and every later state ready; \"No permit needed\" ready", async () => {
      await expectBlockers(S, (c) => layer(c, S, { omit: ["permit"] }), [nr("permits_holds", "permit_missing")]);
      await expectBlockers(S, (c) => layer(c, S, { permit: { required: "unknown" } }), [unk("permits_holds", "permit_unknown")]);
      await expectBlockers(S, (c) => layer(c, S, { permit: { required: "no" } }), []);
      for (const status of ["drafted", "applied"]) {
        await expectBlockers(S, (c) => layer(c, S, { permit: { required: "yes", status } }), [nr("permits_holds", "permit_not_pulled")]);
      }
      for (const status of ["pulled", "posted", "inspection_scheduled", "completed"]) {
        await expectBlockers(S, (c) => layer(c, S, { permit: { required: "yes", status } }), []);
      }
    });

    it("8b: the current permit counts, the one nothing supersedes (committed rows in separate transactions)", async () => {
      const P = await paidWorld();
      await owner((c) => layer(c, P, { permit: { required: "yes", status: "drafted" } }));
      expect(await owner((c) => blockers(c, P))).toEqual([nr("permits_holds", "permit_not_pulled")]);
      await owner((c) => addPermit(c, P.e.projectId, { required: "yes", status: "pulled" }));
      expect(await owner((c) => blockers(c, P))).toEqual([]);
      await owner((c) => addPermit(c, P.e.projectId, { required: "unknown" }));
      expect(await owner((c) => blockers(c, P))).toEqual([unk("permits_holds", "permit_unknown")]);
      await owner((c) => addPermit(c, P.e.projectId, { required: "yes", status: "applied" }));
      expect(await owner((c) => blockers(c, P))).toEqual([nr("permits_holds", "permit_not_pulled")]);
    });

    it("9: order_hold: the hold not released blocks the permits_holds line", async () => {
      const out = await scratch(async (c) => {
        await layer(c, U);
        await rawSchedule(c, { agreementId: U.e.agreementId, amounts: splitThree(U.e.totalCents) });
        return blockers(c, U);
      });
      expect(out.find((b) => b.line === "permits_holds")).toEqual(nr("permits_holds", "order_hold"));
    });

    it("10: crew: not assigned (also an inactive member), work order missing, not accepted, declined", async () => {
      const crewPair = [nr("crew", "crew_not_assigned"), nr("crew_documents", "crew_documents_other_member")];
      await expectBlockers(S, (c) => layer(c, S, { omit: ["crew"] }), crewPair);
      await expectBlockers(S, async (c) => {
        const ids = await layer(c, S);
        await c.query("update crew_member set active = false where id = $1", [ids.crewId]);
      }, crewPair);
      await expectBlockers(S, (c) => layer(c, S, { omit: ["wo"] }), [nr("crew", "work_order_missing")]);
      await expectBlockers(S, (c) => layer(c, S, { omit: ["acceptance"] }), [nr("crew", "work_order_not_accepted")]);
      await expectBlockers(S, (c) => layer(c, S, { decision: "rejected" }), [nr("crew", "work_order_declined")]);
      // another member's acceptance is not the assigned member's
      await expectBlockers(S, async (c) => {
        const ids = await layer(c, S, { omit: ["acceptance"] });
        const other = await ins(c, "crew_member", { display_name: "Synthetic Other Crew", form_1099: false });
        await decide(c, ids.woId!, other);
      }, [nr("crew", "work_order_not_accepted")]);
    });

    it("11: crew_documents: unknown, expired, 1099 flag unknown, W-9 missing; the head of the insurance chain counts", async () => {
      await expectBlockers(S, (c) => layer(c, S, { omit: ["insurance"] }), [unk("crew_documents", "crew_document_unknown")]);
      await expectBlockers(S, (c) => layer(c, S, { insuranceExpires: null }), [unk("crew_documents", "crew_document_unknown")]);
      // the install runs 2026-12-07 to 2026-12-08: the certificate must run through its last day (A10, "crew insurance date")
      await expectBlockers(S, (c) => layer(c, S, { insuranceExpires: "2026-12-06" }), [nr("crew_documents", "crew_document_expired")]);
      await expectBlockers(S, (c) => layer(c, S, { insuranceExpires: "2026-12-07" }), [nr("crew_documents", "crew_document_expired")]);
      await expectBlockers(S, (c) => layer(c, S, { insuranceExpires: "2026-12-08" }), []);
      await expectBlockers(S, (c) => layer(c, S, { form1099: null }), [unk("crew_documents", "crew_1099_flag_unknown")]);
      await expectBlockers(S, (c) => layer(c, S, { form1099: true }), [nr("crew_documents", "w9_missing")]);
      await expectBlockers(S, async (c) => {
        const ids = await layer(c, S, { form1099: true });
        await ins(c, "crew_document", { crew_member_id: ids.crewId, kind: "w9", job_document_id: await insDoc(c, ids.crewId!, "w9") });
      }, []);
      // a newer certificate without an expiry replaces the current one; an expired one before it no longer counts
      await expectBlockers(S, async (c) => {
        const ids = await layer(c, S);
        await ins(c, "crew_document", {
          crew_member_id: ids.crewId, kind: "insurance_certificate", job_document_id: await insDoc(c, ids.crewId!, "insurance_certificate"), expires_on: null, supersedes_id: ids.insuranceId,
        });
      }, [unk("crew_documents", "crew_document_unknown")]);
      await expectBlockers(S, async (c) => {
        const ids = await layer(c, S, { insuranceExpires: "2026-01-01" });
        await ins(c, "crew_document", {
          crew_member_id: ids.crewId, kind: "insurance_certificate", job_document_id: await insDoc(c, ids.crewId!, "insurance_certificate"), expires_on: "2028-01-01", supersedes_id: ids.insuranceId,
        });
      }, []);
    });

    it("11b: (migration 369) a not-ready line that warns passes once its press is on record for the job; the work order may then be none; another key does not", async () => {
      const ackSql = `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
                      values (app_company_id(), $1::uuid, $2::text, 'project', $1::uuid::text, encode(sha256(convert_to($1::uuid::text || $2::text, 'UTF8')), 'hex'), 'Synthetic warning', '{}'::jsonb, $3)`;
      const out = await scratch(async (c) => {
        await layer(c, S, { omit: ["wo"] });
        const plain = await trySign(c, S);
        await c.query(ackSql, [S.e.projectId, "readiness.work_order_missing", w.ownerA.userId]);
        const lineOnly = await trySign(c, S);
        await c.query(ackSql, [S.e.projectId, "readiness.work_order_or_install_missing", w.ownerA.userId]);
        const id = await sign(c, S);
        const row = (await c.query<{ wo: string | null }>("select work_order_version_id as wo from readiness_signoff where id = $1", [id])).rows;
        return { plain, lineOnly, both: "no error", row };
      });
      expect(out.plain).toMatch(/^RT409: not_ready: crew:work_order_missing$/);
      expect(out.lineOnly).toMatch(/^RT409: readiness_moved: the work order or install entry is missing$/);
      expect(out.both).toBe("no error");
      expect(out.row).toEqual([{ wo: null }]);
    });

    it("12: schedule: missing, tentative, cancelled; confirmed with its note is ready", async () => {
      await expectBlockers(S, (c) => layer(c, S, { omit: ["entry"] }), [
        nr("crew", "crew_not_assigned"), nr("crew_documents", "crew_documents_other_member"), nr("schedule", "schedule_missing"), nr("site_weather_safety", "site_review_missing"),
      ]);
      await expectBlockers(S, (c) => layer(c, S, { entryStatus: "tentative" }), [nr("schedule", "schedule_tentative")]);
      await expectBlockers(S, async (c) => {
        const ids = await layer(c, S);
        await ins(c, "schedule_entry", {
          project_id: S.e.projectId, kind: "install", starts_on: "2026-12-07", ends_on: "2026-12-08", status: "cancelled", crew_member_id: ids.crewId, supersedes_id: ids.entryId,
          reschedule_reason: "customer",
        });
      }, [nr("schedule", "schedule_cancelled"), nr("site_weather_safety", "site_review_missing")]);
    });

    it("13: site_weather_safety: review missing, not ok; a later ok review is ready", async () => {
      await expectBlockers(S, (c) => layer(c, S, { omit: ["review"] }), [nr("site_weather_safety", "site_review_missing")]);
      await expectBlockers(S, (c) => layer(c, S, { weatherOk: false }), [nr("site_weather_safety", "site_not_ok")]);
    });

    it("13b: the latest review of the entry counts (committed rows in separate transactions)", async () => {
      const P = await paidWorld();
      const ids = await owner((c) => layer(c, P, { weatherOk: false }));
      expect(await owner((c) => blockers(c, P))).toEqual([nr("site_weather_safety", "site_not_ok")]);
      await owner((c) => ins(c, "site_review", { project_id: P.e.projectId, schedule_entry_id: ids.entryId, weather_ok: true, site_ok: true }));
      expect(await owner((c) => blockers(c, P))).toEqual([]);
      await owner((c) => ins(c, "site_review", { project_id: P.e.projectId, schedule_entry_id: ids.entryId, weather_ok: true, site_ok: false }));
      expect(await owner((c) => blockers(c, P))).toEqual([nr("site_weather_safety", "site_not_ok")]);
    });

    it("14: a stage status is never an input and a stage move writes no readiness row (invariant 10)", async () => {
      const before = await owner((c) => blockers(c, R));
      const rowsBefore = await signCount(R);
      const stagesBefore = await w.pool.query("select state from project_stage_status where project_id = $1", [R.e.projectId]);
      expect(stagesBefore.rowCount).toBeGreaterThan(0);
      await owner((c) => c.query("update project_stage_status set state = 'done' where project_id = $1", [R.e.projectId]));
      const after = await owner((c) => blockers(c, R));
      expect(after).toEqual(before);
      expect(await signCount(R)).toBe(rowsBefore);
      // even on a project that is not ready, a stage marked done does not make a line ready
      await owner((c) => c.query("update project_stage_status set state = 'done' where project_id = $1", [S.e.projectId]));
      const notReady = await owner((c) => blockers(c, S));
      expect(notReady.map((b) => b.line)).toContain("materials");
      const raw = await w.pool.query("select count(*) as n from evidence where subject_id = $1 and kind like 'readiness%'", [R.e.projectId]);
      expect(Number(raw.rows[0].n)).toBe(0);
    });
  });

  describe("the facts the sign-off holds", () => {
    it("15: seven lines, a repeated line, a detail key, a non-array and bad JSON are refused check_violation", async () => {
      const lines = (fn: (l: ReadinessFact[]) => unknown) => JSON.stringify(fn(JSON.parse(factsText())));
      const out = await scratch(async (c) => ({
        seven: await trySign(c, R, { facts: lines((l) => l.slice(0, 7)) }),
        repeated: await trySign(c, R, { facts: lines((l) => [...l.slice(0, 7), l[0]]) }),
        unknownLine: await trySign(c, R, { facts: lines((l) => [...l.slice(0, 7), { ...l[7]!, line: "measurements" }]) }),
        detail: await trySign(c, R, { facts: lines((l) => l.map((f, i) => (i === 1 ? { ...f, detail: { required: 300000, paid: 300000 } } : f))) }),
        nestedDetail: await trySign(c, R, { facts: lines((l) => l.map((f, i) => (i === 1 ? { ...f, source: { detail: 1 } } : f))) }),
        object: await trySign(c, R, { facts: JSON.stringify({ line: "agreement" }) }),
        notJson: await trySign(c, R, { facts: "not json" }),
        scalars: await trySign(c, R, { facts: JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8]) }),
        ok: await trySign(c, R),
      }));
      for (const [name, v] of Object.entries(out)) {
        if (name === "ok") expect(v).toBe("no error");
        else expect(v, name).toMatch(/^23514: /);
      }
    });

    it("16: a hash that does not match the text is refused by the table's own check", async () => {
      const out = await scratch((c) => trySign(c, R, { hash: sha("something else") }));
      expect(out).toMatch(/^23514: .*facts_hash/);
    });

    it("17: the sign-off holds no money and no internal text", async () => {
      const id = await owner((c) => sign(c, R));
      const { rows } = await w.pool.query<{ facts_json: string }>("select facts_json from readiness_signoff where id = $1", [id]);
      expect(rows[0]!.facts_json).not.toMatch(/cents|detail|\$|margin|cost/i);
    });
  });

  describe("readiness_moved: the ids must be current", () => {
    it("18: an older work order version, a superseded install entry, a stale contract version and another agreement are refused", async () => {
      const v1 = rIds.woId!;
      const out = await scratch(async (c) => {
        const v2 = await addWorkOrder(c, R, 2, v1);
        await decide(c, v2, rIds.crewId!);
        const stale = await trySign(c, R, { wo: v1 });
        const current = await trySign(c, R);
        // a superseded install entry: the same dates and crew, confirmed again (no reason), with its own review
        const e1 = rIds.entryId!;
        const e2 = await ins(c, "schedule_entry", {
          project_id: R.e.projectId, kind: "install", starts_on: "2026-12-07", ends_on: "2026-12-08", status: "confirmed", crew_member_id: rIds.crewId, supersedes_id: e1,
          confirmation_note: "Confirmed again in writing",
        });
        await ins(c, "site_review", { project_id: R.e.projectId, schedule_entry_id: e2, weather_ok: true, site_ok: true });
        return {
          stale,
          current,
          entry: await trySign(c, R, { en: e1 }),
          entryCurrent: await trySign(c, R),
          contract: await trySign(c, R, { cv: randomUUID() }),
          agreement: await trySign(c, R, { agreement: randomUUID() }),
        };
      });
      expect(out.stale).toMatch(/^RT409: readiness_moved: /);
      expect(out.current).toBe("no error");
      expect(out.entry).toMatch(/^RT409: readiness_moved: /);
      expect(out.entryCurrent).toBe("no error");
      expect(out.contract).toMatch(/^RT409: readiness_moved: /);
      expect(out.agreement).toMatch(/^RT409: readiness_moved: /);
    });

    it("19: a reschedule to a tentative date clears exactly schedule and site_weather_safety, and nothing else", async () => {
      const out = await scratch(async (c) => {
        const e2 = await ins(c, "schedule_entry", {
          project_id: R.e.projectId, kind: "install", starts_on: "2026-12-14", ends_on: "2026-12-15", status: "tentative", crew_member_id: rIds.crewId, supersedes_id: rIds.entryId,
          reschedule_reason: "weather",
        });
        const cleared = await blockers(c, R);
        const e3 = await ins(c, "schedule_entry", {
          project_id: R.e.projectId, kind: "install", starts_on: "2026-12-14", ends_on: "2026-12-15", status: "confirmed", crew_member_id: rIds.crewId, supersedes_id: e2,
          confirmation_note: "Customer confirmed the new date",
        });
        const confirmed = await blockers(c, R);
        await ins(c, "site_review", { project_id: R.e.projectId, schedule_entry_id: e3, weather_ok: true, site_ok: true });
        return { cleared, confirmed, restored: await blockers(c, R) };
      });
      expect(out.cleared).toEqual([nr("schedule", "schedule_tentative"), nr("site_weather_safety", "site_review_missing")]);
      expect(out.confirmed).toEqual([nr("site_weather_safety", "site_review_missing")]);
      expect(out.restored).toEqual([]);
    });

    it("19b: FX11-3, a crew reassignment clears the crew and crew-documents lines only; the schedule line and the site review of the run stay", async () => {
      const out = await scratch(async (c) => {
        const other = await ins(c, "crew_member", { display_name: "Synthetic Other Crew", form_1099: false });
        const doc = await insDoc(c, other, "insurance_certificate");
        await ins(c, "crew_document", { crew_member_id: other, kind: "insurance_certificate", job_document_id: doc, expires_on: "2027-09-30" });
        // the same dates, status and note; another member; reason crew
        const e2 = await ins(c, "schedule_entry", {
          project_id: R.e.projectId, kind: "install", starts_on: "2026-12-07", ends_on: "2026-12-08", status: "confirmed", crew_member_id: other, supersedes_id: rIds.entryId,
          reschedule_reason: "crew", confirmation_note: "Customer confirmed by phone",
        });
        const run = (await c.query<{ id: string; depth: number }>("select id, depth from schedule_run(app_company_id(), $1) order by depth", [e2])).rows;
        const reassigned = await blockers(c, R);
        const signRefused = await trySign(c, R);
        await decide(c, rIds.woId!, other);
        const accepted = await blockers(c, R);
        const signed = await trySign(c, R);
        // a successor that also moves the dates starts a new run: the old review no longer counts
        const e3 = await ins(c, "schedule_entry", {
          project_id: R.e.projectId, kind: "install", starts_on: "2026-12-09", ends_on: "2026-12-10", status: "confirmed", crew_member_id: other, supersedes_id: e2,
          reschedule_reason: "customer", confirmation_note: "Customer confirmed by phone",
        });
        const moved = await blockers(c, R);
        const run3 = (await c.query<{ id: string }>("select id from schedule_run(app_company_id(), $1)", [e3])).rows;
        return { e2, run, reassigned, signRefused, accepted, signed, moved, run3 };
      });
      expect(out.run.map((r) => r.id)).toEqual([out.e2, rIds.entryId]);
      expect(out.reassigned).toEqual([nr("crew", "work_order_not_accepted")]);
      expect(out.signRefused).toBe("RT409: not_ready: crew:work_order_not_accepted");
      expect(out.accepted).toEqual([]);
      expect(out.signed).toBe("no error");
      expect(out.moved).toEqual([nr("site_weather_safety", "site_review_missing")]);
      expect(out.run3).toHaveLength(1);
    });

    it("20: after an accepted change order the crew line reads work_order_missing until a work order names the new contract version", async () => {
      const out = await scratch(async (c) => {
        const before = await heads(c, R);
        const v = await rawChangeVersion(c, { rootVersionId: R.e.versionId, totalCents: R.e.totalCents + 120000n, kind: "scope", reason: "Synthetic: two more squares", holdDays: 30 });
        await rawApproveChange(c, v.versionId);
        await acceptChange(c, v.versionId);
        const split = splitThree(R.e.totalCents);
        const s1 = (await c.query<{ id: string }>("select id from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1", [R.e.agreementId])).rows[0]!.id;
        await rawSchedule(c, {
          agreementId: R.e.agreementId, amounts: { deposit: 300000n, progress: 300000n, final: 400000n + 120000n }, scheduleNumber: 2, supersedesId: s1, versionId: v.versionId,
          contractCents: R.e.totalCents + 120000n,
        });
        void split;
        const after = await heads(c, R);
        const stale = await blockers(c, R);
        const staleSign = await trySign(c, R);
        const staleCv = await trySign(c, R, { cv: before.cv });
        const w2 = await addWorkOrder(c, R, 2, rIds.woId, after.cv!);
        const unaccepted = await blockers(c, R);
        await decide(c, w2, rIds.crewId!);
        return { before, after, stale, staleSign, staleCv, unaccepted, ready: await blockers(c, R), readySign: await trySign(c, R), cv: v.versionId };
      });
      expect(out.after.cv).toBe(out.cv);
      expect(out.after.cv).not.toBe(out.before.cv);
      expect(out.stale).toEqual([nr("crew", "work_order_missing")]);
      expect(out.staleSign).toMatch(/^RT409: not_ready: crew:work_order_missing$/);
      expect(out.staleCv).toMatch(/^RT409: readiness_moved: /);
      expect(out.unaccepted).toEqual([nr("crew", "work_order_not_accepted")]);
      expect(out.ready).toEqual([]);
      expect(out.readySign).toBe("no error");
    });
  });

  describe("later facts never touch an earlier sign-off", () => {
    it("21: FX09-e2: a real reversal of the deposit makes pre_start_payment deposit_not_paid; the earlier sign-off is md5-identical and no readiness row is written", async () => {
      expect(await owner((c) => blockers(c, X))).toEqual([]);
      const id = await owner((c) => sign(c, X));
      const rowSql = "select * from readiness_signoff where project_id = $1";
      const before = await owner((c) => md5Rows(c, rowSql, [X.e.projectId]));
      const rowsBefore = await signCount(X);
      const settledId = (await w.pool.query<{ id: string }>("select id from payment_event where agreement_id = $1 and kind = 'settled'", [X.e.agreementId])).rows[0]!.id;
      const rev = await pay(w, X.e.agreementId, { kind: "reversal", amount: "3000.00", relatesTo: settledId, payerType: "homeowner", occurredOn: await today(w) });
      expect(rev.status, JSON.stringify(rev.body)).toBe(201);
      expect(await owner((c) => blockers(c, X))).toEqual([nr("pre_start_payment", "deposit_not_paid")]);
      expect(await owner((c) => md5Rows(c, rowSql, [X.e.projectId]))).toBe(before);
      expect(await signCount(X)).toBe(rowsBefore);
      expect(await scratch((c) => trySign(c, X))).toBe("RT409: not_ready: pre_start_payment:deposit_not_paid");
      expect((await w.pool.query("select 1 from readiness_signoff where id = $1", [id])).rowCount).toBe(1);
      // the reversal wrote nothing else that reads as readiness
      expect(Number((await w.pool.query("select count(*) as n from readiness_signoff where project_id = $1", [X.e.projectId])).rows[0].n)).toBe(rowsBefore);
    });
  });

  describe("locks", () => {
    it("23: a sign-off waits for the quote-chain, the 'pay:' and the 'ready:' locks, each held by another transaction, and then proceeds", async () => {
      const keys = [`estimate_project:${R.e.projectId}`, `pay:${R.e.agreementId}`, `ready:${R.e.projectId}`];
      for (const key of keys) {
        const holder = await w.pool.connect();
        try {
          await holder.query("begin");
          await holder.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
          let done = false;
          const signing = scratch(async (c) => {
            const r = await trySign(c, R);
            done = true;
            return r;
          });
          await new Promise((r) => setTimeout(r, 600));
          expect(done, `waits for ${key.split(":")[0]}`).toBe(false);
          await holder.query("commit");
          expect(await signing).toBe("no error");
        } finally {
          await holder.query("rollback").catch(() => undefined);
          holder.release();
        }
      }
    });
  });

  describe("tenancy", () => {
    it("22: company B sees none of company A's rows, and cannot sign for A's project", async () => {
      await owner((c) => sign(c, R));
      expect(await signCount(R)).toBeGreaterThan(0);
      const seen = await asMember(w, w.ownerB, async (c) => ({
        rows: Number((await c.query<{ n: string }>("select count(*) as n from readiness_signoff")).rows[0]!.n),
        blockers: (await c.query<Blocker>("select line, code, status from readiness_blockers($1, $2)", [w.companyA, R.e.projectId])).rows[0],
      }));
      expect(seen.rows).toBe(0);
      expect(seen.blockers).toEqual(nr("agreement", "agreement_missing"));
      const asB = await asMember(w, w.ownerB, async (c) => attemptWithMessage(c, SIGN_SQL, [R.e.projectId, R.e.agreementId, R.e.versionId, randomUUID(), randomUUID(), factsText(), sha(factsText()), k(), SHA]));
      expect(asB).toMatch(/^(42501|RT409): /);
      const direct = await asMember(w, w.ownerB, (c) =>
        attemptWithMessage(c, `insert into readiness_signoff (company_id, project_id, agreement_id, contract_version_id, work_order_version_id, schedule_entry_id, schema, facts_json, facts_sha256, idempotency_key, request_sha256)
          values ($1, $2, $3, $4, $5, $6, 'rooftec.readiness/1', $7, $8, $9, $10)`, [w.companyA, R.e.projectId, R.e.agreementId, R.e.versionId, rIds.woId, rIds.entryId, factsText(), sha(factsText()), k(), SHA]),
      );
      expect(direct).toMatch(/^(42501): /);
    });
  });
});
