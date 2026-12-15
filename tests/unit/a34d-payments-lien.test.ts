import { describe, expect, it, vi } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput, type UiState } from "../../app/pages/project/payments/bag";
import type { PageData } from "../../app/pages/project/payments/data";
import { parseDay, planSheet, runSheet } from "../../app/pages/project/payments/save";

// A34d1, ticket 2: the lien card's work-day controls (add a work day, correct a work day). The proposed day (accept, return) stays hidden. Synthetic data only.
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
const wd = (n: number, day: string, o: Record<string, unknown> = {}) => ({ id: id(n), day, correctsId: null, note: null, superseded: false, entered: { userId: "u1", name: "Wren Tester", at: "2026-12-05T18:00:00Z" }, ...o });
const lienOf = (workDays: unknown[], deadline: unknown = { known: false, reason: "no work day" }) => ({ workDays, lastWorkDay: workDays.length ? maybe("2026-12-05") : { known: false, reason: "no work day" }, lienDeadline: deadline, lienDeadlineLabel: "provisional - counsel" });
const full = (o: Record<string, unknown> = {}): Body => ({
  agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: null, schedule, summary,
  events: [], waiting: [], conflicts: [], documents: [], refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien: lienOf([]), ...o,
}) as never;
const data = (payments: Body): PageData => ({ head, overview: "denied", payments, agreement: { project: { id: JOB }, can: { manage: true }, contacts: [] }, deliveries: { deliveries: [] }, balance: "skipped", levels: LEVELS }) as never;
const input = (d: PageData, over: Partial<PaymentsInput> = {}): PaymentsInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
const today = "2026-12-10";
type Wd = { add: boolean; addGo: () => void; rows: Array<{ day: string; fix: boolean; fixAria: string; fixGo: () => void; struck: boolean }>; prop: boolean; propOwner: boolean; propNot: boolean; accept: () => void; ret: () => void };
const pgWd = (b: Record<string, unknown>) => b.pgWd as Wd;
const two = full({ lien: lienOf([wd(1, "2026-12-03"), wd(2, "2026-12-04", { superseded: true }), wd(3, "2026-12-05", { correctsId: id(2) })], maybe("2027-01-20")) });

