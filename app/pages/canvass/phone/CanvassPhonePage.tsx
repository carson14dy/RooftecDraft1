// The canvass phone (A42c T3): /canvass/phone, the generated Canvass-Phone board on the values builder (./values.ts), the offline store and the sync
// (app/lib/canvass-store.ts, app/lib/canvass-sync.ts). Under the phone layout: no office shell and no Motion, so the page keeps its own small popup state
// (the profile menu, the help, the lead question and the Do not knock sheet) instead of the office's popup manager.
//
// First render: no person, no clock, no storage and no signal reading, so the saved page the service worker keeps holds nobody's name (the same HTML
// serves every person on the phone). Everything below the first render runs in effects.
//
// What the phone keeps: the stored doors answer, the outbox and the held items (the store's allow-list). A note draft, a door's history and its
// Do-not-knock reason live in this page's state only and are lost when the page closes. Nothing here calls, texts or mails anyone.
import { DNK_REASONS } from "@rooftec/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { createIndexedDbCanvassStore, type CanvassStore, type HeldItem, type OutboxItem, pickDoors, type StoredDoors } from "../../../lib/canvass-store";
import { dnkWithoutReasonFingerprint, enqueue, notVisitedFingerprint, sync } from "../../../lib/canvass-sync";
import { registerServiceWorker, saveCanvassShell } from "../../../lib/offline";
import { shellHref } from "../../../shell/links";
import { forgetChangedWords, useShellWords } from "../../../shell/words";
import { forgetWho, readWho, type Who } from "../../../shell/old-words";
import CanvassPhone from "../../../ui/generated/Canvass-Phone";
import type { Bag } from "../../../ui/runtime";
import { dnkBag, directionsUrl, leadTarget, noteProblem, shortId } from "../../shared/building-drawer";
import { refusalWords } from "../client";
import type { DnkReason } from "../types";
import { endSession, fetchDoor, fetchPhone, postDoorNote, sendEvent } from "./client";
import { DNK_NO_REASON_WARNING, firstOpenDoor, NOT_VISITED_WARNING, nextDoorId, phoneDoors, phoneValues, syncNotice, type PhoneInput, type ReadState } from "./values";

const S = (text: string, ...values: Array<string | number>): string => text.replace(/\{(\d)\}/g, (_m, i: string) => String(values[Number(i) - 1] ?? "unknown"));
const SIGN_OUT_ITEM = '[data-sh-pop="PG-PROF"] a[role="menuitem"]';
const SIGN_IN = "/sign-in?next=%2Fcanvass%2Fphone";
const TOAST_MS = 5000;
const RETRY_CAP_MS = 5 * 60_000;
const READ_RETRY_MS = 30_000;

/** What a read of the doors answer settled: who is signed in (only when the server just said so) and whether a later try could still work. */
type Read = { mid: string | null; again: boolean };

type SyncOpts = { force?: boolean; probe?: boolean };
type Popup = "PGPROF" | "PGHELP" | "PGASK" | "P100" | null;

function Walk({ who }: { who: Who }) {
  useShellWords(who.language, who.companyId);
  return null;
}

