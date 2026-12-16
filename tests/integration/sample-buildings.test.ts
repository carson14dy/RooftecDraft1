import { randomBytes, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { importStructures, insertStructures, type StructureRow } from "../../server/buildings/import";
import { settleCityRuns } from "../../server/city-data";
import { stormWalkList } from "../../server/canvass/walk-list";
import { ringOf } from "../../server/map/watched";
import { parcelFeature, permitFeature, recordedLayers } from "./city-synthetic";
import { createWorld, hasDatabase, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// Migration 311 (docs/briefs/sample2-culdesac.md, B1): sample buildings. The tag, the importer that never touches one, the tag a property, a
// project and a contact inherit, the readers that skip the City's records for one and pair storms by sample, and sample_purge() taking them.
// Every value is synthetic: the invented parcel and permit layers of city-synthetic.ts, invented people, the 555 phone range.

const REGION = "us-sd-sioux-falls";
const AT = { lng: -96.701, lat: 43.55 }; // inside the synthetic parcel; the sample and the real building both stand on it
const ring = (x: number, y: number, d = 0.0003): number[][] => [[x - d, y - d], [x - d, y + d], [x + d, y + d], [x + d, y - d], [x - d, y - d]];
const SAMPLE_DAY = "2026-06-10";
const REAL_DAY = "2026-06-11";
const at = (day: string) => `${day}T22:00:00Z`;

const row = (sourceId: string, lat: number, lng: number): StructureRow => ({
  sourceId, buildId: null, occupancy: "Residential", primaryUse: "Single Family Dwelling", secondaryUse: null, sqFeet: 1800, imageDate: null, productionDate: null,
  validation: null, lat, lng: undefined, lon: lng,
  footprint: { type: "Polygon", coordinates: [[[lng - 0.00005, lat - 0.00005], [lng - 0.00005, lat + 0.00005], [lng + 0.00005, lat + 0.00005], [lng + 0.00005, lat - 0.00005], [lng - 0.00005, lat - 0.00005]]] },
}) as StructureRow;

describe.skipIf(!hasDatabase)("311: sample buildings", () => {
  let w: World;
  let sampleId = "";
  let realId = "";
  let sampleSource = "";
  let realSource = "";
  const owner = () => w.ownerA;
  const asApp = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const key = (p: string) => `${p}-${randomBytes(6).toString("hex")}`;
  const codeOf = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      return e as { code?: string; message: string };
    }
  };

  /** The sample insert step as the cul-de-sac's Add will run it: the importer's own write path in a transaction with rooftec_sample.add on. */
  const addSample = async (rows: StructureRow[]) => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', 'on', true)");
      await insertStructures(c, rows, "sample-culdesac", new Date(), REGION, "sample");
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  };
  const idOf = async (source: string, sourceId: string) => (await w.pool.query<{ id: string }>("select id from building_index where source = $1 and source_id = $2", [source, sourceId])).rows[0]!.id;
  const storm = async (day: string, sample: boolean, inches: number, dLng = 0) => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', $1, true)", [sample ? "on" : "off"]);
      const r = await c.query<{ id: string }>(
        `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary, office)
         values ($1, 'spc_daily', $2, 'hail', $3, $4, 'in', st_setsrid(st_makepoint($5, $6), 4326)::geography, true, 'FSD') returning id`,
        [REGION, `spc_daily:s311:${randomUUID()}`, at(day), inches, AT.lng + dLng, AT.lat],
      );
      await c.query("commit");
      return r.rows[0]!.id;
    } finally {
      c.release();
    }
  };
  const flag = async (table: string, id: string) => (await w.pool.query(`select sample from ${table} where id = $1`, [id])).rows[0].sample as boolean;
  const snapshot = async () => {
    const { rows } = await w.pool.query<{ t: string }>("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys') order by 1");
    const out: Record<string, string> = {};
    for (const { t } of rows) {
      const r = await w.pool.query(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${JSON.stringify(t)} x`);
      out[t] = `${r.rows[0].n}:${r.rows[0].h}`;
    }
    return out;
  };
  const auditCount = async () => (await w.pool.query("select count(*)::int as n from audit_event")).rows[0].n as number;

  beforeAll(async () => {
    const layers = recordedLayers(
      [{ ...permitFeature(5101, { PERMITSTATUS: "Finaled", WORKCLASS: "Reshingle", MAINADDRESS: "410 Synthetic Ave" }), geometry: { x: AT.lng + 0.00005, y: AT.lat + 0.00005 } }],
      [{ ...parcelFeature(7101, { TAG: "SYN-PB1", MAINADDRESS: "410 Synthetic Ave" }), geometry: { rings: [ring(AT.lng, AT.lat)] } }],
    );
    w = await createWorld({ city: layers.deps });
    for (const layer of ["permits", "parcels"]) {
      expect((await w.request(owner(), "POST", "/api/city/refresh", { layer })).status).toBe(202);
      await settleCityRuns();
    }
    sampleSource = randomUUID();
    realSource = randomUUID();
    await addSample([row(sampleSource, AT.lat, AT.lng)]);
    await w.pool.query(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
       values ($1, 'usa_structures', $2, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($4, $3), 4326),
               st_multi(st_makeenvelope($4 - 0.00005, $3 - 0.00005, $4 + 0.00005, $3 + 0.00005, 4326)), 'synthetic', now())`, [REGION, realSource, AT.lat + 0.0001, AT.lng + 0.0001]);
    sampleId = await idOf("sample", sampleSource);
    realId = await idOf("usa_structures", realSource);
  }, 180_000);
  afterAll(async () => w?.close());

  it("tags a building at insert from the setting (forced) and never changes it; source 'sample' and the tag go together", async () => {
    expect(await flag("building_index", sampleId)).toBe(true);
    expect(await flag("building_index", realId)).toBe(false);
    const upd = await codeOf(w.pool.query("update building_index set sample = false where id = $1", [sampleId]));
    expect([upd?.code, upd?.message]).toEqual(["RT409", expect.stringContaining("sample_fixed")]);
    expect((await codeOf(w.pool.query("update building_index set sample = true where id = $1", [realId])))?.code).toBe("RT409");
    // No setting: a row cannot be a sample source, and a real source cannot be a sample.
    const noTag = await codeOf(insertStructures(w.pool, [row(randomUUID(), 43.6, -96.7)], "x-release", new Date(), REGION, "sample"));
    expect(noTag?.message).toContain("building_index_sample_source");
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', 'on', true)");
      const real = await codeOf(insertStructures(c, [row(randomUUID(), 43.6, -96.7)], "x-release", new Date(), REGION, "usa_structures"));
      expect(real?.message).toContain("building_index_sample_source");
      await c.query("rollback");
    } finally {
      c.release();
    }
  });

  it("a real buildings import neither marks a sample building gone nor touches it, where it does mark a real one", async () => {
    const before = (await w.pool.query("select * from building_index where id = $1", [sampleId])).rows[0];
    const none = (async () => ({ ok: true, status: 200, json: async () => ({ features: [] }) })) as unknown as typeof fetch;
    const box = { west: AT.lng - 0.01, south: AT.lat - 0.01, east: AT.lng + 0.01, north: AT.lat + 0.01 };
    const done = await importStructures(w.pool, box, "synthetic-2", none, () => {}, REGION);
    expect(done.gone).toBe(1);
    expect((await w.pool.query("select gone_at from building_index where id = $1", [realId])).rows[0].gone_at).not.toBeNull();
    expect((await w.pool.query("select * from building_index where id = $1", [sampleId])).rows[0]).toEqual(before);
    await w.pool.query("update building_index set gone_at = null where id = $1", [realId]);
    // The same insert step run as a real import of the same source id never updates the sample row either.
    await insertStructures(w.pool, [{ ...row(sampleSource, AT.lat, AT.lng), sqFeet: 999 }], "synthetic-3", new Date(), REGION, "usa_structures").catch(() => {});
    expect((await w.pool.query("select sq_feet, release from building_index where id = $1", [sampleId])).rows[0]).toEqual({ sq_feet: 1800, release: "sample-culdesac" });
  });

  it("a lead made with no header on a sample building is a sample: property, project and contact; it cannot send, and sample_purge takes it", async () => {
    await asApp((c) => c.query("select sample_purge()"));
    await addSample([row(sampleSource, AT.lat, AT.lng)]);
    sampleId = await idOf("sample", sampleSource);
    const made = await w.request(owner(), "POST", "/api/projects", {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-12-30",
      property: { addressLine: "101 Sample Ct", city: "Sioux Falls", buildingId: sampleId },
      contact: { name: "Pat Sample", phone: "406-555-0101", consentText: true },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const projectId = made.body.project.id as string;
    expect(made.body.project.job_number).toBeGreaterThanOrEqual(90001);
    expect(await flag("project", projectId)).toBe(true);
    expect(await flag("property", made.body.project.property_id)).toBe(true);
    const contact = (await w.pool.query("select c.id, c.sample from contact c join project_contact pc on pc.contact_id = c.id where pc.project_id = $1", [projectId])).rows[0];
    expect(contact.sample).toBe(true);
    // The same lead again opens it (the sample property is found by its building); a real lead elsewhere is real.
    const phone = (await w.pool.query("select cp.id from contact_point cp where cp.contact_id = $1 and cp.kind = 'phone'", [contact.id])).rows[0].id;
    const send = await w.request(owner(), "POST", `/api/projects/${projectId}/review-request`, { body: "Sample: would you leave a review?", contactPointId: phone });
    expect([send.status, send.body.error]).toEqual([409, "sample_no_send"]);
    const real = await w.request(owner(), "POST", "/api/projects", {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-12-30",
      property: { addressLine: "7 Synthetic Ave", city: "Sioux Falls", buildingId: realId },
    });
    expect(real.status, JSON.stringify(real.body)).toBe(201);
    expect(await flag("project", real.body.project.id)).toBe(false);
    expect(await flag("property", real.body.project.property_id)).toBe(false);

    const purged = (await asApp((c) => c.query("select sample_purge() as r"))).rows[0].r;
    expect(purged.counts).toMatchObject({ project: 1, property: 1, contact: 1, building_index: 1 });
    expect((await w.pool.query("select 1 from project where id = $1", [projectId])).rowCount).toBe(0);
    expect((await w.pool.query("select 1 from project where id = $1", [real.body.project.id])).rowCount).toBe(1);
    expect((await w.pool.query("select 1 from building_index where id = $1", [realId])).rowCount).toBe(1);
    await addSample([row(sampleSource, AT.lat, AT.lng)]);
    sampleId = await idOf("sample", sampleSource);
  });

  it("the drawer of a sample building shows no parcel, owner or permit with a synthetic parcel under it; the real building beside it still does", async () => {
    const real = await w.request(owner(), "GET", `/api/maps/buildings/${realId}/drawer`);
    expect(real.status, JSON.stringify(real.body)).toBe(200);
    expect(real.body.parcel, "the control: a real building joins the parcel").toBeTruthy();
    expect(real.body.owner, "the control").toBeTruthy();
    const sample = await w.request(owner(), "GET", `/api/maps/buildings/${sampleId}/drawer`);
    expect(sample.status, JSON.stringify(sample.body)).toBe(200);
    expect(JSON.stringify(real.body), "the control: the real building shows the parcel's invented owner").toMatch(/SYNTHETIC/);
    expect(sample.body.owner).toEqual({ line: "Owner on record: unknown", mailingLine: "Mailing address: unknown", occupiedLine: null });
    expect(JSON.stringify(sample.body)).not.toMatch(/SYNTHETIC|SYN-P|Synthetic Ave/);
    expect(sample.body.history.permits).toEqual([]);
    expect(real.body.history.permits.length, "the control: the real building has the permit").toBeGreaterThan(0);
  });

  it("sample storms match only sample places and real storms only real ones: drawer, canvass selection, walk list and watched ring", async () => {
    const sampleStorm = await storm(SAMPLE_DAY, true, 2.5);
    const realStorm = await storm(REAL_DAY, false, 1.25);
    expect(await flag("storm_report", sampleStorm)).toBe(true);
    // The drawer: each building lists only its own kind of storm day.
    const days = async (id: string) => ((await w.request(owner(), "GET", `/api/maps/buildings/${id}/drawer?km=5`)).body.storm.days as Array<{ day: string; largestHailIn: number }>).map((d) => [d.day, d.largestHailIn]);
    expect(await days(sampleId)).toEqual([[SAMPLE_DAY, 2.5]]);
    expect(await days(realId)).toEqual([[REAL_DAY, 1.25]]);
    // The canvass selection by storm day.
    const picked = async (day: string) => ((await w.request(owner(), "GET", `/api/canvass/selection?stormDay=${day}&km=2&kinds=hail`)).body.buildings as Array<{ id: string }>).map((b) => b.id);
    expect(await picked(SAMPLE_DAY)).toEqual([sampleId]);
    const realPicked = await picked(REAL_DAY); // other real buildings of the world may stand within the km
    expect(realPicked).toContain(realId);
    expect(realPicked).not.toContain(sampleId);
    // The walk list.
    const walk = async (day: string) => (await asApp((c) => stormWalkList(c, day, false, REGION))).scored.map((s) => s.building);
    expect(await walk(SAMPLE_DAY)).toEqual([sampleId]);
    const realWalk = await walk(REAL_DAY); // realId has an open job (left out); another real building of the world is walked
    expect(realWalk.length).toBeGreaterThan(0);
    expect(realWalk).not.toContain(sampleId);
    // The watched ring.
    const watch = async (propertyId: string) => expect((await w.request(owner(), "POST", "/api/maps/watched", { propertyId })).status).toBeLessThan(300);
    const mk = async (line: string, buildingId: string) => (await w.request(owner(), "POST", "/api/projects", {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-12-30",
      property: { addressLine: line, city: "Sioux Falls", buildingId, lat: AT.lat, lng: AT.lng, locationSource: "manual_pin" },
    })).body.project.property_id as string;
    const sampleProp = await mk("101 Sample Ct", sampleId);
    const realProp = await mk("9 Synthetic Ave", realId);
    await w.pool.query("update property set location = st_setsrid(st_makepoint($2, $3), 4326)::geography, location_source = 'manual_pin', location_label = 'entered' where id = any($1) and location is null", [[sampleProp, realProp], AT.lng, AT.lat]);
    await watch(sampleProp);
    await watch(realProp);
    const ring = async (day: string) => (await asApp((c) => ringOf(c, day, 5, { region: REGION }))).addresses.map((a) => a.propertyId);
    expect(await ring(SAMPLE_DAY)).toEqual([sampleProp]);
    expect(await ring(REAL_DAY)).toEqual([realProp]);
  });

  it("sample_purge removes the sample buildings and their canvass rows and sample properties, keeps a building another company holds, and leaves every public table as before", async () => {
    await asApp((c) => c.query("select sample_purge()"));
    await w.pool.query("delete from storm_report where source_key like 'spc_daily:s311:%' and not sample");
    // The real side: a canvass note on the real building.
    const note = (building: string, sha: string) => asApp((c) => c.query(
      "insert into canvass_event (company_id, building_id, kind, note, idempotency_key, request_sha256, actor) values (app_company_id(), $1, 'note', 'synthetic note', $2, $3, app_user_id())", [building, key("note"), sha.repeat(32)]));
    await note(realId, "ab");
    const before = await snapshot();
    const auditBefore = await auditCount();

    // The sample side: two buildings, canvass rows, a sample property and a sample storm.
    await addSample([row(sampleSource, AT.lat, AT.lng), row(randomUUID(), AT.lat + 0.0003, AT.lng)]);
    sampleId = await idOf("sample", sampleSource);
    await note(sampleId, "cd");
    await w.request(owner(), "POST", "/api/projects", {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-12-30",
      property: { addressLine: "102 Sample Ct", city: "Sioux Falls", buildingId: sampleId },
    });
    await storm(SAMPLE_DAY, true, 2);
    expect((await w.pool.query("select count(*)::int as n from building_index where sample")).rows[0].n).toBe(2);

    // Another company holds a property on one sample building: that one stays; everything else of the first company's goes.
    const held = (await w.pool.query("insert into property (company_id, address_line, normalized_address, building_id) values ($1, '1 Sample Ct', '1 sample ct', $2) returning id, sample", [w.companyB, sampleId])).rows[0];
    expect(held.sample, "a property made on a sample building inherits the tag").toBe(true);
    const first = (await asApp((c) => c.query("select sample_purge() as r"))).rows[0].r;
    expect(first.counts.building_index).toBe(1);
    expect(first.counts.canvass_event).toBe(undefined); // the held building keeps its canvass row of this company's
    expect((await w.pool.query("select 1 from building_index where id = $1", [sampleId])).rowCount).toBe(1);
    // The other company removes theirs, then the first company's second press takes the held building and its canvass row.
    await asMember(w, w.ownerB, (c) => c.query("select sample_purge()"));
    const second = (await asApp((c) => c.query("select sample_purge() as r"))).rows[0].r;
    expect(second.counts).toMatchObject({ building_index: 1, canvass_event: 1 });

    expect(await snapshot()).toEqual(before);
    expect(await auditCount()).toBe(auditBefore + 3); // one audit row for each of the three removals
    expect((await w.pool.query("select 1 from building_index where id = $1", [realId])).rowCount).toBe(1);
  });

  it("a table made later with a boolean sample column is purged with no change to the function (catalog-driven roots); a real row of it refuses a sample's removal", async () => {
    await asApp((c) => c.query("select sample_purge()"));
    await w.pool.query("create table sample_probe (id uuid primary key default gen_random_uuid(), company_id uuid not null, sample boolean not null default false)");
    await w.pool.query("create table sample_probe_child (id uuid primary key default gen_random_uuid(), company_id uuid not null, probe_id uuid not null references sample_probe (id))");
    try {
      const mine = (await w.pool.query("insert into sample_probe (company_id, sample) values ($1, true) returning id", [w.companyA])).rows[0].id;
      const theirs = (await w.pool.query("insert into sample_probe (company_id, sample) values ($1, true) returning id", [w.companyB])).rows[0].id;
      const real = (await w.pool.query("insert into sample_probe (company_id, sample) values ($1, false) returning id", [w.companyA])).rows[0].id;
      await w.pool.query("insert into sample_probe_child (company_id, probe_id) values ($1, $2)", [w.companyA, mine]);
      const done = (await asApp((c) => c.query("select sample_purge() as r"))).rows[0].r;
      expect(done.counts).toEqual({ sample_probe: 1, sample_probe_child: 1 });
      const left = (await w.pool.query("select id from sample_probe order by id")).rows.map((r) => r.id).sort();
      expect(left).toEqual([theirs, real].sort());
      // A real row of a root table pointed at by a sample record refuses.
      const mine2 = (await w.pool.query("insert into sample_probe (company_id, sample) values ($1, true) returning id", [w.companyA])).rows[0].id;
      await w.pool.query("insert into sample_probe_child (company_id, probe_id) values ($1, $2)", [w.companyA, real]);
      await w.pool.query("alter table sample_probe_child add column sample boolean not null default false");
      await w.pool.query("update sample_probe_child set sample = false");
      const child = (await w.pool.query("insert into sample_probe_child (company_id, probe_id, sample) values ($1, $2, true) returning id", [w.companyA, real])).rows[0].id;
      expect(child).toBeTruthy();
      const refused = await codeOf(asApp((c) => c.query("select sample_purge()")));
      expect([refused?.code, refused?.message]).toEqual(["RT409", expect.stringContaining("sample_purge_refused")]);
      expect((await w.pool.query("select 1 from sample_probe where id = $1", [mine2])).rowCount).toBe(1);
    } finally {
      await w.pool.query("drop table sample_probe_child");
      await w.pool.query("drop table sample_probe");
    }
  });

  it("sample_purge keeps its pinned search path and its one grant", async () => {
    const { rows } = await w.pool.query("select prosecdef, proconfig, proacl::text as acl from pg_proc where proname = 'sample_purge'");
    expect(rows).toHaveLength(1);
    expect(rows[0].prosecdef).toBe(true);
    expect(rows[0].proconfig).toEqual(["search_path=public, pg_temp"]);
    const grants = (await w.pool.query("select has_function_privilege('rooftec_app', 'sample_purge()', 'execute') as app, has_function_privilege('rooftec_web', 'sample_purge()', 'execute') as web, has_function_privilege('public', 'sample_purge()', 'execute') as pub")).rows[0];
    expect(grants).toEqual({ app: true, web: false, pub: false });
  });
});
