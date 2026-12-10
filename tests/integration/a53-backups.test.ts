import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADMIN_URL, createWorld, hasDatabase, type Member, type World } from "./helpers";

// A53: what the nightly backup gained (plan 3.5): the free disk space and the second copy's result are recorded; the
// second copy goes to a storage account outside AWS when its setting is present, says "not configured" when it is not,
// and a failed second copy raises the backup notice; and with the S3 photo store on, the night's photos are read from
// the photo bucket through the server's role. The bucket here is a stand-in HTTP server: it serves objects, refuses to
// list and to write (the role cannot), and accepts any signature. No AWS, no account, no real key.
const has = (cmd: string) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const tools = has("age") && has("age-keygen") && has("rclone");
if (process.env.CI && !tools) throw new Error("CI needs age and rclone for the backup tests (ci.yml installs them).");
const PG_DUMP = process.env.PG_DUMP ?? "pg_dump";

describe.skipIf(!hasDatabase || !tools)("A53: second copy, free disk space and the photo bucket as the source", () => {
  let w: World;
  let tmp: string;
  let dbUrl: string;
  let bucket: Server;
  let bucketUrl: string;
  /** What the stand-in bucket serves: key to bytes. A missing key answers 404. */
  const objects = new Map<string, Buffer>();
  const requests: string[] = [];

  beforeAll(async () => {
    w = await createWorld();
    tmp = mkdtempSync(join(tmpdir(), "rooftec-a53-"));
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${w.dbName}`;
    dbUrl = u.toString();
    spawnSync("age-keygen", ["-o", join(tmp, "key.txt")], { stdio: "ignore" });
    writeFileSync(join(tmp, "recipients.txt"), spawnSync("age-keygen", ["-y", join(tmp, "key.txt")], { encoding: "utf8" }).stdout);
    bucket = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://stand-in");
      requests.push(`${req.method} ${url.pathname}${url.search}`);
      const deny = (status: number, code: string) => {
        res.writeHead(status, { "content-type": "application/xml" });
        res.end(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`);
      };
      if (!req.headers.authorization) return deny(403, "AccessDenied"); // credentials come from the environment, as from a role
      if (req.method !== "GET" && req.method !== "HEAD") return deny(403, "AccessDenied"); // the role cannot write or delete
      const m = /^\/photo-test\/(.+)$/.exec(url.pathname);
      if (!m) return deny(403, "AccessDenied"); // a list (bucket root) is refused: the role cannot list the photo bucket
      const bytes = objects.get(decodeURIComponent(m[1]!));
      if (!bytes) return deny(404, "NoSuchKey");
      res.writeHead(200, {
        "content-length": bytes.length,
        etag: `"${createHash("md5").update(bytes).digest("hex")}"`,
        "last-modified": new Date("2026-11-20T12:00:00Z").toUTCString(),
        "content-type": "application/octet-stream",
      });
      res.end(req.method === "HEAD" ? undefined : bytes);
    });
    await new Promise<void>((resolve) => bucket.listen(0, "127.0.0.1", resolve));
    bucketUrl = `http://127.0.0.1:${(bucket.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    bucket?.close();
    await w?.close();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  let lat = 43.2;
  async function photo(owner: Member): Promise<{ id: string; key: string; bytes: Buffer }> {
    lat += 0.01;
    const p = await w.request(owner, "POST", "/api/projects", {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Tear-off",
      nextActionDue: "2026-11-20",
      property: { lat, lng: -96.75 },
    });
    const bytes = randomBytes(30_000);
    bytes.set([0xff, 0xd8, 0xff, 0xe0], 0);
    const m = { id: randomUUID(), projectId: p.body.project.id, stage: "before_work", capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: sha(bytes) };
    expect((await w.request(owner, "POST", "/api/photos", m)).status).toBe(201);
    const r = await w.send(owner, "PUT", `/api/photos/${m.id}/content`, bytes, { "content-type": "application/octet-stream", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` });
    expect(r.body.state).toBe("synced");
    const key = (await w.pool.query("select blob_key from photo where id = $1", [m.id])).rows[0].blob_key as string;
    return { id: m.id, key, bytes };
  }

  // Async: the stand-in bucket lives in this process, so a blocking spawn would starve it.
  function backup(over: Record<string, string> = {}): Promise<{ status: number | null; out: string }> {
    return new Promise((resolve) => {
      const child = spawn("sh", ["ops/backup/backup.sh"], {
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
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (status) => resolve({ status, out }));
    });
  }
  const lastRun = async () => (await w.pool.query("select * from backup_run order by started_at desc limit 1")).rows[0];
  const durable = async (id: string) => (await w.pool.query<{ d: Date | null }>("select durable_at as d from photo where id = $1", [id])).rows[0]!.d;
  const files = (dir: string) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String) : []);

  it("with no second-copy setting, succeeds, says the second copy is not configured, and records it with the free disk space", async () => {
    const p = await photo(w.ownerA);
    const r = await backup();
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/backup ok: offsite: :local:.*second copy: not configured/);
    const run = await lastRun();
    expect(run).toMatchObject({ status: "ok", second_copy: "not_configured" });
    expect(Number(run.free_disk_bytes)).toBeGreaterThan(0);
    expect(Number(run.disk_total_bytes)).toBeGreaterThanOrEqual(Number(run.free_disk_bytes));
    expect(await durable(p.id)).not.toBeNull();
    // The Owner's notice is untouched: nothing to raise.
    expect((await w.request(w.ownerA, "GET", "/api/system/backups")).body.notice.level).toBe("ok");
    // The app's login reads the disk figures (migration 081) and still not the second copy's result (the column grant of migration 006).
    const priv = await w.pool.query("select has_column_privilege('rooftec_app', 'backup_run', 'free_disk_bytes', 'select') as a, has_column_privilege('rooftec_app', 'backup_run', 'second_copy', 'select') as b");
    expect(priv.rows[0]).toEqual({ a: true, b: false });
  }, 120_000);

  it("copies a second time to the storage account outside AWS, verifies it there, and records ok", async () => {
    await photo(w.ownerA);
    const r = await backup({ SECOND_COPY_REMOTES: `:local:${join(tmp, "outside")}` });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/second copy: ok/);
    expect(await lastRun()).toMatchObject({ status: "ok", second_copy: "ok" });
    expect((await lastRun()).remotes).toHaveLength(2);
    expect(files(join(tmp, "outside", "db")).filter((f) => f.endsWith(".dump.age"))).toHaveLength(1);
    expect(files(join(tmp, "outside", "photos")).filter((f) => f.endsWith(".age")).length).toBeGreaterThan(0);
    expect(files(join(tmp, "outside")).some((f) => f.endsWith(".meta") || f.includes(".part"))).toBe(false);
  }, 120_000);

  it("fails the run, and raises the backup notice, when the second copy fails", async () => {
    const p = await photo(w.ownerA);
    const r = await backup({ SECOND_COPY_REMOTES: ":local:/proc/rooftec-outside-cannot-write" });
    expect(r.status, r.out).toBe(1);
    expect(r.out).toMatch(/backup failed: the second offsite copy to :local:\/proc\/rooftec-outside-cannot-write failed\..*second copy: failed/);
    expect(await lastRun()).toMatchObject({ status: "failed", second_copy: "failed" });
    // The first copy verified, so its photos are durable; the failure still shows.
    expect(await durable(p.id)).not.toBeNull();
    const notice = (await w.request(w.ownerA, "GET", "/api/system/backups")).body.notice;
    expect(notice.level).toBe("alert");
    expect(notice.message).toMatch(/The last backup failed \(.+\): the second copy, outside AWS, failed\./);
    expect(notice.message).not.toMatch(/proc|:local:/);
  }, 120_000);

  it("records the second copy as skipped when nothing could go offsite (no key)", async () => {
    const r = await backup({ BACKUP_RECIPIENTS: join(tmp, "missing-recipients.txt"), SECOND_COPY_REMOTES: `:local:${join(tmp, "outside")}` });
    expect(r.status, r.out).toBe(0);
    expect(await lastRun()).toMatchObject({ status: "local_only", second_copy: "skipped" });
  }, 120_000);

  // The stand-in differs from the real bucket in two ways only: its endpoint, and provider=Other, because rclone 1.60
  // names a bucket in the host for provider=AWS (photo-test.127.0.0.1) and the stand-in has no wildcard name. The role's
  // credentials come from the environment here (the metadata service is switched off: this sandbox has none).
  const s3 = () => ({
    PHOTO_SOURCE: `:s3,provider=Other,env_auth=true,region=us-east-2,no_check_bucket=true,endpoint='${bucketUrl}':photo-test`,
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_ACCESS_KEY_ID: "AKIASTANDIN",
    AWS_SECRET_ACCESS_KEY: "stand-in-secret-for-tests",
    AWS_CA_BUNDLE: "", // this sandbox's proxy sets one, which rclone's S3 client cannot load
    ROOFTEC_PHOTOS: join(tmp, "no-photos-on-this-disk"), // proves the originals come from the bucket, not the disk
    BACKUP_DIR: join(tmp, "backups-s3"),
    RCLONE_REMOTES: `:local:${join(tmp, "offsite-s3")}`,
  });

  it("reads the night's photos from the photo bucket through the role (get only), copies and verifies them as before, and marks them durable", async () => {
    const a = await photo(w.ownerA);
    const b = await photo(w.ownerB);
    // Every synced photo so far is in the stand-in bucket, which is what the app would have put there.
    for (const row of (await w.pool.query<{ blob_key: string }>("select blob_key from photo where state = 'synced'")).rows) {
      objects.set(row.blob_key, readFileSync(join(w.blobDir, row.blob_key)));
    }
    requests.length = 0;
    const r = await backup(s3());
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/backup ok: offsite: :local:.*second copy: not configured/);
    const run = await lastRun();
    expect(run).toMatchObject({ status: "ok", photos_copied: objects.size });
    expect(await durable(a.id)).not.toBeNull();
    expect(await durable(b.id)).not.toBeNull();
    // Only reads reached the bucket: no write, no delete, no list.
    expect(requests.length).toBeGreaterThan(0);
    for (const q of requests) expect(q, q).toMatch(/^(GET|HEAD) \/photo-test\/companies\//);
    // The offsite copy opens with the key and matches the original.
    const plain = spawnSync("age", ["-d", "-i", join(tmp, "key.txt"), join(tmp, "offsite-s3", "photos", `${a.key}.age`)]).stdout;
    expect(sha(plain)).toBe(sha(a.bytes));
    // No original was kept on disk by the run.
    expect(files(join(tmp, "backups-s3", ".")).some((f) => f.includes(".run."))).toBe(false);
    // The restore drill still works from this offsite copy.
    const drill = spawnSync("sh", ["ops/backup/restore-check.sh", join(tmp, "offsite-s3", "db", files(join(tmp, "offsite-s3", "db")).find((f) => f.endsWith(".sha256"))!)], {
      encoding: "utf8",
      env: {
        ...process.env,
        AGE_IDENTITY: join(tmp, "key.txt"),
        PHOTO_MIRROR: join(tmp, "offsite-s3", "photos"),
        RESTORE_WORK: join(tmp, "restore-s3"),
        DATABASE_URL: dbUrl,
        ROOFTEC_CLI: "node server/cli.js",
        ROOFTEC_PSQL: `${process.env.PSQL ?? "psql"} -v ON_ERROR_STOP=1`,
        ROOFTEC_PG_RESTORE: `${process.env.PG_RESTORE ?? "pg_restore"} --no-owner --exit-on-error`,
        RESTORE_ADMIN_DB: ADMIN_URL!,
        RESTORE_RECORD_DB: dbUrl,
        RESTORE_TARGET_PREFIX: new URL("/", ADMIN_URL!).toString(),
      },
    });
    // The drill wrote its one record (migration 081).
    const checks = await w.pool.query("select result, detail from restore_check order by checked_at desc");
    expect(checks.rows[0]).toMatchObject({ result: "passed" });
    const name = /Restored database: (\S+)\./.exec(drill.stdout)?.[1];
    expect(drill.status, `${drill.stdout}\n${drill.stderr}`).toBe(0);
    expect(drill.stdout).toMatch(/PHOTOS VERIFIED: \d+ originals match their SHA-256\./);
    if (name) await w.pool.query(`drop database if exists ${name} with (force)`).catch(() => undefined);
  }, 180_000);

  it("fails the run, and copies nothing from it, for a photo the bucket cannot give or gives wrong", async () => {
    const missing = await photo(w.ownerA);
    const wrong = await photo(w.ownerA);
    objects.set(wrong.key, Buffer.from(wrong.bytes.map((x, i) => (i === 100 ? x ^ 0xff : x))));
    // `missing` is not in the bucket at all.
    const r = await backup(s3());
    expect(r.status, r.out).toBe(1);
    expect(r.out).toMatch(new RegExp(`photo ${missing.id}'s original could not be read from the photo bucket`));
    expect(r.out).toMatch(new RegExp(`photo ${wrong.id}'s original in the photo bucket does not match its SHA-256`));
    expect(await durable(missing.id)).toBeNull();
    expect(await durable(wrong.id)).toBeNull();
    expect(existsSync(join(tmp, "offsite-s3", "photos", `${wrong.key}.age`))).toBe(false);
    const notice = (await w.request(w.ownerA, "GET", "/api/system/backups")).body.notice;
    expect(notice.message).toMatch(/could not be read from the photo bucket/);
    expect(notice.message).toMatch(/in the photo bucket did not match its fingerprint/);
    expect(notice.message).not.toContain(missing.id);
  }, 180_000);

  it("the backup bucket is a remote through the role: BACKUP_BUCKET becomes an env_auth S3 remote with no key", () => {
    const text = readFileSync("ops/backup/backup.sh", "utf8");
    expect(text).toContain(":s3,provider=AWS,env_auth=true,region=%s,no_check_bucket=true:%s");
    expect(text).not.toMatch(/access_key_id|secret_access_key|AWS_SECRET/i);
  });
});
