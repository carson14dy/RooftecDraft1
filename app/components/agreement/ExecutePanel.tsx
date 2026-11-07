import { useState } from "react";

import { api } from "../../lib/api";
import { FormError, useFormKey, useSubmit } from "../measurements/bits";
import { type AgreementPageData, type AgreementView, EXECUTE_TEXT, PENDING, zonedToIso } from "./view";

/**
 * The oral notice and execution (S24, CLK-3, CLK-4, invariants 2, 9 and 10). The oral notice of the right to cancel is
 * recorded once: who gave it and when; its script is not written yet (pending counsel). Execution is Owner/Admin's
 * countersignature: one transaction that accepts the version, stores the execution record, starts the SD, FTC and hold
 * clocks from the database's time, and queues the executed copy for every signer. Execute stays disabled with the
 * server's reasons (a simulated signature never executes; with price-hold days unset, CLK-10, nothing executes yet).
 */

interface Props {
  agreement: AgreementView;
  page: AgreementPageData;
  canManage: boolean;
  meId: string;
  onDone: () => void;
  onConflict: (message: string) => void;
}

export function ExecutePanel({ agreement: a, page, canManage, meId, onDone, onConflict }: Props) {
  return (
    <section className="panel stack" aria-labelledby="execute-h" data-testid="execute-panel">
      <header>
        <div>
          <h2 id="execute-h">Oral notice and execution</h2>
          <p>Execution is Owner/Admin's countersignature. The cancellation windows start at that moment.</p>
        </div>
      </header>
      <OralNotice agreement={a} page={page} canManage={canManage} meId={meId} onDone={onDone} onConflict={onConflict} />
      {a.state === "approved" ? <Execute agreement={a} page={page} canManage={canManage} onDone={onDone} onConflict={onConflict} /> : null}
      {a.executed ? (
        <p className="ok-note" data-testid="executed-note">
          Executed {a.executed.at ?? ""} by {a.executed.name ?? "a former member"}. The execution record is stored with the contract and notice.
        </p>
      ) : null}
    </section>
  );
}

