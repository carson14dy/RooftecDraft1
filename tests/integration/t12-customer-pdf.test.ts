import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { documentFromCanonical, documentLines, dollars, percent } from "@rooftec/domain/server";

import { VERSION_COST_KEYS } from "../../server/draft-quote";
import { sha256Hex } from "../../server/quote-pdf";
import { buildRoof, type BuiltRoof, createWorld, hasDatabase, keysOf, type World } from "./helpers";
import { ODD_PRICES, addPrices, approved, flat, newOption, pdfText, prepared, real, syntheticFull } from "./quote-helpers";

// C.2 and invariant 3 for the customer PDF (FX02): in every pricing mode, no internal figure (labor, materials,
// unit or supplier prices, extended costs, D, overhead, margin, the back-solved margin, the floor, the per-square
// rates, the LAB-6/LAB-7 entries, the other mode's total) and no draft or inferred value appears in the PDF's
// text, its raw bytes, the preview or the stored document. Every rate and price here is synthetic and odd, so a
// leak is findable; the test first checks that no forbidden value is also a legitimately printed one.

const settings = syntheticFull("customer-pdf", {
  laborRates: { ...real.laborRates, perSquare: dollars("137.13"), addOnPerSquare: dollars("21.17") },
  overhead: percent("13.07"),
  margin: percent("21.13"),
  pitchAddOnPerSquare: dollars("31.19"),
});
const SETTING_FIGURES = ["137.13", "21.17", "31.19", "370.00", "420.00", "13.07", "21.13"];
/** R8: a draft roof area of 4321 sq ft, an inferred plan area of 1777 sq ft and an inferred pitch of 9.25/12. */
const DRAFT_FIGURES = ["4321", "43.21", "1777", "17.77", "9.25"];

const UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const grouped = (m: string) => {
  const [whole = "", cents = ""] = m.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents}`;
};
/** A money figure as "1234.57", "1,234.57" and cents "123457". */
const moneyForms = (m: string) => [m, grouped(m), String(BigInt(m.replace(".", "")))];
/** A percentage as stored ("13.0700") and trimmed ("13.07"). */
const percentForms = (p: string) => [p, p.replace(/0+$/, "").replace(/\.$/, "")];
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole-token search: a figure counts only when no digit, comma or point runs into it. */
const contains = (text: string, figure: string) => new RegExp(`(?<![0-9.,])${escape(figure)}(?![0-9]|[.,][0-9])`).test(text);

/** The PDF's raw text with its structure taken out (offsets, lengths, object numbers, coordinates and sizes). */
function rawContent(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString("latin1")
    .replace(/\nxref\n[\s\S]*?trailer/, "\ntrailer")
    .replace(/startxref\n\d+/g, "startxref")
    .replace(/\/(Length|Size|Count) \d+/g, "/$1")
    .replace(/\d+ 0 (obj|R)/g, "$1")
    .replace(/\[0 0 \d+ \d+\]/g, "[]")
    .replace(/BT \/F\d \d+ Tf [\d.]+ [\d.]+ Td/g, "BT")
    .replace(UUIDS, "<uuid>");
}

type Money = { known: true; value: string } | { known: false; reason: string };
const known = (m: Money | null | undefined): string[] => (m && m.known ? [m.value] : []);

/** Every internal figure in a version's view with costs, except the version's own printed price. */
function internalFigures(view: any): string[] {
  const own = new Set<string>([...known(view.total), ...known(view.base)]);
  const money: string[] = [];
  const i = view.internal;
  money.push(...known(i.labor), ...known(i.materials), ...known(i.directCost), ...known(i.costDerivedTotal), ...known(i.excise));
  for (const o of i.laborOverrides) money.push(o.amount);
  for (const a of i.steepAddOns) money.push(a.perSquare);
  const d = view.draft;
  money.push(...known(d.labor.total), d.labor.knownTotal, ...known(d.materials.total), d.materials.knownTotal, ...known(d.directCost.value));
  for (const l of d.takeoff.lines) {
    if (l.price?.unitPrice) money.push(l.price.unitPrice);
    money.push(...known(l.extended));
  }
  for (const s of d.sections) {
    money.push(...known(s.labor));
    if (s.customer) for (const b of ["cash", "insurance"]) money.push(...known(s.customer[b].base), ...known(s.customer[b].total));
  }
  for (const b of ["cash", "insurance"]) money.push(...known(d.directRate[b].total), d.directRate[b].baseKnownPart);
  money.push(...known(d.costDerived.total));
  const percents = [...known(i.overheadPct), ...known(i.marginPct), ...known(i.impliedMargin), ...known(i.impliedMarginNetOfExcise)];
  const figures = [
    ...money.filter((m) => !own.has(m) && BigInt(m.replace(".", "").replace("-", "")) > 0n).flatMap(moneyForms),
    ...percents.flatMap(percentForms),
    ...SETTING_FIGURES,
    ...DRAFT_FIGURES,
  ];
  return [...new Set(figures)];
}

describe.skipIf(!hasDatabase)("C.2: the customer PDF holds no internal figure and no draft or inferred value", () => {
  let w: World;
  let built: BuiltRoof;
  const versions: Record<string, string> = {};
  beforeAll(async () => {
    w = await createWorld({ engineSettings: settings });
    await addPrices(w, w.ownerA, ODD_PRICES);
    built = await buildRoof(w, w.ownerA, "2 Customer Copy Ave", {
      structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "1200", rake: "960", hip: "0", ridge: "480", valley: "0" }, counts: { roof_vent: "4", pipe_boot: "2" } }],
      sections: [
        { id: "A", structureId: "h", name: "A main", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "1500" },
        { id: "S", structureId: "h", name: "S steep", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "8.00", roofSqFt: "1000" },
      ],
    });
    // Draft and inferred values beside the measured ones (the T16 seam): shown on screens, never priced or printed.
    for (const [section, kind, value, label] of [
      ["A", "roof_area", "4321", "draft"],
      ["S", "plan_area", "1777", "inferred"],
      ["S", "pitch", "9.25", "inferred"],
    ] as const) {
      await w.pool.query(
        "insert into section_draft_value (company_id, section_id, kind, value, label, source, produced_at) values ($1, $2, $3, $4, $5, 'synthetic model', now())",
        [w.companyA, built.sections[section], kind, value, label],
      );
    }
    const cash = await prepared(w, w.ownerA, built.projectId, {
      pricing: { mode: "direct-rate", basis: "cash" },
      extras: [{ description: "Chimney flashing", amount: "350.00" }],
      workNotIncluded: ["Gutters and downspouts"],
    });
    versions.cash = cash.version.id;
    const o2 = await newOption(w, w.ownerA, built.projectId, "Cost");
    versions.costDerived = (
      await prepared(w, w.ownerA, built.projectId, {
        pricing: { mode: "cost-derived" },
        optionId: o2,
        expectedHeadVersionId: null,
        laborOverrides: [{ sectionId: built.sections.S, amount: "1234.57", reason: "Synthetic: steep labor by hand" }],
        steepAddOns: [{ sectionId: built.sections.A, perSquare: "17.19", reason: "Synthetic: slow access" }],
      })
    ).version.id;
    const o3 = await newOption(w, w.ownerA, built.projectId, "Typed");
    versions.typed = (await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "11111.11" }, optionId: o3, expectedHeadVersionId: null })).version.id;
    for (const id of Object.values(versions)) await approved(w, w.ownerA, id);
  });
  afterAll(async () => w?.close());

  for (const mode of ["cash", "costDerived", "typed"] as const) {
    it(`prints no internal figure, no draft or inferred value, and exactly documentLines (${mode})`, async () => {
      const id = versions[mode]!;
      const detail = await w.request(w.ownerA, "GET", `/api/quote-versions/${id}`);
      expect(detail.status).toBe(200);
      const view = detail.body.view;
      expect(view.showsCosts).toBe(true);
      const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${id}/document.pdf`);
      expect(pdf.status).toBe(200);
      expect(sha256Hex(pdf.bytes)).toBe(detail.body.version.documentSha256);
      const { rows } = await w.pool.query<{ document_json: string }>("select document_json from estimate_document where version_id = $1", [id]);
      const documentJson = rows[0]!.document_json;
      const doc = documentFromCanonical(documentJson);
      const lines = documentLines(doc).map((l) => l.text);

      // The printed text is exactly documentLines, in order, and so is the preview.
      expect(flat(pdfText(pdf.bytes))).toBe(flat(lines));
      expect(flat(detail.body.customerPreview.lines.map((l: { text: string }) => l.text))).toBe(flat(lines));
      expect(detail.body.customerPreview.fromStoredDocument).toBe(true);
      const printed = flat(lines).replace(UUIDS, "<uuid>");
      expect(printed).toContain("Total: $");

      // First: no forbidden figure is also a legitimately printed value.
      const forbidden = internalFigures(view);
      expect(forbidden.length).toBeGreaterThan(30);
      const printedTokens = new Set([...printed.matchAll(/\d[\d,]*(?:\.\d+)?/g)].flatMap((m) => [m[0], m[0].replace(/,/g, ""), m[0].includes(".") ? String(BigInt(m[0].replace(/[,.]/g, ""))) : m[0]]));
      expect(forbidden.filter((f) => printedTokens.has(f)), "a forbidden figure is printed legitimately: the test needs other values").toEqual([]);

      const places = {
        pdfText: flat(pdfText(pdf.bytes)).replace(UUIDS, "<uuid>"),
        rawBytes: rawContent(pdf.bytes),
        preview: flat(detail.body.customerPreview.lines.map((l: { text: string }) => l.text)).replace(UUIDS, "<uuid>"),
        documentJson: documentJson.replace(UUIDS, "<uuid>"),
      };
      for (const [place, text] of Object.entries(places)) {
        const leaks = forbidden.filter((f) => contains(text, f));
        expect(leaks, `${mode}: ${place}`).toEqual([]);
        expect(text, place).not.toMatch(/\b(labor|labour|overhead|margin|floor|supplier|direct cost|markup)\b/i);
        expect(text, place).not.toMatch(/\b(LAB|PRC|QTY|MAT|MNY|CLK)-\d/);
        expect(text, place).not.toMatch(/\b(cash|insurance|direct-rate|cost-derived|final-entered|inferred|draft)\b/i);
        expect(text, place).not.toContain(settings.productLine);
      }
      expect(VERSION_COST_KEYS.filter((k) => keysOf(JSON.parse(documentJson)).has(k))).toEqual([]);
      expect(VERSION_COST_KEYS.filter((k) => keysOf(doc).has(k))).toEqual([]);
    });
  }

  it("prints the customer facts: sections with squares and pitch, extras with the roof price, work not included and pending terms", async () => {
    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${versions.cash}/document.pdf`);
    const text = pdfText(pdf.bytes);
    expect(text).toEqual(
      expect.arrayContaining([
        "Company A Roofing",
        "Roof replacement quote",
        "House, A main: asphalt shingles, 15.00 squares, pitch 6.00/12",
        "House, S steep: asphalt shingles, 10.00 squares, pitch 8.00/12",
        "Chimney flashing: $350.00",
        "Gutters and downspouts",
        "Material price changes: pending counsel review",
      ]),
    );
    expect(text.some((t) => /^Roof replacement: \$[\d,]+\.\d\d$/.test(t))).toBe(true);
    expect(text.some((t) => /^Total: \$[\d,]+\.\d\d$/.test(t))).toBe(true);
    expect(text.some((t) => /^Price valid until: [A-Z][a-z]+ \d{1,2}, \d{4}$/.test(t))).toBe(true);
    expect(text.join("\n")).not.toMatch(/\$0\.00|not set/);
    const typed = pdfText((await w.fetchBytes(w.ownerA, `/api/quote-versions/${versions.typed}/document.pdf`)).bytes);
    expect(typed).toContain("Total: $11,111.11");
  });

  it("keeps the PDF from Crew (403) and company B (404), and from everyone until Owner/Admin approves (404)", async () => {
    const id = versions.cash!;
    expect((await w.fetchBytes(w.crewA, `/api/quote-versions/${id}/document.pdf`)).status).toBe(403);
    expect((await w.fetchBytes(w.ownerB, `/api/quote-versions/${id}/document.pdf`)).status).toBe(404);
    expect((await w.fetchBytes(null, `/api/quote-versions/${id}/document.pdf`)).status).toBe(401);
    expect((await w.fetchBytes(w.estimatorA, `/api/quote-versions/${id}/document.pdf`)).status).toBe(200);
    const o4 = await newOption(w, w.ownerA, built.projectId, "Unapproved");
    const draft = await prepared(w, w.estimatorA, built.projectId, { pricing: { mode: "direct-rate", basis: "cash" }, optionId: o4, expectedHeadVersionId: null });
    const notYet = await w.fetchBytes(w.estimatorA, `/api/quote-versions/${draft.version.id}/document.pdf`);
    expect(notYet.status).toBe(404);
    expect(JSON.parse(notYet.bytes.toString("utf8")).error).toBe("no_document");
    // The Estimator's preview of a draft: no internal figure either, and no cost key.
    const preview = await w.request(w.estimatorA, "GET", `/api/quote-versions/${draft.version.id}`);
    expect(preview.body.customerPreview.fromStoredDocument).toBe(false);
    expect(VERSION_COST_KEYS.filter((k) => keysOf(preview.body).has(k))).toEqual([]);
    expect(preview.body.pins).not.toHaveProperty("priceEventIds");
    const voided = await w.request(w.ownerA, "POST", `/api/quote-versions/${versions.typed}/void`, { revision: 2, reason: "Synthetic: replaced" });
    expect(voided.status).toBe(200);
    expect((await w.fetchBytes(w.ownerA, `/api/quote-versions/${versions.typed}/document.pdf`)).status).toBe(404);
  });
});
