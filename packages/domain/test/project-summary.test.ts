import { describe, expect, it } from "vitest";

import { type LedgerEvent, ledgerSummary } from "../src/payments";
import { type SummaryFact, type SummaryInput, projectSummary } from "../src/project-summary";
import { known, unknown } from "../src/unknown";

// T15 CG13: the project summary. Money needs payment.read; every exception names an owner and next action.

const ev = (e: Partial<LedgerEvent> & Pick<LedgerEvent, "id" | "kind" | "amount">): LedgerEvent => ({
  installment: null,
  relatesTo: null,
  mode: "manual",
  payer: "homeowner",
  ...e,
});
const events: LedgerEvent[] = [
  ev({ id: "s1", kind: "settled", amount: 300000n, installment: "deposit" }),
  ev({ id: "s2", kind: "settled", amount: 400000n, installment: "progress" }),
  ev({ id: "r1", kind: "refund", amount: 50000n, relatesTo: "s2" }),
];
const ledger = (over: object = {}) =>
  ledgerSummary({
    contract: 1120000n,
    installments: known({ deposit: 300000n, progress: 400000n, final: 420000n }),
    invoicedThrough: "deposit",
    invoicedDue: 0n,
    credits: 0n,
    installmentCredits: { deposit: 0n, progress: 0n, final: 0n },
    events,
    ...over,
  });

const facts: SummaryFact[] = [
  { line: "Crew assigned", status: "ready", code: "crew", nextAction: null, source: null },
  { line: "Material ordered", status: "not_ready", code: "material_order", nextAction: { who: "estimator", action: "Place the material order" }, source: { table: "material_order", id: "m1" } },
  { line: "Permit on file", status: "unknown", code: "permit", constantId: "CLK-9", nextAction: { who: "owner_admin", action: "Enter the permit number" }, source: null },
];
const base = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  viewer: { paymentRead: true },
  scope: { versionId: "v1", number: 2, changeOrderNumbers: [1], sections: ["Main house"] },
  readiness: { facts, signoff: null, staleLines: [] },
  money: { agreementId: "a1", scheduleId: "sch1", summary: ledger() },
  ...over,
});

