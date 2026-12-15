import { randomBytes } from "node:crypto";

import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { twoFactor } from "better-auth/plugins/two-factor";
import type pg from "pg";

import type { Level } from "@rooftec/domain";
import type { Actor, Role } from "./authorize";
import { withTenant } from "./db";
import { accountKey, clearKeys, confirmFailure, lockKeys, normalizedEmail, releaseTry, reserveTry, type Reservation, SIGN_IN_LOCKED_MESSAGE } from "./sign-in-lock";

/**
 * Authentication (G11, permissions.md): invite-only email and password through Better Auth, with
 * server-side sessions that can be revoked. The session carries the company it acts for
 * (activeCompanyId), chosen from the user's own memberships when the session is created.
 */

export interface AuthOptions {
  secret: string;
  baseURL: string;
  /** Owner-only mode: only a company's Owner may hold a session. Absent means off, so a caller that builds its own options keeps every role. */
  ownerOnly?: boolean;
  /** The app's request pool (rooftec_app). Better Auth's own pool may not touch audit_event, so a name or password change is audited through this one. Absent: no audit row (the CLI). */
  auditPool?: pg.Pool;
}

/** ROOFTEC_OWNER_ONLY: `on` or `off`; unset or empty means on (fails closed). Any other value is a mistake and stops the start. */
export function ownerOnlyFromEnv(value: string | undefined): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "" || v === "on") return true;
  if (v === "off") return false;
  throw new Error(`ROOFTEC_OWNER_ONLY is "${value}": set it to on or off.`);
}

/** The plain sentence for a refused non-Owner (401 reason owner_only, sign-in 403 OWNER_ONLY). */
export const OWNER_ONLY_MESSAGE = "Rooftec is private to its Owner for now. Only the Owner signs in.";

/** How long an invite's set-password link stays valid. Provisional: recovery policy is Carson's (permissions.md, open item 1). */
export const INVITE_TTL_MS = 24 * 3600 * 1000;

/** The server's check of a new display name (the page checks the same limits first): the trimmed name, or a plain sentence. */
export const NAME_MAX = 100;
export function checkedName(raw: unknown): { name: string } | { message: string } {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) return { message: "Type the name to show." };
  if (name.length > NAME_MAX) return { message: "The name is at most 100 characters." };
  return { name };
}

/** Name and password changes are audited with no password material: who, which person's record, and the name before and after. */
type ProfileChange = { userId: string; companyId: string; oldName: string };
const profileChanges = new WeakMap<object, ProfileChange>();

/** The account whose set-password token a /reset-password request carries, read before the token is used up. */
const resetAccounts = new WeakMap<object, string>();

export function authOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): AuthOptions {
  const baseURL = env.BETTER_AUTH_URL ?? `http://localhost:${env.PORT ?? "3000"}`;
  let secret = env.BETTER_AUTH_SECRET;
  if (!secret) {
    if (env.NODE_ENV === "production") throw new Error("Set BETTER_AUTH_SECRET (openssl rand -hex 32) before starting in production.");
    secret = randomBytes(32).toString("hex"); // development only: sessions end when the process restarts
  }
  return { secret, baseURL, ownerOnly: ownerOnlyFromEnv(env.ROOFTEC_OWNER_ONLY) };
}

/**
 * The company a new session acts for: the user's oldest active membership. The sign-in login has no rights on
 * membership, so this calls the one function migration 010 lets it run (T12 review F12).
 */
async function firstCompanyId(db: pg.Pool, userId: string): Promise<string | null> {
  const { rows } = await db.query<{ company_id: string | null }>("select auth_first_company_id($1) as company_id", [userId]);
  return rows[0]?.company_id ?? null;
}

/** Owner-only mode (migration 130): the user's oldest company where they are the active Owner, or null. */
async function ownerCompanyId(db: pg.Pool, userId: string): Promise<string | null> {
  const { rows } = await db.query<{ company_id: string | null }>("select auth_owner_company_id($1) as company_id", [userId]);
  return rows[0]?.company_id ?? null;
}

/**
 * Better Auth on `db`, the sign-in pool: in the server it logs in as rooftec_auth, which may use only the five auth_*
 * tables and auth_first_company_id() (server/db-logins.ts). The CLI's bootstrap passes the owner's pool.
 */
