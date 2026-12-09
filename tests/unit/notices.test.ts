import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { viewerFrom } from "../../app/lib/viewer";
import { ApiError } from "../../app/lib/api";
import { makeWords, type WordRules } from "../../app/lib/words";
import { ageText, makeNoticeActions, noticeCounts, noticeState, NO_NOTICES, type NoticeActions, type NoticeList } from "../../app/shell/notices";
import { LIVE_LOCAL, liveValues, officeBag } from "../../app/shell/popups/live";
import { PopupManager } from "../../app/shell/popups/manager";
import { noticeValues } from "../../app/shell/popups/notices";
import { localStore } from "../../app/shell/popups/state";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";

// A20a: the bell reads the real list, shows the unread count, marks one or all read and keeps the design's empty state.
// The calls are fakes; synthetic notices only, no money.

const NOW = new Date("2026-12-09T15:00:00-06:00");
const list: NoticeList = {
  items: [
    { id: "n1", kind: "quote.sent", text: "Quote v2 for P-1041 waits for approval", where: "Quote", createdAt: "2026-12-09T09:15:00-06:00", href: "/projects/p1/quote", overdue: true, needsYou: true, readAt: null },
    { id: null, kind: "backup.late", text: "Backup: no copy in 26 hours", where: "Settings, Data and backups", createdAt: "2026-12-08T03:17:00-06:00", href: null, overdue: false, needsYou: true, readAt: null },
    { id: "n3", kind: "quote.approved", text: "Quote v1 was approved", where: "Quote", createdAt: "2026-12-05T16:55:00-06:00", href: "/projects/p1/quote", overdue: false, needsYou: false, readAt: "2026-12-05T17:00:00-06:00" },
  ],
  unread: 2,
  unreadOverdue: 1,
};
const link = (f: string, h: string) => f + h;

function fakes() {
  const calls: string[] = [];
  const act: NoticeActions = {
    markRead: (id) => (calls.push("read " + id), Promise.resolve({ ok: true })),
    markAllRead: () => (calls.push("all"), Promise.resolve({ ok: true })),
  };
  return { calls, act };
}
const values = (state = noticeState(list, NOW), tab: "needs" | "all" = "needs", act: NoticeActions = fakes().act) =>
  noticeValues(new PopupManager(localStore()), { state, act, tab, onTab: () => undefined, link });
const rowsOf = (v: ReturnType<typeof values>) => v.shNtRows as { text: string; age: string; cls: string; href: string; aria: string; go: () => void }[];

