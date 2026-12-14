import { describe, expect, it } from "vitest";

import { type EngineSettings, quoteOutOfDate, type LiveQuoteInputs } from "../src";

// Synthetic shapes only: the function reads ids, revisions and settings, nothing else.
const settings = (over: Record<string, unknown> = {}) => ({ version: "synthetic-1", basePerSquare: { cash: 100n, insurance: 120n }, waste: null, ...over }) as unknown as EngineSettings;
const frozen = (over: Record<string, unknown> = {}) =>
  ({
    settings: settings(),
    sections: [{ id: "s1", revision: 2 }, { id: "s2", revision: 1 }],
    structures: [{ id: "h1", revision: 1 }],
    products: { shingle: { revision: 3 } },
    ...over,
  }) as never;
const live = (over: Partial<LiveQuoteInputs> = {}): LiveQuoteInputs => ({
  settings: settings(),
  sections: [{ id: "s2", revision: 1 }, { id: "s1", revision: 2 }],
  structures: [{ id: "h1", revision: 1 }],
  products: { shingle: { revision: 3 } } as never,
  ...over,
});

describe("quoteOutOfDate", () => {
  it("reads no reason when nothing changed", () => {
    expect(quoteOutOfDate(frozen(), live())).toEqual({ outOfDate: false, reasons: [] });
  });
  it("measurements: the same ids with another revision", () => {
    expect(quoteOutOfDate(frozen(), live({ sections: [{ id: "s1", revision: 3 }, { id: "s2", revision: 1 }] }))).toEqual({ outOfDate: true, reasons: ["measurements"] });
    expect(quoteOutOfDate(frozen(), live({ structures: [{ id: "h1", revision: 2 }] })).reasons).toEqual(["measurements"]);
  });
  it("measurements: the same ids and revisions, but a section or structure measured again (other measurement rows pinned)", () => {
    const f = frozen({ sections: [{ id: "s1", revision: 2, measurementIds: ["m1", "m2"] }], structures: [{ id: "h1", revision: 1, measurementIds: { eave: "e1" } }] });
    const same = live({ sections: [{ id: "s1", revision: 2, measurementIds: ["m2", "m1"] }], structures: [{ id: "h1", revision: 1, measurementIds: { eave: "e1" } }] });
    expect(quoteOutOfDate(f, same)).toEqual({ outOfDate: false, reasons: [] });
    expect(quoteOutOfDate(f, { ...same, sections: [{ id: "s1", revision: 2, measurementIds: ["m1", "m3"] }] }).reasons).toEqual(["measurements"]);
    expect(quoteOutOfDate(f, { ...same, structures: [{ id: "h1", revision: 1, measurementIds: { eave: "e2" } }] }).reasons).toEqual(["measurements"]);
  });
  it("sections: a section added or removed", () => {
    expect(quoteOutOfDate(frozen(), live({ sections: [{ id: "s1", revision: 2 }, { id: "s2", revision: 1 }, { id: "s3", revision: 1 }] })).reasons).toEqual(["sections"]);
    expect(quoteOutOfDate(frozen(), live({ sections: [{ id: "s1", revision: 2 }] })).reasons).toEqual(["sections"]);
    expect(quoteOutOfDate(frozen(), live({ structures: [] })).reasons).toEqual(["sections"]);
  });
  it("rates: the frozen settings differ from the live ones, an unset line included", () => {
    expect(quoteOutOfDate(frozen(), live({ settings: settings({ basePerSquare: { cash: 110n, insurance: 120n } }) })).reasons).toEqual(["rates"]);
    expect(quoteOutOfDate(frozen(), live({ settings: settings({ waste: 10n }) })).reasons).toEqual(["rates"]);
  });
  it("products: a pin's revision differs, or a pin was added or removed", () => {
    expect(quoteOutOfDate(frozen(), live({ products: { shingle: { revision: 4 } } as never })).reasons).toEqual(["products"]);
    expect(quoteOutOfDate(frozen(), live({ products: {} })).reasons).toEqual(["products"]);
    expect(quoteOutOfDate(frozen(), live({ products: { shingle: { revision: 3 }, underlayment: { revision: 1 } } as never })).reasons).toEqual(["products"]);
  });
  it("products: a new price event on a pinned product, its revision unchanged", () => {
    const f = frozen({ products: { shingle: { revision: 3, events: [{ id: "e1" }, { id: "e2" }] } } });
    const at = (events: { id: string }[]) => live({ products: { shingle: { revision: 3, events } } as never });
    expect(quoteOutOfDate(f, at([{ id: "e2" }, { id: "e1" }]))).toEqual({ outOfDate: false, reasons: [] });
    expect(quoteOutOfDate(f, at([{ id: "e1" }, { id: "e2" }, { id: "e3" }])).reasons).toEqual(["products"]);
  });
  it("products: read only for a cost-derived version; a direct-rate or typed price never moves with a product or supplier price", () => {
    const with_ = (mode: string) => frozen({ choices: { pricing: { mode } }, products: { shingle: { revision: 3, events: [{ id: "e1" }] } } });
    const changed = live({ products: { shingle: { revision: 4, events: [{ id: "e1" }, { id: "e2" }] } } as never });
    expect(quoteOutOfDate(with_("cost-derived"), changed).reasons).toEqual(["products"]);
    expect(quoteOutOfDate(with_("direct-rate"), changed)).toEqual({ outOfDate: false, reasons: [] });
    expect(quoteOutOfDate(with_("final-entered"), changed)).toEqual({ outOfDate: false, reasons: [] });
  });
  it("lists every reason that applies", () => {
    const r = quoteOutOfDate(frozen(), live({ sections: [{ id: "s1", revision: 9 }], settings: settings({ waste: 5n }), products: {} }));
    expect(r.reasons).toEqual(["measurements", "sections", "rates", "products"]);
  });
});
