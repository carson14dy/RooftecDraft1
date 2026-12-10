// The keys A30 T1's re-pin of Project-Measure.dc.html added: "As of 10:12 am" (shown only offline) and the stale-edit alert's text ("This changed
// since you opened it. <person> edited it at <time>.", named from what the server gives, docs/plan/open-items.md). Both are empty here until the
// Measure bag fills them; the branches that read them (`pgAsOf`, `kitStale`) are false until then. Spread this into the page bag so each key exists.
import type { Bag } from "../../../ui/runtime";

export function repinKeys(): Bag {
  return { pgAsOfText: "", pgStaleText: "" };
}
