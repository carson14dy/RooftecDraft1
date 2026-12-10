// The keys A29's re-pin of Project-Lead.dc.html added (the drawn sample lead's own text, now holes). The design logic returns the old strings
// for the sample; live the page bag spreads this, so each key exists and is empty until a branch that reads it is given real text.
import type { Bag } from "../../../ui/runtime";

export function repinKeys(): Bag {
  return {
    pgAsOfText: "", pgLogAsOfText: "", pgStaleText: "", pgStHitB: "", pgStHitT: "", pgStRadarT: "",
  };
}
