import { type FormEvent, useState } from "react";

import { api, noAnswer, offline } from "../../lib/api";
import { FormError, useFormKey, useSubmit } from "../measurements/bits";
import { when } from "../measurements/view";
import { type ApproveNote, approvalNoteText, personText, shortHash, type VersionDetailData, validText } from "./view";

/**
 * What Owner/Admin does with a version (Dec. 15): approve it, return it to the estimator, void it, and record the
 * customer's acceptance. The API refuses everyone else; the screen shows these only to Owner/Admin. Approval has
 * no acknowledgment control (FX06): a version that cannot be approved says why, and the button stays disabled.
 * Acceptance is recorded with manual evidence bound to the approved PDF's SHA-256; sending is never acceptance.
 */

interface Props {
  detail: VersionDetailData;
  canApprove: boolean;
  canAccept: boolean;
  onDone: () => void;
  /** Reloads with this version still shown, so the refusal below stays on screen (review F10). */
  onConflict: () => void;
}

export function VersionActions({ detail, canApprove, canAccept, onDone, onConflict }: Props) {
  const v = detail.version;
  const [approvedNote, setApprovedNote] = useState<{ number: number; note: ApproveNote | null } | null>(null);
  // A 409 is shown here, not in the form that was refused: the reload can change the version's state, and with it
  // which forms show (review F10).
  const [refused, setRefused] = useState<string | null>(null);
  const conflict = (message: string) => {
    setRefused(message);
    onConflict();
  };
  const done = () => {
    setRefused(null);
    onDone();
  };
  const current = v.state === "draft" && !v.superseded;
  return (
    <section className="panel stack" aria-labelledby="actions-h" id="approval" data-testid="version-actions">
      <header>
        <div>
          <h2 id="actions-h">Owner/Admin</h2>
          <p>Every version is approved by Owner/Admin before it goes to the customer.</p>
        </div>
      </header>
      {refused ? (
        <p className="error" role="alert" data-testid="action-refused">
          {refused}
        </p>
      ) : null}
      {approvedNote && approvedNote.number === v.number ? (
        <p className="ok-note" role="status" data-testid="approved-note">
          Version {v.number} approved. The customer PDF is stored and its SHA-256 is bound to this version.
          {approvedNote.note ? ` ${approvalNoteText(approvedNote.note)}` : null}
        </p>
      ) : null}
      {v.state === "accepted" ? (
        <div className="notice accepted-banner" data-testid="accepted-banner">
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" />
          </svg>
          <div>
            <b>Accepted versions never change; changes come as change orders.</b>
            {v.accepted ? <p>Recorded by {personText(v.accepted, when)}, bound to PDF {shortHash(v.documentSha256 ?? "")}.</p> : null}
          </div>
        </div>
      ) : null}
      {v.state === "draft" && v.superseded ? (
        <p className="notice" data-testid="superseded-note">
          Version {v.number} has a newer version, so it is never approved; approve the latest one.
        </p>
      ) : null}
      {current && canApprove ? <Approve detail={detail} onDone={done} onConflict={conflict} onApproved={(note) => setApprovedNote({ number: v.number, note })} /> : null}
      {(v.state === "approved" || v.state === "issued") && canAccept ? <RecordAcceptance detail={detail} onDone={done} onConflict={conflict} /> : null}
      {(v.state === "approved" || v.state === "issued") && canAccept ? <Decline detail={detail} onDone={done} onConflict={conflict} /> : null}
      {current && canApprove ? <Close detail={detail} to="returned" onDone={done} onConflict={conflict} /> : null}
      {(v.state === "draft" || v.state === "approved" || v.state === "issued") && canApprove ? <Close detail={detail} to="voided" onDone={done} onConflict={conflict} /> : null}
    </section>
  );
}

/** Runs `submit` only when nothing blocks; a blocked button says why beside it instead. */
const unlessBlocked = (blocked: readonly string[], submit: (e: FormEvent<HTMLFormElement>) => void) => (e: FormEvent<HTMLFormElement>) => {
  if (blocked.length > 0) e.preventDefault();
  else submit(e);
};

interface ActionProps {
  detail: VersionDetailData;
  onDone: () => void;
  onConflict: (message: string) => void;
}

