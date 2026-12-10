import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { STEP_GROUPS, STEPS } from "@rooftec/domain";
import { deriveStep, type QuoteState, type StageState } from "@rooftec/domain/server";
import { buildRoof, hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, type ExecutedAt, paymentApiWorld } from "./payment-api-helpers";
import { oneSection, prepared } from "./quote-helpers";

// A27a: the Pipeline page's list on real data: GET /api/pipeline. Synthetic data only.
// Readings (2026-12-10): mine = sold_by or accountable_user_id is the viewer; wait = a version in state draft; overdue = due before the
// company's local today; held = a stage in state held.
describe.skipIf(!hasDatabase)("A27a: pipeline list", () => {
  let w: World;
  let jaran: Member;
  let gabe: Member;
  let gabes: ExecutedAt;
  let elis: ExecutedAt;
  const ids: Record<"sold" | "acc" | "overdue" | "held" | "wait" | "plain", string> = {} as never;
  const get = (m: Member | null, q = "") => w.request(m, "GET", `/api/pipeline${q}`);
  type Row = { id: string; step: string; nextActionDue: string; lastActivityAt: string; flags: Record<string, boolean>; contractCents?: number | null; contractWord?: string; amountsWithheld?: true };
  const seeded = (rows: Row[]) => rows.filter((r) => Object.values(ids).includes(r.id)).map((r) => r.id);
  const idOf = (v: string) => Object.entries(ids).find(([, x]) => x === v)![0];

  beforeAll(async () => {
    w = await paymentApiWorld("a27a");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    gabes = await executedAt(w, "10000.00");
    elis = await executedAt(w, "12000.00");
    for (const k of ["sold", "acc", "overdue", "held", "plain"] as const) ids[k] = (await newProject(w, w.ownerA, `${k} Pipe Rd`)).projectId;
    const built = await buildRoof(w, w.ownerA, "wait Pipe Rd", oneSection("2200", "6.00"), w.ownerA);
    ids.wait = built.projectId;
    await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "9000.00" } });
    // Neutral baseline for every job of company A, then each seed's own facts.
    await w.pool.query("update project set sold_by = null, accountable_user_id = $2, next_action_due = '2099-01-09' where company_id = $1", [w.companyA, w.crewA.userId]);
    const set = (id: string, sql: string, p: unknown[] = []) => w.pool.query(`update project set ${sql} where id = $1`, [id, ...p]);
    await set(ids.sold, "sold_by = $2, next_action_due = '2099-01-05'", [gabe.userId]);
    await set(ids.acc, "accountable_user_id = $2, next_action_due = '2099-01-03'", [gabe.userId]);
    await set(ids.overdue, "next_action_due = '2000-01-01'");
    await set(ids.held, "next_action_due = '2099-01-04'");
    await set(ids.wait, "next_action_due = '2099-01-02'");
    await set(ids.plain, "next_action_due = '2099-01-06'");
    await set(gabes.projectId, "sold_by = $2", [gabe.userId]);
    const stage = (await w.request(w.ownerA, "GET", `/api/projects/${ids.held}`)).body.stages.find((s: { key: string }) => s.key === "inspection");
    const held = await w.request(w.ownerA, "POST", `/api/projects/${ids.held}/stages/inspection`, { state: "held", revision: stage.revision });
    expect(held.status, JSON.stringify(held.body)).toBe(200);
    // The last-activity order: the newest write is the first row of "last".
    for (const id of [ids.acc, ids.plain, ids.sold, ids.overdue, ids.wait, ids.held]) {
      await set(id, "next_action = 'Touch'");
      await new Promise((r) => setTimeout(r, 15));
    }
  }, 240_000);
  afterAll(async () => {
    await w?.close();
  });

  it("the body is rows, steps, chips and today (the company's local date)", async () => {
    const r = await get(w.ownerA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(["chips", "rows", "steps", "today"]);
    expect(r.body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.keys(r.body.chips).sort()).toEqual(["all", "held", "mine", "overdue", "wait"]);
    expect(r.body.chips.all).toBe(r.body.rows.length);
    expect(r.body.rows.map((x: Row) => x.id)).toEqual(expect.arrayContaining(Object.values(ids)));
    expect((await get(w.crewA)).status).toBe(403);
    expect((await get(null)).status).toBe(401);
    expect((await get(w.ownerA, "?chip=nope")).status).toBe(400);
    expect((await get(w.ownerA, "?sort=nope")).status).toBe(400);
    expect((await get(w.ownerA, "?step=nope")).status).toBe(400);
  });

  it("each chip filters to the jobs its reading names, and the chip counts are taken before the filter", async () => {
    const all = await get(w.ownerA);
    const of = async (m: Member, chip: string) => (await get(m, `?chip=${chip}`)).body.rows as Row[];
    expect(seeded(await of(w.ownerA, "overdue"))).toEqual([ids.overdue]);
    expect(seeded(await of(w.ownerA, "wait"))).toEqual([ids.wait]);
    expect(seeded(await of(w.ownerA, "held"))).toEqual([ids.held]);
    expect((await of(gabe, "mine")).map((r) => r.id).sort()).toEqual([ids.sold, ids.acc, gabes.projectId].sort());
    // The Owner is neither seller nor accountable on any seeded job.
    expect(await of(w.ownerA, "mine")).toEqual([]);
    for (const chip of ["overdue", "wait", "held"]) {
      const r = await get(w.ownerA, `?chip=${chip}`);
      expect(r.body.rows.every((x: Row) => x.flags[chip]), chip).toBe(true);
      expect(r.body.chips).toEqual(all.body.chips);
      expect(r.body.chips[chip]).toBe(r.body.rows.length);
    }
    const g = await get(gabe, "?chip=mine");
    expect(g.body.chips.mine).toBe(3);
    expect(g.body.chips.all).toBe(all.body.chips.all);
    // Overdue is judged against the company's local date.
    const od = all.body.rows.filter((x: Row) => x.flags.overdue).map((x: Row) => x.id);
    expect(od).toEqual(all.body.rows.filter((x: Row) => x.nextActionDue < all.body.today).map((x: Row) => x.id));
    expect(od).toContain(ids.overdue);
    // The step filter narrows the rows only.
    const inspection = await get(w.ownerA, "?step=inspection");
    expect(inspection.body.rows.map((x: Row) => x.id)).toContain(ids.held);
    expect(inspection.body.rows.every((x: Row) => x.step === "inspection")).toBe(true);
    expect(inspection.body.chips).toEqual(all.body.chips);
  });

  it("each sort orders the rows: due date, last activity, step", async () => {
    const due = (await get(w.ownerA, "?sort=due")).body.rows as Row[];
    expect((await get(w.ownerA)).body.rows.map((r: Row) => r.id)).toEqual(due.map((r) => r.id));
    expect(due.map((r) => r.nextActionDue)).toEqual(due.map((r) => r.nextActionDue).sort());
    expect(seeded(due).map(idOf)).toEqual(["overdue", "wait", "acc", "held", "sold", "plain"]);

    const last = (await get(w.ownerA, "?sort=last")).body.rows as Row[];
    expect(last.map((r) => r.lastActivityAt)).toEqual(last.map((r) => r.lastActivityAt).sort().reverse());
    expect(seeded(last).map(idOf)).toEqual(["held", "wait", "overdue", "sold", "plain", "acc"]);

    const step = (await get(w.ownerA, "?sort=step")).body.rows as Row[];
    const at = (r: Row) => STEPS.indexOf(r.step as never);
    expect(step.map(at)).toEqual(step.map(at).sort((a, b) => a - b));
    for (const s of new Set(step.map((r) => r.step))) {
      const same = step.filter((r) => r.step === s).map((r) => r.nextActionDue);
      expect(same, s).toEqual([...same].sort());
    }
    expect(step.find((r) => r.id === ids.held)!.step).toBe("inspection");
  });

  it("the strip's counts equal the step function over the jobs, and equal the Dashboard strip for the same person", async () => {
    const { rows } = await w.pool.query<{ id: string; retired: string | null; stages: Record<string, StageState>; quotes: QuoteState[]; completions: string[] }>(
      `select p.id, case when p.status = 'retired' then p.retirement_reason::text end as retired,
         (select coalesce(json_object_agg(s.stage_key, s.state), '{}') from project_stage_status s where s.project_id = p.id) as stages,
         (select coalesce(array_agg(distinct v.state::text), '{}') from estimate_version v where v.project_id = p.id) as quotes,
         (select coalesce(array_agg(distinct r.kind), '{}') from completion_record r where r.project_id = p.id) as completions
       from project p where p.company_id = $1 and p.deleted_at is null`,
      [w.companyA],
    );
    const want = rows.map((r) => deriveStep({ stages: r.stages, quoteStates: r.quotes, physicalComplete: r.completions.includes("physical"), closed: r.completions.includes("closed"), retiredReason: r.retired }));
    const owner = await get(w.ownerA);
    for (const g of STEP_GROUPS) {
      const got = owner.body.steps.groups.find((x: { key: string }) => x.key === g.key);
      for (const s of g.steps) expect(got.steps.find((x: { step: string }) => x.step === s).jobs, s).toBe(want.filter((x) => x === s).length);
    }
    expect(owner.body.rows.map((r: Row) => r.step).sort()).toEqual(want.filter((s) => s !== "lost-dead" && s !== "follow-up").sort());
    for (const m of [w.ownerA, gabe, jaran]) {
      const mine = await get(m);
      const dash = await w.request(m, "GET", "/api/home/pipeline");
      expect(dash.status).toBe(200);
      expect(mine.body.steps.groups, m.email).toEqual(dash.body.groups);
    }
  });

  it("another company's jobs never appear or count", async () => {
    const b = await newProject(w, w.ownerB, "1 Other Pipe St");
    const a = await get(w.ownerA);
    expect(a.body.rows.map((r: Row) => r.id)).not.toContain(b.projectId);
    const bs = await get(w.ownerB);
    expect(bs.body.rows.map((r: Row) => r.id)).toEqual([b.projectId]);
    expect(bs.body.chips.all).toBe(1);
    expect(bs.body.steps.groups.flatMap((g: { steps: Array<{ jobs: number }> }) => g.steps).reduce((n: number, s: { jobs: number }) => n + s.jobs, 0)).toBe(1);
    expect(a.body.steps.groups.flatMap((g: { steps: Array<{ jobs: number }> }) => g.steps).reduce((n: number, s: { jobs: number }) => n + s.jobs, 0)).toBe((await w.pool.query("select count(*)::int as n from project where company_id = $1 and deleted_at is null", [w.companyA])).rows[0].n);
  });

  it("a job's amount is its own figure; a withheld amount is absent, never null or 0; nothing is summed", async () => {
    const o = (await get(w.ownerA)).body.rows as Row[];
    const g = o.find((r) => r.id === gabes.projectId)!;
    expect(g.contractCents).toBe(Number(gabes.totalCents));
    expect(g).not.toHaveProperty("amountsWithheld");
    expect(o.find((r) => r.id === ids.plain)).toMatchObject({ contractCents: null, contractWord: "unknown" });
    // Sales: the figure on their own job only.
    const s = (await get(gabe)).body.rows as Row[];
    expect(s.find((r) => r.id === gabes.projectId)!.contractCents).toBe(Number(gabes.totalCents));
    const other = s.find((r) => r.id === elis.projectId)!;
    expect(other.amountsWithheld).toBe(true);
    expect(other).not.toHaveProperty("contractCents");
    expect(other).not.toHaveProperty("contractWord");
    const keys = (v: unknown, out: string[] = []): string[] => {
      if (Array.isArray(v)) v.forEach((x) => keys(x, out));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); keys(x, out); }
      return out;
    };
    expect(keys((await get(w.ownerA)).body).filter((k) => /^(total|sum|revenue|pipelineTotal|companyTotal|paidTotal|outstanding)/i.test(k))).toEqual([]);
  });

  it("the General contractor sees every job with no amount, and moves one only between Materials and Closeout", async () => {
    const owner = (await get(w.ownerA)).body;
    const gc = await get(jaran);
    expect(gc.status, JSON.stringify(gc.body)).toBe(200);
    expect(gc.body.rows.map((r: Row) => r.id)).toEqual(owner.rows.map((r: Row) => r.id));
    for (const r of gc.body.rows as Row[]) {
      expect(Object.keys(r).filter((k) => /contract|cents|price|total/i.test(k)), r.id).toEqual([]);
      expect(r.amountsWithheld).toBe(true);
    }
    const proj = (await w.request(jaran, "GET", `/api/projects/${ids.plain}`)).body;
    const rev = (key: string) => proj.stages.find((s: { key: string }) => s.key === key).revision;
    const refused = await w.request(jaran, "POST", `/api/projects/${ids.plain}/stages/inspection`, { state: "in_progress", revision: rev("inspection") });
    expect(refused.status).toBe(403);
    expect(refused.body.error).toBe("forbidden");
    expect(typeof refused.body.message).toBe("string");
    const ok = await w.request(jaran, "POST", `/api/projects/${ids.plain}/stages/materials`, { state: "in_progress", revision: rev("materials") });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await get(jaran)).body.rows.find((r: Row) => r.id === ids.plain).step).toBe("materials");
  });

  it("Sales are refused a move past Agreement (and every other stage move)", async () => {
    const proj = (await w.request(gabe, "GET", `/api/projects/${gabes.projectId}`)).body;
    const stage = proj.stages.find((s: { key: string }) => s.key === "materials");
    const r = await w.request(gabe, "POST", `/api/projects/${gabes.projectId}/stages/materials`, { state: "in_progress", revision: stage.revision });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ error: "forbidden" });
    const untouched = (await w.request(w.ownerA, "GET", `/api/projects/${gabes.projectId}`)).body.stages.find((s: { key: string }) => s.key === "materials");
    expect(untouched.state).toBe("not_started");
    expect((await get(w.ownerA)).body.rows.find((x: Row) => x.id === gabes.projectId).step).toBe("agreement");
  });
});
