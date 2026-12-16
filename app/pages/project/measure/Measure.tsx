// The Measure page (A30 T3, T4a): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Measure.tsx)
// drawn from the page bag (./bag.ts) on the job's data (./data.ts), as A28's Overview is (../overview/Overview.tsx). The shell's own values come from the
// office layout's bag (Outlet context). What the person does here that changes a measurement (add a section or structure, correct, retract, edges and counts,
// leave a section out of scope) calls the real routes (./writes-measure.ts); the sheets are the board's own (./sheets.ts) and the scope reason is asked by
// the dialog at the bottom of this file. The inspection's own writes (T4b, ./writes-inspection.ts): a checklist answer is one press, a note, a finding and a hidden
// condition are the board's sheets (./sheets.ts), and a photo is linked from a picker over the job's existing photos (this page does not upload one: A28's reading).
// Held: waste (its sheet, P-72, belongs to A35, so the board's button is not drawn).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import type { MemberRole } from "../../../lib/viewer";
import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import { focusMenu, menuKey } from "../../../kit/Menu";
import type { WarningView } from "../../../lib/acknowledge";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { useOnline } from "../../../shell/hooks";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Measure";
import type { Bag } from "../../../ui/runtime";
import { type Actions, ANSWER_WORD, type InspectionBody, measureBag, NO_UI, type UiState } from "./bag";
import { useMeasureData } from "./data";
import { corFields, edgeFields, type Fields, findFields, findSection, hcFields, noteFields, NO_SHEET, type Pop, refillFields, saveSheet, secFields, type Sheet, sheetBag, staleText, strFields, wasteBoxShown } from "./sheets";
import { t, tp } from "./words";
import { type JobPhoto, linkPhoto, type LinkTarget, listPhotos, photoLine, recordAnswer } from "./writes-inspection";
import { type Done, isStale, newTicket, setSectionScope, type Ticket } from "./writes-measure";
import { StatusLine } from "../../../ui/StatusLine";

const DIALOG_FOCUS: Record<string, string> = { "PG-SEC": "pg-sec-sh", "PG-COR": "pg-cor-h", "PG-RET": "pg-ret-h", "PG-STR": "pg-str-h", "PG-EDGE": "pg-edge-h", "PG-NOTE": "pg-note-h", "PG-FIND": "pg-find-h", "PG-HC": "pg-hcs-h" };

