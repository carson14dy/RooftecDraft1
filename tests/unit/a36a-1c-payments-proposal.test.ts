import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type Actions, type PaymentsInput, type UiState } from "../../app/pages/project/payments/bag";
import { LOADING, type PageData } from "../../app/pages/project/payments/data";
import { acceptProposal, decideProposal } from "../../app/pages/project/payments/proposal";
import { wordKey } from "../../app/pages/project/payments/words";
import type { ProposalView } from "../../app/pages/project/production/data";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Payments";
import { Kit } from "../../app/ui/generated/_shell/Kit";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A36a-1c: the Owner or an Admin accepts or returns a proposed work day on the Payments page's lien card. Synthetic data only; fetch is replaced, so no network is used.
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
const lien = { workDays: [], lastWorkDay: { known: false, reason: "no work day" }, lienDeadline: { known: false, reason: "no work day" }, lienDeadlineLabel: "provisional - counsel" };
const payments = (): Body => ({
  agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: null, schedule, summary,
  events: [], waiting: [], conflicts: [], documents: [], refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien,
}) as never;
const proposal = (o: Partial<ProposalView> = {}): ProposalView => ({ id: id(90), day: "2026-12-11", note: "Tear-off", status: "open", proposedBy: "u3", proposedAt: "2026-12-10T18:00:00.000Z", decidedAt: null, reason: null, workDayId: null, revision: 1, ...o });
const data = (proposals: PageData["proposals"]): PageData => ({ head, overview: "denied", payments: payments(), agreement: { project: { id: JOB }, can: { manage: true }, contacts: [] }, deliveries: { deliveries: [] }, balance: "skipped", levels: LEVELS, proposals }) as never;
const input = (d: PageData, over: Partial<PaymentsInput> = {}): PaymentsInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
type Wd = { prop: boolean; propLine: string; propNote: string; propHasNote: boolean; propOwner: boolean; accept: () => void; ret: () => void; off: boolean };
const bag = (d: PageData, over: Partial<PaymentsInput> = {}) => paymentsBag(input(d, over)) as Record<string, any>;
const wd = (d: PageData, over: Partial<PaymentsInput> = {}) => bag(d, over).pgWd as Wd;
const html = (b: Record<string, unknown>) => renderToStaticMarkup(Page(b as never)) + renderToStaticMarkup(PageAfter(b as never)) + renderToStaticMarkup(Kit(b as never));

