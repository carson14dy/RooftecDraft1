import { describe, expect, it } from "vitest";

import {
  canonicalJson,
  customerDocument,
  customerFromCanonical,
  customerToCanonical,
  documentFromCanonical,
  documentLines,
  documentToCanonical,
  dollars,
  entered,
  fromCanonical,
  quoteFromSnapshot,
  requestFingerprint,
  settingsFromConstants,
  snapshotFromCanonical,
  snapshotToCanonical,
  toCanonical,
} from "../src/server";
import { AT } from "./fixture-input";
import { FULL_PRICES, MAIN, ZEROS, choices, freeze, snapshotProducts, typed } from "./quote-input";

// Canonical JSON (T12): the stored text of a version's snapshot, customer view and document, which the server
// hashes with SHA-256. The same value always gives the same text; the strict decoders take back only what a
// version may hold.

const real = settingsFromConstants();
const snapshot = freeze(
  { sections: [MAIN], structures: [ZEROS], products: snapshotProducts(FULL_PRICES), settings: real },
  choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: [typed("Gutters")] }),
);
const text = snapshotToCanonical(snapshot);

/** Edits the stored snapshot text as JSON, keeping the canonical encoding. */
function edited(change: (v: Record<string, any>) => void): string {
  const v = fromCanonical(text) as Record<string, any>;
  change(v);
  return canonicalJson(v);
}

describe("canonical JSON", () => {
  it("sorts keys by UTF-16 code unit, with no whitespace, whatever the insertion order", () => {
    expect(canonicalJson({ b: 1, a: [true, null, "x"], "é": 2, Z: 3 })).toBe('{"Z":3,"a":[true,null,"x"],"b":1,"é":2}');
    expect(canonicalJson({ z: { y: 1, x: 2 }, a: 0 })).toBe(canonicalJson({ a: 0, z: { x: 2, y: 1 } }));
  });

  it("writes a bigint as {\"$n\"} and reads it back, signs and all", () => {
    const v = { big: 123_456_789_012_345_678_901_234_567_890n, negative: -5n, zero: 0n, n: 7 };
    const t = canonicalJson(v);
    expect(t).toBe('{"big":{"$n":"123456789012345678901234567890"},"n":7,"negative":{"$n":"-5"},"zero":{"$n":"0"}}');
    expect(fromCanonical(t)).toEqual(v);
  });

  it("leaves out an undefined property and refuses every value with no single text", () => {
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(canonicalJson({ n: -0 })).toBe('{"n":0}');
    for (const bad of [{ f: 1.5 }, { f: Number.MAX_SAFE_INTEGER + 1 }, { f: () => 1 }, { s: Symbol("x") }, { $n: "1", extra: 1 }, { $x: 1 }, [undefined], { d: new Map() }, { n: Number.NaN }]) {
      expect(() => canonicalJson(bad), String(Object.keys(bad))).toThrow(TypeError);
    }
    expect(() => fromCanonical('{"a":1.5}')).toThrow(TypeError);
    expect(() => fromCanonical('{"$n":"01"}')).toThrow(TypeError);
    expect(() => fromCanonical('{"$y":"1"}')).toThrow(TypeError);
    expect(() => fromCanonical('{"__proto__":{"x":1}}')).toThrow(TypeError);
  });

  it("gives a request fingerprint that ignores key order", () => {
    expect(requestFingerprint({ idempotencyKey: "k-12345678", pricing: { mode: "direct-rate", basis: "cash" } })).toBe(
      requestFingerprint({ pricing: { basis: "cash", mode: "direct-rate" }, idempotencyKey: "k-12345678" }),
    );
    expect(() => requestFingerprint({ amount: 12.5 })).toThrow(TypeError);
  });

  it("keeps a plain object with no prototype and refuses a class instance", () => {
    const bare = Object.assign(Object.create(null) as object, { a: 1 });
    expect(toCanonical(bare)).toEqual({ a: 1 });
    class Box {
      a = 1;
    }
    expect(() => toCanonical(new Box())).toThrow("class instance");
  });
});

