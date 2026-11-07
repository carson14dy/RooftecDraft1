import { describe, expect, it } from "vitest";

import {
  CONSTANTS_VERSION,
  HOLD_UNKNOWN,
  type HoldInput,
  type LocalTime,
  MS_PER_HOUR,
  RULES_PACK,
  RULES_PACK_DATA,
  type RulesPack,
  addDays,
  dayFromNumber,
  dayNumber,
  formatLocalTime,
  formatShortDay,
  ftcBusinessDay,
  ftcWindow,
  holdReleaseAtMs,
  holdState,
  isIsoDay,
  known,
  localTimeText,
  refundDueDay,
  rulesPackFromData,
  sdWindowEndMs,
  unknown,
  weekdayOf,
} from "../src/server";
import { fixture } from "./fixture-input";

// S31 (T13): the cancellation clocks against the golden vectors in fixtures/golden/s31-holiday-clocks.json, which
// were also recomputed independently with Python zoneinfo. The domain takes instants and local days from SQL;
// here the test stands in for SQL with Intl (America/Chicago from Node's ICU) and Date, which only tests may use.

interface WalkDay {
  day: string;
  kind: "business" | "sunday" | "holiday" | "observed_holiday";
  n: number | null;
}
interface PackChange {
  version: string;
  removeActual?: string[];
  countObserved?: boolean;
}
interface Vector {
  id: string;
  name: string;
  primary?: boolean;
  packChange: PackChange | null;
  executedLocal: string;
  executedAt: string;
  transactionDay: string;
  expect: {
    sd: { endsAt: string; local: string };
    ftc:
      | { known: true; days: WalkDay[]; lastDay: string; endsAtStartOf: string; endsAt: string; endsLocal: string }
      | { known: false; reasonIncludes: string; outsideFrom: string; daysBeforeGap: WalkDay[] };
    hold: { known: false; reason: string };
    holdSyntheticGrace48h: { known: true; releaseAt: string } | { known: false; reason: string };
  };
  alternatives?: { actualOnly: { packChange: PackChange; days: WalkDay[]; ftcEndsAt: string } };
  utcDayTrap?: { wrongTransactionDay: string; wrongLastDay: string; wrongEndsAt: string };
}
interface S31 {
  constantsVersion: string;
  rulesPack: { version: string; counsel: string; sha256: string };
  vectors: Vector[];
  refund: { id: string; receivedDay: string; expect: { refundDueBy: string; days: WalkDay[] }; counselAlternatives: { mondayToFriday: string; calendarTenDays: string } }[];
  localMidnightAfter: Record<string, string>;
}

const f = fixture<S31>("s31-holiday-clocks.json");

/** A test pack: the constants page's data with a synthetic version and the given changes. */
function pack(change: PackChange | null, graceHours: string | null = null): RulesPack {
  if (change === null && graceHours === null) return RULES_PACK;
  const data = structuredClone(RULES_PACK_DATA) as unknown as Record<string, Record<string, unknown>>;
  const clk5 = data["CLK-5"] as { actual: { day: string }[]; countObserved: boolean };
  if (change?.removeActual) clk5.actual = clk5.actual.filter((h) => !change.removeActual?.includes(h.day));
  if (change?.countObserved !== undefined) clk5.countObserved = change.countObserved;
  return rulesPackFromData(
    { ...data, version: change?.version ?? "synthetic-t13", "CLK-6": graceHours === null ? null : { graceHours } },
    { allowSynthetic: true },
  );
}

const ms = (iso: string): bigint => BigInt(Date.parse(iso));
const iso = (t: bigint): string => new Date(Number(t)).toISOString().replace(".000Z", "Z");

const CHICAGO = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZoneName: "short",
});

/** What SQL gives for an instant: the CLK-1 local day, time and zone. */
function local(t: bigint): LocalTime {
  const p = Object.fromEntries(CHICAGO.formatToParts(new Date(Number(t))).map((x) => [x.type, x.value]));
  const zone = p.timeZoneName;
  if (zone !== "CST" && zone !== "CDT") throw new Error(`unexpected zone ${String(zone)}`);
  return { day: `${p.year}-${p.month}-${p.day}`, hhmm: `${p.hour}:${p.minute}`, zone };
}

