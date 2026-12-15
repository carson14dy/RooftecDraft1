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

/**
 * One wrong password on every key. The count is one statement per key (an upsert that returns the row), and a second statement starts the lock
 * only while the failures are at the limit, so under concurrent failures the lock starts exactly once. A try that arrives while the key is
 * locked is not counted. A row not locked now and last failed longer ago than LCK-5 starts again from 0. Stale rows are deleted here, on write,
 * so made-up emails cannot grow the table. Starting a lock writes one audit row; a failed audit write is logged and does not change the answer.
 */
export async function recordFailure(db: pg.Pool, keys: readonly LockKey[], s: SignInLockSettings = lockSettings()): Promise<void> {
  const stale = "(auth_sign_in_lock.locked_until is null or auth_sign_in_lock.locked_until <= now()) and auth_sign_in_lock.last_failed_at < now() - $3 * interval '1 hour'";
  for (const k of keys) {
    const counted = await db.query<{ failures: number; locks: number }>(
      `insert into auth_sign_in_lock (key, kind, failures, locks, last_failed_at) values ($1, $2, 1, 0, now())
       on conflict (key) do update set
         failures = case when ${stale} then 1 when auth_sign_in_lock.locked_until > now() then auth_sign_in_lock.failures else auth_sign_in_lock.failures + 1 end,
         locks = case when ${stale} then 0 else auth_sign_in_lock.locks end,
         locked_until = case when ${stale} then null else auth_sign_in_lock.locked_until end,
         last_failed_at = case when auth_sign_in_lock.locked_until > now() then auth_sign_in_lock.last_failed_at else now() end
       returning failures, locks`,
      [k.key, k.kind, s.forgetHours],
    );
    const row = counted.rows[0]!;
    const limit = failureLimit(k.kind, s);
    if (row.failures < limit) continue;
    const seconds = lockSeconds(row.locks + 1, s);
    const started = await db.query<{ locks: number; locked_until: Date }>(
      `update auth_sign_in_lock set locked_until = now() + $2 * interval '1 second', locks = locks + 1, failures = 0
        where key = $1 and failures >= $3 returning locks, locked_until`,
      [k.key, seconds, limit],
    );
    const lock = started.rows[0];
    if (!lock) continue; // a concurrent failure started it first
    try {
      await db.query("select auth_sign_in_lock_audit($1, $2, $3, $4)", [k.kind === "account" ? (k.email ?? null) : null, k.kind, lock.locked_until, lock.locks]);
    } catch (error) {
      console.error(`sign-in lock audit row not written (${k.kind} lock ${lock.locks}): ${(error as Error).message}`);
    }
  }
  await db.query("delete from auth_sign_in_lock where (locked_until is null or locked_until <= now()) and last_failed_at < now() - $1 * interval '1 hour'", [s.forgetHours]);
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
