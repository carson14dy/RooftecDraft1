import { createHash } from "node:crypto";

import express from "express";
import type pg from "pg";

import {
  type EngineSettings,
  type PriceImportPreview,
  type PriceImportRowIssue,
  type RecipeLineKey,
  RECIPE_LINE_KEYS,
  STORE_WEB_LISTING_SOURCE,
  foldPriceEvents,
  formatDollars,
  parsePriceImport,
} from "@rooftec/domain";

import { type Action, type Actor, can, HttpError } from "./authorize";
import type { Handler } from "./http";
import { loadProducts, mayWritePrices, priceEvents, seesSupplierPrices } from "./pricebook";
import { customText, checkReads, entryOf, maySee, signedOf, storedValues } from "./settings";

/**
 * The price import (A43; plan 1.4c parts 5 and 11). A person uploads a CSV of supplier prices and labor rates; the app shows a preview and saves
 * nothing; a second call with the same file and its fingerprint saves it, in one transaction, as supplier price events and custom labor rates that
 * carry the import's row (file name, fingerprint, who, when, row counts). The same file twice changes nothing. The parser (packages/domain/src/price-import.ts)
 * is pure: the route adds only what needs the database (which product or rate a row names, whether it is already on file).
 *
 *   POST /api/pricebook/import/preview   the file as text/csv; x-rooftec-file-name optional; answers the preview, saves nothing
 *   POST /api/pricebook/import/confirm   the same file; x-rooftec-file-name and x-rooftec-fingerprint (the SHA-256 the preview gave) required
 *
 * A line is saved only if the person's role sees and changes it: every recipe line (a supplier price), LAB-1 and LAB-3 (labor rates). A customer rate
 * (PRC-1, PRC-2), LAB-2, LAB-4, LAB-5 (until the engine takes a custom LAB-5) and every coverage are refused for every role, so an import never widens a permission or moves the pitch step,
 * the pitch bound or a coverage. A private column is listed as "private column, not imported" and nothing in it is stored or echoed.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/**
 * The labor lines a file may carry. LAB-5 is refused until the engine takes a custom LAB-5 (open item): resolvePrice throws for it (packages/domain/src/settings.ts:242,
 * LAB-5 is not in CUSTOM_PRICE_IDS), so a stored custom LAB-5 row would break every draft and quote of the company. 053 and 055 already allow the row.
 */
const IMPORT_RATES: readonly string[] = ["LAB-1", "LAB-3"];
const MAX_BYTES = 1_000_000;

type Target = { kind: "product"; id: string; name: string } | { kind: "rate"; id: string; name: string };

interface Planned {
  readonly rowNumber: number;
  readonly line: string;
  readonly supplier: string;
  readonly product: string;
  readonly unit: string;
  readonly priceBasis: string;
  readonly sourceProductId: string;
  readonly observedOn: string | null;
  readonly formulaTextCells: readonly string[];
  readonly cents: bigint | null;
  readonly target: Target;
  /** add: saved on confirm. unchanged: the same price on the same day is already on file. unknown_price: the price cell was empty; nothing is written. */
  readonly action: "add" | "unchanged" | "unknown_price";
  readonly current: string | null;
  /** For a rate: the value in use before this import. */
  readonly before: string | null;
}

interface Plan {
  readonly parsed: PriceImportPreview;
  readonly items: readonly Planned[];
  readonly skipped: readonly PriceImportRowIssue[];
}

const importableLines = (actor: Actor): string[] => [...RECIPE_LINE_KEYS, ...IMPORT_RATES.filter((id) => maySee(actor, id))];