describe("project summary", () => {
  it("owner view: money with sources", () => {
    const s = projectSummary(base());
    expect(s.scope).toEqual({ value: { number: 2, changeOrderNumbers: [1], sections: ["Main house"] }, source: { table: "estimate_version", id: "v1" } });
    expect(s.readiness).toEqual({ ready: false, blockers: 2, signedOff: false, changedSinceSignoff: [], source: null });
    expect(s.money!.contract).toEqual({ value: 1120000n, source: { table: "agreement", id: "a1" } });
    expect(s.money!.invoiced).toEqual({ value: 300000n, source: { table: "payment_document", id: "a1" } });
    expect(s.money!.collected).toEqual({ value: 650000n, source: { table: "payment_event", id: "a1" } });
    expect(s.money!.receivable).toEqual({ value: 0n, source: { table: "payment_document", id: "a1" } });
    expect(s.money!.remainingNotInvoiced).toEqual({ value: known(470000n), source: { table: "payment_schedule", id: "sch1" } });
    expect(s.exceptions).toEqual([
      { what: "Readiness: Material ordered", code: "material_order", owner: "estimator", nextAction: "Place the material order", source: { table: "material_order", id: "m1" } },
      { what: "Readiness: Permit on file", code: "permit", owner: "owner_admin", nextAction: "Enter the permit number", source: null },
    ]);
  });

  it("schedule id falls back to the agreement id", () => {
    const s = projectSummary(base({ money: { agreementId: "a1", scheduleId: null, summary: ledger() } }));
    expect(s.money!.remainingNotInvoiced.source).toEqual({ table: "agreement", id: "a1" });
  });

  it("PM view: no money key, no bigint, no money exceptions", () => {
    const s = projectSummary(base({ viewer: { paymentRead: false }, money: { agreementId: "a1", scheduleId: null, summary: ledger({ invoicedThrough: "progress" }) } }));
    expect("money" in s).toBe(false);
    expect(() => JSON.stringify(s)).not.toThrow();
    expect(s.exceptions.map((e) => e.code)).toEqual(["material_order", "permit"]);
  });

  it("a ready project with no money block has no exceptions", () => {
    const s = projectSummary(base({ money: null, readiness: { facts: [facts[0]!], signoff: null, staleLines: [] } }));
    expect(s.readiness.ready).toBe(true);
    expect("money" in s).toBe(false);
    expect(s.exceptions).toEqual([]);
  });

  it("signed off with stale lines", () => {
    const signoff = { id: "so1", at: "2026-05-01T10:00:00Z", by: "u1", versionNumber: 2 };
    const s = projectSummary(base({ readiness: { facts: [facts[0]!], signoff, staleLines: ["crew"] } }));
    expect(s.readiness).toEqual({ ready: true, blockers: 0, signedOff: true, changedSinceSignoff: ["crew"], source: { table: "readiness_signoff", id: "so1" } });
    expect(s.exceptions).toEqual([
      { what: "Changed since sign-off: crew", code: "changed_since_signoff", owner: "owner_admin", nextAction: "Re-check crew and sign again", source: { table: "readiness_signoff", id: "so1" } },
    ]);
    const unsigned = projectSummary(base({ readiness: { facts: [facts[0]!], signoff: null, staleLines: ["crew"] } }));
    expect(unsigned.readiness.changedSinceSignoff).toEqual([]);
    expect(unsigned.exceptions).toEqual([]);
  });

  it("money exceptions for the owner only", () => {
    const due = projectSummary(base({ readiness: { facts: [], signoff: null, staleLines: [] }, money: { agreementId: "a1", scheduleId: null, summary: ledger({ invoicedThrough: "progress", events: [events[0]!] }) } }));
    expect(due.exceptions).toEqual([{ what: "Receivable due", code: "receivable_due", owner: "owner_admin", nextAction: "Follow up the invoice due", source: { table: "payment_document", id: "a1" } }]);

    const unset = projectSummary(base({ readiness: { facts: [], signoff: null, staleLines: [] }, money: { agreementId: "a1", scheduleId: "sch1", summary: ledger({ installments: unknown("installment amounts not set (MNY-7)"), invoicedThrough: null, events: [] }) } }));
    expect(unset.exceptions).toEqual([{ what: "Installment amounts not set", code: "installments_unset", owner: "owner_admin", nextAction: "Set the installment amounts (MNY-7)", source: { table: "payment_schedule", id: "sch1" } }]);
    expect(unset.money!.remainingNotInvoiced.value.known).toBe(false);
    const pm = projectSummary(base({ viewer: { paymentRead: false }, readiness: { facts: [], signoff: null, staleLines: [] }, money: { agreementId: "a1", scheduleId: "sch1", summary: ledger({ installments: unknown("x"), invoicedThrough: null, events: [] }) } }));
    expect(pm.exceptions).toEqual([]);

    const held = projectSummary(base({ readiness: { facts: [], signoff: null, staleLines: [] }, money: { agreementId: "a1", scheduleId: null, summary: ledger({ events: [...events, ev({ id: "h1", kind: "held_by_mortgagee", amount: 1000n, installment: "final", payer: "mortgagee" })] }) } }));
    expect(held.exceptions.map((e) => [e.code, e.owner, e.nextAction])).toEqual([["held_by_mortgagee", "owner_admin", "Follow up the mortgage company"]]);
  });

  it("a not-ready fact with no next action throws", () => {
    const bad: SummaryFact = { line: "x", status: "not_ready", code: "x", nextAction: null, source: null };
    expect(() => projectSummary(base({ readiness: { facts: [bad], signoff: null, staleLines: [] } }))).toThrow(TypeError);
  });
});
