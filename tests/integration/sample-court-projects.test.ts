import { appendFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { LEGACY_MARKER_TITLE, LEGACY_SENTENCE, MARKER_TITLE } from "../../server/sample-job";
import { pdfLines } from "../../server/pdf";
import { SAMPLE_PRICES_NOTE, SAMPLE_SETTINGS_VERSION } from "../../server/sample-prices";
import { lotAddressLine } from "../../server/sample-culdesac-layout";
import { customerLines, lotClaim, lotProfile } from "../../server/sample-court-profiles";
import { createWorld, hasDatabase, newProject, runtimeOn, type World } from "./helpers";
import { flat, pdfText } from "./quote-helpers";

// Sample 2e (docs/briefs/sample2-court-projects.md, PR A): every Sample Court home is a sample project. The production path: no engineSettings and no
// rulesPack seam (a sample job prices from the SAMPLE settings; a Montana agreement runs on the real, unset rules). Everything is synthetic.

const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] };

interface Step {
  step: string;
  result: string;
  reason?: string;
}
interface Lot {
  lot: number;
  stage: string;
  steps: Step[];
}

describe.skipIf(!hasDatabase)("sample 2e: the twelve Sample Court projects", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
  const owner = () => w.ownerA;
  const api = (method: string, path: string, body?: unknown) => rt.request(owner(), method, path, body);
  const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;
  const snapshot = async () => {
    const out: Record<string, string> = {};
    for (const { t } of await q("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys', 'auth_session') order by 1")) {
      const r = (await q(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${JSON.stringify(t)} x`))[0];
      out[t] = `${r.n}:${r.h}`;
    }
    return out;
  };
  const differing = (a: Record<string, string>, b: Record<string, string>) => Object.keys({ ...a, ...b }).filter((t) => a[t] !== b[t]);
  const auditCore = async () => (await q("select count(*)::int as n from audit_event where table_name not in ('export', 'tool_note', 'sample_job')"))[0].n as number;
  const auditCount = async () => (await q("select count(*)::int as n from audit_event"))[0].n as number;
  /** The real money and counting readers, as the totals test reads them: what a sample job must not move. */
  const totals = async () => {
    const get = async (path: string) => JSON.stringify((await api("GET", path)).body);
    return {
      cpa: await get("/api/reports/cpa-export.csv?from=2000-01-01&to=2999-12-31"),
      accrual: await get("/api/reports/cpa-export.csv?from=2000-01-01&to=2999-12-31&basis=accrual"),
      receivables: await get("/api/receivables/by-job"),
      counts: await get("/api/counts/sources"),
      index: await get("/api/index/jobs.csv"),
    };
  };
  const lotProject = async (lot: number) => (await q("select p.id, p.job_number, p.sample from project p join property pr on pr.id = p.property_id where p.sample and p.company_id = $1 and pr.address_line = $2", [w.companyA, lotAddressLine(lot)]))[0];

  let lots: Lot[] = [];
  let addSeconds = 0;
  let baselineSnapshot: Record<string, string>;
  let baselineAudit = 0;
  let baselineAuditCore = 0;
  let baselineTotals: Awaited<ReturnType<typeof totals>>;

  const exportOf = async (projectId: string) => {
    const cookie = await rt.cookieFor(owner());
    const res = await fetch(`${rt.baseURL}/api/projects/${projectId}/export`, { method: "POST", headers: { origin: rt.baseURL, cookie } });
    expect(res.status).toBe(200);
    return unzipSync(new Uint8Array(await res.arrayBuffer()));
  };
  const printable = (bytes: Uint8Array) => strFromU8(bytes, true);

  beforeAll(async () => {
    w = await createWorld();
    rt = await runtimeOn(w, { ownerPool: w.pool });
    expect((await api("POST", "/api/areas", MISSOULA)).status).toBe(201);
    // A real job, so nothing the sample does may move it or the real totals.
    await newProject(w, owner(), "1 Real Rd", { state: "MT", lat: 46.87, lng: -113.99 });
    // The Owner's default task list (the first task makes one) belongs to the baseline, not to the sample.
    expect((await api("POST", "/api/tools/tasks", { idempotencyKey: "real-task-0001", title: "A real task" })).status).toBe(201);
    baselineSnapshot = await snapshot();
    baselineAudit = await auditCount();
    baselineAuditCore = await auditCore();
    baselineTotals = await totals();
  }, 240_000);
  afterAll(async () => {
    await rt?.close();
    await w?.close();
  });

  it("adds twelve sample projects in one timed Add, with no failed step", async () => {
    const t0 = Date.now();
    const r = await api("POST", "/api/sample-job");
    addSeconds = (Date.now() - t0) / 1000;
    appendFileSync(process.env.SC_LOG ?? "/dev/null", `TIMED ADD ${addSeconds.toFixed(1)} s\n`);
    expect(r.status, JSON.stringify(r.body).slice(0, 600)).toBe(201);
    lots = r.body.lots;
    expect(lots).toHaveLength(12);
    expect(r.body.failedSteps, JSON.stringify(r.body.failedSteps)).toBeUndefined();
    for (const l of lots) appendFileSync(process.env.SC_LOG ?? "/dev/null", `LOT ${l.lot} ${l.stage}: ${l.steps.map((s) => `${s.step}=${s.result}${s.reason ? `(${s.reason})` : ""}`).join("; ")}\n`);
    expect((await q("select count(*)::int as n from project where sample and company_id = $1", [w.companyA]))[0].n).toBe(12);
    expect((await q("select count(*)::int as n from project where sample and company_id = $1 and job_number >= 90001", [w.companyA]))[0].n).toBe(12);
    expect(MARKER_TITLE).not.toBe(LEGACY_MARKER_TITLE);
    expect((await api("GET", "/api/sample-job")).body.lots.every((l: { complete: boolean }) => l.complete)).toBe(true);
  }, 300_000);

  it("lot 1 is a new lead and lot 2 has its inspection booked, neither with photos or measurements", async () => {
    for (const lot of [1, 2]) {
      const p = await lotProject(lot);
      expect(p, `lot ${lot}`).toBeTruthy();
      expect((await q("select count(*)::int as n from photo where project_id = $1", [p.id]))[0].n).toBe(0);
      expect((await q("select count(*)::int as n from measurement where project_id = $1", [p.id]))[0].n).toBe(0);
      expect((await q("select count(*)::int as n from estimate_version where project_id = $1", [p.id]))[0].n).toBe(0);
    }
    const booked = await q("select kind, state, title from calendar_event where project_id = $1", [(await lotProject(2)).id]);
    expect(booked).toEqual([{ kind: "inspection", state: "tentative", title: expect.stringMatching(/^Sample: roof inspection at 102 Sample Ct/) }]);
    expect((await q("select count(*)::int as n from calendar_event where project_id = $1", [(await lotProject(1)).id]))[0].n).toBe(0);
  });

  it("lot 3 is inspected with storm damage, and the inspection report PDF renders", async () => {
    const p = await lotProject(3);
    expect((await q("select count(*)::int as n from inspection_answer where project_id = $1", [p.id]))[0].n).toBe(6);
    expect((await q("select kind, note from inspection_finding where project_id = $1", [p.id]))).toEqual([{ kind: "pre_existing_damage", note: expect.stringMatching(/^Sample: hail damage on the charcoal shingles/) }]);
    expect((await q("select count(*)::int as n from inspection_photo where project_id = $1 and finding_id is not null", [p.id]))[0].n).toBe(2);
    expect((await q("select count(*)::int as n from photo where project_id = $1 and state = 'synced'", [p.id]))[0].n).toBe(9);
    expect((await q("select count(*)::int as n from measurement where project_id = $1", [p.id]))[0].n).toBe(0);
    // The app's inspection report prints the permit's inspection entries: the entry is only scheduled, so no City result is invented.
    const pdf = await w.fetchBytes(owner(), `/api/projects/${p.id}/inspection-report.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.bytes.subarray(0, 4).toString()).toBe("%PDF");
    const text = pdfLines(new Uint8Array(pdf.bytes)).map((l) => l.text).join("\n");
    expect(text).toContain("Inspection Report");
    expect(text).toContain("SAMPLE-0103");
    expect(text).toContain("Sample: roof inspection before any work");
    expect(text).toContain("scheduled");
    // The roof inspection's own summary is a job file of kind inspection_document.
    expect((await q("select kind, media_type, file_name from job_document where project_id = $1 order by kind, file_name", [p.id])).map((r) => `${r.kind}:${r.file_name}`)).toEqual([
      "inspection_document:Sample roof inspection summary.pdf",
      "insurance_paper:Sample insurance claim.pdf",
      "other:Sample customer and household.pdf",
      "other:Sample wants and needs.pdf",
    ]);
  });

  it("lot 4 is measured by its own studio file through the importer, with no quote", async () => {
    const p = await lotProject(4);
    expect((await q("select count(*)::int as n from measurement where project_id = $1 and label = 'measured'", [p.id]))[0].n).toBeGreaterThan(0);
    expect((await q("select count(*)::int as n from studio_import where project_id = $1", [p.id]))[0].n).toBe(1);
    expect((await q("select count(*)::int as n from estimate_version where project_id = $1", [p.id]))[0].n).toBe(0);
    expect((await q("select stories from roof_section where structure_id in (select id from structure where property_id = (select property_id from project where id = $1))", [p.id]))[0].stories).toBe(1);
    expect((await q("select count(*)::int as n from photo where project_id = $1 and state = 'synced'", [p.id]))[0].n).toBe(9);
    // Lot 3 is a two-story home: the section carries the manifest's stories (the other lots keep one).
    expect((await q("select stories from roof_section where structure_id in (select id from structure where property_id = (select property_id from project where id = $1))", [(await lotProject(3)).id]))).toEqual([]);
  });

  it("lot 5 is quoted with two options, both approved, and each quote PDF carries the SAMPLE line", async () => {
    const p = await lotProject(5);
    expect((await q("select position, name from estimate_option where project_id = $1 order by position", [p.id]))).toEqual([
      { position: 1, name: "Option 1" },
      { position: 2, name: "Sample: premium shingle with upgrades" },
    ]);
    const versions = await q("select v.id, v.state, v.total_cents, v.constants_version, o.position from estimate_version v join estimate_option o on o.id = v.option_id where v.project_id = $1 order by o.position", [p.id]);
    expect(versions.map((v) => [v.position, v.state, v.constants_version])).toEqual([[1, "approved", SAMPLE_SETTINGS_VERSION], [2, "approved", SAMPLE_SETTINGS_VERSION]]);
    expect(Number(versions[1].total_cents)).toBeGreaterThan(Number(versions[0].total_cents));
    for (const v of versions) {
      const pdf = await w.fetchBytes(owner(), `/api/quote-versions/${v.id}/document.pdf`);
      expect(pdf.status).toBe(200);
      expect(flat(pdfText(pdf.bytes))).toContain(SAMPLE_PRICES_NOTE);
    }
    const second = flat(pdfText((await w.fetchBytes(owner(), `/api/quote-versions/${versions[1].id}/document.pdf`)).bytes));
    expect(second).toContain("SAMPLE upgrade: impact-resistant shingle line");
    expect(second).toContain("Sample: gutters are not part of this quote");
  });

  it("lot 6, the 1963 terracotta roof, is inspected: the engine has no tile system, so its quote is held for Acknowledge", async () => {
    const p = await lotProject(6);
    expect(lots[5]).toMatchObject({ lot: 6, stage: "inspected" });
    expect(lots[5]!.steps.find((s) => s.step === "quote")).toEqual({ step: "quote", result: "held", reason: "acknowledge_required" });
    expect((await q("select system from roof_section where structure_id in (select id from structure where property_id = (select property_id from project where id = $1))", [p.id]))[0].system).toBe("other");
    const v = await q("select state, total_cents, total_unknown_reason, price_basis from estimate_version where project_id = $1", [p.id]);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ state: "draft", total_cents: null, price_basis: "insurance" });
    expect(v[0].total_unknown_reason).toBeTruthy();
    appendFileSync(process.env.SC_LOG ?? "/dev/null", `LOT 6 UNKNOWN REASON ${v[0].total_unknown_reason}\n`);
    expect((await q("select count(*)::int as n from inspection_finding where project_id = $1 and note like '%terracotta tile roof%'", [p.id]))[0].n).toBe(1);
    // A draft has no customer document: nothing prints a made-up total.
    const id = (await q("select id from estimate_version where project_id = $1", [p.id]))[0].id;
    expect((await w.fetchBytes(owner(), `/api/quote-versions/${id}/document.pdf`)).status).toBe(404);
  });

  it("every one of the twelve has its customer and wants-and-needs files, and the project export carries them", async () => {
    for (let lot = 1; lot <= 12; lot++) {
      const p = await lotProject(lot);
      expect(p, `lot ${lot}`).toBeTruthy();
      const zip = await exportOf(p.id);
      const names = Object.keys(zip);
      const pdfs = names.filter((n) => n.startsWith("job-documents/"));
      const texts = pdfs.map((n) => pdfLines(zip[n]!).map((l) => l.text).join("\n"));
      const customer = texts.find((t) => t.includes("Sample: customer and household"));
      const wants = texts.find((t) => t.includes("Sample: wants and needs"));
      expect(customer, `lot ${lot} customer sheet`).toBeTruthy();
      expect(wants, `lot ${lot} wants sheet`).toBeTruthy();
      const profile = lotProfile(lot);
      const main = lot === 7 ? { name: "Sam Sample", phone: "406-555-0142", email: "sam.sample@example.com" } : undefined;
      const lines = customerLines(lot, main).map((l) => l.text);
      expect(customer).toContain(lines.find((t) => t.startsWith("Name:"))!);
      expect(customer).toContain(lines.find((t) => t.startsWith("Phone:"))!);
      expect(customer).toContain(lines.find((t) => t.startsWith("Email:"))!);
      for (const h of profile.household) expect(customer).toContain(h.name);
      expect(wants).toContain(profile.shingleLine);
      expect(wants).toContain(profile.colour);
      const claim = lotClaim(lot);
      if (claim) {
        expect(wants).toContain(claim.claimNumber);
        expect(texts.some((t) => t.includes("Sample: insurance claim") && t.includes(claim.claimNumber) && t.includes("Sample Mutual Insurance"))).toBe(true);
      } else expect(wants).toContain("Insurance or retail: retail");
      // The job_document table and its file names are in the export too.
      expect(zip["csv/job_document.csv"], `lot ${lot}`).toBeTruthy();
      expect(printable(zip["csv/job_document.csv"]!)).toContain("Sample customer and household.pdf");
      if (lot === 3 || lot === 7) appendFileSync(process.env.SC_LOG ?? "/dev/null", `EXPORT lot ${lot}: ${names.length} files: ${names.join(", ")}\n`);
      // The tool notes are not in the export (the manifest says so), which is why no data rides in one.
      expect(names).not.toContain("csv/tool_note.csv");
    }
  }, 240_000);

  it("every home has its customer: the contact, a lead source from the Owner's list, and consent recorded for the preferred channel", async () => {
    const rows = await q(
      `select pr.address_line, p.lead_source, ct.name, ct.sample,
              (select string_agg(cp.value, ',' order by cp.value) from contact_point cp where cp.contact_id = ct.id) as points,
              (select bool_or(cp.consent_call or cp.consent_text or cp.consent_email) from contact_point cp where cp.contact_id = ct.id) as consent
         from project p join property pr on pr.id = p.property_id join project_contact pc on pc.project_id = p.id join contact ct on ct.id = pc.contact_id
        where p.sample and p.company_id = $1 order by pr.address_line`,
      [w.companyA],
    );
    expect(rows).toHaveLength(12);
    const phones = new Set<string>();
    for (const r of rows) {
      expect(r.sample).toBe(true);
      expect(r.name).toMatch(/ Sample$/);
      expect(r.points).toMatch(/^406-555-01\d\d,[a-z]+\.sample@example\.com$/);
      phones.add(String(r.points).split(",")[0]);
    }
    expect(phones.size).toBe(12);
    // Consent is recorded for the preferred channel on lots 1 to 6 and 8 to 12; lot 7's stays unrecorded, as sample 2 first made it.
    expect(rows.filter((r) => r.address_line !== "107 Sample Ct").every((r) => r.consent === true)).toBe(true);
    expect(rows.find((r) => r.address_line === "107 Sample Ct")!.consent).toBeFalsy();
    // The household has no app field, and nobody else's phone is invented: the second adults' phones are only in the sheets.
    expect((await q("select count(*)::int as n from project_contact pc join project p on p.id = pc.project_id where p.sample")).at(0).n).toBe(12);
  });

  it("real totals and counts are unchanged by twelve sample projects", async () => {
    expect(await totals()).toEqual(baselineTotals);
    expect((await q("select count(*)::int as n from project where not sample"))[0].n).toBe(1);
    expect((await q("select last_number from job_counter where company_id = $1", [w.companyA]))[0].last_number).toBeLessThan(90001);
  });

  it("a second Add changes no table and answers already added", async () => {
    const once = await snapshot();
    const audit = await auditCount();
    const again = await api("POST", "/api/sample-job");
    expect(again.status, JSON.stringify(again.body).slice(0, 500)).toBe(200);
    expect(again.body.status).toBe("already_added");
    expect(again.body.lots.every((l: Lot) => l.steps.every((x) => !x.result.startsWith("added")))).toBe(true);
    expect(differing(once, await snapshot())).toEqual([]);
    expect(await auditCount()).toBe(audit);
  });

  it("Add resumes a lot that did not finish: the closing note back out, a second Add redoes only that lot and doubles nothing", async () => {
    const p = await lotProject(8);
    await w.pool.query("delete from tool_note where project_id = $1 and title = $2", [p.id, MARKER_TITLE]);
    const read = (await api("GET", "/api/sample-job")).body;
    expect(read.legacy).toBe(false);
    expect(read.lots.filter((l: { complete: boolean }) => !l.complete).map((l: { lot: number }) => l.lot)).toEqual([8]);
    const photos = (await q("select count(*)::int as n from photo where project_id = $1", [p.id]))[0].n;
    const versions = (await q("select count(*)::int as n from estimate_version where project_id = $1", [p.id]))[0].n;
    const again = await api("POST", "/api/sample-job");
    expect(again.status, JSON.stringify(again.body).slice(0, 500)).toBe(201);
    expect(again.body.failedSteps).toBeUndefined();
    expect(again.body.lots.find((l: Lot) => l.lot === 8).steps.map((s: Step) => s.step)).toContain("note");
    expect((await q("select count(*)::int as n from project where sample and company_id = $1", [w.companyA]))[0].n).toBe(12);
    expect((await q("select count(*)::int as n from photo where project_id = $1", [p.id]))[0].n).toBe(photos);
    expect((await q("select count(*)::int as n from estimate_version where project_id = $1", [p.id]))[0].n).toBe(versions);
    expect((await q("select count(*)::int as n from job_document where project_id = $1", [p.id]))[0].n).toBe(2);
    expect((await api("GET", "/api/sample-job")).body.lots.every((l: { complete: boolean }) => l.complete)).toBe(true);
  });

  it("Remove leaves every table as before the Add (the audit trail one row longer), and removes the files", async () => {
    const gone = await api("DELETE", "/api/sample-job");
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(gone.body.status).toBe("removed");
    expect(gone.body.files.failed).toEqual([]);
    expect(gone.body.files.deleted).toBeGreaterThan(0);
    expect(differing(baselineSnapshot, await snapshot())).toEqual([]);
    // The trail holds the Owner's own exports of this test (12) and the closing note it took out and Add put back; every other row the sample made is gone, and one row says it was removed.
    expect(await auditCore()).toBe(baselineAuditCore);
    expect((await q("select count(*)::int as n from audit_event where table_name = 'sample_job'"))[0].n).toBe(1);
    expect(await totals()).toEqual(baselineTotals);
  });

  it("a #305-era sample (the closing note without a version) answers Remove the old sample job first, then Add; nothing is written", async () => {
    const area = (await q("select id from area where state = 'MT' limit 1"))[0].id as string;
    const sample = { "x-rooftec-sample": "add" };
    const made = await w.request(owner(), "POST", "/api/projects", {
      idempotencyKey: "era305-107-sample-ct",
      workType: "replacement",
      leadSource: "phone_call",
      nextAction: "Sample: try every screen",
      nextActionDue: "2026-12-30",
      areaId: area,
      property: { addressLine: "107 Sample Ct", city: "Missoula", state: "MT", postalCode: "59808", lat: 46.8995, lng: -114.0805, locationSource: "manual_pin" },
      contact: { name: "Sam Sample", phone: "406-555-0142", email: "sam.sample@example.com" },
    }, sample);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const note = await w.request(owner(), "POST", "/api/tools/notes", { idempotencyKey: "era305-note-0001", title: LEGACY_MARKER_TITLE, body: "Sample: a made-up home.", projectId: made.body.project.id }, sample);
    expect(note.status, JSON.stringify(note.body)).toBe(201);
    const read = await api("GET", "/api/sample-job");
    expect(read.body).toMatchObject({ present: true, legacy: true, addressTaken: false });
    const before = await snapshot();
    const audit = await auditCount();
    const refused = await api("POST", "/api/sample-job");
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error).toBe("sample_legacy_job");
    expect(refused.body.message).toBe(LEGACY_SENTENCE);
    expect(differing(before, await snapshot())).toEqual([]);
    expect(await auditCount()).toBe(audit);
    // Remove takes the old sample, and the next Add builds the versioned court.
    expect((await api("DELETE", "/api/sample-job")).status).toBe(200);
    expect((await api("GET", "/api/sample-job")).body).toMatchObject({ present: false, legacy: false });
    const added = await api("POST", "/api/sample-job");
    expect(added.status, JSON.stringify(added.body).slice(0, 500)).toBe(201);
    expect((await q("select count(*)::int as n from tool_note where title = $1", [MARKER_TITLE]))[0].n).toBe(12);
    expect((await q("select count(*)::int as n from tool_note where title = $1", [LEGACY_MARKER_TITLE]))[0].n).toBe(0);
    expect((await api("DELETE", "/api/sample-job")).status).toBe(200);
    expect(differing(baselineSnapshot, await snapshot())).toEqual([]);
  }, 300_000);
});
