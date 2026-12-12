import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MoneyStates } from "../../app/components/payments/MoneyStates";
import { summary } from "./t14-payments-fixtures";

// T14 review F10 (A34d2 ticket 2: split out; this is the one GAP): a cancelled agreement owes nothing more, so the outstanding figures are not printed.
// The new page draws the server's Outstanding, Receivable and Remaining not invoiced on a cancelled agreement. Synthetic values.
const grid = (agreementState: "executed" | "cancelled") =>
  renderToStaticMarkup(createElement(MoneyStates, { summary: summary(), agreementState }));
function figure(html: string, key: string): string {
  const start = html.indexOf(`data-testid="money-${key}"`);
  expect(start).toBeGreaterThan(-1);
  const next = html.indexOf('class="money-figure"', start + 1);
  return html.slice(start, next === -1 ? html.indexOf("</dl>", start) : next);
}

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
});
