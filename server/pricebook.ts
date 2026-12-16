import { randomUUID } from "node:crypto";

import { RECORDED_RATES } from "./rates";
import { SAMPLE_STORE_LABEL, SAMPLE_STORE_REF } from "./sample-prices";
import type express from "express";
import type pg from "pg";

import {
  DURATION_RECIPE,
  type EngineSettings,
  type PackageUnit,
  PACKAGE_UNITS,
  type PriceEvent,
  type PriceStatus,
  type ProductConversion,
  RECIPE_LINE_KEYS,
  type RecipeLineKey,
  checkMapping,
  dollars,
  foldPriceEvents,
  formatDollars,
  priceStatus,
} from "@rooftec/domain";

import { type Action, type Actor, can, HttpError } from "./authorize";
import { type Handler, idParam, oneOf, optionalText, revision, staleOrMissing, text } from "./http";
import { idempotencyKey, replay } from "./properties";
import { requireAcknowledged } from "./warnings";

/**
 * The manual pricebook (T11, A4/B4, Dec. 11, Dec. 13). Owner/Admin enters products and prices by hand: no
 * scraping, and no scheduler is a supplier feed. Prices are append-only events; freshness is computed at read
 * time from the server clock, so nothing relabels a stale price as current, and a missing price is unknown,
 * never $0 (invariant 6). Prices and supplier details are internal costs: an Estimator sees each product's state,
 * never its price, unless granted (cost.read, D8). Supplier prices live only in the database, never in git.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const PRODUCT_COLUMNS = `id, recipe_line, sku, name, package_unit, coverage::text as coverage, coverage_source, active, revision`;

export interface EventRow {
  id: string;
  seq: string;
  kind: "observed" | "marked_stale" | "marked_unavailable" | "restored_default" | "refresh_attempt";
  cents: string | null;
  source: string | null;
  observedAt: string | null;
  observedAtMs: string | null;
  storeLabel: string | null;
  storeRef: string | null;
  reason: string | null;
  outcome: "failed" | "no_permitted_source" | null;
  /** The file an imported price came from (A43); null for a typed one. */
  importFile: string | null;
  enteredAt: string;
  enteredAtMs: string;
}

export interface LoadedProduct {
  id: string;
  recipeLine: RecipeLineKey;
  sku: string | null;
  name: string;
  packageUnit: PackageUnit;
  coverage: string | null;
  coverageSource: string | null;
  active: boolean;
  revision: number;
  /** Migration 312: a SAMPLE product (made up, for sample jobs only). */
  sample: boolean;
  events: EventRow[];
}

/** numeric(12,4) text without trailing zeros: "1000.0000" → "1000", "32.8000" → "32.8". */
const trimDecimal = (v: string | null): string | null => (v === null ? null : v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v);

/**
 * One query: the products (active only, all, or one) with every price event, in seq order. `sample` is required (sample 2c): false reads the real
 * price book only, true the SAMPLE one only, "any" both (a lookup by id inside the price-book routes). A real job's pricing passes false, a sample
 * job's true (server/draft-quote.ts loadPricingInputs is the one pricing reader), so a sample row never reaches a real quote.
 */
export async function loadProducts(c: pg.PoolClient, options: { activeOnly: boolean; sample: boolean | "any"; id?: string }): Promise<LoadedProduct[]> {
  const ms = (col: string) => `floor(extract(epoch from ${col}) * 1000)::bigint::text`;
  const { rows } = await c.query<Omit<LoadedProduct, "events"> & { events: EventRow[]; recipe_line: RecipeLineKey; package_unit: PackageUnit; coverage_source: string | null }>(
    `select p.id, p.recipe_line, p.sku, p.name, p.package_unit, p.coverage::text as coverage, p.coverage_source, p.active, p.revision, p.sample,
            coalesce((select json_agg(json_build_object('id', e.id, 'seq', e.seq::text, 'kind', e.kind, 'cents', e.price_cents::text,
                        'source', e.source, 'observedAt', e.observed_at, 'observedAtMs', ${ms("e.observed_at")}, 'storeLabel', e.store_label,
                        'storeRef', e.store_ref, 'reason', e.reason, 'outcome', e.outcome,
                        'importFile', (select i.file_name from price_import i where i.company_id = e.company_id and i.id = e.price_import_id), 'enteredAt', e.entered_at,
                        'enteredAtMs', ${ms("e.entered_at")}) order by e.seq)
                      from price_event e where e.company_id = p.company_id and e.product_id = p.id), '[]') as events
       from product p
      where ($1::uuid is null or p.id = $1) ${options.activeOnly ? "and p.active" : ""} ${options.sample === "any" ? "" : "and p.sample = $2"}
      order by p.recipe_line, p.active desc, p.created_at, p.id`,
    options.sample === "any" ? [options.id ?? null] : [options.id ?? null, options.sample],
  );
  return rows.map((r) => ({
    id: r.id,
    recipeLine: r.recipe_line,
    sku: r.sku,
    name: r.name,
    packageUnit: r.package_unit,
    coverage: trimDecimal(r.coverage),
    coverageSource: r.coverage_source,
    active: r.active,
    revision: r.revision,
    sample: r.sample,
    events: r.events,
  }));
}

