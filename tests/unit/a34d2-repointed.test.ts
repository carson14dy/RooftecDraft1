import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput } from "../../app/pages/project/payments/bag";
import type { PageData } from "../../app/pages/project/payments/data";
import { planSheet, type Env } from "../../app/pages/project/payments/save";
import { conflicts as oldConflicts } from "./t14-payments-fixtures";

// A34d2, ticket 2: the rules the old Payments screen's component tests held, asserted against the new page's bag and save code before the old screen goes.
// The mapping is in docs/tasks/A34d2.md. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const maybe = <T>(v: T) => ({ known: true as const, value: v });
const LEVELS = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const inst = (kind: string, amount: string, paid = "0.00") => ({ kind, amount, dueUpon: "x", dueOn: null, lienWaiver: kind === "deposit" ? "none" : kind, paid, isPaid: maybe(false) });
const schedule = { known: true, id: id(40), number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null, settingsVersion: "v1", createdAt: "2026-12-01T16:00:00Z",
  installments: [inst("deposit", "3000.00"), inst("progress", "3000.00"), inst("final", "3250.00")] };
const ev = (n: number, kind: string, installment: string, amount: string, o: Record<string, unknown> = {}) => ({
  id: id(n), kind, amount, installment, relatesTo: null, payerType: "homeowner", payerContactId: null, occurredOn: "2026-12-02", tender: "check", reference: "4502", mode: "manual", modeLabel: "Manual",
  recorded: { userId: "u1", name: "Wren Tester", at: "2026-12-02T18:00:00Z" }, ...o,
});
const doc = (n: number, kind: string, o: Record<string, unknown> = {}) => ({
  id: id(n), kind, schema: "x", installment: "progress", issuedOn: "2026-12-03", contract: "9250.00", paidToDate: "0.00", dueNow: "3000.00", amount: null, credited: null, number: null, numberUnknownReason: "x", paymentEventId: null, correctsDocumentId: null,
  sha256: "ab".repeat(32), byteSize: 10, createdAt: `2026-12-03T10:0${n % 10}:00Z`, pdfUrl: `/api/payment-documents/${id(n)}/pdf`, ...o,
});
const lien = { workDays: [], lastWorkDay: { known: false, reason: "no work day" }, lienDeadline: { known: false, reason: "no work day" }, lienDeadlineLabel: "Lien deadline (provisional)" };
const per = { amount: maybe("3000.00"), paid: "0.00", credited: "0.00", isPaid: maybe(false) };
const summary = { contract: "9250.00", collected: "0.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00", simulated: "0.00", invoiced: "0.00", credited: "0.00", receivable: "0.00", outstanding: "9250.00", overpaid: "0.00",
  remainingNotInvoiced: maybe("9250.00"), payout: { known: false, reason: "manual ledger: no payout" }, perInstallment: { deposit: per, progress: per, final: per } };
const full = (o: Record<string, unknown> = {}): Body => ({
  agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: "Deposit cap not checked: x", schedule, summary,
  events: [], waiting: [], conflicts: [], documents: [], refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien, ...o,
}) as never;
const cancelled = { id: AG, state: "cancelled", executedAt: null, refundDueBy: null };
const data = (payments: Body): PageData => ({ head, overview: "denied", payments, agreement: { project: { id: JOB }, can: { manage: true }, contacts: [] }, deliveries: { deliveries: [] }, balance: "skipped", levels: LEVELS }) as never;
const bagOf = (payments: Body) => paymentsBag({ jobId: JOB, role: "owner_admin", data: data(payments), now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS } satisfies PaymentsInput) as Record<string, unknown>;
const text = (b: unknown) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));
type Sch = { rows: Array<{ name: string; amount: string; status: string; waiver: boolean }>; canEdit: boolean; lock: boolean; btn: string };
type Stat = { label: string; value: string; note: string };
const stats = (b: Record<string, unknown>) => b.pgStats as Stat[];
const stat = (b: Record<string, unknown>, label: string) => stats(b).find((s) => s.label === label)!;
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

