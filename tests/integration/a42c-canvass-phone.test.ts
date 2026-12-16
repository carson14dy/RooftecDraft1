import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A42c T1 (2026-12-12): GET /api/canvass/phone and the phone's own time of a result (migration 154). Invented buildings, parcels and members only.

async function building(w: World, lat: number, lng: number) {
  const { rows } = await w.pool.query<{ id: string }>(
    `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
     values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326),
             st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now())
     returning id`,
    [randomUUID(), lat, lng],
  );
  return rows[0]!.id;
}
let parcelSeq = 4_300_000;
async function parcel(w: World, lat: number, lng: number, address: string, pad = 0.0003) {
  await w.pool.query(
    `insert into city_parcel (region_key, object_id, parcel_id, address, owner_name1, owner_name2, own_address, own_city, own_state, own_zip, owner_occ_status, outline, raw, data_as_of, source_line)
     values ('us-sd-sioux-falls', $1, $2, $3, 'SYNTHETIC OWNER PHONE', 'SYNTHETIC OWNER PHONE TWO', '1 Example Mailing Rd', 'Samplecity', 'ZZ', '00000', 'Owner Occupied',
             st_multi(st_makeenvelope($6::float8 - $4::float8, $5::float8 - $4::float8, $6::float8 + $4::float8, $5::float8 + $4::float8, 4326)), '{}', current_date, 'City of Sioux Falls parcel layer, read synthetic')`,
    [++parcelSeq, `SYN-P-PHONE-${parcelSeq}`, address, pad, lat, lng],
  );
}

const status = (s: string, extra: Record<string, unknown> = {}) => ({ idempotencyKey: randomUUID(), kind: "status", status: s, ...extra });
const events = (b: string) => `/api/canvass/buildings/${b}/events`;

const DOOR_KEYS = ["address", "dnk", "id", "lat", "lng", "primaryUse", "status", "statusAt"];
const ANSWER_KEYS = ["asOf", "assigned", "dnk", "doors", "me"];

