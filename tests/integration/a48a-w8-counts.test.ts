import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { LEAD_SOURCES, RETIREMENT_REASONS } from "../../packages/domain/src/leads";
import { buildRoof, hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, paymentApiWorld } from "./payment-api-helpers";
import { accept, approved, newOption, oneSection, prepared } from "./quote-helpers";

// A48a W8: the three count reports over HTTP: GET /api/counts/quotes, /retired and /sources. Owner/Admin only (project.read and the
// commission role lock). Synthetic data only. The company zone is America/Chicago (CDT from 2026-03-08, UTC-5), so a day starts at 05:00Z.
// Quote period: 2026-03-10 to 2026-03-16.

// The amount-key pattern is read from server/job-scope.ts itself, so the test cannot drift from it.
const AMOUNT_KEY = new RegExp(/const AMOUNT_KEY = \/(.*)\/i;/.exec(readFileSync(new URL("../../server/job-scope.ts", import.meta.url), "utf8"))![1]!, "i");
const keysIn = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => keysIn(x, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); keysIn(x, out); }
  return out;
};

const QUOTE_PERIOD = "?from=2026-03-10&to=2026-03-16";
const SOURCE_PERIOD = "?from=2026-04-01&to=2026-04-30";
const UNKNOWN = "unknown: no approved quote";

