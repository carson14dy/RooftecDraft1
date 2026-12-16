import { readFileSync } from "node:fs";

import { Fragment, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { InspectionBody, SectionV } from "../../app/pages/project/measure/bag";
import { findFields, hcFields, noteFields, NO_SHEET, planFinding, planHidden, planNote, refillFields, saveSheet, sheetBag } from "../../app/pages/project/measure/sheets";
import * as W from "../../app/pages/project/measure/writes-measure";
import * as I from "../../app/pages/project/measure/writes-inspection";
import { PageAfter } from "../../app/ui/generated/_pages/Project-Measure";

// A30 T4b: the inspection card's writes (answers and notes, findings, photo links, a hidden condition) against PR 120's request shapes, on an injected fetch.
// Synthetic data only.
type Call = { method: string; path: string; body: any };
function fake(...answers: Array<{ status?: number; body?: unknown } | "offline">) {
  const calls: Call[] = [];
  let n = 0;
  const f = (async (path: string, init: RequestInit) => {
    calls.push({ method: init.method ?? "GET", path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = answers[Math.min(n++, answers.length - 1)] ?? { status: 200, body: {} };
    if (a === "offline") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const ok = <T>(value: T) => ({ known: true as const, value });
const no = (reason: string) => ({ known: false as const, reason });
const rec = { createdByName: "Wren Tester", createdAt: "2026-12-10T15:00:00.000Z" };
const section = (id: string, name: string): SectionV => ({ id, structureId: "st1", name } as unknown as SectionV);

const body = (over: Partial<InspectionBody> = {}): InspectionBody => ({
  measure: { project: { propertyId: "prop1" }, structures: [{ id: "st1", name: "House", kind: "house", edges: {}, counts: {}, sections: [section("s1", "Front"), section("s2", "Garage")] }], warnings: [] },
  checklist: [
    { line: "decking", label: "Decking", answer: ok({ id: "a1", line: "decking", answer: "ok", note: "Dry", ...rec }), history: [], photos: [] },
    { line: "flashing", label: "Flashing", answer: no("not answered"), history: [], photos: [] },
  ],
  findings: [], hiddenCondition: { current: no("none reported"), history: [] }, waste: { current: no("none"), history: [] },
  takeoff: { complete: false, warnings: [], lines: [], materials: [] }, locked: null,
  ...over,
});

describe("a checklist answer", () => {
  it("posts the line, the answer, the note on file and the id of the row it supersedes", async () => {
    const { f, calls } = fake({ status: 201, body: { answer: {} } });
    const r = await I.recordAnswer(f, "job1", { line: "decking", answer: "issue", note: " Dry ", supersedesId: "a1" });
    expect(r.ok).toBe(true);
    expect(calls[0]).toEqual({ method: "POST", path: "/api/projects/job1/inspection/answers", body: { line: "decking", answer: "issue", note: "Dry", supersedesId: "a1" } });
  });
  it("sends no note or supersedesId the first time, and no key (the route reads none)", async () => {
    const { f, calls } = fake({ status: 201 });
    await I.recordAnswer(f, "job1", { line: "flashing", answer: "ok", note: null, supersedesId: null });
    expect(calls[0]!.body).toEqual({ line: "flashing", answer: "ok" });
  });
  it("reads already_recorded and stale_revision as stale, with who changed it", async () => {
    for (const error of ["already_recorded", "stale_revision"]) {
      const { f } = fake({ status: 409, body: { error, message: "changed", headId: "a2", details: { changedBy: "Gabe", changedAt: "2026-12-10T16:00:00.000Z" } } });
      const r = await I.recordAnswer(f, "job1", { line: "decking", answer: "ok", note: null, supersedesId: "a1" });
      expect(W.isStale(r)).toBe(true);
      expect(r).toMatchObject({ ok: false, headId: "a2", details: { changedBy: "Gabe" } });
    }
  });
  it("does not call locked_after_acceptance stale: it shows the server's message", async () => {
    const { f } = fake({ status: 409, body: { error: "locked_after_acceptance", message: "This job has an accepted quote version." } });
    const r = await I.recordAnswer(f, "job1", { line: "decking", answer: "ok", note: null, supersedesId: "a1" });
    expect(W.isStale(r)).toBe(false);
    expect(r).toMatchObject({ ok: false, code: "locked_after_acceptance", message: "This job has an accepted quote version." });
  });
});

describe("the note sheet", () => {
  it("opens on the note on file and sends the line's current answer with the new note, superseding the current row", async () => {
    const F = { ...noteFields(body(), "decking"), note: "Dry, but one soft spot" };
    expect(noteFields(body(), "decking")).toMatchObject({ line: "Decking", note: "Dry", was: "Dry" });
    const plan = planNote(F, body());
    if (plan.E) throw new Error("errors");
    const { f, calls } = fake({ status: 201 });
    await plan.run(f, "job1", W.newTicket());
    expect(calls[0]!.body).toEqual({ line: "decking", answer: "ok", note: "Dry, but one soft spot", supersedesId: "a1" });
  });
  it("refuses a note that changes nothing, and a note on a line never answered (no answer is made up)", () => {
    expect(planNote(noteFields(body(), "decking"), body())).toMatchObject({ E: { note: "The note is the same as before." } });
    const un = planNote({ ...noteFields(body(), "flashing"), note: "Loose" }, body());
    expect(un).toMatchObject({ E: {}, msg: "Answer this line first, then add a note." });
  });
  it("takes the latest head after a stale answer: the next save supersedes what is on file now", async () => {
    const F = { ...noteFields(body(), "decking"), note: "New" };
    const moved = body({ checklist: [{ line: "decking", label: "Decking", answer: ok({ id: "a2", line: "decking", answer: "issue", note: "Wet", ...rec }), history: [], photos: [] }] });
    const plan = planNote(F, moved);
    if (plan.E) throw new Error("errors");
    const { f, calls } = fake({ status: 201 });
    await plan.run(f, "job1", W.newTicket());
    expect(calls[0]!.body).toMatchObject({ answer: "issue", supersedesId: "a2", note: "New" });
  });
  it("saves a stale note as a stale alert on the sheet", async () => {
    const { f } = fake({ status: 409, body: { error: "stale_revision", message: "x", details: { changedBy: "Gabe", changedAt: "2026-12-10T16:00:00.000Z" } } });
    const r = await saveSheet({ ...NO_SHEET, pop: "PG-NOTE", F: { ...noteFields(body(), "decking"), note: "New" } }, body(), f, "job1", W.newTicket());
    expect(r).toEqual({ kind: "stale", stale: { changedBy: "Gabe", changedAt: "2026-12-10T16:00:00.000Z" } });
  });
});

describe("a finding", () => {
  it("posts the kind, the note and a key, and keeps the key for an identical retry", async () => {
    const k = W.newTicket();
    const { f, calls } = fake({ status: 500, body: { error: "x", message: "down" } }, { status: 201 });
    expect((await I.recordFinding(f, "job1", { kind: "pre_existing_damage", note: " Cracked ridge " }, k)).ok).toBe(false);
    expect((await I.recordFinding(f, "job1", { kind: "pre_existing_damage", note: "Cracked ridge" }, k)).ok).toBe(true);
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/projects/job1/inspection/findings", body: { kind: "pre_existing_damage", note: "Cracked ridge" } });
    expect(calls[0]!.body.key).toMatch(/.{8,}/);
    expect(calls[1]!.body.key).toBe(calls[0]!.body.key);
  });
  it("gives an edited finding a fresh key, so the server never answers key_reused", async () => {
    const k = W.newTicket();
    const { f, calls } = fake({ status: 500, body: { error: "x", message: "down" } }, { status: 201 });
    await I.recordFinding(f, "job1", { kind: "access_limitation", note: "Locked gate" }, k);
    await I.recordFinding(f, "job1", { kind: "access_limitation", note: "Locked gate, dog" }, k);
    expect(calls[1]!.body.key).not.toBe(calls[0]!.body.key);
  });
  it("sends nothing without a kind and a note", async () => {
    const { f, calls } = fake();
    expect((await I.recordFinding(f, "job1", { kind: "", note: "x" }, W.newTicket())).ok).toBe(false);
    expect((await I.recordFinding(f, "job1", { kind: "access_limitation", note: "  " }, W.newTicket())).ok).toBe(false);
    expect(calls).toHaveLength(0);
    expect(planFinding({ kind: "", note: "" })).toMatchObject({ E: { kind: "Choose the kind of finding.", note: "Say what was found." } });
    expect(findFields()).toEqual({ kind: "", note: "" });
  });
});

describe("linking a photo that is already on the job", () => {
  it("posts the photo and exactly one nested target", async () => {
    const { f, calls } = fake({ status: 201 });
    await I.linkPhoto(f, "job1", "p1", { line: "decking" });
    await I.linkPhoto(f, "job1", "p1", { findingId: "f1" });
    await I.linkPhoto(f, "job1", "p1", { hiddenConditionId: "h1" });
    expect(calls.map((c) => [c.path, c.body])).toEqual([
      ["/api/projects/job1/inspection/photos", { photoId: "p1", target: { line: "decking" } }],
      ["/api/projects/job1/inspection/photos", { photoId: "p1", target: { findingId: "f1" } }],
      ["/api/projects/job1/inspection/photos", { photoId: "p1", target: { hiddenConditionId: "h1" } }],
    ]);
  });
  it("lists the job's photos and keeps the synced ones, oldest first, and words a 403", async () => {
    const mk = (id: string, state: string, at: string) => ({ id, stage: "Inspection", state, capturedAt: at, capturedBy: "Gabe", sectionId: null });
    const { f, calls } = fake({ body: [mk("b", "synced", "2026-12-10T12:00:00Z"), mk("c", "pending", "2026-12-10T11:00:00Z"), mk("a", "synced", "2026-12-10T10:00:00Z")] });
    const r = await I.listPhotos(f, "job1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/api/projects/job1/photos" });
    expect(r.ok && r.body.map((p) => p.id)).toEqual(["a", "b"]);
    const denied = await I.listPhotos(fake({ status: 403, body: { error: "forbidden", message: "no" } }).f, "job1");
    expect(denied).toMatchObject({ ok: false, status: 403, message: "Your role cannot list this job's photos here." });
  });
});

describe("a hidden condition", () => {
  const F = { what: "other", other: " Rotted fascia ", n: "2", where: "s2", photoIds: "p1,p2", photos: "2" };
  it("posts what, the section, a whole number of sheets, the note for Other, the photos and the report it replaces", async () => {
    const cur = body({ hiddenCondition: { current: ok({ id: "h1", what: "soft_decking", sectionId: null, sheets: 1, note: null, photos: [], ...rec }), history: [] } });
    const plan = planHidden(F, cur);
    if (plan.E) throw new Error(JSON.stringify(plan.E));
    const { f, calls } = fake({ status: 201 });
    await plan.run(f, "job1", W.newTicket());
    expect(calls[0]).toEqual({ method: "POST", path: "/api/projects/job1/inspection/hidden-condition", body: { what: "other", sectionId: "s2", sheets: 2, note: "Rotted fascia", photoIds: ["p1", "p2"], supersedesId: "h1" } });
    expect(typeof calls[0]!.body.sheets).toBe("number");
  });
  it("sends the whole roof as sectionId null, and no supersedesId or note when there is none", async () => {
    const plan = planHidden({ ...F, what: "soft_decking", where: "whole" }, body());
    if (plan.E) throw new Error("errors");
    const { f, calls } = fake({ status: 201 });
    await plan.run(f, "job1", W.newTicket());
    expect(calls[0]!.body).toEqual({ what: "soft_decking", sectionId: null, sheets: 2, photoIds: ["p1", "p2"] });
  });
  it("needs a kind, the words for Other and a whole number of sheets, and sends nothing without them; no photo is the server's warning, not a stop", () => {
    expect(planHidden({ ...F, photoIds: "", photos: "0" }, body())).not.toHaveProperty("E");
    expect(planHidden({ ...F, what: "" }, body())).toMatchObject({ E: { what: "Choose what you found." } });
    expect(planHidden({ ...F, other: " " }, body())).toMatchObject({ E: { other: "Say what it is." } });
    for (const n of ["", "0", "1.5", "two", "100001"]) expect(planHidden({ ...F, n }, body()), n).toMatchObject({ E: { n: "Enter how many sheets, as a whole number like 2." } });
  });
  it("sends no photo as it is (the server warns, Acknowledge records it without one) and carries the acknowledged fingerprints", async () => {
    const { f, calls } = fake({ status: 201 });
    expect((await I.reportHidden(f, "job1", { what: "extra_layer", sectionId: null, sheets: 1, note: null, photoIds: [], supersedesId: null })).ok).toBe(true);
    expect(calls[0]!.body).toEqual({ what: "extra_layer", sectionId: null, sheets: 1, photoIds: [] });
    await I.reportHidden(f, "job1", { what: "extra_layer", sectionId: null, sheets: 1, note: null, photoIds: [], supersedesId: null }, ["fp1"]);
    expect(calls[1]!.body).toMatchObject({ photoIds: [], acknowledge: ["fp1"] });
  });
  it("hands the server's 409 acknowledge_required warnings to the page", async () => {
    const warning = { key: "inspection.hidden_condition_without_photo", text: "No photo.", values: {}, fingerprint: "fp1", acknowledged: null };
    const { f } = fake({ status: 409, body: { error: "acknowledge_required", message: "No photo.", warnings: [warning] } });
    expect(await I.reportHidden(f, "job1", { what: "extra_layer", sectionId: null, sheets: 1, note: null, photoIds: [], supersedesId: null })).toMatchObject({ ok: false, warnings: [warning] });
  });
  it("reads its 409 in the sheet's message line (the board has no stale alert here) with who changed it", async () => {
    const { f } = fake({ status: 409, body: { error: "stale_revision", message: "x", headId: "h2", details: { changedBy: "Gabe", changedAt: "2026-12-10T16:09:00.000Z" } } });
    const r = await saveSheet({ ...NO_SHEET, pop: "PG-HC", F }, body(), f, "job1", W.newTicket(), undefined, "America/Chicago");
    expect(r).toEqual({ kind: "refused", message: "This changed since you opened it. Gabe edited it at 10:09 am." });
  });
  it("opens blank on the job's first section and refills blank", () => {
    expect(hcFields(body())).toMatchObject({ what: "", where: "s1", photoIds: "", photos: "0" });
    expect(refillFields({ ...NO_SHEET, pop: "PG-HC", F }, body())).toMatchObject({ what: "", photoIds: "" });
    expect(hcFields(body({ measure: { structures: [], warnings: [] } })).where).toBe("whole");
  });
});

describe("the inspection sheets' values", () => {
  const input = (over: Partial<Parameters<typeof sheetBag>[0]> = {}) => ({
    s: NO_SHEET, body: body(), jobNumber: "P-1001", offline: false, zone: "America/Chicago", setField: () => {}, close: () => {}, save: () => {}, reload: () => {}, keep: () => {}, menu: { edit: () => {}, correct: () => {}, retract: () => {}, out: () => {}, back: () => {}, key: () => {} },
    ...over,
  });
  it("draws each sheet only while it is open, with the note typed in the note and finding sheets", () => {
    for (const [pop, F, shp] of [["PG-NOTE", noteFields(body(), "decking"), "PGNOTE"], ["PG-FIND", findFields(), "PGFIND"], ["PG-HC", hcFields(body()), "PGHC"]] as const) {
      const b = sheetBag(input({ s: { ...NO_SHEET, pop, F } }));
      expect(b).toMatchObject({ shp: { [shp]: true } });
      const html = renderToStaticMarkup(createElement(Fragment, null, PageAfter({ ...b, pgP: "P-1001" })));
      expect(html).toContain(`data-sh-pop="${pop}"`);
    }
    const typed: string[] = [];
    const b = sheetBag(input({ setField: (k: string, v: string) => typed.push(`${k}=${v}`), s: { ...NO_SHEET, pop: "PG-FIND", F: { kind: "", note: "Gate" } } }));
    expect((b.pgF as Record<string, string>).note).toBe("Gate");
    (b.pgIn as Record<string, (e: unknown) => void>).note!({ target: { value: "Gate locked" } });
    expect(typed).toEqual(["note=Gate locked"]);
  });
  it("words the photo count and what a new hidden condition replaces", () => {
    const cur = body({ hiddenCondition: { current: ok({ id: "h1", what: "soft_decking", sectionId: "s2", sheets: 1, note: null, photos: [], ...rec }), history: [] } });
    const b = sheetBag(input({ body: cur, s: { ...NO_SHEET, pop: "PG-HC", F: { ...hcFields(cur), photoIds: "p1,p2", photos: "2" } } }));
    expect(b).toMatchObject({ pgHcPhT: "2 photos added", pgHcWas: "This replaces the hidden condition recorded by Wren Tester: Soft decking, Garage.", pgHcOther: false });
    expect((b.pgHcWheres as Array<{ label: string }>).map((w) => w.label)).toEqual(["Front", "Garage", "Whole roof"]);
    expect((b.pgHcWhats as Array<{ label: string }>).map((w) => w.label)).toEqual(["Soft decking", "Extra layer", "Other"]);
    expect(sheetBag(input({ s: { ...NO_SHEET, pop: "PG-HC", F: hcFields(body()) } }))).toMatchObject({ pgHcPhT: "No photo yet", pgHcWas: "" });
  });
});

describe("the photo picker's line", () => {
  const at = "2026-12-01T18:30:00.000Z";
  it("says the stage in the page's words, not the stored key", () => {
    expect(I.photoLine({ stage: "underlayment_flashing", capturedAt: at, capturedBy: "Wren Tester" }, "America/Chicago")).toMatch(/^Underlayment and flashing · .+ · Wren Tester$/);
    expect(I.photoLine({ stage: "inspection", capturedAt: at, capturedBy: "Wren Tester" }, "America/Chicago")).toMatch(/^Inspection · /);
    expect(I.photoLine({ stage: "before_work", capturedAt: at, capturedBy: null }, "America/Chicago")).not.toContain("_");
  });
  it("shows a name or nothing, never an id (the photos route falls back to the member's id)", () => {
    const id = "8f14e45f-ceea-4e67-a1b2-0c9d4f7a1b2c";
    const line = I.photoLine({ stage: "before_work", capturedAt: at, capturedBy: id }, "America/Chicago");
    expect(line).not.toContain(id);
    expect(line.split(" · ")).toHaveLength(2);
    expect(I.photoLine({ stage: "before_work", capturedAt: at, capturedBy: "" }, "America/Chicago").split(" · ")).toHaveLength(2);
  });
});

describe("the page guards a second Save and keeps its actions current", () => {
  it("holds a ref over a Save (released when it ends), and `act` depends on online, zone and the job", () => {
    const src = readFileSync(new URL("../../app/pages/project/measure/Measure.tsx", import.meta.url), "utf8");
    expect(src).toMatch(/saving\.current \|\| !online\) return/);
    expect(src).toMatch(/finally \{\s*saving\.current = false;/);
    expect(src).toMatch(/\[body, navigate, openSheet, reload, online, zone, jobId, fresh\]/);
  });
});
