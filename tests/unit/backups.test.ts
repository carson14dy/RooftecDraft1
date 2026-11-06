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

  it("alerts when no backup has completed within 24 hours plus the run's two", () => {
    expect(backupNotice([run("ok", 25.9)], now).level).toBe("ok");
    expect(backupNotice([run("ok", 26.1)], now)).toMatchObject({ level: "alert", message: expect.stringMatching(/No backup has completed in the last 24 hours \(PHO-2\); the last one finished/) });
  });

  it("judges by the last finished run while one is running", () => {
    expect(backupNotice([run("running", null), run("ok", 10)], now).level).toBe("ok");
    expect(backupNotice([run("running", null)], now).level).toBe("warn");
  });
});
