import { describe, expect, it } from "vitest";

import { checkSchedule, ledgerSummary, type InstallmentAmounts, type LedgerEvent } from "../src/payments";
import {
  RESCHEDULE_REFUSALS,
  type LineageVersion,
  changeTotals,
  contractTotal,
  contractVersion,
  rescheduleForChange,
} from "../src/change-order";
import { known } from "../src/unknown";
import { fixture } from "./fixture-input";

// FX10 change half (T15, CG10, C.4; D2 signed 2026-11-16) from fixtures/golden/fx10-change-order.json.

interface Amounts { deposit: string; progress: string; final: string }
interface RState { finalInvoiced: boolean; credits: string; finalPaid: string }
interface Lin { id: string; number: number; state: LineageVersion["state"]; amendsId: string | null; totalCents: string | null }
interface Fx {
  status: string;
  constantsVersion: string;
  cases: {
    id: string;
    totals?: { old: string; next: string };
    reschedule?: { old: Amounts; change: string; state: RState };
    refusals?: { why: string; old: Amounts; change: string; state: RState; expect: string }[];
    rootId?: string;
    lineage?: Lin[];
    expect: Record<string, unknown> & { installments?: Amounts; contract?: string };
  }[];
}
interface Ledger {
  cases: { id: string; ledger?: { contract: string; events: { id: string; kind: LedgerEvent["kind"]; amount: string; installment: LedgerEvent["installment"]; relatesTo: string | null; mode: LedgerEvent["mode"]; payer: LedgerEvent["payer"] }[] } }[];
}

const f = fixture<Fx>("fx10-change-order.json");
const c = (id: string) => {
  const found = f.cases.find((x) => x.id === id);
  if (!found) throw new Error(id);
  return found;
};
const amounts = (a: Amounts): InstallmentAmounts => ({ deposit: BigInt(a.deposit), progress: BigInt(a.progress), final: BigInt(a.final) });
const rstate = (s: RState) => ({ finalInvoiced: s.finalInvoiced, credits: BigInt(s.credits), finalPaid: BigInt(s.finalPaid) });
const lineage = (l: Lin[]): LineageVersion[] => l.map((v) => ({ ...v, totalCents: v.totalCents === null ? null : BigInt(v.totalCents) }));

describe("FX10 change order fixture", () => {
  it("is signed 2026-11-16, constants 0.5, with the four cases", () => {
    expect(f.status.startsWith("signed 2026-11-16")).toBe(true);
    expect(f.constantsVersion).toBe("0.5");
    expect(f.cases.map((x) => x.id)).toEqual(["FX10-c1", "FX10-c2", "FX10-c3", "FX10-c4"]);
  });

  it("FX10-c1: totals 10,000 + 1,200 = 11,200", () => {
    const t = c("FX10-c1").totals!;
    const e = c("FX10-c1").expect as unknown as Record<string, string>;
    expect(changeTotals(BigInt(t.old), BigInt(t.next))).toEqual({ old: BigInt(e.old ?? "0"), change: BigInt(e.change ?? "0"), next: BigInt(e.next ?? "0") });
    expect(() => changeTotals(0n, 100n)).toThrow(RangeError);
    expect(() => changeTotals(100n, 0n)).toThrow(RangeError);
    expect(() => changeTotals(100n, -1n)).toThrow(RangeError);
    expect(changeTotals(100n, 60n)).toEqual({ old: 100n, change: -40n, next: 60n });
    expect(changeTotals(100n, 100n).change).toBe(0n);
  });

  it("FX10-c2: schedule n+1 sums to the new contract and gives FX10-m1's ledger", () => {
    const k = c("FX10-c2");
    const r = k.reschedule!;
    const old = amounts(r.old);
    const before = { ...old };
    const res = rescheduleForChange(old, BigInt(r.change), rstate(r.state));
    expect(old).toEqual(before);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.installments).toEqual(amounts(k.expect.installments!));
    expect(Object.isFrozen(res.installments)).toBe(true);
    expect(res.installments).not.toBe(old);
    const contract = BigInt(k.expect.contract!);
    expect(checkSchedule({ contract, amounts: res.installments, rule: null })).toEqual({ ok: true, capCheck: "not_checked_mny7_unset" });

    const m1 = fixture<Ledger>("fx09-installments.json").cases.find((x) => x.id === "FX10-m1")!.ledger!;
    expect(BigInt(m1.contract)).toBe(contract);
    const s = ledgerSummary({
      contract,
      installments: known(res.installments),
      invoicedThrough: null,
      invoicedDue: 0n,
      credits: 0n,
      installmentCredits: { deposit: 0n, progress: 0n, final: 0n },
      events: m1.events.map((e) => ({ ...e, amount: BigInt(e.amount) })),
    });
    expect(s.collected).toBe(650000n);
    expect(s.outstanding).toBe(470000n);
    expect(s.receivable).toBe(0n);
    expect(s.remainingNotInvoiced).toEqual(known(470000n));
  });

  it("FX10-c3: the four refusals, in order", () => {
    for (const r of c("FX10-c3").refusals!) {
      expect(rescheduleForChange(amounts(r.old), BigInt(r.change), rstate(r.state)), r.why).toEqual({ ok: false, code: r.expect });
    }
    const old = amounts({ deposit: "300000", progress: "400000", final: "300000" });
    const ok = { finalInvoiced: false, credits: 0n, finalPaid: 0n };
    expect(() => rescheduleForChange(old, 1n, { ...ok, credits: -1n })).toThrow(RangeError);
    expect(() => rescheduleForChange(old, 1n, { ...ok, finalPaid: -1n })).toThrow(RangeError);
    expect(() => rescheduleForChange({ ...old, deposit: 0n }, 1n, ok)).toThrow(RangeError);
    // A final paid exactly equal to the new final is allowed.
    expect(rescheduleForChange(old, -100000n, { ...ok, finalPaid: 200000n }).ok).toBe(true);
  });

  it("FX10-c4: the contract is the highest accepted version in the root's lineage", () => {
    const k = c("FX10-c4");
    const l = lineage(k.lineage!);
    expect(contractVersion(l, k.rootId!).id).toBe("v2");
    expect(contractTotal(l, k.rootId!)).toBe(1120000n);
    const l2 = l.map((v) => (v.id === "v2" ? { ...v, state: "approved" as const } : v));
    expect(contractVersion(l2, "v1").id).toBe("v1");
    expect(contractTotal(l2, "v1")).toBe(1000000n);
    const l3 = l.map((v) => (v.id === "v1" ? { ...v, state: "issued" as const } : { ...v, state: "approved" as const }));
    expect(() => contractVersion(l3, "v1")).toThrow(TypeError);
    expect(() => contractVersion(l, "missing")).toThrow(TypeError);
    expect(() => contractTotal(l.map((v) => (v.id === "v2" ? { ...v, totalCents: null } : v)), "v1")).toThrow(TypeError);
    expect(() => contractTotal(l.map((v) => (v.id === "v2" ? { ...v, totalCents: 0n } : v)), "v1")).toThrow(TypeError);
  });

  it("names the refusals in order", () => {
    expect(RESCHEDULE_REFUSALS).toEqual(["final_invoiced", "schedule_has_credits", "final_not_positive", "final_below_paid"]);
  });
});
