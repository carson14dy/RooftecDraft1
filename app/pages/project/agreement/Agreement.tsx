// The Agreement page (A33c2): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Agreement.tsx) drawn from the page bag (./bag.ts) on the job's agreement
// (./data.ts). The sheets' Save calls the real routes (./save.ts) and reads the page again after a write. Drawn at `projects/:id/agreement` (office layout).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { type ShownWarning, type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import { api, newKey } from "../../../lib/api";
import type { MemberRole } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { RetireDialog, type RetireResult, todayIn } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Agreement";
import type { Bag } from "../../../ui/runtime";
import { retireJob, type JobHead as RetireHead } from "../overview/data";
import { RETIRE_REASONS } from "../overview/bag";
import { type Actions, agreementBag, agreementWaiting, companyReadFailed, NO_UI, type UiState } from "./bag";
import { useAgreementData } from "./data";
import { type FileLike, type HandoffOutcome, type Outcome, type Plan, planSheet, runApprove, runHandoff, runMarkSent, runPreview, runSheet } from "./save";
import { warningText } from "./rule-set";
import { LateCancellation } from "./LateCancellation";
import { SendPanel } from "./Send";
import type { HandedMsg } from "./ui";
import { t } from "./words";
import { isSampleHead, SAMPLE_NO_SEND } from "../../../lib/sample-send";

// The company identity (P-60) is the shell's own sheet and the void's reason (K6) the shell's reason dialog: both are generated blocks (app/ui/generated/_shell) that also hold the design's sample text for other
// sheets, so each loads on demand, when its sheet opens, and not with the route (client-bundle.test.ts reads static imports only).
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
const ReasonSheet = lazy(() =>
  import("../../../ui/generated/_shell/Kit").then((m) => ({
    default: function ReasonSheet({ v }: { v: Bag }) {
      useEffect(() => {
        syncModal(false);
        document.getElementById("kit-sheet-k-h")?.focus();
      }, []);
      return <>{m.Kit(v)}</>;
    },
  })),
);

/** The heading each sheet puts focus on when it opens. */
const FOCUS: Record<string, string> = {
  p50: "pg-50-h", p51: "pg-51-h", p52: "pg-52-h", p53: "pg-53-h", p54: "pg-54-h", p55: "pg-55-h", ovr: "pg-56-h", can: "pg-57-h", void: "kit-sheet-k-h", fail: "kit-sheet-k-h", earlier: "kit-sheet-k-h", revoke: "kit-sheet-k-h", co: "kit-sheet-s-h",
};
/** The first field of a refused sheet that has a problem gets focus: the generated field ids, by field. */
const FIELD_ID = (k: string): string => (k.startsWith("route:") ? "pg-f-route0" : k === "text" ? "kit-f-text" : /^(dname|legal|laddr|phone|email|lic1|lic2)$/.test(k) ? "kit-f-" + k : "pg-f-" + k);

const sizeText = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

