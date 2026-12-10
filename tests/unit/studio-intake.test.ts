import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CONFIRMABLE_KINDS,
  isConfirmable,
  parseStudioExport,
  studioSourceLabel,
  type ParsedStudioExport,
} from "../../packages/domain/src/studio-intake";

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
    expect(e.savedAt).toBe("2026-12-10T09:15");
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
    const r = parseStudioExport({ modelFrame: "x", verified: {} }) as any;
    expect(r.errors[0]).toContain("not a Roof Layer Studio file");
  });
});

describe("studioSourceLabel", () => {
  it("names version, tier and date", () => {
    expect(studioSourceLabel({ version: 1, tier: "desk", savedAt: "2026-12-10T15:30:00.000Z" })).toBe("Roof Layer Studio v1, desk, 2026-12-10");
    expect(studioSourceLabel({ version: 1, tier: "desk", savedAt: null })).toBe("Roof Layer Studio v1, desk, date unknown");
  });
});
