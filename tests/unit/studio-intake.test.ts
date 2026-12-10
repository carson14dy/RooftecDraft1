import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CONFIRMABLE_KINDS,
  isConfirmable,
  normalizeSavedAt,
  normalizeSavedOn,
  parseStudioExport,
  studioSourceLabel,
  type ParsedStudioExport,
} from "../../packages/domain/src/studio-intake";
import { parsePitch, pitchTextToIn12 } from "../../packages/domain/src/studio-pitch";

const load = (f: string) => readFileSync(`fixtures/studio/${f}`, "utf8");
const base = () => JSON.parse(load("synthetic-v1.rooftec.json")) as Record<string, any>;
const ok = (x: unknown): ParsedStudioExport => {
  const r = parseStudioExport(x);
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.export;
};
const line = (e: ParsedStudioExport, k: string) => e.lines.find((l) => l.kind === k)!;

describe("parseStudioExport", () => {
  it("accepts the synthetic fixture with inches and whole sq ft", () => {
    const e = ok(load("synthetic-v1.rooftec.json"));
    expect(e.name).toBe("Synthetic test roof");
    expect(e.houseSource).toBe("glb");
    expect(e.tier).toBe("field-confirmed");
    expect(line(e, "roof_area")).toMatchObject({ value: 2413, unit: "sq_ft", label: "draft" });
    expect(line(e, "eave").value).toBe(1446);
    expect(line(e, "rake").value).toBe(1011);
    expect(line(e, "ridge").value).toBe(485);
    expect(line(e, "valley").value).toBe(225);
    expect(line(e, "waste_pct").value).toBe(12.5);
    expect(line(e, "pitch")).toMatchObject({ value: 6, unit: "in12" });
    expect(line(e, "pitch").note).toBe("Field gauge readings: 3 faces");
    expect(e.lines.filter(isConfirmable).map((l) => l.kind)).toEqual(["roof_area", "eave", "rake", "ridge", "valley"]);
    expect(CONFIRMABLE_KINDS).toHaveLength(6);
  });

  it("treats 0 as unknown and keeps studioZero", () => {
    const hip = line(ok(base()), "hip");
    expect(hip).toMatchObject({ value: null, studioZero: true, studioValue: 0 });
    expect(hip.note).toContain("writes 0");
    expect(isConfirmable(hip)).toBe(false);
  });

  it("treats negative, missing and non-number as unknown", () => {
    const b = base();
    b.measured.eaveFt = -3;
    b.measured.rakeFt = "12";
    delete b.measured.ridgeFt;
    const e = ok(b);
    expect(line(e, "eave")).toMatchObject({ value: null, studioZero: false });
    expect(line(e, "eave").note).toContain("unusable");
    expect(line(e, "rake").value).toBeNull();
    expect(line(e, "ridge")).toMatchObject({ value: null, studioZero: false });
  });

  it("makes every preset line illustrative and none confirmable", () => {
    const e = ok(load("synthetic-v1-preset.rooftec.json"));
    expect(e.houseSource).toBe("preset");
    expect(e.tier).toBe("desk");
    expect(e.lines.every((l) => l.label === "illustrative")).toBe(true);
    expect(e.lines.some(isConfirmable)).toBe(false);
    expect(line(e, "pitch").value).toBe(6);
  });

  it("treats an unknown house source as illustrative with a note", () => {
    const b = base();
    b.house = {};
    const e = ok(b);
    expect(e.houseSource).toBe("unknown");
    expect(line(e, "roof_area").label).toBe("illustrative");
    expect(line(e, "roof_area").note).toContain("does not say");
  });

  it("refuses bad files with clear errors", () => {
    expect((parseStudioExport("{nope") as any).errors[0]).toContain("not valid JSON");
    expect((parseStudioExport("[1]") as any).errors[0]).toContain("JSON object");
    const wrong = parseStudioExport({ ...base(), format: "other" }) as any;
    expect(wrong.errors[0]).toContain("not a Roof Layer Studio file");
    expect((parseStudioExport({ ...base(), version: 2 }) as any).errors[0]).toBe(
      "This file was saved by Roof Layer Studio format version 2; Rooftec reads version 1. Ask for a Rooftec update before importing it.",
    );
    expect(parseStudioExport({ ...base(), version: "1" }).ok).toBe(false);
    expect(parseStudioExport({ ...base(), version: 1.5 }).ok).toBe(false);
    const b = base();
    delete b.measured;
    expect((parseStudioExport(b) as any).errors[0]).toContain("measured");
  });

  it("keeps an unknown estimate amount null, never 0", () => {
    const e = ok(base());
    expect(e.estimate.savedOn).toBe("2026-12-01");
    expect(e.estimate.rows).toEqual([
      { store: "store-a", amountCents: 543210, status: "complete" },
      { store: "store-b", amountCents: null, status: "incomplete" },
    ]);
    const b = base();
    delete b.priceSnapshot;
    expect(ok(b).estimate).toEqual({ savedOn: null, rows: [] });
  });

  it("ignores extra keys and carries no location, selections or prices", () => {
    const b = base();
    b.job = { location: "1 Fake St", lat: 43.5, lon: -96.7, tz: "x" };
    b.selections = { shingle: "Product X" };
    b.somethingNew = 1;
    const json = JSON.stringify(ok(b));
    for (const s of ["location", "lat", "lon", "Fake St", "selections", "Product X", "product-1", "jobtools", "11.11"]) {
      expect(json).not.toContain(s);
    }
  });

  it("defaults the name and rejects an unparseable date", () => {
    const b = base();
    b.name = "   ";
    b.savedAt = "not a date";
    const e = ok(b);
    expect(e.name).toBe("Untitled roof");
    expect(e.savedAt).toBeNull();
    b.name = "x".repeat(300);
    expect(ok(b).name).toHaveLength(200);
  });
});

