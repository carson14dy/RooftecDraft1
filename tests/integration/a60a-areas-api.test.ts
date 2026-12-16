import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AREA_TAGGED_TABLES } from "../../server/areas";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";

// A60a: service areas. Owner/Admin writes (area.manage, a fixed lock), every member reads; the default is one per company; an area
// that is the default or still carries a record is not deleted; a project keeps its area and rule set when the default moves.
// Every value is synthetic.
const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] };
const BILLINGS = { name: "Billings, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -108.5, lat: 45.78 }, zoom: 11, bbox: [-109, 45.5, -108, 46] };
const IN_MISSOULA = { lat: 46.872, lng: -113.994 };
const IN_BILLINGS = { lat: 45.78, lng: -108.5 };

describe.skipIf(!hasDatabase)("A60a: service areas API", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  const get = (m: Member | null, p: string) => w.request(m, "GET", p);
  const create = async (m: Member | null, body: unknown = MISSOULA) => w.request(m, "POST", "/api/areas", body);

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a60a@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a60a@company-a.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("a fresh company has no areas, and every member reads the (empty) list", async () => {
    for (const m of [w.ownerA, pm, w.estimatorA, gc, w.crewA]) {
      const r = await get(m, "/api/areas");
      expect(r.status, m.email).toBe(200);
      expect(r.body.areas).toEqual([]);
    }
    expect((await get(null, "/api/areas")).status).toBe(401);
  });

  it("refuses every writer but the Owner/Admin, and writes nothing", async () => {
    for (const m of [pm, w.estimatorA, gc, w.crewA]) {
      expect((await create(m)).status, m.email).toBe(403);
    }
    expect((await create(null)).status).toBe(401);
    expect((await w.pool.query("select count(*)::int as n from area where company_id = $1", [w.companyA])).rows[0].n).toBe(0);
  });

  let first: any;
  let second: any;
  it("creates an area: the first becomes the default, rules unknown; a second is not", async () => {
    const a = await create(w.ownerA);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    first = a.body.area;
    expect(first).toMatchObject({ name: "Missoula, MT", state: "MT", country: "US", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45], isDefault: true, ruleSetKey: null, dataRegionKey: "us-mt-missoula", revision: 1 });
    const b = await create(w.ownerA, BILLINGS);
    expect(b.status).toBe(201);
    second = b.body.area;
    expect(second.isDefault).toBe(false);
    expect((await create(w.ownerA, { ...BILLINGS, name: "billings, mt" })).status).toBe(409); // the name is unique per company, any case
  });

  it("lists to every member; only the holder of area.manage sees the row counts", async () => {
    for (const m of [pm, w.estimatorA, gc, w.crewA]) {
      const r = await get(m, "/api/areas");
      expect(r.status, m.email).toBe(200);
      expect(r.body.areas.map((x: any) => x.name)).toEqual(["Missoula, MT", "Billings, MT"]);
      expect(r.body.areas[0]).not.toHaveProperty("rowCount");
    }
    const o = await get(w.ownerA, "/api/areas");
    expect(o.body.areas.map((x: any) => x.rowCount)).toEqual([0, 0]);
  });

  it("never takes the rule set or the data region from a request", async () => {
    for (const extra of [{ ruleSetKey: "MT" }, { dataRegionKey: "us-mt-missoula" }, { isDefault: true }]) {
      const r = await create(w.ownerA, { ...BILLINGS, name: "Butte, MT", ...extra });
      expect(r.status, JSON.stringify(extra)).toBe(400);
      const p = await w.request(w.ownerA, "PATCH", `/api/areas/${second.id}`, { revision: second.revision, ...extra });
      expect(p.status, JSON.stringify(extra)).toBe(400);
    }
  });

  it("validates the fields", async () => {
    const bad: Array<Record<string, unknown>> = [
      { name: "" }, { name: "x".repeat(81) }, { state: "mt" }, { state: "MON" }, { timeZone: "Mars/Olympus" }, { timeZone: "" },
      { centre: { lon: 181, lat: 0 } }, { centre: { lon: 0, lat: -91 } }, { centre: { lon: "a", lat: 0 } }, { zoom: 23 }, { zoom: -1 },
      { bbox: [-108, 45.5, -109, 46] }, { bbox: [-109, 46, -108, 45.5] }, { bbox: [-109, 45.5, -108] },
      { centre: { lon: 0, lat: 0 } }, // outside the box
    ];
    for (const over of bad) {
      const r = await create(w.ownerA, { ...BILLINGS, name: "Valid Name, MT", ...over });
      expect(r.status, JSON.stringify(over)).toBe(400);
    }
    const missing: any = { ...BILLINGS };
    delete missing.zoom;
    expect((await create(w.ownerA, missing)).status).toBe(400);
    expect((await create(w.ownerA, { ...BILLINGS, name: "Odd, MT", colour: "red" })).status).toBe(400);
    expect((await w.pool.query("select count(*)::int as n from area where company_id = $1", [w.companyA])).rows[0].n).toBe(2);
  });

  it("edits an area with its revision; a stale revision is 409; a wrong id is 404", async () => {
    const r = await w.request(w.ownerA, "PATCH", `/api/areas/${second.id}`, { revision: second.revision, name: "Billings, Montana", zoom: 10 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.area).toMatchObject({ name: "Billings, Montana", zoom: 10, revision: second.revision + 1, state: "MT" });
    const stale = await w.request(w.ownerA, "PATCH", `/api/areas/${second.id}`, { revision: second.revision, name: "Stale" });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("stale_revision");
    second = r.body.area;
    const outside = await w.request(w.ownerA, "PATCH", `/api/areas/${second.id}`, { revision: second.revision, centre: { lon: 10, lat: 10 } });
    expect(outside.status).toBe(400); // the new centre is outside the kept box
    expect((await w.request(w.ownerA, "PATCH", `/api/areas/${second.id}`, { revision: second.revision })).status).toBe(400);
    for (const m of [pm, w.estimatorA, gc, w.crewA]) {
      expect((await w.request(m, "PATCH", `/api/areas/${second.id}`, { revision: second.revision, name: "Nope" })).status, m.email).toBe(403);
    }
    expect((await w.request(w.ownerA, "PATCH", "/api/areas/00000000-0000-4000-8000-000000000000", { revision: 1, name: "Ghost" })).status).toBe(404);
    expect((await w.request(w.ownerA, "PATCH", "/api/areas/not-an-id", { revision: 1, name: "Ghost" })).status).toBe(404);
  });

  it("keeps companies apart: company B cannot read, edit, default or delete A's area", async () => {
    expect((await get(w.ownerB, "/api/areas")).body.areas).toEqual([]);
    expect((await w.request(w.ownerB, "PATCH", `/api/areas/${first.id}`, { revision: first.revision, name: "Taken" })).status).toBe(404);
    expect((await w.request(w.ownerB, "POST", `/api/areas/${first.id}/default`, {})).status).toBe(404);
    expect((await w.request(w.ownerB, "DELETE", `/api/areas/${second.id}`)).status).toBe(404);
    // B makes an area with the same name: names are unique per company only.
    const b = await create(w.ownerB);
    expect(b.status).toBe(201);
    expect((await get(w.ownerA, "/api/areas")).body.areas).toHaveLength(2);
  });

  it("a project keeps its area and rule set when the default moves, and the pin is held by the database", async () => {
    // The first area has rules unknown; give the second a rule set as the migration owner (the API never does), then default it.
    await w.pool.query("update area set rule_set_key = 'SD' where id = $1", [second.id]);
    const { projectId, propertyId } = await newProject(w, w.ownerA, "1 Synthetic Area Way", IN_MISSOULA);
    const before = (await w.pool.query("select area_id, rule_set_key from project where id = $1", [projectId])).rows[0];
    expect(before).toEqual({ area_id: first.id, rule_set_key: null });

    const d = await w.request(w.ownerA, "POST", `/api/areas/${second.id}/default`, {});
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.area).toMatchObject({ id: second.id, isDefault: true, ruleSetKey: "SD" });
    const list = (await get(w.ownerA, "/api/areas")).body.areas;
    expect(list.filter((a: any) => a.isDefault).map((a: any) => a.id)).toEqual([second.id]);
    expect((await w.request(w.ownerA, "POST", `/api/areas/${second.id}/default`, {})).status).toBe(200); // already the default: no change

    const after = (await w.pool.query("select area_id, rule_set_key from project where id = $1", [projectId])).rows[0];
    expect(after).toEqual(before);
    await expect(w.pool.query("update project set rule_set_key = 'SD' where id = $1", [projectId])).rejects.toMatchObject({ code: "RT409" });
    // A job made now takes the area that holds its pin, not the default's; with no pin and no single area of its state, it has none (unknown).
    const later = await newProject(w, w.ownerA, "2 Synthetic Area Way", IN_BILLINGS);
    expect((await w.pool.query("select area_id, rule_set_key from project where id = $1", [later.projectId])).rows[0]).toEqual({ area_id: second.id, rule_set_key: "SD" });
    const nowhere = await newProject(w, w.ownerA, "2b Synthetic Area Way");
    expect((await w.pool.query("select area_id, rule_set_key from project where id = $1", [nowhere.projectId])).rows[0]).toEqual({ area_id: null, rule_set_key: null });
    for (const m of [pm, w.estimatorA, gc, w.crewA]) expect((await w.request(m, "POST", `/api/areas/${first.id}/default`, {})).status, m.email).toBe(403);
    expect(propertyId).toBeTruthy();
  });

  it("warns before deleting the default or an area that carries a record, and writes nothing; counts show it; an unused area goes", async () => {
    const del = (id: string, m: Member = w.ownerA) => w.request(m, "DELETE", `/api/areas/${id}`);
    const def = await del(second.id); // the default, holding a job
    expect([def.status, def.body.error]).toEqual([409, "acknowledge_required"]);
    expect(def.body.warnings.map((x: any) => x.key)).toEqual(["area.delete_default", "area.delete_moves_records"]);
    const used = await del(first.id); // holds the first project and its property
    expect([used.status, used.body.error]).toEqual([409, "acknowledge_required"]);
    expect(used.body.warnings.map((x: any) => x.key)).toEqual(["area.delete_moves_records"]);
    expect(used.body.warnings[0].values.counts).toMatchObject({ property: expect.any(Number), project: expect.any(Number) });
    expect((await get(w.ownerA, "/api/areas")).body.areas.map((a: any) => a.id)).toEqual(expect.arrayContaining([first.id, second.id]));
    const counts = (await get(w.ownerA, "/api/areas")).body.areas.find((a: any) => a.id === first.id).rowCount;
    expect(counts).toBeGreaterThanOrEqual(2);
    for (const m of [pm, w.estimatorA, gc, w.crewA]) expect((await del(first.id, m)).status, m.email).toBe(403);

    const spare = (await create(w.ownerA, { ...BILLINGS, name: "Spare, MT" })).body.area;
    const gone = await del(spare.id);
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect((await get(w.ownerA, "/api/areas")).body.areas.map((a: any) => a.id)).not.toContain(spare.id);
    expect((await del(spare.id)).status).toBe(404);
  });

  it("the foreign key stops a delete the list of tables would miss", async () => {
    const spare = (await create(w.ownerA, { ...BILLINGS, name: "Held, MT" })).body.area;
    // Move one property into the spare area as the migration owner: the count sees it, and the database's own key holds as well.
    const { propertyId } = await newProject(w, w.ownerA, "3 Synthetic Area Way");
    await w.pool.query("update property set area_id = $2 where id = $1", [propertyId, spare.id]);
    // ON DELETE RESTRICT: PostgreSQL 18 reports restrict_violation (23001), earlier versions foreign_key_violation (23503).
    await expect(w.pool.query("delete from area where id = $1", [spare.id])).rejects.toMatchObject({ code: expect.stringMatching(/^23(001|503)$/) });
    // The count sees the property, so the delete warns before it moves it (the database key stays as the backstop above).
    const r = await w.request(w.ownerA, "DELETE", `/api/areas/${spare.id}`);
    expect([r.status, r.body.error]).toEqual([409, "acknowledge_required"]);
  });

  it("a delete racing a change of default never leaves the company without a default", async () => {
    const defaults = async () => (await w.pool.query("select id from area where company_id = $1 and is_default", [w.companyA])).rows.map((r) => r.id as string);
    const keep = (await defaults())[0]!;
    for (let i = 0; i < 6; i++) {
      const racer = (await create(w.ownerA, { ...BILLINGS, name: `Racer ${i}, MT` })).body.area;
      const [d, del] = await Promise.all([w.request(w.ownerA, "POST", `/api/areas/${racer.id}/default`, {}), w.request(w.ownerA, "DELETE", `/api/areas/${racer.id}`)]);
      expect([200, 404], `default ${d.status} ${JSON.stringify(d.body)}`).toContain(d.status);
      expect([200, 404, 409], `delete ${del.status} ${JSON.stringify(del.body)}`).toContain(del.status);
      const now = await defaults();
      expect(now, `round ${i}`).toHaveLength(1);
      // Either the racer became the default and kept its row, or it was deleted first and the old default stands.
      const racerStill = (await w.pool.query("select 1 from area where id = $1", [racer.id])).rowCount === 1;
      expect(now[0] === racer.id ? racerStill : true).toBe(true);
      if (now[0] !== keep) expect((await w.request(w.ownerA, "POST", `/api/areas/${keep}/default`, {})).status).toBe(200);
      if (racerStill) expect((await w.request(w.ownerA, "DELETE", `/api/areas/${racer.id}`)).status).toBe(200);
    }
    expect(await defaults()).toEqual([keep]);
  });

  it("warns about a new time zone or state while a project uses the area, and writes nothing; the name, centre, zoom and box stay editable", async () => {
    const fresh = async (id: string) => (await get(w.ownerA, "/api/areas")).body.areas.find((a: any) => a.id === id);
    const patch = async (id: string, change: Record<string, unknown>) => w.request(w.ownerA, "PATCH", `/api/areas/${id}`, { revision: (await fresh(id)).revision, ...change });
    // `first` (Missoula) carries the first project.
    expect((await w.pool.query("select count(*)::int as n from project where area_id = $1", [first.id])).rows[0].n).toBeGreaterThan(0);
    for (const change of [{ timeZone: "America/Boise" }, { state: "WY" }, { timeZone: "America/Boise", state: "WY" }]) {
      const r = await patch(first.id, change);
      expect(r.status, JSON.stringify(change)).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      expect(r.body.warnings[0].key).toBe("area.zone_change_moves_job_days");
      expect(JSON.stringify(r.body)).toMatch(/time zone/);
    }
    const before = await fresh(first.id);
    expect(before).toMatchObject({ state: "MT", timeZone: "America/Denver" });
    // The same value again is not a change; the other fields edit freely.
    const ok = await patch(first.id, { timeZone: "America/Denver", state: "MT", name: "Missoula, Montana", zoom: 12, centre: { lon: -113.99, lat: 46.87 }, bbox: [-114.8, 45.9, -113.6, 48.5] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.area).toMatchObject({ name: "Missoula, Montana", zoom: 12, state: "MT", timeZone: "America/Denver" });
    // An area no project uses can change its zone and state.
    const spare = (await create(w.ownerA, { ...BILLINGS, name: "Zone, MT" })).body.area;
    const moved = await patch(spare.id, { timeZone: "America/Boise", state: "ID" });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body.area).toMatchObject({ timeZone: "America/Boise", state: "ID" });
    expect((await w.request(w.ownerA, "DELETE", `/api/areas/${spare.id}`)).status).toBe(200);
  });

  it("the list of counted tables is every table that carries area_id", async () => {
    const { rows } = await w.pool.query<{ table_name: string }>(
      "select table_name from information_schema.columns where table_schema = 'public' and column_name = 'area_id' order by table_name",
    );
    expect(rows.map((r) => r.table_name)).toEqual([...AREA_TAGGED_TABLES].sort());
  });
});

