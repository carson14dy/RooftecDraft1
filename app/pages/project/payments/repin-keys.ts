// The re-pin of Project-Payments.dc.html that A34c made: one key per document row, `send`, around the two buttons "Send by email" and "Send by text" (the design's
// logic returns true, so the sample render is unchanged). It is a row key, not a page key, so the page-level quiet bag needs no new entry. The live rows set it false:
// the two controls are held until the money-paper link kind exists (A34a, A38) and the follow-up that un-holds them (A34d). The second change: the nine stale-edit banners in the page's sheets read the hole `pgStaleLine` (the design's logic returns the old sentence), so no named person or time rides in the page. Nothing else of the design changed.
import type { Bag } from "../../../ui/runtime";

/** The page-level hole the re-pin added: `pgStaleLine`, the design's stale-edit banner sentence. It is empty live: the banner (`kitStale`) is never drawn. */
export function repinKeys(): Bag {
  return { pgStaleLine: "" };
}

/** The row key every document row sets false live. */
export const DOC_SEND_KEY = "send";
