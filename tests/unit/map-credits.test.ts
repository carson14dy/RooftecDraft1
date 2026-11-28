// The map's credit lines (2026-11-28; docs/plan/map-toolbar-spec.md §8.1, §8.2 D3 to D8b, R4, §11.7): word for word
// in the map area and on the credits page, always visible, with no MapLibre link, and plain text in the draft. The
// shared module holds no outside address; the live links live in credits-live.ts, which only the AWS app imports.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { AERIAL_SOURCE } from "../../app/map/aerial";
import { attributionHtml, attributionLines, creditLines, CREDITS, creditsPage, creditText, DRAFT_CREDITS, FULL_CREDITS, STORM_CREDITS_PAGE_LINE } from "../../app/map/credits";
import { LIVE_CREDITS, STREET_CREDIT_LIVE } from "../../app/map/credits-live";

const ROOT = path.resolve(__dirname, "../..");
const forms = { live: LIVE_CREDITS, draft: DRAFT_CREDITS };

describe("credit lines", () => {
  it("has one line per source, in the spec's rows", () => {
    expect(CREDITS.map((c) => `${c.source}:${c.row}`)).toEqual(["street:D3", "aerial:D4", "buildings:D5", "reports:D6", "radar:D7", "outlook:D8b", "warnings:D8"]);
    for (const table of Object.values(forms)) expect(Object.keys(table).sort()).toEqual(CREDITS.map((c) => c.source).sort());
  });

  it("names no MapLibre anywhere, in either form", () => {
    for (const table of Object.values(forms)) {
      for (const c of CREDITS) expect(creditText(table[c.source])).not.toMatch(/maplibre/i);
      expect(attributionHtml(creditLines(table), "./map-credits.html")).not.toMatch(/maplibre/i);
      for (const row of creditsPage(table)) expect(row.text).not.toMatch(/maplibre/i);
    }
  });

  it("holds no link and no outside address in the draft form", () => {
    for (const c of CREDITS) {
      expect(c.draft).not.toMatch(/http/i);
      expect(DRAFT_CREDITS[c.source]).not.toMatch(/<a\b|:\/\//);
    }
    const html = attributionHtml(creditLines(DRAFT_CREDITS), "./map-credits.html");
    expect(html).not.toMatch(/http/i);
    expect(html.match(/<a\b/g)).toHaveLength(1);
    for (const row of creditsPage(DRAFT_CREDITS)) expect(row.text).not.toMatch(/http/i);
  });

  it("keeps every outside address out of the shared module, which the draft bundles (§11.7)", () => {
    expect(readFileSync(path.join(ROOT, "app/map/credits.ts"), "utf8")).not.toMatch(/https?:\/\//);
    expect(STREET_CREDIT_LIVE).toMatch(/https:\/\//);
  });

  it("gives the street line as the street map's TileJSON serves it, and the draft line in plain words", () => {
    expect(creditText(LIVE_CREDITS.street)).toBe("OpenFreeMap © OpenMapTiles Data from OpenStreetMap");
    const sources = JSON.parse(readFileSync(path.join(ROOT, "toolkit/sources.json"), "utf8"));
    const listed = JSON.stringify(sources);
    expect(listed).toContain("OpenFreeMap © OpenMapTiles Data from OpenStreetMap");
    expect(LIVE_CREDITS.street.match(/<a\b/g)).toHaveLength(3);
    expect(CREDITS.find((c) => c.source === "street")!.draft).toBe("OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)");
  });

  it("keeps the lines the app already shows (aerial.ts, layers.ts)", () => {
    expect(LIVE_CREDITS.aerial).toBe(AERIAL_SOURCE.attribution);
    const layers = readFileSync(path.join(ROOT, "app/map/layers.ts"), "utf8");
    expect(layers).toContain(`attribution: "${LIVE_CREDITS.buildings}"`);
    expect(layers).toContain(`attribution: "${LIVE_CREDITS.reports}"`);
  });

  it("gives every line but the street line the same words in both forms", () => {
    for (const c of CREDITS.filter((x) => x.source !== "street")) expect(LIVE_CREDITS[c.source]).toBe(DRAFT_CREDITS[c.source]);
  });

  const script = path.join(ROOT, "scripts/draft-pack.mjs");
  it.skipIf(!existsSync(script))("matches the pack script's draft lines word for word", () => {
    const source = readFileSync(script, "utf8");
    const block = /const CREDIT = \{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
    const line = (key: string) => new RegExp(`\\b${key}: "([^"]*)"`).exec(block)?.[1];
    expect(line("street")).toBe(CREDITS.find((c) => c.source === "street")!.draft);
    expect(line("buildings")).toBe(CREDITS.find((c) => c.source === "buildings")!.draft);
    expect(line("reports")).toBe(CREDITS.find((c) => c.source === "reports")!.draft);
    expect(line("outlook")).toBe(CREDITS.find((c) => c.source === "outlook")!.draft);
    expect(line("radar")).toBe(CREDITS.find((c) => c.source === "radar")!.draft);
    expect(block).toMatch(/aerial: AERIAL_SOURCE\.attribution/);
  });
});

describe("the attribution content (§8.1)", () => {
  it("joins the lines as MapLibre joins entries, and ends with a neutral Full credits link", () => {
    const html = attributionHtml(["Line one", "Line two"], "./map-credits.html");
    expect(html).toBe('Line one | Line two | <a href="./map-credits.html">Full credits</a>');
    expect(FULL_CREDITS).toBe("Full credits");
    expect(attributionHtml(["", "  "], "./map-credits.html")).toBe('<a href="./map-credits.html">Full credits</a>');
  });

  it("escapes the credits address and the draft text", () => {
    expect(attributionHtml([], './x"y.html')).toBe('<a href="./x&quot;y.html">Full credits</a>');
    const draft = attributionLines(DRAFT_CREDITS);
    expect(draft.map((l) => l.source)).toEqual(CREDITS.map((c) => c.source));
    expect(draft.every((l) => !/[<>]/.test(l.html))).toBe(true);
    expect(creditText(DRAFT_CREDITS.street)).toBe(CREDITS[0]!.draft);
  });

  it("lists only the sources asked for, in the credit order", () => {
    expect(creditLines(DRAFT_CREDITS, ["radar", "street"])).toEqual([CREDITS[0]!.draft, CREDITS[4]!.draft]);
  });

  it("puts every line and the combined storm line on the credits page", () => {
    const page = creditsPage(LIVE_CREDITS);
    expect(page.map((r) => r.text)).toContain("OpenFreeMap © OpenMapTiles Data from OpenStreetMap");
    expect(page.at(-1)).toEqual({ source: "storms", row: "D6", text: STORM_CREDITS_PAGE_LINE });
    expect(STORM_CREDITS_PAGE_LINE).toBe("Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA.");
  });
});
