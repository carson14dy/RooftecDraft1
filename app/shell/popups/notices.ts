// The Notifications popup (P-06), drawn from the real list (../notices.ts) and worded as the design words it
// (_Shell.dc.html shNotices and the P-06 values): the "Needs you" and "All" tabs, a row that is read when it is pressed,
// "Mark all read", and "You are caught up." when the tab has no row. The sample build feeds the same values from the
// design registry's sample notices, so the pixel gate compares this code with the pinned design.
import type { Bag } from "../../ui/runtime";
import type { NoticeActions, NoticeState } from "../notices";
import type { PopupManager } from "./manager";

/**
 * The row's spoken text, from the design's own two templates (the row "{1}. {2}, {3}, unread" is notices.x-x-x-unread in
 * public/words/en.json and es.json; the read form has no word of its own, only the values) with the values filled, as the design's wordFill does. The shell's word walk reads the filled text back
 * through those rows, so an Español person hears "sin leer"; the values (the notice's text, where, age) go in as they are.
 */
export const ROW_ARIA = "{1}. {2}, {3}";
export const ROW_ARIA_UNREAD = "{1}. {2}, {3}, unread";
export const fillRow = (template: string, values: readonly string[]): string => template.replace(/\{(\d)#?\}/g, (_x, i: string) => values[Number(i) - 1] ?? "");

export interface NoticeInput {
  state: NoticeState;
  act: NoticeActions;
  tab: "needs" | "all";
  onTab: (tab: "needs" | "all") => void;
  /** The app address for a design file and fragment (a notice with no link of its own goes to Activity). */
  link: (file: string, hash: string) => string;
}

export function noticeValues(m: PopupManager, i: NoticeInput): Bag {
  const all = i.tab === "all";
  const rows = i.state.rows;
  const shown = rows.filter((r) => all || r.needs);
  const failed = (r: { ok: boolean; message?: string }) => {
    if (!r.ok && r.message) m.toast.show(r.message);
  };
  return {
    shNtNeeds: all ? "false" : "true",
    shNtAll: all ? "true" : "false",
    shNtPickNeeds: () => i.onTab("needs"),
    shNtPickAll: () => i.onTab("all"),
    shNtEmpty: shown.length === 0,
    // "Mark all read" is offered while a notice that can be marked is unread.
    shNtAny: rows.some((r) => r.unread && r.id !== null),
    shNtAllRead: () => void i.act.markAllRead().then(failed),
    shNtRows: shown.map((r) => ({
      text: r.text,
      where: r.where,
      age: r.age,
      icon: r.icon,
      href: r.href ?? i.link("Tools", "#tool-inbox"),
      cls: (r.unread ? " is-unread" : "") + (r.ov ? " is-ov" : ""),
      aria: fillRow(r.unread ? ROW_ARIA_UNREAD : ROW_ARIA, [r.text, r.where, r.age]),
      go: (e?: { preventDefault?: () => void }) => {
        if (r.id !== null && r.unread) void i.act.markRead(r.id).then(failed);
        r.open?.(e);
      },
    })),
  };
}
