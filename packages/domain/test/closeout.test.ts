import { describe, expect, it } from "vitest";

import {
  LABOR_WARRANTY_NOT_SET,
  LABOR_WARRANTY_SUGGESTION,
  PAID_UNKNOWN_NO_LEDGER,
  PERMIT_FINAL_NOT_PASSED,
  WARRANTY_YEARS_NOT_SET,
  type ClosePermit,
  closeAllowed,
  closeoutCommissionBasis,
  completionAllowed,
  completionFlags,
  laborYearsSet,
  permitFinalPassed,
  stagesPresent,
} from "../src/closeout";
import { type InstallmentAmounts, type LedgerEvent, ledgerSummary } from "../src/payments";
import type { PhotoStage } from "../src/photos";
import { known, unknown } from "../src/unknown";
import { fixture } from "./fixture-input";

interface Named { cases: { id: string; completion?: { physical: { at: string; by: string }; paperwork: { at: string; by: string } }; ledger?: { contract: string; installments: Record<string, string>; events: (Omit<LedgerEvent, "amount"> & { amount: string })[] } }[] }
const c5 = fixture<Named>("t15-named-cases.json").cases.find((x) => x.id === "T15-C5")!;
const events: LedgerEvent[] = c5.ledger!.events.map((e) => ({ ...e, amount: BigInt(e.amount) }));
const summary = (ev: readonly LedgerEvent[], over: { credits?: bigint; installmentCredits?: Record<"deposit" | "progress" | "final", bigint> } = {}) =>
  ledgerSummary({
    contract: BigInt(c5.ledger!.contract),
    installments: known(Object.fromEntries(Object.entries(c5.ledger!.installments).map(([k, v]) => [k, BigInt(v)])) as unknown as InstallmentAmounts),
    invoicedThrough: over.credits ? "final" : null, invoicedDue: 0n, credits: over.credits ?? 0n, installmentCredits: over.installmentCredits, events: ev,
  });
const stages: PhotoStage[] = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"];
const photos = stages.map((stage) => ({ stage, synced: true }));
const docs = { certificate: true, warranty: true };
const marks = c5.completion!;
// The close gate also reads the permit and the company's labor years (A12a); these two are test inputs, not the company's values.
const gates = { permit: { required: "yes", status: "completed" } as ClosePermit, laborYears: 7 as number | null };

describe("T15-C5 complete but unpaid", () => {
  it("flags are independent: physical and paperwork true, paid known(false)", () => {
    const flags = completionFlags({ ...marks, ledger: summary(events) });
    expect(flags).toEqual({ physical: true, paperwork: true, paid: known(false) });
    expect(closeAllowed({ photos, openPunchItems: 0, documents: docs, flags, ...gates })).toEqual({ ok: false, codes: ["not_paid"] });
  });
  it("paid in full allows closing", () => {
    const more: LedgerEvent[] = [...events,
      { id: "s3", kind: "settled", amount: 420_000n, installment: "final", relatesTo: null, mode: "manual", payer: "homeowner" },
      { id: "s4", kind: "settled", amount: 50_000n, installment: "progress", relatesTo: null, mode: "manual", payer: "homeowner" }];
    const flags = completionFlags({ ...marks, ledger: summary(more) });
    expect(flags.paid).toEqual(known(true));
    expect(closeAllowed({ photos, openPunchItems: 0, documents: docs, flags, ...gates })).toEqual({ ok: true });
  });
  it("credits count: credit memos bring the outstanding balance to zero", () => {
    const ev = events.slice(0, 2); // collected 700000
    const flags = completionFlags({ ...marks, ledger: summary(ev, { credits: 420_000n, installmentCredits: { deposit: 0n, progress: 0n, final: 420_000n } }) });
    expect(flags.paid).toEqual(known(true));
  });
  it("pending money is not paid", () => {
    const ev: LedgerEvent[] = [
      { id: "s1", kind: "settled", amount: 700_000n, installment: "deposit", relatesTo: null, mode: "manual", payer: "homeowner" },
      { id: "p1", kind: "pending", amount: 420_000n, installment: "final", relatesTo: null, mode: "manual", payer: "homeowner" }];
    const s = summary(ev, { credits: 420_000n, installmentCredits: { deposit: 0n, progress: 0n, final: 420_000n } });
    expect(s.outstanding).toBe(0n);
    expect(completionFlags({ physical: null, paperwork: null, ledger: s }).paid).toEqual(known(false));
  });
  it("money held by the mortgagee is not paid", () => {
    const ev: LedgerEvent[] = [
      { id: "s1", kind: "settled", amount: 700_000n, installment: "deposit", relatesTo: null, mode: "manual", payer: "homeowner" },
      { id: "h1", kind: "held_by_mortgagee", amount: 420_000n, installment: "final", relatesTo: null, mode: "manual", payer: "mortgagee" }];
    const s = summary(ev, { credits: 420_000n, installmentCredits: { deposit: 0n, progress: 0n, final: 420_000n } });
    expect(s.outstanding).toBe(0n);
    expect(s.pending).toBe(0n);
    expect(s.heldByMortgagee).toBe(420_000n);
    expect(completionFlags({ physical: null, paperwork: null, ledger: s }).paid).toEqual(known(false));
  });
  it("no ledger: paid unknown", () => {
    const flags = completionFlags({ ...marks, ledger: null });
    expect(flags.paid).toEqual(unknown(PAID_UNKNOWN_NO_LEDGER));
    expect(closeAllowed({ photos, openPunchItems: 0, documents: docs, flags, ...gates })).toEqual({ ok: false, codes: ["paid_unknown"] });
  });
  it("three flags are independent", () => {
    const flags = { physical: false, paperwork: false, paid: known(true) };
    expect(closeAllowed({ photos, openPunchItems: 0, documents: docs, flags, ...gates })).toEqual({ ok: false, codes: ["physical_missing", "paperwork_missing"] });
    expect(completionFlags({ physical: null, paperwork: marks.paperwork, ledger: null })).toMatchObject({ physical: false, paperwork: true });
  });
  it("each of the eight combinations of the three flags is representable", () => {
    const paidEvents: LedgerEvent[] = [...events,
      { id: "s3", kind: "settled", amount: 420_000n, installment: "final", relatesTo: null, mode: "manual", payer: "homeowner" },
      { id: "s4", kind: "settled", amount: 50_000n, installment: "progress", relatesTo: null, mode: "manual", payer: "homeowner" }];
    for (const physical of [false, true]) for (const paperwork of [false, true]) for (const paid of [false, true]) {
      const flags = completionFlags({
        physical: physical ? marks.physical : null,
        paperwork: paperwork ? marks.paperwork : null,
        ledger: summary(paid ? paidEvents : events),
      });
      expect(flags, `${physical}/${paperwork}/${paid}`).toEqual({ physical, paperwork, paid: known(paid) });
    }
  });
});

