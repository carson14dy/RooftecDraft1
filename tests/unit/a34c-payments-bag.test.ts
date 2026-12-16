import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput, type UiState } from "../../app/pages/project/payments/bag";
import { type BalanceBody, LOADING, type PageData } from "../../app/pages/project/payments/data";
import { moveDelivery, parseDay, planSheet, runSheet, typedAmount } from "../../app/pages/project/payments/save";
import { wordKey } from "../../app/pages/project/payments/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Payments";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";

// A34c: the Payments page's bag, its sheets' bodies and its words. The keys come from the generated page itself (PageBody, PageAfter and the project frame it
// draws first), so a key the page adds is caught here. Synthetic data only: nothing below is a design sample or a real job.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Payments.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
const FRAME_KEYS = keysOf(read("app/ui/generated/_shell/ProjectFrame.tsx"));

const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = { step: { id: "agreement", label: "Agreement", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Collect the deposit", on: "2026-12-20" } }, sections: [], funding: "cash" } as never;
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const maybe = <T>(v: T) => ({ known: true as const, value: v });

const inst = (kind: "deposit" | "progress" | "final", amount: string, paid = "0.00", isPaid = false, dueUpon = "Signed agreement") => ({ kind, amount, dueUpon, dueOn: null, lienWaiver: "none" as const, paid, isPaid: maybe(isPaid) as never });
const schedule = { known: true as const, id: id(40), number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset" as const, depositRule: null, settingsVersion: "v1", createdAt: "2026-12-01T16:00:00Z",
  installments: [inst("deposit", "3000.00", "3000.00", true), inst("progress", "3000.00", "0.00", false, "Material delivery"), inst("final", "3250.00", "0.00", false, "Completion")] };
const ev = (n: number, kind: string, installment: "deposit" | "progress" | "final", amount: string, o: Record<string, unknown> = {}) => ({
  id: id(n), kind, amount, installment, relatesTo: null, payerType: "homeowner", payerContactId: null, occurredOn: "2026-12-02", tender: "check", reference: "4502", mode: "manual", modeLabel: "Manual", recorded: { userId: "u1", name: "Wren Tester", at: "2026-12-02T18:00:00Z" }, ...o,
});
const doc = (n: number, kind: "invoice" | "receipt" | "credit_memo", installment: "deposit" | "progress" | "final", amount: string | null = "3000.00") => ({
  id: id(n), kind, schema: "x", installment, issuedOn: "2026-12-03", contract: "9250.00", paidToDate: null, dueNow: amount, amount, credited: null, number: null, numberUnknownReason: "x", paymentEventId: null, correctsDocumentId: null,
  sha256: "ab12cd34" + "0".repeat(48) + "ef56gh78".replace(/g|h/g, "9"), byteSize: 10, createdAt: `2026-12-03T10:0${n % 10}:00Z`, pdfUrl: `/api/payment-documents/${id(n)}/pdf`,
});
const summary = {
  contract: "9250.00", collected: "3000.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00", simulated: "0.00", invoiced: "3000.00", credited: "0.00", receivable: "0.00", outstanding: "6250.00", overpaid: "0.00",
  remainingNotInvoiced: maybe("6250.00"), payout: { known: false as const, reason: "manual ledger: no payout" },
  perInstallment: {
    deposit: { amount: maybe("3000.00"), paid: "3000.00", credited: "0.00", isPaid: maybe(true) }, progress: { amount: maybe("3000.00"), paid: "0.00", credited: "0.00", isPaid: maybe(false) }, final: { amount: maybe("3250.00"), paid: "0.00", credited: "0.00", isPaid: maybe(false) },
  },
};
const lien = { workDays: [], lastWorkDay: { known: false as const, reason: "no work day" }, lienDeadline: { known: false as const, reason: "no work day" }, lienDeadlineLabel: "Lien deadline (provisional)" };
const full = (o: Record<string, unknown> = {}): Body => ({
  agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: "Deposit cap not checked: x", schedule, summary,
  events: [ev(1, "settled", "deposit", "3000.00")], waiting: [], conflicts: [], documents: [doc(10, "invoice", "deposit"), doc(11, "receipt", "deposit")], refund: { owed: maybe("0.00"), dueBy: maybe("2026-12-20") }, lien, ...o,
}) as never;
const agreementPage = { project: { id: JOB }, can: { manage: true, send: true, payment: true }, company: { timeZone: "America/Chicago" }, today: "2026-12-10", contacts: [{ projectContactId: id(60), contactId: id(61), role: "owner", name: "Payments Example", points: [], eRecords: { sms: null, email: null } }] } as never;
const delivery = (n: number, status: string, purpose = "invoice", docId = id(10)) => ({
  id: id(n), purpose, channel: "in_person", channelText: "In person", mode: "manual", simulated: false, projectContactId: id(60), contactName: "Payments Example", recipient: "-", versionId: id(70), agreementId: null, paymentDocumentId: docId, files: [], status,
  suppressedReason: null, failedReason: null, message: null, link: null, created: { userId: "u1", name: "Wren Tester", at: "2026-12-03T10:00:00Z" }, approved: status === "draft" ? null : { userId: "u1", name: "Wren Tester", at: "2026-12-03T11:00:00Z" }, handed: null,
  sentAt: status === "sent" ? "2026-12-03T12:00:00Z" : null, outcome: null, revision: 1,
}) as never;

const ownerData = (over: Partial<PageData> = {}): PageData => ({ head, overview, payments: full(), agreement: agreementPage, deliveries: { deliveries: [] }, balance: "skipped", levels: LEVELS, ...over }) as never;
const otherData = (balance: BalanceBody | PageData["balance"], over: Partial<PageData> = {}): PageData => ({ head, overview, payments: "skipped", agreement: "skipped", deliveries: "skipped", balance, levels: LEVELS, ...over }) as never;
const input = (d: PageData, over: Partial<PaymentsInput> = {}): PaymentsInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
const bagOf = (d: PageData, over: Partial<PaymentsInput> = {}) => paymentsBag(input(d, over));
const text = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));
const html = (b: Record<string, unknown>) => renderToStaticMarkup(Page(b as never)) + renderToStaticMarkup(PageAfter(b as never));
const sched3: BalanceBody = { balance: { word: "Outstanding" }, schedule: { known: true, installments: [{ kind: "deposit", amount: "3000.00", dueUpon: "Signed agreement", dueOn: null }, { kind: "progress", amount: "3000.00", dueUpon: "Material delivery", dueOn: "2026-12-30" }, { kind: "final", amount: "3250.00", dueUpon: "Completion", dueOn: null }] } };

