import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { measureBag, NO_ACTIONS, NO_UI, type InspectionBody, type MeasureInput } from "../../app/pages/project/measure/bag";
import type { JobHead } from "../../app/pages/project/overview/data";

// Sample 4 (2026-12-15): the locked sections table says how each section was measured, in the row's own method word. The design (and so the
// sample render) keeps "on the roof" for every row through the hole `r.how`. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const head: JobHead = { id: JOB, jobNumber: "P-1001", status: "open", revision: 1, work_type: "replacement", lead_source: "referral", address_line: "1 Test Rd", unit: null, city: "Missoula" };
const ok = <T>(value: T) => ({ known: true as const, value });
const sectionOf = (id: string, name: string, method?: string | null, squares: ReturnType<typeof ok<string>> | { known: false; reason: string } = ok("10.00"), scope?: "in" | "out") =>
  ({ id, structureId: "st1", name, pitch: ok("6.00"), squares, ...(scope ? { scope } : {}), ...(method !== undefined ? { method } : {}) });
const bagOf = (sections: ReturnType<typeof sectionOf>[]) => {
  const inspection = {
    measure: { structures: [], warnings: [] }, checklist: [], findings: [], hiddenCondition: { current: { known: false, reason: "none" }, history: [] },
    waste: { current: { known: false, reason: "none" }, history: [] }, takeoff: { complete: false, warnings: [], materials: [], lines: [] },
    locked: { versionNumber: 1, acceptedAt: "2026-12-02T18:00:00.000Z", sections },
    may: { editMeasure: true, recordInspection: true, linkPhoto: true, reportHidden: true, setWaste: true },
  } as unknown as InspectionBody;
  const input: MeasureInput = { jobId: JOB, role: "owner_admin", timeZone: "America/Denver", data: { head, inspection, levels: null, canListPhotos: true }, now: new Date("2026-12-10T16:00:00Z"), offline: false, asOf: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS };
  return measureBag(input);
};

describe("the locked Measure table's How measured words", () => {
  it("reads each row's own method: a studio import, a report, the roof, a footprint", () => {
    const rows = bagOf([
      sectionOf("a", "Main", "studio_model_total"), sectionOf("b", "Back", "typed_report_total"), sectionOf("c", "Garage", "sloped_area_on_roof"), sectionOf("d", "Porch", "footprint"),
    ]).pgLockRows as Array<{ how: string }>;
    expect(rows.map((r) => r.how)).toEqual(["Studio model total", "Typed from a report", "Sloped area on the roof", "Footprint"]);
  });
  it("never says 'on the roof' for a row with no method, an unknown area, or a section left out", () => {
    const rows = bagOf([
      sectionOf("a", "Main"), sectionOf("b", "Back", null), sectionOf("c", "Garage", "typed_report_total", { known: false, reason: "not measured" }), sectionOf("d", "Porch", "studio_model_total", ok("3.00"), "out"),
    ]).pgLockRows as Array<{ how: string }>;
    expect(rows.map((r) => r.how)).toEqual(["", "", "", ""]);
  });
  it("the design's logic and sample keep 'on the roof' for every sample row", () => {
    const sample = readFileSync(new URL("../../app/sample/measure-design.ts", import.meta.url), "utf8");
    const design = readFileSync(new URL("../../design/canvas/v1/Project-Measure.dc.html", import.meta.url), "utf8");
    const line = "out.pgLockRows = (J.sections || []).map((s) => ({ name: s.name, pitch: s.pitch, sq: n2(s.sq), how: 'on the roof', price:";
    expect(sample).toContain(line);
    expect(design).toContain(line);
    expect(design).toContain('<span class="pg-sub">{{r.how}}</span>');
    expect(readFileSync(new URL("../../app/ui/generated/_pages/Project-Measure.tsx", import.meta.url), "utf8")).toContain("{I($r?.how)}");
  });
});
