import type express from "express";
import type pg from "pg";

import {
  CONSTANTS,
  CUSTOM_PRICE_IDS,
  OWNER_ONLY_PRICE_IDS,
  READ_TYPED_IDS,
  SETTINGS_LIST,
  type CompanyLegal,
  type EngineSettings,
  type SettingsListEntry,
  displayWord,
  effectiveConstants,
  hailInches,
  isTypeable,
  parseCustom,
  priceKind,
  resolvePrice,
  resolveTyped,
  settingsFromConstants,
} from "@rooftec/domain/server";

import { type Action, type Actor, can, HttpError } from "./authorize";
import type { Handler } from "./http";
import { ratesOf } from "./rates";
import { settingsOfProject, settingsOfVersion } from "./sample-prices";

/**
 * The settings store (A18; plan 1.4c). docs/spec/constants.md stays the signed list. A value typed in the app (setting_value, migration 043)
 * fills only a line the list leaves unset and only on an Owner-set line; a custom price (custom_rate, migration 044) goes first on the
 * customer base rates, the labor lines and LAB-2 / LAB-4, then the signed default, then unknown. MAT-2 takes no custom value.
 * Both are append-only. The readers below give a NEW draft or quote version the effective settings; a version already made keeps the
 * settings it froze. The lien days (company.lien_days) and the labor warranty years (company.labor_warranty_years) stay company columns,
 * read here beside the rest.
 *
 *   GET  /api/settings                 every constants line: status word, who sets it, what it holds back, the value where the role may see it
 *   GET  /api/settings/:id/history     the stored rows for one line
 *   PUT  /api/settings/:id             { value: string | null }: type (or clear) a value; Owner/Admin, an Owner-set line the page leaves unset
 *   PUT  /api/rates/:id                { value }: a custom price; the role must see that kind of price (LAB-2 and LAB-4: Owner/Admin only)
 *   POST /api/rates/:id/restore        a new row back to the signed value; the history stays
 *   GET  /api/company/rates            the rates in effect
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;
/** The engine settings for a project (sample 2c): the SAMPLE set for a sample job, else the company's effective settings (or the test seam). The project is always named. */
export type SettingsFor = (c: pg.PoolClient, projectId: string) => Promise<EngineSettings>;

/** The company's default settings as of a time (A31a): the signed list plus the typed company values, no custom price. */
export type DefaultsAsOf = (c: pg.PoolClient, versionId: string) => Promise<EngineSettings>;

export interface Stored {
  readonly typed: Record<string, string>;
  readonly custom: Record<string, string>;
}

/** The newest row per line; a cleared or restored line has no value in use. */
export async function storedValues(c: pg.PoolClient): Promise<Stored> {
  const typed = await c.query<{ constant_id: string; v: string | null }>("select distinct on (constant_id) constant_id, value as v from setting_value order by constant_id, seq desc");
  const custom = await c.query<{ constant_id: string; v: string | null }>("select distinct on (constant_id) constant_id, value_after as v from custom_rate_visible order by constant_id, seq desc");
  const keep = (rows: { constant_id: string; v: string | null }[]) => Object.fromEntries(rows.filter((r) => r.v !== null).map((r) => [r.constant_id, r.v!]));
  return { typed: keep(typed.rows), custom: keep(custom.rows) };
}

const LEGAL_FIELDS = { businessForm: "business_form", legalName: "legal_name", signerName: "signer_name", signerTitle: "signer_title" } as const;
/** The company's phone and email (A49): the same append-only store, but not part of the legal identity block (`full` ignores them). */
const CONTACT_FIELDS = { companyPhone: "company_phone", companyEmail: "company_email" } as const;
const WRITE_FIELDS = { ...LEGAL_FIELDS, ...CONTACT_FIELDS } as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[0-9+().\- x]{7,40}$/;
/** A phone number has at least 7 digits: "-------" and "xxxxxxx" pass the character set and are not numbers. */
const phoneOk = (t: string) => PHONE.test(t) && (t.match(/\d/g) ?? []).length >= 7;
/** History rows name who made each change (created_by, a user id) for the Owner or an Admin only; every other reader gets the rows without it. */
const forReader = <T extends { created_by?: unknown }>(actor: Actor, rows: T[]): Omit<T, "created_by">[] =>
  rows.map((r) => { if (actor.role === "owner_admin") return r; const { created_by: _who, ...rest } = r; return rest; });

