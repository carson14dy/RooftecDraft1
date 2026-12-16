// The Pipeline page (A27a): the generated page's Page and PageAfter (app/ui/generated/_pages/Pipeline.tsx) drawn from the page bag
// (./bag.ts) on the data of ./list.ts. The shell's own values and the one popup manager come from the office layout (useOffice()).
//
// A27b: the List/Board switch and the board (a drop opens the Move sheet with the column's step chosen and moves nothing until Move is
// pressed), the lead work list, the row menu, the Archive, and three sheets drawn from the design's own markup, on the Settings page's pattern
// (app/pages/settings/SettingsPage.tsx): P-23 Move to a step (the shell's Sheets block), and K6, the reason dialog, for Retire and Restore (the
// kit's Kit block). Each runs once however often it is pressed, shows its error in the sheet, and reads the lists again when it is done. The
// server decides every move (POST /api/pipeline/:id/move); the sheet only previews what planMove says.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { STEP_GROUPS, STEP_LABELS, STEPS, type Step } from "@rooftec/domain";

import { api, ApiError } from "../../lib/api";
import { acknowledgeRequired, withAcknowledged, type WarningView } from "../../lib/acknowledge";
import { AcknowledgeWarnings } from "../../kit/AcknowledgeWarnings";
import { focusMenu, menuKey } from "../../kit/Menu";
import { useOffice } from "../../shell/office-context";
import { Page, PageAfter } from "../../ui/generated/_pages/Pipeline";
import { Kit } from "../../ui/generated/_shell/Kit";
import { Sheets } from "../../ui/generated/_shell/Sheets";
import type { Bag } from "../../ui/runtime";
import { pipelineBag, type Chip, type Sort, type View } from "./bag";
import { usePipelineList } from "./list";
import { DROP_STEP, groupOf, lockText, mayMoveFrom, mayRetire, type PreviewInput } from "./moves";
import { moveSheetBag, reasonErrs, reasonSheetBag, retireKeyOf, type ReasonKind } from "./sheets";

interface Who {
  userId: string;
  companyId: string;
  role: string;
  initials: string;
  timeZone?: string;
}

