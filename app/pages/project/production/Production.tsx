// The Production page (A36a-1 screen, part 1): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Production.tsx) drawn from
// the page bag (./bag.ts) on the job's reads (./data.ts). Each sheet's Save calls the real route (./save.ts) and the page reads again after a write. The job's Production tab at
// `projects/:id/production`.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { syncModal, trapTab } from "../../../kit/Sheet";
import { newKey } from "../../../lib/api";
import { type MemberRole, useViewer } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { todayIn } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Production";
import type { Bag } from "../../../ui/runtime";
import { keyFor, type KeyBook } from "../materials/actions";
import { type Actions, NO_UI, productionBag } from "./bag";
import { useProductionData } from "./data";
import { afterAnswer, press, pressAct, runCrewEnd, runSave, runWorkDayWithdraw } from "./save";
import { type UiState } from "./ui";
import { t } from "./words";

// The kit sheet P-76 (the install's move) is the shell's generated block (app/ui/generated/_shell/Sheets.tsx). It also holds the design's sample text for other sheets, so it loads on
// demand, when the move sheet opens, and not with the route (client-bundle.test.ts reads static imports only).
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
const FOCUS: Record<string, string> = { sign: "pg-82-h", ent: "pg-78-h", wo: "pg-80-h", dec: "pg-81-h", crew: "pg-87-h", wd: "pg-wd-h2", move: "kit-sheet-s-h" };
/** What each save is called in the offline sentence. */
const WHAT: Record<string, () => string> = {
  sign: () => t("Signing off"), ent: () => t("Saving the entry"), move: () => t("Moving the install"), wo: () => t("Publishing the work order"), dec: () => t("Recording the answer"), crew: () => t("Assigning the crew"), wd: () => t("Proposing the work day"),
};

export function Production({ office, jobId, role, timeZone }: { office: Bag; jobId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { data, reload } = useProductionData(jobId, role);
  const viewer = useViewer();
  const me = useMemo(() => (viewer.userId ? { userId: viewer.userId, name: viewer.name } : null), [viewer.userId, viewer.name]);
  // The clock is read only after mount, so the server's render and the first client render match.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // The page's popups are drawn on the body, beside the app, as the sheets of the other job pages are.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  const toastOf = (office as unknown as { m?: { toast?: { show: (text: string, undo?: (() => void) | null) => void } } }).m?.toast;
  const toastRef = useRef(toastOf);
  toastRef.current = toastOf;
  const say = useCallback((text: string) => toastRef.current?.show(text, null), []);
  const [ui, setUi] = useState<UiState>(NO_UI);
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const dataRef = useRef(data);
  dataRef.current = data;
  // One idempotency key per intent: a new one when a sheet opens, when a field changes, and after a refusal that said the record moved.
  const key = useRef(newKey());
  const keys = useRef<KeyBook>(new Map());
  // One press at a time: a second press while one runs sends nothing (the sheets' Save and the two controls with no sheet).
  const busy = useRef(false);
  // Which sheet is open: a new number when a sheet opens or closes, so a save's late answer can tell whether its sheet is still the open one.
  const sheetId = useRef(0);
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current === jobId) return;
    lastJob.current = jobId;
    key.current = newKey();
    keys.current = new Map();
    sheetId.current += 1;
    setUi(NO_UI);
  }, [jobId]);
  const zone = timeZone ?? "America/Chicago";
  const today = now ? todayIn(now, zone) : null;
  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      retry: reload,
      menuKey: () => {},
      notice: say,
      open: (sheet, init) => {
        key.current = newKey();
        sheetId.current += 1;
        const { f, ...rest } = init ?? {};
        setUi({ ...NO_UI, ...rest, sheet, f: f ?? {} });
      },
      close: () => {
        sheetId.current += 1;
        setUi(NO_UI);
      },
      field: (k, v) => {
        key.current = newKey();
        setUi((u) => ({ ...u, f: { ...u.f, [k]: v }, err: { ...u.err, [k]: "" }, msg: "" }));
      },
      warn: (k, text) => setUi((u) => ({ ...u, err: { ...u.err, [k]: text }, msg: "" })),
      save: () => {
        const cur = uiRef.current;
        if (!cur.sheet || !today) return;
        // A press is running (this sheet's Save, or a withdraw or an end): this one sends nothing and touches no state, so the first press's answer is the one that clears busy.
        if (busy.current) return;
        // The sheet this press was made on: an answer that comes back after it was closed or replaced must not touch the one open now.
        const sent = sheetId.current;
        setUi((u) => ({ ...u, busy: true, msg: "" }));
        void press({ what: WHAT[cur.sheet]?.() ?? "", online: onlineRef.current, busy, run: () => runSave({ jobId, ui: cur, data: dataRef.current, today, key: key.current, role, me }) }).then((o) => {
          // Read once, when the answer arrives: the updater below runs later.
          const live = sheetId.current === sent;
          if (!o) {
            setUi((u) => afterAnswer(u, o, live));
            return;
          }
          if (o.done) {
            if (live) key.current = newKey();
            setUi((u) => afterAnswer(u, o, live));
            say(o.notice);
            reload();
            return;
          }
          // A refusal that says the record moved ends the intent: the next press is a new one on the new read.
          if (o.reload && live) key.current = newKey();
          setUi((u) => afterAnswer(u, o, live));
          if (o.reload) reload();
          const first = o.err && live ? Object.keys(o.err).find((k) => o.err![k]) : undefined;
          if (first) setTimeout(() => document.getElementById("pg-f-" + first)?.focus(), 0);
        });
      },
      withdraw: (id) => {
        void pressAct({ what: t("Withdrawing the proposal"), online: onlineRef.current, busy, run: () => runWorkDayWithdraw(id, keyFor(keys.current, "withdraw:" + id, {})), say, reload });
      },
      endCrew: (userId) => {
        void pressAct({ what: t("Ending the assignment"), online: onlineRef.current, busy, run: () => runCrewEnd(jobId, userId), say, reload });
      },
    }),
    [navigate, reload, say, today, jobId, role, me],
  );
  const v = useMemo(() => productionBag({ jobId, role, timeZone, data, now, online, act, ui, me, office }), [jobId, role, timeZone, data, now, online, act, ui, me, office]);

  // A sheet is modal: Tab stays inside, the page behind is inert, Escape closes it and focus goes back to the control that opened it.
  const sheetKey = ui.sheet;
  useEffect(() => {
    if (!sheetKey) return undefined;
    const from = document.activeElement as HTMLElement | null;
    syncModal(false);
    document.getElementById(FOCUS[sheetKey] ?? "pg-82-h")?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        sheetId.current += 1;
        setUi(NO_UI);
      } else if (e.key === "Tab") trapTab(e, false);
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