/**
 * Plan 1.4c rule 3: you change only a price your role can see. A product or a price is written by a member who holds pricebook.manage
 * and sees supplier prices (cost.read: the Owner or an Admin, or Sales or a Project manager with "Sees internal costs"). The database's
 * price_event_guard is the floor behind it (migration 037).
 */
export function mayWriteProducts(actor: Actor): boolean {
  // The same people as the database's price_event_guard and product_role_guard, whatever a stored row adds (a General contractor with a stored Margin read still sees no supplier price here).
  return actor.role === "owner_admin" || ((actor.role === "estimator" || actor.role === "project_manager") && actor.internalCostGrant && can(actor, "cost.read"));
}
function requireSeesPrices(actor: Actor): void {
  if (!mayWriteProducts(actor)) throw new HttpError(403, "forbidden", "Your role does not see supplier prices, so it does not change them.");
}

/**
 * Who changes a supplier price or a hand flag (A43, plan 1.4c rule 3 and the table under it): the Owner or an Admin, the General contractor, and Sales or a
 * Project manager who hold "Sees internal costs". It is wider than requireSeesPrices on purpose: the General contractor changes a supplier price but not a
 * product (the database's product_role_guard and price_event_guard say the same).
 */
export function mayWritePrices(actor: Actor): boolean {
  return actor.role === "owner_admin" || actor.role === "general_contractor" || ((actor.role === "estimator" || actor.role === "project_manager") && actor.internalCostGrant && can(actor, "cost.read"));
}
/**
 * What this person may do on the Pricebook, answered with the write routes' own checks (A43b, decision 1): the screen never branches on a role for a write.
 * Verbs, never money words. `setPrice`, `restore` and `flag` are the price routes (pricebook.price + mayWritePrices); `edit` and `add` the product routes
 * (pricebook.manage + the Owner/Admin or a granted Sales or Project manager); `import` the price file (the price routes' check); `standing` the standing price
 * (Owner/Admin, company.configure).
 */
export function pricebookMay(actor: Actor) {
  const price = can(actor, "pricebook.price") && mayWritePrices(actor);
  const product = can(actor, "pricebook.manage") && mayWriteProducts(actor);
  // `suppliers` is POST and PATCH /suppliers (route "material.manage") AND the Pricebook's own right (pricebook.manage): the General contractor holds the first but not the second,
  // because docs/spec/permissions.md holds his full Suppliers tab back until A43b (an open item for Carson), so his tab lists and does not add or edit.
  // Project Materials still lets him add a supplier (P-75); this is only the Pricebook's tab. `suppliersRead` is GET /suppliers (route "purchase.read"). Both use the same `can` the route gate answers by.
  return {
    setPrice: price,
    restore: price,
    flag: price,
    edit: product,
    add: product,
    import: price,
    standing: can(actor, "company.configure") && actor.role === "owner_admin",
    suppliers: can(actor, "material.manage") && can(actor, "pricebook.manage"),
    suppliersRead: can(actor, "purchase.read"),
  };
}
export function requireWritesPrices(actor: Actor): void {
  if (!mayWritePrices(actor)) throw new HttpError(403, "forbidden", "Your role does not see supplier prices, so it does not change them.");
}

/**
 * Who sees supplier prices on the pricebook's answers (plan 1.4c rule 3: you change only a price you can see; plan 1.4c part 5: the preview shows the old and the new value):
 * whoever holds cost.read, and the General contractor by his narrow right pricebook.price. It is not cost.read for him: that right carries margin, overhead and job costs.
 * The database's can_read_supplier_prices says the same (migration 055).
 */
