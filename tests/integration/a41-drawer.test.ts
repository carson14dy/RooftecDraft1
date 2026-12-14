import { randomUUID } from "node:crypto";

import { CITY_CREDIT, HISTORY_UNVERIFIED, NO_CITY_RECORD } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { parcelFeature, permitFeature, recordedLayers } from "./city-synthetic";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// A41 T3 (plan 1.4i, A41, W15, W17): the building drawer, each role's answer cell by cell, in the route and on the database views.
// Every layer, building, storm report and name here is invented.
//
//                                    Owner Admin PM   Sales GC   Crew
//   History: permits, tag, credit    yes   yes   yes  yes   yes  refused (no Maps)
//   Owner on record + occupied       yes   yes   yes  yes   no   no
//   Mailing address                  yes   yes   no   no    no   no
//   A permit's contractor name       yes   yes   no   no    no   no
//   Change tag, Open on City's site  yes   yes   no   no    no   no

const SECRETS = { owner: /SYNTHETIC OWNER/, mailing: /Example Mailing|Samplecity/, contractor: /SYNTHETIC ROOFING/ };
const midnight = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const ring = (x: number, y: number, d = 0.0003): number[][] => [[x - d, y - d], [x - d, y + d], [x + d, y + d], [x + d, y - d], [x - d, y - d]];
const AT = {
  b1: { lng: -96.7, lat: 43.55 }, // one parcel, permits, storms, two jobs
  b2: { lng: -96.4, lat: 43.5 }, // no parcel, a property pinned 33 m north of the outline
  b3: { lng: -96.8, lat: 43.6 }, // two parcels
  b4: { lng: -96.6, lat: 43.65 }, // one parcel with an address, no permit
  b5: { lng: -96.5, lat: 43.7 }, // no parcel, a property with no pin
  b6: { lng: -96.9, lat: 43.52 }, // one parcel with no address; the company's property gives it
  b7: { lng: -96.3, lat: 43.8 }, // no parcel; one retired job and one open job
};
const OTHER_PARCEL = { lng: -96.62, lat: 43.57 };
const parcel = (n: number, tag: string, at: { lng: number; lat: number }, over: Record<string, unknown> = {}) => ({ ...parcelFeature(n, { TAG: tag, ...over }), geometry: { rings: [ring(at.lng, at.lat)] } });
const permit = (n: number, address: string, status: string, at: { lng: number; lat: number } | null, over: Record<string, unknown> = {}) => ({
  ...permitFeature(n, { MAINADDRESS: address, PERMITSTATUS: status, WORKCLASS: "Reshingle", APPLYDATE: midnight(2016, 5, 1), ISSUEDATE: midnight(2016, 5, 20), FINALIZEDATE: Date.UTC(2016, 5, 1, 18), ...over }),
  geometry: at ? { x: at.lng + 0.00005, y: at.lat + 0.00005 } : { x: 0, y: 0 },
});

