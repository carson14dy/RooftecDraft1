import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ScheduleCard, scheduleAmounts } from "../../app/components/payments/ScheduleCard";
import type { InstallmentView, ScheduleView, SummaryView } from "../../app/components/payments/payments-view";

// T14 review F21 (submit path reads amounts like the sum line) and F23 (phone table labels). Synthetic values only.

// The payments rules live in their own file since the stylesheet was split by area (design draft 1, stage 0).
const css = readFileSync("app/styles/old/payments.css", "utf8");
const media = (() => {
  const start = css.lastIndexOf("@media (max-width: 860px)", css.indexOf(".ledger-table thead"));
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error("no 860px block");
})();

describe("F23 css", () => {
  it("hides the thead visually, not from assistive tech, and labels cells", () => {
    expect(media).not.toMatch(/thead\s*\{\s*display:\s*none/);
    const thead = media.match(/\.ledger-table thead\s*\{[^}]*\}/)?.[0] ?? "";
    expect(thead).toContain("clip");
    expect(media).toMatch(/\.ledger-table td\[data-label\]::before\s*\{[^}]*attr\(data-label\)/);
    expect(css).toMatch(/\.ledger-table td\.amount\s*\{[^}]*white-space:\s*nowrap/);
  });
});

const inst = (kind: InstallmentView["kind"], amount: string, lien: InstallmentView["lienWaiver"]): InstallmentView => ({
  kind, amount, dueUpon: "Signing", dueOn: null, lienWaiver: lien, paid: "0.00", isPaid: { known: true, value: false },
});
const KNOWN: ScheduleView = {
  known: true, id: "s1", number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null,
  settingsVersion: "synthetic-v1", createdAt: "2026-01-01T00:00:00Z",
  installments: [inst("deposit", "925.00", "none"), inst("progress", "2775.00", "progress"), inst("final", "5550.00", "final")],
};
const REASON = "installment amounts not set";
const summary = (): SummaryView => {
  const per = (paid: string) => ({ amount: { known: false as const, reason: REASON }, paid, isPaid: { known: false as const, reason: REASON } });
  return {
    contract: "9250.00", collected: "0.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00",
    simulated: "0.00", invoiced: "0.00", receivable: "0.00", outstanding: "0.00", overpaid: "0.00",
    remainingNotInvoiced: { known: false, reason: REASON }, payout: { known: false, reason: "manual" },
    perInstallment: { deposit: per("0.00"), progress: per("0.00"), final: per("0.00") },
  };
};
const card = (schedule: ScheduleView) =>
  renderToStaticMarkup(
    createElement(ScheduleCard, {
      agreementId: "a1", agreementState: "executed", schedule, capNotice: null, summary: summary(), canManage: false, onDone: () => undefined, onConflict: () => undefined,
    }),
  );
const rows = (h: string) => h.match(/<tr[^>]*data-testid="installment-[a-z]+"[\s\S]*?<\/tr>/g) ?? [];

describe("F23 cells", () => {
  it("every data cell carries a label and the lien cell never reads '-'", () => {
    for (const h of [card(KNOWN), card({ known: false, reason: REASON })]) {
      for (const row of rows(h)) {
        const tds = row.match(/<td[\s\S]*?<\/td>/g) ?? [];
        expect(tds).toHaveLength(4);
        ["Amount", "Due upon", "Paid", "Lien waiver"].forEach((l, n) => expect(tds[n]).toContain(`data-label="${l}"`));
        expect(tds.some((t) => />-<\/td>/.test(t))).toBe(false);
      }
    }
    expect(rows(card(KNOWN))[0]).toContain("no lien waiver");
    expect(rows(card({ known: false, reason: REASON }))[0]).toContain("no lien waiver");
  });
});

describe("F21 scheduleAmounts", () => {
  const raw = (d: string, p = "4000", f = "4000") => ({ deposit: d, progress: p, final: f });
  it("refuses what the sum line refuses and normalizes the rest", () => {
    expect(scheduleAmounts(raw("12,34"))).toBeNull();
    expect(scheduleAmounts(raw("1,2,3"))).toBeNull();
    expect(scheduleAmounts(raw("925", "4000", "abc"))).toBeNull();
    expect(scheduleAmounts(raw("2,775.00"))).toEqual({ deposit: "2775.00", progress: "4000", final: "4000" });
    expect(scheduleAmounts(raw("$925"))?.deposit).toBe("925");
  });
});
