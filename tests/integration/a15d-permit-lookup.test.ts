import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ADDRESS_NO_MATCH, CITY_UNAVAILABLE, NO_CITY_RECORD, NO_PERMIT_SOURCE } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { parcelFeature, permitFeature, type RecordedLayers, recordedLayers } from "./city-synthetic";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import type { Feature } from "../../server/city-data";

// A15d (plan 1.4g, 1.4i): the permit lookup, "Use these", "Check all open permits" and "Use all", the permit history and the roof-age line. Every
// layer is a recorded synthetic one (city-synthetic.ts): no test calls the City.

const ROOT = join(__dirname, "..", "..");
const num = (s: string) => `SYN-B-${s}`;
const midnight = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const JOB_A = { lon: -96.701, lat: 43.55 };
const IN_A = { x: -96.701, y: 43.5501 };

/** A permit feature at an address, number and status, with a point. Dates are the layer's epochs. */
function permit(id: number, number: string, address: string, status: string, over: Record<string, unknown> = {}, point: { x: number; y: number } | null = IN_A): Feature {
  const f = permitFeature(id, {
    PERMITNUMBER: num(number), MAINADDRESS: address, PERMITSTATUS: status, WORKCLASS: "Reshingle", APPLYDATE: midnight(2026, 10, 1), ISSUEDATE: midnight(2026, 10, 5), FINALIZEDATE: null, ...over,
  });
  return { ...f, geometry: point ? { x: point.x, y: point.y } : null };
}

const ringAround = (x: number, y: number, d = 0.0003): number[][] => [[x - d, y - d], [x - d, y + d], [x + d, y + d], [x + d, y - d], [x - d, y - d]];

