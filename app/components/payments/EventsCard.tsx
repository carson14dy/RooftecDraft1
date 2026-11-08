import { api } from "../../lib/api";
import { Icon } from "../Icon";
import { FormError, FormNotice, Notice, useFormKey, useSubmit } from "../measurements/bits";
import { money } from "../measurements/view";
import {
  amountText,
  type EventView,
  INSTALLMENT_TEXT,
  INSTALLMENTS,
  KIND_CHIP,
  KIND_TEXT,
  newPaymentBody,
  PAYER_TEXT,
  PAYER_TYPES,
  type PayerContact,
  type PaymentDocumentView,
  type PaymentEventKind,
  recordOutcome,
  type RowAction,
  relatedPaymentBody,
  rowActions,
} from "./payments-view";

/**
 * The append-only payment ledger (T14, plan section 9): every entry stays as recorded, and a correction is a new entry
 * (a refund, a reversal, or the settled or failed result of a pending one). Manual entries only: no provider is
 * connected. The reference is for the Owner/Admin and never prints on a customer document; the tender prints on the
 * receipt as entered. A 2xx answer that recorded the entry without applying it ("waiting") is said in words by the
 * form, and the entry shows under Waiting entries (T14 review F4).
 */

/** A payment POST's answer as the form's outcome: silent when applied, a Notice when recorded but not applied. */
const recorded = (answer: { status?: string; waitingFor?: string }): Notice | undefined => {
  const text = recordOutcome(answer);
  return text === null ? undefined : new Notice(text);
};

type Props = {
  agreementId: string;
  agreementState: "executed" | "cancelled";
  events: EventView[];
  documents: PaymentDocumentView[];
  payers: PayerContact[];
  today: string;
  canManage: boolean;
  onDone: () => void;
  onConflict: (message: string) => void;
};

type Shared = Pick<Props, "agreementId" | "today" | "onDone" | "onConflict">;

