import { randomUUID } from "node:crypto";

import type express from "express";
import type pg from "pg";

import {
  BUILDING_INDEX_WORDS,
  CANVASS_RESULTS,
  CANVASS_STATUS_WORDS,
  CANVASS_STATUSES,
  CANVASS_WORDS,
  type CanvassExportRow,
  type CanvassStatus,
  canonicalJson,
  canvassCsv,
  checkStatusChange,
  directionsLinks,
  DNK_REASONS,
  type DnkReason,
  dnkReasonWords,
  isCanvassStatus,
  isDnkReason,
} from "@rooftec/domain";

import { obj } from "../agreements";
import { type Action, can, HttpError } from "../authorize";
import { USA_STRUCTURES_CREDIT } from "../buildings/import";
import type { BinaryHandler } from "../buildings/routes";
import { isUuid } from "../db";
import { type Handler, idParam } from "../http";
import { sha256Hex } from "../quote-pdf";
import { idempotency, printable } from "../quotes";
import { sampleVisible } from "../sample-scope";
import { acknowledgedOn, requireAcknowledged } from "../warnings";
import { registerPhoneRoutes } from "./phone";
import { isCalendarDay, registerWalkListRoutes } from "./walk-list";

/**
 * Canvassing (MX4): the company's statuses, notes and assignments on buildings of the shared index, territories,
 * selections and the export. Every row is the company's own, under row-level security; the index stays shared.
 * The database guards the rules too (migrations 024 and 152): roles, Do not knock is permanent and needs a reason, and a
 * knock needs a licence. The per-request cap of 500 buildings is a route rule only: a database check has no request to count.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;
type BinaryRoute = (action: Action, handler: BinaryHandler) => express.RequestHandler;

/** The most buildings one selection lists, and one bulk assignment touches. */
export const SELECTION_LIMIT = 500;
/** The largest box a selection or the map's canvass layer reads: 0.2° each way, as the building list. */
const MAX_BOX = 0.2;

/**
 * The latest status and assignment of each building, for this company (row-level security keeps it so). `hideDnk` is for a viewer who may not record
 * (the General contractor, design D113.2): a building whose latest status is Do not knock answers as if it had none (no status, no reason, no time), and
 * counts as not visited. Do not knock is permanent, so it is always a building's latest status and nothing older shows through.
 */
const current = (hideDnk: boolean): string => `
  status as (select building_id, ${hideDnk ? "case when status = 'do_not_knock' then null else status end" : "status"} as status,
                    ${hideDnk ? "case when status = 'do_not_knock' then null else dnk_reason end" : "dnk_reason"} as dnk_reason,
                    ${hideDnk ? "case when status = 'do_not_knock' then null else at end" : "at"} as at,
                    ${hideDnk ? "status = 'do_not_knock'" : "false"} as hidden
               from (select distinct on (building_id) building_id, status, dnk_reason, at from canvass_event where kind = 'status' order by building_id, seq desc) latest),
  assigned as (select distinct on (building_id) building_id, assigned_to, at from canvass_event where kind = 'assign' order by building_id, seq desc),
  notes as (select building_id, count(*)::int as n from canvass_event where kind = 'note' group by building_id),
  last as (select building_id, max(at) as at from canvass_event group by building_id)`;
const CURRENT = current(false);
/** Whether the viewer is shown Do not knock: the roles that record door results. The General contractor reads the rest and is never told of it. */
const seesDnk = (a: Parameters<typeof can>[0]): boolean => can(a, "canvass.record");

function box(q: Record<string, unknown>): [number, number, number, number] {
  const v = ["west", "south", "east", "north"].map((k) => Number(q[k]));
  if (v.some((n) => !Number.isFinite(n))) throw new HttpError(400, "invalid", "west, south, east and north are needed.");
  const [west, south, east, north] = v as [number, number, number, number];
  if (west >= east || south >= north || east - west > MAX_BOX || north - south > MAX_BOX) {
    throw new HttpError(400, "invalid", `The box must be west < east, south < north, at most ${MAX_BOX} degrees each way.`);
  }
  return [west, south, east, north];
}

