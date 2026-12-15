import { readdirSync, readFileSync } from "node:fs";

import { CONSTANTS } from "@rooftec/domain/server";
import { describe, expect, it } from "vitest";

import { type BackupRunSummary, backupNotice, DISK_WARN_PCT, diskFigures, diskOverLimit, MAX_DATA_LOSS_HOURS, publicReason, RUN_GRACE_HOURS, STORED_FILE_TABLES, STORED_FILES_SQL } from "../../server/backups";

// The Owner/Admin notice about backups (T9; A11/S45 failure notification; PHO-2 at most 24 hours of data loss).
const now = new Date("2026-11-07T15:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const run = (status: BackupRunSummary["status"], finishedHoursAgo: number | null, over: Partial<BackupRunSummary> = {}): BackupRunSummary => ({
  status,
  startedAt: hoursAgo((finishedHoursAgo ?? 0) + 0.1),
  finishedAt: finishedHoursAgo === null ? null : hoursAgo(finishedHoursAgo),
  encrypted: status === "ok",
  offsite: status === "ok",
  reason: null,
  ...over,
});

describe("backupNotice", () => {
  it("reads PHO-2's 24 hours from constants.md", () => {
    expect(MAX_DATA_LOSS_HOURS).toBe(24);
    expect(RUN_GRACE_HOURS).toBe(2);
  });

  it("is quiet after a recent, encrypted backup with an offsite copy", () => {
    expect(backupNotice([run("ok", 12)], now)).toMatchObject({ level: "ok" });
  });

  it("warns before the first backup, and while backups stay on the server", () => {
    expect(backupNotice([], now)).toMatchObject({ level: "warn", message: expect.stringMatching(/No backup has run.*Photos stay on the crew phones/) });
    expect(backupNotice([run("local_only", 3)], now)).toMatchObject({ level: "warn", message: expect.stringMatching(/no offsite copy yet/) });
  });

  it("alerts on a failed run, with its reason, ahead of anything else", () => {
    const n = backupNotice([run("failed", 1, { reason: publicReason("the offsite copy to r2:rooftec-backups failed. 3 photos in the backup, 0 new, 0 marked durable") }), run("ok", 25)], now);
    expect(n).toMatchObject({ level: "alert", message: expect.stringMatching(/The last backup failed \(.+\): an offsite copy failed\. Photos stay/) });
  });

  it("gives Owner/Admin a reason without photo ids, counts or remote names: the runs cover every company", () => {
    const detail =
      "photo 2f1c9e7a-1b2c-4d3e-8f90-a1b2c3d4e5f6's original is missing on the server; photo 9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d's original does not match its SHA-256 (moved aside so the phone sends it again); the offsite copy to r2:deyoung-private-bucket failed. 412 photos in the backup, 3 new, 0 marked durable";
    const reason = publicReason(detail)!;
    expect(reason).toBe(
      "a photo's original is missing on the server; a photo's original did not match its fingerprint and was moved aside for the phone to send again; an offsite copy failed",
    );
    expect(reason).not.toMatch(/[0-9a-f]{8}-|412|deyoung-private-bucket|r2:/);
    expect(publicReason("stopped while copying offsite (exit 2)")).toBe("the backup stopped while copying offsite");
    expect(publicReason("something nobody planned for: /etc/secret")).toBe("see the server's backup log (journalctl -u rooftec-backup)");
    expect(publicReason("photo x's original is missing on the server and its backup copy is encrypted to an earlier key set")).toBe(
      "a photo's original is missing on the server, and its backup copy is still encrypted to an earlier key",
    );
    expect(publicReason(null)).toBeNull();
  });

  it("words the A53 failures without remote names, bucket names or photo ids", () => {
    expect(publicReason("the second offsite copy to b2:rooftec-private failed. 3 photos in the backup, 0 new, 0 marked durable; second copy: failed")).toBe("the second copy, outside AWS, failed");
    // The first copy's reason is not mistaken for the second's, and both can be told together.
    expect(publicReason("the offsite copy to :s3,provider=AWS,env_auth=true,region=us-east-2,no_check_bucket=true:rooftec-backups-111 failed; the second offsite copy to b2:x failed")).toBe(
      "an offsite copy failed; the second copy, outside AWS, failed",
    );
    const id = "2f1c9e7a-1b2c-4d3e-8f90-a1b2c3d4e5f6";
    expect(publicReason(`photo ${id}'s original could not be read from the photo bucket; photo ${id}'s original in the photo bucket does not match its SHA-256 (left as it is)`)).toBe(
      "a photo's original could not be read from the photo bucket; a photo's original in the photo bucket did not match its fingerprint",
    );
    // The disk store's wording keeps its own reason: the bucket's mismatch does not claim the photo was moved aside.
    expect(publicReason(`photo ${id}'s original does not match its SHA-256 (moved aside so the phone sends it again)`)).toMatch(/moved aside/);
    expect(publicReason(`photo ${id}'s original in the photo bucket does not match its SHA-256 (left as it is)`)).not.toMatch(/moved aside/);
  });

  it("alerts when no backup has completed within 24 hours plus the run's two", () => {
    expect(backupNotice([run("ok", 25.9)], now).level).toBe("ok");
    expect(backupNotice([run("ok", 26.1)], now)).toMatchObject({ level: "alert", message: expect.stringMatching(/No backup has completed in the last 24 hours \(PHO-2\); the last one finished/) });
  });

  it("judges by the last finished run while one is running", () => {
    expect(backupNotice([run("running", null), run("ok", 10)], now).level).toBe("ok");
    expect(backupNotice([run("running", null)], now).level).toBe("warn");
  });
});