export const seesSupplierPrices = (actor: Actor): boolean => can(actor, "cost.read") || (actor.role === "general_contractor" && can(actor, "pricebook.price"));

/** What "Restore the default" writes on a supplier price: it has no signed default, so the price reads unknown and the history stays. */
export const RESTORED_REASON = "Restored to the default: no price on file";

/** The engine's price events from the stored rows (exact milliseconds and cents), each with its row id (T12 pins it). */
export function priceEvents(rows: readonly EventRow[]): (PriceEvent & { readonly id: string })[] {
  return rows.map((e): PriceEvent & { readonly id: string } => {
    const seq = BigInt(e.seq);
    const id = e.id;
    if (e.kind === "observed") {
      return { id, seq, kind: "observed", cents: BigInt(e.cents!), source: e.source!, observedAtMs: BigInt(e.observedAtMs!), storeRef: e.storeRef };
    }
    if (e.kind === "refresh_attempt") return { id, seq, kind: "refresh_attempt", outcome: e.outcome!, enteredAtMs: BigInt(e.enteredAtMs) };
    return { id, seq, kind: e.kind, reason: e.reason!, enteredAtMs: BigInt(e.enteredAtMs) };
  });
}

export function conversionOf(p: LoadedProduct): ProductConversion {
  return { productId: p.id, sku: p.sku, name: p.name, packageUnit: p.packageUnit, coverage: p.coverage, coverageSource: p.coverageSource };
}

/** A price state for everyone who may read the pricebook: no price, no flag reason (typed text may hold a price). */
export function statusView(st: PriceStatus | null, costs: boolean) {
  if (st === null) return null;
  if (st.state === "missing") return { state: st.state };
  if (st.state === "unavailable") return costs ? { state: st.state, reason: st.reason } : { state: st.state };
  const age = { state: st.state, ageHours: st.ageHours.toString(), observedAt: new Date(Number(st.observedAtMs)).toISOString() };
  return costs ? { ...age, unitPrice: formatDollars(st.cents), reasons: st.reasons } : age;
}

/** One event for the history. Its seq orders events on the server only: it counts every company's events (review F14). */
function eventView(e: EventRow) {
  return {
    id: e.id,
    kind: e.kind,
    price: e.cents === null ? null : formatDollars(BigInt(e.cents)),
    cents: e.cents,
    source: e.source,
    observedAt: e.observedAt,
    storeLabel: e.storeLabel,
    storeRef: e.storeRef,
    reason: e.reason,
    outcome: e.outcome,
    importFile: e.importFile,
    enteredAt: e.enteredAt,
  };
}

export function productView(p: LoadedProduct, nowMs: bigint, settings: EngineSettings, costs: boolean) {
  const snapshot = foldPriceEvents(priceEvents(p.events));
  const status = priceStatus(snapshot, nowMs, settings.staleAfterHours);
  const last = (kind: (e: EventRow) => boolean) => [...p.events].reverse().find(kind) ?? null;
  const lastGood = snapshot.lastGood === null ? null : last((e) => e.seq === snapshot.lastGood!.seq.toString());
  const lastAttempt = snapshot.lastAttempt === null ? null : last((e) => e.seq === snapshot.lastAttempt!.seq.toString());
  return {
    id: p.id,
    recipeLine: p.recipeLine,
    sku: p.sku,
    skuLabel: p.sku ?? "SKU unset",
    name: p.name,
    packageUnit: p.packageUnit,
    coverage: p.coverage,
    coverageSource: p.coverageSource,
    active: p.active,
    revision: p.revision,
    image: null,
    ...statusView(status, costs)!,
    ...(costs
      ? {
          lastGood:
            lastGood === null
              ? null
              : { cents: lastGood.cents, price: formatDollars(BigInt(lastGood.cents!)), source: lastGood.source, observedAt: lastGood.observedAt, storeLabel: lastGood.storeLabel, storeRef: lastGood.storeRef },
          lastAttempt: lastAttempt === null ? null : { outcome: lastAttempt.outcome, at: lastAttempt.enteredAt },
          flag: snapshot.flag === null ? null : { kind: snapshot.flag.kind, reason: snapshot.flag.reason },
          history: p.events.slice(-10).reverse().map(eventView),
        }
      : {}),
  };
}

