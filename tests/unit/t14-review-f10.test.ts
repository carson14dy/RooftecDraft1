import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { MoneyStates } from "../../app/components/payments/MoneyStates";
import { PaymentsLine } from "../../app/components/payments/PaymentsEntry";
import { summary } from "./t14-payments-fixtures";

// T14 review F10: a cancelled agreement owes nothing more; the outstanding figures are not printed. Synthetic values.

const line = (payments: { collected: string; outstanding: string; state: "executed" | "cancelled" }) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PaymentsLine, { payments })));
const grid = (agreementState: "executed" | "cancelled") =>
  renderToStaticMarkup(createElement(MoneyStates, { summary: summary(), agreementState }));
function figure(html: string, key: string): string {
  const start = html.indexOf(`data-testid="money-${key}"`);
  expect(start).toBeGreaterThan(-1);
  const next = html.indexOf('class="money-figure"', start + 1);
  return html.slice(start, next === -1 ? html.indexOf("</dl>", start) : next);
}

describe("F10 PaymentsLine", () => {
  it("cancelled with money collected prints no outstanding figure", () => {
    const out = line({ collected: "925.00", outstanding: "8325.00", state: "cancelled" });
    expect(out).toContain("Payments: $925.00 collected. Agreement cancelled: nothing more is owed; the refund is on the Payments page.");
    expect(out).not.toContain("8,325");
    expect(out).not.toContain("outstanding");
  });
  it("cancelled with nothing collected never prints $0.00", () => {
    const out = line({ collected: "0.00", outstanding: "9250.00", state: "cancelled" });
    expect(out).toContain("Payments: nothing collected. Agreement cancelled: nothing more is owed.");
    expect(out).not.toContain("$0.00");
    expect(out).not.toContain("9,250");
  });
  it("executed wording is unchanged", () => {
    expect(line({ collected: "925.00", outstanding: "8325.00", state: "executed" })).toContain("Payments: $925.00 collected, $8,325.00 outstanding");
  });
});

describe("F10 MoneyStates", () => {
  it("cancelled: the three owed tiles read not owed, without a dollar figure", () => {
    const html = grid("cancelled");
    for (const key of ["outstanding", "receivable", "remainingNotInvoiced"]) {
      const f = figure(html, key);
      expect(f).toContain("not owed - agreement cancelled");
      expect(f).toContain("see the refund panel");
      expect(f).not.toContain("$");
      expect(f).not.toContain("not a receivable until invoiced");
    }
    expect(figure(html, "collected")).toContain("$925.00");
  });
  it("executed: the outstanding tile shows its figure", () => {
    expect(figure(grid("executed"), "outstanding")).toContain("$8,325.00");
  });
});
