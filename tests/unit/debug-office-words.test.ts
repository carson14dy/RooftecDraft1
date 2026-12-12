import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { foundIn } from "../support/jsx-words";

// Debug lane 2026-12-12: the office job screens (Pipeline, Lead, Measure, Overview) read in Español. Two causes: the
// Pipeline page body had no word root, and the generated pages' fixed texts had no rows.

const ROOT = join(__dirname, "..", "..");
const W = makeWords({ en, es }, rules);
const PAGES = ["Pipeline", "Project-Lead", "Project-Measure", "Survey2-Project"].map((n) => `app/ui/generated/_pages/${n}.tsx`);

/** Texts that read the same in both languages: proper nouns, units, symbols, codes and sample values that no screen draws. */
const SAME = new Set<string>([
  "Rooftec", "Total", "Chimney", "Gutter",
  // Sample text of the design that no real job draws: the photo strip, the notes and a sample sentence with a value in it.
  "Text 9:36 am · email 9:40 am, the same question", "Photo 1, the latest: west rake, wind lift, uploaded", "West rake", "Main house",
  "is the latest photo: west rake, wind lift (Carson, inspection, Oct 24). 11 uploaded · 1 still on Carson’s phone, saved there until it has signal.",
  "One layer, architectural, wind lift on the west rake (photo 1).", "Gutters stay; customer wants the same color family.", "Garage is re-roofed with the house, same shingle.",
  "about 6/12", "Street tree", "tree near the front edge", "look at the visit",
  // The page draws the first part (the row holds the chip beside it), and its row exists without the chip.
  "Balance unknown: no payment schedule on this job yet. {1} {2}",
  // Left in English on purpose: the row would be a loose pattern that could turn a typed text ("Open house"), as in words-screens.test.ts LOOSE.
  "Open {1}",
]);
/** A text with no letters of its own after the markers and units is a value. */
const isValue = (t: string) => !/[A-Za-z]{3}/.test(t.replace(/\{\d\}/g, "").replace(/\b(sq|ft|lf|in|ft²|psf|mph)\b/g, ""));

describe("the Pipeline page body sits in a word root", () => {
  it("wraps the page and the portal of sheets in [data-sh-words]", () => {
    const src = readFileSync(join(ROOT, "app/pages/pipeline/Pipeline.tsx"), "utf8");
    expect(src.match(/data-sh-words/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(src).toMatch(/<div data-sh-words[^>]*>\s*\{Page\(v\)\}/);
    expect(src).toMatch(/createPortal\(<div data-sh-words/);
  });
});

describe("the generated office job pages have a Spanish twin for every fixed English text", () => {
  for (const file of PAGES) {
    it(file, () => {
      const missing = [...new Set(foundIn(join(ROOT, file)).map((f) => f.text))]
        .filter((t) => !SAME.has(t) && !isValue(t) && W.translate(t, "es") === t);
      expect(missing).toEqual([]);
    });
  }
});