/** What local_midnight_after(day - 1) gives in SQL: the instant of 00:00 at the start of `day` in America/Chicago. */
function localMidnight(day: string): bigint {
  for (const offset of [5, 6]) {
    const t = ms(`${day}T0${offset}:00:00Z`);
    const l = local(t);
    if (l.day === day && l.hhmm === "00:00") return t;
  }
  throw new Error(`no local midnight for ${day}`);
}

const walked = (days: readonly WalkDay[]) => days.map((d) => ({ day: d.day, kind: d.kind, n: d.n === null ? null : BigInt(d.n) }));

describe("S31 golden vectors (s31-holiday-clocks.json)", () => {
  it("is stamped with the current constants version and rules pack", () => {
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(f.rulesPack.version).toBe(RULES_PACK.version);
    expect(f.rulesPack.counsel).toBe(RULES_PACK.counsel);
  });

  it("names S31-V1 as the primary case, and lists every planned vector", () => {
    expect(f.vectors.filter((v) => v.primary).map((v) => v.id)).toEqual(["S31-V1"]);
    expect(f.vectors.map((v) => v.id)).toEqual([
      "S31-V1",
      "S31-N1",
      ...["V2", "V3", "V4", "V5", "V6", "V7", "V8", "V9", "V10", "V11", "V12", "V13", "M1"].map((x) => `S31-${x}`),
    ]);
  });

  it("S31-V1: Friday 2027-05-28 17:00 CDT gives SD 2027-05-31T22:00Z, FTC 2027-06-03T05:00Z, and an unknown hold while CLK-6 is unset", () => {
    const executed = ms("2027-05-28T22:00:00Z");
    expect(local(executed)).toEqual({ day: "2027-05-28", hhmm: "17:00", zone: "CDT" });
    const sd = sdWindowEndMs(executed, RULES_PACK);
    expect(iso(sd)).toBe("2027-05-31T22:00:00Z");
    const ftc = ftcWindow("2027-05-28", RULES_PACK);
    if (!ftc.known) throw new Error(ftc.reason);
    expect(ftc.value.days.map((d) => `${formatShortDay(d.day)} ${d.n === null ? d.kind : `d${d.n.toString()}`}`)).toEqual([
      "Sat May 29 d1",
      "Sun May 30 sunday",
      "Mon May 31 holiday",
      "Tue Jun 1 d2",
      "Wed Jun 2 d3",
    ]);
    expect(iso(localMidnight(ftc.value.endsAtStartOf))).toBe("2027-06-03T05:00:00Z");
    const hold = holdReleaseAtMs([known(sd), known(localMidnight(ftc.value.endsAtStartOf))], RULES_PACK);
    expect(hold).toEqual(unknown("mail grace is not set (CLK-6)"));
    const grace = holdReleaseAtMs([known(sd), known(localMidnight(ftc.value.endsAtStartOf))], pack(null, "48"));
    expect(grace.known && iso(grace.value)).toBe("2027-06-05T05:00:00Z");
  });

  for (const v of f.vectors) {
    describe(`${v.id}: ${v.name}`, () => {
      const p = pack(v.packChange);
      const executed = ms(v.executedAt);

      it("takes the transaction day from the local day of executed_at, and prints it in Central time", () => {
        const l = local(executed);
        expect(l.day).toBe(v.transactionDay);
        expect(localTimeText(l)).toBe(v.executedLocal);
      });

      it(`SD ends ${v.expect.sd.endsAt} (${v.expect.sd.local}): 72 elapsed hours, whatever the calendar`, () => {
        const sd = sdWindowEndMs(executed, p);
        expect(sd - executed).toBe(259_200_000n);
        expect(iso(sd)).toBe(v.expect.sd.endsAt);
        expect(localTimeText(local(sd))).toBe(v.expect.sd.local);
      });

      const e = v.expect.ftc;
      if (e.known) {
        it(`FTC walks ${e.days.length} days and ends ${e.endsAt} (${e.endsLocal})`, () => {
          const ftc = ftcWindow(v.transactionDay, p);
          expect(ftc).toEqual(known({ days: walked(e.days), lastDay: e.lastDay, endsAtStartOf: e.endsAtStartOf }));
          const end = localMidnight(e.endsAtStartOf);
          expect(iso(end)).toBe(e.endsAt);
          expect(localTimeText(local(end))).toBe(e.endsLocal);
          expect(addDays(e.lastDay, 1n)).toBe(e.endsAtStartOf);
        });

        it("holds orders until an unknown release while CLK-6 is unset; with a synthetic 48 h grace, until the later end + 48 h", () => {
          const windows = [known(sdWindowEndMs(executed, p)), known(localMidnight(e.endsAtStartOf))];
          expect(holdReleaseAtMs(windows, p)).toEqual(unknown(v.expect.hold.reason));
          const g = v.expect.holdSyntheticGrace48h;
          const grace = holdReleaseAtMs(windows, pack(v.packChange ?? { version: "synthetic-t13" }, "48"));
          expect(g.known ? grace.known && iso(grace.value) : grace).toEqual(g.known ? g.releaseAt : unknown(g.reason));
        });
      } else {
        it(`FTC is unknown: the walk reaches ${e.outsideFrom}, outside the holiday table, so the hold is unknown too`, () => {
          const ftc = ftcWindow(v.transactionDay, p);
          expect(ftc.known).toBe(false);
          if (!ftc.known) expect(ftc.reason).toContain(e.reasonIncludes);
          for (const d of e.daysBeforeGap) expect(ftcBusinessDay(d.day, p)).toEqual(known(d.kind === "business"));
          expect(ftcBusinessDay(e.outsideFrom, p).known).toBe(false);
          const windows = [known(sdWindowEndMs(executed, p)), ftc.known ? known(0n) : unknown(ftc.reason)];
          expect(holdReleaseAtMs(windows, p)).toEqual(unknown(v.expect.hold.reason));
          expect(holdReleaseAtMs(windows, pack(null, "48"))).toEqual(unknown(HOLD_UNKNOWN.window));
        });
      }

      if (v.alternatives) {
        const alt = v.alternatives.actualOnly;
        it(`the actual-only reading (observed days not counted) ends earlier, ${alt.ftcEndsAt}, for counsel`, () => {
          const ftc = ftcWindow(v.transactionDay, pack(alt.packChange));
          if (!ftc.known) throw new Error(ftc.reason);
          expect(ftc.value.days).toEqual(walked(alt.days));
          expect(iso(localMidnight(ftc.value.endsAtStartOf))).toBe(alt.ftcEndsAt);
        });
      }

      if (v.utcDayTrap) {
        const trap = v.utcDayTrap;
        it(`walking from the UTC day (${trap.wrongTransactionDay}) would wrongly end ${trap.wrongEndsAt}`, () => {
          expect(iso(executed).slice(0, 10)).toBe(trap.wrongTransactionDay);
          const wrong = ftcWindow(trap.wrongTransactionDay, p);
          if (!wrong.known) throw new Error(wrong.reason);
          expect(wrong.value.lastDay).toBe(trap.wrongLastDay);
          expect(iso(localMidnight(wrong.value.endsAtStartOf))).toBe(trap.wrongEndsAt);
          expect(e.known && e.endsAt).not.toBe(trap.wrongEndsAt);
        });
      }
    });
  }

  it("S31-N1 differs from S31-V1 by exactly one day, which proves the holiday table is read", () => {
    const v1 = ftcWindow("2027-05-28", RULES_PACK);
    const n1 = ftcWindow("2027-05-28", pack({ version: "synthetic-s31-n1", removeActual: ["2027-05-31"] }));
    if (!v1.known || !n1.known) throw new Error("unknown");
    expect(dayNumber(v1.value.lastDay) - dayNumber(n1.value.lastDay)).toBe(1n);
  });

  for (const r of f.refund) {
    it(`${r.id}: a cancellation received ${r.receivedDay} has refund_due_by ${r.expect.refundDueBy} (CLK-8 on the CLK-4 calendar)`, () => {
      expect(refundDueDay(r.receivedDay, RULES_PACK)).toEqual(known(r.expect.refundDueBy));
      expect(r.counselAlternatives.mondayToFriday).not.toBe(r.expect.refundDueBy);
      expect(r.counselAlternatives.calendarTenDays).not.toBe(r.expect.refundDueBy);
    });
  }

  it("the test's local-midnight helper agrees with the fixture's local_midnight_after values (the same ones the SQL test uses)", () => {
    for (const [day, at] of Object.entries(f.localMidnightAfter)) expect(iso(localMidnight(addDays(day, 1n)))).toBe(at);
  });
});

