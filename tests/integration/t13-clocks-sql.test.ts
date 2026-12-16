import { RULES_PACK, localTimeText } from "@rooftec/domain/server";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { computeAgreementClocks, computeRefundClock, knownSd } from "../../server/clocks";
import { withTenant } from "../../server/db";
import { createWorld, hasDatabase, type World } from "./helpers";
import { fixture } from "./quote-helpers";

// S31 through SQL and the domain together (T13, plan section 9): the instants and local days come from PostgreSQL, the
// walk from the rules pack, local midnight from local_midnight_after() and the local text from to_char in the zone.
// The same answers on the request login, and in a session whose database time zone is Asia/Tokyo.

interface Vector {
  id: string;
  packChange: unknown;
  executedAt: string;
  executedLocal: string;
  transactionDay: string;
  expect: {
    sd: { endsAt: string; local: string };
    ftc: { known: boolean; days?: Array<{ day: string; kind: string; n: number | null }>; lastDay?: string; endsAt?: string; reason?: string };
    hold: { known: boolean; reason?: string };
  };
}
const S31 = fixture<{ vectors: Vector[]; refund: Array<{ id: string; receivedDay: string; expect: { refundDueBy: string } }>; localMidnightAfter: Record<string, string> }>("s31-holiday-clocks.json");
const vector = (id: string) => S31.vectors.find((v) => v.id === id)!;
const iso = (s: string) => new Date(s).toISOString().replace(".000Z", ".000000Z");