export function createAuth(db: pg.Pool, options: AuthOptions) {
  const auth = betterAuth({
    appName: "Rooftec",
    database: db,
    secret: options.secret,
    baseURL: options.baseURL,
    basePath: "/api/auth",
    // A new password ends every session of that person: the Owner's recovery token (cli reset-password) signs out old devices.
    emailAndPassword: { enabled: true, disableSignUp: true, revokeSessionsOnPasswordReset: true },
    user: { modelName: "auth_user" },
    session: {
      modelName: "auth_session",
      additionalFields: {
        activeCompanyId: { type: "string", required: false, input: false },
        // View as (A16b, migration 046): the membership an Owner/Admin previews; set only by server/view-as.ts, never by input.
        viewAsMembershipId: { type: "string", required: false, input: false },
      },
      // A revoked session must fail at its next request (G11), so no cookie copy of the session.
      cookieCache: { enabled: false },
    },
    account: { modelName: "auth_account" },
    verification: { modelName: "auth_verification" },
    telemetry: { enabled: false },
    // Opt-in second step (migration 131): an authenticator-app code (TOTP) and one-time backup codes, free, no SMS or email provider.
    // Defaults otherwise: 10 backup codes, a trusted device lasts 30 days. A lost phone is recovered on the server (cli two-factor-off).
    plugins: [twoFactor({ issuer: "Rooftec", schema: { twoFactor: { modelName: "auth_two_factor" } } })],
    // Behind Caddy the client's address arrives in X-Forwarded-For; sign-in rate limits key on it.
    advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for"] } },
    hooks: {
      // Sign-in lockout (owner 9) comes first and does not depend on auditPool. Then Settings, Your profile: remember who is changing what
      // before the change, then write the audit row once it succeeded.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email") {
          // The try is counted before the password is looked at (reserveTry), so parallel wrong passwords cannot all be verified. A locked
          // email or address refuses it first, a right password included. The reservation rides to the after hook in the request context.
          const got = await reserveTry(db, lockKeys((ctx.body as { email?: unknown } | undefined)?.email, ctx.request?.headers ?? ctx.headers));
          if (got.refused) throw new APIError("TOO_MANY_REQUESTS", { code: "SIGN_IN_LOCKED", message: SIGN_IN_LOCKED_MESSAGE, retryAfterSeconds: got.wait }, { "Retry-After": String(got.wait) });
          return { context: { signInReservation: got.reservation } };
        }
        if (ctx.path === "/reset-password" && ctx.request) {
          // Never refused. A new password clears the lock of its own account, so the token is read now, before it is used up.
          const token = (ctx.body as { token?: unknown } | undefined)?.token ?? ctx.query?.token;
          if (typeof token === "string") {
            // A failed lookup must not break the reset: it only means the lock is not cleared. The token and body are never logged.
            try {
              const { rows } = await db.query<{ email: string }>(
                `select u."email" from auth_verification v join auth_user u on u."id" = v."value" where v."identifier" = $1`,
                [`reset-password:${token}`],
              );
              if (rows[0]) resetAccounts.set(ctx.request, rows[0].email);
            } catch (error) {
              console.error(`reset-password: the sign-in lock lookup failed, the reset goes on: ${(error as Error).message}`);
            }
          }
          return;
        }
        if (!options.auditPool || (ctx.path !== "/update-user" && ctx.path !== "/change-password") || !ctx.request) return;
        const found = await getSessionFromCtx(ctx).catch(() => null);
        const companyId = (found?.session as { activeCompanyId?: string | null } | undefined)?.activeCompanyId;
        // No session: Better Auth answers its own 401 (sign in again). A session with no company: the change could not be audited, so
        // it is refused rather than made unaudited.
        if (!found) return;
        if (!companyId) {
          throw new APIError("FORBIDDEN", { code: "AUDIT_UNAVAILABLE", message: "This change cannot be recorded for your account, so it was not made. Sign in again and retry." });
        }
        profileChanges.set(ctx.request, { userId: found.user.id, companyId, oldName: found.user.name });
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email") {
          const reservation = (ctx as { signInReservation?: Reservation }).signInReservation;
          if (!reservation) return;
          const returned = ctx.context.returned;
          // The answer is already decided: a lock-store error here is logged and never turns it into a 500 (a right password has its session).
          try {
            if (isAPIError(returned)) {
              // Only the wrong-password answer keeps its count (and audits a lock it started). A 403 OWNER_ONLY, a 400, a 5xx and a 429 from
              // Better Auth's own limit give the reservation back.
              const code = (returned.body as { code?: unknown } | undefined)?.code;
              if (returned.statusCode === 401 && code === "INVALID_EMAIL_OR_PASSWORD") await confirmFailure(db, reservation);
              else await releaseTry(db, reservation);
            } else if (returned instanceof Error) {
              await releaseTry(db, reservation);
            } else {
              // The password was right (a two-factor redirect included): the counts start again, a lock this try started included.
              await clearKeys(db, reservation.keys);
            }
          } catch (error) {
            console.error(`sign-in: the sign-in lock was not updated after the answer, the answer stands: ${(error as Error).message}`);
          }
          return;
        }
        if (ctx.path === "/reset-password" && ctx.request) {
          const email = resetAccounts.get(ctx.request);
          if (email && !isAPIError(ctx.context.returned) && !(ctx.context.returned instanceof Error)) {
            // The password is already changed: a failed clear leaves the lock for the Owner's clear, and never turns the answer into an error.
            try {
              await clearKeys(db, [{ key: accountKey(email), kind: "account", email: normalizedEmail(email) }]);
            } catch (error) {
              console.error(`reset-password: the sign-in lock was not cleared, the reset stands: ${(error as Error).message}`);
            }
          }
          return;
        }
        if (!options.auditPool || (ctx.path !== "/update-user" && ctx.path !== "/change-password") || !ctx.request) return;
        const who = profileChanges.get(ctx.request);
        if (!who || isAPIError(ctx.context.returned) || ctx.context.returned instanceof Error) return;
        const body = (ctx.body ?? {}) as { name?: unknown; revokeOtherSessions?: unknown };
        const named = ctx.path === "/update-user";
        if (named && body.name === undefined) return;
        const before = named ? { name: who.oldName } : null;
        const after = named ? { name: String(body.name).trim() } : { password: "changed", otherSessionsEnded: body.revokeOtherSessions === true };
        // Better Auth has already saved the change, so the two are not one transaction. A failed audit write is not swallowed: it is
        // logged (the error only, never the request body) and rethrown, so the caller gets an error and the lost row is visible.
        try {
          await withTenant(options.auditPool, { companyId: who.companyId, userId: who.userId }, (c) =>
            c.query("insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after) values (app_company_id(), app_user_id(), 'update', 'auth_user', $1, $2, $3)", [who.userId, before, after]),
          );
        } catch (error) {
          console.error(`profile audit row not written for user ${who.userId} (${ctx.path}); the change itself was saved: ${(error as Error).message}`);
          throw error;
        }
      }),
    },
    databaseHooks: {
      user: {
        update: {
          // Whoever calls update-user: a blank or over-long name is refused, and the trimmed name is what is stored.
          before: async (data) => {
            // Only an update that carries a name is checked; any other user update passes through untouched.
            if (!("name" in data) || data.name === undefined) return;
            const checked = checkedName(data.name);
            if ("message" in checked) throw new APIError("BAD_REQUEST", { code: "NAME_INVALID", message: checked.message });
            return { data: { ...data, name: checked.name } };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            if (!options.ownerOnly) return { data: { ...session, activeCompanyId: await firstCompanyId(db, session.userId) } };
            // Owner-only mode: the session acts for the company the person owns; anyone else gets no session at all.
            const owned = await ownerCompanyId(db, session.userId);
            if (!owned) throw new APIError("FORBIDDEN", { code: "OWNER_ONLY", message: OWNER_ONLY_MESSAGE });
            return { data: { ...session, activeCompanyId: owned } };
          },
        },
      },
    },
  });
  signInPools.set(auth, db);
  ownerOnlyModes.set(auth, options.ownerOnly === true);
  return auth;
}

