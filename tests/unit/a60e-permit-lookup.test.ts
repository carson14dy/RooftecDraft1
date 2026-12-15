import { readFileSync } from "node:fs";

import { cityAsOf, cityStatusToState, dataAsOf, hasPermitSource, inCityExtent, isCompletedWork, judgeCandidate, layerDay, roofAge, statusBehind } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { jobFallback, townOf } from "../../app/map/pack";
import { makeWords } from "../../app/lib/words";
import rules from "../../app/words/rules.json";
import { provenance } from "../../server/city-routes";
import { layerZoneOf, MONTANA_SOURCES, permitAuthorityOf, permitsSourceOf } from "../../server/public-sources";

// A60e: the permit lookup and the wording per area. Invented values only.

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

describe("A60e: the registry says who issues and in what zone", () => {
  it("Missoula's permits source names its authority, zone and ask fields; Sioux Falls and a region with none have none", () => {
    const s = MONTANA_SOURCES["us-mt-missoula"].permits;
    expect(s.authority).toBe("City of Missoula");
    expect(s.timeZone).toBe("America/Denver");
    expect(MONTANA_SOURCES["us-mt-missoula"].parcels.timeZone).toBe("America/Denver");
    expect(s.askFields).toEqual({ number: "RecordID", address: "Address" });
    expect(permitsSourceOf("us-mt-missoula")).toBe(s);
    expect(permitsSourceOf("us-sd-sioux-falls")).toBeNull();
    expect(permitsSourceOf("us-mt-bozeman")).toBeNull();
    expect(permitsSourceOf(null)).toBeNull();
    expect(permitAuthorityOf("us-mt-missoula")).toBe("City of Missoula");
    expect(permitAuthorityOf("us-sd-sioux-falls")).toBeNull();
    expect(layerZoneOf("us-sd-sioux-falls")).toBeUndefined();
    expect(layerZoneOf("us-mt-missoula")).toBe("America/Denver");
  });
});

describe("A60e: hasPermitSource", () => {
  it("keeps the Sioux Falls address rule and adds a region that has a permits source", () => {
    expect(hasPermitSource({ city: "Sioux Falls", state: "SD" })).toBe(true);
    expect(hasPermitSource({ city: "Brandon", state: "SD" })).toBe(false);
    expect(hasPermitSource({ city: "Missoula", state: "MT" })).toBe(false);
    expect(hasPermitSource({ city: "Missoula", state: "MT" }, true)).toBe(true);
    expect(hasPermitSource({ city: "Hamilton", state: "MT" }, false)).toBe(false);
  });
});

describe("A60e: Missoula's status words", () => {
  it("'Final' and every word the repo has not recorded map to no state, are not completed work, and cannot be used", () => {
    for (const w of ["Final", "Finalled", "Closed", "Complete", "Approved", ""]) {
      expect(cityStatusToState(w), w).toBeNull();
      expect(isCompletedWork(w), w).toBe(false);
    }
    expect(statusBehind("completed", "Final")).toBe(false);
    const verdict = judgeCandidate({ jobAddress: "123 Synthetic Ave", permitAddress: "123 SYNTHETIC AVE", permitPoint: { lat: 46.87, lon: -113.99 }, parcel: "same", status: "Final", extent: { west: -114.75, south: 45.95, east: -113.65, north: 48.45 } });
    expect(verdict.usable).toBe(false);
    expect(verdict.refusal).toContain("is not one of the six permit states");
    // the words the repo does record still map, in Missoula as in Sioux Falls
    expect(cityStatusToState("Issued")).toBe("pulled");
  });

  it("a Missoula point is outside the Sioux Falls box but inside its own region's box; Sioux Falls checks are unchanged", () => {
    const missoula = { lat: 46.87, lon: -113.99 };
    const box = { west: -114.75, south: 45.95, east: -113.65, north: 48.45 };
    expect(inCityExtent(missoula)).toBe(false);
    expect(inCityExtent(missoula, box)).toBe(true);
    expect(inCityExtent({ lat: 43.55, lon: -96.7 })).toBe(true);
    const base = { jobAddress: "123 Synthetic Ave", permitAddress: "123 Synthetic Ave", permitPoint: missoula, parcel: "same" as const, status: "Issued" };
    expect(judgeCandidate(base).refusal).toBe("Point is outside the City's extent");
    expect(judgeCandidate({ ...base, extent: box }).usable).toBe(true);
  });
});

