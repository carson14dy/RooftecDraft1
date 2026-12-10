// The re-pin of Project-Payments.dc.html that A34c made: one key per document row, `send`, around the two buttons "Send by email" and "Send by text" (the design's
// logic returns true, so the sample render is unchanged). It is a row key, not a page key, so the page-level quiet bag needs no new entry. The live rows set it false:
// the two controls are held until the money-paper link kind exists (A34a, A38) and the follow-up that un-holds them (A34d). Nothing else of the design changed.
import type { Bag } from "../../../ui/runtime";

/** The page-level keys the re-pin added: none (see above). */
export function repinKeys(): Bag {
  return {};
}

/** The row key every document row sets false live. */
export const DOC_SEND_KEY = "send";
