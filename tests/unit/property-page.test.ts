import { join } from "node:path";

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import { type Actions, PropertyView } from "../../app/pages/property/PropertyPage";
import { addressOf, ageReason, entryBody, evidenceCounts, locationText, type Property, type Section, sectionBody, type SectionFields, sectionFacts, selectBody } from "../../app/pages/property/values";
import { walkWords } from "../../app/shell/words";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";
import { foundIn } from "../support/jsx-words";

// The property page on the new frame (owner-map part 1, 2026-12-14): its values, its form bodies and its words. Synthetic data only.
const W = makeWords({ en, es }, rules);
const ROOT = join(__dirname, "..", "..");

const section = (over: Partial<Section> = {}): Section => ({ id: "s1", name: "A · Main", pitch: "6.00", pitchLow: null, pitchHigh: null, pitchHighInclusive: null, pitchLabel: "measured", pitchSource: "gauge", stories: 2, layers: 0, system: "asphalt_shingle", excluded: false, exclusionReason: null, revision: 1, ...over });
const property = (over: Partial<Property> = {}): Property => ({
  id: "p1", address_line: "101 Example Ave", unit: null, city: "Example", lat: 43.5, lng: -96.7, location_source: "manual_pin", location_label: "entered", revision: 1,
  structures: [{ id: "st1", name: "House", kind: "house", revision: 1, sections: [section(), section({ id: "s2", name: "B · Garage side", pitch: null, pitchLow: "6.50", pitchHigh: "7.50", pitchHighInclusive: false, pitchLabel: "entered", pitchSource: "report", stories: null, layers: null, system: null, excluded: true, exclusionReason: "Porch membrane" })] }, { id: "st2", name: "Detached garage", kind: "detached_garage", revision: 1, sections: [] }],
  projects: [{ id: "j1", work_type: "replacement", status: "open", next_action: "Inspect", next_action_due: "2026-12-20", repeat_of: "j0" }, { id: "j2", work_type: "repair", status: "closed" }],
  history: [
    { id: "h1", year: "2009", work: "Reroof", detail: "Full tear-off", selected_source_id: "x2", selection_reason: "Receipt on file", revision: 3, sources: [{ id: "x1", kind: "Homeowner statement", givenBy: "Owner", claim: "2008", evidence: null }, { id: "x2", kind: "Rooftec inspection", givenBy: "Crew lead", claim: "2009", evidence: "photo 4" }] },
    { id: "h2", year: " ", work: "Patch", detail: null, selected_source_id: null, selection_reason: null, revision: 1, sources: [{ id: "x3", kind: "Permit", givenBy: "City", claim: null, evidence: null }] },
  ],
  ...over,
});
const act = new Proxy({}, { get: () => async () => true }) as unknown as Actions;

function view(p: Property, owner: boolean, error: string | null = null) {
  return createElement(StaticRouter, { location: `/properties/${p.id}` }, createElement(PropertyView, { p, owner, error, addOpen: true, setAddOpen: () => undefined, act }));
}
const doc = (p: Property, owner: boolean, error?: string | null) => new FDoc(`<div>${renderToString(view(p, owner, error))}</div>`);

describe("the property page's values", () => {
  it("names the address as typed, a pin-only property by its pin, and nothing by 'Unnamed property'", () => {
    expect(addressOf({ address_line: "101 Example Ave", unit: "B", lat: null, lng: null })).toBe("101 Example Ave, B");
    expect(addressOf({ address_line: null, unit: null, lat: 43.55123, lng: -96.70123 })).toBe("Pin at 43.55123, -96.70123");
    expect(addressOf({ address_line: null, unit: null, lat: null, lng: null })).toBe("Unnamed property");
    expect(locationText({ location_source: "census_geocoder" })).toBe("Census point (draft)");
    expect(locationText({ location_source: "none" })).toBe("No location yet");
  });

  it("never works a roof age out of entered years", () => {
    expect(ageReason(0)).toBe("No roof evidence on file");
    expect(ageReason(2)).toBe("Entries are contractor-entered and not confirmed");
    const text = doc(property(), true).texts().join(" | ");
    expect(text).toContain("Roof age | Unknown");
    expect(text).toContain("A missing permit never means no work.");
  });

  it("counts evidence and says 'Not needed' when no entry has several sources", () => {
    expect(evidenceCounts(property().history)).toMatchObject({ evidence: 3, several: 1, chosen: 1, selected: "1 of 1" });
    expect(evidenceCounts([]).selected).toBe("Not needed");
  });

  it("states a section's pitch as stored, and a condition nobody recorded as not recorded, never 0", () => {
    expect(sectionFacts(section()).map((f) => f.text)).toEqual(["6.00/12", "Pitch measured", "gauge", "2 stories", "0 layers", "Asphalt shingle"]);
    const bare = section({ pitch: null, pitchLabel: null, pitchSource: null, stories: null, layers: null, system: null });
    expect(sectionFacts(bare).map((f) => f.text)).toEqual(["Pitch unknown", "stories not recorded", "layers not recorded", "system not recorded"]);
    expect(sectionFacts(section({ pitch: null, pitchLow: "6.50", pitchHigh: "7.50", pitchHighInclusive: false })).slice(0, 2).map((f) => f.text)).toEqual(["6.50–7.50/12", "top excluded"]);
  });
});

