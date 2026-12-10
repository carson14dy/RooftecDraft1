import { parseDue, parseQuickTask, type IsoDay } from "@rooftec/domain";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { Kit } from "../../ui/generated/_shell/Kit";
import { useReasonDialog, type ReasonAsk } from "../../kit/ReasonDialog";
import { ApiError } from "../../lib/api";
import { useViewer } from "../../lib/viewer";
import { useOnline } from "../../shell/hooks";
import { useOffice } from "../../shell/office-context";
import { PageAfter, Page } from "../../ui/generated/_pages/Tools";
import { acceptBooking, bookingContact, cancelEvent, confirmEvent, createNote, createTask, declineBooking, fileInquiry, loadActivity, loadCalendar, loadMoreActivity, loadTools, loadWebsite, markDone, reopenTask, saveNote, setTypeAllowed, type ToolsLoad } from "./client";
import { afterFailedSave, keepaliveFits, NO_TOOLS_UI, TOOLS_UNDRAWN, toolOf, toolsValues, type ActivityData, type BookingRecord, type CalEvent, type CalendarData, type Pop, type TaskRecord, type ToolsActions, type ToolsUi, type WebsiteData } from "./values";

// Tools, Notes and Tasks (A21): the third live office page, built on A49's pattern. It sits inside the office layout, reads the frame
// bag and the one popup manager through useOffice(), reads and writes through app/pages/tools/client.ts (the same client the shell
// rail uses), and fetches again after each write. The values the generated board reads come from app/pages/tools/values.ts.
//
// A note's body is plain text (the engine stores plain text with #P-n tokens): it is set with textContent and read with innerText,
// never as HTML. The formatting buttons that could not persist are hidden by DOM (by place, never by label: Español rewrites labels),
// as A49 makes #pg-f-eff read only.

const EMPTY: ToolsLoad = { state: "loading", notes: [], tasks: [], today: "", defaultListId: null, lists: [], jobs: [] };
const SAVE_MS = 700;
const CONFLICT = "This note changed somewhere else. Your last edit was not saved, and the note now shows the saved version.";
const FAILED = "Could not save. Check the connection and try again.";
const OFFLINE_ADD = "Adding a task needs a connection. Nothing was saved.";
const RETRY_MS = 5000;
/** A save that failed for a reason that may pass (no answer, a server fault, a busy server, a lapsed session) is kept and tried again. */
const retryable = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 401 || e.status === 408 || e.status === 429;

const NOT_SAVED = "Your last note edit is not saved yet. It is kept and will be tried again when you open Notes.";

// Unsaved note edits and the revision each was made on live here, outside the component, so they outlive the page: an edit that could
// not be sent as the page went is picked up by the next ToolsPage (which draws it over the server's text and tries again). A stale
// revision is still refused with a 409 and said, never overwritten. Kept for one person only: another sign-in starts clean.
type NotePatch = { title?: string; body?: string; projectId?: string | null };
const pendingDirty: Record<string, NotePatch> = {};
const pendingRevs: Record<string, number> = {};
let pendingOwner: string | null = null;
/** The mounted page's "pick up what is waiting", or null while none is mounted. */
let pickUp: (() => void) | null = null;
function ownPending(userId: string): Record<string, NotePatch> {
  if (pendingOwner !== userId) {
    for (const k of Object.keys(pendingDirty)) delete pendingDirty[k];
    for (const k of Object.keys(pendingRevs)) delete pendingRevs[k];
    pendingOwner = userId;
  }
  return pendingDirty;
}

