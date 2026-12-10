// The keys A35a P2's re-pin of Project-Materials.dc.html added (the drawn sample job's own text, now holes). Every one is empty live: the branches
// that read them (the Sales line, the Owner override line, the quote warnings, "As of", the price source note, the stale-edit banners and the
// sheets' day placeholders) are never rendered by the live page, whose bag sets `pgPlaceRead`, `pgOverride`, `pgWarnOn`, `pgAsOf`, `pgPriceMeta`
// and `kitStale` false and draws no sheet. Spread this into the quiet bag so each key exists.
import type { Bag } from "../../../ui/runtime";

export function repinKeys(): Bag {
  return {
    pgPlaceReadText: "", pgOvrNote: "", pgWarnHead: "", pgWarnPrcText: "", pgWarnStrip: "", pgAsOfText: "", pgPriceMetaText: "",
    pgStaleLine: "", pgStaleOrder: "", pgStaleDel: "", pgStaleSup: "", pgStaleCosts: "", pgPlDate: "", pgPlDay: "",
  };
}