describe("the bell's list from the API (A20a)", () => {
  it("words the age as the design does, in Central time", () => {
    expect(ageText("2026-12-09T09:15:00-06:00", NOW)).toBe("9:15 am");
    expect(ageText("2026-12-05T16:55:00-06:00", NOW)).toBe("Sat 4:55 pm");
    expect(ageText("2026-11-12T10:00:00-06:00", NOW)).toBe("Thu Nov 12");
    expect(ageText("2025-11-12T10:00:00-06:00", NOW)).toBe("Wed Nov 12, 2025");
    expect(ageText("nonsense", NOW)).toBe("");
    expect(ageText("nonsense", NOW, "es")).toBe("");
  });

  it("words the age in Español: Intl's names, the same Central time, am and pm as the design writes them", () => {
    expect(ageText("2026-12-09T09:15:00-06:00", NOW, "es")).toBe("9:15 am");
    expect(ageText("2026-12-05T16:55:00-06:00", NOW, "es")).toBe("sáb 4:55 pm");
    expect(ageText("2026-11-12T10:00:00-06:00", NOW, "es")).toBe("jue 12 nov");
    expect(ageText("2025-12-03T10:00:00-06:00", NOW, "es")).toBe("mié 3 dic, 2025");
  });

  it("an Español member's rows carry the age in Español; the server's text is already in their language", () => {
    const es: NoticeList = { items: [{ id: "d1", kind: "quote_decision", text: "Se aprobó la versión 1 de la cotización del trabajo P-12.", where: "P-12", createdAt: "2026-12-05T16:55:00-06:00", href: null, overdue: false, needsYou: false, readAt: null }], unread: 1, unreadOverdue: 0 };
    const row = noticeState(es, NOW, "es").rows[0]!;
    expect(row).toMatchObject({ text: "Se aprobó la versión 1 de la cotización del trabajo P-12.", age: "sáb 4:55 pm" });
    expect(noticeState(es, NOW).rows[0]!.age).toBe("Sat 4:55 pm");
  });

  it("shows the unread count and marks the bell overdue only when a notice is", () => {
    const s = noticeState(list, NOW);
    expect(noticeCounts(s)).toMatchObject({ unread: 2, unreadOverdue: true });
    expect(noticeCounts({ ...s, unreadOverdue: 0 }).unreadOverdue).toBe(false);
  });

  it("draws the count in the header's bell and its words", () => {
    const m = new PopupManager(localStore());
    const bag = (notices?: { state: ReturnType<typeof noticeState>; act: NoticeActions }) =>
      officeBag(m, {
        viewer: viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role: "owner_admin" })),
        pathname: "/", side: { open: true, touched: false, toggle: () => undefined }, narrow: false, act: NO_PEOPLE, offline: false, keys: true,
        onKeys: () => undefined, query: "", onQuery: () => undefined, local: LIVE_LOCAL, onLocal: () => undefined, now: NOW, notices,
      });
    expect(bag({ state: noticeState(list, NOW), act: fakes().act })).toMatchObject({ shBellN: "2", shBellCls: " is-ov", shBellAria: "Notifications, 2 unread, some overdue" });
    expect(bag()).toMatchObject({ shBellN: "", shBellCls: "", shBellAria: "Notifications" });
  });

  it("keeps the design's empty state when there is none, with no Mark all read", () => {
    const m = new PopupManager(localStore());
    const v = liveValues(m, { viewer: viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role: "estimator" })), query: "", offline: false, keys: true, onKeys: () => undefined, act: NO_PEOPLE, local: LIVE_LOCAL, onLocal: () => undefined });
    expect(v).toMatchObject({ shNtEmpty: true, shNtAny: false, shNtRows: [] });
    expect(values(NO_NOTICES)).toMatchObject({ shNtEmpty: true, shNtAny: false });
  });

  it("lists what needs the person, and every notice under All", () => {
    expect(rowsOf(values()).map((r) => r.text)).toEqual(["Quote v2 for P-1041 waits for approval", "Backup: no copy in 26 hours"]);
    const all = rowsOf(values(undefined, "all"));
    expect(all).toHaveLength(3);
    expect(all.map((r) => r.cls)).toEqual([" is-unread is-ov", " is-unread", ""]);
    expect(all[0]!.aria).toBe("Quote v2 for P-1041 waits for approval. Quote, 9:15 am, unread");
    expect(all[2]!.aria).toBe("Quote v1 was approved. Quote, Sat 4:55 pm");
  });

  it("a notice with no link of its own goes to Activity, never nowhere", () => {
    expect(rowsOf(values())[1]!.href).toBe("Tools#tool-inbox");
    expect(rowsOf(values())[0]!.href).toBe("/projects/p1/quote");
  });

  it("pressing a row marks it read; a read row and a notice with no id mark nothing", () => {
    const f = fakes();
    const rows = rowsOf(values(undefined, "all", f.act));
    rows[0]!.go();
    rows[1]!.go();
    rows[2]!.go();
    expect(f.calls).toEqual(["read n1"]);
  });

  it("Mark all read is offered while a markable notice is unread, and marks them all", () => {
    const f = fakes();
    const v = values(undefined, "needs", f.act);
    expect(v.shNtAny).toBe(true);
    (v.shNtAllRead as () => void)();
    expect(f.calls).toEqual(["all"]);
    const onlyBackup = noticeState({ ...list, items: [list.items[1]!] }, NOW);
    expect(values(onlyBackup).shNtAny).toBe(false);
  });

  it("a refused mark says so in the toast", async () => {
    const m = new PopupManager(localStore());
    const act: NoticeActions = { markRead: () => Promise.resolve({ ok: false, message: "Could not save." }), markAllRead: () => Promise.resolve({ ok: true }) };
    rowsOf(noticeValues(m, { state: noticeState(list, NOW), act, tab: "needs", onTab: () => undefined, link }))[0]!.go();
    await new Promise((r) => setTimeout(r));
    expect(JSON.stringify(m.toast.values())).toContain("Could not save.");
  });
});

