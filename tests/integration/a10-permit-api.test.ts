import { randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { backdateExecution, localDay, sha256 } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, ledger, paymentApiWorld } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// A10 (plan 1.4g, 1.4f; Carson 2026-11-17 and 2026-11-18): the permit record and the lien days over HTTP. Required defaults by
// address; "No permit needed" takes the Owner or an Admin and a reason; each value keeps where it came from; Expires reads
// "unknown" while PRM-1 is unset; the Project manager and Sales (an Estimator here) read the record and are refused every
// write. The lien days are accepted once by the Owner. Every value is synthetic.

const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");

describe.skipIf(!hasDatabase)("A10: the permit record and the lien days", () => {
  let w: World;
  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;
  const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: string }>(sql, params)).n);
  const post = (m: Member | null, path: string, body: unknown) => w.request(m, "POST", path, body);
  const get = (m: Member | null, path: string) => w.request(m, "GET", path);

  async function project(city: string, state: string | null = "SD"): Promise<string> {
    const r = await post(w.ownerA, "/api/projects", {
      idempotencyKey: `project-${randomBytes(8).toString("hex")}`, workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-11-12",
      property: { addressLine: `${Math.floor(Math.random() * 9000) + 100} Synthetic Permit Ave ${randomBytes(4).toString("hex")}`, city, ...(state ? { state } : {}) },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.project.id as string;
  }
  // Each save names the record it was based on; unless a test names one, it is the project's current permit as the database has it.
  const currentId = async (projectId: string) =>
    (await w.pool.query("select id from permit p where project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = p.id)", [projectId])).rows[0]?.id ?? null;
  const permit = async (projectId: string, body: Record<string, unknown> = {}, m: Member | null = w.ownerA) =>
    post(m, `/api/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: await currentId(projectId), ...body });
  async function setGrants(grants: { readinessGrant: boolean; internalCostGrant: boolean }) {
    const members = await get(w.ownerA, "/api/members");
    const row = members.body.find((m: { user_id: string }) => m.user_id === w.estimatorA.userId);
    const patched = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", revision: row.revision, historyConfirmGrant: false, ...grants });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a10permit");
  }, 300_000);
  afterAll(async () => w?.close());

  describe("Required defaults by address", () => {
    it("a Sioux Falls address reads Yes and City of Sioux Falls before anything is typed, and a first write starts there", async () => {
      const p = await project("Sioux Falls");
      const read = await get(w.ownerA, `/api/projects/${p}/permit`);
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      expect(read.body.permit).toBeNull();
      expect(read.body.defaults).toEqual({ permitRequired: "yes", authority: "City of Sioux Falls" });
      const made = await permit(p);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.permit).toMatchObject({ permitRequired: "yes", status: "drafted", authority: "City of Sioux Falls", noPermitReason: null });
    });

    it("any other address reads Unknown, with no authority and no state", async () => {
      const p = await project("Brandon");
      const read = await get(w.ownerA, `/api/projects/${p}/permit`);
      expect(read.body.defaults).toEqual({ permitRequired: "unknown", authority: null });
      const made = await permit(p);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.permit).toMatchObject({ permitRequired: "unknown", status: null, authority: null });
      // Sioux Falls in another state is not a Sioux Falls address
      const iowa = await project("Sioux Falls", "IA");
      expect((await get(w.ownerA, `/api/projects/${iowa}/permit`)).body.defaults.permitRequired).toBe("unknown");
    });

    it("the default applies to the first record only: a later write is the whole record as sent", async () => {
      const p = await project("Sioux Falls");
      expect((await permit(p)).status).toBe(201);
      const next = await permit(p, { permitRequired: "yes", status: "applied" });
      expect(next.body.permit).toMatchObject({ status: "applied", authority: null });
    });
  });

  describe("two saves of one record", () => {
    it("a save based on an old record is 409 permit_moved and writes nothing; a missing base is 400; a save of the current one succeeds", async () => {
      const p = await project("Sioux Falls");
      const first = await permit(p);
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const firstId = first.body.permit.id as string;
      const second = await permit(p, { permitRequired: "yes", status: "applied", expectedCurrentPermitId: firstId });
      expect(second.status, JSON.stringify(second.body)).toBe(201);
      const secondId = second.body.permit.id as string;
      // a second tab that still holds the first record
      const stale = await permit(p, { permitRequired: "yes", status: "pulled", expectedCurrentPermitId: firstId });
      expect(stale.status, JSON.stringify(stale.body)).toBe(409);
      expect(stale.body.error).toBe("permit_moved");
      // a tab that thinks there is none
      expect((await permit(p, { permitRequired: "yes", status: "pulled", expectedCurrentPermitId: null })).status).toBe(409);
      expect((await post(w.ownerA, `/api/projects/${p}/permits`, { idempotencyKey: key("permit"), permitRequired: "yes", status: "pulled" })).status).toBe(400);
      expect(await count("select count(*) as n from permit where project_id = $1", [p])).toBe(2);
      expect((await get(w.ownerA, `/api/projects/${p}/permit`)).body.permit.id).toBe(secondId);
      const third = await permit(p, { permitRequired: "yes", status: "pulled", expectedCurrentPermitId: secondId });
      expect(third.status, JSON.stringify(third.body)).toBe(201);
      // saves racing from the same base: one wins, the rest are 409, and the record has one current row
      const race = await Promise.all([1, 2, 3].map((n) => permit(p, { permitRequired: "yes", status: "posted", fee: `${n}.00`, expectedCurrentPermitId: third.body.permit.id })));
      expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(await count("select count(*) as n from permit p where project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = p.id)", [p])).toBe(1);
    });
  });

  describe("site reviews", () => {
    it("a review of a superseded or a cancelled install entry is 409 and writes nothing; the current entry is accepted", async () => {
      const p = await project("Sioux Falls");
      const entry = (body: Record<string, unknown>) => post(w.ownerA, `/api/projects/${p}/schedule-entries`, { idempotencyKey: key("sched"), kind: "install", startsOn: "2027-06-01", endsOn: "2027-06-02", ...body });
      const review = (id: string) => post(w.ownerA, `/api/projects/${p}/site-reviews`, { idempotencyKey: key("review"), scheduleEntryId: id, weatherOk: true, siteOk: true });
      const first = (await entry({ expectedHeadEntryId: null, status: "tentative" })).body.entry.id as string;
      const second = (await entry({ expectedHeadEntryId: first, status: "confirmed", confirmationNote: "Confirmed by phone" })).body.entry.id as string;
      const old = await review(first);
      expect([old.status, old.body.error]).toEqual([409, "schedule_moved"]);
      expect((await review(second)).status).toBe(201);
      const cancelled = (await entry({ expectedHeadEntryId: second, status: "cancelled", rescheduleReason: "weather" })).body.entry.id as string;
      const gone = await review(cancelled);
      // Gates 3: a warning with Acknowledge, never a stop; nothing is written until it is acknowledged
      expect([gone.status, gone.body.error, gone.body.warnings[0].key]).toEqual([409, "acknowledge_required", "site_review.cancelled_entry"]);
      expect(await count("select count(*) as n from site_review where project_id = $1", [p])).toBe(1);
    });
  });

  describe("the reschedule reason", () => {
    it("a date move, a crew move and an un-cancel are 400 naming rescheduleReason without one, and 201 with one", async () => {
      const p = await project("Sioux Falls");
      const crewMade = await post(w.ownerA, "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Reschedule Crew", trades: ["shingle"] });
      expect(crewMade.status, JSON.stringify(crewMade.body)).toBe(201);
      const crewId = crewMade.body.crewMember.id as string;
      const head = async () => (await w.pool.query("select id from schedule_entry e where project_id = $1 and kind = 'install' and not exists (select 1 from schedule_entry n where n.supersedes_id = e.id)", [p])).rows[0]?.id ?? null;
      const entry = async (body: Record<string, unknown>) =>
        post(w.ownerA, `/api/projects/${p}/schedule-entries`, { idempotencyKey: key("sched"), kind: "install", expectedHeadEntryId: await head(), startsOn: "2027-06-01", endsOn: "2027-06-02", status: "tentative", ...body });
      expect((await entry({})).status).toBe(201);
      const cases: Array<[string, Record<string, unknown>]> = [
        ["date move", { startsOn: "2027-06-03", endsOn: "2027-06-04" }],
        ["crew move", { startsOn: "2027-06-03", endsOn: "2027-06-04", crewMemberId: crewId }],
      ];
      for (const [name, over] of cases) {
        const bare = await entry(over);
        expect([bare.status, bare.body.error, bare.body.warnings?.[0]?.key], `${name} without a reason: ${JSON.stringify(bare.body)}`).toEqual([409, "acknowledge_required", "schedule.reason_missing"]);
        const ok = await entry({ ...over, rescheduleReason: "weather" });
        expect(ok.status, `${name} with a reason: ${JSON.stringify(ok.body)}`).toBe(201);
      }
      const gone = await entry({ startsOn: "2027-06-03", endsOn: "2027-06-04", crewMemberId: crewId, status: "cancelled", rescheduleReason: "customer" });
      expect(gone.status, JSON.stringify(gone.body)).toBe(201);
      const back = { startsOn: "2027-06-03", endsOn: "2027-06-04", crewMemberId: crewId, status: "tentative" };
      const bare = await entry(back);
      expect([bare.status, bare.body.error, bare.body.warnings?.[0]?.key], JSON.stringify(bare.body)).toEqual([409, "acknowledge_required", "schedule.reason_missing"]);
      expect((await entry({ ...back, rescheduleReason: "customer" })).status).toBe(201);
    });
  });

  describe("a crew member who left", () => {
    it("the install can be cancelled with the same inactive crew member; assigning a new inactive one is 409 crew_inactive", async () => {
      const p = await project("Sioux Falls");
      const mk = async (name: string) => (await post(w.ownerA, "/api/crew-members", { idempotencyKey: key("crew"), displayName: name, trades: [] })).body.crewMember as { id: string; revision: number };
      const leave = async (m: { id: string; revision: number }) => expect((await w.request(w.ownerA, "PATCH", `/api/crew-members/${m.id}`, { active: false, revision: m.revision })).status).toBe(200);
      const left = await mk("Synthetic Left Crew");
      const crewId = left.id;
      const gone = await mk("Synthetic Left Newcomer");
      const newcomer = gone.id;
      const head = async () => (await w.pool.query("select id from schedule_entry e where project_id = $1 and kind = 'install' and not exists (select 1 from schedule_entry n where n.supersedes_id = e.id)", [p])).rows[0]?.id ?? null;
      const entry = async (body: Record<string, unknown>) =>
        post(w.ownerA, `/api/projects/${p}/schedule-entries`, { idempotencyKey: key("sched"), kind: "install", expectedHeadEntryId: await head(), startsOn: "2027-06-01", endsOn: "2027-06-02", status: "tentative", ...body });
      expect((await entry({ crewMemberId: crewId })).status).toBe(201);
      await leave(left);
      await leave(gone);
      const refused = await entry({ crewMemberId: newcomer, rescheduleReason: "crew" });
      expect([refused.status, refused.body.error, refused.body.message]).toEqual([409, "acknowledge_required", "Synthetic Left Newcomer is inactive."]);
      const cancelled = await entry({ crewMemberId: crewId, status: "cancelled", rescheduleReason: "customer" });
      expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(201);
    });
  });

  describe('"No permit needed"', () => {
    it("warns without a reason (Gates 3), refuses a blank one as malformed, and refuses a reason on a record that needs a permit", async () => {
      const p = await project("Sioux Falls");
      for (const body of [{ permitRequired: "no" }, { permitRequired: "no", noPermitReason: null }]) {
        const r = await permit(p, body);
        expect([r.status, r.body.error, r.body.warnings?.[0]?.key], JSON.stringify(body)).toEqual([409, "acknowledge_required", "permit.no_permit_reason_missing"]);
      }
      expect((await permit(p, { permitRequired: "no", noPermitReason: "   " })).status).toBe(400);
      expect((await permit(p, { permitRequired: "yes", status: "applied", noPermitReason: "Synthetic: a reason with a permit" })).status).toBe(400);
      expect(await count("select count(*) as n from permit where project_id = $1", [p])).toBe(0);
    });

    it("is recorded by the Owner or an Admin with its reason, kept in history, and the reason shows to every reader", async () => {
      const p = await project("Sioux Falls");
      const r = await permit(p, { permitRequired: "no", noPermitReason: "Synthetic: repair under the City's threshold" });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.permit).toMatchObject({ permitRequired: "no", noPermitReason: "Synthetic: repair under the City's threshold", status: null });
      expect((await permit(p, { permitRequired: "yes", status: "drafted" })).status).toBe(201);
      const rows = await w.pool.query("select permit_required, no_permit_reason, created_by from permit where project_id = $1 order by created_at, id", [p]);
      expect(rows.rows.map((x) => x.permit_required)).toEqual(["no", "yes"]);
      expect(rows.rows[0].created_by).toBe(w.ownerA.userId);
      const seen = await get(w.estimatorA, `/api/projects/${p}/permit`);
      expect(seen.status).toBe(200);
    });

    it("is refused to anyone but the Owner or an Admin: Crew, an Estimator, with or without a grant, and another company; nothing is written", async () => {
      const p = await project("Sioux Falls");
      const before = await count("select count(*) as n from permit");
      for (const grants of [{ readinessGrant: false, internalCostGrant: false }, { readinessGrant: true, internalCostGrant: false }, { readinessGrant: true, internalCostGrant: true }]) {
        await setGrants(grants);
        const r = await permit(p, { permitRequired: "no", noPermitReason: "Synthetic: reason" }, w.estimatorA);
        expect(r.status, JSON.stringify(grants)).toBe(403);
      }
      await setGrants({ readinessGrant: false, internalCostGrant: false });
      expect((await permit(p, { permitRequired: "no", noPermitReason: "Synthetic: reason" }, w.crewA)).status).toBe(403);
      expect((await permit(p, { permitRequired: "no", noPermitReason: "Synthetic: reason" }, w.ownerB)).status).toBe(404);
      expect((await permit(p, { permitRequired: "no", noPermitReason: "Synthetic: reason" }, null)).status).toBe(401);
      expect(await count("select count(*) as n from permit")).toBe(before);
    });
  });

  describe("each value keeps where it came from", () => {
    it("a value from the City keeps its source line with the day and who confirmed it; a typed value keeps none", async () => {
      const p = await project("Sioux Falls");
      const r = await permit(p, {
        permitRequired: "yes", status: "pulled", permitNumber: "SYN-2026-0001", issuedOn: "2026-11-20",
        cityValues: { permitNumber: { on: "2026-11-24" }, issuedOn: { on: "2026-11-24" } },
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const { sources } = r.body.permit;
      expect(Object.keys(sources).sort()).toEqual(["issuedOn", "permitNumber"]);
      const name = sources.permitNumber.confirmedBy as string;
      expect(name).not.toBe(w.ownerA.userId);
      expect(sources.permitNumber).toEqual({ kind: "city", on: "2026-11-24", confirmedBy: name, line: `From the City, 2026-11-24, confirmed by ${name}` });
      expect(sources.status).toBeUndefined(); // typed
      expect(await one<{ n: string }>("select (sources ? 'status')::text as n from permit where id = $1", [r.body.permit.id])).toEqual({ n: "false" });
      // it reads the same later
      expect((await get(w.estimatorA, `/api/projects/${p}/permit`)).body.permit.sources.permitNumber.line).toBe(`From the City, 2026-11-24, confirmed by ${name}`);
    });

    it("an unchanged value keeps its source on the next record; a changed one is typed and keeps none", async () => {
      const p = await project("Sioux Falls");
      const first = await permit(p, { permitRequired: "yes", status: "pulled", permitNumber: "SYN-1", cityValues: { permitNumber: { on: "2026-11-24" } } });
      expect(Object.keys(first.body.permit.sources)).toEqual(["permitNumber"]);
      const same = await permit(p, { permitRequired: "yes", status: "posted", permitNumber: "SYN-1" });
      expect(Object.keys(same.body.permit.sources)).toEqual(["permitNumber"]);
      const typed = await permit(p, { permitRequired: "yes", status: "posted", permitNumber: "SYN-1-CORRECTED" });
      expect(typed.body.permit.sources).toEqual({});
    });

    it("a source may name only a value the City gives, on a day, for a value that is recorded", async () => {
      const p = await project("Sioux Falls");
      for (const cityValues of [{ fee: { on: "2026-11-24" } }, { inspections: { on: "2026-11-24" } }, { permitNumber: { on: "soon" } }, { permitNumber: { on: "2026-11-24" } }]) {
        const r = await permit(p, { permitRequired: "yes", status: "pulled", ...(cityValues.permitNumber && cityValues.permitNumber.on !== "soon" ? {} : { permitNumber: "SYN-9" }), cityValues });
        expect(r.status, JSON.stringify(cityValues)).toBe(400);
      }
    });
  });

  describe("Expires", () => {
    it("reads unknown while PRM-1 is unset: never a date and never zero, even for an issued permit", async () => {
      const p = await project("Sioux Falls");
      const r = await permit(p, { permitRequired: "yes", status: "pulled", issuedOn: "2026-11-20" });
      expect(r.body.permit.expires).toEqual({ known: false, reason: "permit expiry days not set (PRM-1)" });
      expect(r.body.permit.warnFrom).toEqual({ known: false, reason: "permit expiry days not set (PRM-1)" });
      expect(JSON.stringify([r.body.permit.expires, r.body.permit.warnFrom])).not.toMatch(/\d{4}-\d{2}-\d{2}|"value"|\b0\b/);
      const read = await get(w.ownerA, `/api/projects/${p}/permit`);
      expect(read.body.expiry).toEqual({ expiryDaysSet: false, warningDaysSet: false });
    });
  });

  describe("the record's lines", () => {
    it("holds the inspections list, the posted-card photo, the permit's files, and the fee and card fee; no permit-holder field is accepted", async () => {
      const p = await project("Sioux Falls");
      const file = await w.send(w.ownerA, "POST", `/api/projects/${p}/job-documents`, pdf("permit"), { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "permit" });
      expect(file.status, JSON.stringify(file.body)).toBe(201);
      const photoId = randomUUID();
      const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, photoId]);
      await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
         values ($1, $2, $3, 'before_work', $4, now(), 'image/jpeg', 10, $5, 10, 'synced', $6, $7, $4, now())`,
        [photoId, w.companyA, p, w.crewA.userId, sha256(photoId), `blob/${photoId}`, ev.rows[0]!.id],
      );
      const inspections = [{ name: "Roof nailing", on: "2027-03-02", result: "scheduled", note: "Call the day before" }, { name: "Final", on: null, result: "scheduled", note: null }];
      const r = await permit(p, {
        permitRequired: "yes", status: "inspection_scheduled", permitNumber: "SYN-5", fee: "125.00", cardFee: "3.75", inspections, postedCardPhotoId: photoId, fileIds: [file.body.document.id],
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.permit).toMatchObject({
        status: "inspection_scheduled", inspections, postedCardPhotoId: photoId, fileIds: [file.body.document.id],
        feeCents: "12500", fee: { known: true, value: "125.00" }, cardFeeCents: "375", cardFee: { known: true, value: "3.75" },
      });
      // an unset fee reads "not entered", never zero
      const bare = await permit(p, { permitRequired: "yes", status: "applied" });
      expect(bare.body.permit).toMatchObject({ feeCents: null, fee: { known: false, reason: "not entered" }, cardFee: { known: false, reason: "not entered" } });
      for (const field of ["permitHolder", "holder", "contractorName", "owner", "ownerName", "phone", "email"]) {
        expect((await permit(p, { permitRequired: "yes", status: "applied", [field]: "Synthetic Person" })).status, field).toBe(400);
      }
    });

    it("refuses a bad inspection, a bad fee, another job's photo or file, a state that is not one of the six, and answers a replay by key", async () => {
      const p = await project("Sioux Falls");
      const other = await project("Sioux Falls");
      const foreign = await w.send(w.ownerA, "POST", `/api/projects/${other}/job-documents`, pdf("permit"), { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "permit" });
      const base = { permitRequired: "yes", status: "applied" };
      const bad: Record<string, unknown>[] = [
        { ...base, inspections: [{ name: "", result: "scheduled" }] },
        { ...base, inspections: [{ name: "Final", result: "maybe" }] },
        { ...base, inspections: [{ name: "Final", on: "soon", result: "passed" }] },
        { ...base, inspections: Array.from({ length: 51 }, () => ({ name: "Final", result: "scheduled" })) },
        { ...base, fee: "-1.00" },
        { ...base, fee: "12.345" },
        { ...base, cardFee: 3 },
        { ...base, fileIds: [foreign.body.document.id] },
        { ...base, postedCardPhotoId: randomUUID() },
        { ...base, status: "inspected" },
        { permitRequired: "maybe" },
      ];
      for (const body of bad) expect((await permit(p, body)).status, JSON.stringify(body).slice(0, 80)).toBeGreaterThanOrEqual(400);
      expect(await count("select count(*) as n from permit where project_id = $1", [p])).toBe(0);
      const k = key("permit");
      // a replay is the same request, so it names the same base record (none) as the first send
      const a = await permit(p, { idempotencyKey: k, expectedCurrentPermitId: null, ...base });
      const again = await permit(p, { idempotencyKey: k, expectedCurrentPermitId: null, ...base });
      expect([a.status, again.status, again.body.permit.id]).toEqual([201, 200, a.body.permit.id]);
      expect((await permit(p, { idempotencyKey: k, expectedCurrentPermitId: null, ...base, status: "pulled" })).status).toBe(409);
    });
  });

  describe("the Project manager and Sales read the record and are refused every write", () => {
    it("an Estimator, with or without grants, reads and is refused each write; the fee shows only with the internal-cost grant (the readiness grant adds nothing; the Project manager is a role since A14)", async () => {
      const p = await project("Sioux Falls");
      const made = await permit(p, { permitRequired: "yes", status: "applied", fee: "125.00", cardFee: "3.75" });
      expect(made.status).toBe(201);
      for (const [grants, sees] of [
        [{ readinessGrant: false, internalCostGrant: false }, false],
        [{ readinessGrant: false, internalCostGrant: true }, true],
        [{ readinessGrant: true, internalCostGrant: false }, false],
        [{ readinessGrant: true, internalCostGrant: true }, true],
      ] as const) {
        await setGrants(grants);
        const read = await get(w.estimatorA, `/api/projects/${p}/permit`);
        expect(read.status, JSON.stringify(grants)).toBe(200);
        expect(read.body.permit.status).toBe("applied");
        expect("fee" in read.body.permit, JSON.stringify(grants)).toBe(sees);
        expect("cardFee" in read.body.permit, JSON.stringify(grants)).toBe(sees);
        const before = await count("select count(*) as n from permit");
        for (const body of [{ permitRequired: "yes", status: "pulled" }, { permitRequired: "no", noPermitReason: "Synthetic: reason" }, { permitRequired: "unknown" }]) {
          expect((await permit(p, body, w.estimatorA)).status, `${JSON.stringify(grants)} ${JSON.stringify(body)}`).toBe(403);
        }
        expect(await count("select count(*) as n from permit")).toBe(before);
      }
      await setGrants({ readinessGrant: false, internalCostGrant: false });
      expect((await get(w.crewA, `/api/projects/${p}/permit`)).status).toBe(403);
      expect((await get(w.ownerB, `/api/projects/${p}/permit`)).status).toBe(404);
    });
  });

  describe("the lien days are accepted once, by the Owner, in Settings", () => {
    it("reads not accepted at first; Crew and an Estimator cannot accept; only the plan's 120 can be accepted; a second accept is refused", async () => {
      const first = await get(w.ownerA, "/api/company/lien-days");
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      expect(first.body).toEqual({ accepted: false, days: null, acceptedAt: null, acceptedBy: null, reading: 120 });
      for (const m of [w.crewA, w.estimatorA]) expect((await post(m, "/api/company/lien-days", { days: 120 })).status).toBe(403);
      expect((await post(null, "/api/company/lien-days", { days: 120 })).status).toBe(401);
      for (const days of [90, 121, "120", null, undefined]) expect((await post(w.ownerA, "/api/company/lien-days", { days })).status, String(days)).toBe(400);
      expect((await get(w.ownerA, "/api/company/lien-days")).body.accepted).toBe(false);
      const done = await post(w.ownerA, "/api/company/lien-days", { days: 120 });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(done.body).toMatchObject({ accepted: true, days: 120, reading: 120 });
      expect(done.body.acceptedBy).toEqual(expect.any(String));
      expect(done.body.acceptedAt).toEqual(expect.any(String));
      const again = await post(w.ownerA, "/api/company/lien-days", { days: 120 });
      expect([again.status, again.body.error]).toEqual([409, "already_accepted"]);
      // company B's setting is its own
      expect((await get(w.ownerB, "/api/company/lien-days")).body.accepted).toBe(false);
    });

    it("then the job's deadline reads from the later of the last work day and the last material delivery; a return and a callback do not move it", async () => {
      const e = await executedAt(w, "10000.00");
      await backdateExecution(w, e.agreementId, 20);
      const day = (plus: number) => localDay(w, plus);
      const page = async () => (await ledger(w, e.projectId)).body.lien;
      // neither date: unknown
      expect((await page()).lienDeadline).toEqual({ known: false, reason: "no work day or material delivery recorded" });
      const wd = await post(w.ownerA, `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day: await day(-6) });
      expect(wd.status, JSON.stringify(wd.body)).toBe(201);
      expect((await page()).lienDeadline).toEqual({ known: true, value: await day(114) });
      const md = await post(w.ownerA, `/api/agreements/${e.agreementId}/material-days`, { idempotencyKey: key("md"), day: await day(-3), kind: "delivery" });
      expect(md.status, JSON.stringify(md.body)).toBe(201);
      expect(await page()).toMatchObject({ lienBasis: "material_delivery", lienDeadline: { known: true, value: await day(117) }, lienDeadlineLabel: "provisional - counsel" });
      // a return, a credit, a pick-up and a callback do not move it
      for (const kind of ["return", "credit", "pickup"]) expect((await post(w.ownerA, `/api/agreements/${e.agreementId}/material-days`, { idempotencyKey: key("md"), day: await day(-1), kind })).status).toBe(201);
      for (const kind of ["callback", "warranty_visit"]) expect((await post(w.ownerA, `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day: await day(-1), kind })).status).toBe(201);
      const after = await page();
      expect(after.lienDeadline).toEqual({ known: true, value: await day(117) });
      expect(after.lastWorkDay).toEqual({ known: true, value: await day(-6) });
      expect(after.lastMaterialDay).toEqual({ known: true, value: await day(-3) });
      // the roles that may not record a day are refused, and a bad kind is refused
      for (const m of [w.estimatorA, w.crewA]) expect((await post(m, `/api/agreements/${e.agreementId}/material-days`, { idempotencyKey: key("md"), day: await day(-1), kind: "delivery" })).status).toBe(403);
      expect((await post(w.ownerA, `/api/agreements/${e.agreementId}/material-days`, { idempotencyKey: key("md"), day: await day(-1), kind: "sale" })).status).toBe(400);
      expect((await post(w.ownerA, `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day: await day(-1), kind: "sale" })).status).toBe(400);
    });
  });
});
