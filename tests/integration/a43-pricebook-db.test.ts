import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import { storedValues } from "../../server/settings";
import { syntheticFull } from "./quote-helpers";

// A43 T1: the price import record, imported custom prices, the standing price and the role-limited views.
// Synthetic data only; the file name and fingerprint below are invented.
const SHA = "a".repeat(64);
describe.skipIf(!hasDatabase)("A43: the pricebook in the database", () => {
  let w: World;
  let gc: Member;
  let pm: Member;
  let sales: Member;
  let salesGrant: Member;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a43") });
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a43@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a43@company-a.test");
    sales = w.estimatorA;
    salesGrant = await w.addMember(w.companyA, "estimator", "sales-grant-a43@company-a.test");
    await w.pool.query("update membership set internal_cost_grant = true where id = $1", [salesGrant.membershipId]);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const sql = (m: Member, s: string, p: unknown[] = []) => asMember(w, m, (c) => attemptWithMessage(c, s, p));
  const importRow = (sha: string) => ["insert into price_import (company_id, file_name, sha256, rows_read, rows_saved, rows_refused, rows_skipped) values (app_company_id(), 'synthetic.csv', $1, 3, 2, 1, 0)", [sha]] as unknown as [string, unknown[]];

  it("records an import once per fingerprint, append-only, for people who change prices; never Crew", async () => {
    expect(await sql(w.ownerA, ...importRow(SHA))).toBe("no error");
    for (const m of [gc, salesGrant]) expect(await sql(m, ...importRow(SHA)), m.email).toBe("no error");
    for (const m of [sales, w.crewA]) expect(await sql(m, ...importRow(SHA))).toMatch(/^42501:/);
    await asMember(w, w.ownerA, (c) => c.query(...importRow(SHA)));
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, ...importRow(SHA)))).toMatch(/^23505:/);
    expect(await sql(w.ownerA, "update price_import set file_name = 'x'")).toMatch(/^42501:/);
    expect(await sql(w.ownerA, "insert into price_import (company_id, file_name, sha256, rows_read, rows_saved, rows_refused, rows_skipped) values (app_company_id(), 'f', $1, 1, 2, 0, 0)", ["b".repeat(64)])).toMatch(/^23514:/);
  });

  it("an imported custom price needs its import row, fills only a labor price, and LAB-5 may carry a custom price", async () => {
    const imp = (await w.pool.query("select id from price_import where company_id = $1 and sha256 = $2", [w.companyA, SHA])).rows[0].id;
    const ins = "insert into custom_rate (company_id, constant_id, value_after, source, price_import_id) values (app_company_id(), $1, '10.00', $2, $3)";
    expect(await sql(w.ownerA, ins, ["LAB-1", "imported", imp])).toBe("no error");
    expect(await sql(w.ownerA, ins, ["LAB-1", "imported", null])).toMatch(/^23514:/);
    expect(await sql(w.ownerA, ins, ["LAB-1", "typed", imp])).toMatch(/^23514:/);
    for (const id of ["LAB-2", "LAB-4", "PRC-1", "PRC-2"]) expect(await sql(w.ownerA, ins, [id, "imported", imp]), id).toMatch(/^23514:/);
    expect(await sql(w.ownerA, ins, ["LAB-5", "typed", null])).toBe("no error");
    for (const id of ["LAB-7", "MAT-2"]) expect(await sql(w.ownerA, ins, [id, "typed", null]), id).toMatch(/^23514:/);
    expect(await sql(gc, ins, ["LAB-3", "imported", imp])).toBe("no error");
  });

  it("who writes a custom price: the General contractor labor only, a Project manager customer rates, Sales labor only with the grant, Crew none", async () => {
    const ins = "insert into custom_rate (company_id, constant_id, value_after) values (app_company_id(), $1, '11.00')";
    expect(await sql(gc, ins, ["LAB-1"])).toBe("no error");
    expect(await sql(gc, ins, ["PRC-1"])).toMatch(/^42501:/);
    expect(await sql(gc, ins, ["LAB-2"])).toMatch(/^42501:/);
    expect(await sql(pm, ins, ["PRC-2"])).toBe("no error");
    expect(await sql(pm, ins, ["LAB-1"])).toMatch(/^42501:/); // no cost grant
    expect(await sql(salesGrant, ins, ["LAB-1"])).toBe("no error");
    expect(await sql(salesGrant, ins, ["PRC-1"])).toMatch(/^42501:/); // Sales propose a customer rate
    for (const id of ["PRC-1", "LAB-1"]) expect(await sql(sales, ins, [id]), id).toMatch(/^42501:/);
    expect(await sql(w.crewA, ins, ["LAB-1"])).toMatch(/^42501:/);
  });

  it("the General contractor writes a supplier price; Crew and Sales without the grant do not", async () => {
    const product = (await w.pool.query("insert into product (company_id, recipe_line, name, package_unit) select $1, 'shingles', 'Synthetic bundle', 'bundle' returning id", [w.companyA])).rows[0].id;
    const ins = "insert into price_event (company_id, product_id, kind, price_cents, source, observed_at, store_label, entered_by) values (app_company_id(), $1, 'observed', 1234, 'store web listing', now(), 'West store', app_user_id())";
    expect(await sql(gc, ins, [product])).toBe("no error");
    expect(await sql(salesGrant, ins, [product])).toBe("no error");
    for (const m of [sales, w.crewA]) expect(await sql(m, ins, [product])).toMatch(/^42501:/);
    await asMember(w, w.ownerA, (c) => c.query(ins, [product]));
    const seen = async (m: Member) => asMember(w, m, async (c) => (await c.query("select price_cents::text as p, source from price_event_visible")).rows);
    expect((await seen(gc))[0]).toEqual({ p: "1234", source: "store web listing" });
    expect((await seen(sales))[0]).toEqual({ p: null, source: null });
    expect(await seen(w.crewA)).toEqual([]);
  });

  it("the standing price is Owner/Admin only to write and to read", async () => {
    const ins = "insert into standing_price (company_id, label, amount_cents) values (app_company_id(), 'Synthetic standing line', null)";
    expect(await sql(w.ownerA, ins)).toBe("no error");
    for (const m of [gc, pm, sales, salesGrant, w.crewA]) expect(await sql(m, ins)).toMatch(/^42501:/);
    await asMember(w, w.ownerA, (c) => c.query(ins));
    expect(await asMember(w, w.ownerA, async (c) => (await c.query("select 1 from standing_price_visible")).rowCount)).toBe(1);
    for (const m of [gc, pm, sales, salesGrant, w.crewA]) expect(await asMember(w, m, async (c) => (await c.query("select 1 from standing_price_visible")).rowCount), m.email).toBe(0);
    expect(await sql(w.ownerA, "select 1 from standing_price")).toMatch(/^42501:/);
  });

  it("hides customer base rates from the General contractor and Crew, and shows labor rows to the General contractor", async () => {
    await asMember(w, w.ownerA, (c) => c.query("insert into custom_rate (company_id, constant_id, value_after) values (app_company_id(), 'PRC-1', '400.00'), (app_company_id(), 'LAB-3', '12.00')"));
    const ids = (m: Member) => asMember(w, m, async (c) => (await c.query("select distinct constant_id from custom_rate_visible order by 1")).rows.map((r) => r.constant_id));
    expect(await ids(w.ownerA)).toContain("PRC-1");
    expect(await ids(sales)).toContain("PRC-1");
    expect(await ids(pm)).toContain("PRC-1");
    expect(await ids(gc)).not.toContain("PRC-1");
    expect(await ids(gc)).toContain("LAB-3");
    expect(await ids(w.crewA)).toEqual([]);
    // The Owner gives the General contractor the Customer amounts area: he sees them again.
    await w.pool.query("insert into member_permission (company_id, membership_id, area, level, created_by) values ($1, $2, 'amounts', 'read', $3)", [w.companyA, gc.membershipId, w.ownerA.userId]);
    expect(await ids(gc)).toContain("PRC-1");
  });

  it("two companies: company B's custom rate, standing price and supplier price never reach company A, in the views, the settings route, the rates engine and the count", async () => {
    // Company B's own rows, written with the owner's rights as a migration would, so only the views' own company filter stands between the companies.
    const productB = (await w.pool.query("insert into product (company_id, recipe_line, name, package_unit) values ($1, 'shingles', 'Synthetic B bundle', 'bundle') returning id", [w.companyB])).rows[0].id;
    await w.pool.query("insert into custom_rate (company_id, constant_id, value_after, created_by) values ($1, 'LAB-1', '999.00', $2), ($1, 'PRC-1', '888.00', $2)", [w.companyB, w.ownerB.userId]);
    await w.pool.query("insert into standing_price (company_id, label, amount_cents, created_by) values ($1, 'Synthetic B standing', 777700, $2)", [w.companyB, w.ownerB.userId]);
    await w.pool.query("insert into price_event (company_id, product_id, kind, price_cents, source, observed_at, store_label, entered_by) values ($1, $2, 'observed', 666600, 'store web listing', now(), 'West store', $3)", [w.companyB, productB, w.ownerB.userId]);
    for (const m of [w.ownerA, gc, pm, sales, salesGrant]) {
      const seen = await asMember(w, m, async (c) => ({
        rates: (await c.query("select company_id, value_after from custom_rate_visible")).rows,
        standing: (await c.query("select company_id from standing_price_visible")).rows,
        events: (await c.query("select company_id, price_cents::text as p from price_event_visible")).rows,
      }));
      for (const rows of Object.values(seen)) expect(rows.every((r: { company_id: string }) => r.company_id === w.companyA), m.email).toBe(true);
      expect(JSON.stringify(seen), m.email).not.toMatch(/999\.00|888\.00|666600/);
    }
    // The route: company A's settings, rates and engine inputs never carry B's prices.
    for (const path of ["/api/settings", "/api/company/rates", "/api/rates/LAB-1/history"]) {
      const r = await w.request(w.ownerA, "GET", path);
      expect(JSON.stringify(r.body), path).not.toMatch(/999\.00|888\.00/);
    }
    const stored = await asMember(w, w.ownerA, (c) => storedValues(c));
    expect(stored.custom["LAB-1"]).not.toBe("999.00");
    expect(stored.custom["PRC-1"]).not.toBe("888.00");
    // Company B still reads its own rows (the filter is the acting company, not a blanket refusal).
    const own = await asMember(w, w.ownerB, async (c) => ({
      rates: (await c.query("select constant_id from custom_rate_visible order by 1")).rows.map((r) => r.constant_id),
      standing: (await c.query("select 1 from standing_price_visible")).rowCount,
    }));
    expect(own).toEqual({ rates: ["LAB-1", "PRC-1"], standing: 1 });
    // A restore check with no acting member counts the company's own rows only: company A's count is never company B's, and a stranger's is zero.
    const count = async (company: string, view: string) =>
      (await w.pool.connect().then(async (c) => {
        try {
          await c.query("begin");
          await c.query("set local role rooftec_app");
          await c.query("select set_config('app.company_id', $1, true)", [company]);
          return Number((await c.query(`select count(*) as n from ${view}`)).rows[0].n);
        } finally {
          await c.query("rollback").catch(() => undefined);
          c.release();
        }
      })) as number;
    expect(await count(w.companyB, "custom_rate_visible")).toBe(2);
    expect(await count(w.companyB, "standing_price_visible")).toBe(1);
    expect(await count("00000000-0000-0000-0000-000000000000", "custom_rate_visible")).toBe(0);
    expect(await count("00000000-0000-0000-0000-000000000000", "standing_price_visible")).toBe(0);
  });
});
