import { percent } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { executedAt } from "./payment-api-helpers";
import { addPrices, key, ODD_PRICES, oneSection, syntheticFull } from "./quote-helpers";
import { setS49 } from "./agreement-helpers";

// A48a R2: margin by job over HTTP (payment.read and cost.read; Owner/Admin by default). Synthetic. Every expectation is worked by hand below.
// Contract 10,000.00; excise 2.5%; overhead 10% of the direct costs.

const cost = (w: World, projectId: string, over: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/projects/${projectId}/cost-entries`, { idempotencyKey: key("cost"), ...over });
const permit = (w: World, projectId: string, body: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, ...body });
const byJob = (w: World, m: Member = w.ownerA) => w.request(m, "GET", "/api/margin/by-job");
type Row = { jobId: string; jobNumber: string; contractCents: string | null; directCostCents: string | null; exciseCents: string | null; overheadCents: string | null; marginCents: string | null; margin: { known: boolean; cents: string | null; reason?: string } };
const rowOf = (body: { jobs: Row[] }, id: string) => body.jobs.find((j) => j.jobId === id);

async function world(tag: string, over: Parameters<typeof syntheticFull>[1]): Promise<World> {
  const w = await createWorld({ engineSettings: syntheticFull(tag, over) });
  await addPrices(w, w.ownerA, ODD_PRICES);
  await setS49(w);
  return w;
}

describe.skipIf(!hasDatabase)("A48a: margin by job, MNY-4 and PRC-5 unset", () => {
  let w: World;
  let job: string;
  beforeAll(async () => {
    w = await world("a48am-unset", { overhead: null });
    job = (await executedAt(w, "10000.00")).projectId;
    expect((await cost(w, job, { lineKey: "labor", state: "paid", amount: "6000.00" })).status).toBe(201);
    expect((await permit(w, job, { permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);
  }, 240_000);
  afterAll(async () => w?.close());

  it("every job's margin is unknown with the MNY-4 and PRC-5 reasons, never 0; the known parts still read", async () => {
    const r = await byJob(w);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = rowOf(r.body, job)!;
    expect(row.contractCents).toBe("1000000");
    expect(row.directCostCents).toBe("600000");
    expect(row.exciseCents).toBeNull();
    expect(row.overheadCents).toBeNull();
    expect(row.marginCents).toBeNull();
    expect(row.margin.known).toBe(false);
    expect(row.margin.reason).toContain("MNY-4");
    expect(row.margin.reason).toContain("PRC-5");
    expect(JSON.stringify(row.margin)).not.toMatch(/"cents":"0"/);
  });
});

describe.skipIf(!hasDatabase)("A48a: margin by job, MNY-4 and PRC-5 set", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let known: string;
  let costUnknown: string;
  let negative: string;
  let deleted: string;
  let noAgreement: string;
  let estimated: string;
  let otherEst: string;
  let mixed: string;
  let cbOrig: string;
  let cbJob: string;
  beforeAll(async () => {
    w = await world("a48am-set", { excise: { rate: percent("2.5"), includeInBase: false } });
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");

    // Labor 6,000.00 paid and a 125.00 permit fee: direct 6,125.00.
    known = (await executedAt(w, "10000.00")).projectId;
    expect((await cost(w, known, { lineKey: "labor", state: "paid", amount: "6000.00" })).status).toBe(201);
    expect((await permit(w, known, { permitRequired: "yes", status: "pulled", authority: "Synthetic City", fee: "125.00" })).status).toBe(201);

    // Review round 1: the only cost line is an estimated labor line (no permit needed). It is moved up to committed and then paid in the tests.
    estimated = (await executedAt(w, "10000.00")).projectId;
    expect((await cost(w, estimated, { lineKey: "labor", state: "estimated", amount: "4000.00" })).status).toBe(201);
    expect((await permit(w, estimated, { permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);

    // Review round 2: another job's estimated entry must not touch this job's margin (`known` above stays known).
    otherEst = (await executedAt(w, "10000.00")).projectId;
    expect((await cost(w, otherEst, { lineKey: "labor", state: "estimated", amount: "2000.00" })).status).toBe(201);
    expect((await permit(w, otherEst, { permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);

    // Review round 2: one line key with an estimated entry (4,000.00) and then a committed entry (3,500.00): the line counts at committed.
    mixed = (await executedAt(w, "10000.00")).projectId;
    expect((await cost(w, mixed, { lineKey: "labor", state: "estimated", amount: "4000.00" })).status).toBe(201);
    expect((await cost(w, mixed, { lineKey: "labor", state: "committed", amount: "3500.00" })).status).toBe(201);
    expect((await permit(w, mixed, { permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);

    // Review round 2: a callback. The original job is fully known; the callback job posts an estimated cost to it in the test.
    // The callback link is set with triggers off (as the deleted job below): the closeout path that makes a real callback is not this test's subject.
    const orig = await executedAt(w, "10000.00");
    cbOrig = orig.projectId;
    expect((await cost(w, cbOrig, { lineKey: "labor", state: "paid", amount: "3000.00" })).status).toBe(201);
    expect((await permit(w, cbOrig, { permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);
    cbJob = (await buildRoof(w, w.ownerA, "98 Synthetic Callback Way", oneSection("2200", "6.00"), w.ownerA)).projectId;
    const link = await w.pool.connect();
    try {
      await link.query("set session_replication_role = replica");
      await link.query("update project set callback_of_project_id = $2, callback_of_version_id = $3 where id = $1", [cbJob, cbOrig, orig.versionId]);
    } finally {
      await link.query("reset session_replication_role");
      link.release();
    }

    // No cost recorded at all: the direct cost is unknown.
    costUnknown = (await executedAt(w, "10000.00")).projectId;

    // Labor 11,000.00 on a 10,000.00 contract, no permit: a loss.
    negative = (await executedAt(w, "10000.00")).projectId;
    expect((await cost(w, negative, { lineKey: "labor", state: "paid", amount: "11000.00" })).status).toBe(201);
    expect((await permit(w, negative, { permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);

    // Deleted job (forced with triggers off, as in the receivables test: an executed job cannot be retired).
    const eDel = await executedAt(w, "10000.00");
    deleted = eDel.projectId;
    const forced = await w.pool.connect();
    try {
      await forced.query("set session_replication_role = replica");
      await forced.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [deleted, w.ownerA.userId]);
    } finally {
      await forced.query("reset session_replication_role");
      forced.release();
    }

    // A job whose agreement was never executed.
    noAgreement = (await buildRoof(w, w.ownerA, "99 Synthetic Margin Way", oneSection("2200", "6.00"), w.ownerA)).projectId;
  }, 300_000);
  afterAll(async () => w?.close());

  it("a job with every cost known: 10,000.00 - 250.00 excise - 6,125.00 direct - 612.50 overhead = 3,012.50", async () => {
    const r = await byJob(w);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = rowOf(r.body, known)!;
    expect(row.contractCents).toBe("1000000");
    expect(row.directCostCents).toBe("612500");
    expect(row.exciseCents).toBe("25000");
    expect(row.overheadCents).toBe("61250");
    expect(row.marginCents).toBe("301250");
    expect(row.margin).toEqual({ known: true, cents: "301250" });
    expect(row.jobNumber).toMatch(/\d/);
  });

  it("a job with a cost unknown: the margin is unknown with the reason, the excise still reads", async () => {
    const row = rowOf((await byJob(w)).body, costUnknown)!;
    expect(row.directCostCents).toBeNull();
    expect(row.marginCents).toBeNull();
    expect(row.margin.known).toBe(false);
    expect(row.margin.reason).toBeTruthy();
    expect(row.exciseCents).toBe("25000");
  });

  it("a counted cost line still estimated: the direct cost and the margin are unknown with that reason; committed or paid, they are known", async () => {
    const reason = "margin unknown: a cost is still estimated";
    const row = rowOf((await byJob(w)).body, estimated)!;
    expect(row.contractCents).toBe("1000000");
    expect(row.exciseCents).toBe("25000");
    expect(row.directCostCents).toBeNull();
    expect(row.overheadCents).toBeNull();
    expect(row.marginCents).toBeNull();
    expect(row.margin).toEqual({ known: false, cents: null, reason });
    // The same line committed at 4,000.00: direct 4,000.00, overhead 400.00, margin 10,000 - 250 - 4,000 - 400 = 5,350.00.
    expect((await cost(w, estimated, { lineKey: "labor", state: "committed", amount: "4000.00" })).status).toBe(201);
    const committed = rowOf((await byJob(w)).body, estimated)!;
    expect(committed.directCostCents).toBe("400000");
    expect(committed.margin).toEqual({ known: true, cents: "535000" });
    // Paid: the same figures.
    expect((await cost(w, estimated, { lineKey: "labor", state: "paid", amount: "4000.00" })).status).toBe(201);
    const paid = rowOf((await byJob(w)).body, estimated)!;
    expect(paid.directCostCents).toBe("400000");
    expect(paid.margin).toEqual({ known: true, cents: "535000" });
  });

  it("a loss reads as a negative margin: 10,000.00 - 250.00 - 11,000.00 - 1,100.00 = -2,350.00", async () => {
    const row = rowOf((await byJob(w)).body, negative)!;
    expect(row.marginCents).toBe("-235000");
  });

  it("leaves out a deleted job and a job with no executed agreement; there is no company sum", async () => {
    const body = (await byJob(w)).body;
    expect(rowOf(body, deleted)).toBeUndefined();
    expect(rowOf(body, noAgreement)).toBeUndefined();
    expect(body.jobs.map((j: Row) => j.jobId).sort()).toEqual([known, estimated, costUnknown, negative, otherEst, mixed, cbOrig].sort());
    expect(Object.keys(body)).toEqual(["jobs"]);
  });

  it("another job's estimated entry does not make this job's margin unknown", async () => {
    const body = (await byJob(w)).body;
    expect(rowOf(body, otherEst)!.margin).toEqual({ known: false, cents: null, reason: "margin unknown: a cost is still estimated" });
    expect(rowOf(body, known)!.margin).toEqual({ known: true, cents: "301250" });
    expect(rowOf(body, negative)!.margin.known).toBe(true);
  });

  it("a line with an estimated entry and a committed entry for the same line key counts at committed: 10,000.00 - 250.00 - 3,500.00 - 350.00 = 5,900.00", async () => {
    const row = rowOf((await byJob(w)).body, mixed)!;
    expect(row.directCostCents).toBe("350000");
    expect(row.margin).toEqual({ known: true, cents: "590000" });
  });

  it("a callback's estimated cost posted to the original job leaves the original's margin unknown", async () => {
    expect(rowOf((await byJob(w)).body, cbOrig)!.margin).toEqual({ known: true, cents: "645000" }); // 10,000 - 250 - 3,000 - 300
    const posted = await cost(w, cbJob, { lineKey: "callback-labor", state: "estimated", amount: "75.00", postsToProjectId: cbOrig });
    expect(posted.status, JSON.stringify(posted.body)).toBe(201);
    const row = rowOf((await byJob(w)).body, cbOrig)!;
    expect(row.directCostCents).toBeNull();
    expect(row.margin).toEqual({ known: false, cents: null, reason: "margin unknown: a cost is still estimated" });
    expect(rowOf((await byJob(w)).body, cbJob)).toBeUndefined();
  });

  it("refuses every role but Owner/Admin (403) while nothing is stored for them", async () => {
    for (const m of [pm, w.estimatorA, gc, w.crewA]) expect((await byJob(w, m)).status, m.email).toBe(403);
  });

  // Review round 2: a stored Payments Read opens payment.read for Sales (the Estimator role), the Project manager and the General contractor,
  // so receivables open for them; margin is Owner/Admin only (round 3: permit fee and profit), whatever is stored or granted.
  it("a stored Payments Read opens receivables but not margin, with or without the internal-cost grant", async () => {
    const store = (m: Member) => w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: m.membershipId, area: "payments", level: "read" });
    const grant = async (m: Member, on: boolean) => {
      const row = (await w.request(w.ownerA, "GET", "/api/members")).body.find((x: { user_id: string }) => x.user_id === m.userId);
      const patched = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: row.role, internalCostGrant: on, readinessGrant: false, historyConfirmGrant: false, revision: row.revision });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    };
    const recv = (m: Member) => w.request(m, "GET", "/api/receivables/by-job");

    // The internal-cost grant alone does not open margin (payment.read still refuses).
    await grant(w.estimatorA, true);
    expect((await byJob(w, w.estimatorA)).status).toBe(403);
    expect((await recv(w.estimatorA)).status).toBe(403);

    for (const m of [gc, pm, w.estimatorA]) expect((await store(m)).status, m.email).toBe(201);

    // General contractor: Payments Read only. Receivables open, with no company sum (the switch is off); margin is refused.
    const gcRec = await recv(gc);
    expect(gcRec.status, JSON.stringify(gcRec.body)).toBe(200);
    expect(gcRec.body).not.toHaveProperty("outstandingTotal");
    expect((await w.request(gc, "GET", "/api/receivables/unpaid-by-age")).status).toBe(200);
    const gcMargin = await byJob(w, gc);
    expect(gcMargin.status).toBe(403);
    expect(gcMargin.body.error).toBe("forbidden");

    // Project manager: Payments Read reads receivables, not margin, and the internal-cost grant does not open it (review round 3: margin holds the
    // permit fee and a profit, which are the Owner's and an Admin's).
    expect((await recv(pm)).status).toBe(200);
    expect((await byJob(w, pm)).status).toBe(403);
    await grant(pm, true);
    const pmMargin = await byJob(w, pm);
    expect(pmMargin.status, JSON.stringify(pmMargin.body)).toBe(403);
    expect(pmMargin.body.error).toBe("forbidden");
    expect((await recv(pm)).status).toBe(200);

    // Sales (Estimator role): Payments Read and the grant still read receivables, not margin; the grant off again changes nothing.
    expect((await recv(w.estimatorA)).status).toBe(200);
    const salesMargin = await byJob(w, w.estimatorA);
    expect(salesMargin.status, JSON.stringify(salesMargin.body)).toBe(403);
    await grant(w.estimatorA, false);
    expect((await byJob(w, w.estimatorA)).status).toBe(403);
    expect((await recv(w.estimatorA)).status).toBe(200);

    // Crew has no stored change at all: still refused.
    expect((await byJob(w, w.crewA)).status).toBe(403);
  });
});
