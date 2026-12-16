import { quoteCounts, reasonCounts, RETIREMENT_REASONS, type RetirementReason, sourceCounts } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, canSeeCommission, HttpError } from "./authorize";
import { type Handler } from "./http";
import { hoursOf } from "./inquiries";
import { loadLeadSources, SOURCE_JOIN_SQL, SOURCE_KEY_SQL } from "./lead-sources";

/**
 * A48a W8, the count reports: GET /api/counts/quotes, /api/counts/retired and /api/counts/sources. Counts only: no money, no location, no
 * ranking (rows keep a fixed list order, never a count order). Each route is project.read and then the commission role lock
 * (canSeeCommission: the Owner and Admin alone), so a stored Reports Read opens none of them. Outside /reports, as the other A48a count routes are.
 *
 * Optional ?from=YYYY-MM-DD&to=YYYY-MM-DD (both or neither, from on or before to), days in the company's time zone (hoursOf); neither is all time.
 * The event dated is named in each answer's `date`. A deleted job is left out of every count.
 *
 * Readings (engine lane, 2026-12-12, for Carson to overrule):
 *   - Quotes: one count per job, not per version. Here a "job" is a project with an approved quote (not, as in the sources report, one with an
 *     executed agreement). A job is approved when a root version (amends_id is null) has approved_at, dated by its first
 *     approval; a voided or withdrawn version that was approved still counts (as the timers do). It is accepted when any root version is
 *     state 'accepted' (accepted_at is set exactly then), whenever that happened.
 *   - By person: the job's current sold_by (a seller changed after approval moves the job to the new seller's row; no history is kept). Rows are every member (active or ended) who sold a counted job, every active Sales (estimator) member, and one
 *     "No seller recorded" row when a counted job has no seller; ordered by the membership's join time, then name.
 *   - Retired: status 'retired' dated by retired_at; 'completed' (a closed-out job, not a lost one) is left out.
 *   - Sources: "received" is created_at in the period. Here a "job" is a project with an executed agreement (not, as in the quotes report, one
 *     with an approved quote). A project is a job once it has an executed agreement (agreement.executed_at set, whatever
 *     happened after: a later cancellation still counted a sale), whatever its step now (so a lead retired before any quote, or with only a
 *     draft, approved or accepted quote, is not a job). `leads` counts every project received; `jobs` counts the ones among them that are jobs. "other" is one row; its typed
 *     text is never read. Every query also names the company (p.company_id = app_company_id()) behind row-level security.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
function day(raw: string): string {
  const m = DAY.exec(raw);
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  if (!d || d.toISOString().slice(0, 10) !== raw) throw new HttpError(400, "invalid", "from and to are days as YYYY-MM-DD.");
  return raw;
}

/** The optional period: both days or neither. */
function periodOf(query: express.Request["query"]): { from: string | null; to: string | null } {
  const one = (v: unknown): string | null => {
    if (v === undefined) return null;
    if (typeof v !== "string") throw new HttpError(400, "invalid", "from and to are days as YYYY-MM-DD.");
    return day(v);
  };
  const from = one(query.from);
  const to = one(query.to);
  if ((from === null) !== (to === null)) throw new HttpError(400, "invalid", "Give both from and to, or neither.");
  if (from !== null && to !== null && from > to) throw new HttpError(400, "invalid", "from is on or before to.");
  return { from, to };
}

/** SQL for "this timestamp's day, in the company's zone ($1), is in the period ($2, $3)"; a null period is all time. */
const inPeriod = (ts: string) => `($2::date is null or (${ts} at time zone $1)::date between $2::date and $3::date)`;

const lock = (actor: Actor): void => {
  if (!canSeeCommission(actor)) throw new HttpError(403, "forbidden", "Your role does not allow this.");
};

/** A sample job stays out of a report unless the request asks (includeSample=1). A literal: no query's parameter list changes. */
const noSample = (ex: boolean): string => (ex ? " and not p.sample" : "");
const excludeSample = (req: express.Request): boolean => req.query.includeSample !== "1";

const NO_SELLER = "No seller recorded";

interface ApprovedRow { sold_by: string | null; lead_source: string; accepted: boolean }

/** The quotes report's "job": a project with an approved quote, dated by its first approval (min, so a later root version never moves it); sold_by is the current seller. */
async function approvedJobs(c: pg.PoolClient, zone: string, p: { from: string | null; to: string | null }, ex: boolean): Promise<ApprovedRow[]> {
  const { rows } = await c.query<ApprovedRow>(
    `select p.sold_by, ${SOURCE_KEY_SQL} as lead_source,
            exists (select 1 from estimate_version v where v.company_id = p.company_id and v.project_id = p.id and v.amends_id is null and v.state = 'accepted') as accepted
       from project p ${SOURCE_JOIN_SQL}
      where p.company_id = app_company_id() and p.deleted_at is null${noSample(ex)}
        and exists (select 1 from estimate_version v where v.company_id = p.company_id and v.project_id = p.id and v.amends_id is null and v.approved_at is not null)
        and ${inPeriod("(select min(v.approved_at) from estimate_version v where v.company_id = p.company_id and v.project_id = p.id and v.amends_id is null and v.approved_at is not null)")}`,
    [zone, p.from, p.to],
  );
  return rows;
}

