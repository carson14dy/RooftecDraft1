// One rule test per kit piece (A6; plan 4.1, A6 "Tests"): unknown never prints 0 or $0; a second press of a create
// button does nothing; a reason is required; Undo only on reversible actions. Each piece is the kit's own code
// (app/kit/), as the sample test build runs it behind the pinned design's markup (app/sample/kit.ts); the pictures of
// the shell template's kit states (tests/visual, `kit-…`) check that what it draws is the design's.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { knownOr, settingChip, settingPopover, settingWord } from "../../app/kit/SettingChip";
import { count, panelOf, PanelRetry, RETRY_MS, STATE_KINDS } from "../../app/kit/PanelState";
import { OFFLINE, offlineSave } from "../../app/kit/ConnectionPill";
import { guardSave, keepMine, reloadLatest } from "../../app/kit/StaleEdit";
import { BUSY_MS, OnceGate, OncePerTap } from "../../app/kit/OncePerTap";
import { reasonAsk, reasonErrors, reasonGiven, reasonView, REASON_MAX } from "../../app/kit/ReasonDialog";
import { evidenceErrors, evidenceFile, evidenceView } from "../../app/kit/EvidenceSheet";
import { handConsent, isClockTime, mask, maySend, reaches, recordLine, rowSteps, untilCheck, whyNot, type Contact } from "../../app/kit/SendSheet";
import { TILE_ORDER, tileView, tileWord, upload } from "../../app/kit/PhotoTile";
import { customerFigures, labelled, LABELS, onCustomerDocument, valueClass, type Source } from "../../app/kit/DataLabel";
import { POPUP_IDS, PopupManager, ToastCore } from "../../app/kit/Popups";
import { jobHash, readJobHash } from "../../app/kit/JobHash";
import { FIRST_NUMBER, nextLine, nextNumberLine, NumberCounter } from "../../app/kit/NextNumber";
import { cellWords, pageGate, type Cell } from "../../app/kit/RoleGate";
import { numberLine } from "../../app/kit/PaperSheet";
import { dragTo, inViewOrder, isDrag, panBy, stepBuilding, zoomTo } from "../../app/kit/MapBase";
import { accountable, dueChip, frameActions, frameTab, trackWord } from "../../app/shell/ProjectFrame";
import { STATE_KINDS as OLD_KINDS, stateLive } from "../../app/components/StatePanel";
import { nextP, STEPS } from "../../fixtures/canvas/registry";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ShellScreen from "../../app/ui/generated/_Shell";
import ShellLogic from "../../app/ui/legacy/_Shell.logic";
import { boardProps, DcHost, type LogicClass } from "../../app/ui/dc";
import type { PopState, PopStore } from "../../app/shell/popups/state";

/** No figure in `s` is a bare 0 or $0. */
const noZero = (s: string) => expect(s).not.toMatch(/(^|[^\d.,])\$?0(?![\d.,])/);

/** A busy store like the screen's state. */
function busyStore() {
  let b = false;
  return { get: () => b, set: (v: boolean) => void (b = v) };
}

