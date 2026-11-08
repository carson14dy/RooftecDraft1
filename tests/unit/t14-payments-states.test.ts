import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MoneyStates } from "../../app/components/payments/MoneyStates";
import { MONEY_FIGURES, type RefundView, type SummaryView } from "../../app/components/payments/payments-view";
import { RefundCard } from "../../app/components/payments/RefundCard";
import { summary } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O6): the money-states grid (plan section 9: each figure stands alone, none summed into another)
// and the refund card (shown only after a cancellation). Synthetic values only.

const grid = (s: SummaryView) => renderToStaticMarkup(createElement(MoneyStates, { summary: s, agreementState: "executed" }));

/** The markup of one figure: from its testid to the next figure (or the end of the grid). */
function figure(html: string, key: string): string {
  const start = html.indexOf(`data-testid="money-${key}"`);
  expect(start, `figure ${key} is rendered`).toBeGreaterThan(-1);
  const next = html.indexOf('class="money-figure"', start + 1);
  const end = next === -1 ? html.indexOf("</dl>", start) : next;
  return html.slice(start, end);
}

describe("MoneyStates", () => {
  it("(a) renders one figure per MONEY_FIGURES entry, in order", () => {
    const html = grid(summary());
    const testids = [...html.matchAll(/class="money-figure" data-testid="([^"]+)"/g)].map((m) => m[1]);
    expect(testids).toHaveLength(14);
    expect(testids).toEqual(MONEY_FIGURES.map((f) => `money-${f.key}`));
    expect(html).toContain('data-testid="money-states"');
    expect(html).toContain("Each figure stands alone; none is added into another.");
  });

  it("(b) shows the collected, held and simulated figures as recorded", () => {
    const html = grid(summary());
    expect(figure(html, "collected")).toContain("$925.00");
    const held = figure(html, "heldByMortgagee");
    expect(held).toContain("Held by mortgage company");
    expect(held).toContain("not paid");
    expect(held).toContain("$500.00");
    const simulated = figure(html, "simulated");
    expect(simulated).toContain("$10.00");
    expect(simulated).toContain("not money");
  });

  it("(c) shows payout as not applicable, with the reason, and no dollar figure", () => {
    const payout = figure(grid(summary()), "payout");
    expect(payout).toContain("not applicable - manual ledger");
    expect(payout).toContain("no payment provider: MNY-8 off");
    expect(payout).not.toContain("$");
  });

  it("(d) shows an unknown remaining-not-invoiced with its reason, never a dollar figure", () => {
    const html = grid(summary({ remainingNotInvoiced: { known: false, reason: "no schedule" } }));
    const remaining = figure(html, "remainingNotInvoiced");
    expect(remaining).toContain("unknown");
    expect(remaining).toContain("no schedule");
    expect(remaining).not.toContain("$");
  });

  it("(e) adds no figure into another: each shows its own value", () => {
    const html = grid(summary({ collected: "1.00", pending: "2.00", heldByMortgagee: "4.00" }));
    expect(html).toContain("$1.00");
    expect(html).toContain("$2.00");
    expect(html).toContain("$4.00");
    for (const sum of ["$3.00", "$5.00", "$6.00", "$7.00"]) expect(html).not.toContain(sum);
  });
});

describe("RefundCard", () => {
  const owedUnknown: RefundView = { owed: { known: false, reason: "refund amount pending counsel" }, dueBy: { known: false, reason: "refund due day not recorded" } };

  it("(f) renders nothing for an executed agreement", () => {
    expect(renderToStaticMarkup(createElement(RefundCard, { agreementState: "executed", refund: owedUnknown }))).toBe("");
  });

  it("(f) shows an unknown refund owed with its reason, and no $0.00", () => {
    const html = renderToStaticMarkup(createElement(RefundCard, { agreementState: "cancelled", refund: owedUnknown }));
    expect(html).toContain('data-testid="refund-panel"');
    const owed = html.slice(html.indexOf('data-testid="refund-owed"'), html.indexOf("</li>", html.indexOf('data-testid="refund-owed"')));
    expect(owed).toContain("unknown");
    expect(owed).toContain("refund amount pending counsel");
    expect(html).not.toContain("$0.00");
    expect(html).toContain("Amounts and restocking are pending counsel.");
  });

  it("(f) shows a known refund owed in dollars", () => {
    const html = renderToStaticMarkup(
      createElement(RefundCard, { agreementState: "cancelled", refund: { owed: { known: true, value: "925.00" }, dueBy: { known: true, value: "2026-12-01" } } }),
    );
    expect(html).toContain("$925.00");
    expect(html).toContain("2026-12-01");
  });
});