describe.skipIf(!hasDatabase)("A48a W8: count reports", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let bravo: Member;
  let alpha: Member;
  let ended: Member;
  const ids: Record<string, string> = {};
  const get = (m: Member | null, path: string) => w.request(m, "GET", `/api/counts/${path}`);

  const forced = async (sql: string, p: unknown[] = []) => {
    const c = await w.pool.connect();
    try { await c.query("set session_replication_role = replica"); await c.query(sql, p); } finally { await c.query("reset session_replication_role"); c.release(); }
  };

  // `executed` takes the job through a real signed and executed agreement (the accepted version comes with it); otherwise the quote is only
  // approved (and accepted when `accepted`), which makes no job: a project is a job once it has an executed agreement.
  interface QuoteJob { seller: Member | null; source: string; approvedAt: string; firstApprovedAt?: string; accepted?: boolean; executed?: boolean; voided?: boolean; deleted?: boolean; other?: string }
  const quoteJob = async (key: string, j: QuoteJob) => {
    const built = j.executed
      ? await executedAt(w, "9000.00")
      : await buildRoof(w, w.ownerA, `${key} Counts Rd`, oneSection("2200", "6.00"), w.ownerA);
    const v = j.executed
      ? { version: { id: (built as Awaited<ReturnType<typeof executedAt>>).versionId } }
      : await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "9000.00" } });
    if (!j.executed) await approved(w, w.ownerA, v.version.id);
    if (j.accepted && !j.executed) expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
    if (j.voided) {
      const cur = await w.request(w.ownerA, "GET", `/api/quote-versions/${v.version.id}`);
      const r = await w.request(w.ownerA, "POST", `/api/quote-versions/${v.version.id}/void`, { revision: cur.body.version.revision, reason: "Synthetic: the customer changed their mind." });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    await forced("update estimate_version set approved_at = $2 where id = $1", [v.version.id, j.approvedAt]);
    if (j.firstApprovedAt) {
      // A second root version (on a second option) approved later than the first: the job's date is the first approval, so a version approved
      // inside the period does not bring the job in when the first one was before it.
      const first = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "9000.00" }, optionId: await newOption(w, w.ownerA, built.projectId), expectedHeadVersionId: null });
      await approved(w, w.ownerA, first.version.id);
      await forced("update estimate_version set approved_at = $2 where id = $1", [first.version.id, j.firstApprovedAt]);
      expect((await w.pool.query("select 1 from estimate_version where project_id = $1 and amends_id is null and approved_at is not null", [built.projectId])).rowCount).toBe(2);
    }
    await w.pool.query("update project set sold_by = $2, lead_source = $3, lead_source_other = $4 where id = $1", [built.projectId, j.seller?.userId ?? null, j.source, j.other ?? null]);
    if (j.deleted) await forced("update project set status = 'retired', retirement_reason = 'no_response', retired_at = '2026-03-12T15:00:00Z', deleted_at = now(), deleted_by = $2 where id = $1", [built.projectId, w.ownerA.userId]); // a deleted job is a retired one
    ids[key] = built.projectId;
  };

  /** A cheap project (no quote): its source, creation time and, when given, a retirement. */
  interface Plain { source: string; created: string; retired?: { reason: string; at: string }; deleted?: boolean; other?: string }
  const plain = async (key: string, j: Plain) => {
    const { projectId } = await newProject(w, w.ownerA, `${key} Counts Rd`);
    await w.pool.query("update project set sold_by = null, lead_source = $2, lead_source_other = $3 where id = $1", [projectId, j.source, j.other ?? null]);
    await forced("update project set created_at = $2 where id = $1", [projectId, j.created]);
    if (j.retired) await forced("update project set status = 'retired', retirement_reason = $2, retired_at = $3 where id = $1", [projectId, j.retired.reason, j.retired.at]);
    if (j.deleted) await forced("update project set status = 'retired', retirement_reason = coalesce(retirement_reason, 'no_response'), retired_at = coalesce(retired_at, created_at), deleted_at = now(), deleted_by = $2 where id = $1", [projectId, w.ownerA.userId]);
    ids[key] = projectId;
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a48aw8");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    bravo = await w.addMember(w.companyA, "estimator", "bravo@company-a.test");
    alpha = await w.addMember(w.companyA, "estimator", "alpha@company-a.test");
    ended = await w.addMember(w.companyA, "estimator", "ended@company-a.test");
    await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
    // Join order: estimator-a, then alpha and bravo on the same day (name breaks the tie), then ended, then the Owner.
    const joined = async (m: Member, at: string) => forced("update membership set created_at = $2 where id = $1", [m.membershipId, at]);
    await joined(w.estimatorA, "2026-01-01T12:00:00Z");
    await joined(bravo, "2026-01-02T12:00:00Z");
    await joined(alpha, "2026-01-02T12:00:00Z");
    await joined(ended, "2026-01-03T12:00:00Z");
    await joined(w.ownerA, "2026-01-05T12:00:00Z");

    // Quote jobs. Approved edges in the company zone: 05:00Z is the first moment of a day.
    await quoteJob("a1", { seller: w.estimatorA, source: "phone_call", approvedAt: "2026-03-10T05:00:00Z", accepted: true, executed: true }); // first moment of from
    await quoteJob("a2", { seller: w.estimatorA, source: "website_form", approvedAt: "2026-03-11T15:00:00Z" });
    await quoteJob("b1", { seller: bravo, source: "phone_call", approvedAt: "2026-03-12T15:00:00Z", accepted: true });
    await quoteJob("b2", { seller: bravo, source: "referral", approvedAt: "2026-03-12T16:00:00Z", accepted: true });
    await quoteJob("b3", { seller: bravo, source: "referral", approvedAt: "2026-03-13T15:00:00Z", voided: true }); // approved, then voided: still approved
    await quoteJob("e1", { seller: ended, source: "other", other: "Typed secret source", approvedAt: "2026-03-14T15:00:00Z", accepted: true });
    await quoteJob("o1", { seller: w.ownerA, source: "phone_call", approvedAt: "2026-03-15T15:00:00Z" });
    await quoteJob("n1", { seller: null, source: "phone_call", approvedAt: "2026-03-17T04:59:59Z", accepted: true }); // last second of to (03-16 23:59:59 CDT)
    await quoteJob("before", { seller: w.estimatorA, source: "phone_call", approvedAt: "2026-03-10T04:59:59Z" }); // 03-09 23:59:59 CDT
    await quoteJob("after", { seller: w.estimatorA, source: "phone_call", approvedAt: "2026-03-17T05:00:00Z", accepted: true }); // 03-17 00:00 CDT
    await quoteJob("twice", { seller: w.estimatorA, source: "phone_call", approvedAt: "2026-03-12T15:00:00Z", firstApprovedAt: "2026-03-09T15:00:00Z" }); // first approval before from, second inside: not counted
    await quoteJob("deleted", { seller: w.estimatorA, source: "phone_call", approvedAt: "2026-03-12T15:00:00Z", accepted: true, deleted: true });
    await w.pool.query("update membership set revoked_at = now() where id = $1", [ended.membershipId]);
    // A draft that was never approved is no approved quote.
    const draft = await buildRoof(w, w.ownerA, "draft Counts Rd", oneSection("2200", "6.00"), w.ownerA);
    await prepared(w, w.ownerA, draft.projectId, { pricing: { mode: "final-entered", total: "9000.00" } });
    ids.draft = draft.projectId;
    // A job with an executed agreement that was then cancelled and retired: still a job (the sale happened).
    await quoteJob("cancelled", { seller: w.estimatorA, source: "ad", approvedAt: "2026-02-20T16:00:00Z", accepted: true, executed: true });
    await forced("update agreement set state = 'cancelled', cancelled_by = $2, cancelled_at = now(), cancelled_xact = txid_current(), cancellation_sent_at = now(), cancellation_received_at = now(), cancellation_method = 'email' where id = $1", [(await w.pool.query("select id from agreement where project_id = $1", [ids.cancelled!])).rows[0].id, w.ownerA.userId]);
    await forced("update project set status = 'retired', retirement_reason = 'other', retired_at = '2026-04-21T12:00:00Z' where id = $1", [ids.cancelled!]);

    // Everything built so far was received on 2026-03-01 (outside the source period), then the source cases are set.
    await forced("update project set created_at = '2026-03-01T12:00:00Z' where company_id = $1", [w.companyA]);
    await forced("update project set created_at = '2026-04-01T05:00:00Z' where id = $1", [ids.a1!]); // job (accepted), first moment of from
    await forced("update project set created_at = '2026-04-10T12:00:00Z' where id = $1", [ids.b3!]); // job (voided quote), referral
    await forced("update project set created_at = '2026-05-01T04:59:59Z' where id = $1", [ids.e1!]); // job, "other", last second of to
    await forced("update project set created_at = '2026-04-05T12:00:00Z' where id = $1", [ids.deleted!]); // deleted: left out
    await forced("update project set created_at = '2026-04-18T12:00:00Z' where id = $1", [ids.cancelled!]); // job (executed, then cancelled and retired), ad
    await w.pool.query("update project set lead_source = 'yard_sign' where id = $1", [ids.draft!]);
    await forced("update project set created_at = '2026-04-19T12:00:00Z' where id = $1", [ids.draft!]); // lead (a draft quote only), yard sign
    await plain("s1", { source: "website_form", created: "2026-04-15T12:00:00Z" });
    await plain("s2", { source: "website_form", created: "2026-04-16T12:00:00Z" });
    await plain("s3", { source: "other", other: "Another typed name", created: "2026-04-20T12:00:00Z" });
    await plain("sBefore", { source: "website_form", created: "2026-04-01T04:59:59Z" });
    await plain("sAfter", { source: "website_form", created: "2026-05-01T05:00:00Z" });
    await plain("sDeleted", { source: "website_form", created: "2026-04-12T12:00:00Z", deleted: true });
    await plain("sLost", { source: "canvass", created: "2026-04-14T12:00:00Z", retired: { reason: "no_response", at: "2026-04-14T13:00:00Z" } }); // retired before any quote or agreement: a lead

    // Retired jobs (period 2026-03-10 to 2026-03-16 as well, by retired_at).
    await plain("r1", { source: "phone_call", created: "2026-03-01T12:00:00Z", retired: { reason: "lost_to_competitor", at: "2026-03-10T05:00:00Z" } });
    await plain("r2", { source: "phone_call", created: "2026-03-01T12:00:00Z", retired: { reason: "lost_to_competitor", at: "2026-03-17T04:59:59Z" } });
    await plain("r3", { source: "phone_call", created: "2026-03-01T12:00:00Z", retired: { reason: "no_response", at: "2026-03-12T12:00:00Z" } });
    await plain("r4", { source: "phone_call", created: "2026-03-01T12:00:00Z", retired: { reason: "completed", at: "2026-03-12T12:00:00Z" } });
    await plain("rBefore", { source: "phone_call", created: "2026-03-01T12:00:00Z", retired: { reason: "insurance_denied", at: "2026-03-10T04:59:59Z" } });
    await plain("rAfter", { source: "phone_call", created: "2026-03-01T12:00:00Z", retired: { reason: "insurance_denied", at: "2026-03-17T05:00:00Z" } });
    await plain("rDeleted", { source: "phone_call", created: "2026-03-01T12:00:00Z", retired: { reason: "no_response", at: "2026-03-12T12:00:00Z" }, deleted: true });
  }, 900_000);
  afterAll(async () => { await w?.close(); });

  const nameOf = (r: { name: string }) => r.name;

  it("quotes: accepted of approved per person, in join-time then name order, never in count order", async () => {
    const r = await get(w.ownerA, `quotes${QUOTE_PERIOD}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.date).toBe("first approval");
    expect(r.body.period).toEqual({ from: "2026-03-10", to: "2026-03-16" });
    expect(r.body.byPerson.map(nameOf)).toEqual(["estimator-a", "alpha", "bravo", "ended", "owner-a", "No seller recorded"]);
    expect(r.body.byPerson.map((x: { approved: number; accepted: number; share: string }) => [x.approved, x.accepted, x.share])).toEqual([
      [2, 1, "50%"], // a1 accepted, a2 not
      [0, 0, UNKNOWN], // an active Sales member with no job reads 0 of 0, never 0%
      [3, 2, "67%"], // b1 and b2 accepted, b3 approved then voided
      [1, 1, "100%"], // an ended member who sold a counted job stays listed
      [1, 0, "0%"], // the Owner as seller
      [1, 1, "100%"], // n1, no seller
    ]);
    expect(r.body.all).toEqual({ name: "All approved quotes", approved: 8, accepted: 5, share: "63%" });
  });

  it("quotes: the person rows sum to the All row, and so do the source rows", async () => {
    const r = (await get(w.ownerA, `quotes${QUOTE_PERIOD}`)).body;
    for (const rows of [r.byPerson, r.bySource] as Array<Array<{ approved: number; accepted: number }>>) {
      expect(rows.reduce((n, x) => n + x.approved, 0)).toBe(r.all.approved);
      expect(rows.reduce((n, x) => n + x.accepted, 0)).toBe(r.all.accepted);
    }
  });

  it("quotes: by source lists each source with an approved job in the list order, 'other' as one row", async () => {
    const r = (await get(w.ownerA, `quotes${QUOTE_PERIOD}`)).body;
    expect(r.bySource.map((x: { source: string; name: string; approved: number; accepted: number; share: string }) => [x.source, x.name, x.approved, x.accepted, x.share])).toEqual([
      ["phone_call", "Phone call", 4, 3, "75%"],
      ["website_form", "Website form", 1, 0, "0%"],
      ["referral", "Referral", 2, 1, "50%"],
      ["other", "Other", 1, 1, "100%"],
    ]);
    expect(JSON.stringify(r)).not.toContain("Typed secret source");
  });

  it("quotes: period edges are days in the company zone; a draft, a deleted job and jobs just outside are left out; no period is all time", async () => {
    const all = (await get(w.ownerA, "quotes")).body;
    expect(all.period).toEqual({ from: null, to: null });
    expect(all.all).toMatchObject({ approved: 12, accepted: 7 }); // plus before, after, twice and the cancelled job; the deleted job and the draft never count
    const one = (await get(w.ownerA, "quotes?from=2026-03-10&to=2026-03-10")).body;
    expect(one.all).toMatchObject({ approved: 1, accepted: 1 }); // a1 alone: 05:00Z is the first moment of 03-10 in Chicago
    const last = (await get(w.ownerA, "quotes?from=2026-03-16&to=2026-03-16")).body;
    expect(last.all).toMatchObject({ approved: 1, accepted: 1 }); // n1 alone: 03-16 23:59:59 CDT
    const empty = (await get(w.ownerA, "quotes?from=2026-06-01&to=2026-06-30")).body;
    expect(empty.all).toEqual({ name: "All approved quotes", approved: 0, accepted: 0, share: UNKNOWN });
    expect(empty.byPerson.map(nameOf)).toEqual(["estimator-a", "alpha", "bravo"]); // active Sales members read 0 of 0; the ended member and the Owner sold none in June
    expect(empty.bySource).toEqual([]);
  });

  it("retired: every reason but 'completed' in the enum order, 0 when none; period edges; a deleted job left out", async () => {
    const r = await get(w.ownerA, `retired${QUOTE_PERIOD}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.date).toBe("retired");
    expect(r.body.rows.map((x: { reason: string; count: number }) => [x.reason, x.count])).toEqual([
      ["lost_to_competitor", 2], // r1 at the first moment of from and r2 at the last second of to
      ["not_interested", 0],
      ["no_response", 1], // r3; the deleted one is out
      ["duplicate", 0],
      ["out_of_area", 0],
      ["insurance_denied", 0], // rBefore and rAfter are outside
      ["other", 0],
    ]);
    expect(r.body.rows[0].name).toBe("Lost to a competitor");
    expect(r.body.all).toEqual({ count: 3 });
    const wide = (await get(w.ownerA, "retired")).body;
    expect(wide.rows.find((x: { reason: string }) => x.reason === "completed")).toBeUndefined();
    expect(wide.all.count).toBe(1 + 2 + 1 + 2 + 0 + 0 + 1); // + sLost (no_response) and the cancelled job (other); completed and deleted excluded
  });

  it("sources: a job is a project with an executed agreement, all else received is a lead; list order, 'other' one row, deleted left out", async () => {
    const r = await get(w.ownerA, `sources${SOURCE_PERIOD}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.date).toBe("received");
    const rows = r.body.rows as Array<{ source: string; name: string; leads: number; jobs: number }>;
    expect(rows.map((x) => x.source)).toEqual(["phone_call", "website_form", "ad", "referral", "word_of_mouth", "yard_sign", "repeat_customer", "neighbor_of_rooftec_job", "city_permit_record", "canvass", "booking", "storm_opportunity", "other"]);
    const by = Object.fromEntries(rows.map((x) => [x.source, [x.leads, x.jobs]]));
    expect(by).toMatchObject({
      phone_call: [1, 1], // a1: received, and a job (an executed agreement)
      website_form: [2, 0], // s1 and s2: still Leads; before, after and the deleted one are out
      referral: [1, 0], // b3: an approved, then voided quote and no agreement is a lead
      canvass: [1, 0], // sLost: retired before any quote, a lead
      yard_sign: [1, 0], // a project with only a draft quote is a lead
      ad: [1, 1], // received; an executed agreement later cancelled, the project retired: still a job
      other: [2, 0], // e1 (an accepted quote, no agreement) and s3 in one row, both leads
    });
    expect(rows.find((x) => x.source === "other")!.name).toBe("Other");
    expect(r.body.all).toEqual({ leads: 9, jobs: 2 }); // every project received, and the two sold among them
    expect(JSON.stringify(r.body)).not.toMatch(/Typed secret source|Another typed name/);
  });

  it("no answer carries a money key, a location, an id or a total", async () => {
    expect(["total", "receivedCents", "rate"].every((k) => AMOUNT_KEY.test(k))).toBe(true); // the pattern was read whole
    for (const path of [`quotes${QUOTE_PERIOD}`, "quotes", `retired${QUOTE_PERIOD}`, `sources${SOURCE_PERIOD}`]) {
      const body = (await get(w.ownerA, path)).body;
      const keys = keysIn(body);
      expect(keys.filter((k) => AMOUNT_KEY.test(k)), path).toEqual([]);
      expect(keys.filter((k) => /id$|address|lat|lng|location|email|rank|commission/i.test(k)), path).toEqual([]);
    }
  });

  it("refuses a bad period with 400 invalid on all three routes", async () => {
    for (const route of ["quotes", "retired", "sources"]) {
      for (const q of ["?from=2026-03-10", "?to=2026-03-10", "?from=2026-03-16&to=2026-03-10", "?from=2026-02-30&to=2026-03-31", "?from=03/10/2026&to=2026-03-16", "?from=&to=", "?from=2026-03-10&to=2026-03-16&from=2026-03-11"]) {
        const r = await get(w.ownerA, `${route}${q}`);
        expect(r.status, `${route}${q}`).toBe(400);
        expect(JSON.stringify(r.body), `${route}${q}`).toContain("invalid");
      }
    }
  });

  it("answers 403 to the Project manager, Sales, the General contractor and Crew, and 401 to nobody", async () => {
    for (const route of ["quotes", "retired", "sources"]) {
      for (const m of [pm, w.estimatorA, gc, w.crewA]) expect((await get(m, route)).status, `${route} ${m.email}`).toBe(403);
      expect((await get(null, route)).status).toBe(401);
    }
  });

  it("a stored Reports Read opens none of them for Sales", async () => {
    const set = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: w.estimatorA.membershipId, area: "reports", level: "read" });
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    expect((await w.request(w.estimatorA, "GET", "/api/me/access")).body.may.reports).toBe("read");
    for (const route of ["quotes", "retired", "sources"]) expect((await get(w.estimatorA, route)).status, route).toBe(403);
  });

  it("quotes: a job with two root versions approved on different days is dated by the first approval", async () => {
    const r = (await get(w.ownerA, `quotes${QUOTE_PERIOD}`)).body;
    expect(r.all.approved).toBe(8); // "twice" (first approved 03-09, second 03-12) is not in the period
    const first = (await get(w.ownerA, "quotes?from=2026-03-09&to=2026-03-09")).body;
    expect(first.all).toMatchObject({ approved: 2, accepted: 0 }); // "twice" is counted on the day of its first approval, once, with "before" (03-09 23:59:59 CDT)
    const second = (await get(w.ownerA, "quotes?from=2026-03-12&to=2026-03-12")).body;
    expect(second.all).toMatchObject({ approved: 2, accepted: 2 }); // b1 and b2 only, not "twice"
  });

  it("quotes: an Owner viewing as a Sales member gets 403 (the preview is that person's own read)", async () => {
    const started = await w.request(w.ownerA, "POST", "/api/view-as", { membershipId: w.estimatorA.membershipId });
    expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
    try {
      for (const route of ["quotes", "retired", "sources"]) expect((await get(w.ownerA, route)).status, route).toBe(403);
    } finally {
      expect((await w.request(w.ownerA, "DELETE", "/api/view-as")).status).toBeLessThan(300);
    }
    expect((await get(w.ownerA, "quotes")).status).toBe(200);
  });

  it("quotes: a seller changed after approval moves the job to the current seller's row", async () => {
    const rowsOf = async () => Object.fromEntries(((await get(w.ownerA, `quotes${QUOTE_PERIOD}`)).body.byPerson as Array<{ name: string; approved: number; accepted: number }>).map((x) => [x.name, [x.approved, x.accepted]]));
    expect(await rowsOf()).toMatchObject({ alpha: [0, 0], bravo: [3, 2] });
    const moved = await w.request(w.ownerA, "POST", `/api/projects/${ids.b1!}/sold-by`, { userId: alpha.userId }); // b1: approved and accepted
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    try {
      expect(await rowsOf()).toMatchObject({ alpha: [1, 1], bravo: [2, 1] });
    } finally {
      expect((await w.request(w.ownerA, "POST", `/api/projects/${ids.b1!}/sold-by`, { userId: bravo.userId })).status).toBe(200);
    }
  });

  it("the database enums and the domain lists agree: every lead_source is in LEAD_SOURCES and every retirement_reason in RETIREMENT_REASONS", async () => {
    const values = async (type: string) => (await w.pool.query<{ v: string }>(`select unnest(enum_range(null::${type}))::text as v`)).rows.map((r) => r.v);
    expect((await values("lead_source")).sort()).toEqual(Object.keys(LEAD_SOURCES).sort());
    expect((await values("retirement_reason")).sort()).toEqual(Object.keys(RETIREMENT_REASONS).sort());
  });
});