describe.skipIf(!hasDatabase)("A60a: bootstrap with and without an area", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
    process.env.DATABASE_URL = w.dbUrl; // bootstrapOwner reads the owner pool from here
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const areasOf = async (companyId: string) => (await w.pool.query("select name, state, time_zone, is_default, rule_set_key, centre_lon::float as lon, zoom::float as zoom from area where company_id = $1", [companyId])).rows;

  it("creates no area without --area", async () => {
    const { bootstrapOwner } = await import("../../server/app");
    const out = await bootstrapOwner({ company: "No Area Co", email: "boot-none@company-a.test", name: "None" });
    expect(await areasOf(out.companyId)).toEqual([]);
  });

  it("creates one default area, rules unknown, with --area", async () => {
    const { bootstrapOwner } = await import("../../server/app");
    const out = await bootstrapOwner({ company: "Area Co", email: "boot-area@company-a.test", name: "Area", area: MISSOULA });
    expect(await areasOf(out.companyId)).toEqual([{ name: "Missoula, MT", state: "MT", time_zone: "America/Denver", is_default: true, rule_set_key: null, lon: -113.994, zoom: 11.5 }]);
  });

  it("refuses a bad area before it makes the company", async () => {
    const { bootstrapOwner } = await import("../../server/app");
    const before = (await w.pool.query("select count(*)::int as n from company")).rows[0].n;
    await expect(bootstrapOwner({ company: "Bad Area Co", email: "boot-bad@company-a.test", name: "Bad", area: { ...MISSOULA, state: "montana" } })).rejects.toThrow(/state/);
    await expect(bootstrapOwner({ company: "Bad Zone Co", email: "boot-zone@company-a.test", name: "Bad", area: { ...MISSOULA, timeZone: "Mars/Olympus" } })).rejects.toThrow(/time zone/);
    expect((await w.pool.query("select count(*)::int as n from company")).rows[0].n).toBe(before);
  });
});

