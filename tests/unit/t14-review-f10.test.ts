import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { PaymentsLine } from "../../app/components/payments/PaymentsEntry";

// T14 review F10 (A34d2 ticket 2: the MoneyStates half is in t14-review-f10-money-states.test.ts): a cancelled agreement owes nothing more; the outstanding figures are not printed. Synthetic values.

const line = (payments: { collected: string; outstanding: string; state: "executed" | "cancelled" }) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PaymentsLine, { payments })));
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