describe("the proposed day on the lien card", () => {
  it("shows the open proposal to the Owner or an Admin with the day, the date it was proposed and the note, and the two controls", () => {
    const w = wd(data({ proposals: [proposal()] }));
    expect(w.prop).toBe(true);
    expect(w.propLine).toBe("Proposed by the General contractor on Dec 10, 2026: Dec 11, 2026");
    expect([w.propHasNote, w.propNote]).toEqual([true, "“Tear-off”"]);
    expect(w.propOwner).toBe(true);
    expect(w.off).toBe(false);
    const page = html(bag(data({ proposals: [proposal()] })));
    expect(page).toContain("Proposed by the General contractor on Dec 10, 2026: Dec 11, 2026");
    expect(page).toContain("Return…");
    expect(page).toContain("A proposed day does not move the lien deadline until the Owner or an Admin accepts it.");
  });

  it("draws nothing for no open proposal, a decided one, an unread, denied or loading read", () => {
    for (const p of [{ proposals: [] }, { proposals: [proposal({ status: "accepted" }), proposal({ id: id(91), status: "returned", reason: "x" })] }, "denied", "unavailable", "loading", "skipped", undefined] as Array<PageData["proposals"]>) {
      const w = wd(data(p));
      expect([w.prop, w.propOwner, w.propLine, w.propHasNote]).toEqual([false, false, "", false]);
    }
    expect(wd({ ...LOADING, head } as never).prop).toBe(false);
  });

  it("has no note line when the proposal has no note, and holds Accept while offline or busy", () => {
    expect(wd(data({ proposals: [proposal({ note: null })] })).propHasNote).toBe(false);
    expect(wd(data({ proposals: [proposal()] }), { online: false }).off).toBe(true);
    expect(wd(data({ proposals: [proposal()] }), { ui: { ...NO_UI, busy: true } }).off).toBe(true);
  });

  it("Accept names the proposal; Return… opens the reason dialog for it", () => {
    const calls: unknown[] = [];
    const act: Actions = { ...NO_ACTIONS, wdAccept: (x) => calls.push(["accept", x]), open: (sheet, init) => calls.push(["open", sheet, init?.workFix]) };
    const w = wd(data({ proposals: [proposal()] }), { act });
    w.accept();
    w.ret();
    expect(calls).toEqual([["accept", id(90)], ["open", "ret", id(90)]]);
  });

  it("draws the reason dialog (K6) while Return… is open, with the reason typed, its count and the refusal", () => {
    const ui: UiState = { ...NO_UI, sheet: "ret", workFor: id(90), f: { text: "Not the day" }, err: {}, msg: "This proposal is accepted." };
    const calls: string[] = [];
    const b = bag(data({ proposals: [proposal()] }), { ui, act: { ...NO_ACTIONS, wdReturn: () => calls.push("return"), field: (k, v) => calls.push(k + "=" + v) } });
    expect(b.shp.K6).toBe(true);
    expect(b.shp.P68).toBe(false);
    expect(b.kitOn).toEqual({ K6: true, P68: false });
    expect(b.kitSheetTitle).toBe("Return the proposed day");
    expect(b.kitR.label).toBe("Why it goes back to the General contractor");
    expect(b.kitR.confirm).toBe("Return");
    expect(b.kitR.count).toBe("11 / 500");
    expect(b.kitMsg).toBe("This proposal is accepted.");
    b.kitIn.text({ target: { value: "More words" } });
    b.kitRConfirm();
    expect(calls).toEqual(["text=More words", "return"]);
    const page = html(b);
    expect(page).toContain("Return the proposed day");
    expect(page).toContain("Why it goes back to the General contractor");
    expect(bag(data({ proposals: [proposal()] })).shp.K6).toBe(false);
  });

  it("holds Return while busy or offline and says why; an empty reason shows under the field", () => {
    const ui: UiState = { ...NO_UI, sheet: "ret", workFor: id(90), err: { reason: "Enter the reason." } };
    const b = bag(data({ proposals: [proposal()] }), { ui, online: false });
    expect(b.kitOffHold).toBe(true);
    expect(b.kitOffLine).toBe("Returning a work day needs a connection. Nothing was saved.");
    expect(b.kitErr.text).toBe("Enter the reason.");
    expect(bag(data({ proposals: [proposal()] }), { ui: { ...ui, busy: true } }).kitOffHold).toBe(true);
  });
});

describe("what a decision sends", () => {
  const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  function answer(status: number, json: unknown) {
    vi.stubGlobal("fetch", async (path: string, init: { method: string; body?: string }) => {
      calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : {} });
      return { ok: status < 400, status, text: async () => JSON.stringify(json) };
    });
  }
  afterEach(() => {
    calls.length = 0;
    vi.unstubAllGlobals();
  });
  const env = (over: Record<string, unknown> = {}) => ({ id: id(90), decision: "accepted" as const, reason: "", online: true, busy: { current: false }, keys: new Map(), ...over });

  it("accept sends the decision on a key and nothing else; return sends the trimmed reason", async () => {
    answer(200, { proposal: {} });
    const e = env();
    expect(await decideProposal(e)).toEqual({ done: true, notice: "Work day accepted." });
    const r = env({ decision: "returned", reason: "  Not that day " });
    expect(await decideProposal(r)).toEqual({ done: true, notice: "Work day returned." });
    expect(calls.map((c) => [c.method, c.path, Object.keys(c.body).sort(), c.body.decision, c.body.reason])).toEqual([
      ["POST", `/api/work-day-proposals/${id(90)}/decision`, ["decision", "idempotencyKey"], "accepted", undefined],
      ["POST", `/api/work-day-proposals/${id(90)}/decision`, ["decision", "idempotencyKey", "reason"], "returned", "Not that day"],
    ]);
  });

  it("a return needs a reason and sends nothing without one; the same words replay the key, other words are a new one", async () => {
    answer(200, { proposal: {} });
    const keys = new Map();
    expect(await decideProposal(env({ decision: "returned", reason: "  ", keys }))).toMatchObject({ done: false, err: { reason: "Enter the reason." } });
    expect(calls).toHaveLength(0);
    await decideProposal(env({ decision: "returned", reason: "A", keys }));
    await decideProposal(env({ decision: "returned", reason: "A", keys }));
    await decideProposal(env({ decision: "returned", reason: "B", keys }));
    const k = calls.map((c) => c.body.idempotencyKey);
    expect(k[0]).toBe(k[1]);
    expect(k[2]).not.toBe(k[0]);
  });

  it("offline sends nothing and says so; two quick presses send one request", async () => {
    answer(200, { proposal: {} });
    expect(await decideProposal(env({ online: false }))).toEqual({ done: false, msg: "Accepting a work day needs a connection. Nothing was saved." });
    expect(await decideProposal(env({ decision: "returned", reason: "x", online: false }))).toEqual({ done: false, msg: "Returning a work day needs a connection. Nothing was saved." });
    expect(calls).toHaveLength(0);
    const shared = { busy: { current: false }, keys: new Map() };
    const [a, b] = await Promise.all([decideProposal(env(shared)), decideProposal(env(shared))]);
    expect(calls).toHaveLength(1);
    expect([a, b].filter((x) => x === null)).toHaveLength(1);
    expect(shared.busy.current).toBe(false);
  });

  it("a 409 gives the server's sentence and asks for a new read, and the next try is a new intent", async () => {
    answer(409, { error: "already_decided", message: "This proposal is returned." });
    const keys = new Map();
    expect(await decideProposal(env({ keys }))).toEqual({ done: false, msg: "This proposal is returned.", reload: true });
    answer(200, { proposal: {} });
    await decideProposal(env({ keys }));
    expect(calls[0]!.body.idempotencyKey).not.toBe(calls[1]!.body.idempotencyKey);
  });
});

