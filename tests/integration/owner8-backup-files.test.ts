import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADMIN_URL, createWorld, hasDatabase, newProject, type World } from "./helpers";

// Owner 8 (A28's open item, 2026-12-10): the nightly backup mirrored photos only, so job files, model files and Roof Layer Studio
// files were in the export but not in the backup. The real ops/backup scripts, end to end, as t9-backups runs them: every stored
// original is encrypted into the mirror, copied offsite (an rclone local folder, no account) and verified there, and the restore
// drill checks each one against its SHA-256. A stored file that is missing or changed fails the run in its own words, never as a
// photo. Every byte is generated; the studio file is a synthetic fixture.
const has = (cmd: string) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const tools = has("age") && has("age-keygen") && has("rclone");
if (process.env.CI && !tools) throw new Error("CI needs age and rclone for the backup tests (ci.yml installs them).");
const PG_DUMP = process.env.PG_DUMP ?? "pg_dump";
const PG_RESTORE = process.env.PG_RESTORE ?? "pg_restore";
const PSQL = process.env.PSQL ?? "psql";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const pdf = () => Buffer.concat([Buffer.from("%PDF-1.4\n% synthetic owner 8 backup\n", "latin1"), randomBytes(3000), Buffer.from("\n%%EOF\n", "latin1")]);
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(900)]);
const jpeg = (size: number) => {
  const b = randomBytes(size);
  b.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return b;
};
const STUDIO = readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url), "utf8");

