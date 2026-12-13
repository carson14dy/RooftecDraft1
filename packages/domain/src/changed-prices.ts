import { type ChangedPrice, withoutCostAmounts } from "./quote-changes";

// The change-order Approve sheet's list of changed prices (A36b PR 2; P-84; plan 1.4c part 7). Pure: `changedPrices` (quote-changes.ts) finds the
// entries that differ from their default; this decides what one viewer is shown. A changed cost keeps its ID, who and when for a viewer who may not
// see costs, and its default, price and reason are absent (never 0). When no entry differs the list is empty and the sheet says so in one sentence.

/** The sheet's line when no price on the version differs from its default. */
export const EVERY_PRICE_IS_A_DEFAULT = "Every price on this version is a default.";

export interface ChangedPricesSheet {
  /** Only the entries that differ from their default, in the order given. */
  readonly prices: readonly ChangedPrice[];
  /** True when none differs: the sheet reads `sentence`. */
  readonly everyPriceIsADefault: boolean;
  /** The sheet's sentence when every price is a default; null otherwise. */
  readonly sentence: string | null;
}

/**
 * The sheet's list for a viewer. An entry already equal to its default (`default` known and equal to `value`) is dropped, so a caller may pass
 * every price the version used; a cost entry for a viewer without cost visibility keeps id, who and when and loses its amounts.
 */
export function changedPricesSheet(entries: readonly ChangedPrice[], viewerSeesCosts: boolean): ChangedPricesSheet {
  const differs = entries.filter((e) => !(e.default?.known === true && e.value !== undefined && e.default.value === e.value));
  const prices = viewerSeesCosts ? differs : withoutCostAmounts(differs);
  return prices.length === 0
    ? { prices: [], everyPriceIsADefault: true, sentence: EVERY_PRICE_IS_A_DEFAULT }
    : { prices, everyPriceIsADefault: false, sentence: null };
}
