import type { QuoteSnapshot } from "./quote";
import type { RecipeLineKey } from "./recipe";
import type { EngineSettings } from "./settings";

// Whether a stored quote version no longer matches what a new version would be priced from (advisory only). Pure: the server
// reads the live inputs; this compares them with what the version froze. It never changes, blocks or re-prices a stored
// version (invariant 2): the Quote page only tells the Owner that preparing the next version prices the change.

export type OutOfDateReason = "measurements" | "sections" | "rates" | "products";

/**
 * What a new prepare would read now: each section's and structure's revision and the measurement rows it would pin (a new
 * measurement of a section changes those rows without changing the section's revision), the settings and each active
 * product's revision and price event ids (a new price observation keeps the revision).
 */
export interface LiveQuoteInputs {
  readonly sections: readonly { readonly id: string; readonly revision: number; readonly measurementIds?: readonly string[] }[];
  readonly structures: readonly { readonly id: string; readonly revision: number; readonly measurementIds?: Readonly<Record<string, string | undefined>> | readonly string[] }[];
  readonly settings: EngineSettings;
  readonly products: Partial<Record<RecipeLineKey, { readonly revision: number; readonly events?: readonly { readonly id: string }[] }>>;
}

export interface OutOfDate {
  readonly outOfDate: boolean;
  readonly reasons: readonly OutOfDateReason[];
}

/** Structural equality over plain values, bigints included (settings hold bigints and nulls; unset stays unset). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return false;
  return ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** The ids and revisions of two lists: whether the id sets differ, and whether a shared id has another revision. */
type Part = { readonly id: string; readonly revision: number; readonly measurementIds?: Readonly<Record<string, string | undefined>> | readonly string[] };
const pinned = (x: Part): string => JSON.stringify(Object.values(x.measurementIds ?? {}).filter((v) => v !== undefined).sort());

const eventIds = (events: readonly { readonly id: string }[] | undefined): string => JSON.stringify((events ?? []).map((e) => e.id).sort());

function compareRoof(frozen: readonly Part[], live: readonly Part[]) {
  const now = new Map(live.map((x) => [x.id, x]));
  const idsDiffer = frozen.length !== live.length || frozen.some((f) => !now.has(f.id));
  const revisionDiffers = frozen.some((f) => {
    const l = now.get(f.id);
    return l !== undefined && (l.revision !== f.revision || pinned(l) !== pinned(f));
  });
  return { idsDiffer, revisionDiffers };
}

/**
 * A product or a supplier price moves only a cost-derived price: a direct-rate or typed customer price never reads them, so a price
 * import does not tell the Owner to prepare a new version of one. A snapshot read without its choices is compared in full.
 */
export function quoteOutOfDate(
  snapshot: Pick<QuoteSnapshot, "settings" | "sections" | "structures" | "products"> & { readonly choices?: { readonly pricing: { readonly mode: string } } },
  live: LiveQuoteInputs,
): OutOfDate {
  const reasons: OutOfDateReason[] = [];
  const sec = compareRoof(snapshot.sections, live.sections);
  const str = compareRoof(snapshot.structures, live.structures);
  if (sec.revisionDiffers || str.revisionDiffers) reasons.push("measurements");
  if (sec.idsDiffer || str.idsDiffer) reasons.push("sections");
  if (!same(snapshot.settings, live.settings)) reasons.push("rates");
  const pricedFromProducts = snapshot.choices === undefined || snapshot.choices.pricing.mode === "cost-derived";
  const lines = new Set(pricedFromProducts ? [...Object.keys(snapshot.products), ...Object.keys(live.products)] : []) as Set<RecipeLineKey>;
  for (const line of lines) {
    const a = snapshot.products[line];
    const b = live.products[line];
    // A new price observation on a pinned product leaves its revision alone, so the pinned event ids are compared too.
    if (a === undefined || b === undefined || a.revision !== b.revision || (b.events !== undefined && eventIds(a.events) !== eventIds(b.events))) {
      reasons.push("products");
      break;
    }
  }
  return { outOfDate: reasons.length > 0, reasons };
}