const detail = () => JSON.parse(load("synthetic-detail.json")) as Record<string, any>;

describe("pipeline detail.json", () => {
  it("is detected and read into draft lines", () => {
    const e = ok(load("synthetic-detail.json"));
    expect(e.format).toBe("property-model-pipeline-detail");
    expect(e.version).toBe(1);
    expect(e.name).toBe("Synthetic test roof");
    expect(e.tier).toBe("measured model");
    expect(e.houseSource).toBe("glb");
    // The pipeline writes local time without a zone: read as wall time, written with Z, so the date is the file's own.
    expect(e.savedAt).toBe("2026-12-10T09:15:00.000Z");
    expect(e.estimate).toEqual({ savedOn: null, rows: [] });
    expect(e.notes).toEqual(["synthetic LiDAR", "Synthetic example: made-up numbers, not a real roof."]);
    expect(line(e, "roof_area")).toMatchObject({ value: 2412, unit: "sq_ft", label: "draft", studioValue: 2412.2 });
    expect(line(e, "eave").value).toBe(Math.round(36.7 / 0.0254));
    expect(line(e, "step_flashing")).toMatchObject({ value: 126, unit: "in" });
    expect(line(e, "headwall")).toMatchObject({ value: null, studioZero: false });
    expect(line(e, "waste_pct").value).toBe(12);
    expect(line(e, "pitch")).toMatchObject({ value: 6, note: "3 roof planes" });
    expect(e.lines.every((l) => l.label === "draft")).toBe(true);
    expect(e.lines.filter(isConfirmable).map((l) => l.kind)).toEqual(["roof_area", "eave", "rake", "ridge", "valley"]);
    expect(CONFIRMABLE_KINDS).not.toContain("step_flashing");
  });

  it("maps sigma to uncertainty in the line unit", () => {
    const e = ok(detail());
    expect(line(e, "roof_area").uncertainty).toBe(Math.round(2.5 * 10.7639 * 100) / 100);
    expect(line(e, "eave").uncertainty).toBe(Math.round((0.4 / 0.0254) * 100) / 100);
    expect(line(e, "rake").uncertainty).toBeNull();
    expect(line(ok(base()), "eave").uncertainty).toBeNull();
  });

  it("treats 0 as unknown with studioZero", () => {
    const hip = line(ok(detail()), "hip");
    expect(hip).toMatchObject({ value: null, studioZero: true });
    expect(hip.note).toContain("The source writes 0");
  });

  it("falls back to areaM2 when areaFt2 is missing", () => {
    const d = detail();
    delete d.verified.areaFt2;
    expect(line(ok(d), "roof_area").value).toBe(Math.round(224.1 * 10.7639));
  });

  it("refuses another version", () => {
    for (const k of ["version", "formatVersion"]) {
      const d = detail();
      d[k] = 2;
      const r = parseStudioExport(d) as any;
      expect(r.ok).toBe(false);
      expect(r.errors[0]).toContain("format version 2; Rooftec reads version 1");
    }
    const d = detail();
    d.version = 1;
    expect(parseStudioExport(d).ok).toBe(true);
  });

  it("caps notes and carries no extra keys", () => {
    const d = detail();
    d.sources = Array.from({ length: 30 }, (_, i) => `  s${i} ` + "x".repeat(400));
    d.caveats = ["c", 5, null];
    const e = ok(d);
    expect(e.notes).toHaveLength(20);
    expect(e.notes[0]!.length).toBe(300);
    const json = JSON.stringify(ok(detail()));
    expect(json).not.toContain("SECRET");
    expect(json).not.toContain("cardRows");
  });

  it("refuses an object that is neither document", () => {
    const r = parseStudioExport({ modelFrame: "x" }) as any;
    expect(r.errors[0]).toContain("not a Roof Layer Studio file");
  });
});

