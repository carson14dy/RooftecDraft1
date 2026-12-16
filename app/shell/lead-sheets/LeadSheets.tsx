// The office frame's New lead (P-15, with its duplicate card P-16) and Log a call (P-17) sheets, A29 T5. The frame draws no kit sheets, so this host draws the
// generated Sheets block with only the keys these two sheets read (the way app/pages/settings/SettingsPage.tsx draws P-60). The popup manager holds which one
// is open (m.open("P-15" | "P-17", trigger, extra)); each open draws a new sheet (its `seq`), so a form and its idempotency key are one per open. The pure parts
// are ./new-lead.ts and ./log-call.ts.
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { createPortal } from "react-dom";

import { AcknowledgeWarnings } from "../../kit/AcknowledgeWarnings";
import type { WarningView } from "../../lib/acknowledge";
import { createLatest } from "../../lib/latest";
import { newKey } from "../../lib/api";
import type { MemberRole } from "../../lib/viewer";
import type { MayV } from "../../pages/project/lead/bag";
import { Sheets } from "../../ui/generated/_shell/Sheets";
import type { Bag } from "../../ui/runtime";
import type { PopupManager } from "../popups/manager";
import type { LocalStore } from "../popups/state";
import { blankCall, type CallForm, callValues, type JobOption, saveCall } from "./log-call";
import { useCurrentArea } from "../current-area";
import { blankLead, checkDuplicates, type Dup, errorsOf, type Errs, jobHref, type LeadForm, type LeadPrefill, leadSession, leadValues, openLeadSources, openProjects, placesFrom, type ProjectRow, searchAddress } from "./new-lead";
import type { Geocode, Place } from "./place";
import { t } from "./words";

/** The two openers the office layout hands every office page (app/shell/office-context.ts). */
export interface LeadOpeners {
  /** Opens New lead (P-15), blank or from a pin or an address; `after` is not needed: the sheet opens the job it made. */
  openNewLead: (prefill?: LeadPrefill, trigger?: Element | null) => void;
  /** Opens Log a call (P-17) for a job (or with the job to choose); `after` runs once the call is saved, so a page can read the job again. */
  openLogCall: (jobId?: string, after?: () => void, trigger?: Element | null) => void;
}

/** The openers on a manager: one `seq` per open, so the sheet's form starts blank every time. */
export function makeOpeners(m: PopupManager, store: LocalStore): LeadOpeners {
  let seq = 0;
  const from = (trigger?: Element | null) => trigger ?? (typeof document !== "undefined" && document.activeElement !== document.body ? document.activeElement : null);
  return {
    openNewLead: (prefill, trigger) => m.open("P-15", from(trigger) ?? document.getElementById("sh-new-b"), { seq: ++seq, leadPrefill: prefill ?? {} }),
    openLogCall: (jobId, after, trigger) => m.open("P-17", from(trigger), { seq: ++seq, callJob: jobId ?? "", callAfter: after ?? null }),
  };
}

export interface HostProps {
  m: PopupManager;
  store: LocalStore;
  /** The office frame's bag: the popups' own keys (Close, the discard question) the sheets share. */
  bag: Bag;
  role: MemberRole;
  viewing: boolean;
  online: boolean;
  navigate: (to: string) => void;
  /** The company's day (YYYY-MM-DD) for "today" in Due. */
  today: () => string;
}

export function LeadSheets(p: HostProps): ReactNode {
  const open = p.m.state.open;
  const seq = String(p.store.extra().seq ?? 0);
  if (open === "P-15") return <NewLead key={"n" + seq} {...p} />;
  if (open === "P-17") return <LogCall key={"c" + seq} {...p} />;
  return null;
}

const send: typeof fetch = (...a) => fetch(...a);

