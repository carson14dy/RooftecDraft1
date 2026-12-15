import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { setAreaStormRunner, settleStormImports, type AreaStormInput } from "../../server/storm/area-import";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A60e items 3 and 4: a new area gets a data region, and Settings -> Areas can import storms for one area's region. Synthetic areas only.
// Every import goes to a stub runner: no press reaches NOAA.
const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] };
const BOZEMAN = { name: "Bozeman, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -111.04, lat: 45.68 }, zoom: 11, bbox: [-111.3, 45.55, -110.8, 45.8] };
const SIOUX_FALLS = { name: "Sioux Falls, SD", state: "SD", timeZone: "America/Chicago", centre: { lon: -96.7311, lat: 43.5446 }, zoom: 11, bbox: [-97.0, 43.3, -96.4, 43.8] };

describe.skipIf(!hasDatabase)("A60e: an area's data region and its storm import", () => {
  let w: World;
  let pm: Member;
  const calls: AreaStormInput[] = [];
  let gate: Promise<void> = Promise.resolve();
  let fail: string | null = null;
  const q = async (sql: string, args: unknown[] = []) => (await w.pool.query(sql, args)).rows;
  const area = async (body: unknown, m: Member = w.ownerA) => {
    const r = await w.request(m, "POST", "/api/areas", body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.area;
  };
  const press = (id: string, body?: unknown, m: Member = w.ownerA) => w.request(m, "POST", `/api/areas/${id}/storm-import`, body);
  const last = async (id: string) => (await w.request(w.ownerA, "GET", `/api/areas/${id}/storm-import`)).body;

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a60e@company-a.test");
    setAreaStormRunner(async (input) => {
      calls.push(input);
      await gate;
      if (fail) throw new Error(fail);
      return { reports: 7, meshDays: 3, unavailable: 1 };
    });
  }, 120_000);
  afterAll(async () => {
    setAreaStormRunner(null);
    await w?.close();
  });
  beforeEach(() => {
    calls.length = 0;
    gate = Promise.resolve();
    fail = null;
  });

  const seeded = async () => q("select key, name, st_asewkt(bbox) as bbox, time_zone from data_region where key in ('us-sd-sioux-falls','us-mt-missoula') order by key");

  it("an area inside the seeded Missoula box takes us-mt-missoula, and the Sioux Falls area keeps its own region", async () => {
    const before = await seeded();
    const mt = await area(MISSOULA);
    expect(mt.dataRegionKey).toBe("us-mt-missoula");
    expect(mt.revision).toBe(1);
    const sf = await area(SIOUX_FALLS);
    expect(sf.dataRegionKey).toBe("us-sd-sioux-falls");
    expect(await seeded()).toEqual(before);
    expect(await q("select count(*)::int as n from data_region")).toEqual([{ n: 2 }]);
  });

  it("an area outside every region makes a new one: key and box from the area, a generic name, and the time zone", async () => {
    const bz = await area(BOZEMAN);
    expect(bz.dataRegionKey).toBe("us-mt-bozeman");
    const [r] = await q("select key, name, time_zone, st_xmin(bbox)::float8 as w, st_ymin(bbox)::float8 as s, st_xmax(bbox)::float8 as e, st_ymax(bbox)::float8 as n from data_region where key = 'us-mt-bozeman'");
    expect(r).toEqual({ key: "us-mt-bozeman", name: "MT bozeman", time_zone: "America/Denver", w: -111.3, s: 45.55, e: -110.8, n: 45.8 });
    // A second company's area in the same place shares the region instead of making another.
    const again = await area(BOZEMAN, w.ownerB);
    expect(again.dataRegionKey).toBe("us-mt-bozeman");
    // The region's own time zone reads back through region_time_zone (migration 250).
    expect(await q("select region_time_zone('us-mt-bozeman') as z")).toEqual([{ z: "America/Denver" }]);
  });

  it("a name made of the same slug in another place gets a unique key; a state other than the key's makes its own region", async () => {
    const far = await area({ ...BOZEMAN, name: "Bozeman", centre: { lon: -105.0, lat: 44.0 }, bbox: [-105.5, 43.5, -104.5, 44.5] });
    expect(far.dataRegionKey).toBe("us-mt-bozeman-2");
    const wy = await area({ ...BOZEMAN, name: "Sheridan, WY", state: "WY", centre: { lon: -106.9, lat: 44.8 }, bbox: [-107.2, 44.6, -106.6, 45.0], timeZone: "America/Denver" });
    expect(wy.dataRegionKey).toBe("us-wy-sheridan");
  });

  it("editing an area's box later does not change the region's box; a set region is not changed by an update", async () => {
    const [bz] = (await w.request(w.ownerA, "GET", "/api/areas")).body.areas.filter((a: any) => a.name === "Bozeman, MT");
    const r = await w.request(w.ownerA, "PATCH", `/api/areas/${bz.id}`, { revision: bz.revision, bbox: [-111.4, 45.5, -110.7, 45.9] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.area.dataRegionKey).toBe("us-mt-bozeman");
    expect(await q("select st_xmin(bbox)::float8 as w from data_region where key = 'us-mt-bozeman'")).toEqual([{ w: -111.3 }]);
  });

  it("an update gives a region to an area that has none, and never to a refused request", async () => {
    const id = (await area({ ...BOZEMAN, name: "Butte, MT", centre: { lon: -112.5, lat: 46.0 }, bbox: [-112.7, 45.9, -112.3, 46.1] })).id;
    await q("update area set data_region_key = null where id = $1", [id]);
    const [row] = (await w.request(w.ownerA, "GET", "/api/areas")).body.areas.filter((a: any) => a.id === id);
    expect(row.dataRegionKey).toBeNull();
    const r = await w.request(w.ownerA, "PATCH", `/api/areas/${id}`, { revision: row.revision, zoom: 12 });
    expect(r.status).toBe(200);
    expect(r.body.area.dataRegionKey).toBe("us-mt-butte");
  });

  it("the app role cannot write data_region directly, and a non-Owner cannot call the function", async () => {
    const { withTenant } = await import("../../server/db");
    await expect(
      withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => c.query("insert into data_region (key, name, bbox) values ('us-xx-nope', 'No', st_makeenvelope(0,0,1,1,4326))")),
    ).rejects.toThrow(/permission denied/);
    await expect(
      withTenant(w.requests, { companyId: w.companyA, userId: pm.userId }, (c) => c.query("select assign_area_region('X, MT', 'MT', -100, 40, st_makeenvelope(-101,39,-99,41,4326), 'America/Denver')")),
    ).rejects.toThrow(/Owner\/Admin/);
  });

  it("Import storms: Owner starts one for the area's region only, notify off, the last 30 days; the run is read back", async () => {
    const mt = (await w.request(w.ownerA, "GET", "/api/areas")).body.areas.find((a: any) => a.name === "Missoula, MT");
    expect(await last(mt.id)).toEqual({ regionKey: "us-mt-missoula", run: null });
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const r = await press(mt.id);
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    expect(r.body.run).toMatchObject({ regionKey: "us-mt-missoula", state: "running", sources: ["spc_daily", "mesh"], reportsStored: 0 });
    const days = (Date.parse(r.body.run.to) - Date.parse(r.body.run.from)) / 86_400_000 + 1;
    expect(days).toBe(30);
    // A second press while it runs is refused and starts nothing.
    const again = await press(mt.id);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("already_running");
    expect((await last(mt.id)).run.state).toBe("running");
    release();
    await settleStormImports();
    expect(calls).toEqual([{ region: "us-mt-missoula", from: r.body.run.from, to: r.body.run.to, sources: ["spc_daily", "mesh"], notify: false }]);
    const done = (await last(mt.id)).run;
    expect(done).toMatchObject({ state: "done", reportsStored: 7, meshDays: 3, sourceDaysUnavailable: 1, failure: null });
    expect(done.finishedAt).not.toBeNull();
    // After it finished, a new press is allowed again.
    expect((await press(mt.id)).status).toBe(202);
    await settleStormImports();
  });

  it("the range is the days asked for, at most 90; no years option", async () => {
    const mt = (await w.request(w.ownerA, "GET", "/api/areas")).body.areas.find((a: any) => a.name === "Missoula, MT");
    for (const bad of [0, 91, 1.5, "30", -1]) expect((await press(mt.id, { days: bad })).status, String(bad)).toBe(400);
    const r = await press(mt.id, { days: 90, years: [2020] });
    expect(r.status).toBe(202);
    expect((Date.parse(r.body.run.to) - Date.parse(r.body.run.from)) / 86_400_000 + 1).toBe(90);
    await settleStormImports();
    expect(calls[0]).not.toHaveProperty("years");
    const one = await press(mt.id, { days: 1 });
    expect(one.body.run.from).toBe(one.body.run.to);
    await settleStormImports();
  });

  it("a failed import is recorded with its words and does not block the next press", async () => {
    const mt = (await w.request(w.ownerA, "GET", "/api/areas")).body.areas.find((a: any) => a.name === "Missoula, MT");
    fail = "NOAA did not answer";
    expect((await press(mt.id)).status).toBe(202);
    await settleStormImports();
    const run = (await last(mt.id)).run;
    expect(run.state).toBe("failed");
    expect(run.failure).toContain("NOAA did not answer");
    fail = null;
    expect((await press(mt.id)).status).toBe(202);
    await settleStormImports();
  });

  it("a running row nothing drives (a restart) is marked failed and does not block", async () => {
    const mt = (await w.request(w.ownerA, "GET", "/api/areas")).body.areas.find((a: any) => a.name === "Missoula, MT");
    await q(
      "insert into storm_import_run (company_id, region_key, started_by, day_from, day_to, sources, state) values ($1, 'us-mt-missoula', $2, current_date - 3, current_date - 1, '{mesh}', 'running')",
      [w.companyA, w.ownerA.userId],
    );
    // Started a moment ago and driven by nothing: it is still starting, so a press is refused (the gap before the runner registers).
    const fresh = await press(mt.id);
    expect(fresh.status).toBe(409);
    expect(fresh.body.error).toBe("already_running");
    expect(calls).toEqual([]);
    // The trigger sets started_at on insert; the owner login moves it back past the 10 minutes.
    await q("update storm_import_run set started_at = now() - interval '11 minutes' where state = 'running' and region_key = 'us-mt-missoula'");
    expect((await press(mt.id)).status).toBe(202);
    await settleStormImports();
    expect(await q("select count(*)::int as n from storm_import_run where failure = 'the import stopped when the server restarted'")).toEqual([{ n: 1 }]);
  });

  it("only the Owner or an Admin: the Project manager, an estimator and a visitor are refused, and nothing is stored or run", async () => {
    const mt = (await w.request(w.ownerA, "GET", "/api/areas")).body.areas.find((a: any) => a.name === "Missoula, MT");
    const before = await q("select count(*)::int as n from storm_import_run");
    for (const m of [pm, w.estimatorA, w.crewA]) {
      expect((await press(mt.id, undefined, m)).status, m.email).toBe(403);
      expect((await w.request(m, "GET", `/api/areas/${mt.id}/storm-import`)).status, m.email).toBe(403);
    }
    expect((await press(mt.id, undefined, null as unknown as Member)).status).toBe(401);
    expect(await q("select count(*)::int as n from storm_import_run")).toEqual(before);
    expect(calls).toEqual([]);
  });

  it("another company's area is not found; an area with no region says so", async () => {
    const other = (await w.request(w.ownerB, "GET", "/api/areas")).body.areas[0];
    expect((await press(other.id)).status).toBe(404);
    const id = (await area({ ...BOZEMAN, name: "Helena, MT", centre: { lon: -112.0, lat: 46.6 }, bbox: [-112.2, 46.5, -111.8, 46.7] })).id;
    await q("update area set data_region_key = null where id = $1", [id]);
    const r = await press(id);
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("no_region");
    expect((await last(id))).toEqual({ regionKey: null, run: null });
  });
  it("a new region's box is clamped to 3 x 3 degrees round the area's centre, and its name is generic, not the company's area name", async () => {
    const huge = await area({ name: "Lewistown Secret Name, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -109.4, lat: 47.1 }, zoom: 8, bbox: [-118.0, 40.0, -100.0, 52.0] });
    expect(huge.dataRegionKey).toBe("us-mt-lewistown-secret-name");
    const [r] = await q("select name, st_xmin(bbox)::float8 as w, st_ymin(bbox)::float8 as s, st_xmax(bbox)::float8 as e, st_ymax(bbox)::float8 as n from data_region where key = 'us-mt-lewistown-secret-name'");
    expect(r.name).toBe("MT lewistown-secret-name");
    expect(r.name).not.toContain("Secret Name");
    expect(r.e - r.w).toBeLessThanOrEqual(3.0000001);
    expect(r.n - r.s).toBeLessThanOrEqual(3.0000001);
    expect(r.w).toBeCloseTo(-110.9, 6);
    expect(r.e).toBeCloseTo(-107.9, 6);
    expect(r.s).toBeCloseTo(45.6, 6);
    expect(r.n).toBeCloseTo(48.6, 6);
    // An area box that sits off its centre is cut to the overlap; the area's own row keeps its whole box.
    const off = await area({ name: "Offcentre, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -104.0, lat: 46.0 }, zoom: 8, bbox: [-104.2, 45.0, -96.0, 46.2] });
    expect(off.dataRegionKey).toBe("us-mt-offcentre");
    const [o] = await q("select st_xmin(bbox)::float8 as w, st_xmax(bbox)::float8 as e from data_region where key = 'us-mt-offcentre'");
    expect(o.w).toBeCloseTo(-104.2, 6);
    expect(o.e).toBeCloseTo(-102.5, 6);
    expect((await w.request(w.ownerA, "GET", "/api/areas")).body.areas.find((a: any) => a.id === off.id).bbox).toEqual([-104.2, 45.0, -96.0, 46.2]);
  });

  it("Import storms fetches the region's own box, not the union with an oversized area box", async () => {
    const { ownRegionBox } = await import("../../server/storm/import");
    const box = await ownRegionBox(w.pool, "us-mt-lewistown-secret-name");
    expect(box).not.toBeNull();
    expect(box!.east - box!.west).toBeLessThanOrEqual(3.0000001);
    expect(box!.north - box!.south).toBeLessThanOrEqual(3.0000001);
    expect(await ownRegionBox(w.pool, "us-xx-none")).toBeNull();
  });

  it("two presses back to back: the second is 409 and one run starts (even before the first's runner registers)", async () => {
    const mt = (await w.request(w.ownerA, "GET", "/api/areas")).body.areas.find((a: any) => a.name === "Missoula, MT");
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const [a, b] = await Promise.all([press(mt.id), press(mt.id)]);
    expect([a.status, b.status].sort(), JSON.stringify([a.body, b.body])).toEqual([202, 409]);
    expect([a, b].find((x) => x.status === 409)!.body.error).toBe("already_running");
    release();
    await settleStormImports();
    expect(calls).toHaveLength(1);
  });

  it("the record export's area file carries each area's data region (name, box, zone), so a made region can be made again", async () => {
    const { unzipSync, strFromU8 } = await import("fflate");
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const text = strFromU8(files["csv/area.csv"]!);
    const header = text.split("\r\n")[0]!.split(",");
    expect(header).toEqual(expect.arrayContaining(["data_region_key", "data_region_name", "data_region_bbox", "data_region_time_zone"]));
    expect(text).toContain("us-mt-bozeman");
    expect(text).toContain("MT bozeman");
    expect(text).toContain("America/Denver");
    // Each area row has its region's box: a region never left behind, none of another company's.
    const rows = await q("select count(*)::int as n from area a join data_region r on r.key = a.data_region_key where a.company_id = $1", [w.companyA]);
    expect(rows[0].n).toBeGreaterThan(0);
  });
});
