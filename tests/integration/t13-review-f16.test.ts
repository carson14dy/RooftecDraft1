import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import {
  PACK_48,
  agreementOf,
  attemptWithMessage,
  backdateExecution,
  execute,
  pg,
  rawAcceptAndRecord,
  rawExecuteMove,
  rawExecutedCopy,
  readyToExecute,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// Review F16: the database's second layer for the order hold, tested on its own (S32, CLK-7, invariant 10). Each case
// writes raw SQL as Owner/Admin on the request pool, so the server's holdState and route checks are out of the way and the
// triggers (agreement_guard's hold_release move, deadline_clock_guard's hold row) are what refuse. Clock shifts run in the
// test database only, in one transaction with the triggers set aside (tests/unit/no-trigger-bypass.test.ts allows that in tests/).

type ClockRow = { kind: string; due_at: Date | null; ended: boolean | null };

async function clocksOf(w: World, agreementId: string): Promise<Record<string, ClockRow>> {
  const { rows } = await w.pool.query<ClockRow>("select kind, due_at, due_at < now() as ended from deadline_clock where agreement_id = $1", [agreementId]);
  return Object.fromEntries(rows.map((r) => [r.kind, r]));
}

/** Moves one agreement into the past by an exact interval (SQL text), clock rows and local days included. Test database only. */
async function shiftExecution(w: World, agreementId: string, intervalSql: string) {
  const c = await w.pool.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const days = `round(extract(epoch from ${intervalSql}) / 86400)::int`;
    await c.query(
      `update agreement set approved_at = approved_at - ${intervalSql}, executed_at = executed_at - ${intervalSql},
              oral_notice_at = oral_notice_at - ${intervalSql}, oral_notice_recorded_at = oral_notice_recorded_at - ${intervalSql} where id = $1`,
      [agreementId],
    );
    await c.query(
      `update agreement_signature set signed_at_stated = signed_at_stated - ${intervalSql}, notice_acknowledged_at = notice_acknowledged_at - ${intervalSql},
              recorded_at = recorded_at - ${intervalSql} where agreement_id = $1`,
      [agreementId],
    );
    await c.query(
      `update deadline_clock set starts_at = starts_at - ${intervalSql}, due_at = due_at - ${intervalSql}, start_local_day = start_local_day - ${days},
              due_local_day = due_local_day - ${days} where agreement_id = $1`,
      [agreementId],
    );
    await c.query("commit");
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

/** The clocks of an agreement executed in this transaction (as rawClocks does), with the hold row written at greatest(SD, FTC) + offsetHours. */
async function rawClocksWithHoldAt(c: pg.PoolClient, agreementId: string, pack: typeof PACK_48, holdOffsetHours: number) {
  const { computeAgreementClocks } = await import("../../server/clocks");
  const a = (
    await c.query<{ at: string; tz: string; v: string; s: string }>(
      `select to_char(executed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at, time_zone as tz, rules_pack_version as v, rules_pack_sha256 as s
         from agreement where id = $1`,
      [agreementId],
    )
  ).rows[0]!;
  const clocks = await computeAgreementClocks(c, { executedAt: a.at, timeZone: a.tz, pack });
  for (const row of clocks.rows) {
    const dueAt =
      row.kind === "hold"
        ? `coalesce($6::timestamptz, (select greatest(s.due_at, f.due_at) + make_interval(hours => ${Number(holdOffsetHours)}) from deadline_clock s, deadline_clock f
            where s.agreement_id = $1 and s.kind = 'sd_signing' and f.agreement_id = $1 and f.kind = 'ftc'))`
        : "$6::timestamptz";
    await c.query(
      `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, unknown_reason, rule, rules_pack_version, rules_pack_sha256)
       values (app_company_id(), $1, $2, $3, $4::timestamptz, $5::date, ${dueAt}, $7::date, $8, $9, $10, $11)`,
      [agreementId, row.kind, row.trigger, row.startsAt, row.startLocalDay, row.kind === "hold" ? null : row.dueAt, row.dueLocalDay, row.unknownReason, JSON.stringify(row.rule), a.v, a.s],
    );
  }
}

async function setupWorld(tag: string, rulesPack?: typeof PACK_48): Promise<World> {
  const w = await createWorld({ engineSettings: syntheticFull(tag), ...(rulesPack ? { rulesPack } : {}) });
  await addPrices(w, w.ownerA, ODD_PRICES);
  const company = await w.request(w.ownerA, "GET", "/api/company");
  await w.request(w.ownerA, "PATCH", "/api/company", { name: company.body.name, revision: company.body.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" });
  await w.request(w.ownerA, "PUT", "/api/company/legal", { companyPhone: "605-555-0100" });
  return w;
}

describe.skipIf(!hasDatabase)("F16: the hold's database backstops, with the real rules pack (CLK-6 unset)", () => {
  let w: World;
  beforeAll(async () => {
    w = await setupWorld("t13rf16");
  });
  afterAll(async () => w?.close());

  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);
  const override = "update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'Synthetic' where id = $1";

  it("refuses an override while the SD window has ended and the FTC window is still open (the override never shortens a window)", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    // SD ended one minute ago; the FTC window ends about 31 h after it, so it is still open.
    await shiftExecution(w, r.agreement.id, "(select due_at - now() + interval '1 minute' from deadline_clock where agreement_id = '" + r.agreement.id + "' and kind = 'sd_signing')");
    const k = await clocksOf(w, r.agreement.id);
    expect(k.sd_signing!.ended).toBe(true);
    expect(k.ftc!.ended).toBe(false);
    expect(k.ftc!.due_at).not.toBeNull();
    const msg = await asOwner((c) => attemptWithMessage(c, override, [r.agreement.id]));
    expect(msg).toMatch(/^RT409: windows_open/);
    const page = await agreementOf(w, r.projectId);
    const viaRoute = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: SD ended, FTC still open" } });
    // Legal 1: the route asks for the warning to be acknowledged; the database guard still refuses a raw override with no acknowledgement row (above).
    expect(viaRoute.status).toBe(409);
    expect(viaRoute.body.error).toBe("acknowledge_required");
    expect(viaRoute.body.warnings.map((x: { key: string }) => x.key)).toEqual(["legal.hold.windows_open"]);
    expect((await w.pool.query("select hold_released_at from agreement where id = $1", [r.agreement.id])).rows[0].hold_released_at).toBeNull();
  });

  it("refuses an override when the FTC window is unknown, even with both other windows long ended", async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    await backdateExecution(w, r.agreement.id, 30);
    const before = await clocksOf(w, r.agreement.id);
    expect(before.sd_signing!.ended).toBe(true);
    expect(before.ftc!.ended).toBe(true);
    // Control: with both windows ended and the FTC known, the same raw override is not refused on windows (rolled back).
    expect(await asOwner((c) => attemptWithMessage(c, override, [r.agreement.id]))).toBe("no error");
    // The FTC row as an unknown one looks (test database only), and the hold row unknown for the same reason.
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query(
        "update deadline_clock set due_at = null, due_local_day = null, unknown_reason = 'Synthetic: a window is unknown' where agreement_id = $1 and kind = 'ftc'",
        [r.agreement.id],
      );
      await c.query(
        "update deadline_clock set due_at = null, unknown_reason = 'a cancellation window is unknown (CLK-5 holiday table)' where agreement_id = $1 and kind = 'hold'",
        [r.agreement.id],
      );
      await c.query("commit");
    } catch (error) {
      await c.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
    const k = await clocksOf(w, r.agreement.id);
    expect(k.sd_signing!.ended).toBe(true);
    expect(k.ftc!.due_at).toBeNull();
    expect(k.hold!.due_at).toBeNull();
    const msg = await asOwner((c2) => attemptWithMessage(c2, override, [r.agreement.id]));
    expect(msg).toMatch(/^RT409: windows_open/);
  });
});

describe.skipIf(!hasDatabase)("F16: the hold's database backstops, with a synthetic 48-hour mail grace (tests only)", () => {
  let w: World;
  beforeAll(async () => {
    w = await setupWorld("t13rf16b", PACK_48);
  });
  afterAll(async () => w?.close());

  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);

  it("refuses a computed release while both windows have ended but the grace has one minute left", async () => {
    const r = await readyToExecute(w);
    expect(r.agreement.rulesPack.version).toBe("synthetic-t13");
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    // The hold's due time becomes now + 1 minute: both windows ended 47 h 59 min ago.
    await shiftExecution(w, r.agreement.id, "(select due_at - now() - interval '1 minute' from deadline_clock where agreement_id = '" + r.agreement.id + "' and kind = 'hold')");
    const k = await clocksOf(w, r.agreement.id);
    expect(k.sd_signing!.ended).toBe(true);
    expect(k.ftc!.ended).toBe(true);
    expect(k.hold!.ended).toBe(false);
    expect(k.hold!.due_at).not.toBeNull();
    const msg = await asOwner((c) => attemptWithMessage(c, "update agreement set hold_release_kind = 'computed_time' where id = $1", [r.agreement.id]));
    expect(msg).toMatch(/^RT409: held_until/);
    const page = await agreementOf(w, r.projectId);
    const plain = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/release-hold`, { revision: page.agreement.revision });
    expect(plain.status).toBe(409);
    expect(plain.body).toMatchObject({ error: "hold_active", reasons: ["held_until"] });
    expect((await w.pool.query("select hold_released_at from agreement where id = $1", [r.agreement.id])).rows[0].hold_released_at).toBeNull();
  });

  it("refuses a hold row that releases before the mail grace (greatest + 47 h) or at the FTC end; the exact greatest + 48 h commits", async () => {
    const r = await readyToExecute(w);
    const execution = (offsetHours: number) => async (c: pg.PoolClient) => {
      const evidenceId = await rawAcceptAndRecord(c, { versionId: r.versionId, agreementId: r.agreement.id });
      await rawExecuteMove(c, r.agreement.id, evidenceId);
      await rawClocksWithHoldAt(c, r.agreement.id, PACK_48, offsetHours);
      await rawExecutedCopy(c, { projectId: r.projectId, versionId: r.versionId, agreementId: r.agreement.id, projectContactId: r.owner.projectContactId });
    };
    const run = (fn: (c: pg.PoolClient) => Promise<unknown>) =>
      asOwner(fn).then(() => "committed", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`);
    const refused = /^23514: the hold releases the mail grace after the later window \(CLK-7\)/;
    expect(await run(execution(47))).toMatch(refused);
    expect(await run(execution(0))).toMatch(refused);
    expect((await w.pool.query("select state from agreement where id = $1", [r.agreement.id])).rows[0].state).toBe("approved");
    expect(await run(execution(48))).toBe("committed");
    const { rows } = await w.pool.query(
      `select h.due_at = greatest(s.due_at, f.due_at) + interval '48 hours' as exact
         from deadline_clock h join deadline_clock s on s.agreement_id = h.agreement_id and s.kind = 'sd_signing'
         join deadline_clock f on f.agreement_id = h.agreement_id and f.kind = 'ftc' where h.agreement_id = $1 and h.kind = 'hold'`,
      [r.agreement.id],
    );
    expect(rows[0]).toEqual({ exact: true });
  });
});
