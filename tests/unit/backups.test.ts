import { describe, expect, it } from "vitest";

import { type BackupRunSummary, backupNotice, MAX_DATA_LOSS_HOURS, RUN_GRACE_HOURS } from "../../server/backups";

// The Owner/Admin notice about backups (T9; A11/S45 failure notification; PHO-2 at most 24 hours of data loss).
const now = new Date("2026-11-07T15:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const run = (status: BackupRunSummary["status"], finishedHoursAgo: number | null, over: Partial<BackupRunSummary> = {}): BackupRunSummary => ({
  status,
  startedAt: hoursAgo((finishedHoursAgo ?? 0) + 0.1),
  finishedAt: finishedHoursAgo === null ? null : hoursAgo(finishedHoursAgo),
  encrypted: status === "ok",
  offsite: status === "ok",
  detail: null,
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
    const n = backupNotice([run("failed", 1, { detail: "the offsite copy to r2: failed" }), run("ok", 25)], now);
    expect(n).toMatchObject({ level: "alert", message: expect.stringMatching(/The last backup failed \(.+\): the offsite copy to r2: failed/) });
  });

  it("never shows photo ids or installation-wide counts: the runs cover every company on the server", () => {
    const detail =
      "photo 2f1c9e7a-1b2c-4d3e-8f90-a1b2c3d4e5f6's original is missing on the server; photo 9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d's original does not match its SHA-256. 412 photos in the backup, 3 new, 0 marked durable";
    const n = backupNotice([run("failed", 1, { detail })], now);
    expect(n.level).toBe("alert");
    expect(n.message).toContain("a photo's original is missing on the server; a photo's original does not match its SHA-256.");
    expect(n.message).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
    expect(n.message).not.toMatch(/412 photos/);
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
