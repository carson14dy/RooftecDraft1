import { useState } from "react";

import { api } from "../../lib/api";
import { Icon } from "../Icon";
import { FormError, useFormKey, useSubmit } from "../measurements/bits";
import { money } from "../measurements/view";
import { amountText, DOC_KIND_TEXT, INSTALLMENT_TEXT, INSTALLMENTS, type InstallmentKind, type PayerContact, type PaymentDocumentView, type ScheduleView } from "./payments-view";

/**
 * Invoices, receipts and credit memos (T14): each stored once as a PDF. An invoice or receipt is never proof of payment:
 * the ledger is. Money is the server's dollar text; a missing figure is skipped, never shown as $0.00. Hand-over is in
 * person only, and each row starts as a draft for Owner/Admin approval in the delivery log.
 */

interface Props {
  agreementId: string;
  agreementState: "executed" | "cancelled";
  schedule: ScheduleView;
  documents: PaymentDocumentView[];
  payers: PayerContact[];
  canManage: boolean;
  onDone: () => void;
  onConflict: (message: string) => void;
}

export function DocumentsCard({ agreementId, agreementState, schedule, documents, payers, canManage, onDone, onConflict }: Props) {
  const manage = canManage && agreementState === "executed";
  // A correction to a sent invoice goes by credit memo, which the server also accepts on a cancelled agreement (P18).
  const canCredit = canManage && (agreementState === "executed" || agreementState === "cancelled");
  return (
    <section className="panel stack" aria-labelledby="docs-h" data-testid="documents">
      <header>
        <div>
          <h2 id="docs-h">Invoices, receipts and credit memos</h2>
          <p>Stored once as PDFs. An invoice or receipt is never proof of payment: the ledger is. Handed over in person only for now.</p>
        </div>
      </header>
      {documents.length === 0 ? (
        <div className="empty" data-testid="documents-empty">
          <b>No documents yet</b>
        </div>
      ) : (
        <ul className="doc-list">
          {documents.map((d) => (
            <DocumentRow key={d.id} d={d} documents={documents} payers={payers} manage={manage} canCredit={canCredit} onDone={onDone} onConflict={onConflict} />
          ))}
        </ul>
      )}
      {manage ? schedule.known ? <CreateInvoice agreementId={agreementId} onDone={onDone} onConflict={onConflict} /> : <p className="muted">Invoices need an installment schedule.</p> : null}
    </section>
  );
}

function DocumentRow({ d, documents, payers, manage, canCredit, onDone, onConflict }: { d: PaymentDocumentView; documents: PaymentDocumentView[]; payers: PayerContact[]; manage: boolean; canCredit: boolean; onDone: () => void; onConflict: (m: string) => void }) {
  const corrects = d.correctsDocumentId ? documents.find((x) => x.id === d.correctsDocumentId) : undefined;
  return (
    <li className="doc-row" data-testid="document" data-kind={d.kind}>
      <div className="doc-head">
        <span className="icon-tile sm">
          <Icon name="documents" size={20} />
        </span>
        <div className="stack tight doc-facts">
          <b>
            {DOC_KIND_TEXT[d.kind]} - {INSTALLMENT_TEXT[d.installment]} - {d.issuedOn}
          </b>
          {d.kind === "invoice" ? (
            <>
              {d.dueNow !== null ? <span>Due now {money(d.dueNow)}</span> : null}
              {d.paidToDate !== null ? <span>Paid to date {money(d.paidToDate)}</span> : null}
              {d.credited !== null && d.credited !== "0.00" ? <span>Credited {money(d.credited)}</span> : null}
            </>
          ) : null}
          {d.kind === "receipt" && d.amount !== null ? <span>Amount {money(d.amount)}</span> : null}
          {d.kind === "credit_memo" ? (
            <>
              {d.amount !== null ? <span>Credit {money(d.amount)}</span> : null}
              {corrects ? <span>Corrects the {INSTALLMENT_TEXT[corrects.installment].toLowerCase()} invoice</span> : null}
            </>
          ) : null}
          <span className="muted">
            Number: not yet assigned <span className="why">{d.numberUnknownReason}</span>
          </span>
          <div>
            <a className="btn" href={d.pdfUrl} target="_blank" rel="noopener">
              Open PDF
            </a>
          </div>
        </div>
      </div>
      {canCredit && d.kind === "invoice" ? <CreditMemoForm d={d} onDone={onDone} onConflict={onConflict} /> : null}
      {manage && d.kind === "invoice" ? <HandOverForm d={d} payers={payers} onDone={onDone} onConflict={onConflict} /> : null}
    </li>
  );
}

