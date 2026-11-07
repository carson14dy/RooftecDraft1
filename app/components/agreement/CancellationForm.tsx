import { api } from "../../lib/api";
import { FormError, useSubmit } from "../measurements/bits";
import { uploadReturn } from "./SignersPanel";
import { type AgreementView, PENDING, zonedToIso } from "./view";

/**
 * The customer's cancellation of an executed agreement (S24, CLK-8): when the customer sent it, when it arrived, how,
 * and the paper itself if there is one. The refund day is counted on the CLK-4 calendar from the local day it arrived
 * (pending counsel); restocking has no amount set; orders are blocked for good. Whether it came within each window is
 * read from the record, pending counsel. Refund money itself arrives with T14.
 */

const METHOD = { mail: "Mail", hand_delivery: "Hand delivery", email: "Email", other: "Other" } as const;

export function CancellationForm({ agreement: a, canManage, onDone, onConflict }: { agreement: AgreementView; canManage: boolean; onDone: () => void; onConflict: (m: string) => void }) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  if (a.cancellation) {
    const c = a.cancellation;
    return (
      <section className="panel stack tight" aria-labelledby="cancel-h" data-testid="cancellation">
        <header>
          <div>
            <h2 id="cancel-h">Cancelled by the customer</h2>
            <p>
              Sent {c.customerSentAt ?? "time not recorded"}; received {c.receivedAt ?? "time not recorded"} by {c.method ? (METHOD[c.method as keyof typeof METHOD] ?? c.method).toLowerCase() : "an unrecorded method"}.
            </p>
          </div>
        </header>
        <ul className="plain-list">
          <li data-testid="refund-due">
            <b>Refund due by</b> {c.refundDueBy.known ? c.refundDueBy.text : `unknown: ${c.refundDueBy.reason}`} - {c.refundLabel} (CLK-8)
          </li>
          <li>
            <b>Restocking:</b> {c.restocking}
          </li>
          <li className="why" data-testid="orders-blocked">
            {c.orders}
          </li>
          {c.timeliness.map((t) =>
            t ? (
              <li key={t.window} className="muted">
                {t.window === "sd_signing" ? "SD window" : "FTC window"}:{" "}
                {t.known ? (t.withinWindow ? "sent within the window" : "sent after the window ended") : `unknown: ${t.reason ?? "no reason recorded"}`} - {t.label}
              </li>
            ) : null,
          )}
        </ul>
        {c.note ? <p className="muted">Note: {c.note}</p> : null}
      </section>
    );
  }
  if (a.state !== "executed") return null;
  return (
    <section className="panel stack tight" aria-labelledby="cancel-h" data-testid="cancellation">
      <header>
        <div>
          <h2 id="cancel-h">Customer's cancellation</h2>
          <p>Record a cancellation the customer sent. The refund day is counted from the day it arrived - {PENDING}.</p>
        </div>
      </header>
      {canManage ? (
        <details className="fold">
          <summary>
            <span className="btn-like">Record a cancellation</span>
          </summary>
          <form
            className="form inset"
            aria-label="Record a cancellation"
            onSubmit={run(async (f) => {
              const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value.trim();
              const file = (f.elements.namedItem("cancel-file") as HTMLInputElement).files?.[0];
              const fileId = file ? await uploadReturn(a.id, file, "cancellation") : null;
              await api("POST", `/api/agreements/${a.id}/cancellation`, {
                customerSentAt: zonedToIso(v("cancel-sent"), a.timeZone),
                receivedAt: zonedToIso(v("cancel-received"), a.timeZone),
                method: v("cancel-method"),
                note: v("cancel-note") || null,
                returnedFileId: fileId,
                revision: a.revision,
              });
            })}
          >
            <div className="row2">
              <div className="field">
                <label htmlFor="cancel-sent">Customer sent it at (Central time)</label>
                <input className="input" id="cancel-sent" name="cancel-sent" type="datetime-local" step="1" required />
              </div>
              <div className="field">
                <label htmlFor="cancel-received">It arrived at (Central time)</label>
                <input className="input" id="cancel-received" name="cancel-received" type="datetime-local" step="1" required />
              </div>
            </div>
            <div className="field">
              <label htmlFor="cancel-method">How</label>
              <select className="input" id="cancel-method" name="cancel-method" defaultValue="mail">
                {Object.entries(METHOD).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="cancel-file">The signed notice (optional)</label>
              <input className="input" id="cancel-file" name="cancel-file" type="file" accept="application/pdf,image/jpeg,image/png" />
            </div>
            <div className="field">
              <label htmlFor="cancel-note">Note (optional)</label>
              <textarea className="input" id="cancel-note" name="cancel-note" maxLength={500} rows={2} />
            </div>
            <p className="notice warn">Recording a cancellation blocks orders for good. Restocking has no amount set - {PENDING}.</p>
            <FormError error={error} />
            <div>
              <button className="btn" type="submit" disabled={busy}>
                Record the cancellation
              </button>
            </div>
          </form>
        </details>
      ) : (
        <p className="muted">Owner/Admin records a cancellation.</p>
      )}
    </section>
  );
}