describe("the Payments bag's keys", () => {
  it("holds every key PageBody, PageAfter and the project frame read, each defined, in every state", () => {
    expect(PAGE_KEYS.length).toBeGreaterThan(100);
    const states: Array<[PageData, Partial<PaymentsInput>]> = [
      [ownerData(), {}], [ownerData({ payments: full({ schedule: { known: false, reason: "MNY-7 unset" }, events: [], documents: [] }) }), {}],
      [ownerData({ payments: { agreement: null, reason: "no executed agreement", can: { manage: true } } }), {}], [ownerData({ payments: "loading" }), {}], [ownerData({ payments: "unavailable" }), {}],
      [otherData(sched3), { role: "estimator" }], [otherData(sched3), { role: "project_manager" }], [otherData({ balance: { word: "Not paid" } }), { role: "general_contractor" }],
      [otherData("loading"), { role: "estimator" }], [otherData("denied"), { role: "estimator" }], [otherData("skipped"), { role: "crew" }], [{ ...LOADING }, {}], [ownerData({ head: "denied" }), {}], [ownerData({ head: "missing" }), {}], [ownerData({ head: "unavailable" }), {}],
    ];
    for (const [d, over] of states) {
      const b = bagOf(d, over);
      expect(PAGE_KEYS.filter((k) => !(k in b))).toEqual([]);
      expect(FRAME_KEYS.filter((k) => !(k in b))).toEqual([]);
      expect([...PAGE_KEYS, ...FRAME_KEYS].filter((k) => b[k] === undefined)).toEqual([]);
    }
  });

  it("draws nothing while the job is read, and a permission panel for a role or a job that cannot be opened", () => {
    expect(bagOf(LOADING)).toMatchObject({ shPageOk: false, shPageDenied: false, kitFrOn: false });
    expect(bagOf(otherData("skipped"), { role: "crew" })).toMatchObject({ shPageDenied: true, shPermTitle: "Permission needed", shPageOk: false });
    expect(bagOf(ownerData({ head: "missing" }))).toMatchObject({ shPageDenied: true, shPermTitle: "Job not found" });
    expect(bagOf(ownerData({ head: "unavailable" }))).toMatchObject({ shPageDenied: true, shPermTitle: "Could not load the job" });
    expect(bagOf(otherData("denied"), { role: "estimator" })).toMatchObject({ shPageDenied: true });
  });
});

