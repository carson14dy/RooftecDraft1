// The Recipe, Hidden conditions and standing price and Suppliers tabs, and the PG-HIST sheet (A43b). bag.ts calls `tabsBag` once and spreads what it returns, so a later
// ticket fills a tab here without editing bag.ts.
//   * Recipe: live and read-only. The recipe of GET /api/pricebook (the engine has no recipe write route), one row per line with the line's active product and coverage.
//     The design's "Ordered" figure comes from a job (P-1036); the price book has none, so that column is a dash, never 0.
//   * Hidden conditions and standing price: the standing price is live (GET and POST /api/pricebook/standing-prices, Owner/Admin: the book's `may.standing`). The board draws
//     one, "Emergency tarp": its amount is the price, "What it covers" the note. Other labels have no place on the board. The hidden-conditions tab is the PRC-10 setting chips and the tarp, both live.
//   * Suppliers: live. The list is GET /api/suppliers (read only when the book's `may.suppliersRead` is true); Add and Edit are the P-75 sheet (bag.ts) over POST and PATCH /api/suppliers.
//   * PG-HIST: live. A product's last ten events, newest first, from GET /api/pricebook (`history`, only for a role that sees supplier prices).
import type { Bag } from "../../ui/runtime";
import type { BookMay, Load, RecipeV, StandingV } from "./data";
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
  /** A price is on file, though the line may read it as unknown (marked unavailable): Restore the default still applies. */
  hasLast: boolean;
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
  act: { held: () => void; retire: () => void; enter: () => void; edit: () => void; flag: (kind: "stale" | "unavailable") => void; restore: () => void };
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
      canRestore: may?.restore === true && h.hasLast, offR: i.offLine,
      owner: (may?.flag === true || may?.edit === true) && !h.retired, retired: h.retired,
    },
    pgHEnter: i.act.enter, pgHRestore: i.act.restore, pgHStale: () => i.act.flag("stale"), pgHUnav: () => i.act.flag("unavailable"), pgHRetire: i.act.retire, pgHEdit: i.act.edit,
  };
}

export interface HeldTabsInput {
  /** The "not built yet" press (the engine has no route). */
  held: () => void;
  /** The press of a control this person may not use: it says why (the Owner viewing as someone else, or the server's `may`). */
  no: () => void;
  chips: Bag;
  /** The suppliers rows as the page draws them (bag.ts builds them from GET /api/suppliers; none when the role may not list them). */
  sups: Array<Record<string, unknown>>;
  /** Add a supplier (the sheet opens, or the press says why it does not). */
  supAdd: () => void;
  /** The recipe of the book (absent while the book is not read). */
  recipe: RecipeV | undefined;
  /** One per recipe line with its product, as bag.ts builds them for the Products tab. */
  recipeRows: Array<{ lineKey: string; name: string; retired: boolean; covT: string }>;
  /** The standing prices read, or why not; undefined is "not read". */
  standing: Load<StandingV> | undefined;
  /** The book's `standing` flag, with no Owner viewing as someone else: the sheet opens and Save posts only then. */
  mayStanding: boolean;
  openTarp: (e?: unknown) => void;
  save: () => void;
  usd: (text: string) => string;
  day: (iso: string) => string;
  unknown: string;
}

/** The tarp is the one standing price the board draws. */
export const TARP_LABEL = "Emergency tarp";
export const tarpOf = (s: Load<StandingV> | undefined) => (typeof s === "object" && s !== null ? s.standingPrices.find((r) => r.label.toLowerCase() === TARP_LABEL.toLowerCase()) ?? null : null);

const driverWord = (d: string) => d.replace(/_/g, " ");
const cap1 = (x: string) => x.replace(/^./, (c) => c.toUpperCase());
const pack = (unit: string): string =>
  unit === "each" || unit === "piece" ? t("whole pieces, rounded up") : unit === "bundle" ? t("whole bundles, rounded up") : unit === "roll" ? t("whole rolls, rounded up") : unit === "box" ? t("whole boxes, rounded up") : `${t("whole")} ${unit}`;

/** The Recipe, Hidden conditions and standing price and Suppliers tabs. */
export function tabsBag(i: HeldTabsInput): Bag {
  const r = i.recipe;
  const rows = r
    ? r.lines.map((l) => {
        const x = i.recipeRows.find((y) => y.lineKey === l.key);
        return { line: l.label, name: !x || x.retired ? "No product" : x.name, driver: cap1(l.drivers.map(driverWord).join(", ")), pack: pack(l.packageUnit), cov: x?.covT ?? t("coverage not entered: unknown"), ordered: "—" };
      })
    : [];
  const st = i.standing;
  const tarp = tarpOf(st);
  const set = tarp !== null && tarp.state === "set" && tarp.price !== null;
  const failed = st === "unavailable" || st === "missing";
  return {
    pgRecipe: rows, pgRecipeNote: t("The nine lines of an architectural-shingle roof. Each line’s quantity comes from its driver, with the job’s waste, divided by the coverage per package and rounded up to whole packages."),
    pgRecipeCap: r ? `${r.productLine} · ${t("version")} ${r.version} · ${r.validated ? t("validated") : t("not validated")}` : t("The recipe lines are not listed here yet."), pgRecipeCol: t("Ordered"),
    pgTarp: set ? { has: true, t: i.usd(tarp!.price!), covers: tarp!.note ?? "", m: i.day(tarp!.enteredAt) }
      : failed ? { has: true, t: i.unknown, covers: t("the standing price could not be read"), m: t("reload to try again") } : { has: false },
    pgTarpNone: !set && !failed, pgTarpOpen: !i.mayStanding ? i.no : failed ? i.held : i.openTarp, pgTarpLabel: set ? t("Change the standing price…") : t("Set the standing price…"), pgTarpSave: i.save,
    pgSups: i.sups, pgSupAdd: i.supAdd, kitChips: i.chips,
  };
}
