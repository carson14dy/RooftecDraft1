import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { describeDatabase } from "../../server/reconcile";
import { settleCityRuns } from "../../server/city-data";
import { permitFeature, permitNumber, recordedLayers, syntheticParcels } from "./city-synthetic";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// A15c: the role table of plan 1.4i, cell by cell, in the route and in the database, and the backup's facts. Every value is synthetic.
//
//                                  Owner Admin PM   Sales GC   Crew
//   permit facts                   yes   yes   yes  yes   yes  (saved line only)
//   owner names, owner occupied    yes   yes   yes  yes   no   no
//   owner's mailing address        yes   yes   no   no    no   no
//   a permit's contractor name     yes   yes   no   no    no   no
//   refresh, upload, change a tag  yes   yes   no   no    no   no

describe.skipIf(!hasDatabase)("A15c: the 1.4i role table in the route and in the database", () => {
  let w: World;
  let admin: Member;
  let pm: Member;
  let gc: Member;
  let sales: Member;
  let seats: Array<{ name: string; m: Member; facts: boolean; owner: boolean; priv: boolean }>;
  const N = permitNumber(1);
  let parcelId = "";
  const SECRETS = { owner: /SYNTHETIC OWNER/, mailing: /Example Mailing|Samplecity/, contractor: /SYNTHETIC ROOFING/ };

  beforeAll(async () => {
    const layers = recordedLayers([permitFeature(1), permitFeature(2)], syntheticParcels(3));
    w = await createWorld({ city: layers.deps });
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    sales = w.estimatorA;
    seats = [
      { name: "Owner", m: w.ownerA, facts: true, owner: true, priv: true },
      { name: "Admin", m: admin, facts: true, owner: true, priv: true },
      { name: "Project manager", m: pm, facts: true, owner: true, priv: false },
      { name: "Sales", m: sales, facts: true, owner: true, priv: false },
      { name: "General contractor", m: gc, facts: true, owner: false, priv: false },
      { name: "Crew", m: w.crewA, facts: false, owner: false, priv: false },
    ];
    for (const layer of ["permits", "parcels"]) {
      expect((await w.request(w.ownerA, "POST", "/api/city/refresh", { layer })).status).toBe(202);
      await settleCityRuns();
    }
    parcelId = (await w.pool.query("select parcel_id from city_parcel order by parcel_id limit 1")).rows[0].parcel_id;
  }, 120_000);
  afterAll(async () => w?.close());

  describe("in the route", () => {
    it("permit facts: the four office roles, never Crew; the contractor name to the Owner and an Admin alone", async () => {
      for (const s of seats) {
        const r = await w.request(s.m, "GET", `/api/city/permits/${N}`);
        if (!s.facts) {
          expect(r.status, s.name).toBe(403);
          expect(JSON.stringify(r.body)).not.toMatch(SECRETS.contractor);
          continue;
        }
        expect(r.status, s.name).toBe(200);
        expect(r.body.permit).toMatchObject({ permitNumber: N, permitType: "Residential Building", status: "Finaled" });
        expect(r.body.permit.tag, s.name).toBeTruthy();
        expect("contractorName" in r.body.permit, `${s.name} contractor`).toBe(s.priv);
        if (!s.priv) expect(JSON.stringify(r.body), s.name).not.toMatch(SECRETS.contractor);
        const list = await w.request(s.m, "GET", "/api/city/permits?address=101%20Synthetic");
        expect(list.status, s.name).toBe(200);
        expect(SECRETS.contractor.test(JSON.stringify(list.body)), `${s.name} list`).toBe(s.priv);
      }
    });

    it("owner names and the owner-occupied status: the Owner, an Admin, the Project manager and Sales; the mailing address: the Owner and an Admin", async () => {
      for (const s of seats) {
        const r = await w.request(s.m, "GET", `/api/city/parcels/${parcelId}`);
        const text = JSON.stringify(r.body);
        if (!s.facts) {
          expect(r.status, s.name).toBe(403);
          expect(text).not.toMatch(SECRETS.owner);
          continue;
        }
        expect(r.status, s.name).toBe(200);
        expect(r.body.parcel.parcelId).toBe(parcelId);
        expect("ownerNames" in r.body.parcel, `${s.name} owner names`).toBe(s.owner);
        expect("ownerOccupied" in r.body.parcel, `${s.name} occupied`).toBe(s.owner);
        expect(SECRETS.owner.test(text), `${s.name} owner text`).toBe(s.owner);
        expect("mailingAddress" in r.body.parcel, `${s.name} mailing`).toBe(s.priv);
        expect(SECRETS.mailing.test(text), `${s.name} mailing text`).toBe(s.priv);
        // The search answers the same tiers.
        const list = JSON.stringify((await w.request(s.m, "GET", `/api/city/parcels?tag=${parcelId}`)).body);
        expect(SECRETS.owner.test(list), `${s.name} search owner`).toBe(s.owner);
        expect(SECRETS.mailing.test(list), `${s.name} search mailing`).toBe(s.priv);
      }
      const owner = (await w.request(w.ownerA, "GET", `/api/city/parcels/${parcelId}`)).body.parcel;
      expect(owner.ownerNames).toEqual(expect.arrayContaining([expect.stringContaining("SYNTHETIC OWNER ONE")]));
      expect(["Owner occupied", "Not owner occupied"]).toContain(owner.ownerOccupied);
    });

    it("refresh, upload and a tag change: the Owner and an Admin alone (a valid request reaches its own check; every other seat is refused first)", async () => {
      const upload = (m: Member) => fetch(`${w.baseURL}/api/city/export-uploads`, { method: "POST", headers: { origin: w.baseURL, "content-type": "text/csv", cookie: m.cookie }, body: "nothing,here\n1,2\n" });
      for (const s of seats) {
        const allowed = s.name === "Owner" || s.name === "Admin";
        const want = allowed ? 400 : 403;
        expect((await w.request(s.m, "POST", "/api/city/refresh", {})).status, `${s.name} refresh`).toBe(want);
        expect((await upload(s.m)).status, `${s.name} upload`).toBe(want);
        expect((await w.request(s.m, "POST", `/api/city/permits/${N}/tag`, { tag: "nothing" })).status, `${s.name} tag`).toBe(want);
        expect((await w.request(s.m, "GET", "/api/city/status")).status, `${s.name} status`).toBe(allowed ? 200 : 403);
      }
      expect((await w.request(admin, "POST", `/api/city/permits/${N}/tag`, { tag: "Not roof" })).status).toBe(201);
    });

    it("a stored change that narrows Sales takes the owner names away in the route, and no stored change gives the General contractor or Crew a thing", async () => {
      expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "cityOwnerNames", level: "none" })).status).toBe(201);
      const r = await w.request(sales, "GET", `/api/city/parcels/${parcelId}`);
      expect(r.status).toBe(200);
      expect("ownerNames" in r.body.parcel).toBe(false);
      expect(JSON.stringify(r.body)).not.toMatch(SECRETS.owner);
      expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "cityOwnerNames", level: "read" })).status).toBe(201);
      for (const area of ["cityOwnerNames", "cityMailingContractor", "cityRefresh"]) {
        for (const role of ["general_contractor", "crew"]) expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role, area, level: "read" })).status, `${role} ${area}`).toBeGreaterThanOrEqual(400);
        expect((await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area, level: "read" })).status, `member ${area}`).toBeGreaterThanOrEqual(400);
      }
      expect(JSON.stringify((await w.request(gc, "GET", `/api/city/parcels/${parcelId}`)).body)).not.toMatch(SECRETS.owner);
    });
  });

  describe("in the database", () => {
    const rows = (m: Member, sql: string) => asMember(w, m, async (c) => (await c.query(sql)).rowCount);
    const cols = async (view: string) => (await w.pool.query("select column_name from information_schema.columns where table_name = $1", [view])).rows.map((r) => r.column_name as string);

    it("no role reads the stores themselves: the base tables have no grant for requests", async () => {
      for (const s of seats) for (const t of ["city_permit", "city_parcel", "city_source"]) await expect(rows(s.m, `select 1 from ${t}`), `${s.name} ${t}`).rejects.toThrow(/permission denied/);
    });

    it("each view answers the roles of its cell and no other (rows by role)", async () => {
      const cells: Array<{ view: string; roles: (s: (typeof seats)[number]) => boolean }> = [
        { view: "city_permit_facts", roles: (s) => s.facts },
        { view: "city_parcel_site", roles: (s) => s.facts },
        { view: "city_parcel_owner", roles: (s) => s.owner },
        { view: "city_permit_private", roles: (s) => s.priv },
        { view: "city_parcel_private", roles: (s) => s.priv },
        { view: "city_store_status", roles: (s) => s.priv },
      ];
      for (const cell of cells) for (const s of seats) expect(((await rows(s.m, `select 1 from ${cell.view}`)) ?? 0) > 0, `${s.name} ${cell.view}`).toBe(cell.roles(s));
    });

    it("the views leave out the columns a role may not read", async () => {
      expect(await cols("city_permit_facts")).not.toContain("contractor_name");
      expect(await cols("city_permit_facts")).not.toContain("raw");
      expect(await cols("city_permit_private")).toContain("contractor_name");
      expect(await cols("city_parcel_site")).not.toEqual(expect.arrayContaining(["owner_name1"]));
      expect(await cols("city_parcel_owner")).toEqual(expect.arrayContaining(["owner_name1", "owner_name2", "owner_occ_status"]));
      for (const c of ["own_address", "own_city", "own_state", "own_zip", "own_zip2", "raw"]) expect(await cols("city_parcel_owner"), c).not.toContain(c);
      expect(await cols("city_parcel_private")).toEqual(expect.arrayContaining(["own_address", "own_zip2"]));
      // A role asking for a column its view does not hold gets an error, not a null.
      await expect(rows(pm, "select contractor_name from city_permit_facts")).rejects.toThrow(/does not exist/);
      await expect(rows(gc, "select owner_name1 from city_parcel_site")).rejects.toThrow(/does not exist/);
      await expect(rows(sales, "select own_address from city_parcel_owner")).rejects.toThrow(/does not exist/);
    });

    it("no view and no route shows FORM_SIGNEDBY, LEGAL, FORM_COMMENTS or the raw record to any role", async () => {
      const views = (await w.pool.query("select table_name from information_schema.views where table_schema = 'public' and table_name like 'city\\_%'")).rows.map((r) => r.table_name as string);
      expect(views.sort()).toEqual(["city_export_upload_log", "city_parcel_owner", "city_parcel_private", "city_parcel_site", "city_permit_export_log", "city_permit_facts", "city_permit_private", "city_store_status"]);
      for (const v of views) expect(await cols(v), v).not.toEqual(expect.arrayContaining(["raw"]));
      for (const v of views) for (const c of ["form_signedby", "legal", "form_comments", "raw"]) expect(await cols(v), `${v}.${c}`).not.toContain(c);
      const HIDDEN = /SYNTHETIC STAFF NAME|SYNTHETIC ADDITION|synthetic comment|SYNTHETIC_EXTRA_FIELD|extra-1\b|"raw"|formSignedby|form_signedby|"legal"|formComments/i;
      for (const s of seats) {
        for (const path of [`/api/city/parcels/${parcelId}`, `/api/city/parcels?tag=${parcelId}`, `/api/city/permits/${N}`, "/api/city/permits?address=101%20Synthetic", "/api/city/status", "/api/city/export-uploads"]) {
          const r = await w.request(s.m, "GET", path);
          expect(JSON.stringify(r.body), `${s.name} ${path}`).not.toMatch(HIDDEN);
        }
      }
    });

    it("the two writing functions and the company tables refuse everyone but an active Owner/Admin, and a run that is not theirs", async () => {
      for (const s of seats.filter((x) => !x.priv)) {
        await expect(rows(s.m, "insert into city_permit_export (company_id, upload_id, line, permit_number, source) values (app_company_id(), gen_random_uuid(), 1, 'x', 'a source')"), s.name).rejects.toThrow(/only an active Owner\/Admin/);
        await expect(rows(s.m, "select * from city_store_permit_page('00000000-0000-4000-8000-000000000000'::uuid, '[]'::jsonb, 0, true, current_date)"), s.name).rejects.toThrow(/only an active Owner\/Admin/);
        await expect(rows(s.m, "insert into city_refresh_run (company_id, layer) values (app_company_id(), 'permits')"), s.name).rejects.toThrow(/only an active Owner\/Admin/);
      }
      // Even the Owner cannot write a store with SQL of their own.
      await expect(rows(w.ownerA, "insert into city_permit (permit_number, raw, data_as_of, source_line) values ('X', '{}', current_date, 'a source line here')")).rejects.toThrow(/permission denied/);
    });
  });

  describe("backup, restore and export", () => {
    it("the backup's facts cover both stores (the restore check compares their rows and hashes); the company export holds the four company tables (t9-export-restore checks every company table is exported)", async () => {
      const client = await w.pool.connect();
      try {
        const facts = await describeDatabase(client);
        expect(facts.tables.city_permit).toMatchObject({ rows: 2 });
        expect(facts.tables.city_parcel).toMatchObject({ rows: 3 });
        expect(facts.tables.city_source).toMatchObject({ rows: 2 });
        expect(facts.companyTables).toEqual(expect.arrayContaining(["city_tag_change", "city_refresh_run", "city_export_upload", "city_permit_export"]));
        expect(facts.companyTables).not.toContain("city_permit");
        expect(facts.rowLevelSecurity.city_tag_change).toBe("true/true/1");
        expect(facts.rowLevelSecurity.city_permit_export).toBe("true/true/1");
      } finally {
        client.release();
      }
    });
  });
});
