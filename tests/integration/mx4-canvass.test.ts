import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

// MX4 (2026-11-08): canvassing on the shared building index (migration 024). Synthetic buildings and members only.

async function building(w: World, lat: number, lng: number, residential = true) {
  const { rows } = await w.pool.query<{ id: string }>(
    `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
     values ('us-sd-sioux-falls', 'usa_structures', $1, $4, $5, st_setsrid(st_makepoint($3, $2), 4326),
             st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now())
     returning id`,
    [randomUUID(), lat, lng, residential ? "Residential" : "Commercial", residential ? "Single Family Dwelling" : "Retail"],
  );
  return rows[0]!.id;
}

// Do not knock needs a reason (A42a-1, W20).
const status = (s: string) => ({ idempotencyKey: randomUUID(), kind: "status", status: s, ...(s === "do_not_knock" ? { dnkReason: "sign_posted" } : {}) });

describe.skipIf(!hasDatabase)("canvassing (MX4)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => w?.close());

  it("refuses a door-knock outcome until the canvasser's peddler licence is on file, and allows Do not knock without one (W6)", async () => {
    const b = await building(w, 43.501, -96.701);
    const before = await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, status("interested"));
    expect(before.status).toBe(409);
    expect(before.body.error).toBe("peddler_licence_required");
    // An Estimator cannot record a licence; the Owner/Admin can.
    expect((await w.request(w.estimatorA, "POST", "/api/canvass/licences", { membershipId: w.estimatorA.membershipId, licenceNumber: "PL-2026-001" })).status).toBe(403);
    const lic = await w.request(w.ownerA, "POST", "/api/canvass/licences", { membershipId: w.estimatorA.membershipId, licenceNumber: "PL-2026-001", expiresOn: "2099-12-31" });
    expect(lic.status).toBe(201);
    const after = await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, status("interested"));
    expect(after.status).toBe(201);
    expect(after.body.canvass).toMatchObject({ status: "interested", statusWords: "Interested" });
    // An expired licence counts as none.
    await w.request(w.ownerA, "POST", "/api/canvass/licences", { membershipId: w.estimatorA.membershipId, licenceNumber: "PL-2020-009", expiresOn: "2020-12-31" });
    expect((await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, status("no_answer"))).body.error).toBe("peddler_licence_required");
    await w.request(w.ownerA, "POST", "/api/canvass/licences", { membershipId: w.estimatorA.membershipId, licenceNumber: "PL-2026-001", expiresOn: null });
  });

  it("keeps Do not knock for good, in the route and in the database itself (LP3)", async () => {
    const b = await building(w, 43.502, -96.702);
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, status("do_not_knock"))).status).toBe(201);
    const again = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, status("not_visited"));
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("do_not_knock_permanent");
    // The database's guard holds the rule even for a write that skips the route (the owner's session, as the Owner/Admin).
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      await expect(
        c.query(
          `insert into canvass_event (company_id, building_id, kind, status, idempotency_key, request_sha256, actor)
           values ($1, $2, 'status', 'not_visited', $3, repeat('a', 64), $4)`,
          [w.companyA, b, randomUUID(), w.ownerA.userId],
        ),
      ).rejects.toThrow(/do_not_knock_permanent/);
    } finally {
      await c.query("rollback");
      c.release();
    }
    // History is append-only.
    await expect(w.pool.query("update canvass_event set status = 'interested' where building_id = $1", [b])).rejects.toThrow(/append/i);
  });

  it("replays a repeated key, refuses a reused one, and keeps notes and history newest first", async () => {
    const b = await building(w, 43.503, -96.703);
    const note = { idempotencyKey: randomUUID(), kind: "note", note: "Gutter guard loose on the north side." };
    const first = await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, note);
    const replay = await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, note);
    expect([first.status, replay.status]).toEqual([201, 200]);
    expect(replay.body.replayed).toBe(true);
    const reused = await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, { ...note, note: "Something else" });
    expect(reused.status).toBe(409);
    await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, status("no_answer"));
    const detail = await w.request(w.estimatorA, "GET", `/api/canvass/buildings/${b}`);
    expect(detail.body.history.map((h: { kind: string }) => h.kind)).toEqual(["status", "note"]);
    expect(detail.body.history[1].note).toBe("Gutter guard loose on the north side.");
    expect(detail.body.directions.apple).toMatch(/^https:\/\/maps\.apple\.com\/\?daddr=43\.503000,-96\.703000$/);
    expect(detail.body.me).toMatchObject({ canManage: false });
    expect(detail.body.canvassers).toEqual([]);
  });

  it("lets only Owner/Admin assign, one building or a selection, and only to an active Owner/Admin or Estimator", async () => {
    const a1 = await building(w, 43.504, -96.704);
    const a2 = await building(w, 43.5041, -96.7041);
    const est = await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${a1}/events`, { idempotencyKey: randomUUID(), kind: "assign", assignedTo: w.estimatorA.membershipId });
    expect(est.status).toBe(403);
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${a1}/events`, { idempotencyKey: randomUUID(), kind: "assign", assignedTo: w.crewA.membershipId })).status).toBe(400);
    const key = randomUUID();
    const bulk = await w.request(w.ownerA, "POST", "/api/canvass/assign", { idempotencyKey: key, buildingIds: [a1, a2], assignedTo: w.estimatorA.membershipId });
    expect(bulk.status).toBe(201);
    expect(bulk.body.assigned).toBe(2);
    expect((await w.request(w.ownerA, "POST", "/api/canvass/assign", { idempotencyKey: key, buildingIds: [a2, a1], assignedTo: w.estimatorA.membershipId })).body.replayed).toBe(true);
    const d = await w.request(w.ownerA, "GET", `/api/canvass/buildings/${a2}`);
    expect(d.body.assignedTo).toBe(w.estimatorA.membershipId);
    expect(d.body.canvassers.map((m: { id: string }) => m.id)).toContain(w.estimatorA.membershipId);
    expect(d.body.canvassers.map((m: { id: string }) => m.id)).not.toContain(w.crewA.membershipId);
  });

  it("selects residential buildings in a box, a territory or near a storm day's reports, with counts by status, and never makes leads", async () => {
    const inside = await building(w, 43.6001, -96.6001);
    const inside2 = await building(w, 43.6002, -96.6002);
    await building(w, 43.6003, -96.6003, false); // commercial: not in a canvass selection
    await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${inside}/events`, status("not_interested"));
    const view = await w.request(w.estimatorA, "GET", "/api/canvass/selection?west=-96.601&south=43.599&east=-96.599&north=43.601");
    expect(view.status).toBe(200);
    expect(view.body.total).toBe(2);
    expect(view.body.byStatus).toMatchObject({ not_interested: 1, not_visited: 1 });
    expect(view.body.words.selection).toMatch(/never creates leads/);
    const filtered = await w.request(w.estimatorA, "GET", "/api/canvass/selection?west=-96.601&south=43.599&east=-96.599&north=43.601&status=not_visited");
    expect(filtered.body.buildings.map((b: { id: string }) => b.id)).toEqual([inside2]);
    // A territory from the same box (Owner/Admin draws it; an Estimator reads it).
    expect((await w.request(w.estimatorA, "POST", "/api/territories", { name: "North test", west: -96.601, south: 43.599, east: -96.599, north: 43.601 })).status).toBe(403);
    const t = await w.request(w.ownerA, "POST", "/api/territories", { name: "North test", west: -96.601, south: 43.599, east: -96.599, north: 43.601, assignedTo: w.estimatorA.membershipId });
    expect(t.status).toBe(201);
    expect((await w.request(w.ownerA, "POST", "/api/territories", { name: "north TEST", west: -96.601, south: 43.599, east: -96.599, north: 43.601 })).status).toBe(409);
    const list = await w.request(w.estimatorA, "GET", "/api/territories");
    expect(list.body.territories.find((x: { id: string }) => x.id === t.body.id)).toMatchObject({ name: "North test", buildings: 2, assignedTo: w.estimatorA.membershipId });
    expect((await w.request(w.estimatorA, "GET", `/api/canvass/selection?territory=${t.body.id}`)).body.total).toBe(2);
    // Near a storm day's hail report (storm day 2025-07-09: a report at 05:42 UTC on July 10).
    await w.pool.query(
      `insert into storm_report (region_key, source, source_key, kind, occurred_at, location, magnitude, unit, preliminary)
       values ('us-sd-sioux-falls', 'spc_daily', $1, 'hail', '2025-07-10T05:42:00Z', st_setsrid(st_makepoint(-96.6005, 43.6005), 4326)::geography, 1.25, 'in', true)`,
      [`mx4-${randomUUID()}`],
    );
    const storm = await w.request(w.estimatorA, "GET", "/api/canvass/selection?stormDay=2025-07-09&km=1");
    expect(storm.body.buildings.map((b: { id: string }) => b.id)).toEqual(expect.arrayContaining([inside, inside2]));
    // No property was made by any of it.
    const props = await w.pool.query("select count(*)::int as n from property where building_id = any($1)", [[inside, inside2]]);
    expect(props.rows[0].n).toBe(0);
    // Retire: the territory stays as it was, and leaves the list.
    const rev = list.body.territories.find((x: { id: string }) => x.id === t.body.id).revision;
    expect((await w.request(w.ownerA, "PATCH", `/api/territories/${t.body.id}`, { revision: rev, retired: true })).status).toBe(200);
    // Gates 3: a retired territory warns, and the edit goes through once acknowledged (migration 364).
    const retiredAt = (await w.pool.query("select retired_at from territory where id = $1", [t.body.id])).rows[0].retired_at;
    const edit = { revision: rev + 1, name: "Again" }; // left out, retired keeps the territory retired (review, 2026-12-16)
    const warned = await w.request(w.ownerA, "PATCH", `/api/territories/${t.body.id}`, edit);
    expect([warned.status, warned.body.error]).toEqual([409, "acknowledge_required"]);
    expect(warned.body.warnings.map((x: { key: string }) => x.key)).toEqual(["canvass.edit_retired_territory"]);
    expect((await w.pool.query("select name from territory where id = $1", [t.body.id])).rows[0].name).toBe("North test");
    const fixed = await w.request(w.ownerA, "PATCH", `/api/territories/${t.body.id}`, { ...edit, acknowledge: [warned.body.warnings[0].fingerprint] });
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(200);
    const after = (await w.pool.query("select name, retired_at from territory where id = $1", [t.body.id])).rows[0];
    expect(after.name).toBe("Again");
    expect(after.retired_at).toEqual(retiredAt); // still retired, at its first retired time
    expect((await w.pool.query("select warning_key from warning_ack where subject_id = $1", [t.body.id])).rows).toEqual([{ warning_key: "canvass.edit_retired_territory" }]);
    expect((await w.request(w.estimatorA, "GET", "/api/territories")).body.territories.map((x: { id: string }) => x.id)).not.toContain(t.body.id);
  });

  it("keeps each company's canvassing apart, refuses Crew, and exports only the company's rows with the credit", async () => {
    const b = await building(w, 43.505, -96.705);
    await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, status("do_not_knock"));
    // Company B sees the same building with no status of A's, and may record its own.
    const other = await w.request(w.ownerB, "GET", `/api/canvass/buildings/${b}`);
    expect(other.body.status).toBeNull();
    expect(other.body.history).toEqual([]);
    expect((await w.request(w.ownerB, "POST", `/api/canvass/buildings/${b}/events`, status("not_visited"))).status).toBe(201);
    // Crew: no Maps, no canvassing.
    expect((await w.request(w.crewA, "GET", `/api/canvass/buildings/${b}`)).status).toBe(403);
    expect((await w.request(w.crewA, "POST", `/api/canvass/buildings/${b}/events`, status("not_visited"))).status).toBe(403);
    // The export: Owner/Admin only, the company's rows, no contact column, the credit last.
    expect((await w.request(w.estimatorA, "GET", "/api/canvass/export.csv")).status).toBe(403);
    const res = await fetch(`${w.baseURL}/api/canvass/export.csv`, { headers: { cookie: w.ownerA.cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/csv/);
    const lines = (await res.text()).trimEnd().split("\r\n");
    expect(lines[0]).toBe("building_id,latitude,longitude,status,status_words,dnk_reason,status_at,assigned_to,notes,last_activity_at");
    expect(lines.some((l) => l.startsWith(`${b},`) && l.includes(",do_not_knock,Do not knock,Sign posted,"))).toBe(true);
    expect(lines.at(-1)).toMatch(/^"?Building locations: .*CC BY 4\.0/);
    const bRes = await fetch(`${w.baseURL}/api/canvass/export.csv`, { headers: { cookie: w.ownerB.cookie } });
    const bLines = (await bRes.text()).trimEnd().split("\r\n");
    expect(bLines.filter((l) => l.startsWith(`${b},`)).every((l) => l.includes(",Not visited,,") || l.includes(",not_visited,"))).toBe(true);
    // The map layer: the company's statuses in a box.
    const map = await w.request(w.ownerA, "GET", "/api/canvass?west=-96.706&south=43.504&east=-96.704&north=43.506");
    expect(map.body.buildings).toEqual(expect.arrayContaining([expect.objectContaining({ id: b, status: "do_not_knock" })]));
  });

  it("leaves the sample court's knocks out of the selection's counts and the CSV unless includeSample=1", async () => {
    const real = await building(w, 44.5, -97.5);
    // A sample building: the importer's own insert, tagged by the transaction's setting (migration 311).
    const c = await w.pool.connect();
    let sample: string;
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', 'on', true)");
      await c.query("select set_config('rooftec_sample.company', $1, true)", [w.companyA]);
      sample = (
        await c.query<{ id: string }>(
          `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
           values ('us-sd-sioux-falls', 'sample', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint(-97.5001, 44.5001), 4326),
                   st_multi(st_makeenvelope(-97.5002, 44.5000, -97.5000, 44.5002, 4326)), 'synthetic', now()) returning id`,
          [randomUUID()],
        )
      ).rows[0]!.id;
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
    for (const id of [real, sample]) expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${id}/events`, status("do_not_knock"))).status).toBe(201);
    const box = "west=-97.51&south=44.49&east=-97.49&north=44.51";

    const plain = await w.request(w.ownerA, "GET", `/api/canvass/selection?${box}`);
    expect(plain.status).toBe(200);
    expect(plain.body.byStatus.do_not_knock).toBe(1);
    expect(plain.body.total).toBe(1);
    expect(plain.body.buildings.map((b: { id: string }) => b.id).sort(), "the dots still show the sample building so the court can be walked").toEqual([real, sample].sort());
    const withSample = await w.request(w.ownerA, "GET", `/api/canvass/selection?${box}&includeSample=1`);
    expect(withSample.body.byStatus.do_not_knock).toBe(2);
    expect(withSample.body.total).toBe(2);

    const csv = async (q = "") => (await (await fetch(`${w.baseURL}/api/canvass/export.csv${q}`, { headers: { cookie: w.ownerA.cookie } })).text()).split("\r\n");
    const without = await csv();
    expect(without.some((l) => l.startsWith(`${real},`))).toBe(true);
    expect(without.some((l) => l.startsWith(`${sample},`))).toBe(false);
    const withBoth = await csv("?includeSample=1");
    expect(withBoth.some((l) => l.startsWith(`${sample},`))).toBe(true);
    expect(withBoth.some((l) => l.startsWith(`${real},`))).toBe(true);
  });
});
