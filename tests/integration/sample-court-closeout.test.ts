import { readdirSync } from "node:fs";
import { join } from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { LEGACY_SENTENCE, MARKER_TITLE, SAMPLE_VERSION } from "../../server/sample-job";
import { lotAddressLine } from "../../server/sample-culdesac-layout";
import { SAMPLE_PRICES_NOTE } from "../../server/sample-prices";
import { execute, localDay, oralNotice, prepareAgreement, recordSignature, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, runtimeOn, type World } from "./helpers";
import { invoice, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { approveAcknowledging, flat, key, oneSection, pdfText, prepared } from "./quote-helpers";

// Sample 2f (docs/briefs/sample2-court-closeout.md, PR B): Sample Court's lots 9, 10 and 12 past signing, to closed out. The production path: no engine settings,
// no rules pack and no seam; every step is the app's own route. The company's legal details and labor warranty years are never written by Add: this test
// sets them through the Owner's routes (406-555-01xx phone). Everything is synthetic.

const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] };
const OLD_TITLE = `Sample: what this job is (Sample Court, version ${SAMPLE_VERSION - 1})`;
const COMPANY_PHONE = "406-555-0100";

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
const stepOf = (lots: Lot[], lot: number, name: string) => lots.find((l) => l.lot === lot)!.steps.find((s) => s.step === name);

