import { toNodeHandler } from "better-auth/node";
import { LABOR_WARRANTY_NOT_SET, LABOR_WARRANTY_SUGGESTION, LIEN_DAYS_READING, type EngineSettings, type PaymentSettings, type RulesPack, laborYearsSet } from "@rooftec/domain";
import type pg from "pg";
import express, { type NextFunction, type Request, type Response } from "express";

import { registerMapRoutes } from "./map/routes";
import { defaultsAsOf, effectiveEngineSettings, registerSettingsRoutes, seamDefaultsAsOf, seamSettingsFor, type DefaultsAsOf, type SettingsFor } from "./settings";
import { memberNames, registerAgreementRoutes } from "./agreements";
import { type Auth, hasEndedAccess, signInPoolOf, inviteUser, endNonOwnerSession, isOwnerOnly, OWNER_ONLY_MESSAGE, resolveActor, revokeSessions } from "./auth";
import { type Action, authorize, HttpError } from "./authorize";
import { backupNotice, latestDisk, recentBackups, recentRestoreChecks } from "./backups";
import { type BlobStore, blobStoreFromEnv } from "./blob";
import { type BundleChoice, recordBundleExport, writeBundle } from "./bundle-export";
import { getOwnerPool, isUuid, withTenant } from "./db";
import { registerSampleJobRoutes } from "./sample-job-routes";
import type { RequestPool } from "./db-logins";
import { registerDraftQuoteRoutes, resolveEngineSettings } from "./draft-quote";
import { type Handler, headersOf, idParam, MODES, oneOf, pgError, revision, ROLES, staleOrMissing, text } from "./http";
import { registerDeliveryRoutes } from "./deliveries";
import { exportParts, NoSuchPartError, planExport, streamExport } from "./export";
import { registerInspectionRoutes } from "./inspection";
import { registerMeasurementRoutes } from "./measurements";
import { registerStudioIntakeRoutes } from "./studio-intake";
import { resolvePaymentSettings } from "./payment-ledger";
import { resolvePaymentSeams, type PaymentSeams } from "./payment-inbound";
import { registerCommissionRoutes } from "./commission";
import { registerPaymentRoutes } from "./payments";
import { registerReportRoutes } from "./reports";
import { nameFrom, refuseDuplicateCompany, registerPeopleRoutes } from "./people";
import { registerPermissionRoutes } from "./permissions";
import { registerSignInLockRoutes } from "./sign-in-lock";
import { registerReviewRequestRoutes } from "./review-request";
import { jobScopeFor, registerJobScopeRoutes, stripAmounts } from "./job-scope";
import { registerPhotoRoutes } from "./photos";
import { registerProjectModelRoutes } from "./project-model";
import { registerProjectHistoryRoutes } from "./project-history";
import { registerProjectExportRoutes } from "./project-export";
import { registerPaperworkRoutes } from "./paperwork-dates";
import { registerProjectOverviewRoutes } from "./project-overview";
import { registerVisibilityRoutes } from "./visibility";
import { refuseWritesWhileViewing, registerViewAsRoutes } from "./view-as";
import { registerAreaRoutes } from "./areas";
import { registerStormImportRoutes } from "./storm/area-import";
import { registerWordRoutes } from "./words";
import { registerLeadSourceRoutes } from "./lead-sources";
import { registerPricebookRoutes } from "./pricebook";
import { registerApprovalRoutes } from "./approvals";
import { registerDashboardCardRoutes } from "./dashboard-cards";
import { registerPricebookImportRoutes } from "./pricebook-import";
import { registerCustomerRoutes } from "./customers";
import { registerInquiryRoutes } from "./inquiries";
import { registerNotificationRoutes } from "./notifications";
import { registerIndexDeleteRoutes } from "./index-delete";
import { registerIndexListRoutes } from "./index-lists";
import { registerSupportRoutes } from "./support";
import { registerCalendarRoutes } from "./tools/calendar";
import { registerActivityRoutes } from "./tools/activity";
import { registerWebsiteRoutes } from "./tools/website";
import { registerBadgeRoutes } from "./tools/badges";
import { registerNoteRoutes } from "./tools/notes";
import { registerTaskRoutes } from "./tools/tasks";
import { registerSearchRoutes } from "./search";
import { registerDocumentRoutes } from "./documents";
import { registerPipelineRoutes } from "./pipeline";
import { registerProjectRoutes } from "./projects";
import { registerPropertyRoutes } from "./properties";
import { registerStormRoutes } from "./storm/routes";
import { type BinaryHandler, registerBuildingRoutes } from "./buildings/routes";
import { registerCanvassRoutes } from "./canvass/routes";
import { cityDepsFromEnv, type CityDeps } from "./city-data";
import { registerCityRoutes } from "./city-routes";
import { registerPermitLookupRoutes } from "./permit-lookup";
import { registerPublicLinkRoutes } from "./public-links";
import { printable, registerQuoteRoutes } from "./quotes";
import { resolveRulesPack } from "./rules-pack";

