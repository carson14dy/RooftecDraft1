import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { effectiveEngineSettings, seamSettingsFor } from "../../server/settings";
import { withTenant } from "../../server/db";
import { createWorld, hasDatabase, newProject, type Member, type World } from "./helpers";
import { syntheticFull } from "./quote-helpers";

// A49: the Settings page's server side. Synthetic values only (example.test). Needs TEST_DATABASE_URL (PostgreSQL with PostGIS).
describe.skipIf(!hasDatabase)("A49: Settings server side", () => {
  let w: World;
  let admin: Member;
  let pm: Member;
  let gc: Member;
  let jobId: string;
  beforeAll(async () => {
    w = await createWorld();
    jobId = (await newProject(w, w.ownerA, "49 Settings St")).projectId;
    admin = await w.addMember(w.companyA, "owner_admin", "admin-a49@example.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a49@example.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a49@example.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const tenant = <T>(fn: (c: import("pg").PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);
  const everyone = () => [pm, gc, w.estimatorA, w.crewA];

  it("only the Owner or an Admin writes a company setting or an owner-only rate; every other role gets a 403 with a code", async () => {
    for (const m of everyone()) {
      const typed = await w.request(m, "PUT", "/api/settings/PRC-3", { value: "25.00" });
      expect([m.email, typed.status, typed.body.error]).toEqual([m.email, 403, expect.any(String)]);
      for (const id of ["LAB-2", "LAB-4"]) {
        const r = await w.request(m, "PUT", `/api/rates/${id}`, { value: id === "LAB-2" ? "6.00" : { rise: "12.00", inclusive: true } });
        expect([m.email, id, r.status, r.body.error]).toEqual([m.email, id, 403, "forbidden"]);
      }
      const legal = await w.request(m, "PUT", "/api/company/legal", { companyPhone: "605-555-0100" });
      expect([m.email, legal.status]).toEqual([m.email, 403]);
    }
    expect((await w.request(pm, "PATCH", "/api/company", { name: "Nope", revision: 1, laborWarrantyYears: 5 })).status).toBe(403);
    expect((await w.pool.query("select count(*)::int as n from setting_value")).rows[0].n).toBe(0);
    expect((await w.pool.query("select count(*)::int as n from company_legal_value where field like 'company_%'")).rows[0].n).toBe(0);
  });

  it("a role that does not see a price is refused it with a code; a role that sees it may set a custom price", async () => {
    const r = await w.request(gc, "PUT", "/api/rates/PRC-1", { value: "380.00" });
    expect([r.status, r.body.error]).toEqual([403, "forbidden"]);
    const ok = await w.request(pm, "PUT", "/api/rates/PRC-1", { value: "381.00" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect((await w.request(pm, "POST", "/api/rates/PRC-1/restore", {})).status).toBe(200);
  });

  it("a written rate is the value the quote and the clocks read next, history and restore included", async () => {
    const rate = async () => (await tenant((c) => effectiveEngineSettings(c, jobId))).basePerSquare.cash;
    const signed = await rate();
    expect((await w.request(w.ownerA, "PUT", "/api/rates/PRC-1", { value: "399.00" })).status).toBe(201);
    expect(await rate()).not.toEqual(signed);
    expect((await w.request(w.ownerA, "GET", "/api/company/rates")).body.custom).toContain("PRC-1");
    // The clocks' and test world's seam reads the same stored price on top of its own settings.
    const seam = syntheticFull("a49");
    const seamed = await tenant((c) => seamSettingsFor(seam)(c, jobId));
    expect(seamed.basePerSquare.cash).toEqual((await tenant((c) => effectiveEngineSettings(c, jobId))).basePerSquare.cash);
    expect(seamed.basePerSquare.insurance).toEqual(seam.basePerSquare.insurance);
    expect((await w.request(admin, "PUT", "/api/rates/PRC-1", { value: "400.00" })).status).toBe(201);
    const hist = await w.request(w.ownerA, "GET", "/api/settings/PRC-1/history");
    expect(hist.body.history.map((h: { value_after: string | null }) => h.value_after)).toEqual(["381.00", null, "399.00", "400.00"]);
    expect((await w.request(w.ownerA, "POST", "/api/rates/PRC-1/restore", {})).status).toBe(200);
    expect(await rate()).toEqual(signed);
    expect((await w.request(w.ownerA, "GET", "/api/settings/PRC-1/history")).body.history).toHaveLength(5);
    // A bad value is a 400 with a code.
    const bad = await w.request(w.ownerA, "PUT", "/api/rates/PRC-1", { value: "-1" });
    expect([bad.status, bad.body.error]).toEqual([400, "invalid"]);
  });

  it("a typed company setting is stored with history and cleared; a signed line refuses it with a code", async () => {
    const eff = async () => JSON.stringify(await tenant((c) => effectiveEngineSettings(c, jobId)), (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    const before = await eff();
    const set = await w.request(admin, "PUT", "/api/settings/PRC-3", { value: "25.00" });
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    expect(await eff()).not.toBe(before);
    expect((await w.request(w.ownerA, "PUT", "/api/settings/PRC-3", { value: null })).status).toBe(201);
    expect(await eff()).toBe(before);
    const rows = (await w.request(w.ownerA, "GET", "/api/settings/PRC-3/history")).body.history;
    expect(rows.map((r: { value: string | null }) => r.value)).toEqual(["25.00", null]);
    const signed = await w.request(w.ownerA, "PUT", "/api/settings/CLK-1", { value: "x" });
    expect([signed.status, signed.body.error]).toEqual([409, "signed_wins"]);
  });

  it("the company's phone and email round-trip with history, are Owner/Admin writes, and do not make the legal identity 'full'", async () => {
    const legal = () => w.request(w.ownerA, "GET", "/api/company/legal");
    expect((await legal()).body.contacts).toEqual({ companyPhone: null, companyEmail: null });
    const put = await w.request(admin, "PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" });
    expect(put.status, JSON.stringify(put.body)).toBe(201);
    expect(put.body.contacts).toEqual({ companyPhone: "605-555-0100", companyEmail: "office@example.test" });
    expect((await w.request(w.ownerA, "PUT", "/api/company/legal", { companyEmail: "front@example.test" })).status).toBe(201);
    const after = (await legal()).body;
    expect(after.contacts).toEqual({ companyPhone: "605-555-0100", companyEmail: "front@example.test" });
    expect(after.history.filter((h: { field: string }) => h.field === "company_email").map((h: { text: string }) => h.text)).toEqual(["office@example.test", "front@example.test"]);
    expect((await w.request(pm, "GET", "/api/company/legal")).status).toBe(200);
    expect(after.values.businessForm).toBeNull(); // contacts are not the identity block
    expect((await w.request(w.ownerA, "PUT", "/api/company/legal", { companyEmail: "not-an-email" })).body.error).toBe("invalid");
    expect((await w.request(w.ownerA, "PUT", "/api/company/legal", { companyPhone: "call me" })).status).toBe(400);
    // At least 7 digits: the character set alone lets punctuation and "x" through.
    for (const bad of ["-------", "xxxxxxx", "( ) + .", "123-456", "+1 (605) 55"]) expect((await w.request(w.ownerA, "PUT", "/api/company/legal", { companyPhone: bad })).status, bad).toBe(400);
    expect((await w.request(w.ownerA, "PUT", "/api/company/legal", { companyPhone: "+1 (605) 555-0100 x12" })).status).toBe(201);
    expect((await w.request(w.ownerA, "PUT", "/api/company/legal", { companyEmail: null })).body.contacts.companyEmail).toBeNull();
    const stored = await tenant(async (c) => (await import("../../server/settings")).storedLegal(c));
    expect(stored.full).toBe(false);
  });

  it("licence numbers are null (the page's Not set) until entered, then read back, and a clear returns them to Not set", async () => {
    const co = async () => (await w.request(w.ownerA, "GET", "/api/company")).body;
    const first = await co();
    expect([first.city_license_no, first.excise_license_no]).toEqual([null, null]);
    const set = await w.request(w.ownerA, "PATCH", "/api/company", { name: first.name, revision: first.revision, cityLicenseNo: "CL-49-TEST", exciseLicenseNo: "EX-49-TEST" });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect([set.body.city_license_no, set.body.excise_license_no]).toEqual(["CL-49-TEST", "EX-49-TEST"]);
    const cleared = await w.request(w.ownerA, "PATCH", "/api/company", { name: set.body.name, revision: set.body.revision, cityLicenseNo: null, exciseLicenseNo: null });
    expect([cleared.body.city_license_no, cleared.body.excise_license_no]).toEqual([null, null]);
  });

  it("the labor warranty reads Not set with the offered 5 (and 10) and stores nothing; after the first entry it reads 5 years", async () => {
    const read = () => w.request(w.ownerA, "GET", "/api/company/labor-warranty");
    const first = await read();
    expect(first.body).toMatchObject({ years: null, display: "Not set", suggestion: { defaultYears: 5, otherYears: 10 } });
    expect((await w.pool.query("select labor_warranty_years as y from company where id = $1", [w.companyA])).rows[0].y).toBeNull();
    for (const m of everyone()) expect((await w.request(m, "GET", "/api/company/labor-warranty")).status, m.email).toBe(403);
    const co = (await w.request(w.ownerA, "GET", "/api/company")).body;
    for (const years of [0, 100, 5.5, "5"]) expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.name, revision: co.revision, laborWarrantyYears: years })).status, String(years)).toBe(400);
    expect((await read()).body.years).toBeNull();
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.name, revision: co.revision, laborWarrantyYears: 5 })).status).toBe(200);
    expect((await read()).body).toMatchObject({ years: 5, display: "5 years" });
  });

  it("the revenue switch needs its confirm, and only the Owner or an Admin reaches it", async () => {
    const no = await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "project_manager", on: true });
    expect([no.status, no.body.error]).toEqual([400, "confirm_required"]);
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "project_manager", on: true, confirmed: false })).status).toBe(400);
    expect((await w.request(pm, "POST", "/api/company/revenue-switch", { role: "project_manager", on: true, confirmed: true })).status).toBe(403);
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "project_manager", on: true, confirmed: true })).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "project_manager", on: false })).status).toBe(200);
  });

  it("the history rows name who made each change (created_by) to the Owner or an Admin only; the company's phone and email stay readable by every office role", async () => {
    const legalHistory = (m: Member) => w.request(m, "GET", "/api/company/legal");
    const owner = await legalHistory(w.ownerA);
    expect(owner.body.history.length).toBeGreaterThan(0);
    expect(owner.body.history.every((h: Record<string, unknown>) => "created_by" in h)).toBe(true);
    const rateOwner = await w.request(w.ownerA, "GET", "/api/settings/PRC-1/history");
    expect(rateOwner.body.history.length).toBeGreaterThan(0);
    expect(rateOwner.body.history.every((h: Record<string, unknown>) => "created_by" in h)).toBe(true);
    for (const m of [pm, gc]) {
      const l = await legalHistory(m);
      expect([m.email, l.status]).toEqual([m.email, 200]);
      expect(l.body.contacts.companyEmail, m.email).toBe(owner.body.contacts.companyEmail);
      expect(l.body.history, m.email).toHaveLength(owner.body.history.length);
      expect(l.body.history.some((h: Record<string, unknown>) => "created_by" in h), m.email).toBe(false);
    }
    const rate = await w.request(pm, "GET", "/api/settings/PRC-1/history");
    expect(rate.status).toBe(200);
    expect(rate.body.history).toHaveLength(rateOwner.body.history.length);
    expect(rate.body.history.some((h: Record<string, unknown>) => "created_by" in h)).toBe(false);
  });
});
