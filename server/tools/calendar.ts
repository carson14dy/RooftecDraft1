import { formatJobNumber, isIsoDay, validWeekHours, type WeekHours } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Actor, can, HttpError } from "../authorize";
import { ISO_US, nowMs } from "../clocks";
import { idParam, oneOf, revision } from "../http";
import { hoursOf } from "../inquiries";
import { assertGcScope } from "../job-scope";
import { notify, recipientsOf } from "../notifications";
import { requireAcknowledged } from "../warnings";
import { body, checkProject, companyToday, hashOf, jobNumbers, keyOf, optionalId, plain, type Route } from "./common";

/**
 * The Calendar and its bookings (A22 engine). One feed, and each role sees only its share:
 *
 *   GET  /api/tools/calendar?from=&to=              events, chips and undated (at most 62 days)
 *   POST /api/tools/calendar/events                 add an event (install, delivery, closeout; inspection and office need calendar.office)
 *   PATCH /api/tools/calendar/events/:id            change or cancel one (a cancelled event keeps its reason)
 *   GET  /api/tools/bookings                        every booking request, to every Tools reader
 *   POST /api/tools/bookings/:id/{accept,decline,reschedule,match}   booking.decide, optimistic on revision
 *   GET/PUT /api/tools/booking-contact              the booking contact: read by booking.decide, written by booking.settings (Owner/Admin)
 *   GET/PUT /api/tools/booking-availability         the windows, notice, daily cap and type switches
 *
 * The feed reads the production schedule and the clocks; it writes neither and computes no date: a chip sits on the clock's own stored day, and an
 * unknown clock goes to `undated` with its reason. No amount is in any feed or booking row. A deleted job's rows are left out for every role.
 */

const EVENT_KINDS = ["install", "delivery", "closeout", "inspection", "office"] as const;
const OFFICE_KINDS: readonly string[] = ["inspection", "office"];
const STATES = ["tentative", "confirmed", "cancelled"] as const;
const MAX_DAYS = 62;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const CLOCK_LABELS: Record<string, { label: string; category: "legal" | "money" }> = {
  sd_signing: { label: "SD signing window ends", category: "legal" },
  ftc: { label: "FTC cancellation window ends", category: "legal" },
  hold: { label: "Order hold releases", category: "legal" },
  refund: { label: "Refund due", category: "money" },
};

// ---------- small readers ----------

const dayOf = (b: Record<string, unknown>, key: string, required: boolean): string | undefined => {
  const v = b[key];
  if (v === undefined && !required) return undefined;
  if (!isIsoDay(v)) throw new HttpError(400, "invalid", `${key} is a day, YYYY-MM-DD.`);
  return v;
};

/** A local time of day, HH:MM: undefined when absent, null when cleared. */
const timeOf = (b: Record<string, unknown>, key: string): string | null | undefined => {
  const v = b[key];
  if (v === undefined || v === null) return v;
  if (typeof v !== "string" || !HHMM.test(v)) throw new HttpError(400, "invalid", `${key} is a time, HH:MM, or null for an all-day event.`);
  return v;
};

const instantOf = (b: Record<string, unknown>, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !INSTANT.test(v) || Number.isNaN(Date.parse(v))) throw new HttpError(400, "invalid", `${key} is a date and time with its zone, for example 2027-06-01T09:00:00-05:00.`);
  return new Date(v).toISOString();
};

const refuse = (message: string): never => {
  throw new HttpError(403, "forbidden", message);
};

/** A job link on a Calendar write: a job the caller may read, not a deleted one, and (for the General contractor) one he may write on. */
async function linkable(c: pg.PoolClient, a: Actor, projectId: string | null | undefined): Promise<void> {
  if (!projectId) return;
  await checkProject(c, a, projectId);
  const { rows } = await c.query<{ deleted_at: Date | null }>("select deleted_at from project where id = $1", [projectId]);
  if (rows[0]?.deleted_at) throw new HttpError(404, "not_found", "That job was not found.");
  await assertGcScope(c, a, projectId);
}

// ---------- calendar events ----------

interface EventRow {
  id: string;
  project_id: string | null;
  kind: (typeof EVENT_KINDS)[number];
  title: string;
  starts_on: string;
  ends_on: string;
  starts_time: string | null;
  ends_time: string | null;
  state: (typeof STATES)[number];
  cancel_reason: string | null;
  crew_member_id: string | null;
  notes: string | null;
  revision: number;
}
const EVENT_COLS = `e.id, e.project_id, e.kind, e.title, to_char(e.starts_on, 'YYYY-MM-DD') as starts_on, to_char(e.ends_on, 'YYYY-MM-DD') as ends_on,
  to_char(e.starts_time, 'HH24:MI') as starts_time, to_char(e.ends_time, 'HH24:MI') as ends_time, e.state, e.cancel_reason, e.crew_member_id, e.notes, e.revision`;

/**
 * What a member sees of a job: a member whose Pipeline is stored as None (no project.read) gets no job id, number, schedule entry, visit or clock,
 * though the Tools area still lets him read the Calendar. A booking's address and note are the requester's own words: only booking.decide holders see them.
 */
const seesJobs = (a: Actor): boolean => can(a, "project.read");
const seesBookingText = (a: Actor): boolean => can(a, "booking.decide");

