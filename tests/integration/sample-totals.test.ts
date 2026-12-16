import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";

// Sample job (migration 310, docs/briefs/sample2-missoula-job.md, T3): a sample project stays out of money totals and exports unless the
// request asks includeSample=1, and its payloads say sample:true. The sample job here is a synthetic executed job whose tag is set with the
// sample_fixed trigger switched off in the test's own database (the sample-creation API is another ticket's); every value is synthetic.

const SPLIT = { deposit: "3000.00", progress: "4000.00", final: "3000.00" };

describe.skipIf(!hasDatabase)("T3: a sample job is out of totals and exports by default", () => {
  let w: World;
  let real: { projectId: string; agreementId: string; jobNumber: string };
  let sample: { projectId: string; agreementId: string; jobNumber: string };
  let day: string;

  const csvRows = (text: string) => text.split("\r\n").filter((l) => l !== "");
  const num = async (id: string) => `P-${(await w.pool.query<{ n: number }>("select job_number as n from project where id = $1", [id])).rows[0]!.n}`;

  beforeAll(async () => {
    w = await paymentApiWorld("t3sample", { paymentSeams: { simulatedProvider: true } });
    day = await today(w);
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true })).status).toBe(200);
    const made = [];
    for (const amount of ["10000.00", "20000.00"]) {
      const e = await executedAt(w, amount);
      expect((await postSchedule(w, e.agreementId, amount === "10000.00" ? SPLIT : { deposit: "6000.00", progress: "8000.00", final: "6000.00" })).status).toBe(201);
      expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
      expect((await pay(w, e.agreementId, settled(amount === "10000.00" ? "3000.00" : "6000.00", "deposit", day))).status).toBe(201);
      made.push({ projectId: e.projectId, agreementId: e.agreementId, jobNumber: "" });
    }
    real = made[0]!;
    sample = made[1]!;
    await w.pool.query("alter table project disable trigger project_sample_fixed");
    await w.pool.query("update project set sample = true where id = $1", [sample.projectId]);
    await w.pool.query("alter table project enable trigger project_sample_fixed");
    real.jobNumber = await num(real.projectId);
    sample.jobNumber = await num(sample.projectId);
  }, 300_000);
  afterAll(async () => w?.close());

  const cpa = async (extra = "") => {
    const r = await w.request(w.ownerA, "GET", `/api/reports/cpa-export.csv?from=2000-01-01&to=2999-12-31${extra}`);
    expect(r.status, String(r.body)).toBe(200);
    return r.body as string;
  };

  it("the CPA export (cash and accrual) leaves the sample job's payments out unless includeSample=1", async () => {
    for (const basis of ["", "&basis=accrual"]) {
      const off = await cpa(basis);
      const on = await cpa(`${basis}&includeSample=1`);
      expect(off, basis).not.toContain("600000");
      expect(on, basis).toContain("600000");
      expect(csvRows(on).length, basis).toBeGreaterThan(csvRows(off).length);
      expect(off, basis).toContain("300000");
    }
  });

  it("receivables by job leave the sample job out unless includeSample=1", async () => {
    const ids = async (q: string) => ((await w.request(w.ownerA, "GET", `/api/receivables/by-job${q}`)).body.jobs as Array<{ jobId: string }>).map((j) => j.jobId);
    expect(await ids("")).toEqual([real.projectId]);
    expect((await ids("?includeSample=1")).sort()).toEqual([real.projectId, sample.projectId].sort());
  });

  it("the count reports leave the sample job out unless includeSample=1; jobs in lists are not filtered", async () => {
    const leads = async (q: string) => (await w.request(w.ownerA, "GET", `/api/counts/sources${q}`)).body.all.leads as number;
    const total = (await w.pool.query<{ n: number }>("select count(*)::int as n from project where deleted_at is null")).rows[0]!.n;
    expect(await leads("?includeSample=1")).toBe(total);
    expect(await leads("")).toBe(total - 1);
    const list = await w.request(w.ownerA, "GET", "/api/projects");
    expect(list.body.map((p: { id: string }) => p.id)).toContain(sample.projectId);
  });

  it("the Index CSV leaves the sample job out unless includeSample=1; the Index list shows it with sample:true", async () => {
    const off = (await w.request(w.ownerA, "GET", "/api/index/jobs.csv")).body as string;
    const on = (await w.request(w.ownerA, "GET", "/api/index/jobs.csv?includeSample=1")).body as string;
    expect(off).toContain(real.jobNumber);
    expect(off).not.toContain(sample.jobNumber);
    expect(on).toContain(sample.jobNumber);
    const list = await w.request(w.ownerA, "GET", "/api/index/jobs");
    const rows = list.body.rows as Array<{ projectId: string; sample: boolean }>;
    expect(rows.find((r) => r.projectId === sample.projectId)?.sample).toBe(true);
    expect(rows.find((r) => r.projectId === real.projectId)?.sample).toBe(false);
  });

  it("the project payloads say sample", async () => {
    for (const [p, want] of [[sample, true], [real, false]] as const) {
      expect((await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}`)).body.sample).toBe(want);
      expect((await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/overview`)).body.sample).toBe(want);
      expect((await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/summary`)).body.sample).toBe(want);
    }
    const board = await w.request(w.ownerA, "GET", "/api/pipeline");
    const rows = board.body.rows as Array<{ id: string; sample: boolean }>;
    expect(rows.find((r) => r.id === sample.projectId)?.sample).toBe(true);
    expect(rows.find((r) => r.id === real.projectId)?.sample).toBe(false);
  });
});
