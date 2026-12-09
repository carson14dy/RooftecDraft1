// The search results (P-01) and their keys, drawn from the real groups (../search.ts) and worded as the design words them
// (_Shell.dc.html shSearch and the P-01 values): a listbox of groups, each row an option with its icon, its title with the
// match in bold and its meta line; the arrow keys move the selection, Enter opens it, Esc closes the list. The sample build
// feeds the same values from the design registry's own sample search, so the pixel gate compares this code with the pinned design.
import type { Bag } from "../../ui/runtime";
import type { SearchGroup, SearchRow } from "../search";
import type { PopupManager } from "./manager";

export interface SearchInput {
  groups: readonly SearchGroup[];
  /** Rows after the groups, set off by a rule (the sample's "New lead" and "See all in Index"; none in the live app). */
  tail?: readonly SearchRow[];
  /** The selected row, counted through the groups and then the tail; -1 is none. */
  hi: number;
}

/** The popup values for the list: the design's own row ("sh-sr-N" ids, aria-selected, the icon, the parts, the meta). */
export function searchValues(m: PopupManager, i: SearchInput): Bag {
  let n = 0;
  const close = () => {
    if (m.is("P-01")) m.store.set({ open: null });
  };
  const rowOf = (r: SearchRow) => {
    const at = n++;
    return {
      id: "sh-sr-" + at,
      sel: at === i.hi ? "true" : "false",
      href: r.href,
      icon: r.icon,
      meta: r.meta,
      title: r.title,
      parts: r.parts ?? [{ t: r.title, p: true }],
      go: r.go ?? close,
    };
  };
  const groups = i.groups.filter((g) => g.rows.length > 0).map((g) => ({ label: g.label, rows: g.rows.map(rowOf) }));
  const tailRows = (i.tail ?? []).map(rowOf);
  return { shSrActive: i.hi >= 0 && i.hi < n ? "sh-sr-" + i.hi : null, shSrGroups: groups, shSrTail: tailRows.length > 0, shSrTailRows: tailRows };
}

/** The number of rows the arrow keys move through. */
export const searchTotal = (groups: readonly SearchGroup[], tail: readonly SearchRow[] = []): number => groups.reduce((a, g) => a + g.rows.length, 0) + tail.length;

export interface SearchKeyInput {
  total: number;
  hi: number;
  setHi: (hi: number) => void;
  query: string;
  offline: boolean;
}

type KeyEvent = { key: string; target?: unknown; preventDefault(): void; stopPropagation(): void };

/** The search field's keys, as the design has them: Esc closes the list and keeps the typing; Down and Up cycle; Enter opens the selected row, else the first. */
export function searchKey(m: PopupManager, i: SearchKeyInput) {
  return (e: KeyEvent) => {
    if (e.key === "Escape") {
      if (m.is("P-01")) {
        e.preventDefault();
        e.stopPropagation();
        m.store.set({ open: null });
        i.setHi(-1);
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!i.total || i.offline) return;
      e.preventDefault();
      if (!m.is("P-01")) {
        m.open("P-01", e.target as Element);
        return;
      }
      const cur = i.hi;
      i.setHi(e.key === "ArrowDown" ? (cur + 1) % i.total : cur <= 0 ? i.total - 1 : cur - 1);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (i.offline || i.query.trim().length < 2 || !i.total) return;
      const at = i.hi >= 0 ? i.hi : 0;
      (typeof document === "undefined" ? null : document.getElementById("sh-sr-" + at))?.click();
    }
  };
}
