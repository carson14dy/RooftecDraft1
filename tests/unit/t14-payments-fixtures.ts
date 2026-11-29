// Synthetic Payments fixtures shared by the T14 screen tests (FX09-style values; no real data).
import type { ContactView } from "../../app/components/agreement/view";
import type {
  EventView,
  InboundView,
  LienView,
  PaymentDocumentView,
  PaymentsData,
  ScheduleView,
  SummaryView,
} from "../../app/components/payments/payments-view";

export const OWNER_CONTACT_ID = "11111111-1111-4111-8111-111111111111";
export const TENANT_CONTACT_ID = "22222222-2222-4222-8222-222222222222";
export const AGREEMENT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const EVENT_IDS = {
  deposit: "e0000001-0000-4000-8000-000000000001",
  progress: "e0000002-0000-4000-8000-000000000002",
  held: "e0000003-0000-4000-8000-000000000003",
  simulated: "e0000004-0000-4000-8000-000000000004",
} as const;
export const DOC_IDS = {
  receipt: "d0000001-0000-4000-8000-000000000001",
  invoice: "d0000002-0000-4000-8000-000000000002",
} as const;
const USER_ID = "99999999-9999-4999-8999-999999999999";

export const contacts: ContactView[] = [
  { projectContactId: OWNER_CONTACT_ID, contactId: "c0000001-0000-4000-8000-000000000001", role: "owner", name: "Pat Example", points: [], eRecords: { sms: null, email: null } },
  { projectContactId: TENANT_CONTACT_ID, contactId: "c0000002-0000-4000-8000-000000000002", role: "tenant", name: "Terry Tenant", points: [], eRecords: { sms: null, email: null } },
];

const recorded = { userId: USER_ID, name: "Casey Admin", at: "2026-11-02T15:00:00.000Z" };

export function events(): EventView[] {
  return [
    { id: EVENT_IDS.deposit, kind: "settled", amount: "925.00", installment: "deposit", relatesTo: null, payerType: "homeowner", payerContactId: OWNER_CONTACT_ID, occurredOn: "2026-11-02", tender: "check", reference: "1234", mode: "manual", modeLabel: "Manual", recorded },
    { id: EVENT_IDS.progress, kind: "pending", amount: "2775.00", installment: "progress", relatesTo: null, payerType: "homeowner", payerContactId: OWNER_CONTACT_ID, occurredOn: "2026-11-05", tender: null, reference: null, mode: "manual", modeLabel: "Manual", recorded },
    { id: EVENT_IDS.held, kind: "held_by_mortgagee", amount: "500.00", installment: "final", relatesTo: null, payerType: "mortgagee", payerContactId: null, occurredOn: "2026-11-06", tender: null, reference: null, mode: "manual", modeLabel: "Manual", recorded },
    { id: EVENT_IDS.simulated, kind: "settled", amount: "10.00", installment: "deposit", relatesTo: null, payerType: "homeowner", payerContactId: null, occurredOn: "2026-11-06", tender: null, reference: null, mode: "simulated", modeLabel: "Simulated - not money", recorded },
  ];
}

export function documents(): PaymentDocumentView[] {
  const base = { schema: "payment-document/1", number: null, numberUnknownReason: "NUM-1 format unset", correctsDocumentId: null, sha256: "0".repeat(64), byteSize: 2048, createdAt: "2026-11-06T16:00:00.000Z" } as const;
  return [
    { ...base, id: DOC_IDS.receipt, kind: "receipt", installment: "deposit", issuedOn: "2026-11-02", contract: "9250.00", paidToDate: "925.00", dueNow: null, amount: "925.00", credited: null, paymentEventId: EVENT_IDS.deposit, pdfUrl: `/api/payment-documents/${DOC_IDS.receipt}/pdf` },
    { ...base, id: DOC_IDS.invoice, kind: "invoice", installment: "progress", issuedOn: "2026-11-06", contract: "9250.00", paidToDate: "925.00", dueNow: "2775.00", amount: null, credited: "0.00", paymentEventId: null, pdfUrl: `/api/payment-documents/${DOC_IDS.invoice}/pdf` },
  ];
}

