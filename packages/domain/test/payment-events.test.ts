import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CARD_LIKE_MESSAGE,
  PaymentInputError,
  applicability,
  hasLongDigitRun,
  inboundOutcome,
  manualPaymentFromData,
  simulatedEventFromData,
} from "../src/payment-events";
import type { LedgerEvent } from "../src/payments";

type Row = Partial<LedgerEvent> & { id: string; kind: LedgerEvent["kind"]; amount: bigint };
const ev = (r: Row): LedgerEvent => ({ installment: null, relatesTo: null, mode: "manual", payer: "homeowner", ...r });

const S = ev({ id: "s1", kind: "settled", amount: 300_000n, installment: "deposit" });
const refund = (id: string, amount: bigint, relatesTo = "s1", mode: LedgerEvent["mode"] = "manual") =>
  ev({ id, kind: "refund", amount, relatesTo, mode });
const reversal = (id: string, amount: bigint, relatesTo = "s1") => ev({ id, kind: "reversal", amount, relatesTo });

describe("applicability", () => {
  it("waits for a missing related event, then applies", () => {
    expect(applicability(refund("r1", 50_000n), [])).toEqual({ ok: false, waitingFor: "related_event" });
    expect(applicability(refund("r1", 50_000n), [S])).toEqual({ ok: true });
  });
  it("an event with no relatesTo is ok", () => {
    expect(applicability(ev({ id: "p1", kind: "pending", amount: 1n, installment: "final" }), [S])).toEqual({ ok: true });
  });
  it("8 refunds of 50,000 against a settled 300,000: exactly 6 succeed", () => {
    const prior: LedgerEvent[] = [S];
    const results: boolean[] = [];
    for (let i = 1; i <= 7; i++) {
      const r = refund(`r${i}`, 50_000n);
      const a = applicability(r, prior);
      results.push(a.ok);
      if (a.ok) prior.push(r);
      else expect(a).toEqual({ ok: false, waitingFor: "exceeds_settled" });
    }
    expect(results).toEqual([true, true, true, true, true, true, false]);
  });
  it("reversal must be the full remainder; reversal and refund are final", () => {
    const prior = [S, refund("r1", 50_000n)];
    expect(applicability(reversal("v1", 200_000n), prior)).toEqual({ ok: false, waitingFor: "reversal_not_full" });
    expect(applicability(reversal("v1", 250_000n), prior)).toEqual({ ok: true });
    const after = [...prior, reversal("v1", 250_000n)];
    expect(applicability(reversal("v2", 250_000n), after)).toEqual({ ok: false, waitingFor: "already_reversed" });
    expect(applicability(refund("r2", 1n), after)).toEqual({ ok: false, waitingFor: "already_reversed" });
  });
  it("failed and settled resolve a pending row once", () => {
    const p1 = ev({ id: "p1", kind: "pending", amount: 300_000n, installment: "deposit" });
    const f1 = ev({ id: "f1", kind: "failed", amount: 300_000n, relatesTo: "p1" });
    expect(applicability(f1, [p1])).toEqual({ ok: true });
    const prior = [p1, f1];
    expect(applicability(ev({ id: "f2", kind: "failed", amount: 300_000n, relatesTo: "p1" }), prior)).toEqual({ ok: false, waitingFor: "already_resolved" });
    expect(applicability(ev({ id: "s9", kind: "settled", amount: 300_000n, relatesTo: "p1" }), prior)).toEqual({ ok: false, waitingFor: "already_resolved" });
  });
  it("amount mismatch and wrong related kind", () => {
    const p1 = ev({ id: "p1", kind: "pending", amount: 300_000n, installment: "deposit" });
    expect(applicability(ev({ id: "s9", kind: "settled", amount: 250_000n, relatesTo: "p1" }), [p1])).toEqual({ ok: false, waitingFor: "amount_mismatch" });
    expect(applicability(ev({ id: "f9", kind: "failed", amount: 1n, relatesTo: "p1" }), [p1])).toEqual({ ok: false, waitingFor: "amount_mismatch" });
    expect(applicability(refund("r1", 1n, "p1"), [p1])).toEqual({ ok: false, waitingFor: "wrong_related_kind" });
    expect(applicability(ev({ id: "rl", kind: "released_by_mortgagee", amount: 300_000n, relatesTo: "s1" }), [S])).toEqual({ ok: false, waitingFor: "wrong_related_kind" });
    expect(applicability(reversal("v1", 300_000n, "p1"), [p1])).toEqual({ ok: false, waitingFor: "wrong_related_kind" });
    expect(applicability(ev({ id: "f9", kind: "failed", amount: 300_000n, relatesTo: "s1" }), [S])).toEqual({ ok: false, waitingFor: "wrong_related_kind" });
  });
  it("a simulated refund of a manual row is a mode mismatch", () => {
    expect(applicability(refund("r1", 1n, "s1", "simulated"), [S])).toEqual({ ok: false, waitingFor: "mode_mismatch" });
  });
  it("held, released, then settled in turn", () => {
    const h1 = ev({ id: "h1", kind: "held_by_mortgagee", amount: 400_000n, installment: "progress", payer: "mortgagee" });
    const rl1 = ev({ id: "rl1", kind: "released_by_mortgagee", amount: 400_000n, relatesTo: "h1" });
    const s2 = ev({ id: "s2", kind: "settled", amount: 400_000n, relatesTo: "rl1" });
    expect(applicability(h1, [])).toEqual({ ok: true });
    expect(applicability(rl1, [h1])).toEqual({ ok: true });
    expect(applicability(s2, [h1, rl1])).toEqual({ ok: true });
    expect(applicability(ev({ id: "rl2", kind: "released_by_mortgagee", amount: 400_000n, relatesTo: "h1" }), [h1, rl1])).toEqual({ ok: false, waitingFor: "already_resolved" });
    expect(applicability(ev({ id: "rl3", kind: "released_by_mortgagee", amount: 1n, relatesTo: "h1" }), [h1])).toEqual({ ok: false, waitingFor: "amount_mismatch" });
    expect(applicability(ev({ id: "s3", kind: "settled", amount: 400_000n, relatesTo: "rl1" }), [h1, rl1, s2])).toEqual({ ok: false, waitingFor: "already_resolved" });
  });
  it("shape errors are programming errors", () => {
    expect(() => applicability(ev({ id: "x", kind: "pending", amount: 0n, installment: "final" }), [])).toThrow(TypeError);
    expect(() => applicability(ev({ id: "x", kind: "pending", amount: 1n, installment: "final", relatesTo: "s1" }), [S])).toThrow(TypeError);
    expect(() => applicability(ev({ id: "x", kind: "settled", amount: 1n, installment: "final", relatesTo: "s1" }), [S])).toThrow(TypeError);
    expect(() => applicability(ev({ id: "x", kind: "settled", amount: 1n }), [])).toThrow(TypeError);
    expect(() => applicability(ev({ id: "x", kind: "refund", amount: 1n, relatesTo: "s1", installment: "final" }), [S])).toThrow(TypeError);
    expect(() => applicability(ev({ id: "x", kind: "refund", amount: 1n }), [S])).toThrow(TypeError);
    expect(() => applicability(ev({ id: "s1", kind: "pending", amount: 1n, installment: "final" }), [S])).toThrow(TypeError);
  });
});

