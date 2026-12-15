import { CONSTANTS } from "@rooftec/domain/server";
import type pg from "pg";

import { describeDatabase } from "./reconcile";

/**
 * Backups (T9's backup part, backup-restore.md, photo-contract.md item 3).
 *
 * The nightly script (ops/backup/backup.sh) drives these through server/cli.js:
 *   1. backup-start records a run;
 *   2. backup-snapshot holds one database snapshot open while pg_dump saves exactly that snapshot, and reports
 *      the snapshot's facts (counts, hashes, relationships, tenant rows) and its synced photos;
 *   3. once the dump and photos are copied offsite and verified, mark-durable sets durable_at for those photos,
 *      and only those: durable means inside a completed offsite backup, so the phones may let go;
 *   4. backup-finish records the outcome, which the Owner sees (backupNotice).
 * The restore drill (ops/backup/restore-check.sh) uses reconcile-facts, and checks photos itself.
 */

export const MAX_DATA_LOSS_HOURS = Number(CONSTANTS["PHO-2"].maxDataLossHours);
/** Time for the nightly run itself, after PHO-2's window, before the Owner is warned. */
export const RUN_GRACE_HOURS = 2;

export type BackupStatus = "running" | "ok" | "local_only" | "failed";

export interface BackupRunSummary {
  status: BackupStatus;
  startedAt: string;
  finishedAt: string | null;
  encrypted: boolean;
  offsite: boolean;
  /** publicReason of the run's detail: safe for every company's Owner/Admin. */
  reason: string | null;
}

export interface BackupNotice {
  level: "ok" | "warn" | "alert";
  /** The notice in English, for the backups route. */
  message: string;
  /**
   * Which sentence this is, and the values that fill it (a date, a number of hours, the run's reason), so a reader's bell can
   * word it in their own language from the word files (server/notifications.ts). The reason is typed text, as it is.
   */
  code: "none" | "failed" | "failed_reason" | "stale" | "stale_last" | "local_only" | "ok";
  values: string[];
}

const when = (iso: string) => new Date(iso).toISOString().replace("T", " ").slice(0, 16) + " UTC";

