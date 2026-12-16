// The Closeout tab's send controls for a stored completion certificate or warranty, on the Payments tab's pattern (app/pages/project/payments/Payments.tsx): "Send by email" and
// "Send by text" first ask for the link's last day and who it goes to, then queue the send on one idempotency key, approve it at once (the Owner or an Admin is the one sending, so
// his own approval is recorded and no second person is waited on), and hand it off. The hand-off's link (sms: or mailto:) is shown once for the person to open in their own app:
// the page opens nothing and nothing is sent by the app. A hand-off the server's pre-send check stops shows the server's reason and sends nothing. Then the person says sent or failed.
import { dayText } from "../../../shell/ProjectFrame";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { newKey } from "../../../lib/api";
import type { PageData } from "./data";
import { awaitingOutcome, SEND_PURPOSE, type SendKind, sendOffers } from "./send";
import { handedTo, planAsk, runFollowStep, runSend, type SendChannel, type SendLink, type SendRecipient, UNREAD_SEND } from "../payments/save";
import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import type { WarningView } from "../../../lib/acknowledge";
import { t, tp } from "./words";

interface Ask {
  doc: SendKind;
  channel: SendChannel;
  day: string;
  err: string;
  /** People ticked "Hand again" (already handed this paper on this channel). */
  again: Record<string, boolean>;
  /** People the Owner unticked: they are offered but not sent to. */
  skip: Record<string, boolean>;
  /** Gates 2: the warnings the server asked to acknowledge, and the fingerprints pressed so far. */
  warnings?: WarningView[];
  ack?: string[];
}

export interface SendPanelsInput {
  jobId: string;
  data: PageData;
  today: string | null;
  online: boolean;
  say: (text: string) => void;
  reload: () => void;
  /** The Owner is viewing as another person: no send panel and no hand-over to confirm is drawn. */
  viewing?: boolean;
}

