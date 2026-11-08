import type { ReactNode } from "react";

import { Known } from "../measurements/bits";
import { money } from "../measurements/view";
import { MONEY_FIGURES, type SummaryView } from "./payments-view";

type FigureKey = (typeof MONEY_FIGURES)[number]["key"];

/** One figure's value: the server's dollar text, or the two cases the plan names (unknown, and payout). */
function figureValue(summary: SummaryView, key: FigureKey): ReactNode {
  if (key === "remainingNotInvoiced") return <Known m={summary.remainingNotInvoiced} show={money} />;
  if (key === "payout") {
    return (
      <>
        not applicable - manual ledger <span className="why">{summary.payout.reason}</span>
      </>
    );
  }
  return money(summary[key]);
}

/**
 * The money-states grid (T14 plan section 9): every figure on its own line, none added into another. Each figure is
 * the server's dollar text; a known recorded zero shows as $0.00, and an unknown shows as "unknown" with its reason.
 */
export function MoneyStates({ summary }: { summary: SummaryView }) {
  return (
    <section className="panel stack" aria-labelledby="money-h" data-testid="money-states">
      <h2 id="money-h">Money states</h2>
      <p className="muted">Each figure stands alone; none is added into another.</p>
      <dl className="money-grid">
        {MONEY_FIGURES.map((f) => (
          <div className="money-figure" data-testid={`money-${f.key}`} key={f.key}>
            <dt>{f.label}</dt>
            <dd>
              {figureValue(summary, f.key)}
              {f.note && f.key !== "payout" ? <span className="why">{f.note}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