describe("studioSourceLabel", () => {
  it("names version, tier and date", () => {
    expect(studioSourceLabel({ version: 1, tier: "desk", savedAt: "2026-12-10T15:30:00.000Z" })).toBe("Roof Layer Studio v1, desk, 2026-12-10");
    expect(studioSourceLabel({ version: 1, tier: "desk", savedAt: null })).toBe("Roof Layer Studio v1, desk, date unknown");
  });
});

describe("a positive value that rounds to nothing", () => {
  it("is unknown with studioZero, never a known 0 (project file)", () => {
    const b = base();
    b.measured.areaSqft = 0.4;
    b.measured.eaveFt = 0.03;
    b.measured.rakeFt = 0.04; // 0.48 in rounds to 0
    const e = ok(b);
    for (const k of ["roof_area", "eave", "rake"]) {
      expect(line(e, k), k).toMatchObject({ value: null, studioZero: true });
      expect(line(e, k).note, k).toContain("writes 0");
      expect(isConfirmable(line(e, k)), k).toBe(false);
    }
    expect(line(e, "roof_area").studioValue).toBe(0.4);
    b.measured.eaveFt = 0.05; // 0.6 in rounds to 1
    expect(line(ok(b), "eave")).toMatchObject({ value: 1, studioZero: false });
  });

  it("is unknown with studioZero on a detail line too", () => {
    const d = detail();
    d.verified.areaFt2 = 0.3;
    d.verified.eaveM = 0.001; // 0.04 in
    const e = ok(d);
    expect(line(e, "roof_area")).toMatchObject({ value: null, studioZero: true });
    expect(line(e, "eave")).toMatchObject({ value: null, studioZero: true });
    expect(line(e, "eave").note).toContain("The source writes 0");
  });
});

describe("out-of-range values", () => {
  it("makes a measurement above its cap unknown with a note, and keeps the cap itself", () => {
    const b = base();
    b.measured.areaSqft = 1_000_001;
    b.measured.eaveFt = 1e300;
    b.measured.rakeFt = 1_000_000 / 12; // exactly the cap in inches
    b.waste = { pct: 101 };
    const e = ok(b);
    for (const k of ["roof_area", "eave"]) {
      expect(line(e, k), k).toMatchObject({ value: null, studioZero: false, studioValue: null });
      expect(line(e, k).note, k).toContain("out of range");
    }
    expect(line(e, "rake").value).toBe(1_000_000);
    expect(line(e, "waste_pct")).toMatchObject({ value: null });
    expect(line(e, "waste_pct").note).toContain("out of range");
    b.waste = { pct: 100 };
    expect(line(ok(b), "waste_pct").value).toBe(100);
  });

  it("caps pitch and the detail file's lines and sigma", () => {
    const b = base();
    b.measure = { gauges: { a: 30, b: 31 } };
    expect(line(ok(b), "pitch")).toMatchObject({ value: null });
    expect(line(ok(b), "pitch").note).toContain("out of range");
    b.measure = { gauges: { a: 6, b: 31 } };
    expect(line(ok(b), "pitch").value).toBe(6);
    const d = detail();
    d.verified.areaFt2 = 2_000_000;
    d.verified.ridgeM = 1e9;
    d.verified.wasteSuggestedPct = 250;
    d.sigma.eaveM = 1e9;
    d.facets = [{ rise: 40 }];
    const e = ok(d);
    expect(line(e, "roof_area")).toMatchObject({ value: null });
    expect(line(e, "roof_area").note).toContain("out of range");
    expect(line(e, "ridge").value).toBeNull();
    expect(line(e, "waste_pct").value).toBeNull();
    expect(line(e, "eave").value).not.toBeNull();
    expect(line(e, "eave").uncertainty).toBeNull();
    expect(line(e, "pitch")).toMatchObject({ value: null });
  });

  it("makes an estimate amount above 10^12 cents unknown", () => {
    const b = base();
    b.priceSnapshot.totals["store-a"].amount = 1e11; // 10^13 cents
    b.priceSnapshot.totals["store-b"].amount = 1e10; // exactly 10^12 cents
    const rows = ok(b).estimate.rows;
    expect(rows[0]!.amountCents).toBeNull();
    expect(rows[1]!.amountCents).toBe(1e12);
  });
});

