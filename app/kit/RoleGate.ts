// K15, the role helper and the page gate (A6): a page whose area a role has no access to shows the permission panel
// alone ("This view is for the Owner", with the way back to the Dashboard), and the role helper says, in words, what
// the person may do in an area. Ported from the shell template (the "Whole page gated by role" part of the shell
// values, and the kit index's role line) as behaviour only. The access cells themselves are the server's
// (packages/domain/src/access.ts, plan 1.4); the screen gates from them and nothing else. The panel names the company's
// own Owner, which is data: the caller passes the first name (the sample build passes its registry's Owner).

/** An access cell (plan 1.4): may use, reads only, own jobs only, sees words (never amounts), no access. */
export type Cell = "do" | "read" | "own" | "word" | "none";

/** The role helper's words for each cell. */
export const CELL_WORDS: Record<Cell, string> = { do: "may use", read: "reads only", own: "own jobs only", word: "sees words, never amounts", none: "no access" };

/** The cells the screen knows; any other value is read as no access. */
export const CELLS: readonly Cell[] = ["do", "read", "own", "word", "none"];

/** The permission panel's fixed words. */
export const PERMISSION = {
  title: "This view is for the Owner",
  reports: "Reports are for the Owner.",
  back: "Your own work is on the Dashboard.",
  link: "Back to the Dashboard",
} as const;

/** The panel's sentence for a page the Owner opens, naming the company's Owner by first name ("the Owner" without one). */
export function ownerOpens(owner: string | null | undefined): string {
  const name = String(owner ?? "").trim();
  return (name || "The Owner") + " opens this view. " + PERMISSION.back;
}

export interface Gate {
  ok: boolean;
  denied: boolean;
  title: string;
  text: string;
  link: string;
}

/**
 * The gate for a whole page: denied when the role's cell for the page's area is "none" or a cell the screen does not
 * know (never more than no access, as cellWords reads it), and for the General contractor on a phone the design does
 * not offer him (a "read" cell on a page titled "… phone"). A page without an area row (`cell` null) is open; what it
 * shows is gated by its own parts. `owner` is the company Owner's first name, for the panel's sentence.
 */
export function pageGate(o: { area: string | null; cell: Cell | null; gc: boolean; title: string; owner: string | null }): Gate {
  const phone = /phone$/i.test(o.title || "");
  const known = (CELLS as readonly unknown[]).includes(o.cell);
  const denied = o.cell !== null && (!known || o.cell === "none" || (o.gc && o.cell === "read" && phone));
  const gcPhone = o.gc && phone;
  return {
    ok: !denied,
    denied,
    title: gcPhone ? "The " + o.title.toLowerCase() + " is not offered to the General contractor." : o.area === "reports" ? PERMISSION.reports : PERMISSION.title,
    text: gcPhone ? PERMISSION.back : ownerOpens(o.owner),
    link: PERMISSION.link,
  };
}

/** The role helper's words for one area: the cell's words. A cell the screen does not know reads "no access", never more. */
export function cellWords(cell: string | null | undefined): string {
  return CELL_WORDS[(cell ?? "none") as Cell] ?? CELL_WORDS.none;
}
