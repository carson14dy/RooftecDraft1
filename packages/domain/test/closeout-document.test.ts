import { describe, expect, it } from "vitest";

import { canonicalJson } from "../src/canonical";
import {
  CALLBACK_TERMS,
  COMPLETION_NOT_PAYMENT,
  COMPLETION_TERMS,
  CloseoutDocumentError,
  LABOR_YEARS_NOT_SET,
  LaborYearsNotSetError,
  WORKMANSHIP_TERMS,
  buildCompletionCertificate,
  buildWarranty,
  closeoutDocumentToCanonical,
  closeoutUnprintable,
  completionCertificateFromCanonical,
  completionCertificateLines,
  warrantyFromCanonical,
  warrantyLines,
  warrantySquares,
} from "../src/closeout-document";
import { known, unknown } from "../src/unknown";
import { squares } from "../src/units";
import { draft, entered } from "../src/labels";
import { AT } from "./fixture-input";

const e = (v: string) => entered(v, "synthetic", AT);
const S49 = {
  legalName: e("Synthetic Roofing LLC"),
  address: e("100 Example St, Sioux Falls, SD"),
  cityLicense: null,
  exciseLicense: null,
};
const joined = (lines: readonly { text: string }[]) => lines.map((l) => l.text).join("\n");

const certInput = (over: Record<string, unknown> = {}) => ({
  s49: S49,
  customer: e("Pat Example"),
  property: e("123 Synthetic Ave"),
  contractVersion: 1,
  changeOrders: [2],
  physicalCompletionOn: "2027-06-10",
  scope: ["A main", "B rear"],
  ...over,
});
const warrantyInput = (over: Record<string, unknown> = {}) => ({
  s49: S49,
  customer: e("Pat Example"),
  property: e("123 Synthetic Ave"),
  laborYears: 7 as number | null, // a test input; no number is the company's default
  startsOn: "2027-06-10",
  product: e("Synthetic Laminate"),
  color: e("Driftwood Grey"),
  squares: "24.50" as string | null,
  registrationNumber: null as ReturnType<typeof e> | null,
  ...over,
});

describe("completion certificate", () => {
  const d = buildCompletionCertificate(certInput());
  const text = joined(completionCertificateLines(d));

  it("prints the required lines", () => {
    for (const s of [
      "Certificate of completion",
      "Agreement version 1, as changed by versions 2",
      "Physical work completed: June 10, 2027",
      COMPLETION_NOT_PAYMENT,
      "pending counsel",
      "Number: not yet assigned",
      "Customer: Pat Example",
      "Property: 123 Synthetic Ave",
      "A main",
      "B rear",
    ])
      expect(text).toContain(s);
    expect(d.statements).toEqual([COMPLETION_NOT_PAYMENT, COMPLETION_TERMS]);
    expect(d.number).toBeNull();
  });

  it("carries no money, constant ID or simulated", () => {
    expect(text).not.toContain("$");
    expect(text).not.toMatch(/\d+\.\d{2}/);
    expect(text).not.toMatch(/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]/);
    expect(text.toLowerCase()).not.toContain("simulated");
    expect(closeoutUnprintable(d)).toEqual([]);
  });

  it("round trips and stringifies without a bigint replacer", () => {
    const back = completionCertificateFromCanonical(closeoutDocumentToCanonical(d));
    expect(back).toEqual(d);
    expect(() => JSON.stringify(d)).not.toThrow();
    expect(Object.isFrozen(d)).toBe(true);
  });

  it("prints no change-order clause when there are none", () => {
    const t = joined(completionCertificateLines(buildCompletionCertificate(certInput({ changeOrders: [] }))));
    expect(t).toContain("Agreement version 1");
    expect(t).not.toContain("as changed by");
    const many = joined(completionCertificateLines(buildCompletionCertificate(certInput({ changeOrders: [2, 3] }))));
    expect(many).toContain("as changed by versions 2, 3");
  });

  it("refuses bad input", () => {
    expect(() => buildCompletionCertificate(certInput({ changeOrders: [1] }))).toThrow(RangeError);
    expect(() => buildCompletionCertificate(certInput({ changeOrders: [3, 2] }))).toThrow(RangeError);
    expect(() => buildCompletionCertificate(certInput({ changeOrders: [2.5] }))).toThrow(RangeError);
    expect(() => buildCompletionCertificate(certInput({ contractVersion: 0, changeOrders: [] }))).toThrow(RangeError);
    expect(() => buildCompletionCertificate(certInput({ physicalCompletionOn: "2027-02-30" }))).toThrow(RangeError);
    expect(() => buildCompletionCertificate(certInput({ scope: [" "] }))).toThrow(RangeError);
    expect(() => buildCompletionCertificate(certInput({ scope: ["Simulated roof"] }))).toThrow(RangeError);
  });

  it("refuses a missing S49 address", () => {
    try {
      buildCompletionCertificate(certInput({ s49: { ...S49, address: null } }));
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(CloseoutDocumentError);
      expect((err as CloseoutDocumentError).code).toBe("required_fields");
      expect((err as CloseoutDocumentError).missing).toEqual(["address"]);
    }
  });

  it("refuses a draft-labelled customer", () => {
    expect(() => buildCompletionCertificate(certInput({ customer: draft("Pat", "x", AT) }))).toThrow(TypeError);
  });
});