async function storedContacts(c: pg.PoolClient): Promise<{ companyPhone: string | null; companyEmail: string | null }> {
  const { rows } = await c.query<{ field: string; value: string | null }>("select distinct on (field) field, value from company_legal_value where field in ('company_phone', 'company_email') order by field, seq desc");
  const v = (f: string) => rows.find((r) => r.field === f)?.value ?? null;
  return { companyPhone: v("company_phone"), companyEmail: v("company_email") };
}

/**
 * The company's four legal values (A18b), newest row each. `full` is true once the form, the signer's name or the signer's title has a row:
 * until then the company is "legacy" (the legal name alone, its row if any else the older column, and no signature).
 */
export async function storedLegal(c: pg.PoolClient, columnName: string | null = null): Promise<{ legal: CompanyLegal; full: boolean }> {
  const { rows } = await c.query<{ field: string; value: string | null }>("select distinct on (field) field, value from company_legal_value order by field, seq desc");
  const full = rows.some((r) => r.field in { business_form: 1, signer_name: 1, signer_title: 1 });
  const v = (f: string) => rows.find((r) => r.field === f)?.value ?? null;
  // Only the legal name may fall back to the older company column, and only when it never had a row (a cleared name stays cleared).
  const legalName = rows.some((r) => r.field === "legal_name") ? v("legal_name") : columnName;
  return { legal: { businessForm: v("business_form"), legalName, signerName: v("signer_name"), signerTitle: v("signer_title") }, full };
}

/** The engine settings for this company, for a new draft or a new quote version. */
export const effectiveEngineSettings: SettingsFor = (c, projectId) =>
  settingsOfProject(c, projectId, async () => {
    const { typed, custom } = await storedValues(c);
    return settingsFromConstants(effectiveConstants(typed, custom));
  });

/**
 * The test seam's settings with this company's stored custom prices on top, so a custom price reaches a new draft in a world whose
 * settings are synthetic. Only the lines a custom price names are replaced; with none stored the seam's object is returned as it is.
 */
export const seamSettingsFor = (base: EngineSettings): SettingsFor => (c, projectId) => settingsOfProject(c, projectId, () => seamCustomOnTop(c, base));
const seamCustomOnTop = async (c: pg.PoolClient, base: EngineSettings): Promise<EngineSettings> => {
  const { custom } = await storedValues(c);
  if (Object.keys(custom).length === 0) return base;
  const eff = settingsFromConstants(effectiveConstants({}, custom));
  const has = (id: string) => custom[id] !== undefined;
  return {
    ...base,
    basePerSquare: { cash: has("PRC-1") ? eff.basePerSquare.cash : base.basePerSquare.cash, insurance: has("PRC-2") ? eff.basePerSquare.insurance : base.basePerSquare.insurance },
    addOnThreshold: has("LAB-2") ? eff.addOnThreshold : base.addOnThreshold,
    laborRates: {
      perSquare: has("LAB-1") ? eff.laborRates.perSquare : base.laborRates.perSquare,
      addOnPerSquare: has("LAB-3") ? eff.laborRates.addOnPerSquare : base.laborRates.addOnPerSquare,
      schedule: {
        threshold: has("LAB-2") ? eff.laborRates.schedule.threshold : base.laborRates.schedule.threshold,
        firstBandUpper: has("LAB-4") ? eff.laborRates.schedule.firstBandUpper : base.laborRates.schedule.firstBandUpper,
      },
    },
  };
};

