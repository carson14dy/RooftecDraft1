import { randomUUID } from "node:crypto";

import { CITY_CREDIT } from "@rooftec/domain";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";

// A42a-2: the storm walk list (GET /canvass/storm-walk-list), on invented buildings, parcels, permits and reports. Owner/Admin only;
// the score and its order; unknown is never 0; Do-not-knock, open-job and territory-for-the-day buildings are left out and counted;
// another company's events and jobs never count; no owner, mailing address, contractor, phone or email in any answer.

const DAY = "2026-06-10";
const CITY_OWNER_TEXT = /SYNTHETIC OWNER/;
const CITY_MAILING_TEXT = /Example Mailing|Samplecity/;
const CITY_CONTRACTOR_TEXT = /SYNTHETIC ROOFING/;
const noon = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 12);

// The hail report sits at (43.55, -96.73); the invented buildings lie 0.0008 degrees apart in a row east of it, all inside 1 km.
const HAIL = { lat: 43.55, lng: -96.73 };
const at = (i: number) => ({ lat: HAIL.lat + 0.0004, lng: HAIL.lng + 0.0008 * (i + 1) });

describe.skipIf(!hasDatabase)("the storm walk list (A42a-2)", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let admin: Member;
  const ids: Record<string, string> = {};

  async function building(name: string, p: { lat: number; lng: number }, parcel?: { address: string | null; second?: boolean }) {
    const { rows } = await w.pool.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
       values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now()) returning id`,
      [randomUUID(), p.lat, p.lng],
    );
    ids[name] = rows[0]!.id;
    if (parcel) {
      for (const [n, pad] of (parcel.second ? [[1, 0.00015], [2, 0.00018]] : [[1, 0.00015]]) as Array<[number, number]>) {
        await w.pool.query(
          `insert into city_parcel (region_key, object_id, parcel_id, address, owner_name1, owner_name2, own_address, own_city, own_state, own_zip, owner_occ_status, outline, raw, data_as_of, source_line)
           values ('us-sd-sioux-falls', $1, $2, $3, 'SYNTHETIC OWNER WALK', 'SYNTHETIC OWNER WALK TWO', '1 Example Mailing Rd', 'Samplecity', 'ZZ', '00000', 'Owner Occupied',
                   st_multi(st_makeenvelope($6::float8 - $4::float8, $5::float8 - $4::float8, $6::float8 + $4::float8, $5::float8 + $4::float8, 4326)), '{}', current_date, 'City of Sioux Falls parcel layer, read synthetic')`,
          [4200000 + Object.keys(ids).length * 10 + n, `SYN-P-${name}-${n}`, parcel.address, pad, p.lat, p.lng],
        );
      }
    }
    return rows[0]!.id;
  }

  let permitNo = 4300000;
  async function permit(address: string, status: string, workClass: string, finalizedMs: number | null, point?: { lat: number; lng: number }) {
    permitNo++;
    await w.pool.query(
      `insert into city_permit (region_key, object_id, permit_number, permit_type, work_class, status, address, contractor_name, valuation, issued_ms, finalized_ms, point, raw, data_as_of, source_line)
       values ('us-sd-sioux-falls', $1, $2, 'Residential Building', $3, $4, $5, 'SYNTHETIC ROOFING WALK CO', 5000, $6, $6,
               case when $7::float8 is null then null else st_setsrid(st_makepoint($8::float8, $7::float8), 4326)::geography end, '{}', current_date, 'City of Sioux Falls Building Permits layer, read synthetic')`,
      [permitNo, `SYN-WALK-${permitNo}`, workClass, status, address, finalizedMs, point?.lat ?? null, point?.lng ?? null],
    );
  }

  async function report(kind: "hail" | "wind", magnitude: number | null, lat: number, lng: number, when = `${DAY}T22:00:00Z`) {
    await w.pool.query(
      `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
       values ('us-sd-sioux-falls', 'spc_daily', $1, $2, $3, $4, $5, st_setsrid(st_makepoint($7, $6), 4326)::geography, true)`,
      [`walk-${randomUUID()}`, kind, when, magnitude, kind === "hail" ? "in" : "mph", lat, lng],
    );
  }

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-walk@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-walk@company-a.test");
    admin = await w.addMember(w.companyA, "owner_admin", "admin-walk@company-a.test");

    // Company A has read the whole City permits layer (a completed run); company B has not. Only A's roof parts can be "no City roof record".
    await w.pool.query("insert into city_refresh_run (region_key, company_id, layer, started_by, state, pages, rows_read, rows_new, data_as_of, finished_at) values ('us-sd-sioux-falls', $1, 'permits', $2, 'done', 1, 1, 1, '2026-12-01', now())", [w.companyA, w.ownerA.userId]);

    await report("hail", 1.75, HAIL.lat, HAIL.lng);
    // Within the same day: a report of unknown size (never read as 0) and a small one elsewhere.
    await report("hail", null, 43.5503, -96.7301);
    await report("wind", 65, 43.57, -96.76);

    // 0 is the best case: 18 years old Roof permit at its own address. 1: no permit. 2: recent roof. 3: roof after the storm.
    await building("old", at(0), { address: "100 Walk Ave" });
    await permit("100 Walk Ave", "Finaled", "Reshingle", noon(2008, 5, 1));
    await building("none", at(1), { address: "200 Walk Ave" });
    // Not counted: a finaled fence permit, and a roof permit that is only Issued (not completed work).
    await permit("200 Walk Ave", "Finaled", "Fence", noon(2025, 5, 1));
    await permit("200 Walk Ave", "Issued", "Reshingle", noon(2025, 6, 1));
    await building("recent", at(2), { address: "300 Walk Ave" });
    await permit("300 Walk Ave", "Finaled", "Reshingle", noon(2024, 5, 1));
    await building("after", at(3), { address: "400 Walk Ave" });
    await permit("400 Walk Ave", "Finaled", "Reshingle", noon(2026, 7, 1));
    // Unknown roof: no parcel under it, and two parcels under it.
    await building("noparcel", at(4));
    await building("twoparcels", at(5), { address: "600 Walk Ave", second: true });
    // Left out: Do not knock, an open job (linked property), a territory for the day.
    await building("dnk", at(6), { address: "700 Walk Ave" });
    await building("job", at(7), { address: "800 Walk Ave" });
    await building("territory", at(8), { address: "900 Walk Ave" });
    // A territory for another storm day does not leave it out.
    await building("othertitle", at(9), { address: "1000 Walk Ave" });
    // Another company's Do not knock and open job on these never count here.
    await building("bdnk", at(10), { address: "1100 Walk Ave" });
    await building("bjob", at(11), { address: "1200 Walk Ave" });
    // Far from every report: never listed.
    await building("far", { lat: 43.7, lng: -96.9 }, { address: "1300 Walk Ave" });
    // A wind-only building: hail part unknown (never 0), roof part known.
    await building("wind", { lat: 43.5704, lng: -96.7604 }, { address: "1400 Walk Ave" });
    // A radar-only building (a 30 mm cell, 1.18 in), far from every report.
    await building("radar", { lat: 43.6, lng: -96.7 }, { address: "1500 Walk Ave" });
    await w.pool.query(
      `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
       values ('us-sd-sioux-falls', 'mrms_mesh_max_1440', $1, 'synthetic/walk-grid.grib2', 43.61, -96.71, 3, 3, 0.01, 0.01, $2, 30)`,
      [`${DAY}T00:00:00Z`.replace(DAY, "2026-06-11").replace("T00", "T12"), [-1, -1, -1, -1, 30, -1, -3, -1, -1]],
    );

    // Do not knock by Owner, through the route (company A); company B's own Do not knock on bdnk.
    const dnk = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${ids.dnk}/events`, { idempotencyKey: randomUUID(), kind: "status", status: "do_not_knock", dnkReason: "sign_posted" });
    expect(dnk.status).toBe(201);
    const bdnk = await w.request(w.ownerB, "POST", `/api/canvass/buildings/${ids.bdnk}/events`, { idempotencyKey: randomUUID(), kind: "status", status: "do_not_knock", dnkReason: "sign_posted" });
    expect(bdnk.status).toBe(201);
    // An open job at "job" (a property linked to the building).
    const mine = await newProject(w, w.ownerA, "800 Walk Ave");
    await w.pool.query("update property set building_id = $2 where id = $1", [mine.propertyId, ids.job]);
    const theirs = await newProject(w, w.ownerB, "1200 Walk Ave");
    await w.pool.query("update property set building_id = $2 where id = $1", [theirs.propertyId, ids.bjob]);

    const box = (p: { lat: number; lng: number }) => ({ west: p.lng - 0.0003, south: p.lat - 0.0003, east: p.lng + 0.0003, north: p.lat + 0.0003 });
    const t1 = await w.request(w.ownerA, "POST", "/api/territories", { name: "Walk day", ...box(at(8)), stormDay: DAY });
    expect(t1.status).toBe(201);
    const t2 = await w.request(w.ownerA, "POST", "/api/territories", { name: "Other day", ...box(at(9)), stormDay: "2026-06-09" });
    expect(t2.status).toBe(201);
  }, 180_000);
  afterAll(async () => w?.close());

  const get = (m: Member | null, q = `day=${DAY}`) => w.request(m, "GET", `/api/canvass/storm-walk-list?${q}`);
  const order = (b: { rows: Array<{ buildingId: string }> }) => b.rows.map((r) => Object.keys(ids).find((k) => ids[k] === r.buildingId));

  it("lets the Owner and an Admin read it, and refuses Sales, the Project manager, the General contractor, Crew and no sign-in", async () => {
    expect((await get(w.ownerA)).status).toBe(200);
    expect((await get(admin)).status).toBe(200);
    for (const [name, m] of [["sales", w.estimatorA], ["pm", pm], ["gc", gc], ["crew", w.crewA]] as const) expect((await get(m)).status, name).toBe(403);
    expect((await get(null)).status).toBe(401);
  });

  it("scores and orders the buildings: score, then hail, then address; unknown scores last", async () => {
    const r = await get(w.ownerA);
    expect(r.status).toBe(200);
    const rows = new Map(r.body.rows.map((x: { buildingId: string }) => [x.buildingId, x]));
    const row = (k: string) => rows.get(ids[k]!) as { score: number | null; tier: string | null; hailInches: number | null; parts: Array<{ points: number | null; label: string }>; siteAddress?: string };
    // 1.75 in reported: 52.5 rounds to 53. Roof 2008 is 18 years before 2026: +15.
    expect(row("old")).toMatchObject({ score: 68, tier: "A", hailInches: 1.75 });
    expect(row("old").parts.map((p) => p.points)).toEqual([53, 15]);
    expect(row("old").siteAddress).toBe("100 Walk Ave");
    // No Roof permit at a known address (a fence and an Issued roof permit do not count): +10.
    expect(row("none")).toMatchObject({ score: 63, tier: "A" });
    expect(row("none").parts[1]!.label).toBe("no City roof record since 2015");
    expect(row("recent")).toMatchObject({ score: 38, tier: "C" });
    expect(row("after")).toMatchObject({ score: 13, tier: "C" });
    // Unknown is not zero: no parcel, two parcels, a wind-only building.
    expect(row("noparcel")).toMatchObject({ score: null, tier: null });
    expect(row("noparcel").parts[1]).toMatchObject({ points: null });
    expect(row("twoparcels")).toMatchObject({ score: null, tier: null });
    expect(row("twoparcels").siteAddress).toBeUndefined();
    expect(row("wind")).toMatchObject({ score: null, tier: null, hailInches: null });
    expect(row("wind").parts.map((p) => p.points)).toEqual([null, 10]);
    // The radar-only building: 30 mm is 1.18 in, 35 points, plus 10.
    expect(row("radar")).toMatchObject({ score: 45, tier: "B", hailInches: 1.18 });
    expect(row("radar").parts[0]!.label).toBe("radar estimate 1.18 in (not a hail report)");
    // The order: score high to low; equal scores by hail, then the address key as text (1000 < 1100 < 1200 < 200); unknown scores last, unknown hail after known.
    const keys = order(r.body) as string[];
    expect(keys.slice(0, 8)).toEqual(["old", "othertitle", "bdnk", "bjob", "none", "radar", "recent", "after"]);
    expect(keys.slice(8, 10).sort()).toEqual(["noparcel", "twoparcels"]);
    expect(keys[10]).toBe("wind");
    expect(keys).toHaveLength(11);
    expect(r.body.counts.tiers.unknown).toBe(3);
  });

  it("gives +10 for no City roof record only when the permits layer was searched; the answer carries the City data day and the credit", async () => {
    // Company A has a completed permits run: +10 as before, and the answer says which City data it read.
    const a = await get(w.ownerA);
    expect(a.body.permitsSearched).toBe(true);
    expect(a.body.cityDataAsOf).toBe("2026-12-01");
    expect(a.body.cityDataAsOfText).toBe("City data as of 2026-12-01");
    expect(a.body.credit).toBe(CITY_CREDIT);
    const none = a.body.rows.find((x: { buildingId: string }) => x.buildingId === ids.none);
    expect(none).toMatchObject({ score: 63, tier: "A" });
    // Company B has no completed run: nothing was searched, so every roof part is unknown (never +10, never 0) and no City day is claimed.
    const b = await get(w.ownerB);
    expect(b.status).toBe(200);
    expect(b.body.permitsSearched).toBe(false);
    expect(b.body.cityDataAsOf).toBeNull();
    expect(b.body.credit).toBe(CITY_CREDIT);
    expect(b.body.rows.length).toBeGreaterThan(0);
    for (const row of b.body.rows as Array<{ score: number | null; tier: string | null; parts: Array<{ points: number | null; label: string }> }>) {
      expect(row.score).toBeNull();
      expect(row.tier).toBeNull();
      expect(row.parts[1]).toMatchObject({ points: null, label: "roof record unknown: City permits not loaded" });
    }
    // A run that is only running or failed is not a search either.
    await w.pool.query("insert into city_refresh_run (region_key, company_id, layer, started_by, state, failure) values ('us-sd-sioux-falls', $1, 'permits', $2, 'failed', 'synthetic')", [w.companyB, w.ownerB.userId]);
    expect((await get(w.ownerB)).body.permitsSearched).toBe(false);
  });

  it("leaves out Do not knock, open-job and territory-for-the-day buildings, and counts them; another company's events and jobs never count", async () => {
    const r = await get(w.ownerA);
    const listed = order(r.body);
    for (const k of ["dnk", "job", "territory", "far"]) expect(listed, k).not.toContain(k);
    for (const k of ["othertitle", "bdnk", "bjob"]) expect(listed, k).toContain(k);
    expect(r.body.counts.leftOut).toEqual({ doNotKnock: 1, openJob: 1, inTerritory: 1 });
    // Company B's list has none of A's buildings' left-out state (it has no storm-day territory or events of A's).
    const b = await get(w.ownerB);
    expect(b.status).toBe(200);
    expect(b.body.counts.leftOut).toEqual({ doNotKnock: 1, openJob: 1, inTerritory: 0 });
    expect(order(b.body)).toContain("dnk");
    expect(order(b.body)).toContain("territory");
    expect(order(b.body)).not.toContain("bdnk");
  });

  it("dates the roof only by a Roof permit whose point lies on the building's own parcel (the drawer's parcel check)", async () => {
    const DAY2 = "2026-06-12";
    const same = { lat: 43.4504, lng: -96.5992 };
    const diff = { lat: 43.4504, lng: -96.5976 };
    const off = { lat: 43.4504, lng: -96.596 };
    await report("hail", 1.75, 43.45, -96.6, `${DAY2}T22:00:00Z`);
    await building("p-same", same, { address: "2100 Walk Ave" });
    await building("p-diff", diff, { address: "2200 Walk Ave" });
    await building("p-off", off, { address: "2300 Walk Ave" });
    // The same address string and a finaled Roof permit each; only the first has its point on the building's parcel.
    await permit("2100 Walk Ave", "Finaled", "Reshingle", noon(2008, 5, 1), same);
    // The point lies in the neighbour's parcel (p-same), and for p-off in no stored parcel at all: neither dates the roof.
    await permit("2200 Walk Ave", "Finaled", "Reshingle", noon(2008, 5, 1), same);
    await permit("2300 Walk Ave", "Finaled", "Reshingle", noon(2008, 5, 1), { lat: 43.4604, lng: -96.596 });
    const r = await get(w.ownerA, `day=${DAY2}`);
    expect(r.status).toBe(200);
    const row = (k: string) => r.body.rows.find((x: { buildingId: string }) => x.buildingId === ids[k]) as { score: number; parts: Array<{ points: number; label: string }> };
    expect(row("p-same")).toMatchObject({ score: 68 });
    expect(row("p-same").parts.map((p) => p.points)).toEqual([53, 15]);
    for (const k of ["p-diff", "p-off"]) {
      expect(row(k), k).toMatchObject({ score: 63 });
      expect(row(k).parts[1]!.label, k).toBe("no City roof record since 2015");
    }
  });

  it("reads a City Roof permit with no date as an unknown roof, never as no record (review, 2026-12-10)", async () => {
    const DAY3 = "2026-06-14";
    const here = { lat: 43.4704, lng: -96.6192 };
    await report("hail", 1.25, 43.47, -96.62, `${DAY3}T22:00:00Z`);
    await building("p-undated", here, { address: "2400 Walk Ave" });
    await permit("2400 Walk Ave", "Finaled", "Reshingle", null, here);
    const r = await get(w.ownerA, `day=${DAY3}`);
    expect(r.status).toBe(200);
    const row = r.body.rows.find((x: { buildingId: string }) => x.buildingId === ids["p-undated"]) as { score: number | null; tier: string | null; parts: Array<{ points: number | null; label: string }> };
    expect(row.score).toBeNull();
    expect(row.tier).toBeNull();
    expect(row.parts[1]!.points).toBeNull();
    expect(row.parts.some((p) => p.label === "no City roof record since 2015")).toBe(false);
  });

  it("reads an undated City Roof permit beside a dated one as an unknown roof, unless the dated one is after the storm day", async () => {
    const DAY4 = "2026-06-16";
    const older = { lat: 43.4804, lng: -96.6392 };
    const newer = { lat: 43.4804, lng: -96.6376 };
    await report("hail", 1.25, 43.48, -96.64, `${DAY4}T22:00:00Z`);
    await building("p-undated-old", older, { address: "2500 Walk Ave" });
    await building("p-undated-after", newer, { address: "2600 Walk Ave" });
    // An undated permit beside a permit from 2008: the undated one may be the newer, so the roof is unknown, not +15 from the dated one.
    await permit("2500 Walk Ave", "Finaled", "Reshingle", noon(2008, 5, 1), older);
    await permit("2500 Walk Ave", "Finaled", "Reshingle", null, older);
    // An undated permit beside one dated after the storm day: the -40 stands whatever the undated one is.
    await permit("2600 Walk Ave", "Finaled", "Reshingle", noon(2026, 8, 1), newer);
    await permit("2600 Walk Ave", "Finaled", "Reshingle", null, newer);
    const r = await get(w.ownerA, `day=${DAY4}`);
    expect(r.status).toBe(200);
    const row = (k: string) => r.body.rows.find((x: { buildingId: string }) => x.buildingId === ids[k]) as { score: number | null; tier: string | null; parts: Array<{ points: number | null; label: string }> };
    expect(row("p-undated-old")).toMatchObject({ score: null, tier: null });
    expect(row("p-undated-old").parts[1]).toMatchObject({ points: null, label: "roof record unknown: a City Roof permit with no date" });
    expect(row("p-undated-after").parts[1]).toMatchObject({ points: -40 });
    expect(row("p-undated-after").parts[1]!.label).toBe("Roof permit after the storm (2026-08-01)");
  });

  it("reads hail at a radar-only building from the stored radar estimate, and a no-echo cell as unknown hail, never 0", async () => {
    const DAY5 = "2026-06-18";
    // A 3 by 3 grid: its centre cell (43.39, -96.39) holds 30 mm (1.18 in); every other cell is -1 (no echo). The only report is a 65 mph wind report in the
    // no-echo corner cell (43.40, -96.40). The radar-only building is more than 1 km from that report, and no hail report exists on the day.
    const radar = { lat: 43.39, lng: -96.39 };
    const noEcho = { lat: 43.4002, lng: -96.4002 };
    await w.pool.query(
      `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
       values ('us-sd-sioux-falls', 'mrms_mesh_max_1440', '2026-06-19T12:00:00Z', 'synthetic/walk-grid-2.grib2', 43.40, -96.40, 3, 3, 0.01, 0.01, $1, 30)`,
      [[-1, -1, -1, -1, 30, -1, -1, -1, -1]],
    );
    await report("wind", 65, 43.4002, -96.4002, `${DAY5}T22:00:00Z`);
    await building("radar-only", radar, { address: "3100 Walk Ave" });
    await building("no-echo", noEcho, { address: "3200 Walk Ave" });
    const r = await get(w.ownerA, `day=${DAY5}`);
    expect(r.status).toBe(200);
    expect(r.body.reportsUsed.hail).toBe(0);
    const row = (k: string) => r.body.rows.find((x: { buildingId: string }) => x.buildingId === ids[k]) as { score: number | null; tier: string | null; hailInches: number | null; parts: Array<{ points: number | null; label: string }> };
    expect(row("radar-only")).toMatchObject({ score: 45, tier: "B", hailInches: 1.18 });
    expect(row("radar-only").parts[0]).toMatchObject({ points: 35, label: "radar estimate 1.18 in (not a hail report)" });
    expect(row("no-echo")).toMatchObject({ score: null, tier: null, hailInches: null });
    expect(row("no-echo").parts[0]).toMatchObject({ points: null });
    expect(row("no-echo").parts[1]).toMatchObject({ points: 10 });
    expect(r.body.counts.tiers.unknown).toBeGreaterThanOrEqual(1);
  });

  it("gives the same list when run twice, and honours the limit (at most 500)", async () => {
    const a = await get(w.ownerA);
    const b = await get(w.ownerA);
    expect(b.body).toEqual(a.body);
    const one = await get(w.ownerA, `day=${DAY}&limit=1`);
    expect(one.body.shown).toBe(1);
    expect(one.body.total).toBe(a.body.total);
    expect(one.body.rows[0].buildingId).toBe(a.body.rows[0].buildingId);
    expect((await get(w.ownerA, `day=${DAY}&limit=100000`)).body.limit).toBe(500);
    expect((await get(w.ownerA, `day=${DAY}&limit=0`)).status).toBe(400);
    expect((await get(w.ownerA, `day=2026-02-30`)).status).toBe(400);
    expect((await get(w.ownerA, ``)).status).toBe(400);
  });

  it("a day with no storm lists nothing", async () => {
    const r = await get(w.ownerA, "day=2026-01-01");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ total: 0, shown: 0, rows: [] });
  });

  it("holds no owner name, mailing address, contractor, phone or email in any answer", async () => {
    const text = JSON.stringify((await get(w.ownerA)).body);
    expect(text).not.toMatch(CITY_OWNER_TEXT);
    expect(text).not.toMatch(CITY_MAILING_TEXT);
    expect(text).not.toMatch(CITY_CONTRACTOR_TEXT);
    expect(text).not.toMatch(/phone|email|@/i);
    const keys = new Set<string>();
    const walk = (v: unknown) => (Array.isArray(v) ? v.forEach(walk) : v && typeof v === "object" ? Object.entries(v).forEach(([k, x]) => (keys.add(k), walk(x))) : undefined);
    walk(JSON.parse(text));
    for (const k of keys) expect(k, k).not.toMatch(/owner|mailing|contractor|phone|email/i);
  });

  it("leaves the sample storm out of the walk list: the same spot on a real storm day still lists buildings", async () => {
    const SAMPLE_DAY = "2026-06-20";
    const REAL_DAY = "2026-06-21";
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', 'on', true)");
      await c.query("select set_config('rooftec_sample.company', $1, true)", [w.companyA]);
      await c.query(
        `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
         values ('us-sd-sioux-falls', 'spc_daily', 'walk-sample-storm', 'hail', $1, 1.75, 'in', st_setsrid(st_makepoint($3, $2), 4326)::geography, true)`,
        [`${SAMPLE_DAY}T22:00:00Z`, HAIL.lat, HAIL.lng],
      );
      await c.query("commit");
    } finally {
      c.release();
    }
    await report("hail", 1.75, HAIL.lat, HAIL.lng, `${REAL_DAY}T22:00:00Z`);
    const real = await get(w.ownerA, `day=${REAL_DAY}`);
    expect(real.status, JSON.stringify(real.body)).toBe(200);
    expect(real.body.rows.length).toBeGreaterThan(0); // the control
    const sample = await get(w.ownerA, `day=${SAMPLE_DAY}`);
    expect(sample.status, JSON.stringify(sample.body)).toBe(200);
    expect(sample.body.rows).toEqual([]);
    // The canvass selection near a storm day's reports leaves it out too.
    const control = await w.request(w.ownerA, "GET", `/api/canvass/selection?stormDay=${REAL_DAY}&km=1`);
    expect(control.status, JSON.stringify(control.body)).toBe(200);
    expect(control.body.total).toBeGreaterThan(0);
    const sel = await w.request(w.ownerA, "GET", `/api/canvass/selection?stormDay=${SAMPLE_DAY}&km=1`);
    expect(sel.status, JSON.stringify(sel.body)).toBe(200);
    expect(sel.body.total).toBe(0);
  });

  it("takes stormDay on a territory only as a calendar day", async () => {
    const box = { west: -96.5, south: 43.4, east: -96.499, north: 43.401 };
    expect((await w.request(w.ownerA, "POST", "/api/territories", { name: "Bad day", ...box, stormDay: "2026-13-01" })).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", "/api/territories", { name: "Bad day", ...box, stormDay: 20260610 })).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", "/api/territories", { name: "No day", ...box })).status).toBe(201);
    const { rows } = await w.pool.query("select name, storm_day::text as d from territory where name in ('No day', 'Walk day') order by name");
    expect(rows).toEqual([{ name: "No day", d: null }, { name: "Walk day", d: DAY }]);
  });
});