/** What the photo picker is for: link one photo to a target now, choose the photos a hidden condition is reported with, or only list the photos already linked. */
type Picker = { mode: "link"; target: LinkTarget } | { mode: "hc"; chosen: string[] } | { mode: "view"; ids: string[] };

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
  // The server's warnings for the save that just went out (a correction with no reason, a hidden condition with no photo): shown with an Acknowledge, which saves again.
  const [ackAsk, setAckAsk] = useState<{ warnings: WarningView[]; reason?: string } | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const pressing = useRef(false);
  // A Save runs once at a time: a second press before the first renders (a double click) would send a keyless write twice.
  const saving = useRef(false);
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
    setAckAsk(null);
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
    if (!s.pop || !b || s.busy || saving.current || !online) return { ok: false, status: 0, code: "busy", message: "" };
    saving.current = true;
    setSheet((x) => ({ ...x, busy: true, msg: "", E: {} }));
    let r: Awaited<ReturnType<typeof saveSheet>>;
    try {
      r = await saveSheet(s, b, fetch, jobId, ticket.current, reason, zone);
    } finally {
      saving.current = false;
    }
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
    } else if (r.kind === "warnings") {
      setSheet((x) => ({ ...x, busy: false }));
      setAckAsk({ warnings: r.warnings, ...(reason === undefined ? {} : { reason }) });
      return { ok: false, status: 409, code: "acknowledge_required", message: "" };
    } else if (r.kind === "reason") {
      setSheet((x) => ({ ...x, busy: false }));
      setAsking(true);
    } else if (r.kind === "stale") setSheet((x) => ({ ...x, busy: false, stale: r.stale }));
    else {
      setSheet((x) => ({ ...x, busy: false, msg: r.message }));
      // The hidden-condition sheet reads its 409 in the message line: take the latest so the next Save replaces the current report.
      if (s.pop === "PG-HC") {
        const latest = await fresh();
        if (latest) bodyRef.current = latest;
      }
    }
    return r.kind === "stale" ? { ok: false, status: 409, code: "stale_revision", message: "", details: r.stale } : { ok: false, status: 400, code: r.kind, message: r.kind === "refused" ? r.message : "" };
  }, [sheet, online, jobId, zone, closeSheet, fresh]);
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
      // A checklist segment is one press: the line's answer is a whole row, so the note on file goes with it, superseding the current row (a 409 reads who changed it).
      answer: (line, answer) => void pressAnswer(line, answer),
      note: (line) => body && openSheet("PG-NOTE", noteFields(body, line)),
      addFinding: () => body && openSheet("PG-FIND", findFields()),
      reportHidden: () => body && openSheet("PG-HC", hcFields(body)),
      photos: (ids) => setPicker({ mode: "view", ids }),
      camera: (target) => {
        const [kind, id] = target.split(":");
        const hc = body && body.hiddenCondition.current.known ? body.hiddenCondition.current.value : null;
        if (kind === "line" && id) setPicker({ mode: "link", target: { line: id } });
        else if (kind === "finding" && id) setPicker({ mode: "link", target: { findingId: id } });
        else if (kind === "lock" && hc) setPicker({ mode: "link", target: { hiddenConditionId: hc.id } });
        else say(t("Record the hidden condition first, then add photos to it."));
      },
      // Held: waste (its sheet, P-72, belongs to A35; the board's button is not drawn) and the settings chips.
      setWaste: () => {},
      openSetting: () => {},
      fix: (sectionId) => {
        setUi((u) => ({ ...u, warnOpen: true }));
        if (sectionId) setTimeout(() => document.getElementById(`pg-sec-${sectionId}`)?.focus(), 40);
      },
      toggleWarn: () => setUi((u) => ({ ...u, warnOpen: !u.warnOpen })),
      retry: reload,
      menuKey: () => {},
    }),
    // `online`, `zone`, `jobId` and `fresh` are read by pressAnswer and the camera: a stale copy would send a press the page thinks is offline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [body, navigate, openSheet, reload, online, zone, jobId, fresh],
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
    const sh = sheetBag({ s: sheet, body, jobNumber: head.jobNumber, offline: !online, zone, setField, close: closeSheet, save: () => void save(), photos: () => setPicker({ mode: "hc", chosen: (sheet.F.photoIds ?? "").split(",").filter(Boolean) }), reload: () => void takeLatest(false), keep: () => void takeLatest(true), menu });
    return { ...base, ...sh, ...(sheet.pop ? { shp: { ...((base.shp as Bag | undefined) ?? {}), ...((sh.shp as Bag | undefined) ?? {}) } } : {}) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, now, online, readAt, ui, act, office, role, timeZone, sheet, body, head, zone, save, takeLatest, closeSheet, setField]);

  /** The picker's confirm: link the one photo now, or hand the chosen photos to the hidden-condition sheet. */
  const picked = async (ids: string[]): Promise<Done> => {
    const p = picker;
    if (!p) return { ok: true, body: null };
    if (p.mode === "hc") {
      setField("photoIds", ids.join(","));
      setField("photos", String(ids.length));
      setPicker(null);
      return { ok: true, body: null };
    }
    if (p.mode !== "link" || !ids[0]) return { ok: true, body: null };
    const r = await linkPhoto(fetch, jobId, ids[0], p.target);
    if (r.ok) {
      setPicker(null);
      say(t("Photo linked."));
      await fresh();
    } else if (isStale(r)) await fresh();
    return r;
  };

  async function pressAnswer(line: string, answer: string) {
    const b = bodyRef.current;
    const l = b?.checklist.find((x) => x.line === line);
    if (!b || !l || !online || pressing.current) return;
    const cur = l.answer.known ? l.answer.value : null;
    if (cur?.answer === answer) return;
    pressing.current = true;
    const r = await recordAnswer(fetch, jobId, { line, answer, note: cur?.note ?? null, supersedesId: cur?.id ?? null });
    pressing.current = false;
    if (r.ok) say(tp("The answer for {1} is now {2}.", l.label, ANSWER_WORD[answer] ?? answer));
    else say(isStale(r) ? staleText({ changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null }, zone) : r.message);
    // After a refusal too: the page then shows what is on file now, and the next press supersedes that.
    await fresh();
  }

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
      if (asking || picker || ackAsk) return; // the reason dialog, the warnings or the photo picker on top takes the keys
      if (e.key === "Escape") closeSheet();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => syncModal(false), 0);
    };
  }, [pop, closeSheet, asking, picker, ackAsk]);

  const scoped = scope && body ? findSection(body, scope.id) : null;
  const loading = data.head === "loading" || data.inspection === "loading";
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {loading ? (
        <p className="kit-p" role="status">
          {t("Loading the job…")}
        </p>
      ) : null}
      <StatusLine text={status} />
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
              <WasteBox on={sheet.pop === "PG-SEC" && !!body && wasteBoxShown(sheet.F, body)} checked={sheet.F.waste === "yes"} toggle={(on) => setField("waste", on ? "yes" : "")} />
              {picker ? <PhotoPicker jobId={jobId} picker={picker} zone={zone} online={online} onClose={() => setPicker(null)} onPick={picked} /> : null}
              {asking && sheet.pop === "PG-EDGE" ? (
                <ReasonDialog
                  title={tp("Replace values on file · {1}", head?.jobNumber ?? "")}
                  label={t("Why the values change")}
                  hint={t("One reason covers every value that is replaced. The old values stay in the history.")}
                  confirm={t("Save the changes")}
                  empty={t("Say why it changes.")}
                  optional={t("A reason is asked for, but you can leave it blank: you are then asked to acknowledge that none was given.")}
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
              {ackAsk ? (
                <div className="sh-modal">
                  <div className="sh-scrim" aria-hidden="true" onClick={() => setAckAsk(null)} />
                  <div className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby="pg-ack-h" style={{ width: "420px" }}>
                    <div className="sh-dlgh">
                      <h2 id="pg-ack-h" tabIndex={-1}>{t("Check before saving")}</h2>
                    </div>
                    <AcknowledgeWarnings
                      warnings={ackAsk.warnings}
                      busy={sheet.busy}
                      onAcknowledge={(fp) => {
                        ticket.current.ack = [...ticket.current.ack, fp];
                        const again = ackAsk.reason;
                        setAckAsk(null);
                        void save(again);
                      }}
                    />
                    <div className="sh-acts">
                      <button type="button" className="sv-btn sv-f" onClick={() => setAckAsk(null)}>{t("Cancel")}</button>
                    </div>
                  </div>
                </div>
              ) : null}
            </>,
            host,
          )
        : null}
    </div>
  );
}