export function summary(overrides: Partial<SummaryView> = {}): SummaryView {
  return {
    contract: "9250.00",
    collected: "925.00",
    pending: "2775.00",
    failed: "0.00",
    heldByMortgagee: "500.00",
    refunded: "0.00",
    reversed: "0.00",
    simulated: "10.00",
    invoiced: "3700.00",
    receivable: "2775.00",
    outstanding: "8325.00",
    overpaid: "0.00",
    remainingNotInvoiced: { known: true, value: "5550.00" },
    payout: { known: false, reason: "no payment provider: MNY-8 off" },
    perInstallment: {
      deposit: { amount: { known: true, value: "925.00" }, paid: "925.00", isPaid: { known: true, value: true } },
      progress: { amount: { known: true, value: "2775.00" }, paid: "0.00", isPaid: { known: true, value: false } },
      final: { amount: { known: true, value: "5550.00" }, paid: "0.00", isPaid: { known: true, value: false } },
    },
    ...overrides,
  };
}

export function knownSchedule(): ScheduleView {
  return {
    known: true,
    id: "b0000001-0000-4000-8000-000000000001",
    number: 1,
    supersedesId: null,
    contract: "9250.00",
    capCheck: "not_checked_mny7_unset",
    depositRule: { rule: "unset" },
    settingsVersion: "synthetic-1",
    createdAt: "2026-11-01T15:00:00.000Z",
    installments: [
      { kind: "deposit", amount: "925.00", dueUpon: "Signing", dueOn: null, lienWaiver: "none", paid: "925.00", isPaid: { known: true, value: true } },
      { kind: "progress", amount: "2775.00", dueUpon: "Tear-off complete", dueOn: null, lienWaiver: "progress", paid: "0.00", isPaid: { known: true, value: false } },
      { kind: "final", amount: "5550.00", dueUpon: "Completion", dueOn: null, lienWaiver: "final", paid: "0.00", isPaid: { known: true, value: false } },
    ],
  };
}

export function unsetSchedule(): ScheduleView {
  return { known: false, reason: "installment amounts not set (MNY-7)" };
}

export function waiting(): InboundView[] {
  return [{ inboundId: "f0000001-0000-4000-8000-000000000001", source: "manual", eventId: "evt-wait-1", mode: "manual", kind: "settled", amount: "2775.00", receivedAt: "2026-11-06T17:00:00.000Z", receivedBy: USER_ID, conflictsWith: null, reason: "related_event", detail: null }];
}

export function conflicts(): InboundView[] {
  return [{ inboundId: "f0000002-0000-4000-8000-000000000002", source: "manual", eventId: "evt-conflict-1", mode: "manual", kind: "settled", amount: "925.00", receivedAt: "2026-11-06T18:00:00.000Z", receivedBy: USER_ID, conflictsWith: "f0000001-0000-4000-8000-000000000001", reason: "conflict: needs reconciliation", detail: null }];
}

export function lien(known: boolean): LienView {
  const entered = { userId: USER_ID, name: "Casey Admin", at: "2026-11-04T15:00:00.000Z" };
  const workDays = [
    { id: "w0000001-0000-4000-8000-000000000001", day: "2026-11-03", correctsId: null, note: "tear-off", superseded: true, entered },
    { id: "w0000002-0000-4000-8000-000000000002", day: "2026-11-04", correctsId: "w0000001-0000-4000-8000-000000000001", note: "date corrected", superseded: false, entered },
  ];
  const reason = "lien days not yet accepted in Settings (CLK-9)";
  return known
    ? { workDays, lastWorkDay: { known: true, value: "2026-11-04" }, lienDeadline: { known: true, value: "2027-03-02" }, lienDeadlineLabel: "provisional - counsel" }
    : { workDays, lastWorkDay: { known: true, value: "2026-11-04" }, lienDeadline: { known: false, reason }, lienDeadlineLabel: reason };
}

export function paymentsData(overrides: Partial<Extract<PaymentsData, { agreement: { id: string } }>> = {}): PaymentsData {
  return {
    agreement: { id: AGREEMENT_ID, state: "executed", executedAt: "2026-11-01T15:00:00.000Z", refundDueBy: null },
    can: { manage: true },
    capNotice: "Deposit cap not checked: installment amounts, milestones and due dates are not set (MNY-7)",
    schedule: knownSchedule(),
    summary: summary(),
    events: events(),
    waiting: [],
    conflicts: [],
    documents: documents(),
    refund: { owed: { known: false, reason: "not cancelled" }, dueBy: { known: false, reason: "refund due day not recorded" } },
    lien: lien(false),
    ...overrides,
  };
}

export function noAgreement(): PaymentsData {
  return { agreement: null, reason: "no executed agreement on this project", can: { manage: true } };
}