describe("A60e: layerDay by zone", () => {
  const evening = Date.UTC(2026, 10, 3, 3, 30); // 2026-11-03 03:30 UTC: Nov 2 in Denver (UTC-7) and Chicago (UTC-6)
  const lateInDenver = Date.UTC(2026, 10, 3, 6, 30); // Nov 2 23:30 in Denver, Nov 3 00:30 UTC-6
  it("with no zone, the signed fixed UTC-6 rule is exactly what it was", () => {
    expect(layerDay(evening)).toEqual({ day: "2026-11-02", dateOnly: false });
    expect(layerDay(lateInDenver)).toEqual({ day: "2026-11-03", dateOnly: false });
    expect(layerDay(Date.UTC(2026, 10, 3))).toEqual({ day: "2026-11-03", dateOnly: true });
    expect(layerDay(null)).toBeNull();
  });
  it("a zone shows the day on that zone's clock, and a date-only value stays that date", () => {
    expect(layerDay(lateInDenver, "America/Denver")).toEqual({ day: "2026-11-02", dateOnly: false });
    expect(layerDay(Date.UTC(2026, 6, 1, 5, 30), "America/Denver")).toEqual({ day: "2026-06-30", dateOnly: false }); // daylight time: UTC-6
    expect(layerDay(Date.UTC(2026, 6, 1, 6, 30), "America/Denver")).toEqual({ day: "2026-07-01", dateOnly: false });
    expect(layerDay(Date.UTC(2026, 10, 3), "America/Denver")).toEqual({ day: "2026-11-03", dateOnly: true });
    expect(layerDay(null, "America/Denver")).toBeNull();
  });
  it("roof age reads the row's zone when it has one and the fixed rule when it does not", () => {
    const row = { permitNumber: "SYN-1", status: "Finaled", tag: "Roof" as const, marked: false, newHome: false, finalizedMs: Date.UTC(2020, 0, 1, 3, 0), issuedMs: null };
    const year = (r: typeof row & { timeZone?: string }) => { const a = roofAge([r], 2026); return a.known ? a.value.value.roofYear : null; };
    expect(year(row)).toBe(2019); // 2020-01-01 03:00 UTC is Dec 31 at UTC-6
    expect(year({ ...row, timeZone: "America/Denver" })).toBe(2019);
  });
});

describe("A60e: the words beside a row", () => {
  it("a Sioux Falls row reads 'City data as of' with the City's credit; a Missoula row reads 'Data as of' with the source's credit", () => {
    expect(provenance("2026-12-01")).toMatchObject({ cityDataAsOfText: cityAsOf("2026-12-01"), credit: expect.stringContaining("City of Sioux Falls") });
    expect(cityAsOf("2026-12-01")).toBe("City data as of 2026-12-01");
    const mt = provenance("2026-12-01", MONTANA_SOURCES["us-mt-missoula"].permits.credit);
    expect(mt).toEqual({ cityDataAsOf: "2026-12-01", cityDataAsOfText: "Data as of 2026-12-01", credit: "City of Missoula" });
    expect(provenance(null, "City of Missoula").cityDataAsOfText).toBe(dataAsOf(null));
    expect(dataAsOf(null)).toBe("Data as of: unknown");
  });

  it("the Spanish screen turns those lines and the map area label into Spanish", () => {
    const W = makeWords({ en: JSON.parse(read("public/words/en.json")), es: JSON.parse(read("public/words/es.json")) }, rules);
    expect(W.translate("Data as of 2026-12-01", "es")).toBe("Datos al 2026-12-01");
    expect(W.translate("Data as of: unknown", "es")).toBe("Datos al: desconocido");
    expect(W.translate("Data as of 2026-12-01", "en")).toBe("Data as of 2026-12-01");
    expect(W.translate("Map area", "es")).toBe("Área del mapa");
  });

  it("the map's area switcher reads its label through the word walk, which translates aria-label", () => {
    expect(read("app/shell/words.ts")).toContain('"aria-label"');
    expect(read("app/components/MapView.tsx")).toContain('aria-label="Map area"');
  });
});

describe("A60e: the pack's town fallback takes its home", () => {
  it("defaults to Sioux Falls, SD exactly as before", () => {
    expect(townOf("67 Prairie Wind Rd, Brandon")).toBe("Brandon");
    expect(townOf("5 Main St, Sioux Falls, SD")).toBeNull();
    expect(townOf("5 Main St, Sioux Falls")).toBeNull();
    expect(townOf("5 Main St, Missoula, MT")).toBe("Missoula");
    expect(jobFallback({ addr: "3310 S Juniper Ln, Sioux Falls" })).toEqual({ kind: "half", half: "south" });
  });
  it("with Missoula, MT as home, a Missoula address is not a town and a Hamilton one is", () => {
    const home = { town: "Missoula", state: { code: "MT", name: "Montana" } };
    expect(townOf("5 Main St, Missoula, MT", home)).toBeNull();
    expect(townOf("5 Main St, Missoula MT", home)).toBeNull();
    expect(townOf("5 Main St, Missoula", home)).toBeNull();
    expect(townOf("5 Main St, Hamilton, MT", home)).toBe("Hamilton");
    expect(jobFallback({ addr: "3310 S Juniper Ln, Missoula, MT" }, home)).toEqual({ kind: "half", half: "south" });
    expect(jobFallback({ addr: "9 Ridge Rd, Hamilton, MT" }, home)).toEqual({ kind: "town", town: "Hamilton" });
  });
});
