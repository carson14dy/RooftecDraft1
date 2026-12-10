import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADMIN_URL, createWorld, endPool, hasDatabase, type Member, type World } from "./helpers";

// T9's backup part (backup-restore.md, photo-contract.md item 3): the real ops/backup scripts, end to end.
// A nightly run encrypts the dump and the photo originals to an age public key, copies them offsite (here an
// rclone local folder, so no account is needed) and verifies them; only then are the photos inside it marked
// durable. With no key or no working remote, nothing is marked durable. The restore drill rebuilds the
// database from the offsite copy and checks it against the backup's own snapshot, photo by photo.
const has = (cmd: string) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const tools = has("age") && has("age-keygen") && has("rclone");
if (process.env.CI && !tools) throw new Error("CI needs age and rclone for the backup tests (ci.yml installs them).");
const PG_DUMP = process.env.PG_DUMP ?? "pg_dump";
const PG_RESTORE = process.env.PG_RESTORE ?? "pg_restore";
const PSQL = process.env.PSQL ?? "psql";

describe.skipIf(!hasDatabase || !tools)("T9: nightly backups, offsite copies and the restore drill", () => {
  let w: World;
  let tmp: string;
  let dbUrl: string;
  let serverBase: string;
  let restored: string | null = null;
  const alsoRestored: string[] = [];

  beforeAll(async () => {
    w = await createWorld();
    tmp = mkdtempSync(join(tmpdir(), "rooftec-backup-"));
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${w.dbName}`;
    dbUrl = u.toString();
    u.pathname = "/";
    serverBase = u.toString();
    execFileSync("age-keygen", ["-o", join(tmp, "key.txt")], { stdio: "ignore" });
    writeFileSync(join(tmp, "recipients.txt"), execFileSync("age-keygen", ["-y", join(tmp, "key.txt")], { encoding: "utf8" }));
  }, 60_000);

  afterAll(async () => {
    const drop = [restored, ...alsoRestored].filter(Boolean);
    if (drop.length) {
      const admin = new pg.Client({ connectionString: ADMIN_URL });
      await admin.connect();
      for (const name of drop) await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    }
    await w?.close();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  const jpeg = (size: number) => {
    const b = randomBytes(size);
    b.set([0xff, 0xd8, 0xff, 0xe0], 0);
    return b;
  };
  let lat = 43.6;
  async function photo(owner: Member, upload = true): Promise<{ id: string; sha256: string }> {
    lat += 0.01;
    const p = await w.request(owner, "POST", "/api/projects", {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Tear-off",
      nextActionDue: "2026-11-20",
      property: { lat, lng: -96.75 },
    });
    const bytes = jpeg(40_000);
    const m = { id: randomUUID(), projectId: p.body.project.id, stage: "before_work", capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: sha(bytes) };
    expect((await w.request(owner, "POST", "/api/photos", m)).status).toBe(201);
    if (upload) {
      const r = await w.send(owner, "PUT", `/api/photos/${m.id}/content`, bytes, { "content-type": "application/octet-stream", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` });
      expect(r.body.state).toBe("synced");
    }
    return { id: m.id, sha256: m.sha256 };
  }

  function backup(over: Record<string, string> = {}) {
    const r = spawnSync("sh", ["ops/backup/backup.sh"], {
      encoding: "utf8",
      env: {
        ...process.env,
        BACKUP_ENV: join(tmp, "no-such-file"),
        BACKUP_DIR: join(tmp, "backups"),
        ROOFTEC_PHOTOS: w.blobDir,
        BACKUP_RECIPIENTS: join(tmp, "recipients.txt"),
        RCLONE_REMOTES: `:local:${join(tmp, "offsite")}`,
        RCLONE_CONFIG: join(tmp, "rclone.conf"),
        KEEP_DUMPS: "3",
        DATABASE_URL: dbUrl,
        ROOFTEC_CLI: "node server/cli.js",
        ROOFTEC_PG_DUMP: `${PG_DUMP} --format=custom --no-owner --dbname='${dbUrl}'`,
        ...over,
      },
    });
    return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
  }
  const drill = (sums: string, work: string) =>
    spawnSync("sh", ["ops/backup/restore-check.sh", sums], {
      encoding: "utf8",
      env: {
        ...process.env,
        AGE_IDENTITY: join(tmp, "key.txt"),
        PHOTO_MIRROR: join(tmp, "offsite", "photos"),
        RESTORE_WORK: work,
        RESTORE_RECORD_DB: dbUrl, // the drill's record lands in the test database, never in a local `rooftec`
        DATABASE_URL: dbUrl,
        ROOFTEC_CLI: "node server/cli.js",
        ROOFTEC_PSQL: `${PSQL} -v ON_ERROR_STOP=1`,
        ROOFTEC_PG_RESTORE: `${PG_RESTORE} --no-owner --exit-on-error`,
        RESTORE_ADMIN_DB: ADMIN_URL!,
        RESTORE_TARGET_PREFIX: serverBase,
      },
    });
  const durable = async (id: string) => (await w.pool.query<{ d: Date | null }>("select durable_at as d from photo where id = $1", [id])).rows[0]!.d;
  const lastRun = async () => (await w.pool.query("select * from backup_run order by started_at desc limit 1")).rows[0];
  const files = (dir: string) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String) : []);

  let a1: { id: string; sha256: string };
  let a2: { id: string; sha256: string };
  let b1: { id: string; sha256: string };
  let pending: { id: string; sha256: string };

  it("encrypts the dump and the photos, copies them offsite, verifies them, then marks those photos durable", async () => {
    a1 = await photo(w.ownerA);
    a2 = await photo(w.ownerA);
    b1 = await photo(w.ownerB);
    pending = await photo(w.ownerA, false);
    const r = backup();
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/backup ok: offsite: :local:/);

    const db = files(join(tmp, "backups", "db"));
    const dump = db.find((f) => f.endsWith(".dump.age"))!;
    expect(dump).toMatch(/^rooftec-\d{8}T\d{6}Z\.dump\.age$/);
    expect(db.some((f) => f.endsWith(".facts.json.age"))).toBe(true);
    expect(db.some((f) => f.endsWith(".dump"))).toBe(false); // nothing unencrypted is kept
    expect(readFileSync(join(tmp, "backups", "db", dump)).subarray(0, 21).toString()).toBe("age-encryption.org/v1");

    // Every synced original is in the mirror and offsite, encrypted; the pending one is not.
    for (const p of [a1, b1]) {
      const key = (await w.pool.query("select blob_key from photo where id = $1", [p.id])).rows[0].blob_key as string;
      for (const root of [join(tmp, "backups", "photos"), join(tmp, "offsite", "photos")]) {
        const enc = readFileSync(join(root, `${key}.age`));
        expect(enc.subarray(0, 21).toString()).toBe("age-encryption.org/v1");
        expect(enc.includes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
      }
    }
    expect(files(join(tmp, "offsite", "db")).filter((f) => f.startsWith("rooftec-"))).toHaveLength(3);

    for (const p of [a1, a2, b1]) expect(await durable(p.id)).not.toBeNull();
    expect(await durable(pending.id)).toBeNull();
    expect(await lastRun()).toMatchObject({ status: "ok", encrypted: true, photos_in_backup: 3, photos_copied: 3, photos_marked_durable: 3 });
  }, 120_000);

  it("copies only new originals the next night, and marks only them", async () => {
    const a3 = await photo(w.ownerA);
    const r = backup();
    expect(r.status, r.out).toBe(0);
    expect(await durable(a3.id)).not.toBeNull();
    expect(await lastRun()).toMatchObject({ status: "ok", photos_in_backup: 4, photos_copied: 1, photos_marked_durable: 1 });
  }, 120_000);

  it("recovers when the local photo mirror is lost: re-encrypts, replaces the offsite copies and stays ok", async () => {
    // A rebuilt host or a wiped disk: the mirror is gone, the offsite copies remain. age output differs every run,
    // so the re-encrypted copies no longer match the remote byte for byte; the night must still succeed.
    rmSync(join(tmp, "backups", "photos"), { recursive: true, force: true });
    // A run killed mid-encryption leaves a .part behind; it must never travel offsite.
    const stale = join(tmp, "backups", "photos", "companies", w.companyA, "photos", "zz", `${"f".repeat(64)}.age.part`);
    execFileSync("mkdir", ["-p", join(stale, "..")]);
    writeFileSync(stale, "half-written ciphertext");
    const a7 = await photo(w.ownerA);
    const r = backup();
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/backup ok: offsite: :local:/);
    expect(await durable(a7.id)).not.toBeNull();
    expect(await lastRun()).toMatchObject({ status: "ok", photos_in_backup: 5, photos_copied: 5, photos_marked_durable: 1 });
    expect(existsSync(stale)).toBe(false);
    expect(files(join(tmp, "offsite", "photos")).filter((f) => f.endsWith(".part"))).toEqual([]);
    // An older photo's replaced offsite copy still opens with the key and matches its original.
    const key = (await w.pool.query("select blob_key from photo where id = $1", [a1.id])).rows[0].blob_key as string;
    const plain = execFileSync("age", ["-d", "-i", join(tmp, "key.txt"), join(tmp, "offsite", "photos", `${key}.age`)]);
    expect(sha(plain)).toBe(a1.sha256);
  }, 120_000);

  it("encrypts a copy again when a crash left it short, instead of sending the short copy offsite", async () => {
    const key = (await w.pool.query("select blob_key from photo where id = $1", [a2.id])).rows[0].blob_key as string;
    writeFileSync(join(tmp, "backups", "photos", `${key}.age`), ""); // the copy the disk held after a hard crash
    const r = backup();
    expect(r.status, r.out).toBe(0);
    expect(await lastRun()).toMatchObject({ status: "ok", photos_copied: 1 });
    const plain = execFileSync("age", ["-d", "-i", join(tmp, "key.txt"), join(tmp, "offsite", "photos", `${key}.age`)]);
    expect(sha(plain)).toBe(a2.sha256);
  }, 120_000);

  it("encrypts the whole mirror again when the keys change, so the new key alone opens every copy", async () => {
    execFileSync("age-keygen", ["-o", join(tmp, "key2.txt")], { stdio: "ignore" });
    const second = execFileSync("age-keygen", ["-y", join(tmp, "key2.txt")], { encoding: "utf8" });
    writeFileSync(join(tmp, "recipients.txt"), readFileSync(join(tmp, "recipients.txt"), "utf8") + second);
    const r = backup();
    expect(r.status, r.out).toBe(0);
    expect(await lastRun()).toMatchObject({ status: "ok", photos_in_backup: 5, photos_copied: 5, photos_marked_durable: 0 });
    for (const p of [a1, b1]) {
      const key = (await w.pool.query("select blob_key from photo where id = $1", [p.id])).rows[0].blob_key as string;
      const plain = execFileSync("age", ["-d", "-i", join(tmp, "key2.txt"), join(tmp, "offsite", "photos", `${key}.age`)]);
      expect(sha(plain)).toBe(p.sha256);
    }
    // The next night finds every copy vouched for, and encrypts nothing.
    expect(backup().status).toBe(0);
    expect(await lastRun()).toMatchObject({ status: "ok", photos_copied: 0 });
  }, 180_000);

  it("skips a run, recording nothing, while another run holds the lock", async () => {
    const runs = async () => Number((await w.pool.query("select count(*) as n from backup_run")).rows[0].n);
    const before = await runs();
    // One process holds the lock (the shell becomes sleep, keeping the locked descriptor), so killing it frees it.
    const lock = join(tmp, "backups", ".lock");
    const holder = spawn("sh", ["-c", `exec 9>"${lock}"; flock 9; exec sleep 20`], { stdio: "ignore" });
    try {
      for (let i = 0; i < 50 && spawnSync("flock", ["-n", lock, "true"]).status === 0; i++) await new Promise((r) => setTimeout(r, 100));
      expect(spawnSync("flock", ["-n", lock, "true"]).status).not.toBe(0);
      const r = backup();
      expect(r.status, r.out).toBe(0);
      expect(r.out).toMatch(/backup skipped: another run is still going/);
      expect(await runs()).toBe(before);
    } finally {
      holder.kill();
      await new Promise((r) => holder.once("exit", r));
    }
    expect(spawnSync("flock", ["-n", lock, "true"]).status).toBe(0);
  }, 60_000);

  it("keeps the backup on the server, and marks nothing durable, when there is no key", async () => {
    const a4 = await photo(w.ownerA);
    const offsiteBefore = files(join(tmp, "offsite")).length;
    const r = backup({ BACKUP_RECIPIENTS: join(tmp, "missing-recipients.txt") });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/backup local_only: no age public key/);
    expect(files(join(tmp, "backups", "db")).some((f) => f.endsWith(".dump"))).toBe(true);
    expect(files(join(tmp, "offsite")).length).toBe(offsiteBefore);
    expect(await durable(a4.id)).toBeNull();
    expect(await lastRun()).toMatchObject({ status: "local_only", encrypted: false, remotes: [], photos_marked_durable: 0 });
  }, 120_000);

  it("refuses a KEEP_DUMPS below 1 before touching any dump, and records why", async () => {
    const before = files(join(tmp, "backups", "db")).sort();
    for (const keep of ["0", "two"]) {
      const r = backup({ KEEP_DUMPS: keep });
      expect(r.status, r.out).toBe(1);
      expect(r.out).toMatch(/backup failed: KEEP_DUMPS must be a whole number of 1 or more/);
      expect(await lastRun()).toMatchObject({ status: "failed", photos_marked_durable: 0 });
    }
    expect(files(join(tmp, "backups", "db")).sort()).toEqual(before);
  }, 120_000);

  it("records a failure, and marks nothing durable, when the offsite copy fails", async () => {
    const a5 = await photo(w.ownerA);
    const r = backup({ RCLONE_REMOTES: ":local:/proc/rooftec-cannot-write-here" });
    expect(r.status, r.out).toBe(1);
    expect(r.out).toMatch(/backup failed: the offsite copy to :local:\/proc\/rooftec-cannot-write-here failed/);
    expect(await durable(a5.id)).toBeNull();
    expect(await lastRun()).toMatchObject({ status: "failed", remotes: [], photos_marked_durable: 0 });
    // The Owner sees it.
    const status = await w.request(w.ownerA, "GET", "/api/system/backups");
    expect(status.body.notice).toMatchObject({ level: "alert" });
    expect(status.body.notice.message).toMatch(/The last backup failed \(.+\): an offsite copy failed\./);
    expect(status.body.notice.message).not.toMatch(/:local:|\/proc|photos in the backup/);
    expect((await w.request(w.crewA, "GET", "/api/system/backups")).status).toBe(403);
    // Local dumps are pruned to KEEP_DUMPS.
    expect(files(join(tmp, "backups", "db")).filter((f) => f.endsWith(".sha256")).length).toBeLessThanOrEqual(3);
  }, 120_000);

  it("fails the run for an original that changed on the server, and marks only the sound photos durable", async () => {
    const a6 = await photo(w.ownerA);
    const key = (await w.pool.query("select blob_key from photo where id = $1", [a6.id])).rows[0].blob_key as string;
    const original = readFileSync(join(w.blobDir, key));
    original[100] = original[100]! ^ 0xff; // the disk changed a byte after upload
    writeFileSync(join(w.blobDir, key), original);
    const earlier = (await w.pool.query<{ id: string }>("select id from photo where state = 'synced' and durable_at is null and id <> $1", [a6.id])).rows.map((r) => r.id);
    expect(earlier.length).toBeGreaterThan(0); // photos the local-only and failed nights left on the phones
    const r = backup();
    expect(r.status, r.out).toBe(1);
    expect(r.out).toMatch(/backup failed: photo .+'s original does not match its SHA-256/);
    expect(await durable(a6.id)).toBeNull();
    // The run's detail is installation-wide: another company's Owner sees the reason, never the photo's id.
    const notice = (await w.request(w.ownerB, "GET", "/api/system/backups")).body.notice;
    expect(notice).toMatchObject({ level: "alert", message: expect.stringMatching(/a photo's original did not match its fingerprint and was moved aside/) });
    expect(notice.message).not.toContain(a6.id);
    expect(notice.message).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    // The corrupt original is moved aside, not deleted, so the server reports it missing and the phone, which
    // kept the photo because it is not durable, sends it again.
    expect(existsSync(join(w.blobDir, key))).toBe(false);
    expect(readdirSync(join(w.blobDir, key, "..")).some((f) => f.startsWith(`${key.split("/").pop()}.corrupt-`))).toBe(true);
    const status = await w.request(w.ownerA, "GET", `/api/photos?ids=${a6.id}`);
    expect(status.body).toEqual([expect.objectContaining({ id: a6.id, originalStored: false, state: "synced" })]);
    for (const id of earlier) expect(await durable(id)).not.toBeNull();
    expect(existsSync(join(tmp, "offsite", "photos", `${key}.age`))).toBe(false);
  }, 120_000);

  it("restores the offsite copy into an isolated database that matches the backup's snapshot, photo by photo", async () => {
    const sums = files(join(tmp, "offsite", "db")).filter((f) => f.endsWith(".sha256")).sort();
    const first = join(tmp, "offsite", "db", sums[0]!);
    const r = drill(first, join(tmp, "restore"));
    restored = /Restored database: (\S+)\./.exec(r.stdout)?.[1] ?? null;
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    expect(r.stdout).toMatch(/RECONCILED: counts, hashes, relationships and tenant access match\./);
    expect(r.stdout).toMatch(/PHOTOS VERIFIED: 3 originals match their SHA-256\./);
    // The restore is the first night's backup, not today's live data: the photos taken since are not in it.
    const copy = new pg.Pool({ connectionString: `${serverBase}${restored}`, max: 1 });
    try {
      expect(Number((await copy.query("select count(*) as n from photo where state = 'synced'")).rows[0].n)).toBe(3);
      expect(Number((await copy.query("select count(*) as n from photo where durable_at is not null")).rows[0].n)).toBe(0);
    } finally {
      await endPool(copy);
    }
    expect(readFileSync(join(tmp, "restore", "blobs", (await w.pool.query("select blob_key from photo where id = $1", [b1.id])).rows[0].blob_key)).length).toBe(40_000);
  }, 120_000);

  it("fails the drill when the restore does not match the facts saved with the backup", () => {
    const dir = join(tmp, "offsite", "db");
    const sums = files(dir).filter((f) => f.endsWith(".sha256")).sort();
    const base = sums[1]!.replace(".sha256", "");
    // Someone with the key rewrites the facts and the checksum list: only the reconcile can notice.
    const facts = JSON.parse(execFileSync("age", ["-d", "-i", join(tmp, "key.txt"), join(dir, `${base}.facts.json.age`)], { encoding: "utf8" }));
    facts.tables.photo.hash = "0".repeat(32);
    writeFileSync(join(tmp, "facts-altered.json"), JSON.stringify(facts));
    execFileSync("age", ["-R", join(tmp, "recipients.txt"), "-o", join(dir, `${base}.facts.json.age`), join(tmp, "facts-altered.json")]);
    writeFileSync(join(dir, `${base}.sha256`), execFileSync("sha256sum", [`${base}.dump.age`, `${base}.facts.json.age`], { cwd: dir, encoding: "utf8" }));
    const r = drill(join(dir, sums[1]!), join(tmp, "restore-2"));
    const name = /Restored database: (\S+)\./.exec(r.stdout)?.[1];
    if (name) alsoRestored.push(name);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/PROBLEM: photo: the same count but different content/);
    expect(r.stdout).toMatch(/NOT RECONCILED/);
  }, 120_000);

  it("refuses a restore whose files no longer match their SHA-256 list", async () => {
    const sums = files(join(tmp, "offsite", "db")).filter((f) => f.endsWith(".sha256")).sort();
    const facts = join(tmp, "offsite", "db", sums[0]!.replace(".sha256", ".facts.json.age"));
    const bytes = readFileSync(facts);
    bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 0xff;
    writeFileSync(facts, bytes);
    const r = spawnSync("sh", ["ops/backup/restore-check.sh", join(tmp, "offsite", "db", sums[0]!)], {
      encoding: "utf8",
      env: { ...process.env, AGE_IDENTITY: join(tmp, "key.txt"), ROOFTEC_PSQL: `${PSQL} -v ON_ERROR_STOP=1`, RESTORE_RECORD_DB: dbUrl },
    });
    expect(r.status).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toMatch(/FAILED/);
    // A drill that stops early still leaves its one record, as failed (migration 081).
    const rows = (await w.pool.query("select result, detail from restore_check where result = 'failed' and backup_file = $1", [sums[0]!])).rows;
    expect(rows).toHaveLength(1);
    // Decrypted data never outlives a drill that stopped early, in a folder the script made itself.
    const folder = /Working folder for decrypted files: (\S+)/.exec(r.stdout)?.[1];
    expect(folder).toBeTruthy();
    expect(existsSync(folder!)).toBe(false);
  });
});
