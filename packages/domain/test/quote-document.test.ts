import { describe, expect, it } from "vitest";

import {
  type CustomerFacing,
  type DocumentContext,
  type EngineSettings,
  type Maybe,
  type QuoteVersionResult,
  type VersionPricing,
  customerDocument,
  customerToCanonical,
  documentLines,
  dollars,
  entered,
  formatDocumentMoney,
  formatDollars,
  formatLongDay,
  freezeQuote,
  inferred,
  known,
  percent,
  printableText,
  quoteFromSnapshot,
  settingsFromConstants,
  unknown,
  unprintable,
  unprintableAdvice,
  unprintableCharacters,
} from "../src/server";
import { AT, type FixtureSection, type FixtureStructure, fixture, sectionInput } from "./fixture-input";
import { MAIN, type SyntheticPrice, ZEROS, choices, freeze, snapshotInput, snapshotProducts, typed } from "./quote-input";

// The customer document (T12): C.2 (no internal figure on a customer document), invariant 3 and R8 (only
// measured or entered values print), S15 (work not included) and unknown-is-not-zero. Fixtures:
// fx06-warning-only, 25-square and an FX14-style label case. Every value here is synthetic.

const real = settingsFromConstants();

const ctx = (more: Partial<DocumentContext> = {}): DocumentContext => ({
  companyName: entered("Synthetic Roofing Co", "company record", AT),
  propertyText: entered("100 Synthetic Ave, Sioux Falls, SD 57104", "property record", AT),
  preparedFor: entered("Pat Example", "primary contact", AT),
  versionNumber: 1,
  reference: "00000000-0000-4000-8000-000000000001",
  dated: "2026-11-07",
  validUntil: null,
  ...more,
});

const textOf = (r: QuoteVersionResult, more: Partial<DocumentContext> = {}): string[] => documentLines(customerDocument(r.customer, ctx(more))).map((l) => l.text);

describe("R8 and invariant 3: draft and inferred values never print (FX14-style label case)", () => {
  // The live section carries a lidar draft area of 4321 sq ft beside the measured 1500; the lidar pitch is 9.25.
  const liveSection = { ...sectionInput({ ...MAIN, roofSqFt: "1500" }), draft: inferred(4321n, "synthetic lidar draft", AT) };

  it("prints the measured area and pitch, and neither the draft area nor the inferred pitch", () => {
    // The server freezes a section without its draft slot, as snapshotSection() does.
    const { draft: _draft, ...frozen } = liveSection;
    const input = snapshotInput({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }));
    const r = quoteFromSnapshot(freezeQuote({ ...input, sections: [{ ...frozen, revision: 1 }] }));
    const text = textOf(r).join("\n");
    expect(text).toContain("House, A main: asphalt shingles, 15.00 squares, pitch 6.00/12");
    for (const leak of ["4321", "43.21", "9.25", "lidar"]) expect(text).not.toContain(leak);
  });

  it("refuses an inferred pitch at the freeze and at the document, cast past the types", () => {
    const lidar = inferred({ kind: "exact" as const, rise: "9.25" }, "synthetic lidar", AT) as never;
    const input = snapshotInput({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }));
    expect(() => freezeQuote({ ...input, sections: [{ ...input.sections[0]!, pitch: lidar }] })).toThrow(TypeError);
    expect(() => freezeQuote({ ...input, sections: [{ ...liveSection, revision: 1 } as never] })).toThrow(/never enters a quote version/);
    const r = quoteFromSnapshot(freezeQuote(input));
    const sneaky: CustomerFacing = { ...r.customer, sections: [{ ...r.customer.sections[0]!, pitch: lidar }] };
    expect(() => customerDocument(sneaky, ctx())).toThrow(/R8/);
    const draftTotal: CustomerFacing = { ...r.customer, priceFrom: [inferred(1n, "synthetic", AT) as never] };
    expect(() => customerDocument(draftTotal, ctx())).toThrow(/R8/);
  });
});

