// The Lead page (A29 T3, T4): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Lead.tsx) drawn from the
// page bag (./bag.ts) on the job's data (./data.ts), as A28's Overview and A30's Measure are. The shell's own values come from the office layout's bag (Outlet
// context). What the person does here calls the real routes (./writes.ts); the sheets are the board's own (./sheets.ts). The page draws no action control while the
// Owner is viewing as someone else: the server's `may` is withheld here, and every write also refuses before it is sent.
// Log a call opens the office layout's P-17 (app/shell/lead-sheets/). Book a visit, Reschedule and Cancel the visit open the hand-written ./VisitSheet.tsx (the design draws none; the rules are ./visit-sheet.ts).
// Waiting on their sheets (the kit's sender): Text and Do not contact say so and send nothing. The functions behind them are written and tested (./writes.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import type { MemberRole } from "../../../lib/viewer";
import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import type { WarningView } from "../../../lib/acknowledge";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { useOnline } from "../../../shell/hooks";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Lead";
import type { Bag } from "../../../ui/runtime";
import { type Actions, type ContactEditUi, leadBag, NO_UI, type UiState } from "./bag";
import { useLeadData } from "./data";
import { cancelledVisit, confFields, consFields, currentVisit, languageFields, leadFromFields, NO_SHEET, type Pop, pointsOf, refillFields, refusalAside, type Sheet, saveSheet, sheetBag, type Stale, staleText } from "./sheets";
import { t } from "./words";
import { type Channel, contactProblems, editContact, isStale, markArrived } from "./writes";
import { StatusLine } from "../../../ui/StatusLine";
import { NO_VISIT, saveVisit, type VisitMode, type VisitSheet as VisitState, visitFields } from "./visit-sheet";
import { VisitDialog } from "./VisitSheet";

/** The customer block's edit form: what is typed, what is wrong, a save running, and a 409 met. */
interface CE {
  open: boolean;
  F: { name: string; phone: string; email: string };
  E: Record<string, string>;
  busy: boolean;
  stale: Stale | null;
  /** The server's warnings for this save (clearing a phone or email clears its consent), and the fingerprints already acknowledged. */
  warnings: WarningView[];
  ack: string[];
}
const NO_CE: CE = { open: false, F: { name: "", phone: "", email: "" }, E: {}, busy: false, stale: null, warnings: [], ack: [] };

const DIALOG_FOCUS: Record<string, string> = { "PG-CONF": "pg-conf-h", "PG-LF": "pg-lf-h", "PG-LANG": "pg-lang-h", "PG-CONS": "pg-cons-p" };

