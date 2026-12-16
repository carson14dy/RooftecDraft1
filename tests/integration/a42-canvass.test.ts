import { randomUUID } from "node:crypto";

import { canonicalJson } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sha256Hex } from "../../server/quote-pdf";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A42a-1 (2026-12-10, rows W19 and W20): the door results as a list with behaviours, the reason for Do not knock, the
// canvass roles as built, and the 500-building cap per request (migration 152). Invented buildings and members only.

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

const status = (s: string, extra: Record<string, unknown> = {}) => ({ idempotencyKey: randomUUID(), kind: "status", status: s, ...extra });
const dnk = (reason: string) => status("do_not_knock", { dnkReason: reason });
const note = () => ({ idempotencyKey: randomUUID(), kind: "note", note: "Fence gate sticks." });

describe.skipIf(!hasDatabase)("canvass results, Do not knock reasons and roles (A42a-1)", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a42@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a42@company-a.test");
    // The Estimator (Sales) holds a current peddler licence, so a door-knock outcome may be recorded.
    await w.request(w.ownerA, "POST", "/api/canvass/licences", { membershipId: w.estimatorA.membershipId, licenceNumber: "PL-42-001", expiresOn: "2099-12-31" });
  }, 120_000);
  afterAll(async () => w?.close());

  /** Runs one insert as a member's database session (the owner pool with the tenant context set), rolled back. */
  async function insertAs(m: Member, companyId: string, buildingId: string, columns: string, values: unknown[]) {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [companyId, m.userId]);
      return await c.query(
        `insert into canvass_event (company_id, building_id, kind, idempotency_key, request_sha256, actor, ${columns})
         values ($1, $2, $3, $4, repeat('a', 64), $5, ${values.map((_v, i) => `$${i + 6}`).join(", ")})`,
        [companyId, buildingId, "status", randomUUID(), m.userId, ...values],
      );
    } finally {
      await c.query("rollback");
      c.release();
    }
  }

  it("seeds the seven door results with their behaviours, readable but not writable by requests (W19)", async () => {
    const { rows } = await w.pool.query("select key, counts_as_knock, needs_licence, locks_building, offers_lead from canvass_result order by key");
    expect(rows.map((r) => r.key)).toEqual(["come_back", "do_not_knock", "inspection_booked", "interested", "no_answer", "not_interested", "not_visited"]);
    expect(rows.find((r) => r.key === "come_back")).toMatchObject({ counts_as_knock: true, needs_licence: true, locks_building: false, offers_lead: false });
    expect(rows.find((r) => r.key === "do_not_knock")).toMatchObject({ counts_as_knock: false, needs_licence: false, locks_building: true });
    expect(rows.filter((r) => r.locks_building).map((r) => r.key)).toEqual(["do_not_knock"]);
    const g = await w.pool.query("select has_table_privilege('rooftec_app', 'canvass_result', 'select') as r, has_table_privilege('rooftec_app', 'canvass_result', 'insert') as i, has_table_privilege('rooftec_app', 'canvass_result', 'update') as u, has_table_privilege('rooftec_app', 'canvass_result', 'delete') as d");
    expect(g.rows[0]).toEqual({ r: true, i: false, u: false, d: false });
    await expect(w.pool.query("update canvass_result set locks_building = false where key = 'do_not_knock'")).rejects.toThrow(/append/i);
    // The route lists them, with the behaviours, for the screens.
    const b = await building(w, 43.7001, -96.7001);
    const detail = await w.request(w.ownerA, "GET", `/api/canvass/buildings/${b}`);
    expect(detail.body.statuses.map((s: { id: string }) => s.id)).toContain("come_back");
    expect(detail.body.statuses.find((s: { id: string }) => s.id === "do_not_knock")).toMatchObject({ locksBuilding: true, needsLicence: false });
    expect(detail.body.dnkReasons.map((r: { id: string }) => r.id)).toEqual(["sign_posted", "asked_not_to_return"]);
  });

  it("warns, and goes through on Acknowledge, when Not visited replaces a recorded result (Gates 3)", async () => {
    const b = await building(w, 43.7090, -96.7090);
    const url = `/api/canvass/buildings/${b}/events`;
    // A door with no result yet takes Not visited with no warning.
    expect((await w.request(w.estimatorA, "POST", url, status("not_visited"))).status).toBe(201);
    expect((await w.request(w.estimatorA, "POST", url, status("not_interested"))).status).toBe(201);
    const count = async () => Number((await w.pool.query("select count(*) as n from canvass_event where building_id = $1", [b])).rows[0].n);
    const before = await count();
    const body = status("not_visited");
    const warned = await w.request(w.estimatorA, "POST", url, body);
    expect([warned.status, warned.body.error]).toEqual([409, "acknowledge_required"]);
    expect(warned.body.warnings.map((x: { key: string }) => x.key)).toEqual(["canvass.not_visited_after_recorded"]);
    expect(await count()).toBe(before);
    const fp = warned.body.warnings[0].fingerprint;
    const ok = await w.request(w.estimatorA, "POST", url, { ...body, acknowledge: [fp] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(await count()).toBe(before + 1);
    const ack = await w.pool.query("select warning_key, subject_table, subject_id, fingerprint from warning_ack where subject_id = $1", [b]);
    expect(ack.rows).toEqual([{ warning_key: "canvass.not_visited_after_recorded", subject_table: "building_index", subject_id: b, fingerprint: fp }]);
    // The same request again replays.
    expect((await w.request(w.estimatorA, "POST", url, { ...body, acknowledge: [fp] })).body.replayed).toBe(true);
  });

  it("records Come back as a knock that needs a licence and does not lock the building", async () => {
    const b = await building(w, 43.7002, -96.7002);
    // The Project manager has no licence on file: a knock is refused, in the route.
    const refused = await w.request(pm, "POST", `/api/canvass/buildings/${b}/events`, status("come_back"));
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("peddler_licence_required");
    const ok = await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, status("come_back"));
    expect(ok.status).toBe(201);
    expect(ok.body.canvass).toMatchObject({ status: "come_back", statusWords: "Come back", dnkReason: null });
    // It counts in the selection by status, and a later result is still allowed (it does not lock).
    const sel = await w.request(w.estimatorA, "GET", "/api/canvass/selection?west=-96.7003&south=43.7001&east=-96.7001&north=43.7003");
    expect(sel.body.byStatus.come_back).toBe(1);
    expect((await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, status("interested"))).status).toBe(201);
    // The database holds the licence rule for it too, for a write that skips the route.
    const b2 = await building(w, 43.7003, -96.7003);
    await expect(insertAs(pm, w.companyA, b2, "status", ["come_back"])).rejects.toThrow(/peddler_licence_required/);
    await expect(insertAs(w.estimatorA, w.companyA, b2, "status", ["come_back"])).resolves.toBeDefined();
    // The map layer and the CSV carry it.
    const map = await w.request(w.ownerA, "GET", "/api/canvass?west=-96.7004&south=43.7001&east=-96.7001&north=43.7004");
    expect(map.body.buildings).toEqual(expect.arrayContaining([expect.objectContaining({ id: b, status: "interested" })]));
  });

  it("refuses Do not knock without a reason in the route and the database, and accepts each reason (W20)", async () => {
    const b = await building(w, 43.7010, -96.7010);
    // Gates 3: no reason warns (409 acknowledge_required, nothing written) and goes through on Acknowledge with the reason left null.
    const none = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, status("do_not_knock"));
    expect([none.status, none.body.error]).toEqual([409, "acknowledge_required"]);
    expect(none.body.warnings.map((x: { key: string }) => x.key)).toEqual(["canvass.dnk_without_reason"]);
    expect(Number((await w.pool.query("select count(*) as n from canvass_event where building_id = $1", [b])).rows[0].n)).toBe(0);
    const bare = await building(w, 43.7013, -96.7013);
    const bareBody = status("do_not_knock");
    const bareWarn = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${bare}/events`, bareBody);
    const done = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${bare}/events`, { ...bareBody, acknowledge: [bareWarn.body.warnings[0].fingerprint] });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.canvass).toMatchObject({ status: "do_not_knock", dnkReason: null, dnkReasonWords: "reason not recorded" });
    expect((await w.pool.query("select warning_key from warning_ack where subject_id = $1", [bare])).rows).toEqual([{ warning_key: "canvass.dnk_without_reason" }]);
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, dnk("rude"))).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, status("interested", { dnkReason: "sign_posted" }))).status).toBe(400);
    // The database: no reason, a wrong reason, and a reason on another result.
    await expect(insertAs(w.ownerA, w.companyA, b, "status", ["do_not_knock"])).rejects.toThrow(/dnk_reason_required/);
    await expect(insertAs(w.ownerA, w.companyA, b, "status, dnk_reason", ["do_not_knock", "rude"])).rejects.toThrow(/dnk_reason_values/);
    await expect(insertAs(w.ownerA, w.companyA, b, "status, dnk_reason", ["not_visited", "sign_posted"])).rejects.toThrow(/dnk_reason_only_on_dnk/);
    // Each reason is accepted, on its own building, and read back with its words.
    const b2 = await building(w, 43.7011, -96.7011);
    const signed = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, dnk("sign_posted"));
    expect(signed.status).toBe(201);
    expect(signed.body.canvass).toMatchObject({ status: "do_not_knock", dnkReason: "sign_posted", dnkReasonWords: "Sign posted" });
    const asked = await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b2}/events`, dnk("asked_not_to_return"));
    expect(asked.status).toBe(201);
    expect(asked.body.canvass.history[0]).toMatchObject({ status: "do_not_knock", dnkReason: "asked_not_to_return", dnkReasonWords: "Asked not to return" });
    // The CSV carries the reason words.
    const res = await fetch(`${w.baseURL}/api/canvass/export.csv`, { headers: { cookie: w.ownerA.cookie } });
    const lines = (await res.text()).trimEnd().split("\r\n");
    expect(lines[0]).toContain(",status_words,dnk_reason,status_at,");
    expect(lines.find((l) => l.startsWith(`${b},`))).toContain(",do_not_knock,Do not knock,Sign posted,");
    expect(lines.find((l) => l.startsWith(`${b2},`))).toContain(",do_not_knock,Do not knock,Asked not to return,");
  });

  it("keeps Do not knock permanent in the route and the database, with or without a reason", async () => {
    const b = await building(w, 43.7020, -96.7020);
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, dnk("sign_posted"))).status).toBe(201);
    for (const next of [status("not_visited"), status("come_back"), dnk("asked_not_to_return")]) {
      const again = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, next);
      expect(again.status).toBe(409);
      expect(again.body.error).toBe("do_not_knock_permanent");
    }
    await expect(insertAs(w.ownerA, w.companyA, b, "status", ["not_visited"])).rejects.toThrow(/do_not_knock_permanent/);
    await expect(insertAs(w.ownerA, w.companyA, b, "status, dnk_reason", ["do_not_knock", "sign_posted"])).rejects.toThrow(/do_not_knock_permanent/);
    await expect(w.pool.query("update canvass_event set dnk_reason = 'sign_posted' where building_id = $1", [b])).rejects.toThrow(/append/i);
  });

  it("reads an earlier Do not knock, recorded before reasons, as \"reason not recorded\"", async () => {
    const b = await building(w, 43.7030, -96.7030);
    // An earlier row, as migration 024 wrote it: the guard is switched off for this one insert, in a transaction.
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("alter table canvass_event disable trigger canvass_event_guard");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      await c.query(
        `insert into canvass_event (company_id, building_id, kind, status, idempotency_key, request_sha256, actor)
         values ($1, $2, 'status', 'do_not_knock', $3, repeat('b', 64), $4)`,
        [w.companyA, b, randomUUID(), w.ownerA.userId],
      );
      await c.query("alter table canvass_event enable trigger canvass_event_guard");
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
    const detail = await w.request(w.ownerA, "GET", `/api/canvass/buildings/${b}`);
    expect(detail.body).toMatchObject({ status: "do_not_knock", dnkReason: null, dnkReasonWords: "reason not recorded" });
    expect(detail.body.history[0].dnkReasonWords).toBe("reason not recorded");
    const csv = (await (await fetch(`${w.baseURL}/api/canvass/export.csv`, { headers: { cookie: w.ownerA.cookie } })).text()).split("\r\n");
    expect(csv.find((l) => l.startsWith(`${b},`))).toContain(",do_not_knock,Do not knock,reason not recorded,");
    // Still permanent.
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, status("not_visited"))).status).toBe(409);
  });

  it("replays a retry of a Do not knock sent before reasons (same key, no reason), and still refuses a new one without a reason", async () => {
    const b = await building(w, 43.7035, -96.7035);
    const key = randomUUID();
    // The earlier event, as the route wrote it before migration 152: its fingerprint holds no reason.
    const fingerprint = sha256Hex(canonicalJson({ buildingId: b, kind: "status", status: "do_not_knock", note: null, assignedTo: null }));
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("alter table canvass_event disable trigger canvass_event_guard");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      await c.query(
        `insert into canvass_event (company_id, building_id, kind, status, idempotency_key, request_sha256, actor)
         values ($1, $2, 'status', 'do_not_knock', $3, $4, $5)`,
        [w.companyA, b, key, fingerprint, w.ownerA.userId],
      );
      await c.query("alter table canvass_event enable trigger canvass_event_guard");
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
    const retry = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, { idempotencyKey: key, kind: "status", status: "do_not_knock" });
    expect(retry.status).toBe(200);
    expect(retry.body.replayed).toBe(true);
    expect(retry.body.canvass).toMatchObject({ status: "do_not_knock", dnkReason: null, dnkReasonWords: "reason not recorded" });
    // The same key with a reason is a different request.
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, { idempotencyKey: key, kind: "status", status: "do_not_knock", dnkReason: "sign_posted" })).status).toBe(409);
    // A new Do not knock without a reason (a new key) warns, on a building with no history.
    const fresh = await building(w, 43.7036, -96.7036);
    const none = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${fresh}/events`, status("do_not_knock"));
    expect([none.status, none.body.error]).toEqual([409, "acknowledge_required"]);
    // A reason-given request replays by its own fingerprint.
    const given = dnk("sign_posted");
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${fresh}/events`, given)).status).toBe(201);
    const again = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${fresh}/events`, given);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
  });

  it("gives each role its canvass rights as built: Owner/Admin all, Sales and Project manager read and record, General contractor read only, Crew none", async () => {
    const b = await building(w, 43.7040, -96.7040);
    const t = await w.request(w.ownerA, "POST", "/api/territories", { name: "Role test", west: -96.7041, south: 43.7039, east: -96.7039, north: 43.7041 });
    expect(t.status).toBe(201);
    const read = (m: Member) => [
      w.request(m, "GET", `/api/canvass/buildings/${b}`),
      w.request(m, "GET", "/api/canvass?west=-96.7041&south=43.7039&east=-96.7039&north=43.7041"),
      w.request(m, "GET", "/api/canvass/selection?west=-96.7041&south=43.7039&east=-96.7039&north=43.7041"),
      w.request(m, "GET", "/api/territories"),
    ];
    const manage = async (m: Member) => [
      (await w.request(m, "POST", "/api/canvass/assign", { idempotencyKey: randomUUID(), buildingIds: [b], assignedTo: null })).status,
      (await w.request(m, "POST", "/api/territories", { name: `T ${randomUUID().slice(0, 8)}`, west: -96.7041, south: 43.7039, east: -96.7039, north: 43.7041 })).status,
      (await w.request(m, "GET", "/api/canvass/licences")).status,
      (await w.request(m, "GET", "/api/canvass/export.csv")).status,
      (await w.request(m, "POST", `/api/canvass/buildings/${b}/events`, { idempotencyKey: randomUUID(), kind: "assign", assignedTo: null })).status,
    ];
    // Owner/Admin: everything.
    expect((await Promise.all(read(w.ownerA))).map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, note())).status).toBe(201);
    expect(await manage(w.ownerA)).toEqual([201, 201, 200, 200, 201]);
    // Sales (Estimator) and the Project manager: read and record, no manage.
    for (const m of [w.estimatorA, pm]) {
      expect((await Promise.all(read(m))).map((r) => r.status)).toEqual([200, 200, 200, 200]);
      expect((await w.request(m, "POST", `/api/canvass/buildings/${b}/events`, note())).status).toBe(201);
      expect((await w.request(m, "POST", `/api/canvass/buildings/${b}/events`, status("not_visited"))).status).toBe(201);
      expect(await manage(m)).toEqual([403, 403, 403, 403, 403]);
    }
    // The General contractor: read only. Record and manage are refused in the route and, for a write that skips it, in the database.
    expect((await Promise.all(read(gc))).map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect((await w.request(gc, "POST", `/api/canvass/buildings/${b}/events`, note())).status).toBe(403);
    expect((await w.request(gc, "POST", `/api/canvass/buildings/${b}/events`, status("not_visited"))).status).toBe(403);
    expect(await manage(gc)).toEqual([403, 403, 403, 403, 403]);
    await expect(insertAs(gc, w.companyA, b, "status", ["not_visited"])).rejects.toThrow(/only an active Owner\/Admin/);
    // Crew: nothing.
    expect((await Promise.all(read(w.crewA))).map((r) => r.status)).toEqual([403, 403, 403, 403]);
    expect((await w.request(w.crewA, "POST", `/api/canvass/buildings/${b}/events`, note())).status).toBe(403);
    expect(await manage(w.crewA)).toEqual([403, 403, 403, 403, 403]);
    await expect(insertAs(w.crewA, w.companyA, b, "status", ["not_visited"])).rejects.toThrow(/only an active Owner\/Admin/);
  });

  it("never tells the General contractor of Do not knock: no status, reason, event or name on it; every recording role still reads it (design D113.2)", async () => {
    const lat = 43.7060;
    const lng = -96.7060;
    const b = await building(w, lat, lng);
    const other = await building(w, lat + 0.0005, lng);
    const win = `west=${lng - 0.001}&south=${lat - 0.001}&east=${lng + 0.001}&north=${lat + 0.001}`;
    // The earlier result is someone else's, so the Do not knock setter's name can only reach the General contractor through Do not knock itself.
    expect((await w.request(w.estimatorA, "POST", `/api/canvass/buildings/${b}/events`, status("no_answer"))).status).toBe(201);
    expect((await w.request(pm, "POST", `/api/canvass/buildings/${b}/events`, dnk("asked_not_to_return"))).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, note())).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/canvass/buildings/${other}/events`, status("not_visited"))).status).toBe(201);
    // Every role that records still reads the status, its reason and who set it.
    const seen: string[] = [];
    for (const m of [w.ownerA, w.estimatorA, pm]) {
      const d = (await w.request(m, "GET", `/api/canvass/buildings/${b}`)).body;
      expect(d).toMatchObject({ status: "do_not_knock", dnkReason: "asked_not_to_return", statusWords: "Do not knock" });
      expect(d.history.some((h: { status: string | null }) => h.status === "do_not_knock")).toBe(true);
      expect(d.statuses.some((r: { id: string }) => r.id === "do_not_knock")).toBe(true);
      expect(d.dnkReasons).toHaveLength(2);
      const dots = (await w.request(m, "GET", `/api/canvass?${win}`)).body.buildings;
      expect(dots.find((x: { id: string }) => x.id === b)).toMatchObject({ status: "do_not_knock" });
      const sel = (await w.request(m, "GET", `/api/canvass/selection?${win}`)).body;
      expect(sel.buildings.find((x: { id: string }) => x.id === b)).toMatchObject({ status: "do_not_knock", statusWords: "Do not knock" });
      expect(sel.byStatus.do_not_knock).toBe(1);
      expect((await w.request(m, "GET", `/api/canvass/selection?${win}&status=do_not_knock`)).body.total).toBe(1);
      if (m === w.ownerA) seen.push(d.history.find((h: { status: string | null }) => h.status === "do_not_knock").by);
    }
    // The General contractor's answers carry none of it, and the building is answered as if no status were shown.
    const g = (await w.request(gc, "GET", `/api/canvass/buildings/${b}`)).body;
    expect(g).toMatchObject({ status: null, statusWords: "", statusAt: null, dnkReason: null, dnkReasonWords: null, dnkReasons: [] });
    expect(g.history.map((h: { kind: string; status: string | null }) => h.status ?? h.kind)).toEqual(["note", "no_answer"]); // the earlier result and the note stay; the Do not knock event is gone
    expect(g.statuses.map((r: { id: string }) => r.id)).not.toContain("do_not_knock");
    const gDots = (await w.request(gc, "GET", `/api/canvass?${win}`)).body.buildings;
    expect(gDots.find((x: { id: string }) => x.id === b)).toBeUndefined();
    expect(gDots.find((x: { id: string }) => x.id === other)).toMatchObject({ status: "not_visited" });
    const gSel = (await w.request(gc, "GET", `/api/canvass/selection?${win}`)).body;
    expect(gSel.buildings.find((x: { id: string }) => x.id === b)).toMatchObject({ status: null, statusWords: "", statusAt: null });
    expect(gSel.byStatus).not.toHaveProperty("do_not_knock"); // no count at all, not even a zero
    expect(gSel.byStatus.not_visited).toBe(2); // the hidden building is answered as if no status were shown
    expect((await w.request(gc, "GET", `/api/canvass/selection?${win}&status=do_not_knock`)).body.total).toBe(0);
    const all = JSON.stringify([g, gDots, gSel]);
    expect(all).not.toMatch(/do_not_knock|asked_not_to_return|Asked not to return/);
    expect(seen[0]).toBeTruthy();
    expect(seen[0]).not.toBe("A member"); // a real name, so the check below means something
    expect(all).not.toContain(seen[0]);
    // The export stays the Owner/Admin's whole file: the General contractor has none, the Owner's still names the status and the reason.
    expect((await w.request(gc, "GET", "/api/canvass/export.csv")).status).toBe(403);
    const csv = await (await fetch(`${w.baseURL}/api/canvass/export.csv`, { headers: { cookie: w.ownerA.cookie } })).text();
    expect(csv.split("\r\n").find((l) => l.startsWith(`${b},`))).toContain(",do_not_knock,Do not knock,Asked not to return,");
  });

  it("refuses an assignment of more than 500 buildings in one request, and lets 500 through the cap", async () => {
    const ids = (n: number) => Array.from({ length: n }, () => randomUUID());
    const over = await w.request(w.ownerA, "POST", "/api/canvass/assign", { idempotencyKey: randomUUID(), buildingIds: ids(501), assignedTo: null });
    expect(over.status).toBe(400);
    expect(over.body.message).toMatch(/1 to 500 building ids/);
    const empty = await w.request(w.ownerA, "POST", "/api/canvass/assign", { idempotencyKey: randomUUID(), buildingIds: [], assignedTo: null });
    expect(empty.status).toBe(400);
    // 500 pass the cap and meet the next rule: these invented ids are not buildings in the index.
    const at = await w.request(w.ownerA, "POST", "/api/canvass/assign", { idempotencyKey: randomUUID(), buildingIds: ids(500), assignedTo: null });
    expect(at.status).toBe(400);
    expect(at.body.message).toMatch(/Every building id must be a building in the index/);
  });

  it("keeps each company's results apart: another company's Do not knock never locks or reads here", async () => {
    const b = await building(w, 43.7050, -96.7050);
    expect((await w.request(w.ownerB, "POST", `/api/canvass/buildings/${b}/events`, dnk("sign_posted"))).status).toBe(201);
    const a = await w.request(w.ownerA, "GET", `/api/canvass/buildings/${b}`);
    expect(a.body).toMatchObject({ status: null, dnkReason: null, history: [] });
    // Company A may still record on the building, and its reason is its own.
    const rec = await w.request(w.ownerA, "POST", `/api/canvass/buildings/${b}/events`, dnk("asked_not_to_return"));
    expect(rec.status).toBe(201);
    expect(rec.body.canvass.dnkReason).toBe("asked_not_to_return");
    const bView = await w.request(w.ownerB, "GET", `/api/canvass/buildings/${b}`);
    expect(bView.body.dnkReason).toBe("sign_posted");
    expect(bView.body.history).toHaveLength(1);
    // The company's CSV lists only its own rows.
    const bCsv = (await (await fetch(`${w.baseURL}/api/canvass/export.csv`, { headers: { cookie: w.ownerB.cookie } })).text()).split("\r\n");
    expect(bCsv.filter((l) => l.startsWith(`${b},`)).every((l) => l.includes("Sign posted"))).toBe(true);
  });
  it("GET /api/territories returns each territory's stormDay (null when it was not made for one)", async () => {
    const box = { west: -96.7061, south: 43.7059, east: -96.7059, north: 43.7061 };
    expect((await w.request(w.ownerA, "POST", "/api/territories", { name: "Storm day T", ...box, stormDay: "2026-06-10" })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", "/api/territories", { name: "No day T", ...box })).status).toBe(201);
    for (const m of [w.ownerA, w.estimatorA, gc]) {
      const list = (await w.request(m, "GET", "/api/territories")).body.territories as Array<{ name: string; stormDay: string | null }>;
      expect(list.find((t) => t.name === "Storm day T")?.stormDay).toBe("2026-06-10");
      expect(list.find((t) => t.name === "No day T")?.stormDay).toBeNull();
    }
  });

  it("writes one audit row for each export of the canvass file, by the person who took it, and none for a refused one", async () => {
    const count = async () => Number((await w.pool.query("select count(*) as n from audit_event where table_name = 'export' and company_id = $1 and after->>'kind' = 'canvass'", [w.companyA])).rows[0].n);
    const before = await count();
    expect((await fetch(`${w.baseURL}/api/canvass/export.csv`, { headers: { cookie: w.ownerA.cookie } })).status).toBe(200);
    expect(await count()).toBe(before + 1);
    const row = (await w.pool.query("select actor_user_id, action, after from audit_event where table_name = 'export' and company_id = $1 and after->>'kind' = 'canvass' order by id desc limit 1", [w.companyA])).rows[0];
    expect(row).toMatchObject({ actor_user_id: w.ownerA.userId, action: "export" });
    expect(row.after).toMatchObject({ kind: "canvass", scope: "company" });
    expect(typeof row.after.rows).toBe("number");
    expect((await fetch(`${w.baseURL}/api/canvass/export.csv`, { headers: { cookie: w.estimatorA.cookie } })).status).toBe(403);
    expect(await count()).toBe(before + 1);
  });
});
