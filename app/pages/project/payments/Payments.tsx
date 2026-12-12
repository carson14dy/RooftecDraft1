// The Payments page (A34c, the first part): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Payments.tsx)
// drawn from the page bag (./bag.ts) on the job's payments (./data.ts). The sheets' Save calls the real routes (./save.ts) and reads the page again after a write.
// Not routed as the job's Payments tab yet: A34d switches `projects/:id/payments` to it and removes the test address `projects/:id/payments-next`.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { syncModal, trapTab } from "../../../kit/Sheet";
import { newKey } from "../../../lib/api";
import type { MemberRole } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { todayIn } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Payments";
import { Sheets } from "../../../ui/generated/_shell/Sheets";
import type { Bag } from "../../../ui/runtime";
import { type Actions, NO_UI, paymentsBag, UNREAD_LINE, type UiState } from "./bag";
import { readsLedger, usePaymentsData } from "./data";
import { moveDelivery, type Outcome, planSheet, runSheet } from "./save";
import { t } from "./words";

/** The heading each sheet puts focus on when it opens. */
const FOCUS: Record<string, string> = { sch: "pg-61-h", pay: "pg-62-h", inv: "pg-65-h", cred: "pg-66-h", hand: "pg-67-h", fol: "pg-63-h", ref: "pg-64-h", wd: "kit-sheet-s-h" };

export function Payments({ office, jobId, role, timeZone }: { office: Bag; jobId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { data, reload } = usePaymentsData(jobId, role);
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
  const key = useRef(newKey());
  const toastOf = (office as unknown as { m?: { toast?: { show: (text: string, undo?: (() => void) | null) => void } } }).m?.toast;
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

  const today = now ? todayIn(now, timeZone ?? "America/Chicago") : null;
  const finish = useCallback(
    (o: Outcome) => {
      if (o.done) {
        key.current = newKey();
        setUi((u) => ({ ...NO_UI, filter: u.filter }));
        say(o.notice);
        reload();
        return;
      }
      setUi((u) => ({ ...u, busy: false, err: o.err ?? {}, msg: o.msg ?? "" }));
      if (o.reload) reload();
    },
    [reload, say],
  );

  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      retry: reload,
      menuKey: () => {},
      open: (sheet, init) => {
        key.current = newKey();
        setUi((u) => ({ ...NO_UI, filter: u.filter, sheet, f: init?.f ?? {}, creditFor: init?.creditFor ?? "", followFor: init?.follow?.id ?? "", followKind: init?.follow?.kind ?? "", workFor: init?.workFix ?? "" }));
      },
      close: () => setUi((u) => ({ ...NO_UI, filter: u.filter })),
      field: (k, v) => {
        key.current = newKey();
        setUi((u) => ({ ...u, f: { ...u.f, [k]: v }, err: { ...u.err, [k]: "" }, msg: "" }));
      },
      setFilter: (filter) => setUi((u) => ({ ...u, filter })),
      save: () => {
        const cur = uiRef.current;
        if (cur.busy || !today) return;
        const p = typeof data.payments === "string" ? null : data.payments;
        const a = typeof data.agreement === "string" ? null : data.agreement;
        if (!p || !a || !p.agreement) return;
        // A read the sheets need is not here (the bag holds Save with the same words): nothing is sent, and the sheet says so.
        if (typeof data.deliveries === "string") return setUi((u) => ({ ...u, msg: UNREAD_LINE }));
        const plan = planSheet({ ui: cur, p, a, deliveries: data.deliveries.deliveries, today, key: key.current });
        if (!plan.ok) {
          setUi((u) => ({ ...u, err: plan.err, msg: plan.msg }));
          const first = Object.keys(plan.err).find((k) => plan.err[k]);
          setTimeout(() => document.getElementById(first ? "pg-f-" + first : "pg-refuse")?.focus(), 0);
          return;
        }
        setUi((u) => ({ ...u, busy: true, msg: "" }));
        void runSheet((...x) => fetch(...x), plan).then(finish);
      },
      notice: say,
      approve: (id) => void moveDelivery((...x) => fetch(...x), id, "approve").then((o) => (o.done ? finish(o) : (say(o.msg ?? ""), o.reload && reload()))),
      handed: (id) => void moveDelivery((...x) => fetch(...x), id, "handoff").then((o) => (o.done ? finish(o) : (say(o.msg ?? ""), o.reload && reload()))),
    }),
    [navigate, reload, data.payments, data.agreement, data.deliveries, today, finish, say],
  );
  const v = useMemo(() => paymentsBag({ jobId, role, timeZone, data, now, ui, act, online, office }), [jobId, role, timeZone, data, now, ui, act, online, office]);

  // A sheet is modal: Tab stays inside, the page behind is inert, Escape closes it and focus goes back to the control that opened it.
  const sheet = ui.sheet;
  useEffect(() => {
    if (!sheet) return undefined;
    const from = document.activeElement as HTMLElement | null;
    syncModal(false);
    document.getElementById(FOCUS[sheet] ?? "")?.focus();
    const keyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") act.close();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", keyDown);
    return () => {
      document.removeEventListener("keydown", keyDown);
      setTimeout(() => {
        syncModal(false);
        if (from && document.contains(from)) from.focus();
      }, 0);
    };
  }, [sheet, act]);

  // The Owner's or an Admin's three reads decide the ledger's loading and unavailable states (the generated panels sit inside the ledger card, which is not drawn
  // until the payments are read).
  const ledger = readsLedger(role);
  const waiting = ledger && (data.payments === "loading" || data.agreement === "loading") && data.head !== "loading";
  const failed = ledger && !waiting && [data.payments, data.agreement, data.deliveries].some((x) => x === "unavailable" || x === "missing" || x === "denied");
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {Page(v)}
      {waiting ? (
        <p className="kit-p" role="status">
          {t("Loading the payments…")}
        </p>
      ) : null}
      {failed ? (
        <div className="kit-panel" role="alert">
          <p className="kit-p">{t("The payments cannot be shown right now. That is not the same as none.")}</p>
          <button type="button" className="kit-act sv-f" onClick={reload}>
            {t("Retry")}
          </button>
        </div>
      ) : null}
      {host ? createPortal(<div data-sh-words style={{ display: "contents" }}>{PageAfter(v)}{v.shp?.P68 ? Sheets(v) : null}</div>, host) : null}
    </div>
  );
}