// Done gate: an ordinary new job from today's lead sheet (app/shell/lead-sheets/place.ts sends city Sioux Falls, state SD, with no point
// for a typed or City-located address) is pinned to Sioux Falls / SD while Missoula is the default, never left unknown.
describe.skipIf(!hasDatabase)("A60a: a job from the lead sheet's own payload", () => {
  let w: World;
  let sioux: string;
  beforeAll(async () => {
    w = await createWorld();
    // The two areas as migration 180 leaves them for a company: Sioux Falls with the SD rules, Missoula the default with rules unknown.
    const add = async (name: string, state: string, zone: string, box: number[], isDefault: boolean, rules: string | null) =>
      (await w.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key)
         values ($1, $2, $3, $4, ($5::float8 + $7::float8) / 2, ($6::float8 + $8::float8) / 2, 11.5, st_makeenvelope($5, $6, $7, $8, 4326), $9, $10) returning id`,
        [w.companyA, name, state, zone, ...box, isDefault, rules],
      )).rows[0].id as string;
    sioux = await add("Sioux Falls, SD", "SD", "America/Chicago", [-97.05, 43.35, -96.45, 43.75], false, "SD");
    await add("Missoula, MT", "MT", "America/Denver", [-114.75, 45.95, -113.65, 48.45], true, null);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const pinOf = async (projectId: string) => (await w.pool.query("select area_id, rule_set_key from project where id = $1", [projectId])).rows[0];

  it("a typed address (city Sioux Falls, state SD, no point) is pinned Sioux Falls / SD", async () => {
    const { projectId } = await newProject(w, w.ownerA, "10 Synthetic Lead Sheet Ave", { state: "SD" });
    expect(await pinOf(projectId)).toEqual({ area_id: sioux, rule_set_key: "SD" });
  });

  it("a census-geocoded address inside the Sioux Falls box is pinned Sioux Falls / SD", async () => {
    const { projectId } = await newProject(w, w.ownerA, "11 Synthetic Lead Sheet Ave", { state: "SD", lat: 43.545, lng: -96.73 });
    expect(await pinOf(projectId)).toEqual({ area_id: sioux, rule_set_key: "SD" });
  });
});
