// The shell's notices (A20a): the notifications list and count read from the real API (GET /api/notifications, built by
// server/notifications.ts), and the two ways to mark them read, with the calls injected so tests/unit/notices.test.ts runs
// it with fakes (the pattern of ./people.ts). The list is read once per page load for the signed-in person and again
// after a mark-read; no timer reads it. The popup's values are ./popups/notices.ts. The sample build feeds the same
// popup values from the design registry's own sample notices (app/sample/office.tsx).
//
// A notice has no money in it: the server builds its text for the person's role (server/notifications.ts).
import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../lib/api";
import { DEFAULT_LANGUAGE, type Language } from "../lib/people";
import { type PeopleResult, failure } from "./people";
import type { ShellCounts } from "./bag";
import { NO_COUNTS } from "./bag";

/** One item as GET /api/notifications answers (the fixed contract). */
export interface NoticeItem {
  /** Null for a notice worked out when read (the backup notice): it cannot be marked read. */
  id: string | null;
  kind: string;
  text: string;
  where: string;
  createdAt: string;
  href: string | null;
  overdue: boolean;
  needsYou: boolean;
  readAt: string | null;
}

export interface NoticeList {
  items: NoticeItem[];
  unread: number;
  unreadOverdue: number;
}

/** One row of the list, as the popup draws it (the design's own N(...) row). */
export interface NoticeRow {
  id: string | null;
  text: string;
  where: string;
  /** The design's age text: "9:15 am", "Fri 5:40 pm", "Thu Nov 12". */
  age: string;
  href: string | null;
  icon: string;
  /** Overdue: the row and the count are drawn in the overdue colour. */
  ov: boolean;
  /** Listed under "Needs you" (every row is listed under "All"). */
  needs: boolean;
  /** Not read yet (readAt is null, the server's own count): the dot and the bold text. Any kind, "needs you" or not. */
  unread: boolean;
  /** The sample build's own opening of a row (the design's lead sheet); the live popup follows the link. */
  open?: (e?: { preventDefault?: () => void }) => void;
}

export interface NoticeState {
  rows: NoticeRow[];
  unread: number;
  unreadOverdue: number;
}

export const NO_NOTICES: NoticeState = { rows: [], unread: 0, unreadOverdue: 0 };

export interface NoticeActions {
  /** Marks one notice read (a row with no id cannot be). */
  markRead(id: string): Promise<PeopleResult>;
  markAllRead(): Promise<PeopleResult>;
}

/** What the header's count shows: the person's unread notices, and whether any is overdue. */
export function noticeCounts(s: NoticeState): ShellCounts {
  return { ...NO_COUNTS, unread: s.unread, unreadOverdue: s.unreadOverdue > 0 };
}

/** The list's address (server/notifications.ts). */
const LIST_PATH = "/api/notifications";

const ZONE = "America/Chicago";

/**
 * The design's age text, in the company's Central time and the person's language: today's time ("9:15 am"), within the last six
 * days the weekday and time ("Fri 5:40 pm"; "vie 5:40 pm"), and older the weekday and date ("Thu Nov 12"; "jue 12 nov", with the
 * year when it is not this one). The names come from Intl (en-US, es-US), the am and pm as the design writes them.
 */
export function ageText(createdAt: string, now: Date, language: Language = DEFAULT_LANGUAGE): string {
  const at = new Date(createdAt);
  if (Number.isNaN(at.getTime())) return "";
  const es = language === "es";
  const format = new Intl.DateTimeFormat(es ? "es-US" : "en-US", { timeZone: ZONE, year: "numeric", month: "short", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit", hour12: true });
  const parts = (d: Date) => {
    const p = format.formatToParts(d);
    const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
    // "AM", "a.m." and "a. m." are all written "am", as the design's rows are.
    return { y: get("year"), mo: get("month").replace(/\.$/, ""), d: get("day"), wd: get("weekday").replace(/\.$/, ""), time: `${get("hour")}:${get("minute")} ${get("dayPeriod").replace(/[.\s\u202f]/g, "").toLowerCase()}` };
  };
  const a = parts(at);
  const n = parts(now);
  if (a.y === n.y && a.mo === n.mo && a.d === n.d) return a.time;
  const days = (now.getTime() - at.getTime()) / 86_400_000;
  if (days >= 0 && days < 6) return `${a.wd} ${a.time}`;
  return (es ? `${a.wd} ${a.d} ${a.mo}` : `${a.wd} ${a.mo} ${a.d}`) + (a.y === n.y ? "" : `, ${a.y}`);
}

/** The icon of a notice's kind: a quote's, else the design's shield (backups and everything the registry adds later). */
export function iconFor(kind: string): string {
  return kind.startsWith("quote") ? "rts-proposal" : "shg-shield";
}

/** The state from the API's answer. */
export function noticeState(list: NoticeList, now: Date, language: Language = DEFAULT_LANGUAGE): NoticeState {
  return {
    rows: list.items.map((n) => ({
      id: n.id,
      text: n.text,
      where: n.where,
      age: ageText(n.createdAt, now, language),
      href: n.href,
      icon: iconFor(n.kind),
      ov: n.overdue,
      needs: n.needsYou,
      unread: n.readAt === null,
    })),
    unread: list.unread,
    unreadOverdue: list.unreadOverdue,
  };
}

export interface NoticeDeps {
  call: (method: string, path: string, body?: unknown) => Promise<unknown>;
  /** Reads the list again (after a mark-read). */
  refresh: () => void;
}

export function makeNoticeActions(d: NoticeDeps): NoticeActions {
  const run = async (path: string): Promise<PeopleResult> => {
    try {
      await d.call("POST", path, {});
    } catch (error) {
      return failure(error);
    }
    d.refresh();
    return { ok: true };
  };
  return {
    markRead: (id) => run(`/api/notifications/${encodeURIComponent(id)}/read`),
    markAllRead: () => run("/api/notifications/read-all"),
  };
}

/** Nothing to call (a test that does not use notices). */
export const NO_NOTICE_ACTIONS: NoticeActions = { markRead: () => Promise.resolve({ ok: true }), markAllRead: () => Promise.resolve({ ok: true }) };

/**
 * The office layout's hook: the person's notices, read once when the page loads (and again for another person or
 * company), and the actions that mark them read and read the list again. A failed read leaves the list as it was.
 */
export function useNotices(who: { userId: string; companyId: string; language?: Language }): { state: NoticeState; act: NoticeActions } {
  const [state, setState] = useState<NoticeState>(NO_NOTICES);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const { userId, companyId } = who;
  const language = who.language ?? DEFAULT_LANGUAGE;
  useEffect(() => {
    const ctl = new AbortController();
    api<NoticeList>("GET", LIST_PATH, undefined, ctl.signal)
      .then((list) => {
        if (!ctl.signal.aborted && Array.isArray(list?.items)) setState(noticeState(list, new Date(), language));
      })
      .catch(() => undefined);
    return () => ctl.abort();
  }, [userId, companyId, language, tick]);
  const act = useMemo(() => makeNoticeActions({ call: (m, p, b) => api(m, p, b), refresh }), [refresh]);
  return { state, act };
}