const eventView = (e: EventRow, jobs: Map<string, string>, showJob: boolean, canEdit = false) => ({
  source: "calendar" as const,
  id: e.id,
  kind: e.kind,
  title: e.title,
  startsOn: e.starts_on,
  endsOn: e.ends_on,
  startTime: e.starts_time,
  endTime: e.ends_time,
  state: e.state,
  cancelReason: e.cancel_reason,
  projectId: showJob ? e.project_id : null,
  jobNumber: showJob && e.project_id ? (jobs.get(e.project_id) ?? null) : null,
  crewMemberId: e.crew_member_id,
  notes: e.notes,
  revision: e.revision,
  canEdit,
});

/** The viewer's Calendar rights, as the write routes hold them: office and decide only count with calendar.write (a stored Tools level of Read closes all). */
const canOf = (a: Actor) => {
  const write = can(a, "calendar.write");
  return { write, office: write && can(a, "calendar.office"), decide: write && can(a, "booking.decide"), settings: can(a, "booking.settings") };
};

/** Whether this viewer may change or cancel this event: the PATCH route's rule (write, the kind's right, and the General contractor's job scope). */
async function mayEdit(c: pg.PoolClient, a: Actor, e: EventRow): Promise<boolean> {
  if (!can(a, "calendar.write")) return false;
  if (OFFICE_KINDS.includes(e.kind) && !can(a, "calendar.office")) return false;
  if (a.role === "general_contractor" && e.project_id) {
    try {
      await assertGcScope(c, a, e.project_id);
    } catch (err) {
      if (err instanceof HttpError) return false;
      throw err;
    }
  }
  return true;
}

