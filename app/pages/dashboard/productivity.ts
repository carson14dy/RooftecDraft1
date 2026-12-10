// The Dashboard's productivity card (A25b): GET /api/home/productivity mapped to the design's six stat cards. Pure.
// Counts only, no money. Every month name, day and the pace come from the server's period (the company's zone), not from this device's clock.
// A count the server did not send is "unknown" (a dash), never 0. Last month at 0 has no pace to match: the stat is not behind, and says so.
import type { ProductivityBody, ProductivityRow } from "../../../server/dashboard-cards";
import type { Bag } from "../../ui/runtime";
import type { CardData } from "./bag";

/** The six rows in the server's order: the key, the design's card name (the design reads "Follow-up calls"; the count is every call logged on a job) and the Pipeline group the card opens. */
export const PRODUCTIVITY_ROWS = [
  { key: "leads", name: "Leads filed", group: "leads" },
  { key: "inspections", name: "Inspections", group: "leads" },
  { key: "proposals", name: "Proposals sent", group: "bids" },
  { key: "agreements", name: "Agreements signed", group: "agreement" },
  { key: "installs", name: "Installs", group: "install" },
  { key: "calls", name: "Calls logged", group: "closeout" },
] as const;

const NONE = "–";
const month = (iso: string, style: "short" | "long") => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: style }).format(new Date(`${iso.slice(0, 7)}-15T12:00:00Z`));

const okBody = (p: CardData<ProductivityBody>): p is ProductivityBody => typeof p !== "string" && !!p.period && Array.isArray(p.rows);

/** The period's wording from the server's own dates ("Dec 1–10 vs all of November"; "Work done, December 1 to 10, against all of November"). */
export function periodWords(p: ProductivityBody["period"]) {
  const lastLong = month(p.lastStart, "long");
  return {
    lastLong, thisShort: month(p.thisStart, "short"),
    period: `${month(p.thisStart, "short")} 1–${p.dayOfMonth} vs all of ${lastLong}`,
    aria: `Work done, ${month(p.thisStart, "long")} 1 to ${p.dayOfMonth}, against all of ${lastLong}`,
  };
}

function statOf(def: (typeof PRODUCTIVITY_ROWS)[number], row: ProductivityRow | undefined, mine: ProductivityRow | undefined, hasMine: boolean, p: ProductivityBody["period"]): Bag {
  const pace = p.dayOfMonth / p.daysInMonth;
  const w = periodWords(p);
  const go = `/pipeline#stage-${def.group}`;
  if (!row) {
    return { name: def.name, big: NONE, cmp: `/ ${NONE}`, note: "Unknown", w: "0%", gap: "0.0%", behind: false, unknown: true, tip: "This count cannot be shown right now", sr: "unknown", go, hasMine: false, mine: "", aria: `${def.name}: unknown. Open in the Pipeline tab` };
  }
  const now = row.thisMonth, last = row.lastMonth;
  const none = last === 0;
  const pct = none ? null : Math.round((now / last) * 100);
  const behind = !none && now / last < pace;
  const togo = Math.max(0, last - now);
  const tip = none ? `None last month, so there is no pace to match` : behind ? `${togo} more by ${w.thisShort} ${p.daysInMonth} to match ${w.lastLong}` : `On pace to match ${w.lastLong}`;
  const sr = none ? `${now} done, 0 in ${w.lastLong}, no pace to compare` : `${now} done, ${last} in ${w.lastLong}, ${pct} percent of ${w.lastLong}, ${behind ? "behind" : "on"} pace`;
  const own = hasMine ? (mine ? String(mine.thisMonth) : NONE) : "";
  return {
    name: def.name, big: String(now), cmp: `/ ${last}`, note: none ? "None last month" : behind ? `${togo} to match` : "On pace",
    w: pct === null ? (now > 0 ? "100%" : "0%") : `${Math.min(100, pct)}%`, gap: pct === null ? "0.0%" : `${Math.max(0, pace * 100 - pct).toFixed(1)}%`,
    behind, unknown: false, tip, sr, go, hasMine, mine: own,
    aria: `${def.name}: ${sr}${hasMine ? `. Yours: ${own}` : ""}. ${tip}. Open in the Pipeline tab`,
  };
}

/** pgStats, pgProdLine and (when the server answered) the period texts. Loading, unavailable and denied never claim a pace. */
export function productivityKeys(p: CardData<ProductivityBody>): Bag {
  if (!okBody(p)) {
    return { pgStats: [], pgProdLine: p === "loading" ? "Loading the counts…" : "The counts cannot be shown right now" };
  }
  const hasMine = Array.isArray(p.mine);
  const stats = PRODUCTIVITY_ROWS.map((d) => statOf(d, p.rows.find((r) => r.key === d.key), p.mine?.find((r) => r.key === d.key), hasMine, p.period));
  const unknown = stats.filter((s) => s.unknown).length;
  const behind = stats.filter((s) => s.behind).length;
  const last = periodWords(p.period).lastLong;
  const line = unknown ? `${unknown} of ${stats.length} counts cannot be shown right now` : behind ? `${behind} of ${stats.length} behind ${last}’s pace` : `All ${stats.length} on ${last}’s pace`;
  const w = periodWords(p.period);
  return { pgStats: stats, pgProdLine: line, pgProdPeriod: w.period, pgStatsAria: w.aria };
}