export type Auth = ReturnType<typeof createAuth>;

const signInPools = new WeakMap<object, pg.Pool>();

/** The sign-in pool this Auth was built on (rooftec_auth in the server): the sign-in lock table is read and cleared through it. */
export const signInPoolOf = (auth: Auth): pg.Pool | undefined => signInPools.get(auth);
const ownerOnlyModes = new WeakMap<object, boolean>();

/** True when this Auth was built in owner-only mode. */
export const isOwnerOnly = (auth: Auth): boolean => ownerOnlyModes.get(auth) === true;

/**
 * A24: true only when the request holds a live session (so the password was right) whose user once belonged and no longer
 * does: every membership revoked. A stranger, a wrong password and no session all answer false. One boolean from
 * auth_has_ended_access(), which the sign-in login may run (migration 070).
 */
export async function hasEndedAccess(auth: Auth, headers: Headers): Promise<boolean> {
  const db = signInPools.get(auth);
  if (!db) return false;
  const found = await auth.api.getSession({ headers });
  if (!found) return false;
  const { rows } = await db.query<{ ended: boolean }>("select auth_has_ended_access($1) as ended", [found.user.id]);
  return rows[0]?.ended === true;
}

/** Owner-only mode (migration 130): is this user the active Owner of this company? Asked through the sign-in pool. */
export async function ownsCompany(auth: Auth, userId: string, companyId: string): Promise<boolean> {
  const db = signInPools.get(auth);
  if (!db) return false;
  const { rows } = await db.query<{ owns: boolean }>("select auth_owns_company($1, $2) as owns", [userId, companyId]);
  return rows[0]?.owns === true;
}