describe("the role states (A34 tests: a non-owner gets the word and no ledger)", () => {
  it("the General contractor reads the line, the word and no amount", () => {
    const b = bagOf(otherData({ balance: { word: "Not paid" } }), { role: "general_contractor" });
    expect(b).toMatchObject({ pgGc: true, pgGcWord: "Not paid", pgSales: false, pgFull: false, pgOwnerOn: false, pgGcIns: false });
    expect(text(b)).not.toMatch(/\$\d/);
    const h = html(b);
    expect(h).toContain("Payments are Owner only.");
    expect(h).toContain("Not paid");
    expect(h).not.toContain("Payments recorded");
    expect(bagOf(otherData({ balance: { word: "Not paid" } }), { role: "general_contractor", data: otherData({ balance: { word: "Not paid" } }, { overview: { ...(overview as object), funding: "insurance" } as never }) }).pgGcIns).toBe(true);
  });

  it("an Overview that is not read draws no funding line and no insurance claim (unknown is not a fact)", () => {
    for (const o of ["loading", "unavailable", "denied"] as const) {
      const gc = bagOf(otherData({ balance: { word: "Not paid" } }, { overview: o }), { role: "general_contractor" });
      expect(gc).toMatchObject({ pgFunding: "", pgGcIns: false });
      expect(html(gc)).not.toContain("Funding");
      const own = bagOf(otherData(sched3, { overview: o }), { role: "estimator" });
      expect(own).toMatchObject({ pgFunding: "", pgSalesFund: false });
      expect(html(own)).not.toContain("Funding");
      expect(bagOf(ownerData({ overview: o })).pgFunding).toBe("");
    }
    // Read, with no funding stored: unknown, never "not chosen" (no table stores a funding choice yet).
    expect(bagOf(otherData(sched3, { overview: { ...(overview as object), funding: null } as never }), { role: "estimator" })).toMatchObject({ pgFunding: "Funding: unknown", pgSalesFund: true });
  });

  it("Sales on an own job read the word, the schedule and the contract amount, and no ledger", () => {
    const b = bagOf(otherData(sched3), { role: "estimator" });
    expect(b).toMatchObject({ pgSales: true, pgWord: "Outstanding", pgSalesYours: true, pgSalesFund: true, pgFull: false, pgGc: false });
    expect(b.pgSalesSch).toMatchObject({ show: true, contract: "Contract $9,250.00" });
    expect((b.pgSalesSch as { rows: unknown[] }).rows).toEqual([
      { name: "Deposit", amount: "$3,000.00", upon: "Signed agreement" }, { name: "Progress", amount: "$3,000.00", upon: expect.stringContaining("Material delivery · due ") }, { name: "Final", amount: "$3,250.00", upon: "Completion" },
    ]);
    // The schedule card carries the contract; the design's "· your job" line draws only when the schedule card does not, so the contract draws once.
    expect(b.pgSalesAmt).toBe("");
    const h = html(b);
    expect(h.split("$9,250.00").length - 1).toBe(1);
    expect(h).not.toContain(" · your job");
    expect(h).not.toContain("Payments recorded");
    expect(h).not.toContain("Record payment");
  });

  it("Sales on their own job with no schedule entered read the contract as unknown, never $0", () => {
    const b = bagOf(otherData({ balance: { word: "Unknown" }, schedule: { known: false } }), { role: "estimator" });
    expect(b).toMatchObject({ pgSalesAmt: "unknown", pgSalesYours: true, pgSalesSch: { show: false } });
    expect(text(b)).not.toMatch(/\$\d/);
    expect(html(b)).toContain("your job");
  });

  it("Sales on a job that is not theirs read the word and no amount", () => {
    const b = bagOf(otherData({ balance: { word: "Outstanding" } }), { role: "estimator" });
    expect(b).toMatchObject({ pgSales: true, pgWord: "Outstanding", pgSalesYours: false, pgSalesFund: false, pgSalesAmt: "" });
    expect(b.pgSalesSch).toMatchObject({ show: false, contract: "" });
    expect(text(b)).not.toMatch(/\$\d/);
  });

  it("the Project manager reads the schedule's amounts on a job, and is not 'your job'", () => {
    const b = bagOf(otherData(sched3), { role: "project_manager" });
    expect(b).toMatchObject({ pgSales: true, pgSalesYours: false, pgSalesAmt: "" });
    expect(b.pgSalesSch).toMatchObject({ show: true });
    // The marker sits inside the contract block: draw that block, and "your job" still does not appear.
    expect(html({ ...b, pgSalesAmt: "$9,250.00" })).not.toContain("your job");
    expect(html(b)).not.toContain("your job");
  });

  it("only the Owner and an Admin send the three payments reads", () => {
    const p = ownerData();
    expect(bagOf(p).pgFull).toBe(true);
    for (const role of ["estimator", "project_manager", "general_contractor"] as const) expect(bagOf(p, { role }).pgFull).toBe(false);
  });
});

