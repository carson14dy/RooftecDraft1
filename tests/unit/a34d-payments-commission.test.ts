import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput } from "../../app/pages/project/payments/bag";
import type { BalanceBody, PageData } from "../../app/pages/project/payments/data";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Payments";

// A34d1, ticket 3: the read-only Commission card, from GET /api/projects/:id/commission (the seller's own lines, or the Owner's or an Admin's with the working).
// Synthetic data only. Approve, pay-out and refresh stay on the People page.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const maybe = <T>(v: T) => ({ known: true as const, value: v });
const LEVELS = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const per = { amount: maybe("3000.00"), paid: "0.00", credited: "0.00", isPaid: maybe(false) };
const inst = (kind: string, amount: string) => ({ kind, amount, dueUpon: "x", dueOn: null, lienWaiver: "none", paid: "0.00", isPaid: maybe(false) });
const schedule = { known: true, id: id(40), number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null, settingsVersion: "v1", createdAt: "2026-12-01T16:00:00Z",
  installments: [inst("deposit", "3000.00"), inst("progress", "3000.00"), inst("final", "3250.00")] };
const summary = { contract: "9250.00", collected: "0.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00", simulated: "0.00", invoiced: "0.00", credited: "0.00", receivable: "0.00", outstanding: "9250.00", overpaid: "0.00",
  remainingNotInvoiced: maybe("9250.00"), payout: { known: false, reason: "manual ledger: no payout" }, perInstallment: { deposit: per, progress: per, final: per } };
const payments = (executed = true): Body => ({
  agreement: executed ? { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null } : null, can: { manage: true }, capNotice: null, schedule, summary,
  events: [], waiting: [], conflicts: [], documents: [], refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien: { workDays: [], lastWorkDay: { known: false, reason: "no work day" }, lienDeadline: { known: false, reason: "no work day" }, lienDeadlineLabel: "provisional - counsel" },
}) as never;

const UNKNOWN = "unknown: this job's costs are not complete";
const line = (n: number, o: Record<string, unknown> = {}) => ({
  id: id(n), projectId: JOB, kind: "payment", installment: "deposit", leadType: "company", rate: "12", amount: { known: false, reason: "this job's costs are not complete", text: UNKNOWN }, state: "earned", nettedAgainst: null,
  payable: { known: false, reason: "this job's costs are not complete", text: UNKNOWN }, ...o,
});
const working = { payment: "3000.00", contract: "9250.00", profit: { known: false, reason: "this job's costs are not complete", text: UNKNOWN }, profitSource: "estimate", ratePct: "120000", clearedOn: "2026-12-04" };
const ownerLine = (n: number, o: Record<string, unknown> = {}) => ({ ...line(n, o), person: { userId: "u-sales", name: "Rene Seller" }, reversesLineId: null, working: (o.working as object) ?? working, createdAt: "2026-12-04T16:00:00Z", approvedAt: null, approvedBy: null, paidOutAt: null, paidOutBy: null, payableCents: null });
const sellerBody = (lines: unknown[]) => ({ commission: { leadType: "company", lines, carry: "$0.00" } });
const ownerBody = (lines: unknown[], seller: unknown = { userId: "u-sales", name: "Rene Seller" }) => ({ commission: { seller, leadType: "found", leadTypeHistory: [], lines, carryByPerson: [] } });

const ownerData = (commission: unknown): PageData => ({ head, overview: "denied", payments: payments(), agreement: { project: { id: JOB }, can: { manage: true }, contacts: [] }, deliveries: { deliveries: [] }, balance: "skipped", levels: LEVELS, commission }) as never;
const sched: BalanceBody = { balance: { word: "Outstanding" }, schedule: { known: true, installments: [{ kind: "deposit", amount: "3000.00", dueUpon: "Signed agreement", dueOn: null }, { kind: "progress", amount: "3000.00", dueUpon: "Material delivery", dueOn: null }, { kind: "final", amount: "3250.00", dueUpon: "Completion", dueOn: null }] } };
const otherData = (commission: unknown): PageData => ({ head, overview: "denied", payments: "skipped", agreement: "skipped", deliveries: "skipped", balance: sched, levels: LEVELS, commission }) as never;
const bag = (d: PageData, role: PaymentsInput["role"]) => paymentsBag({ jobId: JOB, role, data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS });
const html = (b: Record<string, unknown>) => (renderToStaticMarkup(Page(b as never)) + renderToStaticMarkup(PageAfter(b as never))).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
type Com = { on: boolean; title: string; lead: string; rows: Array<{ t: string }>; has: boolean; none: boolean };
const com = (b: Record<string, unknown>) => b.pgCom as Com;

