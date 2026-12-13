// The keys the A36a re-pin of Project-Production.dc.html added: the drawn sample job's own times, dates, names and job number, now holes
// (docs/changes/2026-12-12-a36a-production-repin.md). The page sets each of them itself from the job's own facts (bag.ts); this quiet copy gives the page its first
// render (loading, unavailable, denied) with each key present and empty. Nothing here is a value from the server and no key carries the design's sample.
import type { Bag } from "../../../ui/runtime";

export function repinKeys(): Bag {
  return {
    pgAsOfText: "", pgStaleLine: "",
    pgPlApplied: "", pgPlIssued: "", pgPlFinaled: "", pgPlIReq: "", pgPlIDay: "", pgPlIWin: "", pgPlWoDay: "", pgPlWoTime: "", pgPlWdDay: "",
    pgDecGoText: "", pgDecTitle: "", pgDecLegend: "", pgVersionNote: "", pgWoPublishLine: "", pgLienNote: "", pgWdCountNote: "", pgNoNote: "",
    pgCoPriceNote: "", pgCoAmendNote: "", pgSignTitle: "", pgHcTitle: "",
  };
}
