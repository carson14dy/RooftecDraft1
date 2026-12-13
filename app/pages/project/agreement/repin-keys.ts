// The re-pin of Project-Agreement.dc.html that A33c2 made (A34's precedent, app/pages/project/payments/repin-keys.ts): three holes where the design wrote a sentence about its own sample, so the live page never
// draws it. `pgDlgJob` is the job number after the "·" in the four sheet titles (PG-50, PG-53, PG-54, PG-55; the design wrote the sample job's number); `pgStaleLine` is the stale-edit banner's sentence in
// the page's own sheets (the design named a person and a time; empty live, the banner `kitStale` is never drawn); `pgRulesLabel` is the rail's rules-pack button, which the design wrote as a fixed version.
// Five more holes close the sample text the production build must not hold (tests/unit/client-bundle.test.ts): the two links that named the design's jobs (`pgMatHref`, `pgQuoteHref`; never drawn here, empty), the
// delivery log's sentence about the sample customer (`pgSamLine`, empty; `pgExecLine`, empty: the design's first-pass execution sentence naming its sample person, inside the region that stays off; its card is A33d's) and the Owner override's title (`pgOvrJob`, the live job number; A33d draws that sheet).
// `pgFileNote` is the signed-file label's parenthesis in PG-51 (the design said the file was not needed for paper signed in person; the server requires it, so the live text says so).
// A33d1 re-pinned six more places, each a live bag key the design's logic answers with its old value (the sample render is unchanged): `pgXOrderOff` and `pgXOrderGo` (the data-driven hold card's Order materials
// button, drawn permanently disabled in the design), `pgXOvrOff`, `pgXOvrGo` and `pgXOvrX` (its Owner override button, likewise), and `pgOvrRec` (PG-56's three "On record" lines, which named the design's sample people and
// dates). They are filled by ./executed.ts, not here, because they carry the card's state and not a sentence about the sample job.
// The design's logic still returns the old text for each, so the sample render is unchanged. Nothing else of the design changed.
import type { Bag } from "../../../ui/runtime";
import { t, tp } from "./words";

/** The holes' live values. `version` is the rules pack the app holds (the agreement page's `rulesPack.version`); with none read the button says so and names no version. */
export function repinKeys(jobNumber = "", version: string | null = null): Bag {
  return { pgStaleLine: "", pgDlgJob: jobNumber, pgOvrJob: jobNumber, pgExecLine: "", pgFileNote: t("(required, also for paper signed in person)"), pgMatHref: "", pgQuoteHref: "", pgSamLine: "", pgRulesLabel: version ? tp("Rules pack version {1}", version) : "" };
}
