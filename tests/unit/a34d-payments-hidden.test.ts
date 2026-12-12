import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput } from "../../app/pages/project/payments/bag";
import type { PageData } from "../../app/pages/project/payments/data";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Payments";

// A34d1, ticket 6: controls with no server route stay out of the HTML, on the Owner's full page with data that would show every card. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const maybe = <T>(v: T) => ({ known: true as const, value: v });
const LEVELS = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const inst = (kind: string, amount: string) => ({ kind, amount, dueUpon: "x", dueOn: null, lienWaiver: "none", paid: "0.00", isPaid: maybe(false) });
const schedule = { known: true, id: id(40), number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null, settingsVersion: "v1", createdAt: "2026-12-01T16:00:00Z",
  installments: [inst("deposit", "3000.00"), inst("progress", "3000.00"), inst("final", "3250.00")] };
const per = { amount: maybe("3000.00"), paid: "0.00", credited: "0.00", isPaid: maybe(false) };
const summary = { contract: "9250.00", collected: "0.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00", simulated: "0.00", invoiced: "3000.00", credited: "0.00", receivable: "3000.00", outstanding: "9250.00", overpaid: "0.00",
  remainingNotInvoiced: maybe("6250.00"), payout: { known: false, reason: "manual ledger: no payout" }, perInstallment: { deposit: per, progress: per, final: per } };
const lien = { workDays: [
  { id: id(60), day: "2026-12-03", note: null, kind: "work", correctsId: null, proposedBy: null },
  { id: id(61), day: "2026-12-04", note: "from the crew lead", kind: "work", correctsId: null, proposedBy: "gc", status: "proposed", proposed: true },
], lastWorkDay: { known: true, value: "2026-12-03" }, lienDeadline: { known: false, reason: "not set" }, lienDeadlineLabel: "Lien deadline (provisional)" };
const body = {
  agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: null, schedule, summary,
  events: [{ id: id(1), kind: "pending", amount: "3000.00", installment: "progress", relatesTo: null, payerType: "homeowner", payerContactId: null, occurredOn: "2026-12-02", tender: "check", reference: "4502", mode: "manual", modeLabel: "Manual",
    recorded: { userId: "u1", name: "Wren Tester", at: "2026-12-02T18:00:00Z" } }],
  waiting: [{ inboundId: id(70), kind: "settled", amount: "100.00", reason: "waiting_for_entry", detail: null, mode: "manual", receivedAt: "2026-12-02T18:00:00Z" }], conflicts: [],
  documents: [{ id: id(80), kind: "invoice", schema: "x", installment: "progress", issuedOn: "2026-12-03", contract: "9250.00", paidToDate: null, dueNow: "3000.00", amount: "3000.00", credited: null, number: null, numberUnknownReason: "x",
    paymentEventId: null, correctsDocumentId: null, sha256: "ab12cd34" + "0".repeat(56), byteSize: 10, createdAt: "2026-12-03T10:00:00Z", pdfUrl: "/x.pdf",
    send: { email: { recipients: [{ projectContactId: id(60), contactPointId: id(61), name: "Payments Example" }] } } }],
  refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien, reminder: { nextDay: null },
} as unknown as Body;
const data = { head, overview: "denied", payments: body, agreement: { project: { id: JOB }, can: { manage: true }, contacts: [] }, deliveries: { deliveries: [] }, balance: "skipped", levels: LEVELS } as unknown as PageData;
const input: PaymentsInput = { jobId: JOB, role: "owner_admin", data, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS };

describe("controls with no server route are not drawn", () => {
  const b = paymentsBag(input) as Record<string, unknown>;
  const html = renderToStaticMarkup(Page(b as never)) + renderToStaticMarkup(PageAfter(b as never));

  it("the page does draw its cards on this data", () => {
    expect(html).toContain("Waiting entries");
    expect(html).toContain("Work days and lien deadline");
    expect(html).toContain("Payment reminder");
  });

  it("claim details, its papers, the proposed day's Accept and Return, the reminder skip and the pay link are absent", () => {
    for (const key of ["pgClaimOpen", "pgClaimSave", "pgPaperAdd", "pgRemSkip", "pgLinkSend", "pgPayOpen"]) expect(typeof b[key], key).toBe("function");
    expect(b.pgCl).toMatchObject({ on: false });
    expect(b.pgCanPay).toBe(false);
    expect(b.pgWd).toMatchObject({ prop: false });
    for (const text of ["Claim details", "Add a paper", "Accept", "Return…", "Skip", "Pay now", "Send a pay link", "Card number", "Card"]) expect(html, text).not.toContain(text);
    expect(html).not.toContain("pg-cl-paper");
  });
});