function Approve({ detail, onDone, onConflict, onApproved }: ActionProps & { onApproved: (note: ApproveNote | null) => void }) {
  const v = detail.version;
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const blocked = [
    ...(detail.approvable.ok ? [] : [`Cannot approve: ${detail.approvable.reasons.join("; ")}.`]),
    ...detail.customerPreview.advice,
  ];
  let note: ApproveNote | null = null;
  const submit = run(async () => {
    let r: { note?: ApproveNote };
    try {
      r = await api<{ note?: ApproveNote }>("POST", `/api/quote-versions/${v.id}/approve`, { revision: v.revision, snapshotSha256: detail.hashes.snapshotSha256 });
    } catch (e) {
      // Offline, the request never left: say so, not the browser's "Failed to fetch" (review F29).
      if (noAnswer(e)) {
        throw new Error(offline() ? "Approval needs a connection; nothing was approved." : `No answer from the server, so version ${v.number} may already be approved. Reload to see.`);
      }
      throw e;
    }
    note = r.note ?? null;
  }, () => onApproved(note));
  return (
    <form className="stack tight" aria-label={`Approve version ${v.number}`} onSubmit={unlessBlocked(blocked, submit)}>
      <div>
        <button className="btn primary" type="submit" disabled={busy} aria-disabled={blocked.length > 0 ? "true" : undefined} aria-describedby="approve-why">
          Approve version {v.number}
        </button>
      </div>
      <div id="approve-why" className="stack tight">
        {blocked.length > 0 ? (
          <ul className="plain-list" data-testid="approve-blocked">
            {blocked.map((b) => (
              <li className="why" key={b}>
                {b}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="hint">Approval renders the customer PDF once, stores it and binds its SHA-256. Approval needs a connection.</p>
      </div>
      <FormError error={error} />
    </form>
  );
}

function Close({ detail, to, onDone, onConflict }: ActionProps & { to: "returned" | "voided" }) {
  const v = detail.version;
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const verb = to === "returned" ? "Return" : "Void";
  const id = `${to}-reason`;
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">{to === "returned" ? "Return to the estimator" : `Void version ${v.number}`}</span>
      </summary>
      <form
        className="form inset"
        aria-label={to === "returned" ? `Return version ${v.number} to the estimator` : `Void version ${v.number}`}
        onSubmit={run((f) => {
          const reason = (f.elements.namedItem("reason") as HTMLTextAreaElement).value.trim();
          return api("POST", `/api/quote-versions/${v.id}/${to === "returned" ? "return" : "void"}`, { revision: v.revision, reason });
        })}
      >
        <div className="field">
          <label htmlFor={id}>Why</label>
          <textarea className="input" id={id} name="reason" required maxLength={500} rows={2} />
          <span className="hint">
            {to === "returned" ? "The estimator sees this reason and prepares a new version." : "A voided version stays in the record and never changes again."}
          </span>
        </div>
        <FormError error={error} />
        <div>
          <button className="btn" type="submit" disabled={busy}>
            {verb} version {v.number}
          </button>
        </div>
      </form>
    </details>
  );
}

/** The customer's no (T13): recorded with a reason, from approved or issued. A live agreement for it is voided with it. */
function Decline({ detail, onDone, onConflict }: ActionProps) {
  const v = detail.version;
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">Record that the customer declined</span>
      </summary>
      <form
        className="form inset"
        aria-label={`Record that the customer declined version ${v.number}`}
        onSubmit={run((f) => {
          const reason = (f.elements.namedItem("decline-reason") as HTMLTextAreaElement).value.trim();
          return api("POST", `/api/quote-versions/${v.id}/decline`, { revision: v.revision, reason });
        })}
      >
        <div className="field">
          <label htmlFor="decline-reason">What the customer said</label>
          <textarea className="input" id="decline-reason" name="decline-reason" required maxLength={450} rows={2} />
          <span className="hint">A declined version is final. Its agreement, if one is prepared and not executed, is voided with it.</span>
        </div>
        <FormError error={error} />
        <div>
          <button className="btn" type="submit" disabled={busy}>
            Record the decline
          </button>
        </div>
      </form>
    </details>
  );
}

const METHODS = [
  ["signed_paper", "Signed paper copy"],
  ["signed_pdf_returned", "Signed PDF returned"],
  ["other", "Other evidence"],
] as const;

function RecordAcceptance({ detail, onDone, onConflict }: ActionProps) {
  const v = detail.version;
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const blocked = [
    ...(v.superseded ? [`Version ${v.number} has a newer version; it cannot be accepted.`] : []),
    ...(!v.validUntil.known && v.validUntil.reason === "unset (CLK-10)" ? ["Price-hold days are unset (CLK-10), so no version can be accepted yet."] : []),
    ...(v.expired.known && v.expired.value ? [`The price was valid until ${validText(v.validUntil)}; this version has expired.`] : []),
  ];
  const submit = run((f) => {
    const value = (name: string) => (f.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value.trim();
    const on = value("accepted-on");
    return api("POST", `/api/quote-versions/${v.id}/accept`, {
      revision: v.revision,
      documentSha256: v.documentSha256,
      idempotencyKey: key,
      method: value("method"),
      note: value("note"),
      ...(on ? { customerAcceptedOn: on } : {}),
    });
  }, renew);
  return (
    <form className="form accept-form" aria-label={`Record acceptance of version ${v.number}`} onSubmit={unlessBlocked(blocked, submit)} data-testid="accept-form">
      <h3 className="sub-head">Record acceptance</h3>
      <p className="notice warn">Sending is never acceptance. Record it only with the customer's signed copy or other evidence in hand.</p>
      {blocked.length > 0 ? (
        <ul className="plain-list" id="accept-why" data-testid="accept-blocked">
          {blocked.map((b) => (
            <li className="why" key={b}>
              {b}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="field">
        <span className="label">The document the customer accepted</span>
        <code className="hash full" data-testid="bound-hash">
          PDF SHA-256 {v.documentSha256}
        </code>
      </div>
      <div className="field">
        <label htmlFor="accept-method">Evidence</label>
        <select className="input" id="accept-method" name="method" defaultValue="signed_paper">
          {METHODS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="accept-note">Note</label>
        <textarea className="input" id="accept-note" name="note" required maxLength={500} rows={2} placeholder="Where the signed copy is, and who handed it over" />
      </div>
      <div className="field">
        <label htmlFor="accept-on">Day the customer accepted (optional)</label>
        <input className="input" id="accept-on" name="accepted-on" type="date" />
      </div>
      <FormError error={error} />
      <div>
        <button className="btn primary" type="submit" disabled={busy} aria-disabled={blocked.length > 0 ? "true" : undefined} aria-describedby={blocked.length > 0 ? "accept-why" : undefined}>
          Record acceptance
        </button>
      </div>
    </form>
  );
}
