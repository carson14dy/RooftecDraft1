// The Production page (A36a-1 screen, part 1): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Production.tsx) drawn from
// the page bag (./bag.ts) on the job's reads (./data.ts). Each sheet's Save calls the real route (./save.ts) and the page reads again after a write. The job's Production tab at
// `projects/:id/production`.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { AcknowledgeWarnings, acknowledgeWords } from "../../../kit/AcknowledgeWarnings";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { newKey } from "../../../lib/api";
import { type MemberRole, useViewer } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { todayIn } from "../../../shell/ProjectFrame";
import { loadWords } from "../../../shell/words";
import type { Words } from "../../../lib/words";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Production";
import type { Bag } from "../../../ui/runtime";
import { keyFor, type KeyBook } from "../materials/actions";
import { type Actions, NO_UI, productionBag } from "./bag";
import { CO_FOCUS, CO_WHAT, loadApproval, runCoSave, runRequestWithdraw } from "./co-save";
import { AP_FOCUS, AP_WHAT, loadApply, runApplySave } from "./co-apply-save";
import { ReturnDialog } from "./co-dialog";
import { useProductionData } from "./data";
import { HcPhotos } from "./hc-photos";
import { HC_FOCUS, HC_WHAT, runHcSave } from "./hc-save";
import { runCheck, runCheckUse, runLookup, runLookUse, runPermitSave, runSiteSave } from "./permit-save";
import { afterAnswer, press, pressAct, runCrewEnd, runSave, runWorkDayWithdraw } from "./save";
import { type UiState } from "./ui";
import { t, tp } from "./words";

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
const FOCUS: Record<string, string> = { sign: "pg-82-h", ent: "pg-78-h", wo: "pg-80-h", dec: "pg-81-h", crew: "pg-87-h", wd: "pg-wd-h2", move: "kit-sheet-s-h", permit: "pg-77-h", check: "pg-ca-h", site: "kit-sheet-s-h", ...CO_FOCUS, ...AP_FOCUS, ...HC_FOCUS };
/** What each save is called in the offline sentence. */
const WHAT: Record<string, () => string> = {
  sign: () => t("Signing off"), ent: () => t("Saving the entry"), move: () => t("Moving the install"), wo: () => t("Publishing the work order"), dec: () => t("Recording the answer"), crew: () => t("Assigning the crew"), wd: () => t("Proposing the work day"),
  permit: () => t("Recording the permit"), check: () => t("Using City data"), site: () => t("Recording the site review"), ...CO_WHAT, ...AP_WHAT, ...HC_WHAT,
};