export function Lead({ office, jobId, userId, role, timeZone, viewing, openLogCall, toast }: { office: Bag; jobId: string; userId: string; role: MemberRole; timeZone?: string; viewing?: boolean; toast?: (text: string) => void; openLogCall?: (jobId: string, after: () => void) => void }) {
  const navigate = useNavigate();
  const { data: read, readAt, reload, fresh } = useLeadData(jobId, { userId, role });
  const online = useOnline();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  const [ui, setUi] = useState<UiState>(NO_UI);
  const [status, say] = useState("");
  const [sheet, setSheet] = useState<Sheet>(NO_SHEET);
  // A save and a press run once at a time: no lead route reads an idempotency key, so a second press before the first renders would be sent twice.
  const busy = useRef(false);
  const [vs, setVs] = useState<VisitState>(NO_VISIT);
  const [ce, setCe] = useState<CE>(NO_CE);
  // Mark arrived on a cancelled visit (the Owner's): the server's warning, with the visit it is for and the fingerprints already acknowledged.
  const [aw, setAw] = useState<{ visit: "current" | "cancelled"; warnings: WarningView[]; ack: string[] } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const zone = timeZone || "America/Chicago";
  const seeing = viewing === true;

  // While the Owner views as someone else, `may` is withheld: every control is off and the page reads as read only.
  const data = useMemo(() => (seeing && typeof read.head !== "string" ? { ...read, head: { ...read.head, may: undefined } } : read), [read, seeing]);
  const head = typeof read.head === "string" ? null : read.head;
  const headRef = useRef(head);
  headRef.current = head;
  const gate = useMemo(() => ({ may: head?.may, viewing: seeing, role }), [head, seeing, role]);
  const gateRef = useRef(gate);
  gateRef.current = gate;

  const closeSheet = useCallback(() => {
    setSheet(NO_SHEET);
    const el = opener.current;
    opener.current = null;
    if (el && document.contains(el)) setTimeout(() => el.focus(), 0);
  }, []);
  const openSheet = useCallback((pop: Pop, F: Sheet["F"], anchor = "") => {
    if (!opener.current) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSheet({ ...NO_SHEET, pop, F, anchor });
  }, []);
  const setField = useCallback((k: string, v: string) => setSheet((s) => ({ ...s, F: { ...s.F, [k]: v }, E: { ...s.E, [k]: "" }, msg: "" })), []);

  const closeVisit = useCallback(() => {
    setVs(NO_VISIT);
    const el = opener.current;
    opener.current = null;
    if (el && document.contains(el)) setTimeout(() => el.focus(), 0);
  }, []);
  const openVisit = useCallback((mode: VisitMode) => {
    if (!opener.current) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setVs({ ...NO_VISIT, mode, F: visitFields() });
  }, []);

  /** Mark arrived. A cancelled visit answers 409 acknowledge_required: its warning is shown with an Acknowledge, which sends the same press again. */
  const arrive = useCallback(
    async (which: "current" | "cancelled", acknowledge: string[]) => {
      const h = headRef.current;
      const v = h && (which === "current" ? currentVisit(h) : cancelledVisit(h));
      if (!v || busy.current || !online) return;
      busy.current = true;
      let r: Awaited<ReturnType<typeof markArrived>>;
      try {
        r = await markArrived(fetch, gateRef.current, { id: v.id, revision: v.revision }, acknowledge);
      } finally {
        busy.current = false;
      }
      if (!r.ok && r.warnings?.length) {
        setAw({ visit: which, warnings: r.warnings, ack: acknowledge });
        return;
      }
      setAw(null);
      say(r.ok ? t("Arrival recorded.") : r.message);
      await fresh();
    },
    [online, fresh],
  );

  const waiting = useCallback(() => say(t("This sheet is not built yet. Nothing was changed.")), []);
  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      retry: reload,
      toggleMore: () => setUi((u) => ({ ...u, moreOpen: !u.moreOpen })),
      menuKey: () => {},
      logCall: openLogCall ? () => openLogCall(jobId, () => void fresh()) : waiting,
      bookVisit: () => openVisit("book"), rescheduleVisit: () => openVisit("resched"), cancelVisit: () => openVisit("cancel"), text: waiting, doNotContact: waiting,
      confirmVisit: () => openSheet("PG-CONF", confFields()),
      arriveVisit: () => void arrive("current", []),
      arriveCancelledVisit: () => void arrive("cancelled", []),
      changeLeadFrom: () => openSheet("PG-LF", leadFromFields()),
      changeLanguage: () => openSheet("PG-LANG", languageFields()),
      consent: (ch: Channel) => {
        const h = headRef.current;
        if (!h) return;
        const r = document.activeElement instanceof HTMLElement ? document.activeElement.getBoundingClientRect() : null;
        const anchor = r ? `position:fixed;top:${Math.round(r.bottom + 4)}px;left:${Math.max(8, Math.round(r.left))}px;min-width:280px;z-index:60` : "";
        openSheet("PG-CONS", consFields(h, ch), anchor);
      },
    }),
    [navigate, reload, waiting, openSheet, openVisit, arrive, openLogCall, jobId],
  );

  const save = useCallback(async () => {
    const s = sheet;
    const h = headRef.current;
    if (!s.pop || !h || s.busy || busy.current || !online) return;
    busy.current = true;
    setSheet((x) => ({ ...x, busy: true, msg: "", E: {} }));
    let r: Awaited<ReturnType<typeof saveSheet>>;
    try {
      r = await saveSheet(s, h, fetch, gateRef.current, zone);
    } finally {
      busy.current = false;
    }
    if (r.kind === "ok") {
      closeSheet();
      say(r.done);
      await fresh();
    } else if (r.kind === "errors") {
      setSheet((x) => ({ ...x, busy: false, E: r.E, msg: r.msg }));
      setTimeout(() => document.getElementById(`pg-f-${Object.keys(r.E).find((k) => r.E[k])}`)?.focus(), 0);
    } else if (r.kind === "stale") setSheet((x) => ({ ...x, busy: false, stale: r.stale }));
    else {
      setSheet((x) => ({ ...x, busy: false, msg: r.message }));
      // None of the four sheets draws a message line: say it in the shell's toast (the page's status line when there is none). The sheet stays open.
      const aside = refusalAside(s.pop, r);
      if (aside) (toast ?? say)(aside);
    }
  }, [sheet, online, zone, closeSheet, fresh, toast]);

  // ---- The visit sheets: Save validates, sends the one write, and on a refusal or a 409 keeps the sheet open with the typing.
  const saveVisitNow = useCallback(async (acknowledge: string[] = []) => {
    const h = headRef.current;
    if (!vs.mode || !h || vs.busy || busy.current || !online) return;
    busy.current = true;
    setVs((x) => ({ ...x, busy: true, msg: "", E: {}, ...(acknowledge.length ? {} : { warnings: [], ack: [] }) }));
    let r: Awaited<ReturnType<typeof saveVisit>>;
    try {
      r = await saveVisit(vs, h, fetch, gateRef.current, zone, acknowledge);
    } finally {
      busy.current = false;
    }
    if (r.kind === "warnings") setVs((x) => ({ ...x, busy: false, warnings: r.warnings, ack: acknowledge }));
    else if (r.kind === "ok") {
      closeVisit();
      say(r.done);
      await fresh();
    } else if (r.kind === "errors") {
      setVs((x) => ({ ...x, busy: false, E: r.E }));
      setTimeout(() => document.getElementById(r.E.when ? "pg-visit-when" : "pg-visit-reason")?.focus(), 0);
    } else if (r.kind === "stale") setVs((x) => ({ ...x, busy: false, stale: r.stale }));
    else setVs((x) => ({ ...x, busy: false, msg: r.message }));
  }, [vs, online, zone, closeVisit, fresh]);
  /** Reload latest (the typing dropped) or Keep my text: either way the next Save meets the latest revision. */
  const takeLatestVisit = useCallback(
    async (keepText: boolean) => {
      setVs((x) => ({ ...x, busy: true }));
      await fresh();
      setVs((x) => ({ ...x, busy: false, stale: null, ...(keepText ? {} : { F: visitFields(), E: {}, msg: "" }) }));
    },
    [fresh],
  );
  const vMode = vs.mode;
  useEffect(() => {
    if (!vMode) return undefined;
    syncModal(false);
    setTimeout(() => document.getElementById("pg-visit-h")?.focus(), 0);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeVisit();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => syncModal(false), 0);
    };
  }, [vMode, closeVisit]);

  // ---- Edit the customer (Owner): Save sends only what changed; a changed or added phone or email starts with no consent, and the line says so.
  const primaryOf = (h: NonNullable<typeof head>) => (h.contacts ?? []).find((x) => x.is_primary) ?? (h.contacts ?? [])[0] ?? null;
  const fieldsOf = (h: NonNullable<typeof head>) => {
    const c = primaryOf(h);
    const { phone, email } = pointsOf(h);
    return { name: c?.name ?? "", phone: phone?.value ?? "", email: email?.value ?? "" };
  };
  const saveContact = useCallback(async (acknowledge: string[] = []) => {
    const h = headRef.current;
    const c = h && primaryOf(h);
    if (!h || !c || ce.busy || busy.current || !online) return;
    const { phone, email } = pointsOf(h);
    const E = contactProblems(ce.F, { phone: !!phone, email: !!email });
    if (Object.keys(E).length) {
      setCe((x) => ({ ...x, E }));
      setTimeout(() => document.getElementById(`pg-ef-${Object.keys(E)[0]}`)?.focus(), 0);
      return;
    }
    busy.current = true;
    setCe((x) => ({ ...x, busy: true, E: {}, ...(acknowledge.length ? {} : { warnings: [], ack: [] }) }));
    let r: Awaited<ReturnType<typeof editContact>>;
    try {
      r = await editContact(fetch, gateRef.current, h.id, { revision: c.revision, name: c.name, phone, email, phoneValue: phone?.value ?? "", emailValue: email?.value ?? "" }, ce.F, acknowledge);
    } finally {
      busy.current = false;
    }
    if (r.ok) {
      const reset = r.body.consentReset ?? [];
      setCe(NO_CE);
      say(reset.includes("phone") && reset.includes("email") ? t("Customer saved. Consent for the new phone number and email address must be recorded again.")
        : reset.includes("phone") ? t("Customer saved. Consent for the new phone number must be recorded again.")
        : reset.includes("email") ? t("Customer saved. Consent for the new email address must be recorded again.") : t("Customer saved."));
      await fresh();
      setTimeout(() => document.getElementById("pg-edit-b")?.focus(), 0);
    } else if (r.warnings) setCe((x) => ({ ...x, busy: false, warnings: r.warnings!, ack: acknowledge }));
    else if (isStale(r)) setCe((x) => ({ ...x, busy: false, stale: { changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null } }));
    else {
      setCe((x) => ({ ...x, busy: false }));
      (toast ?? say)(r.message);
    }
  }, [ce, online, fresh, toast]);
  const edit: ContactEditUi = {
    open: ce.open, F: ce.F, E: ce.E, staleText: ce.stale ? staleText(ce.stale, zone) : "",
    setField: (k, v) => setCe((x) => ({ ...x, F: { ...x.F, [k]: v }, E: { ...x.E, [k]: "" }, warnings: [], ack: [] })),
    go: () => {
      const h = headRef.current;
      if (h) setCe({ ...NO_CE, open: true, F: fieldsOf(h) });
      setTimeout(() => document.getElementById("pg-ef-name")?.focus(), 0);
    },
    cancel: () => {
      setCe(NO_CE);
      setTimeout(() => document.getElementById("pg-edit-b")?.focus(), 0);
    },
    save: () => void saveContact(),
    reload: () => void fresh().then((h) => setCe((x) => ({ ...x, stale: null, ...(h ? { F: fieldsOf(h), E: {} } : {}) }))),
    // Keep my text: the job is read again, so the next Save carries the newer revisions; the typing stays.
    keep: () => void fresh().then(() => setCe((x) => ({ ...x, stale: null }))),
  };

  /** Reload (the typing dropped) or Keep my text (the typing stays): either way the next Save meets the latest revision. */
  const takeLatest = useCallback(
    async (keepText: boolean) => {
      setSheet((x) => ({ ...x, busy: true }));
      const h = await fresh();
      setSheet((x) => ({ ...x, busy: false, stale: null, staleOk: true, ...(keepText || !h || !x.pop ? {} : { F: refillFields(x.pop, h, x.F), E: {}, msg: "" }) }));
    },
    [fresh],
  );

  const input = { jobId, role, timeZone, data, now, offline: !online, asOf: readAt, ui, act, edit, office };
  const v = useMemo(() => {
    const base = leadBag(input);
    if (!head) return base;
    const sh = sheetBag({ s: sheet, head, offline: !online, zone, setField, close: closeSheet, save: () => void save(), reload: () => void takeLatest(false), keep: () => void takeLatest(true) });
    const saves = { pgConfSave: () => void save(), pgConsSave: () => void save(), pgLfSave: () => void save(), pgSlSave: () => void save() };
    return sheet.pop ? { ...base, ...sh, ...saves, shp: { ...((base.shp as Bag | undefined) ?? {}), ...((sh.shp as Bag | undefined) ?? {}) } } : base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, now, online, readAt, ui, act, office, role, timeZone, sheet, head, zone, save, takeLatest, closeSheet, setField, ce]);

  // The design draws no Mark arrived on a cancelled visit, so the Owner's is drawn here, inside that card's own panel (a portal into it, found after each render).
  const goneOn = (v.pgV as { canArriveCancelled?: boolean } | undefined)?.canArriveCancelled === true;
  const [goneSlot, setGoneSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setGoneSlot(goneOn ? document.querySelector<HTMLElement>('section[data-s="visit"] .kit-panel') : null);
  });

  // A dialog sheet is modal: Tab stays inside, the page behind is inert, Escape closes it. The consent popover closes on Escape or a press outside.
  const pop = sheet.pop;
  useEffect(() => {
    if (!pop) return undefined;
    if (pop === "PG-CONS") {
      setTimeout(() => document.getElementById("pg-cons-p")?.focus(), 0);
      const away = (e: MouseEvent) => {
        if (!(e.target as Element | null)?.closest?.("#pg-cons-p")) closeSheet();
      };
      const esc = (e: KeyboardEvent) => e.key === "Escape" && closeSheet();
      document.addEventListener("mousedown", away);
      document.addEventListener("keydown", esc);
      return () => {
        document.removeEventListener("mousedown", away);
        document.removeEventListener("keydown", esc);
      };
    }
    syncModal(false);
    setTimeout(() => document.getElementById(DIALOG_FOCUS[pop] ?? "")?.focus(), 0);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => syncModal(false), 0);
    };
  }, [pop, closeSheet]);

  return (
    <div data-sh-words style={{ display: "contents" }}>
      <StatusLine text={status} />
      {aw ? <AcknowledgeWarnings warnings={aw.warnings} busy={false} onAcknowledge={(fp) => void arrive(aw.visit, [...aw.ack, fp])} /> : null}
      {ce.warnings.length ? <AcknowledgeWarnings warnings={ce.warnings} busy={ce.busy} onAcknowledge={(fp) => void saveContact([...ce.ack, fp])} /> : null}
      {Page(v)}
      {goneSlot ? createPortal(<button type="button" className="kit-act sv-f" disabled={!online || seeing} onClick={() => void arrive("cancelled", [])}>{t("Mark arrived")}</button>, goneSlot) : null}
      {host ? createPortal(<>{PageAfter(v)}{vs.mode ? <VisitDialog s={{ ...vs, mode: vs.mode }} zone={zone} offline={!online} close={closeVisit} set={(k, val) => setVs((x) => ({ ...x, F: { ...x.F, [k]: val }, E: { ...x.E, [k]: undefined }, msg: "", warnings: [], ack: [] }))} save={() => void saveVisitNow()} acknowledge={(fp) => void saveVisitNow([...vs.ack, fp])} reload={() => void takeLatestVisit(false)} keep={() => void takeLatestVisit(true)} /> : null}</>, host) : null}
    </div>
  );
}
