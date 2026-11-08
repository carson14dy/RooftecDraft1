import { Link } from "react-router";

import { Unknown } from "../measurements/bits";
import { money } from "../measurements/view";

/**
 * Whether the signed-in user may open the Payments page. Mirrors server/authorize.ts: payment.read is Owner/Admin
 * only, with no Estimator grant. Pinned to the server's can() by tests/unit/t14-payments-entry.test.ts. The Quote
 * and Measurements pages carry no payment capability from the server, so they gate on this.
 */
export function canReadPayments(me: { role: "owner_admin" | "estimator" | "crew" }): boolean {
  return me.role === "owner_admin";
}

export function PaymentsButton({ projectId }: { projectId: string }) {
  return (
    <Link className="btn" to={`/projects/${projectId}/payments`} data-testid="payments-link">
      Payments
    </Link>
  );
}

const ZERO = /^0+(\.0+)?$/;

/**
 * One line on the Agreement page. No executed agreement reads unknown, never $0.00; a recorded zero is worded
 * ("nothing collected yet", "nothing outstanding"), so the Agreement page keeps its rule of never printing $0.00.
 */
export function PaymentsLine({ payments }: { payments: { collected: string; outstanding: string; state: "executed" | "cancelled" } | null }) {
  if (!payments) {
    return (
      <p className="sub" data-testid="payments-summary">
        Payments: <Unknown why="no executed agreement yet" />
      </p>
    );
  }
  if (payments.state === "cancelled") {
    return (
      <p className="sub" data-testid="payments-summary">
        {ZERO.test(payments.collected)
          ? "Payments: nothing collected. Agreement cancelled: nothing more is owed."
          : `Payments: ${money(payments.collected)} collected. Agreement cancelled: nothing more is owed; the refund is on the Payments page.`}
      </p>
    );
  }
  const collected = ZERO.test(payments.collected) ? "nothing collected yet" : `${money(payments.collected)} collected`;
  const outstanding = ZERO.test(payments.outstanding) ? "nothing outstanding" : `${money(payments.outstanding)} outstanding`;
  return (
    <p className="sub" data-testid="payments-summary">
      Payments: {collected}, {outstanding}
    </p>
  );
}