/** Coverage per package as text, at most 4 decimals, more than 0 (numeric(12,4)). */
function coverageText(value: unknown): string {
  if (typeof value !== "string" || !/^\d{1,8}(\.\d{1,4})?$/.test(value.trim()) || !/[1-9]/.test(value)) {
    throw new HttpError(400, "invalid", "coverage is basis units per package as text, more than 0, with at most 4 decimals.");
  }
  return trimDecimal(value.trim())!;
}

const SKU = /^[0-9A-Za-z][0-9A-Za-z-]{0,39}$/;

function skuText(value: unknown): string | null {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  if (typeof value !== "string" || !SKU.test(value.trim())) throw new HttpError(400, "invalid", "sku is letters, digits and dashes (up to 40), kept as text.");
  return value.trim();
}

/** The largest price_cents a bigint holds. */
const MAX_CENTS = 9_223_372_036_854_775_807n;

/** A dollars amount as text: at most 2 decimals, more than $0. Never a number, never rounded. */
function priceCents(value: unknown): bigint {
  if (typeof value !== "string") throw new HttpError(400, "invalid", "price is dollars as text, for example \"42.50\".");
  let cents: bigint;
  try {
    cents = dollars(value);
  } catch {
    throw new HttpError(400, "invalid", "price is dollars with at most 2 decimals; it is never rounded.");
  }
  if (cents <= 0n) throw new HttpError(400, "invalid", "A price must be more than $0; mark the product unavailable instead.");
  if (cents > MAX_CENTS) throw new HttpError(400, "invalid", "That price is too large to record.");
  return cents;
}

async function getProduct(c: pg.PoolClient, id: string): Promise<LoadedProduct> {
  const found = (await loadProducts(c, { activeOnly: false, sample: "any", id }))[0];
  if (!found) throw new HttpError(404, "not_found", "Not found.");
  return found;
}

/**
 * Refuses a SKU on another active product with 409. A second active product on a recipe line (Dec. 11) is not refused (gates 2, Carson, 2026-12-16): it is
 * returned, and the route warns 'pricebook.replace_active_product' and, once acknowledged, deactivates it and adds the new one in the same step. A retired
 * product keeps its SKU, so its replacement can be added under the same one (review F18); the product being replaced does not hold its SKU against its replacement.
 */
/** A collision is within one kind: a real product and a SAMPLE one never collide (migration 312). The kind is the product's own, or the request's tag for a new one. */
const SAME_KIND = "sample = coalesce((select s.sample from product s where s.id = $2), coalesce(current_setting('rooftec_sample.add', true), '') = 'on')";

interface ReplacedProduct {
  id: string;
  name: string;
  sku: string | null;
}

async function findCollision(c: pg.PoolClient, sku: string | null, activeOnLine: RecipeLineKey | null, except: string | null): Promise<ReplacedProduct | null> {
  let replaced: ReplacedProduct | null = null;
  if (activeOnLine !== null) {
    const { rows } = await c.query<ReplacedProduct>(`select id, name, sku from product where recipe_line = $1 and active and id is distinct from $2 and ${SAME_KIND} limit 1`, [activeOnLine, except]);
    replaced = rows[0] ?? null;
  }
  if (sku !== null) {
    const { rowCount } = await c.query(`select 1 from product where sku = $1 and active and id is distinct from $2 and id is distinct from $3 and ${SAME_KIND}`, [sku, except, replaced?.id ?? null]);
    if (rowCount) throw new HttpError(409, "duplicate", `SKU ${sku} is already on an active product in the pricebook.`);
  }
  return replaced;
}

/** The warning for the product a new or returning one replaces, acknowledged before it is deactivated (the press is recorded on the replaced product; the price book has no job). */
async function replaceActive(c: pg.PoolClient, replaced: ReplacedProduct, recipeLine: RecipeLineKey, body: unknown): Promise<void> {
  await requireAcknowledged(
    c,
    { table: "product", id: replaced.id, projectId: null },
    [
      {
        key: "pricebook.replace_active_product",
        text: `The ${recipeLine} line already has an active product, ${replaced.name}${replaced.sku ? ` (SKU ${replaced.sku})` : ""}; it is deactivated (its prices stay on file) and this one takes its place.`,
        values: { recipeLine, replacedName: replaced.name, replacedSku: replaced.sku },
      },
    ],
    body,
  );
  await c.query("update product set active = false where id = $1", [replaced.id]);
}