describe("warranty", () => {
  it("unset laborYears generates no document: a null is refused, a stored null is not read back", () => {
    expect(() => buildWarranty(warrantyInput({ laborYears: null }))).toThrow(LaborYearsNotSetError);
    expect(() => buildWarranty(warrantyInput({ laborYears: null }))).toThrow(LABOR_YEARS_NOT_SET);
    const text = closeoutDocumentToCanonical(buildWarranty(warrantyInput()));
    expect(() => warrantyFromCanonical(text.replace('"laborYears":7', '"laborYears":null'))).toThrow(TypeError);
  });

  it("prints the warranty lines", () => {
    const d = buildWarranty(warrantyInput());
    const t = joined(warrantyLines(d));
    expect(t).toContain("Labor warranty: 7 years");
    expect(t).not.toContain("Labor warranty: not set");
    expect(d.laborYears).toBe(7);
    expect(closeoutDocumentToCanonical(d)).toContain('"laborYears":7');
    expect(t).toContain("Workmanship warranty");
    expect(t).toContain("Starts: June 10, 2027");
    expect(t).toContain("Product: Synthetic Laminate");
    expect(t).toContain("Colour: Driftwood Grey");
    expect(d.terms).toEqual([WORKMANSHIP_TERMS, CALLBACK_TERMS]);
    expect(t).not.toContain("$");
    expect(closeoutUnprintable(d)).toEqual([]);
  });

  it("prints the roof's squares, or says they are not known (A12b; unknown is not zero)", () => {
    expect(joined(warrantyLines(buildWarranty(warrantyInput())))).toContain("Roof area: 24.50 squares");
    const none = buildWarranty(warrantyInput({ squares: null }));
    expect(joined(warrantyLines(none))).toContain("Roof area: not known");
    expect(joined(warrantyLines(none))).not.toContain("0.00");
    expect(warrantyFromCanonical(closeoutDocumentToCanonical(none))).toEqual(none);
    for (const bad of ["24.5", "024.50", "-1.00", "x", 24.5]) expect(() => buildWarranty(warrantyInput({ squares: bad }))).toThrow(RangeError);
    const text = closeoutDocumentToCanonical(buildWarranty(warrantyInput()));
    expect(() => warrantyFromCanonical(text.replace('"squares":"24.50",', ""))).toThrow(TypeError);
  });

  it("warrantySquares sums the known sections and stays unknown when any is unknown", () => {
    expect(warrantySquares([{ squares: known(squares("10.25")) }, { squares: known(squares("14.25")) }])).toBe("24.50");
    expect(warrantySquares([{ squares: known(squares("10.25")) }, { squares: unknown("area not measured") }])).toBeNull();
    expect(warrantySquares([])).toBeNull();
    expect(warrantySquares([{ squares: known(squares("0.00")) }])).toBeNull();
  });

  it("prints years", () => {
    expect(joined(warrantyLines(buildWarranty(warrantyInput({ laborYears: 10 }))))).toContain("Labor warranty: 10 years");
    expect(joined(warrantyLines(buildWarranty(warrantyInput({ laborYears: 1 }))))).toContain("Labor warranty: 1 year\n");
    for (const bad of [0, 100, 2.5, -1]) expect(() => buildWarranty(warrantyInput({ laborYears: bad }))).toThrow(RangeError);
  });

  it("registration number key is absent unless entered", () => {
    const none = buildWarranty(warrantyInput());
    expect(Object.hasOwn(none, "registrationNumber")).toBe(false);
    expect(closeoutDocumentToCanonical(none)).not.toContain("registrationNumber");
    expect(joined(warrantyLines(none))).not.toContain("registration");
    const some = buildWarranty(warrantyInput({ registrationNumber: e("REG-0001") }));
    expect(joined(warrantyLines(some))).toContain("Manufacturer registration number: REG-0001");
    const back = warrantyFromCanonical(closeoutDocumentToCanonical(some));
    expect(back).toEqual(some);
    expect(warrantyFromCanonical(closeoutDocumentToCanonical(none))).toEqual(none);
  });

  it("refuses simulated words and constant IDs", () => {
    expect(() => buildWarranty(warrantyInput({ product: e("simulated shingle") }))).toThrow(RangeError);
    expect(() => buildWarranty(warrantyInput({ color: e("MAT-1 grey") }))).toThrow(RangeError);
    expect(() => buildWarranty(warrantyInput({ product: draft("x", "x", AT) }))).toThrow(TypeError);
    expect(() => buildWarranty(warrantyInput({ s49: { ...S49, legalName: null, address: null } }))).toThrow(CloseoutDocumentError);
  });
});

