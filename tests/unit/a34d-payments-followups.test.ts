import { describe, expect, it, vi } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput, type UiState } from "../../app/pages/project/payments/bag";
import type { PageData } from "../../app/pages/project/payments/data";
import { planSheet, runSheet } from "../../app/pages/project/payments/save";

// A34d1, ticket 1: the ledger rows' follow-ups (settle, fail, release, refund, reverse) and the Refund card. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const maybe = <T>(v: T) => ({ known: true as const, value: v });
const LEVELS = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const inst = (kind: string, amount: string, paid = "0.00") => ({ kind, amount, dueUpon: "x", dueOn: null, lienWaiver: "none", paid, isPaid: maybe(false) });
const schedule = { known: true, id: id(40), number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null, settingsVersion: "v1", createdAt: "2026-12-01T16:00:00Z",
  installments: [inst("deposit", "3000.00"), inst("progress", "3000.00"), inst("final", "3250.00")] };
const ev = (n: number, kind: string, installment: string, amount: string, o: Record<string, unknown> = {}) => ({
  id: id(n), kind, amount, installment, relatesTo: null, payerType: "homeowner", payerContactId: null, occurredOn: "2026-12-02", tender: "check", reference: "4502", mode: "manual", modeLabel: "Manual",
  recorded: { userId: "u1", name: "Wren Tester", at: "2026-12-02T18:00:00Z" }, ...o,
});
const lien = { workDays: [], lastWorkDay: { known: false, reason: "no work day" }, lienDeadline: { known: false, reason: "no work day" }, lienDeadlineLabel: "Lien deadline (provisional)" };
const per = { amount: maybe("3000.00"), paid: "0.00", credited: "0.00", isPaid: maybe(false) };
const summary = { contract: "9250.00", collected: "0.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00", simulated: "0.00", invoiced: "0.00", credited: "0.00", receivable: "0.00", outstanding: "9250.00", overpaid: "0.00",
  remainingNotInvoiced: maybe("9250.00"), payout: { known: false, reason: "manual ledger: no payout" }, perInstallment: { deposit: per, progress: per, final: per } };
const full = (o: Record<string, unknown> = {}): Body => ({
  agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: null, schedule, summary,
  events: [], waiting: [], conflicts: [], documents: [], refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien, ...o,
}) as never;
const data = (payments: Body): PageData => ({ head, overview: "denied", payments, agreement: { project: { id: JOB }, can: { manage: true }, contacts: [] }, deliveries: { deliveries: [] }, balance: "skipped", levels: LEVELS }) as never;
const input = (d: PageData, over: Partial<PaymentsInput> = {}): PaymentsInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
type Row = { kind: string; acts: Array<{ label: string; aria: string; go: () => void }>; hasActs: boolean };
const rows = (b: Record<string, unknown>) => b.pgRowsList as Row[];
const labels = (b: Record<string, unknown>) => rows(b).map((r) => r.acts.map((a) => a.label));
const today = "2026-12-10";

