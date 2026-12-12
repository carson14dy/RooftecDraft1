import { percent } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { executedAt } from "./payment-api-helpers";
import { addPrices, key, ODD_PRICES, oneSection, syntheticFull } from "./quote-helpers";
import { setS49 } from "./agreement-helpers";

// A48a R2: margin by job over HTTP (payment.read, Owner/Admin only). Synthetic. Every expectation is worked by hand below.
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
    expect(body.jobs.map((j: Row) => j.jobId).sort()).toEqual([known, estimated, costUnknown, negative].sort());
    expect(Object.keys(body)).toEqual(["jobs"]);
  });

  it("refuses every role but Owner/Admin (403)", async () => {
    // The internal-cost grant is not tried: payment.read is by role alone, and no grant helper is used by the other A48a tests.
    for (const m of [pm, w.estimatorA, gc, w.crewA]) expect((await byJob(w, m)).status, m.email).toBe(403);
  });
});