describe.skipIf(!hasDatabase)("T13: the cancellation clocks in SQL (S31)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(async () => w?.close());

  const onRequests = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);

  it("S31-V1: executed Friday 2027-05-28 5:00 p.m. CDT gives SD Monday 5:00 p.m., FTC ending 2027-06-03T05:00Z, and an unknown hold (CLK-6)", async () => {
    const v = vector("S31-V1");
    const clocks = await onRequests((c) => computeAgreementClocks(c, { executedAt: "2027-05-28T22:00:00Z", timeZone: "America/Chicago", pack: RULES_PACK }));
    expect(clocks.executedAt).toBe("2027-05-28T22:00:00.000000Z");
    expect(clocks.transactionDay).toBe("2027-05-28");
    expect(knownSd(clocks).dueAt).toBe(iso(v.expect.sd.endsAt));
    expect(localTimeText(knownSd(clocks).local)).toBe("Monday, May 31, 2027, 5:00 p.m. CDT");
    expect(localTimeText(clocks.executedLocal)).toBe(v.executedLocal);
    expect(clocks.ftc.known && clocks.ftc.value.dueAt).toBe("2027-06-03T05:00:00.000000Z");
    expect(clocks.ftc.known && clocks.ftc.value.window.days.map((d) => ({ day: d.day, kind: d.kind, n: d.n === null ? null : Number(d.n) }))).toEqual(v.expect.ftc.days);
    expect(clocks.hold).toEqual({ known: false, reason: "mail grace is not set (CLK-6)" });
    // The rows the execution writes: exactly 72 hours, the local start day, local midnight after the last business day.
    const [sd, ftc, hold] = clocks.rows;
    expect(sd).toMatchObject({ kind: "sd_signing", startLocalDay: "2027-05-28", dueAt: "2027-05-31T22:00:00.000000Z", rule: { elapsedHours: "72" } });
    expect(ftc).toMatchObject({ kind: "ftc", startLocalDay: "2027-05-28", dueLocalDay: "2027-06-02", dueAt: "2027-06-03T05:00:00.000000Z", unknownReason: null });
    expect(hold).toMatchObject({ kind: "hold", dueAt: null, unknownReason: "mail grace is not set (CLK-6)", rule: { mailGraceHours: null } });
    // No GMT, UTC or Z in any local text.
    for (const t of [knownSd(clocks).local, clocks.executedLocal, ...(clocks.ftc.known ? [clocks.ftc.value.local] : [])]) expect(localTimeText(t)).not.toMatch(/GMT|UTC|Z\b/);
  });

  it("S31-V6, V7, V8 and M1 through the same SQL and domain path: daylight saving both ways, the UTC-day trap, the design mock", async () => {
    for (const id of ["S31-V6", "S31-V7", "S31-V8", "S31-M1"]) {
      const v = vector(id);
      const clocks = await onRequests((c) => computeAgreementClocks(c, { executedAt: v.executedAt, timeZone: "America/Chicago", pack: RULES_PACK }));
      expect(clocks.transactionDay, id).toBe(v.transactionDay);
      expect(knownSd(clocks).dueAt, id).toBe(iso(v.expect.sd.endsAt));
      expect(localTimeText(knownSd(clocks).local), id).toBe(v.expect.sd.local);
      expect(clocks.ftc.known && clocks.ftc.value.dueAt, id).toBe(iso(v.expect.ftc.endsAt!));
      expect(clocks.ftc.known && clocks.ftc.value.window.lastDay, id).toBe(v.expect.ftc.lastDay);
    }
  });

  it("every S31 vector on the shipped pack agrees with the golden fixture (FTC known or unknown, and the hold's reason)", async () => {
    for (const v of S31.vectors.filter((x) => x.packChange === null)) {
      const clocks = await onRequests((c) => computeAgreementClocks(c, { executedAt: v.executedAt, timeZone: "America/Chicago", pack: RULES_PACK }));
      expect(knownSd(clocks).dueAt, v.id).toBe(iso(v.expect.sd.endsAt));
      expect(clocks.ftc.known, v.id).toBe(v.expect.ftc.known);
      if (v.expect.ftc.known) expect(clocks.ftc.known && clocks.ftc.value.dueAt, v.id).toBe(iso(v.expect.ftc.endsAt!));
      expect(clocks.hold, v.id).toEqual({ known: false, reason: v.expect.hold.reason });
    }
  });

  it("S31-R1: a cancellation received Tuesday 2027-06-01 local gives refund_due_by 2027-06-12 on the CLK-4 calendar", async () => {
    const r1 = S31.refund.find((r) => r.id === "S31-R1")!;
    const refund = await onRequests((c) => computeRefundClock(c, { receivedAt: "2027-06-01T15:00:00-05:00", timeZone: "America/Chicago", pack: RULES_PACK }));
    expect(refund.row.startLocalDay).toBe(r1.receivedDay);
    expect(refund.due).toEqual({ known: true, value: r1.expect.refundDueBy });
  });

  it("local_midnight_after() resolves daylight saving in SQL", async () => {
    for (const [day, expected] of Object.entries(S31.localMidnightAfter)) {
      const { rows } = await w.pool.query<{ t: Date }>("select local_midnight_after($1::date, 'America/Chicago') as t", [day]);
      expect(rows[0]!.t.toISOString(), day).toBe(expected.replace("Z", ".000Z"));
    }
  });

  it("gives the same answers when the database's own time zone is Asia/Tokyo (a new session)", async () => {
    await w.pool.query(`alter database ${pg.escapeIdentifier(w.dbName)} set timezone = 'Asia/Tokyo'`);
    const client = new pg.Client({ connectionString: w.dbUrl });
    try {
      await client.connect();
      expect((await client.query("show timezone")).rows[0].TimeZone).toBe("Asia/Tokyo");
      await client.query("begin isolation level read committed");
      const c = client as unknown as pg.PoolClient;
      for (const id of ["S31-V1", "S31-V8"]) {
        const v = vector(id);
        const tokyo = await computeAgreementClocks(c, { executedAt: v.executedAt, timeZone: "America/Chicago", pack: RULES_PACK });
        const here = await onRequests((x) => computeAgreementClocks(x, { executedAt: v.executedAt, timeZone: "America/Chicago", pack: RULES_PACK }));
        expect(tokyo, id).toEqual(here);
      }
      // The session's own zone is left as it was.
      expect((await client.query("show timezone")).rows[0].TimeZone).toBe("Asia/Tokyo");
      await client.query("rollback");
    } finally {
      await client.end().catch(() => undefined);
      await w.pool.query(`alter database ${pg.escapeIdentifier(w.dbName)} reset timezone`);
    }
  });
});
