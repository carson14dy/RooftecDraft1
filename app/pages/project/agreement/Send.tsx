// The Send form of the Agreement page's delivery log (A33d1): who the agreement (or a reminder to sign) goes to and how, as the old screen's Send form did. The design's own "Send…" sheet is a
// shell sheet this page does not draw, so the form is drawn here as a panel under the page, on A34d's pattern (app/pages/project/payments/Payments.tsx). It queues one row per recipient at $0:
// nothing leaves the app; the log hands each one to Carson's own phone or mailbox later, after the pre-send check runs again. The request is `planSend` (./save.ts); the key stays until a value changes.
import { useRef, useState } from "react";

import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import { type ShownWarning, type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import { newKey } from "../../../lib/api";
import type { AgreementPage } from "./data";
import { isElectronic, planSend, runSheet, type SendChannelChoice, type SendForm } from "./save";
import { t, tp } from "./words";

const CHOICES: Array<[SendChannelChoice, string]> = [
  ["none", t("Not this contact")], ["sms_carson_phone", t("SMS from Carson's phone")], ["email_carson_mailbox", t("Email from Carson's mailbox")], ["in_person", t("Paper, in person")],
];

export function SendPanel({ page, today, online, handoverOnly = false, notice = false, onClose, onDone }: { page: AgreementPage; today: string; online: boolean; handoverOnly?: boolean; notice?: boolean; onClose: () => void; onDone: (notice: string) => void }) {
  const a = page.agreement;
  const signers = a ? page.contacts.filter((c) => a.signers.some((s) => s.projectContactId === c.projectContactId)) : [];
  const [form, setForm] = useState<SendForm>(() => ({
    purpose: notice ? "cancellation_notice" : "agreement",
    // The first signer starts on their phone when they have one, on paper otherwise; the others start unticked (the old form's start).
    channels: Object.fromEntries(signers.map((c, i) => [c.projectContactId, i === 0 ? (c.points.some((p) => p.kind === "phone") ? "sms_carson_phone" : "in_person") : "none"] as const)),
    points: {}, mode: "manual", day: "",
  }));
  const [err, setErr] = useState<{ msg: string; day: string }>({ msg: "", day: "" });
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey());
  // Gates 2 (docs/spec/acknowledge.md): a rule that warns (a newer version, another version accepted) shows its warning with Acknowledge, then the same request goes again.
  const [warnings, setWarnings] = useState<WarningView[]>([]);
  const [ack, setAck] = useState<string[]>([]);
  const change = (patch: Partial<SendForm>) => {
    key.current = newKey();
    setWarnings([]);
    setAck([]);
    setErr({ msg: "", day: "" });
    setForm((f) => ({ ...f, ...patch }));
  };
  if (!a) return null;
  const electronic = isElectronic(form);
  const submit = (acknowledged: readonly string[] = ack) => {
    if (busy) return;
    const plan = planSend({ form, page, today, key: key.current });
    if (!plan.ok) return setErr({ msg: plan.msg, day: plan.err.day ?? "" });
    setBusy(true);
    const sent = acknowledged.length && plan.request ? { ...plan, request: { ...plan.request, body: withAcknowledged(plan.request.body, acknowledged) } } : plan;
    void runSheet((...x) => fetch(...x), sent).then((o) => {
      setBusy(false);
      if (o.done) {
        key.current = newKey();
        return onDone(o.notice);
      }
      if (o.warnings) return setWarnings(o.warnings);
      setErr({ msg: o.msg ?? "", day: "" });
    });
  };
  const acknowledge = (fingerprint: string) => {
    const next = [...new Set([...ack, fingerprint])];
    setAck(next);
    if (warnings.every((w) => w.acknowledged || next.includes(w.fingerprint))) submit(next);
  };
  const shown: ShownWarning[] = warnings.map((w) => (ack.includes(w.fingerprint) && !w.acknowledged ? { ...w, acknowledged: { by: "", at: "", pending: true as const } } : w));
  return (
    <form className="kit-panel" data-testid="send-form" aria-label={notice ? t("Send the notice of cancellation") : t("Send the agreement")} onSubmit={(e) => (e.preventDefault(), submit())}>
      <p className="kit-p">{t("At $0: an SMS or email is handed to Carson’s own phone or mailbox, paper goes in person. Nothing is sent by the app.")}</p>
      {notice ? (
        <p className="kit-p" role="note">
          {t("The stored notice of cancellation goes on its own, as it was stored. It changes no date and no deadline.")}
        </p>
      ) : handoverOnly ? (
        <p className="kit-p" role="note">
          {t("The Owner or an Admin hands it over. Nothing goes to the customer until they do.")}
        </p>
      ) : (
        <>
          <label className="kit-p" htmlFor="pg-send-what">
            {t("What")}
          </label>
          <select id="pg-send-what" className="kit-input" value={form.purpose} onChange={(e) => change({ purpose: e.target.value as SendForm["purpose"] })}>
            <option value="agreement">{t("The agreement and notice, for signing")}</option>
            <option value="reminder">{t("A reminder to sign (reviewed first)")}</option>
          </select>
        </>
      )}
      {signers.length === 0 ? <p className="kit-p">{t("No owner or signer contact on this project.")}</p> : null}
      {signers.map((c) => {
        const ch = form.channels[c.projectContactId] ?? "none";
        const kind = ch === "sms_carson_phone" ? "phone" : "email";
        const points = c.points.filter((p) => p.kind === kind);
        return (
          <div key={c.projectContactId} role="group" aria-label={c.name}>
            <label className="kit-p" htmlFor={`pg-send-ch-${c.projectContactId}`}>
              {c.name}
            </label>
            <select id={`pg-send-ch-${c.projectContactId}`} className="kit-input" value={ch} onChange={(e) => change({ channels: { ...form.channels, [c.projectContactId]: e.target.value as SendChannelChoice } })}>
              {CHOICES.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
            {ch === "sms_carson_phone" || ch === "email_carson_mailbox" ? (
              <>
                <select aria-label={kind === "phone" ? t("Phone") : t("Email")} className="kit-input" value={form.points[c.projectContactId] ?? points[0]?.id ?? ""} onChange={(e) => change({ points: { ...form.points, [c.projectContactId]: e.target.value } })}>
                  {points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.masked}
                      {p.consent ? "" : ` ${t("(no consent for this channel)")}`}
                    </option>
                  ))}
                </select>
                {c.eRecords[ch === "sms_carson_phone" ? "sms" : "email"] ? null : (
                  <p className="kit-p" role="note">
                    {tp("No e-records consent on file for {1} (N18-7): the handoff will be suppressed.", ch === "sms_carson_phone" ? t("SMS") : t("email"))}
                  </p>
                )}
              </>
            ) : null}
          </div>
        );
      })}
      {notice ? null : (
      <fieldset className="kit-fs">
        <legend>{t("Mode")}</legend>
        <label className="kit-p">
          <input type="radio" name="pg-send-mode" checked={form.mode === "manual"} onChange={() => change({ mode: "manual" })} /> {t("Real: handed to Carson’s phone or mailbox, or given in person. Carson confirms it sent.")}
        </label>
        <label className="kit-p">
          <input type="radio" name="pg-send-mode" checked={form.mode === "simulated"} onChange={() => change({ mode: "simulated" })} /> {t("Simulated: for practice, labelled, never sent to a customer, never counts.")}
        </label>
      </fieldset>
      )}
      {electronic ? (
        <>
          <label className="kit-p" htmlFor="pg-send-day">
            {t("The link works until the end of")}
          </label>
          <input id="pg-send-day" className="kit-input" type="text" autoComplete="off" value={form.day} placeholder={t("Dec 20")} aria-invalid={err.day ? "true" : "false"} onChange={(e) => change({ day: e.target.value })} />
          <p className="kit-p">
            {notice ? t("Enter the last day the link works.") : a.version.validUntil.known ? tp("At the latest the price's valid-until day, {1}.", a.version.validUntil.value) : t("Price-hold days are unset (CLK-10), so the link has no valid-until day: enter the last day it works.")}
          </p>
          {err.day ? (
            <p className="kit-p" role="alert">
              {err.day}
            </p>
          ) : null}
        </>
      ) : null}
      <AcknowledgeWarnings warnings={shown} onAcknowledge={acknowledge} busy={busy} />
      {err.msg && !err.day ? (
        <p className="kit-p" role="alert">
          {err.msg}
        </p>
      ) : null}
      <button type="submit" className="kit-act sv-f" disabled={busy || !online}>
        {busy ? t("Queuing…") : t("Queue for sending")}
      </button>
      <button type="button" className="kit-act sv-f" onClick={onClose}>
        {t("Cancel")}
      </button>
    </form>
  );
}