/**
 * Owner-only mode: when the request holds a live session whose user does not own the session's company (or whose session has no
 * company), the session is deleted through Better Auth's own adapter and true is returned. Sessions made before the mode was
 * switched on end here, at their next request. False when the mode is off, there is no session, or the person is the Owner.
 */
export async function endNonOwnerSession(auth: Auth, headers: Headers): Promise<boolean> {
  if (!isOwnerOnly(auth)) return false;
  const found = await auth.api.getSession({ headers });
  if (!found) return false;
  const companyId = (found.session as { activeCompanyId?: string | null }).activeCompanyId;
  if (companyId && (await ownsCompany(auth, found.user.id, companyId))) return false;
  const ctx = await auth.$context;
  await ctx.internalAdapter.deleteSession(found.session.token);
  return true;
}

/**
 * The acting member for a request, read fresh each time (FX02: a role change applies at the next action).
 * Returns null when there is no valid session, or the session's company has no active membership for this user.
 * The session comes from Better Auth's pool; the membership is read through withTenant on `db`, the request pool.
 */
export async function resolveActor(auth: Auth, db: pg.Pool, headers: Headers, opts: { real?: boolean } = {}): Promise<Actor | null> {
  const found = await auth.api.getSession({ headers });
  if (!found) return null;
  const userId = found.user.id;
  const companyId = (found.session as { activeCompanyId?: string | null }).activeCompanyId;
  if (!companyId) return null;
  const viewId = opts.real ? null : (found.session as { viewAsMembershipId?: string | null }).viewAsMembershipId;
  return withTenant(db, { companyId, userId }, async (c) => {
    const real = await memberActor(c, userId, companyId, "m.user_id = app_user_id() and m.revoked_at is null", []);
    if (!real) return null;
    // Owner-only mode: the real member must be the Owner, tested before any View as narrowing (which keeps working for the Owner).
    if (isOwnerOnly(auth) && !real.isOwner) return null;
    // View as (A16b): the answer is the previewed person's own actor, so every read is theirs. It narrows only: the viewer must be an
    // active Owner/Admin and the person an active Project manager, Sales or General contractor of this company; any other flag is ignored.
    if (!viewId || real.role !== "owner_admin") return real;
    const as = (await viewableMembers(c)).find((v) => v.id === viewId);
    const seen = as && (await memberActor(c, as.userId, companyId, "m.id = $1 and m.revoked_at is null", [as.id]));
    return seen ? { ...seen, viewingAs: { name: as.name, realUserId: userId, realMembershipId: real.membershipId } } : real;
  });
}

/** The roles an Owner/Admin may preview: never an Owner/Admin (nothing to narrow), and never Crew, who have no office screens. */
export const VIEWABLE_ROLES: readonly Role[] = ["project_manager", "estimator", "general_contractor"];