/**
 * What a custom price is compared with on the changed-price list: constants.md plus the company list (setting_value rows made at or
 * before the version's creation, newest per line; the table is append-only), with no custom price applied. A version's list reads at its preparation time.
 */
export const defaultsAsOf: DefaultsAsOf = (c, versionId) => settingsOfVersion(c, versionId, () => realDefaultsAsOf(c, versionId));
const realDefaultsAsOf = async (c: pg.PoolClient, versionId: string): Promise<EngineSettings> => {
  const { rows } = await c.query<{ constant_id: string; v: string | null }>(
    "select distinct on (constant_id) constant_id, value as v from setting_value where created_at <= (select created_at from estimate_version where id = $1) order by constant_id, seq desc",
    [versionId],
  );
  const typed = Object.fromEntries(rows.filter((r) => r.v !== null).map((r) => [r.constant_id, r.v!]));
  return settingsFromConstants(effectiveConstants(typed, {}));
};

/** The test seam's twin: its synthetic settings are the defaults, whatever custom prices are stored. */
export const seamDefaultsAsOf = (base: EngineSettings): DefaultsAsOf => (c, versionId) => settingsOfVersion(c, versionId, async () => base);

export const entryOf = (id: string): SettingsListEntry => {
  const e = SETTINGS_LIST.find((x) => x.id === id);
  if (!e) throw new HttpError(404, "not_found", `No constants line ${id}.`);
  return e;
};

/** Whether this person may see (and so change) a price of this kind (1.4c rule 3). Customer rates need the customer amounts; labor and pitch lines need rates.read. */
/** Typed lines that are customer money (the pitch add-on, margin, floor, overhead maximum) or labor money: gated like the prices. */
const MONEY_KIND: Readonly<Record<string, "customer" | "labor">> = { "PRC-3": "customer", "PRC-6": "customer", "PRC-7": "customer", "PRC-8": "customer", "LAB-5": "labor" };
export const maySee = (actor: Actor, id: string): boolean => {
  const kind = priceKind(id) ?? MONEY_KIND[id];
  // A15 moved the customer-amounts test to amounts.read: the Owner, an Admin and the Project manager read customer rates; Sales (own jobs only), the General contractor and Crew do not.
  if (kind === "customer") return can(actor, "amounts.read");
  // The pitch lines are read by every office role and the General contractor (not Crew); only the Owner or an Admin sets them.
  if (kind === "pitch") return actor.role !== "crew";
  // The labor lines: Owner/Admin, the General contractor (Carson, 2026-11-17: "Yes he can change it"), or the cost grant.
  return actor.role === "owner_admin" || actor.role === "general_contractor" || can(actor, "rates.read");
};

/** The signed value of a line: the machine-readable block for lines code reads, else the page's own words unless the line is unset. */
export const signedOf = (e: SettingsListEntry): unknown => (e.id in CONSTANTS ? (CONSTANTS as Record<string, unknown>)[e.id] : e.signed === "Unset" ? null : e.value);

function lineView(e: SettingsListEntry, s: Stored, actor: Actor) {
  const signed = signedOf(e);
  const custom = s.custom[e.id];
  const price = CUSTOM_PRICE_IDS.includes(e.id);
  const hidden = (price || e.id in MONEY_KIND) && !maySee(actor, e.id); // a role that cannot see this price learns nothing of a custom one: the signed word only
  const resolved = hidden ? { value: null, source: "signed" as const } : custom !== undefined ? resolvePrice(e.id, signed, parseCustom(e.id, custom)) : resolveTyped(e, signed, s.typed[e.id]);
  const visible = !hidden && (actor.role === "owner_admin" || price);
  return {
    id: e.id,
    name: e.name,
    status: e.status,
    word: displayWord(e, resolved.source),
    ...(resolved.source === "typed" && !READ_TYPED_IDS.includes(e.id) ? { storedNotRead: true } : {}),
    setters: e.setters,
    holdsBack: e.holdsBack,
    typeable: isTypeable(e),
    customizable: CUSTOM_PRICE_IDS.includes(e.id),
    source: resolved.source,
    ...(visible ? { value: resolved.value, signedValue: signed } : {}),
  };
}

