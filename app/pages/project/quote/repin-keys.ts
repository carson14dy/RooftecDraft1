// The keys the Quote page's re-pin (A31a, ticket R) added to design/canvas/v1/Survey2-Quote.dc.html. The drawn P-1041 branch (`pgFull`) runs live because
// only it holds history, compare and accept, so its five drawn-sample cards (the roof plan, the pitch scale, the inspection, "What the customer asked"
// and Materials) each get one show key: true in the design's own logic, false live. The names are defined here once; the bag spreads `repinKeys()`
// and the design writes the same names. Every show key is false live, so no sample card is drawn on a real job.
// Beside them: `pgWarrShow` gates the prepare sheet's "Workmanship warranty" fieldset (the bag has no warranty choice to put in it), and the holes that
// replaced the sample job's texts and links (plain text and attribute values). The bag fills the holes a live branch draws; the rest stay "".
import type { Bag } from "../../../ui/runtime";

export const SHOW_KEYS = ["pgShowPlan", "pgShowScale", "pgShowInsp", "pgShowAsk", "pgShowMat"] as const;
/** The prepare sheet's warranty fieldset: drawn only when the bag can fill its choices. */
export const WARRANTY_KEY = "pgWarrShow";
/** Gates for the prepare sheet's "Adjustments, Owner only" fieldset (a discount line, the excise line, an overhead override and the back-solve have no engine behind them)
 * and the typed-price sheet's "Margin floor" row (drawn only when the version's own warnings say the floor was not checked). True in the design's logic, false live. */
export const ADJ_KEY = "pgPrAdjShow";
export const FLOOR_KEY = "pgTpFloorShow";
/** The holes, text and attribute, that the sample's own words and links used to fill (design `Object.assign(out, …)` after `pgShNone`). */
export const HOLE_KEYS = [
  "pgPlanStreet", "pgAskWho", "pgInspLink", "pgReturnLabel", "pgHoldRepText", "pgSubSentText", "pgAsOfText", "pgOhChip", "pgAccVer", "pgSubNotePh", "pgOffWhyPh", "pgPrStLab", "pgFoldText", "pgTpFloorText",
  "pgHrefTotal", "pgHrefAgr", "pgHrefCo", "pgHrefGar", "pgHrefMeas", "pgHrefChk",
] as const;

export function repinKeys(): Bag {
  return { ...Object.fromEntries(SHOW_KEYS.map((k) => [k, false])), [WARRANTY_KEY]: false, [ADJ_KEY]: false, [FLOOR_KEY]: false, ...Object.fromEntries(HOLE_KEYS.map((k) => [k, ""])) };
}
