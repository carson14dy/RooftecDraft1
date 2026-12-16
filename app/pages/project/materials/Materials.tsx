// The Materials page (A35a): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Materials.tsx)
// drawn from the page bag (./bag.ts) on the job's orders (./data.ts). The shell's own values come from the office layout's bag (Outlet context).
// P3 wires the controls: Place order, Confirm and Move delivery, pickup or delivery, the supplier, Record delivery and the line events, each by
// the sheet's Save (./save.ts), and reads the page again after a write. A control the person's role or the order's `complete` rules out is not drawn.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router";

import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import { syncModal, trapTab } from "../../../kit/Sheet";
import type { WarningView } from "../../../lib/acknowledge";
import type { MemberRole } from "../../../lib/viewer";
import { todayIn } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Materials";
import type { Bag } from "../../../ui/runtime";
import { fileProblem, fileRefusal, type KeyBook, type PickedFile, sizeText, warningsOf, withAcknowledgement } from "./actions";
import { type Actions, materialsBag, modelOf, NO_UI, TAB_IDS, type Tab, type UiState } from "./bag";
import { useMaterialsData } from "./data";
import { acceptSubstitution, chooseFulfilment, type Outcome, saveReceiptPhoto, saveSheet, type SaveEnv } from "./save";
import { canRecord, gatesOf } from "./sheets";
import type { FileSlot, Quick, Sheet } from "./ui";
import { t } from "./words";

// The kit sheets (P-73, P-75, P-76) are the shell's generated block (app/ui/generated/_shell/Sheets.tsx). It also holds the design's sample text for
// other sheets, so it loads on demand, when one of the three opens, and not with the route (client-bundle.test.ts reads static imports only).
const KitSheets = lazy(() =>
  import("../../../ui/generated/_shell/Sheets").then((m) => ({
    default: function KitSheets({ v }: { v: Bag }) {
      useEffect(() => {
        syncModal(false);
        document.getElementById("kit-sheet-s-h")?.focus();
      }, []);
      return <>{m.Sheets(v)}</>;
    },
  })),
);

/** The heading each sheet puts focus on when it opens. */
const FOCUS: Record<string, string> = { line: "pg-line-h", act: "pg-act-h", place: "pg-71-h", conf: "pg-conf-h", sup: "pg-sup2-h", rec: "kit-sheet-s-h", supadd: "kit-sheet-s-h", move: "kit-sheet-s-h", rcpt: "pg-rcpt-h", cost: "pg-cost-h" };

