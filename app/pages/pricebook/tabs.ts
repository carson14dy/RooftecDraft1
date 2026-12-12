// The Recipe, Hidden conditions and standing price and Suppliers tabs, and the PG-HIST sheet (A43b). bag.ts calls `tabsBag` once and spreads what it returns, so a later
// ticket fills a tab here without editing bag.ts.
//   * Recipe, Hidden conditions and standing price, Suppliers: held. They draw their empty state and every control says the "not built yet" toast (decision 3, the open item
//     "A43b engine gap": no suppliers route, no hidden-conditions read; the Standing price tab's read is GET /api/pricebook/standing-prices, Owner/Admin).
//   * PG-HIST: live. A product's last ten events, newest first, from GET /api/pricebook (`history`, only for a role that sees supplier prices).
import type { Bag } from "../../ui/runtime";
import type { BookMay } from "./data";
import { t, tp } from "./words";

/** The row of the Products tab the history sheet reads (built by bag.ts). */
export interface HistRow {
  id: string;
  line: string;
  name: string;
  store: string;
  unit: string;
  sku: string;
  retired: boolean;
  status: string;
  pill: string;
  markOn: boolean;
  hasPrice: boolean;
  perW: string;
  events: Array<{ t: string; m: string }>;
  may: BookMay | undefined;
}
export interface TabsInput {
  /** The row whose history is open, or null. */
  sel: HistRow | null;
  /** The sheet's own message (offline or a refusal). */
  offLine: string;
  /** What the sheet's buttons do. `held` is the "not built yet" press. */
  act: { held: () => void; enter: () => void; edit: () => void; flag: (kind: "stale" | "unavailable") => void; restore: () => void };
}

export function histBag(i: TabsInput): Bag {
  const h = i.sel;
  if (!h) return { pgH: {}, pgHEnter: i.act.held, pgHRestore: i.act.held, pgHStale: i.act.held, pgHUnav: i.act.held, pgHRetire: i.act.held, pgHEdit: i.act.held };
  const may = h.may;
  return {
    pgH: {
      title: `${h.line} · ${h.name}`,
      sub: `${h.store} · ${h.unit} · SKU ${h.sku || t("unset")}`,
      rows: h.events, none: h.events.length === 0, status: h.status, pill: h.pill,
      canEnter: may?.setPrice === true && !h.retired, enterLabel: h.markOn ? "Re-enter price now…" : t("Enter price…"),
      // "Restore the default": a supplier price has no recorded default, so it goes to unknown (decision 4).
      canRestore: may?.restore === true && h.hasPrice, offR: i.offLine,
      owner: (may?.flag === true || may?.edit === true) && !h.retired, retired: h.retired,
    },
    pgHEnter: i.act.enter, pgHRestore: i.act.restore, pgHStale: () => i.act.flag("stale"), pgHUnav: () => i.act.flag("unavailable"), pgHRetire: i.act.held, pgHEdit: i.act.edit,
  };
}

export interface HeldTabsInput {
  held: () => void;
  /** The book's `standing` flag (Owner/Admin). */
  owner: boolean;
  chips: Bag;
}

/** The three held tabs, quiet: no recipe lines, no standing price, no suppliers. */
export function tabsBag(i: HeldTabsInput): Bag {
  return {
    pgRecipe: [], pgRecipeNote: t("The nine lines of an architectural-shingle roof. Each line’s quantity comes from its driver, with the job’s waste, divided by the coverage per package and rounded up to whole packages."),
    pgRecipeCap: t("The recipe lines are not listed here yet."), pgRecipeCol: t("Ordered"),
    pgTarp: { has: false }, pgTarpNone: true, pgTarpOpen: i.held, pgTarpLabel: t("Set the standing price…"), pgTarpSave: i.held,
    pgSups: [], pgSupAdd: i.held, kitChips: i.chips,
  };
}