describe("the ledger rows' follow-up controls", () => {
  it("draw by the old screen's rules, for the Owner or an Admin who can manage", () => {
    const pending = paymentsBag(input(data(full({ events: [ev(1, "pending", "progress", "3000.00")] }))));
    expect(labels(pending)).toEqual([["Settled…", "Failed…"]]);
    expect(rows(pending)[0]!.hasActs).toBe(true);
    const held = paymentsBag(input(data(full({ events: [ev(1, "held_by_mortgagee", "final", "3250.00")] }))));
    expect(labels(held)).toEqual([["Released…"]]);
    const settled = paymentsBag(input(data(full({ events: [ev(1, "settled", "deposit", "3000.00")] }))));
    expect(labels(settled)).toEqual([["Refund…", "Reverse…"]]);
    // A settled follow-up leaves the pending row without controls, and a reversed payment has none.
    const done = paymentsBag(input(data(full({ events: [ev(1, "pending", "progress", "3000.00"), ev(2, "settled", "progress", "3000.00", { relatesTo: id(1) })] }))));
    expect(labels(done)).toEqual([[], ["Refund…", "Reverse…"]]);
    const reversed = paymentsBag(input(data(full({ events: [ev(1, "settled", "deposit", "3000.00"), ev(2, "reversal", "deposit", "3000.00", { relatesTo: id(1) })] }))));
    expect(labels(reversed)).toEqual([[], []]);
  });

  it("are absent when the server says the viewer cannot manage payments, and for every other role", () => {
    const events = [ev(1, "pending", "progress", "3000.00")];
    expect(labels(paymentsBag(input(data(full({ events, can: { manage: false } })))))).toEqual([[]]);
    for (const role of ["project_manager", "estimator", "general_contractor", "crew"] as const) {
      const b = paymentsBag(input({ ...data(full({ events })), payments: "skipped", balance: { balance: { word: "Outstanding" } } } as never, { role }));
      expect(b.pgRowsList, role).toEqual([]);
      expect(b.pgFx, role).toMatchObject({ line: "" });
      expect(b.pgRf, role).toMatchObject({ on: false });
    }
  });

  it("open the matching sheet with the entry and the kind", () => {
    const open = vi.fn();
    const b = paymentsBag(input(data(full({ events: [ev(1, "settled", "deposit", "3000.00")] })), { act: { ...NO_ACTIONS, open }, now: new Date("2026-12-10T16:00:00Z") }));
    rows(b)[0]!.acts[0]!.go();
    expect(open).toHaveBeenLastCalledWith("ref", { f: { date: today }, follow: { id: id(1), kind: "refund" } });
    const p = paymentsBag(input(data(full({ events: [ev(1, "pending", "progress", "3000.00")] })), { act: { ...NO_ACTIONS, open } }));
    rows(p)[0]!.acts[1]!.go();
    expect(open).toHaveBeenLastCalledWith("fol", { f: { date: today }, follow: { id: id(1), kind: "failed" } });
  });

  it("draw the sheets from the chosen entry: PG-63 for settle, fail and release, PG-64 for refund and reverse", () => {
    const d = data(full({ events: [ev(1, "pending", "progress", "3000.00"), ev(3, "settled", "deposit", "2000.00")] }));
    const sheet = (ui: Partial<UiState>) => paymentsBag(input(d, { ui: { ...NO_UI, ...ui } }));
    const s = sheet({ sheet: "fol", followFor: id(1), followKind: "failed" });
    expect(s.shp).toMatchObject({ PG63: true, PG64: false });
    expect(s.pgFx).toMatchObject({ title: "Failed: progress payment, $3,000.00", fail: false, refund: false, reverse: false, btn: "Record failed" });
    const r = sheet({ sheet: "ref", followFor: id(3), followKind: "refund" });
    expect(r.shp).toMatchObject({ PG63: false, PG64: true });
    expect(r.pgFx).toMatchObject({ refund: true, most: "At most $2,000.00", left: "$2,000.00" });
    const v = sheet({ sheet: "ref", followFor: id(3), followKind: "reversal" });
    expect(v.pgFx).toMatchObject({ reverse: true, why: false, btn: "Record reversal" });
    expect(String((v.pgFx as { revLine: string }).revLine)).toContain("$2,000.00");
  });
});

