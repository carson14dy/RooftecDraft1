import { formatLongDay } from "./quote-document";
import type { RulesPack } from "./rules-pack";
import { type Maybe, type Unknown, known, unknown } from "./unknown";

// Cancellation clocks and the order hold (T13; S31, S32, S24; constants CLK-1 to CLK-8). Pure integer arithmetic
// on two kinds of input, both supplied by SQL: instants as bigint epoch milliseconds, and local days in CLK-1 as
// "YYYY-MM-DD" ((t at time zone company.time_zone), formatted with to_char). No wall clock, no time-zone table
// and no locale: the instant of a local midnight is resolved in SQL (local_midnight_after), so daylight saving is
// PostgreSQL's tzdata, and the rules (hours, business days, holidays) come from the rules pack, never from code.
//
// - SD (CLK-3): elapsed hours from a trigger instant. Each trigger (executed_at, the insurer's denial) is its own
//   clock; there is no universal 72-hour timer.
// - FTC (CLK-4, CLK-5): day 0 is the local transaction day, whatever its time. The walk counts business days
//   after it (Saturday counts; Sundays and the pack's holidays do not) and ends at the midnight ending the last
//   one. A day outside the holiday table is unknown, never assumed to be a business day.
// - Hold (CLK-6, CLK-7): the later window end plus the mail grace. With CLK-6 unset the release is unknown.

export type IsoDay = string;

export const MS_PER_HOUR = 3_600_000n;

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Floor division and modulo, so a day before 1970 still lands on the right weekday. */
const floorDiv = (a: bigint, b: bigint): bigint => {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
};
const floorMod = (a: bigint, b: bigint): bigint => a - floorDiv(a, b) * b;

const leapYear = (y: bigint): boolean => y % 4n === 0n && (y % 100n !== 0n || y % 400n === 0n);
const MONTH_DAYS: Readonly<Record<string, bigint>> = {
  "01": 31n,
  "02": 28n,
  "03": 31n,
  "04": 30n,
  "05": 31n,
  "06": 30n,
  "07": 31n,
  "08": 31n,
  "09": 30n,
  "10": 31n,
  "11": 30n,
  "12": 31n,
};

/** True for a real day written "YYYY-MM-DD" (proleptic Gregorian, years 0000 to 9999). */
export function isIsoDay(day: unknown): day is IsoDay {
  if (typeof day !== "string") return false;
  const m = ISO_DAY.exec(day);
  if (m === null) return false;
  const y = BigInt(m[1] ?? "0");
  const month = MONTH_DAYS[m[2] ?? ""];
  const d = BigInt(m[3] ?? "0");
  if (month === undefined || d < 1n) return false;
  return d <= (m[2] === "02" && leapYear(y) ? 29n : month);
}

function parts(day: IsoDay): readonly [bigint, bigint, bigint] {
  if (!isIsoDay(day)) throw new RangeError(`Not a day: "${String(day)}"`);
  const m = ISO_DAY.exec(day);
  return [BigInt(m?.[1] ?? "0"), BigInt(m?.[2] ?? "0"), BigInt(m?.[3] ?? "0")];
}

/** Days since 1970-01-01 in the proleptic Gregorian calendar (H. Hinnant's days_from_civil, in bigint). */
export function dayNumber(day: IsoDay): bigint {
  const [year, m, d] = parts(day);
  const y = m <= 2n ? year - 1n : year;
  const era = floorDiv(y, 400n);
  const yoe = y - era * 400n;
  const doy = (153n * (m > 2n ? m - 3n : m + 9n) + 2n) / 5n + d - 1n;
  const doe = yoe * 365n + yoe / 4n - yoe / 100n + doy;
  return era * 146097n + doe - 719468n;
}

const pad = (n: bigint, width: number): string => n.toString().padStart(width, "0");