describe("calendar arithmetic without a clock", () => {
  it("dayNumber, dayFromNumber and weekdayOf agree with Date for every day from 1970 to 2100", () => {
    const start = Date.UTC(1970, 0, 1);
    const end = Date.UTC(2100, 11, 31);
    let n = 0n;
    for (let t = start; t <= end; t += 86_400_000, n += 1n) {
      const d = new Date(t);
      const day = d.toISOString().slice(0, 10);
      if (dayNumber(day) !== n) throw new Error(`dayNumber(${day}) is ${dayNumber(day).toString()}, expected ${n.toString()}`);
      if (dayFromNumber(n) !== day) throw new Error(`dayFromNumber(${n.toString()}) is ${dayFromNumber(n)}, expected ${day}`);
      if (weekdayOf(day) !== BigInt(d.getUTCDay())) throw new Error(`weekdayOf(${day})`);
    }
    expect(n).toBe(47_847n);
  });

  it("handles days before 1970 and leap days, and refuses what is not a day", () => {
    expect(dayNumber("1969-12-31")).toBe(-1n);
    expect(weekdayOf("1969-12-31")).toBe(3n);
    expect(dayFromNumber(-719_528n)).toBe("0000-01-01");
    expect(isIsoDay("2028-02-29")).toBe(true);
    for (const bad of ["2027-02-29", "2100-02-29", "2027-13-01", "2027-04-31", "2027-5-1", "May 28", "", "2027-05-28T00:00"]) {
      expect(isIsoDay(bad)).toBe(false);
      expect(() => dayNumber(bad)).toThrow(RangeError);
    }
  });

  it("a day outside the holiday table is unknown, never assumed to be a business day", () => {
    expect(ftcBusinessDay("2025-12-31", RULES_PACK).known).toBe(false);
    expect(ftcBusinessDay("2029-01-02", RULES_PACK).known).toBe(false);
    const r = ftcBusinessDay("2029-01-02", RULES_PACK);
    if (!r.known) expect(r.reason).toBe("2029-01-02 is outside the holiday table (CLK-5): rules pack 0.1 covers 2026-01-01 to 2028-12-31");
    expect(ftcBusinessDay("2028-12-30", RULES_PACK)).toEqual(known(true)); // a Saturday counts
    expect(refundDueDay("2028-12-20", RULES_PACK).known).toBe(false);
    expect(ftcWindow("2025-12-31", RULES_PACK).known).toBe(true); // day 0 itself is never classified
    expect(ftcWindow("2025-12-30", RULES_PACK).known).toBe(false);
  });

  it("SD is exactly the trigger plus 72 hours: 259,200,000 ms, and each trigger is its own clock", () => {
    expect(RULES_PACK.sdElapsedHours * MS_PER_HOUR).toBe(259_200_000n);
    const denial = ms("2027-06-10T14:15:00Z");
    expect(sdWindowEndMs(denial, RULES_PACK) - denial).toBe(259_200_000n);
    expect(RULES_PACK.sdTriggers).toEqual(["executed_at", "insurer_denial"]);
  });
});