describe.skipIf(!hasDatabase)("sample 2f: Sample Court past signing, to closed out", () => {
  // ---------- A: a fresh company, then the Owner sets the details, then the years ----------
  describe("a fresh company, resumed", () => {
    let w: World;
    let rt: Awaited<ReturnType<typeof runtimeOn>>;
    const owner = () => w.ownerA;
    const api = (method: string, path: string, body?: unknown) => rt.request(owner(), method, path, body);
    const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;
    const lotProject = async (lot: number) => (await q("select p.id, p.job_number from project p join property pr on pr.id = p.property_id where p.sample and p.company_id = $1 and pr.address_line = $2", [w.companyA, lotAddressLine(lot)]))[0];
    const complete = async () => ((await api("GET", "/api/sample-job")).body.lots as Array<{ lot: number; complete: boolean }>).filter((l) => l.complete).map((l) => l.lot);
    const snapshot = async () => {
      const out: Record<string, string> = {};
      for (const { t } of await q("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys', 'auth_session') order by 1")) {
        const r = (await q(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${JSON.stringify(t)} x`))[0];
        out[t] = `${r.n}:${r.h}`;
      }
      return out;
    };
    const differing = (a: Record<string, string>, b: Record<string, string>) => Object.keys({ ...a, ...b }).filter((t) => a[t] !== b[t]);
    const companyRows = async () => ({ company: await q("select legal_name, legal_address, labor_warranty_years from company where id = $1", [w.companyA]), legal: await q("select count(*)::int as n from company_legal_value where company_id = $1", [w.companyA]) });

    beforeAll(async () => {
      w = await createWorld();
      rt = await runtimeOn(w, { ownerPool: w.pool });
      expect((await api("POST", "/api/areas", MISSOULA)).status).toBe(201);
    }, 240_000);
    afterAll(async () => {
      await rt?.close();
      await w?.close();
    });

    it("with no company details, lots 9, 10 and 12 hold at required_fields and nothing is invented", async () => {
      const before = await companyRows();
      const r = await api("POST", "/api/sample-job");
      expect(r.status, JSON.stringify(r.body).slice(0, 500)).toBe(201);
      expect(r.body.failedSteps).toBeUndefined();
      const lots = r.body.lots as Lot[];
      for (const [lot, stage] of [[9, "signed"], [10, "in_production"], [12, "completed"]] as const) {
        expect(stepOf(lots, lot, "agreement"), `lot ${lot}`).toEqual({ step: "agreement", result: "held", reason: "required_fields" });
        expect(stepOf(lots, lot, stage), `lot ${lot}`).toEqual({ step: stage, result: "held", reason: "agreement_not_executed" });
        expect(stepOf(lots, lot, "photos_before"), `lot ${lot}`).toMatchObject({ result: expect.stringMatching(/^added/) });
        expect(stepOf(lots, lot, "photos_during")).toBeUndefined();
        expect(stepOf(lots, lot, "note")).toBeUndefined();
      }
      expect(await complete()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 11]);
      expect(await companyRows()).toEqual(before);
      expect(before.company[0]).toEqual({ legal_name: null, legal_address: null, labor_warranty_years: null });
      const held = [(await lotProject(9)).id, (await lotProject(10)).id, (await lotProject(12)).id];
      for (const table of ["agreement", "permit", "work_order_version", "completion_record", "warranty_record", "schedule_entry", "closeout_check"]) {
        expect((await q(`select count(*)::int as n from ${table} where project_id = any($1)`, [held]))[0].n, table).toBe(0);
      }
      expect((await q("select count(*)::int as n from payment_event where company_id = $1", [w.companyA]))[0].n).toBe(0);
      // The "before" phase photos are on every lot with a site visit: lot 12 has its manifest's before photos, and no during or after.
      const stages = await q("select stage::text, count(*)::int as n from photo where project_id = $1 group by 1 order by 1", [(await lotProject(12)).id]);
      expect(stages.map((s) => s.stage)).toEqual(expect.arrayContaining(["before_work", "inspection"]));
      expect(stages.map((s) => s.stage)).not.toContain("decking_repairs");
      expect(stages.map((s) => s.stage)).not.toContain("finished_cleanup");
    }, 300_000);

    it("a second Add with no details changes no table and says already added", async () => {
      const snap = await snapshot();
      const again = await api("POST", "/api/sample-job");
      expect(again.status, JSON.stringify(again.body).slice(0, 400)).toBe(200);
      expect(again.body.status).toBe("already_added");
      expect((again.body.lots as Lot[]).every((l) => l.steps.every((s) => !s.result.startsWith("added")))).toBe(true);
      expect(differing(snap, await snapshot())).toEqual([]);
    }, 300_000);

    it("the Owner sets the company's details; the next Add moves lots 9 and 10 on, and lot 12 stops at the warranty years", async () => {
      await setS49(w, owner(), {}, COMPANY_PHONE);
      const r = await api("POST", "/api/sample-job");
      expect(r.status, JSON.stringify(r.body).slice(0, 600)).toBe(201);
      expect(r.body.failedSteps).toBeUndefined();
      const lots = r.body.lots as Lot[];
      expect(stepOf(lots, 9, "signed")).toMatchObject({ result: "added" });
      expect(stepOf(lots, 10, "in_production")).toMatchObject({ result: "added" });
      expect(stepOf(lots, 10, "material_purchase")).toEqual({ step: "material_purchase", result: "held", reason: "order_hold" });
      expect(stepOf(lots, 12, "warranty_record")).toEqual({ step: "warranty_record", result: "held", reason: "labor_years_not_set" });
      expect(stepOf(lots, 12, "warranty_document")).toEqual({ step: "warranty_document", result: "held", reason: "labor_years_not_set" });
      expect(stepOf(lots, 12, "completed")).toEqual({ step: "completed", result: "held", reason: "labor_years_not_set" });
      expect(stepOf(lots, 12, "closed")).toMatchObject({ result: "held" });
      // Lot 9 and 10 keep their marker (the order hold is lasting); lot 12 has none, so the next Add resumes it.
      expect(await complete()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      const p9 = await lotProject(9);
      const p10 = await lotProject(10);
      const p12 = await lotProject(12);
      expect((await q("select state from agreement where project_id = $1", [p9.id])).map((a) => a.state)).toEqual(["executed"]);
      expect((await q("select state from agreement where project_id = $1", [p10.id])).map((a) => a.state)).toEqual(["executed"]);
      expect((await q("select count(*)::int as n from completion_record where project_id = $1", [p12.id]))[0].n).toBe(1);
      expect((await q("select kind from closeout_document where project_id = $1 order by kind", [p12.id])).map((d) => d.kind)).toEqual(["completion_certificate"]);
      expect((await q("select count(*)::int as n from warranty_record where project_id = $1", [p12.id]))[0].n).toBe(0);
      expect((await api("GET", `/api/projects/${p12.id}/closeout`)).body.closeAllowed.ok).toBe(false);
      // Add never wrote the years or the legal rows beyond what the test set.
      expect((await q("select labor_warranty_years from company where id = $1", [w.companyA]))[0].labor_warranty_years).toBeNull();
    }, 300_000);

    it("with the years set too, the next Add closes lot 12 and every lot is complete", async () => {
      const company = await api("GET", "/api/company");
      const patched = await api("PATCH", "/api/company", { name: company.body.name, revision: company.body.revision, laborWarrantyYears: 7 });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      const r = await api("POST", "/api/sample-job");
      expect(r.status, JSON.stringify(r.body).slice(0, 600)).toBe(201);
      expect(r.body.failedSteps).toBeUndefined();
      const lots = r.body.lots as Lot[];
      const detail = JSON.stringify(lots.find((l) => l.lot === 12)!.steps);
      expect(stepOf(lots, 12, "completed"), detail).toMatchObject({ result: "added" });
      expect(stepOf(lots, 12, "closed"), detail).toMatchObject({ result: "added" });
      expect(await complete()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      const p12 = await lotProject(12);
      expect((await q("select kind from completion_record where project_id = $1 order by kind", [p12.id])).map((c) => c.kind)).toEqual(["closed", "paperwork", "physical"]);
      expect((await api("GET", `/api/projects/${p12.id}/closeout`)).body.closeAllowed).toEqual({ ok: true });
      // A third Add changes nothing.
      const snap = await snapshot();
      const again = await api("POST", "/api/sample-job");
      expect(again.status).toBe(200);
      expect(again.body.status).toBe("already_added");
      expect(differing(snap, await snapshot())).toEqual([]);
    }, 300_000);

    it("a version 2 sample answers Remove the old sample job first, then Add; nothing is written", async () => {
      expect(MARKER_TITLE).toContain(`version ${SAMPLE_VERSION}`);
      expect(SAMPLE_VERSION).toBe(3);
      await w.pool.query("update tool_note set title = $1 where title = $2", [OLD_TITLE, MARKER_TITLE]);
      try {
        expect((await api("GET", "/api/sample-job")).body.legacy).toBe(true);
        const snap = await snapshot();
        const refused = await api("POST", "/api/sample-job");
        expect(refused.status).toBe(409);
        expect(refused.body.error).toBe("sample_legacy_job");
        expect(refused.body.message).toBe(LEGACY_SENTENCE);
        expect(differing(snap, await snapshot())).toEqual([]);
      } finally {
        await w.pool.query("update tool_note set title = $2 where title = $1", [OLD_TITLE, MARKER_TITLE]);
      }
      expect((await api("GET", "/api/sample-job")).body.legacy).toBe(false);
    }, 300_000);
  });

  // ---------- B: a company whose details and years are set before the first Add ----------
  describe("a company with its details and years set", () => {
    let w: World;
    let rt: Awaited<ReturnType<typeof runtimeOn>>;
    let area = "";
    let seq = 0;
    const owner = () => w.ownerA;
    const api = (method: string, path: string, body?: unknown) => rt.request(owner(), method, path, body);
    const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;
    const ok = (r: { status: number; body: any }, ...expected: number[]) => expect(expected, JSON.stringify(r.body)).toContain(r.status);
    const lotProject = async (lot: number) => (await q("select p.id, p.job_number from project p join property pr on pr.id = p.property_id where p.sample and p.company_id = $1 and pr.address_line = $2", [w.companyA, lotAddressLine(lot)]))[0];
    const text = async (path: string) => {
      const r = await w.fetchBytes(owner(), path);
      expect(r.status, path).toBe(200);
      expect(r.bytes.subarray(0, 4).toString(), path).toBe("%PDF");
      return flat(pdfText(r.bytes));
    };
    const blobCount = () => readdirSync(w.blobDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;
    const exportOf = async (projectId: string) => {
      const cookie = await rt.cookieFor(owner());
      const res = await fetch(`${rt.baseURL}/api/projects/${projectId}/export`, { method: "POST", headers: { origin: rt.baseURL, cookie } });
      expect(res.status).toBe(200);
      return unzipSync(new Uint8Array(await res.arrayBuffer()));
    };
    const tableCounts = async () => {
      const tables = (await q("select tablename from pg_tables where schemaname = 'public' and tablename not in ('schema_migrations', 'audit_event', 'spatial_ref_sys') order by 1")).map((r) => r.tablename as string);
      const out: Record<string, number> = {};
      for (const t of tables) out[t] = (await q(`select count(*)::int as n from "${t}"`))[0].n;
      return out;
    };
    const getBody = async (path: string) => {
      const r = await w.request(owner(), "GET", path);
      return { path, status: r.status, body: r.body };
    };
    /** Every report, count, card, list and number that adds jobs up across the company, as the Owner reads it (the #319 list of sample-practice-sign). */
    const aggregates = async () => {
      const paths = [
        "/api/reports/cpa-export.csv?from=2000-01-01&to=2999-12-31",
        "/api/reports/cpa-export.csv?from=2000-01-01&to=2999-12-31&basis=accrual",
        "/api/receivables/by-job",
        "/api/receivables/unpaid-by-age",
        "/api/margin/by-job",
        "/api/timers/by-job",
        "/api/quality/draft-vs-measured",
        "/api/counts/quotes",
        "/api/counts/retired",
        "/api/counts/sources",
        "/api/home/productivity",
        "/api/home/pipeline",
        "/api/home/leads",
        "/api/home/paperwork",
        "/api/commission",
        "/api/index/jobs.csv",
        "/api/pilot/fixes",
        "/api/pilot/baseline",
        "/api/pilot/reviews",
        "/api/maps/watched?day=2026-12-16",
        "/api/tools/activity?filter=all&limit=100",
        "/api/tools/activity?filter=money&limit=100",
        "/api/tools/activity?filter=needs",
      ];
      const out = [];
      for (const p of paths) out.push(await getBody(p));
      out.push(await getBody(`/api/tools/calendar?from=${await localDay(w, -1)}&to=${await localDay(w, 40)}`));
      return out;
    };

    /** A real Missoula job executed in person with its deposit paid: the baseline the sample must not move (copied from sample-practice-sign). */
    const realJob = async () => {
      seq += 1;
      const made = await w.send(
        owner(),
        "POST",
        "/api/projects",
        Buffer.from(
          JSON.stringify({
            idempotencyKey: key("project"),
            workType: "replacement",
            leadSource: "phone_call",
            nextAction: "Measure the roof",
            nextActionDue: "2026-12-30",
            areaId: area,
            property: { addressLine: `${seq} Real Practice Way`, city: "Missoula", state: "MT", postalCode: "59801", lat: 46.86, lng: -114.0, locationSource: "manual_pin" },
            contact: { name: `Pat Real ${seq}`, phone: `406-555-01${String(40 + seq).padStart(2, "0")}`, email: `pat.real.${seq}@example.test` },
          }),
        ),
        { "content-type": "application/json" },
      );
      ok(made, 201);
      const projectId: string = made.body.project.id;
      const propertyId: string = made.body.project.property_id;
      await w.pool.query("update project set sold_by = $2 where id = $1", [projectId, w.estimatorA.userId]);
      const spec = oneSection("2200", "6.00");
      const structure = await w.request(owner(), "POST", `/api/properties/${propertyId}/structures`, { name: spec.structures[0]!.name, kind: spec.structures[0]!.kind });
      ok(structure, 201);
      const section = await w.request(owner(), "POST", `/api/structures/${structure.body.id}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: spec.sections[0]!.system });
      ok(section, 201);
      ok(await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { sectionId: section.body.id, kind: "roof_area", value: "2200", method: "sloped_area_on_roof", source: "synthetic tape on the roof" }), 201);
      for (const kind of ["eave", "rake", "hip", "ridge", "valley"]) {
        ok(await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { structureId: structure.body.id, kind, edge: { feet: "0", inches: "0" }, method: "tape", source: "synthetic tape" }), 201);
      }
      for (const kind of ["roof_vent", "pipe_boot"]) {
        ok(await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { structureId: structure.body.id, kind, count: "0", method: "count", source: "synthetic count" }), 201);
      }
      const v = await prepared(w, owner(), projectId, { pricing: { mode: "final-entered", total: "10000.00" } });
      ok(await approveAcknowledging(w, owner(), v.version.id, { validUntil: await localDay(w, 30) }), 200);
      const pc = (await q("select id from project_contact where project_id = $1", [projectId]))[0];
      const contact = { projectContactId: pc.id } as never;
      const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: pc.id }]);
      const queued = await w.request(owner(), "POST", "/api/deliveries", { idempotencyKey: key("delivery"), mode: "manual", purpose: "agreement", versionId: v.version.id, agreementId: agreement.id, recipients: [{ projectContactId: pc.id, channel: "in_person" }] });
      ok(queued, 201);
      ok(await w.request(owner(), "POST", `/api/deliveries/${queued.body.deliveries[0].id}/handoff`, {}), 200);
      const sig = await recordSignature(w, agreement, contact, { method: "paper_in_person" });
      ok(sig, 201);
      const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
      ok(await execute(w, noticed, contact), 200);
      ok(await postSchedule(w, agreement.id, { deposit: "3000.00", progress: "4000.00", final: "3000.00" }), 201);
      ok(await invoice(w, agreement.id, "deposit"), 201);
      ok(await pay(w, agreement.id, settled("3000.00", "deposit", await today(w))), 201);
      return { projectId, agreementId: agreement.id as string };
    };

    let real: Awaited<ReturnType<typeof realJob>>;
    let baseline: Awaited<ReturnType<typeof aggregates>>;
    let baselineCounts: Record<string, number>;
    let baselineBlobs = 0;
    let lots: Lot[] = [];
    let p9: { id: string };
    let p10: { id: string };
    let p12: { id: string };

    beforeAll(async () => {
      w = await createWorld();
      rt = await runtimeOn(w, { ownerPool: w.pool });
      expect((await api("POST", "/api/areas", MISSOULA)).status).toBe(201);
      area = ((await api("GET", "/api/areas")).body.areas as Array<{ id: string }>)[0]!.id;
      // The test sets the company's legal details and years through the Owner's routes: Add never does.
      await setS49(w, owner(), {}, COMPANY_PHONE);
      const company = await api("GET", "/api/company");
      expect((await api("PATCH", "/api/company", { name: company.body.name, revision: company.body.revision, laborWarrantyYears: 7 })).status).toBe(200);
      expect((await api("POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true })).status).toBe(200);
      // The Owner's default task list (the first task makes one) belongs to the baseline, not to the sample.
      expect((await api("POST", "/api/tools/tasks", { idempotencyKey: "real-task-0001", title: "A real task" })).status).toBe(201);
      real = await realJob();
      baseline = await aggregates();
      baselineCounts = await tableCounts();
      baselineBlobs = blobCount();
      const r = await api("POST", "/api/sample-job");
      expect(r.status, JSON.stringify(r.body).slice(0, 600)).toBe(201);
      expect(r.body.failedSteps, JSON.stringify(r.body.failedSteps)).toBeUndefined();
      lots = r.body.lots;
      p9 = await lotProject(9);
      p10 = await lotProject(10);
      p12 = await lotProject(12);
    }, 400_000);
    afterAll(async () => {
      await rt?.close();
      await w?.close();
    });

    it("lot 9 is executed with a deposit, lot 10 is in production, lot 12 is closed: every lot is complete in one Add", async () => {
      expect(((await api("GET", "/api/sample-job")).body.lots as Array<{ complete: boolean }>).every((l) => l.complete)).toBe(true);
      expect(stepOf(lots, 9, "signed")).toMatchObject({ result: "added" });
      expect(stepOf(lots, 10, "in_production")).toMatchObject({ result: "added" });
      expect(stepOf(lots, 12, "completed")).toMatchObject({ result: "added" });
      // Lot 8 stays as merged; lot 11 too.
      expect((await q("select count(*)::int as n from agreement where project_id = $1", [(await lotProject(8)).id]))[0].n).toBe(0);
      expect((await q("select state from agreement where project_id = $1", [p9.id])).map((a) => a.state)).toEqual(["executed"]);
      const ledger = (id: string) => api("GET", `/api/projects/${id}/payments`);
      const l9 = (await ledger(p9.id)).body;
      // The schedule sums to the contract the API returns, in whole dollars (about a third, a third, the rest); only the deposit is paid on lot 9.
      const sum = (l9.schedule.installments as Array<{ amount: string }>).reduce((n, i) => n + Math.round(Number(i.amount) * 100), 0);
      expect(sum).toBe(Math.round(Number(l9.summary.contract) * 100));
      const [dep, prog] = l9.schedule.installments as Array<{ amount: string; isPaid: { value: boolean } }>;
      expect(dep!.amount).toBe(prog!.amount);
      expect(dep!.amount.endsWith(".00")).toBe(true);
      expect(dep!.isPaid.value).toBe(true);
      expect(l9.schedule.installments.map((i: { isPaid: { value: boolean } }) => i.isPaid.value)).toEqual([true, false, false]);
      expect((await q("select kind from payment_document where agreement_id = (select id from agreement where project_id = $1) order by kind", [p9.id])).map((d) => d.kind)).toEqual(["invoice", "receipt"]);
      // Lot 10: the permit is pulled, the install is scheduled, a work order and a work day are on file, the decking change order is accepted, the tear-off photos are in.
      expect((await q("select status from permit where project_id = $1 order by created_at desc, id desc limit 1", [p10.id]))[0].status).toBe("pulled");
      expect((await q("select count(*)::int as n from schedule_entry where project_id = $1 and kind = 'install'", [p10.id]))[0].n).toBe(1);
      expect((await q("select count(*)::int as n from work_order_version where project_id = $1", [p10.id]))[0].n).toBe(1);
      expect((await q("select count(*)::int as n from work_day where agreement_id = (select id from agreement where project_id = $1)", [p10.id]))[0].n).toBe(1);
      expect((await q("select state from estimate_version where project_id = $1 and amends_id is not null", [p10.id])).map((v) => v.state)).toEqual(["accepted"]);
      // The change order's total is the quote's plus 600.00, and it is what the ledger reads as the contract; the schedule's final installment grew by it.
      const base = Number((await q("select total_cents::text as c from estimate_version where project_id = $1 and amends_id is null", [p10.id]))[0].c);
      const l10 = (await ledger(p10.id)).body;
      expect(Math.round(Number(l10.summary.contract) * 100)).toBe(base + 60_000);
      expect(l10.schedule.number).toBe(2);
      expect(stepOf(lots, 10, "material_purchase")).toEqual({ step: "material_purchase", result: "held", reason: "order_hold" });
      expect((await q("select count(distinct stage)::int as n from photo where project_id = $1 and stage in ('decking_repairs', 'underlayment_flashing')", [p10.id]))[0].n).toBe(2);
      expect((await q("select count(*)::int as n from photo where project_id = $1 and stage = 'finished_cleanup'", [p10.id]))[0].n).toBe(0);
      // Lot 12: closed, the final inspection passed, the warranty in the lot's new colour, every installment paid.
      expect((await q("select status from permit where project_id = $1 order by created_at desc, id desc limit 1", [p12.id]))[0].status).toBe("completed");
      const inspections = (await q("select inspections from permit where project_id = $1 order by created_at desc, id desc limit 1", [p12.id]))[0].inspections;
      expect(inspections).toEqual([{ name: "Final", on: expect.any(String), result: "passed", note: "Sample: made up. No City record." }]);
      expect((await q("select permit_number from permit where project_id = $1", [p12.id])).every((p) => /^SAMPLE-/.test(p.permit_number))).toBe(true);
      const l12 = (await ledger(p12.id)).body;
      expect(l12.summary.outstanding).toBe("0.00");
      expect((await q("select product, color from warranty_record where project_id = $1", [p12.id]))).toEqual([{ product: "Sample architectural shingle", color: "brown" }]);
      expect((await q("select line_key, done from closeout_check where project_id = $1 order by line_key", [p12.id])).map((c) => `${c.line_key}:${c.done}`)).toEqual([
        "cleanup:true", "customer_walkthrough:true", "inspection_documents:true", "punch_list:true", "stage_photos:true", "warranty_packet:true",
      ]);
      expect((await q("select kind from completion_record where project_id = $1 order by kind", [p12.id])).map((c) => c.kind)).toEqual(["closed", "paperwork", "physical"]);
      expect((await api("GET", `/api/projects/${p12.id}/closeout`)).body.closeAllowed).toEqual({ ok: true });
      // The phase photos: "before" on every lot with a site visit, "during" on 10 and 12, "after" on 12.
      for (const lot of [3, 4, 5, 6, 8, 9, 10, 12]) expect((await q("select count(*)::int as n from photo where project_id = $1 and stage = 'before_work'", [(await lotProject(lot)).id]))[0].n, `lot ${lot}`).toBeGreaterThan(1);
      expect((await q("select count(*)::int as n from photo where project_id = $1 and stage = 'decking_repairs'", [p9.id]))[0].n).toBe(0);
      expect((await q("select count(*)::int as n from photo where project_id = $1 and stage = 'finished_cleanup'", [p12.id]))[0].n).toBeGreaterThan(1);
      // Lot 9 and 10 carry no closing records.
      expect((await q("select count(*)::int as n from completion_record where project_id = any($1)", [[p9.id, p10.id]]))[0].n).toBe(0);
    }, 120_000);

    it("every new paper's bytes hold the SAMPLE line, and the real job's papers do not", async () => {
      const agreementId = (await q("select id from agreement where project_id = $1", [p12.id]))[0].id as string;
      const papers: Record<string, string> = {};
      for (const f of ["contract", "notice", "execution_record"]) papers[f] = await text(`/api/agreements/${agreementId}/documents/${f}.pdf`);
      for (const d of await q("select id, kind from payment_document where agreement_id = $1", [agreementId])) papers[d.kind] = await text(`/api/payment-documents/${d.id}/pdf`);
      const change = (await q("select id from estimate_version where project_id = $1 and amends_id is not null", [p12.id]))[0].id as string;
      papers.change_order = await text(`/api/quote-versions/${change}/document.pdf`);
      for (const d of await q("select id, kind from closeout_document where project_id = $1", [p12.id])) papers[d.kind] = await text(`/api/closeout-documents/${d.id}/document.pdf`);
      const order = (await q("select id from material_order where project_id = $1", [p12.id]))[0].id as string;
      papers.pick_list = await text(`/api/material-orders/${order}/pick-list.pdf`);
      const docs = (await api("GET", `/api/projects/${p12.id}/documents`)).body.documents as Array<{ id: string; kind: string }>;
      const workOrder = docs.find((d) => d.kind === "work_order");
      expect(workOrder, JSON.stringify(docs.map((d) => d.kind))).toBeTruthy();
      papers.work_order = await text(`/api/documents/${workOrder!.id}/file`);
      papers.inspection_report = await text(`/api/projects/${p12.id}/inspection-report.pdf`);
      const zip = await exportOf(p12.id);
      papers.job_record = flat(pdfText(Buffer.from(zip["job-record.pdf"]!)));
      expect(Object.keys(papers).sort()).toEqual(
        ["change_order", "completion_certificate", "contract", "execution_record", "inspection_report", "invoice", "job_record", "notice", "pick_list", "receipt", "warranty", "work_order"].sort(),
      );
      for (const [name, body] of Object.entries(papers)) expect(body, name).toContain(SAMPLE_PRICES_NOTE);
      // Real papers print no SAMPLE line.
      const realZip = await exportOf(real.projectId);
      expect(flat(pdfText(Buffer.from(realZip["job-record.pdf"]!)))).not.toContain("SAMPLE");
      expect(await text(`/api/agreements/${real.agreementId}/documents/contract.pdf`)).not.toContain("SAMPLE");
      const realOrder = await q("select id from material_order where project_id = $1", [real.projectId]);
      if (realOrder[0]) expect(await text(`/api/material-orders/${realOrder[0].id}/pick-list.pdf`)).not.toContain(SAMPLE_PRICES_NOTE);
    }, 120_000);

    it("nothing sends: only in-person manual hand-overs, no link, no review request, no queued send job", async () => {
      const ids = (await q("select id from project where sample and company_id = $1", [w.companyA])).map((r) => r.id as string);
      const rows = await q("select purpose, channel, capability_mode, status, link_id from delivery where project_id = any($1)", [ids]);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.channel === "in_person" && r.capability_mode === "manual" && r.link_id === null)).toBe(true);
      expect(rows.filter((r) => r.status === "sent").every((r) => r.purpose === "agreement")).toBe(true);
      expect(rows.filter((r) => r.status !== "sent").every((r) => ["draft", "queued"].includes(r.status))).toBe(true);
      expect((await q("select count(*)::int as n from signed_link where project_id = any($1)", [ids]))[0].n).toBe(0);
      expect((await q("select count(*)::int as n from review_request where project_id = any($1)", [ids]))[0].n).toBe(0);
      const boss = await q("select to_regclass('pgboss.job') as t");
      if (boss[0].t) expect(Number((await q("select count(*) as n from pgboss.job where name ~* 'send|deliver|notify|review'"))[0].n)).toBe(0);
    });

    it("the real totals are unchanged by sample payments, invoices, a change order, a material order and a closed job", async () => {
      expect((await q("select count(*)::int as n from payment_event where agreement_id = (select id from agreement where project_id = $1)", [p12.id]))[0].n).toBe(3);
      expect((await q("select count(*)::int as n from material_order where project_id = $1", [p12.id]))[0].n).toBeGreaterThan(0);
      const now = await aggregates();
      const calendar = (rows: typeof now) => rows.find((r) => r.path.startsWith("/api/tools/calendar"))!;
      expect(baseline.filter((b, i) => JSON.stringify(now[i]) !== JSON.stringify(b) && b !== calendar(baseline)).map((b) => b.path)).toEqual([]);
      // The schedule view lists a sample job's install dates (as it already does for lot 7); every event beyond the real job's is a sample job's.
      const sampleIds = (await q("select id from project where sample")).map((r) => r.id as string);
      const before = new Set((calendar(baseline).body.events as unknown[]).map((c) => JSON.stringify(c)));
      const events = calendar(now).body.events as Array<{ kind: string; projectId: string | null }>;
      const extra = events.filter((c) => !before.has(JSON.stringify(c)));
      expect(extra.filter((c) => c.kind === "install").length).toBeGreaterThanOrEqual(2);
      expect(extra.every((c) => c.projectId !== null && sampleIds.includes(c.projectId))).toBe(true);
      expect([...before].every((c) => events.some((n) => JSON.stringify(n) === c))).toBe(true);
      // Not vacuous: the real job is counted, and the sample is reachable on request.
      expect(JSON.stringify(baseline.find((b) => b.path === "/api/receivables/by-job")!.body)).toContain(real.projectId);
      expect(JSON.stringify((await api("GET", "/api/receivables/by-job?includeSample=1")).body)).toContain(p12.id);
    }, 120_000);

    it("the export of lot 12 holds its record, photos and tables", async () => {
      const zip = await exportOf(p12.id);
      const names = Object.keys(zip).sort();
      expect(names).toEqual(expect.arrayContaining(["README.txt", "history.csv", "job-record.pdf", "manifest.json"]));
      const photos = names.filter((n) => n.startsWith("photos/"));
      expect(photos.length).toBe((await q("select count(*)::int as n from photo where project_id = $1 and state = 'synced'", [p12.id]))[0].n);
      for (const t of ["agreement", "agreement_signature", "payment_event", "permit", "warranty_record", "completion_record", "closeout_document", "payment_document", "work_order_version", "estimate_document", "closeout_check"]) {
        expect(names, t).toContain(`csv/${t}.csv`);
      }
      expect(strFromU8(zip["csv/project.csv"]!)).toContain("true");
    }, 120_000);

    it("Remove after a closed-out lot leaves every table as before and deletes every blob", async () => {
      expect(blobCount()).toBeGreaterThan(baselineBlobs);
      const removed = await api("DELETE", "/api/sample-job");
      expect(removed.status, JSON.stringify(removed.body).slice(0, 400)).toBe(200);
      expect(removed.body.files.failed).toEqual([]);
      expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(0);
      const after = await tableCounts();
      const moved = Object.keys({ ...baselineCounts, ...after }).filter((t) => baselineCounts[t] !== after[t]);
      expect(moved).toEqual([]);
      expect(blobCount()).toBe(baselineBlobs);
      expect(join(w.blobDir)).toBeTruthy();
      const now = await aggregates();
      expect(baseline.filter((b, i) => JSON.stringify(now[i]) !== JSON.stringify(b)).map((b) => b.path)).toEqual([]);
    }, 240_000);
  });
});