describe("the strict snapshot decoder", () => {
  it("round-trips the snapshot text exactly, frozen again", () => {
    const back = snapshotFromCanonical(text);
    expect(back).toEqual(snapshot);
    expect(Object.isFrozen(back) && Object.isFrozen(back.sections[0]) && Object.isFrozen(back.settings.laborRates)).toBe(true);
    expect(snapshotToCanonical(back)).toBe(text);
  });

  it("rejects an inferred label, an extra key, a missing id, a wrong schema tag and non-canonical text", () => {
    expect(() => snapshotFromCanonical(edited((v) => (v.sections[0].roof.label = "inferred")))).toThrow(/label: not one of measured, entered/);
    expect(() => snapshotFromCanonical(edited((v) => (v.sections[0].pitch.label = "draft")))).toThrow(TypeError);
    expect(() => snapshotFromCanonical(edited((v) => (v.choices.workNotIncluded[0].label = "measured")))).toThrow(/label: not one of entered/);
    expect(() => snapshotFromCanonical(edited((v) => (v.sections[0].draft = null)))).toThrow(/sections\[0\]\.draft: unexpected key/);
    expect(() => snapshotFromCanonical(edited((v) => (v.settings.extra = "x")))).toThrow(/settings\.extra: unexpected key/);
    expect(() => snapshotFromCanonical(edited((v) => delete v.settings.priceHoldDays))).toThrow(/settings\.priceHoldDays: missing/);
    expect(() => snapshotFromCanonical(edited((v) => (v.products.shingles.events[0].id = "")))).toThrow(/events\[0\]\.id: missing id/);
    expect(() => snapshotFromCanonical(edited((v) => delete v.products.shingles.events[0].id))).toThrow(/events\[0\]\.id: missing/);
    expect(() => snapshotFromCanonical(edited((v) => (v.sections[0].measurementIds = [])))).toThrow(/no measurement id/);
    expect(() => snapshotFromCanonical(edited((v) => delete v.structures[0].measurementIds.eave))).toThrow(/measurementIds\.eave: missing id/);
    expect(() => snapshotFromCanonical(edited((v) => (v.meta.optionId = "")))).toThrow(/meta\.optionId: missing id/);
    expect(() => snapshotFromCanonical(edited((v) => (v.schema = "rooftec.quote-snapshot/2")))).toThrow(/schema: not one of/);
    expect(() => snapshotFromCanonical(` ${text}`)).toThrow(/not in canonical form/);
    expect(() => snapshotFromCanonical(JSON.stringify(JSON.parse(text), null, 1))).toThrow(/not in canonical form/);
  });
});

describe("the customer view and document round trips", () => {
  const r = quoteFromSnapshot(snapshot);
  const ctx = {
    companyName: entered("Synthetic Roofing Co", "company record", AT),
    propertyText: entered("100 Synthetic Ave, Sioux Falls, SD 57104", "property record", AT),
    preparedFor: null,
    versionNumber: 1,
    reference: "00000000-0000-4000-8000-000000000001",
    dated: "2026-11-07",
    validUntil: null,
  };

  it("round-trips the customer view, refusing a draft value in it", () => {
    const t = customerToCanonical(r.customer);
    expect(customerFromCanonical(t)).toEqual(r.customer);
    const v = fromCanonical(t) as Record<string, any>;
    v.sections[0].roof.label = "draft";
    expect(() => customerFromCanonical(canonicalJson(v))).toThrow(TypeError);
  });

  it("refuses a customer view carrying provenance or an internal unknown reason (C.2)", () => {
    const t = customerToCanonical(r.customer);
    const withSource = fromCanonical(t) as Record<string, any>;
    withSource.sections[0].roof.source = "typed on the quote version by user-abc-123";
    expect(() => customerFromCanonical(canonicalJson(withSource))).toThrow(/source/);
    const withAt = fromCanonical(t) as Record<string, any>;
    withAt.sections[0].roof.at = "2026-11-07T15:00:00.000Z";
    expect(() => customerFromCanonical(canonicalJson(withAt))).toThrow(/at/);
    const internalReason = fromCanonical(t) as Record<string, any>;
    internalReason.total = { known: false, reason: "direct cost unknown: overhead unset (PRC-5)" };
    expect(() => customerFromCanonical(canonicalJson(internalReason))).toThrow(/total\.reason/);
    const zero = fromCanonical(t) as Record<string, any>;
    zero.total = { known: true, value: 0n };
    expect(() => customerFromCanonical(canonicalJson(zero))).toThrow(/total\.value/);
    const squares = fromCanonical(t) as Record<string, any>;
    squares.sections[0].squares = { known: false, reason: "the typed report total includes waste (A2, P10)" };
    expect(() => customerFromCanonical(canonicalJson(squares))).toThrow(/squares\.reason/);
  });

  it("round-trips the document, branded again, so the same lines print", () => {
    const doc = customerDocument(r.customer, ctx);
    const t = documentToCanonical(doc);
    const back = documentFromCanonical(t);
    expect(back).toEqual(doc);
    expect(documentLines(back)).toEqual(documentLines(doc));
    expect(documentToCanonical(back)).toBe(t);
    expect(Object.isFrozen(back)).toBe(true);
    const v = fromCanonical(t) as Record<string, any>;
    v.price.total.cost = 1_000_000n;
    expect(() => documentFromCanonical(canonicalJson(v))).toThrow(/price\.total\.cost: unexpected key/);
    v.price.total = { name: "Total", value: dollars("9250.00") };
    expect(() => documentFromCanonical(canonicalJson(v))).toThrow(/not text/);
  });
});
