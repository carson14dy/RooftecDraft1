// The keys A28 P2's re-pin of Survey2-Project.dc.html added (the drawn sample job's own text, now holes). Every one is empty live: the branches
// that read them (the drawn sample job, `pgShow`; the draft-reply panel; the Order materials and Owner override links) are never rendered by
// the live Overview, whose bag sets `pgShow`, `pgWaitOn`, `pgOrderGo` and `pgOvrGo` false. Spread this into the page bag so each key exists.
import type { Bag } from "../../../ui/runtime";

export function repinKeys(): Bag {
  return {
    pgStreet: "", pgThumbAria: "", pgThumbText: "", pgAskText: "", pgReplyLabel: "", pgStillLine: "",
    pgOrderHref: "", pgOvrHref: "", pgMainHref: "", pgGarHref: "", pgMainAria: "", pgGarAria: "",
  };
}