describe.skipIf(!hasDatabase)("A15d: the permit lookup and the roof history", () => {
  let w: World;
  let layers: RecordedLayers;
  let admin: Member;
  let pm: Member;
  let gc: Member;
  let sales: Member;
  const seen: unknown[] = [];
  const post = async (m: Member | null, path: string, body: unknown = {}) => {
    const r = await w.request(m, "POST", path, body);
    seen.push(r.body);
    return r;
  };
  const get = async (m: Member | null, path: string) => {
    const r = await w.request(m, "GET", path);
    seen.push(r.body);
    return r;
  };
  const key = (p: string) => `${p}-${randomBytes(6).toString("hex")}`;
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query(sql, params)).rows[0].n);
  const permitRows = (projectId: string) => count("select count(*) as n from permit where project_id = $1", [projectId]);

  async function job(addressLine: string, opts: { city?: string; state?: string; point?: { lon: number; lat: number } } = {}): Promise<string> {
    const r = await w.request(w.ownerA, "POST", "/api/projects", {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-11-12",
      property: { addressLine, city: opts.city ?? "Sioux Falls", state: opts.state ?? "SD" },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    if (opts.point) await w.pool.query("update property set location = st_setsrid(st_makepoint($2, $3), 4326)::geography, location_source = 'manual_pin', location_label = 'entered' where id = $1", [r.body.project.property_id, opts.point.lon, opts.point.lat]);
    return r.body.project.id as string;
  }
  const head = async (projectId: string) => (await w.pool.query("select id from permit p where project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = p.id)", [projectId])).rows[0]?.id ?? null;
  const typed = async (projectId: string, over: Record<string, unknown>, m: Member = w.ownerA) =>
    post(m, `/api/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: await head(projectId), permitRequired: "yes", ...over });
  const lookup = (m: Member | null, projectId: string, number: string | null, extra: Record<string, unknown> = {}) =>
    post(m, `/api/projects/${projectId}/permit-lookup`, { ...(number ? { permitNumber: num(number) } : {}), ...extra });
  const useThese = (m: Member, projectId: string, token: string) => post(m, `/api/projects/${projectId}/permit-lookup/use`, { idempotencyKey: key("use"), token });
  const blockers = async (projectId: string) => (await w.pool.query("select line, code from readiness_blockers($1, $2)", [w.companyA, projectId])).rows.filter((r: { line: string }) => r.line === "permits_holds");

  beforeAll(async () => {
    const inA = IN_A;
    layers = recordedLayers(
      [
        // Job A, 410 Synthetic Ave: the whole matrix of one address.
        permit(5001, "A001", "410 Synthetic Ave", "Issued", {}, inA),
        permit(5002, "A002", "410 SYNTHETIC AVENUE", "Finaled", { ISSUEDATE: midnight(2016, 5, 20), FINALIZEDATE: Date.UTC(2016, 5, 1, 18), APPLYDATE: midnight(2016, 5, 1) }, inA),
        permit(5003, "A004", "999 Elsewhere Ave", "Issued", {}, { x: -96.62, y: 43.57 }),
        permit(5004, "A005", "410 Synthetic Ave", "Issued", {}, { x: 0, y: 0 }),
        permit(5005, "A006", "410 Synthetic Ave", "Cancelled", {}, inA),
        permit(5006, "A007", "410 Synthetic Ave", "Issued", {}, { x: -96.6, y: 43.58 }),
        permit(5007, "A010", "410 Synthetic Ave", "Issued", {}, inA),
        permit(5008, "A010", "999 Elsewhere Ave", "Issued", {}, { x: -96.62, y: 43.57 }),
        // Use these, the readiness line, completed.
        permit(5010, "U001", "420 Synthetic Ave", "Issued", {}, null),
        permit(5011, "R001", "421 Synthetic Ave", "Applied", { ISSUEDATE: null }, null),
        permit(5014, "C001", "424 Synthetic Ave", "Closed", {}, null),
        permit(5012, "F001", "430 Synthetic Ave", "Finaled", { FINALIZEDATE: Date.UTC(2026, 10, 2, 18) }, null),
        permit(5013, "B001", "7 Blank Test Ave", "Finaled", { ISSUEDATE: Date.UTC(2018, 3, 3, 18), APPLYDATE: null }, null),
        // The sheet and Production: three jobs whose typed permit the City may change.
        permit(5030, "K001", "450 Synthetic Ave", "Issued", {}, null),
        permit(5031, "K002", "451 Synthetic Ave", "Finaled", { FINALIZEDATE: Date.UTC(2026, 10, 9, 18) }, null),
        permit(5032, "K003", "452 Synthetic Ave", "Issued", {}, null),
        // The store also holds a parcel for job A, so the permit's point can be checked against it.
      ],
      [{ ...parcelFeature(7001, { TAG: "SYN-PA" }), geometry: { rings: [ringAround(JOB_A.lon, JOB_A.lat + 0.0001)] } }],
    );
    w = await createWorld({ city: layers.deps });
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    sales = w.estimatorA;
    for (const layer of ["permits", "parcels"]) {
      expect((await w.request(w.ownerA, "POST", "/api/city/refresh", { layer })).status).toBe(202);
      await settleCityRuns();
    }
    expect(await count("select count(*) as n from city_permit")).toBe(16);
  }, 120_000);
  afterAll(async () => w?.close());

  let jobA = "";
  let jobU = "";

  it("makes no request to the City until a person presses a lookup: only the refresh before it asked", async () => {
    jobA = await job("410 Synthetic Ave", { point: JOB_A });
    jobU = await job("420 Synthetic Ave");
    const before = layers.requests.length;
    await new Promise((r) => setTimeout(r, 300));
    expect(layers.requests.length).toBe(before);
    // Reading the history and the saved record asks nothing either.
    expect((await get(w.ownerA, `/api/projects/${jobA}/permit-history`)).status).toBe(200);
    expect((await get(w.ownerA, `/api/projects/${jobA}/permit`)).status).toBe(200);
    expect(layers.requests.length).toBe(before);
  });

  describe("who runs it", () => {
    it("the Owner, an Admin and the General contractor run the lookup; the Project manager, Sales and Crew are refused", async () => {
      for (const [name, m] of [["Owner", w.ownerA], ["Admin", admin], ["General contractor", gc]] as const) {
        const r = await lookup(m, jobA, "A001", { storedOnly: true });
        expect(r.status, name).toBe(200);
        expect(r.body.state, name).toBe("found");
      }
      for (const [name, m] of [["Project manager", pm], ["Sales", sales], ["Crew", w.crewA]] as const) {
        expect((await lookup(m, jobA, "A001", { storedOnly: true })).status, name).toBe(403);
        expect((await post(m, `/api/projects/${jobA}/permit-lookup/use`, { idempotencyKey: key("use"), token: "x.y" })).status, name).toBe(403);
        expect((await post(m, "/api/permit-checks", {})).status, name).toBe(403);
        expect((await post(m, "/api/permit-checks/use-all", { idempotencyKey: key("all"), tokens: ["x.y"] })).status, name).toBe(403);
      }
      // the Project manager and Sales read the history; Crew does not
      expect((await get(pm, `/api/projects/${jobA}/permit-history`)).status).toBe(200);
      expect((await get(sales, `/api/projects/${jobA}/permit-history`)).status).toBe(200);
      expect((await get(w.crewA, `/api/projects/${jobA}/permit-history`)).status).toBe(403);
    });

    it("the database repeats it where it writes: the Project manager, Sales and Crew cannot insert a permit record; the General contractor can", async () => {
      const insert = (m: Member, projectId: string) =>
        asMember(w, m, (c) => c.query(
          "insert into permit (company_id, project_id, permit_required, status, idempotency_key, request_sha256) values (app_company_id(), $1, 'yes', 'drafted', $2, repeat('a', 64))",
          [projectId, key("direct")],
        ));
      const p = await job("460 Synthetic Ave");
      for (const m of [pm, sales, w.crewA]) await expect(insert(m, p)).rejects.toThrow(/only an active Owner\/Admin|General contractor|permission|policy/i);
      await expect(insert(gc, p)).resolves.toBeDefined();
    });
  });

  describe("nothing is saved without Use these", () => {
    it("a lookup saves nothing; Use these saves the City's values with a source line, who confirmed it and when", async () => {
      const before = await permitRows(jobU);
      const found = await lookup(w.ownerA, jobU, "U001", { storedOnly: true });
      expect(found.body.results).toHaveLength(1);
      const hit = found.body.results[0];
      expect(hit).toMatchObject({ source: "stored", usable: true, savedAs: "pulled", status: "Issued", issuedOn: "2026-10-05", appliedOn: "2026-10-01", cityDataAsOfText: expect.stringMatching(/^City data as of /) });
      expect(found.body.credit).toMatch(/CC BY 4\.0/);
      expect(await permitRows(jobU)).toBe(before);
      // the General contractor confirms
      const used = await useThese(gc, jobU, hit.token);
      expect(used.status, JSON.stringify(used.body)).toBe(201);
      const p = used.body.permit;
      expect(p).toMatchObject({ permitRequired: "yes", status: "pulled", permitNumber: num("U001"), issuedOn: "2026-10-05", appliedOn: "2026-10-01", createdBy: gc.userId });
      expect(p.sources.status.line).toMatch(/^From the City, \d{4}-\d{2}-\d{2}, confirmed by .+/);
      expect(p.sources.issuedOn.confirmedBy).toBeTruthy();
      expect(Date.parse(p.createdAt)).toBeGreaterThan(Date.now() - 60_000);
      const row = (await w.pool.query("select sources, created_by from permit where id = $1", [p.id])).rows[0];
      expect(row.created_by).toBe(gc.userId);
      for (const f of ["permitNumber", "status", "appliedOn", "issuedOn"]) expect(row.sources[f].confirmedBy, f).toBe(gc.userId);
      expect(row.sources.finaledOn).toBeUndefined();
      // the same press, sent again, is the same record
      const again = await post(gc, `/api/projects/${jobU}/permit-lookup/use`, { idempotencyKey: used.body.permit && (await w.pool.query("select idempotency_key from permit where id = $1", [p.id])).rows[0].idempotency_key, token: hit.token });
      expect(again.status).toBe(201);
      expect(again.body.permit.id).toBe(p.id);
      expect(await permitRows(jobU)).toBe(before + 1);
    });

    it("a result that the server did not give, a changed one, one for another job and one for a record that has moved are refused", async () => {
      const p = await job("470 Synthetic Ave");
      const tok = (await lookup(w.ownerA, jobA, "A001", { storedOnly: true })).body.results[0].token as string;
      const bad = (t: string, project = jobA) => post(w.ownerA, `/api/projects/${project}/permit-lookup/use`, { idempotencyKey: key("use"), token: t });
      expect((await bad("forged.token")).status).toBe(400);
      expect((await bad(`${tok.slice(0, 10)}${tok[10] === "A" ? "B" : "A"}${tok.slice(11)}`)).status).toBe(400);
      expect((await bad(tok, p)).status).toBe(400);
      expect((await post(w.ownerA, `/api/projects/${jobA}/permit-lookup/use`, { idempotencyKey: key("use") })).status).toBe(400);
      expect(await permitRows(p)).toBe(0);
      // the record moved after the lookup: a typed save in between
      expect((await typed(jobA, { status: "applied", permitNumber: "SYN-HAND" })).status).toBe(201);
      const moved = await bad(tok);
      expect(moved.status).toBe(409);
      expect(moved.body.error).toBe("permit_moved");
    });
  });

  describe("the result is checked against the job", () => {
    it("a result at another address is refused with 'Address does not match' and has no token", async () => {
      const r = await lookup(w.ownerA, jobA, "A004", { storedOnly: true });
      expect(r.body.results).toHaveLength(1);
      expect(r.body.results[0]).toMatchObject({ usable: false, refusal: ADDRESS_NO_MATCH, token: null });
      expect(ADDRESS_NO_MATCH).toBe("Address does not match");
    });

    it("several results come back as a list; each one is judged on its own", async () => {
      const r = await lookup(w.ownerA, jobA, "A010", { storedOnly: true });
      expect(r.body.state).toBe("several");
      expect(r.body.results).toHaveLength(2);
      const usable = r.body.results.filter((x: { usable: boolean }) => x.usable);
      expect(usable).toHaveLength(1);
      expect(usable[0].address).toBe("410 Synthetic Ave");
      expect(r.body.results.find((x: { usable: boolean }) => !x.usable).refusal).toBe(ADDRESS_NO_MATCH);
    });

    it("a point outside the City's extent is flagged and never matched; a point on another parcel is a mismatch; a cancelled permit cannot be saved as a state", async () => {
      const out = (await lookup(w.ownerA, jobA, "A005", { storedOnly: true })).body.results[0];
      expect(out).toMatchObject({ usable: false, token: null });
      expect(out.refusal).toMatch(/outside the City's extent/);
      expect(out.flags.join(" ")).toMatch(/outside the City's extent/);
      const other = (await lookup(w.ownerA, jobA, "A007", { storedOnly: true })).body.results[0];
      expect(other).toMatchObject({ usable: false, refusal: "This permit is on another parcel than the job.", token: null });
      expect(other.flags.join(" ")).toMatch(/not on this job's parcel/);
      const cancelled = (await lookup(w.ownerA, jobA, "A006", { storedOnly: true })).body.results[0];
      expect(cancelled).toMatchObject({ usable: false, token: null, savedAs: null });
      expect(cancelled.refusal).toMatch(/not one of the six permit states/);
      // the matching one is checked against the parcel and is clean
      const ok = (await lookup(w.ownerA, jobA, "A001", { storedOnly: true })).body.results[0];
      expect(ok).toMatchObject({ usable: true, flags: [] });
    });

    it("by the job's address, with no number: the rows at the address come back, others never", async () => {
      const r = await lookup(w.ownerA, jobA, null, { storedOnly: true, permitNumber: "" });
      const numbers = r.body.results.map((x: { permitNumber: string }) => x.permitNumber).sort();
      expect(numbers).toEqual(expect.arrayContaining([num("A001"), num("A002"), num("A005"), num("A006"), num("A007"), num("A010")]));
      expect(numbers).not.toContain(num("A004"));
      expect(r.body.results.every((x: { address: string }) => /410 synthetic ave/i.test(x.address))).toBe(true);
    });

    it("an address with no permit reads 'no City record since 2015'; outside City limits the answer is 'no permit source' and the City is not asked", async () => {
      const empty = await job("12 Empty Sample St");
      const none = await lookup(w.ownerA, empty, null);
      expect(none.body).toMatchObject({ state: "none", message: NO_CITY_RECORD, results: [] });
      expect(NO_CITY_RECORD).toBe("no City record since 2015");
      const brandon = await job("5 Outside Test Rd", { city: "Brandon" });
      const before = layers.requests.length;
      const nosrc = await lookup(w.ownerA, brandon, null);
      expect(nosrc.body).toMatchObject({ state: "no_permit_source", message: NO_PERMIT_SOURCE, results: [] });
      expect((await get(w.ownerA, `/api/projects/${brandon}/permit-history`)).body).toMatchObject({ state: "no_permit_source", message: "no permit source" });
      expect(layers.requests.length).toBe(before);
    });
  });

  describe("the City is asked for one permit, on the press, and only then", () => {
    it("a permit the stored copy lacks is asked of the City by name, with named fields, and used", async () => {
      layers.permits.push(permit(5090, "N001", "410 Synthetic Ave", "Issued", {}, IN_A));
      const before = layers.requests.length;
      const r = await lookup(w.ownerA, jobA, "N001");
      expect(layers.requests.length).toBe(before + 1);
      const asked = new URL(layers.requests[layers.requests.length - 1]!);
      expect(asked.searchParams.get("where")).toBe(`PERMITNUMBER = '${num("N001")}'`);
      expect(asked.searchParams.get("outFields")).not.toBe("*");
      expect(asked.searchParams.get("outFields")).not.toMatch(/contractor|OWN/i);
      expect(r.body.results[0]).toMatchObject({ source: "city", usable: true, savedAs: "pulled" });
      // nothing was added to the stored copy by a lookup
      expect(await count("select count(*) as n from city_permit where permit_number = $1", [num("N001")])).toBe(0);
    });

    it("a City outage reads 'City lookup unavailable. Enter the permit by hand.' and hand entry still works", async () => {
      const o = await job("440 Synthetic Ave");
      layers.outage = true;
      try {
        const r = await lookup(w.ownerA, o, "O001");
        expect(r.status).toBe(200);
        expect(r.body).toMatchObject({ state: "unavailable", message: CITY_UNAVAILABLE, results: [] });
        expect(CITY_UNAVAILABLE).toBe("City lookup unavailable. Enter the permit by hand.");
      } finally {
        layers.outage = false;
      }
      const hand = await typed(o, { status: "applied", permitNumber: "SYN-HAND-O001", appliedOn: "2026-11-01" }, gc);
      expect(hand.status, JSON.stringify(hand.body)).toBe(201);
      expect(hand.body.permit.sources).toEqual({});
    });

    it("an outage with a stored copy still gives the stored result, with the note", async () => {
      layers.outage = true;
      try {
        const r = await lookup(w.ownerA, jobA, "A001");
        expect(r.body).toMatchObject({ state: "found", cityNote: CITY_UNAVAILABLE });
        expect(r.body.results[0]).toMatchObject({ source: "stored", usable: true });
      } finally {
        layers.outage = false;
      }
    });
  });

  describe("the readiness line moves only when the saved status is Pulled or further", () => {
    it("an Applied result is refused to the lookup and entered by hand (Not ready); Issued, saved later, makes line 4 ready", async () => {
      // The order hold (an executed agreement) is not what this checks: this database lets the hold through, so line 4 reads the permit record alone. It is put back after.
      const original = (await w.pool.query("select pg_get_functiondef('order_hold_allows(uuid,uuid)'::regprocedure) as d")).rows[0].d as string;
      await w.pool.query("create or replace function order_hold_allows(p_company uuid, p_project uuid) returns boolean language sql stable as 'select true'");
      try {
        const r = await job("421 Synthetic Ave");
        expect((await blockers(r)).map((b: { code: string }) => b.code)).toEqual(["permit_missing"]);
        const applied = (await lookup(w.ownerA, r, "R001", { storedOnly: true })).body.results[0];
        expect(applied).toMatchObject({ usable: false, token: null, savedAs: null });
        expect(applied.refusal).toMatch(/not one of the six permit states/);
        expect((await blockers(r)).map((b: { code: string }) => b.code)).toEqual(["permit_missing"]); // the lookup alone moved nothing
        expect((await typed(r, { status: "applied", permitNumber: num("R001"), appliedOn: "2026-10-01" })).status).toBe(201);
        expect((await blockers(r)).map((b: { code: string }) => b.code)).toEqual(["permit_not_pulled"]);
        // the City now says Issued
        const f = layers.permits.find((x) => x.attributes!.PERMITNUMBER === num("R001"))!;
        f.attributes!.PERMITSTATUS = "Issued";
        f.attributes!.ISSUEDATE = midnight(2026, 10, 7);
        const issued = (await lookup(w.ownerA, r, "R001")).body.results[0];
        expect(issued).toMatchObject({ source: "city", savedAs: "pulled" });
        expect(issued.changes.map((c: { field: string }) => c.field)).toEqual(["status", "issuedOn"]);
        expect((await blockers(r)).map((b: { code: string }) => b.code)).toEqual(["permit_not_pulled"]);
        expect((await useThese(gc, r, issued.token)).status).toBe(201);
        expect(await blockers(r)).toEqual([]);
      } finally {
        await w.pool.query(original);
        expect((await w.pool.query("select pg_get_functiondef('order_hold_allows(uuid,uuid)'::regprocedure) as d")).rows[0].d).toBe(original);
      }
    });

    it("a word that is no recorded state (Closed) is refused and cannot make a job Completed", async () => {
      const c = await job("424 Synthetic Ave");
      const hit = (await lookup(w.ownerA, c, "C001", { storedOnly: true })).body.results[0];
      expect(hit).toMatchObject({ usable: false, token: null, savedAs: null, completedWork: false });
    });
  });

  describe("finaled", () => {
    it("a confirmed finaled date moves the permit record to Completed, with its own source line", async () => {
      const f = await job("430 Synthetic Ave");
      const hit = (await lookup(w.ownerA, f, "F001", { storedOnly: true })).body.results[0];
      expect(hit).toMatchObject({ savedAs: "completed", finalizedOn: "2026-11-02", completedWork: true });
      const used = await useThese(admin, f, hit.token);
      expect(used.body.permit).toMatchObject({ status: "completed", finaledOn: "2026-11-02" });
      expect(used.body.permit.sources.finaledOn.line).toMatch(/^From the City, .+, confirmed by /);
    });

    it("a Finaled row with no finalize date shows the issue date and a flag; saved, it is Completed with no finaled date", async () => {
      const b = await job("7 Blank Test Ave");
      const hit = (await lookup(w.ownerA, b, "B001", { storedOnly: true })).body.results[0];
      expect(hit).toMatchObject({ completedWork: true, completedOn: "2018-04-03", finalizedOn: null });
      expect(hit.completedFlag).toMatch(/No finalize date/);
      expect(hit.flags.join(" ")).toMatch(/No finalize date: the issue date is shown/);
      const used = await useThese(w.ownerA, b, hit.token);
      expect(used.body.permit).toMatchObject({ status: "completed", finaledOn: null, issuedOn: "2018-04-03" });
      expect(used.body.permit.sources.finaledOn).toBeUndefined();
    });
  });

  describe("the permit history and the roof-age line", () => {
    it("lists the permits at the address from the stored copy with each tag, flags the row outside the City's extent and never lists it, and reads the roof age as inferred", async () => {
      const h = await get(pm, `/api/projects/${jobA}/permit-history`);
      expect(h.status).toBe(200);
      const numbers = h.body.permits.map((x: { permitNumber: string }) => x.permitNumber);
      expect(numbers).toEqual(expect.arrayContaining([num("A001"), num("A002"), num("A006"), num("A010")]));
      expect(numbers).not.toContain(num("A005"));
      // a permit on another parcel stays in the history with a flag (it does not date the roof)
      expect(numbers).toContain(num("A007"));
      expect(h.body.permits.find((x: { permitNumber: string }) => x.permitNumber === num("A007")).flags.join(" ")).toMatch(/not on this job's parcel/);
      expect(numbers).not.toContain(num("A004"));
      expect(h.body.flaggedOutsideExtent).toBe(1);
      expect(h.body.permits.find((x: { permitNumber: string }) => x.permitNumber === num("A002"))).toMatchObject({ tag: "Roof", completedWork: true, finalizedOn: "2016-06-01" });
      expect(h.body.label).toBe("inferred");
      expect(h.body.roofAge).toMatchObject({ roofYear: 2016, basis: "roof permit" });
      expect(h.body.roofAgeLine).toMatch(/^Roof age \(inferred from City permits\): 2016, \d+ years$/);
      expect(h.body.cityDataAsOfText).toMatch(/^City data as of /);
      expect(h.body.credit).toMatch(/CC BY 4\.0/);
    });

    it("an address with no permit reads 'no City record since 2015' with no roof age", async () => {
      const e = await job("14 Empty Sample St");
      const h = await get(w.ownerA, `/api/projects/${e}/permit-history`);
      expect(h.body).toMatchObject({ state: "none", message: NO_CITY_RECORD, roofAge: null });
    });
  });

  describe("Check all open permits", () => {
    let k1 = "";
    let k2 = "";
    let k3 = "";
    it("lists each change and saves nothing", async () => {
      k1 = await job("450 Synthetic Ave");
      k2 = await job("451 Synthetic Ave");
      k3 = await job("452 Synthetic Ave");
      expect((await typed(k1, { status: "applied", permitNumber: num("K001"), appliedOn: "2026-10-01" })).status).toBe(201);
      expect((await typed(k2, { status: "pulled", permitNumber: num("K002"), appliedOn: "2026-10-01", issuedOn: "2026-10-05" })).status).toBe(201);
      expect((await typed(k3, { status: "pulled", permitNumber: num("K003"), appliedOn: "2026-10-01", issuedOn: "2026-10-05" })).status).toBe(201);
      const before = await count("select count(*) as n from permit");
      const r = await post(w.ownerA, "/api/permit-checks", {});
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.saved).toBe(false);
      expect(await count("select count(*) as n from permit")).toBe(before);
      const byJob = new Map<string, { result: { changes: Array<{ field: string }>; token: string } }>(r.body.changes.map((c: { projectId: string }) => [c.projectId, c]));
      expect(byJob.get(k1)!.result.changes.map((c) => c.field)).toEqual(["status", "issuedOn"]);
      expect(byJob.get(k2)!.result.changes.map((c) => c.field)).toEqual(["status", "finaledOn"]);
      expect(byJob.has(k3)).toBe(false);
      expect(r.body.unchanged.map((x: { projectId: string }) => x.projectId)).toContain(k3);
      // the General contractor runs it too
      expect((await post(gc, "/api/permit-checks", {})).status).toBe(200);
    });

    it("Use all saves each change as its own record with its own source line; a second press finds the records moved and saves nothing", async () => {
      const r = await post(w.ownerA, "/api/permit-checks", {});
      const mine = r.body.changes.filter((c: { projectId: string }) => [k1, k2].includes(c.projectId));
      expect(mine).toHaveLength(2);
      const tokens = mine.map((c: { result: { token: string } }) => c.result.token);
      const before = { k1: await permitRows(k1), k2: await permitRows(k2), k3: await permitRows(k3) };
      const all = await post(gc, "/api/permit-checks/use-all", { idempotencyKey: key("all"), tokens });
      expect(all.status, JSON.stringify(all.body)).toBe(201);
      expect(all.body.saved).toHaveLength(2);
      expect(all.body.skipped).toEqual([]);
      expect(await permitRows(k1)).toBe(before.k1 + 1);
      expect(await permitRows(k2)).toBe(before.k2 + 1);
      expect(await permitRows(k3)).toBe(before.k3);
      const rows = (await w.pool.query("select project_id, status, sources, created_by from permit p where project_id = any($1) and not exists (select 1 from permit n where n.supersedes_id = p.id)", [[k1, k2]])).rows;
      const r1 = rows.find((x: { project_id: string }) => x.project_id === k1);
      const r2 = rows.find((x: { project_id: string }) => x.project_id === k2);
      expect(r1.status).toBe("pulled");
      expect(r2.status).toBe("completed");
      expect(r1.sources.status.confirmedBy).toBe(gc.userId);
      expect(r2.sources.finaledOn.confirmedBy).toBe(gc.userId);
      expect(r1.sources.finaledOn).toBeUndefined();
      expect(r2.sources.issuedOn.confirmedBy).toBe(gc.userId); // the City's issue date, confirmed with the rest
      expect(r1.created_by).toBe(gc.userId);
      const stale = await post(gc, "/api/permit-checks/use-all", { idempotencyKey: key("all"), tokens });
      expect(stale.body.saved).toEqual([]);
      expect(stale.body.skipped).toHaveLength(2);
      expect(stale.body.skipped[0].reason).toMatch(/changed since/);
      expect(await permitRows(k1)).toBe(before.k1 + 1);
    });

    it("when the City cannot be reached it says so and saves nothing", async () => {
      const before = await count("select count(*) as n from permit");
      layers.outage = true;
      try {
        const r = await post(w.ownerA, "/api/permit-checks", {});
        expect(r.body).toMatchObject({ unavailable: true, message: CITY_UNAVAILABLE, changes: [] });
      } finally {
        layers.outage = false;
      }
      expect(await count("select count(*) as n from permit")).toBe(before);
    });

    it("with stored rows for the jobs and the City down it still says unavailable, asks the City once, and keeps the note on the result", async () => {
      const before = layers.requests.length;
      layers.outage = true;
      try {
        const r = await post(w.ownerA, "/api/permit-checks", {});
        expect(r.body.unavailable).toBe(true);
        expect(r.body.message).toBe(CITY_UNAVAILABLE);
        expect(layers.requests.length - before).toBeLessThanOrEqual(1);
        for (const c of r.body.changes) expect(c.cityNote).toBe(CITY_UNAVAILABLE);
      } finally {
        layers.outage = false;
      }
    });

    it("a job outside Sioux Falls is not counted as checked and says 'no permit source', not that the City has no such permit", async () => {
      const before = (await post(w.ownerA, "/api/permit-checks", {})).body;
      const b = await job("5 Outside Check Rd", { city: "Brandon" });
      expect((await typed(b, { permitRequired: "yes", status: "applied", permitNumber: num("BR001") })).status).toBe(201);
      const asked = layers.requests.length;
      const after = (await post(w.ownerA, "/api/permit-checks", {})).body;
      expect(after.checked).toBe(before.checked);
      const note = after.notes.find((x: { projectId: string }) => x.projectId === b);
      expect(note).toMatchObject({ outcome: "no_permit_source", message: NO_PERMIT_SOURCE });
      expect(layers.requests.length - asked).toBeGreaterThan(0); // the other jobs were asked; this one was not
      expect(layers.requests.map((u) => decodeURIComponent(u)).slice(asked).join(" ")).not.toContain("BR001");
    });

    it("Use all lists a bad token as skipped and saves the rest", async () => {
      const a = await job("490 Synthetic Ave");
      layers.permits.push(permit(6500, "Q490", "490 Synthetic Ave", "Issued", {}, null));
      const ta = (await lookup(w.ownerA, a, "Q490")).body.results[0].token;
      const r = await post(w.ownerA, "/api/permit-checks/use-all", { idempotencyKey: key("all"), tokens: ["bad.token", ta] });
      expect(r.body.saved).toHaveLength(1);
      expect(r.body.skipped).toHaveLength(1);
      expect(r.body.skipped[0]).toMatchObject({ n: 1 });
    });

    it("one press with a 200-character key and two good tokens saves both (per-item keys must not collide)", async () => {
      const a = await job("492 Synthetic Ave");
      const b = await job("493 Synthetic Ave");
      layers.permits.push(permit(6510, "Q492", "492 Synthetic Ave", "Issued", {}, null), permit(6511, "Q493", "493 Synthetic Ave", "Issued", {}, null));
      const tokens = [(await lookup(w.ownerA, a, "Q492")).body.results[0].token, (await lookup(w.ownerA, b, "Q493")).body.results[0].token];
      const r = await post(w.ownerA, "/api/permit-checks/use-all", { idempotencyKey: "k".repeat(200), tokens });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.saved).toHaveLength(2);
      expect(r.body.skipped).toEqual([]);
    });

    it("a permit saved as Completed with the City still at Issued shows no status change, and Use all leaves it Completed", async () => {
      const c = await job("453 Synthetic Ave");
      layers.permits.push(permit(6520, "K005", "453 Synthetic Ave", "Issued", {}, null));
      expect((await typed(c, { status: "completed", permitNumber: num("K005"), appliedOn: "2026-10-01", issuedOn: "2026-10-01", finaledOn: "2026-11-01" })).status).toBe(201);
      const r = await post(w.ownerA, "/api/permit-checks", {});
      const mine = r.body.changes.find((x: { projectId: string }) => x.projectId === c);
      expect(mine.result.changes.map((x: { field: string }) => x.field)).toEqual(["issuedOn"]);
      const all = await post(w.ownerA, "/api/permit-checks/use-all", { idempotencyKey: key("all"), tokens: [mine.result.token] });
      expect(all.body.saved).toHaveLength(1);
      expect(all.body.saved[0].permit).toMatchObject({ status: "completed", issuedOn: "2026-10-05", finaledOn: "2026-11-01" });
      expect(all.body.saved[0].permit.sources.status).toBeUndefined();
    });

    it("counts only the jobs it looked up, says which were not checked, and keeps the City note on each result", async () => {
      layers.outage = true;
      try {
        const r = await post(w.ownerA, "/api/permit-checks", {});
        const eligible = await count("select count(*) as n from project p join permit h on h.project_id = p.id where p.status = 'open' and h.permit_required = 'yes' and h.permit_number is not null and not exists (select 1 from permit n where n.supersedes_id = h.id)");
        expect(r.body.unavailable).toBe(true);
        // Only a job the City answered for, or that the stored copy answered, counts; the job that hit the outage and every job after it are listed as not checked.
        const notChecked = r.body.notes.filter((x: { outcome: string }) => x.outcome === "not_checked" || x.outcome === "unavailable");
        expect(r.body.checked).toBeLessThan(eligible);
        expect(notChecked.length).toBeGreaterThan(0);
        expect(r.body.checked + notChecked.length).toBe(eligible);
        for (const c of [...r.body.changes, ...r.body.unchanged]) expect(c.cityNote).toBe(CITY_UNAVAILABLE);
      } finally {
        layers.outage = false;
      }
    });
  });

  describe("asking the City by address", () => {
    it("puts the street in the question, so a common house number does not hide the job's permit; a longer answer than one page is an outage", async () => {
      for (let i = 0; i < 230; i += 1) layers.permits.push(permit(6000 + i, `X${i}`, "800 Crowd Example Rd", "Issued", {}, null));
      layers.permits.push(permit(6300, "X-MINE", "800 Mine Example Rd", "Issued", {}, null));
      const mine = await job("800 Mine Example Rd");
      const r = await lookup(w.ownerA, mine, null);
      expect(r.body.state).toBe("found");
      expect(r.body.results[0]).toMatchObject({ permitNumber: num("X-MINE"), usable: true });
      const asked = new URL(layers.requests[layers.requests.length - 1]!);
      expect(asked.searchParams.get("where")).toBe("UPPER(MAINADDRESS) LIKE '800 %' AND UPPER(MAINADDRESS) LIKE '%MINE%'");
      const crowd = await job("800 Crowd Example Rd");
      const big = await lookup(w.ownerA, crowd, null);
      expect(big.body).toMatchObject({ state: "unavailable", message: CITY_UNAVAILABLE, results: [] });
    });
  });

  describe("the City's own spelling of the street", () => {
    it("finds 'SOUTH' and 'S.' and 'AVENUE' at the City for a job written another way, and judges each by the address match", async () => {
      layers.permits.push(permit(6600, "S460", "460 SOUTH SYNTHETIC AVENUE", "Issued", {}, null), permit(6601, "S461", "461 S. SYNTHETIC AVE", "Issued", {}, null), permit(6602, "S460X", "460 NORTH OTHER AVE", "Issued", {}, null));
      const a = await job("460 S Synthetic Ave");
      const ra = await lookup(w.ownerA, a, null);
      expect(ra.body.results.map((x: { permitNumber: string }) => x.permitNumber)).toEqual([num("S460")]);
      const b = await job("461 South Synthetic Avenue");
      const rb = await lookup(w.ownerA, b, null);
      expect(rb.body.results.map((x: { permitNumber: string }) => x.permitNumber)).toEqual([num("S461")]);
      expect(rb.body.results[0].usable).toBe(true);
    });

    it("a street that cannot be asked by name (a letter outside A to Z) is not asked, and has its own message, not an outage", async () => {
      const n = await job("462 Ñandu Ave");
      const before = layers.requests.length;
      const r = await lookup(w.ownerA, n, null);
      expect(layers.requests.length).toBe(before);
      expect(r.body).toMatchObject({ state: "unaskable", message: "This address cannot be asked of the City by name. Enter the permit number.", results: [] });
      expect(r.body.message).not.toBe(CITY_UNAVAILABLE);
      // The way out: by its permit number the job is looked up (usable), and the permit can be entered by hand.
      layers.permits.push(permit(6610, "N462", "462 ÑANDU AVE", "Issued", {}, null));
      const byNumber = await lookup(w.ownerA, n, "N462");
      expect(byNumber.body.results[0]).toMatchObject({ usable: true, savedAs: "pulled" });
      const hand = await typed(n, { status: "applied", permitNumber: num("N462"), appliedOn: "2026-11-01" });
      expect(hand.status, JSON.stringify(hand.body)).toBe(201);
    });

    it("streets whose name word is a direction or a suffix (1200 S West Ave, 12 S K Ave, 5 Circle Dr) are asked by the raw word and found", async () => {
      layers.permits.push(permit(6620, "W1200", "1200 S WEST AVE", "Issued", {}, null), permit(6621, "K12", "12 S K AVE", "Issued", {}, null), permit(6622, "C5", "5 CIRCLE DR", "Issued", {}, null));
      for (const [line, n] of [["1200 S West Ave", "W1200"], ["12 S K Ave", "K12"], ["5 Circle Dr", "C5"]] as const) {
        const j = await job(line);
        const r = await lookup(w.ownerA, j, null);
        expect(r.body.results.map((x: { permitNumber: string }) => x.permitNumber), line).toEqual([num(n)]);
        expect(r.body.results[0].usable, line).toBe(true);
      }
    });
  });

  describe("No permit needed follows the A10 rule", () => {
    it("the General contractor cannot record it, in either route; a lookup or a typed save may replace it, as in A10", async () => {
      const n = await job("480 Synthetic Ave");
      expect((await typed(n, { permitRequired: "no", noPermitReason: "Synthetic: no permit" }, gc)).status).toBe(403);
      expect((await typed(n, { permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);
      layers.permits.push(permit(6400, "N480", "480 Synthetic Ave", "Issued", {}, null));
      const hit = (await lookup(gc, n, "N480")).body.results[0];
      expect(hit.usable).toBe(true);
      const used = await useThese(gc, n, hit.token);
      expect(used.status, JSON.stringify(used.body)).toBe(201);
      expect(used.body.permit).toMatchObject({ permitRequired: "yes", status: "pulled", noPermitReason: null });
      // typed over "No permit needed" by the General contractor is the same rule
      const m = await job("481 Synthetic Ave");
      expect((await typed(m, { permitRequired: "no", noPermitReason: "Synthetic: no permit" })).status).toBe(201);
      expect((await typed(m, { status: "applied" }, gc)).status).toBe(201);
    });
  });

  describe("no owner, mailing address or contractor", () => {
    it("none of the answers above holds the City's private text, and none holds a phone or an email", () => {
      const text = JSON.stringify(seen);
      expect(seen.length).toBeGreaterThan(40);
      expect(text).not.toMatch(/SYNTHETIC ROOFING|SYNTHETIC OWNER|Example Mailing|Samplecity/);
      expect(text).not.toMatch(/contractor|ownerName|mailing|000-000-0000|@example\.invalid/i);
    });
  });

  describe("nothing runs by itself", () => {
    it("the lookup sources hold no timer, schedule or queue entry, and the job queue holds no schedule", async () => {
      for (const f of ["server/permit-lookup.ts", "packages/domain/src/permit-match.ts"]) {
        const code = readFileSync(join(ROOT, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
        expect(code, f).not.toMatch(/setInterval|setTimeout|\.schedule\(|\bcron\b|PgBoss|boss\.|createQueue|\.send\(/);
      }
      const { rows } = await w.pool.query("select to_regclass('pgboss.schedule') as s");
      if (rows[0].s) expect(Number((await w.pool.query("select count(*) as n from pgboss.schedule")).rows[0].n)).toBe(0);
      const before = layers.requests.length;
      await new Promise((r) => setTimeout(r, 400));
      expect(layers.requests.length).toBe(before);
    });
  });

  describe("a General contractor's check covers only the jobs that are his", () => {
    it("with two General contractors and no assignment, no job is his: none is looked up or counted, and the City is not asked", async () => {
      await w.addMember(w.companyA, "general_contractor", "gc2@company-a.test");
      const before = layers.requests.length;
      const r = await post(gc, "/api/permit-checks", {});
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ checked: 0, changes: [], unchanged: [], notes: [], unavailable: false });
      expect(layers.requests.length).toBe(before);
    });
  });
});