function RowActionForm({ e, a, agreementId, today, onDone, onConflict }: Shared & { e: EventView; a: RowAction }) {
  const { error, notice, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [key, renew] = useFormKey();
  const id = `act-${e.id}-${a.kind}`;
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">{a.label}</span>
      </summary>
      <form
        className="form inset"
        aria-label={`${a.label}: ${KIND_TEXT[e.kind]} of ${money(e.amount)}`}
        onSubmit={run(async (f) => {
          const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
          const raw = v(`${id}-amount`);
          const answer = await api<{ status?: string; waitingFor?: string }>("POST", `/api/agreements/${agreementId}/payments`, {
            idempotencyKey: key,
            ...relatedPaymentBody(e, a.kind, {
              amount: amountText(raw) ?? raw,
              occurredOn: v(`${id}-date`),
              tender: a.kind === "refund" ? v(`${id}-tender`) || null : null,
              reference: a.kind === "refund" ? v(`${id}-reference`) || null : null,
            }),
          });
          return recorded(answer);
        }, renew)}
      >
        <div className="field">
          <label htmlFor={`${id}-amount`}>Amount ($)</label>
          {/* A fixed amount (the whole remaining amount) is controlled, so it follows the server after a refund without a reload. */}
          <input
            className="input"
            id={`${id}-amount`}
            name={`${id}-amount`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            required
            {...(a.fixedAmount ? { readOnly: true, value: a.amount } : { defaultValue: a.amount })}
          />
          {a.max !== null ? <p className="hint">At most {money(a.max)}</p> : null}
        </div>
        <div className="field">
          <label htmlFor={`${id}-date`}>Date</label>
          <input className="input" id={`${id}-date`} name={`${id}-date`} type="date" required defaultValue={today} max={today} />
        </div>
        {a.kind === "refund" ? (
          <div className="row2">
            <div className="field">
              <label htmlFor={`${id}-tender`}>Tender (optional)</label>
              <input className="input" id={`${id}-tender`} name={`${id}-tender`} type="text" maxLength={60} autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor={`${id}-reference`}>Reference (optional)</label>
              <input className="input" id={`${id}-reference`} name={`${id}-reference`} type="text" maxLength={120} autoComplete="off" />
            </div>
          </div>
        ) : null}
        <FormError error={error} />
        <FormNotice notice={notice} />
        <div>
          <button className="btn primary" type="submit" disabled={busy}>
            {a.submit}
          </button>
        </div>
      </form>
    </details>
  );
}

function RecordForm({ agreementId, payers, today, onDone, onConflict }: Shared & { payers: PayerContact[] }) {
  const { error, notice, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [key, renew] = useFormKey();
  return (
    <details className="fold fold-primary">
      <summary>
        <span className="btn-like">Record a payment</span>
      </summary>
      <form
        className="form inset"
        aria-label="Record a payment"
        onSubmit={run(async (f) => {
          const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement).value.trim();
          const raw = v("pay-amount");
          const answer = await api<{ status?: string; waitingFor?: string }>("POST", `/api/agreements/${agreementId}/payments`, {
            idempotencyKey: key,
            ...newPaymentBody({
              kind: v("pay-kind") as "settled" | "pending" | "held_by_mortgagee",
              amount: amountText(raw) ?? raw,
              installment: v("pay-installment") as (typeof INSTALLMENTS)[number],
              payerType: v("pay-payer") as (typeof PAYER_TYPES)[number],
              payerContactId: v("pay-contact") || null,
              occurredOn: v("pay-date"),
              tender: v("pay-tender") || null,
              reference: v("pay-reference") || null,
            }),
          });
          return recorded(answer);
        }, renew)}
      >
        <div className="row2">
          <div className="field">
            <label htmlFor="pay-kind">What happened</label>
            <select className="input" id="pay-kind" name="pay-kind" defaultValue="settled">
              <option value="settled">Settled (money received)</option>
              <option value="pending">Pending (not yet cleared)</option>
              <option value="held_by_mortgagee">Held by mortgage company (not paid)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="pay-installment">Installment</label>
            <select className="input" id="pay-installment" name="pay-installment" defaultValue="deposit">
              {INSTALLMENTS.map((i) => (
                <option key={i} value={i}>
                  {INSTALLMENT_TEXT[i]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="pay-amount">Amount ($)</label>
          <input className="input" id="pay-amount" name="pay-amount" type="text" inputMode="decimal" autoComplete="off" required />
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="pay-payer">Paid by</label>
            <select className="input" id="pay-payer" name="pay-payer" defaultValue="homeowner">
              {PAYER_TYPES.map((p) => (
                <option key={p} value={p}>
                  {PAYER_TEXT[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pay-contact">Payer contact (optional)</label>
            <select className="input" id="pay-contact" name="pay-contact" defaultValue="">
              <option value="">None</option>
              {payers.map((p) => (
                <option key={p.projectContactId} value={p.projectContactId}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="pay-date">Date</label>
          <input className="input" id="pay-date" name="pay-date" type="date" required defaultValue={today} max={today} />
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="pay-tender">Tender (optional)</label>
            <input className="input" id="pay-tender" name="pay-tender" type="text" maxLength={60} autoComplete="off" />
            <p className="hint">As entered, for example check or cash</p>
          </div>
          <div className="field">
            <label htmlFor="pay-reference">Reference (optional)</label>
            <input className="input" id="pay-reference" name="pay-reference" type="text" maxLength={120} autoComplete="off" />
            <p className="hint">Last four digits only: 12 or more digits in a row are refused because they could be a card number.</p>
          </div>
        </div>
        <FormError error={error} />
        <FormNotice notice={notice} />
        <div>
          <button className="btn primary" type="submit" disabled={busy}>
            Record it
          </button>
        </div>
      </form>
    </details>
  );
}

export function EventsCard(props: Props) {
  const { agreementId, agreementState, events, documents, payers, today, canManage, onDone, onConflict } = props;
  const shared = { agreementId, today, onDone, onConflict };
  const byId = new Map<string, EventView>(events.map((e) => [e.id, e]));
  const contactName = (id: string | null) => (id === null ? null : (payers.find((p) => p.projectContactId === id)?.name ?? null));
  const kindText = (k: PaymentEventKind) => KIND_TEXT[k];
  return (
    <section className="panel stack" aria-labelledby="events-h" data-testid="events">
      <header className="events-head">
        <div>
          <h2 id="events-h">Payments recorded</h2>
          <p>Every entry stays as recorded. A correction is a new entry: a refund, a reversal, or the settled or failed result of a pending one.</p>
        </div>
        {canManage && agreementState === "executed" ? <RecordForm payers={payers} {...shared} /> : null}
      </header>
      {events.length === 0 ? (
        <div className="empty" data-testid="events-empty">
          <b>No payments recorded</b>
        </div>
      ) : (
        <ul className="event-list">
          {events.map((e) => {
            const rel = e.relatesTo === null ? null : byId.get(e.relatesTo);
            const receipt = documents.find((d) => d.kind === "receipt" && d.paymentEventId === e.id);
            const person = contactName(e.payerContactId);
            const actions = canManage ? rowActions(e, events) : [];
            return (
              <li key={e.id} className="event-row" data-testid="event" data-kind={e.kind} data-mode={e.mode}>
                <div className="ev-head">
                  <time className="ev-date">{e.occurredOn}</time>
                  <span className={KIND_CHIP[e.kind].cls}>
                    <Icon name={KIND_CHIP[e.kind].icon} size={16} />
                    {kindText(e.kind)}
                  </span>
                  <span className={e.mode === "manual" ? "pill" : "pill warn"} data-testid="mode-badge">
                    {e.modeLabel}
                  </span>
                  <b className="ev-amount">{money(e.amount)}</b>
                </div>
                <p className="muted">
                  {INSTALLMENT_TEXT[e.installment]}. Paid by {PAYER_TEXT[e.payerType]}
                  {person ? ` (${person})` : ""}.
                </p>
                {e.tender ? <p className="muted">Tender: {e.tender}</p> : null}
                {e.reference ? <p className="muted">Reference: {e.reference}</p> : null}
                {rel ? (
                  <p className="muted">
                    For the {kindText(rel.kind)} of {money(rel.amount)} on {rel.occurredOn}
                  </p>
                ) : null}
                <p className="muted">Recorded by {e.recorded.name ?? "a former member"}</p>
                {receipt ? (
                  <p>
                    <a className="btn" href={receipt.pdfUrl} target="_blank" rel="noopener">
                      Receipt PDF
                    </a>
                  </p>
                ) : null}
                {actions.length > 0 ? (
                  <div className="row-actions">
                    {actions.map((a) => (
                      <RowActionForm key={a.kind} e={e} a={a} {...shared} />
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {canManage && agreementState === "executed" ? (
        <p className="hint">Manual entries only: no card or bank provider is connected ($0).</p>
      ) : null}
    </section>
  );
}
