// The three zoom levels on the live map (2026-11-28; docs/plan/map-toolbar-spec.md B5, T3, T7, T8, K8).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { BANDS, bandEntryZoom, bandOf, clusterWords, liveMapLabel, NO_BUILDING_HERE, PICK_A_BUILDING_FIRST, statusLine, ZOOM_LIMITS, zoomButtons } from "../../app/map/zoom-bands";

const pinned = readFileSync(path.resolve(__dirname, "../../design/canvas/v1/Maps.dc.html"), "utf8");

describe("zoom bands", () => {
  it("puts Town below z14, District from z14 to below z17 and Roof from z17", () => {
    expect([10, 12, 13.99].map(bandOf)).toEqual([0, 0, 0]);
    expect([14, 15.5, 16.999].map(bandOf)).toEqual([1, 1, 1]);
    expect([17, 18, 19].map(bandOf)).toEqual([2, 2, 2]);
    expect(BANDS.map((b) => b.name)).toEqual(["Town", "District", "Roof"]);
  });

  it("enters each band at 12, 14 and 17", () => {
    expect([0, 1, 2].map((b) => bandEntryZoom(b as 0 | 1 | 2))).toEqual([12, 14, 17]);
    for (const b of [0, 1, 2] as const) expect(bandOf(bandEntryZoom(b))).toBe(b);
  });

  it("disables + at z19 and − at z10", () => {
    expect(ZOOM_LIMITS).toEqual({ min: 10, max: 19 });
    expect(zoomButtons(19)).toEqual({ maxed: true, minned: false });
    expect(zoomButtons(18.9999999)).toEqual({ maxed: true, minned: false });
    expect(zoomButtons(18.5)).toEqual({ maxed: false, minned: false });
    expect(zoomButtons(10)).toEqual({ maxed: false, minned: true });
  });
});

describe("status line (T8)", () => {
  it("prints the pinned sentences, with the count as the pinned code prints it", () => {
    expect(statusLine(0, 512)).toBe("Town view. Zoom in to see buildings one by one.");
    expect(statusLine(1, 1234)).toBe("District view: 1234 buildings drawn as dots. Tap a dot to open it.");
    expect(statusLine(2, 18)).toBe("Roof view: footprints, 18 in view. The open building is ringed.");
    expect(statusLine(1, 0)).toBe("District view: 0 buildings drawn as dots. Tap a dot to open it.");
  });

  it("uses the pinned design's words exactly (Maps.dc.html kitMapVals)", () => {
    expect(pinned).toContain("'Town view. Zoom in to see buildings one by one.'");
    expect(pinned).toContain("'District view: ' + nDots + ' buildings drawn as dots. Tap a dot to open it.'");
    expect(pinned).toContain("'Roof view: footprints, ' + nDots + ' in view. The open building is ringed.'");
    expect(pinned).toContain(NO_BUILDING_HERE);
    expect(pinned).toContain(PICK_A_BUILDING_FIRST);
  });
});

describe("count bubbles on the live map (O3)", () => {
  it("speaks a bubble's count in the pinned index-bubble words, without the area a live cluster lacks", () => {
    expect(clusterWords(12480)).toBe("12,480 residential buildings in the index. Zoom in");
    expect(clusterWords(2)).toBe("2 residential buildings in the index. Zoom in");
    const shell = readFileSync(path.join(path.resolve(__dirname, "../.."), "app/ui/legacy/_shell.logic.ts"), "utf8");
    expect(shell).toContain("r[0] + ': ' + fmt(r[1]) + ' residential buildings in the index. Zoom in'");
  });
});

describe("the map box's label, live form (K8)", () => {
  it("drops 'drawn' and names the arrow keys only while the dots are on", () => {
    expect(liveMapLabel(true)).toBe("Map of Sioux Falls. Drag to move it. Arrow keys step through the buildings in view and Enter opens one; Shift and an arrow key move the map; plus and minus zoom.");
    expect(liveMapLabel(false)).toBe("Map of Sioux Falls. Drag to move it. Shift and an arrow key move the map; plus and minus zoom.");
    expect(pinned).toContain("Arrow keys step through the buildings in view and Enter opens one; ");
    expect(pinned).toContain("Shift and an arrow key move the map; plus and minus zoom.");
  });
});
