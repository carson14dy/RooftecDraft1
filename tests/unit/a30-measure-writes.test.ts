import { existsSync, readFileSync } from "node:fs";

import { createElement, Fragment } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { InspectionBody, MeasurementV, SectionV, StructureV } from "../../app/pages/project/measure/bag";
import { corFields, edgeFields, HOW_TYPED, NO_SHEET, planCorrect, planEdges, planRetract, planSection, planStructure, refillFields, saveSheet, secFields, sheetBag, staleText, wasteBoxShown } from "../../app/pages/project/measure/sheets";
import { Measure } from "../../app/pages/project/measure/Measure";
import * as W from "../../app/pages/project/measure/writes-measure";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Measure";

// A30 T4a: the Measure page's measurement writes (request shapes, a reason where the server needs one, stale 409s, a save resumed after a failed step)
// and the sheets' own rules, on an injected fetch. Synthetic data only.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const AFTER_KEYS = [...new Set([...read("app/ui/generated/_pages/Project-Measure.tsx").slice(read("app/ui/generated/_pages/Project-Measure.tsx").indexOf("export function PageAfter(")).matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))];

type Call = { method: string; path: string; body: any };
/** A fetch that answers from a queue (the last answer repeats) and keeps what it was asked. */
function fake(...answers: Array<{ status?: number; body?: unknown } | "offline">) {
  const calls: Call[] = [];
  let n = 0;
  const f = (async (path: string, init: RequestInit) => {
    calls.push({ method: init.method ?? "GET", path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = answers[Math.min(n++, answers.length - 1)] ?? { status: 200, body: {} };
    if (a === "offline") throw new TypeError("Failed to fetch");
    const status = a.status ?? 200;
    return new Response(JSON.stringify(a.body ?? {}), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const KEY = /^[0-9a-f-]{8,}$|^\d+-/;

describe("the squares a person types become whole square feet by whole hundredths", () => {
  it("never goes through a float", () => {
    expect(W.squaresToSqFt("18.40")).toBe("1840");
    expect(W.squaresToSqFt("18.4")).toBe("1840");
    expect(W.squaresToSqFt("18")).toBe("1800");
    expect(W.squaresToSqFt("0.07")).toBe("7");
    expect(W.squaresToSqFt("18.405")).toBeNull();
    expect(W.squaresToSqFt("-1")).toBeNull();
    expect(W.squaresToSqFt("")).toBeNull();
  });
});

describe("the structure and section writes", () => {
  it("adds a structure with a key, its name and kind", async () => {
    const { f, calls } = fake({ status: 201, body: { id: "st9" } });
    const r = await W.addStructure(f, "prop1", { name: " Shed ", kind: "Other" }, W.newTicket());
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/properties/prop1/structures", body: { name: "Shed", kind: "other" } });
    expect(calls[0]!.body.key).toMatch(KEY);
  });

  it("adds a section in steps: the section, its overhang by PATCH (the create refuses it), then its area, each with its own key", async () => {
    const { f, calls } = fake({ status: 201, body: { id: "sec9", revision: 1 } }, { body: { id: "sec9", revision: 2 } }, { body: { measurement: {} } });
    const r = await W.addSection(f, "job1", "st1", { name: "Back", pitch: { kind: "exact", rise: "6.00" }, label: "measured", stories: 1, layers: null, system: "asphalt_shingle", eave: "12", area: { kind: "roof_area", value: "410", method: "sloped_area_on_roof", source: "Measured on the roof" } }, W.newTicket());
    expect(r.ok).toBe(true);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /api/structures/st1/sections", "PATCH /api/sections/sec9", "POST /api/projects/job1/measurements"]);
    expect(calls[0]!.body).toMatchObject({ name: "Back", pitch: "6.00", pitchLabel: "measured", pitchSource: "gauge", stories: 1, system: "asphalt_shingle" });
    expect(calls[0]!.body).not.toHaveProperty("layers");
    expect(calls[0]!.body).not.toHaveProperty("eaveOverhangIn");
    expect(calls[1]!.body).toEqual({ revision: 1, eaveOverhangIn: "12" });
    expect(calls[2]!.body).toMatchObject({ kind: "roof_area", sectionId: "sec9", method: "sloped_area_on_roof", value: "410", source: "Measured on the roof" });
    expect(calls[2]!.body).not.toHaveProperty("supersedes");
    expect(new Set([calls[0]!.body.key, calls[2]!.body.key]).size).toBe(2);
  });

  it("resumes a save at the step that failed: the section made is not made again, and an edited value never meets its first key", async () => {
    const k = W.newTicket();
    const a = fake({ status: 201, body: { id: "sec9", revision: 1 } }, { status: 400, body: { error: "invalid", message: "value is the area in sq ft, as text" } });
    const v = { name: "Back", pitch: null, label: "measured" as const, stories: null, layers: null, system: null, eave: null, area: { kind: "roof_area" as const, value: "41o", method: "sloped_area_on_roof" as const, source: "s" } };
    const r1 = await W.addSection(a.f, "job1", "st1", v, k);
    expect(r1).toMatchObject({ ok: false, status: 400 });
    const b = fake({ body: {} });
    const r2 = await W.addSection(b.f, "job1", "st1", { ...v, area: { ...v.area, value: "410" } }, k);
    expect(r2.ok).toBe(true);
    expect(b.calls.map((c) => c.path)).toEqual(["/api/projects/job1/measurements"]);
    expect(b.calls[0]!.body).toMatchObject({ sectionId: "sec9", value: "410" });
  });

  it("edits only what changed, with the revision read; a pitch that corrects one carries its reason, a first pitch does not", async () => {
    const { f, calls } = fake({ body: { revision: 4 } }, { body: {} });
    const k = W.newTicket();
    await W.editSection(f, "job1", { section: { id: "sec1", revision: 3 }, name: "Front", pitch: { value: { kind: "range", low: "6.00", high: "8.00" }, label: "entered", reason: "Re-measured" } }, k);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PATCH", path: "/api/sections/sec1", body: { revision: 3, name: "Front", pitchLow: "6.00", pitchHigh: "8.00", pitchLabel: "entered", pitchSource: "report", reason: "Re-measured" } });
    const second = fake({ body: {} });
    await W.editSection(second.f, "job1", { section: { id: "sec1", revision: 3 }, pitch: { value: { kind: "exact", rise: "5.00" }, label: "measured" } }, W.newTicket());
    expect(second.calls[0]!.body).not.toHaveProperty("reason");
    const none = fake();
    expect((await W.editSection(none.f, "job1", { section: { id: "sec1", revision: 3 } }, W.newTicket())).ok).toBe(true);
    expect(none.calls).toHaveLength(0);
  });
});

describe("corrections and retractions are asked for a reason; none is the server's warning, not a stop", () => {
  const area = { kind: "roof_area" as const, value: "1900", method: "sloped_area_on_roof" as const, source: "Measured on the roof", supersedes: "head1" };
  it("corrects an area without a reason as it is: no reason is sent (the server warns), and the fingerprints the person acknowledged go with it", async () => {
    const { f, calls } = fake({ body: {} });
    expect(await W.correctArea(f, "job1", "sec1", { ...area, reason: "  " }, W.newTicket())).toMatchObject({ ok: true });
    expect(calls[0]!.body).toMatchObject({ supersedes: "head1" });
    expect(calls[0]!.body).not.toHaveProperty("reason");
    expect(calls[0]!.body).not.toHaveProperty("acknowledge");
    const k = W.newTicket();
    k.ack = ["fp1"];
    await W.correctArea(f, "job1", "sec1", { ...area, reason: "" }, k);
    expect(calls[1]!.body).toMatchObject({ supersedes: "head1", acknowledge: ["fp1"] });
  });
  it("hands the server's 409 acknowledge_required warnings to the page, and a second Save resends the same key", async () => {
    const warning = { key: "measurement.correction_without_reason", text: "No reason.", values: {}, fingerprint: "fp1", acknowledged: null };
    const { f, calls } = fake({ status: 409, body: { error: "acknowledge_required", message: "No reason.", warnings: [warning] } });
    const k = W.newTicket();
    const r = await W.correctArea(f, "job1", "sec1", { ...area, reason: "" }, k);
    expect(r).toMatchObject({ ok: false, status: 409, code: "acknowledge_required", warnings: [warning] });
    k.ack = ["fp1"];
    await W.correctArea(f, "job1", "sec1", { ...area, reason: "" }, k);
    expect(calls[1]!.body.key).toBe(calls[0]!.body.key);
  });
  it("corrects an area by superseding its head, with the reason and a key", async () => {
    const { f, calls } = fake({ body: {} });
    await W.correctArea(f, "job1", "sec1", { ...area, reason: "Tape was short" }, W.newTicket());
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/projects/job1/measurements", body: { kind: "roof_area", sectionId: "sec1", value: "1900", supersedes: "head1", reason: "Tape was short" } });
    expect(calls[0]!.body.key).toMatch(KEY);
  });
  it("retracts an area as a retraction of its head, never as a zero", async () => {
    const { f, calls } = fake({ body: {} });
    expect(await W.retractArea(f, "job1", "sec1", { kind: "roof_area", method: "sloped_area_on_roof", source: "s", supersedes: "head1", reason: "" }, W.newTicket())).toMatchObject({ ok: true });
    expect(calls[0]!.body).toMatchObject({ retract: true, supersedes: "head1" });
    expect(calls[0]!.body).not.toHaveProperty("reason");
    await W.retractArea(f, "job1", "sec1", { kind: "roof_area", method: "sloped_area_on_roof", source: "s", supersedes: "head1", reason: "Wrong roof" }, W.newTicket());
    expect(calls[1]!.body).toMatchObject({ retract: true, supersedes: "head1", reason: "Wrong roof", kind: "roof_area" });
    expect(calls[1]!.body).not.toHaveProperty("value");
  });
  it("corrects and clears a pitch by PATCH with the revision and the reason", async () => {
    const { f, calls } = fake({ body: {} });
    // A blank reason is not a refusal here: nothing is sent for it, and the server's warning is the stop (Carson, 2026-12-16).
    expect(await W.correctPitch(f, "sec1", { revision: 2, pitch: { kind: "exact", rise: "7.00" }, label: "measured", reason: "" })).toMatchObject({ ok: true });
    expect(await W.retractPitch(f, "sec1", { revision: 2, reason: " " })).toMatchObject({ ok: true });
    expect(calls[0]!.body).not.toHaveProperty("reason");
    expect(calls[1]!.body).toEqual({ revision: 2, pitch: null });
    calls.length = 0;
    await W.correctPitch(f, "sec1", { revision: 2, pitch: { kind: "exact", rise: "7.00" }, label: "measured", reason: "Gauge slipped" });
    await W.retractPitch(f, "sec1", { revision: 3, reason: "Not this roof" });
    expect(calls[0]).toMatchObject({ method: "PATCH", path: "/api/sections/sec1", body: { revision: 2, pitch: "7.00", pitchLabel: "measured", reason: "Gauge slipped" } });
    expect(calls[1]!.body).toEqual({ revision: 3, pitch: null, reason: "Not this roof" });
  });
  it("hands the server's pitch warning to the page and resends the same pitch change with the acknowledged fingerprint", async () => {
    const warning = { key: "measurement.pitch_without_reason", text: "No reason.", values: {}, fingerprint: "fp9", acknowledged: null };
    const { f, calls } = fake({ status: 409, body: { error: "acknowledge_required", message: "No reason.", warnings: [warning] } }, { body: {} });
    const k = W.newTicket();
    const r = await W.correctPitch(f, "sec1", { revision: 2, pitch: { kind: "exact", rise: "7.00" }, label: "measured", reason: "" }, k);
    expect(r).toMatchObject({ ok: false, status: 409, code: "acknowledge_required", warnings: [warning] });
    k.ack = ["fp9"];
    expect(await W.correctPitch(f, "sec1", { revision: 2, pitch: { kind: "exact", rise: "7.00" }, label: "measured", reason: "" }, k)).toMatchObject({ ok: true });
    expect(calls[1]!.body).toMatchObject({ revision: 2, pitch: "7.00", acknowledge: ["fp9"] });
    expect(calls[1]!.body).not.toHaveProperty("reason");
  });
  it("leaves a section out with its reason and brings it back without one", async () => {
    const { f, calls } = fake({ body: {} });
    expect(await W.setSectionScope(f, "sec1", { revision: 1, excluded: true })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
    await W.setSectionScope(f, "sec1", { revision: 1, excluded: true, reason: " Porch, membrane " });
    await W.setSectionScope(f, "sec1", { revision: 2, excluded: false });
    expect(calls[0]!.body).toEqual({ revision: 1, excluded: true, exclusionReason: "Porch, membrane" });
    expect(calls[1]!.body).toEqual({ revision: 2, excluded: false });
  });
});

describe("edges and counts are saved together, with one shared reason when they correct", () => {
  it("posts the batch of one structure with one key", async () => {
    const { f, calls } = fake({ body: {} });
    await W.saveEdges(f, "job1", { structureId: "st1", source: "Taped", items: [{ kind: "eave", method: "tape", edge: { feet: "42", inches: "6" } }, { kind: "roof_vent", method: "count", count: "0" }] }, W.newTicket());
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/projects/job1/measurements/batch", body: { structureId: "st1", items: [{ kind: "eave", source: "Taped", edge: { feet: "42", inches: "6" } }, { kind: "roof_vent", source: "Taped", count: "0" }] } });
    // The server reads `source` on each value and refuses structureId, reason and key on a value.
    expect(calls[0]!.body).not.toHaveProperty("source");
    expect(calls[0]!.body).not.toHaveProperty("reason");
    expect(calls[0]!.body.key).toMatch(KEY);
    for (const i of calls[0]!.body.items) for (const k of ["structureId", "reason", "key"]) expect(i).not.toHaveProperty(k);
  });
  it("asks for the shared reason when an item has a head to supersede; without it none is sent and the server warns", async () => {
    const { f, calls } = fake({ body: {} });
    const items: W.BatchItem[] = [{ kind: "eave", method: "tape", edge: { feet: "40" }, supersedes: "e1" }, { kind: "rake", method: "tape", edge: { feet: "20" } }];
    expect(await W.saveEdges(f, "job1", { structureId: "st1", source: "s", items }, W.newTicket())).toMatchObject({ ok: true });
    expect(calls[0]!.body).not.toHaveProperty("reason");
    await W.saveEdges(f, "job1", { structureId: "st1", source: "s", items, reason: "Re-taped" }, W.newTicket());
    expect(calls[1]!.body.reason).toBe("Re-taped");
    expect(calls[1]!.body.items[0].supersedes).toBe("e1");
  });
  it("saves nothing when nothing was typed", async () => {
    const { f, calls } = fake();
    expect(await W.saveEdges(f, "job1", { structureId: "st1", source: "s", items: [] }, W.newTicket())).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });
});

describe("a 409 and a lost connection", () => {
  it("reads who changed it and when from the server's details, and calls stale_revision and already_measured stale", async () => {
    const { f } = fake({ status: 409, body: { error: "stale_revision", message: "changed", details: { changedBy: "Wren Tester", changedAt: "2026-12-10T16:09:00.000Z" } } });
    const r = await W.setSectionScope(f, "sec1", { revision: 1, excluded: false });
    expect(r).toMatchObject({ ok: false, status: 409, code: "stale_revision", details: { changedBy: "Wren Tester" } });
    expect(W.isStale(r)).toBe(true);
    const m = fake({ status: 409, body: { error: "already_measured", message: "x", headId: "h2" } });
    const r2 = await W.correctArea(m.f, "job1", "sec1", { kind: "roof_area", value: "1", method: "sloped_area_on_roof", source: "s", supersedes: "h1", reason: "r" }, W.newTicket());
    expect(W.isStale(r2)).toBe(true);
    expect(r2).toMatchObject({ headId: "h2" });
    expect(W.isStale({ ok: false, status: 409, code: "locked", message: "" })).toBe(false);
  });
  it("words the stale alert with the name and time, or the first sentence alone when the server named nobody", () => {
    expect(staleText({ changedBy: "Wren Tester", changedAt: "2026-12-10T16:09:00.000Z" }, "America/Chicago")).toBe("This changed since you opened it. Wren Tester edited it at 10:09 am.");
    expect(staleText({ changedBy: "Wren Tester", changedAt: null }, "America/Chicago")).toBe("This changed since you opened it. It was edited by Wren Tester.");
    expect(staleText({ changedBy: null, changedAt: null }, "America/Chicago")).toBe("This changed since you opened it.");
    expect(staleText(null, "America/Chicago")).toBe("");
  });
  it("says nothing was saved when there is no connection", async () => {
    const { f } = fake("offline");
    expect(await W.addStructure(f, "p", { name: "Shed", kind: "Other" }, W.newTicket())).toMatchObject({ ok: false, code: "offline", message: "Nothing was saved. There is no connection." });
  });
});

// ---------- the sheets ----------
const ok = <T>(value: T) => ({ known: true as const, value });
const no = (reason: string) => ({ known: false as const, reason });
const NONE = { current: no("not measured"), headId: null, versions: 0 };
const head = (kind: string, value: string, method = "sloped_area_on_roof"): MeasurementV & { footprintEdge?: string } => ({ id: "m", kind, value, display: value, method, label: "measured", source: "Measured on the roof", includesWaste: false, retracted: false, measuredAt: "2026-12-01T18:00:00.000Z", recordedByName: "Wren Tester", recordedAt: "2026-12-01T18:00:00.000Z" });
const front = (): SectionV => ({
  id: "s1", structureId: "st1", name: "Front", revision: 5, pitchText: { exact: "6.00", low: null, high: null, highInclusive: null }, pitchLabel: "measured", stories: 1, layers: 1, system: "asphalt_shingle", excluded: false, exclusionReason: null,
  roofArea: { current: ok(head("roof_area", "1840")), headId: "area1", versions: 1 }, planArea: NONE, draft: null, scope: { kind: "in-scope" },
  area: { squares: ok("18.40"), method: "sloped_area_on_roof", exactSqFt: "1840" }, slopeFactor: no("x"), twoMode: null, draftBeside: { draft: null, measured: ok("18.40"), difference: no("no draft yet") },
});
const garage = (): SectionV => ({ ...front(), id: "s2", name: "Garage", revision: 2, pitchText: { exact: null, low: null, high: null, highInclusive: null }, pitchLabel: null, roofArea: NONE, area: { squares: no("area not measured"), method: null, exactSqFt: null } });
const edgeChain = (inches: string, id: string) => ({ current: ok({ ...head("eave", inches, "tape") }), headId: id, versions: 1 });
const body = (): InspectionBody => {
  const st: StructureV = { id: "st1", name: "House", kind: "house", revision: 1, edges: { eave: edgeChain("510", "eaveHead") }, counts: {}, sections: [front(), garage()] };
  return {
    measure: { project: { propertyId: "prop1" }, structures: [st], warnings: [] }, checklist: [], findings: [], hiddenCondition: { current: no("none"), history: [] }, waste: { current: no("none"), history: [] },
    takeoff: { complete: false, warnings: [], lines: [], materials: [] }, locked: null,
  };
};
const run = async (plan: ReturnType<typeof planSection>, f: typeof fetch) => {
  if (plan.E) throw new Error(`plan has errors: ${JSON.stringify(plan.E)}`);
  return plan.run(f, "job1", W.newTicket());
};

describe("the section sheet", () => {
  it("opens with what is on file and saves nothing when nothing changed", async () => {
    const F = secFields(body(), "s1", null);
    expect(F).toMatchObject({ mode: "edit", name: "Front", rise: "6.00", sqft: "1840", how: "Gauge on the roof", system: "asphalt shingle", stories: "1" });
    // Nothing differs, so nothing is sent and nothing is said to be saved (SF2).
    expect(planSection(F, body())).toMatchObject({ E: {}, msg: "Nothing was changed, so nothing was saved." });
  });
  it("asks for a reason to change a measured pitch or area but does not need one (blank is the server's warning), then sends the correction with it", async () => {
    const F = { ...secFields(body(), "s1", null), rise: "7", sqft: "1900" };
    expect(planSection(F, body())).not.toHaveProperty("E");
    const blank = fake({ body: { revision: 6 } }, { body: {} });
    await run(planSection(F, body()), blank.f);
    expect(blank.calls[0]!.body).not.toHaveProperty("reason");
    const { f, calls } = fake({ body: { revision: 6 } }, { body: {} });
    await run(planSection({ ...F, why: "Gauge slipped" }, body()), f);
    expect(calls[0]).toMatchObject({ method: "PATCH", path: "/api/sections/s1", body: { revision: 5, pitch: "7.00", pitchLabel: "measured", reason: "Gauge slipped" } });
    expect(calls[1]).toMatchObject({ method: "POST", path: "/api/projects/job1/measurements", body: { kind: "roof_area", sectionId: "s1", value: "1900", supersedes: "area1", reason: "Gauge slipped" } });
  });
  it("sets a first area and pitch without a reason, and never clears one", async () => {
    const F = { ...secFields(body(), "s2", null), rise: "5", sqft: "410" };
    const { f, calls } = fake({ body: { revision: 3 } }, { body: {} });
    await run(planSection(F, body()), f);
    expect(calls[0]!.body).toEqual({ revision: 2, pitch: "5.00", pitchLabel: "measured", pitchSource: "gauge" });
    expect(calls[1]!.body).not.toHaveProperty("supersedes");
    expect(planSection({ ...secFields(body(), "s1", null), rise: "" }, body())).toMatchObject({ E: { rise: expect.stringContaining("never cleared") } });
    expect(planSection({ ...secFields(body(), "s1", null), sqft: "" }, body())).toMatchObject({ E: { sqft: expect.stringContaining("never cleared") } });
  });
  it("a first area typed from a report may say its total includes waste (Carson, 2026-12-10): sent as includesWaste on the first area only", async () => {
    const base = { ...secFields(body(), null, "st1"), name: "Rear", rise: "6", how: HOW_TYPED, sqft: "2100" };
    expect(wasteBoxShown(base, body())).toBe(true);
    const sent = async (F: Record<string, string>) => {
      const { f, calls } = fake({ status: 201, body: { id: "s9", revision: 1 } }, { body: {} });
      await run(planSection(F as never, body()), f);
      return calls.find((c) => c.path.endsWith("/measurements"))!.body;
    };
    expect(await sent({ ...base, waste: "yes" })).toMatchObject({ method: "typed_report_total", includesWaste: true });
    expect(await sent(base)).not.toHaveProperty("includesWaste");
    // Not offered, and never sent, for a gauge area, a footprint, or a section whose area is on file.
    const gauge = { ...base, how: "Gauge on the roof", waste: "yes" };
    expect(wasteBoxShown(gauge, body())).toBe(false);
    expect(await sent(gauge)).not.toHaveProperty("includesWaste");
    expect(wasteBoxShown({ ...base, area: "Footprint" }, body())).toBe(false);
    expect(wasteBoxShown({ ...secFields(body(), "s1", null), how: HOW_TYPED }, body())).toBe(false);
    expect(wasteBoxShown({ ...secFields(body(), "s2", null), how: HOW_TYPED }, body())).toBe(true); // a section with no area yet
  });
  it("refuses what the server would drop or refuse: a used name, a pitch with decimals past two, a typed system that is not one, whole feet only for a sloped area", () => {
    const base = secFields(body(), null, "st1");
    expect(planSection({ ...base, name: "front", rise: "6" }, body())).toMatchObject({ E: { name: "That name is already used on this job." } });
    expect(planSection({ ...base, name: "Rear", rise: "6.125" }, body())).toMatchObject({ E: { rise: expect.stringContaining("two decimals") } });
    expect(planSection({ ...base, name: "Rear", system: "tile" }, body())).toMatchObject({ E: { system: expect.any(String) } });
    expect(planSection({ ...base, name: "Rear", sqft: "410.5" }, body())).toMatchObject({ E: { sqft: expect.any(String) } });
    expect(planSection({ ...base, name: "Rear", pmode: "range", rise: "8", rise2: "6" }, body())).toMatchObject({ E: { rise2: "The second rise must be higher than the first." } });
  });
  it("adds a section on its structure in one run: the section first, then the area", async () => {
    const F = { ...secFields(body(), null, "st1"), name: "Rear", rise: "4.5", sqft: "300", how: HOW_TYPED, eave: "12" };
    const { f, calls } = fake({ status: 201, body: { id: "s3", revision: 1 } }, { body: { revision: 2 } }, { body: {} });
    await run(planSection(F, body()), f);
    expect(calls.map((c) => c.method)).toEqual(["POST", "PATCH", "POST"]);
    expect(calls[0]!.body).toMatchObject({ name: "Rear", pitch: "4.50", pitchLabel: "entered", pitchSource: "report" });
    expect(calls[2]!.body).toMatchObject({ method: "typed_report_total", value: "300", source: "Typed from a report" });
  });
});

describe("the correct, retract and structure sheets", () => {
  it("corrects an area typed in squares, as whole square feet superseding the head, with the reason the sheet asks for (blank is the server's warning)", async () => {
    const F = { ...corFields(front()), field: "sq", val: "19.00" };
    expect(planCorrect(F, body())).not.toHaveProperty("E");
    expect(planCorrect({ ...F, field: "pitch", rise: "7" }, body())).not.toHaveProperty("E");
    expect(planCorrect({ ...F, val: "18.40", why: "x" }, body())).toMatchObject({ E: { val: "That is the current value." } });
    const { f, calls } = fake({ body: {} });
    await run(planCorrect({ ...F, why: "Tape was short" }, body()), f);
    expect(calls[0]!.body).toMatchObject({ kind: "roof_area", value: "1900", supersedes: "area1", reason: "Tape was short" });
  });
  it("corrects a pitch by PATCH with the section's revision and keeps its label", async () => {
    const F = { ...corFields(front()), field: "pitch", rise: "7", why: "Gauge slipped" };
    const { f, calls } = fake({ body: {} });
    await run(planCorrect(F, body()), f);
    expect(calls[0]).toMatchObject({ method: "PATCH", body: { revision: 5, pitch: "7.00", pitchLabel: "measured", reason: "Gauge slipped" } });
    expect(planCorrect({ ...F, rise: "6" }, body())).toMatchObject({ E: { rise: "That is the current value." } });
  });
  it("retracts an area or a pitch with or without a reason (blank is the server's warning)", async () => {
    expect(planRetract({ ...corFields(front()), field: "pitch" }, body())).not.toHaveProperty("E");
    expect(planRetract({ ...corFields(front()), field: "sq" }, body())).not.toHaveProperty("E");
    const a = fake({ body: {} });
    await run(planRetract({ ...corFields(front()), field: "sq", why: "Wrong roof" }, body()), a.f);
    expect(a.calls[0]!.body).toMatchObject({ retract: true, supersedes: "area1", reason: "Wrong roof" });
    const p = fake({ body: {} });
    await run(planRetract({ ...corFields(front()), field: "pitch", why: "Wrong roof" }, body()), p.f);
    expect(p.calls[0]!.body).toEqual({ revision: 5, pitch: null, reason: "Wrong roof" });
  });
  it("retracts or corrects a confirmed studio total with the area's ordinary method (only the studio confirm writes studio_model_total)", async () => {
    const studio = (): InspectionBody => {
      const b = body();
      const sec = b.measure.structures[0]!.sections[0]!;
      sec.roofArea = { current: ok({ ...head("roof_area", "1840", "studio_model_total"), source: "Synthetic studio file" }), headId: "area1", versions: 1 };
      return b;
    };
    const r = fake({ body: {} });
    await run(planRetract({ ...corFields(studio().measure.structures[0]!.sections[0]!), field: "sq", why: "Wrong roof" }, studio()), r.f);
    expect(r.calls[0]!.body).toMatchObject({ retract: true, method: "sloped_area_on_roof", supersedes: "area1" });
    const c = fake({ body: {} });
    await run(planCorrect({ ...corFields(studio().measure.structures[0]!.sections[0]!), field: "sq", val: "19.00", why: "Re-measured" }, studio()), c.f);
    expect(c.calls[0]!.body).toMatchObject({ kind: "roof_area", value: "1900", method: "sloped_area_on_roof", supersedes: "area1" });
  });
  it("the section sheet's correction and the edges sheet send ordinary methods for studio totals", async () => {
    const studio = (): InspectionBody => {
      const b = body();
      const st = b.measure.structures[0]!;
      st.sections[0]!.roofArea = { current: ok({ ...head("roof_area", "1840", "studio_model_total"), source: "Synthetic studio file" }), headId: "area1", versions: 1 };
      st.edges = { eave: { current: ok({ ...head("eave", "510", "studio_model_total"), source: "Synthetic studio file" }), headId: "eaveHead", versions: 1 } };
      return b;
    };
    const s = fake({ body: {} });
    const F = { ...secFields(studio(), "s1", null), sqft: "1900", why: "Re-measured" };
    await run(planSection(F, studio()), s.f);
    const sent = s.calls.find((c) => c.path === "/api/projects/job1/measurements");
    expect(sent?.body).toMatchObject({ kind: "roof_area", value: "1900", method: "sloped_area_on_roof", supersedes: "area1" });
    // The edges sheet opens on "Taped and counted on the roof" whatever the head's method, so a studio eave is corrected with tape.
    const e = fake({ body: {} });
    const done = await saveSheet({ ...NO_SHEET, pop: "PG-EDGE", F: { ...edgeFields(studio()), eavesFt: "44" } }, studio(), e.f, "job1", W.newTicket(), "Re-taped the eaves");
    expect(done.kind).toBe("ok");
    expect(e.calls[0]!.body.items[0]).toMatchObject({ kind: "eave", method: "tape", supersedes: "eaveHead" });
  });
  it("adds a structure to the job's property, and refuses a name already used", async () => {
    expect(planStructure({ ...secFields(body(), null, null), name: "house", kind: "House" }, body())).toMatchObject({ E: { name: "That structure is already on this job." } });
    const { f, calls } = fake({ status: 201, body: {} });
    await run(planStructure({ ...secFields(body(), null, null), name: "Shed", kind: "Other" }, body()), f);
    expect(calls[0]).toMatchObject({ path: "/api/properties/prop1/structures", body: { name: "Shed", kind: "other" } });
  });
});

describe("the edges and counts sheet", () => {
  it("opens with the feet and inches on file and saves only new values, in one batch", async () => {
    const F = edgeFields(body());
    expect(F).toMatchObject({ eavesFt: "42", eavesIn: "6" });
    const { f, calls } = fake({ body: {} });
    await run(planEdges({ ...F, rakesFt: "20", vents: "0" }, body()), f);
    expect(calls[0]!.path).toBe("/api/projects/job1/measurements/batch");
    expect(calls[0]!.body).toMatchObject({ structureId: "st1", items: [{ kind: "rake", method: "tape", edge: { feet: "20" } }, { kind: "roof_vent", method: "count", count: "0" }] });
    expect(calls[0]!.body.items).toHaveLength(2);
  });
  it("asks for the one shared reason before it replaces a value on file, then sends the batch with each head and the reason", async () => {
    const plan = planEdges({ ...edgeFields(body()), eavesFt: "40", rakesFt: "20" }, body());
    expect(plan).toMatchObject({ needsReason: true });
    const o = await saveSheet({ ...NO_SHEET, pop: "PG-EDGE", F: { ...edgeFields(body()), eavesFt: "40", rakesFt: "20" } }, body(), fake().f, "job1", W.newTicket());
    expect(o.kind).toBe("reason");
    const { f, calls } = fake({ body: {} });
    const done = await saveSheet({ ...NO_SHEET, pop: "PG-EDGE", F: { ...edgeFields(body()), eavesFt: "40", rakesFt: "20" } }, body(), f, "job1", W.newTicket(), "Re-taped the eaves");
    expect(done.kind).toBe("ok");
    expect(calls[0]!.body).toMatchObject({ reason: "Re-taped the eaves", items: [{ kind: "eave", supersedes: "eaveHead", edge: { feet: "40" } }, { kind: "rake" }] });
    expect(calls[0]!.body.items[1]).not.toHaveProperty("supersedes");
  });
  it("saves nothing for a blank sheet, and checks the numbers", () => {
    expect(planEdges(edgeFields(body()), body())).toMatchObject({ E: {}, msg: expect.stringContaining("at least one") });
    expect(planEdges({ ...edgeFields(body()), rakesFt: "2x" }, body())).toMatchObject({ E: { rakesFt: "Enter whole feet, like 42." } });
    expect(planEdges({ ...edgeFields(body()), valleysIn: "3" }, body())).toMatchObject({ E: { valleysFt: expect.any(String) } });
    expect(planEdges({ ...edgeFields(body()), rakesFt: "1", rakesIn: "12" }, body())).toMatchObject({ E: { rakesIn: "Enter inches from 0 to 11." } });
  });
});

describe("a section whose area is a footprint", () => {
  const footBody = (): InspectionBody => {
    const b = body();
    const foot: SectionV = { ...front(), id: "s3", name: "Porch", roofArea: NONE, planArea: { current: ok(head("plan_area", "1582.50", "footprint")), headId: "plan1", versions: 1 }, area: { squares: ok("18.32"), method: "footprint", exactSqFt: "1582.50" } };
    b.measure.structures[0]!.sections.push(foot);
    return b;
  };
  it("opens on the footprint and is not a correction until the value changes", async () => {
    const F = secFields(footBody(), "s3", null);
    expect(F).toMatchObject({ area: "Footprint", sqft: "1582.50" });
    const same = sheetBag({ s: { ...NO_SHEET, pop: "PG-SEC", F }, body: footBody(), jobNumber: "P-1", offline: false, zone: "America/Chicago", setField: () => {}, close: () => {}, save: () => {}, reload: () => {}, keep: () => {}, menu: { edit: () => {}, correct: () => {}, retract: () => {}, out: () => {}, back: () => {}, key: () => {} } });
    expect((same.pgSec as Record<string, unknown>).label).toBe("Save");
    const { f, calls } = fake({ body: {} });
    const plan = planSection({ ...F, sqft: "1600" }, footBody());
    expect(plan).not.toHaveProperty("E");
    await run(planSection({ ...F, sqft: "1600", why: "Re-walked" }, footBody()), f);
    expect(calls[0]!.body).toMatchObject({ kind: "plan_area", value: "1600", footprintEdge: "walls", supersedes: "plan1", reason: "Re-walked" });
  });
  it("shows the server's squares as the current area, and sends a footprint correction to the Edit sheet, not to a sloped area", () => {
    const b = footBody();
    const cor = sheetBag({ s: { ...NO_SHEET, pop: "PG-COR", F: { ...corFields(findOf(b)), field: "sq" } }, body: b, jobNumber: "P-1", offline: false, zone: "America/Chicago", setField: () => {}, close: () => {}, save: () => {}, reload: () => {}, keep: () => {}, menu: { edit: () => {}, correct: () => {}, retract: () => {}, out: () => {}, back: () => {}, key: () => {} } });
    expect((cor.pgCor as Record<string, string>).cur).toBe("18.32 sq");
    expect(planCorrect({ ...corFields(findOf(b)), field: "sq", val: "19", why: "x" }, b)).toMatchObject({ E: { val: expect.stringContaining("footprint") } });
  });
});
const findOf = (b: InspectionBody) => b.measure.structures[0]!.sections.find((x) => x.id === "s3")!;

describe("a section edit clears what was cleared", () => {
  it("sends null for stories, layers, system and overhang that were blanked", async () => {
    const b = body();
    b.measure.structures[0]!.sections[0] = { ...front(), eaveOverhangIn: "12" };
    const F = { ...secFields(b, "s1", null), stories: "", layers: "", system: "", eave: "" };
    const { f, calls } = fake({ body: {} });
    await run(planSection(F, b), f);
    expect(calls[0]!.body).toEqual({ revision: 5, stories: null, layers: null, system: null, eaveOverhangIn: null });
  });
});

describe("a Save that meets a 409, then Keep my text or Reload latest", () => {
  const sheet = (F: Record<string, string>) => ({ ...NO_SHEET, pop: "PG-SEC" as const, F });
  const bumped = (rev: number, name = "Front"): InspectionBody => {
    const b = body();
    b.measure.structures[0]!.sections[0] = { ...front(), revision: rev, name };
    return b;
  };
  it("raises the alert with who and when, and writes nothing more", async () => {
    const F = { ...secFields(body(), "s1", null), name: "Front slope" };
    const { f, calls } = fake({ status: 409, body: { error: "stale_revision", message: "changed", details: { changedBy: "Wren Tester", changedAt: "2026-12-10T16:09:00.000Z" } } });
    const o = await saveSheet(sheet(F), body(), f, "job1", W.newTicket());
    expect(o).toEqual({ kind: "stale", stale: { changedBy: "Wren Tester", changedAt: "2026-12-10T16:09:00.000Z" } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.revision).toBe(5);
  });
  it("Keep my text: the next Save is made on the re-read data, so it carries the new revision", async () => {
    const F = { ...secFields(body(), "s1", null), name: "Front slope" };
    const k = W.newTicket();
    await saveSheet(sheet(F), body(), fake({ status: 409, body: { error: "stale_revision", message: "x" } }).f, "job1", k);
    const { f, calls } = fake({ body: { revision: 7 } });
    const o = await saveSheet(sheet(F), bumped(6, "Front"), f, "job1", k);
    expect(o.kind).toBe("ok");
    expect(calls[0]!.body).toEqual({ revision: 6, name: "Front slope" });
  });
  it("a correction that met already_measured meets the new head on the re-read data", async () => {
    const F = { ...corFields(front()), field: "sq", val: "19.00", why: "Tape was short" };
    const k = W.newTicket();
    const o1 = await saveSheet({ ...NO_SHEET, pop: "PG-COR", F }, body(), fake({ status: 409, body: { error: "stale_revision", message: "x", headId: "area2" } }).f, "job1", k);
    expect(o1.kind).toBe("stale");
    const b = body();
    b.measure.structures[0]!.sections[0] = { ...front(), roofArea: { current: ok(head("roof_area", "1850")), headId: "area2", versions: 2 } };
    const { f, calls } = fake({ body: {} });
    await saveSheet({ ...NO_SHEET, pop: "PG-COR", F }, b, f, "job1", k);
    expect(calls[0]!.body.supersedes).toBe("area2");
  });
  it("Reload latest: the fields come back from the re-read data, the typing dropped", () => {
    const typed = sheet({ ...secFields(body(), "s1", null), name: "Front slope", why: "x" });
    expect(refillFields(typed, bumped(6, "Front (re-walked)"))).toMatchObject({ name: "Front (re-walked)", why: "" });
  });
});

describe("the sheets' values", () => {
  const input = (over: Partial<Parameters<typeof sheetBag>[0]> = {}) => ({
    s: NO_SHEET, body: body(), jobNumber: "P-1001", offline: false, zone: "America/Chicago", setField: () => {}, close: () => {}, save: () => {}, reload: () => {}, keep: () => {}, menu: { edit: () => {}, correct: () => {}, retract: () => {}, out: () => {}, back: () => {}, key: () => {} },
    ...over,
  });
  it("holds every key the page's popups read, each defined, for every sheet", () => {
    for (const pop of [null, "PG-RM", "PG-SEC", "PG-COR", "PG-RET", "PG-STR", "PG-EDGE"] as const) {
      const b = sheetBag(input({ s: { ...NO_SHEET, pop, rm: "s1", F: secFields(body(), "s1", null) } }));
      const missing = AFTER_KEYS.filter((k) => !(k in b) && !/^(shp|kit|pgP$)/.test(k) && !k.startsWith("sh"));
      // The keys the page's bag holds (the frame, the board's other cards) are its own; these are the popups'.
      expect(missing.filter((k) => /^pg(Sec|Cor|Ret|Str|Edge|F$|Err|BadA|In$|Msg|Stale|Save|Off|Label|Rm)/.test(k)), String(pop)).toEqual([]);
      expect(renderToStaticMarkup(createElement(Fragment, null, PageAfter({ ...b, pgP: "P-1001", kitStale: false })))).toBeTypeOf("string");
    }
  });
  it("draws each sheet only while it is open, and the stale alert with the server's words and Reload latest and Keep my text", () => {
    const closed = sheetBag(input());
    expect(closed).not.toHaveProperty("shp");
    const open = sheetBag(input({ s: { ...NO_SHEET, pop: "PG-COR", F: corFields(front()), stale: { changedBy: "Wren Tester", changedAt: "2026-12-10T16:09:00.000Z" } } }));
    expect(open).toMatchObject({ shp: { PGCOR: true }, kitStale: true, pgStaleText: "This changed since you opened it. Wren Tester edited it at 10:09 am." });
    const html = renderToStaticMarkup(createElement(Fragment, null, PageAfter({ ...open, pgP: "P-1001" })));
    expect(html).toContain("Reload latest");
    expect(html).toContain("Keep my text");
  });
  it("lists Correct and Retract only for a section with a value on file, and Bring back needs a connection", () => {
    const labels = (id: string, offline = false) => ((sheetBag(input({ offline, s: { ...NO_SHEET, pop: "PG-RM", rm: id } })).pgRm as { items: Array<{ label: string; dis: boolean }> }).items.map((i) => i.label));
    expect(labels("s1")).toEqual(["Edit", "Correct a value…", "Retract a value…", "Leave this section out of scope…"]);
    expect(labels("s2")).toEqual(["Edit", "Leave this section out of scope…"]);
    const b = body();
    b.measure.structures[0]!.sections[1] = { ...garage(), excluded: true, exclusionReason: "porch", scope: { kind: "excluded", reason: "porch" } };
    const off = sheetBag(input({ body: b, offline: true, s: { ...NO_SHEET, pop: "PG-RM", rm: "s2" } })).pgRm as { items: Array<{ label: string; dis: boolean }> };
    expect(off.items.at(-1)).toMatchObject({ label: "Bring back into scope (needs a connection)", dis: true });
  });
  it("lays the shell's keys over the office's only while a sheet is open", () => {
    expect(sheetBag(input())).not.toHaveProperty("shCloseBtn");
    expect(sheetBag(input())).not.toHaveProperty("kitAnch");
    expect(sheetBag(input({ s: { ...NO_SHEET, pop: "PG-RM", rm: "s1", anchor: "top:1px" } }))).toMatchObject({ kitAnch: "top:1px", shp: { PGRM: true } });
  });
  it("does not let a typed Note change anything, and does not move a section to another structure", () => {
    const b = sheetBag(input({ s: { ...NO_SHEET, pop: "PG-SEC", F: { ...secFields(body(), "s1", null), note: "typed" } } }));
    const f = b.pgF as Record<string, string>;
    const setField = vi.fn();
    expect(f.note).toBe("");
    (b.pgIn as Record<string, (e: unknown) => void>).note!({ target: { value: "more" } });
    const c = sheetBag(input({ setField, s: { ...NO_SHEET, pop: "PG-SEC", F: secFields(body(), "s1", null) } }));
    (c.pgIn as Record<string, (e: unknown) => void>).note!({ target: { value: "more" } });
    (c.pgIn as Record<string, (e: unknown) => void>).name!({ target: { value: "Front!" } });
    expect(setField.mock.calls).toEqual([["name", "Front!"]]);
  });
  it("says Save as a correction, and what will change, when a value on file is retyped", () => {
    const b = sheetBag(input({ s: { ...NO_SHEET, pop: "PG-SEC", F: { ...secFields(body(), "s1", null), sqft: "1900", rise: "7" } } }));
    expect((b.pgSec as Record<string, unknown>).label).toBe("Save as a correction");
    expect((b.pgSec as Record<string, string>).corrT).toContain("The pitch 6.00/12 becomes 7.00/12");
  });
});

describe("the page", () => {
  it("draws on the server with only the loading line, the same whatever the time (the clock is read after mount)", () => {
    const html = () => renderToString(createElement(StaticRouter, { location: "/projects/j/measure" }, createElement(Measure, { office: {}, jobId: "j", userId: "u", role: "owner_admin", timeZone: "America/Chicago" })));
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T18:05:59Z"));
    const a = html();
    vi.setSystemTime(new Date("2027-01-10T18:06:00Z"));
    expect(html()).toBe(a);
    vi.useRealTimers();
    expect(a).toContain("Loading the job");
    expect(a).not.toContain("Add section");
  });
  it("is routed at /projects/:id/measure inside the office layout, and the old /measurements screen is gone (T5)", () => {
    const routes = read("app/routes.ts");
    expect(routes).toContain('route("projects/:id/measure", "routes/project-measure.tsx")');
    expect(routes.indexOf('"routes/project-measure.tsx"')).toBeLessThan(routes.indexOf("_old-screens"));
    expect(routes).not.toContain("project-measurements");
    expect(existsSync(new URL("../../app/routes/project-measurements.tsx", import.meta.url))).toBe(false);
  });
});

// ---------- review findings: a typed report total that includes waste (blocker), the area's own method (SF1), a Save that sends nothing (SF2) ----------
describe("a typed report total that includes waste stays that way when it is corrected or retracted (the old F2)", () => {
  /** A section whose area is a typed report total of 2300 sq ft that includes waste, entered, and whose pitch is a gauge reading. */
  const wasteBody = (waste = true): InspectionBody => {
    const b = body();
    const area = { ...head("roof_area", "2300", "typed_report_total"), label: "entered" as const, source: "Synthetic report p.2", includesWaste: waste };
    b.measure.structures[0]!.sections[0] = { ...front(), roofArea: { current: ok(area), headId: "wasteArea", versions: 1 }, area: { squares: no("net area unknown: the total includes waste"), method: "typed_report_total", exactSqFt: null } };
    return b;
  };
  it("sends includesWaste, the head's method and its source when the Correct sheet changes the total", async () => {
    const { f, calls } = fake({ body: {} });
    await run(planCorrect({ ...corFields(front()), field: "sq", val: "23.10", why: "typo in the report total" }, wasteBody()), f);
    expect(calls[0]!.body).toMatchObject({ kind: "roof_area", value: "2310", method: "typed_report_total", source: "Synthetic report p.2", includesWaste: true, supersedes: "wasteArea" });
  });
  it("sends it from the Edit sheet too, though the sheet's gauge/typed toggle reads the pitch's label (measured)", async () => {
    const F = { ...secFields(wasteBody(), "s1", null), sqft: "2310", why: "typo in the report total" };
    expect(secFields(wasteBody(), "s1", null).how).toBe("Gauge on the roof");
    const { f, calls } = fake({ body: {} });
    await run(planSection(F, wasteBody()), f);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toMatchObject({ kind: "roof_area", value: "2310", method: "typed_report_total", source: "Synthetic report p.2", includesWaste: true, supersedes: "wasteArea" });
  });
  it("sends it on a retraction", async () => {
    const { f, calls } = fake({ body: {} });
    await run(planRetract({ ...corFields(front()), field: "sq", why: "Wrong roof" }, wasteBody()), f);
    expect(calls[0]!.body).toMatchObject({ retract: true, method: "typed_report_total", includesWaste: true, supersedes: "wasteArea" });
  });
  it("sends nothing about waste for a net area, and a gauge area keeps its own method and source (SF1)", async () => {
    const a = fake({ body: {} });
    await run(planCorrect({ ...corFields(front()), field: "sq", val: "19.00", why: "x" }, wasteBody(false)), a.f);
    expect(a.calls[0]!.body).toMatchObject({ method: "typed_report_total" });
    expect(a.calls[0]!.body).not.toHaveProperty("includesWaste");
    // The Edit sheet's toggle reads "Typed from a report" (a typed pitch); the area on file was taken on the roof: its correction stays a gauge area.
    const b = body();
    b.measure.structures[0]!.sections[0] = { ...front(), pitchLabel: "entered" };
    const F = { ...secFields(b, "s1", null), sqft: "1900", why: "Tape was short" };
    expect(secFields(b, "s1", null).how).toBe("Typed from a report");
    const c = fake({ body: {} });
    await run(planSection(F, b), c.f);
    expect(c.calls[0]!.body).toMatchObject({ method: "sloped_area_on_roof", source: "Measured on the roof", supersedes: "area1" });
    expect(c.calls[0]!.body).not.toHaveProperty("includesWaste");
  });
  it("shows on the Correct sheet that the total on file includes waste", () => {
    const b = wasteBody();
    const sh = sheetBag({ s: { ...NO_SHEET, pop: "PG-COR", F: { ...corFields(front()), field: "sq" } }, body: b, jobNumber: "P-1", offline: false, zone: "America/Chicago", setField: () => {}, close: () => {}, save: () => {}, reload: () => {}, keep: () => {}, menu: { edit: () => {}, correct: () => {}, retract: () => {}, out: () => {}, back: () => {}, key: () => {} } });
    expect((sh.pgCor as Record<string, string>).cur).toBe("2300 sq ft · includes waste");
  });
});

describe("a Save that would send nothing says so, and never says it saved (SF2)", () => {
  const flip = (b: InspectionBody, id: string) => ({ ...secFields(b, id, null), how: HOW_TYPED });
  it("refuses a Save that changes nothing at all", () => {
    expect(planSection(secFields(body(), "s1", null), body())).toMatchObject({ E: {}, msg: expect.stringContaining("Nothing was changed") });
  });
  it("sends the pitch's label change (same pitch, new label) with a reason when only the toggle flipped on a pitch on file (blank is the server's warning)", async () => {
    const F = flip(body(), "s1");
    expect(planSection(F, body())).not.toHaveProperty("E");
    const { f, calls } = fake({ body: {} });
    await run(planSection({ ...F, why: "It was typed from the report" }, body()), f);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PATCH", path: "/api/sections/s1", body: { revision: 5, pitch: "6.00", pitchLabel: "entered", pitchSource: "report", reason: "It was typed from the report" } });
  });
  it("refuses a toggle flip that nothing can carry (no pitch on file, an area on file): the area keeps how it was taken", () => {
    const b = body();
    b.measure.structures[0]!.sections[0] = { ...front(), pitchText: { exact: null, low: null, high: null, highInclusive: null }, pitchLabel: null };
    expect(secFields(b, "s1", null).how).toBe("Gauge on the roof");
    const p = planSection(flip(b, "s1"), b);
    expect(p).toMatchObject({ E: {}, msg: expect.stringContaining("correct the area") });
    expect("run" in p).toBe(false);
  });
});

describe("an edge typed from a report that includes waste keeps that when it is corrected (the batch carries it per value)", () => {
  it("sends includesWaste on the item that replaces such an edge, and on no other", async () => {
    const b = body();
    b.measure.structures[0]!.edges = { eave: { current: ok({ ...head("eave", "510", "typed_report_total"), label: "entered" as const, includesWaste: true }), headId: "eaveHead", versions: 1 } };
    const F = { ...edgeFields(b), how: HOW_TYPED, eavesFt: "40", rakesFt: "20" };
    const { f, calls } = fake({ body: {} });
    const done = await saveSheet({ ...NO_SHEET, pop: "PG-EDGE", F }, b, f, "job1", W.newTicket(), "Re-read the report");
    expect(done.kind).toBe("ok");
    expect(calls[0]!.body.items[0]).toMatchObject({ kind: "eave", method: "typed_report_total", supersedes: "eaveHead", includesWaste: true });
    expect(calls[0]!.body.items[1]).not.toHaveProperty("includesWaste");
  });
});

describe("the section sheet shows what stops Save (debug 2026-12-12)", () => {
  const sheetIn = (F: Record<string, string>, setField: (k: string, v: string) => void = () => {}) => ({
    s: { ...NO_SHEET, pop: "PG-SEC" as const, F }, body: body(), jobNumber: "P-1001", offline: false, zone: "America/Chicago", setField, close: () => {}, save: () => {}, reload: () => {}, keep: () => {},
    menu: { edit: () => {}, correct: () => {}, retract: () => {}, out: () => {}, back: () => {}, key: () => {} },
  });
  const WORDS = "Write asphalt shingle, low slope, metal or other.";
  it("sends a Roof system the list does not know to the sheet's message line, which the page draws", () => {
    const F = { ...secFields(body(), null, "st1"), name: "Rear", system: "asph" };
    const plan = planSection(F, body());
    expect(plan).toMatchObject({ E: { system: WORDS }, msg: WORDS });
    const b = sheetBag({ ...sheetIn(F), s: { ...NO_SHEET, pop: "PG-SEC", F, E: plan.E ?? {}, msg: "msg" in plan ? (plan.msg ?? "") : "" } });
    const html = renderToStaticMarkup(createElement(Fragment, null, PageAfter({ ...b, pgP: "P-1001", kitStale: false })));
    expect(html).toContain(WORDS.replace(/,/g, ","));
  });
  it("keeps the count sentence when more than one field is bad, and the system sentence only when it is the only error", async () => {
    const bad = { ...secFields(body(), null, "st1"), name: "", system: "asph" };
    const many = planSection(bad, body());
    expect(Object.keys(many.E ?? {}).length).toBeGreaterThan(1);
    expect(many.E).toHaveProperty("system", WORDS);
    expect(many).not.toHaveProperty("msg");
    const one = planSection({ ...bad, name: "Rear" }, body());
    expect(one).toMatchObject({ E: { system: WORDS }, msg: WORDS });
    // What the page shows: the count when several fields are bad, the Roof system sentence when it is alone.
    const f = vi.fn();
    expect(await saveSheet({ ...NO_SHEET, pop: "PG-SEC", F: bad }, body(), f, "job1", W.newTicket())).toMatchObject({ kind: "errors", msg: expect.stringMatching(/^Fix the \d+ marked fields/) });
    expect(await saveSheet({ ...NO_SHEET, pop: "PG-SEC", F: { ...bad, name: "Rear" } }, body(), f, "job1", W.newTicket())).toMatchObject({ kind: "errors", msg: WORDS });
    expect(f).not.toHaveBeenCalled();
  });
});
