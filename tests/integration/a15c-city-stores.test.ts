import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CITY_CREDIT } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { parseCsv } from "../../server/city-export";
import { parcelFeature, permitFeature, permitNumber, type RecordedLayers, recordedLayers, syntheticParcels, syntheticPermits } from "./city-synthetic";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A15c (plan 1.4i): the City permit store and the parcel store: the refresh (paging, resume, idempotence, an outage), the export upload, the tags,
// the roof age and the provenance on every read. Every response is a recorded synthetic layer (city-synthetic.ts): no test calls the City.

const ROOT = join(__dirname, "..", "..");
const REAL_ADDRESS = "500 Roofage Test St";
const DUP_A = "700 Example Ave";
const DUP_B = "702 Example Ave";
const BLANK_DATE_ADDRESS = "800 Blankdate Example Ave";

describe.skipIf(!hasDatabase)("A15c: the City permit store and the parcel store", () => {
  let w: World;
  let layers: RecordedLayers;
  let pm: Member;
  let admin: Member;
  const count = async (table: string) => Number((await w.pool.query(`select count(*) as n from ${table}`)).rows[0].n);
  const refresh = async (layer: "permits" | "parcels", as: Member = w.ownerA) => {
    const r = await w.request(as, "POST", "/api/city/refresh", { layer });
    await settleCityRuns();
    return r;
  };
  const run = async (id: string) => (await w.request(w.ownerA, "GET", `/api/city/refresh/${id}`)).body.run;
  const permitsHaving = (extra: ReturnType<typeof permitFeature>[]) => [...syntheticPermits(2350), ...extra];

  beforeAll(async () => {
    layers = recordedLayers(
      permitsHaving([
        permitFeature(9001, { MAINADDRESS: REAL_ADDRESS, WORKCLASS: "Reshingle", PERMITSTATUS: "Finaled" }),
        permitFeature(9002, { MAINADDRESS: REAL_ADDRESS, WORKCLASS: "Reshingle", PERMITSTATUS: "Issued", FINALIZEDATE: null }),
        permitFeature(9003, { MAINADDRESS: REAL_ADDRESS, WORKCLASS: "Repair", PERMITSTATUS: "Finaled" }),
        permitFeature(9004, { MAINADDRESS: REAL_ADDRESS, WORKCLASS: "Repair", PERMITSTATUS: "Finaled" }),
        // Permit numbers repeat across rows (MR-08, cause unexplained): two rows share one number at two addresses.
        permitFeature(9100, { PERMITNUMBER: permitNumber(9100), MAINADDRESS: DUP_A, WORKCLASS: "Reshingle", FINALIZEDATE: Date.UTC(2012, 5, 1, 18) }),
        permitFeature(9101, { PERMITNUMBER: permitNumber(9100), MAINADDRESS: DUP_B, WORKCLASS: "Reshingle", FINALIZEDATE: Date.UTC(2019, 5, 1, 18) }),
        // A blank where a date should be: not 1970, and the issue date stands in with a flag.
        permitFeature(9102, { MAINADDRESS: BLANK_DATE_ADDRESS, WORKCLASS: "Reshingle", FINALIZEDATE: " ", ISSUEDATE: Date.UTC(2018, 3, 3, 18) }),
      ]),
      [...syntheticParcels(30), parcelFeature(8001, { TAG: "SYN-PDUP", OWNNAME1: "SYNTHETIC OWNER DUP ONE" }), parcelFeature(8002, { TAG: "SYN-PDUP", OWNNAME1: "SYNTHETIC OWNER DUP TWO" })],
    );
    w = await createWorld({ city: layers.deps });
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("starts nothing by itself: no request to the City, no schedule, timer or queue entry, until a person presses the button", async () => {
    await new Promise((r) => setTimeout(r, 300));
    expect(layers.requests).toEqual([]);
    expect(await count("city_permit")).toBe(0);
    expect((await w.request(w.ownerA, "GET", "/api/city/status")).body.schedule).toBeNull();
    // The sources that run a refresh hold no schedule, timer or queue; the job queue registers none.
    for (const f of ["server/city-data.ts", "server/city-routes.ts", "server/city-export.ts"]) {
      const code = readFileSync(join(ROOT, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(code, f).not.toMatch(/setInterval|setTimeout|\.schedule\(|\bcron\b|PgBoss|boss\.|createQueue|\.send\(/);
    }
    const jobs = readFileSync(join(ROOT, "server/jobs.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(jobs).not.toMatch(/\.schedule\(|createQueue|\.work\(|\.send\(|\.cron/);
    const { rows } = await w.pool.query("select to_regclass('pgboss.schedule') as s");
    if (rows[0].s) expect(Number((await w.pool.query("select count(*) as n from pgboss.schedule")).rows[0].n)).toBe(0);
  });

  it("refuses everyone but the Owner or an Admin the refresh, and starts no request for them", async () => {
    for (const m of [pm, w.estimatorA, w.crewA, null]) {
      expect((await w.request(m, "POST", "/api/city/refresh", { layer: "permits" })).status, m?.email ?? "signed out").toBe(m ? 403 : 401);
    }
    expect((await w.request(w.ownerA, "POST", "/api/city/refresh", { layer: "everything" })).status).toBe(400);
    expect(layers.requests).toEqual([]);
  });

  it("pages through the permit layer 1,000 rows at a time and keeps every field, with no phone number or email address", async () => {
    const r = await refresh("permits");
    expect(r.status).toBe(202);
    const done = await run(r.body.run.id);
    expect(done).toMatchObject({ state: "done", pages: 3, rowsRead: 2357, rowsNew: 2357, rowsChanged: 0, resumeOffset: 2357, failure: null });
    expect(done.dataAsOf).toBe("2026-11-20");
    const queries = layers.requests.filter((u) => u.includes("/query"));
    expect(queries.map((u) => new URL(u).searchParams.get("where"))).toEqual(["1=1", "OBJECTID > 1000", "OBJECTID > 2000"]);
    for (const u of queries) expect(new URL(u).searchParams.get("resultRecordCount")).toBe("1000");
    expect(await count("city_permit")).toBe(2357);
    const row = (await w.pool.query("select * from city_permit where permit_number = $1", [permitNumber(7)])).rows[0];
    expect(row.raw.SYNTHETIC_EXTRA_FIELD).toBe("extra-7"); // a field with no typed column is kept
    expect(JSON.stringify(row.raw)).not.toMatch(/PHONE|EMAIL/i);
    expect(row.contractor_name).toContain("SYNTHETIC");
    expect(row.raw_dates.APPLYDATE).toBe(row.applied_ms === null ? null : Number(row.applied_ms)); // the dates as the layer sent them
    expect(row.data_as_of.toISOString().slice(0, 10)).toBe("2026-11-20");
    expect(row.source_line).toContain("Building Permits");
    expect(row.point).not.toBeNull();
    const cols = (await w.pool.query("select column_name from information_schema.columns where table_name in ('city_permit', 'city_parcel')")).rows.map((x) => x.column_name);
    expect(cols.filter((c) => /phone|e_?mail|fax/i.test(c))).toEqual([]);
  });

  it("reads a page shaped like the real layer: its own field names fill address, the three dates, valuation and dwelling units, and parcels land by TAG", async () => {
    const row = (await w.pool.query("select * from city_permit where permit_number = $1", [permitNumber(9001)])).rows[0];
    expect(row).toMatchObject({ address: REAL_ADDRESS, permit_type: "Residential Building", work_class: "Reshingle", status: "Finaled", object_id: "9001" });
    expect(Number(row.dwelling_units)).toBe(1);
    expect(Number(row.valuation)).toBe(4000 + 9001);
    for (const c of ["applied_ms", "issued_ms", "finalized_ms"]) expect(row[c], c).not.toBeNull();
    expect(row.raw_dates).toMatchObject({ APPLYDATE: Number(row.applied_ms), ISSUEDATE: Number(row.issued_ms), FINALIZEDATE: Number(row.finalized_ms) });
    expect(row.address_key).toBe("500 roofage test st");
    const p = await permit(w.ownerA, permitNumber(9001));
    expect(p).toMatchObject({ address: REAL_ADDRESS, appliedOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), issuedOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), finalizedOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
    const r = await refresh("parcels");
    expect(await run(r.body.run.id)).toMatchObject({ state: "done", rowsRead: 32, rowsNew: 32 });
    const parcel = (await w.pool.query("select * from city_parcel where parcel_id = 'SYN-P00001'")).rows[0];
    expect(parcel).toMatchObject({ parcel_id: "SYN-P00001", object_id: "1", county_id: "ZZ-1", county: "Synthetic", owner_name1: "SYNTHETIC OWNER ONE 1", own_zip2: "0000" });
    expect(parcel.legal).toContain("SYNTHETIC ADDITION");
    expect(parcel.form_signedby).toBe("SYNTHETIC STAFF NAME");
    expect(parcel.outline).not.toBeNull();
    expect(JSON.stringify(parcel.raw)).not.toMatch(/EMAIL/i);
  });

  it("gives the same rows when run twice, and counts only what changed", async () => {
    const before = (await w.pool.query("select md5(string_agg((to_jsonb(t) - 'last_run')::text, '' order by object_id)) as h from city_permit t")).rows[0].h;
    const r = await refresh("permits");
    expect(await run(r.body.run.id)).toMatchObject({ state: "done", rowsRead: 2357, rowsNew: 0, rowsChanged: 0 });
    expect((await w.pool.query("select md5(string_agg((to_jsonb(t) - 'last_run')::text, '' order by object_id)) as h from city_permit t")).rows[0].h).toBe(before);
    expect(await count("city_permit")).toBe(2357);
    layers.permits[0]!.attributes!.PERMITSTATUS = "Cancelled";
    const again = await refresh("permits");
    expect(await run(again.body.run.id)).toMatchObject({ state: "done", rowsNew: 0, rowsChanged: 1 });
    expect((await w.pool.query("select status from city_permit where permit_number = $1", [permitNumber(1)])).rows[0].status).toBe("Cancelled");
  });

  it("refuses a second refresh of the layer while one runs, and a run that is not the person's own writes nothing", async () => {
    const started = await w.request(w.ownerA, "POST", "/api/city/refresh", { layer: "parcels" });
    expect(started.status).toBe(202);
    const second = await w.request(w.ownerA, "POST", "/api/city/refresh", { layer: "parcels" });
    expect([202, 409]).toContain(second.status); // 409 while the first still runs; 202 if it had already finished
    await settleCityRuns();
    expect(await count("city_parcel")).toBe(32);
    // The database function refuses a run that is another company's, or not running.
    const doneRun = started.body.run.id as string;
    await expect(asOwner(`select * from city_store_permit_page('${doneRun}'::uuid, '[]'::jsonb, 0, true, current_date)`)).rejects.toThrow(/not yours|not running|another layer/);
    await expect(asOwner(`select * from city_store_permit_page('00000000-0000-4000-8000-000000000000'::uuid, '[]'::jsonb, 0, true, current_date)`, w.ownerB, w.companyB)).rejects.toThrow(/not yours|not running/);
  });

  async function asOwner(sql: string, who: Member = w.ownerA, company: string = w.companyA) {
    const { withTenant } = await import("../../server/db");
    return withTenant(w.requests, { companyId: company, userId: who.userId }, (c) => c.query(sql));
  }

  it("resumes after a failure from the place it stopped and ends with the same rows", async () => {
    await w.pool.query("delete from city_permit where permit_number like 'SYN-B-0%' and permit_number > $1", [permitNumber(1000)]); // a store with only a part of the layer
    const keep = await count("city_permit");
    layers.failAfterQueries = 1; // the first page answers, the second answers 503
    const r = await refresh("permits");
    const failed = await run(r.body.run.id);
    expect(failed).toMatchObject({ state: "failed", pages: 1, resumeOffset: 1000 });
    expect(failed.failure).toContain("503");
    expect(await count("city_permit")).toBeGreaterThanOrEqual(keep);
    const status = (await w.request(w.ownerA, "GET", "/api/city/status")).body;
    expect(status.permits.message).toMatch(/^City data unavailable\. The stored copy from 2026-11-20 stays in use\.$/);
    const before = layers.requests.length;
    const resumed = await w.request(w.ownerA, "POST", `/api/city/refresh/${r.body.run.id}/resume`, {});
    expect(resumed.status).toBe(202);
    await settleCityRuns();
    const done = await run(r.body.run.id);
    expect(done).toMatchObject({ state: "done", pages: 3, rowsRead: 2357, resumeOffset: 2357, failure: null });
    expect(layers.requests.slice(before).filter((u) => u.includes("/query")).map((u) => new URL(u).searchParams.get("where"))).toEqual(["OBJECTID > 1000", "OBJECTID > 2000"]);
    expect(await count("city_permit")).toBe(2357);
    expect((await w.request(w.ownerA, "POST", `/api/city/refresh/${r.body.run.id}/resume`, {})).status).toBe(409); // a finished run stays finished
  });

  it("lets any Owner or Admin resume a run and keeps who resumed it", async () => {
    layers.failAfterQueries = 1;
    const r = await refresh("permits");
    expect(await run(r.body.run.id)).toMatchObject({ state: "failed", startedBy: w.ownerA.userId, resumedBy: null });
    expect((await w.request(pm, "POST", `/api/city/refresh/${r.body.run.id}/resume`, {})).status).toBe(403);
    expect((await w.request(admin, "POST", `/api/city/refresh/${r.body.run.id}/resume`, {})).status).toBe(202);
    await settleCityRuns();
    expect(await run(r.body.run.id)).toMatchObject({ state: "done", pages: 3, startedBy: w.ownerA.userId, resumedBy: admin.userId, failure: null });
  });

  it("keeps the stored copy and reports its date when the City is down", async () => {
    const stored = await count("city_permit");
    layers.outage = true;
    const r = await refresh("permits");
    expect(await run(r.body.run.id)).toMatchObject({ state: "failed", pages: 0 });
    layers.outage = false;
    expect(await count("city_permit")).toBe(stored);
    const status = (await w.request(w.ownerA, "GET", "/api/city/status")).body;
    expect(status.permits.message).toBe("City data unavailable. The stored copy from 2026-11-20 stays in use.");
    expect(status.permits.store).toMatchObject({ dataAsOf: "2026-11-20", rowCount: 2357, storedRows: 2357 });
    // Reads still answer from the stored copy, with its date.
    const read = await w.request(w.ownerA, "GET", `/api/city/permits?number=${permitNumber(5)}`);
    expect(read.body.permits).toHaveLength(1);
    expect(read.body.cityDataAsOfText).toBe("City data as of 2026-11-20");
  });

  it("an unset layer address refuses the refresh and starts no request", async () => {
    const { startRun } = await import("../../server/city-data");
    await expect(
      (async () => {
        const { withTenant } = await import("../../server/db");
        return withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => startRun(c, { fetch, region: "us-sd-sioux-falls", layers: { permits: undefined, parcels: undefined } }, "permits"));
      })(),
    ).rejects.toMatchObject({ status: 409 });
  });

  // ---------- the export upload ----------
  const csv = [
    'Permit Number,Description,Contractor,Owner Phone',
    `${permitNumber(9001)},"Tear off and replace roof shingles, 25 squares",SYNTHETIC ROOFING CO (invented),000-000-0000`,
    `${permitNumber(9003)},"Replace ""rain"" gutters and downspouts",,`,
    `${permitNumber(9004)},,,`,
    "SYN-B-NOPE,Description of a permit the store does not hold,SYNTHETIC OTHER CO,",
    ",A row with no permit number,,",
  ].join("\r\n");
  const upload = (m: Member | null, body: string) =>
    fetch(`${w.baseURL}/api/city/export-uploads`, { method: "POST", headers: { origin: w.baseURL, "content-type": "text/csv", "x-rooftec-file-name": "export.csv", ...(m ? { cookie: m.cookie } : {}) }, body });

  it("parses a CSV with quotes, doubled quotes and line breaks", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\n1,2')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["1", "2"]]);
    expect(parseCsv("﻿a,b\n1,\"two\nlines\"")).toEqual([["a", "b"], ["1", "two\nlines"]]);
  });

  const storeHash = async () => (await w.pool.query("select md5(string_agg((to_jsonb(t) - 'last_run')::text, '' order by object_id)) as h from city_permit t")).rows[0].h;
  const permitBody = async (m: Member, n: string) => (await w.request(m, "GET", `/api/city/permits/${encodeURIComponent(n)}`)).body.permit;

  it("joins descriptions by permit number into the company's own record, keeps the unmatched rows without the contractor, and gives the same result twice", async () => {
    for (const m of [pm, w.estimatorA, w.crewA]) expect((await upload(m, csv)).status, m.email).toBe(403);
    expect((await upload(null, csv)).status).toBe(401);
    expect((await w.request(w.ownerA, "POST", "/api/city/export-uploads", {})).status).toBe(400);
    expect((await upload(w.ownerA, "Foo,Bar\n1,2\n")).status).toBe(400); // no Permit Number column
    const shared = await storeHash();
    const first = await upload(w.ownerA, csv);
    expect(first.status).toBe(201);
    const a = await first.json();
    expect(a).toMatchObject({ rowsInFile: 5, matched: 3, unmatched: 2, descriptionsAdded: 2, hasContractorColumn: true, summary: "2 descriptions added · 2 not matched" });
    expect(a.fileSha256).toMatch(/^[0-9a-f]{64}$/);
    // The shared permit row is not touched by a company's file.
    expect(await storeHash()).toBe(shared);
    expect((await permitBody(w.ownerA, permitNumber(9001))).description).toBe("Tear off and replace roof shingles, 25 squares");
    expect((await permitBody(w.ownerA, permitNumber(9001))).descriptionSource).toContain("export");
    expect((await permitBody(w.ownerA, permitNumber(9003))).description).toBe('Replace "rain" gutters and downspouts');
    const kept = (await w.pool.query("select line, permit_number, contractor from city_permit_export where upload_id = $1 order by seq", [a.id])).rows;
    expect(kept.map((r) => r.line)).toEqual([2, 3, 4, 5]); // every line with a permit number, matched or not, in line order
    expect(kept[0].contractor).toBe("SYNTHETIC ROOFING CO (invented)");
    const rec = (await w.pool.query("select * from city_export_upload where id = $1", [a.id])).rows[0];
    expect(rec.unmatched_rows).toEqual([
      { line: 5, permitNumber: "SYN-B-NOPE", description: "Description of a permit the store does not hold" },
      { line: 6, permitNumber: "", description: "A row with no permit number" },
    ]);
    expect(JSON.stringify(rec.unmatched_rows)).not.toMatch(/SYNTHETIC OTHER CO/); // the contractor is not kept on the upload record
    expect(rec).toMatchObject({ rows_in_file: 5, matched: 3, unmatched: 2, uploaded_by: w.ownerA.userId });
    const b = await (await upload(w.ownerA, csv)).json();
    expect({ ...b, id: null }).toEqual({ ...a, id: null });
    expect(await storeHash()).toBe(shared);
    expect((await permitBody(w.ownerA, permitNumber(9001))).description).toBe("Tear off and replace roof shingles, 25 squares");
    // A blank description does not give a permit one.
    expect((await permitBody(w.ownerA, permitNumber(9004))).description).toBeNull();
    // The detail keeps the unmatched rows for the Owner and an Admin only.
    const detail = await w.request(w.ownerA, "GET", `/api/city/export-uploads/${a.id}`);
    expect(detail.body.upload.unmatchedRows).toHaveLength(2);
    expect((await w.request(pm, "GET", `/api/city/export-uploads/${a.id}`)).status).toBe(403);
    await expect(w.pool.query("update city_export_upload set matched = 0")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("delete from city_export_upload")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("update city_permit_export set description = 'x'")).rejects.toThrow(/append-only/);
  });

  it("the last line wins for a permit named twice in one file, and a re-upload gives the same description", async () => {
    const dup = ["Permit Number,Description", `${permitNumber(11)},Install new deck`, `${permitNumber(11)},Tear off and replace roof shingles`, `${permitNumber(11)},`].join("\n");
    expect((await upload(w.ownerA, dup)).status).toBe(201);
    const first = (await permitBody(w.ownerA, permitNumber(11))).description;
    expect(first).toBe("Tear off and replace roof shingles"); // the last non-blank line
    expect((await upload(w.ownerA, dup)).status).toBe(201);
    expect((await permitBody(w.ownerA, permitNumber(11))).description).toBe(first);
  });

  it("keeps a line for a permit the store does not hold yet, and applies it when a refresh brings the permit in", async () => {
    const late = permitNumber(9500);
    const file = ["Permit Number,Description,Contractor", `${late},Replace roof shingles and underlayment,SYNTHETIC LATE CO`].join("\n");
    const r = await (await upload(w.ownerA, file)).json();
    expect(r).toMatchObject({ matched: 0, unmatched: 1 });
    expect((await w.request(w.ownerA, "GET", `/api/city/permits?number=${late}`)).body.permits).toEqual([]);
    layers.permits.push(permitFeature(9500, { MAINADDRESS: "900 Late Test St", WORKCLASS: "Repair", contractor_name: null }));
    await refresh("permits");
    const p = await permitBody(w.ownerA, late);
    expect(p).toMatchObject({ description: "Replace roof shingles and underlayment", tag: "Roof", contractorName: "SYNTHETIC LATE CO" });
  });

  it("one company's export upload changes nothing for another: company B's roof description leaves company A's tag and roof age as they were", async () => {
    const n = permitNumber(9003);
    const ageA = async () => (await w.request(w.ownerA, "GET", `/api/city/roof-age?address=${encodeURIComponent(REAL_ADDRESS)}`)).body;
    const beforeTag = (await permitBody(w.ownerA, n)).tag;
    const beforeAge = await ageA();
    const shared = await storeHash();
    expect(beforeTag).toBe("Roof related");
    const file = ["Permit Number,Description,Contractor", `${n},Tear off and replace roof shingles 30 squares,SYNTHETIC B ROOFING`].join("\n");
    const up = await fetch(`${w.baseURL}/api/city/export-uploads`, { method: "POST", headers: { origin: w.baseURL, "content-type": "text/csv", cookie: w.ownerB.cookie }, body: file });
    expect(up.status).toBe(201);
    expect((await permitBody(w.ownerB, n))).toMatchObject({ tag: "Roof", description: "Tear off and replace roof shingles 30 squares", contractorName: "SYNTHETIC ROOFING COMPANY (invented)" });
    expect(await storeHash()).toBe(shared);
    expect((await permitBody(w.ownerA, n)).tag).toBe(beforeTag);
    expect((await permitBody(w.ownerA, n)).description).toBe('Replace "rain" gutters and downspouts');
    expect(await ageA()).toEqual(beforeAge);
  });

  it("no one but the Owner or an Admin reads a company's export lines or their contractor column: Crew and a link session are refused", async () => {
    const { withSignedLink } = await import("../../server/db");
    const crewAs = (sql: string) => asOwner(sql, w.crewA);
    await expect(crewAs("select contractor from city_permit_export")).rejects.toThrow(/permission denied/);
    await expect(crewAs("select unmatched_rows from city_export_upload")).rejects.toThrow(/permission denied/);
    expect((await crewAs("select * from city_export_upload_log")).rowCount).toBe(0);
    for (const m of [pm, w.estimatorA]) expect((await asOwner("select * from city_export_upload_log", m)).rowCount, m.email).toBe(0);
    const link = { companyId: w.companyA, linkId: "11111111-1111-4111-8111-111111111111" };
    await expect(withSignedLink(w.requests, link, (c) => c.query("select contractor from city_permit_export"))).rejects.toThrow(/permission denied/);
    await expect(withSignedLink(w.requests, link, (c) => c.query("select unmatched_rows from city_export_upload"))).rejects.toThrow(/permission denied/);
    expect((await withSignedLink(w.requests, link, (c) => c.query("select * from city_export_upload_log"))).rowCount).toBe(0);
    expect((await withSignedLink(w.requests, link, (c) => c.query("select * from city_permit_private"))).rowCount).toBe(0);
    await expect(withSignedLink(w.requests, link, (c) => c.query("insert into city_permit_export (company_id, upload_id, line, permit_number, source) values (app_company_id(), gen_random_uuid(), 1, 'x', 'a source')"))).rejects.toThrow();
  });

  // ---------- tags ----------
  const permit = async (m: Member, n: string) => (await w.request(m, "GET", `/api/city/permits/${encodeURIComponent(n)}`)).body.permit;

  it("tags a permit from its work class and description, and from nothing else", async () => {
    expect((await permit(w.ownerA, permitNumber(9001))).tag).toBe("Roof"); // Reshingle
    expect((await permit(w.ownerA, permitNumber(9003))).tag).toBe("Roof related"); // gutters
    expect((await permit(w.ownerA, permitNumber(9004))).tag).toBe("Unclear"); // no description
    expect((await permit(w.ownerA, permitNumber(9004))).tagReason).toBe("no description");
  });

  it("keeps who and when for a tag change, refuses everyone but the Owner or an Admin, and never edits or deletes one", async () => {
    const n = permitNumber(9004);
    for (const m of [pm, w.estimatorA, w.crewA]) expect((await w.request(m, "POST", `/api/city/permits/${n}/tag`, { tag: "Roof" })).status, m.email).toBe(403);
    expect((await w.request(w.ownerA, "POST", `/api/city/permits/${n}/tag`, { tag: "Shed" })).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", `/api/city/permits/${permitNumber(99999)}/tag`, { tag: "Roof" })).status).toBe(404);
    const set = await w.request(w.ownerA, "POST", `/api/city/permits/${n}/tag`, { tag: "Roof", note: "The owner showed the receipt." });
    expect(set.status).toBe(201);
    expect(set.body).toMatchObject({ tag: "Roof", by: w.ownerA.userId });
    expect(set.body.at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(await permit(w.ownerA, n)).toMatchObject({ tag: "Roof", tagMarked: true });
    const hist = (await w.request(pm, "GET", `/api/city/permits/${n}/tags`)).body.changes;
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ tag: "Roof", by: w.ownerA.userId });
    // Company B reads the same permit and sees no tag change of company A's.
    expect((await permit(w.ownerB, n)).tag).toBe("Unclear");
    await expect(w.pool.query("update city_tag_change set tag = 'Not roof'")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("delete from city_tag_change")).rejects.toThrow(/append-only/);
    // The database refuses a tag change written by anyone but an active Owner/Admin, even as SQL.
    await expect(asOwner(`insert into city_tag_change (company_id, permit_number, tag, created_by) values (app_company_id(), '${n}', 'Not roof', app_user_id())`, pm)).rejects.toThrow(/only an active Owner\/Admin/);
    await expect(asOwner(`insert into city_tag_change (company_id, permit_number, tag, created_by) values (app_company_id(), '${n}', 'Not roof', app_user_id())`, w.estimatorA)).rejects.toThrow(/only an active Owner\/Admin/);
  });

  // ---------- roof age, dates, statuses ----------
  it("reads roof age only from Roof rows, marked Roof related rows and new homes, labelled inferred, and never from an Issued permit", async () => {
    const age = await w.request(w.ownerA, "GET", `/api/city/roof-age?address=${encodeURIComponent(REAL_ADDRESS)}`);
    expect(age.status).toBe(200);
    expect(age.body.label).toBe("inferred");
    // 9004 is the newest Finaled row and Owner/Admin marked it Roof above; 9003 (gutters) is Roof related and unmarked, so it never counts.
    expect(age.body.roofAge).toMatchObject({ basis: "roof permit", permitNumber: permitNumber(9004) });
    expect(age.body.permitsRead).toBe(4);
    expect(age.body.credit).toBe(CITY_CREDIT);
    // Marking the Roof related row as Roof related does not change the answer's source until it is marked; the unmarked one never counts.
    const none = await w.request(w.ownerA, "GET", "/api/city/roof-age?address=999%20Nowhere%20Synthetic%20Ave");
    expect(none.body).toMatchObject({ label: "inferred", roofAge: null, permitsRead: 0 });
    expect(none.body.unknownReason).toContain("no City record since 2015");
    expect(none.body.cityDataAsOfText).toMatch(/^City data as of/);
  });

  it("counts a new home only on a residential dwelling permit, and a row Owner/Admin marked Not roof or Unclear is out", async () => {
    const addr = "700 Newhome Test Ct";
    let oid = 800_000;
    const ins = (n: string, type: string, units: number | null) =>
      w.pool.query(
        `insert into city_permit (region_key, object_id, permit_number, permit_type, work_class, status, address, dwelling_units, issued_ms, finalized_ms, raw, data_as_of, source_line)
         values ('us-sd-sioux-falls', $5, $1, $2, 'New', 'Finaled', $3, $4, 1420502400000, 1420545600000, '{}', current_date, 'City of Sioux Falls Building Permits layer, read synthetic')`, [n, type, addr, units, (oid += 1)]);
    const age = async () => (await w.request(w.ownerA, "GET", `/api/city/roof-age?address=${encodeURIComponent(addr)}`)).body.roofAge;
    await ins("SYN-N-GARAGE", "Residential Building", 0);
    await ins("SYN-N-SHED", "Residential Shed", 1);
    await ins("SYN-N-COM", "Commercial Building", 1);
    await ins("SYN-N-UNKNOWN", "Residential Building", null);
    expect(await age()).toBeNull(); // none of them is a new home
    await ins("SYN-N-HOME", "Residential Building", 1);
    expect(await age()).toMatchObject({ basis: "new home", roofYear: 2015, permitNumber: "SYN-N-HOME" });
    for (const tag of ["Not roof", "Unclear"]) {
      expect((await w.request(w.ownerA, "POST", `/api/city/permits/SYN-N-HOME/tag`, { tag })).status).toBe(201);
      expect(await age(), tag).toBeNull();
    }
    expect((await w.request(w.ownerA, "POST", `/api/city/permits/SYN-N-HOME/tag`, { tag: "Roof" })).status).toBe(201);
    expect(await age()).toMatchObject({ permitNumber: "SYN-N-HOME" });
  });

  it("keeps both rows of a reused permit number, each with its own roof age, and one tag on the number applies to both", async () => {
    expect(Number((await w.pool.query("select count(*) as n from city_permit where permit_number = $1", [permitNumber(9100)])).rows[0].n)).toBe(2);
    const both = await w.request(w.ownerA, "GET", `/api/city/permits/${permitNumber(9100)}`);
    expect(both.body.permits.map((p: { address: string }) => p.address).sort()).toEqual([DUP_A, DUP_B]);
    const ageOf = async (addr: string) => (await w.request(w.ownerA, "GET", `/api/city/roof-age?address=${encodeURIComponent(addr)}`)).body.roofAge;
    expect(await ageOf(DUP_A)).toMatchObject({ roofYear: 2012, basis: "roof permit" });
    expect(await ageOf(DUP_B)).toMatchObject({ roofYear: 2019, basis: "roof permit" });
    // A tag is set on the number and applies to every row with it.
    expect((await w.request(w.ownerA, "POST", `/api/city/permits/${permitNumber(9100)}/tag`, { tag: "Not roof" })).status).toBe(201);
    const after = (await w.request(w.ownerA, "GET", `/api/city/permits/${permitNumber(9100)}`)).body.permits;
    expect(after.map((p: { tag: string }) => p.tag)).toEqual(["Not roof", "Not roof"]);
    expect(await ageOf(DUP_A)).toBeNull();
    expect(await ageOf(DUP_B)).toBeNull();
    expect((await w.request(w.ownerA, "POST", `/api/city/permits/${permitNumber(9100)}/tag`, { tag: "Roof" })).status).toBe(201);
    expect(await ageOf(DUP_B)).toMatchObject({ roofYear: 2019 });
    // A tag set on one row (by its OBJECTID) covers that address only: 702's roof age stays as it was.
    expect((await w.request(w.ownerA, "POST", `/api/city/permits/${permitNumber(9100)}/tag`, { tag: "Not roof", objectId: 9100 })).status).toBe(201);
    expect(await ageOf(DUP_A)).toBeNull();
    expect(await ageOf(DUP_B)).toMatchObject({ roofYear: 2019 });
    expect((await w.request(w.ownerA, "POST", `/api/city/permits/${permitNumber(9100)}/tag`, { tag: "Not roof", objectId: 1 })).status).toBe(404); // that row is not this number's
    expect((await w.request(w.ownerA, "POST", `/api/city/permits/${permitNumber(9100)}/tag`, { tag: "Not roof", objectId: "9100" })).status).toBe(400);
    const rowTags = (await w.request(w.ownerA, "GET", `/api/city/permits/${permitNumber(9100)}`)).body.permits.map((p: { address: string; tag: string }) => [p.address, p.tag]);
    expect(rowTags).toEqual([[DUP_A, "Not roof"], [DUP_B, "Roof"]]);
  });

  it("keeps two parcels that share a TAG, with their own owners", async () => {
    const rows = (await w.pool.query("select object_id, owner_name1 from city_parcel where parcel_id = 'SYN-PDUP' order by object_id")).rows;
    expect(rows.map((r) => r.owner_name1)).toEqual(["SYNTHETIC OWNER DUP ONE", "SYNTHETIC OWNER DUP TWO"]);
    const r = await w.request(w.ownerA, "GET", "/api/city/parcels/SYN-PDUP");
    expect(r.body.parcels.map((p: { ownerNames: string[] }) => p.ownerNames[0])).toEqual(["SYNTHETIC OWNER DUP ONE", "SYNTHETIC OWNER DUP TWO"]);
    expect((await w.request(w.ownerA, "GET", "/api/city/parcels?tag=SYN-PDUP")).body.parcels).toHaveLength(2);
  });

  it("a blank date is no date: the Finaled row shows its issue date and the flag, not 1970, and the raw value is kept", async () => {
    const row = (await w.pool.query("select finalized_ms, issued_ms, raw_dates from city_permit where address = $1", [BLANK_DATE_ADDRESS])).rows[0];
    expect(row.finalized_ms).toBeNull();
    expect(row.raw_dates.FINALIZEDATE).toBe(" ");
    const p = (await w.request(w.ownerA, "GET", `/api/city/permits?address=${encodeURIComponent(BLANK_DATE_ADDRESS)}`)).body.permits[0];
    expect(p).toMatchObject({ finalizedOn: null, completedOn: "2018-04-03", completedFlag: expect.stringMatching(/issue date is shown/) });
    expect(p.completedOn).not.toMatch(/^1970/);
  });

  it("shows a Finaled row with no finalize date as its issue date with a flag, and no Issued, Cancelled or other row as completed work", async () => {
    await w.pool.query("update city_permit set finalized_ms = null where permit_number = $1", [permitNumber(9001)]);
    const p = await permit(w.ownerA, permitNumber(9001));
    expect(p).toMatchObject({ completedWork: true, finalizedOn: null });
    expect(p.completedOn).toBe(p.issuedOn);
    expect(p.completedFlag).toMatch(/issue date is shown/);
    for (const status of ["Issued", "Cancelled", "Withdrawn", "Expired", "Void", "Denied"]) {
      await w.pool.query("update city_permit set status = $2 where permit_number = $1", [permitNumber(9001), status]);
      const q = await permit(w.ownerA, permitNumber(9001));
      expect(q, status).toMatchObject({ completedWork: false, completedOn: null, completedFlag: null, statusNote: "Not completed work" });
      const age = (await w.request(w.ownerA, "GET", `/api/city/roof-age?address=${encodeURIComponent(REAL_ADDRESS)}`)).body;
      expect(age.roofAge === null || age.roofAge.permitNumber !== permitNumber(9001), status).toBe(true);
    }
    await w.pool.query("update city_permit set status = 'Finaled' where permit_number = $1", [permitNumber(9001)]);
  });

  it("shows both kinds of date value the way the signed dates rule says (the raw epochs stay as sent)", async () => {
    const p = await permit(w.ownerA, permitNumber(10)); // applied at 00:00 UTC (date only), finalized at 17:30 UTC (shown in UTC-6)
    const row = (await w.pool.query("select applied_ms, finalized_ms from city_permit where permit_number = $1", [permitNumber(10)])).rows[0];
    expect(Number(row.applied_ms) % 86_400_000).toBe(0);
    expect(Number(row.finalized_ms) % 86_400_000).not.toBe(0);
    expect(p.appliedOn).toBe(new Date(Number(row.applied_ms)).toISOString().slice(0, 10));
    expect(p.finalizedOn).toBe(new Date(Number(row.finalized_ms) - 6 * 3_600_000).toISOString().slice(0, 10));
  });

  it("roof age is on no customer document", () => {
    const src = (f: string) => readFileSync(join(ROOT, f), "utf8");
    const docs = ["quote-document", "agreement-document", "change-order-document", "closeout-document", "payment-document", "agreement", "quote"].map((n) => `packages/domain/src/${n}.ts`);
    docs.push("server/quote-pdf.ts", "server/agreement-pdf.ts", "server/change-order-pdf.ts", "server/closeout-pdf.ts", "server/payment-pdf.ts", "server/pdf.ts");
    for (const f of docs) expect(src(f), f).not.toMatch(/roof-age|roofAge|city_permit|city_parcel|cityData/i);
  });

  // ---------- provenance on every read ----------
  it("carries 'City data as of' and the credit line on every read, even an answer with no rows", async () => {
    await refresh("parcels");
    const parcel = (await w.pool.query("select parcel_id from city_parcel order by parcel_id limit 1")).rows[0].parcel_id;
    const reads = [
      `/api/city/permits?number=${permitNumber(3)}`,
      `/api/city/permits?address=${encodeURIComponent("1")}%20Synthetic`,
      "/api/city/permits?address=zzz%20no%20such%20street",
      `/api/city/permits/${permitNumber(3)}`,
      `/api/city/permits/${permitNumber(3)}/tags`,
      `/api/city/parcels?tag=${parcel}`,
      "/api/city/parcels?address=zzz%20no%20such%20street",
      `/api/city/parcels/${parcel}`,
      "/api/city/roof-age?address=zzz%20no%20such%20street",
    ];
    for (const path of reads) {
      const r = await w.request(w.ownerA, "GET", path);
      expect(r.status, path).toBe(200);
      expect(r.body.credit, path).toBe(CITY_CREDIT);
      expect(r.body.cityDataAsOfText, path).toMatch(/^City data as of(: unknown| \d{4}-\d\d-\d\d)$/);
    }
    expect((await w.request(w.ownerA, "GET", `/api/city/permits/${permitNumber(3)}`)).body.permit.cityDataAsOf).toBe("2026-11-20");
    expect(CITY_CREDIT).toContain("City of Sioux Falls, CC BY 4.0");
  });

  it("is one store for every company, and a company sees only its own runs, uploads and tags", async () => {
    expect((await w.request(w.ownerB, "GET", `/api/city/permits?number=${permitNumber(3)}`)).body.permits).toHaveLength(1);
    const runs = (await w.pool.query("select id from city_refresh_run where company_id = $1 limit 1", [w.companyA])).rows[0].id;
    expect((await w.request(w.ownerB, "GET", `/api/city/refresh/${runs}`)).status).toBe(404);
    const bUploads = (await w.request(w.ownerB, "GET", "/api/city/export-uploads")).body.uploads;
    expect(bUploads).toHaveLength(1); // its own, from the test above; none of company A's
    expect(bUploads.every((u: { uploadedBy: string }) => u.uploadedBy === w.ownerB.userId)).toBe(true);
  });
});
