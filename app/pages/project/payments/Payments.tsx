// The Payments page (A34c, the first part): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Payments.tsx)
// drawn from the page bag (./bag.ts) on the job's payments (./data.ts). The sheets' Save calls the real routes (./save.ts) and reads the page again after a write.
// The job's Payments tab at `projects/:id/payments` (A34d2).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { type ShownWarning, type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import { newKey } from "../../../lib/api";
import type { MemberRole } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { todayIn } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Payments";
import type { Bag } from "../../../ui/runtime";
import { type Actions, followUps, handWhat, NO_UI, paymentsBag, UNREAD_LINE, type UiState, waitWhat } from "./bag";
import { readsLedger, usePaymentsData } from "./data";
import { acceptProposal, decideProposal } from "./proposal";
import type { KeyBook } from "../materials/actions";
import { handedTo, type FollowStep, handOffQueued, moveDelivery, type Outcome, planAsk, planSheet, type Plan, resumable, runFollowStep, runResume, runSend, runSheet, type PaperSend, SEND_CHANNEL, type SendChannel, type SendLink, type SendRecipient, UNREAD_SEND, zonedToIso } from "./save";
import { t, tp } from "./words";
import { isSampleHead, SAMPLE_NO_SEND } from "../../../lib/sample-send";

// The kit sheet of the work day (P-68) is the shell's generated block (app/ui/generated/_shell/Sheets.tsx). It also holds the design's sample text for
// other sheets, so it loads on demand, when the work-day sheet opens, and not with the route (client-bundle.test.ts reads static imports only).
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

// The reason dialog (K6, Return… on a proposed work day) is the shell's kit block (app/ui/generated/_shell/Kit.tsx); it loads on demand with the dialog.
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
const FOCUS: Record<string, string> = { ret: "kit-sheet-k-h", sch: "pg-61-h", pay: "pg-62-h", inv: "pg-65-h", cred: "pg-66-h", hand: "pg-67-h", fol: "pg-63-h", ref: "pg-64-h", wd: "kit-sheet-s-h" };