describe("stages and completionAllowed", () => {
  const base = { photos, openPunchItems: 0, documents: docs, flags: { physical: false, paperwork: false, paid: known(false) }, ...gates };
  it("stagesPresent counts only synced photos, in stage order", () => {
    const p = photos.map((x) => (x.stage === "finished_cleanup" ? { ...x, synced: false } : x));
    expect(stagesPresent(p)).toEqual({ present: stages.slice(0, 3), missing: ["finished_cleanup"] });
  });
  it("physical", () => {
    const p = photos.map((x) => (x.stage === "finished_cleanup" ? { ...x, synced: false } : x));
    expect(completionAllowed("physical", { ...base, photos: p, openPunchItems: 1 })).toEqual({ ok: false, codes: ["missing_stage_photo:finished_cleanup", "punch_open"] });
    expect(completionAllowed("physical", base)).toEqual({ ok: true });
    expect(() => completionAllowed("physical", { ...base, openPunchItems: -1 })).toThrow(RangeError);
    expect(() => completionAllowed("physical", { ...base, openPunchItems: 1.5 })).toThrow(RangeError);
  });
  it("paperwork", () => {
    expect(completionAllowed("paperwork", { ...base, documents: { certificate: true, warranty: false } })).toEqual({ ok: false, codes: ["warranty_missing"] });
    expect(completionAllowed("paperwork", { ...base, documents: { certificate: false, warranty: false } })).toEqual({ ok: false, codes: ["certificate_missing", "warranty_missing"] });
  });
});

describe("the close gate: the permit (1.4g, W44)", () => {
  const paid = { physical: true, paperwork: true, paid: known(true) };
  const input = (permit: ClosePermit | null) => ({ photos, openPunchItems: 0, documents: docs, flags: paid, permit, laborYears: 7 as number | null });
  it("lists the permit reason until the permit is Completed or 'No permit needed' is recorded", () => {
    expect(PERMIT_FINAL_NOT_PASSED).toBe("Permit: final inspection not passed");
    for (const status of ["drafted", "applied", "pulled", "posted", "inspection_scheduled"] as const) {
      expect(closeAllowed(input({ required: "yes", status })), status).toEqual({ ok: false, codes: ["permit_final_not_passed"] });
    }
    expect(closeAllowed(input({ required: "unknown", status: null }))).toEqual({ ok: false, codes: ["permit_final_not_passed"] });
    expect(closeAllowed(input(null))).toEqual({ ok: false, codes: ["permit_final_not_passed"] });
    expect(closeAllowed(input({ required: "yes", status: "completed" }))).toEqual({ ok: true });
    expect(closeAllowed(input({ required: "no", status: null }))).toEqual({ ok: true });
  });
  it("is read only when closing: the certificate and the paperwork steps are not blocked by it", () => {
    const i = { ...input(null), flags: { physical: false, paperwork: false, paid: known(false) } };
    expect(completionAllowed("physical", i)).toEqual({ ok: true });
    expect(completionAllowed("paperwork", i)).toEqual({ ok: true });
    expect(permitFinalPassed({ required: "yes", status: "pulled" })).toBe(false);
  });
});

