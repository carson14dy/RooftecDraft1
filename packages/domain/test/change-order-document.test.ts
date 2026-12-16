import { describe, expect, it } from "vitest";

import { changeOrderFromCanonical, changeOrderToCanonical } from "../src/canonical";
import {
  CHANGE_ORDER_SCHEMA,
  ChangeOrderDocumentError,
  buildChangeOrder,
  changeOrderLines,
  changeOrderUnprintable,
} from "../src/change-order-document";
import { entered, inferred } from "../src/labels";
import { AT } from "./fixture-input";

const e = <T,>(v: T) => entered(v, "synthetic", AT);
const S49 = { legalName: e("Synthetic Roofing LLC"), address: e("100 Example St, Sioux Falls, SD"), cityLicense: null, exciseLicense: null };
const input = (over: Record<string, unknown> = {}) => ({
  s49: S49,
  customer: e("Pat Example"),
  property: e("123 Synthetic Ave"),
  agreementOn: "2027-05-01",
  versionNumber: 1,
  reason: e("Replace rotten decking found at tear-off"),
  lines: [{ text: e("Decking replacement"), cents: e(120000n) }],
  scope: ["A main", "B rear"],
  totals: { old: 1000000n, next: 1120000n },
  workNotIncluded: [e("Gutters")],
  validUntil: null,
  ...over,
});
const build = (over: Record<string, unknown> = {}) => buildChangeOrder(input(over) as unknown as Parameters<typeof buildChangeOrder>[0]);
const printed = (d: ReturnType<typeof build>) => changeOrderLines(d).map((l) => l.text).join("\n");
const code = (f: () => unknown) => {
  try {
    f();
  } catch (x) {
    return x instanceof ChangeOrderDocumentError ? x.code : `other:${String(x)}`;
  }
  return "no throw";
};