/**
 * "This total includes waste": the add-section sheet's one box the design does not have (Carson, 2026-12-10, A30 question 3: yes). The sheet's own markup is
 * generated from the design, so the box is drawn into its Area group by a portal and follows the kit's checkbox (kit-opt, kit-ind is-box). It shows only for a
 * first area typed from a report; the sheet sends it as includesWaste on that first area (sheets.ts).
 */
function WasteBox(p: { on: boolean; checked: boolean; toggle: (on: boolean) => void }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!p.on) return undefined;
    const group = document.getElementById("pg-f-sqft")?.closest("fieldset");
    if (!group) return undefined;
    const d = document.createElement("div");
    d.className = "pg-waste";
    group.insertBefore(d, group.querySelector(":scope > p[role='status']"));
    setHost(d);
    return () => {
      d.remove();
      setHost(null);
    };
  }, [p.on]);
  if (!p.on || !host) return null;
  return createPortal(
    <label className="kit-opt">
      <input id="pg-f-waste" type="checkbox" checked={p.checked} onChange={(e) => p.toggle(e.target.checked)} />
      <span className="kit-ind is-box" aria-hidden="true" />
      {t("This total includes waste")}
    </label>,
    host,
  );
}

/** A reason asked before a write that needs one (leave a section out of scope; replace edges and counts on file): nothing is sent without it. */
function ReasonDialog(p: {
  title: string;
  label: string;
  hint: string;
  confirm: string;
  empty: string;
  /** Set when the reason may be left blank: the sentence that says so (the server then warns, and Acknowledge records that none was given). */
  optional?: string;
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
    if (!reason.trim() && p.optional === undefined) return setErr(p.empty);
    setBusy(true);
    const r = await p.submit(reason.trim());
    setBusy(false);
    if (r.ok) p.onDone();
    else if (isStale(r)) setStale({ changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null });
    else if (r.code !== "acknowledge_required") setErr(r.message); // the warnings are shown over this dialog, with their Acknowledge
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
        {p.optional ? <p className="kit-p kit-muted">{p.optional}</p> : null}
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

/** The job's photos, as words (stage, when, by whom): the original's bytes are the Owner's, so nothing here draws a picture. The page does not upload; a photo is chosen from what is already synced. */
function PhotoPicker(p: { jobId: string; picker: Picker; zone: string; online: boolean; onClose: () => void; onPick: (ids: string[]) => Promise<Done> }) {
  const [photos, setPhotos] = useState<JobPhoto[] | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [chosen, setChosen] = useState<string[]>(p.picker.mode === "hc" ? p.picker.chosen : []);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const view = p.picker.mode === "view";
  const many = p.picker.mode === "hc";
  useEffect(() => {
    let alive = true;
    void listPhotos(fetch, p.jobId).then((r) => {
      if (!alive) return;
      if (r.ok) setPhotos(r.body);
      else setLoadErr(r.message);
    });
    return () => {
      alive = false;
    };
  }, [p.jobId]);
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
  const list = (photos ?? []).filter((x) => (p.picker.mode === "view" ? p.picker.ids.includes(x.id) : true));
  const toggle = (id: string) => {
    setErr("");
    setChosen((c) => (many ? (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]) : [id]));
  };
  const confirm = async () => {
    if (busy) return;
    if (!chosen.length) return setErr(t("Choose a photo."));
    setBusy(true);
    const r = await p.onPick(chosen);
    setBusy(false);
    if (!r.ok) setErr(isStale(r) ? staleText({ changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null }, p.zone) : r.message);
  };
  return (
    <div className="sh-modal">
      <div className="sh-scrim" aria-hidden="true" onClick={p.onClose} />
      <div ref={box} className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby="pg-pick-h" data-sh-pop="PG-PICK" style={{ width: "460px" }}>
        <div className="sh-dlgh">
          <h2 id="pg-pick-h" tabIndex={-1}>
            {view ? t("Photos linked here") : many ? t("Choose photos of the job") : t("Add a photo from the job")}
          </h2>
          <button type="button" className="sh-x sv-f" aria-label={t("Close the photo list")} onClick={p.onClose}>
            <svg width="14" height="14" aria-hidden="true">
              <use href="#kitg-x" />
            </svg>
          </button>
        </div>
        {loadErr ? (
          <p className="kit-refuse" role="alert">
            {loadErr}
          </p>
        ) : photos === null ? (
          <p className="kit-p" role="status">
            {t("Loading the job's photos…")}
          </p>
        ) : list.length === 0 ? (
          <p className="kit-p kit-muted">{view ? t("None of these photos is on the list yet.") : t("This job has no synced photos yet. Photos are taken in the phone view.")}</p>
        ) : (
          <div className="kit-opts" role="group" aria-label={t("The job's photos")}>
            {list.map((x) => (
              <button key={x.id} type="button" className="kit-opt sv-f" aria-pressed={chosen.includes(x.id) ? "true" : "false"} disabled={view} onClick={() => toggle(x.id)}>
                <span className="kit-ind" aria-hidden="true" />
                {photoLine(x, p.zone)}
              </button>
            ))}
          </div>
        )}
        {err ? (
          <p className="sv-err" role="alert">
            {err}
          </p>
        ) : null}
        <p className="kit-p kit-muted">{t("This page does not take photos. They are taken in the phone view.")}</p>
        <div className="sh-acts">
          <button type="button" className="sv-btn sv-f" onClick={p.onClose}>
            {view ? t("Close") : t("Cancel")}
          </button>
          {view ? null : (
            <button type="button" className="sv-btn sv-pri sv-f" disabled={busy || !p.online || photos === null} onClick={() => void confirm()}>
              {many ? t("Use these photos") : t("Link this photo")}
            </button>
          )}
        </div>
        {!p.online && !view ? (
          <p className="sh-off kit-offl" role="status">
            {t("Adding a photo needs a connection. Nothing was saved.")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
