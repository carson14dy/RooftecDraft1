// The keys the Quote page's re-pin (A31a, ticket R) adds to design/canvas/v1/Survey2-Quote.dc.html. The drawn P-1041 branch (`pgFull`) runs live because
// only it holds history, compare and accept, so its five drawn-sample cards (the roof plan, the pitch scale, the inspection, "What the customer asked"
// and Materials) each get one show key: true in the design's own logic, false live. The names are defined here once; the bag spreads `repinKeys()`
// and the re-pin ticket writes the same names into the design. Every one is false live, so no sample card is drawn on a real job.
import type { Bag } from "../../../ui/runtime";

export const SHOW_KEYS = ["pgShowPlan", "pgShowScale", "pgShowInsp", "pgShowAsk", "pgShowMat"] as const;

export function repinKeys(): Bag {
  return Object.fromEntries(SHOW_KEYS.map((k) => [k, false]));
}