describe("Accept holds the page busy while its request runs", () => {
  const calls: string[] = [];
  const log: boolean[] = [];
  function answer(status: number, json: unknown, gate?: Promise<void>) {
    vi.stubGlobal("fetch", async (path: string) => {
      calls.push(path);
      await gate;
      return { ok: status < 400, status, text: async () => JSON.stringify(json) };
    });
  }
  afterEach(() => {
    calls.length = 0;
    log.length = 0;
    vi.unstubAllGlobals();
  });
  const env = (over: Record<string, unknown> = {}) => ({ id: id(90), decision: "accepted" as const, reason: "", online: true, busy: { current: false }, keys: new Map(), ...over });
  const hold = (on: boolean) => void log.push(on);

  it("is busy during the request, and Accept is held then; busy is cleared after done", async () => {
    let open!: () => void;
    answer(200, { proposal: {} }, new Promise<void>((r) => (open = r)));
    let busy = false;
    const e = env();
    const run = acceptProposal(e, (on) => ((busy = on), hold(on)));
    expect(busy).toBe(true);
    expect(wd(data({ proposals: [proposal()] }), { ui: { ...NO_UI, busy } }).off).toBe(true);
    open();
    expect(await run).toEqual({ done: true, notice: "Work day accepted." });
    expect([busy, log]).toEqual([false, [true, false]]);
    expect(wd(data({ proposals: [proposal()] }), { ui: { ...NO_UI, busy } }).off).toBe(false);
  });

  it("is cleared after a refusal, a 409 and offline", async () => {
    answer(422, { error: "x", message: "No." });
    expect(await acceptProposal(env(), hold)).toMatchObject({ done: false, msg: "No." });
    answer(409, { error: "already_decided", message: "This proposal is returned." });
    expect(await acceptProposal(env(), hold)).toMatchObject({ done: false, reload: true });
    expect(await acceptProposal(env({ online: false }), hold)).toMatchObject({ done: false });
    expect(log).toEqual([true, false, true, false, true, false]);
  });

  it("leaves another decision's busy alone when its own press is null", async () => {
    answer(200, { proposal: {} });
    const o = await acceptProposal(env({ busy: { current: true } }), hold);
    expect(o).toBeNull();
    expect(calls).toHaveLength(0);
    expect(log).toEqual([]);
  });
});

describe("the words", () => {
  it("holds every new sentence in both word files", () => {
    for (const w of ["Proposed by the General contractor on {1}: {2}", "Return the proposed day", "Why it goes back to the General contractor", "Return", "Accepting a work day", "Returning a work day", "Close the return sheet", "The day is not counted and the lien deadline does not move."]) {
      const k = wordKey(w);
      expect((en as Record<string, string>)[k] === w || Object.values(en).includes(w), `en: ${w}`).toBe(true);
      if ((en as Record<string, string>)[k] === w) expect((es as Record<string, string>)[k], `es: ${w}`).toBeTruthy();
    }
    expect(readFileSync(new URL("../../app/pages/project/production/bag.ts", import.meta.url), "utf8")).not.toContain("Accepting a proposed day is not on these pages");
  });
});