/** The design's fragments: #stage-<group> emphasizes a group, #step=<step> and #archive show a step's jobs. A fragment that names nothing real is ignored. */
export function readHash(hash: string): { step?: string; hl?: string } {
  const o = new Map<string, string>();
  for (const kv of hash.replace(/^#/, "").split("&")) {
    const at = kv.indexOf("=");
    if (at > 0) o.set(kv.slice(0, at), kv.slice(at + 1));
    else if (kv) o.set(kv, "");
  }
  const g = [...o.keys()].find((k) => k.startsWith("stage-"));
  const group = g?.slice(6) ?? "";
  const step = o.has("archive") ? "lost-dead" : o.get("step") ?? "";
  if (step && (STEPS as readonly string[]).includes(step)) return { step, hl: STEP_GROUPS.find((x) => (x.steps as readonly string[]).includes(step))?.key };
  if (group && STEP_GROUPS.some((x) => x.key === group)) return { step: "", hl: group };
  return {};
}

/** The Move sheet's own state: the job, where it is, the step chosen, what the preview read, and the one request. */
interface MoveSheet { id: string; job: string; current: string; chosen: string; revision: number | undefined; preview: PreviewInput | null; failed: boolean; err: string; busy: boolean; warnings: WarningView[]; acked: string[] }
/** The reason dialog's: Retire or Restore, the job, the reason chosen and typed, the job's own revision (read when it opened) and the one request. */
interface ReasonSheet { kind: ReasonKind; id: string; job: string; list: string; text: string; err: { list?: string; text?: string }; msg: string; busy: boolean; revision: number | null }

const STALE = "This job changed since you opened this. Close it and open it again.";
const messageOf = (e: unknown) => (e instanceof ApiError ? (e.status === 409 && e.code === "stale_revision" ? STALE : e.message) : "Could not save. Check the connection and try again.");
const triggerOf = (e: unknown) => ((e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null) as Element | null;

export function Pipeline({ who }: { who: Who }) {
  const { bag: office, m } = useOffice();
  const navigate = useNavigate();
  // Sales open on their own jobs, as the design does; everyone else on all open jobs.
  const [chip, setChip] = useState<Chip>(who.role === "estimator" ? "mine" : "all");
  const [sort, setSort] = useState<Sort>("last");
  const [step, setStep] = useState("");
  const [hl, setHl] = useState("");
  const [message, say] = useState("");
  const [menu, setMenu] = useState<{ right: number; top: number } | null>(null);
  const [view, setView] = useState<View>("list");
  const [drag, setDrag] = useState<{ id: string; over: string } | null>(null);
  const [rowMenu, setRowMenu] = useState<{ id: string; right: number; top: number } | null>(null);
  const [move, setMove] = useState<MoveSheet | null>(null);
  const [reason, setReason] = useState<ReasonSheet | null>(null);
  const [fileWarn, setFileWarn] = useState<{ id: string; warnings: WarningView[]; acked: string[]; busy: boolean } | null>(null);
  // A press while a request is out does nothing (K5): the ref answers at once, before the state has drawn "Moving…".
  const out = useRef(false);
  const list = usePipelineList(who, { chip, sort, step, view });
  // The clock is read only after mount: the server and the first client render have none, so a minute rolling over between them cannot break hydration.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // Offline is read after mount too (navigator does not exist on the server): the "As of" line shows only while offline.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const read = () => setOffline(navigator.onLine === false);
    read();
    window.addEventListener("online", read);
    window.addEventListener("offline", read);
    return () => { window.removeEventListener("online", read); window.removeEventListener("offline", read); };
  }, []);
  // The fragment is read after mount and when it changes (the Dashboard's strip links here with #stage-<group>).
  useEffect(() => {
    const read = () => {
      const h = readHash(window.location.hash);
      if (h.step !== undefined) setStep(h.step);
      if (h.hl !== undefined) setHl(h.hl);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  // The sort menu and the row menu are this page's own (the office frame's popups do not know them): each closes on Escape, on a press outside it
  // and on a pick, and gives focus back to its button.
  const closeMenus = useCallback(() => { setMenu(null); setRowMenu(null); }, []);
  useEffect(() => {
    if (!menu) return;
    const el = document.getElementById("pg-sort-menu");
    if (el) focusMenu(el);
    const close = (back: boolean) => { setMenu(null); if (back) document.getElementById("pg-sort-b")?.focus(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(true); };
    const press = (e: Event) => { const t = e.target as Element | null; if (!t?.closest?.("#pg-sort-menu, #pg-sort-b")) close(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press, true);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press, true); };
  }, [menu]);
  const rowMenuId = rowMenu?.id;
  useEffect(() => {
    if (!rowMenuId) return;
    const el = document.getElementById("pg-row-menu");
    if (el) focusMenu(el);
    const job = () => [...(list.data !== "loading" && typeof list.data === "object" ? list.data.rows : []), ...(typeof list.board === "object" ? list.board.rows : [])].find((r) => r.id === rowMenuId)?.jobNumber;
    const close = (back: boolean) => { setRowMenu(null); if (back) document.getElementById(`pg-more-${job()}`)?.focus(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(true); };
    const press = (e: Event) => { const t = e.target as Element | null; if (!t?.closest?.("#pg-row-menu, .pg-more")) close(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press, true);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press, true); };
  }, [rowMenuId]);

  const toggleSort = useCallback((e: { currentTarget: EventTarget | null }) => {
    const r = (e.currentTarget as Element | null)?.getBoundingClientRect?.();
    setRowMenu(null);
    setMenu((x) => (x || !r ? null : { right: r.right + window.scrollX, top: r.bottom + window.scrollY + 6 }));
  }, []);

  // ---- The row a job id names, wherever the page has it: the jobs list, the board's open jobs, the retired jobs.
  const rowOf = (id: string) =>
    [list.data, list.board, list.archive].flatMap((d) => (typeof d === "object" ? d.rows : [])).find((r) => r.id === id);
  const toast = (t: string) => m.toast.show(t);
  /** A write is done: close the sheet for good and read every list again. */
  const done = (text: string) => { m.close(true); setMove(null); setReason(null); list.reload(); say(text); toast(text); };
  const jobTrigger = (job: string, e: unknown): Element | null => triggerOf(e)?.closest?.("[data-sh-pop], #pg-row-menu") ? document.getElementById(`pg-more-${job}`) ?? document.getElementById(`pg-mv-${job}`) : triggerOf(e) ?? document.getElementById(`pg-mv-${job}`);

  // ---- P-23, Move to a step. The page reads the job (GET /api/projects/:id) for the preview: its stage states and whether it is retired.
  const openMove = (id: string, e: unknown, target?: Step) => {
    const r = rowOf(id);
    if (!r) return;
    if (!mayMoveFrom(who.role, r.step)) return say("You cannot move this job.");
    // A drop on a step this person cannot reach says why and opens nothing (the sheet would lock it too).
    const locked = target ? lockText(who.role, r.step, target, null) : "";
    if (locked) return say(locked);
    setRowMenu(null);
    setMove({ id, job: r.jobNumber, current: r.step, chosen: target ?? r.step, revision: r.moveRevision, preview: null, failed: false, err: "", busy: false, warnings: [], acked: [] });
    m.open("P-23", jobTrigger(r.jobNumber, e));
    api<{ stages: Array<{ key: string; state: string }>; retirement_reason: string | null }>("GET", `/api/projects/${id}`).then(
      (p) => setMove((s) => (s && s.id === id ? { ...s, preview: { stages: Object.fromEntries(p.stages.map((x) => [x.key, x.state])) as PreviewInput["stages"], retiredReason: p.retirement_reason ?? null } } : s)),
      () => setMove((s) => (s && s.id === id ? { ...s, failed: true } : s)),
    );
  };
  /** One request of the move. A 409 acknowledge_required is not a refusal: its warnings are shown, and Acknowledge sends the same request again (withAcknowledged). */
  const sendMove = (s: MoveSheet, acked: string[]) => {
    out.current = true;
    setMove({ ...s, busy: true, err: "", acked });
    const label = STEP_LABELS[s.chosen as Step];
    const body = { step: s.chosen, revision: s.revision };
    api("POST", `/api/pipeline/${s.id}/move`, acked.length ? withAcknowledged(body, acked) : body).then(
      () => done(`${s.job} moved to ${label}. Nothing was signed, paid, delivered or readied.`),
      (e) => {
        const w = acknowledgeRequired(e);
        if (w) return setMove((x) => (x && x.id === s.id ? { ...x, busy: false, err: "", warnings: w, acked } : x));
        setMove((x) => (x && x.id === s.id ? { ...x, busy: false, err: messageOf(e), warnings: [], acked: [] } : x));
        if (e instanceof ApiError && e.status === 409) list.reload();
      },
    ).finally(() => { out.current = false; });
  };
  const saveMove = () => {
    const s = move;
    if (!s || out.current) return;
    if (!s.chosen || s.chosen === s.current) return setMove({ ...s, err: "Choose a different step." });
    const locked = lockText(who.role, s.current, s.chosen as Step, s.preview);
    if (locked) return setMove({ ...s, err: locked });
    if (s.revision === undefined) return setMove({ ...s, err: "This job's revision is not known. Close this and reload the list." });
    sendMove(s, []);
  };
  /** Acknowledge one warning of the move. The request goes again once every warning the server named has been acknowledged. */
  const acknowledgeMove = (fingerprint: string) => {
    const s = move;
    if (!s || out.current) return;
    const acked = [...new Set([...s.acked, fingerprint])];
    if (s.warnings.every((w) => w.acknowledged || acked.includes(w.fingerprint))) sendMove(s, acked);
    else setMove({ ...s, acked });
  };

  // ---- K6, the reason dialog: Retire (a reason from the list) and Restore (words). Both send the job's own revision, read when the dialog opens.
  const openReason = (kind: ReasonKind, id: string, e: unknown) => {
    const r = rowOf(id);
    if (!r || !mayRetire(who.role)) return;
    setRowMenu(null);
    setReason({ kind, id, job: r.jobNumber, list: "", text: "", err: {}, msg: "", busy: false, revision: null });
    m.open("K6", jobTrigger(r.jobNumber, e));
    api<{ revision: number }>("GET", `/api/projects/${id}`).then(
      (p) => setReason((s) => (s && s.id === id ? { ...s, revision: p.revision } : s)),
      () => setReason((s) => (s && s.id === id ? { ...s, msg: "The job could not be read. Close this and try again." } : s)),
    );
  };
  const confirmReason = () => {
    const s = reason;
    if (!s || out.current) return;
    const err = reasonErrs(s.kind, s);
    if (Object.keys(err).length) return setReason({ ...s, err, msg: "" });
    if (s.revision === null) return setReason({ ...s, msg: "Still reading the job. Try again in a moment." });
    const body = s.kind === "retire" ? { reason: retireKeyOf(s.list), revision: s.revision } : { reason: s.text.trim().slice(0, 500), revision: s.revision };
    out.current = true;
    setReason({ ...s, busy: true, err: {}, msg: "" });
    api("POST", `/api/projects/${s.id}/${s.kind}`, body).then(
      () => done(s.kind === "retire" ? `${s.job} retired. Restore it from the Archive if it comes back.` : `${s.job} restored. It is back in the open list.`),
      (e) => { setReason((x) => (x && x.id === s.id ? { ...x, busy: false, msg: messageOf(e) } : x)); if (e instanceof ApiError && e.status === 409) list.reload(); },
    ).finally(() => { out.current = false; });
  };

  // ---- File an inquiry as a lead (POST /api/inquiries/:id/file): one press at a time; the lists are read again.
  // A filed-again (dismissed) inquiry answers 409 acknowledge_required: the warnings show, and Acknowledge sends the same request again.
  const fileInquiry = (id: string, acked: string[] = []) => {
    if (out.current) return;
    out.current = true;
    setFileWarn((x) => (x ? { ...x, busy: true } : x));
    api<{ project: { jobNumber?: string } }>("POST", `/api/inquiries/${id}/file`, acked.length ? withAcknowledged({}, acked) : {}).then(
      (r) => { setFileWarn(null); list.reload(); const n = r?.project?.jobNumber; say(n ? `Filed as ${n}.` : "Filed as a lead."); toast(n ? `Filed as ${n}.` : "Filed as a lead."); },
      (e) => {
        const w = acknowledgeRequired(e);
        if (w) return setFileWarn({ id, warnings: w, acked, busy: false });
        setFileWarn(null);
        say(messageOf(e)); toast(messageOf(e));
      },
    ).finally(() => { out.current = false; });
  };
  const acknowledgeFile = (fingerprint: string) => {
    const f = fileWarn;
    if (!f || out.current) return;
    const acked = [...new Set([...f.acked, fingerprint])];
    if (f.warnings.every((w) => w.acknowledged || acked.includes(w.fingerprint))) fileInquiry(f.id, acked);
    else setFileWarn({ ...f, acked });
  };

  // ---- The board's drag. A drop opens the Move sheet with the column's step chosen (Lost & Dead opens Retire); nothing moves until the sheet's Move.
  const drop = (group: string) => {
    const id = drag?.id;
    setDrag(null);
    const r = id ? rowOf(id) : undefined;
    if (!r) return;
    if (groupOf(r.step) === group) return;
    const el = document.getElementById(`pg-mv-${r.jobNumber}`);
    if (group === "lost-dead") return mayRetire(who.role) ? openReason("retire", r.id, { currentTarget: el }) : say("You cannot retire this job.");
    const target = DROP_STEP[group];
    if (target) openMove(r.id, { currentTarget: el }, target);
  };

  const sheets = !!office.shp?.P23 || !!office.shp?.K6;
  const v = useMemo(
    () => {
      const sheetBag = office.shp?.P23 && move
        ? moveSheetBag({ job: move.job, role: who.role, current: move.current, chosen: move.chosen, preview: move.preview, previewFailed: move.failed, err: move.err, busy: move.busy, pick: (s) => setMove((x) => (x ? { ...x, chosen: s, err: "", warnings: [], acked: [] } : x)), save: saveMove })
        : office.shp?.K6 && reason
          ? reasonSheetBag({ kind: reason.kind, job: reason.job, list: reason.list, text: reason.text, err: reason.err, msg: reason.msg, busy: reason.busy, pick: (l) => setReason((x) => (x ? { ...x, list: l, err: {} } : x)), type: (t) => setReason((x) => (x ? { ...x, text: t.slice(0, 500), err: { ...x.err, text: undefined } } : x)), confirm: confirmReason })
          : {};
      return {
        ...pipelineBag({
          data: list.data, fetchedAt: list.fetchedAt, offline, chip, sort, step, hl, now, timeZone: who.timeZone, me: { userId: who.userId, initials: who.initials }, roles: list.roles, message,
          role: who.role, view, archive: list.archive, board: list.board, inquiries: list.inquiries, drag: drag ?? undefined, rowMenu: rowMenu ?? undefined,
          sortOpen: !!menu, sortAnchor: menu ?? undefined,
          // The menus' keys: arrows move between their items, Tab closes them.
          office: { ...office, shMenuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => menuKey(e, closeMenus) },
          act: {
            chip: setChip,
            sort: (s) => { setSort(s); setMenu(null); },
            toggleSort,
            step: (s) => { setStep(s); setHl(s ? STEP_GROUPS.find((g) => (g.steps as readonly string[]).includes(s))?.key ?? "" : ""); if (s) setView("list"); },
            group: (g) => { setHl(g); setStep(""); },
            view: (x) => { setView(x); if (x === "board") { setStep(""); setHl(""); } setRowMenu(null); },
            // K2 (open items, fixed by A27a): the Retry button goes when the list reloads, so focus moves to the jobs panel, not the page body.
            retry: () => {
              list.retry();
              const panel = document.getElementById("pg-jobs");
              if (panel) { panel.setAttribute("tabindex", "-1"); panel.focus({ preventScroll: true }); }
            },
            say,
            dragStart: (id) => { setRowMenu(null); setDrag({ id, over: "" }); },
            dragOver: (g) => setDrag((d) => (d ? { ...d, over: g } : d)),
            dragLeave: () => setDrag((d) => (d ? { ...d, over: "" } : d)),
            drop,
            dragEnd: () => setDrag(null),
            file: (id) => { setFileWarn(null); fileInquiry(id); },
            rowMenu: (id, e) => {
              const r = (e.currentTarget as Element | null)?.getBoundingClientRect?.();
              setMenu(null);
              setRowMenu((x) => (x?.id === id || !r ? null : { id, right: r.right + window.scrollX, top: r.bottom + window.scrollY + 6 }));
            },
            moveTo: openMove,
            retire: (id, e) => openReason("retire", id, e),
            restore: (id, e) => openReason("restore", id, e),
            // The design's P-26 draws sample text, so the next action is changed on the job's own page.
            nextAction: (id) => { setRowMenu(null); void navigate(`/projects/${id}`); },
          },
        }),
        ...sheetBag,
      };
    },
    [list.data, list.fetchedAt, list.roles, list.retry, list.archive, list.board, list.inquiries, offline, chip, sort, step, hl, now, who.timeZone, who.userId, who.initials, who.role, message, menu, rowMenu, view, drag, move, reason, office, toggleSort, closeMenus],
  );
  return (
    // data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts); the portal is outside the root, so it carries its own.
    <div data-sh-words style={{ display: "contents" }}>
      {Page(v)}
      {PageAfter(v)}
      {/* The sheets are drawn outside <main>, as the sample frame draws them. Kit carries the shared icon symbols and the reason dialog. */}
      {move && move.warnings.length && typeof document !== "undefined" ? createPortal(
        // Top right, clear of the centred Move sheet: at the bottom it sat on the sheet's Cancel and Move buttons.
        <div data-sh-words style={{ position: "fixed", right: 16, top: 16, zIndex: 1000, width: 340, maxWidth: "calc(100vw - 32px)", background: "#fff", borderRadius: 8, boxShadow: "0 8px 30px rgba(0,0,0,.25)", padding: 16 }}>
          <AcknowledgeWarnings
            warnings={move.warnings.filter((w) => !move.acked.includes(w.fingerprint))}
            busy={move.busy}
            onAcknowledge={acknowledgeMove}
          />
        </div>,
        document.body,
      ) : null}
      {fileWarn && typeof document !== "undefined" ? createPortal(
        <div data-sh-words style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 1000, width: 420, maxWidth: "92vw", background: "#fff", borderRadius: 8, boxShadow: "0 8px 30px rgba(0,0,0,.25)", padding: 16 }}>
          <AcknowledgeWarnings warnings={fileWarn.warnings.filter((w) => !fileWarn.acked.includes(w.fingerprint))} busy={fileWarn.busy} onAcknowledge={acknowledgeFile} />
        </div>,
        document.body,
      ) : null}
      {sheets && typeof document !== "undefined" ? createPortal(<div data-sh-words style={{ display: "contents" }}>{Kit(v)}{office.shp?.P23 ? Sheets(v) : null}</div>, document.body) : null}
    </div>
  );
}