describe("the Owner's page on the job's own payments", () => {
  it("draws the schedule, the ledger, the money states and the documents from the read, and nothing of the design's sample", () => {
    const b = bagOf(ownerData());
    expect(b).toMatchObject({ pgFull: true, pgOwnerOn: true, pgPre: false, pgReady: true, pgFirst: false, pgEmpty: false, pgHasRows: true, pgFunding: "Funding: cash" });
    const sch = b.pgSch as { rows: Array<{ name: string; amount: string; status: string; upon: string; link: boolean }>; head: string; lock: boolean; canEdit: boolean };
    expect(sch.rows.map((r) => [r.name, r.amount, r.status])).toEqual([["Deposit", "$3,000.00", "Paid"], ["Progress", "$3,000.00", "Not invoiced"], ["Final", "$3,250.00", "Not invoiced"]]);
    expect(sch.head).toMatch(/^Schedule 1 · entered /);
    expect(sch.lock).toBe(true);
    expect(sch.canEdit).toBe(false);
    const rows = b.pgRowsList as Array<{ kind: string; amount: string; inst: string; meta: string; by: string; acts: unknown[] }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "Settled", amount: "$3,000.00", inst: "Deposit", meta: "Received from the homeowner · check · ref 4502" });
    expect(rows[0]!.by).toMatch(/^Recorded Dec 2, 2026, 12:00 pm by Wren Tester$/);
    const stats = b.pgStats as Array<{ label: string; value: string; note: string }>;
    expect(Object.fromEntries(stats.map((s) => [s.label, s.value]))).toMatchObject({ Contract: "$9,250.00", Collected: "$3,000.00", Outstanding: "$6,250.00", "Remaining not invoiced": "$6,250.00", Payout: "unknown" });
    const docs = b.pgDocRows as Array<{ title: string; href: string; sendE: boolean; sendT: boolean; credit: boolean; fp: string }>;
    expect(docs.map((d) => [d.title, d.sendE || d.sendT, d.credit])).toEqual([["Deposit invoice", false, true], ["Deposit receipt", false, false]]);
    expect(docs[0]!.href).toBe(`/api/payment-documents/${id(10)}/pdf`);
    // An invoice has no amount by the table's rule (it carries paid-to-date and due-now): its line names no amount and never says "unknown".
    const inv = bagOf(ownerData({ payments: full({ documents: [doc(10, "invoice", "deposit", null), doc(11, "receipt", "deposit")] }) })).pgDocRows as Array<{ line: string }>;
    expect(inv[0]!.line).not.toMatch(/\$|unknown/);
    expect(inv[1]!.line).toContain("$3,000.00");
    const h = html(b);
    for (const bad of ["Send by email", "Send by text", "Pay now", "Send a pay link", "Lindgren", "Larkspur", "Nov 14", "10:12 am", "10:09 am"]) expect(h, bad).not.toContain(bad);
    expect(h).toContain("Payments recorded");
    expect(h).toContain("Deposit invoice");
  });

  it("keeps pgCanPay false, draws no pay link, no card field and no pay sentence, and keeps the A34d cards in their hidden state", () => {
    const b = bagOf(ownerData({ payments: full({ events: [ev(1, "pending", "progress", "3000.00")] }) }));
    expect(b).toMatchObject({ pgCanPay: false, pgHowPay: "", pgHowHeldOn: false });
    expect((b.pgSch as { rows: Array<Record<string, unknown>> }).rows.every((r) => r.link === false && r.recOnly === false && r.hasRec === false)).toBe(true);
    expect(b.pgCom).toMatchObject({ on: false });
    expect(b.pgRf).toMatchObject({ on: false });
    expect(b.pgComAlone).toBe(false);
    expect(b.shp).toMatchObject({ PG63: false, PG64: false, PG69: false, PGPAY: false, PGCLAIM: false });
    expect(b.pgCl).toMatchObject({ on: false });
    const h = html(b);
    for (const bad of ["card number", "Card number", "Pay now", "pay link", "Refund after cancellation", "Commission"]) expect(h, bad).not.toContain(bad);
    // The follow-up controls are A34d1's (tests/unit/a34d-payments-followups.test.ts).
    expect((b.pgRowsList as Array<{ acts: unknown[] }>)[0]!.acts).toHaveLength(2);
  });

  it("Record payment and Create invoice are the frame's buttons, since the in-card button is behind pgCanPay", () => {
    const acts = bagOf(ownerData({ payments: full({ events: [] }) })).kitFrActs as Array<{ label: string; isBtn: boolean }>;
    expect(acts.map((a) => a.label)).toEqual(["Create invoice…", "Record payment…"]);
    expect(acts.every((a) => a.isBtn)).toBe(true);
  });

  it("unknown stays unknown: no schedule reads unknown amounts and never $0.00", () => {
    const b = bagOf(ownerData({ payments: full({ schedule: { known: false, reason: "MNY-7 unset" }, events: [], documents: [], summary: { ...summary, remainingNotInvoiced: { known: false, reason: "no schedule" } } }) }));
    expect(b).toMatchObject({ pgFirst: true, pgReady: false, pgNoPay: true });
    const sch = b.pgSch as { rows: Array<{ amount: string; status: string }>; none: boolean; btn: string };
    expect(sch.none).toBe(true);
    expect(sch.btn).toBe("Enter the installment schedule…");
    expect(sch.rows.every((r) => r.amount === "unknown" && r.status === "Unknown")).toBe(true);
    const stats = b.pgStats as Array<{ label: string; value: string }>;
    expect(stats.find((s) => s.label === "Remaining not invoiced")!.value).toBe("unknown");
    expect((b.pgIv as { no: boolean; can: boolean })).toMatchObject({ no: true, can: false });
  });

  it("a job with no executed agreement draws the line and no ledger; a cancelled agreement cuts the invoice", () => {
    const pre = bagOf(ownerData({ payments: { agreement: null, reason: "no executed agreement", can: { manage: true } } }));
    expect(pre).toMatchObject({ pgPre: true, pgFull: false, pgPreLine: "Nothing is owed and nothing can be recorded on P-2001 until then." });
    const cancelled = bagOf(ownerData({ payments: full({ agreement: { id: AG, state: "cancelled", executedAt: null, refundDueBy: null } }) }));
    expect(cancelled.pgIv).toMatchObject({ cut: true, can: false, no: false });
    expect((cancelled.kitFrActs as unknown[]).length).toBe(0);
  });

  it("the ledger filter shows the rows behind a figure, and says when none sit behind it", () => {
    const d = ownerData({ payments: full({ events: [ev(1, "settled", "deposit", "3000.00"), ev(2, "pending", "progress", "1000.00", { occurredOn: "2026-12-04" })] }) });
    const all = bagOf(d);
    expect(all.pgRowsList as unknown[]).toHaveLength(2);
    const pending = bagOf(d, { ui: { ...NO_UI, filter: "pending" } });
    expect(pending).toMatchObject({ pgFiltered: true, pgFiltLabel: "Pending", pgFiltCount: "1 of 2 rows shown" });
    expect((pending.pgRowsList as Array<{ inst: string }>).map((r) => r.inst)).toEqual(["Progress"]);
    const failed = bagOf(d, { ui: { ...NO_UI, filter: "failed" } });
    expect(failed).toMatchObject({ pgHasRows: false, pgFiltNone: true, pgFiltNoneGen: true });
    expect(bagOf(d, { ui: { ...NO_UI, filter: "payout" } })).toMatchObject({ pgFiltNoneText: "No pay-page payment has cleared, so no rows sit behind Payout." });
    expect((bagOf(d, { ui: { ...NO_UI, filter: "inst:Progress" } }).pgRowsList as unknown[]).length).toBe(1);
  });

  it("hand-overs are the delivery rows: Draft, Approved and Handed, with the Owner's controls only on the first two", () => {
    const d = ownerData({ deliveries: { deliveries: [delivery(80, "draft"), delivery(81, "queued", "receipt", id(11)), delivery(82, "sent"), delivery(83, "queued", "quote")] } });
    const rows = bagOf(d).pgHandRows as Array<{ what: string; state: string; line: string; acts: Array<{ label: string }> }>;
    expect(rows.map((r) => [r.what, r.state, r.acts.map((a) => a.label)])).toEqual([["Deposit invoice", "Draft", ["Approve"]], ["Deposit receipt", "Approved", ["Mark handed"]], ["Deposit invoice", "Handed", []]]);
    expect(rows[2]!.line).toMatch(/^Handed in person by Wren Tester, /);
    const calls: string[] = [];
    const b = bagOf(d, { act: { ...NO_ACTIONS, approve: (x) => calls.push("a" + x), handed: (x) => calls.push("h" + x) } });
    const [a, hnd] = b.pgHandRows as Array<{ acts: Array<{ go: () => void }> }>;
    a!.acts[0]!.go();
    hnd!.acts[0]!.go();
    expect(calls).toEqual(["a" + id(80), "h" + id(81)]);
    expect(bagOf(ownerData({ payments: full({ can: { manage: false } }), deliveries: { deliveries: [delivery(80, "draft")] } })).pgHandRows).toMatchObject([{ hasActs: false }]);
  });

  it("a hand-over list is never 'none' while the deliveries or the agreement page are not read, and Save is held with the reason", () => {
    const open = { ...NO_UI, sheet: "pay" as const };
    for (const over of [{ deliveries: "unavailable" }, { deliveries: "loading" }, { agreement: "unavailable" }, { agreement: "denied" }] as Array<Partial<PageData>>) {
      const b = bagOf(ownerData(over), { ui: open });
      expect(b).toMatchObject({ pgHandNone: false, pgHandRows: [], pgHold: true, pgOffLine: "Part of this page could not be read, so Save is held. Nothing was saved. Retry the page." });
      expect(html(b)).not.toContain("Nothing to hand over yet.");
    }
    const ok = bagOf(ownerData(), { ui: open });
    expect(ok).toMatchObject({ pgHandNone: true, pgHold: false, pgOffLine: "" });
    expect(html(ok)).toContain("Nothing to hand over yet.");
  });

  it("the sheets open on the bag's own state, with the field errors the page keeps", () => {
    const ui: UiState = { ...NO_UI, sheet: "pay", f: { what: "settled", inst: "Progress", amt: "1,000.00", date: "2026-12-10" }, err: { tender: "Enter how it was paid, like check or cash." }, msg: "Fix it." };
    const b = bagOf(ownerData(), { ui });
    expect(b.shp).toMatchObject({ PG62: true, PG61: false });
    expect(b).toMatchObject({ pgPayX: "true", pgMsg: "Fix it.", pgInstHint: "Progress is scheduled at $3,000.00; $0.00 collected on it so far." });
    expect((b.pgErr as Record<string, string>).tender).toBe("Enter how it was paid, like check or cash.");
    expect((b.pgBad as Record<string, string>).tender).toBe("true");
    expect((b.pgOptWhat as Array<{ pressed: string }>).map((o) => o.pressed)).toEqual(["true", "false", "false"]);
    const h = html(b);
    expect(h).toContain("Record payment · P-2001");
    expect(h).toContain("Enter how it was paid, like check or cash.");
    expect(bagOf(ownerData(), { online: false, ui }).pgHold).toBe(true);
    expect(bagOf(ownerData(), { online: false, ui }).pgOffLine).toBe("Recording a payment needs a connection. Nothing was saved.");
  });
});