// The Calendar (A22): parts of the pinned markup the live page does not draw, found by their place and never by their label (in Español
// the words walk rewrites every label). Page root: the sample date line under the title ("Saturday, November 14 · 10:12 am Central"), the
// booking card's third button (Reschedule: the move sheet P-76 is not live), "public booking page" (the Types card's sub line) and
// "Central time · 15 min buffer" (the Availability card's sub line: no hole carries the company's zone, and the 15 minute buffer is not
// the engine's). The event popover (drawn outside the root): "Times are Central." (the When line already names the company's zone).
const CAL_UNDRAWN = [
  ".pg-head > p",
  '[data-s="bookings"] > .pg-acts > .sv-btn:nth-child(3)',
  '[data-s="types"] > .sv-hdr > .sv-sub',
  '[data-s="availability"] > .sv-hdr > .sv-sub',
] as const;
const CAL_POP_UNDRAWN = ["#pg-ev > .kit-muted:last-child"] as const;
// Activity and Website (A23): what the live page does not draw, by place. The markup draws a needs row's Open link and Retry button for every row:
// Retry has no engine (nothing retries a failed send or upload from here), so it is always hidden; Open and "View job" lead to the job and are hidden
// for a row with no job (their href is empty). The detail card's helper lines ("Replies, approvals and clock details open from the row." and the
// Needs attention card's list of what it holds: the daily price check and backup notices are not in the feed) claim what the page does not do, so
// they are hidden; their headings stay. Everything else the design draws on Website sits inside pgSiteOn, which stays false (no visit rows).
const ACT_UNDRAWN = [".pg-need .pg-nrow2 .pg-acts > button.kit-act", ".pg-detail > .kit-panel > p"] as const;
const ACT_NEEDS_JOB = [".pg-need .pg-nrow2 .pg-acts > a.kit-act", ".pg-detail .pg-acts > a.kit-act"] as const;
const COPIED_MS = 3000;
const MORE_FAILED = "Could not load older activity. Check the connection and try again.";
const FILE_DOWN = "Could not file this request. Check the connection and try again.";
const OFFLINE_CAL = "This needs a connection. Nothing was saved.";
const NO_CONTACT = "Could not read the booking contact.";
const CAL_DOWN = "Could not save. Check the connection and try again.";

/** What the reason sheet (K6) is for: cancelling an appointment, or declining a booking request. */
type ReasonFor = { kind: "cancel"; event: CalEvent } | { kind: "decline"; booking: BookingRecord };

/**
 * The live reason dialog (K6, app/kit/ReasonDialog.ts) drawn with the kit's markup. A new one is mounted for each opening, so the
 * words typed for one request are never there for the next. `done` throws when the engine refuses: the sheet stays open and says why.
 */
function ReasonSheet({ values, ask, closeAria, offline, done }: { values: Record<string, any>; ask: ReasonAsk; closeAria: string; offline: boolean; done: (text: string) => Promise<void> }) {
  const [msg, setMsg] = useState("");
  const d = useReasonDialog(ask, async (_reason, text) => {
    setMsg("");
    try {
      await done(text);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : CAL_DOWN);
    }
  });
  useEffect(() => {
    if (d.focus === "text") document.getElementById("kit-f-text")?.focus();
  }, [d.focus, d.errors]);
  const bad = (k: "list" | "text") => (d.errors[k] ? "true" : "false");
  const v: Record<string, any> = {
    ...values,
    kitSheetK: true, kitSheetS: false, kitSheetId: "K6", kitSheetTitle: ask.title, kitSheetW: "width:420px", kitCloseAria: closeAria,
    kitOn: { K6: true }, kitR: d.view, kitF: d.fields, kitStale: false,
    kitIn: { text: (e?: { target?: { value?: string } }) => d.type(e?.target?.value ?? "") },
    kitErr: d.errors, kitBad: { text: bad("text"), list: bad("list") }, kitMsg: msg,
    kitRConfirm: () => void d.confirm(), kitOffHold: d.busy || offline,
  };
  return <>{Kit(v)}</>;
}

const jobKey = (n: string) => String(Number(n.replace(/\D/g, "")));
/** A day, YYYY-MM-DD, moved by whole days (UTC day arithmetic: no clock, no zone). */
const shiftDay = (iso: string, n: number): string => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
};

