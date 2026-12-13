// The re-pin of Project-Payments.dc.html that A34c made: one key per document row around the two buttons "Send by email" and "Send by text" (the design's
// logic returns true, so the sample render is unchanged). A34d split it into `sendE` and `sendT`, one per channel: a row sets each true only where the server offered that channel. A34c held both controls until the money-paper link kind exists (A34a, A38) and the follow-up that un-holds them (A34d). The second change: the nine stale-edit banners in the page's sheets read the hole `pgStaleLine` (the design's logic returns the old sentence), so no named person or time rides in the page. A34d added three keys (pixels unchanged): `pgCom.profit` and `pgCom.why` (the Owner card's profit-unknown line and Approve's reason, true and the sentence in the design), `d.sendE` and `d.sendT` (above), and `pgFx.why` (the reverse sheet's "Reason" input). A34d2 added `pgHo.on` (true in the design): the "Hand over in person…" button, which the live page hides on a cancelled agreement. Nothing else of the design changed.
import type { Bag } from "../../../ui/runtime";
import { t } from "./words";

/** The page-level holes the re-pins added: `pgStaleLine`, the design's stale-edit banner sentence (empty live: the banner `kitStale` is never drawn), and the three sentences that named Carson in the design (`pgHandNote`, `pgHoNote`, `pgWdPropRule`), here naming the Owner or an Admin. */
export function repinKeys(): Bag {
  return {
    pgStaleLine: "",
    pgHandNote: t("Each hand-over starts as a draft the Owner or an Admin approves, then is marked handed. Reminders never go out by themselves."),
    pgHoNote: t("It is saved as a draft. The Owner or an Admin approves it, then marks it handed once it is in the customer’s hands."),
    pgWdPropRule: t("A proposed day does not move the lien deadline until the Owner or an Admin accepts it."),
  };
}

/** The row key every document row sets false live. */
export const DOC_SEND_KEYS = ["sendE", "sendT"] as const;
