// The Measure page (A30 T3, T4a): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Measure.tsx)
// drawn from the page bag (./bag.ts) on the job's data (./data.ts), as A28's Overview is (../overview/Overview.tsx). The shell's own values come from the
// office layout's bag (Outlet context). What the person does here that changes a measurement (add a section or structure, correct, retract, edges and counts,
// leave a section out of scope) calls the real routes (./writes-measure.ts); the sheets are the board's own (./sheets.ts) and the scope reason is asked by
// the dialog at the bottom of this file. The inspection's own writes (answers, notes, findings, photos, a hidden condition, waste) are T4b: those controls do nothing yet.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import type { MemberRole } from "../../../lib/viewer";
import { focusMenu, menuKey } from "../../../kit/Menu";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { useOnline } from "../../../shell/hooks";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Measure";
import type { Bag } from "../../../ui/runtime";
import { type Actions, type InspectionBody, measureBag, NO_UI, type UiState } from "./bag";
import { useMeasureData } from "./data";
import { corFields, edgeFields, type Fields, findSection, NO_SHEET, type Pop, refillFields, saveSheet, secFields, type Sheet, sheetBag, staleText, strFields } from "./sheets";
import { t, tp } from "./words";
import { type Done, isStale, newTicket, setSectionScope, type Ticket } from "./writes-measure";

const DIALOG_FOCUS: Record<string, string> = { "PG-SEC": "pg-sec-sh", "PG-COR": "pg-cor-h", "PG-RET": "pg-ret-h", "PG-STR": "pg-str-h", "PG-EDGE": "pg-edge-h" };