/**
 * The JSON API (T4). Every route resolves the actor from the session, authorizes the action, then runs
 * inside withTenant, where row-level security limits it to the actor's company. The company always comes
 * from the session: a company_id in a body or query is never read (invariant 8). Another company's id
 * answers 404, exactly like an id that does not exist.
 *
 * `db` is the request pool: it logs in as rooftec_web, which owns nothing and may only become rooftec_app, and only
 * withTenant SQL runs on it (T12 review F12). Better Auth (`auth`) has its own pool, which logs in as rooftec_auth.
 */

export interface ApiOptions {
  blobs?: BlobStore;
  /** Tests only: synthetic engine settings ("synthetic-" version), refused under NODE_ENV=production (D9). */
  engineSettings?: EngineSettings;
  /** Tests only: a synthetic rules pack ("synthetic-" version, T13), refused under NODE_ENV=production (D9). */
  rulesPack?: RulesPack;
  /** Tests only: synthetic payment settings ("synthetic-" version, T14), refused under NODE_ENV=production (D9). */
  paymentSettings?: PaymentSettings;
  /** Tests only: the simulated provider route, stopping after the received row, a failure after the payment insert (T14); refused under NODE_ENV=production (D9). */
  paymentSeams?: PaymentSeams;
  /** Tests only: a recorded synthetic City layer (fetch and layer addresses, A15c); refused under NODE_ENV=production. No test calls the City. */
  city?: CityDeps;
  /** The owner's pool, for the one write the request login cannot make: the sample job's storm report (server/sample-job.ts). Default: the server's own (DATABASE_URL). */
  ownerPool?: pg.Pool;
}

