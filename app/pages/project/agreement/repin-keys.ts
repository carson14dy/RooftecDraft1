// The re-pin of Project-Agreement.dc.html that A33c2 made (A34's precedent, app/pages/project/payments/repin-keys.ts): three holes where the design wrote a sentence about its own sample, so the live page never
// draws it. `pgDlgJob` is the job number after the "·" in the four sheet titles (PG-50, PG-53, PG-54, PG-55; the design wrote the sample job's number); `pgStaleLine` is the stale-edit banner's sentence in
// the page's own sheets (the design named a person and a time; empty live, the banner `kitStale` is never drawn); `pgRulesLabel` is the rail's rules-pack button, which the design wrote as a fixed version.
// Five more holes close the sample text the production build must not hold (tests/unit/client-bundle.test.ts): the two links that named the design's jobs (`pgMatHref`, `pgQuoteHref`; never drawn here, empty), the
// delivery log's sentence about the sample customer (`pgSamLine`, empty; `pgExecLine`, empty: the design's first-pass execution sentence naming its sample person, inside the region that stays off; its card is A33d's) and the Owner override's title (`pgOvrJob`, the live job number; A33d draws that sheet).
// `pgFileNote` is the signed-file label's parenthesis in PG-51 (the design said the file was not needed for paper signed in person; the server requires it, so the live text says so).
// A33d1 re-pinned six more places, each a live bag key the design's logic answers with its old value (the sample render is unchanged): `pgXOrderOff` and `pgXOrderGo` (the data-driven hold card's Order materials
// button, drawn permanently disabled in the design), `pgXOvrOff`, `pgXOvrGo` and `pgXOvrX` (its Owner override button, likewise), and `pgOvrRec` (PG-56's three "On record" lines, which named the design's sample people and
// dates). They are filled by ./executed.ts, not here, because they carry the card's state and not a sentence about the sample job.
// A33d3 re-pinned two more sentences the design wrote about its own sample, each answered by the design's logic with its old text (the sample render is unchanged): `pgZoneLine`, the status pill "Times are Central"
// (live: "Times are local time ({zone})", the agreement's zone, else the company's, the wording ./executed.ts gives the executed clock line) and `pgPrepText`, the Prepare card's sentence (live: names the
// quote version the agreement is prepared from; with none approved it keeps the drawn sentence).
// The design's logic still returns the old text for each, so the sample render is unchanged. Nothing else of the design changed.
// owner6 (Carson, 2026-12-15: an unset licence number does not block preparing): `pgPrepText` adds a plain warning for each unset licence number, since the
// contract and the notices print "not set" in its place; the Prepare button stays as the blocking reasons leave it.
import type { Bag } from "../../../ui/runtime";
import { t, tp } from "./words";

/** What a loaded agreement page gives the two sentences: the zone its times print in, and the number of the quote version it would be prepared from (null: none approved). */
export interface RepinPage {
  zone: string;
  quoteNumber: number | null;
  /** The company's licence numbers that are not set (the agreement read's `company.notSet`); absent or empty: no warning. */
  notSet?: readonly string[];
}

/** The plain warnings for unset licence numbers (Carson, 2026-12-15): preparing is not blocked; the papers print "not set" where the number goes. */
export function licenceWarnings(notSet: readonly string[] = []): string[] {
  return [
    ...(notSet.includes("cityLicenseNo") ? [t("Warning: the City contractor license number is not set. The contract and the notices print “not set” where it goes; you can still prepare the agreement.")] : []),
    ...(notSet.includes("exciseLicenseNo") ? [t("Warning: the State excise license number is not set. The contract and the notices print “not set” where it goes; you can still prepare the agreement.")] : []),
  ];
}

/**
 * The Prepare card's text: the sentence alone, or with warnings an array of separate strings, so each is its own text node and the word walk
 * (app/shell/words.ts, one row per text node) gives each its Spanish row; one joined string would match no row.
 */
function prepText(sentence: string, warnings: readonly string[]): string | string[] {
  return warnings.length === 0 ? sentence : [sentence, ...warnings.flatMap((w) => [" ", w])];
}

/** The holes' live values. `version` is the rules pack the app holds (the agreement page's `rulesPack.version`); with none read the button says so and names no version. */
export function repinKeys(jobNumber = "", version: string | null = null, page: RepinPage | null = null): Bag {
  return {
    pgZoneLine: page ? tp("Times are local time ({1})", page.zone) : "",
    pgPrepText: prepText(page && page.quoteNumber !== null
      ? tp("The agreement is prepared from quote version {1}: who signs, the paper of record and the ownership check. Preparing stores the contract and the notice of cancellation.", page.quoteNumber)
      : t("The agreement is prepared from the accepted quote version: who signs, the paper of record and the ownership check. Preparing stores the contract and the notice of cancellation."), licenceWarnings(page?.notSet)),
    pgStaleLine: "", pgDlgJob: jobNumber, pgOvrJob: jobNumber, pgExecLine: "", pgFileNote: t("(required, also for paper signed in person)"), pgMatHref: "", pgQuoteHref: "", pgSamLine: "", pgRulesLabel: version ? tp("Rules pack version {1}", version) : "" };
}