export function ToolsPage() {
  const { bag, m } = useOffice();
  const viewer = useViewer();
  const online = useOnline();
  const navigate = useNavigate();
  const params = useParams();
  const [search] = useSearchParams();
  const tool = toolOf(params.tool);
  const noteParam = search.get("note");

  const [data, setData] = useState<ToolsLoad>(EMPTY);
  const [cal, setCal] = useState<CalendarData | undefined>(undefined);
  const [activity, setActivity] = useState<ActivityData | undefined>(undefined);
  const [website, setWebsite] = useState<WebsiteData | undefined>(undefined);
  const [reason, setReason] = useState<ReasonFor | null>(null);
  // A Calendar write and the read that follows it are one step: until it ends, Accept, Decline and Confirm are held (a second press
  // would quote the revision just used, or answer the request that is already answered).
  // The hold is in the handlers only: pgOff stays for a real loss of connection (its markup says "needs a connection", false during a write).
  const [calBusy, setCalBusy] = useState(false);
  const calBusyRef = useRef(false);
  const hold = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (calBusyRef.current) return undefined;
    calBusyRef.current = true;
    setCalBusy(true);
    try {
      return await fn();
    } finally {
      calBusyRef.current = false;
      setCalBusy(false);
    }
  };
  const toolRef = useRef(tool);
  toolRef.current = tool;
  // The shown week: "this" asks the engine for its default (this week in the company's zone); "next" is that week's Sunday plus seven days.
  const week = useRef<{ which: "this" | "next"; thisFrom: string | null }>({ which: "this", thisFrom: null });
  const [tries, setTries] = useState(0);
  const [ui, setUi] = useState<ToolsUi>(() => {
    // Titles typed on a page that has gone and not yet saved are drawn again.
    const titles: Record<string, string> = {};
    for (const [id, p] of Object.entries(ownPending(viewer.userId))) if (p.title !== undefined) titles[id] = p.title;
    return { ...NO_TOOLS_UI, noteId: noteParam, titles };
  });
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const root = useRef<HTMLDivElement | null>(null);
  const after = useRef<HTMLDivElement | null>(null);

  const calRef = useRef(cal);
  calRef.current = cal;
  const activityRef = useRef(activity);
  activityRef.current = activity;
  const websiteRef = useRef(website);
  websiteRef.current = website;
  const moreBusy = useRef(false);
  const fileBusy = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  const dataRef = useRef(data);
  dataRef.current = data;
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const toast = (t: string, undo?: () => void) => m.toast.show(t, undo ?? null);

  // Every read takes a number; only the newest answer is drawn, so a slower older read never overwrites a newer one. The last
  // good read is kept (not drawn) so a note's revision is still known while a later read is unavailable.
  const seq = useRef(0);
  const lastGood = useRef<ToolsLoad | null>(null);
  const actReading = useRef(0); // the number of the Activity read that is pending, or 0: older rows are not paged meanwhile
  const refresh = useCallback(async (filter?: string) => {
    const mine = ++seq.current;
    if (toolRef.current === "inbox") {
      actReading.current = mine;
      const a = await loadActivity(filter ?? uiRef.current.actFilter ?? "all");
      if (actReading.current === mine) actReading.current = 0;
      if (mine === seq.current) setActivity(a);
      return;
    }
    if (toolRef.current === "stats") {
      const w = await loadWebsite();
      if (mine === seq.current) setWebsite(w);
      return;
    }
    if (toolRef.current === "cal") {
      const w = week.current;
      const next = w.which === "next" && w.thisFrom ? { from: shiftDay(w.thisFrom, 7), to: shiftDay(w.thisFrom, 13) } : undefined;
      const c = await loadCalendar(next);
      if (mine !== seq.current) return;
      // Today and the week's start are the engine's; the next week is counted from this week's first day.
      if (c.feed && !next) week.current = { which: "this", thisFrom: c.feed.from };
      setCal(c);
      return;
    }
    const d = await loadTools();
    if (mine !== seq.current) return;
    if (d.state === "ready") lastGood.current = d;
    setData(d);
  }, []);
  useEffect(() => {
    void refresh();
  }, [tries, tool, refresh]);

  // A search result opens its note: /tools/notes?note=<id>.
  useEffect(() => {
    if (noteParam) setUi((u) => (u.noteId === noteParam ? u : { ...u, noteId: noteParam }));
  }, [noteParam]);

  // ---- the selected note, as the values builder reads it
  const sel = data.notes.find((n) => n.id === ui.noteId) ?? data.notes[0] ?? null;
  const selRef = useRef(sel);
  selRef.current = sel;

  // ---- saving a note: title and body wait together, one revision-checked PATCH at a time
  const dirty = useRef(pendingDirty);
  const revs = useRef(pendingRevs);
  const busy = useRef(false);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const leaving = useRef(false);
  const gone = useRef(false);
  const warned = useRef(false);

  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    const keep = leaving.current; // the page is going: the saves must outlive it (fetch keepalive)
    let wrote = false;
    const failed = new Set<string>();
    try {
      for (const id of Object.keys(dirty.current)) {
        const patch = dirty.current[id]!;
        delete dirty.current[id];
        // What could not be saved goes back under anything typed since, and is tried again; it is never dropped.
        const restore = () => {
          dirty.current[id] = { ...patch, ...dirty.current[id] };
          if (rev !== undefined) revs.current[id] = rev; // the edit keeps the revision it was made on
          failed.add(id);
        };
        const rev =
          revs.current[id] ??
          dataRef.current.notes.find((n) => n.id === id)?.revision ??
          lastGood.current?.notes.find((n) => n.id === id)?.revision;
        if (rev === undefined) {
          restore();
          continue;
        }
        const body = { ...patch, ...(patch.title !== undefined ? { title: patch.title.trim() || "Untitled note" } : {}) };
        try {
          const n = await saveNote(id, rev, body, keepaliveFits(keep, { ...body, revision: rev }));
          revs.current[id] = n.revision;
          wrote = true;
          warned.current = false;
          setUi((u) => {
            const t = { ...u.titles };
            if (patch.title !== undefined && t[id] === patch.title) delete t[id];
            return { ...u, titles: t };
          });
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            delete revs.current[id];
            // The note changed elsewhere: drop what was typed, show the saved version and say so.
            delete dirty.current[id];
            setUi((u) => {
              const t = { ...u.titles };
              delete t[id];
              return { ...u, titles: t, saved: "" };
            });
            const el = root.current?.querySelector<HTMLElement>("#pg-note-body");
            if (el) delete el.dataset.nid;
            toast(CONFLICT);
          } else if (retryable(e)) {
            restore();
            if (!warned.current) {
              warned.current = true;
              toast(e instanceof ApiError ? e.message : FAILED);
            }
          } else toast(e instanceof ApiError ? e.message : FAILED);
        }
      }
    } finally {
      busy.current = false;
    }
    again.current = false;
    if (Object.keys(dirty.current).some((id) => !failed.has(id))) return flush();
    if (failed.size) {
      const next = afterFailedSave(keep, gone.current);
      if (next === "later") timer.current = setTimeout(() => void flushRef.current(), RETRY_MS);
      // The page went while a plain save was out: it gets the one keepalive try the page-going save has, and no timer.
      else if (next === "once-more") {
        leaving.current = true;
        return flush();
      }
      // The last try as the page goes failed: the edit stays in the pending store for the next page, and the person is told once.
      if (next === "stop" && gone.current) {
        toast(NOT_SAVED);
        pickUp?.();
      }
      return;
    }
    if (wrote) setUi((u) => ({ ...u, saved: "saved" }));
    if (!keep && !gone.current) await refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, m]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const later = () => {
    clearTimeout(timer.current);
    if (gone.current) return;
    timer.current = setTimeout(() => void flushRef.current(), SAVE_MS);
  };
  // What is waiting is saved when the page goes: one keepalive try, never a retry timer after the page is gone.
  useEffect(() => {
    gone.current = false;
    leaving.current = false;
    const mine = () => {
      // Notes wait while the Calendar is shown: they are saved when Notes or Tasks opens (the next effect).
      if (toolRef.current !== "cal" && Object.keys(dirty.current).length) void refresh().then(() => flushRef.current());
    };
    pickUp = mine;
    return () => {
      if (pickUp === mine) pickUp = null;
      gone.current = true;
      clearTimeout(timer.current);
      leaving.current = true;
      if (Object.keys(dirty.current).length) void flushRef.current();
    };
  }, [refresh]);
  useEffect(() => {
    // Edits a page that has gone left behind are picked up when Notes or Tasks is shown.
    if (tool !== "cal" && Object.keys(dirty.current).length) void refresh().then(() => flushRef.current());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);
  useEffect(() => {
    const go = () => {
      leaving.current = true;
      if (Object.keys(dirty.current).length) void flushRef.current();
    };
    const back = () => {
      leaving.current = false;
    };
    const online = () => {
      if (Object.keys(dirty.current).length) void flushRef.current();
    };
    window.addEventListener("pagehide", go);
    window.addEventListener("pageshow", back);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("pagehide", go);
      window.removeEventListener("pageshow", back);
      window.removeEventListener("online", online);
    };
  }, []);

  const bodyEl = () => root.current?.querySelector<HTMLElement>("#pg-note-body") ?? null;
  const readBody = (el: HTMLElement) => el.innerText.replace(/ /g, " ");

  // ---- the idMap: a job number to the job's id, from the open jobs and the rows that name one
  const jobId = useMemo(() => {
    const map = new Map<string, string>();
    for (const j of data.jobs) map.set(jobKey(j.number), j.id);
    for (const r of [...data.tasks, ...data.notes]) if (r.jobNumber && r.projectId) map.set(jobKey(r.jobNumber), r.projectId);
    return map;
  }, [data]);

  // ---- the caret kept while the Job menu is open (the menu takes focus)
  const caret = useRef<Range | null>(null);
  const taskKey = useRef<string | undefined>(undefined);

  const settle = async (e: unknown, fallback = FAILED) => {
    toast(e instanceof ApiError ? e.message : fallback);
    await refresh();
  };

  const actions: ToolsActions = {
    go: (t) => {
      void flush();
      navigate(`/tools/${t}`);
    },
    retry: () => setTries((n) => n + 1),
    pickNote: (id) => {
      void flush();
      setUi((u) => ({ ...u, noteId: id, saved: "" }));
    },
    newNote: () => {
      void (async () => {
        await flush();
        try {
          const n = await createNote({ title: "Untitled note", body: "" });
          setUi((u) => ({ ...u, noteId: n.id, noteQ: "", saved: "" }));
          await refresh();
          setTimeout(() => document.getElementById("pg-note-title")?.focus(), 0);
        } catch (e) {
          await settle(e);
        }
      })();
    },
    noteTitle: (id, value) => {
      setUi((u) => ({ ...u, titles: { ...u.titles, [id]: value }, saved: "editing" }));
      dirty.current[id] = { ...dirty.current[id], title: value };
      later();
    },
    noteInput: () => {
      const n = selRef.current;
      const el = bodyEl();
      if (!n || !el) return;
      dirty.current[n.id] = { ...dirty.current[n.id], body: readBody(el) };
      setUi((u) => (u.saved === "editing" ? u : { ...u, saved: "editing" }));
      later();
    },
    search: (q) => setUi((u) => ({ ...u, noteQ: q })),
    linkOpen: (trigger) => {
      const s = window.getSelection();
      const el = bodyEl();
      caret.current = s && s.rangeCount && el && el.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
      m.toggle("PG-LINKJOB", { currentTarget: trigger as EventTarget | null });
    },
    linkJob: (number) => {
      const n = selRef.current;
      const el = bodyEl();
      m.close();
      if (!n || !el) return;
      const text = document.createTextNode("#" + number + " ");
      const r = caret.current;
      if (r && el.contains(r.startContainer)) {
        r.deleteContents();
        r.insertNode(text);
        r.setStartAfter(text);
        r.collapse(true);
      } else {
        el.appendChild(text);
      }
      caret.current = null;
      el.focus();
      const id = jobId.get(jobKey(number));
      dirty.current[n.id] = { ...dirty.current[n.id], body: readBody(el), ...(id ? { projectId: id } : {}) };
      setUi((u) => ({ ...u, saved: "editing" }));
      void flush();
    },
    // The idempotency key stands for one add: any change to what would be added starts a new one.
    taskInput: (text) => {
      taskKey.current = undefined;
      setUi((u) => ({ ...u, taskDraft: text, taskErr: "" }));
    },
    pickJob: (number) => {
      taskKey.current = undefined;
      setUi((u) => ({ ...u, taskJob: number, taskErr: "" }));
    },
    dueIn: (text) => {
      taskKey.current = undefined;
      setUi((u) => ({ ...u, taskDue: text, taskErr: "" }));
    },
    setView: (view) => setUi((u) => ({ ...u, taskView: view })),
    listsOpen: (trigger) => m.toggle("PG-LISTS", { currentTarget: trigger as EventTarget | null }),
    pickList: (id) => {
      m.close();
      taskKey.current = undefined;
      setUi((u) => ({ ...u, listId: id === dataRef.current.defaultListId ? null : id }));
    },
    addTask: () => {
      void addTask();
    },
    toggleTask: (t, done) => {
      void toggle(t, done);
    },
    menuKey: (e) => m.menuKey(e as Parameters<typeof m.menuKey>[0]),
    // ---- Calendar (A22)
    calWeek: (which) => {
      week.current = { ...week.current, which };
      setUi((u) => ({ ...u, calDay: null, evKey: null }));
      void refresh();
    },
    calView: (view) => setUi((u) => ({ ...u, calView: view })),
    calDay: (index) => setUi((u) => ({ ...u, calDay: index })),
    openEvent: (event, anchor) => {
      setUi((u) => ({ ...u, evKey: event.source + ":" + event.id }));
      m.toggle("PG-EV", { currentTarget: (anchor ?? null) as EventTarget | null });
    },
    confirmEvent: (event) => {
      void hold(async () => {
        if (!online) return toast(OFFLINE_CAL);
        try {
          await confirmEvent(event);
          m.close();
          toast("Appointment confirmed.");
        } catch (e) {
          toast(e instanceof ApiError ? e.message : CAL_DOWN);
        }
        await refresh();
      });
    },
    cancelEvent: (event, anchor) => {
      if (calBusyRef.current) return;
      setReason({ kind: "cancel", event });
      m.open("K6", (anchor ?? null) as Element | null);
    },
    bkTab: (tab) => setUi((u) => ({ ...u, bkTab: tab })),
    bkAccept: (b) => {
      void hold(async () => {
        if (!online) return toast(OFFLINE_CAL);
        try {
          await acceptBooking(b);
          toast("Booking request accepted.");
        } catch (e) {
          toast(e instanceof ApiError ? e.message : CAL_DOWN);
        }
        await refresh();
      });
    },
    bkDecline: (b, anchor) => {
      if (calBusyRef.current) return;
      setReason({ kind: "decline", booking: b });
      m.open("K6", (anchor ?? null) as Element | null);
    },
    toggleType: (type, on) => {
      void hold(async () => {
        if (!online) return toast(OFFLINE_CAL);
        try {
          await setTypeAllowed(calRef.current?.availability?.revision ?? 0, type, on);
        } catch (e) {
          toast(e instanceof ApiError ? e.message : CAL_DOWN);
        }
        await refresh();
      });
    },
    // ---- Activity and Website (A23)
    actFilter: (filter) => {
      setUi((u) => ({ ...u, actFilter: filter, actSel: null }));
      void refresh(filter);
    },
    actPick: (id) => setUi((u) => ({ ...u, actSel: id })),
    actMore: () => {
      const have = activityRef.current?.answer;
      // A filter read in flight owns the screen: paging the old answer would discard it (seq) and draw the old filter's rows.
      if (!have || have.nextBefore === null || have.nextBefore === undefined || moreBusy.current || actReading.current !== 0) return;
      const asked = activityRef.current?.filter ?? "all";
      moreBusy.current = true;
      const mine = ++seq.current;
      void (async () => {
        try {
          const next = await loadMoreActivity(have, asked);
          if (mine === seq.current) setActivity({ state: "ready", answer: next, filter: asked });
        } catch (e) {
          toast(e instanceof ApiError ? e.message : MORE_FAILED);
        } finally {
          moreBusy.current = false;
        }
      })();
    },
    fileInquiry: (q) => {
      const w = websiteRef.current?.answer;
      if (!w || !w.can.file || q.state !== "open" || fileBusy.current) return;
      if (!online) return toast(OFFLINE_CAL);
      fileBusy.current = true;
      void (async () => {
        try {
          // The route needs a work type, a next action and its due day (A19's rule for every open Project); the first two are the plainest honest ones.
          await fileInquiry(q.id, { workType: "other", nextAction: "Call the customer back", nextActionDue: w.today });
          toast("Filed as a lead.");
        } catch (e) {
          toast(e instanceof ApiError ? e.message : FILE_DOWN);
        } finally {
          fileBusy.current = false;
        }
        await refresh();
      })();
    },
    copyContact: () => {
      void (async () => {
        const set = (copy: ToolsUi["copy"]) => {
          setUi((u) => ({ ...u, copy }));
          clearTimeout(copyTimer.current);
          copyTimer.current = setTimeout(() => setUi((u) => ({ ...u, copy: { state: "", reason: "" } })), COPIED_MS);
        };
        try {
          // Read at the press: the engine says "missing" (409) with its reason, and then nothing is copied.
          const c = await bookingContact();
          await navigator.clipboard.writeText(c.text);
          set({ state: "copied", reason: "" });
        } catch (e) {
          set({ state: "refused", reason: e instanceof ApiError ? e.message : NO_CONTACT });
        }
      })();
    },
  };

  const addTask = async () => {
    const u = uiRef.current;
    const d = dataRef.current;
    if (!online) return toast(OFFLINE_ADD);
    const fail = (taskErr: string) => setUi((x) => ({ ...x, taskErr }));
    if (!u.taskDraft.trim()) return fail("Type the task first.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.today)) return fail("The tasks are still loading. Try again in a moment.");
    const today = d.today as IsoDay;
    const q = parseQuickTask(u.taskDraft, today);
    let due: string | null = q.due;
    if (u.taskDue.trim()) {
      const p = parseDue(u.taskDue, today);
      if (p.error) return fail(p.error);
      due = p.due;
    } else if (q.dueError) return fail(q.dueError);
    const number = q.jobNumber ?? (u.taskJob || null);
    let projectId: string | null = null;
    if (number) {
      const id = d.jobs.find((j) => jobKey(j.number) === jobKey(number))?.id;
      if (!id) return fail(`${number} is not an open job you can link.`);
      projectId = id;
    }
    taskKey.current ??= crypto.randomUUID();
    try {
      await createTask({ title: q.title, due, projectId, listId: u.listId }, taskKey.current);
      taskKey.current = undefined;
      setUi((x) => ({ ...x, taskDraft: "", taskJob: "", taskDue: "", taskErr: "" }));
      await refresh();
    } catch (e) {
      fail(e instanceof ApiError ? e.message : FAILED);
    }
  };

  const toggle = async (t: TaskRecord, done: boolean) => {
    if (!online) return toast("Changing a task needs a connection. Nothing was saved.");
    try {
      if (done) {
        const n = await markDone(t.id, t.revision);
        await refresh();
        toast("Done: " + t.title, () => {
          void (async () => {
            try {
              await reopenTask(t.id, n.revision);
            } catch (e) {
              toast(e instanceof ApiError ? e.message : FAILED);
            }
            await refresh();
          })();
        });
      } else {
        await reopenTask(t.id, t.revision);
        await refresh();
      }
    } catch (e) {
      await settle(e);
    }
  };

  // ---- the board's values
  const open = bag.shp?.PGLISTS ? "PG-LISTS" : bag.shp?.PGLINKJOB ? "PG-LINKJOB" : bag.shp?.PGEV ? "PG-EV" : null;
  const values: Record<string, any> = (() => {
    const v: Record<string, any> = { ...toolsValues({ viewer, tool, data: { ...data, cal, activity, website }, ui: { ...ui, pop: open as Pop | null, calBusy }, actions, office: bag }) };
    v.pgOff = !online;
    if (bag.shAnchStyle) v.pgMenuAnch = String(bag.shAnchStyle) + ";max-width:320px";
    v.pgTaskAddOff = !online;
    return { ...bag, ...v, shPageOk: true, shPageDenied: false };
  })();

  // ---- by DOM, after each draw (a layout effect: the marks are on before the words walk that follows the draw)
  useLayoutEffect(() => {
    const r = root.current;
    if (!r) return;
    // The formatting that cannot persist (the engine stores plain text), and the team switch (single user), are not offered.
    // Found by place (TOOLS_UNDRAWN), never by label: in Español the words walk rewrites the labels.
    for (const sel of [...TOOLS_UNDRAWN, ...CAL_UNDRAWN]) r.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = "none"));
    for (const sel of ACT_UNDRAWN) r.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = "none"));
    for (const sel of ACT_NEEDS_JOB) r.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = b.getAttribute("href") ? "" : "none"));
    for (const sel of CAL_POP_UNDRAWN) after.current?.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = "none"));
    // A job chip leads to its job.
    r.querySelectorAll<HTMLElement>(".rt-job").forEach((chip) => {
      const num = /P-\d+/.exec(chip.textContent ?? "")?.[0];
      const id = num ? jobId.get(jobKey(num)) : undefined;
      if (id) {
        chip.setAttribute("role", "link");
        chip.tabIndex = 0;
        chip.dataset.href = `/projects/${id}`;
        chip.style.cursor = "pointer";
      }
    });
    // What a person typed (a note's title and body, a task's title) is theirs: the words walk (app/shell/words.ts) leaves it as typed.
    r.querySelectorAll<HTMLElement>(".pg-nrow .rt-tx > b, .pg-trow .rt-tx > b, .pg-tcard .pg-top > b, #pg-note-body").forEach((b) => b.setAttribute("data-sh-nw", ""));
    // The note body is plain text: set as text, never as markup; an unsaved edit is never overwritten.
    const el = r.querySelector<HTMLElement>("#pg-note-body");
    const n = selRef.current;
    if (el && n) {
      el.style.whiteSpace = "pre-wrap";
      el.setAttribute("contenteditable", "plaintext-only");
      const waiting = dirty.current[n.id]?.body !== undefined;
      if (el.dataset.nid !== n.id) {
        el.textContent = dirty.current[n.id]?.body ?? n.body;
        el.dataset.nid = n.id;
      } else if (!waiting && document.activeElement !== el && el.textContent !== n.body) el.textContent = n.body;
    }
  });

  // A link to a job (a date chip, the popover's "Open job") is followed inside the app, not by a new page load.
  const onLink = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>("a.pg-chip[href], a.pg-jobl[href]");
    const to = a?.getAttribute("href");
    if (a && to && to.startsWith("/") && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      m.close();
      navigate(to);
    }
  };
  const onClick = (e: React.MouseEvent) => {
    onLink(e);
    const href = (e.target as Element).closest?.<HTMLElement>(".rt-job[data-href]")?.dataset.href;
    if (href) navigate(href);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const href = (e.target as Element).closest?.<HTMLElement>(".rt-job[data-href]")?.dataset.href;
    if (href) {
      e.preventDefault();
      navigate(href);
    }
  };

  return (
    <>
      {/* data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts). */}
      <div data-sh-words="" style={{ display: "contents" }} ref={root} onClick={onClick} onKeyDown={onKeyDown}>
        {Page(values)}
      </div>
      {/* The menus are drawn outside <main>, as the sample frame draws them (its `after`). */}
      {mounted
        ? createPortal(
            <div data-sh-words="" style={{ display: "contents" }} ref={after} onClick={onLink}>
              {PageAfter(values)}
              {reason && bag.shp?.K6 ? (
                <ReasonSheet
                  key={reason.kind + ":" + (reason.kind === "cancel" ? reason.event.id : reason.booking.id)}
                  values={values}
                  offline={!online}
                  ask={reason.kind === "cancel" ? { title: "Cancel this appointment", label: "Reason", confirm: "Cancel appointment" } : { title: "Decline this request", label: "Reason", confirm: "Decline" }}
                  closeAria={reason.kind === "cancel" ? "Close cancel this appointment" : "Close decline this request"}
                  done={async (text) => {
                    // The write and the read after it are one held step, as hold() makes them (hold itself answers undefined when busy,
                    // which the sheet would take for success, so the flag is set here by hand).
                    calBusyRef.current = true;
                    setCalBusy(true);
                    try {
                      try {
                        if (reason.kind === "cancel") await cancelEvent(reason.event, text);
                        else await declineBooking(reason.booking, text);
                      } catch (e) {
                        if (e instanceof ApiError && e.status === 409) void refresh();
                        throw e;
                      }
                      m.close();
                      setReason(null);
                      toast(reason.kind === "cancel" ? "Appointment cancelled." : "Booking request declined.");
                      await refresh();
                    } finally {
                      calBusyRef.current = false;
                      setCalBusy(false);
                    }
                  }}
                />
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
