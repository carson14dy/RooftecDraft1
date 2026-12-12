import { describe, expect, it, vi } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput } from "../../app/pages/project/payments/bag";
import type { PageData } from "../../app/pages/project/payments/data";
import { planSheet } from "../../app/pages/project/payments/save";

// A34d1, ticket 4: payment reminders. The next reminder day is the server's word ("not set"); no 7, 21 or 45 days, no cap and no skip. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const maybe = <T>(v: T) => ({ known: true as const, value: v });
const LEVELS = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const inst = (kind: string, amount: string, isPaid: boolean) => ({ kind, amount, dueUpon: "x", dueOn: null, lienWaiver: "none", paid: isPaid ? amount : "0.00", isPaid: maybe(isPaid) });
const schedule = { known: true, id: id(40), number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null, settingsVersion: "v1", createdAt: "2026-12-01T16:00:00Z",
  installments: [inst("deposit", "3000.00", true), inst("progress", "3000.00", false), inst("final", "3250.00", false)] };
const per = (amount: string, isPaid: boolean) => ({ amount: maybe(amount), paid: isPaid ? amount : "0.00", credited: "0.00", isPaid: maybe(isPaid) });
const summary = { contract: "9250.00", collected: "3000.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00", simulated: "0.00", invoiced: "0.00", credited: "0.00", receivable: "0.00", outstanding: "0.00", overpaid: "0.00",
  remainingNotInvoiced: maybe("0.00"), payout: { known: false, reason: "manual ledger: no payout" }, perInstallment: { deposit: per("3000.00", true), progress: per("3000.00", false), final: per("3250.00", false) } };
const doc = (n: number, installment: string) => ({ id: id(n), kind: "invoice", schema: "x", installment, issuedOn: "2026-12-03", contract: "9250.00", paidToDate: null, dueNow: "3000.00", amount: "3000.00", credited: null, number: null, numberUnknownReason: "x",
  paymentEventId: null, correctsDocumentId: null, sha256: "ab12cd34" + "0".repeat(56), byteSize: 10, createdAt: "2026-12-03T10:00:00Z", pdfUrl: `/api/payment-documents/${id(n)}/pdf` });
const lien = { workDays: [], lastWorkDay: { known: false, reason: "no work day" }, lienDeadline: { known: false, reason: "no work day" }, lienDeadlineLabel: "Lien deadline (provisional)" };
const NOT_SET = { known: false, reason: "payment reminder days not set: the cadence has no signed constant" };
const full = (o: Record<string, unknown> = {}): Body => ({
  agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: null, schedule, summary, events: [], waiting: [], conflicts: [],
  documents: [doc(10, "deposit"), doc(11, "progress"), doc(12, "final")], refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien, reminder: { nextDay: NOT_SET }, ...o,
}) as never;
const contacts = [{ projectContactId: id(60), contactId: id(61), role: "owner", name: "Payments Example", points: [], eRecords: { sms: null, email: null } }];
const delivery = (n: number, status: string, docId: string) => ({ id: id(n), purpose: "payment_reminder", status, paymentDocumentId: docId, contactName: "Payments Example", created: null, approved: null, handed: null, sentAt: null });
const data = (payments: Body, deliveries: unknown[] = []): PageData => ({ head, overview: "denied", payments, agreement: { project: { id: JOB }, can: { manage: true }, contacts }, deliveries: { deliveries }, balance: "skipped", levels: LEVELS } as never);
const input = (d: PageData, over: Partial<PaymentsInput> = {}): PaymentsInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
type Row = { what: string; line: string; hasActs: boolean; acts: Array<{ label: string; aria: string; go: () => void }> };
const remRows = (b: Record<string, unknown>) => (b.pgHandRows as Row[]).filter((r) => r.what.startsWith("Payment reminder"));

