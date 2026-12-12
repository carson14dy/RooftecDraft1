// The keys A43b's re-pin of Pricebook.dc.html made holes (the drawn sample's own text: its as-of time, the stale alert's name and time, the daily-check sentences, the
// sample file's row count, the store's name and the recipe's sample job). The design logic returns the old strings for the sample; live the page bag spreads this, so
// each key exists and is empty until the branch that reads it is given real text (the bag fills the ones the live page draws).
import type { Bag } from "../../ui/runtime";

export function repinKeys(): Bag {
  return { pgAsOfText: "", pgStaleText: "", pgNoteText: "", pgHistNote: "", pgStoreT: "", pgRecipeNote: "", pgRecipeCap: "", pgRecipeCol: "" };
}