export function registerCountReports(api: express.Router, route: Route): void {
  api.get("/counts/quotes", route("project.read", async (req, actor, c) => {
    lock(actor);
    const p = periodOf(req.query);
    const { timeZone } = await hoursOf(c);
    const jobs = await approvedJobs(c, timeZone, p, excludeSample(req));

    const members = (await c.query<{ user_id: string; role: string; revoked: boolean; joined: Date; name: string }>(
      `select m.user_id, m.role::text as role, m.revoked_at is not null as revoked, m.created_at as joined, n.name
         from membership m join company_member_names() n on n.user_id = m.user_id where m.company_id = $1`,
      [actor.companyId],
    )).rows;
    const sellers = new Set(jobs.flatMap((j) => (j.sold_by === null ? [] : [j.sold_by])));
    const people = members
      .filter((m) => sellers.has(m.user_id) || (m.role === "estimator" && !m.revoked))
      .sort((a, b) => a.joined.getTime() - b.joined.getTime() || a.name.localeCompare(b.name) || a.user_id.localeCompare(b.user_id));
    // A member whose name is blank reads "Unnamed member", never an empty row label (review round 3).
    const personGroups = people.map((m) => ({ id: m.user_id, name: m.name.trim() === "" ? "Unnamed member" : m.name }));
    const known = new Set(personGroups.map((g) => g.id));
    const noSeller = jobs.some((j) => j.sold_by === null || !known.has(j.sold_by));
    if (noSeller) personGroups.push({ id: "", name: NO_SELLER });
    const byPerson = quoteCounts(personGroups, jobs.map((j) => ({ group: j.sold_by !== null && known.has(j.sold_by) ? j.sold_by : "", accepted: j.accepted })));

    // The company's list (a retired or added source is in it): the words are the list's, and an added source is its own row, not under Other.
    const list = await loadLeadSources(c);
    const used = new Set(jobs.map((j) => j.lead_source));
    const sourceGroups = list.filter((s) => used.has(s.key)).map((s) => ({ id: s.key, name: s.label }));
    const bySource = quoteCounts(sourceGroups, jobs.map((j) => ({ group: j.lead_source, accepted: j.accepted })));

    return {
      body: {
        period: p,
        date: "first approval",
        all: { name: "All approved quotes", ...byPerson.all },
        byPerson: byPerson.rows.map(({ id: _id, ...row }) => row),
        bySource: bySource.rows.map(({ id, ...row }) => ({ source: id, ...row })),
      },
    };
  }));

  api.get("/counts/retired", route("project.read", async (req, actor, c) => {
    lock(actor);
    const p = periodOf(req.query);
    const { timeZone } = await hoursOf(c);
    const { rows } = await c.query<{ reason: RetirementReason }>(
      `select p.retirement_reason::text as reason from project p
        where p.company_id = app_company_id() and p.status = 'retired' and p.deleted_at is null and p.retirement_reason <> 'completed'${noSample(excludeSample(req))} and ${inPeriod("p.retired_at")}`,
      [timeZone, p.from, p.to],
    );
    const order = (Object.keys(RETIREMENT_REASONS) as RetirementReason[]).filter((r) => r !== "completed");
    const counted = reasonCounts(order, rows.map((r) => r.reason));
    return { body: { period: p, date: "retired", all: counted.all, rows: counted.rows.map((r) => ({ ...r, name: RETIREMENT_REASONS[r.reason] })) } };
  }));

  api.get("/counts/sources", route("project.read", async (req, actor, c) => {
    lock(actor);
    const p = periodOf(req.query);
    const { timeZone } = await hoursOf(c);
    const { rows } = await c.query<{ lead_source: string; is_job: boolean }>(
      `select ${SOURCE_KEY_SQL} as lead_source,
              exists (select 1 from agreement a where a.company_id = p.company_id and a.project_id = p.id and a.executed_at is not null) as is_job
         from project p ${SOURCE_JOIN_SQL}
        where p.company_id = app_company_id() and p.deleted_at is null${noSample(excludeSample(req))} and ${inPeriod("p.created_at")}`,
      [timeZone, p.from, p.to],
    );
    const list = await loadLeadSources(c);
    const names = new Map(list.map((e) => [e.key, e.label]));
    const counted = sourceCounts(list.map((e) => e.key), rows.map((r) => ({ source: r.lead_source, isJob: r.is_job })));
    return { body: { period: p, date: "received", all: counted.all, rows: counted.rows.map((r) => ({ ...r, name: names.get(r.source) })) } };
  }));
}
