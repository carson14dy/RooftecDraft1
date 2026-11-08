import { formatLongDay } from "@rooftec/domain";
import { useState } from "react";

import { api } from "../../lib/api";
import { FormError, useFormKey, useSubmit } from "../measurements/bits";
import { when } from "../measurements/view";
import { shortHash } from "../quote/view";
import { type DeliveryView, PURPOSE_TEXT, statusText, zonedToIso } from "./view";

/**
 * The delivery log (S4, CG5, FX15): every delivery with its masked recipient, status, mode, who and when, the version,
 * the files' hashes and the link's expiry or revocation. Never a token: an SMS or email handoff shows its composed
 * message and the sms: or mailto: link once, for Carson's own phone or mailbox, and only the redacted text is stored.
 * Carson then marks it sent (with when) or failed (with why); an unconfirmed handoff stays "awaiting confirmation" and is
 * never handed again. A suppressed row says why, and nothing was handed out.
 */

interface Props {
  deliveries: DeliveryView[];
  versionNumber: (versionId: string) => number | null;
  canSend: boolean;
  /** The company's zone (CLK-1): a typed sending time is read in it. */
  timeZone: string;
  onDone: () => void;
  onConflict: (message: string) => void;
  /** Rows to leave out (the Quote page shows its quote deliveries only). */
  filter?: (d: DeliveryView) => boolean;
}

/** What an Owner/Admin approves, by purpose: money documents are handed over, a payment reminder is its own thing. */
const approveNoun = (p: DeliveryView["purpose"]): string => (p === "payment_reminder" ? "payment reminder" : p === "invoice" || p === "receipt" ? "hand-over" : "reminder");

const PILL: Record<DeliveryView["status"], string> = { draft: "warn", queued: "", handed: "warn", sent: "pos", failed: "neg", suppressed: "neg" };