describe("the Commission card, the seller", () => {
  const two = [line(1), line(2, { kind: "reversal", installment: "deposit", amount: { known: true, dollars: "-120.00" } })];
  it("draws the installment, lead type and rate, amount and state, the amount unknown in the server's words", () => {
    const b = bag(otherData(sellerBody([line(1)])), "estimator");
    expect(com(b)).toMatchObject({ on: true, title: "Your commission on this job", has: true, none: false });
    expect(com(b).lead).toBe("Company lead");
    expect(com(b).rows.map((r) => r.t)).toEqual([`Deposit · Company lead · 12% · ${UNKNOWN} · Earned`]);
    const h = html(b);
    expect(h).toContain("Your commission on this job");
    expect(h).toContain(UNKNOWN);
    // The design gives the seller no Approve control at all.
    expect(h).not.toContain("Approve");
  });

  it("holds a known amount as dollars, a reversing line and the closeout adjustment", () => {
    const b = bag(otherData(sellerBody([line(1, { amount: { known: true, dollars: "360.00" }, state: "approved" }), ...two.slice(1), line(3, { kind: "closeout_adjustment", installment: null, rate: null, amount: { known: true, dollars: "20.00" } })])), "estimator");
    expect(com(b).rows.map((r) => r.t)).toEqual([
      "Deposit · Company lead · 12% · $360.00 · Approved",
      "Reversal of deposit · Company lead · 12% · −$120.00 · Earned",
      "Closeout adjustment · Company lead · $20.00 · Earned",
    ]);
  });

  it("with no line yet says the design's first-use sentence, from a read that came back empty", () => {
    const b = bag(otherData(sellerBody([])), "estimator");
    expect(com(b)).toMatchObject({ on: true, has: false, none: true });
    expect(html(b)).toContain("No payment has cleared yet.");
  });

  it("draws no profit, cost, received amount or clearing date, even if the answer carried them", () => {
    const leaky = { ...line(1), working: { ...working, payment: "$1,234.56", contract: "$8,765.43" }, profit: "999.00", payment: "$1,234.56", clearedOn: "2026-12-04", cost: "1.00" };
    const b = bag(otherData(sellerBody([leaky])), "estimator");
    const h = html(b);
    for (const bad of ["1,234.56", "8,765.43", "999", "Dec 4", "2026-12-04", "cleared", "profit", "Profit"]) expect(h.replace("this job’s profit", ""), bad).not.toContain(bad);
    expect(JSON.stringify(com(b))).not.toMatch(/1,234|999|2026-12-04|cleared/);
  });

  it("a job that is not theirs (denied), a failed read or a read still loading draws no card, and never says none", () => {
    for (const c of ["denied", "unavailable", "missing", "loading", "skipped", undefined]) {
      const b = bag(otherData(c), "estimator");
      expect(com(b).on, String(c)).toBe(false);
      expect(html(b), String(c)).not.toContain("No payment has cleared yet");
      expect(html(b), String(c)).not.toContain("Commission");
    }
  });
});

