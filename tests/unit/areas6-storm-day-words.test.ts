import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import { areaDayWords, STORM_DAY_SIOUX_FALLS, STORM_DAY_UTC, stormDaySentences, stormDayWords, swapText, zoneStart } from "../../app/pages/maps/day-words";
import type { Bag } from "../../app/ui/runtime";
import { PageAfter } from "../../app/ui/generated/_pages/Maps";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// Areas 6 (Carson, 2026-12-15: recommended answer approved): the "Storm day" popup names the area's own zone. Sioux Falls (and no area) keeps the
// board's own sentence, untouched, so the drawn page and its pixel references stay as they were. Missoula reads Mountain time. Synthetic areas only.
const W = makeWords({ en, es }, rules);
const MISSOULA = { timeZone: "America/Denver", dataRegionKey: "us-mt-missoula" };
const SIOUX_FALLS = { timeZone: "America/Chicago", dataRegionKey: "us-sd-sioux-falls" };
const MOUNTAIN = "A storm day runs from about 5 am to 5 am Mountain time and is named for the day it starts.";
const html = (n: ReactNode) => renderToStaticMarkup(createElement(Fragment, null, n));
const open = { shp: { PGDAYDEF: true } } as unknown as Bag;

describe("the storm-day sentence for the area in use", () => {
  it("is the board's own sentence with no area and for the Sioux Falls region", () => {
    expect(stormDayWords(null)).toBe(STORM_DAY_SIOUX_FALLS);
    expect(stormDayWords(undefined)).toBe(STORM_DAY_SIOUX_FALLS);
    expect(stormDayWords(SIOUX_FALLS)).toBe(STORM_DAY_SIOUX_FALLS);
  });

  it("names Mountain time for Missoula, at the hour 12:00 UTC is in standard time (5 am MST)", () => {
    expect(zoneStart("America/Denver")).toEqual({ hour: 5, name: "Mountain" });
    expect(stormDayWords(MISSOULA)).toBe(MOUNTAIN);
    expect(stormDayWords({ timeZone: "America/Phoenix", dataRegionKey: "us-az-x" })).toBe(MOUNTAIN);
  });

  it("names Central time for a Central area that is not Sioux Falls, and the other US zones by their own names", () => {
    expect(stormDayWords({ timeZone: "America/Chicago", dataRegionKey: "us-ne-omaha" })).toBe("A storm day runs from about 6 am to 6 am Central time and is named for the day it starts.");
    expect(stormDayWords({ timeZone: "America/New_York", dataRegionKey: "r" })).toContain("about 7 am to 7 am Eastern time");
    expect(stormDayWords({ timeZone: "America/Los_Angeles", dataRegionKey: "r" })).toContain("about 4 am to 4 am Pacific time");
  });

  it("reads the UTC sentence when the zone is missing, not a zone, or has no row (never Sioux Falls time for another area)", () => {
    expect(stormDayWords({ dataRegionKey: "us-mt-missoula" })).toBe(STORM_DAY_UTC);
    expect(stormDayWords({ timeZone: "Not/A_Zone", dataRegionKey: "r" })).toBe(STORM_DAY_UTC);
    expect(stormDayWords({ timeZone: "America/Puerto_Rico", dataRegionKey: "r" })).toBe(STORM_DAY_UTC);
    expect(stormDayWords({ timeZone: "Europe/Berlin", dataRegionKey: "r" })).toBe(STORM_DAY_UTC);
  });
});

describe("Spanish parity", () => {
  it("every sentence the page can show has an English row and a Spanish word", () => {
    const rows = new Set(Object.values(en));
    for (const s of [STORM_DAY_SIOUX_FALLS, ...stormDaySentences()]) {
      expect(rows.has(s), s).toBe(true);
      const t = W.translate(s, "es");
      expect(t, s).not.toBe(s);
      expect(t, s).toMatch(/^Un día de tormenta va de las /);
    }
  });

  it("Missoula reads hora de las montañas and Sioux Falls keeps hora de Sioux Falls", () => {
    expect(W.translate(stormDayWords(MISSOULA), "es")).toBe("Un día de tormenta va de las 5 am a las 5 am, hora de las montañas, y lleva el nombre del día en que empieza.");
    expect(W.translate(stormDayWords(SIOUX_FALLS), "es")).toBe("Un día de tormenta va de las 6 am a las 6 am, hora de Sioux Falls, y lleva el nombre del día en que empieza.");
  });
});

describe("the board's popup", () => {
  it("is returned untouched (the same tree) with no area and for Sioux Falls", () => {
    const tree = PageAfter(open);
    expect(areaDayWords(tree, null)).toBe(tree);
    expect(areaDayWords(tree, SIOUX_FALLS)).toBe(tree);
    expect(html(tree)).toContain(STORM_DAY_SIOUX_FALLS);
  });

  it("reads Mountain time for Missoula, and nothing else in the board changes", () => {
    const tree = PageAfter(open);
    const before = html(tree);
    const after = html(areaDayWords(tree, MISSOULA));
    expect(after).toContain(MOUNTAIN);
    expect(after).not.toContain("Sioux Falls time");
    expect(after).toBe(before.replace(STORM_DAY_SIOUX_FALLS, MOUNTAIN));
  });

  it("swaps only an exact text child", () => {
    const tree = createElement("div", null, createElement("p", null, STORM_DAY_SIOUX_FALLS), createElement("p", null, `${STORM_DAY_SIOUX_FALLS} `), createElement("span", null, "a"));
    expect(html(swapText(tree, STORM_DAY_SIOUX_FALLS, "x"))).toBe(`<div><p>x</p><p>${STORM_DAY_SIOUX_FALLS} </p><span>a</span></div>`);
    expect(swapText(tree, "absent", "x")).toBe(tree);
  });
});