export function Measure({ office, jobId, role, timeZone }: { office: Bag; jobId: string; userId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const { data, readAt, reload, fresh } = useMeasureData(jobId);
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
  const [scope, setScope] = useState<{ id: string } | null>(null);
  // The one shared reason for edges and counts that replace values on file (the sheet has no reason field of its own).
  const [asking, setAsking] = useState(false);
  const ticket = useRef<Ticket>(newTicket());
  const opener = useRef<HTMLElement | null>(null);
  const body: InspectionBody | null = typeof data.inspection === "string" ? null : data.inspection;
  const bodyRef = useRef<InspectionBody | null>(body);
  bodyRef.current = body;
  const head = typeof data.head === "string" ? null : data.head;
  const zone = timeZone || "America/Chicago";

  // Closing a sheet whose save went partway (the section was made, a later step failed) takes the latest, so a reopened sheet starts from what is on file.
  const closeSheet = useCallback(() => {
    if (ticket.current.done.length > 0) void fresh();
    ticket.current = newTicket();
    setAsking(false);
    setSheet(NO_SHEET);
    const el = opener.current;
    opener.current = null;
    if (el && document.contains(el)) setTimeout(() => el.focus(), 0);
  }, [fresh]);
  const openSheet = useCallback((pop: Pop, F: Fields, extra: Partial<Sheet> = {}) => {
    if (!opener.current) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ticket.current = newTicket();
    setSheet({ ...NO_SHEET, pop, F, ...extra });
  }, []);
  const setField = useCallback((k: string, v: string) => setSheet((s) => ({ ...s, F: { ...s.F, [k]: v }, E: { ...s.E, [k]: "" }, msg: "" })), []);

  const save = useCallback(async (reason?: string): Promise<Done> => {
    const s = sheet;
    const b = bodyRef.current;
    if (!s.pop || !b || s.busy || !online) return { ok: false, status: 0, code: "busy", message: "" };
    setSheet((x) => ({ ...x, busy: true, msg: "", E: {} }));
    const r = await saveSheet(s, b, fetch, jobId, ticket.current, reason);
    if (r.kind === "ok") {
      ticket.current = newTicket();
      closeSheet();
      say(r.done);
      await fresh();
      return { ok: true, body: null };
    }
    if (r.kind === "errors") {
      setSheet((x) => ({ ...x, busy: false, E: r.E, msg: r.msg }));
      setTimeout(() => document.getElementById(r.msg ? "pg-msg" : `pg-f-${Object.keys(r.E).find((k) => r.E[k])}`)?.focus(), 0);
    } else if (r.kind === "reason") {
      setSheet((x) => ({ ...x, busy: false }));
      setAsking(true);
    } else if (r.kind === "stale") setSheet((x) => ({ ...x, busy: false, stale: r.stale }));
    else setSheet((x) => ({ ...x, busy: false, msg: r.message }));
    return r.kind === "stale" ? { ok: false, status: 409, code: "stale_revision", message: "", details: r.stale } : { ok: false, status: 400, code: r.kind, message: r.kind === "refused" ? r.message : "" };
  }, [sheet, online, jobId, closeSheet, fresh]);
  /** Reload latest (the typing dropped, new keys) or Keep my text (the typing and the save's progress stay): either way the next Save meets the latest data. */
  const takeLatest = useCallback(async (keepText: boolean) => {
    setSheet((x) => ({ ...x, busy: true }));
    const b = (await fresh()) ?? bodyRef.current;
    if (b) bodyRef.current = b;
    setSheet((x) => ({ ...x, busy: false, stale: null, staleOk: true, ...(keepText || !b ? {} : { F: refillFields(x, b), E: {}, msg: "" }) }));
    if (!keepText) ticket.current = newTicket();
  }, [fresh]);

  const anchorOf = (id: string): string => {
    const r = document.getElementById(`pg-rm-${id}`)?.getBoundingClientRect();
    return r ? `position:fixed;top:${Math.round(r.bottom + 4)}px;left:${Math.max(8, Math.round(r.right - 220))}px;min-width:220px;z-index:60` : "";
  };

  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      addSection: (structureId) => body && openSheet("PG-SEC", secFields(body, null, structureId ?? null)),
      addStructure: () => body && openSheet("PG-STR", strFields()),
      editSection: (id) => body && openSheet("PG-SEC", secFields(body, id, null)),
      rowMenu: (id) => {
        opener.current = document.getElementById(`pg-rm-${id}`);
        setSheet({ ...NO_SHEET, pop: "PG-RM", rm: id, anchor: anchorOf(id) });
      },
      editEdges: () => body && openSheet("PG-EDGE", edgeFields(body)),
      // T4b (the inspection's own writes), and the settings chips, have no live sheet yet: these do nothing.
      answer: () => {}, note: () => {}, addFinding: () => {}, setWaste: () => {}, photos: () => {}, camera: () => {}, reportHidden: () => {}, openSetting: () => {},
      fix: (sectionId) => {
        setUi((u) => ({ ...u, warnOpen: true }));
        if (sectionId) setTimeout(() => document.getElementById(`pg-sec-${sectionId}`)?.focus(), 40);
      },
      toggleWarn: () => setUi((u) => ({ ...u, warnOpen: !u.warnOpen })),
      retry: reload,
      menuKey: () => {},
    }),
    [body, navigate, openSheet, reload],
  );

  const input = { jobId, role, timeZone, data, now, offline: !online, asOf: readAt, ui, act, office };
  const v = useMemo(() => {
    const base = measureBag(input);
    if (!body || !head) return base;
    const menu = {
      edit: (id: string) => {
        if (!bodyRef.current) return;
        const el = opener.current;
        openSheet("PG-SEC", secFields(bodyRef.current, id, null));
        opener.current = el;
      },
      correct: (id: string) => {
        const s = bodyRef.current && findSection(bodyRef.current, id);
        if (s) openSheet("PG-COR", corFields(s));
      },
      retract: (id: string) => {
        const s = bodyRef.current && findSection(bodyRef.current, id);
        if (s) openSheet("PG-RET", corFields(s));
      },
      out: (id: string) => {
        setSheet(NO_SHEET);
        setScope({ id });
      },
      back: (id: string) => void bringBack(id),
      key: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => menuKey(e, closeSheet),
    };
    const sh = sheetBag({ s: sheet, body, jobNumber: head.jobNumber, offline: !online, zone, setField, close: closeSheet, save: () => void save(), reload: () => void takeLatest(false), keep: () => void takeLatest(true), menu });
    return { ...base, ...sh, ...(sheet.pop ? { shp: { ...((base.shp as Bag | undefined) ?? {}), ...((sh.shp as Bag | undefined) ?? {}) } } : {}) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, now, online, readAt, ui, act, office, role, timeZone, sheet, body, head, zone, save, takeLatest, closeSheet, setField]);

  async function bringBack(id: string) {
    setSheet(NO_SHEET);
    const s = bodyRef.current && findSection(bodyRef.current, id);
    if (!s || !online) return;
    const r = await setSectionScope(fetch, id, { revision: s.revision ?? 0, excluded: false });
    if (r.ok) say(tp("{1} is back in scope.", s.name));
    else say(isStale(r) ? staleText({ changedBy: r.ok ? null : (r.details?.changedBy ?? null), changedAt: r.ok ? null : (r.details?.changedAt ?? null) }, zone) : r.message);
    await fresh();
  }

  // A dialog sheet is modal: Tab stays inside, the page behind is inert, Escape closes it. The row menu closes on Escape or a press outside.
  const pop = sheet.pop;
  useEffect(() => {
    if (!pop) return undefined;
    if (pop === "PG-RM") {
      setTimeout(() => {
        const m = document.getElementById("pg-rm-m");
        if (m) focusMenu(m);
      }, 0);
      const away = (e: MouseEvent) => {
        if (!(e.target as Element | null)?.closest?.("#pg-rm-m")) closeSheet();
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
    if (!asking) setTimeout(() => document.getElementById(DIALOG_FOCUS[pop] ?? "")?.focus(), 0);
    const key = (e: KeyboardEvent) => {
      if (asking) return; // the reason dialog on top takes the keys
      if (e.key === "Escape") closeSheet();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => syncModal(false), 0);
    };
  }, [pop, closeSheet, asking]);

  const scoped = scope && body ? findSection(body, scope.id) : null;
  const loading = data.head === "loading" || data.inspection === "loading";
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {loading ? (
        <p className="kit-p" role="status">
          {t("Loading the job…")}
        </p>
      ) : null}
      {status ? (
        <p className="kit-p" role="status">
          {status}
        </p>
      ) : null}
      {Page(v)}
      {host
        ? createPortal(
            <>
              {PageAfter(v)}
              {scoped ? (
                <ReasonDialog
                  title={tp("Leave {1} out of scope", scoped.name)}
                  label={t("Why it is not in this scope")}
                  hint={t("This prints under Work not included on the quote.")}
                  confirm={t("Leave out")}
                  empty={t("Say why it is not in this scope.")}
                  closeLabel={t("Close leave out of scope")}
                  zone={zone}
                  latest={async () => {
                    const b = (await fresh()) ?? bodyRef.current;
                    if (b) bodyRef.current = b;
                  }}
                  submit={async (reason) => {
                    const s = bodyRef.current && findSection(bodyRef.current, scoped.id);
                    return setSectionScope(fetch, scoped.id, { revision: s?.revision ?? 0, excluded: true, reason });
                  }}
                  onClose={() => {
                    setScope(null);
                    document.getElementById(`pg-rm-${scoped.id}`)?.focus();
                  }}
                  onDone={() => {
                    setScope(null);
                    say(tp("{1} is left out of scope. It prints under Work not included.", scoped.name));
                    void fresh();
                  }}
                />
              ) : null}
              {asking && sheet.pop === "PG-EDGE" ? (
                <ReasonDialog
                  title={tp("Replace values on file · {1}", head?.jobNumber ?? "")}
                  label={t("Why the values change")}
                  hint={t("One reason covers every value that is replaced. The old values stay in the history.")}
                  confirm={t("Save the changes")}
                  empty={t("Say why it changes.")}
                  closeLabel={t("Close replace values on file")}
                  zone={zone}
                  latest={async () => {
                    const b = (await fresh()) ?? bodyRef.current;
                    if (b) bodyRef.current = b;
                  }}
                  submit={(reason) => save(reason)}
                  onClose={() => setAsking(false)}
                  onDone={() => setAsking(false)}
                />
              ) : null}
            </>,
            host,
          )
        : null}
    </div>
  );
}