function statusFilter(q: Record<string, unknown>): CanvassStatus[] | null {
  if (q.status === undefined || q.status === "") return null;
  const list = String(q.status).split(",");
  if (!list.every(isCanvassStatus)) throw new HttpError(400, "invalid", `status is a comma list of ${CANVASS_STATUSES.join(", ")}.`);
  return list as CanvassStatus[];
}

/** Active Owner/Admin and Estimator members with their names: who can be assigned, and who may hold a licence. */
async function canvassers(c: pg.PoolClient) {
  const { rows } = await c.query<{ id: string; role: string; name: string; licence_number: string | null; expires_on: string | null }>(
    `select m.id, m.role, coalesce(n.name, 'Member') as name, l.licence_number, to_char(l.expires_on, 'YYYY-MM-DD') as expires_on
       from membership m
       left join company_member_names() n on n.user_id = m.user_id
       left join lateral (select licence_number, expires_on from canvasser_licence x
                           where x.membership_id = m.id order by x.seq desc limit 1) l on true
      where m.revoked_at is null and m.role in ('owner_admin', 'estimator', 'project_manager')
      order by n.name, m.id`,
  );
  return rows;
}

/** Whether the caller has a current peddler licence on file, in the company's own time zone. */
async function myLicence(c: pg.PoolClient): Promise<{ onFile: boolean; number: string | null; expiresOn: string | null }> {
  const { rows } = await c.query<{ licence_number: string | null; expires_on: string | null; current: boolean }>(
    `select l.licence_number, to_char(l.expires_on, 'YYYY-MM-DD') as expires_on,
            l.licence_number is not null and (l.expires_on is null or l.expires_on >= (now() at time zone co.time_zone)::date) as current
       from membership m join company co on co.id = m.company_id
       join lateral (select licence_number, expires_on from canvasser_licence x where x.membership_id = m.id order by x.seq desc limit 1) l on true
      where m.user_id = app_user_id() and m.revoked_at is null`,
  );
  const r = rows[0];
  return { onFile: r?.current ?? false, number: r?.licence_number ?? null, expiresOn: r?.expires_on ?? null };
}

async function buildingCanvass(c: pg.PoolClient, buildingId: string, hideDnk = false) {
  const b = await c.query<{ id: string; lat: number; lng: number; gone: boolean }>(
    `select id, st_y(location) as lat, st_x(location) as lng, gone_at is not null as gone from building_index b where id = $1 and ${sampleVisible("b")}`,
    [buildingId],
  );
  if (!b.rows[0]) throw new HttpError(404, "not_found", "Not found.");
  const events = await c.query<{ id: string; kind: string; status: CanvassStatus | null; dnk_reason: DnkReason | null; note: string | null; assigned_to: string | null; assigned_name: string | null; actor_name: string | null; at: string; observed_at: string | null }>(
    `select e.id, e.kind, e.status, e.dnk_reason, e.note, e.assigned_to, an.name as assigned_name, n.name as actor_name, e.at, e.observed_at
       from canvass_event e
       left join company_member_names() n on n.user_id = e.actor
       left join membership am on am.id = e.assigned_to
       left join company_member_names() an on an.user_id = am.user_id
      where e.building_id = $1 order by e.seq desc limit 50`,
    [buildingId],
  );
  const latest = events.rows.find((e) => e.kind === "status") ?? null;
  // A viewer who is not shown Do not knock gets no status for that building (and "" for its words, the design's "not shown"), and no event of it.
  const hidden = hideDnk && latest?.status === "do_not_knock";
  const status = hidden ? null : latest;
  const assign = events.rows.find((e) => e.kind === "assign") ?? null;
  const shownEvents = hideDnk ? events.rows.filter((e) => e.status !== "do_not_knock") : events.rows;
  return {
    buildingId,
    gone: b.rows[0].gone,
    status: status?.status ?? null,
    statusWords: hidden ? "" : status?.status ? CANVASS_STATUS_WORDS[status.status] : "Not visited",
    statusAt: status?.at ?? null,
    dnkReason: status?.status === "do_not_knock" ? status.dnk_reason : null,
    dnkReasonWords: status?.status === "do_not_knock" ? dnkReasonWords(status.dnk_reason) : null,
    assignedTo: assign?.assigned_to ?? null,
    assignedName: assign?.assigned_to ? assign.assigned_name : null,
    history: shownEvents.map((e) => ({
      id: e.id,
      kind: e.kind,
      status: e.status,
      statusWords: e.status ? CANVASS_STATUS_WORDS[e.status] : null,
      dnkReason: e.status === "do_not_knock" ? e.dnk_reason : null,
      dnkReasonWords: e.status === "do_not_knock" ? dnkReasonWords(e.dnk_reason) : null,
      note: e.note,
      assignedTo: e.assigned_to,
      assignedName: e.assigned_to ? e.assigned_name : null,
      by: e.actor_name ?? "A member",
      at: e.at,
      observedAt: e.observed_at ? new Date(e.observed_at).toISOString() : null,
    })),
    directions: directionsLinks(b.rows[0].lat, b.rows[0].lng),
    // Legal 1 part 3: the warnings people acknowledged on this building (a door-knock with no peddler licence on file), with who and when.
    warnings: await acknowledgedOn(c, { table: "building_index", id: buildingId }, "legal.canvass."),
  };
}

