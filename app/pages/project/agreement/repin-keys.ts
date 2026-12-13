// The re-pin of Project-Agreement.dc.html that A33c2 made (A34's precedent, app/pages/project/payments/repin-keys.ts): three holes where the design wrote a sentence about its own sample, so the live page never
// draws it. `pgDlgJob` is the job number after the "·" in the four sheet titles (PG-50, PG-53, PG-54, PG-55; the design wrote the sample job's number); `pgStaleLine` is the stale-edit banner's sentence in
// the page's own sheets (the design named a person and a time; empty live, the banner `kitStale` is never drawn); `pgRulesLabel` is the rail's rules-pack button, which the design wrote as a fixed version.
// The design's logic still returns the old text for each, so the sample render is unchanged. Nothing else of the design changed.
import type { Bag } from "../../../ui/runtime";
import { tp } from "./words";

/** The holes' live values. `version` is the rules pack the app holds (the agreement page's `rulesPack.version`); with none read the button says so and names no version. */
export function repinKeys(jobNumber = "", version: string | null = null): Bag {
  return { pgStaleLine: "", pgDlgJob: jobNumber, pgRulesLabel: version ? tp("Rules pack version {1}", version) : "" };
}