async function oneEvent(c: pg.PoolClient, a: Actor, id: string) {
  const { rows } = await c.query<EventRow>(`select ${EVENT_COLS} from calendar_event e where e.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return eventView(rows[0], await jobNumbers(c, [rows[0].project_id]), seesJobs(a), await mayEdit(c, a, rows[0]));
}

/** What a role may write: install, delivery and closeout with calendar.write; inspection and office also need calendar.office. */
function mayWriteKind(a: Actor, kind: string): void {
  if (OFFICE_KINDS.includes(kind) && !can(a, "calendar.office")) refuse("Your role adds and changes install, delivery and closeout events only.");
}

// ---------- the feed ----------

/** The shapes of GET /api/tools/calendar, for the Dashboard's bag (type only). feed() builds them untyped, so a change there is not caught by these. */
export interface CalendarFeedEvent {
  source: "calendar" | "schedule" | "visit" | "booking";
  id: string;
  kind: string;
  title: string;
  startsOn: string;
  endsOn: string;
  startTime: string | null;
  endTime: string | null;
  state: string;
  projectId: string | null;
  jobNumber: string | null;
  crewMemberId?: string | null;
  readOnly?: boolean;
  revision?: number;
}
export interface CalendarFeedChip {
  kind: string;
  category: "legal" | "money";
  label: string;
  jobNumber: string;
  projectId: string;
  sourceId: string;
  day: string;
}
export interface CalendarFeedBody {
  from: string;
  to: string;
  events: CalendarFeedEvent[];
  chips: CalendarFeedChip[];
  undated: Array<Omit<CalendarFeedChip, "day"> & { unknownReason: string | null }>;
}

interface FeedRange {
  from: string;
  to: string;
  timeZone: string;
}

async function rangeOf(c: pg.PoolClient, query: Record<string, unknown>): Promise<FeedRange> {
  let { from, to } = query;
  const { rows: z } = await c.query<{ time_zone: string }>("select time_zone from company where id = app_company_id()");
  const timeZone = z[0]!.time_zone;
  if (from === undefined && to === undefined) {
    // No range: this week, Sunday to Saturday, in the company's zone.
    const today = await companyToday(c);
    const w = await c.query<{ from: string; to: string }>(
      "select to_char($1::date - extract(dow from $1::date)::int, 'YYYY-MM-DD') as from, to_char($1::date - extract(dow from $1::date)::int + 6, 'YYYY-MM-DD') as to",
      [today],
    );
    from = w.rows[0]!.from;
    to = w.rows[0]!.to;
  }
  if (!isIsoDay(from) || !isIsoDay(to)) throw new HttpError(400, "invalid", "from and to are days, YYYY-MM-DD.");
  const { rows } = await c.query<{ days: number }>("select ($2::date - $1::date) + 1 as days", [from, to]);
  const days = Number(rows[0]!.days);
  if (days < 1) throw new HttpError(400, "invalid", "to is not before from.");
  if (days > MAX_DAYS) throw new HttpError(400, "invalid", `The calendar covers at most ${MAX_DAYS} days at a time.`);
  return { from, to, timeZone };
}

/**
 * Whether the company has any event, schedule entry, visit or booking at all, whatever the range (what the viewer may see of them).
 * A cancelled appointment and a declined request are not "something on the calendar": a company with only those is still at first use.
 */
async function hasAnyOf(c: pg.PoolClient, a: Actor): Promise<boolean> {
  const jobs = seesJobs(a);
  const { rows } = await c.query<{ any: boolean }>(
    `select exists (select 1 from calendar_event e left join project p on p.company_id = e.company_id and p.id = e.project_id where e.state <> 'cancelled' and (p.id is null or p.deleted_at is null))
         or exists (select 1 from booking_request b left join project p on p.company_id = b.company_id and p.id = b.project_id where b.state <> 'declined' and (p.id is null or p.deleted_at is null))
         or ($1::boolean and exists (select 1 from schedule_entry e join project p on p.company_id = e.company_id and p.id = e.project_id
              where not exists (select 1 from schedule_entry n where n.company_id = e.company_id and n.supersedes_id = e.id) and e.status <> 'cancelled' and p.deleted_at is null))
         or ($1::boolean and exists (select 1 from appointment x join project p on p.company_id = x.company_id and p.id = x.project_id where x.state <> 'cancelled' and p.deleted_at is null)) as any`,
    [jobs],
  );
  return rows[0]!.any;
}

export interface DeadlineClockRow {
  id: string;
  kind: string;
  /** The clock's own local day, as stored (the agreement's zone); null while the clock is unknown. */
  day: string | null;
  unknown_reason: string | null;
  agreement_id: string;
  project_id: string;
  job_number: number;
  /** The stored due instant (ISO, UTC), when the clock has one. */
  due_iso: string | null;
  /** Whether the stored instant is still ahead of the database's now(); null without an instant. */
  due_ahead: boolean | null;
  /** Whether the clock's own local day is today or later in the company's zone; null while unknown. */
  day_ahead: boolean | null;
  agreement_state: string;
  hold_released: boolean;
}

/**
 * The stored SD, FTC, hold and refund clocks with their agreement and job, in the order the feed uses. The one query behind the Calendar's chips (A22)
 * and the Dashboard's Paperwork dates (A26): both read the clocks as stored and compute no date. A voided agreement's SD, FTC and hold are left out, and
 * so is a deleted job; the callers decide what else is not running. "Ahead" is decided in SQL time (the database's now(), the company's zone), never with the process clock.
 */
export async function deadlineClockRows(c: pg.PoolClient): Promise<DeadlineClockRow[]> {
  // The query reads the company's zone in SQL; a zone that is not valid would be a database error there. companyToday answers it as the feed always did: 409 with a message.
  await companyToday(c);
  const { rows } = await c.query<DeadlineClockRow>(
    `select k.id, k.kind::text as kind, k.unknown_reason, k.agreement_id, a.project_id, p.job_number,
            to_char(coalesce(k.due_local_day, (k.due_at at time zone a.time_zone)::date), 'YYYY-MM-DD') as day,
            ${ISO_US("k.due_at")} as due_iso,
            (k.due_at > now()) as due_ahead,
            (coalesce(k.due_local_day, (k.due_at at time zone a.time_zone)::date) >= (now() at time zone co.time_zone)::date) as day_ahead,
            a.state::text as agreement_state, (a.hold_released_at is not null) as hold_released
       from deadline_clock k
       join agreement a on a.company_id = k.company_id and a.id = k.agreement_id
       join project p on p.company_id = a.company_id and p.id = a.project_id
       join company co on co.id = a.company_id
      where p.deleted_at is null and not p.sample and (k.kind = 'refund' or a.state <> 'voided')
      order by k.due_at nulls last, k.id`,
  );
  return rows;
}

interface ScheduleRow {
  id: string; kind: string; starts_on: string; ends_on: string; status: string; crew_member_id: string | null; project_id: string; job_number: number; crew_overlap: boolean;
}

async function feed(c: pg.PoolClient, a: Actor, r: FeedRange) {
  const events: Array<Record<string, unknown>> = [];
  const dayRange = [r.from, r.to];
  const showJobs = seesJobs(a);
  const showText = seesBookingText(a);

  // The head schedule entries that are not cancelled: read only. crewOverlap: a confirmed install whose crew has another confirmed install on an overlapping day (W9, a warning).
  const schedule = !showJobs ? { rows: [] as ScheduleRow[] } : await c.query<ScheduleRow>(
    `select e.id, e.kind, to_char(e.starts_on, 'YYYY-MM-DD') as starts_on, to_char(e.ends_on, 'YYYY-MM-DD') as ends_on, e.status, e.crew_member_id, e.project_id, p.job_number,
            (e.kind = 'install' and e.status = 'confirmed' and e.crew_member_id is not null and exists (
               select 1 from schedule_entry o
                where o.company_id = e.company_id and o.id <> e.id and o.kind = 'install' and o.status = 'confirmed' and o.crew_member_id = e.crew_member_id
                  and o.starts_on <= e.ends_on and o.ends_on >= e.starts_on
                  and not exists (select 1 from schedule_entry n where n.company_id = o.company_id and n.supersedes_id = o.id))) as crew_overlap
       from schedule_entry e join project p on p.company_id = e.company_id and p.id = e.project_id
      where not exists (select 1 from schedule_entry n where n.company_id = e.company_id and n.supersedes_id = e.id)
        and e.status <> 'cancelled' and p.deleted_at is null and e.starts_on <= $2::date and e.ends_on >= $1::date`,
    dayRange,
  );
  for (const s of schedule.rows) {
    events.push({
      source: "schedule", id: s.id, kind: s.kind, title: `${s.kind === "install" ? "Install" : "Delivery"} ${formatJobNumber(s.job_number)}`,
      startsOn: s.starts_on, endsOn: s.ends_on, startTime: null, endTime: null, state: s.status, projectId: s.project_id, jobNumber: formatJobNumber(s.job_number),
      crewMemberId: s.crew_member_id, readOnly: true, crewOverlap: s.crew_overlap,
    });
  }

  const own = await c.query<EventRow>(
    `select ${EVENT_COLS} from calendar_event e left join project p on p.company_id = e.company_id and p.id = e.project_id
      where (p.id is null or p.deleted_at is null) and e.starts_on <= $2::date and e.ends_on >= $1::date`,
    dayRange,
  );
  const jobs = await jobNumbers(c, own.rows.map((e) => e.project_id));
  for (const e of own.rows) events.push(eventView(e, jobs, showJobs, await mayEdit(c, a, e)));

  // Visits: appointments that are not cancelled, on their local days.
  type VisitRow = { id: string; project_id: string; job_number: number; state: string; starts_on: string; ends_on: string; starts_time: string; ends_time: string | null; revision: number };
  const visits = !showJobs ? { rows: [] as VisitRow[] } : await c.query<VisitRow>(
    `select a.id, a.project_id, p.job_number, a.state::text as state, a.revision,
            to_char(a.starts_at at time zone $3, 'YYYY-MM-DD') as starts_on, to_char(coalesce(a.ends_at, a.starts_at) at time zone $3, 'YYYY-MM-DD') as ends_on,
            to_char(a.starts_at at time zone $3, 'HH24:MI') as starts_time, to_char(a.ends_at at time zone $3, 'HH24:MI') as ends_time
       from appointment a join project p on p.company_id = a.company_id and p.id = a.project_id
      where a.state <> 'cancelled' and p.deleted_at is null
        and (a.starts_at at time zone $3)::date <= $2::date and (coalesce(a.ends_at, a.starts_at) at time zone $3)::date >= $1::date`,
    [...dayRange, r.timeZone],
  );
  for (const v of visits.rows) {
    events.push({
      source: "visit", id: v.id, kind: "visit", title: `Visit ${formatJobNumber(v.job_number)}`, startsOn: v.starts_on, endsOn: v.ends_on, startTime: v.starts_time, endTime: v.ends_time,
      state: v.state, projectId: v.project_id, jobNumber: formatJobNumber(v.job_number), readOnly: true, revision: v.revision,
    });
  }

  // Accepted booking requests are shown as visits; no appointment row is made, so a visit is never shown twice.
  const booked = await c.query<BookingRow & { starts_on: string; ends_on: string; starts_time: string; ends_time: string; job_number: number | null }>(
    `select ${BOOKING_COLS},
            to_char(b.requested_start at time zone $3, 'YYYY-MM-DD') as starts_on, to_char(b.requested_end at time zone $3, 'YYYY-MM-DD') as ends_on,
            to_char(b.requested_start at time zone $3, 'HH24:MI') as starts_time, to_char(b.requested_end at time zone $3, 'HH24:MI') as ends_time, p.job_number
       from booking_request b left join project p on p.company_id = b.company_id and p.id = b.project_id
      where b.state = 'accepted' and (p.id is null or p.deleted_at is null)
        and (b.requested_start at time zone $3)::date <= $2::date and (b.requested_end at time zone $3)::date >= $1::date`,
    [...dayRange, r.timeZone],
  );
  for (const b of booked.rows) {
    events.push({
      source: "booking", id: b.id, kind: b.event_type, title: b.event_type === "inspection" ? "Roof inspection" : "Estimate review", startsOn: b.starts_on, endsOn: b.ends_on,
      startTime: b.starts_time, endTime: b.ends_time, state: "confirmed", projectId: showJobs ? b.project_id : null,
      jobNumber: showJobs && b.job_number !== null ? formatJobNumber(b.job_number) : null,
      addressLine: showText ? b.address_line : null, notes: showText ? b.notes : null, readOnly: true, revision: b.revision,
    });
  }
  events.sort((x, y) => String(x.startsOn).localeCompare(String(y.startsOn)) || String(x.startTime ?? "").localeCompare(String(y.startTime ?? "")) || String(x.source).localeCompare(String(y.source)) || String(x.id).localeCompare(String(y.id)));

  // The legal and money dates, as the clocks store them. A voided agreement's SD, FTC and hold dates are left out. The hold is stored as an instant only,
  // so its day is that instant's local day in the agreement's own zone; an unknown clock is never placed on a day.
  const clocks = { rows: showJobs ? await deadlineClockRows(c) : [] };
  const chips: Array<Record<string, unknown>> = [];
  const undated: Array<Record<string, unknown>> = [];
  for (const k of clocks.rows) {
    const words = CLOCK_LABELS[k.kind];
    if (!words) continue;
    const base = { kind: k.kind, category: words.category, label: words.label, jobNumber: formatJobNumber(k.job_number), projectId: k.project_id, sourceId: k.id };
    if (k.day === null) undated.push({ ...base, unknownReason: k.unknown_reason });
    else if (k.day >= r.from && k.day <= r.to) chips.push({ ...base, day: k.day });
  }
  chips.sort((x, y) => String(x.day).localeCompare(String(y.day)) || String(x.sourceId).localeCompare(String(y.sourceId)));
  return { from: r.from, to: r.to, today: await companyToday(c), timeZone: r.timeZone, hasAny: await hasAnyOf(c, a), can: canOf(a), events, chips, undated };
}

// ---------- booking requests ----------

interface BookingRow {
  id: string;
  event_type: "inspection" | "estimate_review";
  requested_start: string;
  requested_end: string;
  address_line: string | null;
  notes: string | null;
  state: "pending" | "accepted" | "declined";
  decline_reason: string | null;
  earlier_start: string | null;
  earlier_end: string | null;
  reschedule_reason: string | null;
  project_id: string | null;
  decided_at: string | null;
  revision: number;
}
const BOOKING_COLS = `b.id, b.event_type, ${ISO_US("b.requested_start")} as requested_start, ${ISO_US("b.requested_end")} as requested_end, b.address_line, b.notes, b.state, b.decline_reason,
  ${ISO_US("b.earlier_start")} as earlier_start, ${ISO_US("b.earlier_end")} as earlier_end, b.reschedule_reason, b.project_id, ${ISO_US("b.decided_at")} as decided_at, b.revision`;

/** Whether a time falls outside what the company said it takes (never a refusal: the person decides). The reasons name which rule. */
async function availabilityCheck(c: pg.PoolClient, b: { eventType: string; start: string; end: string; excludeId?: string }): Promise<{ outsideAvailability: boolean; availabilityReasons: string[] }> {
  const set = await c.query<{ weekly: unknown; notice_hours: number | null; daily_cap: number | null; allow_inspection: boolean | null; allow_estimate_review: boolean | null }>(
    "select weekly, notice_hours, daily_cap, allow_inspection, allow_estimate_review from booking_availability",
  );
  const a = set.rows[0];
  const hours = await hoursOf(c);
  const week: WeekHours = a?.weekly && validWeekHours(a.weekly) ? a.weekly : hours.week;
  const local = await c.query<{ sd: string; st: string; ed: string; et: string; dow: number }>(
    `select to_char($1::timestamptz at time zone $3, 'YYYY-MM-DD') as sd, to_char($1::timestamptz at time zone $3, 'HH24:MI') as st,
            to_char($2::timestamptz at time zone $3, 'YYYY-MM-DD') as ed, to_char($2::timestamptz at time zone $3, 'HH24:MI') as et,
            extract(dow from $1::timestamptz at time zone $3)::int as dow`,
    [b.start, b.end, hours.timeZone],
  );
  const l = local.rows[0]!;
  const reasons: string[] = [];
  const day = week[l.dow];
  if (!day || l.sd !== l.ed || l.st < day.open || l.et > day.close) reasons.push("window");
  if (a?.notice_hours != null && new Date(b.start).getTime() < Number(await nowMs(c)) + a.notice_hours * 3_600_000) reasons.push("notice");
  if (a?.daily_cap != null) {
    const { rows } = await c.query<{ n: string }>(
      "select count(*) as n from booking_request where state = 'accepted' and id is distinct from $2::uuid and (requested_start at time zone $3)::date = $1::date",
      [l.sd, b.excludeId ?? null, hours.timeZone],
    );
    if (Number(rows[0]!.n) >= a.daily_cap) reasons.push("daily_cap");
  }
  if ((b.eventType === "inspection" && a?.allow_inspection === false) || (b.eventType === "estimate_review" && a?.allow_estimate_review === false)) reasons.push("event_type");
  return { outsideAvailability: reasons.length > 0, availabilityReasons: reasons };
}

async function bookingView(c: pg.PoolClient, a: Actor, rows: BookingRow[], withAvailability: boolean) {
  const showJobs = seesJobs(a);
  const showText = seesBookingText(a);
  const jobs = await jobNumbers(c, rows.map((r) => r.project_id));
  const out = [];
  for (const r of rows) {
    const fit = withAvailability && r.state !== "declined" ? await availabilityCheck(c, { eventType: r.event_type, start: r.requested_start, end: r.requested_end, excludeId: r.id }) : {};
    out.push({
      id: r.id, eventType: r.event_type, requestedStart: r.requested_start, requestedEnd: r.requested_end, addressLine: showText ? r.address_line : null, notes: showText ? r.notes : null, state: r.state,
      declineReason: r.decline_reason, earlierStart: r.earlier_start, earlierEnd: r.earlier_end, rescheduleReason: r.reschedule_reason,
      projectId: showJobs ? r.project_id : null, jobNumber: showJobs && r.project_id ? (jobs.get(r.project_id) ?? null) : null, decidedAt: r.decided_at, revision: r.revision, ...fit,
    });
  }
  return out;
}

async function oneBooking(c: pg.PoolClient, a: Actor, id: string, withAvailability = true) {
  const { rows } = await c.query<BookingRow>(`select ${BOOKING_COLS} from booking_request b where b.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return (await bookingView(c, a, rows, withAvailability))[0]!;
}

/**
 * Records one booking request and tells the people who may decide it. There is no public intake route (question 17); a later intake, and the
 * tests, call this. A repeat with the same key and the same content makes no second row and no second notice.
 */
export async function recordBookingRequest(
  c: pg.PoolClient,
  companyId: string,
  r: { eventType: "inspection" | "estimate_review"; requestedStart: string; requestedEnd: string; addressLine?: string; notes?: string; idempotencyKey?: string },
): Promise<{ id: string; replayed: boolean }> {
  const sha = r.idempotencyKey ? hashOf({ eventType: r.eventType, requestedStart: r.requestedStart, requestedEnd: r.requestedEnd, addressLine: r.addressLine ?? null, notes: r.notes ?? null }) : null;
  if (r.idempotencyKey) {
    const prior = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from booking_request where idempotency_key = $1", [r.idempotencyKey]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== sha) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return { id: prior.rows[0].id, replayed: true };
    }
  }
  const { rows } = await c.query<{ id: string }>(
    `insert into booking_request (company_id, event_type, requested_start, requested_end, address_line, notes, idempotency_key, request_sha256)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning id`,
    [r.eventType, r.requestedStart, r.requestedEnd, r.addressLine ?? null, r.notes ?? null, r.idempotencyKey ?? null, sha],
  );
  const id = rows[0]!.id;
  await notify(c, { companyId, kind: "booking_request", recipients: await recipientsOf(c, companyId, "booking_request"), subject: { table: "booking_request", id }, payload: { bookingId: id, eventType: r.eventType } });
  return { id, replayed: false };
}