describe("normalizeSavedAt", () => {
  it("writes a strict UTC ISO string", () => {
    expect(normalizeSavedAt("2026-12-10T15:30:00.000Z")).toBe("2026-12-10T15:30:00.000Z");
    expect(normalizeSavedAt("2026-12-10T09:15")).toBe("2026-12-10T09:15:00.000Z");
    expect(normalizeSavedAt("2026-12-10T09:15:30")).toBe("2026-12-10T09:15:30.000Z");
    expect(normalizeSavedAt("2026-12-10T09:15:30.123456")).toBe("2026-12-10T09:15:30.123Z");
    expect(normalizeSavedAt("2026-12-10T09:15:00-06:00")).toBe("2026-12-10T15:15:00.000Z");
    expect(normalizeSavedAt("2026-12-10T09:15+05:30")).toBe("2026-12-10T03:45:00.000Z");
  });

  it("refuses everything else", () => {
    for (const v of ["2026", "2026-12-10", "not a date", "", "1899-12-31T00:00", "2201-01-01T00:00", "2026-02-30T10:00", "2026-12-10T24:00", "2026-12-10T10:60",
      "2026-12-10T10:00:00+25:00", "12/10/2026 09:15", "2026-12-10 09:15", null, 5, undefined]) {
      expect(normalizeSavedAt(v), String(v)).toBeNull();
    }
  });

  it("is what the parser and the label use: a zone-less time keeps the file's own date", () => {
    const b = base();
    b.savedAt = "2026-12-10T23:50";
    expect(ok(b).savedAt).toBe("2026-12-10T23:50:00.000Z");
    expect(studioSourceLabel({ version: 1, tier: "desk", savedAt: ok(b).savedAt })).toBe("Roof Layer Studio v1, desk, 2026-12-10");
    b.savedAt = "2026";
    expect(ok(b).savedAt).toBeNull();
    expect(studioSourceLabel({ version: 1, tier: "desk", savedAt: "2026" })).toBe("Roof Layer Studio v1, desk, date unknown");
    expect(studioSourceLabel({ version: 1, tier: "desk", savedAt: "2026-12-10" })).toBe("Roof Layer Studio v1, desk, date unknown");
  });
});

describe("normalizeSavedOn (the studio estimate's day)", () => {
  it("keeps a real calendar day and refuses an impossible one, so the save never fails on it", () => {
    expect(normalizeSavedOn("2026-12-10")).toBe("2026-12-10");
    expect(normalizeSavedOn("2026-02-31")).toBeNull();
    expect(normalizeSavedOn("9999-99-99")).toBeNull();
    expect(normalizeSavedOn("2026-12-10T00:00")).toBeNull();
    expect(normalizeSavedOn(20261210)).toBeNull();
  });
  it("an impossible savedOn in a project file gives a null estimate day", () => {
    const file = JSON.parse(readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url), "utf8"));
    file.priceSnapshot.savedOn = "2026-02-31";
    const r = parseStudioExport(file);
    expect(r.ok && r.export.estimate.savedOn).toBeNull();
  });
});

