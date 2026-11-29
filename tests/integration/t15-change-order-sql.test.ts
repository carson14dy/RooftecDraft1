import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, attemptWithMessage, backdateExecution } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { accept, newOption, prepared, CASH } from "./quote-helpers";
import {
  acceptChange, md5Rows, rawAcceptChange, rawApproveChange, rawChangeDocument, rawChangeEvidence, rawChangeOrder, rawChangeReturnFile, rawChangeVersion, t15World,
} from "./t15-sql-helpers";

// T15 (P05; D1 signed 2026-11-16; invariants 2, 3, 10; FX07, FX10): change orders at the database layer. Raw SQL as rooftec_app
// under the signed tenant context. A change is a new version of the accepted option that amends its root; the root,
// its documents and its agreement never change. Every value is synthetic.

const CHANGE = 100000n;
/** The agreement lifecycle columns an insert must leave empty (agreement_guard's list, less state, revision and updated_at). */
const LIFECYCLE = [
  "oral_notice_at", "oral_notice_by", "oral_notice_recorded_by", "oral_notice_recorded_at", "executed_at", "executed_by", "executed_xact", "execution_key",
  "acceptance_evidence_id", "hold_released_at", "hold_release_kind", "hold_override_reason", "hold_released_by", "work_commenced_at", "cancellation_sent_at",
  "cancellation_received_at", "cancellation_method", "cancellation_note", "cancellation_file_id", "refund_due_by", "cancelled_by", "cancelled_at", "cancelled_xact",
  "void_reason", "voided_by", "voided_at",
];

class Rollback {
  constructor(readonly value: unknown) {}
}