/** The members the signed-in Owner/Admin may view as: active, of this company, one of VIEWABLE_ROLES. */
export async function viewableMembers(c: pg.PoolClient): Promise<Array<{ id: string; userId: string; name: string; role: Role }>> {
  const { rows } = await c.query<{ id: string; user_id: string; name: string; role: Role }>(
    `select m.id, m.user_id, coalesce(n.name, '') as name, m.role
       from membership m left join company_member_names() n on n.user_id = m.user_id
      where m.company_id = app_company_id() and m.revoked_at is null and m.role = any ($1::member_role[])
      order by coalesce(n.name, ''), m.id`,
    [VIEWABLE_ROLES],
  );
  return rows.map((r) => ({ id: r.id, userId: r.user_id, name: r.name, role: r.role }));
}

/**
 * One member as an Actor. The grants and the stored permissions are read with the role on every request, so a revoked grant, a changed
 * role or a stored change stops or starts at the next action (FX02). The newest row per area wins; a person's "removed" row ends that addition.
 */
async function memberActor(c: pg.PoolClient, userId: string, companyId: string, where: string, params: unknown[]): Promise<Actor | null> {
  const { rows } = await c.query<{
    id: string;
    role: Role;
    is_owner: boolean;
    readiness_grant: boolean;
    internal_cost_grant: boolean;
    history_confirm_grant: boolean;
    role_changes: Record<string, Level>;
    added: Record<string, "read" | "full">;
  }>(
    `select m.id, m.role, m.is_owner, m.readiness_grant, m.internal_cost_grant, m.history_confirm_grant,
            (select coalesce(jsonb_object_agg(r.area, r.level), '{}'::jsonb)
               from (select distinct on (area) area, level from role_permission where role = m.role order by area, seq desc) r) as role_changes,
            (select coalesce(jsonb_object_agg(p.area, p.level) filter (where p.level <> 'removed'), '{}'::jsonb)
               from (select distinct on (area) area, level from member_permission where membership_id = m.id order by area, seq desc) p) as added
       from membership m
      where ${where}`,
    params,
  );
  const m = rows[0];
  return m
    ? {
        userId,
        companyId,
        membershipId: m.id,
        role: m.role,
        readinessGrant: m.readiness_grant,
        internalCostGrant: m.internal_cost_grant,
        historyConfirmGrant: m.history_confirm_grant,
        isOwner: m.is_owner,
        stored: { roleChanges: m.role_changes, added: m.added },
      }
    : null;
}

/**
 * Creates the user for an invite and returns a one-time set-password token. The member uses it with
 * POST /api/auth/reset-password; nobody else ever sees or sets their password. An email that already has an account
 * gets no token (hotfix: a token for an existing user lets another company's admin set that person's password).
 * That person signs in with their own password.
 */
export type Invite =
  | { userId: string; token: string; expiresAt: Date; existingAccount: false }
  | { userId: string; token: null; expiresAt: null; existingAccount: true };

export async function inviteUser(auth: Auth, email: string, name: string): Promise<Invite> {
  const ctx = await auth.$context;
  const normalized = email.trim().toLowerCase();
  const existing = await ctx.internalAdapter.findUserByEmail(normalized);
  if (existing?.user) return { userId: existing.user.id, token: null, expiresAt: null, existingAccount: true };
  const user = await ctx.internalAdapter.createUser({ email: normalized, name: name.trim(), emailVerified: false }, { method: "admin" });
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  await ctx.internalAdapter.createVerificationValue({ identifier: `reset-password:${token}`, value: user.id, expiresAt });
  return { userId: user.id, token, expiresAt, existingAccount: false };
}

/**
 * Ends every session acting for this company for one user (membership revoked or role removed), through Better Auth's
 * own adapter, so it runs on the sign-in pool: the request login cannot touch auth_session (T12 review F12).
 */
export async function revokeSessions(auth: Auth, userId: string, companyId: string): Promise<number> {
  const ctx = await auth.$context;
  return ctx.adapter.deleteMany({
    model: "session",
    where: [
      { field: "userId", value: userId },
      { field: "activeCompanyId", value: companyId },
    ],
  });
}