/** Reads the file and matches each row to a product or a rate. The same text and the same stored prices always give the same plan. */
async function planImport(c: pg.PoolClient, actor: Actor, text: string): Promise<Plan> {
  const parsed = parsePriceImport(text, { allowedLines: importableLines(actor) });
  if (parsed.fileError !== null) return { parsed, items: [], skipped: [] };
  const today = (await c.query<{ d: string }>("select (now() at time zone 'UTC')::date::text as d")).rows[0]!.d;
  const products = await loadProducts(c, { activeOnly: true, sample: false });
  const stored = await storedValues(c);
  let custom = { ...stored.custom };
  const skipped: PriceImportRowIssue[] = [...parsed.skipped];
  const items: Planned[] = [];
  const claimed = new Map<string, number>();

  for (const r of parsed.rows) {
    const skip = (reason: string): void => void skipped.push({ rowNumber: r.rowNumber, reason });
    if (r.observedOn !== null && r.observedOn > today) {
      skip("the day observed is in the future");
      continue;
    }
    if (r.supplier.length > 120) {
      skip("the supplier name is longer than 120 characters");
      continue;
    }
    const cents = r.price.known ? r.price.value : null;
    const base = {
      rowNumber: r.rowNumber,
      line: r.line,
      supplier: r.supplier,
      product: r.product,
      unit: r.unit,
      priceBasis: r.priceBasis,
      sourceProductId: r.sourceProductId,
      observedOn: r.observedOn,
      formulaTextCells: r.formulaTextCells as readonly string[],
      cents,
    };

    if (IMPORT_RATES.includes(r.line)) {
      const entry = entryOf(r.line);
      const signed = signedOf(entry);
      const signedText = signed === null || signed === undefined ? null : typeof signed === "string" ? signed : JSON.stringify(signed);
      const inUse = custom[r.line] ?? signedText;
      const target: Target = { kind: "rate", id: r.line, name: entry.name };
      const first = claimed.get(target.id);
      if (first !== undefined) {
        skip(`row ${first} already sets this rate`);
        continue;
      }
      claimed.set(target.id, r.rowNumber);
      if (cents === null) {
        items.push({ ...base, target, action: "unknown_price", current: inUse, before: inUse });
        continue;
      }
      const after = formatDollars(cents);
      try {
        customText(r.line, after);
        if (after === inUse) {
          items.push({ ...base, target, action: "unchanged", current: inUse, before: inUse });
          continue;
        }
        const next = { ...custom, [r.line]: after };
        checkReads(stored.typed, next, false);
        custom = next;
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        skip("this rate does not take that value");
        continue;
      }
      items.push({ ...base, target, action: "add", current: inUse, before: inUse });
      continue;
    }

    const product = products.find((p) => p.recipeLine === (r.line.toLowerCase() as RecipeLineKey));
    if (!product) {
      skip("no active product on this line in the pricebook");
      continue;
    }
    // Coverage is read for matching only: a bundle with a different coverage is a separate product, never a change to this one's.
    if (r.coverage !== "" && product.coverage !== null && !(Number.isFinite(Number(r.coverage)) && Number(r.coverage) === Number(product.coverage))) {
      skip("the coverage differs from the product on this line; a different coverage is a separate product");
      continue;
    }
    const target: Target = { kind: "product", id: product.id, name: product.name };
    const first = claimed.get(target.id);
    if (first !== undefined) {
      skip(`row ${first} already sets this product's price`);
      continue;
    }
    claimed.set(target.id, r.rowNumber);
    const last = foldPriceEvents(priceEvents(product.events)).lastGood;
    const inUse = last === null ? null : formatDollars(last.cents);
    if (cents === null) {
      items.push({ ...base, target, action: "unknown_price", current: inUse, before: null });
      continue;
    }
    // A price taken back to the default (restore) is gone: only events entered after the latest restore can make this row "unchanged".
    const afterRestore = product.events.slice(product.events.map((e) => e.kind).lastIndexOf("restored_default") + 1);
    const sameDay = afterRestore.some(
      (e) => e.kind === "observed" && e.cents === cents.toString() && e.observedAt !== null && new Date(e.observedAt).toISOString().slice(0, 10) === r.observedOn,
    );
    items.push({ ...base, target, action: sameDay ? "unchanged" : "add", current: inUse, before: null });
  }
  skipped.sort((a, b) => a.rowNumber - b.rowNumber);
  return { parsed, items, skipped };
}