describe("studio-lab site detail.json (no facets array)", () => {
  const site = () => JSON.parse(load("synthetic-detail-site.json")) as Record<string, any>;

  it("is detected and read into draft lines", () => {
    const e = ok(site());
    expect(e.format).toBe("property-model-pipeline-detail");
    expect(e.version).toBe(1);
    expect(e.tier).toBe("measured model");
    expect(JSON.stringify(e)).not.toContain("Synthetic address");
    expect(line(e, "roof_area")).toMatchObject({ value: 2153, unit: "sq_ft", label: "draft" }); // 200 m2 x 10.7639
    expect(line(e, "roof_area").uncertainty).toBe(21.53);
    expect(line(e, "eave")).toMatchObject({ value: 1200, unit: "in", uncertainty: 10 });
    expect(line(e, "rake")).toMatchObject({ value: 800, uncertainty: 5 });
    expect(line(e, "ridge")).toMatchObject({ value: 400, uncertainty: null });
    expect(line(e, "step_flashing").value).toBe(100);
    expect(line(e, "headwall").value).toBe(50);
    expect(line(e, "drip_edge").value).toBe(200);
    expect(line(e, "waste_pct")).toMatchObject({ value: 12, note: null });
    expect(line(e, "pitch")).toMatchObject({ value: 5.95, unit: "in12", note: "2 roof pitches" });
  });

  it("keeps hipM 0 unknown with studioZero", () => {
    const hip = line(ok(site()), "hip");
    expect(hip).toMatchObject({ value: null, studioZero: true, studioValue: 0 });
    expect(hip.note).toContain("writes 0");
  });

  it("reads a null line as plain unknown, with no note", () => {
    const valley = line(ok(site()), "valley");
    expect(valley).toMatchObject({ value: null, studioZero: false, studioValue: null, note: null });
    expect(isConfirmable(valley)).toBe(false);
    const d = detail();
    d.verified.rakeM = null;
    expect(line(ok(d), "rake")).toMatchObject({ value: null, studioZero: false, note: null });
  });

  it("prefers verified.wasteSuggestedPct over the top-level number", () => {
    const d = site();
    d.verified.wasteSuggestedPct = 15;
    expect(line(ok(d), "waste_pct").value).toBe(15);
  });

  it("falls back to the largest pitch when there is no main, and handles bad or out-of-range text", () => {
    const d = site();
    d.pitch = { garage: "5.9/12 ± 0.15", porch: "3:12" };
    expect(line(ok(d), "pitch").value).toBe(5.9);
    d.pitch = { main: "steep" };
    expect(line(ok(d), "pitch")).toMatchObject({ value: null, note: "The source gave no roof plane pitches." });
    d.pitch = { main: "40/12" };
    expect(line(ok(d), "pitch")).toMatchObject({ value: null, note: "The studio value is out of range; Rooftec keeps it unknown." });
    delete d.pitch;
    expect(line(ok(d), "pitch").value).toBeNull();
  });

  it("still refuses a file with a facets value that is not an array", () => {
    const d = site();
    d.facets = "x";
    expect(parseStudioExport(d).ok).toBe(false);
  });

  it("still reads the facets shape as before", () => {
    const e = ok(detail());
    expect(line(e, "pitch")).toMatchObject({ value: 6, note: "3 roof planes" });
    expect(line(e, "waste_pct").value).toBe(12);
  });
});

describe("parsePitch (copy of Blender-Suite parse_pitch)", () => {
  it("reads the documented forms as rise/run", () => {
    expect(parsePitch(6)).toBeCloseTo(0.5, 10);
    expect(parsePitch("6")).toBeCloseTo(0.5, 10);
    expect(parsePitch("6/12")).toBeCloseTo(0.5, 10);
    expect(parsePitch("6:12")).toBeCloseTo(0.5, 10);
    expect(parsePitch("26.6deg")).toBeCloseTo(0.50076, 4);
    expect(parsePitch("26.6°")).toBeCloseTo(0.50076, 4);
    expect(parsePitch(" 6 / 12 ")).toBeCloseTo(0.5, 10);
  });
  it("returns null, never throws, on bad text", () => {
    for (const bad of ["garbage", "", "6/0", "NaN", "Infinity", "6/", null, undefined, {}, NaN]) expect(parsePitch(bad)).toBeNull();
  });
  it("strips an uncertainty and returns rise per 12", () => {
    expect(pitchTextToIn12("5.95/12 ± 0.05")).toBe(5.95);
    expect(pitchTextToIn12("5.9/12 +/- 0.15")).toBe(5.9);
    expect(pitchTextToIn12("26.6deg")).toBe(6.01);
    expect(pitchTextToIn12("garbage")).toBeNull();
  });
});