export function registerPricebookRoutes(api: express.Router, route: Route, options: { settings: EngineSettings }): void {
  const { settings } = options;
  const now = () => BigInt(Date.now());

  api.get("/pricebook", route("pricebook.read", async (_req, actor: Actor, c) => {
    const costs = seesSupplierPrices(actor);
    const products = await loadProducts(c, { activeOnly: false, sample: false });
    const nowMs = now();
    const lineMay = pricebookMay(actor);
    const notices = [
      ...(settings.storeRef === null
        ? [{ constant: "MAT-4", text: "Store ID unverified: verify it from a receipt before entering real prices (N18-8)" }]
        : []),
      { constant: "MAT-6", text: "Prices are before mail-in rebates; rebates never lower a quoted cost" },
      ...(settings.staleAfterHours === null ? [{ constant: "MAT-7", text: "Stale threshold not set: price freshness shows as unknown" }] : []),
    ];
    return {
      body: {
        constantsVersion: settings.version,
        showsCosts: costs,
        may: pricebookMay(actor),
        store: { label: settings.storeLabel, ref: settings.storeRef, notices },
        recipe: {
          id: DURATION_RECIPE.id,
          version: DURATION_RECIPE.version,
          validated: DURATION_RECIPE.validated,
          productLine: DURATION_RECIPE.productLine,
          lines: DURATION_RECIPE.lines,
        },
        lines: DURATION_RECIPE.lines.map((line) => ({
          key: line.key,
          label: line.label,
          basis: line.basis,
          packageUnit: line.packageUnit,
          conversion: line.conversion,
          coverageFromConstants: line.conversion === "MAT-2" ? { constant: "MAT-2", sqFtPerBundle: settings.durationSqFtPerBundle } : null,
          products: products.filter((p) => p.recipeLine === line.key).map((p) => ({ ...productView(p, nowMs, settings, costs), may: lineMay })),
        })),
      },
    };
  }));

  // A15 (plan 1.4a, Pricebook row): the General contractor's view of what the company pays: the supplier prices of every product and the
  // labor rates, with no customer rate (PRC-1 to PRC-3), add-on, hidden-condition price, overhead or margin. Whoever holds purchase.read.
  api.get("/pricebook/costs", route("purchase.read", async (_req, _actor, c) => {
    const nowMs = now();
    const products = await loadProducts(c, { activeOnly: false, sample: false });
    return {
      body: {
        constantsVersion: settings.version,
        laborRates: {
          laborPerSquare: RECORDED_RATES.laborPerSquare,
          laborAddOnPerSquare: RECORDED_RATES.laborAddOnPerSquare,
          pitchThreshold: RECORDED_RATES.pitchThreshold,
          firstBandUpper: RECORDED_RATES.firstBandUpper,
        },
        supplierPrices: products.map((p) => productView(p, nowMs, settings, true)),
      },
    };
  }));

  api.post("/pricebook/products", route("pricebook.manage", async (req, actor, c) => {
    requireSeesPrices(actor);
    const b = obj(req.body);
    const key = idempotencyKey(b);
    const recipeLine = oneOf(b, "recipeLine", RECIPE_LINE_KEYS);
    const packageUnit = oneOf(b, "packageUnit", PACKAGE_UNITS);
    const mapping = checkMapping(recipeLine, packageUnit);
    if (!mapping.ok) throw new HttpError(400, "invalid", mapping.reason);
    const coverage = b.coverage === undefined || b.coverage === null ? null : coverageText(b.coverage);
    if (recipeLine === "shingles" && coverage !== null) {
      throw new HttpError(400, "invalid", "Shingle coverage comes from the constants page (MAT-2), not the product.");
    }
    const coverageSource = optionalText(b, "coverageSource", 200) ?? null;
    if (coverage !== null && coverageSource === null) throw new HttpError(400, "invalid", "Name where the coverage comes from (coverageSource).");
    const want = { recipe_line: recipeLine, name: text(b, "name", 200), sku: skuText(b.sku), package_unit: packageUnit, coverage_source: coverageSource };
    const asProduct = async (id: string, status: number) => ({ status, body: productView(await getProduct(c, id), now(), settings, seesSupplierPrices(actor)) });
    // The same key and content returns the product it made; coverage compares as a decimal ("1000.0000" is "1000").
    // Once the product is edited, only its line and unit still say what the key made (review F17).
    const again = async () => {
      if (!key) return null;
      const row = await replay(c, "product", PRODUCT_COLUMNS, key, want, ["recipe_line", "package_unit"]);
      if (row === null) return null;
      if (row.revision === 1 && trimDecimal(row.coverage as string | null) !== coverage) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return row.id as string;
    };
    const first = await again();
    if (first) return asProduct(first, 200);
    let replaced: ReplacedProduct | null = null;
    try {
      replaced = await findCollision(c, want.sku, recipeLine, null);
    } catch (error) {
      // A concurrent request with this key may have made the product between the two reads (review F30).
      const raced = await again();
      if (raced) return asProduct(raced, 200);
      throw error;
    }
    if (replaced) {
      // A concurrent request with this key may have made the product (it is the active one on the line): that is the same request, not a replacement.
      const raced = await again();
      if (raced) return asProduct(raced, 200);
      await replaceActive(c, replaced, recipeLine, req.body);
    }
    const { rows } = await c.query<{ id: string }>(
      `insert into product (company_id, recipe_line, name, sku, package_unit, coverage, coverage_source, idempotency_key)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) on conflict do nothing returning id`,
      [recipeLine, want.name, want.sku, packageUnit, coverage, coverageSource, key ?? null],
    );
    if (rows[0]) return asProduct(rows[0].id, 201);
    // A concurrent request won: the same key, or the same SKU or line.
    const raced = await again();
    if (raced) return asProduct(raced, 200);
    throw new HttpError(409, "duplicate", "That SKU or recipe line was just taken by another request.");
  }));

  // Name, coverage source and active may change; the recipe line and package unit never do. Once a price has been
  // observed, a recorded SKU or coverage stays too (an unset one may be filled in): the price was taken for that
  // package. Otherwise deactivate the product and add a new one, so a price never moves to another line or
  // package (review F4). The database's product_guard holds the same rules.
  api.patch("/pricebook/products/:id", route("pricebook.manage", async (req, actor, c) => {
    requireSeesPrices(actor);
    const id = idParam(req);
    const b = obj(req.body);
    if (b.recipeLine !== undefined || b.packageUnit !== undefined) {
      throw new HttpError(400, "invalid", "The recipe line and package unit never change: deactivate this product and add a new one.");
    }
    const rev = revision(b);
    const current = await getProduct(c, id);
    const sets: Array<[string, unknown]> = [];
    if (b.name !== undefined) sets.push(["name", text(b, "name", 200)]);
    const sku = "sku" in b ? skuText(b.sku) : current.sku;
    if ("sku" in b) sets.push(["sku", sku]);
    let coverage = current.coverage;
    if ("coverage" in b) {
      coverage = b.coverage === null ? null : coverageText(b.coverage);
      if (current.recipeLine === "shingles" && coverage !== null) {
        throw new HttpError(400, "invalid", "Shingle coverage comes from the constants page (MAT-2), not the product.");
      }
      sets.push(["coverage", coverage]);
    }
    let coverageSource = current.coverageSource;
    if ("coverageSource" in b) {
      coverageSource = optionalText(b, "coverageSource", 200) ?? null;
      sets.push(["coverage_source", coverageSource]);
    }
    let active = current.active;
    if (b.active !== undefined) {
      if (typeof b.active !== "boolean") throw new HttpError(400, "invalid", "active must be true or false.");
      active = b.active;
      sets.push(["active", active]);
    }
    if (!sets.length) throw new HttpError(400, "invalid", "Nothing to change.");
    if (coverage !== null && coverageSource === null) throw new HttpError(400, "invalid", "Name where the coverage comes from (coverageSource).");
    const changes = (before: string | null, after: string | null) => before !== null && after !== before;
    if ((changes(current.sku, sku) || changes(current.coverage, coverage)) && current.events.some((e) => e.kind === "observed")) {
      throw new HttpError(
        400,
        "invalid",
        "This product's prices were taken for its SKU and coverage, so they stay as they are: deactivate it and add a new product instead (its prices stay on file).",
      );
    }
    // A SKU names one active product: checked when it changes, and when a retired product comes back (review F18).
    const replaced = await findCollision(c, active && (sku !== current.sku || !current.active) ? sku : null, active && !current.active ? current.recipeLine : null, id);
    if (replaced) await replaceActive(c, replaced, current.recipeLine, req.body);
    const { rows } = await c.query<{ id: string }>(
      `update product set ${sets.map(([col], i) => `${col} = $${i + 1}`).join(", ")}
        where id = $${sets.length + 1} and revision = $${sets.length + 2} returning id`,
      [...sets.map(([, v]) => v), id, rev],
    );
    return rows[0] ? { body: productView(await getProduct(c, id), now(), settings, seesSupplierPrices(actor)) } : staleOrMissing(c, "product", id);
  }));

  // "Re-enter price now" (A4): a new observed price at the configured store. Earlier prices keep their times.
  api.post("/pricebook/products/:id/prices", route("pricebook.price", async (req, actor, c) => {
    requireWritesPrices(actor);
    const id = idParam(req);
    const b = obj(req.body);
    const key = idempotencyKey(b);
    const cents = priceCents(b.price);
    const source = text(b, "source", 200);
    let observedAt: string | null = null;
    if (b.observedAt !== undefined && b.observedAt !== null) {
      const at = typeof b.observedAt === "string" ? new Date(b.observedAt) : null;
      // Years 1 to 9999 only: the database refuses a year before 1 (review F12).
      if (at === null || Number.isNaN(at.getTime()) || at.getUTCFullYear() < 1 || at.getUTCFullYear() > 9999) {
        throw new HttpError(400, "invalid", "observedAt must be a date and time.");
      }
      if (at.getTime() > Date.now()) throw new HttpError(400, "invalid", "observedAt cannot be in the future.");
      observedAt = at.toISOString();
    }
    await getProduct(c, id);
    return appendEvent(c, actor, id, key, { kind: "observed", cents, source, observedAt });
  }));

  // A hand flag: stale or unavailable, with a reason. It holds until a price observed after it (an older
  // observation entered later joins the history and clears nothing).
  api.post("/pricebook/products/:id/flags", route("pricebook.price", async (req, actor, c) => {
    requireWritesPrices(actor);
    const id = idParam(req);
    const b = obj(req.body);
    const key = idempotencyKey(b);
    const kind = oneOf(b, "kind", ["stale", "unavailable"] as const);
    const reason = text(b, "reason", 500);
    await getProduct(c, id);
    return appendEvent(c, actor, id, key, { kind: kind === "stale" ? "marked_stale" : "marked_unavailable", reason });
  }));

  // "Restore the default" on a supplier price (A43, plan 1.4c part 2): a supplier price has no signed default, so the price is taken off and reads unknown (never
  // $0 and never the last value); every earlier event stays in the history, and a price observed afterwards brings it back. A rate with a signed default is restored by POST /rates/:id/restore.
  api.post("/pricebook/products/:id/restore", route("pricebook.price", async (req, actor, c) => {
    requireWritesPrices(actor);
    const id = idParam(req);
    const key = idempotencyKey(obj(req.body));
    const product = await getProduct(c, id);
    const snapshot = foldPriceEvents(priceEvents(product.events));
    // A retry with a key already used answers as the first call did (appendEvent replays it, or refuses a different request); "no price" is only for a new key.
    const seen = key ? (await c.query("select 1 from price_event where idempotency_key = $1", [key])).rowCount : 0;
    if (!seen && snapshot.lastGood === null) {
      throw new HttpError(409, "no_price", "This product has no price to restore: it already reads unknown.");
    }
    return appendEvent(c, actor, id, key, { kind: "restored_default", reason: RESTORED_REASON });
  }));

  // Standing prices (A43, N18-9 still open): a record of a price the company stands behind that is not a product or a rate. Nothing prices from it. Owner/Admin only, here and in the database.
  const requireOwner = (actor: Actor) => {
    if (actor.role !== "owner_admin") throw new HttpError(403, "forbidden", "Only the Owner or an Admin sees or enters a standing price.");
  };
  const standingView = (r: { id: string; label: string; amount_cents: string | null; note: string | null; created_at: string }) => ({
    id: r.id,
    label: r.label,
    state: r.amount_cents === null ? "unknown" : "set",
    price: r.amount_cents === null ? null : formatDollars(BigInt(r.amount_cents)),
    note: r.note,
    enteredAt: r.created_at,
  });
  api.get("/pricebook/standing-prices", route("company.configure", async (_req, actor, c) => {
    requireOwner(actor);
    const { rows } = await c.query<{ id: string; label: string; amount_cents: string | null; note: string | null; created_at: string }>(
      "select id, label, amount_cents::text as amount_cents, note, created_at from standing_price_visible order by seq",
    );
    const heads = new Map<string, (typeof rows)[number]>();
    for (const r of rows) heads.set(r.label.toLowerCase(), r);
    return { body: { standingPrices: [...heads.values()].map(standingView), history: rows.map(standingView) } };
  }));
  api.post("/pricebook/standing-prices", route("company.configure", async (req, actor, c) => {
    requireOwner(actor);
    const b = obj(req.body);
    const label = text(b, "label", 120);
    const cents = b.price === undefined || b.price === null ? null : priceCents(b.price); // no price entered stays unknown, never $0
    const note = optionalText(b, "note", 500) ?? null;
    // The runtime role may not read the table itself (migration 055), so no "returning": the new row is read back through the Owner/Admin view.
    const id = randomUUID();
    await c.query("insert into standing_price (id, company_id, label, amount_cents, note) values ($1, app_company_id(), $2, $3, $4)", [id, label, cents === null ? null : cents.toString(), note]);
    const { rows } = await c.query<{ id: string; label: string; amount_cents: string | null; note: string | null; created_at: string }>(
      "select id, label, amount_cents::text as amount_cents, note, created_at from standing_price_visible where id = $1",
      [id],
    );
    return { status: 201, body: standingView(rows[0]!) };
  }));

  async function appendEvent(
    c: pg.PoolClient,
    actor: Actor,
    productId: string,
    key: string | undefined,
    e: { kind: "observed"; cents: bigint; source: string; observedAt: string | null } | { kind: "marked_stale" | "marked_unavailable" | "restored_default"; reason: string },
  ) {
    const want = {
      product_id: productId,
      kind: e.kind,
      price_cents: e.kind === "observed" ? e.cents.toString() : null,
      source: e.kind === "observed" ? e.source : null,
      reason: e.kind === "observed" ? null : e.reason,
    };
    const respond = async (status: number) => {
      const product = await getProduct(c, productId);
      const costs = seesSupplierPrices(actor);
      const view = productView(product, now(), settings, costs);
      // The price and flag reasons only with cost.read, as in the product view (review F15).
      return { status, body: { product: view, status: statusView(priceStatus(foldPriceEvents(priceEvents(product.events)), now(), settings.staleAfterHours), costs) } };
    };
    const replayEvent = async (): Promise<boolean> => {
      if (!key) return false;
      const { rows } = await c.query<Record<string, unknown>>(
        "select product_id, kind, price_cents::text as price_cents, source, reason, observed_at from price_event where idempotency_key = $1",
        [key],
      );
      const row = rows[0];
      if (!row) return false;
      const sameObserved = e.kind !== "observed" || e.observedAt === null || new Date(row.observed_at as Date).toISOString() === e.observedAt;
      if (Object.entries(want).every(([col, v]) => same(row[col], v)) && sameObserved) return true;
      throw new HttpError(409, "key_reused", "This key was already used for a different request.");
    };
    if (await replayEvent()) return respond(200);
    // A SAMPLE product's prices are stamped with the SAMPLE store, never Carson's real one (MAT-3, MAT-4).
    const sampleProduct = (await getProduct(c, productId)).sample;
    const { rows } = await c.query<{ id: string }>(
      `insert into price_event (company_id, product_id, kind, price_cents, source, observed_at, store_label, store_ref, reason, idempotency_key, entered_by)
       values (app_company_id(), $1, $2, $3, $4, case when $2::price_event_kind = 'observed' then coalesce($5::timestamptz, now()) end,
               case when $2::price_event_kind = 'observed' then $6 end, case when $2::price_event_kind = 'observed' then $7 end, $8, $9, $10)
       on conflict do nothing returning id`,
      [productId, e.kind, want.price_cents, want.source, e.kind === "observed" ? e.observedAt : null, sampleProduct ? SAMPLE_STORE_LABEL : settings.storeLabel, sampleProduct ? SAMPLE_STORE_REF : settings.storeRef, want.reason, key ?? null, actor.userId],
    );
    if (rows[0]) return respond(201);
    if (await replayEvent()) return respond(200);
    throw new HttpError(409, "duplicate", "That price event already exists.");
  }
}

const same = (a: unknown, b: unknown): boolean => (a === null || a === undefined ? b === null || b === undefined : String(a) === String(b));
