import { spawnSync } from "node:child_process";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startBackupRun } from "../../server/backups";
import { recordBackupFinish } from "../../server/notifications";
import { ADMIN_URL, createWorld, hasDatabase, type Member, type World } from "./helpers";

// A50a T1: what Settings, Data and backups reads from the server: the backups disk figure, the restore drill's record, and the
// disk-space notice. The runs are recorded the way the nightly script records them (recordBackupFinish, as the migration owner).
const GB = 1_000_000_000;

describe.skipIf(!hasDatabase)("A50a T1: disk figure, restore checks and the disk-space notice", () => {
  let w: World;
  let pm: Member;
  let sales: Member;
  let gc: Member;

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", ["pm", "company-a.test"].join("@"));
    sales = await w.addMember(w.companyA, "estimator", ["sales", "company-a.test"].join("@"));
    gc = await w.addMember(w.companyA, "general_contractor", ["gc", "company-a.test"].join("@"));
  }, 60_000);
  afterAll(async () => {
    await w?.close();
  });

  const route = async (m: Member | null) => w.request(m, "GET", "/api/system/backups");
  /** Records one finished run the way backup.sh does, a minute after the last one so the order is clear. */
  let clock = Date.parse("2026-12-01T03:00:00Z");
  async function run(figures: { free?: number; total?: number }, status: "ok" | "failed" = "ok") {
    const id = await startBackupRun(w.pool);
    clock += 86_400_000;
    await w.pool.query("update backup_run set started_at = $2 where id = $1", [id, new Date(clock)]);
    await recordBackupFinish(w.pool, id, { status, freeDiskBytes: figures.free, diskTotalBytes: figures.total, detail: status === "ok" ? undefined : "stopped while copying offsite (exit 2)" });
    return id;
  }
  const diskNotices = async (m: Member) => ((await w.request(m, "GET", "/api/notifications")).body.items as Array<{ kind: string; text: string; readAt: string | null }>).filter((i) => i.kind === "disk_space");
  /** Stored notices of company A (each crossing writes one for each company's Owner/Admin: every company has an Owner). */
  const stored = async () => Number((await w.pool.query("select count(*) as n from notification where kind = 'disk_space' and company_id = $1", [w.companyA])).rows[0].n);

  it("refuses every role but the Owner or an Admin, and a signed-out caller", async () => {
    for (const m of [pm, sales, gc, w.crewA, w.estimatorA]) expect((await route(m)).status, m.email).toBe(403);
    expect((await route(null)).status).toBe(401);
    expect((await route(w.ownerA)).status).toBe(200);
  });

  it("says disk is null, never 0, until a run knows both figures", async () => {
    expect((await route(w.ownerA)).body).toMatchObject({ disk: null, restoreChecks: [] });
    await run({}); // df could not say
    expect((await route(w.ownerA)).body.disk).toBeNull();
    await run({ free: 50 * GB }); // free known, total not
    expect((await route(w.ownerA)).body.disk).toBeNull();
    await run({ total: 100 * GB }); // total known, free not
    expect((await route(w.ownerA)).body.disk).toBeNull();
    expect(await stored()).toBe(0);
  });

  it("reports the latest finished run's free and total bytes and the used share", async () => {
    await run({ free: 60 * GB, total: 100 * GB });
    expect((await route(w.ownerA)).body.disk).toEqual({ freeBytes: 60 * GB, totalBytes: 100 * GB, usedPct: 40 });
    // A newer run that cannot say is the latest: the older figure is not shown in its place.
    await run({});
    expect((await route(w.ownerA)).body.disk).toBeNull();
    // A run still running is not finished.
    await startBackupRun(w.pool);
    expect((await route(w.ownerA)).body.disk).toBeNull();
    await w.pool.query("delete from backup_run where status = 'running'");
  });

  it("raises the disk-space notice only above 80%, once for each crossing", async () => {
    const owner = w.ownerA;
    await run({ free: 20 * GB, total: 100 * GB }); // exactly 80% used: not over
    expect(await stored()).toBe(0);
    await run({ free: 19 * GB, total: 100 * GB }); // 81%: crosses
    expect(await stored()).toBe(1);
    const first = await diskNotices(owner);
    expect(first).toHaveLength(1);
    expect(first[0]!.text).toBe("The backup disk is 81% full.");
    await run({ free: 10 * GB, total: 100 * GB }); // 90%: still over, not again
    await run({}); // unknown: raises nothing and is not a drop
    await run({ free: 5 * GB, total: 100 * GB }); // 95%: still the same crossing
    expect(await stored()).toBe(1);
    await run({ free: 40 * GB, total: 100 * GB }); // drops below
    expect(await stored()).toBe(1);
    await run({ free: 15 * GB, total: 100 * GB }); // crosses again
    expect(await stored()).toBe(2);
    expect(await diskNotices(owner)).toHaveLength(2);
    // A failed run that still measured the disk counts too: 20% free again, then over, once.
    await run({ free: 20 * GB, total: 100 * GB }, "failed");
    await run({ free: 1 * GB, total: 100 * GB }, "failed");
    expect(await stored()).toBe(3);
  });

  it("goes to the Owner/Admin only, in their words, and the member's choice hides it", async () => {
    for (const m of [pm, sales, gc, w.crewA, w.estimatorA]) expect(await diskNotices(m), m.email).toEqual([]);
    expect((await w.request(pm, "PUT", "/api/notifications/choices", { kind: "disk_space", on: false })).status).toBe(400);
    const kinds = (await w.request(w.ownerA, "GET", "/api/notifications/choices")).body.choices.map((c: { kind: string }) => c.kind);
    expect(kinds).toContain("disk_space");
    expect((await w.request(w.ownerA, "PUT", "/api/notifications/choices", { kind: "disk_space", on: false })).status).toBe(200);
    expect(await diskNotices(w.ownerA)).toEqual([]);
    expect((await w.request(w.ownerA, "PUT", "/api/notifications/choices", { kind: "disk_space", on: true })).status).toBe(200);
    // Company B's Owner got the same crossings, in company B's own rows.
    expect((await diskNotices(w.ownerB)).length).toBe(await stored());
  });

  it("carries the restore drill's record to the route, newest first, at most 5", async () => {
    expect((await route(w.ownerA)).body.restoreChecks).toEqual([]);
    const at = (i: number) => new Date(Date.parse("2026-12-02T04:00:00Z") + i * 86_400_000);
    await w.pool.query("insert into restore_check (checked_at, backup_file, result, detail) values ($1, $2, 'passed', 'restored, reconciled with the backup''s snapshot, photos verified')", [at(0), "rooftec-20261201T030000Z.sha256"]);
    await w.pool.query("insert into restore_check (checked_at, backup_file, result, detail) values ($1, $2, 'failed', 'photo originals did not verify')", [at(1), "rooftec-20261202T030000Z.sha256"]);
    const body = (await route(w.ownerA)).body;
    expect(body.restoreChecks).toEqual([
      { checkedAt: at(1).toISOString(), result: "failed", detail: "photo originals did not verify" },
      { checkedAt: at(0).toISOString(), result: "passed", detail: "restored, reconciled with the backup's snapshot, photos verified" },
    ]);
    for (let i = 2; i < 8; i++) await w.pool.query("insert into restore_check (checked_at, result) values ($1, 'passed')", [at(i)]);
    const many = (await route(w.ownerA)).body.restoreChecks;
    expect(many).toHaveLength(5);
    expect(many[0].checkedAt).toBe(at(7).toISOString());
    expect(many[4].checkedAt).toBe(at(3).toISOString());
    expect(many[0]).toEqual({ checkedAt: at(7).toISOString(), result: "passed", detail: null });
  });

  it("raises the disk-space notice through the real backup-finish command, as backup.sh runs it", async () => {
    await run({ free: 60 * GB, total: 100 * GB }); // the run before is under the line, so this one is a crossing
    const before = await stored();
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${w.dbName}`;
    const id = await startBackupRun(w.pool);
    clock += 86_400_000;
    await w.pool.query("update backup_run set started_at = $2 where id = $1", [id, new Date(clock)]);
    // The same words backup.sh passes: the run id, the status and the two disk figures (81% used, so over the 80% line).
    const r = spawnSync("node", ["server/cli.js", "backup-finish", id, "--status", "ok", "--free-disk-bytes", String(19 * GB), "--disk-total-bytes", String(100 * GB)], {
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: u.toString() },
    });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    expect(r.stderr).not.toContain("could not raise the disk-space notice");
    const row = (await w.pool.query("select status, free_disk_bytes, disk_total_bytes from backup_run where id = $1", [id])).rows[0];
    expect(row).toMatchObject({ status: "ok", free_disk_bytes: String(19 * GB), disk_total_bytes: String(100 * GB) });
    expect(await stored()).toBe(before + 1);
    expect((await diskNotices(w.ownerA)).some((n) => n.text === "The backup disk is 81% full.")).toBe(true);
  }, 60_000);

  it("lets the app role read the figures and the record, and nothing else of them, and write neither", async () => {
    const priv = async (table: string, column: string, kind: string) =>
      (await w.pool.query("select has_column_privilege('rooftec_app', $1, $2, $3) as ok", [table, column, kind])).rows[0].ok as boolean;
    for (const col of ["id", "checked_at", "result", "detail"]) expect(await priv("restore_check", col, "select"), col).toBe(true);
    expect(await priv("restore_check", "backup_file", "select")).toBe(false);
    for (const kind of ["insert", "update"]) expect(await priv("restore_check", "result", kind), kind).toBe(false);
    expect(await priv("backup_run", "disk_total_bytes", "select")).toBe(true);
    expect(await priv("backup_run", "disk_total_bytes", "update")).toBe(false);
    expect((await w.pool.query("select has_table_privilege('rooftec_app', 'restore_check', 'delete') as ok")).rows[0].ok).toBe(false);
    await expect(w.pool.query("insert into restore_check (result) values ('maybe')")).rejects.toThrow();
    await expect(w.pool.query("insert into backup_run (disk_total_bytes) values (-1)")).rejects.toThrow();
  });
});