/** The day `n` days after 1970-01-01 (civil_from_days); years 0000 to 9999 only. */
export function dayFromNumber(n: bigint): IsoDay {
  const z = n + 719468n;
  const era = floorDiv(z, 146097n);
  const doe = z - era * 146097n;
  const yoe = (doe - doe / 1460n + doe / 36524n - doe / 146096n) / 365n;
  const doy = doe - (365n * yoe + yoe / 4n - yoe / 100n);
  const mp = (5n * doy + 2n) / 153n;
  const d = doy - (153n * mp + 2n) / 5n + 1n;
  const m = mp < 10n ? mp + 3n : mp - 9n;
  const y = yoe + era * 400n + (m <= 2n ? 1n : 0n);
  if (y < 0n || y > 9999n) throw new RangeError(`Day ${n.toString()} is outside the years 0000 to 9999`);
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** 0n is Sunday, 6n is Saturday. 1970-01-01 was a Thursday. */
export function weekdayOf(day: IsoDay): bigint {
  return floorMod(dayNumber(day) + 4n, 7n);
}

/** The day `count` days after `day` (negative counts go back). */
export function addDays(day: IsoDay, count: bigint): IsoDay {
  return dayFromNumber(dayNumber(day) + count);
}

const WEEKDAY: Readonly<Record<string, string>> = { "0": "Sunday", "1": "Monday", "2": "Tuesday", "3": "Wednesday", "4": "Thursday", "5": "Friday", "6": "Saturday" };
const weekdayName = (day: IsoDay): string => WEEKDAY[weekdayOf(day).toString()] ?? "";

/** "Saturday, May 29, 2027". */
export function formatWeekdayDay(day: IsoDay): string {
  return `${weekdayName(day)}, ${formatLongDay(day)}`;
}

/** "Sat May 29": the short form the clock lanes and the FTC walk use. */
export function formatShortDay(day: IsoDay): string {
  const long = formatLongDay(day); // "May 29, 2027"
  const [monthDay = ""] = long.split(",");
  const [month = "", dayOfMonth = ""] = monthDay.split(" ");
  return `${weekdayName(day).slice(0, 3)} ${month.slice(0, 3)} ${dayOfMonth}`;
}

// ---------- the FTC business-day walk (CLK-4, CLK-5)

export type WalkedDayKind = "business" | "sunday" | "holiday" | "observed_holiday";

/** One day after the transaction day: a business day (with its count from 1) or a skipped day (n is null). */
export interface WalkedDay {
  readonly day: IsoDay;
  readonly kind: WalkedDayKind;
  readonly n: bigint | null;
}

/** The reason a day cannot be classified: it lies outside the pack's holiday table. */
export function outsideHolidayTable(day: IsoDay, pack: RulesPack): string {
  return `${day} is outside the holiday table (CLK-5): rules pack ${pack.version} covers ${pack.holidays.coversFrom} to ${pack.holidays.coversThrough}`;
}

function dayKind(day: IsoDay, pack: RulesPack): Maybe<WalkedDayKind> {
  const h = pack.holidays;
  if (day < h.coversFrom || day > h.coversThrough) return unknown(outsideHolidayTable(day, pack));
  if (weekdayOf(day) === 0n) return known("sunday");
  if (h.actual.some((x) => x.day === day)) return known("holiday");
  if (h.countObserved && h.observed.some((x) => x.day === day)) return known("observed_holiday");
  // Saturday counts (CLK-4): the pack's saturdayCounts is the literal true, so no branch removes it.
  return known("business");
}

/** Whether `day` is an FTC business day (CLK-4): unknown outside the holiday table, never assumed. */
export function ftcBusinessDay(day: IsoDay, pack: RulesPack): Maybe<boolean> {
  const kind = dayKind(day, pack);
  return kind.known ? known(kind.value === "business") : kind;
}

/** Walks `count` business days after `from`, recording every day passed. */
function walk(from: IsoDay, count: bigint, pack: RulesPack): Maybe<{ readonly days: readonly WalkedDay[]; readonly lastDay: IsoDay }> {
  if (count < 1n) throw new RangeError("A business-day count is a whole number from 1");
  parts(from);
  const days: WalkedDay[] = [];
  let n = 0n;
  let day = from;
  while (n < count) {
    day = addDays(day, 1n);
    const kind = dayKind(day, pack);
    if (!kind.known) return kind;
    if (kind.value === "business") n += 1n;
    days.push({ day, kind: kind.value, n: kind.value === "business" ? n : null });
  }
  return known({ days, lastDay: day });
}

export interface FtcWindow {
  /** Every day after the transaction day up to the last business day, with skips. */
  readonly days: readonly WalkedDay[];
  /** The last business day (CLK-4: "the third business day after the transaction"). */
  readonly lastDay: IsoDay;
  /** The window ends at 00:00 at the start of this local day: local_midnight_after(lastDay) in SQL. */
  readonly endsAtStartOf: IsoDay;
}

/** The FTC cooling-off window from the local transaction day (CLK-4); unknown when the walk leaves the holiday table. */
export function ftcWindow(transactionDay: IsoDay, pack: RulesPack): Maybe<FtcWindow> {
  const w = walk(transactionDay, pack.ftcBusinessDays, pack);
  if (!w.known) return w;
  return known({ days: w.value.days, lastDay: w.value.lastDay, endsAtStartOf: addDays(w.value.lastDay, 1n) });
}

/** The SD window's end (CLK-3): the trigger instant plus the pack's elapsed hours. Each trigger is its own clock. */
export function sdWindowEndMs(triggerMs: bigint, pack: RulesPack): bigint {
  return triggerMs + pack.sdElapsedHours * MS_PER_HOUR;
}

/**
 * refund_due_by (CLK-8): the last of the pack's refund business days after the local day the cancellation was
 * received, on the CLK-4 calendar (Saturday counts). Unknown when the walk leaves the holiday table.
 */
export function refundDueDay(receivedDay: IsoDay, pack: RulesPack): Maybe<IsoDay> {
  const w = walk(receivedDay, pack.refundBusinessDays, pack);
  return w.known ? known(w.value.lastDay) : w;
}

/** Why the storm refund target of SDCL 37-24-51 is unknown: docs/spec/constants.md holds no line for its period (CLK-3 is the 72-hour cancellation window). */
export const STORM_REFUND_UNSET = "not set: the storm refund period of SDCL 37-24-51 has no signed line in docs/spec/constants.md";

export interface RefundLine {
  /** The tenth business day after the notice arrives (CLK-8); unknown stays unknown. */
  readonly day: Maybe<IsoDay>;
  /** Always provisional until counsel signs CLK-8; no later date is ever shown. */
  readonly provisional: true;
  /** Storm jobs only: the SDCL 37-24-51 target. Always unknown ("not set", with its reason) until Carson signs a constant for the period; no number is written in code. Absent on a job that is not a storm job. */
  readonly stormTarget?: Maybe<IsoDay>;
}

/**
 * The refund lines of a cancellation (C2): the CLK-8 day, provisional, and on a storm job the statutory target, which reads "not set" while
 * constants.md holds no line for its period. An unset value never becomes a date.
 */
export function refundLine(input: { readonly receivedDay: IsoDay; readonly pack: RulesPack; readonly storm?: boolean }): RefundLine {
  const day = refundDueDay(input.receivedDay, input.pack);
  if (input.storm !== true) return { day, provisional: true };
  return { day, provisional: true, stormTarget: unknown(STORM_REFUND_UNSET) };
}

export interface CancellationTimeInput {
  readonly method: "mail" | "hand_delivery" | "email" | "other";
  /** A mailed notice's postmark: "unreadable" is honored as on time (1.4e, question 57). Ignored for any other method. */
  readonly postmark?: "readable" | "unreadable";
  /** When the customer sent it, epoch ms; null when not stated. */
  readonly sentAtMs: bigint | null;
  readonly windowEndMs: Maybe<bigint>;
}
export type CancellationTimeliness =
  | { readonly known: true; readonly onTime: boolean; readonly because: "postmark_unreadable" | "sent_by_window_end" | "sent_after_window_end" }
  | Unknown;

/** Whether a cancellation was sent within a window; a mailed one whose postmark cannot be read counts as on time. Unknown stays unknown. */
export function cancellationTimeliness(i: CancellationTimeInput): CancellationTimeliness {
  if (i.method === "mail" && i.postmark === "unreadable") return { known: true, onTime: true, because: "postmark_unreadable" };
  if (!i.windowEndMs.known) return unknown(i.windowEndMs.reason);
  if (i.sentAtMs === null) return unknown("the time it was sent is not stated");
  const onTime = i.sentAtMs <= i.windowEndMs.value;
  return { known: true, onTime, because: onTime ? "sent_by_window_end" : "sent_after_window_end" };
}

/** The Owner's statement about SDCL 37-24-51's second trigger: the insurer's denial told to the customer in the 72 hours before the notice was sent. */
export type InsurerDenialStatement = "none_within_72_hours" | "denied_within_72_hours";

/** Why a notice is a cancellation (every window cannot be shown to have ended, or the notice is inside one) or a late request. */
export type CancellationClassReason =
  | "postmark_unreadable"
  | "sent_time_not_stated"
  | "window_row_missing"
  | "window_end_unknown"
  | "sent_within_window"
  | "notice_not_properly_given"
  | "insurer_denial_given"
  | "storm_job_no_statement"
  | "sent_after_both_windows"
  | "sent_after_both_windows_no_insurer_denial";

export interface CancellationClassInput {
  readonly method: "mail" | "hand_delivery" | "email" | "other";
  readonly postmark?: "readable" | "unreadable";
  /** When the customer sent it, epoch ms; null when not stated. */
  readonly sentAtMs: bigint | null;
  /** The stored SD (CLK-3) and FTC (CLK-4) window ends: null when the clock row does not exist, unknown when its end is. */
  readonly sdEndMs: Maybe<bigint> | null;
  readonly ftcEndMs: Maybe<bigint> | null;
  /** noticesRequired(...).stormBecause !== null: the storm notice is required for the job (an unanswered answer counts as yes). */
  readonly stormNoticeRequired: boolean;
  /** The notice of the right to cancel was properly given: the oral notice recorded before execution and every counting signer's acknowledgment on record. False when either is missing or unknown. */
  readonly noticeProperlyGiven: boolean;
  readonly insurerDenial?: InsurerDenialStatement | null;
}

export type CancellationClass =
  | { readonly kind: "cancellation"; readonly why: CancellationClassReason }
  | { readonly kind: "late_request"; readonly why: "sent_after_both_windows" | "sent_after_both_windows_no_insurer_denial" };

/**
 * A customer's written notice is a late request only when every cancellation window is shown to have ended before it was sent (owner6):
 * not a mailed notice with an unreadable postmark; the sent time stated; both window ends known and before the sent time; and either the
 * storm notice is not required or the Owner states no insurer denial reached the customer in the 72 hours before. Anything else is a
 * cancellation, as before. Unknown is never taken as late.
 */
export function classifyCancellationNotice(i: CancellationClassInput): CancellationClass {
  if (i.method === "mail" && i.postmark === "unreadable") return { kind: "cancellation", why: "postmark_unreadable" };
  if (i.sentAtMs === null) return { kind: "cancellation", why: "sent_time_not_stated" };
  if (i.sdEndMs === null || i.ftcEndMs === null) return { kind: "cancellation", why: "window_row_missing" };
  if (!i.sdEndMs.known || !i.ftcEndMs.known) return { kind: "cancellation", why: "window_end_unknown" };
  if (i.sentAtMs <= i.sdEndMs.value || i.sentAtMs <= i.ftcEndMs.value) return { kind: "cancellation", why: "sent_within_window" };
  // If the notice of the right to cancel was never properly given, the window never started, so the cancellation counts.
  if (!i.noticeProperlyGiven) return { kind: "cancellation", why: "notice_not_properly_given" };
  if (i.insurerDenial === "denied_within_72_hours") return { kind: "cancellation", why: "insurer_denial_given" };
  if (!i.stormNoticeRequired) return { kind: "late_request", why: "sent_after_both_windows" };
  if (i.insurerDenial === "none_within_72_hours") return { kind: "late_request", why: "sent_after_both_windows_no_insurer_denial" };
  return { kind: "cancellation", why: "storm_job_no_statement" };
}

// ---------- the order hold (CLK-6, CLK-7)

/** The two reasons the hold's release time can be unknown. The deadline row stores these texts exactly. */
export const HOLD_UNKNOWN = {
  window: "a cancellation window is unknown (CLK-5 holiday table)",
  mailGrace: "mail grace is not set (CLK-6)",
} as const;

/**
 * The reasons stored on the sd_signing and hold rows of an agreement frozen unknown (migration 340): the state window is not set, so no
 * state time exists and the hold's release time is unknown. deadline_clock_guard checks the rows against these exact texts.
 */
export const RULE_SET_UNKNOWN_CLOCK = {
  sdSigning: "the state cancellation window is not set (state rules unknown)",
  hold: "the state cancellation window is not set, so the release time is unknown",
} as const;

/** The hold's release (CLK-7): the later window end plus the mail grace (CLK-6). Unknown while either is. */
export function holdReleaseAtMs(windowEndsMs: readonly Maybe<bigint>[], pack: RulesPack): Maybe<bigint> {
  if (windowEndsMs.length === 0) throw new RangeError("The hold needs at least one cancellation window");
  let latest: bigint | null = null;
  for (const w of windowEndsMs) {
    if (!w.known) return unknown(HOLD_UNKNOWN.window);
    if (latest === null || w.value > latest) latest = w.value;
  }
  if (pack.mailGraceHours === null || latest === null) return unknown(HOLD_UNKNOWN.mailGrace);
  return known(latest + pack.mailGraceHours * MS_PER_HOUR);
}

export type HoldReason =
  | "no_executed_agreement"
  | "windows_open"
  | "held_until"
  | "mail_grace_unset"
  | "oral_notice_missing"
  | "acknowledgment_missing"
  | "holiday_table_gap"
  | "cancelled";

export type HoldReleaseKind = "computed_time" | "owner_override";

export type HoldState =
  | { readonly status: "released"; readonly atMs: bigint; readonly kind: HoldReleaseKind }
  | { readonly status: "cancelled" }
  | { readonly status: "releasable"; readonly releaseAtMs: bigint }
  | { readonly status: "held"; readonly releaseAt: Maybe<bigint>; readonly canOverride: boolean; readonly reasons: readonly HoldReason[] };

export interface HoldInput {
  readonly agreement: "none" | "approved" | "executed" | "cancelled" | "voided";
  /** Every cancellation window end that applies (SD from executed_at, FTC). */
  readonly windowEndsMs: readonly Maybe<bigint>[];
  /** holdReleaseAtMs() of the same windows, as stored on the hold row. */
  readonly releaseAtMs: Maybe<bigint>;
  /** The FTC oral notice was recorded at or before executed_at (S24). */
  readonly oralNoticeBeforeExecution: boolean;
  /** Every counting signature has its notice acknowledgment (S24). */
  readonly everySignerAcknowledged: boolean;
  readonly released: { readonly atMs: bigint; readonly kind: HoldReleaseKind } | null;
  /** SQL now(), as epoch milliseconds. */
  readonly nowMs: bigint;
  /**
   * Whether the job is a storm job (the notice's storm answer). Only `false`, a job known not to be a storm job, drops the 72-hour storm
   * window: `windowEndsMs` then holds the door-to-door window alone and the override needs only that one to have ended. Absent, null or
   * true keeps both windows required (an unknown answer is treated as a storm job, 1.4e).
   */
  readonly storm?: boolean | null;
}

/**
 * The order hold (S32, CLK-7) at `nowMs`. Orders stay held until the release time, with every reason listed.
 * A cancelled agreement blocks orders for good. The Owner override is offered only after both windows have
 * ended, with the oral notice and every acknowledgment on record, and only while the release is unknown (CLK-6
 * unset) or still ahead: it bridges the unset mail grace and never shortens a window.
 */
export function holdState(i: HoldInput): HoldState {
  if (i.agreement === "cancelled") return { status: "cancelled" };
  if (i.agreement !== "executed") {
    return { status: "held", releaseAt: unknown("no executed agreement"), canOverride: false, reasons: ["no_executed_agreement"] };
  }
  if (i.released !== null) return { status: "released", atMs: i.released.atMs, kind: i.released.kind };

  const reasons: HoldReason[] = [];
  const windowsKnown = i.windowEndsMs.length > 0 && i.windowEndsMs.every((w) => w.known);
  const windowsOpen = i.windowEndsMs.some((w) => w.known && w.value > i.nowMs);
  if (!windowsKnown) reasons.push("holiday_table_gap");
  if (windowsOpen) reasons.push("windows_open");
  if (windowsKnown && !i.releaseAtMs.known) reasons.push("mail_grace_unset");
  if (!windowsOpen && i.releaseAtMs.known && i.nowMs < i.releaseAtMs.value) reasons.push("held_until");
  if (!i.oralNoticeBeforeExecution) reasons.push("oral_notice_missing");
  if (!i.everySignerAcknowledged) reasons.push("acknowledgment_missing");

  if (reasons.length === 0 && i.releaseAtMs.known) return { status: "releasable", releaseAtMs: i.releaseAtMs.value };
  // A33a (question 53): both windows (door-to-door and the 72-hour storm window) must be present, known and ended; a job known not to be a
  // storm job has the door-to-door window only.
  const windowsNeeded = i.storm === false ? 1 : 2;
  const canOverride =
    windowsKnown && i.windowEndsMs.length >= windowsNeeded && !windowsOpen && i.oralNoticeBeforeExecution && i.everySignerAcknowledged && (!i.releaseAtMs.known || i.releaseAtMs.value > i.nowMs);
  return { status: "held", releaseAt: i.releaseAtMs, canOverride, reasons };
}

// ---------- local time text (CLK-2: stored in UTC, shown in CLK-1)

/** The US zone abbreviations a time may show in (CLK-2). Everything else (GMT, UTC, Z, offsets) is refused. */
export const US_ZONE_ABBREVIATIONS = ["EST", "EDT", "CST", "CDT", "MST", "MDT", "PST", "PDT", "AKST", "AKDT", "HST"] as const;
export type UsZoneAbbreviation = (typeof US_ZONE_ABBREVIATIONS)[number];

/** A local time as SQL gives it: the local day, "HH:MM" on a 24-hour clock, and the US zone abbreviation. */
export interface LocalTime {
  readonly day: IsoDay;
  readonly hhmm: string;
  readonly zone: UsZoneAbbreviation;
}

/**
 * "Friday, May 28, 2027, 5:00 p.m. CDT". The zone is a US time zone abbreviation (EST to HST): a time shown in
 * GMT, UTC, Z or an offset is refused, so no clock reads in a zone the customer does not live in (CLK-2).
 */
export function formatLocalTime(day: IsoDay, hhmm: string, zone: UsZoneAbbreviation): string {
  if (!(US_ZONE_ABBREVIATIONS as readonly string[]).includes(zone)) throw new RangeError(`Times show in a US time zone (${US_ZONE_ABBREVIATIONS.join(", ")}), never "${String(zone)}" (CLK-2)`);
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (m === null) throw new RangeError(`Not a 24-hour time: "${hhmm}"`);
  const hour = BigInt(m[1] ?? "0");
  const h12 = hour % 12n === 0n ? 12n : hour % 12n;
  return `${formatWeekdayDay(day)}, ${h12.toString()}:${m[2] ?? "00"} ${hour < 12n ? "a.m." : "p.m."} ${zone}`;
}

/** formatLocalTime() of a LocalTime. */
export function localTimeText(t: LocalTime): string {
  return formatLocalTime(t.day, t.hhmm, t.zone);
}