describe("change order document", () => {
  const d = build();
  it("builds the delta and prints the customer wording", () => {
    expect(d.schema).toBe(CHANGE_ORDER_SCHEMA);
    expect(d.totals.change).toBe(120000n);
    expect(Object.isFrozen(d)).toBe(true);
    const t = printed(d);
    for (const s of [
      "Old contract: $10,000.00",
      "This change: $1,200.00",
      "New contract total: $11,200.00",
      "Change to agreement of May 1, 2027, version 1",
      "Valid until: not set",
      "Number: not yet assigned",
      "pending counsel",
      "Decking replacement: $1,200.00",
    ])
      expect(t).toContain(s);
    expect(t).not.toMatch(/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d/);
    expect(t).not.toMatch(/simulated/i);
    expect(t).not.toMatch(/cost|margin|overhead|labor|supplier/i);
    expect(changeOrderUnprintable(d)).toEqual([]);
  });
  it("round trips and refuses malformed stored text", () => {
    const text = changeOrderToCanonical(d);
    expect(changeOrderFromCanonical(text)).toEqual(d);
    const o = JSON.parse(text);
    const re = (x: unknown) => JSON.stringify(x);
    expect(() => changeOrderFromCanonical(re({ ...o, margin: 1 }))).toThrow();
    expect(() => changeOrderFromCanonical(text.replace(CHANGE_ORDER_SCHEMA, "rooftec.change-order/2"))).toThrow();
    expect(() => changeOrderFromCanonical(text.replace('"change":{"$n":"120000"}', '"change":{"$n":"110000"}'))).toThrow(/old plus change/);
    expect(() => changeOrderFromCanonical(text.replace('"cents":{"$n":"120000"}', '"cents":{"$n":"100000"}'))).toThrow(/add up/);
    expect(() => changeOrderFromCanonical(text.replace('"cents":{"$n":"120000"}', '"cents":{"$n":"0"}'))).toThrow();
    expect(() => changeOrderFromCanonical(text.replace('"number":null', '"number":"N-1"'))).toThrow();
    expect(() => changeOrderFromCanonical(text.replace("pending counsel", "final"))).toThrow(/terms/);
    expect(() => changeOrderFromCanonical(`${text.slice(0, 1)} ${text.slice(1)}`)).toThrow(/canonical/);
    const keys = Object.keys(o).reverse();
    const reordered = `{${keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify(o[k])}`).join(",")}}`;
    expect(() => changeOrderFromCanonical(reordered)).toThrow();
  });
  it("decodes a change order with no lines", () => {
    const z = build({ lines: [] });
    expect(changeOrderFromCanonical(changeOrderToCanonical(z))).toEqual(z);
  });
  it("refuses internal figures in owner text, as the SQL backstop does", () => {
    expect(code(() => build({ reason: e("simulated decking") }))).toBe("internal_figure");
    expect(code(() => build({ reason: e("per PRC-5") }))).toBe("internal_figure");
  });
  it("refuses bad input", () => {
    expect(code(() => build({ lines: [{ text: e("Decking"), cents: e(100000n) }] }))).toBe("lines_mismatch");
    expect(code(() => build({ s49: { ...S49, address: null } }))).toBe("required_fields");
    expect(() => build({ reason: inferred("Decking", "synthetic", AT) })).toThrow(/R8/);
    expect(() => build({ totals: { old: 0n, next: 1120000n } })).toThrow(RangeError);
    expect(() => build({ totals: { old: 1000000n, next: 0n } })).toThrow(RangeError);
    expect(() => build({ versionNumber: 0 })).toThrow(RangeError);
    expect(() => build({ agreementOn: "2027-13-01" })).toThrow(RangeError);
    expect(() => build({ reason: e("   ") })).toThrow(RangeError);
    expect(() => build({ lines: [{ text: e("x"), cents: e(0n) }], totals: { old: 1000000n, next: 1000000n } })).toThrow(RangeError);
  });
  it("prints a credit, a zero change and a valid-until day", () => {
    const credit = build({ lines: [{ text: e("Skylight removed"), cents: e(-50000n) }], totals: { old: 1000000n, next: 950000n } });
    expect(printed(credit)).toContain("This change: credit of $500.00");
    expect(printed(credit)).toContain("Skylight removed: credit of $500.00");
    const zero = build({ lines: [], totals: { old: 1000000n, next: 1000000n } });
    expect(printed(zero)).toContain("No change to the contract total");
    expect(printed(build({ validUntil: "2027-06-01" }))).toContain("Valid until: June 1, 2027");
  });
  it("flags characters that do not print", () => {
    const bad = { ...d, customer: "Pat 中" };
    expect(changeOrderUnprintable(bad)).toContain('"中" (U+4E2D)');
  });
});

describe("change order document: acknowledged problems (Carson, 2026-12-16)", () => {
  const ALL = { acknowledged: ["required_fields", "total_unknown"] as const };
  const buildAck = (over: Record<string, unknown>, opts: Parameters<typeof buildChangeOrder>[1] = ALL) =>
    buildChangeOrder(input(over) as unknown as Parameters<typeof buildChangeOrder>[0], opts);
  const noName = { ...S49, legalName: null };

  it("without an acknowledgement each problem still stops the build", () => {
    expect(code(() => build({ s49: noName }))).toBe("required_fields");
    expect(code(() => build({ s49: { ...S49, address: e("  ") } }))).toBe("required_fields");
    expect(code(() => build({ lines: [{ text: e("Decking"), cents: e(100000n) }] }))).toBe("lines_mismatch");
    expect(() => build({ customer: null })).toThrow();
    expect(() => build({ totals: { old: null, next: 1120000n } })).toThrow(RangeError);
    expect(() => build({ totals: { old: 1000000n, next: null } })).toThrow(RangeError);
    // Another code acknowledged does not open this one.
    expect(code(() => buildAck({ s49: noName }, { acknowledged: ["total_unknown"] }))).toBe("required_fields");
    expect(() => buildAck({ totals: { old: null, next: 1120000n } }, { acknowledged: ["required_fields"] })).toThrow(RangeError);
  });

  it("a fully known input is byte-identical with or without the acknowledgements", () => {
    const plain = build();
    const acked = buildAck({});
    expect(changeOrderToCanonical(acked)).toBe(changeOrderToCanonical(plain));
    expect(changeOrderLines(acked)).toEqual(changeOrderLines(plain));
    expect(Object.keys(acked)).toEqual(Object.keys(plain));
  });

  it("required_fields: missing S49 values, customer and property print not set", () => {
    const doc = buildAck({ s49: { ...noName, address: null }, customer: null, property: null }, { acknowledged: ["required_fields"] });
    const t = printed(doc);
    expect(t).toContain("Contractor: legal name not set");
    expect(t).toContain("Address: not set");
    expect(t).toContain("Customer: not set");
    expect(t).toContain("Property: not set");
    expect(changeOrderFromCanonical(changeOrderToCanonical(doc))).toEqual(doc);
  });

  it("required_fields: a blank customer or property prints not set too, and still stops without the acknowledgement", () => {
    expect(() => build({ customer: e("  ") })).toThrow(RangeError);
    const t = printed(buildAck({ customer: e("  "), property: e("") }, { acknowledged: ["required_fields"] }));
    expect(t).toContain("Customer: not set");
    expect(t).toContain("Property: not set");
  });

  it("total_unknown: an unknown total prints not set, never $0.00, and round-trips", () => {
    const opts = { acknowledged: ["total_unknown"] } as const;
    const a = buildAck({ totals: { old: null, next: 1120000n } }, opts);
    expect(a.totals).toEqual({ old: null, change: null, next: 1120000n });
    const ta = printed(a);
    expect(ta).toContain("Old contract: not set");
    expect(ta).toContain("This change: not set");
    expect(ta).toContain("New contract total: $11,200.00");
    expect(ta).not.toContain("$0.00");
    const b = buildAck({ totals: { old: null, next: null } }, opts);
    expect(b.totals).toEqual({ old: null, change: null, next: null });
    expect(printed(b)).toContain("New contract total: not set");
    const c = buildAck({ totals: { old: 1000000n, next: null }, lines: [] }, opts);
    expect(c.totals.change).toBeNull();
    for (const doc of [a, b, c]) {
      const text = changeOrderToCanonical(doc);
      expect(changeOrderFromCanonical(text)).toEqual(doc);
      expect(changeOrderFromCanonical(text)).not.toBe(doc);
    }
    // A known total of zero is still refused, acknowledged or not.
    expect(() => buildAck({ totals: { old: 0n, next: null } }, opts)).toThrow(RangeError);
    // The decoder refuses a change that is known beside an unknown total.
    const text = changeOrderToCanonical(a);
    expect(() => changeOrderFromCanonical(text.replace('"change":null', '"change":{"$n":"120000"}'))).toThrow(/unknown exactly when/);
  });

  it("lines_mismatch stays a stop even with every acknowledgement (the stored document must decode)", () => {
    expect(code(() => buildAck({ lines: [{ text: e("Decking"), cents: e(100000n) }] }))).toBe("lines_mismatch");
  });

  it("internal figures and unprintable text are not acknowledgeable", () => {
    expect(() => buildAck({ reason: e("") })).toThrow(RangeError);
    expect(() => buildAck({ reason: e("Pat 中") })).toThrow(RangeError);
    expect(() => buildAck({ reason: inferred("margin 30%", "synthetic", AT) })).toThrow();
  });
});