describe("documents (was t14-payments-documents, DocumentsCard)", () => {
  const docs = [doc(10, "invoice"), doc(11, "receipt", { amount: "925.00", dueNow: null, paidToDate: null }), doc(12, "credit_memo", { amount: "100.00", dueNow: null, paidToDate: null, correctsDocumentId: id(10) })];
  it("a credit memo names its invoice and its amount, an invoice names no amount, each row links its PDF, and the Credited figure shows the server's amount (the new page always draws it; the old card drew it only when not zero)", () => {
    const b = bagOf(full({ documents: docs }));
    const rows = b.pgDocRows as Array<{ title: string; line: string; href: string; credit: boolean }>;
    expect(rows.map((r) => r.title)).toEqual(["Progress invoice", "Progress receipt", "Credit memo, progress invoice"]);
    expect(rows[2]!.line).toContain("$100.00");
    expect(rows[0]!.line).not.toMatch(/\$|unknown/);
    expect(text(rows.map((r) => r.line))).not.toContain("$0.00");
    expect(rows.map((r) => r.href)).toEqual(docs.map((d) => d.pdfUrl));
    expect(stat(b, "Credited").value).toBe("$0.00");
    expect(stat(bagOf(full({ documents: docs, summary: { ...summary, credited: "50.00" } })), "Credited").value).toBe("$50.00");
  });
  it("only an invoice offers a credit memo, and only to the person who can manage; a cancelled agreement still allows it but not a new invoice", () => {
    expect((bagOf(full({ documents: docs })).pgDocRows as Array<{ credit: boolean }>).map((r) => r.credit)).toEqual([true, false, false]);
    const none = bagOf(full({ documents: docs, can: { manage: false } }));
    expect((none.pgDocRows as Array<{ credit: boolean }>).some((r) => r.credit)).toBe(false);
    expect(none.kitFrActs).toEqual([]);
    expect(none.pgIv).toMatchObject({ can: false });
    const c = bagOf(full({ documents: docs, agreement: cancelled }));
    expect((c.pgDocRows as Array<{ credit: boolean }>)[0]!.credit).toBe(true);
    expect(c.pgIv).toMatchObject({ can: false, cut: true });
    expect(c.kitFrActs).toEqual([]);
  });
  it("never prints an internal id, a mode word or a reference on a document row", () => {
    const rows = text(bagOf(full({ documents: docs })).pgDocRows);
    for (const w of ["MNY-", "simulated", "reference"]) expect(rows).not.toContain(w);
  });
});

describe("the page keeps the old answers' words (was the source-reading tests of F4 and F17)", () => {
  it("the save code builds the schedule body with scheduleRequest and says a 2xx that did not apply with recordOutcome and resumeOutcome", () => {
    const save = read("app/pages/project/payments/save.ts");
    for (const fn of ["scheduleRequest(", "recordOutcome(", "resumeOutcome("]) expect(save, fn).toContain(fn);
  });
});

describe("the ledger (was t14-payments-events, EventsCard)", () => {
  it("an empty ledger on a known schedule says so, and an empty document list says none", () => {
    expect(bagOf(full())).toMatchObject({ pgEmpty: true, pgHasRows: false, pgDocNone: true });
    expect(stat(bagOf(full()), "Outstanding").value).toBe("$9,250.00");
  });
  it("a simulated entry is never drawn as money: the ledger holds the manual rows only", () => {
    const b = bagOf(full({ events: [ev(1, "settled", "deposit", "3000.00"), ev(2, "settled", "deposit", "10.00", { mode: "simulated", modeLabel: "Simulated - not money" })] }));
    expect((b.pgRowsList as unknown[]).length).toBe(1);
    expect(text(b.pgRowsList)).not.toContain("Simulated");
  });
  it("a follow-up names the entry it follows, and a recorder who left reads 'a former member'", () => {
    const dep = ev(1, "settled", "deposit", "3000.00");
    const rf = ev(5, "refund", "deposit", "100.00", { relatesTo: id(1), occurredOn: "2026-12-07", recorded: { userId: "x", name: null, at: "2026-12-07T00:00:00Z" } });
    const rows = bagOf(full({ events: [dep, rf] })).pgRowsList as Array<{ kind: string; linked: string; by: string }>;
    expect(rows[1]).toMatchObject({ kind: "Refund" });
    expect(rows[1]!.linked).toMatch(/^Follows the Dec 2, 2026 entry: settled · \$3,000\.00 · deposit$/);
    expect(rows[1]!.by).toContain("a former member");
  });
  it("without can.manage no row has a control and the frame has no button (the Record form and every fold are gone)", () => {
    const b = bagOf(full({ events: [ev(1, "settled", "deposit", "3000.00")], can: { manage: false } }));
    expect((b.pgRowsList as Array<{ hasActs: boolean }>).every((r) => !r.hasActs)).toBe(true);
    expect(b.kitFrActs).toEqual([]);
  });
});