// Canonical positive numbers: no leading zeros, no sign, at most two places.
const MONEY = /^[1-9]\d{0,6}(\.\d{1,2})?$|^0\.(0[1-9]|[1-9]\d?)$/;
const RISE = /^[1-9]\d?(\.\d{1,2})?$|^0\.(0[1-9]|[1-9]\d?)$/;
const twoPlaces = (t: string) => (t.includes(".") ? t.padEnd(t.indexOf(".") + 3, "0") : `${t}.00`);

/** A custom value as the text stored: money and a pitch as two-place decimals, LAB-4 as JSON {rise, inclusive}. */
export function customText(id: string, v: unknown): string {
  const bad = (m: string) => new HttpError(400, "invalid", m);
  if (id === "LAB-4") {
    const { rise, inclusive } = (v ?? {}) as { rise?: unknown; inclusive?: unknown };
    if (typeof rise !== "string" || !RISE.test(rise) || Number(rise) > 24 || typeof inclusive !== "boolean") throw bad('LAB-4 is {"rise": "12.00", "inclusive": true}.');
    return JSON.stringify({ rise: twoPlaces(rise), inclusive });
  }
  if (typeof v !== "string") throw bad("value is text such as \"385.00\".");
  const t = v.trim();
  if (id === "LAB-2" ? !RISE.test(t) || Number(t) > 24 : !MONEY.test(t)) throw bad(id === "LAB-2" ? "LAB-2 is a rise per 12 above 0 and up to 24, with no leading zero." : "A price is a positive amount of dollars with up to two places and no leading zero.");
  return twoPlaces(t);
}

/** Who may change a custom price: MAT-2 nobody; LAB-2 and LAB-4 the Owner or an Admin; the rest a role that sees that kind of price. */
function checkRateRole(actor: Actor, id: string): void {
  const kind = priceKind(id);
  if (kind === null) throw new HttpError(404, "not_found", `${id} is not a price line.`);
  if (kind === "coverage") throw new HttpError(403, "no_custom_value", `${id} takes no custom value: it is read from the signed list or the product's own coverage.`);
  if (OWNER_ONLY_PRICE_IDS.includes(id) && actor.role !== "owner_admin") throw new HttpError(403, "forbidden", `Only the Owner or an Admin sets a custom ${id}.`);
  if (!maySee(actor, id)) throw new HttpError(403, "forbidden", "Your role does not see this kind of price, so it does not change it.");
}

/** What this person may do on a custom price line (A43b, decision 1): the rate routes' own check (checkRateRole, behind company.read), as verbs. The page never branches on a role for a write. */
export function rateMay(actor: Actor, id: string): { setRate: boolean; restoreRate: boolean } {
  let ok = can(actor, "company.read");
  if (ok) {
    try {
      checkRateRole(actor, id);
    } catch {
      ok = false;
    }
  }
  return { setRate: ok, restoreRate: ok };
}

/** A value that the engine would refuse is refused here, before it is stored. */
export function checkReads(typed: Record<string, string>, custom: Record<string, string>, pair = true): void {
  try {
    const eff = effectiveConstants(typed, custom);
    settingsFromConstants(eff);
    const band = eff["LAB-4"] as { rise?: string } | null;
    // Only a write of LAB-2 or LAB-4 is held to the pair, so an unrelated price is never blocked by one.
    if (pair && band && Number(band.rise) <= Number(eff["LAB-2"])) throw new RangeError("LAB-4 must be above LAB-2 (the first band is above the first pitch step)");
  } catch (e) {
    throw new HttpError(400, "invalid", e instanceof Error ? e.message : "The engine cannot read this value.");
  }
}

