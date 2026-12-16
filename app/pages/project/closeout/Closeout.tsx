// The Closeout page (A37 screen): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Closeout.tsx) drawn from the page
// bag (./bag.ts) on the job's closeout read (./data.ts). Each sheet's Save calls the real route (./save.ts) and the page reads again after a write. The job's Closeout tab at
// `projects/:id/closeout`.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { newKey } from "../../../lib/api";
import type { MemberRole } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { dayText, todayIn } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Closeout";
import type { Bag } from "../../../ui/runtime";
import { type Actions, closeoutBag, NO_UI, type UiState } from "./bag";
import { useCloseoutData } from "./data";
import { pressStorm, runSave } from "./save";
import { SEND_PURPOSE } from "./send";
import { useCloseoutSend } from "./SendPanels";
import { isSampleHead, SAMPLE_NO_SEND } from "../../../lib/sample-send";

// The kit sheets (P-89, P-90, P-94) are the shell's generated block (app/ui/generated/_shell/Sheets.tsx). It also holds the design's sample text for other sheets, so it loads on
// demand, when one of the three opens, and not with the route (client-bundle.test.ts reads static imports only).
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
const FOCUS: Record<string, string> = { md: "pg-md-h", walk: "pg-wk-h", rec: "pg-91-h", doc: "pg-92-h", rev: "pg-rv-h", reg: "pg-rg-h", close: "pg-cl-h", punch: "kit-sheet-s-h", fix: "kit-sheet-s-h", cb: "kit-sheet-s-h" };

export function Closeout({ office, toast, jobId, role, timeZone, viewing }: { office: Bag; toast?: { show: (text: string, undo?: (() => void) | null) => void }; jobId: string; role: MemberRole; timeZone?: string; viewing?: boolean }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { data, reload } = useCloseoutData(jobId, role);
  const dataRef = useRef(data);
  dataRef.current = data;
  // The clock is read only after mount, so the server's render and the first client render match.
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
  const uiRef = useRef(ui);
  uiRef.current = ui;
  // One idempotency key per intent: a new one when a sheet opens and when a field changes.
  const key = useRef(newKey());
  // The office popup manager's toast (app/routes/project-*.tsx passes it beside the frame bag, from useOffice()).
  const toastOf = toast;
  const toastRef = useRef(toastOf);
  toastRef.current = toastOf;
  const say = useCallback((text: string) => toastRef.current?.show(text, null), []);

  // Another job: nothing of the last one stays (an open sheet, typed text, the key of an unfinished write).
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current === jobId) return;
    lastJob.current = jobId;
    key.current = newKey();
    setUi(NO_UI);
  }, [jobId]);

  const zone = timeZone ?? "America/Chicago";
  const today = now ? todayIn(now, zone) : null;
  const closeout = typeof data.closeout === "string" ? null : data.closeout;
  // The send controls of a stored certificate or warranty (./SendPanels.tsx): the document row's button opens the ask; the panels draw nothing while idle.
  const sendOpen = useRef<(doc: keyof typeof SEND_PURPOSE, channel: "email" | "text") => void>(() => {});
  // One press of the open sheet's Save: the same request, with the fingerprints acknowledged so far. A warning the server asks for is shown, not refused.
  const runSheet = useCallback(
    (cur: UiState) => {
      if (cur.busy || !closeout || !today) return;
      setUi((u) => ({ ...u, busy: true, msg: "", warnings: [] }));
      void runSave({ jobId, ui: cur, c: closeout, today, key: key.current, contact: data.contact, dayText }).then((o) => {
        if (o.done) {
          key.current = newKey();
          setUi(NO_UI);
          say(o.notice);
          reload();
          return;
        }
        setUi((u) => ({ ...u, busy: false, err: o.err ?? {}, msg: o.msg ?? "", warnings: o.warnings ?? [] }));
        if (o.reload) reload();
        const first = o.err ? Object.keys(o.err).find((k) => o.err![k]) : undefined;
        if (first) setTimeout(() => (document.getElementById("pg-f-" + first) ?? document.getElementById("kit-f-" + first))?.focus(), 0);
      });
    },
    [closeout, today, jobId, data.contact, reload, say],
  );
  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      retry: reload,
      menuKey: () => {},
      open: (sheet, init) => {
        key.current = newKey();
        const { f, ...rest } = init ?? {};
        setUi({ ...NO_UI, ...rest, sheet, f: f ?? {} });
      },
      close: () => setUi(NO_UI),
      field: (k, v) => {
        key.current = newKey();
        setUi((u) => ({ ...u, f: { ...u.f, [k]: v }, err: { ...u.err, [k]: "" }, msg: "", warnings: [], ack: [] }));
      },
      notice: say,
      send: (doc, channel) => (isSampleHead(dataRef.current.head) ? say(SAMPLE_NO_SEND) : sendOpen.current(doc, channel)),
      reload: () => {
        setUi((u) => ({ ...u, msg: "" }));
        reload();
      },
      save: () => runSheet(uiRef.current),
      acknowledge: (fingerprint) => {
        const next = { ...uiRef.current, ack: [...uiRef.current.ack, fingerprint] };
        uiRef.current = next;
        setUi(next);
        runSheet(next);
      },
    }),
    [navigate, reload, say, runSheet],
  );
  // The storm-watch switch has no sheet: it saves at once, says the answer, and reads again.
  const stormRead = typeof data.storm === "object" && data.storm ? data.storm : null;
  const stormBusy = useRef(false);
  const onStorm = useCallback(
    (start: boolean) => {
      if (!stormRead) return;
      void pressStorm({ storm: stormRead, start, online, busy: stormBusy, say, reload });
    },
    [stormRead, online, say, reload],
  );
  const send = useCloseoutSend({ jobId, data, today, online, say, reload, viewing });
  sendOpen.current = send.open;
  const v = useMemo(() => closeoutBag({ jobId, role, timeZone, data, now, online, ui, act, office, onStorm, viewing }), [jobId, role, timeZone, data, now, online, ui, act, office, onStorm, viewing]);

  // A sheet is modal: Tab stays inside, the page behind is inert, Escape closes it and focus goes back to the control that opened it.
  const sheetKey = ui.sheet;
  useEffect(() => {
    if (!sheetKey) return undefined;
    const from = document.activeElement as HTMLElement | null;
    syncModal(false);
    document.getElementById(FOCUS[sheetKey] ?? "pg-md-h")?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUi(NO_UI);
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      setTimeout(() => {
        syncModal(false);
        if (from && document.contains(from)) from.focus();
      }, 0);
    };
  }, [sheetKey]);

  return (
    <div data-sh-words style={{ display: "contents" }}>
      {Page(v)}
      {send.panels}
      {host
        ? createPortal(
            <div data-sh-words style={{ display: "contents" }}>
              {PageAfter(v)}
              {ui.warnings.length ? (
                <div className="sh-modal">
                  <div className="sh-scrim" aria-hidden="true" />
                  <div className="sh-dlg kit-dlg" role="alertdialog" aria-modal="true" aria-label="Warning" style={{ width: "480px" }}>
                    <AcknowledgeWarnings warnings={ui.warnings.map((x) => (ui.ack.includes(x.fingerprint) ? { ...x, acknowledged: { by: "", at: "", pending: true as const } } : x))} busy={ui.busy} onAcknowledge={act.acknowledge} />
                  </div>
                </div>
              ) : null}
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