export function Agreement({ office, toast, jobId, role, timeZone }: { office: Bag; toast?: { show: (text: string, undo?: (() => void) | null) => void }; jobId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { data, reload: reloadData, reloadCompany } = useAgreementData(jobId, role);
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
  const file = useRef<FileLike | null>(null);
  // The office popup manager's toast (app/routes/project-*.tsx passes it beside the frame bag, from useOffice()).
  const toastOf = toast;
  const toastRef = useRef(toastOf);
  toastRef.current = toastOf;
  const say = useCallback((text: string) => toastRef.current?.show(text, null), []);
  const dataRef = useRef(data);
  dataRef.current = data;
  // The delivery log: what a hand-off returned (shown once, never stored), the Send form, the Retire dialog, and one write at a time for the log's own buttons.
  const [shown, setShown] = useState<Record<string, HandedMsg>>({});
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const [sending, setSending] = useState<false | "agreement" | "cancellation_notice">(false);
  // owner6: the Owner's answer to the insurer-denial question (LateCancellation.tsx), sent with a cancellation only when it is "no denial".
  const [insurerNone, setInsurerNone] = useState(false);
  const insurerRef = useRef(insurerNone);
  insurerRef.current = insurerNone;
  const [retiring, setRetiring] = useState(false);
  // legal1 (docs/spec/acknowledge.md): a warning never stops an action. `pressed` holds the Acknowledge presses (fingerprint, time) not yet recorded by a request: they go with the next prepare, execute or
  // override. `refused` is a request the server answered with 409 acknowledge_required: its warnings are shown, and the same request goes again once each is acknowledged.
  const [pressed, setPressed] = useState<Record<string, string>>({});
  const pressedRef = useRef(pressed);
  pressedRef.current = pressed;
  // A delivery step (approve, hand off) the server asked to acknowledge first is held as `step` instead of a plan (gates 2: sending).
  const [refused, setRefused] = useState<{ warnings: WarningView[]; plan: Extract<Plan, { ok: true }> | null; step?: { id: string; what: "approve" | "handoff" } } | null>(null);
  const refusedRef = useRef(refused);
  refusedRef.current = refused;
  const rowBusy = useRef(false);
  /** The page reads again: a refused request and the presses carried by it are old now, so none of them can be sent again by a stale button (the read brings back what is recorded). */
  const reload = useCallback(() => {
    refusedRef.current = null;
    pressedRef.current = {};
    setRefused(null);
    setPressed({});
    reloadData();
  }, [reloadData]);
  const requeueKeys = useRef<Record<string, string>>({});

  // Another job: nothing of the last one stays (an open sheet, typed text, the file, the key of an unfinished write).
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current === jobId) return;
    lastJob.current = jobId;
    key.current = newKey();
    file.current = null;
    setUi(NO_UI);
    setShown({});
    setSending(false);
    setInsurerNone(false);
    setRetiring(false);
    setPressed({});
    setRefused(null);
    requeueKeys.current = {};
  }, [jobId]);

  /** The request with the fingerprints the person acknowledged (prepare, a signature, execute and the override take them; nothing else does). */
  const carrying = useCallback((plan: Extract<Plan, { ok: true }>): Extract<Plan, { ok: true }> => {
    const prints = Object.keys(pressedRef.current);
    return plan.request && prints.length && (plan.kind === "p50" || plan.kind === "p51" || plan.kind === "p55" || plan.kind === "ovr") ? { ...plan, request: { ...plan.request, body: withAcknowledged(plan.request.body, prints) } } : plan;
  }, []);

  const finish = useCallback(
    (o: Outcome) => {
      if (o.done) {
        key.current = newKey();
        file.current = null;
        setUi(NO_UI);
        say(o.notice);
        reload();
        return;
      }
      // Any other action that finishes makes an earlier refused request stale: its button must not send it again.
      refusedRef.current = null;
      setRefused(null);
      setUi((u) => ({ ...u, busy: false, err: o.err ?? {}, msg: o.msg ?? "" }));
      if (o.reload) reload();
    },
    [reload, say],
  );

  /** Plan the open sheet (or a preview, or an attach) and send it; a plan that is refused in words says so in the sheet and focuses the first field with a problem. */
  const send = useCallback(
    (as: "save" | "preview" | "attach", over?: { file: FileLike; signer: string }) => {
      const cur = uiRef.current;
      const d = dataRef.current;
      const page = typeof d.agreement === "string" ? null : d.agreement;
      if (cur.busy || !page || !now) return;
      const today = todayIn(now, page.company.timeZone);
      const company = typeof d.company === "string" ? null : d.company;
      const deliveries = typeof d.deliveries === "string" ? [] : d.deliveries.deliveries;
      const env = { ui: as === "attach" ? { ...cur, sheet: "attach" as const, signer: over!.signer } : cur, page, company, file: as === "attach" ? over!.file : file.current, today, linkToday: todayIn(now, timeZone ?? page.company.timeZone), key: key.current, deliveries, insurerNone: insurerRef.current };
      const plan = planSheet(env, as === "preview" ? "preview" : "save");
      if (!plan.ok) {
        if (as === "attach") return say(plan.msg);
        // The override sheet has no message line: a refusal that names no field is said under its one.
        setUi((u) => ({ ...u, err: u.sheet === "ovr" && !plan.err.why ? { ...plan.err, why: plan.msg } : plan.err, msg: plan.msg }));
        const first = Object.keys(plan.err).find((k) => plan.err[k]);
        setTimeout(() => document.getElementById(first ? FIELD_ID(first) : "pg-refuse")?.focus(), 0);
        return;
      }
      if (as === "attach") {
        void runSheet((...x) => fetch(...x), plan).then((o) => (o.done ? (say(o.notice), reload()) : say(o.msg ?? "")));
        return;
      }
      setUi((u) => ({ ...u, busy: true, msg: "" }));
      if (as === "preview") {
        void runPreview((...x) => fetch(...x), plan).then((o) => setUi((u) => ({ ...u, busy: false, err: o.err ?? {}, msg: o.msg ?? "" })));
        return;
      }
      const sent = carrying(plan);
      void runSheet((...x) => fetch(...x), sent).then((o) => {
        if (!o.warnings) return finish(o);
        // The server asks to acknowledge first: the sheet closes (the page behind it is then usable again) and the warnings are shown with Acknowledge; nothing was written.
        file.current = null;
        setUi((u) => ({ ...NO_UI, refuse: u.refuse }));
        setRefused({ warnings: o.warnings, plan: sent });
      });
    },
    [now, finish, reload, say, carrying],
  );

  /** One of the log's or the hold's own buttons: a write with no sheet (the release, another executed copy), planned and sent as a sheet's is, one at a time. */
  const quick = useCallback(
    (kind: "release" | "requeue", target = "") => {
      const d = dataRef.current;
      const page = typeof d.agreement === "string" ? null : d.agreement;
      if (rowBusy.current || !page || !now) return;
      const key2 = kind === "requeue" ? (requeueKeys.current[target] ??= newKey()) : "";
      const deliveries = typeof d.deliveries === "string" ? [] : d.deliveries.deliveries;
      const plan = planSheet({ ui: { sheet: kind, f: {}, signer: "", sigId: "", target }, page, company: null, file: null, today: todayIn(now, page.company.timeZone), key: key2, deliveries });
      if (!plan.ok) return say(plan.msg);
      rowBusy.current = true;
      void runSheet((...x) => fetch(...x), plan)
        .then((o) => {
          if (o.done) delete requeueKeys.current[target];
          say(o.done ? o.notice : (o.msg ?? ""));
          if (o.done || o.reload) reload();
        })
        .finally(() => {
          rowBusy.current = false;
          refusedRef.current = null;
          setRefused(null);
        });
    },
    [now, reload, say],
  );
  /** A step of one delivery (approve, hand off, mark sent): one at a time, and the page reads again after it. */
  const step = useCallback(
    (id: string, what: "approve" | "handoff" | "sent", acknowledged: readonly string[] = []) => {
      const d = dataRef.current;
      const row = typeof d.deliveries === "string" ? undefined : d.deliveries.deliveries.find((x) => x.id === id);
      if (rowBusy.current || !row) return;
      rowBusy.current = true;
      const run: Promise<HandoffOutcome> = what === "approve" ? runApprove((...x) => fetch(...x), id, acknowledged) : what === "sent" ? runMarkSent((...x) => fetch(...x), row) : runHandoff((...x) => fetch(...x), id, acknowledged);
      let asked = false;
      void run
        .then((o) => {
          if (o.warnings && what !== "sent") {
            // The server asks to acknowledge first (nothing was written): the warnings show with Acknowledge, and the same step goes again.
            asked = true;
            return setRefused({ warnings: o.warnings, plan: null, step: { id, what } });
          }
          if (o.shown) setShown((cur) => ({ ...cur, [id]: { message: o.shown!.message, uri: o.shown!.uri, copied: false } }));
          say(o.done ? o.notice : (o.msg ?? ""));
          if (o.done || o.reload) reload();
        })
        .finally(() => {
          rowBusy.current = false;
          if (asked) return;
          refusedRef.current = null;
          setRefused(null);
        });
    },
    [reload, say],
  );

  /** Acknowledge: the press is carried; once every warning the server asked about is acknowledged, the refused request goes again. */
  const acknowledge = useCallback(
    (fingerprint: string) => {
      const at = new Date().toISOString();
      const next = { ...pressedRef.current, [fingerprint]: pressedRef.current[fingerprint] ?? at };
      pressedRef.current = next;
      setPressed(next);
      const r = refusedRef.current;
      if (!r || rowBusy.current || r.warnings.some((w) => !w.acknowledged && !next[w.fingerprint])) return;
      if (r.step) return step(r.step.id, r.step.what, Object.keys(next));
      const again = carrying(r.plan!);
      rowBusy.current = true;
      setUi((u) => ({ ...u, busy: true }));
      void runSheet((...x) => fetch(...x), again)
        .then((o) => {
          setUi((u) => ({ ...u, busy: false }));
          if (o.warnings) return setRefused({ warnings: o.warnings, plan: again });
          if (o.done) {
            setRefused(null);
            setPressed({});
            finish(o);
          } else {
            setRefused(null);
            say(o.msg ?? "");
            if (o.reload) reload();
          }
        })
        .finally(() => (rowBusy.current = false));
    },
    [carrying, finish, reload, say, step],
  );

  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      retry: reload,
      menuKey: () => {},
      open: (sheet, init) => {
        key.current = newKey();
        file.current = null;
        setUi({ ...NO_UI, sheet, f: init?.f ?? {}, signer: init?.signer ?? "", sigId: init?.sigId ?? "", target: init?.target ?? "" });
      },
      close: () => {
        file.current = null;
        setUi((u) => ({ ...NO_UI, refuse: u.refuse }));
      },
      field: (k, v) => {
        key.current = newKey();
        setUi((u) => ({ ...u, f: { ...u.f, [k]: v }, err: { ...u.err, [k]: "" }, msg: "" }));
      },
      save: () => send("save"),
      pickFile: (e) => {
        const picked = (e as { target?: { files?: FileList | null } })?.target?.files?.[0] ?? null;
        file.current = picked;
        // The file is part of the request: a new file is a new intent.
        key.current = newKey();
        setUi((u) => ({ ...u, file: picked ? { name: picked.name, size: sizeText(picked.size) } : null, err: { ...u.err, file: "" }, msg: "" }));
      },
      askFile: () => setUi((u) => ({ ...u, ask: true })),
      // Sales: the browser's own file chooser opens, and the chosen file is stored at once (it holds no typed field).
      attach: (signer) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "application/pdf,image/jpeg,image/png";
        input.onchange = () => {
          const picked = input.files?.[0];
          if (picked) send("attach", { file: picked, signer });
        };
        input.click();
      },
      release: () => quick("release"),
      approve: (id) => step(id, "approve"),
      handoff: (id) => step(id, "handoff"),
      markSent: (id) => step(id, "sent"),
      requeue: (id) => quick("requeue", id),
      // The composed message is copied to the clipboard and opened in the person's own app (the sms: or mailto: address): the app sends nothing.
      copyMessage: (id) => {
        const m = shownRef.current[id];
        if (!m) return;
        void Promise.resolve(navigator.clipboard?.writeText(m.message)).catch(() => {});
        setShown((cur) => (cur[id] ? { ...cur, [id]: { ...cur[id]!, copied: true } } : cur));
      },
      openMessage: (id) => {
        const m = shownRef.current[id];
        if (m?.uri) window.location.href = m.uri;
      },
      openSend: (purpose) => (isSampleHead(dataRef.current.head) ? say(SAMPLE_NO_SEND) : setSending(purpose ?? "agreement")),
      openRetire: () => setRetiring(true),
      clearRefuse: () => setUi((u) => ({ ...u, refuse: "" })),
      notice: say,
    }),
    [navigate, reload, send, say, quick, step],
  );

  const v = useMemo(() => agreementBag({ jobId, role, timeZone, data, now, ui, act, online, office, shown }), [jobId, role, timeZone, data, now, ui, act, online, office, shown]);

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

  // The Preview in Prepare's sheet is a link in the generated page: its click runs the preview (a post that writes nothing) and the page stays where it is.
  const onPreview = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest?.('a[href="#preview"]');
    if (!a) return;
    e.preventDefault();
    send("preview");
  };

  const waiting = agreementWaiting(data);
  const headRow = typeof data.head === "string" ? null : data.head;
  const agreementRead = typeof data.agreement === "string" ? null : data.agreement;
  // The warnings shown: the read's (pending or acknowledged), then any a refused request names that the read does not. A press no request has recorded yet reads "recorded when you go ahead", not "acknowledged by you".
  const warnList: ShownWarning[] = (() => {
    const list = [...(agreementRead?.warnings ?? [])];
    for (const w of refused?.warnings ?? []) if (!list.some((x) => x.fingerprint === w.fingerprint)) list.push(w);
    return list.map((w) => ({ ...w, text: warningText(w), acknowledged: w.acknowledged ?? (pressed[w.fingerprint] ? { by: t("You"), at: pressed[w.fingerprint]!, pending: true as const } : null) }));
  })();
  useEffect(() => {
    if (refused) document.getElementById("pg-legal-warnings")?.focus();
  }, [refused]);
  // Move to Lost & Dead is the job's own retire (POST /api/projects/:id/retire), asked for with the shared Retire dialog.
  const retire = async (reason: string, revision: number): Promise<RetireResult> => {
    const r = await retireJob(jobId, reason, revision, fetch);
    if (r.ok) return { kind: "ok" };
    if (r.status === 409 && r.code === "stale_revision") return { kind: "stale", changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null };
    return { kind: "refused", message: r.message };
  };
  const latest = async (): Promise<number | null> => {
    try {
      return (await api<RetireHead>("GET", `/api/projects/${jobId}`)).revision;
    } catch {
      return null;
    }
  };
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {Page(v)}
      {warnList.length ? (
        <div id="pg-legal-warnings" tabIndex={-1}>
          <AcknowledgeWarnings warnings={warnList} onAcknowledge={acknowledge} busy={ui.busy} />
        </div>
      ) : null}
      {agreementRead ? <LateCancellation page={agreementRead} insurerNone={insurerNone} onInsurer={(none) => ((key.current = newKey()), setInsurerNone(none))} onDone={(n) => (n && say(n), reload())} online={online} /> : null}
      {waiting ? (
        <p className="kit-p" role="status">
          {t("Loading the agreement…")}
        </p>
      ) : null}
      {companyReadFailed(data) ? (
        <div className="kit-alert" role="alert">
          <p>{t("The company record could not be read, so the company identity cannot be saved yet.")}</p>
          <div className="kit-row">
            <button type="button" className="kit-act sv-f" onClick={reloadCompany}>
              {t("Retry")}
            </button>
          </div>
        </div>
      ) : null}
      {sending && agreementRead && now ? (
        <SendPanel
          page={agreementRead}
          today={todayIn(now, timeZone ?? agreementRead.company.timeZone)}
          online={online}
          handoverOnly={!agreementRead.can.send}
          notice={sending === "cancellation_notice"}
          onClose={() => setSending(false)}
          onDone={(notice) => {
            setSending(false);
            say(notice);
            reload();
          }}
        />
      ) : null}
      {host
        ? createPortal(
            // eslint-disable-next-line jsx-a11y/no-static-element-interactions
            <div data-sh-words style={{ display: "contents" }} onClick={onPreview}>
              {PageAfter(v)}
              {ui.sheet === "co" ? (
                <Suspense fallback={null}>
                  <KitSheets v={v} />
                </Suspense>
              ) : null}
              {retiring && headRow ? (
                <RetireDialog
                  jobNumber={headRow.jobNumber}
                  reasons={RETIRE_REASONS}
                  revision={headRow.revision}
                  timeZone={timeZone ?? agreementRead?.company.timeZone}
                  retire={retire}
                  latest={latest}
                  onClose={() => setRetiring(false)}
                  onDone={() => {
                    setRetiring(false);
                    say(t("The job was moved to Lost & Dead."));
                    reload();
                  }}
                />
              ) : null}
              {ui.sheet === "void" || ui.sheet === "fail" || ui.sheet === "earlier" || ui.sheet === "revoke" ? (
                <Suspense fallback={null}>
                  <ReasonSheet v={v} />
                </Suspense>
              ) : null}
            </div>,
            host,
          )
        : null}
    </div>
  );
}
