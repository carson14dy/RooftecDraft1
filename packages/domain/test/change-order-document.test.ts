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