describe("payment reminders on the Payments page", () => {
  it("read the next reminder day as the server says: not set, never 7, 21 or 45", () => {
    const b = paymentsBag(input(data(full())));
    const rows = remRows(b);
    expect(rows.map((r) => r.what)).toEqual(["Payment reminder · Progress", "Payment reminder · Final"]);
    for (const r of rows) {
      expect(r.line).not.toMatch(/\b(7|21|45)\b/);
    }
    // The next day is the job's, so it is said once, on the first row, and says so.
    expect(rows[0]!.line).toBe("Next reminder day for this job: not set. Handed over so far: 0.");
    expect(rows[1]!.line).toBe("Handed over so far: 0.");
    expect(b.pgHandNone).toBe(false);
    expect(JSON.stringify(remRows(b))).not.toMatch(/three|skip/i);
  });

  it("show a day the server has set, and count the reminders already handed", () => {
    const b = paymentsBag(input(data(full({ reminder: { nextDay: maybe("2026-12-17") } }), [delivery(70, "handed", id(11)), delivery(71, "draft", id(11)), delivery(72, "sent", id(12))])));
    const [progress, final] = remRows(b);
    expect(progress!.line).toBe("Next reminder day for this job: Dec 17, 2026. Handed over so far: 1.");
    expect(final!.line).toBe("Handed over so far: 1.");
  });

  it("count one reminder once, however many people it was handed to", () => {
    const by = (n: number, status: string, docId: string, at: string, contactName: string) => ({ ...delivery(n, status, docId), contactName, created: { userId: "u1", name: "Wren Tester", at } });
    const b = paymentsBag(input(data(full(), [
      by(70, "handed", id(11), "2026-12-05T15:00:00.123456Z", "Payments Example"), by(71, "handed", id(11), "2026-12-05T15:00:00.123456Z", "Second Owner"),
      by(72, "sent", id(11), "2026-12-09T15:00:00.000000Z", "Payments Example"), by(73, "draft", id(11), "2026-12-10T15:00:00.000000Z", "Payments Example"),
      by(74, "handed", id(12), "2026-12-05T15:00:00.123456Z", "Payments Example"), by(75, "handed", id(12), "2026-12-05T15:00:00.123456Z", "Second Owner"),
    ])));
    const [progress, final] = remRows(b);
    expect(progress!.line).toContain("Handed over so far: 2.");
    expect(final!.line).toBe("Handed over so far: 1.");
  });

  it("draw no skip control: the sheet PG-69 never opens and its keys do nothing", () => {
    const b = paymentsBag(input(data(full())));
    expect((b.shp as Record<string, boolean>).PG69).toBe(false);
    for (const r of remRows(b)) expect(r.acts.map((a) => a.label)).toEqual(["Draft a reminder…"]);
    expect(String(b.pgRemLabel)).toBe("");
  });

  it("open the existing hand-over sheet preset to the reminder for that invoice, and save it as a payment_reminder draft", () => {
    const open = vi.fn();
    const b = paymentsBag(input(data(full()), { act: { ...NO_ACTIONS, open } }));
    remRows(b)[0]!.acts[0]!.go();
    expect(open).toHaveBeenLastCalledWith("hand", { f: { what: `rem:${id(11)}` } });
    const plan = planSheet({ ui: { ...NO_UI, sheet: "hand", f: { what: `rem:${id(11)}`, [`to:${id(60)}`]: "true" } } as never, p: full() as never, a: {} as never, deliveries: [], today: "2026-12-10", key: "k1" });
    expect(plan).toMatchObject({ ok: true, path: "/api/deliveries", body: { purpose: "payment_reminder", paymentDocumentId: id(11), mode: "manual", recipients: [{ projectContactId: id(60), channel: "in_person" }] } });
  });

  it("show nothing to a viewer who cannot manage, an unread deliveries list, and every other role", () => {
    expect(remRows(paymentsBag(input(data(full({ can: { manage: false } })))))).toEqual([]);
    expect(remRows(paymentsBag(input({ ...data(full()), deliveries: "unavailable" } as never)))).toEqual([]);
    for (const role of ["project_manager", "estimator", "general_contractor", "crew"] as const) {
      const b = paymentsBag(input({ ...data(full()), payments: "skipped", agreement: "skipped", deliveries: "skipped", balance: { balance: { word: "Outstanding" } } } as never, { role }));
      expect(remRows(b), role).toEqual([]);
    }
  });
});
