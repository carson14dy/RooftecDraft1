import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strFromU8, unzipSync } from "fflate";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CONSTANTS_VERSION } from "@rooftec/domain";

import { withTenant } from "../../server/db";
import { listMigrations } from "../../server/migrate";
import { reconcile } from "../../server/reconcile";
import { ADMIN_URL, createWorld, endPool, hasDatabase, type Member, type World } from "./helpers";
import { agreementOf, backdateExecution } from "./agreement-helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { approvedChange, preparedChange } from "./t15-api-helpers";
import { rawChangeReturnFile } from "./t15-sql-helpers";

// T9, records part (P01): the record export opens without the app (FX13), and a restore into an isolated
// database reconciles counts, hashes and relationships and proves tenant access afterward.
// PG_DUMP and PG_RESTORE name the commands; CI runs them inside the database container.
const PG_DUMP = process.env.PG_DUMP ?? "pg_dump";
const PG_RESTORE = process.env.PG_RESTORE ?? "pg_restore";
const has = (cmd: string) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;

describe.skipIf(!hasDatabase)("T9: record export and isolated restore", () => {
  let w: World;
  let sourceUrl: string;
  /** A synthetic JPEG uploaded for company A, so the export must carry its original. */
  const photoBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(30_000, 7)]);
  let photoId = "";
  let photoProject = "";
  let quoteVersion = "";
  let agreementId = "";
  let returnSha = "";
  beforeAll(async () => {
    w = await createWorld();
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${w.dbName}`;
    sourceUrl = u.toString();
    const lead = (owner: Member, address: string, accountable: string) => ({
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      accountableUserId: accountable,
      nextAction: "Inspect the roof",
      nextActionDue: "2026-11-10",
      property: { addressLine: address, city: "Sioux Falls", lat: 43.53, lng: -96.73 },
      contact: { name: "Synthetic Person", phone: "605-555-0101", consentCall: true },
    });
    const a = await w.request(w.ownerA, "POST", "/api/projects", lead(w.ownerA, "1420 Example Ave", w.ownerA.userId));
    await w.request(w.ownerA, "POST", `/api/projects/${a.body.project.id}/calls`, { outcome: "answered", note: "Comma, \"quotes\" and a\nnew line" });
    await w.request(w.ownerA, "POST", `/api/projects/${a.body.project.id}/appointments`, { startsAt: "2026-11-09T15:00:00Z" });
    await w.request(w.crewA, "POST", "/api/evidence", { kind: "photo", capabilityMode: "manual" });
    await w.request(w.ownerB, "POST", "/api/projects", lead(w.ownerB, "2207 Example Ave", w.ownerB.userId));
    photoId = randomUUID();
    photoProject = a.body.project.id;
    const sha = createHash("sha256").update(photoBytes).digest("hex");
    await w.request(w.ownerA, "POST", "/api/photos", { id: photoId, projectId: photoProject, stage: "before_work", capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: photoBytes.length, sha256: sha });
    const up = await w.send(w.ownerA, "PUT", `/api/photos/${photoId}/content`, photoBytes, { "content-type": "application/octet-stream", "content-range": `bytes 0-${photoBytes.length - 1}/${photoBytes.length}` });
    expect(up.body.state).toBe("synced");
    // T11: a structure, a section, a measurement, a draft value, a product and a price, so the new tables carry rows.
    const st = await w.request(w.ownerA, "POST", `/api/properties/${a.body.project.property_id}/structures`, { name: "House" });
    const sec = await w.request(w.ownerA, "POST", `/api/structures/${st.body.id}/sections`, { name: "Main", pitchLow: "6.50", pitchHigh: "7.50", pitchLabel: "measured", layers: 1, stories: 1, system: "asphalt_shingle" });
    expect((await w.request(w.ownerA, "POST", `/api/projects/${photoProject}/measurements`, { sectionId: sec.body.id, kind: "roof_area", value: "1240", method: "sloped_area_on_roof", source: "synthetic tape" })).status).toBe(201);
    await w.pool.query("insert into section_draft_value (company_id, section_id, kind, value, label, source, produced_at) values ($1, $2, 'roof_area', 1300, 'draft', 'synthetic draft', now())", [w.companyA, sec.body.id]);
    const product = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "underlayment", packageUnit: "roll", name: "Synthetic underlayment", sku: "00042", coverage: "1000", coverageSource: "synthetic label" });
    expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${product.body.id}/prices`, { price: "37.13", source: "synthetic shelf tag" })).status).toBe(201);
    // T12: an approved quote version with its pins and its customer PDF, so the new tables carry rows.
    const version = await w.request(w.ownerA, "POST", `/api/projects/${photoProject}/quote-versions`, {
      idempotencyKey: randomUUID(), pricing: { mode: "final-entered", total: "12345.67" }, expectedHeadVersionId: null,
    });
    expect(version.status).toBe(201);
    quoteVersion = version.body.version.id;
    const approved = await w.request(w.ownerA, "POST", `/api/quote-versions/${quoteVersion}/approve`, { revision: version.body.version.revision, snapshotSha256: version.body.hashes.snapshotSha256 });
    expect(approved.status).toBe(200);
    // T13: an agreement with its contract and notice, a returned file, e-records consent and an SMS handed off with a
    // link, so the new tables carry rows and agreements/ carries files.
    const company = await w.request(w.ownerA, "GET", "/api/company");
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: company.body.name, revision: company.body.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" })).status).toBe(200);
    expect((await w.request(w.ownerA, "PUT", "/api/company/legal", { companyPhone: "605-555-0100" })).status).toBe(201);
    const pc = (await w.pool.query<{ id: string; contact_id: string; point: string }>(
      "select pc.id, pc.contact_id, cp.id as point from project_contact pc join contact_point cp on cp.contact_id = pc.contact_id where pc.project_id = $1 and cp.kind = 'phone'",
      [photoProject],
    )).rows[0]!;
    await w.pool.query("update contact_point set consent_text = true where id = $1", [pc.point]);
    const agreement = await w.request(w.ownerA, "POST", `/api/quote-versions/${quoteVersion}/agreements`, {
      idempotencyKey: randomUUID(), signers: [{ projectContactId: pc.id, relationship: "owner" }], paperOfRecord: "rooftec_pdf",
    });
    expect(agreement.status, JSON.stringify(agreement.body)).toBe(201);
    agreementId = agreement.body.agreement.id;
    const paper = Buffer.from("%PDF-1.4\n% synthetic signed return\n%%EOF\n", "latin1");
    returnSha = createHash("sha256").update(paper).digest("hex");
    expect((await w.send(w.ownerA, "POST", `/api/agreements/${agreementId}/returns?purpose=signature`, paper, { "content-type": "application/pdf", "x-rooftec-sha256": returnSha })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/contacts/${pc.contact_id}/erecords-consent`, { idempotencyKey: `t9-consent-${Date.now()}`, projectId: photoProject, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" })).status).toBe(201);
    const expiry = (await w.pool.query<{ d: string }>("select to_char((now() at time zone 'America/Chicago')::date + 3, 'YYYY-MM-DD') as d")).rows[0]!.d;
    const queued = await w.request(w.ownerA, "POST", "/api/deliveries", {
      idempotencyKey: randomUUID(), purpose: "agreement", versionId: quoteVersion, agreementId, mode: "manual", linkExpiresOn: expiry,
      recipients: [{ projectContactId: pc.id, channel: "sms_carson_phone", contactPointId: pc.point }],
    });
    expect(queued.status, JSON.stringify(queued.body)).toBe(201);
    const handed = await w.request(w.ownerA, "POST", `/api/deliveries/${queued.body.deliveries[0].id}/handoff`, {});
    expect(handed.body.status, JSON.stringify(handed.body)).toBe("handed");
  });
  afterAll(async () => w?.close());

  async function download(member: Member) {
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: member.cookie, origin: w.baseURL } });
    return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) };
  }

  describe("export (FX13)", () => {
    let files: Record<string, Uint8Array>;
    let manifest: any;
    let zip: Uint8Array;
    beforeAll(async () => {
      const r = await download(w.ownerA);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("application/zip");
      expect(r.headers.get("content-disposition")).toMatch(/rooftec-export-company-a-roofing-\d{4}-\d{2}-\d{2}\.zip/);
      zip = r.bytes;
      files = unzipSync(zip);
      manifest = JSON.parse(strFromU8(files["manifest.json"]!));
    });

    it("holds the CSVs, a readable PDF, the manifest, SHA256SUMS and a README", () => {
      expect(Object.keys(files)).toEqual(expect.arrayContaining(["records-summary.pdf", "manifest.json", "SHA256SUMS", "README.txt", "csv/project.csv", "csv/audit_event.csv"]));
      expect(manifest.versions).toEqual({ schema: listMigrations().at(-1)!.version, constants: CONSTANTS_VERSION });
      expect(manifest.note).toBe("A SHA-256 hash proves the bytes, not a signature.");
      expect(manifest.part).toMatchObject({ number: 1, of: 1, photoIds: [photoId] });
      expect(manifest.leftOut.map((l: { what: string }) => l.what)).not.toContainEqual(expect.stringMatching(/photo/));
      expect(manifest.relationships).toEqual(expect.arrayContaining([{ from: "project(company_id, property_id)", to: "property" }]));
    });

    it("carries the photo originals byte for byte, in the manifest and SHA256SUMS", () => {
      const path = `photos/${photoProject}/before_work/${photoId}.jpg`;
      expect(Buffer.from(files[path]!).equals(photoBytes)).toBe(true);
      expect(manifest.files).toContainEqual({ path, photoId, bytes: photoBytes.length, sha256: createHash("sha256").update(photoBytes).digest("hex") });
      expect(manifest.photos).toEqual({ included: 1, bytes: photoBytes.length, changedSinceUpload: [] });
      expect(strFromU8(files.SHA256SUMS!)).toContain(`  ${path}`);
      expect(Object.keys(files).filter((f) => f.startsWith("photos/"))).toEqual([path]);
    });

    it("carries each approved customer quote PDF byte for byte, its SHA-256 in the manifest, SHA256SUMS and the database (T12)", async () => {
      const { rows } = await w.pool.query<{ project_id: string; number: number; pdf: Buffer; sha256: string; document_sha256: string }>(
        `select v.project_id, v.number, d.pdf, d.sha256, v.document_sha256 from estimate_document d join estimate_version v on v.id = d.version_id where v.id = $1`,
        [quoteVersion],
      );
      const q = rows[0]!;
      const path = `quotes/${q.project_id}/v${q.number}-${quoteVersion}.pdf`;
      expect(Buffer.from(files[path]!).equals(q.pdf)).toBe(true);
      const hash = createHash("sha256").update(files[path]!).digest("hex");
      expect(hash).toBe(q.sha256);
      expect(hash).toBe(q.document_sha256);
      expect(manifest.files).toContainEqual({ path, versionId: quoteVersion, bytes: q.pdf.length, sha256: hash });
      expect(strFromU8(files.SHA256SUMS!)).toContain(`${hash}  ${path}`);
      expect(Object.keys(files).filter((f) => f.startsWith("quotes/"))).toEqual([path]);
      expect(strFromU8(files["README.txt"]!)).toContain("quotes/");
    });

    it("carries each agreement document and returned file byte for byte, with its SHA-256; never a link token's hash (T13)", async () => {
      const { rows } = await w.pool.query<{ project_id: string; kind: string; pdf: Buffer; sha256: string }>(
        "select a.project_id, d.kind, d.pdf, d.sha256 from agreement_document d join agreement a on a.id = d.agreement_id where a.id = $1 order by d.kind",
        [agreementId],
      );
      expect(rows.map((r) => r.kind)).toEqual(["contract", "notice"]);
      for (const d of rows) {
        const path = `agreements/${d.project_id}/${agreementId}-${d.kind}.pdf`;
        expect(Buffer.from(files[path]!).equals(d.pdf), path).toBe(true);
        expect(manifest.files).toContainEqual({ path, agreementId, bytes: d.pdf.length, sha256: d.sha256 });
        expect(strFromU8(files.SHA256SUMS!)).toContain(`${d.sha256}  ${path}`);
      }
      const returnPath = `agreements/${rows[0]!.project_id}/${agreementId}-return-signature-${returnSha.slice(0, 12)}.pdf`;
      expect(createHash("sha256").update(files[returnPath]!).digest("hex")).toBe(returnSha);
      expect(manifest.leftOut).toContainEqual(expect.objectContaining({ what: "signed-link token hashes (signed_link.token_sha256)" }));
      expect(manifest.units.agreements).toMatch(/^agreements\//);
      expect(strFromU8(files["README.txt"]!)).toContain("agreements/");
      const hash = (await w.pool.query<{ h: string }>("select token_sha256 as h from signed_link")).rows[0]!.h;
      for (const [path, bytes] of Object.entries(files)) {
        if (path.endsWith(".pdf") || path.startsWith("photos/")) continue;
        expect(strFromU8(bytes).includes(hash), path).toBe(false);
      }
      expect(strFromU8(files["csv/signed_link.csv"]!).split("\r\n").length).toBeGreaterThanOrEqual(2);
    });

    it("answers 404 for a part that does not exist", async () => {
      const res = await fetch(`${w.baseURL}/api/exports?part=2`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
      expect(res.status).toBe(404);
    });

    it("covers every company table, so a new table cannot be left out", async () => {
      const { rows } = await w.pool.query<{ t: string }>(`
        select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped)`);
      const exported = new Set(manifest.files.filter((f: { table?: string }) => f.table).map((f: { table: string }) => f.table));
      expect(rows.map((r) => r.t).filter((t) => !exported.has(t))).toEqual([]);
    });

    it("exports every column of the tables T11 to T15 and A13 (A9, A10, A11, A12a, A13) touched, so a new column cannot be dropped silently", async () => {
      const tables = ["structure", "roof_section", "membership", "measurement", "section_draft_value", "product", "price_event",
        "estimate_option", "estimate_version", "estimate_version_measurement", "estimate_version_price_event", "estimate_document",
        "company", "audit_event", "agreement", "agreement_signer", "agreement_document", "agreement_return_file", "agreement_signature",
        "deadline_clock", "signed_link", "delivery", "payment_schedule", "installment", "inbound_event", "payment_event",
        "payment_document", "work_day", "change_request", "change_request_event", "change_order", "change_order_return_file", "quote_signed_copy", "material_day", "job_document", "crew_member", "crew_document",
        "schedule_entry", "permit", "site_review", "work_order_version", "work_order_acceptance", "supplier", "material_order",
        "material_order_line", "material_order_setting", "material_event", "supplier_cost_event", "material_receipt", "cost_entry", "readiness_signoff", "project", "punch_item", "closeout_check", "inspection_answer", "inspection_finding", "hidden_condition", "inspection_photo", "project_waste",
        "completion_record", "closeout_document", "warranty_record", "team", "role_permission", "member_permission", "word_change", "job_counter", "project_step_entered", "inquiry", "business_hours", "notification", "notification_choice", "tool_list", "tool_task", "tool_note", "project_gc_assignment", "commission_rate", "project_lead_type", "commission_line", "revenue_visibility", "project_sales_language_change", "calendar_event", "booking_request", "booking_availability", "company_booking_value", "website_visit_day",
        "territory", "city_tag_change", "city_refresh_run", "city_export_upload", "city_permit_export", "setting_value", "custom_rate", "company_legal_value", "company_support_value", "support_message", "price_import", "standing_price", "paperwork_fix", "pilot_baseline", "pilot_review_result", "cancellation_request", "cancellation_decision", "warning_ack"];
      // Stored bytes go in quotes/, agreements/ and payments/ as files; a link token's hash never leaves the server.
      const asFiles: Record<string, string> = {
        estimate_document: "pdf", agreement_document: "pdf", agreement_return_file: "bytes", signed_link: "token_sha256", payment_document: "pdf",
        change_order_return_file: "bytes", quote_signed_copy: "bytes", closeout_document: "pdf",
      };
      for (const table of tables) {
        const { rows } = await w.pool.query<{ column_name: string }>(
          "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
          [table],
        );
        expect(rows.length, table).toBeGreaterThan(3);
        const header = strFromU8(files[`csv/${table}.csv`]!).split("\r\n")[0]!.split(",");
        const columns = rows.map((r) => r.column_name).filter((c) => asFiles[table] !== c);
        expect(columns.filter((c) => !header.includes(c)), table).toEqual([]);
        expect(header, table).not.toContain("pdf");
        if (asFiles[table]) expect(header, table).not.toContain(asFiles[table]);
      }
      // A29 (migrations 057, 058): the visit's arrived time and confirm note, the consent stamp and the sales language.
      const header = (table: string) => strFromU8(files[`csv/${table}.csv`]!).split("\r\n")[0]!.split(",");
      expect(header("appointment")).toEqual(expect.arrayContaining(["arrived_at", "arrived_by", "confirm_note"]));
      expect(header("contact_point")).toEqual(expect.arrayContaining(["consent_recorded_by", "consent_recorded_at"]));
      expect(header("project")).toContain("sales_language");
      // Money in integer cents, areas in sq ft, lengths in inches; the SKU keeps its leading zeros.
      expect(manifest.units).toMatchObject({
        money: "integer cents (price_event.price_cents; estimate_version.base_cents, extras_cents and total_cents; payment_schedule.contract_cents; installment.amount_cents; payment_event.amount_cents; payment_document.contract_cents, paid_to_date_cents, due_now_cents and amount_cents)",
      });
      expect(manifest.units.percent).toMatch(/numeric\(7,4\)/);
      expect(strFromU8(files["csv/estimate_version.csv"]!)).toContain(",1234567,");
      expect(manifest.units.area).toMatch(/square feet/);
      expect(manifest.units.length).toMatch(/inches/);
      expect(strFromU8(files["csv/price_event.csv"]!)).toContain(",3713,");
      expect(strFromU8(files["csv/product.csv"]!)).toContain(",00042,");
      expect(strFromU8(files["csv/measurement.csv"]!)).toContain(",1240.00,");
    });

    it("lists every file's true size and SHA-256", () => {
      for (const f of manifest.files) {
        const bytes = files[f.path]!;
        expect(bytes.length, f.path).toBe(f.bytes);
        expect(createHash("sha256").update(bytes).digest("hex"), f.path).toBe(f.sha256);
      }
      const sums = strFromU8(files.SHA256SUMS!).trim().split("\n");
      expect(sums).toHaveLength(manifest.files.length);
    });

    it("counts every one of company A's records and none of B's", async () => {
      for (const f of manifest.files.filter((x: { table?: string }) => x.table)) {
        const key = f.table === "company" ? "id" : "company_id";
        const n = Number((await w.pool.query(`select count(*) as n from "${f.table}" where ${key} = $1`, [w.companyA])).rows[0].n);
        // the export's own audit row is written after the files are built
        const expected = f.table === "audit_event" ? n - 1 : n;
        expect(f.rows, f.table).toBe(expected);
      }
      const everything = Object.entries(files).filter(([p]) => p.startsWith("csv/")).map(([, b]) => strFromU8(b)).join("\n");
      expect(everything).toContain(w.companyA);
      expect(everything).not.toContain(w.companyB);
      expect(everything).not.toContain("2207 Example Ave");
    });

    it("keeps awkward text intact in the CSV", () => {
      const calls = strFromU8(files["csv/call_activity.csv"]!);
      expect(calls).toContain('"Comma, ""quotes"" and a\nnew line"');
    });

    it("opens with ordinary tools: unzip, sha256sum and a PDF reader", () => {
      expect(strFromU8(files["records-summary.pdf"]!.slice(0, 8))).toBe("%PDF-1.4");
      const dir = mkdtempSync(join(tmpdir(), "rooftec-export-"));
      try {
        writeFileSync(join(dir, "export.zip"), zip);
        if (has("unzip")) {
          expect(spawnSync("unzip", ["-q", "export.zip"], { cwd: dir }).status).toBe(0);
          if (has("sha256sum")) {
            const check = spawnSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: dir, encoding: "utf8" });
            expect(check.status, check.stdout + check.stderr).toBe(0);
          }
          if (has("pdftotext")) {
            const text = spawnSync("pdftotext", ["records-summary.pdf", "-"], { cwd: dir, encoding: "utf8" });
            expect(text.status).toBe(0);
            expect(text.stdout).toContain("1420 Example Ave");
            expect(text.stdout).toContain("Company A Roofing");
          }
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("is audited as an export", async () => {
      const { rows } = await w.pool.query("select actor_user_id, table_name from audit_event where action = 'export' and company_id = $1", [w.companyA]);
      expect(rows.length).toBeGreaterThanOrEqual(1);
      expect(rows[0]).toEqual({ actor_user_id: w.ownerA.userId, table_name: "export" });
    });

    it("is Owner/Admin only, and company B's export holds only B", async () => {
      expect((await download(w.crewA)).status).toBe(403);
      const anon = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { origin: w.baseURL } });
      expect(anon.status).toBe(401);
      const b = unzipSync((await download(w.ownerB)).bytes);
      const text = Object.entries(b).filter(([p]) => p.startsWith("csv/")).map(([, x]) => strFromU8(x)).join("\n");
      expect(text).toContain(w.companyB);
      expect(text).not.toContain(w.companyA);
    });

    it("pins each export's photos by asOf, so a photo synced after the first part cannot shift the parts", async () => {
      const parts = await w.request(w.ownerA, "GET", "/api/exports/parts");
      expect(parts.body).toMatchObject({ parts: 1, photos: 1, bytes: photoBytes.length });
      expect((await w.request(w.crewA, "GET", "/api/exports/parts")).status).toBe(403);
      // A second photo arrives after the export was planned.
      const later = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10_000, 9)]);
      const laterId = randomUUID();
      await w.request(w.ownerA, "POST", "/api/photos", { id: laterId, projectId: photoProject, stage: "finished_cleanup", capturedAt: new Date(Date.now() - 86_400_000).toISOString(), mime: "image/jpeg", sizeBytes: later.length, sha256: createHash("sha256").update(later).digest("hex") });
      expect((await w.send(w.ownerA, "PUT", `/api/photos/${laterId}/content`, later, { "content-type": "application/octet-stream", "content-range": `bytes 0-${later.length - 1}/${later.length}` })).body.state).toBe("synced");
      const pinned = await fetch(`${w.baseURL}/api/exports?part=1&asOf=${encodeURIComponent(parts.body.asOf)}`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
      expect(pinned.headers.get("x-rooftec-export-part")).toBe("1 of 1");
      const zipped = unzipSync(new Uint8Array(await pinned.arrayBuffer()));
      expect(Object.keys(zipped).filter((f) => f.startsWith("photos/"))).toEqual([`photos/${photoProject}/before_work/${photoId}.jpg`]);
      expect(JSON.parse(strFromU8(zipped["manifest.json"]!)).part).toEqual({ number: 1, of: 1, photosSyncedBy: parts.body.asOf, photoIds: [photoId], returnedFileIds: [expect.any(String)], jobDocumentIds: [] }); // the agreement's returned paper, in part 1
      // Without asOf, the export takes everything synced now.
      const now = unzipSync((await download(w.ownerA)).bytes);
      expect(Object.keys(now).filter((f) => f.startsWith("photos/"))).toHaveLength(2);
      const bad = await fetch(`${w.baseURL}/api/exports?asOf=not-a-time`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
      expect(bad.status).toBe(400);
    });
  });

  describe.skipIf(!process.env.PG_DUMP && !has("pg_dump"))("isolated restore", () => {
    let restoredUrl: string;
    let restoreName: string;
    let restored: pg.Pool;
    beforeAll(async () => {
      const dump = spawnSync("sh", ["-c", `${PG_DUMP} --format=custom --no-owner --dbname='${sourceUrl}'`], { maxBuffer: 256 * 1024 * 1024 });
      expect(dump.status, String(dump.stderr)).toBe(0);
      restoreName = `${w.dbName}_restore`;
      const admin = new pg.Client({ connectionString: ADMIN_URL });
      await admin.connect();
      await admin.query(`create database ${restoreName}`);
      await admin.end();
      const u = new URL(ADMIN_URL!);
      u.pathname = `/${restoreName}`;
      restoredUrl = u.toString();
      const restore = spawnSync("sh", ["-c", `${PG_RESTORE} --no-owner --exit-on-error --dbname='${restoredUrl}'`], { input: dump.stdout, maxBuffer: 64 * 1024 * 1024 });
      expect(restore.status, String(restore.stderr)).toBe(0);
      restored = new pg.Pool({ connectionString: restoredUrl, max: 2 });
    });
    afterAll(async () => {
      if (restored) await endPool(restored);
      if (restoreName) {
        const admin = new pg.Client({ connectionString: ADMIN_URL });
        await admin.connect();
        await admin.query(`drop database if exists ${restoreName} with (force)`);
        await admin.end();
      }
    });

    it("reconciles counts, hashes, relationships and tenant access", async () => {
      const report = await reconcile(w.pool, restored);
      expect(report.problems).toEqual([]);
      expect(report.ok).toBe(true);
      expect(report.tables.find((t) => t.table === "project")?.restoredRows).toBe(2);
      // F.5 for T12: the quote tables and the PDF bytes restore and reconcile with the rest.
      for (const table of ["estimate_option", "estimate_version", "estimate_version_measurement", "estimate_document"]) {
        expect(report.tables.find((t) => t.table === table)?.restoredRows, table).toBeGreaterThanOrEqual(1);
      }
      const restoredPdf = await restored.query<{ sha256: string; same: boolean }>(
        "select sha256, encode(sha256(pdf), 'hex') = sha256 as same from estimate_document where version_id = $1",
        [quoteVersion],
      );
      expect(restoredPdf.rows[0]).toEqual({ sha256: (await w.pool.query("select sha256 from estimate_document where version_id = $1", [quoteVersion])).rows[0].sha256, same: true });
      expect(report.foreignKeys.restored).toBe(report.foreignKeys.source);
      expect(report.foreignKeys.notValidated).toEqual([]);
      // A, B and a stranger, across every company table
      expect(new Set(report.tenantAccess.map((t) => t.companyId)).size).toBe(3);
    });

    it("lets each company reach only its own rows in the restored copy", async () => {
      const seen = await withTenant(restored, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) =>
        (await c.query("select pr.address_line from project p join property pr on pr.id = p.property_id")).rows.map((r) => r.address_line),
      );
      expect(seen).toEqual(["1420 Example Ave"]);
    });

    it("catches a restore that lost a row", async () => {
      // Company B's contact link: company A's is now a T13 agreement's signer, which a delete cannot orphan.
      await restored.query("delete from project_contact where id = (select min(id::text)::uuid from project_contact where company_id = $1)", [w.companyB]);
      const report = await reconcile(w.pool, restored);
      expect(report.ok).toBe(false);
      expect(report.problems.some((p) => p.startsWith("project_contact: "))).toBe(true);
    });

    it("catches a restore whose rows changed though their count did not", async () => {
      await restored.query("update company set name = name || ' (altered)' where id = $1", [w.companyB]);
      const report = await reconcile(w.pool, restored);
      expect(report.problems).toContain("company: the same count but different content");
    });
  });

  describe("what the export carries of the pricebook (A43)", () => {
    it("keeps a formula-like text as typed in the database and neutralises it in the export (A43)", async () => {
      const product = (await w.pool.query("insert into product (company_id, recipe_line, name, package_unit) values ($1, 'fasteners', 'Synthetic export box', 'box') returning id", [w.companyA])).rows[0].id;
      await w.pool.query("insert into price_event (company_id, product_id, kind, price_cents, source, observed_at, store_label, entered_by) values ($1, $2, 'observed', 4242, 'store web listing', now(), '=HYPERLINK(\"x\")', $3)", [w.companyA, product, w.ownerA.userId]);
      const out = strFromU8(unzipSync((await download(w.ownerA)).bytes)["csv/price_event.csv"]!);
      expect(out).toContain("'=HYPERLINK(");
      expect(out).not.toMatch(/(^|,)"?=HYPERLINK/m);
      expect((await w.pool.query("select store_label from price_event where product_id = $1", [product])).rows[0].store_label).toBe('=HYPERLINK("x")');
    });

    it("exports only the company's own custom rates, standing prices and supplier prices, never another company's (A43)", async () => {
      await w.pool.query("insert into custom_rate (company_id, constant_id, value_after, created_by) values ($1, 'LAB-1', '987.65', $2)", [w.companyB, w.ownerB.userId]);
      await w.pool.query("insert into standing_price (company_id, label, amount_cents, created_by) values ($1, 'Synthetic B standing', 765400, $2)", [w.companyB, w.ownerB.userId]);
      const a = unzipSync((await download(w.ownerA)).bytes);
      for (const t of ["custom_rate", "standing_price", "price_import", "price_event"]) expect(strFromU8(a[`csv/${t}.csv`]!), t).not.toMatch(/987\.65|Synthetic B standing|765400/);
      const b = unzipSync((await download(w.ownerB)).bytes);
      expect(strFromU8(b["csv/custom_rate.csv"]!)).toContain("987.65");
      expect(strFromU8(b["csv/standing_price.csv"]!)).toContain("765400");
    });
  });
});

// A9 (plan sections 4 and 10): the change order in the record export. Its customer document sits beside the quotes and its
// returned signed file in change-orders/, each hashed in the manifest and SHA256SUMS. Synthetic bytes only. The rest of the
// closeout pack (certificate, warranty, job documents) arrives with the tasks that build those records.
describe.skipIf(!hasDatabase)("A9: the change order in the record export", () => {
  let w: World;
  let projectId = "";
  let files: Record<string, Uint8Array>;
  let manifest: any;
  let changeVersion = "";
  let changeFileId = "";
  const sha = (b: Uint8Array | Buffer) => createHash("sha256").update(b).digest("hex");
  const returnBytes = Buffer.from(`%PDF-1.4\n% synthetic signed change ${randomUUID()}\n%%EOF\n`, "latin1");

  async function download(): Promise<Uint8Array> {
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    return new Uint8Array(await res.arrayBuffer());
  }
  /** A file is in the zip, byte for byte as stored, and the manifest and SHA256SUMS list its hash. */
  function expectFile(path: string, source: Buffer | Uint8Array, storedSha: string) {
    expect(Object.keys(files), path).toContain(path);
    expect(Buffer.from(files[path]!).equals(Buffer.from(source)), path).toBe(true);
    expect(sha(files[path]!), path).toBe(storedSha);
    expect(manifest.files, path).toContainEqual(expect.objectContaining({ path, bytes: source.length, sha256: storedSha }));
    expect(strFromU8(files.SHA256SUMS!), path).toContain(`${storedSha}  ${path}`);
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a9export");
    const e = await executedAt(w, "10000.00");
    projectId = e.projectId;
    const change = await preparedChange(w, w.ownerA, projectId, { total: "11200.00" });
    changeVersion = change.version.id;
    await approvedChange(w, changeVersion);
    changeFileId = await asMember(w, w.ownerA, (c) => rawChangeReturnFile(c, changeVersion, returnBytes));
    files = unzipSync(await download());
    manifest = JSON.parse(strFromU8(files["manifest.json"]!));
  }, 240_000);
  afterAll(async () => w?.close());

  it("carries the change-order document and the returned signed file", async () => {
    const doc = (await w.pool.query<{ pdf: Buffer; sha256: string; kind: string }>("select pdf, sha256, kind from estimate_document where version_id = $1", [changeVersion])).rows[0]!;
    expect(doc.kind).toBe("change_order");
    expectFile(`quotes/${projectId}/${changeVersion}-change-order.pdf`, doc.pdf, doc.sha256);
    const file = (await w.pool.query<{ sha256: string }>("select sha256 from change_order_return_file where id = $1", [changeFileId])).rows[0]!;
    expectFile(`change-orders/${projectId}/${changeVersion}-returned-${changeFileId}.pdf`, returnBytes, file.sha256);
    expect(manifest.units.changeOrders).toMatch(/change-orders\//);
    expect(strFromU8(files["README.txt"]!)).toContain("change-orders/");
    // the first quote keeps its name; the change order is not also listed as a v<number> quote
    expect(Object.keys(files).filter((f) => f.startsWith("quotes/") && f.includes(changeVersion))).toEqual([`quotes/${projectId}/${changeVersion}-change-order.pdf`]);
  });

  it("lists change_order and change_order_return_file as CSV with no bytes column, and no file the zip lacks", () => {
    for (const table of ["change_order", "change_order_return_file"]) {
      expect(manifest.files.some((f: { table?: string }) => f.table === table), table).toBe(true);
      const header = strFromU8(files[`csv/${table}.csv`]!).split("\r\n")[0]!.split(",");
      expect(header, table).not.toContain("bytes");
    }
    expect(strFromU8(files["csv/estimate_version.csv"]!).split("\r\n")[0]!.split(",")).toContain("amends_id");
    for (const f of manifest.files) expect(files[f.path], f.path).toBeDefined();
  });

  it("A9 review F3: a returned change-order file is sliced and pinned like an agreement return: once in its part, counted by the parts read, and not shown before it was filed", async () => {
    const parts = await w.request(w.ownerA, "GET", "/api/exports/parts");
    expect(parts.status).toBe(200);
    const pinnedUrl = `${w.baseURL}/api/exports?part=1&asOf=${encodeURIComponent(parts.body.asOf)}`;
    // A second returned file arrives after the parts were read.
    const lateBytes = Buffer.from(`%PDF-1.4\n% synthetic late return ${randomUUID()}\n%%EOF\n`, "latin1");
    const lateId = await asMember(w, w.ownerA, (c) => rawChangeReturnFile(c, changeVersion, lateBytes));
    const latePath = `change-orders/${projectId}/${changeVersion}-returned-${lateId}.pdf`;
    const keptPath = `change-orders/${projectId}/${changeVersion}-returned-${changeFileId}.pdf`;
    const pinned = await fetch(pinnedUrl, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(pinned.headers.get("x-rooftec-export-part")).toBe("1 of 1");
    const zipped = unzipSync(new Uint8Array(await pinned.arrayBuffer()));
    const names = Object.keys(zipped).filter((f) => f.startsWith("change-orders/"));
    expect(names).toEqual([keptPath]);
    const m = JSON.parse(strFromU8(zipped["manifest.json"]!));
    expect(m.part.returnedFileIds).toContain(changeFileId);
    expect(m.part.returnedFileIds).not.toContain(lateId);
    expect(m.files.filter((f: { path: string }) => f.path === keptPath)).toHaveLength(1);
    // Without asOf the later file is in, and each file is listed once.
    const now = unzipSync(await download());
    expect(Object.keys(now).filter((f) => f.startsWith("change-orders/")).sort()).toEqual([keptPath, latePath].sort());
    expect(Buffer.from(now[latePath]!).equals(lateBytes)).toBe(true);
    expect(JSON.parse(strFromU8(now["manifest.json"]!)).files.filter((f: { path: string }) => f.path === latePath)).toHaveLength(1);
  });

  describe.skipIf(!process.env.PG_DUMP && !has("pg_dump"))("isolated restore", () => {
    it("keeps the change-order rows and their stored bytes", async () => {
      const u = new URL(ADMIN_URL!);
      u.pathname = `/${w.dbName}`;
      const dump = spawnSync("sh", ["-c", `${PG_DUMP} --format=custom --no-owner --dbname='${u.toString()}'`], { maxBuffer: 256 * 1024 * 1024 });
      expect(dump.status, String(dump.stderr)).toBe(0);
      const name = `${w.dbName}_restore`;
      const admin = new pg.Client({ connectionString: ADMIN_URL });
      await admin.connect();
      await admin.query(`create database ${name}`);
      await admin.end();
      const r = new URL(ADMIN_URL!);
      r.pathname = `/${name}`;
      const restored = new pg.Pool({ connectionString: r.toString(), max: 2 });
      try {
        const restore = spawnSync("sh", ["-c", `${PG_RESTORE} --no-owner --exit-on-error --dbname='${r.toString()}'`], { input: dump.stdout, maxBuffer: 64 * 1024 * 1024 });
        expect(restore.status, String(restore.stderr)).toBe(0);
        const report = await reconcile(w.pool, restored);
        expect(report.problems).toEqual([]);
        for (const table of ["change_order", "change_order_return_file"]) {
          expect(report.tables.find((t) => t.table === table)?.restoredRows, table).toBeGreaterThanOrEqual(1);
        }
        const file = await restored.query<{ ok: boolean }>("select bool_and(encode(sha256(bytes), 'hex') = sha256) as ok from change_order_return_file");
        expect(file.rows[0]!.ok).toBe(true);
        const doc = await restored.query<{ ok: boolean }>("select bool_and(encode(sha256(pdf), 'hex') = sha256) as ok from estimate_document");
        expect(doc.rows[0]!.ok).toBe(true);
      } finally {
        await endPool(restored);
        const a2 = new pg.Client({ connectionString: ADMIN_URL });
        await a2.connect();
        await a2.query(`drop database if exists ${name} with (force)`);
        await a2.end();
      }
    }, 120_000);
  });
});

// A10 (plan sections 4 and 10): the crew, production and lien records in the record export. Every job document (a project's
// receipt and permit file, a crew member's W-9) is a file in the zip from the blob store, hashed in the manifest and
// SHA256SUMS; every A10 table is a CSV; the permit, the material days and the company's lien days are exported whole.
// Synthetic bytes only.
describe.skipIf(!hasDatabase)("A10: crew, production and lien records in the record export", () => {
  let w: World;
  let projectId = "";
  let files: Record<string, Uint8Array>;
  let manifest: any;
  const sha = (b: Uint8Array | Buffer) => createHash("sha256").update(b).digest("hex");
  const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomUUID()}\n%%EOF\n`, "latin1");
  let receipt = { id: "", bytes: Buffer.alloc(0) };
  let permitFile = { id: "", bytes: Buffer.alloc(0) };
  let crewDoc = { id: "", crewMemberId: "", bytes: Buffer.alloc(0) };
  const studio = { id: "", bytes: Buffer.alloc(0) };

  async function download(): Promise<Uint8Array> {
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    return new Uint8Array(await res.arrayBuffer());
  }
  function expectFile(path: string, source: Buffer | Uint8Array, storedSha: string) {
    expect(Object.keys(files), path).toContain(path);
    expect(Buffer.from(files[path]!).equals(Buffer.from(source)), path).toBe(true);
    expect(sha(files[path]!), path).toBe(storedSha);
    expect(manifest.files, path).toContainEqual(expect.objectContaining({ path, bytes: source.length, sha256: storedSha }));
    expect(strFromU8(files.SHA256SUMS!), path).toContain(`${storedSha}  ${path}`);
  }
  const upload = async (path: string, bytes: Buffer, kind: string) => {
    const r = await w.send(w.ownerA, "POST", path, bytes, { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": kind });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.document.id as string;
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a10export");
    const e = await executedAt(w, "10000.00");
    projectId = e.projectId;
    receipt = { id: "", bytes: pdf("receipt") };
    receipt.id = await upload(`/api/projects/${projectId}/job-documents`, receipt.bytes, "receipt");
    permitFile = { id: "", bytes: pdf("permit") };
    permitFile.id = await upload(`/api/projects/${projectId}/job-documents`, permitFile.bytes, "permit");
    const crew = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew One", trades: ["shingle"] });
    expect(crew.status, JSON.stringify(crew.body)).toBe(201);
    crewDoc = { id: "", crewMemberId: crew.body.crewMember.id, bytes: pdf("w9") };
    await upload(`/api/crew-members/${crewDoc.crewMemberId}/documents`, crewDoc.bytes, "w9");
    crewDoc.id = (await w.pool.query<{ id: string }>("select id from job_document where crew_member_id = $1", [crewDoc.crewMemberId])).rows[0]!.id;
    const permit = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "yes", status: "applied", fileIds: [permitFile.id], fee: "125.00", inspections: [{ name: "Final", on: null, result: "scheduled" }] });
    expect(permit.status, JSON.stringify(permit.body)).toBe(201);
    // a second permit record that supersedes the first, so a non-null supersedes_id is exported and restored
    const permit2 = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: permit.body.permit.id, permitRequired: "yes", status: "posted", fileIds: [permitFile.id], fee: "125.00", inspections: [{ name: "Final", on: null, result: "scheduled" }] });
    expect(permit2.status, JSON.stringify(permit2.body)).toBe(201);
    // a schedule entry, a site review of it, a work order version and a crew member's acceptance of it
    const entry = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: key("sched"), kind: "install", expectedHeadEntryId: null, startsOn: "2027-06-01", endsOn: "2027-06-02", status: "tentative" });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);
    const review = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/site-reviews`, { idempotencyKey: key("review"), scheduleEntryId: entry.body.entry.id, weatherOk: true, siteOk: true, safetyNote: "Synthetic: ladder access clear" });
    expect(review.status, JSON.stringify(review.body)).toBe(201);
    const entry2 = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: key("sched"), kind: "install", expectedHeadEntryId: entry.body.entry.id, startsOn: "2027-06-01", endsOn: "2027-06-02", status: "confirmed", confirmationNote: "Synthetic: confirmed by phone" });
    expect(entry2.status, JSON.stringify(entry2.body)).toBe(201);
    const wo = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Synthetic: tarp the porch."] });
    expect(wo.status, JSON.stringify(wo.body)).toBe(201);
    const decision = await w.request(w.ownerA, "POST", `/api/work-orders/${wo.body.workOrder.id}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One", crewMemberId: crewDoc.crewMemberId });
    expect(decision.status, JSON.stringify(decision.body)).toBe(201);
    const day = (await w.pool.query<{ d: string }>("select to_char((now() at time zone 'America/Chicago')::date, 'YYYY-MM-DD') as d")).rows[0]!.d;
    expect((await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/material-days`, { idempotencyKey: key("mat"), day, kind: "delivery" })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", "/api/company/lien-days", { days: 120 })).status).toBe(201);
    // A saved Roof Layer Studio file (migration 140): its raw bytes ride in the export beside the job documents.
    studio.bytes = readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url));
    const saved = await w.send(w.ownerA, "POST", `/api/projects/${projectId}/studio-imports`, studio.bytes, { "content-type": "application/vnd.rooftec-studio+json" });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    studio.id = saved.body.set.id;
    files = unzipSync(await download());
    manifest = JSON.parse(strFromU8(files["manifest.json"]!));
  }, 240_000);
  afterAll(async () => w?.close());

  it("carries a saved Roof Layer Studio file's raw bytes, by Project and import", () => {
    expectFile(`studio-imports/${projectId}/${studio.id}.json`, studio.bytes, sha(studio.bytes));
    expect(manifest.units.jobDocuments).toContain("studio-imports/");
    expect(strFromU8(files["README.txt"]!)).toContain("studio-imports/");
    expect(Object.keys(files)).toContain("csv/studio_import.csv");
  });

  it("carries the job documents from the blob store, a project's and a crew member's, byte for byte", () => {
    expectFile(`job-documents/${projectId}/${receipt.id}.pdf`, receipt.bytes, sha(receipt.bytes));
    expectFile(`job-documents/${projectId}/${permitFile.id}.pdf`, permitFile.bytes, sha(permitFile.bytes));
    expectFile(`job-documents/crew/${crewDoc.crewMemberId}/${crewDoc.id}.pdf`, crewDoc.bytes, sha(crewDoc.bytes));
    expect(manifest.units.jobDocuments).toMatch(/^job-documents\//);
    expect(strFromU8(files["README.txt"]!)).toContain("job-documents/");
    expect(manifest.part.jobDocumentIds.sort()).toEqual([receipt.id, permitFile.id, crewDoc.id, studio.id].sort());
    expect(manifest.jobDocuments.included).toBe(4);
  });

  it("lists every A10 table as CSV with no bytes column, the permit's new columns, and no file the zip lacks", () => {
    for (const table of ["job_document", "crew_member", "crew_document", "schedule_entry", "permit", "site_review", "work_order_version", "work_order_acceptance", "material_day"]) {
      expect(manifest.files.some((f: { table?: string }) => f.table === table), table).toBe(true);
    }
    const permit = strFromU8(files["csv/permit.csv"]!).split("\r\n")[0]!.split(",");
    for (const c of ["no_permit_reason", "card_fee_cents", "inspections", "posted_card_photo_id", "file_ids", "sources", "supersedes_id"]) expect(permit, c).toContain(c);
    // the production and work-order tables are not empty: each CSV has its header and at least one row
    for (const table of ["schedule_entry", "permit", "site_review", "work_order_version", "work_order_acceptance"]) {
      const lines = strFromU8(files[`csv/${table}.csv`]!).split("\r\n").filter((l) => l !== "");
      expect(lines.length, `${table} has a row`).toBeGreaterThanOrEqual(2);
    }
    for (const table of ["schedule_entry", "permit"]) {
      const lines = strFromU8(files[`csv/${table}.csv`]!).split("\r\n").filter((l) => l !== "");
      expect(lines.length, `${table} has two rows`).toBeGreaterThanOrEqual(3);
    }
    expect(strFromU8(files["csv/work_day.csv"]!).split("\r\n")[0]!.split(",")).toContain("kind");
    expect(strFromU8(files["csv/company.csv"]!).split("\r\n")[0]!.split(",")).toEqual(expect.arrayContaining(["lien_days", "lien_days_accepted_at", "lien_days_accepted_by"]));
    for (const f of manifest.files) expect(files[f.path], f.path).toBeDefined();
  });

  it("names a job document whose blob is gone in the manifest's leftOut, and still writes the rest", async () => {
    const rm = spawnSync("sh", ["-c", `grep -rl --binary-files=text -F ${JSON.stringify(crewDoc.bytes.toString("latin1").split("\n")[1]!)} ${JSON.stringify(w.blobDir)} | xargs -r rm -f`]);
    expect(rm.status).toBe(0);
    const again = unzipSync(await download());
    const m = JSON.parse(strFromU8(again["manifest.json"]!));
    expect(m.leftOut).toContainEqual(expect.objectContaining({ what: expect.stringContaining(crewDoc.id) }));
    expect(Object.keys(again)).not.toContain(`job-documents/crew/${crewDoc.crewMemberId}/${crewDoc.id}.pdf`);
    expect(Object.keys(again)).toContain(`job-documents/${projectId}/${receipt.id}.pdf`);
  });

  describe.skipIf(!process.env.PG_DUMP && !has("pg_dump"))("isolated restore", () => {
    it("keeps the A10 rows", async () => {
      const u = new URL(ADMIN_URL!);
      u.pathname = `/${w.dbName}`;
      const dump = spawnSync("sh", ["-c", `${PG_DUMP} --format=custom --no-owner --dbname='${u.toString()}'`], { maxBuffer: 256 * 1024 * 1024 });
      expect(dump.status, String(dump.stderr)).toBe(0);
      const name = `${w.dbName}_restore`;
      const admin = new pg.Client({ connectionString: ADMIN_URL });
      await admin.connect();
      await admin.query(`create database ${name}`);
      await admin.end();
      const r = new URL(ADMIN_URL!);
      r.pathname = `/${name}`;
      const restored = new pg.Pool({ connectionString: r.toString(), max: 2 });
      try {
        const restore = spawnSync("sh", ["-c", `${PG_RESTORE} --no-owner --exit-on-error --dbname='${r.toString()}'`], { input: dump.stdout, maxBuffer: 64 * 1024 * 1024 });
        expect(restore.status, String(restore.stderr)).toBe(0);
        const report = await reconcile(w.pool, restored);
        expect(report.problems).toEqual([]);
        for (const table of ["job_document", "crew_member", "permit", "material_day", "schedule_entry", "site_review", "work_order_version", "work_order_acceptance"]) {
          expect(report.tables.find((t) => t.table === table)?.restoredRows, table).toBeGreaterThanOrEqual(1);
        }
        for (const table of ["permit", "schedule_entry"]) {
          const chain = await restored.query<{ n: string }>(`select count(*) as n from ${table} where supersedes_id is not null`);
          expect(Number(chain.rows[0]!.n), `${table} keeps a non-null supersedes_id`).toBe(1);
        }
        const lien = await restored.query<{ lien_days: number }>("select lien_days from company where lien_days is not null");
        expect(lien.rows.map((x) => x.lien_days)).toEqual([120]);
      } finally {
        await endPool(restored);
        const a2 = new pg.Client({ connectionString: ADMIN_URL });
        await a2.connect();
        await a2.query(`drop database if exists ${name} with (force)`);
        await a2.end();
      }
    }, 120_000);
  });
});

// A11 (plan sections 4 and 10): suppliers, material orders with their lines and events, supplier invoices and credits, job cost
// entries and readiness sign-offs are CSVs in the record export, and the isolated restore keeps each with its relationships. A
// delivery's material day (the lien ledger's input) travels with them. Synthetic values only.
describe.skipIf(!hasDatabase)("A11: materials, costs and readiness in the record export", () => {
  let w: World;
  let files: Record<string, Uint8Array>;
  let manifest: any;
  // A48a part 2 (migration 170): the pilot records, written through their routes on the executed job below.
  const pilot = { jobId: "", doc: { id: "", title: "" }, lineId: "", withdrawalId: "", baselineId: "", reviewId: "" };
  const REASON = "Logged on the wrong job";
  /** An RFC 4180 reader: quoted cells, doubled quotes, CRLF lines. Rows come back keyed by the header, an empty cell as "". */
  function csvRows(text: string): Array<Record<string, string>> {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\r" && text[i + 1] === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; }
      else cell += ch;
    }
    expect(cell === "" && row.length === 0, "the file ends with CRLF").toBe(true);
    const [head, ...rest] = rows;
    return rest.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ""])));
  }
  const A11_TABLES = ["supplier", "material_order", "material_order_line", "material_order_setting", "material_event", "supplier_cost_event", "material_receipt", "cost_entry", "readiness_signoff"];

  async function download(): Promise<Uint8Array> {
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    return new Uint8Array(await res.arrayBuffer());
  }
  const post = (path: string, body: unknown) => w.request(w.ownerA, "POST", path, body);

  beforeAll(async () => {
    w = await paymentApiWorld("a11export");
    const e = await executedAt(w, "10000.00");
    const pid = e.projectId;
    await post(`/api/projects/${pid}/crew`, { userId: w.crewA.userId }).then((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
    const sup = await post("/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Lumber", kind: "local" });
    expect(sup.status).toBe(201);
    // a schedule and the deposit, so the pre-start payment line can be ready; then the hold is released
    const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, pid);
    expect((await post(`/api/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended" } })).status).toBe(200);
    const mats = await w.request(w.ownerA, "GET", `/api/projects/${pid}/materials`);
    expect(mats.status, JSON.stringify(mats.body)).toBe(200);
    const order = mats.body.orders[0];
    const lines = (order.lines as { id: string; ordered: string | null }[]).filter((l) => l.ordered !== null);
    const day = await today(w);
    // A35 (121): the order's supplier and pick-up or delivery, chosen after the order was made
    const chosen = await post(`/api/material-orders/${order.id}/settings`, { idempotencyKey: key("set"), supplierId: sup.body.supplier.id, fulfilment: "delivery", expectedSettingId: null });
    expect(chosen.status, JSON.stringify(chosen.body)).toBe(201);
    for (const l of lines) {
      for (const kind of ["purchase", "delivered"]) {
        const r = await post(`/api/material-order-lines/${l.id}/events`, { idempotencyKey: key("ev"), kind, units: l.ordered, occurredOn: day, ...(kind === "delivered" ? { receivedAs: "delivered_to_site" } : {}) });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
    }
    const inv = await post(`/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_invoice", amount: "4000.00", occurredOn: day });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    expect((await post(`/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_credit", amount: "200.00", invoiceId: inv.body.supplierCost.id, occurredOn: day })).status).toBe(201);
    expect((await post(`/api/projects/${pid}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "shingles", state: "invoiced", amount: "3800.00", materialOrderId: order.id })).status).toBe(201);
    expect((await post(`/api/projects/${pid}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "dump", state: "committed", unknownReason: "quote not in" })).status).toBe(201);
    // A35b (123): a store receipt, with its committed cost entry
    const rcpt = await post(`/api/material-orders/${order.id}/receipts`, { idempotencyKey: key("rcpt"), subtotal: "100.00", tax: "7.00", total: "107.00", rebate: "5.00", occurredOn: day });
    expect(rcpt.status, JSON.stringify(rcpt.body)).toBe(201);
    // a correction (corrects_id): the first entry stays, the second names it (round 3)
    const firstFix = await post(`/api/projects/${pid}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "cleanup", state: "estimated", amount: "300.00" });
    expect(firstFix.status, JSON.stringify(firstFix.body)).toBe(201);
    expect((await post(`/api/projects/${pid}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "cleanup", state: "estimated", amount: "250.00", correctsId: firstFix.body.costEntry.id })).status).toBe(201);
    // a ready world, so a readiness sign-off exists: permit, crew, schedule, review, work order and its acceptance
    expect((await post(`/api/projects/${pid}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" })).status).toBe(201);
    const crew = await post("/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew One", trades: ["shingle"], userId: w.crewA.userId, form1099: false });
    expect(crew.status, JSON.stringify(crew.body)).toBe(201);
    const ins = await w.send(w.ownerA, "POST", `/api/crew-members/${crew.body.crewMember.id}/documents`, Buffer.from(`%PDF-1.4\n% synthetic ${randomUUID()}\n%%EOF\n`, "latin1"), {
      "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "insurance_certificate", "x-rooftec-expires-on": "2099-12-31",
    });
    expect(ins.status, JSON.stringify(ins.body)).toBe(201);
    const entry = await post(`/api/projects/${pid}/schedule-entries`, { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: null, startsOn: "2027-03-01", endsOn: "2027-03-02", status: "confirmed", confirmationNote: "Customer confirmed by phone", crewMemberId: crew.body.crewMember.id });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);
    expect((await post(`/api/projects/${pid}/site-reviews`, { idempotencyKey: key("review"), scheduleEntryId: entry.body.entry.id, weatherOk: true, siteOk: true })).status).toBe(201);
    const wo = await post(`/api/projects/${pid}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Synthetic: tarp the porch."] });
    expect(wo.status, JSON.stringify(wo.body)).toBe(201);
    expect((await post(`/api/work-orders/${wo.body.workOrder.id}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One", crewMemberId: crew.body.crewMember.id })).status).toBe(201);
    const g = await w.request(w.ownerA, "GET", `/api/projects/${pid}/readiness`);
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    const signed = await post(`/api/projects/${pid}/readiness-signoffs`, { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 });
    expect(signed.status, JSON.stringify(signed.body)).toBe(201);
    // a paperwork fix line on the job's signed agreement, its withdrawal, a baseline and a review result
    pilot.jobId = pid;
    const doc = ((await w.request(w.ownerA, "GET", `/api/projects/${pid}/documents`)).body.documents as Array<{ id: string; kind: string; title: string }>).find((d) => d.kind === "agreement")!;
    pilot.doc = { id: doc.id, title: doc.title };
    const fix = await post("/api/pilot/fixes", { idempotencyKey: key("fix"), projectId: pid, documentId: doc.id, what: "Wrong roof area, on the quote", minutes: 20 });
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);
    pilot.lineId = fix.body.fix.id;
    const wd = await post("/api/pilot/fixes/withdraw", { idempotencyKey: key("wd"), fixId: pilot.lineId, reason: REASON });
    expect(wd.status, JSON.stringify(wd.body)).toBe(201);
    pilot.withdrawalId = wd.body.fix.id;
    const bl = await post("/api/pilot/baseline", { idempotencyKey: key("bl"), fixes: 3, arriveMinutes: 200, roofMinutes: 310, officeMinutes: 80, photosDocuments: 35 });
    expect(bl.status, JSON.stringify(bl.body)).toBe(201);
    pilot.baselineId = bl.body.baseline.id;
    const rv = await post("/api/pilot/reviews", { idempotencyKey: key("rv"), figure: "wipe", result: "passed", checkedOn: "2026-01-02", checkedBy: "Carson, \"the owner\"", note: "Synthetic note" });
    expect(rv.status, JSON.stringify(rv.body)).toBe(201);
    pilot.reviewId = rv.body.review.id;
    files = unzipSync(await download());
    manifest = JSON.parse(strFromU8(files["manifest.json"]!));
  }, 300_000);
  afterAll(async () => w?.close());

  it("lists every A11 table as a CSV with at least one row, and no file the zip lacks", () => {
    for (const table of A11_TABLES) {
      expect(manifest.files.some((f: { table?: string }) => f.table === table), table).toBe(true);
      const lines = strFromU8(files[`csv/${table}.csv`]!).split("\r\n").filter((l) => l !== "");
      expect(lines.length, `${table} has a row`).toBeGreaterThanOrEqual(2);
    }
    for (const f of manifest.files) expect(files[f.path], f.path).toBeDefined();
  });

  it("keeps an order line's quantity and unit price, a cost row's unknown as unknown, and the delivery's material day", () => {
    const header = (t: string) => strFromU8(files[`csv/${t}.csv`]!).split("\r\n")[0]!.split(",");
    expect(header("material_order_line")).toEqual(expect.arrayContaining(["ordered_units", "unit_cents", "quantity_unknown_reason", "price_unknown_reason"]));
    expect(header("cost_entry")).toEqual(expect.arrayContaining(["amount_cents", "unknown_reason", "state", "line_key"]));
    expect(header("readiness_signoff")).toEqual(expect.arrayContaining(["facts_json", "facts_sha256", "schedule_entry_id", "work_order_version_id"]));
    const days = strFromU8(files["csv/material_day.csv"]!);
    expect(days).toContain("delivery");
    expect(days).not.toContain(",credit,"); // a supplier credit writes no material day (round 1)
    // the unknown cost line is exported with its reason and no amount
    const costs = strFromU8(files["csv/cost_entry.csv"]!);
    expect(costs).toContain("quote not in");
    expect(header("cost_entry")).toEqual(expect.arrayContaining(["kind", "corrects_id"]));
    expect(header("material_receipt")).toEqual(expect.arrayContaining(["subtotal_cents", "tax_cents", "total_cents", "rebate_cents", "cost_entry_id", "job_document_id"]));
    expect(strFromU8(files["csv/material_receipt.csv"]!)).toContain("10700");
  });

  it("exports the pilot records: the fix line, its withdrawal, the baseline and the review result, in seq order, each with its row count", () => {
    for (const [table, rows] of [["paperwork_fix", 2], ["pilot_baseline", 1], ["pilot_review_result", 1]] as const) {
      expect(manifest.files.find((f: { table?: string }) => f.table === table)?.rows, table).toBe(rows);
      expect(files[`csv/${table}.csv`], table).toBeDefined();
      const read = csvRows(strFromU8(files[`csv/${table}.csv`]!));
      expect(read, table).toHaveLength(rows);
      const seqs = read.map((r) => Number(r.seq));
      expect(seqs, `${table} in seq order`).toEqual([...seqs].sort((a, b) => a - b));
      expect(new Set(seqs).size, `${table} seq is unique`).toBe(rows);
      for (const r of read) expect([r.company_id, r.created_by, r.created_at, r.created_xact, r.idempotency_key, r.request_sha256].every((v) => v !== ""), table).toBe(true);
    }
    const [line, withdrawal] = csvRows(strFromU8(files["csv/paperwork_fix.csv"]!));
    expect(Number(line!.seq)).toBeLessThan(Number(withdrawal!.seq));
    expect(line).toMatchObject({
      id: pilot.lineId, project_id: pilot.jobId, withdraws_id: "", document_kind: "agreement", document_id: pilot.doc.id, document_label: pilot.doc.title,
      what: "Wrong roof area, on the quote", minutes: "20", reason: "",
    });
    expect(pilot.doc.title).not.toBe("");
    // the withdrawal names the line and carries nothing of a line: its columns are empty, not zero
    expect(withdrawal).toMatchObject({
      id: pilot.withdrawalId, project_id: pilot.jobId, withdraws_id: pilot.lineId, document_kind: "", document_id: "", document_label: "", what: "", minutes: "", reason: REASON,
    });
    expect(csvRows(strFromU8(files["csv/pilot_baseline.csv"]!))[0]).toMatchObject({
      id: pilot.baselineId, fixes: "3", arrive_minutes: "200", roof_minutes: "310", office_minutes: "80", photos_documents: "35",
    });
    expect(csvRows(strFromU8(files["csv/pilot_review_result.csv"]!))[0]).toMatchObject({
      id: pilot.reviewId, figure: "wipe", result: "passed", checked_on: "2026-01-02", checked_by_name: 'Carson, "the owner"', note: "Synthetic note",
    });
  });

  describe.skipIf(!process.env.PG_DUMP && !has("pg_dump"))("isolated restore", () => {
    it("keeps the A11 rows and their relationships", async () => {
      const u = new URL(ADMIN_URL!);
      u.pathname = `/${w.dbName}`;
      const dump = spawnSync("sh", ["-c", `${PG_DUMP} --format=custom --no-owner --dbname='${u.toString()}'`], { maxBuffer: 256 * 1024 * 1024 });
      expect(dump.status, String(dump.stderr)).toBe(0);
      const name = `${w.dbName}_restore`;
      const admin = new pg.Client({ connectionString: ADMIN_URL });
      await admin.connect();
      await admin.query(`create database ${name}`);
      await admin.end();
      const r = new URL(ADMIN_URL!);
      r.pathname = `/${name}`;
      const restored = new pg.Pool({ connectionString: r.toString(), max: 2 });
      try {
        const restore = spawnSync("sh", ["-c", `${PG_RESTORE} --no-owner --exit-on-error --dbname='${r.toString()}'`], { input: dump.stdout, maxBuffer: 64 * 1024 * 1024 });
        expect(restore.status, String(restore.stderr)).toBe(0);
        const report = await reconcile(w.pool, restored);
        expect(report.problems).toEqual([]);
        for (const table of [...A11_TABLES, "material_day"]) {
          expect(report.tables.find((t) => t.table === table)?.restoredRows, table).toBeGreaterThanOrEqual(1);
        }
        // the pilot records restore with their ids, seq and the withdrawal's pointer at its line
        for (const [table, rows] of [["paperwork_fix", 2], ["pilot_baseline", 1], ["pilot_review_result", 1]] as const) {
          expect(report.tables.find((t) => t.table === table)?.restoredRows, table).toBe(rows);
          const same = (p: pg.Pool) => p.query(`select id, seq::text as seq from ${table} order by seq`).then((r) => r.rows);
          expect(await same(restored), table).toEqual(await same(w.pool));
        }
        const pointers = await restored.query("select wd.id, wd.withdraws_id, l.id as line_id, l.seq::text as line_seq, wd.seq::text as wd_seq from paperwork_fix wd join paperwork_fix l on l.id = wd.withdraws_id");
        expect(pointers.rows).toEqual([{ id: pilot.withdrawalId, withdraws_id: pilot.lineId, line_id: pilot.lineId, line_seq: expect.any(String), wd_seq: expect.any(String) }]);
        expect(Number(pointers.rows[0].line_seq)).toBeLessThan(Number(pointers.rows[0].wd_seq));
        const unknownCost = await restored.query("select amount_cents, unknown_reason from cost_entry where line_key = 'dump'");
        expect(unknownCost.rows).toEqual([{ amount_cents: null, unknown_reason: "quote not in" }]);
        const fixed = await restored.query("select c.amount_cents, c.kind, o.amount_cents as original_cents, o.id is not null as names_original from cost_entry c left join cost_entry o on o.id = c.corrects_id where c.line_key = 'cleanup' and c.corrects_id is not null");
        expect(fixed.rows).toEqual([{ amount_cents: "25000", kind: "other", original_cents: "30000", names_original: true }]);
        const hash = await restored.query<{ ok: boolean }>("select bool_and(facts_sha256 = encode(sha256(convert_to(facts_json, 'UTF8')), 'hex')) as ok from readiness_signoff");
        expect(hash.rows[0]!.ok).toBe(true);
      } finally {
        await endPool(restored);
        const a2 = new pg.Client({ connectionString: ADMIN_URL });
        await a2.connect();
        await a2.query(`drop database if exists ${name} with (force)`);
        await a2.end();
      }
    }, 120_000);
  });
});

// A12a: the closeout records in the record export. The completion certificate and warranty are binary: they go in
// closeout/ byte for byte, hashed in the manifest and SHA256SUMS; their rows and the other closeout tables are CSV with no
// bytes column. Synthetic values only.
describe.skipIf(!hasDatabase)("A12a: closeout, warranty and callbacks in the record export", () => {
  let w: World;
  let projectId = "";
  let callbackId = "";
  let files: Record<string, Uint8Array>;
  let manifest: any;
  const A12A_TABLES = ["punch_item", "closeout_check", "completion_record", "closeout_document", "warranty_record", "team"];
  const sha = (b: Uint8Array | Buffer) => createHash("sha256").update(b).digest("hex");
  const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"];
  const post = (path: string, body: unknown) => w.request(w.ownerA, "POST", path, body);

  async function download(): Promise<Uint8Array> {
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    return new Uint8Array(await res.arrayBuffer());
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a12aexport");
    const e = await executedAt(w, "10000.00");
    projectId = e.projectId;
    for (const [i, stage] of STAGES.entries()) {
      const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2_000, i + 1)]);
      const id = randomUUID();
      expect((await post("/api/photos", { id, projectId, stage, capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: sha(bytes) })).status).toBe(201);
      const up = await w.send(w.ownerA, "PUT", `/api/photos/${id}/content`, bytes, { "content-type": "application/octet-stream", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` });
      expect(up.body.state).toBe("synced");
    }
    expect((await post(`/api/projects/${projectId}/punch-items`, { idempotencyKey: key("punch"), text: "Synthetic: touch up the vent boot", status: "open" })).status).toBe(201);
    expect((await post(`/api/projects/${projectId}/closeout-checks`, { idempotencyKey: key("chk"), lineKey: "cleanup", done: true, note: "Synthetic: yard swept" })).status).toBe(201);
    const open = (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/closeout`)).body.punch[0];
    expect((await post(`/api/projects/${projectId}/punch-items`, { idempotencyKey: key("punch"), text: open.text, status: "done", supersedesId: open.id })).status).toBe(201);
    expect((await post(`/api/projects/${projectId}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: (await w.pool.query("select to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') d from company where id = $1", [w.companyA])).rows[0].d })).status).toBe(201);
    const co = await w.request(w.ownerA, "GET", "/api/company");
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 10 })).status).toBe(200);
    const day = (await w.pool.query<{ d: string }>("select to_char((now() at time zone 'America/Chicago')::date, 'YYYY-MM-DD') as d")).rows[0]!.d;
    expect((await post(`/api/projects/${projectId}/warranty-records`, { idempotencyKey: key("war"), product: "Synthetic Shingle", color: "Charcoal", startsOn: day })).status).toBe(201);
    for (const kind of ["completion_certificate", "warranty"]) {
      const r = await post(`/api/projects/${projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    const cb = await post(`/api/projects/${projectId}/callbacks`, { idempotencyKey: key("cb"), nextAction: "Synthetic: visit the vent", nextActionDue: "2099-01-05" });
    expect(cb.status, JSON.stringify(cb.body)).toBe(201);
    callbackId = cb.body.callback.id;
    files = unzipSync(await download());
    manifest = JSON.parse(strFromU8(files["manifest.json"]!));
  }, 300_000);
  afterAll(async () => w?.close());

  it("carries the certificate and the warranty as closeout/<project>/<document>-<kind>.pdf, hashed as stored", async () => {
    const { rows } = await w.pool.query<{ id: string; kind: string; pdf: Buffer; sha256: string }>("select id, kind, pdf, sha256 from closeout_document where project_id = $1 order by kind", [projectId]);
    expect(rows.map((r) => r.kind)).toEqual(["completion_certificate", "warranty"]);
    for (const d of rows) {
      const path = `closeout/${projectId}/${d.id}-${d.kind}.pdf`;
      expect(Object.keys(files), path).toContain(path);
      expect(Buffer.from(files[path]!).equals(d.pdf), path).toBe(true);
      expect(sha(files[path]!), path).toBe(d.sha256);
      expect(manifest.files, path).toContainEqual(expect.objectContaining({ path, bytes: d.pdf.length, sha256: d.sha256 }));
      expect(strFromU8(files.SHA256SUMS!), path).toContain(`${d.sha256}  ${path}`);
    }
    expect(Object.keys(files).filter((f) => f.startsWith("closeout/"))).toHaveLength(2);
    expect(manifest.units.closeout).toMatch(/^closeout\//);
    expect(strFromU8(files["README.txt"]!)).toContain("closeout/");
  });

  it("lists every A12a table as a CSV with at least one row, no bytes or pdf column, and no file the zip lacks", () => {
    for (const table of A12A_TABLES) {
      expect(manifest.files.some((f: { table?: string }) => f.table === table), table).toBe(true);
      const lines = strFromU8(files[`csv/${table}.csv`]!).split("\r\n").filter((l) => l !== "");
      expect(lines.length, `${table} has a row`).toBeGreaterThanOrEqual(2);
      expect(lines[0]!.split(","), table).not.toContain("pdf");
    }
    for (const f of manifest.files) expect(files[f.path], f.path).toBeDefined();
  });

  it("keeps the warranty's years as written, the callback's original, and the company's labor years", () => {
    const header = (t: string) => strFromU8(files[`csv/${t}.csv`]!).split("\r\n")[0]!.split(",");
    expect(header("warranty_record")).toEqual(expect.arrayContaining(["labor_years", "manufacturer_registration_number", "product", "color", "starts_on"]));
    expect(header("company")).toContain("labor_warranty_years");
    expect(header("project")).toEqual(expect.arrayContaining(["callback_of_project_id", "callback_of_version_id"]));
    expect(header("delivery")).toContain("closeout_document_id");
    expect(strFromU8(files["csv/project.csv"]!)).toContain(callbackId);
    expect(header("completion_record")).toEqual(expect.arrayContaining(["kind", "created_by", "created_at"]));
  });

  describe.skipIf(!process.env.PG_DUMP && !has("pg_dump"))("isolated restore", () => {
    it("keeps the closeout rows, and each stored document still matches its hash", async () => {
      const u = new URL(ADMIN_URL!);
      u.pathname = `/${w.dbName}`;
      const dump = spawnSync("sh", ["-c", `${PG_DUMP} --format=custom --no-owner --dbname='${u.toString()}'`], { maxBuffer: 256 * 1024 * 1024 });
      expect(dump.status, String(dump.stderr)).toBe(0);
      const name = `${w.dbName}_restore`;
      const admin = new pg.Client({ connectionString: ADMIN_URL });
      await admin.connect();
      await admin.query(`create database ${name}`);
      await admin.end();
      const r = new URL(ADMIN_URL!);
      r.pathname = `/${name}`;
      const restored = new pg.Pool({ connectionString: r.toString(), max: 2 });
      try {
        const restore = spawnSync("sh", ["-c", `${PG_RESTORE} --no-owner --exit-on-error --dbname='${r.toString()}'`], { input: dump.stdout, maxBuffer: 64 * 1024 * 1024 });
        expect(restore.status, String(restore.stderr)).toBe(0);
        const report = await reconcile(w.pool, restored);
        expect(report.problems).toEqual([]);
        for (const table of A12A_TABLES) expect(report.tables.find((t) => t.table === table)?.restoredRows, table).toBeGreaterThanOrEqual(1);
        const same = await restored.query<{ ok: boolean }>("select bool_and(encode(sha256(pdf), 'hex') = sha256) as ok from closeout_document");
        expect(same.rows[0]!.ok).toBe(true);
        const years = await restored.query("select labor_years from warranty_record");
        expect(years.rows).toEqual([{ labor_years: 10 }]);
        const callback = await restored.query("select callback_of_project_id from project where id = $1", [callbackId]);
        expect(callback.rows).toEqual([{ callback_of_project_id: projectId }]);
      } finally {
        await endPool(restored);
        const a2 = new pg.Client({ connectionString: ADMIN_URL });
        await a2.connect();
        await a2.query(`drop database if exists ${name} with (force)`);
        await a2.end();
      }
    }, 120_000);
  });
});
