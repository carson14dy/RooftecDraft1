import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lienView, recordMaterialDay, recordWorkDay } from "../../server/lien";
import { backdateExecution, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// A12a (plan 1.4f, A10's open item): the lien reader's physical-completion cutoff is wired. Only a work day or a material
// delivery dated up to the day of physical completion counts; a later one stays listed and never moves the deadline. The
// accepted days are a test seam here (120 is a test input, not a recorded value). Synthetic values only.

const DAYS = { days: 120n, coversThrough: "2028-12-31" };
const NOT_ACCEPTED = { days: null, coversThrough: "2028-12-31" };

describe.skipIf(!hasDatabase)("A12a: the lien reader stops counting at physical completion", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("a12alien");
  });
  afterAll(async () => w?.close?.());

  const sql = async (text: string, params: unknown[]) => (await w.pool.query(text, params)).rows[0].d as string;
  const today = (ea: ExecutedAgreement, plus = 0) => sql("select to_char(((now() at time zone $1)::date) + $2::int,'YYYY-MM-DD') d", [ea.timeZone, plus]);
  const work = (ea: ExecutedAgreement, day: string) =>
    asMember(w, w.ownerA, (c: pg.PoolClient) => recordWorkDay(c, ea.agreementId, { day: day as never, kind: "work", correctsId: null, note: null, key: key("wd"), requestSha256: sha256(`w|${day}`) }, NOT_ACCEPTED));
  const material = (ea: ExecutedAgreement, day: string) =>
    asMember(w, w.ownerA, (c: pg.PoolClient) => recordMaterialDay(c, ea.agreementId, { day: day as never, kind: "delivery", correctsId: null, note: null, key: key("md"), requestSha256: sha256(`m|${day}`) }, NOT_ACCEPTED));
  const view = (ea: ExecutedAgreement, input = DAYS) => asMember(w, w.ownerA, (c: pg.PoolClient) => lienView(c, ea.agreementId, input));
  const aged = async () => {
    const ea = await executedAgreement(w);
    await backdateExecution(w, ea.agreementId, 20);
    return ea;
  };
  /** Physical completion with the day entered `ago` days back (the record itself is made now: recording late never moves the cutoff). The guard's own conditions (photos, punch list) are tested in t15-closeout-sql; here the row is the fact. */
  async function completedAgo(ea: ExecutedAgreement, ago: number, supersedes: string | null = null): Promise<string> {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      const r = await c.query<{ id: string }>(
        `insert into completion_record (company_id, project_id, kind, idempotency_key, request_sha256, created_by, created_at, created_xact, completed_on, supersedes_id)
         values ($1, $2, 'physical', $3, $4, $5, now(), 0, (select (now() at time zone c.time_zone)::date from company c where c.id = $1) - $6::int, $7) returning id`,
        [w.companyA, ea.projectId, key("phys"), sha256("physical"), w.ownerA.userId, ago, supersedes],
      );
      await c.query("commit");
      return r.rows[0]!.id;
    } catch (error) {
      await c.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
  }

  it("with no physical completion recorded every work day and delivery counts, as before", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -5));
    await material(ea, await today(ea, -2));
    const v = await view(ea);
    expect(v.physicalCompletionOn).toBeNull();
    expect(v.lastWorkDay).toEqual({ known: true, value: await today(ea, -5) });
    expect(v.lastMaterialDay).toEqual({ known: true, value: await today(ea, -2) });
    expect(v.lienBasis).toBe("material_delivery");
  });

  it("a work day and a delivery dated after the completion day stay listed and never count", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -8));
    await work(ea, await today(ea, -3));
    await material(ea, await today(ea, -6));
    await material(ea, await today(ea, -2));
    await completedAgo(ea, 4);
    const v = await view(ea);
    expect(v.physicalCompletionOn).toBe(await today(ea, -4));
    // the later work day (-3) and delivery (-2) are listed...
    expect(v.workDays.map((d) => d.day).sort()).toEqual([await today(ea, -8), await today(ea, -3)]);
    expect(v.materialDays.map((d) => d.day).sort()).toEqual([await today(ea, -6), await today(ea, -2)]);
    // ...and neither moves the dates: the last counted ones are -8 and -6
    expect(v.lastWorkDay).toEqual({ known: true, value: await today(ea, -8) });
    expect(v.lastMaterialDay).toEqual({ known: true, value: await today(ea, -6) });
    expect(v.lienBasis).toBe("material_delivery");
    const expected = await sql("select to_char(($1::date) + 120, 'YYYY-MM-DD') d", [await today(ea, -6)]);
    expect(v.lienDeadline).toEqual({ known: true, value: expected });
  });

  it("the completion day itself counts; with every date after it the deadline reads unknown and names why", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -4));
    await completedAgo(ea, 4);
    expect((await view(ea)).lastWorkDay).toEqual({ known: true, value: await today(ea, -4) });
    const late = await aged();
    await work(late, await today(late, -1));
    await material(late, await today(late, -1));
    await completedAgo(late, 3);
    const v = await view(late);
    expect(v.lastWorkDay.known).toBe(false);
    expect(v.lastMaterialDay.known).toBe(false);
    expect(v.lienDeadline).toEqual({ known: false, reason: "no work day or material delivery recorded" });
  });

  it("the cutoff is the entered day of the current record: a correction to an earlier day moves it earlier and drops what is after it", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -8));
    await work(ea, await today(ea, -3));
    const first = await completedAgo(ea, 2);
    expect((await view(ea)).lastWorkDay).toEqual({ known: true, value: await today(ea, -3) });
    await completedAgo(ea, 5, first);
    const v = await view(ea);
    expect(v.physicalCompletionOn).toBe(await today(ea, -5));
    expect(v.lastWorkDay).toEqual({ known: true, value: await today(ea, -8) });
  });
});