/** The price on file is an amount: a supplier price goes out only to a person who sees supplier prices (the pricebook's showsCosts: cost.read, or the General contractor's pricebook.price), a labor rate to the person who sees that rate (planImport allowed only those lines). */
const rowView = (i: Planned, costs: boolean) => ({
  rowNumber: i.rowNumber,
  line: i.line,
  supplier: i.supplier,
  product: i.product,
  unit: i.unit,
  priceBasis: i.priceBasis,
  price: i.cents === null ? { known: false, reason: "price cell empty" } : { known: true, price: formatDollars(i.cents) },
  observedOn: i.observedOn,
  source: STORE_WEB_LISTING_SOURCE,
  sourceProductId: i.sourceProductId,
  formulaTextCells: i.formulaTextCells,
  target: i.target,
  action: i.action,
  current: i.target.kind === "product" && !costs ? null : i.current,
});

const countsOf = (plan: Plan) => ({
  rowsRead: plan.parsed.rowCount,
  toSave: plan.items.filter((i) => i.action === "add").length,
  unchanged: plan.items.filter((i) => i.action === "unchanged").length,
  unknownPrice: plan.items.filter((i) => i.action === "unknown_price").length,
  refused: plan.parsed.refused.length,
  skipped: plan.skipped.length,
});

const previewView = (plan: Plan, costs: boolean) => ({
  fileError: plan.parsed.fileError,
  counts: countsOf(plan),
  rows: plan.items.map((i) => rowView(i, costs)),
  refused: plan.parsed.refused,
  skipped: plan.skipped,
  privateColumns: plan.parsed.privateColumns,
});

interface ImportRow {
  id: string;
  file_name: string;
  sha256: string;
  rows_read: number;
  rows_saved: number;
  rows_refused: number;
  rows_skipped: number;
  imported_at: string;
}
const importView = (r: ImportRow) => ({
  id: r.id,
  fileName: r.file_name,
  fingerprint: r.sha256,
  rowsRead: r.rows_read,
  rowsSaved: r.rows_saved,
  rowsRefused: r.rows_refused,
  rowsSkipped: r.rows_skipped,
  importedAt: r.imported_at,
});
const IMPORT_COLUMNS = "id, file_name, sha256, rows_read, rows_saved, rows_refused, rows_skipped, imported_at";

