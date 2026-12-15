import { readFileSync } from "node:fs";

import { LEAD_SOURCES } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { headSourceWord } from "../../app/pages/project/overview/data";
import { wordOf } from "../../app/shell/ProjectFrame";

// Sample 4 walk (2026-12-15): the frame's sub line on Measure, Quote, Agreement and the other job tabs read
// "Source: Neighbor of rooftec job" (the key in title case) while the Lead page read "Neighbor of a Rooftec job".
// The frame and the Lead page now share one rule.
const label = (h: { lead_source: string; leadSourceLabel?: string; lead_source_other?: string | null }) => headSourceWord(h, wordOf);

describe("the lead source reads the same on every job tab", () => {
  it("words every built-in by its list label, never the key's title case", () => {
    const keys = Object.keys(LEAD_SOURCES);
    expect(keys.length).toBe(13);
    for (const [key, words] of Object.entries(LEAD_SOURCES)) {
      expect(label({ lead_source: key })).toBe(words);
      expect(label({ lead_source: key, leadSourceLabel: words })).toBe(words);
    }
    expect(label({ lead_source: "neighbor_of_rooftec_job" })).toBe("Neighbor of a Rooftec job");
  });

  it("reads a renamed built-in by its new label", () => {
    expect(label({ lead_source: "referral", leadSourceLabel: "Friend sent them" })).toBe("Friend sent them");
  });

  it("reads a source the Owner added by its label", () => {
    expect(label({ lead_source: "src_home_show", leadSourceLabel: "Home show" })).toBe("Home show");
  });

  it("reads Other by the name typed with it, else its list label", () => {
    expect(label({ lead_source: "other", lead_source_other: "Church bulletin" })).toBe("Church bulletin");
    expect(label({ lead_source: "other", lead_source_other: null })).toBe(LEAD_SOURCES.other);
  });

  it("is empty with no source, and words an unknown key the old way", () => {
    expect(label({ lead_source: "" })).toBe("");
    expect(label({ lead_source: "door_hanger" })).toBe(wordOf("door_hanger"));
  });

  it("is the one rule the Lead page uses", () => {
    const src = readFileSync(new URL("../../app/pages/project/lead/bag.ts", import.meta.url), "utf8");
    expect(src).toContain("const sourceLabel = (h: LeadHead): string => headSourceWord(h, wordOf);");
  });
});