describe("the order hold (S32, CLK-7)", () => {
  const sd = ms("2027-05-31T22:00:00Z");
  const ftc = ms("2027-06-03T05:00:00Z");
  const windows = [known(sd), known(ftc)];
  const real = holdReleaseAtMs(windows, RULES_PACK);
  const graceful = holdReleaseAtMs(windows, pack(null, "48"));
  const base: HoldInput = {
    agreement: "executed",
    windowEndsMs: windows,
    releaseAtMs: real,
    oralNoticeBeforeExecution: true,
    everySignerAcknowledged: true,
    released: null,
    nowMs: ms("2027-06-01T12:00:00Z"),
  };
  const after = ms("2027-06-03T05:00:00Z");

  it("with no executed agreement, orders are held and no override is offered", () => {
    for (const agreement of ["none", "approved", "voided"] as const) {
      expect(holdState({ ...base, agreement })).toEqual({ status: "held", releaseAt: unknown("no executed agreement"), canOverride: false, reasons: ["no_executed_agreement"] });
    }
  });

  it("a cancelled agreement blocks orders for good, even after a release", () => {
    expect(holdState({ ...base, agreement: "cancelled" })).toEqual({ status: "cancelled" });
    expect(holdState({ ...base, agreement: "cancelled", released: { atMs: after, kind: "owner_override" } })).toEqual({ status: "cancelled" });
  });

  it("while the windows are open: held, CLK-6 named, no override", () => {
    expect(holdState(base)).toEqual({ status: "held", releaseAt: real, canOverride: false, reasons: ["windows_open", "mail_grace_unset"] });
  });

  it("after both windows end with CLK-6 unset: held, and the Owner override is offered", () => {
    expect(holdState({ ...base, nowMs: after })).toEqual({ status: "held", releaseAt: real, canOverride: true, reasons: ["mail_grace_unset"] });
  });

  it("the override needs the oral notice before execution and every acknowledgment; each missing one is a reason", () => {
    expect(holdState({ ...base, nowMs: after, oralNoticeBeforeExecution: false })).toEqual({
      status: "held",
      releaseAt: real,
      canOverride: false,
      reasons: ["mail_grace_unset", "oral_notice_missing"],
    });
    expect(holdState({ ...base, nowMs: after, everySignerAcknowledged: false })).toEqual({
      status: "held",
      releaseAt: real,
      canOverride: false,
      reasons: ["mail_grace_unset", "acknowledgment_missing"],
    });
    expect(holdState({ ...base, oralNoticeBeforeExecution: false, everySignerAcknowledged: false }).status).toBe("held");
  });

  it("an unknown window (a holiday-table gap) holds orders and offers no override", () => {
    const gap = [known(sd), unknown("outside")];
    const r = holdState({ ...base, nowMs: after, windowEndsMs: gap, releaseAtMs: holdReleaseAtMs(gap, RULES_PACK) });
    expect(r).toEqual({ status: "held", releaseAt: unknown(HOLD_UNKNOWN.window), canOverride: false, reasons: ["holiday_table_gap"] });
  });

  it("with a synthetic 48 h grace: releasable at exactly the FTC end + 48 h, held 1 ms before (override still offered then)", () => {
    if (!graceful.known) throw new Error("expected a release time");
    expect(iso(graceful.value)).toBe("2027-06-05T05:00:00Z");
    const g = { ...base, releaseAtMs: graceful };
    expect(holdState({ ...g, nowMs: graceful.value })).toEqual({ status: "releasable", releaseAtMs: graceful.value });
    expect(holdState({ ...g, nowMs: graceful.value - 1n })).toEqual({ status: "held", releaseAt: graceful, canOverride: true, reasons: ["held_until"] });
    expect(holdState({ ...g, nowMs: ftc - 1n })).toEqual({ status: "held", releaseAt: graceful, canOverride: false, reasons: ["windows_open"] });
    expect(holdState({ ...g, nowMs: graceful.value, everySignerAcknowledged: false })).toEqual({
      status: "held",
      releaseAt: graceful,
      canOverride: false,
      reasons: ["acknowledgment_missing"],
    });
  });

  it("a recorded release reads released, with its kind", () => {
    expect(holdState({ ...base, nowMs: after, released: { atMs: after, kind: "owner_override" } })).toEqual({ status: "released", atMs: after, kind: "owner_override" });
  });

  it("holdReleaseAtMs needs a window, and names CLK-6 or the unknown window", () => {
    expect(() => holdReleaseAtMs([], RULES_PACK)).toThrow(RangeError);
    expect(HOLD_UNKNOWN).toEqual({ window: "a cancellation window is unknown (CLK-5 holiday table)", mailGrace: "mail grace is not set (CLK-6)" });
  });
});

describe("local time text (CLK-2: stored in UTC, shown in CLK-1)", () => {
  it("prints the weekday, the long day, a 12-hour time and CST or CDT", () => {
    expect(formatLocalTime("2027-05-31", "17:00", "CDT")).toBe("Monday, May 31, 2027, 5:00 p.m. CDT");
    expect(formatLocalTime("2027-06-03", "00:00", "CDT")).toBe("Thursday, June 3, 2027, 12:00 a.m. CDT");
    expect(formatLocalTime("2026-11-05", "12:05", "CST")).toBe("Thursday, November 5, 2026, 12:05 p.m. CST");
    expect(formatLocalTime("2026-11-05", "09:30", "CST")).toBe("Thursday, November 5, 2026, 9:30 a.m. CST");
  });

  it("refuses GMT, UTC and Z, and any time that is not HH:MM", () => {
    for (const zone of ["GMT", "UTC", "Z", "CET"]) expect(() => formatLocalTime("2027-05-31", "17:00", zone as "CDT")).toThrow(/never/);
    for (const bad of ["5:00", "24:00", "17:60", "17:00:00", "5 p.m."]) expect(() => formatLocalTime("2027-05-31", bad, "CDT")).toThrow(RangeError);
  });
});