// A notice that does not ask for the person (a decision on their quote, or a waiting notice someone else has settled) is unread
// until it is read, the same count the server keeps; pressing it marks it read, and Mark all read is offered for it.
describe("one meaning of unread (A20a)", () => {
  const decision: NoticeList = {
    items: [{ id: "d1", kind: "quote_decision", text: "Quote version 1 on job P-12 was approved.", where: "P-12", createdAt: "2026-12-09T09:15:00-06:00", href: "/projects/p1/quote", overdue: false, needsYou: false, readAt: null }],
    unread: 1,
    unreadOverdue: 0,
  };

  it("draws a notice that does not need the person as unread, and counts it", () => {
    const s = noticeState(decision, NOW);
    expect(s.rows[0]).toMatchObject({ id: "d1", needs: false, unread: true });
    expect(noticeCounts(s)).toMatchObject({ unread: 1 });
    const row = rowsOf(values(s, "all"))[0]!;
    expect(row.cls).toBe(" is-unread");
    expect(row.aria).toBe("Quote version 1 on job P-12 was approved.. P-12, 9:15 am, unread");
  });

  it("pressing it marks it read, and Mark all read is offered while it is unread", () => {
    const f = fakes();
    const v = values(noticeState(decision, NOW), "all", f.act);
    expect(v.shNtAny).toBe(true);
    rowsOf(v)[0]!.go();
    expect(f.calls).toEqual(["read d1"]);
    const read = noticeState({ items: [{ ...decision.items[0]!, readAt: "2026-12-09T10:00:00-06:00" }], unread: 0, unreadOverdue: 0 }, NOW);
    expect(values(read, "all").shNtAny).toBe(false);
    expect(rowsOf(values(read, "all"))[0]!.cls).toBe("");
  });

  it("the spoken text reads in Español through the word files' row", () => {
    const file = (l: string) => JSON.parse(readFileSync(`public/words/${l}.json`, "utf8")) as Record<string, string>;
    const rules = JSON.parse(readFileSync("app/words/rules.json", "utf8")) as WordRules;
    const words = makeWords({ en: file("en"), es: file("es") }, rules);
    const aria = rowsOf(values(noticeState(list, NOW), "all"))[1]!.aria;
    expect(aria).toBe("Backup: no copy in 26 hours. Settings, Data and backups, Tue 3:17 am, unread");
    expect(words.translate(aria, "es")).toMatch(/, sin leer$/);
  });
});

describe("the calls to the API", () => {
  it("POSTs the read marks and reads the list again after each", async () => {
    const calls: string[] = [];
    let refreshed = 0;
    const act = makeNoticeActions({ call: (m, p) => (calls.push(m + " " + p), Promise.resolve({ ok: true })), refresh: () => void refreshed++ });
    expect(await act.markRead("n/1")).toEqual({ ok: true });
    expect(await act.markAllRead()).toEqual({ ok: true });
    expect(calls).toEqual(["POST /api/notifications/n%2F1/read", "POST /api/notifications/read-all"]);
    expect(refreshed).toBe(2);
  });

  it("answers the server's sentence on a refusal and does not read again", async () => {
    let refreshed = 0;
    const act = makeNoticeActions({ call: () => Promise.reject(new ApiError(403, "forbidden", "Not yours.")), refresh: () => void refreshed++ });
    expect(await act.markRead("n1")).toEqual({ ok: false, message: "Not yours." });
    expect(refreshed).toBe(0);
  });
});