describe.skipIf(!hasDatabase || !tools)("owner 8: the nightly backup and the restore drill cover every stored file", () => {
  let w: World;
  let tmp: string;
  let dbUrl: string;
  let serverBase: string;
  let projectId: string;
  const restored: string[] = [];
  const stored: Array<{ what: string; id: string; key: string }> = [];

  beforeAll(async () => {
    w = await createWorld();
    tmp = mkdtempSync(join(tmpdir(), "rooftec-backup-files-"));
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${w.dbName}`;
    dbUrl = u.toString();
    u.pathname = "/";
    serverBase = u.toString();
    execFileSync("age-keygen", ["-o", join(tmp, "key.txt")], { stdio: "ignore" });
    writeFileSync(join(tmp, "recipients.txt"), execFileSync("age-keygen", ["-y", join(tmp, "key.txt")], { encoding: "utf8" }));
    projectId = (await newProject(w, w.ownerA, "8 Synthetic Backup Way")).projectId;
  }, 60_000);

  afterAll(async () => {
    if (restored.length) {
      const admin = new pg.Client({ connectionString: ADMIN_URL });
      await admin.connect();
      for (const name of restored) await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    }
    await w?.close();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  /** Runs a script without blocking the event loop, so the test's own keep-alive sockets to the app stay usable. */
  function run(args: string[], env: Record<string, string>): Promise<{ status: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn("sh", args, { env: { ...process.env, ...env } });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += String(d)));
      child.stderr.on("data", (d) => (stderr += String(d)));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, stdout, stderr }));
    });
  }
  async function backup() {
    const r = await run(["ops/backup/backup.sh"], {
      BACKUP_ENV: join(tmp, "no-such-file"),
      BACKUP_DIR: join(tmp, "backups"),
      ROOFTEC_PHOTOS: w.blobDir,
      BACKUP_RECIPIENTS: join(tmp, "recipients.txt"),
      RCLONE_REMOTES: `:local:${join(tmp, "offsite")}`,
      RCLONE_CONFIG: join(tmp, "rclone.conf"),
      KEEP_DUMPS: "5",
      DATABASE_URL: dbUrl,
      ROOFTEC_CLI: "node server/cli.js",
      ROOFTEC_PG_DUMP: `${PG_DUMP} --format=custom --no-owner --dbname='${dbUrl}'`,
    });
    return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
  }
  async function drill(sums: string) {
    const r = await run(["ops/backup/restore-check.sh", sums], {
      AGE_IDENTITY: join(tmp, "key.txt"),
      PHOTO_MIRROR: join(tmp, "offsite", "photos"),
      RESTORE_RECORD_DB: dbUrl,
      DATABASE_URL: dbUrl,
      ROOFTEC_CLI: "node server/cli.js",
      ROOFTEC_PSQL: `${PSQL} -v ON_ERROR_STOP=1`,
      ROOFTEC_PG_RESTORE: `${PG_RESTORE} --no-owner --exit-on-error`,
      RESTORE_ADMIN_DB: ADMIN_URL!,
      RESTORE_TARGET_PREFIX: serverBase,
    });
    const name = /Restored database: (\S+)\./.exec(r.stdout)?.[1];
    if (name) restored.push(name);
    return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
  }
  const sumsFiles = () => readdirSync(join(tmp, "offsite", "db")).filter((f) => f.endsWith(".sha256")).sort().map((f) => join(tmp, "offsite", "db", f));
  const lastRun = async () => (await w.pool.query("select * from backup_run order by started_at desc limit 1")).rows[0];

  async function addJobFile(): Promise<{ id: string; key: string; bytes: Buffer }> {
    const bytes = pdf();
    const r = await w.send(w.ownerA, "POST", `/api/projects/${projectId}/job-documents`, bytes, { "content-type": "application/pdf", "x-rooftec-idempotency-key": `owner8-${randomUUID()}`, "x-rooftec-kind": "other" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const key = (await w.pool.query("select blob_key from job_document where id = $1", [r.body.document.id])).rows[0].blob_key as string;
    return { id: r.body.document.id, key, bytes };
  }

  it("mirrors the job files, every model file (an ended one too) and the studio files, offsite and verified; the drill checks each", async () => {
    // One photo, so the photo half still runs beside the files.
    const photo = jpeg(20_000);
    const m = { id: randomUUID(), projectId, stage: "before_work", capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: photo.length, sha256: sha(photo) };
    expect((await w.request(w.ownerA, "POST", "/api/photos", m)).status).toBe(201);
    expect((await w.send(w.ownerA, "PUT", `/api/photos/${m.id}/content`, photo, { "content-type": "application/octet-stream", "content-range": `bytes 0-${photo.length - 1}/${photo.length}` })).body.state).toBe("synced");

    const doc = await addJobFile();
    stored.push({ what: "job file", id: doc.id, key: doc.key });
    for (const name of ["first.png", "second.png"]) {
      const r = await w.send(w.ownerA, "POST", `/api/projects/${projectId}/model-file`, png(), { "content-type": "image/png", "x-rooftec-file-name": name });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    const models = (await w.pool.query("select id, blob_key, ended_at from job_model_file where project_id = $1 order by attached_at", [projectId])).rows;
    expect(models.map((r) => r.ended_at === null)).toEqual([false, true]); // the first was replaced, and its file is still kept
    for (const r of models) stored.push({ what: "model file", id: r.id, key: r.blob_key });
    const s = await w.send(w.ownerA, "POST", `/api/projects/${projectId}/studio-imports`, Buffer.from(STUDIO), { "content-type": "application/vnd.rooftec-studio+json" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    stored.push({ what: "studio file", id: s.body.set.id, key: (await w.pool.query("select blob_key from studio_import where id = $1", [s.body.set.id])).rows[0].blob_key });

    const r = await backup();
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/backup ok: offsite: :local:/);
    expect(r.out).toContain("1 photos in the backup, 1 new, 1 marked durable; 4 of 4 other stored files in the backup, 4 new");
    for (const f of stored) {
      for (const root of [join(tmp, "backups", "photos"), join(tmp, "offsite", "photos")]) {
        const enc = readFileSync(join(root, `${f.key}.age`));
        expect(enc.subarray(0, 21).toString(), f.what).toBe("age-encryption.org/v1");
      }
    }
    expect(await lastRun()).toMatchObject({ status: "ok", photos_in_backup: 1, photos_marked_durable: 1 });

    const d = await drill(sumsFiles()[0]!);
    expect(d.status, d.out).toBe(0);
    expect(d.out).toMatch(/PHOTOS VERIFIED: 1 originals match their SHA-256\./);
    expect(d.out).toMatch(/FILES VERIFIED: 4 stored files match their SHA-256\./);
    const record = (await w.pool.query("select result, detail from restore_check order by checked_at desc limit 1")).rows[0];
    expect(record).toEqual({ result: "passed", detail: "restored, reconciled with the backup's snapshot, photos and stored files verified" });
  }, 180_000);

  it("a second night finds every copy vouched for and encrypts nothing again", async () => {
    const r = await backup();
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain("1 photos in the backup, 0 new, 0 marked durable; 4 of 4 other stored files in the backup, 0 new");
  }, 120_000);

  it("a stored file missing on the server fails the run in its own words, and the Owner's notice says a stored file, not a photo", async () => {
    const gone = await addJobFile();
    const path = join(w.blobDir, gone.key);
    unlinkSync(path);
    const r = await backup();
    expect(r.status, r.out).toBe(1);
    expect(r.out).toContain(`job file ${gone.id}'s original is missing on the server`);
    expect(r.out).toContain("4 of 5 other stored files in the backup, 0 new");
    const notice = (await w.request(w.ownerA, "GET", "/api/system/backups")).body.notice;
    expect(notice.message).toMatch(/a stored file's original is missing on the server/);
    expect(notice.message).not.toMatch(/photo's original/);
    expect(notice.message).not.toContain(gone.id);
    writeFileSync(path, gone.bytes); // put back, so the next night is whole again
    const again = await backup();
    expect(again.status, again.out).toBe(0);
    expect(again.out).toContain("5 of 5 other stored files in the backup, 1 new");
  }, 180_000);

  it("a stored file that does not match its SHA-256 fails the run and is left in place (no phone holds a copy to send again)", async () => {
    const bad = await addJobFile();
    const path = join(w.blobDir, bad.key);
    writeFileSync(path, pdf());
    const r = await backup();
    expect(r.status, r.out).toBe(1);
    expect(r.out).toContain(`job file ${bad.id}'s original does not match its SHA-256 (left in place)`);
    expect(existsSync(path)).toBe(true);
    expect(readdirSync(dirname(path)).some((f) => f.includes(".corrupt-"))).toBe(false);
    expect(existsSync(join(tmp, "offsite", "photos", `${bad.key}.age`))).toBe(false);
    expect((await w.request(w.ownerA, "GET", "/api/system/backups")).body.notice.message).toMatch(/a stored file's original did not match its fingerprint/);
    writeFileSync(path, bad.bytes);
  }, 180_000);

  it("the drill fails when a stored file's copy is missing from the offsite mirror, and records why", async () => {
    const studio = stored.find((f) => f.what === "studio file")!;
    const copy = join(tmp, "offsite", "photos", `${studio.key}.age`);
    const saved = readFileSync(copy);
    unlinkSync(copy);
    try {
      const d = await drill(sumsFiles()[0]!);
      expect(d.status, d.out).toBe(1);
      expect(d.out).toContain(`MISSING: studio file ${studio.id} has no original in the backup`);
      expect(d.out).toMatch(/PHOTOS VERIFIED: 1 originals match their SHA-256\./);
      expect(d.out).toMatch(/FILES NOT VERIFIED: 1 of 4/);
      const record = (await w.pool.query("select result, detail from restore_check order by checked_at desc limit 1")).rows[0];
      expect(record).toEqual({ result: "failed", detail: "stored files did not verify" });
    } finally {
      writeFileSync(copy, saved);
    }
  }, 180_000);
});
