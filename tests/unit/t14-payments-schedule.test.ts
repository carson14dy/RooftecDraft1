import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ScheduleCard } from "../../app/components/payments/ScheduleCard";
import type { InstallmentView, ScheduleView, SummaryView } from "../../app/components/payments/payments-view";

// T14 stage 4 (S4-O3): the installment schedule card and the Owner/Admin entry form. Synthetic values only.

const REASON = "installment amounts not set (MNY-7)";
const UNSET: ScheduleView = { known: false, reason: REASON };
const inst = (kind: InstallmentView["kind"], amount: string, dueUpon: string, lien: InstallmentView["lienWaiver"], paid: string, isPaid: boolean): InstallmentView => ({
  kind, amount, dueUpon, dueOn: null, lienWaiver: lien, paid, isPaid: { known: true, value: isPaid },
});
const KNOWN: ScheduleView = {
  known: true, id: "s1", number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null,
  settingsVersion: "synthetic-v1", createdAt: "2026-01-01T00:00:00Z",
  installments: [
    inst("deposit", "925.00", "Signing", "none", "925.00", true),
    inst("progress", "2775.00", "Tear-off complete", "progress", "0.00", false),
    inst("final", "5550.00", "Completion", "final", "0.00", false),
  ],
};
const summary = (known: boolean): SummaryView => {
  const per = (a: string, paid: string) => ({ amount: known ? { known: true as const, value: a } : { known: false as const, reason: REASON }, paid, isPaid: { known: false as const, reason: REASON } });
  return {
    contract: "9250.00", collected: "925.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00",
    simulated: "0.00", invoiced: "0.00", receivable: "0.00", outstanding: "0.00", overpaid: "0.00",
    remainingNotInvoiced: { known: false, reason: REASON }, payout: { known: false, reason: "manual" },
    perInstallment: { deposit: per("925.00", "0.00"), progress: per("2775.00", "0.00"), final: per("5550.00", "0.00") },
  };
};
const noop = () => undefined;
const card = (o: Partial<Parameters<typeof ScheduleCard>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(ScheduleCard, {
      agreementId: "a1", agreementState: "executed", schedule: UNSET, capNotice: "Deposit cap check is not set up", summary: summary(false),
      canManage: false, onDone: noop, onConflict: noop, ...o,
    }),
  );
const rows = (h: string) => h.match(/<tr[^>]*data-testid="installment-[a-z]+"[\s\S]*?<\/tr>/g) ?? [];

describe("ScheduleCard", () => {
  it("(a) unset shows unknown rows, the cap notice and no chip", () => {
    const h = card();
    const r = rows(h);
    expect(r).toHaveLength(3);
    for (const row of r) {
      expect(row).toContain("unknown");
      expect(row).toContain(REASON);
      expect(row).not.toContain("chip");
    }
    expect(r[0]).toMatch(/Signing|not set/);
    expect(h).toContain('data-testid="cap-notice"');
    expect(h).toContain("Deposit cap check is not set up");
  });
  it("(a2) unset: a $0.00 appears only in the paid cell, never as an amount", () => {
    for (const row of rows(card())) {
      const cells = row.match(/<td[\s\S]*?<\/td>/g) ?? [];
      expect(cells[0]).not.toContain("$0.00");
    }
  });
  it("(b) known shows amounts, paid text, chips and cap check", () => {
    const h = card({ schedule: KNOWN, summary: summary(true), capNotice: null });
    for (const t of ["$925.00", "$2,775.00", "$5,550.00", "Signing", "paid in full"]) expect(h).toContain(t);
    const [d, p, f] = rows(h);
    const chip = "Lien waiver: to be attached - pending counsel";
    expect(d).not.toContain(chip);
    expect(p).toContain(chip);
    expect(f).toContain(chip);
    expect(h).toMatch(/data-testid="cap-check"[^>]*>[\s\S]*Deposit cap not checked \(MNY-7 not set\)/);
    expect(h).not.toContain("cap-notice");
  });
  it("(c) manager form on executed agreements", () => {
    const h = card({ canManage: true });
    expect(h).toContain('aria-label="Enter the installment schedule"');
    expect(h.match(/inputmode="decimal"/gi) ?? []).toHaveLength(3);
    for (const k of ["deposit", "progress", "final"]) {
      for (const s of ["amount", "upon", "on"]) {
        expect(h).toContain(`id="sched-${k}-${s}"`);
        expect(h).toContain(`for="sched-${k}-${s}"`);
      }
    }
    expect(h).toContain("Enter the schedule");
    expect(h).toContain("Save the schedule");
    for (const m of h.match(/<input[^>]*id="sched-[a-z]+-amount"[^>]*>/g) ?? []) expect(m).not.toContain("value=");
    const k = card({ canManage: true, schedule: KNOWN, summary: summary(true) });
    expect(k).toContain("Replace the schedule");
    expect(k).toContain("A schedule can be replaced only until its first invoice.");
  });
  it("(d) no form without manage or when cancelled", () => {
    expect(card({ canManage: false })).not.toContain("<form");
    expect(card({ canManage: true, agreementState: "cancelled" })).not.toContain("<form");
  });
});
