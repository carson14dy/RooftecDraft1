import { PHOTO_MAX_BYTES } from "@rooftec/domain";
import { useState } from "react";

import { api, ApiError } from "../../lib/api";
import { FormError, useFormKey, useSubmit } from "../measurements/bits";
import { shortHash } from "../quote/view";
import { type AgreementView, type ContactView, METHOD_TEXT, PENDING, RELATIONSHIP_TEXT, zonedToIso } from "./view";

/**
 * Who signs, and what is on record for each (S24, CG4, invariant 10): delivered (an agreement delivery confirmed sent),
 * signed (a returned signed paper recorded by Owner/Admin as manual evidence bound to the contract and notice hashes),
 * and the notice acknowledged. A signature from the simulated signing page is shown, labelled "Simulated", and never
 * counts. Owner/Admin records the signed return (uploaded first, its SHA-256 checked on both sides), the acknowledgment
 * once, and each contact's e-records consent per channel (N18-7; wording pending counsel). Stated times are Central time.
 */

const MAX_BYTES = PHOTO_MAX_BYTES; // PHO-3, the server's cap on a returned file

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Uploads one returned file (the signed paper as a PDF, JPEG or PNG) and answers its id; a re-upload answers the same id. */
export async function uploadReturn(agreementId: string, file: File, purpose: "signature" | "acknowledgment" | "cancellation"): Promise<string> {
  if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) throw new Error("Choose a PDF, JPEG or PNG of the signed paper.");
  if (file.size > MAX_BYTES) throw new Error(`The file is larger than ${MAX_BYTES / 1_000_000} MB (PHO-3).`);
  const bytes = await file.arrayBuffer();
  const res = await fetch(`/api/agreements/${agreementId}/returns?purpose=${purpose}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": file.type, "x-rooftec-sha256": await sha256Hex(bytes), accept: "application/json" },
    body: bytes,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "error", data?.message ?? `The upload failed (${res.status}).`);
  return data.file.id as string;
}

function ModePill({ counts }: { counts: boolean }) {
  return counts ? (
    <span className="pill pos" data-testid="mode-manual">
      ✓ Manual
    </span>
  ) : (
    <span className="pill warn" data-testid="mode-simulated">
      Simulated
    </span>
  );
}

interface Props {
  agreement: AgreementView;
  canManage: boolean;
  onDone: () => void;
  onConflict: (message: string) => void;
}

export function SignersPanel({ agreement: a, canManage, onDone, onConflict }: Props) {
  const open = a.state === "approved";
  return (
    <section className="panel stack" aria-labelledby="signers-h" data-testid="signers">
      <header>
        <div>
          <h2 id="signers-h">Signers</h2>
          <p>Only a returned signed paper, recorded by Owner/Admin, signs. A simulated signature never does.</p>
        </div>
      </header>
      <ul className="signer-list">
        {a.signers.map((s) => {
          const own = a.signatures.filter((g) => g.projectContactId === s.projectContactId);
          return (
            <li key={s.projectContactId} className="signer-item" data-testid="signer" data-signed={s.signed ? "yes" : "no"}>
              <div className="signer-top">
                <b>{s.name}</b>
                <span className="muted">{RELATIONSHIP_TEXT[s.relationship]}</span>
              </div>
              <ul className="status-lines">
                <li className={s.delivered ? "done" : "todo"}>{s.delivered ? "Delivered: an agreement message confirmed sent" : "Not delivered yet (a confirmed send comes before a signed return)"}</li>
                <li className={s.signed ? "done" : "todo"}>{s.signed ? "Signed: a returned signed paper is on record" : s.simulatedOnly ? "Not signed: only a simulated signature" : "Not signed yet"}</li>
                <li className={s.acknowledged ? "done" : "todo"}>{s.acknowledged ? "Received two copies of the notice: acknowledged" : "Notice acknowledgment not recorded (S24)"}</li>
                {s.executedCopy ? (
                  <li className={s.executedCopyDelivered ? "done" : s.executedCopy.status === "suppressed" || s.executedCopy.status === "failed" ? "todo" : ""} data-testid="executed-copy">
                    {s.executedCopyDelivered
                      ? "Executed copy delivered"
                      : s.executedCopy.status === "suppressed" || s.executedCopy.status === "failed"
                        ? `Executed copy not delivered (${s.executedCopy.status}${s.executedCopy.reason ? `: ${s.executedCopy.reason.replace(/_/g, " ")}` : ""}); queue another in the delivery log`
                        : `Executed copy ${s.executedCopy.status}`}
                  </li>
                ) : null}
              </ul>
              {own.length > 0 ? (
                <ul className="plain-list sig-list">
                  {own.map((g) => (
                    <li key={g.id} className="sig" data-testid="signature" data-mode={g.mode}>
                      <ModePill counts={g.counts} />
                      <span>
                        {METHOD_TEXT[g.method]}
                        {g.typedName ? `, typed name "${g.typedName}"` : ""}, {g.signedAt ?? "time not recorded"}
                        {g.acknowledgedAt ? `; notice acknowledged ${g.acknowledgedAt}` : ""}
                        {g.returnedFileSha256 ? (
                          <>
                            ; file <span className="hash">{shortHash(g.returnedFileSha256)}</span>
                          </>
                        ) : null}
                      </span>
                      {g.note ? (
                        <span className="why" data-testid="simulated-note">
                          {g.note}
                        </span>
                      ) : null}
                      {canManage && g.counts && !g.acknowledgedAt && (a.state === "approved" || a.state === "executed") ? (
                        <Acknowledge agreement={a} signatureId={g.id} name={s.name} onDone={onDone} onConflict={onConflict} />
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {canManage && open && !s.signed ? <RecordReturn agreement={a} signer={s} onDone={onDone} onConflict={onConflict} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RecordReturn({ agreement: a, signer, onDone, onConflict }: { agreement: AgreementView; signer: AgreementView["signers"][number]; onDone: () => void; onConflict: (m: string) => void }) {
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const id = `ret-${signer.projectContactId}`;
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">Record {signer.name}'s signed return</span>
      </summary>
      <form
        className="form inset"
        aria-label={`Record ${signer.name}'s signed return`}
        onSubmit={run(async (f) => {
          const file = (f.elements.namedItem("file") as HTMLInputElement).files?.[0];
          if (!file) throw new Error("Choose the file of the signed paper.");
          const signedLocal = (f.elements.namedItem("signed-at") as HTMLInputElement).value;
          const signedAt = zonedToIso(signedLocal, a.timeZone);
          const acked = (f.elements.namedItem("acked") as HTMLInputElement).checked;
          const fileId = await uploadReturn(a.id, file, "signature");
          await api("POST", `/api/agreements/${a.id}/signatures`, {
            idempotencyKey: key,
            projectContactId: signer.projectContactId,
            method: (f.elements.namedItem("method") as HTMLSelectElement).value,
            returnedFileId: fileId,
            signedAtStated: signedAt,
            noticeAcknowledgedAt: acked ? signedAt : null,
            contractSha256: a.hashes.contract,
            noticeSha256: a.hashes.notice,
          });
        }, renew)}
      >
        <div className="field">
          <label htmlFor={`${id}-file`}>The signed paper (PDF, JPEG or PNG)</label>
          <input className="input" id={`${id}-file`} name="file" type="file" accept="application/pdf,image/jpeg,image/png" required />
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor={`${id}-method`}>How it came back</label>
            <select className="input" id={`${id}-method`} name="method" defaultValue="pdf_returned">
              <option value="pdf_returned">Signed PDF returned</option>
              <option value="paper_in_person">Paper signed in person</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-at`}>Signed at (Central time)</label>
            <input className="input" id={`${id}-at`} name="signed-at" type="datetime-local" step="1" required />
          </div>
        </div>
        <label className="check" htmlFor={`${id}-acked`}>
          <input id={`${id}-acked`} name="acked" type="checkbox" />
          <span>The signer also acknowledged receiving two copies of the notice of cancellation then (S24)</span>
        </label>
        <p className="hint">
          Bound to contract <span className="hash">{shortHash(a.hashes.contract)}</span> and notice <span className="hash">{shortHash(a.hashes.notice)}</span>. The signing
          time comes after a confirmed send and before now.
        </p>
        <FormError error={error} />
        <div>
          <button className="btn primary" type="submit" disabled={busy}>
            Record the signed return
          </button>
        </div>
      </form>
    </details>
  );
}

function Acknowledge({ agreement: a, signatureId, name, onDone, onConflict }: { agreement: AgreementView; signatureId: string; name: string; onDone: () => void; onConflict: (m: string) => void }) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const id = `ack-${signatureId}`;
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">Record {name}'s acknowledgment of the notice</span>
      </summary>
      <form
        className="form inset"
        aria-label={`Record ${name}'s acknowledgment`}
        onSubmit={run(async (f) => {
          const at = zonedToIso((f.elements.namedItem("ack-at") as HTMLInputElement).value, a.timeZone);
          const file = (f.elements.namedItem("ack-file") as HTMLInputElement).files?.[0];
          const fileId = file ? await uploadReturn(a.id, file, "acknowledgment") : null;
          await api("POST", `/api/agreements/${a.id}/signatures/${signatureId}/acknowledgment`, { acknowledgedAt: at, returnedFileId: fileId });
        })}
      >
        <div className="field">
          <label htmlFor={`${id}-at`}>Acknowledged at (Central time)</label>
          <input className="input" id={`${id}-at`} name="ack-at" type="datetime-local" step="1" required />
        </div>
        <div className="field">
          <label htmlFor={`${id}-file`}>The signed acknowledgment (optional)</label>
          <input className="input" id={`${id}-file`} name="ack-file" type="file" accept="application/pdf,image/jpeg,image/png" />
        </div>
        <FormError error={error} />
        <div>
          <button className="btn" type="submit" disabled={busy}>
            Record the acknowledgment
          </button>
        </div>
      </form>
    </details>
  );
}

