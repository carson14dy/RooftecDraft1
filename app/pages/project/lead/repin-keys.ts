// The keys A29's re-pin of Project-Lead.dc.html added (the drawn sample lead's own text, now holes). The design logic returns the old strings
// for the sample; live the page bag spreads this, so each key exists and is empty until a branch that reads it is given real text.
import type { Bag } from "../../../ui/runtime";
import { zoneName } from "../../tools/values";
import { t, tp } from "./words";

// Sample 4 re-pin (2026-12-15): `pgSpNote`, the Speed to lead sentence the design wrote about its sample ("Times are Central. Business minutes count Mon to Fri 8:00 to 5:30 and Sat 9:00 to 5:00.").
// The design's logic still returns that text, so the sample render is unchanged. Live the times are drawn in the job's zone, so the first sentence names that zone; business minutes are counted by
// the server in the company's own zone with the company's own business hours, which this page does not carry, so the second sentence says that and no hours.
/** The Speed to lead note for the zone this page draws its times in (the job's). */
export function speedNote(zone: string): string {
  const n = zoneName(zone);
  const first = n === "Central" ? t("Times are Central.") : n === "Mountain" ? t("Times are Mountain.") : n === "Eastern" ? t("Times are Eastern.") : n === "Pacific" ? t("Times are Pacific.") : tp("Times are in the job's time zone, {1}.", n);
  return first + " " + t("Business minutes count the company's business hours, in the company's time zone.");
}

export function repinKeys(): Bag {
  return {
    pgAsOfText: "", pgLogAsOfText: "", pgStaleText: "", pgStHitB: "", pgStHitT: "", pgStRadarT: "", pgSpNote: "",
  };
}