/** Known reasons, in the words Owner/Admin reads. The first matching pattern of each line wins. */
const REASONS: Array<[RegExp, string]> = [
  [/photo \S+'s original is missing on the server and its backup copy is encrypted to an earlier key set/, "a photo's original is missing on the server, and its backup copy is still encrypted to an earlier key"],
  [/photo \S+'s original is missing on the server(?! and its backup copy)/, "a photo's original is missing on the server"],
  [/photo \S+'s original does not match its SHA-256/, "a photo's original did not match its fingerprint and was moved aside for the phone to send again"],
  [/photo \S+ has an unexpected key/, "a photo record has an unexpected storage key"],
  [/the offsite copy to .+ failed/, "an offsite copy failed"],
  [/the second offsite copy to .+ failed/, "the second copy, outside AWS, failed"],
  [/photo \S+'s original could not be read from the photo bucket/, "a photo's original could not be read from the photo bucket"],
  [/photo \S+'s original in the photo bucket does not match its SHA-256/, "a photo's original in the photo bucket did not match its fingerprint"],
  // Owner 8: the other stored originals (job files and crew papers, model files, studio files), in the same words.
  [/(?:job|model|studio|stored) file \S+'s original is missing on the server and its backup copy is encrypted to an earlier key set/, "a stored file's original is missing on the server, and its backup copy is still encrypted to an earlier key"],
  [/(?:job|model|studio|stored) file \S+'s original is missing on the server(?! and its backup copy)/, "a stored file's original is missing on the server"],
  [/(?:job|model|studio|stored) file \S+'s original does not match its SHA-256/, "a stored file's original did not match its fingerprint and was left in place"],
  [/(?:job|model|studio|stored) file \S+ has an unexpected key/, "a stored file's record has an unexpected storage key"],
  [/(?:job|model|studio|stored) file \S+'s original could not be read from the photo bucket/, "a stored file's original could not be read from the photo bucket"],
  [/(?:job|model|studio|stored) file \S+'s original in the photo bucket does not match its SHA-256/, "a stored file's original in the photo bucket did not match its fingerprint"],
  [/marking the photos durable failed/, "marking photos as backed up failed"],
  [/KEEP_DUMPS must be/, "the KEEP_DUMPS setting must be a whole number of 1 or more"],
  [/snapshot could not be taken|snapshot did not start/, "the database snapshot could not be taken"],
  [/run could not be recorded|did not return a run id/, "the database could not be reached"],
  [/no age public key/, "no backup key is on the server yet"],
  [/no offsite remote is set/, "no offsite copy is set up yet"],
];

/**
 * A run's reason as Owner/Admin may read it. backup_run covers every company on the server, so photo ids,
 * counts and remote names stay in the full detail (the server's journal), and the app gets only these words.
 */
export function publicReason(detail: string | null | undefined): string | null {
  if (!detail) return null;
  const found = REASONS.filter(([pattern]) => pattern.test(detail)).map(([, words]) => words);
  const stopped = /stopped while ([a-z ]+) \(exit \d+\)/.exec(detail);
  if (stopped) found.push(`the backup stopped while ${stopped[1]}`);
  return found.length ? [...new Set(found)].join("; ") : "see the server's backup log (journalctl -u rooftec-backup)";
}

/**
 * What Owner/Admin should know about backups (A11/S45: failure notification). Pure. `runs` is newest first.
 * A failure outranks an overdue backup, which outranks a backup with no offsite copy.
 */
export function backupNotice(runs: BackupRunSummary[], now: Date): BackupNotice {
  const finished = runs.filter((r) => r.status !== "running");
  const last = finished[0];
  const complete = finished.find((r) => r.status === "ok" || r.status === "local_only");
  const keepOnPhones = "Photos stay on the crew phones until an offsite backup holds them.";
  if (!last) return { level: "warn", message: `No backup has run on this server yet. ${keepOnPhones}`, code: "none", values: [] };
  if (last.status === "failed") {
    return {
      level: "alert",
      message: `The last backup failed (${when(last.finishedAt!)})${last.reason ? `: ${last.reason}.` : "."} ${keepOnPhones}`,
      code: last.reason ? "failed_reason" : "failed",
      values: last.reason ? [when(last.finishedAt!), last.reason] : [when(last.finishedAt!)],
    };
  }
  const limitMs = (MAX_DATA_LOSS_HOURS + RUN_GRACE_HOURS) * 3_600_000;
  if (!complete || now.getTime() - new Date(complete.finishedAt!).getTime() > limitMs) {
    return {
      level: "alert",
      message: `No backup has completed in the last ${MAX_DATA_LOSS_HOURS} hours (PHO-2)${complete ? `; the last one finished ${when(complete.finishedAt!)}` : ""}.`,
      code: complete ? "stale_last" : "stale",
      values: complete ? [String(MAX_DATA_LOSS_HOURS), when(complete.finishedAt!)] : [String(MAX_DATA_LOSS_HOURS)],
    };
  }
  if (complete.status === "local_only") {
    return { level: "warn", message: `Backups stay on this server only: no offsite copy yet. ${keepOnPhones}`, code: "local_only", values: [] };
  }
  return { level: "ok", message: `Last backup ${when(complete.finishedAt!)}, encrypted, with an offsite copy.`, code: "ok", values: [when(complete.finishedAt!)] };
}

interface RunRow {
  status: BackupStatus;
  started_at: Date;
  finished_at: Date | null;
  encrypted: boolean;
  offsite: boolean;
  reason: string | null;
}

/**
 * The newest runs, for the Owner/Admin route, read inside the tenant transaction. rooftec_app may select only
 * these columns (migration 006): never the detail, remotes, file names or counts.
 */
export async function recentBackups(c: pg.PoolClient, limit = 10): Promise<BackupRunSummary[]> {
  const { rows } = await c.query<RunRow>(
    "select status, started_at, finished_at, encrypted, offsite, reason from backup_run order by started_at desc limit $1",
    [limit],
  );
  return rows.map((r) => ({
    status: r.status,
    startedAt: r.started_at.toISOString(),
    finishedAt: r.finished_at?.toISOString() ?? null,
    encrypted: r.encrypted,
    offsite: r.offsite,
    reason: r.reason,
  }));
}

/** The backups disk, as the latest finished run left it. */
export interface DiskFigures {
  freeBytes: number;
  totalBytes: number;
  /** Used share of the disk, one decimal (83.4). */
  usedPct: number;
}

/** The notice's line: the backups disk is over this share used (PHO-6, A50a). Exactly this share does not warn. */
export const DISK_WARN_PCT = Number(CONSTANTS["PHO-6"].warnAbovePercent);

/**
 * The disk figures, or null when either is unknown (never 0 for unknown), or cannot be a disk (no size, more free than the whole).
 * The database returns bigint as text.
 */
export function diskFigures(free: unknown, total: unknown): DiskFigures | null {
  if (free === null || free === undefined || free === "" || total === null || total === undefined || total === "") return null;
  const f = Number(free);
  const t = Number(total);
  if (!Number.isFinite(f) || !Number.isFinite(t) || t <= 0 || f < 0 || f > t) return null;
  return { freeBytes: f, totalBytes: t, usedPct: Math.round(((t - f) / t) * 1000) / 10 };
}

/** True when more than DISK_WARN_PCT of the disk is used, worked out in whole bytes so 80.0% itself is not over. */
export const diskOverLimit = (d: DiskFigures | null): boolean => d !== null && (d.totalBytes - d.freeBytes) * 100 > d.totalBytes * DISK_WARN_PCT;

/** The latest finished run's disk figures (rooftec_app may read these two columns, migration 081). Null when that run left either unknown. */
export async function latestDisk(c: pg.PoolClient): Promise<DiskFigures | null> {
  const { rows } = await c.query<{ free: string | null; total: string | null }>(
    "select free_disk_bytes as free, disk_total_bytes as total from backup_run where finished_at is not null order by started_at desc limit 1",
  );
  return rows[0] ? diskFigures(rows[0].free, rows[0].total) : null;
}

export interface RestoreCheckSummary {
  checkedAt: string;
  result: "passed" | "failed";
  detail: string | null;
}

/** The newest restore drills, newest first, at most 5 (migration 081). */
export async function recentRestoreChecks(c: pg.PoolClient, limit = 5): Promise<RestoreCheckSummary[]> {
  const { rows } = await c.query<{ checked_at: Date; result: "passed" | "failed"; detail: string | null }>(
    "select checked_at, result, detail from restore_check order by checked_at desc, id limit $1",
    [Math.min(limit, 5)],
  );
  return rows.map((r) => ({ checkedAt: r.checked_at.toISOString(), result: r.result, detail: r.detail }));
}

export async function startBackupRun(pool: pg.Pool): Promise<string> {
  const { rows } = await pool.query<{ id: string }>("insert into backup_run default values returning id");
  return rows[0]!.id;
}

export interface BackupOutcome {
  status: Exclude<BackupStatus, "running">;
  snapshotAt?: string;
  encrypted?: boolean;
  remotes?: string[];
  dumpFile?: string;
  dumpSha256?: string;
  photosInBackup?: number;
  photosCopied?: number;
  photosMarkedDurable?: number;
  detail?: string;
  /** Free bytes on the backups folder's disk when the run finished (migration 034). */
  freeDiskBytes?: number;
  /** The size of that disk (migration 081). */
  diskTotalBytes?: number;
  /** The copy to the storage account outside AWS: ok, failed, not_configured or skipped (migration 034). */
  secondCopy?: SecondCopy;
}

export const SECOND_COPY_RESULTS = ["ok", "failed", "not_configured", "skipped"] as const;
export type SecondCopy = (typeof SECOND_COPY_RESULTS)[number];

export async function finishBackupRun(pool: pg.Pool, id: string, o: BackupOutcome): Promise<void> {
  const { rowCount } = await pool.query(
    `update backup_run set status = $2, finished_at = now(), snapshot_at = $3, encrypted = $4, remotes = $5, dump_file = $6,
            dump_sha256 = $7, photos_in_backup = $8, photos_copied = $9, photos_marked_durable = $10, detail = $11,
            reason = $12, free_disk_bytes = $13, second_copy = $14, disk_total_bytes = $15
     where id = $1 and status = 'running'`,
    [
      id,
      o.status,
      o.snapshotAt ?? null,
      o.encrypted ?? false,
      o.remotes ?? [],
      o.dumpFile ?? null,
      o.dumpSha256 ?? null,
      o.photosInBackup ?? 0,
      o.photosCopied ?? 0,
      o.photosMarkedDurable ?? 0,
      o.detail?.slice(0, 2000) ?? null,
      o.status === "ok" ? null : publicReason(o.detail),
      o.freeDiskBytes ?? null,
      o.secondCopy ?? null,
      o.diskTotalBytes !== undefined && Number.isFinite(o.diskTotalBytes) ? o.diskTotalBytes : null,
    ],
  );
  if (rowCount !== 1) throw new Error(`backup run ${id} is not running`);
}

/**
 * Holds one read-only snapshot open and reports it, line by line:
 *   SNAPSHOT <id>        for pg_dump --snapshot
 *   SNAPSHOT_AT <time>   photos synced before this are in the dump
 *   FACTS <json>         the snapshot's facts, for the restore drill (reconcile-facts)
 *   PHOTO <id> <key> <sha256>   each synced photo in the snapshot
 *   FILE <kind> <id> <key> <sha256>   each other stored original: a job file or crew paper (job_document), a model file
 *                        (job_model_file, ended ones too) and a Roof Layer Studio file (studio_import); owner 8
 *   READY
 * then keeps the snapshot until `released` resolves (the script closes stdin once pg_dump is done).
 * Needs the migration owner's connection, which sees every company.
 */
/**
 * Every stored original besides photos, by the table that keeps its key (owner 8). The restore drill (ops/backup/restore-check.sh)
 * asks the restored database the same question, so the list is kept here once: a new table that stores a blob is added here.
 */
export const STORED_FILE_TABLES = ["job_document", "job_model_file", "studio_import"] as const;
export const STORED_FILES_SQL = STORED_FILE_TABLES.map((t) => `select '${t}' as kind, id, blob_key, sha256 from ${t}`).join(" union all ") + " order by kind, id";

export async function holdSnapshot(pool: pg.Pool, emit: (line: string) => void, released: Promise<void>): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query("begin isolation level repeatable read read only");
    const { rows } = await c.query<{ id: string; at: Date }>("select pg_export_snapshot() as id, now() as at");
    emit(`SNAPSHOT ${rows[0]!.id}`);
    emit(`SNAPSHOT_AT ${rows[0]!.at.toISOString()}`);
    emit(`FACTS ${JSON.stringify(await describeDatabase(c))}`);
    const photos = await c.query<{ id: string; blob_key: string; sha256: string }>(
      "select id, blob_key, sha256 from photo where state = 'synced' order by id",
    );
    for (const p of photos.rows) emit(`PHOTO ${p.id} ${p.blob_key} ${p.sha256}`);
    // Owner 8: every other original the app stores is in the mirror too. No phone holds these, so nothing is marked durable for them.
    const files = await c.query<{ kind: string; id: string; blob_key: string; sha256: string }>(STORED_FILES_SQL);
    for (const f of files.rows) emit(`FILE ${f.kind} ${f.id} ${f.blob_key} ${f.sha256}`);
    emit("READY");
    await released;
    await c.query("commit");
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

/**
 * Marks photos durable after a verified offsite copy holds them. Only synced photos not yet durable change;
 * durable_at is set once (migration 005). Returns how many changed.
 */
export async function markDurable(pool: pg.Pool, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { rowCount } = await pool.query("update photo set durable_at = now() where id = any($1::uuid[]) and state = 'synced' and durable_at is null", [ids]);
  return rowCount ?? 0;
}
