import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { recordBookingRequest } from "../../server/tools/calendar";
import { hasDatabase, keysOf, type Member, newProject, type World } from "./helpers";
import { type ExecutedAt, executedAt, paymentApiWorld } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// A22 engine: the Calendar feed, the Calendar's own events, booking requests, the booking contact and the availability.
// Every value is synthetic; no phone number or address here belongs to a person.

const DAY_MS = 86_400_000;
const dayFrom = (tz: string, offset: number): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + offset * DAY_MS));

describe.skipIf(!hasDatabase)("A22: the Calendar and its bookings", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let gc2: Member;
  let sales: Member;
  let admin: Member;
  let tz = "America/Chicago";
  let p1: ExecutedAt; // a job with executed clocks
  let p2: ExecutedAt; // its agreement voided
  let p3: ExecutedAt; // the job deleted
  let plain: { projectId: string }; // a job with no agreement
  let crewId: string;
  const api = (m: Member | null, method: string, path: string, b?: unknown) => w.request(m, method, `/api/tools/${path}`, b);
  const feedOf = async (m: Member, from: string, to: string) => {
    const r = await api(m, "GET", `calendar?from=${from}&to=${to}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as { events: Array<Record<string, any>>; chips: Array<Record<string, any>>; undated: Array<Record<string, any>> };
  };
  const num = async (id: string) => `P-${(await w.pool.query("select job_number from project where id = $1", [id])).rows[0].job_number}`;
  /** An instant for a company-local day and time, as ISO text with Z. */
  const at = async (day: string, hhmm: string): Promise<string> =>
    (await w.pool.query<{ t: string }>(`select to_char((($1 || ' ' || $2)::timestamp at time zone $3) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as t`, [day, hhmm, tz])).rows[0]!.t;
  const bell = async (m: Member, kind: string) => {
    const r = await w.request(m, "GET", "/api/notifications");
    expect(r.status).toBe(200);
    return (r.body as { items: Array<{ kind: string; text: string; href: string | null }> }).items.filter((i) => i.kind === kind);
  };
  const record = (over: Partial<Parameters<typeof recordBookingRequest>[2]> & { start: string; end: string }) =>
    withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
      recordBookingRequest(c, w.companyA, { eventType: "inspection", requestedStart: over.start, requestedEnd: over.end, addressLine: "1 Example Test Rd", notes: "Synthetic request.", ...over }),
    );
  const event = (over: Record<string, unknown> = {}) => ({ idempotencyKey: key("a22"), kind: "install", title: "Install day", startsOn: dayFrom(tz, 3), ...over });

  beforeAll(async () => {
    w = await paymentApiWorld("a22");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    gc2 = await w.addMember(w.companyA, "general_contractor", "gc2@company-a.test");
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    sales = w.estimatorA;
    tz = (await w.pool.query<{ time_zone: string }>("select time_zone from company where id = $1", [w.companyA])).rows[0]!.time_zone;
    p1 = await executedAt(w, "10000.00");
    p2 = await executedAt(w, "11000.00");
    p3 = await executedAt(w, "12000.00");
    plain = await newProject(w, w.ownerA, "22 Calendar Ave");
    crewId = (await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Calendar Crew", trades: [] })).body.crewMember.id;
  }, 600_000);
  afterAll(async () => w?.close());

  describe("the feed", () => {
    it("the Owner, an Admin, the Project manager, Sales and the General contractor read it; Crew and a stranger do not", async () => {
      const from = dayFrom(tz, 0);
      const to = dayFrom(tz, 20);
      for (const m of [w.ownerA, admin, pm, sales, gc]) {
        const f = await feedOf(m, from, to);
        expect(Object.keys(f).sort(), m.email).toEqual(["can", "chips", "events", "from", "hasAny", "timeZone", "to", "today", "undated"]);
      }
      expect((await api(w.crewA, "GET", `calendar?from=${from}&to=${to}`)).status).toBe(403);
      expect((await api(w.crewA, "GET", "bookings")).status).toBe(403);
      expect((await api(null, "GET", `calendar?from=${from}&to=${to}`)).status).toBe(401);
      // Another company sees none of company A's rows.
      const other = await feedOf(w.ownerB, from, to);
      expect(other.chips).toEqual([]);
      expect(other.undated).toEqual([]);
    });

    it("covers at most 62 days and needs two real days", async () => {
      expect((await api(w.ownerA, "GET", `calendar?from=${dayFrom(tz, 0)}&to=${dayFrom(tz, 61)}`)).status).toBe(200);
      expect((await api(w.ownerA, "GET", `calendar?from=${dayFrom(tz, 0)}&to=${dayFrom(tz, 62)}`)).status).toBe(400);
      expect((await api(w.ownerA, "GET", `calendar?from=${dayFrom(tz, 5)}&to=${dayFrom(tz, 0)}`)).status).toBe(400);
      expect((await api(w.ownerA, "GET", "calendar?from=2027-02-30&to=2027-03-02")).status).toBe(400);
      expect((await api(w.ownerA, "GET", "calendar")).status).toBe(200);
      expect((await api(w.ownerA, "GET", `calendar?from=${dayFrom(tz, 0)}`)).status).toBe(400);
    });
  });

  describe("events and who writes which", () => {
    it("the General contractor adds and changes install, delivery and closeout events, and is refused inspection and office", async () => {
      const made: Record<string, any> = {};
      for (const kind of ["install", "delivery", "closeout"]) {
        const r = await api(gc, "POST", "calendar/events", event({ kind, title: `GC ${kind}`, startsOn: dayFrom(tz, 4), startTime: "08:00", endTime: "12:00" }));
        expect(r.status, JSON.stringify(r.body)).toBe(201);
        expect(r.body.event).toMatchObject({ source: "calendar", kind, state: "tentative", startTime: "08:00", endTime: "12:00", revision: 1 });
        made[kind] = r.body.event;
      }
      const moved = await api(gc, "PATCH", `calendar/events/${made.install.id}`, { revision: 1, startsOn: dayFrom(tz, 5), endsOn: dayFrom(tz, 6), state: "confirmed", title: "GC install moved" });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      expect(moved.body.event).toMatchObject({ startsOn: dayFrom(tz, 5), endsOn: dayFrom(tz, 6), state: "confirmed", revision: 2 });
      expect((await api(gc, "PATCH", `calendar/events/${made.install.id}`, { revision: 1, title: "Late" })).body.error).toBe("stale_revision");
      for (const kind of ["inspection", "office"]) {
        const r = await api(gc, "POST", "calendar/events", event({ kind }));
        expect([r.status, r.body.error], kind).toEqual([403, "forbidden"]);
      }
      // An inspection another member made is not his to change either.
      const insp = await api(pm, "POST", "calendar/events", event({ kind: "inspection", title: "PM inspection" }));
      expect(insp.status, JSON.stringify(insp.body)).toBe(201);
      expect((await api(gc, "PATCH", `calendar/events/${insp.body.event.id}`, { revision: 1, title: "Mine now" })).status).toBe(403);
      expect((await api(gc, "PATCH", `calendar/events/${made.install.id}`, { revision: 2, kind: "office" })).status).toBe(400);
    });

    it("the Project manager and Sales add inspection and office events; Sales may write install events; Crew none", async () => {
      for (const m of [pm, sales, w.ownerA]) {
        for (const kind of ["inspection", "office", "install"]) {
          const r = await api(m, "POST", "calendar/events", event({ kind }));
          expect(r.status, `${m.email} ${kind} ${JSON.stringify(r.body)}`).toBe(201);
        }
      }
      expect((await api(w.crewA, "POST", "calendar/events", event())).status).toBe(403);
    });

    it("cancelling needs a reason and keeps it; a repeated create makes one row; bad input is 400", async () => {
      const k = key("a22");
      const first = await api(pm, "POST", "calendar/events", event({ idempotencyKey: k, kind: "office", title: "Supplier call" }));
      const again = await api(pm, "POST", "calendar/events", event({ idempotencyKey: k, kind: "office", title: "Supplier call" }));
      expect([first.status, again.status]).toEqual([201, 200]);
      expect(again.body.event.id).toBe(first.body.event.id);
      expect((await api(pm, "POST", "calendar/events", event({ idempotencyKey: k, kind: "office", title: "Other" }))).status).toBe(409);
      const id = first.body.event.id;
      expect((await api(pm, "PATCH", `calendar/events/${id}`, { revision: 1, state: "cancelled" })).status).toBe(400);
      const gone = await api(pm, "PATCH", `calendar/events/${id}`, { revision: 1, state: "cancelled", cancelReason: "Supplier closed" });
      expect(gone.body.event).toMatchObject({ state: "cancelled", cancelReason: "Supplier closed", revision: 2 });
      expect((await api(pm, "POST", "calendar/events", event({ startTime: "09:00" }))).status).toBe(400);
      expect((await api(pm, "POST", "calendar/events", event({ startTime: "10:00", endTime: "09:00" }))).status).toBe(400);
      expect((await api(pm, "POST", "calendar/events", event({ title: "  " }))).status).toBe(400);
      expect((await api(pm, "POST", "calendar/events", event({ kind: "demolition" }))).status).toBe(400);
      expect((await api(pm, "POST", "calendar/events", event({ projectId: (await newProject(w, w.ownerB, "99 Elsewhere Rd")).projectId }))).status).toBe(404);
    });

    it("the General contractor's write on a linked job follows the job-scope rule (with two of him, only the assigned job)", async () => {
      const linked = (m: Member) => api(m, "POST", "calendar/events", event({ projectId: plain.projectId, title: "On the job" }));
      expect((await linked(gc)).status).toBe(403);
      const assigned = await w.request(w.ownerA, "POST", `/api/projects/${plain.projectId}/gc-assignment`, { membershipId: gc.membershipId });
      expect(assigned.status, JSON.stringify(assigned.body)).toBe(201);
      const ok = await linked(gc);
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.event.jobNumber).toBe(await num(plain.projectId));
      expect((await linked(gc2)).status).toBe(403);
      expect((await linked(pm)).status).toBe(201);
    });

    it("Sales with a stored Tools level of Read read the feed, and are refused event writes and booking decisions", async () => {
      const req = await record({ start: await at(dayFrom(tz, 40), "10:00"), end: await at(dayFrom(tz, 40), "11:00") });
      const mine = await api(sales, "POST", "calendar/events", event({ title: "Before read" }));
      expect(mine.status).toBe(201);
      expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level: "read" })).status).toBe(201);
      try {
        expect((await feedOf(sales, dayFrom(tz, 0), dayFrom(tz, 10))).events).toBeDefined();
        expect((await api(sales, "GET", "bookings")).status).toBe(200);
        expect((await api(sales, "POST", "calendar/events", event())).status).toBe(403);
        expect((await api(sales, "PATCH", `calendar/events/${mine.body.event.id}`, { revision: 1, title: "After read" })).status).toBe(403);
        const b = (await api(sales, "GET", "bookings")).body.bookings.find((x: { id: string }) => x.id === req.id);
        for (const [action, extra] of [["accept", {}], ["decline", { reason: "No" }], ["reschedule", { start: await at(dayFrom(tz, 41), "10:00"), end: await at(dayFrom(tz, 41), "11:00"), reason: "Busy" }], ["match", { projectId: plain.projectId }]] as const) {
          expect((await api(sales, "POST", `bookings/${req.id}/${action}`, { revision: b.revision, ...extra })).status, action).toBe(403);
        }
      } finally {
        expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level: "full" })).status).toBe(201);
      }
      expect((await api(sales, "POST", "calendar/events", event())).status).toBe(201);
    });
  });

  describe("what the screen needs from the feed (T1)", () => {
    const can = (m: Member) => api(m, "GET", "bookings").then((r) => r.body.can);
    it("today, timeZone, and a default range of this week, Sunday to Saturday, in the company's zone", async () => {
      const r = await api(w.ownerA, "GET", "calendar");
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.timeZone).toBe(tz);
      expect(r.body.today).toBe(dayFrom(tz, 0));
      const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
      expect(dow(r.body.from)).toBe(0);
      expect(dow(r.body.to)).toBe(6);
      expect(r.body.from <= r.body.today && r.body.today <= r.body.to).toBe(true);
      expect((new Date(`${r.body.to}T00:00:00Z`).getTime() - new Date(`${r.body.from}T00:00:00Z`).getTime()) / DAY_MS).toBe(6);
    });

    it("hasAny is false on an empty company and true with one event outside the range", async () => {
      expect((await api(w.ownerB, "GET", "calendar")).body.hasAny).toBe(false);
      const far = dayFrom(tz, 200);
      expect((await api(w.ownerB, "POST", "calendar/events", event({ startsOn: far }))).status).toBe(201);
      const r = await api(w.ownerB, "GET", "calendar");
      expect(r.body.hasAny).toBe(true);
      expect(r.body.events).toEqual([]);
    });

    it("hasAny ignores a cancelled appointment and a declined booking request: those leave the company at first use", async () => {
      const far = dayFrom(tz, 201);
      const made = await api(w.ownerB, "POST", "calendar/events", event({ startsOn: far }));
      expect(made.status).toBe(201);
      expect((await api(w.ownerB, "GET", "calendar")).body.hasAny).toBe(true);
      // Every event the company holds is cancelled: nothing live is left.
      const live = await w.pool.query<{ id: string; revision: number }>("select id, revision from calendar_event where company_id = $1 and state <> 'cancelled'", [w.companyB]);
      for (const e of live.rows) expect((await api(w.ownerB, "PATCH", `calendar/events/${e.id}`, { revision: e.revision, state: "cancelled", cancelReason: "Synthetic" })).status).toBe(200);
      expect((await api(w.ownerB, "GET", "calendar")).body.hasAny).toBe(false);
      // A pending request counts; once declined it does not.
      const b = await withTenant(w.requests, { companyId: w.companyB, userId: w.ownerB.userId }, (c) =>
        recordBookingRequest(c, w.companyB, { eventType: "inspection", requestedStart: new Date(Date.now() + 400 * DAY_MS).toISOString(), requestedEnd: new Date(Date.now() + 400 * DAY_MS + 3_600_000).toISOString(), addressLine: "7 Synthetic Rd", notes: "Synthetic request." }),
      );
      expect((await api(w.ownerB, "GET", "calendar")).body.hasAny).toBe(true);
      expect((await api(w.ownerB, "POST", `bookings/${b.id}/decline`, { revision: 1, reason: "Synthetic no" })).status).toBe(200);
      expect((await api(w.ownerB, "GET", "calendar")).body.hasAny).toBe(false);
    });

    it("can follows the role, on the feed and on the booking list", async () => {
      const all = { write: true, office: true, decide: true, settings: true };
      const staff = { write: true, office: true, decide: true, settings: false };
      const field = { write: true, office: false, decide: false, settings: false };
      const none = { write: false, office: false, decide: false, settings: false };
      for (const [m, want] of [[w.ownerA, all], [admin, all], [pm, staff], [sales, staff], [gc, field]] as const) {
        expect((await api(m, "GET", "calendar")).body.can, m.email).toEqual(want);
        expect(await can(m), m.email).toEqual(want);
      }
      expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level: "read" })).status).toBe(201);
      try {
        expect((await api(sales, "GET", "calendar")).body.can).toEqual(none);
        expect(await can(sales)).toEqual(none);
      } finally {
        expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level: "full" })).status).toBe(201);
      }
    });

    it("canEdit: the General contractor may change a closeout event, not an office one; the Project manager may change both", async () => {
      const day = dayFrom(tz, 8);
      const closeout = await api(gc, "POST", "calendar/events", event({ kind: "closeout", title: "Closeout walk T1", startsOn: day }));
      const office = await api(pm, "POST", "calendar/events", event({ kind: "office", title: "Office T1", startsOn: day }));
      expect([closeout.status, office.status]).toEqual([201, 201]);
      expect(closeout.body.event.canEdit).toBe(true);
      const editable = async (m: Member, id: string) => (await feedOf(m, day, day)).events.find((e) => e.id === id)?.canEdit;
      expect(await editable(gc, closeout.body.event.id)).toBe(true);
      expect(await editable(gc, office.body.event.id)).toBe(false);
      expect(await editable(pm, office.body.event.id)).toBe(true);
      // A job he may not write on closes the event to him, as the PATCH route does.
      const linked = await api(w.ownerA, "POST", "calendar/events", event({ kind: "closeout", title: "Linked T1", startsOn: day, projectId: plain.projectId }));
      expect(linked.status).toBe(201);
      const gcCan = await editable(gc, linked.body.event.id);
      const patch = await api(gc, "PATCH", `calendar/events/${linked.body.event.id}`, { revision: 1, title: "Try" });
      expect(gcCan).toBe(patch.status === 200);
    });
  });

  describe("the schedule and the chips", () => {
    it("a Calendar install leaves schedule_entry untouched, and both installs show in the feed with their sources", async () => {
      const day = dayFrom(tz, 8);
      const sched = await w.request(w.ownerA, "POST", `/api/projects/${plain.projectId}/schedule-entries`, {
        idempotencyKey: key("sched"), kind: "install", expectedHeadEntryId: null, startsOn: day, endsOn: day, status: "tentative",
      });
      expect(sched.status, JSON.stringify(sched.body)).toBe(201);
      const before = (await w.pool.query("select md5(string_agg(t::text, '|' order by id)) as m, count(*) as n from schedule_entry t")).rows[0];
      const mine = await api(pm, "POST", "calendar/events", event({ projectId: plain.projectId, kind: "install", title: "Calendar install", startsOn: day, endsOn: day }));
      expect(mine.status, JSON.stringify(mine.body)).toBe(201);
      expect((await w.pool.query("select md5(string_agg(t::text, '|' order by id)) as m, count(*) as n from schedule_entry t")).rows[0]).toEqual(before);
      const f = await feedOf(gc, day, day);
      const installs = f.events.filter((e) => e.projectId === plain.projectId && e.kind === "install");
      expect(installs.map((e) => e.source).sort()).toEqual(["calendar", "schedule"]);
      expect(installs.find((e) => e.source === "schedule")).toMatchObject({ readOnly: true, state: "tentative", crewOverlap: false, id: sched.body.entry.id });
      expect(installs.find((e) => e.source === "calendar")!.id).toBe(mine.body.event.id);
    });

    it("crewOverlap marks two confirmed installs of one crew on overlapping days (a warning, never a block)", async () => {
      const d1 = dayFrom(tz, 14);
      const d2 = dayFrom(tz, 15);
      const d3 = dayFrom(tz, 16);
      const a = (await newProject(w, w.ownerA, "23 Overlap Ave")).projectId;
      const b = (await newProject(w, w.ownerA, "24 Overlap Ave")).projectId;
      const c = (await newProject(w, w.ownerA, "25 Overlap Ave")).projectId;
      const put = (p: string, startsOn: string, endsOn: string, over: Record<string, unknown> = {}) =>
        w.request(w.ownerA, "POST", `/api/projects/${p}/schedule-entries`, { idempotencyKey: key("sched"), kind: "install", expectedHeadEntryId: null, startsOn, endsOn, status: "confirmed", confirmationNote: "Confirmed by phone", crewMemberId: crewId, ...over });
      for (const [p, s, e] of [[a, d1, d2], [b, d2, d3]] as const) expect((await put(p, s, e)).status).toBe(201);
      expect((await put(c, dayFrom(tz, 30), dayFrom(tz, 31))).status).toBe(201);
      const f = await feedOf(pm, d1, dayFrom(tz, 31));
      const flag = (p: string) => f.events.find((e) => e.source === "schedule" && e.projectId === p)!.crewOverlap;
      expect([flag(a), flag(b), flag(c)]).toEqual([true, true, false]);
      // Another crew's install on the same days is no overlap, and a tentative one is not counted.
      const other = (await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Other Crew", trades: [] })).body.crewMember.id;
      const d = (await newProject(w, w.ownerA, "26 Overlap Ave")).projectId;
      expect((await put(d, d1, d2, { crewMemberId: other })).status).toBe(201);
      const e = (await newProject(w, w.ownerA, "27 Overlap Ave")).projectId;
      expect((await put(e, d1, d2, { status: "tentative", confirmationNote: undefined })).status).toBe(201);
      const g = await feedOf(pm, d1, d3);
      expect(g.events.find((x) => x.source === "schedule" && x.projectId === d)!.crewOverlap).toBe(false);
      expect(g.events.find((x) => x.source === "schedule" && x.projectId === a)!.crewOverlap).toBe(true);
    });

    it("the chips sit on the clocks' own days, hold no amount, and put an unknown clock in undated; a voided agreement and a deleted job give none", async () => {
      // p2's agreement is voided, p3's job is deleted, both as the database's owner does it (these states do not follow an execution through the API).
      const client = await w.pool.connect();
      try {
        await client.query("begin");
        await client.query("set local session_replication_role = replica");
        // This world is private: the executed-fields check is dropped so an executed agreement can be marked voided, the state a clock must not outlive.
        await client.query("alter table agreement drop constraint executed_fields");
        await client.query("update agreement set state = 'voided', voided_by = $2, voided_at = now(), void_reason = 'Synthetic void' where id = $1", [p2.agreementId, w.ownerA.userId]);
        await client.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [p3.projectId, w.ownerA.userId]);
        await client.query("commit");
      } finally {
        await client.query("rollback").catch(() => undefined);
        client.release();
      }
      // A schedule entry and an event on the deleted job leave the feed too.
      const rows = (await w.pool.query<{ kind: string; day: string | null; reason: string | null }>(
        `select k.kind::text as kind, to_char(coalesce(k.due_local_day, (k.due_at at time zone a.time_zone)::date), 'YYYY-MM-DD') as day, k.unknown_reason as reason
           from deadline_clock k join agreement a on a.id = k.agreement_id where a.id = $1 order by k.kind::text`,
        [p1.agreementId],
      )).rows;
      expect(rows.map((r) => r.kind)).toEqual(["ftc", "hold", "sd_signing"]);
      // The voided and deleted jobs do have clocks stored: only the feed leaves them out.
      for (const gone of [p2, p3]) expect(Number((await w.pool.query("select count(*) as n from deadline_clock where agreement_id = $1", [gone.agreementId])).rows[0].n)).toBe(3);
      const from = dayFrom(tz, -1);
      const to = dayFrom(tz, 60);
      const n1 = await num(p1.projectId);
      for (const m of [w.ownerA, pm, sales, gc]) {
        const f = await feedOf(m, from, to);
        const mine = f.chips.filter((c) => c.jobNumber === n1);
        const expected = rows.filter((r) => r.day !== null && r.day >= from && r.day <= to);
        expect(mine.map((c) => [c.kind, c.day]).sort(), m.email).toEqual(expected.map((r) => [r.kind, r.day]).sort());
        expect(mine.length).toBeGreaterThanOrEqual(2);
        expect(mine.find((c) => c.kind === "sd_signing")).toMatchObject({ category: "legal", projectId: p1.projectId });
        expect(f.undated.filter((u) => u.jobNumber === n1).map((u) => [u.kind, u.unknownReason]).sort()).toEqual(rows.filter((r) => r.day === null).map((r) => [r.kind, r.reason]).sort());
        // Only the clocks of the job that is still live and whose agreement stands.
        for (const gone of [p2, p3]) {
          const n = await num(gone.projectId);
          expect([...f.chips, ...f.undated].filter((c) => c.jobNumber === n), `${m.email} ${n}`).toEqual([]);
        }
        // A chip is a label, a day, the job number and the source id: no amount, for any role.
        const keys = [...keysOf(f)];
        expect(keys.filter((k) => /amount|cents|price|total|paid|deposit|rate|cost|refund/i.test(k)), m.email).toEqual([]);
        expect(JSON.stringify(f)).not.toMatch(/[0-9]{4,}\.00|\$[0-9]/);
      }
      // An unknown clock is never put on a day: the hold has no stored local day, only an instant, and its unknown reason stays text.
      const unknownCount = rows.filter((r) => r.day === null).length;
      const f = await feedOf(w.ownerA, from, to);
      expect(f.undated.filter((u) => u.jobNumber === n1)).toHaveLength(unknownCount);
      // Out of range days are not on the page.
      const narrow = await feedOf(w.ownerA, dayFrom(tz, 200), dayFrom(tz, 201));
      expect(narrow.chips.filter((c) => c.jobNumber === n1)).toEqual([]);
    });

    it("an event and a schedule entry on a deleted job leave the feed", async () => {
      const day = dayFrom(tz, 21);
      const doomed = (await newProject(w, w.ownerA, "28 Doomed Ave")).projectId;
      const ev = await api(pm, "POST", "calendar/events", event({ projectId: doomed, startsOn: day, endsOn: day }));
      expect(ev.status).toBe(201);
      const sched = await w.request(w.ownerA, "POST", `/api/projects/${doomed}/schedule-entries`, { idempotencyKey: key("sched"), kind: "delivery", expectedHeadEntryId: null, startsOn: day, endsOn: day, status: "tentative" });
      expect(sched.status).toBe(201);
      expect((await feedOf(pm, day, day)).events.filter((e) => e.projectId === doomed)).toHaveLength(2);
      const rev = (await w.pool.query("select revision from project where id = $1", [doomed])).rows[0].revision;
      expect((await w.request(w.ownerA, "POST", `/api/projects/${doomed}/retire`, { reason: "no_response", revision: rev })).status).toBe(200);
      expect((await w.request(w.ownerA, "POST", `/api/index/jobs/${doomed}/delete`, { idempotencyKey: key("del") })).status).toBe(201);
      for (const m of [w.ownerA, pm, gc]) expect((await feedOf(m, day, day)).events.filter((e) => e.projectId === doomed), m.email).toEqual([]);
      expect((await api(pm, "POST", "calendar/events", event({ projectId: doomed }))).status).toBe(404);
    });
  });

  describe("booking requests", () => {
    it("lists the requests to every Tools reader; the notices reach the people who decide, and nobody else", async () => {
      const start = await at(dayFrom(tz, 50), "10:00");
      const end = await at(dayFrom(tz, 50), "11:00");
      const k = key("book");
      const counts = new Map<string, number>();
      for (const m of [w.ownerA, admin, pm, sales]) counts.set(m.email, (await bell(m, "booking_request")).length);
      const r = await record({ start, end, idempotencyKey: k });
      expect(r.replayed).toBe(false);
      expect((await record({ start, end, idempotencyKey: k })).replayed).toBe(true);
      expect(Number((await w.pool.query("select count(*) as n from booking_request where idempotency_key = $1", [k])).rows[0].n)).toBe(1);
      for (const m of [w.ownerA, admin, pm, sales]) expect((await bell(m, "booking_request")).length, m.email).toBe(counts.get(m.email)! + 1);
      for (const m of [gc, gc2, w.crewA]) expect(await bell(m, "booking_request"), m.email).toEqual([]);
      for (const m of [w.ownerA, pm, sales, gc]) {
        const list = await api(m, "GET", "bookings");
        expect(list.status).toBe(200);
        expect(list.body.bookings.find((b: { id: string }) => b.id === r.id)).toMatchObject({ state: "pending", eventType: "inspection", revision: 1, projectId: null });
      }
      // No amount in a booking row.
      expect([...keysOf((await api(pm, "GET", "bookings")).body)].filter((x) => /amount|cents|price|total|paid|cost/i.test(x))).toEqual([]);
    });

    it("the General contractor is refused every booking decision", async () => {
      const r = await record({ start: await at(dayFrom(tz, 51), "10:00"), end: await at(dayFrom(tz, 51), "11:00") });
      for (const [action, extra] of [["accept", {}], ["decline", { reason: "No" }], ["reschedule", { start: await at(dayFrom(tz, 52), "10:00"), end: await at(dayFrom(tz, 52), "11:00"), reason: "Busy" }], ["match", { projectId: plain.projectId }]] as const) {
        const res = await api(gc, "POST", `bookings/${r.id}/${action}`, { revision: 1, ...extra });
        expect([res.status, res.body.error], action).toEqual([403, "forbidden"]);
      }
      expect((await api(w.crewA, "POST", `bookings/${r.id}/accept`, { revision: 1 })).status).toBe(403);
      expect((await w.pool.query("select state, revision from booking_request where id = $1", [r.id])).rows[0]).toEqual({ state: "pending", revision: 1 });
    });

    it("accepts, with the revision conflict, the visit in the feed (once), the other holders told and the decider not", async () => {
      const day = "2027-06-16"; // a Wednesday, inside the default business hours
      const r = await record({ start: await at(day, "10:00"), end: await at(day, "11:00"), addressLine: "2 Example Test Rd" });
      const before = (await bell(w.ownerA, "booking_decided")).length;
      expect((await api(pm, "POST", `bookings/${r.id}/accept`, { revision: 7 })).body.error).toBe("stale_revision");
      expect((await api(pm, "POST", `bookings/${r.id}/accept`, {})).status).toBe(400);
      const ok = await api(pm, "POST", `bookings/${r.id}/accept`, { revision: 1 });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.booking).toMatchObject({ state: "accepted", revision: 2, outsideAvailability: false });
      expect((await api(pm, "POST", `bookings/${r.id}/accept`, { revision: 2 })).body.error).toBe("not_pending");
      expect((await api(pm, "POST", `bookings/${r.id}/decline`, { revision: 2, reason: "Late" })).status).toBe(409);
      const f = await feedOf(pm, day, day);
      const shown = f.events.filter((e) => e.source === "booking" && e.id === r.id);
      expect(shown).toHaveLength(1);
      expect(shown[0]).toMatchObject({ kind: "inspection", state: "confirmed", startTime: "10:00", endTime: "11:00", startsOn: day, addressLine: "2 Example Test Rd", readOnly: true });
      // The booking is the only event with its id: no visit (an appointment row) was made from it, so it is never shown twice.
      expect(f.events.filter((e) => e.id === r.id).map((e) => e.source)).toEqual(["booking"]);
      expect(f.events.filter((e) => e.source === "visit" && e.id === r.id)).toEqual([]);
      expect(Number((await w.pool.query("select count(*) as n from appointment where project_id is not null")).rows[0].n)).toBe(0);
      expect((await bell(w.ownerA, "booking_decided")).length).toBe(before + 1);
      expect(await bell(pm, "booking_decided")).toEqual([]);
      expect((await bell(sales, "booking_decided")).length).toBeGreaterThanOrEqual(1);
      expect(await bell(gc, "booking_decided")).toEqual([]);
      expect((await bell(w.ownerA, "booking_decided"))[0]!.text).toMatch(/accepted/i);
    });

    it("declines only with a reason, and keeps it", async () => {
      const r = await record({ start: await at(dayFrom(tz, 54), "10:00"), end: await at(dayFrom(tz, 54), "11:00") });
      expect((await api(sales, "POST", `bookings/${r.id}/decline`, { revision: 1 })).status).toBe(400);
      expect((await api(sales, "POST", `bookings/${r.id}/decline`, { revision: 1, reason: "   " })).status).toBe(400);
      const ok = await api(sales, "POST", `bookings/${r.id}/decline`, { revision: 1, reason: "Outside our area" });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.booking).toMatchObject({ state: "declined", declineReason: "Outside our area" });
      // A declined request is matched to a job only after Acknowledge; an accepted one still may be (and a pending one, tested below).
      const matchDeclined = await api(pm, "POST", `bookings/${r.id}/match`, { revision: ok.body.booking.revision, projectId: plain.projectId });
      expect([matchDeclined.status, matchDeclined.body.error]).toEqual([409, "acknowledge_required"]);
      expect(matchDeclined.body.warnings[0]).toMatchObject({ key: "booking.match_declined", acknowledged: null });
      expect((await w.pool.query("select project_id from booking_request where id = $1", [r.id])).rows[0].project_id).toBeNull();
      expect((await w.pool.query("select 1 from warning_ack where subject_id = $1", [r.id])).rowCount).toBe(0);
      const matchAcked = await api(pm, "POST", `bookings/${r.id}/match`, { revision: ok.body.booking.revision, projectId: plain.projectId, acknowledge: [matchDeclined.body.warnings[0].fingerprint] });
      expect(matchAcked.status, JSON.stringify(matchAcked.body)).toBe(200);
      expect((await w.pool.query("select project_id from booking_request where id = $1", [r.id])).rows[0].project_id).toBe(plain.projectId);
      expect((await w.pool.query("select warning_key, project_id from warning_ack where subject_id = $1", [r.id])).rows).toEqual([{ warning_key: "booking.match_declined", project_id: plain.projectId }]);
      const hist = await w.request(w.ownerA, "GET", `/api/projects/${plain.projectId}/history`);
      expect(hist.body.history.some((h: { record: string }) => h.record.startsWith("Warning acknowledged"))).toBe(true);
      expect((await bell(w.ownerA, "booking_decided"))[0]!.text).toMatch(/declined/i);
      const day = dayFrom(tz, 54);
      expect((await feedOf(pm, day, day)).events.filter((e) => e.source === "booking" && e.id === r.id)).toEqual([]);
    });

    it("reschedules with a reason, keeps the earlier time and the pending state, and matches a job the caller may read", async () => {
      const day = dayFrom(tz, 55);
      const r = await record({ start: await at(day, "10:00"), end: await at(day, "11:00") });
      const first = await at(day, "10:00");
      const newStart = await at(dayFrom(tz, 56), "13:00");
      const newEnd = await at(dayFrom(tz, 56), "14:00");
      expect((await api(pm, "POST", `bookings/${r.id}/reschedule`, { revision: 1, start: newStart, end: newEnd })).status).toBe(400);
      expect((await api(pm, "POST", `bookings/${r.id}/reschedule`, { revision: 1, start: newEnd, end: newStart, reason: "Backwards" })).status).toBe(400);
      expect((await api(pm, "POST", `bookings/${r.id}/reschedule`, { revision: 1, start: "tomorrow", end: newEnd, reason: "Bad time" })).status).toBe(400);
      const moved = await api(pm, "POST", `bookings/${r.id}/reschedule`, { revision: 1, start: newStart, end: newEnd, reason: "Customer asked for the afternoon" });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      expect(moved.body.booking).toMatchObject({ state: "pending", requestedStart: expect.stringContaining(newStart.slice(0, 16)), earlierStart: expect.stringContaining(first.slice(0, 16)), rescheduleReason: "Customer asked for the afternoon", revision: 2 });
      // A second move keeps the first requested time.
      const again = await api(pm, "POST", `bookings/${r.id}/reschedule`, { revision: 2, start: await at(dayFrom(tz, 57), "13:00"), end: await at(dayFrom(tz, 57), "14:00"), reason: "Rain" });
      expect(again.body.booking.earlierStart).toContain(first.slice(0, 16));
      expect((await api(pm, "POST", `bookings/${r.id}/match`, { revision: 3, projectId: (await newProject(w, w.ownerB, "98 Elsewhere Rd")).projectId })).status).toBe(404);
      expect((await api(pm, "POST", `bookings/${r.id}/match`, { revision: 3 })).status).toBe(400);
      expect((await api(pm, "POST", `bookings/${r.id}/match`, { revision: 2, projectId: plain.projectId })).body.error).toBe("stale_revision");
      const matched = await api(pm, "POST", `bookings/${r.id}/match`, { revision: 3, projectId: plain.projectId });
      expect(matched.status, JSON.stringify(matched.body)).toBe(200);
      expect(matched.body.booking).toMatchObject({ projectId: plain.projectId, jobNumber: await num(plain.projectId), state: "pending" });
      const acc = await api(sales, "POST", `bookings/${r.id}/accept`, { revision: 4 });
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);
      const shown = (await feedOf(pm, dayFrom(tz, 57), dayFrom(tz, 57))).events.find((e) => e.source === "booking" && e.id === r.id)!;
      expect(shown).toMatchObject({ projectId: plain.projectId, jobNumber: await num(plain.projectId) });
    });

    it("an accept or reschedule outside the availability is allowed and says so", async () => {
      // Nothing stored: the company's business hours (Monday to Friday 08:00 to 17:00 by default) apply. 2027-06-06 is a Sunday, 2027-06-07 a Monday.
      const sunday = await record({ start: await at("2027-06-06", "10:00"), end: await at("2027-06-06", "11:00") });
      const listed = (await api(pm, "GET", "bookings")).body.bookings.find((b: { id: string }) => b.id === sunday.id);
      expect(listed).toMatchObject({ outsideAvailability: true, availabilityReasons: ["window"] });
      const acc = await api(pm, "POST", `bookings/${sunday.id}/accept`, { revision: 1 });
      expect(acc.status).toBe(200);
      expect(acc.body.booking).toMatchObject({ state: "accepted", outsideAvailability: true });
      const monday = await record({ start: await at("2027-06-07", "10:00"), end: await at("2027-06-07", "11:00") });
      expect((await api(pm, "GET", "bookings")).body.bookings.find((b: { id: string }) => b.id === monday.id).outsideAvailability).toBe(false);
      const late = await api(pm, "POST", `bookings/${monday.id}/reschedule`, { revision: 1, start: await at("2027-06-07", "16:30"), end: await at("2027-06-07", "17:30"), reason: "Late slot" });
      expect(late.status).toBe(200);
      expect(late.body.booking).toMatchObject({ state: "pending", outsideAvailability: true });
      // The stored availability: only the Owner or an Admin writes it.
      expect((await api(pm, "PUT", "booking-availability", { revision: 0, dailyCap: 1 })).status).toBe(403);
      expect((await api(sales, "PUT", "booking-availability", { revision: 0, dailyCap: 1 })).status).toBe(403);
      expect((await api(gc, "PUT", "booking-availability", { revision: 0, dailyCap: 1 })).status).toBe(403);
      expect((await api(admin, "PUT", "booking-availability", { revision: 0, weekly: [null, null, null, null, null, null] })).status).toBe(400);
      const set = await api(admin, "PUT", "booking-availability", { revision: 0, dailyCap: 1, allowEstimateReview: false });
      expect(set.status, JSON.stringify(set.body)).toBe(200);
      expect(set.body).toMatchObject({ dailyCap: 1, allowEstimateReview: false, weekly: null, noticeHours: null, revision: 1 });
      expect((await api(admin, "PUT", "booking-availability", { revision: 0, dailyCap: 2 })).body.error).toBe("stale_revision");
      expect((await api(pm, "GET", "booking-availability")).body).toMatchObject({ dailyCap: 1, revision: 1 });
      // The first accept on a Monday is inside; the second the same day passes the cap.
      const second = await record({ start: await at("2027-06-07", "13:00"), end: await at("2027-06-07", "14:00") });
      expect((await api(pm, "POST", `bookings/${monday.id}/reschedule`, { revision: 2, start: await at("2027-06-07", "09:00"), end: await at("2027-06-07", "10:00"), reason: "Morning" })).status).toBe(200);
      const first = await api(pm, "POST", `bookings/${monday.id}/accept`, { revision: 3 });
      expect(first.body.booking.outsideAvailability).toBe(false);
      const over = await api(pm, "POST", `bookings/${second.id}/accept`, { revision: 1 });
      expect(over.body.booking).toMatchObject({ outsideAvailability: true, availabilityReasons: ["daily_cap"] });
      const review = await record({ eventType: "estimate_review", start: await at("2027-06-08", "10:00"), end: await at("2027-06-08", "11:00") });
      expect((await api(pm, "POST", `bookings/${review.id}/accept`, { revision: 1 })).body.booking).toMatchObject({ outsideAvailability: true, availabilityReasons: ["event_type"] });
      const weekly = [null, ...Array.from({ length: 5 }, () => ({ open: "09:00", close: "12:00" })), null];
      expect((await api(w.ownerA, "PUT", "booking-availability", { revision: 1, weekly, noticeHours: 24 })).status).toBe(200);
      const tue = await record({ start: await at("2027-06-08", "13:00"), end: await at("2027-06-08", "14:00") });
      expect((await api(pm, "GET", "bookings")).body.bookings.find((b: { id: string }) => b.id === tue.id)).toMatchObject({ outsideAvailability: true, availabilityReasons: ["window", "daily_cap"] });
    });
  });

  describe("what a member without the Pipeline sees, and who reads a booking's own words", () => {
    it("Sales with a stored Pipeline of None get no job rows, chips or job fields from the feed or the booking list", async () => {
      const day = dayFrom(tz, 18);
      const job = (await newProject(w, w.ownerA, "30 Hidden Ave")).projectId;
      expect((await w.request(w.ownerA, "POST", `/api/projects/${job}/schedule-entries`, { idempotencyKey: key("sched"), kind: "install", expectedHeadEntryId: null, startsOn: day, endsOn: day, status: "tentative" })).status).toBe(201);
      const ev = await api(pm, "POST", "calendar/events", event({ projectId: job, title: "Linked event", startsOn: day, endsOn: day }));
      expect(ev.status, JSON.stringify(ev.body)).toBe(201);
      const r = await record({ start: await at(day, "10:00"), end: await at(day, "11:00"), addressLine: "3 Example Test Rd", notes: "Synthetic gate note." });
      const acc = await api(pm, "POST", `bookings/${r.id}/accept`, { revision: 1, projectId: job });
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);
      const from = dayFrom(tz, -1);
      const to = dayFrom(tz, 60);
      const n = await num(job);
      // With the Pipeline as Sales has it, the job rows and chips are there.
      const before = await feedOf(sales, from, to);
      expect(before.events.filter((e) => e.projectId === job).map((e) => e.source).sort()).toEqual(["booking", "calendar", "schedule"]);
      expect(before.chips.length).toBeGreaterThan(0);
      expect((await api(sales, "GET", "bookings")).body.bookings.find((b: { id: string }) => b.id === r.id)).toMatchObject({ projectId: job, jobNumber: n });

      expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "pipeline", level: "none" })).status).toBe(201);
      try {
        const f = await feedOf(sales, from, to);
        expect(f.chips).toEqual([]);
        expect(f.undated).toEqual([]);
        expect(f.events.filter((e) => e.source === "schedule" || e.source === "visit")).toEqual([]);
        for (const e of f.events) expect([e.id, e.projectId ?? null, e.jobNumber ?? null], `${e.source} ${e.id}`).toEqual([e.id, null, null]);
        // The events themselves stay, without the job.
        expect(f.events.find((e) => e.source === "calendar" && e.id === ev.body.event.id)).toMatchObject({ title: "Linked event", projectId: null, jobNumber: null });
        expect(f.events.find((e) => e.source === "booking" && e.id === r.id)).toMatchObject({ state: "confirmed", projectId: null, jobNumber: null });
        expect(JSON.stringify(f)).not.toContain(job);
        const list = await api(sales, "GET", "bookings");
        expect(list.status).toBe(200);
        expect(list.body.bookings.length).toBeGreaterThan(0);
        for (const b of list.body.bookings) expect([b.projectId, b.jobNumber], b.id).toEqual([null, null]);
        expect(JSON.stringify(list.body)).not.toContain(job);
        // The Project manager still sees the job.
        expect((await feedOf(pm, day, day)).events.filter((e) => e.projectId === job)).toHaveLength(3);
      } finally {
        expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "pipeline", level: "full" })).status).toBe(201);
      }
      // An accepted request may still be matched (pending or accepted, not declined).
      const again = await api(pm, "POST", `bookings/${r.id}/match`, { revision: acc.body.booking.revision, projectId: job });
      expect(again.status, JSON.stringify(again.body)).toBe(200);
    });

    it("the General contractor does not read a booking's address or note, in the list or the feed; the people who decide do", async () => {
      const day = dayFrom(tz, 19);
      const r = await record({ start: await at(day, "10:00"), end: await at(day, "11:00"), addressLine: "4 Example Test Rd", notes: "Synthetic requester note." });
      const own = (m: Member) => api(m, "GET", "bookings").then((x) => x.body.bookings.find((b: { id: string }) => b.id === r.id));
      for (const m of [pm, sales, w.ownerA, admin]) expect(await own(m), m.email).toMatchObject({ addressLine: "4 Example Test Rd", notes: "Synthetic requester note." });
      expect(await own(gc)).toMatchObject({ addressLine: null, notes: null, state: "pending" });
      expect((await api(pm, "POST", `bookings/${r.id}/accept`, { revision: 1 })).status).toBe(200);
      for (const m of [pm, sales, w.ownerA]) expect((await feedOf(m, day, day)).events.find((e) => e.source === "booking" && e.id === r.id), m.email).toMatchObject({ addressLine: "4 Example Test Rd", notes: "Synthetic requester note." });
      const seen = (await feedOf(gc, day, day)).events.find((e) => e.source === "booking" && e.id === r.id)!;
      expect(seen).toMatchObject({ addressLine: null, notes: null, state: "confirmed" });
      expect(JSON.stringify(await feedOf(gc, day, day))).not.toMatch(/Example Test Rd|Synthetic requester note/);
    });

    it("Sales with a stored Tools level of None get no booking bell, and the people who may still do", async () => {
      expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level: "none" })).status).toBe(201);
      try {
        const day = dayFrom(tz, 20);
        const r = await record({ start: await at(day, "10:00"), end: await at(day, "11:00") });
        const rows = async (m: Member, kind: string) => Number((await w.pool.query("select count(*) as n from notification where membership_id = $1 and kind = $2 and subject_id = $3", [m.membershipId, kind, r.id])).rows[0].n);
        expect([await rows(sales, "booking_request"), await rows(pm, "booking_request"), await rows(w.ownerA, "booking_request")]).toEqual([0, 1, 1]);
        expect((await api(pm, "POST", `bookings/${r.id}/decline`, { revision: 1, reason: "Synthetic no" })).status).toBe(200);
        expect([await rows(sales, "booking_decided"), await rows(w.ownerA, "booking_decided")]).toEqual([0, 1]);
      } finally {
        expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level: "full" })).status).toBe(201);
      }
    });

    it("a hold chip sits on the local day of its stored instant in the agreement's own zone, not on the UTC day", async () => {
      const p4 = await executedAt(w, "13000.00");
      const zone = (await w.pool.query<{ time_zone: string }>("select time_zone from agreement where id = $1", [p4.agreementId])).rows[0]!.time_zone;
      // 23:30 local the evening before a UTC midnight: 04:30Z in the Chicago summer (UTC-5). The CLK-6 mail grace is unset, so the hold is unknown until it is made known here
      // as the database's owner does it (the guard that writes a clock is not the thing under test).
      const instant = "2027-07-01T04:30:00Z";
      const local = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
      expect(local).not.toBe(instant.slice(0, 10));
      const client = await w.pool.connect();
      try {
        await client.query("begin");
        await client.query("set local session_replication_role = replica");
        const done = await client.query("update deadline_clock set due_at = $2, unknown_reason = null where agreement_id = $1 and kind = 'hold'", [p4.agreementId, instant]);
        expect(done.rowCount).toBe(1);
        await client.query("commit");
      } finally {
        await client.query("rollback").catch(() => undefined);
        client.release();
      }
      const n = await num(p4.projectId);
      const chip = (f: Awaited<ReturnType<typeof feedOf>>) => f.chips.find((c) => c.jobNumber === n && c.kind === "hold");
      expect(chip(await feedOf(pm, local, local))).toMatchObject({ kind: "hold", category: "legal", day: local, projectId: p4.projectId });
      expect(chip(await feedOf(pm, instant.slice(0, 10), instant.slice(0, 10)))).toBeUndefined();
      expect((await feedOf(pm, local, local)).undated.filter((u) => u.jobNumber === n && u.kind === "hold")).toEqual([]);
    });
  });

  describe("the booking contact", () => {
    it("is refused with booking_contact_missing until it is set, then copied; only the Owner or an Admin writes it", async () => {
      for (const m of [pm, sales, w.ownerA]) {
        const r = await api(m, "GET", "booking-contact");
        expect([r.status, r.body.error, r.body.message], m.email).toEqual([409, "booking_contact_missing", "No booking contact is set. The Owner or an Admin sets it in Settings."]);
      }
      for (const m of [gc, w.crewA]) expect((await api(m, "GET", "booking-contact")).status, m.email).toBe(403);
      for (const m of [pm, sales, gc, w.crewA]) expect((await api(m, "PUT", "booking-contact", { bookingEmail: "bookings@example.test" })).status, m.email).toBe(403);
      expect((await api(admin, "PUT", "booking-contact", {})).status).toBe(400);
      expect((await api(admin, "PUT", "booking-contact", { bookingEmail: "not an email" })).status).toBe(400);
      expect((await api(admin, "PUT", "booking-contact", { bookingPhone: "12" })).status).toBe(400);
      const set = await api(admin, "PUT", "booking-contact", { bookingEmail: "bookings@example.test", bookingPhone: "605-555-0100" });
      expect(set.status, JSON.stringify(set.body)).toBe(201);
      for (const m of [pm, sales, w.ownerA]) {
        const r = await api(m, "GET", "booking-contact");
        expect(r.status, m.email).toBe(200);
        expect(r.body).toEqual({ text: "bookings@example.test · 605-555-0100", email: "bookings@example.test", phone: "605-555-0100" });
      }
      expect((await api(gc, "GET", "booking-contact")).status).toBe(403);
      // One value can be cleared; clearing both makes it missing again. The history stays (append-only).
      await api(w.ownerA, "PUT", "booking-contact", { bookingEmail: null });
      expect((await api(pm, "GET", "booking-contact")).body).toEqual({ text: "605-555-0100", email: null, phone: "605-555-0100" });
      await api(w.ownerA, "PUT", "booking-contact", { bookingPhone: null });
      expect((await api(pm, "GET", "booking-contact")).body.error).toBe("booking_contact_missing");
      expect(Number((await w.pool.query("select count(*) as n from company_booking_value")).rows[0].n)).toBe(4);
      await expect(w.pool.query("update company_booking_value set value = 'x'")).rejects.toThrow(/append-only/);
    });
  });

  describe("the database holds the line", () => {
    it("a request cannot write the availability or the contact as a non-Owner/Admin, and tenancy keeps companies apart", async () => {
      const asPm = (fn: (c: import("pg").PoolClient) => Promise<unknown>) => withTenant(w.requests, { companyId: w.companyA, userId: pm.userId }, fn);
      await expect(asPm((c) => c.query("insert into company_booking_value (company_id, field, value) values (app_company_id(), 'booking_email', 'x@example.test')"))).rejects.toThrow();
      await expect(asPm((c) => c.query("update booking_availability set daily_cap = 9"))).rejects.toThrow(/only an active Owner\/Admin/);
      expect((await w.pool.query("select daily_cap from booking_availability")).rows[0].daily_cap).toBe(1);
      const owner = await withTenant(w.requests, { companyId: w.companyB, userId: w.ownerB.userId }, (c) => c.query("select count(*) as n from calendar_event where company_id <> app_company_id()"));
      expect(owner.rows[0].n).toBe("0");
    });

    it("job deleted for good: its calendar events go, and a booking request keeps its row and loses the match", async () => {
      const gone = (await newProject(w, w.ownerA, "29 Purge Ave")).projectId;
      const ev = await api(pm, "POST", "calendar/events", event({ projectId: gone }));
      expect(ev.status).toBe(201);
      const r = await record({ start: await at(dayFrom(tz, 58), "10:00"), end: await at(dayFrom(tz, 58), "11:00") });
      expect((await api(pm, "POST", `bookings/${r.id}/match`, { revision: 1, projectId: gone })).status).toBe(200);
      const rev = (await w.pool.query("select revision from project where id = $1", [gone])).rows[0].revision;
      expect((await w.request(w.ownerA, "POST", `/api/projects/${gone}/retire`, { reason: "no_response", revision: rev })).status).toBe(200);
      expect((await w.request(w.ownerA, "POST", `/api/index/jobs/${gone}/delete`, { idempotencyKey: key("del") })).status).toBe(201);
      const purged = await w.request(w.ownerA, "POST", `/api/index/jobs/${gone}/purge`, { idempotencyKey: key("purge"), jobNumber: await num(gone) });
      expect(purged.status, JSON.stringify(purged.body)).toBe(201);
      expect((await w.pool.query("select 1 from calendar_event where project_id = $1", [gone])).rowCount).toBe(0);
      expect((await w.pool.query("select project_id from booking_request where id = $1", [r.id])).rows[0].project_id).toBeNull();
    });
  });
});