function CreateInvoice({ agreementId, onDone, onConflict }: { agreementId: string; onDone: () => void; onConflict: (m: string) => void }) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [key, renew] = useFormKey();
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">Create an invoice</span>
      </summary>
      <form
        className="form inset"
        aria-label="Create an invoice"
        onSubmit={run(
          async (f) => {
            const installment = (f.elements.namedItem("invoice-installment") as HTMLSelectElement).value;
            await api("POST", `/api/agreements/${agreementId}/invoices`, { idempotencyKey: key, installment });
          },
          renew,
        )}
      >
        <div className="field">
          <label htmlFor="invoice-installment">Installment</label>
          <select className="input" id="invoice-installment" name="invoice-installment" defaultValue="progress">
            {INSTALLMENTS.map((k: InstallmentKind) => (
              <option key={k} value={k}>
                {INSTALLMENT_TEXT[k]}
              </option>
            ))}
          </select>
        </div>
        <FormError error={error} />
        <div>
          <button className="btn" type="submit" disabled={busy}>
            Create the invoice
          </button>
        </div>
      </form>
    </details>
  );
}

function CreditMemoForm({ d, onDone, onConflict }: { d: PaymentDocumentView; onDone: () => void; onConflict: (m: string) => void }) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [key, renew] = useFormKey();
  const name = INSTALLMENT_TEXT[d.installment].toLowerCase();
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">Credit memo</span>
      </summary>
      <form
        className="form inset"
        aria-label={`Credit memo for the ${name} invoice`}
        onSubmit={run(
          async (f) => {
            const raw = (f.elements.namedItem(`memo-amount-${d.id}`) as HTMLInputElement).value;
            const amount = amountText(raw);
            if (amount === null) throw new Error("Enter an amount greater than zero, like 250.00.");
            const reason = (f.elements.namedItem(`memo-reason-${d.id}`) as HTMLTextAreaElement).value.trim();
            if (reason.length === 0) throw new Error("Give a reason.");
            await api("POST", `/api/payment-documents/${d.id}/credit-memos`, { idempotencyKey: key, amount, reason });
          },
          renew,
        )}
      >
        <div className="field">
          <label htmlFor={`memo-amount-${d.id}`}>Amount ($)</label>
          <input className="input" id={`memo-amount-${d.id}`} name={`memo-amount-${d.id}`} type="text" inputMode="decimal" required />
        </div>
        <div className="field">
          <label htmlFor={`memo-reason-${d.id}`}>Reason</label>
          <textarea className="input" id={`memo-reason-${d.id}`} name={`memo-reason-${d.id}`} maxLength={200} rows={2} required />
        </div>
        <FormError error={error} />
        <div>
          <button className="btn" type="submit" disabled={busy}>
            Issue the credit memo
          </button>
        </div>
      </form>
    </details>
  );
}

function HandOverForm({ d, payers, onDone, onConflict }: { d: PaymentDocumentView; payers: PayerContact[]; onDone: () => void; onConflict: (m: string) => void }) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [key, renew] = useFormKey();
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const name = INSTALLMENT_TEXT[d.installment].toLowerCase();
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">Hand over in person</span>
      </summary>
      <form
        className="form inset"
        aria-label={`Hand over the ${name} invoice in person`}
        onSubmit={run(
          async (f) => {
            const ids = payers.filter((p) => chosen[p.projectContactId]).map((p) => p.projectContactId);
            if (ids.length === 0) throw new Error("Choose at least one person.");
            const purpose = (f.elements.namedItem(`hand-what-${d.id}`) as HTMLSelectElement).value;
            await api("POST", "/api/deliveries", {
              idempotencyKey: key,
              mode: "manual",
              purpose,
              paymentDocumentId: d.id,
              recipients: ids.map((projectContactId) => ({ projectContactId, channel: "in_person" })),
            });
          },
          () => {
            renew();
            setChosen({});
          },
        )}
      >
        <div className="field">
          <label htmlFor={`hand-what-${d.id}`}>What</label>
          <select className="input" id={`hand-what-${d.id}`} name={`hand-what-${d.id}`} defaultValue="invoice">
            <option value="invoice">The invoice</option>
            <option value="payment_reminder">A payment reminder</option>
          </select>
        </div>
        {payers.map((p) => {
          const id = `hand-${d.id}-${p.projectContactId}`;
          return (
            <label className="check" htmlFor={id} key={p.projectContactId}>
              <input id={id} type="checkbox" checked={chosen[p.projectContactId] === true} onChange={(e) => setChosen({ ...chosen, [p.projectContactId]: e.target.checked })} />
              <span>{p.name}</span>
            </label>
          );
        })}
        <FormError error={error} />
        <div>
          <button className="btn" type="submit" disabled={busy}>
            Add to the delivery log
          </button>
        </div>
      </form>
    </details>
  );
}