/** The send state of the page and the panels it draws (nothing while idle). `open` is the document row's button. */
export function useCloseoutSend(i: SendPanelsInput): { open: (doc: SendKind, channel: SendChannel) => void; panels: ReactNode } {
  const { jobId, data, today, online, say, reload, viewing } = i;
  const [ask, setAsk] = useState<Ask | null>(null);
  const [links, setLinks] = useState<{ doc: string; items: SendLink[] } | null>(null);
  const [fu, setFu] = useState<{ busy: string; msg: Record<string, string> }>({ busy: "", msg: {} });
  const sendKeys = useRef<Record<string, string>>({});
  const sending = useRef(false);
  const fuBusy = useRef(false);
  // Who this page handed since the hand-overs were last read: a second click cannot hand the paper to the same person before the read catches up.
  const justHanded = useRef<{ at: unknown; ids: Set<string> } | null>(null);

  // Another job: nothing of the last one stays.
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current === jobId) return;
    lastJob.current = jobId;
    sendKeys.current = {};
    justHanded.current = null;
    fuBusy.current = false;
    setAsk(null);
    setLinks(null);
    setFu({ busy: "", msg: {} });
  }, [jobId]);

  const closeout = typeof data.closeout === "string" ? null : data.closeout;
  const docOf = (k: SendKind) => closeout?.documents.find((d) => d.kind === SEND_PURPOSE[k]);
  const read = data.send && data.send !== "skipped" ? data.send : null;

  // Opening the form puts focus on its first field, so a press is seen to do something.
  const asking = !!ask;
  useEffect(() => {
    if (asking) document.getElementById("pg-csend-day")?.focus();
  }, [asking]);

  const open = useCallback((doc: SendKind, channel: SendChannel) => setAsk({ doc, channel, day: "", err: "", again: {}, skip: {} }), []);

  const handedOf = (docId: string, kind: SendKind, channel: SendChannel, offered: readonly SendRecipient[]): Set<string> | null => {
    const d = data.deliveries;
    if (!Array.isArray(d)) return null;
    const handed = handedTo(d, { id: docId, kind: SEND_PURPOSE[kind] }, channel);
    const mine = justHanded.current;
    if (mine && mine.at === d) for (const r of offered) if (mine.ids.has(`${docId}:${channel}:${r.projectContactId}`)) handed.add(r.projectContactId);
    return handed;
  };

  const runAsk = (acknowledged: readonly string[] = ask?.ack ?? []) => {
    if (!ask || sending.current || !today) return;
    const doc = docOf(ask.doc);
    const offered = sendOffers(read, ask.channel);
    if (!doc || !read || !offered.length) {
      say(t("Send is no longer offered for this paper."));
      return setAsk(null);
    }
    const chosen = offered.filter((r) => !ask.skip[r.projectContactId]);
    if (!chosen.length) return setAsk({ ...ask, err: t("Choose who to send it to.") });
    const plan = planAsk({ docId: doc.id, channel: ask.channel, offered: chosen, handed: handedOf(doc.id, ask.doc, ask.channel, offered), again: ask.again, dayText: ask.day, today });
    if (!plan.go) {
      if (!plan.dayOnly) say(plan.err);
      return setAsk({ ...ask, err: plan.err });
    }
    const { send, day, key: k } = plan;
    sending.current = true;
    sendKeys.current[k] ??= newKey();
    const readAt = data.deliveries;
    const sentDoc = { id: doc.id, kind: SEND_PURPOSE[ask.doc], agreementId: read.agreementId };
    const { doc: kind, channel } = ask;
    void runSend((...x) => fetch(...x), sentDoc, channel, send, sendKeys.current[k]!, day, acknowledged)
      .then((o) => {
        // Gates 2: the server asks to acknowledge first; nothing was written, so the same request goes again after Acknowledge.
        if (o.warnings) return setAsk((a) => (a && a.doc === kind ? { ...a, warnings: o.warnings, err: "" } : a));
        if (o.links.length) setLinks((cur) => ({ doc: doc.id, items: [...(cur && cur.doc === doc.id ? cur.items.filter((x) => !o.links.some((n) => n.uri === x.uri)) : []), ...o.links] }));
        if (o.handedIds?.length) {
          const ids = justHanded.current && justHanded.current.at === readAt ? justHanded.current.ids : new Set<string>();
          for (const id of o.handedIds) ids.add(`${doc.id}:${channel}:${id}`);
          justHanded.current = { at: readAt, ids };
        }
        // The key is kept only for a lost reply (the server may have kept the request, and a retry must find it); any other answer ends the intent.
        if (!o.lost) delete sendKeys.current[k];
        if (o.done) setAsk(null);
        else setAsk((a) => (a && a.doc === kind ? { ...a, err: o.msg } : a));
        say(o.msg);
        if (o.done || o.reload) reload();
      })
      .finally(() => (sending.current = false));
  };

  const askOffered = ask ? sendOffers(read, ask.channel) : [];
  const askDoc = ask ? docOf(ask.doc) : undefined;
  const askHanded = ask && askDoc ? handedOf(askDoc.id, ask.doc, ask.channel, askOffered) : null;

  const waiting = awaitingOutcome(data.deliveries);
  const followUp = (d: (typeof waiting)[number], step: { step: "sent" } | { step: "failed"; reason: string }) => {
    if (fuBusy.current) return;
    fuBusy.current = true;
    setFu({ busy: d.id, msg: {} });
    const job = lastJob.current;
    void runFollowStep((...x) => fetch(...x), d, step)
      .then((o) => {
        if (lastJob.current !== job) return;
        setFu({ busy: "", msg: o.done ? {} : { [d.id]: o.msg ?? "" } });
        if (o.done) say(o.notice);
        if (o.done || o.reload) reload();
      })
      .finally(() => (fuBusy.current = false));
  };

  const panels = viewing ? null : (
    <>
      {waiting.length ? (
        <div className="kit-panel" data-testid="closeout-followups" role="group" aria-label={t("Hand-overs to confirm")}>
          <p className="kit-p">{t("Once you have sent it from your own app, record what happened here.")}</p>
          {waiting.map((d) => {
            const hold = fu.busy !== "" || !online;
            const what = d.purpose === "warranty" ? t("Warranty") : t("Completion certificate");
            return (
              <div key={d.id} role="group" aria-label={`${what} · ${d.contactName}`} data-testid="closeout-followup">
                <p className="kit-p">{`${what} · ${d.contactName} · ${d.channelText}`}</p>
                <button type="button" className="kit-act sv-f" disabled={hold} onClick={() => followUp(d, { step: "sent" })}>
                  {t("Mark sent now")}
                </button>
                <details>
                  <summary>{t("Mark failed")}</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const reason = (e.currentTarget.elements.namedItem("fail-reason") as HTMLTextAreaElement).value.trim();
                      if (reason) followUp(d, { step: "failed", reason });
                    }}
                  >
                    <label className="kit-p" htmlFor={`pg-cfail-${d.id}`}>
                      {t("What happened")}
                    </label>
                    <textarea id={`pg-cfail-${d.id}`} name="fail-reason" className="kit-input" required maxLength={500} rows={2} />
                    <button type="submit" className="kit-act sv-f" disabled={hold}>
                      {t("Mark failed")}
                    </button>
                  </form>
                </details>
                {fu.busy === d.id ? (
                  <p className="kit-p" role="status">
                    {t("Saving…")}
                  </p>
                ) : null}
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
          <p className="kit-p">{ask.doc === "warranty" ? (ask.channel === "email" ? t("Send the warranty by email") : t("Send the warranty by text")) : ask.channel === "email" ? t("Send the completion certificate by email") : t("Send the completion certificate by text")}</p>
          {askOffered.length ? (
            <fieldset className="kit-p">
              <legend>{t("Send it to")}</legend>
              {askOffered.map((r) => (
                <label key={r.projectContactId} className="kit-p">
                  <input type="checkbox" checked={!ask.skip[r.projectContactId]} onChange={(e) => setAsk({ ...ask, skip: { ...ask.skip, [r.projectContactId]: !e.target.checked }, err: "" })} /> {r.name}
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="kit-p" role="alert">
              {t("Send is no longer offered for this paper.")}
            </p>
          )}
          <label className="kit-p" htmlFor="pg-csend-day">
            {t("The link works until the end of")}
          </label>
          <input id="pg-csend-day" className="kit-input" type="text" value={ask.day} placeholder={today ? dayText(today) : ""} onChange={(e) => setAsk({ ...ask, day: e.target.value, err: "" })} />
          {!askHanded && data.deliveries === null ? (
            <p className="kit-p" role="alert">
              {UNREAD_SEND}
            </p>
          ) : null}
          {askHanded
            ? askOffered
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
          <button type="submit" className="kit-act sv-f" disabled={!online}>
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
    </>
  );
  return { open, panels };
}
