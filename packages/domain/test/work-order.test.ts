import { describe, expect, it } from "vitest";

import { canonicalJson } from "../src/canonical";
import {
  MONEY_KEY,
  WORK_ORDER_SCHEMA,
  WorkOrderMoneyError,
  type WorkOrderContent,
  decodeWorkOrder,
  encodeWorkOrder,
  WORK_ORDER_WORDS,
  workOrderContent,
  workOrderFixedLines,
} from "../src/work-order";

// T15 work order (rooftec.work-order/1): JSON on screen, no money (Crew sees no money anywhere).

const input = {
  number: 1,
  contractVersionNumber: 2,
  property: "123 Example Street, Sioux Falls SD",
  sections: [
    { name: "Main house", system: "Architectural shingle", squares: "26.00" },
    { name: "Garage", system: null, squares: "unknown" },
  ],
  materials: [
    { line: "Shingle bundles", sku: "SKU-1", unit: "bundle", quantity: "84" },
    { line: "Ridge cap", sku: null, unit: "bundle", quantity: "unknown (QTY-3)" },
  ],
  dates: { startsOn: "2026-05-04", endsOn: "2026-05-06" },
  notes: ["Use separate ridge vents; accurate cut lines"],
};
const content = (): WorkOrderContent => workOrderContent(input);
const cast = (extra: object): WorkOrderContent => ({ ...content(), ...extra }) as WorkOrderContent;

describe("work order content", () => {
  it("round-trips and the text is canonical", () => {
    const c = content();
    const text = encodeWorkOrder(c);
    expect(decodeWorkOrder(text)).toEqual(c);
    expect(text).toBe(canonicalJson(decodeWorkOrder(text)));
    expect(c.schema).toBe(WORK_ORDER_SCHEMA);
    expect(c.counselSlot).toBe("S36 terms: counsel or CPA");
    expect(Object.isFrozen(c)).toBe(true);
  });

  it("accepts ordinary words that contain money letters inside values", () => {
    expect(content().notes[0]).toBe("Use separate ridge vents; accurate cut lines");
    for (const k of Object.keys(JSON.parse(encodeWorkOrder(content())) as object)) expect(MONEY_KEY.test(k)).toBe(false);
  });

  it("encode refuses money keys, a dollar sign and any bigint", () => {
    for (const extra of [{ unitPrice: 1 }, { totalCents: 5 }, { rate: "x" }, { paid: "yes" }, { amountDue: "x" }, { due: "x" }, { cost: "x" }, { margin: "x" }, { balance: "x" }]) {
      expect(() => encodeWorkOrder(cast(extra))).toThrow(WorkOrderMoneyError);
    }
    try {
      encodeWorkOrder(cast({ unitPrice: 1 }));
    } catch (e) {
      expect((e as WorkOrderMoneyError).path).toContain("unitPrice");
    }
    expect(() => encodeWorkOrder({ ...content(), notes: ["Pay $40"] })).toThrow(WorkOrderMoneyError);
    expect(() => encodeWorkOrder(cast({ notes: [40n] }))).toThrow(WorkOrderMoneyError);
    expect(() => encodeWorkOrder(cast({ extra: { deep: [10n] } }))).toThrow(WorkOrderMoneyError);
    expect(() => encodeWorkOrder(cast({ dates: { startsOn: 5, endsOn: null } }))).toThrow(WorkOrderMoneyError);
    expect(new WorkOrderMoneyError("a.b", "x")).toBeInstanceOf(TypeError);
  });

  it("decode is strict", () => {
    const base = JSON.parse(encodeWorkOrder(content())) as Record<string, unknown>;
    const text = (o: object): string => canonicalJson(o);
    expect(() => decodeWorkOrder(text({ ...base, schema: "rooftec.work-order/2" }))).toThrow(TypeError);
    expect(() => decodeWorkOrder(text({ ...base, extra: "x" }))).toThrow(TypeError);
    const { counselSlot: _drop, ...missing } = base;
    expect(() => decodeWorkOrder(text(missing))).toThrow(TypeError);
    expect(() => decodeWorkOrder(text({ ...base, counselSlot: "other" }))).toThrow(TypeError);
    expect(() => decodeWorkOrder(JSON.stringify(Object.fromEntries(Object.entries(base).reverse())))).toThrow(TypeError); // key order
    expect(() => decodeWorkOrder(JSON.stringify(base, null, 2))).toThrow(TypeError); // whitespace
    expect(() => decodeWorkOrder(text({ ...base, totalCents: 5 }))).toThrow(WorkOrderMoneyError);
    expect(() => decodeWorkOrder(text({ ...base, notes: ["Pay $40"] }))).toThrow(WorkOrderMoneyError);
    expect(() => decodeWorkOrder(text({ ...base, number: "1" }))).toThrow(TypeError);
    expect(() => decodeWorkOrder("not json")).toThrow(TypeError);
  });

  it("refuses bad input", () => {
    expect(() => workOrderContent({ ...input, number: 0 })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, number: 101 })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, contractVersionNumber: 0 })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, dates: { startsOn: "2026-05-07", endsOn: "2026-05-06" } })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, dates: { startsOn: "2026-02-30", endsOn: null } })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, property: "  " })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, notes: ["x".repeat(501)] })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, notes: Array.from({ length: 21 }, () => "n") })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, sections: Array.from({ length: 101 }, () => input.sections[0]!) })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, sections: [{ name: "A", system: null, squares: "26" }] })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, materials: [{ line: "A", sku: null, unit: "ea", quantity: "-3" }] })).toThrow(RangeError);
    expect(() => workOrderContent({ ...input, number: 1.5 })).toThrow(RangeError);
  });

  it("accepts open dates and trims and normalizes text", () => {
    const c = workOrderContent({ ...input, dates: { startsOn: null, endsOn: null }, property: "  Café Rd  " });
    expect(c.property).toBe("Café Rd");
    expect(c.dates).toEqual({ startsOn: null, endsOn: null });
  });
});

describe("the fixed lines carry a word key (A39a)", () => {
  it("lists each fixed line with its key and where it sits, and no typed text", () => {
    const lines = workOrderFixedLines(content());
    expect(lines).toEqual([
      { key: "workorder.unknown", text: "unknown", path: "sections[1].squares" },
      { key: "workorder.unknown", text: "unknown (QTY-3)", path: "materials[1].quantity" },
      { key: "workorder.counsel_slot", text: "S36 terms: counsel or CPA", path: "counselSlot" },
    ]);
    expect(lines.map((l) => l.text).join("|")).not.toContain("Use separate ridge vents");
  });
  it("finds the unit and address words, and every key's English is the stored text", () => {
    const c = workOrderContent({ ...input, property: "address not recorded", materials: [{ line: "Nails", sku: null, unit: "unit not set", quantity: "3" }] });
    expect(workOrderFixedLines(c).map((l) => l.key)).toEqual([
      "workorder.address_not_recorded",
      "workorder.unknown",
      "workorder.unit_not_set",
      "workorder.counsel_slot",
    ]);
    expect(Object.keys(WORK_ORDER_WORDS).every((k) => /^workorder\.[a-z_]+$/.test(k))).toBe(true);
    expect(WORK_ORDER_WORDS["workorder.unknown"]).toBe("unknown");
  });
});