/** A reason asked before a write that needs one (leave a section out of scope; replace edges and counts on file): nothing is sent without it. */
function ReasonDialog(p: {
  title: string;
  label: string;
  hint: string;
  confirm: string;
  empty: string;
  closeLabel: string;
  zone: string;
  submit: (reason: string) => Promise<Done>;
  latest: () => Promise<void>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState<{ changedBy: string | null; changedAt: string | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("h2")?.focus();
    syncModal(false);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        p.onClose();
      } else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      syncModal(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const confirm = async () => {
    if (busy) return;
    if (!reason.trim()) return setErr(p.empty);
    setBusy(true);
    const r = await p.submit(reason.trim());
    setBusy(false);
    if (r.ok) p.onDone();
    else if (isStale(r)) setStale({ changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null });
    else setErr(r.message);
  };
  const take = async (keepText: boolean) => {
    setBusy(true);
    await p.latest();
    setBusy(false);
    setStale(null);
    if (!keepText) setReason("");
  };
  return (
    <div className="sh-modal">
      <div className="sh-scrim" aria-hidden="true" onClick={p.onClose} />
      <div ref={box} className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby="pg-why-h" data-sh-pop="PG-WHY" style={{ width: "420px" }}>
        <div className="sh-dlgh">
          <h2 id="pg-why-h" tabIndex={-1}>
            {p.title}
          </h2>
          <button type="button" className="sh-x sv-f" aria-label={p.closeLabel} onClick={p.onClose}>
            <svg width="14" height="14" aria-hidden="true">
              <use href="#kitg-x" />
            </svg>
          </button>
        </div>
        {stale ? (
          <div className="kit-alert" role="alert">
            <p>{staleText(stale, p.zone)}</p>
            <div className="kit-row">
              <button type="button" id="kit-stale-reload" className="kit-act sv-f" onClick={() => void take(false)}>
                {t("Reload latest")}
              </button>
              <button type="button" className="kit-act sv-f" onClick={() => void take(true)}>
                {t("Keep my text")}
              </button>
            </div>
          </div>
        ) : null}
        <label className="sv-lab">
          {p.label}
          <textarea className="sv-fld sv-f kit-ta" value={reason} aria-invalid={err ? "true" : "false"} onChange={(e) => { setReason(e.target.value); setErr(""); }} />
        </label>
        <p className="kit-p kit-muted">{p.hint}</p>
        {err ? (
          <p className="sv-err" role="alert">
            {err}
          </p>
        ) : null}
        <div className="sh-acts">
          <button type="button" className="sv-btn sv-f" onClick={p.onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="sv-btn sv-pri sv-f" disabled={busy} onClick={() => void confirm()}>
            {p.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
