import { formatJobNumber } from "@rooftec/domain";
import type express from "express";

import { type Actor, can, HttpError } from "../authorize";
import { ISO_US } from "../clocks";
import { revenueTotalsOn } from "../visibility";
import { companyToday, type Route } from "./common";

/**
 * The Website tab (A23 engine).
 *
 *   GET /api/tools/website?range=today|7d|30d     website.read: the inquiry counts by source and state, the inquiry list, the visit figures, the revenue line,
 *                                                 `timeZone` and `can: { file }` (lead.create)
 * Only website_form inquiries are counted and listed: storm opportunities belong to Opportunity leads, booking requests to the Calendar.
 *
 * No website exists (question 17), so nothing writes a visit row or an inquiry from outside: with no visit rows the answer is `firstUse: true` and
 * holds no figure. A missing figure is null, never zero, and a total over days with a missing figure is null too (invariant 6).
 * An inquiry's address and notes are the requester's own words: only lead.create holders see them (A22's rule for requester text).
 * The revenue line, a `revenueTotal` key, is present only when Show revenue totals is on for the role and the role holds Customer amounts; it is
 * `unknown` with a reason code (a word key), because no server function yet defines revenue from website leads (an open item for Carson).
 */

const RANGES = { today: 1, "7d": 7, "30d": 30 } as const;
type Range = keyof typeof RANGES;
const STATES = ["open", "filed", "dismissed"] as const;
const LIST_LIMIT = 200;

interface InquiryRow {
  id: string; source_kind: string; received_at: string; address_line: string | null; city: string | null; notes: string | null;
  filed_project_id: string | null; dismissed_at: string | null;
}

interface VisitRow {
  day: string; visitors: number | null; visits: number | null; views: number | null; bounce_rate: string | null; avg_duration_seconds: number | null; source_note: string | null;
}

/** The sum of a figure over the range's days, or null unless every one of those days has a row holding that figure: a day with no row is unknown, not zero. */
const sumOf = (rows: VisitRow[], key: "visits" | "views" | "visitors", daysInRange: number): number | null =>
  rows.length < daysInRange || rows.some((r) => r[key] === null) ? null : rows.reduce((n, r) => n + (r[key] as number), 0);

async function website(c: Parameters<Parameters<Route>[1]>[2], a: Actor, rangeText: unknown) {
  const range: Range = rangeText === undefined ? "7d" : (Object.keys(RANGES) as Range[]).find((k) => k === rangeText) ?? (() => { throw new HttpError(400, "invalid", "range is today, 7d or 30d."); })();
  const today = await companyToday(c);
  const days = RANGES[range];

  // Inquiries received on a company-local day inside the range.
  const { rows: inquiries } = await c.query<InquiryRow>(
    `select i.id, i.source_kind, ${ISO_US("i.received_at")} as received_at, i.address_line, i.city, i.notes, i.filed_project_id, i.dismissed_at::text as dismissed_at
       from inquiry i, company co
      where co.id = app_company_id() and i.source_kind = 'website_form'
        and (i.received_at at time zone co.time_zone)::date between $1::date - ($2::int - 1) and $1::date
      order by i.received_at desc, i.id`,
    [today, days],
  );
  const stateOf = (r: InquiryRow): (typeof STATES)[number] => (r.filed_project_id ? "filed" : r.dismissed_at ? "dismissed" : "open");
  const bySource = new Map<string, { source: string; open: number; filed: number; dismissed: number; count: number }>();
  for (const r of inquiries) {
    const s = bySource.get(r.source_kind) ?? { source: r.source_kind, open: 0, filed: 0, dismissed: 0, count: 0 };
    s[stateOf(r)] += 1;
    s.count += 1;
    bySource.set(r.source_kind, s);
  }
  // The filed job's number goes only to a member who reads jobs (a stored Pipeline of None removes project.read), and never for a deleted job: the inquiry stays, its job fields are null.
  const filedIds = [...new Set(inquiries.map((r) => r.filed_project_id).filter((x): x is string => x !== null))];
  const jobs = new Map<string, string>();
  if (can(a, "project.read") && filedIds.length > 0) {
    const { rows } = await c.query<{ id: string; job_number: number }>("select id, job_number from project where id = any($1::uuid[]) and deleted_at is null", [filedIds]);
    for (const r of rows) jobs.set(r.id, formatJobNumber(r.job_number));
  }
  const seesText = can(a, "lead.create");

  const { rows: zone } = await c.query<{ time_zone: string }>("select time_zone from company where id = app_company_id()");
  const body: Record<string, unknown> = {
    range,
    today,
    timeZone: zone[0]!.time_zone,
    can: { file: can(a, "lead.create") },
    inquiries: {
      count: inquiries.length,
      truncated: inquiries.length > LIST_LIMIT,
      bySource: [...bySource.values()].sort((x, y) => x.source.localeCompare(y.source)),
      list: inquiries.slice(0, LIST_LIMIT).map((r) => ({
        id: r.id, source: r.source_kind, state: stateOf(r), inquiredAt: r.received_at,
        jobNumber: r.filed_project_id ? (jobs.get(r.filed_project_id) ?? null) : null,
        addressLine: seesText ? r.address_line : null, city: seesText ? r.city : null, notes: seesText ? r.notes : null,
      })),
    },
  };

  // Visit figures: first use is the company having no visit row at all. The days come newest first.
  const any = await c.query("select 1 from website_visit_day limit 1");
  if (any.rowCount === 0) {
    body.firstUse = true;
  } else {
    body.firstUse = false;
    const { rows } = await c.query<VisitRow>(
      `select to_char(day, 'YYYY-MM-DD') as day, visitors, visits, views, bounce_rate::text, avg_duration_seconds, source_note
         from website_visit_day where day between $1::date - ($2::int - 1) and $1::date order by day desc`,
      [today, days],
    );
    body.visits = {
      days: rows.map((r) => ({
        day: r.day, visitors: r.visitors, visits: r.visits, views: r.views, bounceRate: r.bounce_rate === null ? null : Number(r.bounce_rate),
        avgDurationSeconds: r.avg_duration_seconds, sourceNote: r.source_note,
      })),
      sums: { visits: sumOf(rows, "visits", days), views: sumOf(rows, "views", days) },
      daysCovered: rows.length,
      daysInRange: days,
    };
  }

  // The revenue line: its switch (A16a) and the role's Customer amounts decide whether the key exists at all; never zero.
  if ((await revenueTotalsOn(c, a.role)) && can(a, "amounts.read")) {
    body.revenueTotal = "unknown";
    body.revenueTotalReasonCode = "app.website-revenue-unknown"; // words: no figure traces a won job back to the inquiry it came from
  }
  return body;
}

export function registerWebsiteRoutes(api: express.Router, route: Route): void {
  api.get("/tools/website", route("website.read", async (req, a, c) => ({ body: await website(c, a, req.query.range) })));
}