/** A residential selection: inside a box, a territory, or near a storm day's reports. Never a lead list. */
async function selection(c: pg.PoolClient, q: Record<string, unknown>, hideDnk: boolean) {
  // The counts leave the sample buildings out unless includeSample=1 (as server/reports.ts does for money); the buildings listed still show them, so the sample court can be walked.
  const noSample = q.includeSample === "1" ? "" : " and not b.sample";
  const cur = current(hideDnk);
  const statuses = statusFilter(q);
  let where: string;
  let params: unknown[];
  let label: string;
  if (q.territory !== undefined) {
    if (!isUuid(q.territory)) throw new HttpError(400, "invalid", "territory is a territory id.");
    const t = await c.query<{ name: string }>("select name from territory where id = $1", [q.territory]);
    if (!t.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    where = "st_intersects(b.location, (select area from territory where id = $1))";
    params = [String(q.territory).toLowerCase()];
    label = `Territory ${t.rows[0].name}`;
  } else if (q.stormDay !== undefined) {
    const day = String(q.stormDay);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new HttpError(400, "invalid", "stormDay is YYYY-MM-DD.");
    const km = q.km === undefined ? 1 : Number(q.km);
    if (!(km > 0 && km <= 5)) throw new HttpError(400, "invalid", "km is a distance from 0 to 5.");
    const kinds = String(q.kinds ?? "hail").split(",");
    if (!kinds.every((k) => ["hail", "wind", "tornado"].includes(k))) throw new HttpError(400, "invalid", "kinds is a comma list of hail, wind and tornado.");
    // Buildings within km of any of that storm day's reports of those kinds (a storm day runs 12:00 to 12:00 UTC). It
    // starts from the day's few reports and the index's spatial index: a box of km/75 degrees each way (wider than km
    // at this latitude) first, then the exact distance on the sphere. 68 ms against 1.4 s on the real 103,437 buildings.
    where = `b.id in (select bb.id from storm_report r
                        join building_index bb on bb.location && st_expand(r.location::geometry, $4)
                       where ((r.occurred_at at time zone 'UTC') - interval '12 hours')::date = $1::date and r.kind = any($3) and r.sample = bb.sample and r.sample_company_id is not distinct from bb.sample_company_id
                         and st_dwithin(r.location, bb.location::geography, $2))`;
    params = [day, km * 1000, kinds, km / 75];
    label = `Within ${km} km of the ${kinds.join(", ")} reports of storm day ${day}`;
  } else {
    const [west, south, east, north] = box(q);
    where = "b.location && st_makeenvelope($1, $2, $3, $4, 4326)";
    params = [west, south, east, north];
    label = "The map's view";
  }
  const n = params.length;
  const statusClause = statuses ? `and coalesce(s.status, 'not_visited') = any($${n + 1})` : "";
  const all = statuses ? [...params, statuses] : params;
  const base = `with ${cur}
    select b.id, st_y(b.location) as lat, st_x(b.location) as lng, b.primary_use as "primaryUse", b.sq_feet as "sqFeet",
           s.status, s.at as "statusAt", s.hidden as "hiddenDnk", a.assigned_to as "assignedTo", nt.n as notes
      from building_index b
      left join status s on s.building_id = b.id
      left join assigned a on a.building_id = b.id
      left join notes nt on nt.building_id = b.id
     where b.gone_at is null and b.residential and ${sampleVisible("b")} and ${where} ${statusClause}`;
  const rows = await c.query(`${base} order by b.id limit ${SELECTION_LIMIT}`, all);
  const counts = await c.query<{ status: string; n: number }>(
    `with ${cur}
     select coalesce(s.status, 'not_visited') as status, count(*)::int as n
       from building_index b left join status s on s.building_id = b.id
      where b.gone_at is null and b.residential and ${sampleVisible("b")} and ${where}${noSample}
      group by 1`,
    params,
  );
  // A viewer who may not see Do not knock (design D113.2) gets no count for it at all, not even a zero: the key itself names the status.
  const shownStatuses = hideDnk ? CANVASS_STATUSES.filter((st) => st !== "do_not_knock") : CANVASS_STATUSES;
  const byStatus: Partial<Record<CanvassStatus, number>> = Object.fromEntries(shownStatuses.map((st) => [st, counts.rows.find((r) => r.status === st)?.n ?? 0]));
  const total = statuses ? statuses.reduce((t, st) => t + (byStatus[st] ?? 0), 0) : counts.rows.reduce((t, r) => t + r.n, 0);
  return {
    label,
    buildings: rows.rows.map(({ hiddenDnk, ...r }) => ({ ...r, statusWords: r.status ? CANVASS_STATUS_WORDS[r.status as CanvassStatus] : hiddenDnk ? "" : "Not visited", notes: r.notes ?? 0 })),
    shown: rows.rows.length,
    total,
    byStatus,
    limit: SELECTION_LIMIT,
    words: { selection: CANVASS_WORDS.selection, notALead: BUILDING_INDEX_WORDS.notALead },
    credit: USA_STRUCTURES_CREDIT,
  };
}

/** The phone's own time of a queued result (A42c, migration 154): kept only from 7 days ago to 5 minutes ahead, else stored null; never refused for its range. */
const OBSERVED_PAST_MS = 7 * 24 * 60 * 60 * 1000;
const OBSERVED_AHEAD_MS = 5 * 60 * 1000;
function observedAtOf(v: unknown, now = Date.now()): { sent: string | null; kept: string | null } {
  if (v === undefined || v === null) return { sent: null, kept: null };
  const ms = typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : NaN;
  if (Number.isNaN(ms)) throw new HttpError(400, "invalid", "observedAt is an ISO date and time.");
  return { sent: v as string, kept: ms >= now - OBSERVED_PAST_MS && ms <= now + OBSERVED_AHEAD_MS ? new Date(ms).toISOString() : null };
}

/** Replays a request whose key was used before, or refuses a key reused for a different request. */
async function priorEvent(c: pg.PoolClient, key: string, requestSha256: string): Promise<boolean> {
  const { rows } = await c.query<{ request_sha256: string }>("select request_sha256 from canvass_event where idempotency_key = $1", [key]);
  if (!rows[0]) return false;
  if (rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
  return true;
}

function membershipField(v: unknown, key: string): string | null {
  if (v === null) return null;
  if (!isUuid(v)) throw new HttpError(400, "invalid", `${key} is a member id or null.`);
  return String(v).toLowerCase();
}

export function registerCanvassRoutes(api: express.Router, route: Route, binary: BinaryRoute): void {
  // The company's canvassed buildings in a map box: statuses for the dots.
  api.get("/canvass", route("canvass.read", async (req, actor, c) => {
    const [west, south, east, north] = box(req.query);
    const { rows } = await c.query(
      `with ${current(!seesDnk(actor))}
       select b.id, s.status, a.assigned_to as "assignedTo"
         from building_index b
         left join status s on s.building_id = b.id
         left join assigned a on a.building_id = b.id
        where ${sampleVisible("b")} and b.location && st_makeenvelope($1, $2, $3, $4, 4326) and (s.status is not null or a.assigned_to is not null)
        limit 5000`,
      [west, south, east, north],
    );
    return { body: { buildings: rows } };
  }));

  api.get("/canvass/buildings/:id", route("canvass.read", async (req, a, c) => {
    const id = idParam(req);
    const hideDnk = !seesDnk(a);
    return {
      body: {
        ...(await buildingCanvass(c, id, hideDnk)),
        me: { licence: await myLicence(c), canManage: can(a, "canvass.manage") },
        canvassers: can(a, "canvass.manage") ? (await canvassers(c)).map((m) => ({ id: m.id, name: m.name, role: m.role })) : [],
        statuses: CANVASS_RESULTS.filter((r) => !hideDnk || r.key !== "do_not_knock").map((r) => ({
          id: r.key,
          words: r.words,
          wordsKey: r.wordsKey,
          countsAsKnock: r.countsAsKnock,
          needsLicence: r.needsLicence,
          locksBuilding: r.locksBuilding,
          offersLead: r.offersLead,
        })),
        dnkReasons: hideDnk ? [] : DNK_REASONS.map((r) => ({ id: r.key, words: r.words, wordsKey: r.wordsKey })),
        words: CANVASS_WORDS,
      },
    };
  }));

  // One status, note or assignment on a building. Assigning needs canvass.manage.
  api.post("/canvass/buildings/:id/events", route("canvass.record", async (req, a, c) => {
    const buildingId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const kind = b.kind;
    let status: CanvassStatus | null = null;
    let dnkReason: DnkReason | null = null;
    let dnkReasonMissing = false;
    let note: string | null = null;
    let assignedTo: string | null = null;
    if (kind === "status") {
      if (!isCanvassStatus(b.status)) throw new HttpError(400, "invalid", `status must be one of ${CANVASS_STATUSES.join(", ")}.`);
      status = b.status;
      // W20: a new Do not knock says why (Sign posted, or Asked not to return); no other status takes a reason.
      if (status === "do_not_knock") {
        const needed = `dnkReason is needed for Do not knock: ${DNK_REASONS.map((r) => r.key).join(" or ")}.`;
        if (b.dnkReason === undefined || b.dnkReason === null) {
          // A missing reason is refused only after the replay lookup below: a retry of an event sent before migration 152 replays.
          dnkReasonMissing = true;
        } else if (isDnkReason(b.dnkReason)) {
          dnkReason = b.dnkReason;
        } else {
          throw new HttpError(400, "dnk_reason_required", needed);
        }
      } else if (b.dnkReason !== undefined && b.dnkReason !== null) {
        throw new HttpError(400, "invalid", "dnkReason goes only with Do not knock.");
      }
    } else if (kind === "note") {
      if (typeof b.note !== "string" || !b.note.trim() || b.note.length > 1000) throw new HttpError(400, "invalid", "note is 1 to 1000 characters.");
      note = printable(b.note.trim(), "note");
    } else if (kind === "assign") {
      if (!can(a, "canvass.manage")) throw new HttpError(403, "forbidden", "Only an Owner/Admin assigns buildings.");
      assignedTo = membershipField(b.assignedTo ?? null, "assignedTo");
    } else {
      throw new HttpError(400, "invalid", "kind must be status, note or assign.");
    }
    // A42c: the phone's time joins the fingerprint as sent, and only when given, so a byte-identical resend replays whatever the clock says now.
    const observed = observedAtOf(b.observedAt);
    // A42a-1: the reason joins the fingerprint only when given, so a retry of an event sent before migration 152 (no reason) still replays.
    const requestSha256 = sha256Hex(canonicalJson({ buildingId, kind, status, ...(dnkReason === null ? {} : { dnkReason }), note, assignedTo, ...(observed.sent === null ? {} : { observedAt: observed.sent }) }));
    if (await priorEvent(c, key, requestSha256)) return { status: 200, body: { replayed: true, canvass: await buildingCanvass(c, buildingId) } };
    const exists = await c.query(`select 1 from building_index b where id = $1 and gone_at is null and ${sampleVisible("b")}`, [buildingId]);
    if (!exists.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    if (dnkReasonMissing) {
      // Gates 3 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): a Do not knock with no reason warns and goes through once acknowledged.
      // dnk_reason stays null (its CHECK is unchanged); the guard (migration 364) lets the null through for this acknowledged warning.
      await requireAcknowledged(
        c,
        { table: "building_index", id: buildingId, projectId: null },
        [{ key: "canvass.dnk_without_reason", text: `Do not knock is recorded with a reason (${DNK_REASONS.map((r) => r.words).join(" or ")}) and none was given. The reason will show as not recorded.`, values: {} }],
        b,
      );
    }
    if (status !== null) {
      // The domain's words first; the database's guard (migration 024) holds the same rules under a lock.
      const cur = await c.query<{ status: CanvassStatus }>(
        "select status from canvass_event where building_id = $1 and kind = 'status' order by seq desc limit 1",
        [buildingId],
      );
      const check = checkStatusChange(cur.rows[0]?.status ?? null, status, (await myLicence(c)).onFile, dnkReason ?? (dnkReasonMissing ? DNK_REASONS[0]!.key : null)); // a missing reason was warned about above
      if (!check.ok && check.code !== "peddler_licence_required") throw new HttpError(409, check.code, check.message);
      // Carson, 2026-12-16 (legal 1, part 3): no peddler licence on file warns and the door-knock outcome is recorded on Acknowledge. Do not knock
      // (permanent) is the homeowner's own request and stays refused. The press is the knocker's own: the canvasser is in the values, so another
      // canvasser without a licence is asked again, and the database guard (migration 370) matches the acknowledgement's author.
      if (!check.ok) {
        await requireAcknowledged(c, { table: "building_index", id: buildingId, projectId: null },
          [{ key: "legal.canvass.peddler_licence", text: check.message, values: { licenceOnFile: false, status, canvasser: a.userId } }], b);
      }
      // Gates 3: "Not visited" over a recorded door warns and goes through once acknowledged (the subject is the building; the facts are the two statuses).
      const from = cur.rows[0]?.status ?? null;
      if (status === "not_visited" && from !== null && from !== "not_visited") {
        await requireAcknowledged(
          c,
          { table: "building_index", id: buildingId, projectId: null },
          [{ key: "canvass.not_visited_after_recorded", text: "Not visited is for a door that has no result yet: this door already has a recorded result, and this replaces it as the door's latest status.", values: { from, to: "not_visited" } }],
          b,
        );
      }
    }
    await c.query(
      `insert into canvass_event (company_id, building_id, kind, status, dnk_reason, note, assigned_to, idempotency_key, request_sha256, actor, observed_at)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, app_user_id(), $9)`,
      [buildingId, kind, status, dnkReason, note, assignedTo, key, requestSha256, observed.kept],
    );
    return { status: 201, body: { replayed: false, canvass: await buildingCanvass(c, buildingId) } };
  }));

  // Assign many buildings at once (a selection), each as its own event. Owner/Admin.
  api.post("/canvass/assign", route("canvass.manage", async (req, _a, c) => {
    const b = obj(req.body);
    const key = idempotency(b);
    if (key.length > 150) throw new HttpError(400, "invalid", "idempotencyKey must be 8 to 150 characters for a bulk assignment.");
    const ids = b.buildingIds;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > SELECTION_LIMIT || !ids.every(isUuid)) {
      throw new HttpError(400, "invalid", `buildingIds is a list of 1 to ${SELECTION_LIMIT} building ids.`);
    }
    const buildingIds = [...new Set(ids.map((x) => String(x).toLowerCase()))].sort();
    const assignedTo = membershipField(b.assignedTo ?? null, "assignedTo");
    const requestSha256 = sha256Hex(canonicalJson({ buildingIds, assignedTo }));
    const first = `${key}:${buildingIds[0]}`;
    if (await priorEvent(c, first, requestSha256)) return { status: 200, body: { replayed: true, assigned: buildingIds.length } };
    const known = await c.query<{ n: number }>(`select count(*)::int as n from building_index b where id = any($1) and gone_at is null and ${sampleVisible("b")}`, [buildingIds]);
    if (known.rows[0]!.n !== buildingIds.length) throw new HttpError(400, "invalid", "Every building id must be a building in the index.");
    await c.query(
      `insert into canvass_event (company_id, building_id, kind, assigned_to, idempotency_key, request_sha256, actor)
       select app_company_id(), id, 'assign', $2, $3 || ':' || id::text, $4, app_user_id() from unnest($1::uuid[]) as id`,
      [buildingIds, assignedTo, key, requestSha256],
    );
    return { status: 201, body: { replayed: false, assigned: buildingIds.length } };
  }));

  registerWalkListRoutes(api, route);
  registerPhoneRoutes(api, route, myLicence);

  api.get("/canvass/selection", route("canvass.read", async (req, a, c) => ({ body: await selection(c, req.query, !seesDnk(a)) })));

  // Territories.
  api.get("/territories", route("canvass.read", async (req, _a, c) => {
    const noSample = req.query.includeSample === "1" ? "" : " and not b.sample";
    const { rows } = await c.query(
      `select t.id, t.name, st_asgeojson(t.area, 6)::json as area, t.assigned_to as "assignedTo", an.name as "assignedName",
              t.created_at as "createdAt", t.revision, to_char(t.storm_day, 'YYYY-MM-DD') as "stormDay",
              (select count(*)::int from building_index b where b.gone_at is null and b.residential${noSample} and ${sampleVisible("b")} and st_intersects(b.location, t.area)) as buildings
         from territory t
         left join membership am on am.id = t.assigned_to
         left join company_member_names() an on an.user_id = am.user_id
        where t.retired_at is null order by lower(t.name)`,
    );
    return { body: { territories: rows } };
  }));

  api.post("/territories", route("canvass.manage", async (req, _a, c) => {
    const b = obj(req.body);
    if (typeof b.name !== "string" || !b.name.trim() || b.name.trim().length > 80) throw new HttpError(400, "invalid", "name is 1 to 80 characters.");
    const name = printable(b.name.trim(), "name");
    const [west, south, east, north] = box(b);
    const assignedTo = membershipField(b.assignedTo ?? null, "assignedTo");
    // A42a-2: the storm day the territory was made for (a calendar day), so a storm walk list leaves its buildings out.
    let stormDay: string | null = null;
    if (b.stormDay !== undefined && b.stormDay !== null) {
      if (!isCalendarDay(b.stormDay)) throw new HttpError(400, "invalid", "stormDay is a calendar day, YYYY-MM-DD.");
      stormDay = b.stormDay;
    }
    const taken = await c.query("select 1 from territory where lower(name) = lower($1) and retired_at is null", [name]);
    if (taken.rows[0]) throw new HttpError(409, "name_taken", "A territory with that name already exists.");
    const { rows } = await c.query<{ id: string }>(
      `insert into territory (company_id, name, area, assigned_to, created_by, storm_day)
       values (app_company_id(), $1, st_makeenvelope($2, $3, $4, $5, 4326), $6, app_user_id(), $7) returning id`,
      [name, west, south, east, north, assignedTo, stormDay],
    );
    return { status: 201, body: { id: rows[0]!.id } };
  }));

  api.patch("/territories/:id", route("canvass.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    if (!Number.isInteger(b.revision)) throw new HttpError(400, "invalid", "revision is required: the revision you read.");
    const cur = await c.query<{ name: string; assigned_to: string | null; revision: number; retired_at: string | null }>(
      "select name, assigned_to, revision, retired_at from territory where id = $1",
      [id],
    );
    const t = cur.rows[0];
    if (!t) throw new HttpError(404, "not_found", "Not found.");
    // Gates 3: editing a retired territory warns and goes through once acknowledged (the guard, migration 364, reads the same press).
    if (t.retired_at) {
      await requireAcknowledged(
        c,
        { table: "territory", id, projectId: null },
        [{ key: "canvass.edit_retired_territory", text: "This territory is retired, and a retired territory is meant to stay as it was. This change edits it anyway.", values: { revision: t.revision } }],
        b,
      );
    }
    if (t.revision !== b.revision) throw new HttpError(409, "stale_revision", `This territory changed since you read it; it is now at revision ${t.revision}.`);
    const name = b.name === undefined ? t.name : typeof b.name === "string" && b.name.trim() && b.name.trim().length <= 80 ? printable(b.name.trim(), "name") : null;
    if (name === null) throw new HttpError(400, "invalid", "name is 1 to 80 characters.");
    const assignedTo = b.assignedTo === undefined ? t.assigned_to : membershipField(b.assignedTo, "assignedTo");
    // Left out, `retired` keeps the territory as it is; a retired one that stays retired keeps its first retired time (review, 2026-12-16).
    const retire = b.retired === undefined ? t.retired_at !== null : b.retired === true;
    try {
      await c.query(
        "update territory set name = $2, assigned_to = $3, retired_at = case when $4 then coalesce(retired_at, now()) else null end where id = $1",
        [id, name, assignedTo, retire],
      );
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new HttpError(409, "duplicate_name", "Another active territory has this name. Rename one of them first.");
      throw e;
    }
    return { body: { id, retired: retire } };
  }));

  // Canvassers' City peddler licences (W6). Owner/Admin.
  api.get("/canvass/licences", route("canvass.manage", async (_req, _a, c) => {
    const rows = await canvassers(c);
    return { body: { canvassers: rows.map((m) => ({ id: m.id, name: m.name, role: m.role, licenceNumber: m.licence_number, expiresOn: m.expires_on })), words: CANVASS_WORDS.licence } };
  }));

  api.post("/canvass/licences", route("canvass.manage", async (req, _a, c) => {
    const b = obj(req.body);
    const membershipId = membershipField(b.membershipId ?? null, "membershipId");
    if (membershipId === null) throw new HttpError(400, "invalid", "membershipId is a member id.");
    const number = b.licenceNumber === null ? null : typeof b.licenceNumber === "string" ? b.licenceNumber.trim() : undefined;
    if (number === undefined || (number !== null && !/^[A-Za-z0-9][A-Za-z0-9 ./-]{1,39}$/.test(number))) {
      throw new HttpError(400, "invalid", "licenceNumber is 2 to 40 letters, digits, spaces, dots, slashes or dashes, or null to withdraw it.");
    }
    const expiresOn = b.expiresOn === undefined || b.expiresOn === null ? null : String(b.expiresOn);
    if (expiresOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) throw new HttpError(400, "invalid", "expiresOn is YYYY-MM-DD or null.");
    if (number === null && expiresOn !== null) throw new HttpError(400, "invalid", "A withdrawn licence has no end date.");
    await c.query(
      "insert into canvasser_licence (company_id, membership_id, licence_number, expires_on, recorded_by) values (app_company_id(), $1, $2, $3, app_user_id())",
      [membershipId, number, expiresOn],
    );
    return { status: 201, body: { membershipId, licenceNumber: number, expiresOn } };
  }));

  // The company's canvass rows as CSV, with the index's credit. Owner/Admin.
  api.get("/canvass/export.csv", binary("canvass.manage", async (req, _a, c) => {
    // The sample court's knocks are not the company's: the CSV leaves them out unless includeSample=1 (as server/reports.ts and index-lists.ts do).
    const noSample = req.query.includeSample === "1" ? "" : " and not b.sample";
    const { rows } = await c.query<{ id: string; lat: number; lng: number; status: CanvassStatus | null; dnk_reason: DnkReason | null; status_at: Date | null; assigned_name: string | null; notes: number | null; last_at: Date | null }>(
      `with ${CURRENT}
       select b.id, st_y(b.location) as lat, st_x(b.location) as lng, s.status, s.dnk_reason, s.at as status_at, an.name as assigned_name, nt.n as notes, l.at as last_at
         from last l
         join building_index b on b.id = l.building_id
         left join status s on s.building_id = l.building_id
         left join assigned a on a.building_id = l.building_id
         left join membership am on am.id = a.assigned_to
         left join company_member_names() an on an.user_id = am.user_id
         left join notes nt on nt.building_id = l.building_id
        where ${sampleVisible("b")}${noSample}
        order by l.at desc, b.id`,
    );
    const out: CanvassExportRow[] = rows.map((r) => ({
      buildingId: r.id,
      lat: r.lat,
      lng: r.lng,
      status: r.status,
      dnkReason: r.dnk_reason,
      statusAt: r.status_at ? new Date(r.status_at).toISOString() : null,
      assignedTo: r.assigned_name,
      notes: r.notes ?? 0,
      lastActivityAt: r.last_at ? new Date(r.last_at).toISOString() : null,
    }));
    // The board's words say the download is recorded in Activity: one audit row per export, like the job export (migration 003).
    await c.query(
      `insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after)
       values (app_company_id(), app_user_id(), 'export', 'export', $1, $2)`,
      [randomUUID(), JSON.stringify({ kind: "canvass", scope: "company", rows: out.length })],
    );
    return { body: Buffer.from(canvassCsv(out, USA_STRUCTURES_CREDIT), "utf8"), contentType: "text/csv; charset=utf-8", cacheControl: "no-store", headers: { "Content-Disposition": 'attachment; filename="rooftec-canvass.csv"' } };
  }));
}