describe("inboundOutcome", () => {
  const a = "a".repeat(64);
  const b = "b".repeat(64);
  it("classifies new, duplicate and conflict", () => {
    expect(inboundOutcome(null, a)).toBe("new");
    expect(inboundOutcome({ sha: a }, a)).toBe("duplicate");
    expect(inboundOutcome({ sha: a }, b)).toBe("conflict");
  });
  it("refuses a malformed sha", () => {
    expect(() => inboundOutcome(null, "a")).toThrow(RangeError);
    expect(() => inboundOutcome({ sha: "a" }, a)).toThrow(RangeError);
    expect(() => inboundOutcome(null, "A".repeat(64))).toThrow(RangeError);
  });
});

const valid = {
  kind: "settled",
  amount: "3000.00",
  installment: "deposit",
  payerType: "homeowner",
  occurredOn: "2026-11-07",
  tender: "Check",
  reference: "chk 4411",
};
const UUID = "123e4567-e89b-42d3-a456-426614174000";
function fieldOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(PaymentInputError);
    expect((e as Error).name).toBe("PaymentInputError");
    return (e as PaymentInputError).field;
  }
  throw new Error("did not throw");
}
const manual = (over: Record<string, unknown>) => () => manualPaymentFromData({ ...valid, ...over });

describe("manualPaymentFromData", () => {
  it("decodes a full valid body", () => {
    const r = manualPaymentFromData(valid);
    expect(r).toEqual({
      kind: "settled", amount: 300000n, installment: "deposit", relatesTo: null, payerType: "homeowner",
      payerContactId: null, occurredOn: "2026-11-07", tender: "Check", reference: "chk 4411",
    });
    expect(Object.isFrozen(r)).toBe(true);
  });
  it("optional keys may be absent or null", () => {
    const r = manualPaymentFromData({ kind: "pending", amount: "1", installment: "final", payerType: "insurer", occurredOn: "2026-11-07", relatesTo: null });
    expect(r.tender).toBeNull();
    expect(r.reference).toBeNull();
    expect(r.amount).toBe(100n);
  });
  it("accepts a refund with a uuid relatesTo", () => {
    const r = manualPaymentFromData({ kind: "refund", amount: "10.5", relatesTo: UUID, payerType: "homeowner", occurredOn: "2026-11-07", payerContactId: UUID });
    expect(r.relatesTo).toBe(UUID);
    expect(r.payerContactId).toBe(UUID);
  });
  it("refuses with the right field", () => {
    expect(fieldOf(() => manualPaymentFromData(null))).toBe("body");
    expect(fieldOf(() => manualPaymentFromData([]))).toBe("body");
    expect(fieldOf(manual({ note: "x" }))).toBe("note");
    const { amount: _a, ...noAmount } = valid;
    expect(fieldOf(() => manualPaymentFromData(noAmount))).toBe("amount");
    expect(fieldOf(manual({ amount: 3000 }))).toBe("amount");
    expect(fieldOf(manual({ amount: "3000.001" }))).toBe("amount");
    expect(fieldOf(manual({ amount: "0.00" }))).toBe("amount");
    expect(fieldOf(manual({ amount: "-5" }))).toBe("amount");
    expect(fieldOf(manual({ amount: "" }))).toBe("amount");
    expect(fieldOf(manual({ kind: "disputed" }))).toBe("kind");
    expect(fieldOf(manual({ kind: "live" }))).toBe("kind");
    expect(fieldOf(manual({ installment: "retainage" }))).toBe("installment");
    expect(fieldOf(manual({ installment: null, relatesTo: "not-a-uuid" }))).toBe("relatesTo");
    expect(fieldOf(manual({ kind: "refund", installment: null }))).toBe("relatesTo");
    expect(fieldOf(manual({ kind: "pending", installment: null }))).toBe("installment");
    expect(fieldOf(manual({ kind: "pending", relatesTo: UUID }))).toBe("relatesTo");
    expect(fieldOf(manual({ relatesTo: UUID }))).toBe("installment");
    expect(fieldOf(manual({ payerType: "bank" }))).toBe("payerType");
    expect(fieldOf(manual({ occurredOn: "Nov 7" }))).toBe("occurredOn");
    expect(fieldOf(manual({ payerContactId: "ABC" }))).toBe("payerContactId");
    expect(fieldOf(manual({ tender: "" }))).toBe("tender");
    expect(fieldOf(manual({ tender: "   " }))).toBe("tender");
    expect(fieldOf(manual({ tender: "x".repeat(61) }))).toBe("tender");
    expect(fieldOf(manual({ tender: "Ch\u0007eck" }))).toBe("tender");
    expect(fieldOf(manual({ tender: "card 4111111111111111" }))).toBe("tender");
    expect(fieldOf(manual({ reference: "x".repeat(121) }))).toBe("reference");
    expect(fieldOf(manual({ reference: "a\nb" }))).toBe("reference");
    expect(fieldOf(manual({ reference: "  " }))).toBe("reference");
  });
  it("the card-like message names the last four digits", () => {
    expect(() => manualPaymentFromData({ ...valid, reference: "4111111111111111" })).toThrow(/last four digits/);
    expect(CARD_LIKE_MESSAGE).toContain("last four digits");
    expect(fieldOf(manual({ reference: "4111111111111111" }))).toBe("reference");
  });
  it("12 digits in a row are refused, 11 are accepted, spaced digits are a known limit", () => {
    expect(fieldOf(manual({ reference: "123456789012" }))).toBe("reference");
    expect(manual({ reference: "12345678901" })().reference).toBe("12345678901");
    // Limit of the rule: only digits in a row count, so a spaced card number passes.
    expect(manual({ reference: "4111 1111 1111 1111" })().reference).toBe("4111 1111 1111 1111");
    expect(hasLongDigitRun("a123456789012b")).toBe(true);
    expect(hasLongDigitRun("12345678901")).toBe(false);
  });
  it("normalizes and trims text", () => {
    expect(manual({ tender: "  Café  " })().tender).toBe("Café");
    expect(manual({ reference: "  r1 " })().reference).toBe("r1");
  });
});