describe("the property page's form bodies", () => {
  const fields: SectionFields = { name: " A · Main ", ranged: false, pitch: " 6.00 ", pitchLow: "", pitchHigh: "", pitchHighInclusive: true, pitchLabel: "measured", stories: "2", layers: "", system: "asphalt_shingle" };
  it("sends a section's pitch as typed text, leaves a blank pitch out, and sends an unrecorded condition as null", () => {
    expect(sectionBody("k1", fields)).toEqual({ key: "k1", name: "A · Main", pitch: "6.00", pitchLabel: "measured", pitchSource: "gauge", stories: 2, layers: null, system: "asphalt_shingle" });
    const blank = sectionBody("k1", { ...fields, pitch: " ", system: "" });
    expect(blank).toEqual({ key: "k1", name: "A · Main", stories: 2, layers: null, system: null });
    expect("pitch" in blank).toBe(false);
    expect(sectionBody("k1", { ...fields, ranged: true, pitchLow: "6.50", pitchHigh: "7.50", pitchHighInclusive: false, pitchLabel: "entered" })).toMatchObject({ pitchLow: "6.50", pitchHigh: "7.50", pitchHighInclusive: false, pitchLabel: "entered", pitchSource: "report" });
  });
  it("sends the entry, and the selection with its reason and the entry's revision", () => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ year: "2009", work: "Reroof", detail: "", kind: "Homeowner statement", givenBy: "Owner", claim: "", reason: " Receipt on file " })) f.set(k, v);
    expect(entryBody(f)).toEqual({ year: "2009", work: "Reroof", detail: undefined, source: { kind: "Homeowner statement", givenBy: "Owner", claim: undefined } });
    expect(selectBody("x2", 3, f)).toEqual({ sourceId: "x2", reason: "Receipt on file", revision: 3 });
  });
});

describe("the property page's words", () => {
  const states: Array<[string, Property, boolean, string | null]> = [
    ["owner, full", property(), true, null],
    ["owner, bare", property({ structures: [], projects: [], history: [] }), true, "That did not save."],
    ["not the owner", property(), false, null],
  ];
  for (const [name, p, owner, error] of states)
    it(`has a Spanish word for every fixed text (${name}) and leaves typed values as typed`, () => {
      const d = doc(p, owner, error);
      expect(walkWords(d as unknown as Document, W, "es")).toEqual([]);
      const read = d.texts();
      expect(read).toContain("101 Example Ave");
      if (p.history.length) expect(read).toEqual(expect.arrayContaining(["Reroof", "Homeowner statement", "Receipt on file"]));
      expect(read).not.toContain("Roof age");
    });

  it("draws no write control for anyone but the Owner, and every control for the Owner", () => {
    const quiet = doc(property(), false).texts().join(" | ");
    for (const w of ["Add entry", "Add structure", "Select this source", "+ Add an entry", "+ Add a section", "+ Add another source"]) expect(quiet).not.toContain(w);
    const loud = doc(property(), true).texts().join(" | ");
    for (const w of ["Add entry", "Add structure", "Select this source", "+ Add an entry", "+ Add a section", "+ Add another source", "Select source"]) expect(loud).toContain(w);
  });

  it("keeps every fixed word of the page's source in the word files", () => {
    const missing = foundIn(join(ROOT, "app/pages/property/PropertyPage.tsx")).filter((x) => !W.has(x.text.replace(/\{\d\}/g, "7"))).map((x) => `${x.line}: ${x.text}`);
    expect(missing).toEqual([]);
  });
});
