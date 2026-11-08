import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

import { strFromU8, unzipSync } from "fflate";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { reconcile } from "../../server/reconcile";
import { ADMIN_URL, endPool, hasDatabase, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// T14 review F13: the export of payment PDFs and the isolated restore of the six payment tables, with T14 rows seeded.
// Every value is synthetic.
const PG_DUMP = process.env.PG_DUMP ?? "pg_dump";
const PG_RESTORE = process.env.PG_RESTORE ?? "pg_restore";
const has = (cmd: string) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const TABLES = ["payment_schedule", "installment", "inbound_event", "payment_event", "payment_document", "work_day"];
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

describe.skipIf(!hasDatabase)("T14 review F13: payment export and restore", () => {
  let w: World;
  let sourceUrl: string;
  let agreementId = "";
  let docs: { id: string; project_id: string; agreement_id: string; kind: string; pdf: Buffer; sha256: string }[] = [];
  beforeAll(async () => {
    w = await paymentApiWorld("t14rf13");
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${w.dbName}`;
    sourceUrl = u.toString();
    const e = await executedAt(w, "10000.00");
    agreementId = e.agreementId;
    const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const day = await today(w);
    const dep = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const inv = await invoice(w, e.agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const wd = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day });
    expect(wd.status, JSON.stringify(wd.body)).toBe(201);
    docs = (await w.pool.query("select id, project_id, agreement_id, kind, pdf, sha256 from payment_document where company_id = $1 order by id", [w.companyA])).rows;
    expect(docs.map((d) => d.kind).sort()).toEqual(["invoice", "receipt"]);
  });
  afterAll(async () => w?.close());

  describe("export", () => {
    let files: Record<string, Uint8Array>;
    let manifest: any;
    beforeAll(async () => {
      const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
      expect(res.status).toBe(200);
      files = unzipSync(new Uint8Array(await res.arrayBuffer()));
      manifest = JSON.parse(strFromU8(files["manifest.json"]!));
    });

    it("writes each payment document byte for byte with its SHA-256 in SHA256SUMS and the manifest", () => {
      const sums = strFromU8(files.SHA256SUMS!);
      for (const d of docs) {
        const path = `payments/${d.project_id}/${d.agreement_id}-${d.kind}-${d.id}.pdf`;
        expect(files[path], path).toBeDefined();
        expect(Buffer.from(files[path]!).equals(d.pdf), path).toBe(true);
        expect(sha(files[path]!)).toBe(d.sha256);
        expect(sums).toContain(`${d.sha256}  ${path}`);
        expect(manifest.files).toContainEqual({ path, agreementId: d.agreement_id, bytes: d.pdf.length, sha256: d.sha256 });
      }
      expect(Object.keys(files).filter((f) => f.startsWith("payments/"))).toHaveLength(docs.length);
    });

    it("names payments/ in the README and the manifest units, and carries the six tables' rows", () => {
      expect(strFromU8(files["README.txt"]!)).toContain("payments/");
      expect(manifest.units.payments).toMatch(/^payments\//);
      for (const t of TABLES) {
        const lines = strFromU8(files[`csv/${t}.csv`]!).split(/\r?\n/).filter((l) => l.length > 0);
        expect(lines.length, t).toBeGreaterThanOrEqual(2);
      }
    });
  });

  describe.skipIf(!process.env.PG_DUMP && !has("pg_dump"))("isolated restore", () => {
    let restoreName = "";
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
      const restore = spawnSync("sh", ["-c", `${PG_RESTORE} --no-owner --exit-on-error --dbname='${u.toString()}'`], { input: dump.stdout, maxBuffer: 64 * 1024 * 1024 });
      expect(restore.status, String(restore.stderr)).toBe(0);
      restored = new pg.Pool({ connectionString: u.toString(), max: 2 });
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

    it("reconciles the six payment tables, the PDF bytes and money_collected", async () => {
      const report = await reconcile(w.pool, restored);
      expect(report.problems).toEqual([]);
      expect(report.ok).toBe(true);
      for (const t of TABLES) expect(report.tables.find((x) => x.table === t)?.restoredRows, t).toBeGreaterThanOrEqual(1);
      const back = await restored.query<{ id: string; sha256: string; same: boolean; equal: boolean }>(
        "select id, sha256, encode(sha256(pdf), 'hex') = sha256 as same, pdf = any($1::bytea[]) as equal from payment_document order by id",
        [docs.map((d) => d.pdf)],
      );
      expect(back.rows.map((r) => r.id)).toEqual(docs.map((d) => d.id));
      for (const r of back.rows) {
        expect(r.same, r.id).toBe(true);
        expect(r.equal, r.id).toBe(true);
        expect(r.sha256).toBe(docs.find((d) => d.id === r.id)!.sha256);
      }
      const collected = (p: pg.Pool) => p.query<{ c: string }>("select money_collected($1, $2)::text as c", [w.companyA, agreementId]).then((r) => r.rows[0]!.c);
      const src = await collected(w.pool);
      expect(src).toBe("300000");
      expect(await collected(restored)).toBe(src);
    });
  });
});
