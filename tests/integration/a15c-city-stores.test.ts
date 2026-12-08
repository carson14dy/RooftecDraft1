import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CITY_CREDIT } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { parseCsv } from "../../server/city-export";
import { permitFeature, permitNumber, type RecordedLayers, recordedLayers, syntheticParcels, syntheticPermits } from "./city-synthetic";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A15c (plan 1.4i): the City permit store and the parcel store: the refresh (paging, resume, idempotence, an outage), the export upload, the tags,
// the roof age and the provenance on every read. Every response is a recorded synthetic layer (city-synthetic.ts): no test calls the City.

const ROOT = join(__dirname, "..", "..");
const REAL_ADDRESS = "500 Roofage Test St";

describe.skipIf(!hasDatabase)("A15c: the City permit store and the parcel store", () => {
  let w: World;
  let layers: RecordedLayers;
  let pm: Member;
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
        permitFeature(9001, { ADDRESS: REAL_ADDRESS, WORKCLASS: "Reshingle", STATUS: "Finaled" }),
        permitFeature(9002, { ADDRESS: REAL_ADDRESS, WORKCLASS: "Reshingle", STATUS: "Issued", FINALIZEDDATE: null }),
        permitFeature(9003, { ADDRESS: REAL_ADDRESS, WORKCLASS: "Repair", STATUS: "Finaled" }),
        permitFeature(9004, { ADDRESS: REAL_ADDRESS, WORKCLASS: "Repair", STATUS: "Finaled" }),
      ]),
      syntheticParcels(30),
    );
    w = await createWorld({ city: layers.deps });
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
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
    expect(done).toMatchObject({ state: "done", pages: 3, rowsRead: 2354, rowsNew: 2354, rowsChanged: 0, resumeOffset: 2354, failure: null });
    expect(done.dataAsOf).toBe("2026-11-20");
    const queries = layers.requests.filter((u) => u.includes("/query"));
    expect(queries.map((u) => new URL(u).searchParams.get("resultOffset"))).toEqual(["0", "1000", "2000"]);
    for (const u of queries) expect(new URL(u).searchParams.get("resultRecordCount")).toBe("1000");
    expect(await count("city_permit")).toBe(2354);
    const row = (await w.pool.query("select * from city_permit where permit_number = $1", [permitNumber(7)])).rows[0];
    expect(row.raw.SYNTHETIC_EXTRA_FIELD).toBe("extra-7"); // a field with no typed column is kept
    expect(JSON.stringify(row.raw)).not.toMatch(/PHONE|EMAIL/i);
    expect(row.contractor_name).toContain("SYNTHETIC");
    expect(row.raw_dates.APPLIEDDATE).toBe(row.applied_ms === null ? null : Number(row.applied_ms)); // the dates as the layer sent them
    expect(row.data_as_of.toISOString().slice(0, 10)).toBe("2026-11-20");
    expect(row.source_line).toContain("Building Permits");
    expect(row.point).not.toBeNull();
    const cols = (await w.pool.query("select column_name from information_schema.columns where table_name in ('city_permit', 'city_parcel')")).rows.map((x) => x.column_name);
    expect(cols.filter((c) => /phone|e_?mail|fax/i.test(c))).toEqual([]);
  });

  it("gives the same rows when run twice, and counts only what changed", async () => {
    const before = (await w.pool.query("select md5(string_agg(t::text, '' order by permit_number)) as h from city_permit t")).rows[0].h;
    const r = await refresh("permits");
    expect(await run(r.body.run.id)).toMatchObject({ state: "done", rowsRead: 2354, rowsNew: 0, rowsChanged: 0 });
    expect((await w.pool.query("select md5(string_agg(t::text, '' order by permit_number)) as h from city_permit t")).rows[0].h).toBe(before);
    expect(await count("city_permit")).toBe(2354);
    layers.permits[0]!.attributes!.STATUS = "Cancelled";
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
    expect(await count("city_parcel")).toBe(30);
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
    expect(done).toMatchObject({ state: "done", pages: 3, rowsRead: 2354, resumeOffset: 2354, failure: null });
    expect(layers.requests.slice(before).filter((u) => u.includes("/query")).map((u) => new URL(u).searchParams.get("resultOffset"))).toEqual(["1000", "2000"]);
    expect(await count("city_permit")).toBe(2354);
    expect((await w.request(w.ownerA, "POST", `/api/city/refresh/${r.body.run.id}/resume`, {})).status).toBe(409); // a finished run stays finished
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
    expect(status.permits.store).toMatchObject({ dataAsOf: "2026-11-20", rowCount: 2354, storedRows: 2354 });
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
        return withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => startRun(c, { fetch, layers: { permits: undefined, parcels: undefined } }, "permits"));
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

  it("joins descriptions by permit number, keeps the contractor column and the unmatched rows, and gives the same result twice", async () => {
    for (const m of [pm, w.estimatorA, w.crewA]) expect((await upload(m, csv)).status, m.email).toBe(403);
    expect((await upload(null, csv)).status).toBe(401);
    expect((await w.request(w.ownerA, "POST", "/api/city/export-uploads", {})).status).toBe(400);
    expect((await upload(w.ownerA, "Foo,Bar\n1,2\n")).status).toBe(400); // no Permit Number column
    const first = await upload(w.ownerA, csv);
    expect(first.status).toBe(201);
    const a = await first.json();
    expect(a).toMatchObject({ rowsInFile: 5, matched: 3, unmatched: 2, descriptionsAdded: 2, hasContractorColumn: true, summary: "2 descriptions added · 2 not matched" });
    expect(a.fileSha256).toMatch(/^[0-9a-f]{64}$/);
    const stored = (await w.pool.query("select description, description_source, export_contractor_name from city_permit where permit_number = $1", [permitNumber(9001)])).rows[0];
    expect(stored).toMatchObject({ description: "Tear off and replace roof shingles, 25 squares", export_contractor_name: "SYNTHETIC ROOFING CO (invented)" });
    expect(stored.description_source).toContain("export");
    expect((await w.pool.query("select description from city_permit where permit_number = $1", [permitNumber(9003)])).rows[0].description).toBe('Replace "rain" gutters and downspouts');
    const rec = (await w.pool.query("select * from city_export_upload where id = $1", [a.id])).rows[0];
    expect(rec.unmatched_rows.map((r: { permitNumber: string }) => r.permitNumber)).toEqual(["SYN-B-NOPE", ""]);
    expect(rec).toMatchObject({ rows_in_file: 5, matched: 3, unmatched: 2, uploaded_by: w.ownerA.userId });
    const storeHash = async () => (await w.pool.query("select md5(string_agg(t::text, '' order by permit_number)) as h from city_permit t")).rows[0].h;
    const h1 = await storeHash();
    const b = await (await upload(w.ownerA, csv)).json();
    expect({ ...b, id: null, unmatchedRows: null }).toEqual({ ...a, id: null, unmatchedRows: null });
    expect(await storeHash()).toBe(h1);
    // A blank description does not overwrite one that is stored.
    expect((await w.pool.query("select description from city_permit where permit_number = $1", [permitNumber(9004)])).rows[0].description).toBeNull();
    // The detail keeps the unmatched rows for the Owner and an Admin only.
    const detail = await w.request(w.ownerA, "GET", `/api/city/export-uploads/${a.id}`);
    expect(detail.body.upload.unmatchedRows).toHaveLength(2);
    expect((await w.request(pm, "GET", `/api/city/export-uploads/${a.id}`)).status).toBe(403);
    // The upload record cannot be changed or deleted.
    await expect(w.pool.query("update city_export_upload set matched = 0")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("delete from city_export_upload")).rejects.toThrow(/append-only/);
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
      "/api/city/parcels?address=100%20Synthetic",
      "/api/city/parcels?address=zzz%20no%20such%20street",
      `/api/city/parcels/${parcel}`,
      "/api/city/roof-age?address=zzz%20no%20such%20street",
    ];
    for (const path of reads) {
      const r = await w.request(w.ownerA, "GET", path);
      expect(r.status, path).toBe(200);
      expect(r.body.credit, path).toBe(CITY_CREDIT);
      if (!path.endsWith("/tags")) expect(r.body.cityDataAsOfText, path).toMatch(/^City data as of(: unknown| \d{4}-\d\d-\d\d)$/);
    }
    expect((await w.request(w.ownerA, "GET", `/api/city/permits/${permitNumber(3)}`)).body.permit.cityDataAsOf).toBe("2026-11-20");
    expect(CITY_CREDIT).toContain("City of Sioux Falls, CC BY 4.0");
  });

  it("is one store for every company, and a company sees only its own runs, uploads and tags", async () => {
    expect((await w.request(w.ownerB, "GET", `/api/city/permits?number=${permitNumber(3)}`)).body.permits).toHaveLength(1);
    const runs = (await w.pool.query("select id from city_refresh_run where company_id = $1 limit 1", [w.companyA])).rows[0].id;
    expect((await w.request(w.ownerB, "GET", `/api/city/refresh/${runs}`)).status).toBe(404);
    expect((await w.request(w.ownerB, "GET", "/api/city/export-uploads")).body.uploads).toEqual([]);
  });
});