function NewLead({ m, store, bag, role, viewing, online, navigate, today }: HostProps) {
  const first = useMemo(() => blankLead((store.extra().leadPrefill as LeadPrefill | undefined) ?? {}), [store]);
  const [F, setF] = useState<LeadForm>(first.F);
  const [place, setPlace] = useState<Place | null>(first.place);
  const [errs, setErrs] = useState<Errs>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // The server's warnings for this create (a retired source, no next action or due date, an accountable person who left): shown with Acknowledge; the same create goes again.
  const [warnings, setWarnings] = useState<{ list: WarningView[]; ack: string[]; again: boolean } | null>(null);
  const [geo, setGeo] = useState<Geocode | null>(null);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [sources, setSources] = useState<{ key: string; label: string }[] | null>(null);
  const [dupState, setDupState] = useState<{ dup: Dup | null; note: string }>({ dup: null, note: "" });
  const session = useRef<ReturnType<typeof leadSession> | null>(null);
  const { area } = useCurrentArea();
  const areaRef = useRef(area);
  areaRef.current = area;
  session.current ??= leadSession({ fetch: send, newKey, today, area: () => areaRef.current });
  const latest = useRef({ geo: createLatest(), dup: createLatest() });
  const dirty = useCallback(() => m.store.set({ dirty: true }), [m]);

  useEffect(() => {
    let live = true;
    if (online) void openProjects(send).then((r) => live && setProjects(r));
    if (online) void openLeadSources(send).then((r) => live && r && setSources(r));
    return () => {
      live = false;
    };
  }, [online]);

  // The address as it is typed: the City's records (and the Census fallback), after a pause.
  useEffect(() => {
    if (place || !online || F.addr.trim().length < 3) {
      setGeo(null);
      return;
    }
    const ticket = latest.current.geo.next();
    const id = setTimeout(() => void searchAddress(send, F.addr.trim(), areaRef.current).then((g) => latest.current.geo.isCurrent(ticket) && setGeo(g)), 350);
    return () => clearTimeout(id);
  }, [F.addr, place, online, area?.id]);

  // The duplicate warning, while the address or the phone is typed.
  useEffect(() => {
    if (!online) return;
    const ticket = latest.current.dup.next();
    const id = setTimeout(
      () =>
        void checkDuplicates(send, F, place, projects, areaRef.current).then((r) => {
          if (r && latest.current.dup.isCurrent(ticket)) setDupState(r);
        }),
      400,
    );
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [F.addr, F.unit, F.phone, F.email, place, projects, online, area?.id]);

  const results = useMemo(() => (place || F.addr.trim().length < 3 ? [] : placesFrom(geo, F.addr)), [geo, place, F.addr]);
  const dup = dupState.dup;

  const create = async (again: boolean, acknowledge: string[] = []) => {
    const s = session.current!;
    if (s.busy || !online || viewing) return;
    const e = errorsOf(F, place, today(), dup?.job.id ?? null);
    setErrs(e);
    if (Object.keys(e).length || !place) return;
    setMsg("");
    if (!acknowledge.length) setWarnings(null);
    setBusy(true);
    const r = await s.submit(F, place, dup?.job.id ?? null, acknowledge);
    setBusy(false);
    if (!r.ok && r.warnings) {
      setWarnings({ list: r.warnings, ack: acknowledge, again });
      return;
    }
    if (!r.ok) {
      if (r.code !== "busy") setMsg(r.message);
      return;
    }
    const existing = !r.created && r.reason === "open_project_exists";
    setWarnings(null);
    if (again) {
      s.again();
      const b = blankLead({});
      setF(b.F);
      setPlace(null);
      setErrs({});
      setGeo(null);
      setDupState({ dup: null, note: "" });
      m.store.set({ dirty: false });
      m.toast.show(existing ? t("This property already has an open job. Opened it.") : t("Lead created."));
      return;
    }
    m.close(true);
    if (existing) m.toast.show(t("This property already has an open job. Opened it."));
    navigate(jobHref(r.id, r.step));
  };

  const v = leadValues(
    { F, place, errs, msg, busy, offline: !online, results, notice: geo?.notice, dup, dupNote: dupState.note, sources, found: role === "estimator", area },
    {
      set: (k, val) => {
        setF((f) => ({ ...f, [k]: val, dupOk: k === "addr" || k === "unit" ? false : f.dupOk }));
        setErrs((x) => ({ ...x, [k]: undefined, ...(k === "name" ? { name: undefined } : {}) }));
        setMsg("");
        setWarnings(null);
        dirty();
      },
      toggle: (k) => {
        setF((f) => ({ ...f, [k]: !f[k] }));
        setErrs((x) => ({ ...x, ...(k === "repeat" ? { repeat: undefined } : {}) }));
        dirty();
      },
      pick: (pl) => {
        setPlace(pl);
        setErrs((x) => ({ ...x, addr: undefined }));
        dirty();
      },
      change: () => setPlace(null),
      anyway: () => setF((f) => ({ ...f, dupOk: true })),
      repeat: () => setF((f) => ({ ...f, repeat: true })),
      create: (again) => void create(again),
    },
  );
  // The Census terms line the pinned block has no place for: a note right under the address matches, the server's words as sent (typed text, so the word walk leaves it).
  const notice = String((v.kitL as { notice?: string }).notice ?? "");
  const [spot, setSpot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!notice) return setSpot(null);
    const list = document.querySelector('ul.kit-res[aria-label="Address matches"]');
    if (!list) return setSpot(null);
    const host = document.createElement("div");
    list.after(host);
    setSpot(host);
    return () => host.remove();
  }, [notice, results.length]);
  // The warnings sit right under the status line of the sheet (the generated block has no place for them).
  const [warnSpot, setWarnSpot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!warnings) return setWarnSpot(null);
    const line = document.querySelector("p.kit-why");
    if (!line) return setWarnSpot(null);
    const host = document.createElement("div");
    line.after(host);
    setWarnSpot(host);
    return () => host.remove();
  }, [warnings]);
  return (
    <>
      {Sheets({ ...bag, ...v })}
      {warnSpot && warnings ? createPortal(<AcknowledgeWarnings warnings={warnings.list} busy={busy} onAcknowledge={(fp) => void create(warnings.again, [...warnings.ack, fp])} />, warnSpot) : null}
      {spot ? createPortal(<p className="kit-p kit-muted" data-testid="geocode-notice" data-sh-nw="">{notice}</p>, spot) : null}
    </>
  );
}

