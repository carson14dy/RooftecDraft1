import {
  type AgreementRuleSet,
  type FtcWindow,
  type IsoDay,
  type LocalTime,
  type Maybe,
  type RulesPack,
  type WalkedDay,
  RULE_SET_UNKNOWN_CLOCK,
  US_ZONE_ABBREVIATIONS,
  ftcWindow,
  holdReleaseAtMs,
  known,
  refundDueDay,
  sdWindowEndMs,
  unknown,
} from "@rooftec/domain";
import type pg from "pg";

/**
 * The cancellation clocks in SQL and the domain together (T13; S31, CLK-1 to CLK-8). SQL gives the instants (as epoch
 * milliseconds) and the local days in the agreement's time zone; the domain walks the business days and applies the
 * rules pack; SQL turns a local day back into its midnight (local_midnight_after(), PostgreSQL's tzdata) and writes the
 * local time text with its CST or CDT. No clock is computed from the process's own time zone or locale.
 *
 * Instants travel between SQL and the server as ISO 8601 text in UTC with microseconds, so nothing is rounded on the way.
 */

/** An instant as SQL writes it for the server: UTC, microseconds, "2027-05-28T22:00:00.000000Z". */
export const ISO_US = (expr: string) => `to_char((${expr}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** The local time of each instant in `timeZone`, from SQL: its day, its 24-hour time and its zone abbreviation. */
export async function localTimes(c: pg.PoolClient, timeZone: string, instants: readonly string[]): Promise<LocalTime[]> {
  if (instants.length === 0) return [];
  // The zone abbreviation comes from the session's TimeZone, set for this statement's transaction and restored after.
  const { rows: before } = await c.query<{ tz: string }>("select current_setting('timezone') as tz");
  await c.query("select set_config('timezone', $1, true)", [timeZone]);
  try {
    const { rows } = await c.query<{ day: string; hhmm: string; zone: string }>(
      `select to_char(t::timestamptz at time zone $1, 'YYYY-MM-DD') as day, to_char(t::timestamptz at time zone $1, 'HH24:MI') as hhmm,
              to_char(t::timestamptz, 'TZ') as zone
         from unnest($2::text[]) with ordinality as x (t, n) order by n`,
      [timeZone, instants],
    );
    return rows.map((r) => {
      if (!(US_ZONE_ABBREVIATIONS as readonly string[]).includes(r.zone)) throw new Error(`The time zone ${timeZone} is not a US time zone (CLK-2): ${r.zone}`);
      return { day: r.day, hhmm: r.hhmm, zone: r.zone as LocalTime["zone"] };
    });
  } finally {
    await c.query("select set_config('timezone', $1, true)", [before[0]!.tz]);
  }
}

/** One deadline_clock row, ready to insert. */
export interface ClockRow {
  readonly kind: "sd_signing" | "ftc" | "hold" | "refund";
  readonly trigger: "executed_at" | "cancellation_received";
  readonly startsAt: string;
  readonly startLocalDay: IsoDay;
  readonly dueAt: string | null;
  readonly dueLocalDay: IsoDay | null;
  readonly unknownReason: string | null;
  readonly rule: Record<string, unknown>;
}

const walkedDays = (days: readonly WalkedDay[]) => days.map((d) => ({ day: d.day, kind: d.kind, n: d.n === null ? null : d.n.toString() }));

export interface AgreementClocks {
  readonly executedAt: string;
  readonly transactionDay: IsoDay;
  /** Unknown on an agreement frozen unknown: no state window exists (migration 340). */
  readonly sd: Maybe<{ readonly dueAt: string; readonly dueMs: bigint; readonly local: LocalTime }>;
  readonly ftc: Maybe<{ readonly window: FtcWindow; readonly dueAt: string; readonly dueMs: bigint; readonly local: LocalTime }>;
  readonly hold: Maybe<{ readonly dueAt: string; readonly dueMs: bigint; readonly local: LocalTime }>;
  readonly executedLocal: LocalTime;
  /** The sd_signing, ftc and hold rows, in that order. */
  readonly rows: readonly ClockRow[];
}

/** The state window of clocks computed under a known rule set; throws on an unknown one (tests and callers that never compute one). */
export function knownSd(c: AgreementClocks) {
  if (!c.sd.known) throw new Error(`no state window: ${c.sd.reason}`);
  return c.sd.value;
}

const instant = async (c: pg.PoolClient, expr: string, params: unknown[]): Promise<{ iso: string; ms: bigint }> => {
  const { rows } = await c.query<{ iso: string; ms: string }>(`select ${ISO_US(expr)} as iso, floor(extract(epoch from ${expr}) * 1000)::bigint::text as ms`, params);
  return { iso: rows[0]!.iso, ms: BigInt(rows[0]!.ms) };
};

/**
 * The SD, FTC and hold clocks for an agreement executed at `executedAt` (any instant: S31's vectors run through here),
 * in `timeZone` (the pack's CLK-1, frozen on the agreement), with `pack`.
 * - SD (CLK-3): executed_at plus the pack's elapsed hours, exactly.
 * - FTC (CLK-4, CLK-5): the business-day walk from the local day of executed_at; it ends at the local midnight ending
 *   the last business day. Unknown when the walk leaves the holiday table.
 * - Hold (CLK-7): the later end plus the mail grace (CLK-6); unknown while CLK-6 is unset or a window is unknown.
 * With ruleSet "unknown" (migration 340) no state window is computed: sd_signing and hold are unknown with their fixed reasons, the FTC walk is as above.
 */
export async function computeAgreementClocks(c: pg.PoolClient, input: { executedAt: string; timeZone: string; pack: RulesPack; ruleSet?: AgreementRuleSet }): Promise<AgreementClocks> {
  const { pack, timeZone } = input;
  const stateRules = input.ruleSet !== "unknown";
  if (timeZone !== pack.timeZone) throw new Error(`The agreement's time zone (${timeZone}) is not the rules pack's (${pack.timeZone})`);
  const { rows: start } = await c.query<{ iso: string; ms: string; day: string }>(
    `select ${ISO_US("$1::timestamptz")} as iso, floor(extract(epoch from $1::timestamptz) * 1000)::bigint::text as ms,
            to_char(($1::timestamptz at time zone $2)::date, 'YYYY-MM-DD') as day`,
    [input.executedAt, timeZone],
  );
  const executedAt = start[0]!.iso;
  const executedMs = BigInt(start[0]!.ms);
  const day = start[0]!.day;

  // SD: SQL adds the hours to the exact instant; the domain's end must agree to the millisecond.
  const sd = stateRules ? await instant(c, "$1::timestamptz + make_interval(hours => $2::int)", [executedAt, pack.sdElapsedHours.toString()]) : null;
  if (sd !== null) {
    const sdDomain = sdWindowEndMs(executedMs, pack);
    if (sd.ms !== sdDomain) throw new Error(`internal: the SD end disagrees (${sd.ms} in SQL, ${sdDomain} in the domain)`);
  }

  const walk = ftcWindow(day, pack);
  let ftcEnd: { iso: string; ms: bigint } | null = null;
  if (walk.known) ftcEnd = await instant(c, "local_midnight_after($1::date, $2)", [walk.value.lastDay, timeZone]);

  const release: Maybe<bigint> = sd === null
    ? unknown(RULE_SET_UNKNOWN_CLOCK.hold)
    : holdReleaseAtMs([known(sd.ms), ftcEnd === null ? unknown((walk as { reason: string }).reason) : known(ftcEnd.ms)], pack);
  let holdEnd: { iso: string; ms: bigint } | null = null;
  if (release.known) {
    holdEnd = await instant(c, "greatest($1::timestamptz, $2::timestamptz) + make_interval(hours => $3::int)", [sd!.iso, ftcEnd!.iso, pack.mailGraceHours!.toString()]);
    if (holdEnd.ms !== release.value) throw new Error(`internal: the hold release disagrees (${holdEnd.ms} in SQL, ${release.value} in the domain)`);
  }

  const texts = await localTimes(c, timeZone, [executedAt, ...(sd ? [sd.iso] : []), ...(ftcEnd ? [ftcEnd.iso] : []), ...(holdEnd ? [holdEnd.iso] : [])]);
  const executedLocal = texts[0]!;
  const sdLocal = sd ? texts[1]! : null;
  const at = sd ? 2 : 1;
  const ftcLocal = ftcEnd ? texts[at]! : null;
  const holdLocal = holdEnd ? texts[ftcEnd ? at + 1 : at]! : null;

  const rows: ClockRow[] = [
    sd === null
      ? {
          kind: "sd_signing",
          trigger: "executed_at",
          startsAt: executedAt,
          startLocalDay: day,
          dueAt: null,
          dueLocalDay: null,
          unknownReason: RULE_SET_UNKNOWN_CLOCK.sdSigning,
          rule: { clock: "CLK-3", set: false, trigger: "executed_at" },
        }
      : {
          kind: "sd_signing",
          trigger: "executed_at",
          startsAt: executedAt,
          startLocalDay: day,
          dueAt: sd.iso,
          dueLocalDay: sdLocal!.day,
          unknownReason: null,
          rule: { clock: "CLK-3", elapsedHours: pack.sdElapsedHours.toString(), trigger: "executed_at" },
        },
    walk.known
      ? {
          kind: "ftc",
          trigger: "executed_at",
          startsAt: executedAt,
          startLocalDay: day,
          dueAt: ftcEnd!.iso,
          dueLocalDay: walk.value.lastDay,
          unknownReason: null,
          rule: { clock: "CLK-4", businessDays: pack.ftcBusinessDays.toString(), saturdayCounts: true, ends: pack.ftcEnds, days: walkedDays(walk.value.days) },
        }
      : {
          kind: "ftc",
          trigger: "executed_at",
          startsAt: executedAt,
          startLocalDay: day,
          dueAt: null,
          dueLocalDay: null,
          unknownReason: walk.reason,
          rule: { clock: "CLK-4", businessDays: pack.ftcBusinessDays.toString(), saturdayCounts: true, ends: pack.ftcEnds },
        },
    {
      kind: "hold",
      trigger: "executed_at",
      startsAt: executedAt,
      startLocalDay: day,
      dueAt: holdEnd?.iso ?? null,
      dueLocalDay: null,
      unknownReason: release.known ? null : release.reason,
      rule: { clock: "CLK-7", mailGraceHours: pack.mailGraceHours === null ? null : pack.mailGraceHours.toString(), windows: sd === null ? ["ftc"] : ["sd_signing", "ftc"] },
    },
  ];
  return {
    executedAt,
    transactionDay: day,
    sd: sd === null ? unknown(RULE_SET_UNKNOWN_CLOCK.sdSigning) : known({ dueAt: sd.iso, dueMs: sd.ms, local: sdLocal! }),
    ftc: walk.known ? known({ window: walk.value, dueAt: ftcEnd!.iso, dueMs: ftcEnd!.ms, local: ftcLocal! }) : unknown(walk.reason),
    hold: release.known ? known({ dueAt: holdEnd!.iso, dueMs: holdEnd!.ms, local: holdLocal! }) : unknown(release.reason),
    executedLocal,
    rows,
  };
}

/** The refund clock (CLK-8): the refund business days after the local day the cancellation was received. */
export async function computeRefundClock(c: pg.PoolClient, input: { receivedAt: string; timeZone: string; pack: RulesPack }): Promise<{ row: ClockRow; due: Maybe<IsoDay> }> {
  const { rows } = await c.query<{ iso: string; day: string }>(
    `select ${ISO_US("$1::timestamptz")} as iso, to_char(($1::timestamptz at time zone $2)::date, 'YYYY-MM-DD') as day`,
    [input.receivedAt, input.timeZone],
  );
  const { iso, day } = rows[0]!;
  const due = refundDueDay(day, input.pack);
  const walk = due.known ? walkedRefund(day, input.pack) : null;
  return {
    due,
    row: {
      kind: "refund",
      trigger: "cancellation_received",
      startsAt: iso,
      startLocalDay: day,
      dueAt: null,
      dueLocalDay: due.known ? due.value : null,
      unknownReason: due.known ? null : due.reason,
      rule: {
        clock: "CLK-8",
        businessDays: input.pack.refundBusinessDays.toString(),
        calendar: input.pack.refundCalendar,
        ...(walk ? { days: walk } : {}),
      },
    },
  };
}

/** The refund walk's days, for the stored rule: the same calendar as the FTC walk (CLK-4), for the refund's count. */
function walkedRefund(day: IsoDay, pack: RulesPack) {
  const w = ftcWindow(day, { ...pack, ftcBusinessDays: pack.refundBusinessDays });
  return w.known ? walkedDays(w.value.days) : null;
}

/** SQL now() as epoch milliseconds: every clock decision uses the database's time. */
export async function nowMs(c: pg.PoolClient): Promise<bigint> {
  const { rows } = await c.query<{ ms: string }>("select floor(extract(epoch from now()) * 1000)::bigint::text as ms");
  return BigInt(rows[0]!.ms);
}