export function createApi(db: RequestPool, auth: Auth, options: ApiOptions = {}): express.Router {
  // First, so a test seam that reaches production fails before anything is built.
  const settings = resolveEngineSettings(options.engineSettings);
  // New drafts read the company's effective settings (signed, typed, custom); the test seam stays fixed (A18).
  const settingsFor: SettingsFor = options.engineSettings ? seamSettingsFor(settings) : effectiveEngineSettings;
  const defaultsFor: DefaultsAsOf = options.engineSettings ? seamDefaultsAsOf(settings) : defaultsAsOf;
  const rulesPack = resolveRulesPack(options.rulesPack);
  const paymentSettings = resolvePaymentSettings(options.paymentSettings);
  const paymentSeams = resolvePaymentSeams(options.paymentSeams);
  const blobs = options.blobs ?? blobStoreFromEnv();
  if (options.city && process.env.NODE_ENV === "production") throw new Error("city is a test seam and is refused under NODE_ENV=production (A15c)");
  const city = options.city ?? cityDepsFromEnv();
  const api = express.Router();
  // Better Auth's own routes (sign-in, sign-out, reset-password, sessions). It joins the mount path and the
  // request path itself, and it must come before the JSON body parser.
  // View as (A16b): while the Owner or an Admin previews someone, every change is refused first, Better Auth's own routes included
  // (update-user, change-password, revoke-sessions); only sign-out and stopping the preview pass (server/view-as.ts).
  api.use(refuseWritesWhileViewing(auth, db));
  // Owner-only mode: Better Auth's own routes (get-session, change-password, update-user, list-sessions) refuse a non-Owner session too, and end it.
  const OPEN_AUTH_PATHS = new Set(["/auth/sign-in/email", "/auth/sign-out", "/auth/reset-password"]);
  api.use("/auth", async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!isOwnerOnly(auth) || OPEN_AUTH_PATHS.has(`/auth${req.path}`.replace(/\/+$/, ""))) return next();
      if (await endNonOwnerSession(auth, headersOf(req))) throw new HttpError(401, "unauthenticated", OWNER_ONLY_MESSAGE, { reason: "owner_only" });
      next();
    } catch (error) {
      next(error);
    }
  });
  api.all("/auth/*splat", toNodeHandler(auth));
  // The customer's public link (T13): its own 4 kB JSON parser and headers, so it comes before the API's parser. It
  // never resolves a session; a live link's own signed context is its only access.
  api.use("/public/link", registerPublicLinkRoutes(db));
  // A state-changing request comes from the app's own page (T13 review F19): a browser names its origin on every POST,
  // PUT, PATCH and DELETE (Origin, or Sec-Fetch-Site where Origin is absent), and another origin is refused before
  // anything runs, so a form on a sibling site cannot ride the session cookie (SameSite=Lax lets a same-site POST
  // through). A client that is not a browser sends neither header and is judged by its session alone.
  const linkOrigin = (auth.options as { baseURL?: string }).baseURL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
  const appOrigin = new URL(linkOrigin).origin;
  api.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    const origin = req.headers.origin;
    const site = req.headers["sec-fetch-site"];
    const same = typeof origin === "string" ? origin === appOrigin : typeof site === "string" ? site === "same-origin" || site === "none" : true;
    next(same ? undefined : new HttpError(403, "cross_origin", "This request did not come from this app's own page."));
  });
  api.use(express.json({ limit: "100kb" }));

  const route =
    (action: Action, handler: Handler) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const headers = headersOf(req);
        const found = await resolveActor(auth, db, headers);
        // A24: a revoked member with the right password is told access ended; every other 401 stays the same.
        if (!found && (await hasEndedAccess(auth, headers))) throw new HttpError(401, "unauthenticated", "Sign in first.", { reason: "access_ended" });
        // Owner-only mode: a live session that is not the Owner's is refused with its own reason (the screens show "Access ended").
        if (!found && (await endNonOwnerSession(auth, headers))) throw new HttpError(401, "unauthenticated", OWNER_ONLY_MESSAGE, { reason: "owner_only" });
        const actor = authorize(found, action);
        // Sample 2: the Owner/Admin's Add sets the transaction-local tag the roots' triggers read (migration 310). Nothing else sets it.
        const sampleAdd = actor.role === "owner_admin" && req.headers["x-rooftec-sample"] === "add";
        const out = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
          if (sampleAdd) await c.query("select set_config('rooftec_sample.add', 'on', true)");
          const scope = await jobScopeFor(c, actor, action, req, "strip"); // A15: own jobs and assigned jobs, before the handler runs
          const answer = await handler(req, actor, c);
          // A stripped answer says so in one field the screens read, so none guesses from a missing key.
          return scope.strip ? { ...answer, body: { ...(stripAmounts(answer.body) as object), amountsWithheld: true } } : answer;
        });
        await out.afterCommit?.(); // work that must follow a committed transaction (a session move)
        res.status(out.status ?? 200).json(out.body);
      } catch (error) {
        next(error);
      }
    };

  // The same check for a route that answers bytes (map tiles, MX1): authorized, run in the caller's tenant context.
  const binaryRoute =
    (action: Action, handler: BinaryHandler) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const actor = authorize(await resolveActor(auth, db, headersOf(req)), action);
        const out = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
          await jobScopeFor(c, actor, action, req);
          return handler(req, actor, c);
        });
        res.status(200).type(out.contentType);
        if (out.cacheControl) res.setHeader("Cache-Control", out.cacheControl);
        for (const [k, v] of Object.entries(out.headers ?? {})) res.setHeader(k, v);
        res.send(out.body);
      } catch (error) {
        next(error);
      }
    };

  // ---------- me, companies and teams (A13) ----------
  registerPeopleRoutes(api, route, { auth });
  registerPermissionRoutes(api, route);
  registerSignInLockRoutes(api, route, { db: signInPoolOf(auth) });
  registerViewAsRoutes(api, { auth, db });

  // ---------- Show revenue totals, per role (A16a) ----------
  registerVisibilityRoutes(api, route);

  // ---------- words and each person's language (A39a) ----------
  registerWordRoutes(api, route);
  registerLeadSourceRoutes(api, route); // owner-finish-lead-sources: the company's lead-source list (Settings > Lists)

  // ---------- service areas (A60a) ----------
  registerAreaRoutes(api, route);
  registerSampleJobRoutes(api, route, { db, auth, blobs, ownerPool: () => options.ownerPool ?? getOwnerPool() }); // sample 2: Add and Remove sample job (Settings, Owner/Admin)
  registerStormImportRoutes(api, route, { db });

  // ---------- settings and custom prices (A18) ----------
  registerSettingsRoutes(api, route);

  // ---------- company ----------
  const companyCols = "id, name, time_zone, legal_name, legal_address, city_license_no, excise_license_no, labor_warranty_years, revision";
  api.get("/company", route("company.read", async (_req, _a, c) => {
    const { rows } = await c.query(`select ${companyCols} from company`);
    return { body: rows[0] };
  }));
  // The identity block (S49, T13): each field printable, 1 to 200 characters; null clears it; an absent field stays.
  // Only documents rendered afterwards use it.
  const S49_FIELDS = [
    ["legalName", "legal_name"],
    ["legalAddress", "legal_address"],
    ["cityLicenseNo", "city_license_no"],
    ["exciseLicenseNo", "excise_license_no"],
  ] as const;
  api.patch("/company", route("company.configure", async (req, a, c) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    // The display name: 1 to 60 characters (A13, the design's rule), and not one of the person's other companies' names.
    // Only a changed name is checked: a company with a longer legacy name, or a name another of the person's companies also
    // holds, keeps saving its legal values and warranty years with the name sent back as it is.
    const current = (await c.query<{ name: string }>("select name from company where id = app_company_id()")).rows[0]?.name;
    const sent = body.name;
    const unchanged = typeof sent === "string" && current !== undefined && sent.trim() === current;
    const name = unchanged ? current : nameFrom(req.body, "company");
    if (!unchanged) await refuseDuplicateCompany(c, name, a.companyId);
    const params: unknown[] = [name, revision(req.body)];
    const sets: string[] = [];
    for (const [key, column] of S49_FIELDS) {
      const v = body[key];
      if (v === undefined) continue;
      if (v !== null && (typeof v !== "string" || !v.trim() || v.trim().length > 200)) {
        throw new HttpError(400, "invalid", `${key} is text of 1 to 200 characters, or null to clear it.`);
      }
      params.push(v === null ? null : printable(v.trim(), key));
      sets.push(`${column} = $${params.length}::text`);
      // A18b: the legal name's one source is its history. The column is kept in step only because the agreement trigger (013) reads it.
      if (key === "legalName") await c.query("insert into company_legal_value (company_id, field, value) values (app_company_id(), 'legal_name', $1)", [v === null ? null : (v as string).trim()]);
    }
    // The labor warranty term (T15): a whole number of years from 1 to 99, or null to clear it. No default exists.
    const years = body.laborWarrantyYears;
    if (years !== undefined) {
      if (a.role !== "owner_admin") throw new HttpError(403, "forbidden", "Your role does not allow this.");
      if (years !== null && (typeof years !== "number" || !Number.isInteger(years) || years < 1 || years > 99)) {
        throw new HttpError(400, "invalid", "laborWarrantyYears is a whole number of years from 1 to 99, or null to clear it.");
      }
      params.push(years);
      sets.push(`labor_warranty_years = $${params.length}::smallint`);
    }
    const { rows } = await c.query(
      `update company set ${["name = $1", ...sets].join(", ")} where id = app_company_id() and revision = $2 returning ${companyCols}`,
      params,
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "company", a.companyId);
  }));
  // The labor warranty years (question 58, A12a): the company's own value, typed by the Owner or an Admin (PATCH /company, laborWarrantyYears).
  // It is Not set until then. Settings offers 5 years as the default and 10 as the standard other choice, with Carson's dated line of
  // 2026-11-17 as the source; this read shows them and sets nothing.
  api.get("/company/labor-warranty", route("company.configure", async (_req, a, c) => {
    if (a.role !== "owner_admin") throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const years = (await c.query<{ y: number | null }>("select labor_warranty_years as y from company where id = app_company_id()")).rows[0]!.y;
    return { body: { years, display: laborYearsSet(years) ? `${years} ${years === 1 ? "year" : "years"}` : LABOR_WARRANTY_NOT_SET, suggestion: LABOR_WARRANTY_SUGGESTION } };
  }));
  // The lien days (plan 1.4f, question 52): the Owner accepts the 120 days once in Settings. Until then every job's lien deadline
  // reads "unknown". The constants page's CLK-9 row is not touched. Owner/Admin only; the days never change once accepted.
  const lienDaysView = async (c: pg.PoolClient) => {
    const { rows } = await c.query<{ days: number | null; accepted_at: Date | null; accepted_by: string | null }>(
      "select lien_days as days, lien_days_accepted_at as accepted_at, lien_days_accepted_by as accepted_by from company where id = app_company_id()",
    );
    const r = rows[0]!;
    const name = r.accepted_by ? ((await memberNames(c, [r.accepted_by])).get(r.accepted_by) ?? null) : null;
    return {
      accepted: r.days !== null,
      days: r.days,
      acceptedAt: r.accepted_at ? r.accepted_at.toISOString() : null,
      acceptedBy: name,
      // What the Owner may accept: the plan's reading of 2026-11-17, SDCL 44-9-15. Never applied until accepted.
      reading: Number(LIEN_DAYS_READING),
    };
  };
  api.get("/company/lien-days", route("payment.read", async (_req, _a, c) => ({ body: await lienDaysView(c) })));
  api.post("/company/lien-days", route("company.configure", async (req, a, c) => {
    if (a.role !== "owner_admin") throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const days = (req.body as Record<string, unknown> | undefined)?.days;
    if (days !== Number(LIEN_DAYS_READING)) throw new HttpError(400, "invalid", `days is ${LIEN_DAYS_READING}, the reading of plan 1.4f that the Owner accepts.`);
    const { rowCount } = await c.query("update company set lien_days = $1::smallint where id = app_company_id() and lien_days is null", [days]);
    if (!rowCount) throw new HttpError(409, "already_accepted", "The lien days were already accepted and do not change.");
    return { status: 201, body: await lienDaysView(c) };
  }));
  // Carson's recorded rates: money, so Crew never reaches them (FX02).

  // ---------- members ----------
  api.get("/members", route("member.read", async (_req, _a, c) => {
    const { rows } = await c.query(
      `select m.id, m.user_id, m.role, m.readiness_grant, m.internal_cost_grant, m.history_confirm_grant, m.revoked_at, m.revision
       from membership m order by m.created_at`,
    );
    return { body: rows };
  }));
  api.post("/members", route("member.manage", async (req, _a, c) => {
    if (isOwnerOnly(auth)) throw new HttpError(403, "owner_only", "Rooftec is private to its Owner for now: adding people is off.");
    const role = oneOf(req.body, "role", ROLES);
    // An existing account gets the membership and no token: the person signs in with their own password. There is
    // no consent step yet (open item for Carson).
    const invite = await inviteUser(auth, text(req.body, "email", 320), text(req.body, "name"));
    const { rows } = await c.query(
      "insert into membership (company_id, user_id, role) values (app_company_id(), $1, $2) returning id, user_id, role, revision",
      [invite.userId, role],
    );
    return { status: 201, body: { member: rows[0], setPasswordToken: invite.token, expiresAt: invite.expiresAt, existingAccount: invite.existingAccount } };
  }));
  api.patch("/members/:id", route("member.manage", async (req, _a, c) => {
    const id = idParam(req);
    const role = oneOf(req.body, "role", ROLES);
    // Each grant is stated with every change; an absent grant becomes false. A grant on anyone but an Estimator
    // is refused by the database (400).
    const granted = (key: string) => (req.body as Record<string, unknown> | undefined)?.[key] === true;
    const { rows } = await c.query(
      `update membership set role = $1, readiness_grant = $2, internal_cost_grant = $3, history_confirm_grant = $4
       where id = $5 and revision = $6 and revoked_at is null
       returning id, user_id, role, readiness_grant, internal_cost_grant, history_confirm_grant, revision`,
      [role, granted("readinessGrant"), granted("internalCostGrant"), granted("historyConfirmGrant"), id, revision(req.body)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "membership", id);
  }));
  api.delete("/members/:id", route("member.manage", async (req, a, c) => {
    const id = idParam(req);
    const { rows } = await c.query<{ user_id: string }>(
      "update membership set revoked_at = now() where id = $1 and revoked_at is null returning user_id",
      [id],
    );
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const ended = await revokeSessions(auth, rows[0].user_id, a.companyId);
    return { body: { revoked: id, sessionsEnded: ended } };
  }));

  // ---------- audit ----------
  api.get("/audit", route("audit.read", async (_req, _a, c) => {
    const { rows } = await c.query(
      "select id, at, actor_user_id, actor_link_id, action, table_name, record_id from audit_event order by id desc limit 100",
    );
    return { body: rows };
  }));

  // ---------- sources (CG18) ----------
  const sourceCols = "id, namespace, name, capability_mode, enabled, revision";
  api.get("/sources", route("source.read", async (_req, _a, c) => {
    const { rows } = await c.query(`select ${sourceCols} from source_definition order by namespace`);
    return { body: rows };
  }));
  api.post("/sources", route("source.manage", async (req, _a, c) => {
    const { rows } = await c.query(
      `insert into source_definition (company_id, namespace, name, capability_mode) values (app_company_id(), $1, $2, $3)
       returning ${sourceCols}`,
      [text(req.body, "namespace", 100), text(req.body, "name"), oneOf(req.body, "capabilityMode", MODES)],
    );
    return { status: 201, body: rows[0] };
  }));
  api.get("/sources/:id", route("source.read", async (req, _a, c) => {
    const { rows } = await c.query(`select ${sourceCols} from source_definition where id = $1`, [idParam(req)]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return { body: rows[0] };
  }));
  api.patch("/sources/:id", route("source.manage", async (req, _a, c) => {
    const id = idParam(req);
    const { rows } = await c.query(
      `update source_definition set name = $1, capability_mode = $2 where id = $3 and revision = $4 returning ${sourceCols}`,
      [text(req.body, "name"), oneOf(req.body, "capabilityMode", MODES), id, revision(req.body)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "source_definition", id);
  }));
  api.post("/sources/:id/records", route("source.manage", async (req, _a, c) => {
    const { rows } = await c.query(
      `insert into source_record (company_id, source_definition_id, raw_key, capability_mode)
       values (app_company_id(), $1, $2, $3) returning id, source_definition_id, raw_key, capability_mode`,
      [idParam(req), text(req.body, "rawKey", 200), oneOf(req.body, "capabilityMode", MODES)],
    );
    return { status: 201, body: rows[0] };
  }));

  // ---------- evidence: append-only (invariant 5, Dec. 20) ----------
  api.post("/evidence", route("evidence.append", async (req, a, c) => {
    const { rows } = await c.query(
      `insert into evidence (company_id, kind, capability_mode, captured_by) values (app_company_id(), $1, $2, $3)
       returning id, kind, capability_mode, captured_at`,
      [text(req.body, "kind", 60), oneOf(req.body, "capabilityMode", MODES), a.userId],
    );
    return { status: 201, body: rows[0] };
  }));
  api.get("/evidence/:id", route("evidence.read", async (req, _a, c) => {
    const { rows } = await c.query("select id, kind, capability_mode, captured_at, captured_by from evidence where id = $1", [idParam(req)]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return { body: rows[0] };
  }));

  // ---------- leads and Projects (T7) ----------
  registerProjectRoutes(api, route);
  registerInquiryRoutes(api, route);
  registerPipelineRoutes(api, route); // A27a: the Pipeline page's list, counts and chips for the viewer
  registerDashboardCardRoutes(api, route); // A25a: /home/* (not /dashboard: counts and one job's own figure, no sum)
  registerApprovalRoutes(api, route); // A26: /home/approvals, the Approvals card's groups for the viewer (no amount, no sum)
  registerPaperworkRoutes(api, route, { rulesPack, settings: paymentSettings }); // A26: /home/paperwork, the Paperwork dates card (stored clocks, lien, valid-until; no amount)

  // ---------- the bell: notices and each person's choice of kinds (A20a) ----------
  registerNotificationRoutes(api, route);
  registerCustomerRoutes(api, route);
  registerSupportRoutes(api, route);
  // ---------- the Tools page: a member's own notes, tasks and lists (A21) ----------
  registerNoteRoutes(api, route);
  registerTaskRoutes(api, route);
  registerCalendarRoutes(api, route); // A22: the Calendar feed, its events, booking requests, the booking contact and availability
  registerActivityRoutes(api, route); // A23: the Activity feed and the needs-attention queue, each row filtered by role
  registerBadgeRoutes(api, route); // A23: the shell's Calendar and Website counts, for holders only
  registerWebsiteRoutes(api, route); // A23: the Website tab: inquiry counts and list, visit figures, the revenue line (behind its switch)
  registerIndexDeleteRoutes(api, route); // A47: delete a retired job, restore a deleted one
  registerIndexListRoutes(api, route, binaryRoute); // A47: the Index lists and "this list as CSV"
  registerDocumentRoutes(api, route, binaryRoute, { db, auth, blobs }); // A32: a job's document list, the inspection report and the one-document viewer
  registerSearchRoutes(api, route); // A20b: the shell's search box
  registerReviewRequestRoutes(api, route); // A37: the review request draft and its result
  registerJobScopeRoutes(api, route); // A15: sold by, the assigned General contractor, the balance word
  registerReportRoutes(api, route, binaryRoute, { settingsFor }); // A48a: /receivables/* (payment.read; company sum needs the revenue switch), /margin/by-job and the CPA export (Owner/Admin only)
  registerCommissionRoutes(api, route); // A15b: the commission record, the two rates, a job's lead type

  // ---------- properties, the map and address search (T6) ----------
  registerPropertyRoutes(api, route);

  // ---------- storms: NOAA reports and radar estimates, read-only (MX3) ----------
  registerStormRoutes(api, route);

  // ---------- the shared building index: map tiles, a building, the list (MX1) ----------
  registerBuildingRoutes(api, route, binaryRoute);
  registerCanvassRoutes(api, route, binaryRoute);

  // ---------- Maps: the layer seam, the building drawer, watched addresses and the storm-day notice (A41) ----------
  registerMapRoutes(api, route);

  // ---------- the City's permit and parcel stores: reads by role, refresh, upload and tag change by the Owner or an Admin (A15c) ----------
  registerCityRoutes(api, route, { db, auth, city });
  registerPermitLookupRoutes(api, route, { auth, city });

  // ---------- photos and crew assignments (T8) ----------
  registerPhotoRoutes(api, route, { db, auth, blobs });
  registerProjectModelRoutes(api, route, { db, auth, blobs }); // A28: a job's model file (the Owner or an Admin attaches)
  registerProjectHistoryRoutes(api, route); // A28: a job's history, scoped per role, no stored values
  registerProjectOverviewRoutes(api, route, { rulesPack, settings: paymentSettings }); // A28: the Overview page's data, one read
  registerProjectExportRoutes(api, { db, auth, blobs, rulesPack, settings: paymentSettings }); // A28: the Owner's job export (zip)

  // ---------- measurements, the pricebook and the draft quote (T11) ----------
  registerMeasurementRoutes(api, route, { settingsFor });
  registerStudioIntakeRoutes(api, route, { db, auth, blobs }); // Roof Layer Studio intake, draft 1: preview, save, confirm
  registerInspectionRoutes(api, route, { settingsFor }); // A30: the Measure tab's checklist, findings, hidden condition, order waste and takeoff
  registerPricebookRoutes(api, route, { settings });
  registerPricebookImportRoutes(api, route, { settings });
  registerDraftQuoteRoutes(api, route, { settingsFor });

  // ---------- quote versions, approval, the customer PDF and acceptance (T12) ----------
  registerQuoteRoutes(api, route, { settingsFor, defaultsFor, db, auth });

  // ---------- agreements, clocks, the order hold and deliveries at $0 (T13) ----------
  registerAgreementRoutes(api, route, { db, auth, rulesPack });
  registerDeliveryRoutes(api, route, { db, linkOrigin }, binaryRoute);

  // ---------- the payment ledger, installment schedule, receipts, invoices, credit memos and work days (T14) ----------
  registerPaymentRoutes(api, route, { db, auth, settings: paymentSettings, seams: paymentSeams, rulesPack });

  // ---------- backups (T9): what Owner/Admin should know; the runs themselves are installation-wide ----------
  api.get("/system/backups", route("backup.read", async (_req, _a, c) => {
    const runs = await recentBackups(c);
    // disk: the latest finished run's free and total bytes; null when either is unknown. restoreChecks: the drill's record, newest first, at most 5.
    return { body: { notice: backupNotice(runs, new Date()), disk: await latestDisk(c), restoreChecks: await recentRestoreChecks(c), runs: runs.map(({ status, startedAt, finishedAt, encrypted, offsite }) => ({ status, startedAt, finishedAt, encrypted, offsite })) } };
  }));

  // ---------- the company's record export (T9): a zip with the photo originals, audited as an export ----------
  // Photos past a zip's 4 GB come in parts. GET /exports/parts says how many and pins the photo set with asOf;
  // POST /exports?part=N&asOf=… downloads each part of that same set (x-rooftec-export-part says "1 of 2").
  const asOfParam = (value: unknown): Date | undefined => {
    if (value === undefined) return undefined;
    const d = new Date(String(value));
    if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 60_000) throw new HttpError(400, "invalid", "asOf must be the time GET /api/exports/parts returned.");
    return d;
  };
  api.get("/exports/parts", route("export.create", async (_req, _a, c) => ({ body: await exportParts(c, new Date()) })));
  api.post("/exports", async (req, res, next) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "export.create");
      const part = req.query.part === undefined ? 1 : Number(req.query.part);
      if (!Number.isInteger(part) || part < 1) throw new HttpError(400, "invalid", "part must be a whole number, 1 or more.");
      const asOf = asOfParam(req.query.asOf);
      const plan = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
        // The database's own schema version (migration 011's schema_version(): rooftec_app cannot read schema_migrations).
        const { rows: version } = await c.query<{ v: string | null }>("select schema_version() as v");
        const built = await planExport(c, {
          userId: actor.userId,
          schemaVersion: version[0]?.v ?? "unknown",
          part,
          asOf,
          // Member names for the readable summary, on the same tenant connection: company_member_names() returns this
          // company's members only, revoked ones included (migration 005).
          names: async (ids) => {
            const { rows } = await c.query<{ user_id: string; name: string }>("select user_id, name from company_member_names() where user_id = any($1)", [ids]);
            return new Map(rows.map((r) => [r.user_id, r.name]));
          },
        }).catch((e: unknown) => {
          throw e instanceof NoSuchPartError ? new HttpError(404, "not_found", e.message) : e;
        });
        await c.query(
          `insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after)
           values (app_company_id(), app_user_id(), 'export', 'export', $1, $2)`,
          [
            built.exportId,
            JSON.stringify({ fileName: built.fileName, part: built.part, parts: built.parts, files: built.fileEntries, photos: built.photos.length, photoBytes: built.photos.reduce((n, p) => n + p.size, 0) }),
          ],
        );
        return built;
      });
      res.status(200);
      res.setHeader("content-type", "application/zip");
      res.setHeader("content-disposition", `attachment; filename="${plan.fileName}"`);
      res.setHeader("x-rooftec-export-id", plan.exportId);
      res.setHeader("x-rooftec-export-part", `${plan.part} of ${plan.parts}`);
      res.setHeader("cache-control", "private, no-store");
      // Returned files (T13) are read one at a time as the zip streams, in their own tenant transaction each.
      const readReturned = (id: string) =>
        withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
          // An agreement's returned paper (T13) or a change order's returned signed file (A9); ids are unique across both.
          const { rows } = await c.query<{ bytes: Buffer }>(
            "select bytes from agreement_return_file where id = $1 union all select bytes from change_order_return_file where id = $1 union all select bytes from quote_signed_copy where id = $1",
            [id],
          );
          return rows[0] ? new Uint8Array(rows[0].bytes) : null;
        });
      await streamExport(plan, blobs, res, readReturned);
    } catch (error) {
      // Once the zip has started, a failure can only cut it off; the download then fails rather than lies.
      // A client that went away is not a server error.
      if (res.headersSent) {
        if (!res.destroyed) console.error("export stream failed", error);
        res.destroy();
        return;
      }
      next(error);
    }
  });

  // ---------- the project bundle (sample 7): one zip with everything the app holds for the chosen jobs; Owner/Admin ----------
  // ?scope=sample|all (default sample), or repeated ?project=<id> to name jobs. The zip streams from one snapshot; its audit row follows the stream.
  api.post("/bundles", async (req, res, next) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "export.create");
      if (actor.role !== "owner_admin") throw new HttpError(403, "forbidden", "Only the Owner or an Admin downloads a project bundle.");
      const named = ([] as unknown[]).concat(req.query.project ?? []);
      if (named.some((x) => !isUuid(x))) throw new HttpError(400, "invalid", "project must be a project id.");
      const scope = req.query.scope === undefined ? "sample" : req.query.scope;
      if (scope !== "sample" && scope !== "all") throw new HttpError(400, "invalid", "scope must be sample or all.");
      const choice: BundleChoice = named.length ? { scope: "projects", projectIds: named as string[] } : { scope };
      const result = await writeBundle({ db, blobs }, actor, choice, res, {
        onStart: () => {
          res.status(200);
          res.setHeader("content-type", "application/zip");
          res.setHeader("content-disposition", `attachment; filename="rooftec-bundle-${new Date().toISOString().slice(0, 10)}.zip"`);
          res.setHeader("cache-control", "private, no-store");
        },
      });
      await recordBundleExport(db, actor, choice, result).catch((error: unknown) => console.error("bundle export audit failed", error));
    } catch (error) {
      if (res.headersSent) {
        if (!res.destroyed) console.error("bundle export stream failed", error);
        res.destroy();
        return;
      }
      next(error);
    }
  });

  api.use((_req, _res, next) => next(new HttpError(404, "not_found", "No such API route.")));
  // Errors: a known status and a short message; never a stack trace or SQL.
  api.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const known = error instanceof HttpError ? error : pgError(error);
    if (known) {
      res.status(known.status).json({ ...known.extra, error: known.code, message: known.message });
      return;
    }
    if ((error as { type?: string }).type === "entity.parse.failed") {
      res.status(400).json({ error: "invalid", message: "The request body is not valid JSON." });
      return;
    }
    if ((error as { type?: string }).type === "request.aborted") return; // the client went away mid-upload; it resumes later
    if ((error as { type?: string }).type === "entity.too.large") {
      res.status(413).json({ error: "too_large", message: "The request is larger than this route accepts; send smaller chunks." });
      return;
    }
    // Any other body-parser client error (an unknown Content-Encoding or charset: 415; a corrupt gzip body: 400) is the
    // client's, never a 500 or a logged stack (T13 review F37).
    const parserStatus = (error as { status?: unknown; expose?: unknown }).status;
    if (typeof parserStatus === "number" && parserStatus >= 400 && parserStatus < 500 && (error as { expose?: unknown }).expose === true) {
      res.status(parserStatus).json(
        parserStatus === 415
          ? { error: "unsupported_media_type", message: "Send the body as UTF-8 JSON, with no content encoding or a supported one." }
          : { error: "invalid", message: "The request body could not be read." },
      );
      return;
    }
    console.error("api error", error);
    res.status(500).json({ error: "server_error", message: "Something went wrong." });
  });
  return api;
}
