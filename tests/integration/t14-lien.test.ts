import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { HttpError } from "../../server/authorize";
import { lienView, recordWorkDay } from "../../server/lien";
import { readyToExecute, sha256, backdateExecution } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 (C11, CLK-9): work days and the lien deadline at function level, on the request role. Synthetic values only;
// the 120 days lives here, never in production.

const SYNTH = { days: 120n, coversThrough: "2028-12-31" };
const PROD = { days: null, coversThrough: "2028-12-31" };

describe.skipIf(!hasDatabase)("T14: work days and the lien deadline", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14lien");
  });
  afterAll(async () => {
    await w?.close?.();
  });

  const sql = async (text: string, params: unknown[]) => (await w.pool.query(text, params)).rows[0].d as string;
  const today = (ea: ExecutedAgreement, plus = 0) => sql("select to_char(((now() at time zone $1)::date) + $2::int,'YYYY-MM-DD') d", [ea.timeZone, plus]);
  const record = (
    ea: ExecutedAgreement,
    day: string,
    lien: { days: bigint | null; coversThrough: string } = SYNTH,
    over: { correctsId?: string | null; note?: string | null; key?: string; body?: string; agreementId?: string } = {},
  ) =>
    asMember(w, w.ownerA, (c: pg.PoolClient) =>
      recordWorkDay(
        c,
        over.agreementId ?? ea.agreementId,
        { day, correctsId: over.correctsId ?? null, note: over.note ?? null, key: over.key ?? key("wd"), requestSha256: sha256(over.body ?? `${day}|${over.correctsId ?? ""}|${over.note ?? ""}`) },
        lien,
      ),
    );
  const view = (ea: ExecutedAgreement, lien = SYNTH) => asMember(w, w.ownerA, (c: pg.PoolClient) => lienView(c, ea.agreementId, lien));
  const refused = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      expect(e).toBeInstanceOf(HttpError);
      return e as HttpError;
    }
    throw new Error("expected a refusal");
  };

  it("no work day: the last work day and the deadline are unknown", async () => {
    const ea = await executedAgreement(w);
    const v = await view(ea);
    expect(v.workDays).toEqual([]);
    expect(v.lastWorkDay).toEqual({ known: false, reason: "no contractor work day recorded" });
    expect(v.lienDeadline.known).toBe(false);
  });

  it("production (CLK-9 unset): a work day is known, the deadline is unknown and names CLK-9", async () => {
    const ea = await executedAgreement(w);
    const t = await today(ea);
    const r = await record(ea, t, PROD);
    expect(r.replayed).toBe(false);
    expect(r.lien.lastWorkDay).toEqual({ known: true, value: t });
    expect(r.lien.lienDeadline).toEqual({ known: false, reason: "lien days not yet accepted in Settings (CLK-9)" });
    expect(r.lien.lienDeadlineLabel).toBe("lien days not yet accepted in Settings (CLK-9)");
  });

  it("synthetic 120 days: the deadline is the last work day plus 120, labelled provisional", async () => {
    const ea = await executedAgreement(w);
    const t = await today(ea);
    const r = await record(ea, t, SYNTH, { note: "  tear-off  " });
    const want = await today(ea, 120);
    expect(r.lien.lienDeadline).toEqual({ known: true, value: want });
    expect(r.lien.lienDeadlineLabel).toBe("provisional - counsel");
    expect(r.workDay.note).toBe("tear-off");
    expect(r.workDay.entered.userId).toBe(w.ownerA.userId);
    expect(r.workDay.entered.name).not.toBeNull();
    expect(r.workDay.superseded).toBe(false);
  });

  it("past the holiday table the deadline is unknown", async () => {
    const ea = await executedAgreement(w);
    const t = await today(ea);
    const r = await record(ea, t, { days: 120n, coversThrough: await today(ea, 30) });
    expect(r.lien.lienDeadline.known).toBe(false);
    if (!r.lien.lienDeadline.known) expect(r.lien.lienDeadline.reason).toContain("past the holiday table");
    expect(r.lien.lienDeadlineLabel).toContain("past the holiday table");
  });

  it("corrections: the corrected row is superseded and the correction carries its own day", async () => {
    const ea = await executedAgreement(w);
    await backdateExecution(w, ea.agreementId, 10);
    const a = await record(ea, await today(ea, -5));
    const b = await record(ea, await today(ea, -2));
    expect((await view(ea)).lastWorkDay).toEqual({ known: true, value: await today(ea, -2) });
    const c = await record(ea, await today(ea, -8), SYNTH, { correctsId: b.workDay.id });
    const v = c.lien;
    expect(v.workDays.map((x) => [x.id, x.superseded])).toEqual([
      [a.workDay.id, false],
      [b.workDay.id, true],
      [c.workDay.id, false],
    ]);
    expect(v.workDays[2]!.correctsId).toBe(b.workDay.id);
    expect(v.lastWorkDay).toEqual({ known: true, value: await today(ea, -5) });
    const again = await refused(record(ea, await today(ea, -3), SYNTH, { correctsId: b.workDay.id }));
    expect([again.status, again.code]).toEqual([409, "already_corrected"]);
    const other = await executedAgreement(w);
    const o = await record(other, await today(other));
    const bad = await refused(record(ea, await today(ea, -1), SYNTH, { correctsId: o.workDay.id }));
    expect(bad.status).toBe(400);
    const unknownId = await refused(record(ea, await today(ea, -1), SYNTH, { correctsId: "00000000-0000-4000-8000-000000000000" }));
    expect(unknownId.status).toBe(400);
  });

  it("range, state and replay", async () => {
    const ea = await executedAgreement(w);
    expect((await refused(record(ea, await today(ea, -1)))).status).toBe(400);
    const fut = await refused(record(ea, await today(ea, 1)));
    expect([fut.status, fut.code]).toEqual([400, "invalid"]);
    expect(fut.message).toContain("between the executed day");
    const missing = await refused(record(ea, await today(ea), SYNTH, { agreementId: "00000000-0000-4000-8000-000000000000" }));
    expect(missing.status).toBe(404);
    const long = await refused(record(ea, await today(ea), SYNTH, { note: "x".repeat(501) }));
    expect(long.status).toBe(400);

    const k = key("wd");
    const first = await record(ea, await today(ea), SYNTH, { key: k, body: "one" });
    const again = await record(ea, await today(ea), SYNTH, { key: k, body: "one" });
    expect(again.replayed).toBe(true);
    expect(again.workDay.id).toBe(first.workDay.id);
    const clash = await refused(record(ea, await today(ea), SYNTH, { key: k, body: "two" }));
    expect([clash.status, clash.code]).toEqual([409, "key_reused"]);
    expect((await view(ea)).workDays).toHaveLength(1);

    const r = await readyToExecute(w);
    const ne = await refused(
      asMember(w, w.ownerA, (c: pg.PoolClient) =>
        recordWorkDay(c, r.agreement.id, { day: "2026-11-08", correctsId: null, note: null, key: key("wd"), requestSha256: sha256("x") }, SYNTH),
      ),
    );
    expect([ne.status, ne.code]).toEqual([409, "not_executed"]);
  });
});