describe.skipIf(!hasDatabase)("A41 T3: the building drawer", () => {
  let w: World;
  let admin: Member;
  let pm: Member;
  let gc: Member;
  let sales: Member;
  const id: Record<string, string> = {};

  async function building(k: keyof typeof AT) {
    const { lng, lat } = AT[k];
    const { rows } = await w.pool.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
       values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now()) returning id`, [randomUUID(), lat, lng]);
    return rows[0]!.id;
  }
  async function job(m: Member, k: keyof typeof AT, address: string, workType: string, pin: { lng: number; lat: number } | null = AT[k]) {
    const r = await w.request(m, "POST", "/api/projects", {
      idempotencyKey: randomUUID(), workType, leadSource: "phone_call", nextAction: "Knock", nextActionDue: "2026-12-20",
      property: { addressLine: address, city: "Sioux Falls", state: "SD", buildingId: id[k], ...(pin ? { lat: pin.lat, lng: pin.lng, locationSource: "manual_pin" } : {}) },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.project.id as string;
  }
  const drawer = async (m: Member, k: string, qs = "") => {
    const r = await w.request(m, "GET", `/api/maps/buildings/${id[k]}/drawer${qs}`);
    return r;
  };

  beforeAll(async () => {
    const layers = recordedLayers(
      [
        permit(5001, "410 Synthetic Ave", "Finaled", AT.b1),
        permit(5002, "410 Synthetic Ave", "Cancelled", AT.b1, { WORKCLASS: "Repair", FINALIZEDATE: null }),
        // On another parcel than the building: listed with its flag, never dates the roof (it is newer than the real one).
        permit(5003, "410 SYNTHETIC AVENUE", "Finaled", OTHER_PARCEL, { ISSUEDATE: midnight(2024, 3, 1), FINALIZEDATE: Date.UTC(2024, 2, 1, 18) }),
        // A point outside the City's extent: counted, never listed.
        permit(5004, "410 Synthetic Ave", "Issued", null),
        permit(5005, "999 Elsewhere Ave", "Finaled", AT.b1),
        permit(5006, "420 Synthetic Ave", "Finaled", AT.b6),
      ],
      [
        parcel(8001, "SYN-PA", AT.b1, { MAINADDRESS: "410 Synthetic Ave" }),
        parcel(8002, "SYN-PX", OTHER_PARCEL, { MAINADDRESS: "999 Elsewhere Ave" }),
        parcel(8003, "SYN-P3A", AT.b3, { MAINADDRESS: "300 Sample Ave" }),
        parcel(8004, "SYN-P3B", AT.b3, { MAINADDRESS: "300 Sample Ave" }),
        parcel(8005, "SYN-P4", AT.b4, { MAINADDRESS: "500 Sample Ave" }),
        parcel(8006, "SYN-P6", AT.b6),
      ],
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
    for (const k of Object.keys(AT) as Array<keyof typeof AT>) id[k] = await building(k);
    // A description joins permit 5001 by number (the export upload's row), so the drawer can quote it.
    const up = await w.pool.query<{ id: string }>(
      `insert into city_export_upload (company_id, uploaded_by, file_sha256, rows_in_file, matched, unmatched, has_contractor_column)
       values ($1, $2, repeat('a', 64), 1, 1, 0, false) returning id`, [w.companyA, w.ownerA.userId]);
    await w.pool.query("insert into city_permit_export (company_id, upload_id, line, permit_number, description, source) values ($1, $2, 1, $3, $4, 'synthetic upload')",
      [w.companyA, up.rows[0]!.id, "SYN-B-05001", "Tear off and re-shingle the roof (invented)"]);
    // Jobs: the Owner's at b1, Sales' own repair at b1 (a lead Sales enters is theirs); company B has its own property at the same building.
    await job(w.ownerA, "b1", "7 Alpha Test Ave", "replacement");
    await job(sales, "b1", "7 Alpha Test Ave", "repair");
    await job(w.ownerB, "b1", "8 Bravo Test Ave", "replacement");
    await job(w.ownerA, "b2", "9 Alpha Test Ave", "replacement", { lng: AT.b2.lng, lat: AT.b2.lat + 0.0004 });
    await job(w.ownerA, "b5", "11 Alpha Test Ave", "replacement", null);
    await job(w.ownerA, "b6", "420 Synthetic Ave", "replacement");
    // b7: a retired job, then an open one at the same property.
    const retired = await job(w.ownerA, "b7", "13 Alpha Test Ave", "repair");
    await w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now() where id = $1", [retired]);
    await job(w.ownerA, "b7", "13 Alpha Test Ave", "replacement");
    // Storms: reports near b1 (5 km) and one far away. A storm day runs 12:00 UTC to 12:00 UTC.
    const report = (key: string, source: string, kind: string, at: string, mag: number | null, lng = AT.b1.lng + 0.01, lat = AT.b1.lat) =>
      w.pool.query(
        `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
         values ('us-sd-sioux-falls', $1, $2, $3, $4, $5, $6, st_setsrid(st_makepoint($7, $8), 4326)::geography, $9)`,
        [source, `syn-${key}-0000`, kind, at, mag, kind === "hail" ? "in" : kind === "wind" ? "mph" : null, lng, lat, source === "spc_daily"]);
    await report("h1", "spc_daily", "hail", "2024-06-10T20:00:00Z", 1.5);
    await report("h2", "spc_daily", "hail", "2024-06-10T21:00:00Z", null);
    await report("w1", "spc_database", "wind", "2023-05-05T03:00:00Z", 60);
    await report("h3", "spc_database", "hail", "2022-08-08T20:00:00Z", null);
    await report("w2", "spc_database", "wind", "2021-07-01T20:00:00Z", 58);
    await report("far", "spc_daily", "hail", "2024-09-01T20:00:00Z", 2, AT.b1.lng + 0.5);
    await w.pool.query(
      `insert into storm_source_check (region_key, source, checked_at, ok, holds_from, holds_to) values
         ('us-sd-sioux-falls', 'spc_database', now(), true, '2015-01-01', '2023-12-31'), ('us-sd-sioux-falls', 'spc_daily', now(), true, '2024-01-01', '2026-12-08')`);
  }, 180_000);
  afterAll(async () => w?.close());

  const seats = () => [
    { name: "Owner", m: w.ownerA, owner: true, priv: true },
    { name: "Admin", m: admin, owner: true, priv: true },
    { name: "Project manager", m: pm, owner: true, priv: false },
    { name: "Sales", m: sales, owner: true, priv: false },
    { name: "General contractor", m: gc, owner: false, priv: false },
  ];

  it("answers each of the five roles with Maps, cell by cell: owner line, mailing, contractor name, actions; Crew is refused", async () => {
    for (const s of seats()) {
      const r = await drawer(s.m, "b1");
      const text = JSON.stringify(r.body);
      expect(r.status, s.name).toBe(200);
      expect(r.body.history.state, s.name).toBe("permits");
      expect(r.body.history.permits.length, s.name).toBe(3);
      expect(SECRETS.owner.test(text), `${s.name} owner`).toBe(s.owner);
      expect(SECRETS.mailing.test(text), `${s.name} mailing`).toBe(s.priv);
      expect(SECRETS.contractor.test(text), `${s.name} contractor`).toBe(s.priv);
      expect("owner" in r.body, `${s.name} owner key`).toBe(s.owner);
      if (s.owner) {
        expect(r.body.owner.line, s.name).toBe("Owner on record: SYNTHETIC OWNER ONE 8001, SYNTHETIC OWNER TWO 8001");
        expect(r.body.owner.occupiedLine, s.name).toBe("Not owner occupied"); // OWNEROCCSTATUS of an odd parcel number is "Not Owner Occupied"
        expect("mailingLine" in r.body.owner, `${s.name} mailing line`).toBe(s.priv);
      }
      for (const p of r.body.history.permits) expect("contractorName" in p, `${s.name} contractor key`).toBe(s.priv);
      expect(r.body.actions.map((a: { label: string }) => a.label), s.name).toEqual(s.priv ? ["Change tag", "Open on the City’s site"] : []);
    }
    const crew = await drawer(w.crewA, "b1");
    expect(crew.status).toBe(403);
    expect(JSON.stringify(crew.body)).not.toMatch(/SYNTHETIC|Example Mailing|Samplecity/);
  });

  it("offers no action that calls, texts or mails", async () => {
    const r = await drawer(w.ownerA, "b1");
    expect(r.body.actions.every((a: { id: string; label: string }) => /^(change_tag|open_city_site)$/.test(a.id) && !/call|text|sms|mail|email|phone/i.test(a.label))).toBe(true);
    expect(JSON.stringify(r.body)).not.toMatch(/tel:|mailto:|sms:|\bphone\b/i);
  });

  it("reads each role's own parcel and permit view in the database: the second layer", async () => {
    const count = (m: Member, view: string) => asMember(w, m, async (c) => (await c.query(`select 1 from ${view}`)).rowCount);
    const table: Array<[Member, string, string, string, string, string]> = [
      // member, site, owner, private (parcel views), permit facts, permit private
      [w.ownerA, "city_parcel_site", "city_parcel_owner", "city_parcel_private", "city_permit_facts", "city_permit_private"],
      [admin, "city_parcel_site", "city_parcel_owner", "city_parcel_private", "city_permit_facts", "city_permit_private"],
    ];
    for (const [m, ...views] of table) for (const v of views) expect((await count(m, v)) ?? 0, v).toBeGreaterThan(0);
    for (const [m, v, want] of [
      [pm, "city_parcel_owner", true], [pm, "city_parcel_private", false], [pm, "city_permit_private", false], [pm, "city_permit_facts", true],
      [sales, "city_parcel_owner", true], [sales, "city_parcel_private", false], [sales, "city_permit_private", false],
      [gc, "city_parcel_site", true], [gc, "city_parcel_owner", false], [gc, "city_parcel_private", false], [gc, "city_permit_facts", true], [gc, "city_permit_private", false],
      [w.crewA, "city_parcel_site", false], [w.crewA, "city_parcel_owner", false], [w.crewA, "city_permit_facts", false],
    ] as Array<[Member, string, boolean]>) {
      expect(((await count(m, v)) ?? 0) > 0, `${m.userId} ${v}`).toBe(want);
    }
  });

  it("carries the credit line word for word, the as-of date, the quoted description and the record words on every permit", async () => {
    const r = await drawer(w.ownerA, "b1");
    expect(r.body.history.credit).toBe(CITY_CREDIT);
    expect(r.body.history.credit).toBe("City of Sioux Falls, CC BY 4.0. Data changed by Rooftec: matched to addresses and tagged.");
    expect(r.body.history.cityDataAsOfText).toMatch(/^City data as of \d{4}-\d{2}-\d{2}$/);
    for (const p of r.body.history.permits) {
      expect(p.credit).toBe(CITY_CREDIT);
      expect(p.record).toBe("City permit record");
      expect(p.cityDataAsOfText).toMatch(/^City data as of \d{4}-\d{2}-\d{2}$/);
      expect(p.tag).toBeTruthy();
    }
    const first = r.body.history.permits.find((p: { permitNumber: string }) => p.permitNumber === "SYN-B-05001");
    expect(first.descriptionQuoted).toBe("“Tear off and re-shingle the roof (invented)”");
    expect(first.tag).toBe("Roof");
  });

  it("lists a permit on another parcel with its flag, never lets it date the roof, and counts one outside the extent", async () => {
    const r = await drawer(w.ownerA, "b1");
    const other = r.body.history.permits.find((p: { permitNumber: string }) => p.permitNumber === "SYN-B-05003");
    expect(other.flags.join(" ")).toMatch(/not on this job's parcel/);
    expect(other.datesRoof).toBe(false);
    expect(r.body.history.permits.find((p: { permitNumber: string }) => p.permitNumber === "SYN-B-05002")).toMatchObject({ completedWork: false, status: "Cancelled" });
    expect(r.body.history.flaggedOutsideExtent).toBe(1);
    expect(r.body.history.permits.some((p: { permitNumber: string }) => p.permitNumber === "SYN-B-05004")).toBe(false);
    // 2016, the finaled re-shingle on the parcel; the newer 2024 row on another parcel does not count.
    expect(r.body.history.roofAge.roofYear).toBe(2016);
    expect(r.body.history.roofAgeLine).toContain("from a re-shingle permit");
  });

  it("never prints a roof age without the word inferred, in any state", async () => {
    for (const k of Object.keys(AT)) {
      const r = await drawer(w.ownerA, k);
      expect(r.body.history.roofAgeLine, k).toMatch(/inferred/);
      expect(r.body.history.label, k).toBe("inferred");
    }
  });

  it("reads 'no City record since 2015' for a known address with no permit, never 'no work'", async () => {
    const r = await drawer(w.ownerA, "b4");
    expect(r.body.history.state).toBe("no_record");
    expect(r.body.history.message).toBe(NO_CITY_RECORD);
    expect(r.body.history.roofAgeLine).toMatch(/inferred.*no City record since 2015/);
    expect(JSON.stringify(r.body)).not.toMatch(/no work/i);
  });

  it("gives owner unknown and History unverified for no parcel and for two parcels, never a guess", async () => {
    for (const k of ["b2", "b3", "b5"]) {
      for (const s of seats().filter((x) => x.owner)) {
        const r = await drawer(s.m, k);
        expect(r.body.owner.line, `${s.name} ${k}`).toBe("Owner on record: unknown");
        expect(r.body.owner.occupiedLine).toBeNull();
        expect(r.body.history.state, `${s.name} ${k}`).toBe("unverified");
        expect(r.body.history.message).toBe(HISTORY_UNVERIFIED);
        expect(r.body.history.permits).toEqual([]);
        expect(r.body.history.roofAgeLine).not.toContain(NO_CITY_RECORD);
        expect(JSON.stringify(r.body)).not.toMatch(SECRETS.owner);
      }
    }
    expect((await drawer(w.ownerA, "b3")).body.parcel.count).toBe(2);
    expect((await drawer(gc, "b3")).body.owner).toBeUndefined();
  });

  it("takes the address from the company's property when the parcel has none", async () => {
    const r = await drawer(w.ownerA, "b6");
    expect(r.body.history.state).toBe("permits");
    expect(r.body.history.address).toBe("420 Synthetic Ave");
    expect(r.body.history.permits.map((p: { permitNumber: string }) => p.permitNumber)).toEqual(["SYN-B-05006"]);
  });

  it("lists only this company's properties and jobs; amounts only where mayReadJobAmounts allows", async () => {
    const o = await drawer(w.ownerA, "b1");
    expect(o.body.properties.map((p: { addressLine: string }) => p.addressLine)).toEqual(["7 Alpha Test Ave"]);
    expect(JSON.stringify(o.body)).not.toMatch(/Bravo/);
    expect(o.body.jobs.length).toBe(2);
    for (const j of o.body.jobs) expect("contractCents" in j && !("amountsWithheld" in j)).toBe(true);
    const b = await drawer(w.ownerB, "b1");
    expect(JSON.stringify(b.body)).not.toMatch(/Alpha/);
    expect(b.body.jobs.length).toBe(1);
    // The City's two stores are the installation's public data (no company column): company B reads the same parcel and permits, and none of A's records.
    expect(b.body.parcel.count).toBe(1);
    // The Project manager reads amounts on every job; Sales on their own job only; the General contractor on none.
    const pmJobs = (await drawer(pm, "b1")).body.jobs;
    expect(pmJobs.every((j: object) => "contractCents" in j)).toBe(true);
    const salesJobs = (await drawer(sales, "b1")).body.jobs as Array<Record<string, unknown>>;
    expect(salesJobs.length).toBe(2);
    expect(salesJobs.filter((j) => "contractCents" in j).map((j) => j.workType)).toEqual(["repair"]);
    expect(salesJobs.filter((j) => j.amountsWithheld === true).map((j) => j.workType)).toEqual(["replacement"]);
    const gcJobs = (await drawer(gc, "b1")).body.jobs as Array<Record<string, unknown>>;
    expect(gcJobs.length).toBe(2);
    for (const j of gcJobs) {
      expect(j.amountsWithheld).toBe(true);
      expect(Object.keys(j).filter((k) => /cents|contract|amount(?!sWithheld)|price|total/i.test(k))).toEqual([]);
    }
  });

  it("lists a retired job to the Owner, an Admin and the Project manager only; Sales and the General contractor read the open jobs", async () => {
    for (const s of seats()) {
      const jobs = (await drawer(s.m, "b7")).body.jobs as Array<{ status: string; workType: string }>;
      const wide = s.name === "Owner" || s.name === "Admin" || s.name === "Project manager";
      expect(jobs.map((j) => j.status).sort(), s.name).toEqual(wide ? ["open", "retired"] : ["open"]);
      expect(jobs.filter((j) => j.status === "open").map((j) => j.workType), s.name).toEqual(["replacement"]);
      if (!wide) expect(JSON.stringify(jobs), s.name).not.toMatch(/retired|repair/);
    }
  });

  it("refuses to create a lead from a building for the General contractor and Crew, which is what Maps' actions need", async () => {
    const lead = (property: Record<string, unknown>) => ({ idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Knock", nextActionDue: "2026-12-20", property });
    for (const m of [gc, w.crewA]) {
      const r = await w.request(m, "POST", "/api/projects", lead({ buildingId: id.b4, lat: AT.b4.lat, lng: AT.b4.lng, locationSource: "manual_pin" }));
      expect(r.status, m.email).toBe(403);
    }
    expect(Number((await w.pool.query("select count(*) as n from property where building_id = $1", [id.b4])).rows[0].n)).toBe(0);
  });

  it("answers the pin distance in metres, or unknown with no pin or no outline (W17)", async () => {
    const near = (await drawer(w.ownerA, "b2")).body;
    expect(near.properties[0].pinDistanceM).toBeGreaterThan(20);
    expect(near.properties[0].pinDistanceM).toBeLessThan(45);
    expect(near.pinDistance).toMatch(/^\d+ m from the nearest building outline$/);
    const inside = (await drawer(w.ownerA, "b1")).body;
    expect(inside.properties[0].pinDistanceM).toBe(0);
    const none = (await drawer(w.ownerA, "b5")).body;
    expect(none.properties[0].pinDistanceM).toBeNull();
    expect(none.pinDistance).toBe("unknown");
    expect((await drawer(w.ownerA, "b3")).body.pinDistance).toBe("unknown");
  });

  it("lists the storm days at the building newest first with the coverage line, and keeps unknown sizes unknown (W15)", async () => {
    const r = (await drawer(w.ownerA, "b1")).body.storm;
    expect(r.coverageLine).toBe("Storm records from 2015-01-01 to 2026-12-08");
    expect(r.days.map((d: { day: string }) => d.day)).toEqual(["2024-06-10", "2023-05-04", "2022-08-08", "2021-07-01"]);
    expect(r.days[0]).toMatchObject({ hail: 2, largestHailIn: 1.5, hailSizeUnknown: 1, preliminary: true });
    expect(r.days[2]).toMatchObject({ hail: 1, largestHailIn: null, words: "2022-08-08: hail 1 (size unknown)" });
    expect(r.days[3]).toMatchObject({ wind: 1 });
    expect(r.emptyText).toBeNull();
    const ranged = (await drawer(w.ownerA, "b1", "?from=2022-01-01&to=2023-12-31")).body.storm;
    expect(ranged.days.map((d: { day: string }) => d.day)).toEqual(["2023-05-04", "2022-08-08"]);
    expect(ranged.coverageLine).toBe("Storm records from 2015-01-01 to 2026-12-08");
    const none = (await drawer(w.ownerA, "b2")).body.storm;
    expect(none.days).toEqual([]);
    expect(none.emptyText).toBe("no matching storm observations in the available records");
    expect((await drawer(w.ownerA, "b1", "?from=2024-02-01&to=2024-01-01")).status).toBe(400);
    expect((await drawer(w.ownerA, "b1", "?from=yesterday")).status).toBe(400);
    // A date that is not on the calendar (Date.parse rolls it over) is a 400, never a database error.
    for (const q of ["?from=2026-02-31", "?to=2026-02-31", "?from=2025-02-29", "?to=2026-04-31", "?from=2026-13-01"]) expect((await drawer(w.ownerA, "b1", q)).status, q).toBe(400);
    expect((await drawer(w.ownerA, "b1", "?from=2024-02-29&to=2024-03-01")).status).toBe(200);
  });

  it("fills 'Watched since...' from the watch of the building's best-matched property: null when not watched, and not told to the General contractor", async () => {
    expect((await drawer(w.ownerA, "b1")).body.watched).toBeNull();
    const propertyId = (await drawer(w.ownerA, "b1")).body.properties[0].id as string;
    expect((await w.request(w.ownerA, "POST", "/api/maps/watched", { propertyId })).status).toBe(201);
    const on = (await drawer(w.ownerA, "b1")).body.watched;
    expect(on).toMatchObject({ by: w.ownerA.userId });
    expect(Number.isNaN(Date.parse(on.since))).toBe(false);
    const watchId = (await w.pool.query<{ id: string }>("select id from watched_address where property_id = $1", [propertyId])).rows[0]!.id;
    expect(on.id).toBe(watchId); // the page stops the watch by this id
    expect((await drawer(sales, "b1")).body.watched).toEqual(on);
    expect((await drawer(gc, "b1")).body.watched).toBeNull();
    // A building with no property of the company: no watch to show.
    expect((await drawer(w.ownerA, "b3")).body.watched).toBeNull();
    const watchedId = (await w.pool.query<{ id: string }>("select id from watched_address where property_id = $1", [propertyId])).rows[0]!.id;
    expect((await w.request(w.ownerA, "POST", `/api/maps/watched/${watchedId}/stop`, {})).status).toBe(200);
    expect((await drawer(w.ownerA, "b1")).body.watched).toBeNull();
  });

  it("city_parcel_at gives object ids only: Crew is refused, the General contractor gets numbers and no owner column, and the owner fields still come from the role's own view", async () => {
    const at = (m: Member) => asMember(w, m, (c) => c.query<Record<string, unknown>>("select * from city_parcel_at($1, $2)", [AT.b1.lng, AT.b1.lat]));
    const ids = (await at(w.ownerA)).rows;
    expect(ids).toEqual([{ city_parcel_at: "8001" }]);
    expect((await at(gc)).rows).toEqual(ids); // one column of numbers: nothing of a parcel is in it
    await expect(at(w.crewA)).rejects.toThrow(/insufficient_privilege|only the office roles/);
    // A column of the parcel cannot be asked of the function's answer.
    await expect(asMember(w, gc, (c) => c.query("select owner_name1 from city_parcel_at($1, $2)", [AT.b1.lng, AT.b1.lat]))).rejects.toThrow();
    // The object id leads to no owner for the General contractor: the owner view gives him no row.
    expect((await asMember(w, gc, (c) => c.query("select owner_name1 from city_parcel_owner where object_id = 8001"))).rows).toEqual([]);
    expect((await asMember(w, gc, (c) => c.query("select 1 from city_parcel_at(0, 0)"))).rows).toEqual([]);
    expect((await asMember(w, gc, (c) => c.query("select 1 from city_parcel_at(null, null)"))).rows).toEqual([]);
    expect((await drawer(w.crewA, "b1")).status).toBe(403);
    expect(JSON.stringify((await drawer(gc, "b1")).body)).not.toMatch(SECRETS.owner);
  });

  it("answers 404 for an unknown or bad building", async () => {
    expect((await w.request(w.ownerA, "GET", `/api/maps/buildings/${randomUUID()}/drawer`)).status).toBe(404);
    expect((await w.request(w.ownerA, "GET", "/api/maps/buildings/not-an-id/drawer")).status).toBe(404);
    expect((await w.request(null, "GET", `/api/maps/buildings/${id.b1}/drawer`)).status).toBe(401);
  });
});