export function Materials({ office, toast, jobId, role, timeZone }: { office: Bag; toast?: { show: (text: string, undo?: (() => void) | null) => void }; jobId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab: Tab = TAB_IDS.find((x) => x === asked) ?? "picklist";
  const { data, reload } = useMaterialsData(jobId, role);
  // The clock is read only after mount (the frame's due chip is the one text that reads it), so the server's render and the first client render match.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // The sheet is modal: while it is open the app behind it is inert (app/kit/Sheet.ts), so it is drawn on the body, beside the app.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  const [ui, setUi] = useState<UiState>(NO_UI);
  // What a write said goes to the shell's toast (the office layout hands its popup manager through the Outlet context, with the frame bag).
  // The office popup manager's toast (app/routes/project-*.tsx passes it beside the frame bag, from useOffice()).
  const toastOf = toast;
  const toastRef = useRef(toastOf);
  toastRef.current = toastOf;
  const say = useCallback((text: string) => toastRef.current?.show(text, null), []);
  const uiRef = useRef(ui);
  uiRef.current = ui;
  // What a write needs that is not typed text: the chosen files, one key per intent, the documents already filed.
  // Warnings that never stop a write (Gates 3; docs/spec/acknowledge.md): a write the server answers 409 acknowledge_required is shown with an Acknowledge
  // button; the person's press adds its fingerprint and the same action runs again, its requests carrying `acknowledge` (./actions.ts withAcknowledgement).
  const ack = useRef<string[]>([]);
  const captured = useRef<WarningView[] | null>(null);
  const again = useRef<(() => void) | null>(null);
  const [warnings, setWarnings] = useState<WarningView[]>([]);
  const ackFetch = useCallback<typeof fetch>(async (input, init) => {
    const res = await fetch(input, typeof input === "string" ? withAcknowledgement(input, init, ack.current) : init);
    if (res.status === 409) {
      try {
        captured.current = warningsOf(res.status, await res.clone().json()) ?? captured.current;
      } catch {
        // not JSON: no warnings
      }
    }
    return res;
  }, []);
  const files = useRef<Partial<Record<FileSlot, File>>>({});
  const keys = useRef<KeyBook>(new Map());
  const filed = useRef(new Map<string, string>());

  // Another job: nothing of the last one stays (an open sheet, typed text, a notice, the keys and files of an unfinished write).
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current === jobId) return;
    lastJob.current = jobId;
    files.current = {};
    keys.current.clear();
    filed.current.clear();
    setUi(NO_UI);
  }, [jobId]);

  const today = now ? todayIn(now, timeZone ?? "America/Chicago") : null;
  const body = typeof data.materials === "string" ? null : data.materials;
  const model = useMemo(() => (body ? modelOf(body) : null), [body]);
  const envOf = useCallback((): SaveEnv | null => {
    if (!body || !model || !today) return null;
    const sched = typeof data.schedule === "string" ? null : data.schedule.schedule.delivery;
    return { f: ackFetch, jobId, today, ui: uiRef.current, files: files.current as Partial<Record<FileSlot, PickedFile>>, keys: keys.current, filed: filed.current, m: model, body, exec: model.exec, dv: sched && sched.status !== "cancelled" ? sched : null, head: sched, noConfirmFile: role === "general_contractor" };
  }, [body, model, today, data.schedule, jobId, role, ackFetch]);

  const finish = useCallback((o: Outcome) => {
    if (o.done) {
      ack.current = [];
      captured.current = null;
      setWarnings([]);
      keys.current.clear();
      filed.current.clear();
      files.current = {};
      setUi(NO_UI);
      say(o.notice);
      reload();
      return;
    }
    // A warning is not a refusal: its sentence and Acknowledge button replace the message, and nothing is written until the press.
    const asked = captured.current;
    captured.current = null;
    setWarnings(asked ?? []);
    setUi((u) => ({ ...u, busy: false, err: o.err ?? {}, msg: asked ? "" : (o.msg ?? ""), stale: !!o.stale }));
    // A stale refusal reads again at once: the kit sheets have no Reload control of their own, so a retry would send the old head again.
    // Warned: nothing is re-read, so a folded row is split the same way (the same keys) when the person presses Acknowledge and the write is sent again.
    if (!asked && (o.reload || o.stale)) reload();
  }, [reload, say]);

  const closeAll = useCallback(() => {
    ack.current = [];
    captured.current = null;
    setWarnings([]);
    files.current = {};
    filed.current.clear();
    setUi(NO_UI);
  }, []);
  const act: Actions = useMemo(() => {
    const chosen = (slot: FileSlot, file: File | null | undefined) => {
      if (!file) return;
      const refused = fileRefusal(role, slot);
      if (refused) {
        delete files.current[slot];
        setUi((u) => ({ ...u, files: { ...u.files, [slot]: undefined }, err: slot === "confirm" ? { ...u.err, file: refused } : slot === "photo" ? { ...u.err, photo: refused } : u.err, msg: slot === "drop" ? refused : "" }));
        return;
      }
      const problem = fileProblem(file);
      const errKey = slot === "confirm" ? "file" : "photo";
      if (problem) {
        delete files.current[slot];
        setUi((u) => ({ ...u, files: { ...u.files, [slot]: undefined }, err: { ...u.err, [errKey]: problem }, msg: "" }));
        return;
      }
      files.current[slot] = file;
      setUi((u) => ({ ...u, files: { ...u.files, [slot]: `${file.name} · ${sizeText(file.size)}` }, err: { ...u.err, [errKey]: "" }, msg: "" }));
    };
    return {
      go: (href) => navigate(href),
      tab: (id) => {
        setParams(id === "picklist" ? {} : { tab: id }, { replace: true });
        // The arrow keys move between tabs: focus follows the chosen tab.
        setTimeout(() => document.getElementById("pg-tab-" + id)?.focus(), 0);
      },
      openLine: (id) => setUi({ ...NO_UI, line: id }),
      closeSheet: closeAll,
      retry: reload,
      menuKey: () => {},
      open: (sheet: Exclude<Sheet, "">, init) => {
        files.current = {};
        const exec = model?.exec ?? null;
        const start: Record<string, string> =
          sheet === "place" && exec ? { sup: exec.effectiveSupplierId ?? "", mode: exec.effectiveFulfilment === "undecided" ? "" : exec.effectiveFulfilment } : {};
        setUi((u) => ({ ...NO_UI, line: sheet === "act" ? u.line : "", sheet, mode: init?.mode ?? "", actRow: init?.row ?? "", f: { ...start, ...init?.f } }));
      },
      field: (k, v) => {
        setWarnings([]);
        setUi((u) => ({ ...u, f: { ...u.f, [k]: v }, err: { ...u.err, [k]: "" }, msg: "", stale: false }));
      },
      save: () => {
        if (uiRef.current.busy) return;
        const env = envOf();
        if (!env) return;
        setUi((u) => ({ ...u, busy: true, msg: "" }));
        captured.current = null;
        again.current = () => act.save();
        void saveSheet(env).then(finish);
      },
      pickFile: (slot) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
        input.onchange = () => chosen(slot, input.files?.[0]);
        input.click();
      },
      fileChosen: chosen,
      quick: (q: Quick) => {
        const env = envOf();
        if (!env || uiRef.current.busy) return;
        setUi((u) => ({ ...u, busy: true }));
        captured.current = null;
        again.current = () => act.quick(q);
        void (q.kind === "fulfil" ? chooseFulfilment(env, q) : acceptSubstitution(env, q.row)).then((o) => {
          if (o.done) finish(o);
          else {
            setUi((u) => ({ ...u, busy: false }));
            const asked = captured.current;
            captured.current = null;
            setWarnings(asked ?? []);
            if (o.msg && !asked) say(o.msg);
            if (!asked && (o.stale || o.reload)) reload();
          }
        });
      },
      // The receipt photo is filed at once, with no sheet: the picker opens, and the chosen file goes up as a job document of kind receipt.
      receiptPick: () => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
        input.onchange = () => act.receiptFile(input.files?.[0]);
        input.click();
      },
      receiptFile: (file) => {
        if (!file || uiRef.current.busy) return;
        const env = envOf();
        if (!env) return;
        setUi((u) => ({ ...u, busy: true }));
        void saveReceiptPhoto(env, file).then((o) => {
          if (o.done) finish(o);
          else {
            setUi((u) => ({ ...u, busy: false }));
            if (o.msg) say(o.msg);
          }
        });
      },
      reload: () => {
        setUi((u) => ({ ...u, stale: false, msg: "" }));
        reload();
      },
      keep: () => {
        setUi((u) => ({ ...u, stale: false, msg: "" }));
        reload();
      },
    };
  }, [navigate, reload, setParams, model, envOf, finish, closeAll, role]);
  const v = useMemo(() => materialsBag({ jobId, role, timeZone, tab, data, now, ui, act, office }), [jobId, role, timeZone, tab, data, now, ui, act, office]);

  // A sheet is modal: Tab stays inside, the page behind is inert, Escape closes it and focus goes back to the control that opened it.
  const sheetKey = ui.sheet || (ui.line ? "line" : "");
  const close = closeAll;
  useEffect(() => {
    if (!sheetKey) return undefined;
    const from = document.activeElement as HTMLElement | null;
    syncModal(false);
    document.getElementById(FOCUS[sheetKey] ?? "pg-line-h")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => {
        syncModal(false);
        if (from && document.contains(from)) from.focus();
      }, 0);
    };
  }, [sheetKey, close]);

  // One line the page has no key for: the pick list table link the frame has no slot for.
  const gates = gatesOf(role, data.levels, data.assignedToMe);
  const acknowledge = useCallback((fingerprint: string) => {
    ack.current = [...new Set([...ack.current, fingerprint])];
    again.current?.();
  }, []);
  const exec = model?.exec ?? null;

  const loading = data.head === "loading" || data.materials === "loading";
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {loading ? (
        <p className="kit-p" role="status">
          {t("Loading the order…")}
        </p>
      ) : null}
      {exec && model && canRecord(model, gates) ? (
        <p className="kit-p">
          <a className="kit-act sv-f" href={`/api/material-orders/${encodeURIComponent(exec.id)}/pick-list.csv`}>
            {t("Pick list (table)")}
          </a>
        </p>
      ) : null}
      {Page(v)}
      {warnings.length ? <WarningsHost warnings={warnings} onAcknowledge={acknowledge} busy={ui.busy} modal={sheetKey} /> : null}
      {host
        ? createPortal(
            <div data-sh-words style={{ display: "contents" }}>
              {PageAfter(v)}
              {v.kitSheetS ? (
                <Suspense fallback={null}>
                  <KitSheets v={v} />
                </Suspense>
              ) : null}
            </div>,
            host,
          )
        : null}
    </div>
  );
}

/**
 * The warnings of the write the person just tried (Gates 3). With a sheet open they sit inside its box (the page behind is inert and Tab stays in the
 * box, app/kit/Sheet.ts modalBox), at its end; with none (a control that writes at once) they sit under the page.
 */
function WarningsHost({ warnings, onAcknowledge, busy, modal }: { warnings: WarningView[]; onAcknowledge: (fingerprint: string) => void; busy: boolean; modal: string }) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!modal) {
      setBox(null);
      return undefined;
    }
    const all = document.querySelectorAll<HTMLElement>('[aria-modal="true"]');
    const dlg = all.length ? all[all.length - 1]! : null;
    if (!dlg) return undefined;
    const el = document.createElement("div");
    dlg.appendChild(el);
    setBox(el);
    return () => {
      el.remove();
      setBox(null);
    };
  }, [modal]);
  const block = <AcknowledgeWarnings warnings={warnings} onAcknowledge={onAcknowledge} busy={busy} />;
  if (!modal) return block;
  return box ? createPortal(block, box) : null;
}
