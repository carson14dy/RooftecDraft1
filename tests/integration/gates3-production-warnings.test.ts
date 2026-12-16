import { createHash, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, readyToExecute } from "./agreement-helpers";
import { hasDatabase, newProject, type Member, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld } from "./payment-sql-helpers";
import { today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// Gates 3, production (migration 368; docs/spec/acknowledge.md): a work day before execution, a second open proposal, an inactive crew member,
// a missing note or reason, "No permit needed" without a reason and a site review on a cancelled install entry warn and go through once
// acknowledged. The database guards repeat the rules and pass only when the press is on record. Every value is synthetic.

type Row = Record<string, unknown>;

describe.skipIf(!hasDatabase)("gates 3: production warnings", () => {
  let w: World;
  const hash = createHash("sha256").update("synthetic").digest("hex");
  const owner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  let streetNo = 700;
  const fresh = async () => (await newProject(w, w.ownerA, `${(streetNo += 1)} Warning Test Ave`)).projectId;
  const url = (pid: string, tail: string) => `/api/projects/${pid}/${tail}`;
  const keysOf = (body: { warnings: { key: string }[] }) => body.warnings.map((x) => x.key);
  const ackOf = (body: { warnings: { fingerprint: string }[] }) => body.warnings.map((x) => x.fingerprint);
  const acks = async (pid: string, k: string) => (await w.pool.query("select 1 from warning_ack where subject_id = $1 and warning_key = $2", [pid, k])).rowCount;
  const entries = async (pid: string) => (await w.pool.query("select count(*)::int as n from schedule_entry where project_id = $1", [pid])).rows[0].n as number;
  const head = async (pid: string, kind = "install") =>
    (await w.pool.query("select id from schedule_entry e where project_id = $1 and kind = $2 and not exists (select 1 from schedule_entry n where n.supersedes_id = e.id)", [pid, kind])).rows[0]?.id ?? null;
  const entry = async (pid: string, over: Record<string, unknown> = {}) =>
    w.request(w.ownerA, "POST", url(pid, "schedule-entries"), { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: await head(pid), startsOn: "2027-03-01", endsOn: "2027-03-02", status: "tentative", ...over });
  const crewMember = async (name: string, active = true) => {
    const id = (await owner((c) =>
      c.query<{ id: string }>("insert into crew_member (company_id, display_name, idempotency_key, request_sha256) values ($1, $2, $3, $4) returning id", [w.companyA, name, `g3-${randomUUID()}`, hash]),
    )).rows[0]!.id;
    if (!active) await owner((c) => c.query("update crew_member set active = false where id = $1", [id]));
    return id;
  };
  /** A raw insert as the Owner, with the database's own message. */
  const tryRaw = (table: string, row: Row) => {
    const r: Row = { company_id: w.companyA, idempotency_key: `g3-${randomUUID()}`, request_sha256: hash, ...row };
    const cols = Object.keys(r);
    return owner((c) => attemptWithMessage(c, `insert into ${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(r)));
  };
  const addRaw = (table: string, row: Row) => {
    const r: Row = { company_id: w.companyA, idempotency_key: `g3-${randomUUID()}`, request_sha256: hash, ...row };
    const cols = Object.keys(r);
    return owner(async (c) => (await c.query<{ id: string }>(`insert into ${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(r))).rows[0]!.id);
  };
  const press = (pid: string, subjectKey: string) =>
    owner((c) =>
      c.query(
        `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
         values (app_company_id(), $1, $2, 'project', $4::text, $3, 'synthetic', '{}'::jsonb, app_user_id())`,
        [pid, subjectKey, createHash("sha256").update(randomUUID()).digest("hex"), pid],
      ),
    );

  beforeAll(async () => {
    w = await paymentsWorld("g3prod");
  });
  afterAll(async () => w?.close());

  describe("schedule entries (routes)", () => {
    it("a confirmed date with no note warns, writes nothing, then stores 'No note given (warning acknowledged).'", async () => {
      const pid = await fresh();
      const k = key("entry");
      const r = await entry(pid, { idempotencyKey: k, status: "confirmed" });
      expect([r.status, r.body.error, keysOf(r.body)]).toEqual([409, "acknowledge_required", ["schedule.confirmation_note_missing"]]);
      expect(await entries(pid)).toBe(0);
      const ok = await entry(pid, { idempotencyKey: k, status: "confirmed", acknowledge: ackOf(r.body) });
      expect([ok.status, ok.body.entry.confirmationNote]).toEqual([201, "No note given (warning acknowledged)."]);
      expect(await acks(pid, "schedule.confirmation_note_missing")).toBe(1);
      const hist = await w.request(w.ownerA, "GET", url(pid, "history"));
      expect(hist.body.history.some((h: { record: string }) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    });

    it("a move or cancellation with no reason warns, then is kept with no reason and the press on record", async () => {
      const pid = await fresh();
      expect((await entry(pid)).status).toBe(201);
      const r = await entry(pid, { startsOn: "2027-03-08", endsOn: "2027-03-09" });
      expect([r.status, keysOf(r.body)]).toEqual([409, ["schedule.reason_missing"]]);
      expect(await entries(pid)).toBe(1);
      const ok = await entry(pid, { startsOn: "2027-03-08", endsOn: "2027-03-09", acknowledge: ackOf(r.body) });
      expect([ok.status, ok.body.entry.rescheduleReason]).toEqual([201, null]);
      const cancel = await entry(pid, { startsOn: "2027-03-08", endsOn: "2027-03-09", status: "cancelled" });
      expect([cancel.status, keysOf(cancel.body)]).toEqual([409, ["schedule.reason_missing"]]);
      // a malformed reason is still a 400
      expect((await entry(pid, { startsOn: "2027-03-10", endsOn: "2027-03-11", rescheduleReason: "never" })).status).toBe(400);
    });

    it("an inactive crew member warns '{name} is inactive.' and is then assigned", async () => {
      const pid = await fresh();
      const gone = await crewMember("Synthetic Crew Gone", false);
      const r = await entry(pid, { crewMemberId: gone });
      expect([r.status, keysOf(r.body), r.body.message]).toEqual([409, ["schedule.crew_inactive"], "Synthetic Crew Gone is inactive."]);
      expect(await entries(pid)).toBe(0);
      const ok = await entry(pid, { crewMemberId: gone, acknowledge: ackOf(r.body) });
      expect([ok.status, ok.body.entry.crewMemberId]).toEqual([201, gone]);
    });

    it("a site review of a cancelled install entry warns and is then recorded; a replaced entry stays a refusal", async () => {
      const pid = await fresh();
      const first = await entry(pid);
      const cancelled = await entry(pid, { status: "cancelled", rescheduleReason: "weather" });
      expect(cancelled.status).toBe(201);
      const review = (entryId: string, over: Record<string, unknown> = {}) =>
        w.request(w.ownerA, "POST", url(pid, "site-reviews"), { idempotencyKey: key("review"), scheduleEntryId: entryId, weatherOk: true, siteOk: true, ...over });
      const r = await review(cancelled.body.entry.id);
      expect([r.status, keysOf(r.body)]).toEqual([409, ["site_review.cancelled_entry"]]);
      expect((await w.pool.query("select count(*)::int as n from site_review where project_id = $1", [pid])).rows[0].n).toBe(0);
      const ok = await review(cancelled.body.entry.id, { acknowledge: ackOf(r.body) });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      const stale = await review(first.body.entry.id);
      expect([stale.status, stale.body.error]).toEqual([409, "schedule_moved"]);
    });
  });

  describe("permit (route)", () => {
    it('"No permit needed" with no reason warns, then stores "No reason given (warning acknowledged)."', async () => {
      const pid = await fresh();
      const write = (over: Record<string, unknown> = {}) =>
        w.request(w.ownerA, "POST", url(pid, "permits"), { idempotencyKey: "g3-permit-no-reason", expectedCurrentPermitId: null, permitRequired: "no", ...over });
      const r = await write();
      expect([r.status, r.body.error, keysOf(r.body)]).toEqual([409, "acknowledge_required", ["permit.no_permit_reason_missing"]]);
      expect((await w.pool.query("select count(*)::int as n from permit where project_id = $1", [pid])).rows[0].n).toBe(0);
      const ok = await write({ acknowledge: ackOf(r.body) });
      expect([ok.status, ok.body.permit.noPermitReason]).toEqual([201, "No reason given (warning acknowledged)."]);
      // the same request again, with the press, is a replay and not a new record
      const again = await write({ acknowledge: ackOf(r.body) });
      expect([again.status, again.body.permit.id]).toEqual([200, ok.body.permit.id]);
    });
  });

  describe("work days and work orders before the agreement is executed", () => {
    it("a work day before execution: the proposal and its acceptance each warn, the day is then written on the latest agreement; the database guard repeats the rule", async () => {
      const gc = await w.addMember(w.companyA, "general_contractor", "gc-g3@company-a.test");
      const r = await readyToExecute(w);
      const pid = r.projectId;
      expect((await w.request(w.ownerA, "POST", url(pid, "gc-assignment"), { membershipId: gc.membershipId })).status).toBe(201);
      const day = await today(w);
      const propose = (over: Record<string, unknown> = {}) => w.request(gc, "POST", url(pid, "work-day-proposals"), { idempotencyKey: "g3-propose-before-exec", day, ...over });
      const first = await propose();

      expect([first.status, first.body.error, keysOf(first.body)]).toEqual([409, "acknowledge_required", ["workday.before_execution"]]);
      const made = await propose({ acknowledge: ackOf(first.body) });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const decide = (over: Record<string, unknown> = {}) =>
        w.request(w.ownerA, "POST", `/api/work-day-proposals/${made.body.proposal.id}/decision`, { idempotencyKey: "g3-accept-before-exec", decision: "accepted", ...over });
      // the same facts are not asked twice: the press at the proposal covers the acceptance on this job
      const accepted = await decide();
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      expect(accepted.body.proposal.workDayId).not.toBeNull();
      expect((await w.pool.query("select agreement_id from work_day where id = $1", [accepted.body.proposal.workDayId])).rows[0].agreement_id).toBe(r.agreement.id);
      // the database guard (work_day_guard, 368): the same rule, passed only with the press on record
      const other = await readyToExecute(w);
      const wd = { agreement_id: other.agreement.id, party: "contractor", work_day: day, kind: "work", entered_by: w.ownerA.userId, entered_xact: 0 };
      expect(await tryRaw("work_day", wd)).toMatch(/^RT409: not_executed:/);
      await press(other.projectId, "workday.before_execution");
      expect(await tryRaw("work_day", wd)).toBe("no error");
    });

    it("a second open work-day proposal warns, and is then written beside the first", async () => {
      const gc = await w.addMember(w.companyA, "general_contractor", "gc-g3b@company-a.test");
      const r = await readyToExecute(w);
      const pid = r.projectId;
      expect((await w.request(w.ownerA, "POST", url(pid, "gc-assignment"), { membershipId: gc.membershipId })).status).toBe(201);
      const day = await today(w);
      const propose = (k: string, over: Record<string, unknown> = {}) => w.request(gc, "POST", url(pid, "work-day-proposals"), { idempotencyKey: k, day, ...over });
      const before = await propose("g3-open-one");
      expect((await propose("g3-open-one", { acknowledge: ackOf(before.body) })).status).toBe(201);
      const second = await propose("g3-open-two");
      expect([second.status, second.body.error]).toEqual([409, "acknowledge_required"]);
      // the earlier press is shown as acknowledged; only the second-proposal warning is pending
      expect(second.body.warnings.filter((x: { acknowledged: unknown }) => !x.acknowledged).map((x: { key: string }) => x.key)).toEqual(["workday.second_open_proposal"]);
      expect((await w.pool.query("select count(*)::int as n from work_day_proposal where project_id = $1 and status = 'open'", [pid])).rows[0].n).toBe(1);
      const ok = await propose("g3-open-two", { acknowledge: ackOf(second.body) });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect((await w.pool.query("select count(*)::int as n from work_day_proposal where project_id = $1 and status = 'open'", [pid])).rows[0].n).toBe(2);
    });

    it("a work order before execution: the route says what to add (impossible: no accepted contract version before execution); the database guard passes the rule once pressed", async () => {
      const r = await readyToExecute(w);
      const pid = r.projectId;
      const json = JSON.stringify({ schema: "rooftec.work-order/1", number: 1 });
      const row = {
        project_id: pid, agreement_id: r.agreement.id, number: 1, supersedes_id: null, contract_version_id: r.versionId, schema: "rooftec.work-order/1",
        content_json: json, content_sha256: createHash("sha256").update(json).digest("hex"),
      };
      expect(await tryRaw("work_order_version", row)).toMatch(/^RT409: not_executed:/);
      await press(pid, "workorder.before_execution");
      // past the converted rule; the contract-version rule (an accepted version, which only execution makes) still speaks
      expect(await tryRaw("work_order_version", row)).toMatch(/^RT409: contract_version_moved:/);
      const call = await w.request(w.ownerA, "POST", url(pid, "work-orders"), { idempotencyKey: "g3-wo-before-exec", expectedHeadWorkOrderId: null, notes: [] });
      expect([call.status, call.body.error]).toEqual([409, "not_executed"]);
    });
  });

  describe("trigger twins (migration 368)", () => {
    const sched = (projectId: string, over: Row = {}) => ({ project_id: projectId, kind: "install", starts_on: "2026-12-01", ends_on: "2026-12-02", status: "tentative", ...over });

    it("an inactive crew member and a missing reason pass the schedule guard only after the press; superseded stays a refusal", async () => {
      const pid = await fresh();
      const gone = await crewMember("Synthetic Crew Twin", false);
      expect(await tryRaw("schedule_entry", sched(pid, { crew_member_id: gone }))).toMatch(/^RT409: crew_inactive:/);
      await press(pid, "schedule.crew_inactive");
      const h = await addRaw("schedule_entry", sched(pid, { crew_member_id: gone }));
      const move = sched(pid, { supersedes_id: h, starts_on: "2026-12-05", ends_on: "2026-12-06" });
      expect(await tryRaw("schedule_entry", move)).toMatch(/^23514: reschedule_reason/);
      await press(pid, "schedule.reason_missing");
      await addRaw("schedule_entry", move);
      // the old head is replaced now: a review of it is the schedule having moved, acknowledged or not
      await press(pid, "site_review.cancelled_entry");
      expect(await tryRaw("site_review", { project_id: pid, schedule_entry_id: h, weather_ok: true, site_ok: true })).toMatch(/^RT409: schedule_moved:/);
    });

    it("an inactive crew member's work-order decision (on behalf) passes after the press", async () => {
      const r = await executedAgreement(w);
      const pid = r.projectId;
      const json = JSON.stringify({ schema: "rooftec.work-order/1", number: 1 });
      const versionId = await addRaw("work_order_version", {
        project_id: pid, agreement_id: r.agreementId, number: 1, supersedes_id: null, contract_version_id: r.versionId, schema: "rooftec.work-order/1",
        content_json: json, content_sha256: createHash("sha256").update(json).digest("hex"),
      });
      const gone = await crewMember("Synthetic Crew Decider", false);
      const decide = () => tryRaw("work_order_acceptance", { work_order_version_id: versionId, crew_member_id: gone, decision: "accepted", typed_name: "Synthetic Owner", on_behalf: true });
      expect(await decide()).toMatch(/^RT409: crew_inactive:/);
      await press(pid, "workorder.crew_inactive");
      expect(await decide()).toBe("no error");
    });
  });
});
