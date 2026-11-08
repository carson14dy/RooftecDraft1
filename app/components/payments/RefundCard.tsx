import { Known } from "../measurements/bits";
import { money } from "../measurements/view";
import type { RefundView } from "./payments-view";

/**
 * The refund after a cancellation (T14 plan section 9). It is shown only when the agreement is cancelled. The amount
 * owed and the due day are the server's values, or unknown with the server's reason. The amounts and restocking
 * rules are pending counsel.
 */
export function RefundCard({ agreementState, refund }: { agreementState: "executed" | "cancelled"; refund: RefundView }) {
  if (agreementState !== "cancelled") return null;
  return (
    <section className="panel stack tight" aria-labelledby="refund-h" data-testid="refund-panel">
      <h2 id="refund-h">Refund after cancellation</h2>
      <ul className="plain-list">
        <li data-testid="refund-owed">
          <b>Refund owed</b> <Known m={refund.owed} show={money} />
        </li>
        <li data-testid="refund-due-by">
          <b>Due by</b> <Known m={refund.dueBy} show={(day) => day} />
        </li>
      </ul>
      <p className="muted">Record the refund against the settled payment in the list of payments. Amounts and restocking are pending counsel.</p>
    </section>
  );
}