describe("the Commission card, the Owner or an Admin", () => {
  it("names the seller and the lead type, with the payment, its clearing day, the rate and the state, the amount unknown in the server's words", () => {
    const b = bag(ownerData(ownerBody([ownerLine(1)])), "owner_admin");
    expect(com(b)).toMatchObject({ on: true, title: "Rene Seller’s commission on this job", lead: "Found by the rep", has: true });
    expect(com(b).rows.map((r) => r.t)).toEqual([`Deposit · $3,000.00 · cleared Dec 4, 2026 · 12% · ${UNKNOWN} · Earned`]);
    const h = html(b);
    expect(h).toContain("Rene Seller’s commission on this job");
    expect(h).toContain("The amount is unknown.");
    expect(renderToStaticMarkup(PageAfter(b as never)) + renderToStaticMarkup(Page(b as never))).toMatch(/<button[^>]*disabled[^>]*>Approve/);
  });

  it("an entered payment with no clearing day says so", () => {
    const b = bag(ownerData(ownerBody([ownerLine(1, { working: { ...working, clearedOn: null } })])), "owner_admin");
    expect(com(b).rows[0]!.t).toContain("date not entered");
  });

  it("the costs-not-complete profit line draws only while the profit is unknown, and Approve's reason only while an amount is unknown", () => {
    const profitKnown = { ...working, profit: { known: true, dollars: "2500.00" } };
    const known = { amount: { known: true, dollars: "360.00" }, working: profitKnown };
    const allKnown = bag(ownerData(ownerBody([ownerLine(1, known), ownerLine(2, known)])), "owner_admin");
    expect(com(allKnown)).toMatchObject({ on: true, profit: false, why: "" });
    const h = html(allKnown);
    expect(h).toContain("Rene Seller");
    expect(h).toContain("$360.00");
    for (const text of ["Profit on the approved estimate", "The amount is unknown"]) expect(h, text).not.toContain(text);
    expect(renderToStaticMarkup(PageAfter(allKnown as never)) + renderToStaticMarkup(Page(allKnown as never))).toMatch(/<button[^>]*disabled[^>]*>Approve/);
    const one = bag(ownerData(ownerBody([ownerLine(1, known), ownerLine(2)])), "owner_admin");
    expect(com(one)).toMatchObject({ on: true, profit: true, why: "The amount is unknown." });
    expect(html(one)).toContain("Profit on the approved estimate: unknown");
    expect(html(one)).toContain("The amount is unknown.");
    // An amount unknown for another reason (a rate not set) while the profit is known: Approve's reason, but never "costs are not complete".
    const rateUnset = bag(ownerData(ownerBody([ownerLine(1, { amount: { known: false, reason: "no rate is set", text: "unknown: no rate is set" }, working: profitKnown })])), "owner_admin");
    expect(com(rateUnset)).toMatchObject({ on: true, profit: false, why: "The amount is unknown." });
    expect(html(rateUnset)).not.toContain("Profit on the approved estimate");
    // No line yet: no amount is unknown, so nothing is claimed.
    expect(com(bag(ownerData(ownerBody([])), "owner_admin"))).toMatchObject({ on: true, profit: false, why: "" });
  });

  it("the seller's card is unaffected: drawn with known amounts, with no profit sentence", () => {
    const b = bag(otherData(sellerBody([line(1, { amount: { known: true, dollars: "360.00" } })])), "estimator");
    expect(com(b).on).toBe(true);
    expect(html(b)).not.toContain("Profit on the approved estimate");
  });

  it("a failed or denied read hides the card and never says none; no seller and no line draws no card", () => {
    for (const c of ["denied", "unavailable", "missing", "loading", "skipped", undefined]) {
      const b = bag(ownerData(c), "owner_admin");
      expect(com(b).on, String(c)).toBe(false);
      expect(html(b), String(c)).not.toContain("No payment has cleared yet");
    }
    expect(com(bag(ownerData(ownerBody([], null)), "owner_admin")).on).toBe(false);
  });

  it("draws nothing before the agreement is executed", () => {
    const d = { ...ownerData(ownerBody([])), payments: payments(false) } as PageData;
    expect(com(bag(d, "owner_admin")).on).toBe(false);
  });
});

describe("the Commission card, every other role", () => {
  it("the Project manager and the General contractor never draw it, whatever the data holds", () => {
    for (const role of ["project_manager", "general_contractor"] as const) {
      const b = bag(otherData(sellerBody([line(1)])), role);
      expect(com(b).on, role).toBe(false);
      expect(html(b), role).not.toContain("Commission");
    }
  });
});

