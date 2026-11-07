import { useState } from "react";

import { api } from "../../lib/api";
import type { MaybeView } from "../measurements/view";
import { FormError, useFormKey, useSubmit } from "../measurements/bits";
import { validText } from "../quote/view";
import type { ContactView } from "./view";

/**
 * Queue a delivery at $0 (S4, CG5, N18-1, N18-7): one row per recipient, for Carson's own phone or mailbox, or paper in
 * person. Nothing leaves the app: an SMS or email is handed to Carson's phone or mailbox later, from the log, after the
 * pre-send check runs again. The files are the stored documents, never the request's. A link works until the earlier
 * of the price's valid-until day and the day entered here; while valid-until is unset (CLK-10) a day must be entered.
 * A simulated delivery is labelled, carries no link and satisfies no gate. A reminder starts as a draft for review.
 */

type Channel = "none" | "sms_carson_phone" | "email_carson_mailbox" | "in_person";

interface Props {
  purposes: readonly ("quote" | "agreement" | "reminder")[];
  versionId: string;
  agreementId: string | null;
  contacts: ContactView[];
  validUntil: MaybeView<string>;
  today: string;
  onDone: () => void;
  onConflict?: (message: string) => void;
}

const PURPOSE = { quote: "The quote", agreement: "The agreement and notice, for signing", reminder: "A reminder to sign (reviewed first)" } as const;

export function SendForm({ purposes, versionId, agreementId, contacts, validUntil, today, onDone, onConflict }: Props) {
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone, onConflict, onConflict ? { conflictShownByCaller: true } : {});
  const [channels, setChannels] = useState<Record<string, Channel>>(() =>
    Object.fromEntries(contacts.map((c, i) => [c.projectContactId, i === 0 ? (c.points.some((p) => p.kind === "phone") ? "sms_carson_phone" : "in_person") : "none"])),
  );
  const [mode, setMode] = useState<"manual" | "simulated">("manual");
  const electronic = Object.values(channels).some((c) => c === "sms_carson_phone" || c === "email_carson_mailbox");
  const needsDay = electronic && mode === "manual" && !validUntil.known;
  const idOf = (s: string) => `send-${versionId.slice(0, 8)}-${s}`;
  return (
    <form
      className="form"
      aria-label={purposes.includes("quote") ? "Send the quote" : "Send the agreement"}
      data-testid="send-form"
      onSubmit={run((f) => {
        const value = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | null)?.value.trim() ?? "";
        const recipients = contacts
          .filter((c) => (channels[c.projectContactId] ?? "none") !== "none")
          .map((c) => {
            const channel = channels[c.projectContactId] as Exclude<Channel, "none">;
            const point = channel === "in_person" ? null : value(idOf(`point-${c.projectContactId}`));
            if (channel !== "in_person" && !point) throw new Error(`${c.name} has no ${channel === "sms_carson_phone" ? "phone" : "email"} on file.`);
            return { projectContactId: c.projectContactId, channel, ...(point ? { contactPointId: point } : {}) };
          });
        if (recipients.length === 0) throw new Error("Choose who it goes to.");
        const day = value(idOf("expiry"));
        const purpose = purposes.length === 1 ? purposes[0]! : value(idOf("purpose"));
        return api("POST", "/api/deliveries", {
          idempotencyKey: key,
          purpose,
          versionId,
          ...(purpose === "quote" ? {} : { agreementId }),
          recipients,
          mode,
          ...(day ? { linkExpiresOn: day } : {}),
        });
      }, renew)}
    >
      {purposes.length > 1 ? (
        <div className="field">
          <label htmlFor={idOf("purpose")}>What</label>
          <select className="input" id={idOf("purpose")} name={idOf("purpose")} defaultValue={purposes[0]}>
            {purposes.map((p) => (
              <option key={p} value={p}>
                {PURPOSE[p]}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <fieldset className="copy-set">
        <legend className="label">To whom, and how</legend>
        {contacts.length === 0 ? <p className="muted">No owner or signer contact on this project.</p> : null}
        {contacts.map((c) => {
          const ch = channels[c.projectContactId] ?? "none";
          const points = c.points.filter((p) => (ch === "sms_carson_phone" ? p.kind === "phone" : p.kind === "email"));
          const consentKey = ch === "sms_carson_phone" ? "sms" : "email";
          return (
            <div className="row2" key={c.projectContactId}>
              <div className="field">
                <label htmlFor={idOf(`ch-${c.projectContactId}`)}>{c.name}</label>
                <select
                  className="input"
                  id={idOf(`ch-${c.projectContactId}`)}
                  value={ch}
                  onChange={(e) => setChannels({ ...channels, [c.projectContactId]: e.target.value as Channel })}
                >
                  <option value="none">Not this contact</option>
                  <option value="sms_carson_phone">SMS from Carson's phone</option>
                  <option value="email_carson_mailbox">Email from Carson's mailbox</option>
                  <option value="in_person">Paper, in person</option>
                </select>
              </div>
              {ch === "sms_carson_phone" || ch === "email_carson_mailbox" ? (
                <div className="field">
                  <label htmlFor={idOf(`point-${c.projectContactId}`)}>{ch === "sms_carson_phone" ? "Phone" : "Email"}</label>
                  <select className="input" id={idOf(`point-${c.projectContactId}`)} name={idOf(`point-${c.projectContactId}`)}>
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.masked}
                        {p.consent ? "" : " (no consent for this channel)"}
                      </option>
                    ))}
                  </select>
                  {c.eRecords[consentKey] ? null : <span className="why">No e-records consent on file for {consentKey === "sms" ? "SMS" : "email"} (N18-7): the handoff will be suppressed.</span>}
                </div>
              ) : null}
            </div>
          );
        })}
      </fieldset>
      <fieldset className="modes">
        <legend className="label">Mode</legend>
        <label className="choice">
          <input type="radio" name={idOf("mode")} value="manual" checked={mode === "manual"} onChange={() => setMode("manual")} />
          <span>
            <b>Real</b>
            <small>Handed to Carson's phone or mailbox, or given in person. Carson confirms it sent.</small>
          </span>
        </label>
        <label className="choice">
          <input type="radio" name={idOf("mode")} value="simulated" checked={mode === "simulated"} onChange={() => setMode("simulated")} />
          <span>
            <b>Simulated</b>
            <small>For practice: labelled, never sent to a customer, never counts.</small>
          </span>
        </label>
      </fieldset>
      {electronic && mode === "manual" ? (
        <div className="field">
          <label htmlFor={idOf("expiry")}>The link works until the end of{needsDay ? "" : " (optional)"}</label>
          <input className="input" id={idOf("expiry")} name={idOf("expiry")} type="date" min={today} max={validUntil.known ? validUntil.value : undefined} required={needsDay} />
          <span className="hint">
            {validUntil.known
              ? `At the latest the price's valid-until day, ${validText(validUntil)}.`
              : "Price-hold days are unset (CLK-10), so the link has no valid-until day: enter the last day it works. There is no default lifetime."}
          </span>
        </div>
      ) : null}
      <FormError error={error} />
      <div>
        <button className="btn primary" type="submit" disabled={busy}>
          Queue for sending
        </button>
      </div>
      <p className="hint">Nothing is sent by the app. Queued messages are handed to Carson's phone or mailbox from the log below, after the check runs again.</p>
    </form>
  );
}