export function CanvassPhonePage() {
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [stored, setStored] = useState<StoredDoors | null>(null);
  const [read, setRead] = useState<ReadState>("loading");
  const [netOn, setNetOn] = useState(true);
  const [netFail, setNetFail] = useState(false);
  const [storeOpen, setStoreOpen] = useState(true);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [held, setHeld] = useState<HeldItem[]>([]);
  const [sent, setSent] = useState<Record<string, string>>({});
  const [liveAt, setLiveAt] = useState<Record<string, string | null> | null>(null);
  const [sending, setSending] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [banOpen, setBanOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PhoneInput["detail"]>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [noteErr, setNoteErr] = useState("");
  const [leadOffer, setLeadOffer] = useState<ReadonlySet<string>>(new Set());
  const [askId, setAskId] = useState<string | null>(null);
  const [popup, setPopup] = useState<Popup>(null);
  const [nvAsk, setNvAsk] = useState<string | null>(null);
  const [dnk, setDnk] = useState<{ chosen: DnkReason | null; err: string; armed?: boolean }>({ chosen: null, err: "" });
  const [toast, setToast] = useState("");
  const [who, setWho] = useState<Who | null>(null);

  const store = useRef<CanvassStore | null>(null);
  const flight = useRef(false);
  const rerun = useRef<{ force: boolean } | null>(null);
  const syncRef = useRef<(o?: SyncOpts) => Promise<void>>(async () => undefined);
  const noteBusy = useRef(false);
  const trigger = useRef<Element | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef({ stored, online: true });
  const shellSaved = useRef(false);
  /** The phone lost its signal (or the server) since the last send that got through: only then does a send say "Back online." */
  const wasOffline = useRef(false);
  const online = netOn && !netFail;
  live.current = { stored, online };

  const say = useCallback((text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), TOAST_MS);
  }, []);

  /** Re-reads the store's two lists into the page. */
  const reload = useCallback(async () => {
    const s = store.current;
    if (!s) return;
    try {
      setOutbox(await s.listOutbox());
      setHeld(await s.listHeld());
    } catch {
      setStoreOpen(false);
    }
  }, []);

  /**
   * Reads the doors answer, stores it and draws it. 403 is "not offered" and clears the stored doors; 401 asks for a sign-in.
   * Returns who the server says is signed in: only a fresh "ok" answer names anyone, and only that name may start a send.
   */
  const refresh = useCallback(async (): Promise<Read> => {
    const r = await fetchPhone();
    if (r.status === "ok") {
      let doors: StoredDoors;
      try {
        doors = await store.current!.saveDoors(r.data);
      } catch {
        try {
          doors = pickDoors(r.data); // the phone's storage failed: the walk still draws from this answer
        } catch {
          setRead("unavailable");
          return { mid: null, again: true };
        }
        setStoreOpen(false);
      }
      const at: Record<string, string | null> = {};
      for (const d of Array.isArray((r.data as { doors?: unknown }).doors) ? ((r.data as { doors: Array<{ id?: unknown; statusAt?: unknown }> }).doors) : []) {
        if (typeof d.id === "string") at[d.id] = typeof d.statusAt === "string" ? d.statusAt : null;
      }
      setLiveAt(at);
      setSent({});
      setStored(doors);
      setRead("ok");
      setNetFail(false);
      setNeedsSignIn(false);
      if (!shellSaved.current) {
        shellSaved.current = true;
        void saveCanvassShell();
      }
      return { mid: doors.me.membershipId, again: false };
    } else if (r.status === "denied") {
      try {
        await store.current?.clearDoors();
      } catch {
        // nothing was kept
      }
      setStored(null);
      setRead("denied");
      return { mid: null, again: false };
    } else if (r.status === "signin") {
      setRead("signin");
      setNeedsSignIn(true);
      return { mid: null, again: false };
    }
    setRead("unavailable");
    if (r.network) {
      wasOffline.current = true;
      setNetFail(true);
    }
    return { mid: null, again: true };
  }, []);

  /**
   * Sends one member's queue, and only the member the server's own fresh answer just named (`mid`; never the cached doors' member). One run at a time:
   * the triggers must never post an item twice. A trigger that arrives during a run is not lost: the run goes again when it ends.
   */
  const runSync = useCallback(async (mid: string, force = false): Promise<void> => {
    const s = store.current;
    if (!s) return;
    if (flight.current) {
      rerun.current = { force: force || (rerun.current?.force ?? false) };
      return;
    }
    flight.current = true;
    setSending(true);
    try {
      if (force) for (const i of await s.listOutbox()) if (i.membershipId === mid && i.nextTryAt) await s.updateOutbox(i.id, { nextTryAt: null });
      const before = (await s.listOutbox()).filter((i) => i.membershipId === mid);
      const heldBefore = new Set((await s.listHeld()).map((h) => h.id));
      const sum = await sync(s, sendEvent, mid);
      const afterOut = await s.listOutbox();
      const afterHeld = await s.listHeld();
      setOutbox(afterOut);
      setHeld(afterHeld);
      const left = new Set(afterOut.map((i) => i.id));
      const nowHeld = new Set(afterHeld.filter((h) => !heldBefore.has(h.id)).map((h) => h.id));
      const done: Record<string, string> = {};
      for (const i of before) if (!left.has(i.id) && !nowHeld.has(i.id)) done[i.buildingId] = i.status;
      if (Object.keys(done).length) setSent((p) => ({ ...p, ...done }));
      setNeedsSignIn(sum.needsSignIn);
      const notice = syncNotice(sum, wasOffline.current);
      wasOffline.current = false;
      if (notice) {
        const parts = [sum.sent ? (sum.sent === 1 ? S("1 door result sent") : S("{1} door results sent", sum.sent)) : "", sum.held ? (sum.held === 1 ? S("1 door result held") : S("{1} door results held", sum.held)) : ""].filter(Boolean);
        say(`${notice.backOnline ? `${S("Back online.")} ` : ""}${parts.join(", ")}.`);
      }
      if ((await s.getDoors()) === null && sum.held > 0) {
        setStored(null);
        setRead("denied");
      } else if (sum.sent > 0 || sum.held > 0) {
        await refresh();
      }
      clearTimeout(retryTimer.current);
      const waits = afterOut.filter((i) => i.membershipId === mid && i.nextTryAt).map((i) => Date.parse(i.nextTryAt!) - Date.now());
      if (sum.kept > 0 && !sum.needsSignIn && waits.length) retryTimer.current = setTimeout(() => void syncRef.current({ probe: true }), Math.min(Math.max(...[Math.min(...waits)], 1000), RETRY_CAP_MS));
    } catch {
      // the store failed mid-run: the queue is read again at the next trigger
    } finally {
      flight.current = false;
      setSending(false);
      if (rerun.current) {
        const again = rerun.current;
        rerun.current = null;
        void syncRef.current({ force: again.force, probe: true });
      }
    }
  }, [refresh, say]);

  /**
   * The one way every trigger (start, signal back, page in front, Try again, a saved door result, a waiting retry) sends the queue: read who is signed
   * in from the server first, then send that member's items. With no fresh answer (no signal) nothing is sent and a later read tries again, so a queue
   * is never sent under a session it was not saved for, and never left waiting with no retry.
   */
  const syncNow = useCallback(async ({ force = false, probe = false }: SyncOpts = {}): Promise<void> => {
    if (!store.current || (!probe && !live.current.online) || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
    if (flight.current) {
      rerun.current = { force: force || (rerun.current?.force ?? false) };
      return;
    }
    const r = await refresh();
    if (r.mid) {
      await runSync(r.mid, force);
      return;
    }
    clearTimeout(retryTimer.current);
    if (r.again) {
      let waiting = false;
      try {
        waiting = ((await store.current.listOutbox()).length > 0);
      } catch {
        // the store failed: the queue is read again at the next trigger
      }
      if (waiting) retryTimer.current = setTimeout(() => void syncRef.current({ probe: true }), READ_RETRY_MS);
    }
  }, [refresh, runSync]);
  syncRef.current = syncNow;

  // ---- start: the stored doors draw first, then the signal is read
  useEffect(() => {
    setMounted(true);
    setNow(new Date());
    setNetOn(navigator.onLine !== false);
    if (navigator.onLine === false) wasOffline.current = true;
    const clock = setInterval(() => setNow(new Date()), 60_000);
    void registerServiceWorker();
    let alive = true;
    void (async () => {
      const s = createIndexedDbCanvassStore();
      store.current = s;
      try {
        const d = await s.getDoors();
        const o = await s.listOutbox();
        const h = await s.listHeld();
        if (!alive) return;
        setStored(d);
        setOutbox(o);
        setHeld(h);
        live.current = { stored: d, online: navigator.onLine !== false };
      } catch {
        setStoreOpen(false);
      }
      if (navigator.onLine !== false) await syncNow({ probe: true });
    })();
    void readWho().then((w) => {
      if (alive) setWho(w);
    });
    return () => {
      alive = false;
      clearInterval(clock);
      clearTimeout(toastTimer.current);
      clearTimeout(retryTimer.current);
    };
  }, [syncNow]);

  // ---- sync triggers: the signal returns, the page comes back to the front
  useEffect(() => {
    const on = () => {
      setNetOn(true);
      setNetFail(false);
      live.current.online = true;
      // The signal is back: send now, not when an earlier backoff (up to an hour) runs out.
      void syncNow({ force: true });
    };
    const off = () => {
      wasOffline.current = true;
      setNetOn(false);
    };
    const visible = () => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) void syncNow({ probe: true });
    };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [syncNow]);

  // ---- the door on screen
  const mine = stored?.me.membershipId ?? "";
  const mineOut = useMemo(() => outbox.filter((i) => i.membershipId === mine), [outbox, mine]);
  const mineHeld = useMemo(() => held.filter((h) => h.membershipId === mine), [held, mine]);
  const doors = useMemo(() => phoneDoors(stored, mineOut, mineHeld, sent, sending, liveAt), [stored, mineOut, mineHeld, sent, sending, liveAt]);
  const curId = selectedId && doors.some((d) => d.id === selectedId) ? selectedId : firstOpenDoor(doors);
  const cur = doors.find((d) => d.id === curId) ?? null;

  // The door's record (history, Do-not-knock reason): online only, never stored. A late answer for a door already left is dropped.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    asked.current = curId;
    if (!curId || !online || read === "denied") {
      setDetail(null);
      return;
    }
    setDetail({ id: curId, state: "loading", body: null });
    void fetchDoor(curId).then((r) => {
      if (asked.current !== curId) return;
      setDetail(r.status === "ok" ? { id: curId, state: "ok", body: r.data } : { id: curId, state: "unavailable", body: null });
    });
  }, [curId, online, read]);

  // ---- popups: one at a time, Escape and the scrim close, focus goes in and comes back
  const closePopup = useCallback(() => {
    setPopup(null);
    const t = trigger.current as HTMLElement | null;
    trigger.current = null;
    if (t && typeof t.focus === "function") setTimeout(() => t.focus(), 0);
  }, []);
  const openPopup = useCallback((p: Exclude<Popup, null>, from?: unknown) => {
    trigger.current = (from as { currentTarget?: Element } | undefined)?.currentTarget ?? (typeof document !== "undefined" ? document.activeElement : null);
    setPopup(p);
  }, []);
  useEffect(() => {
    if (!popup) return;
    const el = document.querySelector<HTMLElement>("[data-sh-pop]");
    const first = el?.querySelector<HTMLElement>("button, [href], input, textarea, [tabindex]");
    (first ?? el)?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePopup();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [popup, closePopup]);

  // ---- sign out: the board's link points at a design file, so a press on it is caught (as app/shell/signout.ts does for the office)
  useEffect(() => {
    const click = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.(SIGN_OUT_ITEM);
      if (!a) return;
      e.preventDefault();
      void endSession().then(
        async () => {
          try {
            await store.current?.clearDoors();
          } catch {
            // nothing was kept
          }
          await forgetWho();
          forgetChangedWords();
          void navigate(SIGN_IN, { replace: true });
        },
        () => say(S("Could not sign out. Check the connection and try again.")),
      );
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [navigate, say]);

  // ---- actions
  const pick = useCallback((id: string) => {
    setSelectedId(id);
    setNoteErr("");
    setNvAsk(null);
    requestAnimationFrame(() => document.getElementById("pg-door-h")?.focus());
  }, []);

  const record = useCallback(async (id: string, status: string, reason?: DnkReason): Promise<string | null> => {
    const s = store.current;
    const mid = live.current.stored?.me.membershipId;
    if (!s || !mid) return S("This phone could not open its storage. A door result cannot be saved here.");
    const nextId = nextDoorId(phoneDoors(live.current.stored, mineOut, mineHeld, sent, sending, liveAt), id);
    // Gates 3: Not visited over a recorded door warns first; the second tap is the Acknowledge, and its fingerprint goes with the queued write.
    let acknowledge: string[] = [];
    const from = phoneDoors(live.current.stored, mineOut, mineHeld, sent, sending, liveAt).find((d) => d.id === id)?.status ?? null;
    if (status === "not_visited" && from !== null && from !== "not_visited") {
      if (nvAsk !== id) {
        setNvAsk(id);
        return S(NOT_VISITED_WARNING);
      }
      acknowledge = [await notVisitedFingerprint(id, from)];
      setNvAsk(null);
    }
    // Gates 3: a Do not knock with no reason was warned about in the sheet (second press = Acknowledge); its fingerprint goes with the queued write.
    if (status === "do_not_knock" && !reason) acknowledge = [await dnkWithoutReasonFingerprint(id)];
    let r;
    try {
      r = await enqueue(s, { membershipId: mid, buildingId: id, status, dnkReason: reason ?? null, acknowledge });
    } catch {
      setStoreOpen(false);
      return S("This phone could not open its storage. A door result cannot be saved here.");
    }
    if (!r.ok) return r.refusal === "dnk_queued" ? S("Do not knock is already saved on this phone for this door. No other result can be added to it.") : S("Do not knock needs a reason: Sign posted, or Asked not to return.");
    await reload();
    if (status === "inspection_booked") setLeadOffer((p) => new Set(p).add(id));
    else if (nextId) pick(nextId);
    say(status === "do_not_knock" ? S("Do not knock saved on {1}, on this phone.", shortId(id)) : S("Saved on {1}, on this phone.", shortId(id)));
    void syncNow();
    return null;
  }, [mineOut, mineHeld, sent, sending, liveAt, reload, pick, say, syncNow, nvAsk]);

  const saveNote = useCallback(async (id: string) => {
    if (noteBusy.current || !live.current.online) return;
    const text = notes[id] ?? "";
    const problem = noteProblem(text);
    if (problem) {
      setNoteErr(S(problem));
      return;
    }
    noteBusy.current = true;
    try {
      await postDoorNote(id, text.trim());
      setNotes((p) => ({ ...p, [id]: "" }));
      setNoteErr("");
      say(S("Note saved on {1}.", shortId(id)));
      const r = await fetchDoor(id);
      if (asked.current === id && r.status === "ok") setDetail({ id, state: "ok", body: r.data });
    } catch (e) {
      const text2 = S(refusalWords(e));
      setNoteErr(text2);
    } finally {
      noteBusy.current = false;
    }
  }, [notes, say]);

  const input: PhoneInput = {
    mounted, stored, read, online, storeOpen, outbox, held, sent, liveAt, sending, needsSignIn, banOpen,
    selectedId: curId, detail, note: curId ? notes[curId] ?? "" : "", noteErr, leadOffer, askId, nvAsk, now,
    act: {
      toggleBan: () => setBanOpen((b) => !b),
      tryAgain: () => {
        setBanOpen(false);
        setNetFail(false);
        setNetOn(navigator.onLine !== false);
        live.current.online = navigator.onLine !== false;
        void syncNow({ force: true, probe: true });
        requestAnimationFrame(() => document.getElementById("pg-h1")?.focus());
      },
      openProfile: (e) => (popup === "PGPROF" ? closePopup() : openPopup("PGPROF", e)),
      openHelp: (e) => {
        const from = trigger.current;
        setPopup(null);
        trigger.current = from;
        openPopup("PGHELP", e);
      },
      pick,
      prev: () => {
        const k = doors.findIndex((d) => d.id === curId);
        if (k > 0) pick(doors[k - 1]!.id);
      },
      next: () => {
        const n = nextDoorId(doors, curId);
        if (n) pick(n);
      },
      record: (id, status) => { void record(id, status).then((refusal) => { if (refusal) say(refusal); }); },
      openDnk: (id) => {
        setSelectedId(id);
        setDnk({ chosen: null, err: "" });
        openPopup("P100");
      },
      setNote: (text) => {
        if (curId) setNotes((p) => ({ ...p, [curId]: text }));
        setNoteErr("");
      },
      saveNote: (id) => void saveNote(id),
      directions: (links) => { window.open(directionsUrl(links, navigator.userAgent), "_blank", "noopener,noreferrer"); },
      leadNow: (id) => {
        setAskId(id);
        openPopup("PGASK");
      },
      askNo: () => {
        if (askId) setLeadOffer((p) => { const n = new Set(p); n.delete(askId); return n; });
        setAskId(null);
        closePopup();
      },
      askYes: (id) => {
        setAskId(null);
        setPopup(null);
        // The phone has no New lead sheet: Maps (the office page) opens it on this building, with the City site address the door card shows.
        const d = doors.find((x) => x.id === id);
        void navigate(leadTarget({ pathname: "/maps", hash: "" }, id, d ? { lat: d.lat, lng: d.lng } : null, d?.address));
      },
    },
  };

  const values = phoneValues(input);
  const shp: Record<string, boolean> = popup ? { [popup]: true } : {};
  const shx = new Proxy({} as Record<string, string | undefined>, { get: (_o, k) => (typeof k === "string" ? (popup === k ? "true" : "false") : undefined) });
  const frame: Bag = {
    $link: shellHref, // the board's design links (Sign out) as app addresses; the press is caught above
    shp, shx, shCloseBtn: closePopup, shScrim: closePopup,
    shMenuKey: (e: { key: string; preventDefault(): void }) => { if (e.key === "Escape") { e.preventDefault(); closePopup(); } },
    shToastOn: toast !== "", shToastText: toast, shToastLink: false, shToastUndo: false, shToastHold: () => undefined, shToastGo: () => undefined,
  };
  const sheet: Bag | null = popup === "P100" && cur
    ? {
        ...dnkBag({
          buildingId: cur.id, role: stored?.me.role, already: cur.dnk,
          reasons: DNK_REASONS.map((r) => ({ id: r.key, words: S(r.words) })),
          chosen: dnk.chosen, err: dnk.err, busy: false,
          label: String((values.pgD as Bag).label ?? ""),
          pick: (reason) => setDnk({ chosen: reason, err: "" }),
          fail: (message) => setDnk((d) => ({ ...d, err: message })),
          noReason: {
            warned: dnk.armed === true,
            text: S(DNK_NO_REASON_WARNING),
            arm: () => setDnk((d) => ({ ...d, armed: true })),
            save: () => { void record(cur.id, "do_not_knock").then((refusal) => { if (refusal) setDnk((d) => ({ ...d, err: refusal })); else closePopup(); }); },
          },
          save: (reason) => {
            void record(cur.id, "do_not_knock", reason).then((refusal) => {
              if (refusal) setDnk((d) => ({ ...d, err: refusal }));
              else closePopup();
            });
          },
        }),
        kitOffline: !online && storeOpen,
      }
    : null;
  const v: Bag = { ...values, ...frame, ...(sheet ?? {}) };

  return (
    <>
      <div data-sh-words="" style={{ display: "contents" }}>
        {CanvassPhone(v)}
      </div>
      {who ? <Walk who={who} /> : null}
    </>
  );
}