/** Each contact's e-records consent per channel, which an SMS or email delivery needs beside the channel's own consent. */
export function ErecordsConsents({ projectId, contacts, timeZone, canManage, onDone }: { projectId: string; contacts: ContactView[]; timeZone: string; canManage: boolean; onDone: () => void }) {
  const [who, setWho] = useState(contacts[0]?.contactId ?? "");
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone);
  return (
    <div className="stack tight consents" data-testid="erecords">
      <h2 className="sub-head">E-records consent (N18-7)</h2>
      <ul className="plain-list">
        {contacts.map((c) => (
          <li key={c.contactId} className="muted">
            <b className="ink">{c.name}</b>: SMS {c.eRecords.sms ? `consent on file, ${c.eRecords.sms}` : "no consent on file"}; email{" "}
            {c.eRecords.email ? `consent on file, ${c.eRecords.email}` : "no consent on file"}
          </li>
        ))}
      </ul>
      {canManage && contacts.length > 0 ? (
        <details className="fold">
          <summary>
            <span className="btn-like">Record e-records consent</span>
          </summary>
          <form
            className="form inset"
            aria-label="Record e-records consent"
            onSubmit={run(async (f) => {
              const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement).value;
              await api("POST", `/api/contacts/${who}/erecords-consent`, {
                idempotencyKey: key,
                projectId,
                channel: v("consent-channel"),
                method: v("consent-method"),
                consentedAt: zonedToIso(v("consent-at"), timeZone),
              });
            }, renew)}
          >
            <p className="notice warn">Consent wording is not written yet - {PENDING}. Record only consent the customer gave in writing or by voice.</p>
            <div className="row2">
              <div className="field">
                <label htmlFor="consent-who">Contact</label>
                <select className="input" id="consent-who" value={who} onChange={(e) => setWho(e.target.value)}>
                  {contacts.map((c) => (
                    <option key={c.contactId} value={c.contactId}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="consent-channel">Channel</label>
                <select className="input" id="consent-channel" name="consent-channel" defaultValue="sms">
                  <option value="sms">SMS</option>
                  <option value="email">Email</option>
                </select>
              </div>
            </div>
            <div className="row2">
              <div className="field">
                <label htmlFor="consent-method">How it was given</label>
                <select className="input" id="consent-method" name="consent-method" defaultValue="in_writing">
                  <option value="in_writing">In writing</option>
                  <option value="verbal">By voice</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="consent-at">Given at (Central time)</label>
                <input className="input" id="consent-at" name="consent-at" type="datetime-local" step="1" required />
              </div>
            </div>
            <FormError error={error} />
            <div>
              <button className="btn" type="submit" disabled={busy}>
                Record consent
              </button>
            </div>
          </form>
        </details>
      ) : null}
    </div>
  );
}
