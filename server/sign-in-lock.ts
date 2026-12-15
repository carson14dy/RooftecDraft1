import { createHash } from "node:crypto";
import { isIP } from "node:net";

import { failureLimit, lockSeconds, lockSettings, type SignInLockSettings } from "@rooftec/domain/server";
import type express from "express";
import type pg from "pg";

import { type Action, HttpError } from "./authorize";
import { type Handler } from "./http";

/**
 * Sign-in lockout (owner 9). Repeated wrong passwords pause sign-in for an email, and for a client address, for a time that doubles with
 * each new lock up to a cap (packages/domain/src/sign-in-lock.ts, LCK-1 to LCK-5). Counts live in auth_sign_in_lock (migration 270), which
 * only the sign-in login reads and writes. A key is a SHA-256 of "account:<email>" or "address:<address>", so no raw email or address is stored.
 * The account key is made for every submitted email, so an unknown email is counted and locked exactly like a real one: the lock never
 * says whether an account exists.
 */

/** Plain, and says nothing about the account. The sign-in page shows the same sentence (app/paper/signin.ts). */
export const SIGN_IN_LOCKED_MESSAGE = "Too many tries. Sign-in is paused for a few minutes. Try again later.";

export type LockKind = "account" | "address";
export interface LockKey {
  key: string;
  kind: LockKind;
  /** The normalized email, for the audit row's company lookup; absent for an address. */
  email?: string;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export const normalizedEmail = (email: string): string => email.trim().toLowerCase();
export const accountKey = (email: string): string => sha256(`account:${normalizedEmail(email)}`);

/** The first X-Forwarded-For value when it is a valid address, cut to what one client holds: IPv4 as is, IPv4-mapped IPv6 as IPv4, other IPv6 as its /64. */
export function normalizedAddress(forwardedFor: string | null | undefined): string | null {
  const first = (forwardedFor ?? "").split(",")[0]?.trim() ?? "";
  const ip = first.replace(/%.*$/, "");
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6) return null;
  // Expand to eight groups; a trailing dotted IPv4 is two groups.
  let text = ip.toLowerCase();
  const dotted = text.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [, head, a, b, c, d] = dotted;
    text = `${head}${((Number(a) << 8) | Number(b)).toString(16)}:${((Number(c) << 8) | Number(d)).toString(16)}`;
  }
  const [left, right] = text.split("::");
  const l = left ? left.split(":") : [];
  const r = right === undefined ? [] : right ? right.split(":") : [];
  const groups = (right === undefined ? l : [...l, ...Array(8 - l.length - r.length).fill("0"), ...r]).map((g) => parseInt(g, 16));
  if (groups.length !== 8 || groups.some((g) => Number.isNaN(g))) return null;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return `${groups[6]! >> 8}.${groups[6]! & 255}.${groups[7]! >> 8}.${groups[7]! & 255}`;
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`;
}

/** The keys one sign-in try counts against: the email's, and the client address's when a valid one came. */
export function lockKeys(email: unknown, headers: Headers | null | undefined): LockKey[] {
  const keys: LockKey[] = [];
  if (typeof email === "string" && email.trim() !== "") keys.push({ key: accountKey(email), kind: "account", email: normalizedEmail(email) });
  const address = normalizedAddress(headers?.get("x-forwarded-for"));
  if (address) keys.push({ key: sha256(`address:${address}`), kind: "address" });
  return keys;
}

/** Whole seconds until the longest of these keys' locks ends, or 0 when none is locked now. */
export async function lockedSeconds(db: pg.Pool, keys: readonly LockKey[]): Promise<number> {
  if (!keys.length) return 0;
  const { rows } = await db.query<{ secs: string | null }>(
    "select ceil(max(extract(epoch from locked_until - now()))) as secs from auth_sign_in_lock where key = any($1) and locked_until > now()",
    [keys.map((k) => k.key)],
  );
  return rows[0]?.secs ? Number(rows[0].secs) : 0;
}

/** What one sign-in try reserved: the keys it counted against, and the locks it started (the audit row waits for the answer). */
export interface Reservation {
  keys: LockKey[];
  started: { key: LockKey; locks: number; lockedUntil: Date; limit: number }[];
}

export type Reserved = { refused: true; wait: number } | { refused: false; reservation: Reservation };

/**
 * Reserves one try on every key BEFORE the password is looked at, so a burst of parallel wrong passwords cannot all be verified: each try
 * counts itself first. One short transaction, the rows taken FOR UPDATE in key order (the email's, then the address's), so concurrent tries
 * on a key line up. A key that is locked now refuses the try: nothing is counted, the whole transaction rolls back (an earlier key's count
 * too) and the wait is returned. Otherwise each key's failures go up by one (a row not locked now and last failed longer ago than LCK-5
 * starts again from 0, with its lock count) and a key that reaches its limit starts its lock here, in the same transaction, so exactly one
 * try starts it. That try still goes on to the password check; every try that arrives after it is refused. The audit row is not written
 * here: the answer decides (confirmFailure), so a lock this try took back (releaseTry) leaves no row. Stale rows are deleted on write, so
 * made-up emails cannot grow the table.
 */
export async function reserveTry(db: pg.Pool, keys: readonly LockKey[], s: SignInLockSettings = lockSettings()): Promise<Reserved> {
  const reservation: Reservation = { keys: [...keys], started: [] };
  if (!keys.length) return { refused: false, reservation };
  const c = await db.connect();
  let refused = false;
  try {
    await c.query("begin");
    for (const k of keys) {
      // One statement makes the row if it is new and takes its row lock either way, then reads it: concurrent tries on a key line up here.
      const { rows } = await c.query<{ failures: number; locks: number; locked: boolean; stale: boolean }>(
        `insert into auth_sign_in_lock (key, kind, failures, locks, last_failed_at) values ($1, $2, 0, 0, now())
         on conflict (key) do update set kind = auth_sign_in_lock.kind
         returning failures, locks, coalesce(locked_until > now(), false) as locked,
                   (coalesce(locked_until <= now(), true) and last_failed_at < now() - $3 * interval '1 hour') as stale`,
        [k.key, k.kind, s.forgetHours],
      );
      const row = rows[0]!;
      if (row.locked) {
        refused = true;
        break;
      }
      const base = row.stale ? { failures: 0, locks: 0 } : row;
      const failures = base.failures + 1;
      const limit = failureLimit(k.kind, s);
      if (failures < limit) {
        await c.query(
          "update auth_sign_in_lock set failures = $2, locks = $3, locked_until = case when $4::boolean then null else locked_until end, last_failed_at = now() where key = $1",
          [k.key, failures, base.locks, row.stale],
        );
        continue;
      }
      const started = await c.query<{ locked_until: Date }>(
        "update auth_sign_in_lock set failures = 0, locks = $2, locked_until = now() + $3 * interval '1 second', last_failed_at = now() where key = $1 returning locked_until",
        [k.key, base.locks + 1, lockSeconds(base.locks + 1, s)],
      );
      reservation.started.push({ key: k, locks: base.locks + 1, lockedUntil: started.rows[0]!.locked_until, limit });
    }
    await c.query(refused ? "rollback" : "commit");
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
  if (refused) return { refused: true, wait: Math.max(1, await lockedSeconds(db, keys)) };
  await db.query("delete from auth_sign_in_lock where (locked_until is null or locked_until <= now()) and last_failed_at < now() - $1 * interval '1 hour'", [s.forgetHours]);
  return { refused: false, reservation };
}

/**
 * The try was a wrong password (401): its count stands, and each lock it started gets its one audit row. A failed audit write is logged and
 * does not change the answer.
 */
export async function confirmFailure(db: pg.Pool, reservation: Reservation): Promise<void> {
  for (const { key: k, locks, lockedUntil } of reservation.started) {
    try {
      await db.query("select auth_sign_in_lock_audit($1, $2, $3, $4)", [k.kind === "account" ? (k.email ?? null) : null, k.kind, lockedUntil, locks]);
    } catch (error) {
      console.error(`sign-in lock audit row not written (${k.kind} lock ${locks}): ${(error as Error).message}`);
    }
  }
}

/**
 * The try was not a wrong password (a 403 OWNER_ONLY, a 400, a 5xx, a 429 from Better Auth's own limit): it did not count, so its
 * reservation is taken back. A key where this very try started the lock gets the lock undone too (failures back to limit - 1, the lock count
 * and end as before), but only while that lock is still standing and is the same numbered lock; a key it only counted loses one failure while there is one to lose.
 * Best effort: a failure here is logged, and the try then stays counted, which is the safe side.
 */
export async function releaseTry(db: pg.Pool, reservation: Reservation): Promise<void> {
  try {
    const startedKeys = new Set(reservation.started.map((st) => st.key.key));
    for (const st of reservation.started) {
      await db.query("update auth_sign_in_lock set failures = $2, locks = locks - 1, locked_until = null where key = $1 and locks = $3 and locked_until > now()", [st.key.key, st.limit - 1, st.locks]);
    }
    const counted = reservation.keys.filter((k) => !startedKeys.has(k.key)).map((k) => k.key);
    if (counted.length) {
      await db.query("update auth_sign_in_lock set failures = failures - 1 where key = any($1) and failures > 0 and (locked_until is null or locked_until <= now())", [counted]);
      // A key that was new and is back to nothing leaves no row, as if the try had never come.
      await db.query("delete from auth_sign_in_lock where key = any($1) and failures = 0 and locks = 0 and locked_until is null", [counted]);
    }
  } catch (error) {
    console.error(`sign-in try not taken back: ${(error as Error).message}`);
  }
}

/** A right password, or a new password: the rows go. */
export async function clearKeys(db: pg.Pool, keys: readonly LockKey[]): Promise<void> {
  if (keys.length) await db.query("delete from auth_sign_in_lock where key = any($1)", [keys.map((k) => k.key)]);
}

export interface ClearedLocks {
  /** Every row removed, locked or only counting. */
  rows: number;
  lockedEmails: number;
  lockedAddresses: number;
}

/** What is locked now, by kind. */
async function lockedCounts(db: pg.Pool): Promise<{ lockedEmails: number; lockedAddresses: number }> {
  const { rows } = await db.query<{ kind: LockKind; n: string }>("select kind, count(*) as n from auth_sign_in_lock where locked_until > now() group by kind");
  const n = (kind: LockKind) => Number(rows.find((r) => r.kind === kind)?.n ?? 0);
  return { lockedEmails: n("account"), lockedAddresses: n("address") };
}

/**
 * The server's recovery and the Owner's clear: with an email, that email's account key and every address key; without one, everything.
 * Runs on the sign-in login, or on the owner's pool in the CLI.
 */
export async function clearSignInLocks(db: pg.Pool, email?: string): Promise<ClearedLocks> {
  const counts = await lockedCounts(db);
  const removed = email
    ? await db.query("delete from auth_sign_in_lock where key = $1 or kind = 'address'", [accountKey(email)])
    : await db.query("delete from auth_sign_in_lock");
  return { rows: removed.rowCount ?? 0, ...counts };
}

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/**
 * The Owner's page (Settings, below the board). Owner/Admin only (signin.locks).
 *   GET  /api/account/sign-in-locks        { ownLocked, ownLockedUntil, otherEmailsLocked, addressesLocked }
 *   POST /api/account/sign-in-locks/clear  { cleared, lockedEmails, lockedAddresses }; writes one audit row naming the Owner (record_id "all")
 * Neither returns an email or an address: the table holds none.
 */
export function registerSignInLockRoutes(api: express.Router, route: Route, { db: signInPool }: { db: pg.Pool | undefined }): void {
  const pool = () => {
    if (!signInPool) throw new HttpError(500, "unavailable", "Sign-in locks are not available here.");
    return signInPool;
  };

  api.get("/account/sign-in-locks", route("signin.locks", async (_req, actor) => {
    const db = pool();
    const mine = await db.query<{ email: string }>('select "email" from auth_user where "id" = $1', [actor.userId]);
    const ownKey = mine.rows[0] ? accountKey(mine.rows[0].email) : "";
    const { rows } = await db.query<{ key: string; kind: LockKind; locked_until: Date }>("select key, kind, locked_until from auth_sign_in_lock where locked_until > now()");
    const own = rows.find((r) => r.key === ownKey);
    return {
      body: {
        ownLocked: own !== undefined,
        ownLockedUntil: own ? own.locked_until.toISOString() : null,
        otherEmailsLocked: rows.filter((r) => r.kind === "account" && r.key !== ownKey).length,
        addressesLocked: rows.filter((r) => r.kind === "address").length,
      },
    };
  }));

  api.post("/account/sign-in-locks/clear", route("signin.locks", async (_req, _actor, c) => {
    const db = pool();
    const counts = await lockedCounts(db);
    // The audit row goes in the request's transaction first, so a clear that cannot be recorded is not made.
    await c.query("insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after) values (app_company_id(), app_user_id(), 'update', 'auth_sign_in_lock', 'all', $1, null)", [counts]);
    const removed = await db.query("delete from auth_sign_in_lock");
    return { body: { cleared: removed.rowCount ?? 0, ...counts } };
  }));
}