/** Accept, decline, reschedule and match need booking.decide and, as a write, calendar.write (a stored Tools level of Read closes both). */
function mayDecide(a: Actor): void {
  if (!can(a, "calendar.write") || !can(a, "booking.decide")) refuse("Your role does not decide booking requests.");
}

async function lockBooking(c: pg.PoolClient, id: string, rev: number): Promise<BookingRow> {
  const { rows } = await c.query<BookingRow>(`select ${BOOKING_COLS} from booking_request b where b.id = $1 for update`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  if (rows[0].revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${rows[0].revision}.`);
  return rows[0];
}

const pendingOnly = (r: BookingRow): void => {
  if (r.state !== "pending") throw new HttpError(409, "not_pending", `This request was already ${r.state}.`);
};

// ---------- the booking contact and availability ----------

const EMAIL = /^[^\s@<>(),;:"]{1,64}@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const PHONE = /^\+?[0-9 ()\-.]{7,30}$/;
const FIELDS = { bookingEmail: "booking_email", bookingPhone: "booking_phone" } as const;

async function storedContact(c: pg.PoolClient): Promise<{ email: string | null; phone: string | null }> {
  const { rows } = await c.query<{ field: string; value: string | null }>("select distinct on (field) field, value from company_booking_value order by field, seq desc");
  const v = (f: string) => rows.find((r) => r.field === f)?.value ?? null;
  return { email: v("booking_email"), phone: v("booking_phone") };
}

function contactValue(key: keyof typeof FIELDS, raw: unknown): string | null {
  if (raw === null) return null;
  const v = typeof raw === "string" ? plain({ v: raw }, "v", 200) ?? "" : "";
  const digits = v.replace(/\D/g, "").length;
  if (key === "bookingEmail" && EMAIL.test(v)) return v;
  if (key === "bookingPhone" && PHONE.test(v) && digits >= 7 && digits <= 15) return v;
  throw new HttpError(400, "invalid", key === "bookingEmail" ? "bookingEmail is an email address, or null to clear it." : "bookingPhone is a phone number, or null to clear it.");
}

interface AvailabilityRow { weekly: unknown; notice_hours: number | null; daily_cap: number | null; allow_inspection: boolean | null; allow_estimate_review: boolean | null; revision: number }

async function availabilityView(c: pg.PoolClient) {
  const { rows } = await c.query<AvailabilityRow>("select weekly, notice_hours, daily_cap, allow_inspection, allow_estimate_review, revision from booking_availability");
  const a = rows[0];
  const hours = await hoursOf(c);
  return {
    weekly: a?.weekly ?? null, noticeHours: a?.notice_hours ?? null, dailyCap: a?.daily_cap ?? null, allowInspection: a?.allow_inspection ?? null, allowEstimateReview: a?.allow_estimate_review ?? null,
    revision: a?.revision ?? 0, fallbackWeekly: hours.week,
  };
}

const intOf = (b: Record<string, unknown>, key: string, min: number, max: number): number | null | undefined => {
  const v = b[key];
  if (v === undefined || v === null) return v;
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new HttpError(400, "invalid", `${key} is a whole number from ${min} to ${max}, or null.`);
  return v as number;
};
const flagOf = (b: Record<string, unknown>, key: string): boolean | null | undefined => {
  const v = b[key];
  if (v === undefined || v === null) return v;
  if (typeof v !== "boolean") throw new HttpError(400, "invalid", `${key} is true, false or null.`);
  return v;
};

// ---------- routes ----------

export function registerCalendarRoutes(api: express.Router, route: Route): void {
  api.get("/tools/calendar", route("calendar.read", async (req, a, c) => ({ body: await feed(c, a, await rangeOf(c, req.query as Record<string, unknown>)) })));

  api.post("/tools/calendar/events", route("calendar.write", async (req, a, c) => {
    const b = body(req);
    const key = keyOf(b);
    const kind = oneOf(b, "kind", EVENT_KINDS);
    mayWriteKind(a, kind);
    const title = plain(b, "title", 200, { required: true })!;
    const startsOn = dayOf(b, "startsOn", true)!;
    const endsOn = dayOf(b, "endsOn", false) ?? startsOn;
    const startTime = timeOf(b, "startTime") ?? null;
    const endTime = timeOf(b, "endTime") ?? null;
    if ((startTime === null) !== (endTime === null)) throw new HttpError(400, "invalid", "startTime and endTime come together, or neither for an all-day event.");
    if (endsOn < startsOn || (startTime !== null && endTime !== null && startsOn === endsOn && endTime <= startTime)) throw new HttpError(400, "invalid", "The event ends before it starts.");
    const state = b.state === undefined ? "tentative" : oneOf(b, "state", ["tentative", "confirmed"] as const);
    const crewMemberId = optionalId(b, "crewMemberId") ?? null;
    const projectId = optionalId(b, "projectId") ?? null;
    const notes = plain(b, "notes", 2000) ?? null;
    const sha = hashOf({ kind, title, startsOn, endsOn, startTime, endTime, state, crewMemberId, projectId, notes });
    const prior = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from calendar_event where membership_id = $1 and idempotency_key = $2", [a.membershipId, key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== sha) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return { status: 200, body: { replayed: true, event: await oneEvent(c, a, prior.rows[0].id) } };
    }
    await linkable(c, a, projectId);
    const { rows } = await c.query<{ id: string }>(
      `insert into calendar_event (company_id, membership_id, project_id, kind, title, starts_on, ends_on, starts_time, ends_time, state, crew_member_id, notes, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
      [a.membershipId, projectId, kind, title, startsOn, endsOn, startTime, endTime, state, crewMemberId, notes, key, sha],
    );
    return { status: 201, body: { replayed: false, event: await oneEvent(c, a, rows[0]!.id) } };
  }));

  api.patch("/tools/calendar/events/:id", route("calendar.write", async (req, a, c) => {
    const id = idParam(req);
    const b = body(req);
    const rev = revision(b);
    const found = await c.query<EventRow>(`select ${EVENT_COLS} from calendar_event e where e.id = $1 for update`, [id]);
    const cur = found.rows[0];
    if (!cur) throw new HttpError(404, "not_found", "Not found.");
    mayWriteKind(a, cur.kind);
    if (cur.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${cur.revision}.`);
    if (b.kind !== undefined && b.kind !== cur.kind) throw new HttpError(400, "invalid", "An event's kind does not change; add a new event instead.");
    const sets: string[] = [];
    const params: unknown[] = [id, rev];
    const set = (col: string, v: unknown) => {
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    };
    const title = plain(b, "title", 200, { required: b.title !== undefined });
    if (title !== undefined) set("title", title);
    const startsOn = dayOf(b, "startsOn", false);
    const endsOn = dayOf(b, "endsOn", false);
    if (startsOn !== undefined) set("starts_on", startsOn);
    if (endsOn !== undefined) set("ends_on", endsOn);
    const startTime = timeOf(b, "startTime");
    const endTime = timeOf(b, "endTime");
    if (startTime !== undefined || endTime !== undefined) {
      const st = startTime === undefined ? cur.starts_time : startTime;
      const et = endTime === undefined ? cur.ends_time : endTime;
      if ((st === null) !== (et === null)) throw new HttpError(400, "invalid", "startTime and endTime come together, or neither for an all-day event.");
      set("starts_time", st);
      set("ends_time", et);
    }
    const nextStart = startsOn ?? cur.starts_on;
    const nextEnd = endsOn ?? cur.ends_on;
    if (nextEnd < nextStart) throw new HttpError(400, "invalid", "The event ends before it starts.");
    if (b.state !== undefined) {
      const state = oneOf(b, "state", STATES);
      const reason = plain(b, "cancelReason", 500, { required: state === "cancelled" });
      if (state !== "cancelled" && reason) throw new HttpError(400, "invalid", "cancelReason goes with state cancelled.");
      set("state", state);
      set("cancel_reason", state === "cancelled" ? reason : null);
    } else if (b.cancelReason !== undefined) {
      throw new HttpError(400, "invalid", "cancelReason goes with state cancelled.");
    }
    const crewMemberId = optionalId(b, "crewMemberId");
    if (crewMemberId !== undefined) set("crew_member_id", crewMemberId);
    const projectId = optionalId(b, "projectId");
    if (projectId !== undefined) {
      await linkable(c, a, projectId);
      set("project_id", projectId);
    }
    const notes = b.notes === null ? null : plain(b, "notes", 2000);
    if (notes !== undefined) set("notes", notes);
    if (sets.length === 0) throw new HttpError(400, "invalid", "Send at least one field to change.");
    // The General contractor changes an event only on a job he may write on (the job the event is on now, as well as the one it moves to).
    await linkable(c, a, cur.project_id);
    await c.query(`update calendar_event set ${sets.join(", ")} where id = $1 and revision = $2`, params);
    return { body: { event: await oneEvent(c, a, id) } };
  }));

  // ---------- bookings ----------
  api.get("/tools/bookings", route("calendar.read", async (_req, a, c) => {
    const { rows } = await c.query<BookingRow>(`select ${BOOKING_COLS} from booking_request b order by (b.state = 'pending') desc, b.requested_start, b.id limit 500`);
    return { body: { bookings: await bookingView(c, a, rows, true), can: canOf(a), seesJobs: seesJobs(a) } };
  }));

  api.post("/tools/bookings/:id/accept", route("calendar.write", async (req, a, c) => {
    mayDecide(a);
    const id = idParam(req);
    const b = body(req);
    const cur = await lockBooking(c, id, revision(b));
    pendingOnly(cur);
    const projectId = optionalId(b, "projectId");
    if (projectId) await linkable(c, a, projectId);
    await c.query(
      "update booking_request set state = 'accepted', decided_by_membership_id = $2, decided_at = now(), project_id = coalesce($3::uuid, project_id) where id = $1",
      [id, a.membershipId, projectId ?? null],
    );
    await notify(c, { companyId: a.companyId, kind: "booking_decided", recipients: await recipientsOf(c, a.companyId, "booking_decided", { except: a.userId }), subject: { table: "booking_request", id }, payload: { bookingId: id, decision: "accepted" } });
    return { body: { booking: await oneBooking(c, a, id) } };
  }));

  api.post("/tools/bookings/:id/decline", route("calendar.write", async (req, a, c) => {
    mayDecide(a);
    const id = idParam(req);
    const b = body(req);
    const rev = revision(b);
    const reason = plain(b, "reason", 500, { required: true })!;
    const cur = await lockBooking(c, id, rev);
    pendingOnly(cur);
    await c.query("update booking_request set state = 'declined', decline_reason = $2, decided_by_membership_id = $3, decided_at = now() where id = $1", [id, reason, a.membershipId]);
    await notify(c, { companyId: a.companyId, kind: "booking_decided", recipients: await recipientsOf(c, a.companyId, "booking_decided", { except: a.userId }), subject: { table: "booking_request", id }, payload: { bookingId: id, decision: "declined" } });
    return { body: { booking: await oneBooking(c, a, id) } };
  }));

  api.post("/tools/bookings/:id/reschedule", route("calendar.write", async (req, a, c) => {
    mayDecide(a);
    const id = idParam(req);
    const b = body(req);
    const rev = revision(b);
    const start = instantOf(b, "start");
    const end = instantOf(b, "end");
    if (Date.parse(end) <= Date.parse(start)) throw new HttpError(400, "invalid", "end is after start.");
    const reason = plain(b, "reason", 500, { required: true })!;
    const cur = await lockBooking(c, id, rev);
    pendingOnly(cur);
    // The first requested time is kept; a second move keeps the first.
    await c.query(
      `update booking_request set earlier_start = coalesce(earlier_start, requested_start), earlier_end = coalesce(earlier_end, requested_end),
              requested_start = $2, requested_end = $3, reschedule_reason = $4 where id = $1`,
      [id, start, end, reason],
    );
    return { body: { booking: await oneBooking(c, a, id) } };
  }));

  api.post("/tools/bookings/:id/match", route("calendar.write", async (req, a, c) => {
    mayDecide(a);
    const id = idParam(req);
    const b = body(req);
    const rev = revision(b);
    const projectId = optionalId(b, "projectId");
    if (!projectId) throw new HttpError(400, "invalid", "projectId is the job to match.");
    const cur = await lockBooking(c, id, rev);
    await linkable(c, a, projectId);
    // A declined request is matched to a job only after Acknowledge: the customer was told no, and the job would now show this request.
    if (cur.state === "declined") {
      await requireAcknowledged(c, { table: "booking_request", id, projectId }, [{
        key: "booking.match_declined",
        text: "This booking request was declined. Matching it links a request the customer was told no to this job.",
        values: { booking: id, project: projectId },
      }], b);
    }
    await c.query("update booking_request set project_id = $2 where id = $1", [id, projectId]);
    return { body: { booking: await oneBooking(c, a, id) } };
  }));

  // ---------- the booking contact ----------
  api.get("/tools/booking-contact", route("calendar.read", async (_req, a, c) => {
    if (!can(a, "booking.decide")) refuse("Your role does not copy the booking contact.");
    const v = await storedContact(c);
    const parts = [v.email, v.phone].filter((x): x is string => x !== null);
    if (parts.length === 0) throw new HttpError(409, "booking_contact_missing", "No booking contact is set. The Owner or an Admin sets it in Settings.");
    return { body: { text: parts.join(" · "), email: v.email, phone: v.phone } };
  }));

  api.put("/tools/booking-contact", route("booking.settings", async (req, _a, c) => {
    const b = body(req);
    const keys = Object.keys(FIELDS) as (keyof typeof FIELDS)[];
    const sent = keys.filter((k) => b[k] !== undefined);
    if (sent.length === 0) throw new HttpError(400, "invalid", `Send at least one of ${keys.join(", ")}.`);
    const values = sent.map((k) => [k, contactValue(k, b[k])] as const);
    for (const [k, v] of values) await c.query("insert into company_booking_value (company_id, field, value) values (app_company_id(), $1, $2)", [FIELDS[k], v]);
    return { status: 201, body: await storedContact(c) };
  }));

  // ---------- the booking availability ----------
  api.get("/tools/booking-availability", route("calendar.read", async (_req, _a, c) => ({ body: await availabilityView(c) })));

  api.put("/tools/booking-availability", route("booking.settings", async (req, _a, c) => {
    const b = body(req);
    const rev = b.revision;
    if (!Number.isInteger(rev) || (rev as number) < 0) throw new HttpError(400, "invalid", "revision is required: the revision you read (0 when nothing is stored yet).");
    const fields: Array<[string, unknown]> = [];
    if (b.weekly !== undefined) {
      if (b.weekly !== null && !validWeekHours(b.weekly)) throw new HttpError(400, "invalid", "weekly is seven days (Sunday first), each null for closed or an open and close time as HH:MM, open before close; or null.");
      fields.push(["weekly", b.weekly === null ? null : JSON.stringify(b.weekly)]);
    }
    const noticeHours = intOf(b, "noticeHours", 0, 720);
    if (noticeHours !== undefined) fields.push(["notice_hours", noticeHours]);
    const dailyCap = intOf(b, "dailyCap", 1, 50);
    if (dailyCap !== undefined) fields.push(["daily_cap", dailyCap]);
    const allowInspection = flagOf(b, "allowInspection");
    if (allowInspection !== undefined) fields.push(["allow_inspection", allowInspection]);
    const allowReview = flagOf(b, "allowEstimateReview");
    if (allowReview !== undefined) fields.push(["allow_estimate_review", allowReview]);
    if (fields.length === 0) throw new HttpError(400, "invalid", "Send at least one of weekly, noticeHours, dailyCap, allowInspection and allowEstimateReview.");
    const saved =
      rev === 0
        ? await c.query(`insert into booking_availability (company_id, ${fields.map(([k]) => k).join(", ")}) values (app_company_id(), ${fields.map((_, i) => `$${i + 1}`).join(", ")}) on conflict do nothing`, fields.map(([, v]) => v))
        : await c.query(`update booking_availability set ${fields.map(([k], i) => `${k} = $${i + 2}`).join(", ")} where revision = $1`, [rev, ...fields.map(([, v]) => v)]);
    if (!saved.rowCount) throw new HttpError(409, "stale_revision", `The availability changed since you read it; it is now at revision ${(await availabilityView(c)).revision}.`);
    return { body: await availabilityView(c) };
  }));
}