export function Production({ office, toast, jobId, role, timeZone }: { office: Bag; toast?: { show: (text: string, undo?: (() => void) | null) => void }; jobId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { data, reload } = useProductionData(jobId, role);
  const viewer = useViewer();
  const me = useMemo(() => (viewer.userId ? { userId: viewer.userId, name: viewer.name } : null), [viewer.userId, viewer.name]);
  // The words the page writes into a field (the prefill of a change request) are in the viewer's language: the same word files and changed words the shell walks with. English needs none.
  const [words, setWords] = useState<Words | null>(null);
  useEffect(() => {
    if (viewer.language !== "es" || !viewer.companyId) return setWords(null);
    let live = true;
    loadWords(viewer.companyId).then((w) => live && setWords(w), () => undefined);
    return () => {
      live = false;
    };
  }, [viewer.language, viewer.companyId]);
  const tr = useMemo(() => (words && viewer.language === "es" ? (x: string) => words.translate(x, "es") : undefined), [words, viewer.language]);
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
  // The office popup manager's toast (app/routes/project-*.tsx passes it beside the frame bag, from useOffice()).
  const toastOf = toast;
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
  // What a press's answer does to the page: a save closes its sheet and reads again; a refusal that says the record moved ends the intent and reads again; the server's sentence shows under the sheet.
  const settle = useCallback(
    (o: Awaited<ReturnType<typeof press>>, sent: number) => {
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
      if (o.reload && live) key.current = newKey();
      if (o.close && live) {
        // The record moved under the sheet: its values are stale, so it closes with the sentence and a new read; opening it again starts from the new head.
        sheetId.current += 1;
        setUi(NO_UI);
        say(o.msg ?? "");
        reload();
        return;
      }
      setUi((u) => afterAnswer(u, o, live));
      if (o.reload) reload();
      const first = o.err && live ? Object.keys(o.err).find((k) => o.err![k]) : undefined;
      if (first) setTimeout(() => document.getElementById("pg-f-" + first)?.focus(), 0);
    },
    [reload, say],
  );
  const saveRef = useRef<() => void>(() => {});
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
        setUi((u) => ({ ...u, f: { ...u.f, [k]: v }, err: { ...u.err, [k]: "" }, msg: "", warnings: [], ack: [] }));
      },
      warn: (k, text) => setUi((u) => ({ ...u, err: { ...u.err, [k]: text }, msg: "" })),
      // Gates 3: Acknowledge sends the same request again (same key, same fields) with the fingerprint (docs/spec/acknowledge.md).
      acknowledge: (fingerprint) => {
        const cur = uiRef.current;
        if (!cur.sheet || busy.current) return;
        const next = { ...cur, ack: [...new Set([...cur.ack, fingerprint])], warnings: [] };
        uiRef.current = next;
        setUi(next);
        saveRef.current();
      },
      save: () => {
        const cur = uiRef.current;
        if (!cur.sheet || !today) return;
        // A press is running (this sheet's Save, or a withdraw or an end): this one sends nothing and touches no state, so the first press's answer is the one that clears busy.
        if (busy.current) return;
        // The sheet this press was made on: an answer that comes back after it was closed or replaced must not touch the one open now.
        const sent = sheetId.current;
        setUi((u) => ({ ...u, busy: true, msg: "", warnings: [] }));
        void press({ what: WHAT[cur.sheet]?.() ?? "", online: onlineRef.current, busy, run: () => (cur.sheet === "permit" ? runPermitSave : cur.sheet === "site" ? runSiteSave : cur.sheet === "hc" ? runHcSave : cur.sheet in AP_FOCUS ? runApplySave : cur.sheet in CO_FOCUS ? runCoSave : runSave)({ jobId, ui: cur, data: dataRef.current, today, key: key.current, role, me, ack: cur.ack }) }).then((o) => settle(o, sent));
      },
      withdraw: (id) => {
        void pressAct({ what: t("Withdrawing the proposal"), online: onlineRef.current, busy, run: () => runWorkDayWithdraw(id, keyFor(keys.current, "withdraw:" + id, {})), say, reload });
      },
      apprOpen: (versionId) => {
        if (busy.current) return;
        key.current = newKey();
        sheetId.current += 1;
        const sent = sheetId.current;
        setUi({ ...NO_UI, sheet: "appr", entId: versionId, appr: { state: "loading", message: "", revision: 0, snapshotSha256: "", holdUnset: false, changed: [] } });
        void loadApproval(versionId).then((appr) => {
          if (sheetId.current === sent) setUi((u) => ({ ...u, appr }));
        });
      },
      applyOpen: (versionId) => {
        if (busy.current) return;
        key.current = newKey();
        sheetId.current += 1;
        const sent = sheetId.current;
        setUi({ ...NO_UI, sheet: "ap", entId: versionId, apply: { state: "loading", message: "", revision: 0, until: null } });
        void loadApply(versionId).then((apply) => {
          if (sheetId.current === sent) setUi((u) => ({ ...u, apply }));
        });
      },
      chooseFile: (file) => {
        key.current = newKey();
        setUi((u) => ({ ...u, file, err: { ...u.err, file: "" }, msg: "" }));
      },
      withdrawRequest: (id) => {
        void pressAct({ what: t("Withdrawing the request"), online: onlineRef.current, busy, run: () => runRequestWithdraw(id, keyFor(keys.current, "withdraw-request:" + id, {})), say, reload });
      },
      endCrew: (userId) => {
        void pressAct({ what: t("Ending the assignment"), online: onlineRef.current, busy, run: () => runCrewEnd(jobId, userId), say, reload });
      },
      // The City is asked only here, by a person's press, one request at a time and online; nothing runs on load or on a timer.
      lookup: () => {
        const cur = uiRef.current;
        if (cur.sheet !== "permit" || busy.current || !onlineRef.current) return;
        const sent = sheetId.current;
        busy.current = true;
        setUi((u) => ({ ...u, msg: "", look: { running: true, state: "", message: null, cityNote: null, results: [], asOfText: null, credit: null } }));
        void runLookup(jobId, cur.f.number ?? "")
          .then((look) => {
            if (sheetId.current === sent) setUi((u) => ({ ...u, look }));
          })
          .finally(() => {
            busy.current = false;
          });
      },
      useLook: () => {
        const cur = uiRef.current;
        const r = cur.look && cur.look.results.length === 1 ? cur.look.results[0]! : null;
        if (cur.sheet !== "permit" || !r || !r.usable || !r.token || busy.current) return;
        const token = r.token;
        const sent = sheetId.current;
        setUi((u) => ({ ...u, busy: true, msg: "" }));
        void press({ what: t("Using City data"), online: onlineRef.current, busy, run: () => runLookUse(jobId, token, keyFor(keys.current, "lookuse:" + token, {})) }).then((o) => settle(o, sent));
      },
      check: () => {
        if (busy.current) return;
        key.current = newKey();
        sheetId.current += 1;
        const sent = sheetId.current;
        if (!onlineRef.current) {
          setUi({ ...NO_UI, sheet: "check", msg: t("Checking the City needs a connection.") });
          return;
        }
        busy.current = true;
        setUi({ ...NO_UI, sheet: "check", check: { running: true, unavailable: false, rows: [], noted: [], credit: null } });
        void runCheck()
          .then((check) => {
            if (sheetId.current === sent) setUi((u) => ({ ...u, check }));
          })
          .finally(() => {
            busy.current = false;
          });
      },
      useCheck: (row) => {
        const cur = uiRef.current;
        const ck = cur.check;
        if (cur.sheet !== "check" || !ck || busy.current) return;
        const picked = ck.rows.map((r, n) => ({ r, n })).filter((x) => (row === null || x.n === row) && !!x.r.token && x.r.changes.length > 0 && !x.r.used);
        if (picked.length === 0) return;
        const tokens = picked.map((x) => x.r.token!);
        const sent = sheetId.current;
        let res: Awaited<ReturnType<typeof runCheckUse>> | null = null;
        setUi((u) => ({ ...u, busy: true, msg: "" }));
        void press({
          what: t("Using City data"), online: onlineRef.current, busy,
          run: async () => {
            res = await runCheckUse(tokens, keyFor(keys.current, "checkuse:" + tokens.join("|"), {}));
            return res.failed ?? { done: true as const, notice: "" };
          },
        }).then((o) => {
          if (!o) return;
          const live = sheetId.current === sent;
          if (!o.done) {
            setUi((u) => afterAnswer(u, o, live));
            if (o.reload) reload();
            return;
          }
          const r = res!;
          // The server numbers the tokens from 1; a number it skipped stays a line with its reason.
          const skipped = new Set(r.skipped.map((x) => x.n));
          const saved = new Set(picked.filter((_, i) => !skipped.has(i + 1)).map((x) => x.n));
          if (live) setUi((u) => ({ ...u, busy: false, msg: r.skipped.map((x) => x.reason).join(" · "), check: u.check ? { ...u.check, rows: u.check.rows.map((x, n) => (saved.has(n) ? { ...x, used: true } : x)) } : u.check }));
          if (r.saved > 0) {
            say(r.saved === 1 ? t("Permit saved from the City.") : tp("{1} permits saved from the City.", r.saved));
            reload();
          }
        });
      },
    }),
    [navigate, reload, say, today, jobId, role, me, settle],
  );
  saveRef.current = act.save;
  const v = useMemo(() => productionBag({ jobId, role, timeZone, data, now, online, act, ui, me, office, tr }), [jobId, role, timeZone, data, now, online, act, ui, me, office, tr]);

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
              <ReturnDialog v={v} />
              <HcPhotos v={v} />
              {ui.warnings.length ? (
                <div className="sh-modal">
                  <div className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-label={acknowledgeWords(words ?? undefined, viewer.language).button} style={{ width: "440px" }}>
                    <AcknowledgeWarnings warnings={ui.warnings.map((x) => (ui.ack.includes(x.fingerprint) ? { ...x, acknowledged: { by: "", at: "", pending: true as const } } : x))} busy={ui.busy} onAcknowledge={act.acknowledge} words={words ?? undefined} language={viewer.language} />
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