describe("simulatedEventFromData", () => {
  const sim = { eventId: "evt_test_0001", kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: "2026-11-07" };
  it("decodes with tender, reference and contact null", () => {
    const r = simulatedEventFromData(sim);
    expect(r).toMatchObject({ eventId: "evt_test_0001", amount: 300000n, tender: null, reference: null, payerContactId: null, relatesTo: null });
    expect(Object.isFrozen(r)).toBe(true);
  });
  it("refuses bad ids and extra keys", () => {
    expect(fieldOf(() => simulatedEventFromData({ ...sim, eventId: "short" }))).toBe("eventId");
    expect(fieldOf(() => simulatedEventFromData({ ...sim, eventId: "evt_123456789012" }))).toBe("eventId");
    expect(fieldOf(() => simulatedEventFromData({ ...sim, eventId: "has space 1234" }))).toBe("eventId");
    expect(fieldOf(() => simulatedEventFromData({ ...sim, tender: "Check" }))).toBe("tender");
    expect(fieldOf(() => simulatedEventFromData({ ...sim, reference: "x" }))).toBe("reference");
    const { eventId: _e, ...none } = sim;
    expect(fieldOf(() => simulatedEventFromData(none))).toBe("eventId");
    expect(fieldOf(() => simulatedEventFromData({ ...sim, amount: 5 }))).toBe("amount");
    expect(fieldOf(() => simulatedEventFromData(null))).toBe("body");
  });
});

describe("purity", () => {
  it("uses no Math, parseFloat, Number(, toFixed or Date", () => {
    const src = readFileSync(new URL("../src/payment-events.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/Math\.|parseFloat|Number\(|toFixed|\bDate\b/);
  });
});