/** A popup store in memory. */
function popStore(): PopStore & { st: PopState } {
  const o = {
    st: { open: null, anch: null, ask: false, dirty: false, va: false, toolPos: null, toast: null } as PopState,
    get: () => o.st,
    set: (patch: Partial<PopState>, _extra?: unknown, done?: () => void) => {
      o.st = { ...o.st, ...patch };
      done?.();
    },
  };
  return o;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("K1 setting chip: unknown never prints 0 or $0", () => {
  const row = { id: "CLK-10", name: "Price valid for", who: "carson", status: "Unset", holds: "the price-hold date on a quote" };
  it("an unset setting reads unknown, a proposed one provisional, a set one set", () => {
    expect(settingWord(row, false)).toBe("unknown");
    expect(settingWord({ status: "Provisional" }, false)).toBe("provisional");
    expect(settingWord(row, true)).toBe("set");
    const c = settingChip(row, false, () => {});
    expect(c.label).toBe("unknown · Price valid for · CLK-10 · carson");
    expect(c.cls).toBe("kit-chip sv-f");
    expect(c.aria).toBe("Price valid for, CLK-10, unknown. Carson sets it. Open the setting");
    noZero(c.label);
  });
  it("prints a missing value as unknown, never 0 or $0", () => {
    for (const v of [null, undefined, "", "  ", Number.NaN]) expect(knownOr(v as never, (n: number) => "$" + n.toFixed(2))).toBe("unknown");
    expect(knownOr(0, (n) => "$" + n.toFixed(2))).toBe("$0.00");
  });
  it("the popover names the code, the status and who sets it; only the Owner gets the Settings link", () => {
    const link = (f: string, h: string) => f + ".dc.html" + h;
    const p = settingPopover(row, false, "", false, link);
    expect(p).toMatchObject({ id: "CLK-10", status: "Unset", who: "Carson", holds: "the price-hold date on a quote", href: "Settings.dc.html#set-CLK-10", owner: false });
    expect(settingPopover({ ...row, id: null }, true, "", true, link)).toMatchObject({ id: "no code", status: "Set", holds: "Nothing here. This setting holds nothing back.", href: "Settings.dc.html#paperwork" });
  });
});

describe("K2 panel states: the old state panel's five kinds; unknown, not 0, while not ready", () => {
  it("reuses the old state panel's kinds and its live region", () => {
    expect(STATE_KINDS).toBe(OLD_KINDS);
    expect(STATE_KINDS).toEqual(["first-use", "loading", "unavailable", "offline", "permission"]);
    expect(panelOf("loading", false)).toMatchObject({ loading: true, kind: "loading", role: "status", busy: true });
    expect(stateLive("loading")).toEqual({ role: "status", busy: true });
    expect(panelOf("unavailable", false)).toMatchObject({ unavailable: true, kind: "unavailable", role: "alert" });
    expect(panelOf("first use", true)).toMatchObject({ first: true, offline: true, kind: "first-use" });
  });
  it("a count is a number only when the list is ready", () => {
    expect(count(panelOf("ready", false), 0)).toBe(0);
    for (const s of ["loading", "unavailable", "first use"] as const) expect(count(panelOf(s, false), 12)).toBe("unknown");
    expect(count(panelOf("ready", false), null)).toBe("unknown");
  });
  it("the sample's Retry shows loading at once, ends after 900 ms, and a second press does nothing", () => {
    const seen: (string | null)[] = [];
    const r = new PanelRetry((s) => seen.push(s));
    const done = vi.fn();
    r.retry(done);
    r.retry(done);
    expect(seen).toEqual(["loading"]);
    vi.advanceTimersByTime(RETRY_MS);
    // The end is null: the page's own state decides what shows next, never "ready" on Retry's say.
    expect(seen).toEqual(["loading", null]);
    expect(done).toHaveBeenCalledOnce();
    r.retry();
    vi.advanceTimersByTime(RETRY_MS);
    expect(seen).toEqual(["loading", null, "loading", null]);
    expect(count(panelOf("unavailable", false, null), 0)).toBe("unknown");
  });
});

describe("K3 connection: offline, nothing is saved unless it queues on the phone", () => {
  it("refuses a save that needs the server, and says nothing was saved", () => {
    expect(offlineSave("Recording a work day", true, false)).toEqual({ q: false, line: "Recording a work day needs a connection. Nothing was saved." });
    expect(offlineSave("Recording a site review", true, true)).toEqual({ q: true, line: OFFLINE.queued });
    expect(offlineSave("Recording a work day", false, false)).toBeNull();
    expect(OFFLINE.queued).not.toMatch(/\bsent\b(?! once)/);
  });
});

describe("K4 stale edit: the first stale Save writes nothing", () => {
  it("alerts once, then the person's choice lets the next Save through", () => {
    const write = vi.fn();
    const alert = vi.fn();
    expect(guardSave({ stale: false, staleOk: false }, true, null, write, alert)).toBe("stale");
    expect(write).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledOnce();
    expect(guardSave({ ...keepMine() }, true, null, write, alert)).toBe("saved");
    expect(write).toHaveBeenCalledOnce();
    expect(reloadLatest({ text: "on file" })).toEqual({ stale: false, staleOk: true, fields: { text: "on file" }, dirty: false });
    expect(guardSave({ stale: false, staleOk: true }, false, { q: false, line: "x" }, write, alert)).toBe("refused");
    expect(write).toHaveBeenCalledOnce();
  });
});

describe("K5 one create per tap: a second press of a create button does nothing", () => {
  it("runs the action once, after the busy time, however often it is pressed", () => {
    const s = busyStore();
    const g = new OncePerTap(s);
    const create = vi.fn();
    expect(g.run(create)).toBe(true);
    expect(s.get()).toBe(true);
    expect(g.run(create)).toBe(false);
    expect(g.run(create)).toBe(false);
    vi.advanceTimersByTime(BUSY_MS);
    expect(create).toHaveBeenCalledOnce();
    expect(s.get()).toBe(false);
    expect(g.run(create)).toBe(true);
  });
  it("a sheet that closes while busy runs nothing", () => {
    const s = busyStore();
    const g = new OncePerTap(s);
    const create = vi.fn();
    g.run(create);
    g.cancel();
    vi.advanceTimersByTime(BUSY_MS * 2);
    expect(create).not.toHaveBeenCalled();
  });
  it("a busy flag the screen cleared itself (its sheet closed, no cancel) runs nothing, and the next press is taken", () => {
    const s = busyStore();
    const g = new OncePerTap(s);
    const create = vi.fn();
    expect(g.run(create)).toBe(true);
    s.set(false);
    vi.advanceTimersByTime(BUSY_MS * 2);
    expect(create).not.toHaveBeenCalled();
    expect(s.get()).toBe(false);
    expect(g.run(create)).toBe(true);
    vi.advanceTimersByTime(BUSY_MS);
    expect(create).toHaveBeenCalledOnce();
  });
});

describe("K5 on real data: busy until the request settles, with no fixed wait", () => {
  it("a second press while the request is out does nothing; the next press after it settles runs", async () => {
    const seen: boolean[] = [];
    const g = new OnceGate((b) => seen.push(b));
    let finish!: () => void;
    const create = vi.fn(() => new Promise<void>((r) => (finish = r)));
    expect(g.press(create)).toBe(true);
    expect(create).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(BUSY_MS * 10);
    expect(g.press(create)).toBe(false);
    expect(g.isBusy).toBe(true);
    expect(create).toHaveBeenCalledOnce();
    finish();
    await vi.waitFor(() => expect(g.isBusy).toBe(false));
    expect(seen).toEqual([true, false]);
    expect(g.press(() => Promise.reject(new Error("refused")))).toBe(true);
    await vi.waitFor(() => expect(g.isBusy).toBe(false));
    expect(g.press(create)).toBe(true);
  });
});

describe("K6 reason dialog: a reason is required", () => {
  it("without a list, Confirm needs words", () => {
    const ask = reasonAsk({ title: "Decline the booking request", label: "Reason for declining", confirm: "Decline" });
    expect(reasonErrors(ask, { text: "" })).toEqual({ text: "Enter a reason." });
    expect(reasonErrors(ask, { text: "   " })).toEqual({ text: "Enter a reason." });
    expect(reasonErrors(ask, { text: "Double booked" })).toEqual({});
  });
  it("with a list, a reason must be chosen, and Other needs words", () => {
    const ask = reasonAsk({ title: "Retire job", list: ["Went with another roofer", "Other"] });
    expect(reasonErrors(ask, {})).toEqual({ list: "Choose a reason." });
    expect(reasonErrors(ask, { list: "Other" })).toEqual({ text: "Say what happened." });
    expect(reasonErrors(ask, { list: "Went with another roofer" })).toEqual({});
    expect(reasonView(ask, { list: "Other" }, () => () => {}).label).toBe("What happened");
    expect(reasonView(ask, { list: "Went with another roofer" }, () => () => {}).label).toBe("Note (optional)");
  });
  it("keeps at most 500 characters", () => {
    expect(reasonGiven({ text: "x".repeat(600) }).text).toHaveLength(REASON_MAX);
    expect(reasonView(reasonAsk({ title: "t" }), { text: "x".repeat(500) }, () => () => {})).toMatchObject({ count: "500 / 500", full: true });
  });
});

describe("K7 evidence sheet: nothing is recorded without the file, how it came back and when", () => {
  it("names what is missing", () => {
    expect(evidenceErrors({})).toEqual({ file: "Choose the signed file first.", came: "Choose how it came back.", when: "Enter the date and time, like Nov 14, 10:12 am." });
    expect(evidenceErrors({ file: { name: "q.pdf", sizeText: "1 KB" }, came: "Signed PDF returned", when: "Nov 14, 10:12 am" })).toEqual({});
  });
  it("refuses another type, a file over 50 MB and another version's file", () => {
    expect(evidenceFile({ name: "q.docx", type: "application/msword", size: 10 }).error).toBe("This file type is not accepted.");
    expect(evidenceFile({ name: "q.pdf", type: "application/pdf", size: 51 * 1048576 }).error).toBe("This file is larger than 50 MB.");
    expect(evidenceFile({ name: "quote v2.pdf", type: "application/pdf", size: 2048 }, 1).error).toBe("This file does not match this version.");
    expect(evidenceFile({ name: "quote v1.pdf", type: "application/pdf", size: 2048 }, 1)).toEqual({ file: { name: "quote v1.pdf", sizeText: "2 KB" }, error: "" });
    expect(evidenceView(null, {}, false).fileName).toBe("No file chosen");
  });
});

describe("K8 send sheet: unknown consent stops a send; a document goes once per opening", () => {
  const pat: Contact = { name: "A Customer", phone: "(605) 555-0100", email: "a@example.com", consent: { call: "yes", text: "unknown", email: "yes" }, erecords: "agreed Nov 12 by email" };
  it("reaches only on a channel with consent yes and electronic records for that path", () => {
    expect(reaches(pat, "email")).toBe(true);
    expect(reaches(pat, "text")).toBe(false);
    expect(whyNot([pat], "text")).toBe("No consent to text on file for A Customer.");
    expect(whyNot([{ ...pat, phone: null }], "text")).toBe("No phone on file for A Customer.");
    expect(whyNot([{ ...pat, consent: { text: "yes" } }], "text")).toBe("No consent to electronic records by text on file for A Customer.");
    expect(mask(pat.phone, "phone")).toBe("(605) •••-0100");
    expect(mask(pat.email, "email")).toBe("a•••@example.com");
  });
  it("unknown consent stops a send even with electronic records agreed on that path", () => {
    const sam: Contact = { name: "B Customer", phone: "(605) 555-0101", email: null, consent: { call: "yes", text: "unknown", email: "unknown" }, erecords: "agreed Nov 12 by text" };
    expect(reaches(sam, "text")).toBe(false);
    expect(whyNot([sam], "text")).toBe("No consent to text on file for B Customer.");
    expect(reaches({ ...sam, consent: { text: "no" } }, "text")).toBe(false);
    expect(reaches({ ...sam, consent: { text: "yes" } }, "text")).toBe(true);
    expect(whyNot([{ ...sam, consent: { text: "yes" } }], "text")).toBe("");
  });
  it("the hand-off needs that channel's consent yes; paper needs none", () => {
    for (const v of ["unknown", "no", undefined]) {
      expect(handConsent({ consent: { text: v, email: v } }, "Text from my phone")).toEqual({ ok: false, t: "No consent to text on file. Choose another channel." });
      expect(handConsent({ consent: { text: v, email: v } }, "Email from my mailbox")).toEqual({ ok: false, t: "No consent to email on file. Choose another channel." });
      expect(handConsent({ consent: { text: v, email: v } }, "Paper, in person")).toEqual({ ok: true, t: "Paper in person needs no consent" });
    }
    expect(handConsent({ consent: { text: "yes" } }, "Text from my phone")).toEqual({ ok: true, t: "Consent to text on file" });
    expect(handConsent({ consent: { email: "yes" } }, "Email from my mailbox")).toEqual({ ok: true, t: "Consent to email on file" });
  });
  it("a second press of Send does nothing once this sheet has sent", () => {
    const o = { shut: "", offline: false, app: true, noMail: false, sent: false };
    expect(maySend(o)).toBe(true);
    expect(maySend({ ...o, sent: true })).toBe(false);
    expect(maySend({ ...o, offline: true })).toBe(false);
    expect(maySend({ ...o, noMail: true })).toBe(false);
    expect(maySend({ ...o, shut: "Customer documents go out from the office." })).toBe(false);
  });
  it("the record line puts the day before a bare clock time only; a typed date and time stays as typed", () => {
    const row = { note: "Sent 10:14 am", channel: "Email from my mailbox", at: "10:14 am" };
    expect(recordLine(row, "Carson", "Nov 14")).toBe("Handed over by email by Carson, Nov 14, 10:14 am");
    expect(recordLine({ ...row, channel: "Email from the app" }, "Carson", "Nov 14")).toBe("Sent by email by Carson, Nov 14, 10:14 am");
    expect(recordLine({ ...row, channel: "Text from my phone", at: "11/12 4:30 pm" }, "Carson", "Nov 14")).toBe("Handed over by text by Carson, 11/12 4:30 pm");
    expect(recordLine({ ...row, channel: "Paper, in person", at: "Fri 4:30 pm" }, "Carson", "Nov 14")).toBe("Handed over in person by Carson, Fri 4:30 pm");
    expect(recordLine({ ...row, at: "11/12/2026 16:30" }, "Carson", "Nov 14")).toBe("Handed over by email by Carson, 11/12/2026 16:30");
    // A note that names the path, the sender and the time already; no sender; no time: the note as written.
    expect(recordLine({ ...row, note: "Sent by email by Gabe, Nov 14, 10:42 am" }, "Carson", "Nov 14")).toBe("Sent by email by Gabe, Nov 14, 10:42 am");
    expect(recordLine(row, null, "Nov 14")).toBe("Sent 10:14 am");
    expect(recordLine({ ...row, at: "" }, "Carson", "Nov 14")).toBe("Sent 10:14 am");
    for (const t of ["10:14 am", "4 pm", "4:30 P.M.", "16:30"]) expect(isClockTime(t), t).toBe(true);
    for (const t of ["11/12 4:30 pm", "Fri 4:30 pm", "Nov 12, 4:30 pm", "12 Nov 4 pm", "4:30 pm Fri"]) expect(isClockTime(t), t).toBe(false);
  });
  it("needs the link's last day as a date", () => {
    expect(untilCheck("")).toEqual({ ok: false, t: "Enter the link’s last day." });
    expect(untilCheck("soon").ok).toBe(false);
    expect(untilCheck("Nov 30, 2026")).toEqual({ ok: true, t: "The link works until the end of Nov 30, 2026" });
  });
  it("the General contractor reads delivery rows only; only the Owner withdraws a link", () => {
    expect(rowSteps({ status: "Queued" }, { gc: true, owner: false })).toMatchObject({ step1: false, step2: false, failed: false, canWithdraw: false });
    expect(rowSteps({ status: "Sent", link: true }, { gc: false, owner: true }).canWithdraw).toBe(true);
    expect(rowSteps({ status: "Sent", link: true }, { gc: false, owner: false }).canWithdraw).toBe(false);
  });
});

describe("K9 photo tile: a photo is never called uploaded before it is", () => {
  it("words each state as it is; offline an upload fails and keeps the photo", () => {
    expect(TILE_ORDER.map((s) => tileView({ subject: "front", state: s }, true, 40).word)).toEqual(["On this phone", "Uploading 40%", "Uploaded", "Backed up", "Failed", "The company photo limit is reached. This photo stays on this phone."]);
    // The progress is the upload's own: none typed in the kit, unknown progress gives no percent, a read one is kept to 0 to 100.
    expect(tileView({ subject: "front", state: "uploading" }, true).word).toBe("Uploading");
    expect(tileView({ subject: "front", state: "uploading" }, true, 72.4)).toMatchObject({ word: "Uploading 72%", aria: "Photo: front. Uploading 72%. Open the photo" });
    expect([tileWord("uploading", NaN), tileWord("uploading", 130), tileWord("uploading", -5), tileWord("uploaded", 40)]).toEqual(["Uploading", "Uploading 100%", "Uploading 0%", "Uploaded"]);
    expect(tileView({ subject: "front", state: "phone" }, true)).toMatchObject({ upload: true, failedAct: false });
    expect(tileView({ subject: "front", state: "failed" }, false)).toMatchObject({ upload: false, failedAct: false, failed: true });
    const seen: string[] = [];
    upload(true, (s) => seen.push(s), () => {});
    expect(seen).toEqual(["failed"]);
    upload(false, (s) => seen.push(s), () => {});
    expect(seen).toEqual(["failed", "uploading"]);
  });
});

describe("K10 data labels: only measured or entered figures reach the customer; unknown is not 0", () => {
  it("keeps draft, inferred and illustrative figures internal", () => {
    expect(Object.entries(LABELS).filter(([, l]) => !l.internal).map(([k]) => k)).toEqual(["measured", "entered"]);
    expect(onCustomerDocument("draft")).toBe(false);
    const rows = [{ source: "measured" as const }, { source: "inferred" as const }, { source: "entered" as const }, { source: "illustrative" as const }];
    expect(customerFigures(rows).map((r) => r.source)).toEqual(["measured", "entered"]);
    expect(labelled(null, "measured", (n: number) => n.toFixed(2) + " squares")).toMatchObject({ text: "unknown", label: "measured" });
    expect(labelled(2140, "draft", (n) => n + " sq ft footprint")).toMatchObject({ label: "draft · internal only", valueCls: "kit-val is-draft" });
  });
  it("each label's words and classes are the ones the shell template's kit index draws", () => {
    const html = renderToStaticMarkup(createElement(DcHost, { file: "_Shell", Logic: ShellLogic as unknown as LogicClass, screen: ShellScreen.default, props: boardProps(ShellScreen.meta, { viewAs: "owner" }) }));
    for (const [s, l] of Object.entries(LABELS) as [Source, (typeof LABELS)[Source]][]) {
      const lab = `<span class="${l.cls}">${l.word}</span>`;
      expect(html, s).toContain(lab);
      const vc = valueClass(s);
      if (vc) expect(html, s).toMatch(new RegExp(`<span class="${vc}">[^<]*${lab}`));
    }
    expect(html).toContain("Illustrative. Not a measurement.");
  });
});

describe("K11 popups: one at a time, and typing is not lost without the question", () => {
  it("opening a second popup closes the first; closing a sheet with typing asks first", () => {
    const st = popStore();
    const m = new PopupManager(st);
    expect(POPUP_IDS).toContain("P-07");
    m.open("P-07", null);
    m.open("P-06", null);
    expect(st.st.open).toBe("P-06");
    m.open("P-03a", null);
    st.set({ dirty: true });
    m.close();
    expect(st.st.ask).toBe(true);
    expect(st.st.open).toBe("P-03a");
  });
});

describe("K12 job address: an unknown job falls back to the page's own", () => {
  it("reads and writes the hash", () => {
    const known = (id: string) => id === "P-1036" || id === "P-1039";
    expect(readJobHash("#job=P-1036&tab=quote&open=P-31&s=track", known, "P-1039")).toMatchObject({ job: "P-1036", tab: "quote", open: "P-31", s: "track" });
    expect(readJobHash("#job=P-9999", known, "P-1039").job).toBe("P-1039");
    expect(readJobHash("#job=%E0%A4%A", known, "P-1039").job).toBe("P-1039");
    expect(jobHash({ job: "P-1036", tab: "quote" })).toBe("#job=P-1036&tab=quote");
  });
});

describe("K13 toast: Undo only on reversible actions", () => {
  it("a reversible action offers Undo for six seconds; a recorded fact never offers Undo", () => {
    const st = popStore();
    const t = new ToastCore(st);
    const undo = vi.fn();
    t.show("Filter cleared", undo);
    expect(st.st.toast).toMatchObject({ text: "Filter cleared", undo: true, ms: 6000 });
    t.show("Deposit for P-1036", undo, true);
    expect(st.st.toast).toMatchObject({ text: "Recorded · Deposit for P-1036", undo: false, ms: 4000 });
    expect(t.undo).toBeNull();
    (t.values().shToastUndoDo as () => void)();
    expect(undo).not.toHaveBeenCalled();
  });
});

describe("K14 next P-number: looking takes nothing; a number is given once", () => {
  it("peeks without taking, takes once, and starts at P-1001", () => {
    const c = new NumberCounter();
    expect(FIRST_NUMBER).toBe(1001);
    expect(c.peek()).toBe("P-1001");
    expect(c.peek()).toBe("P-1001");
    expect(c.take()).toBe("P-1001");
    expect(c.take()).toBe("P-1002");
    expect(new NumberCounter(0).peek()).toBe("P-1001");
    expect(nextLine("P-1048")).toBe("P-1048 is the next number. Taking it is up to the sheet that files a job.");
    expect(nextNumberLine(null)).toBe("unknown");
    expect(nextNumberLine(0)).toBe("unknown");
  });
  it("peeks and takes as the sample registry's counter does", () => {
    // The registry's counter lives in browser storage (its story facts): a storage in memory here.
    const m = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
    const next = nextP as (take?: boolean) => string;
    const c = new NumberCounter(Number(next().slice(2)));
    expect(c.peek()).toBe(next());
    expect(c.take()).toBe(next(true));
    expect(c.peek()).toBe(next());
    expect(c.take()).toBe(next(true));
    vi.unstubAllGlobals();
  });
});

describe("K15 role gate: no access shows the permission panel alone", () => {
  it("denies a none cell, and the General contractor a phone he is not offered", () => {
    expect(pageGate({ area: "reports", cell: "none", gc: false, title: "Reports", owner: "Carson" })).toMatchObject({ ok: false, title: "Reports are for the Owner." });
    expect(pageGate({ area: "settings", cell: "none", gc: false, title: "Settings", owner: "Carson" })).toMatchObject({ denied: true, title: "This view is for the Owner", text: "Carson opens this view. Your own work is on the Dashboard." });
    expect(pageGate({ area: "field", cell: "read", gc: true, title: "Sales phone", owner: "Carson" })).toMatchObject({ denied: true, title: "The sales phone is not offered to the General contractor.", text: "Your own work is on the Dashboard." });
    expect(pageGate({ area: "pipeline", cell: "read", gc: true, title: "Pipeline", owner: "Carson" }).ok).toBe(true);
    expect(pageGate({ area: null, cell: null, gc: false, title: "Page title", owner: "Carson" }).ok).toBe(true);
    for (const cell of ["do", "read", "own", "word"] as const) expect(pageGate({ area: "pipeline", cell, gc: false, title: "Pipeline", owner: "Carson" }).ok).toBe(true);
    // A cell the screen does not know is no access, as the role helper words it; only null (no area row) is open.
    for (const cell of ["bogus", "", "DO", undefined] as unknown as Cell[]) expect(pageGate({ area: "reports", cell, gc: false, title: "Reports", owner: "Carson" })).toMatchObject({ ok: false, denied: true });
    // The sentence names the company's own Owner, as passed; without a name it says "The Owner".
    expect(pageGate({ area: "settings", cell: "none", gc: false, title: "Settings", owner: "Dana" }).text).toBe("Dana opens this view. Your own work is on the Dashboard.");
    expect(pageGate({ area: "settings", cell: "none", gc: false, title: "Settings", owner: null }).text).toBe("The Owner opens this view. Your own work is on the Dashboard.");
    expect(cellWords("word")).toBe("sees words, never amounts");
    expect(cellWords("bogus")).toBe("no access");
  });
});

describe("K16 paper sheet: a paper without a number says so", () => {
  it("never prints a made-up or zero number", () => {
    expect(numberLine({ title: "Quote" })).toBe("Quote number: not assigned");
    expect(numberLine({ title: "QUOTE: v2", number: "Number: Q-1041-2" })).toBe("Quote number: Q-1041-2");
    expect(numberLine({})).toBe("Number: not assigned");
    expect(numberLine({ number: "Number: not assigned" })).toBe("Number: not assigned");
    expect(numberLine({ spanish: true })).toBe("Número: sin asignar");
    noZero(numberLine({ title: "Contract" }));
  });
});

describe("K17 map base: the view stays on the map", () => {
  it("zooms between the three levels and pans inside the drawing", () => {
    const v = { z: 0, cx: 520, cy: 520, cur: "b-1" };
    expect(zoomTo(v, 5)).toMatchObject({ z: 2, cur: "b-1" });
    expect(zoomTo(v, -1)).toMatchObject({ z: 0, cur: null });
    expect(zoomTo(v, 1, 2000, -5)).toMatchObject({ cx: 1000, cy: 0 });
    expect(dragTo({ cx: 10, cy: 10 }, 500, 500, 1)).toEqual({ cx: 0, cy: 0, msg: "" });
    expect(panBy({ cx: 500, cy: 500 }, "ArrowRight", 100, 100)).toEqual({ cx: 515, cy: 500, msg: "" });
    expect(isDrag(3, 3)).toBe(false);
    expect(isDrag(3, 4)).toBe(true);
    expect(inViewOrder([{ id: "c", x: 50, y: 20 }, { id: "a", x: 10, y: 10 }, { id: "out", x: 500, y: 5 }, { id: "b", x: 40, y: 10 }], { x0: 0, y0: 0, uw: 100, uh: 100 }).map((b) => b.id)).toEqual(["a", "b", "c"]);
    expect(panBy({ cx: 500, cy: 500 }, "x", 100, 100)).toBeNull();
    expect(stepBuilding([{ id: "a" }, { id: "b" }], "b", "ArrowDown")).toBe("a");
    expect(stepBuilding([{ id: "a" }, { id: "b" }], null, "ArrowUp")).toBe("b");
  });
  it("a zoom clears the status message, as the design's kitMapZoom does", () => {
    expect(zoomTo({ z: 1, cx: 520, cy: 520, cur: null, msg: "Press an arrow key to pick a building first." }, 0)).toMatchObject({ z: 0, msg: "" });
  });
});

describe("the project frame: the track, the due chip and the context buttons", () => {
  const steps = STEPS as { id: string; name: string; color: string }[];
  it("words each step for the job's step now", () => {
    const at = steps.findIndex((s) => s.id === "quote");
    const words = steps.map((_s, i) => trackWord(steps, i, "quote").word);
    expect(words[at]).toBe("Here now");
    expect(words[at - 1]).toBe("Done");
    expect(words[at + 1]).toBe("Next");
    expect(words[steps.findIndex((s) => s.id === "lost-dead")]).toBe("Exit");
    const lost = steps.map((_s, i) => trackWord(steps, i, "lost-dead").word);
    expect(lost.filter((w) => w === "Done" || w === "Next")).toEqual([]);
  });
  it("a next action without a due date is unknown, never zero", () => {
    expect(dueChip("")).toEqual({ text: "unknown", cls: "kit-due is-unk" });
    expect(dueChip("today")).toEqual({ text: "Due today", cls: "kit-due" });
    expect(dueChip("now")).toEqual({ text: "Due now", cls: "kit-due is-ov" });
    expect(accountable(null)).toEqual({ who: "Not assigned", init: "?" });
  });
  it("keeps two context buttons; an off one does nothing; tabs mark the current one", () => {
    const go = vi.fn();
    const a = frameActions([{ label: "A", go, off: true, why: "Not yet" }, { label: "B", href: "x" }, { label: "C" }]);
    expect(a).toHaveLength(2);
    expect(a[0]).toMatchObject({ pri: "sv-btn sv-pri sv-f", off: true, why: "Not yet" });
    a[0]!.go();
    expect(go).not.toHaveBeenCalled();
    expect(frameTab({ id: "quote", label: "Quote", href: "q" }, "quote", ["quote"])).toEqual({ label: "Quote", href: "q", cur: "page", dot: true, aria: "Quote, something here waits on you" });
  });
});
