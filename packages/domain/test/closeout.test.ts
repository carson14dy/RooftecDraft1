import { describe, expect, it } from "vitest";

import { PAID_UNKNOWN_NO_LEDGER, closeAllowed, completionAllowed, completionFlags, stagesPresent } from "../src/closeout";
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

describe("T15-C5 complete but unpaid", () => {
  it("flags are independent: physical and paperwork true, paid known(false)", () => {
    const flags = completionFlags({ ...marks, ledger: summary(events) });
    expect(flags).toEqual({ physical: true, paperwork: true, paid: known(false) });
    expect(closeAllowed({ photos, openPunchItems: 0, documents: docs, flags })).toEqual({ ok: false, codes: ["not_paid"] });
  });
  it("paid in full allows closing", () => {
    const more: LedgerEvent[] = [...events,
      { id: "s3", kind: "settled", amount: 420_000n, installment: "final", relatesTo: null, mode: "manual", payer: "homeowner" },
      { id: "s4", kind: "settled", amount: 50_000n, installment: "progress", relatesTo: null, mode: "manual", payer: "homeowner" }];
    const flags = completionFlags({ ...marks, ledger: summary(more) });
    expect(flags.paid).toEqual(known(true));
    expect(closeAllowed({ photos, openPunchItems: 0, documents: docs, flags })).toEqual({ ok: true });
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
    expect(closeAllowed({ photos, openPunchItems: 0, documents: docs, flags })).toEqual({ ok: false, codes: ["paid_unknown"] });
  });
  it("three flags are independent", () => {
    const flags = { physical: false, paperwork: false, paid: known(true) };
    expect(closeAllowed({ photos, openPunchItems: 0, documents: docs, flags })).toEqual({ ok: false, codes: ["physical_missing", "paperwork_missing"] });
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
  const base = { photos, openPunchItems: 0, documents: docs, flags: { physical: false, paperwork: false, paid: known(false) } };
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