describe("the schedule (was t14-payments-schedule, ScheduleCard)", () => {
  it("unset: three unknown rows, no $0.00 as an amount, the MNY-7 chip stays", () => {
    const b = bagOf(full({ schedule: { known: false, reason: "MNY-7 unset" }, events: [] }));
    const sch = b.pgSch as Sch;
    expect(sch.rows.map((r) => [r.amount, r.status])).toEqual([["unknown", "Unknown"], ["unknown", "Unknown"], ["unknown", "Unknown"]]);
    expect(text(sch.rows)).not.toContain("$0.00");
    expect(b.kitChips).toHaveProperty("MNY7");
  });
  it("known: the amounts, the paid words (Not invoiced, Paid), the MNY-7 cap chip, and a lien-waiver mark on the progress and final rows only", () => {
    const sch = bagOf(full()).pgSch as Sch;
    expect(sch.rows.map((r) => r.status)).toEqual(["Not invoiced", "Not invoiced", "Not invoiced"]);
    expect(bagOf(full()).kitChips).toHaveProperty("MNY7");
    const paidRows = (bagOf(full({ events: [ev(1, "settled", "deposit", "3000.00")], summary: { ...summary, perInstallment: { ...summary.perInstallment, deposit: { ...per, paid: "3000.00", isPaid: maybe(true) } } } })).pgSch as Sch).rows;
    expect(paidRows[0]!.status).toBe("Paid");
    expect(sch.rows.map((r) => [r.amount, r.waiver])).toEqual([["$3,000.00", false], ["$3,000.00", true], ["$3,250.00", true]]);
    expect(sch.btn).toBe("Replace the schedule…");
    expect(sch.canEdit).toBe(true);
  });
  it("is locked after the first entry or invoice, and has no form without manage or on a cancelled agreement", () => {
    expect((bagOf(full({ documents: [doc(10, "invoice", { installment: "deposit" })] })).pgSch as Sch).lock).toBe(true);
    expect((bagOf(full()).pgSch as Sch).lock).toBe(false);
    expect((bagOf(full({ events: [ev(1, "settled", "deposit", "3000.00")] })).pgSch as Sch).lock).toBe(true);
    expect((bagOf(full({ can: { manage: false } })).pgSch as Sch).canEdit).toBe(false);
    expect((bagOf(full({ agreement: cancelled })).pgSch as Sch).canEdit).toBe(false);
  });
});

describe("the money states (was t14-payments-states, MoneyStates and RefundCard)", () => {
  it("one figure each, in the old order, with the held and pending notes (the Simulated tile is GAP-5, below)", () => {
    const b = bagOf(full());
    expect(stats(b).map((s) => s.label)).toEqual(["Contract", "Collected", "Pending", "Failed", "Held by mortgage company", "Refunded", "Reversed", "Invoiced", "Receivable", "Remaining not invoiced", "Outstanding", "Overpaid", "Simulated", "Credited", "Payout"]);
    expect(stat(b, "Held by mortgage company").note).toBe("not paid");
  });
  it("shows the collected and held figures as recorded and adds none into another", () => {
    const b = bagOf(full({ summary: { ...summary, collected: "1.00", pending: "2.00", heldByMortgagee: "4.00" } }));
    expect([stat(b, "Collected").value, stat(b, "Pending").value, stat(b, "Held by mortgage company").value]).toEqual(["$1.00", "$2.00", "$4.00"]);
    for (const sum of ["$3.00", "$5.00", "$6.00", "$7.00"]) expect(stats(b).map((s) => s.value)).not.toContain(sum);
  });
  it("payout carries the server's reason and no dollar figure; an unknown remaining-not-invoiced names its reason, never a dollar figure", () => {
    const b = bagOf(full({ summary: { ...summary, remainingNotInvoiced: { known: false, reason: "no schedule" } } }));
    expect(stat(b, "Payout")).toMatchObject({ value: "unknown", note: "manual ledger: no payout" });
    expect(stat(b, "Remaining not invoiced")).toMatchObject({ value: "unknown", note: "no schedule" });
    expect(text(stat(b, "Payout") )).not.toContain("$");
  });
  it("the Refund card's unknown owed and due day read unknown, and a known one reads in dollars", () => {
    const unk = bagOf(full({ agreement: cancelled, refund: { owed: { known: false, reason: "pending counsel" }, dueBy: { known: false, reason: "not recorded" } } })).pgRf;
    expect(unk).toMatchObject({ on: true, owed: "unknown", due: "unknown" });
    expect(text(unk)).not.toContain("$0.00");
    expect(bagOf(full({ agreement: cancelled, refund: { owed: maybe("925.00"), dueBy: maybe("2026-12-01") } })).pgRf).toMatchObject({ owed: "$925.00", due: "Dec 1, 2026" });
  });
});

