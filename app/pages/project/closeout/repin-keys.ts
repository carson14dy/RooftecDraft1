// The keys the A37 re-pin of Project-Closeout.dc.html added: the drawn sample job's own text, now holes. The page sets every one itself from the job's own
// facts (bag.ts); this quiet copy gives the page its first render (loading, unavailable, denied) with each key present and empty. Nothing here is a value
// from the server and no key carries the design's sample.
import type { Bag } from "../../../ui/runtime";

export function repinKeys(): Bag {
  return {
    pgAsOfText: "", pgStaleLine: "", pgFuDue: "", pgCloseNote: "", pgCertNote: "", pgFuNote: "",
    pgCallTitle: "", pgTrioTitle: "", pgWkTitle: "", pgRvTitle: "", pgClTitle: "", pgRvTo: "",
    pgPayHref: "", pgProdHref: "", pgWatchLabel: "",
  };
}