export function registerPricebookImportRoutes(api: express.Router, route: Route, options: { settings: EngineSettings }): void {
  const { settings } = options;
  const parse = express.raw({ type: ["text/csv", "text/plain", "application/csv", "application/vnd.ms-excel"], limit: MAX_BYTES });
  const body: express.RequestHandler = (req, res, next) =>
    parse(req, res, (err?: unknown) => next(err ? ((err as { type?: string }).type === "entity.too.large" ? new HttpError(413, "too_large", "A price file is at most 1 MB.") : err) : undefined));

  const fileOf = (req: express.Request, actor: Actor): { bytes: Buffer; sha: string } => {
    // The route's own check, beside authorize(): who may import is who may change a supplier price (the database's price_import_guard says the same).
    if (!mayWritePrices(actor) || !can(actor, "pricebook.price")) throw new HttpError(403, "forbidden", "Your role does not change prices, so it does not import them.");
    const bytes = req.body as unknown;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new HttpError(400, "invalid", "Send the price file as CSV text (Content-Type: text/csv).");
    return { bytes, sha: createHash("sha256").update(bytes).digest("hex") };
  };
  const nameOf = (req: express.Request, required: boolean): string | null => {
    const raw = req.headers["x-rooftec-file-name"];
    // eslint-disable-next-line no-control-regex
    const name = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255) : "";
    if (!name && required) throw new HttpError(400, "invalid", "x-rooftec-file-name names the file, so every saved price can say where it came from.");
    return name || null;
  };
  const earlier = async (c: pg.PoolClient, sha: string): Promise<ImportRow | null> =>
    (await c.query<ImportRow>(`select ${IMPORT_COLUMNS} from price_import where sha256 = $1`, [sha])).rows[0] ?? null;

  api.post("/pricebook/import/preview", body, route("pricebook.price", async (req, actor, c) => {
    const { bytes, sha } = fileOf(req, actor);
    const plan = await planImport(c, actor, bytes.toString("utf8"));
    const done = await earlier(c, sha);
    const view = previewView(plan, seesSupplierPrices(actor));
    if (done === null) return { body: { fileName: nameOf(req, false), fingerprint: sha, alreadyImported: null, confirmChangesNothing: false, ...view } };
    // The same file was imported before, so confirm saves nothing (it answers "already imported" first). The preview says so in one voice: no row reads "add", and nothing is left to save.
    const rows = view.rows.map((r) => (r.action === "add" ? { ...r, action: "already_imported" as const } : r));
    const counts = { ...view.counts, toSave: 0, alreadyImported: view.counts.toSave };
    return { body: { fileName: nameOf(req, false), fingerprint: sha, alreadyImported: importView(done), confirmChangesNothing: true, ...view, rows, counts } };
  }));

  api.post("/pricebook/import/confirm", body, route("pricebook.price", async (req, actor, c) => {
    const { bytes, sha } = fileOf(req, actor);
    const fileName = nameOf(req, true)!;
    if (req.headers["x-rooftec-fingerprint"] !== sha) {
      throw new HttpError(409, "fingerprint_mismatch", "This file is not the one that was previewed: x-rooftec-fingerprint must be the SHA-256 the preview gave.");
    }
    // One import or rate write at a time per company (the same lock as a custom rate), so the file's own checks cannot interleave.
    await c.query("select pg_advisory_xact_lock(hashtextextended('rates:' || app_company_id()::text, 0))");
    const done = await earlier(c, sha);
    if (done) return { body: { changed: false, reason: "This file was already imported; nothing changed.", import: importView(done), saved: [] } };
    const plan = await planImport(c, actor, bytes.toString("utf8"));
    if (plan.parsed.fileError !== null) throw new HttpError(400, "invalid", `This file cannot be read as a price file: ${plan.parsed.fileError}.`);
    const adds = plan.items.filter((i) => i.action === "add");
    if (adds.length === 0) return { body: { changed: false, reason: "Nothing in this file changes a price.", counts: countsOf(plan), saved: [] } };

    const made = await c.query<ImportRow>(
      `insert into price_import (company_id, file_name, sha256, rows_read, rows_saved, rows_refused, rows_skipped, imported_by)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, app_user_id()) on conflict (company_id, sha256) do nothing returning ${IMPORT_COLUMNS}`,
      [fileName, sha, plan.parsed.rowCount, adds.length, plan.parsed.refused.length, plan.skipped.length],
    );
    if (!made.rows[0]) return { body: { changed: false, reason: "This file was just imported by another request; nothing changed.", import: importView((await earlier(c, sha))!), saved: [] } };
    const importId = made.rows[0].id;
    for (const i of adds) {
      if (i.target.kind === "rate") {
        await c.query(
          "insert into custom_rate (company_id, constant_id, value_before, value_after, source, price_import_id) values (app_company_id(), $1, $2, $3, 'imported', $4)",
          [i.target.id, i.before, formatDollars(i.cents!), importId],
        );
      } else {
        // The day observed is midnight UTC of the day in the file; the stale-price check reads it as it reads any price.
        await c.query(
          `insert into price_event (company_id, product_id, kind, price_cents, source, observed_at, store_label, store_ref, entered_by, price_import_id)
           values (app_company_id(), $1, 'observed', $2, $3, ($4::date)::timestamp at time zone 'UTC', $5, $6, app_user_id(), $7)`,
          [
            i.target.id,
            i.cents!.toString(),
            STORE_WEB_LISTING_SOURCE,
            i.observedOn,
            i.supplier || settings.storeLabel,
            i.supplier === "" || i.supplier === settings.storeLabel ? settings.storeRef : null,
            importId,
          ],
        );
      }
    }
    return { status: 201, body: { changed: true, import: importView(made.rows[0]), counts: countsOf(plan), saved: adds.map((i) => rowView(i, seesSupplierPrices(actor))) } };
  }));
}