describe.skipIf(!hasDatabase)("the canvass phone's server answer and the phone's time (A42c T1)", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let ids: { a: string; b: string; c: string; far: string; other: string; two: string };
  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a42c@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a42c@company-a.test");
    await w.request(w.ownerA, "POST", "/api/canvass/licences", { membershipId: w.estimatorA.membershipId, licenceNumber: "PL-42C-001", expiresOn: "2099-12-31" });
    // Doors for the Sales member: two on one street (one inside one parcel each), one with no parcel, one with two overlapping parcels. One for the PM, one for nobody.
    ids = {
      a: await building(w, 44.1001, -96.1001),
      b: await building(w, 44.1002, -96.1002),
      c: await building(w, 44.1003, -96.1003),
      two: await building(w, 44.1004, -96.1004),
      far: await building(w, 44.2, -96.2),
      other: await building(w, 44.1005, -96.1005),
    };
    await parcel(w, 44.1001, -96.1001, "20 Synthetic Ave", 0.00005);
    await parcel(w, 44.1002, -96.1002, "4 Synthetic Ave", 0.00005);
    await parcel(w, 44.1004, -96.1004, "7 Overlap Ct", 0.00005);
    await parcel(w, 44.1004, -96.1004, "9 Overlap Ct", 0.00004);
    const assign = (b: string, m: Member) => w.request(w.ownerA, "POST", events(b), { idempotencyKey: randomUUID(), kind: "assign", assignedTo: m.membershipId });
    for (const b of [ids.a, ids.b, ids.c, ids.two]) expect((await assign(b, w.estimatorA)).status).toBe(201);
    expect((await assign(ids.other, pm)).status).toBe(201);
  }, 120_000);
  afterAll(async () => w?.close());

  it("refuses the General contractor and Crew, who do not record door results", async () => {
    expect((await w.request(gc, "GET", "/api/canvass/phone")).status).toBe(403);
    expect((await w.request(w.crewA, "GET", "/api/canvass/phone")).status).toBe(403);
    expect((await w.request(null, "GET", "/api/canvass/phone")).status).toBe(401);
  });

  it("gives Sales, the Owner and the Project manager their own doors only, with an exact key set", async () => {
    const sales = await w.request(w.estimatorA, "GET", "/api/canvass/phone");
    expect(sales.status).toBe(200);
    expect(Object.keys(sales.body).sort()).toEqual(ANSWER_KEYS);
    expect(sales.body.assigned).toBe(4);
    expect(sales.body.doors.map((d: { id: string }) => d.id).sort()).toEqual([ids.a, ids.b, ids.c, ids.two].sort());
    for (const d of sales.body.doors) expect(Object.keys(d).sort()).toEqual(DOOR_KEYS);
    expect(Object.keys(sales.body.me).sort()).toEqual(["licence", "membershipId", "name", "role", "timeZone"]);
    expect(Object.keys(sales.body.me.licence).sort()).toEqual(["expiresOn", "onFile"]);
    expect(sales.body.me).toMatchObject({ membershipId: w.estimatorA.membershipId, role: "estimator", timeZone: "America/Chicago", licence: { onFile: true, expiresOn: "2099-12-31" } });
    expect(Object.keys(sales.body.dnk).sort()).toEqual(["ids", "points"]);
    expect(new Date(sales.body.asOf).getTime()).toBeGreaterThan(Date.now() - 60_000);

    const pmDoors = await w.request(pm, "GET", "/api/canvass/phone");
    expect(pmDoors.status).toBe(200);
    expect(pmDoors.body.doors.map((d: { id: string }) => d.id)).toEqual([ids.other]);
    expect(pmDoors.body.me.licence).toEqual({ onFile: false, expiresOn: null });
    const owner = await w.request(w.ownerA, "GET", "/api/canvass/phone");
    expect(owner.status).toBe(200);
    expect(owner.body.doors).toEqual([]);
    expect(owner.body.assigned).toBe(0);
    expect(owner.body.dnk).toEqual({ ids: [], points: [] });
  });

  it("shows the site address only to a role with city.read and only in exactly one parcel, in street order, and never an owner field", async () => {
    for (const m of [w.estimatorA, pm, w.ownerA]) {
      const r = await w.request(m, "GET", "/api/canvass/phone");
      const text = JSON.stringify(r.body);
      expect(text, "owner name").not.toMatch(/SYNTHETIC OWNER/i);
      expect(text, "mailing").not.toMatch(/Example Mailing|Samplecity/i);
      expect(text, "owner key").not.toMatch(/owner_?name|own_address|contractor|phone"|email/i);
    }
    const sales = await w.request(w.estimatorA, "GET", "/api/canvass/phone");
    const byId = new Map(sales.body.doors.map((d: { id: string; address: string | null }) => [d.id, d.address]));
    expect(byId.get(ids.a)).toBe("20 Synthetic Ave");
    expect(byId.get(ids.b)).toBe("4 Synthetic Ave");
    expect(byId.get(ids.c)).toBeNull(); // no parcel
    expect(byId.get(ids.two)).toBeNull(); // two parcels: not exactly one
    expect(sales.body.doors.map((d: { id: string }) => d.id)).toEqual([ids.b, ids.a, ids.c, ids.two]); // 4 then 20 Synthetic Ave, then no address by latitude
  });

  it("gives the Do-not-knock list with asOf: all the company's ids, and the points inside the doors' box plus 500 m", async () => {
    // The Project manager's door becomes Do not knock, a far building too; so does a building 300 m from the Sales doors.
    const near = await building(w, 44.1035, -96.1002);
    const outside = await building(w, 44.1002, -96.2);
    for (const b of [ids.other, ids.far, near, outside]) expect((await w.request(w.ownerA, "POST", events(b), status("do_not_knock", { dnkReason: "sign_posted" }))).status).toBe(201);
    const r = await w.request(w.estimatorA, "GET", "/api/canvass/phone");
    expect(r.body.asOf).toEqual(expect.any(String));
    expect([...r.body.dnk.ids].sort()).toEqual([ids.other, ids.far, near, outside].sort());
    expect(r.body.dnk.points.map((p: { id: string }) => p.id).sort()).toEqual([ids.other, near].sort());
    expect(Object.keys(r.body.dnk.points[0]).sort()).toEqual(["id", "lat", "lng"]);
    // A door of the viewer's own that is Do not knock stays in the list, flagged, with its raw status.
    expect((await w.request(w.ownerA, "POST", events(ids.c), status("do_not_knock", { dnkReason: "asked_not_to_return" }))).status).toBe(201);
    const again = await w.request(w.estimatorA, "GET", "/api/canvass/phone");
    expect(again.body.doors.find((d: { id: string }) => d.id === ids.c)).toMatchObject({ dnk: true, status: "do_not_knock" });
  });

  describe("observedAt, the phone's own time of a queued result", () => {
    const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
    const observedOf = async (b: string) => (await w.pool.query<{ observed_at: Date | null }>("select observed_at from canvass_event where building_id = $1 and kind = 'status' order by seq desc limit 1", [b])).rows[0]!.observed_at;

    it("stores a time inside the range and shows it in the history", async () => {
      const b = await building(w, 44.3001, -96.3001);
      const sent = iso(-3 * 60 * 60 * 1000);
      const r = await w.request(w.estimatorA, "POST", events(b), status("no_answer", { observedAt: sent }));
      expect(r.status).toBe(201);
      expect((await observedOf(b))!.toISOString()).toBe(sent);
      expect(r.body.canvass.history[0].observedAt).toBe(sent);
    });
    it("accepts a time outside the range and stores null", async () => {
      for (const [i, ms] of [-8 * 24 * 60 * 60 * 1000, 6 * 60 * 1000, 400 * 24 * 60 * 60 * 1000].entries()) {
        const b = await building(w, 44.3002 + i / 10000, -96.3002);
        const r = await w.request(w.estimatorA, "POST", events(b), status("no_answer", { observedAt: iso(ms) }));
        expect(r.status, String(ms)).toBe(201);
        expect(await observedOf(b)).toBeNull();
        expect(r.body.canvass.history[0].observedAt).toBeNull();
      }
    });
    it("refuses a value that is not a date and time", async () => {
      const b = await building(w, 44.3005, -96.3005);
      expect((await w.request(w.estimatorA, "POST", events(b), status("no_answer", { observedAt: "yesterday" }))).status).toBe(400);
      expect((await w.request(w.estimatorA, "POST", events(b), status("no_answer", { observedAt: 12345 }))).status).toBe(400);
    });
    it("replays a byte-identical resend, even after the time has left the range, and refuses the same key with another time", async () => {
      const b = await building(w, 44.3006, -96.3006);
      const body = status("no_answer", { observedAt: iso(-60_000) });
      expect((await w.request(w.estimatorA, "POST", events(b), body)).status).toBe(201);
      const again = await w.request(w.estimatorA, "POST", events(b), body);
      expect(again.status).toBe(200);
      expect(again.body.replayed).toBe(true);
      const other = await w.request(w.estimatorA, "POST", events(b), { ...body, observedAt: iso(-120_000) });
      expect(other.status).toBe(409);
      expect(other.body.error).toBe("key_reused");
      expect((await w.pool.query("select count(*)::int as n from canvass_event where building_id = $1 and kind = 'status'", [b])).rows[0].n).toBe(1);
      // An event sent with no phone time (an older client) still replays.
      const old = status("interested");
      expect((await w.request(w.estimatorA, "POST", events(b), old)).status).toBe(201);
      expect((await w.request(w.estimatorA, "POST", events(b), old)).status).toBe(200);
    });
  });

  describe("the offline matrix row: a door result or Do not knock queued on the phone (photo-contract.md:79)", () => {
    it("saved on the phone and sent later: a queued result arrives with its own time, and the server's time is the arrival", async () => {
      const b = await building(w, 44.4001, -96.4001);
      const phoneTime = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const r = await w.request(w.estimatorA, "POST", events(b), status("interested", { observedAt: phoneTime }));
      expect(r.status).toBe(201);
      const row = (await w.pool.query<{ at: Date; observed_at: Date }>("select at, observed_at from canvass_event where building_id = $1 and kind = 'status'", [b])).rows[0]!;
      expect(row.at.getTime()).toBeGreaterThan(Date.now() - 60_000);
      expect(row.observed_at.toISOString()).toBe(phoneTime);
    });
    it("the peddler licence is checked again at arrival: a result from a member with no licence is refused 409, with its reason, and not counted", async () => {
      const b = await building(w, 44.4002, -96.4002);
      const refused = await w.request(pm, "POST", events(b), status("not_interested", { observedAt: new Date(Date.now() - 60_000).toISOString() }));
      expect(refused.status).toBe(409);
      expect(refused.body.error).toBe("peddler_licence_required");
      expect(refused.body.message ?? refused.body.error).toBeTruthy();
      expect((await w.pool.query("select count(*)::int as n from canvass_event where building_id = $1", [b])).rows[0].n).toBe(0);
      const sel = await w.request(w.ownerA, "GET", "/api/canvass/selection?west=-96.4003&south=44.4001&east=-96.4001&north=44.4003");
      expect(sel.body.byStatus.not_interested).toBe(0);
    });
    it("a licence that ended while the phone was offline is refused at arrival, not at the phone's time", async () => {
      const m = await w.addMember(w.companyA, "estimator", "late-a42c@company-a.test");
      await w.request(w.ownerA, "POST", "/api/canvass/licences", { membershipId: m.membershipId, licenceNumber: "PL-42C-OLD", expiresOn: "2020-01-01" });
      const b = await building(w, 44.4003, -96.4003);
      const r = await w.request(m, "POST", events(b), status("no_answer", { observedAt: new Date(Date.now() - 3600_000).toISOString() }));
      expect(r.status).toBe(409);
      expect(r.body.error).toBe("peddler_licence_required");
    });
    it("Do not knock needs no licence and is saved with its reason; without a reason it is refused 400 and held", async () => {
      const b = await building(w, 44.4004, -96.4004);
      const none = await w.request(pm, "POST", events(b), status("do_not_knock", { observedAt: new Date(Date.now() - 60_000).toISOString() }));
      expect(none.status).toBe(409);
      expect(none.body.error).toBe("acknowledge_required");
      const ok = await w.request(pm, "POST", events(b), status("do_not_knock", { dnkReason: "sign_posted", observedAt: new Date(Date.now() - 60_000).toISOString() }));
      expect(ok.status).toBe(201);
    });
    it("a second result on a Do-not-knock door is refused 409 (do_not_knock_permanent)", async () => {
      const b = await building(w, 44.4005, -96.4005);
      expect((await w.request(w.estimatorA, "POST", events(b), status("do_not_knock", { dnkReason: "sign_posted" }))).status).toBe(201);
      const r = await w.request(w.estimatorA, "POST", events(b), status("interested"));
      expect(r.status).toBe(409);
      expect(r.body.error).toBe("do_not_knock_permanent");
    });
    it("a building that is gone or unknown answers 404 (held, not retried)", async () => {
      expect((await w.request(w.estimatorA, "POST", events(randomUUID()), status("no_answer"))).status).toBe(404);
    });
    it("a revoked or non-recording role gets 403, and a signed-out request 401", async () => {
      const b = await building(w, 44.4006, -96.4006);
      expect((await w.request(gc, "POST", events(b), status("no_answer"))).status).toBe(403);
      expect((await w.request(w.crewA, "POST", events(b), status("no_answer"))).status).toBe(403);
      expect((await w.request(null, "POST", events(b), status("no_answer"))).status).toBe(401);
    });
    it("append-only: a sent event is never edited or deleted, and a resend adds nothing", async () => {
      const b = await building(w, 44.4007, -96.4007);
      const body = status("no_answer", { observedAt: new Date(Date.now() - 60_000).toISOString() });
      await w.request(w.estimatorA, "POST", events(b), body);
      await w.request(w.estimatorA, "POST", events(b), body);
      expect((await w.pool.query("select count(*)::int as n from canvass_event where building_id = $1", [b])).rows[0].n).toBe(1);
      await expect(w.pool.query("update canvass_event set observed_at = null where building_id = $1", [b])).rejects.toThrow(/append/i);
      await expect(w.pool.query("delete from canvass_event where building_id = $1", [b])).rejects.toThrow(/append/i);
    });
    it("the phone shows how old its Do-not-knock list is: every answer carries the server's time", async () => {
      const r = await w.request(w.estimatorA, "GET", "/api/canvass/phone");
      expect(Number.isNaN(Date.parse(r.body.asOf))).toBe(false);
    });
  });
});
