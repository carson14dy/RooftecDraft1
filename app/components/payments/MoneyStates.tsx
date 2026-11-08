import type { ReactNode } from "react";

import { Icon } from "../Icon";
import { Known } from "../measurements/bits";
import { money } from "../measurements/view";
import { FIGURE_ICON, MONEY_FIGURES, type SummaryView } from "./payments-view";

type FigureKey = (typeof MONEY_FIGURES)[number]["key"];

/** One figure's value: the server's dollar text, or the two cases the plan names (unknown, and payout). */
const NOT_OWED: FigureKey[] = ["outstanding", "receivable", "remainingNotInvoiced"];

function figureValue(summary: SummaryView, key: FigureKey, agreementState: "executed" | "cancelled"): ReactNode {
  if (agreementState === "cancelled" && NOT_OWED.includes(key)) {
    return (
      <>
        not owed - agreement cancelled <span className="why">see the refund panel</span>
      </>
    );
  }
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

/** The two figures that read as words, not dollars: the payout (never applicable here) and a cancelled agreement's "not owed". */
const words = (key: FigureKey, agreementState: "executed" | "cancelled") => key === "payout" || (agreementState === "cancelled" && NOT_OWED.includes(key));

/**
 * The money-states grid (T14 plan section 9): every figure on its own line, none added into another. Each figure is
 * the server's dollar text; a known recorded zero shows as $0.00, and an unknown shows as "unknown" with its reason.
 * Each is drawn as a stat card (template 17): a 48 px icon tile, the label, then the value at the same size whatever it says.
 */
export function MoneyStates({ summary, agreementState }: { summary: SummaryView; agreementState: "executed" | "cancelled" }) {
  return (
    <section className="panel stack" aria-labelledby="money-h" data-testid="money-states">
      <h2 id="money-h">Money states</h2>
      <p className="muted">Each figure stands alone; none is added into another.</p>
      <dl className="money-grid">
        {MONEY_FIGURES.map((f) => (
          <div className="money-figure" data-testid={`money-${f.key}`} key={f.key}>
            <span className="icon-tile">
              <Icon name={FIGURE_ICON[f.key]} />
            </span>
            <dt>{f.label}</dt>
            <dd className={words(f.key, agreementState) ? "fig-words" : undefined}>
              {figureValue(summary, f.key, agreementState)}
              {f.note && f.key !== "payout" && !(agreementState === "cancelled" && NOT_OWED.includes(f.key)) ? <span className="why">{f.note}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