describe.skipIf(!hasDatabase)("T15: change orders in SQL", () => {
  let w: World;
  let ea: ExecutedAgreement;
  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  /** Runs fn in a transaction that is always rolled back; returns what fn returned. */
  async function scratch<T>(fn: (c: pg.PoolClient) => Promise<T>, as = w.ownerA): Promise<T> {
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
  const attempt = (c: pg.PoolClient, fn: () => Promise<unknown>) => attemptWithMessage(c, fn);
  const total = (e: ExecutedAgreement, plus = CHANGE) => e.totalCents + plus;
  const state = async (id: string) => (await w.pool.query("select state, amends_id from estimate_version where id = $1", [id])).rows[0] as { state: string; amends_id: string | null };

  beforeAll(async () => {
    w = await t15World("t15co");
    ea = await executedAgreement(w);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("1: swaps the one-accepted index for one accepted root", async () => {
    const { rows } = await w.pool.query<{ indexname: string; indexdef: string }>("select indexname, indexdef from pg_indexes where tablename = 'estimate_version' and indexname like 'estimate_version_one_accepted%'");
    expect(rows.map((r) => r.indexname)).toEqual(["estimate_version_one_accepted_root"]);
    expect(rows[0]!.indexdef).toMatch(/UNIQUE INDEX estimate_version_one_accepted_root .*\(company_id, project_id\)/);
    expect(rows[0]!.indexdef).toMatch(/state = 'accepted'::quote_version_state\) AND \(amends_id IS NULL\)/);
  });

  it("2: an accepted root takes no update (state, amends_id, content)", async () => {
    const out = await scratch(async (c) => ({
      state: await attemptWithMessage(c, "update estimate_version set state = 'voided', state_reason = 'Synthetic: raw void' where id = $1", [ea.versionId]),
      amends: await attemptWithMessage(c, "update estimate_version set amends_id = id where id = $1", [ea.versionId]),
      content: await attemptWithMessage(c, "update estimate_version set base_cents = base_cents + 1 where id = $1", [ea.versionId]),
      reason: await attemptWithMessage(c, "update estimate_version set state_reason = 'Synthetic' where id = $1", [ea.versionId]),
    }));
    for (const [k, v] of Object.entries(out)) expect(v, k).toMatch(/^42501: /);
    expect(out.state).toContain("accepted and never changes");
  });

  it("2b: amends_id is frozen on a change version that is not accepted yet: no column grant, and the guard behind it (42501)", async () => {
    const made = await asOwner((c) => rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea) }));
    const asApp = await scratch((c) => attemptWithMessage(c, "update estimate_version set amends_id = null where id = $1", [made.versionId]));
    expect(asApp).toMatch(/^42501: permission denied/);
    // The owner role passes the grants, so the carried-forward guard is what refuses it.
    const raw = await w.pool.connect();
    try {
      const out: Record<string, string> = {};
      for (const [k, sql] of [
        ["cleared", "update estimate_version set amends_id = null where id = $1"],
        ["withMove", "update estimate_version set amends_id = null, state = 'voided', state_reason = 'Synthetic' where id = $1"],
      ] as const) {
        await raw.query("begin");
        out[k] = await attemptWithMessage(raw, sql, [made.versionId]);
        await raw.query("rollback");
      }
      for (const [k, v] of Object.entries(out)) expect(v, k).toMatch(/^42501: .*content is frozen/);
    } finally {
      raw.release();
    }
  });

  it("3: a second root accepted on another option is refused (another_version_accepted)", async () => {
    const p = await approvedProject(w, false);
    const optionB = await newOption(w, w.ownerA, p.projectId, "Option B");
    const b = await prepared(w, w.ownerA, p.projectId, { pricing: CASH, optionId: optionB });
    const approvedB = await w.request(w.ownerA, "POST", `/api/quote-versions/${b.version.id}/approve`, { revision: b.version.revision, snapshotSha256: b.hashes.snapshotSha256 });
    expect(approvedB.status, JSON.stringify(approvedB.body)).toBe(200);
    const first = await accept(w, w.ownerA, p.versionId);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const second = await accept(w, w.ownerA, b.version.id);
    expect(second.status).toBe(409);
    expect(JSON.stringify(second.body)).toContain("another_version_accepted");
  });

  it("4: a non-change successor and a version on another option are refused (version_accepted)", async () => {
    const out = await scratch(async (c) => {
      const o2 = (await c.query<{ id: string }>("insert into estimate_option (company_id, project_id, position, name) values (app_company_id(), $1, 2, 'Option B') returning id", [ea.projectId])).rows[0]!.id;
      return {
        plain: await attempt(c, () => rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea), amendsId: null, skipChangeOrder: true })),
        other: await attempt(c, () => rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea), amendsId: null, optionId: o2, skipChangeOrder: true })),
      };
    });
    expect(out.plain).toMatch(/^RT409: version_accepted: this project has an accepted version; changes go through a change order$/);
    expect(out.other).toMatch(/^RT409: version_accepted: /);
  });

  it("5: a change amending the root commits with its change_order, and amends_id is then frozen", async () => {
    const e = await executedAgreement(w);
    const made = await asOwner((c) => rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e), kind: "scope", reason: "Synthetic: two more squares", midInstall: true }));
    const co = (await w.pool.query("select * from change_order where version_id = $1", [made.versionId])).rows[0];
    expect(co).toMatchObject({ root_version_id: e.versionId, base_version_id: e.versionId, kind: "scope", mid_install: true });
    expect(BigInt(co.old_total_cents)).toBe(e.totalCents);
    expect(BigInt(co.new_total_cents)).toBe(total(e));
    expect(BigInt(co.change_cents)).toBe(CHANGE);
    expect(await state(made.versionId)).toEqual({ state: "draft", amends_id: e.versionId });
    const frozen = await asOwner((c) => attemptWithMessage(c, "update estimate_version set amends_id = null where id = $1", [made.versionId]));
    expect(frozen).toMatch(/^42501: /);
    const afterRoot = await state(e.versionId);
    expect(afterRoot).toEqual({ state: "accepted", amends_id: null });
    // the change_order row is append-only
    const upd = await asOwner((c) => attemptWithMessage(c, "update change_order set reason = 'x' where id = $1", [made.changeOrderId]));
    expect(upd).toMatch(/^42501: /);
  });

  it("6: a change needs the root's executed agreement, at prepare and at accept", async () => {
    // An accepted root with no agreement at all.
    const p = await approvedProject(w, false);
    const acc = await accept(w, w.ownerA, p.versionId);
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    const none = await scratch((c) => attemptWithMessage(c, () => rawChangeVersion(c, { rootVersionId: p.versionId, totalCents: 9_000_000n, skipChangeOrder: true })));
    expect(none).toMatch(/^RT409: change_needs_executed_agreement: /);
    // An approved, not accepted root is not a root yet.
    const q = await approvedProject(w, false);
    const unaccepted = await scratch((c) => attemptWithMessage(c, () => rawChangeVersion(c, { rootVersionId: q.versionId, totalCents: 9_000_000n, skipChangeOrder: true })));
    expect(unaccepted).toMatch(/^RT409: change_needs_accepted_root: /);
    // Cancelled after execution: a new change and the acceptance of one prepared earlier are both refused.
    const e = await executedAgreement(w);
    await backdateExecution(w, e.agreementId, 30);
    const out = await scratch(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e) });
      await rawApproveChange(c, v.versionId);
      const file = await rawChangeReturnFile(c, v.versionId);
      const ev = await rawChangeEvidence(c, v.versionId, file);
      const cancel = await attemptWithMessage(
        c,
        "update agreement set state = 'cancelled', cancellation_sent_at = now() - interval '2 hours', cancellation_received_at = now() - interval '1 hour', cancellation_method = 'mail' where id = $1",
        [e.agreementId],
      );
      await c.query("update agreement set state = 'cancelled', cancellation_sent_at = now() - interval '2 hours', cancellation_received_at = now() - interval '1 hour', cancellation_method = 'mail' where id = $1", [e.agreementId]);
      return {
        cancel,
        accept: await attempt(c, () => rawAcceptChange(c, v.versionId, ev)),
        prepare: await attempt(c, () => rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e, 2n * CHANGE), skipChangeOrder: true, number: 3, supersedesId: v.versionId })),
      };
    });
    expect(out.cancel).toBe("no error");
    expect(out.accept).toMatch(/^RT409: change_needs_executed_agreement: /);
    expect(out.prepare).toMatch(/^RT409: change_needs_executed_agreement: /);
  });

  it("7: the change_order row is required, checked against the database's own figures, and written with its version", async () => {
    const e = await executedAgreement(w);
    // no change_order: the commit fails
    let missing = "";
    try {
      await asOwner((c) => rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e), skipChangeOrder: true }));
    } catch (error) {
      const x = error as { code?: string; message?: string };
      missing = `${x.code}: ${x.message}`;
    }
    expect(missing).toMatch(/^RT409: change_order_missing: /);
    expect((await w.pool.query("select count(*)::int as n from estimate_version where project_id = $1", [e.projectId])).rows[0].n).toBe(1);

    const out = await scratch(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e), skipChangeOrder: true });
      const id = v.versionId;
      return {
        base: await attempt(c, () => rawChangeOrder(c, id, {}, { baseVersionId: id })),
        old: await attempt(c, () => rawChangeOrder(c, id, {}, { oldTotalCents: e.totalCents + 1n })),
        mismatch: await attempt(c, () => rawChangeOrder(c, id, { lines: [{ text: "Synthetic line", cents: 50000n }] })),
        mismatchTwo: await attempt(c, () => rawChangeOrder(c, id, { lines: [{ text: "Synthetic line", cents: 150000n }, { text: "Credit line", cents: -40000n }] })),
        zero: await attempt(c, () => rawChangeOrder(c, id, { lines: [{ text: "Synthetic line", cents: 0n }] })),
        blank: await attempt(c, () => rawChangeOrder(c, id, { lines: [{ text: "   ", cents: 100000n }] })),
        extraKey: await attempt(c, () =>
          c.query(
            `insert into change_order (company_id, project_id, option_id, version_id, root_version_id, base_version_id, kind, reason, mid_install, old_total_cents, new_total_cents, change_cents, change_lines)
             select company_id, project_id, option_id, id, amends_id, amends_id, 'price', 'Synthetic', false, $2::bigint, total_cents, total_cents - $2::bigint, '[{"text":"a","cents":"100000","x":1}]'::jsonb from estimate_version where id = $1`,
            [id, e.totalCents.toString()],
          ),
        ),
        numberCents: await attempt(c, () =>
          c.query(
            `insert into change_order (company_id, project_id, option_id, version_id, root_version_id, base_version_id, kind, reason, mid_install, old_total_cents, new_total_cents, change_cents, change_lines)
             select company_id, project_id, option_id, id, amends_id, amends_id, 'price', 'Synthetic', false, $2::bigint, total_cents, total_cents - $2::bigint, '[{"text":"a","cents":100000}]'::jsonb from estimate_version where id = $1`,
            [id, e.totalCents.toString()],
          ),
        ),
        good: await attempt(c, () => rawChangeOrder(c, id, { lines: [{ text: "Synthetic line", cents: CHANGE }] })),
      };
    });
    expect(out.base).toMatch(/^RT409: contract_version_moved: /);
    expect(out.old).toMatch(/^42501: /);
    expect(out.mismatch).toMatch(/^RT409: lines_mismatch: /);
    expect(out.mismatchTwo).toMatch(/^RT409: lines_mismatch: /);
    expect(out.zero).toMatch(/^23514: /);
    expect(out.blank).toMatch(/^23514: /);
    expect(out.extraKey).toMatch(/^23514: /);
    expect(out.numberCents).toMatch(/^23514: /);
    expect(out.good).toBe("no error");

    // a change_order for a version committed earlier is refused: it is written in its version's transaction
    const made = await asOwner((c) => rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e) }));
    const later = await asOwner((c) => attemptWithMessage(c, () => rawChangeOrder(c, made.versionId, {})));
    expect(later).toMatch(/^42501: a change order is written with its version/);
  });

  it("8: a change must supersede the option head and amend an accepted root of its own option", async () => {
    const e = await executedAgreement(w);
    const first = await asOwner((c) => rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e) }));
    const out = await scratch(async (c) => ({
      notHead: await attempt(c, () => rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e, 2n * CHANGE), supersedesId: e.versionId, number: 3, skipChangeOrder: true })),
      sameNumber: await attempt(c, () => rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e, 2n * CHANGE), supersedesId: e.versionId, number: 2, skipChangeOrder: true })),
      earlierChange: await attempt(c, () => rawChangeVersion(c, { rootVersionId: e.versionId, amendsId: first.versionId, totalCents: total(e, 2n * CHANGE), skipChangeOrder: true })),
    }));
    expect(out.notHead).toMatch(/^RT409: head_moved: /);
    expect(out.sameNumber).toMatch(/^RT409: head_moved: /);
    expect(out.earlierChange).toMatch(/^RT409: change_needs_accepted_root: /);
    // another option's version, and a version of another project, are not roots of this one
    const p = await approvedProject(w, false);
    const other = await scratch((c) => attemptWithMessage(c, () => rawChangeVersion(c, { rootVersionId: e.versionId, amendsId: p.versionId, totalCents: total(e, 2n * CHANGE), skipChangeOrder: true })));
    expect(other).toMatch(/^RT409: change_needs_accepted_root: /);
  });

  it("9: a change order has no agreement of its own", async () => {
    const out = await scratch(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea) });
      await rawApproveChange(c, v.versionId);
      return attemptWithMessage(
        c,
        `insert into agreement
         select (jsonb_populate_record(null::agreement, (to_jsonb(a) - $3::text[])
                  || jsonb_build_object('id', gen_random_uuid(), 'version_id', v.id, 'version_number', v.number, 'quote_document_sha256', v.document_sha256,
                                        'state', 'approved', 'idempotency_key', $4::text, 'revision', 1))).*
           from agreement a, estimate_version v where a.id = $1 and v.id = $2`,
        [ea.agreementId, v.versionId, LIFECYCLE, "change-agreement-key-1"],
      );
    });
    expect(out).toMatch(/^RT409: change_order_has_no_agreement: /);
  });

  it("10: a change order has its own customer document, free of anything internal", async () => {
    const out = await scratch(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea) });
      const id = v.versionId;
      const good = '{"number":null,"schema":"rooftec.change-order/1"';
      const res = {
        quoteDoc: await attempt(c, () => rawChangeDocument(c, id, { kind: "customer_quote" })),
        rootDoc: await attempt(c, () => rawChangeDocument(c, ea.versionId)),
        margin: await attempt(c, () => rawChangeDocument(c, id, { documentJson: `${good},"margin":1}` })),
        simulated: await attempt(c, () => rawChangeDocument(c, id, { documentJson: `${good},"note":"a Simulated page"}` })),
        constant: await attempt(c, () => rawChangeDocument(c, id, { documentJson: `${good},"note":"see MNY-7"}` })),
        number: await attempt(c, () => rawChangeDocument(c, id, { documentJson: '{"number":"7","schema":"rooftec.change-order/1"}' })),
        schema: await attempt(c, () => rawChangeDocument(c, id, { documentJson: '{"number":null,"schema":"rooftec.quote/1"}' })),
        notJson: await attempt(c, () => rawChangeDocument(c, id, { documentJson: "not json" })),
        notObject: await attempt(c, () => rawChangeDocument(c, id, { documentJson: "[1]" })),
        approved: "",
      };
      await rawApproveChange(c, id);
      res.approved = (await c.query<{ state: string }>("select state from estimate_version where id = $1", [id])).rows[0]!.state;
      return res;
    });
    expect(out.quoteDoc).toMatch(/^23514: /);
    expect(out.rootDoc).toMatch(/^(42501|23514): /);
    expect(out.margin).toMatch(/^42501: internal_figure: /);
    expect(out.simulated).toMatch(/^42501: internal_figure: /);
    expect(out.constant).toMatch(/^42501: internal_figure: /);
    expect(out.number).toMatch(/^42501: /);
    expect(out.schema).toMatch(/^42501: /);
    expect(out.notJson).toMatch(/^23514: /);
    expect(out.notObject).toMatch(/^42501: /);
    expect(out.approved).toBe("approved");
  });

  it("11: acceptance needs manual evidence naming the returned file; then the contract version moves and nothing before it supersedes", async () => {
    const out = await scratch(async (c) => {
      const one = await rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea) });
      const draftFile = await attempt(c, () => rawChangeReturnFile(c, one.versionId));
      const docSha = await rawApproveChange(c, one.versionId);
      const file = await rawChangeReturnFile(c, one.versionId);
      const wrongDoc = await attempt(c, () =>
        c.query(
          `insert into change_order_return_file (company_id, version_id, method, media_type, bytes, byte_size, sha256, document_sha256, idempotency_key, request_sha256)
           values (app_company_id(), $1, 'pdf_returned', 'application/pdf', '\\x255044462d31'::bytea, 6, encode(sha256('\\x255044462d31'::bytea), 'hex'), repeat('a', 64), 'wrong-doc-key', repeat('b', 64))`,
          [one.versionId],
        ),
      );
      const res: Record<string, string | boolean | bigint | null> = { draftFile, wrongDoc };
      res.simulated = await attempt(c, async () => rawAcceptChange(c, one.versionId, await rawChangeEvidence(c, one.versionId, file, { capabilityMode: "simulated" })));
      res.noReturnFile = await attempt(c, async () => rawAcceptChange(c, one.versionId, await rawChangeEvidence(c, one.versionId, file, { omitReturnFile: true })));
      res.hashDiffers = await attempt(c, async () => rawAcceptChange(c, one.versionId, await rawChangeEvidence(c, one.versionId, file, { documentSha256: "c".repeat(64) })));
      res.unknownFile = await attempt(c, async () => rawAcceptChange(c, one.versionId, await rawChangeEvidence(c, one.versionId, "00000000-0000-4000-8000-000000000000")));
      res.badFileId = await attempt(c, async () => rawAcceptChange(c, one.versionId, await rawChangeEvidence(c, one.versionId, "not-a-uuid")));
      // the evidence of the root's acceptance never serves a change
      const rootEv = (await c.query<{ id: string }>("select accepted_evidence_id as id from estimate_version where id = $1", [ea.versionId])).rows[0]!.id;
      res.rootEvidence = await attempt(c, () => rawAcceptChange(c, one.versionId, rootEv));
      // a later version carries its own file: another version's file does not serve
      const two = await rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea, 2n * CHANGE) });
      await rawApproveChange(c, two.versionId);
      const file2 = await rawChangeReturnFile(c, two.versionId);
      res.otherVersionsFile = await attempt(c, async () => rawAcceptChange(c, two.versionId, await rawChangeEvidence(c, two.versionId, file)));
      res.supersededVersion = await attempt(c, async () => rawAcceptChange(c, one.versionId, await rawChangeEvidence(c, one.versionId, file)));
      res.plainSuperseded = (await c.query<{ s: boolean }>("select version_is_superseded(app_company_id(), $1) as s", [one.versionId])).rows[0]!.s;
      res.rootSuperseded = (await c.query<{ s: boolean }>("select version_is_superseded(app_company_id(), $1) as s", [ea.versionId])).rows[0]!.s;
      // the proper acceptance of the head
      const ev = await rawChangeEvidence(c, two.versionId, file2);
      await rawAcceptChange(c, two.versionId, ev);
      res.contract = (await c.query<{ v: string }>("select agreement_contract_version(app_company_id(), $1) as v", [ea.agreementId])).rows[0]!.v === two.versionId;
      res.contractTotal = BigInt((await c.query<{ t: string }>("select contract_total_cents(app_company_id(), $1)::text as t", [ea.agreementId])).rows[0]!.t);
      res.rootAfter = (await c.query<{ s: boolean }>("select version_is_superseded(app_company_id(), $1) as s", [ea.versionId])).rows[0]!.s;
      res.changeAfter = (await c.query<{ s: boolean }>("select version_is_superseded(app_company_id(), $1) as s", [two.versionId])).rows[0]!.s;
      res.docSha = docSha.length === 64;
      return res;
    });
    expect(out.draftFile).toMatch(/^RT409: change_closed: /);
    expect(out.wrongDoc).toMatch(/^RT409: document_changed: /);
    for (const k of ["simulated", "noReturnFile", "hashDiffers", "unknownFile", "badFileId", "rootEvidence", "otherVersionsFile"]) expect(out[k], k).toMatch(/^RT409: change_evidence_missing: /);
    // "one" is superseded by "two" once two exists: the acceptance is refused (the evidence passes, the supersession does not)
    expect(out.supersededVersion).toMatch(/^RT409: superseded: /);
    expect(out.plainSuperseded).toBe(true);
    expect(out.rootSuperseded).toBe(false);
    expect(out.contract).toBe(true);
    expect(out.contractTotal).toBe(total(ea, 2n * CHANGE));
    expect(out.rootAfter).toBe(false);
    expect(out.changeAfter).toBe(false);
    expect(out.docSha).toBe(true);
  });

  it("11b: an accepted change makes its own version the contract version and leaves the root accepted", async () => {
    const out = await scratch(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea) });
      await rawApproveChange(c, v.versionId);
      const before = (await c.query<{ v: string; t: string }>("select agreement_contract_version(app_company_id(), $1) as v, contract_total_cents(app_company_id(), $1)::text as t", [ea.agreementId])).rows[0]!;
      await acceptChange(c, v.versionId);
      const after = (await c.query<{ v: string; t: string }>("select agreement_contract_version(app_company_id(), $1) as v, contract_total_cents(app_company_id(), $1)::text as t", [ea.agreementId])).rows[0]!;
      const superseded = (await c.query<{ s: boolean }>("select version_is_superseded(app_company_id(), $1) as s", [ea.versionId])).rows[0]!.s;
      const stored = (await c.query<{ state: string; valid_until: string | null }>("select state, valid_until::text from estimate_version where id = $1", [v.versionId])).rows[0]!;
      return { before, after, superseded, stored, id: v.versionId };
    });
    expect(out.before).toEqual({ v: ea.versionId, t: ea.totalCents.toString() });
    expect(out.after).toEqual({ v: out.id, t: total(ea).toString() });
    expect(out.superseded).toBe(false);
    expect(out.stored.state).toBe("accepted");
    expect(out.stored.valid_until).not.toBeNull();
  });

  it("12: the accepted root, its document, agreement and schedule are byte-identical across a change's acceptance", async () => {
    const e = await executedAgreement(w);
    const s1Amounts = splitThree(e.totalCents);
    const s1 = await asOwner((c) => rawSchedule(c, { agreementId: e.agreementId, amounts: s1Amounts }));
    const proofs = (c: pg.PoolClient) =>
      Promise.all([
        md5Rows(c, "select * from estimate_version where id = $1", [e.versionId]),
        md5Rows(c, "select * from estimate_document where version_id = $1", [e.versionId]),
        md5Rows(c, "select * from agreement where id = $1", [e.agreementId]),
        md5Rows(c, "select * from agreement_document where agreement_id = $1", [e.agreementId]),
        md5Rows(c, "select * from payment_schedule where id = $1", [s1]),
        md5Rows(c, "select * from installment where schedule_id = $1", [s1]),
        md5Rows(c, "select * from deadline_clock where agreement_id = $1", [e.agreementId]),
      ]);
    const before = await asOwner(proofs);
    expect(before.every((h) => h.length === 32)).toBe(true);
    const v = await asOwner(async (c) => {
      const made = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e) });
      await rawApproveChange(c, made.versionId);
      await acceptChange(c, made.versionId);
      // D2 (027): the accepted change and its schedule n+1 commit together; the final installment absorbs the change.
      await rawSchedule(c, {
        agreementId: e.agreementId, scheduleNumber: 2, supersedesId: s1, versionId: made.versionId, contractCents: total(e),
        amounts: { deposit: s1Amounts.deposit, progress: s1Amounts.progress, final: s1Amounts.final + CHANGE },
      });
      return made;
    });
    expect(await state(v.versionId)).toEqual({ state: "accepted", amends_id: e.versionId });
    const after = await asOwner(proofs);
    expect(after).toEqual(before);
    const docCount = (await w.pool.query("select kind, count(*)::int as n from estimate_document where version_id = any($1) group by kind order by kind", [[e.versionId, v.versionId]])).rows;
    expect(docCount).toEqual([{ kind: "change_order", n: 1 }, { kind: "customer_quote", n: 1 }]);
    // the accepted change takes no update, and a replayed acceptance changes nothing
    const own = await asOwner((c) => md5Rows(c, "select * from estimate_version where id = $1", [v.versionId]));
    const refused = await asOwner(async (c) => ({
      replay: await attemptWithMessage(c, "update estimate_version set state = 'accepted', acceptance_key = 'replayed-key-1' where id = $1", [v.versionId]),
      state: await attemptWithMessage(c, "update estimate_version set state = 'voided', state_reason = 'Synthetic' where id = $1", [v.versionId]),
      amends: await attemptWithMessage(c, "update estimate_version set amends_id = null where id = $1", [v.versionId]),
      reason: await attemptWithMessage(c, "update estimate_version set state_reason = 'Synthetic' where id = $1", [v.versionId]),
    }));
    for (const [k, r] of Object.entries(refused)) expect(r, k).toMatch(/^42501: /);
    expect(await asOwner((c) => md5Rows(c, "select * from estimate_version where id = $1", [v.versionId]))).toBe(own);
  });

  it("13: a second change builds on the first: a stale base is refused and the contract moves on", async () => {
    const e = await executedAgreement(w);
    const v2 = await asOwner(async (c) => {
      const made = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e) });
      await rawApproveChange(c, made.versionId);
      await acceptChange(c, made.versionId);
      return made.versionId;
    });
    const v2Proof = await asOwner((c) => md5Rows(c, "select * from estimate_version where id = $1", [v2]));
    const third = total(e, 250000n);
    const out = await scratch(async (c) => {
      const made = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: third, skipChangeOrder: true });
      return {
        stale: await attempt(c, () => rawChangeOrder(c, made.versionId, {}, { baseVersionId: e.versionId, oldTotalCents: e.totalCents })),
        amendsChange: await attempt(c, () => rawChangeVersion(c, { rootVersionId: e.versionId, amendsId: v2, totalCents: third, skipChangeOrder: true, number: 4, supersedesId: made.versionId })),
      };
    });
    expect(out.stale).toMatch(/^RT409: contract_version_moved: /);
    expect(out.amendsChange).toMatch(/^RT409: change_needs_accepted_root: /);
    const v3 = await asOwner(async (c) => {
      const made = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: third });
      await rawApproveChange(c, made.versionId);
      await acceptChange(c, made.versionId);
      return made;
    });
    const co = (await w.pool.query("select base_version_id, old_total_cents::text as old, change_cents::text as change from change_order where version_id = $1", [v3.versionId])).rows[0];
    expect(co).toEqual({ base_version_id: v2, old: total(e).toString(), change: "150000" });
    expect((await w.pool.query("select supersedes_id from estimate_version where id = $1", [v3.versionId])).rows[0].supersedes_id).toBe(v2);
    const now = await asOwner((c) => c.query<{ v: string; t: string }>("select agreement_contract_version(app_company_id(), $1) as v, contract_total_cents(app_company_id(), $1)::text as t", [e.agreementId]));
    expect(now.rows[0]).toEqual({ v: v3.versionId, t: third.toString() });
    expect(await state(v2)).toEqual({ state: "accepted", amends_id: e.versionId });
    expect(await asOwner((c) => md5Rows(c, "select * from estimate_version where id = $1", [v2]))).toBe(v2Proof);
  });

  it("14: project_has_accepted_version does not count the change's own contract lineage", async () => {
    const other = await approvedProject(w, false);
    const out = await scratch(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea) });
      const has = async (except: string | null) =>
        (await c.query<{ h: boolean }>("select project_has_accepted_version(app_company_id(), $1, $2) as h", [ea.projectId, except])).rows[0]!.h;
      return {
        change: await has(v.versionId),
        root: await has(ea.versionId),
        none: await has(null),
        otherProjectVersion: await has(other.versionId),
        unknown: await has("00000000-0000-4000-8000-000000000000"),
      };
    });
    expect(out).toEqual({ change: false, root: false, none: true, otherProjectVersion: true, unknown: true });
  });

  it("15: CLK-10 unset fails closed: no valid_until, so no acceptance", async () => {
    const out = await scratch(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: ea.versionId, totalCents: total(ea), holdDays: null });
      await rawApproveChange(c, v.versionId);
      const stored = (await c.query<{ valid_until: string | null }>("select valid_until::text from estimate_version where id = $1", [v.versionId])).rows[0]!;
      const file = await rawChangeReturnFile(c, v.versionId);
      const ev = await rawChangeEvidence(c, v.versionId, file);
      return { stored, accept: await attempt(c, () => rawAcceptChange(c, v.versionId, ev)) };
    });
    expect(out.stored.valid_until).toBeNull();
    expect(out.accept).toMatch(/^RT409: validity_unknown: /);
  });

  it("16: only Owner/Admin approves, files a returned change order or records the document; Crew writes nothing; an Estimator's typed price is refused", async () => {
    const e = await executedAgreement(w);
    const v = await asOwner(async (c) => {
      const made = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e) });
      await rawApproveChange(c, made.versionId);
      return made.versionId;
    });
    for (const m of [w.estimatorA, w.crewA]) {
      const out = await asMember(w, m, async (c) => ({
        file: await attempt(c, () => rawChangeReturnFile(c, v)),
        prepare: await attempt(c, () => rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e, 2n * CHANGE), skipChangeOrder: true, number: 3, supersedesId: v })),
      }));
      expect(out.file, m.email).toMatch(/^42501: only an active Owner\/Admin records a returned change order/);
      expect(out.prepare, m.email).toMatch(/^(42501|RT409): /);
    }
    const doc = await asMember(w, w.estimatorA, (c) => attempt(c, () => rawChangeDocument(c, v)));
    expect(doc).toMatch(/^42501: /);
  });
  it("A9 review F1: a delivery of purpose quote on a change version is refused by the database (change_not_a_quote); on the root it is not", async () => {
    const e = await executedAgreement(w);
    const insert = (c: pg.PoolClient, versionId: string, agreementId: string | null) =>
      c.query(
        `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
           recipient_snapshot, files, status, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, 'quote', 'in_person', 'manual', $4, null, '-',
                 delivery_bound_files(app_company_id(), 'quote', $2, $3), 'queued', $5, $6)`,
        [e.projectId, versionId, agreementId, e.ownerProjectContactId, `a9-raw-${versionId}`, "0".repeat(64)],
      );
    const out = await scratch(async (c) => {
      const made = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total(e) });
      await rawApproveChange(c, made.versionId);
      return { change: await attempt(c, () => insert(c, made.versionId, null)), root: await attempt(c, () => insert(c, e.versionId, null)) };
    });
    expect(out.change).toBe("RT409: change_not_a_quote: a change order is not sent as a quote");
    expect(out.root).not.toMatch(/change_not_a_quote/);
  });
});