describe("waiting entries and the lien card (was t14-payments-waiting-lien and F22)", () => {
  const waitRow = (o: Record<string, unknown> = {}) => ({ inboundId: "i1", source: "manual", eventId: "e1", mode: "manual", kind: "settled", amount: "2775.00", receivedAt: "2026-11-08T04:58:49.353Z", receivedBy: "u1", conflictsWith: null, reason: "related_event", detail: null, ...o });
  it("nothing waiting is said as none; a waiting row names its kind, amount and reason; a conflict needs reconciliation; a recorder who left says another Owner/Admin can resume it", () => {
    const empty = bagOf(full());
    expect(empty).toMatchObject({ pgWaitNone: true, pgWaitSome: false, pgWait: [] });
    const b = bagOf(full({ waiting: [waitRow(), waitRow({ reason: "recorder_not_active" })], conflicts: oldConflicts() }));
    const w = b.pgWait as Array<{ what: string; why: string }>;
    expect(w[0]).toEqual({ what: "Settled · $2,775.00", why: "Waiting for the entry it relates to" });
    expect(w[1]!.why).toContain("another Owner/Admin can resume it");
    expect(w[2]!.why).toContain("needs reconciliation");
    expect(b).toMatchObject({ pgWaitNone: false, pgWaitSome: true });
  });
  it("a waiting row prints the server's detail sentence after its reason, and no ISO time", () => {
    const b = bagOf(full({ waiting: [waitRow({ reason: "no_schedule", detail: "Enter the installment schedule first." })] }));
    expect((b.pgWait as Array<{ why: string }>)[0]!.why).toMatch(/\. Enter the installment schedule first\.$/);
    expect(text(b.pgWait)).not.toMatch(/T04:58|\d{2}:\d{2}:\d{2}\.\d+Z/);
  });
  // Resume (the page's own control) is rendered and tested in tests/unit/a34d2-followups.test.ts ("the Resume panel").
  it("an unset CLK-9 deadline is unknown with no date and keeps its CLK-9 chip; a known one is the server's day, labelled provisional, and a work day keeps its note", () => {
    expect(bagOf(full()).pgWd).toMatchObject({ unknown: true, line: "", used: "" });
    expect(bagOf(full()).kitChips).toHaveProperty("CLK9");
    const known = { workDays: [{ id: id(7), day: "2026-11-04", note: "tear-off", superseded: false, kind: "work" }], lastWorkDay: maybe("2026-11-04"), lienDeadline: maybe("2027-03-02"), lienDeadlineLabel: "provisional - counsel" };
    const b = bagOf(full({ lien: known }));
    expect(b.pgWd).toMatchObject({ unknown: false, line: "Last day of work Nov 4, 2026 · Lien deadline Mar 2, 2027", used: "provisional - counsel" });
    expect((b.pgWd as { rows: Array<{ note: string; hasNote: boolean }> }).rows[0]).toMatchObject({ note: "tear-off", hasNote: true });
  });
  it("a superseded work day is struck and has no Correct control; the live one has", () => {
    const k = { workDays: [{ id: id(7), day: "2026-11-03", note: null, superseded: true, kind: "work" }, { id: id(8), day: "2026-11-04", note: "date corrected", superseded: false, kind: "work" }], lastWorkDay: maybe("2026-11-04"), lienDeadline: maybe("2027-03-02"), lienDeadlineLabel: "provisional - counsel" };
    const rows = (bagOf(full({ lien: k })).pgWd as { rows: Array<{ struck: boolean; fix: boolean }> }).rows;
    expect(rows.map((r) => [r.struck, r.fix])).toEqual([[true, false], [false, true]]);
  });
});