describe("C.2: no internal figure reaches the customer document, in any mode (synthetic odd values)", () => {
  // Odd synthetic rates and prices, so any leak is easy to find: LAB-1 137.13, LAB-3 21.17, h 13.07%, m 21.13%,
  // a customer pitch add-on of 11.39, LAB-6 $1,234.57 and LAB-7 $17.19.
  const settings: EngineSettings = {
    ...real,
    version: "synthetic-c2",
    laborRates: { ...real.laborRates, perSquare: dollars("137.13"), addOnPerSquare: dollars("21.17") },
    pitchAddOnPerSquare: dollars("11.39"),
    waste: percent("10"),
    overhead: percent("13.07"),
    margin: percent("21.13"),
    marginFloor: percent("15"),
  };
  const PRICES: Record<string, SyntheticPrice> = {
    shingles: { price: "71.37", coverage: null, unit: "bundle" },
    underlayment: { price: "99.47", coverage: "1000", unit: "roll" },
    starter: { price: "43.91", coverage: "100", unit: "bundle" },
    hip_ridge: { price: "57.13", coverage: "30", unit: "bundle" },
    ice_water: { price: "91.53", coverage: "66", unit: "roll" },
    drip_edge: { price: "8.69", coverage: "10", unit: "piece" },
    vents: { price: "21.47", coverage: "1", unit: "each" },
    pipe_boots: { price: "15.83", coverage: "1", unit: "each" },
    fasteners: { price: "907.31", coverage: "2750", unit: "box" },
  };
  const house: FixtureStructure = {
    id: "house",
    name: "House",
    kind: "house",
    edges: { eave: "1200", rake: "960", hip: "0", ridge: "480", valley: "0" },
    counts: { roof_vent: "4", pipe_boot: "2" },
  };
  const steep: FixtureSection = { ...MAIN, id: "S", name: "S steep", pitch: "8.00", roofSqFt: "1000" };
  const live = { sections: [MAIN, steep], structures: [house], products: snapshotProducts(PRICES), settings };
  const adjustments = {
    laborOverrides: [{ sectionId: "S", amount: typed(dollars("1234.57")), reason: "synthetic: 8/12 crew quote" }],
    steepAddOns: [{ sectionId: "S", perSquare: typed(dollars("17.19")), reason: "synthetic: steep walk" }],
  };
  const modes: [string, VersionPricing][] = [
    ["direct-rate cash", { mode: "direct-rate", basis: "cash" }],
    ["cost-derived", { mode: "cost-derived" }],
    ["typed $11,111.11", { mode: "final-entered", total: typed(dollars("11111.11")) }],
  ];
  const results = modes.map(([name, pricing]) => [name, quoteFromSnapshot(freeze(live, choices(pricing, adjustments)))] as const);
  const group = (cents: bigint): string => {
    const [whole = "", frac = ""] = formatDollars(cents).split(".");
    return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac}`;
  };
  const asMoney = (cents: bigint): string[] => [formatDollars(cents), group(cents)];
  const knownOf = (m: Maybe<bigint>): bigint[] => (m.known ? [m.value] : []);
  const percentText = (p: bigint): string[] => {
    const abs = p < 0n ? -p : p;
    const four = `${abs / 10_000n}.${(abs % 10_000n).toString().padStart(4, "0")}`;
    return [four, four.replace(/0+$/, "").replace(/\.$/, "")];
  };
  /** A whole value, not part of a longer number: "17.19" must not match "$1,717.19" falsely, nor miss "$17.19". */
  const asValue = (text: string) => new RegExp(`(?<![0-9.,])${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9])`);

  it("computes every internal figure it then looks for", () => {
    for (const [name, r] of results) {
      expect(r.internal.labor.known, name).toBe(true);
      expect(r.internal.directCost.known, name).toBe(true);
      expect(r.total.known, name).toBe(true);
    }
  });

  for (const [name, r] of results) {
    it(`${name}: prints none of them, nor any cost word or constant ID`, () => {
      const doc = customerDocument(r.customer, ctx());
      const lines = documentLines(doc).map((l) => l.text);
      const text = lines.join("\n");
      const printedTotal = r.total.known ? r.total.value : -1n;
      const internalCents = [
        ...knownOf(r.internal.labor),
        ...knownOf(r.internal.materials),
        ...knownOf(r.internal.directCost),
        ...knownOf(r.internal.costDerivedTotal),
        ...knownOf(r.draft.directRate.cash.total),
        ...knownOf(r.draft.directRate.insurance.total),
        ...r.draft.sections.flatMap((s) => (s.labor === null ? [] : knownOf(s.labor))),
        ...r.draft.takeoff.lines.flatMap((l) => [...knownOf(l.extended), ...(l.price !== null && "cents" in l.price ? [l.price.cents] : [])]),
        settings.laborRates.perSquare,
        settings.laborRates.addOnPerSquare,
        settings.basePerSquare.cash,
        settings.basePerSquare.insurance,
        settings.pitchAddOnPerSquare!,
        dollars("1234.57"),
        dollars("17.19"),
      ].filter((c) => c !== printedTotal);
      const forbidden = [
        ...internalCents.flatMap(asMoney),
        ...[settings.overhead!, settings.margin!, settings.marginFloor!, ...knownOf(r.internal.impliedMargin)].flatMap(percentText),
      ];
      // No forbidden value equals one that legitimately prints (the total, the squares, the pitches).
      const printed = [
        ...(r.total.known ? asMoney(r.total.value) : []),
        ...doc.sections.flatMap((s) => [s.squares?.value, s.pitch?.value].filter((v): v is string => v !== undefined)),
      ];
      expect(forbidden.filter((f) => printed.includes(f))).toEqual([]);
      for (const f of forbidden) expect(asValue(f).test(text), `${name} leaked ${f}`).toBe(false);
      expect(text).not.toMatch(/labor|cost|overhead|margin|floor|warning|bundle|supplier/i);
      expect(text).not.toMatch(/\b(LAB|PRC|QTY|MAT|MNY|CLK|NUM)-\d/);
      for (const supplierLine of [settings.productLine, settings.storeLabel]) expect(text).not.toContain(supplierLine);
      expect(text).not.toMatch(/direct-rate|cost-derived|final-entered|insurance|\bcash\b|typed/i);
      // No internal key anywhere in the document or the customer view.
      const keys = new Set<string>();
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) (keys.add(k), walk(x));
      };
      walk(doc);
      walk(r.customer);
      const internalKeys = [...Object.keys(r.internal), "unitPrice", "extended", "mode", "basis", "warnings", "constant"];
      expect(internalKeys.filter((k) => keys.has(k))).toEqual([]);
      expect(lines.every((l) => /^[\x20-\x7e]*$/.test(l))).toBe(true);
    });
  }
});

describe("the customer view holds customer text only (C.2): no internal reason, constant ID, mode, person or time", () => {
  // Every typed value carries the server's provenance, a preparer's user id and a time; the measured ones carry
  // a source and a time. None of it belongs in the customer view: the snapshot keeps the provenance.
  const by = <T>(value: T) => entered(value, "typed on the quote version by user-abc-123", "2026-11-07T15:00:00.000Z");
  const report: FixtureSection = { ...MAIN, roofSqFt: "2750", roofLabel: "entered", roofIncludesWaste: true };
  const { roofSqFt: _drop, ...noRoof } = MAIN;
  const porch: FixtureSection = { ...noRoof, id: "P", name: "P porch", pitch: null, plan: { sqFt: "400" } };
  const bare: FixtureSection = { ...noRoof, id: "N", name: "N nothing", pitch: null };
  const extras = [{ description: by("Gutters"), amount: by(dollars("500.00")) }];
  const cases: [string, QuoteVersionResult][] = [
    ["cost-derived, D, h and m unknown", quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "cost-derived" })))],
    [
      "direct-rate at 8/12 with PRC-3 unset, an extra and a typed line",
      quoteFromSnapshot(
        freeze({ sections: [{ ...MAIN, pitch: "8.00" }], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }, { extras, workNotIncluded: [by("Fascia")] })),
      ),
    ],
    [
      "typed $12,500.00 over a waste-inclusive report, a footprint without pitch and nothing measured",
      quoteFromSnapshot(freeze({ sections: [report, porch, bare], structures: [ZEROS], settings: real }, choices({ mode: "final-entered", total: by(dollars("12500.00")) }))),
    ],
  ];
  const CUSTOMER_UNKNOWN = ["not set", "area not measured", "net area not known"];

  for (const [name, r] of cases) {
    it(`${name}: no internal word, constant ID, user id, source or time, and only the fixed unknown texts`, () => {
      const json = customerToCanonical(r.customer);
      expect(json).not.toMatch(/\b[A-Z]{1,3}-?\d/);
      expect(json).not.toMatch(/cost|labor|overhead|margin|unset|waste|typed|user-abc-123|synthetic|tape|gauge|footprint|report|2026-11-0/i);
      const reasons: string[] = [];
      const provenance: string[] = [];
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v !== null && typeof v === "object") {
          const o = v as Record<string, unknown>;
          if (o.known === false) reasons.push(String(o.reason));
          if ("label" in o) provenance.push(`${String(o.source)}|${String(o.at)}`);
          Object.values(o).forEach(walk);
        }
      };
      walk(r.customer);
      expect(reasons.filter((x) => !CUSTOMER_UNKNOWN.includes(x))).toEqual([]);
      expect(provenance.length).toBeGreaterThan(0);
      expect(provenance.filter((x) => x !== "|")).toEqual([]);
    });
  }

  it("prints 'net area not known' for a recorded area whose net is unknown, and 'area not measured' only where none is recorded", () => {
    const lines = textOf(cases[2]![1]);
    expect(lines).toContain("House, A main: asphalt shingles, net area not known, pitch 6.00/12");
    expect(lines).toContain("House, P porch: asphalt shingles, net area not known, pitch not measured");
    expect(lines).toContain("House, N nothing: asphalt shingles, area not measured, pitch not measured");
    expect(lines).toContain("Total: $12,500.00");
  });
});

describe("unknown is never zero on a customer document", () => {
  interface Fx06 {
    structures: FixtureStructure[];
    sections: FixtureSection[];
  }
  const f = fixture<Fx06>("fx06-warning-only.json");

  it("prints 'not set', 'area not measured' and 'pitch not measured', and never 0.00", () => {
    const sections = f.sections.map((s) => (s.id === "B" ? { ...s, pitch: null } : s));
    const r = quoteFromSnapshot(freeze({ sections, structures: f.structures, settings: real }, choices({ mode: "direct-rate", basis: "cash" })));
    expect(r.total.known).toBe(false);
    const lines = textOf(r, { dated: null });
    expect(lines).toContain("Total: not set");
    expect(lines).toContain("Detached garage, G garage: asphalt shingles, area not measured, pitch 4.00/12");
    expect(lines).toContain("House, B rear: asphalt shingles, 10.00 squares, pitch not measured");
    expect(lines).toContain("Dated: set when the quote is approved");
    expect(lines.join("\n")).not.toMatch(/(?<![0-9])0\.00\b/);
  });

  it("refuses to format a known amount of zero or less, and groups thousands", () => {
    expect(() => formatDocumentMoney(known(0n))).toThrow(RangeError);
    expect(() => formatDocumentMoney(known(-1n))).toThrow(RangeError);
    expect(formatDocumentMoney(unknown("customer pitch add-on unknown"))).toBe("not set");
    expect(formatDocumentMoney(known(123_456_789n))).toBe("$1,234,567.89");
    expect(formatDocumentMoney(known(925_000n))).toBe("$9,250.00");
    expect(formatDocumentMoney(known(1n))).toBe("$0.01");
    expect(formatDocumentMoney(known(10_000n))).toBe("$100.00");
  });

  it("prints a typed price over a roof with nothing measured, from the typed value alone (25-square.json at 7.00)", () => {
    const t = fixture<{ price: { pitch: string }[] }>("25-square.json");
    const steep = { ...MAIN, pitch: t.price[0]!.pitch };
    const direct = quoteFromSnapshot(freeze({ sections: [steep], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" })));
    expect(textOf(direct)).toContain("Total: not set");
    const { roofSqFt: _drop, ...bare } = steep;
    const r = quoteFromSnapshot(freeze({ sections: [{ ...bare, pitch: null }], structures: [ZEROS], settings: real }, choices({ mode: "final-entered", total: typed(dollars("12500.00")) })));
    const lines = textOf(r);
    expect(lines).toContain("House, A main: asphalt shingles, area not measured, pitch not measured");
    expect(lines).toContain("Total: $12,500.00");
  });
});

describe("the document's contents and order (plan section 4)", () => {
  const extra = { description: typed("Synthetic skylight reflash"), amount: typed(dollars("1234.57")) };
  const excluded: FixtureSection = { ...MAIN, id: "X", name: "X porch", roofSqFt: "300", excluded: "Customer keeps the metal porch roof" };

  it("prints every line in order, with the roof line when there are extras", () => {
    const r = quoteFromSnapshot(
      freeze(
        { sections: [MAIN, excluded], structures: [ZEROS], settings: real },
        choices({ mode: "direct-rate", basis: "cash" }, { extras: [extra], workNotIncluded: [typed("Gutters and downspouts")] }),
      ),
    );
    const lines = documentLines(customerDocument(r.customer, ctx({ validUntil: "2026-12-07" })));
    expect(lines).toEqual([
      { text: "Synthetic Roofing Co", size: 16, bold: true },
      { text: "Roof replacement quote", size: 14, bold: true },
      { text: "Version 1 - reference 00000000-0000-4000-8000-000000000001" },
      { text: "Dated: November 7, 2026" },
      { text: "Property: 100 Synthetic Ave, Sioux Falls, SD 57104" },
      { text: "Prepared for: Pat Example" },
      { text: "Roof sections", size: 12, bold: true, gap: 12 },
      { text: "House, A main: asphalt shingles, 25.00 squares, pitch 6.00/12" },
      { text: "Price", size: 12, bold: true, gap: 12 },
      { text: "Roof replacement: $9,250.00" },
      { text: "Synthetic skylight reflash: $1,234.57" },
      { text: "Total: $10,484.57", size: 11, bold: true },
      { text: "Work not included", size: 12, bold: true, gap: 12 },
      { text: "X porch: Customer keeps the metal porch roof" },
      { text: "Gutters and downspouts" },
      { text: "Terms", size: 12, bold: true, gap: 12 },
      { text: "Price valid until: December 7, 2026" },
      { text: "Material price changes: pending counsel review" },
      { text: "Hidden conditions (for example, deck sheets): unit prices and limit pending" },
      { text: "Taxes and the contractor's excise: pending CPA review" },
      { text: "Lines marked pending are not yet reviewed and are not final terms.", size: 8, gap: 16 },
    ]);
  });

  it("always prints 'Work not included', with 'None listed.' when there is nothing, and the pending terms under the recorded constants", () => {
    const r = quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" })));
    const lines = textOf(r, { preparedFor: null, propertyText: null });
    const at = lines.indexOf("Work not included");
    expect(at).toBeGreaterThan(0);
    expect(lines[at + 1]).toBe("None listed.");
    // No extras: no roof line at all, not even "Roof replacement: not set" (plan section 4; review F37).
    expect(lines.filter((l) => l.startsWith("Roof replacement:"))).toEqual([]);
    expect(lines).toContain("Total: $9,250.00");
    expect(lines).toContain("Property: address not recorded");
    expect(lines.some((l) => l.startsWith("Prepared for"))).toBe(false);
    expect(real.priceHoldDays).toBeNull();
    expect(lines.slice(-5)).toEqual([
      "Price valid until: not yet set (price-hold days pending)",
      "Material price changes: pending counsel review",
      "Hidden conditions (for example, deck sheets): unit prices and limit pending",
      "Taxes and the contractor's excise: pending CPA review",
      "Lines marked pending are not yet reviewed and are not final terms.",
    ]);
  });

  it("before approval names the frozen price-hold days when CLK-10 is set; once dated, only the day prints (review F24)", () => {
    const r = quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" })));
    const term = (more: Partial<DocumentContext>) => textOf(r, more).find((l) => l.startsWith("Price valid until:"));
    expect(term({ dated: null, validUntil: null, holdDays: 30 })).toBe("Price valid until: 30 days after the quote is approved");
    expect(term({ dated: null, validUntil: null, holdDays: 1 })).toBe("Price valid until: 1 day after the quote is approved");
    expect(term({ dated: null, validUntil: null, holdDays: null })).toBe("Price valid until: not yet set (price-hold days pending)");
    expect(term({ dated: null, validUntil: null })).toBe("Price valid until: not yet set (price-hold days pending)");
    // A dated document prints the day, or pending with CLK-10 unset; never the hold days.
    expect(term({ dated: "2026-11-07", validUntil: "2026-12-07", holdDays: 30 })).toBe("Price valid until: December 7, 2026");
    expect(term({ dated: "2026-11-07", validUntil: null, holdDays: 30 })).toBe("Price valid until: not yet set (price-hold days pending)");
    expect(() => term({ dated: null, validUntil: null, holdDays: 0 })).toThrow(RangeError);
  });

  it("prints no warning text: the frozen warnings stay off the document (fx06-warning-only.json)", () => {
    const f = fixture<{ structures: FixtureStructure[]; sections: FixtureSection[] }>("fx06-warning-only.json");
    const r = quoteFromSnapshot(freeze({ sections: f.sections, structures: f.structures, settings: real }, choices({ mode: "final-entered", total: typed(dollars("12500.00")) })));
    const text = textOf(r).join("\n");
    expect(r.warnings.length).toBeGreaterThan(0);
    for (const w of r.warnings) expect(text).not.toContain(w.message);
    expect(text).not.toMatch(/unset|unknown|uncertain|acknowledg|dismiss/i);
  });

  it("generates ASCII only, and lists the typed fields the PDF cannot print", () => {
    const odd: FixtureSection = { ...MAIN, name: "A main \u2192 south" };
    const r = quoteFromSnapshot(
      freeze({ sections: [odd], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: [typed("Café awning"), typed("Line one\nline two")] })),
    );
    const doc = customerDocument(r.customer, ctx({ preparedFor: entered("José \u{1F3E0}", "primary contact", AT) }));
    expect(unprintable(doc)).toEqual(["heading.preparedFor", "sections[0].name", "workNotIncluded[1]"]);
    const plain = customerDocument(quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }))).customer, ctx());
    expect(unprintable(plain)).toEqual([]);
    expect(documentLines(plain).every((l) => /^[\x20-\x7e]*$/.test(l.text))).toBe(true);
  });

  it("prints the curly quotes, dashes, bullet, ellipsis, euro and trade mark a phone types (WinAnsi 0x80 to 0x9F)", () => {
    for (const ch of ["\u2018", "\u2019", "\u201c", "\u201d", "\u2013", "\u2014", "\u2022", "\u2026", "\u20ac", "\u2122"]) expect(printableText(`Owner${ch}s`), ch).toBe(true);
    for (const ch of ["\u2192", "\u{1F3E0}", "\n", "\u0301", "\u0081", "\u2028"]) expect(printableText(`a${ch}b`), JSON.stringify(ch)).toBe(false);
    const smart: FixtureSection = { ...MAIN, name: "Owner\u2019s garage \u2013 \u201cnew\u201d" };
    const r = quoteFromSnapshot(
      freeze({ sections: [smart], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: [typed("Owner\u2019s gutters\u2026 \u2022 fascia \u2014 later")] })),
    );
    const doc = customerDocument(r.customer, ctx({ companyName: entered("Carson\u2019s Roofing \u2013 Sioux Falls", "company record", AT) }));
    expect(unprintable(doc)).toEqual([]);
    expect(unprintableAdvice(doc)).toEqual([]);
    expect(documentLines(doc).map((l) => l.text)).toContain("House, Owner\u2019s garage \u2013 \u201cnew\u201d: asphalt shingles, 25.00 squares, pitch 6.00/12");
    // A decomposed accent is composed (NFC) before it is checked and printed.
    const nfd = customerDocument(r.customer, ctx({ preparedFor: entered("Jose\u0301", "primary contact", AT) }));
    expect(unprintable(nfd)).toEqual([]);
    expect(nfd.heading.preparedFor).toBe("Jos\u00e9");
  });

  it("names the characters the PDF cannot print, and says for each field what to correct and where", () => {
    expect(unprintableCharacters("A \u2192 B \u{1F3E0} \u2192\nC\u0301")).toEqual(['"\u2192" (U+2192)', '"\u{1F3E0}" (U+1F3E0)', "U+000A", "U+0301"]);
    expect(unprintableCharacters("Owner\u2019s \u2013 plain")).toEqual([]);
    const odd: FixtureSection = { ...MAIN, name: "A \u2192 main" };
    const r = quoteFromSnapshot(
      freeze(
        { sections: [odd], structures: [ZEROS], settings: real },
        choices({ mode: "direct-rate", basis: "cash" }, { extras: [{ description: typed("Skylight \u2192 east"), amount: typed(dollars("100.00")) }], workNotIncluded: [typed("Gutters \u{1F3E0}")] }),
      ),
    );
    const doc = customerDocument(
      r.customer,
      ctx({
        companyName: entered("Roofing \u2192 Co", "company record", AT),
        propertyText: entered("1 Main \u2192 St", "property record", AT),
        preparedFor: entered("Pat \u{1F3E0}", "primary contact", AT),
      }),
    );
    expect(unprintable(doc)).toEqual(["heading.company", "heading.property", "heading.preparedFor", "sections[0].name", "extras[0].name", "workNotIncluded[0]"]);
    expect(unprintableAdvice(doc)).toEqual([
      'The company name holds "\u2192" (U+2192): correct it in the company record, then approve again.',
      'The property address holds "\u2192" (U+2192): correct it on the property, then approve again.',
      'The primary contact\'s name holds "\u{1F3E0}" (U+1F3E0): correct it in the contact record, then approve again.',
      'Roof section 1 ("House, A ? main") holds "\u2192" (U+2192): correct the structure or section name on Measurements, then prepare a new version.',
      'Extra line 1 holds "\u2192" (U+2192): prepare a new version with it retyped.',
      'Work-not-included line 1 holds "\u{1F3E0}" (U+1F3E0): correct the excluded section on Measurements or retype the line, then prepare a new version.',
    ]);
  });

  it("formats days from a fixed month list, refusing impossible ones", () => {
    expect(formatLongDay("2026-11-07")).toBe("November 7, 2026");
    expect(formatLongDay("2028-02-29")).toBe("February 29, 2028");
    expect(formatLongDay("2026-01-31")).toBe("January 31, 2026");
    for (const bad of ["2026-02-29", "2026-13-01", "2026-04-31", "2026-11-00", "Nov 7, 2026"]) expect(() => formatLongDay(bad), bad).toThrow(RangeError);
  });
});