export function registerSettingsRoutes(api: express.Router, route: Route): void {
  api.get("/company/rates", route("rates.read", async (_req, _a, c) => {
    const { typed, custom } = await storedValues(c);
    return { body: { ...ratesOf(effectiveConstants(typed, custom)), custom: Object.keys(custom) } };
  }));

  // A18b: the company's legal settings. Read: every role that reads the company. Write: Owner/Admin (the database checks it again).
  // Every reader sees the company's phone and email on purpose: they are the company's own printed contact, on every document.
  // The history rows carry created_by (a user id) for the Owner or an Admin only.
  api.get("/company/legal", route("company.read", async (_req, actor, c) => {
    const rows = await c.query("select seq, field, value as text, generated, created_by, created_at from company_legal_value order by seq");
    const generated = rows.rows.filter((r) => r.field === "legal_name").at(-1)?.generated ?? false;
    const col = (await c.query<{ n: string | null }>("select legal_name as n from company where id = app_company_id()")).rows[0]!.n;
    return { body: { values: (await storedLegal(c, col)).legal, legalNameGenerated: generated, contacts: await storedContacts(c), history: forReader(actor, rows.rows) } };
  }));
  api.put("/company/legal", route("company.configure", async (req, actor, c) => {
    if (actor.role !== "owner_admin") throw new HttpError(403, "forbidden", "Only the Owner or an Admin changes the company's legal settings.");
    const body = (req.body ?? {}) as Record<string, unknown>;
    const keys = Object.keys(WRITE_FIELDS) as (keyof typeof WRITE_FIELDS)[];
    const sent = keys.filter((k) => body[k] !== undefined);
    if (sent.length === 0) throw new HttpError(400, "invalid", `Send at least one of ${keys.join(", ")}.`);
    for (const k of sent) {
      const v = body[k];
      if (v !== null && (typeof v !== "string" || !v.trim() || v.trim().length > 200)) throw new HttpError(400, "invalid", `${k} is text of 1 to 200 characters, or null to clear it.`);
      if (v !== null && k === "companyEmail" && !EMAIL.test((v as string).trim())) throw new HttpError(400, "invalid", "companyEmail is an email address, or null to clear it.");
      if (v !== null && k === "companyPhone" && !phoneOk((v as string).trim())) throw new HttpError(400, "invalid", "companyPhone is a phone number, or null to clear it.");
      await c.query("insert into company_legal_value (company_id, field, value) values (app_company_id(), $1, $2)", [WRITE_FIELDS[k], v === null ? null : (v as string).trim()]);
    }
    // The column follows the legal name: the agreement trigger (013) and the signing page's no-contract fallback read it (the link login cannot read the history table).
    const col = (await c.query<{ n: string | null }>("select legal_name as n from company where id = app_company_id()")).rows[0]!.n;
    const { legal: values } = await storedLegal(c, col);
    if (sent.includes("legalName")) await c.query("update company set legal_name = $1 where id = app_company_id()", [values.legalName]);
    return { status: 201, body: { values, contacts: await storedContacts(c) } };
  }));

  api.get("/settings", route("company.read", async (_req, actor, c) => {
    const s = await storedValues(c);
    const company = actor.role === "owner_admin"
      ? (await c.query<{ lien_days: number | null; years: number | null }>("select lien_days, labor_warranty_years as years from company where id = app_company_id()")).rows[0]!
      : null;
    return {
      body: {
        constantsVersion: CONSTANTS.version,
        settings: SETTINGS_LIST.map((e) => (CUSTOM_PRICE_IDS.includes(e.id) ? { ...lineView(e, s, actor), may: rateMay(actor, e.id) } : lineView(e, s, actor))),
        ...(company ? { companyValues: { lienDays: company.lien_days, laborWarrantyYears: company.years } } : {}),
      },
    };
  }));

  api.get("/settings/:id/history", route("company.read", async (req, actor, c) => {
    const id = String(req.params.id);
    entryOf(id);
    if (CUSTOM_PRICE_IDS.includes(id)) {
      if (!maySee(actor, id)) throw new HttpError(403, "forbidden", "Your role does not see this kind of price.");
      const rows = await c.query("select r.seq, r.value_before, r.value_after, r.source, (select i.file_name from price_import i where i.id = r.price_import_id) as import_file, r.created_by, r.created_at from custom_rate_visible r where r.constant_id = $1 order by r.seq", [id]);
      return { body: { id, history: forReader(actor, rows.rows) } };
    }
    if (actor.role !== "owner_admin") throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const rows = await c.query("select seq, value, source, created_by, created_at from setting_value where constant_id = $1 order by seq", [id]);
    return { body: { id, history: forReader(actor, rows.rows) } };
  }));

  api.put("/settings/:id", route("company.configure", async (req, actor, c) => {
    const id = String(req.params.id);
    const e = entryOf(id);
    if (CUSTOM_PRICE_IDS.includes(id) || id === "MAT-2") throw new HttpError(400, "price_line", `${id} is a price line: use /api/rates/${id}.`);
    if (e.signed !== "Unset") throw new HttpError(409, "signed_wins", `${id} is on the signed list (${e.status}); a typed value fills only a line the list leaves unset.`);
    if (!isTypeable(e)) throw new HttpError(403, "not_owner_set", `${id} is set by ${e.setters.join(" and ")}, not by a typed value; it needs its recorded answer.`);
    const value = (req.body as { value?: unknown } | undefined)?.value;
    if (value !== null && (typeof value !== "string" || value.trim().length < 1 || value.length > 500)) throw new HttpError(400, "invalid", "value is text up to 500 characters, or null to clear it.");
    // STM-6 is read as a hail size in inches (a decimal or a simple fraction): text the ring could not read would show "Set" and count nothing.
    if (id === "STM-6" && value !== null && hailInches(value as string) === null) throw new HttpError(400, "invalid", "STM-6 is a hail size in inches, such as 1.5 or 3/4.");
    const s = await storedValues(c);
    const next = { ...s.typed };
    if (value === null) delete next[id];
    else next[id] = value.trim();
    if (READ_TYPED_IDS.includes(id)) checkReads(next, s.custom, false);
    await c.query("insert into setting_value (company_id, constant_id, value) values (app_company_id(), $1, $2)", [id, value === null ? null : value.trim()]);
    return { status: 201, body: lineView(e, { ...s, typed: next }, actor) };
  }));

  const writeRate = (restore: boolean): Handler => async (req, actor, c) => {
    const id = String(req.params.id);
    const e = entryOf(id);
    checkRateRole(actor, id);
    // One custom-rate write at a time per company, so the LAB-2 / LAB-4 pair check cannot interleave.
    await c.query("select pg_advisory_xact_lock(hashtextextended('rates:' || app_company_id()::text, 0))");
    const s = await storedValues(c);
    const sv = signedOf(e);
    const before = s.custom[id] ?? (sv === null ? null : typeof sv === "string" ? sv : JSON.stringify(sv));
    const next = { ...s.custom };
    let after: string | null = null;
    if (restore) {
      if (next[id] === undefined) throw new HttpError(409, "no_custom", `${id} has no custom price to restore.`);
      delete next[id];
    } else {
      after = customText(id, (req.body as { value?: unknown } | undefined)?.value);
      next[id] = after;
    }
    checkReads(s.typed, next, id === "LAB-2" || id === "LAB-4");
    await c.query("insert into custom_rate (company_id, constant_id, value_before, value_after) values (app_company_id(), $1, $2, $3)", [id, before, after]);
    return { status: restore ? 200 : 201, body: lineView(e, { ...s, custom: next }, actor) };
  };
  api.put("/rates/:id", route("company.read", writeRate(false)));
  api.post("/rates/:id/restore", route("company.read", writeRate(true)));
}