export function DeliveriesLog({ deliveries, versionNumber, canSend, timeZone, onDone, onConflict, filter }: Props) {
  const [handed, setHanded] = useState<Record<string, { message: string; uri: string | null; status: string; reason?: string }>>({});
  const rows = filter ? deliveries.filter(filter) : deliveries;
  if (rows.length === 0) {
    return (
      <div className="empty" data-testid="deliveries-empty">
        <b>Nothing sent yet</b>
        <span>Queued, handed and sent deliveries are listed here with who and when.</span>
      </div>
    );
  }
  return (
    <ul className="delivery-list" data-testid="deliveries">
      {rows.map((d) => {
        const n = versionNumber(d.versionId);
        // The composed message (with its link) shows once, while the row awaits Carson's confirmation; never after.
        const shown = handed[d.id];
        const once = shown && (d.status === "handed" || (shown.status === "suppressed" && d.status === "suppressed")) ? shown : undefined;
        return (
          <li key={d.id} className="delivery" data-testid="delivery" data-status={d.status} data-purpose={d.purpose}>
            <div className="delivery-top">
              <b>
                {PURPOSE_TEXT[d.purpose]} to {d.contactName}
              </b>
              <span className="state-pills">
                <span className={`pill ${PILL[d.status]}`} data-testid="delivery-status">
                  {statusText(d)}
                </span>
                {d.simulated ? (
                  <span className="pill warn" data-testid="delivery-simulated">
                    Simulated
                  </span>
                ) : null}
              </span>
            </div>
            <p className="muted">
              {d.channelText}, {d.recipient}
              {n !== null ? `; quote version ${n}` : ""}; files {d.files.map((f) => `${f.kind.replace(/_/g, " ")} ${shortHash(f.sha256)}`).join(", ")}
            </p>
            <ul className="who-lines">
              {d.created ? <li>Queued by {d.created.name ?? "a former member"}, {when(d.created.at)}</li> : null}
              {d.handed ? (
                <li data-testid="handed-line">
                  Handed to {d.channel === "sms_carson_phone" ? "Carson's phone" : d.channel === "email_carson_mailbox" ? "Carson's mailbox" : "the customer"} by {d.handed.name ?? "a former member"},{" "}
                  {when(d.handed.at)}
                </li>
              ) : null}
              {d.status === "sent" && d.sentAt ? <li data-testid="sent-line">Sent {when(d.sentAt)}{d.outcome ? `, confirmed by ${d.outcome.name ?? "a former member"}` : ""}</li> : null}
              {d.status === "failed" ? <li className="why">Failed: {d.failedReason}</li> : null}
              {d.link ? (
                <li data-testid="link-line">
                  {d.link.revoked ? "Link revoked" : d.link.expiresOn ? `Link works until the end of ${formatLongDay(d.link.expiresOn)}` : "No link"}
                </li>
              ) : null}
              {d.message ? <li>Stored message: {d.message}</li> : null}
            </ul>
            {once ? (
              once.status === "suppressed" ? (
                <p className="error" role="alert">
                  Not handed off: {statusText({ status: "suppressed", suppressedReason: once.reason as never })}.
                </p>
              ) : (
                <div className="handoff stack tight" data-testid="handoff">
                  <p className="notice warn">Shown once: the link is not stored. Open it on Carson's phone or in his mailbox now, check the text, and send it from there.</p>
                  <label className="label" htmlFor={`msg-${d.id}`}>
                    The message
                  </label>
                  <textarea className="input" id={`msg-${d.id}`} readOnly value={once.message} rows={4} />
                  {once.uri ? (
                    <a className="btn primary" href={once.uri} data-testid="open-handoff">
                      {once.uri.startsWith("sms:") ? "Open in Messages" : "Open in Mail"}
                    </a>
                  ) : null}
                </div>
              )
            ) : null}
            {canSend ? (
              <Actions
                d={d}
                timeZone={timeZone}
                // An executed copy suppressed or failed, with no later copy to the same signer: another can be queued (review F1).
                requeue={
                  d.purpose === "executed_copy" &&
                  (d.status === "suppressed" || d.status === "failed") &&
                  !deliveries.some((x) => x.purpose === "executed_copy" && x.id !== d.id && x.agreementId === d.agreementId && x.projectContactId === d.projectContactId && (x.created?.at ?? "") > (d.created?.at ?? ""))
                }
                onHanded={(r) => setHanded({ ...handed, [d.id]: r })}
                onDone={onDone}
                onConflict={onConflict}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Actions({
  d,
  timeZone,
  requeue,
  onHanded,
  onDone,
  onConflict,
}: {
  d: DeliveryView;
  timeZone: string;
  requeue: boolean;
  onHanded: (r: { message: string; uri: string | null; status: string; reason?: string }) => void;
  onDone: () => void;
  onConflict: (m: string) => void;
}) {
  const act = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const again = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [againKey, renewAgain] = useFormKey();
  const outcome = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const revoke = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const electronic = d.channel !== "in_person" && d.mode === "manual";
  return (
    <div className="stack tight delivery-actions">
      {d.status === "draft" ? (
        <form aria-label={`Approve this ${approveNoun(d.purpose)}`} onSubmit={act.run(() => api("POST", `/api/deliveries/${d.id}/approve`, {}))}>
          <button className="btn" type="submit" disabled={act.busy}>
            Approve the {approveNoun(d.purpose)}
          </button>
        </form>
      ) : null}
      {d.status === "queued" ? (
        <form
          aria-label="Hand off"
          onSubmit={act.run(async () => {
            const r = await api<{ status: string; reason?: string; message?: string | null; uri?: string | null }>("POST", `/api/deliveries/${d.id}/handoff`, {});
            onHanded({ status: r.status, reason: r.reason, message: r.message ?? "", uri: r.uri ?? null });
          })}
        >
          <button className="btn primary" type="submit" disabled={act.busy} data-testid="handoff-button">
            {d.mode === "simulated" ? "Record the simulated send" : electronic ? (d.channel === "sms_carson_phone" ? "Prepare the text for Carson's phone" : "Prepare the email for Carson's mailbox") : "Record the hand-over in person"}
          </button>
        </form>
      ) : null}
      <FormError error={act.error} />
      {d.status === "handed" ? (
        <div className="actions-left">
          <form
            aria-label="Mark sent"
            // "Now" is the server's time (sentAt left out), never this device's clock, which may run ahead (review F12).
            onSubmit={outcome.run(() => api("POST", `/api/deliveries/${d.id}/outcome`, { outcome: "sent", revision: d.revision }))}
          >
            <button className="btn primary" type="submit" disabled={outcome.busy} data-testid="mark-sent">
              Mark sent now
            </button>
          </form>
          <details className="fold">
            <summary>
              <span className="btn-like">It was sent earlier</span>
            </summary>
            <form
              className="form inset"
              aria-label="Mark sent at a time"
              onSubmit={outcome.run((f) => {
                const sentAt = zonedToIso((f.elements.namedItem("sent-at") as HTMLInputElement).value, timeZone);
                return api("POST", `/api/deliveries/${d.id}/outcome`, { outcome: "sent", sentAt, revision: d.revision });
              })}
            >
              <div className="field">
                <label htmlFor={`sent-${d.id}`}>Sent at (Central time)</label>
                <input className="input" id={`sent-${d.id}`} name="sent-at" type="datetime-local" step="1" required />
                <span className="hint">Between the handoff and now.</span>
              </div>
              <div>
                <button className="btn" type="submit" disabled={outcome.busy}>
                  Mark sent
                </button>
              </div>
            </form>
          </details>
          <details className="fold">
            <summary>
              <span className="btn-like">Mark failed</span>
            </summary>
            <form
              className="form inset"
              aria-label="Mark failed"
              onSubmit={outcome.run((f) => {
                const reason = (f.elements.namedItem("fail-reason") as HTMLTextAreaElement).value.trim();
                return api("POST", `/api/deliveries/${d.id}/outcome`, { outcome: "failed", reason, revision: d.revision });
              })}
            >
              <div className="field">
                <label htmlFor={`fail-${d.id}`}>What happened</label>
                <textarea className="input" id={`fail-${d.id}`} name="fail-reason" required maxLength={500} rows={2} />
              </div>
              <div>
                <button className="btn" type="submit" disabled={outcome.busy}>
                  Mark failed
                </button>
              </div>
            </form>
          </details>
        </div>
      ) : null}
      <FormError error={outcome.error} />
      {requeue && d.agreementId ? (
        <form
          aria-label="Queue another executed copy"
          onSubmit={again.run(
            () => api("POST", `/api/agreements/${d.agreementId}/executed-copies`, { idempotencyKey: againKey, projectContactId: d.projectContactId, channel: "in_person" }),
            renewAgain,
          )}
        >
          <button className="btn" type="submit" disabled={again.busy} data-testid="requeue-copy">
            Queue another copy to hand over in person
          </button>
        </form>
      ) : null}
      <FormError error={again.error} />
      {d.link?.linkId && !d.link.revoked ? (
        <details className="fold">
          <summary>
            <span className="btn-like">Revoke the link</span>
          </summary>
          <form
            className="form inset"
            aria-label="Revoke the link"
            onSubmit={revoke.run((f) => {
              const reason = (f.elements.namedItem("revoke-reason") as HTMLTextAreaElement).value.trim();
              return api("POST", `/api/links/${d.link!.linkId}/revoke`, { reason });
            })}
          >
            <div className="field">
              <label htmlFor={`revoke-${d.id}`}>Why</label>
              <textarea className="input" id={`revoke-${d.id}`} name="revoke-reason" required maxLength={500} rows={2} />
              <span className="hint">The customer's link stops working at once and shows that it was withdrawn.</span>
            </div>
            <FormError error={revoke.error} />
            <div>
              <button className="btn" type="submit" disabled={revoke.busy} data-testid="revoke-link">
                Revoke the link
              </button>
            </div>
          </form>
        </details>
      ) : null}
    </div>
  );
}