describe("the sheets' bodies", () => {
  const exec = full() as Extract<Body, { agreement: { id: string } }>;
  const env = (sheet: UiState["sheet"], f: Record<string, string>, creditFor = "") => ({ ui: { sheet, f, creditFor }, p: exec, a: agreementPage, deliveries: [], today: "2026-12-10", key: "key-1" });

  it("reads a typed day as the design types it, or as an ISO day, and refuses what is not one", () => {
    const d = (s: string) => parseDay(s, "2026-12-10");
    expect(d("Sat Nov 14")).toBe("2026-11-14");
    expect(d("Nov 2, 2025")).toBe("2025-11-02");
    expect(d("11/2")).toBe("2026-11-02");
    expect(d("11/2/25")).toBe("2025-11-02");
    expect(d("2026-12-09")).toBe("2026-12-09");
    for (const bad of ["", "Feb 31", "someday", "2026-13-01", "13/1"]) expect(d(bad), bad).toBeNull();
    expect(typedAmount("2160.00")).toBe("2,160.00");
  });

  it("the schedule: three dollar texts, the due-upon words and ISO days, in the server's own body, with the schedule it replaces", () => {
    const f = { a0: "3,000.00", a1: "$3,000.00", a2: "3250", u0: "Signed agreement", u1: "Material delivery", u2: "Completion", o0: "", o1: "Dec 30", o2: "" };
    const p = planSheet(env("sch", f));
    expect(p).toEqual({
      ok: true, method: "POST", path: `/api/agreements/${AG}/payment-schedules`, kind: "sch",
      body: { idempotencyKey: "key-1", deposit: "3000.00", progress: "3000.00", final: "3250", dueUpon: { deposit: "Signed agreement", progress: "Material delivery", final: "Completion" }, dueOn: { deposit: null, progress: "2026-12-30", final: null }, expectedCurrentScheduleId: id(40) },
    });
    // 3250 is not the server's text with cents, but it is an amount: the sum is the contract.
    const off = planSheet(env("sch", { ...f, a2: "3,000.00" }));
    expect(off).toMatchObject({ ok: false, msg: "The three amounts must add up to $9,250.00. They add up to $9,000.00." });
    const bad = planSheet(env("sch", { ...f, a0: "", u1: " ", o2: "soon" }));
    expect(bad).toMatchObject({ ok: false, err: { a0: expect.any(String), u1: "Say what this installment is due upon.", o2: "Enter a date like Mon Nov 16, or leave it empty." } });
    const first = planSheet({ ...env("sch", f), p: full({ schedule: { known: false, reason: "x" } }) as never });
    expect(first).toMatchObject({ ok: true, body: { expectedCurrentScheduleId: null } });
  });

  it("a payment: the kind, the installment, the payer, a real day, the tender and only the last four of a reference", () => {
    const f = { what: "settled", inst: "Progress", amt: "1,000.50", payer: "Insurance company", date: "Dec 9", tender: " check ", ref: "9999-4502" };
    expect(planSheet(env("pay", f))).toMatchObject({
      ok: true, path: `/api/agreements/${AG}/payments`,
      body: { idempotencyKey: "key-1", kind: "settled", amount: "1000.50", installment: "progress", payerType: "insurer", occurredOn: "2026-12-09", tender: "check", reference: "4502" },
    });
    expect(planSheet(env("pay", { ...f, what: "held" }))).toMatchObject({ ok: true, body: { kind: "held_by_mortgagee" } });
    const none = planSheet(env("pay", {}));
    expect(none).toMatchObject({ ok: false, err: { what: "Choose what happened.", inst: "Choose the installment.", payer: "Choose who paid." } });
    expect(none.ok || "tender" in none.err).toBe(false);
    expect(planSheet(env("pay", { ...f, tender: "" }))).toMatchObject({ ok: true });
    expect(planSheet(env("pay", { ...f, date: "Dec 11" }))).toMatchObject({ ok: false, err: { date: "The date is in the future." } });
    expect(planSheet(env("pay", { ...f, amt: "0" }))).toMatchObject({ ok: false, err: { amt: expect.any(String) } });
    expect(planSheet(env("pay", { ...f, ref: "123456789012" }))).toMatchObject({ ok: false, err: { ref: "Enter only the last four digits of a reference." } });
  });

  it("an invoice, a credit memo and a hand-over", () => {
    expect(planSheet(env("inv", { inst: "Final" }))).toMatchObject({ ok: true, path: `/api/agreements/${AG}/invoices`, body: { idempotencyKey: "key-1", installment: "final" } });
    expect(planSheet(env("inv", {}))).toMatchObject({ ok: false });
    expect(planSheet(env("cred", { amt: "250.00", why: "Gutter guard left off" }, id(10)))).toMatchObject({ ok: true, path: `/api/payment-documents/${id(10)}/credit-memos`, body: { idempotencyKey: "key-1", amount: "250.00", reason: "Gutter guard left off" } });
    expect(planSheet(env("cred", { amt: "250.00", why: " " }, id(10)))).toMatchObject({ ok: false, err: { why: "Give the reason for the credit." } });
    expect(planSheet(env("hand", { what: `doc:${id(10)}`, ["to:" + id(60)]: "true" }))).toMatchObject({
      ok: true, path: "/api/deliveries", body: { idempotencyKey: "key-1", mode: "manual", purpose: "invoice", paymentDocumentId: id(10), recipients: [{ projectContactId: id(60), channel: "in_person" }] },
    });
    expect(planSheet(env("hand", { what: `rem:${id(10)}`, ["to:" + id(60)]: "true" }))).toMatchObject({ ok: true, body: { purpose: "payment_reminder", paymentDocumentId: id(10) } });
    expect(planSheet(env("hand", { what: `doc:${id(11)}`, ["to:" + id(60)]: "true" }))).toMatchObject({ body: { purpose: "receipt" } });
    expect(planSheet(env("hand", {}))).toMatchObject({ ok: false, err: { what: "Choose what is handed over.", to: "Choose who receives it." } });
  });

  it("sends the body once and says what the server answered", async () => {
    const sent: Array<{ url: string; init?: RequestInit }> = [];
    const reply = (status: number, body: unknown) => async (url: string, init?: RequestInit) => {
      sent.push({ url, init });
      return new Response(JSON.stringify(body), { status });
    };
    const plan = planSheet(env("pay", { what: "settled", inst: "Progress", amt: "1,000.00", payer: "Homeowner", date: "Dec 9", tender: "check" })) as Extract<ReturnType<typeof planSheet>, { ok: true }>;
    expect(await runSheet(reply(201, { status: "applied" }), plan)).toEqual({ done: true, notice: "Payment recorded" });
    expect(JSON.parse(String(sent[0]!.init!.body))).toMatchObject({ idempotencyKey: "key-1", amount: "1000.00" });
    expect(sent[0]!.url).toBe(`/api/agreements/${AG}/payments`);
    expect(await runSheet(reply(201, { status: "waiting", waitingFor: "no_schedule" }), plan)).toMatchObject({ done: true, notice: expect.stringContaining("Recorded, but not applied") });
    expect(await runSheet(reply(400, { error: "invalid", message: "occurredOn is a day between the agreement's first day (2026-12-01) and today.", field: "occurredOn" }), plan)).toMatchObject({ done: false, err: { date: expect.stringContaining("occurredOn") } });
    const sch = planSheet(env("sch", { a0: "3,000.00", a1: "3,000.00", a2: "3,250.00", u0: "a", u1: "b", u2: "c" })) as Extract<ReturnType<typeof planSheet>, { ok: true }>;
    expect(await runSheet(reply(409, { error: "schedule_moved", message: "The schedule changed since this page was loaded. Reload and enter it again." }), sch)).toMatchObject({ done: false, reload: true, msg: expect.stringContaining("schedule changed") });
    // Gates 2 (Carson, 2026-12-16): a rule that warns answers 409 acknowledge_required; the sheet is not refused, the warnings come back to be acknowledged.
    const ask = { warnings: [{ key: "payment.deposit_over_cap", text: "The deposit would pass the cap of $1,000.00.", values: {}, fingerprint: "f".repeat(64), acknowledged: null }] };
    expect(await runSheet(reply(409, { error: "acknowledge_required", message: ask.warnings[0]!.text, ...ask }), plan)).toEqual({ done: false, notice: "", msg: "", warnings: ask.warnings });
    expect(await runSheet(async () => Promise.reject(new TypeError("offline")), plan)).toMatchObject({ done: false, msg: expect.stringContaining("connection dropped") });
    expect(await moveDelivery(reply(200, { delivery: {} }), id(80), "approve")).toMatchObject({ done: true });
    expect(sent.at(-1)!.url).toBe(`/api/deliveries/${id(80)}/approve`);
    expect(await moveDelivery(reply(200, { status: "suppressed" }), id(80), "handoff")).toMatchObject({ done: false, reload: true });
  });

  it("a lost reply or a proxy's error page says it may or may not have been saved, never shows the page, and the retry carries the same key", async () => {
    const sent: string[] = [];
    const html = "<html><body>502 Bad Gateway</body></html>";
    const plan = planSheet(env("pay", { what: "settled", inst: "Progress", amt: "1,000.00", payer: "Homeowner", date: "Dec 9", tender: "check" })) as Extract<ReturnType<typeof planSheet>, { ok: true }>;
    const dropped = async (_u: string, init?: RequestInit) => { sent.push(String(init?.body)); throw new TypeError("offline"); };
    const proxy = async (_u: string, init?: RequestInit) => { sent.push(String(init?.body)); return new Response(html, { status: 502 }); };
    const a = await runSheet(dropped, plan);
    expect(a).toMatchObject({ done: false, msg: "The connection dropped, so it may or may not have been saved. Try again: it will not be recorded twice." });
    const b = await runSheet(proxy, plan);
    expect(b.done).toBe(false);
    expect(JSON.stringify(b)).not.toContain("Bad Gateway");
    expect(JSON.stringify(b)).toContain("may or may not have been saved");
    // The page keeps the key until a typed value changes: planning the same sheet again sends the same key.
    const again = planSheet(env("pay", { what: "settled", inst: "Progress", amt: "1,000.00", payer: "Homeowner", date: "Dec 9", tender: "check" })) as Extract<ReturnType<typeof planSheet>, { ok: true }>;
    await runSheet(dropped, again);
    expect(sent.map((s) => JSON.parse(s).idempotencyKey)).toEqual(["key-1", "key-1", "key-1"]);
    // A hand-over move has no key, so it promises nothing and reloads.
    for (const f of [dropped, proxy]) {
      const m = await moveDelivery(f, id(80), "approve");
      expect(m).toMatchObject({ done: false, reload: true, msg: expect.stringContaining("may or may not have moved") });
      expect(JSON.stringify(m)).not.toContain("recorded twice");
    }
  });
});

describe("the page's words", () => {
  it("has every fixed sentence this page writes in both word files, with the same markers", () => {
    const files = ["bag", "save", "data", "Payments"].map((f) => `app/pages/project/payments/${f}.ts${f === "Payments" ? "x" : ""}`);
    const found = new Set<string>();
    for (const f of files) for (const m of read(f).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(80);
    const bad: string[] = [];
    for (const w of found) {
      const k = wordKey(w);
      if ((en as Record<string, string>)[k] !== w && !Object.values(en).includes(w)) bad.push(`en: ${w}`);
      if ((en as Record<string, string>)[k] === w && !(es as Record<string, string>)[k]) bad.push(`es: ${w}`);
    }
    expect(bad).toEqual([]);
  });

  it("holds none of the design's sample names or job numbers", () => {
    const sentinels = sampleSentinels(read("fixtures/canvas/registry.ts")) as string[];
    const src = ["bag", "save", "data", "ui", "words", "repin-keys"].map((f) => read(`app/pages/project/payments/${f}.ts`)).join("\n") + read("app/pages/project/payments/Payments.tsx");
    expect(sentinels.filter((s) => src.includes(s))).toEqual([]);
  });
});