function OralNotice({ agreement: a, page, canManage, meId, onDone, onConflict }: Props) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  if (a.oralNotice) {
    return (
      <p className="notice" data-testid="oral-notice">
        <span>
          <b>Oral notice of the right to cancel</b> given by {a.oralNotice.name ?? "a former member"}, {a.oralNotice.at ?? "time not recorded"}. Script - {PENDING}.
        </span>
      </p>
    );
  }
  return (
    <div className="stack tight" data-testid="oral-notice">
      <p className="why">
        No oral notice recorded. Record it before you execute: the hold is never released without an oral notice recorded before execution (S24).
      </p>
      {canManage && (a.state === "approved" || a.state === "executed") ? (
        <form
          className="form inset"
          aria-label="Record the oral notice"
          onSubmit={run((f) => {
            const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement).value;
            return api("POST", `/api/agreements/${a.id}/oral-notice`, { givenAt: zonedToIso(v("oral-at"), a.timeZone), givenBy: v("oral-by"), revision: a.revision });
          })}
        >
          <p className="hint">The oral notice script is not written yet - {PENDING}. Tell the customer of the right to cancel, then record who and when.</p>
          <div className="row2">
            <div className="field">
              <label htmlFor="oral-by">Given by</label>
              <select className="input" id="oral-by" name="oral-by" defaultValue={meId}>
                {page.members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="oral-at">Given at (Central time)</label>
              <input className="input" id="oral-at" name="oral-at" type="datetime-local" step="1" required />
            </div>
          </div>
          <FormError error={error} />
          <div>
            <button className="btn" type="submit" disabled={busy}>
              Record the oral notice
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

type Channel = "in_person" | "sms_carson_phone" | "email_carson_mailbox";

function Execute({ agreement: a, page, canManage, onDone, onConflict }: Omit<Props, "meId">) {
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [channels, setChannels] = useState<Record<string, Channel>>(() => Object.fromEntries(a.signers.map((s) => [s.projectContactId, "in_person" as Channel])));
  const reasons = a.executeCheck.ok ? [] : a.executeCheck.codes.map((c) => EXECUTE_TEXT[c]);
  const blocked = [...reasons, ...(canManage ? [] : ["Owner/Admin countersigns and executes."])];
  const electronic = Object.values(channels).some((c) => c !== "in_person");
  const contactOf = (pcid: string) => page.contacts.find((c) => c.projectContactId === pcid);
  return (
    <form
      className="form execute-form"
      aria-label="Countersign and execute"
      onSubmit={(e) => {
        if (blocked.length > 0) {
          e.preventDefault();
          return;
        }
        void run((f) => {
          const executedCopyTo = a.signers.map((s) => {
            const channel = channels[s.projectContactId] ?? "in_person";
            const point = channel === "in_person" ? null : (f.elements.namedItem(`copy-point-${s.projectContactId}`) as HTMLSelectElement | null)?.value || null;
            if (channel !== "in_person" && !point) throw new Error(`Choose ${s.name}'s ${channel === "sms_carson_phone" ? "phone" : "email"} for the executed copy.`);
            return { projectContactId: s.projectContactId, channel, ...(point ? { contactPointId: point } : {}) };
          });
          const expiry = electronic ? (f.elements.namedItem("copy-expiry") as HTMLInputElement).value : "";
          return api("POST", `/api/agreements/${a.id}/execute`, { idempotencyKey: key, revision: a.revision, executedCopyTo, ...(expiry ? { linkExpiresOn: expiry } : {}) });
        }, renew)(e);
      }}
    >
      <h3 className="sub-head">Countersign and execute</h3>
      {blocked.length > 0 ? (
        <ul className="plain-list" id="execute-why" data-testid="execute-blocked">
          {blocked.map((b) => (
            <li className="why" key={b}>
              {b}
            </li>
          ))}
        </ul>
      ) : null}
      {canManage ? (
        <fieldset className="copy-set">
          <legend className="label">The executed copy goes to every signer</legend>
          {a.signers.map((s) => {
            const ch = channels[s.projectContactId] ?? "in_person";
            const points = (contactOf(s.projectContactId)?.points ?? []).filter((p) => (ch === "sms_carson_phone" ? p.kind === "phone" : p.kind === "email"));
            return (
              <div className="row2" key={s.projectContactId}>
                <div className="field">
                  <label htmlFor={`copy-ch-${s.projectContactId}`}>{s.name}: how</label>
                  <select
                    className="input"
                    id={`copy-ch-${s.projectContactId}`}
                    value={ch}
                    onChange={(e) => setChannels({ ...channels, [s.projectContactId]: e.target.value as Channel })}
                  >
                    <option value="in_person">In person (paper)</option>
                    <option value="sms_carson_phone">SMS from Carson's phone</option>
                    <option value="email_carson_mailbox">Email from Carson's mailbox</option>
                  </select>
                </div>
                {ch !== "in_person" ? (
                  <div className="field">
                    <label htmlFor={`copy-point-${s.projectContactId}`}>{ch === "sms_carson_phone" ? "Phone" : "Email"}</label>
                    <select className="input" id={`copy-point-${s.projectContactId}`} name={`copy-point-${s.projectContactId}`}>
                      {points.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.masked}
                          {p.consent ? "" : " (no consent for this channel)"}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
              </div>
            );
          })}
          {electronic ? (
            <div className="field">
              <label htmlFor="copy-expiry">The copy's link works until the end of</label>
              <input className="input" id="copy-expiry" name="copy-expiry" type="date" min={page.today} required />
              <span className="hint">There is no default link lifetime: enter the last day the link works.</span>
            </div>
          ) : null}
        </fieldset>
      ) : null}
      <FormError error={error} />
      <div>
        <button
          className="btn primary"
          type="submit"
          disabled={busy}
          aria-disabled={blocked.length > 0 ? "true" : undefined}
          aria-describedby={blocked.length > 0 ? "execute-why" : undefined}
          data-testid="execute"
        >
          Countersign and execute
        </button>
      </div>
    </form>
  );
}