// A50a: the backups disk figure and its 80% line.
describe("diskFigures and diskOverLimit", () => {
  it("is null when either figure is unknown, never 0", () => {
    expect(diskFigures(null, null)).toBeNull();
    expect(diskFigures("500", null)).toBeNull();
    expect(diskFigures(undefined, "1000")).toBeNull();
    expect(diskFigures("", "1000")).toBeNull();
    expect(diskFigures("0", "0")).toBeNull();
    expect(diskFigures("2000", "1000")).toBeNull();
  });

  it("works out the used share from bigint text, with one decimal", () => {
    expect(diskFigures("600", "1000")).toEqual({ freeBytes: 600, totalBytes: 1000, usedPct: 40 });
    expect(diskFigures("0", "1000")).toEqual({ freeBytes: 0, totalBytes: 1000, usedPct: 100 });
    expect(diskFigures("166", "1000")?.usedPct).toBe(83.4);
  });

  it("is over only above 80% used, in whole bytes", () => {
    expect(DISK_WARN_PCT).toBe(80);
    // The line comes from PHO-6 in constants.md, not from a literal in the server.
    expect(DISK_WARN_PCT).toBe(Number(CONSTANTS["PHO-6"].warnAbovePercent));
    expect(diskOverLimit(diskFigures("200", "1000"))).toBe(false);
    expect(diskOverLimit(diskFigures("199", "1000"))).toBe(true);
    expect(diskOverLimit(null)).toBe(false);
  });

  it("tests the crossing on the raw ratio, not the rounded share", () => {
    const over = diskFigures("19996", "100000"); // 80.004% used: shows as 80, is over
    expect(over?.usedPct).toBe(80);
    expect(diskOverLimit(over)).toBe(true);
    const under = diskFigures("20004", "100000"); // 79.996% used: shows as 80, is not over
    expect(under?.usedPct).toBe(80);
    expect(diskOverLimit(under)).toBe(false);
  });
});

// Owner 8: every original the app stores is backed up, not only photos, and a stored file's problem is never told as a photo's.
describe("owner 8: every stored original is in the backup", () => {
  /** Each table a migration creates with a blob_key column (the tables whose rows name an original in the blob store). */
  const tablesWithBlobs = (): string[] => {
    const found = new Set<string>();
    for (const f of readdirSync("db/migrations").filter((n) => n.endsWith(".sql"))) {
      const sql = readFileSync(`db/migrations/${f}`, "utf8");
      for (const m of sql.matchAll(/create table (?:if not exists )?(\w+) \(([\s\S]*?)\n\);/gi)) if (/\bblob_key\b/.test(m[2]!)) found.add(m[1]!);
      for (const m of sql.matchAll(/alter table (?:only )?(\w+)[^;]*add column (?:if not exists )?blob_key\b/gi)) found.add(m[1]!);
    }
    return [...found].sort();
  };

  it("the snapshot lists every table with a blob_key besides photo, and the restore drill checks the same tables", () => {
    expect(tablesWithBlobs()).toEqual(["photo", ...STORED_FILE_TABLES].sort());
    const drill = readFileSync("ops/backup/restore-check.sh", "utf8");
    for (const t of STORED_FILE_TABLES) expect(STORED_FILES_SQL).toContain(`from ${t}`);
    // The drill asks each table it has (an older dump may lack one), from one list that must be the same.
    expect(/^for t in (.+); do$/m.exec(drill)?.[1]?.split(" ")).toEqual([...STORED_FILE_TABLES]);
    expect(readFileSync("ops/backup/backup.sh", "utf8")).toContain("s/^FILE //p");
  });

  it("a stored file's problem reads as a stored file's, in the Owner's words, with no id; a photo's stays a photo's", () => {
    const id = "2f1c9e7a-1b2c-4d3e-8f90-a1b2c3d4e5f6";
    expect(publicReason(`job file ${id}'s original is missing on the server. 0 photos in the backup`)).toBe("a stored file's original is missing on the server");
    expect(publicReason(`model file ${id}'s original is missing on the server and its backup copy is encrypted to an earlier key set`)).toBe("a stored file's original is missing on the server, and its backup copy is still encrypted to an earlier key");
    expect(publicReason(`studio file ${id}'s original does not match its SHA-256 (left in place)`)).toBe("a stored file's original did not match its fingerprint and was left in place");
    expect(publicReason(`job file ${id} has an unexpected key`)).toBe("a stored file's record has an unexpected storage key");
    expect(publicReason(`job file ${id}'s original could not be read from the photo bucket`)).toBe("a stored file's original could not be read from the photo bucket");
    expect(publicReason(`model file ${id}'s original in the photo bucket does not match its SHA-256 (left as it is)`)).toBe("a stored file's original in the photo bucket did not match its fingerprint");
    expect(publicReason(`photo ${id}'s original is missing on the server; job file ${id}'s original is missing on the server`)).toBe("a photo's original is missing on the server; a stored file's original is missing on the server");
    expect(publicReason(`photo ${id}'s original does not match its SHA-256 (moved aside so the phone sends it again)`)).toBe("a photo's original did not match its fingerprint and was moved aside for the phone to send again");
  });
});