export function Payments({ office, toast, jobId, role, timeZone }: { office: Bag; toast?: { show: (text: string, undo?: (() => void) | null) => void }; jobId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { data, reload } = usePaymentsData(jobId, role);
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
  const key = useRef(newKey());
  // The decision on a proposed work day: one key per intent (see ./proposal.ts), one press at a time, and the online flag the handlers read when they run.
  const decisionKeys = useRef<KeyBook>(new Map());
  const deciding = useRef(false);
  const onlineRef = useRef(online);
  onlineRef.current = online;
  // A send's links, shown for the person to click (the app opens nothing by itself); one idempotency key per paper and channel until it is handed over.
  const [links, setLinks] = useState<{ doc: string; items: SendLink[] } | null>(null);
  const sendKeys = useRef<Record<string, string>>({});
  const sending = useRef(false);
  const handing = useRef(false);
  // One number per request that can come back after the person moved on (Hand off, Try again, a follow-up): an answer whose number is not the latest is ignored, so a job A, B, A walk never takes B's or an older A's answer for this one.
  const reqNo = useRef({ hand: 0, resume: 0, fu: 0 });
  // The waiting entries' Resume (page-owned: the generated Waiting card has no control): what the server said per entry, shown until dismissed.
  const [resumed, setResumed] = useState<{ busy: boolean; lines: string[] }>({ busy: false, lines: [] });
  // The follow-ups of a handed electronic hand-over (page-owned: the generated hand-over row has no such control): which row is working, and the server's words per row.
  const [fu, setFu] = useState<{ busy: string; msg: Record<string, string> }>({ busy: "", msg: {} });
  // Gates 2 (docs/spec/acknowledge.md): a rule that warns and never stops. `refused` is a sheet's request the server answered with 409 acknowledge_required: its warnings are shown with Acknowledge
  // (the sheet closes, nothing was written), and the same request goes again once each is acknowledged. `pressed` holds the presses no request has recorded yet.
  const [refused, setRefused] = useState<{ warnings: WarningView[]; plan: Extract<Plan, { ok: true }> } | null>(null);
  const [pressed, setPressed] = useState<Record<string, string>>({});
  const pressedRef = useRef(pressed);
  pressedRef.current = pressed;
  const refusedRef = useRef(refused);
  refusedRef.current = refused;
  const acking = useRef(false);
  const fuBusy = useRef(false);
  // The day the link stops is entered by the person (the server has no default lifetime), so "Send by email" first asks for it, then runs the send.
  // `again` holds the people the person ticked "Hand again" for (by project contact): who was already handed comes from the deliveries read, not from this page's memory.
  const [ask, setAsk] = useState<{ doc: string; channel: SendChannel; day: string; err: string; again: Record<string, boolean>; warnings?: WarningView[]; ack?: string[] } | null>(null);
  // Who this page handed since the deliveries were last read (until the new read replaces that one): a second click cannot hand the paper to the same person before the read catches up.
  const justHanded = useRef<{ at: unknown; ids: Set<string> } | null>(null);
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
    sendKeys.current = {};
    decisionKeys.current = new Map();
    justHanded.current = null;
    setLinks(null);
    setAsk(null);
    setResumed({ busy: false, lines: [] });
    setFu({ busy: "", msg: {} });
    setRefused(null);
    setPressed({});
    fuBusy.current = false;
    handing.current = false;
    reqNo.current = { hand: reqNo.current.hand + 1, resume: reqNo.current.resume + 1, fu: reqNo.current.fu + 1 };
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

  /** Acknowledge: the press is carried; once every warning the server asked about is acknowledged, the refused request goes again with their fingerprints. */
  const acknowledge = useCallback(
    (fingerprint: string) => {
      const at = new Date().toISOString();
      const next = { ...pressedRef.current, [fingerprint]: pressedRef.current[fingerprint] ?? at };
      pressedRef.current = next;
      setPressed(next);
      const r = refusedRef.current;
      if (!r || acking.current || r.warnings.some((w) => !w.acknowledged && !next[w.fingerprint])) return;
      const again = { ...r.plan, body: withAcknowledged(r.plan.body, Object.keys(next)) };
      acking.current = true;
      setUi((u) => ({ ...u, busy: true }));
      void runSheet((...x) => fetch(...x), again)
        .then((o) => {
          setUi((u) => ({ ...u, busy: false }));
          if (o.warnings) return setRefused({ warnings: o.warnings, plan: again });
          setRefused(null);
          setPressed({});
          if (o.done) finish(o);
          else {
            say(o.msg ?? "");
            if (o.reload) reload();
          }
        })
        .finally(() => (acking.current = false));
    },
    [finish, reload, say],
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
        void runSheet((...x) => fetch(...x), plan).then((o) => {
          if (!o.warnings) return finish(o);
          // The server asks to acknowledge first: the sheet closes and the warnings show with Acknowledge; nothing was written.
          setUi((u) => ({ ...NO_UI, filter: u.filter }));
          setPressed({});
          setRefused({ warnings: o.warnings, plan });
        });
      },
      send: (documentId, channel) => {
        if (isSampleHead(dataRef.current.head)) return say(SAMPLE_NO_SEND);
        // The links of an earlier send stay until the person dismisses them (or the job changes): asking for another does not take them away.
        setAsk({ doc: documentId, channel, day: "", err: "", again: {} });
      },
      notice: say,
      // Accept: no sheet; the notice or the server's refusal sentence is a toast, and the page reads again (the lien deadline counts the accepted day).
      wdAccept: (proposalId) => {
        if (uiRef.current.busy) return;
        // The Accept button is held (ui.busy) for the request; a job switch meanwhile reset the page, so the release does not touch the new job's own busy.
        const job = lastJob.current;
        void acceptProposal({ id: proposalId, decision: "accepted", reason: "", online: onlineRef.current, busy: deciding, keys: decisionKeys.current }, (on) => {
          if (on || lastJob.current === job) setUi((u) => ({ ...u, busy: on }));
        }).then((o) => {
          if (!o) return;
          say(o.done ? o.notice : (o.msg ?? ""));
          if (o.done || o.reload) reload();
        });
      },
      // Return: the dialog's Return button. A reason is needed (the dialog says so under the field); a refusal's sentence stays in the dialog, and a 409 reads the page again.
      wdReturn: () => {
        const cur = uiRef.current;
        if (cur.sheet !== "ret" || cur.busy || deciding.current) return;
        const opened = cur.workFor;
        setUi((u) => ({ ...u, busy: true, msg: "" }));
        void decideProposal({ id: opened, decision: "returned", reason: cur.f.text ?? "", online: onlineRef.current, busy: deciding, keys: decisionKeys.current }).then((o) => {
          if (!o) return setUi((u) => ({ ...u, busy: false }));
          // An answer for a dialog that was closed meanwhile changes nothing there, but a saved decision still reads again.
          const live = uiRef.current.sheet === "ret" && uiRef.current.workFor === opened;
          if (o.done) {
            if (live) setUi((u) => ({ ...NO_UI, filter: u.filter }));
            say(o.notice);
            reload();
            return;
          }
          if (live) setUi((u) => ({ ...u, busy: false, err: o.err ?? {}, msg: o.msg ?? "" }));
          if (o.reload) reload();
        });
      },
      approve: (id) => void moveDelivery((...x) => fetch(...x), id, "approve").then((o) => (o.done ? finish(o) : (say(o.msg ?? ""), o.reload && reload()))),
      handed: (id) => void moveDelivery((...x) => fetch(...x), id, "handoff").then((o) => (o.done ? finish(o) : (say(o.msg ?? ""), o.reload && reload()))),
      // "Hand off" on an approved electronic hand-over: the address the server returns goes to the links panel, shown once, for the person to click. A suppression says the server's reason.
      handOff: (id) => {
        const row = typeof data.deliveries === "string" ? undefined : data.deliveries.deliveries.find((d) => d.id === id);
        if (!row || handing.current) return;
        handing.current = true;
        setUi((u) => ({ ...u, handId: id }));
        const mine = ++reqNo.current.hand;
        const read = data.deliveries;
        void handOffQueued((...x) => fetch(...x), row)
          .then((o) => {
            if (o.link) {
              const link = o.link;
              const doc = row.paymentDocumentId ?? "";
              setLinks((cur) => ({ doc, items: [...(cur && cur.doc === doc ? cur.items.filter((x) => x.uri !== link.uri) : []), link] }));
              const channel = (Object.keys(SEND_CHANNEL) as SendChannel[]).find((c) => SEND_CHANNEL[c] === row.channel);
              if (channel) {
                const ids = justHanded.current && justHanded.current.at === read ? justHanded.current.ids : new Set<string>();
                ids.add(`${doc}:${channel}:${row.projectContactId}`);
                justHanded.current = { at: read, ids };
              }
            }
            say(o.done ? o.notice : (o.msg ?? ""));
            if (o.done || o.reload) reload();
          })
          .finally(() => {
            // A job switch reset the flag and the number; this answer's clean-up must not clear a newer request's.
            if (reqNo.current.hand !== mine) return;
            handing.current = false;
            setUi((u) => (u.handId === id ? { ...u, handId: "" } : u));
          });
      },
    }),
    [navigate, reload, data.payments, data.agreement, data.deliveries, today, finish, say],
  );
  // The paper and the people the server offers for the channel now.
  const paperOf = (docId: string, channel: SendChannel) => {
    const doc = typeof data.payments === "string" || !("documents" in data.payments) ? undefined : data.payments.documents.find((d) => d.id === docId);
    return { doc, entry: (doc as ({ send?: PaperSend } & object) | undefined)?.send?.[channel] };
  };
  // Who among the offered people was already handed this paper on this channel: the deliveries read, and anyone this page handed since it was read. Null while that read is not here.
  const handedOf = (doc: { id: string; kind: string }, channel: SendChannel, offered: readonly SendRecipient[]): Set<string> | null => {
    if (typeof data.deliveries === "string") return null;
    const handed = handedTo(data.deliveries.deliveries, doc, channel);
    const mine = justHanded.current;
    if (mine && mine.at === data.deliveries) for (const r of offered) if (mine.ids.has(`${doc.id}:${channel}:${r.projectContactId}`)) handed.add(r.projectContactId);
    return handed;
  };
  // The asked-for day is typed; the request goes to the people not yet handed this paper by this channel (and those ticked "Hand again"), and its key is built from
  // that set, so a changed set is a different request with a new idempotency key. Nothing is sent until "Make the link".
  const runAsk = (acknowledged: readonly string[] = ask?.ack ?? []) => {
    if (!ask || sending.current || !today) return;
    const { doc, entry } = paperOf(ask.doc, ask.channel);
    if (!doc || !entry?.recipients.length) {
      say(t("Send is no longer offered for this paper."));
      return setAsk(null);
    }
    const plan = planAsk({ docId: ask.doc, channel: ask.channel, offered: entry.recipients, handed: handedOf(doc, ask.channel, entry.recipients), again: ask.again, dayText: ask.day, today });
    if (!plan.go) {
      // Nothing is sent: the form says why (everyone already handed, the hand-overs not read, or the day), and a toast repeats it unless it is only the day.
      if (!plan.dayOnly) say(plan.err);
      return setAsk({ ...ask, err: plan.err });
    }
    const { send, day, key: k } = plan;
    sending.current = true;
    sendKeys.current[k] ??= newKey();
    const read = data.deliveries;
    void runSend((...x) => fetch(...x), doc, ask.channel, send, sendKeys.current[k]!, day, acknowledged)
      .then((o) => {
        // Gates 2: the server asks to acknowledge first; nothing was written, so the same request goes again after Acknowledge.
        if (o.warnings) return setAsk((a) => (a ? { ...a, warnings: o.warnings, err: "" } : a));
        // New links join the ones still shown for the same paper (a retry hands over only the rows not yet handed); a send with none leaves them alone.
        if (o.links.length) setLinks((cur) => ({ doc: ask.doc, items: [...(cur && cur.doc === ask.doc ? cur.items.filter((x) => !o.links.some((n) => n.uri === x.uri)) : []), ...o.links] }));
        if (o.handedIds?.length) {
          const ids = justHanded.current && justHanded.current.at === read ? justHanded.current.ids : new Set<string>();
          for (const id of o.handedIds) ids.add(`${ask.doc}:${ask.channel}:${id}`);
          justHanded.current = { at: read, ids };
        }
        // The key is kept only for a lost reply (the server may have kept the request, and a retry must find it). Any other answer ends the intent: who was handed is read
        // from the deliveries, so the next send goes only to the people not yet handed, which is a different set and a new key. A row left queued by a refused approve
        // or hand-off stays in the hand-overs list for the person to approve or cancel there.
        if (!o.lost) delete sendKeys.current[k];
        if (o.done) setAsk(null);
        else setAsk((a) => (a ? { ...a, err: o.msg } : a));
        say(o.msg);
        if (o.done || o.reload) reload();
      })
      .finally(() => (sending.current = false));
  };
  // Owner/Admin only (can.manage), and only when a waiting row can still move (a refused entry and a conflict never apply).
  const pay = typeof data.payments === "string" ? null : data.payments;
  const canTry = resumable(pay && "waiting" in pay && pay.can.manage ? pay.waiting : []);
  const tryAgain = () => {
    if (resumed.busy || !canTry.length) return;
    setResumed({ busy: true, lines: [] });
    const mine = ++reqNo.current.resume;
    void runResume((...x) => fetch(...x), canTry.map((w) => ({ inboundId: w.inboundId, label: waitWhat(w) }))).then((lines) => {
      if (reqNo.current.resume !== mine) return;
      setResumed({ busy: false, lines });
      reload();
    });
  };
  const deliveriesRead = typeof data.deliveries === "string" ? null : data.deliveries.deliveries;
  const follow = pay && "documents" in pay && deliveriesRead ? followUps(deliveriesRead, pay.can.manage) : [];
  const followUp = (d: (typeof follow)[number]["d"], step: () => FollowStep) => {
    if (fuBusy.current) return;
    let s: FollowStep;
    try {
      s = step();
    } catch (e) {
      return setFu((x) => ({ ...x, msg: { ...x.msg, [d.id]: e instanceof Error ? e.message : t("Enter the day and time.") } }));
    }
    fuBusy.current = true;
    setFu({ busy: d.id, msg: {} });
    const mine = ++reqNo.current.fu;
    void runFollowStep((...x) => fetch(...x), d, s)
      .then((o) => {
        // The person moved to another job meanwhile: this answer is for the last one and shows nothing here.
        if (reqNo.current.fu !== mine) return;
        setFu({ busy: "", msg: o.done ? {} : { [d.id]: o.msg ?? "" } });
        if (o.done) say(o.notice);
        if (o.done || o.reload) reload();
      })
      .finally(() => {
        if (reqNo.current.fu === mine) fuBusy.current = false;
      });
  };
  const askPaper = ask ? paperOf(ask.doc, ask.channel) : null;
  const askHanded = ask && askPaper?.doc && askPaper.entry ? handedOf(askPaper.doc, ask.channel, askPaper.entry.recipients) : null;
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
  useEffect(() => {
    if (refused) document.getElementById("pg-warnings")?.focus();
  }, [refused]);
  const ledger = readsLedger(role);
  const waiting = ledger && (data.payments === "loading" || data.agreement === "loading") && data.head !== "loading";
  const failed = ledger && !waiting && [data.payments, data.agreement, data.deliveries].some((x) => x === "unavailable" || x === "missing" || x === "denied");
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {Page(v)}
      {refused ? (
        <div id="pg-warnings" tabIndex={-1}>
          <AcknowledgeWarnings
            warnings={refused.warnings.map((w): ShownWarning => ({ ...w, acknowledged: w.acknowledged ?? (pressed[w.fingerprint] ? { by: "", at: pressed[w.fingerprint]!, pending: true as const } : null) }))}
            onAcknowledge={acknowledge}
            busy={ui.busy}
          />
        </div>
      ) : null}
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
      {canTry.length || resumed.lines.length ? (
        <div className="kit-panel" data-testid="resume-panel">
          {canTry.length ? (
            <button type="button" className="kit-act sv-f" disabled={resumed.busy || !online} onClick={tryAgain}>
              {resumed.busy ? t("Trying…") : t("Try the waiting entries again")}
            </button>
          ) : null}
          {resumed.lines.length ? (
            <div role="status" data-testid="resume-lines">
              {resumed.lines.map((l, n) => (
                <p key={n} className="kit-p">
                  {l}
                </p>
              ))}
              <button type="button" className="kit-act sv-f" onClick={() => setResumed({ busy: false, lines: [] })}>
                {t("Dismiss")}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {follow.length && pay && "documents" in pay ? (
        <div className="kit-panel" data-testid="delivery-followups" role="group" aria-label={t("Hand-overs to confirm")}>
          <p className="kit-p">{t("Once you have sent it from your own app, record what happened here.")}</p>
          {follow.map(({ d, outcome, revoke }) => {
            const hold = fu.busy !== "" || !online;
            const text = (f: HTMLFormElement, name: string) => (f.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement).value.trim();
            return (
              <div key={d.id} role="group" aria-label={`${handWhat(d, pay.documents.find((x) => x.id === d.paymentDocumentId))} · ${d.contactName}`} data-testid="delivery-followup">
                <p className="kit-p">{`${handWhat(d, pay.documents.find((x) => x.id === d.paymentDocumentId))} · ${d.contactName} · ${d.channelText}`}</p>
                {outcome ? (
                  <>
                    <button type="button" className="kit-act sv-f" disabled={hold} onClick={() => followUp(d, () => ({ step: "sent" }))}>
                      {t("Mark sent now")}
                    </button>
                    <details>
                      <summary>{t("It was sent earlier")}</summary>
                      <form onSubmit={(e) => (e.preventDefault(), followUp(d, () => ({ step: "sent", sentAt: zonedToIso(text(e.currentTarget, "sent-at") || "-", timeZone ?? "America/Chicago") })))}>
                        <label className="kit-p" htmlFor={`pg-sent-${d.id}`}>
                          {t("Sent at (Central time)")}
                        </label>
                        <input id={`pg-sent-${d.id}`} name="sent-at" className="kit-input" type="datetime-local" step="1" required />
                        <p className="kit-p">{t("Between the handoff and now.")}</p>
                        <button type="submit" className="kit-act sv-f" disabled={hold}>
                          {t("Mark sent")}
                        </button>
                      </form>
                    </details>
                    <details>
                      <summary>{t("Mark failed")}</summary>
                      <form onSubmit={(e) => (e.preventDefault(), followUp(d, () => ({ step: "failed", reason: text(e.currentTarget, "fail-reason") })))}>
                        <label className="kit-p" htmlFor={`pg-fail-${d.id}`}>
                          {t("What happened")}
                        </label>
                        <textarea id={`pg-fail-${d.id}`} name="fail-reason" className="kit-input" required maxLength={500} rows={2} />
                        <button type="submit" className="kit-act sv-f" disabled={hold}>
                          {t("Mark failed")}
                        </button>
                      </form>
                    </details>
                  </>
                ) : null}
                {revoke ? (
                  <details>
                    <summary>{t("Revoke the link")}</summary>
                    <form onSubmit={(e) => (e.preventDefault(), followUp(d, () => ({ step: "revoke", reason: text(e.currentTarget, "revoke-reason") })))}>
                      <label className="kit-p" htmlFor={`pg-revoke-${d.id}`}>
                        {t("Why")}
                      </label>
                      <textarea id={`pg-revoke-${d.id}`} name="revoke-reason" className="kit-input" required maxLength={500} rows={2} />
                      <p className="kit-p">{t("The customer's link stops working at once and shows that it was withdrawn.")}</p>
                      <button type="submit" className="kit-act sv-f" disabled={hold}>
                        {t("Revoke the link")}
                      </button>
                    </form>
                  </details>
                ) : null}
                {fu.busy === d.id ? <p className="kit-p" role="status">{t("Saving…")}</p> : null}
                {fu.msg[d.id] ? (
                  <p className="kit-p" role="alert">
                    {fu.msg[d.id]}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
      {ask ? (
        <form className="kit-panel" data-testid="send-ask" onSubmit={(e) => (e.preventDefault(), runAsk())}>
          <label className="kit-p" htmlFor="pg-send-day">
            {t("The link works until the end of")}
          </label>
          <input id="pg-send-day" className="kit-input" type="text" value={ask.day} placeholder={t("Thu Nov 12")} onChange={(e) => setAsk({ ...ask, day: e.target.value, err: "" })} />
          {ask && askPaper?.entry && !askHanded && data.deliveries !== "loading" ? (
            <p className="kit-p" role="alert">
              {UNREAD_SEND}
            </p>
          ) : null}
          {askPaper?.entry && askHanded
            ? askPaper.entry.recipients
                .filter((r) => askHanded.has(r.projectContactId))
                .map((r) => (
                  <div key={r.projectContactId} role="group" aria-label={tp("Already handed to {1}", r.name)}>
                    <p className="kit-p">{tp("Already handed to {1}", r.name)}</p>
                    <label className="kit-p">
                      <input type="checkbox" checked={!!ask.again[r.projectContactId]} onChange={(e) => setAsk({ ...ask, again: { ...ask.again, [r.projectContactId]: e.target.checked }, err: "" })} /> {t("Hand again")}
                    </label>
                  </div>
                ))
            : null}
          <AcknowledgeWarnings
            warnings={(ask.warnings ?? []).map((w) => ((ask.ack ?? []).includes(w.fingerprint) && !w.acknowledged ? { ...w, acknowledged: { by: "", at: "", pending: true as const } } : w))}
            busy={sending.current}
            onAcknowledge={(fp) => {
              const next = [...new Set([...(ask.ack ?? []), fp])];
              setAsk({ ...ask, ack: next });
              if ((ask.warnings ?? []).every((w) => w.acknowledged || next.includes(w.fingerprint))) runAsk(next);
            }}
          />
          {ask.err ? (
            <p className="kit-p" role="alert">
              {ask.err}
            </p>
          ) : null}
          <button type="submit" className="kit-act sv-f">
            {t("Make the link")}
          </button>
          <button type="button" className="kit-act sv-f" onClick={() => setAsk(null)}>
            {t("Cancel")}
          </button>
        </form>
      ) : null}
      {links ? (
        <div className="kit-panel" role="status" data-testid="send-links">
          <p className="kit-p">{t("Nothing has been sent. Open each link to send it from your own app. It is shown only once.")}</p>
          {links.items.map((l) => (
            <p key={l.uri} className="kit-p">
              <a className="kit-act sv-f" href={l.uri} data-testid="send-link">
                {`${l.label} · ${l.name}`}
              </a>
            </p>
          ))}
          <button type="button" className="kit-act sv-f" onClick={() => setLinks(null)}>
            {t("Dismiss")}
          </button>
        </div>
      ) : null}
      {host
        ? createPortal(
            <div data-sh-words style={{ display: "contents" }}>
              {PageAfter(v)}
              {v.shp?.P68 ? (
                <Suspense fallback={null}>
                  <KitSheets v={v} />
                </Suspense>
              ) : null}
              {v.shp?.K6 ? (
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
