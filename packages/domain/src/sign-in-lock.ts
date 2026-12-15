/**
 * The sign-in lock schedule (owner 9). Pure code: no I/O, and the only place the wait is computed.
 *
 * - The settings are LCK-1 to LCK-5 of docs/spec/constants.md, read from CONSTANTS; this file holds no number of its own.
 * - Lock n (n = 1, 2, ...) lasts min(LCK-3 x 2^(n-1), LCK-4) seconds.
 * - When a lock ends the straight failures are back at 0 and the lock count stays, so the next lock is longer.
 * - A row that is not locked now and whose last failed try is older than LCK-5 is forgotten: failures and locks start again from 0.
 */

import { CONSTANTS } from "./constants.generated";

export interface SignInLockSettings {
  /** LCK-1: straight wrong passwords for one email before it is locked. */
  accountFailures: number;
  /** LCK-2: straight wrong passwords from one client address before it is locked. */
  addressFailures: number;
  /** LCK-3: the first lock, in seconds. */
  firstLockSeconds: number;
  /** LCK-4: the longest lock, in seconds. */
  maxLockSeconds: number;
  /** LCK-5: hours with no failed try before the counts start again. */
  forgetHours: number;
}

export function lockSettings(): SignInLockSettings {
  return {
    accountFailures: Number(CONSTANTS["LCK-1"].failures),
    addressFailures: Number(CONSTANTS["LCK-2"].failures),
    firstLockSeconds: Number(CONSTANTS["LCK-3"].seconds),
    maxLockSeconds: Number(CONSTANTS["LCK-4"].seconds),
    forgetHours: Number(CONSTANTS["LCK-5"].hours),
  };
}

/** Failures that start a lock for this kind of key. */
export const failureLimit = (kind: "account" | "address", s: SignInLockSettings = lockSettings()): number => (kind === "account" ? s.accountFailures : s.addressFailures);

/** How long lock number `lockNumber` (1 for the first) lasts, in whole seconds. */
export function lockSeconds(lockNumber: number, s: SignInLockSettings = lockSettings()): number {
  const n = Math.max(1, Math.floor(lockNumber));
  // Past 30 doublings the cap has long applied; stopping there keeps the power finite.
  return Math.min(s.firstLockSeconds * 2 ** Math.min(n - 1, 30), s.maxLockSeconds);
}

export interface SignInLockRow {
  failures: number;
  locks: number;
  lockedUntil: Date | null;
  lastFailedAt: Date;
}

/** Locked now: the lock's end is still ahead. */
export const isLocked = (row: Pick<SignInLockRow, "lockedUntil">, now: Date): boolean => row.lockedUntil !== null && row.lockedUntil.getTime() > now.getTime();

/** Forgotten: not locked now, and the last failed try is older than LCK-5. */
export function isStale(row: Pick<SignInLockRow, "lockedUntil" | "lastFailedAt">, now: Date, s: SignInLockSettings = lockSettings()): boolean {
  return !isLocked(row, now) && now.getTime() - row.lastFailedAt.getTime() > s.forgetHours * 3_600_000;
}

/** The row after one more wrong password, and the lock it starts (null when it starts none). A stale row starts from 0. */
export function afterFailure(
  row: SignInLockRow | null,
  kind: "account" | "address",
  now: Date,
  s: SignInLockSettings = lockSettings(),
): { row: SignInLockRow; lockSeconds: number | null } {
  const base = !row || isStale(row, now, s) ? { failures: 0, locks: 0, lockedUntil: null } : row;
  const failures = base.failures + 1;
  if (failures < failureLimit(kind, s)) return { row: { failures, locks: base.locks, lockedUntil: base.lockedUntil, lastFailedAt: now }, lockSeconds: null };
  const seconds = lockSeconds(base.locks + 1, s);
  return { row: { failures: 0, locks: base.locks + 1, lockedUntil: new Date(now.getTime() + seconds * 1000), lastFailedAt: now }, lockSeconds: seconds };
}