describe("labor warranty years on closing (question 58)", () => {
  const input = (laborYears: number | null) => ({ photos, openPunchItems: 0, documents: docs, flags: { physical: true, paperwork: true, paid: known(true) }, permit: { required: "no", status: null } as ClosePermit, laborYears });
  it("an unset company value lists 'Warranty: labor years not set'; any set value does not", () => {
    expect(WARRANTY_YEARS_NOT_SET).toBe("Warranty: labor years not set");
    expect(closeAllowed(input(null))).toEqual({ ok: false, codes: ["labor_years_not_set"] });
    expect(closeAllowed(input(0))).toEqual({ ok: false, codes: ["labor_years_not_set"] });
    expect(closeAllowed(input(100))).toEqual({ ok: false, codes: ["labor_years_not_set"] });
    expect(closeAllowed(input(7))).toEqual({ ok: true });
  });
  it("the 5 and 10 years are a suggestion alone: they set nothing", () => {
    expect(LABOR_WARRANTY_SUGGESTION).toMatchObject({ defaultYears: 5, otherYears: 10 });
    expect(LABOR_WARRANTY_NOT_SET).toBe("Not set");
    // Nothing reads the suggestion as the company value: an unset value is not 5.
    expect(laborYearsSet(null)).toBe(false);
    expect(laborYearsSet(undefined)).toBe(false);
    expect(laborYearsSet(LABOR_WARRANTY_SUGGESTION.defaultYears)).toBe(true); // a typed 5 is a value; the suggestion itself is not one
    expect(closeAllowed(input(null))).not.toEqual({ ok: true });
  });
});

describe("W52: the closeout commission basis", () => {
  it("is the profit on the actual costs, through A11's function, and waits for the commission record", () => {
    const b = closeoutCommissionBasis({ contract: known(1_120_000n), direct: known(700_000n) });
    expect(b).toEqual({ profit: known(420_000n), source: "actual_costs", line: "waits_for_commission_record" });
  });
  it("unknown costs or price stay unknown, never zero; a loss is not clamped here", () => {
    expect(closeoutCommissionBasis({ contract: known(1_000n), direct: unknown("material cost not entered") }).profit).toEqual(unknown("material cost not entered"));
    expect(closeoutCommissionBasis({ contract: unknown("profit unknown: no contract price"), direct: known(1n) }).profit.known).toBe(false);
    expect(closeoutCommissionBasis({ contract: known(1_000n), direct: known(1_500n) }).profit).toEqual(known(-500n));
  });
});

describe("A12a round 1: closing reads the current documents; a callback closes on its own rule", () => {
  const ready = { photos, openPunchItems: 0, documents: docs, flags: { physical: true, paperwork: true, paid: known(true) }, permit: { required: "no", status: null } as ClosePermit, laborYears: 7 as number | null };
  it("a paperwork record alone is not enough: the certificate and warranty for the current contract version are read", () => {
    expect(closeAllowed(ready)).toEqual({ ok: true });
    expect(closeAllowed({ ...ready, documents: { certificate: false, warranty: false } })).toEqual({ ok: false, codes: ["certificate_missing", "warranty_missing"] });
    expect(closeAllowed({ ...ready, documents: { certificate: true, warranty: false } })).toEqual({ ok: false, codes: ["warranty_missing"] });
  });
  it("a callback needs only its physical completion and a passed permit if it has one: no paid rule, paperwork, documents or years", () => {
    const cb = { ...ready, callback: true, documents: { certificate: false, warranty: false }, flags: { physical: true, paperwork: false, paid: unknown(PAID_UNKNOWN_NO_LEDGER) }, laborYears: null as number | null, permit: null as ClosePermit | null };
    expect(closeAllowed(cb)).toEqual({ ok: true });
    expect(closeAllowed({ ...cb, flags: { ...cb.flags, physical: false } })).toEqual({ ok: false, codes: ["physical_missing"] });
    expect(closeAllowed({ ...cb, permit: { required: "yes", status: "pulled" } })).toEqual({ ok: false, codes: ["permit_final_not_passed"] });
    expect(closeAllowed({ ...cb, permit: { required: "yes", status: "completed" } })).toEqual({ ok: true });
    expect(closeAllowed({ ...cb, permit: { required: "no", status: null } })).toEqual({ ok: true });
    // not a callback: the same facts are refused
    expect(closeAllowed({ ...cb, callback: false }).ok).toBe(false);
  });
});