describe("the schedule's amounts (was F21, scheduleAmounts) and the saved bodies", () => {
  const env = (f: Record<string, string>): Env => ({ ui: { sheet: "sch", f, creditFor: "" }, p: full() as never, a: { project: { id: JOB }, can: { manage: true }, contacts: [] } as never, deliveries: [], today: "2026-12-10", key: "k1" });
  const f = { a0: "3,000.00", a1: "3,000.00", a2: "3,250.00", u0: "a", u1: "b", u2: "c" };
  it("refuses a comma that is not a thousands group and a word, and normalizes the rest", () => {
    for (const bad of ["12,34", "1,2,3", "abc"]) expect(planSheet(env({ ...f, a0: bad })), bad).toMatchObject({ ok: false });
    expect(planSheet(env({ ...f, a0: "$3,000.00" }))).toMatchObject({ ok: true, body: { deposit: "3000.00" } });
  });
});

// A34d2, ticket 2b: the gaps the old screen's tests held that the page did not (docs/tasks/A34d2.md, GAP-1 to GAP-8). Synthetic data only.
describe("ticket 2b: the gaps closed", () => {
  const env = (ui: Record<string, unknown>, p: Body): Env => ({ ui: ui as never, p: p as never, a: { project: { id: JOB }, can: { manage: true }, contacts: [] } as never, deliveries: [], today: "2026-12-10", key: "k1" });
  const spies = () => {
    const calls: string[] = [];
    return { calls, act: { ...NO_ACTIONS, notice: (x: string) => calls.push("notice:" + x), open: (x: string) => calls.push("open:" + x) } };
  };

  it("GAP-1: an invoice row says Due now and Paid to date (and Credited when not zero), a figure the server did not send is skipped, and a paper with no number says why", () => {
    const rows = (docs: unknown[]) => bagOf(full({ documents: docs })).pgDocRows as Array<{ asks: string; line: string }>;
    const r = rows([doc(10, "invoice", { dueNow: "2775.00", paidToDate: "925.00", credited: "50.00" }), doc(11, "receipt", { amount: "925.00", dueNow: null, paidToDate: null }), doc(12, "invoice", { dueNow: null, paidToDate: null, credited: "0.00", number: 7 })]);
    expect(r[0]!.asks).toBe("Due now on this invoice $2,775.00 · Paid to date $925.00 · Credited to date $50.00 · Number not yet assigned: x");
    expect(r[1]!.asks).toBe("Number not yet assigned: x");
    expect(r[2]!.asks).toBe("");
    expect(r[1]!.line).toContain("$925.00");
  });

  it("GAP-2: a ledger row names the receipt its entry made (the generated row has no link key; the PDF opens from the document row)", () => {
    const dep = ev(1, "settled", "deposit", "3000.00");
    const receipt = doc(11, "receipt", { installment: "deposit", amount: "3000.00", paymentEventId: id(1), dueNow: null, paidToDate: null });
    const withReceipt = (bagOf(full({ events: [dep], documents: [receipt] })).pgRowsList as Array<{ meta: string }>)[0]!;
    expect(withReceipt.meta).toBe("Received from the homeowner · check · ref 4502 · Receipt: deposit receipt, under Documents");
    expect(((bagOf(full({ events: [dep] })).pgRowsList as Array<{ meta: string }>)[0]!).meta).not.toContain("Receipt");
    expect((bagOf(full({ events: [dep], documents: [receipt] })).pgDocRows as Array<{ href: string }>)[0]!.href).toBe(receipt.pdfUrl);
  });

  it("GAP-3: a refund needs no tender (it is sent when typed, left out when not); nor does a payment (2026-12-12: the old form and the server take it as optional)", () => {
    const p = full({ events: [ev(1, "settled", "deposit", "3000.00")] });
    const ui = (f: Record<string, string>) => ({ sheet: "ref", f: { amt: "100.00", date: "2026-12-09", ...f }, creditFor: "", followFor: id(1), followKind: "refund" });
    const none = planSheet(env(ui({}), p));
    expect(none).toMatchObject({ ok: true, path: `/api/agreements/${AG}/payments`, body: { kind: "refund", amount: "100.00", relatesTo: id(1) } });
    expect(none.ok && "tender" in none.body).toBe(false);
    expect(planSheet(env(ui({ tender: " check " }), p))).toMatchObject({ ok: true, body: { tender: "check" } });
    expect(planSheet(env({ sheet: "pay", f: { what: "settled", inst: "Deposit", amt: "100.00", payer: "Homeowner", date: "2026-12-09" }, creditFor: "" }, p))).toMatchObject({ ok: true });
  });

  it("GAP-5: the Simulated figure is a tile that reads 'not money', and no ledger row stands behind it", () => {
    const b = bagOf(full({ summary: { ...summary, simulated: "10.00" }, events: [ev(1, "settled", "deposit", "3000.00"), ev(2, "settled", "deposit", "10.00", { mode: "simulated", modeLabel: "Simulated - not money" })] }));
    expect(stat(b, "Simulated")).toMatchObject({ value: "$10.00", note: "not money" });
    expect(stats(b).findIndex((s) => s.label === "Simulated")).toBe(stats(b).findIndex((s) => s.label === "Overpaid") + 1);
    expect((b.pgRowsList as unknown[]).length).toBe(1);
  });

  it("GAP-6: a simulated waiting row says 'Simulated - not money' before its kind and amount; a manual row does not", () => {
    const w = (o: Record<string, unknown>) => ({ inboundId: "i1", source: "manual", eventId: "e1", mode: "manual", kind: "settled", amount: "10.00", receivedAt: "2026-11-08T04:58:49.353Z", receivedBy: "u1", conflictsWith: null, reason: "related_event", detail: null, ...o });
    const rows = bagOf(full({ waiting: [w({ mode: "simulated", source: "simulated_provider" }), w({})] })).pgWait as Array<{ what: string }>;
    expect(rows.map((r) => r.what)).toEqual(["Simulated - not money · Settled · $10.00", "Settled · $10.00"]);
    // Resume's own label is built by the same function.
    expect(read("app/pages/project/payments/Payments.tsx")).toContain("label: waitWhat(w)");
  });

  it("GAP-7: on a cancelled agreement Outstanding, Receivable and Remaining not invoiced read 'not owed' in words with no dollar figure (the probed server figures $8,325.00, $100.00 and $9,250.00 are not drawn); the other tiles stand", () => {
    const sum = { ...summary, collected: "925.00", outstanding: "8325.00", receivable: "100.00", remainingNotInvoiced: maybe("9250.00") };
    const b = bagOf(full({ agreement: cancelled, summary: sum }));
    for (const label of ["Outstanding", "Receivable", "Remaining not invoiced"]) {
      expect(stat(b, label)).toMatchObject({ value: "not owed - agreement cancelled", note: "see the refund panel", vcls: "pg-stat-v is-word" });
      expect(text(stat(b, label)), label).not.toContain("$");
    }
    expect(stat(b, "Collected").value).toBe("$925.00");
    // An executed agreement still shows the server's figures.
    const e = bagOf(full({ summary: sum }));
    expect([stat(e, "Outstanding").value, stat(e, "Receivable").value, stat(e, "Remaining not invoiced").value]).toEqual(["$8,325.00", "$100.00", "$9,250.00"]);
    expect(stat(e, "Remaining not invoiced").note).toBe("not a receivable until invoiced");
  });

  it("GAP-8: on a cancelled agreement the Hand over in person button is not drawn (the design key pgHo.on), a click that gets through opens no sheet and says why, and a hand-over is never saved", () => {
    const { calls, act } = spies();
    const b = paymentsBag({ jobId: JOB, role: "owner_admin", data: data(full({ agreement: cancelled, documents: [doc(10, "invoice")] })), now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act } satisfies PaymentsInput) as Record<string, () => void>;
    expect((b as unknown as { pgHo: { on: boolean } }).pgHo.on).toBe(false);
    b.pgHandOpen!();
    expect(calls).toEqual(["notice:A hand-over cannot be made on a cancelled agreement."]);
    const p = full({ agreement: cancelled, documents: [doc(10, "invoice")] });
    expect(planSheet(env({ sheet: "hand", f: { what: `doc:${id(10)}`, "to:c1": "true" }, creditFor: "" }, p))).toMatchObject({ ok: false, msg: "A hand-over cannot be made on a cancelled agreement." });
    const open = spies();
    (paymentsBag({ jobId: JOB, role: "owner_admin", data: data(full({ documents: [doc(10, "invoice")] })), now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: open.act } satisfies PaymentsInput) as Record<string, () => void>).pgHandOpen!();
    expect(open.calls).toEqual(["open:hand"]);
    expect((paymentsBag({ jobId: JOB, role: "owner_admin", data: data(full({ documents: [doc(10, "invoice")] })), now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: open.act } satisfies PaymentsInput) as unknown as { pgHo: { on: boolean } }).pgHo.on).toBe(true);
  });
});