// The lines as server/commission.ts writes them (salesView and ownerView): dollars are plain text with no sign ("144.00", "-120.00", as tests/integration/a15b-commission.test.ts reads them),
// a reversing line (made when a payment is refunded) carries the refunded payment and the refund day as its working, and the closeout adjustment (one per job, made when the job closes)
// has no installment, no payment and no clearing day, but the rate in force.
const money = (dollars: string) => ({ known: true as const, dollars });
const realSales = (n: number, o: Record<string, unknown>) => ({ id: id(n), projectId: JOB, leadType: "company", state: "earned", nettedAgainst: null, payable: money("0.00"), ...o });
const realOwner = (n: number, o: Record<string, unknown>, w: Record<string, unknown>) => ({
  ...realSales(n, o), person: { userId: "u-sales", name: "Rene Seller" }, reversesLineId: null,
  working: { payment: null, contract: "9250.00", profit: { known: true, dollars: "1500.00" }, profitSource: "estimate", ratePct: "120000", clearedOn: null, ...w },
  createdAt: "2026-12-04T16:00:00.000Z", approvedAt: null, approvedBy: null, paidOutAt: null, paidOutBy: null, payableCents: null,
});
const REVERSAL = { kind: "reversal", installment: "deposit", rate: "12", amount: money("-120.00"), nettedAgainst: "120.00" };
const CLOSEOUT = { kind: "closeout_adjustment", installment: null, rate: "12", amount: money("20.00") };

describe("the Commission card on the server's real lines: a reversing line and the closeout adjustment", () => {
  it("the seller reads the payment line, the reversing line (negative) and the closeout adjustment, each with the dollar sign added", () => {
    const b = bag(otherData(sellerBody([
      realSales(1, { kind: "payment", installment: "deposit", rate: "12", amount: money("360.00"), state: "approved" }),
      realSales(2, REVERSAL),
      realSales(3, CLOSEOUT),
    ])), "estimator");
    expect(com(b).rows.map((r) => r.t)).toEqual([
      "Deposit · Company lead · 12% · $360.00 · Approved",
      "Reversal of deposit · Company lead · 12% · −$120.00 · Earned",
      "Closeout adjustment · Company lead · 12% · $20.00 · Earned",
    ]);
    // Nothing of the netting or the working is drawn for the seller.
    expect(html(b)).not.toContain("120.00 netted");
    expect(JSON.stringify(com(b))).not.toMatch(/9,?250|1,?500|cleared/);
  });

  it("the Owner reads the same lines with the working: the refunded payment and the refund day on the reversing line, and neither on the closeout adjustment", () => {
    const b = bag(ownerData(ownerBody([
      realOwner(1, { kind: "payment", installment: "deposit", rate: "12", amount: { known: false, reason: "this job's costs are not complete", text: UNKNOWN } }, { payment: "3000.00", profit: { known: false, reason: "x", text: UNKNOWN }, clearedOn: "2026-12-04" }),
      realOwner(2, REVERSAL, { payment: "1000.00", clearedOn: "2026-12-08" }),
      realOwner(3, CLOSEOUT, {}),
    ])), "owner_admin");
    expect(com(b)).toMatchObject({ on: true, owner: true, has: true });
    expect(com(b).rows.map((r) => r.t)).toEqual([
      `Deposit · $3,000.00 · cleared Dec 4, 2026 · 12% · ${UNKNOWN} · Earned`,
      "Reversal of deposit · $1,000.00 · cleared Dec 8, 2026 · 12% · −$120.00 · Earned",
      "Closeout adjustment · 12% · $20.00 · Earned",
    ]);
    expect(html(b)).toContain("Closeout adjustment");
  });

  it("a closeout adjustment whose amount is unknown keeps the server's own words, and a closeout with a rate not set draws no percent", () => {
    const b = bag(otherData(sellerBody([realSales(3, { ...CLOSEOUT, rate: null, amount: { known: false, reason: "this job's costs are not complete", text: UNKNOWN } })])), "estimator");
    expect(com(b).rows.map((r) => r.t)).toEqual([`Closeout adjustment · Company lead · ${UNKNOWN} · Earned`]);
  });
});