function LogCall({ m, store, bag, role, viewing, online }: HostProps) {
  const x = store.extra();
  const [F, setF] = useState<CallForm>(() => blankCall(String(x.callJob ?? "")));
  const [errs, setErrs] = useState<Partial<Record<"job" | "outcome", string>>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [jobs, setJobs] = useState<JobOption[]>([]);
  const inflight = useRef(false);
  useEffect(() => {
    let live = true;
    if (online)
      void openProjects(send).then((rows) => live && setJobs(rows.filter((r) => r.mayLog !== false).map((r) => ({ id: r.id, label: [r.jobNumber, r.address_line].filter(Boolean).join(" · ") || r.id }))));
    return () => {
      live = false;
    };
  }, [online]);
  const save = async () => {
    if (inflight.current) return;
    if (!online) return setMsg(t("Logging a call needs a connection. Nothing was saved."));
    const e: typeof errs = {};
    if (!F.job) e.job = t("Choose the job.");
    if (!F.outcome) e.outcome = t("Choose how it went.");
    setErrs(e);
    if (e.job || e.outcome) return;
    inflight.current = true;
    setBusy(true);
    setMsg("");
    // The server decides who may log (project.manage, or Sales on a job they own); the sheet lists only the jobs it says yes to, and the Lead page opens this sheet only where its `may` says so.
    const gate = { may: { logCall: true } as unknown as MayV, viewing, role };
    const r = await saveCall(send, gate, F);
    setBusy(false);
    inflight.current = false;
    if (!r.ok) return setMsg(r.message);
    const after = x.callAfter as (() => void) | null | undefined;
    m.close(true);
    m.toast.show(t("Call logged."));
    after?.();
  };
  const v = callValues(
    { F, errs, msg, busy, jobs },
    {
      set: (k, val) => {
        setF((f) => ({ ...f, [k]: val }));
        setErrs((e) => ({ ...e, [k]: undefined }));
        m.store.set({ dirty: true });
      },
      pickOutcome: (value) => {
        setF((f) => ({ ...f, outcome: value }));
        setErrs((e) => ({ ...e, outcome: undefined }));
        m.store.set({ dirty: true });
      },
      save: () => void save(),
    },
  );
  return Sheets({ ...bag, ...v });
}