describe("the lien card's work-day controls", () => {
  it("are drawn for the Owner or an Admin who can manage an executed agreement, on live rows only", () => {
    const w = pgWd(paymentsBag(input(data(two))));
    expect(w.add).toBe(true);
    expect(w.rows.map((r) => [r.day, r.fix, r.struck])).toEqual([["Dec 3, 2026", true, false], ["Dec 4, 2026", false, true], ["Dec 5, 2026", true, false]]);
    expect(w.rows[0]!.fixAria).toBe("Correct the work day Dec 3, 2026");
  });

  it("are absent when the server says the viewer cannot manage, when the agreement is cancelled, and for every other role", () => {
    expect(pgWd(paymentsBag(input(data(full({ ...two, can: { manage: false } }))))).add).toBe(false);
    expect(pgWd(paymentsBag(input(data(full({ lien: (two as never as { lien: unknown }).lien, can: { manage: false } }))))).rows.every((r) => !r.fix)).toBe(true);
    const cancelled = pgWd(paymentsBag(input(data(full({ agreement: { id: AG, state: "cancelled", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, lien: (two as never as { lien: unknown }).lien })))));
    expect(cancelled.add).toBe(false);
    expect(cancelled.rows.every((r) => !r.fix)).toBe(true);
    for (const role of ["project_manager", "estimator", "general_contractor", "crew"] as const) {
      const b = paymentsBag(input({ ...data(two), payments: "skipped", balance: { balance: { word: "Outstanding" } } } as never, { role }));
      expect(pgWd(b).add, role).toBe(false);
      expect(pgWd(b).rows, role).toEqual([]);
    }
  });

  it("open the sheet: Add with an empty day, Correct with the row's own day and its id", () => {
    const open = vi.fn();
    const w = pgWd(paymentsBag(input(data(two), { act: { ...NO_ACTIONS, open } })));
    w.addGo();
    expect(open).toHaveBeenLastCalledWith("wd", { f: {} });
    w.rows[0]!.fixGo();
    expect(open).toHaveBeenLastCalledWith("wd", { f: { day: "Dec 3, 2026" }, workFix: id(1) });
  });

  it("draw the sheet (P-68) for add and for correct, with the lien deadline as the server read it", () => {
    const add = paymentsBag(input(data(two), { ui: { ...NO_UI, sheet: "wd" } }));
    expect(add.shp).toMatchObject({ P68: true });
    expect(add).toMatchObject({ kitSheetS: true, kitSheetId: "P-68", kitSheetTitle: "Add a work day", kitOn: { P68: true } });
    expect(add.kitWd).toMatchObject({ fix: false, old: "", label: "Add", now: "Lien deadline now: Jan 20, 2027" });
    // Owner 11: the day field's placeholder is today's day (Chicago), the form parseDay reads; no sample text.
    expect(add.kitPh).toMatchObject({ day: "Dec 10, 2026" });
    expect(parseDay((add.kitPh as { day: string }).day, "2026-12-10")).toBe("2026-12-10");
    expect(add.kitStaleLine).toBe("This changed since you opened it.");
    const fix = paymentsBag(input(data(two), { ui: { ...NO_UI, sheet: "wd", workFor: id(1) } as UiState }));
    expect(fix).toMatchObject({ kitSheetTitle: "Correct a work day" });
    expect(fix.kitWd).toMatchObject({ fix: true, old: "Dec 3, 2026", label: "Correct" });
    const unknown = paymentsBag(input(data(full()), { ui: { ...NO_UI, sheet: "wd" } }));
    expect((unknown.kitWd as { now: string }).now).toBe("Lien deadline now: unknown");
    expect(paymentsBag(input(data(two))).shp).toMatchObject({ P68: false });
  });

  it("show the server's sentence on the sheet, hold Save while busy or offline", () => {
    const refused = paymentsBag(input(data(two), { ui: { ...NO_UI, sheet: "wd", msg: "day is between the executed day (2026-12-01) and today (2026-12-10)." } }));
    expect((refused.kitErr as { day: string }).day).toBe("day is between the executed day (2026-12-01) and today (2026-12-10).");
    const field = paymentsBag(input(data(two), { ui: { ...NO_UI, sheet: "wd", err: { day: "Enter the day, like Thu Nov 12." } } }));
    expect(field).toMatchObject({ kitErr: { day: "Enter the day, like Thu Nov 12." }, kitBad: { day: "true" } });
    expect(paymentsBag(input(data(two), { ui: { ...NO_UI, sheet: "wd", busy: true } }))).toMatchObject({ kitOffHold: true });
    expect(paymentsBag(input(data(two), { online: false, ui: { ...NO_UI, sheet: "wd" } }))).toMatchObject({ kitOffHold: true, kitOffLine: "Recording a work day needs a connection. Nothing was saved." });
  });

  it("keep the proposed day hidden: no proposal, no Accept, no Return, and nothing a click could do", () => {
    const act = { ...NO_ACTIONS, open: vi.fn(), notice: vi.fn(), save: vi.fn() };
    const w = pgWd(paymentsBag(input(data(two), { act })));
    expect([w.prop, w.propOwner, w.propNot]).toEqual([false, false, false]);
    w.accept();
    w.ret();
    expect(act.open).not.toHaveBeenCalled();
    expect(act.notice).not.toHaveBeenCalled();
    expect(act.save).not.toHaveBeenCalled();
  });
});

describe("callbacks and warranty visits among the work days", () => {
  const mixed = full({ lien: lienOf([wd(1, "2026-12-03"), wd(4, "2026-12-06", { kind: "callback" }), wd(5, "2026-12-07", { kind: "warranty_visit" }), wd(6, "2026-12-08", { kind: "work" })], maybe("2027-01-20")) });
  const env = (f: Record<string, string>, workFor = "") => ({ ui: { sheet: "wd" as const, f, creditFor: "", workFor } as never, p: mixed as never, a: {} as never, deliveries: [], today, key: "key-1" });

  it("offer Correct on work days only, never on a callback or a warranty visit", () => {
    const w = pgWd(paymentsBag(input(data(mixed))));
    expect(w.rows.map((r) => [r.day, r.fix])).toEqual([["Dec 3, 2026", true], ["Dec 6, 2026", false], ["Dec 7, 2026", false], ["Dec 8, 2026", true]]);
    expect(w.rows[1]!.fixAria).toBe("");
    // A row the page cannot correct is not opened as a correction either.
    const fix = paymentsBag(input(data(mixed), { ui: { ...NO_UI, sheet: "wd", workFor: id(4) } as UiState }));
    expect(fix.kitWd).toMatchObject({ old: "" });
  });

  it("the already-on-the-list check ignores callback and warranty days, and still holds a work day", () => {
    const added = planSheet(env({ day: "2026-12-06" }));
    expect(added).toMatchObject({ ok: true, body: { idempotencyKey: "key-1", day: "2026-12-06" } });
    expect(planSheet(env({ day: "2026-12-07" }))).toMatchObject({ ok: true });
    expect(planSheet(env({ day: "2026-12-08" }))).toMatchObject({ ok: false, err: { day: "That day is already on the list." } });
  });

  it("a correction of a work day sends correctsId and no kind (the server's default, and its kind rule, is a work day); a callback row cannot be corrected", () => {
    const plan = planSheet(env({ day: "2026-12-09" }, id(6)));
    expect(plan).toMatchObject({ ok: true, body: { idempotencyKey: "key-1", day: "2026-12-09", correctsId: id(6) } });
    expect(plan.ok && "kind" in (plan.body as object)).toBe(false);
    expect(planSheet(env({ day: "2026-12-09" }, id(4)))).toMatchObject({ ok: false });
  });
});

describe("the work-day bodies", () => {
  const env = (f: Record<string, string>, workFor = "", p: Body = two) => ({
    ui: { sheet: "wd" as const, f, creditFor: "", workFor } as never, p: p as never, a: {} as never, deliveries: [], today, key: "key-1",
  });
  const ok = (e: ReturnType<typeof env>) => {
    const plan = planSheet(e);
    if (!plan.ok) throw new Error(plan.msg);
    return plan;
  };

  it("add: the typed day as an ISO day, the note when there is one, the key, no correctsId", () => {
    const plan = ok(env({ day: "Thu Dec 10", note: "  Tear-off  " }));
    expect(plan.path).toBe(`/api/agreements/${AG}/work-days`);
    expect(plan.body).toEqual({ idempotencyKey: "key-1", day: "2026-12-10", note: "Tear-off" });
    expect(ok(env({ day: "2026-12-09", note: "  " })).body).toEqual({ idempotencyKey: "key-1", day: "2026-12-09" });
  });

  it("correct: the same, with correctsId of the row; its own day is not a duplicate", () => {
    expect(ok(env({ day: "Dec 8, 2026" }, id(1))).body).toEqual({ idempotencyKey: "key-1", day: "2026-12-08", correctsId: id(1) });
    expect(ok(env({ day: "Dec 3, 2026" }, id(1))).body).toMatchObject({ day: "2026-12-03", correctsId: id(1) });
  });

  it("holds an empty, unreadable, future or listed day, a long note, and a row that is no longer live", () => {
    expect(planSheet(env({ day: "" }))).toMatchObject({ ok: false, err: { day: "Enter the day, like Thu Nov 12." } });
    expect(planSheet(env({ day: "soon" }))).toMatchObject({ ok: false, err: { day: "Enter the day, like Thu Nov 12." } });
    expect(planSheet(env({ day: "2026-12-11" }))).toMatchObject({ ok: false, err: { day: "A work day cannot be in the future." } });
    expect(planSheet(env({ day: "2026-12-03" }))).toMatchObject({ ok: false, err: { day: "That day is already on the list." } });
    expect(planSheet(env({ day: "2026-12-09", note: "x".repeat(501) }))).toMatchObject({ ok: false });
    expect(planSheet(env({ day: "2026-12-09" }, id(2)))).toMatchObject({ ok: false });
    expect(planSheet(env({ day: "2026-12-09" }, id(99)))).toMatchObject({ ok: false });
  });

  it("is sent with the key; says the lien deadline the server answered; shows a refusal; a lost reply may or may not have been saved", async () => {
    const plan = ok(env({ day: "2026-12-09" }));
    const sent: Array<{ url: string; body: string }> = [];
    const reply = (status: number, text: string) => async (url: string, init?: RequestInit) => {
      sent.push({ url, body: String(init?.body) });
      return new Response(text, { status });
    };
    expect(await runSheet(reply(201, JSON.stringify({ workDay: {}, lien: { lienDeadline: maybe("2027-01-20") } })), plan)).toEqual({ done: true, notice: "Work day Dec 9, 2026 recorded. Lien deadline Jan 20, 2027, provisional." });
    expect(JSON.parse(sent[0]!.body).idempotencyKey).toBe("key-1");
    expect(await runSheet(reply(200, JSON.stringify({ workDay: {}, lien: { lienDeadline: { known: false, reason: "no work day" } } })), plan)).toEqual({ done: true, notice: "Work day Dec 9, 2026 recorded. Lien deadline unknown." });
    expect(await runSheet(reply(400, JSON.stringify({ message: "day is between the executed day (2026-12-01) and today (2026-12-10).", field: "day" })), plan)).toMatchObject({ done: false, msg: "day is between the executed day (2026-12-01) and today (2026-12-10).", err: { day: expect.stringContaining("day is between") } });
    expect(await runSheet(reply(409, JSON.stringify({ error: "already_corrected", message: "That work day already has a correction." })), plan)).toMatchObject({ done: false, msg: "That work day already has a correction.", reload: true });
    const lost = await runSheet(async () => { throw new Error("offline"); }, plan);
    expect(lost.done).toBe(false);
    expect(lost.msg).toContain("may or may not have been saved");
    expect(lost.msg).toContain("will not be recorded twice");
    const unread = await runSheet(async () => new Response("<html>captive</html>", { status: 200 }), plan);
    expect(unread.done).toBe(false);
    expect(unread.msg).toContain("will not be recorded twice");
    expect(JSON.stringify(unread)).not.toContain("recorded.");
  });
});
