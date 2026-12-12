import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { InboundView } from "../../app/components/payments/payments-view";
import { WaitingCard } from "../../app/components/payments/WaitingCard";
import { waiting } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O7). A34d2 ticket 2: only the GAP stays (a simulated waiting row marked as not money; the new rail carries no mode). The rest moved to a34d2-repointed.test.ts.

const noop = () => {};
const renderWaiting = (w: InboundView[], c: InboundView[], canManage = true) =>
  renderToStaticMarkup(createElement(WaitingCard, { waiting: w, conflicts: c, canManage, onDone: noop, onConflict: noop }));

describe("WaitingCard", () => {
  it("marks a simulated row as not money", () => {
    const w = [{ ...waiting()[0]!, mode: "simulated" as const }];
    const h = renderWaiting(w, []);
    expect(h).toContain("Simulated - not money");
    expect(h).toContain("pill warn");
  });
});
