import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strFromU8, unzipSync } from "fflate";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrate } from "../../server/migrate";
import { reconcile } from "../../server/reconcile";
import { agreementOf, backdateExecution } from "./agreement-helpers";
import { ADMIN_URL, createDatabase, endPool, hasDatabase, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";
import { acceptChangeApi, approvedChange, preparedChange, uploadedChangeReturn } from "./t15-api-helpers";

// A12b: one export-then-restore on one seed that fills every table the T15 migrations (025 to 033) create. The list of tables
// is read from those migration files, so a table added to them without a row in this seed, an export file or a restored copy
// fails here. Synthetic values only.
const PG_DUMP = process.env.PG_DUMP ?? "pg_dump";
const PG_RESTORE = process.env.PG_RESTORE ?? "pg_restore";
const has = (cmd: string) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;

const MIGRATIONS = join(__dirname, "..", "..", "db", "migrations");

/** SQL text with its comments removed: `--` to end of line and nested block comments, but not inside '...', "..." or $tag$...$tag$. */
export function stripSqlComments(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const c = sql[i]!;
    if (sql.startsWith("--", i)) {
      while (i < sql.length && sql[i] !== "\n") i++;
    } else if (sql.startsWith("/*", i)) {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql.startsWith("/*", i)) { depth++; i += 2; } else if (sql.startsWith("*/", i)) { depth--; i += 2; } else i++;
      }
      out += " ";
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; }
        j++;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === "$") {
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
      const end = tag ? sql.indexOf(tag[0], i + tag[0].length) : -1;
      if (tag && end >= 0) {
        // the body of a dollar-quoted block (a DO block, a function) is code: its comments go, and its create table statements count
        out += tag[0] + stripSqlComments(sql.slice(i + tag[0].length, end)) + tag[0];
        i = end + tag[0].length;
      } else {
        out += c;
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const IDENT = String.raw`(?:"((?:[^"]|"")+)"|([a-z_][a-z0-9_$]*))`;
const CREATE_TABLE = new RegExp(String.raw`\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:${IDENT}\s*\.\s*)?${IDENT}`, "gi");

/** The persistent tables the SQL text creates: `name` in public, `schema.name` elsewhere. Temp tables do not persist and are skipped. A table made by dynamic SQL (format('create table %I')) is not visible here; the database comparison catches it. */
export function tablesCreatedBy(sql: string): string[] {
  const out: string[] = [];
  for (const m of stripSqlComments(sql).matchAll(CREATE_TABLE)) {
    const schema = m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]?.toLowerCase();
    const name = m[3] !== undefined ? m[3].replace(/""/g, '"') : m[4]!.toLowerCase();
    out.push(schema && schema !== "public" ? `${schema}.${name}` : name);
  }
  return out;
}

/** The tables the migration files 025 to 033 create, read from the SQL text. */
export function t15TablesFromMigrations(): string[] {
  const out: string[] = [];
  for (const file of readdirSync(MIGRATIONS).sort()) {
    const n = Number(file.slice(0, 3));
    if (n >= 25 && n <= 33) out.push(...tablesCreatedBy(readFileSync(join(MIGRATIONS, file), "utf8")));
  }
  return out;
}

/** The tables that exist after migrations 001 to 033 and did not after 001 to 024, read from pg_class on two scratch databases. */
async function t15TablesFromDatabase(): Promise<string[]> {
  const upTo = async (last: number): Promise<Set<string>> => {
    const dir = mkdtempSync(join(tmpdir(), "a12b-mig-"));
    const db = await createDatabase();
    const pool = new pg.Pool({ connectionString: db.url, max: 2 });
    try {
      for (const f of readdirSync(MIGRATIONS)) if (/^\d{3}_/.test(f) && Number(f.slice(0, 3)) <= last) copyFileSync(join(MIGRATIONS, f), join(dir, f));
      await migrate(pool, dir);
      const { rows } = await pool.query<{ t: string }>(
        `select case when n.nspname = 'public' then c.relname else n.nspname || '.' || c.relname end as t
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and n.nspname not like 'pg_temp%'`,
      );
      return new Set(rows.map((r) => r.t));
    } finally {
      await endPool(pool);
      await db.drop();
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const before = await upTo(24);
  const after = await upTo(33);
  return [...after].filter((t) => !before.has(t) && t !== "schema_migrations").sort();
}

/** The third cross-check: the 23 tables the five stages added, written out. */
const TWENTY_THREE = [
  "change_order", "change_order_return_file", "closeout_check", "closeout_document", "completion_record", "cost_entry", "crew_document", "crew_member",
  "job_document", "material_day", "material_event", "material_order", "material_order_line", "permit", "punch_item", "readiness_signoff", "schedule_entry",
  "site_review", "supplier", "supplier_cost_event", "warranty_record", "work_order_acceptance", "work_order_version",
].sort();

describe("A12b: the T15 table list is read from migrations 025 to 033", () => {
  it("the parser handles quoted, schema-qualified, unlogged, temp, commented and dollar-quoted forms", () => {
    const sql = `
      -- create table in_line_comment (id int);
      /* create table in_block (id int); /* nested */ create table in_nested (id int); */
      create table public."Quoted_One" (id int);
      create unlogged table if not exists public.unlogged_one (id int);
      create temp table temp_one (id int);
      create table other_schema.elsewhere (id int);
      select '-- not a comment';
      create table after_string (id int); -- trailing create table in_trailing (id int);
      do $$ begin create table in_do_block (id int); /* create table in_do_comment (id int); */ end $$;
    `;
    expect(tablesCreatedBy(sql)).toEqual(["Quoted_One", "unlogged_one", "other_schema.elsewhere", "after_string", "in_do_block"]);
  });

  it("names the 23 tables the five stages added, each once", () => {
    const tables = t15TablesFromMigrations();
    expect(new Set(tables).size).toBe(tables.length);
    expect([...tables].sort()).toEqual(TWENTY_THREE);
  });

  it.skipIf(!hasDatabase)("equals the tables pg_class shows after migrations 001 to 033 and not after 001 to 024", async () => {
    const fromDatabase = await t15TablesFromDatabase();
    expect(fromDatabase).toEqual(TWENTY_THREE);
    expect([...t15TablesFromMigrations()].sort()).toEqual(fromDatabase);
  }, 120_000);
});

describe.skipIf(!hasDatabase)("A12b: export, then restore, on a seed that fills every T15 table", () => {
  let w: World;
  let files: Record<string, Uint8Array>;
  let manifest: any;
  let changeVersion = "";
  let shortedLineId = "";
  const tables = t15TablesFromMigrations();
  const post = (path: string, body: unknown) => w.request(w.ownerA, "POST", path, body);
  const sha = (b: Uint8Array | Buffer) => createHash("sha256").update(b).digest("hex");
  const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"];
  // The seed's roof is one 2,200 sq ft section at 6/12: the warranty prints its net squares.
  const SQUARES = "22.00";
  const SELF_REFERENCES = [
    ["schedule_entry", "supersedes_id"], ["permit", "supersedes_id"], ["work_order_version", "supersedes_id"], ["completion_record", "supersedes_id"],
    ["closeout_document", "supersedes_id"], ["warranty_record", "supersedes_id"], ["punch_item", "supersedes_id"], ["crew_document", "supersedes_id"], ["cost_entry", "corrects_id"],
    ["material_day", "corrects_id"], ["material_order_line", "reorder_of_line_id"], ["supplier_cost_event", "invoice_id"],
  ] as const;

  beforeAll(async () => {
    w = await paymentApiWorld("a12bround");
    const e = await executedAt(w, "10000.00");
    const pid = e.projectId;
    // ---- A10 and A11: crew, schedule, permit, site review, work order, materials, costs, readiness
    await post(`/api/projects/${pid}/crew`, { userId: w.crewA.userId }).then((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
    expect((await post("/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Lumber", kind: "local" })).status).toBe(201);
    const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, pid);
    expect((await post(`/api/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended" } })).status).toBe(200);
    const mats = await w.request(w.ownerA, "GET", `/api/projects/${pid}/materials`);
    expect(mats.status, JSON.stringify(mats.body)).toBe(200);
    const order = mats.body.orders[0];
    const day = await today(w);
    // the first line has one unit shorted by the supplier, so a reorder of it is allowed later (material_order_line.reorder_of_line_id)
    for (const l of (order.lines as { id: string; ordered: string | null }[]).filter((x) => x.ordered !== null)) {
      const shorted = shortedLineId === "" && BigInt(l.ordered!) >= 2n;
      if (shorted) shortedLineId = l.id;
      const delivered = shorted ? (BigInt(l.ordered!) - 1n).toString() : l.ordered;
      for (const kind of ["purchase", "delivered"]) {
        const r = await post(`/api/material-order-lines/${l.id}/events`, { idempotencyKey: key("ev"), kind, units: kind === "purchase" ? l.ordered : delivered, occurredOn: day, ...(kind === "delivered" ? { receivedAs: "delivered_to_site" } : {}) });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
      if (shorted) {
        const r = await post(`/api/material-order-lines/${l.id}/events`, { idempotencyKey: key("ev"), kind: "shorted", units: "1", occurredOn: day });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
    }
    expect(shortedLineId, "a seeded line with two or more units to short one").not.toBe("");
    const inv = await post(`/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_invoice", amount: "4000.00", occurredOn: day });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    expect((await post(`/api/material-orders/${order.id}/supplier-costs`, { idempotencyKey: key("sc"), kind: "supplier_credit", amount: "200.00", invoiceId: inv.body.supplierCost.id, occurredOn: day })).status).toBe(201);
    const cost = await post(`/api/projects/${pid}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "shingles", state: "invoiced", amount: "3800.00", materialOrderId: order.id });
    expect(cost.status, JSON.stringify(cost.body)).toBe(201);
    // a correction names the entry it replaces (cost_entry.corrects_id)
    const costFix = await post(`/api/projects/${pid}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "shingles", state: "invoiced", amount: "3750.00", materialOrderId: order.id, correctsId: cost.body.costEntry.id });
    expect(costFix.status, JSON.stringify(costFix.body)).toBe(201);
    const permit = await post(`/api/projects/${pid}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
    expect(permit.status, JSON.stringify(permit.body)).toBe(201);
    // the second record supersedes the first (permit.supersedes_id)
    const permit2 = await post(`/api/projects/${pid}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: permit.body.permit.id, permitRequired: "no", noPermitReason: "Synthetic: still no permit on this job" });
    expect(permit2.status, JSON.stringify(permit2.body)).toBe(201);
    const crew = await post("/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew One", trades: ["shingle"], userId: w.crewA.userId, form1099: false });
    expect(crew.status, JSON.stringify(crew.body)).toBe(201);
    const ins = await w.send(w.ownerA, "POST", `/api/crew-members/${crew.body.crewMember.id}/documents`, Buffer.from(`%PDF-1.4\n% synthetic ${randomUUID()}\n%%EOF\n`, "latin1"), {
      "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "insurance_certificate", "x-rooftec-expires-on": "2099-12-31",
    });
    expect(ins.status, JSON.stringify(ins.body)).toBe(201);
    // a renewed certificate supersedes the first (crew_document.supersedes_id)
    const ins2 = await w.send(w.ownerA, "POST", `/api/crew-members/${crew.body.crewMember.id}/documents`, Buffer.from(`%PDF-1.4\n% synthetic renewed ${randomUUID()}\n%%EOF\n`, "latin1"), {
      "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "insurance_certificate", "x-rooftec-expires-on": "2100-12-31", "x-rooftec-supersedes": ins.body.document.id,
    });
    expect(ins2.status, JSON.stringify(ins2.body)).toBe(201);
    const entry = await post(`/api/projects/${pid}/schedule-entries`, { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: null, startsOn: "2027-03-01", endsOn: "2027-03-02", status: "confirmed", confirmationNote: "Customer confirmed by phone", crewMemberId: crew.body.crewMember.id });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);
    // a move names its reason and supersedes the first entry (schedule_entry.supersedes_id)
    const moved = await post(`/api/projects/${pid}/schedule-entries`, { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: entry.body.entry.id, startsOn: "2027-03-03", endsOn: "2027-03-04", status: "confirmed", confirmationNote: "Customer confirmed the new days by phone", crewMemberId: crew.body.crewMember.id, rescheduleReason: "weather" });
    expect(moved.status, JSON.stringify(moved.body)).toBe(201);
    expect((await post(`/api/projects/${pid}/site-reviews`, { idempotencyKey: key("review"), scheduleEntryId: moved.body.entry.id, weatherOk: true, siteOk: true })).status).toBe(201);
    const wo = await post(`/api/projects/${pid}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Synthetic: tarp the porch."] });
    expect(wo.status, JSON.stringify(wo.body)).toBe(201);
    // a second version supersedes the first (work_order_version.supersedes_id); the crew member decides on the second
    const wo2 = await post(`/api/projects/${pid}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: wo.body.workOrder.id, notes: ["Synthetic: tarp the porch.", "Synthetic: protect the garden beds."] });
    expect(wo2.status, JSON.stringify(wo2.body)).toBe(201);
    expect((await post(`/api/work-orders/${wo2.body.workOrder.id}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One", crewMemberId: crew.body.crewMember.id })).status).toBe(201);
    const g = await w.request(w.ownerA, "GET", `/api/projects/${pid}/readiness`);
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    const sign = await post(`/api/projects/${pid}/readiness-signoffs`, { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 });
    expect(sign.status, JSON.stringify(sign.body)).toBe(201);
    // ---- A9: a change order, prepared, approved, its signed file returned, accepted (the final installment absorbs it)
    const change = await preparedChange(w, w.ownerA, pid, { total: "11200.00" });
    changeVersion = change.version.id;
    await approvedChange(w, changeVersion);
    const fileId = await uploadedChangeReturn(w, changeVersion);
    const accepted = await acceptChangeApi(w, changeVersion, fileId);
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    // ---- A12a: punch items (with a correction), a check, completion, warranty record, both documents (each superseded once)
    for (const [i, stage] of STAGES.entries()) {
      const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2_000, i + 1)]);
      const id = randomUUID();
      expect((await post("/api/photos", { id, projectId: pid, stage, capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: sha(bytes) })).status).toBe(201);
      const up = await w.send(w.ownerA, "PUT", `/api/photos/${id}/content`, bytes, { "content-type": "application/octet-stream", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` });
      expect(up.body.state).toBe("synced");
    }
    expect((await post(`/api/projects/${pid}/punch-items`, { idempotencyKey: key("punch"), text: "Synthetic: touch up the vent boot", status: "open" })).status).toBe(201);
    expect((await post(`/api/projects/${pid}/closeout-checks`, { idempotencyKey: key("chk"), lineKey: "cleanup", done: true, note: "Synthetic: yard swept" })).status).toBe(201);
    const open = (await w.request(w.ownerA, "GET", `/api/projects/${pid}/closeout`)).body.punch[0];
    expect((await post(`/api/projects/${pid}/punch-items`, { idempotencyKey: key("punch"), text: open.text, status: "done", supersedesId: open.id })).status).toBe(201);
    const completedDays = (await w.pool.query("select to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') d, to_char((now() at time zone time_zone)::date - 1, 'YYYY-MM-DD') e from company where id = $1", [w.companyA])).rows[0];
    const phys = await post(`/api/projects/${pid}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: completedDays.d });
    expect(phys.status, JSON.stringify(phys.body)).toBe(201);
    // a correction moves the day earlier and supersedes it (completion_record.supersedes_id)
    const phys2 = await post(`/api/projects/${pid}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: completedDays.e, supersedesId: phys.body.record.id });
    expect(phys2.status, JSON.stringify(phys2.body)).toBe(201);
    const co = await w.request(w.ownerA, "GET", "/api/company");
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 10 })).status).toBe(200);
    const rec = await post(`/api/projects/${pid}/warranty-records`, { idempotencyKey: key("war"), product: "Synthetic Shingle", color: "Charcoal", startsOn: day });
    expect(rec.status, JSON.stringify(rec.body)).toBe(201);
    expect((await post(`/api/projects/${pid}/warranty-records`, { idempotencyKey: key("war"), supersedesId: rec.body.record.id, product: "Synthetic Shingle", color: "Charcoal", startsOn: day, manufacturerRegistrationNumber: "REG-SYN-1" })).status).toBe(201);
    for (const kind of ["completion_certificate", "warranty"]) {
      const r = await post(`/api/projects/${pid}/closeout-documents`, { idempotencyKey: key("cdoc"), kind });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      // a second document of the kind supersedes the first (closeout_document.supersedes_id)
      const r2 = await post(`/api/projects/${pid}/closeout-documents`, { idempotencyKey: key("cdoc"), kind, supersedesId: r.body.document.id });
      expect(r2.status, JSON.stringify(r2.body)).toBe(201);
    }
    // a corrected delivery day names the day it replaces (material_day.corrects_id), and a reorder names its line (reorder_of_line_id)
    const delivery = await w.pool.query<{ id: string }>("select id from material_day where agreement_id = $1 and kind = 'delivery' and corrects_id is null order by entered_at limit 1", [e.agreementId]);
    expect(delivery.rows.length, "the recorded deliveries wrote a material day").toBe(1);
    const fix = await post(`/api/agreements/${e.agreementId}/material-days`, { idempotencyKey: key("md"), day, kind: "delivery", correctsId: delivery.rows[0]!.id });
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);
    const reorder = await post(`/api/material-order-lines/${shortedLineId}/reorder`, { idempotencyKey: key("reo"), units: "1" });
    expect(reorder.status, JSON.stringify(reorder.body)).toBe(201);
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    manifest = JSON.parse(strFromU8(files["manifest.json"]!));
  }, 400_000);
  afterAll(async () => w?.close());

  it("the seed fills every T15 table", async () => {
    for (const table of tables) {
      const n = Number((await w.pool.query(`select count(*) as n from ${table}`)).rows[0].n);
      expect(n, `${table} has a row in the seed`).toBeGreaterThanOrEqual(1);
    }
  });

  it("the export carries every T15 table as a CSV with its rows, and no file the zip lacks", async () => {
    for (const table of tables) {
      const entry = manifest.files.find((f: { table?: string }) => f.table === table);
      expect(entry, `${table} is in the manifest`).toBeDefined();
      const rows = Number((await w.pool.query(`select count(*) as n from ${table}`)).rows[0].n);
      expect(entry.rows, `${table} exports every row`).toBe(rows);
      const lines = strFromU8(files[`csv/${table}.csv`]!).split("\r\n").filter((l) => l !== "");
      expect(lines.length, `${table} has a header and a row`).toBeGreaterThanOrEqual(2);
      expect(lines[0]!.split(","), table).not.toContain("pdf");
    }
    for (const f of manifest.files) expect(files[f.path], f.path).toBeDefined();
  });

  describe.skipIf(!process.env.PG_DUMP && !has("pg_dump"))("isolated restore", () => {
    it("restores every T15 table with its rows and the same content, and the stored documents keep their hashes", async () => {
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
        for (const table of tables) {
          const t = report.tables.find((x) => x.table === table);
          expect(t, `${table} is in the reconcile report`).toBeDefined();
          expect(t!.restoredRows, `${table} restored with rows`).toBeGreaterThanOrEqual(1);
          expect([t!.sourceRows, t!.sameContent], table).toEqual([t!.restoredRows, true]);
        }
        const docs = await restored.query<{ ok: boolean }>("select bool_and(encode(sha256(pdf), 'hex') = sha256) as ok from closeout_document");
        expect(docs.rows[0]!.ok).toBe(true);
        const returns = await restored.query<{ ok: boolean }>("select bool_and(encode(sha256(bytes), 'hex') = sha256) as ok from change_order_return_file");
        expect(returns.rows[0]!.ok).toBe(true);
        const hash = await restored.query<{ ok: boolean }>("select bool_and(facts_sha256 = encode(sha256(convert_to(facts_json, 'UTF8')), 'hex')) as ok from readiness_signoff");
        expect(hash.rows[0]!.ok).toBe(true);
        // the change order still amends the accepted root, and the warranty document kept the squares it printed
        const amends = await restored.query("select count(*)::int as n from estimate_version where id = $1 and amends_id is not null", [changeVersion]);
        expect(amends.rows[0].n).toBe(1);
        const war = await restored.query<{ canonical_json: string }>("select canonical_json from closeout_document where kind = 'warranty'");
        for (const row of war.rows) expect(JSON.parse(row.canonical_json).squares).toBe(SQUARES);
        // the self-references survive the restore: every table with a superseding row restored it pointing at a row that exists
        for (const [table, column] of SELF_REFERENCES) {
          const n = await restored.query(`select count(*)::int as n from ${table} where ${column} is not null`);
          expect(n.rows[0].n, `${table}.${column} has a non-null self-reference after restore`).toBeGreaterThanOrEqual(1);
        }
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