describe("the follow-up bodies", () => {
  const events = [ev(1, "pending", "progress", "3000.00", { payerContactId: id(60) }), ev(3, "settled", "deposit", "2000.00")];
  const env = (ui: Partial<{ sheet: "fol" | "ref"; f: Record<string, string>; followFor: string; followKind: string }>, evs = events) => ({
    ui: { sheet: "fol" as const, f: { date: "2026-12-09" }, creditFor: "", followFor: id(1), followKind: "settled" as const, ...ui } as never,
    p: full({ events: evs }) as never, a: {} as never, deliveries: [], today, key: "key-1",
  });
  const body = (e: ReturnType<typeof env>) => {
    const plan = planSheet(e);
    if (!plan.ok) throw new Error(plan.msg);
    return plan;
  };

  it("settle, fail and release relate to the entry, with its own amount and no installment", () => {
    for (const [kind, ev0] of [["settled", events[0]!], ["failed", events[0]!], ["released_by_mortgagee", ev(5, "held_by_mortgagee", "final", "3250.00")]] as const) {
      const e = env({ followKind: kind, followFor: ev0.id }, [ev0]);
      const plan = body(e);
      expect(plan.path).toBe(`/api/agreements/${AG}/payments`);
      expect(plan.body).toEqual({ idempotencyKey: "key-1", kind, amount: ev0.amount, relatesTo: ev0.id, payerType: "homeowner", occurredOn: "2026-12-09", ...(ev0.payerContactId ? { payerContactId: ev0.payerContactId } : {}) });
      expect(plan.body).not.toHaveProperty("installment");
    }
  });

  it("a refund is typed, at most what is still settled; its tender is optional (A34d2 ticket 2b, GAP-3)", () => {
    const e = (f: Record<string, string>) => env({ sheet: "ref", followFor: id(3), followKind: "refund", f: { date: "2026-12-09", ...f } });
    const plan = body(e({ amt: "500.00", tender: "check" }));
    expect(plan.body).toEqual({ idempotencyKey: "key-1", kind: "refund", amount: "500.00", relatesTo: id(3), payerType: "homeowner", occurredOn: "2026-12-09", tender: "check" });
    expect(planSheet(e({ amt: "2,000.01", tender: "check" }))).toMatchObject({ ok: false, err: { amt: expect.stringContaining("$2,000.00") } });
    expect(planSheet(e({ amt: "", tender: "" }))).toMatchObject({ ok: false, err: { amt: expect.any(String) } });
    expect(planSheet(e({ amt: "5.00", tender: "" }))).toMatchObject({ ok: true, body: { amount: "5.00" } });
    expect(planSheet(e({ amt: "5.00", tender: "check", date: "2026-12-11" }))).toMatchObject({ ok: false, err: { date: "The date is in the future." } });
  });

  it("a reversal is for the whole amount still settled, after a part refund", () => {
    const part = [events[1]!, ev(4, "refund", "deposit", "500.00", { relatesTo: id(3) })];
    const plan = body(env({ sheet: "ref", followFor: id(3), followKind: "reversal" }, part));
    expect(plan.body).toMatchObject({ kind: "reversal", amount: "1500.00", relatesTo: id(3) });
  });

  it("an entry that has moved on is not sent", () => {
    const moved = [events[0]!, ev(2, "settled", "progress", "3000.00", { relatesTo: id(1) })];
    expect(planSheet(env({ followKind: "failed" }, moved))).toMatchObject({ ok: false });
  });

  it("is sent with the key, says what the server said, and a lost reply may or may not have been saved", async () => {
    const plan = body(env({}));
    const sent: Array<{ url: string; body: string }> = [];
    const reply = (status: number, text: string) => async (url: string, init?: RequestInit) => {
      sent.push({ url, body: String(init?.body) });
      return new Response(text, { status });
    };
    expect(await runSheet(reply(201, JSON.stringify({ status: "applied" })), plan)).toEqual({ done: true, notice: "Payment settled · $3,000.00 · progress" });
    expect(JSON.parse(sent[0]!.body).idempotencyKey).toBe("key-1");
    expect(await runSheet(reply(202, JSON.stringify({ status: "waiting", waitingFor: "earlier_entry" })), plan)).toMatchObject({ done: true, notice: expect.stringContaining("Recorded, but not applied") });
    expect(await runSheet(reply(422, JSON.stringify({ message: "A settled entry needs a pending one.", field: "occurredOn" })), plan)).toMatchObject({ done: false, msg: "A settled entry needs a pending one.", err: { date: "A settled entry needs a pending one." } });
    const lost = await runSheet(async () => { throw new Error("offline"); }, plan);
    expect(lost).toMatchObject({ done: false });
    expect(lost.msg).toContain("may or may not have been saved");
    expect(lost.msg).toContain("will not be recorded twice");
    expect(sent.length).toBe(3);
  });

  it("never sends the design's why, and a 2xx reply that cannot be read is not Recorded", async () => {
    for (const kind of ["settled", "failed", "released_by_mortgagee"] as const) {
      const ev0 = kind === "released_by_mortgagee" ? ev(5, "held_by_mortgagee", "final", "3250.00") : events[0]!;
      const plan = body(env({ followKind: kind, followFor: ev0.id, f: { date: "2026-12-09", why: "The check was returned unpaid" } }, [ev0]));
      expect(plan.body).not.toHaveProperty("why");
      expect(plan.body).not.toHaveProperty("reason");
    }
    const rev = body(env({ sheet: "ref", followFor: id(3), followKind: "reversal", f: { date: "2026-12-09", why: "Wrong job" } }));
    expect(rev.body).not.toHaveProperty("why");
    expect(rev.body).not.toHaveProperty("reason");
    for (const plan of [body(env({})), rev]) {
      const out = await runSheet(async () => new Response("<html>200 captive page</html>", { status: 200 }), plan);
      expect(out.done).toBe(false);
      expect(out.msg).toContain("may or may not have been saved");
      expect(out.msg).toContain("will not be recorded twice");
      expect(JSON.stringify(out)).not.toContain("Recorded");
      expect(JSON.stringify(out)).not.toContain("captive");
    }
  });
});

describe("the Refund card", () => {
  const cancelled = (refund: unknown) => data(full({ agreement: { id: AG, state: "cancelled", executedAt: "2026-12-01T16:00:00Z", refundDueBy: "2026-12-20" }, refund }));
  it("shows the owed amount and the due day from the payments read, and unknown when the server does not know", () => {
    const known = paymentsBag(input(cancelled({ owed: maybe("3000.00"), dueBy: maybe("2026-12-20") })));
    expect(known.pgRf).toMatchObject({ on: true, owed: "$3,000.00", due: "Dec 20, 2026" });
    const unknown = paymentsBag(input(cancelled({ owed: { known: false, reason: "amount unset" }, dueBy: { known: false, reason: "not recorded" } })));
    expect(unknown.pgRf).toMatchObject({ on: true, owed: "unknown", due: "unknown" });
    expect(JSON.stringify(unknown.pgRf)).not.toContain("$0.00");
  });
  it("is off while the agreement stands, and restock only says that no approved rule exists", () => {
    expect(paymentsBag(input(data(full()))).pgRf).toMatchObject({ on: false });
    const notice = vi.fn();
    const b = paymentsBag(input(cancelled({ owed: maybe("0.00"), dueBy: maybe("2026-12-20") }), { act: { ...NO_ACTIONS, notice } }));
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    (b.pgRf as { restock: () => void }).restock();
    expect(notice).toHaveBeenCalledTimes(1);
    expect(String(notice.mock.calls[0]![0])).toContain("no approved rule");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  it("a refund on a cancelled agreement is still offered on the settled payment", () => {
    const b = paymentsBag(input(data(full({ agreement: { id: AG, state: "cancelled", executedAt: "x", refundDueBy: null }, events: [ev(1, "settled", "deposit", "3000.00")] }))));
    expect(labels(b)).toEqual([["Refund…", "Reverse…"]]);
  });
});