describe("strict decoders", () => {
  const cert = completionCertificateFromCanonical;
  const warr = warrantyFromCanonical;
  const c = JSON.parse(closeoutDocumentToCanonical(buildCompletionCertificate(certInput()))) as Record<string, unknown>;
  const w = JSON.parse(closeoutDocumentToCanonical(buildWarranty(warrantyInput()))) as Record<string, unknown>;
  const text = (o: unknown) => canonicalJson(o);

  it("accepts canonical text", () => {
    expect(() => cert(text(c))).not.toThrow();
    expect(() => warr(text(w))).not.toThrow();
  });
  it("refuses an extra key", () => {
    expect(() => cert(text({ ...c, amount: 1 }))).toThrow(TypeError);
    expect(() => warr(text({ ...w, amount: 1 }))).toThrow(TypeError);
  });
  it("refuses a wrong schema", () => {
    expect(() => cert(text({ ...c, schema: "rooftec.warranty/1" }))).toThrow(TypeError);
    expect(() => warr(text({ ...w, schema: "rooftec.completion-certificate/1" }))).toThrow(TypeError);
  });
  it("refuses a changed statement or term", () => {
    expect(() => cert(text({ ...c, statements: ["Completion is payment.", COMPLETION_TERMS] }))).toThrow(TypeError);
    expect(() => warr(text({ ...w, terms: [WORKMANSHIP_TERMS] }))).toThrow(TypeError);
  });
  it("refuses a bigint value", () => {
    expect(() => cert(text({ ...c, contractVersion: 1n }))).toThrow(TypeError);
    expect(() => warr(text({ ...w, laborYears: 5n }))).toThrow(TypeError);
  });
  it("refuses out-of-range values", () => {
    expect(() => warr(text({ ...w, laborYears: 100 }))).toThrow(TypeError);
    expect(() => cert(text({ ...c, changeOrders: [1] }))).toThrow(TypeError);
    expect(() => cert(text({ ...c, number: "N1" }))).toThrow(TypeError);
    expect(() => cert(text({ ...c, physicalCompletionOn: "nope" }))).toThrow(TypeError);
  });
  it("refuses non-canonical text", () => {
    expect(() => cert(JSON.stringify(c, null, 2))).toThrow(/not in canonical form/);
    expect(() => warr(` ${text(w)}`)).toThrow(/not in canonical form/);
  });
  it("closeoutDocumentToCanonical refuses a foreign schema", () => {
    expect(() => closeoutDocumentToCanonical({ schema: "x" } as never)).toThrow(TypeError);
  });
});

describe("closeoutUnprintable applies the 018 backstop twin", () => {
  it("reports an internal key, the word simulated and a constant ID in a document that bypassed the builder", () => {
    const w = buildWarranty(warrantyInput());
    const forged = { ...w, product: "Simulated laminate (PRC-5)", margin: 1 } as unknown as typeof w;
    expect(closeoutUnprintable(forged)).toEqual(expect.arrayContaining(["internal_key", "simulated", "constant_id"]));
    const c = buildCompletionCertificate(certInput());
    expect(closeoutUnprintable({ ...c, scope: ["MNY-7 deck"] } as typeof c)).toContain("constant_id");
  });
});
